import type { ParsedMod } from '@shared/item'

/**
 * How much a mod usually says about an item's price: 3 for what buyers pay for, 1 for what they
 * hardly look at, 2 for the rest. The first rule that fits a line counts.
 */
const RULES: [RegExp, 1 | 3 | 4][] = [
  // Morior Invictus is bought for these, not for its armour.
  [/per socket filled/, 4],
  // Filler that shares words with something valuable goes first.
  [/stun threshold|stun buildup|thorns|light radius|attribute requirements|ailment threshold/, 1],
  [/life regeneration|per enemy killed|on kill\b|knockback|mana cost|life cost/, 1],
  [/(duration|magnitude) of .*on you|(bleeding|poison|ignite|chill|freeze|shock) duration on you/, 1],
  [/flask|charm|presence area|leech/, 1],
  [/movement speed|to level of|to spirit\b|increased spirit\b/, 3],
  [/maximum life|maximum energy shield|increased .*energy shield/, 3],
  [/critical|(attack|cast) speed/, 3],
  [/as extra|penetrates|additional (projectile|arrow)|increased .*damage|adds # to # .*damage/, 3],
  [/resistances?\b/, 3],
  [/rarity of items/, 3]
]

export function importance(text: string): 1 | 2 | 3 | 4 {
  const t = text.toLowerCase().replace(/[+-]?\d+(\.\d+)?/g, '#')
  return RULES.find(([re]) => re.test(t))?.[1] ?? 2
}

/**
 * Sort key, higher first: what the mod is worth, then how good its tier is (tier 1 is the best).
 * Lines a ticked total already adds up go under the ones that are searched on their own.
 */
export function modRank(mod: Pick<ParsedMod, 'text' | 'tier'>, inTotal = false): number {
  const tier = mod.tier === undefined ? 0.5 : 1 / (mod.tier + 1)
  return (inTotal ? 0 : importance(mod.text)) * 10 + tier
}
