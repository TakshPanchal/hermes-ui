import { createContext, createEffect, createMemo, on, useContext, type Context } from 'solid-js'
import { GatewayClient, defaultSocketUrl } from './gateway/client'
import { createAttention, type Attention } from './state/attention'
import { createConnectionStore, type ConnectionStore } from './state/connection'
import { createModelsStore, type ModelsStore } from './state/models'
import { createProfilesStore, type ProfilesStore } from './state/profiles'
import { createSessionsStore, type SessionsStore } from './state/sessions-store'
import { createThreadsStore, type ThreadsStore } from './state/threads-store'
import { createUiStore, type UiStore } from './state/ui'

export interface App {
  client: GatewayClient
  profiles: ProfilesStore
  threads: ThreadsStore
  sessions: SessionsStore
  models: ModelsStore
  connection: ConnectionStore
  ui: UiStore
  attention: Attention
}

/** How often the gateway is asked which running threads wait on someone; it sends no event for that. */
const LIVE_STATUS_POLL_MS = 4_000

export function createApp(): App {
  const version = import.meta.env.VITE_APP_VERSION ?? '0.0.0'
  const client = new GatewayClient({ url: defaultSocketUrl(location), version })
  const ui = createUiStore()
  const profiles = createProfilesStore({ client })
  let sessions: SessionsStore | undefined
  let attention: Attention | undefined
  const threads = createThreadsStore({
    client,
    version,
    isActive: sessionId => {
      const view = ui.view()
      return view.kind === 'thread' && view.sessionId === sessionId
    },
    profileOf: sessionId => {
      const view = ui.view()
      if (view.kind === 'thread' && view.sessionId === sessionId && view.profile !== null) return view.profile
      return sessions?.row(sessionId)?.profile
    },
    onSessionGone: sessionId => sessions?.drop(sessionId),
    onTitle: (sessionId, title) => sessions?.patch(sessionId, { title }),
    onTransition: (sessionId, from, to) => {
      attention?.onTransition(sessionId, from, to)
      if (from === 'working' && (to === 'idle' || to === 'error')) void sessions?.refresh().catch(() => undefined)
    },
  })
  const profileNames = createMemo(
    () => profiles.hydrated() ? profiles.list().map(profile => profile.name) : null,
    undefined,
    { equals: (a, b) => a === b || (a !== null && b !== null && a.join('\n') === b.join('\n')) },
  )
  sessions = createSessionsStore({
    client,
    attachedIds: threads.attachedIds,
    threadRunning: threads.running,
    profiles: profileNames,
    defaultProfile: profiles.defaultName,
    statusPollMs: LIVE_STATUS_POLL_MS,
  })
  createEffect(on(profileNames, names => { if (names !== null) void sessions?.refresh().catch(() => undefined) }, { defer: true }))
  const models = createModelsStore({ client })
  const connection = createConnectionStore({ client })
  attention = createAttention({ threads, sessions, titleOf: sessionId => threads.get(sessionId)?.title ?? sessions?.row(sessionId)?.title ?? 'Hermes' })
  client.connect()
  return { client, profiles, threads, sessions, models, connection, ui, attention }
}

export const AppContext: Context<App | undefined> = createContext<App>()

export function useApp(): App {
  const app = useContext(AppContext)
  if (!app) throw new Error('useApp must be called inside AppContext.Provider')
  return app
}
