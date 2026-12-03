// An extension's brief for agents (MCP `extension_brief`): its records as the person sees them, not a raw dump.
// Extensions run no server code, so the extension describes its shape in its manifest (`brief`, see
// platform/plugins-sdk.md "Briefs for agents") and this file reads the planner document with it:
//
//   levels    a tree held by `partOf` links, root first, e.g. Project → Question → Experiment. Each level: type,
//             prefix (labels: the root RP-01, deeper levels prefix + their indices below the root, RQ1, EX1.2, as the
//             page numbers them, by `order` then creation), status / closed (what counts as done), due, log, fields
//             (field → the name the person knows it by).
//   results   records that hang under a level (partOf), e.g. figures and tables: caption, kind (numbered per parent
//             as "Figure 1", "Table 1"), rows (a table kept in the record), file, answers (the link that says a
//             result answers something).
//   flags     records worth a warning: `when` its fields match and it has no `without.link` from `without.from`.
//
// Pure functions: the planner document in, text out. Labels also work as refs in change_extension_data (resolve).
import { localDate } from './schedule.mjs'

const bad = (msg) => Object.assign(new Error(msg), { status: 400 })
const MAX_CONFIG = 8000
const byOrder = (a, b) => (Number(a.order) || 0) - (Number(b.order) || 0) || String(a.createdAt).localeCompare(String(b.createdAt))
const clip = (s, n) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t }
const pad = (n) => String(n).padStart(2, '0')
const isStr = (v) => typeof v === 'string' && v.length > 0 && v.length <= 60

/** A manifest's `brief`, cleaned for the registry: only the known keys and shapes; null if it isn't one. */
export function cleanBrief(b) {
  if (!b || typeof b !== 'object' || Array.isArray(b)) return null
  const fields = (f) => Object.fromEntries(Object.entries(f && typeof f === 'object' ? f : {}).filter(([k, v]) => isStr(k) && isStr(v)).slice(0, 30))
  const levels = (Array.isArray(b.levels) ? b.levels : []).slice(0, 5).filter((l) => isStr(l?.type)).map((l) => ({
    type: l.type, prefix: isStr(l.prefix) ? l.prefix.slice(0, 6) : '#',
    ...(isStr(l.title) ? { title: l.title } : {}), ...(isStr(l.status) ? { status: l.status } : {}),
    ...(Array.isArray(l.closed) ? { closed: l.closed.filter(isStr).slice(0, 10) } : {}),
    ...(isStr(l.due) ? { due: l.due } : {}), ...(isStr(l.log) ? { log: l.log } : {}), fields: fields(l.fields),
  }))
  if (!levels.length) return null
  const r = b.results && typeof b.results === 'object' && isStr(b.results.type) ? b.results : null
  const results = r ? Object.fromEntries(['type', 'caption', 'kind', 'rows', 'file', 'answers'].filter((k) => isStr(r[k])).map((k) => [k, r[k]]).concat([['number', (Array.isArray(r.number) ? r.number : []).filter(isStr).slice(0, 5)]])) : null
  const flags = (Array.isArray(b.flags) ? b.flags : []).slice(0, 10).filter((f) => isStr(f?.type) && isStr(f?.say)).map((f) => ({
    type: f.type, say: f.say.slice(0, 120), when: fields(f.when),
    ...(isStr(f.without?.link) && isStr(f.without?.from) ? { without: { link: f.without.link, from: f.without.from } } : {}),
  }))
  const out = { ...(isStr(b.title) ? { title: b.title } : {}), levels, ...(results ? { results } : {}), flags }
  return JSON.stringify(out).length <= MAX_CONFIG ? out : null
}

