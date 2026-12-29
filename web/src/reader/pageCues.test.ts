import { expect, it } from 'vitest'
import { demoId } from '../collections'
import { stories } from '../journal/articles'
import { entriesOnPage, pageAt } from './pageCues'

it('turns at the printed bar boundaries including accelerations and backward seeks', () => {
  const grieg = { id: demoId(103), pages: 4 }
  expect([0, 62499, 62500, 115832, 115833, 163832, 163833, 190000, 0].map((t) => pageAt(grieg, t))).toEqual([
    1, 1, 2, 2, 3, 3, 4, 4, 1,
  ])
  const dreaming = { id: demoId(19), pages: 2 }
  expect(pageAt(dreaming, 84235)).toBe(1)
  expect(entriesOnPage(dreaming, 2)).toEqual([84236])
  const rag = { id: demoId(105), pages: 2 }
  expect(pageAt(rag, 37499)).toBe(1)
  expect(pageAt(rag, 37500)).toBe(2)
  expect(pageAt({ ...grieg, pages: 3 }, 100000)).toBeUndefined()
  expect(pageAt({ ...grieg, id: demoId(18) }, 100000)).toBeUndefined()
})

it('locates both four-bar excerpts in the annotated edition', () => {
  const example = stories.find((s) => s.slug === 'grieg')!.sections.find((s) => s.comparison)!.comparison!
  const grieg = { id: demoId(example.edition), pages: 4 }
  expect(example.clips.map((c) => pageAt(grieg, c.start))).toEqual([2, 3])
  for (const [i, c] of example.clips.entries()) {
    expect(c.end - c.start).toBe(Math.round((16 * 60000) / [108, 120][i]))
  }
})

it('follows unfolded repeats and starts a manual jump at the first visit', () => {
  const rag = { id: demoId(120), pages: 4 }
  expect([19199, 19200, 24000, 38400, 81600, 111600, 120000, 130800].map((t) => pageAt(rag, t))).toEqual([
    1, 2, 1, 2, 3, 4, 3, 4,
  ])
  expect(entriesOnPage(rag, 3)).toEqual([81600, 120000])
  const sonata = { id: demoId(121), pages: 16 }
  expect([274924, 274925, 449880, 450603, 455664, 479519, 0].map((t) => pageAt(sonata, t))).toEqual([
    14, 6, 15, 14, 15, 16, 1,
  ])
  expect(entriesOnPage(sonata, 6)).toEqual([97612, 274925])
  expect(entriesOnPage(sonata, 14)).toEqual([267761, 437910, 450603])
  expect(entriesOnPage(sonata, 17)).toEqual([])
  expect(entriesOnPage({ ...sonata, pages: 15 }, 1)).toEqual([])
  expect(entriesOnPage({ id: demoId(122), pages: 4 }, 4)).toEqual([61071])
})
