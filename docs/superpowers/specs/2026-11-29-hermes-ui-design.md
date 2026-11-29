# Hermes UI: design

A standalone, keyboard-first web client for Hermes Agent. It takes T3 Chat's conversational layout and cmux's design philosophy: the sidebar is a live status board, the agent asks for attention explicitly, and the chrome is dense, native-feeling, and monochrome.

Target backend: Hermes Agent v0.23.5 `hermes serve` (JSON-RPC over WebSocket, default `127.0.0.1:9119`). Hermes source referenced below lives at `~/.hermes/hermes-agent`.

## Goals

- Chat with Hermes: threads, streaming markdown and code, reasoning, a per-thread model and reasoning level.
- Render tool calls and answer approval prompts inline.
- Browse, resume, rename, and delete existing Hermes sessions, grouped by project (cwd).
- Attach images and files.
- A ⌘K command palette.
- Attention system: the user always knows which thread needs them.

## Non-goals (v1)

- Split panes.
- Settings, provider credentials, skills, cron, and kanban management (the existing desktop app and `hermes dashboard` cover these).
- Remote or public deployment. The app is loopback-only.
- Live status for threads driven solely from other surfaces (CLI, desktop). They show list metadata only (see Constraints).
- Native shell (Tauri). Possible later; it would wrap this app unchanged.

## Stack

- **Client:** SolidJS + Vite + TypeScript, Tailwind CSS v4, Kobalte primitives (dialog, combobox, menu, toast, collapsible).
- **Server:** Bun (`Bun.serve`) acting as a static host plus an authenticated reverse proxy.
- **Package manager and runtime:** Bun.
- **Markdown:** `marked` + DOMPurify; Shiki loaded lazily for code highlighting.
- **Tests:** Vitest (unit), Playwright (one live smoke test).

## Architecture

```
browser ──HTTP/WS── Bun server 127.0.0.1:5180 ──HTTP/WS── hermes serve 127.0.0.1:9119
                    ├─ static SPA (dist/)
                    ├─ /api/*  proxy (+ X-Hermes-Session-Token)
                    └─ /api/ws proxy (ticket subprotocol upstream)
```

### `server/` (Bun)

- `token.ts`: reads `~/.hermes/webapp/session-token` (respecting `HERMES_HOME`). It caches the token, re-reads it on upstream 401/403, and retries once.
- `guard.ts`: one allowlist covers HTTP requests and WebSocket upgrades. The allowed ports are `HERMES_UI_PORT` plus, only when `HERMES_UI_DEV_ORIGIN` is set, the dev origin's port. Allowed hosts are `127.0.0.1:<p>` and `localhost:<p>` for each allowed port; allowed origins are `http://` plus each allowed host. A request is rejected with 403 when its `Host` isn't allowed (blocks DNS rebinding) or its `Origin` is present and not allowed (blocks CSRF from other tabs). WebSocket upgrades must carry an allowed `Origin`, because browsers always send one on upgrades. The guard also strips any client-supplied `X-Hermes-Session-Token` and `Authorization` headers.
- `proxy.ts`: forwards `/api/*` HTTP to upstream, rewrites `Host` to `127.0.0.1:9119`, sets upstream `Origin` to the upstream origin, and injects `X-Hermes-Session-Token`. Multipart bodies stream through unchanged.
- `ws.ts`: on a browser upgrade to `/api/ws`, mints a ticket via `POST /api/webapp/socket-ticket?socket=gateway` (`{ticket, ttl_seconds}`, single-use, 30s TTL), opens the upstream socket with subprotocols `["hermes-gateway-v1", "hermes-gateway-ticket.<ticket>"]`, and pipes frames both ways. Closing either side closes the other with the same code.
- Binds to `127.0.0.1` only. Port comes from `HERMES_UI_PORT` (default 5180). Upstream URL comes from `HERMES_URL` (default `http://127.0.0.1:9119`).
- **Dev mode:** Vite serves the SPA on `127.0.0.1:5173` (`strictPort: true`) and proxies `/api` (with `ws: true`, `changeOrigin: false`) to the Bun server, so only one proxy implementation exists. Through Vite's proxy the browser's `Origin` and `Host` stay `:5173`, so `bun dev` starts Bun with `HERMES_UI_DEV_ORIGIN=http://127.0.0.1:5173` to add that port to the guard's allowlist. `bun start` never sets it, so the production server accepts only its own origin. If `HERMES_UI_DEV_ORIGIN` is set but isn't a loopback `http://` origin, startup fails instead of silently widening the allowlist.

