#!/usr/bin/env node
// Publish an extension kept in this repo (extensions/<name>/) to a Life Console registry, as a new version.
//
//   node scripts/publish-extension.mjs extensions/lab --server https://life-console.dev --token <api token> [--public] [--changelog "…"]
//
// The token: Settings → Mac menu-bar app makes one, or any device token (POST /api/auth/tokens from a signed-in
// browser). The extension is published under your publisher name (<handle>/<folder name>), private unless --public.
// Installing it is still a confirmation on the trusted page (Extensions → the extension → Install).
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const args = process.argv.slice(2)
const flag = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined }
const dir = args.find((a) => !a.startsWith('--') && !args[args.indexOf(a) - 1]?.startsWith('--'))
const server = (flag('server') ?? process.env.LC_SERVER ?? '').replace(/\/$/, '')
const token = flag('token') ?? process.env.LC_TOKEN
if (!dir || !server || !token) {
  console.error('usage: node scripts/publish-extension.mjs extensions/<name> --server <url> --token <api token> [--public] [--changelog "…"]')
  process.exit(2)
}

const abs = path.resolve(dir)
const files = Object.fromEntries(fs.readdirSync(abs).filter((f) => f.endsWith('.js')).sort().map((f) => [f, fs.readFileSync(path.join(abs, f), 'utf8')]))
if (!files['index.js']) { console.error(`${dir} has no index.js`); process.exit(2) }
const m = (await import(pathToFileURL(path.join(abs, 'index.js')).href)).default
const manifest = {
  title: m.title, description: m.description, icon: m.icon, sdk: m.sdk ?? 1, says: m.says ?? {}, replaces: m.replaces ?? [], ...(m.agents ? { agents: m.agents } : {}), ...(m.brief ? { brief: m.brief } : {}), ...(Array.isArray(m.links) && m.links.length ? { links: m.links } : {}),
  shows: { slots: Object.keys(m.slots ?? {}), pages: (m.pages ?? []).length },
}
const body = { name: flag('name') ?? path.basename(abs), files, manifest, changelog: flag('changelog') ?? '', ...(args.includes('--public') ? { visibility: 'public' } : {}) }
const r = await fetch(`${server}/api/registry/publish`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
const j = await r.json().catch(() => ({}))
if (!r.ok) { console.error(`publish failed (${r.status}): ${j.error ?? ''}`); process.exit(1) }
console.log(`${j.reused ? 'Unchanged:' : 'Published'} ${j.name}@${j.version} (${j.visibility}) ${j.hash.slice(0, 12)}`)
for (const w of j.checks?.warnings ?? []) console.log(`  warning: ${w.msg}`)
console.log(`Install it: ${server}/trust?do=install&pkg=${encodeURIComponent(j.name)}&hash=${j.hash}`)
