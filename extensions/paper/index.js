// Paper: turn research results into an argument you can defend, and see at any moment what is backed, what is weak,
// and what still has to be run before the deadline. A Public extension (platform/plugins-sdk.md), incubated here,
// published as <you>/paper. It reads the Research lab (says.reads, shown at install) and links to its records:
// the paper holds the argument, the lab the evidence, the strategy plan the dates. It copies nothing.
import { TYPES, LINKS } from './model.js'
import { AGENTS, BRIEF } from './agents.js'
import { mountPage, mountTodayCard, STYLES } from './ui.js'

export default {
  sdk: 1,
  title: 'Paper',
  icon: 'article',
  description: 'Build a paper from Research lab evidence. Shape its story from gaps and questions; organize sections with the IMRaD Outline or inspect the argument in Graph. Link claims to results, track objections and risks, arrange figures and tables, compare unfinished experiments with the deadline, and export LaTeX or Markdown.',
  types: TYPES,
  tags: [
    { id: 'paper.stage', label: 'Stage' },
    { id: 'paper.stage.outline', label: 'Outline', parent: 'paper.stage' },
    { id: 'paper.stage.drafting', label: 'Drafting', parent: 'paper.stage' },
    { id: 'paper.stage.review', label: 'Review', parent: 'paper.stage' },
    { id: 'paper.stage.submitted', label: 'Submitted', parent: 'paper.stage' },
    { id: 'paper.stage.rebuttal', label: 'Rebuttal', parent: 'paper.stage' },
    { id: 'paper.stage.accepted', label: 'Accepted', parent: 'paper.stage' },
    { id: 'paper.stage.rejected', label: 'Rejected', parent: 'paper.stage' },
    { id: 'paper.stage.camera', label: 'Camera-ready', parent: 'paper.stage' },
    { id: 'paper.role', label: 'Claim role' },
    { id: 'paper.role.contribution', label: 'Contribution', parent: 'paper.role' },
    { id: 'paper.role.main', label: 'Main', parent: 'paper.role' },
    { id: 'paper.role.supporting', label: 'Supporting', parent: 'paper.role' },
    { id: 'paper.role.motivation', label: 'Motivation', parent: 'paper.role' },
    { id: 'paper.role.limitation', label: 'Limitation', parent: 'paper.role' },
    { id: 'paper.role.future', label: 'Future work', parent: 'paper.role' },
    { id: 'paper.section', label: 'Section kind' },
    { id: 'paper.section.intro', label: 'Introduction', parent: 'paper.section' },
    { id: 'paper.section.related', label: 'Related work', parent: 'paper.section' },
    { id: 'paper.section.method', label: 'Method', parent: 'paper.section' },
    { id: 'paper.section.setup', label: 'Setup', parent: 'paper.section' },
    { id: 'paper.section.results', label: 'Results', parent: 'paper.section' },
    { id: 'paper.section.analysis', label: 'Analysis', parent: 'paper.section' },
    { id: 'paper.section.discussion', label: 'Discussion', parent: 'paper.section' },
    { id: 'paper.section.limitations', label: 'Limitations', parent: 'paper.section' },
    { id: 'paper.section.conclusion', label: 'Conclusion', parent: 'paper.section' },
    { id: 'paper.section.appendix', label: 'Appendix', parent: 'paper.section' },
  ],
  links: LINKS,
  pages: [{ title: 'Paper', icon: 'article', mount: (el, lc, props) => mountPage(el, lc, props) }],
  slots: { 'today.card': { mount: (el, lc) => mountTodayCard(el, lc) } },
  commands: [{ label: 'Paper: open', icon: 'article', run: (lc) => lc.ui.navigate('/m/paper') }],
  styles: STYLES,
  agents: AGENTS,
  brief: BRIEF,
  says: { internet: [], reads: ['tj-coding/lab'] },
  seed: (lc) => seed(lc),
}

/** Demo records for the workshop preview: one paper with a contribution, a main claim and an open objection. */
function seed(lc) {
  const d = lc.data
  const day = (n) => { const t = new Date(Date.now() + n * 86400000); return t.toISOString().slice(0, 10) }
  const p = d.create('paper.Paper', { title: 'Hubness explains probe disagreement', status: 'drafting', venue: 'ACL 2027', due: day(21), maxMain: '6', aim: 'Show that hub entities drive probe disagreement, and that centering fixes it', gap: 'Probe comparisons ignore the geometry of the embedding space', motivation: '', order: 1 })
  const sec = (title, kind, order) => { const s = d.create('paper.Section', { title, kind, order }); d.relate(s.ref, 'partOf', p.ref); return s }
  const intro = sec('Introduction', 'intro', 1)
  const results = sec('Results', 'results', 2)
  sec('Limitations', 'limitations', 3)
  const c1 = d.create('paper.Claim', { title: 'Hubness drives disagreement', statement: 'Probe disagreement is concentrated on hub entities.', role: 'contribution', strength: 'suggests', status: 'draft', ci: '', order: 1 })
  d.relate(c1.ref, 'partOf', intro.ref)
  const c2 = d.create('paper.Claim', { title: 'Disagreement rises with hub score', statement: 'Disagreement between probes rises with an entity\'s hub score in every layer we test.', role: 'main', strength: 'shows', status: 'draft', ci: '', order: 1 })
  d.relate(c2.ref, 'partOf', results.ref)
  d.relate(c2.ref, 'serves', c1.ref)
  const o = d.create('paper.Objection', { title: 'Is this just frequency?', answer: '', status: 'open', order: 1 })
  d.relate(o.ref, 'partOf', c2.ref)
}
