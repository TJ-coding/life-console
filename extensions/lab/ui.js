// The research lab's page (/m/lab) and its Today card. Plain DOM, no framework: views are strings, events are
// delegated from the page's root, and the page redraws when records change (but never under the cursor).
//
// Questions each view answers (docs/DESIGN.md), in order:
//   Lab:        what's due next? which projects need me? what is running?
//   Project:    which questions are still open? what is each one's experiment doing?
//   Question:   is it answered, and by which evidence?
//   Experiment: what is the plan, what happened, and what backs the result?
import { makeModel, Q_STATUS, X_STATUS, STAGES, OUTCOMES, isOpen, daysTo, todayISO, questionGlance, T } from './model.js'
import { figureTex, tableTex, parseCsv, bytes, tex } from './latex.js'

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const opts = (map, cur) => Object.entries(map).map(([k, v]) => `<option value="${esc(k)}"${k === (cur ?? '') ? ' selected' : ''}>${esc(v)}</option>`).join('')
const PAGE = '/m/lab'
const href = (q) => `${PAGE}?${new URLSearchParams(Object.entries(q).filter(([, v]) => v)).toString()}`

/** "in 3d" / "today" / "2d late", and how urgent it is. */
function due(date, today = todayISO()) {
  const n = daysTo(date, today)
  if (n === null) return { text: '', cls: '' }
  return { text: n < 0 ? `${-n}d late` : n === 0 ? 'today' : `in ${n}d`, cls: n < 0 ? 'lc-danger' : n <= 2 ? 'lc-warn' : 'lc-muted' }
}
const xChip = (x) => `<span class="lc-chip st st-${esc(x.status)}">${esc(X_STATUS[x.status] ?? x.status)}</span>`
const qChip = (q, g) => g?.needsEvidence
  ? '<span class="lc-chip lc-warn" title="Marked answered, but no evidence is linked to it">Needs evidence</span>'
  : `<span class="lc-chip st st-${esc(q.status)}">${esc(Q_STATUS[q.status] ?? q.status)}</span>`
const outcomeMark = (x) => ({ supports: '<span class="lc-ok" title="Supports the hypothesis">✓</span>', refutes: '<span class="lc-danger" title="Refutes the hypothesis">✗</span>', inconclusive: '<span class="lc-warn" title="Inconclusive">~</span>' }[x.outcome] ?? '')

