// lc.files (platform/plugins-sdk.md "Files"): an extension's own files on the server (server/files.mjs), for things
// too big for the planner document: figures, result tables, PDFs. Records keep a file's id; lc.files.url(id) shows
// or downloads it. Pure browser JS, no Vue: the console uses the server version, the workshop preview the in-memory one.

/** File | Blob | ArrayBuffer | Uint8Array | string → base64 (uploads are JSON, like every other write). */
export async function toBase64(x) {
  if (typeof x === 'string') x = new Blob([x])
  if (x instanceof ArrayBuffer || ArrayBuffer.isView(x)) x = new Blob([x])
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, ''))
    r.onerror = () => reject(r.error ?? new Error("couldn't read the file"))
    r.readAsDataURL(x)
  })
}

const json = async (r) => {
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(j.error || `files: ${r.status}`)
  return j
}

/** The real one: talks to /api/files as the signed-in person, for one extension. */
export function serverFiles(plugin) {
  const q = `plugin=${encodeURIComponent(plugin)}`
  return Object.freeze({
    /** Save a file. → { id, name, type, size, sha256, createdAt }. At most 10 MB; 500 MB for an account. */
    async upload(file, { name, type } = {}) {
      const body = { plugin, name: name ?? file?.name ?? 'file', type: type ?? file?.type ?? '', data: await toBase64(file) }
      return json(await fetch('/api/files', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }))
    },
    /** This extension's files, newest first, and how much of the account's space is used. → { files, used, quota, fileMax } */
    async list() { return json(await fetch(`/api/files?${q}`, { credentials: 'same-origin' })) },
    /**
     * Where the file is: for <img src>, a link, or (download: true) a download with its name. thumb: true → the
     * server's small copy of a big image (at most 640 px), or the file itself when it has none.
     */
    url(id, { download = false, thumb = false } = {}) { return `/api/files/${encodeURIComponent(id)}${download ? '?download=1' : thumb ? '?size=thumb' : ''}` },
    /** The file's contents, e.g. to read a CSV table back. → Blob */
    async blob(id) {
      const r = await fetch(`/api/files/${encodeURIComponent(id)}`, { credentials: 'same-origin' })
      if (!r.ok) throw new Error(r.status === 404 ? 'no such file' : `files: ${r.status}`)
      return r.blob()
    },
    async remove(id) {
      return json(await fetch(`/api/files/${encodeURIComponent(id)}?${q}`, { method: 'DELETE', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: '{}' }))
    },
  })
}

/** The workshop preview's: kept in memory as blob URLs, gone on reload (the preview never touches the server). */
export function memoryFiles() {
  const files = new Map()
  let n = 0
  return Object.freeze({
    async upload(file, { name, type } = {}) {
      const blob = file instanceof Blob ? file : new Blob([file], { type: type ?? '' })
      const meta = { id: `demo${++n}`, name: name ?? file?.name ?? 'file', type: type ?? blob.type ?? '', size: blob.size, sha256: '', createdAt: new Date().toISOString() }
      files.set(meta.id, { meta, url: URL.createObjectURL(blob) })
      return { ...meta }
    },
    async list() {
      const all = [...files.values()].map((f) => ({ ...f.meta })).reverse()
      return { files: all, used: all.reduce((s, f) => s + f.size, 0), quota: 500 * 1048576, fileMax: 10 * 1048576 }
    },
    url(id) { return files.get(id)?.url ?? '' },
    async blob(id) { const f = files.get(id); if (!f) throw new Error('no such file'); return (await fetch(f.url)).blob() },
    async remove(id) { const f = files.get(id); if (f) URL.revokeObjectURL(f.url); files.delete(id); return { ok: !!f } },
  })
}
