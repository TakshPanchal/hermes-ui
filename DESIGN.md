---
name: Hermes UI
description: Keyboard-first local workspace for supervising named Hermes agents.
colors:
  bg: "var(--bg)"
  sidebar: "var(--sidebar)"
  surface: "var(--surface)"
  surface-2: "var(--surface-2)"
  code: "var(--code)"
  field: "var(--field)"
  field-border: "var(--field-border)"
  border: "var(--border)"
  fg: "var(--fg)"
  fg-muted: "var(--fg-muted)"
  fg-subtle: "var(--fg-subtle)"
  ink: "var(--ink)"
  danger: "var(--danger)"
typography:
  display:
    fontFamily: "ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"
    fontSize: "28px"
    fontWeight: 500
    lineHeight: 1.45
    letterSpacing: "-0.025em"
  title:
    fontFamily: "ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"
    fontSize: "15px"
    fontWeight: 600
    lineHeight: 1.45
  body:
    fontFamily: "ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.45
  prose:
    fontFamily: "ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"
    fontSize: "16px"
    fontWeight: 400
    lineHeight: 1.75
  mono:
    fontFamily: "ui-monospace, SF Mono, JetBrains Mono, monospace"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.6
rounded:
  row: "8px"
  card: "12px"
  surface: "16px"
  composer: "28px"
  pill: "9999px"
spacing:
  compact: "8px"
  control: "12px"
  card: "16px"
  column: "24px"
components:
  button-quiet:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.fg}"
    rounded: "{rounded.row}"
    padding: "6px 10px"
  button-ink:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.bg}"
    rounded: "{rounded.pill}"
    size: "36px"
  field-pill:
    backgroundColor: "{colors.field}"
    textColor: "{colors.fg}"
    rounded: "{rounded.composer}"
    padding: "12px"
  card-surface:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.fg}"
    rounded: "{rounded.surface}"
    padding: "16px"
  needs-you:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.bg}"
    rounded: "{rounded.pill}"
    padding: "1px 8px"
---

# Design System: Hermes UI

## Overview

**Creative North Star: "The Teammate Roster"**

Hermes UI is a quiet, keyboard-first operating surface for supervising several named agents. It plays the familiar desktop-agent workspace straight: neutral near-black or white panels, a softly lifted sidebar, modestly rounded controls, and an open reading column. Identity comes from each agent's avatar, never a product accent or decoration.

The sidebar is a live roster, not a project-grouped chat history. It says who needs the operator first, then lets that person expand into their sessions and per-profile archive. The centre stays sparse enough to read an agent's transcript, answer a prompt inline, and inspect artifacts or subagents without turning routine supervision into dashboard theater.

**Key Characteristics:**
- Neutral light and dark themes with contrast-led state.
- Profile avatars are the only persistent colour.
- Compact roster controls and a generous 768px reading column.
- Keyboard paths, visible focus, and reduced motion are baseline behavior.

## Colors

A grayscale semantic palette carries layout and state; the agent avatar is the only standing colour, while `--danger` is reserved for errors.

### Primary
- **Operator Ink** (`--ink`): the send control, the primary approval choice, the Needs you pill, and focused attention treatment.

### Neutral
- **Canvas** (`--bg`): the root, transcript, composer surround, and panel background.
- **Lifted Sidebar** (`--sidebar`): the roster's separate but quiet plane.
- **Surface / Raised Surface** (`--surface`, `--surface-2`): row hover and selection, cards, tabs, and secondary selected controls.
- **Code Surface** (`--code`): fenced code and command presentation.
- **Field / Field Border** (`--field`, `--field-border`): the composer and editable fields; the border disappears in dark mode.
- **Structural Border** (`--border`): hairline separation for cards, menus, code, and desktop panel divisions.
- **Primary Foreground** (`--fg`): readable titles, prose, and active controls.
- **Surface Muted Foreground** (`--fg-muted`): transcript and surface secondary content; light/dark lightness is 0.440 / 0.770.
- **Base and Sidebar Subtle Foreground** (`--fg-subtle`): reduced base and sidebar text, keyboard hints, and inactive metadata; light/dark lightness is 0.540 / 0.640.
- **Error** (`--danger`): errors and alerts only.

### Named Rules
**The Avatar-Only Color Rule.** Do not introduce a branded accent, decorative colour, or status rainbow; profile avatar imagery or its stable fallback disc carries identity, and red communicates errors only.

**The Contrast-First Attention Rule.** A waiting agent uses the ink Needs you pill with elapsed time, a thread-level ink outline, or the collapsed-sidebar ink dot—not a new colour family.

## Typography

**Display Font:** System UI stack (`ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`)
**Body Font:** System UI stack
**Label/Mono Font:** `ui-monospace, "SF Mono", "JetBrains Mono", monospace`

**Character:** Native-feeling system type keeps the dense operating surface familiar and fast to scan. Weight, contrast, truncation, and tabular figures do the work rather than display styling.

### Hierarchy
- **Display:** `display` serves the new-session question.
- **Title:** `title` marks thread, section, and card headings.
- **Body:** `body` is the default application text.
- **Prose:** `prose` is reserved for transcript markdown and composer text in the centred reading column.
- **Mono:** `mono` identifies paths, schedules, commands, code, tool targets, and technical metadata.

