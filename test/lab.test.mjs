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
