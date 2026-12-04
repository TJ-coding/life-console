// The Research lab extension (extensions/lab): its records through the real data door, and the LaTeX it writes.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { buildTaxonomy } from '../src/sdk/vocabulary.js'
import { createDataDoor } from '../src/sdk/data.js'
import { vocabOf } from '../src/sdk/manifest.js'
import { checkFiles } from '../src/sdk/files.js'
import { checkFilesCode } from '../server/registry.mjs'
import { makeModel, TYPES, questionGlance } from '../extensions/lab/model.js'
import { brief, resolve, todayLine, cleanBrief } from '../server/mcp-brief.mjs'
import { BRIEF } from '../extensions/lab/agents.js'
import { parseCsv, tableTex, figureTex, tex, slug, kindOf } from '../extensions/lab/latex.js'

function setup() {
  const state = { todos: [], deadlines: [], plans: [{ id: 'SP-01', title: 'PhD', status: 'active', psgs: [], sigs: [] }], timeBlocks: [], entities: [], relations: [] }
  const tax = buildTaxonomy([vocabOf('tj/lab', { types: TYPES })])
  const door = createDataDoor({ getState: () => state, taxonomy: tax })
  const files = new Map()
  let n = 0
  const lc = { data: door.as('tj/lab'), files: { upload: async (f) => { const id = `f${++n}`; files.set(id, f); return { id, name: f.name, type: f.type, size: 3 } }, remove: async (id) => files.delete(id) } }
  return { state, tax, files, m: makeModel(lc) }
}

test('lab: its types are valid vocabulary', () => {
  const { tax } = setup()
  assert.deepEqual(tax.problems ?? [], [])
})

test('lab: project → question → experiment → evidence; a question is answered by evidence', async () => {
  const { m, files } = setup()
  const p = m.addProject('DEER++')
  const q = m.addQuestion(p.ref, 'Does centered cosine fix hubness?')
  const x = m.addExperiment(q.ref, 'Hub score per layer')
  assert.deepEqual(m.questions(p.ref).map((r) => r.id), [q.id])
  assert.deepEqual(m.experiments(q.ref).map((r) => r.id), [x.id])
  const ev = await m.addEvidence(x, { name: 'hub_scores.csv', type: 'text/csv' })
  assert.equal(ev.kind, 'table')
  assert.equal(files.size, 1)
  m.update(q, { status: 'answered' })
  assert.equal(questionGlance(m, m.get(q.ref)).needsEvidence, true, 'answered with nothing behind it')
  m.toggleSupports(ev, q.ref)
  assert.equal(questionGlance(m, m.get(q.ref)).needsEvidence, false)
  assert.equal(m.supporting(q.ref).length, 1)
})

test('lab: an open experiment with a due date is one core deadline; done, it has none', () => {
  const { m, state } = setup()
  const p = m.addProject('P')
  const q = m.addQuestion(p.ref, 'Q')
  let x = m.addExperiment(q.ref, 'Run A')
  assert.equal(state.deadlines.length, 0)
  x = m.update(x, { due: '2026-12-20', status: 'running' })
  assert.deepEqual(state.deadlines.map((d) => [d.title, d.due]), [['Experiment: Run A', '2026-12-20T23:59']])
  x = m.update(x, { due: '2026-12-22' })
  assert.deepEqual(state.deadlines.map((d) => d.due), ['2026-12-22T23:59'], 'moved, not duplicated')
  x = m.update(x, { status: 'done' })
  assert.equal(state.deadlines.length, 0)
  assert.equal(m.get(x.ref).done, true)
})