export const STYLES = `
.lab { display: flex; flex-direction: column; gap: 12px; }
.lab .crumbs { font-size: 13px; }
.lab .crumbs a { color: var(--muted); text-decoration: none; cursor: pointer; }
.lab .crumbs a:hover { color: var(--text); }
.lab .hero { display: flex; flex-direction: row; align-items: center; justify-content: space-between; text-align: left; gap: 16px; padding: 16px 20px; border-left: 3px solid var(--border); cursor: pointer; }
.lab .hero.lc-warn-b { border-left-color: var(--warn); } .lab .hero.lc-danger-b { border-left-color: var(--danger); }
.lab .hero .what { flex: 1; min-width: 0; }
.lab .hero .ttl { font-size: 22px; font-weight: 600; line-height: 28px; }
.lab .hero .big { font: 700 34px/1 var(--mono, monospace); }
.lab .rows { display: flex; flex-direction: column; }
.lab .r { display: grid; grid-template-columns: auto 1fr auto auto; gap: 10px; align-items: center; padding: 10px 4px; border-top: 1px solid var(--border); font-size: 15px; cursor: pointer; }
.lab .r:first-child { border-top: 0; }
.lab .r:hover { background: var(--surface-2); }
.lab .r .sub { font-size: 13px; color: var(--muted); }
.lab .r.x { padding-left: 28px; font-size: 14px; }
.lab .add { width: 100%; margin-top: 8px; }
.lab .grid2 { display: grid; grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr); gap: 12px; align-items: start; }
.lab .fields { display: grid; grid-template-columns: 140px 1fr; gap: 8px 12px; align-items: center; }
.lab .fields label { font-size: 12px; color: var(--muted); text-transform: uppercase; letter-spacing: .04em; }
.lab .fields textarea { min-height: 56px; resize: vertical; }
.lab input, .lab select, .lab textarea { width: 100%; box-sizing: border-box; }
.lab input.title { font-size: 22px; font-weight: 600; }
.lab .st-running, .lab .st-analysing, .lab .st-testing { color: var(--info, var(--accent)); border-color: currentColor; }
.lab .st-done, .lab .st-answered { color: var(--ok, var(--muted)); }
.lab .st-abandoned, .lab .st-dropped { opacity: .6; }
.lab .drop { border: 1px dashed var(--border); border-radius: 4px; padding: 14px; text-align: center; color: var(--muted); font-size: 13px; }
.lab .drop.over { border-color: var(--accent); color: var(--text); }
.lab .ev { display: grid; grid-template-columns: 96px 1fr; gap: 10px; padding: 10px 0; border-top: 1px solid var(--border); }
.lab .ev .thumb { width: 96px; height: 72px; object-fit: contain; background: var(--surface-2); border: 1px solid var(--border); display: flex; align-items: center; justify-content: center; font: 600 12px var(--mono, monospace); color: var(--muted); }
.lab .ev .acts { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }
.lab .log li { padding: 6px 0; border-top: 1px solid var(--border); font-size: 14px; display: flex; gap: 10px; }
.lab .log { list-style: none; margin: 0; padding: 0; }
.lab .log .when { white-space: nowrap; }
.lab .tbl { width: 100%; border-collapse: collapse; font-size: 12px; margin-top: 6px; }
.lab .tbl td, .lab .tbl th { border-bottom: 1px solid var(--border); padding: 2px 6px; text-align: left; }
.lab .empty { color: var(--muted); font-size: 14px; padding: 8px 0; }
@media (max-width: 700px) {
  .lab .grid2 { grid-template-columns: 1fr; }
  .lab .fields { grid-template-columns: 1fr; }
  .lab .hero .big { font-size: 26px; }
  .lab .r { grid-template-columns: auto 1fr auto; } .lab .r .hide-sm { display: none; }
}
`

