// Internet for extensions: public data from the sites an extension says it uses (`says.internet` in its manifest,
// shown when you install it). Most data sites (Yahoo Finance, FRED…) don't let other web pages read them (no CORS),
// so a browser extension can't fetch them itself; the server fetches for it, with these limits:
//   · only the sites the installed, switched-on version of that extension declares (exact host names)
//   · GET over https, no user name or password in the address, standard port, redirects not followed
//   · never a private address: checked on the connection itself, so a name can't switch address in between
//   · nothing of the person is sent (no cookies, no keys, a plain client name); answers up to 2 MB, 15 s timeout
//   · the same address within 15 minutes gets the cached answer (public data: the same for everyone)
// What this is not: a security boundary between extensions. Extensions run in the page, so one could name another
// one's id; the check keeps this from being an open proxy (only sites some extension you installed declares) and
// keeps honest extensions to what they told you. Keys and accounts go through connections (vault.mjs) instead.
import dns from 'node:dns'
import https from 'node:https'
import { httpError } from './auth.mjs'
import { isPrivateAddress } from './vault.mjs'

export const NET_MAX = 2 * 1024 * 1024
export const NET_TTL = 15 * 60 * 1000
const CACHE_MAX = 300

/** A lookup that refuses private addresses: used by the connection itself. */
export function publicLookup(lookup = dns.lookup) {
  return (host, opts, cb) => {
    lookup(host, { ...opts, all: true }, (err, addrs) => {
      if (err) return cb(err)
      const list = Array.isArray(addrs) ? addrs : [{ address: addrs, family: opts?.family || 4 }]
      if (!list.length || list.some((a) => isPrivateAddress(a.address))) {
        const e = new Error(`${host} isn't a public address`); e.code = 'EPRIVATE'; return cb(e)
      }
      if (opts?.all) return cb(null, list)
      cb(null, list[0].address, list[0].family)
    })
  }
}

/** One GET with the checked lookup. → { status, type, body: Buffer } */
export function httpsGet(url, { lookup = publicLookup(), timeout = 15000, max = NET_MAX } = {}) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { lookup, headers: { 'User-Agent': 'LifeConsole-Fetch/1', Accept: '*/*' }, timeout }, (res) => {
      const chunks = []; let size = 0
      res.on('data', (c) => {
        size += c.length
        if (size > max) { req.destroy(); reject(httpError(502, 'the answer was larger than 2 MB')); return }
        chunks.push(c)
      })
      res.on('end', () => resolve({ status: res.statusCode, type: String(res.headers['content-type'] ?? ''), body: Buffer.concat(chunks) }))
      res.on('error', reject)
    })
    req.on('timeout', () => { req.destroy(); reject(httpError(502, 'the other site took too long')) })
    req.on('error', (e) => reject(e.status ? e : httpError(e.code === 'EPRIVATE' ? 403 : 502, e.code === 'EPRIVATE' ? e.message : 'could not reach the other site')))
  })
}

/**
 * sitesOf(uid, plugin) → the host names that extension's installed, switched-on version declares (or null when it
 * isn't installed). get(uid, { plugin, url }) → { status, type, text } (json parsed into `json` when it is JSON).
 */
export function createNet({ sitesOf, get = httpsGet, now = () => Date.now() }) {
  const cache = new Map()
  async function fetchFor(uid, b = {}) {
    const plugin = String(b.plugin ?? '')
    let url
    try { url = new URL(String(b.url ?? '')) } catch { throw httpError(400, 'url must be a full https:// address') }
    if (url.protocol !== 'https:') throw httpError(400, 'https only')
    if (url.username || url.password) throw httpError(400, 'no user name or password in the url')
    if (url.port && url.port !== '443') throw httpError(400, 'standard https port only')
    const sites = await sitesOf(uid, plugin)
    if (!sites) throw httpError(403, `${plugin || 'This extension'} isn't installed and switched on`)
    const host = url.hostname.toLowerCase()
    if (!sites.map((s) => String(s).toLowerCase()).includes(host)) {
      throw httpError(403, `${plugin} doesn't say it uses ${host} (it says: ${sites.length ? sites.join(', ') : 'no sites'})`)
    }
    url.hash = ''
    const key = url.href
    const hit = cache.get(key)
    if (hit && now() - hit.at < NET_TTL) return { ...hit.out, cached: true }
    const r = await get(url)
    const text = r.body.toString('utf8')
    let json
    if (/json/i.test(r.type)) try { json = JSON.parse(text) } catch { /* not JSON after all */ }
    const out = { status: r.status, type: r.type, ...(json !== undefined ? { json } : { text }) }
    if (r.status >= 200 && r.status < 300) {
      cache.set(key, { at: now(), out })
      if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value)
    }
    return out
  }
  return { fetchFor }
}
