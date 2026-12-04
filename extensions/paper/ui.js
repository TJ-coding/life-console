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
import { makeModel, IMRAD, CARS, P_STATUS, S_KIND, ROLES, STRENGTH, C_STATUS, O_STATUS, NEEDS_EVIDENCE, LAB, T, G_KIND, Q_ROLE, Q_STATUS, todayISO, daysTo, changedSince } from './model.js'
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
.pp .hd { display: flex; flex-direction: column; gap: 6px; padding-bottom: 4px; }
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
/* Story table, Map graph, side panel */
.pp .work { display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; align-items: start; }
.pp .work.with-side { grid-template-columns: minmax(0, 1fr) 440px; }
.pp .canvas { padding: 14px 16px 18px; background-image: radial-gradient(var(--border) 1px, transparent 1px); background-size: 16px 16px; display: flex; flex-direction: column; gap: 6px; overflow-x: auto; }
.pp .lane { font-size: 11px; color: var(--muted); letter-spacing: .06em; text-transform: uppercase; text-decoration: underline dotted; text-underline-offset: 3px; margin-top: 10px; }
.pp .cst { font-size: 12px; color: var(--muted); } .pp .cst.st-backed { color: var(--accent); } .pp .cst.st-weak, .pp .cst.st-contested { color: var(--warn); }
.pp .addx-in { font-size: 12.5px; max-width: 420px; width: 100%; box-sizing: border-box; }
.pp .side { position: sticky; top: 8px; max-height: calc(100vh - 140px); overflow: auto; }
.pp .side .body { padding: 12px; display: flex; flex-direction: column; gap: 12px; }
.pp .side .title-in { font-size: 15px; font-weight: 600; width: 100%; box-sizing: border-box; resize: vertical; }
.pp .side .f textarea.ghost { min-height: 0; overflow: hidden; resize: none; field-sizing: content; font-size: 14px; line-height: 1.5; }
.pp .side .details { padding: 0; grid-template-columns: 1fr 1fr; }
.pp .side .r { display: flex; gap: 6px; align-items: center; }
.pp .chips { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.pp .seg { flex-wrap: wrap; }
.pp .probline { display: flex; align-items: center; gap: 10px; padding: 10px 12px 2px; font-size: 14px; }
.pp .probline input { flex: 1; font-size: 14px; }
.pp .lbl { color: var(--muted); text-transform: uppercase; letter-spacing: .06em; font-size: 11px; white-space: nowrap; }
.pp .th3 { display: flex; align-items: center; gap: 8px; padding: 14px 12px 4px; font-size: 11px; text-transform: uppercase; letter-spacing: .06em; font-weight: 700; }
.pp .rowno { border: 0; background: none; padding: 2px 0; cursor: pointer; font-size: 12.5px; color: var(--accent); }
.pp .rowno:hover { text-decoration: underline; }
.pp .cno { border: 1px solid var(--border); background: var(--surface); color: var(--text); border-radius: 2px; font: 11px var(--mono, monospace); padding: 0 4px; margin: 1px 3px 1px 0; cursor: pointer; display: inline-flex; gap: 3px; align-items: center; }
.pp .cno:hover { border-color: var(--muted); }
.pp .cno.st-backed { border-color: color-mix(in srgb, var(--accent) 55%, var(--border)); }
.pp .cno.st-weak, .pp .cno.st-contested { border-color: color-mix(in srgb, var(--warn) 55%, var(--border)); }
.pp .cst { font-size: 11px; color: var(--muted); } .pp .cst.st-backed { color: var(--accent); } .pp .cst.st-weak, .pp .cst.st-contested { color: var(--warn); }
.pp .gwrap { overflow: auto; max-height: calc(100vh - 220px); }
.pp .gsvg { display: block; margin: 0 auto; }
.pp .gsvg .lane-t { font: 600 11px var(--mono, monospace); letter-spacing: .08em; fill: var(--muted); }
.pp .gn { cursor: pointer; outline: none; }
.pp .gn .box { fill: var(--surface); stroke: var(--border); }
.pp .gn:hover .box, .pp .gn:focus-visible .box { stroke: var(--muted); }
.pp .gn.sel .box { stroke: var(--info); stroke-width: 2; fill: color-mix(in srgb, var(--info) 14%, var(--surface)); }
.pp .gn .edge { fill: var(--border); }
.pp .gn.k-paper .box { stroke: var(--accent); } .pp .gn.k-paper .edge { fill: var(--accent); }
.pp .gn.k-sec .edge { fill: var(--info); }
.pp .gn.st-backed .edge { fill: var(--accent); }
.pp .gn.k-ex .box { stroke-dasharray: 3 2; }
.pp .gn.warn .edge { fill: var(--warn); }
.pp .gn .gno { font: 600 12px var(--mono, monospace); fill: var(--info); }
.pp .gn.k-sec .gno, .pp .gn.contrib .gno { fill: var(--accent); }
.pp .gn .gt { font-size: 13.5px; font-weight: 600; fill: var(--text); }
.pp .gn.k-obj .gt, .pp .gn.k-ex .gt { font-weight: 500; }
.pp .gn .gs { font: 12px var(--mono, monospace); fill: var(--muted); }
.pp .gn.warn .gs { fill: var(--warn); }
.pp .ge { fill: none; stroke: color-mix(in srgb, var(--muted) 60%, var(--border)); stroke-width: 1.2; }
.pp .ge.serves { stroke: var(--accent); stroke-dasharray: 5 4; opacity: .8; }
.pp .ge.on { stroke: var(--info); stroke-width: 2; opacity: 1; }
.pp .glegend { display: flex; gap: 6px; align-items: center; padding: 6px 2px 0; }
.pp .cards { padding: 12px 14px 16px; display: flex; flex-direction: column; gap: 12px; }
.pp .probline.big { padding: 0; align-items: flex-start; }
.pp .probline .lbl { padding-top: 6px; }
.pp textarea.sc-p { flex: 1; font-size: 17px; line-height: 1.45; resize: none; field-sizing: content; min-height: 0; }
.pp .two-col { display: grid; grid-template-columns: minmax(0, 2fr) minmax(0, 3fr); gap: 20px; align-items: start; }
.pp .two-col > section { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
.pp .colh { font-size: 12px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; color: var(--muted); display: flex; gap: 8px; padding-bottom: 2px; border-bottom: 1px solid var(--border); }
.pp .sc { border: 1px solid var(--border); border-left: 3px solid var(--border); background: var(--surface); padding: 10px 12px; display: flex; flex-direction: column; gap: 6px; }
.pp .sc.q.st-answered { border-left-color: var(--accent); } .pp .sc.q.st-partial { border-left-color: var(--info); } .pp .sc.q.st-dropped { opacity: .6; }
.pp .sc.warnb { border-left-color: var(--warn); }
.pp .sc.sel { border-color: var(--info); box-shadow: 0 0 0 1px var(--info); }
.pp .sc .r { display: flex; align-items: flex-start; gap: 10px; }
.pp .big-no { font-size: 13px; font-weight: 700; padding-top: 3px; }
.pp .sc textarea.ghost { resize: none; field-sizing: content; min-height: 0; width: 100%; box-sizing: border-box; font-family: inherit; }
.pp .story-label { display: block; flex: 1; min-width: 0; border: 0; padding: 2px 4px; background: transparent; color: var(--text); font: inherit; font-size: 15px; line-height: 1.45; font-weight: 500; text-align: left; white-space: normal; cursor: pointer; }
.pp .story-label:hover { color: var(--accent); text-decoration: underline; }
.pp .story-label.q-label { font-size: 17px; line-height: 1.4; font-weight: 600; }
.pp .sc-a { font-size: 14px; line-height: 1.45; color: var(--muted); padding: 0 4px; }
.pp .sc-a:focus { color: var(--text); }
.pp .sc .foot { display: flex; align-items: center; gap: 6px; font-size: 12.5px; flex-wrap: wrap; }
.pp .sc .cls { display: flex; flex-direction: column; gap: 2px; border-top: 1px solid var(--border); padding-top: 6px; }
.pp .cl { display: flex; align-items: center; gap: 8px; border: 0; background: none; color: var(--text); font: inherit; font-size: 14px; text-align: left; padding: 3px 4px; cursor: pointer; border-radius: 2px; min-width: 0; }
.pp .cl:hover { background: var(--surface-2); }
.pp .cl.sub { padding-left: 26px; font-size: 13.5px; color: color-mix(in srgb, var(--text) 85%, var(--muted)); }
.pp .cl .no { font-size: 11.5px; min-width: 34px; }
.pp .cl .cl-t { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pp .cl .cst { font-size: 13px; }
.pp .two-col .addx { align-self: flex-start; font-size: 13px; padding: 2px 0; }
@media (max-width: 900px) { .pp .two-col { grid-template-columns: minmax(0, 1fr); } }
.pp .outline-v { padding: 10px 14px 16px; display: flex; flex-direction: column; }
.pp .orow { display: grid; grid-template-columns: 22px minmax(0, 1fr) auto; align-items: center; gap: 6px; padding: 3px 6px 3px calc(6px + var(--d) * 26px); border-left: 3px solid transparent; }
.pp .orow:hover { background: var(--surface-2); }
.pp .orow.sel { background: color-mix(in srgb, var(--info) 14%, var(--surface)); border-left-color: var(--info); }
.pp .fold { border: 0; background: none; color: var(--muted); cursor: pointer; font-size: 13px; padding: 0; width: 22px; }
.pp .otxt { display: flex; align-items: baseline; gap: 10px; border: 0; background: none; color: var(--text); font: inherit; text-align: left; cursor: pointer; padding: 2px 0; min-width: 0; }
.pp .otxt .ot { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
.pp .otxt .no { min-width: 44px; }
.pp .ost { font: 12px var(--mono, monospace); color: var(--muted); white-space: nowrap; }
.pp .ocount { font-size: 12px; }
.pp .orow.o-sec { margin-top: 10px; border-bottom: 1px solid var(--border); padding-bottom: 5px; }
.pp .orow.o-sec:first-child { margin-top: 0; }
.pp .orow.o-sec .otxt { font-size: 17px; font-weight: 700; }
.pp .orow.o-sec .no { color: var(--accent); font-size: 13px; }
.pp .orow.o-claim .otxt { font-size: 15px; }
.pp .orow.o-claim.contrib .otxt { font-weight: 600; }
.pp .orow.o-claim.st-backed .ost { color: var(--accent); }
.pp .orow.o-ex .otxt { font-size: 14px; color: color-mix(in srgb, var(--text) 80%, var(--muted)); }
.pp .orow.o-ex .no { color: var(--muted); }
.pp .orow.o-obj .otxt { font-size: 14px; font-style: italic; color: color-mix(in srgb, var(--text) 80%, var(--muted)); }
.pp .orow.warn { border-left-color: var(--warn); }
.pp .move { display: flex; flex-direction: column; gap: 6px; }
.pp .mv { display: inline-flex; align-items: center; justify-content: center; width: 18px; height: 18px; border-radius: 50%; border: 1px solid var(--accent); color: var(--accent); font: 700 11px var(--mono, monospace); letter-spacing: 0; }
.pp .colh { align-items: center; }
.pp .colh .sub { font-weight: 400; text-transform: none; letter-spacing: 0; font-size: 12px; }
.pp .probline.big .lbl { min-width: 104px; }
.pp .orow.o-part { margin-top: 14px; padding-bottom: 4px; }
.pp .orow.o-part:first-child { margin-top: 0; }
.pp .orow.o-part .otxt { font-size: 19px; font-weight: 700; letter-spacing: .01em; }
.pp .orow.o-part .no { color: var(--accent); font-size: 14px; }
.pp .orow.o-part.empty .otxt { color: var(--muted); font-weight: 500; }
.pp .orow.o-part.empty { border-left-color: transparent; }
.pp .orow.o-part.empty .ost { color: var(--warn); }
.pp .orow.o-sec { margin-top: 6px; }
.pp .orow.o-sec .otxt { font-size: 16px; }
.pp .gn.k-part .box { fill: color-mix(in srgb, var(--accent) 8%, var(--surface)); }
.pp .gn.k-part .edge { fill: var(--accent); }
.pp .gn.k-part .gno { fill: var(--accent); }
.pp .gn.k-part.empty .box { fill: transparent; stroke-dasharray: 4 3; }
.pp .gn.k-part.empty .gt { fill: var(--muted); font-weight: 500; }
.pp .gn.k-part.empty .edge { fill: transparent; }
.pp .stack { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.pp .abstract { padding: 12px 14px 14px; display: flex; flex-direction: column; gap: 12px; }
.pp .ab-move { display: grid; grid-template-columns: 26px minmax(0, 1fr); gap: 8px; align-items: start; }
.pp .ab-move > .mv { margin-top: 4px; }
.pp .ab-body { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.pp .ab-mot { font-size: 15px; color: var(--muted); line-height: 1.45; }
.pp .abstract textarea.sc-p { font-size: 17px; width: 100%; box-sizing: border-box; }
.pp .ab-row { display: grid; grid-template-columns: 34px minmax(0, 1fr) auto; gap: 8px; align-items: baseline; padding: 6px 6px; border-left: 3px solid transparent; cursor: pointer; font-size: 15px; line-height: 1.4; }
.pp .ab-row:hover { background: var(--surface-2); }
.pp .ab-row:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.pp .ab-row.sel { background: color-mix(in srgb, var(--info) 14%, var(--surface)); border-left-color: var(--info); }
.pp .ab-row.warn { border-left-color: var(--warn); }
.pp .ab-row.q .no { color: var(--accent); }
.pp .ab-row .no { font-size: 12px; }
.pp .ab-t { min-width: 0; display: flex; flex-direction: column; gap: 1px; }
.pp .ab-t b { font-weight: 600; }
.pp .ab-d { font-size: 14px; line-height: 1.45; color: color-mix(in srgb, var(--text) 78%, var(--muted)); }


.pp .ab-a { font-size: 14px; line-height: 1.45; color: var(--muted); }
.pp .ab-s { font-size: 12px; color: var(--muted); }
.pp .ab-row.q .ab-s { font-size: 14px; }
.pp .abstract .addx { font-size: 13px; padding: 2px 6px; align-self: flex-start; }
.pp .vtabs { display: flex; align-items: flex-end; gap: 2px; border-bottom: 1px solid var(--border); margin-top: -2px; }
.pp .vtab { display: inline-flex; align-items: center; gap: 6px; padding: 8px 14px; border: 0; border-bottom: 2px solid transparent; background: none; color: var(--muted); cursor: pointer; font: inherit; font-size: 14px; font-weight: 600; margin-bottom: -1px; }
.pp .vtab:hover { color: var(--text); }
.pp .vtab.on { color: var(--text); border-bottom-color: var(--accent); }
.pp .vtabs .menu { align-self: center; }
.pp .sheet { display: flex; flex-direction: column; }
.pp .part-h { display: flex; align-items: center; gap: 10px; padding: 12px 14px 0; }
.pp .part-h h2 { margin: 0; font-size: 13px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; }
.pp .part-h > .lc-muted { font-size: 12px; }
.pp .part-h.rule { margin-top: 4px; padding-top: 14px; border-top: 1px solid var(--border); }
.pp .sheet .canvas { background-color: transparent; }
.pp .sheet .abstract, .pp .sheet .cards { padding-top: 8px; }
.pp .verdict { font-size: 12px; font-weight: 700; color: var(--info); border: 1px solid color-mix(in srgb, var(--info) 50%, var(--border)); border-radius: 2px; padding: 0 6px; margin-right: 6px; }
.pp .sc.g .story-label, .pp .sc.p .story-label { font-weight: 600; }
.pp .sc-stack { display: flex; flex-direction: column; gap: 2px; flex: 1; min-width: 0; }
.pp ul.pts { margin: 2px 0 0; padding-left: 18px; display: flex; flex-direction: column; gap: 2px; }
.pp ul.pts li { padding-left: 2px; }
.pp ul.pts li::marker { color: var(--muted); }
.pp .side details.sent summary { cursor: pointer; font-size: 11px; text-transform: uppercase; letter-spacing: .06em; color: var(--muted); }
.pp .side details.sent label { display: block; margin-top: 6px; }
.pp .sc-full .lbl { margin-right: 6px; }
.pp .sc-full { font-size: 14px; line-height: 1.45; color: color-mix(in srgb, var(--text) 78%, var(--muted)); padding: 0 4px; }
.pp .sc.q .sc-full { font-size: 14.5px; }
.pp .sc.q .sc-a { margin-top: 2px; }
@media (max-width: 900px) { .pp .work.with-side { grid-template-columns: minmax(0, 1fr); } .pp .side { position: static; max-height: none; } }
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
  const view = ['argument', 'exhibits', 'timeline'].includes(query.v) ? query.v : 'story' // 'map' (older links) is the overview too
  const ui = { sel: null, side: null, folded: new Set(), adding: null, newPaper: false, exportMenu: false, drag: null }
  const rec = (ref) => (ref ? m.get(ref) : null)
  const byId = (type, id) => (id ? lc.data.list(type).find((r) => r.id === id) ?? null : null)
  const paper = () => byId(T.paper, query.p) ?? m.papers()[0] ?? null
  if (query.c) ui.sel = byId(T.claim, query.c)?.ref ?? null
  if (query.s) ui.side = [T.paper, T.gap, T.question, T.claim, T.section, T.objection].map((t) => byId(t, query.s)).find(Boolean)?.ref ?? null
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
    if (ui.side && !rec(ui.side)) ui.side = null
    try { el.innerHTML = p ? paperView(p) : startView() } catch (e) { el.innerHTML = `<p class="lc-danger">${esc(e.message)}</p>`; console.error(e) }
    el.querySelectorAll('textarea').forEach(fit)
  }
  /** Grow a text box to show all its text: no hidden overflow, no scroll box (also where field-sizing isn't supported). */
  function fit(t) { if (!t.isConnected || !t.offsetParent) return; t.style.height = 'auto'; t.style.height = `${t.scrollHeight + 2}px` }
  el.addEventListener('input', (e) => { if (e.target.tagName === 'TEXTAREA') fit(e.target) })
  el.addEventListener('toggle', (e) => { if (e.target.open) e.target.querySelectorAll('textarea').forEach(fit) }, true)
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
    const isMap = view === 'story'
    const side = isMap && ui.side ? sideView(p, no, risks) : ''
    return `<div class="pp">
      ${tabs(p)}
      <header class="hd">
        <div class="row1">
          <h1 class="mono">Paper · <span class="lc-muted">No.</span> ${esc(no.get(p.ref))}</h1>
          <input class="ghost title-in" data-field="title" data-ref="${esc(p.ref)}" value="${esc(p.title)}" aria-label="Paper title">
          <select data-field="status" data-ref="${esc(p.ref)}" title="Status">${Object.entries(P_STATUS).map(([k, v]) => `<option value="${k}"${p.status === k ? ' selected' : ''}>● ${esc(v)}</option>`).join('')}</select>
          <span class="meta">${p.venue ? `<span>${icon('campaign', 'sm')} ${esc(p.venue)}</span>` : ''}${d ? `<span class="mono ${d.cls}" title="${p.goal ? `From ${esc(p.goal)} in the strategy plan` : 'The writing date'}">${icon('edit_note', 'sm')} ${esc(d.md)} · ${esc(d.text)}</span>` : ''}${plan ? `<a class="lc-muted" style="cursor:pointer" data-go="/strategy/${esc(plan.id)}">serves ${esc(plan.id)}</a>` : ''}</span>
          <span class="spacer"></span>
          <button class="lc-btn sm" data-act="details" title="Problem, venue, writing date, lab project">${icon('tune', 'sm')} Details</button>
        </div>
      </header>
      <nav class="vtabs" aria-label="View">
        ${[['story', 'Overview', 'auto_stories'], ['argument', 'Argument', 'format_list_bulleted'], ['exhibits', 'Exhibits', 'photo_library'], ['timeline', 'Timeline', 'timeline']].map(([v, name, ic]) => `<button class="vtab${view === v ? ' on' : ''}" aria-current="${view === v ? 'page' : 'false'}" data-go="${esc(href({ p: p.id, v: v === 'story' ? '' : v }))}">${icon(ic, 'sm')} ${name}${v === 'argument' && risks.length ? ` <span class="lc-warn mono" title="${risks.length} to look at">${risks.length}</span>` : ''}</button>`).join('')}
        <span class="spacer"></span>
        <span class="menu"><button class="lc-btn sm" data-act="export" title="Export">${icon('download', 'sm')} Export</button>${ui.exportMenu ? `<div class="pop">
          <button data-act="exp" data-fmt="latex" data-how="copy">Copy LaTeX skeleton</button>
          <button data-act="exp" data-fmt="latex" data-how="file">Download paper.tex</button>
          <button data-act="exp" data-fmt="markdown" data-how="copy">Copy Markdown skeleton</button>
          <button data-act="exp" data-fmt="markdown" data-how="file">Download paper.md</button></div>` : ''}</span>
      </nav>
      <div class="work${side ? ' with-side' : ''}">
      <section class="lc-panel sheet">
        ${isMap ? `<div class="part-h"><h2>The argument</h2><span class="lc-muted">CARS</span><span class="spacer"></span><button class="lc-btn sm" data-act="story-open" aria-expanded="${!!ui.storyOpen}">${ui.storyOpen ? '▾ Less' : '▸ More'}</button></div>
          ${ui.storyOpen ? storyCards(p, no, risks) : storyCompact(p, no, risks)}
          <div class="part-h rule"><h2>The structure</h2><span class="lc-muted">IMRaD</span>
            <div class="seg" role="group" aria-label="Layout"><button class="${query.t === 'graph' ? '' : 'on'}" data-go="${esc(href({ p: p.id }))}">Outline</button><button class="${query.t === 'graph' ? 'on' : ''}" data-go="${esc(href({ p: p.id, t: 'graph' }))}">Graph</button></div>
            <span class="spacer"></span><button class="lc-btn sm" data-act="add-section">+ Section</button></div>
          ${query.t === 'graph' ? `<div class="canvas">${graphMap(p, no)}</div>` : outline(p, no)}`
        : view === 'exhibits' ? exhibitBoard(p, no) : view === 'timeline' ? timeline(p, no) : argument(p, no, risks)}
      </section>
      ${side}
      </div>
    </div>`
  }

  function detailsView(p) {
    const plans = m.plans()
    const planRef = m.planOf(p)
    const goals = m.milestones(p).filter((x) => x.kind !== 'event')
    const labRef = m.labOf(p.ref)
    return `<div class="details">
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

  /* ── Story and Map share these: short states, and the side panel opened by a click ── */
  const Q_GLYPH = { open: '○', partial: '◐', answered: '●', dropped: '✗' }
  const clip = (s, n = 90) => { s = String(s ?? ''); return s.length > n ? `${s.slice(0, n - 1)}…` : s }
  /** A question's state in a few words: the first thing wrong, else its status. */
  function qState(q) {
    const cs = m.claimsFor(q).filter(({ c }) => c.status !== 'cut')
    const mains = cs.filter(({ c }) => c.role === 'main')
    const st = q.status || 'open'
    if (st !== 'dropped') {
      if (!cs.length) return { warn: true, text: '! no claim yet' }
      if (!mains.length) return { warn: true, text: '! no main claim' }
      if (st === 'answered' && !mains.some(({ c }) => c.status === 'backed')) return { warn: true, text: '! answered, not backed' }
      if (cs.some(({ c }) => c.status === 'contested')) return { warn: true, text: '! contested claim' }
    }
    return { warn: false, text: `${Q_GLYPH[st] ?? ''} ${(Q_STATUS[st] ?? st).toLowerCase()}`, cls: st === 'answered' ? 'lc-ok' : 'lc-muted' }
  }
  function gState(g) {
    const by = m.closedBy(g).filter((q) => q.status !== 'dropped')
    if (!by.length) return { warn: true, text: '! no question closes it' }
    if (!String(g.cites ?? '').trim()) return { warn: true, text: '! no citation' }
    return { warn: false, text: '' }
  }
  const selCls = (ref) => (ui.side === ref ? ' sel' : '')
  /* ── the abstract: the CARS story folded to one line per item, above the structure ── */
  /** The answer as shown after its verdict chip, without the verdict repeated ("Partly: …" → "…"). */
  const answerRest = (q) => {
    const a = String(q.answer ?? '')
    const v = String(q.verdict ?? '').toLowerCase()
    if (!v || !a.toLowerCase().startsWith(v)) return a
    const rest = a.slice(v.length)
    return /^\s*[:,.—–-]/.test(rest) ? rest.replace(/^\s*[:,.—–-]\s*/, '') : a
  }
  /** The logical points of an item, one per line: its own `points`, else its sentences split apart. */
  const sentences = (t) => String(t ?? '').split(/(?<=[.;?!])\s+(?=[A-Z0-9(])/).map((x) => x.trim()).filter(Boolean)
  // A paper has two: part 'field' (CARS move 1: the territory) and 'problem' (opens move 2, above the gaps).
  const pointsOf = (r, part = 'problem') => {
    const own = r.type !== T.paper ? r.points : part === 'field' ? r.territoryPoints : r.problemPoints
    if (String(own ?? '').trim()) return String(own).split('\n').map((x) => x.replace(/^\s*(?:[-•*·]|\d+[.)])\s*/, '').trim()).filter(Boolean)
    return r.type !== T.paper ? sentences(r.title) : sentences(part === 'field' ? r.motivation : r.problem)
  }
  const pts = (r, cls = '', part) => { const l = pointsOf(r, part); return l.length ? `<ul class="pts ${cls}">${l.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '' }
  function storyCompact(p, no, risks) {
    const gaps = m.gaps(p.ref)
    const qs = m.questions(p.ref)
    if (!qs.length && !gaps.length && !ui.adding) return storyStart(p)
    const say = (ref) => risks.filter((r) => r.ref === ref && r.kind === 'story').map((r) => r.text)
    const gapRow = (g) => {
      const s = gState(g)
      const by = m.closedBy(g)
      return `<div class="ab-row${s.warn ? ' warn' : ''}${ui.side === g.ref ? ' sel' : ''}" data-sel="${esc(g.ref)}" tabindex="0" title="${esc([g.title, ...say(g.ref)].join('\n'))}">
        <span class="mono no">${esc(no.get(g.ref))}</span><span class="ab-t"><b>${esc(g.label || clip(g.title, 60))}</b>${pts(g, 'ab-d')}</span>
        <span class="ab-s mono">${s.warn ? '<span class="lc-warn">!</span>' : esc(by.map((q) => no.get(q.ref)).join(' '))}</span></div>`
    }
    const qRow = (q) => {
      const s = qState(q)
      const st = q.status || 'open'
      return `<div class="ab-row q st-${esc(st)}${s.warn ? ' warn' : ''}${ui.side === q.ref ? ' sel' : ''}" data-sel="${esc(q.ref)}" tabindex="0" title="${esc([q.title, ...say(q.ref)].join('\n'))}">
        <span class="mono no">${esc(no.get(q.ref))}</span><span class="ab-t"><b>${esc(q.label || clip(q.title, 60))}</b>${pts(q, 'ab-d')}${q.verdict || q.answer ? `<span class="ab-a">${q.verdict ? `<span class="verdict">${esc(q.verdict)}</span>` : ''}${esc(answerRest(q))}</span>` : ''}</span>
        <span class="ab-s ${s.warn ? 'lc-warn' : st === 'answered' ? 'lc-ok' : 'lc-muted'}" title="${esc(s.text)}">${s.warn ? '!' : Q_GLYPH[st] ?? ''}</span></div>`
    }
    const add = (kind) => (ui.adding === kind
      ? `<input class="ghost addx-in" data-add="${kind}" data-ref="${esc(p.ref)}" placeholder="${kind === 'gap' ? 'What prior work doesn\'t do… (Enter · Esc)' : 'A question the paper answers… (Enter · Esc)'}" aria-label="New ${kind}">`
      : `<button class="addx" data-act="${kind === 'gap' ? 'add-gap' : 'add-q'}">+ ${kind === 'gap' ? 'Gap' : 'Question'}</button>`)
    return `<div class="abstract">
      <div class="ab-move" title="${esc(CARS[0].name)}: ${esc(CARS[0].what)}"><span class="mv">1</span><div class="ab-body">
        <div class="ab-row${ui.side === p.ref ? ' sel' : ''}" data-sel="${esc(p.ref)}" tabindex="0"><span class="mono no">F</span><span class="ab-t"><b>${esc(p.territoryLabel || 'The field')}</b>${pts(p, 'ab-d', 'field') || '<span class="ab-d lc-muted">Why the topic matters, what is known</span>'}</span><span class="ab-s"></span></div></div></div>
      <div class="two-col">
        <div class="ab-move" title="${esc(CARS[1].name)}: ${esc(CARS[1].what)}"><span class="mv">2</span><div class="ab-body">
          <div class="ab-row${ui.side === p.ref ? ' sel' : ''}${p.problem || p.problemPoints ? '' : ' warn'}" data-sel="${esc(p.ref)}" tabindex="0"><span class="mono no">P</span><span class="ab-t"><b>${esc(p.problemLabel || 'The problem')}</b>${pts(p, 'ab-d', 'problem') || '<span class="ab-d lc-muted">What\'s wrong or missing</span>'}</span><span class="ab-s"></span></div>
          ${gaps.map(gapRow).join('')}${add('gap')}</div></div>
        <div class="ab-move" title="${esc(CARS[2].name)}: ${esc(CARS[2].what)}"><span class="mv">3</span><div class="ab-body">${qs.map(qRow).join('')}${add('question')}</div></div>
      </div>
    </div>`
  }

  /* ── Story as cards: gaps on the left, questions on the right, in reading sizes ── */
  // The first Story's layout, quieter: a card is its number, its text in a size you read, and one line of state.
  // No dropdowns or pickers here: the number opens the side panel with every field and link.
  function storyCards(p, no, risks) {
    const gaps = m.gaps(p.ref)
    const qs = m.questions(p.ref)
    if (!qs.length && !gaps.length && !ui.adding) return storyStart(p)
    const say = (ref) => risks.filter((r) => r.ref === ref && r.kind === 'story').map((r) => r.text)
    const head = (r) => `<button class="rowno mono big-no" data-sel="${esc(r.ref)}" title="Open">${esc(no.get(r.ref))}</button>`
    const gapCard = (g) => {
      const s = gState(g)
      const by = m.closedBy(g)
      return `<div class="sc g${s.warn ? ' warnb' : ''}${ui.side === g.ref ? ' sel' : ''}">
        <div class="r">${head(g)}<div class="sc-stack"><button class="story-label" data-sel="${esc(g.ref)}" title="${esc(g.title)}">${esc(g.label || clip(g.title, 60))}</button>${pts(g, 'sc-full')}</div></div>
        <div class="foot">${s.warn ? `<span class="lc-warn" title="${esc(say(g.ref).join('\n'))}">${esc(s.text)}</span>` : `<span class="lc-muted">closed by</span> ${by.map((q) => `<button class="cno" data-sel="${esc(q.ref)}" title="${esc(q.title)}">${esc(no.get(q.ref))}</button>`).join('')}`}<span class="spacer"></span>${g.kind ? `<span class="lc-muted">${esc(G_KIND[g.kind] ?? g.kind)}</span>` : ''}</div>
      </div>`
    }
    const qCard = (q) => {
      const s = qState(q)
      const st = q.status || 'open'
      const cs = m.claimsFor(q).filter(({ c }) => c.status !== 'cut')
      const direct = cs.filter((x) => !x.via)
      const claimLine = (c, sub) => `<button class="cl${sub ? ' sub' : ''}" data-sel="${esc(c.ref)}" title="${esc(c.statement || c.title)}"><span class="mono no">${esc(no.get(c.ref))}</span><span class="cl-t">${esc(c.title || c.statement)}</span><span class="cst st-${esc(c.status)}" title="${esc(C_STATUS[c.status] ?? c.status)}">${C_GLYPH[c.status] ?? ''}</span></button>`
      return `<div class="sc q st-${esc(st)}${s.warn ? ' warnb' : ''}${ui.side === q.ref ? ' sel' : ''}">
        <div class="r">${head(q)}<span class="spacer"></span>${q.verdict ? `<span class="verdict">${esc(q.verdict)}</span>` : ''}<span class="tiny ${st === 'answered' ? 'lc-ok' : 'lc-muted'}">${Q_GLYPH[st] ?? ''} ${esc((Q_STATUS[st] ?? st).toLowerCase())}</span></div>
        <button class="story-label q-label" data-sel="${esc(q.ref)}" title="${esc(q.title)}">${esc(q.label || clip(q.title, 60))}</button>
        ${pts(q, 'sc-full')}
        ${q.answer ? `<div class="sc-a" title="${esc(q.answer)}">${esc(answerRest(q))}</div>` : ''}
        ${direct.length ? `<div class="cls">${direct.map(({ c }) => `${claimLine(c, false)}${cs.filter((x) => x.via?.ref === c.ref).map((x) => claimLine(x.c, true)).join('')}`).join('')}</div>` : ''}
        ${s.warn ? `<div class="foot"><span class="lc-warn" title="${esc(say(q.ref).join('\n'))}">${esc(s.text)}</span></div>` : ''}
      </div>`
    }
    const add = (kind) => (ui.adding === kind
      ? `<input class="ghost addx-in" data-add="${kind}" data-ref="${esc(p.ref)}" placeholder="${kind === 'gap' ? 'What prior work doesn\'t do… (Enter · Esc)' : 'A question the paper answers… (Enter · Esc)'}" aria-label="New ${kind}">`
      : `<button class="addx" data-act="${kind === 'gap' ? 'add-gap' : 'add-q'}">+ ${kind === 'gap' ? 'Gap' : 'Question'}</button>`)
    return `<div class="cards">
      <section class="move"><div class="colh" title="${esc(CARS[0].what)}"><span class="mv">1</span> ${esc(CARS[0].name)}</div>
        <div class="sc p${ui.side === p.ref ? ' sel' : ''}">
          <div class="r"><button class="rowno mono big-no" data-sel="${esc(p.ref)}" title="Open">F</button><div class="sc-stack">
            <button class="story-label q-label" data-sel="${esc(p.ref)}">${esc(p.territoryLabel || 'The field')}</button>
            ${pts(p, 'sc-full', 'field') || '<div class="sc-full lc-muted">Why the topic matters, what is known: open it to write it</div>'}
          </div></div>
        </div>
      </section>
      <div class="two-col">
        <section><div class="colh" title="${esc(CARS[1].what)}"><span class="mv">2</span> ${esc(CARS[1].name)} <span class="lc-muted sub">gaps</span><span class="spacer"></span><span class="mono lc-muted">${gaps.length}</span></div>
          <div class="sc p${p.problem || p.problemPoints ? '' : ' warnb'}${ui.side === p.ref ? ' sel' : ''}">
            <div class="r"><button class="rowno mono big-no" data-sel="${esc(p.ref)}" title="Open">P</button><div class="sc-stack">
              <button class="story-label" data-sel="${esc(p.ref)}">${esc(p.problemLabel || 'The problem')}</button>
              ${pts(p, 'sc-full', 'problem') || '<div class="sc-full lc-muted">What\'s wrong or missing: open it to write it</div>'}
            </div></div>
          </div>${gaps.map(gapCard).join('')}${add('gap')}</section>
        <section><div class="colh" title="${esc(CARS[2].what)}"><span class="mv">3</span> ${esc(CARS[2].name)} <span class="lc-muted sub">questions</span><span class="spacer"></span><span class="mono lc-muted">${qs.length}</span></div>${qs.map(qCard).join('')}${add('question')}</section>
      </div>
    </div>`
  }

  const claimChip = (c, no) => `<button class="cno st-${esc(c.status)}" data-sel="${esc(c.ref)}" title="${esc(c.title || c.statement)} · ${esc(C_STATUS[c.status] ?? c.status)}">${esc(no.get(c.ref))}<span class="cst st-${esc(c.status)}">${C_GLYPH[c.status] ?? ''}</span></button>`
  /** A paper with no gaps or questions yet: one question to start from. */
  function storyStart(p) {
    return `<div class="start">
        <div style="font-size:16px;font-weight:600">What does the paper ask?</div>
        <div class="lc-muted">Start with one question. Gaps and claims hang off it as you go.</div>
        <input data-add="question" data-ref="${esc(p.ref)}" placeholder="e.g. Does hubness explain probe disagreement? (Enter)" aria-label="First question">
      </div>`
  }

  /* ── Map: the paper as a knowledge graph, top-down ── */
  // A tree by "part of": the paper → its sections → their claims and exhibits → a claim's objections. Each node is a
  // number, a name cut to one line and a few words of state; the full text is its tooltip and the side panel.
  // Dashed arcs are the argument's links across the tree: a main claim serves a contribution.
  const NW = 236, NH = 52, SX = 14, SY = 64, LEFT = 124
  /** The paper's tree by "part of", shared by the graph and the outline. */
  const kids = (r) => {
    if (r.type === T.paper) return m.imrad(r.ref).map(({ part, sections }) => ({ ref: `imrad:${part.id}`, type: 'imrad', part, sections, title: part.name }))
    if (r.type === 'imrad') return r.sections
    if (r.type === T.section) return [...m.claims(r.ref).filter((c) => c.status !== 'cut'), ...m.exhibits(r.ref)]
    if (r.type === T.claim) return m.objections(r.ref)
    return []
  }
  /** A node's number, name and few words of state, as the graph and the outline show it. */
  function nodeInfo(p, r, no, nums) {
    let num = no.get(r.ref) ?? '', name = r.title || r.statement || '', state = '', warn = false, cls = ''
    if (r.type === T.paper) { state = (P_STATUS[r.status] ?? '').toLowerCase() }
    else if (r.type === 'imrad') { num = r.part.id; state = r.sections.length ? `${r.sections.length} section${r.sections.length === 1 ? '' : 's'}` : '! none yet'; warn = !r.sections.length; cls = r.sections.length ? '' : 'empty' }
    else if (r.type === T.section) { state = (S_KIND[r.kind] ?? '').toLowerCase() }
    else if (r.type === T.claim) {
      const g = m.glance(r, { due: m.dueOf(p) })
      warn = g.issues.length > 0
      state = `${C_GLYPH[r.status] ?? ''} ${(ROLES[r.role] ?? '').toLowerCase()}${warn ? ` · ${g.issues.length}⚑` : ''}`
      cls = `st-${r.status}${r.role === 'contribution' ? ' contrib' : ''}`
    } else if (r.type === T.exhibit) { num = nums.get(r.ref) ?? ''; name = r.title || (m.exhibitOf(r) && rec(m.exhibitOf(r).o)?.title) || 'Exhibit'; state = r.placement === 'appendix' ? 'appendix' : 'main text' }
    else if (r.type === T.objection) { state = (O_STATUS[r.status] ?? r.status ?? '').toLowerCase(); warn = r.status === 'open' }
    return { num, name, state, warn, cls }
  }
  const nodeTarget = (p, r) => (r.type === 'imrad' ? (r.sections.length ? '' : `data-act="add-sec" data-kind="${esc(r.part.kinds[0])}"`)
    : r.type === T.exhibit ? `data-go="${esc(href({ p: p.id, v: 'exhibits' }))}"` : `data-sel="${esc(r.ref)}"`)
  const addSecInput = (p) => (ui.adding === 'section' ? `<input class="ghost addx-in" data-add="section" data-ref="${esc(p.ref)}" placeholder="${esc(ui.addKind ? `${IMRAD.find((x) => x.kinds.includes(ui.addKind))?.name ?? ''} section title…` : 'Section title…')} (Enter · Esc)" aria-label="New section">` : '')
  /* ── Outline: the same tree folded into a readable list, as the paper reads ── */
  function outline(p, no) {
    const nums = m.exhibitNumbers(p)
    const LVL = { imrad: 'o-part', [T.section]: 'o-sec', [T.claim]: 'o-claim', [T.exhibit]: 'o-ex', [T.objection]: 'o-obj' }
    const row = (r, depth) => {
      const ks = kids(r)
      const open = !ui.folded.has(r.ref)
      const i = nodeInfo(p, r, no, nums)
      const target = nodeTarget(p, r)
      return `<div class="orow ${LVL[r.type] ?? ''} ${i.cls}${i.warn ? ' warn' : ''}${ui.side === r.ref ? ' sel' : ''}" style="--d:${depth}">
          ${ks.length ? `<button class="fold" data-act="fold" data-ref="${esc(r.ref)}" aria-expanded="${open}" title="${open ? 'Fold' : 'Unfold'}">${open ? '▾' : '▸'}</button>` : '<span class="fold"></span>'}
          <button class="otxt" ${target} title="${esc(r.statement || i.name)}"><span class="mono no">${esc(i.num)}</span><span class="ot">${esc(i.name)}</span>${!open && ks.length ? `<span class="lc-muted ocount">${ks.length}</span>` : ''}</button>
          <span class="ost${i.warn ? ' lc-warn' : ''}">${esc(i.state)}</span>
        </div>${open ? ks.map((k) => row(k, depth + 1)).join('') : ''}`
    }
    return `<div class="outline-v">${kids(p).map((x) => row(x, 0)).join('')}${addSecInput(p)}</div>`
  }
  function graphMap(p, no) {
    const nums = m.exhibitNumbers(p)
    // tidy tree: leaves take the next slot, a parent sits over the middle of its children
    const nodes = [], edges = []
    let slot = 0
    const place = (r, depth) => {
      const n = { r, depth, x: 0 }
      nodes.push(n)
      const ks = kids(r).map((k) => { edges.push({ a: r.ref, b: k.ref, kind: 'part' }); return place(k, depth + 1) })
      n.x = ks.length ? (ks[0].x + ks[ks.length - 1].x) / 2 : slot++
      return n
    }
    place(p, 0)
    const at = new Map(nodes.map((n) => [n.r.ref, n]))
    for (const n of nodes) if (n.r.type === T.claim) { const s = m.servesOf(n.r); if (s && at.has(s)) edges.push({ a: n.r.ref, b: s, kind: 'serves' }) }
    const depth = Math.max(...nodes.map((n) => n.depth))
    const W = LEFT + Math.max(1, slot) * (NW + SX) + 20
    const H = (depth + 1) * (NH + SY) - SY + 40
    const X = (n) => LEFT + n.x * (NW + SX)
    const Y = (n) => 20 + n.depth * (NH + SY)
    const on = (e) => ui.side && (e.a === ui.side || e.b === ui.side)
    const path = (e) => {
      const a = at.get(e.a), b = at.get(e.b)
      if (e.kind === 'part') { const x1 = X(a) + NW / 2, y1 = Y(a) + NH, x2 = X(b) + NW / 2, y2 = Y(b), ym = (y1 + y2) / 2; return `M${x1},${y1} C${x1},${ym} ${x2},${ym} ${x2},${y2}` }
      const x1 = X(a) + NW / 2, x2 = X(b) + NW / 2, y = Y(a), lift = Math.min(60, 20 + Math.abs(x2 - x1) / 8)
      return `M${x1},${y} C${x1},${y - lift} ${x2},${y - lift} ${x2},${Y(b)}`
    }
    const LANES = ['Paper', 'IMRaD', 'Sections', 'Claims', 'Objections']
    const node = (n) => {
      const r = n.r
      const { num, name, state, warn, cls: st } = nodeInfo(p, r, no, nums)
      const cls = `${{ imrad: 'k-part', [T.paper]: 'k-paper', [T.section]: 'k-sec', [T.claim]: 'k-claim', [T.exhibit]: 'k-ex', [T.objection]: 'k-obj' }[r.type] ?? ''} ${st}`
      const tx = 10 + (num ? num.length * 7.6 + 8 : 0)
      const max = Math.floor((NW - tx - 8) / 7.4)
      return `<g class="gn ${cls}${warn ? ' warn' : ''}${ui.side === r.ref ? ' sel' : ''}" ${nodeTarget(p, r)} tabindex="0" role="button" transform="translate(${X(n)},${Y(n)})" aria-label="${esc(`${num} ${name}`)}">
        <title>${esc(`${num} ${r.statement || name}`)}</title>
        <rect class="box" width="${NW}" height="${NH}" rx="2"></rect><rect class="edge" width="3" height="${NH}"></rect>
        ${num ? `<text class="gno" x="10" y="21">${esc(num)}</text>` : ''}<text class="gt" x="${tx}" y="21">${esc(clip(name, max))}</text>
        <text class="gs" x="10" y="41">${esc(state)}</text>
      </g>`
    }
    return `<div class="gwrap"><svg class="gsvg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="The paper as a graph: sections, claims, figures and objections">
      ${LANES.slice(0, depth + 1).map((l, i) => `<text class="lane-t" x="0" y="${20 + i * (NH + SY) + NH / 2 + 4}">${esc(l.toUpperCase())}</text>`).join('')}
      ${edges.filter((e) => at.has(e.a) && at.has(e.b)).map((e) => `<path class="ge ${e.kind}${on(e) ? ' on' : ''}" d="${path(e)}"></path>`).join('')}
      ${nodes.map(node).join('')}
    </svg></div>
    <div class="glegend tiny lc-muted"><svg width="28" height="8"><path class="ge part" d="M0,4 H28"></path></svg> part of <svg width="28" height="8"><path class="ge serves" d="M0,4 H28"></path></svg> serves a contribution</div>
    ${addSecInput(p)}`
  }

  /* ── the side panel: the card you clicked, everything about it ── */
  function sideView(p, no, risks) {
    const r = rec(ui.side)
    if (!r) return ''
    const head = (kind) => `<div class="ph"><span class="mono no" style="font-size:12px">${esc(no.get(r.ref) ?? '')}</span><h2>${kind}</h2><span class="spacer"></span><button class="lc-btn sm" data-act="close" title="Close (Esc)">${icon('close', 'sm')}</button></div>`
    const checks = risks.filter((x) => x.ref === r.ref && x.kind === 'story')
    const checkList = checks.length ? `<div class="warns">${checks.map((x) => `<span>⚠ ${esc(x.text)}</span>`).join('')}</div>` : ''
    const seg = (field, opts, cur, glyph = {}) => `<div class="seg" role="group">${Object.entries(opts).map(([k, v]) => `<button class="${cur === k ? 'on' : ''}" data-act="set" data-k="${field}" data-v="${k}" data-ref="${esc(r.ref)}">${glyph[k] ? `${glyph[k]} ` : ''}${esc(v)}</button>`).join('')}</div>`
    const del = (what) => `<div class="sec"><button class="lc-btn sm danger" data-act="delete" data-ref="${esc(r.ref)}">Delete ${what}</button></div>`
    if (r.type === T.paper) {
      const unused = m.unusedLab(p)
      return `<section class="lc-panel side">${head('Paper')}<div class="body">
        <div class="sec"><div class="h"><span class="mv">1</span> The field</div>
          <div class="f"><label>Label</label><input class="ghost title-in" data-field="territoryLabel" data-ref="${esc(r.ref)}" value="${esc(r.territoryLabel ?? '')}" placeholder="e.g. Language changes over time" aria-label="Field label"></div>
          <div class="f"><label>Points <span class="lc-muted" style="text-transform:none;letter-spacing:0">one per line, in order</span></label><textarea class="ghost pts-in" rows="3" data-field="territoryPoints" data-ref="${esc(r.ref)}" placeholder="Why the topic matters&#10;What is known&#10;What prior work does">${esc(pointsOf(r, 'field').join('\n'))}</textarea></div></div>
        <div class="sec"><div class="h"><span class="mv">2</span> The problem</div>
          <div class="f"><label>Label</label><input class="ghost title-in" data-field="problemLabel" data-ref="${esc(r.ref)}" value="${esc(r.problemLabel ?? '')}" placeholder="e.g. No model between snapshots" aria-label="Problem label"></div>
          <div class="f"><label>Points <span class="lc-muted" style="text-transform:none;letter-spacing:0">one per line, in order</span></label><textarea class="ghost pts-in" rows="3" data-field="problemPoints" data-ref="${esc(r.ref)}" placeholder="What's wrong or missing&#10;What it costs">${esc(pointsOf(r, 'problem').join('\n'))}</textarea></div></div>
        <details class="f sent"><summary>Sentences for the paper</summary>
          <label>Why it matters</label><textarea class="ghost" rows="2" data-field="motivation" data-ref="${esc(r.ref)}" placeholder="Why the topic matters (centrality)">${esc(r.motivation ?? '')}</textarea>
          <label>Problem</label><textarea class="ghost" rows="3" data-field="problem" data-ref="${esc(r.ref)}" placeholder="What's wrong in the world, in a sentence or two">${esc(r.problem ?? '')}</textarea></details>
        <div class="f"><label>Aim</label><textarea class="ghost" rows="2" data-field="aim" data-ref="${esc(r.ref)}" placeholder="What the paper sets out to show">${esc(r.aim ?? '')}</textarea></div>
        ${r.gap ? `<div class="f"><label>Gap (older free text)</label><input class="ghost" data-field="gap" data-ref="${esc(r.ref)}" value="${esc(r.gap)}"></div>` : ''}
        ${detailsView(r)}
        ${unused.length ? `<div class="sec"><div class="h">Lab questions not in this paper <span class="spacer"></span><span class="mono">${unused.length}</span></div>${unused.map((x) => `<div class="tiny"><span class="no">${esc(x.label)}</span> ${esc(x.rec?.title ?? '')}</div>`).join('')}</div>` : ''}
      </div></section>`
    }
    if (r.type === T.gap) {
      const by = m.closedBy(r)
      return `<section class="lc-panel side">${head('Gap')}<div class="body">
        <div class="f"><label>Short label</label><input class="ghost title-in" data-field="label" data-ref="${esc(r.ref)}" value="${esc(r.label ?? '')}" placeholder="Shown in the overview; blank uses a shortened title"></div>
        <div class="f"><label>Points <span class="lc-muted" style="text-transform:none;letter-spacing:0">one per line, in order</span></label><textarea class="ghost pts-in" rows="3" data-field="points" data-ref="${esc(r.ref)}" placeholder="What prior work does&#10;What it leaves out&#10;Why that matters">${esc(pointsOf(r).join('\n'))}</textarea></div>
        <details class="f sent"><summary>Sentence for the paper</summary><textarea class="ghost" rows="3" data-field="title" data-ref="${esc(r.ref)}" placeholder="What prior work doesn't do" aria-label="Gap">${esc(r.title)}</textarea></details>
        ${checkList}
        <div class="f"><label>Kind</label>${seg('kind', G_KIND, r.kind)}</div>
        <div class="f"><label>Cites</label><input class="ghost mono" data-field="cites" data-ref="${esc(r.ref)}" value="${esc(r.cites ?? '')}" placeholder="Citation keys of the prior work that leaves it"></div>
        <div class="f"><label>Closed by</label><div class="chips">${by.map((q) => `<button class="cchip" data-sel="${esc(q.ref)}" title="${esc(q.title)}"><span class="no">${esc(no.get(q.ref))}</span> ${esc(clip(q.title, 40))}</button>`).join('') || '<span class="lc-muted tiny">No question yet: open a question and tick this gap.</span>'}</div></div>
        ${del('gap')}
      </div></section>`
    }
    if (r.type === T.question) {
      const q = r
      const qs = m.questions(p.ref)
      const i = qs.findIndex((x) => x.ref === q.ref)
      const gaps = m.gaps(p.ref)
      const closes = new Set(m.closesOf(q))
      const cs = m.claimsFor(q)
      const labs = m.labQuestionsOf(q)
      const labPool = labOptions(p, (x) => x.type === LAB.question)
      const linkable = m.allClaims(p.ref).filter(({ c }) => c.status !== 'cut' && (c.role === 'contribution' || c.role === 'main') && !cs.some((x) => x.c.ref === c.ref))
      return `<section class="lc-panel side">${head('Question')}<div class="body">
        <div class="f"><label>Short label</label><input class="ghost title-in" data-field="label" data-ref="${esc(q.ref)}" value="${esc(q.label ?? '')}" placeholder="Shown in the overview; blank uses a shortened title"></div>
        <div class="f"><label>Points <span class="lc-muted" style="text-transform:none;letter-spacing:0">one per line, in order</span></label><textarea class="ghost pts-in" rows="3" data-field="points" data-ref="${esc(q.ref)}" placeholder="What we ask&#10;Under which conditions">${esc(pointsOf(q).join('\n'))}</textarea></div>
        <details class="f sent"><summary>Sentence for the paper</summary><textarea class="ghost" rows="3" data-field="title" data-ref="${esc(q.ref)}" placeholder="The paper's question" aria-label="Question">${esc(q.title)}</textarea></details>
        ${seg('status', Q_STATUS, q.status || 'open', Q_GLYPH)}
        ${checkList}
        <div class="f"><label>Verdict</label><div class="chips">${['Yes', 'Partly', 'Mixed', 'No'].map((v) => `<button class="tog${q.verdict === v ? ' on' : ''}" data-act="set" data-k="verdict" data-v="${q.verdict === v ? '' : v}" data-ref="${esc(q.ref)}">${v}</button>`).join('')}</div></div>
        <div class="f"><label>Answer</label><textarea class="ghost" rows="2" data-field="answer" data-ref="${esc(q.ref)}" placeholder="The paper's answer, in one sentence">${esc(q.answer ?? '')}</textarea></div>
        ${gaps.length ? `<div class="f"><label>Closes</label><div class="chips">${gaps.map((g) => `<button class="tog${closes.has(g.ref) ? ' on' : ''}" data-act="closes" data-ref="${esc(q.ref)}" data-gap="${esc(g.ref)}" aria-pressed="${closes.has(g.ref)}" title="${esc(g.title)}">${esc(no.get(g.ref))}</button>`).join('')}</div></div>` : ''}
        <div class="sec"><div class="h">Answered by</div>
          ${cs.filter((x) => !x.via).map(({ c }) => `<div class="r"><button class="cchip st-${esc(c.status)}" data-sel="${esc(c.ref)}"><span class="no">${esc(no.get(c.ref))}</span> ${esc(clip(c.title || c.statement, 50))} ${C_GLYPH[c.status] ?? ''}</button><button class="x" data-act="unanswer" data-claim-ref="${esc(c.ref)}" title="It doesn't answer this question">×</button></div>`).join('')}
          ${linkable.length ? `<span class="pick"><select data-pick-qc="${esc(q.ref)}" aria-label="A claim"><option value="">+ A claim that answers it…</option>${linkable.map(({ c }) => `<option value="${esc(c.ref)}">${esc(no.get(c.ref))} ${esc(clip(c.title || c.statement, 50))}</option>`).join('')}</select><button class="lc-btn sm" data-act="answer" data-ref="${esc(q.ref)}">Link</button></span>` : ''}
        </div>
        ${labPool || labs.length ? `<div class="sec"><div class="h">Draws on the lab</div>
          ${labs.map((x) => `<span class="lq"><span class="no">${esc(labName(x.ref) || '?')}</span> ${esc(clip(x.rec?.title ?? 'deleted', 40))}<button class="x" data-act="q-lab-rm" data-ref="${esc(q.ref)}" data-lab="${esc(x.ref)}" title="Remove">×</button></span>`).join('')}
          ${labPool ? `<span class="pick"><select data-pick-lq="${esc(q.ref)}" aria-label="A lab question"><option value="">+ A lab question…</option>${labPool}</select><button class="lc-btn sm" data-act="q-lab" data-ref="${esc(q.ref)}">Link</button></span>` : ''}
        </div>` : ''}
        <div class="sec"><div class="chips">${seg('role', Q_ROLE, q.role || 'primary')}<span class="spacer"></span>
          <button class="lc-btn sm" data-act="q-move" data-ref="${esc(q.ref)}" data-d="-1" title="Earlier"${i === 0 ? ' disabled' : ''}>↑</button><button class="lc-btn sm" data-act="q-move" data-ref="${esc(q.ref)}" data-d="1" title="Later"${i === qs.length - 1 ? ' disabled' : ''}>↓</button>
          <button class="lc-btn sm danger" data-act="delete" data-ref="${esc(q.ref)}" title="Delete question">${icon('delete', 'sm')}</button></div></div>
      </div></section>`
    }
    if (r.type === T.section) {
      const cs = m.claims(r.ref).filter((c) => c.status !== 'cut')
      return `<section class="lc-panel side">${head('Section')}<div class="body">
        <input class="ghost title-in" data-field="title" data-ref="${esc(r.ref)}" value="${esc(r.title)}" aria-label="Section title">
        <div class="f"><label>Kind</label>${seg('kind', S_KIND, r.kind)}</div>
        <div class="sec"><div class="h">Claims <span class="spacer"></span><span class="mono">${cs.length}</span></div>
          <div class="chips">${cs.map((c) => claimChip(c, no)).join('')}</div>
          <input class="ghost" data-add="claim" data-ref="${esc(r.ref)}" placeholder="+ Claim (Enter)" aria-label="New claim"></div>
        ${del('section')}
      </div></section>`
    }
    if (r.type === T.objection) {
      return `<section class="lc-panel side">${head('Objection')}<div class="body">
        <textarea class="ghost title-in" rows="2" data-field="title" data-ref="${esc(r.ref)}" placeholder="What a reviewer will say" aria-label="Objection">${esc(r.title)}</textarea>
        ${seg('status', O_STATUS, r.status)}
        <div class="f"><label>Our answer</label><textarea class="ghost" rows="3" data-field="answer" data-ref="${esc(r.ref)}">${esc(r.answer ?? '')}</textarea></div>
        ${del('objection')}
      </div></section>`
    }
    if (r.type === T.claim) {
      const c = r
      const g = m.glance(c, { due: m.dueOf(p) })
      return `<section class="lc-panel side">${head(ROLES[c.role] ?? 'Claim')}<div class="body">
        <textarea class="ghost title-in" rows="3" data-field="statement" data-ref="${esc(c.ref)}" placeholder="The claim as it would read in the paper" aria-label="Claim">${esc(c.statement || c.title)}</textarea>
        ${seg('status', Object.fromEntries(Object.entries(C_STATUS).filter(([k]) => k !== 'cut')), c.status, C_GLYPH)}
        ${g.issues.length ? `<div class="warns">${g.issues.map((x) => `<span>⚠ ${esc(x.text)}</span>`).join('')}</div>` : ''}
        <div class="tiny lc-muted mono">${g.backing.length} backing · ${g.against.length} against${g.open.length ? ` · ${g.open.length} open objection${g.open.length === 1 ? '' : 's'}` : ''}</div>
        <button class="lc-btn" data-claim="${esc(c.ref)}">Evidence and objections ${icon('chevron_right', 'sm')}</button>
      </div></section>`
    }
    return ''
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
    const t = e.target.closest('[data-go],[data-act],[data-claim],[data-sel]')
    if (!t || !el.contains(t)) return
    const act = t.dataset.act
    if (!act && t.dataset.claim) {
      ui.sel = t.dataset.claim
      if (view !== 'argument') { lc.ui.navigate(href({ p: paper()?.id, c: rec(ui.sel)?.id, v: 'argument' })); return }
      render(); focusSoon(`.crow[data-claim="${CSS.escape(ui.sel)}"]`); return
    }
    if (!act && t.dataset.go) { e.preventDefault(); lc.ui.navigate(t.dataset.go); return }
    if (!act && t.dataset.sel) { ui.side = ui.side === t.dataset.sel ? null : t.dataset.sel; render(); focusSoon(`[data-sel="${CSS.escape(t.dataset.sel)}"]`); return }
    const r = rec(t.dataset.ref)
    const c = rec(ui.sel)
    try {
      if (act === 'new-paper') { ui.newPaper = true; render(); focusSoon('[data-add="paper"]') }
      else if (act === 'details') { const p = paper(); if (view !== 'story') { lc.ui.navigate(href({ p: p.id, s: p.id })); return } ui.side = ui.side === p.ref ? null : p.ref; render() }
      else if (act === 'close') { ui.side = null; render() }
      else if (act === 'story-open') { ui.storyOpen = !ui.storyOpen; render() }
      else if (act === 'add-mot') { ui.mot = true; render(); focusSoon('[data-field="motivation"]') }
      else if (act === 'add-sec') { ui.adding = 'section'; ui.addKind = t.dataset.kind ?? ''; render(); focusSoon('[data-add="section"]') }
      else if (act === 'fold') { const k = t.dataset.ref; if (ui.folded.has(k)) ui.folded.delete(k); else ui.folded.add(k); render() }
      else if (act === 'add-gap' || act === 'add-q') { ui.adding = act === 'add-gap' ? 'gap' : 'question'; render(); focusSoon(`[data-add="${ui.adding}"]`) }
      else if (act === 'export') { ui.exportMenu = !ui.exportMenu; render() }
      else if (act === 'exp') { ui.exportMenu = false; render(); await exportSkeleton(t.dataset.fmt, t.dataset.how) }
      else if (act === 'add-claim') { ui.adding = t.dataset.ref; render(); focusSoon('[data-add="claim"]') }
      else if (act === 'add-section') { ui.addKind = ''; ui.adding = 'section'; render(); focusSoon('[data-add="section"]') }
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
      if (ui.side) { ui.side = null; render(); return }
    }
    // the outline: ↑/↓ between claims
    if (t.classList?.contains('crow') && (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter')) {
      e.preventDefault()
      const rows = [...el.querySelectorAll('.crow')]
      const next = e.key === 'Enter' ? t : rows[rows.indexOf(t) + (e.key === 'ArrowDown' ? 1 : -1)]
      if (next) { ui.sel = next.dataset.claim; render(); focusSoon(`.crow[data-claim="${CSS.escape(ui.sel)}"]`) }
      return
    }
    if ((e.key === 'Enter' || e.key === ' ') && (t.classList?.contains('ab-row') || t.classList?.contains('gn')) && (t.dataset.sel || t.dataset.go || t.dataset.act)) { e.preventDefault(); t.click(); return }
    if (e.key !== 'Enter' || e.isComposing || !t.dataset?.add) return
    e.preventDefault()
    const v = t.value.trim()
    if (!v) return
    try {
      const kind = t.dataset.add
      if (kind === 'paper') { const p = m.addPaper(v); ui.newPaper = false; lc.ui.navigate(href({ p: p.id })); return }
      if (kind === 'section') { m.addSection(t.dataset.ref, v, ui.addKind ?? ''); ui.adding = null; ui.addKind = ''; render(); return }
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
