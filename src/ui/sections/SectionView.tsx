import { createEffect, createMemo, createSignal, For, Show, type JSX } from 'solid-js'
import { useApp } from '../../app-context'
import type { CronJobRow } from '../../gateway/contract'
import type { Section } from '../../state/ui'
import { Avatar } from '../Avatar'

type SectionData =
  | { kind: 'skills'; skills: Record<string, string[]> }
  | { kind: 'cron'; jobs: CronJobRow[] }
  | null

const TITLES: Record<Section, string> = {
  skills: 'Skills',
  cron: 'Cron',
  kanban: 'Kanban',
  memory: 'Memory',
  settings: 'Settings',
}

const THEMES = [
  ['system', 'System'],
  ['light', 'Light'],
  ['dark', 'Dark'],
] as const

function relativeTime(value: Date): string {
  const difference = value.getTime() - Date.now()
  const absolute = Math.abs(difference)
  if (absolute < 60_000) return difference >= 0 ? 'now' : 'just now'
  const unit = absolute < 3_600_000 ? 60_000 : absolute < 86_400_000 ? 3_600_000 : 86_400_000
  const suffix = unit === 60_000 ? 'm' : unit === 3_600_000 ? 'h' : 'd'
  const amount = Math.round(absolute / unit)
  return difference >= 0 ? `in ${amount}${suffix}` : `${amount}${suffix} ago`
}

function nextRun(value: string | null | undefined): string {
  if (!value) return 'No next run'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  const absolute = date.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
  return `${relativeTime(date)} · ${absolute}`
}

function ProfileSwitcher(props: { section: 'skills' | 'cron'; profile: string }): JSX.Element {
  const app = useApp()
  return <div role="group" aria-label="Choose agent" class="flex min-w-0 items-center gap-1 overflow-x-auto py-0.5">
    <For each={app.profiles.list()}>{agent => <button
      type="button"
      aria-pressed={agent.name === props.profile}
      class={`flex shrink-0 items-center gap-1.5 rounded-full px-1.5 py-1 text-[13px] hover:bg-surface ${agent.name === props.profile ? 'bg-surface text-fg' : 'text-fg-muted'}`}
      onClick={() => app.ui.openSection(props.section, agent.name)}
    >
      <Avatar profile={agent} name={agent.name} size={20} />
      <span class="max-w-28 truncate">{agent.title}</span>
    </button>}</For>
  </div>
}

function Skills(props: { skills: Record<string, string[]> | undefined; loading: boolean }): JSX.Element {
  const [filter, setFilter] = createSignal('')
  const categories = createMemo(() => {
    const query = filter().trim().toLocaleLowerCase()
    return Object.entries(props.skills ?? {}).map(([category, names]) => ({
      category,
      names: query === '' ? names : names.filter(name => name.toLocaleLowerCase().includes(query)),
    })).filter(category => category.names.length > 0)
  })
  const total = createMemo(() => Object.values(props.skills ?? {}).reduce((count, names) => count + names.length, 0))

  return <div class="flex flex-col gap-6">
    <label class="block">
      <span class="sr-only">Filter skills</span>
      <input
        type="search"
        value={filter()}
        placeholder="Filter skills"
        class="w-full rounded-xl border border-field-border bg-field px-3 py-2 text-[14px] text-fg placeholder:text-fg-muted"
        onInput={event => setFilter(event.currentTarget.value)}
      />
    </label>
    <Show when={!props.loading} fallback={<p role="status" class="text-[14px] text-fg-muted">Loading skills…</p>}>
      <Show when={total() > 0} fallback={<p class="text-[14px] text-fg-muted">This agent has no skills installed.</p>}>
        <Show when={categories().length > 0} fallback={<p class="text-[14px] text-fg-muted">No skills match this filter.</p>}>
          <For each={categories()}>{category => <section class="flex flex-col gap-2">
            <h2 class="text-[13px] font-medium text-fg-muted">{category.category} <span class="tabular-nums">{category.names.length}</span></h2>
            <div class="flex flex-wrap gap-2">
              <For each={category.names}>{name => <span class="rounded-lg border border-border bg-surface px-2.5 py-1 text-[13px] text-fg">{name}</span>}</For>
            </div>
          </section>}</For>
        </Show>
      </Show>
    </Show>
  </div>
}

function Cron(props: { jobs: CronJobRow[] | undefined; loading: boolean }): JSX.Element {
  return <Show when={!props.loading} fallback={<p role="status" class="text-[14px] text-fg-muted">Loading scheduled jobs…</p>}>
    <Show when={(props.jobs?.length ?? 0) > 0} fallback={<p class="text-[14px] text-fg-muted">No scheduled jobs for this agent. Create them by asking the agent or with <code class="rounded-md bg-code px-1.5 py-0.5 text-[13px] text-ink">hermes cron</code>.</p>}>
      <div class="flex flex-col gap-3">
        <For each={props.jobs}>{job => {
          const enabled = () => job.enabled !== false
          return <article class="rounded-xl border border-border bg-surface p-4">
            <div class="flex items-start justify-between gap-3">
              <h2 class="min-w-0 truncate text-[14px] font-medium text-fg">{job.name ?? job.job_id}</h2>
              <span class={`shrink-0 rounded-full px-2 py-0.5 text-[12px] ${enabled() ? 'bg-surface-2 text-fg-muted' : 'bg-surface-2 text-fg-muted'}`}>{enabled() ? 'Enabled' : 'Paused'}</span>
            </div>
            <p class="mt-2 font-mono text-[13px] text-fg-muted">{job.schedule ?? (job.repeat === null || job.repeat === undefined ? 'No schedule' : String(job.repeat))}</p>
            <div class="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-fg-muted">
              <span class="tabular-nums">Next: {nextRun(job.next_run_at)}</span>
              <span>Last status: {job.last_status ?? 'No runs yet'}</span>
            </div>
          </article>
        }}</For>
      </div>
    </Show>
  </Show>
}

