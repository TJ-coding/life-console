// The lab's notes for AI agents (manifest `agents`): shown by the MCP's extension_data, so an agent knows the records.
/** For AI agents editing the lab over MCP (extension_data / change_extension_data / add_result / extension_brief). */
export const AGENTS = `Research lab records. Structure is links, not fields: always link a new record to its parent.
Start with extension_brief: it shows the work with labels (RP-01, RQ1, RQ1.1, EX1.2, EX1.2 Figure 1) that work as
refs everywhere here. Creating records returns their labels, so you know what to cite.
- lab.Project {title, stage: idea|active|paused|done, aim?, venue?, due? YYYY-MM-DD, order}
    optional link: Project serves core.Plan/SP-01 (a Strategy plan; read_plan shows a plan's goals and dates)
- lab.Question {title, status: open|testing|answered|dropped, why?, answer?, order}
    link: Question partOf Project (RQ1), or partOf another Question for a sub-question (RQ1.1; one level only).
    A question's status is always set by hand, sub-questions or not: the brief flags one marked answered while a
    sub-question is still open, and one marked answered with no result backing it.
- lab.Experiment {title, status: idea|planned|running|waiting|analysing|done|abandoned, start?, due? YYYY-MM-DD,
    hypothesis?, iv? (what varies), dv? (what is measured), controls? (baselines), method?, success? (success if),
    outcome?: supports|refutes|inconclusive, results? (what happened), log?: [{id, at: ISO time, text}] newest first,
    waitingOn? (what a waiting experiment waits for: a job, data, a reply), where the work lives: repo?, branch?,
    folder? (in the repo), output? (output directory), jobs? (job ids, e.g. 'slurm 812345, 812346'), order}
    link: Experiment partOf Question (either level). One that also answers other questions: Experiment serves
    Question for each (not a second copy). Leave done and deadlineRef alone: the page sets done from status and makes
    the Deadline for a due date the next time it opens. status waiting = in flight but blocked: say on what in
    waitingOn (and the job ids in jobs).
- lab.Evidence: a result of an experiment: a figure, a table or a data file. Use add_result: it saves the file (give
    its path: you run the curl command it returns, so the bytes never pass through you) and makes this record with
    the file's id, name, type, size and sha256 filled in, linked under the experiment. Fields:
    {title (the caption), kind: figure|table|data|doc, label? (your own label, kept as given, e.g. 'Table 35.1';
    the brief and page also number results per experiment: Figure 1, Table 1), source? (the path that made it),
    commit?, command?, and fileId, name, mime, size, sha256 for a file, or rows for a typed table}
    A typed table: add_result with table: CSV, TSV or Markdown text (≤ 200 rows × 30 cols; first row the header).
    Mark that it answers a question with answers: ['RQ1'] (or the link Evidence supports Question), only if the
    person agrees it does. read_extension_file shows a stored figure back, to check it renders.
- A next step: add_task, then link it: {op:'link', from:'core.Todo/T-12', link:'serves', to:'EX1.2'}.
Log what you did as you go: {op:'append', ref:'EX1.2', field:'log', text:'…'}; add at: 'YYYY-MM-DD' (or an ISO time)
for work done earlier. Set status as work moves (planned → running → waiting/analysing → done). When an experiment
finishes: outcome, results (a few sentences with the key numbers), and its figures and tables with add_result.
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
    { type: 'lab.Question', prefix: 'RQ', title: 'research questions', status: 'status', closed: ['answered', 'dropped'], nest: 1, fields: { why: 'why it matters', answer: 'answer' } },
    {
      type: 'lab.Experiment', prefix: 'EX', title: 'experiments', status: 'status', closed: ['done', 'abandoned'], due: 'due', log: 'log', also: 'serves',
      fields: {
        waitingOn: 'waiting on', hypothesis: 'hypothesis', dv: 'measures', iv: 'varies', controls: 'baselines', method: 'method', success: 'success if',
        start: 'start', due: 'due', repo: 'repo', branch: 'branch', folder: 'folder', output: 'output', jobs: 'jobs', outcome: 'outcome', results: 'what happened',
      },
    },
  ],
  results: {
    type: 'lab.Evidence', caption: 'title', kind: 'kind', number: ['figure', 'table'], rows: 'rows', file: 'fileId', answers: 'supports',
    label: 'label', name: 'name', mime: 'mime', size: 'size', sha256: 'sha256', source: 'source', commit: 'commit', command: 'command',
  },
  flags: [
    { type: 'lab.Question', when: { status: 'answered' }, without: { link: 'supports', from: 'lab.Evidence' }, say: 'marked answered, but no result backs it' },
    { type: 'lab.Question', when: { status: 'answered' }, openKids: true, say: 'marked answered, but a sub-question is still open' },
  ],
}
