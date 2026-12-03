// The paper's notes for AI agents (manifest `agents`) and its brief (manifest `brief`): the MCP's extension_brief
// reads the planner with it and runs the checks below, so "check" is the brief's "Needs attention".

export const AGENTS = `Paper records: the argument of a paper, linked to the Research lab's evidence (it reads tj-coding/lab).
The paper holds the argument; the lab holds the evidence, the strategy plan the dates. Link, never copy.
Start with extension_brief: labels P-01 (paper), S4 (section), C4.1 (claim), O4.1.1 (objection), S4 Figure 1
(exhibit), each with a #id that never changes. Lab records are refs with the lab's prefix: 'lab:EX1a.1',
'lab:EX1.2 Figure 1', 'lab:#e02e' (the lab's extension_brief shows them).
- paper.Paper {title, status: outline|drafting|review|submitted|rebuttal|accepted|rejected|camera, venue?, aim?,
    gap? (what prior work misses), motivation?, pages? (page limit), maxMain? (main-text exhibit budget, a number),
    goal? (the strategy plan goal or milestone no that gives the writing date, e.g. 'P-W-ACL': the brief reads its
    date from the plan), due? YYYY-MM-DD (the writing date when there's no goal), rules? (project rules, e.g. 'every results table reports
    persistence and the 3-year mean'), order}
    links: Paper serves core.Plan/SP-01; Paper about lab:RP-01 (the lab project it draws on)
- paper.Section {title, kind: intro|related|method|setup|results|analysis|limitations|appendix, order}; partOf Paper
- paper.Claim {title (a short name), statement (one sentence, as it would read in the paper), role:
    contribution|main|supporting|motivation|limitation|future, strength: shows|suggests|consistent (is consistent
    with), status: draft|backed|weak|contested|cut, ci? (the CI behind a "shows", e.g. '[0.8, 2.1] pp'), order}
    partOf Section. Evidence: {op:'link', from:'lab:EX1a.1 Figure 2', link:'supports', to:'C4.1'} (or contradicts);
    a lab experiment the claim still needs: {from:'lab:EX1b.3', link:'blocks', to:'C4.1'}; the question it answers:
    {from:'C4.1', link:'about', to:'lab:RQ1'}; a main claim behind a contribution: {from:'C4.1', link:'serves',
    to:'C1.1'}. Only a result whose outcome is supports (an experiment's, or a result's experiment's) backs "shows",
    and a "shows" needs a CI that excludes 0: otherwise write "suggests". Set status by hand: backed (evidence
    holds), weak (thin), contested (results disagree), cut. A contribution needs no evidence of its own: it stands
    on the main claims behind it.
- paper.Objection {title (what a reviewer will say), answer?, status: open|answered|conceded, order}; partOf Claim
- paper.Exhibit {title (its caption in the paper; start from the lab result's), kind: figure|table, placement: main|appendix, label?
    (only to override the numbering: Fig. 2, Tab. 1 are counted in section order, the appendix A1, A2), order}
    partOf Section; Exhibit about lab:<the result>. The page's exhibit board does this by drag and drop.
Say why a link holds with note: {op:'link', from:'lab:EX1c.1', link:'contradicts', to:'C4.2', note:'no gain over its own
b0 in JS'} (linking again with a note replaces it). A link to a deleted lab record: unlink it by the record's old
#id (the brief shows "was #e837"), or {op:'clear_broken', ref:'C4.1'}. A new lab record and its link in one call:
ops with in:'lab' act in the lab, e.g. [{op:'create', in:'lab', type:'Experiment', as:'x', fields:{…}},
{op:'link', in:'lab', from:'$x', link:'partOf', to:'RQ1b'}, {op:'link', from:'$x', link:'blocks', to:'C4.2'}].
A claim with its place and evidence in one call (atomic):
  [{op:'create', type:'Claim', as:'c', fields:{title:'Dynamics beat no-dynamics', statement:'…', role:'main',
    strength:'suggests', status:'draft', order:2}}, {op:'link', from:'$c', link:'partOf', to:'S4'},
   {op:'link', from:'lab:EX1a.1 Figure 2', link:'supports', to:'$c'}, {op:'link', from:'$c', link:'about', to:'lab:RQ1'}]
The brief's "Needs attention" is the check: claims with no evidence, backed only by inconclusive or refuting
results, contradicted and not addressed, "shows" too strong or with no CI, a contribution with no main claim behind
it, lab records that changed since they were linked (look, then link again to mark it checked) or were deleted, a
needed experiment not done or not due before the writing date, exhibits over the budget, no Limitations section.
A LaTeX or Markdown skeleton (claims as topic sentences, exhibits as \\includegraphics of the lab files) is on the
page (Export). Only the fields listed here are kept. Never invent results, numbers or CIs: take them from the lab.`

