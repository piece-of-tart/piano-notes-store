import { expect, it } from 'vitest'
import { demoId } from '../collections'
import { exerciseUrl, lessonUrl, parseExercise, parseLesson } from './exercise'
import { speeds, type Practice } from './practice'

const origin = 'https://piano.test'
const score = { id: demoId(103), durationMs: 191000 }
const solo = { start: 62500, end: 71389, speed: 0.75, hand: 'left' } as const
const hash = '#exercise=1.' + score.id + '.62500.71389.75.left'
const free = { ...score, price: 0, owned: true, state: 'published' } as const
const answer = { ...solo, hand: 'right', speed: 0.5 } as const
const plan = '#lesson=1.' + score.id + '.62500.71389.75.left~62500.71389.50.right'

it('план сохраняет точные границы, порядок и звучащие партии, не передаёт местные записи', () => {
  const first = { ...solo, note: 'Private', userId: 'owner', updatedAt: 12, example: 'duet' } as const
  const last = { start: 190000, end: 191000, speed: 1.5 }
  const url = origin + '/?score=' + score.id + plan
  expect(lessonUrl(origin, free, [first, answer])).toBe(url)
  expect(parseExercise(plan, score)).toBeUndefined()
  expect(parseLesson(hash, free)).toBeUndefined()
  expect(parseLesson('#lessons', free)).toBeUndefined()
  const full = lessonUrl(origin, free, [first, answer, last])
  expect(full).toBe(url + '~190000.191000.150.both')
  const parsed = parseLesson(new URL(full).hash, free)
  expect(parsed).toEqual([
    { ...solo, example: 'shared' },
    { ...answer, example: 'shared' },
    { ...last, hand: 'both', example: 'shared' },
  ])
  expect(lessonUrl(origin, free, parsed!)).toBe(full)
})

it('план доступен только для того же бесплатного публичного издания с доступом к полной записи', () => {
  for (const edition of [
    { ...free, owned: false },
    { ...free, state: 'unlisted' as const },
    { ...free, price: 100 },
    { ...free, price: 100, owned: false },
    { ...free, durationMs: 71388 },
    { ...free, id: demoId(109) },
  ]) {
    expect(lessonUrl(origin, edition, [solo, answer])).toBe('')
    expect(parseLesson(plan.replace(score.id, edition.id), edition)).toBeNull()
  }
  expect(parseLesson(plan, { ...free, id: demoId(102) })).toBeNull()
  expect(lessonUrl(origin + '?user=1', free, [solo, answer])).toBe('')
  const other = { ...free, id: 'public-edition' }
  const steps = [0, 1000].map((start) => ({ start, end: start + 1000, speed: 1 }))
  const link = lessonUrl(origin, other, steps)
  expect(parseLesson(new URL(link).hash, other)).toEqual(
    steps.map((step) => ({ ...step, hand: 'both', example: 'shared' })),
  )
})

it('некорректный шаг отклоняет весь план, число разных шагов ограничено двумя или тремя', () => {
  const third = { ...solo, start: 0 }
  const fourth = { ...solo, start: 1 }
  for (const steps of [
    [],
    [solo],
    [solo, solo],
    [solo, answer, third, fourth],
    [solo, { ...answer, speed: 0.8 }],
  ]) {
    expect(lessonUrl(origin, free, steps)).toBe('')
  }
  for (const bad of [
    '#lesson',
    '#lesson=',
    plan.replace('=1.', '=2.'),
    plan.split('~')[0],
    plan + '~',
    plan + '~1.4000.50.both~2.4000.50.both',
    plan + '~62500.71389.50.right',
    plan + '&name=student',
    plan + '~'.repeat(10000),
    plan.replace('~62500', '~70600'),
    plan.replace('~62500', '~062500'),
    plan.replace('.50.', '.80.'),
    plan.replace('right', 'anything'),
  ]) {
    expect(parseLesson(bad, free), bad).toBeNull()
  }
})

