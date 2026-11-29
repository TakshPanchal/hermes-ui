# Hermes UI: design

A standalone, keyboard-first web client for Hermes Agent. It takes T3 Chat's conversational layout and cmux's design philosophy: the sidebar is a live status board, the agent asks for attention explicitly, and the chrome is dense, native-feeling, and monochrome.

Target backend: the **Hermes gateway** of Hermes Agent v0.23.5 — the same long-running process the TUI, CLI and Desktop attach to — over its canonical session protocol (`hermes-gateway-v1`, JSON-RPC over WebSocket). The gateway listens on a private loopback port chosen at start; the app finds it and authenticates through `hermes gateway tickets --serve`. Hermes source referenced below lives at `~/.hermes/hermes-agent` (commit `a428f5344f7`).

`hermes serve` is **not** the target. Its surface policy turns off socket tickets and browser uploads, it writes no token file, and it has no session authority, so it speaks only the legacy RPC set (no `session.mutate`, no fenced revisions). See "Backend choice" under Constraints.

## Goals

- Chat with Hermes: threads, streaming markdown and code, reasoning, a per-thread model and reasoning level.
- Render tool calls and answer approval and clarify prompts inline.
- Browse, search, resume, rename, and delete existing Hermes sessions, grouped by project (cwd).
- Branch a thread, fork from any message, and rewind to a message to edit and resend it (Hermes' `/branch` and `/rewind`).
- Attach images.
- A ⌘K command palette.
- Attention system: the user always knows which thread needs them.

## Non-goals (v1)

- Split panes.
- Settings, provider credentials, skills, cron, and kanban management (the existing desktop app and `hermes dashboard` cover these).
- Remote or public deployment. The app is loopback-only.
- Non-image attachments. The canonical `attachments` field admits only PNG, JPEG, GIF and WebP.
- Profiles. The app talks to the profile it was launched in; no `profile` parameter is sent.
- A general slash-command system. Only `/branch` (`/fork`), `/rewind`, `/sessions` and `/resume` are run by the client; anything else typed with a slash is sent to Hermes as text.
- Steering or queueing a message while a turn runs, compress, reset.
- Prompts for threads driven solely from other surfaces (CLI, desktop). Those threads show a working indicator but not approval text (see Constraints).
- Server→client requests other than clarify: `sudo`, `secret`, `vault.*`, `preview.*`, `theme.*`, `tour`, and the rest are never answered by this client (see "Server requests").
- Multi-tab coordination. Two tabs work independently; notifications may fire twice.
- Native shell (Tauri). Possible later; it would wrap this app unchanged.

## Stack

- **Client:** SolidJS + Vite + TypeScript, Tailwind CSS v4, Kobalte primitives (dialog, combobox, menu, toast, collapsible).
- **Server:** Bun (`Bun.serve`) acting as a static host plus a ticket-minting WebSocket proxy.
- **Package manager and runtime:** Bun.
- **Markdown:** `marked` + DOMPurify; Shiki loaded lazily for code highlighting.
- **Tests:** Vitest (unit), Playwright (one live smoke test).

## Architecture

```
browser ──WS── Bun server 127.0.0.1:5180 ──WS── Hermes gateway 127.0.0.1:<ephemeral>
               ├─ static SPA (dist/)                     ▲
               ├─ GET /api/health                        │ endpoint + one-use tickets
               └─ /api/ws proxy ── stdin/stdout ── `hermes gateway tickets --serve`
```

There is no HTTP proxy. Everything the client needs, including image upload, travels over the one WebSocket. The Bun server holds no stored credential: it asks the ticket child for a fresh ticket per dial.

### `server/` (Bun)

- `tickets.ts`: owns one long-lived `hermes gateway tickets --serve` child (binary from `HERMES_BIN`, default `hermes`; `HERMES_HOME` passes through untouched).
  - Reads the hello line: `{type:"hello", protocol, endpoint:{api_origin, capabilities, runtime_protocol, instance_id, …}}`.
  - Refuses to proceed unless `protocol === 1`, `runtime_protocol === 1`, and `capabilities` includes `session-authority-v1` and `event-replay-v1`. Otherwise the health state is `incompatible`.
  - `mint()`: writes `{"id": n, "purpose": "interactive"}` and resolves the matching reply line (`{ok, ticket, expires_in: 30}`). Requests are serialized; replies are matched by `id`.
  - If the child exits, emits `{type:"error"}`, or a mint returns `ticket_unavailable`, the server runs `ensure()` (see `gateway.ts`) and then respawns the child (the gateway may have restarted on a new port), with backoff 0.5s → 5s. A fresh hello replaces the endpoint. `--serve` never starts a gateway itself. When none is running it exits with the same code `hermes gateway ensure` would return.
  - Tickets are never logged and never sent to the browser.
- `gateway.ts`: starts the gateway when none is running. `ensure()` runs `hermes gateway ensure --json --timeout 60`, which starts a local runtime without installing or replacing a service and prints a credential-free result: `{state, reason_code, detail, endpoint}`. Only one `ensure` runs at a time, and concurrent callers share its result. It runs at server start and whenever the ticket child loses the gateway. Exit codes map to health states:
  - 0 (ready): respawn the ticket child.
  - 2 (invalid invocation): `failed`, no retry, because it means a bug in this app.
  - 3 (incompatible): `incompatible`.
  - 6 (draining or update-paused): `starting` with detail "Hermes is updating", retried.
  - 4, 5 and 7 (profile mismatch, deadline, conflicting supervisor): `failed` with `reason_code` and `detail`, retried.
  - Spawn `ENOENT`: `no-cli`.
  - Retries back off 2s → 30s.
  - The gateway is shared with the TUI, CLI and Desktop, so Hermes UI **never stops it**: not on exit, and not on errors.
- `guard.ts`: one allowlist covers HTTP requests and WebSocket upgrades. The allowed ports are `HERMES_UI_PORT` plus, only when `HERMES_UI_DEV_ORIGIN` is set, the dev origin's port. Allowed hosts are `127.0.0.1:<p>` and `localhost:<p>` for each allowed port; allowed origins are `http://` plus each allowed host. A request is rejected with 403 when its `Host` isn't allowed (blocks DNS rebinding) or its `Origin` is present and not allowed (blocks cross-site requests from other tabs). WebSocket upgrades must carry an allowed `Origin`, because browsers always send one on upgrades.
- `ws.ts`: on a browser upgrade to `/api/ws`, mints a ticket and opens `ws://<api_origin>/api/ws` with subprotocols `["hermes-gateway-v1", "hermes-gateway-ticket.<ticket>"]`. No browser header is forwarded upstream, and no `Origin` is sent. Frames are piped both ways without inspection. Closing either side closes the other with the same code. If minting fails, the browser socket closes with 1013.
- `index.ts`: binds `127.0.0.1` only. Port comes from `HERMES_UI_PORT` (default 5180). `GET /api/health` returns `{state: "starting" | "ready" | "no-cli" | "incompatible" | "failed", detail?}` from `gateway.ts` and `tickets.ts`, and carries no credential.
- **Dev mode:** Vite serves the SPA on `127.0.0.1:5173` (`strictPort: true`) and proxies `/api` (with `ws: true`, `changeOrigin: false`) to the Bun server, so only one proxy implementation exists. Through Vite's proxy the browser's `Origin` and `Host` stay `:5173`, so `bun dev` starts Bun with `HERMES_UI_DEV_ORIGIN=http://127.0.0.1:5173` to add that port to the guard's allowlist. `bun start` never sets it, so the production server accepts only its own origin. If `HERMES_UI_DEV_ORIGIN` is set but isn't a loopback `http://` origin, startup fails instead of silently widening the allowlist.

### `src/gateway/`

- `contract.ts`: vendored copy of `apps/shared/src/gateway-contract.generated.ts` (types only). The header records the source commit. Refreshed by `bun run sync-contract`. The client is typed against **`CanonicalRpcMethods`**, not the legacy `RpcMethods` map; the two define different parameters for the same method names. `client.capabilities` and `model.options` are missing from the canonical map, so `protocol.ts` takes those two from `RpcMethods`, both verified live. It also declares `gateway.ping` by hand.
- `control-events.ts`: hand-written types for the four canonical control events that the generated event map does not list: `approval.request`, `approval.settled`, `clarify.request`, `clarify.settled`. Payloads follow `CanonicalPendingPrompt` (`kind`, `prompt_id`, `execution_generation`, `choices`, `command`, `description`, `question`, …).
- `client.ts`: typed JSON-RPC client. Responsibilities:
  - `request<M>(method, params)`: returns a promise of the typed result and rejects on a JSON-RPC error or on disconnect. The gateway validates parameters strictly: an unknown field is refused with `4001 invalid_params` and a `fields` list, so params are built from typed literals and never spread from wider objects.
  - Waits for the `gateway.ready` event and requires `session_authority: true`; records `replay_epoch`.
  - Sends `client.capabilities {client: {name: "hermes-ui", version, kind: "gui"}}`. It does **not** set `server_requests` (see "Server requests").
  - Event dispatch for `method: "event"` notifications, keyed by `params.type` and `session_id`. Unknown event types are ignored.
  - Any server→client request frame that arrives anyway is answered at once with a JSON-RPC error, so the agent never waits on this client.
  - Reconnect: exponential backoff from 0.5s, doubling, capped at 10s, with jitter. After reconnecting it replays every attached session (see "Replay").
  - Heartbeat: when `gateway.ready` carries `heartbeat: true`, send `gateway.ping` every 15s. Any inbound frame counts as liveness. After 45s of silence, close the socket and reconnect. The gateway never drops a silent client; it only answers pings (`tui_gateway/ws.py:716`). Without these pings, a socket left half-open after laptop sleep would never trigger a reconnect. Intervals match `apps/shared/src/json-rpc-channel.ts:182-183`.
- `images.ts`: `image.attach_bytes {session_id, content_base64, filename}` → `{attached, path, mime, name, bytes}` (`gateway/session_images.py`). The returned `path` and `mime` go into `prompt.submit.attachments`. The gateway sniffs the real type, caps decoded size at 25 MiB (`tui_gateway/prompt_attachments.py:21`), and refuses the upload unless this connection holds a subscription to the session. The client checks type and the 25 MiB cap before uploading.

### `src/state/`

- `connection.ts`: `connecting | ready | reconnecting | unreachable`, plus the last `/api/health` state for the full-page screens.
- `sessions.ts`: two feeds, merged by `session_id`.
  - **Stored:** `session.list {scope: "stored", limit: 200, picker: true, cursor?}`. `picker: true` adds `cwd`, `workspace`, `preview`, `last_reply`, `git_branch`, `last_active_at`, `pinned`. The first page loads at start; further pages load when the user scrolls to the end of the sidebar.
  - **Live:** `session.list {scope: "live", limit: 200}`, whose rows carry `running` for every session the gateway hosts, whichever surface drives it.
  - Both refetch on the `sessions.changed` event and on reconnect. There is no polling: the spike confirmed `sessions.changed` fires when a turn starts on another connection. A refetch replaces the newest page and keeps older pages the user already scrolled in.
  - Grouped by `cwd`; sessions without one go under "No project". Groups are ordered by their newest `last_active_at`.
  - Search (palette and sidebar field) is server-side: `session.list {scope: "stored", query, picker: true, limit: 50}`, debounced 150ms. Local fuzzy matching ranks the rows already loaded while the request is in flight.
- `threads.ts`: one store per attached session:
  `{ sessionId, storedId, subscriptionId, revision, executionGeneration, replayEpoch, lastSequence, info, turns[], status, prompts[], unread }`.
  - Seeded from the `CanonicalSnapshot` that `session.resume` or `session.create` returns: `display_messages` become turns, `prompts` become pending prompt cards, `running` sets the status. `messages` holds raw stored rows (`content`, `tool_name`, `tool_calls`), which are not display-ready; `display_projection: true` adds `display_messages` (`text`, `name`, `context`, `args`), the gateway's own projection. Rows with `display_kind` `hidden` or `internal_notification` are skipped, and consecutive assistant and tool rows form one turn. Each user turn keeps its `row_id`, and the `row_id` of the stored row before it, for rewind and fork.
  - `status`: `idle | working | needs-you | error`. `needs-you` means `prompts` is non-empty.
  - `turns` are built by a pure reducer, `reduce(turns, event) → turns`. It handles `message.start/delta/complete`, `reasoning.delta/available` (and legacy `thinking.delta`), and `tool.start/generating/progress/complete`. The keys it joins on are taken from recorded fixtures, not assumed.
  - `prompts` are added by `approval.request` / `clarify.request`. They are removed by the matching `.settled` event, whoever answered, or by `approval.cancelled`, which carries `request_ids`. That event arrives when an interrupt or teardown drops pending approvals; the agent treats it as a deny, not as the user refusing.
  - Every event updates `lastSequence` from its `seq` and `executionGeneration` when present. Deltas are appended to a buffer and flushed into the store once per `requestAnimationFrame`, or after 250ms when no frame arrives: a hidden tab gets no frames, and a background thread must still reach `needs-you` or finish to raise its notification. A `session.replay_gap` event, which the gateway emits on fanout overflow, triggers a full re-resume.
- **Attached set:** the active thread, any thread with a turn submitted from this tab (until the turn completes and the thread is read), and any thread with a pending prompt. Leaving the set sends `session.detach {session_id, subscription_id}`. Other sessions are list-only.
- `attention.ts`: derived from threads. It counts threads with `needs-you` plus unread completions, updates `document.title` (`(2) Hermes`) and the favicon dot, and fires `Notification` when `document.hidden` and a thread enters `needs-you` or finishes. Notification permission is requested on the user's first click or key press, because browsers only show the prompt in response to a user gesture.
- `models.ts`: `model.options {}` → `{providers, model, provider}`, cached for the page; the selection is per thread.

### Protocol usage

All calls are canonical (`CanonicalRpcMethods`). Field names below were checked against the contract and the gateway's validators; rows marked † were also exercised live.

| Action | Call |
|---|---|
| Identify † | `client.capabilities {client: {name, version, kind: "gui"}}` |
| List stored † | `session.list {scope: "stored", limit, picker: true, cursor?, query?}` → `{sessions, next_cursor}` |
| List live † | `session.list {scope: "live", limit}` |
| Models † | `model.options {}` |
| New thread | `session.create {source: "gui", cwd, model, provider, reasoning, request_id, client}` → snapshot |
| Open † | `session.resume {session_id, display_projection: true}` → snapshot with `display_messages` |
| Leave | `session.detach {session_id, subscription_id}` |
| Send | `prompt.submit {session_id, text, submission_id, attachments?: [{path, mime}], model_override?: {model, provider, reasoning}}` → admission status |
| Stop | `session.interrupt {session_id, execution_generation}` |
| Approve | `approval.respond {session_id, execution_generation, prompt_id, choice}` with `choice` from the prompt's own `choices` |
| Clarify | `clarify.respond {session_id, execution_generation, prompt_id, answer}` |
| Rename | `session.mutate {session_id, request_id, expected_revision, operation: "rename", payload: {title}}` |
| Delete | `session.mutate {…, operation: "delete", expected_generation, payload: {}}` |
| Model | `session.mutate {…, operation: "model", expected_generation, payload: {model, provider?, confirm?}}` |
| Reasoning | `session.mutate {…, operation: "reasoning", expected_generation, payload: {effort}}`; `effort: null` resets to the profile default |
| Branch † | `session.mutate {…, operation: "branch", expected_generation, payload: {title?, through_message_id?}}` → `{branched_session_id, copied_messages}`; `through_message_id` is the last stored row to copy |
| Rewind † | `session.mutate {…, operation: "rewind", expected_generation, payload: {target_message_id}}` → `{rewound_count, target_message}`; removes the user row and everything after it |
| Replay | `session.events.since {session_id, last_sequence, replay_epoch}` |
| Attach image | `image.attach_bytes {session_id, content_base64, filename}` |

Notes:

- `source` is an enum (`cli | tui | gui | acp | tool | oneshot`). The app identifies itself through `client.name`, not `source`.
- `session.list` accepts `limit` 1–200 only; larger values are refused.
- `mutate` payloads are checked against `persistence/authority/runtime.py` (`parse_mutation`, `_GENERATION_REQUIRED`) and `gateway/session_mutation_model.py`. `delete` and `model` are refused without `expected_generation`, so the client also sends it with `reasoning`, but not with `rename`. That way a turn finishing in between can't make a rename fail. `delete` needs an idle session.
- **Model guard:** a `model` mutation can come back as `{status: "confirmation_required", confirm, target_model, target_provider, confirm_message, warnings}`, triggered by the cost, data-policy and large-context guards. Nothing has changed at that point. The client shows the message and resends the same mutation with `payload.confirm = confirm` only if the user confirms. A stale token just produces a fresh refusal, which the client shows the same way.
- Reasoning levels are `none, minimal, low, medium, high, xhigh, max, ultra` (`apps/shared/src/reasoning-effort.ts`). The picker lists the levels the selected model reports and falls back to this set.

### Replay

On reconnect, the new connection holds no subscriptions, and `prompt.submit` and `image.attach_bytes` are refused with `permission_denied` without one. For each attached session:

1. Call `session.events.since {session_id, last_sequence, replay_epoch}` with the stored `lastSequence` and `replayEpoch`. Besides returning the missed events, it records a replay cursor on the connection (`gateway/session_controls.py:818-835`).
2. Normal result: feed `events` through the reducer and set `lastSequence = last_sequence`. Then call `session.resume {session_id, omit_messages: true}`, which consumes that cursor so the attach continues from it and counts as a reconnect rather than a fresh open (`session_controls.py:672-746`). Adopt `subscription_id`, `revision`, `execution_generation`, `running` and `prompts` from the reply, but keep the turns, because `messages` is omitted.
3. `snapshot_required`, `truncated`, or a changed `replay_epoch`: discard the thread's turns and call `session.resume {session_id}` with messages. The snapshot is authoritative.

The thread store ignores any event whose `seq` is ≤ `lastSequence`, so frames delivered both by the replay and by the resumed subscription are applied once.

The same rule covers a page reload: there is no client-side persistence of transcripts, so every open is a `session.resume`, and pending prompts come back in the snapshot's `prompts`. The open thread is kept in the address (`#/t/<session_id>`), so a reload returns to it.

### Server requests

The gateway can send JSON-RPC requests to a client (16 kinds: `sudo`, `secret`, `clarify`, vault, preview, theme and others). A WebSocket client that never advertises `server_requests: true` gets each one failed fast rather than stalling the agent (`tui_gateway/methods_voice.py`, #112548). This client does not advertise.

Approvals and single-question clarifies do not use that channel on the canonical protocol. They are published as `approval.request` / `clarify.request` events and answered with `approval.respond` / `clarify.respond` (`gateway/session_pending_controls.py`, `gateway/session_prompt_hooks.py`).

## Interface

### Layout

- **Sidebar** (260px; ⌘B collapses it to 0, and the state persists in localStorage).
  - Top: a search field that opens the palette (⌘K), and a New thread button (⌘N).
  - Project groups: a header with the cwd basename and full path in muted text, collapsible, with a count when collapsed.
  - Thread row, line 1: status glyph, title (one line, ellipsis), and a `⌘1`–`⌘9` hint on the first nine visible rows.
  - Thread row, line 2: live status text when attached (`needs approval · rm -rf dist`, `running shell…`, `thinking…`); `working…` when unattached but `running` in the live feed; otherwise `model · relative time`.
  - Status glyphs: needs-you = filled ring plus a full-contrast row outline and a single 600ms pulse; working = spinner (attached or not); finished-unread = dot; idle = none; error = red dot. A row that goes from `running` to not running in the live feed while unattached also gets the finished-unread dot. Opening the thread clears the dot. Only attached threads fire a `Notification`, because unattached ones are usually being watched in another surface.
  - Rename: double-click or F2 edits the title inline; Enter saves, Esc cancels.
  - Branch: from the row menu or the palette. Copies the whole thread into a new one and opens it. Disabled while the thread is running.
  - Delete: from the row menu or the palette. The row hides immediately and an undo toast shows for 5s; the mutation is sent when the toast expires. If the tab closes during that window, the pending delete is dropped and the session survives, which is the safe failure. While the thread is running, Delete is disabled with the hint "Stop the turn first", because the gateway refuses to delete a running session.
- **Thread view.**
  - Header: title, cwd, and model in muted text.
  - Transcript: a centered column with max width 72ch and generous vertical rhythm between turns.
  - User message: right-aligned block on the surface color, without a heavy bubble.
  - Assistant: prose on the page background.
  - Reasoning: a disclosure reading "Thought for Ns", collapsed by default and live-expanding while streaming only if the user opened it.
  - Tool calls: compact monospace rows (`status  name  target  duration`) where consecutive calls stack tightly. Clicking a row expands its args (JSON, pretty-printed) and output (capped at 400 lines, with "show all").
  - Approval card: inline at the end of the transcript, full-contrast border, showing the command and description. It offers exactly the prompt's `choices`, bound to single keys **O** (once), **S** (session), **A** (always), and **D** (deny) where present, or by clicking; there is no Enter default. When the card appears, it takes focus if the composer is empty. The keys work only while focus is inside the card, so typing in the composer can never answer an approval. The card disappears on `approval.settled`, including when another surface answered.
  - Clarify card: same placement and focus rules. It shows the question and its choices as buttons (number keys 1–9), plus a free-text field when the prompt allows it.
  - User message actions (shown on hover, hidden while a turn runs): **Edit and resend** rewinds to that message after an inline confirm ("Rewinding removes this message and everything after it") and puts its text in the composer. **Fork from here** copies everything before the message into a new thread, opens it, and puts the message in its composer; the original thread is unchanged.
  - Turn errors: inline under the turn, in red text, with Retry when `recoverable`.
- **Composer:** floating at the bottom and auto-growing up to 40vh.
  - Keys: Enter sends; Shift+Enter inserts a newline; Esc while a turn is running sends `session.interrupt`.
  - Attachments: images only (PNG, JPEG, GIF, WebP), at most 10 per message. Paste, drop, or the 📎 button adds a chip (thumbnail, name, size, failed+retry). Other file types are rejected at the chip with a one-line reason. In an existing thread the image uploads immediately, and Send is disabled while an upload is pending or failed. In a new thread no session exists yet, so chips hold the bytes locally and Send runs `session.create`, then `image.attach_bytes` per chip, then `prompt.submit`. If an upload fails in that sequence, the created session is kept, the chip shows failed, and the text stays in the composer. The next Send reuses the session.
  - Footer: model picker (Kobalte combobox over `model.options`), reasoning level, and Send, which becomes Stop while running. When a model switch returns `confirmation_required`, the picker shows the gateway's `confirm_message` inline underneath it with **Switch anyway** and **Keep current**. There is no modal, and nothing changes until the user confirms.
  - While the connection is reconnecting, sends are queued and the chip says "will send when reconnected". The queued send keeps its `submission_id`, so a retry after a lost acknowledgement is not admitted twice.
- **New thread (⌘N):** opens the empty thread view with cwd preset to the current project. The empty state lists recent projects (from the session list cwds) plus a path input. The session is created on the first send.
- **⌘K palette.**
  - Search over thread titles and previews (server-side, see `sessions.ts`).
  - Actions: New thread, Switch model, Rename, Branch thread, Delete, Toggle theme override (system/light/dark), Jump to project, Collapse sidebar.
- **Typed commands** (composer, run by the client): `/branch [title]` or `/fork [title]` copies the thread into a new one; `/rewind` asks to rewind to the last message; `/sessions` opens the palette; `/resume [query]` opens it with the search filled in.
- **Global keys:** ⌘K, ⌘N, ⌘B, ⌘1–9, ⌘⇧[ / ⌘⇧] (previous/next thread), Esc (stop / close palette).

### Full-page states

Driven by `GET /api/health`, polled every 2s while not `ready`.

- **`starting`:** "Starting Hermes…", plus the detail when there is one (for example "Hermes is updating"). Recovers automatically.
- **`failed`:** "Hermes couldn't start: <detail>", plus a line saying `hermes gateway ensure` shows the same result in a terminal. Retries automatically on the backoff above.
- **`no-cli`:** "Can't find the `hermes` command. Set `HERMES_BIN` and restart Hermes UI."
- **`incompatible`:** "This Hermes version speaks a different gateway protocol." with the versions found and expected.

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
| Gateway not running or stopped | Ticket child exits; `gateway.ts` runs `ensure` and `/api/health` reads `starting`; the browser socket closes with 1013; the client shows the full-page state and reconnects when health is `ready` |
| Gateway restarted (new port, new epoch) | Ticket child is respawned and reads a new endpoint; the client reconnects, sees a changed `replay_epoch`, and re-resumes every attached session |
| WS drop mid-turn | Reconnect with backoff, then replay; a thin top bar shows "Reconnecting…" |
| Replay impossible (`snapshot_required` / `truncated`) | Re-resume the session and rebuild the transcript from the snapshot |
| `4001` with a `reason` | `invalid_params`: a client bug, logged with `fields` and shown as a toast. `not_found`: the session is gone; drop the row and close the thread. `permission_denied`: toast |
| Revision or generation conflict on mutate, respond, or interrupt | Re-resume to get the current `revision` / `execution_generation`, retry once, then show an inline error on the row, card, or header |
| Prompt answered elsewhere | `.settled` removes the card; a late `approval.respond` that is refused is ignored silently |
| Turn error event | Inline error with Retry if `recoverable` (resubmits the same text and attachments with a new `submission_id`) |
| Image refused (type, size, count) | Chip shows the gateway's message with retry or remove; Send stays disabled until resolved |
| JSON-RPC request timeout (30s) | Reject and show a toast with the method name |

## Testing

- **Unit (Vitest):**
  - `reduce()`: event→turn reducer, run against fixtures recorded from a real gateway session (text, reasoning, interleaved tools, error, interrupt, approval request and settle).
  - Snapshot seeding: `CanonicalSnapshot` → thread store, including pending prompts.
  - Reconnect and replay: sequence tracking, epoch change, `snapshot_required`, the re-attach set, and heartbeat (ping cadence, reconnect after 45s of silence), using a fake socket and fake timers.
  - `guard.ts` matrix, run for both HTTP and WS upgrade:
    - Accepted: own origin and host (both `127.0.0.1` and `localhost` spellings), and requests without an `Origin` on HTTP.
    - Rejected: a foreign `Origin`; a foreign `Host` (rebinding); a WS upgrade with no `Origin`.
    - Dev port: accepted when `HERMES_UI_DEV_ORIGIN` is set, rejected when it is unset.
    - A non-loopback `HERMES_UI_DEV_ORIGIN` fails startup.
  - `tickets.ts`: hello parsing, capability gate, id matching, respawn on exit and on `ticket_unavailable`, using a fake child process.
  - `gateway.ts`: exit-code → health mapping (0, 2, 3, 4, 5, 6, 7, ENOENT), single-flight under concurrent callers, retry backoff, and never invoking `stop`. Uses a fake `HERMES_BIN` script.
  - `attention.ts`: counts and title text.
- **Dev-proxy integration (Vitest, no Hermes):** starts a fake gateway (a WS echo that checks the ticket subprotocol and that no `Origin` or browser header arrived), a fake ticket child (a script that prints a hello pointing at the fake gateway and answers mint requests), the Bun server with the dev origin set, and a Vite dev server via `createServer()` with the real `vite.config.ts` proxy. Through `:5173` it fetches `/api/health` with `Origin: http://127.0.0.1:5173` and opens a WebSocket (`ws` package, same Origin), and checks that health is `ready` and the socket round-trips through a freshly minted ticket. It repeats both with `Origin: http://evil.test`, which must get a 403 and a refused upgrade.
- **Smoke (Playwright, live):** against the running gateway with a cheap model, covering new thread → streamed reply → a shell tool call that triggers approval → answer O → rename → delete with undo expiry. Skipped automatically when `/api/health` is not `ready`. It creates a real session in the launch profile and deletes it at the end.

## Repo layout

```
hermes-ui/
  server/            Bun server (index.ts, gateway.ts, tickets.ts, guard.ts, ws.ts)
  src/
    gateway/         contract.ts (vendored), control-events.ts, client.ts, images.ts
    state/           connection, sessions, threads (+ reducer), attention, models
    ui/              Sidebar, ThreadView, Turn, ToolRow, ApprovalCard, ClarifyCard, Composer, Palette, states
    styles/          tokens.css, base.css
    main.tsx
  scripts/           sync-contract.ts, probe-gateway.ts
  tests/             unit + e2e
  PRODUCT.md  DESIGN.md  README.md
```

Scripts: `bun dev` (Vite + Bun server), `bun run build`, `bun start` (serve dist + proxy), `bun test:unit`, `bun test:e2e`, `bun run sync-contract`, `bun run probe` (prints the gateway's hello, `gateway.ready` and list row shapes; used for the open questions below and for diagnosing version drift).

## Constraints and risks

- **Backend choice.** Three local backends exist. The gateway's private listener was chosen because it needs no configuration, is the process the TUI and Desktop already share (so their sessions appear here live), and is the only zero-setup one that speaks the canonical protocol.
  - *Gateway Webapp listener* (`webapp.enabled: true`, port 9120): also canonical, and it is where the token file, `/api/webapp/socket-ticket` and `/api/chat/file-upload` live. Rejected because it requires a config change and serves the full Desktop bundle on that port.
  - *`hermes serve`*: legacy RPC only, token in memory per start. Rejected.
- **Any process that can reach port 5180 gets operator access.** The gateway keeps other OS users out by minting tickets only on an owner-only control socket. This proxy mints on behalf of anyone who connects with an acceptable `Host` and `Origin`, and a local non-browser process can forge both. Accepted for v1 on a single-user machine. The mitigation, if needed, is a launch key: the server prints a one-use URL, exchanges it for an HttpOnly SameSite=Strict cookie, and requires that cookie on `/api/ws`.
- **The interactive ticket is host-scoped.** It can select every profile the gateway serves. The client never sends `profile`, but the proxy does not enforce that.
- **Private protocol.** The gateway protocol is internal to Hermes, so `hermes update` may change it. Mitigations: the capability gate at startup, the vendored contract pinned to a commit, `sync-contract` plus a typecheck, and strict server-side param validation that turns drift into a loud `invalid_params` rather than silent misbehavior.
- **Control events are untyped upstream.** `approval.request` and its siblings are absent from the generated event map, so `control-events.ts` is maintained by hand and covered by a recorded fixture.
- **Prompts are visible only for attached threads.** The live feed reports `running` for every session, but pending approvals arrive only on a session's own event stream. A thread waiting on approval in the TUI shows as working here until it is opened.
- **Revision fencing.** Rename, delete, and model changes need the current `revision`, which list rows do not carry. Mutating an unattached row means `session.resume {session_id, omit_messages: true}`, mutate, then `session.detach`.

## Verified against the running gateway

Probed on 2026-11-29 against the local gateway (`a428f5344f7`), read-only:

- `hermes gateway tickets --serve` returns a hello with `api_origin`, `runtime_protocol: 1`, and capabilities `durable-admission-v1`, `event-replay-v1`, `session-authority-v1`; `interactive` and `native-http` tickets mint with `expires_in: 30`.
- `/api/ws` accepts subprotocols `hermes-gateway-v1` + `hermes-gateway-ticket.<ticket>` with no `Origin`, and the first frame is `gateway.ready` with `session_authority: true`, `change_events: true`, `heartbeat: true`.
- `session.list` defaults to `scope: "live"`; `scope: "stored"` paginates with `next_cursor`; `query` is accepted; `limit: 500` and unknown fields are refused with `4001 invalid_params`.
- `client.capabilities` accepts `client: {name, version, kind: "gui"}`.
- `model.options {}` returns `{providers, model, provider}`.
- On this listener `POST /api/chat/file-upload` and `POST /api/webapp/socket-ticket` return 404.

## Open questions (resolved)

All seven were answered by the spike; the evidence is in `docs/superpowers/spike-findings.md`. Branch, rewind and `display_projection` were exercised live afterwards with a throwaway session. The original questions are kept for reference.

1. **Event payload keys.** Record a turn with text, reasoning, two tools and an approval; confirm what the reducer joins on and that `approval.request` / `.settled` carry the fields assumed here.
2. **Clarify delivery.** Confirm that a clarify from the agent reaches a non-advertising client as a `clarify.request` event. If it arrives only as a server request, advertise `server_requests: true`, implement `clarify`, and decline every other kind explicitly.
3. **`image.attach_bytes`.** Confirm the canonical parameter set, the size cap, and that the returned `path` is accepted by `prompt.submit.attachments` (it must sit in the gateway's image cache directory).
4. **`picker: true` row fields.** Confirm `cwd`, `preview` and `last_active_at` are populated for stored rows, since grouping depends on `cwd`.
5. **Mutate payloads.** Resolved from source (see "Protocol usage" notes); the spike only runs one rename and one delete to confirm.
6. **Self-start.** Hermes UI starts the gateway itself with `hermes gateway ensure` (decided). The spike confirms two things: a gateway started this way keeps running after the Bun server exits, and the ticket child's exit code when no gateway is running matches `ensure`'s codes.
7. **Live-feed freshness.** Check whether `sessions.changed` fires when a turn starts on another surface; if it does, drop the 5s poll.