### Named Rules
**The Reading-Column Rule.** Keep conversation and section content in the centred 768px maximum column; do not trade readable transcript measure for an expansive dashboard grid.

## Layout

The desktop shell is a two- or three-plane workspace: a fixed 300px roster sidebar, a flexible central transcript or section column, and an on-demand artifacts/subagents panel. The central content is centred and capped at 768px with 24px horizontal padding; transcript turns keep a 40px vertical rhythm. Search and New sit above pinned 48px profile avatars and the roster; agent tools are anchored below the scrollable roster.

Profiles sort agents who need the operator first, then by recent activity. A profile row expands to sessions, limits the initial active list while retaining any waiting or open session, and owns its archive. Thread rows provide a fixed status slot, title, and age or shortcut. Avoid restoring project-based grouping.

Below 768px, the sidebar is an overlay (at most 300px or 85vw) over an inert main area. Escape closes that overlay and focus returns to the sidebar toggle; the collapsed toggle exposes an ink attention dot when any agent waits. The artifacts/subagents panel becomes a full-screen mobile layer.

## Elevation & Depth

The system is flat by default. Different neutral fills establish planes; hairline borders define durable containers and divisions. Shadow is limited to floating surfaces, including the composer, menus, palette, toasts, and reconnect notice. The composer uses `0 2px 12px oklch(0 0 0 / 0.07)`; no ambient card-shadow stack is used.

### Named Rules
**The Float-Only Shadow Rule.** Apply depth to transient or floating interaction surfaces, never to every roster row, transcript turn, or content card.

## Shapes

Rows and exposed icon controls use the compact `row` corner language. Cards, code blocks, tool output, prompt cards, menus, and toasts use the softer `surface` language; routine application cards use the `card` language. The composer is a broad pill-like field, while actions, profile selectors, tabs, metadata badges, and status controls are fully rounded. Borders are selective: use them for code, menus, cards, editable fields, and panel seams—not as a substitute for surface hierarchy.

## Components

### Buttons
- **Character:** Quiet rectangular row actions and circular icon actions recede until hover or focus; decisive actions are compact ink pills or circles.
- **Primary:** `button-ink` sends a message and selects the first approval choice.
- **Quiet:** `button-quiet` handles row actions, navigation, and secondary controls with a surface hover treatment.
- **Hover / Focus:** Hover raises contrast through a surface fill; visible focus is a 2px ink outline with 2px offset. Disabled controls lower opacity rather than changing palette.

### Chips
- **Style:** Profile pills, selectors, tabs, counts, and approval choices use the pill shape with surface fills and muted text until selected.
- **Waiting state:** `needs-you` pairs the exact label “Needs you” with elapsed time in an ink pill; do not replace it with an unexplained dot when the roster is visible.

### Cards / Containers
- **Character:** Surface cards hold approval and clarify prompts, artifacts, subagents, cron jobs, and unavailable-state explanations without becoming a grid system.
- **Background:** `card-surface` sits on the canvas with a structural border; approval and clarify cards use an ink-tinted border to demand a response.
- **Internal Padding:** Compact cards use the observed card spacing; transcript tool and code content stays dense and mono.

### Inputs / Fields
- **Style:** Search, filters, answers, project-path entry, and the composer use field fill with a restrained field border and no ornamental treatment.
- **Composer:** `field-pill` is the persistent bottom control: transcript-sized input, attachment control at left, model and reasoning controls at right, and a circular ink send/stop button.
- **Focus:** Fields suppress the browser outline only when their border shifts to the subtle foreground token; all other focusable controls retain the global ink outline.

### Navigation
- **Sidebar:** A roster of profile rows, not projects. Pinned profiles are avatar-forward; each agent row shows name, one-line activity, optional Needs you elapsed-time pill, and an expandable session list with that profile's archive.
- **Thread rows:** A status glyph, truncated title, and age or shortcut occupy one compact row. Row actions remain hover/focus reveals; the active thread gains a surface fill.
- **Panel tabs:** Artifacts and Subagents are pill tabs. The desktop panel is on demand; mobile makes it full screen.

### Agent Avatar
- **Character:** A round agent face provides the system's only persistent colour.
- **Source:** Use the Hermes-provided avatar when present. Otherwise, derive a stable fallback hue from the profile name and render its initial with contrast-aware ink.

## Do's and Don'ts

### Do:
- **Do** put agents waiting on the operator before other profiles and show their elapsed wait in the visible roster.
- **Do** preserve profile ownership: sessions expand under their agent and archives remain per profile.
- **Do** use neutral planes, type weight, and `--ink` to express interaction state across both themes.
- **Do** preserve keyboard access, visible focus, Escape dismissal, focus return, and reduced-motion behavior.
- **Do** use the responsive overlay/sidebar and full-screen mobile panel patterns rather than squeezing desktop planes into a narrow viewport.

### Don't:
- **Don't** restore project-grouped session navigation or present the app as a generic chat-history client.
- **Don't** add gradients, glass, side-stripe accents, card grids, confirmation modals, or decorative status colours.
- **Don't** use shadows as routine card decoration or introduce a shadow stack for transcript content.
- **Don't** replace inline approval and clarify controls with a separate modal flow.
