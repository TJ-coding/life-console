<script setup>
import { undo, redo } from './undo'
import { installBoxSelect } from './boxSelect'
installBoxSelect() // ISS-29: drag a box on a timeline to select blocks
import { computed, onMounted, onBeforeUnmount, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ui, state, todayISO, sendToNextDay, wd, isoWeek, pad, stampNext, tickTodo, updateTodo, addDays, toast, toggleTheme, STAMPS, moveSelected, isOverdue, shiftSelected, removeSelected, clearBlockSel, isLeaf, archiveTodo } from './store'
import { registry } from './sdk'
import { edition, editions, setEdition, isEnabled, feature } from './edition'
import CommandPalette from './components/CommandPalette.vue'
import TodoDrawer from './components/TodoDrawer.vue'
import SplitDialog from './components/SplitDialog.vue'
import BlockDialog from './components/BlockDialog.vue'
import DeadlineDialog from './components/DeadlineDialog.vue'
import IssueDialog from './components/IssueDialog.vue'
import IssueFixedNote from './components/IssueFixedNote.vue'
import SelectionBar from './components/SelectionBar.vue'
import ContextMenu from './components/ContextMenu.vue'
import { issues, openIssueDialog, openCount as openIssueCount } from './issues'
import { useNow } from './now'
import { sync, chooseSync, leaveGuest } from './sync'
import { auth } from './auth'
import { serverUpdate, showBanner as showUpdate, dismissBanner as dismissUpdate } from './updates'
import AuthScreen from './components/AuthScreen.vue'
import TourOverlay from './components/TourOverlay.vue'
import PluginPart from './components/PluginPart.vue'
import { makeLc } from './sdk/lc.js'
import { typingIn, textFieldIn, fromPart } from './keys.js'
import { plugins as loadedPlugins } from './sdk/loader.js'
import { stopDevTest } from './live.js'

const SYNC_TEXT = { outdated: 'RELOAD', choose: 'CHOOSE', starting: '…', local: 'LOCAL', syncing: 'SAVING', synced: 'SYNCED', offline: 'OFFLINE', 'signed-out': 'SIGNED OUT', guest: 'GUEST', error: 'ERROR' }
const SYNC_ICON = { outdated: 'system_update', choose: 'sync_problem', starting: 'sync', local: 'save', syncing: 'sync', synced: 'cloud_done', offline: 'cloud_off', 'signed-out': 'lock', guest: 'person_off', error: 'error' }
// sidebar and phone tab bar: the modules' entries in module order (modules/index.js), only those this edition shows
const NAV = computed(() => registry.nav.filter((n) => isEnabled(n.module)))
const TABS = computed(() => registry.tabs.filter((n) => isEnabled(n.module)))

// "What now" — shown in the top bar on every screen and in the browser tab title.
const now = useNow()
const headline = now.headline
watch(() => `${headline.value.state === 'busy' ? '▶ ' : ''}${headline.value.text} · ${headline.value.meta}`, (s) => {
  document.title = `${s} — ${edition.value.name}`
}, { immediate: true })

const route = useRoute()
const router = useRouter()
// a schedule selection belongs to the screen it was made on
watch(() => route.path, () => clearBlockSel())

const clock = computed(() => {
  const n = ui.now
  return `${pad(n.getHours())}:${pad(n.getMinutes())}:${pad(n.getSeconds())}`
})
const T = computed(() => todayISO())
const reload = () => window.location.reload()

/** Nobody signed in (or a password-reset link is open): the sign-in screen replaces the app, unless they chose to try it first. */
const showAuth = computed(() => (auth.status === 'signed-out' && !auth.guest) || !!auth.resetToken)
// a new account's demo planner carries tour: 'pending'; start the tour once the first sync has settled, so an
// existing account signing in on a new device (whose server copy has no pending tour) never sees it
watch(() => state.tour === 'pending' && !showAuth.value && ['synced', 'local', 'guest'].includes(sync.status) && !route.meta.bare, (go) => {
  if (go) setTimeout(() => { if (state.tour === 'pending' && !showAuth.value) ui.tourOpen = true }, 600)
}, { immediate: true })
const openCount = computed(() => state.todos.filter((t) => !t.done && isLeaf(t)).length)
const overdueCount = computed(() => { void ui.now.getMinutes(); return state.deadlines.filter(isOverdue).length })
const activeKey = computed(() => (route.name === 'module' ? route.params.module : route.meta.nav ?? route.name)) // meta.nav: e.g. /day/… lights Today

