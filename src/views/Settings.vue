<script setup>
// S-90 · Settings — install on phone, notifications, sync, appearance, data.
import { computed, onMounted, ref, watch } from 'vue'
import { registry } from '../sdk'
import { edition, editions, setEdition, isEnabled, isDefault, setAddOn, feature } from '../edition'
import { state, ui, toggleTheme, setAccent, ACCENTS, resetDemo, clearPlanner, toast, normalizeState, addBlockout, capH, DEFAULT_CAPACITY_H } from '../store'
import { sync, pull, deviceName, setDeviceName, leaveGuest } from '../sync'
import { push, env, enablePush, disablePush, testPush, listDevices, refreshPush, install, promptInstall } from '../push'
import { rhythm, wallMin } from '../../server/pomodoro.mjs'
import { auth, signOut, changePassword, deleteAccount, rename, macAppToken, setPublisherName } from '../auth'
import { analyticsAvailable } from '../analytics'
import { serverUpdate, loadUpdate, checkUpdate, applyUpdate, setAutoUpdate } from '../updates'
import { signupsAdmin, loadSignups, setSignups } from '../signups'
import { useRoute } from 'vue-router'
import PluginSlot from '../components/PluginSlot.vue'
import { api, trustUrl } from '../sdk/client.js'

/* ── Claude & AI agents: planner access is its own permission, switched on the trusted page (server/consent.mjs) ── */
const claude = ref({ connected: false, planner: false, machines: [], chatgpt: { connected: false, planner: false } })
// Claude on each machine has its own connection; changes are confirmed on the trusted page
const claudeLink = (on, machine = '') => trustUrl(on ? 'claude-planner' : 'claude-planner-off', machine ? { machine } : {}, '/app#/settings?claude=1')
const claudeRemove = (machine = '') => trustUrl('claude-remove', machine ? { machine } : {}, '/app#/settings?claude=1')
// ChatGPT connects over OAuth from its own connector screen (server/mcp-oauth.mjs); planner access and disconnect are here
const chatgptLink = (on) => trustUrl(on ? 'chatgpt-planner' : 'chatgpt-planner-off', {}, '/app#/settings?claude=1')
const chatgptRemove = () => trustUrl('chatgpt-remove', {}, '/app#/settings?claude=1')
const mcpUrl = computed(() => `${window.location.origin}/mcp`)
const newMachine = ref('')
const machineTaken = computed(() => claude.value.machines?.some((m) => m.machine.toLowerCase() === newMachine.value.trim().toLowerCase()))
const connectLink = computed(() => trustUrl('claude', { machine: newMachine.value.trim() }, '/app#/settings?claude=1'))
const connectMachine = () => { if (newMachine.value.trim()) window.location.href = connectLink.value }
const usedAgo = (at) => {
  if (!at) return 'not used yet'
  const h = (Date.now() - new Date(at).getTime()) / 3600000
  return h < 1 ? 'used in the last hour' : h < 48 ? `used ${Math.round(h)}h ago` : `used ${Math.round(h / 24)}d ago`
}
// on a fresh load the account arrives after mount: fetch once it's known
const loadClaude = async () => { try { claude.value = { machines: [], chatgpt: { connected: false, planner: false }, ...(await api('GET', '/api/claude')) } } catch { /* older server, or offline */ } }
watch(() => auth.user?.id, (id) => { if (id) loadClaude() }, { immediate: true })
onMounted(() => { if (route.query.claude) setTimeout(() => document.getElementById('claude')?.scrollIntoView({ block: 'start' }), 300) })

/* ── account ── */
const acctName = ref(auth.user?.name ?? '')
const saveAcctName = async () => { try { await rename(acctName.value); toast('Name saved') } catch (e) { toast(e.message) } }
const pubName = ref(auth.user?.handle ?? '')
async function savePubName() {
  const from = auth.user?.handle
  try { await setPublisherName(pubName.value); toast(from && from !== auth.user.handle ? `You publish as ${auth.user.handle} now: your extensions moved with you` : 'Publisher name saved') } catch (e) { toast(e.message) }
}
const pw = ref({ current: '', next: '' })
async function savePassword() {
  try { await changePassword(pw.value.current, pw.value.next); pw.value = { current: '', next: '' }; toast('Password changed — your other devices must sign in again') } catch (e) { toast(e.message) }
}
async function logOut() {
  await pull() // saves unsynced edits first
  if (['offline', 'error'].includes(sync.status) && !confirm('Some changes on this device are not saved to the server yet and will be lost. Sign out anyway?')) return
  const endpoint = push.endpoint
  if (push.subscribed) await disablePush().catch(() => {}) // this device stops getting your notifications
  await signOut(endpoint)
}
const delPw = ref('')
const hasPw = computed(() => !!auth.user?.hasPassword)
async function removeAccount() {
  if (!confirm(`Delete the account ${auth.user?.email} and its whole planner on the server? This can't be undone. Export your data first if you want a copy.`)) return
  try { await (hasPw.value ? deleteAccount(delPw.value) : deleteAccount(undefined, delPw.value)) } catch (e) { toast(e.message) }
}

/* ── server updates (admins) ── */
const route = useRoute()
const upd = computed(() => serverUpdate.info)
const updPanel = ref(null)
onMounted(async () => {
  loadSignups()
  await loadUpdate()
  if (route.hash === '#updates') updPanel.value?.scrollIntoView({ block: 'start' })
  if (route.query.mac) macPanel.value?.scrollIntoView({ block: 'start' }) // the Mac app's "Connect" opens #/settings?mac=connect
})