/* ── views ── */
function homeView(m) {
  const open = m.openExperiments()
  const next = open.find((o) => o.x.due)
  const d = next ? due(next.x.due) : null
  const projects = m.projects()
  const hero = next ? `
    <section class="lc-panel hero ${d.cls === 'lc-danger' ? 'lc-danger-b' : d.cls === 'lc-warn' ? 'lc-warn-b' : ''}" data-go="${esc(href({ p: next.p.id, x: next.x.id }))}" role="link" tabindex="0">
      <div class="what">
        <div class="lc-label">Next experiment due ${xChip(next.x)}</div>
        <div class="ttl">${esc(next.x.title)}</div>
        <div class="lc-muted lc-small">${esc(next.q.title)} · ${esc(next.p.title)}</div>
      </div>
      <div class="big ${d.cls}">${esc(d.text)}</div>
    </section>` : ''
  const projRows = projects.map((p) => {
    const qs = m.questions(p.ref)
    const answered = qs.filter((q) => q.status === 'answered').length
    const xs = qs.flatMap((q) => m.experiments(q.ref))
    const running = xs.filter((x) => x.status === 'running' || x.status === 'analysing').length
    const nextX = xs.filter((x) => isOpen(x) && x.due).sort((a, b) => a.due.localeCompare(b.due))[0]
    const nd = nextX ? due(nextX.due) : null
    return `<div class="r" data-go="${esc(href({ p: p.id }))}" role="link" tabindex="0">
      <span class="lc-chip">${esc(STAGES[p.stage] ?? p.stage)}</span>
      <span><div>${esc(p.title)}</div><div class="sub">${esc(p.aim || '')}</div></span>
      <span class="sub lc-mono hide-sm">RQ ${answered}/${qs.length} answered${running ? ` · ${running} running` : ''}</span>
      <span class="lc-mono lc-small ${nd?.cls ?? ''}">${nd ? esc(nd.text) : ''}</span>
    </div>`
  }).join('')
  const openRows = open.slice(0, 12).map(({ x, q, p }) => {
    const dd = due(x.due)
    return `<div class="r" data-go="${esc(href({ p: p.id, x: x.id }))}" role="link" tabindex="0">${xChip(x)}<span><div>${esc(x.title)}</div><div class="sub">${esc(q.title)} · ${esc(p.title)}</div></span><span class="hide-sm"></span><span class="lc-mono lc-small ${dd.cls}">${esc(dd.text)}</span></div>`
  }).join('')
  return `<div class="lab">
    ${hero}
    <section class="lc-panel">
      <div class="lc-panel-h"><span class="lc-label">Research projects</span><span class="lc-spacer"></span><span class="lc-muted lc-small lc-mono">${projects.length}</span></div>
      <div class="lc-panel-b">
        <div class="rows">${projRows || '<div class="empty">No projects yet. A project holds research questions; each question holds the experiments that answer it.</div>'}</div>
        <input class="add" data-add="project" placeholder="New project… (Enter)" aria-label="New project">
      </div>
    </section>
    ${open.length ? `<section class="lc-panel"><div class="lc-panel-h"><span class="lc-label">Open experiments</span><span class="lc-spacer"></span><span class="lc-muted lc-small lc-mono">${open.length}</span></div><div class="lc-panel-b"><div class="rows">${openRows}</div></div></section>` : ''}
  </div>`
}

function projectView(m, p) {
  const plans = m.plans()
  const planRef = m.planOf(p)
  const planId = planRef ? m.get(planRef)?.id : ''
  const qs = m.questions(p.ref)
  const qBlocks = qs.map((q) => {
    const g = questionGlance(m, q)
    const xs = m.experiments(q.ref).map((x) => {
      const d = isOpen(x) ? due(x.due) : { text: '', cls: '' }
      return `<div class="r x" data-go="${esc(href({ p: p.id, x: x.id }))}" role="link" tabindex="0">${xChip(x)}<span>${esc(x.title)} ${outcomeMark(x)}</span><span class="sub hide-sm">${m.evidence(x.ref).length ? `${m.evidence(x.ref).length} evidence` : ''}</span><span class="lc-mono lc-small ${d.cls}">${esc(d.text)}</span></div>`
    }).join('')
    return `<div class="r" data-go="${esc(href({ p: p.id, q: q.id }))}" role="link" tabindex="0">${qChip(q, g)}<span><div>${esc(q.title)}</div>${q.answer ? `<div class="sub">${esc(q.answer)}</div>` : ''}</span><span class="sub lc-mono hide-sm">${g.experiments} exp${g.evidence ? ` · ${g.evidence} evidence` : ''}</span><span></span></div>
      ${xs}
      <div style="padding-left:28px"><input class="add" data-add="experiment" data-ref="${esc(q.ref)}" placeholder="Plan an experiment for this question… (Enter)" aria-label="New experiment"></div>`
  }).join('')
  return `<div class="lab">
    <div class="crumbs"><a data-go="${PAGE}">Research lab</a> /</div>
    <section class="lc-panel lc-panel-b">
      <input class="title" data-field="title" data-ref="${esc(p.ref)}" value="${esc(p.title)}" aria-label="Project title">
      <div class="fields" style="margin-top:10px">
        <label>Aim</label><input data-field="aim" data-ref="${esc(p.ref)}" value="${esc(p.aim)}" placeholder="What this project sets out to show, in one line">
        <label>Stage</label><select data-field="stage" data-ref="${esc(p.ref)}">${opts(STAGES, p.stage)}</select>
        <label>Venue</label><input data-field="venue" data-ref="${esc(p.ref)}" value="${esc(p.venue)}" placeholder="Where it will be published, e.g. ACL 2027">
        <label>Target date</label><input type="date" data-field="due" data-ref="${esc(p.ref)}" value="${esc(p.due)}">
        <label>Strategy plan</label><select data-act="plan" data-ref="${esc(p.ref)}"><option value="">None</option>${plans.map((pl) => `<option value="${esc(pl.ref)}"${pl.id === planId ? ' selected' : ''}>${esc(pl.id)} ${esc(pl.title)}</option>`).join('')}</select>
      </div>
      <div class="lc-row" style="margin-top:10px">${planId ? `<button class="lc-btn sm" data-go="/strategy/${esc(planId)}">Open ${esc(planId)}</button>` : ''}<span class="lc-spacer"></span><button class="lc-btn sm danger" data-act="delete" data-ref="${esc(p.ref)}">Delete project</button></div>
    </section>
    <section class="lc-panel">
      <div class="lc-panel-h"><span class="lc-label">Research questions</span><span class="lc-spacer"></span><span class="lc-muted lc-small lc-mono">${qs.filter((q) => q.status === 'answered').length}/${qs.length} answered</span></div>
      <div class="lc-panel-b">
        <div class="rows">${qBlocks || '<div class="empty">No research questions yet.</div>'}</div>
        <input class="add" data-add="question" data-ref="${esc(p.ref)}" placeholder="New research question… (Enter)" aria-label="New research question">
      </div>
    </section>
  </div>`
}

