import { Plus } from 'lucide-react'
import { type Article, type Edition, type Entry, type Section } from '../shared/editorial'
import { move } from './editorial'
import { OrderButtons } from './Scores'

type Props = {
  body: Article
  update: (next: Article) => void
  label: (id: Edition) => string
  entries: Entry[]
}

export function ArticleFields({ body, update, label, entries }: Props) {
  function patch(changes: Partial<Article>) {
    update({ ...body, ...changes })
  }
  function section(index: number, changes: Partial<Section>) {
    patch({ sections: body.sections.map((s, i) => (i === index ? { ...s, ...changes } : s)) })
  }
  return (
    <>
      <div className="ed-fields">
        <label>
          Рубрика
          <select
            className="field"
            value={body.category}
            onChange={(e) => patch({ category: e.target.value as Article['category'] })}
          >
            <option>Практика</option>
            <option>Кино</option>
            <option>События</option>
          </select>
        </label>
        <label>
          Метка на странице нот
          <select
            className="field"
            value={body.linkLabel}
            onChange={(e) => patch({ linkLabel: e.target.value as Article['linkLabel'] })}
          >
            <option>Практика</option>
            <option>На слух</option>
            <option>В подборке</option>
          </select>
        </label>
      </div>
      <label>
        Описание иллюстрации
        <textarea
          required
          className="field"
          maxLength={500}
          value={body.alt}
          onChange={(e) => patch({ alt: e.target.value })}
        />
      </label>
      <label>
        Вступление
        <textarea
          required
          className="field"
          rows={3}
          maxLength={2000}
          value={body.lead}
          onChange={(e) => patch({ lead: e.target.value })}
        />
      </label>
      <label>
        Подпись к списку нот
        <textarea
          required
          className="field"
          maxLength={2000}
          value={body.listening}
          onChange={(e) => patch({ listening: e.target.value })}
        />
      </label>
      <div className="ed-fields">
        <label>
          Ссылка на подборку или цикл
          <select
            className="field"
            value={body.collection?.key ?? ''}
            onChange={(e) =>
              patch({
                collection: e.target.value
                  ? { key: e.target.value, label: body.collection?.label ?? '' }
                  : undefined,
              })
            }
          >
            <option value="">Без ссылки</option>
            {entries
              .filter(
                (entry) =>
                  (entry.kind === 'collection' || entry.kind === 'cycle') &&
                  (!entry.archived || entry.slug === body.collection?.key),
              )
              .map((entry) => (
                <option key={entry.slug} value={entry.slug}>
                  {entry.title}
                </option>
              ))}
          </select>
        </label>
        {body.collection && (
          <label>
            Текст ссылки
            <input
              className="field"
              required
              maxLength={200}
              value={body.collection.label}
              onChange={(e) => patch({ collection: { key: body.collection!.key, label: e.target.value } })}
            />
          </label>
        )}
      </div>
      {body.sections.map((s, i) => (
        <fieldset className="ed-panel ed-stack" key={i}>
          <div className="ed-row ed-between">
            <h3>Раздел {i + 1}</h3>
            <OrderButtons
              index={i}
              count={body.sections.length}
              label={'раздел ' + (i + 1)}
              reorder={(step) => patch({ sections: move(body.sections, i, step) })}
              remove={
                body.sections.length === 1
                  ? undefined
                  : () => patch({ sections: body.sections.filter((_, n) => n !== i) })
              }
            />
          </div>
          <label>
            Заголовок раздела
            <input
              className="field"
              required
              maxLength={300}
              value={s.heading}
              onChange={(e) => section(i, { heading: e.target.value })}
            />
          </label>
          <label>
            Текст раздела, каждый абзац с новой строки
            <textarea
              className="field"
              required
              rows={6}
              value={s.text.join('\n')}
              onChange={(e) => section(i, { text: e.target.value.split('\n') })}
            />
          </label>
          <label>
            Пример из списка нот
            <select
              className="field"
              value={s.edition ?? ''}
              onChange={(e) => {
                const edition = body.numbers.find((v) => String(v) === e.target.value)
                section(i, { edition, listen: edition ? s.listen : undefined })
              }}
            >
              <option value="">Без примера</option>
              {body.numbers.map((v) => (
                <option key={v} value={v}>
                  {label(v)}
                </option>
              ))}
            </select>
          </label>
          {s.edition && (
            <label className="ed-row">
              <input
                type="checkbox"
                checked={!!s.listen}
                onChange={(e) => section(i, { listen: e.target.checked })}
              />{' '}
              Предложить прослушивание
            </label>
          )}
          {!!s.comparison && <p className="muted">Встроенное сравнение фрагментов сохранится.</p>}
          <div className="ed-fields">
            <label>
              Источник
              <input
                className="field"
                maxLength={300}
                value={s.source?.name ?? ''}
                required={!!s.source?.url}
                onChange={(e) =>
                  section(i, {
                    source:
                      e.target.value || s.source?.url
                        ? { name: e.target.value, url: s.source?.url ?? '' }
                        : undefined,
                  })
                }
              />
            </label>
            <label>
              Адрес источника
              <input
                className="field"
                type="url"
                pattern="https://.+"
                placeholder="https://"
                value={s.source?.url ?? ''}
                required={!!s.source?.name}
                onChange={(e) =>
                  section(i, {
                    source:
                      e.target.value || s.source?.name
                        ? { name: s.source?.name ?? '', url: e.target.value }
                        : undefined,
                  })
                }
              />
            </label>
          </div>
        </fieldset>
      ))}
      <button
        type="button"
        className="secondary"
        onClick={() => patch({ sections: [...body.sections, { heading: '', text: [''] }] })}
      >
        <Plus /> Добавить раздел
      </button>
    </>
  )
}
