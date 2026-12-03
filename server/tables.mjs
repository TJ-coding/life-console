// A table given as text (an agent's CSV, TSV or Markdown) read into rows of cells, the first row the header, for an
// extension's typed-in table (a brief's results `rows`). Pure: Node tests check it.

export const TABLE_MAX = { rows: 200, cols: 30, cell: 200 }

/** CSV (quotes, doubled quotes, newlines inside quotes), TSV, or a Markdown pipe table → rows of trimmed strings. */
export function parseTable(text) {
  const s = String(text ?? '').replace(/^﻿/, '').replace(/\r\n?/g, '\n').trim()
  if (!s) return []
  const lines = s.split('\n')
  if (lines.filter((l) => l.trim()).every((l) => l.trim().startsWith('|'))) return markdown(lines)
  const first = lines[0]
  const sep = (first.match(/\t/g)?.length ?? 0) > (first.match(/,/g)?.length ?? 0) ? '\t' : first.includes(';') && !first.includes(',') ? ';' : ','
  return delimited(s, sep)
}

function markdown(lines) {
  const cells = (l) => {
    // split on pipes that aren't escaped (\|), dropping the outer ones
    const t = l.trim().replace(/^\|/, '').replace(/\|$/, '')
    return t.split(/(?<!\\)\|/).map((c) => c.replace(/\\\|/g, '|').trim())
  }
  return lines.filter((l) => l.trim())
    .filter((l) => !/^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l.trim())) // the |---|:--:| line
    .map(cells)
}

function delimited(s, sep) {
  const rows = []
  let row = [], cell = '', q = false
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (q) {
      if (c === '"' && s[i + 1] === '"') { cell += '"'; i++ } else if (c === '"') q = false
      else cell += c
    } else if (c === '"' && cell.trim() === '') { q = true; cell = '' }
    else if (c === sep) { row.push(cell); cell = '' }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = '' }
    else cell += c
  }
  row.push(cell); rows.push(row)
  return rows
}

/** Trimmed, rectangular, within TABLE_MAX; empty trailing rows dropped (as the Research lab's cleanRows). */
export function cleanRows(rows) {
  const r = (Array.isArray(rows) ? rows : []).slice(0, TABLE_MAX.rows).map((row) => (Array.isArray(row) ? row : []).slice(0, TABLE_MAX.cols).map((c) => String(c ?? '').trim().slice(0, TABLE_MAX.cell)))
  while (r.length && r[r.length - 1].every((c) => !c)) r.pop()
  const w = Math.max(0, ...r.map((row) => row.length))
  return r.map((row) => [...row, ...Array(w - row.length).fill('')])
}

/** Text or rows → clean rows; how many were cut off, so the agent can be told. */
export function tableFrom(v) {
  const raw = typeof v === 'string' ? parseTable(v) : Array.isArray(v) ? v : null
  if (!raw) return null
  const rows = cleanRows(raw)
  return { rows, cut: Math.max(0, raw.length - TABLE_MAX.rows), wide: raw.some((r) => Array.isArray(r) && r.length > TABLE_MAX.cols) }
}
