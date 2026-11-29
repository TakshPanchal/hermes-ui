import type { JSX } from 'solid-js'

type IconName = 'plus' | 'search' | 'paperclip' | 'send' | 'stop' | 'chevron' | 'more' | 'x' | 'check'

export function Icon(props: { name: IconName; class?: string }): JSX.Element {
  const paths: Record<IconName, JSX.Element> = {
    plus: <path d="M8 3v10M3 8h10" />,
    search: <><circle cx="6.5" cy="6.5" r="3.5" /><path d="m9 9 4 4" /></>,
    paperclip: <path d="m6 8 4.5-4.5a2 2 0 1 1 2.8 2.8L7.4 12.2a3 3 0 1 1-4.2-4.2l6-6" />,
    send: <path d="m2 2 12 6-12 6 2.5-6L2 2Zm2.5 6H10" />,
    stop: <rect x="3" y="3" width="10" height="10" rx="1" />,
    chevron: <path d="m5 6 3 3 3-3" />,
    more: <path d="M3 8h.01M8 8h.01M13 8h.01" stroke-width="2" stroke-linecap="round" />,
    x: <path d="m4 4 8 8m0-8-8 8" />,
    check: <path d="m3 8 3 3 7-7" />,
  }
  return <svg class={props.class} width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{paths[props.name]}</svg>
}
