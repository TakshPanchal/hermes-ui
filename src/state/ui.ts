import { createSignal } from 'solid-js'
import { readStorage, removeStorage, resolveStorage, writeStorage } from '../lib/storage'

export type ThemeOverride = 'system' | 'light' | 'dark'
/** Profile-level pages the sidebar's bottom rows open. */
export type Section = 'skills' | 'cron' | 'kanban' | 'memory' | 'settings'
export const SECTIONS: readonly Section[] = ['skills', 'cron', 'kanban', 'memory', 'settings']
/** The side panel beside a thread. */
export type PanelTab = 'artifacts' | 'subagents'
/** `profile` null: not named; a thread then belongs to the profile it was listed under, else the launch profile. */
export type View =
  | { kind: 'thread'; sessionId: string; profile: string | null }
  | { kind: 'new'; cwd: string | null; profile: string | null }
  | { kind: 'section'; section: Section; profile: string | null }

export interface UiStore {
  view(): View
  openThread(sessionId: string, profile?: string | null): void
  openNew(cwd: string | null, profile?: string | null): void
  openSection(section: Section, profile?: string | null): void
  sidebarCollapsed(): boolean
  toggleSidebar(): void
  /** True while the sidebar is open over the page on a narrow screen; the page behind is inert. */
  sidebarOverlay(): boolean
  theme(): ThemeOverride
  setTheme(theme: ThemeOverride): void
  paletteOpen(): boolean
  setPaletteOpen(open: boolean): void
  /** Open the palette with its search already filled in. */
  openPalette(query?: string): void
  paletteSeed(): string
  /** Text waiting to be placed in a thread's message box (after a rewind or a fork). */
  draftFor(sessionId: string): string | undefined
  setDraft(sessionId: string, text: string): void
  clearDraft(sessionId: string): void
  /** Profiles whose threads the sidebar lists; null until the user first expands or collapses one. */
  expandedProfiles(): ReadonlySet<string> | null
  setExpandedProfiles(profiles: ReadonlySet<string>): void
  /** Profiles listing every active thread instead of the newest few. */
  showsAll(profile: string): boolean
  toggleShowAll(profile: string): void
  /** Profiles with their Archive open. */
  archiveOpen(profile: string): boolean
  toggleArchive(profile: string): void
  /** The side panel tab a thread last had open, remembered per thread; null when closed. */
  panel(sessionId: string): PanelTab | null
  setPanel(sessionId: string, tab: PanelTab | null): void
}

const PANEL_LIMIT = 200

function readBoolean(storage: Storage | undefined, key: string): boolean {
  return readStorage(storage, key) === 'true'
}

function readNames(storage: Storage | undefined, key: string): ReadonlySet<string> | null {
  try {
    const value: unknown = JSON.parse(readStorage(storage, key) ?? 'null')
    return Array.isArray(value) ? new Set(value.filter((item): item is string => typeof item === 'string')) : null
  } catch {
    return null
  }
}

function readPanels(storage: Storage | undefined): ReadonlyMap<string, PanelTab> {
  try {
    const value: unknown = JSON.parse(readStorage(storage, 'hermes-ui.panels') ?? '[]')
    const entries = Array.isArray(value) ? value.filter((item): item is [string, PanelTab] =>
      Array.isArray(item) && typeof item[0] === 'string' && (item[1] === 'artifacts' || item[1] === 'subagents')) : []
    return new Map(entries)
  } catch {
    return new Map()
  }
}

function readTheme(storage: Storage | undefined): ThemeOverride {
  const value = readStorage(storage, 'hermes-ui.theme')
  return value === 'light' || value === 'dark' ? value : 'system'
}

const ROUTE_HASH = /^#(?:\/p\/([^/]+))?\/(t|s)\/(.+)$/

function viewFromHash(hash: string): View {
  const match = ROUTE_HASH.exec(hash)
  if (!match) return { kind: 'new', cwd: null, profile: null }
  try {
    const profile = match[1] === undefined ? null : decodeURIComponent(match[1])
    const target = decodeURIComponent(match[3]!)
    if (match[2] === 't') return { kind: 'thread', sessionId: target, profile }
    const section = SECTIONS.find(candidate => candidate === target)
    return section ? { kind: 'section', section, profile } : { kind: 'new', cwd: null, profile: null }
  } catch {
    return { kind: 'new', cwd: null, profile: null }
  }
}

function routeHash(kind: 't' | 's', target: string, profile: string | null): string {
  return `#${profile === null ? '' : `/p/${encodeURIComponent(profile)}`}/${kind}/${encodeURIComponent(target)}`
}

function writeHash(hash: string): void {
  if (location.hash === hash) return
  try {
    history.pushState(null, '', hash || `${location.pathname}${location.search}`)
  } catch {
    // History can be unavailable in sandboxed contexts; the view still changes.
  }
}

