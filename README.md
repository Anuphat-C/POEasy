# POEasy

A Path of Exile 2 helper for Windows: price overlays, price checks, build compare and crafting odds.
English game client only. No login, no game memory reading: POEasy only looks at the screen,
the clipboard and public price data.

## Status

Phase 0 (foundation) is done:

- Finds the game window and lays a click-through overlay exactly over the game picture
- Hotkeys that are active only while the game is the active window; each can be changed in Settings, whatever language the keyboard types
- `F5` in game goes to your hideout: one press types `/hideout` in chat once, without using the clipboard;
  press again up to five times a second if it did not take, while holding the key sends it only once
- Lives in the system tray, with no taskbar button. `Shift+Space` in game shows the window over the game,
  and pressed again (or a click on the game) goes back; closing or minimizing it leaves POEasy in the tray
- Settings (league, small-price currency, hotkeys, start in tray, updates)
- `%APPDATA%\POEasy\poeasy.log` notes each start, why POEasy stopped and how long each price check took to open (never sent anywhere)
- Layout adapts from a 520 px wide window to wide screens
- Automatic updates from GitHub Releases
- Exchange prices for 15 poe.ninja categories, cached on disk and refreshed hourly; a category that a new
  league adds is picked up from the trade site's own groups
- Point at a listing in the price check to see the seller's whole item in the game's own item window: title bar,
  lettering, colours and order of lines. What yours has stands at the edge of each line; DPS and the mods only
  yours has are in a strip below. It comes with the prices, so it costs no extra request to the trade site. The
  window's pictures (poe2db) and lettering (the trade site's fonts) are GGG's: each copy of the app saves them
  for itself (about 90 kB) and shows a plain frame until then
- New bases, uniques, mods and item classes come from the trade site's lists. A copy ships with each version
  (`npm run trade-lists` renews it before a release); POEasy asks for newer ones after three days, or after one
  for an item they do not know, one list a minute
- Price lookup page and the price tag used by every overlay

Phase 1A (price check) is in progress:

- `Ctrl+D` over an item in game sends one Ctrl+C, reads the item text and opens the price check panel
- "Trade site" opens pathofexile.com/trade with the same search filled in, at any time
- Mods are matched to trade site stats; pick mods, edit min/max, choose instant buyout or in person
- Totals like the trade site's pseudo stats: total elemental resistance (all elemental counts three
  times), total resistance with chaos, and life, mana or an attribute when two
  or more lines add to it, implicits and runes included; a ticked total replaces the lines it adds up
- Item level, sockets, exact base, corrupted and unidentified are buttons in one row: press the name to
  switch it, type in its number to change it (item level and base are on for normal and magic bases).
  The last button unticks every mod at once, and ticks them again; minimums start at the item's own values, and Settings → Price check can start them lower
  (up to 30%; attack speed and crit move half as much)
- The name and the price stay in place while filters and listings scroll under them; press anywhere on a
  line to tick it, right-click a number to clear it. Ticking a mod, changing a number or trying a rune spends no search: press Search, or rest the
  mouse on it, once everything is as you want it
- poe.ninja categories that fail to load keep their last prices and are tried again within minutes
- Fits searches into the short ones the trade site takes without a login: rarity, corruption, item level and the
  like are checked on the listings instead. If that is not enough, sockets and DPS leave the search first and the
  least wanted mods after them; POEasy then looks for those on the items of the 20 cheapest listings. When nobody
  sells one with everything, it shows the closest and what they lack; when better ones may be further down the
  list, it gives no price rather than a misleading one.
  A search known to be too long is never sent: refused requests can get an address shut out for minutes
- Each request to the trade site is noted in `poeasy.log` (its kind, the answer's status and the site's count, no
  item or seller), so the cause of a wait can be traced
- Searches the official trade site (no login), stays under its rate limits, skips bait listings
- Weapon and armour numbers to search by, worked out from the item: total, physical and elemental
  DPS, attack speed, crit, armour, evasion, energy shield, block, spirit
