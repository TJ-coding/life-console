// The paper's records, through the data door (lc.data). No DOM: Node tests drive it.
//
// The paper holds the argument; the Research lab holds the evidence and the strategy plan holds the dates. The paper
// links to them and copies nothing (it reads tj-coding/lab, declared in the manifest's says.reads).
//
//   paper.Paper      one paper (its problem)         ─ serves ─▶ core.Plan (its goal no gives the writing date)
//                                                    ─ about ──▶ lab.Project (the work it draws on)
//   paper.Gap        what prior work doesn't do       ─ partOf ─▶ paper.Paper   (cites: the prior work, as keys)
//   paper.Question   the paper's own question         ─ partOf ─▶ paper.Paper, ─ closes ─▶ paper.Gap,
//                    (its answer, one sentence)      ─ about ──▶ lab.Question (the lab questions it draws on)
//                    paper.Claim (a contribution)    ─ answers ─▶ paper.Question
//   paper.Section    intro, method, results…         ─ partOf ─▶ paper.Paper
//   paper.Claim      one sentence the paper defends   ─ partOf ─▶ paper.Section
//                                                    ─ about ──▶ lab.Question
//                                                    ─ serves ─▶ paper.Claim (a main claim behind a contribution)
//                    lab.Evidence | lab.Experiment   ─ supports / contradicts ─▶ paper.Claim
//                    lab.Experiment (not done)       ─ blocks ─▶ paper.Claim (the claim needs it)
//   paper.Objection  what a reviewer will say         ─ partOf ─▶ paper.Claim
//   paper.Exhibit    a figure or table in the paper   ─ partOf ─▶ paper.Section, ─ about ─▶ lab.Evidence
//
// The story runs top-down: problem → gaps → questions → their answers (contributions) → main claims → lab evidence.
// Each check follows it one link down (a gap no question closes, a question nothing answers, a main claim that
// answers no question); a claim under a question still open is planned, so an early outline isn't all warnings.
//
// The one rule for wording: a claim's strength must match its evidence. "shows" needs a backing result whose
// outcome is supports, and a CI that excludes 0; otherwise the claim is flagged with "suggests" offered instead.

export const T = { paper: 'paper.Paper', section: 'paper.Section', claim: 'paper.Claim', objection: 'paper.Objection', exhibit: 'paper.Exhibit', gap: 'paper.Gap', question: 'paper.Question' }
export const LAB = { project: 'lab.Project', question: 'lab.Question', experiment: 'lab.Experiment', evidence: 'lab.Evidence' }
export const TYPES = [
  { type: T.paper, label: 'Paper', traits: ['titled', 'dated', 'status'], sameAs: 'schema:ScholarlyArticle' },
  { type: T.section, label: 'Paper section', traits: ['titled', 'partOf'] },
  { type: T.claim, label: 'Claim', kindOf: 'core.Note', traits: ['titled', 'status', 'partOf'], sameAs: 'schema:Claim' },
  { type: T.objection, label: 'Objection', kindOf: 'core.Note', traits: ['titled', 'status', 'partOf'] },
  { type: T.exhibit, label: 'Exhibit', kindOf: 'core.Note', traits: ['titled', 'partOf', 'about'] },
  { type: T.gap, label: 'Research gap', kindOf: 'core.Note', traits: ['titled', 'partOf'] },
  { type: T.question, label: 'Paper question', kindOf: 'core.Goal', traits: ['titled', 'status', 'partOf', 'about'] },
]
/** The paper's own links (kinds of the standard ones): agents may write them short ('closes'). */
export const L = { closes: 'paper.closes', answers: 'paper.answers', cites: 'paper.cites' }
export const LINKS = [
  { id: L.closes, kindOf: 'serves', desc: 'A paper question closes a gap' },
  { id: L.answers, kindOf: 'serves', desc: 'A claim (a contribution) answers a paper question' },
  { id: L.cites, kindOf: 'relatedTo', desc: 'A gap cites the prior work that leaves it' },
]
export const G_KIND = { method: 'No method', evaluation: 'No evaluation', confounded: 'Confounded', setting: 'Untested setting', sampling: 'Observed time points', scale: 'High-dimensional data', evolution: 'Language dynamics' }
export const Q_ROLE = { primary: 'Primary', secondary: 'Secondary' }
export const Q_STATUS = { open: 'Open', partial: 'Partial', answered: 'Answered', dropped: 'Dropped' }
const Q_LIVE = ['open', 'partial', 'answered']
export const P_STATUS = { outline: 'Outline', drafting: 'Drafting', review: 'Internal review', submitted: 'Submitted', rebuttal: 'Rebuttal', accepted: 'Accepted', rejected: 'Rejected', camera: 'Camera-ready' }
export const S_KIND = { intro: 'Introduction', related: 'Related work', method: 'Method', setup: 'Setup', results: 'Results', analysis: 'Analysis', discussion: 'Discussion', limitations: 'Limitations', conclusion: 'Conclusion', appendix: 'Appendix' }
/**
 * IMRaD: the parts a paper's sections fall into, by their kind. A section with no kind sits in the part of the
 * section before it (the first one in the Introduction). The appendix is shown only when there is one.
 */