function evidenceCard(m, ev, { q, own = true } = {}) {
  const url = ev.fileId ? m.fileUrl(ev.fileId) : ''
  const thumb = ev.kind === 'figure' && /^image\//.test(ev.mime) ? `<img class="thumb" src="${esc(url)}" alt="${esc(ev.title)}" loading="lazy">` : `<div class="thumb">${esc((ev.name.split('.').pop() || 'file').toUpperCase())}</div>`
  return `<div class="ev">
    <a href="${esc(url)}" target="_blank" rel="noopener" title="Open ${esc(ev.name)}">${thumb}</a>
    <div>
      ${own ? `<input data-field="title" data-ref="${esc(ev.ref)}" value="${esc(ev.title)}" aria-label="Caption" placeholder="Caption">` : `<div>${esc(ev.title)}</div>`}
      <div class="lc-muted lc-small lc-mono">${esc(ev.kind)} · ${esc(ev.name)} · ${esc(bytes(ev.size))}</div>
      <div class="acts">
        <a class="lc-btn sm" href="${esc(m.fileUrl(ev.fileId, true))}" download="${esc(ev.name)}">Download</a>
        ${ev.kind === 'figure' || ev.kind === 'table' ? `<button class="lc-btn sm" data-act="latex" data-ref="${esc(ev.ref)}" title="Copy a LaTeX ${ev.kind} for your paper">Copy LaTeX</button>` : ''}
        ${ev.kind === 'table' ? `<button class="lc-btn sm" data-act="peek" data-ref="${esc(ev.ref)}">Preview</button>` : ''}
        ${q ? `<button class="lc-btn sm${m.supports(ev, q.ref) ? ' primary' : ''}" data-act="supports" data-ref="${esc(ev.ref)}" data-q="${esc(q.ref)}" title="This evidence answers the research question">${m.supports(ev, q.ref) ? '✓ Answers the question' : 'Answers the question?'}</button>` : ''}
        ${own ? `<button class="lc-btn sm danger" data-act="delete" data-ref="${esc(ev.ref)}" title="Delete this evidence and its file">Delete</button>` : ''}
      </div>
      <div class="peek" data-peek="${esc(ev.ref)}"></div>
    </div>
  </div>`
}

