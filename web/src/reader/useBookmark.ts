import { useEffect, useState } from 'react'
import { practiceChanged } from '../player/practice'

export const bookmarkKey = (userId: string, id: string) => 'pianoforma.bookmark.' + userId + '.' + id

export function readBookmark(key: string, count: number) {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return
    // Earlier versions stored just a page number. Leave old marks intact
    // until the reader explicitly moves or removes them.
    const saved = JSON.parse(raw)
    const page = typeof saved === 'number' && String(saved) === raw ? saved : saved?.page
    if (!Number.isSafeInteger(page) || page <= 0 || page > count) return
    const updatedAt = Number.isSafeInteger(saved.updatedAt) ? saved.updatedAt : 0
    return { page: page as number, updatedAt: updatedAt as number }
  } catch {
    // The open reader also works without persistent browser storage.
  }
  return undefined
}

export function useBookmark(key: string, page: number, count: number) {
  const [stored, setStored] = useState(() => readBookmark(key, count)?.page)
  const [notice, setNotice] = useState('')
  const saved = stored && stored <= count ? stored : undefined
  const marked = saved === page

  useEffect(() => {
    function sync(event: StorageEvent) {
      if (!event.key || event.key === key) setStored(readBookmark(key, count)?.page)
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [key, count])

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(''), 3500)
    return () => window.clearTimeout(timer)
  }, [notice])

  function toggle() {
    const next = marked ? undefined : page
    setStored(next)
    try {
      if (next) localStorage.setItem(key, JSON.stringify({ page: next, updatedAt: Date.now() }))
      else localStorage.removeItem(key)
      window.dispatchEvent(new Event(practiceChanged))
      setNotice('')
    } catch {
      setNotice(next ? 'Закладка действует до закрытия нот.' : 'Закладка снята только до закрытия нот.')
    }
  }

  return { saved, marked, toggle, notice }
}
