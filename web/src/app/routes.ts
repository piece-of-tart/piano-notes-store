import { api, ApiError, type User, type Score } from '../shared'
import type { Technique } from '../player/Technique'

export function journalRoute(path: string) {
  return path === '/journal' || path.startsWith('/journal/')
}

export function staffLink(user: User | null) {
  if (user?.role === 'admin') return { path: '/admin/store', label: 'Управление магазином' }
  if (user?.role === 'seller') return { path: '/studio', label: 'Кабинет продавца' }
  if (user?.role === 'moderator') return { path: '/moderation', label: 'Модерация' }
  return undefined
}

export function requiresAccount(path: string) {
  return (
    path.startsWith('/checkout/') ||
    ['/library', '/orders', '/admin', '/admin/store', '/requests', '/studio', '/moderation'].includes(path)
  )
}

export function scoreRoute(path: string) {
  return journalRoute(path) || ['/', '/requests', '/favorites', '/library', '/practice'].includes(path)
}

export function linkedScore() {
  return scoreRoute(location.pathname) ? new URLSearchParams(location.search).get('score') : null
}

// A shared passage belongs exclusively to the edition named in the link.
export function plainScoreURL() {
  const url = new URL(location.href)
  if (url.hash.startsWith('#exercise') || url.hash.startsWith('#lesson')) url.hash = ''
  return url
}

export function removeLinkedScore() {
  const url = plainScoreURL()
  url.searchParams.delete('score')
  const state = { ...history.state }
  delete state.fromCatalog
  delete state.technique
  delete state.matchVisit
  delete state.storyPlace
  history.replaceState(state, '', url)
}

export async function lookupScore(
  id: string,
  path: string,
  account: string,
  signal: AbortSignal,
  trial?: Pick<Technique, 'source' | 'durationMs'>,
) {
  if (!/^[a-zA-Z0-9-]{1,128}$/.test(id)) throw new ApiError(400, 'Invalid edition')
  const score = await api<Score>('/scores/' + id, {
    headers: { 'X-Piano-Account': account },
    signal,
  })
  if (score.id !== id) throw new Error('Unexpected edition')
  if (
    trial?.source === id &&
    (score.price !== 0 ||
      !score.owned ||
      score.state !== 'published' ||
      score.durationMs !== trial.durationMs)
  ) {
    throw new ApiError(404, 'Free exercise unavailable')
  }
  if (path === '/requests' && score.state !== 'published') throw new ApiError(404, 'Unlisted edition')
  return score
}
