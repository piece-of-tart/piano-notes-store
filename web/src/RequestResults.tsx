import { useId, useState } from 'react'
import { ArrowRight, BookOpen, CheckCircle2, ChevronDown, ChevronUp, Layers, Search } from 'lucide-react'
import { editionCredit, levels, price } from './shared'
import { matchLabels, matchSummary, type Edition, type Match } from './requestMatches'

const searchNote = 'При ручном поиске название пьесы появится в адресе страницы.'

export function MatchReport({ results }: { results: Map<string, Match> }) {
  const count = matchSummary(results)
  const search = count.none > 0 || [...results.values()].some((row) => row.total > row.editions.length)
  return (
    <div role="status" className="request-report">
      <strong>Проверено заявок · {results.size}</strong>
      <p>
        {!!count.exact && <span>В каталоге · {count.exact}</span>}
        {!!count.excerpt && <span>Фрагменты · {count.excerpt}</span>}
        {!!count.options && <span>Нужно сверить · {count.options}</span>}
        {!!count.none && <span>Без совпадений · {count.none}</span>}
      </p>
      {search && <small id="request-search-note">{searchNote}</small>}
    </div>
  )
}

type Actions = {
  go: (path: string) => void
  open: (id: string, button: HTMLButtonElement) => void
  remove: (button: HTMLButtonElement) => void
}

function EditionInfo({
  edition,
  number,
  open,
}: Pick<Actions, 'open'> & { edition: Edition; number?: number }) {
  const credit = editionCredit({ arranger: edition.arranger ?? '', excerpt: edition.excerpt })
  return (
    <div
      className="request-edition"
      role={number ? 'group' : undefined}
      aria-label={number ? 'Издание ' + number : undefined}
    >
      <div>
        {!!number && <strong dir="auto">{edition.composer}</strong>}
        {credit && <span dir="auto">{credit}</span>}
        <span>
          {!!number && levels[edition.level] + ' · '}
          {edition.pages} стр. · <b>{edition.price ? price(edition.price) : 'Бесплатно'}</b>
        </span>
      </div>
      <button
        className="link"
        type="button"
        data-score={edition.id}
        onClick={(event) => open(edition.id, event.currentTarget)}
      >
        Открыть ноты <ArrowRight size={16} aria-hidden />
      </button>
    </div>
  )
}

export function RequestResult({ row, open, go, remove }: Actions & { row: Match }) {
  const { status, editions, total } = row
  const [expanded, setExpanded] = useState(false)
  const id = useId()
  const exact = status === 'exact' || status === 'excerpt'
  const Icon = status === 'exact' ? CheckCircle2 : status === 'excerpt' ? BookOpen : Search
  return (
    <div className="request-result" data-match={status}>
      {status === 'options' ? (
        <button
          type="button"
          className="request-options"
          aria-expanded={expanded}
          aria-controls={id}
          onClick={() => setExpanded(!expanded)}
        >
          <Layers size={17} aria-hidden />
          {matchLabels.options}
          <span aria-hidden>{total}</span>
          {expanded ? <ChevronUp size={17} aria-hidden /> : <ChevronDown size={17} aria-hidden />}
        </button>
      ) : (
        <strong className="request-state">
          <Icon size={17} aria-hidden />
          {matchLabels[status]}
        </strong>
      )}
      {exact && <EditionInfo edition={editions[0]} open={open} />}
      {status === 'options' && (
        <div role="group" id={id} aria-label="Варианты изданий" hidden={!expanded}>
          {expanded && (
            <>
              <p>Совпало название. Сверьте автора, уровень и объём нот.</p>
              {editions.map((edition, index) => (
                <EditionInfo key={edition.id} edition={edition} number={index + 1} open={open} />
              ))}
              {total > editions.length && (
                <p>
                  Показаны {editions.length} из {total}.
                </p>
              )}
            </>
          )}
        </div>
      )}
      {(status === 'none' || (expanded && total > editions.length)) && (
        <button
          type="button"
          className="link request-search"
          aria-describedby="request-search-note"
          title={searchNote}
          onClick={() => go('/?' + new URLSearchParams({ q: row.request.title }))}
        >
          Искать по названию <ArrowRight size={16} aria-hidden />
        </button>
      )}
      {(exact || (status === 'options' && expanded)) && (
        <button type="button" className="link request-done" onClick={(event) => remove(event.currentTarget)}>
          Подходит, убрать заявку
        </button>
      )}
    </div>
  )
}
