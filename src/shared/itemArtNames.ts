/** Item names as the wiki knows them, shared by the picture cache and the pages showing pictures. */

/** Keeps item names to what a wiki page title can hold. */
export function cleanArtName(name: string): string | null {
  const n = name.replace(/[[\]{}|#<>]/g, '').replace(/\s+/g, ' ').trim()
  return n && n.length <= 200 ? n : null
}

/**
 * The name the wiki knows the item by. Runeforged bases ("Runeforged Chain Mail", "Runemastered
 * ...") are the plain base reworked at the Verisium Anvil and have no page of their own; they look
 * the same, so they use the plain base's picture.
 */
export function wikiName(name: string): string {
  return name.replace(/^Rune(forged|mastered|[a-z]+ed)\s+(?=\S)/, '')
}

/** The key a 'picture' announcement uses for an item name, or null if it has none. */
export function artKey(name: string): string | null {
  const clean = cleanArtName(name)
  return clean ? wikiName(clean) : null
}

/** Passive pictures share the item picture cache under this prefix. */
export const PASSIVE_PREFIX = 'passive:'

/**
 * The cache key for a passive's picture: its name and Path of Building's picture name
 * (TreeNode.i, e.g. "DeadEye/DeadeyeTailwind"). The wiki is asked by name first (its passive
 * table names the picture), then by PoB's picture name, since the two differ for some passives.
 */
export const passiveArtKey = (name: string, icon: string): string => `${PASSIVE_PREFIX}${name}@${icon}`

/** The passive's name in a passive picture key, or null for other names. */
export function passiveName(key: string): string | null {
  if (!key.startsWith(PASSIVE_PREFIX)) return null
  const at = key.lastIndexOf('@')
  return at > PASSIVE_PREFIX.length ? key.slice(PASSIVE_PREFIX.length, at) : null
}

/**
 * The wiki file for a passive picture key from PoB's picture name:
 * "File:KeystoneBloodMagic passive skill icon.png", or with the folder in brackets,
 * "File:DeadeyeTailwind (DeadEye) passive skill icon.png".
 */
export function passiveFileTitle(key: string): string | null {
  if (!key.startsWith(PASSIVE_PREFIX)) return null
  const parts = key.slice(key.lastIndexOf('@') + 1).split('/').filter(Boolean)
  const base = parts.pop()
  if (!base) return null
  return `File:${base}${parts.length ? ` (${parts.join('/')})` : ''} passive skill icon.png`
}
