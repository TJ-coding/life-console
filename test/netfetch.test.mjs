// Internet for extensions (server/netfetch.mjs): only declared sites of an installed extension, https GET, no private
// addresses, cached. No database: the installs and the network are stand-ins.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createNet, publicLookup, NET_TTL } from '../server/netfetch.mjs'

const installs = { 'u1|tj/nisa': ['query1.finance.yahoo.com', 'fred.stlouisfed.org'], 'u1|tj/quiet': [] }
const setup = () => {
  const calls = []
  let t = 1000
  const net = createNet({
    sitesOf: async (uid, plugin) => installs[`${uid}|${plugin}`] ?? null,
    get: async (url) => { calls.push(url.href); return { status: 200, type: 'application/json', body: Buffer.from(JSON.stringify({ n: calls.length })) } },
    now: () => t,
  })
  return { net, calls, tick: (ms) => { t += ms } }
}
const code = async (p) => { try { await p; return 200 } catch (e) { return e.status } }

test('net: fetches a declared site for an installed extension, parses JSON, caches for 15 minutes', async () => {
  const { net, calls, tick } = setup()
  const url = 'https://query1.finance.yahoo.com/v8/finance/chart/VT?interval=1mo&range=5y'
  const a = await net.fetchFor('u1', { plugin: 'tj/nisa', url })
  assert.deepEqual(a.json, { n: 1 })
  const b = await net.fetchFor('u1', { plugin: 'tj/nisa', url: url + '#frag' })
  assert.equal(b.cached, true); assert.equal(calls.length, 1, 'the same address within 15 minutes: from the cache')
  tick(NET_TTL + 1)
  assert.deepEqual((await net.fetchFor('u1', { plugin: 'tj/nisa', url })).json, { n: 2 }, 'fetched again after 15 minutes')
})

test('net: refuses what the extension did not declare, other accounts, and unsafe addresses', async () => {
  const { net, calls } = setup()
  assert.equal(await code(net.fetchFor('u1', { plugin: 'tj/nisa', url: 'https://evil.test/x' })), 403, 'a site it did not declare')
  assert.equal(await code(net.fetchFor('u1', { plugin: 'tj/nisa', url: 'https://finance.yahoo.com/x' })), 403, 'exact host names only')
  assert.equal(await code(net.fetchFor('u1', { plugin: 'tj/quiet', url: 'https://fred.stlouisfed.org/x' })), 403, 'declares no sites')
  assert.equal(await code(net.fetchFor('u2', { plugin: 'tj/nisa', url: 'https://fred.stlouisfed.org/x' })), 403, 'not installed for this account')
  assert.equal(await code(net.fetchFor('u1', { plugin: 'tj/nisa', url: 'http://fred.stlouisfed.org/x' })), 400, 'https only')
  assert.equal(await code(net.fetchFor('u1', { plugin: 'tj/nisa', url: 'https://a:b@fred.stlouisfed.org/x' })), 400, 'no credentials')
  assert.equal(await code(net.fetchFor('u1', { plugin: 'tj/nisa', url: 'https://fred.stlouisfed.org:8443/x' })), 400, 'standard port')
  assert.equal(await code(net.fetchFor('u1', { plugin: 'tj/nisa', url: 'not a url' })), 400)
  assert.equal(calls.length, 0, 'none of these reached the network')
})

test('net: the connection itself refuses private addresses', async () => {
  const fake = (addrs) => (host, opts, cb) => cb(null, addrs)
  const run = (addrs, opts = {}) => new Promise((resolve) => publicLookup(fake(addrs))('x.test', opts, (err, a) => resolve(err ? err.code : a)))
  assert.equal(await run([{ address: '10.1.2.3', family: 4 }]), 'EPRIVATE')
  assert.equal(await run([{ address: '93.184.216.34', family: 4 }, { address: '127.0.0.1', family: 4 }]), 'EPRIVATE', 'any private address refuses the name')
  assert.equal(await run([{ address: 'fd00::1', family: 6 }]), 'EPRIVATE')
  assert.equal(await run([{ address: '93.184.216.34', family: 4 }]), '93.184.216.34')
})
