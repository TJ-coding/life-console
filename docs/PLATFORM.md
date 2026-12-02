# Building the plugin platform: engineering notes

**Read this before building anything for the plugin platform, Solid pods or ActivityPub.** It is the plan agents follow, together with the public pages it points to.

## 1. Sources of truth, in order

1. **The public pages** (`platform/*.md`, served at life-console.dev): *what* we're building and *why*. They are the plan.
   - [`platform/goals.md`](../platform/goals.md) (`/goals`): **the goals, one page**, each with "done when" and a status. Start here; update a goal's status when it changes.
   - [`platform/whitepaper.md`](../platform/whitepaper.md) (`/whitepaper`): the design. Part 1 plugins, part 2 Solid and ActivityPub.
   - [`platform/roadmap.md`](../platform/roadmap.md) (`/roadmap`): the order of work.
   - [`platform/plugins-sdk.md`](../platform/plugins-sdk.md) (`/plugins/sdk`): manifest fields, extension points, `lc.data`, events, reminders, connections, versioning.
   - [`platform/plugins-vocabulary.md`](../platform/plugins-vocabulary.md) (`/plugins/vocabulary`): types, traits, links, tag trees, events.
   - [`platform/plugins-the-life-console-way.md`](../platform/plugins-the-life-console-way.md): the culture plugins follow.
   - [`platform/manifesto.md`](../platform/manifesto.md): the principles to check a design against.
2. **This file:** *how* to build it against today's code: phases with "done when", known gaps, engineering constraints, decisions that must not be re-opened.
3. **`CLAUDE.md`:** the rules that protect live data. They always win.

**Keep them in step.** When a decision changes, or a phase is built, update the public page *and* this file in the same branch. A page that describes something as planned must say so (`status:` in its front matter); when a part ships, change its wording from "will" to what exists.

## 2. Decisions already made (don't re-open them without the owner)

