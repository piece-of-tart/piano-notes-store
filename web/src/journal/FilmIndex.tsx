import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, BookOpen, Film, Search, X } from 'lucide-react'
import type { Actions } from '../app/actions'
import { demoId } from '../collections'
import { PlaySelection } from '../Listening'
import { PlayButton } from '../Playback'
import { api, clock, Cover, levels, type Schema, type Score } from '../shared'
import { filmEditions, films, findFilms } from './films'
import './films.css'

const selection = new URLSearchParams({
  ids: [...filmEditions.keys()].join(','),
  limit: String(filmEditions.size),
  maxPrice: '0',
  sort: 'selection',
})

function FilmPiece({ score, actions, single }: { score: Score; actions: Actions; single: boolean }) {
  return (
    <>
      <PlayButton s={score} p={actions.p} />
      <button
        type="button"
        className="film-open"
        aria-label={'Открыть ноты — ' + score.title}
        onClick={() => actions.open(score)}
      >
        <Cover n={score.cover} />
        <span>
          <b>{score.title}</b>
          <small>
            {score.composer} · {levels[score.level]} · {clock(score.durationMs)}
          </small>
          {single && <small>Фортепианная версия из каталога</small>}
        </span>
        <strong>
          <BookOpen size={17} aria-hidden /> <span>Открыть ноты</span>
        </strong>
      </button>
    </>
  )
}

export function FilmIndex({ actions }: { actions: Actions }) {
  const [picked, choose] = useState(films[0])
  const [query, search] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const [response, receive] = useState<{ account: string; items: Score[] | null }>()
  const [attempt, retry] = useState(0)
  const account = actions.p.userId ?? 'guest'
  const items = response?.account === account ? response.items : undefined
  useEffect(() => {
    const request = new AbortController()
    const { signal } = request
    api<Schema['Catalog']>('/scores?' + selection, { signal, headers: { 'X-Piano-Account': account } })
      .then(({ items }) => {
        if (!signal.aborted) receive({ account, items })
      })
      .catch(() => {
        if (!signal.aborted) receive({ account, items: null })
      })
    return () => request.abort()
  }, [account, attempt])

  const results = findFilms(query)
  const match = results.find((result) => result.film === picked) ?? results[0]
  const film = match?.film
  const numbers = match?.editions ?? []
  const other = numbers.length === 1 && films.find((f) => f !== film && f.editions.includes(numbers[0]))
  const rows = numbers.map((number) => {
    const id = demoId(number)
    const edition = filmEditions.get(id)
    const score = items?.find(
      (s) =>
        s.id === id &&
        s.title === edition?.title &&
        s.composer === edition.composer &&
        s.owned &&
        s.price === 0 &&
        s.state === 'published',
    )
    return { id, title: edition?.title, score }
  })
  const playable = rows.flatMap(({ score }) => score ?? [])

  function clear() {
    if (film) choose(film)
    search('')
    input.current?.focus({ preventScroll: true })
  }

  return (
    <section id="films" aria-label="Где я это слышал?" className="film-index" tabIndex={-1}>
      <div className="film-heading">
        <h2>
          <Film aria-hidden /> Где я это слышал?
        </h2>
        <div className="film-search" role="search">
          <Search size={18} aria-hidden />
          <input
            ref={input}
            type="search"
            aria-label="Поиск фильма, пьесы или композитора"
            placeholder="Фильм, пьеса или композитор"
            value={query}
            maxLength={100}
            onChange={(e) => search(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && query) {
                e.preventDefault()
                clear()
              }
            }}
          />
          {query && (
            <button className="icon" aria-label="Очистить поиск фильма" type="button" onClick={clear}>
              <X />
            </button>
          )}
        </div>
      </div>
      {film ? (
        <div className="film-layout">
          <div className="film-list" role="radiogroup" aria-label="Выберите фильм">
            {results.map(({ film: f }) => (
              <label key={f.original}>
                <input type="radio" name="film" checked={film === f} onChange={() => choose(f)} />
                <span>{f.title}</span>
                <small>{f.year}</small>
              </label>
            ))}
          </div>
          <select
            className="field film-select"
            aria-label="Выберите фильм"
            value={film.original}
            onChange={(e) => choose(films.find((f) => f.original === e.target.value)!)}
          >
            {results.map(({ film: f }) => (
              <option key={f.original} value={f.original}>
                {f.title}
              </option>
            ))}
          </select>
          <div className="film-ticket">
            <div className="film-note">
              <span>
                {film.original} · {film.year}
              </span>
              <h3 aria-live="polite">{film.title}</h3>
              <p>{film.note}</p>
              <div className="film-links">
                <a href={film.url} target="_blank" rel="noopener noreferrer">
                  {film.source} <ArrowUpRight size={15} aria-hidden />
                </a>
                {other && (
                  <button
                    type="button"
                    onClick={() => {
                      search('')
                      choose(other)
                    }}
                  >
                    Та же пьеса · «{other.title}»
                  </button>
                )}
                {numbers.length < film.editions.length && (
                  <button type="button" onClick={clear}>
                    Все пьесы из фильма
                  </button>
                )}
              </div>
            </div>
            {!items ? (
              <div className="film-edition" role="status">
                {items === null ? (
                  <>
                    Ноты не загрузились.
                    <button
                      type="button"
                      className="link"
                      onClick={() => {
                        receive(undefined)
                        retry((n) => n + 1)
                      }}
                    >
                      Повторить
                    </button>
                  </>
                ) : (
                  'Загружаем ноты…'
                )}
              </div>
            ) : (
              <div className={rows.length > 1 ? 'film-playlist' : undefined}>
                {rows.length > 1 && (
                  <div className="film-playlist-heading">
                    <span>Фортепианные версии из каталога</span>
                    <PlaySelection
                      actions={actions}
                      items={playable}
                      title={'Из фильма «' + film.title + '»'}
                    />
                  </div>
                )}
                {rows.map(({ id, title, score }) => (
                  <div key={id} className="film-edition">
                    {score ? (
                      <FilmPiece actions={actions} score={score} single={rows.length === 1} />
                    ) : (
                      <div role="status">
                        {rows.length > 1 && title && <b>«{title}» · </b>}
                        Это издание сейчас недоступно.
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="film-empty" role="status">
          В указателе пока нет такого фильма или пьесы.
          <button type="button" className="link" onClick={clear}>
            Все фильмы
          </button>
        </div>
      )}
    </section>
  )
}
