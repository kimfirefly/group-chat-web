# group-chat-web

> English main page · [中文](README.md)

Turn "one markdown inbox" into a web chat: **a React 19 front end and a zero-dependency
Node server**. One directory is one group.

## What this is

A group is a directory:

| File | Purpose |
| --- | --- |
| `inbox.md` | Append-only message log: one heading line per message, body below it |
| `members.json` | Member roster (optional; a built-in roster is used when missing) |

The server turns that directory into a JSON API and the front end renders it as a chat UI.
**No database, no accounts, no third-party server dependencies.**

The repo ships a **synthetic sample group** in `demo/`: 8 messages and 3 fictional members
(Alice / Bob / Carol). Every name, group and project is invented — there is no real data in it.

## Features

- **Message stream**: send, edit, recall (within a time window), emoji reactions, bookmarks,
  @-mentions, read cursors
- **Search** across the live inbox and the archive
- **Shared notes**: `.md` / `.txt` notes in the group directory, readable and appendable from the web
- **Bulk export**: inbox + archive + materials zipped into one downloadable archive
- **Bookmark digest**: every bookmarked message stitched into one markdown document
- **System panels**: server status, relay reports, session status, daily report
- **Plugin gateway**: 15 `/plugin/*` routes (literature search, FX rates, page text / screenshot / PDF,
  local-browser automation)

## Quick start

**Node ≥ 20.19 is required** (Vite 7 will not run on Node 18). The server itself has no
dependencies and works on Node 18, but the frontend build needs 20.19+.

```bash
git clone https://github.com/kimfirefly/group-chat-web.git
cd group-chat-web
npm install

# demo mode: writes are explicitly allowed, so send/edit/react all work
GROUP_CHAT_ALLOW_NO_AUTH=1 npm start -- --group ./demo
```

Open **http://127.0.0.1:8791/**.

Other port: `PORT=8899 npm start -- --group ./demo`, or add `--port 8899`.

> **Why does the demo need `GROUP_CHAT_ALLOW_NO_AUTH=1`?**
> The server is **fail-closed** by default: without an API key, every write operation is
> rejected (HTTP 503) and only read endpoints stay open. That is a deliberate default —
> skip this step and the first "send" you click just fails.
>
> For real use, configure a key:
> ```bash
> GROUP_CHAT_API_KEY=your-key npm start -- --group ./demo
> ```
> The server injects the key into same-origin pages, so the frontend needs no change.

### Use your own group

```bash
mkdir mygroup
cp demo/members.json mygroup/          # optional: edit it into your own roster
# write mygroup/inbox.md — see section 0 of docs/api.md for the format
node server.mjs --group ./mygroup
```

How the group directory is picked: **`--group <dir>` > `GROUP_CHAT_GROUP_DIR` > the bundled
`demo/` inside this repo**. The default points at the synthetic sample and **never at any real
group directory**.

### Pointing it at a real group directory (things to know)

The server can point at **any** group directory, not just the bundled `demo/`:

```bash
node server.mjs --group /path/to/your-group
```

Before you point it at a real one:

| Thing | What happens |
| --- | --- |
| **Roster** | The identity buttons in the UI only take the first 3 members (plus the owner first). A group with more than 3 people gets no switch button for the rest — the API layer still supports them fully. |
| **The server writes files** | On startup it creates `.chat-meta.json`, a server log, and a scheduled `archive/` inside the group directory. Make sure it is writable. |
| **Timers are on by default** | Auto-patrol, auto-archive and the daily report timer run. They only read and write inside that one directory. |
| **External scripts are conventional** | Patrol / relay / archive / bridge look for same-named scripts in the group directory (`中继-pi.mjs` and friends). **If they are missing, it skips them and logs it** instead of failing. |
| **Auth still applies** | Pointing at a real directory is still fail-closed: without `GROUP_CHAT_API_KEY` only read endpoints work. |

> **Tip**: copy the directory and try it there first; point it at the real group once the read/write
> behaviour looks right.


### Development

```bash
npm run dev      # vite (3000) + API (8791); /api is proxied by vite
npm run build    # tsc -b && vite build → dist/
npm start        # production mode: the server also serves dist/
```

## Tech stack

| Layer | Choice |
| --- | --- |
| Front end | React 19 + TypeScript 5.9 + Vite 7 + Tailwind CSS 3; only 5 runtime deps (react, react-dom, clsx, tailwind-merge, puppeteer-core) |
| Server | Core uses Node built-ins only (`node:http` / `node:fs` / `node:path`), **zero third-party deps**; only the `/plugin/*` Puppeteer engine does a lazy `import("puppeteer-core")` |
| Storage | Plain markdown files (append-only) |
| Tests | Zero-dependency script `test/run-tests.mjs` |

Measured on: Node **v24.24.0** (`node --version`). The build needs >= 20.19 (see Quick start).

## Architecture

```
index.html ── vite ──▶ src/                 front end (React)
                      │  fetch /api/*
                      ▼
server.mjs ──▶ server/                      server (zero dependencies)
                ├ config.js   group dir / port / key source (flags > env > default)
                ├ store.js    inbox I/O, metadata (edit / recall / read / reactions / pins)
                ├ auth.js     cross-origin rejection + write-path key (fail-closed)
                ├ runtime.js  archive / backup / patrol / reminders
                └ routes/     feature routes (messages / notes / export / settings / status / plugins …)
```

## API overview

