# Hermes UI

A loopback-only, keyboard-first web client for the local Hermes gateway.

Browse agent profiles and conversations, send messages and images, and follow tool calls and approval prompts from a local browser. Hermes UI supports keyboard navigation and light and dark themes.

## Screenshots

The examples below use a fictional conversation and a simulated gateway.

| Dark | Light |
| --- | --- |
| ![Hermes UI in dark mode, showing a fictional gardening conversation](docs/screenshots/hermes-dark.png) | ![Hermes UI in light mode, showing a fictional gardening conversation](docs/screenshots/hermes-light.png) |

## Requirements

- Bun 1.4 or newer
- Hermes Agent 0.23.5 or newer, available as `hermes` or configured through `HERMES_BIN`

## Install and run

```sh
bun install
bun dev
```

`bun dev` starts the Bun server on `127.0.0.1:5180` and Vite on `127.0.0.1:5173`. Open the Vite URL while developing.

For the keyboard shortcuts, use an installed PWA/app window or a dedicated browser profile. Normal browser tabs reserve shortcuts such as ⌘N, ⌘1–9, and ⌘⇧[ ] before Hermes UI can receive them.

To serve a production build:

```sh
bun run build
bun start
```

Hermes UI starts the gateway when needed with `hermes gateway ensure`; it never stops the gateway on exit or error because the gateway is shared with other Hermes clients.

## Environment

| Variable | Purpose |
| --- | --- |
| `HERMES_UI_PORT` | Bun server port; defaults to `5180`. |
| `HERMES_BIN` | Path or command name for the Hermes executable; defaults to `hermes`. |
| `HERMES_UI_DEV_ORIGIN` | Development Vite origin allowed by the server guard. `bun dev` sets it to `http://127.0.0.1:5173`. |
| `HERMES_UI_DIST` | Static asset directory served by `bun start`; defaults to `dist`. |
| `HERMES_UI_SMOKE_MODEL` | Optional model-name selection for the Playwright smoke test. A `provider/model` value matches its model-name suffix. |
| `HERMES_UI_SMOKE_SCREENSHOTS` | Optional directory for light/dark smoke screenshots; screenshots are off by default. |
| `HERMES_UI_SMOKE_EXERCISE_CLEANUP` | Set to `1` to intentionally fail after the approval card so maintenance runs can exercise `afterEach` cleanup. |

## Scripts

| Command | Purpose |
| --- | --- |
| `bun dev` | Run Vite and the Bun server together. |
| `bun run build` | Build the client into `dist`. |
| `bun start` | Serve `dist` and proxy the gateway WebSocket. |
| `bun run typecheck` | Type-check client and server projects. |
| `bun run test:unit` | Run Vitest unit and integration tests. |
| `bun run test:e2e` | Run the Playwright smoke test against the live gateway. It spends model tokens and creates then deletes a real session. |
| `bun run sync-contract` | Vendor the generated Hermes gateway contract. |
| `bun run probe` | Print gateway hello, readiness, and session-list shapes. |
| `bun run spike` | Record the live gateway fixtures used by the implementation. |

`test:e2e` uses Playwright's `reuseExistingServer` setting. If port 5180 already serves Hermes UI, the test can reuse a stale `bun start` build; stop that server before testing a fresh build.

## Security

The server binds to loopback only. It sends a Content Security Policy that limits resources and connections to the same origin (with `data:` and `blob:` images), disallows framing and form submissions, and sets `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, and `Referrer-Policy: no-referrer`.

A process that can reach its port can forge an allowed `Host` and `Origin` and therefore act as the local operator. This is an accepted v1 trade-off for a single-user machine. Hermes UI does not store or expose gateway tickets: it mints a fresh ticket for each proxy connection and never sends tickets to the browser.
