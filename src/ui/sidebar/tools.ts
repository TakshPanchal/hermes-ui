import type { Section } from '../../state/ui'
import type { IconName } from '../Icon'
import { currentProfile, type RosterApp } from './roster'

/** Profile-level pages the sidebar and its collapsed rail open from their bottom rows. */
export const ENTRIES: readonly { section: Section; label: string; icon: IconName }[] = [
  { section: 'skills', label: 'Skills', icon: 'skills' },
  { section: 'cron', label: 'Cron', icon: 'clock' },
  { section: 'kanban', label: 'Kanban', icon: 'board' },
  { section: 'memory', label: 'Memory', icon: 'memory' },
  { section: 'settings', label: 'Settings', icon: 'gear' },
]

export function isEntryActive(app: Pick<RosterApp, 'ui'>, section: Section): boolean {
  const view = app.ui.view()
  return view.kind === 'section' && view.section === section
}

export function openEntry(app: RosterApp, section: Section): void {
  app.ui.openSection(section, section === 'settings' ? null : currentProfile(app))
}
