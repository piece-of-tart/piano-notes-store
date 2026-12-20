import type { Playback } from '../Playback'
import type { Queue } from '../Listening'
import type { useFavorites } from '../useFavorites'
import type { Score } from '../shared'

export interface Actions {
  p: Playback
  queue: Queue
  favorites: ReturnType<typeof useFavorites>
  likes: string[]
  like: (s: Score) => void
  open: (s: Score, page?: number) => void
  suggest: (draft: { title: string; artist: string; level: number }) => void
}
