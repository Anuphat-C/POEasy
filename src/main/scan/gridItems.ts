import type { PriceEntry } from '@shared/types'
import type { ItemArt } from '../build/itemArt'
import type { UniqueEntry } from '../prices/ninja'
import type { GridIcon } from './ritualGrid'

/** Everything the Ritual grid can be priced with: the pictures to compare, and the items by picture. */
export async function gridPictures(
  entries: readonly PriceEntry[],
  uniques: readonly UniqueEntry[],
  art: Pick<ItemArt, 'savedFiles' | 'savedArt'>
): Promise<{ items: Map<string, PriceEntry[]>; icons: GridIcon[] }> {
  const items = new Map<string, PriceEntry[]>()
  const icons: GridIcon[] = []
  const byName = new Map(entries.map((e) => [e.name, e]))
  for (const [key, group] of await art.savedFiles(entries.map((e) => e.name))) {
    items.set(key, group.names.map((n) => byName.get(n)!).filter(Boolean))
    icons.push({ key, path: group.path })
  }
  const saved = await art.savedArt(uniques.map((u) => u.art))
  for (const u of uniques) {
    const path = saved.get(u.art)
    if (!path) continue
    const same = items.get(u.art)
    if (same) same.push(u)
    else {
      items.set(u.art, [u])
      icons.push({ key: u.art, path, w: u.w, h: u.h })
    }
  }
  return { items, icons }
}
