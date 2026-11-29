import { describe, expect, it } from 'vitest'
import { formatDuration, relativeTime } from '../../../src/lib/time'

describe('relativeTime', () => {
  it('uses compact relative units and then a calendar date', () => {
    const now = Date.UTC(2026, 2, 4, 12, 0, 0)
    expect(relativeTime(now / 1000, now)).toBe('now')
    expect(relativeTime((now - 5 * 60_000) / 1000, now)).toBe('5m')
    expect(relativeTime((now - 3 * 60 * 60_000) / 1000, now)).toBe('3h')
    expect(relativeTime((now - 2 * 24 * 60 * 60_000) / 1000, now)).toBe('2d')
    expect(relativeTime(Date.UTC(2026, 1, 28, 12) / 1000, now)).toBe('Feb 28')
    expect(relativeTime(Date.UTC(2025, 2, 4, 12) / 1000, now)).toBe('Mar 4, 2025')
  })
})

describe('formatDuration', () => {
  it('formats sub-minute and minute durations', () => {
    expect(formatDuration(0.4)).toBe('0.4s')
    expect(formatDuration(12)).toBe('12s')
    expect(formatDuration(59.5)).toBe('1m 00s')
    expect(formatDuration(125)).toBe('2m 05s')
  })

  it('handles invalid durations without a negative display', () => {
    expect(formatDuration(-1)).toBe('0s')
    expect(formatDuration(Number.NaN)).toBe('0s')
  })
})
