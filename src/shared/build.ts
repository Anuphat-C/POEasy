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
  mainSkill: string | null
  slots: BuildSlotCompare[]
  ms: number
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

/**
 * The few changes a player decides on: damage, effective HP, life / energy shield / mana / spirit,
 * and resistances. Everything else stays in the full list.
 */
export function impactChips(rows: BuildStatRow[], dpsStat: string | null): ImpactChip[] {
  const player = new Map(rows.filter((r) => r.group === 'player').map((r) => [r.stat, r]))
  const minion = new Map(rows.filter((r) => r.group === 'minion').map((r) => [r.stat, r]))
  const chips: ImpactChip[] = []
  const pct = (r: BuildStatRow): number | null =>
    r.percent ?? (r.before !== 0 ? (r.diff / Math.abs(r.before)) * 100 : null)

  const dpsRow =
    dpsStat === 'MinionFullDPS'
      ? (minion.get('FullDPS') ?? minion.get('TotalDPS'))
      : (player.get(dpsStat ?? 'CombinedDPS') ??
        player.get('CombinedDPS') ??
        player.get('TotalDPS') ??
        minion.get('TotalDPS'))
  if (dpsRow) {
    const p = pct(dpsRow)
    chips.push({
      key: 'dps',
      label: dpsRow.group === 'minion' ? 'Minion DPS' : 'DPS',
      text: p !== null ? `${signed(p, 1)}%` : signed(dpsRow.diff),
      better: dpsRow.better
    })
  }
  const ehp = player.get('TotalEHP')
  if (ehp) {
    const p = pct(ehp)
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
