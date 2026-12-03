// The paper's page (/m/paper) and its Today card, in the Research lab's visual language. Four views of one paper:
//
//   Story      the spine, top-down: the problem, the gaps prior work leaves (with what it cites), the paper's own
//              questions with their one-sentence answers, the claims that answer each, and the lab questions each
//              draws on; the story's checks on the right (a gap no question closes, a question nothing answers…).
//   Argument   the outline (sections → claims) on the left, the selected claim in the middle (its statement, the lab
//              results it rests on as thumbnails, its strength and status, reviewer objections), and the risks on
//              the right (gaps, contradictions, wording too strong, stale or deleted evidence, open objections).
//   Exhibits   lab figures and tables dragged into the main text or the appendix; numbered Fig. 1, Tab. 1 as LaTeX
//              would, against the main-text budget.
//   Timeline   the strategy plan's milestones (writing → submission) against the due dates of the experiments the
//              paper still needs.
//
// Questions, in order (docs/DESIGN.md): is the argument defensible today? what is weak or missing, and what has to
// be run before the writing date? Plain DOM, events delegated, as the lab's page.
import { makeModel, P_STATUS, S_KIND, ROLES, STRENGTH, C_STATUS, O_STATUS, NEEDS_EVIDENCE, LAB, T, G_KIND, Q_ROLE, Q_STATUS, todayISO, daysTo, changedSince } from './model.js'
import { skeleton } from './export.js'

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const PAGE = '/m/paper'
const href = (q) => `${PAGE}?${new URLSearchParams(Object.entries(q).filter(([, v]) => v)).toString()}`
const icon = (name, cls = '') => `<span class="lc-icon ${cls}">${name}</span>`
const md = (date) => String(date).slice(5, 10).replace('-', '/')
function due(date, today = todayISO()) {
  const n = daysTo(date, today)
  if (n === null) return null
  return { text: n < 0 ? `${-n}d late` : n === 0 ? 'today' : `in ${n}d`, cls: n < 0 ? 'lc-danger' : n <= 7 ? 'lc-warn' : 'lc-muted', md: md(date) }
}
const C_GLYPH = { draft: '·', backed: '✔', weak: '~', contested: '⚠', cut: '✗' }
const cStatus = (c) => `<span class="st st-${esc(c.status)}" title="${esc(C_STATUS[c.status] ?? c.status)}">${C_GLYPH[c.status] ?? ''} ${esc(C_STATUS[c.status] ?? c.status)}</span>`
const OUT_GLYPH = { supports: '<span class="lc-ok" title="Outcome: supports">✓</span>', refutes: '<span class="lc-danger" title="Outcome: refutes">✗</span>', inconclusive: '<span class="lc-warn" title="Outcome: inconclusive">~</span>' }
const RISK = {
  story: ['auto_stories', 'Story'],
  gap: ['help', 'No evidence'], pending: ['hourglass_top', 'Contradicted (pending)'], weak: ['trending_down', 'Weak backing'], contradicted: ['compare_arrows', 'Contradicted'], wording: ['format_size', 'Wording too strong'],
  ci: ['format_size', 'Wording too strong'], stale: ['update', 'Changed since linked'], broken: ['link_off', 'Deleted evidence'], needs: ['science', 'Needs an experiment'],
  late: ['event_busy', 'Not due before writing'], objection: ['forum', 'Open objections'], contribution: ['flag', 'Contribution unsupported'], venue: ['checklist', 'Venue checklist'],
  budget: ['photo_library', 'Exhibit budget'], exhibit: ['image_not_supported', 'Exhibits'],
}
const LINK_NAME = { supports: 'Supports', contradicts: 'Contradicts', blocks: 'Needs' }