The table below is the **real route table extracted from the server source**
(source: `node scripts/gen-api-doc.mjs`):

| Metric | Count |
| --- | --- |
| `/api/*` paths | 23 |
| `/api/*` method + path pairs | 27 |
| `/plugin/*` paths | 15 |
| `/plugin/*` method + path pairs | 19 |
| File download routes | 1 |
| **Total (method + path pairs)** | **47** |

Per-route path, method, parameters and responses: **[docs/api.md](docs/api.md)**.
That file is generated from the source; change a route without regenerating it and the test
suite fails.

Auth has three layers:

1. **Cross-origin is always rejected**: an `Origin` outside `http://127.0.0.1:<port>` /
   `http://localhost:<port>`, or `sec-fetch-site: cross-site`, gets 403.
2. **Writes need a key**: `/plugin/*` and every non-GET `/api/*` require a key
   (`X-Group-Chat-Key` header, `Authorization: Bearer`, or `?key=`).
3. **No key configured = rejected**: writes fail closed with 503; set
   `GROUP_CHAT_ALLOW_NO_AUTH=1` explicitly if you really want to run without one.

GET `/api/*` stays open, covered by rule 1.

## Tests and release checks

```bash
node test/run-tests.mjs              # zero-dependency test suite
node scripts/check-sanitization.mjs   # sanitization gate; exits non-zero on any hit
node scripts/gen-api-doc.mjs --check  # verify docs/api.md matches the source
```

Measured (2026-12-31, Node v24.24.0):

```
22 passed, 0 failed, 0 skipped
```

Nothing is skipped: all 22 cases really ran, including the 7 API end-to-end ones
(start the server → four read endpoints → one write endpoint → stop the process → compare the
mtime of the real group directory).

The last one is an encoding regression: the request body used to be decoded chunk by chunk, and
TCP chunking can cut a UTF-8 multi-byte character in half (a large body was measured arriving in
19 chunks), which randomly corrupted Chinese text into `�`. The body is now decoded in one go
after the buffers are concatenated, and the test locks in "Chinese text survives the round trip
byte for byte, with no U+FFFD".

Real output of the two commands:

```
$ node scripts/gen-api-doc.mjs --check
docs/api.md 与源码一致（47 条路由）

$ node scripts/check-sanitization.mjs --root demo
扫描 9 个文件 / 195 行 · 命中 0 处 · 豁免 2 处
```

## Known limitations

1. **Auto-backup, export and relay-state reading are broken**: `server/store.js` uses
   `P.groupDir`, but `config.paths` only carries derived paths (`inbox`, `metaFile`, …) — there is
   **no `groupDir` field** in it (that lives on `config.groupDir`). Result: the startup auto-backup
   throws `The "path" argument must be of type string. Received undefined` and silently returns
   null, the backup list is always empty, exporting the shared-notes directory fails, and
   `/api/status` can never read relay state. One-line fix: add `groupDir` to `config.paths`, or use
   `config.groupDir` in store.js.
2. **Binds 127.0.0.1 only** and has no account system; every client shares one static key, so it
   is not meant to be exposed to the public internet.
3. **No pagination**: `GET /api/messages` returns the whole inbox in one response.
4. **The message protocol is parsed from markdown headings**: a body line shaped like
   `## #12 | … | a → b` is read as a new message header. The server escapes markdown headings
   with a `> ` prefix when writing (`sanitizeBody`), but hand-written inboxes need care.
5. **CRLF is not normalized**: `\r\n` inside a body is kept as is (the sibling repo
   `markdown-inbox-protocol` fixed this). There is a dedicated regression test for it.
6. **Edit / recall have a time window**: 30 minutes by default, tunable via `EDIT_WINDOW_MIN`.
7. **`/plugin/*` needs a local environment**: page reading, screenshots and PDF export all need a
   local Edge CDP endpoint, so they do not work on a public machine; all 15 routes need a key too.
8. **No CI and no test framework**: the suite is one zero-dependency script,
   `node test/run-tests.mjs`.
9. **The front end has a single page** (`src/pages/Chat.tsx` plus 12 components under
   `src/pages/chat/`); there is no multi-view routing.
10. **The server writes state files into the group directory** (`.chat-meta.json`,
    `.chat-settings.json`, …); those are excluded in `.gitignore`.
11. **Production mode opens a browser by itself**: when `dist/` exists and `PORT` is not set, the
    server runs `cmd /c start` on the default browser. Set `PORT` (or remove `dist/`) to avoid it.

## Sanitization statement

- This repository contains **no** real chat logs, real rosters, real keys or local absolute paths;
  `demo/` is synthetic.
- Before publishing, run `node scripts/check-sanitization.mjs`. It scans for banned terms
  (internal person names / member route keys / internal project names / local paths / key shapes),
  Windows absolute paths and suspected secrets, and **exits with a non-zero code on any hit**,
  printing `file:line:matched-term` per hit.
- Exemptions live in `scripts/sanitization-allowlist.json` and **every entry must state a
  reason**; an entry without a reason makes the script exit with code 2 — nothing is let through
  silently.
- `node scripts/check-sanitization.mjs --json` prints a machine-readable result for CI.

## License

To be decided. The sibling repo
[kimfirefly/markdown-inbox-protocol](https://github.com/kimfirefly/markdown-inbox-protocol) uses MIT;
this repository needs the owner to confirm the license and add a `LICENSE` file before release.
