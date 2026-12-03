// The paper's records, through the data door (lc.data). No DOM: Node tests drive it.
//
// The paper holds the argument; the Research lab holds the evidence and the strategy plan holds the dates. The paper
// links to them and copies nothing (it reads tj-coding/lab, declared in the manifest's says.reads).
//
//   paper.Paper      one paper                       ─ serves ─▶ core.Plan (its goal no gives the writing date)
//                                                    ─ about ──▶ lab.Project (the work it draws on)
//   paper.Section    intro, method, results…         ─ partOf ─▶ paper.Paper
//   paper.Claim      one sentence the paper defends   ─ partOf ─▶ paper.Section
//                                                    ─ about ──▶ lab.Question
//                                                    ─ serves ─▶ paper.Claim (a main claim behind a contribution)
//                    lab.Evidence | lab.Experiment   ─ supports / contradicts ─▶ paper.Claim
//                    lab.Experiment (not done)       ─ blocks ─▶ paper.Claim (the claim needs it)
//   paper.Objection  what a reviewer will say         ─ partOf ─▶ paper.Claim
//   paper.Exhibit    a figure or table in the paper   ─ partOf ─▶ paper.Section, ─ about ─▶ lab.Evidence
//
// The one rule for wording: a claim's strength must match its evidence. "shows" needs a backing result whose
// outcome is supports, and a CI that excludes 0; otherwise the claim is flagged with "suggests" offered instead.

export const T = { paper: 'paper.Paper', section: 'paper.Section', claim: 'paper.Claim', objection: 'paper.Objection', exhibit: 'paper.Exhibit' }
export const LAB = { project: 'lab.Project', question: 'lab.Question', experiment: 'lab.Experiment', evidence: 'lab.Evidence' }
export const TYPES = [
  { type: T.paper, label: 'Paper', traits: ['titled', 'dated', 'status'], sameAs: 'schema:ScholarlyArticle' },
  { type: T.section, label: 'Paper section', traits: ['titled', 'partOf'] },
  { type: T.claim, label: 'Claim', kindOf: 'core.Note', traits: ['titled', 'status', 'partOf'], sameAs: 'schema:Claim' },
  { type: T.objection, label: 'Objection', kindOf: 'core.Note', traits: ['titled', 'status', 'partOf'] },
  { type: T.exhibit, label: 'Exhibit', kindOf: 'core.Note', traits: ['titled', 'partOf', 'about'] },
]
export const P_STATUS = { outline: 'Outline', drafting: 'Drafting', review: 'Internal review', submitted: 'Submitted', rebuttal: 'Rebuttal', accepted: 'Accepted', rejected: 'Rejected', camera: 'Camera-ready' }
export const S_KIND = { intro: 'Introduction', related: 'Related work', method: 'Method', setup: 'Setup', results: 'Results', analysis: 'Analysis', limitations: 'Limitations', appendix: 'Appendix' }
export const ROLES = { contribution: 'Contribution', main: 'Main', supporting: 'Supporting', motivation: 'Motivation', limitation: 'Limitation', future: 'Future work' }
export const STRENGTH = { shows: 'shows', suggests: 'suggests', consistent: 'is consistent with' }
export const C_STATUS = { draft: 'Draft', backed: 'Backed', weak: 'Weak', contested: 'Contested', cut: 'Cut' }
export const O_STATUS = { open: 'Open', answered: 'Answered', conceded: 'Conceded' }
/**
 * Roles that state results, so need lab evidence. A contribution stands on the main claims behind it (main claim
 * serves contribution), not on evidence of its own; a motivation, limitation or future work needs none.
 */
export const NEEDS_EVIDENCE = ['main', 'supporting']
const X_CLOSED = new Set(['done', 'abandoned'])

