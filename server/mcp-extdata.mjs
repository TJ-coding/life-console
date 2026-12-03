// An extension's own records for Claude over MCP (server/mcp.mjs): read and change what one installed extension
// keeps in the planner (state.entities of its types, '<ns>.Thing'), the way the extension itself would through
// lc.data (src/sdk/data.js). Same permission as the planner tools (the 'planner' scope): it is planner data.
// Pure functions on the planner document; edits run inside planner.save's lock, so devices pick them up.
// Rules, as for the extension: only that extension's types; id, type, by and createdAt never change; a record is
// deleted only if that extension made it. Core records (tasks, deadlines…) stay with the planner tools.
import { randomBytes } from 'node:crypto'
import { LINKS } from '../src/sdk/vocabulary.js'
import { isForeignType, pinOf, brokenOf, survivorOf } from '../src/sdk/xlinks.js'

const bad = (msg) => Object.assign(new Error(msg), { status: 400 })
const LOCKED = new Set(['id', 'type', 'by', 'createdAt', 'updatedAt', 'ref'])
const MAX_FIELDS_BYTES = 64 * 1024
const MAX_CHANGES = 100
const randomId = (n = 12) => { const a = 'abcdefghijklmnopqrstuvwxyz0123456789'; return [...randomBytes(n)].map((b) => a[b % a.length]).join('') }
const clone = (v) => JSON.parse(JSON.stringify(v))

/** The namespace of an extension's types: 'tj-coding/nisa' → 'nisa' (as src/sdk/manifest.js nsOfPkg). */
export const nsOfPkg = (pkg) => String(pkg).split('/').pop().toLowerCase().replace(/[^a-z0-9-]/g, '-')
const mine = (ns) => (r) => typeof r?.type === 'string' && r.type.startsWith(`${ns}.`)
const show = (r) => { const { by, createdAt, updatedAt, id, type, ...f } = r; return `${type}/${id} ${JSON.stringify(f)}` }
/** Planner records a link may point at, by their usual ids: core.Todo/T-12, core.Deadline/D-3, core.Plan/SP-01. */
const CORE_STORES = { 'core.Todo': 'todos', 'core.Deadline': 'deadlines', 'core.Plan': 'plans' }
/** A record's links, as `p→o` (from it) and `p←s` (to it), with core records named by their usual id where known. */
function linksLine(state, ref) {
  const name = (r) => {
    const m = /^(core\.[A-Za-z]+)\/~(.+)$/.exec(r)
    const hit = m && (state[CORE_STORES[m[1]]] ?? []).find((x) => x.uid === m[2])
    return hit ? `${m[1]}/${hit.id}` : r
  }
  const out = (state.relations ?? []).filter((l) => l.s === ref).map((l) => `${l.p}→${name(l.o)}`)
  const inn = (state.relations ?? []).filter((l) => l.o === ref).map((l) => `${l.p}←${name(l.s)}`)
  return out.length || inn.length ? `  links: ${[...out, ...inn].join(', ')}` : ''
}

/** A backdated entry's time: YYYY-MM-DD (noon UTC, so it stays on that day anywhere), or an ISO date-time. */
function whenOf(v, now) {
  const s = String(v).trim()
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(s) ? `${s}T12:00:00.000Z` : s
  const ms = Date.parse(iso)
  if (!/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/.test(s) || Number.isNaN(ms)) throw bad(`at must be YYYY-MM-DD or an ISO time like 2026-11-30T14:00:00Z, got ${v}`)
  if (ms > Date.parse(now) + 5 * 60000) throw bad(`at ${s} is in the future: a log says what happened`)
  return new Date(ms).toISOString()
}

