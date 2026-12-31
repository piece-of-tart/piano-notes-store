import { afterEach, describe, expect, it } from 'vitest'
import { content } from '../../test-support/seed'
import { arrangements, classics, entries, guideData, installContent, type Content } from './content'
import { bannerImage } from '../shared/editorial'
import { emptyGuideData } from './guides'

describe('Editorial startup', () => {
  afterEach(() => installContent(content))

  it('accepts a storefront without a teaching pack or published entries', () => {
    installContent({ items: [], classics: [], arrangements: [] })
    expect(entries).toEqual([])
    expect(classics).toEqual([])
    expect(arrangements).toEqual([])
    expect(guideData).toEqual(emptyGuideData)
  })

  it('excludes archived material from public indexes and banner styles', () => {
    const active = content.items[0]
    const banner = content.items.find((item) => item.kind === 'banner')!
    installContent({ ...content, items: [active, { ...banner, archived: true }] })
    expect(entries).toEqual([active])
    expect(guideData).toEqual(content.guideData)
  })

  it('uses the practice illustration when published and requests no missing image for old snapshots', () => {
    const practice = content.items.find((item) => item.kind === 'banner' && item.slug === 'practice')!
    expect(bannerImage(content.items, 'practice')).toBe(22)
    expect(bannerImage([{ ...practice, assetId: 1001 }], 'practice')).toBe(1001)
    expect(bannerImage([{ ...practice, archived: true }], 'practice')).toBeUndefined()
    expect(
      bannerImage(
        content.items.filter((item) => item !== practice),
        'practice',
      ),
    ).toBeUndefined()
  })

  it.each([
    { items: [{ ...content.items[0], kind: 'composer', body: { Editions: [] } }] },
    { guideData: { lessonCues: {} } },
    { arrangements: [{}] },
  ])('rejects malformed indexes before replacing a usable snapshot', (override) => {
    const previous = entries
    expect(() => installContent({ ...content, ...override } as Content)).toThrow()
    expect(entries).toBe(previous)
  })
})
