// Links between extensions: declared reads, pins (stale links), broken links, refs into another extension, and how
// both briefs show them (src/sdk/xlinks.js, src/sdk/data.js, server/mcp-extdata.mjs, server/mcp-brief.mjs).
import test from 'node:test'
import assert from 'node:assert/strict'
import { buildTaxonomy } from '../src/sdk/vocabulary.js'
import { createDataDoor } from '../src/sdk/data.js'
import { vocabOf, readsOfSays } from '../src/sdk/manifest.js'
import { pinOf, changedSince, hashOf } from '../src/sdk/xlinks.js'
import { makeModel, TYPES } from '../extensions/lab/model.js'
import { BRIEF } from '../extensions/lab/agents.js'
import { cleanBrief, brief, resolveForeign, crossLinks } from '../server/mcp-brief.mjs'
import { changeData } from '../server/mcp-extdata.mjs'
import { autoUpdateHold } from '../server/registry.mjs'

const PAPER = [{ type: 'paper.Claim', label: 'Claim', traits: ['titled', 'partOf'] }, { type: 'paper.Paper', label: 'Paper', traits: ['titled'] }]
const PAPER_BRIEF = cleanBrief({
  title: 'Paper', levels: [{ type: 'paper.Paper', prefix: 'P' }, { type: 'paper.Claim', prefix: 'C', status: 'status', closed: ['cut'], fields: { role: 'role' } }],
})

function setup({ reads = { 'tj/paper': ['lab'] } } = {}) {
  const state = { todos: [], deadlines: [], plans: [], timeBlocks: [], entities: [], relations: [], settings: { timezone: 'UTC' } }
  const tax = buildTaxonomy([vocabOf('tj/lab', { types: TYPES }), vocabOf('tj/paper', { types: PAPER })])
  const door = createDataDoor({ getState: () => state, taxonomy: tax, readsOf: (by) => reads[by] ?? [] })
  const m = makeModel({ data: door.as('tj/lab'), files: { upload: async () => ({}), remove: async () => {} }, on: () => () => {} })
  return { state, door, m, lab: door.as('tj/lab'), paper: door.as('tj/paper') }
}

test('xlinks: a fingerprint per field; what changed since', () => {
  const pin = pinOf({ id: 'a', updatedAt: 't1', outcome: 'supports', hypothesis: 'h', log: [1], order: 2 })
  assert.deepEqual(Object.keys(pin.f).sort(), ['hypothesis', 'outcome'], 'bookkeeping (log, order, id…) is not content')
  assert.deepEqual(changedSince(pin, { outcome: 'refutes', hypothesis: 'h', log: [1, 2] }), ['outcome'])
  assert.deepEqual(changedSince(pin, { outcome: 'supports', hypothesis: 'h2' }, ['outcome']), [], 'watch narrows it')
  assert.deepEqual(changedSince(pin, { outcome: 'supports', hypothesis: 'h', caveat: 'new' }), ['caveat'], 'a field added counts')
  assert.equal(hashOf({ a: 1 }), hashOf({ a: 1 }))
  assert.deepEqual(readsOfSays({ reads: ['tj-coding/lab', 'x/reading-list'] }), ['lab', 'reading-list'])
})

