import type { Schema } from './shared'
export type Genre = Schema['Genre']
export const genres: Record<Genre, string> = {
  classical: 'Классика',
  waltz: 'Вальс',
  dance: 'Танцы',
  study: 'Этюды',
  prelude: 'Прелюдии',
  sonata: 'Сонаты и сонатины',
  ragtime: 'Регтайм',
  minimalism: 'Минимализм',
  horror: 'Хоррор',
  calm: 'Спокойствие',
  lyrical: 'Лирика',
  dramatic: 'Драма',
  bright: 'Светлое',
  energetic: 'Энергия',
}
const keys = Object.keys(genres) as Genre[]
export const genreGroups = [
  { name: 'Жанры и формы', tags: keys.slice(0, keys.indexOf('horror')) },
  { name: 'Звучание и настроение', tags: keys.slice(keys.indexOf('horror')) },
]
export const isGenre = (s: string): s is Genre => Object.hasOwn(genres, s)
export const cues: Partial<Record<Genre, string>> = {
  horror: 'Для тревожной сцены. Прислушайтесь к низкому басу, резким акцентам и нарастающему напряжению.',
  minimalism: 'Простые повторяющиеся рисунки. Вслушайтесь в небольшие изменения на каждом круге.',
}

const alternatives: Record<Genre, string[]> = {
  classical: ['классическая музыка', 'classical', 'classical music'],
  waltz: ['вальсы', 'waltz', 'waltzes'],
  dance: ['танец', 'танцевальная музыка', 'dance', 'dances'],
  study: ['этюд', 'etude', 'étude', 'etudes', 'études'],
  prelude: ['прелюдия', 'prelude', 'preludes'],
  sonata: ['соната', 'сонаты', 'сонатина', 'сонатины', 'sonata', 'sonatina', 'sonatas', 'sonatinas'],
  ragtime: ['рэгтайм', 'ragtime'],
  minimalism: ['minimalism'],
  horror: ['ужасы', 'страшная музыка', 'тревожная музыка', 'horror', 'scary', 'tense'],
  calm: ['спокойная музыка', 'спокойные', 'calm', 'peaceful'],
  lyrical: ['лирическая музыка', 'лирические', 'lyrical'],
  dramatic: ['драматическая музыка', 'драматичные', 'dramatic'],
  bright: ['светлая музыка', 'светлые', 'bright'],
  energetic: ['энергичная музыка', 'энергичные', 'energetic'],
}

const normalize = (s: string) => s.normalize().trim().toLowerCase().replace(/\s+/gu, ' ')
const terms = new Map<string, Genre>()
for (const tag of keys) {
  for (const word of [genres[tag], ...alternatives[tag]]) terms.set(normalize(word), tag)
}

// Only suggest replacing the whole query. Keep titles like «Осенний вальс» intact.
export function genreForQuery(query: string) {
  return terms.get(normalize(query))
}

// Recognize inflected adjectives only alongside a known musical form.
// No stemming or partial matches: an extra title, name or opus stays in search.
const adjectives: Record<string, Genre> = {
  тревожный: 'horror',
  тревожная: 'horror',
  тревожные: 'horror',
  страшный: 'horror',
  страшная: 'horror',
  страшные: 'horror',
  спокойный: 'calm',
  спокойная: 'calm',
  лирический: 'lyrical',
  лирическая: 'lyrical',
  драматический: 'dramatic',
  драматическая: 'dramatic',
  драматические: 'dramatic',
  драматичный: 'dramatic',
  драматичная: 'dramatic',
  светлый: 'bright',
  светлая: 'bright',
  энергичный: 'energetic',
  энергичная: 'energetic',
}
const pairTerms = new Map([...terms, ...Object.entries(adjectives)])

export function genrePairForQuery(query: string): [Genre, Genre] | undefined {
  const words = normalize(query)
    .replace(/\s*([+,·])\s*/gu, ' $1 ')
    .split(' ')
  const forms = genreGroups[0].tags
  for (let split = 1; split < words.length; split++) {
    const first = pairTerms.get(words.slice(0, split).join(' '))
    if (!first) continue
    const separator = ['+', '·', ',', 'и', 'and'].includes(words[split])
    const last = pairTerms.get(words.slice(separator ? split + 1 : split).join(' '))
    if (!last || forms.includes(first) === forms.includes(last)) continue
    return forms.includes(first) ? [first, last] : [last, first]
  }
  return undefined
}
