# Hermes UI

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Developers running Hermes Agent locally who want to do agentic work with it from a browser beside their terminal. It starts as the maintainer's own tool and is meant to be shared with other Hermes users (open source). It connects only to the local Hermes gateway shared with the CLI, TUI, and desktop app.

## Product Purpose

Hermes UI is the full Hermes desktop experience made simpler and agent-first. You hand Hermes long-running work, run several agents in parallel, supervise them, and review what they produce. All of it happens in one keyboard-first browser client on top of the gateway every other Hermes surface already uses. Success means a developer can run Hermes day to day from Hermes UI alone, without falling back to the desktop app or `hermes dashboard`.

## Positioning

Hermes UI is a lighter, agent-first client for the same local gateway the TUI, CLI and desktop app share. Their sessions appear here live, and gateway access needs no configuration. The sidebar is a live status board that always shows which agent needs you. It aims for the desktop app's full capability with less chrome: an AI-teammate interaction model rather than a plain chat app.

## Operating Context

- Runs on the developer's own machine on loopback (`127.0.0.1:5180`), next to terminal work, ideally as an installed PWA or dedicated browser profile so shortcuts reach the app.
- Shares sessions with the Hermes CLI, TUI, and desktop app through the gateway (`hermes-gateway-v1`, JSON-RPC over WebSocket). Hermes UI starts the gateway with `hermes gateway ensure` and never stops it.
- Agentic work it must support:
  - long-running tasks whose progress, tool calls and files you can watch;
  - several agents or threads running in parallel under one person's supervision;
  - reviewing artifacts an agent produces, such as diffs, files and previews, beside the conversation;
  - scheduled and automated work through cron and kanban.

## Capabilities and Constraints

Built today:

- Start or resume a conversational Hermes session and read streaming markdown, reasoning, and tool activity.
- Answer approval and clarify prompts in the transcript without losing the current thread.
- Browse, search, rename, and safely delete session history by project.
- Attach images, choose a model and reasoning level per thread, and use keyboard navigation for common actions.
- Notice threads that need attention while other Hermes surfaces keep working.

In scope, not yet built: the UI adopts Hermes's own concepts and names (see Hermes Concepts below) rather than inventing parallel ones.

- Named agents are Hermes **profiles**, each owning many sessions.
- Settings, providers and credentials, skills, cron, kanban, memories, messaging channels, and plugins/MCP, which the desktop app and `hermes dashboard` cover today.
- Parallel-agent supervision (subagents, background work) and artifact review (diffs, previews, files) beside the conversation.

Out of scope for now:

- Remote or public deployment; the server binds to loopback only.
- Attachments other than PNG, JPEG, GIF, and WebP images.
- Several transcripts side by side.
- Slash commands, steering, queued messages while a turn is running, branching, rewind, or compress.
- Prompt cards for threads driven only from another Hermes surface.
- Multi-tab coordination or a native shell.

Constraints:

- The gateway protocol is private to Hermes and can change with `hermes update`. It is pinned through the vendored contract (`bun run sync-contract`).
- Any local process that can reach the port gets operator access; this is accepted for a single-user machine. Gateway tickets never reach the browser.
- Hermes UI's interactive ticket can select every profile the gateway serves; profile support must send `profile` explicitly per request.

## Hermes Concepts

Source: Hermes Agent `a428f5344f7` (`tui_gateway/methods_*.py`, `apps/desktop/DESIGN.md`). Items marked *unverified* need checking against the gateway before design depends on them.

| Concept | What it is | Gateway surface |
| --- | --- | --- |
| Profile | A named agent: name, display name, description, model, provider, skills, SOUL.md persona, avatar metadata, its own cron and memory. Sessions record the profile that ran them (`transport_profile`). | `profiles.list` (with last/worker/canonical session previews, `ui_meta`), `profiles.create` |
| Session | A durable conversation owned by a profile, with title, origin surface, and cwd. | `session.create/list/resume/active_list`, `session.foreign.*` |
| Project | A workspace folder or worktree that owns the session cwd. | `project.facts`, project-tree methods; no project CRUD |
| Subagent | Delegated parallel work spawned from a session, plus background processes. | `subagent.list/roster/tail/interrupt` |
| Approval / clarify | A turn pausing for the user. | `session.control*`, clarify events |
| Artifact | Output of a turn: diffs, previews, files. | `tool.complete` (optional `diff`, todo snapshot), `rollback.session_diff`, `preview.read/act/restart` |
| Cron | A per-profile recurring prompt with schedule, repeat, continuity, and delivery target. | `cron.manage` (list, add, remove, pause, resume); canonical `cron.status`, `cron.cancel`, `cron.recover` for individual firings |
| Kanban | A task board whose dispatcher runs hidden worker sessions (`kanban.db`). | Canonical `kanban.run` is native-owner only (the dispatcher admits a claimed task); no browser-facing board read or edit method found |
| Skill | A reusable `SKILL.md` capability, bundled or installed from a catalog. | `skills.*` search and install |
| Memory | What a profile has learned, editable as nodes. | `learning.frames/detail/edit/delete` |
| Provider, model, credentials | Inference configuration and connected accounts. | `config.get/set`, `model.options/save_key/disconnect`, `connectors.accounts.*` |
| Messaging channel | Platform adapters such as Telegram or Discord, and the bot relay that passes messages between profiles. | `connectors.list/connect`, `bot_relay.*`, `bot_delivery.list` |
| Plugin / MCP | Extensions and external tools. | `plugins.catalog.lookup`, `connectors.tools/catalog` |
| Skin | Hermes's theme (`display.skin`). | `skin.changed` event only |
| Pet | An animated assistant identity. | *unverified* |

## Brand Commitments

- Name: Hermes UI.
- Binding reference from the maintainer: the Grok Bot desktop app (https://x.ai/bot; screenshot at `docs/references/grok-bot-app.png`). It is the model for an agent-first UI, as opposed to a plain T3 Chat–style chat client.
- Standing visual preference: the category-standard agent-teammate layout, played straight at full craft. The quality bar is Grok Bot, the Claude desktop app, the ChatGPT desktop app, and Linear.

## Evidence on Hand

- Design spec: `docs/superpowers/specs/2026-11-29-hermes-ui-design.md`. Implementation plan: `docs/superpowers/plans/2026-11-29-hermes-ui.md`. Gateway spike findings: `docs/superpowers/spike-findings.md`.
- Recorded gateway fixtures in `tests/fixtures/gateway/`; a fake gateway and fake `hermes` for tests.
- Reference screenshot: `docs/references/grok-bot-app.png`.
- No users, testimonials, usage metrics, or adoption numbers exist. Do not invent them.

## Product Principles

1. **One Hermes, every surface.** Hermes UI is a client of the shared gateway, not a separate agent. Work started anywhere shows up here, and nothing here breaks the other surfaces.
2. **Agents are teammates you supervise.** Long-running, parallel work is the default case. The UI shows what each agent is doing, what it produced, and exactly when it needs you.
3. **Full capability, less ceremony.** Everything the desktop app does should eventually be reachable here, in fewer steps and with less chrome.
4. **Keyboard-first.** Every common action has a keyboard path; the mouse is optional.
5. **Local and safe by default.** Loopback only; gateway tickets never reach the browser.

## Accessibility & Inclusion

WCAG 2.2 AA. Every feature is fully usable by keyboard with visible focus, and reduced-motion preferences are respected.
