import { useEffect, useState, type MouseEvent } from 'react'
import { ArrowRight, ChevronDown, Library } from 'lucide-react'
import { api, clock, Cover, type Schema, type Score } from './shared'
import { demoId, type Collection } from './collections'
import { cycles } from './cycles'
import { PlaySelection } from './Listening'
import type { Actions } from './Catalog'
import './cycleShelf.css'

type Go = (path: string) => void

const ids = [...new Set(cycles.flatMap((c) => c.editions.map(demoId)))]
const programs = cycles
  .map((cycle) => ({ cycle, editions: cycle.editions.map(demoId) }))
  .sort((a, b) => a.editions.length - b.editions.length)

const featuredKeys = ['dance-steps', 'first-minuets', 'sonata-finales', 'joplin-rags']
const featuredFirst = [
  ...featuredKeys.flatMap((key) => cycles.filter((c) => c.key === key)),
  ...cycles.filter((c) => !featuredKeys.includes(c.key)),
]
const workId = (s: Score) => s.arrangements?.find((a) => a.original)?.id ?? s.id

export function commonCycle(items: Score[]) {
  // Prefer the prelude/fugue pair over the longer selection from the same book.
  if (!items.length) return
  const workIds = items.map(workId)
  return programs.find((program) => workIds.every((id) => program.editions.includes(id)))?.cycle
}

// A filtered subset keeps the user's sort order and normal page queue.
export function inProgramOrder(cycle: Collection, items: Score[]) {
  if (cycle.editions.length !== items.length) return
  const byWork = new Map(items.map((s) => [workId(s), s]))
  const ordered = cycle.editions.map((n) => byWork.get(demoId(n)))
  if (ordered.every((s) => s !== undefined)) return ordered
}

function open(event: MouseEvent<HTMLAnchorElement>, go: Go) {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return
  event.preventDefault()
  go(event.currentTarget.getAttribute('href')!)
}

function CycleLink({ cycle, go }: { cycle: Collection; go: Go }) {
  return (
    <a className="cycle-link" href={'/?collection=' + cycle.key} onClick={(event) => open(event, go)}>
      <Library size={19} />
      <span>
        <small>{cycle.caption}</small>
        {cycle.title}
      </span>
      <ArrowRight size={17} />
    </a>
  )
}

// A finale can lead both to its complete sonata and to a listening program.
// Skip the collection the reader just came from.
export function EditionCycles({ score, go }: { score: Score; go: Go }) {
  const current = new URLSearchParams(location.search).get('collection')
  const id = workId(score)
  const related = programs.filter(({ cycle, editions }) => cycle.key !== current && editions.includes(id))
  if (!related.length) return null
  return (
    <div className="edition-cycles" role="navigation" aria-label="В сборниках">
      {related.map(({ cycle }) => (
        <CycleLink key={cycle.key} cycle={cycle} go={go} />
      ))}
    </div>
  )
}

// Play exactly the editions returned by this search, even if a level filter
// selected a different version. The link opens the original editions.
export function CycleMatch({
  cycle,
  actions,
  go,
  program,
}: {
  cycle: Collection
  actions: Actions
  go: Go
  program?: Score[]
}) {
  return (
    <div className="cycle-match">
      <CycleLink cycle={cycle} go={go} />
      {program && (
        <PlaySelection
          actions={actions}
          items={program}
          title={cycle.title}
          label={cycle.key === 'bwv-849' ? 'Слушать обе части' : 'Слушать по порядку'}
        />
      )}
    </div>
  )
}

export function CycleShelf({ go, featured = false }: { go: Go; featured?: boolean }) {
  const [scores, setScores] = useState<Map<string, Score>>()
  const [expanded, show] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    // Resolve only the public summaries. Do not list incomplete or retired sets.
    void api<Schema['Catalog']>('/scores?limit=100&ids=' + ids.join(','), { signal })
      .then(({ items }) => {
        if (!signal.aborted) setScores(new Map(items.map((s) => [s.id, s])))
      })
      .catch(() => {
        /* An optional shelf must not hide search results. */
      })
    return () => controller.abort()
  }, [])
  if (!scores) return null
  const available = (featured ? featuredFirst : cycles).filter((c) =>
    c.editions.every((n) => {
      const score = scores.get(demoId(n))
      return score && (!featured || score.price === 0)
    }),
  )
  if (!available.length) return null
  const heading = featured ? 'Новое в классике' : 'Циклы и сборники'
  return (
    <section className={'wrap cycle-shelf' + (featured ? ' featured-cycles' : '')} aria-label={heading}>
      <div className="cycle-heading">
        <h2>{heading}</h2>
        {available.length > 4 && (
          <button className="link" aria-expanded={expanded} onClick={() => show(!expanded)}>
            {expanded ? 'Свернуть' : 'Все сборники · ' + available.length} <ChevronDown size={16} />
          </button>
        )}
      </div>
      <div className="cycle-grid">
        {available.slice(0, expanded ? undefined : 4).map((c) => {
          const selections = c.editions.map((n) => scores.get(demoId(n))!)
          const duration = selections.reduce((sum, s) => sum + (s.owned ? s.durationMs : s.previewMs), 0)
          const unit =
            selections.length < 5 ? (c.movements ? 'части' : 'пьесы') : c.movements ? 'частей' : 'пьес'
          return (
            <a key={c.key} href={'/?collection=' + c.key} onClick={(event) => open(event, go)}>
              <div className="cycle-cover">
                <Cover n={c.cover} />
                <span>
                  {selections.length} {unit} · {clock(duration)}
                </span>
              </div>
              <small>{c.caption}</small>
              <b>{c.title}</b>
            </a>
          )
        })}
      </div>
    </section>
  )
}
