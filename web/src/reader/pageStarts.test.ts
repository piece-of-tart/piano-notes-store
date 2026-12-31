import { expect, it } from 'vitest'
import { demoId } from '../collections'
import { pageAt } from './pageCues'
import { guideData } from '../app/content'
const pageStarts = guideData.pageStarts

it.each(pageStarts)(
  'turns edition $number at the first attack and follows backward seeks',
  ({ number, startMs }) => {
    const score = { id: demoId(number), pages: 2 }
    expect([0, startMs - 1, startMs, startMs + 1, startMs - 1].map((t) => pageAt(score, t))).toEqual([
      1, 1, 2, 2, 1,
    ])
    expect(pageAt({ ...score, pages: 1 }, startMs)).toBeUndefined()
    expect(pageAt({ ...score, id: score.id + '-revision' }, startMs)).toBeUndefined()
  },
)
