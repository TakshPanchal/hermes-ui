import { cleanup, fireEvent, render } from '@solidjs/testing-library'
import { createSignal } from 'solid-js'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AppContext, type App } from '../../../src/app-context'
import type { ThreadState } from '../../../src/state/types'
import { toasts } from '../../../src/ui/toasts'
import { ThreadView } from '../../../src/ui/thread/ThreadView'

// Composer behavior is covered in composer.test.tsx; these tests isolate transcript rendering.
vi.mock('../../../src/ui/composer/Composer', () => ({ Composer: () => null }))
// The header's agent pill and the side panel toggle read these.
const shell = { profiles: { get: () => undefined, defaultName: () => 'default', avatar: () => null }, ui: { panel: () => null, setPanel: vi.fn(), openNew: vi.fn() } }

const thread: ThreadState = {
  sessionId: 's1',
  storedId: 's1',
  subscriptionId: null,
  revision: 0,
  executionGeneration: 0,
  replayEpoch: '',
  lastSequence: 0,
  title: 'History',
  cwd: null,
  model: null,
  provider: null,
  reasoningEffort: null,
  turns: [],
  running: false,
  prompts: [],
  error: null,
  unread: true,
  outbox: [],
}

function pendingThreadApp() {
  let resolveResume!: () => void
  const open = vi.fn(() => new Promise<void>(resolve => { resolveResume = resolve }))
  const [current, setCurrent] = createSignal<ThreadState>()
  const resume = () => {
    setCurrent({ ...thread, turns: [{ kind: 'user', id: 'u1', text: 'Resumed message', images: [], submissionId: null }] })
    resolveResume()
  }
  const leave = vi.fn(async () => undefined)
  const markRead = vi.fn()
  return {
    app: {
      ...shell,
      threads: { get: (sessionId: string) => sessionId === 's1' ? current() : undefined, open, leave, markRead, profileOf: () => undefined },
      sessions: { row: () => undefined },
    } as unknown as App,
    leave,
    resume,
  }
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('ThreadView', () => {
  it('shows a conversation skeleton until the resumed history arrives', () => {
    const pending = pendingThreadApp()
    const microtasks: VoidFunction[] = []
    vi.stubGlobal('queueMicrotask', (callback: VoidFunction) => microtasks.push(callback))
    const screen = render(() => <AppContext.Provider value={pending.app}><ThreadView sessionId="s1" /></AppContext.Provider>)
    expect(screen.getByRole('status').textContent).toBe('Loading conversation…')
    expect(screen.queryByText('Resumed message')).toBeNull()

    expect(() => microtasks.splice(0).forEach(callback => callback())).not.toThrow()
    pending.resume()
    expect(screen.getByText('History')).toBeTruthy()
    expect(screen.getByText('Resumed message')).toBeTruthy()
    expect(screen.queryByRole('status')).toBeNull()
    expect(() => microtasks.splice(0).forEach(callback => callback())).not.toThrow()
  })

  it('prefers an attached thread title over a stale stored title', async () => {
    const [threadTitle, setThreadTitle] = createSignal<string | null>(null)
    const app = {
      ...shell,
      threads: { get: () => ({ ...thread, title: threadTitle() }), open: async () => undefined, leave: async () => undefined, markRead: vi.fn(), profileOf: () => undefined },
      sessions: { row: () => ({ title: 'Stored auto-title' }) },
    } as unknown as App
    const screen = render(() => <AppContext.Provider value={app}><ThreadView sessionId="s1" /></AppContext.Provider>)

    expect(screen.getByRole('heading').textContent).toBe('Stored auto-title')
    setThreadTitle('Thread title event')
    await Promise.resolve()
    expect(screen.getByRole('heading').textContent).toBe('Thread title event')
  })

  it('renames the thread from its header title; Escape and an unchanged title send nothing', async () => {
    const rename = vi.fn(async () => undefined)
    const app = {
      ...shell,
      threads: { get: () => ({ ...thread, title: '' }), open: async () => undefined, leave: async () => undefined, markRead: vi.fn(), profileOf: () => undefined, rename },
      sessions: { row: () => undefined },
    } as unknown as App
    const screen = render(() => <AppContext.Provider value={app}><ThreadView sessionId="s1" /></AppContext.Provider>)
    const edit = async (text: string, key: string) => {
      fireEvent.click(screen.getByRole('button', { name: 'Untitled thread' }))
      await Promise.resolve()
      const input = screen.getByRole('textbox', { name: 'Thread title' })
      fireEvent.input(input, { target: { value: text } })
      fireEvent.keyDown(input, { key })
    }

    await edit('Release notes', 'Escape')
    await edit('   ', 'Enter')
    expect(rename).not.toHaveBeenCalled()
    await edit('  Release notes ', 'Enter')
    expect(rename).toHaveBeenCalledWith('s1', 'Release notes')
    expect(screen.queryByRole('textbox')).toBeNull()
  })

  it('drops a half-typed title when the view switches threads without a blur', async () => {
    const rename = vi.fn(async () => undefined)
    const [sessionId, setSessionId] = createSignal('a')
    const app = {
      ...shell,
      threads: { get: (id: string) => ({ ...thread, sessionId: id, title: id === 'a' ? 'Thread A' : 'Thread B' }), open: async () => undefined, leave: async () => undefined, markRead: vi.fn(), profileOf: () => undefined, rename },
      sessions: { row: () => undefined },
    } as unknown as App
    const screen = render(() => <AppContext.Provider value={app}><ThreadView sessionId={sessionId()} /></AppContext.Provider>)

    fireEvent.click(screen.getByRole('button', { name: 'Thread A' }))
    await Promise.resolve()
    fireEvent.input(screen.getByRole('textbox', { name: 'Thread title' }), { target: { value: 'Draft for A' } })
    setSessionId('b')
    await Promise.resolve()

    expect(screen.queryByRole('textbox')).toBeNull()
    expect(screen.getByRole('heading').textContent).toBe('Thread B')
    expect(rename).not.toHaveBeenCalledWith('b', expect.anything())
  })

  it('leaves again after an in-flight resume resolves following unmount', async () => {
    const pending = pendingThreadApp()
    const screen = render(() => <AppContext.Provider value={pending.app}><ThreadView sessionId="s1" /></AppContext.Provider>)

    screen.unmount()
    expect(pending.leave).toHaveBeenCalledTimes(1)
    pending.resume()
    await Promise.resolve()
    expect(pending.leave).toHaveBeenCalledTimes(2)
  })

  it('reports a failed resume and falls back to a new thread when there is nothing to show', async () => {
    const error = vi.spyOn(toasts, 'error').mockImplementation(() => undefined)
    const openNew = vi.fn()
    const app = { ...shell, threads: { get: () => undefined, open: () => Promise.reject(new Error('resume failed')), leave: vi.fn(), markRead: vi.fn(), profileOf: () => undefined }, sessions: { row: () => undefined }, ui: { openNew } } as unknown as App
    render(() => <AppContext.Provider value={app}><ThreadView sessionId="s1" /></AppContext.Provider>)

    await Promise.resolve()
    expect(error).toHaveBeenCalledWith('resume failed')
    expect(openNew).toHaveBeenCalledWith(null)
  })

  it('logs a failed detach during cleanup without surfacing an unhandled rejection', async () => {
    const leaveError = new Error('detach failed')
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const app = { ...shell, threads: { get: () => thread, open: async () => undefined, leave: vi.fn(() => Promise.reject(leaveError)), markRead: vi.fn(), profileOf: () => undefined }, sessions: { row: () => undefined } } as unknown as App
    const screen = render(() => <AppContext.Provider value={app}><ThreadView sessionId="s1" /></AppContext.Provider>)

    screen.unmount()
    await Promise.resolve()
    await Promise.resolve()

    expect(log).toHaveBeenCalledWith(leaveError)
  })

  it('resets bottom pinning when the session id changes', async () => {
    const [sessionId, setSessionId] = createSignal('s1')
    const sessions = {
      s1: thread,
      s2: { ...thread, sessionId: 's2', storedId: 's2', title: 'Second history' },
    }
    const app = { ...shell, threads: { get: (id: string) => sessions[id as keyof typeof sessions], open: async () => undefined, leave: async () => undefined, markRead: vi.fn(), profileOf: () => undefined }, sessions: { row: () => undefined } } as unknown as App
    const screen = render(() => <AppContext.Provider value={app}><ThreadView sessionId={sessionId()} /></AppContext.Provider>)
    const scroller = screen.container.querySelector('.overflow-y-auto') as HTMLDivElement
    Object.defineProperties(scroller, {
      clientHeight: { configurable: true, value: 20 },
      scrollHeight: { configurable: true, value: 100 },
    })
    scroller.scrollTop = 0
    fireEvent.scroll(scroller)

    setSessionId('s2')
    await Promise.resolve()
    expect(scroller.scrollTop).toBe(100)
  })

  it('preserves opened reasoning and tool details through a streaming update', async () => {
    const assistant = {
      kind: 'assistant' as const,
      id: 'a1',
      turnId: null,
      parts: [{ kind: 'tool' as const, tool: { id: 't1', name: 'shell', context: null, args: { command: 'pwd' }, argsText: null, status: 'running' as const, durationS: null, summary: null, resultText: null, inlineDiff: null, progress: null } }],
      reasoning: 'First thought',
      reasoningStartedAt: Date.now(),
      reasoningEndedAt: null,
      generatingTool: null,
      status: 'streaming' as const,
      error: null,
      applied: {},
    }
    const [current, setCurrent] = createSignal<ThreadState>({ ...thread, turns: [assistant] })
    const app = { ...shell, threads: { get: () => current(), open: async () => undefined, leave: async () => undefined, markRead: vi.fn(), profileOf: () => undefined }, sessions: { row: () => undefined } } as unknown as App
    const screen = render(() => <AppContext.Provider value={app}><ThreadView sessionId="s1" /></AppContext.Provider>)
    const details = screen.container.querySelector('details') as HTMLDetailsElement
    details.open = true
    details.dispatchEvent(new Event('toggle'))
    await fireEvent.click(screen.getByRole('button', { name: /shell.*pwd/i }))
    const scroller = screen.container.querySelector('.overflow-y-auto') as HTMLDivElement
    Object.defineProperties(scroller, {
      clientHeight: { configurable: true, value: 20 },
      scrollHeight: { configurable: true, value: 100 },
    })
    scroller.scrollTop = 0

    setCurrent({ ...current(), turns: [{ ...assistant, reasoning: 'First thought, continued', parts: assistant.parts.map(part => part.kind === 'tool' ? { ...part, tool: { ...part.tool, summary: 'updated' } } : part) }] })

    expect((screen.container.querySelector('details') as HTMLDetailsElement).open).toBe(true)
    expect(screen.getByText((_content, element) => element?.textContent === '{\n  "command": "pwd"\n}')).toBeTruthy()
    expect(screen.getByText('updated')).toBeTruthy()
    await Promise.resolve()
    expect(scroller.scrollTop).toBe(100)
  })

  it('remounts an indexed turn when its kind changes', async () => {
    const user = { kind: 'user' as const, id: 'u1', text: 'Original user', images: [], submissionId: null }
    const assistant = { kind: 'assistant' as const, id: 'a1', turnId: null, parts: [{ kind: 'text' as const, text: 'Replacement assistant' }], reasoning: '', reasoningStartedAt: null, reasoningEndedAt: null, generatingTool: null, status: 'complete' as const, error: null, applied: {} }
    const [current, setCurrent] = createSignal<ThreadState>({ ...thread, turns: [user] })
    const app = { ...shell, threads: { get: () => current(), open: async () => undefined, leave: async () => undefined, markRead: vi.fn(), profileOf: () => undefined }, sessions: { row: () => undefined } } as unknown as App
    const screen = render(() => <AppContext.Provider value={app}><ThreadView sessionId="s1" /></AppContext.Provider>)
    vi.stubGlobal('matchMedia', () => ({ matches: false }))

    setCurrent({ ...current(), turns: [assistant] })
    await Promise.resolve()

    expect(screen.getByText('Replacement assistant')).toBeTruthy()
  })

  it('does not carry open reasoning to a different session turn', async () => {
    const [sessionId, setSessionId] = createSignal('s1')
    const first = { kind: 'assistant' as const, id: 'a1', turnId: null, parts: [], reasoning: 'First thought', reasoningStartedAt: null, reasoningEndedAt: null, generatingTool: null, status: 'complete' as const, error: null, applied: {} }
    const second = { kind: 'assistant' as const, id: 'a1', turnId: null, parts: [], reasoning: 'Second thought', reasoningStartedAt: null, reasoningEndedAt: null, generatingTool: null, status: 'complete' as const, error: null, applied: {} }
    const sessions = {
      s1: { ...thread, turns: [first] },
      s2: { ...thread, sessionId: 's2', storedId: 's2', turns: [second, { kind: 'user' as const, id: 'u2', text: 'Extra shape', images: [], submissionId: null }] },
    }
    const app = { ...shell, threads: { get: (id: string) => sessions[id as keyof typeof sessions], open: async () => undefined, leave: async () => undefined, markRead: vi.fn(), profileOf: () => undefined }, sessions: { row: () => undefined } } as unknown as App
    const screen = render(() => <AppContext.Provider value={app}><ThreadView sessionId={sessionId()} /></AppContext.Provider>)
    const details = screen.container.querySelector('details') as HTMLDetailsElement
    details.open = true
    details.dispatchEvent(new Event('toggle'))

    setSessionId('s2')
    await Promise.resolve()

    expect((screen.container.querySelector('details') as HTMLDetailsElement).open).toBe(false)
    expect(screen.getByText('Second thought')).toBeTruthy()
  })

  it('retries an error with the current preceding user turn', async () => {
    const firstUser = { kind: 'user' as const, id: 'u1', text: 'First user', images: [], submissionId: null }
    const secondUser = { kind: 'user' as const, id: 'u2', text: 'Second user', images: [], submissionId: null }
    const assistant = { kind: 'assistant' as const, id: 'a1', turnId: null, parts: [], reasoning: '', reasoningStartedAt: null, reasoningEndedAt: null, generatingTool: null, status: 'error' as const, error: { message: 'Retry me', recoverable: true }, applied: {} }
    const [current, setCurrent] = createSignal<ThreadState>({ ...thread, turns: [firstUser, assistant] })
    const retry = vi.fn(async () => undefined)
    const app = { ...shell, threads: { get: () => current(), open: async () => undefined, leave: async () => undefined, markRead: vi.fn(), profileOf: () => undefined, retry }, sessions: { row: () => undefined } } as unknown as App
    const screen = render(() => <AppContext.Provider value={app}><ThreadView sessionId="s1" /></AppContext.Provider>)

    setCurrent({ ...current(), turns: [secondUser, assistant] })
    await fireEvent.click(screen.getByRole('button', { name: 'Retry' }))

    expect(retry).toHaveBeenCalledWith('s1', 'u2')
  })

  it('does not reopen or leave when open reads a changing store signal', async () => {
    const [storeVersion, setStoreVersion] = createSignal(0)
    const open = vi.fn(async () => { storeVersion() })
    const leave = vi.fn(async () => undefined)
    const app = { ...shell, threads: { get: () => thread, open, leave, markRead: vi.fn(), profileOf: () => undefined }, sessions: { row: () => undefined } } as unknown as App
    render(() => <AppContext.Provider value={app}><ThreadView sessionId="s1" /></AppContext.Provider>)

    setStoreVersion(1)
    await Promise.resolve()

    expect(open).toHaveBeenCalledTimes(1)
    expect(leave).not.toHaveBeenCalled()
  })

  it('closes for a new thread on the same agent when the open thread is deleted elsewhere, not while it first loads', async () => {
    const openNew = vi.fn()
    const pending = pendingThreadApp()
    const [gone, setGone] = createSignal(false)
    const get = pending.app.threads.get
    const app = { ...pending.app, threads: { ...pending.app.threads, get: (id: string) => gone() ? undefined : get(id), profileOf: () => 'eng' }, ui: { ...shell.ui, openNew } } as unknown as App
    const screen = render(() => <AppContext.Provider value={app}><ThreadView sessionId="s1" /></AppContext.Provider>)

    await Promise.resolve()
    expect(openNew).not.toHaveBeenCalled()
    pending.resume()
    await Promise.resolve()
    expect(screen.getByText('History')).toBeTruthy()
    expect(openNew).not.toHaveBeenCalled()

    setGone(true)
    expect(openNew).toHaveBeenCalledExactlyOnceWith(null, 'eng')
  })

  it('does not close when the view switches from a loaded thread to one still loading', async () => {
    const openNew = vi.fn()
    const [sessionId, setSessionId] = createSignal('s1')
    const app = { ...shell, threads: { get: (id: string) => id === 's1' ? thread : undefined, open: () => new Promise<void>(() => undefined), leave: async () => undefined, markRead: vi.fn(), profileOf: () => undefined }, sessions: { row: () => undefined }, ui: { ...shell.ui, openNew } } as unknown as App
    render(() => <AppContext.Provider value={app}><ThreadView sessionId={sessionId()} /></AppContext.Provider>)

    setSessionId('s2')
    await Promise.resolve()
    expect(openNew).not.toHaveBeenCalled()
  })
})
