/**
 * What Expedition adds to crafting: Alloys, Fluxes and the runes that change what an item can have.
 *
 * Which mod an Alloy gives on each item class is on the Alloys' own descriptions in game (read from
 * poe2db.tw, CC BY-NC-SA 3.0); the mods themselves come from Path of Building. Which runes stay for
 * good is on their descriptions there too, and the Flux tiers are the community wiki's.
 */
import type { CraftBase, CraftEssence, CraftMod } from './craft'

const SHIELDS = ['TowerShield', 'Buckler', 'Targe', 'CrestShield']
const ARMOUR = ['Helmet', 'Body Armour', 'Gloves', 'Boots']
const MARTIAL = [
  'One Hand Sword', 'One Hand Axe', 'One Hand Mace', 'Two Hand Sword', 'Two Hand Axe', 'Two Hand Mace',
  'Spear', 'Bow', 'Warstaff', 'Dagger', 'Crossbow', 'Flail', 'Talisman', 'TrapTool'
]
const on = (classes: string[], mod: string): Record<string, string> => Object.fromEntries(classes.map((c) => [c, mod]))

export interface Alloy {
  id: string
  name: string
  /** Mod id by item class, with the same class keys as essences. */
  mods: Record<string, string>
}

const alloy = (name: string, ...mods: Record<string, string>[]): Alloy => ({
  id: `alloy:${name.replace(/^The /, '').replace(/ Alloy$/, '').replace(/\W/g, '').toLowerCase()}`,
  name,
  mods: Object.assign({}, ...mods)
})

export const ALLOYS: Alloy[] = [
  alloy('Runic Alloy', { Ring: 'AlloyMaximumRunicWard1', Amulet: 'AlloyMaximumRunicWardPercent1', Belt: 'AlloyRunicWardRechargeRate1' }),
  alloy('Adaptive Alloy', {
    Staff: 'AlloyDamageAsExtraFireTwoHandWhileMissingRunicWard1',
    Wand: 'AlloyDamageAsExtraFireWhileMissingRunicWard1',
    Sceptre: 'AlloyPuppetMasterOnCommand1',
    Gloves: 'AlloyAttackSpeedIfMissingWardRecently1'
  }),
  alloy(
    'Protective Alloy',
    { Belt: 'AlloyRecoverRunicWardOnCharmUse1' },
    on([...MARTIAL, 'Sceptre', 'Staff', 'Wand'], 'AlloyMaximumRunicWardWeapon1'),
    on(SHIELDS, 'AlloyRunicWardOnBlock1')
  ),
  alloy('Expansive Alloy', {
    Gloves: 'AlloyRemnantPickupRange1',
    'Body Armour': 'AlloyPresenceAreaOfEffect1',
    Helmet: 'AlloyManaCostEfficiency1',
    Boots: 'AlloyTemporaryMinionSkillLimit1'
  }),
  alloy('Swift Alloy', { Gloves: 'AlloyCastSpeedGloves1', Ring: 'AlloyAttackSpeedRing1' }, on([...SHIELDS, 'Focus'], 'AlloyTotemPlacementSpeed1')),
  alloy('Cyclonic Alloy', {
    'Body Armour': 'AlloyReducedSlowPotency1',
    Boots: 'AlloySkillEffectDuration1',
    Gloves: 'AlloyDamagingAilmentDuration1',
    Helmet: 'AlloyArchonDuration1'
  }),
  alloy(
    'Prismatic Alloy',
    { Gloves: 'AlloyElementalPenetration1', Sceptre: 'AlloyMinionDamagingAilmentMagnitude1' },
    on(MARTIAL, 'AlloyAilmentMagnitude1'),
    on(['Staff', 'Wand', 'Focus'], 'AlloyExposureEffect1')
  ),
  alloy(
    'Mystic Alloy',
    { Helmet: 'AlloySpellAreaOfEffect1', Gloves: 'AlloyAttackAreaOfEffect1', Boots: 'AlloySpiritOnBoots1', Quiver: 'AlloyChanceToChain1' },
    on(['Staff', 'Wand', 'Sceptre'], 'AlloyMaximumElementalInfusions1')
  ),
  alloy(
    'Sovereign Alloy',
    on([...MARTIAL, 'Sceptre', 'Staff', 'Wand'], 'AlloyEffectOfSocketedAugments1'),
    on([...ARMOUR, ...SHIELDS, 'Focus'], 'AlloyLocalWardIncreasePercent1'),
    on(['Ring', 'Amulet', 'Belt'], 'AlloyEffectOfResistanceMods1')
  ),
  alloy('Celestial Alloy', on(['Staff', 'Wand'], 'AlloySpellLevelManaHybrid1'), on(MARTIAL, 'AlloyAccuracyCritChanceHybrid1')),
  alloy(
    'Transcendent Alloy',
    { Staff: 'AlloyCastSpeedDamageAsExtraColdHybrid1' },
    on(['Focus', 'Wand'], 'AlloyCastSpeedDamageAsExtraColdHybridOneHand1'),
    on(MARTIAL, 'AlloyAttributeIncreasedLocalPhysicalDamageHybrid1')
  ),
  alloy("The Runebinder's Alloy", {
    Staff: 'AlloyNaturesArchon1',
    Wand: 'AlloyElementalSkillLimit1',
    Sceptre: 'AlloyPuppeteerStacks1',
    Crossbow: 'AlloyBallistaLimit1',
    Bow: 'AlloyMarkEffect'
  }),
  alloy("The Runefather's Alloy", {
    'One Hand Mace': 'AlloyRetainGlory1',
    'Two Hand Mace': 'AlloyRetainGlory1',
    Warstaff: 'AlloyBellLimit1',
    Spear: 'AlloyMeleeStrikeRange1',
    Talisman: 'AlloyLightningDamageIgnites1'
  })
]

