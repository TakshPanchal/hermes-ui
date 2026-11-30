import { cleanup, fireEvent, render, screen as domScreen } from '@solidjs/testing-library'
import { createSignal } from 'solid-js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { App } from '../../../src/app-context'
import { toasts } from '../../../src/ui/toasts'
import { deleteWithUndo, ThreadRow } from '../../../src/ui/sidebar/ThreadRow'

const row = { session_id: 's1', id: 's1', title: 'Original', source: null, started_at: 0, message_count: 0, running: false }
const model = { glyph: 'none' as const, age: '2h', detail: 'gpt · 2h', shortcut: '⌘1', canDelete: true }

beforeEach(() => {
  vi.stubGlobal('scrollTo', vi.fn())
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('ThreadRow', () => {
  it('focuses after F2 and saves with Enter without opening', async () => {
    const rename = vi.fn()
    const open = vi.fn()
    const screen = render(() => <ThreadRow row={row} model={model} onOpen={open} onRename={rename} onArchive={vi.fn()} onDelete={vi.fn()} />)
    expect(screen.getByTestId('thread-row').getAttribute('data-session-id')).toBe('s1')
    const button = screen.getByRole('button', { name: /original/i })
    await fireEvent.keyDown(button, { key: 'F2' })
    await Promise.resolve()
    const input = screen.getByDisplayValue('Original') as HTMLInputElement
    expect(document.activeElement).toBe(input)
    input.value = 'Renamed'
    await fireEvent.input(input)
    await fireEvent.keyDown(input, { key: 'Enter' })
    await Promise.resolve()
    expect(rename).toHaveBeenCalledWith('Renamed')
    expect(open).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(button)
  })

  it('uses the preview as a fallback title for untitled threads', () => {
    const screen = render(() => <ThreadRow row={{ ...row, title: '', preview: 'Last message' }} model={model} onOpen={vi.fn()} onRename={vi.fn()} onArchive={vi.fn()} onDelete={vi.fn()} />)

    expect(screen.getByText('Last message')).toBeTruthy()
  })

  it('focuses after its rename event and absorbs Escape', async () => {
    const screen = render(() => <ThreadRow row={row} model={model} onOpen={vi.fn()} onRename={vi.fn()} onArchive={vi.fn()} onDelete={vi.fn()} />)
    window.dispatchEvent(new CustomEvent('hermes-ui:rename', { detail: { sessionId: 's1' } }))
    await Promise.resolve()
    const input = screen.getByDisplayValue('Original')
    expect(document.activeElement).toBe(input)
    const unpreventedAtWindow = vi.fn()
    const controller = new AbortController()
    window.addEventListener('keydown', event => {
      if (!event.defaultPrevented) unpreventedAtWindow()
    }, { signal: controller.signal })
    await fireEvent.keyDown(input, { key: 'Escape' })
    controller.abort()
    expect(unpreventedAtWindow).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /original/i }))
  })

  it('keeps the rename input focused after the menu closes', async () => {
    vi.useFakeTimers()
    const screen = render(() => <ThreadRow row={row} model={model} onOpen={vi.fn()} onRename={vi.fn()} onArchive={vi.fn()} onDelete={vi.fn()} />)
    await fireEvent.keyDown(screen.getByRole('button', { name: 'Thread actions' }), { key: 'Enter' })
    await vi.runAllTimersAsync()
    await fireEvent.keyDown(domScreen.getByText('Rename'), { key: 'Enter' })
    await vi.runAllTimersAsync()
    const input = screen.getByDisplayValue('Original')
    expect(document.activeElement).toBe(input)
  })

  it('exposes a disabled delete action while the session is running', () => {
    const screen = render(() => <ThreadRow row={row} model={{ ...model, canDelete: false }} onOpen={vi.fn()} onRename={vi.fn()} onArchive={vi.fn()} onDelete={vi.fn()} />)
    expect(screen.getByTitle('Stop the turn first').hasAttribute('disabled')).toBe(true)
  })

  it('shows the age, or the shortcut while the modifier is held, on one line', () => {
    const [held, setHeld] = createSignal(false)
    const screen = render(() => <ThreadRow row={row} model={model} showShortcut={held()} onOpen={vi.fn()} onRename={vi.fn()} onArchive={vi.fn()} onDelete={vi.fn()} />)

    expect(screen.getByText('2h')).toBeTruthy()
    expect(screen.queryByText('⌘1')).toBeNull()
    expect(screen.getByRole('button', { name: /original/i }).getAttribute('title')).toBe('gpt · 2h')
    setHeld(true)
    expect(screen.getByText('⌘1')).toBeTruthy()
    expect(screen.queryByText('2h')).toBeNull()
  })

  it('hides the age while the row action menu is open', async () => {
    const screen = render(() => <ThreadRow row={row} model={model} onOpen={vi.fn()} onRename={vi.fn()} onArchive={vi.fn()} onDelete={vi.fn()} />)

    const trigger = screen.getByRole('button', { name: 'Thread actions' })
    expect(trigger.className).toContain('absolute')
    expect(trigger.className).toContain('right-2')
    await fireEvent.keyDown(trigger, { key: 'Enter' })
    expect(screen.getByText('Original').parentElement?.classList.contains('pr-7')).toBe(true)
    expect(screen.queryByText('2h')).toBeNull()
  })

  it('archives an active thread and unarchives an archived one from the menu', async () => {
    vi.useFakeTimers()
    const onArchive = vi.fn()
    const [archived, setArchived] = createSignal(false)
    const screen = render(() => <ThreadRow row={row} model={model} archived={archived()} onOpen={vi.fn()} onRename={vi.fn()} onArchive={onArchive} onDelete={vi.fn()} />)
    const choose = async (label: string) => {
      await fireEvent.keyDown(screen.getByRole('button', { name: 'Thread actions' }), { key: 'Enter' })
      await vi.runAllTimersAsync()
      await fireEvent.keyDown(domScreen.getByText(label), { key: 'Enter' })
      await vi.runAllTimersAsync()
    }

    await choose('Archive')
    expect(onArchive).toHaveBeenLastCalledWith(true)
    setArchived(true)
    await choose('Unarchive')
    expect(onArchive).toHaveBeenLastCalledWith(false)
  })
})

