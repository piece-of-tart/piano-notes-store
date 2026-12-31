import type { Score } from './types'

export function editionCredit({ arranger, excerpt }: Pick<Score, 'arranger' | 'excerpt'>) {
  // Some older editorial credits already include the label in the printed text.
  return excerpt && !/^Учебный фрагмент(?: · |$)/.test(arranger)
    ? ['Учебный фрагмент', arranger].filter(Boolean).join(' · ')
    : arranger
}
export const levels = ['Все уровни', 'Начальный', 'Средний', 'Сложный']
export const price = (n: number) =>
  new Intl.NumberFormat('ru-RU', {
    style: 'currency',
    currency: 'RUB',
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(n / 100)
export const clock = (ms: number) =>
  Math.floor(ms / 60000) + ':' + String(Math.floor(ms / 1000) % 60).padStart(2, '0')
export const mediaUrl = (s: Score, key: string) => '/api/media/' + s.id + '/' + key