const COMMAND = 'Surpassing Chance to gain a Puppet Master stack whenever you use a Command Skill'
const puppetMaster = (id: string, affix: string, range: string, level: number, rolls: boolean): CraftMod => ({
  id,
  type: rolls ? 'Suffix' : 'Prefix',
  affix,
  lines: [`(${range})% ${COMMAND}`],
  level,
  group: 'MinionGainPuppetMasterOnCommand',
  statOrder: [10812],
  weightKey: ['sceptre', 'default'],
  weightVal: [rolls ? 1 : 0, 0],
  tags: ['minion'],
  pool: rolls ? 'normal' : 'alloy'
})

/** Mods poe2db.tw lists that Path of Building does not have yet, all of one kind. */
export const EXTRA_MODS: CraftMod[] = [
  puppetMaster('MinionPuppetMasterOnCommand1', 'of Manipulation', '20-35', 55, true),
  puppetMaster('MinionPuppetMasterOnCommand2', 'of the Master', '36-50', 75, true),
  puppetMaster('AlloyPuppetMasterOnCommand1', 'Verisium', '30-50', 25, false)
]

/**
 * Essences of the Conquerors of Wraeclast that Path of Building has the mods of but does not list
 * (item classes from poe2db.tw).
 */
export const EXTRA_ESSENCES: CraftEssence[] = [
  {
    id: 'CorruptedEssenceSanguar',
    name: 'Essence of the Sanguar',
    type: 'Sanguar',
    tier: 1,
    mods: on(['Staff', 'Wand'], 'EssenceVampireCorruptedBloodWithEmpoweredSpells1')
  },
  { id: 'CorruptedEssenceBloodbound', name: 'Bloodbound Essence', type: 'Bloodbound', tier: 1, mods: on(MARTIAL, 'EssenceVampireCorruptedBloodWithCriticalHits1') }
]

/* ---------------------------------------------------------------- runes */

export interface CraftRune {
  id: string
  name: string
  does: string
  /** The tag that lets the item roll the rune's mods, and what the game calls them. */
  tag?: string
  mods?: string
  /** The rune's line on the item. */
  line: string
  fits: (base: CraftBase) => boolean
  /** What it goes in, for the reason it does not fit. */
  where: string
  /** Another rune can take its place; the rest stay for good. */
  replaceable?: boolean
}
const has = (base: CraftBase, ...tags: string[]): boolean => tags.some((t) => base.tags.includes(t))
const opens = (id: string, name: string, mods: string, where: string, fits: CraftRune['fits']): CraftRune => ({
  id,
  name,
  mods,
  tag: mods.toLowerCase(),
  line: `Can roll ${mods} modifiers`,
  does: `Goes in a socket of ${where}, for good. The item can then roll ${mods} modifiers too, with any currency`,
  where,
  fits
})

