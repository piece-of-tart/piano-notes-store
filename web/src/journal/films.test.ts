import { describe, expect, it } from 'vitest'
import { demoId } from '../collections'
import { filmEditions, films, findFilms } from './films'

describe('Киногид', () => {
  it('ссылается на известные издания без повторов внутри фильма', () => {
    expect(new Set(films.map((film) => film.original)).size).toBe(films.length)
    for (const film of films) {
      expect(film.editions.length).toBeGreaterThan(0)
      expect(new Set(film.editions).size).toBe(film.editions.length)
      for (const number of film.editions) expect(filmEditions.get(demoId(number))?.number).toBe(number)
      expect(new URL(film.url).protocol).toBe('https:')
    }
    expect(filmEditions.get(demoId(120))).toMatchObject({
      mutopia: 1899,
      composer: 'Скотт Джоплин',
      title: 'Pineapple Rag',
    })
  })

  it('фильм и композитор приводят к одной программе в редакционном порядке', () => {
    for (const query of ['Афера', 'The Sting', '1973', 'Регтайм', 'Joplin', 'Джоплин 1973']) {
      expect(findFilms(query)).toMatchObject([{ film: { title: 'Афера' }, editions: [22, 88, 120] }])
    }
  })

  it('совмещает слова из названия фильма и одного произведения', () => {
    for (const [query, number] of [
      ['Артист 1973', 22],
      ['Joplin Entertainer', 22],
      ['афера УТЕШЕНИЕ', 88],
      ['Solace', 88],
      ['Pine Apple Rag', 120],
      ['ананасовый регтайм', 120],
      ['Sting джоплин pineapple', 120],
    ] as const) {
      expect(findFilms(query)).toMatchObject([{ film: { original: 'The Sting' }, editions: [number] }])
    }
    expect(findFilms('Утешение Pineapple')).toEqual([])
    expect(findFilms('Джоплин Django')).toEqual([])
  })

  it('одна пьеса может звучать в разных фильмах, а «М» всегда означает фильм Ланга', () => {
    expect(findFilms('Clair de lune').map(({ film }) => film.original)).toEqual([
      'Ocean’s Eleven',
      'The Purge',
    ])
    expect(findFilms('FÜR ELISE')).toMatchObject([{ editions: [13] }])
    expect(findFilms('5 легких пьес')).toMatchObject([{ editions: [16] }])
    expect(findFilms('BWV 851')).toMatchObject([{ editions: [56] }])
    for (const query of ['M', 'М']) expect(findFilms(query)).toMatchObject([{ editions: [18] }])
  })
})