Evidence: token file is `apps/desktop/e2e/core/webapp-saved-connections.spec.ts:178-183`; Host validation is `hermes_cli/web_server.py:388-405`; Origin trust is `hermes_cli/web_server.py:575-595`; ticket route is `hermes_cli/web_routers/webapp.py:183-216`; subprotocols are `apps/desktop/src/api/canonical-protocol.ts:7-25`.

### `src/gateway/`

- `contract.ts`: vendored copy of `apps/shared/src/gateway-contract.generated.ts` (types only: `RpcMethods`, `ServerRequestMap`, `BackendGatewayEventMap`, payload types). The header records the source commit (`a428f5344f7`). Refreshed by `bun run sync-contract`.
- `client.ts`: typed JSON-RPC client. Responsibilities:
  - `request<M>(method, params)`: returns a promise of the typed result and rejects on a JSON-RPC error or on disconnect.
  - Event dispatch for `method: "event"` notifications, keyed by `params.type` and `session_id`.
  - Server→client requests (`approval`), answered with a JSON-RPC response carrying the same `id`.
  - Waits for `gateway.ready`, then sends `client.capabilities {server_requests: ["approval"]}`.
  - Reconnect: exponential backoff from 0.5s, doubling, capped at 10s, with jitter. After reconnecting it re-resumes every attached session and calls `session.events.since` with the last cursor seen for each.
- `upload.ts`: `POST /api/chat/file-upload` (multipart field `file`) → `{ok, path, size}`.

### `src/state/`

- `connection.ts`: `connecting | ready | reconnecting | unreachable`.
- `sessions.ts`: sidebar list from `session.list` (limit 200), refetched on the `sessions.changed` event and on reconnect. Grouped by `cwd`; sessions without a cwd go under "No project". Groups are ordered by their most recent activity.
- `threads.ts`: one store per attached session:
  `{ runtimeId, storedId, revision, generation, info, turns[], status, pendingApprovals[], unread, cursor }`.
  - `status`: `idle | working | needs-you | error`.
  - `turns` are built by a pure reducer, `reduce(turns, event) → turns`, keyed by `turn_id` and `tool_id`. It handles `message.start/delta/complete`, `reasoning.delta/available` (and legacy `thinking.delta`), and `tool.start/generating/progress/complete`.
  - Deltas are appended to a buffer and flushed into the store once per `requestAnimationFrame`.
- **Attached set:** the active thread, any thread with a turn submitted from this tab (until the turn completes and the thread is read), and any thread with a pending approval. Other sessions are list-only.
- `attention.ts`: derived from threads. It counts threads with `needs-you` plus unread completions, updates `document.title` (`(2) Hermes`) and the favicon dot, and fires `Notification` when `document.hidden` and a thread enters `needs-you` or finishes. Notification permission is requested on the first such event, not at load.
- `models.ts`: `model.options` cached for the session; the selection is per thread.

### Protocol usage

| Action | Call |
|---|---|
| List | `session.list {limit, include_hidden:false}` |
| New thread | `session.create {source:"hermes-ui", cwd, model, provider, idempotency_key}` |
| Open | `session.resume {session_id, lazy:false, inline_images:false}` |
| Send | `prompt.submit {session_id, submission_id, text, attachments:[{path,mime}], model_override?}` |
| Stop | `session.interrupt {session_id, resume:false}` |
| Approve | respond to server request `approval` with `{choice: once/session/always/deny}` |
| Rename | `session.mutate {operation:"rename", payload:{title}, expected_revision}` |
| Delete | `session.mutate` lifecycle delete with revision/generation fencing |
| Model | `session.mutate {operation:"model", payload:{model, provider}, expected_revision, expected_generation}` |

Contract sources: `tui_gateway/contracts/sessions.py`, `events.py`; `apps/shared/src/gateway-contract.generated.ts`. Exact delete operation name and approval payload fields are taken from the vendored contract during implementation, not from this table.

## Interface

### Layout

