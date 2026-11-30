import { fireEvent, render, waitFor } from '@solidjs/testing-library'
import { Show, createSignal } from 'solid-js'
import { describe, expect, it, vi, type Mock } from 'vitest'
import { AppContext, type App } from '../../../src/app-context'
import type { ModelChoice } from '../../../src/state/models'
import type { ModelOptionsResult } from '../../../src/gateway/contract'
import type { ThreadState } from '../../../src/state/types'
import { toasts } from '../../../src/ui/toasts'
import { Composer } from '../../../src/ui/composer/Composer'
import { NewThread } from '../../../src/ui/NewThread'
import { ThreadView } from '../../../src/ui/thread/ThreadView'

const choiceTwo: ModelChoice = { model: 'model-two', provider: 'provider-one', providerName: 'Provider one' }
const choice: ModelChoice = { model: 'model-one', provider: 'provider-one', providerName: 'Provider one' }

function thread(overrides: Partial<ThreadState> = {}): ThreadState {
  return {
    sessionId: 's1', storedId: 's1', subscriptionId: null, revision: 0, executionGeneration: 0, replayEpoch: '', lastSequence: 0,
    title: 'Thread', cwd: null, model: null, provider: null, reasoningEffort: null, turns: [], running: false, prompts: [], error: null, unread: false, outbox: [],
    ...overrides,
  }
}

type Options = {
  current?: ThreadState
  request?: Mock
  send?: Mock
  create?: Mock
  interrupt?: Mock
  setModel?: Mock
  setReasoning?: Mock
  choices?: ModelChoice[]
  defaultSelection?: () => { model: string; provider: string } | null
  result?: () => ModelOptionsResult | undefined
  recentCwds?: string[]
  draft?: string
  profileOf?: (sessionId: string) => string | undefined
}

function makeApp(opts: Options = {}) {
  const send = opts.send ?? vi.fn().mockResolvedValue(undefined)
  const create = opts.create ?? vi.fn().mockResolvedValue('new-session')
  const interrupt = opts.interrupt ?? vi.fn().mockResolvedValue(undefined)
  const setModel = opts.setModel ?? vi.fn().mockResolvedValue({ status: 'applied' })
  const setReasoning = opts.setReasoning ?? vi.fn().mockResolvedValue(undefined)
  const insert = vi.fn()
  const openThread = vi.fn()
  const openPalette = vi.fn()
  const branch = vi.fn().mockResolvedValue({ sessionId: 'child', text: null })
  const refresh = vi.fn().mockResolvedValue(undefined)
  const drafts = new Map<string, string>(opts.draft ? [['s1', opts.draft]] : [])
  const value: App = {
    client: { request: opts.request ?? vi.fn() } as unknown as App['client'],
    threads: {
      get: () => opts.current ?? thread(), send, create, interrupt, setModel, setReasoning, branch, profileOf: opts.profileOf ?? (() => undefined),
      open: vi.fn().mockResolvedValue(undefined), leave: vi.fn().mockResolvedValue(undefined), markRead: vi.fn(),
    } as unknown as App['threads'],
    sessions: { insert, refresh, row: () => undefined, recentCwds: () => opts.recentCwds ?? [] } as unknown as App['sessions'],
    profiles: { list: () => [], get: () => undefined, defaultName: () => 'default', avatar: () => null } as unknown as App['profiles'],
    models: { choices: () => opts.choices ?? [], defaultSelection: opts.defaultSelection ?? (() => null), result: opts.result ?? (() => undefined) } as App['models'],
    connection: {} as App['connection'], ui: { openThread, openPalette, draftFor: (id: string) => drafts.get(id), clearDraft: (id: string) => void drafts.delete(id), setDraft: vi.fn(), panel: () => null, setPanel: vi.fn() } as unknown as App['ui'], attention: {} as App['attention'],
  }
  return { value, send, create, interrupt, setModel, setReasoning, insert, openThread, openPalette, branch }
}

