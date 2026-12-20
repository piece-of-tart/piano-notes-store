import { useEditorialPost } from './useEditorialPost'
import { useState } from 'react'
import { ArrowDown, ArrowUp, Check, Plus, X } from 'lucide-react'
import { Cover, levels, type Schema, type Score } from '../shared'
import { ImageField } from './AssetLibrary'
import { Loading, Pages } from './Controls'
import { editionID, editionRef, type Edition } from '../shared/editorial'
import { move } from './editorial'
import { useResource, useSearch } from '../shared/useResource'

const size = 8

function scoreLabel(score: Pick<Score, 'title' | 'composer' | 'level'>) {
  return score.title + ' · ' + score.composer + ' · ' + levels[score.level]
}

export function useLabels(values: Edition[]) {
  const ids = values.map(editionID).join(',')
  const { data } = useResource<Schema['Catalog']>(ids ? '/scores?limit=100&ids=' + ids : '')
  return (value: Edition) => {
    const score = data?.items.find((s) => s.id === editionID(value))
    return score ? scoreLabel(score) : String(value)
  }
}

export function OrderButtons({
  index,
  count,
  label,
  reorder,
  remove,
}: {
  index: number
  count: number
  label: string
  reorder: (step: -1 | 1) => void
  remove?: () => void
}) {
  return (
    <div className="ed-row">
      <button
        type="button"
        className="icon"
        disabled={index === 0}
        onClick={() => reorder(-1)}
        aria-label={'Выше — ' + label}
      >
        <ArrowUp />
      </button>
      <button
        type="button"
        className="icon"
        disabled={index === count - 1}
        onClick={() => reorder(1)}
        aria-label={'Ниже — ' + label}
      >
        <ArrowDown />
      </button>
      {remove && (
        <button type="button" className="icon" onClick={remove} aria-label={'Убрать — ' + label}>
          <X />
        </button>
      )}
    </div>
  )
}

export function EditionSelection({
  values,
  label,
  change,
}: {
  values: Edition[]
  label: (id: Edition) => string
  change: (values: Edition[]) => void
}) {
  return (
    <section className="ed-stack ed-panel">
      <h3>Издания · {values.length} из 100</h3>
      <ol className="ed-ordered">
        {values.map((v, i) => (
          <li key={v}>
            <div className="ed-row ed-between">
              <strong>{label(v)}</strong>
              <OrderButtons
                index={i}
                count={values.length}
                label={label(v)}
                reorder={(step) => change(move(values, i, step))}
                remove={() => change(values.filter((item) => item !== v))}
              />
            </div>
          </li>
        ))}
      </ol>
      <ScoreSearch values={values} add={(edition) => change([...values, edition])} />
    </section>
  )
}

export function ScoreSearch({
  values,
  add,
  id,
}: {
  values?: Edition[]
  add?: (value: Edition) => void
  id?: string
}) {
  const { query, value, setQuery } = useSearch()
  const [page, setPage] = useState(1)
  const params = new URLSearchParams({ q: value, page: String(page), limit: String(size) })
  if (!value && id) params.set('ids', id)
  const { data, error, refresh } = useResource<Schema['Catalog']>('/scores?' + params)
  return (
    <div className="ed-stack">
      <label>
        Поиск изданий
        <input
          type="search"
          className="field"
          placeholder="Название, композитор или опус"
          maxLength={200}
          value={query}
          onChange={(e) => {
            setPage(1)
            setQuery(e.target.value)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.preventDefault()
          }}
        />
      </label>
      {!data ? (
        <Loading error={error} refresh={refresh} />
      ) : (
        <>
          {!data.items.length && <p className="muted">Изданий не найдено.</p>}
          <div className="ed-score-list">
            {data.items.flatMap((s) => {
              // Grouped catalogue rows can have several independently published editions.
              const options = s.arrangements?.length && !params.has('ids') ? s.arrangements : [s]
              return options.map((edition) => {
                const ref = editionRef(edition.id)
                const selected = values?.includes(ref)
                const label = scoreLabel({ ...s, level: edition.level })
                return (
                  <div className="ed-row ed-between ed-score" key={edition.id}>
                    <strong>{label}</strong>
                    {add && values ? (
                      <button
                        type="button"
                        className="secondary"
                        disabled={selected || values.length >= 100}
                        aria-label={(selected ? 'Добавлено — ' : 'Добавить — ') + label}
                        onClick={() => add(ref)}
                      >
                        {selected ? <Check /> : <Plus />} {selected ? 'Добавлено' : 'Добавить'}
                      </button>
                    ) : (
                      <ScoreCover id={edition.id} initial={edition.id === s.id ? s.cover : undefined} />
                    )}
                  </div>
                )
              })
            })}
          </div>
          <Pages page={page} size={size} total={data.total} change={setPage} />
        </>
      )}
    </div>
  )
}

function ScoreCover({ id, initial }: { id: string; initial?: number }) {
  const post = useEditorialPost()
  const { data, error, refresh } = useResource<Score>(initial ? '' : '/scores/' + id)
  const [saved, setSaved] = useState<number>()
  const [next, setNext] = useState<number>()
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const current = saved ?? initial ?? data?.cover
  if (!current) return <Loading error={error} refresh={refresh} />
  async function save() {
    setBusy(true)
    setProblem('')
    try {
      const result = await post<{ cover: number }>('/editorial/scores/' + id, {
        cover: next,
        previousCover: current,
      })
      setSaved(result.cover)
      setNext(undefined)
    } catch (e) {
      setProblem((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <fieldset className="ed-row" disabled={busy}>
      {next && (
        <div className="ed-old">
          <Cover n={current} />
        </div>
      )}
      <ImageField id={next ?? current} preferred="cover" coversOnly change={(a) => setNext(a.id)} />
      {next ? (
        <>
          <button type="button" className="primary" onClick={save}>
            Сохранить обложку
          </button>
          <button
            type="button"
            className="link"
            onClick={() => {
              setNext(undefined)
              setProblem('')
            }}
          >
            Отмена
          </button>
        </>
      ) : (
        saved && <p role="status">Обложка обновлена.</p>
      )}
      {problem && (
        <p className="error" role="alert">
          {problem}
        </p>
      )}
    </fieldset>
  )
}