/** The tree: every record of the levels with its label, parent and children. */
export function treeOf(state, cfg) {
  const ents = state?.entities ?? []
  const rels = state?.relations ?? []
  const refOf = (r) => `${r.type}/${r.id}`
  const parentOf = new Map()
  for (const l of rels) if (l.p === 'partOf' && !parentOf.has(l.s)) parentOf.set(l.s, l.o)
  const nodes = new Map() // ref → node
  const byLabel = new Map() // 'RP-01 EX1.2' and, when unique, 'EX1.2' → ref
  const count = new Map()
  const roots = []
  const walk = (level, parentRef, path, root) => {
    const lv = cfg.levels[level]
    if (!lv) return []
    const rows = ents.filter((r) => r.type === lv.type && (level === 0 ? true : parentOf.get(refOf(r)) === parentRef)).sort(byOrder)
    return rows.map((r, i) => {
      const p = level === 0 ? [] : [...path, i + 1]
      const label = level === 0 ? `${lv.prefix}-${pad(i + 1)}` : `${lv.prefix}${p.join('.')}`
      const node = { r, ref: refOf(r), level, lv, label, root: level === 0 ? null : root, parent: parentRef }
      node.full = level === 0 ? label : `${root.label} ${label}`
      nodes.set(node.ref, node)
      byLabel.set(node.full, node.ref)
      count.set(label, (count.get(label) ?? 0) + 1)
      byLabel.set(`${label}#${count.get(label)}`, node.ref)
      node.kids = walk(level + 1, node.ref, p, level === 0 ? node : root)
      return node
    })
  }
  roots.push(...walk(0, null, [], null))
  for (const [label, n] of count) if (n === 1) byLabel.set(label, byLabel.get(`${label}#1`))
  // results under any node, numbered per parent by kind
  const results = new Map() // parent ref → [{ r, ref, what }]
  const rc = cfg.results
  if (rc) {
    for (const r of ents.filter((e) => e.type === rc.type).sort(byOrder)) {
      const par = parentOf.get(refOf(r))
      if (!nodes.has(par)) continue
      const list = results.get(par) ?? []
      const kind = rc.kind ? String(r[rc.kind] ?? '') : ''
      const n = rc.number?.includes(kind) ? list.filter((x) => x.kind === kind).length + 1 : 0
      list.push({ r, ref: refOf(r), kind, what: n ? `${kind[0].toUpperCase()}${kind.slice(1)} ${n}` : kind || 'result', parent: par })
      results.set(par, list)
    }
  }
  return { roots, nodes, byLabel, results, rels }
}

/** A label ('EX1.2', 'RP-02 EX1.2') to its `type/id`; anything that already looks like a ref passes through. */
export function resolve(state, cfg, ref) {
  const s = String(ref ?? '').trim()
  if (!cfg || /^[a-z0-9-]+\.[A-Za-z0-9_]+\/~?[A-Za-z0-9_-]+$/.test(s) || s.startsWith('$')) return s
  const t = treeOf(state, cfg)
  const hit = t.byLabel.get(s.replace(/\s+/g, ' '))
  if (hit) return hit
  const many = [...t.nodes.values()].filter((n) => n.label === s).map((n) => n.full)
  if (many.length > 1) throw bad(`${s} is in more than one project: say which, e.g. '${many[0]}' (${many.join(', ')})`)
  return s
}

