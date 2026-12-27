import type { ParsedItem } from './item'

export type ReferenceSite = 'wiki' | 'poe2db' | 'craftofexile' | 'filterblade'
export const REFERENCE_NAMES: Record<ReferenceSite, string> = {
  wiki: 'Wiki',
  poe2db: 'poe2db',
  craftofexile: 'Craft of Exile',
  filterblade: 'FilterBlade'
}

const page = (name: string): string => encodeURIComponent(name.trim().replace(/\s+/g, '_'))

/** poe2db's page with every mod of the item's class, by the game's class name. */
function modPage(item: ParsedItem): string | null {
  const name = item.itemClass.trim().replace(/\s+/g, '_')
  if (name === 'Waystones') return name
  if (/^(Body_Armours|Helmets|Gloves|Boots)$/.test(name)) {
    const p = item.properties
    const attributes = [p.Armour && 'str', p['Evasion Rating'] && 'dex', p['Energy Shield'] && 'int'].filter(Boolean)
    return attributes.length ? `${name}_${attributes.join('_')}` : null
  }
  return /^(Rings|Amulets|Belts|Quivers|Foci|Bucklers|Targes|Crest_Shields|Tower_Shields|Bows|Crossbows|Claws|Daggers|Wands|Staves|Quarterstaves|Sceptres|Spears|Flails|Talismans|Traps|(One|Two)_Hand_(Maces|Swords|Axes))$/.test(name)
    ? name
    : null
}

/** Pages about the item on the sites players look things up on. */
export function referenceLinks(item: ParsedItem, baseType: string, text: string): { site: ReferenceSite; url: string }[] {
  const gear = ['Normal', 'Magic', 'Rare'].includes(item.rarity)
  // Uniques, gems and currency have a page of their own; rares are only known by their base.
  const name = item.rarity === 'Unique' && item.name ? item.name : baseType
  const mods = gear ? modPage(item) : null
  const out: { site: ReferenceSite; url: string }[] = [
    { site: 'wiki', url: `https://www.poe2wiki.net/wiki/${page(name)}` },
    { site: 'poe2db', url: `https://poe2db.tw/us/${mods ? `${mods}#ModifiersCalc` : page(name.replace(/'/g, ''))}` }
  ]
  if (mods) out.push({ site: 'craftofexile', url: `https://craftofexile.com/?game=poe2&eimport=${encodeURIComponent(text)}` })
  out.push({ site: 'filterblade', url: `https://filterblade.xyz/?game=Poe2&importItem=${encodeURIComponent(text)}` })
  return out
}
