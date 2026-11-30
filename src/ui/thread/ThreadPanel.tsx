import { createEffect, createMemo, createSignal, For, onCleanup, onMount, Show, type JSX } from 'solid-js'
import { useApp } from '../../app-context'
import type { SubagentSnapshot } from '../../gateway/contract'
import { relativeTime } from '../../lib/time'
import { toolTarget } from '../../lib/tools'
import type { PanelTab } from '../../state/ui'
import type { ToolCall } from '../../state/types'
import { Icon } from '../Icon'
import { LoadingSkeleton } from '../LoadingSkeleton'
import { toasts } from '../toasts'

interface Artifact {
  path: string
  diff: string
  edits: number
  index: number
}

function artifactPath(tool: ToolCall): string {
  const args = tool.args
  for (const key of ['path', 'file_path', 'filename']) {
    const value = args?.[key]
    if (typeof value === 'string' && value !== '') return value
  }
  const match = tool.inlineDiff?.match(/^\+\+\+\s+(?:[ab]\/)?(?!\/dev\/null)(.+)$/m)
  return match?.[1] ?? tool.context ?? toolTarget(tool) ?? tool.name
}

function ArtifactCard(props: { artifact: Artifact }): JSX.Element {
  const [expanded, setExpanded] = createSignal(false)
  return <article class="rounded-xl border border-border bg-surface">
    <button type="button" class="flex w-full items-center gap-2 px-3 py-2.5 text-left hover:bg-surface-2" aria-expanded={expanded()} onClick={() => setExpanded(!expanded())}>
      <Icon name="chevron" class={`shrink-0 transition-transform duration-150 ${expanded() ? '' : '-rotate-90'}`} />
      <span class="min-w-0 flex-1 truncate font-mono text-[13px] text-fg" dir="rtl"><span dir="ltr">{props.artifact.path}</span></span>
      <span class="shrink-0 tabular-nums text-[12px] text-fg-muted">{props.artifact.edits} {props.artifact.edits === 1 ? 'edit' : 'edits'}</span>
    </button>
    <Show when={expanded()}>
      <pre class="max-h-96 overflow-auto border-t border-border bg-code px-3 py-3 font-mono text-[12px] leading-relaxed whitespace-pre-wrap text-fg-muted">{props.artifact.diff}</pre>
    </Show>
  </article>
}


function SubagentRow(props: { agent: SubagentSnapshot; now: number }): JSX.Element {
  const status = props.agent.status ?? 'unknown'
  const started = () => {
    const time = props.agent.started_at
    return time === null || time === undefined ? null : relativeTime(time, props.now)
  }
  return <article class="rounded-xl border border-border bg-surface px-3 py-3" style={{ 'margin-left': `${Math.min(Math.max(props.agent.depth ?? 0, 0), 6) * 16}px` }}>
    <div class="flex items-start gap-2">
      <p class="min-w-0 flex-1 line-clamp-2 text-[14px] leading-5 text-fg">{props.agent.goal ?? 'Untitled subagent'}</p>
      <span class={`shrink-0 rounded-full bg-surface-2 px-2 py-0.5 text-[11px] font-medium ${status === 'failed' || status === 'error' ? 'text-danger' : 'text-fg-muted'}`}>{status}</span>
    </div>
    <div class="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-fg-muted">
      <Show when={props.agent.model}>{model => <span class="max-w-full truncate">{model()}</span>}</Show>
      <Show when={props.agent.model && (props.agent.tool_count !== null && props.agent.tool_count !== undefined)}><span aria-hidden="true">·</span></Show>
      <Show when={props.agent.tool_count !== null && props.agent.tool_count !== undefined}><span class="min-w-0 truncate tabular-nums">{props.agent.last_tool ? `${props.agent.tool_count} · ${props.agent.last_tool}` : String(props.agent.tool_count)}</span></Show>
      <Show when={started()}>{time => <><span aria-hidden="true">·</span><span class="tabular-nums">{time()}</span></>}</Show>
    </div>
  </article>
}

