// What labels an agent was last shown, per person and extension (label → ref), so a label that has since moved to
// another record is refused rather than acted on (server/mcp-brief.mjs resolve). Labels follow the order, so they
// change when items are reordered, moved or deleted, by the agent or by the person on the page.
// Kept in memory: after a restart nothing is remembered and labels resolve as they stand (the #ids never change).
import { labelsOf } from './mcp-brief.mjs'

const MAX = 2000
const mem = new Map() // `${uid} ${pkg}` → Map(label → ref)

/** The labels this person's agents were shown for the extension (empty until a brief or a change shows some). */
export function seenOf(uid, pkg) {
  const k = `${uid} ${pkg}`
  let m = mem.get(k)
  if (!m) {
    m = new Map()
    mem.set(k, m)
    if (mem.size > MAX) mem.delete(mem.keys().next().value)
  }
  return m
}

/** After a whole brief: what it showed is what they know. */
export function rememberAll(uid, pkg, t) {
  const m = seenOf(uid, pkg)
  m.clear()
  for (const [label, ref] of labelsOf(t)) m.set(label, ref)
}

/** After a reply that named some records (made, renumbered, shown): their labels now, in place of any older ones. */
export function rememberRefs(uid, pkg, t, refs) {
  const m = seenOf(uid, pkg)
  const want = new Set(refs)
  for (const [label, ref] of [...m]) if (want.has(ref)) m.delete(label)
  for (const [label, ref] of labelsOf(t, want)) m.set(label, ref)
}

/** Tests: forget everything. */
export const forgetAll = () => mem.clear()
