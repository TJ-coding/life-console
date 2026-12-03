// An extension's brief for agents (MCP `extension_brief`): its records as the person sees them, not a raw dump.
// Extensions run no server code, so the extension describes its shape in its manifest (`brief`, see
// platform/plugins-sdk.md "Briefs for agents") and this file reads the planner document with it:
//
//   levels    a tree held by `partOf` links, root first, e.g. Project → Question → Experiment. Each level: type,
//             prefix (labels: the root RP-01, deeper levels prefix + their indices below the root, RQ1, EX1.2, as the
//             page numbers them, by `order` then creation), status / closed (what counts as done), due, log, fields
//             (field → the name the person knows it by), nest (1: a record may also sit under one of its own type,
//             one level deep, lettered: RQ1a under RQ1, and what hangs under it EX1a.1, so EX1.1 is plainly RQ1's
//             own; the level below may hang under either), also (a link, e.g.
//             'serves', from a record to more parents of the level above it: an experiment for RQ1 and RQ4).
//   results   records that hang under a level (partOf), e.g. figures and tables: caption, kind (numbered per parent
//             as "Figure 1", "Table 1"), rows (a table kept in the record), file, answers (the link that says a
//             result answers something), and the fields that hold the person's own label, the file's name, type,
//             size and sha256, and where it came from (source, commit, command).
//   flags     records worth a warning: `when` its fields match, and it has no `without.link` from `without.from`,
//             or (openKids) one of its own type under it is still open. `ask` ({ kidsWith, say }): when something
//             under it has `kidsWith` filled in (an experiment with an outcome), it's a question for the person, not
//             a fault: listed under "To confirm with the person" with that wording. More conditions, all optional:
//               when    { field: value or [values] }: '' matches an empty field (a claim with no CI)
//               unless  { field: [values] }: not when one of these (a limitation claim needs no evidence)
//               with / without  { link, from, dir, where, late }: a link `link` to it (dir 'in', the default) or
//                       from it ('out'), whose far end is `from` (a type 'lab.Evidence', or a whole extension 'lab'),
//                       matching `where` ({ field: [values] }; a field the far record lacks is read from what it is
//                       partOf, so a result has its experiment's outcome) and, with `late: 'due'`, whose due date is
//                       empty or after the root record's (an experiment that won't be done before the writing
//                       date). `with` lists the far records it found in the warning.
//               noKid   { type, where }: nothing of `type` (matching `where`) is directly partOf it
//               count   { type, where, max }: more of `type` (matching `where`) under it, at any depth, than its
//                       own field `max` says (main-text exhibits over the paper's budget)
//   goal      (a level) the field holding a strategy plan goal's no (e.g. 'P-W-ACL'): that goal's date is the record's
//             due date, read from the plan on the server, so it holds before any page opens. dueName: what the head
//             calls the date ('writing due').
//   head      (the root level) summary lines under each root at the top of the brief: { title, type, where } lists
//             those records (label and status, ⚑ when one needs attention); { title, type, by, values, max } counts
//             them by a field ('main 2 / 6 · appendix 0': max is the root's field holding the first value's budget).
//   show      (a level) fields shown on their own lines under each of its records in the tree (a paper's aim, gap)
//   open      the type whose open records the brief lists first (default: the deepest level with a status)
//   sides     records that hang straight under a root beside the next level, each kind with its own prefix,
//             numbered per root: a paper's gaps G1, G2 and questions Q1, Q2 beside its sections. Each: type, prefix,
//             title, status, closed, fields, show, tag (a field shown in brackets: [primary]), extra, watch. They
//             take labels, #ids, flags and links like the levels' records, and are drawn first under their root.
//   flags, more: with / without may be a list of conditions (with: all hold; without: none does); a condition's
//             via (a link) adds one step on the far side: dir 'out', n ─via→ x ─link→ far (a main claim that serves
//             a contribution that answers a question); dir 'in', far ─via→ x ─link→ n (the main claims behind the
//             contributions that answer a question); from '*' is any record. rootHas { type, where }: only when the
//             root has such a record under it (no "answers no question" before the paper has questions).
//             inOrder { type, link, dir, via, from, where }: on a root, its `type` records (sides, by order) must
//             reach their far records in the same order as the tree (questions answered in the order asked).
//   head, more: { title, field } prints the root's field ('Problem: …'); { title, type, list: true, links } lists
//             each of the root's records of `type` on its own line with its tag, status, its links ([{ name, link,
//             dir, via, from }], far records by label and status) and its warnings (⚠) or ✔; { title, type, within,
//             unused: { link, from } } lists the records of `type` under what the root links to by `within` (out)
//             that no `from` record of this root links to (the lab questions the paper doesn't use).
//
// Labels follow the order, so they change when items are reordered, moved or deleted. Every record also has a short
// id ('#k3f9', the shortest unique start of its id, at least 4 characters) that never changes. resolve takes either;
// given `seen` (what the caller was last shown: label → ref), it refuses a label that has moved to another record
// since, rather than act on the wrong one.
//
// Links between extensions (src/sdk/xlinks.js): an item's links to and from other extensions' records are shown with
// the far record live (its label, #id, title, status, outcome, caveat), so a paper's claim shows the lab result it
// rests on and the lab result shows that a paper cites it. A level's or the results' `watch` (fields) says what makes
// a link to it stale (a result's file hash, an experiment's outcome); the side that made the link sees stale and
// broken (deleted) links under "Needs attention".
//
// Pure functions: the planner document in, text out. Labels also work as refs in change_extension_data (resolve).
import { localDate } from './schedule.mjs'
import { isForeignType, nsOfType, changedSince, pinnedEnd } from '../src/sdk/xlinks.js'

