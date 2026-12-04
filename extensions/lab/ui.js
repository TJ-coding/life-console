// The research lab's page (/m/lab) and its Today card, in the Strategic plan's visual language (S-30): project tabs,
// a one-line header with an AIM line, and a map you grow (project → research questions → experiments) with the
// detail of whatever you select beside it. Nothing is asked up front: a new question or experiment is just a name,
// and its panel offers "+ Hypothesis", "+ Due date"… for when you get to them. Plain DOM, events delegated.
//
// Questions, in order (docs/DESIGN.md):
//   Project: which questions are open, and what is each one's experiment doing? what's due next?
//   Selected experiment: what's the plan so far, what happened, what backs it?
//   Overview: what's due next, and where does each project stand?
import { parseVars, parseMeasures, gridSize, runsDone, TABLE_MAX } from './model.js'
import { makeModel, cleanRows, Q_STATUS, X_STATUS, STAGES, isOpen, isActive, daysTo, todayISO, questionGlance, T } from './model.js'
import { figureTex, tableTex, parseCsv, bytes } from './latex.js'

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const PAGE = '/m/lab'
const href = (q) => `${PAGE}?${new URLSearchParams(Object.entries(q).filter(([, v]) => v)).toString()}`
const pad = (n) => String(n).padStart(2, '0')
/** An ISO time's day where the person is (a log entry's date). */
const localDay = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? String(iso).slice(0, 10) : todayISO(d) }
/** 0 → a, 25 → z, 26 → aa (as the agents' brief letters sub-questions). */
const letter = (k) => { let s = ''; for (let n = k + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(97 + ((n - 1) % 26)) + s; return s }
const icon = (name, cls = '') => `<span class="lc-icon ${cls}">${name}</span>`
const clip = (s, n = 60) => { s = String(s ?? '').trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s }

/*
 * A question or experiment has three forms, as in Paper: a short label (the name on the map and in tables), its
 * points (the logic as short bullets, one per line) and its full wording (title). Without points, the full wording's
 * sentences stand in; without a label, the wording cut short.
 */
const sentences = (t) => String(t ?? '').split(/(?<=[.;?!])\s+(?=[A-Z0-9(])/).map((x) => x.trim()).filter(Boolean)
export const pointsOf = (r) => {
  if (String(r.points ?? '').trim()) return String(r.points).split('\n').map((x) => x.replace(/^\s*(?:[-•*·]|\d+[.)])\s*/, '').trim()).filter(Boolean)
  return sentences(r.title)
}
export const labelOf = (r) => String(r.label ?? '').trim() || clip(r.title, 60)
/** The label over its points; the points are left out when they would only repeat the label. */
function named(r) {
  const l = pointsOf(r)
  const same = !String(r.label ?? '').trim() && !String(r.points ?? '').trim() && l.length === 1 && l[0].length <= 60
  return `<span class="lbl">${esc(labelOf(r))}</span>${same || !l.length ? '' : `<ul class="pts">${l.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`}`
}

/** "in 3d" / "today" / "2d late", and how urgent it is. */
function due(date, today = todayISO()) {
  const n = daysTo(date, today)
  if (n === null) return null
  return { text: n < 0 ? `${-n}d late` : n === 0 ? 'today' : `in ${n}d`, cls: n < 0 ? 'lc-danger' : n <= 2 ? 'lc-warn' : 'lc-muted', md: String(date).slice(5).replace('-', '/') }
}
const X_GLYPH = { idea: '·', planned: '◯', running: '▶', waiting: '⏸', analysing: '◐', done: '✓', abandoned: '✗' }
const Q_GLYPH = { open: '◯', testing: '!', answered: '✓', dropped: '✗' }
const xStatus = (x) => `<span class="st st-${esc(x.status)}" title="${esc(X_STATUS[x.status])}">${X_GLYPH[x.status] ?? ''} ${esc(X_STATUS[x.status] ?? x.status)}</span>`
const outcome = (x) => ({ supports: '<span class="lc-ok" title="Supports the hypothesis">✓</span>', refutes: '<span class="lc-danger" title="Refutes the hypothesis">✗</span>', inconclusive: '<span class="lc-warn" title="Inconclusive">~</span>' }[x.outcome] ?? '')

/** The optional parts of an experiment's plan, in the order they're offered. */
const X_FIELDS = [
  { key: 'waitingOn', label: 'Waiting on', ph: 'A job, data, a reply…', when: (x) => x.status === 'waiting' },
  { key: 'hypothesis', label: 'Hypothesis', ph: 'If … then …, because …', area: true },
  { key: 'dv', label: 'Measures', ph: 'Metric or benchmark' },
  { key: 'iv', label: 'Varies', ph: 'What you change' },
  { key: 'controls', label: 'Baselines', ph: 'What you compare against, what stays fixed' },
  { key: 'method', label: 'Method', ph: 'Data, models, procedure, compute', area: true },
  { key: 'success', label: 'Success if', ph: 'The result that would support the hypothesis', area: true },
  { key: 'caveat', label: 'Caveat', ph: 'What limits how far it can be trusted: sample-based, dirty commit…' },
  { key: 'start', label: 'Start', date: true },
  { key: 'due', label: 'Due date', date: true, hint: 'Shows on Deadlines and Today' },
]
/** Where an experiment's work lives: offered in their own section. */
const WHERE_FIELDS = [
  { key: 'repo', label: 'Repo', ph: 'e.g. github.com/you/project' },
  { key: 'branch', label: 'Branch', ph: 'e.g. exp/sliding-cutoff' },
  { key: 'folder', label: 'Folder', ph: 'Where the code is, e.g. experiments/35_sliding_cutoff' },
  { key: 'output', label: 'Output', ph: 'Where results go, e.g. $DATA_DIR/35_sliding_cutoff' },
  { key: 'jobs', label: 'Jobs', ph: 'Job ids, e.g. slurm 812345, 812346' },
]
const Q_FIELDS = [
  { key: 'why', label: 'Why it matters', ph: 'The gap or motivation behind it', area: true },
  { key: 'answer', label: 'Answer', ph: 'The finding, in a sentence or two', area: true },
]
const P_FIELDS = [
  { key: 'venue', label: 'Venue', ph: 'Where it will be published, e.g. ACL 2027' },
  { key: 'due', label: 'Target date', date: true },
]

export const STYLES = `
:host { display: block; }
.lab [hidden] { display: none !important; }
.lab { display: flex; flex-direction: column; gap: 12px; font-size: 13px; }
.lab .ghost { background: transparent; border: 1px solid transparent; color: var(--text); font: inherit; padding: 2px 4px; border-radius: 2px; min-width: 0; }
.lab .ghost:hover { border-color: var(--border); }
.lab .ghost:focus { border-color: var(--accent); outline: none; background: var(--surface); }
.lab textarea.ghost { resize: vertical; width: 100%; box-sizing: border-box; min-height: 44px; }
.lab .mono, .lab .lc-mono { font-family: var(--mono, 'JetBrains Mono', ui-monospace, monospace); }
.lab .tiny { font-size: 11px; } .lab .upper { text-transform: uppercase; letter-spacing: .06em; }
/* tabs, as Strategy's */
.lab .tabs { display: flex; gap: 2px; border-bottom: 1px solid var(--border); margin: -4px 0 0; overflow-x: auto; }
.lab .tab { display: inline-flex; align-items: center; gap: 6px; padding: 8px 12px; border: 0; border-bottom: 2px solid transparent; background: none; color: var(--muted); cursor: pointer; white-space: nowrap; font: inherit; font-size: 14px; }
.lab .tab:hover { color: var(--text); }
.lab .tab.on { color: var(--text); border-bottom-color: var(--accent); }
.lab .tab .dot { color: var(--accent); } .lab .tab .pct { font-size: 11px; color: var(--muted); }
.lab .tab.add { color: var(--accent); }
.lab .tab input { width: 220px; }
/* header */
.lab .hd { display: flex; flex-direction: column; gap: 8px; padding-bottom: 10px; border-bottom: 1px solid var(--border); }
.lab .hd .row1 { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.lab .hd h1 { margin: 0; font-size: 18px; font-weight: 700; white-space: nowrap; }
.lab .hd .title-in { font-size: 18px; font-weight: 700; flex: 0 1 420px; }
.lab .hd select { width: auto; }
.lab .hd .aim { display: flex; align-items: center; gap: 8px; font-size: 14px; }
.lab .hd .aim b { font-size: 13px; }
.lab .hd .aim input { flex: 1; font-size: 14px; }
.lab .meta { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; color: var(--muted); font-size: 12px; }
.lab .spacer { flex: 1; }
/* panels */
.lab .work { display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; align-items: start; }
.lab .work.with-side { grid-template-columns: minmax(0, 1fr) 480px; }
.lab .ph { display: flex; align-items: center; gap: 8px; padding: 8px 12px; border-bottom: 1px solid var(--border); }
.lab .ph h2 { margin: 0; font-size: 13px; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; }
.lab .btn-on { border-color: var(--accent) !important; color: var(--accent) !important; }
/* the map */
.lab .canvas { padding: 14px 16px 18px; background-image: radial-gradient(var(--border) 1px, transparent 1px); background-size: 16px 16px; display: flex; flex-direction: column; gap: 6px; overflow-x: auto; }
.lab .lane { font-size: 11px; color: var(--muted); letter-spacing: .06em; text-transform: uppercase; text-decoration: underline dotted; text-underline-offset: 3px; margin-top: 8px; }
.lab .node { background: var(--surface); border: 1px solid var(--border); border-radius: 2px; padding: 8px 10px; display: flex; flex-direction: column; gap: 5px; cursor: pointer; min-width: 0; }
.lab .node:hover { border-color: var(--muted); }
.lab .node.sel { border-color: var(--info); box-shadow: 0 0 0 2px var(--info); background: color-mix(in srgb, var(--info) 14%, var(--surface)); }
.lab .node .r { display: flex; align-items: center; gap: 8px; min-width: 0; }
.lab .node .nm { font-weight: 600; font-size: 13.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1; min-width: 0; }
.lab .node .sub { font-size: 12px; color: var(--muted); }
.lab .node .r.top { align-items: flex-start; }
.lab .nmw { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
.lab .nmw .lbl { font-weight: 600; font-size: 13.5px; line-height: 1.35; overflow-wrap: anywhere; }
.lab ul.pts { margin: 2px 0 0; padding-left: 16px; display: flex; flex-direction: column; gap: 1px; font-size: 12.5px; line-height: 1.4; }
.lab ul.pts li::marker { color: var(--muted); }
.lab .ttab .nmw { cursor: pointer; padding: 2px 4px; }
.lab .ttab .nmw:hover .lbl { color: var(--accent); }
.lab .f textarea.ghost { min-height: 0; overflow: hidden; resize: none; field-sizing: content; line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere; }
.lab details.sent > summary { font-size: 11px; color: var(--muted); text-transform: uppercase; letter-spacing: .06em; cursor: pointer; }
.lab details.sent[open] > summary { margin-bottom: 3px; }
.lab .dz-ed { border: 1px dashed var(--accent); padding: 8px; display: flex; flex-direction: column; gap: 8px; }
.lab table.dz td { padding: 0 2px; }
.lab table.dz input.ghost { width: 100%; min-width: 3.5em; box-sizing: border-box; font-variant-numeric: tabular-nums; }
.lab table.dz th.meas, .lab table.dz td.meas { background: color-mix(in srgb, var(--accent) 6%, transparent); }
.lab table.dz td.meas input:placeholder-shown { border-bottom: 1px dotted var(--border); }
.lab .archbar { padding: 8px 12px 10px; border-top: 1px dashed var(--border); }
.lab .archlist { margin-top: 6px; }
.lab .archlist .prow { opacity: .8; }
.lab .arch-note { display: flex; align-items: center; gap: 8px; }
.lab .proj { align-self: center; width: min(360px, 100%); border-color: var(--accent); }
.lab .bar { height: 3px; background: var(--surface-2); } .lab .bar i { display: block; height: 100%; background: var(--accent); }
.lab .cols { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 12px; align-items: start; }
.lab .col { display: flex; flex-direction: column; gap: 0; }
.lab .q { border-left: 3px solid var(--border); }
.lab .q.st-testing { border-left-color: var(--info); } .lab .q.st-answered { border-left-color: var(--accent); } .lab .q.warn { border-left-color: var(--warn); } .lab .q.st-dropped { opacity: .6; }
.lab .kids { margin-left: 12px; padding: 6px 0 0 10px; border-left: 1px solid color-mix(in srgb, var(--muted) 55%, var(--border)); display: flex; flex-direction: column; gap: 6px; }
.lab .x { padding: 6px 8px; gap: 3px; }
.lab .x .nm { font-weight: 500; font-size: 13px; }
.lab .x.st-running, .lab .x.st-analysing { border-color: color-mix(in srgb, var(--info) 45%, var(--border)); }
.lab .x.st-done { border-color: color-mix(in srgb, var(--accent) 45%, var(--border)); }
.lab .x.st-abandoned, .lab .x.st-idea { opacity: .7; }
.lab .x.st-waiting { border-color: color-mix(in srgb, var(--warn) 45%, var(--border)); }
.lab .st-waiting { color: var(--warn); }
.lab .x.also { border-style: dashed; opacity: .8; }
.lab .x.also .no { color: var(--muted); }
.lab .subwrap { display: flex; flex-direction: column; margin-top: 4px; }
.lab .q.subq { border-left-width: 2px; }
.lab .q.subq .nm { font-size: 13px; }
.lab .qadd { margin: -2px 0 -2px auto; flex: none; width: 22px; height: 22px; box-sizing: border-box; border: 1px solid var(--border); border-radius: 2px; background: var(--surface) linear-gradient(var(--accent), var(--accent)) center / 10px 2px no-repeat; color: transparent; font-size: 0; cursor: pointer; opacity: 0; transition: opacity .12s; padding: 0; position: relative; }
.lab .qadd::after { content: ''; position: absolute; left: 50%; top: 50%; width: 2px; height: 10px; margin: -5px 0 0 -1px; background: var(--accent); }
.lab .node:hover > .r > .qadd, .lab .node.sel > .r > .qadd, .lab .node:focus-within > .r > .qadd { opacity: 1; }
.lab .qadd:hover, .lab .qadd:focus-visible { border-color: var(--accent); background-color: color-mix(in srgb, var(--accent) 14%, var(--surface)); }
@media (hover: none) { .lab .qadd { opacity: 1; } }
.lab .qmenu { margin: -2px 0 -2px auto; flex: none; display: inline-flex; height: 22px; box-sizing: border-box; border: 1px solid var(--accent); border-radius: 2px; overflow: hidden; }
.lab .qmenu button { border: 0; background: var(--surface); color: var(--text); font: inherit; font-size: 12px; line-height: 1; height: 100%; margin: 0; padding: 0 8px; cursor: pointer; display: inline-flex; gap: 6px; align-items: center; }
.lab .qmenu button + button { border-left: 1px solid var(--border); }
.lab .qmenu button:hover, .lab .qmenu button:focus-visible { background: color-mix(in srgb, var(--accent) 16%, var(--surface)); outline: none; }
.lab .qmenu kbd { font: 10px var(--mono, monospace); color: var(--muted); border: 1px solid var(--border); border-radius: 2px; padding: 0 3px; }
.lab .node:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
.lab .addx { opacity: .75; }
.lab .wait-on { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
.lab .cav { display: flex; align-items: center; gap: 4px; color: var(--warn); font-size: 12px; }
.lab .cav input { flex: 1; font-size: 12px; color: var(--warn); }
.lab .clip1 { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.lab .prov { font-size: 11.5px; color: var(--muted); display: flex; flex-direction: column; gap: 2px; word-break: break-all; }
.lab .prov code { font-family: var(--mono, monospace); font-size: 11px; }
.lab .no { font-size: 11px; color: var(--info); white-space: nowrap; }
.lab .q .no { color: var(--accent); }
.lab .st { font-size: 11px; white-space: nowrap; color: var(--muted); }
.lab .st-running, .lab .st-analysing { color: var(--info); } .lab .st-done { color: var(--accent); }
.lab .thumbs { display: flex; gap: 4px; flex-wrap: wrap; }
.lab .thumbs img, .lab .thumbs .fx { width: 40px; height: 30px; object-fit: cover; border: 1px solid var(--border); background: var(--surface-2); font-size: 9px; display: inline-flex; align-items: center; justify-content: center; color: var(--muted); }
.lab .addx { border: 0; background: transparent; color: var(--muted); font-size: 11px; cursor: pointer; padding: 2px 0; text-align: left; }
.lab .addx:hover { color: var(--accent); }
.lab .addx-in { font-size: 12px; width: 100%; box-sizing: border-box; }
/* the table view */
.lab .tview { padding: 0 0 8px; }
.lab .twrap { overflow-x: auto; }
.lab .ttab { min-width: 720px; font-size: 13px; }
.lab .tbl.ttab th { position: static; font-size: 11px; color: var(--muted); text-transform: uppercase; letter-spacing: .06em; font-weight: 600; padding: 6px; border-bottom: 1px solid var(--border); background: var(--surface); }
.lab .ttab td { padding: 3px 6px; vertical-align: middle; }
.lab .ttab tr.tq > td { border-top: 1px solid color-mix(in srgb, var(--muted) 40%, var(--border)); }
.lab .ttab.casc tr.tq:not(.sub) > td { background: color-mix(in srgb, var(--surface-2) 60%, transparent); }
.lab .ttab tr.tq:not(.sub) .w { font-weight: 600; }
.lab .ttab tr.sel > td { background: color-mix(in srgb, var(--info) 14%, var(--surface)) !important; }
.lab .ttab tr.sel > td:first-child { box-shadow: inset 3px 0 0 var(--info); }
.lab .ttab tr.tx.st-abandoned, .lab .ttab tr.tq.st-dropped { opacity: .6; }
.lab .ttab tr.also td { font-size: 12px; }
.lab .ttab .w { width: 100%; box-sizing: border-box; }
.lab .ttab .cellnm { display: flex; flex-direction: column; min-width: 0; }
.lab .ttab .note { padding: 0 5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.lab .ttab .clip { display: inline-block; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; vertical-align: bottom; }
.lab .rowno { border: 0; background: none; padding: 2px 0; cursor: pointer; font-size: 11.5px; text-align: left; }
.lab .rowno:hover { text-decoration: underline; }
.lab .rowno:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
.lab .cell-sel { width: 100%; font-size: 12px; cursor: pointer; }
.lab .cell-sel.st-running, .lab .cell-sel.st-analysing, .lab .cell-sel.st-testing { color: var(--info); }
.lab .cell-sel.st-done, .lab .cell-sel.st-answered { color: var(--accent); }
.lab .cell-sel.st-waiting { color: var(--warn); }
.lab .cell-date { font-size: 12px; width: 100%; box-sizing: border-box; }
.lab .cell-date.unset:not(:focus):not(:hover) { color: transparent; }
.lab .cell-date.unset:not(:focus)::-webkit-calendar-picker-indicator { opacity: .35; }
.lab .cell-sel.unset { color: var(--muted); }
.lab .addcell { text-align: right; }
.lab .ttab tr:hover .qadd, .lab .ttab tr.sel .qadd, .lab .ttab tr:focus-within .qadd { opacity: 1; }
.lab .ttab .qadd, .lab .ttab .qmenu { margin: 0 0 0 auto; }
.lab .ttab .qmenu { position: relative; z-index: 1; }
.lab .addcell:has(.qmenu) { width: auto; white-space: nowrap; }
.lab .tsec + .tsec { margin-top: 10px; }
.lab .th3 { display: flex; align-items: center; gap: 8px; padding: 10px 12px 6px; font-size: 11px; text-transform: uppercase; letter-spacing: .06em; }
.lab .start { align-self: center; width: min(520px, 100%); text-align: center; padding: 24px 16px; display: flex; flex-direction: column; gap: 10px; }
.lab .start input { font-size: 15px; padding: 8px 10px; }
/* side panel */
.lab .side { position: sticky; top: 8px; max-height: calc(100vh - 140px); overflow: auto; }
.lab .side .body { padding: 12px; display: flex; flex-direction: column; gap: 14px; }
.lab .side .title-in { font-size: 16px; font-weight: 600; width: 100%; }
.lab .f { display: flex; flex-direction: column; gap: 3px; }
.lab .f > label { font-size: 11px; color: var(--muted); text-transform: uppercase; letter-spacing: .06em; display: flex; gap: 6px; }
.lab .f input.ghost { width: 100%; box-sizing: border-box; }
.lab .chips { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.lab .chip-add { border: 1px dashed var(--border); background: transparent; color: var(--muted); border-radius: 2px; padding: 2px 8px; font-size: 12px; cursor: pointer; font-family: inherit; }
.lab .chip-add:hover { color: var(--accent); border-color: var(--accent); }
.lab .seg { display: inline-flex; border: 1px solid var(--border); border-radius: 2px; overflow: hidden; }
.lab .seg button { border: 0; border-right: 1px solid var(--border); background: transparent; color: var(--muted); padding: 4px 8px; font-size: 12px; cursor: pointer; font-family: inherit; }
.lab .seg button:last-child { border-right: 0; }
.lab .seg button.on { background: color-mix(in srgb, var(--accent) 16%, transparent); color: var(--text); }
.lab .sec { display: flex; flex-direction: column; gap: 6px; border-top: 1px solid var(--border); padding-top: 10px; }
.lab .sec > .h { display: flex; align-items: center; gap: 8px; font-size: 11px; color: var(--muted); text-transform: uppercase; letter-spacing: .06em; }
.lab .evgrid { display: grid; grid-template-columns: repeat(auto-fill, minmax(84px, 1fr)); gap: 6px; }
.lab .ev { border: 1px solid var(--border); background: var(--surface-2); height: 64px; display: flex; align-items: center; justify-content: center; cursor: pointer; position: relative; overflow: hidden; font-size: 11px; color: var(--muted); padding: 0; }
.lab .ev img { width: 100%; height: 100%; object-fit: cover; }
.lab .ev.on { outline: 2px solid var(--info); }
.lab .ev .ans { position: absolute; top: 2px; right: 3px; color: var(--accent); font-size: 12px; text-shadow: 0 0 3px var(--bg); }
.lab .evd { border: 1px solid var(--border); padding: 8px; display: flex; flex-direction: column; gap: 6px; }
.lab .acts { display: flex; flex-wrap: wrap; gap: 6px; }
.lab .drop.over { outline: 2px dashed var(--accent); outline-offset: 4px; }
.lab .log { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
.lab .log li { display: flex; gap: 8px; padding: 4px 0; font-size: 13px; border-top: 1px solid var(--border); }
.lab .log li:first-child { border-top: 0; }
.lab .log .logday { padding: 0; font-size: 11px; }
.lab .log input[type=date] { width: 130px; }
.lab .side:focus { outline: none; }
.lab .res { margin: 0; border: 1px solid var(--border); background: var(--surface); padding: 8px; display: flex; flex-direction: column; gap: 6px; }
.lab .res.answers { border-color: color-mix(in srgb, var(--accent) 55%, var(--border)); }
.lab .res .fig { display: block; width: 100%; max-height: 360px; object-fit: contain; background: #fff; border: 1px solid var(--border); }
.lab .res figcaption { display: flex; align-items: baseline; gap: 6px; font-size: 12.5px; }
.lab .res figcaption input { flex: 1; font-size: 12.5px; }
.lab .res .file { display: flex; align-items: center; gap: 6px; padding: 4px 0; }
.lab .tbl-wrap { overflow-x: auto; max-height: 320px; overflow-y: auto; }
.lab .tbl th { text-transform: none; letter-spacing: 0; font-size: 12px; color: var(--text); border-bottom: 1.5px solid var(--text); position: sticky; top: 0; background: var(--surface); }
.lab .tbl td.num { text-align: right; font-variant-numeric: tabular-nums; }
.lab .tbl-ed { border: 1px dashed var(--accent); padding: 8px; display: flex; flex-direction: column; gap: 6px; }
.lab .tbl-ed textarea { min-height: 96px; font-size: 12px; white-space: pre; }
.lab .tbl { width: 100%; border-collapse: collapse; font-size: 12px; }
.lab .tbl td, .lab .tbl th { border-bottom: 1px solid var(--border); padding: 2px 6px; text-align: left; }
/* overview */
.lab .hero { display: flex; flex-direction: row; text-align: left; align-items: center; justify-content: space-between; gap: 16px; padding: 14px 18px; border-left: 3px solid var(--border); cursor: pointer; }
.lab .hero.warn { border-left-color: var(--warn); } .lab .hero.danger { border-left-color: var(--danger); }
.lab .hero > div:first-child { flex: 1; min-width: 0; }
.lab .hero .ttl { font-size: 22px; font-weight: 600; }
.lab .hero .big { font: 700 34px/1 var(--mono, monospace); }
.lab .prow { display: grid; grid-template-columns: 70px minmax(0, 1fr) auto; gap: 10px; align-items: center; padding: 9px 12px; border-top: 1px solid var(--border); cursor: pointer; font-size: 14px; }
.lab .prow:hover { background: var(--surface-2); }
.lab .prow .xs { display: flex; gap: 4px; flex-wrap: wrap; }
.lab .xchip { font-size: 11px; border: 1px solid var(--border); padding: 0 5px; border-radius: 2px; white-space: nowrap; }
.lab .more-btn { align-self: flex-end; }
@media (max-width: 900px) {
  .lab .work.with-side { grid-template-columns: 1fr; }
  .lab .side { position: static; max-height: none; }
}
@media (max-width: 700px) {
  .lab .hero .big { font-size: 26px; } .lab .hero .ttl { font-size: 18px; }
  .lab .prow { grid-template-columns: 1fr auto; } .lab .prow .rq { display: none; }
  .lab .seg { display: flex; flex-wrap: wrap; } .lab .seg button { flex: 1 0 auto; border-bottom: 1px solid var(--border); }
  .lab .ph { flex-wrap: wrap; } .lab .ph .seg { display: inline-flex; flex-wrap: nowrap; } .lab .ph .seg button { flex: none; border-bottom: 0; }
}
`

/* ── the page ── */
export function mountPage(el, lc, { query = {} } = {}) {
  const m = makeModel(lc)
  try { m.reconcile() } catch (e) { console.warn('lab: reconcile', e) }
  const url = (id, download = false) => (id ? lc.files.url(id, { download }) : '')
  /** A big image's small copy (made by the server), for thumbnails and the panel; the original opens on click. */
  const thumb = (id) => (id ? lc.files.url(id, { thumb: true }) : '')
  /** Rows of an uploaded CSV/TSV, read once (by file id). */
  const csvRows = new Map()
  const isImage = (e) => e.kind === 'figure' && /^image\//.test(e.mime ?? '')
  const extOf = (e) => (e.rows ? 'TABLE' : (String(e.name).split('.').pop() || 'file').toUpperCase())
  const toTsv = (rows) => rows.map((r) => r.join('\t')).join('\n')
  const root = el.getRootNode()
  // Map or table (as Strategy's Table toggle), from the URL so it lasts across projects and reloads: v=table, t=split
  const view = query.v === 'table' ? (query.t === 'split' ? 'split' : 'cascade') : 'map'
  const viewQ = () => (view === 'map' ? {} : { v: 'table', t: view === 'split' ? 'split' : '' })
  const ui = { sel: null, reveal: new Set(), draft: null, showEv: true, more: false, newProject: false, addingX: null, addingSub: null, menu: null }
  const byId = (type, id) => (id ? lc.data.list(type).find((r) => r.id === id) ?? null : null)
  const rec = (ref) => (ref ? lc.data.get(ref) : null)
  const projects = () => m.projects()
  const project = () => byId(T.project, query.p) ?? (projects().length === 1 && !query.all ? projects()[0] : null)
  if (query.s) { const r = lc.data.list(T.experiment).concat(lc.data.list(T.question)).find((x) => x.id === query.s); if (r) ui.sel = r.ref }

  /**
   * RQ and EX numbers, as Strategy numbers PSGs and SIGs (display only: order within the parent), the same as the
   * agents' brief: RQ1, its sub-questions lettered RQ1a, RQ1b; experiments under RQ1 EX1.1, under RQ1b EX1b.1 (so
   * EX1.1 is plainly RQ1's own).
   */
  function numbers(p) {
    const n = new Map()
    const exps = (q, path) => m.experiments(q.ref).forEach((x, j) => n.set(x.ref, `EX${path}.${j + 1}`))
    m.questions(p.ref).forEach((q, i) => {
      n.set(q.ref, `RQ${i + 1}`)
      m.subQuestions(q.ref).forEach((sq, k) => { n.set(sq.ref, `RQ${i + 1}${letter(k)}`); exps(sq, `${i + 1}${letter(k)}`) })
      exps(q, `${i + 1}`)
    })
    return n
  }

  /* ── pieces ── */
  const tabs = (p) => `<nav class="tabs" aria-label="Research projects">
    <button class="tab${p ? '' : ' on'}" data-go="${href({ all: '1' })}">${icon('grid_view')}All projects</button>
    ${projects().map((pp, i) => { const g = progress(pp); return `<button class="tab${p?.id === pp.id ? ' on' : ''}" data-go="${esc(href({ p: pp.id, ...viewQ() }))}"><span class="dot">●</span><span class="mono">RP-${pad(i + 1)}</span> ${esc(pp.title)} <span class="pct mono">${g.answered}/${g.total}</span></button>` }).join('')}
    ${ui.newProject ? '<span class="tab"><input class="ghost" data-add="project" placeholder="Project name… (Enter)" aria-label="New project"></span>' : `<button class="tab add" data-act="new-project">+ New project</button>`}
  </nav>`
  function progress(p) {
    const qs = m.live(m.questions(p.ref))
    return { total: qs.length, answered: qs.filter((q) => q.status === 'answered').length }
  }
  const field = (r, f) => {
    const v = r[f.key] ?? ''
    const input = f.date
      ? `<input type="date" class="ghost mono" data-field="${f.key}" data-ref="${esc(r.ref)}" value="${esc(v)}">`
      : f.area ? `<textarea class="ghost" data-field="${f.key}" data-ref="${esc(r.ref)}" placeholder="${esc(f.ph)}">${esc(v)}</textarea>`
        // a one-line field still wraps and grows, so long text is never cut off; Enter saves it
        : `<textarea class="ghost one" rows="1" data-field="${f.key}" data-ref="${esc(r.ref)}" placeholder="${esc(f.ph)}">${esc(v)}</textarea>`
    return `<div class="f"><label>${esc(f.label)}${f.hint ? `<span style="text-transform:none;letter-spacing:0">· ${esc(f.hint)}</span>` : ''}</label>${input}</div>`
  }
  /** The fields that have something (or were just asked for), then "+ …" for the rest. */
  function grow(r, fields) {
    const shown = fields.filter((f) => (r[f.key] ?? '') !== '' || ui.reveal.has(`${r.id}:${f.key}`) || f.when?.(r))
    const rest = fields.filter((f) => !shown.includes(f))
    return `${shown.map((f) => field(r, f)).join('')}
      ${rest.length ? `<div class="chips">${rest.map((f) => `<button class="chip-add" data-reveal="${f.key}" data-ref="${esc(r.ref)}">+ ${esc(f.label)}</button>`).join('')}</div>` : ''}`
  }

  function mapView(p) {
    const qs = m.live(m.questions(p.ref))
    const no = numbers(p)
    const g = progress(p)
    const projNode = `<div class="node proj${ui.sel === p.ref ? ' sel' : ''}" data-sel="${esc(p.ref)}">
      <div class="r"><span class="lc-chip" style="color:var(--accent);border-color:var(--accent)">PROJECT</span><span class="spacer"></span><span class="mono tiny lc-muted">${esc(STAGES[p.stage] ?? '')}</span></div>
      <div class="nm" style="white-space:normal">${esc(p.aim || p.title)}</div>
      ${g.total ? `<div class="r tiny mono"><span class="lc-muted">QUESTIONS ANSWERED</span><span class="spacer"></span><span>${g.answered}/${g.total}</span></div><div class="bar"><i style="width:${Math.round((100 * g.answered) / g.total)}%"></i></div>` : ''}
    </div>`
    if (!qs.length) {
      return `${projNode}<div class="start lc-panel">
        <div style="font-size:16px;font-weight:600">What do you want to find out?</div>
        <div class="lc-muted">Start with one research question. You'll plan experiments under it as you go.</div>
        <input data-add="question" data-ref="${esc(p.ref)}" placeholder="e.g. Does centered cosine remove hubness? (Enter)" aria-label="First research question">
      </div>`
    }
    const xNode = (x) => {
      const d = isOpen(x) ? due(x.due) : null
      const evs = ui.showEv ? m.evidence(x.ref) : []
      const also = m.alsoFor(x)
      return `<div class="node x st-${esc(x.status)}${ui.sel === x.ref ? ' sel' : ''}" data-sel="${esc(x.ref)}" tabindex="0">
        <div class="r top"><span class="mono no">${no.get(x.ref)}</span><div class="nmw">${named(x)}</div>${outcome(x)}</div>
        <div class="r">${xStatus(x)}${x.status === 'waiting' && x.waitingOn ? `<span class="tiny lc-muted wait-on" title="Waiting on">${esc(x.waitingOn)}</span>` : ''}<span class="spacer"></span>${d ? `<span class="mono tiny ${d.cls}">${icon('alarm', 'sm')} ${esc(d.text)}</span>` : ''}</div>
        ${x.design?.rows ? `<div class="tiny lc-muted mono">${icon('table', 'sm')} ${runsDone(x.design)}/${x.design.rows.length} runs</div>` : ''}
        ${x.caveat ? `<div class="tiny lc-warn clip1" title="Caveat: ${esc(x.caveat)}">⚠ ${esc(x.caveat)}</div>` : ''}
        ${also.length ? `<div class="tiny lc-muted mono">also ${also.map((r) => esc(no.get(r) ?? '')).join(', ')}</div>` : ''}
        ${evs.length ? `<div class="thumbs">${evs.slice(0, 6).map((e) => (isImage(e) ? `<img src="${esc(thumb(e.fileId))}" alt="${esc(e.title)}" loading="lazy">` : `<span class="fx">${esc(extOf(e).slice(0, 5))}</span>`)).join('')}</div>` : ''}
      </div>`
    }
    /** Experiments from other questions that also answer this one: a pointer, not a copy. */
    const alsoNodes = (q) => m.alsoExperiments(q.ref).filter((x) => !m.shelved(x)).map((x) => `<div class="node x also st-${esc(x.status)}" data-sel="${esc(x.ref)}" tabindex="0" title="Under ${esc(no.get(m.parentRef(x)) ?? '')}; also answers this question">
        <div class="r"><span class="mono no">↳ ${no.get(x.ref) ?? ''}</span><span class="nm">${esc(labelOf(x))}</span>${outcome(x)}</div></div>`).join('')
    // Adding is done from the question's own "+" (or E / S with it selected); the name box opens where the new
    // item will appear. A question with nothing under it keeps one faint prompt, so a new question says what's next.
    const newX = (q) => (ui.addingX === q.ref ? `<input class="ghost addx-in" data-add="experiment" data-ref="${esc(q.ref)}" placeholder="Experiment name… (Enter · Esc)" aria-label="New experiment under ${esc(no.get(q.ref))}">` : '')
    const newSub = (q) => (ui.addingSub === q.ref ? `<input class="ghost addx-in" data-add="question" data-ref="${esc(q.ref)}" placeholder="Sub-question… (Enter · Esc)" aria-label="New sub-question under ${esc(no.get(q.ref))}">` : '')
    const empty = (q, sub) => (ui.addingX !== q.ref && ui.addingSub !== q.ref && !m.live(m.experiments(q.ref)).length && (sub || !m.live(m.subQuestions(q.ref)).length)
      ? `<button class="addx" data-act="add-x" data-ref="${esc(q.ref)}">+ Experiment</button>` : '')
    const addMenu = (q, sub) => {
      if (sub) return `<button class="qadd" data-act="add-x" data-ref="${esc(q.ref)}" title="Add an experiment (E)" aria-label="Add an experiment to ${esc(no.get(q.ref))}">+</button>`
      if (ui.menu !== q.ref) return `<button class="qadd" data-act="menu" data-ref="${esc(q.ref)}" title="Add an experiment (E) or a sub-question (S)" aria-label="Add to ${esc(no.get(q.ref))}" aria-haspopup="menu">+</button>`
      return `<span class="qmenu" role="menu"><button role="menuitem" data-act="add-x" data-ref="${esc(q.ref)}">Experiment <kbd>E</kbd></button><button role="menuitem" data-act="add-sub" data-ref="${esc(q.ref)}">Sub-question <kbd>S</kbd></button></span>`
    }
    const qNode = (q, sub = false) => {
      const gl = questionGlance(m, q)
      const ev = m.supporting(q.ref)
      const warn = gl.needsEvidence || gl.openSubs
      return `<div class="node q${sub ? ' subq' : ''} st-${esc(q.status)}${warn ? ' warn' : ''}${ui.sel === q.ref ? ' sel' : ''}${ui.menu === q.ref ? ' menu-open' : ''}" data-sel="${esc(q.ref)}" tabindex="0">
          <div class="r top"><span class="mono no">${no.get(q.ref)}</span><div class="nmw">${named(q)}</div>${addMenu(q, sub)}</div>
          <div class="r tiny mono"><span class="${warn ? 'lc-warn' : gl.toConfirm ? 'lc-info' : q.status === 'answered' ? 'lc-ok' : 'lc-muted'}">${gl.needsEvidence ? '! needs evidence' : gl.openSubs ? '! sub-question open' : gl.toConfirm ? '? which result answers it' : `${Q_GLYPH[q.status] ?? ''} ${esc(Q_STATUS[q.status] ?? q.status).toLowerCase()}`}</span><span class="spacer"></span>${gl.subs ? `<span class="lc-muted" title="Sub-questions answered">${gl.subsAnswered}/${gl.subs} sub</span>` : ''}${ev.length ? `<span class="lc-muted">${icon('image', 'sm')}${ev.length}</span>` : ''}</div>
        </div>`
    }
    const cols = qs.map((q) => {
      const subs = m.live(m.subQuestions(q.ref))
      return `<div class="col">
        ${qNode(q)}
        <div class="kids">
          ${m.live(m.experiments(q.ref)).map(xNode).join('')}
          ${newX(q)}
          ${alsoNodes(q)}
          ${empty(q, false)}
          ${subs.map((sq) => `<div class="subwrap">${qNode(sq, true)}<div class="kids">${m.live(m.experiments(sq.ref)).map(xNode).join('')}${newX(sq)}${alsoNodes(sq)}${empty(sq, true)}</div></div>`).join('')}
          ${newSub(q)}
        </div>
      </div>`
    }).join('')
    return `${projNode}<div class="lane">Research questions · RQ → experiments · EX</div><div class="cols">${cols}</div>
      ${ui.addingQ ? `<input class="ghost addx-in" style="max-width:420px" data-add="question" data-ref="${esc(p.ref)}" placeholder="Research question… (Enter)" aria-label="New research question">` : ''}`
  }

  /**
   * The table view, as Strategy's goal tables: Cascade (one table in the map's order, sub-questions and experiments
   * indented under their question) or Decomposed (a table of questions, then one of experiments with a filter).
   * Titles, statuses, dates and outcomes edit in place; the number opens the item's panel.
   */
  function tableView(p) {
    const no = numbers(p)
    const qs = m.live(m.questions(p.ref))
    const xsOf = (q) => m.live(m.experiments(q.ref))
    const subsOf = (q) => m.live(m.subQuestions(q.ref))
    const sel = (r) => (ui.sel === r.ref ? ' sel' : '')
    const num = (r, extra = '') => `<button class="rowno mono no" data-sel="${esc(r.ref)}" title="Open ${esc(no.get(r.ref) ?? '')}">${extra}${esc(no.get(r.ref) ?? '')}</button>`
    // as on the map: the label over its points; the full wording is edited in the side panel
    const title = (r) => `<div class="nmw" data-sel="${esc(r.ref)}" title="${esc(r.title)}">${named(r)}</div>`
    const opts = (map, v) => Object.entries(map).map(([k, t]) => `<option value="${k}"${(v ?? '') === k ? ' selected' : ''}>${esc(t)}</option>`).join('')
    const qStatus = (q) => `<select class="ghost cell-sel st-${esc(q.status)}" data-field="status" data-ref="${esc(q.ref)}" aria-label="Status of ${esc(no.get(q.ref))}">${opts(Q_STATUS, q.status)}</select>`
    const xStat = (x) => `<select class="ghost cell-sel st-${esc(x.status)}" data-field="status" data-ref="${esc(x.ref)}" aria-label="Status of ${esc(no.get(x.ref))}">${opts(X_STATUS, x.status)}</select>`
    const date = (x, k) => `<input type="date" class="ghost mono cell-date${x[k] ? '' : ' unset'}${k === 'due' && isOpen(x) ? ` ${due(x.due)?.cls ?? ''}` : ''}" data-field="${k}" data-ref="${esc(x.ref)}" value="${esc(x[k] ?? '')}" aria-label="${k === 'due' ? 'Due' : 'Start'} of ${esc(no.get(x.ref))}">`
    const outc = (x) => `<select class="ghost cell-sel${x.outcome ? '' : ' unset'}" data-field="outcome" data-ref="${esc(x.ref)}" aria-label="Outcome of ${esc(no.get(x.ref))}">${opts({ '': '—', supports: 'Supports', refutes: 'Refutes', inconclusive: 'Inconclusive' }, x.outcome)}</select>`
    const results = (n) => (n ? `<span class="lc-muted mono">${icon('image', 'sm')}${n}</span>` : '')
    const qNote = (q) => {
      const gl = questionGlance(m, q)
      if (gl.needsEvidence) return '<span class="lc-warn">! needs evidence</span>'
      if (gl.openSubs) return '<span class="lc-warn">! sub-question open</span>'
      if (gl.toConfirm) return '<span class="lc-info">? which result answers it</span>'
      if (q.answer) return `<span class="lc-muted clip" title="${esc(q.answer)}">${esc(q.answer)}</span>`
      return gl.subs ? `<span class="lc-muted mono">${gl.subsAnswered}/${gl.subs} sub answered</span>` : ''
    }
    const xNote = (x) => [x.status === 'waiting' && x.waitingOn ? `waiting on ${x.waitingOn}` : '', x.jobs ? `jobs ${x.jobs}` : '', m.alsoFor(x).length ? `also ${m.alsoFor(x).map((r) => no.get(r)).join(', ')}` : ''].filter(Boolean).join(' · ')
    const add = (q, sub) => {
      if (sub) return `<button class="qadd" data-act="add-x" data-ref="${esc(q.ref)}" title="Add an experiment (E)" aria-label="Add an experiment to ${esc(no.get(q.ref))}">+</button>`
      if (ui.menu !== q.ref) return `<button class="qadd" data-act="menu" data-ref="${esc(q.ref)}" title="Add an experiment (E) or a sub-question (S)" aria-label="Add to ${esc(no.get(q.ref))}" aria-haspopup="menu">+</button>`
      return `<span class="qmenu" role="menu"><button role="menuitem" data-act="add-x" data-ref="${esc(q.ref)}">Experiment <kbd>E</kbd></button><button role="menuitem" data-act="add-sub" data-ref="${esc(q.ref)}">Sub-question <kbd>S</kbd></button></span>`
    }
    const addRow = (q, kind, depth) => ((kind === 'x' ? ui.addingX : ui.addingSub) === q.ref
      ? `<tr class="addrow"><td></td><td colspan="6" style="padding-left:${6 + depth * 18}px"><input class="ghost addx-in" data-add="${kind === 'x' ? 'experiment' : 'question'}" data-ref="${esc(q.ref)}" placeholder="${kind === 'x' ? 'Experiment name' : 'Sub-question'}… (Enter · Esc)" aria-label="New ${kind === 'x' ? 'experiment' : 'sub-question'} under ${esc(no.get(q.ref))}"></td></tr>` : '')
    const addQ = ui.addingQ ? `<div style="padding:8px 12px"><input class="ghost addx-in" style="max-width:420px" data-add="question" data-ref="${esc(p.ref)}" placeholder="Research question… (Enter)" aria-label="New research question"></div>` : ''

    if (view === 'cascade') {
      const xRow = (x, depth) => `<tr class="tx st-${esc(x.status)}${sel(x)}"><td>${num(x)}</td>
        <td style="padding-left:${6 + depth * 18}px"><div class="cellnm">${title(x, `Title of ${no.get(x.ref)}`)}${xNote(x) ? `<div class="tiny lc-muted note">${esc(xNote(x))}</div>` : ''}</div></td>
        <td>${xStat(x)}</td><td>${date(x, 'due')}</td><td>${outc(x)}</td><td>${results(m.evidence(x.ref).length)}</td><td></td></tr>`
      const alsoRow = (x, depth) => `<tr class="tx also${sel(x)}"><td>${num(x, '↳ ')}</td><td style="padding-left:${6 + depth * 18}px" colspan="5"><span class="lc-muted">${esc(labelOf(x))}</span> <span class="tiny lc-muted">· under ${esc(no.get(m.parentRef(x)) ?? '')}, also answers this</span></td><td></td></tr>`
      const qRow = (q, depth) => `<tr class="tq${depth ? ' sub' : ''} st-${esc(q.status)}${sel(q)}"><td>${num(q)}</td>
        <td style="padding-left:${6 + depth * 18}px"><div class="cellnm">${title(q, `Question ${no.get(q.ref)}`)}<div class="tiny note">${qNote(q)}</div></div></td>
        <td>${qStatus(q)}</td><td></td><td></td><td>${results(m.supporting(q.ref).length)}</td><td class="addcell">${add(q, depth > 0)}</td></tr>`
      const block = (q, depth) => [qRow(q, depth), ...xsOf(q).map((x) => xRow(x, depth + 1)), addRow(q, 'x', depth + 1), ...m.alsoExperiments(q.ref).filter((x) => !m.shelved(x)).map((x) => alsoRow(x, depth + 1))].join('')
      const body = qs.map((q) => block(q, 0) + subsOf(q).map((sq) => block(sq, 1)).join('') + addRow(q, 'sub', 1)).join('')
      return `<div class="twrap"><table class="tbl ttab casc"><thead><tr><th style="width:74px">No.</th><th>Question / experiment</th><th style="width:130px">Status</th><th style="width:128px">Due</th><th style="width:118px">Outcome</th><th style="width:46px" title="Results (figures, tables, files)">Res.</th><th style="width:34px"></th></tr></thead><tbody>${body}</tbody></table></div>${addQ}`
    }

    // Decomposed: questions, then experiments (filtered to one question if asked)
    const allQ = qs.flatMap((q) => [q, ...subsOf(q)])
    const qBody = allQ.map((q) => {
      const sub = m.isSub(q)
      const xs = xsOf(q)
      return `<tr class="tq${sub ? ' sub' : ''} st-${esc(q.status)}${sel(q)}"><td>${num(q)}</td>
        <td style="padding-left:${sub ? 24 : 6}px"><div class="cellnm">${title(q, `Question ${no.get(q.ref)}`)}<div class="tiny note">${qNote(q)}</div></div></td>
        <td>${qStatus(q)}</td><td class="mono tiny">${xs.length ? `${xs.filter((x) => !isOpen(x)).length}/${xs.length} done` : '<span class="lc-muted">none</span>'}</td><td>${results(m.supporting(q.ref).length)}</td><td class="addcell">${add(q, sub)}</td></tr>${addRow(q, 'x', sub ? 2 : 1)}${sub ? '' : ''}`
    }).join('') + qs.map((q) => addRow(q, 'sub', 1)).join('')
    const f = ui.tfilter && allQ.some((q) => q.ref === ui.tfilter) ? ui.tfilter : ''
    const inF = (q) => !f || q.ref === f || m.parentRef(q) === f
    const xs = allQ.filter(inF).flatMap(xsOf)
    const xBody = xs.map((x) => `<tr class="tx st-${esc(x.status)}${sel(x)}"><td>${num(x)}</td>
        <td><div class="cellnm">${title(x, `Title of ${no.get(x.ref)}`)}${xNote(x) ? `<div class="tiny lc-muted note">${esc(xNote(x))}</div>` : ''}</div></td>
        <td class="mono tiny lc-muted">${esc(no.get(m.parentRef(x)) ?? '')}</td><td>${xStat(x)}</td><td>${date(x, 'start')}</td><td>${date(x, 'due')}</td><td>${outc(x)}</td><td>${results(m.evidence(x.ref).length)}</td></tr>`).join('')
    return `<div class="tsec"><div class="th3 mono">Research questions <span class="lc-muted">${allQ.length}</span></div>
      <div class="twrap"><table class="tbl ttab"><thead><tr><th style="width:74px">No.</th><th>Question</th><th style="width:130px">Status</th><th style="width:96px">Experiments</th><th style="width:46px" title="Results backing it">Res.</th><th style="width:34px"></th></tr></thead><tbody>${qBody}</tbody></table></div>${addQ}</div>
      <div class="tsec"><div class="th3 mono">Experiments <span class="lc-muted">${xs.length}</span><span class="spacer"></span>
        <select class="tiny" data-act="tfilter" aria-label="Show experiments of"><option value="">All questions</option>${allQ.map((q) => `<option value="${esc(q.ref)}"${f === q.ref ? ' selected' : ''}>${esc(no.get(q.ref))}${m.isSub(q) ? '' : ' (with subs)'}</option>`).join('')}</select></div>
      <div class="twrap"><table class="tbl ttab"><thead><tr><th style="width:74px">No.</th><th>Experiment</th><th style="width:60px">Under</th><th style="width:130px">Status</th><th style="width:128px">Start</th><th style="width:128px">Due</th><th style="width:118px">Outcome</th><th style="width:46px">Res.</th></tr></thead><tbody>${xBody || '<tr><td></td><td colspan="7" class="lc-muted">No experiments yet: + on a question adds one.</td></tr>'}</tbody></table></div></div>`
  }

  /** Label, points, then the full wording folded: the item's three forms (as in Paper). */
  const forms = (r, { what, ph }) => `
    <div class="f"><label>Short label</label><input class="ghost title-in" data-field="label" data-ref="${esc(r.ref)}" value="${esc(r.label ?? '')}" placeholder="${esc(clip(r.title, 60) || 'A few words')}" aria-label="Short label"></div>
    <div class="f"><label>Points <span class="lc-muted" style="text-transform:none;letter-spacing:0">one per line, in order</span></label><textarea class="ghost pts-in" rows="2" data-field="points" data-ref="${esc(r.ref)}" placeholder="${ph}" aria-label="Points">${esc(pointsOf(r).join('\n'))}</textarea></div>
    <details class="f sent"${r.title ? '' : ' open'}><summary>${what}</summary><textarea class="ghost" rows="2" data-field="title" data-ref="${esc(r.ref)}" aria-label="${what}">${esc(r.title)}</textarea></details>`
  /** Archived (or shelved with its question): a note with Restore. */
  const archNote = (r, no) => {
    if (r.archived) return `<div class="lc-info arch-note"><span style="flex:1">Archived: kept with its results, but off the map, the table, Today and Deadlines.</span><button class="lc-btn sm" data-act="archive" data-ref="${esc(r.ref)}">Restore</button></div>`
    if (!m.shelved(r)) return ''
    let up = rec(m.parentRef(r)); while (up && !up.archived) up = rec(m.parentRef(up))
    return up ? `<div class="lc-info">Archived with <a style="cursor:pointer" data-sel="${esc(up.ref)}">${esc(no.get(up.ref) ?? '')} ${esc(labelOf(up))}</a>.</div>` : ''
  }
  const archBtn = (r) => `<button class="lc-btn sm" data-act="archive" data-ref="${esc(r.ref)}" title="${r.archived ? 'Put it back on the map' : 'Set it aside: off the map and table, kept with its results'}">${icon(r.archived ? 'unarchive' : 'inventory_2', 'sm')} ${r.archived ? 'Restore' : 'Archive'}</button>`
  /**
   * The plan table: while planning, what varies and what is measured, one row per run; filled in as results come,
   * then saved as the result table. Made in one small step (two boxes and a choice), edited in place after.
   */
  const dzCount = (dr) => {
    const vars = parseVars(dr.vars)
    if (!vars.length) return 'Add a variable to see the runs.'
    if (dr.mode === 'list') return `${Math.max(1, vars[0].values.length)} run${vars[0].values.length > 1 ? 's' : ''} to start: add, change or remove rows after.`
    const n = gridSize(vars)
    return n > TABLE_MAX.rows ? `${n} runs: more than ${TABLE_MAX.rows}. Use fewer values, or list the runs yourself.` : `${n} run${n === 1 ? '' : 's'} · ${vars.map((v) => `${Math.max(1, v.values.length)} ${v.name}`).join(' × ')}`
  }
  function designSec(x) {
    const dz = x.design?.vars ? x.design : null
    if (ui.dz?.ref === x.ref) {
      const dr = ui.dz
      return `<div class="sec dz-ed"><div class="h">Plan table</div>
        <div class="f"><label>What varies <span style="text-transform:none;letter-spacing:0">one per line · name: values or a range</span></label><textarea class="ghost" rows="2" data-dz="vars" placeholder="learning rate: 1e-4, 3e-4, 1e-3&#10;layer: 0–32 step 4" aria-label="What varies">${esc(dr.vars)}</textarea></div>
        <div class="f"><label>What you measure <span style="text-transform:none;letter-spacing:0">one per line · left empty to fill in</span></label><textarea class="ghost" rows="2" data-dz="measures" placeholder="accuracy&#10;k-occurrence skew" aria-label="What you measure">${esc(dr.measures)}</textarea></div>
        <div class="seg" role="group" aria-label="Runs"><button class="${dr.mode !== 'list' ? 'on' : ''}" data-act="dz-mode" data-v="grid" title="One run for each combination of the values">Every combination</button><button class="${dr.mode === 'list' ? 'on' : ''}" data-act="dz-mode" data-v="list" title="Start from a short list and add the runs you want">List the runs myself</button></div>
        <div class="tiny lc-muted" data-dz-count>${esc(dzCount(dr))}</div>
        <div class="chips"><button class="lc-btn sm" data-act="dz-make" data-ref="${esc(x.ref)}">${dz ? 'Update table' : 'Make table'}</button><button class="addx" data-act="dz-cancel">Cancel</button><span class="spacer"></span>${dz ? `<button class="addx" data-act="dz-clear" data-ref="${esc(x.ref)}" title="Remove the plan table (a saved result table stays)">Remove table</button>` : ''}</div>
      </div>`
    }
    if (!dz) return `<div class="chips"><button class="chip-add" data-act="dz-edit" data-ref="${esc(x.ref)}" title="What varies, over which values, and what you'll measure: one row per run">+ Plan table</button></div>`
    const nv = dz.vars.length
    const cell = (v, i, j, meas) => `<td class="${meas ? 'meas' : ''}"><input class="ghost mono" data-dcell="${i},${j}" data-ref="${esc(x.ref)}" value="${esc(v)}" size="${Math.max(4, String(v).length + 1)}"${meas ? ' placeholder="—"' : ''} aria-label="${esc(meas ? dz.measures[j - nv] : dz.vars[j].name)}, run ${i + 1}"></td>`
    const res = dz.resultRef ? rec(dz.resultRef) : null
    return `<div class="sec"><div class="h">Plan table <span class="spacer"></span><span class="mono">${runsDone(dz)}/${dz.rows.length} runs filled</span></div>
      ${x.controls ? `<div class="tiny lc-muted">Fixed: ${esc(x.controls)}</div>` : ''}
      <div class="tbl-wrap"><table class="tbl dz"><tr><th></th>${dz.vars.map((v) => `<th>${esc(v.name)}</th>`).join('')}${dz.measures.map((mm) => `<th class="meas">${esc(mm)}</th>`).join('')}<th></th></tr>
        ${dz.rows.map((r, i) => `<tr><td class="mono tiny lc-muted">${i + 1}</td>${r.map((v, j) => cell(v, i, j, j >= nv)).join('')}<td><button class="addx" data-act="dz-rm" data-ref="${esc(x.ref)}" data-i="${i}" title="Remove this run">×</button></td></tr>`).join('')}
      </table></div>
      <div class="chips"><button class="chip-add" data-act="dz-add" data-ref="${esc(x.ref)}">+ Run</button><button class="chip-add" data-act="dz-edit" data-ref="${esc(x.ref)}">Edit variables</button><span class="spacer"></span>
        <button class="lc-btn sm" data-act="dz-result" data-ref="${esc(x.ref)}" title="${res ? 'Copy the table as it is now into its result table' : 'Keep it with the results: a captioned table with LaTeX'}">${icon('table', 'sm')} ${res ? 'Update result table' : 'Save as result table'}</button></div>
      <div class="tiny lc-muted">Type or paste results into the shaded columns (cells from a spreadsheet fill right and down).</div>
    </div>`
  }
  function sideView(p) {
    const r = rec(ui.sel)
    if (!r) return ''
    const no = numbers(p)
    const head = (kind, extra = '') => `<div class="ph"><span class="mono no" style="font-size:12px">${esc(no.get(r.ref) ?? kind)}</span><h2>${kind}</h2>${extra}<span class="spacer"></span><button class="lc-btn sm" data-act="close" title="Close (Esc)">${icon('close', 'sm')}</button></div>`
    if (r.type === T.project) {
      const plans = m.plans()
      const planRef = m.planOf(r)
      const planId = planRef ? rec(planRef)?.id : ''
      return `<section class="lc-panel side">${head('Project')}<div class="body">
        ${grow(r, P_FIELDS)}
        <div class="f"><label>Serves a strategic plan</label><select data-act="plan" data-ref="${esc(r.ref)}"><option value="">None</option>${plans.map((pl) => `<option value="${esc(pl.ref)}"${pl.id === planId ? ' selected' : ''}>${esc(pl.id)} ${esc(pl.title)}</option>`).join('')}</select></div>
        ${planId ? `<button class="lc-btn sm" data-go="/strategy/${esc(planId)}">Open ${esc(planId)}</button>` : ''}
        <div class="sec"><button class="lc-btn sm danger" data-act="delete" data-ref="${esc(r.ref)}">Delete project</button></div>
      </div></section>`
    }
    if (r.type === T.question) {
      const gl = questionGlance(m, r)
      const support = m.supporting(r.ref)
      const sub = m.isSub(r)
      const subs = sub ? [] : m.subQuestions(r.ref)
      const xs = [...m.experiments(r.ref), ...subs.flatMap((sq) => m.experiments(sq.ref)), ...m.alsoExperiments(r.ref)]
      const candidates = [...new Set(xs)].flatMap((x) => m.evidence(x.ref))
      const parent = sub ? rec(m.parentRef(r)) : null
      return `<section class="lc-panel side">${head('Research question')}<div class="body">
        ${archNote(r, no)}
        ${forms(r, { what: 'Full question', ph: 'What we ask&#10;Under which conditions&#10;Why it matters' })}
        <div class="seg" role="group" aria-label="Status">${Object.entries(Q_STATUS).map(([k, v]) => `<button class="${r.status === k ? 'on' : ''}" data-act="set" data-k="status" data-v="${k}" data-ref="${esc(r.ref)}">${Q_GLYPH[k]} ${esc(v)}</button>`).join('')}</div>
        ${gl.needsEvidence ? '<div class="lc-warn">Marked answered, but no evidence backs it yet. Pick a figure or table below.</div>' : ''}
        ${gl.toConfirm ? '<div class="lc-info">Marked answered, and its experiments have outcomes. Which figure or table answers it? Pick it below.</div>' : ''}
        ${gl.openSubs ? '<div class="lc-warn">Marked answered, but a sub-question is still open.</div>' : ''}
        ${parent ? `<div class="tiny lc-muted">Sub-question of <a style="cursor:pointer" data-sel="${esc(parent.ref)}">${esc(no.get(parent.ref))} ${esc(parent.title)}</a></div>` : ''}
        ${grow(r, Q_FIELDS)}
        ${sub ? '' : `<div class="sec"><div class="h">Sub-questions <span class="spacer"></span><span class="mono">${gl.subs ? `${gl.subsAnswered}/${gl.subs} answered` : ''}</span></div>
          ${subs.map((sq) => `<div class="prow" data-sel="${esc(sq.ref)}" style="grid-template-columns:52px 1fr auto;padding:5px 0"><span class="mono no">${esc(no.get(sq.ref))}</span><span>${esc(labelOf(sq))}${sq.archived ? ' <span class="tiny lc-muted">· archived</span>' : ''}</span><span class="tiny lc-muted">${Q_GLYPH[sq.status] ?? ''} ${esc(Q_STATUS[sq.status] ?? '').toLowerCase()}</span></div>`).join('')}
          <input class="ghost" data-add="question" data-ref="${esc(r.ref)}" placeholder="+ Sub-question (Enter)" aria-label="New sub-question">
          ${subs.length ? '<div class="tiny lc-muted">You set this question\'s status yourself: its sub-questions don\'t change it.</div>' : ''}
        </div>`}
        <div class="sec"><div class="h">Evidence that answers it <span class="spacer"></span><span class="mono">${support.length}</span></div>
          ${candidates.length ? `<div class="evgrid">${candidates.map((e) => evThumb(e, m.supports(e, r.ref))).join('')}</div><div class="tiny lc-muted">Click a file to mark it as answering this question.</div>` : '<div class="lc-muted">Evidence comes from its experiments: add a figure or table to one, then mark it here.</div>'}
          ${candidates.map((e) => `<button hidden data-act="supports" data-ref="${esc(e.ref)}" data-q="${esc(r.ref)}"></button>`).join('')}
        </div>
        <div class="sec"><div class="chips">${archBtn(r)}<span class="spacer"></span><button class="lc-btn sm danger" data-act="delete" data-ref="${esc(r.ref)}">Delete question</button></div></div>
      </div></section>`
    }
    if (r.type !== T.experiment) return ''
    const x = r
    const q = rec(m.parentRef(x))
    const also = m.alsoFor(x).map(rec).filter(Boolean)
    const allQs = m.allQuestions(p.ref).filter((qq) => !m.shelved(qq) || qq.ref === m.parentRef(x))
    const evs = m.evidence(x.ref)
    const todos = m.todos(x)
    const d = isOpen(x) ? due(x.due) : null
    const showResult = ['running', 'analysing', 'done'].includes(x.status) || x.outcome || x.results || evs.length || ui.draft?.ref === x.ref || ui.reveal.has(`${x.id}:result`)
    const log = x.log ?? []
    const nums = { figure: 0, table: 0, data: 0, doc: 0 }
    return `<section class="lc-panel side drop" tabindex="-1" data-drop="${esc(x.ref)}" data-paste="${esc(x.ref)}">${head('Experiment', d ? `<span class="mono tiny ${d.cls}">${icon('alarm', 'sm')} ${esc(d.text)}</span>` : '')}<div class="body">
      ${archNote(x, no)}
      ${forms(x, { what: 'Full description', ph: 'What it tests&#10;How&#10;What would count as success' })}
      <div class="seg" role="group" aria-label="Status">${['planned', 'running', 'waiting', 'analysing', 'done'].map((k) => `<button class="${x.status === k ? 'on' : ''}" data-act="set" data-k="status" data-v="${k}" data-ref="${esc(x.ref)}">${X_GLYPH[k]} ${esc(X_STATUS[k])}</button>`).join('')}</div>
      ${grow(x, X_FIELDS)}
      ${designSec(x)}
      <div class="sec"><div class="h">Where the work lives</div>${grow(x, WHERE_FIELDS)}</div>
      ${showResult ? `<div class="sec res-sec"><div class="h">Results</div>
        <div class="seg" role="group" aria-label="Outcome">${[['supports', '✓ Supports'], ['refutes', '✗ Refutes'], ['inconclusive', '~ Inconclusive']].map(([k, v]) => `<button class="${x.outcome === k ? 'on' : ''}" data-act="set" data-k="outcome" data-v="${x.outcome === k ? '' : k}" data-ref="${esc(x.ref)}">${v}</button>`).join('')}</div>
        ${grow(x, [{ key: 'results', label: 'What happened', ph: 'Numbers, observations, surprises', area: true }])}
        ${evs.map((e) => resultItem(e, [q, ...also].filter(Boolean), e.kind in nums ? ++nums[e.kind] : 0)).join('')}
        ${ui.draft?.ref === x.ref ? tableEditor() : ''}
        <div class="chips">
          <label class="chip-add">+ Figure<input type="file" accept="image/*,application/pdf" multiple data-upload="${esc(x.ref)}" hidden></label>
          ${ui.draft?.ref === x.ref ? '' : `<button class="chip-add" data-act="new-table" data-ref="${esc(x.ref)}">+ Table</button>`}
          <label class="chip-add">+ Data file<input type="file" multiple data-upload="${esc(x.ref)}" hidden></label>
        </div>
        <div class="tiny lc-muted">Paste a screenshot or cells from Excel or Sheets into this panel, or drop files on it (10 MB each).</div>
      </div>` : ''}
      <div class="sec"><div class="h">Log</div>
        <input class="ghost" data-add="log" data-ref="${esc(x.ref)}" placeholder="What did you do? (Enter)" aria-label="Log entry">
        ${log.length ? `<ul class="log">${log.slice(0, ui.reveal.has(`${x.id}:alllog`) ? 300 : 3).map((e) => `<li>${ui.logDate === `${x.id}:${e.id}` ? `<input type="date" class="ghost mono tiny" data-logdate="${esc(e.id)}" data-ref="${esc(x.ref)}" value="${esc(localDay(e.at))}" max="${todayISO()}" aria-label="Date of this entry">` : `<button class="addx mono tiny lc-muted logday" data-act="logdate" data-ref="${esc(x.ref)}" data-id="${esc(e.id)}" title="${esc(localDay(e.at))}: click to change the date">${esc(localDay(e.at).slice(5).replace('-', '/'))}</button>`}<span style="flex:1">${esc(e.text)}</span><button class="addx" data-act="unlog" data-ref="${esc(x.ref)}" data-id="${esc(e.id)}" title="Remove">×</button></li>`).join('')}</ul>${log.length > 3 && !ui.reveal.has(`${x.id}:alllog`) ? `<button class="addx" data-reveal="alllog" data-ref="${esc(x.ref)}">Show all ${log.length}</button>` : ''}` : ''}
      </div>
      <div class="sec"><div class="h">Next steps <span class="spacer"></span><span style="text-transform:none;letter-spacing:0">on your todos</span></div>
        ${todos.map((t) => `<div class="tiny" style="${t.done ? 'text-decoration:line-through;color:var(--muted)' : ''}">${t.done ? '☑' : '☐'} ${esc(t.title)}</div>`).join('')}
        <input class="ghost" data-add="todo" data-ref="${esc(x.ref)}" placeholder="+ Next step (Enter)" aria-label="Next step">
      </div>
      <div class="sec"><div class="h">Answers <span class="spacer"></span><span style="text-transform:none;letter-spacing:0">one experiment, several questions</span></div>
        <div class="chips">
          ${q ? `<span class="lc-chip mono" title="Where it sits">${esc(no.get(q.ref))}</span>` : ''}
          ${also.map((aq) => `<span class="lc-chip mono" title="${esc(aq.title)}">${esc(no.get(aq.ref) ?? '')} <button class="addx" data-act="also" data-ref="${esc(x.ref)}" data-q="${esc(aq.ref)}" title="It doesn't answer this one">×</button></span>`).join('')}
          ${allQs.length > 1 + also.length ? `<select class="tiny" data-act="also-add" data-ref="${esc(x.ref)}" aria-label="Also answers"><option value="">+ Also answers…</option>${allQs.filter((qq) => qq.ref !== q?.ref && !also.some((aq) => aq.ref === qq.ref)).map((qq) => `<option value="${esc(qq.ref)}">${esc(no.get(qq.ref))} ${esc(clip(labelOf(qq), 40))}</option>`).join('')}</select>` : ''}
        </div>
      </div>
      <div class="sec"><div class="chips">
        ${!showResult ? `<button class="chip-add" data-reveal="result" data-ref="${esc(x.ref)}">+ Results: figures, tables</button>` : ''}
        <span class="spacer"></span>
        <select class="tiny" data-act="move" data-ref="${esc(x.ref)}" title="Move to another research question">${allQs.map((qq) => `<option value="${esc(qq.ref)}"${qq.ref === q?.ref ? ' selected' : ''}>→ ${esc(no.get(qq.ref))} ${esc(clip(labelOf(qq), 40))}</option>`).join('')}</select>
        <button class="lc-btn sm" data-act="set" data-k="status" data-v="${x.status === 'abandoned' ? 'planned' : 'abandoned'}" data-ref="${esc(x.ref)}">${x.status === 'abandoned' ? 'Reopen' : 'Abandon'}</button>
        ${archBtn(x)}
        <button class="lc-btn sm danger" data-act="delete" data-ref="${esc(x.ref)}" title="Delete this experiment">${icon('delete', 'sm')}</button>
      </div></div>
    </div></section>`
  }
  function evThumb(e, answers) {
    const pic = isImage(e) ? `<img src="${esc(thumb(e.fileId))}" alt="${esc(e.title)}" loading="lazy">` : `<span class="mono">${esc(extOf(e))}</span>`
    return `<button class="ev${answers ? ' on' : ''}" data-act="supports-click" data-ref="${esc(e.ref)}" title="${esc(e.title)}">${pic}${answers ? '<span class="ans" title="Answers the question">✓</span>' : ''}</button>`
  }
  const tableHtml = (rows, max = 40) => `<div class="tbl-wrap"><table class="tbl">${rows.slice(0, max).map((r, i) => `<tr>${r.map((c) => (i ? `<td${/^[-+]?[\d.,]+%?$/.test(c) ? ' class="num"' : ''}>${esc(c)}</td>` : `<th>${esc(c)}</th>`)).join('')}</tr>`).join('')}</table></div>${rows.length > max ? `<div class="tiny lc-muted">… ${rows.length - max} more rows</div>` : ''}`
  /**
   * One result: a figure or table shown as it will be in the paper (numbered, captioned), or a data file; with the
   * label it goes by (yours, kept as typed; also its LaTeX \\label) and where it came from. qs: the questions its
   * experiment answers (where it sits first), each offered as "Answers RQ1?".
   */
  function resultItem(e, qs, n) {
    const nos = numbers(project())
    const what = n ? `${{ figure: 'Figure', table: 'Table', data: 'Data', doc: 'Doc' }[e.kind]} ${n}` : 'File'
    let body = ''
    if (isImage(e)) body = `<a href="${esc(url(e.fileId))}" target="_blank" rel="noopener" title="Open the full-resolution file"><img class="fig" src="${esc(thumb(e.fileId))}" alt="${esc(e.title)}" loading="lazy"></a>`
    else if (e.rows) body = tableHtml(e.rows)
    else if (e.kind === 'table') body = csvRows.has(e.fileId) ? tableHtml(csvRows.get(e.fileId)) : `<div class="tiny lc-muted" data-csv="${esc(e.fileId)}">Loading table…</div>`
    else body = `<div class="file">${icon('description', 'sm')}<span class="mono tiny">${esc(e.name)} · ${esc(bytes(e.size))}</span></div>`
    const answered = qs.some((q) => m.supports(e, q.ref))
    const prov = [e.source ? `<span>from <code>${esc(e.source)}</code>${e.commit ? ` @ <code>${esc(e.commit)}</code>` : ''}</span>` : e.commit ? `<span>@ <code>${esc(e.commit)}</code></span>` : '', e.command ? `<span>by <code>${esc(e.command)}</code></span>` : ''].filter(Boolean).join('')
    return `<figure class="res${answered ? ' answers' : ''}">
      ${e.kind === 'table' ? cap() : ''}${body}${e.kind !== 'table' ? cap() : ''}
      ${prov ? `<div class="prov">${prov}</div>` : ''}
      ${e.caveat || ui.reveal.has(`${e.id}:caveat`) ? `<div class="cav">⚠<input class="ghost" data-field="caveat" data-ref="${esc(e.ref)}" value="${esc(e.caveat ?? '')}" placeholder="Caveat: sample-based, dirty commit…" aria-label="Caveat"></div>` : ''}
      <div class="acts">
        ${qs.map((q) => { const rq = nos.get(q.ref) ?? ''; const on = m.supports(e, q.ref); return `<button class="lc-btn sm${on ? ' primary' : ''}" data-act="supports" data-ref="${esc(e.ref)}" data-q="${esc(q.ref)}" title="Mark it as evidence that answers ${esc(rq)}">${on ? `✓ Answers ${esc(rq)}` : `Answers ${esc(rq)}?`}</button>` }).join('')}
        ${e.kind === 'figure' || e.kind === 'table' ? `<button class="lc-btn sm" data-act="latex" data-ref="${esc(e.ref)}">Copy LaTeX</button>` : ''}
        ${e.rows ? `<button class="lc-btn sm" data-act="edit-table" data-ref="${esc(e.ref)}">Edit</button>` : `<a class="lc-btn sm" href="${esc(url(e.fileId, true))}" download="${esc(e.name)}" title="Download">${icon('download', 'sm')}</a>`}
        ${e.caveat || ui.reveal.has(`${e.id}:caveat`) ? '' : `<button class="chip-add" data-reveal="caveat" data-ref="${esc(e.ref)}" title="What limits how far it can be trusted">+ Caveat</button>`}
        <span class="spacer"></span>
        <input class="ghost mono tiny" style="width:120px" data-field="label" data-ref="${esc(e.ref)}" value="${esc(e.label ?? '')}" placeholder="Label" title="Your label for it, kept as typed (e.g. Table 35.1); also its LaTeX \\label" aria-label="Label">
        <button class="lc-btn sm danger" data-act="delete" data-ref="${esc(e.ref)}" title="Delete">${icon('delete', 'sm')}</button>
      </div>
    </figure>`
    function cap() { return `<figcaption><b class="mono">${what}.</b><input class="ghost" data-field="title" data-ref="${esc(e.ref)}" value="${esc(e.title)}" placeholder="Caption" aria-label="${what} caption"></figcaption>` }
  }
  function tableEditor() {
    const dr = ui.draft
    return `<div class="tbl-ed">
      <div class="tiny upper lc-muted">${dr.editRef ? 'Edit table' : 'New table'}</div>
      <input class="ghost" data-draft="title" value="${esc(dr.title)}" placeholder="Caption, e.g. Probe accuracy by layer">
      <textarea class="ghost mono" data-draft="text" rows="6" placeholder="Paste cells from Excel, Sheets or a CSV, or type: one row per line, cells split by commas or tabs. The first row is the header.">${esc(dr.text)}</textarea>
      <div data-draft-preview>${draftPreview()}</div>
      <div class="acts"><button class="lc-btn sm primary" data-act="save-table">Save table</button><button class="lc-btn sm" data-act="cancel-table">Cancel</button></div>
    </div>`
  }
  function draftPreview() {
    const rows = cleanRows(parseCsv(ui.draft?.text ?? '', { max: 200 }))
    return rows.length ? `${tableHtml(rows, 8)}<div class="tiny lc-muted mono">${rows.length - 1} rows × ${rows[0].length} columns</div>` : ''
  }
  function projectView(p) {
    const i = projects().findIndex((x) => x.id === p.id)
    const d = p.due ? due(p.due) : null
    const planRef = m.planOf(p)
    const plan = planRef ? rec(planRef) : null
    const open = m.projectExperiments(p.ref).filter(({ x }) => isOpen(x) && !m.shelved(x))
    const side = ui.sel ? sideView(p) : ''
    return `<div class="lab">
      ${tabs(p)}
      <header class="hd">
        <div class="row1">
          <h1 class="mono">Research Project · <span class="lc-muted">No.</span> RP-${pad(i + 1)}</h1>
          <input class="ghost title-in" data-field="title" data-ref="${esc(p.ref)}" value="${esc(p.title)}" aria-label="Project title">
          <select data-field="stage" data-ref="${esc(p.ref)}" title="Stage">${Object.entries(STAGES).map(([k, v]) => `<option value="${k}"${p.stage === k ? ' selected' : ''}>● ${esc(v)}</option>`).join('')}</select>
          <span class="meta">${p.venue ? `<span>${icon('campaign', 'sm')} ${esc(p.venue)}</span>` : ''}${d ? `<span class="mono ${d.cls}">${icon('flag', 'sm')} ${esc(d.md)} · ${esc(d.text)}</span>` : ''}${plan ? `<a class="lc-muted" style="cursor:pointer" data-go="/strategy/${esc(plan.id)}">serves ${esc(plan.id)}</a>` : ''}</span>
          <span class="spacer"></span>
          <button class="lc-btn sm" data-sel="${esc(p.ref)}" title="Venue, target date, strategic plan">${icon('tune', 'sm')} Details</button>
        </div>
        <div class="aim"><b class="mono">AIM:</b><input class="ghost" data-field="aim" data-ref="${esc(p.ref)}" value="${esc(p.aim ?? '')}" placeholder="What this project sets out to show, in one line"></div>
      </header>
      <div class="work${side ? ' with-side' : ''}">
        <section class="lc-panel">
          <div class="ph">${icon(view === 'map' ? 'account_tree' : 'table_rows', 'lc-ok')}<h2>Research ${view === 'map' ? 'map' : 'table'}</h2>
            <div class="seg" role="group" aria-label="View"><button class="${view === 'map' ? 'on' : ''}" aria-pressed="${view === 'map'}" data-act="view" data-v="map" title="Questions as columns, experiments under them">Map</button><button class="${view !== 'map' ? 'on' : ''}" aria-pressed="${view !== 'map'}" data-act="view" data-v="${view === 'split' ? 'split' : 'cascade'}" title="Everything as rows you can edit in place">Table</button></div>
            ${view !== 'map' ? `<div class="seg" role="group" aria-label="Table layout"><button class="${view === 'cascade' ? 'on' : ''}" aria-pressed="${view === 'cascade'}" data-act="view" data-v="cascade" title="One table, sub-questions and experiments indented under their question">Cascade</button><button class="${view === 'split' ? 'on' : ''}" aria-pressed="${view === 'split'}" data-act="view" data-v="split" title="A table of questions and a table of experiments">Decomposed</button></div>` : ''}
            <span class="spacer"></span>
            ${view === 'map' ? `<button class="lc-btn sm${ui.showEv ? ' btn-on' : ''}" data-act="toggle-ev" title="Show evidence thumbnails on experiments">${icon('image', 'sm')} Evidence</button>` : ''}
            <button class="lc-btn sm" data-act="add-q">+ RQ</button>
          </div>
          ${view === 'map' || !m.live(m.questions(p.ref)).length ? `<div class="canvas board">${mapView(p)}</div>` : `<div class="board tview">${tableView(p)}</div>`}
          ${archivedList(p)}
        </section>
        ${side}
      </div>
      <button class="lc-btn sm more-btn" data-act="more">${icon(ui.more ? 'expand_less' : 'expand_more', 'sm')} More: open experiments, log</button>
      ${ui.more ? moreView(p, open) : ''}
    </div>`
  }
  /** Archived questions and experiments, folded under the map: open one to read it or restore it. */
  function archivedList(p) {
    const arch = m.archived(p.ref)
    if (!arch.length) return ''
    const no = numbers(p)
    return `<div class="archbar"><button class="addx tiny" data-act="show-arch" aria-expanded="${!!ui.showArch}">${icon(ui.showArch ? 'expand_less' : 'expand_more', 'sm')} Archived · ${arch.length}</button>
      ${ui.showArch ? `<div class="archlist">${arch.map((r) => `<div class="prow${ui.sel === r.ref ? ' sel' : ''}" data-sel="${esc(r.ref)}" style="grid-template-columns:64px 1fr auto"><span class="mono no">${esc(no.get(r.ref) ?? '')}</span><span>${esc(labelOf(r))} <span class="tiny lc-muted">${r.type === T.question ? 'question' : 'experiment'}${r.type === T.experiment || m.isSub(r) ? ` · under ${esc(no.get(m.parentRef(r)) ?? '')}` : ''}</span></span><button class="lc-btn sm" data-act="archive" data-ref="${esc(r.ref)}">Restore</button></div>`).join('')}</div>` : ''}
    </div>`
  }
  function moreView(p, open) {
    const no = numbers(p)
    const logs = m.projectExperiments(p.ref).flatMap(({ x }) => (x.log ?? []).map((e) => ({ e, x }))).sort((a, b) => b.e.at.localeCompare(a.e.at)).slice(0, 30)
    return `<div class="work with-side" style="grid-template-columns:1fr 1fr">
      <section class="lc-panel"><div class="ph"><h2>Open experiments</h2><span class="spacer"></span><span class="mono tiny lc-muted">${open.length}</span></div>
        ${open.map(({ x }) => { const d = due(x.due); return `<div class="prow" data-sel="${esc(x.ref)}" style="grid-template-columns:60px 1fr auto"><span class="mono no">${no.get(x.ref)}</span><span>${esc(labelOf(x))} ${xStatus(x)}</span><span class="mono tiny ${d?.cls ?? ''}">${d ? esc(d.text) : ''}</span></div>` }).join('') || '<div class="lc-muted" style="padding:10px 12px">None open.</div>'}
      </section>
      <section class="lc-panel"><div class="ph"><h2>Log</h2></div>
        ${logs.map(({ e, x }) => `<div class="prow" data-sel="${esc(x.ref)}" style="grid-template-columns:50px 60px 1fr"><span class="mono tiny lc-muted">${esc(e.at.slice(5, 10).replace('-', '/'))}</span><span class="mono no">${no.get(x.ref)}</span><span>${esc(e.text)}</span></div>`).join('') || '<div class="lc-muted" style="padding:10px 12px">Nothing logged yet.</div>'}
      </section>
    </div>`
  }

  function overview() {
    const ps = projects()
    if (!ps.length) {
      return `<div class="lab"><div class="start lc-panel" style="margin-top:40px">
        ${icon('science')}<div style="font-size:18px;font-weight:600">Start a research project</div>
        <div class="lc-muted">Give it a name. You'll add research questions, then the experiments that answer them, as you go.</div>
        <input data-add="project" placeholder="e.g. Hubness in KG probing (Enter)" aria-label="Project name">
      </div></div>`
    }
    const open = m.openExperiments()
    const next = open.find((o) => o.x.due)
    const d = next ? due(next.x.due) : null
    return `<div class="lab">
      ${tabs(null)}
      ${next ? `<section class="lc-panel hero ${d.cls === 'lc-danger' ? 'danger' : d.cls === 'lc-warn' ? 'warn' : ''}" data-go="${esc(href({ p: next.p.id, s: next.x.id }))}">
        <div><div class="tiny upper lc-muted">Next experiment due · ${xStatus(next.x)}</div><div class="ttl">${esc(labelOf(next.x))}</div><div class="lc-muted tiny">${esc(labelOf(next.q))} · ${esc(next.p.title)}</div></div>
        <div style="text-align:right"><div class="big ${d.cls}">${esc(d.text)}</div><div class="tiny lc-muted mono">${esc(d.md)}</div></div>
      </section>` : ''}
      ${ps.map((p, i) => {
        const qs = m.live(m.questions(p.ref))
        const g = progress(p)
        return `<section class="lc-panel">
          <div class="ph" data-go="${esc(href({ p: p.id }))}" style="cursor:pointer"><span class="mono no">RP-${pad(i + 1)}</span><h2 style="text-transform:none;letter-spacing:0;font-size:15px">${esc(p.title)}</h2><span class="tiny lc-muted">${esc(STAGES[p.stage] ?? '')}</span><span class="spacer"></span><span class="mono tiny">${g.answered}/${g.total} answered</span><button class="lc-btn sm">Open ${icon('chevron_right', 'sm')}</button></div>
          ${qs.map((q, j) => {
            const gl = questionGlance(m, q)
            return `<div class="prow" data-go="${esc(href({ p: p.id, s: q.id }))}"><span class="mono no rq">RQ${m.questions(p.ref).indexOf(q) + 1}</span><span>${esc(labelOf(q))} <span class="tiny ${gl.needsEvidence ? 'lc-warn' : gl.toConfirm ? 'lc-info' : 'lc-muted'}">${gl.needsEvidence ? '! needs evidence' : gl.toConfirm ? '? which result answers it' : `${Q_GLYPH[q.status]} ${esc(Q_STATUS[q.status]).toLowerCase()}`}</span></span>
              <span class="xs">${m.live([...m.experiments(q.ref), ...m.live(m.subQuestions(q.ref)).flatMap((sq) => m.experiments(sq.ref))]).map((x) => { const dd = isOpen(x) ? due(x.due) : null; return `<span class="xchip st-${esc(x.status)}" title="${esc(x.title)}">${X_GLYPH[x.status]}${dd ? ` <span class="${dd.cls}">${esc(dd.text)}</span>` : ''}</span>` }).join('')}</span></div>`
          }).join('') || '<div class="lc-muted" style="padding:10px 12px">No research questions yet.</div>'}
        </section>`
      }).join('')}
    </div>`
  }

  /* ── drawing ── */
  let dirty = false
  const busy = () => { const a = root.activeElement; return a && el.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && a.type !== 'file' }
  function render() {
    dirty = false
    const p = project()
    if (ui.sel && !rec(ui.sel)) { ui.sel = null; ui.draft = null }
    try { el.innerHTML = p ? projectView(p) : overview() } catch (e) { el.innerHTML = `<p class="lc-danger">${esc(e.message)}</p>` }
    for (const box of el.querySelectorAll('[data-csv]')) loadCsv(box.dataset.csv)
    const fitAll = () => { for (const t of el.querySelectorAll('.side .f textarea')) fit(t) }
    fitAll(); globalThis.requestAnimationFrame?.(fitAll) // again once styles and layout have settled
  }
  /** Grow a text box to show all its text: no hidden overflow (also where field-sizing isn't supported). */
  function fit(t) { if (!t.isConnected || !t.offsetParent) return; t.style.height = 'auto'; t.style.height = `${t.scrollHeight + 2}px` }
  const soon = () => { if (busy()) { dirty = true; return } render() }
  const fail = (e) => lc.ui.toast(e?.message ?? String(e))
  const focusSoon = (sel) => setTimeout(() => el.querySelector(sel)?.focus(), 0)

  async function upload(xRef, files) {
    const x = rec(xRef)
    for (const f of [...files]) { try { await m.addEvidence(x, f); lc.ui.toast(`Saved ${f.name}`) } catch (e) { fail(e) } }
    render()
  }
  async function loadCsv(fileId) {
    if (csvRows.has(fileId)) return
    csvRows.set(fileId, [])
    try { csvRows.set(fileId, cleanRows(parseCsv(await (await lc.files.blob(fileId)).text(), { max: 200 }))) } catch { csvRows.delete(fileId); return }
    if (!busy()) render(); else dirty = true
  }
  async function latex(ev) {
    const rows = ev.rows ?? (ev.kind === 'table' ? parseCsv(await (await lc.files.blob(ev.fileId)).text(), { max: 200 }) : null)
    const text = rows ? tableTex(rows, { caption: ev.title, label: ev.label || ev.title }) : figureTex({ name: ev.name, caption: ev.title, label: ev.label || ev.title })
    await navigator.clipboard.writeText(text)
    lc.ui.toast(rows ? 'LaTeX table copied' : `LaTeX figure copied (file: figures/${ev.name})`)
  }
  function saveTable() {
    const dr = ui.draft
    const rows = cleanRows(parseCsv(dr.text, { max: 200 }))
    if (!rows.length) { lc.ui.toast('Paste or type the table first'); return }
    if (dr.editRef) m.updateTable(rec(dr.editRef), { title: dr.title, rows })
    else m.addTable(rec(dr.ref), { title: dr.title, rows })
    ui.draft = null
    render()
  }
  /** Paste into the experiment panel: an image becomes a figure, cells from a spreadsheet a new table. */
  async function onPaste(e) {
    const t = e.target
    if (t.dataset?.dcell) {
      const text = e.clipboardData?.getData('text/plain') ?? ''
      if (!/[\t\n]/.test(text.trim())) return // one value: the box takes it
      e.preventDefault()
      const grid = text.replace(/\r/g, '').replace(/\n$/, '').split('\n').map((l) => l.split('\t'))
      const [i, j] = t.dataset.dcell.split(',').map(Number)
      m.pasteDesign(rec(t.dataset.ref), i, j, grid); render()
      return
    }
    const zone = e.target.closest?.('[data-paste]')
    if (!zone) return
    if (/^(INPUT|TEXTAREA)$/.test(t.tagName) && !(t.dataset.draft === 'text')) {
      if (![...(e.clipboardData?.files ?? [])].some((f) => f.type.startsWith('image/'))) return
    }
    const xRef = zone.dataset.paste
    const imgs = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith('image/'))
    if (imgs.length) {
      e.preventDefault()
      const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '')
      await upload(xRef, imgs.map((f, i) => new File([f], `figure-${stamp}${i ? `-${i}` : ''}.${(f.type.split('/')[1] || 'png').replace('jpeg', 'jpg')}`, { type: f.type })))
      return
    }
    const text = e.clipboardData?.getData('text/plain') ?? ''
    if (t.dataset?.draft === 'text' || !/[\t,].*\n/s.test(text)) return
    e.preventDefault()
    ui.draft = { ref: xRef, editRef: null, title: '', text }
    render()
    focusSoon('[data-draft="title"]')
  }
  const onInput = (e) => {
    const z = e.target.dataset?.dz
    if (z && ui.dz) { ui.dz[z] = e.target.value; const c = el.querySelector('[data-dz-count]'); if (c) c.textContent = dzCount(ui.dz); return }
    const k = e.target.dataset?.draft
    if (!k || !ui.draft) return
    ui.draft[k] = e.target.value
    if (k === 'text') { const box = el.querySelector('[data-draft-preview]'); if (box) box.innerHTML = draftPreview() }
  }
  const onClick = async (e) => {
    const t = e.target.closest('[data-go],[data-act],[data-sel],[data-reveal]')
    if (!t || !el.contains(t)) return
    if (t.dataset.go) { e.preventDefault(); lc.ui.navigate(t.dataset.go); return }
    if (t.dataset.sel) { ui.sel = ui.sel === t.dataset.sel && (t.classList.contains('node') || t.classList.contains('rowno')) ? null : t.dataset.sel; ui.draft = null; ui.menu = null; render(); focusCard(ui.sel); return }
    if (t.dataset.reveal) { const r = rec(t.dataset.ref); ui.reveal.add(`${r.id}:${t.dataset.reveal}`); render(); focusSoon(`[data-field="${t.dataset.reveal}"][data-ref="${CSS.escape(r.ref)}"]`); return }
    const act = t.dataset.act
    const r = rec(t.dataset.ref)
    try {
      if (act === 'new-project') { ui.newProject = true; render(); focusSoon('[data-add="project"]') }
      else if (act === 'add-q') { ui.addingQ = true; render(); focusSoon(`.board [data-add="question"][data-ref="${CSS.escape(project()?.ref ?? '')}"]`) }
      else if (act === 'view') {
        const v = t.dataset.v
        if (v === view) return
        const s = rec(ui.sel)
        lc.ui.navigate(href({ p: project()?.id, s: s && s.type !== T.project ? s.id : '', ...(v === 'map' ? {} : { v: 'table', t: v === 'split' ? 'split' : '' }) }))
      }
      else if (act === 'menu') { ui.menu = ui.menu === t.dataset.ref ? null : t.dataset.ref; render(); focusSoon('.qmenu button') }
      else if (act === 'add-sub') startAdd('sub', t.dataset.ref)
      else if (act === 'also' && r) { m.toggleAlso(r, t.dataset.q); render() }
      else if (act === 'add-x') startAdd('x', t.dataset.ref)
      else if (act === 'toggle-ev') { ui.showEv = !ui.showEv; render() }
      else if (act === 'more') { ui.more = !ui.more; render() }
      else if (act === 'dz-edit' && r) {
        const dz = r.design?.vars ? r.design : null
        ui.dz = dz ? { ref: r.ref, vars: dz.vars.map((v) => `${v.name}: ${v.values.join(', ')}`).join('\n'), measures: dz.measures.join('\n'), mode: dz.mode }
          : { ref: r.ref, vars: '', measures: '', mode: 'grid' }
        render(); focusSoon('[data-dz="vars"]')
      }
      else if (act === 'dz-mode' && ui.dz) { ui.dz.mode = t.dataset.v; render() }
      else if (act === 'dz-cancel') { ui.dz = null; render() }
      else if (act === 'dz-make' && r && ui.dz) {
        const vars = parseVars(ui.dz.vars)
        if (!vars.length) { lc.ui.toast('Add what varies first: one per line, name: values'); return }
        m.setDesign(r, { vars, measures: parseMeasures(ui.dz.measures), mode: ui.dz.mode }); ui.dz = null; render()
      }
      else if (act === 'dz-clear' && r) { m.clearDesign(r); ui.dz = null; render() }
      else if (act === 'dz-add' && r) { m.addRun(r); render(); focusSoon('table.dz tr:last-child input') }
      else if (act === 'dz-rm' && r) { m.removeRun(r, Number(t.dataset.i)); render() }
      else if (act === 'dz-result' && r) { m.designToResult(r); ui.reveal.add(`${r.id}:result`); lc.ui.toast('Saved with the results'); render() }
      else if (act === 'show-arch') { ui.showArch = !ui.showArch; render() }
      else if (act === 'archive' && r) { const on = !r.archived; m.setArchived(r, on); if (on) ui.showArch = true; render() }
      else if (act === 'close') { ui.sel = null; render() }
      else if (act === 'new-table') { ui.draft = { ref: t.dataset.ref, editRef: null, title: '', text: '' }; render(); focusSoon('[data-draft="text"]') }
      else if (act === 'edit-table' && r) { ui.draft = { ref: m.parentRef(r), editRef: r.ref, title: r.title, text: toTsv(r.rows ?? []) }; render(); focusSoon('[data-draft="text"]') }
      else if (act === 'save-table') saveTable()
      else if (act === 'cancel-table') { ui.draft = null; render() }
      else if (act === 'set' && r) { m.update(r, { [t.dataset.k]: t.dataset.v }); render() }
      else if (act === 'supports' && r) { m.toggleSupports(r, t.dataset.q); render() }
      else if (act === 'supports-click' && r) { const q = rec(ui.sel); if (q?.type === T.question) { m.toggleSupports(r, q.ref); render() } }
      else if (act === 'unlog' && r) { m.removeLog(r, t.dataset.id); render() }
      else if (act === 'logdate' && r) { ui.logDate = `${r.id}:${t.dataset.id}`; render(); focusSoon('[data-logdate]') }
      else if (act === 'latex' && r) await latex(r)
      else if (act === 'delete' && r) {
        const what = { [T.project]: 'this project with its questions, experiments and evidence files', [T.question]: 'this question with its experiments and evidence files', [T.experiment]: 'this experiment and its evidence files', [T.evidence]: 'this file' }[r.type]
        // records of other extensions (a paper's claims) that link to it: say so; their links stay, marked broken
        const cited = lc.data.links(r.ref).filter((l) => l.o === r.ref && !/^(lab|core|common)\./.test(l.s)).length
        if (!confirm(`Delete ${what}? Todos stay on your planner.${cited ? `\n\n${cited} record${cited === 1 ? '' : 's'} in another extension link${cited === 1 ? 's' : ''} to it (e.g. a paper's claim): they'll show the link as broken.` : ''}`)) return
        await m.remove(r)
        if (r.type === T.project) { lc.ui.navigate(href({ all: '1' })); return }
        if (r.type !== T.evidence) ui.sel = null
        render()
      }
    } catch (err) { fail(err) }
  }
  /** Open the name box for a new experiment ('x') or sub-question ('sub') under a question, where it will appear. */
  function startAdd(kind, ref) {
    const q = rec(ref)
    if (!q) return
    if (kind === 'sub' && m.isSub(q)) kind = 'x' // one level deep: under a sub-question, + means an experiment
    ui.menu = null; ui.addingX = kind === 'x' ? ref : null; ui.addingSub = kind === 'sub' ? ref : null
    render()
    focusSoon(`.board [data-add="${kind === 'x' ? 'experiment' : 'question'}"][data-ref="${CSS.escape(ref)}"]`)
  }
  /** Back to the card the person was on (after Esc or adding), so the keys keep working. */
  const focusCard = (ref) => { if (ref) focusSoon(`.board :is(.node, .rowno)[data-sel="${CSS.escape(ref)}"]`) }
  const onKey = (e) => {
    const t = e.target
    if (e.key === 'Escape' && ui.draft) { ui.draft = null; render(); return }
    if (e.key === 'Escape') {
      const back = ui.addingX ?? ui.addingSub ?? ui.menu
      if (ui.logDate) { e.preventDefault(); ui.logDate = null; render(); return }
      if (ui.addingX || ui.addingQ || ui.addingSub || ui.newProject || ui.menu) { e.preventDefault(); ui.addingX = null; ui.addingQ = false; ui.addingSub = null; ui.newProject = false; ui.menu = null; render(); focusCard(back); return }
      if (ui.sel) { ui.sel = null; render(); return }
    }
    // on a card of the map: E adds an experiment, S a sub-question; arrows move between cards
    const card = (t.classList?.contains('node') || t.classList?.contains('rowno')) && t.closest?.('.board') ? t : null
    if (card && !e.metaKey && !e.ctrlKey && !e.altKey) {
      const r = rec(card.dataset.sel)
      const k = e.key.toLowerCase()
      if (r?.type === T.question && (k === 'e' || k === 's')) { e.preventDefault(); ui.sel = r.ref; startAdd(k === 'e' ? 'x' : 'sub', r.ref); return }
      if (['arrowdown', 'arrowup', 'arrowleft', 'arrowright'].includes(k)) {
        const cards = [...el.querySelectorAll('.board :is(.node, .rowno)[data-sel]:not(.proj)')]
        const i = cards.indexOf(card)
        let next = null
        if (k === 'arrowdown' || k === 'arrowup') next = cards[i + (k === 'arrowdown' ? 1 : -1)]
        else {
          // left / right: the neighbouring column's question
          const cols = [...el.querySelectorAll('.canvas .cols > .col')]
          const c = cols.indexOf(card.closest('.col'))
          next = cols[c + (k === 'arrowright' ? 1 : -1)]?.querySelector('.node[data-sel]')
        }
        if (next) { e.preventDefault(); ui.sel = next.dataset.sel; ui.menu = null; render(); focusCard(ui.sel) }
        return
      }
    }
    if (e.key !== 'Enter' || e.isComposing) return
    if (t.classList?.contains('one') && !e.shiftKey) { e.preventDefault(); t.blur(); return }
    if (!t.dataset?.add) { if (t.dataset?.sel && t.classList.contains('node')) { ui.sel = t.dataset.sel; render() } return }
    if (t.tagName === 'TEXTAREA' && e.shiftKey) return
    e.preventDefault()
    const v = t.value.trim()
    if (!v) return
    try {
      const kind = t.dataset.add
      if (kind === 'project') { const p = m.addProject(v); ui.newProject = false; lc.ui.navigate(href({ p: p.id })); return }
      if (kind === 'question') {
        const q = m.addQuestion(t.dataset.ref, v)
        const fromPanel = !!t.closest('.side')
        ui.addingQ = false; ui.addingSub = null
        if (fromPanel) { render(); focusSoon('.side [data-add="question"]'); return } // keep adding sub-questions
        ui.sel = q.ref
        render(); focusCard(q.ref); return
      }
      if (kind === 'experiment') { const x = m.addExperiment(t.dataset.ref, v); ui.addingX = null; ui.sel = x.ref; render(); focusCard(x.ref); return }
      if (kind === 'log') m.addLog(rec(t.dataset.ref), v)
      if (kind === 'todo') { m.addTodo(rec(t.dataset.ref), v); lc.ui.toast('Added to your todos') }
      render()
      if (kind === 'log' || kind === 'todo') focusSoon(`[data-add="${kind}"]`)
    } catch (err) { fail(err) }
  }
  const onChange = (e) => {
    const t = e.target
    try {
      if (t.dataset?.upload) { upload(t.dataset.upload, t.files); return }
      if (t.dataset?.act === 'tfilter') { ui.tfilter = t.value; render(); return }
      if (t.dataset?.logdate) { const x = rec(t.dataset.ref); if (x && t.value) m.editLog(x, t.dataset.logdate, { date: t.value }); ui.logDate = null; dirty = true; return }
      const r = rec(t.dataset?.ref)
      if (!r) return
      if (t.dataset.dcell) { const [i, j] = t.dataset.dcell.split(',').map(Number); m.setDesignCell(r, i, j, t.value); dirty = true }
      else if (t.dataset.field) { m.update(r, { [t.dataset.field]: t.value }); dirty = true }
      else if (t.dataset.act === 'plan') { m.setPlan(r, t.value || null); dirty = true }
      else if (t.dataset.act === 'move') { m.reparent(r, t.value); dirty = true }
      else if (t.dataset.act === 'also-add' && t.value) { m.toggleAlso(r, t.value); render() }
    } catch (err) { fail(err); render() }
  }
  const onFocusOut = () => setTimeout(() => { if (dirty && !busy()) render() }, 0)
  const onDrag = (e) => {
    const z = e.target.closest?.('[data-drop]')
    if (!z) return
    e.preventDefault()
    z.classList.toggle('over', e.type === 'dragover')
    if (e.type === 'drop' && e.dataTransfer?.files?.length) upload(z.dataset.drop, e.dataTransfer.files)
  }

  el.addEventListener('click', onClick)
  el.addEventListener('keydown', onKey)
  el.addEventListener('change', onChange)
  el.addEventListener('input', onInput)
  el.addEventListener('input', (e) => { if (e.target.tagName === 'TEXTAREA' && e.target.closest('.side .f')) fit(e.target) })
  el.addEventListener('toggle', (e) => { if (e.target.tagName === 'DETAILS') for (const t of e.target.querySelectorAll('textarea')) fit(t) }, true)
  el.addEventListener('paste', onPaste)
  el.addEventListener('focusout', onFocusOut)
  for (const ev of ['dragover', 'dragleave', 'drop']) el.addEventListener(ev, onDrag)
  const off = lc.on('record.changed', soon)
  render()
  return () => { off?.() }
}

/** Today: what's running in the lab, and the next experiment due. Nothing when nothing is open. */
export function mountTodayCard(el, lc) {
  const m = makeModel(lc)
  const draw = () => {
    const open = m.openExperiments()
    if (!open.length) { el.innerHTML = ''; return }
    const running = open.filter((o) => isActive(o.x)).length
    const next = open.find((o) => o.x.due)
    const d = next ? due(next.x.due) : null
    el.innerHTML = `<div class="lc-card" style="cursor:pointer" data-go="${esc(next ? href({ p: next.p.id, s: next.x.id }) : PAGE)}">
      <div class="lc-label">Research lab · ${running} running</div>
      ${next ? `<div class="lc-row"><span class="lc-grow">${esc(labelOf(next.x))}</span><span class="lc-mono ${d.cls}">${esc(d.text)}</span></div><div class="lc-muted lc-small">${esc(labelOf(next.q))}</div>` : `<div class="lc-muted lc-small">${open.length} open experiments, none with a due date</div>`}
    </div>`
  }
  const click = (e) => { const t = e.target.closest('[data-go]'); if (t) lc.ui.navigate(t.dataset.go) }
  el.addEventListener('click', click)
  const off = lc.on('record.changed', draw)
  draw()
  return () => off?.()
}
