import { describe, expect, it } from 'vitest'
import { formatPrice, timeAgo } from '../src/shared/format'
import { mergeConfig, DEFAULT_CONFIG } from '../src/shared/config'

describe('formatPrice', () => {
  const omen = { divine: 0.05, exalted: 15, chaos: 1.25 }
  it('quotes small prices in the chosen small currency', () => {
    expect(formatPrice(omen, 'exalted')).toEqual({ amount: '15', currency: 'exalted' })
    expect(formatPrice(omen, 'chaos')).toEqual({ amount: '1.25', currency: 'chaos' })
  })
  it('switches to divine once the total reaches one', () => {
    expect(formatPrice(omen, 'exalted', 30)).toEqual({ amount: '1.5', currency: 'divine' })
  })
  it('returns null when there is no price', () => {
    expect(formatPrice({ divine: null, exalted: null, chaos: null }, 'exalted')).toBeNull()
  })
})

describe('timeAgo', () => {
  it('reads naturally', () => {
    const now = 10_000_000
    expect(timeAgo(now - 20_000, now)).toBe('just now')
    expect(timeAgo(now - 5 * 60_000, now)).toBe('5 min ago')
    expect(timeAgo(now - 3 * 3600_000, now)).toBe('3 h ago')
  })
})

describe('mergeConfig', () => {
  it('fills missing and broken fields from defaults', () => {
    expect(mergeConfig(null)).toEqual(DEFAULT_CONFIG)
    const merged = mergeConfig({ league: 'X', hotkeys: { openApp: '' }, smallCurrency: 'gold' })
    expect(merged.league).toBe('X')
    expect(merged.hotkeys.openApp).toBe(DEFAULT_CONFIG.hotkeys.openApp)
    // A key chosen or saved before stays, whatever the default is now.
    expect(mergeConfig({ hotkeys: { openApp: 'Alt+Shift+P' } }).hotkeys.openApp).toBe('Alt+Shift+P')
    // Settings saved before the hideout key existed get it.
    expect(merged.hotkeys.hideout).toBe('F5')
    expect(merged.smallCurrency).toBe('exalted')
    expect(merged.autoUpdate).toBe(true)
    expect(mergeConfig({ autoUpdate: false }).autoUpdate).toBe(false)
  })
})
