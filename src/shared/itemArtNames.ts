/** Item names as the wiki knows them, shared by the picture cache and the pages showing pictures. */

/** Keeps item names to what a wiki page title can hold. */
export function cleanArtName(name: string): string | null {
  const n = name.replace(/[[\]{}|#<>]/g, '').replace(/\s+/g, ' ').trim()
  return n && n.length <= 100 ? n : null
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