/* ── Mac menu-bar app (mac/): download, then connect it to this account with a one-time link ── */
const macPanel = ref(null)
const mac = ref({ busy: false, sent: false, token: '' })
const MAC_INSTALL_CMD = 'curl -fsSL https://life-console.dev/download/mac.zip -o /tmp/lcn.zip && ditto -xk /tmp/lcn.zip /Applications && open "/Applications/Life Console Now.app"'
const origin = () => window.location.origin
async function connectMac() {
  mac.value.busy = true
  try {
    const token = await macAppToken()
    mac.value = { busy: false, sent: true, token }
    // hands the server and token to the app (it asks you to confirm); nothing happens if it isn't installed yet
    window.location.href = `lifeconsole-now://connect?server=${encodeURIComponent(origin())}&token=${encodeURIComponent(token)}`
  } catch (e) { mac.value.busy = false; toast(e.message) }
}
const sgn = computed(() => signupsAdmin.info)
const fmtDay = (d) => (d ? new Date(d).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' }) : '—')
function updateNow() {
  if (!confirm(`Update this server to ${upd.value.latest.tag}?\n\nThe app restarts on the new version: a few seconds offline for everyone (the app keeps working and syncs after). If the database needs a migration, a backup is taken first.`)) return
  applyUpdate()
}
const copy = async (text) => { try { await navigator.clipboard.writeText(text); toast('Copied') } catch { toast('Copy failed: select the text instead') } }
const UPDATE_CMD = 'docker compose pull && docker compose up -d'

/* ── data ── */
function exportJson() {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `life-console-${new Date().toISOString().slice(0, 10)}.json`
  a.click()
  URL.revokeObjectURL(a.href)
}
function importJson(e) {
  const file = e.target.files[0]
  if (!file) return
  file.text().then((txt) => {
    try {
      const data = JSON.parse(txt)
      for (const k of Object.keys(state)) delete state[k]
      Object.assign(state, data)
      normalizeState()
      toast('Data imported')
    } catch { toast('Invalid JSON file') }
  })
}
function startEmpty() {
  const undo = clearPlanner()
  toast('Planner emptied', { label: 'Undo', run: undo })
}
function reset() { if (confirm('Reset all data to the demo seed? (This also replaces the synced copy on the server.)')) { resetDemo(); toast('Demo data restored') } }

/* ── device + notifications ── */
const name = ref(deviceName())
const saveName = () => { setDeviceName(name.value); name.value = deviceName(); if (push.subscribed) refreshPush(); toast('Device name saved') }
const devices = ref([])
const loadDevices = async () => { try { devices.value = await listDevices() } catch { devices.value = [] } }
onMounted(() => { if (sync.status !== 'local') loadDevices(); if (push.supported) refreshPush().catch(() => {}) })
async function enable() { await enablePush(); if (push.subscribed) { toast('Notifications on for this device'); loadDevices() } }
async function disable() { await disablePush(); toast('Notifications off for this device'); loadDevices() }
async function test() {
  try { const r = await testPush(); toast(r.sent ? 'Test sent — check this device' : 'Not delivered: re-enable notifications here') } catch (e) { toast(e.message) }
}
const n = computed(() => state.settings)
// Console (editions): which one this device shows, and modules added to it for this account
const plugins = computed(() => registry.plugins.filter((p) => !isDefault(p.module)))
const addOnCandidates = computed(() => registry.nav.filter((x) => x.module !== 'core' && !isDefault(x.module)))
const setWall = computed(() => {
  const r = rhythm(state.settings)
  const m = wallMin(r.work * r.every, r)
  return m >= 60 ? `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}` : `${m}m`
})
const KINDS = [
  { key: 'blocks', label: 'Blocks & tasks', desc: 'Before each scheduled block or time-boxed task starts, and “Time’s up” when a task ends (with Mark done).' },
  { key: 'deadlines', label: 'Deadlines', desc: '1 day and 1 hour before each deadline, and when it becomes overdue.' },
  { key: 'daily', label: 'Briefing & debrief', desc: 'Morning: the day ahead (opens the Briefing). Evening: review the day, move what\'s left and sign off (opens the Debrief).' },
  { key: 'wellbeing', label: 'Wellbeing', desc: 'Caffeine cutoff warning and a wind-down reminder before bedtime.' },
  { key: 'pomodoro', label: 'Pomodoro switches', desc: 'In a pomodoro sitting: “Break” when each pomodoro ends and “Back to work” when the break is over.' },
]
const SYNC_LABEL = { outdated: 'Update needed', choose: 'Choose copy', starting: 'Connecting…', local: 'Local only', syncing: 'Saving…', synced: 'Synced', offline: 'Offline', 'signed-out': 'Signed out', guest: 'Not signed in', error: 'Error' }
const fmtTime = (d) => (d ? new Date(d).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '—')
const isThis = (d) => d.endpoint === push.endpoint
const reload = () => window.location.reload()
function setCap(e) {
  const v = Math.round(Number(e.target.value))
  if (v >= 1 && v <= 16) state.settings.capacityH = v
  e.target.value = capH()
}
// blocked-out days: an empty list means every day; picking a day from "every day" keeps the others
function toggleBoDay(b, i) {
  const cur = b.days.length ? b.days : [0, 1, 2, 3, 4, 5, 6]
  const next = cur.includes(i) ? cur.filter((x) => x !== i) : [...cur, i].sort()
  b.days = next.length === 7 ? [] : next
}
</script>

<template>
  <div class="settings">
    <!-- account -->
    <section class="panel">
      <div class="panel-h"><span class="icon sm">auto_awesome</span><h2>Getting started</h2></div>
      <div class="panel-b row"><span class="grow">{{ edition.id === 'base' ? 'Learn Strategise → Distribute → Execute in 30 seconds.' : `${edition.tagline} A short tour.` }}</span><button class="btn" @click="ui.tourOpen = true"><span class="icon sm">play_arrow</span>Take the tour</button></div>
    </section>
    <section id="console" class="panel">
      <div class="panel-h"><span class="icon sm">dashboard_customize</span><h2>Console</h2><span class="spacer"></span><span class="tiny muted">same planner in every console</span></div>
      <div class="panel-b col">
        <div class="tiny upper muted">Shown on this device</div>
        <label v-for="e in editions" :key="e.id" class="row ed-opt">
          <input type="radio" name="edition" :checked="edition.id === e.id" @change="setEdition(e.id)" />
          <div><b>{{ e.name }}</b><div class="small muted">{{ e.tagline }}</div></div>
        </label>
        <!-- plugins: parts of other screens (sleep, caffeine, routines), off unless switched on -->
        <div class="tiny upper muted">Extensions<span class="muted"> · {{ edition.name }} · all your devices</span></div>
        <label v-for="p in plugins" :key="p.module" class="row ed-opt">
          <input type="checkbox" :checked="isEnabled(p.module)" @change="setAddOn(p.module, $event.target.checked)" />
          <span class="icon sm muted">{{ p.icon }}</span><div><b>{{ p.label }}</b><div class="small muted">{{ p.desc }}</div></div>
        </label>
        <template v-if="addOnCandidates.length">
          <div class="tiny upper muted">Add to {{ edition.name }}<span class="muted"> · all your devices</span></div>
          <label v-for="m in addOnCandidates" :key="m.key" class="row ed-opt">
            <input type="checkbox" :checked="isEnabled(m.module)" @change="setAddOn(m.module, $event.target.checked)" />
            <span class="icon sm muted">{{ m.icon }}</span><span>{{ m.label }}</span><span v-if="m.soon" class="mono tiny muted">soon</span>
          </label>
        </template>
      </div>
    </section>
    <section v-if="auth.user" id="plugins" class="panel">
      <div class="panel-h"><span class="icon sm">extension</span><h2>Extensions</h2><span class="spacer"></span><span class="tiny muted">extend the console</span></div>
      <div class="panel-b col">
        <p class="small muted">Add screens, records and integrations made by others or by you. Installing and saving keys happen on the trusted page.</p>
        <div class="row"><router-link class="btn" to="/m/extensions"><span class="icon sm">extension</span>Extensions</router-link><router-link class="btn" to="/m/extensions/workshop"><span class="icon sm">construction</span>Workshop</router-link><router-link class="btn" to="/m/extensions/sharing"><span class="icon sm">share</span>Sharing and your data</router-link></div>
        <PluginSlot name="settings.section" />
      </div>
    </section>
    <section v-if="auth.user" id="claude" class="panel">
      <div class="panel-h"><span class="icon sm">smart_toy</span><h2>Claude &amp; AI agents</h2><span class="spacer"></span><span class="tiny muted">Life Console MCP</span></div>
      <div class="panel-b col">
        <p class="small muted claude-intro">Let Claude Code or ChatGPT (or any app that speaks MCP) use your Life Console: today's plan, tasks, deadlines and plans, your extensions and what they keep, like research projects and experiments. Connect each Claude machine once; ChatGPT connects from its own connector screen.</p>
        <div v-for="m in claude.machines" :key="m.machine || '-'" class="row claude-m">
          <span class="icon sm muted">computer</span>
          <div class="grow">
            <b>{{ m.machine || 'First connection' }}</b>
            <div class="tiny muted">{{ m.planner ? 'Planner and extensions' : 'Extension workshop only' }} · {{ usedAgo(m.lastUsedAt) }}</div>
          </div>
          <a class="btn sm" :href="claudeLink(!m.planner, m.machine)" :title="m.planner ? 'Claude keeps the workshop but stops seeing your planner' : 'Let Claude on this machine read and change your planner'">{{ m.planner ? 'Planner off' : 'Planner on' }}</a>
          <a class="btn sm danger-ghost" :href="claudeRemove(m.machine)" title="Disconnect this machine">Disconnect</a>
        </div>
        <form class="row wrap claude-add" @submit.prevent="connectMachine">
          <input v-model="newMachine" class="input grow" maxlength="40" :placeholder="claude.machines?.length ? 'Another machine, e.g. Lab workstation' : 'This machine\'s name, e.g. MacBook Pro'" aria-label="Machine name" />
          <a class="btn primary" :class="{ disabled: !newMachine.trim() }" :aria-disabled="!newMachine.trim()" :href="newMachine.trim() ? connectLink : undefined"><span class="icon sm">terminal</span>{{ machineTaken ? 'Reconnect it' : 'Get the command' }}</a>
        </form>
        <p class="tiny muted">The next page confirms and shows a <code>claude mcp add …</code> command with a token for that machine, once. Paste it into a terminal there and restart Claude Code. {{ machineTaken ? 'Reconnecting replaces that machine\'s old token.' : 'Other machines stay connected.' }}</p>
        <div class="row claude-m chatgpt">
          <span class="icon sm muted">forum</span>
          <div class="grow">
            <b>ChatGPT</b>
            <div class="tiny muted">{{ claude.chatgpt?.connected ? `${claude.chatgpt.planner ? 'Planner and extensions' : 'Extension workshop only'} · ${usedAgo(claude.chatgpt.lastUsedAt)}` : 'Not connected · add Life Console as a custom connector in ChatGPT' }}</div>
          </div>
          <template v-if="claude.chatgpt?.connected">
            <a class="btn sm" :href="chatgptLink(!claude.chatgpt.planner)" :title="claude.chatgpt.planner ? 'ChatGPT keeps the workshop but stops seeing your planner' : 'Let ChatGPT read and change your planner'">{{ claude.chatgpt.planner ? 'Planner off' : 'Planner on' }}</a>
            <a class="btn sm danger-ghost" :href="chatgptRemove()" title="Disconnect ChatGPT">Disconnect</a>
          </template>
          <a v-else class="btn primary" href="https://chatgpt.com/plugins" target="_blank" rel="noopener"><span class="icon sm">open_in_new</span>Open ChatGPT</a>
        </div>
        <div v-if="!claude.chatgpt?.connected" class="chatgpt-help">
          <p class="tiny muted">In ChatGPT: <b>Plugins → + → Add custom MCP server</b>. Server URL <code class="mono">{{ mcpUrl }}</code>, authentication <b>OAuth</b>. Then sign in here and confirm. ChatGPT keeps its tools in the workspace; if it asks, approve them once.</p>
          <div class="row"><button class="btn sm" @click="copy(mcpUrl)"><span class="icon sm">content_copy</span>Copy server URL</button></div>
        </div>
      </div>
    </section>
    <section v-if="auth.user" class="panel">
      <div class="panel-h"><span class="icon sm">account_circle</span><h2>Account</h2><span class="spacer"></span>
        <span v-if="auth.user.role === 'admin'" class="chip goal">ADMIN</span></div>
      <div class="panel-b col small">
        <div class="row wrap">
          <span class="muted">Signed in as</span><b class="mono">{{ auth.user.email }}</b>
          <span v-if="auth.user.google" class="tiny muted">with Google</span>
          <span class="spacer"></span>
          <button class="btn" @click="logOut"><span class="icon sm">logout</span>Sign out</button>
        </div>
        <div class="row wrap">
          <label class="field"><span>Name</span><input v-model="acctName" class="input" maxlength="80" @keydown.enter="saveAcctName" /></label>
          <button class="btn acct-btn" @click="saveAcctName">Save name</button>
        </div>
        <div class="row wrap">
          <label class="field"><span>Publisher name</span><input v-model.trim="pubName" class="input mono" maxlength="30" placeholder="e.g. tj-coding" autocapitalize="off" spellcheck="false" @keydown.enter="savePubName" /></label>
          <button class="btn acct-btn" :disabled="!pubName || pubName === auth.user.handle" @click="savePubName">Save publisher name</button>
        </div>
        <p class="tiny muted">Shown instead of your name before your extensions (<span class="mono">{{ pubName || 'name' }}/water</span>) and in your sharing address. Lower-case letters, digits and dashes.</p>
        <details v-if="auth.password && hasPw" class="phone-help">
          <summary>Change password</summary>
          <form class="row wrap" @submit.prevent="savePassword">
            <label class="field"><span>Current password</span><input v-model="pw.current" class="input" type="password" autocomplete="current-password" required /></label>
            <label class="field"><span>New password (8+)</span><input v-model="pw.next" class="input" type="password" autocomplete="new-password" minlength="8" required /></label>
            <button class="btn primary acct-btn" type="submit">Change password</button>
          </form>
        </details>
        <details class="phone-help">
          <summary class="danger">Delete account</summary>
          <p class="tiny muted">Removes your account, planner, snapshots and notification devices from the server. Issues you reported stay, without your name.</p>
          <form class="row wrap" @submit.prevent="removeAccount">
            <label v-if="hasPw" class="field"><span>Password</span><input v-model="delPw" class="input" type="password" autocomplete="current-password" required /></label>
            <label v-else class="field"><span>Type your email to confirm</span><input v-model="delPw" class="input" type="email" autocomplete="off" required /></label>
            <button class="btn danger-ghost acct-btn" type="submit"><span class="icon sm">delete_forever</span>Delete my account</button>
          </form>
        </details>
        <p class="tiny muted"><a href="/privacy" target="_blank" rel="noopener">Privacy Policy</a> · <a href="/terms" target="_blank" rel="noopener">Terms of Service</a></p>
      </div>
    </section>
    <section v-if="auth.user?.role === 'admin' && sgn" id="signups" class="panel">
      <div class="panel-h"><span class="icon sm">person_add</span><h2>Sign-ups</h2><span class="spacer"></span>
        <span class="chip" :class="sgn.mode === 'open' ? 'plan' : 'goal'">{{ sgn.mode === 'open' ? 'OPEN' : 'CLOSED' }}</span></div>
      <div class="panel-b col small">
        <label class="kind">
          <input type="checkbox" :checked="sgn.mode === 'open'" :disabled="signupsAdmin.busy" @change="setSignups($event.target.checked ? 'open' : 'closed')" />
          <div><b>Let new people create accounts</b><div class="small muted">On: anyone who can reach this server can sign up. Off: only existing accounts can sign in; to add someone, open sign-ups for a moment or use the admin CLI (<span class="mono">create-user</span>). Only admins see this.</div></div>
        </label>
        <div v-if="sgn.source === 'admin'" class="tiny muted row wrap"><span>Set here {{ fmtDay(sgn.changedAt) }} · the server's default (<span class="mono">SIGNUPS</span>) is {{ sgn.defaultMode }}</span><button class="btn sm" :disabled="signupsAdmin.busy" @click="setSignups(null)">Use the default</button></div>
        <p v-else class="tiny muted">Following the server's default (<span class="mono">SIGNUPS={{ sgn.defaultMode }}</span>). Changing it here overrides that until you reset it.</p>
        <p v-if="signupsAdmin.error" class="danger">{{ signupsAdmin.error }}</p>
      </div>
    </section>
    <section v-if="auth.user?.role === 'admin' && upd && upd.reason !== 'off'" id="updates" ref="updPanel" class="panel">
      <div class="panel-h"><span class="icon sm">system_update</span><h2>Server updates</h2><span class="spacer"></span>
        <span v-if="!upd.enabled" class="chip kaizen">UNKNOWN BUILD</span>
        <span v-else-if="upd.available" class="chip plan">UPDATE AVAILABLE</span>
        <span v-else-if="upd.checkedAt && !upd.error" class="chip goal">UP TO DATE</span></div>
      <div class="panel-b col small">
        <p v-if="!upd.enabled" class="muted">Update notices work with the published images (<span class="mono">{{ upd.current.image }}</span>): this server was built from source, so it can't tell which version it runs. Update it the way you built it (for example <span class="mono">git pull && docker compose up -d --build</span>).</p>
        <template v-else>
          <div class="row wrap">
            <span class="muted">Running</span><b class="mono">{{ upd.current.sha }}</b><span v-if="upd.pinned" class="tiny muted mono">pinned: LC_VERSION={{ upd.current.version }}</span>
            <template v-if="upd.available"><span class="muted">· latest</span><b class="mono">{{ upd.latest.tag }}</b><span class="tiny muted">{{ fmtDay(upd.latest.date) }}</span></template>
            <span class="spacer"></span>
            <span class="tiny muted">checked {{ upd.checkedAt ? fmtTime(upd.checkedAt) : 'not yet' }}</span>
            <button class="btn sm" :disabled="serverUpdate.busy" @click="checkUpdate"><span class="icon sm">refresh</span>Check now</button>
          </div>
          <p v-if="upd.error" class="danger">Couldn't check for updates: {{ upd.error }}</p>
          <label v-if="upd.updater.present && !upd.pinned" class="kind">
            <input type="checkbox" :checked="upd.autoUpdate" @change="setAutoUpdate($event.target.checked)" />
            <div><b>Install updates automatically</b><div class="small muted">Within a few hours of a new version being published, this server pulls it and restarts (a few seconds offline; the app keeps working and syncs after). A database backup is taken before any migration. If an update fails, the server stays on its version and doesn't retry that one.</div></div>
          </label>

          <template v-if="upd.available">
            <div class="changes">
              <div class="tiny muted upper">What's new · {{ upd.changes.length || upd.behind }} change{{ (upd.changes.length || upd.behind) === 1 ? '' : 's' }}</div>
              <ul><li v-for="c in upd.changes" :key="c.sha"><span class="mono tiny muted">{{ c.sha }}</span> {{ c.title }}</li></ul>
            </div>

            <div v-if="serverUpdate.busy && upd.updater.state" class="row"><span class="icon sm spin">sync</span><b>Updating…</b><span class="muted">pulling the new image and restarting. This page reloads when the new version answers.</span></div>
            <div v-else-if="upd.canApply" class="row wrap">
              <button class="btn primary" @click="updateNow"><span class="icon sm">download</span>Update now</button>
              <span class="tiny muted">Pulls {{ upd.latest.tag }} and restarts the app (a few seconds offline). Database migrations run automatically, after a backup.</span>
            </div>
            <template v-else-if="upd.pinned">
              <p>This server is pinned to a version. To update, set <span class="mono">LC_VERSION={{ upd.latest.tag }}</span> (or <span class="mono">latest</span>) in <span class="mono">.env</span>, then run:</p>
              <div class="cmd row"><code class="mono grow">docker compose up -d</code><button class="btn sm" @click="copy('docker compose up -d')"><span class="icon sm">content_copy</span>Copy</button></div>
            </template>
            <template v-else>
              <p>On the server, in the folder with <span class="mono">docker-compose.yml</span>, run:</p>
              <div class="cmd row"><code class="mono grow">{{ UPDATE_CMD }}</code><button class="btn sm" @click="copy(UPDATE_CMD)"><span class="icon sm">content_copy</span>Copy</button></div>
              <details class="phone-help">
                <summary>Update automatically, or with one click from here</summary>
                <p class="tiny">Run the <b>updater</b> service: take the newest <a href="https://github.com/TJ-coding/life-console/blob/main/docker-compose.yml" target="_blank" rel="noopener">docker-compose.yml</a> (and remove <span class="mono">LC_UPDATER=0</span> from <span class="mono">.env</span> if it's there), then run the command above once. From then on this server can update itself automatically, or when you press Update here. The updater is a small, locked-down container with access to Docker (no network, read-only); it only ever pulls and restarts Life Console, and only when the app asks. Rather keep Docker out of every container? Use the host updater instead. <a href="/docs/self-hosting#4-updating" target="_blank" rel="noopener">Details</a></p>
              </details>
            </template>
          </template>

          <p v-if="serverUpdate.error" class="danger">{{ serverUpdate.error }}</p>
          <details v-if="upd.updater.state === 'failed' && upd.updater.log" class="phone-help" :open="!!serverUpdate.error">
            <summary class="danger">Last update failed {{ upd.updater.at ? fmtTime(upd.updater.at) : '' }}</summary>
            <pre class="log mono tiny">{{ upd.updater.log }}</pre>
          </details>
        </template>
      </div>
    </section>
    <!-- install -->
    <section class="panel">
      <div class="panel-h"><span class="icon sm">install_mobile</span><h2>Install on your phone</h2><span class="spacer"></span>
        <span v-if="env.standalone" class="chip goal">INSTALLED</span></div>
      <div class="panel-b col">
        <p v-if="!env.secure" class="warn small">This page isn't on HTTPS, so it can't be installed or send notifications here. Open <b class="mono">https://life-console.tj-coding.uk</b> instead.</p>
        <template v-else-if="env.standalone"><p class="small">You're using the installed app ✓</p></template>
        <template v-else>
          <div class="steps">
            <div v-if="!env.android" class="step"><b class="row"><span class="icon sm">phone_iphone</span>iPhone / iPad (Safari, iOS 16.4+)</b>
              <ol class="small"><li>Open this page in <b>Safari</b>.</li><li>Tap <b>Share</b> <span class="icon sm">ios_share</span> → <b>Add to Home Screen</b> → Add.</li><li>Open <b>Life Console</b> from the Home Screen, sign in, then come back here and turn on notifications.</li></ol>
              <p class="tiny muted">iOS only allows push notifications for apps added to the Home Screen.</p>
            </div>
            <div v-if="!env.ios" class="step"><b class="row"><span class="icon sm">android</span>Android (Chrome)</b>
              <ol class="small"><li>Tap <b>Install</b> below, or Chrome's ⋮ menu → <b>Install app</b>.</li><li>Open it and turn on notifications.</li></ol>
              <button class="btn primary" :disabled="!install.available" @click="promptInstall"><span class="icon sm">download</span>Install Life Console</button>
              <p v-if="!install.available" class="tiny muted">Install button appears when Chrome offers it (use the ⋮ menu otherwise).</p>
            </div>
          </div>
        </template>
      </div>
    </section>

    <section v-if="!env.ios && !env.android" id="mac" ref="macPanel" class="panel" :class="{ focus: route.query.mac }">
      <div class="panel-h"><span class="icon sm">desktop_mac</span><h2>Mac menu-bar app</h2><span class="spacer"></span><span class="tiny muted">macOS 13+</span></div>
      <div class="panel-b col small">
        <p>Life Console Now shows what you should be doing right now in the menu bar: the current block and the time left, or what's next. Click it for today's timeline and deadlines.</p>
        <div class="steps">
          <div class="step"><b class="row"><span class="icon sm">download</span>1 · Install</b>
            <p><a class="btn" href="/download/mac"><span class="icon sm">download</span>Download for Mac</a></p>
            <p class="tiny muted">Open the .dmg and drag the app to Applications. It isn't notarised by Apple yet, so the first time, right-click it and choose <b>Open</b> (macOS 15: System Settings → Privacy &amp; Security → <b>Open Anyway</b>). Or install from Terminal with no warning:</p>
            <div class="row"><code class="mono tiny grow cmd">{{ MAC_INSTALL_CMD }}</code><button class="btn" @click="copy(MAC_INSTALL_CMD)"><span class="icon sm">content_copy</span>Copy</button></div>
          </div>
          <div class="step"><b class="row"><span class="icon sm">link</span>2 · Connect it to this account</b>
            <p v-if="!auth.user" class="muted">Sign in first.</p>
            <template v-else>
              <p><button class="btn primary" :disabled="mac.busy" @click="connectMac"><span class="icon sm">link</span>Connect Mac app</button></p>
              <p v-if="mac.sent" class="tiny">Sent to the app: confirm in the dialog it shows. Nothing happened? Install it first and click Connect again, or choose <b>Server &amp; Token…</b> in its gear menu and paste <code class="mono">{{ origin() }}</code> and this token: <code class="mono">{{ mac.token }}</code> <button class="btn" @click="copy(mac.token)"><span class="icon sm">content_copy</span>Copy</button></p>
              <p v-else class="tiny muted">Creates a key just for the Mac app. Connecting again replaces it.</p>
            </template>
          </div>
        </div>
        <p class="tiny muted">Updates: the app tells you when there's a new version and installs it with one click.</p>
      </div>
    </section>

    <!-- notifications: this device -->
    <section class="panel">
      <div class="panel-h"><span class="icon sm">notifications</span><h2>Notifications</h2><span class="spacer"></span>
        <span class="chip" :class="push.subscribed ? 'goal' : ''">{{ push.subscribed ? 'ON · this device' : 'OFF · this device' }}</span></div>
      <div class="panel-b col">
        <div class="row wrap">
          <label class="field grow"><span>This device's name</span><input v-model="name" class="input" @change="saveName" /></label>
        </div>
        <p v-if="!push.supported" class="small warn">
          <template v-if="!env.secure">Needs HTTPS.</template>
          <template v-else-if="env.ios && !env.standalone">On iPhone, add Life Console to the Home Screen first (see above), then open it from there.</template>
          <template v-else>This browser doesn't support web push.</template>
        </p>
        <p v-else-if="push.permission === 'denied'" class="small danger">Notifications are blocked for this app. Allow them in system settings (iOS: Settings → Notifications → Life Console; Android: long-press the app icon → App info → Notifications), then reload.</p>
        <div class="row wrap">
          <button v-if="!push.subscribed" class="btn primary" :disabled="!push.supported || push.busy || sync.status === 'local'" @click="enable"><span class="icon sm">notifications_active</span>Turn on for this device</button>
          <template v-else>
            <button class="btn" :disabled="push.busy" @click="test"><span class="icon sm">send</span>Send test</button>
            <button class="btn danger-ghost" :disabled="push.busy" @click="disable"><span class="icon sm">notifications_off</span>Turn off here</button>
          </template>
        </div>
        <p v-if="push.error" class="small danger">{{ push.error }}</p>
        <details v-if="push.supported" class="phone-help small">
          <summary><b>Test arrives silently, or not at all?</b> Set it up on the phone</summary>
          <p class="muted">The phone decides sound and vibration, not the app. Android often files a new site's notifications as <b>Silent</b>.</p>
          <div v-if="!env.ios"><b class="row"><span class="icon sm">android</span>Android</b>
            <ol>
              <li>Long-press a Life Console notification → choose <b>Alerting</b> / <b>Default</b> (not Silent).</li>
              <li>Or: Settings → Notifications → App notifications → <b>Life Console</b> (or <b>Chrome</b> if you use a tab) → the <b>life-console.tj-coding.uk</b> / <b>Sites</b> category → turn on <b>Sound</b>, <b>Vibration</b> and <b>Pop on screen</b>.</li>
              <li>Chrome → ⋮ → Settings → Site settings → Notifications → this site is <b>Allowed</b> (not in the “quieter” list).</li>
              <li>Phone not on Mute or Do Not Disturb; notification vibration intensity above zero.</li>
              <li>Settings → Apps → Life Console / Chrome → Battery → <b>Unrestricted</b> (Samsung: remove from Sleeping apps).</li>
            </ol>
          </div>
          <div v-if="!env.android"><b class="row"><span class="icon sm">phone_iphone</span>iPhone</b>
            <ol>
              <li>Settings → Notifications → <b>Life Console</b> → Allow Notifications, <b>Sounds</b>, Lock Screen and Banners on.</li>
              <li>Ring/Silent switch on ring and no Focus mode blocking it (or allow Life Console in that Focus).</li>
            </ol>
          </div>
          <p class="muted">Then press <b>Send test</b> again.</p>
        </details>
        <p v-if="sync.status === 'local'" class="tiny muted">Notifications are sent by the server; this copy isn't connected to one.</p>

        <div v-if="devices.length" class="devs">
          <div class="tiny upper muted">Devices receiving notifications</div>
          <div v-for="d in devices" :key="d.endpoint" class="dev row small">
            <span class="icon sm">{{ /fcm|google/.test(d.service) ? 'android' : /apple/.test(d.service) ? 'phone_iphone' : 'computer' }}</span>
            <b>{{ d.label || 'Unnamed' }}</b><span v-if="isThis(d)" class="chip goal">this device</span>
            <span class="spacer"></span><span class="mono muted">{{ d.service }}</span>
          </div>
        </div>
      </div>
    </section>

    <!-- notifications: what & when (synced) -->
    <section class="panel">
      <div class="panel-h"><span class="icon sm">tune</span><h2>What to notify</h2><span class="spacer"></span><span class="tiny muted">applies to all your devices</span></div>
      <div class="panel-b col">
        <label v-for="k in KINDS" :key="k.key" class="kind">
          <input v-model="n.notify[k.key]" type="checkbox" />
          <div><b>{{ k.label }}</b><div class="small muted">{{ k.desc }}</div></div>
        </label>
        <label class="kind">
          <input v-model="n.notify.vibrate" type="checkbox" />
          <div><b>Vibration</b><div class="small muted">Let the phone vibrate when a notification arrives. Turn off to keep it silent (the banner still shows).</div></div>
        </label>
        <div class="grid">
          <label class="field"><span>Block reminder (min before)</span><input v-model.number="n.blockLeadMin" type="number" min="0" max="120" class="input mono" /></label>
          <label class="field"><span>Briefing</span><input v-model="n.briefingTime" type="time" class="input mono" /></label>
          <label class="field"><span>Debrief</span><input v-model="n.eveningTime" type="time" class="input mono" /></label>
          <label class="field"><span>Bedtime</span><input v-model="n.bedTime" type="time" class="input mono" /></label>
          <label class="field"><span>Wind-down (min before bed)</span><input v-model.number="n.windDownMin" type="number" min="0" max="240" class="input mono" /></label>
          <label v-if="isEnabled('caffeine')" class="field"><span>Caffeine cutoff</span><input v-model="state.caffeineCutoff" type="time" class="input mono" /></label>
        </div>
        <p class="tiny muted">Times are in <b class="mono">{{ n.timezone }}</b> (taken from the device you last used).</p>
      </div>
    </section>

    <!-- pomodoro rhythm (synced) -->
    <section v-if="feature('pomodoro')" class="panel">
      <div class="panel-h"><span class="icon sm">timer</span><h2>Pomodoro</h2><span class="spacer"></span><span class="tiny muted">applies to all your devices</span></div>
      <div class="panel-b col">
        <label class="kind">
          <input v-model="n.pomodoro.on" type="checkbox" />
          <div><b>Plan in pomodoros</b><div class="small muted">Plan this task moves time in whole pomodoros, and <b>Auto times</b> / <b>Auto schedule</b> lay sittings out as work + breaks, with a long break between sets. Sittings already on the schedule keep their layout.</div></div>
        </label>
        <div class="grid">
          <label class="field"><span>Work (min)</span><input v-model.number="n.pomodoro.work" type="number" min="5" max="120" step="5" class="input mono" /></label>
          <label class="field"><span>Short break (min)</span><input v-model.number="n.pomodoro.short" type="number" min="0" max="60" class="input mono" /></label>
          <label class="field"><span>Long break (min)</span><input v-model.number="n.pomodoro.long" type="number" min="0" max="90" step="5" class="input mono" /></label>
          <label class="field"><span>Long break after (pomodoros)</span><input v-model.number="n.pomodoro.every" type="number" min="1" max="12" class="input mono" /></label>
        </div>
        <p class="tiny muted mono">One set: {{ n.pomodoro.every }} × {{ n.pomodoro.work }}m work = {{ setWall }} on the clock, then {{ n.pomodoro.long }}m off.</p>
      </div>
    </section>

    <!-- ISS-3 (public): blocked-out times -->
    <section id="blockouts" class="panel">
      <div class="panel-h"><span class="icon sm">event_available</span><h2>Scheduling</h2><span class="spacer"></span><span class="tiny muted">applies to all your devices</span></div>
      <div class="panel-b col">
        <!-- ISS-2 (public): how much a day holds -->
        <label class="field cap"><span>Daily workload capacity (hours)</span>
          <input :value="capH()" type="number" min="1" max="16" step="1" class="input mono" @change="setCap($event)" />
        </label>
        <p class="small muted">How many hours of tasks a day holds before it counts as over-full: the line in each day's workload bucket, the ⚠ warnings, Rebalance and the briefing all use it. Default {{ DEFAULT_CAPACITY_H }}h.</p>
        <div class="tiny upper muted bo-h">Blocked-out times</div>
        <p class="small muted">Times <b>Auto time-box</b> and <b>Plan over days / times</b> never fill with tasks: lunch, the school run, an evening off. They show as hatched bands on the schedule; you can still drag a task there yourself.</p>
        <div v-for="b in state.settings.blockouts" :key="b.id" class="bo">
          <input v-model="b.label" class="input bo-l" placeholder="Label" aria-label="Label" />
          <input v-model="b.start" type="time" step="900" class="input mono bo-t" aria-label="From" />
          <span class="muted">–</span>
          <input v-model="b.end" type="time" step="900" class="input mono bo-t" aria-label="To" />
          <span class="bo-d" role="group" aria-label="Days">
            <button v-for="(d, i) in ['M', 'T', 'W', 'T', 'F', 'S', 'S']" :key="i" type="button" class="btn sm mono" :class="{ active: !b.days.length || b.days.includes(i) }" :title="!b.days.length ? 'Every day · click to pick days' : ''" @click="toggleBoDay(b, i)">{{ d }}</button>
          </span>
          <span v-if="b.start >= b.end" class="tiny danger">ends before it starts</span>
          <button class="btn sm icon-only" title="Remove" @click="state.settings.blockouts.splice(state.settings.blockouts.indexOf(b), 1)"><span class="icon sm">delete</span></button>
        </div>
        <div><button class="btn sm" @click="addBlockout()"><span class="icon sm">add</span>Block out a time</button></div>
      </div>
    </section>

    <!-- sync -->
    <section class="panel">
      <div class="panel-h"><span class="icon sm">sync</span><h2>Sync</h2><span class="spacer"></span>
        <span class="chip" :class="{ goal: sync.status === 'synced', plan: ['offline', 'syncing'].includes(sync.status), risk: ['signed-out', 'guest', 'error'].includes(sync.status) }">{{ SYNC_LABEL[sync.status] }}</span></div>
      <div class="panel-b col small">
        <div class="row"><span class="muted">Server version</span><b class="mono">v{{ sync.version }}</b><span class="spacer"></span><span class="muted">last sync</span><b class="mono">{{ fmtTime(sync.lastSync) }}</b></div>
        <p v-if="sync.message" :class="sync.status === 'signed-out' || sync.status === 'error' ? 'danger' : 'muted'">{{ sync.message }}</p>
        <div class="row">
          <button class="btn" :disabled="sync.status === 'local'" @click="pull"><span class="icon sm">refresh</span>Sync now</button>
          <button v-if="sync.status === 'signed-out'" class="btn primary" @click="reload">Reload to sign in</button>
          <button v-if="sync.status === 'guest'" class="btn primary" @click="leaveGuest">Sign in to keep this planner</button>
        </div>
        <p class="tiny muted">Every change is saved to the server within a couple of seconds and shows up on your other devices. If two devices edit at once, both edits are merged (a clash on the same field goes to the newest edit), and the server keeps hourly snapshots of your planner.</p>
      </div>
    </section>

    <section class="panel">
      <div class="panel-h"><span class="icon sm">palette</span><h2>Appearance</h2></div>
      <div class="panel-b row"><span class="grow">Theme: <b class="mono">{{ ui.theme }}</b></span><button class="btn" @click="toggleTheme">Toggle light / dark</button></div>
      <div class="panel-b row"><span class="grow">Accent colour</span>
        <button v-for="a in ACCENTS" :key="a" class="btn" :class="{ active: ui.accent === a }" :aria-pressed="ui.accent === a" @click="setAccent(a)"><span class="swatch" :class="a"></span>{{ a === 'cyan' ? 'Cyan (default)' : 'Green' }}</button>
      </div>
    </section>
    <section v-if="analyticsAvailable()" class="panel">
      <div class="panel-h"><span class="icon sm">shield</span><h2>Privacy</h2><span class="spacer"></span><span class="tiny muted">applies to all your devices</span></div>
      <div class="panel-b col">
        <label class="kind">
          <input v-model="state.settings.shareUsage" type="checkbox" />
          <div><b>Share anonymous usage statistics</b><div class="small muted">Counts which screens are opened (for example "Plan week"), with browser, device type and rough location, to show what to improve. Never your planner, dates, IDs or what you type. No cookies. <a href="/privacy" target="_blank" rel="noopener">Privacy policy</a></div></div>
        </label>
      </div>
    </section>

    <section v-if="isEnabled('caffeine')" class="panel">
      <div class="panel-h"><span class="icon sm">local_cafe</span><h2>Wellbeing limits</h2></div>
      <div class="panel-b row">
        <label class="field"><span>Caffeine limit (mg)</span><input v-model.number="state.caffeineLimit" type="number" class="input mono" /></label>
      </div>
    </section>
    <section class="panel">
      <div class="panel-h"><span class="icon sm">database</span><h2>Data</h2></div>
      <div class="panel-b col">
        <div class="row wrap">
          <button class="btn" @click="exportJson"><span class="icon sm">download</span>Export JSON</button>
          <label class="btn"><span class="icon sm">upload</span>Import JSON<input type="file" accept="application/json" hidden @change="importJson" /></label>
          <span class="spacer"></span>
          <button class="btn danger-ghost" title="Delete everything in the planner and start with nothing (settings are kept)" @click="startEmpty"><span class="icon sm">delete_sweep</span>Start empty</button>
          <button class="btn danger-ghost" @click="reset"><span class="icon sm">restart_alt</span>Reset demo data</button>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.settings { padding: 16px; display: flex; flex-direction: column; gap: 12px; max-width: 820px; }
.wrap { flex-wrap: wrap; }
.steps { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 12px; }
.step { border: 1px solid var(--border); border-radius: 2px; padding: 10px 12px; display: flex; flex-direction: column; gap: 6px; }
.panel.focus { border-color: var(--accent); }
.cmd { padding: 6px 8px; background: var(--surface-2); border: 1px solid var(--border); border-radius: 2px; overflow-x: auto; white-space: nowrap; }
.step ol { margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 3px; }
.kind { display: flex; gap: 10px; align-items: flex-start; padding: 8px 0; border-bottom: 1px solid var(--border); cursor: pointer; }
.kind input { margin-top: 3px; }
.cap { max-width: 260px; }
.bo-h { margin-top: 8px; }
.bo { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.bo-l { width: 160px; }
.bo-t { width: 104px; }
.bo-d { display: flex; gap: 2px; }
.bo-d .btn { width: 24px; justify-content: center; padding: 0; }
.grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; margin-top: 6px; }
.phone-help { border: 1px solid var(--border); border-radius: 2px; padding: 8px 12px; }
.phone-help summary { cursor: pointer; }
.phone-help[open] { display: flex; flex-direction: column; gap: 8px; }
.phone-help p { margin: 0; }
.phone-help ol { margin: 4px 0 0; padding-left: 18px; display: flex; flex-direction: column; gap: 3px; }
.devs { display: flex; flex-direction: column; gap: 4px; border-top: 1px solid var(--border); padding-top: 10px; }
.dev { gap: 8px; padding: 4px 0; }
.btn:disabled { opacity: 0.4; cursor: not-allowed; }
.acct-btn { align-self: flex-end; }
.danger { color: var(--danger); }
.changes ul { margin: 4px 0 0; padding-left: 18px; display: flex; flex-direction: column; gap: 2px; max-height: 220px; overflow: auto; }
.cmd { gap: 8px; border: 1px solid var(--border); border-radius: 2px; padding: 6px 6px 6px 10px; background: var(--surface-2); }
.cmd code { overflow-x: auto; white-space: nowrap; }
.log { margin: 0; max-height: 240px; overflow: auto; white-space: pre-wrap; word-break: break-word; }
.spin { animation: spin 1s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
@media (max-width: 700px) { .steps, .grid { grid-template-columns: 1fr; } }
.swatch { width: 10px; height: 10px; border-radius: 50%; display: inline-block; margin-right: 6px; }
.swatch.cyan { background: #2bd4e6; }
.swatch.green { background: #3fb68b; }
.ed-opt { gap: 8px; align-items: center; cursor: pointer; }
.ed-opt input { margin: 0; }
.claude-intro { margin: 0 0 4px; }
.claude-m { gap: 10px; padding: 6px 0; border-top: 1px solid var(--border); }
.claude-add { gap: 8px; margin-top: 6px; }
.claude-m.chatgpt { margin-top: 8px; }
.chatgpt-help { padding: 2px 0 4px 34px; }
.btn.disabled { opacity: .5; pointer-events: none; }
</style>
