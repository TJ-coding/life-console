// The research lab's records, all through the data door (lc.data) and lc.files. No DOM: Node tests drive it.
//
//   lab.Project     a research project                  ─ serves ─▶ core.Plan (optional, a Strategy plan)
//   lab.Question    a research question (kind of Goal)  ─ partOf ─▶ lab.Project, or a lab.Question (a sub-question,
//                                                                   RQ1.1: one level deep)
//   lab.Experiment  plans and tracks one test           ─ partOf ─▶ lab.Question (either level)
//                                                       ─ serves ─▶ lab.Question (more questions it also answers)
//   lab.Evidence    a figure / table / data file        ─ partOf ─▶ lab.Experiment
//                                                       ─ supports ▶ lab.Question (it answers it)
//   core.Todo       a next step                         ─ serves ─▶ lab.Experiment
//   core.Deadline   an experiment's due date            ─ about ──▶ lab.Experiment
//
// Anything with a time is a planner record (the Life Console way): an experiment's due date is a core Deadline,
// so Today, Deadlines and reminders know it with no extension code; its next steps are todos.
import { kindOf, slug } from './latex.js'

export const T = { project: 'lab.Project', question: 'lab.Question', experiment: 'lab.Experiment', evidence: 'lab.Evidence', material: 'lab.Material' }
/** An experiment uses a material (a dataset, a configuration, a model…); one material serves many experiments. */
export const L = { uses: 'lab.uses' }
export const LINKS = [{ id: L.uses, kindOf: 'relatedTo', desc: 'An experiment uses a material: a dataset, a configuration, a model or code' }]
export const M_KIND = { dataset: 'Dataset', config: 'Configuration', model: 'Model', code: 'Code', other: 'Other' }
export const TYPES = [
  { type: T.project, label: 'Research project', traits: ['titled', 'dated'], sameAs: 'schema:ResearchProject' },
  { type: T.question, label: 'Research question', kindOf: 'core.Goal', traits: ['titled', 'partOf'] },
  { type: T.experiment, label: 'Experiment', kindOf: 'common.Experiment', traits: ['titled', 'dated', 'status', 'partOf'] },
  { type: T.evidence, label: 'Evidence', kindOf: 'core.Note', traits: ['titled', 'about'], sameAs: 'schema:Dataset' },
  { type: T.material, label: 'Material', kindOf: 'core.Note', traits: ['titled', 'partOf'] },
]
export const STAGES = { idea: 'Idea', active: 'Active', paused: 'Paused', done: 'Done' }
export const Q_STATUS = { open: 'Open', testing: 'Being tested', answered: 'Answered', dropped: 'Dropped' }
export const X_STATUS = { idea: 'Idea', planned: 'Planned', running: 'Running', waiting: 'Waiting', analysing: 'Analysing', done: 'Done', abandoned: 'Abandoned' }
/** Running or waiting on something (a job, data, a person): work in flight. */
export const isActive = (x) => x.status === 'running' || x.status === 'waiting' || x.status === 'analysing'
export const OUTCOMES = { '': 'No result yet', supports: 'Supports the hypothesis', refutes: 'Refutes it', inconclusive: 'Inconclusive' }
const CLOSED = new Set(['done', 'abandoned'])
export const isOpen = (x) => !CLOSED.has(x.status)

const byOrder = (a, b) => (a.order ?? 0) - (b.order ?? 0) || String(a.createdAt).localeCompare(String(b.createdAt))
/** Days from `today` (YYYY-MM-DD) to `date`; null without a date. */
export const daysTo = (date, today) => (date ? Math.round((Date.parse(`${String(date).slice(0, 10)}T00:00Z`) - Date.parse(`${today}T00:00Z`)) / 86400000) : null)
export const todayISO = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

