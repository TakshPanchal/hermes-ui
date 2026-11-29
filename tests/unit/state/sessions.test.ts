import { describe, expect, it } from 'vitest'
import type { SessionRow } from '../../../src/state/types'
import { ARCHIVE_AFTER_MS, displayPath, finishedWhileAway, groupByCwd, mergeFeeds, rankLocal, rowActivity, splitArchive, visibleOrder } from '../../../src/state/sessions'

const row = (overrides: Partial<SessionRow>): SessionRow => ({
  session_id: 's1', id: 's1', title: 'Untitled', source: null, started_at: 10, message_count: 0, running: false, ...overrides,
})

describe('sessions helpers', () => {
  it('merges stored and live rows with live running state and stored metadata', () => {
    const stored = row({ session_id: 'a', id: 'a', title: 'Stored', cwd: '/work/a', last_active_at: 20, running: false })
    const live = row({ session_id: 'a', id: 'a', title: 'Live', cwd: null, last_active_at: 5, running: true })
    const onlyLive = row({ session_id: 'b', id: 'b', title: 'Live only', started_at: 30, running: true })
    expect(mergeFeeds([stored], [live, onlyLive])).toEqual([onlyLive, { ...stored, running: true }])
    expect(rowActivity(row({ last_active_at: null, started_at: null }))).toBe(0)
  })

  it('groups in activity order and retains row order within a group', () => {
    const groups = groupByCwd([
      row({ session_id: 'a', cwd: '/work/one', last_active_at: 10 }),
      row({ session_id: 'b', cwd: null, last_active_at: 20 }),
      row({ session_id: 'c', cwd: '/work/one', last_active_at: 30 }),
    ])
    expect(groups.map(group => [group.key, group.label, group.rows.map(item => item.session_id)])).toEqual([
      ['/work/one', 'one', ['a', 'c']], ['∅', 'No project', ['b']],
    ])
    expect(visibleOrder(groups, new Set(['/work/one']))).toEqual(['b'])
  })

  it('marks completed unattached sessions and ranks a title before a preview match', () => {
    expect(finishedWhileAway(new Set(['a', 'b']), new Set(['b']), new Set(['b']))).toEqual(['a'])
    const rows = [
      row({ session_id: 'preview', preview: 'Needle appears here' }),
      row({ session_id: 'title', title: 'Needle thread' }),
      row({ session_id: 'none', title: 'Other' }),
    ]
    expect(rankLocal(rows, 'ndl').map(item => item.session_id)).toEqual(['title', 'preview'])
    expect(rankLocal(rows, '')).toEqual(rows)
  })

  it('treats empty cwd as no project and matches Unicode code points', () => {
    expect(groupByCwd([row({ cwd: '' })])[0]).toMatchObject({ key: '∅', cwd: null, label: 'No project' })
    expect(rankLocal([row({ session_id: 'emoji', title: '😀 session' })], '😀').map(item => item.session_id)).toEqual(['emoji'])
  })

  it('names projects by folder, merges /private aliases, and disambiguates shared names', () => {
    const groups = groupByCwd([
      row({ session_id: 'a', cwd: '/tmp/ohx-live/w', last_active_at: 40 }),
      row({ session_id: 'b', cwd: '/private/tmp/ohx-live/w/', last_active_at: 30 }),
      row({ session_id: 'c', cwd: '/tmp/ohx/w', last_active_at: 20 }),
      row({ session_id: 'd', cwd: '/Users/me', last_active_at: 10 }),
      row({ session_id: 'e', cwd: '/Users/me/dev/hermes-ui', last_active_at: 5 }),
    ])
    expect(groups.map(group => [group.cwd, group.label, group.rows.map(item => item.session_id)])).toEqual([
      ['/tmp/ohx-live/w', 'ohx-live/w', ['a', 'b']],
      ['/tmp/ohx/w', 'ohx/w', ['c']],
      ['/Users/me', 'Home', ['d']],
      ['/Users/me/dev/hermes-ui', 'hermes-ui', ['e']],
    ])
    expect(displayPath('/Users/me/dev/hermes-ui')).toBe('~/dev/hermes-ui')
    expect(displayPath('/tmp/x')).toBe('/tmp/x')
  })

  it('archives threads archived here and idle threads that are not running, keeping order', () => {
    const nowMs = 1_000_000_000_000
    const weekAgo = (nowMs - ARCHIVE_AFTER_MS) / 1000
    const rows = [
      row({ session_id: 'fresh', last_active_at: weekAgo + 60 }),
      row({ session_id: 'archived', last_active_at: weekAgo + 30 }),
      row({ session_id: 'idle-running', last_active_at: weekAgo - 60, running: true }),
      row({ session_id: 'idle', last_active_at: weekAgo - 60 }),
      row({ session_id: 'untimed', last_active_at: null, started_at: null }),
      row({ session_id: 'older', last_active_at: null, started_at: weekAgo - 120 }),
    ]
    const { active, archive } = splitArchive(rows, new Set(['archived']), nowMs)

    expect(active.map(item => item.session_id)).toEqual(['fresh', 'idle-running', 'untimed'])
    expect(archive.map(item => item.session_id)).toEqual(['archived', 'idle', 'older'])
  })
})
