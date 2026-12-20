import { useState } from 'react'
import { Check } from 'lucide-react'
import { type Genre, genres, genreGroups } from './genres'
import type { Schema } from './shared'

// Counted against all matching scores, including those outside the current page.
// Keep the alternatives visible when the listener switches the second tag.
export function GenrePairs({
  genre,
  selected,
  counts,
  change,
  loading,
}: {
  genre: Genre
  selected: Genre | ''
  counts: Schema['Catalog']['genreCounts']
  change: (tag: Genre | '') => void
  loading: boolean
}) {
  const [expanded, setExpanded] = useState(false)
  if (!counts) return null
  const suggestions = genreGroups.flatMap((g) => g.tags).filter((t) => t !== genre && counts[t] > 0)
  const sameGroup = (tag: Genre) => genreGroups.some((g) => g.tags.includes(genre) && g.tags.includes(tag))
  suggestions.sort((a, b) => Number(sameGroup(a)) - Number(sameGroup(b)))
  if (!suggestions.length) return null
  const extra = suggestions.slice(5).filter((tag) => tag !== selected).length
  const chip = (tag: Genre, index: number) => (
    <button
      type="button"
      key={tag}
      className={index >= 5 && !expanded && tag !== selected ? 'extra-genre' : undefined}
      aria-pressed={selected === tag}
      onClick={() => change(selected === tag ? '' : tag)}
    >
      {selected === tag && <Check size={14} />}
      {genres[tag]} <span>{counts[tag]}</span>
    </button>
  )
  return (
    <div className="paired-genres" role="group" aria-label="Добавить жанр или настроение" aria-busy={loading}>
      <strong>Уточнить выбор</strong>
      {suggestions.slice(0, 5).map(chip)}
      {extra > 0 && (
        <button
          type="button"
          className="more-genres"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? 'Свернуть' : 'Ещё ' + extra}
        </button>
      )}
      {suggestions.slice(5).map((tag, index) => chip(tag, index + 5))}
    </div>
  )
}
