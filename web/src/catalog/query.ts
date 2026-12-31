import { collections, demoId, type Collection } from '../collections'
import { profiles, type Profile } from '../composers/profiles'
import { cycles } from '../cycles'
import { isGenre, type Genre } from '../genres'
import { readKeys } from '../instrument/keyboard'
import type { LengthLimits } from '../length/LengthFilter'
import { readTonality } from '../tonality/keys'

export const prices = [0, 20000, 25000, 30000, 35000, 50000, 100000]
export const sorts: Record<string, string> = {
  popular: 'По популярности',
  new: 'Сначала новые',
  asc: 'Сначала дешевле',
  desc: 'Сначала дороже',
  duration: 'Сначала короткие',
}

function readLength(params: URLSearchParams): LengthLimits {
  const limits: LengthLimits = {}
  for (const name of ['maxPages', 'maxDuration'] as const) {
    const raw = params.get(name) ?? ''
    const max = name === 'maxPages' ? 500 : 900
    if (/^\d+$/.test(raw) && Number(raw) > 0 && Number(raw) <= max) limits[name] = Number(raw)
  }
  if (params.get('complete') === 'true') limits.complete = true
  return limits
}

export function parseFilters(mode: string, search: string) {
  const initial = new URLSearchParams(search)
  const grid = initial.get('view') !== 'list'
  const params = mode === '/' ? initial : new URLSearchParams()
  const collection = [...collections, ...cycles].find((item) => item.key === params.get('collection'))
  const profile = collection ? undefined : profiles.find((item) => item.key === params.get('composer'))
  const singlePage = !!(collection || profile)
  const level = params.get('level') ?? ''
  const tag = params.get('genre') ?? ''
  const genre: Genre | '' = isGenre(tag) ? tag : ''
  const secondary = params.get('withGenre') ?? ''
  const withGenre: Genre | '' = genre && secondary !== genre && isGenre(secondary) ? secondary : ''
  const maxPrice = params.get('maxPrice') ?? ''
  const sort = params.get('sort') ?? ''
  const page = params.get('page') ?? ''
  return {
    collection,
    profile,
    pageSize: collection?.editions.length ?? profile?.editions.length ?? 12,
    query: singlePage ? '' : (params.get('q') ?? '').slice(0, 200),
    page: !singlePage && /^[1-9][0-9]{0,5}$/.test(page) ? Number(page) : 1,
    sort: Object.hasOwn(sorts, sort) ? sort : collection ? 'selection' : 'popular',
    level: /^[123]$/.test(level) ? level : '',
    maxPrice: prices.some((n) => String(n) === maxPrice) ? maxPrice : '',
    arranged: params.get('arranged') === 'true',
    length: readLength(params),
    instrument: readKeys(params.get('keys')),
    tonality: readTonality(params),
    genre,
    withGenre,
    grid,
  }
}

type Filters = {
  q: string
  page: number
  pageSize: number
  sort: string
  maxPrice: string
  level: string
  arranged: boolean
  length: LengthLimits
  keys: string
  tonality: string
  genre: Genre | ''
  withGenre: Genre | ''
  collection?: Collection
  profile?: Profile
}

// Build the API and shareable filters together. Pagination defaults, exact
// edition IDs and facet switches only belong in the catalogue request.
export function encodeFilters(filters: Filters) {
  const {
    q,
    page,
    pageSize,
    sort,
    level,
    maxPrice,
    arranged,
    length,
    keys,
    tonality,
    genre,
    withGenre,
    collection,
    profile,
  } = filters
  const shared = {
    keys,
    tonality,
    composer: profile?.key ?? '',
    withGenre,
    maxPages: String(length.maxPages ?? ''),
    maxDuration: String(length.maxDuration ?? ''),
    complete: length.complete ? 'true' : '',
    arranged: arranged ? 'true' : '',
  }
  const params = new URLSearchParams({
    q,
    genre,
    level,
    maxPrice,
    sort,
    page: String(page),
    limit: String(pageSize),
    tonalityFacets: 'true',
  })
  if (genre) params.set('facets', 'true')
  for (const [key, value] of Object.entries(shared)) if (value) params.set(key, value)
  if (collection) params.set('ids', collection.editions.map(demoId).join(','))
  const defaultSort = collection ? 'selection' : 'popular'
  return {
    catalogQuery: params.toString(),
    share: {
      ...shared,
      q,
      genre,
      level,
      maxPrice,
      sort: sort === defaultSort ? '' : sort,
      page: page > 1 ? String(page) : '',
    },
  }
}

export function updateLink(href: string, mode: string, grid: boolean, share: Record<string, string>) {
  const url = new URL(href)
  if (url.pathname !== mode) return href
  const values = { view: grid ? '' : 'list', ...(mode === '/' ? share : {}) }
  for (const [name, value] of Object.entries(values)) {
    if (value) url.searchParams.set(name, value)
    else url.searchParams.delete(name)
  }
  return url.href
}