export const STYLES = `
:host { display: block; }
.pp [hidden] { display: none !important; }
.pp { display: flex; flex-direction: column; gap: 12px; font-size: 13px; }
.pp .ghost { background: transparent; border: 1px solid transparent; color: var(--text); font: inherit; padding: 2px 4px; border-radius: 2px; min-width: 0; }
.pp .ghost:hover { border-color: var(--border); }
.pp .ghost:focus { border-color: var(--accent); outline: none; background: var(--surface); }
.pp textarea.ghost { resize: vertical; width: 100%; box-sizing: border-box; min-height: 44px; }
.pp .mono { font-family: var(--mono, 'JetBrains Mono', ui-monospace, monospace); }
.pp .tiny { font-size: 11px; }
.pp .spacer { flex: 1; }
.pp .tabs { display: flex; gap: 2px; border-bottom: 1px solid var(--border); margin: -4px 0 0; overflow-x: auto; }
.pp .tab { display: inline-flex; align-items: center; gap: 6px; padding: 8px 12px; border: 0; border-bottom: 2px solid transparent; background: none; color: var(--muted); cursor: pointer; white-space: nowrap; font: inherit; font-size: 14px; }
.pp .tab:hover { color: var(--text); } .pp .tab.on { color: var(--text); border-bottom-color: var(--accent); } .pp .tab.add { color: var(--accent); }
.pp .tab input { width: 240px; }
.pp .hd { display: flex; flex-direction: column; gap: 6px; padding-bottom: 10px; border-bottom: 1px solid var(--border); }
.pp .hd .row1 { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.pp .hd h1 { margin: 0; font-size: 18px; font-weight: 700; white-space: nowrap; }
.pp .hd .title-in { font-size: 18px; font-weight: 700; flex: 0 1 480px; }
.pp .hd select { width: auto; }
.pp .line { display: grid; grid-template-columns: 96px minmax(0, 1fr); align-items: center; gap: 6px; font-size: 14px; }
.pp .line b { font-size: 12px; }
.pp .line input { width: 100%; box-sizing: border-box; font-size: 14px; }
.pp .meta { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; color: var(--muted); font-size: 12px; }
.pp .strip { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 12px; }
.pp .strip .lbl { color: var(--muted); text-transform: uppercase; letter-spacing: .06em; font-size: 11px; }
.pp .cchip { border: 1px solid var(--border); border-radius: 2px; padding: 2px 8px; background: var(--surface); cursor: pointer; font: inherit; font-size: 12px; color: var(--text); display: inline-flex; gap: 6px; align-items: center; }
.pp .cchip:hover { border-color: var(--muted); }
.pp .cchip.st-backed { border-color: color-mix(in srgb, var(--accent) 55%, var(--border)); }
.pp .cchip.st-contested, .pp .cchip.st-weak { border-color: color-mix(in srgb, var(--warn) 55%, var(--border)); }
.pp .cchip.risky { border-color: color-mix(in srgb, var(--danger) 55%, var(--border)); }
.pp .ph { display: flex; align-items: center; gap: 8px; padding: 8px 12px; border-bottom: 1px solid var(--border); }
.pp .ph h2 { margin: 0; font-size: 13px; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; }
.pp .seg { display: inline-flex; border: 1px solid var(--border); border-radius: 2px; overflow: hidden; }
.pp .seg button { border: 0; border-right: 1px solid var(--border); background: transparent; color: var(--muted); padding: 4px 10px; font-size: 12px; cursor: pointer; font-family: inherit; }
.pp .seg button:last-child { border-right: 0; }
.pp .seg button.on { background: color-mix(in srgb, var(--accent) 16%, transparent); color: var(--text); }
.pp .arg { display: grid; grid-template-columns: 300px minmax(0, 1fr) 320px; gap: 12px; align-items: start; }
.pp .outline { display: flex; flex-direction: column; }
.pp .sechd { display: flex; align-items: center; gap: 6px; padding: 8px 10px 4px; font-size: 11px; text-transform: uppercase; letter-spacing: .06em; color: var(--muted); border-top: 1px solid var(--border); }
.pp .sechd:first-child { border-top: 0; }
.pp .sechd input { font-size: 11px; text-transform: uppercase; letter-spacing: .06em; flex: 1; color: var(--text); font-weight: 600; }
.pp .no { font-size: 11px; color: var(--info); white-space: nowrap; font-family: var(--mono, monospace); }
.pp .crow { display: grid; grid-template-columns: 44px minmax(0, 1fr) auto; gap: 6px; align-items: center; padding: 5px 10px; cursor: pointer; border-left: 3px solid transparent; }
.pp .crow:hover { background: var(--surface-2); }
.pp .crow.sel { background: color-mix(in srgb, var(--info) 14%, var(--surface)); border-left-color: var(--info); }
.pp .crow .nm { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pp .crow.st-cut { opacity: .55; } .pp .crow.st-cut .nm { text-decoration: line-through; }
.pp .crow .warnd { color: var(--warn); font-size: 12px; }
.pp .role { font-size: 10.5px; color: var(--muted); border: 1px solid var(--border); border-radius: 2px; padding: 0 4px; white-space: nowrap; }
.pp .role.r-contribution { color: var(--accent); border-color: color-mix(in srgb, var(--accent) 50%, var(--border)); }
.pp .role.r-main { color: var(--info); border-color: color-mix(in srgb, var(--info) 50%, var(--border)); }
.pp .st { font-size: 11px; white-space: nowrap; color: var(--muted); }
.pp span.st-backed { color: var(--accent); } .pp span.st-contested, .pp span.st-weak { color: var(--warn); } .pp span.st-cut { color: var(--muted); }
.pp .addx { border: 0; background: transparent; color: var(--muted); font-size: 12px; cursor: pointer; padding: 4px 10px; text-align: left; font-family: inherit; }
.pp .addx:hover { color: var(--accent); }
.pp .addin { margin: 2px 10px 6px; font-size: 12.5px; width: calc(100% - 20px); box-sizing: border-box; }
.pp .card { display: flex; flex-direction: column; }
.pp .card .body { padding: 12px 14px; display: flex; flex-direction: column; gap: 12px; }
.pp .stmt { font-size: 16px; line-height: 1.45; min-height: 64px; font-family: inherit; }
.pp .badges { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.pp .badges select { width: auto; font-size: 12px; }
.pp .f { display: flex; flex-direction: column; gap: 3px; }
.pp .f > label { font-size: 11px; color: var(--muted); text-transform: uppercase; letter-spacing: .06em; }
.pp .f input.ghost, .pp .f select { width: 100%; box-sizing: border-box; }
.pp .two { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.pp .banner { border: 1px solid color-mix(in srgb, var(--warn) 55%, var(--border)); background: color-mix(in srgb, var(--warn) 10%, var(--surface)); padding: 6px 10px; display: flex; gap: 8px; align-items: center; font-size: 12.5px; }
.pp .banner.ok { border-color: color-mix(in srgb, var(--accent) 50%, var(--border)); background: color-mix(in srgb, var(--accent) 8%, var(--surface)); }
.pp .sec { display: flex; flex-direction: column; gap: 6px; border-top: 1px solid var(--border); padding-top: 10px; }
.pp .sec > .h { display: flex; align-items: center; gap: 8px; font-size: 11px; color: var(--muted); text-transform: uppercase; letter-spacing: .06em; }
.pp .evrow { display: grid; grid-template-columns: 64px minmax(0, 1fr) auto; gap: 8px; align-items: center; border: 1px solid var(--border); padding: 4px; background: var(--surface); }
.pp .evrow.p-contradicts { border-color: color-mix(in srgb, var(--danger) 45%, var(--border)); }
.pp .evrow.p-blocks { border-style: dashed; }
.pp .evrow.broken { opacity: .7; border-color: var(--danger); }
.pp .th { width: 64px; height: 44px; background: var(--surface-2); border: 1px solid var(--border); display: flex; align-items: center; justify-content: center; overflow: hidden; color: var(--muted); font-size: 10px; }
.pp .th img { width: 100%; height: 100%; object-fit: cover; background: #fff; }
.pp .evrow .t { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.pp .evrow .t .nm { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pp .evrow .t .sub { font-size: 11.5px; color: var(--muted); display: flex; gap: 6px; flex-wrap: wrap; }
.pp .cav { color: var(--warn); }
.pp .evrow .note { font-size: 12px; color: var(--muted); padding: 0 2px; }
.pp .evrow .note:focus { color: var(--text); }
.pp .stale { color: var(--warn); font-size: 11px; border: 1px solid color-mix(in srgb, var(--warn) 55%, var(--border)); border-radius: 2px; padding: 0 4px; }
.pp .x { border: 0; background: transparent; color: var(--muted); cursor: pointer; font-size: 14px; padding: 2px 6px; }
.pp .x:hover { color: var(--danger); }
.pp .pick { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
.pp .pick select { flex: 1; min-width: 200px; font-size: 12.5px; }
.pp .obj { border: 1px solid var(--border); padding: 6px 8px; display: flex; flex-direction: column; gap: 4px; }
.pp .obj.st-open { border-left: 3px solid var(--warn); } .pp .obj.st-answered { border-left: 3px solid var(--accent); } .pp .obj.st-conceded { border-left: 3px solid var(--muted); }
.pp .obj .r { display: flex; gap: 6px; align-items: center; }
.pp .obj .r input { flex: 1; font-weight: 600; }
.pp .obj select { width: auto; font-size: 12px; }
.pp .risks .grp { padding: 6px 12px 2px; font-size: 11px; text-transform: uppercase; letter-spacing: .06em; color: var(--muted); display: flex; gap: 6px; align-items: center; }
.pp .rk { display: grid; grid-template-columns: 50px minmax(0, 1fr) auto; gap: 6px; padding: 4px 12px; cursor: pointer; align-items: start; font-size: 12.5px; }
.pp .rk:hover { background: var(--surface-2); }
.pp .rk .lc-btn { padding: 0 6px; font-size: 11px; }
.pp .none { padding: 12px; color: var(--muted); }
.pp .ok-all { padding: 12px; color: var(--accent); }
.pp .board { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; align-items: start; }
.pp .zone { min-height: 160px; display: flex; flex-direction: column; gap: 8px; padding: 10px; }
.pp .zone.over { outline: 2px dashed var(--accent); outline-offset: -4px; }
.pp .ex { border: 1px solid var(--border); background: var(--surface); display: grid; grid-template-columns: 96px minmax(0, 1fr); gap: 8px; padding: 6px; cursor: grab; }
.pp .ex.drop-before { box-shadow: 0 -3px 0 var(--accent); }
.pp .ex .th { width: 96px; height: 66px; }
.pp .ex .t { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.pp .ex .t input { font-size: 12.5px; width: 100%; box-sizing: border-box; }
.pp .ex .acts { display: flex; gap: 4px; flex-wrap: wrap; }
.pp .ex .acts .lc-btn { padding: 0 6px; font-size: 11px; }
.pp .ex .acts select { font-size: 11px; width: auto; max-width: 140px; }
.pp .ex .fig { font-weight: 700; color: var(--info); }
.pp .over-budget { color: var(--danger); }
.pp .tl { padding: 10px 12px 14px; display: flex; flex-direction: column; gap: 4px; }
.pp .tlrow { display: grid; grid-template-columns: 300px minmax(0, 1fr); gap: 10px; align-items: center; min-height: 24px; }
.pp .tlrow .nm { display: flex; gap: 2px 6px; align-items: baseline; flex-wrap: wrap; min-width: 0; }
.pp .track { position: relative; height: 20px; border-left: 1px solid var(--border); border-right: 1px solid var(--border); background: linear-gradient(var(--border), var(--border)) 0 50% / 100% 1px no-repeat; }
.pp .track .mk { position: absolute; top: 3px; width: 12px; height: 12px; margin-left: -6px; transform: rotate(45deg); background: var(--info); }
.pp .track .mk.goal { background: var(--accent); }
.pp .track .mk.event { background: var(--text); }
.pp .track .bar { position: absolute; top: 5px; height: 10px; background: color-mix(in srgb, var(--info) 60%, transparent); border-radius: 2px; min-width: 4px; }
.pp .track .bar.late { background: color-mix(in srgb, var(--danger) 70%, transparent); }
.pp .track .bar.done { background: color-mix(in srgb, var(--accent) 60%, transparent); }
.pp .track .now, .pp .track .wd { position: absolute; top: -4px; bottom: -4px; width: 0; border-left: 2px solid var(--muted); }
.pp .track .wd { border-left-color: var(--warn); }
.pp .tlhd { font-size: 11px; color: var(--muted); text-transform: uppercase; letter-spacing: .06em; padding-top: 8px; }
.pp .axis { display: flex; justify-content: space-between; font-size: 11px; color: var(--muted); font-family: var(--mono, monospace); }
.pp .details { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 10px; padding: 12px; }
.pp .start { align-self: center; width: min(520px, 100%); text-align: center; padding: 24px 16px; display: flex; flex-direction: column; gap: 10px; margin-top: 40px; }
.pp .start input { font-size: 15px; padding: 8px 10px; }
.pp .menu { position: relative; }
.pp .menu .pop { position: absolute; right: 0; top: 100%; z-index: 3; background: var(--surface); border: 1px solid var(--border); display: flex; flex-direction: column; min-width: 200px; box-shadow: 0 4px 16px rgba(0,0,0,.25); }
.pp .menu .pop button { border: 0; background: none; color: var(--text); font: inherit; padding: 8px 12px; text-align: left; cursor: pointer; }
.pp .menu .pop button:hover { background: var(--surface-2); }
.pp .story { display: grid; grid-template-columns: minmax(280px, 360px) minmax(0, 1fr) 320px; gap: 12px; align-items: start; padding: 12px; }
.pp .story .col2 { display: flex; flex-direction: column; gap: 8px; padding: 10px 12px; }
.pp .story .lbl { color: var(--muted); text-transform: uppercase; letter-spacing: .06em; font-size: 11px; white-space: nowrap; }
.pp .prob { font-size: 15px; line-height: 1.45; min-height: 52px; }
.pp .gp, .pp .qc { border: 1px solid var(--border); background: var(--surface); padding: 6px 8px; display: flex; flex-direction: column; gap: 5px; }
.pp .gp.warnb, .pp .qc.warnb { border-left: 3px solid var(--warn); }
.pp .qc.q-answered { border-left: 3px solid var(--accent); } .pp .qc.q-dropped { opacity: .6; }
.pp .gp .r, .pp .qc .r { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; min-width: 0; }
.pp .gp .r > .gt { flex: 1 1 200px; min-width: 0; min-height: 0; font-weight: 600; font-size: 13px; line-height: 1.4; resize: none; }
.pp .gp .r > input, .pp .qc .r > input.qt { flex: 1 1 200px; min-width: 0; font-weight: 600; }
.pp .gp .r input.cites { flex: 1; font-weight: 400; font-size: 12px; }
.pp .qc select, .pp .gp select { width: auto; font-size: 12px; }
.pp .qc .qt { font-size: 15px; font-weight: 600; line-height: 1.4; min-height: 0; resize: none; }
.pp .qc .ans { font-size: 14px; min-height: 36px; }
.pp .tog { border: 1px solid var(--border); border-radius: 2px; background: transparent; color: var(--muted); font: inherit; font-size: 11.5px; padding: 1px 6px; cursor: pointer; }
.pp .tog.on { color: var(--text); border-color: var(--accent); background: color-mix(in srgb, var(--accent) 14%, transparent); }
.pp .lq { display: inline-flex; gap: 4px; align-items: center; border: 1px solid var(--border); border-radius: 2px; padding: 0 0 0 6px; font-size: 12px; }
.pp .lq .x { font-size: 12px; padding: 0 4px; }
.pp .qc .claims { display: flex; flex-direction: column; gap: 3px; }
.pp .qc .claims .sub { padding-left: 18px; }
.pp .plan { font-size: 10.5px; color: var(--info); border: 1px dashed color-mix(in srgb, var(--info) 60%, var(--border)); border-radius: 2px; padding: 0 4px; }
.pp .warns { display: flex; flex-direction: column; gap: 2px; font-size: 12px; color: var(--warn); }
.pp .qc .pick select { min-width: 160px; }
@media (max-width: 1200px) { .pp .story { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); } .pp .story .checks { grid-column: 1 / -1; } }
.pp .gp .gt, .pp .qc .qt { field-sizing: content; }
.pp .qc .claims .r { max-width: 100%; flex-wrap: nowrap; }
.pp .qc .claims .cchip { display: inline-block; height: auto; white-space: normal; text-align: left; min-width: 0; line-height: 1.5; }
@media (max-width: 800px) { .pp .story { grid-template-columns: minmax(0, 1fr); padding: 8px 0; } .pp .story > * { min-width: 0; } .pp .qc .claims .sub { padding-left: 10px; } }
@media (max-width: 1200px) { .pp .arg { grid-template-columns: 260px minmax(0, 1fr); } .pp .arg .risks { grid-column: 1 / -1; } }
@media (max-width: 800px) {
  .pp .arg, .pp .board { grid-template-columns: minmax(0, 1fr); padding: 8px 0 !important; } .pp .arg > *, .pp .board > * { min-width: 0; }
  .pp .tlrow { grid-template-columns: 120px minmax(0, 1fr); }
  .pp .hd .title-in { flex: 1 1 100%; width: 100%; box-sizing: border-box; }
  .pp .line { grid-template-columns: minmax(0, 1fr); gap: 0; } .pp .line b { font-size: 10.5px; color: var(--muted); }
  .pp .ph { flex-wrap: wrap; }
  .pp .sechd select { display: none; }
  .pp .pick select { min-width: 0; flex-basis: 100%; }
}
`

