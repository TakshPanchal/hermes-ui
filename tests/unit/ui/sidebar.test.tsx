import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library'
import { createSignal } from 'solid-js'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AppContext, type App } from '../../../src/app-context'
import { Sidebar } from '../../../src/ui/sidebar/Sidebar'

function sidebarApp(options: { hydrated?: boolean; loadError?: boolean; sidebarCollapsed?: boolean; groupCollapsed?: boolean; archived?: boolean } = {}) {
  const [sidebarCollapsed, setSidebarCollapsed] = createSignal(options.sidebarCollapsed ?? false)
  const [collapsedGroups, setCollapsedGroups] = createSignal<ReadonlySet<string>>(options.groupCollapsed ? new Set(['/project']) : new Set())
  const [archiveOpen, setArchiveOpen] = createSignal(false)
  const row = {
    session_id: 's1',
    id: 's1',
    title: 'Original',
    source: null,
    model: 'gpt',
    started_at: Date.now() / 1000,
    message_count: 0,
    running: false,
  }
  const oldRow = { ...row, session_id: 'old', id: 'old', title: 'Old thread', started_at: row.started_at - 30 * 86_400 }
  const toggleSidebar = vi.fn(() => setSidebarCollapsed(false))
  const toggleGroup = vi.fn((key: string) => {
    const next = new Set(collapsedGroups())
    next.has(key) ? next.delete(key) : next.add(key)
    setCollapsedGroups(next)
  })
  const refresh = vi.fn(async () => undefined)
  const toggleArchive = vi.fn(() => setArchiveOpen(!archiveOpen()))
  const app = {
    client: {} as App['client'],
    threads: { get: () => undefined, rename: vi.fn() } as unknown as App['threads'],
    sessions: {
      groups: () => [{ key: '/project', cwd: '/project', label: 'project', newest: row.started_at, rows: [row] }],
      archive: () => options.archived ? [oldRow] : [],
      isArchived: () => false,
      now: () => Date.now(),
      hydrated: () => options.hydrated ?? true,
      clearUnreadAway: vi.fn(),
      hasMore: () => false,
      loadMore: async () => undefined,
      refresh,
      loadError: () => options.loadError ?? false,
      isRunning: () => false,
      isUnreadAway: () => false,
    } as unknown as App['sessions'],
    models: {} as App['models'],
    connection: {} as App['connection'],
    ui: {
      view: () => ({ kind: 'new' as const, cwd: null }),
      openNew: vi.fn(),
      openThread: vi.fn(),
      sidebarCollapsed,
      toggleSidebar,
      paletteOpen: () => false,
      setPaletteOpen: vi.fn(),
      collapsedGroups,
      toggleGroup,
      archiveOpen,
      toggleArchive,
    } as unknown as App['ui'],
    attention: {} as App['attention'],
  } as App
  return { app, sidebarCollapsed, collapsedGroups, toggleSidebar, toggleGroup, toggleArchive, refresh }
}

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('Sidebar', () => {
  it('expands a collapsed sidebar and group before routing rename to the row', async () => {
    const fixture = sidebarApp({ sidebarCollapsed: true, groupCollapsed: true })
    render(() => <AppContext.Provider value={fixture.app}><Sidebar /></AppContext.Provider>)

    window.dispatchEvent(new CustomEvent('hermes-ui:rename', { detail: { sessionId: 's1' } }))
    await Promise.resolve()
    await Promise.resolve()

    expect(fixture.toggleSidebar).toHaveBeenCalledOnce()
    expect(fixture.toggleGroup).toHaveBeenCalledWith('/project')
    expect(fixture.sidebarCollapsed()).toBe(false)
    expect(fixture.collapsedGroups().has('/project')).toBe(false)
    expect(document.activeElement).toBe(screen.getByDisplayValue('Original'))
  })

  it('shows a quiet loading state before stored sessions hydrate', () => {
    const fixture = sidebarApp({ hydrated: false })
    render(() => <AppContext.Provider value={fixture.app}><Sidebar /></AppContext.Provider>)

    expect(screen.getByRole('status').textContent).toBe('Loading threads…')
  })

  it('offers a retry after the first sidebar refresh fails', async () => {
    const fixture = sidebarApp({ hydrated: false, loadError: true })
    render(() => <AppContext.Provider value={fixture.app}><Sidebar /></AppContext.Provider>)

    expect(screen.getByText("Couldn't load threads")).toBeTruthy()
    await screen.getByRole('button', { name: 'Retry' }).click()
    expect(fixture.refresh).toHaveBeenCalledOnce()
  })

  it('routes a mounted row rename only once', async () => {
    const fixture = sidebarApp()
    const select = vi.spyOn(HTMLInputElement.prototype, 'select')
    render(() => <AppContext.Provider value={fixture.app}><Sidebar /></AppContext.Provider>)

    window.dispatchEvent(new CustomEvent('hermes-ui:rename', { detail: { sessionId: 's1' } }))
    await Promise.resolve()
    await Promise.resolve()

    expect(select).toHaveBeenCalledOnce()
  })

  it('shows ⌘1–9 shortcuts only while the modifier is held', () => {
    const fixture = sidebarApp()
    const result = render(() => <AppContext.Provider value={fixture.app}><Sidebar /></AppContext.Provider>)
    const shortcut = /^(⌘|Ctrl\+)1$/

    expect(result.getByText('now')).toBeTruthy()
    expect(result.queryByText(shortcut)).toBeNull()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Control', ctrlKey: true, metaKey: true }))
    expect(result.getByText(shortcut)).toBeTruthy()
    window.dispatchEvent(new KeyboardEvent('keyup', { key: 'Control' }))
    expect(result.queryByText(shortcut)).toBeNull()
  })

  it('keeps archived threads in a collapsed Archive section without shortcuts', async () => {
    const fixture = sidebarApp({ archived: true })
    const result = render(() => <AppContext.Provider value={fixture.app}><Sidebar /></AppContext.Provider>)
    const toggle = result.getByRole('button', { name: /^Archive/ })

    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(toggle.textContent).toContain('1')
    expect(result.queryByText('Old thread')).toBeNull()
    await fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    expect(result.getByText('Old thread')).toBeTruthy()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Control', ctrlKey: true, metaKey: true }))
    expect(result.getAllByText(/^(⌘|Ctrl\+)\d$/)).toHaveLength(1)
    window.dispatchEvent(new KeyboardEvent('keyup', { key: 'Control' }))
  })

  it('opens the Archive before routing rename to an archived row', async () => {
    const fixture = sidebarApp({ archived: true })
    render(() => <AppContext.Provider value={fixture.app}><Sidebar /></AppContext.Provider>)

    window.dispatchEvent(new CustomEvent('hermes-ui:rename', { detail: { sessionId: 'old' } }))
    await Promise.resolve()
    await Promise.resolve()

    expect(fixture.toggleArchive).toHaveBeenCalledOnce()
    expect(document.activeElement).toBe(screen.getByDisplayValue('Old thread'))
  })
})