const bad = (msg) => Object.assign(new Error(msg), { status: 400 })
const MAX_CONFIG = 12000
const byOrder = (a, b) => (Number(a.order) || 0) - (Number(b.order) || 0) || String(a.createdAt).localeCompare(String(b.createdAt))
const clip = (s, n) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t }
const pad = (n) => String(n).padStart(2, '0')
const isStr = (v) => typeof v === 'string' && v.length > 0 && v.length <= 60
/** 0 → a, 25 → z, 26 → aa: a nested record's letter (RQ1a). */
const letter = (k) => { let s = ''; for (let n = k + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(97 + ((n - 1) % 26)) + s; return s }

/** A level's fields as [field, name] pairs, in order: stored as pairs, or (briefs cleaned before) as an object. */
const pairs = (f) => (Array.isArray(f) ? f.filter((p) => Array.isArray(p) && p.length === 2) : Object.entries(f && typeof f === 'object' ? f : {}))

/** The fields a results config may name (each the record's field that holds it). */
const RESULT_KEYS = ['type', 'caption', 'kind', 'rows', 'file', 'answers', 'label', 'name', 'mime', 'size', 'sha256', 'source', 'commit', 'command', 'caveat']

/** A manifest's `brief`, cleaned for the registry: only the known keys and shapes; null if it isn't one. */
export function cleanBrief(b) {
  if (!b || typeof b !== 'object' || Array.isArray(b)) return null
  const fields = (f) => Object.fromEntries(pairs(f).filter(([k, v]) => isStr(k) && isStr(v)).slice(0, 30))
  // { field: value | [values] }: '' is a value here (an empty field)
  const match = (w, empty = true) => Object.fromEntries(Object.entries(w && typeof w === 'object' && !Array.isArray(w) ? w : {}).filter(([k]) => isStr(k)).slice(0, 6)
    .map(([k, v]) => [k, (Array.isArray(v) ? v : [v]).filter((x) => typeof x === 'string' && x.length <= 60 && (empty || x)).slice(0, 10)]).filter(([, v]) => v.length)
    .map(([k, v]) => [k, v.length === 1 ? v[0] : v]))
  const linkCond = (c) => (isStr(c?.link) && isStr(c?.from) ? {
    link: c.link, from: c.from, ...(c.dir === 'out' ? { dir: 'out' } : {}), ...(isStr(c.via) ? { via: c.via } : {}), ...(Object.keys(match(c.where)).length ? { where: match(c.where) } : {}), ...(isStr(c.late) ? { late: c.late } : {}),
  } : null)
  const level = (l) => ({
    type: l.type, prefix: isStr(l.prefix) ? l.prefix.slice(0, 6) : '#',
    ...(isStr(l.title) ? { title: l.title } : {}), ...(isStr(l.status) ? { status: l.status } : {}),
    ...(Array.isArray(l.closed) ? { closed: l.closed.filter(isStr).slice(0, 10) } : {}),
    // as [field, name] pairs: the registry keeps manifests as jsonb, which reorders an object's keys, and the order
    // says which fields matter most (the open list shows the first few that are filled in)
    ...(isStr(l.due) ? { due: l.due } : {}), ...(isStr(l.log) ? { log: l.log } : {}), fields: Object.entries(fields(l.fields)),
    ...(Number(l.nest) >= 1 ? { nest: 1 } : {}), ...(isStr(l.also) ? { also: l.also } : {}),
    ...(Array.isArray(l.extra) ? { extra: l.extra.filter(isStr).slice(0, 30) } : {}),
    ...(Array.isArray(l.watch) ? { watch: l.watch.filter(isStr).slice(0, 20) } : {}),
    ...(Array.isArray(l.show) ? { show: l.show.filter(isStr).slice(0, 6) } : {}),
    ...(isStr(l.goal) ? { goal: l.goal } : {}), ...(isStr(l.dueName) ? { dueName: l.dueName } : {}),
    ...(Array.isArray(l.head) ? { head: l.head.filter((h) => isStr(h?.title) && (isStr(h?.type) || isStr(h?.field))).slice(0, 8).map((h) => ({
      title: h.title, ...(isStr(h.type) ? { type: h.type } : {}), ...(isStr(h.by) ? { by: h.by, values: (Array.isArray(h.values) ? h.values : []).filter(isStr).slice(0, 6) } : {}),
      ...(isStr(h.max) ? { max: h.max } : {}), ...(h.where && typeof h.where === 'object' ? { where: Object.fromEntries(Object.entries(h.where).filter(([k]) => isStr(k)).slice(0, 4).map(([k, v]) => [k, (Array.isArray(v) ? v : [v]).filter((x) => typeof x === 'string' && x.length <= 60).slice(0, 10)])) } : {}),
      ...(isStr(h.field) ? { field: h.field } : {}), ...(h.list === true ? { list: true } : {}),
      ...(Array.isArray(h.links) ? { links: h.links.map((c) => (isStr(c?.name) ? { name: c.name, ...linkCond(c) } : null)).filter((c) => c?.link).slice(0, 4) } : {}),
      ...(isStr(h.within) && linkCond({ ...h.unused, from: h.unused?.from }) ? { within: h.within, unused: linkCond(h.unused) } : {}),
    })).filter((h) => h.field || h.type) } : {}),
    ...(isStr(l.tag) ? { tag: l.tag } : {}),
  })
  const levels = (Array.isArray(b.levels) ? b.levels : []).slice(0, 5).filter((l) => isStr(l?.type)).map(level)
  if (!levels.length) return null
  const sides = (Array.isArray(b.sides) ? b.sides : []).slice(0, 4).filter((l) => isStr(l?.type) && isStr(l?.prefix) && !levels.some((x) => x.type === l.type)).map((l) => { const x = level(l); delete x.head; delete x.nest; delete x.also; return x })
  delete levels[0].nest // the root level is never nested
  delete levels[0].also
  const r = b.results && typeof b.results === 'object' && isStr(b.results.type) ? b.results : null
  const results = r ? Object.fromEntries(RESULT_KEYS.filter((k) => isStr(r[k])).map((k) => [k, r[k]]).concat([['number', (Array.isArray(r.number) ? r.number : []).filter(isStr).slice(0, 5)]], Array.isArray(r.extra) ? [['extra', r.extra.filter(isStr).slice(0, 30)]] : [], Array.isArray(r.watch) ? [['watch', r.watch.filter(isStr).slice(0, 20)]] : [])) : null
  const conds = (c) => (Array.isArray(c) ? c.map(linkCond).filter(Boolean).slice(0, 3) : linkCond(c) ? [linkCond(c)] : [])
  const one = (a) => (a.length === 1 ? a[0] : a)
  const flags = (Array.isArray(b.flags) ? b.flags : []).slice(0, 30).filter((f) => isStr(f?.type) && typeof f?.say === 'string' && f.say.trim()).map((f) => ({
    type: f.type, say: f.say.slice(0, 160), when: match(f.when),
    ...(Object.keys(match(f.unless)).length ? { unless: match(f.unless) } : {}),
    ...(conds(f.with).length ? { with: one(conds(f.with)) } : {}),
    ...(conds(f.without).length ? { without: one(conds(f.without)) } : {}),
    ...(isStr(f.rootHas?.type) ? { rootHas: { type: f.rootHas.type, ...(Object.keys(match(f.rootHas.where)).length ? { where: match(f.rootHas.where) } : {}) } } : {}),
    ...(isStr(f.inOrder?.type) && linkCond(f.inOrder) ? { inOrder: { type: f.inOrder.type, ...linkCond(f.inOrder) } } : {}),
    ...(isStr(f.noKid?.type) ? { noKid: { type: f.noKid.type, ...(Object.keys(match(f.noKid.where)).length ? { where: match(f.noKid.where) } : {}) } } : {}),
    ...(isStr(f.count?.type) && isStr(f.count?.max) ? { count: { type: f.count.type, max: f.count.max, ...(Object.keys(match(f.count.where)).length ? { where: match(f.count.where) } : {}) } } : {}),
    ...(f.openKids === true ? { openKids: true } : {}),
    ...(isStr(f.ask?.kidsWith) && typeof f.ask?.say === 'string' && f.ask.say.trim() ? { ask: { kidsWith: f.ask.kidsWith, say: f.ask.say.slice(0, 160) } } : {}),
  }))
  const open = isStr(b.open) && levels.some((l) => l.type === b.open) ? { open: b.open } : {}
  const out = { ...(isStr(b.title) ? { title: b.title } : {}), levels, ...(sides.length ? { sides } : {}), ...(results ? { results } : {}), flags, ...open, ...(b.strict === true ? { strict: true } : {}) }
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
  const register = (key, full, ref) => {
    byLabel.set(full, ref)
    count.set(key, (count.get(key) ?? 0) + 1)
    byLabel.set(`${key}#${count.get(key)}`, ref)
  }
  /** One record as a node: its label from its path, then what's under it (its own type first, if nested). */
  const make = (r, level, p, i, root, parentRef, depth) => {
    const lv = cfg.levels[level]
    const label = level === 0 ? `${lv.prefix}-${pad(i + 1)}` : `${lv.prefix}${p.join('.')}`
    const node = { r, ref: refOf(r), level, lv, label, root: level === 0 ? null : root, parent: parentRef, depth }
    node.full = level === 0 ? label : `${root.label} ${label}`
    nodes.set(node.ref, node)
    register(label, node.full, node.ref)
    const top = level === 0 ? node : root
    const sub = level > 0 && depth < (lv.nest ?? 0)
      ? ents.filter((x) => x.type === lv.type && parentOf.get(refOf(x)) === node.ref).sort(byOrder).map((x, k) => make(x, level, [...p.slice(0, -1), `${p[p.length - 1]}${letter(k)}`], k, top, node.ref, depth + 1))
      : []
    node.kids = [...sub, ...(level === 0 ? sidesOf(node) : []), ...walk(level + 1, node.ref, p, top)]
    return node
  }
  /** A root's side records (a paper's gaps G1, questions Q1), numbered per root and kind. */
  const sidesOf = (root) => (cfg.sides ?? []).flatMap((lv) => ents.filter((x) => x.type === lv.type && parentOf.get(refOf(x)) === root.ref).sort(byOrder).map((r, i) => {
    const label = `${lv.prefix}${i + 1}`
    const node = { r, ref: refOf(r), level: -1, side: true, lv, label, root, parent: root.ref, depth: 0, kids: [], full: `${root.label} ${label}` }
    nodes.set(node.ref, node)
    register(label, node.full, node.ref)
    return node
  }))
  const walk = (level, parentRef, path, root) => {
    const lv = cfg.levels[level]
    if (!lv) return []
    const rows = ents.filter((r) => r.type === lv.type && (level === 0 ? true : parentOf.get(refOf(r)) === parentRef)).sort(byOrder)
    return rows.map((r, i) => make(r, level, level === 0 ? [] : [...path, i + 1], i, root, parentRef, 0))
  }
  roots.push(...walk(0, null, [], null))
  for (const [label, n] of count) if (n === 1) byLabel.set(label, byLabel.get(`${label}#1`))
  // more parents through the level's `also` link (an experiment that also serves RQ4): parent ref → [node]
  const also = new Map()
  for (const n of nodes.values()) {
    if (!n.lv.also) continue
    n.also = rels.filter((l) => l.s === n.ref && l.p === n.lv.also && nodes.get(l.o)?.level === n.level - 1 && l.o !== n.parent).map((l) => l.o)
    for (const o of n.also) also.set(o, [...(also.get(o) ?? []), n])
  }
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
      const x = { r, ref: refOf(r), kind, what: n ? `${kind[0].toUpperCase()}${kind.slice(1)} ${n}` : kind || 'result', parent: par }
      list.push(x)
      results.set(par, list)
      // 'RP-01 EX1.2 Figure 1', and 'EX1.2 Figure 1' when that's unique: a result's label works as a ref too
      if (n) { const pn = nodes.get(par); register(`${pn.label} ${x.what}`, `${pn.full} ${x.what}`, x.ref) }
    }
    for (const [label, c] of count) if (c === 1 && !byLabel.has(label)) byLabel.set(label, byLabel.get(`${label}#1`))
  }
  // short ids that never change: '#k3f9', the shortest unique start (≥ 4) of each record's id among these records
  const short = new Map() // ref → '#k3f9'
  const ids = [...nodes.values(), ...[...results.values()].flat()].map((x) => [x.ref, String(x.r.id)])
  for (const [ref, id] of ids) {
    let n = Math.min(4, id.length)
    while (n < id.length && ids.some(([r2, id2]) => r2 !== ref && id2.startsWith(id.slice(0, n)))) n++
    short.set(ref, `#${id.slice(0, n)}`)
    byLabel.set(`#${id.slice(0, n)}`, ref)
  }
  return { roots, nodes, byLabel, results, rels, also, short }
}