| Decision | Detail |
|---|---|
| Two tiers now, a third later | **Core** (ours, in the repo, may have server code) and **Public** (anyone, from the registry, runs in the app with the same power, no server code). **Secure** (sandboxed, enforced) is future work |
| pi-style freedom | Tiny kernel (accounts + trusted page, sync + the data door, registry + consent, safe mode). Everything else, Core screens included, is a replaceable plugin. The SDK is a convenience, not a cage; going around it is allowed and unsupported |
| Consent, not enforced permissions | Four moments: enabling Public plugins, install, update, account actions. Made on a trusted page on its own origin that never loads plugins; the server requires a one-time confirmation from it. Don't reintroduce per-type or per-page permission systems for Public plugins |
| Data only through `lc.data` | Every plugin, Core included. It protects integrity, not secrecy |
| Registry only | No installs from links or files, self-hosted included. Hugging Face style: anyone publishes, public or private, versions immutable (content hash), automated checks, reports, pulling a version disables it everywhere |
| Harmony is culture | "Use before you make", "extend before you fork": docs, examples and the workshop AI follow them; the registry gives hints and a "Works with everything" mark, never blocks |
| Plugins extend the taxonomy | Types, tags, links, traits, events, `sameAs`, in their own namespace; one merged taxonomy per account |
| Plain JSON taxonomy | Five ideas (types, kind of, traits, tags, links) + `sameAs`, dotted names (`core.Todo`). No RDF inside; JSON-LD can be generated as an export |
| No third-party compute on our servers | Reminders are data (`computeEvents` reads them); background work = sync on open; later, GitHub Actions-style metered jobs with self-hosted runners first |
| Write-only vault | Keys pasted once on the trusted page, never shown again; the server attaches them per fixed site |
| Solid + ActivityPub (later) | Life Console ↔ pod over Solid (the pod is the source of truth for the person's data; logins, sessions, push devices, vault stay in Postgres); Life Console ↔ other servers over ActivityPub; other servers never touch the pod |
| Not now | AT Protocol, DIDs/portable identity, separate Solid server holding a copy, per-plugin domains |

## 3. Phases

Each phase ships on its own and needs the owner's go-ahead. Order agreed: phases 0 to 3 first; the registry after a few Core plugins show people want plugins.

| # | Phase | Done when | Status |
|---|---|---|---|
| 0 | Plugins on paper: Habits, the research hub, a Strava integration written against the SDK and vocabulary | Every gap below has an answer | Done: platform/plugins-*.md, vocabulary v1 in src/sdk/vocabulary.js |
| 1 | One SDK: grow `defineModule` into the plugin API (slots, fields, events, settings, view types, `replaces`); Core modules move onto it; clashes stop throwing; merged taxonomy loads | Every screen, the sidebar, shortcuts and the theme are plugins; screenshot + keyboard baseline unchanged | Built (first version) |
| 2 | Trusted page + confirmation tokens + safe mode; token creation, email/password, export, delete behind it | No script in the app page can do those actions | Built (first version) |
| 3 | The data door: `lc.data.*` over core records (through store helpers) and plugin types (`entities`, `relations` tables, server record API); schema checks, events, activity trail, grouped undo | Plugins store and compose data through one interface | Built (first version) |
| 4 | Registry + Public plugins: publishing, hashed versions, cards, checks and hints; loader, consent screens, pinned updates, Settings → Plugins | Anyone can publish; installing takes one informed yes | Built (first version) |
| 5 | Write-only vault + connections | Integrations without exposing keys | Built (first version) |
| 6 | Workshop + AI authoring (demo data on a separate origin) | Describe-to-plugin without touching the real planner | Built (first version) |
| 7 | Registry social layer: public plugin pages, downloads, reports | The growth loop | Partly: downloads, reports, pulling and the Works-with-everything mark are built; public plugin pages on life-console.dev are not |
| 8 | Solid storage, ActivityPub sharing, move anywhere (whitepaper part 2) | Two servers share, edit, revoke and move | Built (first version) |
| later | Plugin compute (GitHub Actions-style); Secure tier; in-app AI drafting; Core screens on `lc.data`; the pod as the source of truth (today Postgres keeps the working copy and the pod is written after it); a desktop build | | |

## 3b. Where the code is (first version, branch feature/plugins-manifesto)

| Part | Files | Tests |
|---|---|---|
| Vocabulary, data door | `src/sdk/vocabulary.js`, `src/sdk/data.js` | `test/platform.test.mjs` |
| Registry (registry.js), runtime, slots, safe mode | `src/sdk/registry.js`, `src/sdk/index.js`, `src/sdk/lc.js`, `src/sdk/loader.js`, `src/sdk/manifest.js`, `src/sdk/mount.js`, `src/components/PluginSlot.vue`, `PluginPart.vue`, `src/views/PluginPage.vue` | `test/registry.test.mjs` |
| Forks and suggestions (only an author changes an extension; others fork it and suggest versions, the author reviews a diff and accepts by publishing), previews before install, likes, installs | `server/registry.mjs` (`propose`, `proposals`, `decline`, `like`, `details`), tables `plugin_likes`, `plugin_proposals`, `plugin_packages.forked_from`; `src/components/ExtPreview.vue`, `src/views/PluginsHub.vue`, `src/views/Workshop.vue` | `test/plugins.test.mjs` |
| Live workshop for AI apps (Claude edits the draft over MCP; the open workshop shows it and its preview reports back; installing still on the trusted page) | `server/mcp.mjs` (POST `/mcp`, JSON-RPC, tools `guide`, `list_extensions`, `open_extension`, `read_draft`, `write_draft`, `edit_draft`, `use_draft`; managing: `search_extensions`, `extension_info`, `publish_extension`, `update_listing`, `like_extension`, `remove_extension` and switching off at once; `install_extension` (install or update) and switching on ask the person, who confirms on the trusted page from a request in any open console page, `GET /api/live`, `src/live.js`), `server/workshop-live.mjs` (in-memory room per account; `GET /api/workshop/live` events, `POST /api/workshop/live/draft|result`), `src/sdk/live.js`; token scope `api_tokens.scope = 'extensions'` made on `/trust?do=claude` (opens `/mcp` only). Drafts are also checked on the server (syntax and the publishing rules, never run) so Claude isn't blind with the workshop closed; publishing a new draft takes its name from the manifest title. **Server previewer** (optional; `previewer` compose service, a pinned `chromedp/headless-shell` on an internal network, `PREVIEWER_URL`): `server/previewer.mjs` drives it over the DevTools protocol (Node's WebSocket, no dependency) and opens the same `preview.html`, served by the app itself over that connection (`Fetch.fulfillRequest` from `dist/`; every other request fails at once, so the browser never touches the network), one throwaway browser context per run; write/edit return its result with no browser of the person's, and `preview_draft` adds screenshots (phone/desktop, dark/light) and steps (click, type, key, drag, wait; selectors pierce shadow roots, `text=`). Its results are kept like the workshop's (`live.report(…, { byServer: true })`, so the draft still loads when the workshop opens) | `test/plugins.test.mjs` (the previewer test runs with `PREVIEW_CHROME=<chrome binary>` after `npm run build`) |
| Planner access for Claude (a **separate permission** from the workshop, for privacy) | `server/mcp-planner.mjs` (pure: `today`, `find`, `addTodo`, `updateTodo`, `addDeadline`; nothing is ever deleted; a task with subtasks can't be completed or scheduled), tools `today`, `find_in_planner`, `add_task`, `change_task`, `add_deadline` in `server/mcp.mjs`. `/trust?do=claude-planner` adds `planner` to the same token (`scope = 'extensions planner'`, `auth.setTokenScope`, which never empties a scope), `/trust?do=claude-planner-off` takes it away, and connecting Claude again starts without it. Edits go through `planner.save({ mutate })` with device `Claude`, so snapshots and sync work as for the notification's Mark done. Without the scope the tools answer with the link to ask. Settings → *Claude* (shown once Claude is connected; `GET /api/claude` → `{connected, planner}`) shows it and links to the trusted page to turn it on or off | `test/plugins.test.mjs` |
| An installed extension's data for Claude (same `planner` permission: it is planner data) | `server/mcp-extdata.mjs` (pure: `listData`, `changeData`), tools `extension_data` and `change_extension_data` in `server/mcp.mjs`. Only that extension's own types (`<ns>.*` in `state.entities`), only when it's installed; changes are all or none; `id`, `type`, `by`, `createdAt` never change; delete only records it made (their links go too). Same `planner.save({ mutate })` path as the planner tools. On the client, `src/sdk/lc.js` emits `record.changed` (`op: 'sync'`) when entities change by sync rather than through the door, so open extension pages redraw. Found dogfooding tj-coding/nisa: Claude could write the extension but not see or fill in the person's packages | `test/plugins.test.mjs` |
| **Live test** (a draft on the real planner, for trying it for real while Claude edits it) | Consent on `/trust?do=dev-test` (Claude can only ask: MCP `live_test`; it may switch it off itself). At most 60 minutes, saved with the drafts, so it carries on through a restart until the end the person agreed to (never longer). One test can hold several drafts (two sessions on two extensions): a draft joins with its own consent (`/trust?do=dev-test&slug=…`, which says it joins and keeps the test's end and snapshot); `live_test off` takes only that draft out, the bar's Stop ends them all. `planner.checkpoint()` snapshots the planner first; the console's amber *Live test* bar has Stop and Stop and undo (`POST /api/workshop/dev/stop {undo}` restores the snapshot), and stopping reloads the page, the only way to stop the draft's code. `GET /api/workshop/dev` (status) and `GET /api/workshop/dev/code/<key>.js` (session only, the current draft only, refused when it fails the publishing checks). `src/sdk/loader.js` loads it in place of the installed version it edits and reloads it on each edit (`dev` events on `/api/live`), running other extensions' `start()` only once. Never in safe mode. `open_extension` now opens on the server (installed version, else the newest) with no workshop needed | `test/plugins.test.mjs`; end to end in Chrome (edit shows without a reload; Stop reloads) |
| **Extensions in several files, curated libraries, saved drafts** | `src/sdk/files.js` (acorn: `checkFiles` (names, entry `index.js`, syntax, imports only `./own.js` or `LIBS` like `lc:d3`, no cycles), `canonical`, `rewriteImports`, `order`). `plugin_versions.files` (jsonb, null = one file in `code`; migration 0010): one hash over all files (`filesHash`; one file hashes as before), `checkFilesCode` runs the automated checks per file. Served at `/api/registry/code/<hash>/<file>.js` (relative imports resolve; `lc:` imports rewritten to `/vendor/…`; `?raw=1` as published, for upstream copies, which re-check the hash; an older upstream's one-file `/code/<hash>.js` still works), `GET /api/registry/files/<hash>` for the workshop. Libraries: `scripts/vendor.mjs` bundles pinned npm packages into `public/vendor/` at build. Preview: files become blob-URL modules in dependency order. Drafts: `workshop_drafts` (migration 0011), loaded by `live.ensure(uid)`. MCP: `write_draft {files}`, `write_file`, `delete_file`, `edit_draft {file}`. Workshop: a file tab row over the editor | `test/files.test.mjs`, `test/plugins.test.mjs`; Chrome end to end (workshop preview, live test with d3) |
| **One draft per extension** (two Claude sessions, or Claude and you, on different extensions never overwrite each other) | `server/workshop-live.mjs`: a room holds `drafts` (slug → draft, at most 12) and `current` (what the workshop shows); saved in the same `workshop_drafts` row as `{ v: 2, current, drafts }` with the current draft's fields also at the top level, so a rollback still reads one draft (no migration). MCP sessions: `initialize` returns `Mcp-Session-Id`; which draft each session works on is saved with the drafts (at most 40 sessions per account), so a session carries on after a restart without reconnecting. Draft tools take `name`; without it they use the session's draft, else the only one, else refuse and list them; clients without a session id get the only draft, or are refused when there are several (never a guess). Reading by name doesn't adopt it. A live test stays on the draft it was consented for (`dev.slug`, `live.devDraft`). Workshop: a draft switcher (shown with 2+ drafts), `POST /api/workshop/live/select|discard {slug}`, a rename moves the draft (`was`), and Claude's edits to another draft don't pull you away while you type. The "talks to sites it doesn't mention" preview warning now reads the manifest's `says` for every file | `test/plugins.test.mjs` (two sessions, switch, rename, discard, restart) |
| **Lean on the AI's context** (MCP replies cost the AI tokens) | `read_draft` and `open_extension` return file names and sizes plus the preview, not the code: `read_draft {file}` for one file, `{files: true}` for all. `list_drafts`: the drafts, who changed each, which is this session's, which are under a live test. `preview_draft`: final screenshots by default only without steps (mid-way `{screenshot}` steps always come back), one screen high (`fullPage` for all of it), at 1 CSS pixel per pixel (a phone shot is 390 wide, not 780). The instructions say so | `test/plugins.test.mjs` (summary, one file, image sizes; the previewer test needs `PREVIEW_CHROME`) |
| Look kit (native look for every part; taught in the workshop prompt) | `src/sdk/kit.js` (used by `mount.js`, `src/preview/main.js`, `src/sdk/prompt.js`) | browser check |
| Reminders as data | `server/schedule.mjs` (`remindsOn`, `state.reminders`) | `test/platform.test.mjs` |
| Plugin registry (server) | `server/registry.mjs` | `test/plugins.test.mjs` |
| Trusted page, consent | `server/consent.mjs` (`/trust`, `/trust/oauth`) | `test/plugins.test.mjs`, `test/opendata.test.mjs` |
| Vault, connections, OAuth | `server/vault.mjs`, `server/oauth.mjs` | `test/plugins.test.mjs` |
| Internet for extensions (`lc.net.get`): public data from the sites `says.internet` names, fetched by the server (no CORS), installed + switched-on version only, https GET, no private addresses (checked on the connection), 2 MB, 15 min cache. Not a boundary between in-page extensions; keys go through connections | `server/netfetch.mjs`, `POST /api/net/fetch` | `test/netfetch.test.mjs`, `test/plugins.test.mjs` |
| Plugins screen, workshop, sharing screen | `src/views/PluginsHub.vue`, `Workshop.vue` (+ `preview.html`, `src/preview/main.js`), `Sharing.vue`, `modules/plugins/` | Chrome end to end (manual script) |
| **Files for extensions** (`lc.files`: figures, tables, PDFs too big for the document; gap G5 for files) | `server/files.mjs` (table `ext_files`, migration 0012: bytes in Postgres, so the daily dumps hold them; 10 MB a file, 500 MB an account; uploads as JSON base64 so the same-origin JSON check applies; only an installed, switched-on extension uploads, and only its own files are listed or deleted; reads by id need only the owner's session; inline only for images, PDF and plain text, SVG under a sandbox CSP), routes `GET|POST /api/files`, `GET|DELETE /api/files/<id>`; client `src/sdk/filesClient.js` (`serverFiles` in `lc.js`, `memoryFiles` in the preview). Not yet in the JSON export or the pod | `test/extfiles.test.mjs` |
| **Research lab** (the first extension incubated in the repo: extension → Core → Academia) | `extensions/lab/` (types `lab.Project`, `lab.Question` kind of `core.Goal`, `lab.Experiment` kind of `common.Experiment`, `lab.Evidence`; due dates as core Deadlines, next steps as Todos, evidence in `lc.files`; LaTeX figure/table snippets). Published with `scripts/publish-extension.mjs`. Named `lab` because the Core `research` placeholder holds that namespace | `test/lab.test.mjs`; Chrome end to end |
| Solid pod | `server/pod.mjs` (`/pods/<handle>/`) | `test/opendata.test.mjs` |
| ActivityPub | `server/federation.mjs` (`/.well-known/webfinger`, `/u/<handle>`, inbox, records) | `test/opendata.test.mjs` (two servers) |
| Database | migrations `0004_plugin_platform`, `0005_open_data` (additive) | |

## 4. Gaps to close (from writing plugins on paper)

| # | Gap | Fix | Phase |
|---|---|---|---|
| G1 | `state.routines` are plain strings with no ids | Migrate to records with ids (the Habits migration) | 1 |
| G2 | `computeEvents` only knows one-off times | `core.Reminder` with simple repeats | 1 |
| G3 | Computed fields (a habit's weekly progress) | `computed: true` in type definitions; never stored by others | 0 |
| G4 | Subtypes of core records stored in the planner document | `kindOf` + extra fields under `x.<plugin>`; Core screens treat it as the parent | 1 |
| G5 | Text-heavy plugin data | Server tables; decide offline behaviour | 3 |
| G6 | Rendering subtypes a screen doesn't know | Generic detail/edit view from the type definition and traits | 1 |
| G7 | OAuth for Strava, GitHub, Google | Core "Connections" for a few providers | 5 |
| G8 | Shared tags across plugins | `common.` tag trees, plugin-added tags with `sameAs`, registry hint for duplicates | 0, 4 |
| G9 | Duplicates when syncing from other services | `lc.data.upsert(type, { source, externalId }, fields)` | 3 |
| G10 | **Core ids are "highest + 1" (`T-123`, `DL-4`) and merge renumbers a clash**, which would silently re-point other plugins' links | Add a random `uid` to core records (optional field, no schema bump) and point links at it | 1 |
| G11 | Plugins extending the taxonomy | Per-account merged taxonomy; terms of removed plugins kept while records use them | 1 |

## 5. Engineering constraints and known issues

- **`buildRegistry` throws on duplicates** (`src/sdk/registry.js`). Right for our code, wrong for third-party code: accidental clashes must be lost quietly by the later plugin; declared `replaces` wins after consent; safe mode restores Core.
- **Offline:** the planner document works offline; plugin types in server tables don't. Small plugin data can stay in document namespaces (`state.modules`).
- **Document size:** `x.<plugin>` fields sync with every edit and live twice in localStorage; cap them per plugin.
- **Export and snapshots** cover the document only; plugin tables must be added.
- **The UI framework is part of the API:** offer a component kit and `mount(element)` so plugins survive Vue upgrades; slots render in a Shadow DOM by default, opt-out for themes.
- **SDK version ranges** per plugin version (self-hosted servers run older releases); CI loads the most-installed plugins before each release; a break in the stable SDK blocks the release.
- **Supply chain:** two-factor sign-in to publish; hold and extra checks for new versions of widely installed plugins; update screens highlight new sites and replacements.
- **Startup:** lazy-load plugins per screen and slot; show size on the card.
- **Impersonation:** reserved names, verified publishers, Core marked as Core.
- **Support:** the issue form attaches installed plugins and offers safe mode first.
- **Plugins are switched on per account;** editions may recommend plugins.
- **The Mac app ignores plugin data.**
- **Solid (later):** the seam is `server/planner.mjs` (`get`, `version`, `save`, `revisions`, `restore`); the version check maps to ETag + `If-Match`. Browser and Mac app keep talking only to the Life Console server. Keep a derived index in Postgres for the scheduler and search. Record URLs must be pod-shaped from day one (`/u/<name>/r/<uuid>`).
- **ActivityPub (later):** share = record in the owner's pod + `Offer` with a link (and a copy for plain fediverse servers); Life Console peers fetch live with signed requests; edits arrive as `Update`; revoke = stop answering + `Undo`. Nothing federates unless the person shares it.
