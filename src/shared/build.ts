/** An item as Path of Building names it. */
export interface BuildItemRef {
  name: string
  title?: string
  baseName?: string
  /** PoB rarity: NORMAL, MAGIC, RARE, UNIQUE, RELIC. */
  rarity: string
  type?: string
}

export interface BuildSummary {
  /** Name POEasy shows for the build (file name or link). */
  name: string
  level: number | null
  className: string | null
  ascendancy: string | null
  mainSkill: string | null
  /** PoB output values by PoB stat name, e.g. Life, CombinedDPS, FireResist. */
  stats: Record<string, number>
  equipped: { slot: string; label: string; item: BuildItemRef }[]
  pobVersion: string | null
}

/** One line of PoB's "Equipping this item will give you" list. */
export interface BuildStatRow {
  group: 'player' | 'minion'
  /** PoB stat name. */
  stat: string
  label: string
  diff: number
  before: number
  after: number
  /** printf-style format PoB uses for the number, e.g. ".1f" or "d". */
  fmt: string
  better: boolean
  /** Percent change, for stats PoB compares as a percentage. */
  percent?: number
}

/**
 * Turns "what changes if this item is taken off" into "what this item gives": the same rows
 * read the other way round, so an item's Life shows as +936 rather than −936.
 */
export function invertRows(rows: BuildStatRow[]): BuildStatRow[] {
  return rows.map((r) => {
    const diff = -r.diff
    const out: BuildStatRow = { ...r, before: r.after, after: r.before, diff, better: !r.better }
    if (r.percent !== undefined) {
      if (r.after !== 0) out.percent = (diff / Math.abs(r.after)) * 100
      else delete out.percent
    }
    return out
  })
}

/** One passive: position in tree space, kind and stats. */
export interface TreeNode {
  id: number
  x: number
  y: number
  /** n normal, N notable, K keystone, J jewel socket, C class start, A ascendancy start, M mastery */
  k: 'n' | 'N' | 'K' | 'J' | 'C' | 'A' | 'M'
  /** Name. */
  n: string
  /** Stat lines. */
  s: string[]
  /** 1 when the build has it. */
  a?: 1
  /** Weapon set (1 or 2) for passives tied to one weapon set. */
  w?: number
  /** Part of the build's ascendancy. */
  asc?: true
  /** Jewel in this socket. */
  j?: string
  /** The picture's name for notables, keystones and ascendancy passives; see passiveArtKey. */
  i?: string
}

/** A link between two passives; links on an orbit have its radius and side and are drawn as arcs. */
export type TreeLink = [number, number, number?, number?]

export interface BuildTree {
  loadedAt: number
  className: string | null
  ascendancy: string | null
  used: number
  ascendancyUsed: number
  nodes: TreeNode[]
  links: TreeLink[]
}

export interface BuildSlotCompare {
  slot: string
  label: string
  /** Flasks and charms are compared by switching them on rather than swapping a slot. */
  toggle?: boolean
  replacing?: BuildItemRef | null
  rows: BuildStatRow[]
}

export interface BuildCompareResult {
  item: BuildItemRef
  /** The item as PoB read it: properties and mods. */
  detail?: BuildItemDetail | null
  mainSkill: string | null
  slots: BuildSlotCompare[]
  ms: number
}

/** One mod line of an item, as Path of Building shows it. */
export interface BuildModLine {
  kind: 'enchant' | 'rune' | 'implicit' | 'explicit'
  text: string
  crafted?: boolean
  fractured?: boolean
  desecrated?: boolean
  mutated?: boolean
  /** PoB does not count this mod in its numbers. */
  unsupported?: boolean
}

export interface BuildItemProperty {
  label: string
  value: string
  /** Changed from the base item by quality or mods. */
  augmented?: boolean
}

export interface BuildItemDetail extends BuildItemRef {
  /** Item class, e.g. "Crossbow" or "Body Armour". */
  baseType?: string
  itemLevel?: number
  quality?: number
  corrupted?: boolean
  /** PoB does not know this item's base (it may be from an older version). */
  unsupported?: boolean
  properties: BuildItemProperty[]
  requires: { level?: number; str?: number; dex?: number; int?: number }
  mods: BuildModLine[]
}

export interface BuildGearSlot {
  /** PoB slot name, e.g. "Weapon 1", "Weapon 1 Swap", "Ring 2", "Flask 1". */
  slot: string
  label: string
  /** Weapon swap or a slot the build does not use right now. */
  inactive?: boolean
  weaponSet?: number
  item: BuildItemDetail
}

export interface BuildJewel {
  slot: string
  label: string
  nodeId: number
  item: BuildItemDetail
}

export interface BuildGem {
  name: string
  level?: number
  quality?: number
  support?: boolean
  enabled: boolean
}

export interface BuildSkillGroup {
  label?: string
  /** Item slot the gems are socketed in, when PoB knows it. */
  slot?: string
  /** Where a granted skill comes from, e.g. an item or the passive tree. */
  source?: string
  enabled: boolean
  /** The skill the build's numbers are for. */
  main?: boolean
  gems: BuildGem[]
}

