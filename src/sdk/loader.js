// Loads the Public plugins installed for this account (the registry, consented on the trusted page) and adds them
// to the console. Safe mode starts without them: `?safe=1`, a link from the trusted page, or automatically when the
// last start crashed while plugins were loading. Core plugins don't go through here: they ship with the app.
import { reactive } from 'vue'
import { setPublicPlugins, registry } from './index.js'
import { setVocabulary, makeLc } from './lc.js'
import { toModule, vocabOf, sdkOk, readsOfSays } from './manifest.js'
import PluginPage from '../views/PluginPage.vue'

const LOADING = 'life-console/plugins-loading'
export const plugins = reactive({ status: 'idle', safe: false, crashed: false, installed: [], failed: {}, conflicts: [], highlight: null, dev: null })
// start() runs once per loaded file: reloading for a live test must not start the other extensions twice
const started = new Set()

function wantsSafe() {
  try {
    if (new URLSearchParams(location.search).has('safe') || /[?&]safe=1/.test(location.hash)) return 'asked'
    if (sessionStorage.getItem('life-console/safe') === '1') return 'asked'
    if (localStorage.getItem(LOADING)) return 'crashed' // the last start never finished loading plugins
  } catch { /* storage off */ }
  return null
}
export function leaveSafeMode() {
  try { sessionStorage.removeItem('life-console/safe'); localStorage.removeItem(LOADING) } catch { /* ignore */ }
  location.href = location.pathname + location.hash.replace(/[?&]safe=1/, '')
}

