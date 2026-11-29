import { cleanup, render, screen } from '@solidjs/testing-library'
import { createSignal } from 'solid-js'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AppContext, type App } from '../../../src/app-context'
import { Sidebar } from '../../../src/ui/sidebar/Sidebar'

function sidebarApp(options: { hydrated?: boolean; loadError?: boolean; sidebarCollapsed?: boolean; groupCollapsed?: boolean } = {}) {
  const [sidebarCollapsed, setSidebarCollapsed] = createSignal(options.sidebarCollapsed ?? false)
  const [collapsedGroups, setCollapsedGroups] = createSignal<ReadonlySet<string>>(options.groupCollapsed ? new Set(['/project']) : new Set())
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
  const toggleSidebar = vi.fn(() => setSidebarCollapsed(false))
  const toggleGroup = vi.fn((key: string) => {
    const next = new Set(collapsedGroups())
    next.has(key) ? next.delete(key) : next.add(key)
    setCollapsedGroups(next)
  })
  const refresh = vi.fn(async () => undefined)
  const app = {
    client: {} as App['client'],
    threads: { get: () => undefined, rename: vi.fn() } as unknown as App['threads'],
    sessions: {
      groups: () => [{ key: '/project', cwd: '/project', label: 'project', newest: row.started_at, rows: [row] }],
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
    } as unknown as App['ui'],
    attention: {} as App['attention'],
  } as App
  return { app, sidebarCollapsed, collapsedGroups, toggleSidebar, toggleGroup, refresh }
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

  it('refreshes row times on the shared minute timer', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-03-04T12:00:00Z'))
    const fixture = sidebarApp()
    const result = render(() => <AppContext.Provider value={fixture.app}><Sidebar /></AppContext.Provider>)

    expect(result.getByText('gpt · now')).toBeTruthy()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(result.getByText('gpt · 1m')).toBeTruthy()
  })
})
