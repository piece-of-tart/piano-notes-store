import { useEffect, useState } from 'react'
import { ArrowDownWideNarrow, ChevronDown, Search, SlidersHorizontal, X } from 'lucide-react'
import { levels, price, clock } from '../shared'
import { genres, genreGroups, isGenre, cues } from '../genres'
import { KeysButton } from '../instrument/Keyboard'
import { keyCount, spanLabel } from '../instrument/keyboard'
import { keyName } from '../tonality/keys'
import { LengthButton } from '../length/LengthFilter'
import { GenreQuery } from '../GenreQuery'
import { CatalogIntro } from './CatalogIntro'
import { prices, sorts } from './query'
import type { Filters } from './useFilters'

export function SearchHeader({
  filters,
  latest,
  go,
  reveal,
}: {
  filters: Filters
  latest: boolean
  go: (path: string) => void
  reveal: () => void
}) {
  const { query, setQuery, change } = filters
  const [wide, setWide] = useState(window.innerWidth >= 1024)
  useEffect(() => {
    const query = window.matchMedia('(min-width:1024px)')
    const changed = () => setWide(query.matches)
    changed()
    query.addEventListener('change', changed)
    return () => query.removeEventListener('change', changed)
  }, [])

  return (
    <section className="hero wrap">
      <div className="wrap">
        <h1>Ноты для фортепиано</h1>
        <CatalogIntro go={go} latest={latest} />
        <form
          className="search"
          role="search"
          onSubmit={(e) => {
            e.preventDefault()
            change({}, query)
            reveal()
          }}
        >
          <Search size={22} aria-hidden="true" />
          <input
            type="search"
            aria-label="Поиск нот"
            title="Название, композитор, аранжировщик или номер произведения"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={wide ? 'Пьеса, автор или опус' : 'Пьеса или автор'}
            maxLength={200}
          />
          {query && (
            <button type="button" className="icon" aria-label="Очистить поиск" onClick={() => change({}, '')}>
              <X />
            </button>
          )}
          <button type="submit" className="primary">
            Найти
          </button>
        </form>
      </div>
    </section>
  )
}

export function FilterChoices({
  filters,
  pickKeys,
  pickLength,
}: {
  filters: Filters
  pickKeys: () => void
  pickLength: () => void
}) {
  const { genre, level, maxPrice, instrument, length, collection, sort, change } = filters
  return (
    <>
      <label className={'choice genre-choice' + (genre ? ' active' : '')}>
        <span>{genre ? genres[genre] : 'Жанр'}</span>
        <ChevronDown size={16} />
        <select
          aria-label="Жанр"
          title="Жанр и настроение"
          value={genre}
          onChange={(e) => {
            const tag = e.target.value
            change({ genre: isGenre(tag) ? tag : '', withGenre: '' })
          }}
        >
          <option value="">Все жанры и настроения</option>
          {genreGroups.map((g) => (
            <optgroup key={g.name} label={g.name}>
              {g.tags.map((k) => (
                <option key={k} value={k}>
                  {genres[k]}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>
      <label className={'choice' + (level ? ' active' : '')}>
        <SlidersHorizontal size={17} />
        {level ? levels[+level] : 'Сложность'}
        <ChevronDown size={16} />
        <select aria-label="Сложность" value={level} onChange={(e) => change({ level: e.target.value })}>
          {levels.map((l, i) => (
            <option key={l} value={i || ''}>
              {l}
            </option>
          ))}
        </select>
      </label>
      <label className={'choice' + (maxPrice ? ' active' : '')}>
        {maxPrice ? priceLimit(+maxPrice) : 'Цена'}
        <ChevronDown size={16} />
        <select aria-label="Цена" value={maxPrice} onChange={(e) => change({ maxPrice: e.target.value })}>
          <option value="">Любая цена</option>
          {prices.map((n) => (
            <option value={n} key={n}>
              {priceLimit(n)}
            </option>
          ))}
        </select>
      </label>
      <KeysButton active={instrument} open={pickKeys} />
      <LengthButton active={length} open={pickLength} />
      <Sort selection={Boolean(collection)} value={sort} change={(sort) => change({ sort })} />
    </>
  )
}

export function AppliedFilters({ filters, focusGenre }: { filters: Filters; focusGenre: () => void }) {
  const {
    instrument,
    tonality,
    arranged,
    q,
    query,
    genre,
    withGenre,
    length,
    level,
    maxPrice,
    change,
    clear,
  } = filters
  function filterButton(label: string, remove: () => void) {
    return (
      <button
        type="button"
        className="remove-filter"
        aria-label={'Убрать фильтр — ' + label}
        onClick={remove}
      >
        <span>{label}</span> <X size={14} />
      </button>
    )
  }

  return (
    <div className="refine" role="group" aria-label="Применённые фильтры">
      {instrument &&
        filterButton(keyCount(instrument) + ' · ' + spanLabel(instrument), () =>
          change({ instrument: undefined }),
        )}
      {tonality && filterButton(keyName(tonality), () => change({ tonality: '' }))}
      {arranged && filterButton('С выбором сложности', () => change({ arranged: false }))}
      {q && filterButton('Поиск «' + q + '»', () => change({}, ''))}
      {q && query.trim() === q && (
        <GenreQuery
          query={q}
          genre={genre}
          withGenre={withGenre}
          apply={(first, second) => {
            change({ genre: first, withGenre: second }, '')
            focusGenre()
          }}
        />
      )}
      {genre && filterButton(genres[genre], () => change({ genre: withGenre, withGenre: '' }))}
      {withGenre && filterButton(genres[withGenre], () => change({ withGenre: '' }))}
      {length.maxPages &&
        filterButton(length.maxPages === 1 ? '1 страница' : 'До ' + length.maxPages + ' стр.', () =>
          change({ length: { ...length, maxPages: undefined } }),
        )}
      {length.maxDuration &&
        filterButton('До ' + clock(length.maxDuration * 1000), () =>
          change({ length: { ...length, maxDuration: undefined } }),
        )}
      {length.complete &&
        filterButton('Без учебных фрагментов', () => change({ length: { ...length, complete: false } }))}
      {level && filterButton(levels[+level], () => change({ level: '' }))}
      {maxPrice && filterButton(priceLimit(+maxPrice), () => change({ maxPrice: '' }))}
      <button className="link" onClick={() => clear()}>
        Сбросить фильтры
      </button>
      {genre && (cues[genre] || (withGenre && cues[withGenre])) && (
        <span className="genre-cue">{cues[genre] || (withGenre && cues[withGenre])}</span>
      )}
    </div>
  )
}

const priceLimit = (n: number) => (n === 0 ? 'Бесплатно' : 'До ' + price(n))
const compactSorts: Record<string, string> = {
  popular: 'Популярные',
  new: 'Новые',
  asc: 'Дешевле',
  desc: 'Дороже',
  duration: 'Короткие',
  selection: 'Подборка',
}
function Sort({
  value,
  change,
  selection,
}: {
  value: string
  change: (s: string) => void
  selection: boolean
}) {
  return (
    <label className="choice sort">
      <ArrowDownWideNarrow size={18} />
      <span className="long-sort">{value === 'selection' ? 'По подборке' : sorts[value]}</span>
      <span className="compact-sort">{compactSorts[value]}</span>
      <ChevronDown size={16} />
      <select aria-label="Сортировка" value={value} onChange={(e) => change(e.target.value)}>
        {selection && <option value="selection">По подборке</option>}
        {Object.entries(sorts).map(([v, s]) => (
          <option key={v} value={v}>
            {s}
          </option>
        ))}
      </select>
    </label>
  )
}
