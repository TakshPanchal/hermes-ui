import { For, type JSX } from 'solid-js'

type SkeletonKind = 'agents' | 'skills' | 'jobs' | 'subagents'

const LABELS: Record<SkeletonKind, string> = {
  agents: 'Loading agents…',
  skills: 'Loading skills…',
  jobs: 'Loading scheduled jobs…',
  subagents: 'Loading subagents…',
}

const bar = 'rounded-md bg-surface-2 motion-safe:animate-pulse'

export function LoadingSkeleton(props: { kind: SkeletonKind }): JSX.Element {
  return <div role="status">
    <span class="sr-only">{LABELS[props.kind]}</span>
    <div aria-hidden="true" class={`flex flex-col ${props.kind === 'skills' ? 'gap-6' : 'gap-2'}`}>
      <For each={[0, 1, 2]}>{() => {
        if (props.kind === 'agents') return <div class="flex items-center gap-2.5 px-2.5 py-2">
          <div class={`${bar} h-9 w-9 shrink-0 rounded-full`} />
          <div class="flex flex-1 flex-col gap-2"><div class={`${bar} h-3 w-24`} /><div class={`${bar} h-2.5 w-36 max-w-full`} /></div>
        </div>
        if (props.kind === 'skills') return <div class="flex flex-col gap-3">
          <div class={`${bar} h-3 w-24`} />
          <div class="flex gap-2"><div class={`${bar} h-7 w-24`} /><div class={`${bar} h-7 w-20`} /><div class={`${bar} h-7 w-28`} /></div>
        </div>
        return <div class="rounded-xl border border-border bg-surface p-4">
          <div class="flex justify-between gap-3"><div class={`${bar} h-4 w-2/5`} /><div class={`${bar} h-5 w-16 rounded-full`} /></div>
          <div class={`${bar} mt-3 h-3 w-1/2`} />
          {props.kind === 'jobs' && <div class={`${bar} mt-3 h-3 w-3/5`} />}
        </div>
      }}</For>
    </div>
  </div>
}
