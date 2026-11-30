import { cleanup, fireEvent, render, screen as domScreen } from '@solidjs/testing-library'
import { createComponent, createSignal } from 'solid-js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppContext, type App } from '../../../src/app-context'
import type { SessionRow } from '../../../src/state/types'
import { buildCommands, filterCommands } from '../../../src/ui/palette/commands'
import { Palette } from '../../../src/ui/palette/Palette'
import { ThreadRow } from '../../../src/ui/sidebar/ThreadRow'

function row(sessionId: string, title = sessionId): SessionRow {
  return {
    session_id: sessionId,
    id: sessionId,
    title,
    source: null,
    started_at: 0,
    message_count: 0,
    running: false,
  } as SessionRow
}

function app(): App {
  return {
    client: {} as App['client'],
    threads: { get: (id: string) => id === 'running' ? { running: true } : { running: false }, profileOf: () => undefined } as unknown as App['threads'],
    profiles: { list: () => [], get: () => undefined, defaultName: () => 'default' } as unknown as App['profiles'],
    sessions: {
      groups: () => [{ key: '/work/a', cwd: '/work/a', label: 'a', newest: 2, rows: [{ session_id: 'newest' }, { session_id: 'older' }] }],
      rows: () => [],
      isRunning: () => false,
      isArchived: () => false,
    } as unknown as App['sessions'],
    models: {} as App['models'],
    connection: {} as App['connection'],
    ui: {
      view: () => ({ kind: 'thread' as const, sessionId: 'running', profile: null }),
      openNew: vi.fn(),
      openThread: vi.fn(),
      setTheme: vi.fn(),
      theme: () => 'system',
      toggleSidebar: vi.fn(),
    } as unknown as App['ui'],
    attention: {} as App['attention'],
  }
}

function paletteApp(search: App['sessions']['search'], activeId?: string) {
  const [paletteOpen, setPaletteOpen] = createSignal(true)
  const openThread = vi.fn()
  return {
    app: {
      client: {} as App['client'],
      threads: { get: () => ({ running: false }), profileOf: () => undefined } as unknown as App['threads'],
      profiles: { list: () => [], get: () => undefined, defaultName: () => 'default' } as unknown as App['profiles'],
      sessions: { rows: () => [row('local', 'Local thread')], groups: () => [], isRunning: () => false, isArchived: () => false, search } as unknown as App['sessions'],
      models: {} as App['models'],
      connection: {} as App['connection'],
      ui: {
        view: () => activeId ? { kind: 'thread' as const, sessionId: activeId, profile: null } : { kind: 'new' as const, cwd: null, profile: null },
        openSection: vi.fn(),
        openNew: vi.fn(),
        openThread,
        setTheme: vi.fn(),
        theme: () => 'system' as const,
        toggleSidebar: vi.fn(),
        paletteOpen,
        setPaletteOpen,
        openPalette: vi.fn(),
        paletteSeed: () => '',
        draftFor: () => undefined,
        setDraft: vi.fn(),
        clearDraft: vi.fn(),
        sidebarCollapsed: () => false,
        sidebarOverlay: () => false,
        expandedProfiles: () => null,
        setExpandedProfiles: vi.fn(),
        showsAll: () => false,
        toggleShowAll: vi.fn(),
        archiveOpen: () => false,
        toggleArchive: vi.fn(),
        panel: () => null,
        setPanel: vi.fn(),
      },
      attention: {} as App['attention'],
    } as App,
    paletteOpen,
    openThread,
  }
}

async function flush(): Promise<void> {
  await Promise.resolve()
  await Promise.resolve()
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(nextResolve => { resolve = nextResolve })
  return { promise, resolve }
}