export const RUNES: CraftRune[] = [
  opens('katlasGloom', "Katla's Gloom", 'Decay', 'Gloves', (b) => b.type === 'Gloves'),
  opens('kolrsHunt', "Kolr's Hunt", 'Marksman', 'Gloves', (b) => b.type === 'Gloves'),
  opens('uhtredsSidereus', "Uhtred's Sidereus", 'Chronomancy', 'Boots', (b) => b.type === 'Boots'),
  opens('voranasCarnage', "Vorana's Carnage", 'Berserking', 'a Helmet', (b) => b.type === 'Helmet'),
  opens('medvedsTending', "Medved's Tending", 'Soul', 'a Body Armour', (b) => b.type === 'Body Armour'),
  opens('thrudsMight', "Thrud's Might", 'Destruction', 'a Weapon', (b) => has(b, 'weapon', 'wand', 'staff', 'sceptre')),
  {
    id: 'serlesTriumph',
    name: "Serle's Triumph",
    does: 'Goes in a socket of any equipment, for good. The item can hold one more suffix',
    line: '+1 Suffix Modifier allowed',
    fits: () => true,
    where: 'equipment'
  },
  {
    id: 'astridsCreativity',
    name: "Astrid's Creativity",
    does: 'Goes in a socket of any equipment, until another rune takes its place. The item can hold two crafted modifiers (from Essences and Alloys) instead of one',
    line: 'Can have 1 additional Crafted Modifier',
    fits: () => true,
    where: 'equipment',
    replaceable: true
  }
]
export const RUNE = new Map(RUNES.map((r) => [r.id, r]))

/** Rune sockets the item can have: an Artificer's Orb's worth, and any a Vaal Orb added. */
export function runeSockets(base: CraftBase, extra = 0): number {
  if (has(base, 'ring', 'amulet', 'belt', 'quiver')) return extra
  return (has(base, 'body_armour', 'two_hand_weapon') ? 2 : 1) + extra
}

/* --------------------------------------------------------------- fluxes */

export type Resist = 'fire' | 'cold' | 'lightning' | 'chaos'
export const FLUX: Record<string, Resist> = { blazingFlux: 'fire', chillingFlux: 'cold', cracklingFlux: 'lightning', voidFlux: 'chaos' }

/** Mod groups a Flux works on: single resistances, maximum resistances, and element with chaos. */
const RESIST_GROUPS: Partial<Record<Resist, string>>[] = [
  { fire: 'FireResistance', cold: 'ColdResistance', lightning: 'LightningResistance', chaos: 'ChaosResistance' },
  { fire: 'MaximumFireResist', cold: 'MaximumColdResist', lightning: 'MaximumLightningResistance', chaos: 'MaximumChaosResistance' },
  { fire: 'FireAndChaosDamageResistance', cold: 'ColdAndChaosDamageResistance', lightning: 'LightningAndChaosDamageResistance' }
]

/** The group and tier a mod becomes under a Flux, or null when the Flux leaves it alone. */
export function fluxed(group: string, tier: number, to: Resist): { group: string; tier: number; anyPool?: boolean } | null {
  const kind = RESIST_GROUPS.findIndex((g) => Object.values(g).includes(group))
  if (kind < 0) return null
  const from = (Object.keys(RESIST_GROUPS[kind]) as Resist[]).find((r) => RESIST_GROUPS[kind][r] === group)!
  if (from === to || from === 'chaos') return null
  const target = RESIST_GROUPS[kind][to]
  // Void Flux turns an element with chaos into the best chaos resistance.
  if (!target) return { group: RESIST_GROUPS[0][to]!, tier: 1, anyPool: true }
  // Chaos resistance has six tiers where the elements have eight.
  if (to === 'chaos' && kind === 0) return { group: target, tier: tier >= 5 ? tier - 2 : tier >= 3 ? tier - 1 : tier }
  return { group: target, tier }
}
