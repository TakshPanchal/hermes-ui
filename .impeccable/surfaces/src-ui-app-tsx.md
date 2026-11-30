---
version: 1
slug: "src-ui-app-tsx"
primary_target: "src/ui/App.tsx"
related_targets: ["src/ui/sidebar/Sidebar.tsx","src/ui/thread/ThreadView.tsx"]
---

# Hermes UI app shell: agent-first

Scope: the whole app shell (sidebar, session view, artifacts panel). Visitor mode: Operate.
Audience: a developer running Hermes locally who supervises 4 to 10 named agents (Hermes profiles) at once, beside the terminal, all day and into the night.
Job: see who needs you, resolve it inline, keep running work in view. Skills, Cron, Kanban, Memory and Settings get entry points only.
Constraints: WCAG 2.2 AA; light and dark from the system theme; SolidJS, Kobalte, Tailwind v4; every profile-scoped call sends `profile`.
Decisions: sessions expand under their profile in the sidebar. Pinned and avatar come from Hermes `ui_meta['hermes-bots']` (read-only) and `profiles.get_asset`; otherwise a colour derived from the profile name. Kanban opens read-only guidance (no browser-facing board method). Profile creation is out of scope.

## Direction contract

THESIS: Agents are teammates. The sidebar is a roster of named agents, each with its own face, and the first thing it says is who is waiting on you. It refuses the thread-list-by-project chat client this app was before.

OWN-WORLD: The category standard played straight. Neutral near-black (dark) or white (light) panels, a slightly lifted sidebar, soft 12 to 16px rounded surfaces, pill controls. The only colour is each agent's round avatar; state reads through badges and type weight, red only for errors.

STORY: The developer opens the tab, sees which agents need them at the top with a "Needs you" badge and how long they have waited, opens one, approves inline, and checks the diff in the artifacts panel.

FIRST VIEWPORT: Left sidebar 300px: search and New buttons; pinned agents as 48px avatars with names; "Agents" list, needs-you first, each row avatar, name, one-line activity, badge, expanding to its sessions; entry rows (Skills, Cron, Kanban, Memory, Settings) at the bottom. Centre: profile pill and project path header, bubble transcript, approval card inline, pill composer bottom. Right: Artifacts and Subagents tabs, on demand.

FORM: the category standard (canon card, chosen over the roll); assigned was #4 Departures Board. seed:17a684fea59f535c

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
