import { useEffect, useState, type MouseEvent } from 'react'
import { ArrowRight, ChevronDown, Library } from 'lucide-react'
import { clock, Cover, publicEditions, type Score } from './shared'
import { demoId, type Collection } from './collections'
import { cycles, wtcPairs } from './cycles'
import { PlaySelection } from './Listening'
import type { Actions } from './app/actions'
import './cycleShelf.css'

type Go = (path: string) => void

const plural = new Intl.PluralRules('ru')
const movements = { one: 'часть', few: 'части', many: 'частей' }
const pieces = { one: 'пьеса', few: 'пьесы', many: 'пьес' }

const programs = cycles
  .map((cycle) => ({ cycle, editions: cycle.editions.map(demoId) }))
  .sort((a, b) => a.editions.length - b.editions.length)

const ids = programs.flatMap((p) => p.editions)
// Keep the initial recent-classics ordering for numbered editions. Stable
// sorting leaves cycles without a catalogue number in editorial order.
const latest = (c: Collection) => Math.max(...c.editions.map((n) => (typeof n === 'number' ? n : 0)))
const featuredFirst = [...cycles].sort((a, b) => latest(b) - latest(a))
const workId = (s: Score) => s.arrangements?.find((a) => a.original)?.id ?? s.id

export function commonCycle(items: Score[]) {
  // Prefer the prelude/fugue pair over the longer selection from the same book.
  if (!items.length) return
  return programs.find((program) =>
    items.every((s) => program.editions.includes(s.id) || program.editions.includes(workId(s))),
  )?.cycle
}

// Only a complete programme or a complete BWV pair overrides the page order.
export function inProgramOrder(cycle: Collection, items: Score[]) {
  const byEdition = new Map(items.map((s) => [s.id, s]))
  const byWork = new Map(items.map((s) => [workId(s), s]))
  const pair =
    cycle.key === 'wtc' && items.length === 2
      ? wtcPairs.find((p) => p.editions.every((n) => byWork.has(demoId(n))))
      : undefined
  const selection = pair ?? cycle
  if (selection.editions.length !== items.length) return
  const ordered = selection.editions.map((n) => byEdition.get(demoId(n)) ?? byWork.get(demoId(n)))
  if (ordered.every((s) => s !== undefined) && new Set(ordered).size === items.length) {
    return {
      items: ordered,
      title: selection.title,
      label: pair || cycle.key === 'bwv-849' ? 'Слушать обе части' : 'Слушать по порядку',
    }
  }
  return undefined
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
  const related = programs.filter(
    ({ cycle, editions }) => cycle.key !== current && (editions.includes(score.id) || editions.includes(id)),
  )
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
  program?: ReturnType<typeof inProgramOrder>
}) {
  return (
    <div className="cycle-match">
      <CycleLink cycle={cycle} go={go} />
      {program && <PlaySelection actions={actions} {...program} />}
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
    void publicEditions(ids, signal)
      .then((items) => {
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
          const words = c.movements ? movements : pieces
          const count = plural.select(selections.length)
          const unit = words[count === 'one' || count === 'few' ? count : 'many']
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
