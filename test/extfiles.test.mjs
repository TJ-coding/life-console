// lc.files (server/files.mjs): an extension's files, end to end against a real PostgreSQL. Private to the account,
// uploads only while the extension is installed and switched on, limits, and safe serving.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import crypto from 'node:crypto'
import pg from 'pg'
import { loadConfig } from '../server/config.mjs'
import { connect, runMigrations } from '../server/db/index.mjs'
import { createApp } from '../server/app.mjs'
import { cleanName, cleanType, FILE_LIMITS, THUMB, loadSharp } from '../server/files.mjs'

const ADMIN_URL = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL
if (!ADMIN_URL) throw new Error('set TEST_DATABASE_URL')
const DB_NAME = `lc_files_${process.pid}_${Date.now()}`
const dbUrl = (() => { const u = new URL(ADMIN_URL); u.pathname = `/${DB_NAME}`; return u.toString() })()
const quiet = () => {}
let conn, app, server, base

before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN_URL })
  await admin.connect(); await admin.query(`create database "${DB_NAME}"`); await admin.end()
  conn = connect(dbUrl)
  await runMigrations(conn.pool, { log: quiet })
  const cfg = loadConfig({ DATABASE_URL: dbUrl, PUSH_DRY_RUN: '1', APP_URL: 'http://lc.test', ADMIN_EMAILS: 'admin@x.test', DIST: '/nonexistent', VAULT_KEY: crypto.randomBytes(32).toString('base64'), CONNECTIONS_ALLOW_PRIVATE: '1', TRUST_PROXY: '1' })
  app = await createApp({ cfg, db: conn.db, pool: conn.pool, log: quiet })
  server = http.createServer(app.handler)
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${server.address().port}`
})
after(async () => {
  app?.close(); server?.close()
  await conn?.pool.end()
  const admin = new pg.Client({ connectionString: ADMIN_URL })
  await admin.connect(); await admin.query(`drop database if exists "${DB_NAME}" with (force)`); await admin.end()
})

// http.request, not fetch (as in plugins.test.mjs): fetch (undici) overwrites the Sec-Fetch-* headers a browser would send
function raw(method, p, body, headers) {
  return new Promise((resolve, reject) => {
    const req = http.request(base + p, { method, headers: { ...headers, ...(body !== undefined ? { 'Content-Length': Buffer.byteLength(body) } : {}) } }, (res) => {
      const chunks = []
      res.on('data', (c) => chunks.push(c))
      res.on('end', () => resolve({ status: res.statusCode, headers: { get: (k) => { const v = res.headers[k.toLowerCase()]; return Array.isArray(v) ? v.join(', ') : v ?? null } }, text: Buffer.concat(chunks).toString('utf8'), bytes: Buffer.concat(chunks) }))
    })
    req.on('error', reject)
    if (body !== undefined) req.write(body)
    req.end()
  })
}
function client() {
  let cookie = ''
  const c = async (method, p, body, headers = {}) => {
    const form = typeof body === 'string'
    const res = await raw(method, p, body === undefined ? undefined : form ? body : JSON.stringify(body), { ...(body !== undefined ? { 'Content-Type': form ? 'application/x-www-form-urlencoded' : 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}), ...headers })
    const set = res.headers.get('set-cookie')
    if (set) cookie = set.split(';')[0].endsWith('=') ? '' : set.split(';')[0]
    let json = null
    try { json = JSON.parse(res.text) } catch { /* html or js */ }
    return { status: res.status, body: json, text: res.text, bytes: res.bytes, headers: res.headers }
  }
  c.cookie = () => cookie
  return c
}
/** Sign-ups are limited per address (10 an hour): later tests sign up from their own. */
const OWN_IP = { 'X-Forwarded-For': '10.9.9.9' }
const NAV = { 'Sec-Fetch-Dest': 'document', 'Sec-Fetch-Mode': 'navigate', 'Sec-Fetch-Site': 'same-origin', 'Sec-Fetch-User': '?1' }
const nonceOf = (html) => /name="nonce" value="([^"]+)"/.exec(html)?.[1]
/** Open the trusted page for an action and confirm it, the way a person would (form fields as extra). */
async function confirm(c, query, fields = {}) {
  const page = await c('GET', `/trust?${query}`, undefined, NAV)
  assert.equal(page.status, 200, page.text.slice(0, 300))
  const nonce = nonceOf(page.text)
  assert.ok(nonce, `no nonce on ${query}: ${page.text.slice(0, 400)}`)
  const kind = new URLSearchParams(query).get('do')
  const r = await c('POST', '/trust', new URLSearchParams({ nonce, do: kind, decision: 'yes', ...fields }).toString(), NAV)
  // most confirmations go straight back to the console with a notice: show it as the text
  const loc = typeof r.headers.get === 'function' ? r.headers.get('location') : r.headers.location
  if (r.status === 303 && loc) r.text = `${loc} ${decodeURIComponent(loc.replace(/\+/g, ' '))}`
  return r
}

const CODE = `export default {
  sdk: 1, title: 'Research', icon: 'science',
  pages: [{ title: 'Research', mount(el) { el.textContent = 'research' } }],
}
`
const PNG = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex')
const b64 = (buf) => Buffer.from(buf).toString('base64')
let alice, bob, fileId

test('setup: alice publishes an extension, bob installs it', async () => {
  alice = client(); bob = client()
  assert.equal((await alice('POST', '/api/auth/signup', { email: 'alice@x.test', password: 'pw-alice-123' })).status, 201)
  assert.equal((await bob('POST', '/api/auth/signup', { email: 'bob@x.test', password: 'pw-bob-1234' })).status, 201)
  await alice('POST', '/api/registry/handle', { handle: 'alice' })
  const pub = await alice('POST', '/api/registry/publish', { name: 'alice/research', version: '0.1.0', code: CODE, manifest: { title: 'Research' }, visibility: 'public' })
  assert.equal(pub.status, 201)
  await confirm(bob, `do=install&pkg=alice/research&hash=${pub.body.hash}`)
  assert.equal((await bob('GET', '/api/plugins/installed')).body.plugins[0].enabled, true)
})

test('files: upload, list, read back the same bytes, with safe headers', async () => {
  const up = await bob('POST', '/api/files', { plugin: 'alice/research', name: 'fig1 "loss".png', type: 'image/png', data: b64(PNG) })
  assert.equal(up.status, 201, up.text)
  assert.equal(up.body.size, PNG.length)
  assert.equal(up.body.name, 'fig1 loss.png', 'quotes never reach a header')
  assert.equal(up.body.sha256, crypto.createHash('sha256').update(PNG).digest('hex'))
  fileId = up.body.id
  const ls = await bob('GET', '/api/files?plugin=alice/research')
  assert.equal(ls.body.files.length, 1)
  assert.equal(ls.body.used, PNG.length)
  assert.equal(ls.body.quota, FILE_LIMITS.accountBytes)
  const got = await bob('GET', `/api/files/${fileId}`)
  assert.equal(got.status, 200)
  assert.ok(got.bytes.equals(PNG), 'the same bytes')
  assert.equal(got.headers.get('content-type'), 'image/png')
  assert.match(got.headers.get('content-disposition'), /^inline;/)
  assert.match(got.headers.get('content-security-policy'), /sandbox/)
  assert.equal(got.headers.get('x-content-type-options'), 'nosniff')
  assert.match((await bob('GET', `/api/files/${fileId}?download=1`)).headers.get('content-disposition'), /^attachment;/, 'download=1 always downloads')
  assert.equal((await bob('GET', `/api/files/${fileId}`, undefined, { 'If-None-Match': `"${up.body.sha256}"` })).status, 304)
})

test('files: private to the account', async () => {
  assert.equal((await alice('GET', `/api/files/${fileId}`)).status, 404, "alice can't read bob's file, even as the extension's author")
  assert.equal((await alice('GET', '/api/files?plugin=alice/research')).body.files.length, 0)
  assert.equal((await alice('DELETE', `/api/files/${fileId}?plugin=alice/research`, {})).status, 404)
  assert.equal((await client()('GET', `/api/files/${fileId}`)).status, 401, 'signed out')
})

test('files: only an installed, switched-on extension uploads; each lists and deletes only its own', async () => {
  assert.equal((await alice('POST', '/api/files', { plugin: 'alice/research', name: 'a.png', type: 'image/png', data: b64(PNG) })).status, 403, 'alice never installed it')
  assert.equal((await bob('POST', '/api/files', { plugin: 'alice/other', name: 'a.png', data: b64(PNG) })).status, 403)
  assert.equal((await bob('POST', '/api/files', { plugin: '../etc', name: 'a.png', data: b64(PNG) })).status, 400)
  assert.equal((await bob('DELETE', `/api/files/${fileId}?plugin=alice/other`, {})).status, 404, "another extension can't delete it")
  await confirm(bob, 'do=toggle&pkg=alice/research&on=0')
  assert.equal((await bob('POST', '/api/files', { plugin: 'alice/research', name: 'b.png', data: b64(PNG) })).status, 403, 'switched off')
  assert.equal((await bob('GET', `/api/files/${fileId}`)).status, 200, 'what it saved stays readable')
  await confirm(bob, 'do=toggle&pkg=alice/research&on=1')
})

test('files: types that could run script are downloads; SVG is sandboxed', async () => {
  const html = await bob('POST', '/api/files', { plugin: 'alice/research', name: 'x.html', type: 'text/html', data: b64('<script>alert(1)</script>') })
  const h = await bob('GET', `/api/files/${html.body.id}`)
  assert.equal(h.headers.get('content-type'), 'application/octet-stream')
  assert.match(h.headers.get('content-disposition'), /^attachment;/)
  const svg = await bob('POST', '/api/files', { plugin: 'alice/research', name: 'f.svg', type: 'image/svg+xml', data: b64('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>') })
  assert.match((await bob('GET', `/api/files/${svg.body.id}`)).headers.get('content-security-policy'), /default-src 'none'.*sandbox/)
  assert.equal((await bob('DELETE', `/api/files/${html.body.id}?plugin=alice/research`, {})).status, 200)
  assert.equal((await bob('GET', `/api/files/${html.body.id}`)).status, 404, 'deleted')
})

test('files: limits', async () => {
  assert.equal((await bob('POST', '/api/files', { plugin: 'alice/research', name: 'e', data: '' })).status, 400, 'empty')
  const big = Buffer.alloc(FILE_LIMITS.fileBytes + 1, 1)
  assert.equal((await bob('POST', '/api/files', { plugin: 'alice/research', name: 'big.bin', data: b64(big) })).status, 413, 'over 10 MB')
  assert.equal(cleanName('a/b\\c\u0000.png'), 'a_b_c.png')
  assert.equal(cleanName(''), 'file')
  assert.equal(cleanType('text/csv; charset=utf-8'), 'text/csv')
  assert.equal(cleanType('nonsense'), 'application/octet-stream')
})

test('files: an idempotency key returns the file already saved; a sha256 that differs saves nothing', async () => {
  const one = await bob('POST', '/api/files', { plugin: 'alice/research', name: 'k.png', type: 'image/png', data: b64(PNG), key: 'fig-35-1' })
  assert.equal(one.status, 201, one.text)
  const again = await bob('POST', '/api/files', { plugin: 'alice/research', name: 'k.png', type: 'image/png', data: b64(PNG), key: 'fig-35-1' })
  assert.equal(again.body.id, one.body.id, 'a retry gets the same file')
  assert.equal(again.body.reused, true)
  assert.equal((await bob('POST', '/api/files', { plugin: 'alice/research', name: 'k.png', data: b64('other bytes'), key: 'fig-35-1' })).status, 409, 'the key named other bytes')
  assert.equal((await bob('POST', '/api/files', { plugin: 'alice/research', name: 'k.png', data: b64(PNG), key: 'has space' })).status, 400)
  const before = (await bob('GET', '/api/files?plugin=alice/research')).body.files.length
  const wrong = await bob('POST', '/api/files', { plugin: 'alice/research', name: 's.png', data: b64(PNG), sha256: '0'.repeat(64) })
  assert.equal(wrong.status, 422)
  assert.match(wrong.body.error, /nothing was saved/)
  assert.equal((await bob('GET', '/api/files?plugin=alice/research')).body.files.length, before)
  const right = await bob('POST', '/api/files', { plugin: 'alice/research', name: 's.png', data: b64(PNG), sha256: crypto.createHash('sha256').update(PNG).digest('hex') })
  assert.equal(right.status, 201)
})

test('files: a big image gets a thumbnail on the server; lists hide it; it goes with the file', async (t) => {
  const sharp = await loadSharp()
  if (!sharp) return t.skip('sharp is not installed')
  const raw = crypto.randomBytes(900 * 600 * 3)
  const big = await sharp(raw, { raw: { width: 900, height: 600, channels: 3 } }).png().toBuffer()
  assert.ok(big.length > THUMB.minBytes)
  const up = await bob('POST', '/api/files', { plugin: 'alice/research', name: 'full.png', type: 'image/png', data: b64(big) })
  assert.equal(up.status, 201, up.text)
  assert.equal(up.body.thumb, true)
  const ls = (await bob('GET', '/api/files?plugin=alice/research')).body.files
  assert.equal(ls.filter((f) => /thumb/.test(f.name)).length, 0, 'the thumbnail is not listed')
  assert.equal(ls.find((f) => f.id === up.body.id).thumb, true)
  const th = await bob('GET', `/api/files/${up.body.id}?size=thumb`)
  assert.equal(th.status, 200)
  assert.equal(th.headers.get('content-type'), 'image/webp')
  const m = await sharp(th.bytes).metadata()
  assert.equal(Math.max(m.width, m.height), THUMB.px)
  assert.ok((await bob('GET', `/api/files/${up.body.id}`)).bytes.equals(big), 'the original stays full size')
  assert.ok((await bob('GET', `/api/files/${fileId}?size=thumb`)).bytes.equals(PNG), 'no thumbnail: the file itself')
  assert.equal((await alice('GET', `/api/files/${up.body.id}?size=thumb`)).status, 404, 'private, thumbnail too')
  assert.equal((await bob('DELETE', `/api/files/${up.body.id}?plugin=alice/research`, {})).status, 200)
  assert.equal((await conn.pool.query('select count(*)::int as n from ext_files where variant_of = $1', [up.body.id])).rows[0].n, 0)
})

test('files: deleting the account deletes its files', async () => {
  const before = await conn.pool.query('select count(*)::int as n from ext_files')
  assert.ok(before.rows[0].n > 0)
  await conn.pool.query("delete from users where email = 'bob@x.test'")
  assert.equal((await conn.pool.query('select count(*)::int as n from ext_files')).rows[0].n, 0)
})
