// The lab's notes for AI agents (manifest `agents`): shown by the MCP's extension_data, so an agent knows the records.
/** For AI agents editing the lab over MCP (extension_data / change_extension_data / add_result / extension_brief). */
export const AGENTS = `Research lab records. Structure is links, not fields: always link a new record to its parent.
Start with extension_brief: it shows the work with labels (RP-01, RQ1, RQ1a, EX1.2, EX1a.1, EX1.2 Figure 1) that work
as refs everywhere here. Labels follow the order, so they change when items move; each item's #id (e.g. #k3f9) never
does: use it in notes you keep. A label that moved since you were shown it is refused, and a change says which labels
it moved. Creating records returns their labels and #ids.
- lab.Project {title, stage: idea|active|paused|done, aim?, venue?, due? YYYY-MM-DD, order}
    optional link: Project serves core.Plan/SP-01 (a Strategy plan; read_plan shows a plan's goals and dates)
A question or experiment has three forms: label (≤ 7 words, the name on the map), points (its logic as short
bullets, one per line; the page shows the label over them) and title (the full wording). Fill all three.
archived: true sets one aside (asked once, no longer part of the paper): kept, but off the map, Today and Deadlines,
with everything under it. Archive rather than delete; leave archived ones alone unless the person asks.
- lab.Question {label, points, title, status: open|testing|answered|dropped, why?, answer?, archived?, order}
    link: Question partOf Project (RQ1), or partOf another Question for a sub-question (RQ1a, RQ1b; one level only;
    EX1.1 is RQ1's own experiment, EX1a.1 one under RQ1a).
    A question's status is always set by hand, sub-questions or not: the brief flags one marked answered while a
    sub-question is still open, or with no result backing it; if its experiments have outcomes, it lists it to
    confirm with the person instead (which result answers it is their call).
- lab.Experiment {label, points, title, archived?, status: idea|planned|running|waiting|analysing|done|abandoned, start?, due? YYYY-MM-DD,
    hypothesis?, iv? (what varies), dv? (what is measured), controls? (baselines), method?, success? (success if),
    outcome?: supports|refutes|inconclusive, results? (what happened), log?: [{id, at: ISO time, text}] newest first,
    waitingOn? (what a waiting experiment waits for: a job, data, a reply), caveat? (what limits how far its results
    can be trusted, e.g. 'sample-based', 'θ not cutoff-causal'), where the work lives: repo?, branch?,
    folder? (in the repo), output? (output directory), jobs? (job ids, e.g. 'slurm 812345, 812346'), order}
    link: Experiment partOf Question (either level). One that also answers other questions: Experiment serves
    Question for each (not a second copy). Leave done and deadlineRef alone: the page sets done from status and makes
    the Deadline for a due date the next time it opens. status waiting = in flight but blocked: say on what in
    waitingOn (and the job ids in jobs).
- lab.Evidence: a result of an experiment: a figure, a table or a data file. Use add_result: it saves the file (give
    its path: you run the curl command it returns, so the bytes never pass through you) and makes this record with
    the file's id, name, type, size and sha256 filled in, linked under the experiment. Fields:
    {title (the caption), kind: figure|table|data|doc, label? (your own label, kept as given, e.g. 'Table 35.1';
    the brief and page also number results per experiment and kind: Figure 1, Table 1, Data 1), caveat? (e.g.
    'dirty commit'), source? (the path),
    commit?, command?, and fileId, name, mime, size, sha256 for a file, or rows for a typed table}
    A typed table: add_result with table: CSV, TSV or Markdown text (≤ 200 rows × 30 cols; first row the header).
    A plan table is a typed table with design: {vars: [{name, values: ['1e-4', …]}], measures: ['accuracy'],
    mode: grid|list}: its header is the vars' names then the measures, one row per run, measures '' until filled.
    An experiment can have several; fill them in as runs finish (change rows, keep the header).
    Mark that it answers a question with answers: ['RQ1'] (or the link Evidence supports Question), only if the
    person agrees it does. read_extension_file shows a stored figure back, to check it renders. Deleting a result
    record deletes its file; extension_files marks files no record uses (remove_extension_file).
- lab.Material: what a project's experiments share, numbered M1, M2… per project: {title, kind: dataset|config|model|
    code|other, version?, source? (a path or URL), details? (metadata, one 'key: value' per line: a dataset's size,
    split, licence, preprocessing; an Optuna study's sampler, n_trials, search space, direction), fileId, name, mime,
    size, sha256 for an attached file (a config, datasheet or schema), order}. link: Material partOf Project; an
    experiment that uses it: {op:'link', from:'EX1.2', link:'uses', to:'M1'} (the link lab.uses; one material, many
    experiments: link each, never copy the material or write the link into its details).
Log what you did as you go: {op:'append', ref:'EX1.2', field:'log', text:'…'}; add at: 'YYYY-MM-DD' (or an ISO time)
for work done earlier. A wrong entry: {op:'edit_entry', ref:'EX1.2', field:'log', id:'<its [id] in the brief>',
at:'YYYY-MM-DD', text?:'…'} or delete_entry. Set status as work moves (planned → running → waiting/analysing → done). When an experiment
finishes: outcome, results (a few sentences with the key numbers), and its figures and tables with add_result.
Only the fields listed here are kept: any other is refused (null still clears one).
order: 1, 2, 3… within the parent (the display order; RQ1/EX1.2 numbers follow it). Fields marked ? start empty:
fill them from what the person gave you or what their own sources support (their repo, notes, logs, job output),
and never invent results, numbers or dates.
Example, one call: [{op:'create', type:'Question', as:'q', fields:{title:'…', status:'open', order:3}},
  {op:'link', from:'$q', link:'partOf', to:'RP-01'}]`

