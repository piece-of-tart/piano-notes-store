import { classics, guideData } from '../app/content'
import { demoId } from '../collections'

const { films, filmAliases: aliases } = guideData
export { films }

export const filmEditions = new Map(
  classics
    .filter((s) => films.some((film) => film.editions.includes(s.number)))
    .map((s) => [demoId(s.number), s]),
)

const normalize = (value: string) =>
  value
    .toLowerCase()
    .replaceAll('ё', 'е')
    .replaceAll('ü', 'u')
    .replace(/['’]/g, '')
    .replace(/[^a-zа-я0-9]+/g, ' ')
    .trim()

export function findFilms(query: string) {
  const search = normalize(query)
  const terms = search.split(' ')
  return films.flatMap((film) => {
    // Lang's one-letter title must not be a substring search.
    if ((search === 'м' || search === 'm') && film.original !== 'M') return []
    const text = [film.title, film.original, film.aliases, film.year]
    // Match all words against one edition, never across two siblings in a film.
    const editions = film.editions.filter((number) => {
      const piece = filmEditions.get(demoId(number))
      const entry = normalize([...text, piece?.title, piece?.composer, aliases[number]].join(' '))
      return terms.every((term) => entry.includes(term))
    })
    return editions.length ? [{ film, editions }] : []
  })
}