- Rate limits: follows the trade site's own count of searches from your IP (the browser and other
  trade tools count too): five searches in ten seconds, then a short countdown and the search goes on
  by itself (it waits up to a minute). Searches made elsewhere earlier only hold a search up while the
  site still counts them, and up to three places stay free while another trade tool searches too, so
  the two do not lock each other out. The same search within three minutes reuses its result
- Rune sockets can be searched next to the item level; an item with more than an Artificer's Orb gives
  (over 2 on body armours and two-handed weapons, over 1 on the rest) is searched by them right away
- Enchants, runes and implicits are listed first, as on the item in game, then totals, then the rolled
  modifiers with the most sought after and the best tiers on top.
- Rare and magic items open with no mod ticked and search once you tick one (weapons search by Total DPS
  right away): all mods at once would find nothing. Each has a bar to drag its minimum down
- Uniques: each roll is drawn between the lowest and the highest it can be, and its minimum starts at
  its own roll; mods without a roll and runes are folded away. poe.ninja's price and its change over
  seven days show next to the live listings
- Mageblood: each Legacy is listed once and ticked, with the number of duplicates as a line of its own
- Unidentified uniques: the panel shows a picture and price of every unique made on that base; pick the
  one in the game and it is searched by name among unidentified listings
- Fractured, desecrated (Abyss) and crafted mods are searched as plain ones, so items with the mod turn
  up whichever way they got it; the small label by the mod only says where it came from. Two lines with
  the same stat are added up, as the trade site does
- Uniques whose mods have no numbers (Pale Sovereign's Demand, Split Personality) list them to tick like any other, and so do mods the site words in another way than the game
- Relics are searched with the trade site's own list of relic mods, on their base and without item level
- Tablet mods the trade site has twice (additional Azmeri Spirits and Strongboxes, where Overseer Tablets
  have a stat of their own) are searched by both
- Matches the game's wording to the trade site's: rolls that are words (Mageblood legacies), mods over
  several lines, plurals, granted skills; lines the site cannot search are listed as such
- The panel opens in the middle of the game picture, from top to bottom. The hotkey's letter is let go for the game
  right away, so checking with Alt+D does not make the character walk
- Stackable items show the poe.ninja exchange price of the whole stack straight away, a full stack, how many
  trade per hour. Who sells it is one click away in the browser: the trade site's exchange needs a login
- Try a rune (weapons and armour) or a catalyst (rings, amulets, jewels) on the item before buying it: its numbers,
  the build comparison and the search follow, with the cost next to it
- Weapon and armour numbers are searched as at 20% quality, as the trade site counts them; the item's own number is
  in the hint. Open prefixes and suffixes, quality, mirrored, sanctified and a weapon's only element can be searched too
- Listings by time listed, by currency, and one per seller. The mouse wheel or the arrow keys change a number in its box
- Waystones: press a mod to mark it dangerous, careful or good; it keeps that colour on every waystone
- Links to the item on the wiki, poe2db, Craft of Exile and FilterBlade, opened in the browser
- Skill gems: searched by name with gem level, quality and gem sockets, each with a minimum and maximum.
  As in Exiled Exchange, level 19, 16% quality or 3 sockets and up start ticked
- Waystones: the trade site's map numbers (tier, Waystone Drop Chance, Item Rarity, Monster Rarity,
  Monster Effectiveness, Monster Pack Size, Revives) and the number of modifiers, all unticked so the
  player picks; searched in the Waystone category (the trade site's item box has no "Waystone (Tier
  15)"). The mods are folded away
- Tray / Overview: price check item text already on the clipboard

- With a build chosen, each listing shows what it would change in your DPS and effective HP. Sort by price, DPS,
  effective HP or value (what it gains for each divine). The items come with the listings, so this asks the trade
  site nothing more
- History page: the last 100 items you checked, what they were worth then and at the check before. Opening one checks
  it again with the same mods ticked, without the game. Kept on this computer only (`price-history.json`)

Prices on Ritual and Expedition:

