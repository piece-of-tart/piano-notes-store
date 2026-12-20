import { useEffect, useState } from 'react'
import { api, publicEditions, type Score, type Schema } from '../shared'
import type { Genre } from '../genres'

type Result = Schema['Catalog']
type Source = {
  mode: string
  epoch: string
  catalogQuery: string
  genre: Genre | ''
  memberList?: Score[]
  likes: string[]
}

async function fetchScores(mode: string, query: string, ids: string, signal: AbortSignal): Promise<Result> {
  if (mode === '/') return api<Result>('/scores?' + query, { signal })
  const items =
    mode === '/library'
      ? await api<Score[]>('/library', { signal })
      : await publicEditions(ids.split(',').filter(Boolean), signal, { sort: 'selection' })
  return { items, total: items.length }
}

export function useScores({ mode, epoch, catalogQuery, genre, memberList, likes }: Source) {
  const synced = memberList !== undefined
  // Do not expose a guest preview or old account controls during a session refresh.
  const [snapshot, setSnapshot] = useState<{
    epoch: string
    ids: string
    genre: Genre | ''
    result: Result
  }>()
  const data = memberList
    ? { items: memberList, total: memberList.length }
    : snapshot?.epoch === epoch
      ? snapshot.result
      : undefined
  const [err, setErr] = useState('')
  const [loading, setLoading] = useState(true)
  const [retry, setRetry] = useState(0)
  const ids = mode === '/favorites' && !synced ? likes.join(',') : ''
  const unavailable =
    ids && snapshot?.ids === ids && data && !loading && !err ? likes.length - data.items.length : 0
  useEffect(() => {
    if (synced) {
      setLoading(false)
      setErr('')
      return
    }
    const controller = new AbortController()
    const { signal } = controller
    setLoading(true)
    setErr('')
    void fetchScores(mode, catalogQuery, ids, signal)
      .then((response) => {
        if (!signal.aborted) setSnapshot({ epoch, ids, genre, result: response })
      })
      .catch((e) => {
        if (!signal.aborted) setErr(e.message)
      })
      .finally(() => {
        if (!signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [mode, catalogQuery, ids, synced, genre, epoch, retry])
  return {
    data,
    err,
    loading,
    unavailable,
    synced,
    loadedGenre: snapshot?.epoch === epoch ? snapshot.genre : undefined,
    retry: () => setRetry((n) => n + 1),
  }
}