test('data door: another extension is seen only when declared; links pin it; deleting it leaves a broken link', () => {
  const { state, m, paper, door } = setup()
  const q = m.addQuestion(m.addProject('P').ref, 'Q')
  const x = m.addExperiment(q.ref, 'X')
  const claim = paper.create('paper.Claim', { title: 'Dynamics help', status: 'draft' })
  // declared: it sees the lab's records and links to them, pinned
  assert.equal(paper.list('lab.Experiment').length, 1)
  assert.equal(paper.get(x.ref).title, 'X')
  paper.relate(x.ref, 'supports', claim.ref)
  const l = state.relations.find((r) => r.s === x.ref && r.o === claim.ref)
  assert.ok(l.pin?.f?.title, 'the link keeps a pin of the lab record')
  assert.throws(() => paper.update(x.ref, { title: 'mine now' }), /can't change/, 'never changes it')
  // not declared: the lab can't see the paper
  assert.throws(() => door.as('tj/lab').list('paper.Claim'), /can't see paper\.Claim records: add paper's package to says\.reads/)
  assert.throws(() => door.as('tj/lab').get(claim.ref), /can't see/)
  assert.throws(() => setup({ reads: {} }).paper.list('lab.Experiment'), /can't see/)
  // the lab record changes: the pin says what; linking again re-pins it
  m.update(m.get(x.ref), { outcome: 'refutes' })
  assert.deepEqual(changedSince(l.pin, m.get(x.ref), ['outcome', 'results']), ['outcome'])
  paper.relate(x.ref, 'supports', claim.ref)
  assert.deepEqual(changedSince(state.relations.find((r) => r.s === x.ref && r.o === claim.ref).pin, m.get(x.ref)), [], 're-pinned')
  // a todo's link goes with the experiment as before; the paper's link stays, marked broken
  const t = door.as('tj/lab').create('core.Todo', { title: 'Run it' })
  door.as('tj/lab').relate(t.ref, 'serves', x.ref)
  door.as('tj/lab').delete(x.ref)
  const kept = state.relations.filter((r) => r.o === x.ref || r.s === x.ref)
  assert.equal(kept.length, 1, "the todo's link went; the paper's stayed")
  assert.deepEqual({ ...kept[0].broken, at: 0 }, { at: 0, end: 's', type: 'lab.Experiment', title: 'X' })
  // the claim goes too: the broken link goes with it
  paper.delete(claim.ref)
  assert.equal(state.relations.some((r) => r.s === x.ref), false)
})

test('MCP changes: a link into a declared extension, pinned; deleting a cited record needs force', () => {
  const { state, m, paper } = setup()
  const lab = cleanBrief(BRIEF)
  const others = [{ pkg: 'tj/lab', title: 'Research lab', cfg: lab }, { pkg: 'tj/paper', title: 'Paper', cfg: PAPER_BRIEF }]
  const q = m.addQuestion(m.addProject('P').ref, 'Q')
  const x = m.addExperiment(q.ref, 'Sweep')
  m.update(m.get(x.ref), { outcome: 'supports' })
  const ev = m.addTable(m.get(x.ref), { title: 'JS by cutoff', rows: [['a'], ['1']] })
  const p = paper.create('paper.Paper', { title: 'ACL' })
  const short = (r) => `#${r.split('/')[1].slice(0, 4)}`
  // refs into the lab: by prefix and label or #id
  assert.equal(resolveForeign(state, others, 'lab:EX1.1').ref, x.ref)
  assert.equal(resolveForeign(state, others, 'tj/lab:EX1.1 Table 1').ref, ev.ref)
  assert.equal(resolveForeign(state, others, `lab:${short(ev.ref)}`).ref, ev.ref)
  assert.equal(resolveForeign(state, others, 'EX1.1'), null, 'not a foreign ref')
  assert.throws(() => resolveForeign(state, others, 'lab:EX9'), /There's no EX9 in tj\/lab/)
  // one call: a claim, its place, and links to lab records (atomic)
  const res = (r) => resolveForeign(state, others, r)?.ref ?? r
  const out = changeData(state, { pkg: 'tj/paper', reads: new Set(['lab']), resolve: res, changes: [
    { op: 'create', type: 'Claim', as: 'c', fields: { title: 'Dynamics help', status: 'draft', role: 'main' } },
    { op: 'link', from: '$c', link: 'partOf', to: p.ref },
    { op: 'link', from: 'lab:EX1.1 Table 1', link: 'supports', to: '$c' },
    { op: 'link', from: '$c', link: 'about', to: 'lab:RQ1' },
  ] })
  assert.match(out, /Linked lab\.Evidence\/\w+ supports paper\.Claim\//)
  const c = state.entities.find((e) => e.type === 'paper.Claim')
  assert.ok(state.relations.find((l) => l.s === ev.ref && l.o === `paper.Claim/${c.id}`).pin)
  assert.throws(() => changeData(state, { pkg: 'tj/paper', reads: new Set(), resolve: res, changes: [{ op: 'link', from: `paper.Claim/${c.id}`, link: 'about', to: 'lab:EX1.1' }] }), /must declare it in its manifest's says\.reads/)
  assert.throws(() => changeData(state, { pkg: 'tj/paper', reads: new Set(['lab']), resolve: res, changes: [{ op: 'update', ref: 'lab:EX1.1', fields: { title: 'x' } }] }), /isn't one of tj\/paper's records/, 'never changes them')

  // both briefs show the link, the far record live
  const pb = brief(state, { pkg: 'tj/paper', cfg: PAPER_BRIEF, others })
  assert.match(pb, /C1 #\w+ Dynamics help[^\n]*\n {4}⇄ supports ← lab EX1\.1 Table 1 #\w+ "JS by cutoff"/)
  assert.match(pb, /⇄ about → lab RQ1 #\w+ "Q" \(open\)/)
  const lb = brief(state, { pkg: 'tj/lab', cfg: lab, others, item: 'EX1.1' })
  assert.match(lb, /Links with other extensions:\n- Table 1: supports → paper C1 #\w+ "Dynamics help" \(draft\) \(linked by Paper\)/)

  // the table changes after it was linked: the paper's brief says so; linking again marks it checked
  m.updateTable(m.get(ev.ref), { rows: [['a'], ['2']] })
  assert.match(brief(state, { pkg: 'tj/paper', cfg: PAPER_BRIEF, others }), /Needs attention:\n- P-01 C1 #\w+ Dynamics help: a stale link: supports ← lab EX1\.1 Table 1 .*\[stale: rows changed since it was linked\]/)
  changeData(state, { pkg: 'tj/paper', reads: new Set(['lab']), resolve: res, changes: [{ op: 'link', from: 'lab:EX1.1 Table 1', link: 'supports', to: `paper.Claim/${c.id}` }] })
  assert.doesNotMatch(brief(state, { pkg: 'tj/paper', cfg: PAPER_BRIEF, others }), /stale/)

  // deleting the cited table from the lab: refused, then with force the paper's link stays, broken
  const del = (force) => changeData(state, { pkg: 'tj/lab', resolve: (r) => r, describe: crossLinks(state, { pkg: 'tj/lab', others }).describe, changes: [{ op: 'delete', ref: ev.ref, ...(force ? { force: true } : {}) }] })
  assert.throws(() => del(false), /is linked from another extension: paper C1 #\w+ "Dynamics help" \(draft\) \(supports\)\. Nothing was deleted/)
  assert.match(del(true), /1 link from other extensions kept, marked broken/)
  assert.match(brief(state, { pkg: 'tj/paper', cfg: PAPER_BRIEF, others }), /a link to a deleted record: supports ← lab Evidence "JS by cutoff" \[deleted \d{4}-\d\d-\d\d, was #\w{4}\] \(remove it/)
})

test('registry: a version that reads another extension waits for the person', () => {
  assert.match(autoUpdateHold({ manifest: { says: {} } }, { manifest: { says: { reads: ['tj/lab'] } } }), /it now reads tj\/lab/)
  assert.equal(autoUpdateHold({ manifest: { says: { reads: ['tj/lab'] } } }, { manifest: { says: { reads: ['tj/lab'] } } }), '')
})
