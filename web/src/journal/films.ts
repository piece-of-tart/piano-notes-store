import classics from '../../../internal/media/classical/catalog.json'
import { demoId } from '../collections'

// Each citation identifies the composition in the film. The piano edition
// comes exclusively from our separate, local public-domain catalogue.
type Film = {
  title: string
  original: string
  year: number
  aliases?: string
  editions: number[]
  note: string
  source: string
  url: string
}

export const films: Film[] = [
  {
    title: 'Одиннадцать друзей Оушена',
    original: 'Ocean’s Eleven',
    year: 2001,
    aliases: '11 друзей Оушена Ocean 11',
    editions: [15],
    note: 'У фонтанов «Белладжио» герои смотрят на воду под «Лунный свет» Дебюсси. После всей суеты ограбления можно наконец выдохнуть.',
    source: 'Musicnotes',
    url: 'https://www.musicnotes.com/blog/classical-hidden-gems-from-movies-tv-shows/',
  },
  {
    title: 'Судная ночь',
    original: 'The Purge',
    year: 2013,
    editions: [15],
    note: 'Для титров Джеймс ДеМонако выбрал «Лунный свет» Дебюсси. Нежная музыка звучит поверх тревожных кадров с улиц города.',
    source: 'Интервью ДеМонако',
    url: 'https://www.dreadcentral.com/news/415793/the-purge-forever-how-a-horror-franchise-was-born-and-built-to-last/',
  },
  {
    title: 'Джанго освобождённый',
    original: 'Django Unchained',
    year: 2012,
    editions: [13],
    note: 'В вестерне Квентина Тарантино пьесу Бетховена «К Элизе» играет арфа. Сравните в памяти этот хрупкий звук с тем, как мелодия звучит на рояле.',
    source: 'Los Angeles Times',
    url: 'https://www.latimes.com/entertainment/arts/culture/la-et-cm-django-unchained-siegfried-20130413-story.html',
  },
  {
    title: 'Афера',
    original: 'The Sting',
    year: 1973,
    aliases: 'регтайм регтаймы ragtime',
    editions: [22, 88, 120],
    note: 'Для главной темы «Аферы» Марвин Хэмлиш выбрал «Артиста эстрады» Скотта Джоплина. Сравните его пружинистый шаг с плавным покачиванием «Утешения».',
    source: 'Каталог AFI',
    url: 'https://catalog.afi.com/Catalog/MovieDetails/54391',
  },
  {
    title: 'Пять лёгких пьес',
    original: 'Five Easy Pieces',
    year: 1970,
    aliases: '5 лёгких пьес 5 easy pieces',
    editions: [16],
    note: 'Герой Джека Николсона садится за рояль и играет четвёртую прелюдию Шопена. Послушайте, как почти неподвижная мелодия держится на меняющихся аккордах.',
    source: 'Библиотека Конгресса',
    url: 'https://blogs.loc.gov/music/2010/03/happy-birthday-chopin/',
  },
  {
    title: 'Лола',
    original: 'Lola',
    year: 1961,
    editions: [56],
    note: 'На ярмарке трогаются с места машинки автодрома. В фильме Жака Деми гул толпы уступает место прелюдии ре минор из первого тома «Хорошо темперированного клавира».',
    source: 'Университет Тура · PDF',
    url: 'https://www.applis.univ-tours.fr/theses/2014/remi.lecompte_4576.pdf#page=281',
  },
  {
    title: 'М',
    original: 'M',
    year: 1931,
    aliases: 'М город ищет убийцу Fritz Lang Фриц Ланг',
    editions: [18],
    note: 'В триллере Фрица Ланга появление героя Петера Лорре выдаёт свист. Тему «В пещере горного короля» Грига насвистел сам режиссёр.',
    source: 'Британский институт кино',
    url: 'https://www.bfi.org.uk/lists/10-great-early-sound-films',
  },
]

export const filmEditions = new Map(
  classics
    .filter((s) => films.some((film) => film.editions.includes(s.number)))
    .map((s) => [demoId(s.number), s]),
)

const aliases: Record<number, string> = {
  13: 'Beethoven Fur Elise Элиза',
  15: 'Debussy Clair de lune',
  16: 'Chopin Prelude Op 28 No 4',
  18: 'Grieg In the Hall of the Mountain King',
  22: 'Scott Joplin',
  56: 'Bach Prelude',
  88: 'Scott Joplin',
  120: 'Scott Joplin ананасовый регтайм',
}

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