/** Every label the tree gives (full and short, not the '#' ids) → ref: what a caller is shown, to remember. */
export function labelsOf(t, refs = null) {
  const want = refs ? new Set(refs) : null
  return [...t.byLabel].filter(([k, ref]) => !k.includes('#') && (!want || want.has(ref)))
}

/** Records whose label changed between two trees of the same document: [{ ref, from, to, title }] (to '' if gone). */
export function renumbered(before, after) {
  const out = []
  const all = (t) => [...[...t.nodes.values()].map((n) => [n.ref, n.full, n.r]), ...[...t.results.values()].flat().map((x) => [x.ref, `${t.nodes.get(x.parent)?.full ?? ''} ${x.what}`.trim(), x.r])]
  const now = new Map(all(after).map(([ref, full]) => [ref, full]))
  for (const [ref, full, r] of all(before)) {
    const to = now.get(ref) ?? ''
    if (to && to !== full) out.push({ ref, from: full, to, title: r.title ?? r.name ?? '' })
  }
  return out
}

/**
 * A label ('EX1.2', 'RP-02 EX1.2') or short id ('#k3f9') to its `type/id`; anything that already looks like a ref
 * passes through. seen: label → ref as the caller was last shown them; a label that now names another record is
 * refused, saying where both went.
 */
export function resolve(state, cfg, ref, { seen = null } = {}) {
  const s = String(ref ?? '').trim()
  if (!cfg || /^[a-z0-9-]+\.[A-Za-z0-9_]+\/~?[A-Za-z0-9_-]+$/.test(s) || s.startsWith('$')) return s
  const t = treeOf(state, cfg)
  const key = s.replace(/\s+/g, ' ')
  if (key.startsWith('#')) {
    const hit = t.byLabel.get(key) ?? (() => {
      const ms = [...t.short.keys()].filter((r) => r.split('/')[1].startsWith(key.slice(1)))
      if (ms.length > 1) throw bad(`${key} fits more than one record: give more of its id`)
      return ms[0]
    })()
    if (!hit) throw bad(`There's no ${key}: extension_brief shows each item's #id.`)
    return hit
  }
  const hit = t.byLabel.get(key)
  const was = seen?.get(key)
  if (was && was !== hit) {
    const name = (r) => { const n = t.nodes.get(r); const x = n ? null : [...t.results.values()].flat().find((y) => y.ref === r); return n ? `"${clip(n.r.title, 60)}" (${t.short.get(r)})` : x ? `"${clip(x.r.title ?? x.r.name, 60)}" (${t.short.get(r)})` : '' }
    const now = labelOf(state, cfg, was, t)
    throw bad(`${key} has been renumbered since you were shown it: ${now ? `what you knew as ${key}, ${name(was)}, is now ${now}` : `what you knew as ${key} was deleted`}${hit ? `, and ${key} is now ${name(hit)}` : ''}. Nothing was changed. Use the current label or the #id (it never changes); extension_brief shows them.`)
  }
  if (hit) return hit
  const many = [...t.nodes.values()].filter((n) => n.label === s).map((n) => n.full)
  if (many.length > 1) throw bad(`${s} is in more than one project: say which, e.g. '${many[0]}' (${many.join(', ')})`)
  return s
}

