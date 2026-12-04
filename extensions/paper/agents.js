// The paper's notes for AI agents (manifest `agents`) and its brief (manifest `brief`): the MCP's extension_brief
// reads the planner with it and runs the checks below, so "check" is the brief's "Needs attention".

export const AGENTS = `Paper records: the argument of a paper, linked to the Research lab's evidence (it reads tj-coding/lab).
The paper holds the argument; the lab holds the evidence, the strategy plan the dates. Link, never copy.
Start with extension_brief: labels P-01 (paper), G1 (gap), Q1 (question), S4 (section), C4.1 (claim), O4.1.1
(objection), S4 Figure 1 (exhibit), each with a #id that never changes. Lab records are refs with the lab's prefix: 'lab:EX1a.1',
'lab:EX1.2 Figure 1', 'lab:#e02e' (the lab's extension_brief shows them).
- paper.Paper {title, status: outline|drafting|review|submitted|rebuttal|accepted|rejected|camera, venue?, territoryLabel? (≤ 7
    words), territoryPoints (CARS move 1, the field, one per line: why it matters, real-world stakes → what is known).
    No problem field: what is missing is a Gap, the broadest first. motivation? (the field as a sentence), aim?, pages? (page limit), maxMain? (main-text exhibit budget, a number),
    goal? (the strategy plan goal or milestone no that gives the writing date, e.g. 'P-W-ACL': the brief reads its
    date from the plan), due? YYYY-MM-DD (the writing date when there's no goal), rules? (project rules, e.g. 'every results table reports
    persistence and the 3-year mean'), order}
    links: Paper serves core.Plan/SP-01; Paper about lab:RP-01 (the lab project it draws on)
The story, top-down (write it first; it is the spine, sections are where each piece is told):
A gap or question has three forms, always fill all three: label (≤ 7 words), points (the logic as short bullets, one
per line; the overview shows the label over them) and title (the full sentence, as it reads in the paper).
- paper.Gap {label, points (2-4: what prior work does → what it leaves out → why it matters), title, kind: method|evaluation|confounded|setting|sampling|scale|evolution, cites
    (the prior work that leaves it: citation keys, 'hamilton2016; rosin2022'), order}; partOf Paper
- paper.Question {label, points (1-3: what is asked, under which conditions), title, role:
    primary|secondary, verdict (one or two words: Yes|Partly|Mixed|No), answer (the paper's answer, one sentence),
    status: open|partial|answered|dropped, order}; partOf Paper; {from:'Q1', link:'closes', to:'G1'}; the lab
    questions it draws on {from:'Q1', link:'about', to:'lab:RQ1a'}. A contribution answers it: {from:'C1.1',
    link:'answers', to:'Q1'}; main claims serve the contribution (or answer a question themselves). Order the questions as their answers come in Results.
- paper.Section {title, kind: intro|related|method|setup|results|analysis|discussion|limitations|conclusion|appendix,
    order}; partOf Paper. Give every section a kind: the page groups them by IMRaD from it. The story
    follows Swales' CARS moves: 1 territory (the field), 2 niche (gaps), 3 occupying it (questions, answers).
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
#id (the brief shows "was #e837"), or {op:'clear_broken', ref:'C4.1'}. Ops with in:'lab' act in the lab in the same call
(create a lab experiment as:'x' and link '$x' blocks C4.2 at once).
A claim with its place and evidence in one call (atomic):
  [{op:'create', type:'Claim', as:'c', fields:{title:'Dynamics beat no-dynamics', statement:'…', role:'main',
    strength:'suggests', status:'draft', order:2}}, {op:'link', from:'$c', link:'partOf', to:'S4'},
   {op:'link', from:'lab:EX1a.1 Figure 2', link:'supports', to:'$c'}, {op:'link', from:'$c', link:'about', to:'lab:RQ1'}]
The brief's "Needs attention" is the check: the story (a gap no question closes or with no citation, a question
nothing answers or not backed, a primary question with contested claims, a main claim that answers no question,
questions answered out of order), claims with no evidence, backed only by inconclusive or refuting
results, contradicted and not addressed, "shows" too strong or with no CI, a contribution with no main claim behind
it, lab records that changed since they were linked (look, then link again to mark it checked) or were deleted, a
needed experiment not done or not due before the writing date, exhibits over the budget, no Limitations section.
Only the fields listed here are kept. Never invent results, numbers or CIs: take them from the lab.`

