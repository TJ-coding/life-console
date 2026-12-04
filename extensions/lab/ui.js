// The research lab's page (/m/lab) and its Today card, in the Strategic plan's visual language (S-30): project tabs,
// a one-line header with an AIM line, and a map you grow (project → research questions → experiments) with the
// detail of whatever you select beside it. Nothing is asked up front: a new question or experiment is just a name,
// and its panel offers "+ Hypothesis", "+ Due date"… for when you get to them. Plain DOM, events delegated.
//
// Questions, in order (docs/DESIGN.md):
//   Project: which questions are open, and what is each one's experiment doing? what's due next?
//   Selected experiment: what's the plan so far, what happened, what backs it?
//   Overview: what's due next, and where does each project stand?
import { parseVars, parseMeasures, gridSize, runsDone, designOf, TABLE_MAX } from './model.js'
import { M_KIND, metaPairs } from './model.js'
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
/** The label, and its points when asked for (withPts); the points are left out when they would only repeat the label. */
function named(r, withPts = true) {
  if (!withPts) return `<span class="lbl">${esc(labelOf(r))}</span>`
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
/* the map: the cascading research diagram, as Strategy's cascading goal diagram */
.lab .cmap { position: relative; min-height: 120px; }
.lab .cmap .lvl { position: absolute; left: 0; white-space: nowrap; line-height: 14px; text-decoration: underline dotted; text-underline-offset: 3px; }
.lab .cmap .wires { position: absolute; left: 0; top: 0; overflow: visible; pointer-events: none; shape-rendering: crispEdges; }
.lab .cmap .wires path { fill: none; stroke: color-mix(in srgb, var(--muted) 55%, var(--border)); stroke-width: 1; }
.lab .cmap .wires path.on { stroke: var(--info); stroke-width: 2; }
.lab .cmap .wires path.also { stroke-dasharray: 5 4; stroke: color-mix(in srgb, var(--info) 60%, var(--border)); }
.lab .prow .shared { font-size: 11px; }
.lab .cnode { position: absolute; top: 0; box-sizing: border-box; background: var(--surface); border: 1px solid var(--border); border-radius: 2px; padding: 8px 10px; display: flex; flex-direction: column; gap: 5px; cursor: pointer; min-width: 0; text-align: left; font: inherit; color: var(--text); }
.lab .cnode:hover { border-color: var(--muted); }
.lab .cnode.sel { border-color: var(--info); box-shadow: 0 0 0 2px var(--info); background: color-mix(in srgb, var(--info) 14%, var(--surface)); }
.lab .cnode:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
.lab .cnode .r { display: flex; align-items: center; gap: 8px; min-width: 0; }
.lab .cnode .r.top { align-items: flex-start; }
.lab .cnode .meta { gap: 8px; flex-wrap: wrap; }
.lab .cnode .meta .lc-icon { font-size: 13px; vertical-align: -2px; }
.lab .cnode.aim { border-color: var(--accent); cursor: pointer; }
.lab .cnode.aim .aim-t { font-weight: 600; font-size: 14px; line-height: 1.35; }
.lab .cnode.aim .aim-full { font-size: 12.5px; line-height: 1.4; color: var(--muted); }
.lab .chip-aim { color: var(--accent); border-color: color-mix(in srgb, var(--accent) 45%, var(--border)); }
.lab .cnode.q { border-left: 3px solid var(--border); }
.lab .cnode.q .no { color: var(--accent); font-size: 12px; }
.lab .cnode.q.st-testing { border-left-color: var(--info); } .lab .cnode.q.st-answered { border-left-color: var(--accent); } .lab .cnode.q.warn { border-left-color: var(--warn); } .lab .cnode.q.st-dropped { opacity: .6; }
.lab .cnode.q .nmw .lbl { font-size: 14px; }
.lab .cnode.subq .nmw .lbl { font-size: 13px; }
.lab .cnode.x .nmw .lbl { font-size: 13px; }
.lab .cnode.x.st-running, .lab .cnode.x.st-analysing { border-color: color-mix(in srgb, var(--info) 45%, var(--border)); }
.lab .cnode.x.st-waiting { border-color: color-mix(in srgb, var(--warn) 45%, var(--border)); }
.lab .cnode.x.st-done { border-color: color-mix(in srgb, var(--accent) 45%, var(--border)); }
.lab .cnode.x.st-abandoned, .lab .cnode.x.st-idea { opacity: .7; }
.lab .cnode.emptyx { border-style: dashed; color: var(--muted); align-items: center; justify-content: center; min-height: 40px; }
.lab .cnode.emptyx:hover { color: var(--accent); border-color: var(--accent); }
.lab .cnode.newx, .lab .cnode.newsub { border-color: var(--accent); border-style: dashed; cursor: default; }
.lab .tog { flex: none; width: 18px; height: 18px; padding: 0; border: 1px solid transparent; border-radius: 2px; background: transparent; color: var(--muted); font-size: 11px; line-height: 1; cursor: pointer; }
.lab .tog:hover, .lab .tog:focus-visible { color: var(--accent); border-color: var(--border); outline: none; }
.lab .tog[aria-expanded="true"] { color: var(--text); }
.lab .nm-cell .tog { margin-top: 3px; }
.lab .cnode .adds { gap: 6px; flex-wrap: wrap; }
.lab .mini { border: 1px dashed var(--border); background: transparent; color: var(--muted); border-radius: 2px; padding: 1px 7px; font: inherit; font-size: 11px; cursor: pointer; white-space: nowrap; }
.lab .mini:hover, .lab .mini:focus-visible { color: var(--accent); border-color: var(--accent); border-style: solid; outline: none; }
.lab .pill { display: inline-flex; align-items: center; gap: 4px; height: 20px; padding: 0 8px; border: 1px solid var(--border); border-radius: 2px; font: 600 10px/1 var(--mono, monospace); color: var(--muted); white-space: nowrap; flex: none; }
.lab .pill.doing { color: var(--info); border-color: var(--info); background: color-mix(in srgb, var(--info) 12%, transparent); }
.lab .pill.wait { color: var(--warn); border-color: var(--warn); background: color-mix(in srgb, var(--warn) 12%, transparent); }
.lab .pill.done { color: var(--accent); border-color: var(--accent); background: color-mix(in srgb, var(--accent) 12%, transparent); }
.lab .cblock { position: absolute; top: 0; box-sizing: border-box; padding-left: 8px; border-left: 2px solid var(--surface-2); display: flex; flex-direction: column; gap: 1px; }
.lab .cblock .step { display: flex; gap: 6px; font-size: 12.5px; line-height: 1.35; padding: 2px 4px; color: var(--text); }
.lab .cblock .step span { overflow-wrap: anywhere; }
.lab .cblock .step-foot { display: flex; align-items: center; gap: 6px; min-height: 20px; padding: 0 4px; }
.lab .cblock .thumbs { padding: 2px 4px; }
/* the cascade table, as Strategy's goals table */
.lab .tbl.casc { table-layout: fixed; min-width: 900px; }
.lab .tbl.casc td { vertical-align: top; padding: 5px 8px; }
.lab .tbl.casc tr.g-row > td { background: color-mix(in srgb, var(--surface-2) 70%, transparent); }
.lab .tbl.casc .g-in { font-weight: 700; font-size: 14px; }
.lab .nm-cell { display: flex; align-items: flex-start; gap: 6px; min-width: 0; }
.lab .nm-cell .rowno { flex: none; width: 46px; padding-top: 4px; }
.lab .tq .rowno { color: var(--accent); }
.lab .tbl.casc .nmw .pts { margin: 0 0 2px 4px; font-size: 12px; color: var(--muted); }
.lab textarea.cellta { width: 100%; box-sizing: border-box; min-height: 0; resize: none; overflow: hidden; field-sizing: content; line-height: 1.4; white-space: pre-wrap; overflow-wrap: anywhere; font-size: 13px; }
.lab textarea.lbl-in { font-weight: 600; }
.lab .tbl.casc .cell-sel { width: auto; max-width: 100%; height: 22px; padding: 0 6px; border: 1px solid var(--border); border-radius: 2px; font: 600 11px/1 var(--mono, monospace); }
.lab .tbl.casc .cell-sel.st-running, .lab .tbl.casc .cell-sel.st-analysing, .lab .tbl.casc .cell-sel.st-testing { border-color: var(--info); background: color-mix(in srgb, var(--info) 10%, transparent); }
.lab .tbl.casc .cell-sel.st-done, .lab .tbl.casc .cell-sel.st-answered { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 10%, transparent); }
.lab .tbl.casc .cell-sel.st-waiting { border-color: var(--warn); background: color-mix(in srgb, var(--warn) 10%, transparent); }
.lab .tbl.casc td.mono { padding-top: 8px; }
.lab .tb { display: flex; align-items: center; gap: 2px; }
.lab .tb input { width: 106px; }
.lab .acts .icon-only { padding: 2px 4px; }
.lab .danger-ghost:hover { color: var(--danger); border-color: var(--danger); }
.lab .td-add { padding: 0 !important; border-bottom: 0; }
.lab .add-row { width: 100%; display: flex; align-items: center; justify-content: center; gap: 6px; padding: 7px 0; border: 0; border-top: 1px solid var(--border); background: transparent; color: var(--muted); font-size: 12px; cursor: pointer; font-family: inherit; }
.lab .add-row:hover { color: var(--accent); background: color-mix(in srgb, var(--accent) 6%, transparent); }
/* materials */
.lab .mats { padding: 12px 16px 16px; display: flex; flex-direction: column; gap: 10px; }
.lab .mats .th3 { padding: 6px 0; }
.lab .mat-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 10px; }
.lab .mat { background: var(--surface); border: 1px solid var(--border); border-radius: 2px; padding: 8px 10px; display: flex; flex-direction: column; gap: 5px; cursor: pointer; }
.lab .mat:hover { border-color: var(--muted); }
.lab .mat.sel { border-color: var(--info); box-shadow: 0 0 0 2px var(--info); background: color-mix(in srgb, var(--info) 14%, var(--surface)); }
.lab .mat .r { display: flex; align-items: center; gap: 8px; }
.lab .mat .no { color: var(--accent); }
.lab .mat-t { font-weight: 600; font-size: 14px; line-height: 1.35; overflow-wrap: break-word; }
.lab .mat-src { overflow-wrap: anywhere; }
.lab .mat-add { display: flex; flex-direction: column; gap: 8px; border: 1px dashed var(--accent); padding: 10px; max-width: 640px; }
.lab .mat-pre { margin: 0; max-height: 320px; overflow: auto; background: var(--surface-2); border: 1px solid var(--border); padding: 8px; font: 12px/1.45 var(--mono, monospace); white-space: pre-wrap; overflow-wrap: anywhere; }
.lab .tbl.kv th { width: 38%; font-family: var(--mono, monospace); color: var(--muted); border-bottom: 1px solid var(--border); position: static; font-weight: 500; }
.lab .tbl.kv td { overflow-wrap: anywhere; }
.lab textarea.meta-in { font-size: 12.5px; }
.lab .uses-chip { display: inline-flex; align-items: center; gap: 4px; font-size: 12px; font-family: inherit; padding: 1px 6px; }
.lab .uses-chip .addx { padding: 0; font-size: 12px; color: var(--text); }
/* the lab book */
.lab .book { padding: 12px 16px 16px; display: flex; flex-direction: column; gap: 12px; max-width: 920px; }
.lab .book .compose { border: 1px solid var(--border); border-left: 3px solid var(--accent); padding: 10px; display: flex; flex-direction: column; gap: 8px; background: var(--surface); }
.lab .book .compose .r, .lab .book .book-f { display: flex; align-items: center; gap: 8px; }
.lab .book .compose select { max-width: 60%; }
.lab .book .compose textarea { min-height: 56px; font-size: 14px; field-sizing: content; }
.lab .book .day h3 { margin: 6px 0 4px; font-size: 12px; font-weight: 700; letter-spacing: .04em; border-bottom: 1.5px solid var(--text); padding-bottom: 3px; }
.lab .book .ent { display: grid; grid-template-columns: 44px auto minmax(0, 1fr); gap: 10px; align-items: baseline; padding: 6px 0; border-bottom: 1px solid var(--border); font-size: 14px; line-height: 1.45; }
.lab .book .ent .what { overflow-wrap: anywhere; white-space: pre-wrap; }
.lab .book .ent .what img { display: block; max-width: 240px; max-height: 140px; margin-top: 4px; border: 1px solid var(--border); }
.lab .book .res-ent .what { color: var(--muted); }
.lab .book .xref { border: 1px solid var(--border); background: var(--surface-2); border-radius: 2px; padding: 1px 6px; font: inherit; font-size: 12px; cursor: pointer; white-space: nowrap; max-width: 260px; overflow: hidden; text-overflow: ellipsis; color: var(--text); }
.lab .book .xref:hover { border-color: var(--accent); }
/* the map (older pieces still used by the panel) */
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
.lab .nmw .lbl { font-weight: 600; font-size: 13.5px; line-height: 1.35; overflow-wrap: break-word; hyphens: auto; }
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
/**
 * Items whose details (points, caveat, notes) the person opened: each stays open until closed, for the session
 * (across views, projects and coming back to the page; extensions have no storage of their own to keep it longer).
 */
