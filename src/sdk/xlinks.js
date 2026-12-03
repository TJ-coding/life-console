// Links between extensions (platform/plugins-sdk.md "Links between extensions"): one extension's record pointing at
// another's, e.g. a paper's claim that cites a Research lab result. Pure JS, shared by the data door (the browser)
// and the server (MCP), so both pin and check links the same way.
//
//   reads   an extension sees another extension's records only if its manifest declares it (`says.reads:
//           ['tj-coding/lab']`, shown at install); it never changes them. Core and common records are everyone's.
//   pin     a link to another extension's record keeps a fingerprint of that record as it was when linked: its
//           updatedAt and a short hash of each field. When the record changes after, the link is stale (the
//           citing side sees which fields changed). Linking again re-pins it: "I've looked at it since".
//   broken  deleting a record that another extension links to keeps that link, marked broken with what the
//           record was, so the citing side shows what went instead of silently losing it.

/** Fields that say nothing about a record's content: never part of a pin. */
const BOOKKEEPING = new Set(['id', 'type', 'by', 'createdAt', 'updatedAt', 'order', 'log', 'x', 'uid', 'ref', 'done', 'deadlineRef'])

/** A type's namespace: 'lab.Evidence' → 'lab'. */
export const nsOfType = (type) => String(type).split('.')[0]

/** Is `type` another extension's (not core, common, the person's own tags, nor `ns` itself)? */
export const isForeignType = (type, ns) => {
  const t = nsOfType(type)
  return !!t && t !== ns && t !== 'core' && t !== 'common' && t !== 'me'
}

/** A short, stable hash of any JSON value (FNV-1a, base 36). */
export function hashOf(v) {
  const s = JSON.stringify(v ?? null)
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0 }
  return h.toString(36)
}

/** The fingerprint a link keeps of the record it points at. */
export function pinOf(rec) {
  const f = {}
  for (const [k, v] of Object.entries(rec ?? {})) if (!BOOKKEEPING.has(k) && v !== undefined && v !== '' && v !== null) f[k] = hashOf(v)
  return { at: rec?.updatedAt ?? '', f }
}

/**
 * The fields of `rec` that changed since `pin` was taken: [] when none (or no pin to compare with). `watch` (field
 * names) narrows it to what the target's extension says matters, e.g. a result's file hash and an experiment's
 * outcome, not its hypothesis wording.
 */
export function changedSince(pin, rec, watch = null) {
  if (!pin?.f || !rec) return []
  const now = pinOf(rec).f
  const keys = new Set([...Object.keys(pin.f), ...Object.keys(now)])
  return [...keys].filter((k) => (!watch || watch.includes(k)) && pin.f[k] !== now[k]).sort()
}

/** What a deleted record was, kept on the links to it: `end` is the link's end that went ('s' or 'o'). */
export const brokenOf = (rec, at, end) => ({ at, end, type: rec?.type ?? '', title: String(rec?.title ?? rec?.name ?? rec?.id ?? '').slice(0, 120) })

/** A link's end that still stands when the other was deleted: a broken link goes when this one does too. */
export const survivorOf = (l) => (l.broken?.end === 's' ? l.o : l.s)

/** The end of a link that its maker pinned: the one in another extension than the maker's. */
export const pinnedEnd = (l, nsOfMaker) => (nsOfType(l.s.slice(0, l.s.lastIndexOf('/'))) !== nsOfMaker ? l.s : l.o)
