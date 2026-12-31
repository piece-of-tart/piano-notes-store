import { entries, guideData } from '../app/content'
import type { Article } from '../shared/editorial'
export type { Comparison } from '../shared/editorial'

export type Story = Article & { slug: string; title: string; art: number }
export const stories = entries.flatMap((item): Story[] =>
  item.kind === 'article' ? [{ ...item.body, slug: item.slug, title: item.title, art: item.assetId }] : [],
)

export const scene = guideData.scene
