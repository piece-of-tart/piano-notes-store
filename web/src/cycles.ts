import { entries, guideData } from './app/content'
import { collectionsOf } from './collections'

// BWV identifies a prelude and its fugue even when their key spellings
// differ. The three singletons have no published companion in this edition.
const { wtc } = guideData
export const wtcPairs = Object.entries(wtc)
  .filter(([, editions]) => editions.length === 2)
  .map(([bwv, editions]) => ({ title: 'Прелюдия и фуга, BWV ' + bwv, editions }))

export const cycles = collectionsOf('cycle', entries)
