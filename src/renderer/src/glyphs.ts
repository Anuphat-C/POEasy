/** The kinds of items POEasy has a drawing for (SlotGlyph). */
export type SlotKind =
  | 'weapon'
  | 'offhand'
  | 'helmet'
  | 'body'
  | 'gloves'
  | 'boots'
  | 'belt'
  | 'ring'
  | 'amulet'
  | 'flask'
  | 'charm'
  | 'jewel'
  | 'sword'
  | 'axe'
  | 'mace'
  | 'dagger'
  | 'claw'
  | 'spear'
  | 'flail'
  | 'staff'
  | 'quarterstaff'
  | 'bow'
  | 'crossbow'
  | 'wand'
  | 'sceptre'
  | 'quiver'
  | 'focus'
  | 'trap'
  | 'talisman'
  | 'gem'
  | 'orb'
  | 'tablet'
  | 'passive'

/** The first that fits wins, so "Crossbow" stands before "Bow" and "Quarterstaff" before "Staff". */
const BY_CLASS: [RegExp, SlotKind][] = [
  [/helmet/, 'helmet'],
  [/body armour/, 'body'],
  [/glove/, 'gloves'],
  [/boot/, 'boots'],
  [/shield|buckler|targe/, 'offhand'],
  [/foc(us|i)/, 'focus'],
  [/quiver/, 'quiver'],
  [/ring/, 'ring'],
  [/amulet/, 'amulet'],
  [/belt/, 'belt'],
  [/flask/, 'flask'],
  [/charm/, 'charm'],
  [/jewel/, 'jewel'],
  [/sword/, 'sword'],
  [/axe/, 'axe'],
  [/mace/, 'mace'],
  [/dagger/, 'dagger'],
  [/claw/, 'claw'],
  [/spear/, 'spear'],
  [/flail/, 'flail'],
  [/quartersta/, 'quarterstaff'],
  [/staff|stave/, 'staff'],
  [/crossbow/, 'crossbow'],
  [/bow/, 'bow'],
  [/wand/, 'wand'],
  [/sceptre/, 'sceptre'],
  [/trap/, 'trap'],
  [/talisman/, 'talisman'],
  [/gem/, 'gem'],
  [/tablet|waystone|relic|logbook|map|barya|ultimatum/, 'tablet']
]

/** The drawing for an item class, as the game ("Body Armours") or Path of Building ("Body Armour") writes it. */
export function glyphOf(itemClass: string | null | undefined): SlotKind {
  const c = (itemClass ?? '').toLowerCase()
  return BY_CLASS.find(([words]) => words.test(c))?.[1] ?? 'orb'
}
