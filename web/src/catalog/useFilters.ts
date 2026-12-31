import { useEffect, useMemo, useState } from 'react'
import { keyCode } from '../instrument/keyboard'
import { encodeFilters, parseFilters, updateLink } from './query'

type Values = ReturnType<typeof parseFilters>
type Change = Partial<Omit<Values, 'query' | 'profile' | 'collection' | 'pageSize' | 'grid' | 'page'>>

export function useFilters(mode: string) {
  const [values, setValues] = useState(() => parseFilters(mode, location.search))
  const [query, setQuery] = useState(values.query)
  const { instrument, grid, length } = values
  const keys = instrument ? keyCode(instrument) : ''
  const q = values.query.trim()
  const { catalogQuery, share } = useMemo(() => encodeFilters({ ...values, q, keys }), [values, q, keys])

  // Keep the search and page in the history entry under a score dialog.
  useEffect(() => {
    const href = updateLink(location.href, mode, grid, share)
    if (href !== location.href) history.replaceState(history.state, '', href)
  }, [mode, grid, share])

  // A pending search must not undo changes made to other filters while typing.
  useEffect(() => {
    if (query.trim() === q) return
    const timer = setTimeout(() => {
      setValues((current) => ({ ...current, page: 1, query: query.trim() }))
    }, 260)
    return () => clearTimeout(timer)
  }, [query, q])

  function change(patch: Change, search?: string) {
    if (search !== undefined) setQuery(search)
    setValues((current) => ({ ...current, ...patch, query: search ?? current.query, page: 1 }))
  }
  function clear(keepQuery = false) {
    change(
      {
        genre: '',
        withGenre: '',
        length: {},
        tonality: '',
        arranged: false,
        instrument: undefined,
        level: '',
        maxPrice: '',
      },
      keepQuery ? q : '',
    )
  }
  const hasLength = Boolean(length.maxPages || length.maxDuration || length.complete)
  const filtered = Boolean(
    values.arranged ||
    values.genre ||
    values.level ||
    values.maxPrice ||
    keys ||
    values.tonality ||
    hasLength,
  )
  return {
    ...values,
    query,
    q,
    keys,
    hasLength,
    filtered,
    catalogQuery,
    change,
    clear,
    setQuery,
    setPage: (page: number) => setValues((current) => ({ ...current, page })),
    setGrid: (grid: boolean) => setValues((current) => ({ ...current, grid })),
  }
}

export type Filters = ReturnType<typeof useFilters>
