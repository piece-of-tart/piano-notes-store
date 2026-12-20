import { useEditorialPost, EditorAccount } from './useEditorialPost'
import { useState } from 'react'
import { Archive, ArrowUpRight, History, Pencil, Plus, Undo2 } from 'lucide-react'
import { AssetLibrary } from './AssetLibrary'
import { Loading } from './Controls'
import { EntryEditor } from './EntryEditor'
import { ScoreSearch } from './Scores'
import { type Entry, type EntryKind } from '../shared/editorial'
import { bannerSlots, draft, publicLink, sectionNames, publication } from './editorial'
import { useResource } from '../shared/useResource'
import './admin.css'

const tabs = { media: 'Медиатека', ...sectionNames, catalog: 'Обложки нот' }
type Tab = keyof typeof tabs

function EntryList({ kind, slug }: { kind: EntryKind; slug?: string }) {
  const post = useEditorialPost()
  const { data, error, refresh } = useResource<{ items: Entry[] }>('/editorial?all=true')
  const [query, setQuery] = useState('')
  const [archive, setArchive] = useState(false)
  const [editor, setEditor] = useState<Entry>()
  const [linked, setLinked] = useState(slug)
  const [notice, setNotice] = useState('')
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState<{ entry: Entry; rollback: boolean }>()
  const items =
    kind === 'banner'
      ? bannerSlots(data?.items ?? [])
      : (data?.items.filter((entry) => entry.kind === kind) ?? [])
  const selected = editor ?? items.find((entry) => entry.slug === linked)
  const term = query.trim().toLowerCase()
  const visible = items.filter(
    (entry) => entry.archived === archive && (entry.title + ' ' + entry.slug).toLowerCase().includes(term),
  )

  function close(saved?: Entry) {
    if (linked) history.replaceState(history.state, '', '/admin?tab=' + kind)
    setLinked(undefined)
    setEditor(undefined)
    setNotice(saved ? 'Сохранено · ' + saved.title + ' · версия ' + saved.revision : '')
    setProblem('')
    setConfirm(undefined)
    if (saved) {
      setArchive(saved.archived)
      setQuery('')
      refresh()
    }
    window.scrollTo(0, 0)
  }
  async function change(entry: Entry, rollback: boolean) {
    setBusy(true)
    setProblem('')
    try {
      const result = rollback
        ? await post<Entry>('/editorial/' + kind + '/' + entry.slug + '/rollback', {
            revision: entry.revision,
          })
        : await post<Entry>('/editorial', publication({ ...entry, archived: !entry.archived }))
      close(result)
    } catch (e) {
      setProblem((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  if (!data) return <Loading error={error} refresh={refresh} />
  if (selected) return <EntryEditor initial={selected} entries={data.items} close={close} />
  return (
    <section className="ed-stack">
      <div className="ed-row ed-between">
        <h2>
          {sectionNames[kind]} · {visible.length}
        </h2>
        {kind !== 'banner' && (
          <button
            type="button"
            className="primary"
            onClick={() => setEditor(draft(kind, Math.max(-1, ...items.map((e) => e.position)) + 1))}
          >
            <Plus /> Добавить
          </button>
        )}
      </div>
      {(kind !== 'banner' || items.some((item) => item.archived)) && (
        <div className="ed-row ed-search">
          <input
            type="search"
            className="field"
            placeholder="Поиск по названию или адресу"
            aria-label="Поиск публикаций"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <button
            type="button"
            className="secondary"
            aria-pressed={archive}
            onClick={() => {
              setArchive(!archive)
              setQuery('')
            }}
          >
            <Archive /> {archive ? 'К опубликованным' : 'Архив'}
          </button>
        </div>
      )}
      {notice && (
        <p className="ed-notice" role="status">
          {notice}
        </p>
      )}
      {!visible.length && <p className="muted">Публикаций нет.</p>}
      {visible.map((entry) => (
        <article className="ed-record" key={entry.slug}>
          {entry.assetId ? (
            <img loading="lazy" src={'/media/images/' + entry.assetId + '/thumbnail'} alt="" />
          ) : (
            <span className="ed-placeholder">
              <Plus />
            </span>
          )}
          <div>
            <h3>{entry.title}</h3>
            <p className="muted">
              {entry.slug} · {entry.revision ? 'версия ' + entry.revision : 'нет изображения'}
            </p>
          </div>
          <div className="ed-row">
            {!archive && entry.revision > 0 && (
              <a className="link" href={publicLink(entry)} rel="noreferrer" target="_blank">
                На витрине <ArrowUpRight />
              </a>
            )}
            <button
              type="button"
              className="secondary"
              disabled={busy}
              onClick={() => {
                setEditor(entry)
                window.scrollTo(0, 0)
              }}
            >
              <Pencil /> Изменить
            </button>
            {entry.revision > 1 && (
              <button
                type="button"
                className="secondary"
                disabled={busy}
                onClick={() => {
                  setConfirm({ entry, rollback: true })
                  setProblem('')
                }}
              >
                <History /> Откатить
              </button>
            )}
            {(kind !== 'banner' || archive) && (
              <button
                type="button"
                className="secondary"
                disabled={busy}
                onClick={() => {
                  setConfirm({ entry, rollback: false })
                  setProblem('')
                }}
              >
                {archive ? <Undo2 /> : <Archive />} {archive ? 'Восстановить' : 'В архив'}
              </button>
            )}
          </div>
          {confirm?.entry === entry && (
            <div className="ed-row ed-notice">
              {confirm.rollback
                ? 'Вернуть предыдущую версию?'
                : archive
                  ? 'Вернуть на витрину?'
                  : 'Убрать с витрины?'}
              <button
                type="button"
                className="primary"
                disabled={busy}
                onClick={() => change(entry, confirm.rollback)}
              >
                Подтвердить
              </button>
              <button type="button" className="link" disabled={busy} onClick={() => setConfirm(undefined)}>
                Отмена
              </button>
              {problem && (
                <p role="alert" className="error">
                  {problem}
                </p>
              )}
            </div>
          )}
        </article>
      ))}
    </section>
  )
}

export default function Admin({ account }: { account: string }) {
  const params = new URLSearchParams(location.search)
  const initial = params.get('tab') as Tab | null
  const [tab, setTab] = useState<Tab>(initial && Object.hasOwn(tabs, initial) ? initial : 'media')
  return (
    <EditorAccount.Provider value={account}>
      <div className="wrap editorial">
        <div className="ed-row ed-between">
          <h1>Редакция</h1>
          <a className="link" href="/">
            Открыть витрину <ArrowUpRight />
          </a>
        </div>
        <div className="ed-tabs" role="group" aria-label="Разделы редакции">
          {Object.entries(tabs).map(([key, title]) => (
            <button
              type="button"
              key={key}
              aria-pressed={tab === key}
              onClick={() => {
                history.replaceState(history.state, '', '/admin?tab=' + key)
                setTab(key as Tab)
              }}
            >
              {title}
            </button>
          ))}
        </div>
        {tab === 'media' ? (
          <AssetLibrary />
        ) : tab === 'catalog' ? (
          <section className="ed-stack">
            <h2>Обложки нот</h2>
            <ScoreSearch id={params.get('id') ?? undefined} />
          </section>
        ) : (
          <EntryList key={tab} kind={tab} slug={params.get('slug') ?? undefined} />
        )}
      </div>
    </EditorAccount.Provider>
  )
}