export const IMRAD = [
  { id: 'I', name: 'Introduction', kinds: ['intro', 'related'] },
  { id: 'M', name: 'Methods', kinds: ['method', 'setup'] },
  { id: 'R', name: 'Results', kinds: ['results', 'analysis'] },
  { id: 'D', name: 'Discussion', kinds: ['discussion', 'limitations', 'conclusion'] },
  { id: 'A', name: 'Appendix', kinds: ['appendix'], optional: true },
]
/** Swales' CARS model of an introduction: the three moves the Story is built on. */
export const CARS = [
  { n: 1, name: 'Establish the territory', what: 'the field: why the topic matters and what is known' },
  { n: 2, name: 'Establish a niche', what: 'the problem, and the gaps prior work leaves' },
  { n: 3, name: 'Occupy the niche', what: 'the questions this paper asks, its answers and contributions' },
]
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
    gaps: (paperRef) => childrenOf(T.gap, paperRef),
    questions: (paperRef) => childrenOf(T.question, paperRef),
    /** Every claim of a paper, in section order, with its section. */
    /** The paper's sections grouped by IMRaD part: [{ part, sections }] in IMRaD order (empty parts kept, the appendix only if used). */
    imrad(paperRef) {
      const groups = IMRAD.map((part) => ({ part, sections: [] }))
      let last = 0
      for (const s of m.sections(paperRef)) {
        const i = IMRAD.findIndex((x) => x.kinds.includes(s.kind))
        if (i >= 0) last = i
        groups[i >= 0 ? i : last].sections.push(s)
      }
      return groups.filter((g) => !g.part.optional || g.sections.length)
    },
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
      m.gaps(p.ref).forEach((g, gi) => n.set(g.ref, `G${gi + 1}`))
      m.questions(p.ref).forEach((q, qi) => n.set(q.ref, `Q${qi + 1}`))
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
      // a claim under a question still open is planned: no evidence yet is the plan, not a fault
      const planned = m.questionOf(c)?.status === 'open'
      if (counts && NEEDS_EVIDENCE.includes(c.role || 'main')) {
        if (!backing.length && !needs.length) issues.push(planned ? { kind: 'planned', text: 'planned: its question is still open' } : { kind: 'gap', text: 'no evidence' })
        else if (backing.length && !strong.length) issues.push({ kind: 'weak', text: 'backed only by results that are inconclusive or refute it' })
      }
      if (counts && against.length && !m.objections(c.ref).some((o) => o.status === 'answered' || o.status === 'conceded')) issues.push({ kind: 'contradicted', text: `contradicted by ${against.length} result${against.length === 1 ? '' : 's'}, not yet addressed (answer it in an objection, or say it as a limitation)` })
      if (counts && pending.length) issues.push({ kind: 'pending', text: `contradicted (pending): ${pending.map((x) => x.rec.title).join('; ')} isn't finished and may disagree` })
      if (counts && (c.strength || 'shows') === 'shows' && NEEDS_EVIDENCE.includes(c.role || 'main')) {
        if (!strong.length && !planned) issues.push({ kind: 'wording', text: 'says "shows" with no backing result whose outcome is supports', fix: 'suggests' })
        if (!String(c.ci ?? '').trim() && !planned) issues.push({ kind: 'ci', text: 'says "shows" with no CI given (one that excludes 0)', fix: 'suggests' })
      }
      for (const x of ev) if (x.broken) issues.push({ kind: 'broken', text: `cites a deleted lab record: ${x.broken.title}` })
      for (const x of ev) if (x.stale.length) issues.push({ kind: 'stale', text: `${x.rec.title ?? x.ref}: ${x.stale.join(', ')} changed since it was linked`, ref: x.ref, p: x.p })
      for (const x of needs) {
        issues.push({ kind: 'needs', text: `needs ${x.rec.title} (${x.rec.status}${x.rec.due ? `, due ${x.rec.due}` : ', no due date'})`, ref: x.ref })
        if (due && (!x.rec.due || x.rec.due > due)) issues.push({ kind: 'late', text: `${x.rec.title} isn't due before the writing date ${due}`, ref: x.ref })
      }
      if (counts && open.length) issues.push({ kind: 'objection', text: `${open.length} reviewer objection${open.length === 1 ? '' : 's'} still open` })
      if (counts && c.role === 'contribution' && !m.behind(c).some((x) => x.role === 'main' && x.status !== 'cut')) issues.push({ kind: 'contribution', text: 'no main claim behind it (link one: main claim serves this contribution)' })
      const pp = m.paperOf(c)
      const story = counts && (c.role === 'main' || c.role === 'contribution') && pp && m.questions(pp.ref).length && !m.questionOf(c) ? c.role : null
      if (story === 'main') issues.push({ kind: 'story', text: 'answers no question: cut it, or it shows a missing question (link it to a contribution that answers one)' })
      if (story === 'contribution') issues.push({ kind: 'story', text: 'a contribution that answers no question (choose the question it answers)' })
      return { backing, against, pending, needs, open, issues: issues.filter((i) => i.kind !== 'planned'), planned: planned && issues.some((i) => i.kind === 'planned'), suggest: issues.find((i) => i.fix)?.fix ?? '' }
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
      out.push(...m.storyIssues(p))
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

    // ── the story: problem → gaps → questions → answers ──
    /** The gaps a question closes (refs). */
    closesOf: (q) => d.links(q.ref).filter((l) => l.s === q.ref && l.p === L.closes && typeOf(l.o) === T.gap).map((l) => l.o),
    /** The questions that close a gap. */
    closedBy: (g) => d.links(g.ref).filter((l) => l.o === g.ref && l.p === L.closes && typeOf(l.s) === T.question).map((l) => get(l.s)).filter(Boolean),
    toggleCloses(q, gapRef) { if (m.closesOf(q).includes(gapRef)) d.unrelate(q.ref, L.closes, gapRef); else d.relate(q.ref, L.closes, gapRef) },
    /** The questions a claim answers itself (refs). */
    questionsAnswered: (ref) => (ref ? d.links(ref).filter((l) => l.s === ref && l.p === L.answers && typeOf(l.o) === T.question).map((l) => l.o) : []),
    /** The question a claim answers: its own, or the one the contribution it serves answers. */
    questionOf(c) {
      const own = m.questionsAnswered(c.ref)[0] ?? m.questionsAnswered(m.servesOf(c))[0]
      return own ? get(own) : null
    },
    /** A claim answers this question (one question per claim; '' unlinks). */
    setAnswers(c, qRef) {
      for (const o of m.questionsAnswered(c.ref)) d.unrelate(c.ref, L.answers, o)
      if (qRef) d.relate(c.ref, L.answers, qRef)
    },
    /** The claims that answer a question: those linked to it, and the main claims behind them. [{ c, via }] */
    claimsFor(q) {
      const direct = d.links(q.ref).filter((l) => l.o === q.ref && l.p === L.answers && typeOf(l.s) === T.claim).map((l) => get(l.s)).filter(Boolean)
      return [...direct.map((c) => ({ c, via: null })), ...direct.flatMap((x) => m.behind(x).map((c) => ({ c, via: x })))]
    },
    /** The lab questions a paper question draws on. */
    labQuestionsOf: (q) => d.links(q.ref).filter((l) => l.s === q.ref && l.p === 'about' && typeOf(l.o) === LAB.question).map((l) => ({ ref: l.o, rec: l.broken ? null : get(l.o), l })),
    /** The lab questions under the paper's lab project that none of its questions draws on ("not in this paper"). */
    unusedLab(p) {
      const proj = m.labOf(p.ref)
      if (!proj || !m.questions(p.ref).length) return []
      const used = new Set(m.questions(p.ref).flatMap((q) => m.labQuestionsOf(q).map((x) => x.ref)))
      const labels = m.labNumbers(proj)
      // one in use takes its sub-questions and the question it is part of with it (RQ1 used: RQ1a is in too)
      const up = (ref) => { const out = []; for (let x = parentRef({ ref }), i = 0; x && i < 6; x = parentRef({ ref: x }), i++) out.push(x); return out }
      const inUse = (ref) => used.has(ref) || up(ref).some((x) => used.has(x)) || [...used].some((u) => up(u).includes(ref))
      return [...labels].filter(([ref]) => typeOf(ref) === LAB.question && !inUse(ref)).map(([ref, label]) => ({ ref, label, rec: get(ref) }))
    },
    addGap(paperRef, title, f = {}) {
      const g = d.create(T.gap, { title, kind: '', cites: '', order: nextOrder(m.gaps(paperRef)), ...f })
      d.relate(g.ref, 'partOf', paperRef)
      return g
    },
    addQuestion(paperRef, title, f = {}) {
      const q = d.create(T.question, { title, label: '', role: m.questions(paperRef).length ? 'secondary' : 'primary', answer: '', status: 'open', order: nextOrder(m.questions(paperRef)), ...f })
      d.relate(q.ref, 'partOf', paperRef)
      return q
    },
    /**
     * The story's checks, top-down (the brief's too): [{ ref, kind: 'story', text }].
     * A gap no question closes or with no citation; a question nothing answers, whose answer has no main claim behind
     * it, marked answered with no backed main claim, or (primary) with contested claims; questions answered in
     * another order than they are asked; no questions at all.
     */
    storyIssues(p) {
      const out = []
      const qs = m.questions(p.ref)
      const live = qs.filter((q) => Q_LIVE.includes(q.status || 'open'))
      if (!qs.length) out.push({ ref: p.ref, kind: 'story', text: 'no research questions yet: write the story first (problem, gaps, questions)' })
      for (const g of m.gaps(p.ref)) {
        if (!m.closedBy(g).some((q) => Q_LIVE.includes(q.status || 'open'))) out.push({ ref: g.ref, kind: 'story', text: 'no question closes this gap: a promise the paper doesn\'t keep' })
        if (!String(g.cites ?? '').trim() && !d.links(g.ref).some((l) => l.s === g.ref && l.p === L.cites)) out.push({ ref: g.ref, kind: 'story', text: 'no citation: show the prior work that leaves the gap' })
      }
      for (const q of live) {
        const cs = m.claimsFor(q).filter(({ c }) => c.status !== 'cut')
        const mains = cs.filter(({ c }) => c.role === 'main')
        if ((q.status === 'answered' || q.status === 'partial') && !String(q.answer ?? '').trim()) out.push({ ref: q.ref, kind: 'story', text: 'no answer sentence (the paper\'s answer, in one sentence)' })
        if (!cs.length) out.push({ ref: q.ref, kind: 'story', text: 'no claim answers it (a contribution answers the question; main claims serve the contribution)' })
        else if (!mains.length) out.push({ ref: q.ref, kind: 'story', text: 'its answer has no main claim behind it' })
        if (q.status === 'answered' && mains.length && !mains.some(({ c }) => c.status === 'backed')) out.push({ ref: q.ref, kind: 'story', text: 'marked answered, but no main claim behind it is backed' })
        const contested = cs.filter(({ c }) => c.status === 'contested')
        if (q.role === 'primary' && contested.length) out.push({ ref: q.ref, kind: 'story', text: `a primary question with contested claims (${contested.map(({ c }) => c.title).join('; ')}): the headline is at risk` })
      }
      // asked in one order, answered (main claims, in section order) in another
      const at = new Map(m.allClaims(p.ref).map(({ c }, i) => [c.ref, i]))
      const seq = qs.map((q) => ({ q, i: Math.min(...m.claimsFor(q).filter(({ c }) => c.role === 'main').map(({ c }) => at.get(c.ref) ?? Infinity)) })).filter((x) => x.i < Infinity)
      const back = seq.findIndex((x, i) => i > 0 && x.i < seq[i - 1].i)
      if (back > 0) out.push({ ref: p.ref, kind: 'story', text: `questions are answered in another order than they are asked (Q${qs.indexOf(seq[back].q) + 1} before Q${qs.indexOf(seq[back - 1].q) + 1}): reorder the questions, or the results` })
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
      // with a kind, it goes at the end of its IMRaD part (a Methods section before the Results), not last
      const at = IMRAD.findIndex((x) => x.kinds.includes(kind))
      if (at >= 0) {
        const after = m.imrad(paperRef).filter((g) => IMRAD.indexOf(g.part) > at).flatMap((g) => g.sections).filter((x) => x.ref !== s.ref)
        if (after.length) m.reorder(get(s.ref), after[0].ref)
      }
      return get(s.ref) ?? s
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
      const under = (ref) => [T.claim, T.objection, T.exhibit, T.section, T.gap, T.question].flatMap((ty) => d.list(ty, { linkedTo: ref })).filter((x) => parentRef(x) === ref)
      for (const k of under(r.ref)) m.remove(k)
      d.delete(r.ref)
    },
  }
  return m
}
