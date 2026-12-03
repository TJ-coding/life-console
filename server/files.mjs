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
//   - a big image gets a thumbnail made on the server (variant 'thumb', when the optional `sharp` package is there):
//     GET /api/files/<id>?size=thumb serves it (the original when there is none); lists hide it; it goes with the file
//   - an upload may carry an idempotency key: the same key again returns the file already saved (409 if the bytes
//     differ), so a retry after a dropped connection never makes a duplicate; and a sha256 to check the bytes against
//
// Uploads from the browser arrive as JSON ({ plugin, name, type, data: base64 }), so they pass the same same-origin
// JSON check as every other write (server/app.mjs checkCsrf). Agents upload raw bytes to a one-time link instead
// (createTicket → PUT /api/files/upload/<ticket>), so a file on their machine never passes through their context.
import crypto from 'node:crypto'
import { and, eq, sql, desc, isNull, lt } from 'drizzle-orm'
import { extFiles, uploadTickets } from './db/schema.js'
import { httpError } from './auth.mjs'

/** `sharp` is an optional dependency: without it there are no thumbnails, and previews are the original if small. */
let sharpP = null
export const loadSharp = () => (sharpP ??= import('sharp').then((m) => m.default ?? m).catch(() => null))
const RASTER = /^image\/(png|jpeg|gif|webp|avif|tiff)$/
/** Images a preview can be made from (SVG is rasterised, without fetching anything it links to). */
const IMAGE = /^image\/(png|jpeg|gif|webp|avif|tiff|svg\+xml)$/
export const THUMB = { px: 640, minBytes: 150 * 1024 }
/** Image types an MCP client takes as image content. */
const MCP_IMAGE = /^image\/(png|jpeg|gif|webp)$/
export const TICKET_MS = 60 * 60 * 1000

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
const COLS = { id: extFiles.id, name: extFiles.name, type: extFiles.type, size: extFiles.size, sha256: extFiles.sha256, createdAt: extFiles.createdAt }
const KEY = /^[\x21-\x7e]{1,120}$/
const SHA = /^[0-9a-f]{64}$/
/** An idempotency key as given (printable ASCII, no spaces, ≤ 120), or null. */
export function cleanKey(k) {
  if (k == null || k === '') return null
  const s = String(k)
  if (!KEY.test(s)) throw httpError(400, 'key: up to 120 printable characters, no spaces')
  return s
}
/** The type to store for a name when none is given. */
export function typeFromName(name) {
  const ext = String(name ?? '').split('.').pop().toLowerCase()
  return { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', pdf: 'application/pdf', csv: 'text/csv', tsv: 'text/tab-separated-values', txt: 'text/plain', md: 'text/markdown', json: 'application/json', tex: 'text/x-tex' }[ext] || 'application/octet-stream'
}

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

  /**
   * Save a file. b: { plugin, name, type, data (base64) | bytes (Buffer), key?, sha256? }.
   * → { id, name, type, size, sha256, createdAt, reused?, thumb? }
   */
  async function upload(uid, b) {
    const plugin = await checkPlugin(uid, b?.plugin, { write: true })
    let bytes
    if (Buffer.isBuffer(b.bytes)) bytes = b.bytes
    else if (typeof b.data === 'string' && b.data) bytes = Buffer.from(b.data, 'base64')
    else throw httpError(400, 'data: the file, base64-encoded')
    if (!bytes.length) throw httpError(400, 'the file is empty')
    if (bytes.length > limits.fileBytes) throw httpError(413, `A file is at most ${Math.round(limits.fileBytes / 1048576)} MB`)
    const key = cleanKey(b.key)
    const sha256 = crypto.createHash('sha256').update(bytes).digest('hex')
    const want = b.sha256 ? String(b.sha256).trim().toLowerCase() : ''
    if (want && !SHA.test(want)) throw httpError(400, 'sha256: 64 hex digits')
    if (want && want !== sha256) throw httpError(422, `The bytes that arrived (${bytes.length} bytes, sha256 ${sha256}) aren't the file you named (sha256 ${want}): nothing was saved. Send it again.`)
    const same = async () => {
      if (!key) return null
      const [r] = await db.select(COLS).from(extFiles).where(and(eq(extFiles.userId, uid), eq(extFiles.plugin, plugin), eq(extFiles.idemKey, key)))
      if (!r) return null
      if (r.sha256 !== sha256) throw httpError(409, `The key ${key} was used for other bytes (file ${r.id} ${r.name}, sha256 ${r.sha256}): use a new key for a new file`)
      return { ...meta(r), reused: true, thumb: await hasThumb(uid, r.id) }
    }
    const before = await same()
    if (before) return before
    const used = await usedBytes(uid)
    if (used + bytes.length > limits.accountBytes) throw httpError(413, `Your files would pass ${Math.round(limits.accountBytes / 1048576)} MB: delete some first`)
    const [{ n }] = await db.select({ n: sql`count(*)::int` }).from(extFiles).where(and(eq(extFiles.userId, uid), eq(extFiles.plugin, plugin), isNull(extFiles.variantOf)))
    if (n >= limits.perPlugin) throw httpError(413, `An extension keeps at most ${limits.perPlugin} files`)
    const row = {
      id: crypto.randomBytes(12).toString('base64url'), userId: uid, plugin, name: cleanName(b.name), type: cleanType(b.type),
      size: bytes.length, sha256, data: bytes, idemKey: key,
    }
    let saved
    try { [saved] = await db.insert(extFiles).values(row).returning(COLS) } catch (e) {
      // the same key at the same moment (two retries racing): the other one won, return its file
      if (key && e?.code === '23505') { const r = await same(); if (r) return r }
      throw e
    }
    const thumb = await makeThumb(uid, plugin, row).catch(() => false)
    return { ...meta(saved), thumb }
  }

  /** A thumbnail for a big image (≤ THUMB.px on its longest side, WebP), when sharp is installed. → made it? */
  async function makeThumb(uid, plugin, row) {
    // SVG stays as it is: a browser draws it sharp at any size
    if (!RASTER.test(row.type) || row.size < THUMB.minBytes) return false
    const sharp = await loadSharp()
    if (!sharp) return false
    const img = sharp(row.data, { limitInputPixels: 100e6, animated: false })
    const m = await img.metadata()
    if (Math.max(m.width ?? 0, m.height ?? 0) <= THUMB.px) return false
    const out = await img.rotate().resize({ width: THUMB.px, height: THUMB.px, fit: 'inside', withoutEnlargement: true }).webp({ quality: 80 }).toBuffer()
    await db.insert(extFiles).values({
      id: crypto.randomBytes(12).toString('base64url'), userId: uid, plugin, name: `${row.name}.thumb.webp`, type: 'image/webp',
      size: out.length, sha256: crypto.createHash('sha256').update(out).digest('hex'), data: out, variantOf: row.id, variant: 'thumb',
    })
    return true
  }
  async function hasThumb(uid, id) {
    const [r] = await db.select({ id: extFiles.id }).from(extFiles).where(and(eq(extFiles.userId, uid), eq(extFiles.variantOf, String(id)), eq(extFiles.variant, 'thumb')))
    return !!r
  }

  async function list(uid, plugin) {
    plugin = await checkPlugin(uid, plugin)
    const rows = await db.select(COLS).from(extFiles).where(and(eq(extFiles.userId, uid), eq(extFiles.plugin, plugin), isNull(extFiles.variantOf))).orderBy(desc(extFiles.createdAt))
    const thumbs = new Set((await db.select({ of: extFiles.variantOf }).from(extFiles).where(and(eq(extFiles.userId, uid), eq(extFiles.plugin, plugin), eq(extFiles.variant, 'thumb')))).map((r) => r.of))
    return { files: rows.map((r) => ({ ...meta(r), ...(thumbs.has(r.id) ? { thumb: true } : {}) })), used: await usedBytes(uid), quota: limits.accountBytes, fileMax: limits.fileBytes }
  }

  /**
   * The file itself, for its owner only (null when it isn't theirs or doesn't exist: the same 404 either way).
   * size: 'thumb' → its thumbnail when it has one, else the file.
   */
  async function read(uid, id, { size = '' } = {}) {
    if (size === 'thumb') {
      const [t] = await db.select().from(extFiles).where(and(eq(extFiles.variantOf, String(id)), eq(extFiles.userId, uid), eq(extFiles.variant, 'thumb')))
      if (t) return t
    }
    const [r] = await db.select().from(extFiles).where(and(eq(extFiles.id, String(id)), eq(extFiles.userId, uid)))
    return r ?? null
  }

  /**
   * What an agent sees of a file (MCP read_extension_file): an image scaled to fit `px` (PNG or JPEG), or the
   * start of a text file. → { image: { data: base64, mimeType, width?, height? } } | { text } | { none: why }
   */
  async function preview(uid, id, { px = 1024, lines = 60 } = {}) {
    const f = await read(uid, id)
    if (!f) return null
    if (IMAGE.test(f.type)) {
      const sharp = await loadSharp()
      if (sharp) {
        try {
          const img = sharp(f.data, { limitInputPixels: 100e6, animated: false })
          const m = await img.metadata()
          const out = await img.rotate().resize({ width: px, height: px, fit: 'inside', withoutEnlargement: true }).flatten({ background: '#ffffff' }).png({ compressionLevel: 9, palette: true }).toBuffer({ resolveWithObject: true })
          return { file: f, image: { data: out.data.toString('base64'), mimeType: 'image/png', width: out.info.width, height: out.info.height, origWidth: m.width, origHeight: m.height } }
        } catch (e) {
          if (MCP_IMAGE.test(f.type) && f.size <= 1024 * 1024) return { file: f, image: { data: f.data.toString('base64'), mimeType: f.type } }
          return { file: f, none: `the image couldn't be read (${e.message})` }
        }
      }
      if (MCP_IMAGE.test(f.type) && f.size <= 1024 * 1024) return { file: f, image: { data: f.data.toString('base64'), mimeType: f.type } }
      return { file: f, none: 'this server makes no previews (the sharp package is not installed) and the file is too big to show as it is' }
    }
    if (/^text\/|json|x-tex/.test(f.type) || /\.(csv|tsv|txt|md|json|tex|log)$/i.test(f.name)) {
      const all = f.data.toString('utf8').split(/\r?\n/)
      return { file: f, text: all.slice(0, lines).join('\n'), more: Math.max(0, all.length - lines) }
    }
    return { file: f, none: `a ${f.type} file: only images and text files can be shown` }
  }

  /** A one-time upload link: what to save, for whom. spec: { name, type, key, sha256, path, attach }. → ticket id */
  async function createTicket(uid, plugin, spec, now = Date.now()) {
    plugin = await checkPlugin(uid, plugin, { write: true })
    await db.delete(uploadTickets).where(lt(uploadTickets.expiresAt, new Date(now)))
    const id = crypto.randomBytes(24).toString('base64url')
    await db.insert(uploadTickets).values({ id, userId: uid, plugin, spec, expiresAt: new Date(now + TICKET_MS) })
    return id
  }
  /** The ticket behind a link, while it works (null when unknown or expired). */
  async function ticket(id, now = Date.now()) {
    if (!/^[A-Za-z0-9_-]{32}$/.test(String(id))) return null
    const [t] = await db.select().from(uploadTickets).where(eq(uploadTickets.id, String(id)))
    return t && t.expiresAt.getTime() > now ? t : null
  }

  async function remove(uid, id, plugin) {
    plugin = await checkPlugin(uid, plugin)
    const gone = await db.delete(extFiles).where(and(eq(extFiles.id, String(id)), eq(extFiles.userId, uid), eq(extFiles.plugin, plugin), isNull(extFiles.variantOf))).returning({ id: extFiles.id })
    if (!gone.length) throw httpError(404, 'no such file')
    await db.delete(extFiles).where(and(eq(extFiles.variantOf, String(id)), eq(extFiles.userId, uid)))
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

  return { upload, list, read, preview, remove, headersFor, usedBytes, createTicket, ticket }
}
