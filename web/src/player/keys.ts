// Salamander samples one key per minor third. Within the 88-key compass
// we never transpose the recording by more than one semitone.
export const layers = [2, 4, 6, 8, 10, 12, 15] as const

export function rootKey(key: number) {
  return Math.max(21, Math.min(108, Math.round(key / 3) * 3))
}

export function samplePath(root: number, layer: number) {
  return `/piano/c5-v1/${root}-${layer}.mp3`
}

export function recording(key: number, velocity: number) {
  const root = rootKey(key)
  const layer = layers.reduce((best, row) =>
    Math.abs(row * 8 - velocity) < Math.abs(best * 8 - velocity) ? row : best,
  )
  return { path: samplePath(root, layer), rate: 2 ** ((key - root) / 12) }
}