const tzOf = (state) => state?.settings?.timezone || 'UTC'
const daysTo = (date, today) => Math.round((Date.parse(`${String(date).slice(0, 10)}T00:00Z`) - Date.parse(`${today}T00:00Z`)) / 86400000)
const rel = (n) => (n < 0 ? `${-n}d late` : n === 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n}d`)

/** The brief: what's open and due, warnings, the tree; or one item in full (`item`: a label or ref). */
export function brief(state, { pkg, cfg, item = '', all = false, ms = Date.now() } = {}) {
  if (!cfg?.levels?.length) return `${pkg} has no brief: extension_data shows its records.`
  const today = localDate(ms, tzOf(state))
  const t = treeOf(state, cfg)
  if (!t.roots.length) return `${cfg.title ?? pkg}: nothing yet. ${cfg.levels.map((l) => l.type).join(' → ')} records go here (extension_data has the notes on how to add them).`
  if (item) return detail(state, cfg, t, resolve(state, cfg, item), today)
  const isClosed = (n) => n.lv.status && (n.lv.closed ?? []).includes(n.r[n.lv.status])
  const dueOf = (n) => (n.lv.due && n.r[n.lv.due] ? String(n.r[n.lv.due]).slice(0, 10) : '')
  const res = (n) => t.results.get(n.ref) ?? []
  const status = (n) => (n.lv.status && n.r[n.lv.status] ? String(n.r[n.lv.status]) : '')
  const lines = [`# ${cfg.title ?? pkg} (${pkg}): brief for ${today}`, '']

  // open work at the deepest level that has a status (experiments), soonest due first
  const leafLevel = Math.max(...cfg.levels.map((l, i) => (l.status && l.closed ? i : -1)))
  if (leafLevel >= 0) {
    const open = [...t.nodes.values()].filter((n) => n.level === leafLevel && !isClosed(n))
      .sort((a, b) => (dueOf(a) || '9999').localeCompare(dueOf(b) || '9999') || a.full.localeCompare(b.full))
    const what = cfg.levels[leafLevel].title ?? 'items'
    lines.push(open.length ? `Open ${what} (soonest due first):` : `No open ${what}.`)
    for (const n of open) {
      const d = dueOf(n)
      const path = ancestry(t, n).slice(0, -1).map((a) => `${a.label} ${clip(a.r.title, 60)}`).join(' › ')
      lines.push(`- ${n.full} ${clip(n.r.title, 90)}: ${[status(n), d ? `due ${d} (${rel(daysTo(d, today))})` : 'no due date', res(n).length ? `${res(n).length} result${res(n).length === 1 ? '' : 's'}` : ''].filter(Boolean).join(', ')}`)
      lines.push(`    under ${path}`)
      const plan = Object.entries(n.lv.fields).filter(([k]) => n.r[k] && k !== n.lv.due).slice(0, 4).map(([k, name]) => `${name}: ${clip(n.r[k], 140)}`)
      if (plan.length) lines.push(`    ${plan.join(' · ')}`)
      const last = n.lv.log && Array.isArray(n.r[n.lv.log]) ? n.r[n.lv.log][0] : null
      if (last?.text) lines.push(`    last log ${String(last.at ?? '').slice(0, 10)}: ${clip(last.text, 140)}`)
    }
    lines.push('')
  }

  // warnings
  const warn = []
  for (const f of cfg.flags ?? []) {
    for (const n of t.nodes.values()) {
      if (n.r.type !== f.type) continue
      if (!Object.entries(f.when ?? {}).every(([k, v]) => String(n.r[k] ?? '') === v)) continue
      if (f.without && t.rels.some((l) => l.o === n.ref && l.p === f.without.link && l.s.startsWith(`${f.without.from}/`))) continue
      warn.push(`- ${n.full} ${clip(n.r.title, 90)}: ${f.say}`)
    }
  }
  if (warn.length) lines.push('Needs attention:', ...warn, '')

  // the tree (closed items folded unless all)
  lines.push('All:')
  const draw = (n, depth) => {
    const ind = '  '.repeat(depth)
    const bits = [status(n), dueOf(n) && !isClosed(n) ? `due ${dueOf(n)}` : '']
    if (n.r.outcome) bits.push(`outcome ${n.r.outcome}`)
    if (isClosed(n) && n.r.results) bits.push(`found: ${clip(n.r.results, 140)}`)
    const rs = res(n)
    if (rs.length) bits.push(rs.map((x) => `${x.what}${x.r[cfg.results.caption] ? ` "${clip(x.r[cfg.results.caption], 50)}"` : ''}`).join(', '))
    if (n.level === 0 && n.lv.fields.aim && n.r.aim) bits.push(`aim: ${clip(n.r.aim, 120)}`)
    lines.push(`${ind}${n.label} ${clip(n.r.title, 100)}${bits.filter(Boolean).length ? ` (${bits.filter(Boolean).join('; ')})` : ''}`)
    // closed items stay when they found something (context for what to do next); the rest fold away
    const kids = n.kids.filter((k) => all || !isClosed(k) || k.kids.length || k.r.outcome || k.r.results || res(k).length)
    for (const k of kids) draw(k, depth + 1)
    const hidden = n.kids.length - kids.length
    if (hidden) lines.push(`${ind}  … ${hidden} closed with nothing recorded (all: true shows them)`)
  }
  for (const r of t.roots) draw(r, 0)
  lines.push('', `One item in full (plan, log, results, linked tasks): extension_brief with item, e.g. '${[...t.nodes.values()].find((n) => n.level === leafLevel)?.full ?? t.roots[0].label}'.`,
    'Labels work as refs in change_extension_data (e.g. { op: \'append\', ref: \'EX1.2\', field: \'log\', text: \'…\' }).')
  return lines.join('\n')
}

function ancestry(t, n) {
  const out = [n]
  while (out[0].parent && t.nodes.has(out[0].parent)) out.unshift(t.nodes.get(out[0].parent))
  return out
}

