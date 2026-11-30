import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library'
import { createSignal } from 'solid-js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppContext, type App } from '../../../src/app-context'
import type { Profile } from '../../../src/state/profiles'
import type { SessionRow } from '../../../src/state/types'
import { DisconnectedError, type GatewayClientLike } from '../../../src/gateway/client'
import { installGlobalKeys } from '../../../src/lib/keys'
import { createProfilesStore } from '../../../src/state/profiles'
import { createUiStore } from '../../../src/state/ui'
import { Sidebar } from '../../../src/ui/sidebar/Sidebar'

function profile(name: string, isDefault: boolean): Profile {
  return { name, title: name === 'default' ? 'Hermes' : 'Engineering', isDefault, model: null, provider: null, description: null, skillCount: 0, hasAvatar: false, pinned: false, color: null, latest: null }
}

function sidebarApp(options: { hydrated?: boolean; loadError?: boolean; sidebarCollapsed?: boolean; collapseDefault?: boolean; archived?: boolean; waiting?: boolean } = {}) {
  const values = new Map<string, string>()
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
  } as Storage
  if (options.sidebarCollapsed) values.set('hermes-ui.sidebar', 'true')
  if (options.collapseDefault) values.set('hermes-ui.expanded', '[]')
  const ui = createUiStore(storage, document.createElement('html'))
  const now = Date.now() / 1000
  const row: SessionRow = { session_id: 's1', id: 's1', title: 'Original', source: null, model: 'gpt', started_at: now - 60, message_count: 0, running: false, profile: 'default' }
  const oldRow: SessionRow = { ...row, session_id: 'old', id: 'old', title: 'Old thread', started_at: now - 30 * 86_400 }
  const engRow: SessionRow = { ...row, session_id: 'e1', id: 'e1', title: 'Deploy review', started_at: now - 600, profile: 'eng' }
  const refresh = vi.fn(async () => undefined)
  const [defaultRows, setDefaultRows] = createSignal([row])
  const profiles = [profile('default', true), profile('eng', false)]
  const app = {
    client: {} as App['client'],
    profiles: {
      list: () => profiles,
      get: (name: string) => profiles.find(candidate => candidate.name === name),
      hydrated: () => true,
      loadError: () => false,
      defaultName: () => 'default',
      avatar: () => null,
    } as unknown as App['profiles'],
    threads: { get: () => undefined, rename: vi.fn(), status: () => null, profileOf: () => undefined } as unknown as App['threads'],
    sessions: {
      ofProfile: (name: string) => name === 'default'
        ? { active: defaultRows(), archive: options.archived ? [oldRow] : [] }
        : { active: [engRow], archive: [] },
      row: () => undefined,
      isArchived: () => false,
      now: () => Date.now(),
      hydrated: () => options.hydrated ?? true,
      clearUnreadAway: vi.fn(),
      hasMore: () => false,
      loadMore: async () => undefined,
      refresh,
      loadError: () => options.loadError ?? false,
      isRunning: () => false,
      liveStatus: (id: string) => options.waiting && id === 'e1' ? 'waiting' : null,
      isUnreadAway: () => false,
    } as unknown as App['sessions'],
    models: {} as App['models'],
    connection: {} as App['connection'],
    ui,
    attention: {} as App['attention'],
  } as App
  return { app, ui, refresh, row, setDefaultRows }
}

const mount = (app: App) => render(() => <AppContext.Provider value={app}><Sidebar /></AppContext.Provider>)
const settle = async () => {
  await Promise.resolve()
  await Promise.resolve()
}

