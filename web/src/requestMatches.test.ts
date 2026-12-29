import { expect, it } from 'vitest'
import {
  matchIndex,
  matchSummary,
  requestLimit,
  sameRequest,
  type Edition,
  type Match,
} from './requestMatches'

const request = { id: 'my-request', title: 'Пьеса', artist: 'Автор', level: 2 }
const edition: Edition = {
  id: 'score-1',
  title: request.title,
  composer: request.artist,
  level: 2,
  price: 0,
  pages: 1,
}
const exact: Match = { request, status: 'exact', editions: [edition], total: 1 }

it('recognises composed and decomposed ё in both fields and keeps literal titles distinct', () => {
  const piece = { title: 'Грёзы', artist: 'Пётр Чайковский', level: 2 }
  expect(sameRequest(piece, { ...piece, title: ' ГРЕ\u0308ЗЫ ', artist: 'Пе\u0308тр  Чайковский' })).toBe(
    true,
  )
  expect(sameRequest(piece, { ...piece, title: 'Грезы' })).toBe(false)
  expect(sameRequest(piece, { ...piece, level: 1 })).toBe(false)
  expect(sameRequest(piece, { ...piece, title: 'Грёзы II' })).toBe(false)
})

it('counts whole editions, excerpts, titles to verify and missing titles separately, in request order', () => {
  const snapshot = matchIndex([
    exact,
    {
      ...exact,
      request: { ...request, id: 'part' },
      status: 'excerpt',
      editions: [{ ...edition, excerpt: true }],
    },
    { ...exact, request: { ...request, id: 'level', level: 1 }, status: 'options' },
    { ...exact, request: { ...request, id: 'name', artist: '?' }, status: 'options' },
    { request: { ...request, id: 'absent' }, status: 'none', total: 0, editions: [] },
  ])
  expect([...snapshot.keys()]).toEqual(['my-request', 'part', 'level', 'name', 'absent'])
  expect(matchSummary(snapshot)).toEqual({ exact: 1, excerpt: 1, options: 2, none: 1 })
  expect(matchSummary(matchIndex([]))).toEqual({ exact: 0, excerpt: 0, options: 0, none: 0 })
})

it('counts requests, not editions, when the list and each selection reach their limits', () => {
  const rows: Match[] = Array.from({ length: requestLimit }, (_, n) => ({
    request: { ...request, id: 'request-' + n },
    status: 'options',
    total: 9,
    editions: Array.from({ length: 6 }, (_, i) => ({ ...edition, id: 'score-' + i, price: i * 100 })),
  }))
  const snapshot = matchIndex(rows)
  expect(matchSummary(snapshot).options).toBe(20)
  expect(snapshot.get('request-19')?.total).toBe(9)
  expect(snapshot.get('request-19')?.editions).toHaveLength(6)
  expect(() => matchIndex([...rows, exact])).toThrow()
})

it('treats ambiguous or truncated data as unavailable instead of offering a misleading score', () => {
  expect(() => matchIndex([exact, exact])).toThrow()
  const invalid: Match[] = [
    { ...exact, editions: [] },
    { ...exact, editions: [{ ...edition, id: 'bad?level=2' }] },
    { ...exact, editions: [{ ...edition, level: 3 }] },
    { ...exact, editions: [{ ...edition, excerpt: true }] },
    { ...exact, status: 'excerpt' },
    { ...exact, status: 'options', total: 2 },
    { ...exact, status: 'none' },
    { ...exact, status: 'options', total: 0, editions: [] },
    { ...exact, total: 2, editions: [edition, { ...edition, id: 'score-2' }] },
  ]
  for (const row of invalid) expect(() => matchIndex([row])).toThrow()
})