function toggled(set: ReadonlySet<string>, name: string): ReadonlySet<string> {
  const next = new Set(set)
  if (!next.delete(name)) next.add(name)
  return next
}

export function createUiStore(storage?: Storage, root: HTMLElement = document.documentElement): UiStore {
  const persistentStorage = resolveStorage(storage)
  const [view, setView] = createSignal<View>(viewFromHash(location.hash))
  const [paletteSeed, setPaletteSeed] = createSignal('')
  const [drafts, setDrafts] = createSignal<Readonly<Record<string, string>>>({})
  window.addEventListener('popstate', () => setView(viewFromHash(location.hash)))
  const [sidebarCollapsed, setSidebarCollapsed] = createSignal(readBoolean(persistentStorage, 'hermes-ui.sidebar'))
  // Below the md breakpoint the sidebar overlays the page: it starts closed, closes on navigation, and is not persisted.
  const narrowQuery = window.matchMedia?.('(max-width: 767px)')
  const [narrow, setNarrow] = createSignal(narrowQuery?.matches ?? false)
  narrowQuery?.addEventListener('change', event => setNarrow(event.matches))
  const [overlayOpen, setOverlayOpen] = createSignal(false)
  const [theme, setThemeValue] = createSignal<ThemeOverride>(readTheme(persistentStorage))
  const [paletteOpen, setPaletteOpen] = createSignal(false)
  const [expanded, setExpanded] = createSignal(readNames(persistentStorage, 'hermes-ui.expanded'))
  const [showAll, setShowAll] = createSignal<ReadonlySet<string>>(new Set())
  const [archives, setArchives] = createSignal<ReadonlySet<string>>(readNames(persistentStorage, 'hermes-ui.archives-open') ?? new Set())
  const [panels, setPanels] = createSignal(readPanels(persistentStorage))
  const setTheme = (value: ThemeOverride) => {
    setThemeValue(value)
    if (value === 'system') {
      root.removeAttribute('data-theme')
      removeStorage(persistentStorage, 'hermes-ui.theme')
    } else {
      root.dataset.theme = value
      writeStorage(persistentStorage, 'hermes-ui.theme', value)
    }
  }
  setTheme(theme())

  return {
    view,
    openThread: (sessionId, profile = null) => {
      writeHash(routeHash('t', sessionId, profile))
      setView({ kind: 'thread', sessionId, profile })
      setOverlayOpen(false)
    },
    openNew: (cwd, profile = null) => {
      writeHash('')
      setView({ kind: 'new', cwd, profile })
      setOverlayOpen(false)
    },
    openSection: (section, profile = null) => {
      writeHash(routeHash('s', section, profile))
      setView({ kind: 'section', section, profile })
      setOverlayOpen(false)
    },
    sidebarCollapsed: () => narrow() ? !overlayOpen() : sidebarCollapsed(),
    toggleSidebar: () => {
      if (narrow()) {
        setOverlayOpen(!overlayOpen())
        return
      }
      const next = !sidebarCollapsed()
      setSidebarCollapsed(next)
      writeStorage(persistentStorage, 'hermes-ui.sidebar', String(next))
    },
    sidebarOverlay: () => narrow() && overlayOpen(),
    theme,
    setTheme,
    paletteOpen,
    setPaletteOpen: open => {
      setPaletteSeed('')
      setPaletteOpen(open)
    },
    openPalette: (query = '') => {
      setPaletteSeed(query)
      setPaletteOpen(true)
    },
    paletteSeed,
    draftFor: sessionId => drafts()[sessionId],
    setDraft: (sessionId, text) => setDrafts(current => ({ ...current, [sessionId]: text })),
    clearDraft: sessionId => setDrafts(current => {
      if (!(sessionId in current)) return current
      const next = { ...current }
      delete next[sessionId]
      return next
    }),
    expandedProfiles: expanded,
    setExpandedProfiles: profiles => {
      setExpanded(profiles)
      writeStorage(persistentStorage, 'hermes-ui.expanded', JSON.stringify([...profiles]))
    },
    showsAll: profile => showAll().has(profile),
    toggleShowAll: profile => setShowAll(current => toggled(current, profile)),
    archiveOpen: profile => archives().has(profile),
    toggleArchive: profile => {
      const next = toggled(archives(), profile)
      setArchives(next)
      writeStorage(persistentStorage, 'hermes-ui.archives-open', JSON.stringify([...next]))
    },
    panel: sessionId => panels().get(sessionId) ?? null,
    setPanel: (sessionId, tab) => {
      const next = new Map(panels())
      next.delete(sessionId)
      if (tab !== null) next.set(sessionId, tab)
      // Newest last: the oldest remembered threads drop off first.
      while (next.size > PANEL_LIMIT) next.delete(next.keys().next().value!)
      setPanels(next)
      writeStorage(persistentStorage, 'hermes-ui.panels', JSON.stringify([...next]))
    },
  }
}
