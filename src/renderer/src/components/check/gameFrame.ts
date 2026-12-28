/**
 * The game's own item window: pictures and lettering, saved on this computer the first time they are
 * needed (main/pricecheck/itemFrames.ts). Set from here because the bundler would look for the
 * addresses among POEasy's own files.
 */
const FRAME = 'poeasy-art://frame/'

document.fonts.add(new FontFace('Item Small Caps', `url(${FRAME}smallcaps.woff)`))
document.fonts.add(new FontFace('Item Italic', `url(${FRAME}italic.woff)`))

/** The title bar and divider of a rarity, as CSS variables. */
export const frameStyle = (rarity: string): Record<string, string> =>
  Object.fromEntries(['left', 'middle', 'right', 'line'].map((part) => [`--${part}`, `url("${FRAME}${rarity}-${part}.webp")`]))
