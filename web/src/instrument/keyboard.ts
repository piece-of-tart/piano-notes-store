import type { Schema } from '../shared'

export type Keys = Schema['Keyboard']

// Ranges are examples. A key count alone cannot identify the bottom note.
export const fullPiano = { low: 21, high: 108 }
export const presets: Keys[] = [
  { low: 36, high: 84 },
  { low: 36, high: 96 },
  { low: 28, high: 103 },
  fullPiano,
]

export const keyCode = ({ low, high }: Keys) => low + '-' + high
export function readKeys(source: string | null) {
  if (!source || !/^\d{1,3}-\d{1,3}$/.test(source)) return
  const [low, high] = source.split('-').map(Number)
  if (low < high && high < 128) return { low, high }
  return undefined
}

const storage = 'pianoforma.instrument'
export function catalogKeys() {
  if (location.pathname === '/') return readKeys(new URLSearchParams(location.search).get('keys'))
  return undefined
}
export function currentKeys() {
  const filter = catalogKeys()
  if (filter) return filter
  try {
    return readKeys(localStorage.getItem(storage)) ?? fullPiano
  } catch {
    return fullPiano
  }
}
export function rememberKeys(keys: Keys) {
  try {
    localStorage.setItem(storage, keyCode(keys))
  } catch {
    // The current selection also works with storage disabled.
  }
  window.dispatchEvent(new CustomEvent(storage, { detail: keys }))
}
// A reader overlay and the recital planner can be open at the same time.
export function watchKeys(update: (value: Keys) => void) {
  const here = (event: Event) => update((event as CustomEvent<Keys>).detail)
  const elsewhere = (event: StorageEvent) => {
    if (event.key === storage || event.key === null) update(currentKeys())
  }
  window.addEventListener(storage, here)
  window.addEventListener('storage', elsewhere)
  return () => {
    window.removeEventListener(storage, here)
    window.removeEventListener('storage', elsewhere)
  }
}

const names = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B']
const russian = [
  'до',
  'до-диез',
  'ре',
  'ре-диез',
  'ми',
  'фа',
  'фа-диез',
  'соль',
  'соль-диез',
  'ля',
  'ля-диез',
  'си',
]
export const note = (n: number) => names[n % 12] + (Math.floor(n / 12) - 1)
export const noteLabel = (n: number) => note(n) + ' · ' + russian[n % 12]
export const spanLabel = ({ low, high }: Keys) => note(low) + '–' + note(high)
export function keyCount({ low, high }: Keys) {
  const n = high - low + 1
  const last = n % 10
  const suffix = n % 100 >= 11 && n % 100 <= 14 ? '' : last === 1 ? 'а' : last >= 2 && last <= 4 ? 'и' : ''
  return n + ' клавиш' + suffix
}
export function mismatch(piece: Keys, instrument: Keys) {
  const low = piece.low < instrument.low
  const high = piece.high > instrument.high
  if (low && high) return 'Не хватает басов и верхних нот'
  if (low && piece.low + 1 === instrument.low)
    return 'Не хватает ' + russian[piece.low % 12] + ' (' + note(piece.low) + ')'
  if (high && piece.high - 1 === instrument.high)
    return 'Не хватает ' + russian[piece.high % 12] + ' (' + note(piece.high) + ')'
  if (low) return 'Нужны басы до ' + note(piece.low)
  if (high) return 'Нужны верхние ноты до ' + note(piece.high)
  return ''
}

export const notes = Array.from({ length: 128 }, (_, n) => n)
export const isBlack = (n: number) => names[n % 12].endsWith('♯')
