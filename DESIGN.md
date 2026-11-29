# Hermes UI design system

Hermes UI looks like a modern chat client: a quiet sidebar, an open reading column, prose without bubbles for Hermes, soft rounded surfaces, and no decoration. It stays keyboard-first. The system theme selects light or dark unless the user chooses an override.

## Tokens

The application uses these semantic tokens only: `--bg`, `--sidebar`, `--surface`, `--surface-2`, `--code`, `--field`, `--field-border`, `--border`, `--fg`, `--fg-muted`, `--fg-subtle`, `--ink`, and `--danger`. Neutrals are pure-gray OKLCH values (chroma 0).

- Dark: charcoal main area (`--bg` L 0.235), a darker sidebar (L 0.19), lifted surfaces for the user bubble and the message box (L 0.29), and a darker code card (L 0.205). The message box has no border in dark mode.
- Light: near-white main area (L 0.995), a pale gray sidebar (L 0.975), soft gray surfaces (L 0.955), and a bordered white message box with a faint shadow.

There is no chromatic accent. Primary actions (send, the first approval choice, Undo) use `--ink` on `--bg`: a white circle in dark mode, a black one in light mode. `--danger` is reserved for errors.

## Type

UI text uses the system stack at 14px/1.45. Chat prose and the message box use 16px/1.75. Thread titles use 15px/600, and the new-thread heading uses 28px/500. Code, tool targets and paths use `ui-monospace, "SF Mono", "JetBrains Mono", monospace` at 13–13.5px. The reading column is at most 768px wide and centered.

## Shape and surfaces

- Message box: 28px radius, with attach on the left and model, reasoning and send on the right of its bottom row.
- Code blocks, expanded tool output, prompt cards, the palette and toasts: 16px radius.
- Sidebar rows and menu items: 8px radius with a fill on hover and on the open thread.
- Buttons, chips, pickers and the reconnect notice: fully rounded pills; icon buttons are circles.
- Areas are separated by fill color, not borders. Hairline borders remain only on code cards, menus, the palette, toasts and the light-mode message box.
- Only floating surfaces (message box, menus, palette, toasts) carry a shadow.

## Transcript

User messages sit right-aligned in a rounded `--surface` bubble at most 70% wide. Hermes replies have no bubble. Reasoning is a muted "Thought for Ns" disclosure. Tool calls are single quiet rows that expand into a code card. Each fenced code block is a card with a `</>` language label and a copy button. A finished reply shows Copy and Retry icons below it: always on the newest reply, on hover or focus for older ones; Retry is hidden while a turn runs.

## Sidebar

New thread and Search threads are full-width rows at the top. Each project is a header in body text: a folder icon, the project name in `--fg` at medium weight, a chevron that shows on hover and stays turned when collapsed, and a thread count while collapsed. The name is the folder name, extended with parent folders only when two projects would share a name, and “Home” for the home folder; the full path (with `~` for home) lives in the tooltip and in the thread header. Threads sit indented under their project, one line each: a fixed status slot, the title, and the relative age on the right. Model and live status live in the row tooltip. Holding ⌘ (Ctrl elsewhere) swaps the ages of the first nine threads for their ⌘1–9 shortcuts. Thread rows reserve their trailing space for a compact `⋯` action trigger (Rename, Archive, Delete) only while hovered or focused; its accessible name is “Thread actions.” Before stored threads hydrate, the sidebar shows a muted “Loading threads…” state instead of an empty history.

Threads idle for more than 7 days, and threads archived from the `⋯` menu or palette, collect in a collapsed “Archive” section below a hairline at the bottom of the list, with a count. Idle threads return to their project on new activity; archiving syncs to the gateway and offers Undo. The gateway lists no archived threads, so the Archive only knows threads archived from this browser.

## Motion and prohibitions

Only status transitions, disclosures and hover reveals animate, for 150ms with `cubic-bezier(0.25, 1, 0.5, 1)` using opacity and transform. Reduced motion disables the status pulse and spinner rotation. Gradients, glass, side-stripe accents, card grids, and confirmation modals are prohibited. Attention uses contrast, a ring shape, and one pulse.
