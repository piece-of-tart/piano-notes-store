import { useState } from 'react'
import { Check, ChevronDown, Piano, TriangleAlert } from 'lucide-react'
import {
  type Keys,
  currentKeys,
  fullPiano,
  isBlack,
  keyCode,
  keyCount,
  mismatch,
  noteLabel,
  notes,
  presets,
  readKeys,
  spanLabel,
} from './keyboard'
import './keyboard.css'

// Different rows use a single scale so the hand positions can be compared.
// Extend beyond A0–C8 only if the instrument or the music needs it.
export function scaleFor(instrument: Keys, pieces: (Keys | undefined)[] = []) {
  const ranges = [fullPiano, instrument, ...pieces.filter((r): r is Keys => !!r)]
  const low = Math.min(...ranges.map((r) => r.low))
  const high = Math.max(...ranges.map((r) => r.high))
  return { low: low - Number(isBlack(low)), high: high + Number(isBlack(high)) }
}

export function Keyboard({ instrument, scale, piece }: { instrument: Keys; scale: Keys; piece?: Keys }) {
  const shown = notes.slice(scale.low, scale.high + 1)
  const whites = shown.filter((n) => !isBlack(n))
  const keys = shown.map((n) => {
    const black = isBlack(n)
    const x = 10 * whites.indexOf(black ? n + 1 : n)
    const inside = n >= instrument.low && n <= instrument.high
    const used = piece && n >= piece.low && n <= piece.high
    const fill = used ? (inside ? 'in-range' : 'out-range') : inside ? 'available' : 'outside'
    return (
      <rect
        className={fill + (black ? ' sharp' : '')}
        x={x + (black ? -3 : 0.35)}
        width={black ? 6 : 9.3}
        height={black ? 24 : 38}
        rx={1.3}
        key={n}
      />
    )
  })
  return (
    <svg
      aria-hidden="true"
      className="piano-scale"
      viewBox={'0 0 ' + whites.length * 10 + ' 38'}
      preserveAspectRatio="none"
    >
      {keys.filter((_, i) => !isBlack(shown[i]))}
      {keys.filter((_, i) => isBlack(shown[i]))}
    </svg>
  )
}

export function InstrumentPicker({ value, change }: { value: Keys; change: (keys: Keys) => void }) {
  const [custom, setCustom] = useState(!presets.some((keys) => keyCode(keys) === keyCode(value)))
  return (
    <div className="instrument-picker">
      <label>
        <Piano size={18} />
        Мой инструмент
        <select
          aria-label="Диапазон клавиатуры"
          value={custom ? 'custom' : keyCode(value)}
          onChange={(e) => {
            const parsed = readKeys(e.target.value)
            setCustom(!parsed)
            if (parsed) change(parsed)
          }}
        >
          {presets.map((keys) => (
            <option key={keyCode(keys)} value={keyCode(keys)}>
              {keyCount(keys)} · {spanLabel(keys)}
            </option>
          ))}
          <option value="custom">Свой диапазон</option>
        </select>
      </label>
      {custom && (
        <div className="key-limits">
          {(['low', 'high'] as const).map((edge) => (
            <label key={edge}>
              {edge === 'low' ? 'Нижняя нота' : 'Верхняя нота'}
              <select
                value={value[edge]}
                onChange={(e) => change({ ...value, [edge]: Number(e.target.value) })}
              >
                {notes.map((n) => (
                  <option key={n} value={n} disabled={edge === 'low' ? n >= value.high : n <= value.low}>
                    {noteLabel(n)}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
      )}
    </div>
  )
}

export function RangeInfo({ instrument, piece, scale }: { instrument: Keys; piece?: Keys; scale: Keys }) {
  if (!piece) return <span className="range-info">Диапазон пока неизвестен</span>
  const problem = mismatch(piece, instrument)
  return (
    <>
      <Keyboard instrument={instrument} scale={scale} piece={piece} />
      <span className="range-info">
        <b title={noteLabel(piece.low) + ' — ' + noteLabel(piece.high)}>{spanLabel(piece)}</b>
        <span className={problem ? 'needs-keys' : ''}>
          {problem ? <TriangleAlert size={14} /> : <Check size={15} />}
          {problem || 'Клавиш хватает'}
        </span>
      </span>
    </>
  )
}

export function InstrumentFilter({ active, apply }: { active?: Keys; apply: (keys?: Keys) => void }) {
  const [value, setValue] = useState(active ?? currentKeys)
  return (
    <div className="instrument-filter">
      <h2>Подбор по клавишам</h2>
      <p>Покажем пьесы, которые целиком помещаются на вашей клавиатуре без переноса нот на октаву.</p>
      <InstrumentPicker value={value} change={setValue} />
      <Keyboard instrument={value} scale={scaleFor(value)} />
      <div className="range-info">
        <b>{spanLabel(value)}</b>
        <span>{keyCount(value)}</span>
      </div>
      <p>
        Сверьте крайние ноты со своим инструментом. Здесь C4 — до первой октавы. Диапазон пьесы определяем по
        MIDI.
      </p>
      <button type="button" className="primary" onClick={() => apply(value)}>
        Показать подходящие ноты
      </button>
      {active && (
        <button type="button" className="link" onClick={() => apply()}>
          Снять ограничение по клавишам
        </button>
      )}
    </div>
  )
}

export function KeysButton({ active, open }: { active?: Keys; open: () => void }) {
  return (
    <button
      type="button"
      className={'choice keys-filter' + (active ? ' active' : '')}
      title="Подбор по диапазону клавиатуры"
      aria-label={active ? 'Клавиши · ' + spanLabel(active) : 'Клавиши'}
      aria-haspopup="dialog"
      onClick={open}
    >
      <Piano size={18} />
      <span>{active ? spanLabel(active) : 'Клавиши'}</span>
      <ChevronDown size={16} />
    </button>
  )
}
