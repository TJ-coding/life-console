---
path: /plugins/sdk
title: Life Console plugin SDK spec sheet (draft)
description: The draft spec for Life Console plugins: manifest fields, extension points, the lc.data API, events, reminders, connections, consent declarations and versioning.
card: SDK spec sheet: manifest, data API, events
updated: 2026-11-24
status: Draft spec, SDK version 1 (proposed). Not built yet; names may change.
draft: true
---
# SDK spec sheet

**SDK 1, draft.** Everything a plugin declares and calls. The reasoning behind it is in the [white paper](/whitepaper); the habits that make plugins work together are in [The Life Console way](/plugins/the-life-console-way).

## The manifest

| Field | Required | What it is |
|---|---|---|
| `id` | yes | `author/name`, the registry name. Unique |
| `sdk` | yes | The SDK version range it needs, e.g. `1` or `>=1 <3`. Servers only offer versions they can run |
| `version` | yes | The plugin's own version (semver) |
| `title`, `icon`, `description` | yes | Shown on its card and in Settings |
| `types` | no | Record types it defines or extends ([vocabulary](/plugins/vocabulary)) |
| `tags`, `links`, `traits`, `events`, `sameAs` | no | Additions to the shared vocabulary, in its namespace |
| `pages` | no | Its own screens, under `/m/<name>` |
| `slots` | no | Parts of other screens it fills |
| `commands`, `chords` | no | Command palette entries and `G` + key shortcuts |
| `settings` | no | Its settings section |
| `replaces` | no | Screens it takes over, e.g. `core/today`. Shown at install |
| `says` | no | What the author says it does: `internet` (sites), `connections` (e.g. `strava`), `replaces`, `reads` (other extensions whose records it sees, e.g. `['tj-coding/lab']`: see "Links between extensions"). Shown at install; the registry's checks compare it with the code |
| `seed` | no | Sample records for previews and the workshop |

## Files and libraries

A plugin is `index.js` (its default export is the manifest) plus any files it imports with relative paths (`import { layout } from './layout.js'`), up to 30 files. Besides its own files it may import only the curated libraries Life Console serves itself, such as `import * as d3 from 'lc:d3'`, never code from another site. One version's hash covers all its files, so it still names exactly what runs, and every file goes through the same automated checks.

## Extension points

| Point | Example | Notes |
|---|---|---|
| Pages | `/m/habits` | One sidebar entry at most |
| Slots | `today.card`, `todo.panel`, `week.strip`, `settings.section`, `strategy.goal` | Rendered in an isolated style scope by default |
| Commands | "Log a workout" | Appear in the command palette |
| Chords | `G` then `H` | Single-key shortcuts stay with the app. A clash is lost quietly by the later plugin |
| View types | `board`, `graph`, `heatmap` | Any plugin's records with the right traits can use them |
| Replacing a screen | `replaces: ['core/today']` | Wins once the person consents; safe mode brings ours back |

UI can be written with the SDK's component kit (card, list, table, form, board, chart), which survives app updates, or with any framework mounted into an element.

## Looking native

Every part gets the console's **look kit** in its style scope, with no setup:

- **Plain HTML looks native.** Headings, paragraphs, links, buttons, inputs, selects, tables and progress bars use the console's fonts, sizes and colours.
- **`lc-*` classes cover the common pieces.** `lc-card`, `lc-panel` (with `lc-panel-h` and `lc-panel-b`), `lc-label`, `lc-big`, `lc-num`, `lc-row`, `lc-col`, `lc-btn` (`.primary`, `.sm`, `.danger`), `lc-chip`, `lc-list` with `lc-item`, `lc-bar`, `lc-empty`, `lc-icon` (Material Symbols by name), and the status colours `lc-ok`, `lc-warn`, `lc-danger`.
- **Colours come only from the theme:** `var(--text)`, `var(--muted)`, `var(--accent)`, `var(--warn)`, `var(--danger)`, `var(--surface)`, `var(--border)` and so on. Light and dark themes then follow on their own. The workshop flags fixed colours such as `#fff`.

