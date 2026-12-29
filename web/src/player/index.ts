import { useEffect, useState, useSyncExternalStore } from 'react'
import { Transport } from './transport'

export type { Hand } from './transport'
export type { Duet } from './practice'

export type Player = ReturnType<Transport['snapshot']> &
  Pick<
    Transport,
    | 'play'
    | 'playFrom'
    | 'playClip'
    | 'playAudition'
    | 'pause'
    | 'seek'
    | 'setVolume'
    | 'setSpeed'
    | 'setHand'
    | 'stop'
    | 'endPractice'
  >

export function usePlayer(): Player {
  const [transport] = useState(() => new Transport())
  useEffect(() => transport.dispose, [transport])
  const state = useSyncExternalStore(transport.subscribe, transport.snapshot, transport.snapshot)
  const {
    play,
    playFrom,
    playClip,
    playAudition,
    pause,
    seek,
    setVolume,
    setSpeed,
    setHand,
    stop,
    endPractice,
  } = transport
  return {
    ...state,
    play,
    playFrom,
    playClip,
    playAudition,
    pause,
    seek,
    setVolume,
    setSpeed,
    setHand,
    stop,
    endPractice,
  }
}
