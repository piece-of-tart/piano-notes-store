import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import classics from '../../internal/media/classical/catalog.json'
import versions from '../../internal/media/arrangements/catalog.json'
import { demoId } from './collections'
import { EditionSource } from './EditionSource'

function render(s: { number: number; title: string; composer: string }) {
  return renderToStaticMarkup(<EditionSource score={{ ...s, id: demoId(s.number) }} browse={() => {}} />)
}

it('links each original to its source and describes derived editions separately', () => {
  for (const entry of classics) {
    const html = render(entry)
    expect(html).toContain('Источник нот')
    expect(html).toContain('piece-info.cgi?id=' + entry.mutopia + '"')
    expect(html.includes('Каталог BWV на IMSLP')).toBe([123, 124, 126].includes(entry.number))
    expect(html.includes('История двух менуэтов')).toBe([106, 107].includes(entry.number))
  }
  for (const entry of versions) {
    const base = classics.find((s) => s.number === entry.base)!
    const html = render(entry)
    expect(html).toContain('Основа переложения')
    expect(html).toContain('piece-info.cgi?id=' + base.mutopia + '"')
    expect(html).not.toContain('PDF и MIDI')
  }
})

it('never assigns a source by title alone or to a mismatched edition', () => {
  expect(render({ ...classics[0], number: 999 })).toBe('')
  expect(render({ ...classics[0], composer: 'Другой автор' })).toBe('')
  expect(render({ ...classics[0], title: 'Другое издание' })).toBe('')
})
