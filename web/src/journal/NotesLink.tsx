import type { ReactNode } from 'react'
import { Link } from './JournalShelf'

export function focusNotes() {
  const notes = document.getElementById('notes')
  notes?.scrollIntoView({ block: 'start' })
  notes?.focus({ preventScroll: true })
}

// Keep the article one Back step from the score. Modified clicks still
// open the native fragment link in a new tab.
export function NotesLink({ children }: { children: ReactNode }) {
  return (
    <Link path="#notes" className="story-more" go={focusNotes}>
      {children}
    </Link>
  )
}
