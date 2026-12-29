import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { api, ApiError, type Schema } from './shared'
import { matchIndex, sameRequest, type Match } from './requestMatches'

export const changedAccount = (error: unknown) =>
  error instanceof ApiError && (error.status === 401 || error.status === 409)

type Results = ReturnType<typeof matchIndex>
type ReturnPlace = {
  results?: Results
  button: HTMLButtonElement
  row: HTMLElement | null
  edition: string
  top: number
}

export function useRequestCheck(
  account: string,
  viewing: boolean,
  update: (items: Schema['PieceRequest'][]) => void,
  blocked: () => void,
  heading: RefObject<HTMLHeadingElement | null>,
) {
  const [results, setResults] = useState<Results>()
  const [error, setError] = useState(false)
  const [checking, setChecking] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const current = useRef<AbortController | null>(null)
  const place = useRef<ReturnPlace | null>(null)

  // A direct link to a score on /requests has no prior check. Only users
  // who explicitly requested a check will get a fresh snapshot on return.
  useEffect(() => {
    if (!attempt || viewing) return
    const task = new AbortController()
    current.current = task
    const { signal } = task
    setChecking(true)
    setError(false)
    api<Match[]>('/requests/matches', {
      headers: { 'X-Piano-Account': account },
      cache: 'no-store',
      redirect: 'error',
      signal,
    })
      .then((rows) => {
        if (signal.aborted) return
        const next = matchIndex(rows)
        update(rows.map((row) => row.request))
        setResults(next)
      })
      .catch((e) => {
        if (signal.aborted) return
        if (changedAccount(e)) return blocked()
        setResults(undefined)
        setError(true)
      })
      .finally(() => {
        if (!signal.aborted) setChecking(false)
      })
    return () => task.abort()
  }, [account, viewing, attempt, update, blocked])

  // Keep the existing rows mounted during a recheck. The same edition may
  // disappear or move when the next snapshot arrives.
  useLayoutEffect(() => {
    const saved = place.current
    if (!saved || checking || viewing || saved.results === results) return
    place.current = null
    const target =
      saved.button.isConnected && saved.button.dataset.score === saved.edition
        ? saved.button
        : saved.row?.isConnected
          ? saved.row
          : heading.current
    if (!target) return
    target.focus({ preventScroll: true })
    window.scrollBy(0, target.getBoundingClientRect().top - saved.top)
  }, [checking, results, viewing, heading])

  function remember(edition: string, button: HTMLButtonElement) {
    place.current = {
      button,
      edition,
      results,
      row: button.closest('li'),
      top: button.getBoundingClientRect().top,
    }
  }
  const forgetPlace = useCallback(() => {
    place.current = null
  }, [])
  function cancel(keepResults = false) {
    current.current?.abort()
    place.current = null
    if (!keepResults || checking || !results) {
      setAttempt(0)
      setResults(undefined)
    }
    setError(false)
    setChecking(false)
  }
  function removed(items: Schema['PieceRequest'][]) {
    // Keep the remaining results visible without another request. A new
    // request from another tab invalidates the previously checked set.
    setResults((previous) => {
      if (!previous) return
      const next = new Map<string, Match>()
      for (const piece of items) {
        const found = previous.get(piece.id)
        if (!found || !sameRequest(found.request, piece)) return
        next.set(piece.id, found)
      }
      return next
    })
  }
  return {
    results,
    checking,
    error,
    remember,
    forgetPlace,
    cancel,
    removed,
    check: () => setAttempt((n) => n + 1),
  }
}
