import { describe, expect, it } from 'vitest'
// @ts-expect-error a plain script without types
import { isNewer, issueFor } from '../scripts/check-pob.mjs'

describe('check for a new Path of Building release', () => {
  it('compares versions by number, not by letter', () => {
    expect(isNewer('v0.28.1', 'v0.28.0')).toBe(true)
    expect(isNewer('v0.100.0', 'v0.28.0')).toBe(true)
    expect(isNewer('v1.0', 'v0.28.0')).toBe(true)
    expect(isNewer('v0.28.0', 'v0.28.0')).toBe(false)
    expect(isNewer('v0.9.0', 'v0.28.0')).toBe(false)
  })
  it('tells once about each newer release', () => {
    const issue = issueFor('v0.28.0', 'v0.29.0', ['Something else'])
    expect(issue.title).toBe('Path of Building v0.29.0 is out')
    expect(issue.body).toContain('/releases/tag/v0.29.0')
    expect(issueFor('v0.28.0', 'v0.29.0', [issue.title])).toBeNull()
    expect(issueFor('v0.28.0', 'v0.30.0', [issue.title])).not.toBeNull()
    expect(issueFor('v0.28.0', 'v0.28.0', [])).toBeNull()
  })
  it('stops at a version it cannot read', () => {
    expect(() => issueFor('v0.28.0', '', [])).toThrow('Not a Path of Building version')
  })
})