/* ── the page ── */
export function mountPage(el, lc, { query = {} } = {}) {
  const m = makeModel(lc)
  try { m.reconcile() } catch (e) { console.warn('paper: reconcile', e) }
  const view = ['argument', 'exhibits', 'timeline'].includes(query.v) ? query.v : 'story'
  const ui = { sel: null, adding: null, newPaper: false, details: false, exportMenu: false, drag: null }
  const rec = (ref) => (ref ? m.get(ref) : null)
  const byId = (type, id) => (id ? lc.data.list(type).find((r) => r.id === id) ?? null : null)
  const paper = () => byId(T.paper, query.p) ?? m.papers()[0] ?? null
  if (query.c) ui.sel = byId(T.claim, query.c)?.ref ?? null
  const root = el.getRootNode()
  const thumbUrl = (ev) => (ev?.fileId && /^image\//.test(ev.mime ?? '') ? lc.files.url(ev.fileId, { thumb: true }) : '')
  const thumb = (ev) => {
    const u = thumbUrl(ev)
    return `<span class="th">${u ? `<img src="${esc(u)}" alt="" loading="lazy">` : esc(ev?.rows ? 'TABLE' : ev?.kind === 'figure' || ev?.kind === 'table' ? (String(ev.name ?? '').split('.').pop() || ev.kind).toUpperCase() : ev?.type === LAB.experiment ? 'EXP' : ev?.type === LAB.question ? 'RQ' : '—')}</span>`
  }
  let labLabels = new Map()
  /** A lab record's caveat: its own, or (a result) its experiment's. */
  const caveatOf = (r) => r?.caveat || (r?.type === LAB.evidence ? rec(m.parentRef(r))?.caveat : '') || ''

  // ── drawing ──
  let dirty = false
  const busy = () => { const a = root.activeElement; return a && el.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) }
  function render() {
    dirty = false
    labLabels = m.labLabels()
    const p = paper()
    if (ui.sel && !rec(ui.sel)) ui.sel = null
    try { el.innerHTML = p ? paperView(p) : startView() } catch (e) { el.innerHTML = `<p class="lc-danger">${esc(e.message)}</p>`; console.error(e) }
  }
  const soon = () => { if (busy()) { dirty = true; return } render() }
  const fail = (e) => lc.ui.toast(e?.message ?? String(e))
  const focusSoon = (sel) => setTimeout(() => el.querySelector(sel)?.focus(), 0)
  const labName = (ref) => labLabels.get(ref) ?? ''

  function startView() {
    return `<div class="pp"><div class="start lc-panel">
      <div style="font-size:18px;font-weight:700">${icon('article')} Your first paper</div>
      <div class="lc-muted">Name it; it starts with Introduction, Related work, Method, Results and Limitations. Then write its claims and link each one to the Research lab results that back it.</div>
      <input data-add="paper" placeholder="Working title, then Enter" aria-label="Paper title">
      ${m.labProjects().length ? '' : '<div class="lc-muted tiny">The Research lab has no projects yet (or isn\'t installed): claims can wait for their evidence.</div>'}
    </div></div>`
  }

  function tabs(p) {
    return `<nav class="tabs">${m.papers().map((x, i) => `<button class="tab${x.ref === p.ref ? ' on' : ''}" data-go="${esc(href({ p: x.id, v: view === 'story' ? '' : view }))}"><span class="mono tiny">P-${String(i + 1).padStart(2, '0')}</span> ${esc(x.title)}</button>`).join('')}
      ${ui.newPaper ? '<span class="tab"><input class="ghost" data-add="paper" placeholder="Working title, then Enter"></span>' : '<button class="tab add" data-act="new-paper">+ Paper</button>'}</nav>`
  }

  function paperView(p) {
    const no = m.numbers(p)
    const wd = m.dueOf(p)
    const d = wd ? due(wd) : null
    const planRef = m.planOf(p)
    const plan = rec(planRef)
    const risks = m.risks(p)
    const contribs = m.allClaims(p.ref).filter(({ c }) => c.role === 'contribution' && c.status !== 'cut')
    const ex = m.allExhibits(p.ref)
    const main = ex.filter(({ e }) => (e.placement || 'main') === 'main').length
    const riskOf = (ref) => risks.filter((r) => r.ref === ref).length
    return `<div class="pp">
      ${tabs(p)}
      <header class="hd">
        <div class="row1">
          <h1 class="mono">Paper · <span class="lc-muted">No.</span> ${esc(no.get(p.ref))}</h1>
          <input class="ghost title-in" data-field="title" data-ref="${esc(p.ref)}" value="${esc(p.title)}" aria-label="Paper title">
          <select data-field="status" data-ref="${esc(p.ref)}" title="Status">${Object.entries(P_STATUS).map(([k, v]) => `<option value="${k}"${p.status === k ? ' selected' : ''}>● ${esc(v)}</option>`).join('')}</select>
          <span class="meta">${p.venue ? `<span>${icon('campaign', 'sm')} ${esc(p.venue)}</span>` : ''}${d ? `<span class="mono ${d.cls}" title="${p.goal ? `From ${esc(p.goal)} in the strategy plan` : 'The writing date'}">${icon('edit_note', 'sm')} writing due ${esc(d.md)} · ${esc(d.text)}</span>` : ''}${plan ? `<a style="cursor:pointer" data-go="/strategy/${esc(plan.id)}">serves ${esc(plan.id)}${p.goal ? ` › ${esc(p.goal)}` : ''}</a>` : ''}</span>
          <span class="spacer"></span>
          <button class="lc-btn sm${ui.details ? ' btn-on' : ''}" data-act="details">${icon('tune', 'sm')} Details</button>
        </div>
        ${ui.details ? detailsView(p) : ''}
        <div class="line"><b class="mono">PROBLEM</b><input class="ghost" data-field="problem" data-ref="${esc(p.ref)}" value="${esc(p.problem ?? '')}" placeholder="What's wrong in the world, in a sentence or two"></div>
        <div class="line"><b class="mono">AIM</b><input class="ghost" data-field="aim" data-ref="${esc(p.ref)}" value="${esc(p.aim ?? '')}" placeholder="What the paper sets out to show, in one line"></div>
        ${p.gap ? `<div class="line"><b class="mono">GAP</b><input class="ghost" data-field="gap" data-ref="${esc(p.ref)}" value="${esc(p.gap)}" title="Older free text: the gaps are records now (Story)"></div>` : ''}
        ${p.motivation ? `<div class="line"><b class="mono">MOTIVATION</b><input class="ghost" data-field="motivation" data-ref="${esc(p.ref)}" value="${esc(p.motivation)}" placeholder="Why it matters"></div>` : ''}
        <div class="strip">
          <span class="lbl">Contributions</span>
          ${contribs.map(({ c }) => `<button class="cchip st-${esc(c.status)}${riskOf(c.ref) ? ' risky' : ''}" data-claim="${esc(c.ref)}" title="${esc(c.statement || c.title)}"><span class="no">${esc(no.get(c.ref))}</span> ${C_GLYPH[c.status] ?? ''} ${esc(C_STATUS[c.status] ?? c.status)}${riskOf(c.ref) ? ` <span class="lc-warn">${riskOf(c.ref)}⚑</span>` : ''}</button>`).join('') || '<span class="lc-muted">none yet: give a claim the role Contribution</span>'}
          <span class="spacer"></span>
          <span class="lbl">Exhibits</span><span class="mono${Number(p.maxMain) > 0 && main > Number(p.maxMain) ? ' over-budget' : ''}">main ${main}${Number(p.maxMain) > 0 ? ` / ${esc(p.maxMain)}` : ''} · appendix ${ex.length - main}</span>
        </div>
      </header>
      <section class="lc-panel">
        <div class="ph">
          <div class="seg" role="group" aria-label="View">
            ${[['story', 'Story'], ['argument', 'Argument'], ['exhibits', 'Exhibits'], ['timeline', 'Timeline']].map(([v, name]) => `<button class="${view === v ? 'on' : ''}" aria-pressed="${view === v}" data-go="${esc(href({ p: p.id, v: v === 'story' ? '' : v }))}">${name}</button>`).join('')}
          </div>
          <span class="tiny lc-muted">${risks.length ? `${risks.length} risk${risks.length === 1 ? '' : 's'}` : 'no risks found'}</span>
          <span class="spacer"></span>
          <span class="menu"><button class="lc-btn sm" data-act="export">${icon('download', 'sm')} Export</button>${ui.exportMenu ? `<div class="pop">
            <button data-act="exp" data-fmt="latex" data-how="copy">Copy LaTeX skeleton</button>
            <button data-act="exp" data-fmt="latex" data-how="file">Download paper.tex</button>
            <button data-act="exp" data-fmt="markdown" data-how="copy">Copy Markdown skeleton</button>
            <button data-act="exp" data-fmt="markdown" data-how="file">Download paper.md</button></div>` : ''}</span>
        </div>
        ${view === 'exhibits' ? exhibitBoard(p, no) : view === 'timeline' ? timeline(p, no) : view === 'argument' ? argument(p, no, risks) : story(p, no, risks)}
      </section>
    </div>`
  }

  function detailsView(p) {
    const plans = m.plans()
    const planRef = m.planOf(p)
    const goals = m.milestones(p).filter((x) => x.kind !== 'event')
    const labRef = m.labOf(p.ref)
    return `<div class="details lc-panel">
      <div class="f"><label>Venue</label><input class="ghost" data-field="venue" data-ref="${esc(p.ref)}" value="${esc(p.venue ?? '')}" placeholder="e.g. ACL 2027"></div>
      <div class="f"><label>Page limit</label><input class="ghost" data-field="pages" data-ref="${esc(p.ref)}" value="${esc(p.pages ?? '')}" placeholder="e.g. 8"></div>
      <div class="f"><label>Main-text exhibits budget</label><input class="ghost" type="number" min="0" data-field="maxMain" data-ref="${esc(p.ref)}" value="${esc(p.maxMain ?? '')}" placeholder="e.g. 8"></div>
      <div class="f"><label>Draws on (Research lab project)</label><select data-act="lab" data-ref="${esc(p.ref)}"><option value="">Every project</option>${m.labProjects().map((x, i) => `<option value="${esc(x.ref)}"${x.ref === labRef ? ' selected' : ''}>RP-${String(i + 1).padStart(2, '0')} ${esc(x.title)}</option>`).join('')}</select></div>
      <div class="f"><label>Serves a strategic plan</label><select data-act="plan" data-ref="${esc(p.ref)}"><option value="">None</option>${plans.map((x) => `<option value="${esc(x.ref)}"${x.ref === planRef ? ' selected' : ''}>${esc(x.id)} ${esc(x.title)}</option>`).join('')}</select></div>
      ${planRef ? `<div class="f"><label>Writing date from</label><select data-field="goal" data-ref="${esc(p.ref)}"><option value="">Set it by hand</option>${goals.map((g) => `<option value="${esc(g.no)}"${g.no === p.goal ? ' selected' : ''}>${esc(g.no)} ${esc(g.name)} (${esc(md(g.date))})</option>`).join('')}</select></div>` : ''}
      ${p.goal ? '' : `<div class="f"><label>Writing date</label><input type="date" class="ghost" data-field="due" data-ref="${esc(p.ref)}" value="${esc(p.due ?? '')}"></div>`}
      <div class="f" style="grid-column:1/-1"><label>Project rules (checked by hand and by agents)</label><input class="ghost" data-field="rules" data-ref="${esc(p.ref)}" value="${esc(p.rules ?? '')}" placeholder="e.g. every results table reports persistence and the 3-year mean"></div>
      <div class="f"><label>&nbsp;</label><button class="lc-btn sm danger" data-act="delete" data-ref="${esc(p.ref)}">Delete paper</button></div>
    </div>`
  }

  /* ── argument view ── */
  function argument(p, no, risks) {
    const secs = m.sections(p.ref)
    if (!ui.sel) ui.sel = m.allClaims(p.ref).find(({ c }) => c.status !== 'cut')?.c.ref ?? null
    const flagged = new Set(risks.map((r) => r.ref))
    const outline = secs.map((s) => `
      <div class="sechd"><span class="no">${esc(no.get(s.ref))}</span><input class="ghost" data-field="title" data-ref="${esc(s.ref)}" value="${esc(s.title)}" aria-label="Section title">
        <select class="ghost tiny" data-field="kind" data-ref="${esc(s.ref)}" title="Kind of section" style="width:auto">${Object.entries({ '': '—', ...S_KIND }).map(([k, v]) => `<option value="${k}"${(s.kind ?? '') === k ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select>
        <button class="x" data-act="delete" data-ref="${esc(s.ref)}" title="Delete section">×</button></div>
      ${m.claims(s.ref).map((c) => `<div class="crow st-${esc(c.status)}${ui.sel === c.ref ? ' sel' : ''}" data-claim="${esc(c.ref)}" tabindex="0">
        <span class="no">${esc(no.get(c.ref))}</span><span class="nm" title="${esc(c.statement || c.title)}">${esc(c.title || c.statement)}</span>
        <span>${flagged.has(c.ref) ? '<span class="warnd" title="Has risks">⚑</span> ' : ''}<span class="role r-${esc(c.role)}">${esc(ROLES[c.role] ?? c.role ?? '')}</span> ${C_GLYPH[c.status] ?? ''}</span></div>`).join('')}
      ${ui.adding === s.ref ? `<input class="addin" data-add="claim" data-ref="${esc(s.ref)}" placeholder="The claim, one sentence, then Enter">` : `<button class="addx" data-act="add-claim" data-ref="${esc(s.ref)}">+ Claim</button>`}`).join('')
    return `<div class="arg" style="padding:12px">
      <section class="lc-panel outline"><div class="ph"><h2>Outline</h2></div>${outline}
        ${ui.adding === 'section' ? `<input class="addin" data-add="section" data-ref="${esc(p.ref)}" placeholder="Section title, then Enter">` : '<button class="addx" data-act="add-section">+ Section</button>'}</section>
      ${claimCard(p, no)}
      ${risksPanel(p, no, risks)}
    </div>`
  }

  function claimCard(p, no) {
    const c = rec(ui.sel)
    if (!c || c.type !== T.claim) return '<section class="lc-panel card"><div class="none">Add a claim under a section, or select one.</div></section>'
    const g = m.glance(c, { due: m.dueOf(p) })
    const ev = m.evidenceOf(c)
    const suggested = m.suggestedStatus(c)
    const contribs = m.allClaims(p.ref).filter(({ c: x }) => x.role === 'contribution' && x.ref !== c.ref)
    const serves = m.servesOf(c)
    const behind = m.behind(c)
    const about = ev.filter((x) => x.p === 'about')
    const listed = ev.filter((x) => x.p !== 'about')
    const wording = g.issues.find((i) => i.kind === 'wording' || i.kind === 'ci')
    const secs = m.sections(p.ref)
    const pendingSet = new Set(g.pending.map((x) => x.ref))
    const evRow = (x) => {
      const r = x.rec
      const o = r ? m.outcomeOf(r) : ''
      return `<div class="evrow p-${esc(x.p)}${x.broken ? ' broken' : ''}">
        ${thumb(r)}
        <span class="t"><span class="nm"><b>${esc(LINK_NAME[x.p] ?? x.p)}</b> ${x.broken ? `<span class="lc-danger">deleted:</span> ${esc(x.broken.title)}` : `<span class="no">${esc(labName(x.ref))}</span> ${esc(r.title)}`}</span>
          ${r ? `<span class="sub">${o ? `${OUT_GLYPH[o] ?? ''} ${esc(o)}` : r.type === LAB.experiment ? esc(r.status) : ''}${x.p === 'contradicts' && pendingSet.has(x.ref) ? ' <span class="stale" title="Its experiment isn\'t finished: it may disagree">pending</span>' : ''}${r.type === LAB.experiment && r.status !== 'done' ? ` ${r.due ? `· due ${esc(md(r.due))}` : '· no due date'}` : ''}${caveatOf(r) ? ` <span class="cav">caveat: ${esc(caveatOf(r))}</span>` : ''}${x.stale.length ? ` <span class="stale" title="Changed since it was linked">${esc(x.stale.join(', '))} changed</span> <button class="lc-btn sm" data-act="recheck" data-lab="${esc(x.ref)}" data-p="${esc(x.p)}" title="I've looked at it: mark it checked">Checked</button>` : ''}</span>` : ''}
          ${x.broken ? '' : `<input class="ghost note" data-ref="${esc(c.ref)}" data-note="${esc(x.ref)}" data-p="${esc(x.p)}" value="${esc(x.l.note ?? '')}" placeholder="Why: a note on this link" aria-label="Note on this link">`}
        </span>
        <button class="x" data-act="uncite" data-lab="${esc(x.ref)}" data-p="${esc(x.p)}" title="Remove this link">×</button></div>`
    }
    return `<section class="lc-panel card">
      <div class="ph"><span class="no">${esc(no.get(c.ref))}</span><h2>Claim</h2><span class="spacer"></span>
        <select class="ghost tiny" data-act="move" data-ref="${esc(c.ref)}" title="Move to another section" style="width:auto">${secs.map((s) => `<option value="${esc(s.ref)}"${m.parentRef(c) === s.ref ? ' selected' : ''}>${esc(no.get(s.ref))} ${esc(s.title)}</option>`).join('')}</select>
        <button class="x" data-act="delete" data-ref="${esc(c.ref)}" title="Delete claim">${icon('delete', 'sm')}</button></div>
      <div class="body">
        <input class="ghost" data-field="title" data-ref="${esc(c.ref)}" value="${esc(c.title ?? '')}" placeholder="Short name" style="font-weight:600">
        <textarea class="ghost stmt" data-field="statement" data-ref="${esc(c.ref)}" placeholder="The claim as it would read in the paper">${esc(c.statement ?? '')}</textarea>
        <div class="badges">
          <select data-field="role" data-ref="${esc(c.ref)}" title="Role">${Object.entries(ROLES).map(([k, v]) => `<option value="${k}"${c.role === k ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select>
          <select data-field="strength" data-ref="${esc(c.ref)}" title="Wording">${Object.entries(STRENGTH).map(([k, v]) => `<option value="${k}"${c.strength === k ? ' selected' : ''}>“${esc(v)}”</option>`).join('')}</select>
          <select data-field="status" data-ref="${esc(c.ref)}" title="Status">${Object.entries(C_STATUS).map(([k, v]) => `<option value="${k}"${c.status === k ? ' selected' : ''}>${C_GLYPH[k]} ${esc(v)}</option>`).join('')}</select>
          ${suggested !== c.status && c.status !== 'cut' ? `<button class="lc-btn sm" data-act="set" data-ref="${esc(c.ref)}" data-k="status" data-v="${esc(suggested)}" title="What its evidence points to; only you can say">Evidence says: ${C_GLYPH[suggested]} ${esc(C_STATUS[suggested])}</button>` : ''}
          <label class="tiny lc-muted" style="display:flex;gap:4px;align-items:center">CI <input class="ghost mono" data-field="ci" data-ref="${esc(c.ref)}" value="${esc(c.ci ?? '')}" placeholder="e.g. [0.8, 2.1] pp" style="width:140px"></label>
        </div>
        ${wording ? `<div class="banner">${icon('format_size', 'sm')} <span>${esc(wording.text)}.</span><span class="spacer"></span><button class="lc-btn sm" data-act="set" data-ref="${esc(c.ref)}" data-k="strength" data-v="suggests">Use “suggests”</button></div>` : ''}
        ${answersField(p, c, no, g)}
        ${c.role === 'main' || c.role === 'supporting' ? `<div class="f"><label>Behind the contribution</label><select data-act="serves" data-ref="${esc(c.ref)}"><option value="">None</option>${contribs.map(({ c: x }) => `<option value="${esc(x.ref)}"${x.ref === serves ? ' selected' : ''}>${esc(no.get(x.ref))} ${esc(x.title || x.statement)}</option>`).join('')}</select></div>` : ''}
        ${c.role === 'contribution' ? `<div class="f"><label>Main claims behind it</label><div class="tiny">${behind.map((x) => `<button class="cchip st-${esc(x.status)}" data-claim="${esc(x.ref)}"><span class="no">${esc(no.get(x.ref))}</span> ${esc(x.title || x.statement)}</button>`).join(' ') || '<span class="lc-warn">None yet: on a main claim, choose this contribution.</span>'}</div></div>` : ''}
        <div class="sec"><div class="h">${icon('science', 'sm')} Evidence from the lab<span class="spacer"></span>${NEEDS_EVIDENCE.includes(c.role) ? `<span>${g.backing.length} backing · ${g.against.length} against${g.pending.length ? ` · ${g.pending.length} pending` : ''}${g.needs.length ? ` · needs ${g.needs.length}` : ''}</span>` : ''}</div>
          ${listed.map(evRow).join('') || `<div class="lc-muted tiny">${NEEDS_EVIDENCE.includes(c.role) ? 'Nothing yet. Pick a lab result or experiment below.' : c.role === 'contribution' ? 'A contribution stands on the main claims behind it.' : `A ${esc((ROLES[c.role] ?? '').toLowerCase())} claim needs no evidence.`}</div>`}
          ${pickerView(c)}
        </div>
        <div class="sec"><div class="h">${icon('help', 'sm')} Answers the research question</div>
          ${about.map((x) => `<div class="evrow">${thumb(x.rec)}<span class="t"><span class="nm">${x.rec ? `<span class="no">${esc(labName(x.ref))}</span> ${esc(x.rec.title)}` : 'deleted'}</span>${x.rec ? `<span class="sub">${esc(x.rec.status)}${x.rec.answer ? ` · ${esc(x.rec.answer)}` : ''}</span>` : ''}</span><button class="x" data-act="uncite" data-lab="${esc(x.ref)}" data-p="about">×</button></div>`).join('')}
          ${questionPicker(c, about)}
        </div>
        <div class="sec"><div class="h">${icon('forum', 'sm')} Reviewer objections<span class="spacer"></span>${g.open.length ? `<span class="lc-warn">${g.open.length} open</span>` : ''}</div>
          ${m.objections(c.ref).map((o) => `<div class="obj st-${esc(o.status)}"><div class="r"><span class="no">${esc(no.get(o.ref))}</span><input class="ghost" data-field="title" data-ref="${esc(o.ref)}" value="${esc(o.title)}" placeholder="What a reviewer will say">
            <select data-field="status" data-ref="${esc(o.ref)}">${Object.entries(O_STATUS).map(([k, v]) => `<option value="${k}"${o.status === k ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select><button class="x" data-act="delete" data-ref="${esc(o.ref)}" title="Delete">×</button></div>
            <textarea class="ghost" data-field="answer" data-ref="${esc(o.ref)}" placeholder="Our answer">${esc(o.answer ?? '')}</textarea></div>`).join('')}
          <input class="ghost addin" style="margin:0;width:100%" data-add="objection" data-ref="${esc(c.ref)}" placeholder="+ What will a reviewer say? Enter to add">
        </div>
      </div>
    </section>`
  }

  /** On a claim card: the paper question it answers (its own, or through the contribution it serves). */
  function answersField(p, c, no, g) {
    if (c.role !== 'contribution' && c.role !== 'main') return ''
    const qs = m.questions(p.ref)
    if (!qs.length) return ''
    const own = m.questionsAnswered(c.ref)[0] ?? ''
    const via = !own && m.servesOf(c) ? m.questionOf(c) : null
    const plan = g.planned ? ' <span class="plan" title="Its question is still open: no evidence yet is the plan">planned</span>' : ''
    if (via) return `<div class="f"><label>Answers</label><div class="tiny"><span class="no">${esc(no.get(via.ref))}</span> ${esc(via.title)} <span class="lc-muted">through ${esc(no.get(m.servesOf(c)))}</span>${plan}</div></div>`
    return `<div class="f"><label>Answers the paper question${plan}</label><select data-act="answers" data-ref="${esc(c.ref)}"><option value="">${c.role === 'main' && m.servesOf(c) ? 'Through its contribution' : 'None yet'}</option>${qs.map((q) => `<option value="${esc(q.ref)}"${q.ref === own ? ' selected' : ''}>${esc(no.get(q.ref))} ${esc(q.title)}</option>`).join('')}</select></div>`
  }

  /* ── story view: problem → gaps → questions → answers → claims ── */
  /** Rows for a wrapping text area, so a long gap or question shows whole. */
  const rows = (t, per) => Math.max(1, Math.min(4, Math.ceil(String(t ?? '').length / per)))
  function story(p, no, risks) {
    const gaps = m.gaps(p.ref)
    const qs = m.questions(p.ref)
    const say = (ref) => risks.filter((r) => r.ref === ref && r.kind === 'story')
    const claims = m.allClaims(p.ref).filter(({ c }) => c.status !== 'cut' && (c.role === 'contribution' || c.role === 'main'))
    const labPool = labOptions(p, (r) => r.type === LAB.question)
    const chip = (c, extra = '') => {
      const g = m.glance(c, { due: m.dueOf(p) })
      return `<span class="r"><button class="cchip st-${esc(c.status)}${g.issues.length ? ' risky' : ''}" data-claim="${esc(c.ref)}" title="${esc(c.statement || c.title)}"><span class="no">${esc(no.get(c.ref))}</span> <span class="role r-${esc(c.role)}">${esc(ROLES[c.role] ?? c.role)}</span> ${esc(c.title || c.statement)} · ${c.status === 'draft' ? '' : `${C_GLYPH[c.status] ?? ''} `}${esc(C_STATUS[c.status] ?? c.status)}${g.issues.length ? ` <span class="lc-warn">${g.issues.length}⚑</span>` : ''}</button>${g.planned ? '<span class="plan" title="Its question is still open: no evidence yet is the plan">planned</span>' : ''}${extra}</span>`
    }
    const gapCard = (gp) => {
      const by = m.closedBy(gp)
      const w = say(gp.ref)
      return `<div class="gp${w.length ? ' warnb' : ''}">
        <div class="r"><span class="no">${esc(no.get(gp.ref))}</span><textarea class="ghost gt" rows="${rows(gp.title, 40)}" data-field="title" data-ref="${esc(gp.ref)}" placeholder="What prior work doesn't do" aria-label="Gap">${esc(gp.title)}</textarea>
          <button class="x" data-act="delete" data-ref="${esc(gp.ref)}" title="Delete gap">×</button></div>
        <div class="r"><select data-field="kind" data-ref="${esc(gp.ref)}" title="Kind of gap"><option value="">Kind…</option>${Object.entries(G_KIND).map(([k, v]) => `<option value="${k}"${gp.kind === k ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select>
          <input class="ghost cites mono" data-field="cites" data-ref="${esc(gp.ref)}" value="${esc(gp.cites ?? '')}" placeholder="Cites: the prior work that leaves it (keys)" aria-label="Citations"></div>
        <div class="r tiny"><span class="lbl">Closed by</span>${by.map((q) => `<span class="no" title="${esc(q.title)}">${esc(no.get(q.ref))}</span>`).join(' ') || '<span class="lc-muted">no question yet</span>'}</div>
        ${w.length ? `<div class="warns">${w.map((x) => `<span>⚠ ${esc(x.text)}</span>`).join('')}</div>` : ''}
      </div>`
    }
    const qCard = (q, i) => {
      const cs = m.claimsFor(q)
      const direct = cs.filter((x) => !x.via)
      const closes = new Set(m.closesOf(q))
      const labs = m.labQuestionsOf(q)
      const w = say(q.ref)
      const linkable = claims.filter(({ c }) => !cs.some((x) => x.c.ref === c.ref))
      return `<div class="qc q-${esc(q.status || 'open')}${w.length ? ' warnb' : ''}">
        <div class="r"><span class="no">${esc(no.get(q.ref))}</span>
          <select data-field="role" data-ref="${esc(q.ref)}" title="Primary or secondary">${Object.entries(Q_ROLE).map(([k, v]) => `<option value="${k}"${(q.role || 'primary') === k ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select>
          <span class="spacer"></span>
          <select data-field="status" data-ref="${esc(q.ref)}" title="Status">${Object.entries(Q_STATUS).map(([k, v]) => `<option value="${k}"${(q.status || 'open') === k ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select>
          <button class="x" data-act="q-move" data-ref="${esc(q.ref)}" data-d="-1" title="Earlier"${i === 0 ? ' disabled' : ''}>↑</button><button class="x" data-act="q-move" data-ref="${esc(q.ref)}" data-d="1" title="Later"${i === qs.length - 1 ? ' disabled' : ''}>↓</button>
          <button class="x" data-act="delete" data-ref="${esc(q.ref)}" title="Delete question">×</button></div>
        <textarea class="ghost qt" rows="${rows(q.title, 80)}" data-field="title" data-ref="${esc(q.ref)}" placeholder="The paper's question" aria-label="Question">${esc(q.title)}</textarea>
        <textarea class="ghost ans" data-field="answer" data-ref="${esc(q.ref)}" placeholder="The paper's answer, in one sentence">${esc(q.answer ?? '')}</textarea>
        ${gaps.length ? `<div class="r tiny"><span class="lbl">Closes</span>${gaps.map((gp) => `<button class="tog${closes.has(gp.ref) ? ' on' : ''}" data-act="closes" data-ref="${esc(q.ref)}" data-gap="${esc(gp.ref)}" aria-pressed="${closes.has(gp.ref)}" title="${esc(gp.title)}">${esc(no.get(gp.ref))}</button>`).join('')}</div>` : ''}
        <div class="r tiny"><span class="lbl">Lab</span>${labs.map((x) => `<span class="lq"><span class="no">${esc(labName(x.ref) || '?')}</span> ${esc(x.rec?.title ?? 'deleted')}<button class="x" data-act="q-lab-rm" data-ref="${esc(q.ref)}" data-lab="${esc(x.ref)}" title="Remove">×</button></span>`).join('')}
          ${labPool ? `<span class="pick"><select data-pick-lq="${esc(q.ref)}" aria-label="A lab question"><option value="">Draws on a lab question…</option>${labPool}</select><button class="lc-btn sm" data-act="q-lab" data-ref="${esc(q.ref)}">Link</button></span>` : ''}</div>
        <div class="claims"><span class="lbl">Answered by</span>
          ${direct.map(({ c }) => `${chip(c, `<button class="x" data-act="unanswer" data-claim-ref="${esc(c.ref)}" title="It doesn't answer this question">×</button>`)}${cs.filter((x) => x.via?.ref === c.ref).map((x) => `<div class="sub">${chip(x.c)}</div>`).join('')}`).join('') || '<span class="tiny lc-muted">No claim yet: link its contribution (main claims serve the contribution).</span>'}
          ${linkable.length ? `<span class="pick"><select data-pick-qc="${esc(q.ref)}" aria-label="A claim"><option value="">Link a claim that answers it…</option>${linkable.map(({ c }) => `<option value="${esc(c.ref)}">${esc(no.get(c.ref))} ${esc(ROLES[c.role])}: ${esc(c.title || c.statement)}</option>`).join('')}</select><button class="lc-btn sm" data-act="answer" data-ref="${esc(q.ref)}">Link</button></span>` : ''}
        </div>
        ${w.length ? `<div class="warns">${w.map((x) => `<span>⚠ ${esc(x.text)}</span>`).join('')}</div>` : ''}
      </div>`
    }
    const unused = m.unusedLab(p)
    const checks = risks.filter((r) => r.kind === 'story')
    const orphans = claims.filter(({ c }) => !m.questionOf(c) && qs.length)
    return `<div class="story">
      <section class="lc-panel"><div class="ph"><h2>Gaps</h2><span class="tiny lc-muted">what prior work doesn't do</span><span class="spacer"></span><span class="mono tiny">${gaps.length}</span></div>
        <div class="col2">${gaps.map(gapCard).join('')}
          <input class="ghost addin" style="margin:0;width:100%" data-add="gap" data-ref="${esc(p.ref)}" placeholder="+ A gap: what prior work doesn't do, then Enter"></div>
      </section>
      <section class="lc-panel"><div class="ph"><h2>Questions</h2><span class="tiny lc-muted">in the order the paper answers them</span><span class="spacer"></span><span class="mono tiny">${qs.length}</span></div>
        <div class="col2">${qs.map(qCard).join('')}
          <input class="ghost addin" style="margin:0;width:100%" data-add="question" data-ref="${esc(p.ref)}" placeholder="+ A question the paper answers, then Enter"></div>
        ${orphans.length ? `<div class="ph"><h2>Claims that answer no question</h2><span class="spacer"></span><span class="mono tiny">${orphans.length}</span></div><div class="col2">${orphans.map(({ c }) => chip(c)).join('')}</div>` : ''}
      </section>
      <section class="lc-panel checks risks"><div class="ph">${icon('auto_stories', 'lc-warn')}<h2>Story checks</h2><span class="spacer"></span><span class="mono tiny">${checks.length}</span></div>
        ${checks.map((r) => `<div class="rk" ${rec(r.ref)?.type === T.claim ? `data-claim="${esc(r.ref)}"` : ''}><span class="no">${esc(no.get(r.ref) ?? '')}</span><span>${esc(r.text)}</span></div>`).join('') || '<div class="ok-all">✔ The story closes: every gap has a question, every question an answer.</div>'}
        ${m.labOf(p.ref) && qs.length ? `<div class="grp">${icon('science', 'sm')} Lab questions not in this paper <span class="mono">${unused.length}</span></div>${unused.map((x) => `<div class="rk"><span class="no">${esc(x.label)}</span><span>${esc(x.rec?.title ?? '')}${x.rec?.status ? ` <span class="tiny lc-muted">(${esc(x.rec.status)})</span>` : ''}</span></div>`).join('') || '<div class="none">Every lab question is in the paper.</div>'}` : m.labOf(p.ref) ? '' : '<div class="none tiny">Choose the lab project it draws on (Details) to see the lab questions not in this paper.</div>'}
      </section>
    </div>`
  }

  /** Lab records to link: results and experiments, by project and question, with their labels. */
  function labOptions(p, filter) {
    const projs = m.labOf(p.ref) ? [rec(m.labOf(p.ref))].filter(Boolean) : m.labProjects()
    const all = []
    for (const pr of projs) {
      const n = m.labNumbers(pr.ref)
      const rows = [...n].map(([ref, label]) => ({ ref, label, r: rec(ref) })).filter((x) => x.r && filter(x.r)).sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }))
      if (rows.length) all.push(`<optgroup label="${esc(pr.title)}">${rows.map((x) => `<option value="${esc(x.ref)}">${esc(x.label)} · ${esc(x.r.title)}${x.r.type === LAB.experiment ? ` (${esc(x.r.status)}${x.r.outcome ? `, ${esc(x.r.outcome)}` : ''})` : ''}</option>`).join('')}</optgroup>`)
    }
    return all.join('')
  }
  function pickerView(c) {
    const p = m.paperOf(c)
    const opts = labOptions(p, (r) => r.type === LAB.experiment || r.type === LAB.evidence)
    if (!opts) return '<div class="tiny lc-muted">No Research lab results to link yet.</div>'
    return `<div class="pick"><select data-pick="${esc(c.ref)}" aria-label="A lab result or experiment"><option value="">Link a lab result or experiment…</option>${opts}</select>
      <button class="lc-btn sm" data-act="cite" data-ref="${esc(c.ref)}" data-p="supports" title="It backs the claim">Supports</button>
      <button class="lc-btn sm" data-act="cite" data-ref="${esc(c.ref)}" data-p="contradicts" title="It cuts against the claim">Contradicts</button>
      <button class="lc-btn sm" data-act="cite" data-ref="${esc(c.ref)}" data-p="blocks" title="An experiment the claim still needs">Needs</button></div>`
  }
  function questionPicker(c, about) {
    const have = new Set(about.map((x) => x.ref))
    const opts = labOptions(m.paperOf(c), (r) => r.type === LAB.question && !have.has(r.ref))
    return opts ? `<div class="pick"><select data-pick-q="${esc(c.ref)}"><option value="">Link a research question…</option>${opts}</select><button class="lc-btn sm" data-act="cite-q" data-ref="${esc(c.ref)}">Link</button></div>` : ''
  }

  function risksPanel(p, no, risks) {
    const order = ['story', 'gap', 'contradicted', 'pending', 'weak', 'wording', 'ci', 'needs', 'late', 'stale', 'broken', 'contribution', 'objection', 'venue', 'budget', 'exhibit']
    const groups = order.map((k) => [k, risks.filter((r) => r.kind === k)]).filter(([, rs]) => rs.length)
    const merged = []
    for (const [k, rs] of groups) { const name = RISK[k][1]; const last = merged[merged.length - 1]; if (last && last.name === name) last.rs.push(...rs); else merged.push({ k, name, rs: [...rs] }) }
    return `<section class="lc-panel risks"><div class="ph">${icon('report', 'lc-warn')}<h2>Risks</h2><span class="spacer"></span><span class="mono tiny">${risks.length}</span></div>
      ${merged.map(({ k, name, rs }) => `<div class="grp">${icon(RISK[k][0], 'sm')} ${esc(name)} <span class="mono">${rs.length}</span></div>
        ${rs.map((r) => `<div class="rk" ${r.ref && rec(r.ref)?.type === T.claim ? `data-claim="${esc(r.ref)}"` : r.ref && rec(r.ref)?.type === T.exhibit ? `data-go="${esc(href({ p: p.id, v: 'exhibits' }))}"` : r.kind === 'story' && view !== 'story' ? `data-go="${esc(href({ p: p.id }))}"` : ''}><span class="no">${esc(no.get(r.ref) ?? '')}</span><span>${esc(r.text)}</span>${r.kind === 'stale' && r.target ? `<button class="lc-btn sm" data-act="recheck" data-claim-ref="${esc(r.ref)}" data-lab="${esc(r.target)}" data-p="${esc(r.p)}" title="I've looked at it: mark it checked">Checked</button>` : ''}</div>`).join('')}`).join('') || '<div class="ok-all">✔ Nothing to fix: every claim has its evidence.</div>'}
    </section>`
  }

  /* ── exhibit board ── */
  function exhibitBoard(p, no) {
    const nums = m.exhibitNumbers(p)
    const ex = m.allExhibits(p.ref)
    const secs = m.sections(p.ref)
    const card = (e, s) => {
      const l = m.exhibitOf(e)
      const ev = l && !l.broken ? rec(l.o) : null
      return `<div class="ex" draggable="true" data-drag="${esc(e.ref)}">
        ${thumb(ev)}
        <div class="t"><span><span class="fig">${esc(nums.get(e.ref))}</span> <span class="no">${esc(ev ? labName(ev.ref) : 'no lab result')}</span>${l?.pin && ev && changedSincePin(l, ev) ? ' <span class="stale">changed</span>' : ''}</span>
          <input class="ghost" data-field="title" data-ref="${esc(e.ref)}" value="${esc(e.title ?? '')}" placeholder="${esc(ev?.title ?? 'Caption')}" title="Caption in the paper (empty: the lab's)">
          <span class="acts">
            <select data-act="ex-sec" data-ref="${esc(e.ref)}" title="Section">${secs.map((x) => `<option value="${esc(x.ref)}"${x.ref === s.ref ? ' selected' : ''}>${esc(no.get(x.ref))} ${esc(x.title)}</option>`).join('')}</select>
            <button class="lc-btn sm" data-act="place" data-ref="${esc(e.ref)}" data-v="${(e.placement || 'main') === 'main' ? 'appendix' : 'main'}">→ ${(e.placement || 'main') === 'main' ? 'Appendix' : 'Main'}</button>
            ${l?.pin && ev && changedSincePin(l, ev) ? `<button class="lc-btn sm" data-act="recheck-ex" data-ref="${esc(e.ref)}">Checked</button>` : ''}
            <button class="x" data-act="delete" data-ref="${esc(e.ref)}" title="Take it out of the paper">×</button>
          </span></div></div>`
    }
    const unplaced = m.unplaced(p)
    const main = ex.filter(({ e }) => (e.placement || 'main') === 'main')
    const app = ex.filter(({ e }) => e.placement === 'appendix')
    const over = Number(p.maxMain) > 0 && main.length > Number(p.maxMain)
    return `<div class="board" style="padding:12px">
      <section class="lc-panel"><div class="ph"><h2>Lab results</h2><span class="spacer"></span><span class="mono tiny">${unplaced.length}</span></div>
        <div class="zone" data-zone="lab">${unplaced.map(({ e, label }) => `<div class="ex" draggable="true" data-drag="${esc(e.ref)}">${thumb(e)}<div class="t"><span class="no">${esc(label)}</span><span>${esc(e.title)}</span>
          <span class="acts"><button class="lc-btn sm" data-act="add-ex" data-lab="${esc(e.ref)}" data-v="main">→ Main</button><button class="lc-btn sm" data-act="add-ex" data-lab="${esc(e.ref)}" data-v="appendix">→ Appendix</button></span></div></div>`).join('') || '<div class="lc-muted tiny">Every lab figure and table is placed (or the lab has none yet).</div>'}</div></section>
      <section class="lc-panel"><div class="ph"><h2>Main text</h2><span class="spacer"></span><span class="mono tiny${over ? ' over-budget' : ''}">${main.length}${Number(p.maxMain) > 0 ? ` / ${esc(p.maxMain)}` : ''}</span></div>
        <div class="zone" data-zone="main">${main.map(({ e, s }) => card(e, s)).join('') || '<div class="lc-muted tiny">Drag lab results here.</div>'}</div></section>
      <section class="lc-panel"><div class="ph"><h2>Appendix</h2><span class="spacer"></span><span class="mono tiny">${app.length}</span></div>
        <div class="zone" data-zone="appendix">${app.map(({ e, s }) => card(e, s)).join('') || '<div class="lc-muted tiny">Drag lab results here.</div>'}</div></section>
    </div>`
  }
  const changedSincePin = (l, ev) => changedSince(l.pin, ev).length > 0
  /** Where a new exhibit goes: the first Results section, else the last section before the appendix. */
  const defaultSection = (p) => { const s = m.sections(p.ref); return s.find((x) => x.kind === 'results') ?? s.filter((x) => x.kind !== 'appendix' && x.kind !== 'limitations').pop() ?? s[0] ?? null }

  /* ── timeline ── */
  function timeline(p, no) {
    const today = todayISO()
    const wd = m.dueOf(p)
    const ms = m.milestones(p)
    // the experiments the paper needs: linked as needs, plus experiments behind its evidence that aren't done
    const need = new Map()
    for (const { c } of m.allClaims(p.ref)) {
      if (c.status === 'cut') continue
      for (const x of m.evidenceOf(c)) {
        if (!x.rec) continue
        const xr = x.rec.type === LAB.experiment ? x.rec : x.rec.type === LAB.evidence ? rec(m.parentRef(x.rec)) : null
        if (!xr || xr.type !== LAB.experiment) continue
        if (x.p === 'blocks' || (xr.status !== 'done' && xr.status !== 'abandoned')) {
          const e = need.get(xr.ref) ?? { x: xr, claims: new Set() }
          e.claims.add(no.get(c.ref))
          need.set(xr.ref, e)
        }
      }
    }
    const rows = [...need.values()].sort((a, b) => (a.x.due || '9999').localeCompare(b.x.due || '9999'))
    const dates = [today, wd, ...ms.map((x) => x.date), ...rows.flatMap((r) => [r.x.due, r.x.start])].filter(Boolean).map((x) => String(x).slice(0, 10)).sort()
    const from = dates[0]
    const to = dates[dates.length - 1] > from ? dates[dates.length - 1] : String(new Date(Date.parse(`${from}T00:00Z`) + 30 * 86400000).toISOString()).slice(0, 10)
    const span = Math.max(1, daysTo(to, from))
    const pos = (d) => `${Math.max(0, Math.min(100, (daysTo(String(d).slice(0, 10), from) / span) * 100)).toFixed(2)}%`
    const lines = (extra = '') => `<span class="now" style="left:${pos(today)}" title="Today"></span>${wd ? `<span class="wd" style="left:${pos(wd)}" title="Writing due ${esc(wd)}"></span>` : ''}${extra}`
    return `<div class="tl">
      <div class="tlrow"><span class="tiny lc-muted">${wd ? `${icon('edit_note', 'sm')} writing due ${esc(md(wd))} (amber line) · today (grey)` : 'No writing date: set one in Details, or take it from a plan goal'}</span><div class="axis"><span>${esc(md(from))}</span><span>${esc(md(to))}</span></div></div>
      <div class="tlhd">Plan ${m.planOf(p) ? `(${esc(rec(m.planOf(p))?.id ?? '')})` : '— none linked (Details)'}</div>
      ${ms.map((x) => `<div class="tlrow"><span class="nm"><span class="no">${esc(x.no)}</span> ${esc(x.name)} <span class="tiny lc-muted mono">${esc(md(x.date))}${x.pct != null ? ` · ${x.pct}%` : ''}</span></span><div class="track">${lines(`<span class="mk ${esc(x.kind)}" style="left:${pos(x.date)}" title="${esc(x.name)} ${esc(x.date)}"></span>`)}</div></div>`).join('') || '<div class="tiny lc-muted">No dated goals or milestones.</div>'}
      <div class="tlhd">Experiments the paper still needs</div>
      ${rows.map(({ x, claims }) => {
        const late = !x.due || (wd && x.due > wd)
        const done = x.status === 'done'
        const start = x.start && x.start > from ? x.start : today
        const bar = x.due ? `<span class="bar${done ? ' done' : late ? ' late' : ''}" style="left:${pos(start < x.due ? start : x.due)};width:calc(${pos(x.due)} - ${pos(start < x.due ? start : x.due)})" title="${esc(x.title)}: ${esc(start)} → ${esc(x.due)}"></span>` : ''
        return `<div class="tlrow"><span class="nm"><span class="no">${esc(labName(x.ref))}</span> ${esc(x.title)} <span class="tiny ${late && !done ? 'lc-danger' : 'lc-muted'} mono">${x.due ? esc(md(x.due)) : 'no date'} · ${esc(x.status)}</span> <span class="tiny lc-muted">for ${esc([...claims].join(', '))}</span></span><div class="track">${lines(bar)}</div></div>`
      }).join('') || '<div class="tiny lc-muted">None: every experiment behind the claims is done.</div>'}
    </div>`
  }

  /* ── export ── */
  async function exportSkeleton(fmt, how) {
    const p = paper()
    const text = skeleton(m, p, { fmt, labLabel: labName, today: todayISO() })
    if (how === 'copy') { await navigator.clipboard.writeText(text); lc.ui.toast(`${fmt === 'latex' ? 'LaTeX' : 'Markdown'} skeleton copied`); return }
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }))
    a.download = fmt === 'latex' ? 'paper.tex' : 'paper.md'
    el.appendChild(a); a.click(); a.remove()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }

  /* ── events ── */
  const onClick = async (e) => {
    const t = e.target.closest('[data-go],[data-act],[data-claim]')
    if (!t || !el.contains(t)) return
    const act = t.dataset.act
    if (!act && t.dataset.claim) {
      ui.sel = t.dataset.claim
      if (view !== 'argument') { lc.ui.navigate(href({ p: paper()?.id, c: rec(ui.sel)?.id, v: 'argument' })); return }
      render(); focusSoon(`.crow[data-claim="${CSS.escape(ui.sel)}"]`); return
    }
    if (!act && t.dataset.go) { e.preventDefault(); lc.ui.navigate(t.dataset.go); return }
    const r = rec(t.dataset.ref)
    const c = rec(ui.sel)
    try {
      if (act === 'new-paper') { ui.newPaper = true; render(); focusSoon('[data-add="paper"]') }
      else if (act === 'details') { ui.details = !ui.details; render() }
      else if (act === 'export') { ui.exportMenu = !ui.exportMenu; render() }
      else if (act === 'exp') { ui.exportMenu = false; render(); await exportSkeleton(t.dataset.fmt, t.dataset.how) }
      else if (act === 'add-claim') { ui.adding = t.dataset.ref; render(); focusSoon('[data-add="claim"]') }
      else if (act === 'add-section') { ui.adding = 'section'; render(); focusSoon('[data-add="section"]') }
      else if (act === 'set' && r) { m.update(r, { [t.dataset.k]: t.dataset.v }); render() }
      else if (act === 'cite' && r) {
        const v = el.querySelector(`[data-pick="${CSS.escape(r.ref)}"]`)?.value
        if (!v) { lc.ui.toast('Pick a lab result or experiment first'); return }
        if (t.dataset.p === 'blocks' && rec(v)?.type !== LAB.experiment) { lc.ui.toast('“Needs” is for an experiment still to run'); return }
        m.cite(r, v, t.dataset.p); render()
      }
      else if (act === 'cite-q' && r) { const v = el.querySelector(`[data-pick-q="${CSS.escape(r.ref)}"]`)?.value; if (v) { m.cite(r, v, 'about'); render() } }
      else if (act === 'closes' && r) { m.toggleCloses(r, t.dataset.gap); render() }
      else if (act === 'q-lab' && r) { const v = el.querySelector(`[data-pick-lq="${CSS.escape(r.ref)}"]`)?.value; if (!v) { lc.ui.toast('Pick a lab question first'); return } lc.data.relate(r.ref, 'about', v); render() }
      else if (act === 'q-lab-rm' && r) { lc.data.unrelate(r.ref, 'about', t.dataset.lab); render() }
      else if (act === 'answer' && r) { const v = rec(el.querySelector(`[data-pick-qc="${CSS.escape(r.ref)}"]`)?.value); if (!v) { lc.ui.toast('Pick a claim first'); return } m.setAnswers(v, r.ref); render() }
      else if (act === 'unanswer') { const cl = rec(t.dataset.claimRef); if (cl) { m.setAnswers(cl, null); render() } }
      else if (act === 'q-move' && r) { const sibs = m.questions(paper().ref); const i = sibs.findIndex((x) => x.ref === r.ref); const d = Number(t.dataset.d); m.reorder(r, d < 0 ? sibs[i - 1]?.ref : sibs[i + 2]?.ref ?? null); render() }
      else if (act === 'uncite' && c) { m.uncite(c, t.dataset.lab, t.dataset.p); render() }
      else if (act === 'recheck') { const cl = rec(t.dataset.claimRef) ?? c; if (cl) { m.recheck(cl, t.dataset.lab, t.dataset.p); lc.ui.toast('Marked checked'); render() } }
      else if (act === 'recheck-ex' && r) { const l = m.exhibitOf(r); if (l) lc.data.relate(r.ref, 'about', l.o); render() }
      else if (act === 'add-ex') { const p = paper(); const s = defaultSection(p); if (!s) { lc.ui.toast('Add a section first'); return } m.addExhibit(s.ref, t.dataset.lab, t.dataset.v); render() }
      else if (act === 'place' && r) { m.update(r, { placement: t.dataset.v }); render() }
      else if (act === 'delete' && r) {
        const what = { [T.paper]: 'this paper with its sections, claims and objections (the lab\'s results stay)', [T.section]: 'this section with its claims and exhibits', [T.claim]: 'this claim and its objections', [T.objection]: 'this objection', [T.exhibit]: 'this exhibit (the lab result stays)', [T.gap]: 'this gap', [T.question]: 'this question (its claims stay)' }[r.type]
        if (r.type !== T.objection && r.type !== T.exhibit && !confirm(`Delete ${what}?`)) return
        m.remove(r)
        if (r.type === T.paper) { lc.ui.navigate(PAGE); return }
        render()
      }
    } catch (err) { fail(err) }
  }
  const onKey = (e) => {
    const t = e.target
    if (e.key === 'Escape') {
      if (ui.adding || ui.newPaper || ui.exportMenu) { ui.adding = null; ui.newPaper = false; ui.exportMenu = false; render(); return }
    }
    // the outline: ↑/↓ between claims
    if (t.classList?.contains('crow') && (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter')) {
      e.preventDefault()
      const rows = [...el.querySelectorAll('.crow')]
      const next = e.key === 'Enter' ? t : rows[rows.indexOf(t) + (e.key === 'ArrowDown' ? 1 : -1)]
      if (next) { ui.sel = next.dataset.claim; render(); focusSoon(`.crow[data-claim="${CSS.escape(ui.sel)}"]`) }
      return
    }
    if (e.key !== 'Enter' || e.isComposing || !t.dataset?.add) return
    e.preventDefault()
    const v = t.value.trim()
    if (!v) return
    try {
      const kind = t.dataset.add
      if (kind === 'paper') { const p = m.addPaper(v); ui.newPaper = false; lc.ui.navigate(href({ p: p.id })); return }
      if (kind === 'section') { m.addSection(t.dataset.ref, v); ui.adding = null; render(); return }
      if (kind === 'claim') { const c = m.addClaim(t.dataset.ref, v); ui.adding = null; ui.sel = c.ref; render(); focusSoon('[data-field="statement"]'); return }
      if (kind === 'gap') { m.addGap(t.dataset.ref, v); render(); focusSoon('[data-add="gap"]'); return }
      if (kind === 'question') { m.addQuestion(t.dataset.ref, v); render(); focusSoon('[data-add="question"]'); return }
      if (kind === 'objection') { m.addObjection(t.dataset.ref, v); render(); focusSoon('[data-add="objection"]') }
    } catch (err) { fail(err) }
  }
  const onChange = (e) => {
    const t = e.target
    try {
      const r = rec(t.dataset?.ref)
      if (!r) return
      if (t.dataset.note !== undefined && r.type === T.claim) { m.note(r, t.dataset.note, t.dataset.p, t.value); dirty = true; return }
      if (t.dataset.field) {
        const v = t.dataset.field === 'title' && r.type === T.claim && !t.value.trim() ? (r.statement ?? '').slice(0, 80) : t.value
        m.update(r, { [t.dataset.field]: v })
        if (t.dataset.field === 'goal') m.reconcile()
        dirty = true
        if (t.tagName === 'SELECT') render()
      }
      else if (t.dataset.act === 'plan') { m.setPlan(r, t.value || null); if (!t.value) m.update(r, { goal: '' }); render() }
      else if (t.dataset.act === 'lab') { m.setLab(r, t.value || null); render() }
      else if (t.dataset.act === 'serves') { m.setServes(r, t.value || null); render() }
      else if (t.dataset.act === 'answers') { m.setAnswers(r, t.value || null); render() }
      else if (t.dataset.act === 'move' || t.dataset.act === 'ex-sec') { m.reparent(r, t.value); render() }
    } catch (err) { fail(err); render() }
  }
  const onFocusOut = () => setTimeout(() => { if (dirty && !busy()) render() }, 0)
  // the exhibit board: drag a lab result or an exhibit between columns, or onto a card to put it before that one
  const onDragStart = (e) => { const c = e.target.closest?.('[data-drag]'); if (!c) return; ui.drag = c.dataset.drag; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', ui.drag) }
  const onDrag = (e) => {
    const z = e.target.closest?.('[data-zone]')
    if (!z || !ui.drag) return
    e.preventDefault()
    for (const x of el.querySelectorAll('.over, .drop-before')) x.classList.remove('over', 'drop-before')
    const before = e.target.closest?.('.ex[data-drag]')
    if (e.type === 'dragover') { z.classList.add('over'); if (before && before.dataset.drag !== ui.drag) before.classList.add('drop-before'); return }
    if (e.type !== 'drop') return
    const ref = ui.drag
    ui.drag = null
    try {
      const p = paper()
      const r = rec(ref)
      const zone = z.dataset.zone
      const target = before && before.dataset.drag !== ref ? rec(before.dataset.drag) : null
      if (r?.type === LAB.evidence) {
        if (zone === 'lab') return
        const s = target?.type === T.exhibit ? rec(m.parentRef(target)) : defaultSection(p)
        if (!s) { lc.ui.toast('Add a section first'); return }
        const ex = m.addExhibit(s.ref, ref, zone)
        if (target?.type === T.exhibit) m.reorder(rec(ex.ref), target.ref)
      } else if (r?.type === T.exhibit) {
        if (zone === 'lab') { m.remove(r); render(); return }
        if ((r.placement || 'main') !== zone) m.update(r, { placement: zone })
        if (target?.type === T.exhibit) { const ts = m.parentRef(target); if (ts !== m.parentRef(r)) m.reparent(rec(ref), ts); m.reorder(rec(ref), target.ref) }
      }
      render()
    } catch (err) { fail(err) }
  }
  const onDragEnd = () => { ui.drag = null; for (const x of el.querySelectorAll('.over, .drop-before')) x.classList.remove('over', 'drop-before') }

  el.addEventListener('click', onClick)
  el.addEventListener('keydown', onKey)
  el.addEventListener('change', onChange)
  el.addEventListener('focusout', onFocusOut)
  el.addEventListener('dragstart', onDragStart)
  el.addEventListener('dragend', onDragEnd)
  for (const ev of ['dragover', 'drop']) el.addEventListener(ev, onDrag)
  const off = lc.on('record.changed', soon)
  render()
  return () => { off?.() }
}

/** Today: the paper with the nearest writing date: claims backed, risks, days left. Nothing without a paper. */
export function mountTodayCard(el, lc) {
  const m = makeModel(lc)
  const draw = () => {
    const ps = m.papers().filter((p) => !['accepted', 'rejected'].includes(p.status))
    if (!ps.length) { el.innerHTML = ''; return }
    const p = ps.map((x) => ({ x, d: m.dueOf(x) })).sort((a, b) => (a.d || '9999').localeCompare(b.d || '9999'))[0].x
    const claims = m.allClaims(p.ref).filter(({ c }) => c.status !== 'cut' && NEEDS_EVIDENCE.includes(c.role))
    const backed = claims.filter(({ c }) => c.status === 'backed').length
    const risks = m.risks(p).length
    const d = m.dueOf(p) ? due(m.dueOf(p)) : null
    el.innerHTML = `<div class="lc-card" style="cursor:pointer" data-go="${esc(href({ p: p.id }))}">
      <div class="lc-label">Paper · ${esc(P_STATUS[p.status] ?? p.status)}</div>
      <div class="lc-row"><span class="lc-grow">${esc(p.title)}</span>${d ? `<span class="lc-mono ${d.cls}">${esc(d.text)}</span>` : ''}</div>
      <div class="lc-muted lc-small">${backed} of ${claims.length} claims backed${risks ? ` · ${risks} risk${risks === 1 ? '' : 's'}` : ''}</div>
    </div>`
  }
  const click = (e) => { const t = e.target.closest('[data-go]'); if (t) lc.ui.navigate(t.dataset.go) }
  el.addEventListener('click', click)
  const off = lc.on('record.changed', draw)
  draw()
  return () => off?.()
}