const byOrder = (a, b) => (a.order ?? 0) - (b.order ?? 0) || String(a.createdAt).localeCompare(String(b.createdAt))
export const todayISO = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
export const daysTo = (date, today) => (date ? Math.round((Date.parse(`${String(date).slice(0, 10)}T00:00Z`) - Date.parse(`${today}T00:00Z`)) / 86400000) : null)
/** 0 → a, 25 → z (as the lab letters sub-questions). */
const letter = (k) => { let s = ''; for (let n = k + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(97 + ((n - 1) % 26)) + s; return s }
const typeOf = (ref) => String(ref).slice(0, String(ref).lastIndexOf('/'))
const isLab = (ref) => typeOf(ref).startsWith('lab.')

// fingerprints, as src/sdk/xlinks.js takes them (extensions can't import the platform's code): what changed since a link
const SKIP = new Set(['id', 'type', 'by', 'createdAt', 'updatedAt', 'order', 'log', 'x', 'uid', 'ref', 'done', 'deadlineRef'])
const hashOf = (v) => { const s = JSON.stringify(v ?? null); let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0 } return h.toString(36) }
/** What makes a link to a lab record stale (the lab brief's `watch`). */
const WATCH = { [LAB.experiment]: ['outcome', 'results', 'caveat'], [LAB.evidence]: ['sha256', 'fileId', 'rows', 'caveat', 'kind'], [LAB.question]: ['status', 'answer'] }
export function changedSince(pin, rec) {
  if (!pin?.f || !rec) return []
  const now = {}
  for (const [k, v] of Object.entries(rec)) if (!SKIP.has(k) && v !== undefined && v !== '' && v !== null) now[k] = hashOf(v)
  const watch = WATCH[rec.type]
  return [...new Set([...Object.keys(pin.f), ...Object.keys(now)])].filter((k) => (!watch || watch.includes(k)) && pin.f[k] !== now[k]).sort()
}

