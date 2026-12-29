import { ListFilter } from 'lucide-react'
import { genreForQuery, genreGroups, genrePairForQuery, genres, type Genre } from './genres'
import './genreQuery.css'

export function GenreQuery({
  query,
  genre,
  withGenre,
  apply,
}: {
  query: string
  genre: Genre | ''
  withGenre: Genre | ''
  apply: (first: Genre, second: Genre | '') => void
}) {
  const tag = genreForQuery(query)
  const requested = tag ? [tag] : genrePairForQuery(query)
  if (!requested) return null
  // Keep the user's first tag in place, even when they started with a mood.
  const selected = new Set<Genre>()
  if (genre) selected.add(genre)
  if (withGenre) selected.add(withGenre)
  for (const value of requested) selected.add(value)
  if (selected.size > 2) return null
  const [first, second = ''] = selected
  const label = tag
    ? 'Искать как ' + (genreGroups[0].tags.includes(tag) ? 'жанр' : 'настроение') + ' «' + genres[tag] + '»'
    : 'Искать по фильтрам «' + genres[requested[0]] + '» + «' + genres[requested[1]] + '»'
  return (
    <button
      type="button"
      className="genre-query"
      title="Заменить текстовый поиск, сохранив остальные фильтры"
      onClick={() => apply(first, second)}
    >
      <ListFilter size={16} aria-hidden="true" />
      <span>{label}</span>
    </button>
  )
}
