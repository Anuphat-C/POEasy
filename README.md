# POEasy

A Path of Exile 2 helper for Windows: price overlays, price checks, build compare and crafting odds.
English game client only. No login, no game memory reading: POEasy only looks at the screen,
the clipboard and public price data.

## Status

Phase 0 (foundation) is done:

- Finds the game window and lays a click-through overlay exactly over the game picture
- Hotkeys that are active only while the game is the active window
- Tray icon, settings (league, small-price currency, hotkeys, start in tray, updates)
- Automatic updates from GitHub Releases
- Exchange prices for 14 poe.ninja categories, cached on disk and refreshed hourly
- Price lookup page and the price tag used by every overlay

Phase 1A (price check) is in progress:

- `Ctrl+D` over an item in game sends one Ctrl+C, reads the item text and opens the price check panel
- Mods are matched to trade site stats; pick mods, edit min/max, choose instant buyout or in person
- Searches the official trade site (no login), stays under its rate limits, skips bait listings
- Stackable items show the poe.ninja exchange price straight away
- Tray / Overview: price check item text already on the clipboard

Phase 1B (panel prices) is in progress:

- While the game is in front, the left 55% of the game picture is read about once a second with the
  OCR built into Windows (`native/ocr`, a small Rust program; no game memory, no key presses)
- Item names on text panels (e.g. "3x Gemcutter's Prism") are matched to poe.ninja prices, allowing
  small OCR slips; panel titles, cost columns and chat are ignored
- Price tags are pinned next to each name, with the total for stacks and the most valuable row
  highlighted; unchanged pictures skip OCR, and reads slow down when nothing is found
- Not yet: Ritual's icon-only reward grid (needs icon matching and real screenshots)

## Develop

Needs Node.js and, for the screen reader, Rust (`rustup`, MSVC toolchain).

```powershell
npm install
npm run build:ocr
npm run dev
```

Other scripts: `npm run typecheck`, `npm test`, `npm run build`, `npm run dist` (Windows installer,
builds the screen reader first).

The game must run in **Windowed Fullscreen** for overlays to show. To try the overlay without the
game, point POEasy at another window:

```powershell
$env:POEASY_TARGET_CLASS = 'Notepad'; npm run dev
```

To try panel prices without the game, open the mock game window, then start POEasy pointed at it:

```powershell
npx electron tools/mock-game
```

```powershell
$env:POEASY_TARGET_CLASS = 'none'; $env:POEASY_TARGET_TITLE = 'POEasy Mock Game'; $env:POEASY_ASSUME_ACTIVE = '1'; npm run dev
```

For screenshots of the price check panel while developing, set `POEASY_CAPTURE_DIR` to a folder;
each step of a check is saved there as a PNG.

## Updates and releases

Installed copies check GitHub Releases of `Anuphat-C/POEasy` about 15 seconds after start and every
4 hours, download new versions in the background, and install them only when the player presses
**Restart to update** or quits POEasy. Settings → Updates has the on/off switch and **Check now**.
Development builds (`npm run dev`) never update.

To publish a version:

1. Raise `version` in `package.json` (updates compare versions, so every release needs a higher one).
2. Create a GitHub token with `repo` scope and set it for the session: `$env:GH_TOKEN = '<token>'`.
3. Run `npm run release`. This builds the installer and uploads it with `latest.yml` to a GitHub release.

`npm run dist` builds the same installer into `dist/` without uploading anything.

The installer is not code-signed yet, so Windows SmartScreen warns on first install.

## Layout

| Path | What it does |
| --- | --- |
| `src/main/gameWatcher.ts`, `win32.ts` | Finds the game window and tracks its position (read-only Win32 calls) |
| `src/main/windows.ts` | Main window and the transparent overlay window |
| `src/main/hotkeys.ts` | Global hotkeys, registered only while the game is active |
| `src/main/updater.ts` | Background updates from GitHub Releases (electron-updater) |
| `src/main/prices/` | poe.ninja exchange prices: parsing, cache, refresh schedule |
| `src/main/pricecheck/` | Copy item, parse item text, match trade stats, search the trade site |
| `src/main/scan/` | Panel prices: screen reader client, OCR line matching, scan loop |
| `native/ocr/` | `poeasy-ocr.exe`: screen copy (GDI) + Windows OCR, JSON lines over stdin/stdout |
| `tools/mock-game/` | A stand-in game window with a vendor panel, for testing panel prices |
| `src/renderer/src/` | Vue UI: main window views, overlay, `PriceTag` component |
| `src/shared/` | Types, config defaults and price formatting shared by both sides |

POEasy is not affiliated with or endorsed by Grinding Gear Games.
