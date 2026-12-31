import { useEditorialPost } from './useEditorialPost'
import { useState, type FormEvent } from 'react'
import { ArrowLeft } from 'lucide-react'
import { ApiError } from '../shared'
import { ArticleFields } from './ArticleFields'
import { ImageField } from './AssetLibrary'
import { EditionSelection, useLabels } from './Scores'
import { type Entry } from '../shared/editorial'
import { editions, imageKind, publication, withEditions } from './editorial'

type Props = {
  initial: Entry
  entries: Entry[]
  close: (saved?: Entry) => void
}

export function EntryEditor({ initial, entries, close }: Props) {
  const post = useEditorialPost()
  const [entry, setEntry] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const values = editions(entry)
  const label = useLabels(values)
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!entry.assetId) return setError('Выберите изображение в медиатеке.')
    if (entry.kind !== 'banner' && !values.length) return setError('Добавьте хотя бы одно издание.')
    setBusy(true)
    setError('')
    try {
      close(await post<Entry>('/editorial', publication(entry)))
    } catch (e) {
      setError(
        e instanceof ApiError && e.status === 409
          ? 'Адрес занят или публикация уже изменена. Проверьте адрес и актуальную версию в списке.'
          : (e as Error).message,
      )
      setBusy(false)
    }
  }

  return (
    <form className="ed-editor" onSubmit={save}>
      <fieldset className="ed-stack" disabled={busy}>
        <button type="button" className="link" onClick={() => close()}>
          <ArrowLeft /> К списку
        </button>
        <h2>{entry.revision || entry.kind === 'banner' ? initial.title : 'Новая публикация'}</h2>
        {entry.kind !== 'banner' && (
          <>
            <label>
              Название
              <input
                className="field"
                required
                maxLength={200}
                value={entry.title}
                onChange={(e) => setEntry({ ...entry, title: e.target.value })}
              />
            </label>
            <div className="ed-fields">
              <label>
                Адрес
                <input
                  className="field"
                  required
                  maxLength={80}
                  readOnly={!!entry.revision}
                  value={entry.slug}
                  pattern="[a-z0-9]+(-[a-z0-9]+)*"
                  title="Строчные латинские буквы и цифры, разделённые дефисом"
                  placeholder="primer-adresa"
                  onChange={(e) => setEntry({ ...entry, slug: e.target.value })}
                />
              </label>
              <label>
                Позиция в списке
                <input
                  className="field"
                  type="number"
                  min={0}
                  max={2147483647}
                  required
                  defaultValue={entry.position}
                  onChange={(e) => setEntry({ ...entry, position: Number(e.target.value) })}
                />
              </label>
            </div>
          </>
        )}
        <ImageField
          id={entry.assetId}
          preferred={imageKind[entry.kind]}
          change={(a) =>
            setEntry(
              entry.kind === 'article'
                ? { ...entry, assetId: a.id, body: { ...entry.body, alt: a.alt || entry.body.alt } }
                : { ...entry, assetId: a.id },
            )
          }
        />
        {entry.kind !== 'banner' && (
          <EditionSelection
            values={values}
            label={label}
            change={(next) => setEntry(withEditions(entry, next))}
          />
        )}
        {entry.kind === 'article' && (
          <ArticleFields
            body={entry.body}
            entries={entries}
            label={label}
            update={(body) => setEntry({ ...entry, body })}
          />
        )}
        {entry.kind === 'composer' && (
          <>
            <label>
              О композиторе
              <textarea
                className="field"
                required
                rows={5}
                maxLength={2000}
                value={entry.body.intro}
                onChange={(e) => setEntry({ ...entry, body: { ...entry.body, intro: e.target.value } })}
              />
            </label>
            <label>
              Рекомендуемое издание
              <select
                className="field"
                required
                value={entry.body.pick ?? ''}
                onChange={(e) =>
                  setEntry({
                    ...entry,
                    body: { ...entry.body, pick: values.find((v) => String(v) === e.target.value) },
                  })
                }
              >
                {values.map((v) => (
                  <option key={v} value={v}>
                    {label(v)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Статья в журнале
              <select
                className="field"
                value={entry.body.journal ?? ''}
                onChange={(e) =>
                  setEntry({
                    ...entry,
                    body: { ...entry.body, journal: e.target.value || undefined },
                  })
                }
              >
                <option value="">Без ссылки</option>
                {entries
                  .filter(
                    (item) =>
                      item.kind === 'article' &&
                      (!item.archived || '/journal/' + item.slug === entry.body.journal),
                  )
                  .map((item) => (
                    <option key={item.slug} value={'/journal/' + item.slug}>
                      {item.title}
                    </option>
                  ))}
              </select>
            </label>
          </>
        )}
        {(entry.kind === 'collection' || entry.kind === 'cycle') && (
          <>
            <label>
              Подзаголовок
              <input
                className="field"
                required
                maxLength={300}
                value={entry.body.caption}
                onChange={(e) => setEntry({ ...entry, body: { ...entry.body, caption: e.target.value } })}
              />
            </label>
            <label>
              Описание
              <textarea
                className="field"
                required
                rows={5}
                maxLength={3000}
                value={entry.body.description}
                onChange={(e) => setEntry({ ...entry, body: { ...entry.body, description: e.target.value } })}
              />
            </label>
            {entry.kind === 'cycle' && (
              <label className="ed-row">
                <input
                  type="checkbox"
                  checked={!!entry.body.movements}
                  onChange={(e) =>
                    setEntry({ ...entry, body: { ...entry.body, movements: e.target.checked } })
                  }
                />{' '}
                Части одного произведения
              </label>
            )}
          </>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="ed-row">
          <button type="submit" className="primary">
            {busy ? 'Сохраняем…' : !entry.revision ? 'Опубликовать' : 'Сохранить изменения'}
          </button>
          <button type="button" className="secondary" onClick={() => close()}>
            Отмена
          </button>
        </div>
      </fieldset>
    </form>
  )
}