it('shares an exact edition and loop without disclosing local metadata or marking it personal', () => {
  const saved = { ...solo, note: 'Private', userId: 'owner', updatedAt: 12345 }
  const link = exerciseUrl(origin, score, saved)
  expect(link).toBe(origin + '/?score=' + score.id + hash)
  const example = parseExercise(new URL(link).hash, score)
  expect(example).toEqual({ ...solo, example: 'shared' })
  expect(exerciseUrl(origin + '/', score, example!)).toBe(link)
  expect(parseExercise(hash, { ...score, id: demoId(102) })).toBeNull()
  expect(parseExercise(hash, { ...score, durationMs: 71388 })).toBeNull()
})

it('round trips the first and last second at every supported tempo', () => {
  const edition = { id: 'my-edition-1', durationMs: 900000 }
  for (const speed of speeds) {
    for (const start of [0, 899000]) {
      const loop = { start, end: start + 1000, speed }
      const url = new URL(exerciseUrl('http://127.0.0.1:8080', edition, loop))
      expect(url.hash).toBe(`#exercise=1.my-edition-1.${start}.${start + 1000}.${speed * 100}.both`)
      expect(parseExercise(url.hash, edition)).toEqual({ ...loop, hand: 'both', example: 'shared' })
    }
  }
})

it('rejects a solo on any edition without verified channel assignments', () => {
  const other = { ...score, id: demoId(109) }
  expect(exerciseUrl(origin, other, solo)).toBe('')
  expect(parseExercise(hash.replace(score.id, other.id), other)).toBeNull()
  for (const n of [
    16, 19, 34, 53, 101, 102, 103, 104, 105, 106, 107, 108, 120, 122, 123, 124, 125, 126, 127, 128, 129, 130,
  ]) {
    const edition = { ...score, id: demoId(n) }
    for (const hand of ['both', 'left', 'right'] as const) {
      const value = { start: 0, end: 1000, speed: 1, hand }
      const url = new URL(exerciseUrl(origin, edition, value))
      expect(parseExercise(url.hash, edition)).toEqual({ ...value, example: 'shared' })
    }
  }
})

it('ignores unrelated anchors and rejects noncanonical or unsafe exercise fields', () => {
  for (const anchor of ['', '#', '#notes', '#exercises', '#other=exercise']) {
    expect(parseExercise(anchor, score)).toBeUndefined()
  }
  for (const bad of [
    '#exercise',
    '#exercise=',
    hash.replace('=1.', '=2.'),
    hash + '.extra',
    hash + '&' + hash,
    hash.replace('62500', '62500.0'),
    hash.replace('62500', '062500'),
    hash.replace('62500', '-1'),
    hash.replace('62500', '2e3'),
    hash.replace('62500', '%30'),
    hash.replace('62500', '0'.repeat(10000)),
    hash.replace('71389', '63499'),
    hash.replace('71389', '62000'),
    hash.replace('71389', '191001'),
    hash.replace('.75.', '.075.'),
    hash.replace('.75.', '.80.'),
    hash.replace('.75.', '.0.75.'),
    hash.replace('.left', ''),
    hash.replace('left', 'Left'),
    hash.replace('left', 'all'),
    hash + ' ',
  ]) {
    expect(parseExercise(bad, score), bad).toBeNull()
  }
})

it('does not generate links for invalid data or an origin containing credentials or navigation state', () => {
  for (const base of [
    'invalid',
    'javascript:alert(1)',
    'https://a:b@piano.test',
    origin + '/practice',
    origin + '?user=1',
    origin + '#notes',
  ]) {
    expect(exerciseUrl(base, score, solo)).toBe('')
  }
  for (const id of ['', 'a.b', 'a/b', 'a&score=b', 'a'.repeat(129)]) {
    expect(exerciseUrl(origin, { ...score, id }, solo)).toBe('')
  }
  for (const durationMs of [0, 900001, NaN, Infinity, 123456.78]) {
    expect(exerciseUrl(origin, { ...score, durationMs }, solo)).toBe('')
    expect(parseExercise(hash, { ...score, durationMs })).toBeNull()
  }
  for (const bad of [{ start: NaN }, { end: 71389.5 }, { speed: 0.8 }, { hand: 'unknown' }]) {
    expect(exerciseUrl(origin, score, { ...solo, ...bad } as Practice)).toBe('')
  }
})
