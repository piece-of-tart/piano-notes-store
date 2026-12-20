import { useEffect, useState } from 'react'
import { ArrowUpRight, History, Pause, Trash2, X } from 'lucide-react'
import type { Actions } from '../app/actions'
import { Favorite, FavoriteStatus } from '../shared/ScoreControls'
import { Mute, PlayButton } from '../Playback'
import { api, clock, Cover, levels, price, type Schema, type Score } from '../shared'
import { historyKey, limit, readList, saveList } from './listening'
import './recent.css'

type Props = { actions: Actions; close: () => void }

export default function Recent({ actions, close }: Props) {
  const { p } = actions
  const account = p.userId ?? 'guest'
  const key = historyKey(p.userId)
  const [list, setList] = useState(() => readList(key))
  const [clear, confirmClear] = useState(false)
  const [scores, setScores] = useState<Score[] | null>()
  const [attempt, retry] = useState(0)
  // Freeze the order while the reader plays entries in this dialog.
  // Refresh only on another visit, a tab change or an explicit retry.
  const [selection, select] = useState(list.ids.join(','))
  useEffect(() => {
    const refresh = () => {
      const current = readList(key)
      setList(current)
      select(current.ids.join(','))
      confirmClear(false)
      setScores(undefined)
      retry((n) => n + 1)
    }
    const changed = (event: StorageEvent) => {
      if (!event.key || event.key === key) refresh()
    }
    window.addEventListener('focus', refresh)
    window.addEventListener('storage', changed)
    return () => {
      window.removeEventListener('focus', refresh)
      window.removeEventListener('storage', changed)
    }
  }, [key])
  useEffect(() => {
    if (!selection) return
    const request = new AbortController()
    const { signal } = request
    const params = new URLSearchParams({ ids: selection, sort: 'selection', limit: String(limit) })
    void api<Schema['Catalog']>('/scores?' + params, {
      signal,
      cache: 'no-store',
      headers: { 'X-Piano-Account': account },
    })
      .then(({ items }) => {
        if (!signal.aborted) setScores(items.filter((s) => s.state === 'published'))
      })
      .catch(() => {
        if (!signal.aborted) setScores(null)
      })
    return () => request.abort()
  }, [selection, attempt, account])

  function remove(ids: string[]) {
    p.cancelHistory(ids)
    const latest = readList(key)
    const next = saveList(key, { ...latest, ids: latest.ids.filter((id) => !ids.includes(id)) })
    setList({ ...next, ids: list.ids.filter((id) => next.ids.includes(id)) })
    confirmClear(false)
  }

  const rows = new Map(scores?.map((s) => [s.id, s]))
  const unavailable = list.ids.filter((id) => !rows.has(id))
  const playing = p.playing && p.track
  const outside =
    playing && !list.ids.some((id) => id === playing.id && rows.get(id)?.owned === playing.owned)
  return (
    <section className="recent-list">
      <h2>Недавно слушали</h2>
      <p>Последние {limit} изданий в этом браузере. Короткие сравнения и упражнения сюда не попадают.</p>
      <div className="recent-options">
        <label>
          <input
            type="checkbox"
            checked={!list.paused}
            onChange={(e) => {
              if (!e.target.checked) p.cancelHistory()
              const next = saveList(key, { ...readList(key), paused: !e.target.checked })
              setList({ ...next, ids: list.ids })
            }}
          />
          Сохранять историю
        </label>
        {(list.ids.length > 0 || playing) && <Mute p={p} />}
        {list.ids.length > 0 && (
          <button type="button" className="link" aria-expanded={clear} onClick={() => confirmClear(!clear)}>
            <Trash2 size={16} aria-hidden /> Очистить
          </button>
        )}
      </div>
      {list.temporary && (
        <p role="status">Браузер блокирует сохранение. Изменения действуют в этой вкладке.</p>
      )}
      {clear && (
        <div className="recent-confirm">
          <p>Удалить историю прослушивания? Избранное и занятия сохранятся.</p>
          <div>
            <button type="button" className="secondary" onClick={() => confirmClear(false)}>
              Отмена
            </button>
            <button
              type="button"
              className="primary"
              onClick={() => {
                p.cancelHistory()
                setList(saveList(key, { ids: [], paused: readList(key).paused }))
                select('')
                confirmClear(false)
              }}
            >
              Удалить историю
            </button>
          </div>
        </div>
      )}
      <FavoriteStatus actions={actions} />
      {playing && outside && (
        <button type="button" className="link recent-outside" onClick={p.pause}>
          <Pause size={16} aria-hidden /> Пауза · {playing.title}
        </button>
      )}
      {!list.ids.length ? (
        <div className="recent-empty" role="status">
          <History size={32} aria-hidden />
          <p>{list.paused ? 'История на паузе' : 'Здесь появятся пьесы, которые вы послушаете.'}</p>
        </div>
      ) : scores === undefined ? (
        <p role="status">Проверяем издания…</p>
      ) : scores === null ? (
        <div className="recent-empty">
          <p role="alert">Не удалось проверить доступ к нотам.</p>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              setScores(undefined)
              retry((n) => n + 1)
            }}
          >
            Повторить
          </button>
        </div>
      ) : (
        <>
          {unavailable.length > 0 && (
            <div className="recent-missing">
              <p>Вне каталога · {unavailable.length}</p>
              <button type="button" className="link" onClick={() => remove(unavailable)}>
                Убрать недоступные
              </button>
            </div>
          )}
          <ol>
            {list.ids.map((id) => {
              const s = rows.get(id)
              if (!s) return null
              const title = s.title + ' · ' + levels[s.level]
              const active = p.current(s)
              const length = s.owned ? clock(s.durationMs) : 'Превью ' + clock(s.previewMs)
              return (
                <li key={s.id} data-current={active} aria-label={title}>
                  <div className="recent-cover">
                    <Cover n={s.cover} />
                    <PlayButton s={s} p={p} title={title} />
                  </div>
                  <button
                    type="button"
                    className="recent-title"
                    aria-label={'Открыть ноты — ' + title}
                    onClick={() => {
                      close()
                      actions.open(s)
                    }}
                  >
                    <small>{s.composer}</small>
                    <b>
                      {s.title} <ArrowUpRight size={14} aria-hidden />
                    </b>
                    <span>
                      {[levels[s.level], s.excerpt && 'Фрагмент', length, !s.owned && price(s.price)]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </button>
                  <Favorite actions={actions} s={s} />
                  <button
                    type="button"
                    className="icon remove-play"
                    aria-label={'Убрать из истории — ' + title}
                    onClick={() => remove([s.id])}
                  >
                    <X size={17} aria-hidden />
                  </button>
                </li>
              )
            })}
          </ol>
          {p.error && p.track && (
            <p role="alert" className="error">
              {p.error}
            </p>
          )}
        </>
      )}
    </section>
  )
}
