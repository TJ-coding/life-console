// Turning evidence into something a paper can use: LaTeX for a figure or a table, and a small CSV reader.
// Pure JS (no DOM), so Node tests check it.

const SPECIAL = { '\\': '\\textbackslash{}', '&': '\\&', '%': '\\%', $: '\\$', '#': '\\#', _: '\\_', '{': '\\{', '}': '\\}', '~': '\\textasciitilde{}', '^': '\\textasciicircum{}' }
/** Text safe inside LaTeX. */
export const tex = (s) => String(s ?? '').replace(/[\\&%$#_{}~^]/g, (c) => SPECIAL[c])

/** A label from a title: "Loss vs. steps (Llama)" → "loss-vs-steps-llama". */
export function slug(s) {
  return String(s ?? '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'evidence'
}

/** What a file is, from its type and name: figure | table | data | doc. */
export function kindOf(type = '', name = '') {
  const n = String(name).toLowerCase()
  if (/^image\//.test(type) || /\.(png|jpe?g|gif|webp|svg|eps)$/.test(n)) return 'figure'
  if (/csv|tab-separated/.test(type) || /\.(csv|tsv)$/.test(n)) return 'table'
  if (type === 'application/pdf' || /\.pdf$/.test(n)) return 'figure' // plots are often saved as PDF
  if (/\.(tex)$/.test(n)) return 'table'
  if (/json|zip|octet-stream|spreadsheet|excel/.test(type) || /\.(json|zip|xlsx?|npy|npz|parquet|h5)$/.test(n)) return 'data'
  return 'doc'
}

/** A figure environment for a saved plot (the file goes in the paper's figures/ folder under its own name). */
export function figureTex({ name, caption, label }) {
  return [
    '\\begin{figure}[t]',
    '  \\centering',
    `  \\includegraphics[width=\\linewidth]{figures/${String(name ?? '').replace(/[{}\\%#\s]/g, '_')}}`,
    `  \\caption{${tex(caption)}}`,
    `  \\label{fig:${slug(label || caption)}}`,
    '\\end{figure}',
  ].join('\n')
}

/** Read CSV or TSV text into rows of cells (quotes, doubled quotes, newlines inside quotes). */
export function parseCsv(text, { max = 500 } = {}) {
  const s = String(text ?? '').replace(/^\uFEFF/, '')
  const firstLine = s.split(/\r?\n/, 1)[0] ?? ''
  const sep = (firstLine.match(/\t/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? '\t' : ','
  const rows = []
  let row = [], cell = '', q = false
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (q) {
      if (c === '"' && s[i + 1] === '"') { cell += '"'; i++ } else if (c === '"') q = false
      else cell += c
    } else if (c === '"' && cell === '') q = true
    else if (c === sep) { row.push(cell); cell = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++
      row.push(cell); cell = ''
      if (row.length > 1 || row[0] !== '') rows.push(row)
      row = []
      if (rows.length >= max) return rows
    } else cell += c
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row) }
  return rows
}

/** A booktabs table from rows (the first row is the header); numbers are right-aligned. */
export function tableTex(rows, { caption, label } = {}) {
  if (!rows?.length) return ''
  const width = Math.max(...rows.map((r) => r.length))
  const pad = (r) => [...r, ...Array(width - r.length).fill('')]
  const numeric = (j) => rows.slice(1).every((r) => r[j] == null || r[j] === '' || /^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?%?$/.test(String(r[j]).trim()))
  const cols = Array.from({ length: width }, (_, j) => (numeric(j) && rows.length > 1 ? 'r' : 'l')).join('')
  const line = (r) => `  ${pad(r).map((c) => tex(String(c).trim())).join(' & ')} \\\\`
  return [
    '\\begin{table}[t]',
    '  \\centering',
    `  \\caption{${tex(caption)}}`,
    `  \\label{tab:${slug(label || caption)}}`,
    `  \\begin{tabular}{${cols}}`,
    '  \\toprule',
    line(rows[0]),
    '  \\midrule',
    ...rows.slice(1).map(line),
    '  \\bottomrule',
    '  \\end{tabular}',
    '\\end{table}',
  ].join('\n')
}

/** 1536 → "1.5 KB". */
export function bytes(n) {
  n = Number(n) || 0
  if (n < 1024) return `${n} B`
  if (n < 1048576) return `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB`
  return `${(n / 1048576).toFixed(n < 10485760 ? 1 : 0)} MB`
}