function questionView(m, p, q) {
  const g = questionGlance(m, q)
  const support = m.supporting(q.ref)
  const xs = m.experiments(q.ref)
  const fromExperiments = xs.flatMap((x) => m.evidence(x.ref)).filter((e) => !support.some((s) => s.id === e.id))
  return `<div class="lab">
    <div class="crumbs"><a data-go="${PAGE}">Research lab</a> / <a data-go="${esc(href({ p: p.id }))}">${esc(p.title)}</a> /</div>
    <section class="lc-panel lc-panel-b">
      <div class="lc-label">Research question ${qChip(q, g)}</div>
      <input class="title" data-field="title" data-ref="${esc(q.ref)}" value="${esc(q.title)}" aria-label="Research question">
      <div class="fields" style="margin-top:10px">
        <label>Status</label><select data-field="status" data-ref="${esc(q.ref)}">${opts(Q_STATUS, q.status)}</select>
        <label>Why it matters</label><textarea data-field="why" data-ref="${esc(q.ref)}" placeholder="The gap or motivation behind it">${esc(q.why)}</textarea>
        <label>Answer</label><textarea data-field="answer" data-ref="${esc(q.ref)}" placeholder="The finding, in one or two sentences, once you have it">${esc(q.answer)}</textarea>
      </div>
      <div class="lc-row" style="margin-top:10px"><span class="lc-spacer"></span><button class="lc-btn sm danger" data-act="delete" data-ref="${esc(q.ref)}">Delete question</button></div>
    </section>
    <div class="grid2">
      <section class="lc-panel">
        <div class="lc-panel-h"><span class="lc-label">Evidence that answers it</span><span class="lc-spacer"></span><span class="lc-mono lc-small ${g.needsEvidence ? 'lc-warn' : 'lc-muted'}">${support.length}</span></div>
        <div class="lc-panel-b">
          ${support.map((e) => evidenceCard(m, e, { q, own: false })).join('') || `<div class="empty">${g.needsEvidence ? 'Marked answered, but nothing backs it yet. ' : ''}Mark a figure or table from one of its experiments as answering it.</div>`}
          ${fromExperiments.length ? `<div class="lc-label" style="margin-top:12px">From its experiments</div>${fromExperiments.map((e) => evidenceCard(m, e, { q, own: false })).join('')}` : ''}
        </div>
      </section>
      <section class="lc-panel">
        <div class="lc-panel-h"><span class="lc-label">Experiments</span><span class="lc-spacer"></span><span class="lc-muted lc-small lc-mono">${xs.length}</span></div>
        <div class="lc-panel-b"><div class="rows">${xs.map((x) => { const d = isOpen(x) ? due(x.due) : { text: '', cls: '' }; return `<div class="r" data-go="${esc(href({ p: p.id, x: x.id }))}" role="link" tabindex="0">${xChip(x)}<span>${esc(x.title)} ${outcomeMark(x)}</span><span></span><span class="lc-mono lc-small ${d.cls}">${esc(d.text)}</span></div>` }).join('') || '<div class="empty">No experiments yet.</div>'}</div>
          <input class="add" data-add="experiment" data-ref="${esc(q.ref)}" placeholder="Plan an experiment… (Enter)" aria-label="New experiment">
        </div>
      </section>
    </div>
  </div>`
}

