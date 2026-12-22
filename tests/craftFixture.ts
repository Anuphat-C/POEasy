import type { CraftData, CraftMod } from '../src/shared/craft'

/** A small made-up mod set for the crafting tests. */
const mod = (id: string, type: 'Prefix' | 'Suffix', group: string, level: number, line: string, keys = ['ring', 'default'], vals = [1, 0], tags: string[] = []): CraftMod => ({
  id, type, affix: id, lines: [line], level, group, statOrder: [group.length], weightKey: keys, weightVal: vals, tags
})

export const DATA: CraftData = {
  pobVersion: 'test',
  bases: [
    { id: 'ring', name: 'Test Ring', type: 'Ring', tags: ['default', 'ring', 'genesis_tree_caster'], level: 1, implicits: [] },
    { id: 'belt', name: 'Test Belt', type: 'Belt', tags: ['default', 'belt'], level: 1, implicits: [] }
  ],
  mods: [
    mod('Life1', 'Prefix', 'Life', 1, '+(10-19) to maximum Life', undefined, undefined, ['life']),
    mod('Life2', 'Prefix', 'Life', 40, '+(20-29) to maximum Life', undefined, undefined, ['life']),
    mod('Life3', 'Prefix', 'Life', 75, '+(30-39) to maximum Life', undefined, undefined, ['life']),
    mod('Mana1', 'Prefix', 'Mana', 1, '+(10-19) to maximum Mana', undefined, undefined, ['mana']),
    mod('Flat1', 'Prefix', 'Flat', 1, 'Adds (1-2) to (3-4) Physical Damage to Attacks'),
    mod('Fire1', 'Suffix', 'Fire', 1, '+(6-10)% to Fire Resistance', undefined, undefined, ['elemental']),
    mod('Fire2', 'Suffix', 'Fire', 60, '+(11-15)% to Fire Resistance', undefined, undefined, ['elemental']),
    mod('Cold1', 'Suffix', 'Cold', 1, '+(6-10)% to Cold Resistance', undefined, undefined, ['elemental']),
    mod('Str1', 'Suffix', 'Str', 1, '+(5-8) to Strength'),
    mod('Regen1', 'Suffix', 'Regen', 1, '(1.1-2.5) Life Regeneration per second', undefined, undefined, ['life']),
    // Reaches rings only through a Genesis Tree tag: never rolls from currency.
    mod('Spell1', 'Prefix', 'Spell', 1, '(6-9)% increased Spell Damage', ['belt', 'genesis_tree_caster', 'default'], [1, 1, 0])
  ]
}
