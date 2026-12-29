import { demoId } from '../collections'

// A work in a film article's listening list may be an independent example.
// Keep the editorial relationship distinct from the article's subject.
const priority = { Практика: 0, 'На слух': 1, 'В подборке': 2 }

export type StoryHead = {
  slug: string
  numbers: number[]
  linkLabel: keyof typeof priority
  category: 'Кино' | 'События' | 'Практика'
  title: string
  art: string | number
  alt: string
  lead: string
}

type Headline = Pick<StoryHead, 'slug' | 'title' | 'numbers' | 'linkLabel'>

// Only the three shelf cards need their artwork and introduction in the initial bundle.
// Edition links share this small index with the full article's listening list.
export const previews = {
  door: {
    slug: 'door',
    numbers: [19, 21, 103],
    linkLabel: 'На слух',
    category: 'Кино',
    art: 'door',
    alt: 'Пустой зал с роялем. Из приоткрытой двери на паркет падает полоса тёплого света.',
    title: 'Кто за дверью?',
    lead: 'В зале погас свет. Дверь осталась приоткрытой. Включите три разных фрагмента и посмотрите, как меняется история одного кадра.',
    minutes: 2,
  },
  ragtime: {
    slug: 'ragtime',
    numbers: [104, 105, 22],
    linkLabel: 'Практика',
    category: 'Практика',
    art: 'ragtime',
    alt: 'Руки пианиста в белых манжетах на клавишах. На полированном дереве лежат полосы света.',
    title: 'Три версии одного регтайма. С какой начать?',
    lead: 'Мелодия «Артиста эстрады» Скотта Джоплина уже в пальцах. Но стоит добавить бас, и обе руки начинают спешить. Чтобы выбрать подходящие ноты, для начала хватит стола и двух ладоней.',
    minutes: 2,
  },
  chopin: {
    slug: 'chopin',
    numbers: [128, 16],
    linkLabel: 'Практика',
    category: 'Практика',
    art: 'chopin',
    alt: 'Четыре золотистых листа гинкго опускаются над медными струнами рояля.',
    title: 'Четыре шага вниз. Как слушать прелюдию Шопена',
    lead: 'Си, до. Снова си, до. Мелодия почти стоит на месте, а напряжение растёт. Сыграем четыре ноты левой рукой и услышим, что меняется под мелодией.',
    minutes: 2,
  },
  schumann: {
    slug: 'schumann',
    title: 'Сначала музыка, потом название. Две сцены Шумана',
    numbers: [34, 130, 19, 129],
    linkLabel: 'Практика',
  },
  childrensAlbum: {
    slug: 'childrens-album',
    title: 'Где вдохнуть, где сделать шаг?',
    numbers: [14, 26, 38],
    linkLabel: 'Практика',
  },
  petzold: {
    slug: 'petzold',
    title: 'Два менуэта Петцольда и один танцевальный шаг',
    numbers: [106, 107, 108],
    linkLabel: 'Практика',
  },
  horror: {
    slug: 'horror-2026',
    title: 'Три партитуры хорроров 2026 года',
    numbers: [18, 21, 45],
    linkLabel: 'В подборке',
  },
  grieg: {
    slug: 'grieg',
    title: 'Григ в трёх уровнях сложности',
    numbers: [102, 103, 18],
    linkLabel: 'Практика',
  },
  geneva: {
    slug: 'geneva-2027',
    title: 'Что сыграют в финале Женевского конкурса',
    numbers: [25, 71],
    linkLabel: 'В подборке',
  },
  tuner: {
    slug: 'tuner',
    title: 'Как звучит мир настройщика в Tuner',
    numbers: [19, 22],
    linkLabel: 'В подборке',
  },
} satisfies Record<string, Headline | (StoryHead & { minutes: number })>

export const headlines = Object.values(previews)
export const featured = headlines.filter((item) => 'lead' in item)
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