// the left menu is hideable on desktop; the choice is remembered per device
// a device that hasn't chosen yet follows the edition (Minimalist starts with it collapsed)
const sideOpen = ref((() => { try { const v = localStorage.getItem('life-console/sidebar'); return v ? v !== 'hidden' : edition.value.sidebar !== 'collapsed' } catch { return true } })())
// Focus mode starts without the menu; the menu button opens it there (ISS-27), and it's closed again
// on the next visit. That choice isn't remembered, so it never changes the desktop setting.
const focusSide = ref(false)
watch(() => route.name, (n) => { if (n !== 'focus') focusSide.value = false })
const inFocus = computed(() => route.name === 'focus')
const sideShown = computed(() => (inFocus.value ? focusSide.value : !route.meta.bare && sideOpen.value))
function toggleSide() {
  if (inFocus.value) { focusSide.value = !focusSide.value; return }
  sideOpen.value = !sideOpen.value
  try { localStorage.setItem('life-console/sidebar', sideOpen.value ? 'open' : 'hidden') } catch { /* ignore */ }
}
const sideIcon = computed(() => (sideShown.value ? 'menu' : 'menu_open'))

function openPalette(mode) {
  ui.paletteMode = mode
  ui.palette = true
}

let gPending = false
let gTimer
function onKey(e) {
  if (showAuth.value) return // the sign-in screen is up: no app shortcuts
  // an extension that handled the key itself (preventDefault, e.g. arrow keys moving its own item) keeps it
  if (fromPart(e) && e.defaultPrevented) return
  // a plugin that replaces the shortcuts (replaces: ['core/shortcuts']) sees keys first; returning true consumes one
  const sk = registry.shell?.shortcuts
  if (sk?.part?.keydown) {
    try { if (sk.part.keydown(e, makeLc(registry.byId[sk.module]?.pkg ?? sk.module)) === true) return } catch (err) { console.warn('[plugin] shortcuts', err) }
  }
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault()
    ui.palette ? (ui.palette = false) : openPalette('cmd')
    return
  }
  if (e.key === 'Escape') {
    if (issues.dialog) issues.dialog = null
    else if (ui.deadlineId) ui.deadlineId = null
    else if (ui.blockId) ui.blockId = null
    else if (ui.splitId) ui.splitId = null
    else if (ui.palette) ui.palette = false
    else if (ui.drawerId) ui.drawerId = null
    else if (ui.selBlocks.length) clearBlockSel()
    else if (['focus', 'briefing', 'debrief'].includes(route.name)) router.push('/')
    else ui.selectedId = null
    return
  }
  // ISS-30: undo / redo — except in a text field, where the browser's own undo of the typing applies
  const zKey = e.key.toLowerCase()
  if ((e.metaKey || e.ctrlKey) && !e.altKey && (zKey === 'z' || (zKey === 'y' && e.ctrlKey && !e.metaKey))) {
    if (textFieldIn(e) || ui.palette || issues.dialog) return
    e.preventDefault()
    const isRedo = zKey === 'y' || e.shiftKey
    const ok = isRedo ? redo() : undo()
    toast(ok ? (isRedo ? 'Redone' : 'Undone') : (isRedo ? 'Nothing to redo' : 'Nothing to undo'))
    return
  }
  // typing in a field, also inside an extension's part (src/keys.js: the event is retargeted out of its shadow root)
  if (typingIn(e) || ui.palette || ui.splitId || ui.deadlineId || ui.blockId || issues.dialog) return
  // schedule multi-select: arrows move the selected blocks, Delete takes them off the schedule
  if (ui.selBlocks.length && !e.metaKey && !e.ctrlKey && !e.altKey) {
    const step = e.shiftKey ? 60 : 15
    const act = { ArrowUp: () => shiftSelected(-step), ArrowDown: () => shiftSelected(step), ArrowLeft: () => shiftSelected(0, -1), ArrowRight: () => shiftSelected(0, 1), Delete: removeSelected, Backspace: removeSelected }[e.key]
    if (act) { e.preventDefault(); act(); return }
  }
  if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown') && ui.selectedId) {
    e.preventDefault()
    const t = moveSelected(e.key === 'ArrowUp' ? -1 : 1)
    if (t) toast(`${t.id} · P${t.priority}`)
    return
  }
  if (e.metaKey || e.ctrlKey || e.altKey) return
  const k = e.key.toLowerCase()

  if (gPending) {
    gPending = false
    clearTimeout(gTimer)
    const to = isEnabled(registry.chordModule[k]) ? registry.chords[k] : null // G-chords come from the modules this edition shows
    if (to) { router.push(to); e.preventDefault() }
    return
  }
  // list navigation over whatever the current view exposes in ui.visibleIds
  if (k === 'j' || k === 'arrowdown' || k === 'k' || k === 'arrowup') {
    const ids = ui.visibleIds
    if (!ids.length) return
    e.preventDefault()
    const cur = ids.indexOf(ui.selectedId)
    const dir = k === 'j' || k === 'arrowdown' ? 1 : -1
    ui.selectedId = ids[cur < 0 ? 0 : Math.max(0, Math.min(ids.length - 1, cur + dir))]
    if (ui.drawerId) ui.drawerId = ui.selectedId
    return
  }
  // ISS-32: ← → step through days on Today / a day view, like [ ] (selected blocks took the arrows above)
  if ((k === 'arrowleft' || k === 'arrowright') && (route.name === 'today' || route.name === 'day')) {
    e.preventDefault()
    const d = addDays(route.params.date || todayISO(), k === 'arrowleft' ? -1 : 1)
    router.push(d === todayISO() ? '/' : `/day/${d}`)
    return
  }
  switch (k) {
    case 'g': gPending = true; gTimer = setTimeout(() => { gPending = false }, 1000); break
    case 't': router.push('/'); break
    case 'w': if (isEnabled('week')) router.push('/week'); break
    case 'n':
      e.preventDefault()
      if (route.name === 'week') ui.backlogFocus++ // Plan week: capture straight into the backlog panel
      else openPalette('add')
      break
    case '/': { // a screen's search box (Plan week backlog, Todos: ISS-44); elsewhere the command palette
      e.preventDefault()
      const box = [...document.querySelectorAll('[data-search]')].find((el) => el.offsetParent) // the one on screen
      const tog = document.querySelector('.srch-tog')
      if (box) box.focus()
      else if (tog?.offsetParent) tog.click() // Todos on a narrow screen: open its search row
      else openPalette('cmd')
      break
    }
    case 's': {
      if (!feature('stamps')) break
      const i = stampNext(T.value)
      toast(i < 0 ? 'Today is fully stamped 完' : `Stamped ${STAMPS[i]} for ${T.value}`)
      break
    }
    case 'i': e.preventDefault(); openIssueDialog(route); break // report an issue on this screen
    case 'f': if (isEnabled('focus')) router.push(route.name === 'focus' ? '/' : '/focus'); break
    case 'x': {
      // X = done on the selected todo, else on the todo you're currently doing
      const id = ui.selectedId ?? (now.current.value?.kind === 'todo' ? now.current.value.todoId : null)
      if (id) tickTodo(id) // a done task's toast offers Again next week
      break
    }
    case 'e': if (ui.selectedId) archiveTodo(ui.selectedId); break // archive (shelve) the selected todo, with Undo
    case 'enter': if (ui.selectedId) ui.drawerId = ui.selectedId; break
    case '>': if (ui.selectedId) sendToNextDay(ui.selectedId); break // ISS-31
    case '[':
    case ']': {
      const dir = k === '[' ? -1 : 1
      if (route.name === 'today' || route.name === 'day') {
        // day view: previous / next day
        const d = addDays(route.params.date || todayISO(), dir)
        router.push(d === todayISO() ? '/' : `/day/${d}`)
      } else if (isEnabled('week')) {
        ui.weekStart = addDays(ui.weekStart, dir * 7)
        if (route.name !== 'week') router.push('/week')
      }
      break
    }
    default:
      if (route.name === 'focus' && /^[1-3]$/.test(k)) {
        const id = ui.focusIds[+k - 1]
        if (id) tickTodo(id)
        return
      }
      if (/^[1-5]$/.test(k) && ui.selectedId) {
        updateTodo(ui.selectedId, { priority: +k })
        toast(`Priority P${k}`)
      }
  }
}
onMounted(() => window.addEventListener('keydown', onKey))
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))
</script>