/**
 * With `strict: true`, the fields each of the brief's types has (the level's status, due, log and fields, the results'
 * named fields, title, order and any `extra`): type → Set. change_extension_data refuses others, so a misspelt field
 * isn't kept where nothing reads it. null when the brief isn't strict (any field goes).
 */
export function knownFields(cfg) {
  if (!cfg?.strict) return null
  const out = new Map()
  for (const l of [...(cfg.levels ?? []), ...(cfg.sides ?? [])]) out.set(l.type, new Set(['title', 'order', l.status, l.due, l.log, ...pairs(l.fields).map(([k]) => k), ...(l.extra ?? [])].filter(Boolean)))
  const rc = cfg.results
  if (rc?.type) out.set(rc.type, new Set(['title', 'order', ...RESULT_KEYS.filter((k) => k !== 'type' && k !== 'answers' && isStr(rc[k])).map((k) => rc[k]), ...(rc.extra ?? [])]))
  return out
}

/** A record's label as the brief shows it ('RP-01 EX1.2', or 'RP-01 EX1.2 Figure 3' for a result); '' if none. */
export function labelOf(state, cfg, ref, t = treeOf(state, cfg)) {
  const n = t.nodes.get(ref)
  if (n) return n.full
  const x = [...t.results.values()].flat().find((y) => y.ref === ref)
  return x ? `${t.nodes.get(x.parent)?.full ?? ''} ${x.what}`.trim() : ''
}

/**
 * Links between this extension's records and other extensions' (either way), described with the far record live.
 * others: installed extensions [{ pkg, title, cfg }] (cfg: their brief, for labels; may be null).
 */
export function crossLinks(state, { pkg, others = [] }) {
  const ns = nsOfPkg(pkg)
  const ents = new Map((state?.entities ?? []).map((e) => [`${e.type}/${e.id}`, e]))
  const trees = new Map()
  const extOf = (type) => others.find((o) => nsOfPkg(o.pkg) === nsOfType(type))
  const treeFor = (o) => {
    if (!o?.cfg?.levels?.length) return null
    if (!trees.has(o.pkg)) trees.set(o.pkg, treeOf(state, o.cfg))
    return trees.get(o.pkg)
  }
  const typeOf = (ref) => ref.slice(0, ref.lastIndexOf('/'))
  /** 'lab EX1a.1 Figure 2 #e02e "JS by cutoff" (outcome supports; caveat: sample-based)' */
  const name = (ref) => {
    const rec = ents.get(ref)
    const o = extOf(typeOf(ref))
    const t = treeFor(o)
    const label = t ? labelOf(state, o.cfg, ref, t).replace(/^\S+-\d+ /, '') : ''
    const id = t?.short.get(ref) ?? ''
    if (!rec) return `${nsOfType(typeOf(ref))} ${ref} (not found)`
    const lv = o?.cfg?.levels?.find((l) => l.type === rec.type)
    const open = lv?.status && !(lv.closed ?? []).includes(rec[lv.status])
    const facts = [lv?.status && rec[lv.status] ? rec[lv.status] : '', open && lv?.due ? (rec[lv.due] ? `due ${String(rec[lv.due]).slice(0, 10)}` : 'no due date') : '', rec.outcome ? `outcome ${rec.outcome}` : '', rec.caveat ? `caveat: ${clip(rec.caveat, 80)}` : ''].filter(Boolean)
    return `${nsOfType(rec.type)} ${label || rec.type}${id ? ` ${id}` : ''} "${clip(rec.title ?? rec.name ?? rec.statement ?? rec.id, 70)}"${facts.length ? ` (${facts.join('; ')})` : ''}`
  }
  const watchOf = (ref) => {
    const o = extOf(typeOf(ref))
    const type = ents.get(ref)?.type
    return o?.cfg?.levels?.find((l) => l.type === type)?.watch ?? (o?.cfg?.results?.type === type ? o.cfg.results.watch : null) ?? null
  }
  /** One record's links to and from other extensions: [{ l, far, dir, mine, stale: [fields], broken, text }] */
  const links = (ref) => (state?.relations ?? []).filter((l) => (l.s === ref && isForeignType(typeOf(l.o), ns)) || (l.o === ref && isForeignType(typeOf(l.s), ns))).map((l) => {
    const far = l.s === ref ? l.o : l.s
    const dir = l.s === ref ? '→' : '←'
    const rec = ents.get(far)
    // the pin is of the end in another extension than the link's maker: the far record when this side made it,
    // this side's own record when the other side did ("changed since the paper linked it")
    const pinned = pinnedEnd(l, nsOfPkg(l.by))
    const stale = !l.broken && l.pin && ents.get(pinned) ? changedSince(l.pin, ents.get(pinned), watchOf(pinned)) : []
    const broken = l.broken || (!rec && l.by === pkg) ? (l.broken ?? { title: far, at: '' }) : null
    const mine = l.by === pkg
    const what = broken ? `${nsOfType(typeOf(far))} ${broken.type ? `${broken.type.split('.')[1]} ` : ''}"${broken.title}" [deleted${broken.at ? ` ${String(broken.at).slice(0, 10)}` : ''}, was #${far.split('/').pop().slice(0, 4)}]` : name(far)
    const note = l.note ? ` — note: "${clip(l.note, 200)}"` : ''
    return { l, far, dir, mine, stale, broken, text: `${l.p} ${dir} ${what}${note}${stale.length ? ` [stale: ${stale.join(', ')} changed since it was linked]` : ''}${mine ? '' : ` (linked by ${others.find((o) => o.pkg === l.by)?.title ?? l.by})`}` }
  })
  links.describe = name
  /** 'RQ2 "Richer DMD"' for another extension's record (its label without the root). */
  links.label = (ref) => { const o = extOf(typeOf(ref)); const t = treeFor(o); const l = t ? labelOf(state, o.cfg, ref, t).replace(/^\S+-\d+ /, '') : ''; const r = ents.get(ref); return `${l || t?.short.get(ref) || ref}${r ? ` "${clip(r.title ?? r.name ?? '', 50)}"` : ''}` }
  return links
}

/**
 * Another extension's record by its prefix and its own label or #id: 'lab:#e02e', 'lab:EX1.2 Figure 1',
 * 'tj-coding/lab:EX1.2', or a plain ref 'lab.Evidence/…' → { ref, pkg } (null when it isn't such a ref).
 * others: installed extensions [{ pkg, cfg }].
 */