describe('deleteWithUndo', () => {
  function appForDelete(remove: (sessionId: string) => Promise<void>) {
    const sessions = {
      ofProfile: vi.fn(() => ({ active: [{ session_id: 's2' }], archive: [] })),
      row: vi.fn(() => undefined),
      liveStatus: vi.fn(() => null),
      hide: vi.fn(),
      unhide: vi.fn(),
      drop: vi.fn(),
    }
    const app = {
      sessions,
      profiles: { list: () => [{ name: 'default', title: 'Hermes' }], defaultName: () => 'default' },
      threads: { remove, status: () => null },
      ui: {
        expandedProfiles: vi.fn(() => null),
        showsAll: vi.fn(() => false),
        view: vi.fn(() => ({ kind: 'thread' as const, sessionId: 's1', profile: null })),
        openThread: vi.fn(),
        openNew: vi.fn(),
      },
    } as unknown as App
    return { app, sessions }
  }

  it('hides then restores a thread when undo is selected', () => {
    const undo = vi.spyOn(toasts, 'undo')
    const { app, sessions } = appForDelete(vi.fn())
    deleteWithUndo(app, 's1')
    const options = undo.mock.calls[0]?.[1]
    expect(sessions.hide).toHaveBeenCalledWith('s1')
    options?.onUndo()
    expect(sessions.unhide).toHaveBeenCalledWith('s1')
  })

  it('removes and drops a thread when undo expires', async () => {
    const undo = vi.spyOn(toasts, 'undo')
    const remove = vi.fn().mockResolvedValue(undefined)
    const { app, sessions } = appForDelete(remove)
    deleteWithUndo(app, 's1')
    undo.mock.calls[0]?.[1]?.onExpire()
    await Promise.resolve()
    expect(remove).toHaveBeenCalledWith('s1')
    expect(sessions.drop).toHaveBeenCalledWith('s1')
  })

  it('restores and reports a thread when removal fails', async () => {
    const undo = vi.spyOn(toasts, 'undo')
    const error = vi.spyOn(toasts, 'error')
    const { app, sessions } = appForDelete(vi.fn().mockRejectedValue(new Error('gone')))
    deleteWithUndo(app, 's1')
    undo.mock.calls[0]?.[1]?.onExpire()
    await Promise.resolve()
    expect(sessions.unhide).toHaveBeenCalledWith('s1')
    expect(error).toHaveBeenCalledWith('gone')
  })
})