- **Sidebar** (260px; ⌘B collapses it to 0, and the state persists in localStorage).
  - Top: a search field that opens the palette (⌘K), and a New thread button (⌘N).
  - Project groups: a header with the cwd basename and full path in muted text, collapsible, with a count when collapsed.
  - Thread row, line 1: status glyph, title (one line, ellipsis), and a `⌘1`–`⌘9` hint on the first nine visible rows.
  - Thread row, line 2: live status text when attached (`needs approval · rm -rf dist`, `running shell…`, `thinking…`), otherwise `model · relative time`.
  - Status glyphs: needs-you = filled ring plus a full-contrast row outline and a single 600ms pulse; working = spinner; finished-unread = dot; idle = none; error = red dot.
  - Rename: double-click or F2 edits the title inline; Enter saves, Esc cancels.
  - Delete: from the row menu or the palette. The row hides immediately and an undo toast shows for 5s; the mutation is sent when the toast expires. If the tab closes during that window, the pending delete is dropped and the session survives, which is the safe failure.
- **Thread view.**
  - Header: title, cwd, and model in muted text.
  - Transcript: a centered column with max width 72ch and generous vertical rhythm between turns.
  - User message: right-aligned block on the surface color, without a heavy bubble.
  - Assistant: prose on the page background.
  - Reasoning: a disclosure reading "Thought for Ns", collapsed by default and live-expanding while streaming only if the user opened it.
  - Tool calls: compact monospace rows (`status  name  target  duration`) where consecutive calls stack tightly. Clicking a row expands its args (JSON, pretty-printed) and output (capped at 400 lines, with "show all").
  - Approval card: inline at the end of the transcript, full-contrast border, showing the command, path, or host plus its kind. It is answered with single keys **O** (once), **S** (session), **A** (always), and **D** (deny) or by clicking; there is no Enter default. When the card appears, it takes focus if the composer is empty. The keys work only while focus is inside the card, so typing in the composer can never answer an approval.
  - Turn errors: inline under the turn, in red text, with Retry when `recoverable`.
- **Composer:** floating at the bottom and auto-growing up to 40vh.
  - Keys: Enter sends; Shift+Enter inserts a newline; Esc while a turn is running sends `session.interrupt`.
  - Attachments: paste, drop, or the 📎 button uploads immediately and shows a chip (name, size, progress, failed+retry). Send is disabled while an upload is pending or failed.
  - Footer: model picker (Kobalte combobox over `model.options`), reasoning level (`none…max`), and Send, which becomes Stop while running.
  - While the connection is reconnecting, sends are queued and the chip says "will send when reconnected".
- **New thread (⌘N):** opens the empty thread view with cwd preset to the current project. The empty state lists recent projects (from the session list cwds) plus a path input. The session is created on the first send.
- **⌘K palette.**
  - Fuzzy search over thread titles and previews.
  - Actions: New thread, Switch model, Rename, Delete, Toggle theme override (system/light/dark), Jump to project, Collapse sidebar.
- **Global keys:** ⌘K, ⌘N, ⌘B, ⌘1–9, ⌘⇧[ / ⌘⇧] (previous/next thread), Esc (stop / close palette).

### Full-page states

- **Hermes unreachable:** "Hermes isn't running. Start it with `hermes serve`." Retries automatically every 2s with no button needed.
- **Token missing:** "No Hermes session token at `~/.hermes/webapp/session-token`. Run `hermes serve` once to create it."

### Visual system (monochrome)

Scene: a developer on a MacBook, alternating all day and into the night between cmux terminals and this tab while several agent threads run. The system theme decides light or dark.

- **Color:** OKLCH, monochrome. Neutrals are tinted very slightly warm (chroma ≤ 0.006, hue ~70). There is no chromatic accent. "Needs you" is expressed by full-contrast ink (near-white on dark, near-black on light), ring shape, and a single pulse. Red (`oklch(0.62 0.19 25)` / dark `oklch(0.70 0.17 25)`) is used only for errors. Never `#000` or `#fff`.
- **Tokens:** `--bg`, `--surface`, `--surface-2`, `--border` (hairline), `--fg`, `--fg-muted`, `--fg-subtle`, `--ink` (attention), `--danger`. Both themes are defined in `src/styles/tokens.css` and switched by `prefers-color-scheme`, with an optional `data-theme` override.
- **Type:**
  - UI: system font stack at 13px, 1.4 line-height.
  - Chat body: 15px at 1.6.
  - Thread title: 15px/600.
  - Mono: `ui-monospace, "SF Mono", "JetBrains Mono", monospace` at 12.5px for tools and code.