export function makeModel(lc) {
  const d = lc.data
  /** The one record a record is partOf (its parent's ref), from the links. */
  const parentRef = (r) => d.links(r.ref).find((l) => l.p === 'partOf' && (l.s === r.ref))?.o ?? null
  const childrenOf = (type, ref) => d.list(type, { linkedTo: ref }).filter((c) => parentRef(c) === ref).sort(byOrder)
  const nextOrder = (rows) => Math.max(0, ...rows.map((r) => r.order ?? 0)) + 1

  const m = {
    // by order only, so a project's number (RP-01) never changes: the MCP brief numbers them the same way
    projects: () => d.list(T.project).sort(byOrder),
    get: (ref) => (ref ? d.get(ref) : null),
    /** A project's research questions (top level: RQ1, RQ2…). */
    questions: (projectRef) => childrenOf(T.question, projectRef),
    /** A question's sub-questions (RQ1.1, RQ1.2…). */
    subQuestions: (questionRef) => childrenOf(T.question, questionRef),
    /** Every question of a project, each followed by its sub-questions. */
    allQuestions: (projectRef) => m.questions(projectRef).flatMap((q) => [q, ...m.subQuestions(q.ref)]),
    /** Is this question a sub-question (partOf another question)? */
    isSub: (q) => String(parentRef(q) ?? '').startsWith(`${T.question}/`),
    /** The project a question (or sub-question) belongs to. */
    projectOf: (q) => { const p = parentRef(q); return p?.startsWith(`${T.question}/`) ? parentRef(d.get(p)) : p },
    experiments: (questionRef) => childrenOf(T.experiment, questionRef),
    /** Experiments that sit under another question but also answer this one (Experiment serves Question). */
    alsoExperiments: (questionRef) => d.list(T.experiment, { linkedTo: questionRef }).filter((x) => parentRef(x) !== questionRef && d.links(x.ref).some((l) => l.s === x.ref && l.p === 'serves' && l.o === questionRef)).sort(byOrder),
    /** The other questions an experiment also answers. */
    alsoFor: (x) => d.links(x.ref).filter((l) => l.s === x.ref && l.p === 'serves' && l.o.startsWith(`${T.question}/`)).map((l) => l.o),
    evidence: (experimentRef) => childrenOf(T.evidence, experimentRef),
    /** Evidence linked as answering a question (from any experiment). */
    supporting: (questionRef) => d.list(T.evidence).filter((e) => d.links(e.ref).some((l) => l.s === e.ref && l.p === 'supports' && l.o === questionRef)),
    supports: (ev, questionRef) => d.links(ev.ref).some((l) => l.s === ev.ref && l.p === 'supports' && l.o === questionRef),
    parentRef,
    /** Every experiment in a project, with its question. */
    projectExperiments(projectRef) {
      return m.allQuestions(projectRef).flatMap((q) => m.experiments(q.ref).map((x) => ({ x, q })))
    },
    /**
     * Archived: set aside (asked once, no longer part of the paper), kept with its results but off the map, the
     * table, Today and Deadlines. A question's archiving covers its sub-questions and experiments: they are shelved.
     */
    shelved(r) {
      for (let at = r, n = 0; at && n < 4; at = d.get(parentRef(at)), n++) {
        if (at.type === T.project) return false
        if (at.archived) return true
      }
      return false
    },
    /** What is on the map: not archived (its parents are checked by the caller walking down from them). */
    live: (rows) => rows.filter((r) => !r.archived),
    /** A project's archived questions and experiments, outermost only (an archived question's kids go with it). */
    archived(projectRef) {
      const out = []
      for (const q of m.questions(projectRef)) {
        if (q.archived) { out.push(q); continue }
        for (const sq of m.subQuestions(q.ref)) {
          if (sq.archived) { out.push(sq); continue }
          out.push(...m.experiments(sq.ref).filter((x) => x.archived))
        }
        out.push(...m.experiments(q.ref).filter((x) => x.archived))
      }
      return out
    },
    /** Archive or restore; the deadlines of the experiments it covers follow. */
    setArchived(r, on) {
      d.update(r.ref, { archived: !!on })
      const xs = r.type === T.experiment ? [r] : [...m.experiments(r.ref), ...m.subQuestions(r.ref).flatMap((sq) => m.experiments(sq.ref))]
      for (const x of xs) m.syncDeadline(d.get(x.ref))
      return d.get(r.ref)
    },
    /** Open experiments everywhere, soonest due first (undated last), with their question and project. */
    openExperiments() {
      const out = []
      for (const p of m.projects()) for (const q of m.allQuestions(p.ref)) for (const x of m.experiments(q.ref)) if (isOpen(x) && !m.shelved(x)) out.push({ x, q, p })
      return out.sort((a, b) => (a.x.due || '9999').localeCompare(b.x.due || '9999') || byOrder(a.x, b.x))
    },
    /** The Strategy plan a project serves (its ref), if any. */
    planOf: (p) => d.links(p.ref).find((l) => l.s === p.ref && l.p === 'serves')?.o ?? null,
    plans: () => d.list('core.Plan').filter((p) => p.status !== 'archived'),
    todos: (x) => d.list('core.Todo', { linkedTo: x.ref }),

    /* ── writes ── */
    addProject(title) {
      return d.create(T.project, { title: String(title).trim() || 'Untitled project', stage: 'active', order: nextOrder(d.list(T.project)) })
    },
    /** A question under a project, or a sub-question under a question (one level: not under a sub-question). */
    addQuestion(parentRef, title) {
      const parent = d.get(parentRef)
      if (parent?.type === T.question && m.isSub(parent)) throw new Error('Sub-questions go one level deep: add it under the main question')
      const q = d.create(T.question, { title: String(title).trim() || 'Untitled question', status: 'open', order: nextOrder(childrenOf(T.question, parentRef)) })
      d.relate(q.ref, 'partOf', parentRef)
      return q
    },
    /** Mark that an experiment also answers another question (or stop). */
    toggleAlso(x, questionRef) {
      if (!questionRef || questionRef === parentRef(x)) return
      if (m.alsoFor(x).includes(questionRef)) d.unrelate(x.ref, 'serves', questionRef)
      else d.relate(x.ref, 'serves', questionRef)
    },
    addExperiment(questionRef, title) {
      // just a name: everything else is added when the person gets to it
      const x = d.create(T.experiment, { title: String(title).trim() || 'Untitled experiment', status: 'planned', done: false, order: nextOrder(m.experiments(questionRef)) })
      d.relate(x.ref, 'partOf', questionRef)
      return x
    },
    update(r, patch) {
      if ('archived' in patch && Object.keys(patch).length === 1) return m.setArchived(r, patch.archived)
      const next = d.update(r.ref, patch)
      if (r.type === T.experiment || next.type === T.experiment) {
        if ('status' in patch) d.update(r.ref, { done: patch.status === 'done' })
        m.syncDeadline(d.get(r.ref))
      }
      return d.get(r.ref)
    },
    /** Move an experiment to another question, or a question to another project. */
    reparent(r, toRef) {
      const from = parentRef(r)
      if (from === toRef) return
      if (from) d.unrelate(r.ref, 'partOf', from)
      d.relate(r.ref, 'partOf', toRef)
      if (r.type === T.experiment && m.alsoFor(r).includes(toRef)) d.unrelate(r.ref, 'serves', toRef) // its home now
    },
    setPlan(p, planRef) {
      const old = m.planOf(p)
      if (old) d.unrelate(p.ref, 'serves', old)
      if (planRef) d.relate(p.ref, 'serves', planRef)
    },
    /** A log entry, now or (at: an ISO time) backdated; the log stays newest first. */
    addLog(x, text, at = null) {
      const t = String(text ?? '').trim()
      if (!t) return x
      const entry = { id: Math.random().toString(36).slice(2, 10), at: at ? new Date(at).toISOString() : new Date().toISOString(), text: t.slice(0, 2000) }
      const log = [entry, ...(x.log ?? [])]
      if (at) log.sort((a, b) => String(b.at ?? '').localeCompare(String(a.at ?? '')))
      return m.update(x, { log: log.slice(0, 300) })
    },
    /** Fix an entry's date (YYYY-MM-DD: kept at its time of day) or text; the log stays newest first. */
    editLog(x, id, { date, text } = {}) {
      const log = (x.log ?? []).map((e) => {
        if (e.id !== id) return e
        const next = { ...e }
        if (text !== undefined && String(text).trim()) next.text = String(text).trim().slice(0, 2000)
        if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
          const old = new Date(e.at)
          const t = Number.isNaN(old.getTime()) ? new Date(`${date}T12:00:00`) : new Date(`${date}T${String(old.getHours()).padStart(2, '0')}:${String(old.getMinutes()).padStart(2, '0')}:00`)
          if (t.getTime() <= Date.now() + 60000) next.at = t.toISOString()
        }
        return next
      })
      log.sort((a, b) => String(b.at ?? '').localeCompare(String(a.at ?? '')))
      return m.update(x, { log })
    },
    removeLog(x, id) { return m.update(x, { log: (x.log ?? []).filter((e) => e.id !== id) }) },
    /** A next step on the planner: a todo that serves the experiment. */
    addTodo(x, title) {
      const t = d.create('core.Todo', { title: String(title).trim() || `Next step: ${x.title}`, links: [] })
      d.relate(`core.Todo/~${t.uid}`, 'serves', x.ref)
      return t
    },

    /**
     * An open experiment with a due date has exactly one core Deadline ("Experiment: <title>", 23:59 that day);
     * done or abandoned, or without a date, it has none. Deadlines this extension made are replaced, never edited
     * (an extension may only change its own fields on core records).
     */
    syncDeadline(x) {
      if (!x) return
      const want = x.due && isOpen(x) && !m.shelved(x) ? { title: `Experiment: ${x.title}`.slice(0, 120), due: `${x.due}T23:59` } : null
      let have = x.deadlineRef ? d.get(x.deadlineRef) : null
      if (have && (!want || have.title !== want.title || have.due !== want.due || have.done)) {
        try { d.delete(x.deadlineRef) } catch { /* someone else's: leave it */ }
        have = null
      }
      if (want && !have) {
        const dl = d.create('core.Deadline', { ...want, priority: 2, source: '' })
        const ref = `core.Deadline/~${dl.uid}`
        d.relate(ref, 'about', x.ref)
        d.update(x.ref, { deadlineRef: ref })
      } else if (!want && x.deadlineRef) d.update(x.ref, { deadlineRef: '' })
    },

    /**
     * Bring records changed elsewhere (by an agent over MCP, or another device) in line with what this page keeps
     * up: an experiment's done flag and its Deadline, an evidence record's kind. Writes only what differs.
     */
    reconcile() {
      // a plan table kept on the experiment (0.1.14–0.1.19) becomes a table result of its own
      for (const x of d.list(T.experiment)) {
        const dz = x.design
        if (!dz?.vars) continue
        const rows = [designHeader(dz), ...(dz.rows ?? [])]
        const had = dz.resultRef ? d.get(dz.resultRef) : null
        const design = { vars: dz.vars, measures: dz.measures ?? [], mode: dz.mode === 'list' ? 'list' : 'grid' }
        if (had) d.update(had.ref, { rows, design })
        else { const t = `${x.label || x.title}: ${design.measures.join(', ') || 'runs'}`.slice(0, 200); const ev = d.create(T.evidence, { title: t, kind: 'table', rows, design, name: '', mime: '', size: 0, fileId: '', label: slug(t) }); d.relate(ev.ref, 'partOf', x.ref) }
        d.update(x.ref, { design: null })
      }
      for (const x of d.list(T.experiment)) {
        const done = x.status === 'done'
        if (x.done !== done) d.update(x.ref, { done })
        m.syncDeadline(d.get(x.ref))
      }
      for (const e of d.list(T.evidence)) {
        // a typed table is a table; a file keeps the kind it was given (an agent may call a PDF a doc), else its type's
        const kind = e.rows ? 'table' : e.fileId && !['figure', 'table', 'data', 'doc'].includes(e.kind) ? kindOf(e.mime ?? '', e.name ?? '') : e.kind
        if (kind && e.kind !== kind) d.update(e.ref, { kind })
      }
    },

    /**
     * A plan table: a table result made while planning, from what varies and what is measured (one row per run,
     * measures empty until filled). An experiment can have any number; each is a result like any other (a caption,
     * LaTeX, "answers RQ1"). Varies and Measures are filled from the first one when empty.
     */
    addPlanTable(x, { title = '', vars, measures, mode }) {
      const dz = { vars, measures, mode: mode === 'list' ? 'list' : 'grid' }
      const t = String(title).trim() || `${x.label || x.title}: ${measures.length ? measures.join(', ') : 'runs'}`.slice(0, 200)
      const ev = d.create(T.evidence, { title: t, kind: 'table', rows: [designHeader(dz), ...designRows(dz)], design: dz, name: '', mime: '', size: 0, fileId: '', label: slug(t) })
      d.relate(ev.ref, 'partOf', x.ref)
      const patch = {}
      if (!String(x.iv ?? '').trim() && vars.length) patch.iv = vars.map((v) => `${v.name}${v.values.length ? ` (${v.values.length})` : ''}`).join(', ')
      if (!String(x.dv ?? '').trim() && measures.length) patch.dv = measures.join(', ')
      if (Object.keys(patch).length) d.update(x.ref, patch)
      return d.get(ev.ref)
    },
    /** Change a plan table's variables or measures: runs still in the plan keep what was filled in. */
    replan(ev, { vars, measures, mode }) {
      const old = designOf(ev)
      const dz = { vars, measures, mode: mode === 'list' ? 'list' : 'grid' }
      return d.update(ev.ref, { design: dz, rows: [designHeader(dz), ...designRows(dz, old)] })
    },
    /* a typed table's cells, edited in place: i counts runs (rows after the header), j columns */
    setTableCell(ev, i, j, v) {
      const rows = (ev.rows ?? []).map((r) => [...r])
      if (!rows[i + 1] || j < 0 || j >= rows[0].length) return ev
      rows[i + 1][j] = String(v ?? '').trim().slice(0, TABLE_MAX.cell)
      return d.update(ev.ref, { rows })
    },
    /** Cells pasted from a spreadsheet, from cell (i, j) right and down; rows past the end are left out. */
    pasteTable(ev, i, j, grid) {
      const rows = (ev.rows ?? []).map((r) => [...r])
      const w = rows[0]?.length ?? 0
      grid.forEach((line, a) => line.forEach((v, b) => { if (rows[i + 1 + a] && j + b < w) rows[i + 1 + a][j + b] = String(v ?? '').trim().slice(0, TABLE_MAX.cell) }))
      return d.update(ev.ref, { rows })
    },
    /** A new row: a plan table's copies the last run's settings, measures empty. */
    addRow(ev) {
      const rows = ev.rows ?? []
      if (!rows.length || rows.length > TABLE_MAX.rows) return ev
      const nv = ev.design?.vars?.length ?? 0
      const last = rows.length > 1 ? rows.at(-1) : null
      return d.update(ev.ref, { rows: [...rows, rows[0].map((_, j) => (j < nv ? last?.[j] ?? '' : ''))] })
    },
    removeRow(ev, i) { return d.update(ev.ref, { rows: (ev.rows ?? []).filter((_, k) => k !== i + 1) }) },
    /** Runs filled and planned across an experiment's plan tables. */
    runs(x) {
      return m.evidence(x.ref).map(designOf).filter(Boolean).reduce((a, dz) => ({ done: a.done + runsDone(dz), total: a.total + dz.rows.length }), { done: 0, total: 0 })
    },

    /** Upload a file as evidence for an experiment. */
    async addEvidence(x, file) {
      const meta = await lc.files.upload(file)
      // the same file uploaded again (an idempotent retry) comes back with its id: keep one record
      const had = m.evidence(x.ref).find((e) => e.fileId === meta.id)
      if (had) return had
      const base = String(meta.name).replace(/\.[^.]+$/, '')
      const ev = d.create(T.evidence, { title: base, fileId: meta.id, name: meta.name, mime: meta.type, size: meta.size, ...(meta.sha256 ? { sha256: meta.sha256 } : {}), kind: kindOf(meta.type, meta.name), label: slug(base) })
      d.relate(ev.ref, 'partOf', x.ref)
      return ev
    },
    /** A table typed or pasted in (kept in the record, no file): rows of cells, the first row the header. */
    addTable(x, { title = '', rows }) {
      const t = String(title).trim() || 'Results table'
      const ev = d.create(T.evidence, { title: t, kind: 'table', rows: cleanRows(rows), name: '', mime: '', size: 0, fileId: '', label: slug(t) })
      d.relate(ev.ref, 'partOf', x.ref)
      return ev
    },
    updateTable(ev, { title, rows }) {
      return d.update(ev.ref, { ...(title !== undefined ? { title: String(title).trim() || ev.title } : {}), ...(rows ? { rows: cleanRows(rows) } : {}) })
    },
    toggleSupports(ev, questionRef) {
      if (m.supports(ev, questionRef)) d.unrelate(ev.ref, 'supports', questionRef)
      else d.relate(ev.ref, 'supports', questionRef)
    },
    async removeEvidence(ev) {
      if (ev.fileId) await lc.files.remove(ev.fileId).catch(() => {})
      d.delete(ev.ref)
    },

    /** Delete with everything under it: experiments' evidence files and deadlines go too; todos stay on the planner. */
    /*
     * Materials: what a project's experiments share (datasets with their metadata, configurations such as an Optuna
     * study or hyperparameters, models, code). Each is the project's (M1, M2…), with an optional file, and experiments
     * say which they use.
     */
    materials: (projectRef) => childrenOf(T.material, projectRef),
    addMaterial(projectRef, { title, kind = 'dataset' }) {
      const r = d.create(T.material, { title: String(title).trim().slice(0, 200) || 'Untitled material', kind: M_KIND[kind] ? kind : 'other', order: nextOrder(childrenOf(T.material, projectRef)) })
      d.relate(r.ref, 'partOf', projectRef)
      return r
    },
    /** The materials an experiment uses, and the experiments that use a material. */
    usesOf: (x) => d.links(x.ref).filter((l) => l.s === x.ref && l.p === L.uses).map((l) => l.o),
    usedBy: (mat) => d.list(T.experiment, { linkedTo: mat.ref }).filter((x) => d.links(x.ref).some((l) => l.s === x.ref && l.p === L.uses && l.o === mat.ref)).sort(byOrder),
    toggleUses(x, matRef) {
      if (!matRef) return
      if (m.usesOf(x).includes(matRef)) d.unrelate(x.ref, L.uses, matRef)
      else d.relate(x.ref, L.uses, matRef)
    },
    /** Attach (or replace) a material's file: a config, a datasheet, a schema. */
    async attachFile(mat, file) {
      const meta = await lc.files.upload(file)
      if (mat.fileId && mat.fileId !== meta.id) await lc.files.remove(mat.fileId).catch(() => {})
      return d.update(mat.ref, { fileId: meta.id, name: meta.name, mime: meta.type, size: meta.size, ...(meta.sha256 ? { sha256: meta.sha256 } : {}) })
    },
    async detachFile(mat) {
      if (mat.fileId) await lc.files.remove(mat.fileId).catch(() => {})
      return d.update(mat.ref, { fileId: '', name: '', mime: '', size: 0, sha256: '' })
    },

    async remove(r) {
      if (r.type === T.project) { for (const q of m.questions(r.ref)) await m.remove(q); for (const mt of m.materials(r.ref)) await m.remove(mt) }
      if (r.type === T.material && r.fileId) await lc.files.remove(r.fileId).catch(() => {})
      if (r.type === T.question) {
        for (const sub of m.subQuestions(r.ref)) await m.remove(sub)
        for (const x of m.experiments(r.ref)) await m.remove(x)
      }
      if (r.type === T.experiment) {
        for (const ev of m.evidence(r.ref)) await m.removeEvidence(ev)
        if (r.deadlineRef) { try { d.delete(r.deadlineRef) } catch { /* not ours */ } }
      }
      d.delete(r.ref)
    },
  }
  return m
}

