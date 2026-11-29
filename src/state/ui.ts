import { createSignal } from 'solid-js'

export type ThemeOverride = 'system' | 'light' | 'dark'
export type View = { kind: 'thread'; sessionId: string } | { kind: 'new'; cwd: string | null }

export interface UiStore {
  view(): View
  openThread(sessionId: string): void
  openNew(cwd: string | null): void
  sidebarCollapsed(): boolean
  toggleSidebar(): void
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
  collapsedGroups(): ReadonlySet<string>
  toggleGroup(key: string): void
}

function resolveStorage(storage: Storage | undefined): Storage | undefined {
  try {
    return storage ?? localStorage
  } catch {
    return undefined
  }
}

function readStorage(storage: Storage | undefined, key: string): string | null {
  try {
    return storage?.getItem(key) ?? null
  } catch {
    return null
  }
}

function writeStorage(storage: Storage | undefined, key: string, value: string): void {
  try {
    storage?.setItem(key, value)
  } catch {
    // Storage can be unavailable in private or blocked browser contexts.
  }
}

function removeStorage(storage: Storage | undefined, key: string): void {
  try {
    storage?.removeItem(key)
  } catch {
    // Storage can be unavailable in private or blocked browser contexts.
  }
}

function readBoolean(storage: Storage | undefined, key: string): boolean {
  return readStorage(storage, key) === 'true'
}

function readGroups(storage: Storage | undefined): ReadonlySet<string> {
  try {
    const value: unknown = JSON.parse(readStorage(storage, 'hermes-ui.collapsed') ?? '[]')
    return new Set(Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [])
  } catch {
    return new Set()
  }
}

function readTheme(storage: Storage | undefined): ThemeOverride {
  const value = readStorage(storage, 'hermes-ui.theme')
  return value === 'light' || value === 'dark' ? value : 'system'
}

const THREAD_HASH = /^#\/t\/(.+)$/

function viewFromHash(hash: string): View {
  const match = THREAD_HASH.exec(hash)
  if (!match) return { kind: 'new', cwd: null }
  try {
    return { kind: 'thread', sessionId: decodeURIComponent(match[1]!) }
  } catch {
    return { kind: 'new', cwd: null }
  }
}

function writeHash(hash: string): void {
  if (location.hash === hash) return
  try {
    history.pushState(null, '', hash || `${location.pathname}${location.search}`)
  } catch {
    // History can be unavailable in sandboxed contexts; the view still changes.
  }
}

export function createUiStore(storage?: Storage, root: HTMLElement = document.documentElement): UiStore {
  const persistentStorage = resolveStorage(storage)
  const [view, setView] = createSignal<View>(viewFromHash(location.hash))
  const [paletteSeed, setPaletteSeed] = createSignal('')
  const [drafts, setDrafts] = createSignal<Readonly<Record<string, string>>>({})
  window.addEventListener('popstate', () => setView(viewFromHash(location.hash)))
  const [sidebarCollapsed, setSidebarCollapsed] = createSignal(readBoolean(persistentStorage, 'hermes-ui.sidebar'))
  const [theme, setThemeValue] = createSignal<ThemeOverride>(readTheme(persistentStorage))
  const [paletteOpen, setPaletteOpen] = createSignal(false)
  const [collapsedGroups, setCollapsedGroups] = createSignal<ReadonlySet<string>>(readGroups(persistentStorage))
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
    openThread: sessionId => {
      writeHash(`#/t/${encodeURIComponent(sessionId)}`)
      setView({ kind: 'thread', sessionId })
    },
    openNew: cwd => {
      writeHash('')
      setView({ kind: 'new', cwd })
    },
    sidebarCollapsed,
    toggleSidebar: () => {
      const next = !sidebarCollapsed()
      setSidebarCollapsed(next)
      writeStorage(persistentStorage, 'hermes-ui.sidebar', String(next))
    },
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
    collapsedGroups,
    toggleGroup: key => {
      const next = new Set(collapsedGroups())
      next.has(key) ? next.delete(key) : next.add(key)
      setCollapsedGroups(next)
      writeStorage(persistentStorage, 'hermes-ui.collapsed', JSON.stringify([...next]))
    },
  }
}