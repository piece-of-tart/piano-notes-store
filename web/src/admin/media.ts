import type { Schema } from '../shared'

export type Asset = Schema['Asset']
export type AssetPage = { items: Asset[]; total: number }
export const kinds = {
  cover: 'Обложка',
  portrait: 'Портрет',
  illustration: 'Иллюстрация',
  banner: 'Баннер',
}
export type Kind = keyof typeof kinds
export const statuses = {
  pending: 'В очереди',
  processing: 'В обработке',
  ready: 'Готово',
  failed: 'Ошибка обработки',
}

export function processing(asset: Asset) {
  return !asset.deletedAt && (asset.status === 'pending' || asset.status === 'processing')
}

export function imageError(file: Pick<File, 'type' | 'size'>) {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) return 'Выберите JPEG, PNG или WebP.'
  if (!file.size) return 'Файл пуст.'
  if (file.size > 12 * 1024 ** 2) return 'Файл больше 12 МиБ.'
  return undefined
}

export function fileSize(bytes: number) {
  return bytes >= 1024 ** 2
    ? (bytes / 1024 ** 2).toLocaleString('ru-RU', { maximumFractionDigits: 1 }) + ' МиБ'
    : Math.ceil(bytes / 1024) + ' КиБ'
}

export type Crop = { ratio: number; zoom: number; x: number; y: number }
export const original: Crop = { ratio: 0, zoom: 1, x: 50, y: 50 }

// The preview and upload use the same integer source pixels, including at the edges.
export function cropArea(width: number, height: number, { ratio, zoom, x, y }: Crop) {
  const aspect = ratio || width / height
  const w = Math.max(1, Math.round(Math.min(width, height * aspect) / zoom))
  const h = Math.max(1, Math.round(Math.min(height, width / aspect) / zoom))
  return { x: Math.round(((width - w) * x) / 100), y: Math.round(((height - h) * y) / 100), w, h }
}