/** One line of PoB's stat list (the left side bar), or a gap between groups. */
export interface BuildSheetRow {
  sep?: boolean
  group: 'player' | 'minion'
  /** Stable id for comparing two sheets: stat name and label. */
  key?: string
  stat?: string
  label?: string
  /** The value as PoB prints it, e.g. "75% (+47%)". */
  text?: string
  value?: number
  fmt?: string
  /** CSS colour PoB uses for the label (life red, mana blue…). */
  color?: string
  lowerIsBetter?: boolean
  /** PoB flags this value as a problem, e.g. a cost higher than the pool. */
  warn?: boolean
  /** A skill's own DPS line. */
  skill?: boolean
}

/** Every stat that moved between two loads of the same build. */
export interface BuildChangeLog {
  at: number
  rows: BuildStatRow[]
}

/** Gear from the inventory tried on the build inside POEasy; the player's build file stays as it is. */
export interface TriedItem {
  /** PoB slot name, e.g. "Ring 2". */
  slot: string
  name: string
  text: string
}

/** Everything the Build page shows beyond the summary. */
export interface BuildDetails {
  loadedAt: number
  /** Goes up each time the gear being tried changes. */
  gearRev: number
  /** What is being tried, and every number it moves against the player's own gear. Null when nothing is. */
  trial: { items: TriedItem[]; rows: BuildStatRow[] } | null
  gear: BuildGearSlot[]
  jewels: BuildJewel[]
  skills: BuildSkillGroup[]
  passives: { used: number; ascendancy: number; keystones: string[] } | null
  sheet: BuildSheetRow[]
  warnings: string[]
  /** What changed since this build was last read, when it was saved again in PoB or reloaded. */
  lastChange: BuildChangeLog | null
}

/** What taking an item off would change. */
export interface BuildRemoveResult {
  slot: string
  label: string
  item: BuildItemRef
  rows: BuildStatRow[]
}

/** Build impact shown in the price check panel. */
export interface BuildCompareView {
  status: 'no-build' | 'loading' | 'done' | 'error'
  buildName: string | null
  result: BuildCompareResult | null
  error: string | null
  /** Which damage stat this build is judged by. */
  dpsStat: string | null
}

/** What a seller's item would do for the build in one slot. */
export interface ListingSlot {
  slot: string
  label: string
  /** Change in percent; null when the build has none to begin with. */
  dps: number | null
  ehp: number | null
  chips: ImpactChip[]
}

/** The listings of a search tried on the build one by one. */
export interface ListingImpacts {
  /** True until the last one is done. */
  loading: boolean
  /** By listing id; null for an item Path of Building cannot read. */
  by: Record<string, ListingSlot[] | null>
}

export interface BuildSource {
  /** file: a build saved by Path of Building on this PC, reloaded when it changes. code: an imported code or link. */
  kind: 'file' | 'code'
  name: string
  /** The PoB .xml file, for file builds. */
  path?: string
  /** The pobb.in or pastebin link the code came from. */
  link?: string
}

export interface BuildState {
  /** none: no build chosen; starting: engine opening; loading: reading the build. */
  status: 'none' | 'starting' | 'loading' | 'ready' | 'error'
  source: BuildSource | null
  summary: BuildSummary | null
  message: string | null
  /** When the build was last read (ms since epoch). */
  loadedAt: number | null
  /** Goes up each time the gear being tried changes. */
  gearRev: number
  /** Path of Building version inside POEasy. */
  pobVersion: string | null
}

/** A build saved by Path of Building (PoE2) on this PC. */
export interface LocalBuild {
  path: string
  name: string
  /** Sub folder inside PoB's Builds folder, '' for the top level. */
  folder: string
  modified: number
  level: number | null
  className: string | null
  ascendancy: string | null
}

export interface LocalBuildList {
  /** PoB's Builds folder, or null when Path of Building (PoE2) has never been run here. */
  folder: string | null
  builds: LocalBuild[]
}

/** The damage stat a build is best judged by: Full DPS when PoB has it, else the main skill's combined DPS. */
export function dpsStatFor(stats: Record<string, number> | null | undefined): string {
  if (!stats) return 'CombinedDPS'
  if ((stats.FullDPS ?? 0) > 0) return 'FullDPS'
  if ((stats.CombinedDPS ?? 0) > 0) return 'CombinedDPS'
  if ((stats.MinionFullDPS ?? 0) > 0) return 'MinionFullDPS'
  return 'CombinedDPS'
}

export interface ImpactChip {
  key: string
  label: string
  /** Formatted change, e.g. "+4.2%" or "-71". */
  text: string
  better: boolean
}

const RESISTS: [string, string][] = [
  ['FireResist', 'Fire res'],
  ['ColdResist', 'Cold res'],
  ['LightningResist', 'Lightning res'],
  ['ChaosResist', 'Chaos res']
]

function signed(n: number, digits = 0): string {
  const v = Number(n.toFixed(digits))
  if (v === 0) return digits ? (0).toFixed(digits) : '0'
  const s = Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })
  return `${v > 0 ? '+' : '−'}${s}`
}

const percentOf = (r: BuildStatRow): number | null => r.percent ?? (r.before !== 0 ? (r.diff / Math.abs(r.before)) * 100 : null)

