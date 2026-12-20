import type { Page } from '@playwright/test'

// Model a transport that has already accepted the response when cancellation
// arrives. Keep the real HTTP exchange and the caller's AbortSignal intact.
// score-cancellation.spec.ts separately exercises native fetch cancellation.
export function allowLateScoreResponse(page: Page, id: string) {
  return page.addInitScript((path) => {
    const request = window.fetch.bind(window)
    window.fetch = (input, init) =>
      request(input, input === path && init?.signal ? { ...init, signal: undefined } : init)
  }, '/api/scores/' + id)
}

// Target only ordered selections. URLSearchParams order is not part of the API.
export function orderedEditions(url: URL) {
  return (
    url.pathname === '/api/scores' &&
    url.searchParams.has('ids') &&
    url.searchParams.get('sort') === 'selection'
  )
}