function experimentView(m, p, x) {
  const qRef = m.parentRef(x)
  const q = m.get(qRef)
  const allQs = m.questions(p.ref)
  const evs = m.evidence(x.ref)
  const todos = m.todos(x)
  const f = (field, label, ph = '', area = false) => `<label>${label}</label>${area
    ? `<textarea data-field="${field}" data-ref="${esc(x.ref)}" placeholder="${esc(ph)}">${esc(x[field])}</textarea>`
    : `<input data-field="${field}" data-ref="${esc(x.ref)}" value="${esc(x[field])}" placeholder="${esc(ph)}">`}`
  const d = isOpen(x) ? due(x.due) : { text: '', cls: '' }
  return `<div class="lab">
    <div class="crumbs"><a data-go="${PAGE}">Research lab</a> / <a data-go="${esc(href({ p: p.id }))}">${esc(p.title)}</a> / ${q ? `<a data-go="${esc(href({ p: p.id, q: q.id }))}">${esc(q.title)}</a> /` : ''}</div>
    <section class="lc-panel lc-panel-b">
      <div class="lc-label">Experiment ${xChip(x)} ${outcomeMark(x)} <span class="lc-mono ${d.cls}">${esc(d.text)}</span></div>
      <input class="title" data-field="title" data-ref="${esc(x.ref)}" value="${esc(x.title)}" aria-label="Experiment title">
    </section>
    <div class="grid2">
      <section class="lc-panel">
        <div class="lc-panel-h"><span class="lc-label">Plan</span></div>
        <div class="lc-panel-b fields">
          <label>Status</label><select data-field="status" data-ref="${esc(x.ref)}">${opts(X_STATUS, x.status)}</select>
          <label>Answers</label><select data-act="move" data-ref="${esc(x.ref)}">${allQs.map((qq) => `<option value="${esc(qq.ref)}"${qq.ref === qRef ? ' selected' : ''}>${esc(qq.title)}</option>`).join('')}</select>
          <label>Start</label><input type="date" data-field="start" data-ref="${esc(x.ref)}" value="${esc(x.start)}">
          <label>Due</label><input type="date" data-field="due" data-ref="${esc(x.ref)}" value="${esc(x.due)}" title="An open experiment's due date shows on Deadlines and Today">
          ${f('hypothesis', 'Hypothesis', 'If … then …, because …', true)}
          ${f('iv', 'Varies (IV)', 'What you change')}
          ${f('dv', 'Measures (DV)', 'What you measure: metric, benchmark')}
          ${f('controls', 'Controls', 'Held fixed; baselines')}
          ${f('method', 'Method', 'Data, models, procedure, compute', true)}
          ${f('success', 'Success if', 'The result that would support the hypothesis', true)}
        </div>
      </section>
      <div style="display:flex;flex-direction:column;gap:12px">
        <section class="lc-panel">
          <div class="lc-panel-h"><span class="lc-label">Result</span></div>
          <div class="lc-panel-b fields">
            <label>Outcome</label><select data-field="outcome" data-ref="${esc(x.ref)}">${opts(OUTCOMES, x.outcome)}</select>
            ${f('results', 'What happened', 'Numbers, observations, surprises', true)}
          </div>
        </section>
        <section class="lc-panel">
          <div class="lc-panel-h"><span class="lc-label">Evidence</span><span class="lc-spacer"></span><span class="lc-muted lc-small lc-mono">${evs.length}</span></div>
          <div class="lc-panel-b">
            <label class="drop" data-drop="${esc(x.ref)}">Drop figures, result tables or data here, or <u>choose files</u> (up to 10 MB each)
              <input type="file" multiple data-upload="${esc(x.ref)}" style="display:none"></label>
            ${evs.map((e) => evidenceCard(m, e, { q })).join('')}
          </div>
        </section>
        <section class="lc-panel">
          <div class="lc-panel-h"><span class="lc-label">Log</span></div>
          <div class="lc-panel-b">
            <input class="add" data-add="log" data-ref="${esc(x.ref)}" placeholder="What did you do? (Enter)" aria-label="Log entry" style="margin-top:0">
            <ul class="log">${(x.log ?? []).map((e) => `<li><span class="when lc-mono lc-muted lc-small">${esc(e.at.slice(0, 10))}</span><span style="flex:1">${esc(e.text)}</span><button class="lc-btn sm" data-act="unlog" data-ref="${esc(x.ref)}" data-id="${esc(e.id)}" title="Remove">×</button></li>`).join('')}</ul>
          </div>
        </section>
        <section class="lc-panel">
          <div class="lc-panel-h"><span class="lc-label">Next steps</span><span class="lc-spacer"></span><span class="lc-muted lc-small">on your planner</span></div>
          <div class="lc-panel-b">
            ${todos.map((t) => `<div class="lc-row lc-small" style="padding:4px 0"><span class="lc-icon">${t.done ? 'check_box' : 'check_box_outline_blank'}</span><span style="${t.done ? 'text-decoration:line-through;color:var(--muted)' : ''}">${esc(t.title)}</span></div>`).join('')}
            <input class="add" data-add="todo" data-ref="${esc(x.ref)}" placeholder="Add a next step to your todos… (Enter)" aria-label="Next step">
          </div>
        </section>
      </div>
    </div>
    <div class="lc-row"><span class="lc-spacer"></span><button class="lc-btn sm danger" data-act="delete" data-ref="${esc(x.ref)}">Delete experiment</button></div>
  </div>`
}

