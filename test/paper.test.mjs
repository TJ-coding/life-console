// The Paper extension (extensions/paper/): its model on the lab's records through the data door, the checks the
// page shows as risks and the agents' brief shows under "Needs attention", exhibit numbering and the skeleton.
import test from 'node:test'
import assert from 'node:assert/strict'
import { buildTaxonomy } from '../src/sdk/vocabulary.js'
import { createDataDoor } from '../src/sdk/data.js'
import { vocabOf, readsOfSays } from '../src/sdk/manifest.js'
import { makeModel as labModel, TYPES as LAB_TYPES } from '../extensions/lab/model.js'
import { BRIEF as LAB_BRIEF } from '../extensions/lab/agents.js'
import { makeModel, TYPES, LINKS } from '../extensions/paper/model.js'
import { BRIEF, AGENTS } from '../extensions/paper/agents.js'
import { skeleton } from '../extensions/paper/export.js'
import manifest from '../extensions/paper/index.js'
import { cleanBrief, brief, resolveForeign, knownFields, resolve } from '../server/mcp-brief.mjs'
import { changeData } from '../server/mcp-extdata.mjs'

const DAY = (n) => new Date(Date.parse('2026-12-03T00:00Z') + n * 86400000).toISOString().slice(0, 10)
const MS = Date.parse('2026-12-03T09:00Z')

/** The ACL example from the design: C1 backed, C2 contested, C3 needing EX1b.3. */
function setup() {
  const state = { todos: [], deadlines: [], timeBlocks: [], entities: [], relations: [], settings: { timezone: 'UTC' },
    plans: [{ id: 'SP-01', planNo: 'SP-01', title: 'PhD year 2', status: 'active', psgs: [{ no: 'ACL', name: 'ACL paper', timeBound: DAY(60) }], sigs: [{ no: 'P-W-ACL', psg: 'ACL', name: 'Write the ACL paper', timeBound: DAY(8), pct: 20 }], events: [] }] }
  const tax = buildTaxonomy([vocabOf('tj/lab', { types: LAB_TYPES }), vocabOf('tj/paper', { types: TYPES, links: LINKS })])
  const door = createDataDoor({ getState: () => state, taxonomy: tax, readsOf: (by) => (by === 'tj/paper' ? readsOfSays(manifest.says) : []) })
  const files = { upload: async () => ({}), remove: async () => {} }
  const lab = labModel({ data: door.as('tj/lab'), files, on: () => () => {} })
  const m = makeModel({ data: door.as('tj/paper'), files, on: () => () => {} })
  // the lab: RQ1 with RQ1a..RQ1c, experiments and results
  const proj = lab.addProject('Diachronic forecasting')
  const rq1 = lab.addQuestion(proj.ref, 'Does forecasting beat persistence?')
  const exp = (q, title, f) => { const x = lab.addExperiment(q.ref, title); lab.update(lab.get(x.ref), f); return lab.get(x.ref) }
  const ex11 = exp(rq1, 'Exp 30: present estimate', { status: 'done', outcome: 'supports' })
  const rq1a = lab.addQuestion(rq1.ref, 'Later eras?')
  const rq1b = lab.addQuestion(rq1.ref, 'Every row?')
  const rq1c = lab.addQuestion(rq1.ref, 'Own b0?')
  const ex1a1 = exp(rq1a, 'Exp 35: dynamics vs no-dynamics', { status: 'done', outcome: 'supports' })
  const fig = lab.addTable(ex1a1, { title: 'JS by era', rows: [['era', 'JS'], ['2020', '0.12']] })
  lab.update(lab.get(fig.ref), { kind: 'figure' })
  const tab = lab.addTable(ex1a1, { title: 'Gain table', rows: [['model', 'gain'], ['DMD', '1.2']] })
  const ex1b1 = exp(rq1b, 'Rows 1-12', { status: 'done', outcome: 'inconclusive' })
  const ex1b3 = exp(rq1b, 'Rerun exps 25-36', { status: 'planned', due: '' })
  const ex1c1 = exp(rq1c, 'Against own b0 in JS', { status: 'done', outcome: 'refutes' })
  const p = m.addPaper('ACL paper')
  return { state, door, lab, m, p, proj, rq1, ex11, ex1a1, fig: lab.get(fig.ref), tab: lab.get(tab.ref), ex1b1, ex1b3, ex1c1 }
}

