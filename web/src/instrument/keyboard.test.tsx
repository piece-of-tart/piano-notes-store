import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { Keyboard, RangeInfo, scaleFor } from './Keyboard'
import { fullPiano, keyCode, keyCount, mismatch, note, presets, readKeys, spanLabel } from './keyboard'

describe('Диапазон клавиатуры', () => {
  it('показывает реальные границы и считает обе крайние клавиши', () => {
    expect(presets.map(keyCount)).toEqual(['49 клавиш', '61 клавиша', '76 клавиш', '88 клавиш'])
    expect(presets.map(spanLabel)).toEqual(['C2–C6', 'C2–C7', 'E1–G7', 'A0–C8'])
    expect([0, 35, 60, 85, 127].map(note)).toEqual(['C-1', 'B1', 'C4', 'C♯6', 'G9'])
    for (const preset of presets) expect(readKeys(keyCode(preset))).toEqual(preset)
    expect(keyCount({ low: 20, high: 31 })).toBe('12 клавиш')
    expect(keyCount({ low: 20, high: 42 })).toBe('23 клавиши')
  })
  it('отклоняет неверный диапазон из ссылки или сохранённой настройки', () => {
    for (const code of [
      null,
      '',
      '12',
      '-1-60',
      '20-128',
      '60-60',
      '96-36',
      '36-96a',
      '60.5-80',
      '21-36-48',
    ]) {
      expect(readKeys(code)).toBeUndefined()
    }
    expect(readKeys('0-127')).toEqual({ low: 0, high: 127 })
  })
  it('различает инструменты с одинаковым количеством клавиш', () => {
    const piece = { low: 35, high: 85 }
    expect(mismatch(piece, { low: 36, high: 96 })).toBe('Не хватает си (B1)')
    expect(mismatch(piece, { low: 35, high: 95 })).toBe('')
    expect(mismatch(piece, piece)).toBe('')
    expect(mismatch(piece, { low: 20, high: 84 })).toContain('C♯6')
    expect(mismatch(piece, { low: 43, high: 72 })).toContain('верхних')
  })
  it('рисует 88 клавиш в одном масштабе и отмечает выход за границу', () => {
    const instrument = presets[1]
    const piece = { low: 35, high: 85 }
    const scale = scaleFor(instrument, [piece])
    expect(scale).toEqual(fullPiano)
    const markup = renderToStaticMarkup(<Keyboard instrument={instrument} scale={scale} piece={piece} />)
    expect(markup.match(/<rect /g)).toHaveLength(88)
    expect(markup.match(/ sharp/g)).toHaveLength(36)
    expect(markup.match(/class="out-range/g)).toHaveLength(1)
    expect(markup.match(/class="in-range/g)).toHaveLength(50)
  })
  it('не обрезает крайние диезы и не додумывает диапазон, если MIDI ещё не обработан', () => {
    expect(scaleFor(fullPiano, [{ low: 1, high: 126 }])).toEqual({ low: 0, high: 127 })
    const missing = renderToStaticMarkup(<RangeInfo instrument={fullPiano} scale={fullPiano} />)
    expect(missing).toContain('Диапазон пока неизвестен')
    expect(missing).not.toContain('Клавиш хватает')
  })
})