function detail(state, cfg, t, ref, today) {
  const n = t.nodes.get(ref)
  const rc = cfg.results
  if (!n) {
    const r = [...t.results.values()].flat().find((x) => x.ref === ref)
    if (r) return resultLines(state, cfg, t, r, true).join('\n')
    throw bad(`There's no ${ref}: the brief lists the labels.`)
  }
  const lines = [`# ${n.full} ${n.r.title}`, `ref ${n.ref}`]
  for (const a of ancestry(t, n).slice(0, -1)) {
    const extra = Object.entries(a.lv.fields).filter(([k]) => a.r[k]).slice(0, 3).map(([k, name]) => `${name}: ${clip(a.r[k], 200)}`)
    lines.push(`in ${a.label} ${a.r.title}${extra.length ? ` (${extra.join('; ')})` : ''}`)
  }
  lines.push('')
  if (n.lv.status && n.r[n.lv.status]) lines.push(`status: ${n.r[n.lv.status]}`)
  if (n.lv.due && n.r[n.lv.due]) lines.push(`due: ${n.r[n.lv.due]} (${rel(daysTo(n.r[n.lv.due], today))})`)
  for (const [k, name] of Object.entries(n.lv.fields)) if (k !== n.lv.due && n.r[k] !== undefined && n.r[k] !== '') lines.push(`${name}: ${typeof n.r[k] === 'string' ? n.r[k] : JSON.stringify(n.r[k])}`)
  const empty = Object.entries(n.lv.fields).filter(([k]) => n.r[k] === undefined || n.r[k] === '').map(([, name]) => name)
  if (empty.length) lines.push(`(not filled in: ${empty.join(', ')})`)
  const rs = t.results.get(n.ref) ?? []
  if (rs.length) { lines.push('', 'Results:'); for (const r of rs) lines.push(...resultLines(state, cfg, t, r, false)) }
  if (n.kids.length) {
    lines.push('', `${n.kids[0].lv.prefix} under it:`)
    for (const k of n.kids) {
      const st = k.lv.status ? k.r[k.lv.status] : ''
      const sum = [st, k.r.outcome ? `outcome ${k.r.outcome}` : '', k.r.results ? `found: ${clip(k.r.results, 160)}` : '', (t.results.get(k.ref) ?? []).map((x) => x.what).join(', ')].filter(Boolean).join('; ')
      lines.push(`- ${k.label} ${clip(k.r.title, 100)}${sum ? ` (${sum})` : ''}`)
    }
  }
  // what the sibling items found (context for planning the next one)
  if (n.parent && t.nodes.has(n.parent)) {
    const sib = t.nodes.get(n.parent).kids.filter((k) => k !== n && (k.r.outcome || k.r.results))
    if (sib.length) { lines.push('', 'What its siblings found:'); for (const k of sib) lines.push(`- ${k.label} ${clip(k.r.title, 80)}: ${[k.r.outcome, clip(k.r.results, 200)].filter(Boolean).join('; ')}`) }
  }
  // tasks that serve it
  const todos = (state.todos ?? []).filter((x) => x.uid && t.rels.some((l) => l.p === 'serves' && l.o === n.ref && l.s === `core.Todo/~${x.uid}`))
  if (todos.length) { lines.push('', 'Tasks for it:'); for (const x of todos) lines.push(`- ${x.id} ${x.title}${x.done ? ' (done)' : x.scheduled?.date ? ` (on ${x.scheduled.date})` : ''}`) }
  const log = n.lv.log && Array.isArray(n.r[n.lv.log]) ? n.r[n.lv.log] : []
  if (log.length) { lines.push('', `Log (newest first${log.length > 15 ? `, 15 of ${log.length}` : ''}):`); for (const e of log.slice(0, 15)) lines.push(`- ${String(e.at ?? '').slice(0, 16).replace('T', ' ')} ${e.text}`) }
  return lines.join('\n')
}

function resultLines(state, cfg, t, x, full) {
  const rc = cfg.results
  const r = x.r
  const answers = rc.answers ? t.rels.filter((l) => l.s === x.ref && l.p === rc.answers).map((l) => t.nodes.get(l.o)?.label).filter(Boolean) : []
  const head = `- ${x.what}${rc.caption && r[rc.caption] ? `: ${r[rc.caption]}` : ''} (ref ${x.ref}${rc.file && r[rc.file] ? `, file ${r[rc.file]}${r.name ? ` ${r.name}` : ''}` : ''}${answers.length ? `, answers ${answers.join(', ')}` : ''})`
  const out = [head]
  const rows = rc.rows && Array.isArray(r[rc.rows]) ? r[rc.rows] : null
  if (rows?.length) {
    const max = full ? 200 : 6
    out.push(...rows.slice(0, max).map((row) => `    ${row.join('\t')}`))
    if (rows.length > max) out.push(`    … ${rows.length - max} more rows (item: '${x.ref}' for all)`)
  }
  return out
}

/** One line for `today`: what's open in this extension, and the next due. */
export function todayLine(state, { pkg, cfg, ms = Date.now() }) {
  if (!cfg?.levels?.length) return ''
  const t = treeOf(state, cfg)
  const leafLevel = Math.max(...cfg.levels.map((l, i) => (l.status && l.closed ? i : -1)))
  if (leafLevel < 0) return ''
  const open = [...t.nodes.values()].filter((n) => n.level === leafLevel && !(n.lv.closed ?? []).includes(n.r[n.lv.status]))
  if (!open.length) return ''
  const today = localDate(ms, tzOf(state))
  const dated = open.filter((n) => n.lv.due && n.r[n.lv.due]).sort((a, b) => String(a.r[a.lv.due]).localeCompare(String(b.r[b.lv.due])))
  const next = dated[0]
  const soon = dated.filter((n) => daysTo(n.r[n.lv.due], today) <= 7).length
  return `- ${cfg.title ?? pkg}: ${open.length} open${soon ? `, ${soon} due within a week` : ''}${next ? `; next ${next.full} "${clip(next.r.title, 60)}" ${rel(daysTo(next.r[next.lv.due], today))}` : ''} (extension_brief name: '${pkg}')`
}