const EXPANDED = new Set()
/** The map's direction, top-down or sideways, kept for the session (as the expanded items). */
const MAPDIR = { side: false }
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
  const view = query.v === 'table' ? (query.t === 'split' ? 'split' : 'cascade') : query.v === 'book' ? 'book' : query.v === 'materials' ? 'materials' : 'map'
  const vq = (v) => (v === 'map' ? {} : v === 'book' || v === 'materials' ? { v } : { v: 'table', t: v === 'split' ? 'split' : '' })
  const viewQ = () => vq(view)
  const ui = { sel: null, reveal: new Set(), draft: null, showEv: false, cw: 0, bookX: '', bookF: '', bookDate: '', more: false, newProject: false, addingX: null, addingSub: null, menu: null }
  // the items whose details are open (see EXPANDED)
  const expanded = EXPANDED
  const saveOpen = () => {}
  const isExp = (ref) => expanded.has(ref)
  const tog = (r) => `<button class="tog" data-act="tog" data-ref="${esc(r.ref)}" aria-expanded="${isExp(r.ref)}" title="${isExp(r.ref) ? 'Hide' : 'Show'} its details">${isExp(r.ref) ? '▾' : '▸'}</button>`
  const byId = (type, id) => (id ? lc.data.list(type).find((r) => r.id === id) ?? null : null)
  const rec = (ref) => (ref ? lc.data.get(ref) : null)
  const projects = () => m.projects()
  const project = () => byId(T.project, query.p) ?? (projects().length === 1 && !query.all ? projects()[0] : null)
  if (query.s) { const r = [T.experiment, T.question, T.material].flatMap((k) => lc.data.list(k)).find((x) => x.id === query.s); if (r) ui.sel = r.ref }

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
    m.materials(p.ref).forEach((mt, i) => n.set(mt.ref, `M${i + 1}`))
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

  /** A question's "+": an experiment, or (on a main question) a sub-question. */
  const addMenu = (q, sub) => {
    const no = numbers(project())
    if (sub) return `<button class="qadd" data-act="add-x" data-ref="${esc(q.ref)}" title="Add an experiment (E)" aria-label="Add an experiment to ${esc(no.get(q.ref))}">+</button>`
    if (ui.menu !== q.ref) return `<button class="qadd" data-act="menu" data-ref="${esc(q.ref)}" title="Add an experiment (E) or a sub-question (S)" aria-label="Add to ${esc(no.get(q.ref))}" aria-haspopup="menu">+</button>`
    return `<span class="qmenu" role="menu"><button role="menuitem" data-act="add-x" data-ref="${esc(q.ref)}">Experiment <kbd>E</kbd></button><button role="menuitem" data-act="add-sub" data-ref="${esc(q.ref)}">Sub-question <kbd>S</kbd></button></span>`
  }
  /*
   * Progress, as Strategy's done %: an experiment is done (100), part-way by its plan table's runs filled, or by its
   * status; a question is answered (100) or the mean of its live experiments' (its sub-questions' included).
   */
  const X_PCT = { idea: 0, planned: 0, running: 40, waiting: 40, analysing: 75, done: 100 }
  function xPct(x) {
    if (x.status === 'done') return 100
    const rn = m.runs(x)
    if (rn.total) return Math.min(95, Math.round((100 * rn.done) / rn.total))
    return X_PCT[x.status] ?? 0
  }
  function qPct(q) {
    if (q.status === 'answered') return 100
    // its own experiments, its sub-questions', and those under other questions that also answer it (once each)
    const all = [...m.live(m.experiments(q.ref)), ...m.live(m.subQuestions(q.ref)).flatMap((sq) => m.live(m.experiments(sq.ref))), ...m.alsoExperiments(q.ref).filter((x) => !m.shelved(x))]
    const xs = [...new Map(all.map((x) => [x.ref, x])).values()].filter((x) => x.status !== 'abandoned')
    return xs.length ? Math.round(xs.reduce((n, x) => n + xPct(x), 0) / xs.length) : 0
  }
  const projPct = (p) => { const qs = m.live(m.questions(p.ref)).filter((q) => q.status !== 'dropped'); return qs.length ? Math.round(qs.reduce((n, q) => n + qPct(q), 0) / qs.length) : 0 }
  const pctCls = (n) => (n >= 100 ? 'lc-ok' : n >= 40 ? 'lc-info' : n > 0 ? 'lc-warn' : 'lc-muted')
  const pillCls = (x) => (x.status === 'done' ? 'done' : isActive(x) ? 'doing' : x.status === 'waiting' ? 'wait' : '')
  /** The soonest due date among a question's open experiments. */
  const qDue = (q) => [...m.live(m.experiments(q.ref)), ...m.live(m.subQuestions(q.ref)).flatMap((sq) => m.live(m.experiments(sq.ref)))].filter((x) => isOpen(x) && x.due).map((x) => x.due).sort()[0] ?? ''

  /**
   * The map: the cascading research diagram, as Strategy's cascading goal diagram, top-down. The aim on top, research
   * questions under it, sub-questions under those, then the experiments in a row (their results' thumbnails under them,
   * with Evidence on). Thin straight connectors with right-angle turns (a bus from each parent to its children). x and widths
   * are set here; heights are the nodes' own (nothing is cut), so rows are placed after drawing (placeMap).
   */
  const MAPGAP = { slot: 14, group: 30, row: 36, lbl: 18 }
  let mapEdges = []
  /** Dashed connectors: a question to the experiments under other questions that also answer it (not part of the tree). */
  let alsoEdges = []
  function mapView(p) {
    const qs = m.live(m.questions(p.ref))
    const no = numbers(p)
    const g = projPct(p)
    const ans = progress(p)
    const aim = `<div class="cnode aim" data-row="0" data-x="C" data-w="280" data-id="${esc(p.ref)}" data-sel="${esc(p.ref)}">
      <div class="r tiny upper">${p.aim ? tog(p) : ''}<span class="lc-chip chip-aim">Project</span><span class="spacer"></span><span class="mono lc-muted">RP-${pad(projects().findIndex((x) => x.id === p.id) + 1)}</span></div>
      <div class="aim-t">${esc(p.title)}</div>
      ${p.aim && isExp(p.ref) ? `<div class="tiny aim-full"><b class="mono">AIM</b> ${esc(p.aim)}</div>` : ''}
      <div class="r tiny mono"><span class="lc-muted">AGGREGATE · ${ans.answered}/${ans.total} ANSWERED</span><span class="spacer"></span><span class="${pctCls(g)}">${g}%</span></div>
      <div class="bar"><i style="width:${g}%"></i></div>
    </div>`
    if (!qs.length) {
      return `<div class="start lc-panel">
        <div style="font-size:16px;font-weight:600">What do you want to find out?</div>
        <div class="lc-muted">Start with one research question. You'll plan experiments under it as you go.</div>
        <input data-add="question" data-ref="${esc(p.ref)}" placeholder="e.g. Does centered cosine remove hubness? (Enter)" aria-label="First research question">
      </div>`
    }
    // slots: one column per experiment (or empty question / name box), left to right
    const anySub = qs.some((q) => m.live(m.subQuestions(q.ref)).length || ui.addingSub === q.ref)
    const cw = Math.max(320, ui.cw || 1100)
    const groups = qs.map((q) => {
      const kids = (qq) => {
        const xs = m.live(m.experiments(qq.ref)).map((x) => ({ x }))
        if (ui.addingX === qq.ref) xs.push({ add: 'experiment', ref: qq.ref })
        return xs
      }
      const own = kids(q)
      const subs = m.live(m.subQuestions(q.ref)).map((sq) => { const k = kids(sq); return { sq, kids: k.length ? k : [{ empty: sq }] } })
      if (ui.addingSub === q.ref) subs.push({ newSub: q, kids: [{ blank: true }] })
      const slots = [...own, ...subs.flatMap((s) => s.kids)]
      return { q, own: own.length || subs.length ? own : [{ empty: q }], subs, n: Math.max(1, own.length + subs.reduce((n, s) => n + s.kids.length, 0)) }
    })
    const nSlots = groups.reduce((n, gg) => n + gg.n, 0)
    const slotW = Math.max(220, Math.floor((cw - MAPGAP.slot * (nSlots - groups.length) - MAPGAP.group * (groups.length - 1)) / nSlots))
    const nodes = []
    mapEdges = []
    alsoEdges = m.allQuestions(p.ref).filter((q) => !m.shelved(q)).flatMap((q) => m.alsoExperiments(q.ref).filter((x) => !m.shelved(x)).map((x) => [q.ref, x.ref]))
    let x = 0
    const aimRef = p.ref
    const qNode = (q, sub, left, w) => {
      const gl = questionGlance(m, q)
      const pc = qPct(q)
      const warn = gl.needsEvidence || gl.openSubs
      const ev = m.supporting(q.ref).length
      const dd = qDue(q) ? due(qDue(q)) : null
      const also = m.alsoExperiments(q.ref).filter((xx) => !m.shelved(xx))
      return `<div class="cnode q${sub ? ' subq' : ''} st-${esc(q.status)}${warn ? ' warn' : ''}${ui.sel === q.ref ? ' sel' : ''}${ui.menu === q.ref ? ' menu-open' : ''}" data-row="${sub ? 2 : 1}" data-l="${left}" data-w="${w}" data-id="${esc(q.ref)}" data-sel="${esc(q.ref)}" tabindex="0">
        <div class="r">${tog(q)}<span class="mono no">${no.get(q.ref)}</span><span class="spacer"></span><span class="mono tiny ${pctCls(pc)}">${pc}%</span></div>
        <div class="nmw">${named(q, isExp(q.ref))}</div>
        <div class="r tiny meta"><span class="${warn ? 'lc-warn' : gl.toConfirm ? 'lc-info' : q.status === 'answered' ? 'lc-ok' : 'lc-muted'}">${gl.needsEvidence ? '! needs evidence' : gl.openSubs ? '! sub-question open' : gl.toConfirm ? '? which result answers it' : `${Q_GLYPH[q.status] ?? ''} ${esc(Q_STATUS[q.status] ?? q.status).toLowerCase()}`}</span>
          ${dd ? `<span class="mono ${dd.cls}">${icon('alarm', 'sm')}${esc(dd.text)}</span>` : ''}<span class="spacer"></span>
          ${also.length && (isExp(q.ref)) ? `<span class="mono lc-muted" title="Experiments under other questions that also answer this one">also ${also.map((a) => esc(no.get(a.ref) ?? '')).join(', ')}</span>` : ''}
          ${ev ? `<span class="lc-muted" title="Results that answer it">${icon('image', 'sm')}${ev}</span>` : ''}</div>
        <div class="bar${warn ? ' warn' : ''}"><i style="width:${pc}%"></i></div>
        <div class="r adds"><button class="mini" data-act="add-x" data-ref="${esc(q.ref)}" title="Add an experiment under ${esc(no.get(q.ref))} (E)">+ Experiment</button>${sub ? '' : `<button class="mini" data-act="add-sub" data-ref="${esc(q.ref)}" title="Add a sub-question under ${esc(no.get(q.ref))} (S)">+ Sub-question</button>`}</div>
      </div>`
    }
    const xNode = (xx, left, w) => {
      const d = isOpen(xx) ? due(xx.due) : null
      const rn = m.runs(xx)
      return `<div class="cnode x st-${esc(xx.status)}${ui.sel === xx.ref ? ' sel' : ''}" data-row="3" data-l="${left}" data-w="${w}" data-id="${esc(xx.ref)}" data-sel="${esc(xx.ref)}" tabindex="0">
        <div class="r top">${tog(xx)}<span class="mono no">${no.get(xx.ref)}</span><div class="nmw">${named(xx, isExp(xx.ref))}</div></div>
        <div class="r tiny meta"><span class="st st-${esc(xx.status)}">${esc((X_STATUS[xx.status] ?? '').toLowerCase())}${xx.status === 'waiting' && xx.waitingOn ? ` · ${esc(xx.waitingOn)}` : ''}</span>${outcome(xx)}
          ${d ? `<span class="mono ${d.cls}">${icon('alarm', 'sm')}${esc(d.text)}</span>` : ''}${xx.caveat && !(isExp(xx.ref)) ? `<span class="lc-warn" title="Caveat: ${esc(xx.caveat)}">⚠</span>` : ''}<span class="spacer"></span>
          ${rn.total ? `<span class="mono lc-muted" title="Plan tables: runs with every measure filled">${icon('table', 'sm')}${rn.done}/${rn.total}</span>` : ''}
          <span class="pill ${pillCls(xx)}" title="${esc(X_STATUS[xx.status] ?? '')}">${xPct(xx)}% ${X_GLYPH[xx.status] ?? ''}</span>${m.usesOf(xx).length && isExp(xx.ref) ? `<span class="mono lc-muted" title="Uses: ${esc(m.usesOf(xx).map((u) => rec(u)?.title ?? '').join(', '))}">uses ${m.usesOf(xx).map((u) => esc(no.get(u) ?? '')).join(',')}</span>` : ''}${m.alsoFor(xx).length && (isExp(xx.ref)) ? `<span class="mono lc-muted" title="Also answers">+${m.alsoFor(xx).map((r) => esc(no.get(r) ?? '')).join(',')}</span>` : ''}</div>
        ${xx.caveat ? (isExp(xx.ref) ? `<div class="tiny lc-warn">⚠ ${esc(xx.caveat)}</div>` : '') : ''}
      </div>`
    }
    /** What hangs under an experiment: its results' thumbnails, with Evidence on. */
    const block = (xx, left, w) => {
      const evs = ui.showEv ? m.evidence(xx.ref) : []
      if (!evs.length) return ''
      return `<div class="cblock" data-under="${esc(xx.ref)}" data-l="${left + 10}" data-w="${w - 10}">
        <div class="thumbs">${evs.slice(0, 6).map((e) => (isImage(e) ? `<img src="${esc(thumb(e.fileId))}" alt="${esc(e.title)}" loading="lazy">` : `<span class="fx">${esc(extOf(e).slice(0, 5))}</span>`)).join('')}</div>
      </div>`
    }
    const slotEl = (s, left, w, parent) => {
      if (s.x) { mapEdges.push([parent, s.x.ref]); return xNode(s.x, left, w) + block(s.x, left, w) }
      if (s.add) { mapEdges.push([parent, `new:${s.ref}`]); return `<div class="cnode x newx" data-row="3" data-l="${left}" data-w="${w}" data-id="new:${esc(s.ref)}"><input class="ghost addx-in" data-add="experiment" data-ref="${esc(s.ref)}" placeholder="Experiment name… (Enter · Esc)" aria-label="New experiment under ${esc(no.get(s.ref))}"></div>` }
      if (s.empty) { mapEdges.push([parent, `empty:${s.empty.ref}`]); return `<button class="cnode x emptyx" data-row="3" data-l="${left}" data-w="${w}" data-id="empty:${esc(s.empty.ref)}" data-act="add-x" data-ref="${esc(s.empty.ref)}">+ Experiment</button>` }
      return ''
    }
    for (const gg of groups) {
      const gw = gg.n * slotW + (gg.n - 1) * MAPGAP.slot
      const qw = Math.min(gw, 340)
      nodes.push(qNode(gg.q, false, x + gw / 2 - qw / 2, qw))
      mapEdges.push([aimRef, gg.q.ref])
      let sx = x
      for (const s of gg.own) { nodes.push(slotEl(s, sx, slotW, gg.q.ref)); sx += slotW + MAPGAP.slot }
      for (const s of gg.subs) {
        const k = s.kids.length
        const sw = k * slotW + (k - 1) * MAPGAP.slot
        const w = Math.min(sw, 300)
        if (s.sq) {
          nodes.push(qNode(s.sq, true, sx + sw / 2 - w / 2, w))
          mapEdges.push([gg.q.ref, s.sq.ref])
          for (const kk of s.kids) { nodes.push(slotEl(kk, sx, slotW, s.sq.ref)); sx += slotW + MAPGAP.slot }
        } else {
          nodes.push(`<div class="cnode q subq newsub" data-row="2" data-l="${sx + sw / 2 - w / 2}" data-w="${w}" data-id="newsub:${esc(gg.q.ref)}"><input class="ghost addx-in" data-add="question" data-ref="${esc(gg.q.ref)}" placeholder="Sub-question… (Enter · Esc)" aria-label="New sub-question under ${esc(no.get(gg.q.ref))}"></div>`)
          mapEdges.push([gg.q.ref, `newsub:${gg.q.ref}`])
          sx += sw + MAPGAP.slot
        }
      }
      x += gw + MAPGAP.group
    }
    const W = Math.max(cw, x - MAPGAP.group)
    const labels = [['Project', 0], ['Research questions · RQ', 1], ...(anySub ? [['Sub-questions', 2]] : []), ['Experiments · EX', 3]]
    return `<div class="cmap" style="width:${W}px" data-w="${W}">
      ${labels.map(([t, r]) => `<span class="lvl tiny upper lc-muted" data-lvl="${r}">${t}</span>`).join('')}
      <svg class="wires" aria-hidden="true"></svg>
      ${aim.replace('data-x="C" data-w="280"', `data-l="${W / 2 - Math.min(280, W) / 2}" data-w="${Math.min(280, W)}"`)}
      ${nodes.join('')}
    </div>
    ${ui.addingQ ? `<input class="ghost addx-in" style="max-width:420px;margin-top:10px" data-add="question" data-ref="${esc(p.ref)}" placeholder="Research question… (Enter)" aria-label="New research question">` : ''}`
  }
  /** Rows by the nodes' real heights, then the connectors (after drawing; needs layout, so not in tests). */
  function placeMap() {
    const map = el.querySelector('.cmap')
    if (!map) return
    if (MAPDIR.side) return placeSideways(map)
    map.classList.remove('side')
    const all = [...map.querySelectorAll('[data-l]')]
    for (const n of all) { n.style.left = `${n.dataset.l}px`; n.style.width = `${n.dataset.w}px` }
    const rows = [0, 1, 2, 3]
    const H = rows.map((r) => Math.max(0, ...[...map.querySelectorAll(`.cnode[data-row="${r}"]`)].map((n) => n.offsetHeight)))
    const top = []
    let y = MAPGAP.lbl
    for (const r of rows) { top[r] = y; if (H[r]) y += H[r] + MAPGAP.row + MAPGAP.lbl }
    for (const n of map.querySelectorAll('.cnode[data-row]')) n.style.top = `${top[n.dataset.row]}px`
    for (const l of map.querySelectorAll('[data-lvl]')) { const r = Number(l.dataset.lvl); l.style.top = `${top[r] - MAPGAP.lbl}px`; l.hidden = !H[r] }
    let bottom = top[3] + H[3]
    for (const b of map.querySelectorAll('.cblock')) {
      const owner = map.querySelector(`.cnode[data-id="${CSS.escape(b.dataset.under)}"]`)
      const t = top[3] + (owner?.offsetHeight ?? 0) + 4
      b.style.top = `${t}px`
      bottom = Math.max(bottom, t + b.offsetHeight)
    }
    map.style.height = `${bottom + 6}px`
    const at = new Map([...map.querySelectorAll('.cnode[data-id]')].map((n) => [n.dataset.id, n]))
    const lit = (a, b) => ui.sel && (a === ui.sel || b === ui.sel)
    const paths = mapEdges.filter(([a, b]) => at.has(a) && at.has(b)).map(([a, b]) => {
      const pa = at.get(a), pb = at.get(b)
      const x1 = pa.offsetLeft + pa.offsetWidth / 2, y1 = pa.offsetTop + pa.offsetHeight
      const x2 = pb.offsetLeft + pb.offsetWidth / 2, y2 = pb.offsetTop
      const rowA = Number(pa.dataset.row ?? 0)
      const bus = top[rowA] + H[rowA] + MAPGAP.row / 2
      return `<path class="${lit(a, b) ? 'on' : ''}" d="M${x1},${y1} V${bus} H${x2} V${y2}"/>`
    })
    // shared: from the question's corner, through its own lane below the tree's buses, into the experiment's top
    for (const [a, b] of alsoEdges.filter(([a2, b2]) => at.has(a2) && at.has(b2))) {
      const pa = at.get(a), pb = at.get(b)
      const rowA = Number(pa.dataset.row ?? 0)
      const lane = top[rowA] + H[rowA] + MAPGAP.row * 0.8
      const x1 = pa.offsetLeft + pa.offsetWidth - 14, x2 = pb.offsetLeft + pb.offsetWidth - 14
      paths.push(`<path class="also${lit(a, b) ? ' on' : ''}" d="M${x1},${pa.offsetTop + pa.offsetHeight} V${lane} H${x2} V${pb.offsetTop}"><title>Also answers</title></path>`)
    }
    const svg = map.querySelector('.wires')
    svg.setAttribute('width', map.offsetWidth); svg.setAttribute('height', bottom + 6)
    svg.innerHTML = paths.join('')
  }

  /*
   * Sideways, as Strategy's: a column per level (project, questions, sub-questions, experiments), each parent centred
   * beside its children, connectors leaving its right edge through a bus halfway to the next column. A question's own
   * experiments skip the sub-question column.
   */
  function placeSideways(map) {
    map.classList.add('side')
    const GAP = 44, SG = 10, GG = 22
    const rows = [0, 1, 2, 3].filter((r) => map.querySelector(`.cnode[data-row="${r}"]`))
    const cw = Math.max(320, ui.cw || 1100)
    const unit = Math.max(200, Math.floor((cw - GAP * (rows.length - 1)) / rows.length))
    const X = new Map(rows.map((r, i) => [r, i * (unit + GAP)]))
    const nodes = [...map.querySelectorAll('.cnode[data-id]')]
    for (const n of map.querySelectorAll('.cnode[data-row]')) { n.style.left = `${X.get(Number(n.dataset.row))}px`; n.style.width = `${unit}px` }
    for (const b of map.querySelectorAll('.cblock')) { const o = map.querySelector(`.cnode[data-id="${CSS.escape(b.dataset.under)}"]`); b.style.left = `${X.get(Number(o?.dataset.row ?? 3)) + 10}px`; b.style.width = `${unit - 10}px` }
    const at = new Map(nodes.map((n) => [n.dataset.id, n]))
    const blockOf = new Map([...map.querySelectorAll('.cblock')].map((b) => [b.dataset.under, b]))
    const kids = new Map()
    for (const [a, b] of mapEdges) if (at.has(a) && at.has(b)) (kids.get(a) ?? kids.set(a, []).get(a)).push(b)
    const own = (id) => at.get(id).offsetHeight + (blockOf.has(id) ? blockOf.get(id).offsetHeight + 4 : 0)
    const root = map.querySelector('.cnode.aim')?.dataset.id
    const gapOf = (id) => (id === root ? GG : SG)
    const hs = new Map()
    const height = (id) => {
      if (hs.has(id)) return hs.get(id)
      const ks = kids.get(id) ?? []
      const sum = ks.reduce((t, k) => t + height(k), 0) + gapOf(id) * Math.max(0, ks.length - 1)
      const h = Math.max(own(id), sum)
      hs.set(id, h)
      return h
    }
    const place = (id, y0) => {
      const n = at.get(id), H = height(id), ks = kids.get(id) ?? []
      const top = ks.length ? y0 + H / 2 - n.offsetHeight / 2 : y0
      n.style.top = `${top}px`
      const b = blockOf.get(id)
      if (b) b.style.top = `${top + n.offsetHeight + 4}px`
      const sum = ks.reduce((t, k) => t + height(k), 0) + gapOf(id) * Math.max(0, ks.length - 1)
      let ky = y0 + (H - sum) / 2
      for (const k of ks) { place(k, ky); ky += height(k) + gapOf(id) }
    }
    if (root) place(root, MAPGAP.lbl)
    const H = (root ? height(root) : 0) + MAPGAP.lbl + 6
    for (const l of map.querySelectorAll('[data-lvl]')) { const r = Number(l.dataset.lvl); l.hidden = !X.has(r); l.style.top = '0px'; l.style.left = `${X.get(r) ?? 0}px` }
    const W = (rows.length - 1) * (unit + GAP) + unit
    map.style.width = `${W}px`; map.style.height = `${H}px`
    const lit = (a, b) => ui.sel && (a === ui.sel || b === ui.sel)
    const paths = mapEdges.filter(([a, b]) => at.has(a) && at.has(b)).map(([a, b]) => {
      const pa = at.get(a), pb = at.get(b)
      const x1 = pa.offsetLeft + pa.offsetWidth, y1 = pa.offsetTop + pa.offsetHeight / 2
      const x2 = pb.offsetLeft, y2 = pb.offsetTop + Math.min(pb.offsetHeight / 2, 18)
      const bus = x1 + GAP / 2
      return `<path class="${lit(a, b) ? 'on' : ''}" d="M${x1},${y1} H${bus} V${y2} H${x2}"/>`
    })
    for (const [a, b] of alsoEdges.filter(([a2, b2]) => at.has(a2) && at.has(b2))) {
      const pa = at.get(a), pb = at.get(b)
      const x1 = pa.offsetLeft + pa.offsetWidth, y1 = pa.offsetTop + pa.offsetHeight - 14
      const lane = x1 + GAP * 0.8, y2 = pb.offsetTop + pb.offsetHeight - 14
      paths.push(`<path class="also${lit(a, b) ? ' on' : ''}" d="M${x1},${y1} H${lane} V${y2} H${pb.offsetLeft}"/>`)
    }
    const svg = map.querySelector('.wires')
    svg.setAttribute('width', W); svg.setAttribute('height', H)
    svg.innerHTML = paths.join('')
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
      // as Strategy's goals cascade table: the label (edited in place) over its points, what would show it, the
      // time bound, a status pill and done %; sub-questions and experiments indented under their question
      const cellTa = (r, k, ph, cls = '') => `<textarea class="ghost one cellta ${cls}" rows="1" data-field="${k}" data-ref="${esc(r.ref)}" placeholder="${esc(ph)}" aria-label="${esc(ph)}">${esc(r[k] ?? '')}</textarea>`
      const nameCell = (r, depth, cls) => {
        const l = isExp(r.ref) ? pointsOf(r) : []
        const same = !String(r.label ?? '').trim() && !String(r.points ?? '').trim() && l.length === 1 && l[0].length <= 60
        return `<div class="nm-cell" style="padding-left:${depth * 20}px">${tog(r)}${num(r)}<div class="nmw"><textarea class="ghost one cellta lbl-in ${cls}" rows="1" data-field="label" data-ref="${esc(r.ref)}" aria-label="Short label of ${esc(no.get(r.ref) ?? '')}">${esc(labelOf(r))}</textarea>${same || !l.length ? '' : `<ul class="pts">${l.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`}</div></div>`
      }
      const pctTd = (n) => `<td class="mono ${pctCls(n)}">${n}%</td>`
      const acts = (r, extra) => `<div class="row acts">${extra}<button class="lc-btn sm icon-only" data-act="archive" data-ref="${esc(r.ref)}" title="Archive: off the map and table, kept with its results">${icon('inventory_2', 'sm')}</button><button class="lc-btn sm icon-only danger-ghost" data-act="delete" data-ref="${esc(r.ref)}" title="Delete">${icon('delete', 'sm')}</button></div>`
      const xRow = (x, depth) => `<tr class="tx st-${esc(x.status)}${sel(x)}" data-row="${esc(x.ref)}">
        <td>${nameCell(x, depth, '')}${xNote(x) && (isExp(x.ref)) ? `<div class="tiny lc-muted note" style="padding-left:${depth * 20 + 72}px">${esc(xNote(x))}</div>` : ''}</td>
        <td>${cellTa(x, 'success', 'Success if…')}</td>
        <td><div class="tb">${date(x, 'start')}<span class="lc-muted">→</span>${date(x, 'due')}</div></td>
        <td>${xStat(x)}</td>${pctTd(xPct(x))}
        <td>${acts(x, ``)}</td></tr>`
      const alsoRow = (x, depth) => `<tr class="tx also${sel(x)}"><td colspan="6"><div class="nm-cell" style="padding-left:${depth * 20}px">${num(x, '↳ ')}<span class="lc-muted">${esc(labelOf(x))}</span> <span class="tiny lc-muted">· under ${esc(no.get(m.parentRef(x)) ?? '')}, also answers this</span></div></td></tr>`
      const qRow = (q, depth) => {
        const dd = qDue(q) ? due(qDue(q)) : null
        return `<tr class="tq${depth ? ' sub' : ' g-row'} st-${esc(q.status)}${sel(q)}" data-row="${esc(q.ref)}">
        <td>${nameCell(q, depth, depth ? '' : 'g-in')}${qNote(q).includes('lc-warn') || qNote(q).includes('lc-info') || isExp(q.ref) ? `<div class="tiny note" style="padding-left:${depth * 20 + 72}px">${qNote(q)}</div>` : ''}</td>
        <td>${cellTa(q, 'answer', 'Its answer, when you have it')}</td>
        <td class="mono tiny">${dd ? `<span class="${dd.cls}">${icon('alarm', 'sm')} ${esc(dd.md)} · ${esc(dd.text)}</span>` : '<span class="lc-muted">no date</span>'}</td>
        <td>${qStatus(q)}</td>${pctTd(qPct(q))}
        <td>${acts(q, `<button class="mini" data-act="add-x" data-ref="${esc(q.ref)}" title="Add an experiment under ${esc(no.get(q.ref))}">+ Exp</button>${depth ? '' : `<button class="mini" data-act="add-sub" data-ref="${esc(q.ref)}" title="Add a sub-question under ${esc(no.get(q.ref))}">+ Sub</button>`}`)}</td></tr>`
      }
      const block = (q, depth) => [qRow(q, depth), ...xsOf(q).map((x) => xRow(x, depth + 1)), addRow(q, 'x', depth + 1), ...m.alsoExperiments(q.ref).filter((x) => !m.shelved(x)).map((x) => alsoRow(x, depth + 1))].join('')
      const body = qs.map((q) => block(q, 0) + subsOf(q).map((sq) => block(sq, 1)).join('') + addRow(q, 'sub', 1)).join('')
      return `<div class="twrap"><table class="tbl ttab casc">
        <colgroup><col><col style="width:24%"><col style="width:236px"><col style="width:128px"><col style="width:64px"><col style="width:150px"></colgroup>
        <thead><tr><th>Question / experiment</th><th>You'll know when</th><th>Time bound</th><th>Status</th><th>Done %</th><th></th></tr></thead>
        <tbody>${body}</tbody>
        <tfoot><tr><td colspan="6" class="td-add">${ui.addingQ ? `<div style="padding:6px 8px"><input class="ghost addx-in" data-add="question" data-ref="${esc(p.ref)}" placeholder="Research question… (Enter)" aria-label="New research question"></div>` : `<button class="add-row" data-act="add-q">${icon('add', 'sm')}Add a new research question…</button>`}</td></tr></tfoot>
      </table></div>`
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
  /** The plan table's two boxes and a choice: a new plan table for an experiment, or a plan table's variables changed. */
  function planEditor() {
    const dr = ui.dz
    return `<div class="dz-ed"><div class="tiny upper lc-muted">${dr.editRef ? 'Change the plan' : 'New plan table'}</div>
        ${dr.editRef ? '' : `<input class="ghost" data-dz="title" value="${esc(dr.title ?? '')}" placeholder="Caption, e.g. Skew by layer and learning rate" aria-label="Caption">`}
        <div class="f"><label>What varies <span style="text-transform:none;letter-spacing:0">one per line · name: values or a range</span></label><textarea class="ghost" rows="2" data-dz="vars" placeholder="learning rate: 1e-4, 3e-4, 1e-3&#10;layer: 0–32 step 4" aria-label="What varies">${esc(dr.vars)}</textarea></div>
        <div class="f"><label>What you measure <span style="text-transform:none;letter-spacing:0">one per line · left empty to fill in</span></label><textarea class="ghost" rows="2" data-dz="measures" placeholder="accuracy&#10;k-occurrence skew" aria-label="What you measure">${esc(dr.measures)}</textarea></div>
        <div class="seg" role="group" aria-label="Runs"><button class="${dr.mode !== 'list' ? 'on' : ''}" data-act="dz-mode" data-v="grid" title="One run for each combination of the values">Every combination</button><button class="${dr.mode === 'list' ? 'on' : ''}" data-act="dz-mode" data-v="list" title="Start from a short list and add the runs you want">List the runs myself</button></div>
        <div class="tiny lc-muted" data-dz-count>${esc(dzCount(dr))}</div>
        <div class="chips"><button class="lc-btn sm" data-act="dz-make" data-ref="${esc(dr.editRef ?? dr.ref)}">${dr.editRef ? 'Update table' : 'Make table'}</button><button class="addx" data-act="dz-cancel">Cancel</button></div>
      </div>`
  }
  /** A typed table, edited in place: one box per cell; a plan table's measure columns are shaded. */
  function gridHtml(e) {
    const rows = e.rows ?? []
    if (!rows.length) return ''
    const nv = e.design?.vars ? e.design.vars.length : rows[0].length
    const meas = (j) => e.design?.vars && j >= nv
    const cell = (v, i, j) => `<td class="${meas(j) ? 'meas' : ''}"><input class="ghost mono" data-tcell="${i},${j}" data-ref="${esc(e.ref)}" value="${esc(v)}" size="${Math.max(4, String(v).length + 1)}"${meas(j) ? ' placeholder="—"' : ''} aria-label="${esc(rows[0][j] ?? '')}, row ${i + 1}"></td>`
    return `<div class="tbl-wrap"><table class="tbl dz"><tr><th></th>${rows[0].map((h, j) => `<th class="${meas(j) ? 'meas' : ''}">${esc(h)}</th>`).join('')}<th></th></tr>
        ${rows.slice(1).map((r, i) => `<tr><td class="mono tiny lc-muted">${i + 1}</td>${r.map((v, j) => cell(v, i, j)).join('')}<td><button class="addx" data-act="row-rm" data-ref="${esc(e.ref)}" data-i="${i}" title="Remove this row">×</button></td></tr>`).join('')}
      </table></div>`
  }
  /** An experiment's materials: the datasets, configurations, models and code it uses, shared with other experiments. */
  function usesSec(x, p, no) {
    const uses = m.usesOf(x).map(rec).filter(Boolean)
    const rest = m.materials(p.ref).filter((mt) => !uses.some((u) => u.ref === mt.ref))
    return `<div class="sec"><div class="h">Uses <span class="spacer"></span><span style="text-transform:none;letter-spacing:0">datasets, configs, models, code</span></div>
      ${uses.length ? `<div class="chips">${uses.map((mt) => `<span class="lc-chip uses-chip"><button class="addx" data-sel="${esc(mt.ref)}" title="${esc(mt.title)}${mt.version ? ` · ${esc(mt.version)}` : ''}"><span class="mono">${esc(no.get(mt.ref) ?? '')}</span> ${esc(clip(mt.title, 40))}</button><button class="addx" data-act="uses" data-ref="${esc(x.ref)}" data-m="${esc(mt.ref)}" title="It doesn't use this">×</button></span>`).join('')}</div>` : ''}
      <div class="chips">${rest.length ? `<select class="tiny" data-act="uses-add" data-ref="${esc(x.ref)}" aria-label="Uses"><option value="">+ Uses…</option>${rest.map((mt) => `<option value="${esc(mt.ref)}">${esc(no.get(mt.ref) ?? '')} ${esc(clip(mt.title, 50))} (${esc(M_KIND[kindOfM(mt)].toLowerCase())})</option>`).join('')}</select>` : ''}<button class="chip-add" data-act="new-mat-for" data-ref="${esc(x.ref)}" title="A new dataset, configuration, model or code, used by this experiment">+ New material</button></div>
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
        ${(() => {
          const ownX = m.live(m.experiments(r.ref))
          const shared = m.alsoExperiments(r.ref).filter((xx) => !m.shelved(xx))
          const others = m.projectExperiments(m.projectOf(r) ?? '').map(({ x: xx }) => xx).filter((xx) => !m.shelved(xx) && m.parentRef(xx) !== r.ref && !shared.some((s2) => s2.ref === xx.ref))
          const row = (xx, sh) => `<div class="prow" data-sel="${esc(xx.ref)}" style="grid-template-columns:52px 1fr auto${sh ? ' auto' : ''};padding:5px 0"><span class="mono no">${esc(no.get(xx.ref))}</span><span>${esc(labelOf(xx))}${sh ? ` <span class="tiny lc-info shared" title="It sits under ${esc(no.get(m.parentRef(xx)) ?? '')} and also answers this question">· shared from ${esc(no.get(m.parentRef(xx)) ?? '')}</span>` : ''}</span><span class="tiny lc-muted">${X_GLYPH[xx.status] ?? ''} ${esc((X_STATUS[xx.status] ?? '').toLowerCase())}</span>${sh ? `<button class="addx" data-act="also" data-ref="${esc(xx.ref)}" data-q="${esc(r.ref)}" title="It doesn't answer this question">×</button>` : ''}</div>`
          return `<div class="sec"><div class="h">Experiments <span class="spacer"></span><span class="mono">${ownX.length + shared.length || ''}</span></div>
          ${ownX.map((xx) => row(xx, false)).join('')}${shared.map((xx) => row(xx, true)).join('')}
          <input class="ghost" data-add="experiment" data-ref="${esc(r.ref)}" placeholder="+ Experiment (Enter)" aria-label="New experiment">
          ${others.length ? `<select class="tiny" data-act="link-x" data-ref="${esc(r.ref)}" aria-label="Link an existing experiment" title="An experiment under another question that answers this one too: it stays where it is, shared"><option value="">+ Link an existing experiment…</option>${others.map((xx) => `<option value="${esc(xx.ref)}">${esc(no.get(xx.ref) ?? '')} ${esc(clip(labelOf(xx), 50))}</option>`).join('')}</select>` : ''}`
        })()}
        </div>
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
    if (r.type === T.material) return `<section class="lc-panel side">${head(M_KIND[kindOfM(r)])}${materialPanel(r, no)}</section>`
    if (r.type !== T.experiment) return ''
    const x = r
    const q = rec(m.parentRef(x))
    const also = m.alsoFor(x).map(rec).filter(Boolean)
    const allQs = m.allQuestions(p.ref).filter((qq) => !m.shelved(qq) || qq.ref === m.parentRef(x))
    const evs = m.evidence(x.ref)
    const d = isOpen(x) ? due(x.due) : null
    const showResult = ['running', 'analysing', 'done'].includes(x.status) || x.outcome || x.results || evs.length || ui.draft?.ref === x.ref || ui.reveal.has(`${x.id}:result`)
    const log = x.log ?? []
    const nums = { figure: 0, table: 0, data: 0, doc: 0 }
    return `<section class="lc-panel side drop" tabindex="-1" data-drop="${esc(x.ref)}" data-paste="${esc(x.ref)}">${head('Experiment', d ? `<span class="mono tiny ${d.cls}">${icon('alarm', 'sm')} ${esc(d.text)}</span>` : '')}<div class="body">
      ${archNote(x, no)}
      ${forms(x, { what: 'Full description', ph: 'What it tests&#10;How&#10;What would count as success' })}
      <div class="seg" role="group" aria-label="Status">${['planned', 'running', 'waiting', 'analysing', 'done'].map((k) => `<button class="${x.status === k ? 'on' : ''}" data-act="set" data-k="status" data-v="${k}" data-ref="${esc(x.ref)}">${X_GLYPH[k]} ${esc(X_STATUS[k])}</button>`).join('')}</div>
      ${grow(x, X_FIELDS)}
      <div class="sec"><div class="h">Where the work lives</div>${grow(x, WHERE_FIELDS)}</div>
      <div class="sec res-sec"><div class="h">Tables & results <span class="spacer"></span><span style="text-transform:none;letter-spacing:0">${evs.length ? `${evs.length}` : 'plan a table, or add what came out'}</span></div>
        ${showResult ? `<div class="seg" role="group" aria-label="Outcome">${[['supports', '✓ Supports'], ['refutes', '✗ Refutes'], ['inconclusive', '~ Inconclusive']].map(([k, v]) => `<button class="${x.outcome === k ? 'on' : ''}" data-act="set" data-k="outcome" data-v="${x.outcome === k ? '' : k}" data-ref="${esc(x.ref)}">${v}</button>`).join('')}</div>
        ${grow(x, [{ key: 'results', label: 'What happened', ph: 'Numbers, observations, surprises', area: true }])}` : ''}
        ${evs.map((e) => resultItem(e, [q, ...also].filter(Boolean), e.kind in nums ? ++nums[e.kind] : 0)).join('')}
        ${ui.draft?.ref === x.ref ? tableEditor() : ''}
        ${ui.dz?.ref === x.ref && !ui.dz.editRef ? planEditor() : ''}
        <div class="chips">
          ${ui.dz?.ref === x.ref ? '' : `<button class="chip-add" data-act="dz-new" data-ref="${esc(x.ref)}" title="What varies, over which values, and what you'll measure: one row per run">+ Plan table</button>`}
          ${ui.draft?.ref === x.ref ? '' : `<button class="chip-add" data-act="new-table" data-ref="${esc(x.ref)}" title="Type or paste a table">+ Table</button>`}
          <label class="chip-add">+ Figure<input type="file" accept="image/*,application/pdf" multiple data-upload="${esc(x.ref)}" hidden></label>
          <label class="chip-add">+ Data file<input type="file" multiple data-upload="${esc(x.ref)}" hidden></label>
          ${showResult ? '' : `<button class="chip-add" data-reveal="result" data-ref="${esc(x.ref)}">+ Outcome</button>`}
        </div>
        <div class="tiny lc-muted">Paste a screenshot or cells from Excel or Sheets into this panel, or drop files on it (10 MB each).</div>
      </div>
      <div class="sec"><div class="h">Log</div>
        <input class="ghost" data-add="log" data-ref="${esc(x.ref)}" placeholder="What did you do? (Enter)" aria-label="Log entry">
        ${log.length ? `<ul class="log">${log.slice(0, ui.reveal.has(`${x.id}:alllog`) ? 300 : 3).map((e) => `<li>${ui.logDate === `${x.id}:${e.id}` ? `<input type="date" class="ghost mono tiny" data-logdate="${esc(e.id)}" data-ref="${esc(x.ref)}" value="${esc(localDay(e.at))}" max="${todayISO()}" aria-label="Date of this entry">` : `<button class="addx mono tiny lc-muted logday" data-act="logdate" data-ref="${esc(x.ref)}" data-id="${esc(e.id)}" title="${esc(localDay(e.at))}: click to change the date">${esc(localDay(e.at).slice(5).replace('-', '/'))}</button>`}<span style="flex:1">${esc(e.text)}</span><button class="addx" data-act="unlog" data-ref="${esc(x.ref)}" data-id="${esc(e.id)}" title="Remove">×</button></li>`).join('')}</ul>${log.length > 3 && !ui.reveal.has(`${x.id}:alllog`) ? `<button class="addx" data-reveal="alllog" data-ref="${esc(x.ref)}">Show all ${log.length}</button>` : ''}` : ''}
      </div>
      ${usesSec(x, p, no)}
      <div class="sec"><div class="h">Answers <span class="spacer"></span><span style="text-transform:none;letter-spacing:0">one experiment, several questions</span></div>
        <div class="chips">
          ${q ? `<span class="lc-chip mono" title="Where it sits">${esc(no.get(q.ref))}</span>` : ''}
          ${also.map((aq) => `<span class="lc-chip mono" title="${esc(aq.title)}">${esc(no.get(aq.ref) ?? '')} <button class="addx" data-act="also" data-ref="${esc(x.ref)}" data-q="${esc(aq.ref)}" title="It doesn't answer this one">×</button></span>`).join('')}
          ${allQs.length > 1 + also.length ? `<select class="tiny" data-act="also-add" data-ref="${esc(x.ref)}" aria-label="Also answers"><option value="">+ Also answers…</option>${allQs.filter((qq) => qq.ref !== q?.ref && !also.some((aq) => aq.ref === qq.ref)).map((qq) => `<option value="${esc(qq.ref)}">${esc(no.get(qq.ref))} ${esc(clip(labelOf(qq), 40))}</option>`).join('')}</select>` : ''}
        </div>
      </div>
      <div class="sec"><div class="chips">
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
    else if (e.rows) {
      const dz = designOf(e)
      body = ui.dz?.editRef === e.ref ? planEditor() : `${dz ? `<div class="tiny lc-muted mono">${runsDone(dz)}/${dz.rows.length} runs filled${dz.vars.length ? ` · varies ${esc(dz.vars.map((v) => v.name).join(', '))}` : ''}</div>` : ''}${gridHtml(e)}
        <div class="chips"><button class="chip-add" data-act="row-add" data-ref="${esc(e.ref)}">+ ${dz ? 'Run' : 'Row'}</button>${dz ? `<button class="chip-add" data-act="dz-edit" data-ref="${esc(e.ref)}">Change the plan</button>` : ''}</div>`
    }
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
        ${e.rows ? (e.design?.vars ? '' : `<button class="lc-btn sm" data-act="edit-table" data-ref="${esc(e.ref)}" title="Replace it with pasted or typed text">Edit as text</button>`) : `<a class="lc-btn sm" href="${esc(url(e.fileId, true))}" download="${esc(e.name)}" title="Download">${icon('download', 'sm')}</a>`}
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
  /**
   * The lab book: every entry across the project's experiments, by day, newest first: what was done (the log) and the
   * results added. Write today's entry (or a backdated one) at the top, against an experiment.
   */
  const dayName = (day) => new Date(`${day}T12:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
  function bookView(p) {
    const no = numbers(p)
    const xs = m.projectExperiments(p.ref).map(({ x }) => x).filter((x) => !m.shelved(x))
    if (!xs.length) return '<div class="start"><div style="font-size:16px;font-weight:600">Nothing to write about yet</div><div class="lc-muted">Add an experiment on the map: its entries and results gather here, by day.</div></div>'
    const pick = ui.bookX && xs.some((x) => x.ref === ui.bookX) ? ui.bookX : (xs.find(isActive) ?? xs.find(isOpen) ?? xs[0]).ref
    const f = ui.bookF && xs.some((x) => x.ref === ui.bookF) ? ui.bookF : ''
    const items = [
      ...xs.flatMap((x) => (x.log ?? []).map((e) => ({ at: e.at, x, e }))),
      ...xs.flatMap((x) => m.evidence(x.ref).filter((ev) => ev.createdAt).map((ev) => ({ at: ev.createdAt, x, ev }))),
    ].filter((it) => !f || it.x.ref === f).sort((a, b) => String(b.at).localeCompare(String(a.at)))
    const days = new Map()
    for (const it of items) { const d = localDay(it.at); if (!days.has(d)) days.set(d, []); days.get(d).push(it) }
    const hhmm = (iso) => { const t = new Date(iso); return Number.isNaN(t.getTime()) ? '' : `${pad(t.getHours())}:${pad(t.getMinutes())}` }
    const chip = (x) => `<button class="xref" data-sel="${esc(x.ref)}" title="${esc(x.title)}"><span class="mono no">${esc(no.get(x.ref) ?? '')}</span> ${esc(labelOf(x))}</button>`
    const opt = (x) => `<option value="${esc(x.ref)}"${x.ref === pick ? ' selected' : ''}>${esc(no.get(x.ref) ?? '')} ${esc(clip(labelOf(x), 50))}${isOpen(x) ? '' : ' (closed)'}</option>`
    return `<div class="book">
      <div class="compose">
        <div class="r"><select data-book="x" aria-label="Experiment">${xs.map(opt).join('')}</select><input type="date" class="ghost mono" data-book="date" value="${esc(ui.bookDate || todayISO())}" max="${todayISO()}" aria-label="Day"></div>
        <textarea class="ghost" rows="2" data-book="text" placeholder="What did you do, see or decide? (Enter to add · Shift+Enter for a new line)" aria-label="Lab book entry"></textarea>
        <div class="r"><span class="tiny lc-muted">Goes in the experiment's log too.</span><span class="spacer"></span><button class="lc-btn sm" data-act="book-add">Add entry</button></div>
      </div>
      <div class="r book-f"><span class="tiny upper lc-muted">${items.length} entries</span><span class="spacer"></span><select class="tiny" data-book="f" aria-label="Show entries of"><option value="">All experiments</option>${xs.map((x) => `<option value="${esc(x.ref)}"${f === x.ref ? ' selected' : ''}>${esc(no.get(x.ref) ?? '')} ${esc(clip(labelOf(x), 40))}</option>`).join('')}</select></div>
      ${[...days].map(([d, its]) => `<section class="day"><h3 class="mono">${esc(dayName(d))}</h3>
        ${its.map((it) => `<div class="ent${it.ev ? ' res-ent' : ''}"><span class="mono tiny lc-muted when">${esc(hhmm(it.at))}</span>${chip(it.x)}<span class="what">${it.ev ? `${icon(it.ev.kind === 'table' ? 'table' : it.ev.kind === 'figure' ? 'image' : 'description', 'sm')} Result added: <b>${esc(it.ev.title || it.ev.name || 'result')}</b>${isImage(it.ev) ? `<img src="${esc(thumb(it.ev.fileId))}" alt="" loading="lazy">` : ''}` : esc(it.e.text)}</span></div>`).join('')}
      </section>`).join('') || '<div class="lc-muted" style="padding:12px">No entries yet. Write the first one above.</div>'}
    </div>`
  }
  /*
   * Materials: what the experiments share. Cards by kind (a number, the name, its version and where it lives, which
   * experiments use it); everything else in its panel.
   */
  const M_ICON = { dataset: 'database', config: 'tune', model: 'neurology', code: 'code', other: 'category' }
  const kindOfM = (mt) => (M_KIND[mt.kind] ? mt.kind : 'other')
  function materialsView(p) {
    const no = numbers(p)
    const mats = m.materials(p.ref)
    const add = ui.newMat ? `<div class="mat-add"><div class="seg" role="group" aria-label="Kind">${Object.entries(M_KIND).map(([k, v]) => `<button class="${ui.newMat === k ? 'on' : ''}" data-act="mat-kind" data-v="${k}">${esc(v)}</button>`).join('')}</div>
      <input class="ghost addx-in" data-add="material" data-ref="${esc(p.ref)}" placeholder="${ui.newMat === 'config' ? 'e.g. Optuna study: lr and layer sweep' : ui.newMat === 'dataset' ? 'e.g. Wikidata5M (entity split)' : 'Name'}… (Enter · Esc)" aria-label="New material">
      ${ui.matFor ? `<div class="tiny lc-muted">It will be marked as used by ${esc(numbers(p).get(ui.matFor) ?? '')}.</div>` : ''}</div>` : ''
    if (!mats.length && !ui.newMat) {
      return `<div class="start"><div style="font-size:16px;font-weight:600">What do your experiments share?</div>
        <div class="lc-muted">Datasets and their metadata, configurations (an Optuna study, hyperparameters), models, code. Add one, then say which experiments use it.</div>
        <div class="chips" style="justify-content:center">${Object.entries(M_KIND).map(([k, v]) => `<button class="chip-add" data-act="new-mat" data-v="${k}">+ ${esc(v)}</button>`).join('')}</div></div>`
    }
    const card = (mt) => {
      const by = m.usedBy(mt)
      return `<div class="mat${ui.sel === mt.ref ? ' sel' : ''}" data-sel="${esc(mt.ref)}" tabindex="0">
        <div class="r"><span class="mono no">${esc(no.get(mt.ref) ?? '')}</span><span class="lc-chip">${esc(M_KIND[kindOfM(mt)])}</span>${mt.version ? `<span class="mono tiny lc-muted">${esc(mt.version)}</span>` : ''}<span class="spacer"></span>${mt.fileId ? `<span class="tiny lc-muted" title="${esc(mt.name)}">${icon('attach_file', 'sm')}</span>` : ''}</div>
        <div class="mat-t">${esc(mt.title)}</div>
        ${mt.source ? `<div class="mono tiny lc-muted mat-src">${esc(mt.source)}</div>` : ''}
        <div class="tiny lc-muted">${by.length ? `used by ${by.map((x) => `<span class="mono">${esc(no.get(x.ref) ?? '')}</span>`).join(', ')}` : 'not used yet'}</div>
      </div>`
    }
    const kinds = Object.keys(M_KIND).filter((k) => mats.some((mt) => kindOfM(mt) === k))
    return `<div class="mats">${add}
      ${kinds.map((k) => `<section><div class="th3">${icon(M_ICON[k], 'sm')} ${esc(M_KIND[k])}s <span class="mono lc-muted">${mats.filter((mt) => kindOfM(mt) === k).length}</span></div>
        <div class="mat-grid">${mats.filter((mt) => kindOfM(mt) === k).map(card).join('')}</div></section>`).join('')}
    </div>`
  }
  /** A small text file's contents (a YAML or JSON config, a datasheet), read once. */
  const texts = new Map()
  const isText = (f) => f.fileId && (f.size ?? 0) <= 65536 && (/^text\/|json|yaml|toml|xml/.test(f.mime ?? '') || /\.(ya?ml|json|toml|cfg|ini|txt|md|csv|tsv|py|sh)$/i.test(f.name ?? ''))
  async function loadText(fileId) {
    if (texts.has(fileId)) return
    texts.set(fileId, null)
    try { texts.set(fileId, (await (await lc.files.blob(fileId)).text()).slice(0, 20000)) } catch { texts.delete(fileId); return }
    if (!busy()) render(); else dirty = true
  }
  function materialPanel(r, no) {
    const by = m.usedBy(r)
    const xs = m.projectExperiments(m.parentRef(r)).map(({ x }) => x).filter((x) => !m.shelved(x) && !by.some((b) => b.ref === x.ref))
    const pairs = metaPairs(r.details)
    if (r.fileId && isText(r) && !texts.has(r.fileId)) setTimeout(() => loadText(r.fileId), 0)
    return `<div class="body">
      <textarea class="ghost title-in one" rows="1" data-field="title" data-ref="${esc(r.ref)}" aria-label="Name">${esc(r.title)}</textarea>
      <div class="seg" role="group" aria-label="Kind">${Object.entries(M_KIND).map(([k, v]) => `<button class="${kindOfM(r) === k ? 'on' : ''}" data-act="set" data-k="kind" data-v="${k}" data-ref="${esc(r.ref)}">${esc(v)}</button>`).join('')}</div>
      <div class="f"><label>Version</label><textarea class="ghost one" rows="1" data-field="version" data-ref="${esc(r.ref)}" placeholder="e.g. v2.1, 2026-11 snapshot, commit a1b2c3d">${esc(r.version ?? '')}</textarea></div>
      <div class="f"><label>Where it lives</label><textarea class="ghost one mono" rows="1" data-field="source" data-ref="${esc(r.ref)}" placeholder="A path or URL, e.g. $DATA_DIR/wikidata5m or configs/optuna.yaml">${esc(r.source ?? '')}</textarea></div>
      <div class="f"><label>Metadata <span style="text-transform:none;letter-spacing:0">one per line · key: value</span></label><textarea class="ghost mono meta-in" rows="4" data-field="details" data-ref="${esc(r.ref)}" placeholder="${r.kind === 'config' ? 'sampler: TPE&#10;n_trials: 100&#10;lr: loguniform(1e-5, 1e-2)&#10;direction: maximize' : r.kind === 'dataset' ? 'size: 4.8M entities&#10;split: 90/5/5&#10;licence: CC BY 4.0&#10;preprocessing: lower-cased, deduplicated' : 'key: value'}">${esc(r.details ?? '')}</textarea>
        ${pairs.length > 1 && pairs.some(([k]) => k) ? `<table class="tbl kv">${pairs.map(([k, v]) => `<tr><th>${esc(k)}</th><td class="mono">${esc(v)}</td></tr>`).join('')}</table>` : ''}</div>
      <div class="sec"><div class="h">File <span class="spacer"></span><span style="text-transform:none;letter-spacing:0">a config, datasheet or schema</span></div>
        ${r.fileId ? `<div class="file">${icon('description', 'sm')}<a class="mono tiny" href="${esc(url(r.fileId, true))}" download="${esc(r.name)}">${esc(r.name)}</a><span class="tiny lc-muted">${esc(bytes(r.size))}</span><span class="spacer"></span><label class="chip-add">Replace<input type="file" data-mupload="${esc(r.ref)}" hidden></label><button class="addx" data-act="mat-detach" data-ref="${esc(r.ref)}" title="Remove the file">×</button></div>
          ${isText(r) ? (texts.get(r.fileId) == null ? '<div class="tiny lc-muted">Loading…</div>' : `<pre class="mat-pre">${esc(texts.get(r.fileId))}</pre>`) : ''}`
          : `<label class="chip-add">+ Attach a file<input type="file" data-mupload="${esc(r.ref)}" hidden></label>`}
      </div>
      <div class="sec"><div class="h">Used by <span class="spacer"></span><span class="mono">${by.length || ''}</span></div>
        ${by.map((x) => `<div class="prow" data-sel="${esc(x.ref)}" style="grid-template-columns:60px 1fr auto;padding:5px 0"><span class="mono no">${esc(no.get(x.ref) ?? '')}</span><span>${esc(labelOf(x))}</span><button class="addx" data-act="uses" data-ref="${esc(x.ref)}" data-m="${esc(r.ref)}" title="It doesn't use this">×</button></div>`).join('')}
        ${xs.length ? `<select class="tiny" data-act="usedby-add" data-ref="${esc(r.ref)}" aria-label="Used by"><option value="">+ Used by…</option>${xs.map((x) => `<option value="${esc(x.ref)}">${esc(no.get(x.ref) ?? '')} ${esc(clip(labelOf(x), 50))}</option>`).join('')}</select>` : ''}
      </div>
      <div class="sec"><div class="chips"><span class="spacer"></span><button class="lc-btn sm danger" data-act="delete" data-ref="${esc(r.ref)}">Delete material</button></div></div>
    </div>`
  }
  function projectView(p) {
    const i = projects().findIndex((x) => x.id === p.id)
    const d = p.due ? due(p.due) : null
    const planRef = m.planOf(p)
    const plan = planRef ? rec(planRef) : null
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
          <div class="ph">${icon(view === 'map' ? 'account_tree' : view === 'book' ? 'menu_book' : view === 'materials' ? 'inventory_2' : 'table_rows', 'lc-ok')}<h2>${view === 'map' ? 'Cascading research diagram' : view === 'book' ? 'Lab book' : view === 'materials' ? 'Materials' : 'Research table'}</h2>
            <div class="seg" role="group" aria-label="View"><button class="${view === 'map' ? 'on' : ''}" aria-pressed="${view === 'map'}" data-act="view" data-v="map" title="The research as a top-down diagram: aim, questions, experiments">${icon('account_tree', 'sm')}Map</button><button class="${view === 'cascade' || view === 'split' ? 'on' : ''}" aria-pressed="${view === 'cascade' || view === 'split'}" data-act="view" data-v="${view === 'split' ? 'split' : 'cascade'}" title="Everything as rows you can edit in place">${icon('table_rows', 'sm')}Table</button><button class="${view === 'book' ? 'on' : ''}" aria-pressed="${view === 'book'}" data-act="view" data-v="book" title="What you did and found, by day">${icon('menu_book', 'sm')}Lab book</button><button class="${view === 'materials' ? 'on' : ''}" aria-pressed="${view === 'materials'}" data-act="view" data-v="materials" title="Datasets, configurations, models and code the experiments share">${icon('inventory_2', 'sm')}Materials</button></div>
            ${view === 'cascade' || view === 'split' ? `<div class="seg" role="group" aria-label="Table layout"><button class="${view === 'cascade' ? 'on' : ''}" aria-pressed="${view === 'cascade'}" data-act="view" data-v="cascade" title="One table, sub-questions and experiments indented under their question">Cascade</button><button class="${view === 'split' ? 'on' : ''}" aria-pressed="${view === 'split'}" data-act="view" data-v="split" title="A table of questions and a table of experiments">Decomposed</button></div>` : ''}
            <span class="spacer"></span>
            ${view === 'materials' ? '<button class="lc-btn sm" data-act="new-mat">+ Material</button>' : ''}
            ${view === 'map' ? `<div class="seg" role="group" aria-label="Direction"><button class="${MAPDIR.side ? '' : 'on'}" aria-pressed="${!MAPDIR.side}" data-act="map-dir" data-v="down" title="Project on top, widening downwards">${icon('south', 'sm')}Top-down</button><button class="${MAPDIR.side ? 'on' : ''}" aria-pressed="${MAPDIR.side}" data-act="map-dir" data-v="side" title="Project on the left, widening to the right">${icon('east', 'sm')}Sideways</button></div>` : ''}
            ${view !== 'book' && view !== 'materials' ? (() => { const all = m.live(m.allQuestions(p.ref)).flatMap((q) => [q, ...m.live(m.experiments(q.ref))]); const any = all.some((r) => isExp(r.ref)); return `<button class="lc-btn sm" data-act="${any ? 'collapse-all' : 'expand-all'}" title="${any ? 'Close every item\'s details' : 'Open every item\'s details'}">${icon(any ? 'unfold_less' : 'unfold_more', 'sm')} ${any ? 'Collapse all' : 'Expand all'}</button>` })() : ''}
            ${view === 'map' ? `<button class="lc-btn sm${ui.showEv ? ' btn-on' : ''}" data-act="toggle-ev" title="Show each experiment's figures and files">${icon('image', 'sm')} Evidence</button>` : ''}
            ${view !== 'book' && view !== 'materials' ? '<button class="lc-btn sm" data-act="add-q">+ RQ</button>' : ''}
          </div>
          ${view === 'book' ? `<div class="board">${bookView(p)}</div>` : view === 'materials' ? `<div class="board">${materialsView(p)}</div>` : view === 'map' || !m.live(m.questions(p.ref)).length ? `<div class="canvas board">${mapView(p)}</div>` : `<div class="board tview">${tableView(p)}</div>`}
          ${view !== 'book' && view !== 'materials' ? archivedList(p) : ''}
        </section>
        ${side}
      </div>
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
  /*
   * Where everything is scrolled, kept across a redraw: the page (and whatever scrolls around this one, inside or
   * outside a shadow root), and the panes inside it (the side panel, the map, wide tables), matched by kind and place.
   * Without it, a click (a toggle, a status) put you back at the top.
   */
  const PANES = '.side, .board, .canvas, .tbl-wrap, .mat-pre, .tbl-scroll'
  function keepScroll() {
    const outer = []
    for (let n = el.parentElement ?? el.getRootNode?.()?.host; n; n = n.parentElement ?? n.getRootNode?.()?.host) if (n.scrollTop || n.scrollLeft) outer.push([n, n.scrollTop, n.scrollLeft])
    const se = globalThis.document?.scrollingElement
    if (se) outer.push([se, se.scrollTop, se.scrollLeft])
    const inner = [...el.querySelectorAll(PANES)].map((n, i) => [paneKey(n, i), n.scrollTop, n.scrollLeft]).filter(([, t, l]) => t || l)
    const h = el.offsetHeight
    if (h) el.style.minHeight = `${h}px` // the page keeps its height while it is redrawn, so nothing is clamped
    return () => {
      const now = new Map([...el.querySelectorAll(PANES)].map((n, i) => [paneKey(n, i), n]))
      for (const [k, t, l] of inner) { const n = now.get(k); if (n) { n.scrollTop = t; n.scrollLeft = l } }
      for (const [n, t, l] of outer) { if (n.scrollTop !== t) n.scrollTop = t; if (n.scrollLeft !== l) n.scrollLeft = l }
      el.style.minHeight = ''
    }
  }
  const paneKey = (n, i) => `${n.className}|${n.closest('[data-ref]')?.dataset.ref ?? ''}|${n.querySelector?.('[data-ref]')?.dataset.ref ?? i}`
  function render() {
    const back = keepScroll()
    try { draw() } finally { back() }
  }
  function draw() {
    dirty = false
    const p = project()
    if (ui.sel && !rec(ui.sel)) { ui.sel = null; ui.draft = null }
    try { el.innerHTML = p ? projectView(p) : overview() } catch (e) { el.innerHTML = `<p class="lc-danger">${esc(e.message)}</p>` }
    for (const box of el.querySelectorAll('[data-csv]')) loadCsv(box.dataset.csv)
    const board = el.querySelector('.canvas.board')
    if (board) {
      // the map is laid out for the width it has: draw again once if that changed
      const w = board.clientWidth - 32
      if (w > 200 && Math.abs(w - ui.cw) > 8) { ui.cw = w; el.innerHTML = projectView(project()); for (const box of el.querySelectorAll('[data-csv]')) loadCsv(box.dataset.csv) }
      placeMap()
    }
    const fitAll = () => { for (const t of el.querySelectorAll('.side .f textarea, textarea.cellta')) fit(t) }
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
    if (t.dataset?.tcell) {
      const text = e.clipboardData?.getData('text/plain') ?? ''
      if (!/[\t\n]/.test(text.trim())) return // one value: the box takes it
      e.preventDefault()
      const grid = text.replace(/\r/g, '').replace(/\n$/, '').split('\n').map((l) => l.split('\t'))
      const [i, j] = t.dataset.tcell.split(',').map(Number)
      m.pasteTable(rec(t.dataset.ref), i, j, grid); render()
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
    if (t.dataset.sel) { ui.sel = ui.sel === t.dataset.sel && (t.classList.contains('cnode') || t.classList.contains('rowno')) ? null : t.dataset.sel; ui.draft = null; ui.menu = null; render(); focusCard(ui.sel); return }
    if (t.dataset.reveal) { const r = rec(t.dataset.ref); ui.reveal.add(`${r.id}:${t.dataset.reveal}`); render(); focusSoon(`[data-field="${t.dataset.reveal}"][data-ref="${CSS.escape(r.ref)}"]`); return }
    const act = t.dataset.act
    const r = rec(t.dataset.ref)
    try {
      if (act === 'new-project') { ui.newProject = true; render(); focusSoon('[data-add="project"]') }
      else if (act === 'add-q') { ui.addingQ = true; render(); focusSoon(`.board [data-add="question"][data-ref="${CSS.escape(project()?.ref ?? '')}"]`) }
      else if (act === 'map-dir') { MAPDIR.side = t.dataset.v === 'side'; render() }
      else if (act === 'view') {
        const v = t.dataset.v
        if (v === view) return
        const s = rec(ui.sel)
        lc.ui.navigate(href({ p: project()?.id, s: s && s.type !== T.project ? s.id : '', ...vq(v) }))
      }
      else if (act === 'menu') { ui.menu = ui.menu === t.dataset.ref ? null : t.dataset.ref; render(); focusSoon('.qmenu button') }
      else if (act === 'add-sub') startAdd('sub', t.dataset.ref)
      else if (act === 'also' && r) { m.toggleAlso(r, t.dataset.q); render() }
      else if (act === 'add-x') startAdd('x', t.dataset.ref)
      else if (act === 'toggle-ev') { ui.showEv = !ui.showEv; render() }
      else if (act === 'dz-new' && r) { ui.dz = { ref: r.ref, editRef: null, title: '', vars: '', measures: '', mode: 'grid' }; render(); focusSoon('[data-dz="vars"]') }
      else if (act === 'dz-edit' && r?.design?.vars) {
        const dz = r.design
        ui.dz = { ref: m.parentRef(r), editRef: r.ref, vars: dz.vars.map((v) => `${v.name}: ${v.values.join(', ')}`).join('\n'), measures: (dz.measures ?? []).join('\n'), mode: dz.mode }
        render(); focusSoon('[data-dz="vars"]')
      }
      else if (act === 'dz-mode' && ui.dz) { ui.dz.mode = t.dataset.v; render() }
      else if (act === 'dz-cancel') { ui.dz = null; render() }
      else if (act === 'dz-make' && r && ui.dz) {
        const vars = parseVars(ui.dz.vars)
        if (!vars.length) { lc.ui.toast('Add what varies first: one per line, name: values'); return }
        const plan = { vars, measures: parseMeasures(ui.dz.measures), mode: ui.dz.mode }
        if (ui.dz.editRef) m.replan(r, plan); else m.addPlanTable(r, { ...plan, title: ui.dz.title })
        ui.dz = null; render()
      }
      else if (act === 'row-add' && r) { m.addRow(r); render(); focusSoon(`[data-ref="${CSS.escape(r.ref)}"][data-tcell]`) }
      else if (act === 'row-rm' && r) { m.removeRow(r, Number(t.dataset.i)); render() }
      else if (act === 'tog' && r) { if (expanded.has(r.ref)) expanded.delete(r.ref); else expanded.add(r.ref); saveOpen(); render() }
      else if (act === 'expand-all' || act === 'collapse-all') {
        const all = m.live(m.allQuestions(project().ref)).flatMap((q) => [q, ...m.live(m.experiments(q.ref))])
        for (const x of all) { if (act === 'expand-all') expanded.add(x.ref); else expanded.delete(x.ref) }
        saveOpen(); render()
      }
      else if (act === 'book-add') addBookEntry()
      else if (act === 'new-mat') { ui.newMat = t.dataset.v || 'dataset'; ui.matFor = null; render(); focusSoon('[data-add="material"]') }
      else if (act === 'new-mat-for' && r) { ui.matFor = r.ref; ui.newMat = 'dataset'; lc.ui.navigate(href({ p: project().id, v: 'materials' })) }
      else if (act === 'mat-kind') { ui.newMat = t.dataset.v; render(); focusSoon('[data-add="material"]') }
      else if (act === 'uses' && r) { m.toggleUses(r, t.dataset.m); render() }
      else if (act === 'mat-detach' && r) { await m.detachFile(r); render() }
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
  const focusCard = (ref) => { if (ref) focusSoon(`.board :is(.cnode, .rowno)[data-sel="${CSS.escape(ref)}"]`) }
  const onKey = (e) => {
    const t = e.target
    if (e.key === 'Escape' && ui.draft) { ui.draft = null; render(); return }
    if (e.key === 'Escape') {
      const back = ui.addingX ?? ui.addingSub ?? ui.menu
      if (ui.logDate) { e.preventDefault(); ui.logDate = null; render(); return }
      if (ui.newMat) { e.preventDefault(); ui.newMat = null; ui.matFor = null; render(); return }
      if (ui.addingX || ui.addingQ || ui.addingSub || ui.newProject || ui.menu) { e.preventDefault(); ui.addingX = null; ui.addingQ = false; ui.addingSub = null; ui.newProject = false; ui.menu = null; render(); focusCard(back); return }
      if (ui.sel) { ui.sel = null; render(); return }
    }
    // on a card of the map: E adds an experiment, S a sub-question; arrows move between cards
    const card = (t.classList?.contains('cnode') || t.classList?.contains('rowno')) && t.closest?.('.board') ? t : null
    if (card && !e.metaKey && !e.ctrlKey && !e.altKey) {
      const r = rec(card.dataset.sel)
      const k = e.key.toLowerCase()
      if (r?.type === T.question && (k === 'e' || k === 's')) { e.preventDefault(); ui.sel = r.ref; startAdd(k === 'e' ? 'x' : 'sub', r.ref); return }
      if (['arrowdown', 'arrowup', 'arrowleft', 'arrowright'].includes(k)) {
        let next = null
        if (card.classList.contains('rowno')) {
          const rows = [...el.querySelectorAll('.board .rowno[data-sel]')]
          if (k === 'arrowdown' || k === 'arrowup') next = rows[rows.indexOf(card) + (k === 'arrowdown' ? 1 : -1)]
        } else {
          // the diagram: up to the parent, down to the first child, left / right along the row
          const id = card.dataset.id
          const pick = (ref) => (ref ? el.querySelector(`.cmap .cnode[data-sel="${CSS.escape(ref)}"]:not(.aim)`) : null)
          // sideways, the axes swap: left to the parent, right to the first child, up / down along the column
          const [toParent, toChild, prev] = MAPDIR.side ? ['arrowleft', 'arrowright', 'arrowup'] : ['arrowup', 'arrowdown', 'arrowleft']
          if (k === toParent) next = pick(mapEdges.find(([, b]) => b === id)?.[0])
          else if (k === toChild) next = pick(mapEdges.find(([a2, b]) => a2 === id && !b.includes(':'))?.[1])
          else {
            const pos = (n) => (MAPDIR.side ? n.offsetTop : Number(n.dataset.l))
            const row = [...el.querySelectorAll(`.cmap .cnode[data-sel][data-row="${card.dataset.row}"]`)].sort((x, y) => pos(x) - pos(y))
            next = row[row.indexOf(card) + (k === prev ? -1 : 1)]
          }
        }
        if (next) { e.preventDefault(); ui.sel = next.dataset.sel; ui.menu = null; render(); focusCard(ui.sel) }
        return
      }
    }
    if (e.key !== 'Enter' || e.isComposing) return
    if (t.dataset?.book === 'text' && !e.shiftKey) { e.preventDefault(); addBookEntry(); return }
    if (t.classList?.contains('one') && !e.shiftKey) { e.preventDefault(); t.blur(); return }
    if (!t.dataset?.add) { if (t.dataset?.sel && t.classList.contains('cnode')) { ui.sel = t.dataset.sel; render() } return }
    if (t.tagName === 'TEXTAREA' && e.shiftKey) return
    e.preventDefault()
    const v = t.value.trim()
    if (!v) return
    try {
      const kind = t.dataset.add
      if (kind === 'material') {
        const mt = m.addMaterial(t.dataset.ref, { title: v, kind: ui.newMat || 'dataset' })
        const forX = ui.matFor ? rec(ui.matFor) : null
        if (forX) m.toggleUses(forX, mt.ref)
        ui.newMat = null; ui.matFor = null; ui.sel = mt.ref; render(); focusSoon('[data-field="details"]'); return
      }
      if (kind === 'project') { const p = m.addProject(v); ui.newProject = false; lc.ui.navigate(href({ p: p.id })); return }
      if (kind === 'question') {
        const q = m.addQuestion(t.dataset.ref, v)
        const fromPanel = !!t.closest('.side')
        ui.addingQ = false; ui.addingSub = null
        if (fromPanel) { render(); focusSoon('.side [data-add="question"]'); return } // keep adding sub-questions
        ui.sel = q.ref
        render(); focusCard(q.ref); return
      }
      if (kind === 'experiment') {
        const x = m.addExperiment(t.dataset.ref, v); ui.addingX = null
        if (t.closest('.side')) { render(); focusSoon('.side [data-add="experiment"]'); return } // keep adding from the question's panel
        ui.sel = x.ref; render(); focusCard(x.ref); return
      }
      if (kind === 'log') m.addLog(rec(t.dataset.ref), v)
      render()
      if (kind === 'log') focusSoon(`[data-add="${kind}"]`)
    } catch (err) { fail(err) }
  }
  function addBookEntry() {
    const box = el.querySelector('[data-book="text"]')
    const x = rec(el.querySelector('[data-book="x"]')?.value)
    const text = box?.value.trim()
    if (!x || !text) { box?.focus(); return }
    const day = el.querySelector('[data-book="date"]')?.value || todayISO()
    m.addLog(x, text, day === todayISO() ? null : `${day}T12:00:00`)
    ui.bookX = x.ref; ui.bookDate = day === todayISO() ? '' : day
    render(); focusSoon('[data-book="text"]')
  }
  const onChange = (e) => {
    const t = e.target
    if (t.dataset?.book === 'x') { ui.bookX = t.value; return }
    if (t.dataset?.book === 'date') { ui.bookDate = t.value; return }
    if (t.dataset?.book === 'f') { ui.bookF = t.value; render(); return }
    try {
      if (t.dataset?.upload) { upload(t.dataset.upload, t.files); return }
      if (t.dataset?.mupload) { const mt = rec(t.dataset.mupload); if (mt && t.files?.[0]) m.attachFile(mt, t.files[0]).then(() => render(), fail); return }
      if (t.dataset?.act === 'tfilter') { ui.tfilter = t.value; render(); return }
      if (t.dataset?.logdate) { const x = rec(t.dataset.ref); if (x && t.value) m.editLog(x, t.dataset.logdate, { date: t.value }); ui.logDate = null; dirty = true; return }
      const r = rec(t.dataset?.ref)
      if (!r) return
      if (t.dataset.tcell) { const [i, j] = t.dataset.tcell.split(',').map(Number); m.setTableCell(r, i, j, t.value); dirty = true }
      else if (t.dataset.field) { m.update(r, { [t.dataset.field]: t.value }); dirty = true }
      else if (t.dataset.act === 'plan') { m.setPlan(r, t.value || null); dirty = true }
      else if (t.dataset.act === 'move') { m.reparent(r, t.value); dirty = true }
      else if (t.dataset.act === 'also-add' && t.value) { m.toggleAlso(r, t.value); render() }
      else if (t.dataset.act === 'link-x' && t.value) { m.toggleAlso(rec(t.value), r.ref); render() }
      else if (t.dataset.act === 'uses-add' && t.value) { m.toggleUses(r, t.value); render() }
      else if (t.dataset.act === 'usedby-add' && t.value) { m.toggleUses(rec(t.value), r.ref); render() }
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
  el.addEventListener('input', (e) => { if (e.target.tagName === 'TEXTAREA' && (e.target.closest('.side .f') || e.target.classList.contains('cellta'))) fit(e.target) })
  // a wider or narrower page: lay the map out again
  let lastW = el.clientWidth
  const ro = globalThis.ResizeObserver ? new ResizeObserver(() => { const w = el.clientWidth; if (Math.abs(w - lastW) > 8) { lastW = w; if (el.querySelector('.cmap')) soon() } }) : null
  ro?.observe(el)
  el.addEventListener('toggle', (e) => { if (e.target.tagName === 'DETAILS') for (const t of e.target.querySelectorAll('textarea')) fit(t) }, true)
  el.addEventListener('paste', onPaste)
  el.addEventListener('focusout', onFocusOut)
  for (const ev of ['dragover', 'dragleave', 'drop']) el.addEventListener(ev, onDrag)
  const off = lc.on('record.changed', soon)
  render()
  return () => { off?.(); ro?.disconnect() }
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
