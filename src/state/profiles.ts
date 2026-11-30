import { createMemo, createSignal, getOwner, onCleanup } from 'solid-js'
import type { GatewayClientLike } from '../gateway/client'
import { DisconnectedError, RpcError, TimeoutError } from '../gateway/client'
import type { CanonicalProfileRow } from '../gateway/contract'

/** A Hermes profile shown as a named agent. */
export interface Profile {
  name: string
  /** Display title: the desktop's bot title, else the profile's display name, else its name. */
  title: string
  isDefault: boolean
  model: string | null
  provider: string | null
  description: string | null
  skillCount: number
  hasAvatar: boolean
  /** Pinned in Hermes desktop; read here, never written. */
  pinned: boolean
  /** Avatar colour the desktop chose, as `#rgb` or `#rrggbb`. */
  color: string | null
  /** Latest session, for the roster's one-line activity. */
  latest: { title: string | null; preview: string | null; at: number | null } | null
}

export interface ProfilesStore {
  /** Visible profiles: the default first, then by title. */
  list(): Profile[]
  hydrated(): boolean
  /** True when profiles have never loaded and the latest attempt failed; a failed refresh after a load stays silent. */
  loadError(): boolean
  get(name: string): Profile | undefined
  /** The launch profile's name; requests that omit `profile` run there. */
  defaultName(): string
  /** The profile's avatar as a data URL once loaded; asks the gateway on first use. */
  avatar(name: string): string | null
  refresh(): Promise<void>
  dispose(): void
}

const HEX_COLOR = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null
}

export function profileFromRow(row: CanonicalProfileRow): Profile & { hidden: boolean } {
  const bot = record(record(row.ui_meta)?.['hermes-bots']) ?? {}
  const color = text(bot.color)
  const latest = row.last_session ?? row.canonical_session ?? null
  return {
    name: row.name,
    // Hermes desktop calls an untitled default profile "Hermes".
    title: text(bot.title) ?? text(row.display_name) ?? (row.is_default === true ? 'Hermes' : row.name),
    isDefault: row.is_default === true,
    model: text(row.model),
    provider: text(row.provider),
    description: text(bot.description) ?? text(row.description),
    skillCount: row.skill_count ?? 0,
    hasAvatar: row.has_avatar === true,
    pinned: bot.pinned === true,
    hidden: bot.hidden === true,
    color: color && HEX_COLOR.test(color) ? color : null,
    latest: latest ? { title: text(latest.title) ?? text(latest.root_title), preview: text(latest.preview), at: latest.last_active ?? latest.started_at ?? null } : null,
  }
}

export function sortProfiles<T extends Pick<Profile, 'isDefault' | 'title'>>(profiles: T[]): T[] {
  return [...profiles].sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || a.title.localeCompare(b.title))
}

export function createProfilesStore(deps: { client: GatewayClientLike }): ProfilesStore {
  const [rows, setRows] = createSignal<Profile[]>([])
  const [hydrated, setHydrated] = createSignal(false)
  const [loadError, setLoadError] = createSignal(false)
  const [avatars, setAvatars] = createSignal<ReadonlyMap<string, string>>(new Map())
  const requested = new Set<string>()
  let inFlight: Promise<void> | null = null
  let again = false

  const byName = createMemo(() => new Map(rows().map(profile => [profile.name, profile])))
  const load = async (): Promise<void> => {
    const result = await deps.client.request('profiles.list', { include_sessions: true }).catch((error: unknown) => {
      // Sessions wait on profiles, so only this store can report that the first load failed.
      if (!hydrated()) setLoadError(true)
      throw error
    })
    const profiles = result.profiles.map(profileFromRow)
    setRows(sortProfiles(profiles.filter(profile => !profile.hidden).map(({ hidden: _hidden, ...profile }) => profile)))
    setHydrated(true)
    setLoadError(false)
  }
  const refresh = (): Promise<void> => {
    if (inFlight) {
      again = true
      return inFlight
    }
    inFlight = load().finally(() => {
      inFlight = null
      if (again) {
        again = false
        refreshInBackground()
      }
    })
    return inFlight
  }
  const refreshInBackground = () => {
    void refresh().catch(error => {
      if (error instanceof DisconnectedError || error instanceof TimeoutError || error instanceof RpcError) return
      console.error('Could not load profiles', error)
    })
  }
  const loadAvatar = (name: string) => {
    requested.add(name)
    void deps.client.request('profiles.get_asset', { name, asset: 'avatar' }).then(result => {
      // The gateway sends the asset as a ready `data:<mime>;base64,…` URL.
      if (!result.found || !result.data?.startsWith('data:image/')) return
      setAvatars(current => new Map(current).set(name, result.data!))
    }, () => requested.delete(name))
  }
  const offReady = deps.client.onReady(refreshInBackground)
  const offEvent = deps.client.onEvent(event => { if (event.type === 'sessions.changed') refreshInBackground() })
  const dispose = () => {
    offReady()
    offEvent()
  }
  if (getOwner()) onCleanup(dispose)

  return {
    list: rows,
    hydrated,
    loadError,
    get: name => byName().get(name),
    defaultName: () => rows().find(profile => profile.isDefault)?.name ?? 'default',
    avatar: name => {
      const url = avatars().get(name)
      if (url) return url
      if (!requested.has(name) && byName().get(name)?.hasAvatar) loadAvatar(name)
      return null
    },
    refresh,
    dispose,
  }
}