test('lab: next steps are todos; deleting a project removes its records and files but keeps todos', async () => {
  const { m, state, files } = setup()
  const p = m.addProject('P')
  const q = m.addQuestion(p.ref, 'Q')
  const x = m.update(m.addExperiment(q.ref, 'X'), { due: '2026-12-20' })
  await m.addEvidence(x, { name: 'fig.png', type: 'image/png' })
  m.addTodo(x, 'rerun on Pythia')
  m.addLog(m.get(x.ref), 'ran the sweep')
  m.setPlan(p, 'core.Plan/SP-01')
  assert.deepEqual(m.todos(m.get(x.ref)).map((t) => t.title), ['rerun on Pythia'])
  assert.equal(m.get(x.ref).log.length, 1)
  assert.ok(m.planOf(p))
  await m.remove(m.get(p.ref))
  assert.equal(state.entities.length, 0)
  assert.equal(state.deadlines.length, 0)
  assert.equal(files.size, 0)
  assert.equal(state.todos.length, 1, 'todos stay on the planner')
})

test('lab: a typed or pasted table is evidence kept in the record', () => {
  const { m, files } = setup()
  const q = m.addQuestion(m.addProject('P').ref, 'Q')
  const x = m.addExperiment(q.ref, 'X')
  const t = m.addTable(x, { title: ' Accuracy ', rows: parseCsv('model\tacc\nA\t0.91\nB\t0.88\n\n') })
  assert.equal(t.kind, 'table')
  assert.equal(t.title, 'Accuracy')
  assert.deepEqual(t.rows, [['model', 'acc'], ['A', '0.91'], ['B', '0.88']])
  assert.equal(files.size, 0, 'no upload')
  assert.deepEqual(m.evidence(x.ref).map((e) => e.id), [t.id])
  m.updateTable(t, { rows: [['a'], ['1', '2']] })
  assert.deepEqual(m.get(t.ref).rows, [['a', ''], ['1', '2']], 'made rectangular')
  m.toggleSupports(m.get(t.ref), q.ref)
  assert.equal(m.supporting(q.ref).length, 1)
})

test('lab: reconcile picks up changes made elsewhere (an agent over MCP): done, deadline, evidence kind', () => {
  const { m, state } = setup()
  const q = m.addQuestion(m.addProject('P').ref, 'Q')
  const x = m.addExperiment(q.ref, 'X')
  const ev = m.addTable(x, { rows: [['a']] })
  // as change_extension_data would write them: plain fields, no deadline
  const xr = state.entities.find((r) => r.id === x.id)
  Object.assign(xr, { due: '2027-01-15', status: 'running' })
  const er = state.entities.find((r) => r.id === ev.id)
  Object.assign(er, { rows: undefined, kind: undefined, fileId: 'f9', mime: 'image/png', name: 'fig.png' })
  m.reconcile()
  assert.equal(state.deadlines.length, 1)
  assert.equal(state.deadlines[0].due, '2027-01-15T23:59')
  assert.equal(m.get(ev.ref).kind, 'figure')
  Object.assign(state.entities.find((r) => r.id === x.id), { status: 'done' })
  m.reconcile()
  assert.equal(m.get(x.ref).done, true)
  assert.equal(state.deadlines.length, 0, 'a done experiment has no deadline')
  const before = JSON.stringify(state)
  m.reconcile()
  assert.equal(JSON.stringify(state), before, 'nothing to do: nothing written')
})