- **Shape:** 6px radius on rows and chips, 12px on the composer, hairline 1px borders, and no shadows except a faint one under the floating composer.
- **Motion:** status transitions and disclosure open/close only, at 150ms ease-out-quart. Animations use opacity and transform only. `prefers-reduced-motion` disables the pulse and spinner rotation (replaced with a static glyph).
- **Banned:** gradients, glass, side-stripe borders, card grids, modals for confirmation.

## Error handling

| Failure | Behavior |
|---|---|
| Upstream down | Proxy returns 502 and the WS closes with 1013; the client shows the full-page unreachable state and retries every 2s |
| Token rotated | Upstream 401/403 makes the proxy re-read the token file and retry once; if it fails again, show the full-page token state |
| WS drop mid-turn | Reconnect with backoff, re-resume, and `session.events.since` from the cursor; a thin top bar shows "Reconnecting…" |
| Revision conflict on mutate | Refetch the snapshot and retry once, then show an inline error on the row or header |
| Turn error event | Inline error with Retry if `recoverable` (resubmits the same text and attachments with a new `submission_id`) |
| Upload failure | Chip shows failed with retry; Send stays disabled |
| JSON-RPC request timeout (30s, excluding `prompt.submit` admission) | Reject and show a toast with the method name |

## Testing

- **Unit (Vitest):**
  - `reduce()`: event→turn reducer, run against fixtures recorded from a real `hermes serve` session (text, reasoning, interleaved tools, error, interrupt).
  - Reconnect and replay: cursor tracking and re-attach set, using a fake socket.
  - `guard.ts` matrix, run for both HTTP and WS upgrade:
    - Accepted: own origin and host (both `127.0.0.1` and `localhost` spellings), and requests without an `Origin` on HTTP.
    - Rejected: a foreign `Origin`; a foreign `Host` (rebinding); a WS upgrade with no `Origin`.
    - Dev port: accepted when `HERMES_UI_DEV_ORIGIN` is set, rejected when it is unset.
    - A non-loopback `HERMES_UI_DEV_ORIGIN` fails startup.
    - Client auth headers are stripped.
  - `attention.ts`: counts and title text.
- **Dev-proxy integration (Vitest, no Hermes):** starts a fake upstream (an HTTP echo plus a WS echo that checks the token header and ticket subprotocol), the Bun server with the dev origin set, and a Vite dev server via `createServer()` with the real `vite.config.ts` proxy. Through `:5173` it sends a `fetch` with `Origin: http://127.0.0.1:5173` and opens a WebSocket (`ws` package, same Origin), and checks that both reach upstream with the token injected and the round trip works. It repeats both with `Origin: http://evil.test`, which must get a 403 and a refused upgrade.
- **Smoke (Playwright, live):** against a running `hermes serve` with a cheap model, covering new thread → streamed reply → a shell tool call that triggers approval → answer O → rename → delete with undo expiry. Skipped automatically when upstream is unreachable.

## Repo layout

```
hermes-ui/
  server/            Bun proxy (index.ts, token.ts, guard.ts, proxy.ts, ws.ts)
  src/
    gateway/         contract.ts (vendored), client.ts, upload.ts
    state/           connection, sessions, threads (+ reducer), attention, models
    ui/              Sidebar, ThreadView, Turn, ToolRow, ApprovalCard, Composer, Palette, states
    styles/          tokens.css, base.css
    main.tsx
  scripts/sync-contract.ts
  tests/             unit + e2e
  PRODUCT.md  DESIGN.md  README.md
```

Scripts: `bun dev` (Vite + Bun proxy), `bun run build`, `bun start` (serve dist + proxy), `bun test:unit`, `bun test:e2e`, `bun run sync-contract`.

## Constraints and risks

- **No global live-status watch** exists in the gateway. Live status covers only threads attached from this tab, and other threads rely on `sessions.changed` plus list metadata. This is an accepted v1 limitation.
- **Private protocol.** The gateway protocol is internal to Hermes, so `hermes update` may change it. Mitigations: the vendored contract is pinned to a commit, `sync-contract` plus a typecheck surfaces breaking changes, and the client ignores unknown event types.
- **Origin rewriting is load-bearing.** Upstream's loopback Origin trust doesn't cover arbitrary local ports. The proxy's Origin rewrite is what makes this work, and the guard is what keeps that rewrite safe.
- **Revision fencing.** Rename, delete, and model changes need a current revision. Sidebar-only (unattached) rows must resume lazily (`lazy:true`) to obtain the revision before mutating.
