import type { PriceCheckView, StatFilter } from '@shared/pricecheck'

const stat = (key: string, text: string, kind: StatFilter['kind'], more: Partial<StatFilter> = {}): StatFilter => ({
  key,
  statId: key,
  text,
  kind,
  value: 10,
  enabled: true,
  min: 9,
  max: null,
  ...more
})

/**
 * A made-up item, drawn once while the panel is still hidden. The first drawing of a window loads
 * its fonts and prepares its styles, which would otherwise hold up the player's first price check.
 */
export const WARM_UP_VIEW: PriceCheckView = {
  id: -1,
  phase: 'done',
  item: {
    itemClass: 'Rings',
    rarity: 'Rare',
    name: 'POEasy',
    typeLine: 'Ring',
    itemLevel: 80,
    quality: null,
    stackSize: null,
    gemLevel: null,
    runeSockets: 0,
    gemSockets: 0,
    corrupted: false,
    identified: true,
    properties: {},
    mods: [],
    other: []
  },
  title: 'POEasy',
  baseType: 'Ring',
  category: 'accessory.ring',
  filters: {
    status: 'securable',
    useBaseType: false,
    useItemLevel: false,
    itemLevelMin: 80,
    corrupted: false,
    unidentified: null,
    quality: { on: false, min: 20 },
    equipment: [{ id: 'rune_sockets', label: 'Sockets', value: 1, enabled: true, min: 1, max: null }],
    stats: [
      stat('a', '+10% total Elemental Resistance', 'pseudo'),
      stat('b', '+10 to maximum Life', 'explicit', { tier: 1, bounds: { min: 5, max: 15 } }),
      stat('c', '10% increased Cast Speed', 'fractured', { tier: 2, enabled: false }),
      stat('d', '+10% to Cold Resistance', 'implicit', { enabled: false })
    ]
  },
  choices: [],
  image: null,
  ninja: null,
  result: {
    total: 1,
    listings: [{ id: 'a', amount: 1, currency: 'divine', divine: 1, indexed: '2026-01-01T00:00:00Z', seller: 'POEasy', stack: null, itemLevel: 80, item: null }],
    url: '',
    shortened: false,
    among: null,
    leftOut: [],
    typicalDivine: 1,
    ignoredCheap: 0,
    searchedAt: 0
  },
  error: null,
  retryInSeconds: null,
  league: '',
  compare: null,
  impacts: null,
  bulk: null,
  tryOn: { kind: 'rune', sockets: 1, now: null }
}
