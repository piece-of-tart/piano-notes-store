import { stories, type Story } from './articles'
import { demoId } from '../collections'

// A work in a film article's listening list may be an independent example.
// Keep the editorial relationship distinct from the article's subject.
const priority = { Практика: 0, 'На слух': 1, 'В подборке': 2 }

type Headline = Pick<Story, 'slug' | 'title' | 'numbers' | 'linkLabel'>
export const headlines = stories.map(({ sections, ...head }) => ({
  ...head,
  minutes: Math.ceil(
    [head.lead, ...sections.flatMap((section) => section.text)].join(' ').split(/\s+/).length / 165,
  ),
}))
export const featured = headlines.slice(0, 3)
export const journalTitle = (path: string) =>
  headlines.find((item) => '/journal/' + item.slug === path)?.title ?? 'Журнал'

const byEdition = new Map<string, Headline[]>()
for (const story of headlines) {
  for (const number of story.numbers) {
    const id = demoId(number)
    const related = byEdition.get(id) ?? []
    related.push(story)
    byEdition.set(id, related)
  }
}

export function connectsStory(path: string, id: string): boolean {
  return byEdition.get(id)?.some((story) => '/journal/' + story.slug === path) ?? false
}

export function storiesForScore(id: string, path: string) {
  return (byEdition.get(id) ?? [])
    .filter((story) => '/journal/' + story.slug !== path)
    .sort((a, b) => priority[a.linkLabel] - priority[b.linkLabel])
}
