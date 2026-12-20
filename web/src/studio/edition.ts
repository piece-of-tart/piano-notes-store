import type { Score } from '../shared'

export const states = {
  draft: 'Черновик',
  processing: 'Обработка файлов',
  ready: 'Файлы готовы',
  in_review: 'На проверке',
  published: 'В продаже',
  unlisted: 'Снято с продажи',
}

export function canEdit(score: Score) {
  return score.state === 'draft' || score.state === 'ready'
}
