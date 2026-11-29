import { describe, expect, it } from 'vitest'
import type { SessionRow } from '../../../src/state/types'
import { finishedWhileAway, groupByCwd, mergeFeeds, rankLocal, rowActivity, visibleOrder } from '../../../src/state/sessions'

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
})
