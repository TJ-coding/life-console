// The service worker must not proxy pages that rely on the browser's Fetch Metadata
// (the trusted page and the OAuth consent page): a fetch from a worker loses
// Sec-Fetch-Dest/Mode, so those pages would refuse to render.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'

const ORIGIN = 'https://life-console.test'

function loadWorker() {
  const listeners = new Map()
  let fetched = 0
  const context = {
    URL,
    location: { origin: ORIGIN },
    self: {
      addEventListener: (type, fn) => listeners.set(type, fn),
      skipWaiting() {},
      clients: { claim: async () => {} },
      registration: {},
    },
    caches: {
      open: async () => ({ put: async () => {}, addAll: async () => {} }),
      match: async () => undefined,
      keys: async () => [],
      delete: async () => true,
    },
    fetch: async () => { fetched++; return { ok: false, type: 'basic', redirected: false, headers: new Map() } },
    console,
  }
  vm.runInNewContext(fs.readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8'), context)
  const fetchHandler = listeners.get('fetch')
  assert.equal(typeof fetchHandler, 'function', 'sw.js registers a fetch handler')
  return { fetchHandler, fetched: () => fetched }
}

/** Dispatch a navigation-shaped fetch event and report whether the worker handled it. */
function navigate(fetchHandler, path, mode = 'navigate') {
  let handled = false
  fetchHandler({
    request: { method: 'GET', url: `${ORIGIN}${path}`, mode },
    respondWith: () => { handled = true },
  })
  return handled
}

test('service worker leaves the trusted page, OAuth consent and well-known metadata to the network', () => {
  const { fetchHandler } = loadWorker()
  for (const path of ['/trust', '/oauth/authorize?response_type=code', '/oauth/token', '/.well-known/oauth-protected-resource']) {
    assert.equal(navigate(fetchHandler, path), false, `${path} must not be proxied by the service worker`)
  }
})

test('service worker still serves app navigations and assets', () => {
  const { fetchHandler } = loadWorker()
  assert.equal(navigate(fetchHandler, '/'), true, 'the app shell is still cached offline')
  assert.equal(navigate(fetchHandler, '/#/today'), true)
  assert.equal(navigate(fetchHandler, '/assets/app-123.js', 'no-cors'), true)
})
