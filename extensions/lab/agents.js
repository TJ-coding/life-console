// The lab's notes for AI agents (manifest `agents`): shown by the MCP's extension_data, so an agent knows the records.
/** For AI agents editing the lab over MCP (extension_data / change_extension_data / add_extension_file). */
export const AGENTS = `Research lab records. Structure is links, not fields: always link a new record to its parent.
- lab.Project {title, stage: idea|active|paused|done, aim?, venue?, due? YYYY-MM-DD, order}
    optional link: Project serves core.Plan/SP-01 (a Strategy plan)
- lab.Question {title, status: open|testing|answered|dropped, why?, answer?, order}   link: Question partOf Project
- lab.Experiment {title, status: idea|planned|running|analysing|done|abandoned, start?, due? YYYY-MM-DD,
    hypothesis?, iv? (what varies), dv? (what is measured), controls? (baselines), method?, success? (success if),
    outcome?: supports|refutes|inconclusive, results? (what happened), log?: [{id, at: ISO time, text}] newest first, order}
    link: Experiment partOf Question. Leave done and deadlineRef alone: the page sets done from status and makes the
    Deadline for a due date the next time it opens.
- lab.Evidence: a result of an experiment. link: Evidence partOf Experiment; mark that it answers a question with
    Evidence supports Question.
    table typed in: {title (the caption), kind: 'table', rows: [[header…], [cells…]…] (strings; ≤200 rows × 30 cols), label}
    file: first add_extension_file (name tj-coding/lab or whatever list_extensions calls it), then
      {title (caption), kind: figure|table|data|doc, fileId, name, mime, size, label}
- A next step: add_task, then link it: {op:'link', from:'core.Todo/T-12', link:'serves', to:'EX1.2'}.
Start with extension_brief: it shows the work with labels (RP-01, RQ1, EX1.2) that work as refs here.
Log what you did as you go: {op:'append', ref:'EX1.2', field:'log', text:'…'}. Set status as work moves
(planned → running → analysing → done). When an experiment finishes: outcome, results (a few sentences with the key
numbers), and its figures and tables as lab.Evidence; link supports to the question if the person agrees it answers it.
order: 1, 2, 3… within the parent (the display order; RQ1/EX1.2 numbers follow it). Fields marked ? start empty:
only fill what the person gave you.
Example, one call: [{op:'create', type:'Question', as:'q', fields:{title:'…', status:'open', order:3}},
  {op:'link', from:'$q', link:'partOf', to:'lab.Project/<id>'}]`

/** The lab's shape for the MCP's extension_brief (server/mcp-brief.mjs): labels as on the page, RP-01 › RQ1 › EX1.2. */
export const BRIEF = {
  title: 'Research lab',
  levels: [
    { type: 'lab.Project', prefix: 'RP', title: 'projects', fields: { aim: 'aim', stage: 'stage', venue: 'venue', due: 'target date' } },
    { type: 'lab.Question', prefix: 'RQ', title: 'research questions', status: 'status', fields: { why: 'why it matters', answer: 'answer' } },
    {
      type: 'lab.Experiment', prefix: 'EX', title: 'experiments', status: 'status', closed: ['done', 'abandoned'], due: 'due', log: 'log',
      fields: { hypothesis: 'hypothesis', dv: 'measures', iv: 'varies', controls: 'baselines', method: 'method', success: 'success if', start: 'start', due: 'due', outcome: 'outcome', results: 'what happened' },
    },
  ],
  results: { type: 'lab.Evidence', caption: 'title', kind: 'kind', number: ['figure', 'table'], rows: 'rows', file: 'fileId', answers: 'supports' },
  flags: [{ type: 'lab.Question', when: { status: 'answered' }, without: { link: 'supports', from: 'lab.Evidence' }, say: 'marked answered, but no result backs it' }],
}