/** The extension's records, one per line: `<type>/<id> {fields}`; `type` narrows to one ('Package' or 'nisa.Package'). */
export function listData(state, { pkg, type, limit = 200 } = {}) {
  const ns = nsOfPkg(pkg)
  const want = type ? (String(type).includes('.') ? String(type) : `${ns}.${type}`) : null
  if (want && !want.startsWith(`${ns}.`)) throw bad(`${pkg} keeps only ${ns}.* types`)
  const rows = (state?.entities ?? []).filter(mine(ns)).filter((r) => !want || r.type === want)
  if (!rows.length) return want ? `No ${want} records.` : `${pkg} has no records in this planner yet.`
  const n = Math.min(Math.max(Number(limit) || 200, 1), 1000)
  const counts = {}
  for (const r of rows) counts[r.type] = (counts[r.type] ?? 0) + 1
  return [
    `${rows.length} record${rows.length === 1 ? '' : 's'} (${Object.entries(counts).map(([t, c]) => `${t} ${c}`).join(', ')})${rows.length > n ? `, first ${n}` : ''}:`,
    ...rows.slice(0, n).map((r) => show(r) + linksLine(state, `${r.type}/${r.id}`)),
  ].join('\n')
}

const fieldsOf = (f) => {
  if (f == null) return {}
  if (typeof f !== 'object' || Array.isArray(f)) throw bad('fields must be an object')
  if (JSON.stringify(f).length > MAX_FIELDS_BYTES) throw bad(`fields are larger than ${MAX_FIELDS_BYTES / 1024} KB`)
  const out = {}
  for (const [k, v] of Object.entries(f)) if (!LOCKED.has(k)) out[k] = clone(v)
  return out
}

/**
 * Apply changes to the extension's records, all or none. Mutates `state`; returns one line per change.
 * Each change: { op: 'create', type, fields } · { op: 'update', ref, fields } (merged; a null value removes the field)
 * · { op: 'delete', ref } · { op: 'link' | 'unlink', from, link, to } (one end its own record; `to` may be a planner
 * record by its usual id: core.Todo/T-12, core.Deadline/D-3, core.Plan/SP-01). A create may say `as: 'q1'`; later
 * changes in the same call refer to it as `$q1`. { op: 'append', ref, field, text, at? } adds a dated entry
 * ({ id, at, text }) to a list field (a log), kept newest first: `at` (YYYY-MM-DD or an ISO time, not in the
 * future) backdates it. { op: 'edit_entry', ref, field, id, at?, text? } fixes one entry's time or text (its id as
 * extension_brief shows it), { op: 'delete_entry', ref, field, id } takes it out. `resolve` turns brief labels (EX1.2)
 * and short ids (#k3f9) into refs. reads: namespaces of other extensions it declared it reads: a link's other end may be
 * one of their records (never changed; the link keeps a pin of it, and linking again re-pins it). A record another
 * extension links to isn't deleted without `force: true` (then those links stay, marked broken); describe(ref) names
 * such records in the refusal. `known` (type → Set of fields, from a strict brief) refuses fields a type doesn't have. `created`, if given, collects
 * { ref, as } for each record made. `alias` ($names made with as) may be shared by several calls on one document
 * (one change_extension_data acting in more than one extension).
 *
 * A link may carry a short note ({ op: 'link', …, note: 'why' }; linking again with a note replaces it, null clears
 * it). A link whose far end was deleted (broken) is unlinked by that record's old ref, id or #id, or all of a
 * record's broken links at once: { op: 'clear_broken', ref }.
 */
