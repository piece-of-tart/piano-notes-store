import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { CheckCircle2, Flag, X } from 'lucide-react'
import type { Playback } from '../Playback'
import { ApiError, editionCredit, levels, type Schema, type Score } from '../shared'
import {
  outcomes,
  placeLabel,
  positionLabel,
  problems,
  submitCorrection,
  useCorrections,
  type Correction,
} from './shared'
import './corrections.css'

export type CorrectionPlace = { scoreId: string; page: number; positionMs?: number }
type Props = {
  score: Score
  page: number
  p: Playback
  onSignIn?: (place: CorrectionPlace) => void
  resume?: CorrectionPlace
  onResume?: () => void
}

// Page turns and the player clock are independent. Freeze both at the click.
function capture({ score, page, p }: Props): CorrectionPlace {
  const ms = Math.floor(p.position)
  const timed = p.current(score) && p.duration > 0 && p.status !== 'error' && ms >= 0 && ms < score.durationMs
  return { scoreId: score.id, page, positionMs: timed ? ms : undefined }
}

const reportTitle = 'Сообщить об ошибке'

export function CorrectionControl(props: Props) {
  const { score, p, onSignIn } = props
  if (!score.owned || (score.state !== 'published' && score.state !== 'unlisted')) return null
  if (!p.userId)
    return onSignIn ? (
      <div className="correction-control">
        <button type="button" onClick={() => onSignIn(capture(props))}>
          <Flag aria-hidden size={15} /> {reportTitle}
        </button>
      </div>
    ) : null
  return <ReaderCorrections key={p.userId + ':' + score.id} {...props} account={p.userId} />
}

function ReaderCorrections(props: Props & { account: string }) {
  const { account, score, resume, onResume } = props
  const path = '/scores/' + score.id + '/corrections'
  const { items, error, retry, update } = useCorrections(path, account)
  const [dialog, show] = useState<CorrectionPlace | { sent?: Correction } | undefined>(() =>
    resume?.scoreId === score.id ? resume : undefined,
  )
  const reviewing = dialog && !('scoreId' in dialog)
  const sent = reviewing && dialog.sent
  const report = useRef<HTMLButtonElement>(null)
  const history = useRef<HTMLButtonElement>(null)
  const returnTo = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => {
    const trigger = returnTo.current
    if (dialog || !trigger) return
    returnTo.current = null
    trigger.focus({ preventScroll: true })
    trigger.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [dialog])
  useEffect(() => {
    if (resume?.scoreId === score.id) onResume?.()
  }, [resume, onResume, score.id])
  // A staff preview grants file access without necessarily granting the
  // right to send a reader's report. The API makes this distinction.
  if (error instanceof ApiError && [403, 404].includes(error.status)) return null
  function close() {
    returnTo.current = reviewing && !sent ? history.current : report.current
    show(undefined)
  }
  return (
    <div className="correction-control">
      <button type="button" ref={report} onClick={() => show(capture(props))}>
        <Flag aria-hidden size={15} /> {reportTitle}
      </button>
      {!!items?.length && (
        <button
          type="button"
          ref={history}
          aria-label="Мои замечания"
          onClick={() => {
            show({})
            retry()
          }}
        >
          Мои · {items.length}
        </button>
      )}
      {dialog && (
        <CorrectionDialog title={reviewing ? 'Мои замечания' : reportTitle} close={close}>
          <div className="correction-edition">
            <b>{score.title}</b>
            <p>{score.composer}</p>
            <p>
              {levels[score.level]} уровень · {score.pages} стр. · Издание № {score.id.slice(-8)}
            </p>
            {editionCredit(score) && <p>{editionCredit(score)}</p>}
          </div>
          {error ? (
            <p role="alert" className="error">
              {error.message}{' '}
              <button type="button" className="link" onClick={retry}>
                Повторить
              </button>
            </p>
          ) : !items ? (
            <p role="status">Загружаем замечания…</p>
          ) : reviewing ? (
            <>
              {sent && (
                <p className="correction-sent" role="status">
                  <CheckCircle2 size={19} aria-hidden /> Отправлено редактору · № {sent.id.slice(0, 8)}
                </p>
              )}
              <ul className="correction-history" aria-label="Замечания к изданию">
                {items.map((item) => (
                  <li key={item.id}>
                    <b>{problems[item.kind]}</b>
                    <p>{placeLabel(item)}</p>
                    <span>
                      № {item.id.slice(0, 8)} · {outcomes[item.status]}
                    </span>
                  </li>
                ))}
              </ul>
              {items.some((item) => item.status === 'confirmed') && (
                <p>Редактор подтвердил ошибку и передал замечание продавцу. Исправление может выйти позже.</p>
              )}
              <button type="button" className="secondary" onClick={close}>
                Вернуться к нотам
              </button>
            </>
          ) : (
            <ReportForm
              place={dialog}
              path={path}
              account={account}
              pages={score.pages}
              done={(item) => {
                update(item)
                show((current) => (current === dialog ? { sent: item } : current))
              }}
            />
          )}
        </CorrectionDialog>
      )}
    </div>
  )
}