export const TABLE_MAX = { rows: 200, cols: 30, cell: 200 }
/** A material's metadata, written one "key: value" per line, as pairs (a line without a colon is a note: ['', line]). */
export const metaPairs = (text) => String(text ?? '').split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 100).map((l) => { const i = l.indexOf(':'); return i > 0 && i < 60 ? [l.slice(0, i).trim(), l.slice(i + 1).trim()] : ['', l] })

/*
 * A plan table: a table result (lab.Evidence, kind table) made while planning, with a `design`: what varies (each
 * variable and its values) and what is measured (empty columns), one row per run in its rows. Runs are every
 * combination, or listed by hand; either way the rows can be edited, and they fill in as results come.
 *   design: { vars: [{ name, values: ['1e-4', …] }], measures: ['accuracy', …], mode: 'grid' | 'list' }
 *   rows:   [[var names…, measure names…], [var values…, measure values…], …]
 */
const NUM = '-?\\d+(?:\\.\\d+)?(?:e[-+]?\\d+)?'
const RANGE = new RegExp(`^(${NUM})\\s*(?:–|—|\\.\\.|\\bto\\b|-)\\s*(${NUM})(?:\\s*(?:step|by)\\s*(${NUM}))?$`, 'i')
/** "1e-4, 3e-4" → two values; "0–32 step 4" → 0, 4 … 32 ("0-3" steps by 1). At most TABLE_MAX.rows values. */
export function expandValues(text) {
  const out = []
  for (const tok of String(text ?? '').split(/[,;]/).map((x) => x.trim()).filter(Boolean)) {
    const r = tok.match(RANGE)
    if (r) {
      const a = Number(r[1]), b = Number(r[2]), st = Math.abs(Number(r[3] ?? 1)) || 1
      const dec = Math.max(...[r[1], r[2], r[3] ?? '1'].map((x) => (/e/i.test(x) ? 0 : (x.split('.')[1] ?? '').length)))
      for (let i = 0, v = a; (a <= b ? v <= b + 1e-9 : v >= b - 1e-9) && out.length < TABLE_MAX.rows; i++, v = a + (a <= b ? 1 : -1) * i * st) out.push(String(Number(v.toFixed(dec))))
    } else out.push(tok.slice(0, TABLE_MAX.cell))
    if (out.length >= TABLE_MAX.rows) break
  }
  return out
}
/** "name: values" per line → variables (a line without values is a variable you'll fill in per run). */
export function parseVars(text) {
  return String(text ?? '').split('\n').map((l) => l.trim()).filter(Boolean).slice(0, TABLE_MAX.cols).map((l) => {
    const i = l.indexOf(':')
    return i < 0 ? { name: l.slice(0, 60), values: [] } : { name: l.slice(0, i).trim().slice(0, 60) || 'variable', values: expandValues(l.slice(i + 1)) }
  })
}
export const parseMeasures = (text) => String(text ?? '').split(/[\n,]/).map((x) => x.trim().slice(0, 60)).filter(Boolean).slice(0, TABLE_MAX.cols)
/** How many runs every combination makes. */
export const gridSize = (vars) => vars.reduce((n, v) => n * Math.max(1, v.values.length), vars.length ? 1 : 0)
/**
 * The runs for a design: every combination (grid) or, listed by hand, the rows there were (a new list starts with
 * one row per value of the first variable). Measures already typed in are kept for a run that is still there.
 */
