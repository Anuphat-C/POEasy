/** Names for pictures, shared by the picture cache (main) and the pages showing pictures. */

/** Keeps names to plain text of a sensible length. */
export function cleanArtName(name: string): string | null {
  const n = name.replace(/[[\]{}|#<>]/g, '').replace(/\s+/g, ' ').trim()
  return n && n.length <= 200 ? n : null
}

/**
 * The plain base of a reworked one: "Runeforged Chain Mail" and "Runemastered ..." are the base
 * reworked at the Verisium Anvil and look the same, for when the game data has no entry of its own.
 */
export function plainBaseName(name: string): string {
  return name.replace(/^Rune(forged|mastered|[a-z]+ed)\s+(?=\S)/, '')
}

/** The name a 'picture' announcement carries for a name asked for. */
export const artKey = (name: string): string | null => cleanArtName(name)

/**
 * The saved picture of an item as an address for <img>. It can be used before the picture is there:
 * POEasy answers as soon as it is saved, fetching it first when needed.
 */
export const itemPictureUrl = (name: string): string => `poeasy-art://item/${encodeURIComponent(name)}`

/** Passive pictures share the picture cache under this prefix. */
export const PASSIVE_PREFIX = 'passive:'

/**
 * The cache key for a passive's picture: its art path under Art/2DArt/SkillIcons as Path of
 * Building has it for the current tree (TreeNode.i), e.g. "passives/KeystoneBloodMagic".
 */
export const passiveArtKey = (icon: string): string => PASSIVE_PREFIX + icon