The same rules as our own screens apply ([design guidelines](https://github.com/TJ-coding/life-console/blob/main/docs/DESIGN.md)):

- **One idea per card.** The key number is large and its label small; everything else is muted.
- **Show exceptions, not status.** Amber and red appear only when something needs action.
- **At most one primary action per card.** Show details on demand.
- **No tall empty boxes.**
- **It must work at phone width** and from the keyboard.

The kit's classes are a stable contract: they keep working when the console's own styles change. The workshop's AI prompt teaches all of this, so drafts start out looking native.

## Writing one with Claude

In the workshop, **Connect Claude** makes an access token on the trusted page and shows one command for Claude Code
(`claude mcp add --transport http life-console <your server>/mcp --header "Authorization: Bearer …"`); any app that
speaks MCP over HTTP works the same way. With the workshop open, ask Claude to make or change an extension: what it
writes appears in the workshop at once, runs in the sandboxed preview on demo data, and the preview's findings
(errors, problems, what each part shows) come back to Claude so it can fix them. Claude can open your extensions or
someone else's (as your own copy), read what you changed by hand, and take the workshop to the confirmation page.
Claude can manage your extensions too: search the registry, publish a version, edit a listing, like, remove or
switch off. Installing, updating and switching on run code with your planner data, so Claude asks and you confirm:
the request appears on whatever Life Console page you have open (or Claude gives you the link). The token works for
this connection only: it can't read your planner, and nothing is installed without your click.

## The data door

All data goes through `lc.data`, ours included.

| Call | What it does |
|---|---|
| `lc.data.list(type, { where, linkedTo, from, to, limit })` | Records of a type (including kinds of it) |
| `lc.data.get(id)` | One record |
| `lc.data.create(type, fields)` | Checked against the type and its traits |
| `lc.data.update(id, patch)` | On core records, only the plugin's own fields (`x.<plugin>`) |
| `lc.data.upsert(type, { source, externalId }, fields)` | For syncing from other services without duplicates |
| `lc.data.delete(id)` | Its own records |
| `lc.data.relate(from, link, to)` / `unrelate` | Links from the shared list |

Every call is labelled with the plugin that made it (activity, undo), and calls made in one action undo as one step.

## Events

`lc.on(event, handler)`: `record.changed` (every write: type, id, plugin), `todo.done`, `block.started`, `block.ended`, `goal.progressed`, `day.closed`, `week.started`, plus events plugins add to the vocabulary.

## Reminders

Plugins don't run code on the server. To remind someone, create a task or time block with a time, or a `core.Reminder` record (`at` or `repeat`, `text`, `open`). Limits: 50 active reminders per plugin, repeats no more often than every 15 minutes, a daily cap per account. People can mute a plugin's reminders.

## Connections

`lc.connections.request('strava', { method: 'GET', url: 'https://www.strava.com/api/v3/athlete/activities' })`: Life Console adds the saved key on the server, only for the site it was saved for, and returns the response. Plugins never see keys.

## Public data from the internet

`lc.net.get('https://query1.finance.yahoo.com/v8/finance/chart/VT?interval=1mo&range=5y')` → `{ status, type, json }` (or `text`): public data from a site the plugin names in `says.internet`, which the person sees at install. Most data sites don't let other web pages read them, so the server fetches for the plugin: GET over https, only the hosts the installed, switched-on version declares (exact names), never a private address, nothing of the person sent (no cookies or keys), answers up to 2 MB, the same address within 15 minutes answered from a cache. The workshop preview has no internet: `lc.net.get` throws there, so save what you fetch as records and draw from those. Sites that need your account go through connections instead.

## Files

`lc.files` keeps files that are too big for the planner, such as figures, result tables and PDFs, on the person's own server. A record holds the file's id.

| Call | What it does |
|---|---|
| `lc.files.upload(file, { name, type })` | Saves a `File`, `Blob` or text → `{ id, name, type, size, sha256, createdAt }` |
| `lc.files.list()` | This extension's files, newest first, and the space used → `{ files, used, quota, fileMax }` |
| `lc.files.url(id, { download, thumb })` | An address for `<img src>`, a link or a download. `thumb: true` gives a big image's small copy (at most 640 px), or the file itself when it has none |
| `lc.files.blob(id)` | The contents, e.g. to read a CSV back |
| `lc.files.remove(id)` | Deletes one of this extension's files |

Files are private to the account and go when it is deleted. An extension uploads only while it is installed and switched on, and lists or deletes only its own files. Limits: 10 MB a file, 500 MB an account. Images, PDFs and plain text open in the browser; anything else downloads, and an SVG can't run script. The server keeps the original as uploaded and makes the thumbnail itself for a big PNG, JPEG, WebP, GIF, AVIF or TIFF (when it has the optional `sharp` package); thumbnails aren't listed and go with their file. Files are in the server's daily backups, not yet in the JSON export or the pod. In the workshop preview they are kept in memory.

Agents add files over the MCP (`add_extension_file`, `add_result`). For a file on their own machine they give its path and get back a one-time upload link with the `curl -T` command that sends it (`PUT /api/files/upload/<link>`, raw bytes, valid for an hour), so the bytes never pass through the agent's context. Every upload reports its size and SHA-256. An upload may carry a `key`: the same key again returns the file already saved instead of a second copy (409 if the bytes differ), and repeating a link is always safe. It may also carry a `sha256`, and then bytes that don't match are refused (422) and nothing is saved.

## Notes for agents

`agents` in the manifest is plain text (up to 6000 characters) for AI agents that edit the extension's records over the Life Console MCP: its types, their fields and allowed values, and which links hold the structure. `extension_data` shows it before the records. Write what an agent needs to add or change a record the way your page would, and what it should leave alone.

## Briefs for agents

An extension that keeps work in a tree (projects → questions → experiments) can describe it in the manifest's `brief`, and the MCP's `extension_brief` shows that work to an agent as the person sees it: what's open, soonest due first, with its plan and last log; what needs attention; the tree with the page's labels (RP-01, RQ1, EX1.2); one item in full on request. `today` ends with a line for it, and labels work as refs in `change_extension_data`. Extensions run no server code, so `brief` is a description, not a function:

```js
brief: {
  title: 'Research lab',
  levels: [                       // a tree held by partOf links, root first; numbered by `order`, then creation
    { type: 'lab.Project', prefix: 'RP', fields: { aim: 'aim' } },          // RP-01
    { type: 'lab.Question', prefix: 'RQ', status: 'status', closed: ['answered', 'dropped'], nest: 1, fields: {} },  // RQ1, RQ1a
    { type: 'lab.Experiment', prefix: 'EX', title: 'experiments', status: 'status', closed: ['done', 'abandoned'],
      due: 'due', log: 'log', also: 'serves', fields: { hypothesis: 'hypothesis', dv: 'measures' } },  // EX1.2, EX1a.2
  ],
  results: { type: 'lab.Evidence', caption: 'title', kind: 'kind', number: ['figure', 'table', 'data', 'doc'], rows: 'rows', file: 'fileId', answers: 'supports',
    label: 'label', name: 'name', mime: 'mime', size: 'size', sha256: 'sha256', source: 'source', commit: 'commit', command: 'command' },
  flags: [
    { type: 'lab.Question', when: { status: 'answered' }, without: { link: 'supports', from: 'lab.Evidence' }, say: 'answered, but no result backs it',
      ask: { kidsWith: 'outcome', say: 'answered; ask which result answers it' } },
    { type: 'lab.Question', when: { status: 'answered' }, openKids: true, say: 'answered, but a sub-question is still open' },
  ],
}
```

`fields` maps a field to the name the person knows it by, most important first: the open list shows the first few that are filled in. Number records the way your page does (by `order`), so the labels match. `nest: 1` lets a record sit under one of its own type, one level deep, lettered (RQ1a under RQ1); the level below may then hang under either, and its labels follow the path (EX1a.2 is the second experiment of RQ1a, so EX1.2 is plainly RQ1's own). `also` names a link from a record to more parents of the level above (an experiment that `serves` RQ4 as well as sitting under RQ1): the brief lists it under each. `results` names the fields that hold each part of a result; with them, `add_result` makes a result in one step (the file saved, its id, name, type, size and sha256 filled in, linked under the item), and results get labels of their own (`EX1.2 Figure 1`) that work as refs. A `label` someone typed is shown as given; the brief's Figure/Table numbers are per item, as the page shows them. `openKids` flags a record whose own-type children aren't all closed. A flag's `ask` (`{ kidsWith, say }`) turns it from a fault into a question for the person when something under the record has `kidsWith` filled in (an experiment with an outcome): it's listed under "To confirm with the person" in its own words.

More conditions for a flag, all optional, so a brief can carry its extension's checks (the Paper extension's are the example): `when` takes a value or a list of values, and `''` matches an empty field (a claim with no CI); `unless` (`{ field: [values] }`) skips records that match. `with` and `without` (`{ link, from, dir, where, late }`) ask for a link of that kind to the record (`dir: 'out'`: from it) whose far end is `from`, a type (`'lab.Evidence'`) or a whole extension (`'lab'`), and matches `where`; a field the far record doesn't have is read from what it is `partOf`, so a result counts with its experiment's outcome. `late: 'due'` keeps only far records whose due date is empty or after the root record's (an experiment not due before the paper's writing date). A `with` flag names the records it found in its warning. `noKid` (`{ type, where }`) flags a record with nothing of that type directly under it (a paper with no Limitations section); `count` (`{ type, where, max }`) one with more of that type under it, at any depth, than its own field `max` says. Results take flags as records do. A level's `goal` names the field holding a strategy plan goal's no (`'P-W-ACL'`): that goal's date is the record's due date, read from the plan on the server, and `dueName` is what the brief calls it (`'writing due'`). The root level's `head` adds summary lines under each root at the top of the brief: `{ title, type, where }` lists those records with their status (⚑ when one needs attention), `{ title, type, by, values, max }` counts them by a field against a budget (`Exhibits: main 2 / 6 · appendix 0`). Links may carry a short `note` (why the link holds), shown in both briefs. A link whose far record was deleted is removed by that record's old #id (the brief shows it) or all at once with `{ op: 'clear_broken', ref }`; on the page, `lc.data.unrelate` takes the old ref. In `change_extension_data`, an op with `in: 'lab'` acts in that other installed extension, under its own rules, in the same all-or-nothing call, with `$names` shared across them. A brief's `open` names the type whose open records it lists first (default: the deepest level with a status), and a level's `show` lists fields to print on their own lines under each record (a paper's aim and gap). Every warning carries the record's #id. A brief's `sides` are records that hang straight under a root beside the next level, each kind with its own prefix and numbered per root (a paper's gaps G1, G2 and questions Q1, Q2 beside its sections); they take labels, #ids, flags and links like the levels' records, and a side's `tag` is a field shown in brackets (`[primary]`). `with` and `without` may be a list of conditions (`with`: all hold; `without`: none does); a condition's `via` (a link) takes one more step on the far side, so `{ link: 'paper.answers', from: 'paper.Claim', via: 'serves' }` on a question finds the contributions that answer it and the main claims behind them, and `from: '*'` is any record. `rootHas` (`{ type, where }`) holds a flag back until the root has such a record (no "answers no question" before a paper has questions); `inOrder` (`{ type, link, dir, via, from, where }`) flags a root whose `type` records, in their order, reach their far records in another order than the tree's (questions answered in another order than they are asked). More `head` lines: `{ title, field }` prints the root's field (`Problem: …`); `{ title, type, list: true, links }` lists the root's records of that type one per line, with their tag, status, links (`[{ name, link, dir, via, from }]`, far records by label and status) and their warnings (⚠) or ✔; `{ title, type, within, unused: { link, from } }` lists the records of `type` under what the root links to by `within` that none of its `from` records links to (the lab questions a paper doesn't use; one in use takes its sub-records and parents with it). An extension's own link kinds (`links: [{ id: 'paper.answers', kindOf: 'serves', desc }]`, in its namespace, each a kind of a standard link) work over MCP too: `change_extension_data` takes them by full name, or by the short name (`'answers'`) for the extension's own.

Labels follow the order, so they change when items are reordered, moved or deleted. The brief also gives every record a short id (`#k3f9`, the shortest unique start of its id) that never changes and works wherever a label does; agents are told to keep those in their notes. The server remembers which labels it showed an agent (in memory, per person and extension: `server/label-memory.mjs`) and refuses a label that has since moved to another record, saying where both went; a change's reply lists the labels it moved. Deleting a record that was the only one using a file deletes the file (and its thumbnail); `extension_files` marks files no record uses, and `remove_extension_file` deletes one. A list field's entries (a log) can be fixed with `edit_entry` / `delete_entry` by their id. `strict: true` makes the brief's fields the only ones kept: each level's status, due, log, fields and `extra`, the results' named fields (and `results.extra`), title and order. `change_extension_data` refuses any other field on those types, saying which ones they have (a `null` still clears a stray field). A result may carry a `caveat` (what limits how far it can be trusted), shown with it in the brief. `extensions/lab` is the worked example.

## Links between extensions

One extension's records can point at another's: a paper's claim citing a Research lab result, a related-work section citing reading-list papers. The rules (`src/sdk/xlinks.js`, shared by the data door and the server):

- **Declared reads.** An extension sees another extension's records only if its manifest says so: `says: { reads: ['tj-coding/lab'] }`. The install page shows it ("Reads other extensions"), and an update that adds one waits for the person. With it, `lc.data.list('lab.Evidence')`, `get` and `relate` work on the lab's records; without it they throw. It never changes them. (In the browser this is the SDK's contract, like the rest of the data door; over MCP the server enforces it.)
- **Refs.** Over MCP, another extension's record is its prefix and its own label or `#id`: `lab:#e02e`, `lab:EX1.2 Figure 1`, `tj-coding/lab:RQ1`. A create and its links into another extension go in one `change_extension_data` call, all or nothing.
- **Pins (stale links).** A link to another extension's record keeps a fingerprint of it (`pin`: a hash per field). When that record changes, the link is stale: the brief of the side that made it lists it under "Needs attention" with the fields that changed. The target's brief can say which fields count (`watch` on a level or on `results`: the lab watches a result's file hash, rows and caveat, and an experiment's outcome, results and caveat). Linking again re-pins it: "I've looked at it since".
- **Live in both briefs.** The citing brief shows the far record live (label, `#id`, title, status, outcome, caveat); the cited record's brief shows the link back ("supports → paper C4.1 … (linked by Paper)").
- **Deleting.** Over MCP, deleting a record another extension links to is refused unless `force: true`; then (and always on a page) those links stay, marked `broken` with what the record was, so the citing side shows what went. A broken link goes when its other end does.

## Consent declarations

What a person sees at install comes from the manifest and the registry: name, author, version, `replaces`, `says`, automated check results, reports. Updates show what changed, with new sites and new replacements highlighted.

## Versioning

- The SDK is versioned; a version is never broken. New versions are added and old ones kept for a stated time.
- Anything outside the SDK may change on any release. Plugins that use internals are labelled on their card.
- Plugin versions in the registry are fixed once published.
