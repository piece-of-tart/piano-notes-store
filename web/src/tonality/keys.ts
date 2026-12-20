const letters: Record<string, string> = {
  C: 'До',
  D: 'Ре',
  E: 'Ми',
  F: 'Фа',
  G: 'Соль',
  A: 'Ля',
  B: 'Си',
}
const accidentals: Record<string, string> = { b: '-бемоль', '#': '-диез' }

export const modes = { major: 'Мажор', minor: 'Минор' } as const
export type Mode = keyof typeof modes

export function isTonality(key: string) {
  return /^[A-G][#b]?m?$/.test(key)
}
export function readTonality(search: URLSearchParams) {
  const values = search.getAll('tonality')
  const [key] = values
  return values.length === 1 && (key === 'major' || key === 'minor' || isTonality(key)) ? key : ''
}
export function symbol(key: string) {
  return key.replace('#', '♯').replace('b', '♭')
}
export function keyName(key: string) {
  if (key === 'major' || key === 'minor') return modes[key]
  if (!isTonality(key)) return ''
  return letters[key[0]] + (accidentals[key[1]] ?? '') + (key.endsWith('m') ? ' минор' : ' мажор')
}
export function tonic(key: string) {
  if (!isTonality(key)) return ''
  return letters[key[0]] + symbol(key.slice(1).replace('m', ''))
}

// Keep the precise spelling used by the edition. Offer enharmonic pairs
// separately. The last four spellings are uncommon in the seeded catalog.
const tonics = [
  'C',
  'Db',
  'C#',
  'D',
  'Eb',
  'D#',
  'E',
  'F',
  'F#',
  'Gb',
  'G',
  'Ab',
  'G#',
  'A',
  'Bb',
  'A#',
  'B',
  'Cb',
  'B#',
  'Fb',
  'E#',
]
export const byMode = {
  major: tonics,
  minor: tonics.map((n) => n + 'm'),
}