export function designRows({ vars, measures, mode }, old = null) {
  const nv = vars.length, nm = measures.length
  let runs
  if (mode === 'grid') {
    if (gridSize(vars) > TABLE_MAX.rows) throw new Error(`${gridSize(vars)} runs: more than ${TABLE_MAX.rows}. Use fewer values, or list the runs yourself.`)
    runs = vars.reduce((acc, v) => acc.flatMap((row) => (v.values.length ? v.values : ['']).map((x) => [...row, x])), [[]])
  } else if (old?.rows?.length) runs = old.rows.map((r) => old.vars.map((ov, i) => r[i] ?? '')).map((r) => vars.map((v) => r[old.vars.findIndex((ov) => ov.name === v.name)] ?? ''))
  else runs = (vars[0]?.values.length ? vars[0].values : ['']).map((x) => vars.map((v, i) => (i === 0 ? x : v.values.length === 1 ? v.values[0] : '')))
  const kept = new Map((old?.rows ?? []).map((r) => [JSON.stringify(old.vars.map((ov, i) => [ov.name, r[i]])), r]))
  return runs.slice(0, TABLE_MAX.rows).map((r) => {
    const was = kept.get(JSON.stringify(vars.map((v, i) => [v.name, r[i]])))
    return [...r, ...measures.map((mm) => (was && old.measures.includes(mm) ? was[old.vars.length + old.measures.indexOf(mm)] ?? '' : ''))]
  })
}
/** Runs with every measure filled in. */
export const runsDone = (dz) => (dz?.rows ?? []).filter((r) => dz.measures.length && dz.measures.every((_, j) => String(r[dz.vars.length + j] ?? '').trim())).length
export const designHeader = (dz) => [...dz.vars.map((v) => v.name), ...dz.measures]
/** A plan table result's design with its runs ({vars, measures, mode, rows}), or null for any other result. */
export const designOf = (ev) => (ev?.design?.vars && Array.isArray(ev.rows) ? { ...ev.design, measures: ev.design.measures ?? [], rows: ev.rows.slice(1) } : null)
/** Trimmed, rectangular, within TABLE_MAX; empty trailing rows dropped. */
export function cleanRows(rows) {
  const r = (Array.isArray(rows) ? rows : []).slice(0, TABLE_MAX.rows).map((row) => (Array.isArray(row) ? row : []).slice(0, TABLE_MAX.cols).map((c) => String(c ?? '').trim().slice(0, TABLE_MAX.cell)))
  while (r.length && r[r.length - 1].every((c) => !c)) r.pop()
  const w = Math.max(0, ...r.map((row) => row.length))
  return r.map((row) => [...row, ...Array(w - row.length).fill('')])
}