const OPEN = ['draft', 'backed', 'weak', 'contested']
const RUNS = ['idea', 'planned', 'running', 'waiting', 'analysing'] // a lab experiment not finished (a result: its experiment's)
const STATES = ['main', 'supporting'] // a contribution stands on the main claims behind it
export const BRIEF = {
  title: 'Paper',
  open: 'paper.Claim',
  levels: [
    {
      type: 'paper.Paper', prefix: 'P', title: 'papers', status: 'status', closed: ['accepted', 'rejected'], due: 'due', goal: 'goal', dueName: 'writing due', show: ['aim', 'gap', 'motivation', 'rules'],
      head: [
        { title: 'Contributions', type: 'paper.Claim', where: { role: 'contribution', status: ['draft', 'backed', 'weak', 'contested'] } },
        { title: 'Exhibits', type: 'paper.Exhibit', by: 'placement', values: ['main', 'appendix'], max: 'maxMain' },
      ],
      fields: { venue: 'venue', aim: 'aim', gap: 'gap', motivation: 'motivation', goal: 'plan goal', pages: 'page limit', maxMain: 'main exhibit budget', rules: 'project rules' },
    },
    { type: 'paper.Section', prefix: 'S', title: 'sections', fields: { kind: 'kind' } },
    { type: 'paper.Claim', prefix: 'C', title: 'claims', status: 'status', closed: ['cut'], fields: { statement: 'statement', role: 'role', strength: 'strength', ci: 'CI' }, watch: ['statement', 'status', 'strength'] },
    { type: 'paper.Objection', prefix: 'O', title: 'objections', status: 'status', closed: ['answered', 'conceded'], fields: { answer: 'answer' } },
  ],
  results: { type: 'paper.Exhibit', caption: 'title', kind: 'kind', number: ['figure', 'table'], label: 'label', extra: ['placement'] },
  strict: true,
  flags: [
    { type: 'paper.Claim', when: { status: OPEN, role: STATES }, without: { link: 'supports', from: 'lab' }, say: 'no evidence' },
    { type: 'paper.Claim', when: { status: OPEN, role: STATES }, with: { link: 'supports', from: 'lab' }, without: { link: 'supports', from: 'lab', where: { outcome: 'supports' } }, say: 'backed only by results that are inconclusive or refute it' },
    { type: 'paper.Claim', when: { status: OPEN }, with: { link: 'contradicts', from: 'lab', where: { status: 'done' } }, noKid: { type: 'paper.Objection', where: { status: ['answered', 'conceded'] } }, say: 'contradicted, and not addressed (answer it in an objection, or say it as a limitation)' },
    { type: 'paper.Claim', when: { status: OPEN }, with: { link: 'contradicts', from: 'lab', where: { status: RUNS } }, say: 'contradicted (pending): a run that isn\'t finished may disagree' },
    { type: 'paper.Claim', when: { status: OPEN, role: STATES, strength: 'shows' }, without: { link: 'supports', from: 'lab', where: { outcome: 'supports' } }, say: 'wording too strong: "shows" with no backing result whose outcome is supports (write "suggests")' },
    { type: 'paper.Claim', when: { status: OPEN, role: STATES, strength: 'shows', ci: '' }, say: 'wording too strong: "shows" with no CI given (give one that excludes 0, or write "suggests")' },
    { type: 'paper.Claim', when: { status: OPEN, role: 'contribution' }, without: { link: 'serves', from: 'paper.Claim', where: { role: 'main' } }, say: 'a contribution with no main claim behind it' },
    { type: 'paper.Claim', when: { status: OPEN }, with: { link: 'blocks', from: 'lab.Experiment', where: { status: RUNS } }, say: 'needs an experiment that isn\'t done' },
    { type: 'paper.Claim', when: { status: OPEN }, with: { link: 'blocks', from: 'lab.Experiment', where: { status: RUNS }, late: 'due' }, say: 'needs an experiment not due before the writing date' },
    { type: 'paper.Objection', when: { status: 'open' }, say: 'a reviewer objection with no answer yet' },
    { type: 'paper.Paper', noKid: { type: 'paper.Section', where: { kind: 'limitations' } }, say: 'no Limitations section (ACL/ARR requires one)' },
    { type: 'paper.Paper', count: { type: 'paper.Exhibit', where: { placement: ['main', ''] }, max: 'maxMain' }, say: 'more main-text exhibits than the budget' },
    { type: 'paper.Exhibit', without: { link: 'about', from: 'lab', dir: 'out' }, say: 'an exhibit with no lab result behind it' },
  ],
}
