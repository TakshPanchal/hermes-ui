import type { JSX } from 'solid-js'
import type { Glyph } from './row-model'

export function StatusGlyph(props: { glyph: Glyph }): JSX.Element {
  if (props.glyph === 'none') return <span class="h-3 w-3 shrink-0" aria-hidden="true" />
  if (props.glyph === 'needs-you') return <span class="h-3 w-3 shrink-0 rounded-full border-[3px] border-ink bg-ink/20 motion-safe:animate-[pulse_600ms_ease-out_1]" aria-label="Needs your attention" />
  if (props.glyph === 'working') return <span class="h-3 w-3 shrink-0 rounded-full border-2 border-fg-subtle border-t-fg motion-safe:animate-spin" aria-label="Working" />
  if (props.glyph === 'error') return <span class="h-2 w-2 shrink-0 rounded-full bg-danger" aria-label="Error" />
  return <span class="h-2 w-2 shrink-0 rounded-full bg-ink" aria-label="Unread" />
}