function CorrectionDialog({
  title,
  children,
  close,
}: {
  title: string
  children: ReactNode
  close: () => void
}) {
  const node = useRef<HTMLDialogElement>(null)
  // Release the top layer before React removes the portal. The reader can
  // then restore keyboard focus during the same commit, even after sign-in.
  useLayoutEffect(() => {
    const dialog = node.current!
    return () => dialog.close()
  }, [])
  // When returning from sign-in, the reader's parent opens in a layout effect.
  // Wait for that dialog to become modal before showing ours on top.
  useEffect(() => {
    node.current?.showModal()
  }, [])
  useEffect(() => {
    node.current?.scrollTo(0, 0)
    node.current?.querySelector('h2')?.focus({ preventScroll: true })
  }, [title])
  return createPortal(
    <dialog
      className="correction-dialog"
      ref={node}
      aria-label={title}
      onKeyDown={(e) => e.stopPropagation()}
      onCancel={(e) => {
        e.preventDefault()
        e.stopPropagation()
        close()
      }}
    >
      <div className="correction-title">
        <h2 tabIndex={-1}>{title}</h2>
        <button type="button" className="icon" aria-label="Закрыть замечания" onClick={close}>
          <X />
        </button>
      </div>
      {children}
    </dialog>,
    document.body,
  )
}

function ReportForm({
  place,
  path,
  account,
  pages,
  done,
}: {
  place: CorrectionPlace
  path: string
  account: string
  pages: number
  done: (item: Correction) => void
}) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  // The key survives a lost response and retries of this form.
  const attempt = useRef<{ key: string; fields: string }>(null)
  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const fields = new FormData(event.currentTarget)
    type Input = Schema['CorrectionInput']
    const data: Omit<Input, 'key'> = {
      kind: fields.get('kind') as Input['kind'],
      page: Number(fields.get('page')),
      bar: Number(fields.get('bar')) || undefined,
      hand: (fields.get('hand') || undefined) as Input['hand'],
      positionMs: fields.has('time') ? place.positionMs : undefined,
    }
    const signature = JSON.stringify(data)
    if (attempt.current?.fields !== signature)
      attempt.current = {
        key: crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-'),
        fields: signature,
      }
    setBusy(true)
    setError('')
    try {
      done(await submitCorrection(path, account, { ...data, key: attempt.current.key }))
    } catch (e) {
      setBusy(false)
      setError((e as Error).message)
    }
  }
  return (
    <form onSubmit={send}>
      <fieldset disabled={busy}>
        <label>
          В чём проблема?
          <select className="field" name="kind" required defaultValue="">
            <option disabled value="">
              Выберите причину
            </option>
            {Object.entries(problems).map(([key, text]) => (
              <option key={key} value={key}>
                {text}
              </option>
            ))}
          </select>
        </label>
        <div className="correction-numbers">
          <label>
            Страница
            <input
              className="field"
              name="page"
              type="number"
              inputMode="numeric"
              min={1}
              max={pages}
              defaultValue={place.page}
              required
            />
          </label>
          <label>
            Такт
            <input
              className="field"
              name="bar"
              type="number"
              inputMode="numeric"
              min={1}
              max={9999}
              placeholder="Необязательно"
            />
          </label>
        </div>
        <label>
          Рука
          <select className="field" name="hand">
            <option value="">Не указывать</option>
            <option value="left">Левая</option>
            <option value="right">Правая</option>
          </select>
        </label>
        {place.positionMs !== undefined && (
          <label className="correction-time">
            <input name="time" type="checkbox" defaultChecked />
            Время записи {positionLabel(place.positionMs)}
          </label>
        )}
        <p>Редактор проверит это место. Ответ появится в разделе «Мои замечания» под нотами.</p>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <button className="primary">{busy ? 'Отправляем…' : 'Отправить редактору'}</button>
      </fieldset>
    </form>
  )
}