function imageInput(container: HTMLElement): HTMLInputElement {
  const input = container.querySelector('input[type="file"]') as HTMLInputElement | null
  if (!input) throw new Error('Missing image file input')
  return input
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: Error) => void
  const promise = new Promise<T>((resolvePromise, rejectPromise) => { resolve = resolvePromise; reject = rejectPromise })
  return { promise, resolve, reject }
}

async function chooseModel(result: ReturnType<typeof render>, index = 0) {
  const trigger = result.getByRole('button', { name: /model/i })
  await fireEvent.pointerDown(trigger)
  await fireEvent.click(trigger)
  const option = await waitFor(() => {
    const nodes = document.querySelectorAll('[role="option"]')
    expect(nodes[index]).toBeTruthy()
    return nodes[index] as HTMLElement
  })
  await fireEvent.click(option)
}

describe('Composer', () => {
  it('displays the selected model name in the model picker input', () => {
    const setup = makeApp({
      choices: [choice],
      current: thread({ model: choice.model, provider: choice.provider }),
    })
    const result = render(() => <AppContext.Provider value={setup.value}><Composer mode="existing" sessionId="s1" /></AppContext.Provider>)

    expect((result.getByRole('combobox', { name: 'Model' }) as HTMLInputElement).value).toBe('model-one')
  })
  it('sends Enter text, preserves Shift+Enter, and identifies its textarea for prompt focus', async () => {
    const setup = makeApp()
    const result = render(() => <AppContext.Provider value={setup.value}><Composer mode="existing" sessionId="s1" /></AppContext.Provider>)
    const input = result.getByTestId('composer-input') as HTMLTextAreaElement

    expect(input.dataset.composerInput).toBe('')
    await fireEvent.input(input, { target: { value: 'hello' } })
    await fireEvent.keyDown(input, { key: 'Enter' })
    expect(setup.send).toHaveBeenCalledWith('s1', { text: 'hello', images: [] })
    await fireEvent.input(input, { target: { value: 'line one' } })
    await fireEvent.keyDown(input, { key: 'Enter', shiftKey: true })
    expect(setup.send).toHaveBeenCalledTimes(1)
  })

  it('runs the session commands itself instead of sending them to Hermes', async () => {
    const setup = makeApp()
    const rewindRequests: unknown[] = []
    const onRewind = (event: Event) => rewindRequests.push((event as CustomEvent).detail)
    window.addEventListener('hermes-ui:rewind', onRewind)
    const result = render(() => <AppContext.Provider value={setup.value}><Composer mode="existing" sessionId="s1" /></AppContext.Provider>)
    const input = result.getByTestId('composer-input') as HTMLTextAreaElement
    const type = async (value: string) => {
      await fireEvent.input(input, { target: { value } })
      await fireEvent.keyDown(input, { key: 'Enter' })
    }

    await type('/sessions')
    await type('/resume nfc review')
    await type('/fork Other approach')
    await type('/rewind')
    await waitFor(() => expect(setup.openThread).toHaveBeenCalledWith('child', null))
    window.removeEventListener('hermes-ui:rewind', onRewind)

    expect(setup.openPalette.mock.calls).toEqual([[], ['nfc review']])
    expect(setup.branch).toHaveBeenCalledWith('s1', { title: 'Other approach' })
    expect(rewindRequests).toEqual([{ sessionId: 's1' }])
    expect(setup.send).not.toHaveBeenCalled()
    expect(input.value).toBe('')

    await type('/model fast')
    await waitFor(() => expect(setup.send).toHaveBeenCalledWith('s1', { text: '/model fast', images: [] }))
  })

  it('places a waiting draft in the message box', async () => {
    const setup = makeApp({ draft: 'ask this again' })
    const result = render(() => <AppContext.Provider value={setup.value}><Composer mode="existing" sessionId="s1" /></AppContext.Provider>)
    await waitFor(() => expect((result.getByTestId('composer-input') as HTMLTextAreaElement).value).toBe('ask this again'))
    expect(setup.value.ui.draftFor('s1')).toBeUndefined()
  })

  it('does not submit Enter text while the current thread is running', async () => {
    const setup = makeApp({ current: thread({ running: true }) })
    const result = render(() => <AppContext.Provider value={setup.value}><Composer mode="existing" sessionId="s1" /></AppContext.Provider>)
    const input = result.getByTestId('composer-input') as HTMLTextAreaElement

    await fireEvent.input(input, { target: { value: 'wait for this turn' } })
    await fireEvent.keyDown(input, { key: 'Enter' })

    expect(setup.send).not.toHaveBeenCalled()
    result.unmount()
  })

  it('handles pasted and dropped images anywhere in the composer', async () => {
    const request = vi.fn().mockResolvedValue({ attached: true, path: '/tmp/image.png', mime: 'image/png', name: 'image.png' })
    const setup = makeApp({ request })
    const result = render(() => <AppContext.Provider value={setup.value}><Composer mode="existing" sessionId="s1" /></AppContext.Provider>)
    const file = new File(['image'], 'image.png', { type: 'image/png' })

    await fireEvent.paste(result.getByTestId('composer-input'), { clipboardData: { files: [file] } })
    await waitFor(() => expect(request).toHaveBeenCalledTimes(1))
    await fireEvent.drop(result.container.firstElementChild!, { dataTransfer: { files: [file] } })
    await waitFor(() => expect(request).toHaveBeenCalledTimes(2))
  })

  it('uploads an image in the thread\'s profile', async () => {
    const request = vi.fn().mockResolvedValue({ attached: true, path: '/tmp/image.png', mime: 'image/png', name: 'image.png' })
    const setup = makeApp({ request, profileOf: sessionId => sessionId === 's1' ? 'eng' : undefined })
    const result = render(() => <AppContext.Provider value={setup.value}><Composer mode="existing" sessionId="s1" /></AppContext.Provider>)

    await fireEvent.paste(result.getByTestId('composer-input'), { clipboardData: { files: [new File(['image'], 'image.png', { type: 'image/png' })] } })

    await waitFor(() => expect(request).toHaveBeenCalledWith('image.attach_bytes', expect.objectContaining({ session_id: 's1', profile: 'eng' })))
  })

  it('prevents rapid existing-session sends', async () => {
    const pending = deferred<void>()
    const setup = makeApp({ send: vi.fn(() => pending.promise) })
    const result = render(() => <AppContext.Provider value={setup.value}><Composer mode="existing" sessionId="s1" /></AppContext.Provider>)
    const input = result.getByTestId('composer-input') as HTMLTextAreaElement

    await fireEvent.input(input, { target: { value: 'hello' } })
    await fireEvent.keyDown(input, { key: 'Enter' })
    await fireEvent.keyDown(input, { key: 'Enter' })
    expect(setup.send).toHaveBeenCalledOnce()
    pending.resolve()
  })

  it('creates, inserts, uploads, sends, and opens a new thread once', async () => {
    const request = vi.fn().mockResolvedValue({ attached: true, path: '/tmp/image.png', mime: 'image/png', name: 'image.png' })
    const setup = makeApp({ request, defaultSelection: () => ({ model: choice.model, provider: choice.provider }) })
    const result = render(() => <AppContext.Provider value={setup.value}><Composer mode="new" cwd="/repo" profile="default" /></AppContext.Provider>)
    const input = result.getByTestId('composer-input') as HTMLTextAreaElement

    await fireEvent.input(input, { target: { value: 'new message' } })
    await fireEvent.change(imageInput(result.container), { target: { files: [new File(['image'], 'image.png', { type: 'image/png' })] } })
    await fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => expect(setup.openThread).toHaveBeenCalledWith('new-session', 'default'))
    expect(setup.create).toHaveBeenCalledWith({ cwd: '/repo', model: { model: choice.model, provider: choice.provider }, reasoning: null, profile: 'default' })
    expect(setup.insert).toHaveBeenCalledOnce()
    expect(setup.send).toHaveBeenCalledWith('new-session', expect.objectContaining({ text: 'new message' }))
  })

  it('leaves another agent on its own configured model unless the user picks one', async () => {
    const setup = makeApp({ defaultSelection: () => ({ model: choice.model, provider: choice.provider }) })
    const result = render(() => <AppContext.Provider value={setup.value}><Composer mode="new" cwd={null} profile="eng" /></AppContext.Provider>)
    const input = result.getByTestId('composer-input') as HTMLTextAreaElement

    await fireEvent.input(input, { target: { value: 'hello' } })
    await fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => expect(setup.openThread).toHaveBeenCalledWith('new-session', 'eng'))
    expect(setup.create).toHaveBeenCalledWith({ cwd: null, model: null, reasoning: null, profile: 'eng' })
  })

  it('prevents rapid new-thread creates and retains text typed during send', async () => {
    const created = deferred<string>()
    const setup = makeApp({ create: vi.fn(() => created.promise) })
    const result = render(() => <AppContext.Provider value={setup.value}><Composer mode="new" cwd={null} profile="default" /></AppContext.Provider>)
    const input = result.getByTestId('composer-input') as HTMLTextAreaElement

    await fireEvent.input(input, { target: { value: 'first' } })
    await fireEvent.keyDown(input, { key: 'Enter' })
    await fireEvent.keyDown(input, { key: 'Enter' })
    expect(setup.create).toHaveBeenCalledOnce()
    await fireEvent.input(input, { target: { value: 'second' } })
    created.resolve('new-session')
    await waitFor(() => expect(setup.send).toHaveBeenCalledOnce())
    expect(input.value).toBe('second')
  })

  it('restores a failed send above text typed while it was pending', async () => {
    const sent = deferred<void>()
    const setup = makeApp({ send: vi.fn(() => sent.promise) })
    const result = render(() => <AppContext.Provider value={setup.value}><Composer mode="existing" sessionId="s1" /></AppContext.Provider>)
    const input = result.getByTestId('composer-input') as HTMLTextAreaElement

    await fireEvent.input(input, { target: { value: 'first' } })
    await fireEvent.keyDown(input, { key: 'Enter' })
    expect(input.value).toBe('')
    await fireEvent.input(input, { target: { value: 'second' } })
    sent.reject(new Error('send failed'))
    await waitFor(() => expect(input.value).toBe('first\nsecond'))
  })

  it('stops the new-mode upload loop at the first failure and reuses its session after retry', async () => {
    const request = vi.fn().mockRejectedValueOnce(new Error('refused')).mockResolvedValue({ attached: true, path: '/tmp/image.png', mime: 'image/png', name: 'image.png' })
    const setup = makeApp({ request })
    const result = render(() => <AppContext.Provider value={setup.value}><Composer mode="new" cwd={null} profile="default" /></AppContext.Provider>)
    const input = result.getByTestId('composer-input') as HTMLTextAreaElement

    await fireEvent.change(imageInput(result.container), { target: { files: [new File(['one'], 'one.png', { type: 'image/png' }), new File(['two'], 'two.png', { type: 'image/png' })] } })
    await fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => expect(result.getByText('Retry')).toBeTruthy())
    expect(request).toHaveBeenCalledOnce()
    expect(setup.create).toHaveBeenCalledOnce()
    await fireEvent.click(result.getByText('Retry'))
    await waitFor(() => expect(result.queryByText('Retry')).toBeNull())
    await Promise.resolve()
    await new Promise(resolve => setTimeout(resolve))
    await fireEvent.click(result.getByRole('button', { name: 'Remove two.png' }))
    await fireEvent.input(input, { target: { value: 'retry' } })
    await fireEvent.click(result.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(setup.send).toHaveBeenCalledOnce())
    expect(setup.create).toHaveBeenCalledOnce()
  })

  it('retries and removes failed existing-session chips', async () => {
    const request = vi.fn().mockRejectedValueOnce(new Error('refused')).mockResolvedValue({ attached: true, path: '/tmp/image.png', mime: 'image/png', name: 'image.png' })
    const setup = makeApp({ request })
    const result = render(() => <AppContext.Provider value={setup.value}><Composer mode="existing" sessionId="s1" /></AppContext.Provider>)

    await fireEvent.change(imageInput(result.container), { target: { files: [new File(['image'], 'image.png', { type: 'image/png' })] } })
    await waitFor(() => expect(result.getByText('Retry')).toBeTruthy())
    await fireEvent.click(result.getByText('Retry'))
    await waitFor(() => expect(result.getByText(/ready/)).toBeTruthy())
    await fireEvent.click(result.getByRole('button', { name: 'Remove image.png' }))
    expect(result.queryByText('image.png')).toBeNull()
  })

  it('uses a default model that becomes available after mount', async () => {
    const [defaultSelection, setDefaultSelection] = createSignal<{ model: string; provider: string } | null>(null)
    const setup = makeApp({ choices: [choice], defaultSelection })
    const result = render(() => <AppContext.Provider value={setup.value}><Composer mode="new" cwd={null} profile="default" /></AppContext.Provider>)

    setDefaultSelection({ model: choice.model, provider: choice.provider })
    await waitFor(() => expect(result.getByRole('button', { name: /model.*model-one/i })).toBeTruthy())
    await fireEvent.input(result.getByTestId('composer-input'), { target: { value: 'message' } })
    await fireEvent.keyDown(result.getByTestId('composer-input'), { key: 'Enter' })
    await waitFor(() => expect(setup.create).toHaveBeenCalledWith(expect.objectContaining({ model: { model: choice.model, provider: choice.provider } })))
  })

  it('shows outbox state and hides unsupported reasoning', () => {
    const setup = makeApp({ current: thread({ outbox: [{ submissionId: 'q1', text: 'queued', images: [] }], model: choice.model, provider: choice.provider }), result: () => ({ providers: [{ slug: choice.provider, name: choice.providerName, models: [choice.model], capabilities: { [choice.model]: { fast: false, reasoning: false } } }] }) })
    const result = render(() => <AppContext.Provider value={setup.value}><Composer mode="existing" sessionId="s1" /></AppContext.Provider>)

    expect(result.getByText('will send when reconnected')).toBeTruthy()
    expect(result.queryByRole('button', { name: 'Reasoning' })).toBeNull()
  })

  it('names the reasoning picker with its selected level', () => {
    const setup = makeApp({ current: thread({ reasoningEffort: 'medium' }) })
    const result = render(() => <AppContext.Provider value={setup.value}><Composer mode="existing" sessionId="s1" /></AppContext.Provider>)

    expect(result.getByRole('button', { name: 'Reasoning: medium' })).toBeTruthy()
    result.unmount()
  })

  it('shows the default label when no reasoning level is selected', () => {
    const setup = makeApp({ current: thread({ reasoningEffort: null }) })
    const result = render(() => <AppContext.Provider value={setup.value}><Composer mode="existing" sessionId="s1" /></AppContext.Provider>)

    expect(result.getByRole('button', { name: 'Reasoning: Default' }).textContent).toContain('Default')
    result.unmount()
  })

  it('handles model confirmation choices and focus requests', async () => {
    const setup = makeApp({ choices: [choice, choiceTwo], setModel: vi.fn().mockResolvedValue({ status: 'confirmation_required', confirm: 'token', message: 'Confirm switch' }) })
    const result = render(() => <AppContext.Provider value={setup.value}><Composer mode="existing" sessionId="s1" /></AppContext.Provider>)

    window.dispatchEvent(new CustomEvent('hermes-ui:focus-model'))
    expect(document.activeElement).toBe(result.getByRole('combobox', { name: 'Model' }))
    await chooseModel(result)
    await waitFor(() => expect(result.getByText('Confirm switch')).toBeTruthy())
    await fireEvent.click(result.getByText('Keep current'))
    expect(result.queryByText('Confirm switch')).toBeNull()
    await chooseModel(result, 1)
    await waitFor(() => expect(result.getByText('Confirm switch')).toBeTruthy())
    await fireEvent.click(result.getByText('Switch anyway'))
    await waitFor(() => expect(setup.setModel).toHaveBeenLastCalledWith('s1', { model: choiceTwo.model, provider: choiceTwo.provider }, 'token'))
  })

  it('reports model, reasoning, and stop failures while preserving IME Escape', async () => {
    const error = vi.spyOn(toasts, 'error').mockImplementation(() => undefined)
    const setup = makeApp({ current: thread({ running: true }), choices: [choice], setModel: vi.fn().mockRejectedValue(new Error('model failed')), setReasoning: vi.fn().mockRejectedValue(new Error('reasoning failed')), interrupt: vi.fn().mockRejectedValue(new Error('stop failed')) })
    const result = render(() => <AppContext.Provider value={setup.value}><Composer mode="existing" sessionId="s1" /></AppContext.Provider>)
    const input = result.getByTestId('composer-input') as HTMLTextAreaElement

    await chooseModel(result)
    await waitFor(() => expect(error).toHaveBeenCalledWith('model failed'))
    const reasoning = result.getByRole('button', { name: /Reasoning/ })
    await fireEvent.pointerDown(reasoning)
    await fireEvent.click(reasoning)
    const effort = await waitFor(() => {
      const node = document.querySelector('[role="option"]')
      expect(node).toBeTruthy()
      return node as HTMLElement
    })
    await fireEvent.click(effort)
    await waitFor(() => expect(error).toHaveBeenCalledWith('reasoning failed'))
    await fireEvent.keyDown(input, { key: 'Escape', isComposing: true })
    expect(setup.interrupt).not.toHaveBeenCalled()
    await fireEvent.keyDown(input, { key: 'Escape' })
    await waitFor(() => expect(error).toHaveBeenCalledWith('stop failed'))
  })

  it('preserves the created session but skips later effects after disposal', async () => {
    const created = deferred<string>()
    const error = vi.spyOn(toasts, 'error').mockImplementation(() => undefined)
    const setup = makeApp({ create: vi.fn(() => created.promise) })
    const result = render(() => <AppContext.Provider value={setup.value}><Composer mode="new" cwd="/repo" profile="default" /></AppContext.Provider>)

    await fireEvent.input(result.getByTestId('composer-input'), { target: { value: 'message' } })
    await fireEvent.keyDown(result.getByTestId('composer-input'), { key: 'Enter' })
    result.unmount()
    created.resolve('new-session')
    await Promise.resolve()
    await Promise.resolve()
    expect(setup.insert).toHaveBeenCalledOnce()
    expect(setup.openThread).not.toHaveBeenCalled()
    expect(error).not.toHaveBeenCalled()
  })

  it('lists recent cwds and sends the typed new-thread path', async () => {
    const setup = makeApp({ recentCwds: ['/work/recent'] })
    const result = render(() => <AppContext.Provider value={setup.value}><NewThread cwd={null} profile="default" /></AppContext.Provider>)

    await fireEvent.click(result.getByRole('button', { name: 'recent' }))
    const path = result.getByLabelText('Project path') as HTMLInputElement
    expect(path.value).toBe('/work/recent')
    await fireEvent.input(path, { target: { value: '/typed' } })
    await fireEvent.input(result.getByTestId('composer-input'), { target: { value: 'message' } })
    await fireEvent.keyDown(result.getByTestId('composer-input'), { key: 'Enter' })
    await waitFor(() => expect(setup.create).toHaveBeenCalledWith(expect.objectContaining({ cwd: '/typed' })))
  })

  it('does not send or toast when a keyed composer upload settles after disposal', async () => {
    const upload = deferred<{ attached: boolean; path: string; mime: string; name: string }>()
    const error = vi.spyOn(toasts, 'error').mockImplementation(() => undefined)
    const setup = makeApp({ request: vi.fn(() => upload.promise) })
    const [key, setKey] = createSignal('a')
    const result = render(() => <AppContext.Provider value={setup.value}><Show when={key() === 'a'} fallback={<Composer mode="new" cwd="/repo/b" profile="default" />}><Composer mode="new" cwd="/repo/a" profile="default" /></Show></AppContext.Provider>)

    await fireEvent.input(result.getByTestId('composer-input'), { target: { value: 'from A' } })
    await fireEvent.change(imageInput(result.container), { target: { files: [new File(['image'], 'image.png', { type: 'image/png' })] } })
    await fireEvent.keyDown(result.getByTestId('composer-input'), { key: 'Enter' })
    await waitFor(() => expect(setup.value.client.request).toHaveBeenCalledOnce())
    setKey('b')
    upload.resolve({ attached: true, path: '/tmp/image.png', mime: 'image/png', name: 'image.png' })
    await Promise.resolve()
    await Promise.resolve()
    await new Promise(resolve => setTimeout(resolve))
    expect(error).not.toHaveBeenCalled()
    expect(setup.send).not.toHaveBeenCalled()
    expect(setup.openThread).not.toHaveBeenCalled()
    expect(setup.setModel).not.toHaveBeenCalled()
  })

  it('does not send again, open, or toast when an old send rejects after switching threads', async () => {
    const sent = deferred<void>()
    const error = vi.spyOn(toasts, 'error').mockImplementation(() => undefined)
    const setup = makeApp({ send: vi.fn(() => sent.promise) })
    const [sessionId, setSessionId] = createSignal('s1')
    ;(setup.value.threads.get as unknown as (id: string) => ThreadState | undefined) = id => thread({ sessionId: id, storedId: id })
    const result = render(() => <AppContext.Provider value={setup.value}><ThreadView sessionId={sessionId()} /></AppContext.Provider>)

    await fireEvent.input(result.getByTestId('composer-input'), { target: { value: 'from A' } })
    await fireEvent.keyDown(result.getByTestId('composer-input'), { key: 'Enter' })
    await waitFor(() => expect(setup.send).toHaveBeenCalledOnce())
    setSessionId('s2')
    sent.reject(new Error('send failed'))
    await Promise.resolve()
    await Promise.resolve()
    expect(error).not.toHaveBeenCalled()
    expect(setup.send).toHaveBeenCalledOnce()
    expect(setup.openThread).not.toHaveBeenCalled()
    expect(setup.setModel).not.toHaveBeenCalled()
  })

  it('does not toast or issue more requests when a pending confirmation rejects after switching threads', async () => {
    const confirmation = deferred<{ status: 'applied' }>()
    const error = vi.spyOn(toasts, 'error').mockImplementation(() => undefined)
    const setModel = vi.fn().mockResolvedValueOnce({ status: 'confirmation_required', confirm: 'token', message: 'Confirm switch' }).mockImplementationOnce(() => confirmation.promise)
    const setup = makeApp({ choices: [choice], setModel })
    const [sessionId, setSessionId] = createSignal('s1')
    ;(setup.value.threads.get as unknown as (id: string) => ThreadState | undefined) = id => thread({ sessionId: id, storedId: id })
    const result = render(() => <AppContext.Provider value={setup.value}><ThreadView sessionId={sessionId()} /></AppContext.Provider>)

    await chooseModel(result)
    await waitFor(() => expect(result.getByText('Confirm switch')).toBeTruthy())
    await fireEvent.click(result.getByText('Switch anyway'))
    await waitFor(() => expect(setup.setModel).toHaveBeenCalledTimes(2))
    setSessionId('s2')
    confirmation.reject(new Error('model failed'))
    await Promise.resolve()
    await Promise.resolve()
    expect(error).not.toHaveBeenCalled()
    expect(setup.setModel).toHaveBeenCalledTimes(2)
    expect(setup.openThread).not.toHaveBeenCalled()
    expect(setup.send).not.toHaveBeenCalled()
  })

  it('suppresses model, reasoning, and stop rejection toasts after disposal', async () => {
    const model = deferred<{ status: 'applied' }>()
    const reasoning = deferred<void>()
    const interrupt = deferred<void>()
    const error = vi.spyOn(toasts, 'error').mockImplementation(() => undefined)
    const setup = makeApp({ current: thread({ running: true }), choices: [choice], setModel: vi.fn(() => model.promise), setReasoning: vi.fn(() => reasoning.promise), interrupt: vi.fn(() => interrupt.promise) })
    const result = render(() => <AppContext.Provider value={setup.value}><Composer mode="existing" sessionId="s1" /></AppContext.Provider>)

    await chooseModel(result)
    const reasoningButton = result.getByRole('button', { name: /Reasoning/ })
    await fireEvent.pointerDown(reasoningButton)
    await fireEvent.click(reasoningButton)
    const effort = await waitFor(() => {
      const node = document.querySelector('[role="option"]')
      expect(node).toBeTruthy()
      return node as HTMLElement
    })
    await fireEvent.click(effort)
    await fireEvent.keyDown(result.getByTestId('composer-input'), { key: 'Escape' })
    await waitFor(() => expect(setup.interrupt).toHaveBeenCalledOnce())
    result.unmount()
    model.reject(new Error('model failed'))
    reasoning.reject(new Error('reasoning failed'))
    interrupt.reject(new Error('stop failed'))
    await Promise.resolve()
    await Promise.resolve()
    expect(error).not.toHaveBeenCalled()
    expect(setup.setModel).toHaveBeenCalledOnce()
    expect(setup.setReasoning).toHaveBeenCalledOnce()
    expect(setup.interrupt).toHaveBeenCalledOnce()
  })
  it('keys composer drafts and uploaded chips by thread in ThreadView', async () => {
    const setup = makeApp({ request: vi.fn().mockResolvedValue({ attached: true, path: '/tmp/image.png', mime: 'image/png', name: 'image.png' }) })
    const [sessionId, setSessionId] = createSignal('s1')
    ;(setup.value.threads.get as unknown as (id: string) => ThreadState | undefined) = id => thread({ sessionId: id, storedId: id })
    const result = render(() => <AppContext.Provider value={setup.value}><ThreadView sessionId={sessionId()} /></AppContext.Provider>)

    await fireEvent.input(result.getByTestId('composer-input'), { target: { value: 'draft from A' } })
    await fireEvent.change(imageInput(result.container), { target: { files: [new File(['image'], 'a.png', { type: 'image/png' })] } })
    await waitFor(() => expect(result.getByText(/ready/)).toBeTruthy())
    setSessionId('s2')

    await waitFor(() => expect((result.getByTestId('composer-input') as HTMLTextAreaElement).value).toBe(''))
    expect(result.queryByRole('button', { name: 'Remove a.png' })).toBeNull()
  })

  it('restores sent text above later typing when a new-thread upload fails', async () => {
    const upload = deferred<{ attached: boolean; path: string; mime: string; name: string }>()
    const setup = makeApp({ request: vi.fn(() => upload.promise) })
    const result = render(() => <AppContext.Provider value={setup.value}><Composer mode="new" cwd={null} profile="default" /></AppContext.Provider>)
    const input = result.getByTestId('composer-input') as HTMLTextAreaElement

    await fireEvent.input(input, { target: { value: 'first' } })
    await fireEvent.change(imageInput(result.container), { target: { files: [new File(['image'], 'image.png', { type: 'image/png' })] } })
    await fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => expect(setup.value.client.request).toHaveBeenCalledOnce())
    await fireEvent.input(input, { target: { value: 'second' } })
    upload.reject(new Error('refused'))

    await waitFor(() => expect(input.value).toBe('first\nsecond'))
  })

})