import { ArrowUpRight } from 'lucide-react'
import { classics, entries, arrangements as versions } from './app/content'
import type { Score } from './shared'
import { demoId } from './collections'

// Resolve only the exact attributed edition. A title, cover, or even a related
// work is insufficient to identify a seller's score as public domain.
const originals = new Map(classics.map((s) => [demoId(s.number), s]))
const bases = new Map(versions.map((s) => [demoId(s.number), demoId(s.base)]))

export function EditionSource({
  score,
  browse,
}: {
  score: Pick<Score, 'id' | 'title' | 'composer'>
  browse: (path: string) => void
}) {
  const base = bases.get(score.id)
  const entry = originals.get(base ?? score.id)
  if (!entry?.mutopia || entry.composer !== score.composer || entry.title !== score.title) return null
  return (
    <details className="edition-source">
      <summary>
        {base ? 'Основа переложения' : 'Источник нот'} · Mutopia № {entry.mutopia}
      </summary>
      <p>{entry.source}</p>
      <a
        href={'https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=' + entry.mutopia}
        target="_blank"
        rel="noopener noreferrer"
      >
        {base ? 'Исходная партитура' : 'PDF и MIDI'} · Public Domain{' '}
        <ArrowUpRight aria-hidden="true" size={16} />
      </a>
      {entry.mutopia === 804 && (
        <p>Три исходных MIDI соединены в порядке частей сонатины. Между частями оставлен один такт тишины.</p>
      )}
      {[123, 124, 126].includes(entry.number) && (
        <>
          <p>
            В PDF указан И. С. Бах. Пьеса сохранилась в тетради Анны Магдалены Бах, но авторство Баха не
            подтверждено.
          </p>
          <a
            href="https://imslp.org/wiki/List_of_works_by_Johann_Sebastian_Bach"
            target="_blank"
            rel="noopener noreferrer"
          >
            Каталог BWV на IMSLP <ArrowUpRight aria-hidden="true" size={16} />
          </a>
        </>
      )}
      {(entry.number === 106 || entry.number === 107) && (
        <>
          <p>
            В нотах стоит имя И. С. Баха. Менуэт сохранился в тетради Анны Магдалены Бах, а его автором
            сегодня считают Кристиана Петцольда.
          </p>
          {entries.some((e) => e.kind === 'article' && e.slug === 'petzold') && (
            <a
              href="/journal/petzold"
              onClick={(event) => {
                if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0)
                  return
                event.preventDefault()
                browse('/journal/petzold')
              }}
            >
              История двух менуэтов
            </a>
          )}
        </>
      )}
    </details>
  )
}
