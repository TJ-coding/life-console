// A result (a figure, a table, a data file) recorded under an item of an extension's brief in one step, for agents
// (MCP add_result and the one-time upload links): the record of the brief's `results` type, its file fields filled
// in from the saved file, linked partOf the item and, if asked, as answering other items. The extension's notes
// say which fields its results have; the brief's `results` names them (server/mcp-brief.mjs). Pure on the planner
// document, through changeData, so the extension's own rules hold (only its types, its links).
import { changeData } from './mcp-extdata.mjs'
import { treeOf, resolve, labelOf } from './mcp-brief.mjs'
import { tableFrom } from './tables.mjs'

const bad = (msg) => Object.assign(new Error(msg), { status: 400 })
const clip = (v, n) => String(v ?? '').trim().slice(0, n)

/** What a file is, from its type and name: figure | table | data | doc (as the Research lab's kindOf). */
export function kindOf(type = '', name = '') {
  const n = String(name).toLowerCase()
  if (/^image\//.test(type) || /\.(png|jpe?g|gif|webp|svg|eps)$/.test(n)) return 'figure'
  if (/csv|tab-separated/.test(type) || /\.(csv|tsv)$/.test(n)) return 'table'
  if (type === 'application/pdf' || /\.pdf$/.test(n)) return 'figure'
  if (/\.tex$/.test(n)) return 'table'
  if (/json|zip|octet-stream|spreadsheet|excel/.test(type) || /\.(json|zip|xlsx?|npy|npz|parquet|h5)$/.test(n)) return 'data'
  return 'doc'
}

/** The brief's results config, or an error that says why there's none. */
export function resultsOf(cfg, pkg) {
  const rc = cfg?.results
  if (!rc?.type) throw bad(`${pkg} keeps no results in its brief: add the file with add_extension_file and record it as its notes say (extension_data).`)
  return rc
}

/**
 * Record one result. spec: { under (label or ref), caption, label?, kind?, answers?: [labels], source?, commit?,
 * command?, table? (CSV / TSV / Markdown text, or rows) }; file: the saved file's meta ({ id, name, type, size,
 * sha256 }) or null for a typed-in table. seen: the labels the agent was shown (resolve refuses one that moved).
 * Mutates state. → { ref, label, reused, line }
 */
export function addResult(state, { pkg, cfg, spec = {}, file = null, now, seen = null }) {
  const rc = resultsOf(cfg, pkg)
  const res = (r) => resolve(state, cfg, r, { seen })
  if (!spec.under) throw bad('under: the item it is a result of, e.g. EX1.2')
  const under = res(spec.under)
  const t0 = treeOf(state, cfg)
  if (!t0.nodes.has(under)) throw bad(`There's no ${spec.under}: extension_brief lists the labels.`)
  // the same file again (a retried upload): the record made the first time
  if (file && rc.file) {
    const had = (state.entities ?? []).find((r) => r.type === rc.type && r[rc.file] === file.id)
    if (had) { const ref = `${had.type}/${had.id}`; return { ref, label: labelOf(state, cfg, ref), reused: true, line: `Already recorded as ${labelOf(state, cfg, ref) || ref} (ref ${ref}).` } }
  }
  const f = {}
  const put = (key, v) => { if (rc[key] && v !== undefined && v !== null && v !== '') f[rc[key]] = v }
  let note = ''
  if (file) {
    put('file', file.id); put('name', file.name); put('mime', file.type); put('size', file.size); put('sha256', file.sha256)
  } else {
    if (!rc.rows) throw bad(`${pkg}'s results don't keep typed-in tables: give a file`)
    const tb = tableFrom(spec.table)
    if (!tb?.rows.length) throw bad('table: the table as CSV, TSV or Markdown text (the first row the header), or rows')
    put('rows', tb.rows)
    if (tb.cut || tb.wide) note = ` (kept the first ${tb.rows.length} rows × ${tb.rows[0].length} columns: a table holds at most 200 × 30; attach the full one as a file)`
  }
  const caption = clip(spec.caption, 300) || (file ? String(file.name).replace(/\.[^.]+$/, '') : 'Results table')
  put('caption', caption)
  put('kind', ['figure', 'table', 'data', 'doc'].includes(spec.kind) ? spec.kind : file ? kindOf(file.type, file.name) : 'table')
  put('label', clip(spec.label, 80))
  put('caveat', clip(spec.caveat, 300))
  put('source', clip(spec.source, 500)); put('commit', clip(spec.commit, 80)); put('command', clip(spec.command, 1000))
  const answers = (Array.isArray(spec.answers) ? spec.answers : spec.answers ? [spec.answers] : []).map((a) => {
    const r = res(a)
    if (!t0.nodes.has(r)) throw bad(`answers: there's no ${a}`)
    return r
  })
  const changes = [
    { op: 'create', type: rc.type, as: 'r', fields: f },
    { op: 'link', from: '$r', link: 'partOf', to: under },
    ...(rc.answers ? answers.map((a) => ({ op: 'link', from: '$r', link: rc.answers, to: a })) : []),
  ]
  const created = []
  changeData(state, { pkg, changes, resolve: res, created }, now)
  const ref = created[0].ref
  const label = labelOf(state, cfg, ref)
  return { ref, label, reused: false, line: `Recorded as ${label || ref} (ref ${ref})${answers.length ? `, answering ${answers.map((a) => labelOf(state, cfg, a)).join(', ')}` : ''}.${note}` }
}
