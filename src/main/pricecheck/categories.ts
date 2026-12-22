/** "Item Class: ..." in the copied text → trade site category filter. */
const CLASS_TO_CATEGORY: [RegExp, string][] = [
  [/^rings?$/i, 'accessory.ring'],
  [/^amulets?$/i, 'accessory.amulet'],
  [/^belts?$/i, 'accessory.belt'],
  [/^body armours?$/i, 'armour.chest'],
  [/^helmets?$/i, 'armour.helmet'],
  [/^gloves$/i, 'armour.gloves'],
  [/^boots$/i, 'armour.boots'],
  [/^quivers?$/i, 'armour.quiver'],
  [/^tower shields?$/i, 'armour.towershield'],
  [/^bucklers?$/i, 'armour.buckler'],
  [/^(foci|focus)$/i, 'armour.focus'],
  [/^shields?$/i, 'armour.shield'],
  [/^claws?$/i, 'weapon.claw'],
  [/^daggers?$/i, 'weapon.dagger'],
  [/^one hand swords?$/i, 'weapon.onesword'],
  [/^one hand axes?$/i, 'weapon.oneaxe'],
  [/^one hand maces?$/i, 'weapon.onemace'],
  [/^spears?$/i, 'weapon.spear'],
  [/^flails?$/i, 'weapon.flail'],
  [/^two hand swords?$/i, 'weapon.twosword'],
  [/^two hand axes?$/i, 'weapon.twoaxe'],
  [/^two hand maces?$/i, 'weapon.twomace'],
  [/^quarterstav(es|f)$/i, 'weapon.warstaff'],
  [/^talismans?$/i, 'weapon.talisman'],
  [/^bows?$/i, 'weapon.bow'],
  [/^crossbows?$/i, 'weapon.crossbow'],
  [/^wands?$/i, 'weapon.wand'],
  [/^sceptres?$/i, 'weapon.sceptre'],
  [/^(staves|staff)$/i, 'weapon.staff'],
  [/^jewels?$/i, 'jewel'],
  [/^life flasks?$/i, 'flask.life'],
  [/^mana flasks?$/i, 'flask.mana'],
  [/^charms?$/i, 'flask.charm'],
  [/^waystones?$/i, 'map.waystone'],
  [/^tablets?$/i, 'map.tablet'],
  [/^(expedition )?logbooks?$/i, 'map.logbook'],
  [/^relics?$/i, 'sanctum.relic'],
  [/^skill gems?$/i, 'gem.activegem'],
  [/^support gems?$/i, 'gem.supportgem'],
  [/^meta gems?$/i, 'gem.metagem'],
  [/^omens?$/i, 'currency.omen'],
  [/^soul cores?$/i, 'currency.soulcore']
]

export function tradeCategory(itemClass: string): string | null {
  const found = CLASS_TO_CATEGORY.find(([re]) => re.test(itemClass.trim()))
  return found ? found[1] : null
}

export function isEquipment(category: string | null): boolean {
  return !!category && /^(weapon|armour|accessory|jewel|flask)/.test(category)
}
