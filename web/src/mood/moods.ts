import { genreGroups, type Genre } from '../genres'

export const moods = [
  { tag: 'calm', art: 5, cue: 'Сколько времени остаётся между созвучиями?' },
  { tag: 'lyrical', art: 2, cue: 'Попробуйте напеть верхний голос вместе с роялем.' },
  { tag: 'bright', art: 8, cue: 'Где мелодия звучит особенно легко?' },
  { tag: 'energetic', art: 4, cue: 'Отбейте пульс пальцем и проследите за акцентами.' },
  { tag: 'dramatic', art: 3, cue: 'В какой момент хочется задержать дыхание?' },
  { tag: 'horror', art: 1, cue: 'Прислушайтесь к басу. Где появляется тревога?' },
] as const satisfies readonly { tag: Genre; art: number; cue: string }[]

export type Mood = (typeof moods)[number]['tag']
type Filter = Genre | ''

// Keep a form regardless of its position. With two moods the second is editable.
// Two forms require an explicit choice before one can be replaced.
export function moodContext(first: Filter, second: Filter) {
  const isForm = (tag: Filter) => tag && genreGroups[0].tags.includes(tag)
  if (isForm(second)) {
    if (isForm(first)) return { fixed: '', active: '', choose: true, reverse: false } as const
    return { fixed: second, active: first, choose: false, reverse: true }
  }
  if (second || isForm(first)) return { fixed: first, active: second, choose: false, reverse: false }
  return { fixed: '', active: first, choose: false, reverse: false } as const
}

export function moodQuery(query: string, fixed: Filter) {
  const params = new URLSearchParams(query)
  params.delete('withGenre')
  params.delete('tonalityFacets')
  if (fixed) params.set('genre', fixed)
  else params.delete('genre')
  params.set('page', '1')
  params.set('limit', '1')
  params.set('facets', 'true')
  params.set('moodExamples', 'true')
  return params.toString()
}

export function applyLabel(count: number) {
  const form = new Intl.PluralRules('ru').select(count)
  return 'Показать ' + count + (form === 'one' ? ' пьесу' : form === 'few' ? ' пьесы' : ' пьес')
}