export function changeData(state, { pkg, changes, resolve = (r) => r, created = [], known = null, reads = new Set(), describe = (r) => r, alias = {}, links = [] }, now = new Date().toISOString()) {
  const ns = nsOfPkg(pkg)
  // the standard links, and those installed extensions declare ('paper.answers'); this extension's own by short name
  const linkOf = (p) => (LINKS[p] || links.includes(p) ? p : links.includes(`${ns}.${p}`) ? `${ns}.${p}` : p)
  const isLink = (p) => !!LINKS[p] || links.includes(p)
  if (!Array.isArray(changes) || !changes.length) throw bad('changes must be a non-empty list')
  if (changes.length > MAX_CHANGES) throw bad(`at most ${MAX_CHANGES} changes at once`)
  const work = clone(state.entities ?? [])
  const lines = []
  const relations = clone(state.relations ?? [])
  const deref = (ref) => {
    const r = String(ref ?? '').trim()
    if (!r.startsWith('$')) return resolve(r)
    if (!alias[r.slice(1)]) throw bad(`${r}: no record made with as: '${r.slice(1)}' earlier in this call`)
    return alias[r.slice(1)]
  }
  /** A link end: one of this extension's records (`type/id`), or a planner record given its stable `~uid` ref. */
  const end = (ref) => {
    const r = deref(ref)
    const core = /^(core\.[A-Za-z]+)\/(~?)(.+)$/.exec(r)
    if (core) {
      const store = CORE_STORES[core[1]]
      if (!store) throw bad(`Links to ${core[1]} records aren't possible from here (only ${Object.keys(CORE_STORES).join(', ')})`)
      const rec = (state[store] ?? []).find((x) => (core[2] ? x.uid === core[3] : String(x.id) === core[3]))
      if (!rec) throw bad(`There's no record ${r}.`)
      if (!rec.uid) rec.uid = randomId(12)
      return { ref: `${core[1]}/~${rec.uid}`, own: false }
    }
    // another extension's record, one it declared it reads: linkable, never changed
    const m = /^([a-z0-9-]+)\.[A-Za-z0-9_]+\/([A-Za-z0-9_-]+)$/.exec(r)
    if (m && isForeignType(r.split('/')[0], ns)) {
      if (!reads.has(m[1])) throw bad(`${r} belongs to another extension (${m[1]}): ${pkg} must declare it in its manifest's says.reads to link to it`)
      const rec = work.find((x) => `${x.type}/${x.id}` === r)
      if (!rec) throw bad(`There's no record ${r}.`)
      return { ref: r, own: false, rec }
    }
    const i = find(r)
    return { ref: `${work[i].type}/${work[i].id}`, own: true }
  }
  const find = (ref) => {
    ref = deref(ref)
    const m = /^([a-z0-9-]+\.[A-Za-z0-9_]+)\/([A-Za-z0-9_-]+)$/.exec(String(ref ?? ''))
    if (!m) throw bad(`ref must look like ${ns}.Thing/<id>, got ${ref}`)
    if (!m[1].startsWith(`${ns}.`)) throw bad(`${ref} isn't one of ${pkg}'s records`)
    const i = work.findIndex((r) => r.type === m[1] && String(r.id) === m[2])
    if (i < 0) throw bad(`There's no record ${ref}.`)
    return i
  }
  /** A brief that lists its types' fields (strict) refuses others; null clears any field, so a stray one can go. */
  const check = (type, f) => {
    const ok = known?.get(type)
    if (!ok) return
    const bad1 = Object.keys(f).filter((k) => f[k] !== null && !ok.has(k))
    if (bad1.length) throw bad(`${bad1.join(', ')} ${bad1.length === 1 ? "isn't a field" : "aren't fields"} of ${type}, so nothing was changed. Its fields: ${[...ok].join(', ')}.`)
  }
  /**
   * An unlink whose one end can't be found any more (deleted): { live: the other end's ref, token: what was given
   * for the dead one, without any 'lab:' prefix }; null when both ends resolve (an ordinary unlink).
   */
  const deadEnd = (c) => {
    const tryEnd = (r) => { try { return end(r).ref } catch { return null } }
    const a = tryEnd(c.from), b = tryEnd(c.to)
    if (a && b) return null
    if (!a && !b) return null
    const raw = String((a ? c.to : c.from) ?? '').trim().replace(/^[a-z0-9-]+(?:\/[a-z0-9-]+)?:(?=#|[a-z0-9-]+\.)/, '')
    return raw ? { live: a ?? b, token: raw } : null
  }
  for (const c0 of changes) {
    const c = c0 && typeof c0.link === 'string' ? { ...c0, link: linkOf(c0.link.trim()) } : c0
    const op = c?.op
    if (op === 'create') {
      const type = String(c.type ?? '').includes('.') ? String(c.type) : `${ns}.${c.type ?? ''}`
      if (!/^[a-z0-9-]+\.[A-Za-z0-9_]+$/.test(type) || !type.startsWith(`${ns}.`)) throw bad(`${pkg} can only create ${ns}.* records, not ${c.type}`)
      check(type, fieldsOf(c.fields))
      const rec = { ...fieldsOf(c.fields), id: randomId(), type, by: pkg, createdAt: now, updatedAt: now }
      work.push(rec)
      if (c.as) alias[String(c.as)] = `${type}/${rec.id}`
      created.push({ ref: `${type}/${rec.id}`, as: c.as ? String(c.as) : null })
      lines.push(`Created ${show(rec)}${c.as ? ` (as $${c.as})` : ''}`)
    } else if (op === 'update') {
      const i = find(c.ref)
      const f = fieldsOf(c.fields)
      if (!Object.keys(f).length) throw bad(`Give at least one field to change on ${c.ref}.`)
      const rec = work[i]
      check(rec.type, f)
      for (const [k, v] of Object.entries(f)) { if (v === null) delete rec[k]; else rec[k] = v }
      rec.updatedAt = now
      lines.push(`Changed ${show(rec)}`)
    } else if (op === 'delete') {
      const i = find(c.ref)
      if (work[i].by !== pkg) throw bad(`${c.ref} was made by ${work[i].by}, not ${pkg}: it can't be deleted from here`)
      const ref = `${work[i].type}/${work[i].id}`
      // links with other extensions' records (either way) that aren't broken already
      const typeOfRef = (r) => r.slice(0, r.lastIndexOf('/'))
      const cited = relations.filter((l) => !l.broken && ((l.o === ref && isForeignType(typeOfRef(l.s), ns)) || (l.s === ref && isForeignType(typeOfRef(l.o), ns))))
      if (cited.length && c.force !== true) throw bad(`${c.ref} is linked from another extension: ${cited.map((l) => `${describe(l.s === ref ? l.o : l.s)} (${l.p})`).join('; ')}. Nothing was deleted. Ask the person; with force: true it goes and those links stay, marked broken.`)
      for (const l of cited) l.broken = brokenOf(work[i], now, l.s === ref ? 's' : 'o')
      work.splice(i, 1)
      lines.push(`Deleted ${c.ref}${cited.length ? ` (${cited.length} link${cited.length === 1 ? '' : 's'} from other extensions kept, marked broken)` : ''}`)
    } else if (op === 'append') {
      const i = find(c.ref)
      const field = String(c.field ?? '')
      if (!/^[A-Za-z_][A-Za-z0-9_]{0,40}$/.test(field) || LOCKED.has(field)) throw bad(`field must be a field name, got ${c.field}`)
      const text = String(c.text ?? '').trim().slice(0, 2000)
      if (!text) throw bad('Give the text to append.')
      const rec = work[i]
      if (rec[field] !== undefined && !Array.isArray(rec[field])) throw bad(`${c.ref}'s ${field} isn't a list`)
      const at = c.at == null || c.at === '' ? now : whenOf(c.at, now)
      const list = [{ id: randomId(8), at, text }, ...(rec[field] ?? [])]
      // newest first; a backdated entry goes where its time puts it (entries without a time stay where they are)
      if (at !== now) list.sort((a, b) => String(b?.at ?? '').localeCompare(String(a?.at ?? '')))
      rec[field] = list.slice(0, 300)
      rec.updatedAt = now
      lines.push(`Appended to ${rec.type}/${rec.id} ${field}${at !== now ? ` (at ${at})` : ''} [${list.find((e) => e.text === text && e.at === at)?.id ?? ''}]: ${text.slice(0, 80)}`)
    } else if (op === 'edit_entry' || op === 'delete_entry') {
      const i = find(c.ref)
      const field = String(c.field ?? '')
      const rec = work[i]
      if (!Array.isArray(rec[field])) throw bad(`${c.ref} has no list ${c.field || '(give field, e.g. log)'}`)
      const k = rec[field].findIndex((e) => e && String(e.id) === String(c.id ?? ''))
      if (k < 0) throw bad(`${c.ref}'s ${field} has no entry ${c.id ?? '(give id)'}: extension_brief with item shows each entry's [id]`)
      const list = rec[field].slice()
      if (op === 'delete_entry') {
        list.splice(k, 1)
        lines.push(`Took entry ${c.id} out of ${rec.type}/${rec.id} ${field}`)
      } else {
        const e = { ...list[k] }
        if (c.text != null) { const tx = String(c.text).trim().slice(0, 2000); if (!tx) throw bad('text: give the new text, or leave it out'); e.text = tx }
        if (c.at != null && c.at !== '') e.at = whenOf(c.at, now)
        if (c.text == null && (c.at == null || c.at === '')) throw bad('edit_entry: give at (YYYY-MM-DD or an ISO time) or text')
        list[k] = e
        list.sort((a, b) => String(b?.at ?? '').localeCompare(String(a?.at ?? '')))
        lines.push(`Changed entry ${c.id} of ${rec.type}/${rec.id} ${field}: ${String(e.at).slice(0, 16)} ${String(e.text).slice(0, 80)}`)
      }
      rec[field] = list
      rec.updatedAt = now
    } else if (op === 'clear_broken') {
      const ref = `${work[find(c.ref)].type}/${work[find(c.ref)].id}`
      const before = relations.length
      for (let i = relations.length - 1; i >= 0; i--) if (relations[i].broken && survivorOf(relations[i]) === ref) relations.splice(i, 1)
      lines.push(before > relations.length ? `Removed ${before - relations.length} link${before - relations.length === 1 ? '' : 's'} to deleted records from ${c.ref}` : `${c.ref} has no links to deleted records`)
    } else if (op === 'unlink' && isLink(c.link) && deadEnd(c)) {
      // one end was deleted: the link is broken, and that end is given by its old ref, id or #id
      const { live, token } = deadEnd(c)
      const before = relations.length
      for (let i = relations.length - 1; i >= 0; i--) {
        const l = relations[i]
        if (!l.broken || l.p !== c.link || survivorOf(l) !== live) continue
        const dead = l.broken.end === 's' ? l.s : l.o
        if (dead === token || dead.split('/').pop().startsWith(token.replace(/^#/, ''))) relations.splice(i, 1)
      }
      lines.push(relations.length < before ? `Unlinked the broken link ${c.from} ${c.link} ${c.to}` : `No broken link ${c.from} ${c.link} ${c.to}`)
    } else if (op === 'link' || op === 'unlink') {
      if (!isLink(c.link)) throw bad(`link must be one of ${[...Object.keys(LINKS), ...links].join(', ')}, got ${c.link}`)
      const a = end(c.from), b = end(c.to)
      if (!a.own && !b.own) throw bad(`One end of a link must be one of ${pkg}'s records`)
      const same = (l) => l.s === a.ref && l.p === c.link && l.o === b.ref
      if (op === 'link') {
        // a link to another extension's record pins it (stale once it changes); linking again re-pins it
        const far = a.rec ?? b.rec
        const pin = far ? pinOf(far) : null
        const had = relations.find(same)
        const note = c.note === null ? null : c.note !== undefined ? String(c.note).replace(/\s+/g, ' ').trim().slice(0, 200) : undefined
        if (!had) relations.push({ id: randomId(12), s: a.ref, p: c.link, o: b.ref, by: pkg, at: now, ...(pin ? { pin } : {}), ...(note ? { note } : {}) })
        else {
          if (pin) { had.pin = pin; delete had.broken }
          if (note) had.note = note
          else if (note === null || note === '') delete had.note
        }
        lines.push(`${had && pin ? 'Re-pinned (checked since)' : had && note !== undefined ? 'Noted' : 'Linked'} ${deref(c.from)} ${c.link} ${deref(c.to)}${note ? ` (note: ${note})` : ''}`)
      } else {
        const before = relations.length
        for (let i = relations.length - 1; i >= 0; i--) if (same(relations[i]) && relations[i].by === pkg) relations.splice(i, 1)
        lines.push(relations.length < before ? `Unlinked ${deref(c.from)} ${c.link} ${deref(c.to)}` : `No such link made by ${pkg}: ${deref(c.from)} ${c.link} ${deref(c.to)}`)
      }
    } else throw bad(`op must be create, update, delete, append, edit_entry, delete_entry, link, unlink or clear_broken, got ${op}`)
  }
  // deleted records' links go with them, as lc.data.delete does
  const gone = new Set((state.entities ?? []).filter((r) => mine(ns)(r) && !work.some((w) => w.id === r.id && w.type === r.type)).map((r) => `${r.type}/${r.id}`))
  state.entities = work
  state.relations = gone.size ? relations.filter((l) => (l.broken ? !gone.has(survivorOf(l)) : !gone.has(l.s) && !gone.has(l.o))) : relations
  return lines.join('\n')
}
