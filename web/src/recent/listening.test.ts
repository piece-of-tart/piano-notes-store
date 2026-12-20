import { afterEach, expect, it, vi } from 'vitest'
import { decodeList, historyKey, readList, rememberPlay, saveList } from './listening'

afterEach(() => vi.unstubAllGlobals())

it('accepts a bounded list of exact edition IDs only', () => {
  expect(decodeList(null)).toEqual({ ids: [], paused: false })
  expect(decodeList('{oops').ids).toEqual([])
  expect(decodeList('{"ids": [null, 1, "x", "x", "a,b", "a&", "", "y-2"], "paused":"true"}')).toEqual({
    ids: ['x', 'y-2'],
    paused: false,
  })
  const ids = Array.from({ length: 13 }, (_, n) => 'music-' + n)
  expect(decodeList(JSON.stringify({ ids })).ids).toEqual(ids.slice(0, 12))
})

it('deduplicates across visits, stores at most 12 and separates users from guests', () => {
  const values = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key),
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  })
  const guest = historyKey()
  const member = historyKey('member-1')
  for (let i = 1; i <= 13; i++) rememberPlay(guest, 'p' + i)
  rememberPlay(guest, 'p3')
  expect(readList(guest).ids).toEqual([
    'p3',
    'p13',
    'p12',
    'p11',
    'p10',
    'p9',
    'p8',
    'p7',
    'p6',
    'p5',
    'p4',
    'p2',
  ])
  rememberPlay(member, 'p18')
  saveList(member, { ...readList(member), paused: true })
  rememberPlay(member, 'p3')
  expect(JSON.parse(values.get(member)!)).toEqual({ ids: ['p18'], paused: true })
  saveList(guest, { ids: [], paused: false })
  expect(values.has(guest)).toBe(false)
  expect(readList(member).ids).toEqual(['p18'])
})

it('keeps listening usable when storage is disabled', () => {
  const key = historyKey('blocked')
  vi.stubGlobal('localStorage', {
    getItem() {
      throw Error()
    },
  })
  rememberPlay(key, 'a')
  expect(readList(key)).toEqual({ ids: ['a'], paused: false, temporary: true })
  saveList(key, { paused: true, ids: [] })
  rememberPlay(key, 'b')
  expect(readList(key).ids).toEqual([])
})
