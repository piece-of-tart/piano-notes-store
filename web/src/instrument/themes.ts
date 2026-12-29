import { demoId } from '../collections'
import type { Score } from '../shared'
import cues from './themeCues.json'

// The cues refer to the specific published MIDI files, not a title or a
// level. The Go test checks melodic order across all editions of each family.
const listening: Record<number, { family: number; hint: string }> = {
  101: { family: 13, hint: 'Под мелодией звучат шесть отдельных басов. Попробуйте сосчитать их.' },
  13: {
    family: 13,
    hint: 'Теперь на каждый бас приходится ещё два звука. Слышите, как левая рука отвечает правой?',
  },
  128: {
    family: 16,
    hint: 'Удерживайте один бас на такт. Слышите, как он спускается по полутонам, пока мелодия возвращается к си?',
  },
  16: {
    family: 16,
    hint: 'Прислушайтесь к нижней ноте каждого аккорда. Та же линия баса звучит под ровными восьмыми.',
  },
  19: {
    family: 19,
    hint: 'После затакта прислушайтесь к тихому аккорду под долгой фа. Удержите верхнюю ноту, пока вступают другие голоса.',
  },
  129: {
    family: 19,
    hint: 'На первую долю обе руки берут фа в разных октавах. Держите нижнюю фа весь такт, пока мелодия поднимается.',
  },
  34: {
    family: 34,
    hint: 'Услышьте под мелодией ровные тройки. Левая рука начинает каждую триоль, правая подхватывает последний звук.',
  },
  130: {
    family: 34,
    hint: 'Под мелодией слышны два шага в такте. На втором шаге мелодия идёт вверх, бас движется вниз.',
  },
  102: { family: 18, hint: 'Вслушайтесь в шаги под мелодией. Левая рука берёт всего один бас в такте.' },
  103: { family: 18, hint: 'Бас и квинта чередуются. Вместо одного шага в такте слышны четыре.' },
  18: {
    family: 18,
    hint: 'Тот же марш начинается глубоко внизу. Обе руки на две октавы ниже, чем на среднем уровне.',
  },
  104: {
    family: 22,
    hint: 'Считайте вслух. Там, где начинается новый такт, мелодия и бас встречаются на «раз».',
  },
  105: { family: 22, hint: 'Мелодия вступает чуть раньше и тянется над следующим басом. Это синкопа.' },
  22: {
    family: 22,
    hint: 'Послушайте ответ на первые короткие ноты. Правая рука теперь играет целыми аккордами.',
  },
}
const examples = new Map(cues.map((cue) => [demoId(cue.number), { ...cue, ...listening[cue.number] }]))

export function themeVersions(score: Score) {
  const parent = examples.get(score.id)
  if (!parent || !score.owned || score.price !== 0 || score.state !== 'published') return []
  const versions = (score.arrangements ?? []).flatMap((a) => {
    const cue = examples.get(a.id)
    if (!cue || cue.family !== parent.family || a.price !== 0 || a.durationMs < cue.end) return []
    return [{ ...cue, edition: a }]
  })
  if (!versions.some((v) => v.edition.id === score.id)) return []
  return versions.sort((a, b) => a.edition.level - b.edition.level)
}

// The overlay could have been open while the catalog was changing. Only
// audition exact, still-public siblings with the same playback timeline.
export function matchThemes(score: Score, items: Score[]) {
  return themeVersions(score).flatMap(({ edition, ...cue }) => {
    const item = items.find((s) => s.id === edition.id)
    return item?.owned &&
      item.state === 'published' &&
      item.price === 0 &&
      item.level === edition.level &&
      item.durationMs === edition.durationMs &&
      item.composer === score.composer &&
      item.title === score.title
      ? [{ ...cue, score: item }]
      : []
  })
}