export function ThreadPanel(props: { sessionId: string; profile: string; tab: PanelTab; onTab: (tab: PanelTab) => void; onClose: () => void }): JSX.Element {
  const app = useApp()
  const [subagents, setSubagents] = createSignal<SubagentSnapshot[]>([])
  const [loading, setLoading] = createSignal(false)
  const [error, setError] = createSignal<string | null>(null)
  const [now, setNow] = createSignal(Date.now())
  const artifacts = createMemo<Artifact[]>(() => {
    const thread = app.threads.get(props.sessionId)
    const byPath = new Map<string, Artifact>()
    let index = 0
    for (const turn of thread?.turns ?? []) {
      if (turn.kind !== 'assistant') continue
      for (const part of turn.parts) {
        if (part.kind !== 'tool' || part.tool.inlineDiff === null) continue
        const path = artifactPath(part.tool)
        const existing = byPath.get(path)
        byPath.set(path, { path, diff: part.tool.inlineDiff, edits: (existing?.edits ?? 0) + 1, index: index++ })
      }
    }
    return [...byPath.values()].sort((a, b) => b.index - a.index)
  })

  onMount(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000)
    onCleanup(() => window.clearInterval(timer))
  })

  createEffect(() => {
    const sessionId = props.sessionId
    const profile = props.profile
    if (props.tab !== 'subagents') return
    let cancelled = false
    let inFlight = false
    let pending = false
    let lastRequestAt = 0
    let timer: number | undefined

    const fetch = () => {
      timer = undefined
      if (inFlight) {
        pending = true
        return
      }
      inFlight = true
      lastRequestAt = Date.now()
      setLoading(true)
      setError(null)
      void app.client.request('subagent.list', { session_id: sessionId, profile }).then(result => {
        if (!cancelled) setSubagents(result.subagents ?? [])
      }, reason => {
        if (cancelled) return
        const message = reason instanceof Error ? reason.message : String(reason)
        setError(message)
        toasts.error(message)
      }).finally(() => {
        inFlight = false
        if (cancelled) return
        setLoading(false)
        if (pending) {
          pending = false
          schedule()
        }
      })
    }

    const schedule = () => {
      const delay = Math.max(0, 1_000 - (Date.now() - lastRequestAt))
      if (timer !== undefined) return
      if (delay === 0) fetch()
      else timer = window.setTimeout(fetch, delay)
    }

    setSubagents([])
    fetch()
    const unsubscribe = app.client.onEvent(event => {
      if (!event.type.startsWith('subagent.') || event.session_id !== sessionId) return
      schedule()
    })
    onCleanup(() => {
      cancelled = true
      unsubscribe()
      if (timer !== undefined) window.clearTimeout(timer)
    })
  })

  return <div class="flex h-full min-h-0 flex-col bg-bg">
    <header class="flex shrink-0 items-center gap-2 border-b border-border px-3 py-3">
      <div role="tablist" aria-label="Thread panel" class="flex min-w-0 flex-1 gap-1">
        <button type="button" role="tab" id="thread-panel-artifacts-tab" aria-controls="thread-panel-artifacts" aria-selected={props.tab === 'artifacts'} class={`rounded-full px-3 py-1.5 text-[13px] font-medium ${props.tab === 'artifacts' ? 'bg-surface-2 text-fg' : 'text-fg-muted hover:bg-surface hover:text-fg'}`} onClick={() => props.onTab('artifacts')}>Artifacts <span class="ml-1 tabular-nums text-fg-muted">{artifacts().length}</span></button>
        <button type="button" role="tab" id="thread-panel-subagents-tab" aria-controls="thread-panel-subagents" aria-selected={props.tab === 'subagents'} class={`rounded-full px-3 py-1.5 text-[13px] font-medium ${props.tab === 'subagents' ? 'bg-surface-2 text-fg' : 'text-fg-muted hover:bg-surface hover:text-fg'}`} onClick={() => props.onTab('subagents')}>Subagents <span class="ml-1 tabular-nums text-fg-muted">{subagents().length}</span></button>
      </div>
      <button type="button" class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-fg-muted hover:bg-surface hover:text-fg" aria-label="Close panel" onClick={props.onClose}><Icon name="x" /></button>
    </header>
    <div class="min-h-0 flex-1 overflow-y-auto px-3 py-3">
      <Show when={props.tab === 'artifacts'} fallback={<section id="thread-panel-subagents" role="tabpanel" aria-labelledby="thread-panel-subagents-tab" class="flex flex-col gap-2">
        <Show when={loading() && subagents().length === 0}><LoadingSkeleton kind="subagents" /></Show>
        <Show when={error()}>{message => <p role="alert" class="px-1 py-4 text-[14px] text-danger">Could not load subagents: {message()}</p>}</Show>
        <Show when={!loading() && error() === null && subagents().length === 0}><p class="px-1 py-4 text-[14px] text-fg-muted">No subagents in this thread.</p></Show>
        <For each={subagents()}>{agent => <SubagentRow agent={agent} now={now()} />}</For>
      </section>}>
        <section id="thread-panel-artifacts" role="tabpanel" aria-labelledby="thread-panel-artifacts-tab" class="flex flex-col gap-2">
          <Show when={artifacts().length > 0} fallback={<p class="px-1 py-4 text-[14px] text-fg-muted">No file changes in this thread yet.</p>}><For each={artifacts()}>{artifact => <ArtifactCard artifact={artifact} />}</For></Show>
        </section>
      </Show>
    </div>
  </div>
}
