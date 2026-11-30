import { For, Show, createEffect, createMemo, createSignal, onCleanup, type JSX } from 'solid-js'
import { attachImage, type AttachedImage } from '../../gateway/images'
import { reasoningLevels } from '../../state/models'
import type { ModelSelection, SessionRow } from '../../state/types'
import { useApp } from '../../app-context'
import { Icon } from '../Icon'
import { parseSlash, type SlashCommand } from '../../lib/slash'
import { toasts } from '../toasts'
import { branchThread } from '../thread-actions'
import { ChipView } from './Chip'
import { addFiles, canSend, readyImages, withPreview, type Chip } from './chips'
import { ModelPicker } from './ModelPicker'
import { ReasoningPicker } from './ReasoningPicker'

function provisionalRow(sessionId: string, cwd: string | null, selection: ModelSelection | null, profile: string): SessionRow {
  return { session_id: sessionId, id: sessionId, title: 'New thread', source: 'gui', started_at: Math.floor(Date.now() / 1000), message_count: 0, running: false, cwd, model: selection?.model ?? null, profile }
}

export function Composer(props: { mode: 'existing'; sessionId: string } | { mode: 'new'; cwd: string | null; profile: string }): JSX.Element {
  const app = useApp()
  const [text, setText] = createSignal('')
  const [chips, setChips] = createSignal<Chip[]>([])
  const [pendingSessionId, setPendingSessionId] = createSignal<string | null>(null)
  const [selection, setSelection] = createSignal<ModelSelection | null>(null)
  const [reasoning, setReasoning] = createSignal<string | null>(null)
  const [pendingSwitch, setPendingSwitch] = createSignal<{ selection: ModelSelection; confirm: string; message: string } | null>(null)
  const [sending, setSending] = createSignal(false)
  let textarea: HTMLTextAreaElement | undefined
  let input: HTMLInputElement | undefined
  let disposed = false
  /** The model a new thread is created with: the user's pick, else the launch profile's default; other profiles use their own configured model. */
  const createSelection = () => selection() ?? (props.mode === 'new' && props.profile !== app.profiles.defaultName() ? null : app.models.defaultSelection())
  const profileSelection = () => {
    const profile = props.mode === 'new' ? app.profiles.get(props.profile) : undefined
    return profile?.model && profile.provider ? { model: profile.model, provider: profile.provider } : null
  }
  const effectiveSelection = () => createSelection() ?? profileSelection()
  const currentThread = () => props.mode === 'existing' ? app.threads.get(props.sessionId) : pendingSessionId() ? app.threads.get(pendingSessionId()!) : undefined
  const currentSelection = () => currentThread()?.model && currentThread()?.provider ? { model: currentThread()!.model!, provider: currentThread()!.provider! } : effectiveSelection()
  const levels = createMemo(() => reasoningLevels(app.models.result(), currentSelection()))
  const sessionId = () => props.mode === 'existing' ? props.sessionId : pendingSessionId()
  const resize = () => {
    if (!textarea) return
    textarea.style.height = 'auto'
    textarea.style.height = `${Math.min(textarea.scrollHeight, window.innerHeight * 0.4)}px`
  }
  const remove = (id: string) => setChips(current => current.filter(chip => {
    if (chip.id === id) URL.revokeObjectURL(chip.previewUrl)
    return chip.id !== id
  }))
  const upload = async (id: string, idForSession: string) => {
    const chip = chips().find(candidate => candidate.id === id)
    if (!chip) return
    setChips(current => current.map(candidate => candidate.id === id ? { ...candidate, status: 'uploading', error: null } : candidate))
    try {
      const attached = await withPreview(await attachImage(app.client, idForSession, chip.file, app.threads.profileOf(idForSession)), chip.file)
      if (disposed) return
      setChips(current => current.map(candidate => candidate.id === id ? { ...candidate, status: 'ready', attached, error: null } : candidate))
    } catch (error) {
      if (disposed) return
      const message = error instanceof Error ? error.message : 'Hermes refused this image'
      setChips(current => current.map(candidate => candidate.id === id ? { ...candidate, status: 'failed', error: message } : candidate))
    }
  }
  const add = (files: File[]) => {
    const before = new Set(chips().map(chip => chip.id))
    const next = addFiles(chips(), files, () => crypto.randomUUID(), file => URL.createObjectURL(file))
    setChips(next)
    if (props.mode === 'existing') for (const chip of next) if (chip.status === 'local' && !before.has(chip.id)) void upload(chip.id, props.sessionId)
  }
  const clearSent = (sentChips: Chip[]) => {
    const sentIds = new Set(sentChips.map(chip => chip.id))
    setChips(current => {
      const sent = current.filter(chip => sentIds.has(chip.id))
      sent.forEach(chip => URL.revokeObjectURL(chip.previewUrl))
      return current.filter(chip => !sentIds.has(chip.id))
    })
    requestAnimationFrame(resize)
  }
  createEffect(() => {
    const id = sessionId()
    const draft = id ? app.ui.draftFor(id) : undefined
    if (id === null || draft === undefined) return
    app.ui.clearDraft(id)
    setText(draft)
    queueMicrotask(() => {
      resize()
      textarea?.focus()
    })
  })
  const runSlash = (command: SlashCommand) => {
    setText('')
    requestAnimationFrame(resize)
    if (command.kind === 'sessions') return app.ui.openPalette()
    if (command.kind === 'resume') return app.ui.openPalette(command.query)
    const id = sessionId()
    if (id === null) return toasts.info('Open a thread first')
    if (currentThread()?.running) return toasts.error('Stop the turn first')
    if (command.kind === 'branch') return void branchThread(app, id, command.title === null ? {} : { title: command.title })
    window.dispatchEvent(new CustomEvent('hermes-ui:rewind', { detail: { sessionId: id } }))
  }
  const slashCommand = () => chips().some(chip => chip.status !== 'rejected') ? null : parseSlash(text())
  const send = async () => {
    if (sending()) return
    const command = slashCommand()
    if (command !== null) return runSlash(command)
    if (currentThread()?.running || !canSend(text(), chips(), props.mode)) return
    const sentText = text()
    const sentChips = chips()
    const selected = createSelection()
    const restoreText = () => {
      const typed = text()
      setText(sentText && typed ? `${sentText}\n${typed}` : sentText || typed)
      requestAnimationFrame(resize)
    }
    setText('')
    requestAnimationFrame(resize)
    setSending(true)
    try {
      if (props.mode === 'existing') {
        await app.threads.send(props.sessionId, { text: sentText, images: readyImages(sentChips) })
        if (disposed) return
        clearSent(sentChips)
        return
      }
      let id = pendingSessionId()
      if (!id) {
        id = await app.threads.create({ cwd: props.cwd, model: selected, reasoning: reasoning(), profile: props.profile })
        setPendingSessionId(id)
        app.sessions.insert(provisionalRow(id, props.cwd, selected ?? profileSelection(), props.profile))
        if (disposed) return
      }
      for (const chip of sentChips.filter(chip => chip.status === 'local')) {
        await upload(chip.id, id)
        if (disposed) return
        if (chips().some(candidate => candidate.id === chip.id && candidate.status === 'failed')) {
          restoreText()
          return
        }
      }
      const sentIds = new Set(sentChips.map(chip => chip.id))
      const sentImages = chips().filter(chip => sentIds.has(chip.id))
      if (sentImages.some(chip => chip.status === 'failed')) {
        restoreText()
        return
      }
      const images: AttachedImage[] = readyImages(sentImages)
      await app.threads.send(id, { text: sentText, images })
      if (disposed) return
      clearSent(sentChips)
      app.ui.openThread(id, props.mode === 'new' ? props.profile : null)
    } catch (error) {
      if (!disposed) {
        restoreText()
        toasts.error(error instanceof Error ? error.message : 'Could not send message')
      }
    } finally {
      if (!disposed) setSending(false)
    }
  }
  const chooseModel = async (next: ModelSelection) => {
    setPendingSwitch(null)
    if (props.mode === 'new') {
      setSelection(next)
      return
    }
    try {
      const result = await app.threads.setModel(props.sessionId, next)
      if (!disposed && result.status === 'confirmation_required') setPendingSwitch({ selection: next, confirm: result.confirm, message: result.message })
    } catch (error) {
      if (!disposed) toasts.error(error instanceof Error ? error.message : 'Could not change model')
    }
  }
  const chooseReasoning = async (effort: string | null) => {
    const previous = reasoning()
    setReasoning(effort)
    if (props.mode !== 'existing') return
    try {
      await app.threads.setReasoning(props.sessionId, effort)
    } catch (error) {
      if (!disposed) {
        setReasoning(previous)
        toasts.error(error instanceof Error ? error.message : 'Could not change reasoning')
      }
    }
  }
  const stop = () => {
    const id = sessionId()
    if (id) void app.threads.interrupt(id).catch(error => {
      if (!disposed) toasts.error(error instanceof Error ? error.message : 'Could not stop Hermes')
    })
  }
  const confirmModel = () => {
    const pending = pendingSwitch()
    if (!pending || props.mode !== 'existing') return
    void app.threads.setModel(props.sessionId, pending.selection, pending.confirm).then(() => {
      if (!disposed) setPendingSwitch(null)
    }).catch(error => {
      if (!disposed) toasts.error(error instanceof Error ? error.message : String(error))
    })
  }
  onCleanup(() => {
    disposed = true
    chips().forEach(chip => URL.revokeObjectURL(chip.previewUrl))
  })

  return <div class="select-none bg-bg px-4 pb-5 pt-1" onPaste={event => { const files = Array.from(event.clipboardData?.files ?? []); if (files.length) { event.preventDefault(); add(files) } }} onDrop={event => { event.preventDefault(); add(Array.from(event.dataTransfer?.files ?? [])) }} onDragOver={event => event.preventDefault()}>
    <div class="relative mx-auto max-w-[768px] rounded-[28px] border border-field-border bg-field px-3 pb-2.5 pt-3 shadow-[0_2px_12px_oklch(0_0_0/0.07)]">
      <Show when={chips().length > 0}><div class="mb-2 flex flex-wrap gap-2 px-1"><For each={chips()}>{chip => <ChipView chip={chip} onRetry={() => { const id = sessionId(); if (id) void upload(chip.id, id) }} onRemove={() => remove(chip.id)} />}</For></div></Show>
      <textarea ref={textarea} data-composer-input="" data-testid="composer-input" class="block max-h-[40vh] min-h-11 w-full resize-none select-text bg-transparent px-2 text-[16px] leading-relaxed outline-none placeholder:text-fg-muted" value={text()} placeholder="Message Hermes" onInput={event => { setText(event.currentTarget.value); resize() }} onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && (!currentThread()?.running || slashCommand() !== null)) { event.preventDefault(); void send() } if (event.key === 'Escape' && !event.isComposing && currentThread()?.running) { event.preventDefault(); stop() } }} />
      <div class="mt-1 flex items-center gap-1">
        <input ref={input} class="hidden" type="file" accept="image/png,image/jpeg,image/gif,image/webp" multiple onChange={event => { add(Array.from(event.currentTarget.files ?? [])); event.currentTarget.value = '' }} />
        <button type="button" class="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-fg-muted hover:bg-surface-2 hover:text-fg" aria-label="Attach images" title="Attach images (you can also paste or drop them)" onClick={() => input?.click()}><Icon name="plus" class="h-5 w-5" /></button>
        <div class="flex-1" />
        <Show when={currentThread()?.outbox.length}><span class="px-2 text-[13px] text-fg-muted">will send when reconnected</span></Show>
        <ModelPicker choices={app.models.choices()} value={currentSelection()} onChange={next => void chooseModel(next)} confirmation={pendingSwitch()?.message ?? null} onConfirm={confirmModel} onCancel={() => setPendingSwitch(null)} />
        <ReasoningPicker levels={levels()} value={currentThread()?.reasoningEffort ?? reasoning()} onChange={value => void chooseReasoning(value)} />
        <button type="button" class="ml-1 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-ink text-bg transition-opacity duration-150 disabled:opacity-25" aria-label={currentThread()?.running ? 'Stop' : 'Send'} disabled={sending() || (!currentThread()?.running && !canSend(text(), chips(), props.mode))} onClick={() => currentThread()?.running ? stop() : void send()}>{currentThread()?.running ? <Icon name="stop" class="h-3.5 w-3.5 fill-current" /> : <Icon name="arrow-up" class="h-[18px] w-[18px]" />}</button>
      </div>
    </div>
  </div>
}