/* ── the page ── */
export function mountPage(el, lc, { query = {} } = {}) {
  const m = makeModel(lc)
  m.fileUrl = (id, download = false) => (id ? lc.files.url(id, { download }) : '')
  const root = el.getRootNode()
  const find = (type, id) => (id ? lc.data.list(type).find((r) => r.id === id) ?? null : null)
  const busy = () => { const a = root.activeElement; return a && el.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && a.type !== 'file' }
  let dirty = false

  function view() {
    const p = find(T.project, query.p)
    if (!p) return homeView(m)
    const x = find(T.experiment, query.x)
    if (x) return experimentView(m, p, x)
    const q = find(T.question, query.q)
    if (q) return questionView(m, p, q)
    return projectView(m, p)
  }
  function render() {
    dirty = false
    try { el.innerHTML = view() } catch (e) { el.innerHTML = `<p class="lc-danger">${esc(e.message)}</p>` }
  }
  const soon = () => { if (busy()) { dirty = true; return } render() }
  const fail = (e) => lc.ui.toast(e?.message ?? String(e))
  const rec = (ref) => (ref ? lc.data.get(ref) : null)

  async function upload(xRef, fileList) {
    const x = rec(xRef)
    for (const file of [...fileList]) {
      try { await m.addEvidence(x, file); lc.ui.toast(`Saved ${file.name}`) } catch (e) { fail(e) }
    }
  }
  async function latex(ev) {
    let text
    if (ev.kind === 'table') {
      const rows = parseCsv(await (await lc.files.blob(ev.fileId)).text(), { max: 200 })
      text = tableTex(rows, { caption: ev.title, label: ev.label || ev.title })
    } else text = figureTex({ name: ev.name, caption: ev.title, label: ev.label || ev.title })
    await navigator.clipboard.writeText(text)
    lc.ui.toast(ev.kind === 'table' ? 'LaTeX table copied' : `LaTeX figure copied: save the file as figures/${ev.name}`)
  }
  async function peek(ev, box) {
    if (box.innerHTML) { box.innerHTML = ''; return }
    const rows = parseCsv(await (await lc.files.blob(ev.fileId)).text(), { max: 12 })
    box.innerHTML = `<table class="tbl">${rows.map((r, i) => `<tr>${r.map((c) => (i ? `<td>${esc(c)}</td>` : `<th>${esc(c)}</th>`)).join('')}</tr>`).join('')}</table>`
  }

  const onClick = async (e) => {
    const t = e.target.closest('[data-go],[data-act]')
    if (!t || !el.contains(t)) return
    if (t.dataset.go) { e.preventDefault(); lc.ui.navigate(t.dataset.go); return }
    const act = t.dataset.act
    const r = rec(t.dataset.ref)
    try {
      if (act === 'delete' && r) {
        const what = { [T.project]: 'this project with its questions, experiments and evidence files', [T.question]: 'this question with its experiments and evidence files', [T.experiment]: 'this experiment with its evidence files', [T.evidence]: 'this evidence and its file' }[r.type]
        if (!confirm(`Delete ${what}? Todos stay on your planner.`)) return
        const back = r.type === T.project ? PAGE : r.type === T.evidence ? null : href({ p: query.p })
        await m.remove(r)
        if (back) lc.ui.navigate(back)
      } else if (act === 'supports' && r) m.toggleSupports(r, t.dataset.q)
      else if (act === 'unlog' && r) m.removeLog(r, t.dataset.id)
      else if (act === 'latex' && r) await latex(r)
      else if (act === 'peek' && r) await peek(r, el.querySelector(`[data-peek="${CSS.escape(r.ref)}"]`))
    } catch (err) { fail(err) }
  }
  const onKey = (e) => {
    const t = e.target
    if (e.key === 'Enter' && t.dataset?.go && !t.dataset.act) { lc.ui.navigate(t.dataset.go); return }
    if (e.key !== 'Enter' || !t.dataset?.add || e.isComposing) return
    e.preventDefault()
    const v = t.value.trim()
    if (!v) return
    try {
      const kind = t.dataset.add
      if (kind === 'project') { const p = m.addProject(v); lc.ui.navigate(href({ p: p.id })); return }
      if (kind === 'question') m.addQuestion(t.dataset.ref, v)
      if (kind === 'experiment') m.addExperiment(t.dataset.ref, v)
      if (kind === 'log') m.addLog(rec(t.dataset.ref), v)
      if (kind === 'todo') { m.addTodo(rec(t.dataset.ref), v); lc.ui.toast('Added to your todos') }
      t.value = ''
      const keep = `[data-add="${kind}"][data-ref="${CSS.escape(t.dataset.ref ?? '')}"]`
      render()
      el.querySelector(kind === 'project' ? '[data-add="project"]' : keep)?.focus()
    } catch (err) { fail(err) }
  }
  const onChange = (e) => {
    const t = e.target
    try {
      if (t.dataset?.upload) { upload(t.dataset.upload, t.files); return }
      const r = rec(t.dataset?.ref)
      if (!r) return
      if (t.dataset.field) m.update(r, { [t.dataset.field]: t.value })
      else if (t.dataset.act === 'plan') m.setPlan(r, t.value || null)
      else if (t.dataset.act === 'move') { m.reparent(r, t.value); dirty = true }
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
  el.addEventListener('focusout', onFocusOut)
  for (const ev of ['dragover', 'dragleave', 'drop']) el.addEventListener(ev, onDrag)
  const off = lc.on('record.changed', soon)
  render()
  return () => { off?.() }
}

/** Today: what's running in the lab, and the next experiment due. */
export function mountTodayCard(el, lc) {
  const m = makeModel(lc)
  const draw = () => {
    const open = m.openExperiments()
    if (!open.length) { el.innerHTML = ''; return }
    const running = open.filter((o) => o.x.status === 'running' || o.x.status === 'analysing').length
    const next = open.find((o) => o.x.due)
    const d = next ? due(next.x.due) : null
    el.innerHTML = `<div class="lc-card" style="cursor:pointer" data-go="${esc(next ? href({ p: next.p.id, x: next.x.id }) : PAGE)}">
      <div class="lc-label">Research lab · ${running} running</div>
      ${next ? `<div class="lc-row"><span class="lc-grow">${esc(next.x.title)}</span><span class="lc-mono ${d.cls}">${esc(d.text)}</span></div><div class="lc-muted lc-small">${esc(next.q.title)}</div>` : `<div class="lc-muted lc-small">${open.length} open experiments, none with a due date</div>`}
    </div>`
  }
  const click = (e) => { const t = e.target.closest('[data-go]'); if (t) lc.ui.navigate(t.dataset.go) }
  el.addEventListener('click', click)
  const off = lc.on('record.changed', draw)
  draw()
  return () => off?.()
}

export { tex }