const OPEN = ['draft', 'backed', 'weak', 'contested']
const RUNS = ['idea', 'planned', 'running', 'waiting', 'analysing'] // a lab experiment not finished (a result: its experiment's)
const STATES = ['main', 'supporting'] // a contribution stands on the main claims behind it
const QL = ['open', 'partial', 'answered'] // a question not dropped
// a claim under a question still open is planned: no evidence yet is the plan, not a fault
const PLANNED = { link: 'paper.answers', dir: 'out', from: 'paper.Question', via: 'serves', where: { status: 'open' } }
const ANSWERS = { link: 'paper.answers', from: 'paper.Claim', via: 'serves' } // the claims behind a question
export const BRIEF = {
  title: 'Paper',
  open: 'paper.Claim',
  levels: [
    {
      type: 'paper.Paper', prefix: 'P', title: 'papers', status: 'status', closed: ['accepted', 'rejected'], due: 'due', goal: 'goal', dueName: 'writing due', show: ['territoryPoints', 'aim', 'motivation', 'rules'],
      head: [
        { title: 'The field', field: 'territoryPoints' },
        { title: 'Gaps', type: 'paper.Gap', list: true, links: [{ name: 'closed by', link: 'paper.closes', from: 'paper.Question' }] },
        { title: 'Questions', type: 'paper.Question', list: true, links: [{ name: 'claims', ...ANSWERS }, { name: 'lab', link: 'about', dir: 'out', from: 'lab' }] },
        { title: 'Lab questions not in this paper', type: 'lab.Question', within: 'about', unused: { link: 'about', from: 'paper.Question' } },
        { title: 'Contributions', type: 'paper.Claim', where: { role: 'contribution', status: ['draft', 'backed', 'weak', 'contested'] } },
        { title: 'Exhibits', type: 'paper.Exhibit', by: 'placement', values: ['main', 'appendix'], max: 'maxMain' },
      ],
      fields: { venue: 'venue', territoryLabel: 'field label', territoryPoints: 'field points', problem: 'problem (older)', aim: 'aim', gap: 'gap', motivation: 'motivation', goal: 'plan goal', pages: 'page limit', maxMain: 'main exhibit budget', rules: 'project rules' },
    },
    { type: 'paper.Section', prefix: 'S', title: 'sections', fields: { kind: 'kind' } },
    { type: 'paper.Claim', prefix: 'C', title: 'claims', status: 'status', closed: ['cut'], fields: { statement: 'statement', role: 'role', strength: 'strength', ci: 'CI' }, watch: ['statement', 'status', 'strength'] },
    { type: 'paper.Objection', prefix: 'O', title: 'objections', status: 'status', closed: ['answered', 'conceded'], fields: { answer: 'answer' } },
  ],
  sides: [
    { type: 'paper.Gap', prefix: 'G', title: 'gaps', fields: { label: 'label', points: 'points', kind: 'kind', cites: 'cites' } },
    { type: 'paper.Question', prefix: 'Q', title: 'questions', status: 'status', closed: ['dropped'], tag: 'role', fields: { label: 'label', points: 'points', role: 'role', verdict: 'verdict', answer: 'answer' }, show: ['answer'], watch: ['title', 'answer', 'status'] },
  ],
  results: { type: 'paper.Exhibit', caption: 'title', kind: 'kind', number: ['figure', 'table'], label: 'label', extra: ['placement'] },
  strict: true,
  flags: [
    { type: 'paper.Claim', when: { status: OPEN, role: STATES }, without: [{ link: 'supports', from: 'lab' }, PLANNED], say: 'no evidence' },
    { type: 'paper.Claim', when: { status: OPEN, role: STATES }, with: { link: 'supports', from: 'lab' }, without: { link: 'supports', from: 'lab', where: { outcome: 'supports' } }, say: 'backed only by results that are inconclusive or refute it' },
    { type: 'paper.Claim', when: { status: OPEN }, with: { link: 'contradicts', from: 'lab', where: { status: 'done' } }, noKid: { type: 'paper.Objection', where: { status: ['answered', 'conceded'] } }, say: 'contradicted, and not addressed (answer it in an objection, or say it as a limitation)' },
    { type: 'paper.Claim', when: { status: OPEN }, with: { link: 'contradicts', from: 'lab', where: { status: RUNS } }, say: 'contradicted (pending): a run that isn\'t finished may disagree' },
    { type: 'paper.Claim', when: { status: OPEN, role: STATES, strength: 'shows' }, without: [{ link: 'supports', from: 'lab', where: { outcome: 'supports' } }, PLANNED], say: 'wording too strong: "shows" with no backing result whose outcome is supports (write "suggests")' },
    { type: 'paper.Claim', when: { status: OPEN, role: STATES, strength: 'shows', ci: '' }, without: PLANNED, say: 'wording too strong: "shows" with no CI given (give one that excludes 0, or write "suggests")' },
    { type: 'paper.Claim', when: { status: OPEN, role: 'contribution' }, without: { link: 'serves', from: 'paper.Claim', where: { role: 'main' } }, say: 'a contribution with no main claim behind it' },
    { type: 'paper.Claim', when: { status: OPEN }, with: { link: 'blocks', from: 'lab.Experiment', where: { status: RUNS } }, say: 'needs an experiment that isn\'t done' },
    { type: 'paper.Claim', when: { status: OPEN }, with: { link: 'blocks', from: 'lab.Experiment', where: { status: RUNS }, late: 'due' }, say: 'needs an experiment not due before the writing date' },
    { type: 'paper.Claim', when: { status: OPEN, role: 'main' }, without: { link: 'paper.answers', dir: 'out', from: 'paper.Question', via: 'serves' }, rootHas: { type: 'paper.Question' }, say: 'a main claim that answers no question: cut it, or it shows a missing question' },
    { type: 'paper.Claim', when: { status: OPEN, role: 'contribution' }, without: { link: 'paper.answers', dir: 'out', from: 'paper.Question' }, rootHas: { type: 'paper.Question' }, say: 'a contribution that answers no question (link it: C1.1 answers Q1)' },
    { type: 'paper.Gap', without: { link: 'paper.closes', from: 'paper.Question', where: { status: QL } }, say: 'no question closes this gap: a promise the paper doesn\'t keep' },
    { type: 'paper.Gap', when: { cites: '' }, without: { link: 'paper.cites', dir: 'out', from: '*' }, say: 'no citation: show the prior work that leaves the gap' },
    { type: 'paper.Question', when: { status: ['partial', 'answered'], answer: '' }, say: 'no answer sentence (the paper\'s answer, in one sentence)' },
    { type: 'paper.Question', when: { status: QL }, without: { ...ANSWERS, where: { status: OPEN } }, say: 'no claim answers it (a contribution answers the question; main claims serve it)' },
    { type: 'paper.Question', when: { status: QL }, with: { ...ANSWERS, where: { status: OPEN } }, without: { ...ANSWERS, where: { role: 'main', status: OPEN } }, say: 'its answer has no main claim behind it' },
    { type: 'paper.Question', when: { status: 'answered' }, with: { ...ANSWERS, where: { role: 'main', status: OPEN } }, without: { ...ANSWERS, where: { role: 'main', status: 'backed' } }, say: 'marked answered, but no main claim behind it is backed' },
    { type: 'paper.Question', when: { role: 'primary', status: QL }, with: { ...ANSWERS, where: { status: 'contested' } }, say: 'a primary question with contested claims: the headline is at risk' },
    { type: 'paper.Paper', noKid: { type: 'paper.Question' }, say: 'no research questions yet: write the story first (field, gaps, questions)' },
    { type: 'paper.Paper', inOrder: { type: 'paper.Question', ...ANSWERS, where: { role: 'main' } }, say: 'questions are answered in another order than they are asked: reorder the questions, or the results' },
    { type: 'paper.Objection', when: { status: 'open' }, say: 'a reviewer objection with no answer yet' },
    { type: 'paper.Paper', noKid: { type: 'paper.Section', where: { kind: 'limitations' } }, say: 'no Limitations section (ACL/ARR requires one)' },
    { type: 'paper.Paper', count: { type: 'paper.Exhibit', where: { placement: ['main', ''] }, max: 'maxMain' }, say: 'more main-text exhibits than the budget' },
    { type: 'paper.Exhibit', without: { link: 'about', from: 'lab', dir: 'out' }, say: 'an exhibit with no lab result behind it' },
  ],
}
