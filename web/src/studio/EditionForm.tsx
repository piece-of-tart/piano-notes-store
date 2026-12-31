import { useState, type FormEvent } from 'react'
import { ArrowLeft, ArrowUpFromLine, FileMusic, FileText, X } from 'lucide-react'
import { api, levels, type Score } from '../shared'
import { genres, genreGroups, type Genre } from '../genres'
import { byMode, keyName, symbol } from '../tonality/keys'
import { CoverPicker } from './CoverPicker'
import { canEdit } from './edition'

export type Editor = { source?: Score; arrange?: boolean }

function fileError(data: FormData) {
  const pdf = data.get('pdf') as File
  const midi = data.get('midi') as File
  if (Boolean(pdf.name) !== Boolean(midi.name)) return 'Выберите PDF и MIDI вместе или уберите оба файла.'
  if (pdf.name && (!pdf.size || !midi.size)) return 'Выберите непустые файлы.'
  if (pdf.size > 15 * 1024 ** 2) return 'Размер PDF превышает 15 МиБ.'
  if (midi.size > 2 * 1024 ** 2) return 'Размер MIDI превышает 2 МиБ.'
  if (!pdf.name) {
    // Browsers include an empty file part for every unselected file input.
    data.delete('pdf')
    data.delete('midi')
  }
  return undefined
}

function Attachment({ kind }: { kind: 'pdf' | 'midi' }) {
  const [name, setName] = useState('')
  const pdf = kind === 'pdf'
  const Icon = pdf ? FileText : FileMusic
  return (
    <div className="studio-attachment">
      <label className="studio-file">
        <Icon aria-hidden size={23} />
        <span>
          <strong>{pdf ? 'Ноты в PDF' : 'Запись MIDI'}</strong>
          <span className="muted">{name || (pdf ? 'До 15 МиБ' : 'До 2 МиБ · до 15 минут')}</span>
        </span>
        <ArrowUpFromLine aria-hidden size={18} />
        <input
          type="file"
          name={kind}
          aria-label={pdf ? 'Ноты в PDF' : 'Запись MIDI'}
          accept={pdf ? '.pdf,application/pdf' : '.mid,.midi,audio/midi'}
          onChange={(e) => setName(e.target.files?.[0]?.name || '')}
        />
      </label>
      {name && (
        <button
          type="button"
          className="studio-link"
          onClick={(e) => {
            const field = e.currentTarget.form?.elements.namedItem(kind) as HTMLInputElement
            field.value = ''
            setName('')
          }}
        >
          <X size={14} /> Убрать {kind.toUpperCase()}
        </button>
      )}
    </div>
  )
}

