import { useState } from 'react'
import { ChevronDown, CircleCheck, Clock, FileMusic, Timer } from 'lucide-react'
import './length.css'

export type LengthLimits = { maxPages?: number; maxDuration?: number; complete?: boolean }

export function LengthButton({ active, open }: { active: LengthLimits; open: () => void }) {
  const { maxPages, maxDuration, complete } = active
  const limits = [
    maxPages && `до ${maxPages} стр.`,
    maxDuration && `до ${maxDuration} с`,
    complete && 'без учебных фрагментов',
  ].filter(Boolean)
  const label = ['Длина', ...limits].join(' · ')
  return (
    <button
      type="button"
      className={'choice length-filter' + (limits.length ? ' active' : '')}
      title={limits.length ? label : 'Подбор по числу страниц и времени звучания'}
      aria-label={label}
      aria-haspopup="dialog"
      onClick={open}
    >
      <Clock size={17} />
      <span>Длина</span>
      <ChevronDown size={16} />
    </button>
  )
}

function Limit({
  name,
  value,
  change,
}: {
  name: 'maxPages' | 'maxDuration'
  value: string
  change: (value: string) => void
}) {
  const pages = name === 'maxPages'
  const title = pages ? 'Ноты' : 'Звучание'
  const presets = pages ? [1, 2, 4] : [60, 120, 180, 300]
  const any = pages ? 'Любые' : 'Любое'
  return (
    <div className="length-limit">
      <label>
        {pages ? <FileMusic size={17} /> : <Clock size={17} />}
        {title}
        <span>до</span>
        <input
          type="number"
          inputMode="numeric"
          aria-label={pages ? 'Ноты · Максимум страниц' : 'Звучание · Максимум секунд'}
          min={1}
          max={pages ? 500 : 900}
          step={1}
          placeholder="∞"
          value={value}
          onChange={(e) => change(e.target.value)}
        />
        {pages ? 'стр.' : 'сек.'}
      </label>
      <div className="length-options" role="radiogroup" aria-label={title + ', не более'}>
        {[0, ...presets].map((n) => (
          <label key={n}>
            <input
              type="radio"
              name={name}
              value={n || ''}
              checked={n ? Number(value) === n : value === ''}
              onChange={(e) => change(e.target.value)}
            />
            <span>{!n ? any : pages ? `${n} стр.` : `${n / 60} мин`}</span>
          </label>
        ))}
      </div>
    </div>
  )
}

export function LengthFilter({ active, apply }: { active: LengthLimits; apply: (v: LengthLimits) => void }) {
  const [pages, setPages] = useState(String(active.maxPages ?? ''))
  const [duration, setDuration] = useState(String(active.maxDuration ?? ''))
  const [complete, setComplete] = useState(!!active.complete)
  const minute = Number(pages) === 1 && Number(duration) === 60 && complete
  return (
    <form
      className="length-picker"
      onSubmit={(e) => {
        e.preventDefault()
        const limits: LengthLimits = {}
        if (pages) limits.maxPages = Number(pages)
        if (duration) limits.maxDuration = Number(duration)
        if (complete) limits.complete = true
        apply(limits)
      }}
    >
      <h2>Длина пьесы</h2>
      <button
        type="button"
        className="length-minute"
        aria-pressed={minute}
        onClick={() => {
          setPages(minute ? '' : '1')
          setDuration(minute ? '' : '60')
          setComplete(!minute)
        }}
      >
        {minute ? <CircleCheck size={22} /> : <Timer size={22} />}
        <span>
          <b>Минута без перелистывания</b>
          <small>1 стр. · до 1 мин · без фрагментов</small>
        </span>
      </button>
      <Limit name="maxPages" value={pages} change={setPages} />
      <Limit name="maxDuration" value={duration} change={setDuration} />
      <p>Время полной записи при скорости 1×. У платных нот превью короче.</p>
      <label className="length-complete">
        <input type="checkbox" checked={complete} onChange={(e) => setComplete(e.target.checked)} />
        Без учебных фрагментов
      </label>
      <button type="submit" className="primary">
        Показать подходящие ноты
      </button>
      {(active.maxPages || active.maxDuration || active.complete) && (
        <button type="button" className="link" onClick={() => apply({})}>
          Снять ограничения по длине
        </button>
      )}
    </form>
  )
}
