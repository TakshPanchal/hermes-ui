import { createMemo, For, type Accessor, type JSX } from 'solid-js'

/**
 * `For` keyed by id instead of object identity. Lists rebuilt from fresh objects
 * (every gateway refresh) keep their rows mounted, so open menus and renames survive.
 */
export function Keyed<T>(props: { each: readonly T[]; by: (item: T) => string; children: (item: Accessor<T>) => JSX.Element }): JSX.Element {
  const items = createMemo(() => new Map(props.each.map(item => [props.by(item), item])))
  const keys = createMemo(() => [...items().keys()])
  return <For each={keys()}>{key => {
    // A removed key can be read once more before For disposes its row; keep the last item for that read.
    let last = items().get(key)!
    return props.children(() => (last = items().get(key) ?? last))
  }}</For>
}