beforeEach(() => history.replaceState(null, '', '/'))
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('Sidebar', () => {
  it('opens a collapsed sidebar and agent before routing rename to the row', async () => {
    const fixture = sidebarApp({ sidebarCollapsed: true, collapseDefault: true })
    mount(fixture.app)
    expect(screen.queryByTestId('thread-row')).toBeNull()

    window.dispatchEvent(new CustomEvent('hermes-ui:rename', { detail: { sessionId: 's1' } }))
    await settle()

    expect(fixture.ui.sidebarCollapsed()).toBe(false)
    expect(fixture.ui.expandedProfiles()?.has('default')).toBe(true)
    expect(document.activeElement).toBe(screen.getByDisplayValue('Original'))
  })

  it('keeps a face per agent in the collapsed rail, marks the one waiting on you and opens its waiting thread', () => {
    const fixture = sidebarApp({ sidebarCollapsed: true, waiting: true })
    const result = mount(fixture.app)
    const agents = [...result.getByRole('list', { name: 'Agents' }).querySelectorAll('button')].map(button => button.getAttribute('aria-label'))

    expect(agents).toEqual(['Engineering, needs you · 10m', 'Hermes'])
    fireEvent.click(result.getByRole('button', { name: 'Engineering, needs you · 10m' }))

    expect(fixture.ui.view()).toMatchObject({ kind: 'thread', sessionId: 'e1', profile: 'eng' })
    expect(fixture.ui.sidebarCollapsed()).toBe(true)
  })

  it('shows a quiet loading state before stored sessions hydrate', () => {
    mount(sidebarApp({ hydrated: false }).app)

    expect(screen.getByRole('status').textContent).toBe('Loading agents…')
  })

  it('offers a retry after the first sidebar refresh fails', async () => {
    const fixture = sidebarApp({ hydrated: false, loadError: true })
    mount(fixture.app)

    expect(screen.getByText("Couldn't load threads")).toBeTruthy()
    await screen.getByRole('button', { name: 'Retry' }).click()
    expect(fixture.refresh).toHaveBeenCalledOnce()
  })

  it('routes a mounted row rename only once', async () => {
    const select = vi.spyOn(HTMLInputElement.prototype, 'select')
    mount(sidebarApp().app)

    window.dispatchEvent(new CustomEvent('hermes-ui:rename', { detail: { sessionId: 's1' } }))
    await settle()

    expect(select).toHaveBeenCalledOnce()
  })

  it('lists only the default agent\'s threads at first and opens another agent on click', async () => {
    const result = mount(sidebarApp().app)
    const listed = () => result.queryAllByTestId('thread-row').map(row => row.dataset.sessionId)

    expect(listed()).toEqual(['s1'])
    const engineering = result.getAllByRole('button', { expanded: false }).find(button => button.textContent?.includes('Engineering'))!
    await fireEvent.click(engineering)
    expect(listed()).toEqual(['s1', 'e1'])
  })

  it('puts an agent waiting on you first, with how long it has waited', () => {
    const result = mount(sidebarApp({ waiting: true }).app)
    const agents = result.getAllByTestId('profile-row').map(row => row.dataset.profile)

    expect(agents).toEqual(['eng', 'default'])
    expect(result.getByText('Needs you · 10m')).toBeTruthy()
  })

  it('keeps a thread row mounted when a refresh brings fresh row objects', () => {
    const fixture = sidebarApp()
    const result = mount(fixture.app)
    const before = result.getByTestId('thread-row')

    fixture.setDefaultRows([{ ...fixture.row, title: 'Renamed elsewhere' }])

    const after = result.getByTestId('thread-row')
    expect(after).toBe(before)
    expect(after.textContent).toContain('Renamed elsewhere')
  })

  it('shows ⌘1–9 shortcuts only while the modifier is held', () => {
    const result = mount(sidebarApp().app)
    const shortcut = /^(⌘|Ctrl\+)1$/

    expect(result.getByText('1m')).toBeTruthy()
    expect(result.queryByText(shortcut)).toBeNull()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Control', ctrlKey: true, metaKey: true }))
    expect(result.getByText(shortcut)).toBeTruthy()
    window.dispatchEvent(new KeyboardEvent('keyup', { key: 'Control' }))
    expect(result.queryByText(shortcut)).toBeNull()
  })

  it('keeps an agent\'s archived threads in a collapsed Archive without shortcuts', async () => {
    const result = mount(sidebarApp({ archived: true }).app)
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
    mount(fixture.app)

    window.dispatchEvent(new CustomEvent('hermes-ui:rename', { detail: { sessionId: 'old' } }))
    await settle()

    expect(fixture.ui.archiveOpen('default')).toBe(true)
    expect(document.activeElement).toBe(screen.getByDisplayValue('Old thread'))
  })

  it('offers a retry when the first profile listing fails, and recovers on click', async () => {
    let fail = true
    const client = {
      status: 'ready',
      request: vi.fn(async () => {
        if (fail) throw new DisconnectedError()
        return { profiles: [{ name: 'default', is_default: true }, { name: 'eng', display_name: 'Engineering' }] }
      }),
      onEvent: () => () => undefined,
      onStatus: () => () => undefined,
      onReady: () => () => undefined,
    } as unknown as GatewayClientLike
    const fixture = sidebarApp()
    const profiles = createProfilesStore({ client })
    fixture.app.profiles = profiles
    mount(fixture.app)
    expect(screen.getByRole('status').textContent).toBe('Loading agents…')

    await profiles.refresh().catch(() => undefined)
    expect(screen.getByText("Couldn't load agents")).toBeTruthy()

    fail = false
    await fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await settle()
    expect(screen.queryByRole('status')).toBeNull()
    expect(screen.getAllByTestId('profile-row').map(row => row.dataset.profile)).toEqual(['default', 'eng'])
    expect(fixture.refresh).not.toHaveBeenCalled()
  })

  it('closes the overlay on Escape without passing it to the global handler', () => {
    // Narrow screen: the sidebar is an overlay.
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => undefined }))
    const fixture = sidebarApp()
    const interrupt = vi.fn()
    const uninstall = installGlobalKeys({ escape: interrupt })
    const result = mount(fixture.app)
    fixture.ui.toggleSidebar()
    expect(fixture.ui.sidebarOverlay()).toBe(true)

    fireEvent.keyDown(result.getByRole('button', { name: 'Hide sidebar' }), { key: 'Escape' })
    expect(fixture.ui.sidebarOverlay()).toBe(false)
    expect(interrupt).not.toHaveBeenCalled()

    // With no overlay to dismiss, Escape still reaches the global handler.
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(interrupt).toHaveBeenCalledOnce()
    uninstall()
  })
})
