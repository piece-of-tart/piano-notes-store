import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
  ArrowLeft,
  ArrowUpFromLine,
  BookOpen,
  Check,
  ChevronDown,
  FileMusic,
  FileText,
  History,
  LoaderCircle,
  Pencil,
  Plus,
  RefreshCw,
  Send,
  X,
} from 'lucide-react'
import { api, editionCredit, post, price, Cover, levels, type User, type Score, type Order } from '../shared'
import { genres, genreGroups, type Genre } from '../genres'
import { byMode, keyName, symbol } from '../tonality/keys'
import { RequestSummary } from '../Requests'
import { CorrectionQueue, type OpenEdition } from '../corrections/CorrectionQueue'
import './studio.css'

const states = {
  draft: 'Черновик',
  processing: 'Обработка файлов',
  ready: 'Файлы готовы',
  in_review: 'На проверке',
  published: 'В продаже',
  unlisted: 'Снято с продажи',
}
const actions = {
  submit: 'Отправить на проверку',
  approve: 'Одобрить',
  reject: 'Отклонить',
  unlist: 'Снять с продажи',
}
type Action = keyof typeof actions
type Editor = { source?: Score; arrange?: boolean }
type StudioProps = { user: User; openScore: OpenEdition }

function canEdit(score: Score) {
  return score.state === 'draft' || score.state === 'ready'
}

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

