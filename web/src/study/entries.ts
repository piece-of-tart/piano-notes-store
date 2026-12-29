import { useEffect, useMemo, useReducer, useState } from 'react'
import { api, type Schema, type Score } from '../shared'
import { practiceChanged, practiceKey, readPractice } from '../player/practice'
import { bookmarkKey, readBookmark } from '../reader/useBookmark'

export const maxNote = 400
type Plan = { played: boolean; note: string }
export type Entry = Plan & {
  score: Score
  loop?: ReturnType<typeof readPractice>
  page?: number
  updatedAt: number
}
const planKey = (account: string, id: string) => 'pianoforma.study.' + account + '.' + id
const keys = [planKey, bookmarkKey, practiceKey]

function readPlan(key: string, editing = false) {
  let raw
  try {
    raw = localStorage.getItem(key)
  } catch (error) {
    // Never overwrite an unreadable note while changing the played flag.
    if (editing) throw error
    return
  }
  try {
    const saved = JSON.parse(raw ?? 'null')
    if (typeof saved?.played === 'boolean' && typeof saved.note === 'string') {
      return {
        played: saved.played as boolean,
        note: saved.note.slice(0, maxNote) as string,
        updatedAt: Number.isSafeInteger(saved.updatedAt) ? (saved.updatedAt as number) : 0,
      }
    }
  } catch {
    // Invalid optional notes don't invalidate a separate loop or bookmark.
  }
}

export function readEntry(account: string, score: Score): Entry | undefined {
  if (!score.owned) return
  const mark = readBookmark(bookmarkKey(account, score.id), score.pages)
  const loop = readPractice(practiceKey(account, score.id), score.durationMs)
  const plan = readPlan(planKey(account, score.id))
  if (!mark && !loop && !plan) return
  return {
    score,
    page: mark?.page,
    loop,
    note: plan?.note ?? '',
    played: plan?.played ?? false,
    updatedAt: Math.max(mark?.updatedAt ?? 0, loop?.updatedAt ?? 0, plan?.updatedAt ?? 0),
  }
}

// Never store the title, a signed URL, or any media or entitlement data.
export function updatePlan(account: string, id: string, change: Partial<Plan>) {
  const key = planKey(account, id)
  const current = readPlan(key, true)
  const played = change.played ?? current?.played ?? false
  const note = (change.note ?? current?.note ?? '').trim().slice(0, maxNote)
  localStorage.setItem(key, JSON.stringify({ played, note, updatedAt: Date.now() }))
  window.dispatchEvent(new Event(practiceChanged))
}

export function forget(account: string, id: string) {
  try {
    for (const key of keys) localStorage.removeItem(key(account, id))
  } finally {
    window.dispatchEvent(new Event(practiceChanged))
  }
}

export function useRevision(account: string) {
  const [revision, refresh] = useReducer((n) => n + 1, 0)
  useEffect(() => {
    function otherTab(event: StorageEvent) {
      if (!event.key || keys.some((key) => event.key?.startsWith(key(account, '')))) refresh()
    }
    window.addEventListener('storage', otherTab)
    window.addEventListener(practiceChanged, refresh)
    return () => {
      window.removeEventListener('storage', otherTab)
      window.removeEventListener(practiceChanged, refresh)
    }
  }, [account])
  return useMemo(() => ({ account, revision, refresh }), [account, revision])
}

function savedIds(account: string) {
  const prefixes = keys.map((key) => key(account, ''))
  const ids = new Set<string>()
  for (let n = 0; n < localStorage.length; n++) {
    const key = localStorage.key(n)
    if (!key) continue
    const prefix = prefixes.find((p) => key.startsWith(p))
    if (!prefix) continue
    const id = key.slice(prefix.length)
    if (/^[a-zA-Z0-9-]{1,128}$/.test(id)) ids.add(id)
  }
  return [...ids].sort().join(',')
}

async function resolve(account: string, selection: string, signal: AbortSignal) {
  const ids = selection.split(',')
  const config = { signal, headers: { 'X-Piano-Account': account } }
  const scores = new Map<string, Score>()
  for (let offset = 0; offset < ids.length; offset += 100) {
    const batch = ids.slice(offset, offset + 100)
    const { items } = await api<Schema['Catalog']>('/scores?limit=100&ids=' + batch.join(','), config)
    for (const score of items) scores.set(score.id, score)
  }
  // An older paid edition can leave the public catalog without leaving its
  // buyer's library. Never substitute a newer edition or a sibling level.
  if (account !== 'guest' && ids.some((id) => !scores.has(id))) {
    for (const score of await api<Score[]>('/library', config)) scores.set(score.id, score)
  }
  const owned = ids.map((id) => scores.get(id)).filter((s): s is Score => Boolean(s?.owned))
  return { owned, unavailable: ids.length - owned.length }
}

type Loaded = Awaited<ReturnType<typeof resolve>> & { account: string; selection: string }

export function useStudies(account: string) {
  const local = useRevision(account)
  const [attempt, restart] = useReducer((n) => n + 1, 0)
  const [loaded, setLoaded] = useState<Loaded>()
  const [failed, setFailed] = useState(false)
  // A changed loop, note or page only requires new metadata if IDs changed.
  const selection = useMemo(() => {
    try {
      return savedIds(local.account)
    } catch {
      return null
    }
  }, [local])
  useEffect(() => {
    setFailed(false)
    if (!selection) {
      setLoaded(undefined)
      return
    }
    const controller = new AbortController()
    const { signal } = controller
    resolve(account, selection, signal)
      .then((result) => {
        if (!signal.aborted) setLoaded({ ...result, account, selection })
      })
      .catch(() => {
        if (!signal.aborted) setFailed(true)
      })
    return () => controller.abort()
  }, [account, selection, attempt])

  // Keep the mounted rows (and text being edited) while resolving additions
  // from another tab. Removed entries disappear as soon as their keys do.
  const current = loaded?.account === account && selection ? loaded : undefined
  const entries = useMemo(() => {
    const list = (current?.owned ?? []).flatMap((score) => readEntry(local.account, score) ?? [])
    return list.sort((a, b) => b.updatedAt - a.updatedAt || a.score.title.localeCompare(b.score.title, 'ru'))
  }, [current, local])
  const problem =
    selection === null
      ? 'Браузер запретил доступ к сохранённым занятиям.'
      : failed
        ? 'Не удалось проверить доступ к нотам. Ваши занятия сохранены.'
        : ''
  return {
    entries,
    unavailable: current && current.selection === selection ? current.unavailable : 0,
    loading: !!selection && !current && !failed,
    problem,
    retry: () => {
      local.refresh()
      restart()
    },
  }
}
