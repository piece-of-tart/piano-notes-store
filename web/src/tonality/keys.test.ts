import { expect, it } from 'vitest'
import { byMode, isTonality, keyName, readTonality, symbol, tonic } from './keys'
import editions from '../../../internal/market/tonalities.json'
import studio from '../../../internal/media/scores/catalog.json'
import classics from '../../../internal/media/classical/catalog.json'
import versions from '../../../internal/media/arrangements/catalog.json'

it('accepts all supported exact spellings in both modes and preserves sharps in URLs', () => {
  const keys = [...byMode.major, ...byMode.minor]
  expect(new Set(keys).size).toBe(42)
  for (const key of keys) {
    expect(isTonality(key)).toBe(true)
    const query = new URLSearchParams({ tonality: key })
    expect(readTonality(new URLSearchParams(query.toString()))).toBe(key)
    expect(keyName(key)).toContain(key.endsWith('m') ? 'минор' : 'мажор')
  }
  expect(tonic('G#m')).toBe('Соль♯')
  expect(symbol('Bbm')).toBe('B♭m')
  expect(keyName('Bbm')).toBe('Си-бемоль минор')
  expect(keyName('C#')).toBe('До-диез мажор')
  expect(keyName('Db')).toBe('Ре-бемоль мажор')
  for (const mode of ['major', 'minor'])
    expect(readTonality(new URLSearchParams({ tonality: mode }))).toBe(mode)
  for (const query of [
    'tonality=',
    'tonality=bb',
    'tonality=major&tonality=C',
    'tonality=D%23%23',
    'keys=36-96',
    'tonality=__proto__',
  ]) {
    expect(readTonality(new URLSearchParams(query))).toBe('')
  }
})

it('uses the exact movements and adaptations, including editions with misleading MIDI metadata', () => {
  const numbers = [...studio.map((_, i) => i + 1), ...[...classics, ...versions].map((s) => s.number)]
  expect(
    Object.keys(editions)
      .map(Number)
      .sort((a, b) => a - b),
  ).toEqual(numbers.sort((a, b) => a - b))
  expect(new Set(Object.values(editions)).size).toBeGreaterThanOrEqual(22)
  expect(editions).toMatchObject({
    16: 'Em',
    128: 'Em',
    129: 'F',
    130: 'G',
    1: 'Am',
    18: 'Bm',
    31: 'Fm',
    32: 'Gm',
    36: 'Ab',
    40: 'C',
    49: 'Bm',
    71: 'Eb',
    81: 'F',
    83: 'Gm',
    89: 'Am',
    102: 'Am',
    103: 'Bm',
    122: 'Bbm',
  })
  for (const key of Object.values(editions)) expect(isTonality(key)).toBe(true)
})