export function resolveForeign(state, others, ref) {
  const m = /^([a-z0-9-]+(?:\/[a-z0-9-]+)?):(.+)$/.exec(String(ref ?? '').trim())
  if (!m) return null
  const o = others.find((x) => x.pkg === m[1] || nsOfPkg(x.pkg) === m[1])
  if (!o) throw bad(`${m[1]} isn't an installed extension: list_extensions shows what is`)
  const r = resolve(state, o.cfg, m[2])
  if (!/^[a-z0-9-]+\.[A-Za-z0-9_]+\/[A-Za-z0-9_-]+$/.test(r) || nsOfType(r.split('/')[0]) !== nsOfPkg(o.pkg)) throw bad(`There's no ${m[2]} in ${o.pkg}: its extension_brief shows the labels and #ids`)
  return { ref: r, pkg: o.pkg }
}
const nsOfPkg = (pkg) => String(pkg).split('/').pop().toLowerCase().replace(/[^a-z0-9-]/g, '-')

const tzOf = (state) => state?.settings?.timezone || 'UTC'
const daysTo = (date, today) => Math.round((Date.parse(`${String(date).slice(0, 10)}T00:00Z`) - Date.parse(`${today}T00:00Z`)) / 86400000)
const rel = (n) => (n < 0 ? `${-n}d late` : n === 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n}d`)

/** The brief: what's open and due, warnings, the tree; or one item in full (`item`: a label or ref). */
export function brief(state, { pkg, cfg, item = '', all = false, ms = Date.now(), seen = null, others = [] } = {}) {
  if (!cfg?.levels?.length) return `${pkg} has no brief: extension_data shows its records.`
  const today = localDate(ms, tzOf(state))
  const t = treeOf(state, cfg)
  if (!t.roots.length) return `${cfg.title ?? pkg}: nothing yet. ${cfg.levels.map((l) => l.type).join(' → ')} records go here (extension_data has the notes on how to add them).`
  const xl = crossLinks(state, { pkg, others })
  if (item) return detail(state, cfg, t, resolve(state, cfg, item, { seen }), today, xl)
  const isClosed = (n) => n.lv.status && (n.lv.closed ?? []).includes(n.r[n.lv.status])
  const dueOf = (n) => dueOfNode(state, n)
  const res = (n) => t.results.get(n.ref) ?? []
  const status = (n) => (n.lv.status && n.r[n.lv.status] ? String(n.r[n.lv.status]) : '')
  const lines = [`# ${cfg.title ?? pkg} (${pkg}): brief for ${today}`, '']

  // open work at the deepest level that has a status (experiments), soonest due first
  const leafLevel = focusLevel(cfg)
  if (leafLevel >= 0) {
    const open = [...t.nodes.values()].filter((n) => n.level === leafLevel && !isClosed(n))
      .sort((a, b) => (dueOf(a) || '9999').localeCompare(dueOf(b) || '9999') || a.full.localeCompare(b.full))
    const what = cfg.levels[leafLevel].title ?? 'items'
    lines.push(open.length ? `Open ${what}${cfg.levels[leafLevel].due ? ' (soonest due first)' : ''}:` : `No open ${what}.`)
    for (const n of open) {
      const d = dueOf(n)
      const path = ancestry(t, n).slice(0, -1).map((a) => `${a.label} ${clip(a.r.title, 60)}`).join(' › ')
      lines.push(`- ${n.full} ${clip(n.r.title, 90)}: ${[status(n), d ? `due ${d} (${rel(daysTo(d, today))})` : n.lv.due ? 'no due date' : '', res(n).length ? `${res(n).length} result${res(n).length === 1 ? '' : 's'}` : ''].filter(Boolean).join(', ')}`)
      lines.push(`    under ${path}${n.also?.length ? ` (also for ${n.also.map((o) => t.nodes.get(o).label).join(', ')})` : ''}`)
      const plan = pairs(n.lv.fields).filter(([k]) => n.r[k] && k !== n.lv.due).slice(0, 4).map(([k, name]) => `${name}: ${clip(n.r[k], 140)}`)
      if (plan.length) lines.push(`    ${plan.join(' · ')}`)
      const last = n.lv.log && Array.isArray(n.r[n.lv.log]) ? n.r[n.lv.log][0] : null
      if (last?.text) lines.push(`    last log ${String(last.at ?? '').slice(0, 10)}: ${clip(last.text, 140)}`)
    }
    lines.push('')
  }

  // warnings, and what to ask the person
  const warn = []
  const warned = new Set()
  const says = new Map() // ref → the warnings' wording (the head's story lines show them)
  const confirm = []
  const under = (n) => [...n.kids, ...(t.also.get(n.ref) ?? [])].flatMap((k) => [k, ...under(k)])
  const ents = new Map((state.entities ?? []).map((e) => [`${e.type}/${e.id}`, e]))
  const parentOf = new Map()
  for (const l of t.rels) if (l.p === 'partOf' && !parentOf.has(l.s)) parentOf.set(l.s, l.o)
  const get = (ref) => (ref ? ents.get(ref) : null)
  const whereOk = (r, w) => !w || Object.entries(w).every(([k, v]) => fits(r[k], v))
  const kidsOf = (ref) => (state.entities ?? []).filter((e) => parentOf.get(`${e.type}/${e.id}`) === ref)
  const below = (ref) => kidsOf(ref).flatMap((e) => [e, ...below(`${e.type}/${e.id}`)])
  // results take flags too (an exhibit with no lab result behind it): as nodes with nothing under them
  const resNodes = [...t.results.values()].flat().map((x) => ({ r: x.r, ref: x.ref, full: labelOf(state, cfg, x.ref, t), kids: [], root: t.nodes.get(x.parent)?.root ?? t.nodes.get(x.parent), lv: {} }))
  for (const f of cfg.flags ?? []) {
    for (const n of [...t.nodes.values(), ...resNodes]) {
      if (n.r.type !== f.type) continue
      if (!Object.entries(f.when ?? {}).every(([k, v]) => fits(n.r[k], v))) continue
      if (f.unless && Object.entries(f.unless).some(([k, v]) => fits(n.r[k], v))) continue
      const root = n.root ?? n
      const rootDue = dueOfNode(state, root)
      const far = (c) => farMatches(c, n, t.rels, get, (r) => parentOf.get(r), rootDue)
      const withs = f.with ? (Array.isArray(f.with) ? f.with : [f.with]).map(far) : []
      if (withs.some((x) => !x.length)) continue
      const found = [...new Set(withs.flat())]
      if (f.without && (Array.isArray(f.without) ? f.without : [f.without]).some((c) => far(c).length)) continue
      if (f.rootHas && !below(root.ref).some((e) => e.type === f.rootHas.type && whereOk(e, f.rootHas.where))) continue
      let order = ''
      if (f.inOrder) {
        // each record's first far record in tree order (questions → where their answers are told): must not go back
        const pos = new Map([...t.nodes.keys()].map((k, i) => [k, i]))
        const seq = [...t.nodes.values()].filter((k) => k.parent === n.ref && k.r.type === f.inOrder.type)
          .map((k) => ({ k, at: Math.min(...farMatches(f.inOrder, k, t.rels, get, (r) => parentOf.get(r), rootDue).map((x) => pos.get(x) ?? Infinity)) })).filter((x) => x.at < Infinity)
        const back = seq.findIndex((x, i) => i > 0 && x.at < seq[i - 1].at)
        if (back < 0) continue
        order = ` (${seq[back].k.label} comes before ${seq[back - 1].k.label})`
      }
      if (f.noKid && kidsOf(n.ref).some((e) => e.type === f.noKid.type && whereOk(e, f.noKid.where))) continue
      let over = ''
      if (f.count) {
        const max = Number(n.r[f.count.max])
        const c = below(n.ref).filter((e) => e.type === f.count.type && whereOk(e, f.count.where)).length
        if (!(max > 0) || c <= max) continue
        over = ` (${c} of ${max})`
      }
      if (f.openKids && !n.kids.some((k) => k.r.type === n.r.type && !isClosed(k))) continue
      if (f.ask && under(n).some((k) => k.r[f.ask.kidsWith] !== undefined && k.r[f.ask.kidsWith] !== '')) {
        const which = under(n).filter((k) => k.r[f.ask.kidsWith]).map((k) => `${k.label} ${k.r[f.ask.kidsWith]}`)
        confirm.push(`- ${n.full} ${t.short.get(n.ref)} ${clip(n.r.title, 90)}: ${f.ask.say} (${[...new Set(which)].join(', ')})`)
        continue
      }
      const which = found.length ? `: ${found.slice(0, 4).map((r) => xl.describe(r)).join('; ')}${found.length > 4 ? ` and ${found.length - 4} more` : ''}` : ''
      warned.add(n.ref)
      says.set(n.ref, [...(says.get(n.ref) ?? []), f.say])
      warn.push(`- ${n.full} ${t.short.get(n.ref)} ${clip(n.r.title, 90)}: ${f.say}${over}${order}${which}`)
    }
  }
  // links this extension made to other extensions' records that are stale or broken
  for (const n of [...t.nodes.values(), ...[...t.results.values()].flat().map((x) => ({ ref: x.ref, full: labelOf(state, cfg, x.ref, t), r: x.r }))]) {
    for (const x of xl(n.ref)) if (x.mine && (x.broken || x.stale.length)) { warned.add(n.ref); warn.push(`- ${n.full} ${t.short.get(n.ref)} ${clip(n.r.title ?? '', 60)}: ${x.broken ? 'a link to a deleted record' : 'a stale link'}: ${x.text}${x.stale.length ? ' (look at it, then link again to mark it checked)' : ` (remove it: { op: 'unlink', from, link, to } with the deleted record's #id, or { op: 'clear_broken', ref: '${t.short.get(n.ref)}' } for all of them)`}`) }
  }
  // the head: each open root's status and due date, and its summary lines, right under the title
  const head = []
  for (const r of t.roots) {
    const lv = r.lv
    if (!lv.status && !lv.due && !lv.goal && !lv.head) continue
    if (isClosed(r)) continue
    const d = dueOf(r)
    const g = lv.goal && r.r[lv.goal] && goalDate(state, r.r[lv.goal]) ? `, from ${r.r[lv.goal]}` : ''
    head.push(`${r.label} ${t.short.get(r.ref)} ${clip(r.r.title, 90)}: ${[status(r), d ? `${lv.dueName ?? 'due'} ${d} (${rel(daysTo(d, today))}${g})` : lv.due || lv.goal ? `no ${lv.dueName ?? 'due date'}` : ''].filter(Boolean).join(' · ')}`)
    const ents = state.entities ?? []
    const kids = new Map()
    for (const l of t.rels) if (l.p === 'partOf') kids.set(l.o, [...(kids.get(l.o) ?? []), l.s])
    const below = (ref) => (kids.get(ref) ?? []).flatMap((k) => [k, ...below(k)])
    const under = below(r.ref).map((ref) => ents.find((e) => `${e.type}/${e.id}` === ref)).filter(Boolean)
    for (const h of lv.head ?? []) {
      if (h.field) { head.push(`  ${h.title}: ${r.r[h.field] ? clip(r.r[h.field], 240) : 'not written yet'}`); continue }
      if (h.list) {
        const mine = r.kids.filter((k) => k.r.type === h.type)
        head.push(`  ${h.title}:${mine.length ? '' : ' none yet'}`)
        for (const k of mine) {
          const far = (c) => farMatches(c, k, t.rels, get, (x) => parentOf.get(x), dueOf(r)).map((x) => { const nn = t.nodes.get(x); return nn ? `${nn.label}${status(nn) ? ` ${status(nn)}` : ''}${warned.has(x) ? ' ⚑' : ''}` : xl.label(x) })
          const links = (h.links ?? []).map((c) => { const x = far(c); return x.length ? `${c.name} ${x.join(', ')}` : '' }).filter(Boolean)
          const w = says.get(k.ref) ?? []
          head.push(`    ${k.label} ${t.short.get(k.ref)}${k.lv.tag && k.r[k.lv.tag] ? ` [${k.r[k.lv.tag]}]` : ''} ${clip(k.r.title, 110)}${status(k) ? ` · ${status(k)}` : ''}${links.length ? ` · ${links.join(' · ')}` : ''}  ${w.length ? `⚠ ${w.join('; ')}` : '✔'}`)
        }
        continue
      }
      if (h.unused) {
        // what the root draws on (its lab project) that none of its records use (the lab questions not in this paper)
        const mine = r.kids.filter((k) => k.r.type === h.unused.from)
        if (!mine.length) continue
        const homes = t.rels.filter((l) => l.s === r.ref && l.p === h.within && !l.broken).map((l) => l.o)
        const used = new Set(t.rels.filter((l) => l.p === h.unused.link && mine.some((k) => k.ref === l.s)).map((l) => l.o))
        // one in use takes its own sub-records and the records it is part of with it (RQ1 used: RQ1a is in too)
        const up = (ref) => { const out = []; for (let x = parentOf.get(ref), i = 0; x && i < 6; x = parentOf.get(x), i++) out.push(x); return out }
        const inUse = (ref) => used.has(ref) || up(ref).some((x) => used.has(x)) || below(ref).some((x) => used.has(x))
        const pool = homes.flatMap((x) => below(x)).filter((ref) => ref.startsWith(`${h.type}/`) && !inUse(ref))
        head.push(`  ${h.title}: ${pool.map((x) => xl.label(x)).join(' · ') || 'none'}`)
        continue
      }
      const rows = under.filter((e) => e.type === h.type && Object.entries(h.where ?? {}).every(([k, v]) => fits(e[k], v)))
      if (h.by) {
        const vals = h.values?.length ? h.values : [...new Set(rows.map((e) => String(e[h.by] ?? '')))]
        const max = h.max && Number(r.r[h.max]) > 0 ? Number(r.r[h.max]) : 0
        head.push(`  ${h.title}: ${vals.map((v, i) => { const c = rows.filter((e) => String(e[h.by] ?? '') === v || (i === 0 && !e[h.by])).length; return `${v} ${c}${i === 0 && max ? ` / ${max}${c > max ? ' (over)' : ''}` : ''}` }).join(' · ')}`)
      } else {
        const named = rows.map((e) => t.nodes.get(`${e.type}/${e.id}`)).filter(Boolean)
        head.push(`  ${h.title}: ${named.map((k) => `${k.label} ${status(k) || ''}${warned.has(k.ref) ? ' ⚑' : ''}`.trim()).join(' · ') || 'none yet'}`)
      }
    }
  }
  if (head.length) lines.splice(2, 0, ...head, '')
  if (warn.length) lines.push('Needs attention:', ...warn, '')
  if (confirm.length) lines.push('To confirm with the person (not a fault; only they can say):', ...confirm, '')

  // the tree (closed items folded unless all)
  lines.push('All:')
  const draw = (n, depth) => {
    const ind = '  '.repeat(depth)
    const bits = [status(n), dueOf(n) && !isClosed(n) ? `due ${dueOf(n)}` : '']
    if (n.r.outcome) bits.push(`outcome ${n.r.outcome}`)
    if (isClosed(n) && n.r.results) bits.push(`found: ${clip(n.r.results, 140)}`)
    const rs = res(n)
    if (rs.length) bits.push(rs.map((x) => `${x.what}${x.r[cfg.results.caption] ? ` "${clip(x.r[cfg.results.caption], 50)}"` : ''}`).join(', '))
    if (n.also?.length) bits.push(`also for ${n.also.map((o) => t.nodes.get(o).label).join(', ')}`)
    if (n.level === 0 && pairs(n.lv.fields).some(([k]) => k === 'aim') && n.r.aim && !(n.lv.show ?? []).includes('aim')) bits.push(`aim: ${clip(n.r.aim, 120)}`)
    lines.push(`${ind}${n.label} ${t.short.get(n.ref)}${n.lv.tag && n.r[n.lv.tag] ? ` [${n.r[n.lv.tag]}]` : ''} ${clip(n.r.title, 100)}${bits.filter(Boolean).length ? ` (${bits.filter(Boolean).join('; ')})` : ''}`)
    for (const k of n.lv.show ?? []) if (n.r[k]) lines.push(`${ind}  ${pairs(n.lv.fields).find(([f]) => f === k)?.[1] ?? k}: ${clip(n.r[k], 200)}`)
    // closed items stay when they found something (context for what to do next); the rest fold away
    for (const x of [...xl(n.ref), ...rs.flatMap((r) => xl(r.ref).map((y) => ({ ...y, text: `${r.what}: ${y.text}` })))].slice(0, 8)) lines.push(`${ind}  ⇄ ${x.text}`)
    const kids = n.kids.filter((k) => all || k.level !== leafLevel || !isClosed(k) || k.kids.length || k.r.outcome || k.r.results || res(k).length)
    for (const k of kids) draw(k, depth + 1)
    const hidden = n.kids.length - kids.length
    if (hidden) lines.push(`${ind}  … ${hidden} closed with nothing recorded (all: true shows them)`)
    const extra = t.also.get(n.ref) ?? []
    if (extra.length) lines.push(`${ind}  ↳ also ${extra.map((k) => `${k.label} ${clip(k.r.title, 60)}${status(k) ? ` (${status(k)})` : ''}`).join('; ')}`)
  }
  for (const r of t.roots) draw(r, 0)
  lines.push('', `One item in full (plan, log, results, linked tasks): extension_brief with item, e.g. '${[...t.nodes.values()].find((n) => n.level === leafLevel)?.full ?? t.roots[0].label}'.`,
    'Labels work as refs in change_extension_data (e.g. { op: \'append\', ref: \'EX1.2\', field: \'log\', text: \'…\' }). They follow the order and change when',
    'items move; the #id after each label never changes: use it in notes you keep (e.g. \'#k3f9\', in place of a label anywhere).')
  return lines.join('\n')
}

/** A strategy plan goal's date (PSG or SIG, by its no, which is unique across plans): '' when there's none. */
const goalDate = (state, no) => {
  const want = String(no ?? '').trim().toLowerCase()
  if (!want) return ''
  for (const p of state?.plans ?? []) for (const g of [...(p.psgs ?? []), ...(p.sigs ?? [])]) if (String(g.no).toLowerCase() === want && g.timeBound) return String(g.timeBound).slice(0, 10)
  return ''
}
/** A node's due date: its plan goal's (lv.goal), else its own due field. */
const dueOfNode = (state, n) => {
  const g = n?.lv?.goal && n.r[n.lv.goal] ? goalDate(state, n.r[n.lv.goal]) : ''
  return g || (n?.lv?.due && n.r[n.lv.due] ? String(n.r[n.lv.due]).slice(0, 10) : '')
}

/** The level whose open records the brief lists first: `open`, else the deepest with a status that closes. */
const focusLevel = (cfg) => {
  const i = cfg.open ? cfg.levels.findIndex((l) => l.type === cfg.open) : -1
  return i >= 0 && cfg.levels[i].status ? i : Math.max(...cfg.levels.map((l, j) => (l.status && l.closed ? j : -1)))
}

/** Does a value match a flag's { field: value | [values] } ('' = empty)? */
const fits = (v, want) => (Array.isArray(want) ? want : [want]).includes(String(v ?? ''))

/**
 * A flag's link condition on node n: the far records of its links that fit (type or extension, where, late).
 * get(ref) → record; parentOf(ref) → the ref it is partOf (a field the far record lacks is read from there).
 */
function farMatches(c, n, rels, get, parentOf, rootDue) {
  const want = (type) => c.from === '*' || type === c.from || type.startsWith(`${c.from}.`)
  const live = rels.filter((l) => !l.broken)
  // the far ends of `link` from (or to) these refs; with via, one more step on the far side of the chain
  let far
  if (c.dir === 'out') {
    const from = [n.ref, ...(c.via ? live.filter((l) => l.p === c.via && l.s === n.ref).map((l) => l.o) : [])]
    far = live.filter((l) => l.p === c.link && from.includes(l.s)).map((l) => l.o)
  } else {
    const near = live.filter((l) => l.p === c.link && l.o === n.ref).map((l) => l.s)
    far = [...near, ...(c.via ? live.filter((l) => l.p === c.via && near.includes(l.o)).map((l) => l.s) : [])]
  }
  const out = []
  for (const ref of new Set(far)) {
    if (!want(ref.slice(0, ref.lastIndexOf('/')))) continue
    const rec = get(ref)
    if (!rec) continue
    const val = (k) => (rec[k] !== undefined && rec[k] !== '' ? rec[k] : get(parentOf(ref))?.[k])
    if (c.where && !Object.entries(c.where).every(([k, v]) => fits(val(k), v))) continue
    if (c.late) { const d = String(val(c.late) ?? '').slice(0, 10); if (!rootDue || (d && d <= rootDue)) continue }
    out.push(ref)
  }
  return out
}

function ancestry(t, n) {
  const out = [n]
  while (out[0].parent && t.nodes.has(out[0].parent)) out.unshift(t.nodes.get(out[0].parent))
  return out
}

function detail(state, cfg, t, ref, today, xl = () => []) {
  const n = t.nodes.get(ref)
  const rc = cfg.results
  if (!n) {
    const r = [...t.results.values()].flat().find((x) => x.ref === ref)
    if (r) return [...resultLines(state, cfg, t, r, true), ...xl(r.ref).map((x) => `    ⇄ ${x.text}`)].join('\n')
    throw bad(`There's no ${ref}: the brief lists the labels.`)
  }
  const lines = [`# ${n.full} ${n.r.title}`, `ref ${n.ref} (${t.short.get(n.ref)}, never changes)`]
  for (const a of ancestry(t, n).slice(0, -1)) {
    const extra = pairs(a.lv.fields).filter(([k]) => a.r[k]).slice(0, 3).map(([k, name]) => `${name}: ${clip(a.r[k], 200)}`)
    lines.push(`in ${a.label} ${a.r.title}${extra.length ? ` (${extra.join('; ')})` : ''}`)
  }
  if (n.also?.length) lines.push(`also for ${n.also.map((o) => `${t.nodes.get(o).label} ${t.nodes.get(o).r.title}`).join('; ')}`)
  lines.push('')
  if (n.lv.status && n.r[n.lv.status]) lines.push(`status: ${n.r[n.lv.status]}`)
  if (dueOfNode(state, n)) lines.push(`${n.lv.dueName ?? 'due'}: ${dueOfNode(state, n)} (${rel(daysTo(dueOfNode(state, n), today))}${n.lv.goal && n.r[n.lv.goal] && goalDate(state, n.r[n.lv.goal]) ? `, from the plan goal ${n.r[n.lv.goal]}` : ''})`)
  for (const [k, name] of pairs(n.lv.fields)) if (k !== n.lv.due && n.r[k] !== undefined && n.r[k] !== '') lines.push(`${name}: ${typeof n.r[k] === 'string' ? n.r[k] : JSON.stringify(n.r[k])}`)
  const empty = pairs(n.lv.fields).filter(([k]) => n.r[k] === undefined || n.r[k] === '').map(([, name]) => name)
  if (empty.length) lines.push(`(not filled in: ${empty.join(', ')})`)
  const rs = t.results.get(n.ref) ?? []
  if (rs.length) { lines.push('', 'Results:'); for (const r of rs) lines.push(...resultLines(state, cfg, t, r, false)) }
  const cross = [...xl(n.ref), ...rs.flatMap((r) => xl(r.ref).map((y) => ({ ...y, text: `${r.what}: ${y.text}` })))]
  if (cross.length) { lines.push('', 'Links with other extensions:'); for (const x of cross) lines.push(`- ${x.text}`) }
  const fromOthers = t.also.get(n.ref) ?? []
  if (n.kids.length || fromOthers.length) {
    lines.push('', 'Under it:')
    for (const k of [...n.kids, ...fromOthers]) {
      const st = k.lv.status ? k.r[k.lv.status] : ''
      const sum = [st, k.r.outcome ? `outcome ${k.r.outcome}` : '', k.r.results ? `found: ${clip(k.r.results, 160)}` : '', (t.results.get(k.ref) ?? []).map((x) => x.what).join(', ')].filter(Boolean).join('; ')
      lines.push(`- ${k.label} ${t.short.get(k.ref)} ${clip(k.r.title, 100)}${sum ? ` (${sum})` : ''}${k.parent !== n.ref ? ` [from ${t.nodes.get(k.parent)?.label}, also for this]` : ''}`)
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
  if (log.length) { lines.push('', `Log (newest first${log.length > 15 ? `, 15 of ${log.length}` : ''}):`); for (const e of log.slice(0, 15)) lines.push(`- ${String(e.at ?? '').slice(0, 16).replace('T', ' ')} ${e.text}${e.id ? ` [${e.id}]` : ''}`) }
  if (log.length) lines.push(`(to fix an entry: { op: 'edit_entry', ref: '${t.short.get(n.ref)}', field: '${n.lv.log}', id: '<the [id]>', at: 'YYYY-MM-DD', text?: '…' }, or delete_entry)`)
  return lines.join('\n')
}

function resultLines(state, cfg, t, x, full) {
  const rc = cfg.results
  const r = x.r
  const answers = rc.answers ? t.rels.filter((l) => l.s === x.ref && l.p === rc.answers).map((l) => t.nodes.get(l.o)?.label).filter(Boolean) : []
  const f = (k) => (rc[k] && r[rc[k]] !== undefined && r[rc[k]] !== '' ? r[rc[k]] : null)
  const fileBits = f('file') ? [`file ${f('file')}${f('name') ? ` ${f('name')}` : ''}`, f('size') ? `${f('size')} bytes` : '', full && f('sha256') ? `sha256 ${f('sha256')}` : ''].filter(Boolean).join(', ') : ''
  // a label the page made from the caption says nothing new; one given by hand ('Table 35.1') is shown as given
  const auto = (v) => String(v ?? '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48)
  const own = f('label') && f('label') !== auto(f('caption')) && f('label') !== auto(f('name')?.replace(/\.[^.]+$/, '')) ? f('label') : ''
  const head = `- ${x.what} ${t.short.get(x.ref)}${own ? ` [${own}]` : ''}${f('caption') ? `: ${f('caption')}` : ''} (ref ${x.ref}${fileBits ? `, ${fileBits}` : ''}${answers.length ? `, answers ${answers.join(', ')}` : ''})`
  const out = [head]
  if (f('caveat')) out.push(`    caveat: ${clip(f('caveat'), full ? 400 : 160)}`)
  const from = [f('source'), f('commit') ? `@ ${f('commit')}` : '', f('command') ? `by \`${clip(f('command'), full ? 400 : 120)}\`` : ''].filter(Boolean).join(' ')
  if (from) out.push(`    from ${from}`)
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
  const leafLevel = focusLevel(cfg)
  if (leafLevel < 0) return ''
  const open = [...t.nodes.values()].filter((n) => n.level === leafLevel && !(n.lv.closed ?? []).includes(n.r[n.lv.status]))
  if (!open.length) return ''
  const today = localDate(ms, tzOf(state))
  const dated = open.filter((n) => n.lv.due && n.r[n.lv.due]).sort((a, b) => String(a.r[a.lv.due]).localeCompare(String(b.r[b.lv.due])))
  const next = dated[0]
  const soon = dated.filter((n) => daysTo(n.r[n.lv.due], today) <= 7).length
  return `- ${cfg.title ?? pkg}: ${open.length} open${soon ? `, ${soon} due within a week` : ''}${next ? `; next ${next.full} "${clip(next.r.title, 60)}" ${rel(daysTo(next.r[next.lv.due], today))}` : ''} (extension_brief name: '${pkg}')`
}