test('paper: the manifest declares it reads the lab; its brief and notes fit the registry', () => {
  assert.deepEqual(manifest.says.reads, ['tj-coding/lab'])
  const cfg = cleanBrief(BRIEF)
  assert.ok(cfg, 'the brief cleans')
  assert.equal(cfg.flags.length, BRIEF.flags.length, 'no check is dropped')
  assert.equal(cfg.open, 'paper.Claim')
  assert.ok(AGENTS.length <= 6000)
  assert.deepEqual([...knownFields(cfg).get('paper.Exhibit')].sort(), ['kind', 'label', 'order', 'placement', 'title'])
})

test('paper: claims on lab evidence; the risks the page shows', () => {
  const { m, p, ex11, ex1a1, fig, ex1b1, ex1b3, ex1c1, rq1, door } = setup()
  const [intro, , , results] = m.sections(p.ref)
  const c1 = m.addClaim(intro.ref, 'Most of the gain over persistence comes from a better estimate of the present.', { role: 'contribution', strength: 'suggests' })
  const c41 = m.addClaim(results.ref, "DMD's dynamics improve on a no-dynamics control at long horizons", { role: 'main', strength: 'shows' })
  const c42 = m.addClaim(results.ref, 'The results hold on every row', { role: 'main', strength: 'suggests' })
  m.setServes(c41, c1.ref)
  m.cite(c41, fig.ref, 'supports')
  m.cite(c41, ex1c1.ref, 'contradicts')
  m.cite(c41, rq1.ref, 'about')
  m.cite(c42, ex1b1.ref, 'supports')
  m.cite(c42, ex1b3.ref, 'blocks')
  const no = m.numbers(p)
  assert.equal(no.get(c41.ref), 'C4.1')
  // a result's outcome is its experiment's
  assert.equal(m.outcomeOf(fig), 'supports')
  const g = m.glance(c41, { due: DAY(8) })
  assert.deepEqual(g.issues.map((i) => i.kind).sort(), ['ci', 'contradicted'], '"shows" with no CI; contradicted and not addressed')
  assert.equal(m.suggestedStatus(c41), 'contested')
  // an answered objection addresses the contradiction; a CI makes "shows" fair
  const o = m.addObjection(c41.ref, 'Does it beat its own b0?')
  m.update(o, { status: 'answered', answer: 'b0 is not like-for-like' })
  m.update(m.get(c41.ref), { ci: '[0.8, 2.1] pp' })
  assert.deepEqual(m.glance(m.get(c41.ref)).issues, [])
  // C4.2: inconclusive backing, needs EX1b.3 with no date before the writing date
  const kinds = m.glance(c42, { due: DAY(8) }).issues.map((i) => i.kind)
  assert.deepEqual(kinds.sort(), ['late', 'needs', 'weak'])
  assert.equal(m.suggestedStatus(c42), 'weak')
  // the contribution has a main claim behind it; a lone contribution doesn't
  const c0 = m.addClaim(intro.ref, 'A second contribution', { role: 'contribution' })
  assert.ok(m.glance(c0).issues.some((i) => i.kind === 'contribution'))
  assert.ok(!m.glance(c1).issues.some((i) => i.kind === 'contribution'))
  // the plan gives the writing date
  m.setPlan(p, 'core.Plan/SP-01')
  m.update(p, { goal: 'P-W-ACL' })
  m.reconcile()
  assert.equal(m.get(p.ref).due, DAY(8))
  assert.deepEqual(m.milestones(m.get(p.ref)).map((x) => x.no), ['P-W-ACL', 'ACL'])
  // the lab result changes after it was linked: stale; checking it again re-pins it
  door.as('tj/lab').update(ex1a1.ref, { outcome: 'inconclusive' })
  assert.deepEqual(m.glance(m.get(c41.ref)).issues.map((i) => i.kind).sort(), ['weak', 'wording'])
  door.as('tj/lab').update(fig.ref, { caveat: 'sample-based' })
  assert.ok(m.glance(m.get(c41.ref)).issues.some((i) => i.kind === 'stale' && /caveat/.test(i.text)))
  m.recheck(m.get(c41.ref), fig.ref, 'supports')
  assert.ok(!m.glance(m.get(c41.ref)).issues.some((i) => i.kind === 'stale'))
  // a deleted lab record shows as a broken link
  door.as('tj/lab').delete(ex1c1.ref)
  assert.ok(m.glance(m.get(c41.ref)).issues.some((i) => i.kind === 'broken'))
  void ex11
})