<template>
  <AuthScreen v-if="showAuth" />
  <div v-else class="app" :class="{ bare: route.meta.bare && !sideShown, 'side-hidden': !sideShown }">
    <aside v-if="!route.meta.bare || sideShown" class="sidebar">
      <div class="brand">
        <img class="logo" src="/icons/brand-96.png" alt="" width="34" height="34" />
        <div>
          <div class="name">{{ edition.name.toUpperCase() }}</div>
          <div class="mono tiny muted">{{ edition.id === 'base' ? 'OP-DECK // v0.1 prototype' : 'by Life Console' }}</div>
        </div>
      </div>
      <button class="exec" @click="openPalette('cmd')">
        <span class="icon sm">terminal</span><span class="mono">EXECUTE</span><span class="spacer"></span><span class="kbd">⌘K</span>
      </button>
      <!-- a plugin that replaces the sidebar (replaces: ['core/sidebar']) draws it; safe mode brings ours back -->
      <PluginPart v-if="registry.shell?.sidebar" class="plugin-sidebar" :part="registry.shell.sidebar.part" :module="registry.shell.sidebar.module" :data="{ nav: NAV }" />
      <nav v-else>
        <router-link v-for="n in NAV" :key="n.key" :to="n.to" class="nav" :class="{ on: activeKey === n.key }">
          <span class="icon">{{ n.icon }}</span>
          <span class="grow">{{ n.label }}</span>
          <span v-if="n.key === 'todos'" class="mono tiny count">{{ openCount }}</span>
          <span v-else-if="n.key === 'deadlines' && overdueCount" class="mono tiny count over" title="Overdue">{{ overdueCount }}</span>
          <span v-else-if="n.key === 'issues' && openIssueCount()" class="mono tiny count" title="Open issues">{{ openIssueCount() }}</span>
          <span v-else-if="n.soon" class="mono tiny muted">soon</span>
        </router-link>
      </nav>
      <div class="spacer"></div>
      <div class="side-foot mono small">
        <router-link to="/settings" class="row synclink" :title="sync.message || 'Sync status'">
          <span class="icon sm muted">{{ SYNC_ICON[sync.status] }}</span><span class="muted grow">Sync</span>
          <span :class="sync.status === 'synced' ? 'ok' : ['signed-out', 'error'].includes(sync.status) ? 'danger' : 'warn'">{{ SYNC_TEXT[sync.status] }}</span>
        </router-link>
      </div>
    </aside>

    <div class="main">
      <header v-if="!route.meta.sheet" class="topbar">
        <button class="btn icon-only side-toggle" :title="sideShown ? 'Hide the left menu' : 'Show the left menu'" @click="toggleSide"><span class="icon sm">{{ sideIcon }}</span></button>
        <div class="crumb mono">
          <span class="muted">{{ route.meta.screen ?? 'S-??' }}</span>
          <span class="muted">/</span>
          <span>{{ route.name === 'module' ? route.params.module : route.meta.title }}</span>
        </div>
        <span class="spacer"></span>
        <label class="edsel" title="Which console this device shows (your data is the same in all of them)">
          <span class="icon sm muted">dashboard_customize</span>
          <select :value="edition.id" aria-label="Console" @change="setEdition($event.target.value)">
            <option v-for="e in editions" :key="e.id" :value="e.id">{{ e.short }}</option>
          </select>
        </label>
        <router-link v-if="route.name !== 'focus'" to="/focus" class="nowpill" :class="headline.state" :title="`${headline.text} — ${headline.meta} (F for focus mode)`">
          <span class="nowtag mono">{{ headline.state === 'busy' ? 'NOW' : headline.state === 'free' ? 'FREE' : 'IDLE' }}</span>
          <span class="ellipsis">{{ headline.short ?? headline.text }}</span>
          <span class="mono small muted">{{ headline.meta }}</span>
        </router-link>
        <span class="mono small pill"><span class="dot"></span>{{ T }} {{ wd(T) }} · W{{ isoWeek(T) }} · {{ clock }}</span>
        <button class="btn" @click="openPalette('add')"><span class="icon sm">add</span>New todo <span class="kbd">N</span></button>
        <button class="btn icon-only" title="Report an issue on this screen (I)" @click="openIssueDialog(route)"><span class="icon sm">bug_report</span></button>
        <button class="btn icon-only" :title="`Theme: ${ui.theme}`" @click="toggleTheme"><span class="icon sm">{{ ui.theme === 'dark' ? 'light_mode' : 'dark_mode' }}</span></button>
      </header>

      <main class="content">
        <div v-if="sync.outdated" class="banner update">
          <span class="icon sm">system_update</span>
          {{ sync.status === 'outdated' ? 'Your data was saved by a newer version of Life Console. Reload to continue syncing.' : 'Life Console was updated.' }}
          <button class="btn sm primary" @click="reload">Reload</button>
        </div>
        <div v-else-if="showUpdate()" class="banner update">
          <span class="icon sm">new_releases</span>
          <span class="grow">A newer Life Console is out for this server<span class="muted"> · {{ serverUpdate.info.changes.length || serverUpdate.info.behind }} change{{ (serverUpdate.info.changes.length || serverUpdate.info.behind) === 1 ? '' : 's' }} · <span class="mono">{{ serverUpdate.info.current.sha }} → {{ serverUpdate.info.latest.tag }}</span></span></span>
          <router-link class="btn sm primary" to="/settings#updates" @click="dismissUpdate">{{ serverUpdate.info.canApply ? 'Update' : 'How to update' }}</router-link>
          <button class="btn sm icon-only" title="Hide until the next version" @click="dismissUpdate"><span class="icon sm">close</span></button>
        </div>
        <div v-if="loadedPlugins.dev" class="banner devtest" role="status">
          <span class="icon sm">science</span>
          <span class="grow"><b>Live test</b> · {{ loadedPlugins.dev.drafts.length === 1 ? 'the draft' : 'the drafts' }} <span class="mono">{{ loadedPlugins.dev.drafts.map((x) => x.pkg).join(', ') }}</span> {{ loadedPlugins.dev.drafts.length === 1 ? 'runs' : 'run' }} on your real planner<span class="muted"> · until <span class="mono">{{ new Date(loadedPlugins.dev.until).toTimeString().slice(0, 5) }}</span></span></span>
          <button class="btn sm" @click="stopDevTest(false)">Stop</button>
          <button v-if="loadedPlugins.dev.undo" class="btn sm" @click="stopDevTest(true)">Stop and undo</button>
        </div>
        <div v-if="sync.status === 'guest'" class="banner guest">
          <span class="icon sm">person_off</span>
          <span class="grow">You're in the demo<span class="muted"> · changes stay in this browser</span></span>
          <button class="btn sm primary" @click="leaveGuest">Sign up to keep it</button>
        </div>
        <div v-if="sync.status === 'signed-out'" class="banner">
          <span class="icon sm">lock</span>Your sign-in expired, so changes aren't syncing.
          <button class="btn sm" @click="reload">Reload to sign in</button>
        </div>
        <router-view />
      </main>

      <nav v-if="!route.meta.sheet" class="tabbar" aria-label="Main">
        <router-link v-for="t in TABS" :key="t.key" :to="t.to" class="tab" :class="{ on: activeKey === t.key }">
          <span class="icon">{{ t.icon }}</span><span>{{ t.tab }}</span>
          <i v-if="t.key === 'deadlines' && overdueCount" class="tabbadge">{{ overdueCount }}</i>
        </router-link>
      </nav>

      <footer v-if="!route.meta.sheet" class="statusbar mono">
        <span><span class="kbd">⌘K</span> Command</span>
        <span><span class="kbd">N</span> New todo</span>
        <span v-if="feature('stamps')"><span class="kbd">S</span> Stamp</span>
        <span v-if="isEnabled('focus')"><span class="kbd">F</span> Focus</span>
        <span><span class="kbd">T</span> Today</span>
        <span v-if="isEnabled('week')"><span class="kbd">W</span> Week</span>
        <span><span class="kbd">[</span><span class="kbd">]</span> Prev/next</span>
        <span v-if="isEnabled('strategy')"><span class="kbd">G</span><span class="kbd">S</span> Strategy</span>
        <span><span class="kbd">J</span><span class="kbd">K</span> Move</span>
        <span><span class="kbd">X</span> Done</span>
        <span><span class="kbd">1–5</span> Priority</span>
        <span><span class="kbd">I</span> Report issue</span>
        <span><span class="kbd">⌥↑↓</span> Reorder</span>
        <span class="spacer"></span>
        <span v-if="ui.selectedId" class="info">SELECTED {{ ui.selectedId }}</span>
      </footer>
    </div>

    <CommandPalette />
    <TodoDrawer />
    <SplitDialog />
    <div v-if="sync.status === 'choose'" class="choose-scrim">
      <div class="choose panel" role="dialog" aria-label="Choose which planner to keep">
        <div class="panel-h"><span class="icon sm">sync_problem</span><h2>Which planner should this device use?</h2></div>
        <div class="panel-b col">
          <p class="small">This device already has planner data, and the server has a planner from another device
            (saved {{ sync.pending?.updatedAt ? new Date(sync.pending.updatedAt).toLocaleString() : '' }}{{ sync.pending?.device ? ' on ' + sync.pending.device : '' }}).
            They'll stay in sync from now on.</p>
          <button class="btn primary big" @click="chooseSync('server')"><span class="icon sm">cloud_download</span>Use the server's planner<small>recommended for a new phone or browser — this device's copy is replaced</small></button>
          <button class="btn big" @click="chooseSync('device')"><span class="icon sm">cloud_upload</span>Use this device's planner<small>replaces the server copy everywhere (the server keeps a backup)</small></button>
          <p class="tiny muted">Unsure? Export this device's data first in Settings → Data.</p>
        </div>
      </div>
    </div>
    <DeadlineDialog />
    <BlockDialog />
    <IssueDialog />
    <IssueFixedNote />
    <SelectionBar />
    <ContextMenu />
    <TourOverlay v-if="ui.tourOpen" />
    <div class="toast-live" aria-live="polite" aria-atomic="true">
    <transition name="fade">
      <div v-if="ui.toast" class="toast mono">
        <span class="toast-msg">{{ ui.toast }}</span>
        <button v-if="ui.toastAction" class="btn sm toast-act" @click="ui.toastAction.run(); ui.toast = ''; ui.toastAction = null"><span v-if="ui.toastAction.label === 'Undo'" class="icon sm">undo</span>{{ ui.toastAction.label }}</button>
      </div>
    </transition>
    </div>
  </div>
