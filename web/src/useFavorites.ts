import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api, ApiError, type Schema, type Score, type User } from './shared'

const prefix = 'pianoforma.saved.'
const guestKey = prefix + 'guest'
type Change = Schema['FavoriteChange']
type Selection = {
  account: string
  items: Score[]
  busy: boolean
  error?: string
  notice?: string
  retryChange?: Change
}

function saved(key: string): string[] {
  try {
    const ids = JSON.parse(localStorage.getItem(key) || '[]')
    if (Array.isArray(ids))
      return [
        ...new Set<string>(ids.filter((id) => typeof id === 'string' && /^[a-zA-Z0-9-]{1,128}$/.test(id))),
      ]
  } catch {
    // Account favorites still work if storage is unavailable or malformed.
  }
  return []
}

async function sync(account: string, signal: AbortSignal, change?: Change) {
  function request(body?: Change) {
    return api<Score[]>('/favorites', {
      signal,
      method: body ? 'POST' : 'GET',
      headers: { 'X-Piano-Account': account, 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body),
    })
  }
  if (change) return { items: await request(change) }

  // Move the guest selection into this account's legacy key first. A failed
  // transfer can then be retried after logout without leaking to another user.
  const key = prefix + account
  const guest = saved(guestKey)
  const ids = [...new Set([...guest, ...saved(key)])]
  if (!ids.length) return { items: await request() }
  if (guest.length) {
    localStorage.setItem(key, JSON.stringify(ids))
    localStorage.removeItem(guestKey)
  }

  // The newest batch goes last. Retries never replace a second device's list.
  let items: Score[] = []
  for (let end = ids.length; end > 0; end -= 100) {
    items = await request({ action: 'import', scoreIds: ids.slice(Math.max(0, end - 100), end) })
  }
  signal.throwIfAborted()
  if (saved(key).every((id) => ids.includes(id))) localStorage.removeItem(key)
  const available = new Set(items.map((item) => item.id))
  const notice = ids.every((id) => available.has(id))
    ? 'Избранное из этого браузера сохранено в аккаунте.'
    : 'В аккаунт перенесены только доступные издания.'
  return { items, notice }
}

export function useFavorites(user: User | null, checking: boolean, path: string) {
  const account = user?.id
  const [guest, setGuest] = useState(() => saved(guestKey))
  const [guestError, setGuestError] = useState('')
  const [selection, setSelection] = useState<Selection>()
  const request = useRef<AbortController | null>(null)
  const view = selection?.account === account ? selection : undefined
  const busy = checking || Boolean(account && (!view || view.busy))

  const refresh = useCallback(
    (change?: Change, entering = false) => {
      if (!account || checking || request.current) return
      const controller = new AbortController()
      request.current = controller
      setSelection((prev) => ({
        account,
        busy: true,
        items: !entering && prev?.account === account ? prev.items : [],
      }))
      sync(account, controller.signal, change)
        .then((response) => {
          if (!controller.signal.aborted) setSelection({ account, busy: false, ...response })
        })
        .catch((cause) => {
          if (controller.signal.aborted) return
          const status = cause instanceof ApiError ? cause.status : 0
          const stale = status === 401 || status === 409
          setSelection((prev) => ({
            account,
            busy: false,
            items: !stale && prev?.account === account ? prev.items : [],
            error: stale
              ? 'Аккаунт изменился. Обновите страницу.'
              : status === 404
                ? 'Издание больше недоступно.'
                : 'Не удалось синхронизировать избранное.',
            retryChange: status === 404 || stale ? undefined : change,
          }))
        })
        .finally(() => {
          if (request.current === controller) request.current = null
        })
    },
    [account, checking],
  )

  useEffect(() => {
    if (checking) return
    if (account) {
      setGuest([])
      refresh()
    } else {
      setSelection(undefined)
      setGuest(saved(guestKey))
      setGuestError('')
    }
    return () => {
      request.current?.abort()
      request.current = null
    }
  }, [account, checking, refresh])

  useEffect(() => {
    if (path !== '/favorites' || !account || checking) return
    const reload = () => refresh()
    refresh(undefined, true)
    window.addEventListener('focus', reload)
    return () => window.removeEventListener('focus', reload)
  }, [account, checking, path, refresh])

  const notice = view?.notice ?? ''
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setSelection((prev) => prev && { ...prev, notice: '' }), 5000)
    return () => clearTimeout(timer)
  }, [notice])

  const likes = useMemo(
    () => (account ? (view?.items ?? []).map((s) => s.id) : guest),
    [account, view?.items, guest],
  )
  function saveGuest(updated: string[]) {
    setGuest(updated)
    try {
      localStorage.setItem(guestKey, JSON.stringify(updated))
      setGuestError('')
    } catch {
      setGuestError('Сохранить избранное в этом браузере не удалось.')
    }
  }
  function like(s: Score) {
    if (busy) return
    const removing = likes.includes(s.id)
    if (account) refresh({ action: removing ? 'remove' : 'add', scoreIds: [s.id] })
    else saveGuest(removing ? likes.filter((id) => id !== s.id) : [s.id, ...likes])
  }
  function retry() {
    if (account) refresh(view?.retryChange)
    else saveGuest(guest)
  }
  return {
    likes,
    like,
    keepAvailable(items: Score[]) {
      if (!account && !checking) {
        const available = new Set(items.map((item) => item.id))
        saveGuest(guest.filter((id) => available.has(id)))
      }
    },
    items: account ? (view?.items ?? []) : undefined,
    busy,
    error: account ? (view?.error ?? '') : guestError,
    notice,
    retry,
  }
}