test('paper: exhibits numbered as LaTeX would, against the budget; the skeleton', () => {
  const { m, p, fig, tab } = setup()
  const secs = m.sections(p.ref)
  const results = secs.find((s) => s.kind === 'results')
  m.update(p, { maxMain: '1' })
  assert.equal(m.unplaced(p).length, 2)
  const e1 = m.addExhibit(results.ref, fig.ref, 'main')
  const e2 = m.addExhibit(results.ref, tab.ref, 'main')
  const e3 = m.addExhibit(secs[1].ref, fig.ref, 'appendix')
  const nums = m.exhibitNumbers(m.get(p.ref))
  assert.equal(nums.get(e1.ref), 'Fig. 1')
  assert.equal(nums.get(e2.ref), 'Tab. 1')
  assert.equal(nums.get(e3.ref), 'Fig. A1')
  assert.equal(m.unplaced(p).length, 0)
  assert.ok(m.risks(m.get(p.ref)).some((r) => r.kind === 'budget' && /2 main-text exhibits, over the budget of 1/.test(r.text)))
  assert.ok(!m.risks(m.get(p.ref)).some((r) => r.kind === 'venue'), 'it starts with a Limitations section')
  m.addClaim(results.ref, 'Gains come from the present estimate (50% of it)', { role: 'main' })
  const tex = skeleton(m, m.get(p.ref), { labLabel: () => 'EX1a.1 Figure 1' })
  assert.match(tex, /\\section\{Results\}\\label\{sec:results\}/)
  assert.match(tex, /Gains come from the present estimate \(50\\% of it\)/)
  assert.match(tex, /\\caption\{JS by era\}\\label\{fig:js-by-era\}/)
  assert.match(tex, /\\begin\{tabular\}\{ll\}\n\\toprule\nmodel & gain/)
  assert.match(tex, /\\appendix[\s\S]*\\caption\{JS by era\}/)
  const mdx = skeleton(m, m.get(p.ref), { fmt: 'markdown' })
  assert.match(mdx, /## 4 Results/)
  assert.match(mdx, /\| model \| gain \|/)
})

test("paper: the agents' brief runs the checks, with the lab's records live", () => {
  const { state, m, p, fig, ex1b1, ex1b3, ex1c1 } = setup()
  const results = m.sections(p.ref).find((s) => s.kind === 'results')
  m.update(p, { due: DAY(8), aim: 'Forecast a diachronic LM beyond its cutoff' })
  const others = [{ pkg: 'tj/lab', title: 'Research lab', cfg: cleanBrief(LAB_BRIEF) }, { pkg: 'tj/paper', title: 'Paper', cfg: cleanBrief(BRIEF) }]
  const cfg = cleanBrief(BRIEF)
  const res = (r) => resolveForeign(state, others, r)?.ref ?? r
  // one call: a claim, its place, evidence, a needed experiment (atomic, refs into the lab)
  changeData(state, { pkg: 'tj/paper', reads: new Set(['lab']), resolve: res, known: knownFields(cfg), changes: [
    { op: 'create', type: 'Claim', as: 'c', fields: { title: 'Dynamics help', statement: 'Dynamics beat a no-dynamics control', role: 'main', strength: 'shows', status: 'draft', order: 1 } },
    { op: 'link', from: '$c', link: 'partOf', to: results.ref },
    { op: 'link', from: 'lab:EX1a.1 Figure 1', link: 'supports', to: '$c' },
    { op: 'link', from: 'lab:EX1c.1', link: 'contradicts', to: '$c' },
    { op: 'create', type: 'Claim', as: 'd', fields: { title: 'Every row', statement: 'It holds on every row', role: 'main', strength: 'suggests', status: 'draft', order: 2 } },
    { op: 'link', from: '$d', link: 'partOf', to: results.ref },
    { op: 'link', from: 'lab:EX1b.1', link: 'supports', to: '$d' },
    { op: 'link', from: 'lab:EX1b.2', link: 'blocks', to: '$d' },
    { op: 'create', type: 'Claim', as: 'e', fields: { title: 'Bare', statement: 'An unbacked claim', role: 'supporting', strength: 'suggests', status: 'draft', order: 3 } },
    { op: 'link', from: '$e', link: 'partOf', to: results.ref },
  ] })
  assert.throws(() => changeData(state, { pkg: 'tj/paper', reads: new Set(['lab']), resolve: res, known: knownFields(cfg), changes: [{ op: 'update', ref: m.allClaims(p.ref)[0].c.ref, fields: { strenght: 'shows' } }] }), /strenght/)
  const b = brief(state, { pkg: 'tj/paper', cfg, others, ms: MS })
  assert.match(b, /^# Paper \(tj\/paper\): brief for 2026-12-03\n\nP-01 #\w+ ACL paper: outline · writing due 2026-12-11 \(in 8d\)\n {2}The field: not written yet\n {2}Gaps: none yet\n {2}Questions: none yet\n {2}Contributions: none yet\n {2}Exhibits: main 0 · appendix 0\n\nOpen claims/)
  assert.match(b, /- P-01 C4\.1 #\w+ Dynamics help: wording too strong: "shows" with no CI given/)
  assert.match(b, /- P-01 C4\.1 #\w+ Dynamics help: contradicted, and not addressed[^\n]*: lab EX1c\.1 #\w+ "Against own b0 in JS" \(done; outcome refutes\)/)
  assert.match(b, /- P-01 C4\.2 #\w+ Every row: backed only by results that are inconclusive or refute it: lab EX1b\.1/)
  assert.match(b, /- P-01 C4\.2 #\w+ Every row: needs an experiment that isn't done: lab EX1b\.2 #\w+ "Rerun exps 25-36" \(planned; no due date\)/)
  assert.match(b, /- P-01 C4\.2 #\w+ Every row: needs an experiment not due before the writing date: lab EX1b\.2/)
  assert.match(b, /- P-01 C4\.3 #\w+ Bare: no evidence/)
  assert.doesNotMatch(b, /no Limitations section/)
  assert.match(b, /P-01 #\w+ ACL paper \(outline; due 2026-12-11\)\n {2}aim: Forecast a diachronic LM/)
  assert.match(b, /⇄ supports ← lab EX1a\.1 Figure 1 #\w+ "JS by era"/)
  // an exhibit with no lab result, over the budget; then fixed
  m.update(m.get(p.ref), { maxMain: '0' })
  const e = m.addExhibit(results.ref, fig.ref, 'main')
  const lone = m.addExhibit(results.ref, '', 'main')
  void lone; void ex1b1; void ex1b3; void ex1c1
  const b2 = brief(state, { pkg: 'tj/paper', cfg, others, ms: MS })
  assert.match(b2, /- P-01 S4 Figure 2 #\w+ Exhibit: an exhibit with no lab result behind it/)
  assert.doesNotMatch(b2, /S4 Figure 1 #\w+ [^\n]*an exhibit with no lab result/)
  m.update(m.get(p.ref), { maxMain: '1' })
  assert.match(brief(state, { pkg: 'tj/paper', cfg, others, ms: MS }), /P-01 #\w+ ACL paper: more main-text exhibits than the budget \(2 of 1\)/)
  void e
})

test('paper: writing date from the plan, the head, CI and pending contradictions, notes, broken links cleared', () => {
  const { state, m, p, fig, ex1b3, ex1c1, door } = setup()
  const others = [{ pkg: 'tj/lab', title: 'Research lab', cfg: cleanBrief(LAB_BRIEF) }, { pkg: 'tj/paper', title: 'Paper', cfg: cleanBrief(BRIEF) }]
  const cfg = cleanBrief(BRIEF)
  const res = (r) => resolveForeign(state, others, r)?.ref ?? r
  const run = (changes) => changeData(state, { pkg: 'tj/paper', reads: new Set(['lab']), resolve: res, known: knownFields(cfg), changes })
  const results = m.sections(p.ref).find((s) => s.kind === 'results')
  const intro = m.sections(p.ref)[0]
  // the goal names the plan's milestone: the brief has the date with no page opened (due stays empty)
  run([{ op: 'update', ref: p.ref, fields: { goal: 'P-W-ACL', maxMain: '6' } }])
  assert.equal(m.get(p.ref).due, undefined)
  run([
    { op: 'create', type: 'Claim', as: 'k', fields: { title: 'Gain', statement: 'Most of the gain…', role: 'contribution', strength: 'suggests', status: 'backed', order: 1 } },
    { op: 'link', from: '$k', link: 'partOf', to: intro.ref },
    { op: 'create', type: 'Claim', as: 'c', fields: { title: 'Dynamics help', statement: 'Dynamics beat no-dynamics', role: 'main', strength: 'shows', status: 'draft', order: 1 } },
    { op: 'link', from: '$c', link: 'partOf', to: results.ref },
    { op: 'link', from: '$c', link: 'serves', to: '$k' },
    { op: 'link', from: 'lab:EX1a.1 Figure 1', link: 'supports', to: '$c' },
    { op: 'link', from: 'lab:EX1b.2', link: 'contradicts', to: '$c', note: 'may not hold on rows 25-36' },
  ])
  m.addExhibit(results.ref, fig.ref, 'main')
  const b = brief(state, { pkg: 'tj/paper', cfg, others, ms: MS })
  assert.match(b, /^# Paper \(tj\/paper\): brief for 2026-12-03\n\nP-01 #\w+ ACL paper: outline · writing due 2026-12-11 \(in 8d, from P-W-ACL\)\n {2}The field: not written yet\n {2}Gaps: none yet\n {2}Questions: none yet\n {2}Contributions: C1\.1 backed\n {2}Exhibits: main 1 \/ 6 · appendix 0\n\nOpen claims/)
  // a running experiment contradicting is pending, not a firm contradiction; "shows" with a supporting result but no CI
  assert.match(b, /C4\.1 #\w+ Dynamics help: contradicted \(pending\): a run that isn't finished may disagree: lab EX1b\.2 #\w+ "Rerun exps 25-36" \(planned; no due date\)\n/)
  assert.match(b, /⇄ contradicts ← lab EX1b\.2 #\w+ "Rerun exps 25-36" \(planned; no due date\) — note: "may not hold on rows 25-36"/)
  assert.doesNotMatch(b, /Dynamics help: contradicted, and not addressed/)
  assert.match(b, /Dynamics help: wording too strong: "shows" with no CI given/)
  const c = m.allClaims(p.ref).find(({ c: x }) => x.title === 'Dynamics help').c
  assert.deepEqual(m.glance(c).issues.map((i) => i.kind).sort(), ['ci', 'pending'])
  assert.equal(m.evidenceOf(c).find((x) => x.p === 'contradicts').l.note, 'may not hold on rows 25-36')
  // CI asked for on its own, also with no supporting result
  m.uncite(c, fig.ref, 'supports')
  assert.deepEqual(m.glance(m.get(c.ref)).issues.map((i) => i.kind).sort(), ['ci', 'gap', 'pending', 'wording'])
  // the lab deletes a needed experiment (forced): the link stays broken; unlink it by the dead #id, or clear them all
  run([{ op: 'link', from: 'lab:EX1c.1', link: 'blocks', to: c.ref }, { op: 'link', from: 'lab:EX1b.2', link: 'blocks', to: c.ref }])
  door.as('tj/lab').delete(ex1c1.ref)
  door.as('tj/lab').delete(ex1b3.ref)
  const bb = brief(state, { pkg: 'tj/paper', cfg, others, ms: MS })
  const dead = new RegExp(`\\[deleted \\d{4}-\\d\\d-\\d\\d, was #${ex1c1.id.slice(0, 4)}\\] \\(remove it`)
  assert.match(bb, dead)
  assert.match(run([{ op: 'unlink', from: `lab:#${ex1c1.id.slice(0, 4)}`, link: 'blocks', to: c.ref }]), /Unlinked the broken link/)
  assert.doesNotMatch(brief(state, { pkg: 'tj/paper', cfg, others, ms: MS }), dead)
  assert.match(run([{ op: 'clear_broken', ref: c.ref }]), /Removed 2 links to deleted records/, 'blocks and contradicts from EX1b.2')
  assert.equal(state.relations.filter((l) => l.broken).length, 0)
  // on the page: × on a broken row removes it too
  m.cite(m.get(c.ref), fig.ref, 'supports')
  door.as('tj/lab').delete(fig.ref)
  const broken = m.evidenceOf(m.get(c.ref)).find((x) => x.broken)
  m.uncite(m.get(c.ref), broken.ref, broken.p)
  assert.equal(m.evidenceOf(m.get(c.ref)).filter((x) => x.broken).length, 0)
})

test('paper: the story, top-down: the field, gaps, questions and their answers; checks one link down; planned claims', () => {
  const { state, m, p, proj, rq1, fig, ex11, lab } = setup()
  const others = [{ pkg: 'tj/lab', title: 'Research lab', cfg: cleanBrief(LAB_BRIEF) }, { pkg: 'tj/paper', title: 'Paper', cfg: cleanBrief(BRIEF) }]
  const cfg = cleanBrief(BRIEF)
  const res = (r) => resolveForeign(state, others, r)?.ref ?? resolve(state, cfg, r)
  const run = (changes) => changeData(state, { pkg: 'tj/paper', reads: new Set(['lab']), resolve: res, known: knownFields(cfg), changes, links: LINKS.map((l) => l.id) })
  const sec = (k) => m.sections(p.ref).find((s) => s.kind === k)
  m.setLab(p, proj.ref)
  m.update(m.get(p.ref), { territoryPoints: 'Diachronic LMs go stale after their cutoff.' })
  // the frame first: two gaps, three questions, in one call; labels G1, Q1 work at once
  run([
    { op: 'create', type: 'Gap', as: 'g1', fields: { title: 'No work forecasts the LM itself beyond the cutoff', kind: 'method', order: 1 } },
    { op: 'link', from: '$g1', link: 'partOf', to: p.ref },
    { op: 'create', type: 'Gap', as: 'g2', fields: { title: 'Gains are not separated from smoothing', kind: 'confounded', cites: 'smith2024', order: 2 } },
    { op: 'link', from: '$g2', link: 'partOf', to: p.ref },
    { op: 'create', type: 'Question', as: 'q1', fields: { title: 'Can a forecast beat persistence leak-free?', role: 'primary', status: 'answered', answer: 'Yes, by 1.2 pp JS.', order: 1 } },
    { op: 'link', from: '$q1', link: 'partOf', to: p.ref },
    { op: 'link', from: '$q1', link: 'about', to: 'lab:RQ1' },
    { op: 'create', type: 'Question', as: 'q2', fields: { title: 'Is the gain dynamics or a better present?', role: 'primary', status: 'partial', answer: '', order: 2 } },
    { op: 'link', from: '$q2', link: 'partOf', to: p.ref },
    { op: 'link', from: '$q2', link: 'closes', to: '$g2' },
    { op: 'create', type: 'Question', as: 'q3', fields: { title: 'Does it transfer to arXiv?', role: 'secondary', status: 'open', order: 3 } },
    { op: 'link', from: '$q3', link: 'partOf', to: p.ref },
  ])
  assert.match(run([{ op: 'link', from: 'Q1', link: 'closes', to: 'G1' }]), /closes/)
  const [q1, q2, q3] = m.questions(p.ref)
  const [g1, g2] = m.gaps(p.ref)
  assert.deepEqual([m.numbers(p).get(g1.ref), m.numbers(p).get(q3.ref)], ['G1', 'Q3'])
  // answers: a contribution answers Q1, a main claim serves it; Q2's main claim answers itself and is contested;
  // a claim under the open Q3 with no evidence is planned
  const k = m.addClaim(sec('intro').ref, 'Most of the gain comes from a better present', { role: 'contribution', status: 'backed' })
  m.setAnswers(k, q1.ref)
  const c1 = m.addClaim(sec('results').ref, 'A forecast beats persistence', { role: 'main', status: 'backed', strength: 'suggests' })
  m.setServes(c1, k.ref)
  m.cite(c1, fig.ref, 'supports')
  const c2 = m.addClaim(sec('results').ref, 'The dynamics help', { role: 'main', status: 'contested', strength: 'suggests' })
  m.setAnswers(c2, q2.ref)
  m.cite(c2, ex11.ref, 'supports')
  const c3 = m.addClaim(sec('results').ref, 'It transfers to arXiv', { role: 'main', status: 'draft', strength: 'shows' })
  m.setAnswers(c3, q3.ref)
  const lone = m.addClaim(sec('results').ref, 'An orphan', { role: 'main', status: 'draft', strength: 'suggests' })
  m.cite(lone, fig.ref, 'supports')

  // the page's checks
  const issues = m.risks(m.get(p.ref)).filter((r) => r.kind === 'story').map((r) => `${m.numbers(p).get(r.ref)} ${r.text}`)
  assert.ok(issues.some((t) => /^G1 no citation/.test(t)))
  assert.ok(!issues.some((t) => /^G2/.test(t)), 'G2 is closed and cited')
  assert.ok(issues.some((t) => /^Q2 no answer sentence/.test(t)))
  assert.ok(issues.some((t) => /^Q2 a primary question with contested claims \(The dynamics help\)/.test(t)))
  assert.ok(!issues.some((t) => /^Q1/.test(t)), 'Q1: answered, backed main claim behind it')
  assert.ok(issues.some((t) => /^C4\.4 answers no question/.test(t)), issues.join('\n'))
  assert.deepEqual(m.glance(m.get(c3.ref)).issues.map((i) => i.kind), [], 'planned: no evidence, no CI is the plan under an open question')
  assert.equal(m.glance(m.get(c3.ref)).planned, true)
  assert.equal(m.questionOf(m.get(c1.ref)).ref, q1.ref, 'through the contribution it serves')
  assert.deepEqual(m.unusedLab(m.get(p.ref)).map((x) => x.label), [], 'RQ1 is used: its sub-questions are in too')
  const rq2 = lab.addQuestion(proj.ref, 'Does richer DMD help?')
  assert.deepEqual(m.unusedLab(m.get(p.ref)).map((x) => x.label), ['RQ2'])

  // the brief: the story first, with the warnings beside each piece
  const b = brief(state, { pkg: 'tj/paper', cfg, others, ms: MS })
  assert.match(b, /\n {2}The field: Diachronic LMs go stale after their cutoff\.\n {2}Gaps:\n {4}G1 #\w+ No work forecasts the LM itself beyond the cutoff · closed by Q1 answered {2}⚠ no citation: show the prior work that leaves the gap\n {4}G2 #\w+ Gains are not separated from smoothing · closed by Q2 partial ⚑ {2}✔\n/)
  assert.match(b, /\n {4}Q1 #\w+ \[primary\] Can a forecast beat persistence leak-free\? · answered · claims C1\.1 backed, C4\.1 backed · lab RQ1 "Does forecasting beat persistence\?" {2}✔\n/)
  assert.match(b, /\n {4}Q2 #\w+ \[primary\] Is the gain dynamics or a better present\? · partial · claims C4\.2 contested {2}⚠ no answer sentence[^\n]*; a primary question with contested claims: the headline is at risk\n/)
  assert.match(b, /\n {4}Q3 #\w+ \[secondary\] Does it transfer to arXiv\? · open · claims C4\.3 draft {2}✔\n/)
  assert.match(b, /\n {2}Lab questions not in this paper: RQ2 "Does richer DMD help\?"\n/)
  assert.match(b, /- P-01 C4\.4 #\w+ An orphan: a main claim that answers no question/)
  assert.doesNotMatch(b, /C4\.3 #\w+ It transfers to arXiv: (no evidence|wording too strong)/, 'planned')
  assert.doesNotMatch(b, /C4\.1 #\w+ [^\n]*answers no question/, 'via the contribution it serves')
  assert.doesNotMatch(b, /no research questions yet/)
  assert.match(b, /\n {2}G1 #\w+ No work forecasts/, 'drawn in the tree under the paper')
  assert.match(b, /\n {2}Q1 #\w+ \[primary\] Can a forecast[^\n]*\n {4}answer: Yes, by 1\.2 pp JS\./)
  assert.doesNotMatch(b, /answered in another order/)
  // asked Q1 then Q2, but Q2's answer is told first in Results: out of order
  m.reorder(m.get(c2.ref), c1.ref)
  assert.match(brief(state, { pkg: 'tj/paper', cfg, others, ms: MS }), /ACL paper: questions are answered in another order than they are asked[^\n]* \(Q2 comes before Q1\)/)
  assert.ok(m.risks(m.get(p.ref)).some((r) => /Q2 before Q1/.test(r.text)))
  // Q3 is no longer open: its claim is no longer planned
  m.update(m.get(q3.ref), { status: 'partial', answer: 'Yes in JS and perplexity.' })
  assert.match(brief(state, { pkg: 'tj/paper', cfg, others, ms: MS }), /C4\.3 #\w+ It transfers to arXiv: no evidence/)
  // deleting the paper takes its story with it
  m.remove(m.get(p.ref))
  assert.equal(state.entities.filter((e) => e.type === 'paper.Gap' || e.type === 'paper.Question').length, 0)
  void rq1
})
