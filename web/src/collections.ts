// The editor selects an edition, not a title or a cover that another seller
// can reuse. Unlisted editions are filtered by the same API as search.
export function demoId(n: number) {
  return '10000000-0000-4000-8000-' + String(n).padStart(12, '0')
}

export const collections = [
  {
    key: 'first',
    title: 'Первые пьесы',
    caption: 'Начальный уровень',
    description:
      'Короткие мелодии и спокойный аккомпанемент. Начните с «Садов Киото» и постепенно добавляйте левую руку.',
    editions: [2, 6, 10, 12],
  },
  {
    key: 'dusk',
    title: 'После заката',
    caption: 'Тихий вечер',
    description: 'От лунной дорожки до колыбельной. С каждой пьесой темп становится чуть медленнее.',
    editions: [1, 10, 5, 12],
  },
  {
    key: 'waltz',
    title: 'В ритме вальса',
    caption: 'Размер 3/4',
    description: 'Два вальса с разным характером. Послушайте, как бас ведёт за собой два лёгких аккорда.',
    editions: [4, 7],
  },
  {
    key: 'motion',
    title: 'Беглость пальцев',
    caption: 'От 92 до 118 уд/мин',
    description:
      'Четыре пьесы в порядке нарастания темпа. Оставляйте кисть свободной и следите за ровностью движения.',
    editions: [8, 3, 11, 9],
  },
]
export type Collection = (typeof collections)[number]
