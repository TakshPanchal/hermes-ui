# Hermes UI design system

Hermes UI is dense, keyboard-first, and monochrome. The system theme selects light or dark unless the user chooses an override.

## Tokens

The application uses these semantic tokens only: `--bg`, `--surface`, `--surface-2`, `--border`, `--fg`, `--fg-muted`, `--fg-subtle`, `--ink`, and `--danger`. Neutral colors are warm OKLCH values with chroma no greater than 0.006 near hue 70. `--danger` is `oklch(0.62 0.19 25)` in light mode and `oklch(0.70 0.17 25)` in dark mode. There is no chromatic accent and neither `#000` nor `#fff` is used.

## Type and shape

UI text uses the system stack at 13px/1.4. Chat prose uses 15px/1.6, thread titles use 15px/600, and code and tool output use `ui-monospace, "SF Mono", "JetBrains Mono", monospace` at 12.5px. Rows and chips have a 6px radius; the composer has a 12px radius. Borders are one-pixel hairlines. Only the floating composer may have a faint shadow.

## Sidebar

Thread rows reserve their trailing space for a compact `⋯` action trigger only while hovered or focused; its accessible name is “Thread actions.” Before stored threads hydrate, the sidebar shows a muted “Loading threads…” state instead of an empty history.

## Motion and prohibitions

Only status transitions and disclosures animate, for 150ms with `cubic-bezier(0.25, 1, 0.5, 1)` using opacity and transform. Reduced motion disables the status pulse and spinner rotation. Gradients, glass, side-stripe borders, card grids, and confirmation modals are prohibited. Attention uses contrast, a ring shape, and one pulse; red is reserved for errors.
