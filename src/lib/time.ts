export function relativeTime(epochSeconds: number, nowMs: number): string {
  const seconds = Math.max(0, Math.floor(nowMs / 1000 - epochSeconds))
  if (seconds < 60) return 'now'
  if (seconds < 60 * 60) return `${Math.floor(seconds / 60)}m`
  if (seconds < 24 * 60 * 60) return `${Math.floor(seconds / (60 * 60))}h`
  if (seconds < 3 * 24 * 60 * 60) return `${Math.floor(seconds / (24 * 60 * 60))}d`
  const date = new Date(epochSeconds * 1000)
  const options: Intl.DateTimeFormatOptions = date.getFullYear() === new Date(nowMs).getFullYear()
    ? { month: 'short', day: 'numeric' }
    : { month: 'short', day: 'numeric', year: 'numeric' }
  return new Intl.DateTimeFormat('en-US', options).format(date)
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0s'
  if (seconds < 1) return `${seconds.toFixed(1)}s`
  const whole = Math.round(seconds)
  if (whole < 60) return `${whole}s`
  return `${Math.floor(whole / 60)}m ${String(whole % 60).padStart(2, '0')}s`
}
