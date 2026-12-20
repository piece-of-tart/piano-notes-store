import { ArrowRight, Newspaper } from 'lucide-react'
import type { Score } from '../shared'
import { Link } from './JournalShelf'
import { storiesForScore } from './previews'
import './scoreStories.css'

export function ScoreStories({ score, browse }: { score: Score; browse: (path: string) => void }) {
  const stories = storiesForScore(score.id, location.pathname)
  if (!stories.length) return null
  return (
    <section className="score-stories" aria-label="В журнале">
      <h3>
        <Newspaper size={17} aria-hidden /> В журнале
      </h3>
      {stories.map(({ slug, title, linkLabel }) => (
        <div className="score-story" key={slug}>
          <small>{linkLabel}</small>
          <Link path={'/journal/' + slug} go={browse}>
            {title}
            <ArrowRight size={17} aria-hidden />
          </Link>
        </div>
      ))}
    </section>
  )
}
