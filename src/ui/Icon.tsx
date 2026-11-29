import type { JSX } from 'solid-js'

type IconName = 'plus' | 'search' | 'paperclip' | 'send' | 'stop' | 'chevron' | 'more' | 'x' | 'check' | 'copy' | 'retry' | 'pen' | 'arrow-up' | 'branch' | 'folder' | 'archive'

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
    copy: <><rect x="5.5" y="5.5" width="8" height="8" rx="2" /><path d="M10.5 3.5v-.5a1.5 1.5 0 0 0-1.5-1.5H4a1.5 1.5 0 0 0-1.5 1.5v5A1.5 1.5 0 0 0 4 9.5h.5" /></>,
    retry: <path d="M13 8a5 5 0 1 1-1.5-3.6M13 2.5v2.5h-2.5" />,
    pen: <path d="M10.5 2.5 13.5 5.5 6 13H3v-3l7.5-7.5ZM9 4l3 3" />,
    'arrow-up': <path d="M8 13V3M3.5 7.5 8 3l4.5 4.5" />,
    branch: <><circle cx="4.5" cy="3.5" r="1.5" /><circle cx="4.5" cy="12.5" r="1.5" /><circle cx="11.5" cy="6" r="1.5" /><path d="M4.5 5v6M11.5 7.5c0 2.5-3.5 2-7 3.5" /></>,
    folder: <path d="M2 4.5A1.5 1.5 0 0 1 3.5 3h2.6l1.4 1.5h5A1.5 1.5 0 0 1 14 6v5.5a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 11.5v-7Z" />,
    archive: <><rect x="2" y="3" width="12" height="3" rx="1" /><path d="M3 6v6.5A1.5 1.5 0 0 0 4.5 14h7a1.5 1.5 0 0 0 1.5-1.5V6M6.5 9h3" /></>,
  }
  return <svg class={props.class} width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{paths[props.name]}</svg>
}