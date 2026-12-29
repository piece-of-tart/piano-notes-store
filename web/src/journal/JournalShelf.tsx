import type { ReactNode } from 'react'
import { ArrowRight } from 'lucide-react'
import { Cover } from '../shared'
import type { Story } from './articles'
import { featured } from './previews'
import './journal.css'

export type Go = (path: string) => void
type Teaser = (typeof featured)[number]

export function Link({
  path,
  go,
  children,
  className,
}: {
  path: string
  go: Go
  children: ReactNode
  className?: string
}) {
  return (
    <a
      className={className}
      href={path}
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return
        event.preventDefault()
        go(path)
      }}
    >
      {children}
    </a>
  )
}
export function Print({ story: s }: { story: Story | Teaser }) {
  if (typeof s.art === 'number') {
    return (
      <span className="story-print story-plate" role="img" aria-label={s.alt}>
        <Cover n={s.art} />
      </span>
    )
  }
  return (
    <img width={1200} height={800} className="story-print" src={'/journal/' + s.art + '.webp'} alt={s.alt} />
  )
}
export function Kicker({ story: s }: { story: Story | Teaser }) {
  if (s.slug === 'childrens-album')
    return (
      <span className="story-kicker">
        <strong>{s.category}</strong> · Чайковский
      </span>
    )
  if (s.slug === 'door')
    return (
      <span className="story-kicker">
        <strong>Кино</strong> · Сравнение на слух
      </span>
    )
  const minutes =
    'sections' in s
      ? Math.ceil(
          [s.lead, ...s.sections.flatMap((section) => section.text)].join(' ').split(/\s+/).length / 165,
        )
      : s.minutes
  return (
    <span className="story-kicker">
      <strong>{s.category}</strong>
      <span>·</span> {minutes} мин чтения
    </span>
  )
}
export function StoryCard({ story: s, go, lead = false }: { story: Story | Teaser; go: Go; lead?: boolean }) {
  return (
    <Link path={'/journal/' + s.slug} go={go} className={lead ? 'story-lead' : 'story-card'}>
      <Print story={s} />
      <div>
        <Kicker story={s} />
        <h2>{s.title}</h2>
        <p>{s.lead}</p>
        {lead && (
          <span className="story-more">
            {s.slug === 'door' ? 'Выбрать музыку к кадру' : 'Читать статью'} <ArrowRight size={18} />
          </span>
        )}
      </div>
    </Link>
  )
}
export function JournalShelf({ go }: { go: Go }) {
  return (
    <section className="wrap journal-shelf" aria-label="Из журнала">
      <div className="story-header">
        <h2>Из журнала</h2>
        <Link path="/journal" go={go}>
          Все статьи <ArrowRight size={17} />
        </Link>
      </div>
      <div className="story-grid">
        {featured.map((s) => (
          <StoryCard key={s.slug} story={s} go={go} />
        ))}
      </div>
    </section>
  )
}
