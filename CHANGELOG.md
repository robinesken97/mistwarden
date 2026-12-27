# Changelog

All notable changes to Mistwarden are documented in this file. Mistwarden is based on [CozyVTT](https://github.com/CheekyChinchilla/CozyVTT) 1.7.0 by CheekyChinchilla (AGPL-3.0).

## [Unreleased]

### Added

- The DM can give a 5E character a lasting change (a lower hit point maximum or ability score, a resistance or immunity, a curse) from the **Effects** tab or the token's menu. Casting Greater Restoration or Remove Curse at such a character lets the DM choose what it ends.
- **A stand-in for a player who is away.** The DM names another player in a character's menu in the Party tab, for the session or until they end it. The stand-in plays the character's sheet and token as its player would, and nothing of it stays when it ends.
- More of what a feature does at the table can be set up for 5E: a state against **one named creature** (chosen on the map as it starts, with advantage on attacks against it alone, over when that creature falls), a reaction that gives disadvantage to an attack on you or on somebody else before its result is known, an opportunity attack as a creature enters the reach of a named weapon, a bonus attack with its own damage type, and an area whose damage grows with the class level.
- More of what a 5E feature does can be set up and then acts by itself: a hostile creature within 5 feet that gives no disadvantage on ranged and spell attacks, crossbows shot with every attack, advantage on the save that keeps a concentration, a hit that gives that save disadvantage, advantage on saves against the spells of a caster within 5 feet, a shield that adds to Dexterity saves against what targets its holder alone, and bonus shoves and attacks that wait for a shield or for a weapon in each hand. A way past a resistance can go by the damage type a feature was taken for, for spells alone, whose damage dice then count as at least a number. Worn armor can take a number off a nonmagical weapon's hit. A feature can count more Dexterity in medium armor and take away its disadvantage on Stealth checks. A feature can roll a melee weapon's damage dice twice once a turn and keep the higher total. A feature can allow two-weapon fighting with one-handed melee weapons that are not light. A feature can double the range of spells that make an attack roll. Grappler gives advantage on attacks against a creature its holder grapples. A feature can give proficiency with improvised weapons, thrown flasks included. A feature can keep any difficult terrain from slowing its holder on a turn it takes Dash. The save that keeps a concentration also counts the character's conditions where the campaign counts them on rolls.
- A 5E feat can now be set up for nearly all it does: spells and rituals picked from another class's list, maneuvers that spend a die of its own, metamagic without being a sorcerer, healing with a kit, temporary hit points for a group, a luck point spent on an attack against you, a third die with advantage, more from a critical hit or once a turn by damage type, a push or pull on a failed save, and a turn with Dash that ignores difficult areas. A feature's spell can also be cast with spell slots after its free use, and what of a feature stays by hand is said on its row.

- A creature's stat block has a "Place area" button in a row that has an area, and so has a spell on the sheet, where it was behind "..." before.
- The DM marks a character as a player character or an NPC from its menu in the Party tab.
- The MCP server also sets traps and triggers, paints difficult terrain, fits a map's grid to its picture, keeps playlists and moods, gives the campaign's own and imported creatures a picture, and reports what players are sent of a map.

### Changed

- A character's own page on a wide screen is one page over the full width instead of five cards that each scroll: the head as a band that leaves one line with the hit points while you scroll, the tabs under it, and each tab's groups side by side. It starts at 1000 px; narrower screens and the panel beside the map are as before.
- In the library the search row and the filters scroll away with the list, and "Back to top" brings you back to them. On a phone every panel and sheet has a closer head under its handle.
- **Light cuts through the squares.** Ground a player remembers keeps the exact shape they saw: the circle of a torch, the cone through a door, the shadow behind a corner, with nothing behind a wall. Its edge and the edge of sight are soft in every browser, Safari included, and always inwards. Before, every square a light touched was remembered whole. What was remembered before stays, as whole squares.
- Rows that open in place (library entries, spells, features, attacks, log entries, folders) open and close with one short movement instead of jumping. With reduced motion they open at once. Long spell lists answer a press faster.
- The print view: what to print stands in a column beside the paper (folded away on a narrow screen), the paper is as large as the room allows, and the head names the page in view.
- The printed pages no longer depend on how wide the window was: on a phone they now come out as on a desktop.
- The start page shows the campaign last played as a large tile. A short page ends with its content, and the night scene behind it, drawn anew, shows below and beside it.

### Fixed

- For a player with remembered ground the map is drawn faster: the grey copy of the ground is kept instead of being made at every drawing, and the soft edge of the fog costs a phone a fifth of what it did. A token with a light that is dragged over a large map with many lights has only its surroundings drawn again at each step, in a third of the time.
- On a phone the map tools stay in one column while the map moves. A finger that pans no longer shows the square under it.
- Panning and zooming the map are smoother and follow the finger, mouse and trackpad. The drawn map is moved as it is and drawn again when it rests or runs out. Moving the pointer over empty squares no longer draws the tokens again.
- The Asset Library and the token picker no longer list the pictures of the creature library to a user who runs no campaign. A figure on the map still shows its picture.
- Damage typed in by hand can be marked as a spell's, so a feat that gets past resistance with spells counts for it too.
- A luck point spent on an attack no longer takes away the reaction, so Shield and its like are still offered against the same hit.
- A Prone that only the DM sees no longer shows in the feet moved or in standing up. The DM is told that no extra feet were counted.
- A stand-in sees the save DC of an area their character's spell placed without concentration, and what it does on a creature's turn. A stand-in can no longer change the subclass or the levels of the character they play.
- Results and saves nobody answered no longer pile up for the DM. What is older than a day, or than the end of the session, closes as "Not answered", and nothing of it is applied.
- Lasting changes: no message goes out when no number changed, and a rest taken from the sheet closes the DM's open card for what it ended.
- The symbol of a smite spell covered the Spells list of the library.
- A browser that had kept the old browser icon (the dark square) now loads the new one: the icon links have a new address.
- Small flaws of look: ruled rows and clear lines in the roll windows, tighter spacing in Add token, one gap between a symbol and its label, phone windows close when their handle is pulled, readable field names when saving over newer changes, and a symbol of its own for Truesight and True Seeing.
- The log rows of contest, Dispel Magic, reaction and scroll rolls open to show what their bonus is made of, each part with its symbol.
- A check against a set DC (a scroll above the caster's level) shows the DC in the second line of its log row.
- A very long note on a piece of gear runs over the printed pages in pieces instead of leaving a page unframed.
- Flaming Sphere is 5 feet across on squares of 10 feet too.

## [2.0.0] - 2026-12-27

### Upgrading from 1.2.0

Take a backup first: `./backend/scripts/backup.sh` (the database and the uploaded files). The database migrations run by themselves on the first start. Until step 1 is done, do not hand a campaign's GM seat to someone else.

After the update, once, in this order. A build of `main` newer than 1.2.0 takes the same steps: each can be run twice.

1. Mark which sheets are NPCs. Until then the owner's role says it, so after a hand-over the old GM's NPC sheets would count as player characters.

```bash
docker compose exec -u appuser backend node dist/scripts/backfillNpcMark.js --dry-run
docker compose exec -u appuser backend node dist/scripts/backfillNpcMark.js
```

2. As an administrator, in a campaign under **Library**, **Spells**, the "+" button: **Update SRD spells**. Without it Haste and Heroes' Feast keep asking for a saving throw, and Flame Strike and Ice Storm grow wrongly in a higher slot.
3. In the same menu: **Import SRD character options** (**Update SRD character options** where they are there already). A Life cleric's domain spells and the subraces' darkvision come with it.
4. Under **Library**, **Creatures**, the "+" button: **Import SRD creatures** (**Update SRD creatures** where they are there already). Creatures imported earlier get the sentence that heads their legendary actions; their pictures and favourites stay. Creatures already on maps, and your own copies, keep their old stat block: place them again.
5. Under **Library**, **Items**, the "+" button: **Import SRD items** (**Update SRD items** where they are there already). A server updated from 1.2.0 has no SRD weapons, armor or magic items until then. Items of the same name from another source stay beside the SRD ones, and so does a campaign's changed version of an SRD item.

Steps 2 to 5 need the server to reach `api.open5e.com`, and overwrite SRD entries you changed by hand. Symbols, short lines and your own books stay.

6. Import your own books again (**Administration**, **Library**, **Import book**) with **Replace entries this tag already holds** on. This overwrites what you corrected by hand in those entries.
7. Fill what the libraries and sheets stored before lacks: what a passed save leaves (without it a successful save can halve damage that should be none), item details, and the rolls and charges of healing potions, staffs and wands. Only missing values are written (an Acid Arrow stored with its later damage joined to the first is the one exception). Run each with `--dry-run` added first: it writes nothing.

```bash
docker compose exec -u appuser backend node dist/scripts/backfillSpellMechanics.js
docker compose exec -u appuser backend node dist/scripts/backfillItemFields.js
docker compose exec -u appuser backend node dist/scripts/backfillInventoryLibraryData.js
docker compose exec -u appuser backend node dist/scripts/backfillChargedItems.js
```

8. On each character sheet: "..." menu, **Update features**.
9. Everyone reloads open Mistwarden pages. If you use the MCP server, run `npm ci` in `mcp/` and restart it.

What changes in existing campaigns:

- An area takes in every creature whose square it touches, not only one whose centre is inside (**Rules** tab, **Who is in an area**).
- Walls and closed doors stop spell areas (**Walls stop spell areas**).
- Players push or pull only when a spell, a feature or a won Shove lets them (**Players may push or pull creatures**).
- With **Track encumbrance** on, carrying more than the carrying capacity leaves a speed of 5 feet.
- A creature that no player controls and that has no disposition is hostile. A player's character stays with the party.
- Where a map's fog is on and nothing was ever revealed, players see only their own creatures. Reveal where the party stands, or switch the fog off.
- With the 2014 rules, exhaustion 4 halves the hit point maximum.
- A session nobody has played in for 24 hours ends by itself (**Session** tab, **End a forgotten session**: 12, 24 or 48 hours, or off).
- A Constitution item whose hit points you typed into the maximum by hand counts twice: set the maximum once without them.

To clean up by hand:

- Delete areas on maps that instant spells left (Fireball, Thunderwave, Cone of Cold). Old ones keep their dice and go on hitting.
- Place lasting Web, Entangle, Grease, Sleet Storm and Black Tentacles areas again: one placed before gives no condition.

Going back means restoring the backup, not only checking out the older code: an older version does not know what this one saves, and refuses or drops parts of a sheet. The commands are under "Going back to the version you came from" in `docs/DEPLOYMENT.md`.

### What Mistwarden can do now

Mistwarden 2.0 is a virtual tabletop you host yourself, for playing by the SRD 5.1 rules, with simpler sheets for other games.

#### Character sheet

- A new sheet for 5E characters that opens beside the map or on a page of its own, on phone, tablet and desktop.
- Armor Class, speed, initiative, attacks, spell slots and how many spells can be prepared are worked out from the character. Armor Class, speed, initiative, attacks and spell DCs show where they come from.
- Features keep count of their uses and have Use buttons; items, charges and active effects work from the sheet.
- A character in another form (Wild Shape, Polymorph) has that form's sheet.

#### Building and levelling

- A guided character builder, and a level-up assistant that can be undone, with DM approval if the campaign wants it.
- Multiclassing and feats; choices are asked where a feature is gained, and a known spell can be swapped.
- Classes, species, backgrounds and feats from the SRD, and from books an administrator imports.
- With an AI provider set up and **Players may use AI writing help** switched on, players can ask for a backstory while building a character, or for a session summary in their notes.

#### Combat and the log

- Choose targets on the map or in the turn order; the server rolls the attack, damage and saves, and applies them on their own or after the DM's approval.
- Cards ask a player to react, for example with an opportunity attack, Uncanny Dodge or Counterspell.
- The turn shows what is left of action, bonus action, reaction and movement, with Dash, Disengage, Dodge, Help, Hide, Ready, grapple and shove.
- The DM asks for checks, compares Stealth, handles surprise and group initiative, goes back a turn and awards XP.
- Death saves, stabilising, revival, resistances and immunities; cover and flanking as optional rules.
- One log holds the rolls, the fights and the messages.

#### Spells and areas

- Spell areas are aimed on the map in their real shapes and take in the squares they hit; walls stop them.
- Lasting areas such as Web or Entangle act on whoever is in them, and can be escaped.
- Concentration, held spells, casting in a higher slot, Metamagic, Dispel Magic and Counterspell.
- Scrolls, wands and staffs cast their spells.

#### Creatures and forms

- Stat blocks with roll buttons, spell slots and daily spells, legendary, lair and recharge actions, and traits that act by themselves.
- Wild Shape, Polymorph, True Polymorph, Shapechange and shapechangers.
- Conjured and raised creatures are placed for the caster, companions grow with their owner, and creatures can be ridden or dragged along.

#### Effects, conditions and travel

- Conditions and effects with a round clock and auras; the DM can keep any of them hidden.
- Diseases, poisons, madness, curses, unidentified items and the SRD's magic items.
- A creature's hit can leave a lasting change on a 5E character, such as a wight's Life Drain, a shadow's Strength Drain, mummy rot or lycanthropy. A rest ends what a rest can end, and the DM ends the others on the **Effects** tab.
- Time passes by minutes and rests, with days of travel, food and water, and downtime.

#### Map, fog and walls

- Upload a map or draw one in the Mapmaker, on a square or hex grid that can be fitted to a printed one.
- Fog of war, walls, doors, lights and senses decide what each player sees.
- Secret and stuck doors, traps that can be found and disarmed, objects that can be broken, and conditions of a scene such as heavy rain.
- Measuring, pinging, a laser pointer, drawing, difficult terrain, water, climbing, swimming and flying.
- The DM can look at the map the way a player sees it.

#### Library and own books

- Creatures, spells, items, character options and roll tables in one library, with treasure handed out from a table.
- Import your own books from Markdown or JSON; features of those books can be given rules of their own.
- Each campaign picks which books it lists, and can use the 2024 exhaustion and one spell slot per turn. A 2024 surprise or grapple is rolled by hand.

#### Notes, handouts and printing

- Handouts hold pictures, documents and lore, shown to everyone, to chosen players or to nobody.
- Private notes and session recaps, with AI writing help if set up.
- Print a 5E sheet and spellbook or a blank sheet, or save them as PDF; an administrator can supply a form PDF.

#### Playing at the table

- Choose how much the app does: Digital, Hybrid, Table or Custom, rule by rule.
- At a table with real dice, players type what they rolled.
- Invite players, make any of them a spectator, hand the DM seat to someone else, or leave a campaign.
- The last session can be reopened, and the time in between does not count toward its length.
- Music, playlists, weather and time of day for the scene.
- A guided tour and a practice campaign to try the tools.

#### Look

- A near-black theme by default, three more and a custom one; the other thirteen older themes are replaced by the closest of these, light for light and dark for dark.
- One set of dice and symbols across the app, with room for the map on wide screens and layouts for phone and iPad.

#### Safety and hosting

- Runs on your own server with Docker, with two-factor sign-in, an admin panel, backups and campaign export and import.
- An optional MCP server lets an AI assistant build scenes in a campaign and, if switched on, help run the game.
- Security: a creature under the fog of war is no longer sent to players' browsers or given away by the turn order, and players can only target what their map shows.
- Security: hidden effects and hit point changes stay with the DM, and a hidden token name no longer gives away its character sheet or name in rolls and chat.
- Security: rolls and saves the server makes for the DM's creatures, zones and traps no longer reach other players, also after the DM seat was handed over.
- Security: an area's save DC, a push's chat line and a player's AI session summary no longer tell players what they may not see.
- Security: an asset's tags are shown only to its uploader, the campaign's DM and administrators (everyone for global assets).
- Security: `mysql2`, which the `prisma` command line tool brings along, is pinned to 3.26.1 (GHSA-f763-mv98-7rv9).

#### Fixed since 1.2.0

- A server set up before this release can import the SRD weapons, armor and magic items, and update imported SRD creatures.
- SRD spells such as Haste no longer ask for a saving throw they do not have, once the SRD spells are updated.
- Conditions, exhaustion and critical hits follow the SRD more closely.
- A roll the server refuses no longer switches **Secret roll** off.
- A tab left open across an update reloads itself instead of failing to open a page.

The full list of changes is in the git history: [compare 1.2.0...2.0.0](https://github.com/robinesken97/mistwarden/compare/v1.2.0...v2.0.0).

## [1.2.0] - 2026-12-06

Read the [1.2.0 release notes](https://github.com/robinesken97/mistwarden/releases/tag/v1.2.0).

## [1.1.0] - 2026-11-29

The first feature release: a map-first layout, a campaign gallery, 3D dice, hex grids, spell areas, a spell library, practice campaign with guided tours, optional AI writing help and an MCP server for building scenes. Upgrading needs no manual step; the database migrations run on start.

**Known limits:** not yet tested on a real iPad or in Safari 17.

### Added

**Layout and scenes**

- Map-first layout. On wide screens a top bar (**Library**, **AI**, **As player**, **⋯**, the session chip), a tab column and a tool rail with cards beside the map; on tablets and phones a dock below the map (folded at first, 40 % and full), a ⋯ sheet with the Library tiles and an action-sheet token menu. All selects share one look.
- Duplicate scene: **Duplicate…** in a scene card's **⋯** menu copies the scene, with **Tokens**, **Fog** and **Drawings** each set to **Leave out**/**Reset** or **Copy**, and opens the copy to prepare on your screen only.
- Scene templates: **Save as template…** keeps a scene as a template of the campaign, listed under **Templates (n)** in the Scenes panel; **Use template** (or **Create scene › From template ›**) makes a fresh scene from it. Templates are never active and never reach players.
- **Create scene** asks where to start: **Blank scene**, **From a map picture** or **From template ›**.
- Grid look per scene: line colour, opacity and line width, set in the **Grid** card and applied to every screen; each viewer can still hide the grid on their own screen.
- Hex grids (point-up or flat-top), a grid offset and fractional grid sizes. Grid detection reads both axes, finds sub-pixel periods and an offset, and **Apply** sets size and offset.
- Optional snapping per scene: with **Snap tokens** off, tokens rest between squares; the GM can place freely on a snapped scene with Alt-drag or **Place tokens freely**.
- Large map pictures are stored shrunk to 4,096 px on the longer side so tablets with little memory can hold them.

**Tokens and creatures**

- Stat block cards for the GM: **Stat block** on the token card, a double-click on the token or its name in **Initiative** opens a card beside the map (two where there is room, **Pin** keeps one; a sheet on a phone) with roll buttons for saves, skills, attacks and damage.
- Token size: the GM drags the corner handle of a selected token, or chooses **Size** (1 × 1 to 4 × 4) in its menu.
- **Creature size from stat block** in Campaign Settings (**Off** or **On**, off at first): on, a token placed from a creature takes its stat block's size.
- Tokens without a picture are drawn as a symbol for the creature type or character class (27 symbols from game-icons.net, CC BY 3.0) with a ring in the disposition's colour, and tokens can show a name plate under them. The GM can keep a token's name from the table.
- Riding: **Mount on…** and **Dismount** in a token's menu couple a rider to a mount; the pair moves as one, also live while dragged.
- Carried lights: a torch or lantern on a token that follows it; players see it only if they own the token or have the bearer in sight.
- Darkvision on the 5E sheet; the GM's save sets the sight radius of the linked tokens.
- HP bars of hostile and unaffiliated tokens are hidden from players at first; friendly and neutral tokens show theirs.

**Spells**

- Spell areas on the map (sphere, cylinder, cone, line, cube, with a look per element, shared or GM-only), placed by hand, from the sheet or from a spell.
- Spell Library under **Library › Spells**: the SRD 5.1 spells with areas read from their text, campaign spells and spells an admin imports from Markdown.
- Admins can import 5e-style stat blocks as Markdown creatures, and spells as Markdown, each with a dry run, a report and replace-by-tag; a dash as challenge rating counts as no rating.

**Table**

- Campaign gallery: pictures filed in named folders and shown to everyone or to chosen players, who see them as a handout.
- 3D dice: every visible roll tumbles across the table and lands on the server's result, the same on every device; a CSS version is the fallback and **Display on this device** can turn it off.
- Fog by **Box**, **Brush** or **Lasso**, rounded edges, and drifting mist over the GM's fog.
- Asset Library: **Import ZIP** of pictures, with folders becoming tags, as a job with progress.
- Backups also write the uploaded files, and the restore script takes them back.
- Practice campaign: every user can open one small campaign of their own to try the tools on and reset it.
- Guided tours for GMs and players, started only from the **Tour** button.

**AI and automation**

- Optional AI writing help for GMs (an NPC, read-aloud text or notes) through Claude or a local OpenAI-compatible model; off unless the server sets `AI_PROVIDER`.
- MCP server (`mcp/`) that lets a coding assistant build scenes from your own notes and map pictures as the GM: tools for maps, walls, lights, fog, tokens, creatures, spells, areas, notes, gallery, chat, dice and initiative, with a manifest of what it created and an optional co-GM mode.
- REST routes for the GM's table actions (chat, dice, vibe, atmosphere, spell areas, exploration reset) and for the initiative tracker.

### Changed

- Campaign maps are called scenes. The Map Library is now **Library › Scenes** and opens in the left panel slot beside the tab column on wide screens, as a sheet on tablets and phones. **Open to prepare** keeps the panel open on wide screens.
- **Library › Tokens**, **Creatures**, **Token Templates** and **Spells** open in the panel slot the same way, and their forms open as a step in the panel.
- Rail tools open cards (grid, tools, GM tools, drawing); drawing uses the player's colour.
- **As player** replaces Preview Player View, and the 5E sheet has an Overview tab, accent boxes and an optional portrait.
- A scene card's pencil, download and bin buttons moved into its **⋯** menu (**Duplicate…**, **Save as template…**, **Edit…**, **Export as .uvtt file**, **Delete…**).
- The checkboxes in the delete-scene question, the Universal VTT import, Campaign Settings, Display and the token editors became two-segment choices such as **Keep**/**Delete**, **Off**/**On** or **Sight passes**/**Blocks sight**.
- AI writing help moved from Notes to a card under the top bar's **AI**, with a preview, **Insert into note** and **Save as note**.
- Move to Map offers no scene templates. A mouse's selection keeps the token card, as a finger's does.
- The favicon is a crisp transparent lantern.
- Touch targets are 44 px on touch screens only, UI labels are at least 12 px, light themes keep readable text contrast, GM panels follow light themes, and the page scales on 4K screens.
- On phones the map fits the screen with the Admin 2FA and backup-code banners shown, and the 5E sheet follows its own width.

### Removed

- The unused `react-resizable-panels` dependency.

### Fixed

- Mist no longer reads as a repeating pattern when zoomed out, and does not cover the darkness of dynamic lighting.
- Clipped texts wrap, rail labels hide when they would be clipped, and the tour fits phones.

[Compare 1.0.0...1.1.0](https://github.com/robinesken97/mistwarden/compare/v1.0.0...v1.1.0)

## [1.0.0] - 2026-11-24

Read the [1.0.0 release notes](https://github.com/robinesken97/mistwarden/releases/tag/v1.0.0).

---

The history before Mistwarden 1.0.0 is in [CozyVTT's changelog](https://github.com/CheekyChinchilla/CozyVTT/blob/main/CHANGELOG.md).
