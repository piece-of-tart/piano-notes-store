import { describe, expect, it } from 'vitest'
import { editionID, editionRef, type Entry } from '../shared/editorial'
import { bannerSlots, publication, draft, editions, move, publicLink, withEditions } from './editorial'
import { cropArea, imageError, original } from './media'

describe('Editorial changes', () => {
  const seller = 'bee4dc77-9a9c-4813-aa2f-9dea3d4c3074'

  it('distinguishes vendor UUIDs from numbered editions in a mixed selection', () => {
    const values = [seller, 37, 209]
    expect(values.map(editionID).map(editionRef)).toEqual(values)
    expect(editionID(seller)).toBe(seller)
    expect(editionID(37)).toBe('10000000-0000-4000-8000-000000000037')
  })

  it('keeps the recommended edition when reordering and replaces it on removal', () => {
    const first = withEditions(draft('composer', 5), [seller, 3])
    const reordered = withEditions(first, move(editions(first), 0, 1))
    expect(reordered.body).toMatchObject({ pick: seller, editions: [3, seller] })
    expect(withEditions(reordered, [3]).body).toMatchObject({ pick: 3, editions: [3] })
    expect(editions(first)).toEqual([seller, 3])
  })

  it('removes a deleted section reference without erasing specialized content', () => {
    const section = {
      text: ['Example'],
      heading: 'Title',
      edition: seller,
      listen: true,
      comparison: {
        edition: 17,
        question: 'Question',
        clips: [{ bars: '1–2', title: 'A', start: 0, end: 1800 }],
      },
    }
    const entry: Entry = {
      ...draft('article', 0),
      kind: 'article',
      body: {
        numbers: [seller, 17],
        sections: [section],
        alt: '',
        lead: '',
        listening: '',
        category: 'Кино',
        linkLabel: 'На слух',
      },
    }
    expect(withEditions(entry, [17]).body).toMatchObject({
      numbers: [17],
      sections: [{ ...section, edition: undefined, listen: undefined }],
    })
    expect(section.edition).toBe(seller)
    const prepared = publication({ ...entry, assetKind: 'illustration' })
    expect(prepared).not.toHaveProperty('assetKind')
    expect(prepared.body).toMatchObject({ sections: [section] })
    section.text = ['   ']
    expect(() => publication(entry)).toThrow('абзац')
    section.text = ['a'.repeat(8001)]
    expect(() => publication(entry)).toThrow('8000')
  })

  it('offers empty banner slots even without seed and retains previous artwork', () => {
    const slots = bannerSlots([])
    expect(slots.map((slot) => slot.slug)).toEqual(['gallery', 'landscape', 'practice'])
    const published = { ...slots[0], assetId: 1002, revision: 2 }
    expect(bannerSlots([published])).toEqual([published, ...slots.slice(1)])
    expect(slots.map(publicLink)).toEqual(['/', '/requests', '/practice'])
  })

  it.each([
    ['article', '/journal/sample'],
    ['composer', '/?composer=sample'],
    ['collection', '/?collection=sample'],
    ['cycle', '/?collection=sample'],
  ] as const)('builds a direct public link for %s', (kind, path) => {
    expect(publicLink({ ...draft(kind, 0), slug: 'sample' })).toBe(path)
  })
})

describe('Image upload', () => {
  it('limits file types and enforces the exact 12 MiB boundary', () => {
    const file = { type: 'image/webp', size: 12 * 1024 ** 2 }
    expect(imageError(file)).toBeUndefined()
    expect(imageError({ ...file, size: 0 })).toBeTruthy()
    expect(imageError({ ...file, size: file.size + 1 })).toBeTruthy()
    expect(imageError({ ...file, type: 'image/svg+xml' })).toBeTruthy()
  })

  it('uses the complete image by default, then zooms and pans to the last pixel', () => {
    expect(cropArea(901, 602, original)).toEqual({ x: 0, y: 0, w: 901, h: 602 })
    expect(cropArea(901, 602, { ratio: 1, zoom: 2, x: 100, y: 100 })).toEqual({
      x: 600,
      y: 301,
      w: 301,
      h: 301,
    })
    expect(cropArea(1, 1, { ratio: 3, zoom: 4, x: 0, y: 0 })).toEqual({ x: 0, y: 0, w: 1, h: 1 })
  })
})