export function makeModel(lc) {
  const d = lc.data
  const safe = (f, fallback) => { try { return f() } catch { return fallback } } // the lab may be missing
  const parentRef = (r) => d.links(r.ref).find((l) => l.p === 'partOf' && l.s === r.ref)?.o ?? null
  const childrenOf = (type, ref) => d.list(type, { linkedTo: ref }).filter((c) => parentRef(c) === ref).sort(byOrder)
  const nextOrder = (rows) => Math.max(0, ...rows.map((r) => r.order ?? 0)) + 1
  const get = (ref) => (ref ? safe(() => d.get(ref), null) : null)

  const m = {
    get,
    parentRef,
    papers: () => d.list(T.paper).sort(byOrder),
    sections: (paperRef) => childrenOf(T.section, paperRef),
    claims: (sectionRef) => childrenOf(T.claim, sectionRef),
    objections: (claimRef) => childrenOf(T.objection, claimRef),
    exhibits: (sectionRef) => childrenOf(T.exhibit, sectionRef),
    /** Every claim of a paper, in section order, with its section. */
    allClaims: (paperRef) => m.sections(paperRef).flatMap((s) => m.claims(s.ref).map((c) => ({ c, s }))),
    allExhibits: (paperRef) => m.sections(paperRef).flatMap((s) => m.exhibits(s.ref).map((e) => ({ e, s }))),
    paperOf(r) {
      let ref = r?.ref
      for (let i = 0; i < 4 && ref; i++) { if (typeOf(ref) === T.paper) return get(ref); ref = parentRef(get(ref) ?? { ref: '' }) }
      return null
    },

    /** Labels as the agents' brief gives them: P-01, S4, C4.1, O4.1.1, and paper numbers for exhibits. */
    numbers(p) {
      const n = new Map()
      const i = m.papers().findIndex((x) => x.ref === p.ref)
      n.set(p.ref, `P-${String(i + 1).padStart(2, '0')}`)
      m.sections(p.ref).forEach((s, si) => {
        n.set(s.ref, `S${si + 1}`)
        m.claims(s.ref).forEach((c, ci) => { n.set(c.ref, `C${si + 1}.${ci + 1}`); m.objections(c.ref).forEach((o, oi) => n.set(o.ref, `O${si + 1}.${ci + 1}.${oi + 1}`)) })
      })
      for (const [ref, no] of m.exhibitNumbers(p)) n.set(ref, no)
      return n
    },
    /** Exhibits numbered as LaTeX would: main text Fig. 1, Tab. 1 in section order; the appendix Fig. A1, Tab. A1. */
    exhibitNumbers(p) {
      const out = new Map()
      const c = { main: { figure: 0, table: 0 }, appendix: { figure: 0, table: 0 } }
      const ordered = m.allExhibits(p.ref)
      for (const place of ['main', 'appendix']) {
        for (const { e } of ordered.filter(({ e }) => (e.placement || 'main') === place)) {
          const k = e.kind === 'table' ? 'table' : 'figure'
          c[place][k]++
          out.set(e.ref, e.label || `${k === 'table' ? 'Tab.' : 'Fig.'} ${place === 'appendix' ? 'A' : ''}${c[place][k]}`)
        }
      }
      return out
    },

    // ── the lab, read only ──
    labProjects: () => safe(() => d.list(LAB.project).sort(byOrder), []),
    /** The lab's labels (RQ1, RQ1a, EX1a.1, EX1.2 Figure 1) for one project, as its brief gives them. */
    labNumbers(projectRef) {
      const n = new Map()
      const kids = (type, ref) => safe(() => d.list(type, { linkedTo: ref }).filter((x) => parentRef(x) === ref).sort(byOrder), [])
      const exps = (q, path) => kids(LAB.experiment, q.ref).forEach((x, j) => {
        n.set(x.ref, `EX${path}.${j + 1}`)
        const k = { figure: 0, table: 0, data: 0, doc: 0 }
        kids(LAB.evidence, x.ref).forEach((e) => { if (k[e.kind] !== undefined) n.set(e.ref, `EX${path}.${j + 1} ${e.kind[0].toUpperCase()}${e.kind.slice(1)} ${++k[e.kind]}`) })
      })
      kids(LAB.question, projectRef).forEach((q, i) => {
        n.set(q.ref, `RQ${i + 1}`)
        kids(LAB.question, q.ref).forEach((sq, k) => { n.set(sq.ref, `RQ${i + 1}${letter(k)}`); exps(sq, `${i + 1}${letter(k)}`) })
        exps(q, `${i + 1}`)
      })
      return n
    },
    /** Lab labels for every project (a paper may draw on more than one). */
    labLabels() {
      const n = new Map()
      for (const p of m.labProjects()) for (const [k, v] of m.labNumbers(p.ref)) n.set(k, v)
      return n
    },
    /** A lab record's outcome: its own (an experiment's) or, for a result, its experiment's. */
    outcomeOf(rec) {
      if (!rec) return ''
      if (rec.outcome) return rec.outcome
      return rec.type === LAB.evidence ? get(parentRef(rec))?.outcome ?? '' : ''
    },
    labOf: (paperRef) => d.links(paperRef).find((l) => l.s === paperRef && l.p === 'about' && typeOf(l.o) === LAB.project)?.o ?? null,
    setLab(p, projectRef) {
      for (const l of d.links(p.ref)) if (l.s === p.ref && l.p === 'about' && typeOf(l.o) === LAB.project) d.unrelate(p.ref, 'about', l.o)
      if (projectRef) d.relate(p.ref, 'about', projectRef)
    },

    /** A claim's lab links: [{ l, ref, rec, p: supports|contradicts|blocks|about, stale: [fields], broken }]. */
    evidenceOf(c) {
      return d.links(c.ref).filter((l) => (l.o === c.ref && isLab(l.s)) || (l.s === c.ref && isLab(l.o))).map((l) => {
        const ref = l.o === c.ref ? l.s : l.o
        const rec = l.broken ? null : get(ref)
        return { l, ref, rec, p: l.p, broken: l.broken ?? (rec ? null : { title: ref }), stale: rec && l.pin ? changedSince(l.pin, rec) : [] }
      })
    },
    /** Link a lab record to a claim: supports, contradicts or blocks (the claim needs it); about for a question. */
    cite(c, labRef, p, opts) {
      if (p === 'about') d.relate(c.ref, 'about', labRef, opts)
      else d.relate(labRef, p, c.ref, opts)
    },
    /** Say why a link holds ('' clears it). */
    note(c, labRef, p, note) { m.cite(c, labRef, p, { note }) },
    uncite(c, labRef, p) {
      if (p === 'about') d.unrelate(c.ref, 'about', labRef)
      else d.unrelate(labRef, p, c.ref)
    },
    /** Linking again re-pins it: "I've looked at it since it changed". */
    recheck(c, labRef, p) { m.cite(c, labRef, p) },
    /** Remove every link of a claim whose lab record was deleted. */
    clearBroken(c) { for (const x of m.evidenceOf(c)) if (x.broken) m.uncite(c, x.ref, x.p) },
    /** The contribution a main claim serves (a claim ref), and the main claims behind a contribution. */
    servesOf: (c) => d.links(c.ref).find((l) => l.s === c.ref && l.p === 'serves' && typeOf(l.o) === T.claim)?.o ?? null,
    behind: (c) => d.links(c.ref).filter((l) => l.o === c.ref && l.p === 'serves' && typeOf(l.s) === T.claim).map((l) => get(l.s)).filter(Boolean),
    setServes(c, contributionRef) {
      for (const l of d.links(c.ref)) if (l.s === c.ref && l.p === 'serves' && typeOf(l.o) === T.claim) d.unrelate(c.ref, 'serves', l.o)
      if (contributionRef) d.relate(c.ref, 'serves', contributionRef)
    },

    /**
     * What a claim stands on, and what is wrong with it:
     *   { backing, against, needs, open, issues: [{ kind, text, fix? }], suggest }
     * kind: gap (no evidence), weak (only inconclusive/refuting), contradicted, wording, ci, stale, broken, needs, late,
     * objection, contribution (no main claim behind it).
     */
    glance(c, { due = '' } = {}) {
      const ev = m.evidenceOf(c)
      const live = ev.filter((x) => x.rec && !x.broken)
      const backing = live.filter((x) => x.p === 'supports')
      // a contradiction from a run that isn't finished is pending: it may disagree, it doesn't yet
      const runOf = (r) => (r.type === LAB.evidence ? get(parentRef(r)) : r)
      const settled = (x) => { const r = runOf(x.rec); return !r || r.type !== LAB.experiment || X_CLOSED.has(r.status) }
      const against = live.filter((x) => x.p === 'contradicts' && settled(x))
      const pending = live.filter((x) => x.p === 'contradicts' && !settled(x))
      const needs = live.filter((x) => x.p === 'blocks' && !X_CLOSED.has(x.rec.status))
      const open = m.objections(c.ref).filter((o) => (o.status || 'open') === 'open')
      const issues = []
      const counts = c.status !== 'cut'
      const strong = backing.filter((x) => m.outcomeOf(x.rec) === 'supports')
      if (counts && NEEDS_EVIDENCE.includes(c.role || 'main')) {
        if (!backing.length && !needs.length) issues.push({ kind: 'gap', text: 'no evidence' })
        else if (backing.length && !strong.length) issues.push({ kind: 'weak', text: 'backed only by results that are inconclusive or refute it' })
      }
      if (counts && against.length && !m.objections(c.ref).some((o) => o.status === 'answered' || o.status === 'conceded')) issues.push({ kind: 'contradicted', text: `contradicted by ${against.length} result${against.length === 1 ? '' : 's'}, not yet addressed (answer it in an objection, or say it as a limitation)` })
      if (counts && pending.length) issues.push({ kind: 'pending', text: `contradicted (pending): ${pending.map((x) => x.rec.title).join('; ')} isn't finished and may disagree` })
      if (counts && (c.strength || 'shows') === 'shows' && NEEDS_EVIDENCE.includes(c.role || 'main')) {
        if (!strong.length) issues.push({ kind: 'wording', text: 'says "shows" with no backing result whose outcome is supports', fix: 'suggests' })
        if (!String(c.ci ?? '').trim()) issues.push({ kind: 'ci', text: 'says "shows" with no CI given (one that excludes 0)', fix: 'suggests' })
      }
      for (const x of ev) if (x.broken) issues.push({ kind: 'broken', text: `cites a deleted lab record: ${x.broken.title}` })
      for (const x of ev) if (x.stale.length) issues.push({ kind: 'stale', text: `${x.rec.title ?? x.ref}: ${x.stale.join(', ')} changed since it was linked`, ref: x.ref, p: x.p })
      for (const x of needs) {
        issues.push({ kind: 'needs', text: `needs ${x.rec.title} (${x.rec.status}${x.rec.due ? `, due ${x.rec.due}` : ', no due date'})`, ref: x.ref })
        if (due && (!x.rec.due || x.rec.due > due)) issues.push({ kind: 'late', text: `${x.rec.title} isn't due before the writing date ${due}`, ref: x.ref })
      }
      if (counts && open.length) issues.push({ kind: 'objection', text: `${open.length} reviewer objection${open.length === 1 ? '' : 's'} still open` })
      if (counts && c.role === 'contribution' && !m.behind(c).some((x) => x.role === 'main' && x.status !== 'cut')) issues.push({ kind: 'contribution', text: 'no main claim behind it (link one: main claim serves this contribution)' })
      return { backing, against, pending, needs, open, issues, suggest: issues.find((i) => i.fix)?.fix ?? '' }
    },
    /** The status the evidence points to (the person sets it; the page offers this). */
    suggestedStatus(c) {
      if (c.status === 'cut') return 'cut'
      if (c.role === 'contribution') {
        // as strong as the weakest main claim behind it
        const st = m.behind(c).filter((x) => x.status !== 'cut').map((x) => m.suggestedStatus(x))
        if (!st.length) return 'draft'
        return st.includes('contested') ? 'contested' : st.every((s) => s === 'backed') ? 'backed' : 'weak'
      }
      const g = m.glance(c)
      if (g.against.length) return 'contested'
      if (g.backing.some((x) => m.outcomeOf(x.rec) === 'supports') && !g.needs.length) return 'backed'
      if (g.backing.length || g.needs.length) return 'weak'
      return 'draft'
    },

    /** Every risk in a paper, for the risks panel: [{ ref, kind, text, fix?, target? }] (the brief's checks). */
    risks(p) {
      const out = []
      const due = m.dueOf(p)
      for (const { c } of m.allClaims(p.ref)) for (const i of m.glance(c, { due }).issues) out.push({ ...i, target: i.ref, ref: c.ref })
      const secs = m.sections(p.ref)
      if (!secs.some((s) => s.kind === 'limitations')) out.push({ ref: p.ref, kind: 'venue', text: 'no Limitations section (ACL/ARR requires one)' })
      const main = m.allExhibits(p.ref).filter(({ e }) => (e.placement || 'main') === 'main').length
      if (Number(p.maxMain) > 0 && main > Number(p.maxMain)) out.push({ ref: p.ref, kind: 'budget', text: `${main} main-text exhibits, over the budget of ${p.maxMain}` })
      for (const { e } of m.allExhibits(p.ref)) {
        const l = d.links(e.ref).find((x) => x.s === e.ref && x.p === 'about' && isLab(x.o))
        if (!l) out.push({ ref: e.ref, kind: 'exhibit', text: 'an exhibit with no lab result behind it' })
        else if (l.broken || !get(l.o)) out.push({ ref: e.ref, kind: 'broken', text: `shows a deleted lab result: ${l.broken?.title ?? l.o}` })
        else if (l.pin && changedSince(l.pin, get(l.o)).length) out.push({ ref: e.ref, kind: 'stale', text: `its lab result changed since it was placed (${changedSince(l.pin, get(l.o)).join(', ')})`, target: l.o, p: 'about' })
      }
      return out
    },

    // ── the plan ──
    plans: () => safe(() => d.list('core.Plan'), []),
    planOf: (p) => d.links(p.ref).find((l) => l.s === p.ref && l.p === 'serves' && typeOf(l.o) === 'core.Plan')?.o ?? null,
    setPlan(p, planRef) {
      for (const l of d.links(p.ref)) if (l.s === p.ref && l.p === 'serves' && typeOf(l.o) === 'core.Plan') d.unrelate(p.ref, 'serves', l.o)
      if (planRef) d.relate(p.ref, 'serves', planRef)
    },
    /** The plan's goals and milestones with dates: [{ no, name, date, kind: goal|milestone|event }], soonest first. */
    milestones(p) {
      const plan = get(m.planOf(p))
      if (!plan) return []
      return [
        ...(plan.psgs ?? []).map((g) => ({ no: g.no, name: g.name, date: g.timeBound, kind: 'goal', pct: null })),
        ...(plan.sigs ?? []).map((g) => ({ no: g.no, name: g.name, date: g.timeBound, kind: 'milestone', pct: g.pct })),
        ...(plan.events ?? []).map((e) => ({ no: e.sym ?? '■', name: e.event, date: e.date, kind: 'event', pct: null })),
      ].filter((x) => x.date).sort((a, b) => String(a.date).localeCompare(String(b.date)))
    },
    /** The writing date: the plan goal's date when the paper names one (goal), else its own due. */
    dueOf(p) {
      const g = p.goal ? m.milestones(p).find((x) => x.no === p.goal) : null
      return String(g?.date ?? p.due ?? '').slice(0, 10)
    },
    /** Keep `due` in step with the plan goal, so the agents' brief checks dates against it too. */
    reconcile() {
      for (const p of m.papers()) { const due = m.dueOf(p); if (p.goal && due && due !== p.due) d.update(p.ref, { due }) }
    },

    // ── changes ──
    addPaper(title) {
      const p = d.create(T.paper, { title, status: 'outline', order: nextOrder(m.papers()) })
      const kinds = ['intro', 'related', 'method', 'results', 'limitations']
      kinds.forEach((k, i) => { const s = d.create(T.section, { title: S_KIND[k], kind: k, order: i + 1 }); d.relate(s.ref, 'partOf', p.ref) })
      return p
    },
    addSection(paperRef, title, kind = '') {
      const s = d.create(T.section, { title, kind, order: nextOrder(m.sections(paperRef)) })
      d.relate(s.ref, 'partOf', paperRef)
      return s
    },
    addClaim(sectionRef, statement, f = {}) {
      const c = d.create(T.claim, { title: statement.slice(0, 80), statement, role: 'main', strength: 'suggests', status: 'draft', ci: '', order: nextOrder(m.claims(sectionRef)), ...f })
      d.relate(c.ref, 'partOf', sectionRef)
      return c
    },
    addObjection(claimRef, title) {
      const o = d.create(T.objection, { title, answer: '', status: 'open', order: nextOrder(m.objections(claimRef)) })
      d.relate(o.ref, 'partOf', claimRef)
      return o
    },
    /** A lab result placed in the paper: under a section, main text or appendix. */
    addExhibit(sectionRef, evidenceRef, placement = 'main') {
      const ev = get(evidenceRef)
      const e = d.create(T.exhibit, { title: ev?.title || 'Exhibit', kind: ev?.kind === 'table' ? 'table' : 'figure', placement, label: '', order: nextOrder(m.exhibits(sectionRef)) })
      d.relate(e.ref, 'partOf', sectionRef)
      if (evidenceRef) d.relate(e.ref, 'about', evidenceRef)
      return e
    },
    exhibitOf: (e) => d.links(e.ref).find((l) => l.s === e.ref && l.p === 'about' && isLab(l.o)) ?? null,
    /** Lab results (figures and tables) of the paper's project not yet in the paper. */
    unplaced(p) {
      const placed = new Set(m.allExhibits(p.ref).map(({ e }) => m.exhibitOf(e)?.o).filter(Boolean))
      const proj = m.labOf(p.ref)
      const labels = proj ? m.labNumbers(proj) : m.labLabels()
      return safe(() => d.list(LAB.evidence), []).filter((e) => (e.kind === 'figure' || e.kind === 'table') && !placed.has(e.ref) && labels.has(e.ref))
        .map((e) => ({ e, label: labels.get(e.ref) })).sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }))
    },
    /** Move a record to another parent (a claim to another section, an exhibit to the appendix's section), last. */
    reparent(r, parentRef) {
      const old = parentRef && m.parentRef(r)
      if (!parentRef || old === parentRef) return
      if (old) d.unrelate(r.ref, 'partOf', old)
      d.relate(r.ref, 'partOf', parentRef)
      d.update(r.ref, { order: nextOrder(childrenOf(r.type, parentRef).filter((x) => x.ref !== r.ref)) })
    },
    /** Reorder: put r just before `beforeRef` among its siblings (or last). */
    reorder(r, beforeRef) {
      const sibs = childrenOf(r.type, parentRef(r)).filter((x) => x.ref !== r.ref)
      const at = beforeRef ? sibs.findIndex((x) => x.ref === beforeRef) : -1
      sibs.splice(at < 0 ? sibs.length : at, 0, r)
      sibs.forEach((x, i) => { if (x.order !== i + 1) d.update(x.ref, { order: i + 1 }) })
    },
    update: (r, f) => d.update(r.ref, f),
    /** Delete a record and what is partOf it (a section's claims and exhibits, a claim's objections). */
    remove(r) {
      const under = (ref) => d.list(T.claim, { linkedTo: ref }).concat(d.list(T.objection, { linkedTo: ref }), d.list(T.exhibit, { linkedTo: ref }), d.list(T.section, { linkedTo: ref })).filter((x) => parentRef(x) === ref)
      for (const k of under(r.ref)) m.remove(k)
      d.delete(r.ref)
    },
  }
  return m
}
