import type { Score } from '../shared'
import { matchThemes, themeVersions } from './themes'

// A catalog row contains a summary for each sibling. Only a new, exact
// publication snapshot can say which full files this account may access.
export function galleryVersions(card: Score, items: Score[]) {
  const anchor = items.find((s) => s.id === card.id)
  if (!anchor || anchor.state !== 'published' || !anchor.arrangements) return []
  const listed = new Set(card.arrangements?.map((a) => a.id))
  const fresh = new Map(items.map((item) => [item.id, item]))
  const rows = anchor.arrangements.flatMap((edition) => {
    const score = fresh.get(edition.id)
    if (
      !score ||
      !listed.has(edition.id) ||
      score.state !== 'published' ||
      score.level !== edition.level ||
      score.durationMs !== edition.durationMs ||
      score.price !== edition.price ||
      !score.arrangements?.some((peer) => peer.id === anchor.id)
    )
      return []
    return [{ score, original: edition.original }]
  })
  if (!rows.some((row) => row.score.id === anchor.id) || rows.length < 2) return []
  const themes = matchThemes(
    card,
    rows.map((row) => row.score),
  )
  const aligned = themes.length === rows.length && themes.length >= 2
  // For a known family, never turn a stale or withdrawn clip into an
  // unverified substitute. New seller editions have regular openings instead.
  const openings = !themeVersions(card).length
  return rows
    .sort((a, b) => a.score.level - b.score.level)
    .map((row) => ({
      ...row,
      openings,
      theme: aligned ? themes.find((item) => item.score.id === row.score.id) : undefined,
    }))
}