let styleEls = []
function applyStyles(list) {
  for (const el of styleEls) el.remove()
  styleEls = list.map((s) => {
    const el = document.createElement('style')
    el.dataset.plugin = s.module
    // a theme plugin styles the whole app; anything else only its own parts, which render in a Shadow DOM anyway
    el.textContent = s.global ? s.css : `[data-plugin="${s.module}"]{}\n${s.css.replace(/(^|})\s*([^{}@]+)\{/g, (m, a, sel) => `${a}\n${sel.split(',').map((x) => `[data-plugin="${s.module}"] ${x.trim()}`).join(',')}{`)}`
    document.head.appendChild(el)
    return el
  })
}

/** The installed list and any live test, fetched together (two requests in parallel, not one after the other). */
async function fetchLists(safe) {
  const [inst, dev] = await Promise.all([
    fetch('/api/plugins/installed', { credentials: 'same-origin' }).then(async (r) => (r.ok ? { list: (await r.json()).plugins ?? [] } : { status: r.status === 401 ? 'signed-out' : 'none' }), () => ({ status: 'offline' })),
    // a live test is never run in safe mode
    safe ? null : fetch('/api/workshop/dev', { credentials: 'same-origin' }).then((r) => (r.ok ? r.json() : null), () => null),
  ])
  return { ...inst, dev }
}

// Started as soon as we know who is signed in (preloadPlugins), before the planner has synced; loadPlugins uses it.
let early = null
const preloaded = new Set()
/**
 * Ask for every installed extension's files at once, while the planner syncs. A module only names its imports once
 * it has arrived, so without this the browser finds an extension's files one level at a time (index.js → page.js →
 * …), a round trip each, and extensions one after another: seconds over a slow link. <link rel=modulepreload>
 * fetches and parses; nothing runs until loadPlugins imports them, in the same order as before.
 */
export function preloadPlugins() {
  if (early || wantsSafe()) return
  early = fetchLists(false)
  early.then(({ list }) => {
    for (const p of list ?? []) {
      if (p.enabled === false) continue
      for (const href of p.preload ?? []) {
        if (preloaded.has(href)) continue
        preloaded.add(href)
        const l = document.createElement('link')
        l.rel = 'modulepreload'
        l.href = href
        document.head.appendChild(l)
      }
    }
  })
}

/** Fetch the installed list and load each plugin. Never throws: a plugin that fails is skipped and listed. */
export async function loadPlugins() {
  const safe = wantsSafe()
  plugins.safe = !!safe
  plugins.crashed = safe === 'crashed'
  if (safe === 'asked') try { sessionStorage.setItem('life-console/safe', '1') } catch { /* ignore */ }
  // the early fetch is used once; a later reload (a live test changed) asks again
  const got = early && !safe ? await early : await fetchLists(!!safe)
  early = null
  if (!got.list) { plugins.status = got.status; return }
  let list = got.list
  plugins.installed = list
  // auto-update (switched on per extension on the trusted page) moved these to a newer version just now: say so
  const auto = list.filter((p) => p.autoUpdatedFrom)
  if (auto.length) import('../store.js').then(({ toast }) => toast(auto.length === 1 ? `${auto[0].title} updated automatically: ${auto[0].autoUpdatedFrom} → ${auto[0].version}` : `${auto.length} extensions updated automatically`), () => {})
  // a live test (consented on the trusted page): the workshop's draft runs too, in place of the installed version
  // it edits. Never in safe mode. Its code comes from the server only while the test is on and passes the checks.
  plugins.dev = null
  const d = safe ? null : got.dev
  if (d?.on && d.key) {
    // one test can hold several drafts (two Claude sessions, two extensions); each replaces what it edits
    const drafts = d.drafts ?? [{ pkg: d.pkg, key: d.key }]
    plugins.dev = { ...d, drafts }
    for (const x of drafts) delete plugins.failed[x.pkg]
    list = [...list.filter((p) => !drafts.some((x) => x.pkg === p.pkg)), ...drafts.map((x) => ({ pkg: x.pkg, enabled: true, devKey: x.key }))]
  }
  if (safe || !list.length) { plugins.status = safe ? 'safe' : 'none'; if (safe === 'crashed') try { localStorage.removeItem(LOADING) } catch { /* ignore */ } return }
  try { localStorage.setItem(LOADING, String(Date.now())) } catch { /* ignore */ }
  plugins.status = 'loading'
  // where Core modules live, for plugins that replace one
  const replacedPaths = {}
  for (const m of registry.modules) if (m.routes?.[0] && !m.tier) replacedPaths[m.id] = { path: m.routes[0].path, name: m.routes[0].name, navKey: m.nav?.[0]?.key }
  // all at once (each import fetches its whole file graph), then kept in the installed order
  const results = await Promise.all(list.filter((x) => x.enabled !== false).map(async (p) => {
    // its files sit side by side under one address, so its relative imports ('./layout.js') resolve
    const src = p.devKey ? `/api/workshop/dev/code/${p.devKey}/index.js` : `/api/registry/code/${p.hash}/index.js`
    try {
      const mod = await import(/* @vite-ignore */ src)
      const manifest = mod.default
      if (!manifest || typeof manifest !== 'object') throw new Error('the file has no default export')
      if (!sdkOk(manifest.sdk ?? 1)) throw new Error(`needs SDK ${manifest.sdk}; this server runs SDK 1`)
      // what it may read of other extensions: what the person saw at install (the registry's copy), not the code's say-so
      return { pkg: p.pkg, manifest, src, reads: p.devKey ? readsOfSays(manifest.says) : readsOfSays(p.says) }
    } catch (e) {
      plugins.failed[p.pkg] = String(e.message ?? e)
      return null
    }
  }))
  const loaded = results.filter(Boolean)
  const tax = setVocabulary(loaded.map(({ pkg, manifest, reads }) => vocabOf(pkg, manifest, { reads })))
  const next = setPublicPlugins(loaded.map(({ pkg, manifest }) => toModule(pkg, manifest, { PageComponent: PluginPage, replacedPaths })))
  plugins.conflicts = [...next.conflicts, ...tax.problems]
  applyStyles(next.styles)
  for (const { pkg, manifest, src } of loaded) {
    if (started.has(src)) continue
    started.add(src)
    if (typeof manifest.start === 'function') try { manifest.start(makeLc(pkg)) } catch (e) { plugins.failed[pkg] = `start: ${e.message}` }
  }
  plugins.status = 'ready'
  // still alive a few seconds after loading: this start didn't crash
  setTimeout(() => { try { localStorage.removeItem(LOADING) } catch { /* ignore */ } }, 4000)
}