</template>

<style scoped>
.app { display: grid; grid-template-columns: 232px 1fr; height: 100vh; }
.app.bare, .app.side-hidden { grid-template-columns: 1fr; }
.app.side-hidden .sidebar { display: none; }
.nowpill { display: inline-flex; align-items: center; gap: 8px; height: 30px; max-width: 460px; min-width: 0; padding: 0 10px 0 4px; border: 1px solid var(--border); border-radius: 2px; color: var(--text); background: var(--surface-2); }
.nowpill:hover { border-color: var(--accent); }
.nowpill.busy { border-color: color-mix(in srgb, var(--stamp) 60%, var(--border)); }
.nowtag { padding: 2px 6px; border-radius: 2px; font-size: 10px; font-weight: 700; letter-spacing: 0.06em; background: var(--surface); color: var(--muted); border: 1px solid var(--border); }
.nowpill.busy .nowtag { background: var(--stamp); color: #fff; border-color: var(--stamp); }
.nowpill.free .nowtag { color: var(--accent); border-color: var(--accent); }
.sidebar { background: var(--surface); border-right: 1px solid var(--border); display: flex; flex-direction: column; padding: 14px 10px; gap: 12px; min-height: 0; }
.brand { display: flex; align-items: center; gap: 10px; padding: 2px 6px 10px; border-bottom: 1px solid var(--border); }
.logo { width: 34px; height: 34px; flex: none; border: 1px solid var(--border); border-radius: 4px; }
.name { font-weight: 700; letter-spacing: 0.02em; }
.exec { display: flex; align-items: center; gap: 8px; height: 32px; padding: 0 10px; background: var(--surface-2); border: 1px solid var(--border); border-radius: 2px; color: var(--accent); cursor: pointer; font-size: 12px; }
.exec:hover { border-color: var(--accent); }
nav { display: flex; flex-direction: column; gap: 2px; overflow: auto; }
.edsel { display: inline-flex; align-items: center; gap: 4px; height: 30px; padding: 0 4px 0 8px; border: 1px solid var(--border); border-radius: 2px; background: var(--surface); }
.edsel select { background: transparent; color: var(--text); border: 0; font: inherit; font-size: 12px; cursor: pointer; }
.edsel select:focus-visible { outline: 1px solid var(--accent); }
@media (max-width: 640px) { .edsel { display: none; } } /* phones: switch in Settings → Console or the palette */
.nav { display: flex; align-items: center; gap: 10px; height: 34px; padding: 0 10px; border-radius: 2px; color: var(--muted); }
.nav:hover { background: var(--surface-2); color: var(--text); }
.nav.on { background: var(--surface-2); color: var(--accent); box-shadow: inset 2px 0 0 var(--accent); }
.count.over { color: var(--danger); border-color: var(--danger); }
.count { border: 1px solid var(--border); border-radius: 2px; padding: 2px 5px; }
.side-foot { border-top: 1px solid var(--border); padding: 10px 6px 0; display: flex; flex-direction: column; gap: 8px; }
.main { display: flex; flex-direction: column; min-width: 0; min-height: 0; }
.topbar { height: 48px; flex: none; display: flex; align-items: center; gap: 10px; padding: 0 16px; border-bottom: 1px solid var(--border); background: var(--surface); }
.crumb { display: flex; gap: 8px; text-transform: uppercase; font-size: 12px; letter-spacing: 0.04em; }
/* the left menu is already replaced by the bottom tab bar on phones: toggle only makes sense on desktop */
.side-toggle { display: none; }
@media (min-width: 641px) { .side-toggle { display: inline-flex; } }
.pill { display: inline-flex; align-items: center; gap: 8px; height: 28px; padding: 0 10px; border: 1px solid var(--border); border-radius: 2px; background: var(--surface-2); }
.dot { width: 6px; height: 6px; border-radius: 50%; background: var(--accent); }
.content { flex: 1; overflow: auto; min-height: 0; }
.statusbar { height: 28px; flex: none; display: flex; align-items: center; gap: 16px; padding: 0 16px; border-top: 1px solid var(--border); background: var(--surface); font-size: 11px; color: var(--muted); overflow: hidden; white-space: nowrap; }
.statusbar .kbd { margin-right: 4px; }
.toast-act { margin-left: 10px; color: var(--text); }
.toast-live { position: fixed; left: 0; bottom: 0; width: 0; height: 0; } /* announces messages without taking space */
.toast { display: flex; align-items: center; position: fixed; bottom: 44px; left: 50%; transform: translateX(-50%); background: var(--surface-2); border: 1px solid var(--accent); color: var(--accent); padding: 8px 14px; border-radius: 2px; z-index: 60; font-size: 12px; }
.fade-enter-active, .fade-leave-active { transition: opacity 0.15s; }
.fade-enter-from, .fade-leave-to { opacity: 0; }
@media (max-width: 900px) {
  .app { grid-template-columns: 56px 1fr; }
  .brand > div, .exec .mono, .exec .kbd, .nav .grow, .nav .tiny, .side-foot { display: none; }
  .nav, .exec { justify-content: center; padding: 0; }
  .statusbar span:nth-child(n + 5) { display: none; }
  .nowpill .muted { display: none; }
}
.choose-scrim { position: fixed; inset: 0; z-index: 70; background: var(--scrim); display: flex; align-items: center; justify-content: center; padding: 16px; }
.choose { max-width: 520px; width: 100%; }
.btn.big { height: auto; padding: 10px 12px; flex-direction: column; align-items: flex-start; gap: 3px; white-space: normal; text-align: left; }
.btn.big small { font: 400 11px/14px Inter, sans-serif; opacity: 0.85; }
.synclink { color: inherit; }
.synclink:hover .muted { color: var(--text); }
.banner.update { background: color-mix(in srgb, var(--info) 12%, var(--surface)); border-bottom-color: var(--info); }
.banner.devtest { background: color-mix(in srgb, var(--warn) 12%, var(--surface)); border-bottom-color: var(--warn); flex-wrap: wrap; }
.banner.guest { background: color-mix(in srgb, var(--accent) 10%, var(--surface)); border-bottom-color: var(--accent); flex-wrap: wrap; }
.banner { display: flex; align-items: center; gap: 8px; padding: 8px 16px; background: color-mix(in srgb, var(--danger) 12%, var(--surface)); border-bottom: 1px solid var(--danger); color: var(--text); font-size: 12px; }
.tabbar { display: none; }
/* phone: bottom tab bar instead of the sidebar; respect the notch / home indicator */
@media (max-width: 640px) {
  .app { grid-template-columns: 1fr; height: 100dvh; }
  .sidebar, .statusbar, .pill, .crumb { display: none !important; }
  .topbar { padding: env(safe-area-inset-top) 10px 0; height: calc(48px + env(safe-area-inset-top)); gap: 6px; }
  .topbar .kbd { display: none; }
  .topbar .btn:not(.icon-only) { font-size: 0; gap: 0; padding: 0 6px; }
  .topbar .btn .icon { font-size: 18px; }
  .nowpill { flex: 1; max-width: none; }
  .tabbar {
    display: flex; flex-direction: row; gap: 0; overflow: visible; flex: none; border-top: 1px solid var(--border); background: var(--surface);
    padding-bottom: env(safe-area-inset-bottom);
  }
  .tab { position: relative; flex: 1; display: flex; flex-direction: column; align-items: center; gap: 2px; padding: 6px 0 5px; color: var(--muted); font-size: 10px; }
  .tab.on { color: var(--accent); }
  .tabbadge { position: absolute; top: 2px; left: 55%; min-width: 15px; height: 15px; padding: 0 3px; border-radius: 8px; background: var(--danger); color: #fff; font: 700 9px/15px 'JetBrains Mono', monospace; font-style: normal; }
  .toast { bottom: calc(64px + env(safe-area-inset-bottom)); max-width: calc(100vw - 24px); width: max-content; font-size: 13px; padding: 6px 6px 6px 12px; }
  .toast-act { min-height: 36px; min-width: 64px; justify-content: center; font-size: 13px; flex: none; }
}
</style>