beforeEach(() => {
  vi.stubGlobal('scrollTo', vi.fn())
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('palette commands', () => {
  it('builds active-thread, theme, project, and sidebar commands with guarded deletion', () => {
    const commands = buildCommands(app())

    expect(commands.find((command) => command.id === 'delete-thread')?.disabled).toBe('Stop the turn first')
    expect(commands.find((command) => command.id === 'archive-thread')?.disabled).toBe('Stop the turn first')
    expect(commands.find((command) => command.id === 'new-thread')?.hint).toBe('⌘N')
    expect(commands.find((command) => command.id === 'jump:/work/a')?.label).toBe('Jump to project: a')
    expect(commands.map((command) => command.label)).toContain('Theme: Dark')
    expect(commands.find((command) => command.id === 'jump:/work/a')?.detail).toBe('/work/a')
  })

  it('disables deletion when the session feed reports a running turn', () => {
    const value = app()
    const threads = value.threads as unknown as { get: (sessionId: string) => { running: boolean } }
    const sessions = value.sessions as unknown as { isRunning: (sessionId: string) => boolean }
    threads.get = () => ({ running: false })
    sessions.isRunning = () => true

    expect(buildCommands(value).find(command => command.id === 'delete-thread')?.disabled).toBe('Stop the turn first')
  })

  it('offers Unarchive for an active thread archived here', () => {
    const value = app()
    const sessions = value.sessions as unknown as { isArchived: (sessionId: string) => boolean }
    sessions.isArchived = sessionId => sessionId === 'running'
    const ids = buildCommands(value).map(command => command.id)

    expect(ids).toContain('unarchive-thread')
    expect(ids).not.toContain('archive-thread')
  })

  it('deduplicates project jumps by path', () => {
    const value = app()
    const sessions = value.sessions as unknown as { groups: () => { key: string; cwd: string; label: string; newest: number; rows: { session_id: string }[] }[] }
    sessions.groups = () => [
      { key: '/work/a', cwd: '/work/a', label: 'a', newest: 2, rows: [{ session_id: 'newest' }] },
      { key: '/work/a-again', cwd: '/work/a', label: 'a', newest: 1, rows: [{ session_id: 'older' }] },
    ]

    expect(buildCommands(value).filter(command => command.id.startsWith('jump:')).map(command => command.label)).toEqual(['Jump to project: a'])
  })

  it('filters labels with a case-insensitive subsequence match', () => {
    const commands = [
      { id: 'one', label: 'New thread', run: () => undefined },
      { id: 'two', label: 'Toggle sidebar', run: () => undefined },
    ]

    expect(filterCommands(commands, 'nt')).toEqual([commands[0]])
    expect(filterCommands(commands, 'TSB')).toEqual([commands[1]])
    expect(filterCommands(commands, 'missing')).toEqual([])
  })
})

describe('Palette', () => {
  it('debounces search and discards stale server results', async () => {
    vi.useFakeTimers()
    const first = deferred<SessionRow[]>()
    const second = deferred<SessionRow[]>()
    const search = vi.fn((query: string) => {
      if (query === 'first') return first.promise
      if (query === 'second') return second.promise
      return Promise.resolve([])
    })
    const fixture = paletteApp(search)
    render(() => createComponent(AppContext.Provider, {
      value: fixture.app,
      get children() { return createComponent(Palette, {}) },
    }))
    const input = domScreen.getByPlaceholderText('Search commands and threads') as HTMLInputElement

    await vi.advanceTimersByTimeAsync(150)
    input.value = 'first'
    await fireEvent.input(input)
    await vi.advanceTimersByTimeAsync(150)
    input.value = 'second'
    await fireEvent.input(input)
    await vi.advanceTimersByTimeAsync(150)

    second.resolve([row('second', 'Second result')])
    await flush()
    expect(domScreen.getByText('Second result')).toBeTruthy()

    first.resolve([row('first', 'First result')])
    await flush()
    expect(domScreen.getByText('Second result')).toBeTruthy()
    expect(domScreen.queryByText('First result')).toBeNull()
  })

  it('restores local ranking and selection after clearing a searched query', async () => {
    vi.useFakeTimers()
    const search = vi.fn(async () => [row('remote', 'Remote result')])
    const fixture = paletteApp(search)
    render(() => createComponent(AppContext.Provider, {
      value: fixture.app,
      get children() { return createComponent(Palette, {}) },
    }))
    const input = domScreen.getByRole('combobox') as HTMLInputElement

    input.value = 'e'
    await fireEvent.input(input)
    await vi.advanceTimersByTimeAsync(150)
    await flush()
    expect(domScreen.getByText('Remote result')).toBeTruthy()
    await fireEvent.keyDown(domScreen.getByRole('dialog'), { key: 'ArrowDown' })

    input.value = ''
    await fireEvent.input(input)

    expect(domScreen.getByText('Local thread')).toBeTruthy()
    expect(domScreen.queryByText('Remote result')).toBeNull()
    expect(input.getAttribute('aria-activedescendant')).toBe('palette-command-new-thread')
  })

  it('coalesces rapid typing into one non-empty server search', async () => {
    vi.useFakeTimers()
    const search = vi.fn(async () => [])
    const fixture = paletteApp(search)
    render(() => createComponent(AppContext.Provider, {
      value: fixture.app,
      get children() { return createComponent(Palette, {}) },
    }))
    const input = domScreen.getByPlaceholderText('Search commands and threads') as HTMLInputElement

    await vi.advanceTimersByTimeAsync(150)
    input.value = 'r'
    await fireEvent.input(input)
    input.value = 're'
    await fireEvent.input(input)
    input.value = 'ren'
    await fireEvent.input(input)
    await vi.advanceTimersByTimeAsync(149)
    expect(search).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(1)
    expect(search).toHaveBeenCalledTimes(1)
    expect(search).toHaveBeenCalledWith('ren')
  })

  it('exposes the selected result through combobox semantics', async () => {
    const fixture = paletteApp(vi.fn(async () => []))
    render(() => createComponent(AppContext.Provider, {
      value: fixture.app,
      get children() { return createComponent(Palette, {}) },
    }))

    const input = domScreen.getByRole('combobox')
    const options = domScreen.getAllByRole('option')
    expect(input.getAttribute('aria-controls')).toBe('palette-results')
    expect(input.getAttribute('aria-expanded')).toBe('true')
    expect(input.getAttribute('aria-activedescendant')).toBe(options[0]?.id)
    expect(options[0]?.getAttribute('aria-selected')).toBe('true')
    await fireEvent.keyDown(domScreen.getByRole('dialog'), { key: 'ArrowDown' })
    expect(input.getAttribute('aria-activedescendant')).toBe(options[1]?.id)
    expect(options[1]?.getAttribute('aria-selected')).toBe('true')
  })

  it('waits for the server search before announcing no matches', async () => {
    vi.useFakeTimers()
    const remote = deferred<SessionRow[]>()
    const fixture = paletteApp(vi.fn(() => remote.promise))
    render(() => createComponent(AppContext.Provider, {
      value: fixture.app,
      get children() { return createComponent(Palette, {}) },
    }))
    const input = domScreen.getByRole('combobox') as HTMLInputElement

    input.value = 'zzzz'
    await fireEvent.input(input)
    expect(domScreen.queryByRole('status')).toBeNull()

    await vi.advanceTimersByTimeAsync(150)
    remote.resolve([])
    await flush()
    expect(domScreen.getByRole('status').textContent).toBe('No matching commands or threads')
  })

  it('closes on Escape without exposing an unprevented Escape to window listeners', async () => {
    const fixture = paletteApp(vi.fn(async () => []))
    const seen: boolean[] = []
    const observe = (event: KeyboardEvent) => {
      if (event.key === 'Escape') seen.push(event.defaultPrevented)
    }
    window.addEventListener('keydown', observe)
    render(() => createComponent(AppContext.Provider, {
      value: fixture.app,
      get children() { return createComponent(Palette, {}) },
    }))

    await fireEvent.keyDown(domScreen.getByRole('dialog'), { key: 'Escape' })

    window.removeEventListener('keydown', observe)
    expect(fixture.paletteOpen()).toBe(false)
    expect(seen.every(Boolean)).toBe(true)
  })
  it('focuses the model picker after Switch model closes', async () => {
    const fixture = paletteApp(vi.fn(async () => []))
    const opener = document.createElement('button')
    const modelTrigger = document.createElement('button')
    document.body.append(opener, modelTrigger)
    opener.focus()
    const focusModel = () => modelTrigger.focus()
    window.addEventListener('hermes-ui:focus-model', focusModel)
    render(() => createComponent(AppContext.Provider, {
      value: fixture.app,
      get children() { return createComponent(Palette, {}) },
    }))

    await fireEvent.click(domScreen.getByRole('option', { name: 'Switch model…' }))
    await flush()

    expect(document.activeElement).toBe(modelTrigger)
    window.removeEventListener('hermes-ui:focus-model', focusModel)
    opener.remove()
    modelTrigger.remove()
  })

  it('dispatches Rename after closing so the sidebar input retains focus', async () => {
    vi.useFakeTimers()
    const fixture = paletteApp(vi.fn(async () => []), 'rename-me')
    let paletteWasOpen = true
    const observe = () => { paletteWasOpen = fixture.paletteOpen() }
    window.addEventListener('hermes-ui:rename', observe)
    render(() => createComponent(AppContext.Provider, {
      value: fixture.app,
      get children() {
        return [
          createComponent(Palette, {}),
          createComponent(ThreadRow, {
            row: row('rename-me', 'Rename me'),
            model: { glyph: 'none', age: 'now', detail: 'gpt · now', shortcut: '⌘1', canDelete: true },
            onOpen: vi.fn(),
            onRename: vi.fn(),
            onArchive: vi.fn(),
            onDelete: vi.fn(),
          }),
        ]
      },
    }))

    await fireEvent.click(domScreen.getByRole('option', { name: 'Rename thread' }))
    await flush()
    await vi.advanceTimersByTimeAsync(0)

    window.removeEventListener('hermes-ui:rename', observe)
    expect(paletteWasOpen).toBe(false)
    expect(document.activeElement).toBe(domScreen.getByDisplayValue('Rename me'))
  })
})
