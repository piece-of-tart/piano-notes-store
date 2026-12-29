import { demoId } from '../collections'
import { duetCues, type DuetCue } from '../player/practice'

// Coordinates on the exact edition's 1000 × 1414 reference page. All
// systems in a phrase use the same height and staff baselines. Define
// the clefs once, then the boundaries of consecutive bars on each system.
// Starting a new system here does not force a line break on the screen.
type Strip = { left: number; top: number; width: number }
type Block = {
  high: number
  lead: Strip
  bars: Strip[]
  numbered: boolean
}

export type Phrase = Block & { cue: DuetCue }

function block(
  high: number,
  lead: [top: number, left: number, right: number],
  systems: [top: number, ...boundaries: number[]][],
  numbered = false,
): Block {
  const [top, left, right] = lead
  const bars = systems.flatMap(([top, ...cuts]) =>
    cuts.slice(1).map((right, i) => ({ top, left: cuts[i], width: right - cuts[i] })),
  )
  return { high, lead: { top, left, width: right - left }, bars, numbered }
}

// Bars 3–6 join the two original blocks. Align their lower edges since
// the second block in 107 omits the header above bar six. Both blocks
// meet at the same bar line even when it lies inside a printed system.
function edition(number: number, opening: Block, answer: Block): [string, Phrase[]] {
  const shift = opening.high - answer.high
  const bridge = {
    ...answer,
    bars: [
      ...opening.bars.slice(2).map((bar) => ({ ...bar, top: bar.top + shift })),
      ...answer.bars.slice(0, 2),
    ],
  }
  const id = demoId(number)
  const blocks = new Map([
    [1, opening],
    [5, answer],
    [3, bridge],
  ])
  return [id, duetCues.get(id)!.map((cue) => ({ ...blocks.get(cue.first)!, cue }))]
}

export const phrases = new Map<string, Phrase[]>([
  edition(
    106,
    block(161, [141, 99, 199], [[141, 199, 356, 494, 655, 791]]),
    block(
      161,
      [141, 99, 199],
      [
        [141, 791, 952],
        [325.7, 102, 279, 444, 631],
      ],
    ),
  ),
  edition(
    107,
    block(161, [96, 99, 199], [[96, 199, 311, 419, 551, 685]]),
    block(
      153,
      [104, 99, 199],
      [
        [104, 685, 818, 952],
        [279.7, 110, 256, 406],
      ],
    ),
  ),
  edition(
    108,
    block(165, [92, 99, 199], [[92, 199, 387, 578, 773, 952]], true),
    block(165, [285, 31, 109], [[285, 109, 315, 526, 748, 961]], true),
  ),
  edition(
    123,
    block(147, [104, 99, 195], [[104, 195, 325, 478, 659, 804]]),
    block(
      147,
      [104, 99, 195],
      [
        [104, 804, 952],
        [279.7, 103, 242, 381, 520],
      ],
    ),
  ),
  edition(
    124,
    block(147, [104, 99, 195], [[104, 195, 330, 465, 599, 734]]),
    block(
      147,
      [104, 99, 195],
      [
        [104, 734, 843, 952],
        [279.7, 103, 234, 372],
      ],
    ),
  ),
])

export function beatAt(ms: number, cue: DuetCue) {
  let beat = 0
  while (beat < 11 && ms >= cue.beats[beat + 1]) beat++
  return beat
}

// The raster and the highlight use the exact same positions. In portrait,
// repeat the clefs and show two bars per line, regardless of print breaks.
export function phraseLayout(phrase: Phrase, wrapped: boolean) {
  const { high, lead } = phrase
  const nextRow = high + 28
  const all = [lead, ...phrase.bars]
  const left = Math.min(...all.map((s) => s.left))
  const top = Math.min(...all.map((s) => s.top))
  const source = {
    left,
    top,
    width: Math.max(...all.map((s) => s.left + s.width)) - left,
    height: Math.ceil(Math.max(...all.map((s) => s.top)) + high - top),
  }
  let x = lead.width
  const bars = phrase.bars.map(({ width }, i) => {
    if (wrapped && i === 2) x = lead.width
    const box = { left: x, top: wrapped && i >= 2 ? nextRow : 0, width }
    x += width
    return box
  })
  const width = Math.max(...bars.map((s) => s.left + s.width))
  return { source, bars, width, height: wrapped ? nextRow + high : high, high, nextRow, wrapped }
}

export type PhraseLayout = ReturnType<typeof phraseLayout>

export function composePhrase(canvas: HTMLCanvasElement, layout: PhraseLayout, phrase: Phrase) {
  const { source, high, width, height, bars, nextRow, wrapped } = layout
  const x = (n: number) => Math.round((n * canvas.width) / source.width)
  const y = (n: number) => Math.round((n * canvas.height) / source.height)
  const result = document.createElement('canvas')
  result.width = x(width)
  result.height = y(height)
  const ctx = result.getContext('2d')!
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, result.width, result.height)
  const copy = (strip: Strip, left: number, top: number, bottom = high) => {
    const sx = x(strip.left - source.left)
    const sy = y(strip.top - source.top)
    const dx = x(left)
    const dy = y(top)
    // Keep source and destination pixel sizes identical. Stretching even
    // by a single pixel softens the staff lines where two systems meet.
    const sw = x(left + strip.width) - dx
    const sh = y(bottom)
    ctx.drawImage(canvas, sx, sy, sw, sh, dx, dy, sw, sh)
  }
  copy(phrase.lead, 0, 0)
  if (wrapped) copy(phrase.lead, 0, nextRow)
  bars.forEach((box, i) => copy(phrase.bars[i], box.left, box.top))
  // KV 2 prints the number above the previous bar. Number 5 is above
  // the brace instead. Keep each printed digit with the bar it labels.
  if (phrase.numbered) {
    const clearEnd = (bar: Strip) => {
      const end = bar.left + bar.width
      ctx.fillRect(x(end - 10), y(bar.top), x(end) - x(end - 10), y(18))
    }
    const label = (index: number, left: number) => {
      const target = bars[index]
      copy({ left, top: phrase.bars[index].top, width: 10 }, target.left - 10, target.top, 18)
    }
    if (wrapped) ctx.fillRect(0, y(nextRow), x(18), y(17))
    if (phrase.cue.first === 3) {
      ctx.fillRect(0, 0, x(18), y(17))
      label(0, phrase.bars[0].left - 10)
      label(2, phrase.lead.left + 7)
      clearEnd(bars[3]) // the printed 7 belongs to the omitted next bar
    } else if (wrapped) {
      clearEnd(bars[1])
      label(2, phrase.bars[2].left - 10)
    }
  }
  return result
}
