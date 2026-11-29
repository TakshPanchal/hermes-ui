export type SlashCommand =
  | { kind: 'branch'; title: string | null }
  | { kind: 'rewind' }
  | { kind: 'sessions' }
  | { kind: 'resume'; query: string }

/** The Hermes session commands this client runs itself. Anything else is sent to Hermes as typed. */
export function parseSlash(text: string): SlashCommand | null {
  const match = /^\/(branch|fork|rewind|sessions|resume)(?:[ \t]+(.*))?$/.exec(text.trim())
  if (!match) return null
  const rest = (match[2] ?? '').trim()
  switch (match[1]) {
    case 'branch':
    case 'fork': return { kind: 'branch', title: rest || null }
    case 'rewind': return rest ? null : { kind: 'rewind' }
    case 'sessions': return rest ? null : { kind: 'sessions' }
    default: return { kind: 'resume', query: rest }
  }
}