export function EditionForm({
  source,
  arrange,
  back,
  saved,
}: Editor & { back: () => void; saved: (s: Score) => void }) {
  const editing = source && canEdit(source)
  const [tags, setTags] = useState<Genre[]>(source?.genres ?? [])
  const occupied = arrange ? (source?.arrangements?.map((a) => a.level) ?? [source?.level]) : []
  const initialLevel = arrange ? [1, 2, 3].find((level) => !occupied.includes(level)) : source?.level
  const [cover, setCover] = useState(source?.cover)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const heading = arrange
    ? 'Новая аранжировка'
    : editing
      ? 'Редактировать издание'
      : source
        ? 'Новая версия'
        : 'Добавить ноты'
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!cover) {
      setError('Выберите обложку из медиатеки.')
      return
    }
    const body = new FormData(e.currentTarget)
    body.set('cover', String(cover))
    const problem = fileError(body)
    if (problem) {
      setError(problem)
      return
    }
    const rubles = String(body.get('price')).trim().replace(',', '.')
    if (!/^\d{1,7}(\.\d{1,2})?$/.test(rubles) || +rubles < 0.01 || +rubles > 1000000) {
      setError('Укажите цену от 0,01 до 1 000 000 ₽ с точностью до копейки.')
      return
    }
    body.set('price', String(Math.round(Number(rubles) * 100)))
    // An omitted field preserves the previous value. Send false when the seller clears it.
    body.set('excerpt', String(body.has('excerpt')))
    if (!tags.length) body.append('genres', '')
    if (arrange && source) body.set('arrangementOf', source.workId)
    else if (source) body.set(editing ? 'id' : 'workId', editing ? source.id : source.workId)
    setBusy(true)
    setError('')
    try {
      saved(await api<Score>('/scores', { method: 'POST', body }))
    } catch (e) {
      setBusy(false)
      setError((e as Error).message)
    }
  }

  return (
    <div className="studio-editor">
      <button className="studio-link" onClick={back} disabled={busy}>
        <ArrowLeft size={17} /> Мои ноты
      </button>
      <h1>{heading}</h1>
      {arrange && (
        <p className="muted">
          У пьесы появится ещё один уровень. Загрузите отдельные PDF и MIDI. У каждой аранжировки своя цена и
          отдельная покупка.
        </p>
      )}
      {source && !editing && !arrange && (
        <p className="muted">
          После одобрения новая версия заменит прежнюю в каталоге. У покупателей останется их издание.
        </p>
      )}
      {editing && source.reason && <p className="studio-reason">{source.reason}</p>}
      <form onSubmit={save}>
        <fieldset className="studio-form" disabled={busy}>
          <section>
            <div className="studio-fields">
              <label className="studio-wide">
                Название
                <input
                  className="field"
                  name="title"
                  readOnly={arrange}
                  defaultValue={source?.title}
                  maxLength={160}
                  required
                />
              </label>
              <label>
                Композитор
                <input
                  className="field"
                  name="composer"
                  readOnly={arrange}
                  defaultValue={source?.composer}
                  maxLength={160}
                  required
                />
              </label>
              <label>
                Аранжировщик
                <input
                  className="field"
                  name="arranger"
                  defaultValue={arrange ? '' : source?.arranger}
                  maxLength={160}
                  placeholder="Необязательно"
                />
              </label>
              <label>
                Сложность
                <select className="field" name="level" defaultValue={initialLevel || 1}>
                  {levels.slice(1).map((text, i) => (
                    <option key={text} disabled={occupied.includes(i + 1)} value={i + 1}>
                      {text}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Цена, ₽
                <input
                  className="field"
                  name="price"
                  inputMode="decimal"
                  required
                  placeholder="250"
                  defaultValue={source ? String(source.price / 100).replace('.', ',') : ''}
                />
              </label>
              <label>
                Тональность
                <select
                  className="field"
                  name="tonality"
                  defaultValue={arrange ? '' : (source?.tonality ?? '')}
                >
                  <option value="">Не указана</option>
                  {(['major', 'minor'] as const).map((mode) => (
                    <optgroup label={mode === 'major' ? 'Мажор' : 'Минор'} key={mode}>
                      {byMode[mode].map((key) => (
                        <option value={key} key={key}>
                          {keyName(key)} · {symbol(key)}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </label>
            </div>
            <fieldset className="studio-genres">
              <legend>Жанры и настроения · {tags.length} из 5</legend>
              {genreGroups.map((group) => (
                <div key={group.name}>
                  {group.tags.map((tag) => (
                    <label key={tag}>
                      <input
                        type="checkbox"
                        name="genres"
                        value={tag}
                        checked={tags.includes(tag)}
                        disabled={!tags.includes(tag) && tags.length >= 5}
                        onChange={(e) =>
                          setTags(e.target.checked ? [...tags, tag] : tags.filter((v) => v !== tag))
                        }
                      />
                      <span>{genres[tag]}</span>
                    </label>
                  ))}
                </div>
              ))}
            </fieldset>
            <h2>Файлы издания</h2>
            <p className="muted">
              {editing && source.pages > 0
                ? 'Предыдущие файлы сохранятся. Для замены прикрепите новую пару.'
                : 'Прикрепите оба файла или сохраните черновик без них.'}
            </p>
            <div className="studio-fields">
              <Attachment kind="pdf" />
              <Attachment kind="midi" />
            </div>
            <label className="studio-excerpt">
              <input
                type="checkbox"
                name="excerpt"
                defaultChecked={source?.excerpt}
                aria-labelledby="excerpt-label"
                aria-describedby="excerpt-hint"
              />
              <span>
                <strong id="excerpt-label">Учебный фрагмент</strong>
                <span id="excerpt-hint" className="muted">
                  Отметьте, если покупатель получит только отрывок. Для целой части сонаты или полной
                  аранжировки пометка не нужна. Превью создаётся отдельно.
                </span>
              </span>
            </label>
          </section>
          <CoverPicker value={cover} change={setCover} />
          <div className="studio-wide studio-consent">
            <label>
              <input type="checkbox" name="rights" required value="true" /> У меня есть права на публикацию и
              продажу этих нот и MIDI.
            </label>
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <div className="studio-actions">
              <button type="submit" className="primary" disabled={!cover}>
                {busy ? 'Сохраняем…' : 'Сохранить издание'}
              </button>
              <button type="button" className="secondary" onClick={back}>
                Отмена
              </button>
            </div>
          </div>
        </fieldset>
      </form>
    </div>
  )
}
