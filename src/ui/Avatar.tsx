import { Show, type JSX } from 'solid-js'
import { useApp } from '../app-context'
import type { Profile } from '../state/profiles'

/** Fallback hues for profiles the desktop gave no colour: one per name, stable across reloads. */
const HUES = [165, 265, 305, 45, 135, 225]

function hueOf(name: string): number {
  let hash = 0
  for (const character of name) hash = (hash * 31 + character.codePointAt(0)!) >>> 0
  return HUES[hash % HUES.length]!
}

/** Dark initials on light fills and light initials on dark ones; WCAG relative luminance of a `#rgb`/`#rrggbb` colour. */
function inkFor(hex: string): string {
  const digits = hex.length === 4 ? [...hex.slice(1)].map(digit => digit + digit) : [hex.slice(1, 3), hex.slice(3, 5), hex.slice(5, 7)]
  const [r, g, b] = digits.map(pair => {
    const channel = parseInt(pair, 16) / 255
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b! > 0.18 ? 'oklch(0.2 0 0)' : 'oklch(0.98 0 0)'
}

/** A profile's face: its Hermes avatar image, else a colour disc with its initial. Decorative: callers name the profile in text. */
export function Avatar(props: { profile: Profile | undefined; name: string; size: number; class?: string }): JSX.Element {
  const app = useApp()
  const title = () => props.profile?.title ?? props.name
  const image = () => app.profiles.avatar(props.name)
  const fill = () => {
    const color = props.profile?.color
    if (color) return { background: color, color: inkFor(color) }
    const hue = hueOf(props.name)
    return { background: `oklch(0.74 0.13 ${hue})`, color: `oklch(0.22 0.05 ${hue})` }
  }
  return <span aria-hidden="true" class={`inline-flex shrink-0 select-none items-center justify-center overflow-hidden rounded-full font-semibold ${props.class ?? ''}`} style={{ width: `${props.size}px`, height: `${props.size}px`, 'font-size': `${Math.round(props.size * 0.42)}px`, ...(image() ? {} : fill()) }}>
    <Show when={image()} fallback={Array.from(title())[0]?.toUpperCase() ?? '?'}>{url => <img src={url()} alt="" class="h-full w-full object-cover" draggable={false} />}</Show>
  </span>
}