/** The row a build's damage is judged by; undefined when nothing about it changes. */
function dpsRowOf(rows: BuildStatRow[], dpsStat: string | null): BuildStatRow | undefined {
  const of = (group: BuildStatRow['group'], stat: string): BuildStatRow | undefined => rows.find((r) => r.group === group && r.stat === stat)
  return dpsStat === 'MinionFullDPS'
    ? (of('minion', 'FullDPS') ?? of('minion', 'TotalDPS'))
    : (of('player', dpsStat ?? 'CombinedDPS') ?? of('player', 'CombinedDPS') ?? of('player', 'TotalDPS') ?? of('minion', 'TotalDPS'))
}

/** Damage and effective HP in percent. A stat that is not among the rows does not change. */
export function impactOf(rows: BuildStatRow[], dpsStat: string | null): { dps: number | null; ehp: number | null } {
  const of = (row: BuildStatRow | undefined): number | null => (row ? percentOf(row) : 0)
  return { dps: of(dpsRowOf(rows, dpsStat)), ehp: of(rows.find((r) => r.group === 'player' && r.stat === 'TotalEHP')) }
}

/**
 * The few changes a player decides on: damage, effective HP, life / energy shield / mana / spirit,
 * and resistances. Everything else stays in the full list.
 */
export function impactChips(rows: BuildStatRow[], dpsStat: string | null): ImpactChip[] {
  const player = new Map(rows.filter((r) => r.group === 'player').map((r) => [r.stat, r]))
  const chips: ImpactChip[] = []
  const dpsRow = dpsRowOf(rows, dpsStat)
  if (dpsRow) {
    const p = percentOf(dpsRow)
    chips.push({
      key: 'dps',
      label: dpsRow.group === 'minion' ? 'Minion DPS' : 'DPS',
      text: p !== null ? `${signed(p, 1)}%` : signed(dpsRow.diff),
      better: dpsRow.better
    })
  }
  const ehp = player.get('TotalEHP')
  if (ehp) {
    const p = percentOf(ehp)
    chips.push({ key: 'ehp', label: 'Effective HP', text: p !== null ? `${signed(p, 1)}%` : signed(ehp.diff), better: ehp.better })
  }
  for (const [stat, label] of [
    ['Life', 'Life'],
    ['EnergyShield', 'Energy shield'],
    ['Mana', 'Mana'],
    ['Spirit', 'Spirit']
  ] as const) {
    const r = player.get(stat)
    if (r) chips.push({ key: stat, label, text: signed(r.diff), better: r.better })
  }
  for (const [stat, label] of RESISTS) {
    const r = player.get(stat)
    if (r) chips.push({ key: stat, label, text: `${signed(r.diff)}%`, better: r.better })
  }
  return chips
}

/** Formats a stat row's change the way PoB does ("%+.1f"), with thousands separators. */
export function formatRowDiff(row: BuildStatRow): string {
  const m = /\.(\d)f/.exec(row.fmt)
  const digits = m ? Number(m[1]) : 0
  return signed(row.diff, digits)
}

/** Formats a value with a PoB printf-style format: ".1f", "d%%", ".2fs", ".1fm"… */
export function formatStatValue(value: number, fmt: string | undefined, sign = false): string {
  const f = fmt ?? 'd'
  const m = /(?:\.(\d))?[dfg]/.exec(f)
  const digits = m?.[1] ? Number(m[1]) : 0
  const suffix = m ? f.slice(m.index + m[0].length).replace('%%', '%') : ''
  const body = sign
    ? signed(value, digits)
    : Number(value.toFixed(digits)).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })
  return body + suffix
}

/**
 * Every stat that differs between two PoB stat sheets, in the newer sheet's order, then stats
 * that are gone. Values that print the same are left out.
 */
export function diffSheets(before: BuildSheetRow[], after: BuildSheetRow[]): BuildStatRow[] {
  const keyed = (rows: BuildSheetRow[]): Map<string, BuildSheetRow> =>
    new Map(rows.filter((r) => !r.sep && r.key && typeof r.value === 'number').map((r) => [`${r.group}|${r.key}`, r]))
  const a = keyed(before)
  const b = keyed(after)
  const keys = [...b.keys(), ...[...a.keys()].filter((k) => !b.has(k))]
  const out: BuildStatRow[] = []
  for (const k of keys) {
    const was = a.get(k)
    const now = b.get(k)
    const row = (now ?? was)!
    const fmt = row.fmt ?? '.1f'
    const x = was?.value ?? 0
    const y = now?.value ?? 0
    if (formatStatValue(x, fmt) === formatStatValue(y, fmt)) continue
    const diff = y - x
    const result: BuildStatRow = {
      group: row.group,
      stat: row.stat ?? row.key!,
      label: row.label ?? row.key!,
      diff,
      before: x,
      after: y,
      fmt,
      better: row.lowerIsBetter ? diff < 0 : diff > 0
    }
    if (x !== 0 && y !== 0 && !fmt.includes('%')) result.percent = (y / x) * 100 - 100
    out.push(result)
  }
  return out
}