/**
 * A question's state for its glance: answered with evidence, answered without (needs some), or its status.
 * A question's status is always set by hand, sub-questions or not: the glance counts its sub-questions so the person
 * can see where they stand, and openSubs flags one marked answered while a sub-question is still open or testing.
 */
export function questionGlance(m, q) {
  // archived ones are set aside: they count for nothing
  const xs = m.experiments(q.ref).filter((x) => !x.archived)
  const ev = m.supporting(q.ref)
  const subs = m.subQuestions(q.ref).filter((s) => !s.archived)
  const subsDone = subs.filter((s) => s.status === 'answered' || s.status === 'dropped').length
  // experiments under it (and its sub-questions', and those that also answer it) that have an outcome
  const under = [...xs, ...subs.flatMap((sq) => m.experiments(sq.ref)), ...(m.alsoExperiments?.(q.ref) ?? [])].filter((x) => !x.archived)
  const unbacked = q.status === 'answered' && ev.length === 0
  const outcomes = unbacked && under.some((x) => x.outcome)
  return {
    experiments: xs.length,
    running: xs.filter(isActive).length,
    done: xs.filter((x) => x.status === 'done').length,
    evidence: ev.length,
    // answered with nothing to go on: a fault; answered after experiments with outcomes: which result answers it is
    // the person's call (toConfirm), not a fault
    needsEvidence: unbacked && !outcomes,
    toConfirm: outcomes,
    subs: subs.length,
    subsAnswered: subs.filter((s) => s.status === 'answered').length,
    openSubs: q.status === 'answered' && subsDone < subs.length,
  }
}
