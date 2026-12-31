// Reviewed cues refer to exact published editions. A storefront with no
// teaching pack must still support arbitrary seller editions and purchases.
type Timed = { number: number; durationMs: number }
type Interval = { start: number; end: number }
type Study = Timed & { meter: string; bpm: number }
export type Guide = {
  title: string
  beats: number
  bpm: number
  tip: string
  lesson?: { focus: string[]; middle: string }
}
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
export type PrintedBlock = { high: number; lead: number[]; systems: number[][]; numbered: boolean }

export type GuideData = {
  classicalTurns: { number: number; turns: number[][] }[]
  pageStarts: { number: number; startMs: number }[]
  czerny: (Study & { steps: (Interval & { bars: string; tip: string })[] })[]
  duets: { number: number; bpm: number; speed: number; firstBars: number[] }[]
  lessonCues: (Timed & { firstEnd: number; middleStart: number; middleEnd: number })[]
  miniatures: (Timed & { beats: number; bpm: number; steps: { from: number; to: number; tip: string }[] })[]
  prelude: (Study & { starts: number[]; climax: number[]; openingTip: string; climaxTip: string })[]
  schumann: (Study & Interval & { family: number; openingTip: string; secondTip: string })[]
  techniques: (Interval & {
    number: number
    source: number
    from: number
    to: number
    speed: number
    keyboard: { low: number; high: number }
    tip: string
  })[]
  themeCues: (Interval & { number: number })[]
  guides: (Guide & { number: number })[]
  films: Film[]
  filmAliases: Record<number, string>
  scene: { key: string; edition: number; start: number; detail: string; replies: string[] }[]
  sceneQuiet: string[]
  firstPieces: { number: number; title: string; goal: string; tip: string }[]
  themeHints: Record<number, { family: number; hint: string }>
  wtc: Record<string, number[]>
  minuets: (Timed & { label: string; bars: number; end: number })[][]
  techniqueSources: [number, [string, number]][]
  standardChannels: number[]
  invertedChannels: number[]
  phrases: { number: number; opening: PrintedBlock; answer: PrintedBlock }[]
  sightSequence: number[]
  spellings: Record<string, string>
}

export const emptyGuideData: GuideData = {
  classicalTurns: [],
  pageStarts: [],
  czerny: [],
  duets: [],
  lessonCues: [],
  miniatures: [],
  prelude: [],
  schumann: [],
  techniques: [],
  themeCues: [],
  guides: [],
  films: [],
  filmAliases: {},
  scene: [],
  sceneQuiet: [],
  firstPieces: [],
  themeHints: {},
  wtc: {},
  minuets: [],
  techniqueSources: [],
  standardChannels: [],
  invertedChannels: [],
  phrases: [],
  sightSequence: [],
  spellings: {},
}
