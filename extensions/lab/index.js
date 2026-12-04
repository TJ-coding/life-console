// Research lab: plan experiments that answer research questions, track them, and keep the figures and tables that
// back each answer. A Public extension (platform/plugins-sdk.md), incubated here; the plan is extension → Core module
// → Life Console Academia. Source of truth: this folder (extensions/lab/), published to the registry as <you>/lab.
//
// Data: lab.Project → lab.Question → lab.Experiment → lab.Evidence through lc.data (model.js); evidence files
// through lc.files; due dates as core Deadlines and next steps as core Todos, so the planner knows them.
import { TYPES, LINKS } from './model.js'
import { AGENTS, BRIEF } from './agents.js'
import { mountPage, mountTodayCard, STYLES } from './ui.js'

export default {
  sdk: 1,
  title: 'Research lab',
  icon: 'science',
  description: 'Plan experiments that answer your research questions, track their status, and keep the figures and result tables that back each answer, ready to drop into a paper.',
  types: TYPES,
  links: LINKS,
  pages: [{ title: 'Research lab', icon: 'science', mount: (el, lc, props) => mountPage(el, lc, props) }],
  slots: { 'today.card': { mount: (el, lc) => mountTodayCard(el, lc) } },
  commands: [{ label: 'Research lab: open', icon: 'science', run: (lc) => lc.ui.navigate('/m/lab') }],
  styles: STYLES,
  agents: AGENTS,
  brief: BRIEF,
  says: { internet: [] },
  seed: (lc) => seed(lc),
}

/** Demo records for the workshop preview: one project, two questions, experiments in different states. */
function seed(lc) {
  const d = lc.data
  const day = (n) => { const t = new Date(Date.now() + n * 86400000); return t.toISOString().slice(0, 10) }
  const p = d.create('lab.Project', { title: 'Hubness in KG probing', stage: 'active', aim: 'Show that hubness explains probe disagreement, and fix it', venue: 'ACL 2027', due: day(60), order: 1 })
  const q1 = d.create('lab.Question', { title: 'Is probe disagreement caused by hub entities?', why: 'Probes disagree most on frequent entities', status: 'testing', answer: '', order: 1 })
  const q2 = d.create('lab.Question', { title: 'Does centered cosine remove the effect?', why: '', status: 'open', answer: '', order: 2 })
  d.relate(q1.ref, 'partOf', p.ref); d.relate(q2.ref, 'partOf', p.ref)
  const base = { done: false, start: '', iv: '', dv: '', controls: '', method: '', success: '', results: '', log: [] }
  const x1 = d.create('lab.Experiment', { ...base, title: 'Hub score per layer on Llama-3', status: 'running', due: day(3), hypothesis: 'Hub score rises in later layers', dv: 'k-occurrence skew', outcome: '', order: 1 })
  const x2 = d.create('lab.Experiment', { ...base, title: 'Correlate hub score with disagreement', status: 'planned', due: day(10), hypothesis: 'Disagreement correlates with hub score (r > 0.5)', outcome: '', order: 2 })
  const x3 = d.create('lab.Experiment', { ...base, title: 'Centered cosine on Pythia', status: 'idea', due: '', hypothesis: '', outcome: '', order: 1 })
  d.relate(x1.ref, 'partOf', q1.ref); d.relate(x2.ref, 'partOf', q1.ref); d.relate(x3.ref, 'partOf', q2.ref)
}