test('lab: the brief for agents reads the records as the page shows them', async () => {
  const { m, state } = setup()
  state.settings = { timezone: 'UTC' }
  const cfg = cleanBrief(BRIEF)
  const ms = Date.parse('2026-12-03T09:00:00Z')
  const p = m.addProject('Hubness in KG probing')
  m.update(p, { aim: 'Show hubness explains probe disagreement' })
  const q1 = m.addQuestion(p.ref, 'Is disagreement caused by hubs?')
  const q2 = m.addQuestion(p.ref, 'Does centered cosine fix it?')
  const x1 = m.addExperiment(q1.ref, 'Hub score per layer')
  const x2 = m.addExperiment(q1.ref, 'Correlate with disagreement')
  const x3 = m.addExperiment(q2.ref, 'Centered cosine on Pythia')
  m.update(x1, { status: 'done', outcome: 'supports', results: 'Hub score rises from 0.12 to 0.83 by layer 32' })
  m.update(x2, { status: 'running', due: '2026-12-05', hypothesis: 'r > 0.5', dv: 'Spearman r' })
  m.addLog(m.get(x2.ref), 'Started the sweep on 4 GPUs')
  m.update(x3, { due: '2026-12-20' })
  const t = m.addTable(m.get(x1.ref), { title: 'Hub score by layer', rows: [['layer', 'hub'], ['4', '0.12'], ['32', '0.83']] })
  m.update(q2, { status: 'answered' })

  const out = brief(state, { pkg: 'tj/lab', cfg, ms })
  assert.match(out, /Open experiments \(soonest due first\):\n- RP-01 EX1\.2 Correlate with disagreement: running, due 2026-12-05 \(in 2d\)/)
  assert.match(out, /under RP-01 Hubness in KG probing › RQ1 Is disagreement caused by hubs\?/)
  assert.match(out, /hypothesis: r > 0\.5 · measures: Spearman r/)
  assert.match(out, /last log \d{4}-\d\d-\d\d: Started the sweep on 4 GPUs/)
  assert.ok(out.indexOf('EX1.2 Correlate') < out.indexOf('EX2.1 Centered'), 'soonest due first')
  assert.match(out, /Needs attention:\n- RP-01 RQ2 #\w+ Does centered cosine fix it\?: marked answered, but no result backs it/)
  assert.match(out, /EX1\.1 #\w+ Hub score per layer \(done; outcome supports; found: Hub score rises from 0\.12 to 0\.83 by layer 32; Table 1 "Hub score by layer"\)/)

  const one = brief(state, { pkg: 'tj/lab', cfg, ms, item: 'EX1.2' })
  assert.match(one, /^# RP-01 EX1\.2 Correlate with disagreement\nref lab\.Experiment\//)
  assert.match(one, /in RQ1 Is disagreement caused by hubs\?/)
  assert.match(one, /What its siblings found:\n- EX1\.1 Hub score per layer: supports; Hub score rises/)
  assert.match(one, /\(not filled in: .*method/)
  const done = brief(state, { pkg: 'tj/lab', cfg, ms, item: 'EX1.1' })
  assert.match(done, /Results:\n- Table 1 #\w+: Hub score by layer \(ref lab\.Evidence\/\w+\)\n {4}layer\thub\n {4}4\t0\.12/)

  assert.equal(resolve(state, cfg, 'EX2.1'), x3.ref)
  assert.equal(resolve(state, cfg, 'RP-01 RQ2'), q2.ref)
  assert.equal(resolve(state, cfg, t.ref), t.ref, 'refs pass through')
  m.addQuestion(m.addProject('Second').ref, 'Another')
  assert.throws(() => resolve(state, cfg, 'RQ1'), /more than one project.*'RP-01 RQ1'/)
  assert.match(todayLine(state, { pkg: 'tj/lab', cfg, ms }), /^- Research lab: 2 open, 1 due within a week; next RP-01 EX1\.2 "Correlate with disagreement" in 2d/)
  assert.equal(cleanBrief({ levels: 'nope' }), null)
})

test('lab: LaTeX for figures and tables; CSV with quotes; kinds', () => {
  assert.equal(tex('50% of a_b & {c}'), '50\\% of a\\_b \\& \\{c\\}')
  assert.equal(slug('Loss vs. steps (Llama)'), 'loss-vs-steps-llama')
  assert.deepEqual(parseCsv('model,acc\n"Llama, 8B",0.71\r\nPythia,"0.6"\n'), [['model', 'acc'], ['Llama, 8B', '0.71'], ['Pythia', '0.6']])
  assert.deepEqual(parseCsv('a\tb\n1\t2'), [['a', 'b'], ['1', '2']])
  const t = tableTex([['model', 'acc'], ['Llama', '0.71']], { caption: 'Accuracy', label: 'Accuracy' })
  assert.match(t, /\\begin\{tabular\}\{lr\}/)
  assert.match(t, /\\label\{tab:accuracy\}/)
  assert.match(figureTex({ name: 'loss.pdf', caption: 'Loss' }), /includegraphics\[width=\\linewidth\]\{figures\/loss\.pdf\}/)
  assert.equal(kindOf('image/png', 'a.png'), 'figure')
  assert.equal(kindOf('text/csv', 'a.csv'), 'table')
  assert.equal(kindOf('', 'run.npz'), 'data')
})

test('lab: passes the registry checks it will be published with', () => {
  const dir = new URL('../extensions/lab/', import.meta.url)
  const files = Object.fromEntries(fs.readdirSync(dir).filter((f) => f.endsWith('.js')).map((f) => [f, fs.readFileSync(new URL(f, dir), 'utf8')]))
  assert.deepEqual(checkFiles(files).errors, [])
  const checks = checkFilesCode(files, { internet: [] })
  assert.deepEqual(checks.blocked, [])
  assert.deepEqual(checks.warnings, [])
})

test('lab: sub-questions (one level), an experiment answering several questions, waiting, the labels the brief gives', async () => {
  const { m, state } = setup()
  state.settings = { timezone: 'UTC' }
  const cfg = cleanBrief(BRIEF)
  const ms = Date.parse('2026-12-03T09:00:00Z')
  const p = m.addProject('Cutoffs')
  const q1 = m.addQuestion(p.ref, 'Does the cutoff matter?')
  const q2 = m.addQuestion(p.ref, 'Is it the same across languages?')
  const s1 = m.addQuestion(q1.ref, 'For short contexts?')
  const s2 = m.addQuestion(q1.ref, 'For long contexts?')
  assert.throws(() => m.addQuestion(s1.ref, 'Too deep'), /one level/)
  assert.deepEqual(m.questions(p.ref).map((q) => q.id), [q1.id, q2.id], 'sub-questions are not top-level questions')
  assert.deepEqual(m.subQuestions(q1.ref).map((q) => q.id), [s1.id, s2.id])
  assert.equal(m.isSub(m.get(s1.ref)), true)
  assert.equal(m.projectOf(m.get(s2.ref)), p.ref)
  const xa = m.addExperiment(q1.ref, 'Sweep cutoffs')
  const xb = m.addExperiment(s2.ref, 'Long-context sweep')
  m.toggleAlso(m.get(xa.ref), q2.ref)
  assert.deepEqual(m.alsoFor(m.get(xa.ref)), [q2.ref])
  assert.deepEqual(m.alsoExperiments(q2.ref).map((x) => x.id), [xa.id])
  m.update(m.get(xb.ref), { status: 'waiting', waitingOn: 'slurm 812345', jobs: 'slurm 812345', repo: 'github.com/me/cut', due: '2026-12-06' })
  assert.deepEqual(m.openExperiments().map((o) => o.x.id).sort(), [xa.id, xb.id].sort(), 'experiments under sub-questions count')

  // the brief numbers them as the page does
  const out = brief(state, { pkg: 'tj/lab', cfg, ms })
  assert.match(out, /- RP-01 EX1b\.1 Long-context sweep: waiting, due 2026-12-06 \(in 3d\)\n {4}under RP-01 Cutoffs › RQ1 Does the cutoff matter\? › RQ1b For long contexts\?\n {4}waiting on: slurm 812345/)
  assert.match(out, /under RP-01 Cutoffs › RQ1 Does the cutoff matter\? \(also for RQ2\)/)
  assert.match(out, /RQ2 #\w+ Is it the same across languages\?.*\n {4}↳ also EX1\.1 Sweep cutoffs/)
  assert.equal(resolve(state, cfg, 'RQ1b'), s2.ref)
  assert.equal(resolve(state, cfg, 'EX1b.1'), xb.ref)
  assert.match(brief(state, { pkg: 'tj/lab', cfg, ms, item: 'RQ2' }), /Under it:\n- EX1\.1 #\w+ Sweep cutoffs.*\[from RQ1, also for this\]/)
  assert.match(brief(state, { pkg: 'tj/lab', cfg, ms, item: 'EX1b.1' }), /repo: github\.com\/me\/cut[\s\S]*jobs: slurm 812345/)

  // the parent's status is set by hand; answered with a sub-question open is flagged, on the page and in the brief
  m.update(m.get(q1.ref), { status: 'answered' })
  assert.equal(questionGlance(m, m.get(q1.ref)).openSubs, true)
  assert.match(brief(state, { pkg: 'tj/lab', cfg, ms }), /RP-01 RQ1 #\w+ Does the cutoff matter\?: marked answered, but a sub-question is still open/)
  m.update(m.get(s1.ref), { status: 'answered' }); m.update(m.get(s2.ref), { status: 'dropped' })
  assert.equal(questionGlance(m, m.get(q1.ref)).openSubs, false)
  assert.doesNotMatch(brief(state, { pkg: 'tj/lab', cfg, ms }), /sub-question is still open/)

  // moving an experiment under a question it also served makes that its home, not both
  m.reparent(m.get(xa.ref), q2.ref)
  assert.deepEqual(m.alsoFor(m.get(xa.ref)), [])
  // deleting a question takes its sub-questions and their experiments
  await m.remove(m.get(q1.ref))
  assert.equal(state.entities.some((r) => [s1.id, s2.id, xb.id].includes(r.id)), false)
})

test('lab: results in the brief: own labels kept, provenance, numbering; a backdated log entry sorts into place', () => {
  const { m, state } = setup()
  state.settings = { timezone: 'UTC' }
  const cfg = cleanBrief(BRIEF)
  const q = m.addQuestion(m.addProject('P').ref, 'Q')
  const x = m.addExperiment(q.ref, 'X')
  const t1 = m.addTable(x, { title: 'JS by cutoff', rows: [['c', 'js'], ['1', '0.2']] })
  m.updateTable(t1, {})
  state.entities.find((r) => r.id === t1.id).label = 'Table 35.1'
  const t2 = m.addTable(m.get(x.ref), { title: 'Auto label', rows: [['a']] })
  Object.assign(state.entities.find((r) => r.id === t2.id), { source: '$DATA_DIR/35/js.csv', commit: 'f373955', command: 'python analyse.py --cutoff all' })
  const one = brief(state, { pkg: 'tj/lab', cfg, item: 'EX1.1' })
  assert.match(one, /- Table 1 #\w+ \[Table 35\.1\]: JS by cutoff/)
  assert.match(one, /- Table 2 #\w+: Auto label \(ref/, 'a label made from the caption is not shown')
  assert.match(one, /from \$DATA_DIR\/35\/js\.csv @ f373955 by `python analyse\.py --cutoff all`/)
  assert.equal(resolve(state, cfg, 'EX1.1 Table 2'), t2.ref, "a result's label is a ref")
  let xr = m.addLog(m.get(x.ref), 'today')
  xr = m.addLog(xr, 'last week', '2026-11-25T10:00:00Z')
  assert.deepEqual(m.get(x.ref).log.map((e) => e.text), ['today', 'last week'])
})

test('lab: the agents notes say to fill fields from the person or their own sources', async () => {
  const { AGENTS } = await import('../extensions/lab/agents.js')
  assert.match(AGENTS, /what the person gave you or what their own sources support/)
  assert.match(AGENTS, /status is always set by hand/)
})

test('agents: tables as CSV, TSV or Markdown; paths for the shell', async () => {
  const { parseTable, tableFrom } = await import('../server/tables.mjs')
  const { shellPath } = await import('../server/mcp.mjs')
  assert.deepEqual(parseTable('a,b\n1,"x, ""y"""\n'), [['a', 'b'], ['1', 'x, "y"']])
  assert.deepEqual(parseTable('a\tb\n1\t2'), [['a', 'b'], ['1', '2']])
  assert.deepEqual(parseTable('| cutoff | JS |\n|---:|:--|\n| 128 | 0.21 |\n| a\\|b | 2 |'), [['cutoff', 'JS'], ['128', '0.21'], ['a|b', '2']])
  assert.deepEqual(tableFrom('a,b\n1').rows, [['a', 'b'], ['1', '']], 'rectangular')
  assert.equal(tableFrom(Array.from({ length: 250 }, () => 'x').join('\n')).cut, 50)
  assert.equal(shellPath('$DATA_DIR/a b/"c".png'), '"$DATA_DIR/a b/\\"c\\".png"')
  assert.equal(shellPath('~/f.png'), '"$HOME/f.png"')
  assert.equal(shellPath('x`rm -rf`'), '"x\\`rm -rf\\`"', 'no command substitution')
  assert.equal(shellPath('a$(id)/${HOME}'), '"a\\$(id)/${HOME}"')
})

test('lab: answered after experiments with outcomes is for the person to confirm; a log date can be fixed', () => {
  const { m, state } = setup()
  const q = m.addQuestion(m.addProject('P').ref, 'Q')
  const x = m.addExperiment(q.ref, 'X')
  m.update(m.get(q.ref), { status: 'answered' })
  assert.equal(questionGlance(m, m.get(q.ref)).needsEvidence, true, 'nothing to go on: a fault')
  m.update(m.get(x.ref), { outcome: 'supports' })
  const gl = questionGlance(m, m.get(q.ref))
  assert.equal(gl.needsEvidence, false)
  assert.equal(gl.toConfirm, true, 'an outcome under it: which result answers it is theirs to say')
  let xr = m.addLog(m.get(x.ref), 'yesterday really')
  xr = m.addLog(xr, 'older', '2026-11-20T10:00:00Z')
  const id = xr.log.find((e) => e.text === 'yesterday really').id
  xr = m.editLog(xr, id, { date: '2026-11-10' })
  assert.deepEqual(xr.log.map((e) => e.text), ['older', 'yesterday really'], 'resorted')
  assert.equal(new Date(xr.log[1].at).getDate(), 10)
  assert.equal(m.editLog(xr, id, { date: '2999-01-01' }).log.find((e) => e.id === id).at, xr.log[1].at, 'not in the future')
  void state
})

test('lab: archiving sets a question or experiment aside: off Today and Deadlines, numbers kept, restorable', () => {
  const { m, state } = setup()
  const p = m.addProject('P')
  const q1 = m.addQuestion(p.ref, 'Q1')
  const q2 = m.addQuestion(p.ref, 'Q2')
  const sq = m.addQuestion(q2.ref, 'Q2a')
  const x1 = m.update(m.addExperiment(q1.ref, 'A'), { due: '2026-12-20', status: 'running' })
  const x2 = m.update(m.addExperiment(sq.ref, 'B'), { due: '2026-12-21', status: 'running' })
  assert.equal(state.deadlines.length, 2)
  m.update(q2, { archived: true })
  assert.deepEqual(state.deadlines.map((d) => d.title), ['Experiment: A'], 'the archived question takes its sub-question\'s experiment off Deadlines')
  assert.equal(m.shelved(m.get(x2.ref)), true)
  assert.deepEqual(m.openExperiments().map((o) => o.x.title), ['A'])
  assert.deepEqual(m.archived(p.ref).map((r) => r.title), ['Q2'], 'only the outermost archived item is listed')
  assert.deepEqual(m.live(m.questions(p.ref)).map((r) => r.title), ['Q1'])
  assert.equal(m.questions(p.ref).length, 2, 'still there, so RQ numbers do not move')
  m.setArchived(m.get(x1.ref), true)
  assert.equal(state.deadlines.length, 0)
  assert.deepEqual(m.archived(p.ref).map((r) => r.title), ['A', 'Q2'], 'in map order')
  m.setArchived(m.get(q2.ref), false)
  m.reconcile()
  assert.deepEqual(state.deadlines.map((d) => d.title).sort(), ['Experiment: B'])
})
