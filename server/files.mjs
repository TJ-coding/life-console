// Files for extensions (lc.files, platform/plugins-sdk.md "Files"): figures, result tables, PDFs and data an
// extension keeps for its person. They are too big for the synced planner document, so the bytes live in the
// ext_files table and the extension's records hold only the file's id.
//
//   - private to the account: every query is scoped by user_id; deleting the account deletes them (FK cascade)
//   - an extension uploads only while it's installed and switched on, and lists or deletes only its own files
//   - reading a file by id (an <img src>, a download) needs only the owner's session: the extension may be gone
//   - limits: 10 MB a file, 500 MB an account (every extension together)
//   - served safely: images, PDFs and plain text inline; everything else as a download; SVG under a sandbox CSP so
//     a script inside one never runs on the app's origin
//
// Uploads arrive as JSON ({ plugin, name, type, data: base64 }), so they pass the same same-origin JSON check as every
// other write (server/app.mjs checkCsrf).
import crypto from 'node:crypto'
import { and, eq, sql, desc } from 'drizzle-orm'
import { extFiles } from './db/schema.js'
import { httpError } from './auth.mjs'

export const FILE_LIMITS = { fileBytes: 10 * 1024 * 1024, accountBytes: 500 * 1024 * 1024, perPlugin: 2000 }
/** The JSON body an upload may be: base64 is 4/3 of the file, plus the other fields. */
export const UPLOAD_BODY_MAX = Math.ceil(FILE_LIMITS.fileBytes * 4 / 3) + 16 * 1024

const INLINE = /^(image\/(png|jpeg|gif|webp|avif|svg\+xml)|application\/pdf|text\/(plain|csv|tab-separated-values))$/
const TYPE = /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/i
const PLUGIN = /^[a-z0-9-]+\/[a-z0-9-]+$/

/** A file name that is safe to store and to put in a Content-Disposition header. */
export function cleanName(name) {
  const n = String(name ?? '').replace(/[\\/]/g, '_').replace(/[\u0000-\u001f\u007f"]/g, '').trim().slice(0, 200)
  return n || 'file'
}
/** The type to store: what the browser said, if it looks like a MIME type; otherwise a download. */
export function cleanType(type) {
  const t = String(type ?? '').toLowerCase().split(';')[0].trim()
  return TYPE.test(t) ? t : 'application/octet-stream'
}

const meta = (r) => ({ id: r.id, name: r.name, type: r.type, size: r.size, sha256: r.sha256, createdAt: r.createdAt })

/**
 * isInstalled(uid, plugin) → true when that extension is installed and switched on for the account.
 */
export function createFiles(db, { isInstalled, limits = FILE_LIMITS }) {
  async function usedBytes(uid) {
    const [r] = await db.select({ n: sql`coalesce(sum(${extFiles.size}), 0)::bigint` }).from(extFiles).where(eq(extFiles.userId, uid))
    return Number(r?.n ?? 0)
  }
  async function checkPlugin(uid, plugin, { write = false } = {}) {
    plugin = String(plugin ?? '')
    if (!PLUGIN.test(plugin)) throw httpError(400, 'plugin must be the extension name, like alice/research')
    if (write && !(await isInstalled(uid, plugin))) throw httpError(403, `${plugin} isn't installed and switched on`)
    return plugin
  }

  async function upload(uid, b) {
    const plugin = await checkPlugin(uid, b?.plugin, { write: true })
    if (typeof b.data !== 'string' || !b.data) throw httpError(400, 'data: the file, base64-encoded')
    const bytes = Buffer.from(b.data, 'base64')
    if (!bytes.length) throw httpError(400, 'the file is empty')
    if (bytes.length > limits.fileBytes) throw httpError(413, `A file is at most ${Math.round(limits.fileBytes / 1048576)} MB`)
    const used = await usedBytes(uid)
    if (used + bytes.length > limits.accountBytes) throw httpError(413, `Your files would pass ${Math.round(limits.accountBytes / 1048576)} MB: delete some first`)
    const [{ n }] = await db.select({ n: sql`count(*)::int` }).from(extFiles).where(and(eq(extFiles.userId, uid), eq(extFiles.plugin, plugin)))
    if (n >= limits.perPlugin) throw httpError(413, `An extension keeps at most ${limits.perPlugin} files`)
    const row = {
      id: crypto.randomBytes(12).toString('base64url'), userId: uid, plugin, name: cleanName(b.name), type: cleanType(b.type),
      size: bytes.length, sha256: crypto.createHash('sha256').update(bytes).digest('hex'), data: bytes,
    }
    const [saved] = await db.insert(extFiles).values(row).returning({ id: extFiles.id, name: extFiles.name, type: extFiles.type, size: extFiles.size, sha256: extFiles.sha256, createdAt: extFiles.createdAt })
    return meta(saved)
  }

  async function list(uid, plugin) {
    plugin = await checkPlugin(uid, plugin)
    const rows = await db.select({ id: extFiles.id, name: extFiles.name, type: extFiles.type, size: extFiles.size, sha256: extFiles.sha256, createdAt: extFiles.createdAt })
      .from(extFiles).where(and(eq(extFiles.userId, uid), eq(extFiles.plugin, plugin))).orderBy(desc(extFiles.createdAt))
    return { files: rows.map(meta), used: await usedBytes(uid), quota: limits.accountBytes, fileMax: limits.fileBytes }
  }

  /** The file itself, for its owner only (null when it isn't theirs or doesn't exist: the same 404 either way). */
  async function read(uid, id) {
    const [r] = await db.select().from(extFiles).where(and(eq(extFiles.id, String(id)), eq(extFiles.userId, uid)))
    return r ?? null
  }

  async function remove(uid, id, plugin) {
    plugin = await checkPlugin(uid, plugin)
    const gone = await db.delete(extFiles).where(and(eq(extFiles.id, String(id)), eq(extFiles.userId, uid), eq(extFiles.plugin, plugin))).returning({ id: extFiles.id })
    if (!gone.length) throw httpError(404, 'no such file')
    return { ok: true }
  }

  /** Response headers for a file: inline only for types a browser shows safely; SVG can't run script. */
  function headersFor(r, { download = false } = {}) {
    const inline = !download && INLINE.test(r.type)
    const encoded = encodeURIComponent(r.name)
    return {
      'Content-Type': inline ? r.type : (r.type === 'text/html' ? 'application/octet-stream' : r.type),
      'Content-Length': String(r.size),
      'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="${r.name.replace(/[^\x20-\x7e]/g, '_')}"; filename*=UTF-8''${encoded}`,
      'Content-Security-Policy': "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox",
      'Cache-Control': 'private, max-age=31536000, immutable', // a file id never changes what it names
      ETag: `"${r.sha256}"`,
    }
  }

  return { upload, list, read, remove, headersFor, usedBytes }
}