- One key (F6 at first) reads the screen once and pins prices on the Ritual favours window or the Expedition panel
  that is open: Runeshape Combinations and the vendors. Nothing is read without a key press, as GGG's third-party
  policy asks. The tags go when you press Esc or Space, walk, click elsewhere, or after 30 seconds; pressing the key
  again reads again
- The left 55% of the game picture is read with the OCR built into Windows (`native/ocr`, a small Rust program; no
  game memory, no key presses). A second reading of the same picture at another size catches what the first missed.
  Prices are up in about 0.1 to 0.35 s
- Expedition: rows such as "3x Gemcutter's Prism" are matched to poe.ninja prices by the whole name, allowing small
  OCR slips. The total of a stack is shown and the most valuable row highlighted; a row without a price gets a "?"
- The Currency Exchange, stash, inventory and chat get no prices
- Ritual's picture grid (no names): the 12 x 10 grid is found by the "Favours" title, the tribute counter or the button
  under it, and lined up with its own grid lines; every spot is compared with the saved pictures of every priced item
  (poe.ninja's stackables and uniques). Only clear matches get a tag. Greyed-out items are matched by brightness alone.
  Stack counts the OCR reads in a cell's corner multiply the price
- On a new install the pictures of priced items load before all others (about 15 seconds); a press before that says so
  instead of showing half the prices
- Unique prices come from poe.ninja's listings and always show as approximate (~): the rolls are not visible in the
  grid. Where a picture has several bases, the cheapest is shown. Rare and magic gear shows no price
- The overlay is left out of screen copies (Windows 10 2004+), so the tags never cover what POEasy reads; screenshots
  and streams do not show them either

Tools page:

- Saved stash searches: one key types a text in the search box of the open stash or vendor (Ctrl+F, the text, Enter)
- Find the waystones you can run: one key (F7 at first) searches the open stash tab for waystones with none of the mods
  you marked dangerous; leaving out careful mods and asking for a good one are switches. The search is made from the
  shortest pieces of text that fit only those mods, and what does not fit in the search box is listed
- Chat commands of your own, one line for each key press: commands (`/...`) or an answer to the last whisper
  (`@last ...`). POEasy never posts in public chat and never sends two lines with one key
- Experience penalty of the zone at your level, over the game. Off until you switch it on: it reads the game's log
  file (`Client.txt`), takes only level-ups, zones and the name of the last whisper from it, and stores or sends none
  of it. The formula is the one on [poe2wiki](https://www.poe2wiki.net/wiki/Experience)
- Stopwatch, notes and your own pictures over the game, each with a key
- Craft log: a key writes the hovered item to a CSV file in `Documents\POEasy\Craft logs`, with the mods that came
  and went since the last press

Phase 2 (build compare) is in progress:

- Pick a build on the Build page: from Path of Building (PoE2)'s own build folder on this PC
  (followed, so saving in PoB updates POEasy), or by pasting a PoB code or a pobb.in / pastebin link
- POEasy runs Path of Building's calculation code without a window (`native/pob`, a small Rust host
  for PoB's own LuaJIT), so the numbers match PoB's "Equipping this item will give you" list.
  Its game data takes close to 300 MB of memory, so it is closed after 5 minutes without use; the
  next comparison opens it again, which takes a few seconds
- The price check panel shows what the item would change: DPS, effective HP, life / energy shield /
  mana / spirit and resistances, per slot it fits (e.g. Ring 1 / Ring 2), with every stat's before and
  after below
- The Build page shows the build like Path of Building does: worn gear on a character figure with each
  item's properties and mods, jewels in the tree, skill gems and supports, and PoB's full stat list.
  Picking an item shows what it gives the build (without / with, in plain grey); "Try an item"
  compares an item copied in game (Ctrl+C or Ctrl+Alt+C, one button) or pasted, exactly as copied;
  saving the build again in PoB lists every stat that moved since the last save
- Calcs tab: PoB's own Calcs sections (hit damage, rates, crits, ailments, life, armour, damage
  taken...) for any skill of the build. Pointing at a number shows how it is worked out and every item,
  passive and skill it comes from; clicking keeps that open. Searching for an item or a passive finds
  every number it adds to. Gear being tried on counts too
- Passive tree tab: PoB's own tree data drawn with the build's passives lit (weapon set I / II in
  their own colours), jewels in their sockets, search, zoom and pan, and lists of keystones,
  ascendancy passives, jewel sockets and notables
- Pictures of gear and jewels, skill and support gems, and the build's notables, keystones and
  ascendancy passives (on the tree and in its lists). Anything not saved yet is asked for as soon as
  the build loads and pops in. A drawn icon of the item's kind stands there until its picture arrives
- No login: builds never come from the account; only pobb.in / pastebin are fetched, and only when
  the player pastes a link

Phase 3 (crafting) is in progress:

- Craft page: start from a base picked from pictures of every base, or paste an item copied in game (Ctrl+C or
  Ctrl+Alt+C) and keep crafting it
- Edit by hand: press a mod or tier in the pool to put it on the item, right-click a mod for its
  details, values, Fractured / Crafted / Desecrated mark, or to remove it. Filter the pool by tag
- Mods about to change light up as in game: with a currency in hand, or an omen on, every mod it can
  replace, remove or transform is marked. With Whittling that is each mod of the lowest level, and one
  of them goes at random
- Expedition: Alloys, Fluxes, and the runes that open special mods (Decay, Marksman, Chronomancy,
  Berserking, Soul, Destruction), one more suffix or one more crafted modifier. The pool also lists mods
  that come only from Alloys, essences, bones, an Altered Collarbone, Bloodvials or the Genesis Tree
- Total spending stays in view under the item, with a price for each currency used
- Inventory: 12 by 12 tabs that keep crafted items until you delete them, with drag and drop, import
  and export. Drag one onto a gear slot on the Build page to try it on; your build file never changes
- Send an item straight to the Build page's Try an item to see what it changes
- The Craft page keeps the item and its history while other pages are open, until POEasy closes
- Base picker: armour, boots, gloves and helmets split by attribute (Str, Str/Dex, Dex,
  Dex/Int, Int, Str/Int, Str/Dex/Int); same-size tiles, Runeforged bases marked with a tag
- Pictures follow the current patch. Which picture belongs to which base, gem or unique comes from
  the game files as exported by [RePoE](https://github.com/repoe-fork/repoe-fork) (MIT), and the
  passives' from Path of Building's current tree; the pictures are RePoE's copies, or poe2db's
  (cdn.poe2db.tw) for the few RePoE leaves out. At the first start POEasy saves every one (bases, gems,
  uniques, passives; about 25 MB) in the background and shows them from disk from then on, offline
  too. RePoE is asked for 32 at a time, which takes under a minute, and fewer once it asks to slow
  down; poe2db for one at a time, with pauses. The title bar shows how far it is. Which name goes
  with which picture comes with the app (`npm run art-names` renews that list). Each week it checks for a new patch and fetches only what is new.
  Settings shows progress. The art is GGG's, so POEasy does not ship it in the installer: each copy
  of the app fetches it for itself
- Works like the game: click a currency in the stash to pick it up, then click the item. Shift keeps
  it in hand; right click or Esc puts it back. Undo and redo (Ctrl+Z, Ctrl+Y) with a history of what
  each step did and what it cost at poe.ninja prices
- Stash tabs: orbs (normal, Greater and Perfect), Vaal Orb, essences (Lesser to Perfect and the
  corrupted ones), omens, Abyss bones with the Well of Souls (three choices, Abyssal Echoes reroll),
  and the Conquerors of Wraeclast items: Forgemarks, Upgrading Forgemarks and Bloodvials on the mod
  you click, then the Reforging Bench
- Mods are coloured by where they came from, as in the game: fractured, desecrated (green edge),
  unrevealed, essence, marks and reforged
- Roll weights from [poe2db.tw](https://poe2db.tw) (CC BY-NC-SA 3.0), fetched once a week per item
  class; every tier counts as equally likely where poe2db has none
- Goal: type the mods you want and pick a tier; one button simulates three ways to get there (exalt
  and annul; build up and start again on a miss; Chaos spam) and says which is cheapest, with the
  next step to take
- Assumed where the game does not say: Vaal Orb outcomes are equally likely; Greater and Perfect
  Forgemarks roll mods of at least level 35 and 50

## Develop

Needs Node.js, Git and Rust (`rustup`, MSVC toolchain) for the two helper programs.

```powershell
npm install
npm run build:ocr
npm run build:pob
npm run dev
```

`npm run build:pob` downloads the Path of Building (PoE2) version named in `native/pob/POB_VERSION`
into `native/pob/upstream` (not committed) and builds `poeasy-pob.exe`, which links to PoB's own
`lua51.dll` (PoB's LuaJIT adds syntax such as `+=` that stock LuaJIT cannot read). To move to a newer
PoB, change `POB_VERSION` and run it again.

GitHub checks for a newer PoB every day (`.github/workflows/pob-release.yml`) and opens an issue when
there is one. `node scripts/check-pob.mjs --dry-run` does the same check without opening anything.

Other scripts: `npm run typecheck`, `npm test` (the engine tests run once `build:pob` has been run),
`npm run build`, `npm run dist` (Windows installer, builds both helper programs first).

The game must run in **Windowed Fullscreen** for overlays to show. To try the overlay without the
game, point POEasy at another window:

```powershell
$env:POEASY_TARGET_CLASS = 'Notepad'; npm run dev
```

To try the price check without the clipboard, put copied item text in a file; POEasy checks it
a few seconds after starting:

```powershell
$env:POEASY_TEST_ITEM_FILE = 'C:\path\to\item.txt'; npm run dev
```

To try panel prices without the game, open the mock game window, then start POEasy pointed at it:

```powershell
npx electron tools/mock-game
```

```powershell
$env:POEASY_TARGET_CLASS = 'none'; $env:POEASY_TARGET_TITLE = 'POEasy Mock Game'; $env:POEASY_ASSUME_ACTIVE = '1'; npm run dev
```

`MOCK_SHOT` makes the mock game window show a saved screenshot instead (for example a Ritual
favours window): `$env:MOCK_SHOT = 'C:\path\shot.png'; npx electron tools/mock-game`.
Screenshots kept in `tests/local/` (not committed: the pictures are GGG's art) run extra tests.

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
| `src/main/input.ts`, `chatCommand.ts` | The key presses sent to the game: one copy, one stash search, or one chat line |
| `src/main/tools/` | Tools page: game log reader, craft log, stopwatch, pictures over the game |
| `src/main/updater.ts` | Background updates from GitHub Releases (electron-updater) |
| `src/main/prices/` | poe.ninja exchange prices: parsing, cache, refresh schedule |
| `src/main/pricecheck/` | Copy item, parse item text, match trade stats, search the trade site |
| `src/main/scan/` | Prices on Ritual and Expedition: screen reader client, row and grid matching, one read per key press |
| `native/ocr/` | `poeasy-ocr.exe`: screen copy (GDI) + Windows OCR, JSON lines over stdin/stdout |
| `src/main/build/` | Build compare: build codes and links, PoB's build folder, engine client, build state |
| `native/pob/` | `poeasy-pob.exe` + `bridge.lua`: runs Path of Building (MIT) headless, JSON lines over stdin/stdout |
| `tools/mock-game/` | A stand-in game window with a vendor panel, for testing panel prices |
| `src/renderer/src/` | Vue UI: main window views, overlay, `PriceTag` component |
| `src/shared/` | Types, config defaults and price formatting shared by both sides |

Build compare uses [Path of Building Community (PoE2)](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2),
MIT licence; its licence ships with the installer in `resources/pob/LICENSE.md`.

POEasy is not affiliated with or endorsed by Grinding Gear Games.