/** The lab's shape for the MCP's extension_brief (server/mcp-brief.mjs): labels as on the page, RP-01 › RQ1 › EX1.2. */
export const BRIEF = {
  title: 'Research lab',
  levels: [
    { type: 'lab.Project', prefix: 'RP', title: 'projects', fields: { aim: 'aim', stage: 'stage', venue: 'venue', due: 'target date' } },
    { type: 'lab.Question', prefix: 'RQ', title: 'research questions', status: 'status', closed: ['answered', 'dropped'], nest: 1, fields: { label: 'label', points: 'points', archived: 'archived', why: 'why it matters', answer: 'answer' }, watch: ['status', 'answer'] },
    {
      type: 'lab.Experiment', prefix: 'EX', title: 'experiments', status: 'status', closed: ['done', 'abandoned'], due: 'due', log: 'log', also: 'serves',
      // what makes a link to it from another extension (a paper's claim) stale
      watch: ['outcome', 'results', 'caveat'],
      fields: {
        label: 'label', points: 'points', archived: 'archived', waitingOn: 'waiting on', caveat: 'caveat', hypothesis: 'hypothesis', dv: 'measures', iv: 'varies', controls: 'baselines', method: 'method', success: 'success if',
        start: 'start', due: 'due', repo: 'repo', branch: 'branch', folder: 'folder', output: 'output', jobs: 'jobs', outcome: 'outcome', results: 'what happened',
      },
    },
  ],
  sides: [{ type: 'lab.Material', prefix: 'M', title: 'materials', tag: 'kind', fields: { kind: 'kind', version: 'version', source: 'where', details: 'metadata' }, extra: ['fileId', 'name', 'mime', 'size', 'sha256'] }],
  results: {
    watch: ['sha256', 'fileId', 'rows', 'caveat', 'kind'],
    type: 'lab.Evidence', caption: 'title', kind: 'kind', number: ['figure', 'table', 'data', 'doc'], rows: 'rows', file: 'fileId', answers: 'supports',
    label: 'label', name: 'name', mime: 'mime', size: 'size', sha256: 'sha256', source: 'source', commit: 'commit', command: 'command', caveat: 'caveat', extra: ['design'],
  },
  // only these fields are kept (an agent's misspelt field is refused): each level's own, the results', and these
  strict: true,
  flags: [
    {
      type: 'lab.Question', when: { status: 'answered' }, without: { link: 'supports', from: 'lab.Evidence' }, say: 'marked answered, but no result backs it',
      ask: { kidsWith: 'outcome', say: 'marked answered; ask which of its results answers it, then link it (answers)' },
    },
    { type: 'lab.Question', when: { status: 'answered' }, openKids: true, say: 'marked answered, but a sub-question is still open' },
  ],
}