function UnavailableSection(props: { section: 'kanban' | 'memory' }): JSX.Element {
  const label = props.section === 'kanban' ? 'Kanban boards' : 'Memory'
  return <div class="rounded-xl border border-border bg-surface p-5 text-[14px] text-fg-muted">
    {label} is managed in the Hermes desktop app or with <code class="rounded-md bg-code px-1.5 py-0.5 text-[13px] text-ink">hermes dashboard</code>.
  </div>
}

function Settings(): JSX.Element {
  const app = useApp()
  return <div class="flex flex-col gap-6">
    <section class="rounded-xl border border-border bg-surface p-5">
      <h2 class="text-[15px] font-semibold text-fg">Appearance</h2>
      <div role="radiogroup" aria-label="Theme" class="mt-4 flex flex-wrap gap-2">
        <For each={THEMES}>{([theme, label]) => <button
          type="button"
          role="radio"
          aria-checked={app.ui.theme() === theme}
          class={`rounded-full px-3 py-1.5 text-[13px] ${app.ui.theme() === theme ? 'bg-surface-2 text-fg' : 'text-fg-muted hover:bg-surface-2 hover:text-fg'}`}
          onClick={() => app.ui.setTheme(theme)}
        >{label}</button>}</For>
      </div>
    </section>
    <section class="rounded-xl border border-border bg-surface p-5">
      <h2 class="text-[15px] font-semibold text-fg">Agents</h2>
      <div class="mt-3 divide-y divide-border">
        <For each={app.profiles.list()} fallback={<p class="py-2 text-[14px] text-fg-muted">No agents are available.</p>}>{agent => <article class="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
          <Avatar profile={agent} name={agent.name} size={32} />
          <div class="min-w-0 flex-1">
            <div class="flex min-w-0 items-center gap-2">
              <h3 class="truncate text-[14px] font-medium text-fg">{agent.title}</h3>
              <Show when={agent.isDefault}><span class="rounded-full bg-surface-2 px-2 py-0.5 text-[12px] text-fg-muted">Default</span></Show>
            </div>
            <p class="truncate text-[13px] text-fg-muted">{agent.model ?? 'No model'}{agent.provider ? ` · ${agent.provider}` : ''}</p>
          </div>
          <span class="shrink-0 text-[13px] tabular-nums text-fg-muted">{agent.skillCount} {agent.skillCount === 1 ? 'skill' : 'skills'}</span>
        </article>}</For>
      </div>
    </section>
  </div>
}

export function SectionView(props: { section: Section; profile: string | null }): JSX.Element {
  const app = useApp()
  const [data, setData] = createSignal<SectionData>(null)
  const [loading, setLoading] = createSignal(false)
  const [error, setError] = createSignal<string | null>(null)
  const [reload, setReload] = createSignal(0)
  let request = 0
  const profile = () => props.profile ?? app.profiles.defaultName()
  const retry = () => setReload(value => value + 1)

  createEffect(() => {
    const section = props.section
    const selectedProfile = profile()
    reload()
    const currentRequest = ++request
    setError(null)
    setData(null)

    if (section !== 'skills' && section !== 'cron') {
      setLoading(false)
      return
    }

    setLoading(true)
    const fail = (reason: unknown) => {
      if (currentRequest !== request) return
      setError(reason instanceof Error ? reason.message : String(reason))
      setLoading(false)
    }

    if (section === 'skills') {
      void app.client.request('skills.manage', { action: 'list', profile: selectedProfile }).then(result => {
        if (currentRequest !== request) return
        setData({ kind: 'skills', skills: result.skills ?? {} })
        setLoading(false)
      }, fail)
      return
    }

    void app.client.request('cron.manage', { action: 'list', profile: selectedProfile }).then(result => {
      if (currentRequest !== request) return
      if (result.error) {
        fail(new Error(result.error))
        return
      }
      setData({ kind: 'cron', jobs: result.jobs ?? [] })
      setLoading(false)
    }, fail)
  })
  const skills = createMemo(() => {
    const result = data()
    return result?.kind === 'skills' ? result.skills : undefined
  })
  const jobs = createMemo(() => {
    const result = data()
    return result?.kind === 'cron' ? result.jobs : undefined
  })

  return <div class="flex min-h-0 flex-1 flex-col">
    <header class="flex min-w-0 items-center gap-3 px-5 py-3 group-data-[sidebar=collapsed]/main:pl-14">
      <h1 class="shrink-0 text-[15px] font-semibold text-fg">{TITLES[props.section]}</h1>
      <Show when={props.section === 'skills' || props.section === 'cron'}><ProfileSwitcher section={props.section as 'skills' | 'cron'} profile={profile()} /></Show>
    </header>
    <div class="flex-1 overflow-y-auto">
      <div class="mx-auto max-w-[768px] px-6 py-6">
        <Show when={!error()} fallback={<div role="alert" class="flex items-center gap-3 text-[14px] text-fg-muted"><span>{error()}</span><button type="button" class="rounded-full bg-surface px-3 py-1.5 text-[13px] text-fg hover:bg-surface-2" onClick={retry}>Retry</button></div>}>
          <Show when={props.section === 'skills'}><Skills skills={skills()} loading={loading()} /></Show>
          <Show when={props.section === 'cron'}><Cron jobs={jobs()} loading={loading()} /></Show>
          <Show when={props.section === 'kanban' || props.section === 'memory'}><UnavailableSection section={props.section as 'kanban' | 'memory'} /></Show>
          <Show when={props.section === 'settings'}><Settings /></Show>
        </Show>
      </div>
    </div>
  </div>
}
