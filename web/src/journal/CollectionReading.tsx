import { useMemo } from 'react'
import { ArrowRight, BookOpen } from 'lucide-react'
import { demoId } from '../collections'
import type { Score } from '../shared'
import { Link } from './JournalShelf'
import { headlines } from './previews'
import './collectionReading.css'

// The index is already in the storefront. Keep the articles behind the journal route.
const lessons = headlines
  .filter((story) => story.linkLabel === 'Практика')
  .map(({ slug, title, numbers }) => ({ slug, title, ids: new Set(numbers.map(demoId)) }))

function recommendation(items: Score[]) {
  // The reader can open these exact editions. A related arrangement or a
  // similarly titled work does not qualify, even if it is in the same family.
  const editions = new Map(items.map((item) => [item.id, item]))
  const playable = [...editions.values()].filter(
    (item) => item.state === 'published' && item.owned && item.price === 0,
  )
  if (!playable.length) return

  // Prefer the closest match. Equal counts retain the journal's editorial order.
  const [best] = lessons
    .map((story) => ({ story, matches: playable.filter((item) => story.ids.has(item.id)) }))
    .sort((a, b) => b.matches.length - a.matches.length)
  if (!best?.matches.length) return
  const n = best.matches.length
  const subject = n === 1 ? '«' + best.matches[0].title + '»' : n + ' из ' + editions.size + ' пьес'
  return { slug: best.story.slug, title: best.story.title, subject }
}

export function CollectionReading({ items, go }: { items: Score[]; go: (path: string) => void }) {
  const reading = useMemo(() => recommendation(items), [items])
  if (!reading) return null
  return (
    <Link path={'/journal/' + reading.slug} go={go} className="collection-reading">
      <BookOpen size={17} aria-hidden />
      <span>
        <small>Разбор в журнале · {reading.subject}</small>
        <strong>{reading.title}</strong>
      </span>
      <ArrowRight size={16} aria-hidden />
    </Link>
  )
}
