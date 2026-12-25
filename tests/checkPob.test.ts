import { describe, expect, it } from 'vitest'
// @ts-expect-error a plain script without types
import { isNewer, issueFor, manifestVersion } from '../scripts/check-pob.mjs'

describe('check for a new Path of Building version', () => {
  it('compares versions by number, not by letter', () => {
    expect(isNewer('v0.28.1', 'v0.28.0')).toBe(true)
    expect(isNewer('v0.100.0', 'v0.28.0')).toBe(true)
    expect(isNewer('v1.0', 'v0.28.0')).toBe(true)
    expect(isNewer('v0.28.0', 'v0.28.0')).toBe(false)
    expect(isNewer('v0.9.0', 'v0.28.0')).toBe(false)
  })
  it('tells once about each newer version', () => {
    const issue = issueFor('v0.28.0', 'v0.29.0', 'abc123', ['Something else'])
    expect(issue.title).toBe('Path of Building v0.29.0 is out')
    expect(issue.body).toContain('`v0.29.0 abc123`')
    expect(issueFor('v0.28.0', 'v0.29.0', 'abc123', [issue.title])).toBeNull()
    expect(issueFor('v0.28.0', 'v0.30.0', 'abc123', [issue.title])).not.toBeNull()
    expect(issueFor('v0.28.0', 'v0.28.0', 'abc123', [])).toBeNull()
  })
  it('reads the version PoB\'s updater reads', () => {
    expect(manifestVersion('<PoBVersion>\n\t<Version number="0.28.1" />\n')).toBe('v0.28.1')
    expect(manifestVersion('<Version branch="master" number="0.28.1" platform="win32"/>')).toBe('v0.28.1')
    expect(() => manifestVersion('<html>')).toThrow('No version')
  })
  it('stops at a version it cannot read', () => {
    expect(() => issueFor('v0.28.0', '', 'abc123', [])).toThrow('Not a Path of Building version')
  })
})