function EditionForm({
  source,
  arrange,
  back,
  saved,
}: Editor & { back: () => void; saved: (s: Score) => void }) {
  const editing = source && canEdit(source)
  const [tags, setTags] = useState<Genre[]>(source?.genres ?? [])
  const occupied = arrange ? (source?.arrangements?.map((a) => a.level) ?? [source?.level]) : []
  const initialLevel = arrange ? [1, 2, 3].find((level) => !occupied.includes(level)) : source?.level
  const [cover, setCover] = useState(source?.cover || 1)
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
    const body = new FormData(e.currentTarget)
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
          <fieldset className="studio-covers">
            <legend>Обложка</legend>
            <div className="studio-cover-preview">
              <Cover n={cover} />
            </div>
            <div className="studio-choices">
              {Array.from({ length: 36 }, (_, i) => (
                <label key={i} className={cover === i + 1 ? 'studio-chosen' : ''}>
                  <input
                    type="radio"
                    name="cover"
                    value={i + 1}
                    aria-label={'Обложка ' + (i + 1)}
                    checked={cover === i + 1}
                    onChange={() => setCover(i + 1)}
                  />
                  <Cover n={i + 1} />
                  {cover === i + 1 && <Check size={18} aria-hidden />}
                </label>
              ))}
            </div>
          </fieldset>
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
              <button type="submit" className="primary">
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

type RowProps = {
  score: Score
  moderator: boolean
  openScore: StudioProps['openScore']
  edit: (source: Score, arrange?: boolean) => void
  updated: (score: Score) => void
}

function Edition({ score: s, moderator, openScore, edit, updated }: RowProps) {
  const [decision, setDecision] = useState<Action | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function send(action: Action, reason = '') {
    setError('')
    setBusy(true)
    try {
      const result = await post<Score>('/scores/' + s.id + '/' + action, { reason })
      setDecision(null)
      updated(result)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <article className="studio-row">
      <div className="studio-item">
        <div className="studio-thumbnail">
          <Cover n={s.cover} />
        </div>
        <div className="studio-info">
          <h2>{s.title}</h2>
          <p>
            {s.composer}
            {s.arranger && ' · Аранж. ' + s.arranger}
          </p>
          <p className="muted">
            {levels[s.level]}
            {s.tonality && ' · ' + keyName(s.tonality)}
            {s.pages > 0 && ' · ' + s.pages + ' стр.'} · {s.price === 0 ? 'Бесплатно' : price(s.price)}
          </p>
          {s.excerpt && <span className="studio-excerpt-tag">Учебный фрагмент</span>}
        </div>
        <div className={'studio-state studio-' + s.state}>
          {s.state === 'processing' && <LoaderCircle size={16} aria-hidden />}
          {s.state === 'published' && s.price === 0 ? 'Опубликовано' : states[s.state]}
        </div>
        <div className="studio-actions">
          {s.pages > 0 && (
            <button className="secondary" onClick={() => openScore(s)}>
              <BookOpen size={16} /> Просмотр
            </button>
          )}
          {!moderator && (
            <>
              {canEdit(s) && (
                <button className="secondary" disabled={busy} onClick={() => edit(s)}>
                  <Pencil size={15} /> Редактировать
                </button>
              )}
              {s.state === 'ready' && (
                <button className="primary" disabled={busy} onClick={() => send('submit')}>
                  <Send size={15} /> {actions.submit}
                </button>
              )}
              {s.state === 'published' && (s.arrangements?.length ?? 1) < 3 && (
                <button className="secondary" onClick={() => edit(s, true)}>
                  <Plus size={16} /> Аранжировка
                </button>
              )}
              {(s.state === 'published' || s.state === 'unlisted') && (
                <button className="secondary" onClick={() => edit(s)}>
                  <Plus size={16} /> Новая версия
                </button>
              )}
            </>
          )}
          {moderator && !decision && (
            <>
              {s.state === 'in_review' && (
                <>
                  <button className="secondary" onClick={() => setDecision('reject')}>
                    {actions.reject}
                  </button>
                  <button className="primary" onClick={() => setDecision('approve')}>
                    {actions.approve}
                  </button>
                </>
              )}
              {s.state === 'published' && (
                <button className="secondary" onClick={() => setDecision('unlist')}>
                  {actions.unlist}
                </button>
              )}
            </>
          )}
        </div>
      </div>
      {s.reason && <p className="studio-reason">{s.reason}</p>}
      {!!s.history?.length && (
        <details>
          <summary>
            <History size={15} /> История решений <ChevronDown size={16} />
          </summary>
          <ul>
            {s.history.map((entry, i) => (
              <li key={i}>{entry}</li>
            ))}
          </ul>
        </details>
      )}
      {decision && (
        <form
          className="studio-decision"
          onSubmit={(e) => {
            e.preventDefault()
            send(decision, String(new FormData(e.currentTarget).get('reason')).trim())
          }}
        >
          {decision === 'approve' && (
            <p className="studio-verify">
              {s.excerpt
                ? 'Продавец указал, что это учебный фрагмент. Сверьте начало и конец отрывка в PDF и MIDI.'
                : 'Пометки о фрагменте нет. Проверьте, что в PDF и MIDI есть вся заявленная пьеса или часть цикла.'}
            </p>
          )}
          <label>
            {decision === 'approve' ? 'Комментарий для продавца (необязательно)' : 'Причина для продавца'}
            <textarea
              autoFocus
              className="field"
              name="reason"
              maxLength={1000}
              rows={2}
              required={decision !== 'approve'}
            />
          </label>
          <div className="studio-actions">
            <button className="primary" disabled={busy}>
              {decision === 'approve' ? 'Опубликовать' : actions[decision]}
            </button>
            <button
              type="button"
              className="secondary"
              disabled={busy}
              onClick={() => {
                setDecision(null)
                setError('')
              }}
            >
              Отмена
            </button>
          </div>
        </form>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </article>
  )
}

function Sales({ orders }: { orders: Order[] }) {
  if (!orders.length) return <p className="studio-empty">Здесь появятся оплаченные заказы.</p>
  return (
    <section className="studio-sales">
      <h2>Сумма продаж · {price(orders.reduce((sum, o) => sum + o.amount, 0))}</h2>
      <p className="muted">Тестовые платежи без реальных списаний и выплат.</p>
      {orders.map((order) => (
        <article key={order.id}>
          <div>
            <strong>{order.title}</strong>
            <p className="muted">
              {levels[order.level]} уровень{editionCredit(order) && ' · ' + editionCredit(order)}
            </p>
            <p className="muted">
              Заказ № {order.id.slice(0, 8)} ·{' '}
              {new Date(order.createdAt).toLocaleString('ru-RU', { dateStyle: 'medium', timeStyle: 'short' })}
            </p>
          </div>
          <b>{price(order.amount)}</b>
        </article>
      ))}
    </section>
  )
}

export function Studio({ user, openScore }: StudioProps) {
  const moderator = user.role === 'moderator'
  const [tab, setTab] = useState(moderator ? 'queue' : 'all')
  const [editor, setEditor] = useState<Editor | null>(null)
  const [scores, setScores] = useState<Score[]>([])
  const [sales, setSales] = useState<Order[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [revision, setRevision] = useState(0)
  const header = useRef<HTMLDivElement>(null)
  function refresh() {
    setRevision((n) => n + 1)
  }
  function showEditor(value: Editor | null) {
    setEditor(value)
    setNotice('')
    header.current?.scrollIntoView()
  }

  useEffect(() => {
    const controller = new AbortController()
    const signal = controller.signal
    let timer: number | undefined
    async function load() {
      try {
        if (tab === 'sales') {
          setSales(await api<Order[]>('/sales', { signal }))
        } else {
          const result = await api<Score[]>(moderator ? '/moderation' : '/studio', { signal })
          setScores(result)
          if (result.some((s) => s.state === 'processing')) timer = window.setTimeout(load, 1500)
        }
        setError('')
      } catch (e) {
        if (!signal.aborted) setError((e as Error).message)
      } finally {
        if (!signal.aborted) setLoading(false)
      }
    }
    if (!editor && tab !== 'requests' && tab !== 'corrections') load()
    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [moderator, user.id, revision, tab, editor])

  const queue = scores.filter((s) => s.state === 'in_review')
  const active = scores.filter((s) => s.state === 'published')
  const pending = scores.filter((s) => !['published', 'unlisted'].includes(s.state))
  const tabs: [string, string, Score[]][] = moderator
    ? [
        ['queue', 'На проверке', queue],
        ['active', 'В продаже', active],
        ['requests', 'Заявки', []],
        ['corrections', 'Замечания', []],
      ]
    : [
        ['all', 'Мои ноты', scores],
        ['pending', 'В работе', pending],
        ['sales', 'Продажи', []],
        ['corrections', 'Замечания', []],
      ]
  const rows = tabs.find(([name]) => name === tab)?.[2] || []
  if (user.role === 'buyer')
    return (
      <div className="wrap studio">
        <h1>Нет доступа к кабинету</h1>
      </div>
    )
  return (
    <div className="wrap studio" ref={header}>
      {editor ? (
        <EditionForm
          source={editor.source}
          arrange={editor.arrange}
          back={() => showEditor(null)}
          saved={(s) => {
            showEditor(null)
            setTab('all')
            setScores((old) => [s, ...old.filter((i) => i.id !== s.id)])
            setNotice(
              s.state === 'draft'
                ? 'Черновик сохранён.'
                : s.state === 'ready'
                  ? 'Изменения сохранены. Издание можно отправить на проверку.'
                  : 'Издание сохранено. После обработки отправьте его на проверку.',
            )
          }}
        />
      ) : (
        <>
          <div className="studio-heading">
            <h1>{moderator ? 'Модерация' : 'Кабинет продавца'}</h1>
            {!moderator && (
              <button className="primary" onClick={() => showEditor({})}>
                <Plus size={19} /> Добавить ноты
              </button>
            )}
          </div>
          <div className="studio-tabs">
            {tabs.map(([name, label, list]) => (
              <button
                key={name}
                aria-pressed={tab === name}
                onClick={() => {
                  setTab(name)
                  setLoading(true)
                  setNotice('')
                  refresh()
                }}
              >
                {label}
                {name !== 'sales' && name !== 'requests' && name !== 'corrections' && (
                  <span>{list.length}</span>
                )}
              </button>
            ))}
            <button
              className="studio-sync"
              onClick={() => {
                setLoading(true)
                setNotice('')
                refresh()
              }}
              aria-label="Обновить список"
              title="Обновить"
            >
              <RefreshCw size={17} />
            </button>
          </div>
          {notice && (
            <p className="studio-notice" role="status">
              {notice}
            </p>
          )}
          {error && tab !== 'requests' && tab !== 'corrections' && (
            <p className="error" role="alert">
              {error}{' '}
              <button className="studio-link" onClick={refresh}>
                Повторить
              </button>
            </p>
          )}
          {tab === 'corrections' ? (
            <CorrectionQueue key={user.id + ':' + revision} user={user} openScore={openScore} />
          ) : moderator && tab === 'requests' ? (
            <RequestSummary key={revision} />
          ) : loading ? (
            <p className="studio-empty" role="status">
              Загрузка…
            </p>
          ) : tab === 'sales' ? (
            <Sales orders={sales} />
          ) : rows.length ? (
            rows.map((s) => (
              <Edition
                key={s.id}
                score={s}
                moderator={moderator}
                openScore={openScore}
                edit={(source, arrange) => showEditor({ source, arrange })}
                updated={(result) => {
                  setScores((old) => old.map((item) => (result.id === item.id ? result : item)))
                  setNotice(
                    '«' +
                      result.title +
                      '» · ' +
                      (result.state === 'draft' ? 'Возвращено продавцу' : states[result.state]),
                  )
                  refresh()
                }}
              />
            ))
          ) : (
            !error && (
              <p className="studio-empty">
                {moderator
                  ? 'В этом разделе пока нет изданий.'
                  : tab === 'pending'
                    ? 'Нет изданий в работе.'
                    : 'Добавьте первые ноты для фортепиано.'}
              </p>
            )
          )}
        </>
      )}
    </div>
  )
}
