import { useEffect, useState } from 'react'
import { api } from './api'

// Ignore answers to superseded searches. Poll only while the worker has
// outstanding images, and never overlap two requests for the same resource.
export function useResource<T>(path: string, poll?: (data: T) => boolean, account?: string) {
  const [result, setResult] = useState<{ path: string; account?: string; data?: T; error?: string }>()
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    if (!path) return
    const controller = new AbortController()
    const { signal } = controller
    let timer: number | undefined
    async function read() {
      try {
        const headers = account ? { 'X-Piano-Account': account } : undefined
        const data = await api<T>(path, { signal, cache: 'no-store', headers })
        if (signal.aborted) return
        setResult({ path, account, data })
        if (poll?.(data)) timer = window.setTimeout(() => void read(), 1500)
      } catch (e) {
        if (!signal.aborted) setResult({ path, account, error: (e as Error).message })
      }
    }
    void read()
    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [path, revision, poll, account])
  const current = result?.path === path && result.account === account ? result : undefined
  function refresh() {
    setResult(undefined)
    setRevision((n) => n + 1)
  }
  return { data: current?.data, error: current?.error, refresh }
}

export function useSearch() {
  const [query, setQuery] = useState('')
  const [value, setValue] = useState('')
  useEffect(() => {
    const timer = setTimeout(() => setValue(query.trim()), 250)
    return () => clearTimeout(timer)
  }, [query])
  return { query, setQuery, value }
}
