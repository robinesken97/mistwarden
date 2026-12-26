# Changelog

All notable changes to Mistwarden are documented in this file. Mistwarden is based on [CozyVTT](https://github.com/CheekyChinchilla/CozyVTT) 1.7.0 by CheekyChinchilla (AGPL-3.0); CozyVTT's own history follows below the Mistwarden releases.

## [Unreleased]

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
- With the 2014 rules, exhaustion 4 halves the hit point maximum.
- A Constitution item whose hit points you typed into the maximum by hand counts twice: set the maximum once without them.

To clean up by hand:

- Delete areas on maps that instant spells left (Fireball, Thunderwave, Cone of Cold). Old ones keep their dice and go on hitting.
- Place lasting Web, Entangle, Grease, Sleet Storm and Black Tentacles areas again: one placed before gives no condition.

Going back means restoring the backup, not only checking out the older code: an older version does not know what this one saves, and refuses or drops parts of a sheet. The commands are under "Going back to the version you came from" in `docs/DEPLOYMENT.md`.

### Fixed (the table's tour and the practice campaign)
- The tour names what the table shows now and says where to find it on a phone or tablet. A map step folds an open panel that covers its button.
- The tour has short new steps: pressing a token, choosing a target, Place area, whose turn it is, and for the DM View, Handouts and Scenes.
- The practice player has a character of their own, Practice Scout, with a Shortbow, Fire Bolt and Burning Hands, and the Practice Hero has a Battleaxe. Before a player joins, Practice Scout is the DM's.
- The practice campaign shows a running spell held by concentration and a Grease zone, and its Wolf and Skeleton have a stat block on every instance. Reset the practice campaign to get all of this.
- A reset of the practice campaign now also removes attacks, casts and effects. Before, an attack not yet applied still waited after the reset.

### Changed (creatures under the fog of war)
- A creature under the map's fog of war no longer reaches the players' browsers at all, as one the DM has hidden. Before, it was sent and only covered on the screen. It is left out of their turn order too, and its rolls and casts show in the DM's log alone unless the DM says otherwise. A player's own creatures stay theirs.
- On a map whose fog is on and was never revealed, players now see only their own creatures, and a spectator none, until the DM reveals something. Reveal the squares the party stands on, or switch the map's fog off where it was never meant to be used.
- The party is known to the party: a player's character under the fog keeps its place in the turn order, its name and its open rolls for everyone. Only its token on the map is gone for those who do not see it.
- Pages that are open during the update must be reloaded once, or they miss creatures that come out of the fog.
- It appears and disappears for the players in the same moment as the fog changes over it, by the brush, a rectangle, all at once or the switch, and as it moves over the edge or changes its size.
- An opportunity attack on a creature that has just left into the fog counts by where it stood when it left, also where another reaction was answered first.

### Fixed (the map on the players' screens)
- A slow send of the map no longer puts back an older copy over a newer one, with a token on it that the DM has hidden meanwhile.

### Fixed (creatures under the manual fog)
- A creature under the map's manual fog now counts everywhere as one the players cannot see: reaction cards ("damages you", "leaves your reach", a spell cast), the note that a creature was hurt or fell, the names on rolls and chat lines, the source of an effect, and a spell area that follows it. Before, only combat events did. A player's own creatures stay theirs, and nothing changes on a map without that fog.
- The DM's card for a saving throw always names who asks for it, also where the player's says "Unknown creature".
- The outline of a spell's area ends for a player too who only saw it after a reload or joined after the cast.
- A creature under the manual fog no longer gives itself away through an aura that asks a saving throw (Draconic Presence), or through the DM's public roll for it while frightened. The DM's check for it counts the effects only the DM knows of.

### Fixed (what the table counts)
- An attack roll with a weapon that has the Ammunition property now spends one piece, with or without a target, rolled or typed: on auto it is spent, on suggest a message offers it, on manual nothing happens (**Ammunition and charges**). Magic ammunition is never taken unasked: where only that is left, auto offers it too. An attack by another player who controls the character spends its ammunition too. Only the sheet's player and the DM are told about ammunition and get the offer. A weapon with none left says so on its row and after the roll; the attack is rolled all the same. **Recover** on the ammunition in the inventory gets half of the spent pieces back. With real dice the same goes where the app asks for the attack's number (the roll menu of the map, initiative list or party). A sheet set to real dice sends nothing from its own attack rows: there, **Spend** stays on the ammunition.
- With **Durations and round clock** on manual nothing ends by itself any more: rounds still count down and are shown at 0, and the DM is told of each effect or spell area whose time is over, to end it by hand. Turns, passed time and rests leave effects, control and areas as they are. (An Arcane Lock that Knock suppressed still locks again after its 10 minutes.)
- An administrator can bring the SRD creatures up to date once they are imported (**Library**, **Creatures**, the "+" button: **Update SRD creatures**), as the spells can be. Pictures, favourites and your own creatures stay.
- The item library's "+" button imports the SRD weapons, armor and magic items (**Import SRD items**, **Update SRD items**), for administrators. Before, only a new server got them, by itself after the setup wizard.

### Added (forms by a spell)
- Polymorph, True Polymorph, Shapechange and Animal Shapes turn their target at the table: after the cast and its saving throw whoever cast it chooses the creature, and the caster's concentration holds the form. The one affected neither chooses nor reverts it. A creature that is only a token with a stat block takes the form too: its stat block, hit points, size, senses and picture change and come back with the spell's end or at 0 hit points of the form, the damage left over going on. The one turned reads who cast it and when the form ends, and where several wait, each creature has its own row and is asked for in turn.
- In a form the sheet shows the creature's own proficiency bonus where the form keeps none of the character's, and a long form name wraps in the switch over the sheet.

### Fixed (spells at the table)
- A turn line from a spell such as Web or Entangle no longer names the spell twice ("Web: Web: ...").
- A failed concentration save that leaves the spell running (**Concentration saves** not on Auto) is kept: the offer to end it or to keep it is still there after a reload, for the player and the DM, on characters and creatures. Keeping it in two places at once takes no save that is still owed, and it stays an offer after the saves are set to Auto.
- The result of a concentration save goes once the character concentrates on something new, so its **End concentration** button can no longer end the later spell. That holds on the DM's card for a creature too, also where the same spell is cast again, and the result does not come back when the later spell ends.
- The attack a lasting spell gives (Spiritual Weapon) is aimed like a weapon's on later turns: choose the target on the map, the hit is judged against its AC, the damage is applied from the log and the bonus action is counted. Its reach is measured from a token or a marked area named after the spell, and is not judged without one.
- A creature held by Web, Entangle or Black Tentacles can escape, for players and the DM, with a button named for the area ("Escape the web"): a Strength check (Black Tentacles: Strength or Dexterity) against the area's save DC, as an action in a fight. A player learns that DC only where the campaign shows target numbers.
- In Wild Shape a running Spiritual Weapon goes on attacking: its row stays on the form's page.
- Spiritual Weapon is no longer offered for an Opportunity Attack.
- A creature's Spiritual Weapon stays with it for its minute. Its stat block offers the attack under **Bonus actions**: the spell attack bonus, 1d8 plus the spellcasting modifier by the slot's level.
- Web or Entangle cast again by the same caster over a creature it holds keeps that creature restrained.
- Placing a spell area for a creature that concentrates on another spell asks the DM in the same words as a cast, with **Cast anyway**.
- An attack counts who sees whom, by walls, light, darkness and fog: disadvantage against a target the attacker cannot see, advantage from an unseen attacker, and neither where both hold. Under **Conditions on rolls** on Auto.
- With real dice, **Undo last** on the bonus action of a Flurry of Blows gives its ki point back.
- A light a token carries keeps its radius in feet when the map's feet per square change, or the token moves to a map of another scale.
- A refused opportunity attack gives back whatever else of the turn it had counted.
- A player who controls another player's character, handed over by the DM or by an effect, can attack and cast at a target with it. Flurry of Blows, a frenzy, Metamagic and the other uses of a feature stay with the character's owner and the DM; what the attack or spell itself needs, such as a thrown flask, ammunition or spell materials, is used up from the character.
- A price below zero shows one minus sign before its first coin.
- The damage or healing rolled for a cast stands in the cast's line for everyone who saw the cast. Who did not see it still reads the roll on its own.
- The card for a creature that crossed a Web or Grease says that **Resolve** rolls its save, instead of saying the trigger has no dice.
- Once resolved, that card says the creature crossed the zone (not that it set it off), and shows no empty row where there is nothing to report.
- A die you were given (Bardic Inspiration), rolled from the roll menu after an attack at a target, now counts on that attack's card: the total goes up, and a miss it lifts to the Armor Class becomes a hit with its damage. In a fight only an attack of the current turn counts.
- A creature held by a Web (or another area that gave it a condition) has one effect from it, not two: the row that only says it stands in the area goes while the condition is on it. The token card says on the condition what the zone does.
- The card with a death save's outcome ("Rolled 7 by hand: 1 failure") goes by itself once the character is back up.
- A creature whose last round without air was counted with the round clock by hand is named to the DM once the clock is back on automatic, to set to 0 hit points unless it can breathe again, instead of the mark going without a word.
- The character builder waits for the spell library before it creates, so domain and oath spells are not written as bare names when Create is pressed early.

### Fixed (before the update)

- A feature's spell stored without a level (mapped on an older version) is shown at the level the library has for that spell, not as a cantrip. A spell nothing knows stands under "Other spells".
- The scripts that fill sheets and library rows after an update keep what someone saves while they run.
- A transformed character's attack rolls every part of its damage from the sheet (the Giant Toad's bite: piercing and poison), not the first alone.
- On a map with 10-foot squares, a Flaming Sphere burns a creature that ends its turn in the sphere's square. Before, it burned nobody there.
- "Use" on Wild Shape is off, and says why, for a character who can't take a form: at 0 hit points, dead or incapacitated. Before, the server refused after a beast was picked.

### Fixed (found at the table)
- The builder asks which weapon where a class's equipment names a kind (**any simple weapon**, **a martial weapon**), and a new character starts with its armor worn and its shield and first weapon held.
- Tapping a creature to pick it as a target no longer brings up a card or a toolbar, one left open from before included.
- A companion whose hit point maximum falls with its owner keeps what it lost through damage and healing, and no longer comes back nearly whole when the maximum rises again.
- A death save typed in by hand stands in the log like a rolled one, marked **typed**.
- A dead character reads **Dead** in Party and the token list and wears a skull in the initiative order, where a dying one stays **Down**, and the death save card that said so goes when the character is back.
- A spell cast against the bonus action spell rule says **Cast anyway**, so the warning no longer reads as a refusal.
- A proficiency list such as "Longsword, shortsword, shortbow, and longbow" no longer shows an "and longbow" entry.
- **Flurry of Blows** rolled from the to-hit die's menu at a chosen target spends its ki and bonus action like the row's button.
- A folded group at the end of an editor (Advanced stats in the creature editor) stands as close over the buttons as anything else.
- Builder, Spells step on a wide screen: the rows of the two columns stand on one line again.

### Fixed (a character that leaves the table)
- When a player leaves a campaign or is removed, or a character is deleted, what the character had going ends, as it did when it was unassigned: effects it cast, grapples and control it had taken. Now also, each time: the spell areas and summoned creatures its concentration held, a readied spell, and its open reaction cards.
- Asking the DM about the same item again sends no second notice while the first question is open.

### Fixed (items at the table)
- A wand whose spell grows with its charges (Magic Missiles, Fireballs, Lightning Bolts) and the Staff of Healing's Cure Wounds have **Cast** like every other item's spell, with the charges and the level to choose: the cast is told to the table before the charges are spent. At a table their bare roll is gone.

### Fixed (finds of the smoke test)
- A notice with an **End** button goes from every screen once its effect is over, and pressed a moment too late it says nothing.
- Whom to **Grapple** or **Shove** is chosen on the map, with who is in reach marked, and picking the other kind of Shove switches the choice.
- A creature's XP is awarded once: **Award XP** shows whose XP was awarded and refuses a second award. The creatures of a copied map can be awarded again.
- A dead creature in an area or in a placed spell (Moonbeam, Web) is asked for no save and takes nothing. A character at 0 hit points still is asked.
- A save that a creature's action asks for names both ("Adult Black Dragon's Acid Breath asks for a saving throw") to who is told the creature's name. Under the manual fog or with a hidden name a player reads "Unknown creature".
- The DM's "Secret roll" window no longer repeats a save seen on its card, and keeps one of a card still waiting behind it.
- A creature hidden from the table goes by its own name on the DM's grapple and secret-roll cards.
- "Natural 1" stays on one line in the target bar, an attack your own spell makes for you (Spiritual Weapon) is listed under **Helping you**, and **Add targets** keeps **Add** beside a name without a symbol.
- **Add to Initiative** is not offered for a token that is in the order.
- **Upload document** in Handouts asks who sees it: everyone, as before, the players you choose, or nobody yet. One that is not for everyone goes up hidden.

### Fixed (hidden effects)
- A condition that only hidden effects give a character or a creature is the DM's alone, like a condition marked "DM only": players see it on no token, sheet, roll or log line until the effect is shown, and it goes from their view when the effect is hidden again. Neither the speed left in a fight, a refused move nor the end of a rage tells a player of it, a sheet imported or published as a template leaves it out, and effects hidden before the update are covered at its first start. The sheet's Effects tab marks it **Hidden** for the DM, and looking through a player leaves it out.

### Changed (the builder, level-up and editor windows)
- Classes and "Natural 1" or "Natural 20" are written with a capital in our own texts, short lines, messages and guides; a growth reads "5 x Ranger level".
- The jumps behind the movement field look like the menu's rows: a "Jump" group head, a symbol, the distance at the right.
- Fields in the character builder, the level-up and the chooser stand in the middle, with their symbols (Gold, Strength, Weight). A background's gold shows as a coin.
- Item effects ring green where they help and red where they harm. "Add effect" has a dashed ring.
- A creature's "Grows with its owner": the note stands under its head, Hit points has a row of its own.
- Small repairs: no "No new spells chosen" beside a count, the Spells step's note under its own head, air over the backstory box, the phone's builder head names species, class and background, no weapon symbol on "+ Property".
- An effect's ring goes by what it does to its holder: disadvantage on attacks against it helps. A damage row writes its dice with the damage symbol.
- A creature's editor says that a grown block shows its printed numbers. A replacing growth formula keeps the printed number, a lowered and raised hit point maximum heals nobody, and damage after other words of a "Hit:" grows too.
- The builder's "Starting level", gold and sources stand centred, the gold box is as wide as its largest value, and scrolled content fades out at an editor's foot.

### Changed (pages, files, admin and scene windows)
- A window's buttons stay in view while its content scrolls, and narrow windows fill their width with them.
- Deleting something for good looks the same everywhere: a red button and the name under the title.
- Text fields have the dark fill of the campaign settings, empty lists show one centred sentence, and a drawn map offers the same colour swatches as the paint tool.
- The two columns of the scene windows are parted by a line. The character sheet editor says **Species**.
- Scene and sheet windows fade where more follows above the buttons. **Edit scene** can upload pictures, and removing the sheet form asks first.

### Fixed (character builder)
- Starting equipment that names several things (**Shield and a holy symbol**) is written as one row for each, without the note **(if proficient)**, so the armor, shield and weapons in it count.
- A druid's **Wooden shield** is read as a shield and counts in the Armor Class.
- A new character's Domain Spells and Oath Spells are linked to the Spell Library, so **Bless** holds concentration like a picked spell.
- A class line that offers **any other musical instrument** has a pick among the SRD's instruments, so the sheet gets the instrument by name. Left unpicked, the words stay as before.

### Fixed (turns, the sheet, level-up, print and darkness)
- A player's **End turn** can be pressed again when the DM takes the turn back without having passed it on.
- A character attacking from inside magical darkness no longer sees a target outside it: the unseen attacker's advantage and the unseen target's disadvantage cancel out. Devil's Sight, truesight and blindsight, from a feature, an item or an effect, still see. In a Perception or passive check too, a creature standing in magical darkness sees nothing outside it without such a sense. This covers characters' attacks and Perception checks: attacks by the DM's creatures, a target standing inside the darkness, and the DM's public checks for their own creatures are judged as before.
- The slot switch of a smite says how many slots are left, and the slot window says where a higher slot has the same effect.
- An opened damage spell on the Spells tab names what a feature adds to its damage (Agonizing Blast).
- A character in a form (Wild Shape, Polymorph) has the form's blindsight, darkvision and truesight in place of its own special senses, on its token, in attacks and in Perception; what a spell on it gives stays. A token placed during the form has them too, what the DM sets on the token meanwhile changes the form's, and they end with it. A token's darkvision, blindsight and truesight now keep their reach in feet where a map's scale changes or the token moves to a map with another.
- The DM's note that a Dodge would not count against an unseen attacker reads the dodger's own senses, Devil's Sight among them.
- A level-up shows and writes the features of a subclass the character already has, with their text, and brings an older use count of Indomitable up to the fighter's level.
- The sheet of a character in a form lists the form's bonus actions, legendary actions and languages again.
- On the play page, a Prone character stands up for its movement where the movement rule counts it.
- **Attune** and **Unattune** say what they cost in a fight before they are pressed.
- The printed sheet keeps a Spellcasting text you wrote yourself beside the Spellcasting block.
- Two items that differ only in their effects keep them when an older open page saves.

### Fixed (one answer to whose side a creature is on)
- A villain with a character sheet and no disposition set no longer counts as the players' ally: while it is **invisible** on a map with lighting, players are not sent it.
- Opportunity attacks, reactions to an ally's attack, **Sneak Attack**, **Pack Tactics** and flanking tell friend from foe as auras do: controlled by a player or friendly is the party's side, hostile and neutral count as set, and with nothing set a player's character is the party's while a sheet marked as an NPC, or a creature, is hostile.
- A sheet from before the NPC mark goes by its owner: the DM's is an NPC's.
- Creatures a villain with a sheet summons are hostile, with their hit points hidden, and no longer friendly.
- Changing a token's disposition or controller changes at once whom an aura reaches. So does a member's new role, or a member who leaves.
- An object without a disposition is on no side, and dragging one away from a creature offers no opportunity attack.
- An attack turned on an obscured creature (Stand Against the Tide) no longer shows by its d20 or a critical hit what state the creature is in.
- The party's preview no longer looks through a villain's token.

### Changed (table windows and cards)
- An opened roll in the log lists what its bonus is made of, a row each: the symbol, the name and the amount (WIS +1, Proficiency +2, Bless +3 with what the die showed), an attack under its hit and its damage. Only the one who rolled and the DM are sent the parts. The word "bonus" under a rolled die is gone, and no line runs down an opened attack.
- The token transfer question is a dialog, the Teleport card says distance and line of sight instead of grid squares, and the docked token card, the movement count, menus, hairlines and several dialog footers follow the rest of the table. "Hidden" is the same eye-off symbol and word everywhere, a chosen target carries its token ring, and "Discard my painting" is a button.
- A card's hint is no longer cut off (Mapmaker), a card fades only where there is more to scroll to, the check mark of a ticked group in the token question shows, and a dialog that ends in a list keeps even space over its buttons.

### Changed (sheet, spells, items, print)
- The print page offers **Blank**, a sheet to fill in by hand: six pages with no character's figures, with lines to write on, boxes for the scores and circles to tick, on A4 or Letter, with or without the artwork.
- Symbols, circles and coins on the printed sheet stand on the middle of their words. The browser rounded each of them by itself, up to 1.7 px off.
- Versatile shows the two arrows in the Inventory tab, the symbol of the printed sheet, not a hand.
- The printed sheet keeps the carried things in one place, grouped as weapons and armor, magic items, potions and scrolls, gear and treasure. Weapon damage types and properties are symbols, named once under the weapons. With "Room to write" (on by default) it leaves empty rows, coin lines and at least two empty magic item cards to write on (a blank sheet has five weapon rows and four cards), ruled lines for the treasure, and adds a page for notes. A magic item card or a group's heading is never left alone at a page's foot.
- A character's own page (no campaign) shows its rolls and casts in the same log as the table.
- In the log a spell cast without a die is a row with its slot level, potions, items, class features and Hit Dice carry their own symbols, and a long dice formula wraps between its terms.
- In the log a cast is one row: its damage and healing join it, and a total typed from your own dice shows as the cast with a "typed" mark. A sheet's cast no longer stands under another creature's turn, and a hidden creature's turn keeps "DM only".
- The roll menu, the contest card, saved rolls and the opened item show their facts with symbols: no pills, the price with its coin, a real minus on the creature block.
- On a phone the print preview shows the whole page instead of cutting it off.
- A picker without a search field stands closer under its head and over its buttons.
- The roll pickers grow with the screen's height, the saved rolls menu with their names. A price of several coins stands as its coins, and a spell without an area has no **Map area** row (its symbol is the area tool's).

### Changed (states of features)
- **Use** on **Rage** starts the rage for the whole table: it takes the use and the bonus action, shows on the token for its minute, and gives the damage, the advantage and the resistances on every device. The damage switch at the attack is on by itself while it lasts. The rage ends when you fall unconscious, or at the end of a turn with no attack and no damage taken since the last one (not with **Persistent Rage**). The app ends it for that only once you have made an attack roll on screen in the fight, with nothing typed in or marked by hand. Else, and with **Next round**, the rage stays on, and you and the DM get a note with **End rage**.
- **Undo** on the same row takes a rage back with its use and its bonus action until your next turn starts. After that the button reads **End**.
- **Sacred Weapon**, **Holy Nimbus**, **Empty Body**, **Countercharm**, **Draconic Presence**, **Elemental Affinity**, **Tranquility** and **Hide in Plain Sight** work the same way, each with its own cost and action. **Bardic Inspiration** takes the bonus action.

### Fixed (exhaustion and reaction cards)
- Exhaustion slows a speed typed by hand too, on the sheet and on the map.
- The card for an opportunity attack closes when either creature drops to 0 hit points or leaves the map.

### Fixed (characters from the Character Builder and the level-up)
- Equipment that names several things, such as a shield and a holy symbol, is one inventory row for each. Armor and a shield are worn and the Armor Class is worked out.
- A Life cleric has the domain spells. An existing one gets them at the next level-up, once an administrator has imported the SRD classes again.
- The builder's class step and the level-up's features step list the subclass's features, and a later level writes their texts.
- Descriptions show as formatted text, tables included, also on the sheet.
- The builder's spell picker offers the class's own spells.
- The Dwarf's tool can be chosen.
- A cleric, druid or wizard who picks no more spells than can be prepared has them prepared.
- The level-up's hit point step shows the die's value and every feature that adds to it.
- A new character's row in the list shows its class at once.
- Headings inside a text on the printed sheet use the sheet's font.
- Counted starting gear takes the item library's name ("ten torches" is Torch, 10), and stays as written where no item answers. A length of rope is one row.
- A Bard's instruments and a Monk's tool are chosen in the builder.
- The level-up's spell picker offers the class's own spells, what a feature adds and spells on no list.
- A subclass feature that comes late is offered with a tick.
- Arcane Recovery has a counter and can be used from the short rest window, which logs it.
- A monk's tool pick leaves a dwarf's open tool choice, and the swap picker at a level-up offers what the add picker does.

### Added (buttons for rules the server already has)
- **Flurry of Blows** has its own attack row, which spends 1 ki point for two strikes. In a fight the server counts the two: the bonus action once, on the monk's turn alone. With real dice the row has **Use**. A double tap counts once, and a flurry left half ends with a rest and where a fight starts or ends.
- **Fast Hands**: Sleight of Hand and thieves' tools as a bonus action, and basic poison or a thrown flask from the inventory's menu.
- An option can be put into an item and taken out again from the inventory's menu (**Put an option in**). Over the limit, the item that lost its option is named.
- A creature's concentration spell cast without a target starts its concentration, and asks before it ends another.
- Initiative names the form a creature or character has taken, and the party list shows class and level.
- **Gagged** is in the condition list.
- An effect that lasts an hour or more says its hours, a day or more its days, not rounds.
- The ruler outside a fight knows **Land's Stride**.

### Added (class features from 11th level on)
- **Relentless Rage**: a raging barbarian who would drop to 0 hit points makes the Constitution save by itself and stands at 1 on a success. The DC goes up by 5 each time until a rest. Where death saves are not automatic, the app says so instead.
- **Retaliation**: a berserker damaged by a creature within 5 feet is offered a melee attack for the reaction.
- **Vanish** gives a ranger of 14th level Hide as a bonus action, also where the sheet does not list it. A Hunter's **Uncanny Dodge** is offered as the rogue's is.
- **Whirlwind Attack** and **Volley**: a switch on the attack makes one attack against each creature near, for the whole action.
- **Holy Nimbus** has **Use**: for a minute, enemies that start their turn within 30 feet take 10 radiant damage, and the paladin saves with advantage against the spells of fiends and undead.
- **Purity of Spirit**, and the spell **Protection from Evil and Good**: aberrations, celestials, elementals, fey, fiends and undead attack with disadvantage, and can neither charm nor frighten the creature. **Nature's Ward** keeps off the charm and fear of elementals and fey.
- **Sanctuary**: whoever attacks the warded creature, or casts a harmful spell at it, makes the Wisdom save first. After a failure it takes a new target or loses the attack. The spell ends when the warded creature attacks or casts at an enemy. **Tranquility** and **Nature's Sanctuary** work the same way.
- **Quivering Palm** is offered for 3 ki on an unarmed hit, and used later from its row: 0 hit points on a failed save, 10d10 necrotic damage on a success.
- **Draconic Presence** has **Awe** and **Fear**: 5 sorcery points, concentration, and a Wisdom save for each enemy that starts its turn within 60 feet.
- Auras tell friend from foe by the token's **disposition**. With none set, a player's character is on the party's side, also while its player is away, and a sheet marked as an NPC is hostile. A neutral creature is reached only by an aura that reaches every creature.
- **Stand Against the Tide**: a melee attack that misses the hunter can be turned on another creature in reach.
- **Hurl Through Hell** is offered on a hit in a fight, with its damage at the end of the warlock's next turn. **Fiendish Resilience** is resistance to the type chosen on the sheet.
- **Cleansing Touch** has **Use** and ends one spell, a harmful one or the one you choose. A thief with **Use Magic Device** reads scrolls of any class.
- **Archdruid**: druid spells need no spoken words and no material component without a price, in beast shape too.

### Fixed (small points from a test fight)
- Only the one who grapples lets go. The player of a grappled creature is offered Escape, not Release, and the server says "Only the one who grapples can let go." By **Standard actions** by hand either side may end it. A grappler whose token is deleted lets go, and the held side can end a grapple whose grappler is on no map.
- Taking Dodge back gives the action back, as Dash and Disengage do, with Patient Defense its bonus action and ki too. On another creature's turn it only ends the Dodging.
- While a target is chosen, pressing a token picks it and leaves no card lying over the map. A right click without a drag and a long press on it open the creature; a right drag pans.
- A row opened at the end of the log is scrolled into view with its details.
- The DM's "Secret roll" window waits while a card with Apply or a waiting save is up, until the card is done or put aside with **Later**.
- With no encounter table stored the browser console shows no error at the initiative order.
- A druid built with the character builder counts as proficient with shields: no more "Cast anyway?" or disadvantage for holding a wooden shield.

### Fixed (held spells)
- A cast without a target (Fog Cloud, Blur, Misty Step) reaches the server where its caster has a token on the map: concentration, the action, voice, **Silence** and **Counterspell** count there too. A countered one leaves no effect and no concentration, its slot stays spent. The log shows it once, with the feature it comes from, a ritual and the options chosen.
- A spell cast from a wand, a staff or a Spell Scroll reaches the server the same way, before the charge or the scroll is spent. A scroll that asks for an ability check is told once the check is passed.
- A creature's released readied spell begins its concentration also when it is cast without a target.
- An area with a condition that a creature holds by concentration (Web) has the save DC of its stat block, and so has the repeated save of a spell a creature cast (Hold Person). The placed area no longer asks the DM to type it.
- Held spells: the effect of a spell whose concentration ended meanwhile is not put on, and the end of a fight closes open reaction cards as Skip. In **Suggest** an owed concentration save comes before the held spell is cast, and a released readied spell asks about its effect. A spell whose save or attack comes later, such as Delayed Blast Fireball or Flame Blade, asks for none as it is cast. A creature's held spell cast with no target is no longer told as broken off.
- The caster's own effect (**Blur**, **False Life**) stands at once, whether or not somebody can counter the spell, and goes with its temporary hit points on a counter. An older casting it replaced comes back.
- A player whose character's token somebody else controls casts from the sheet again. With two tokens of one character the one in the fight casts.

### Fixed (casts, the result strip, the log and real dice)
- A spell that stays with its caster and attacks as it is cast, such as Spiritual Weapon, works with a target: the first attack deals its damage on a hit and the weapon stays for its duration.
- After a cast on several targets the result strip names all of them, or how many when the names do not fit, and keeps no empty die column.
- A result with a line for each target, such as Fireball on many creatures, scrolls within a set height and has one Close.
- A log line from a character sheet is headed by that character's name, not by the player's first character. Older lines stay as they are.
- With real dice, Grapple and Shove start the same contest as with dice on screen and ask for the typed roll. Where standard actions are kept by hand they only mark the action, as before.
- A spell whose damage is no part of casting it, such as Flame Blade or Delayed Blast Fireball, no longer deals that damage when it is cast at a target. Its cast offers no Overchannel or Empowered Spell, as there is no damage to change.
- A stat block creature's Spiritual Weapon deals its damage with the attack made as it is cast: 1d8 plus the spellcasting modifier, one die more for every two slot levels above 2nd.
- A countered spell no longer leaves its effect on the caster: Spiritual Weapon stays only once nobody has countered it, and an older one of the same spell is left alone.

### Added (rare rules at the table)
- **Ready** can hold a spell: pick it and its slot beside the trigger. The slot is spent and the concentration begins at once. After the reaction it is cast from the sheet without another slot; if it is not let go before the next turn, or the concentration breaks, it is lost with its slot.
- In a fight, a spell with a casting time of a minute or more takes the action of each turn and concentration. **Cast** begins it, **Go on** among the actions continues it, and its slot is spent only when it is cast. A turn without the action or a broken concentration breaks it off. The DM, and a player where **Standard actions** is on **Suggest**, may **Cast anyway** at once. The Rules tab's **Long casting times** switches this off.
- Creatures under water take half damage from fire (**Fire under water** in the Rules tab).
- **Squeezing** is a mark for a creature in a space one size too small: each foot costs double, its attacks and Dexterity saves have disadvantage, and attacks against it have advantage.
- **Pass time** has **Days of downtime**: lifestyle, crafting, a profession, recuperating, research, training, hirelings and a spell cast for money, out of each character's purse. Training and crafting go on where they stopped.
- You are told of a second long rest within 24 hours of the campaign's time, and it can be taken anyway (**One long rest a day** in the Rules tab). Tables that do not pass time in the app are told nothing.
- The first time one of these three rules acts in a campaign, its DM is told where to switch it off.

### Fixed (Dodge)
- Dodge no longer helps against an attacker the dodging creature cannot see, nor while it is incapacitated, grappled or restrained.

### Added (fields for the new rules)
- The creature editor of the Library has **Grows with its owner**: Armor Class, hit points, attack bonus, save DC, damage and the owner.
- A growth number can be added to the printed one (**+ PB**) or take the higher of both (**at least 4 x ranger level**), in the editor and in the import. A number no field can write shows as **Set by an import.** and can be removed. A word that is no class is refused in the editor, and the import keeps it with a warning.
- A grown companion is edited with its printed numbers, so no number grows twice, whatever is typed, moved or deleted. Damage without dice and the damage with two hands grow too, and dice of a later save do not.
- The item editor's effects offer **On a natural 1**: damage, a condition or a line of text.
- The level-up says that the College of Lore's Additional Magical Secrets come on top of the spells known.

### Added (a creature's concentration)
- A creature with a stat block concentrates as a character does: a concentration spell cast with it, or a spell area placed for it, starts it, a second one ends the first, and the end takes every effect and area it held up along. Damage asks for its Constitution save by the campaign's **Concentration saves** setting, on a card for the DM with the creature's name. **End concentration** stands in the **Effects** tab of its stat block. Players are told nothing new. A copied map starts without it, and a long rest ends it.

### Added (more actions at the table)
- A character's **opportunity attack** from the card is a full attack against the one that moves: hit against its Armor Class, damage and what follows. With several melee weapons the card asks which one.
- Help asks on the map who is helped and then the enemy it is against, or "A task".
- The movement menu behind the feet in the turn line says how far a long jump and how high a high jump go, with and without a run.
- A small symbol stands the same distance before its word throughout the app (the print sheet keeps its columns). The reaction card waits for the sheet before "Attack" can be pressed.

### Added (features of your own books)
- A mapped feature can add spells to a class's list from a class level on, not only all at once.
- A count of uses equal to the proficiency bonus rises by itself at a level-up, and a feature's die or points can grow with the total level.
- A companion's Armor Class, hit points, attack bonus, save DC and damage can grow with its owner. Its token follows when the owner gains a level.
- A feature that heals, or asks one creature for a saving throw, can work once per creature until that creature finishes a rest.
- A magic weapon can have a drawback on a natural 1: damage or an effect on the one who attacks with it, or a line that is said.
- Options a character knows can go into items, a limited number at once. The item carries the bonus and the effects until the option moves on. The server can do it; the sheet has no button for it yet.
- The book import reads these from marked paragraphs in a feature's text, such as `**Uses:** PB per long rest`. What it cannot read stays text and is listed as a warning. The DM guide has the list.

### Added (rules at the table)
- An attack, a grapple or a shove, hit or miss, ends hiding, and so does a spell spoken aloud. The DM alone is told. By **Standard actions**: on **Suggest** a spell only reminds the DM, by hand nothing happens.
- A creature in an area of Silence, or marked as gagged or unable to speak, cannot cast a spell with a verbal component. By **Effects**: refused for players on **Auto**, a warning on **Suggest** and for the DM.
- A weapon with the loading property shoots once an action, however many attacks its wielder has. Haste's action and Action Surge's each give another shot.
- A lance has disadvantage against a target within 5 feet.
- On a map with walls, a spell's area no longer reaches the squares wholly behind a wall, a closed door or a raised wall that nothing passes (Wall of Force), and the map shows it so. Spells that spread around corners still do. The Rules tab's **Walls stop spell areas** switches it off.

### Fixed (small points in the browser)
- Editing a combatant's initiative selects the old value, so the typed one replaces it instead of being appended.
- Dates read the same everywhere ("6 Sep"), texts carry no ellipses or semicolons, several values stand apart by short hairlines instead of dots, Award XP shows the trophy, and a press on a short class line in the character overview no longer opens the sheet.
- While the DM looks at the table as a player, the character sheet and the token card show what a player would: no hidden notes on items, no effect or condition kept from the players, none of the DM's own controls. Give back, End and Dash are off and say why.
- The character builder asks before a written AI backstory draft, or the keywords typed for it, is thrown away.
- Picking another category in the Library starts its list at the top. A creature list sorted by challenge rating says how many there are in all, and "Load more" how many are left.
- Token menu: the arrow keys no longer move the token while a submenu is open, and in a low window the menu scrolls.
- A screen reader no longer hears "save" twice in a scene condition's save.
- On touch, "Back" from a submenu returns the focus to the entry it was opened from.
- With two tokens of one character on a map, a move takes along only what the moved token can reach.

### Fixed (picks at a level-up and in the Character Builder)
- A pick that no longer fits is left out with its reason, and every other pick stays. Changing the class drops the exchanges made for the class before.
- **Undo** after an exchange gives the replaced options back, and uses spent since stay spent on their own features.
- Changing a Hunter's option leaves Volley, Whirlwind Attack and the ranger's other options alone, and a rogue's own Uncanny Dodge or Evasion is no longer taken for one of them.

### Added (class features up to 10th level)
- **Divine Intervention** has **Use**: it rolls the percentile dice against the cleric level, the log says the result, and after a success it rests for seven days of the campaign's time.
- **Land's Stride**: nonmagical difficult ground costs no extra movement in a fight, and saves against Entangle and Wall of Thorns have advantage.
- **Fast Hands**: a thrown flask and a poison put on a weapon take the bonus action once the action is used.
- **Magical Secrets** and **Additional Magical Secrets**: the level-up offers two spells of any class, up to the highest level the bard can cast, and they are cast as bard spells. The Character Builder offers them for a bard built at a higher level.
- **Escape the Horde**: opportunity attacks against the ranger are rolled with disadvantage.

### Fixed (small server points)
- A player can choose as a target only a creature the map shows them: one under the fog of war is answered as if it were not there, for attacks, spells, effects, items, healing, Help, grapples, shoves and pushes. A Perception check at it says nothing of the light there, and the chat names a pushed creature only where every player is shown it. Their own characters stay free to choose, and so does everything for the DM.
- A travel day whose answer was lost survives a reload of the page and still counts once. Sent again with other hours, the window says that the day is already rolled.
- Deleting an item no longer brings back effects that were taken off an item below it, and no longer gives one item the effects of another with the same name. Where two items differ in nothing but their effects and one is deleted by a page that does not know of effects, the other is left without any, to be set again.

### Fixed (more shapes of text in a book import)
- A creature whose hit points, challenge or Armor Class are a sentence is imported with the sentence among its traits and no number; the check names it. One without actions or hit points, and a spell without classes, is named too.
- Read as they are printed: names ending in "?" or "!" or with a comma, "Juggler Actions" as ordinary actions, a bonus action with its options, "Reaction" in the singular, challenge and proficiency bonus on one line, lore above the size line, and an object with its fields on one line.
- A line `**Feat: Name**` with its prerequisite below is that feat, also in a file of other things. A species is read from a list of traits without a "... Traits" heading, a subrace from "... Subraces" or "have the ... traits plus the traits below", and a size from the height where none is named.
- A species under a plural heading ("Glimmers" over "Glimmer Traits") is stored under the singular. A book imported before keeps its entry of the plural name beside it until that is deleted.
- A species with an overlong description is no longer refused: the text next to its traits is kept, and the check says so.

### Changed (how spell areas look on the map)
- A spell area is its exact shape with one thin edge in the element's colour, its filling strongest at the edge and nearly clear in the middle, drawn under the tokens.
- Web, Moonbeam, Darkness, Fog Cloud, Spirit Guardians, Wall of Fire, Entangle, Silence, Grease and Spike Growth have a look of their own. Darkness and Fog Cloud are opaque for players and see-through for the DM.
- A spell or feature with an area, cast from a sheet or a stat block, shows its shape to everyone who can see its caster: it bursts once, stands as its outline, and fades from the map once its damage is applied or the cast is undone. A caster under the map's manual fog counts as one the players cannot see, in the log and on the save's card too. A template placed by hand stays until it is deleted.
- For players, Darkness and Fog Cloud cover other creatures' tokens on the map; their own stay on top.
- While a template is aimed, the squares it hits light up in the spell's colour, the creatures it hits get a ring, and the name plate stands where it will stand once placed. A placed area's plate keeps its side until that side is taken.
- The weather lies on the ground, under the tokens with their names and rings.
- On a player's screen the painted fog now also covers spell areas placed by the DM or another player; their own stay visible, and a covered one does not open on a tap.
- A drawing's text stands on the map's label plate, the ruler has a dark hem, and the DM's light rings are visible on dark maps.

### Changed (the spell area tool)
- **Place area** stands in the "..." menu of a spell or item row (also by right click or long press), no longer beside Cast.
- For players, **Place for everyone** is on at first where they may place areas, and the card says that it shows an area and spends nothing.

### Added (a creature's spell slots and daily spells)
- A creature's stat block lists its spells by level under Spellcasting, with the level's slot dots. A spent "x/day" spell says "Used" and offers "Undo". "Cast" chooses the target on the map like any attack and spends the slot or use by the campaign's "Spell slots on cast". With none left the DM may still cast it. Only the DM sees them.

### Added (choices are asked where a feature is gained)
- The level-up and the character builder ask for the choices a new feature brings (Fighting Style, Eldritch Invocations and their one exchange, Metamagic, Pact Boon, dragon ancestor and ancestry, land, favored enemy, favored terrain), with the sheet's picker. The picks are saved with the level-up or the new character, checked by the server as on the sheet, and **Undo last level-up** takes them back. A choice left open is named in the summary. `POST /api/characters` and a level-up's `PUT /api/characters/:id` take them as `choiceChanges`.
- The Hunter's four lists (Hunter's Prey, Defensive Tactics, Multiattack, Superior Hunter's Defense) can be picked from on the sheet, in the level-up and in the builder.
- The level-up's new spells: a spell the sheet already holds for the class is not offered, a refused write-in says why, and a replacement is picked anew after a change of subclass.
- Level-up and builder: a hairline parts the two columns of a step. In the level-up's summary the note stands under the head, Expertise and Skills have their own rows with their own symbols, and a replaced spell breaks before the arrow.

### Added (the sheet at an analog table)
- The sheet's "..." has two switches, kept per character in this browser: **One column** puts every tab's content under each other with the tab bar jumping between them (on by default on a phone for a character without a campaign), and **Roll real dice** makes rows show what to roll instead of rolling; where the sheet needs a result it asks for the number, with the thing's own symbol, the die before its term and the modifier already added. That goes for death and concentration saves, initiative, healing, grapple, shove and escape, Stealth on Hide and the check of Dispel Magic too, and added damage such as a smite is spent when switched on and given back when switched off again in the same turn. A check or save the DM or a combat event asks for, the roll menu of a character (map, initiative list, party), a grapple or shove and the attack of a reaction ask for the number too. A second smite in the same turn has **Again**. The app still rolls what it resolves on its own (traps, automatic saves), the DM's creatures and what is asked for in the dice log. A tap that cannot be saved or read back is taken back.

### Changed (symbols)
- The roll menus show each element's own symbol, and the head of a sheet or creature shows the symbols of species, classes, creature type and challenge rating. From four classes on the head shows symbol and level only, the names on a press.
- In the DM's windows the choices of a skill, ability, condition, spell or disease show its symbol.
- The sheet editor shows the symbols of class, species, background, XP, ability scores, skills, spells, features and weapon properties. Opened items and options list their properties as parts with symbols, and Multiattack shows each attack's symbol. Symbols in choice menus are a step larger than in the closed box. Loading lines end with a period.
- The "Roll for ..." windows have the same head as the other dialogs, with the symbol of what is rolled. The read distance and Advantage carry their symbols.
- Apply effect: the control switches stand in rows with a symbol, and the notes end with a period. A token menu separates owner and hit points with a short line, no dot.

### Added (rolls typed by hand)
- The server takes the total of a check or saving throw that is asked for, of a grapple or shove, of Stealth on Hide, of breaking free, of the check of Dispel Magic, of the check to read a spell scroll, and of a player's own initiative as rolled with real dice, in every campaign. The log says that it was typed. The fields show with the sheet's switch for real dice.
- With real dice, the number window for an asked check or save, a save asked in combat and a grapple or shove asks for two d20 kept high or low where conditions, effects or 2024 exhaustion rule so, and names the number to add or take off. Only who rolls is told, and no reason is given.

### Fixed (2024 exhaustion on saving throws the server rolls)
- A saving throw that the server rolls for a character or a token now takes off the number of 2024 exhaustion, as checks and death saves already did.

### Fixed (rolls of an attack under each other)
- Where the damage of an attack stands under its roll to hit, both start their words on one line, on a narrow screen and with real dice.

### Fixed (characters of several classes)
- The level-up gives a subclass's features at the later levels too (a Champion's Remarkable Athlete at fighter 7), not only at the level the subclass is chosen. Indomitable has its third use at fighter 17. A paladin of 1st level adds nothing to the prepared maximum. A sorcerer's Shield is offered as a reaction beside cleric levels without being prepared, and Divine Favor and the like the same way. A sheet that keeps only a class line ("Barbarian 5 / Monk 2") has the features of those classes, and a player's new class on such a sheet is held to the ability minimums on the server as well. A first bard level after another class offers the musical instruments, not any tool.

### Added (Spells tab with several casting classes)
- A character with more than one casting class sees a row per class (ability, save DC, attack, prepared), the class on every spell, and prepares each class up to its own maximum.
- The class rows stand under five column heads and show the ability with its modifier. Class symbols sit on the line of their words, a level with pact slots keeps one head line, and the slot picker of a recovery has a group head.

### Fixed (Divine Smite keeps its die)
- Divine Smite no longer loses its extra die against Undead and Fiends when the target is picked after the smite, or when slots are taken off by hand and none is left to ask about at the hit.

### Changed (the old 5E sheet goes)
- A 5E sheet opened in its window is the new sheet. It asks about Undead or Fiend for a smite against a target of unknown kind, saves fewer prepared spells than the maximum, and closes a concentration save in every mode.
- In a form, the new sheet says on the own page in every Equipment slots mode that the own attacks are out of use, and no longer says that the form's page is at the table while the sheet shows it. Preparing asks for "1 spell", not "1 spells".

### Added (the new character sheet)
- In Wild Shape or another form, the form's page says under its switch which ability scores are the form's and which the character's own.

### Added (artwork on the printed sheet)
- Every page of the printed sheet has a frame, a lantern and five symbols, the first one a night scene behind the content and later ones pale hills; group heads are lilac and damage symbols coloured. The switch **Artwork** on the print page turns it off for the plain black and white sheet.
- Page one of the printed sheet has the class features, feats and traits with what is filled in by hand: empty circles for uses, boxes for point pools and foretold rolls, and the dice and save DCs. Each of them is a row with its short sentence underneath. Where page one has no room for all of them, feats and traits start under the attacks, class features run on under them, and the rest opens page two, and the text of an imported book's feature is read from the library. Hit points, hit dice, death saves, exhaustion, inspiration and spell slots are empty fields. The print page has a choice of A4 or Letter.
- The printed sheet lists the actions in combat, each with its symbol and one sentence: the standard actions, two-weapon fighting, the opportunity attack and movement, with the sheet's own Stealth, Perception and Athletics, half its speed and its jumps, and the campaign's grapple rule.
- What follows page one runs on in one flow: each block starts under the one before, a group that runs on says "continued" over its rows on the next page, and printed together with the sheet the spells stand in it under heads by level with their slots.
- Spells print as cards with all facts and the whole text, under "Spellcasting" and a head per level with its slots. Prepared is a circle to tick by hand. Spells a feature gives without a slot print too, and with more than one source of spells every card says what it is cast with. The list layout of the print page is gone.
- Equipment prints as one list (what can be equipped first) with circles to tick for equipped and attuned, the facts of each item, the text of a magic one and any note, weights and the treasure after it, coins and load at the head, personality in four boxes, the backstory framed. A long card text stands in two level columns, and a sheet of many classes keeps its head line, hit dice and Spellcasting in order.
- On page one Class features and Feats and traits run across the whole width in two columns that end level, and Proficiencies and languages stand under Attacks where there is room. Classes are parted by a line, the player's name stands beside the character's, and a single item no longer says x 1.
- Common gear, packs, tools and instruments have a symbol of their own on the printed sheet, in the Inventory and in the Item Library.

### Fixed (asked once, told only what changed)
- A use sent again after a lost answer says that the earlier one counted ("Your earlier use counted: 9 left."), and the next press is a new use.
- With Action Surge's action still free, a net thrown after another weapon takes that action and is no longer refused.
- When the turn passes from one hidden creature to another, players are no longer sent anything of it.
- A healer's kit, an antitoxin, a poison or a book used again after no answer came gives the first answer and takes no second piece, also after the tab was changed. The same holds for features that heal. After nine minutes, a minute before the server forgets the first use, it counts as a new one.
- A net thrown after another weapon in the same Attack action is no longer taken silently: a player is asked, the DM is told.
- A healer's kit can be used on any creature the player is sent, also one shown as unknown.
- The turn order is sent to a player only when their own view of it changed.
- Two classes' hit dice stand apart in the level-up summary, in "Undo level-up?" and in what a screen reader hears of the character overview.

### Changed (fields in the middle)
- Windows with fields show labels, boxes, values and notes in the middle, and their selects and numbers stand in the same boxes as in the editors. Lists, switch rows, search and long text stay left. The labels of game values (coins, weight, AC, hit points, speed, duration, radius and the like) carry their symbol.

### Added (first the action, then the target)
- On a map with the character's token, a feature that asks for a saving throw (Breath Weapon, Intimidating Presence), a flask or an equipped net (also **Throw** on its Inventory row), Lay on Hands, a healer's kit and an antitoxin choose their target or area on the map. The server takes the use once, a flask past its throw is refused before anything is sent, and "Without target" is as before.

### Added (the Library's windows)
- **Give item** has a fold **Cursed** with the fields of the sheet's Curse window, so an item can be given with a curse its player does not know of, under its own name or an unidentified one.
- The spell window has a field **Material** for the material component and its price, which the campaign's rule on materials reads at a cast.
- The check of a book import also counts its creatures' lair actions, regional effects and characters of description.

### Changed (the Library's windows)
- The item, spell, creature and token template windows open on the name, except on a touch screen, where the keyboard would come up.
- The creature window says itself that hit points are at least 1, and in the item window a die without a number means one of them.

### Changed (the guides)
- The DM, user and player guides name the places as they are now: the tabs beside the map and their panels, the new character sheet, the token menu, the Library's windows, the scene's conditions and the themes.

### Added (one line per feature)
- Every class and subclass feature, species trait, background feature and feat of SRD 5.1 has one short sentence that says what it does at the table, with the numbers of the character's level. The printed sheet shows it under each feature on page one.

- **An opened spell says its numbers in its description**: behind "your spellcasting ability modifier", "ranged spell attack" and the saving throw stand the sheet's own numbers ("WIS +3 | Disciple of Life +3", "DC 14"). A healing spell has its die in the opened row. A subclass's feature carries its class's symbol.

- **The printed sheet's running text is justified with hyphenation**: features, stories, traits and spell cards alike. Spells and features carry the app's symbols and the sheet's own numbers in their text. The app's text stays flush left.
- Every class and subclass feature, species trait, background feature and feat of SRD 5.1 has one short sentence that says what it does at the table, with the numbers of the character's level. Nothing shows it yet: the printed sheet will.
- A class feature, species trait or feat of an imported book may bring its own line, as a first paragraph `**In short:** One sentence.` in its text. Players read it only where they may read the text, and a campaign archive carries it.

### Added (first the spell, then the target)
- A bard, ranger, sorcerer or warlock can replace one spell it knows at each level-up, from the class list and undone with the level. Skills, tools, weapons and armor offered there and in the builder carry their symbols, and a rolled hit die can be typed.
- In level-up every symbol of one place has one size, offered skills and proficiencies look as they do in the builder, and a feat's ability point shows in the level-up summary. A choice a feature gives stands under a group head, and the summary lists new features and proficiencies one under the other.
- Level-up opens in the character builder's step frame, with the step rail, the choices in a head line and the footer of the builder, and an ability improvement is picked on the builder's six score tiles. An opened background row in the builder no longer says its skills twice. Every step has the builder's rows: hit points and the summary show what changes as was and new figures, new features open to their text with their choices under them, spells are counted against what the level gives, and an error of saving stands over the footer.
- On a map with the character's token, **Cast** on the sheet's Spells tab asks for its targets in the bar at the sheet's foot: a spell attack, each ray, a save, healing, an effect such as Bless, or the place of an area. Where a higher slot only takes more creatures, the bar holds the slot level. The slot, the components and the concentration count once, after the server has taken the cast, and a refused cast costs nothing. What the sheet has no slot, sorcery points or material for is not sent. "Without target" casts as before, but not after a cast no answer came for: the same target counts that one once. Healing dice that count at their highest at 0 hit points follow the chosen creatures.
- The Metamagic options Careful, Empowered, Heightened and Twinned Spell are offered where the cast goes to targets. Careful and Heightened Spell ask first whom they are for, and Twinned Spell takes two targets. The menu shows what an option costs at each slot's level and turns off the levels the sorcery points do not reach, also where slots are asked about.

### Changed (the character sheet editor)
- The 5E sheet editor has eight sections (Character, Stats, Skills, Attacks, Spells, Inventory, Features, Story) with the fields of the other editors. Items, spells, features, own skills and Hit Dice are rows that open to their fields. While the sheet stays open, the editor opens again on the section it was left on.

### Changed (map tools, Draw and Mapmaker)
- The cards of DM tools, Draw, Mapmaker, Fit the grid, Display, Spirit Layer and the View menu have the approved look: tools as a grid of symbols, seldom used actions behind "...", Fit the grid as its own window.
- **Colours** stand in the same six columns on every card. Draw has Brown and Pink, Lights Blood Red, Deep Blue and Rose; Walls no longer lists Yellow, which the wheel still picks.

### Changed (the character builder)
- The builder and New character have the look of the rest of the app: a rail of steps with the choices still open, what is chosen in the head, rows instead of cards, and closing with something chosen asks whether to save a draft first.
- An ability score improvement is chosen on six tiles that are pressed, each with the score before and after, in place of a select. On a phone on its side head and foot are one line high, so the six scores stand whole.

### Added (symbols for species and feats)
- Every SRD species has a symbol of its own, and a feat shows what kind it is (weapon, armor, magic, skill, body, mind, luck, movement), in the Library, the builder, the feat picker and on sheets. An administrator can change either in Administration, Library.

### Changed (the stat block editor)
- The stat block editor of a token and a token template has four sections, **Stats**, **Skills**, **Actions** and **Details**, in place of one long column of folds. Traits and actions are rows that open to their fields, damage types, condition immunities and senses are menus with check marks, and hit points and hit dice have fields.

### Added (small things at the table)
- **Previous turn** in the initiative panel's "..." menu moves the marker one combatant back. It undoes nothing, and Next turn then starts and ends no turn a second time.
- A note, and a Markdown document, has a formatting bar under its text field: heading, bold, italic, list, quote and link.
- A character with ordinary and pact slots sees the pact slots as a row of their own where a spell or Divine Smite asks for the slot, and the kind chosen is the one spent.

### Changed (small things at the table)
- Damage of three or more types shows its sum with "total" under it, in the log and in the DM's result card. The types stand in the opened row and in the card's second line.
- The menu of saved rolls shows each roll's symbol and its dice, and the window that assigns a character to a campaign looks like the import window.

### Added (symbols in rule texts)
- The opened text of a spell, feature, item, feat, condition or 5E stat block shows a small symbol before each clear rule term (damage type, distance, saving throw, action, condition, hit points, rest and others) and its dice as dice terms. The words stay as written. Notes, chat, handouts and the print sheet are unchanged.

### Added (first the attack, then the target: creatures and the DM's cards)
- A creature's attack, save action and breath in its stat block, and a summon's attack on its player's token card, ask for their target on the map like a character's weapon, with the bar at the foot of the block. A hidden creature's attack stays secret. Without a map or with damage by hand they roll as before.
- A hit that waits for its damage has a card for the DM with **Resolve**, the result card says what a hit brings besides, **Damage** in the log works for creatures too, and a creature's opportunity attack goes at the one who left in one press.

### Added (a day of travel, roll tables and treasure)
- **Pass time** has a **Travel day** in a 5E campaign: pace, hours, food and water, and at once what the forced march, hunger and thirst may do to each character. **Travel** rolls the saves, writes the levels or asks you first, as the campaign's effects are set, lets the hours pass and can ask for a Survival check. Rations are counted, never taken off a sheet.
- **Library, Options, Tables** lists your random tables and the library's, for the DM alone. **Roll** is for your eyes, **Roll and tell** posts the text in the chat. A table can be imported from a file, downloaded, replaced, deleted, or copied from the library.
- What a roll finds is given out in its window: coins shared evenly among those you choose, each item to one character. It is given once, however often **Give** is pressed.

### Changed (shared parts of the look)
- In the windows for items, spells, creatures and token templates every field has its name and its value in the middle, and fields beside each other fill the width in equal parts. Game values such as coins, AC and casting time carry their symbol.
- A chosen segment is tinted in the accent colour, a main button that is off is grey, menu rows are lower with a mouse and a submenu stands in its menu's place, every question has its own symbol, window titles and buttons are in sentence case, and the walls' settings in DM tools are ruled rows.

### Added (an item's effects in the item editor)
- The Library's item window has a group **Effects**: a bonus, a set value, advantage or disadvantage, damage resistance, condition immunity or a sense, each a row in words, written in a window of its own. They belong to the library item and come along when it is given, added to a sheet, changed for a campaign, exported and imported. An item whose rules the app knows by its name shows them as built in.

### Changed (one field style in the newer windows)
- Ask for a check, Identify item, Curse, the weapon and target choice of an item in the inventory, and healing by a feature use the same framed fields and switches. Compare Stealth lists who notices whom as rows under each hiding creature.

### Added (more trap rules, and breaking free)
- **More trap rules** on the trigger card opens a window for what a trap does beyond one save and one damage: attack rolls, extra damage, what a made save leaves, a condition with how long it lasts and the check to get free, a door or the DM's hand that sets it off, a burst, and a stored spell.
- **Escape** on an effect that holds a creature (a net, a grapple) spends its action on the check to get free. The server rolls it, against the DC or against the creature that holds it, and a success ends the effect. The button stands on the effect and, in a fight, over the Actions.

### Added (first the attack, then the target: the bar at the foot of the sheet)
- On a map with the character's token, a press on a weapon attack of the sheet asks for its target in a bar at the sheet's foot, with Disadvantage, Normal and Advantage and "Without target". The bar shows the result and, at a hit, asks about Divine Smite. Without a map or with damage by hand the row rolls as before.

### Added (choosing targets on the map)
- When an action asks for its target, a press on a creature on the map, on its row in Initiative, or `,` / `.` with Enter or Space chooses it: one creature, several, several rays, or a place for an area. What is out of reach is dimmed and can still be chosen. Escape takes back the last step, and on a phone or an upright tablet the panel folds away until the result is closed.

### Changed (the printed sheet and spellbook)
- The paper has the app's type, heads and boxes in black, with the app's symbols beside abilities, saves, skills, attacks, damage, features, items, conditions and spells. The same things are printed as before.
- The print page has one row of choices, one **Print** button, and **Form PDF** behind "...". On a narrow screen the spell cards scroll inside the paper.

### Changed (the character sheet on its own page)
- The page of a 5E character shows the same sheet as the panel beside the map, and from 1100 px its blocks stand side by side. "View" on the Characters page opens this page, and the sheet shown after editing a character is the same one.
- Turning an iPad keeps what is typed and open on this page. On a phone held sideways the whole sheet scrolls. A player is asked for their own save on any sheet's page.

### Changed (a click on a token opens it)
- A click or tap on a token opens what you need of it: for the DM a creature's stat block or a character's sheet, for a player their own sheet, and for everybody else the token card, which now holds a summoned creature's actions. Dragging opens nothing, the double-clicks and the **Stat block** and **Sheet** buttons are gone, and the token's menu has **Stat block** and **Apply effect**. On a phone a small head shows first. Player Preview counts no hit points an effect hidden from the players gives, and names no sheet by the bar of a token whose name is hidden.
- With the sheet open in place of the token card: stand up from Prone and give back a controlled creature in the **Effects** tab, hide or reveal a character's effect there (DM), mark **Surprised** from the **Initiative** menu (DM), and a first click on your own token raises the folded panel.

### Added (what a DM's own features and spells can say, server and rules)
- **Resistances** can hold against damage from spells alone, on a creature or from an aura.
- **Spell modifiers** can add dice, count once a cast (the first ray of several), heal by a formula, and put healing dice at their highest on a creature shown as down alone.
- **Auras** can give advantage on attacks against who is in them, hinder saves, change initiative, stop a creature or speed it up for the turn it starts there, and deal damage or give temporary hit points as a turn starts or ends. Damage reaches creatures without a sheet too. While its holder is hidden, players read neither the aura's name, a reason on a roll nor a line of it; what stops them or changes their initiative stands on the sheet as an "Aura" from "Unknown", and such an initiative roll is a secret one.
- **Crit dice, damage rerolls and a bonus to weapon damage** can be for one damage type.
- **A spell of the DM's own** can hold up to six effects; the Apply effect dialog offers them by name. No SRD feature changes, and nothing here has a form to fill in yet.

### Added (doors, scenes and objects on the map)
- The Walls tab makes a door **Secret** (a wall to the players while it is shut, with a **Find DC**) or **Stuck**, and gives it a **Break DC** of its own. The DM's map marks both. **Who notices?** in the door's menu says which characters would see it in passing, and a card tells the DM as one comes near.
- The scene's conditions the players know of stand in the top bar beside the time of day.
- The token editor has **Substance** for an object: what it is made of, its Armor Class, damage threshold and DC to break it, whether areas hit it, and the hit points the rules suggest.
- Moving a grappler takes the grappled creature along. **Take along** in its token menu switches that off, and the measured path counts the double cost.

### Fixed (dialogs)
- A field entered right as a dialog opens keeps the focus, so on a slow device no typed character is lost.

### Fixed (what the map draws)
- A fog cloud on a lit map hides what lies in it and behind it on a player's screen, as the server's rule has it.
- The DM's player preview draws a secret door as a wall and a locked one as a closed one, and gives a token with a hidden name the hit points its player is sent, without the link to its sheet.

### Changed (the Library's editors)
- Creating and editing an item, spell, creature or token template happens in one window each, grouped under heads; Give item and the delete and reset questions match. A picker list without groups has a head with its count, and more pickers name the character under the title.

### Changed (the menus on the map)
- The token's and the door's menu look like the app's other menus: a symbol before each entry, hairlines between groups, a check mark on what is on. The token menu is shorter: **Rotate**, **Size**, **Height**, **Move to Map**, **Players see** and **More** open submenus, and it offers **Apply effect**.
- A saving throw's DC has the shield with the check before it wherever it shows; an ability check's DC keeps the target.

### Added (items on the sheet at the table)
- In the sheet's Inventory, a healer's kit and an antitoxin have **Use on** with a target, basic poison has **Coat a weapon**, and **Ask DM** in a row's "..." asks what an item is. The server counts the use.
- The DM reads there what an unidentified item truly is and which curse its player does not know of, and can identify it, set, change, reveal, lift or remove a curse, and forget the entry. Players are sent none of it.
- A curse that has shown itself is written on its row. An opened row shows at most three buttons, the others stand in its "...".

### Added (the DM's tools in the initiative panel)
- The **...** menu of the Initiative tab has **Ask for a check**, **Compare Stealth**, **Award XP** (in a campaign that levels by XP, and offered once as a fight ends) and **Roll for all as groups**, one roll for identical creatures and none for the players' characters. The Start combat window comes with the surprised creatures switched on and says why. With an encounter budget stored, a line over Start combat says how hard the fight is.
- **Make DM** stands in a member's menu in the Party tab too.

### Added (effects on an item, on the server)
- **Any item can carry effects**, as a feature does: they count while it is equipped (and attuned, where it asks), and an instance's mapping for an item reaches it when it is given or added, or with a feature re-sync. An unidentified item has none until it is identified. **Gauntlets of Ogre Power, Headband of Intellect, Amulet of Health, the Belts of Giant Strength** (named with their giant) and the **Belt of Dwarvenkind** change their score, on the ability tiles, checks, carrying capacity, Hit Dice and the printed sheet too; reading one of the six **Manuals and Tomes** raises its score by 2 and uses it up. No screen offers the reading yet.
- On a sheet from before the boxes for other bonuses, an item that raises a score no longer cancels itself in saves, skills and initiative, and the editor no longer saves it as a penalty.

### Added (what features do, on the sheet)
- At a table, **Use** on a feature now does what it says. Lay on Hands and Preserve Life ask whom and how many points, Second Wind and Wholeness of Body heal, Stillness of Mind ends a charm or a fear. Turn Undead and Turn the Unholy go to the server, and in a fight Action Surge frees the action. Each use is spent once. Away from a table, and with **Use one** in the opened row, a use is still spent by hand.
- **Hide** rolls Stealth in secret and keeps the total until **Stop hiding**, in a fight and out of one. Fast Hands offers Use an Object as a bonus action, Patient Defense offers Dodge for 1 ki.
- Slow Fall and Blindsense say their numbers in their row, and the Spells tab says while a rage forbids casting.
- **Update features** in the sheet's "..." menu shows what the library would change on the character, then makes it so.

### Fixed (small server and rules leftovers)
- A refused gift of a cursed item names the item the DM chose, not the library item it was copied from.
- The DM's roll log no longer marks a group initiative such as Wolf x3 as hidden where the table reads the creatures.
- Dragging a creature in a fight sends the players the initiative order only where their own copy changed, so a hidden creature's move tells them nothing.
- A trap's proposed hit is dealt once, also where two DM windows apply it.
- Cackle Fever's third failed save names the token menu entry, and Affliction with more than 20 creatures selected puts it on all of them.
- Character templates show their classes and levels with the class symbol, as the character lists do.
- The DM's attack preview counts a scene condition as soon as it is added, changed or removed, without a change of map.
- "Summarize session" asks before Escape, the X or a click outside throws a written draft away.

### Changed (Scenes panel and its windows)
- The Scenes panel (Scenes, Tokens, Templates), Create scene, Edit scene and the copy and delete questions have the new look: pictures and name on top, size and grid beside the preview, lighting and fog under it. Edit scene also lists the scene's conditions (rain, a hot day): add, edit and remove them there.

### Added (placing summoned and raised creatures)
- After a conjuring spell, Animate Dead or Create Undead was cast from a sheet, the DM's log has **Place creatures** under that line, and the caster's token menu has it too. The DM picks how many creatures and which, then presses a square for each. They appear for the table all at once with **Done**. Until then **Undo last** and Escape take the choice back.

### Added (tables and rules of your own books, table rules and house rules)
- **Administration, Library, Tables and rules** imports three JSON files: the encounter budget a DM rates encounters by, which can be removed again, every roll table of one book, checked before it is stored, and what features of your own books do on a sheet, with a download of what is stored. What the server refuses or warns of is listed.
- The Rules tab has switches for **Instant death**, **Coins have weight** and **Optional class features**, and a choice for **Material components**: Off, Costly or All. All start as before, off.
- **House rules** in the Rules tab lists up to ten moments of the table's own rules, each with whom it is for, a saving throw, a random table and a note.

### Fixed (Bless and Bane in an attack at a target, server only)
- An attack resolved on the server adds the dice of the effects on the attacker by itself: Bless's d4, Bane's d4 taken off. Each counts once, also where the sheet sent it, and is named in the attack's details to those who may know the effect. A DM-only effect stays out of a roll a player reads, as in a save.

### Added (what the DM does to a creature, in its token menu and card)
- In the token menu the DM rolls initiative for several selected creatures as a group, marks a creature as in its lair or out of breath, says that sunlight, running water or a stake befalls it, and puts a disease, a poison or a madness on it. Each entry is there only on a token it applies to, and a right-click on one of several selected tokens keeps them selected.
- On the token card a disease or a poison has its next save or rest on its row, a Charmed or Frightened set by hand says whom it comes from, and Movement has Fly and Burrow for a creature with that speed.
- A player sets the height of their own token in its menu.
- The menu behind the feet in the turn line, of a character sheet and of a creature's block, has Climb and Swim, and Fly and Burrow for a creature with that speed. In the Effects tab of a character's sheet the DM finds the next save of a disease or a poison and whom Charmed or Frightened comes from, in the opened row.

### Added (cards at the table)
- What the server asks or tells in play now has a card: a check or save the DM asks for (the player rolls it or types the d20, the DM sees who has rolled), reminders of the table's own rules with **Ask for the save** and **Roll on table**, lair actions on initiative count 20, legendary actions left, and Turn Undead and Turn the Unholy with their result.
- A reaction card with several reactions lets you pick one, and the slot for a spell. It says when a creature enters your reach instead of leaving it.
- The DM is told of a death that ends attunements, of a cursed item and of a player's question about an item. The notice of a fall has **Apply fall damage**, the one of a lost concentration **End concentration**.

### Changed (the other themes in the new look)
- Warm Earth (now with moss green buttons), Midnight Court and Slate Modern take the default theme's new surfaces, inks, rings and symbols. A Custom theme needs only its primary colour: the others may stay automatic, you choose light or dark, and a pick that would not read is nudged and named under Readability. A stored custom background is held between the lightness where every step still reads. The map's tokens stay dark on a light theme.
- The class rings of the character builder and the level-up are darkened on a light theme like the other symbols.

### Added (traps at the table)
- The trigger editor has a closed fold **Detection and disarming**: the DC to notice, to disarm and to dispel, the kind of trap and how far it drops a creature. A trap's card on the map shows, hides, disables and arms it, says who notices it and takes the total of a check to disarm it. The DM is told when a character comes near a trap it notices, and **Sense traps** in the token menu answers for Find Traps. A fired trap with several attacks or two kinds of damage lists them with an **Apply** each. Players are told nothing of a trap before it is shown to them.
- A hit of several damage types on a character can be applied by hand as one hit (`character.hp.update` with `parts`): each type meets the defenses on its own, the hit points change once, and it counts as one hit for death saves, concentration, instant death and Relentless Endurance.

### Changed (the character sheet stands beside the map)
- In a 5E campaign the character sheet is a panel of its own, first in the rail, and no window over the map any more: Party, Initiative, the token menu and the overview open it there, full width on a phone. A player finds their own character in it, the DM a row with the players' characters. It keeps its place over other tabs, a folded panel and a reload. Placing a spell's area folds it on a tablet and a phone. Other systems keep their window.
- **Roll mode** stands in the sheet's "..." menu, and the head says while it is not Normal. A weapon spell is cast in its attack again, another player's sheet offers Print and Notes, and your own page says which numbers count while you are in a form.

### Changed (the pickers in the new look)
- Every picker (items, spells, feats, class choices, forms) is one design: who it is for under the title, the Library's search and filter track, and rows that open in place when pressed. A chosen row keeps a check, "Replace one" stands in the head of the chosen picks, and the item picker filters by source.

### Added (objects with a substance, on the server)
- The DM can say what an object on the map is made of: its substance and sturdiness, and if they like its Armor Class, a damage threshold, the DC to break it and whether damaging areas hit it. Attacks then meet its Armor Class, poison, psychic and damage below the threshold do nothing, it fails Strength and Dexterity saves and is untouched by what asks another. Players are told none of it. No fields in the token editor yet.

### Added (three table rules, on the server)
- A campaign can play **instant death** (damage with the hit point maximum left over kills), ask for **material components** at a cast (costly ones, or all; a consumed one leaves the inventory) and count the **weight of coins** (fifty to a pound). All three are off by default. No switch in the Rules tab yet.

### Fixed (Lucky on the sheet's initiative)
- A click on Initiative on the sheet rolls a 1 again with Lucky, as the server's own initiative roll does. What the app says of a cast (a second spell in a turn, a missing material) no longer disappears as the cast is saved.

### Added (reminders of your own rules, server only)
- The DM can list up to ten moments of the table's own rules, such as a creature falling to half its hit points, a critical hit or the end of a turn, each with a save, a random table or a note. As one happens the DMs get a card; players are told nothing, and nothing is rolled. No screen for it yet.

### Added (flasks thrown and basic poison)
- **Acid, alchemist's fire, holy water and oil** a character carries stand among its attacks: Dexterity without proficiency, up to 20 feet, the action and one flask on a hit or a miss. Holy water hurts only fiends and undead, alchemist's fire burns until a check puts it out, and the next fire that hits a creature covered in oil deals 5 more. A stored attack row of the same name stays as it is.
- **Basic poison** coats a slashing or piercing weapon or three pieces of ammunition for a minute, on the server: a hit asks for a DC 10 Constitution save or deals 1d4 poison damage. No screen offers it yet.

### Changed (the Library panel in the new look)

- The Library has the sheet's tab bar, search and one "+" in a row and the filters as one track. All five tabs have the new search and filters; the Give dialog takes an unidentified name, which the SRD's cursed items need. Spells, Items, Creatures, Options and Tokens list with the sheet's rows: opened in place with their facts and source, one action on the row and the rest behind "...", which also opens by right click, a long press or the menu key; delete asks first. Creatures sorted by challenge rating are grouped by it, and open with their own stat block.

### Added (creatures' traits that act by themselves)
- Scenes panel in the new look: tabs for scenes, tokens and templates, scenes and tokens as rows with one "..." menu (also by right click, long press and the menu key), new tokens in their own "Add token" window; a token's menu also sends it to the Spirit Realm or to another map.
- Table panels in the new look: Atmosphere with music, playlists, moods and the sound pill, Campaign info, the table tour with a step track, keyboard shortcuts with their own Mapmaker group, AI writing help and the session summary as a window. With no AI on the server, the notice now sends you to an admin.
- In a fight, a creature that starts its turn next to one with **Stench** makes the save by itself and is poisoned on a failure; one that succeeds is safe from it for 24 hours. **Death Burst** goes off when a hit takes the creature to 0 hit points. A petrifying gaze is said to the DM, who decides. Whatever a hidden creature would do is only said to the DM.

### Added (the net and suffocating, server only)
- A hit with a net restrains a creature of Large size or smaller, with the DC 10 Strength check to get free; the DM ends the effect when the net is cut (AC 10, 5 slashing damage). Huge and formless creatures are left alone.
- The DM can mark a creature as out of breath. Its last rounds are counted and said at its turns, and then it drops to 0 hit points, by itself or by the DM's hand as the campaign's effects are set. No button for it yet.

### Changed (campaign settings in the new look)
- Campaign settings open as a wide board floating over the table, with a Campaign and a Rules tab, two columns from the tablet up and one on a phone. Every setting is still there, under a named group. The practice reset has a group of its own, and the note that changes apply at once stands at the foot of Rules.

### Changed (Profile, My Characters and Character Templates in the new look)
- The three pages stand on the shared page frame. Characters are grouped by campaign and templates by yours and others', each a row with its "..." menu. On the profile, editing the profile, the avatar actions and the two-factor actions stand behind "...", and the font is chosen in a menu.
- Two-factor setup, a campaign's invitation, the notes from a left campaign, Create campaign, Import campaign and New character template use the dialogs' card, head and buttons.

### Changed (sign-in, setup and error pages in the new look)
- Sign-in, account, password, two-factor, setup wizard and error pages share one card with its symbol and title, the setup wizard shows its steps as a track that goes back to done steps, and toasts stand top centre on every page.
- The DM's Invite player and Party overview windows follow the same look: figures in one line per card, a full-width hit point bar and a DM controls group.

### Added (SRD class features that were missing)
- **Pact weapon and Sacred Weapon:** a weapon's row in the inventory can be marked as one or the other. Thirsting Blade, Lifedrinker and the pact weapon's magic then count for that weapon alone, Sacred Weapon's bonus too, and it ends when the weapon is no longer carried or the paladin falls unconscious. Without a mark everything stays as it was.
- **Circle Spells:** a druid of the Circle of the Land chooses the land, and its spells are always prepared, by druid level. One already on the druid's list becomes always prepared there and no longer counts against the limit, one only another class has is added for the druid; Domain Spells and Oath Spells work the same way. Undoing a level-up takes back that level's spells of the land.
- **Countercharm**, **Hide in Plain Sight**, **Empty Body** (invisible, and resistant to all but force) and the resistance **Elemental Affinity** can buy are switched on as Rage is, by adding them to the active effects. Ki and sorcery points are spent on their counters.
- **Stroke of Luck** also turns a missed attack into a hit, from the attack's roll menu; both halves share the one use. That holds after a Shield made it a miss too. **Stillness of Mind** ends one effect that charms or frightens the monk. No button asks for it yet.

### Fixed (attacks keep their weapon)
- When the last antitoxin or a Spell Scroll is used up on the server, stored attacks of the items below it stay with their own item. Before, a club's attack could end up on the dagger, whose own attack then vanished.

### Added (reactions of features written as data, server only)
- A feature written as data can change opportunity attacks, answer an attack, a spell or a saving throw near its holder with a reaction, and roll another d20 against an attack on its holder. No SRD feature uses this, so no existing sheet plays differently.

### Added (more reactions, on the server)
- In a fight the server offers more reactions than Shield and Uncanny Dodge: Counterspell when a creature you see casts, Hellish Rebuke when one damages you, the Protection fighting style before an attack on a creature next to you is rolled, Deflect Missiles against a ranged weapon, and to the DM a stat block's Parry. An attack or a cast that somebody can answer waits for them, as a hit does. Uncanny Dodge is offered only against an attacker the character sees.

### Fixed (five rules of SRD 5.1)
- Lucky rolls a 1 on an initiative roll again. A melee weapon that is thrown no longer rolls Savage Attacks' or Brutal Critical's die. A Small character or creature has disadvantage with a heavy weapon, where conditions on rolls are automatic. The Sleep spell sets no condition on a creature with Fey Ancestry, and the DM is told. Relentless Endurance leaves 1 hit point in place of 0 once per long rest where death saves are automatic, and is only said otherwise.

### Changed (Party and Initiative in the new look)
- The Party panel stands in its groups under lined heads, hit points at the row's end with the bar under the name. A press on the figure opens one row: number, Damage, Heal and "..." (half damage, temporary hit points, set). The one-point steppers are gone.
- The overview is a button in the panel's head, the invitation the last row under Players, and Leave campaign stays at the foot.
- The Initiative panel has the new look: rows with the ring, the hit points and up to three state symbols behind the name, a ring in the turn's gold, a row of its own for a lair's turn, and whose turn it is large over the button at the panel's foot, which stays in place while the list scrolls.
- A press on a row opens its hit points for the DM (number, Damage, Heal and "..."). "..." and a right click or long press offer the stat block or sheet, rolls, Move up, Move down, Roll initiative and Remove.
- Next round, Pass time and End combat stand behind "..." at the foot, and Pass time is a window of its own.

### Changed (the Admin page in the new look)
- Admin stands on the shared page frame with a raised tab bar (four tabs to a line on a phone). Lists are rows in groups, a row's rare commands sit behind "...", Refresh is in the head. The Library's books are a table of counts from 1024 px and a row per book below; the activity log's lines open in place.

### Added (a summoning spell's creatures in one step, server only)
- The DM can place all creatures of a conjuring spell, Animate Dead or Create Undead at once. The server checks their number, challenge rating and type or form for the slot, and they leave with the spell. No screen uses it yet.

### Fixed (two items with one name)
- Of two different items with one name, a change now never lands on the wrong one when someone else removed or moved the other in the meantime: editing, removing, the quantity, charges, use and equipment say that the inventory changed, and nothing is written.
- On the new sheet, the opened row of the inventory stays the same item when a row above it is removed.

### Changed (the Asset Library in the new look)
- The Asset Library stands on the shared page frame: search, view, Import ZIP and Upload asset in one row, the folders under it, then type, tags and sort. A press on a tile or row opens the asset; Download and Delete are behind "...", a right click or a long press.
- The panel of an opened asset and the windows for upload, ZIP import, framing and deleting follow the same look. The scopes of "Move to" are one row of choices, with the button under them.
- The theme and font settings of the Admin page stand in two columns and show how readable the chosen theme is, built-in themes included.

### Changed (the Documents page in the new look)
- Documents stands on the shared page frame, grouped by who may read it. A press on a row opens the document; Open in a new tab and Delete are behind "...". The reader and the New document window follow the same look.

### Added (a monster's forms)
- The card of a creature with the Shapechanger trait (vampire, lycanthropes, imp, quasit) has a **Form** select for the DM. A form sets the token's size, marks what belongs to another form, and ends at 0 hit points where the trait says so. Mist saves with advantage on Strength, Dexterity and Constitution, takes no nonmagical damage except from sunlight, and has no actions. At 0 hit points the DM is reminded of Misty Escape. Players see the token's size change and nothing else.

### Changed (the creature's stat block in the new look)
- The creature block follows its sketch: the Multiattack's attacks, Recharge, range and save stand in the entry's second line, dice joined by "plus" roll with one die, and Dash, Disengage, Dodge and More stand under the actions.
- A 5E creature's card has the sheet's head (token ring, "size type | CR", hit points, AC and speeds, abilities with saves) and the tabs **Block**, **Effects** and **Info**. Alignment, armor, languages, hit dice, XP, the description, the DM's notes and the source moved to Info. In a fight the turn row stands over all tabs and Initiative shows the roll.
- Lair actions and regional effects show in the block, in the library's viewer and in the stat block editor. Hovering or long pressing a skill or a save shows its parts. XP of five digits has a point.

### Fixed (a hidden name and the sheet behind it)
- A token whose name the DM hides no longer tells the other players and spectators which character sheet it belongs to, on the map, in the order, in fights, rolls and effects. Hit points they were shown on it stay.

### Fixed (book import keeps choices, penalties and variants)
- An imported species or background keeps a choice of languages, skills or tools as a choice (a species' listed skills limit the builder's skill step), reads penalties, unbolded background fields, a general ability rule, and subraces or variants that join their species; creature sections headed "Actions (…)" are read, a hit point formula is kept as words, and what has no place is warned about. Already imported rows do not change.
- A section that holds only subraces is warned about and never replaces a full species of the same name under its tag.
- A spell whose text halves the damage on a successful save while sparing a condition is read as halving, a second damage term of a type chosen from two is kept, and damage that falls on later turns only is not rolled with the cast.

### Changed (feats at level-up)

- The level-up offers the campaign's feats with the builder's picker: a feat brings its ability point, uses, proficiencies and spells. A prerequisite that is not met is marked, a feat already taken too.
- The builder asks for the spells a species or a feat teaches (the High Elf's cantrip) and stores each with the ability it names, not the class's. The level-up offers the choice of class list where a feat gives several, and the editor's spell row can name the species.
- A feat's or species' spells take the class's place where both teach one, a feat's hit points count for every level held, and a repeatable lesson asks again. The builder's chosen spells are the shared rows, with a way to change the pick, and the feat pickers count their feats.

### Fixed (book import of species and feats)
- A subspecies' own darkvision ("Superior Darkvision" too) is stored and used, an ability increase written with "the" is read, and where a file has a "Feat Descriptions" heading only the entries under it become feats. Rows already in the library need a re-import; sheets keep what they have.

### Added (conditions of a scene, on the server)
- The DM can give a map up to five conditions in their own words, such as rain or a hot day, and say what each does: disadvantage on ranged attacks, disadvantage on Perception by sight, a note on hearing, or the heat a day of travel counts. Rolls name them as a reason. One kept from the players counts in the DM's secret rolls alone, and in who would notice a hider, a trap or a secret door. What a creature's blindsight reaches is not affected in the DM's rolls. No screen sets them yet.
- A condition can ask for a save every so many minutes. When time passes outside a fight or on a day of travel, the DM is told how many saves are due; nothing rolls by itself.

### Added (classes and level in the list of your characters, server only)
- The server's list of your own characters names each 5E character's classes and level. No screen shows them yet.

### Added (initiative for a group)
- The server can roll initiative for several creatures at once: identical ones share one roll and stand together in the order (SRD 5.1). Players are not told which ones rolled together. No button for it yet.

### Fixed (initiative of a creature with a condition)
- A creature's initiative roll counts its conditions as a character's does: a poisoned goblin rolls with disadvantage where conditions on rolls are automatic. Where players are not sent the condition, the roll goes into the log as a secret one.

### Added (features that ask others for a saving throw, server only)
- The server resolves **Breath Weapon** (Dragonborn), **Intimidating Presence** (Path of the Berserker) and **Turn the Unholy** (Oath of Devotion) from the character sheet: the area or the creature, the save and its DC, the damage or the condition, and the use it costs. A feature of your own can hold the same. No button uses them yet.

### Changed (the start page)
- The page after signing in has the look of the table: one board with campaigns, files and sheets, your characters, your playlists and the campaigns you have left, with rarer actions behind "...". The Quick Stats and the campaign descriptions are gone from it.

### Added (more of a feature can wait for a state, server and rules)
- A feature written as data can now tie an aura, an attack, a sense, a change to its spells, temporary hit points on a rest, a rage or a turn, and its damage rider block to a state ("while raging", "for 1 minute"), as it already could its bonuses and resistances. An aura that waits for a state begins and ends with it at once for everyone in reach, also when the state runs out, is dispelled, or its bearer falls unconscious. An aura a player proposed starts as soon as the DM accepts it. No stored feature changes.
- Sight from a sense that waits for a state: a spell's follows the state on the token, a feature's own is on the sheet only and never copied to the token, so none is left there when the state ends.
- A page still open from before the update does not offer a damage rider that waits for a state, and leaves the rider out of the sheet if the features are edited and saved there: reload it first.

### Fixed (removing an item) and added (the new sheet, not shown yet)
- Removing an inventory row no longer makes a weapon's attack disappear: attacks made from an item follow the rows that move up, and one made from the removed item stays as a typed attack. The new character sheet, which the app does not show yet, can add, edit and remove items.

### Added (sheet head: how AC, Speed and Initiative add up)
- On the new sheet's head, hovering, focusing or holding Armor Class, Speed or Initiative shows the parts of the figure with their symbols. A figure typed by hand and missing armor data carry a small mark, Initiative says when it has advantage (or that it was cancelled), and fly, swim, climb and burrow speeds are in Speed's parts; a faster one also stands beside the figure.
- The card over a roll or a figure is the same everywhere (sheet, stat block): its name and total, then one part a row with its symbol, the values in one column; dice from effects and the other speeds are rows of it. The marks beside a head figure stand level with its capitals.
- A condition that stops the speed (Grappled, Restrained) stops flying, swimming, climbing and burrowing too. A screen reader hears the parts, Initiative's roll menu keeps its advantage, and the head's buttons show a keyboard focus ring.

### Added (the cursed items of SRD 5.1, server only)
- Armor of Vulnerability, Berserker Axe, Demon Armor and Shield of Missile Attraction come with their curse filled in, and the DM can give them unidentified only, as their library text tells the curse.
- The DM is told when a player lays down an item whose curse they do not know, and when a character attuned to something dies. The sheet's own library list adds nothing to an item that shows a curse, and the DM may take one off on the sheet.

### Added (a lair's turn)
- The server stops at initiative count 20 for creatures the DM marks as in their lair, tells the DM which lair actions there are and which was used last round, and after each turn who has legendary actions left. Players are told nothing of it. The turn order's Next passes the stop; marking a lair has no button yet.

### Added (cursed items, server only) and changed (attunement limit)
- The DM can put a curse on an item that its player does not know of. It shows itself when the item is attuned or put on, or when the DM says so, and may then keep the item attuned or worn until the DM lifts it (Remove Curse). No screen sets one yet.
- **A player attunes to three items at most** (more where a feature or an effect says so): the sheet and the server refuse the next one and say why. The DM may attune it all the same, and so may the owner of a character outside a campaign, with the **Attuned** box in the sheet's editor. A sheet that holds more already keeps them.

### Added (pits and sample traps, on the server)
- A trap can drop a creature: falling damage of its own that no save lessens, and prone where it hurts. The SRD 5.1 sample traps that act once, and what it suggests for a trap's numbers by severity and level, are there for the trap editor to come.

### Added (traps that attack and deal two kinds of damage, on the server)
- A trap can make attack rolls against Armor Class, at whoever set it off or at random creatures near it, deal a second kind of damage, say what a passed save leaves of each, and give a condition no save prevents with a check to get free. Its attack rolls are the DM's alone. One marked as not magical deals nonmagical damage.

### Added (secret doors, on the server)
- The DM can make a door secret, with a DC to find it: while it is shut, players are sent a plain wall and it answers them as one. The DM is told when a character's passive Perception finds it. A door can also be stuck or barred, which Knock ends, and have its own DC to force it. A wall split in two keeps its lock and what it holds.

### Added (traps can be found and disarmed, on the server)
- A trigger can hold a DC to notice it, one to disarm it and, for a magical one, one to dispel it. The server tells the DM who would notice a trap by passive Perception, with the light on it counted, and says so unasked when a character passes within 30 feet. The DM marks a trap found or hidden, records a check to disarm or dispel it, and gets what **Find Traps** senses as a line to read out. No screen uses it yet.

### Changed (what players are sent of a shown trap)
- Players are sent a trap that is shown to them by its place, shape, label and look only. Its damage, saving throw, condition, whom it waits for and whether it fires once stay the DM's. A glyph a player placed keeps its own values for that player.

### Added (library tables and treasure, server only)
- An administrator can store random tables under a library source. Every DM can roll them, copy them into a campaign and name them in the rows of the campaign's own tables. The app ships none. No screen uses it yet.
- A table's row can give coins, items, creatures and further rolls. The result sums them, links what the campaign's library has, and the DM can give coins and items to several characters at once.
- Shared loot says, as a single gift does, which older entries of the DM's list a new row on a sheet would be taken for.

### Added (lairs and lore of imported creatures)
- The Markdown import gives creatures the lair and the lore a book prints outside their stat blocks, and importing a file again fills in a missing lair as it does a missing description. The report says how much each creature got.

### Added (fog and clouds block sight, on the server)
- On a map with dynamic lighting, an area that heavily obscures (Fog Cloud, Stinking Cloud, Sleet Storm, Cloudkill, Incendiary Cloud) hides creatures: players are not sent one inside it or on its far side, even in bright light, and a token inside sees nothing outside. Blindsight reaches through; darkvision and truesight do not. Attacks into and out of fog suggest disadvantage and advantage as magical darkness does. The map does not draw the lost view yet.
- An area only the DM sees no longer sends the players' map again when it is placed or removed, and the answer to a player who moves a token over the API leaves out what darkness, fog or a wall area hides.
- An opportunity attack is offered only to a creature that can see the one leaving its reach: not in darkness it cannot see in, behind a wall, in fog or in magical darkness, on a map with dynamic lighting.
- Magical darkness on a token the players may not have (hidden, or on the other plane) no longer hides others from them. An ambush prepared that way needs its creatures hidden too.

### Added (unidentified items, server only)
- The DM can give an item its player does not know yet, or make one on the sheet unknown: the sheet shows the DM's name and notes, on request with the values of an ordinary item, and what it truly is stays with the DM until they identify it. No screen uses it yet.
- More of an item from the library is added to a row only if that row still has the item's name; a row the player renamed gets a second one beside it, from the DM's gift and from the sheet's own library list alike. **Apply library version** keeps the name of such a row.

### Added (grapple, charm and fear, on the server)
- A grappler can take the creature it holds along with its own move, at half speed unless that creature is two or more sizes smaller. A grapple now also ends when the grappler walks out of reach. No screen asks for the drag yet.
- A charmed creature cannot attack or harm its charmer, a frightened one cannot move closer to what frightens it, and its disadvantage counts while that is in sight. This follows the **Conditions on rolls** setting; the DM is only told, and players learn nothing of a hidden source. For a condition ticked by hand the server lets the DM name the source; the field for it comes later.

### Added (a day of travel)
- The server works out a day of travel for a group by SRD 5.1: the miles, a Constitution save for each hour beyond eight, food, water and the exhaustion that follows. The DM looks first, then applies it. No screen uses it yet.
- A long rest no longer takes off exhaustion that came from hunger or thirst until the character has had a day with full food and water. The food count on a sheet is its owner's and the DM's to read.

### Added (features that heal, on the server)
- Lay on Hands, Preserve Life, Second Wind and Wholeness of Body heal by themselves, through the new event `feature.heal`: the server checks the points or the use, the range and who may, takes the action, rolls, and spends and heals at once, without waiting for the DM, who is told who got what. Lay on Hands ends a disease or a poison for 5 points. No screen uses it yet.
- **Preserve Life** costs a use of Channel Divinity and shares out 5 x the cleric level each time, to no more than half of a creature's maximum. A sheet that still counts points of its own for it keeps them as a counter; the healing does not read them.

### Added (attacks and casts take their part of the turn, on the server)
- In a fight, an attack or a cast sent to the server marks what it takes on the creature's own turn: the first weapon attack marks the action, and Extra Attack or Multiattack counts down; an off-hand attack and the bonus attacks of Martial Arts, Flurry of Blows and Frenzy take the bonus action; Haste gives one attack more, and Action Surge the action again. A cast takes what its casting time says, once for all its rays. **Standard actions** in the campaign's settings decides: automatic refuses what is over, suggest marks and warns, by hand does nothing. The DM is only told.
- A wizard, cleric, druid or paladin is told, or refused, when a spell is not prepared; rituals, items, scrolls and spells a feature gives are left out.
- The advantage from Help ends after the first attack of the ally it names, and a rage with Frenzy ends with one level of exhaustion.
- A homebrew spell that makes several attacks needs their number in its library row (`projectiles`): without it a cast has one.

### Added (bonus action attacks opened by what happened this turn, on the server)
- A feature written as data can open a bonus action attack, shove or grapple: after a critical hit or a kill with a melee weapon, the Attack action with a certain weapon, a hit with an unarmed strike or an improvised weapon, or the Dash action. After Dash, 10 feet walked in a straight line can add to the damage or push further. The server counts it once a turn and tells only the DM and the creature's player that it is open. No screen offers it yet.
- A species or feature written as data can give Dash, Disengage or Hide as a bonus action, and the turn card offers it as it does Cunning Action's.
- An older server refuses these two kinds of modifier (`bonusAttack`, `bonusAction`).

### Fixed (rituals of a multiclass character)
- A wizard whose Ritual Casting was replaced no longer casts wizard rituals by a cleric's Ritual Casting on the same sheet.

### Added (spells that join a class's list, optional class features)
- A feature can add spells to its class's spell list, as the SRD 5.1 Fiend's expanded spells do for its warlock; a species, a background or a feat adds them to every class the character casts with. A spell picked that way belongs to the class and counts as its others do, and a Spell Scroll of it can be read.
- An imported class can list optional features, added at a level or taken in the place of another feature. The new optional rule for them is off by default and is checked on the server; undoing the level-up brings a replaced feature back with its uses and your own text. No screen offers either yet.
- An older server drops these fields (`listSpells`, `optionalFeatures`) without a word.

### Added (how hard an encounter is)
- The server can rate a planned fight for the DM of a 5E campaign: the creatures' XP, the factor for their number and the party's size, the step it reaches and its share of the day. It reads a table the admin stores; Mistwarden ships none, and without one nothing is rated. No screen uses it yet.

### Fixed (class features follow SRD 5.1)
- **Rage** gives nothing in heavy armor: no resistance and no damage bonus. Without it, a raging barbarian has advantage on Strength checks and Strength saves. Starting a rage ends the concentration held where the Concentration rule is on Auto, and a barbarian of 20th level no longer counts rages.
- **Improved Divine Smite** is on by itself for every melee weapon hit and can be taken off. **Lifedrinker** adds at least 1.
- **Purity of Body** and **Nature's Ward** also stop the poisoned condition and disease. **Potent Cantrip** halves a cantrip's damage on a made save, on the server. **Diamond Soul** rolls a failed save again for 1 ki. A ranger's **Vanish** offers Hide as a bonus action.
- An administrator who writes a feature mapping with a damage rider and no damage type is told that it takes the weapon's.

### Added (a class that casts by its own numbers)
- An imported class can be a half caster that rounds up (`half-up`: two 1st-level slots at class level 1, half its levels rounded up beside another caster), and can say how many spells it prepares, which ability scores multiclassing asks for and which proficiencies it gives. The builder, the level-up and the sheet follow it, and the server refuses a player's new class below its minimums. A class without these fields works as before, and a character made before a class had them takes them over at its next level-up.
- An older server drops these fields of a class (`preparedSpells`, `multiclass`) without a word and refuses the kind `half-up`: update the server before importing such a class or a campaign archive that holds one.

### Changed (dialogs that list things)
- Questions that list what happens or changes (remove several tokens, leave or hand over a campaign, reset, switch rules, import a map with walls outside its picture, undo a level-up, delete a file in use or a character, save over a shared map picture, ZIP import results) show it as grouped rows with symbols and pictures instead of long sentences and bullet lists.
- Undoing a level-up also lists current hit points, removed proficiencies, expertise and the subclass, and a refused save stays in view. The character import and campaign import results use the same rows. The reset question says the sample character's sheet is put back, the handover question that the NPC sheets move to the new DM, and object tokens are drawn in the grey object ring everywhere, not in a disposition's colour.
- The admin panel's questions (delete a book, restore a backup, give or take admin rights, clear a sign-in lock, delete an asset) and the book import's check show what happens as the same grouped rows, with the check's warnings as their own group above fixed buttons. The role questions now say that the person is signed out.
- Behind a shown handout picture the map is darkened to 70 %; every other window stays at 50 %.

### Fixed (sheet: attacks, actions and opened rows)
- Hooves, horns and tails have their own symbol, also in the log; a carried weapon shows the Inventory's picture; Divine Smite is no longer offered under an Unarmed Strike; at 0 hit points the actions are dimmed like the attacks, out of a fight too; an opened row keeps one distance to its group heads, starts with its buttons, ends under its last line and its buttons stand out; an SRD weapon typed as an attack (Longsword, +1 Rapier) offers Divine Smite, Sneak Attack and Rage like a carried one; a longsword shows the plain sword, a potion says **Drink**, and Unattune or Attune keeps the focus on its row.
- An attack you typed yourself under a weapon's name gets what a carried one gets, such as the added die of Improved Divine Smite: take that die out of the damage if you wrote it there by hand, or it is rolled twice.

### Fixed (new character sheet: lists, opened rows and viewers)
- **Use**, **Unattune** and the quantity of the Inventory stand in the opened row; an effect from a spell that is not on the sheet opens with the library's text and its source; a feature says what the rules give ("Immune to disease", "2 attacks per action"); a viewer's sheet ends with the group **Notes**; the spell picker over a level-up shows one grab handle.
- The Spells tab no longer joins alternative damage with a plus (Spirit Guardians, Prismatic Spray): a creature takes only one of them.

### Changed (spells of a character with two casting classes)
- **Each spell uses the ability of its own class.** A cleric and wizard casts Fire Bolt with Intelligence and Sacred Flame with Wisdom, in the save DC, the attack bonus and the modifier, on the sheet, on the map and on the server. A character with one casting class sees the same numbers as before.
- A level-up and the library's picker write a spell's class on its row, and the editor has a choice for it once two classes cast. The printed sheet has a line for each casting class, the filled PDF form names the second one on the added page.

### Added (adventuring gear)
- What the SRD 5.1 adventuring gear does is in the code: lights, caltrops, ball bearings, the hunting trap, manacles, rope, the net and the flasks and vials. A **Lamp** placed from the DM's light presets now reaches 45 feet (15 bright, 30 more dim); one placed before keeps its light.
- The server can use a healer's kit (a dying creature is stable, one of ten uses spent) and antitoxin (advantage on saves against poison for an hour, one vial spent), through the new event `item.use`. No screen uses it yet.
- A character attunes to one copy of an item only: the sheet and the server refuse a second and say why. The DM may attune it all the same, and so may the owner of a character outside a campaign, with the **Attuned** box in the sheet's editor. Two attuned before stay.

### Fixed (hit points, exhaustion, armor and rest follow SRD 5.1)
- Where the DM confirms death saves, a character rolls the next one only once the last is answered, also from two devices at once, and a save made in a round stays made when the DM steps back to that turn.
- Healing, Hit Dice, a level-up and a long rest no longer bring a dead character back; the DM may. Exhaustion 4 halves the hit point maximum everywhere, a Constitution item changes it for every level, and a long rest needs 1 hit point at its start.
- Unarmored Defense from a second class does not count, a cleric's Channel Divinity grows at 6th and 18th level, the encumbrance variant ignores the armor's Strength column, weight over the carrying capacity leaves 5 feet of speed, and an item with quantity 0 weighs nothing. New 2014 campaigns use inspiration as advantage.
- A Constitution item whose hit points were typed into the maximum by hand now counts twice: set the maximum once without them.
- With encumbrance tracking on, carrying more than the carrying capacity now means a speed of 5 feet, in older campaigns too.

### Added (conditions that bind)
- A character at 0 hit points is unconscious and prone, and the first healing wakes it. Who is incapacitated loses concentration and lets go of a grapple, takes no action (the DM is only told), and a stunned, paralyzed, petrified or unconscious creature has a speed of 0. A petrified creature takes half damage, and a poison or disease in it waits.

### Changed (editing an attack)
- Attacks in the sheet editor's Combat tab have a new look: the ones worked out from gear and features are rows with **Own values** behind **⋯**, your own are open cards with every value as a field. The damage type is a list; a stored value of your own stays as it is, and **Other** takes a new one. A dice term copied from a row, written with a long minus, rolls like one typed with a hyphen.

### Changed (the token editor)
- **Edit Token** is a panel beside the map, in one order: hit points, initiative and flying height, disposition, stat block, conditions, what players see, then the folded groups Senses, Light and facing and Token, DM notes and Remove from map. Damage asks for type and weapon, so the creature's defenses act; Half damage, Temporary hit points and Set hit points are behind **⋯**. Conditions are picked in a window with Cancel and Done. It closes when the map changes or its token is removed, and on a phone by Back or a bottom tab.

### Changed (spell and feat import reads more)
- Imported and stored spells are read for more wordings (cantrip growth, uneven slot steps, damage without a named type, healing), and a spell's entry now says whether casting rolls its damage, whether several damages add up and which of them a higher slot grows. An import warns where it could not read what a passed save does. A feat file that is mostly something else is warned about, and a prerequisite keeps its closing bracket. For spells already stored, run `backfillSpellMechanics` once (and seed the SRD spells again): it only fills empty fields.

### Added (water and unseen creatures in an attack)
- The roll menu of an attack suggests what fighting under water does (a swimming creature, or one in an area of water the DM placed), and disadvantage or advantage where magical darkness hides the target or the attacker. **Underwater combat** in the Rules tab switches the water part off.
- A shot from within 5 feet at a paralyzed or unconscious creature is an automatic critical hit too, and a hostile creature beside a ranged attacker counts only if it can act and see them.

### Added (areas and traps that give a condition)
- An area with a saving throw can give a condition, with or without damage: Entangle restrains, Web restrains, Grease and Sleet Storm knock prone, Black Tentacles restrain and deal their damage, and a trap can poison. It follows the campaign's effects setting (a trap's: attack and damage), and the DM can end it when a creature breaks free. The trap editor's fields for it come later.

### Added (light on Perception, on the server)
- On a map with dynamic lighting, dim light gives disadvantage on Perception against what stands in it, worked out for each creature that looks, with its own darkvision, blindsight and truesight: in the passive scores the DM compares with a hiding creature's Stealth, in who would be surprised, and in the new server event `check.roll`, which rolls any skill check with its bonus worked out by the server. For a creature hiding in darkness the DM is told that it could only be heard. No screen uses the event yet.

### Changed (asset tags)
- An asset's tags are shown to its uploader, the DM of its campaign and administrators, and to everyone for a global asset. Other members see the asset without them, and the library's search does not find it by them.

### Changed (movement by kind of speed, other creatures' spaces, height and reach)
- While the feet moved are counted: a creature with several speeds has what is left of each, and standing up costs half its walking speed. A move cannot end in another creature's space, which is difficult terrain on the way; a change of elevation costs its feet. The DM is told when a flying creature falls. Opportunity attacks count the reach of the character's weapon and the height, and need a creature that notices the mover.

### Added (days and downtime)
- The SRD 5.1 rules for food and water, one long rest a day, downtime, lifestyles, hirelings, spellcasting services, mounts and vehicles, and a Tiny creature's carrying capacity are in the code. Nothing uses them yet.

### Added (Turn Undead)
- The server can resolve a cleric's **Turn Undead**: one Wisdom save for each undead within 30 feet, weak ones destroyed by cleric level, the rest turned until they take damage. The DM can also set off sunlight, running water and the stake on SRD undead. No button for either on the table yet.

### Added (SRD items)
- The SRD 5.1 weapons, armor and magic items can be imported into the Item Library by an administrator (`POST /api/items/seed`), and a new instance imports them at setup as it does creatures and spells. An existing instance imports nothing by itself.

### Added (a creature's traits count on their own)
- Magic Resistance, Brave, Fey Ancestry and the like give their advantage on the saves the server rolls, and Undead Fortitude its save at 0 hit points. Only the DM is told which trait it was.

### Added (material components)
- The SRD 5.1 rule for material components exists as a tested function; nothing on screen uses it yet.

### Added (what a hit causes)
- What follows a hit or a failed save of a stat block action (a condition with its save, a grapple with its escape DC, poison damage behind a save) and of a feature with such a trigger runs by the Effects automation: applied, proposed to the DM with the attack, or only said. A monk's Stunning Strike is offered on a melee hit and spends its ki on a yes. A rage ends the moment its bearer drops to 0 hit points.

### Added (groundwork for creature hits)
- A reader for what a stat block action does besides damage (conditions, saves, escape DC, extra damage, areas). Nothing uses it yet: the table behaves as before

### Added (summoned creatures)
- A token can be marked as summoned: by which character and with which spell. It leaves the map and the turn order when the caster's concentration ends, its time is over or it drops to 0 hit points. A creature of Conjure Elemental or Conjure Fey stays and turns hostile when the concentration is broken, for the rest of its hour. The DM sets and clears the mark over the API; there is no screen for it yet.

### Added (random tables, server side)
- The server keeps the DM's random tables, rolls on them (also through a row that names another table, and with dice written in a row) and shows the result to the DM alone unless it is shared to the log; campaign archives carry them. There is no screen for them yet

### Added (Stealth and surprise, on the server)
- The server rolls a creature's Stealth in secret and, for the DM alone, compares it with everyone's passive Perception and names who would be surprised when the fight starts. It only answers: the DM decides. No screen uses it yet.

### Added (the DM asks for a check, on the server)
- The DM can ask several creatures at once for an ability check, a skill check (also with another ability, such as Strength (Intimidation)) or a saving throw. Each player answers with one roll, and with a DC the server says whether the group succeeded. There is no screen for it yet.

### Added (diseases, poisons and madness)
- The DM can put the SRD's sample diseases, sample poisons and madness on a creature and step a disease or poison on (server events `affliction.apply` and `affliction.advance`; no screen yet).

### Added (rules of the world)
- The SRD 5.1 rules for suffocating, fighting under water, high and long jumps, travel pace and objects are in the code. Nothing uses them yet.

### Added (monsters that cast)
- The server reads a stat block's Spellcasting and Innate Spellcasting traits, counts the spell slots and uses a day of each creature for the DM and gives them back on a long rest (no card on the table yet).

### Changed (Help, grapple size and Flyby)
- **Help** can name a creature: an enemy within 5 feet then gives attacks against it advantage, or an ally gets advantage on ability checks, until the helper's next turn (the DM ends it by hand once used). **Grapple** and **Shove** reach at most one size larger. A flying creature with **Flyby** provokes no opportunity attack.

### Added (experience points for the party)
- In a 5E campaign that levels by experience, the server works out what defeated creatures are worth and awards experience points to several characters at once, naming who has enough for the next level. The API only so far; no screen for it yet.

### Changed (Session, Notes and leaving a campaign)
- **Notes** has two tabs, **My notes** and, for everyone, **Sessions** with the recaps of past sessions. The **Session** tab is the DM's: the session with Start, Pause, Resume and End, and the time of day, which everyone sees in the top bar. **Leave campaign** is in the **⋯** menu and in Campaign info.

### Changed (Handouts, and the table's tabs)
- The Gallery and Documents tabs are one **Handouts** tab: pictures, documents and lore in one list, the DM's in folders, a player's by the day they were shown. The tabs are Party | Initiative, Log | Notes, Handouts | Scenes, Library | Session ("Table" is now "Session"), and a player's phone has the Library in the dock.

### Changed (the DM's folders)
- The names and the order of the DM's folders for documents, pictures and shared lore are sent to the DM alone. Players get what is shown to them, newest first, and nothing tells them that something was moved to another folder

### Changed (saves and skills in the stat block editor)
- Saves and skills have a new look: six saves with their number under each, the skills alphabetical in one or two columns, one press on the dot for none, proficient and expertise. Point at a number, or hold it, to see what it is made of and which ability it uses. A typed number is bold with a pencil, one far from what the challenge rating supports says what emptying it gives.

### Changed (one log for messages and dice)
- The Dice and Chat tabs are one **Log** tab: rolls and messages in one list, the dice and the message box under it. The dice keys, the calculator (advantage, saved rolls, secret roll), whispers and, for the DM, the two clearings are there. A tab remembered as Dice or Chat opens the Log.

### Changed (spell symbols)
- The 44 SRD spells that showed their damage type as their symbol (Burning Hands, Cone of Cold, Sunbeam, Earthquake and the like) have a symbol of their own; the damage symbol stays beside the dice.

### Changed (what lies over the map)
- Notices, stat blocks and area cards no longer lie over each other: the newest prompt is open, older ones take one line, a toast stands in the top cards' row when it fits there on one line and else on top of the card column, and a tablet's map tools stay in one column beside an open sheet.
- A press right after a prompt card arrives, leaves or unfolds counts for nothing, so a tap meant for one card never answers another.
- Every prompt folds to one line while a newer one waits (death save, concentration and contest too), Skip stands left of the answer, the countdown reads in seconds, and a folded line names who and what to a screen reader.
- While a prompt waits, an open stat block is its one-line head (on a phone over the cards); a press opens it over them, and the map's token bar stays left of the stat blocks.
- A message is a card like the others, only its symbol in the kind's colour, and stands in the top cards' row where they leave room for it.
- Scrolled prompts end in a hard edge, an open one keeps its title and countdown in view, and the token bar hides while a tool card is open or the map has no room for it.
- The column of prompts and stat blocks is 384 px wide from the tablet on. A new prompt folds an opened stat block, closes the map's tool popovers, and on a phone (and an upright tablet where the cards would lie on it) shrinks the open panel to its head; a press on that head opens it again.
- An upright phone keeps the video player whole above the cards, however many wait.

### Added (spells on the new sheet, Metamagic in the cast menu)
- The new sheet's Spells tab adds and removes spells. The cast menu, on the live sheet too, has Metamagic over its levels instead of a second step, also with a single level, with the same options, costs and limits. It is a compact menu on every screen; adding a spell is a sheet from below on a phone, as is every library picker.

### Internal (the old Dice and Chat panels)
- The old Dice and Chat panels, their saved rolls window and their tests are deleted; the tests of the Log tab hold what they checked. The dev page `/dev/rail-dice` is gone and `/dev/log` shows the play page's roll log only.

### Fixed (chat and doors)
- A whisper typed with `/w` after a line break shows who will get it before it is sent.
- "Lock Door" is no longer red: it deletes nothing.

### Fixed (menus)
- A menu row that deletes something is red with a mouse too, as it is on touch.

### Added (creature descriptions)
- A creature has a description: the book import keeps the prose beside a stat block instead of leaving it out, and importing a file again adds it to creatures that have none. The GM edits it in the creature library and on a placed token, which shows its library creature's unless one is typed there. Players are never sent it.

### Changed (the rest window)

- A short or long rest asks in a new window: what comes back and what ends, each with what it was and what it becomes.

### Changed (row titles)
- Row titles are semibold everywhere (the dice log keeps bold), the hairline between two parts of a second line is as tall as the capitals with 8 px on each side, and a character without a picture has a player's ring in the party overview.

### Fixed (secret rolls)

- A roll the server refuses (too many in a row, a mistyped formula) no longer switches "Secret Roll" off, so the next one does not go out open.

### Fixed (spell areas)
- A concentration area placed just as an older save of the caster's sheet was still being sent out is no longer removed from the map.

### Changed (the sketches' lilac, dialog heads, switches)
- The default theme's lilac fill is a shade lighter (186 175 230) with night-blue words on it. Other themes and saved colours are unchanged.
- Dialogs: a line under the head, 16 px of padding at every width, buttons with 14 px words with a mouse and 16 on touch.
- Panel heads: the line under the title wraps instead of being cut, and the buttons at the right are 44 px, 4 px apart.
- A group head whose name wraps has its hairlines on the middle of the whole head.
- A dialog opened with a mouse or finger shows no focus ring on its close button; with the keyboard it does.
- The letter discs of members are plain, the four revival spells have their own symbols, and the "Copy scene" window has the same corners and edge as the others, also with forced colours.

### Internal (the base of the new character sheet)
- The model and the row of the new sheet are built and tested; nothing in the app shows them yet.
- The new sheet at 0 hit points and with a long name (dev page `/dev/sheet`): the head shrinks and says Dying, Stable or Dead, a death save that waits for Accept locks a second one, viewers get no menu.

### Changed (rings and discs)
- Creatures show a lighter ring on a near black disc, on the map, in rows, cards and dialogs. Spells, items and features stand on a clear disc with a thin ring; the violet gradient is gone.

### Changed (the table's frame on a computer and an iPad)
- The map runs to every edge of the screen. The title and the buttons sit in two cards at the top; the tabs, the panel, the map's tools and an opened stat block float over the map as cards of one kind, the tabs are only as tall as their entries, and the tools are a little larger for a mouse. On an upright iPad the panel rises from below as a sheet, at most 480 px wide.
- Opening or closing a panel no longer moves or resizes the map. Fit map, zooming and stepping to a token use the part of the map that is not covered.
- A token dragged with the mouse across one of these cards stays in your hand; dropped on a card it goes back.
- On an upright iPad the sheet opens as tall as it is drawn; a height you set yourself is kept. In a narrow window the campaign name shortens first, so the top cards never run into each other.
- A token released outside the window or over something lying on the map goes back to its square.
- The panel is 384 px wide on every screen, and dialogs have the same corners as the cards.
- Phones too: the same cards, with the tabs in a card at the foot. The panel is a sheet from below that opens with the map still in sight and pulls up to the top cards; the browser's Back closes it. A card that waits for an answer keeps its title and buttons in sight, only its rows scroll.
- On a narrow iPad the sheet no longer covers the map's tools, and a lost connection leaves the campaign name its room.
- The panel is 384 px wide on every screen, and dialogs have the same corners as the cards. Phones look as before.
- Cards, menus and notes over the map are no longer see-through: what lies under them no longer shows through their text. Rolled dice show over the cards.

### Changed (since when something is shown)
- The app keeps since when each player sees a picture, a document or a shared lore note, and a player's lists are ordered by it, newest first. A new name, folder or text does not move an entry. What was shown before this update has no date and stands last.

### Added (the head of the new sheet and stat block)
- One set of head parts for characters and creatures (name, hit points, facts, abilities and saves, the turn line, tabs, the shrunk head) on the dev page `/dev/sheet-head`. Nothing in the app shows it yet.

### Fixed (the slot level menu)
- In the Cast and Add menus "level", the dice and "left" stand under each other in every row; on a narrow phone a long pact count wraps instead of running off the screen.

### Added (Mindless Rage and Sacred Weapon)
- While **Rage** is among a character's active effects, a berserker with Mindless Rage can't be charmed or frightened. A paladin of the Oath of Devotion (3rd level) who adds **Sacred Weapon** to the active effects gets the Charisma modifier (at least +1) on weapon attack rolls until it ends. At 0 hit points or unconscious neither counts, nor does Rage's resistance.

### Fixed (a higher slot rolls every damage of a spell)
- Flame Strike and Ice Storm cast with a higher slot, and Ice Storm with Overchannel, roll both damage types as one roll, not only the first one.

### Internal (one log for rolls, fights and messages)
- The new log's rolls, combat events and messages are read, kept and sent in one place, live and from the history.

### Internal (the Handouts panel)
- One panel for pictures, documents and lore is built and tested; it is not yet at the table, where the two old panels stay as they are.
- A lore note opened from that panel names no folder to a player or spectator.

### Changed (documents update by themselves)
- The Documents tab reads its list again when the DM shows, hides or moves a document, without closing and opening it.

### Changed (titles)
- Every dialog, panel, prompt and card title is set in the text face, full ink, 20 px, with a muted second line under it; the small type beside titles, in the chat and in section heads is 14 px.

### Changed (group heads)
- A group inside a card or dialog has one head everywhere: a line, the word, a line, with its symbol, count or note beside the word; 28 px above it and 16 px to its first row, and no other line between groups. Menus keep their plain heads.

### Changed (the map above an open dock)
- With the dock open, Fit map, zooming by button or key, stepping to a token and the selected token's action bar use the part of the map above the dock.
- Zooming out never zooms in after the dock is closed, and a dragged DM tools card goes back to where it was dropped once the dock no longer pushes it away.

### Internal (who sees a document)
- The server can show a campaign's document to some players by name, not only to everyone or nobody. A player's list, the file and the pictures in it follow, and the DM and the players concerned are told when it changes. Nothing in the app sets it yet.
- A document hidden at one table no longer drops out of the asset list of its own campaign's players.

### Fixed (combat entries and hit points)
- Damage, healing and effects of a combat entry land exactly once, also when the server stops in between or Apply is pressed twice. Where a part could not be stored, Apply does only the rest.
- A hit point maximum raised by an effect the DM hides is told to the DM alone: players read the maximum and the current hit points without it, on the roster, the token bars, the sheet and in healing. The roster now counts a raised maximum (Aid) from the start.
- The damage of an applied combat entry is told to players as the hit points they are shown say it, live, after a reload and in the log. The DM reads the full amount.
- A character that leaves its campaign, or a copy of it, no longer keeps hit points above its own maximum.
- A concentration save for damage above 0 hit points, on a character whose hit points the players are shown lower, tells its DC and damage to the DM alone. The player still rolls it, and reads whether it held.
- A player who types the current hit points they are shown at the table no longer lowers the stored ones.

### Internal (the new log)
- The new log's rows as plain data, made from the combat events and rolls each viewer is sent.
- The new log's rows, boxes, heads and opened details as components, to be seen on a dev page.
- The new log's list with messages, whispers, system and round lines, "Load more" and "Newest", on the dev page `/dev/log/stream`. It follows new entries only for a reader at the end and keeps the place of one who scrolled up.
- `GET /api/campaigns/:id/log`: rolls, combat events and chat messages in one paged stream, each as the reader may see it, past fights included. A creature shown to a player later stays masked in the dice history of what it did before.
- A combat event keeps what each member was sent of it. The log, the dice history and a reload read a past event as it was told then, also after a scene change, a deleted or handed on token or a changed role. Events from before are shown as until now.

### Fixed (long rest and a raised maximum)
- A long rest at the table fills the hit points to the maximum the server knows: an effect that raises it (Aid), also one the DM hides, no longer leaves the character short.

### Changed (dice)
- One set of dice everywhere (dicefont by Franco Ponticelli, CC BY 3.0), and a dice term reads the same in rows, buttons and details: count and modifier bold, the die quieter, the damage symbol right behind the dice it belongs to.
- A dice term now matches its design exactly: wider numbers, symbols of 20 px in a roll headline, damage rows and level choices, quieter plus signs, and level choices 44 px high with a mouse too. Spell rows and "Can be added" rows write the symbol behind the dice as well. A spell whose dice are alternatives or come at different times (Spirit Guardians, Prismatic Spray, Wall of Thorns) no longer reads as a sum: "+" stands only where they land together (Flame Strike, Ice Storm, Meteor Swarm).

### Changed (one line colour)
- Every line between rows, groups and heads, and every card frame, has the same colour in each theme; dialogs, menus and floating cards have their own edge.

### Changed (what a spell's ring says)
- The ring round a spell, an effect or a condition says what it does: green helps or heals, red harms or hinders, grey neither (concentration keeps its lilac), in place of the school's and the rarity's colour (school and rarity stay as words and pills). Eight more spells have a symbol of their own, and a token without picture or symbol shows the first letter of its name instead of a figure.

### Changed (the dark look, first step)
- The default theme's page, cards, fields and wells are a shade lighter, row hairlines are clearer on dark themes, the symbol on a round disc is white on a dark theme, and every theme has colour tokens for the ring of what helps, harms or neither.

### Changed (what the table's combat entries tell players)
- A combat entry says why a save failed or a hit was critical without the dice (a condition such as Paralyzed), and that a creature is down once its damage is applied. A condition only the DM sees is named to the DM alone.
- What a creature casts follows the creature: a spell of one a player does not see is not named to them, and the slot level of a creature's spell shows with the target numbers. A player character's always shows.
- An automatic critical hit counts where the server finds the condition and the distance as well. One it does not find is kept in the entry's data as not confirmed, for the DM's client alone. Nothing shows it yet, a later card will.
- A creature's type symbol, worked out from its stat block, is the DM's and its controller's. A symbol the DM chose shows to everyone.
- The level a creature's spell was cast at shows with the target numbers on its effects too (which of two castings of one spell counts is the same for everyone), and an unseen creature's cast reads as the attack or the save it asks for.
- A save an effect asks for each turn names its DC to the player only with the target numbers.
- A reaction card names the attacker and its spell to the DM even where the player does not see it.
- The check of Dispel Magic names its DC only to who is told the spell's level, and to the DM in a line of their own. Healing and damage entered on a sheet at the table are worked out by the server, against the hit point maximum it knows.
- The server also resolves healing, a spell that only leaves an effect (Bless) and a cast that does neither (Misty Step) as combat entries, with the healing rolled once for all targets. No screen asks for them yet.
- An attack can stop between the hit and its damage, so extra dice and spell slots are chosen once the hit is known: Shield comes before the damage, Uncanny Dodge after it, and the DM can roll the plain damage. No screen asks for it yet.

### Changed (extra dice and spell slots under a weapon)
- Divine Smite and its like take the spell slot when the damage is rolled, not when Add is pressed: the level is picked from the cast menu, +1d8 per level above the 1st and against undead and fiends, "Suggest" asks first and "Manual" spends nothing. With no slot left the row says so. Against a creature the app does not know as undead or fiend the menu has a switch for that die. A refused damage roll keeps what was picked, also over a look at another tab, the row says "Slot already spent" where it was, and the retry costs no second one. A once-per-turn die (Sneak Attack, Divine Strike) says "Used this turn" for that turn, also after a reload, and has a Reset; Divine Strike and Foe Slayer are offered on your own turn only. A spell's symbol and ring are the same under the weapon, in Active Effects and on the Spells tab. A GM's recast over a hidden effect stays hidden, its chat line going to the DMs only, a hidden Reckless Attack cannot be switched on a second time, and Spiritual Weapon offers its critical damage on a 20. Divine Favor wears the radiant sun everywhere, and the slot window names the dice a slot adds.

### Changed (Spells tab)
- The 5E sheet's Spells tab: save DC, attack, spellcasting ability and the prepared count are four tiles of one height; each level's head shows its slots as gems that can be spent and given back, and a level without a spell keeps its head with the slots and says so underneath. Spells are the shared list rows, in two columns on a wide sheet (read down the left column first), with time, range, save or attack and damage or healing on one line. The slot bar above the tab is gone on Spells and stays on Overview.
- Casting a spell: where there is a choice (another level with a free slot, or a ritual) Cast opens a menu at the button, one row per level with what the spell does there, and one tap casts it. A higher slot is never spent without that tap. With one level of its own the button casts at once (a spell that is not prepared opens the menu first, which says so), and without a free slot it is off and says why. What still needs an answer (Metamagic, Overchannel, a question of the automation) is asked in a small window after the level. Careful, Empowered, Heightened and Twinned Spell are not offered there until a cast can pick its targets: they would only spend sorcery points.

### Fixed (healing rolls, Hit Dice, prompts, the closed roll log, initiative)
- A healing roll from the sheet is rolled again; the server refused it and the spell slot was spent without a roll.
- A Hit Die spent from the sheet of a player's companion is a public roll, named only to who may know it; only the DM's roll from a sheet not everybody reads stays secret. A Song of Rest die names its bard only where everybody reads that sheet. The practice campaign's dice log and the MCP's `roll_dice` know healing rolls.
- Several prompts at once no longer run off the screen: the stack scrolls and stays at the newest.
- The closed roll log on a sheet names whose the newest roll is when it is not the sheet's own.
- Enter in the initiative list sets the value; the field no longer opens again empty and deletes it.

### Added (the GM's buttons on a creature's stat block card)
- What a creature can use stands among the roll buttons of its entry: Recharge entries (Fire Breath) with "Use", once spent with the d6 roll and "Ready"; "X/Day" entries and Legendary Resistance with "Use 2 of 3" and "Give back"; legendary actions with "Use" (or "Use 2 actions") and the number left beside the heading; the Multiattack with one button for each attack.
- A used-up entry reads "Spent", and a recharge roll that failed stays with it ("Rolled 3, still spent.").
- A long rest gives everything back; a new fight gives every creature its legendary actions back.
- All of it is the GM's alone, and a second GM window follows; two windows that count at once both count.
- A copied map or a scene template starts with fresh creatures.
- Two "X/Day" entries that differ only in brackets ("Smite (Fire)" and "Smite (Cold)") count apart.

### Added (the DM sets off a trigger and casts Knock)
- A tapped trigger's card has **Set off trigger** for the DM. A creature selected before the tap, or with the card open, is the one that set it off. The card closes once it has gone off, and the card to resolve says who set it off instead of who walked in.
- A door that is locked, or shut and held by an Arcane Lock, has **Knock** in the DM's door menu. A notice says what it did, or why it did not.

### Added (bonus Dash, Stabilize and Revive)
- With Cunning Action, Dash, Disengage and Hide can be taken as a bonus action (their "Use" opens "Action" or "Bonus action", on the turn card and for Dash on the token card); with Ki, Dash and Disengage for 1 ki (Step of the Wind), spent only on your own turn. A second Dash in a turn is possible, and taking one back takes the last one only, with the slot and the ki it cost; a tap on the used Bonus action field takes back the Dash or Disengage that used it (once you have moved with it, the tap only frees the field). A Disengage cannot be taken back once you have moved with it.
- The Death Saves block has "Stabilize" while the character is dying and "Revive" when dead, with Revivify, Raise Dead, Resurrection and True Resurrection and what each gives back and takes. Owner and GM only; running it twice changes nothing. Both write a line to the log, and a creature brought back keeps no more hit points than its exhaustion allows.

### Added (the beasts a druid may become)
- On the sheet, "Use" at the Wild Shape feature lists the beasts the druid may become now, with the level's limit, challenge rating, size and speeds, and a press takes the shape; the sheet then shows the form and ends it with "Revert". While in a form, every change of hit points on the sheet reaches the form first. For the character's player and the DM, at a joined table.
- The server lists the beasts a character's Wild Shape allows now (`character.form.options`): for its player and the DM only, five facts each. The campaign's own creatures are in the DM's list alone, and a player can no longer start a form with one by its id.
- Wild Shape does not start at 0 hit points or while a condition incapacitates the druid, and ends by itself when the druid falls unconscious. Polymorph lasts. A druid dead of exhaustion (level 6) takes no form, and a running Wild Shape ends.
- A form ends when its character leaves the campaign: when the campaign is deleted, or the member leaves or is removed. One an older version left on a character without a campaign ends when the character joins one. A sheet outside a campaign is never locked by a form, and "Revert" stays on the sheet when the form's page cannot be read.
- In a form, initiative is the form's Dexterity plus what stays with the character (features, a set other bonus, effects), on the sheet and as the server rolls it. A total stored for the character's own shape no longer counts while the form lasts.
- In a form, healing and damage from the sheet are sent only while the table is connected: otherwise a hint says so and nothing is spent. `character.hp.update` answers a callback where one is sent. When the answer is lost, the healing or damage is not offered again and a hint says to check the sheet.
- The list of beasts and the form's page show a player only pictures they may open without a token on the map.

### Added (feature pools on the sheet)
- Ki, sorcery points and Lay on Hands are spent and given back at their feature's row (Lay on Hands by amount, said in the chat). Ki shows one counter, the pool; Font of Magic and Sorcery Points count their common pool once. A "Slots" menu at that row turns points into a spell slot and a slot into points, and "Give" at Bardic Inspiration hands the die to a party member.
- A creature holds one Bardic Inspiration die at a time: a second one is refused before a use is spent. The holder or the GM can remove a given die unrolled in the roll menu (`POST /api/characters/:id/granted-dice/spend` with `drop: true`), also with conditions on rolls set to manual, and a rest clears the dice of Bardic Inspiration, Guidance and Resistance.
- A die given by a creature names its giver only where every member of the campaign may read the giver's sheet, else it is from "Unknown creature".
- The dialog behind "Give" says which die it gives, for how long and how many uses are left, and who already holds an inspiration die (`inspirationDie` on the campaign's character roster, for those who may read the sheet). The "Slots" menu lists only the slot levels the character has.
- A select's menu opens at full height where the screen has room; one that has to scroll ends under a whole row and fades where there is more.

### Added (what items do, from the sheet)
- A Spell Scroll of a campaign character ("Spell Scroll (Fireball)" or "Scroll of Fireball") is read by the server ("Read"): class list, ability check above the highest spell slot, and what became of the scroll are told in a dialog. The check of a sheet not everybody reads is logged for the DM only. "Use" no longer takes it away without them; without a campaign it stays "Use", the check up to the table.
- Wands and staffs that cast spells have a "Cast" row for each spell, with its level and charges. Spells a wand's own die already casts keep the die; beside "Cast" rows the plain "Use" is gone.
- The dialog after "Read" and "Cast" shows the spell, its level, save DC or attack bonus, and the spell's damage or healing die, rolled into the log.
- A spell without a symbol of its own shows in the dice log and the cast dialog the same symbol as its row, not a wand.
- Ammunition has "Spend" (by hand) and, at a table, "Recover" after the fight (half of what was spent).

### Fixed (an ended effect ends its concentration)
- When the last effect of a concentration spell ends, the caster's concentration on it ends too, and damage asks for no more saves, where the effect is the whole spell (Bless, Hold Person). It stays while another creature or an area still has the spell, and for a spell that goes on without a creature in it (Web, Entangle, Hunter's Mark, Branding Smite, Faerie Fire, Mislead, Pass without Trace) or that the SRD effects do not hold by concentration (Heat Metal, Eyebite). A spell's full duration, Dispel Magic and a long rest end it for every spell.

### Added (what a roll belongs to)
- A roll keeps what it belongs to, for the dice log to come: damage from the sheet, the roll menu, the inventory and a creature's card names the attack it follows, an attack says whether it is a critical hit (from 19 with Improved Critical), and a roll in a running fight carries the round, whose turn it is and the token that rolled. Players are told a turn as the turn order names it to them, never a hidden creature's. Older rolls and older clients keep working.
- The dice log says a die that was rolled again and why ("Lucky: 1 → 14"), which only the stored roll knew.

### Fixed (names of creatures in rolls and the chat)
- A roll from an NPC's sheet names the creature to the players only as its token does, whatever the roll spends (a foretold d20, an extra d20, a reroll, a granted die), wherever the sheet was opened and whether the DM or the player of an NPC companion rolls, and no longer tells them the names of its features. The dice log says the same after a reload. Where the creature has a token that no player sees, also on a map being prepared, the DM's rolls are secret unless the DM says otherwise (the player of an NPC companion still sees them); with no token anywhere they stay public, as "Unknown creature".
- What an NPC's sheet says in the chat (a cast, an item used) goes where its rolls go: to the players who see the creature, under its token's name, and to the DM alone for a hidden token, on a map being prepared or with secret rolls. With no token anywhere everyone reads it, as "Unknown creature". A player's own character is named as before, and so is a sheet of the DM's that was never marked as an NPC and has no token.

### Fixed (extra dice on attacks)
- A critical hit also doubles the dice put on the damage roll from "Can be added" (Sneak Attack, Divine Smite); flat bonuses stay as they are.
- With Improved Critical (or Superior Critical), a 19 (or 18) on a weapon attack is a critical hit: the sheet offers the critical damage, as for a 20. A spell attack still needs a 20, on the sheet and in the combat log.
- Rage's bonus is offered only on a melee attack made with Strength, Divine Strike's die is radiant, and a feature named like "Sneak Attack (2d6)" follows the Sneak Attack rule and keeps the damage type symbols in the log.
- Bless and Bane dice are rolled with attacks from the sheet and the roll picker, spell attacks included; a GM-only effect stays out of an open roll, which the attack's roll menu says, and a natural 20 still counts with them.
- A rider switched off by hand on an attack is on again at the next cast of its spell, and Spiritual Weapon no longer gets Dueling's +2 damage.

### Fixed (small numbers of the 5E rules)
- Bonus dice of effects (Bless, Bane) are rolled with saving throws, ability checks and skills from the sheet and the roll picker, and with the concentration save, which also counts the table's other effects on the character. The roll picker reads the effects the table put on the character too, whoever cast them.
- Effects only the DM sees stay out of every roll the players read (dice, bonus, advantage). A hidden Hunter's Mark keeps its row under the weapon, its switch off. The sheet's roll menu tells the DM where one was left out. Secret rolls count them.
- A spell entered on the sheet by hand with its numbers and running on the table at once (Bless) counts once: in rolls, the Armor Class and the hit point maximum, in a form (Wild Shape, Polymorph) too.
- Death saves count the table's bonuses to every saving throw (Aura of Protection, Bless) and roll with disadvantage from exhaustion 3 or advantage (Beacon of Hope), where conditions on rolls are automatic. A d20 typed in by hand takes the fixed bonuses only.
- The checks of Grapple and Shove roll with the advantage, disadvantage and bonus dice that apply to each side (conditions, effects, exhaustion, a heavy load), where conditions on rolls are automatic.
- Saves the server rolls count what they are against: Gnome Cunning on a spell, Dwarven Resilience on poison, Fey Ancestry on a charm, Brave on fear.
- Evasion counts: a rogue or monk of level 7, or a creature with the trait, takes nothing on a passed Dexterity save for half damage and half on a failed one.
- The reroll rules of a 5E sheet's features count for rolls from the sheet and the play page at a table, from a roll picker on a token, and for what the server rolls for the character: Halfling Lucky on every d20 test (death saves, concentration and the saves against spells, zones and turn effects included), Great Weapon Fighting on a two-handed melee weapon's own dice. With advantage or disadvantage Lucky rolls one of the two dice again, as the rules say.

### Added (a cast puts its effect in force)
- Casting a spell that only ever works on its caster (Divine Favor, Hunter's Mark, Branding Smite, False Life, Blink, Time Stop, Blur, Mislead, Spiritual Weapon, Delayed Blast Fireball) from the sheet starts its effect: under each weapon "Cast" becomes the running effect's switch, Hunter's Mark marks the creature selected on the map or offers "Mark" once one is. With Effects set to manual nothing starts by itself, with suggest the cast window asks first, and without a joined table a line says that no effect is applied.
- Hunter's Mark cast at a creature the player cannot see starts without a mark, and a mark on a creature that is out of the player's sight reads "Marked.".
- Dice that add to weapon attacks (Divine Favor, Hunter's Mark) no longer add to an attack a spell gives (Spiritual Weapon), which is a spell attack.
- A spell cast again within five seconds at another level counts, where it was taken for the first cast sent twice.
- The rows under "Can be added" keep their place and height when a spell starts running.

### Changed (class and species with their symbols)
- 5E sheet head: species and each class stand as their own parts, each behind its symbol, with a short hairline between them instead of the comma ("Human | Paladin 5"). Screen readers hear the sentence as before.
- Features & traits: the group heads show the symbol of their class, species, background or feats, and a class's level stands beside its name. The four SRD subraces (High Elf, Hill Dwarf, Lightfoot Halfling, Rock Gnome) show their species' symbol.

### Fixed (rules numbers on the sheet and in the Library)
- A long rest ends the temporary hit points a character holds (before what its features give as the rest ends).
- A dwarf in heavy armor keeps its speed without the Strength the armor asks for.
- A Potion of Healing (and the greater, superior and supreme ones) given or taken from the Library has its roll, so drinking it heals.
- Haste, Heroes' Feast, Irresistible Dance, Beacon of Hope and Gaseous Form no longer ask for a saving throw they only give advantage or disadvantage on. Importing the SRD spells again corrects the stored ones.
- Passive Perception, Investigation and Insight go up by 5 with advantage and down by 5 with disadvantage (conditions, exhaustion, features), on the sheet and in the GM's character overview. A campaign that keeps conditions on rolls by hand keeps the plain score.
- Adding or taking back an option of a class choice (Favored Enemy and the like) keeps what was typed into the feature's entry.
- A prone creature crawls: each foot of its movement costs 2 feet, as climbing or swimming without the speed does.
- Casting with a higher spell slot no longer rolls damage for spells whose damage is no part of casting them (Dimension Door, Bestow Curse, Geas and the like) or comes after it (Flame Blade, Faithful Hound, Phantasmal Killer).
- Wall of Fire and Wall of Ice roll their extra damage in a higher slot. Importing the SRD spells again corrects the stored ones.

### Changed (a smite's symbol)
- Smites have a symbol of their own, a winged sword: Divine Smite instead of the class helmet among the features and in each weapon's "Can be added" block, Improved Divine Smite with two chevrons, Branding Smite with a star, and any other spell whose name ends in "Smite" with the sign of its first damage type. Beside a word the sword stands plain, apart from the chevrons.

### Changed (continuous integration)
- The same checks in less time: a new push cancels a pull request's older run, coverage is collected on pushes only, the backend tests are transpiled without a second type check, and the frontend's tests run in two shards beside its other checks.

### Fixed (LIVE 2 review)
- Dragging where a Flaming Sphere or Moonbeam goes no longer runs into "Too many areas moved at once".
- Erasing one of several areas of one spell (a Dancing Light, one line of a wall) keeps the concentration and the others; erasing the last one ends it. A Wall of Fire line takes its own burning side with it.
- A favored enemy or similar pick typed in a second entry of the same feature can be taken back and stays open.
- A drag through a locked door a player cannot see is refused without saying that there is a door.
- A token dragged round a locked door through an open way is no longer refused as walking through it. Points off the map do not count as a way round.
- A creature smaller than a square is no longer hit by an area that only borders it.
- A druid of level 20 (Archdruid) takes Wild Shape any number of times.
- Dueling no longer adds its +2 to an unarmed strike.
- A Fighting Style, invocation, Pact Boon or similar option a sheet already lists as a feature counts as picked, so it cannot be taken a second time.
- Security: `mysql2`, which the `prisma` command line tool brings along (Mistwarden itself uses PostgreSQL only), is pinned to 3.26.1 (GHSA-f763-mv98-7rv9).

### Changed (calculation look B)
- Attacks: every attack starts with its weapon's symbol in the ring the Inventory shows it with, and each fact under the name (melee or ranged, reach or range, every weapon property) and a "Two-handed" damage line has a symbol of its own.
- Casting: the window under a spell ends with Cancel and Cast side by side, the row's Cast button steps aside while it is open, its questions and the Spend charges question end the same way, and Escape cancels.
- Attacks: a spell that adds damage dice and is not running (Divine Favor, Hunter's Mark) has "Cast" in the weapon's "Can be added" block, which opens the Spells tab's cast window right there: slot or ritual, casting options, the questions the rules ask. One window at a time, no jump to the other tab. A slot spent elsewhere meanwhile no longer stays chosen. Divine Smite and Improved Divine Smite say their damage type (radiant). While the window is open, the button that finishes the cast is filled.
- Attacks: "Can be added" is one block under each weapon, closed or opened, a row of its own for every extra that can come on top of the damage (symbol, name, damage type, dice, one key fact). A running spell's rider (Divine Favor, Hunter's Mark) keeps its switch; a feature (Sneak Attack, Divine Smite) has Add, which puts its dice on the weapon's next damage roll, and Undo until then. Nothing appears twice (the "Riders" block and the Hunter's Mark entry in the old line are gone). Divine Smite and Improved Divine Smite stand only under melee weapon attacks, and dice that were added leave the roll a damage roll with its types. The last line of parts keeps 12 px of ink to the next hairline, symbols included.
- Attacks on the sheet and on a form's page: an arrow at the weapon's name opens how each roll is worked out, as parts on one line (ability, proficiency or "Not proficient", the weapon's own bonus, other bonuses, dice from effects such as Bless); damage starts with its type and die. What is open stays open while the sheet is on. "Can be added" is a row of its own per weapon. The calculator button and the text box are gone from the attacks; "Make manual" moved into Edit as "Own values" under Attacks & Spellcasting. On hover, abilities, saves, skills and initiative show the same parts in a styled tip (touch keeps the press-and-hold roll menu).
- A ranged weapon (bow, crossbow, sling, blowgun) shows a bow instead of a sword in its ring wherever the item is listed. An attack says its range once, with the unit ("Range 150/600 ft", a thrown weapon "thrown 20/60 ft", on the print sheet too), and no longer says "(equipped item)" behind the name. The properties Ammunition and Two-handed have new symbols.
- The save buttons under the abilities no longer spill out on middle widths: six columns start only where they fit, the buttons drop the shield, the cube shows wherever the button holds it, and two rows stand further apart.

### Changed (a character in a form: the stat block is the sheet)
- The 5E sheet of a character in a Wild Shape or Polymorph opens on the form: its picture and name, its hit points with the character's own in a quiet line, its stat block at the sheet's width. Saves, skills and attacks are the sheet's own parts and roll like them, with the values the rules work out (the better of the druid's and the beast's). The character's own sheet is one tap beside it and says once, at the Equipment and the Spells, what is out of use. Shown on the dev page `/dev/transform`; no sheet in the app passes a form yet.
- Form sheet: on the character's own page the attacks and the worn and held items rest in the muted ink whatever the Equipment slots rule says. The note on Standard actions stands under the group's head, one sentence with its rule link. Opportunity Attack reads "Use Bite or Claws when a creature you can see leaves your reach."
- The sheet's head has one button group with Notes in it: the last row fills the width, and one or two buttons alone stand at the right edge.
- The switch between form and character stands over the head and never moves; both heads name the form's source and time left with Revert beside it. The form's page lists all skills, names the spell held, and shows its initiative. On the character's own page the numbers the form replaces are greyed; own attacks and casting say they are out of use, and where the campaign's Equipment slots rule is on Auto their buttons are off (Beast Spells keeps casting in a Wild Shape).
- An attack's roll to hit and its damage stand side by side on the 5E sheet.
- Running text on the 5E sheet and in the form's stat block runs to the edge of its column again (the lines were broken 80 px early by `text-wrap: pretty`).
- The form's page names the scores that stay the character's (Wild Shape), shows the character's conditions and active effects in the sheet's own blocks, and counts the effects on the character in its Armor Class (Shield of Faith). Senses and Type under the tile row start where a tile does.
- On the character's own page the sentence under the abilities says what rests until Revert, and the skills of the form's abilities rest with them (grey, not rollable where the Equipment slots rule is Auto). Casting has a rule of its own, `castInForm` (default refused, SRD 5.1; Beast Spells casts anyway), apart from the Equipment slots rule: the sheet takes it as a prop until the server sends it.

- Form sheet, round 9: every section of the form's page has the sheet's one head (All skills, Traits, Conditions and the rest), and Standard actions is a section on both pages. On the character's own page the worn and held items rest in the Inventory too; the group heads under Equipment keep their colour. An attack's properties start with a capital ("Finesse, light.") and its dice read "1d6 + 3". Proficiencies & senses is a calm list on the sheet and in the form's facts: Senses with a symbol before each passive score and distance, Languages, Armor, Weapons and Tools with their symbols, Conditions with their state symbols and a tooltip; Skills is left out where All skills stands on the page. A creature's resistances, vulnerabilities and immunities carry the damage-type symbols, and the spellcasting ability in the Spells head is the ability symbol with its short name.
- Form sheet, round 11: the form's page lists its values (Armor Class, Speed, Initiative, Senses, Type) beside a hit point box that fills its height with a larger figure and bar; the abilities the form gives are marked in the palette's teal (their cells on a quiet tint; all six in a Polymorph, STR, DEX and CON in a Wild Shape), with one sentence under them naming the form and the character. The own page says "While you are a Black Bear, its AC, Speed, Initiative, STR, DEX and CON count." The "Click to roll. Right-click or long-press" line is gone from every 5E sheet (the menu and the tooltips stay). Tab row to sheet is 24 px of air with and without the spell slot strip, and the form's Conditions row has no label of its own.
- Sheet, round 10: Exhaustion is a fact row of its own (its symbol, the level, 0 muted) on the normal sheet and in a form's Conditions section; the Conditions head takes the condition symbol. A fact row with a 14 px symbol keeps its 12 px of air to the symbol's top and bottom. Standard actions out of a fight are inline parts with the turn card's symbols (the rows' gist as tooltip), and the sentence under Reactions names action, bonus and reaction with theirs. The slot strip under the tabs stands 40 px above the next head. The condition symbol's ink sits on the middle of the capitals. Dev sample data carry item weights and kinds.

### Fixed (the same spell does not stack)
- The same spell cast again by the same caster takes the place of its effect on the target, instead of a second one that counted too (Longstrider twice gave +20 feet). From two casters both stay on the target and the one cast with the higher slot counts (SRD 5.1, Combining Magical Effects). Features, items and changes with no duration still add up.

### Fixed (5E sheet)
- Safari no longer leaves an empty stretch under a short sheet with skills in two columns.

### Added (the terms of a worked-out value know what they are)
- A breakdown's terms carry a `kind` (ability, proficiency, expertise, skill, save, die, damage type, AC, HP, speed, distance, spell, item, effect, condition) and a `key`, filled where the terms are made (skills, saves, initiative, spell DC and attack, Armor Class, attacks, effect bonuses), in both copies of the rules files. New `ui/TermParts` draws terms as inline parts with their symbols (the ability's short name, the proficiency, skill and save symbols, a condition's pictogram) and keeps today's sentence as its accessible name. No number changes and nothing on screen uses it yet.
- Names of magic bonuses: a magic weapon's bonus is the term "Magic weapon" (not "Longsword +1 +1"), magic armor and a shield's "Magic armor" and "Magic shield" after the item's own name without its bonus ("Chain Mail", not "Chain Mail +1 (magic)"), in both copies of the rules files. Proficiency is `circle-check-big` and Expertise `check-check` wherever the parts draw them (the Medal was not the owner's choice), the vital tile reads the same constant. `TermParts` can stand centred under a figure (`center`): no part starts a line with a hairline.
- A roll entry's second line stands 12 px of ink below the formula's baseline and ends on its last baseline, in the roll menu, the Actions rows and the spell panels alike (it stood 4 px under a line of parts and about 10 under a plain word); the Actions rows' damage type line is inline, so it trims with the rest. The spell panel's Save / DC facts follow the same two lines. `AbilityWord` can take the size of the line it stands in, so a 12 px line of parts keeps one baseline.
- Parts with symbols where the app shows a calculation: the Spell save DC and Spell attack tiles, the Armor Class and Speed box (with its Done button) and the roll menus of skills, saves, ability checks and Initiative draw the terms as parts. An item stands with its library symbol (armor, shield, weapon, ring, wondrous item), a class feature with its class symbol, a spell or effect with its state symbol. The base has no plus ("Scale mail 14", "Base 8"). What a feature says that the dice do not count ("at least 10: Reliable Talent", "Advantage against being frightened: Brave") is a part with the feature's symbol, not a sentence. Words that have no symbol (Base, Other, Spellcasting ability) are the one list `NO_SYMBOL`; a test goes over the terms of one full sheet (armor, weapons, skills, saves, spell numbers, features) and fails when one has neither a symbol nor a place on that list. A table effect with no known state symbol still shows as a word.
- Sneak Attack needs a finesse or a ranged weapon (SRD 5.1): `canSneakAttack` reads the attack's own properties and range, and the d20 roll menu no longer says "Applies: Sneak Attack" for a longsword or a quarterstaff (both copies of the rules files). The spell list's filter (All, Ritual, Concentration) gives each word the same air on a phone: under 26 rem its columns are as wide as their longest word and share the rest, from 26 rem they are equal thirds (six filters from 50 rem). The two Done buttons of the hit points and the Armor Class / Speed bar have a 44 px tap area at every pointer.

### Added (Squares that are hit)
- Display on this device › Show on map has a fifth switch, "Squares that are hit", off at first, for players too. On, every spell area, aura, feature and monster's breath lights the squares (hexes) it counts, by the campaign's rules for who is in an area (an aura by its own), under one connected outline above its effect, also while the shape is being aimed or moved; dark on a light map picture, light on a dark one. Off, the shape is drawn alone: a Flaming Sphere's 3 x 3 square (the squares its turn end reaches) is no longer drawn as an outline of its own, with the switch on those squares are lit like the others. The squares are worked out once per area and change, not per frame. A dev page shows it: `/dev/area-hits`. On a light map the line and tint of the lit squares are darker, so pale effects such as lightning or radiant read clearly there, and a map picture with transparent parts is no longer taken for a dark one. An aura being aimed lights the squares by its own rule.

### Changed (one head for every sheet section)
- Every section of the character sheet (All skills, Actions, Standard actions, Reactions, Features & traits, Proficiencies & senses, Active effects, Equipment, Inventory, Spells) has the same head: a symbol in the accent, the title in bold, and one accent line across the column. Standard actions is a section of its own, also in a fight. Groups inside a section (the origins of the features, Spellcasting, the spell levels) are sub-headers without a line, separated by the group break. The old `SHEET_TITLE` serif head stays as an alias in the new face.

### Changed (buttons and fields on light themes)
- Buttons, fields and segment tracks have a visible fill on light themes, and a button that is off is easier to read on every theme.

### Changed (hit points in the Party tab's roster)
- A roster row shows the hit points as a figure, and − and + stand in the opened row. In that row a typed number is applied by one of three buttons under the field: Damage, Heal or Set (the server takes temporary hit points first and stops healing at the maximum). A tap on the figure opens the row with the caret in the field, so the iPad's keyboard comes up; the chevron opens it without. The bar stands 12 px under the player's name, an empty bar's track and the grey "not in session" dot show on light themes, and on a touch screen the drag grip ends where the ring begins. The token editor's field is unchanged.

### Changed (the Party tab's roster on the shared blocks)
- The Campaign Roster has the head of the other tabs' first section (icon, bold title, the Overview button as a ghost with its word in the head), and it and the Token roster are flat sections 60 px apart, as the other tabs' first sections are, no card and groups Dungeon Master, Players (with their count) and Spectators. One row per character: the picture or token symbol in the ring, the name, the player's name with the online dot, the bar thin under the text, and under it the stepper (44 px high, one width in every row); a figure nobody here may change stands in one column at the row's end, "38 +5 / 44" (+5 in the info blue), and so does the Crit pill, which never shortens the bar or the stepper. On a touch screen the drag grip stands in the padding left of the ring and costs the row no width. A player without a character is one row ("No character yet"); the "5E" pill shows only where a character's system differs from the campaign's. The hit points' order in the shared stepper changed to "38 +5 / 44" (token editor too). The stepper stands in every row (`hpControl="row"`); the opened-row variant (`"opened"`, the figure moves into the stepper) is kept until the owner picks one. Token roster head: same bold block header. "Loading roster." has no dots. Dev page `/dev/party`.

### Changed (four colour themes)
- Mistwarden offers four colour themes: Mistwarden (the default), Midnight Court, Warm Earth and Slate Modern; Custom stays as it was. **If you used one of the other thirteen, you now have the one of its kind, light for light and dark for dark:** Autumn Hearth, Desert Sand, Rose Garden, Dragonfire and Parchment Classic became Warm Earth; Ocean Depths, Northern Frost, Enchanted Forest, Twilight Vale and Arcane Storm became Slate Modern; Obsidian Night and Shadow Realm became Mistwarden; Deep Dungeon became Midnight Court. The instance's default theme moved the same way. Another can be chosen under Profile, Preferences (your own) or Admin Panel, Appearance (the default).

### Fixed (light themes)
- On a light theme the map's tips (area names, path costs, line of sight) take the theme's colours, the round symbol discs are light with the symbol in the theme's ink and a ring darkened to show on paper, and the status pills are fuller. A browser without relative colours gets the same, mixed toward the ink.
- The Medieval font's capitals are no longer cut where a line is trimmed to them: the bundled MedievalSharp files carry corrected cap and x heights, under the internal name "Medieval Cap Fix".

### Added (a form's sheet from the server)
- `character.form.view` gives what the sheet shows of a character in a form (Wild Shape, Polymorph): the creature's printed stat block, its attacks as sheet rows, its picture where the viewer may load it, whether the own proficiencies count, the rounds left and whether the viewer may revert; the form's Armor Class counts the effects on the character. A new cast in a form follows the Rules tab's `castInForm` (off by default), and Beast Spells lets a druid cast a verbal and somatic spell in Wild Shape. A form keeps a copy of its creature, cut to what the form reads, so deleting the creature from the library leaves the form whole; only the server writes it: a created, imported or copied character and a template bring no form along.

### Changed (the default theme is very dark)
- The Mistwarden theme's page is 3 3 2, a card and a panel's paper 13 13 12, the fill 23 23 21, the darker well 1 1 0 (hover and chosen: fill + 10), nearer to black than the old 20 / 30 / 40 / 14. The coloured words (accent, spirit, danger, the state and token inks, the damage symbols) keep their old look: a theme may name the surfaces its inks are worked out on (`inkBasis`), the default theme names its old ones. The theme colour of the browser and the home-screen app follows, as do the colours the map's canvas falls back to.
- A dialog, a menu, a tooltip and a prompt card have a clearer edge on a dark theme (the ink at 22 % where it was 10 %), because a black backdrop and a black shadow no longer set them apart on a page of 3. Light themes keep their edge.

### Changed (who is in a spell area)
- A spell area counts every square it covers part of, and a creature when any square it stands on counts, whatever its size; a square that only shares an edge or a corner is left out. A line counts a square by the Rules tab's **Who is in a line**: its middle (the default), a third or a quarter of it covered, or any part touched. Saves, zones, Spike Growth's feet, difficult terrain, glyph bursts and the map's area dots all read it the same way, on hex maps too. The Rules tab's **Who is in an area** set to **Centre** keeps the rule before (the centre of a creature's space); auras always do.

### Changed (turn state as four fields, the head's X)
- What a creature still has in its turn (Action, Bonus action, Reaction, Movement) is four equal fields in one row on the sheet's Standard actions, one block (`ui/TurnFields`) in place of the four pills: symbol, name and state ("Ready" or "Used"; Movement "15 / 30 ft" with its bar of the share moved). A tap on one of the first three still marks it by hand. On a phone the names read "Bonus" and "Move". The sword (Action) and the circle with a plus (Bonus action) are placeholder symbols.
- The X in the head of dialogs and panels has a 32 px hover fill and focus ring instead of 26, centred on the glyph; the tap area stays 44 px. A dialog keeps 14 px from its edge to the fill, a side panel 6.

### Fixed (cut spell symbols)
- Spell symbols drawn as line icons (Light, Mage Hand, Druidcraft and the like) sit centred in their ring and are no longer cut at the right and the bottom.

### Fixed (a form's hit points on the map)
- A character in a form (Wild Shape, Polymorph) shows the form's hit points on its token's bar, in the bar's numbers, in the DM's party overview, the roster, the phone's sheet line and the token's hit points form, live and after a reload, its temporary hit points after them; once the form ends, its own again. While the form has hit points the character is not down, makes no death save, can still react, and an aura it holds stays on; Survivor counts the form's hit points. Deleting a character in a form ends the form first, so its tokens look as before. A player who is sent the character's hit points is sent the form's two numbers beside them, nothing of what the form is.

### Changed (picker footer, count in Done, scrollbar)
- A dialog's footer buttons have as much air over them as the card has under them (16 px, 24 from sm up); a refusal line over them keeps 12 px of ink to the buttons.
- The count of a choice picker is the closing button's: while a pick is open it is off and reads "1 of 3 chosen" (muted, readable, with a screen-reader reason), complete it reads "Done" in the primary colour. The count line under the search field is gone; "Name the humanoids to finish." stands there only while it applies, a Replace's notes directly under their group's sub-header, "Replace one" beside the search field.
- "Remove one to choose another." is no longer drawn: it appeared with the last pick and moved the list by about 45 px. It is the off Choose buttons' hidden description. The off closing button has the dimmed fill of an off Choose button with muted words (6.3:1 or more), and a hidden status line says "2 of 3 chosen" and "Complete" when the count changes, not when the dialog opens.
- The footer's air and the refusal line's pull-back read one variable on the dialog panel (`--foot-air`), so a dialog with its own padding cannot get them apart. Create campaign, Invitation, Invite player and Assign character keep a focused control 48 px clear of the scroll area's edges, so no focus ring is cut.
- The scroll area of the pickers, dialog bodies, the prompt cards' target list, the token card and the area card reaches the card's edge while its content stays put, so the scrollbar stands in the margin and no longer lies on the Choose buttons. Hairlines stay on the text line.
- "Later" on the GM's saves card has the same fill as on the result card. The saved-roll name field's example is "Random weather".
- Removed the draft looks of the hint lines (`/dev/choices?hint=`).

### Added (creature lists in groups, a fixed damage rolls)
- "Bring everyone here" and Start Combat list creatures under Party, Friendly, Indifferent and Hostile (an empty group left out, one group alone with no head), names sorted inside with numbers as numbers. In "Bring everyone here" a group's head checks and clears its whole group and is checked only while all of it is. Both dialogs are the DM's.
- Objects are no Indifferent creatures: they stand in a group of their own, "Objects", last in these lists. A creature with no disposition stays among the Indifferent.
- Add Combatant lists the same groups with their counts, each row with the creature's ring in its leading slot; the disposition word leaves the second line, since the group head says it.
- A fixed damage ("5 Bludgeoning", Unarmed Strike) has the same square button as the dice entries with its damage type's symbol in it; pressing it puts the number into the log as a damage roll does. Sheet attacks, spell damage and charge use.

### Changed (temporary hit points)
- The Hit Points tile shows the temporary points on the figures' line, "38 +5 / 44", in the party overview and on the sheet alike: the current points big (40 px in the sheet from 60 rem, else 32), then "+5" in the info blue and "/ 44" in the secondary ink at 24 px (20 px in the party overview's tile, 16 px where the tile's inside is under 9.8 rem, which is every party card from 360 up to 1920 but a landscape iPad's), the line centred as a whole. In the party overview's narrowest tiles (360 px) the figures of every tile take 24 px, with or without temporary points. The sheet's bar is 12 px under the figures and 8 px from the tile's edge, so the tiles stay 24 px from figures to edge and no higher than before.
- The Hit Dice tile reads the same, "4 / 5" beside its die at the Hit Points' sizes, on the sheet and in the party overview; a two-figure count ("10 / 10") takes smaller figures after the slash where the tile is narrow.

### Fixed (block heads start on the content line)
- A block header's icon (Inventory, Equipment) starts with its ink on the content's left line, as the words under it do, where the icon's own air used to put the ink 0.8 to 3.3 px right (2.5 px for the Backpack and the Shield). The icon's ink box is read from its geometry (`ui/inkInset.ts`); the whole head (icon, the 8 px gap, the words) moves left by that inset. The action sheet's rows are not changed yet: the same fix there grows the gap from the icon to the words (see the PR).

### Fixed (the attack request builders)
- A creature's stat block attack sent as a combat request names its action as a weapon attack names its weapon ("attacks Bob with Scimitar"), masked where the creature is; a versatile weapon held in both hands for a melee attack rolls its two-handed damage line, never by a guess from a missing property.

### Fixed (a versatile weapon thrown from both hands)
- A versatile weapon held in both hands and thrown (Spear, Trident) sends its one-handed die in a combat request, as SRD 5.1 gives the larger die to a melee attack only; the sheet's row, its one press in melee and its two-handed die for critical hits, Great Weapon Fighting, riders and opportunity attacks stay as they were.

### Fixed (advantage mark)
- The mode arrow reads the d20 term of a roll: `2d20kh1+1d4` (Bless) shows it in the log as on the card, `2d20dl1` counts as advantage and `2d20dh1` as disadvantage, and only the d20 is marked kept.

### Fixed (crossing cards do not pile up)
- A creature dragged across a zone with dice (a drag names no path, so only the straight line shows it) gets one card for the DM per zone, creature and turn: a second crossing in the same turn refreshes that card and sends nothing, where each drag used to add one.
- The turn's open crossing cards drop when the turn passes and when the fight ends, and a card whose zone is gone or whose creature has left the map drops with it, silently: no log line, no message, nothing to a player. Each DM page closes the card as a Skip does. A reload keeps the cards of the present turn. Resolve on a card whose zone or creature is gone deals nothing, and a card of a turn gone by never deals.
- Resolve on a crossing card of a turn that has just passed is refused as "no longer waiting" (it used to answer ok and deal nothing). Deleting a token or a map whose combatant hands the turn on drops the other creatures' crossing cards of the turn before.
- The card says it is a crossing: "Crossed Moonbeam", "Goblin passed through it. Resolve if its way led through.", and "crossed" in place of "set off" once resolved. Dev page `/dev/trig-item` shows both states.

### Added (the table answers and applies a combat event)
- A save the server asks of a player's creature comes up as a card, on the table page and on the character's play page: who casts what, the DC where the campaign shows it, the own bonus, "Roll save" and "Let it fail". Where the campaign rolls its dice at the table the d20 can be typed in. A save with a choice of ability starts on the best bonus. Several creatures are asked one after the other.
- The GM has a card while the saves come in (who waits, roll for one, "Resolve now") and one for the result: what each creature takes, which effect goes on it, Apply. "Later" folds a card into one button. An effect the server did not put on is said once, "not set" beside it in its row.
- The rows of the GM's cards are the combat log's own. After a reload or a lost connection the open cards are back, answered ones are not. Nothing in the app sends a combat event yet.
- The Rules tab says that the result of a player's attack or spell always waits for the DM's Apply, also with "Effects on others" on Auto.
- A result row shows the d20 box and what is added to it ("[9] + 3"), the total at the right without a second die; a row whose face is its total has the box alone. "Apply 189 damage to 12" names how many creatures it lands on, and a long list ends in a cut row under a fade. An attack's note names only the Armor Class. "Later" beside "Resolve now" is plain words, and a row's roll button is a bordered button. The reopen bar after "Later" carries a chevron.
- A refusal for good (the save was answered already, or is not that member's) closes its card, so the next one comes up without a reload; any other refusal leaves it open.
- A card taller than the open panel, or than a screen under 640 px high, scrolls. A card's two buttons stand one over the other on a phone where the main one's words are long.
- Dev pages: `/dev/target-pick` steps 3 to 5 show the table's own cards (`?card=` for their states), `/dev/act?choice=a` and `b` a draft of a reaction card with several reactions.
- An attack's card names the weapon where the server sent it ("Maren attacks Goblin Boss with Longsword"), and its row shows the d20 box and the bonus like a save's, with the advantage or disadvantage arrow. A roll with advantage or disadvantage now carries that mode on the combat event (`roll.mode`), to everyone who is sent the roll. The player's save card has 24 px of ink from its lead to the first row. In the compact Dice sheet the log fades at its top edge where a row is cut.

### Changed (the last heads with their own X)
- The map's rail cards (DM tools, Draw, Measure, Spell area, Spirit Layer, Active effects), the stat block cards, the Scene copy dialog, the AI writing help card, the AI help panel, the table tour's card and the three side panels that used `SlideOverClose` (NPC editor, Atmosphere, asset details) draw the dialogs' X (`CLOSE_BUTTON`): a small hover fill and keyboard ring on the icon, at least 8 px from the card's edge, with a 44 px hit area. A card with a control before its X (stat cards' Pin, the tour's fold) uses `CLOSE_BUTTON_IN_ROW`, which pulls the box out by a margin so the control moves with it.
- Rail cards, the Scene copy dialog and the AI writing help card carry a title tile (icons of the rail's own buttons: Draw pencil, Measure ruler, Spell area bolt, DM tools layers; the copy icon of the Duplicate item; the wand of the AI button); the rail card's body starts 24 px under its head. Teleport has no tile yet (no icon in the app). The Scene copy dialog's panel uses the card surface, so the tile shows. Atmosphere's head is the shared tall panel head (`PanelHeader`), its line for a DM reads "Moods, music and weather".
- `SlideOverClose` is the dialogs' X for every panel and no longer takes an icon class or a look of its own (`className` only places it).
- Dev page `/dev/heads-x?c=rail|aiwrite|aihelp|tour|atmo` (dev builds only).

### Changed (the pickers: Cancel and Done, nothing saved before Done)
- Every picker has two buttons below: Cancel and Done, in halves in a narrow dialog. Cancel, the X and Escape are the same way out and take back everything since the picker opened, without a question. A picker that closes on its first press (a spell, a weapon, a base, a feat) has Cancel alone.
- A feature's choice (Invocations, Metamagic, Pact Boon and the like) saved every press at once; now a press changes a draft and Done sends it as one request. The server checks it with the same rules as before and writes all of it or none. A refusal is shown and the draft stays; a list that changed on another device meanwhile is read again under it, and what is there already is not sent twice. With a target number Done stays off until the choice is complete, so a partly made choice is no longer kept.
- Replace one: the known options stand first, the one going out is struck through (Keep takes that back), its replacement is checked in the same list, and Done sends the swap. Replace one pressed again leaves it. The Cancel beside the hint is gone.
- Pact of the Tome picked anew asks for its cantrips after Done, as a second step of the same draft: one Cancel, one request. The text of an option (Favored Enemy's humanoids) is a field under the count, without buttons of its own.
- In the sheet editor, the level-up, the creator and Apply effect's targets, Cancel gives back the list as it was when the picker opened.
- A picker with few rows is as tall as its list, not 90 % of the screen; a search or a filter does not change its height.
- Two footer buttons share the row at 360 px as long as both labels fit a half with 8 px beside them ("Leave Campaign", "Discard changes" stood stacked).
- Draconic Ancestry's picker and choice row carry the dragonborn symbol of the Species tab instead of crossed swords; another species' choice its species' symbol.
- API: `POST /api/characters/:id/choices` also takes `{ changes: [...] }`, changes of one choice made in order as one; the single actions stay. An option in the list says which spells it would let the character pick (`learn`).
- A picker's list ends on a whole row, so the footer's hairline stands right under it (no row cut through, no second line 4 px above); a refusal stands 16 px under that line and 16 over the buttons. Under a hint line the filter's words stand 12 px from it; the first group head is 16 under the filter row's hairline. Favored Enemy says "Name the humanoids to finish." while Done is off for the missing text.
- A dialog head whose title wraps keeps its icon tile on the first line, level with the X.
- "Add from library" in Documents and "Add to the queue" in Music have Cancel and Done: nothing is added or queued before Done, Cancel and the X drop the choice.
- Dev page: `/dev/choices?picker=...&hint=a|b|c`, three looks of the hint lines under review (dev builds only).

### Changed (creature rows: one look, and the dialogs' second round of air)
- A row that names a creature or token carries its ring through `CombatantPicture` and its name in the accent ink, bold: Start Combat, "Bring everyone here" and Covers on the spell area's card (a masked name never reaches the picture's alt text). Start Combat says why a ring is dimmed: a downed creature has the combat list's red "Down" line.
- A pill after a row's name ("spirit", a controller) follows the name's last word in the same line, also when the name wraps, never at the row's end in one row and at the name in another. "Bring everyone here" in a dialog has no frame of its own, so names have 32 px more at 360 and wrap to two lines.
- The mark of a radio or checkbox row ends on the row's right line.
- New Character Template and Import book: a field's last ink is 24 px from the next label and the last note 24 px from the buttons; Import book's labels are 14/600 in full ink (the shared field label and note), its "Replace entries" setting is a row.
- Keyboard shortcuts: one table for both groups (one key column, descriptions on one x), key caps 12 px from each hairline, no hairline under a sub-header. Saved rolls: a flat number shows a plus in its slot and its row is as tall as the others, values centred on their column, the placeholder is no longer cut, and Add fills the bar.
- Lead texts of New Character Template, Import Template and Keyboard shortcuts are short sentences without semicolons or dashes.

### Fixed (the Flaming Sphere stands in a square, and is drawn as what it hits)
- A Flaming Sphere (any `turnEnd` area) stands in one square: it is placed, previewed (Alt or Snap off too) and moved to the middle of the square, never on a grid line or part-way in. It used to be drawn as a 10 ft circle (round the point it was dropped on with Alt or Snap off, else round the middle of its square), while its dice went to everyone within 5 ft of the square that point lay in (3 x 3 squares), so creatures outside the circle were hit, lopsided where it lay on a grid line.
- The map draws it as the sphere in its square (5 ft across) with its reach, the 3 x 3 squares the dice meet, as a quiet outline round it; the same for the placing preview and the square Move would stop in. Tapping it picks it anywhere in its reach, and the **Covers** list names the creatures the dice meet (a large one by its nearest square), as the server counts them.
- This replaces, for the Flaming Sphere, the entry below that says a moved area keeps its place in its square (Moonbeam still does).
- Areas stored earlier on a grid line or mid-square keep working: the square the anchor lies in stays the truth, drawn there; Move puts them into the middle of the square they stop in. Moonbeam keeps its place in its square as it moves (as before). Hex maps are as they were.
- Dev page `/dev/sphere-square` (dev builds only) shows the five states.

### Added (combat events: the weapon, an opportunity attack by hand, the grip)
- An attack request may name its weapon (`weapon.name`): the event stores it and its attack and damage rolls carry it ("Longsword Attack"), so the log can say what the attack is made with. The name is trimmed; an empty one is refused. It goes where the actor's name goes: a secret event's weapon to the GMs and the actor's controller only, and none to a reader not sent the actor by name: the event leaves it out, and its rolls read "Unknown creature" in its place by the rule a roll names its creature by, live, in the history and after a reload. A name under three characters, which that rule leaves in a roll's text, is on the event alone; its rolls say "Attack".
- An opportunity attack taken by hand (`reaction: true`, where the campaign's opportunity attacks are manual and no card is offered) spends the actor's reaction on the server. Refused outside a fight, where the card would spend it, and once the reaction is spent (by a card's `reaction.resolve` too); given back on every exit where nothing was rolled (the attack cannot be rolled, or the event cannot be stored).

### Fixed (combat events: critical dice, Great Weapon Fighting, upcast, Clear history)
- A one-handed melee weapon's critical hit lost Brutal Critical's and Savage Attacks' dice on the event path: `damage.weapon` now marks any melee weapon, and the two-handed grip has its own field (`weaponAttack.twoHanded`, the sheet's hand use). Great Weapon Fighting rerolls the weapon's own dice only, never a rider's (Divine Smite).
- A thrown Spear or Trident held in both hands no longer counts as a melee weapon attack: the request names the throw's range.
- Flame Strike and Ice Storm at a higher slot: the request no longer says their extra dice are missing where the library row has them (they were added), and a row whose entries would grow the wrong part is refused.
- An event made before "Clear history" and applied after it is sent again at the next reload, while its round lasts.
- Text holding half of a surrogate pair alone (U+D800 to U+DFFF), which the database cannot store, is refused with a plain 400 (and through a live-table event's acknowledgement) where U+0000 is, with its own message; it failed at the write before.

### Fixed (spell zones on the map follow SRD 5.1)
- In a fight, a zone with dice on entering (Moonbeam, Spirit Guardians) meets a creature that moves through it and stops behind it, once (it was met not at all). A push is judged along its path; a drag names no path, so a crossing judged on the straight line is a card to the DM (Resolve or Skip, as a trigger's): nothing is rolled or applied until the DM resolves it, also under the automatic setting, and a skipped one leaves that turn's entry unused. Outside a fight, and when the DM places a token over the API, only where it lands counts, as before.
- Such a zone meets a creature on entering at most once per turn: going in, out and in again on one turn deals once (it dealt twice). A new fight is a new turn. Starting a turn inside stays its own hit, and the first entry later that turn deals as before; a creature pushed in on another creature's turn is met once, and again on its own turn.
- Wall of Fire deals its dice to a creature that ends its turn inside the wall or within 10 ft of its burning side, once, and to one that enters the wall for the first time on a turn; no longer at the start of a turn inside, and moving into the burning side no longer sets off a card. Walls already on a map work this way as they are.
- A push from a spell (Thunderwave, Gust of Wind, Repelling Blast) holds until its caster's own next turn begins, counted by the turns the caster has begun: a caster the DM sorts ahead of the current creature, or a fight whose current creature leaves the order, no longer loses it early. Events from before keep the old reading.

### Changed (the spell area card stays off its area, and Move draws the picked square)
- The tapped area's card stands below its area, else above it, else beside it, else where it covers least of it, always inside the canvas and beside the tool rail; after a move it takes its place again, so it no longer lies over the area's new square. It keeps its side while Move is armed or a pointer is down, so it never jumps under a finger. The area's name plate counts as part of the area.
- On a map narrower than 480 px the card docks across the edge farther from the area when idle too (it did only while armed), by the same rule: kept while armed or a pointer is down, chosen again after. A docked card is held to the room between its edge and the area (it scrolls, never under 160 px high), so it does not reach over the area.
- While Move is armed, the picked square is drawn on the map: the area's own outline, dashed in its colour, where the server says it would stop (not at the raw pick, so a wall or a creature shows).
- Moving a placed area (Flaming Sphere, Moonbeam) goes exactly the feet it says. It used to put the area in the middle of the square it stopped in, so a sphere placed on a grid intersection (an even span, the snap rule) travelled up to half a square farther than its 30 ft and lost its place on the grid lines. Its anchor now moves by the squares it walked and keeps its place in its square.

### Changed (air and pictures in dialog lists)
- "Start Combat": each creature's row carries its token picture in the row's 40 px slot, drawn by the block the combat list uses (`CombatantPicture`, one source for both; the name is masked as there, and a creature someone else controls shows the same badge). The row's height follows the picture. The lead text is 24 px of ink from the head and 24 px from the first row (it was 12).
- Every dialog's lead text (a `Hint` straight under the head, or `ModalLead`) is 24 px of ink from what it leads to: rows bring their own 12 px of air so the text keeps 12 there; a group with a sub-header under it has no hairline over it. The lead of Change icon, Import book, Keyboard shortcuts, New Character Template, Saved rolls and Import Template moves onto that rule (it was 16 to 26 px); "This character has changed" had 17.
- "Saved rolls": each row carries the die its formula is rolled with (a flat number leaves the slot empty). "Bring everyone here" (Map Library's Set Active): each token carries its picture in the row.
- The Scene copy dialog marks its panel `data-narrow`, so its buttons share the row like every narrow dialog's.
- Dev page `/dev/dialog-air` (dev builds only) shows the dialogs that had no page: Change icon, Import book, Keyboard shortcuts, New Character Template, Saved rolls, a confirm dialog with a second line.

### Added (symbols for the 80 class options)
- Every SRD option of a class feature's choice has a symbol of its own: Fighting Style, Eldritch Invocations, Pact Boon, Metamagic, Favored Enemy and Natural Explorer in the class's ring (a spell's option in its school's ring), Draconic Ancestry and Dragon Ancestor as the dragon's damage symbol on a disc in its colour. It shows in the picker's rows, the picker head of Pact of the Tome's cantrips, and the sheet's feature rows of picked options. Another name, or another feature's list, keeps the class's symbol (`choiceSymbol(className, feature, option)`, `utils/optionIcons.ts`; `SymbolDisc` also draws a line icon, a damage symbol and a tinted disc). 64 game-icons drawings in `assets/library-icons/choice-*.svg`, credited in `THIRD_PARTY_CREDITS.md`.
- Dev page: `/dev/choices?picker=ancestry&state=dragonborn`.

### Changed (the tapped spell area's card on the push card's block)
- The card that opens when a placed area is tapped (Flaming Sphere, Moonbeam, any template) has the prompt card's look: 16 px padding, the title tile and the serif title (a long name wraps), the ghost X, and one line of parts under the title: the size with its ruler, the area's dice with their damage symbol and type, the look, and "DM only", with short hairlines instead of middle dots.
- "Covers" is an accent sub-header with its count over one row per token, in a list that scrolls; the card has one width and stays inside the map by its own measured height.
- Move has three looks: idle, armed (the accent, no longer dimmed while it waits for a pick) and refused (off, the server's reason as a red alert line, as a surprised caster's). Delete area is a 44 px soft button at the very end, only for who may erase the area. Close, Covers, Move and Delete work as before.
- Dev page `/dev/forced-move?area` (dev builds only) shows the card in its states.
- While Move is armed the card shrinks, at every width, to its head, Move in its armed look and the line under it; the parts line, Covers and Delete area come back when the move is done or put away. On a map narrower than 480 px the small card also docks across the edge (top or bottom) farther from the area, chosen when Move is armed and kept until it is done, so the squares around the area stay free to tap.
- Each creature under Covers carries its token picture (or symbol) in the row's leading slot, as in the combat list; the list scrolls after about three rows.
- The card keeps to the room beside the map's tool rail, so its X and buttons are no longer under the rail on a phone.
- The empty Covers note sits 12 px under its sub-header through the shared group spacing (`.group-empty`), not a nudge. Move while it waits for a pick or the preview is `aria-disabled` (a second press does nothing), as before.

### Changed (the shared picker: the closing button, refusals, class lists)
- A picker with a target number (a feature's choice, Pact of the Tome's cantrips) has its closing button off until the choice is complete, then lilac. Complete: no pick is open, or nothing is left that can be chosen. Off, the count line is the button's description, and the X always works. The word stays Done: every Choose saves at once. The level-up's spell step and the "Add" and "Use" pickers have no number and stay as they were.
- The footer's buttons of a narrow dialog (size sm or md) fill the row at every screen size, one full width, two in halves; a wide dialog keeps them at the right (`DIALOG_ACTIONS`, `data-narrow` on the panel).
- A refusal of a pick ("Hush Bell is on the sheet already.") is an alert in the danger colour, never the green of what was done; every status line ends with a period. The effect dialog's target picker no longer says "Added" for a target that was in the list already or past the limit.
- A spell row under a class list leaves out the level where the level filter says it, or the list has one level. An opened row stays open when a search or filter moves its group; a spell that stands under two classes names the class in its buttons. The chosen row of a single pick has its check centred in the button column and 16 px under its head. The first group stands 20 px under the list's hairline, as the filter row's words stand over it.
- Dev pages: `/dev/modal-x?c=wide` (a wide dialog with two buttons), the level-up sample refuses a spell chosen already.

### Fixed (a roll names its creature per reader)
- A roll made for a creature names it to each member as the combat event names its actor: a member the map does not send that creature reads "Unknown creature", and the name comes out of the roll's purpose and label as a whole word. Live, in the dice history, after a rejoin and in the players' AI summary alike; a member who joins later reads it unnamed too. The export holds no rolls and stays the GM's.
- The roller and the GM read the roll as before. An obscured creature a player controls keeps its name on that player's own roll, and in the combat event where their map sends them its token. A GM's own public roll that is no combat roll goes out as the GM made it.
- A player character every member reads keeps its name, on its rolls and in the combat event, masked where the member is not sent its token; a hidden, obscured, name-hidden or spirit token of it stays "Unknown creature".
- Turning "Players see AC and DC" on or off during a session sends the map's spell areas again, with or without their DC.
- A player sees the DC of a spell area their own character concentrates on, also where the GM placed it.

### Added (the combat log reads the server's combat events)
- The Dice tab and the sheet's roll log show a combat event the server sends as one entry: who acts with what, then each target with its roll, outcome and damage, the rolls folded in and not listed twice. Nothing in the app sends such an event yet.
- A GM who hides secret rolls no longer reads a creature's secret save out of an event, in both logs.
- In a list without events the layout is unchanged.

### Added (a spell's effect lands on who fails its save)
- A combat event's spell puts its effect and conditions on each target that fails the save (or is hit by a spell attack): once, through the existing apply path as the GM, in force at once, on the caster's concentration and clock. The GM's own event under `auto` does it as it resolves, a player's event and `suggest` wait for the GM's apply. Not for a creature immune to the condition, one the same event kills, or a hit a reaction turned into a miss. What belongs to the caster (a bead, a weapon), the GM-judged spells (Heat Metal, Dominate) and spells of variants stay with the Apply effect dialog.
- Levitate puts a row of its name on an unwilling creature that fails its Constitution save.
- The row's repeat saves use the event's own DC, also for a stat-block caster. A player is told no DC and nothing of a creature they are not sent.
- A spell cast again while it is held keeps the rows of the new cast (the sheet is saved after the request), and an older event of the same spell applied after the recast puts nothing on: one concentration, never two.
- A target whose damage did not go on takes no effect with it, and one refused target (30 effects) no longer refuses the others.
- A reaction card still open when the reactor's own turn has begun counts for that attack only: slot spent, the hit turned, no reaction marked and no effect row (SRD 5.1: the reaction comes back then). A reaction the GM marks used by hand closes the open card of that creature.
- A combat event's target with nothing to tell a player carries no `consequences` field (it was an empty list, which said a drop to 0 waited for the GM).
- A combat event's roll that was stored as secret carries `secret: true` for the GM alone (the GM's own roll list hides it, so the log can tell); no player is ever sent the field.
- "Clear history" holds across a reload: an applied event of the round made before it is not sent again.

### Changed (dialog heads, round 2)
- The dialog X's hover fill and keyboard ring are now a 26 px square centred on the glyph, not the 44 px box: on a phone the box ran to the card's edge, the fill and ring now stand 9 px from it (17 px from tablet up). The 44 px hit area and the glyph's place do not change.
- "Start Combat" and "Your painting was not saved" have a title tile (swords, paintbrush).
- The token details card (floating and docked) uses the same ghost X instead of its own bordered or filled one.
- Dev page `/dev/modal-x?c=paint` shows the painting dialog.

### Fixed (small leaks: zone dice per member, an area's DC, the AI summary)
- One spectator, or one player whose character is not on the map, made every zone roll on a lit map the GM's alone for the whole table (#456). A zone's damage roll on a creature only some players are sent now goes to each player who is sent it, live and in the dice history and in their AI summary, and to nobody else. The ids of who it went to are stored with the roll and never sent. A creature a player is sent only as a shape reads "Unknown creature", with no roller named (no `userId` or `userName`). The roll is no "secret" to the members it goes to, the roller included. A push's chat line has no way per member and stays the GM's unless every player is sent the creature.
- A Grapple or Shove contest roll (`contest.roll`) went to the whole table with the creature's name, whoever was sent that creature. It goes the same way as a zone's dice.
- An area's save DC reached every player on `area:added`, `areas:state` (on join and after a change) and in `GET .../areas` while "Players see AC and DC" is off. It goes to the GM, to the player whose own area it is, and to everyone once the switch is on; else it is null.
- A player's AI session summary could hold a combat roll the dice history keeps from them (another creature's save). It follows the dice history's filters; the GM's own summary holds the GM-only chat lines.
- Importing an archive with one optional rule (cover, flanking, feats, multiclassing) this version does not know, or a bad value of one, dropped every optional rule. It drops that one alone.

### Changed (the dialog's X is a ghost icon button)
- The X in every dialog head (the shared `Modal`, and the New character chooser) has no fill at rest: the soft ghost button's grey ink, the fill on hover and press. Its 44 px box is the hit area, it keeps the head as tall as before, and the glyph ends on the head's right line, where the footer's buttons end.
- The X's focus ring shows for the keyboard only: after a click or a tap on what opened the dialog, no ring; after the keyboard, a ring drawn inside the box.
- A title that wraps to two lines no longer gives the head an off-scale margin: the head keeps its 24 px and pulls back what hangs below the title's last baseline, so the picture is the same.
- Dev page `/dev/modal-x` (dev builds only) shows a dialog without a tile, a long title, a centred title with pills and the confirm dialog.

### Fixed (zones, pushes and the turn clock together)
- A zone's, aura's or trigger's dice (entering, a turn's start or end, travelling inside, a ram, a trigger resolved) went to the whole table with the creature's name, also where a player is not sent that creature (a wall, darkness). They are the table's only where every player is sent the creature; else a secret roll, the GM's and the controlling player's, live and in the dice history. A player character's save against that zone follows the same rule.
- A push's chat line went to every player of a visible token, also one who is not sent it, and named the spell and the caster of a secret combat event. It goes to the players only where every one of them is sent the pushed creature, before the push and after it, else to the GM alone (live and in the chat history); a pusher some player is not sent is "a point" in it, and a secret event's spell and caster are left out.
- A surprised caster's player could still move its area (`area.move`, Flaming Sphere, Moonbeam) on the turn it may not act: refused as any other action is.
- A granted push was lost when its event resolved as the round turned (a reaction card skipped after the caster's End turn, a save another player rolled late, the GM's Skip and pass). It holds until the caster's own next turn begins, on the server and in the push cards.
- Outside a fight, the second beam of an Eldritch Blast ended the push of the first: an event of the same cast (`groupId`) no longer does.
- A death save owed from a turn Next Round passed over stayed owed after the creature was healed, so a later drop could roll it at once. It lapses as the creature is healed, stable or dead.
- Importing an archive with one table rule, or a value of one, that this version does not know dropped every table rule without a word. It drops that one alone.
- `campaign.settings.updated` carries `playersSeeTargetNumbers`, and is sent when a save changes only that, so every open page follows the switch.

### Added (builders of combat requests from the sheet, a stat block and a spell)
- `frontend/src/utils/combatRequests.ts` builds the server's `combat.request` for a weapon attack (a sheet's attack row, with the options and riders switched on, the roll mode, cover and an automatic critical hit), for a stat block action (an attack, or a save with its DC and half on a success) and for a spell (one save for all its targets, one attack per ray). Each takes its bonus, dice and damage types from the functions the sheet's own roll path calls, sends `secret` only as `true` (the context's `secret` is required, so a caller must decide), and gives a reason instead of a request where the request cannot say what the cast does (a spell of several effects, darts that hit by themselves, several damage entries; Flame Strike, Ice Storm and Meteor Swarm add their entries up). `damage.weapon` (Great Weapon Fighting's rerolls) goes only on a two-handed melee weapon whose roll has no other dice. The stat block reader takes only the plain SRD forms (flat or dice damage, "plus", a two-handed alternative, half or none on a save) and refuses what it is not certain of (several saves, per-turn damage, "or" types, other words for half). Nothing calls them yet. The built requests are kept as JSON and checked against the server's schema.

### Fixed (an instant spell's area no longer hits again)
- The area of an instantaneous spell (Fireball, Thunderwave, Cone of Cold) was placed with the spell's dice and save and no clock, so it stayed on the map for good and dealt them again to every creature that walked in or started its turn inside. Placed from the spell (sheet, item, picker), it is now a plain template: Effect Nothing, no dice, no save. Areas of lasting spells (Moonbeam, Spirit Guardians) and ones the DM sets to Damage by hand are unchanged; areas already on a map keep their dice until erased.

### Fixed (the server's secret rolls follow the GM seat; a zone's caster learns the outcome)
- The server's "GM alone" rolls (a plain creature's save, a hidden zone's or trigger's dice, a recharge) were made as the campaign's owner. After a GM-seat hand-over the owner is a player and was sent them live and in the dice history. They are made as the member who holds the GM seat now (the one seated first if an older version left two, none: left to the GM by hand).
- The caster of a zone (the player who placed it) is told Success or Fail of a creature's save by an `effect.hook` line, as before it was a public roll: the word alone, no total, bonus, DC or roll, only of a creature they are sent whose save is secret (not a player character's, rolled in public anyway), nothing of a hidden zone or creature. A player's glyph is always hidden, so its caster is told nothing.

### Fixed (a plain creature's save no longer goes to the whole table)
- A save the server rolls for a creature with a stat block and no sheet outside a combat event (a trigger's Resolve, a zone's dice, a turn hook's save) was sent to every member as a public `dice.rolled`, its save bonus in the expression and the DC in the label. It is now a secret roll: the GMs get it (`dice.rolled.secret`, or `dice.rolled` for the campaign owner), and, where a player controls the creature, that player too, as their own roll; nobody else, live or in `GET /api/campaigns/:id/dice-rolls`. A hidden trigger's dice and save, whoever they meet, are the GMs' alone, and so is any save rolled for a hidden effect. Such a save names its DC in the label only where it reaches the GMs alone or the campaign's `playersSeeTargetNumbers` is on ("the save DC" otherwise), a player character's save included. A combat event's rolls are unchanged (they already went to the GM and the controller alone).

### Added (a push after Thunderwave, Gust of Wind and Repelling Blast; Moonbeam moves)
- After a resolved Thunderwave or Gust of Wind, each creature that failed its save is offered as a push card to the GM and the caster's player; after an Eldritch Blast hit, the same for Repelling Blast where the caster's sheet lists it. Push opens the Push or pull dialog fixed to that push: away from the caster, at most the spell's feet (10, 15, 10). `token.push` takes `eventId`: the server reads the stored event and refuses another creature, more feet, a pull, another origin, an event still rolling or one cancelled by a reaction, and a second push of the same target.
- A tapped Flaming Sphere or Moonbeam on the map has **Move** for its caster and the GM: tap where it goes, the server previews where it stops, Move sends `area.move`. Moonbeam moves 60 ft, passes over creatures, and costs its caster's action in a fight; the `area.move` answer carries `reach` (`feet`, `cost`).
- Every refusal of `token.push` and `area.move` ends with a period, the socket handler's own included.
- A granted push holds until its caster's own next turn begins (outside a fight within a minute, and before a later combat event is resolved or applied); a push that moves no square keeps its grant.
- New table rule `playersPushFreely` in `Campaign.rules` (Rules tab, "Players may push or pull creatures", beside Kill features on unseen creatures), off by default, no migration: off, a player's `token.push` needs the event that grants it and the token menu offers players no Push or pull; the GM is never limited.
- **Upgrading:** existing campaigns read the rule as off, so their players lose the free Push or pull they had (any distance, from a creature they control) until the DM turns "Players may push or pull creatures" on in the Rules tab. Pushes a spell grants, and the GM's own, work as before.
- The Rules tab has a switch for the table rule "Players see AC and DC" (`playersSeeTargetNumbers`, off by default) beside the other table rules in "At the table". The server already stored it and withheld Armor Class and DC from players unless it is on; only the GM can change it (`PUT /api/campaigns/:id`). The Move button of a tapped area now stands 12 px from the line under it.
- `area.move` in a fight: with no token of its concentrating character's or its author's in the fight, only the GM moves it. A move that goes nowhere (0 ft, nothing rammed) gives the spent bonus action or action back.

### Added (Glyph of Warding, kept trigger cards, door locks with Arcane Lock and Knock)
- Open trigger cards are kept in the database (new table `TriggerCard`) instead of in memory, so a restart of the server loses none; the GM's page gets them back with the map's areas. A campaign keeps its newest 50.
- A trigger can be set off by a creature moving in (as before), by its door being opened (`triggerOn: 'door'`, `triggerDoorId`) or by the GM (`trigger.fire`); explosive runes deal to every creature in their burst (`burstFt`); a spell glyph holds a spell (`storedSpellName`, `storedSpellLevel`, `storedSpellId`) of 3rd level or lower, or up to the slot the glyph is cast with (`glyphSlotLevel`, 3 to 9), that the GM casts from the card. A player may place a glyph as its caster, hidden from every player until it goes off. New `MapArea` columns, all additive.
- A door can carry a lock DC and Arcane Lock (+10 to the DC; its caster and named creatures pass, `lockPasses`), set in the Walls panel's Select mode. A player can neither open a locked door nor move a token through one; the GM can. `door.knock` casts Knock: a lock unlocked, an Arcane Lock suppressed for 10 minutes. Players are sent nothing of a lock.

### Changed (a token bound to an NPC sheet no longer names the sheet to players)
- A player is sent a token's `characterId` only where that sheet is theirs to know of: one they read whole (a player character, their own, one whose token they control) or one whose hit points they are sent (a bound token's bar is on, which names it in `character.hp.updated` anyway). Anyone else gets `characterId: null` on the map, in a live token update, in `initiative.state`, and no `characterId` on a `combat.event` creature. The GM is sent every id as before.
- `effects.state` follows: an effect on, from, or marking such a sheet reaches that player with the bound token they are sent (`targetTokenId`, `sourceTokenId`, `markTargetId`) in place of the sheet's id, so badges, links, marks and attack modifiers still find the creature. `character.updated` with `tokensChanged` reaches them without the sheet's id, `character.hp.updated { hp: null }` goes only to who had the hit points before, and the `effect.mark` answer names such a creature by the token picked.
- A changed NPC mark, a sheet that comes, goes or is deleted, and a change of roles or of the GM seat send the map, `initiative.state` and `effects.state` again, so the id appears or goes at once.

### Added (turn controls: End turn, Next round, surprise at the start)
- A player ends their own turn: **End turn** under the tracker's turn banner, on their own token's turn (`initiative.endTurn`, `tokenId` and `turnId`); refused or unanswered, the button comes back. The GM's Start, Next Turn and Next Round are the app's 44 px buttons, Next Turn and Next Round sharing the row; End combat moved beside the round number. It passes the turn exactly as the GM's Next does, the same turn hooks with it. The GM may end any turn; nobody else.
- `initiative.state` carries `turnId`, new each time the turn passes. End turn and the GM's Next name it, so a request sent twice, or after the turn has passed, ends nothing (`{ ok: true, advanced: false }`).
- The GM's **Next Round** (`initiative.nextRound`), after a confirmation that names how many turns it passes, passes the turns left in the round as Next would (their clocks and turn hooks, without their prompts) and starts the next round at the top of the order.
- With the campaign's surprise rule on 2014 (the default), **Start Combat** asks who is surprised (`initiative.start` `surprised`). A surprised creature cannot move or act on its first turn (a drop is refused, the GM's Place anyway aside) and gets no reaction until it ends; the mark comes off when that turn ends. Under 2024 every mark is taken off as the fight starts.

### Added (reactions in combat events, server side only)
- An attack that hits a creature able to react waits before its damage is applied: the creature's player and the GM get a card (`reaction.offer`, `kind: 'event'`) with the reactions its sheet can take now, and answer with `reaction.resolve` (`use`, naming the reaction and a spell's slot level, or `skip`). The card's time limit, the GM's `combat.resolve` and the end of the fight count as Skip; once no card is open the event goes on. The campaign's "Reactions" automation set to by hand asks nothing.
- Reactions are data: a new effect modifier `reaction`. Shield (+5 AC against that attack and until the caster's next turn, a hit below the new AC misses; a slot spent under `slotsOnCast` auto) and Uncanny Dodge (rogue 5th level: the attack's damage halved, only where the server rolled it). Using one marks the reaction for the round and closes the creature's other open cards as Skip. Not asked: a creature out of the fight, whose reaction is used, surprised, incapacitated or at 0 hit points (token or sheet), or a player's creature hit by a secret attack. The client does not use it yet.

### Fixed (robustness before a deploy)
- A tab open across a deploy reloads itself once when a page's chunk is gone ("Failed to fetch dynamically imported module"), from Vite's `vite:preloadError` and the app's error boundary. A sessionStorage timestamp stops a reload loop (no second reload within 30 seconds), unsaved work registered with the page's leave guard asks first, and nothing reloads while the browser is offline: the error page's Reload Page button is there for when the connection is back (`services/staleChunkReload.ts`).
- Two changes to a creature token's hit points made at the same time both count. `PUT /api/campaigns/:campaignId/maps/:id/tokens/:tokenId` takes `hpChange`, GM only, for a token without a sheet: `{ delta }` (damage, temporary hit points first, or healing), `{ temp }` (sets the temporary hit points) or `{ current }` (the GM's "set to"), made on the hit points stored under the map's lock. The token editor, the token card's Heal and Temp and the menu's Temporary HP... send it; `hp` stays the whole replacement and is refused together with `hpChange` (400).
- `PUT /api/characters/:id` and `PUT /api/character-templates/:id` log, once per route, a save sent without `updatedAt`; such a save is still accepted. Every save from the web client sends it (now required by its types), so a stale one is refused with 409.

### Added (combat events resolved on the server, server side only)
- `combat.request` resolves an attack against a target's Armor Class or saves against a DC on the server: hit, miss and critical hits (a natural 20, the attacker's crit range, the client's automatic critical), save outcomes, half damage on a passed save and the targets' resistances, immunities and vulnerabilities, and what 0 hit points means (a player's character goes down, a creature is killed, a melee hit may knock it out). A save's area adds the creatures inside it. A player's creature waits for its player's save (`combat.save.prompt`, `combat.save`: roll it, a d20 from the table, or let it fail); the GM may resolve at once (`combat.resolve`). The damage goes on at once under `automation.effects` `auto` when the GM acts, else when the GM accepts it (`combat.apply`): a player's attack or spell always waits for the GM.
- Events are stored (new table `CombatEvent`, `DiceRoll.combatEventId`) and sent as `combat.event`, each member's copy filtered: no other creature's Armor Class or DC for players unless the new campaign setting `playersSeeTargetNumbers` is on (off by default), defenses under `playersSeeDefenses`, damage and hit point news as the hit point rule allows and only once the GM has applied it, another creature's save roll only for a player character (everyone else learns the outcome), hidden creatures never. The client does not use it yet.

### Added (combat events: a choice of save ability, forms)
- A save request may offer a choice of abilities (`abilities`, two to six, `ability` among them): the prompt lists them, the creature's player picks one when answering (`combat.save` `ability`, refused unless offered), and a save the server rolls (a creature with no player, the GM's `combat.resolve`, an answer without a pick) takes the best bonus. The target keeps the ability it saved with.
- A creature in a form (Wild Shape, Polymorph) is attacked against the form's Armor Class and saves with the form's scores, its own save proficiencies kept where the form keeps its mind; the table's effects and the effects kept on its sheet (Shield of Faith) still count, its features only in a Wild Shape, the sheet's armor and items never. Its damage meets the form's resistances, immunities and vulnerabilities and the table's effects; a Wild Shape keeps those its own features give (a Tiefling's fire resistance), a Polymorph does not. A form whose creature is gone from the library leaves the Armor Class and the save to the GM. Turn-hook saves of a transformed character use the form's bonus too.

### Changed (movement on a turn: a limit, or nothing)
- New automation rule "Movement" (`automation.movement`, Combat): on, the creature whose turn it is cannot be moved farther than its speed, with Dash twice that; off, the table moves by feel and the app shows no feet, no Dash, Climb or Swim on the token card, no "Move" on the turn card and no budget on the ruler. Digital and Hybrid have it on, Table off. A campaign stored before it keeps its preset: off where every rule it stored is by hand, else on.
- The server judges the drop under the map's lock, before it is written (`services/movement.ts` `reserveMove`), with the cost it counts. A move past the speed goes back for everyone. A player reads why ("That is 45 ft, 20 ft left this turn"), the DM gets a card with "Place anyway" (`token.move.refused`, then `token.move.end` with `placeAnyway`), which is not counted and gives no opportunity attack.
- Several tokens dropped together are one `token.move.end` with `with`, moved all or none.
- The turn's budget comes from the server (`economy.budgetFt`, to the DM and the token's player): the best of walking, flying and burrowing, effects and conditions counted. The token card, the turn card, the ruler and the distance of a carried token read it. An unknown speed is no limit.
- Dash cannot be taken back once its feet are used. While the rule is on, only the DM sets the feet moved by hand. A token the DM moves over REST is not counted.

### Changed (dice log: formula and damage by type)
- Every entry of the dice panel and of the sheet's roll log writes its formula after the dice ("2d8 + 1d6 + 4": dice terms first, flat parts added), and a damage roll shows its damage type's symbol directly behind each dice term of that type. The right column holds the total and, for a damage roll of several types, one line per type (symbol and sum); the numbers are centred on one line down the log. A roll whose types are not known shows the total alone and keeps the types in its label line. Casts and charges in the sheet's log use the same formula line.

### Changed (5E sheet: one rhythm)
- The sheet's sections stand 40 px apart without lines, in both columns and where they stack; groups inside a section have 16 px on both sides of their line. A note on a card or a group stands 24 px over the first row.
- The buttons in the sheet's headings are plain symbols without a frame (the pencil for Edit), so every heading is as tall as its words. The inventory's Sort field shows a symbol and its value. "Class" and "Species" carry an arrow that shows they open.

### Changed (symbols on the sheet and in the libraries)
- The six abilities and Hit Dice carry their symbol on the 5E sheet, Concentration and Hidden theirs in "Apply effect". The library tabs and the phone's library tiles show one set of symbols.
- A tab strip too narrow for its tabs (Character Options) scrolls the chosen tab into sight.

### Added (5E: which part of a damage roll is which type)
- `dice.roll` takes `damageParts: [{ expression, type }]`, a damage roll's parts in the order of its expression (`type` null where it is not known). Sound parts (at most 8, known types, joined with `+` the expression rolled) are stored as `breakdown.parts` and come with the roll live and in the history; any others are dropped and the roll is made all the same. The 5E sheet and the Roll... picker send them with weapon damage (riders, two-handed, off-hand, critical) and spell damage. Nothing shows them yet.
- A further damage line whose label names a damage type ("Fire") and has none of its own is of that type, not the weapon's. A critical hit doubles dice typed with a capital D ("1D12+2"). A damage roll of a weapon named like "Power Strike (Greatsword)" is logged as damage, not as an attack.

### Changed (groups under a sub-header: one rhythm)
- A sub-header stands 16 px over its first row or control and 16 px under its line, its note 12 px under it.
- Campaign settings, Rules: "Optional rules" and "Ability scores" are groups of their own at the end of their section. On the profile page "Change Password", "Color Theme" and "Font Family" are sub-headers too.

### Added (action symbols)
- Game actions, movement kinds and turn situations get a 40 px symbol in the neutral ring, from a map of their own (`map/actionIconData.ts`, drawn by `ui/ActionIcon`; Dodge and Fly reuse the Dodging and wing glyphs): the ten standard actions on the turn card, and Dash, Stand up, Climb, Swim, Surprised and Fall on the token card. Condition names do not look them up.

### Changed (settings pages: one rhythm)
- Campaign settings, its Rules tab and the profile page space their sections alike: 60 px from section to section without a line, 12 px from a heading to its note, 24 px to the first content. Chat and Players are one section, "Chat and players".

### Added (equipment: slots, costs in combat, symbols)
- The 5E sheet's equipment is places: armor, main hand, off-hand, attuned items, worn items, each a menu that lists what fits. An inventory row's `hand` (`main`, `off`, `each`) says where a held item is; a stack of two one-handed items can be one in each hand. A two-handed weapon takes both hands and a versatile one is held in one or two. Auto takes off what is in the way and says so, Suggest asks first, By hand warns. Nothing is ever refused: the table decides.
- What changing equipment costs in a fight is the campaign's choice (Rules tab, "Changing equipment in combat"): `equipCostWeapon`, `equipCostShield` and `equipCostWorn` (none, bonus action or action), `freeWeaponChanges` (0, 1 or 2 a turn, the SRD 5.1 object interaction) and `armorInCombat` (on: an action; off: a warning). By default one weapon change a turn is free and every other change takes an action. They are house settings: picking a ruleset leaves them alone.
- `economy.equip` (`{ tokenId, change: 'weapon' | 'shield' | 'worn' | 'armor', spend? }`) works out the cost on the server from the settings and the turn's `weaponChanges` counter (cleared when the creature's turn starts, `economy.set` takes it), marks the action or bonus action, and answers the cost with a warning where there is one. Only the GM and the token's controller see the counter.
- New symbols for damage types, abilities and five classes; thunder is dark pink, force dark red. The equipment menus show an item's symbol and its value (damage dice, AC, what it gives). Prices from 1000 gp are short in lists (1.5k gp).

### Added (5E 2014: small core rules)
- Critical hits: feature modifier `critDice` (`{ count, on }`) adds weapon damage dice to a critical hit. SRD 5.1 Brutal Critical (Barbarian: 1 die at 9th level, 2 at 13th, 3 at 17th) and Savage Attacks (Half-Orc: 1) are mapped, on melee attacks; the sheet's crit damage line and roll carry them. A melee attack that hits a paralyzed or unconscious creature from within 5 ft (the selected token, its conditions and effects as this client is sent them) is a critical hit.
- Prone: `economy.use` takes `standUp`: half the speed from the turn's movement (refused without enough left, or at speed 0), and Prone comes off the creature with any effect that gave it. The token card's movement block has a Stand up row while the token is prone. Attacks against a prone target already had advantage within 5 ft and disadvantage beyond.
- Climbing and swimming: `economy.set` takes `moving: 'climb' | 'swim' | null`; without that speed (a stat block's "climb 30 ft.", a sheet effect's `speed.climb`) each foot costs 1 extra, added to difficult terrain. Climb and Swim switches in the movement block.
- Falling: the GM's Damage form has a Fall switch: the amount is the feet fallen, Apply rolls 1d6 per 10 ft (at most 20d6) at the table, deals it as bludgeoning and puts Prone on the creature.
- Surprise (`rules.surprise` 2014-skip-turn, the default): the DM marks a combatant surprised (`economy.set` `surprised`, a switch in the movement block, before or during the fight). Its first turn is told as a turn prompt (`effect.hook` "Surprised"), it takes no action or contest and is offered and may use no reaction until that turn ends, which takes the mark off. Under the 2024 rule the mark does nothing yet.
- Settings that now act: Bloodied marker (a Bloodied pill on the token card at half the hit points or fewer); One spell slot per turn (a warning on the sheet for a second slot spent in a turn). The 2014 bonus-action spell rule warns too: a leveled spell beside a bonus-action spell in one turn.
- Exhaustion 6 is death: no death save is asked for, and the sheet says so. A grappled or restrained creature's speed is 0 at the table (the sheet's worked-out speed with the campaign's rule, the token card's movement budget, standing up).

### Added (5E: kills, Attack and damage, Ammunition and charges, wand charges)
- A creature reduced to 0 hit points by a named attacker is a kill: `token.damage` and `character.hp.update` take `attackerCharacterId` (the GM any character of the campaign, a player their own), a zone that follows its caster names the caster, an effect's damage hook its source. The GM and the attacker's owner are told (`creature.reducedToZero`), and the attacker's sheet says its `after: 'critOrKill'` attack notes after a kill as after a critical hit. Damage by hand in a fight names the character whose turn it is ("On Ilse's turn: a kill counts as theirs.").
- Feature modifier `kill` (`{ do: 'tempHp', amount, min?, hostile? }`): temporary hit points on a kill, taken unless `effectClock` is `manual`. SRD 5.1 Dark One's Blessing (The Fiend) is mapped: Charisma modifier + warlock level, at least 1, on a hostile creature.
- The Attack and damage tile is live: after a weapon attack's roll, auto rolls the damage of a hit with the riders and options that are on, suggest offers it, by hand only shows the line. A hit is a natural 20, or the total against the target's AC where this client holds the stat block; a hit the sheet cannot tell is offered.
- The Ammunition and charges tile is live: one-tap Use follows it as the wand's Spend charges die does (auto spends, suggest asks Spend or Just roll, by hand only rolls). Its note now names wand charges and uses; ammunition on an attack is not counted yet. A campaign that never set the tile is Auto (its default is now Auto, was By hand), so Use and the wand die take the charge off as Use always did.
- SRD wands and staffs carry their charges and per-charge roll (Wand of Magic Missiles, Wand of Fireballs, Wand of Lightning Bolts, Staff of Healing; charges only for Wand of Web, Wand of Paralysis, Wand of Magic Detection, Wand of Secrets): a row given or picked from the Item Library takes them, and `backend/src/scripts/backfillChargedItems.ts` (`--dry-run` first) fills rows given before. Only missing fields are filled; charges set or spent by hand stay.

### Fixed (Dispel Magic slot)
- `effect.dispel` with a `casterCharacterId` now spends the slot on the server: one unspent slot of exactly `slotLevel` (or a pact slot of that level) from the caster's sheet, in the same write that ends the effect, else "No level N slot left". A failed check still costs it. A GM without a caster stays free (the DM narrates it). The sheet is sent as `character.updated`.

- `effect.dispel` spends the slot only where the campaign's Spell slots on cast is Auto; in Suggest and By hand it spends nothing and never refuses "No level N slot left" (the player counts by hand). The spend and the delete are one transaction: two concurrent dispels of one effect spend one slot.

### Fixed (logic audit 2026-12-14: double clicks, second tabs, turns)
- `effect.apply` is idempotent: the same effect (by name) from the same source, by the same person, on the same target within 5 seconds is the same request again, and answers the rows already there instead of adding one (a double tap on Reckless Attack, two tabs). Applies run one at a time per campaign, so the per-target cap holds under concurrent requests too. The same effect from different sources still makes separate rows.
- A Hit Die spent with `heal` is taken under the row's lock before it is rolled: of two spends of the last die only one rolls and logs; a roll that fails gives the die back. `character.hitdice.spend` answers an acknowledgement when one is passed.
- The inspiration reroll spends the inspiration first (again on the sheet as stored, when another write came in between), then rolls; a roll that is refused gives it back. Two tabs on one inspiration reroll once.
- A player's death save while another creature has the turn is refused ("A death save is rolled on that character's turn"), unless the campaign's death saves are By hand. The GM may roll it any time; outside a fight every roll counts.
- Action buttons wait for their answer and are disabled meanwhile, so a double click sends once: the effect row's Dispel, End, Decline, Accept and Move (sheet and token card), hit die Spend, a cantrip's Cast and the GM's Pass time. A shared `usePending` hook holds the guard. End, Accept and Pass time now wait for the server's acknowledgement; a refusal still shows as the table's message.
- Feature uses and item charges set on the sheet are saved as the change from what was shown, applied to the sheet as stored now: a use made on another device meanwhile is no longer overwritten.
- A reaction card's Use that lands while a Skip (or the timeout) closes it no longer spends the reaction.
- Dispel on an effect: the caster is always the sheet's own character (never a creature selected on the map, for the GM too); with more than one slot level left, the spell list's Cast at choice asks which level to cast Dispel Magic with; a Dispel Magic just cast from the spell list (its slot spent there) is that cast, so the effect's Dispel within a minute uses its level and spends no second slot (`effect.dispel` `slotSpent`).

### Changed (flat style everywhere)
- Robin's style B (13.12.) now reaches the rest of the app, not only the campaign settings. Every Off | On choice is the shared switch (`OnOff`, `role="switch"`, 44 px to the finger): the map and scene dialogs (dynamic lighting, global light, explored areas, fog of war, tokens snap to grid), the token editor and Token Manager (vision, hide name, HP bar, hidden on placement, carries a light), the map cards' yes/no settings (Grid, Markers, Lighting preview, Place freely, Fog, Spirit tokens and the other `Binary` rows; Who sees it and Planes keep their two named segments), Display on this device, the time-of-day Lights decide, system settings and setup (public registration, admin approval), the music card (crossfade, shuffle, players may add), the book import kinds, Import tokens, Also email them an invitation, Save game state and the Library's Other accounts. A switch's label is the label it had; a hint under it says what On does, as before.
- Segmented controls are filled: a grey track, the chosen segment a shade lighter in full ink, the others plain. The shared constants (`SEGMENT_TRACK`, `SEGMENT_ON`, `SEGMENT_OFF`) carry it, so every segment follows; the map cards, the music source and the document format, which drew their own, use them now. Roll mode's Advantage and Disadvantage and the exhaustion levels keep their warning and danger colours.
- Frames around plain lists and settings go: the profile page (its sections are `SettingsCard`s, Danger Zone last in the danger colour), the system settings tab and the admin Library tab (flat sections with hairline rows), the sheet form and leftover files panels, the theme picker's groups, the book import's check list and the music lists. Cards stay where they show a real thing: sheet tiles, items, tokens, pictures, moods, themes and the now-playing card.
- One surface per role: the default Mistwarden palette is calm neutral warm greys (page, card, a darker well), the lilac kept as the accent. Two new tokens, `fill` and `fill-on`, give inputs, secondary buttons and segment tracks one fill and hover or the chosen segment one step lighter; dialogs and `glass-panel` cards are the opaque surface with a neutral hairline, and `paper` is the card surface in this theme. The first-paint defaults in `index.css` follow the new palette.
- Secondary buttons are soft filled with no visible border (style B), the dialog X a soft 44 px square whose ring shows for the keyboard only. Segments have one height everywhere: 36 px, 44 px on a touch screen with 16 px text there.
- Forms keep one type scale: field labels 14 px, hints 12 px, and a switch row among fields (`SettingsRow bare`) takes the same scale. The scene dialogs' Grid Settings is a flat section, Diagonal Movement a filled Flat | Alternating segment with both explanations in one hint, and the asset buttons sit in a full-width row under their label. The setup wizard, End Session and Configure periods lost their inner frames.

### Added (5E 2014: spell effect store, Bane, Barkskin, Haste, Slow, Dispel Magic, upcasting, paladin auras)
- Spells as instance data: a feature mapping of kind `spell` (key `spell:<name>`, no owner, stored as `*`) holds the one effect a spell puts on its targets, written with `PUT /api/admin/feature-mappings` or the MCP's `set_feature_mapping`. The Apply effect dialog reads the instance's spell mappings first, then the SRD table (`spellEffectFor`). Book spells go in only through the instance; the repository stays SRD 5.1.
- Effect kinds `minusDice` (a die taken off a roll: Bane's 1d4 on attacks and saves, shown on the attack row and rolled with the server's automatic saves beside Bless), `acFloor` (Barkskin: AC at least 16, a term of its own), `speedScale` (Haste ×2, Slow ×½ rounded down to 5 ft, Haste's lethargy ×0) and `aura` (a feature's zone, below). An effect may carry `onEnd`, an effect put on the same creature when it ends by any path (Haste's lethargy for the creature's next turn; none when time passes outside a fight).
- SRD rows: Bane, Barkskin, Haste (doubled speed, +2 AC, advantage on Dexterity saves, lethargy), Slow (half speed, −2 AC and Dexterity saves, its limits said at turn start, a Wisdom save at each turn end), Spiritual Weapon (an attack row, 1d8 + Wisdom force).
- Upcasting: a spell effect's `upcast` scales it with the slot (False Life and Aid +5 per level, Branding Smite +1d6 per level, Spiritual Weapon +1d8 per two levels, Hunter's Mark's longer duration). The Apply effect dialog has a Slot level select; the instance keeps the slot as `spellLevel`.
- Dispel Magic: `effect.dispel { id, slotLevel, casterCharacterId?, spellLevel?, checkBonus? }` ends one spell effect; above the slot's level it takes an ability check with the caster's spellcasting ability against DC 10 + the spell's level, rolled and posted by the server. Active effects rows have a Dispel action on a spell's effect (cast by the character selected on the map, else the sheet's own, with a 3rd-level slot).
- Aura of Protection (6th, 10 ft, 30 ft at 18th) and Aura of Courage (10th, immune to frightened) follow a paladin's token as zones without an area being placed, and are gone while the paladin is at 0 hit points or unconscious. New area effect `courage`.

### Added (5E optional rules: cover, flanking, feats, multiclassing; range)
- The Rules tab's At the table card has an Optional rules group (5E): Cover (off), Flanking (the DMG variant, off), Feats (on) and Multiclassing (on), one switch each. Stored in `Campaign.optionalRules` (a map; a rule left out has its default, so an existing campaign plays as it did, without cover), taken by `PUT /api/campaigns/:id` as `optionalRules` merged into what is stored, sent with `campaign.settings.updated`, and carried through export and import. Migration `20261214060000_campaign_optional_rules` (additive).
- Range on a weapon attack with a target picked in the roll menu: long range gives disadvantage, beyond long range the attack cannot be made (Auto does not roll it and says why; Suggest and By hand say it), and a ranged attack with a hostile creature that can act within 5 ft gives disadvantage. A thrown melee weapon is thrown at a target beyond its reach. The reasons follow Conditions on rolls.
- Cover (with Cover on): worked out from the attacker's best corner to the target's squares, through the map's walls (half for one or two blocked lines, three-quarters for three, total for four) and creatures between (half). The roll menu shows it as a pill ("Half cover +2 AC"), names it in the log, and has a None / Half / Three-quarters / Total choice to set it by hand; total cover rules the attack out like range. A Dexterity save against an area with dice gets +2 or +5 from cover traced from the area's point of origin.
- Flanking (with Flanking on, square grids): a melee attack has advantage when an ally that can act stands directly opposite across the target's space, Large targets included; shown as "Flanking: advantage".
- Effect kind `attackIgnore` (`ignore: 'longRange' | 'cover'`, on the attacks `on` names): no long-range disadvantage, or half and three-quarters cover ignored.
- Without Feats the builder and the level-up offer no feat in place of an ability score improvement and no extra feat; without Multiclassing the level-up lists only the character's own classes.

### Added (AI writing help for players)
- Players can ask the server's AI for a character backstory (a "Write with AI" button at the builder's Backstory field) and for a summary of a session note ("Summarize session": the player's own note and the chat and dice log lines that player could see, each on a switch). The draft is editable and nothing is saved unless the player uses it. The campaign settings get a Players section: "Players may use AI writing help" (off by default, locked when the server has no AI) and "Drafts per player per day" (10 by default, counted per UTC day, failed calls not counted). Every draft is kept (`AiDraft`) and the DM reads them under Drafts in the Notes panel; a player sees only their own through the API. New routes: `GET .../ai/player-help`, `POST .../ai/backstory`, `POST .../ai/session-summary`, `GET .../ai/drafts`. Migration `20261213150000_ai_player_drafts` (additive).

### Added (5E: an ended effect's temporary hit points, Song of Rest)
- Temporary hit points an effect granted (Heroism, False Life, a hand-made `tempHp` effect) go when the effect ends, however it ends (by hand, its rounds, a time pass or rest, a dropped concentration). Only while they are still its own: a sheet marks the grant it holds (`hp.temporaryFrom`), damage that took some leaves the rest to go, and a larger grant from another source (by hand or another effect) stays.
- `character.hitdice.spend` takes `heal: true`: the server rolls the Hit Die plus the Constitution modifier (logged as a `hitdie` roll) and the character regains that many hit points, never past the maximum. The first Hit Die spent since the sheet's last rest also gets the party's Song of Rest die (the largest among the characters the members play, by the Bard table), rolled once and logged; `songOfRestHeard` marks it had, and the sheet's next rest clears it. Without `heal` the event only counts the die down, as before.
- Every hit die Spend button uses it: the 5E sheet (campaign dialog and play page at its table) and the roll picker (map, initiative tracker, roster) send `heal: true` and roll nothing themselves, so the die is rolled once. The server files the roll as the client filed its own (expression as the pool writes it, "Spend a Hit Die (Class)", the public name, token and secrecy the client sends in `roll`), so the roll line reads the same; hit points change through `character.hp.updated`. Off a table (no campaign, not joined, or paused) the play page rolls on the page and saves the spend and the healing (no Song of Rest there).

### Added (effects: hit point maximum, sight, buff spells)
- The `hpMax` effect target is read through: the sheet and the roster show the stored maximum plus the effects' bonus (Aid: +5), healing stops there, the stored maximum never changes, and when the effect ends current hit points above the stored maximum are capped to it.
- A `sense` (darkvision) effect gives a token sight in the dark while it lasts: the token keeps a copy (`effectSightRadius`, never typed), the server sends by the farther of it and the token's own sight, the controller is sent that sight, and it goes when the effect ends.
- SRD 5.1 spell rows: Aid, Bless, Darkvision, Haste (+2 AC, advantage on Dexterity saves), Longstrider, Mage Armor, Shield of Faith. Left out for want of an effect kind: Bane, Barkskin, Haste's doubled speed and extra action.

### Added (5E effects: crit range, Extra Attack, Fighting Styles, Divine Health, Ki-Empowered Strikes)
- Effect kinds `critRange` (the lowest counts), `attackCount` (the highest counts, sources do not add up) and `magicStrikes`. Every worked-out attack row carries `critRange` where a feature lowers it, and each row made with the Attack action carries `attacksPerAction` (not the off-hand row); `isCriticalHit(d20, row.critRange)` is the check.
- SRD rows: Improved Critical (19-20) and Superior Critical (18-20) for the Champion where listed; Extra Attack by class level (Fighter 2/3/4 at 5/11/20; Barbarian, Monk, Paladin, Ranger 2 at 5); Archery (+2 ranged attack), Defense (+1 AC while wearing armor), Dueling (+2 melee damage with one melee weapon and no other weapon); Divine Health (Paladin 3, immune to disease, listed by `conditionImmunities`); Ki-Empowered Strikes (Monk 6: the unarmed strike row lists "magical (Ki-Empowered Strikes)", so a nonmagical resistance does not hold against it).
- Sheet tags `wearingArmor` and `oneMeleeWeaponOnly` for a modifier's `when`.

### Added (always-prepared feature spells; class-list filter in the level-up picker)
- `FeatureMapping.alwaysSpells` (`{ level, spells }[]`, by the feature's class level): the SRD table has Life Domain's Domain Spells and Oath of Devotion's Oath Spells. The level-up adds every group up to the class's new level as spell rows marked `alwaysPrepared` (the class's, not counted toward the prepared maximum), skipping a spell the sheet already has; undo takes them away with the level. A spell's level, ritual and concentration come from the campaign's spell library where it has the name, otherwise the level is the highest the class's own table gives at the group's level. Instance mappings accept the block (validated: 1 to 20 groups, levels 1 to 20, 1 to 10 names).
- The level-up's spell library picker offers only the spells on the list a feature's pick names (Bonus Cantrip: druid), beside the levelled class's own list, through `spellOnClassList`.

### Changed (Library › Items: filter bar, meta line, price slot)
- Robin approved the mockup on 13.12. The Kind, Rarity and Source filters are one bar of three equal segments (name and chevron on a small line, the value under it, 16 px, 14 px in a bar of 320 px or less), each opening a single-choice list as wide as the bar, with a colour dot per rarity, a check on the chosen row and "All ..." to clear it. A row's second line starts with the kind, then the details ("Armor | Heavy | AC 16", "Weapon | Sword") as whole parts of natural width, the short hairline between two; a part that does not fit wraps with its hairline to a second line. On the right two fixed slots: the rarity pill, then the price as plain text ("4,000 gp", "12.5k gp" from 10,000 gp, "1M gp" from 1,000,000 gp). The source pill is gone from the rows; the open row ends with "Source: <the book's title>". Library rows of the character builder are unchanged.

### Changed (token sizes follow feet)
- A creature's footprint is fixed in feet (Tiny 2.5, Small and Medium 5, Large 10, Huge 15, Gargantuan 20) and its size in squares is that over the map's feet per square: Tiny is half a square, and Large is one square on a 10 ft map. Tokens still store squares, so a token on a 5 ft map is exactly what it was and no stored value is rewritten. The creature library and the MCP `place_creature` convert on placement; changing a map's feet per square rescales every token on it to the same footprint in feet (kept around its centre, to quarters of a square), and a token's size can still be set by hand.
- A token's size may be a quarter of a square to ten, in quarters (0.25 to 10, step 0.25; whole sizes stored before are valid as they are). Token and creature templates take it in their size fields, the token menu offers ½ × ½, the Tiny option is in the Token Manager and the MCP `add_token` and `update_token` accept it.
- A token under a square snaps to half squares (four Tiny tokens stand in one square), also for a player on a map whose tokens snap; every other token snaps as before. The server checks the step per token (a player's Tiny token at x.5 is accepted, a Medium one still is not), and turning snapping on, a grid change and moving to another map keep a Tiny token on half squares. Distances still measure from the token's centre.
- The creature seed and the stat block import give Tiny creatures 0.5 (creatures already in a library keep the size they have).

### Added (per-campaign encumbrance switch)
- `Campaign.trackEncumbrance` (on by default, so every existing campaign is unchanged): the Rules tab's "At the table" card has a "Track encumbrance" pill. Off, the 5E sheet's Inventory hides the carried weight and capacity, and the Fantasy d20 sheet hides the Bulk summary, its encumbered state and each item's Bulk. A sheet without a campaign keeps showing them. Saved with the campaign settings, broadcast to the table, and carried through campaign export and import.

### Changed (settings pages: flat style)
- Robin chose this on 13.12. (style B): the campaign settings (Campaign and Rules tabs) lose their card frames. A section is a bold heading with its rows below, a hairline between rows and none above the first, 16 px above and below each row, the control at the right. The shared blocks (`SettingsCard`, `SettingsRow`, `SettingsSegRow`, `SettingsSplitRow`, `OnOff`) carry the look, so every settings board follows.
- On/Off settings are switches (44 by 26 track, accent fill when on): a real `role="switch"` button, 44 px high to the finger, answering Space and Enter. The ability score ways are four switches instead of four chips. Segment controls in a row sit on a filled track with the chosen segment filled, and their words are centred on the cap height. Small tags beside a label (Coming, With the rules build) are muted pills.
- The automation rules are rows with a label, a one-line note and the modes at the right instead of bordered tiles. The Rules tab runs in two independent columns from 1280 px (Automation on the right).
- Books in this campaign sits in the right column under Automation, one book per row, its switch in the same right-hand column as the other switches. The Damage resistances rule has no mode (nothing reads it; resistances always apply to a hit that names its damage type), so its tile says "Always on" and the "Coming" tag is gone. A field label sits 6 px above its field measured from the ink of its letters, descenders included (the delete confirmation was 2 px).

### Changed (spacing and radius onto the scale)
- Off-scale paddings, margins, gaps and radii move to the spacing scale (4, 6, 8, 12, 16, 20, 24; card padding 16 and 20) and the radius set, chosen per place. Rules: card padding `p-3.5` (14) becomes 16 (builder step cards, music cards); every other 14 px (`px-3.5`, `py-3.5`, `gap-x-3.5`, `mt-3.5` and so on: sheet panels, pills, buttons, row grids) becomes 12, so a panel's inset is equal on all sides and phones only shrink; the sheet frame's `sm:pt-3.5` becomes 16, its `pb-3.5` 12; 18 px (`px-4.5`, `gap-4.5`, `px-[18px]`) becomes 16; 22 px (`px-[22px]`) becomes 20 (the admin Library card from 1024 px up, as the card padding of 20 px); 11 px chip and row padding becomes 12; 5 and 7 px chip paddings become 6, a 7 or 9 px text-block margin or gap becomes 8; radius 9 and 0.5625rem become 10 (the radius of the sheet's chips, fields and buttons, as every other control), 15 becomes 14 (the sheet frame), 7 and 5 become 6. 91 class strings in 33 files.
- Left as they are: 3 px or smaller nudges, the 7 and 5.5 px dot alignments (`mt-[0.4375rem]`, `mt-[0.34375rem]`, `mt-[5px]`), the 15 px drag-handle offset in a 44 px box (`pt-[15px]`), the 7 and 9 px tree indents that line up with an icon, the 52, 54 and 68 px indents and the 5 px right padding the map manager's folder row computes from the card's border.

### Changed (builder: ring of an own entry follows the theme)
- The ring of an own (homebrew) class, species or background row in the builder was the default dark theme's brand colour written out as `rgb(169 155 224)`; it is now the theme's brand variable, so it follows the theme. Nothing changes on the default theme. This is the only colour in the frontend's components that bypassed the theme and is not data: the rest (class, school and rarity rings, coin discs, light, wall and grid presets, mood hues, theme defaults, canvas drawing, scrims) are colour data or drawing, and the Mapmaker, Fog, Walls and Lights panels are a documented fixed dark island (index.css `[data-scheme='light'] .gm-panels`, exempt in `themeTokens.test.ts`), so their stone and amber classes stay.

### Changed (type sizes on the scale)
- Robin chose this on 13.12.: 15 px text is now 16 px, and the half-pixel sizes move to the type set (10 to 14, 16, 18, 20 and up). Rules: 15 px becomes 16 px; 12.5 px becomes 13 px; 13.5 px becomes 14 px; 14.5 px becomes 14 px, except the sheet's row name (`ROW_NAME`), which becomes 16 px (14 px below 375 px width, where a name such as "Quarterstaff" no longer fits its inventory column and broke mid-word); 11.5 px becomes 12 px; 10.5 px becomes 11 px; 9.5 px becomes 10 px. The rem forms (0.9375rem and so on) follow the same rules. 95 class strings in 29 files; below 1920 px no text changes size by more than 1 px. At 1920 px and up the 14 uses written `text-[15px]` had no rem rule and stayed at 15 px while the page scaled; as 1rem they scale like every other size (15 px becomes 20 px there, the rem ones 18.75 px become 20 px). The dead rem rules for the old sizes are gone from index.css and the touch-screen form-control rule lists the new rem sizes.

### Changed (campaign settings: two tabs, one block)
- Campaign settings has two tabs, Campaign and Rules. Campaign holds General, Chat, Export, Members, Invitations and Delete campaign as cards; everything saves at once (a refused save is put back with a toast), there are no Save buttons. Members and invitations are library-style rows with fixed slots: role (the Role picker, or a pill), Make GM, Remove or Withdraw.
- Members and invitations: one slim role slot of one width in every row (a picker, or the GM and Invited pills, the label centred in the room left of a small chevron), 12 px between the name and the role, and one 44 px action slot: a ⋯ menu on a member's row to hand over the game or remove the member (Remove keeps its confirmation), the single Withdraw button on an invitation. The spectator reads Viewer on this page, in its dialogs and toasts (the stored role and the tooltips are unchanged). A name breaks only where it must: at spaces and hyphens, and a single word too long for the line goes on under itself.
- The ruleset, the rule parameters, the content policy and the books belong to the 5E system: the Create Campaign dialog (ruleset) and the Rules tab show them only for a 5E campaign, and what is stored stays untouched.
- `SettingsPage`, `SettingsCard`, `SettingsRow`, `SettingsSegRow` and `OnOff` (components/ui/SettingsBlocks) are the shared page, card and row; the Rules tab uses them too. On/Off pills and settings buttons are 44 px high.

### Changed (role names: DM and Dungeon Master)
- Robin chose this wording on 13.12.: the role that runs a campaign is shown as "DM" in short places (badges, pills, chips) and "Dungeon Master" in sentences and headings, in the app, in the server's messages and refusals, in the invitation email and in the user guides. The player role's badge reads "PC" and the spectator's "SP", each with its full name as title and label ("Player Character", "Spectator"). The stored values (`GM`, `PLAYER`, `SPECTATOR`), the API, the routes and the MCP tool names are unchanged.
- The Members tab and the invitation rows of the campaign settings page keep their old wording for now; a later change moves them.
- The two wording checks in `scripts/tests` follow: the system-names check no longer rejects "Dungeon Master" (the publisher's guide by that name still counts), and the wording check now holds the user guides to DM and Dungeon Master instead of rejecting DM.

### Added (Ioun Stones: SRD 5.1)
- An equipped and attuned Ioun Stone gives its static number: Protection +1 Armor Class, Mastery +1 proficiency bonus, Agility, Fortitude, Insight, Intellect, Leadership and Strength +2 to the ability score (to at most 20, a higher score stays). Written "Ioun Stone (Agility)" or "Ioun Stone of Agility". Absorption, Awareness, Greater Absorption, Regeneration, Reserve and Sustenance have no sheet number and are not mapped. New stat targets `score.<key>` and `proficiencyBonus` and a `max` on a `bonus` modifier: unlike `ability.<key>` (stored once at level-up) they are read on top of the stored value, in every modifier, save, skill, initiative, spell DC and the Strength check for armor. The score tile still shows the stored score.

### Fixed (Features heading)
- Features & Traits: the first group (e.g. "Wizard 9") sat right on the heading's hairline. The heading keeps its 8 px of air below the rule again, like every other sheet heading.

### Changed (sheet tiles, headers and the initiative list)
- Spellcasting: Concentrating and Arcane Recovery (Natural Recovery) are one tile per row at every width, the text (label, value, note) at the top left and the End or Recover button in a fixed slot at the right, centred on the text block. Spell Save DC and Spell Attack stay two-up. Before, all tiles shared one row from 40 rem and the buttons squeezed the text on a phone.
- Sheet headings (Spellcasting, Inventory, Features, Actions, Proficiencies and the spell level heads) keep 8 px of air above and below their hairline. The Features groups and the first spell row of a level follow, so the same holds under them. The level heads no longer have a fixed 40 px height.
- Initiative list: the small gold dot before the token symbol of the active combatant is gone. The active turn shows in the gold card and ring, and the banner above.

### Added (features give proficiencies and expertise: SRD 5.1)
- A feature mapping's `grants` (rules/effects/srdFeatures.ts `ProfGrant`, instance rows and the SRD table): skills, saving throws, tools, weapons, armor and languages given outright or for the player to pick, and expertise on a skill held. The level-up and the builder write them once into the sheet's flags and boxes, as the spells a feature teaches are written; nothing is evaluated later, so existing sheets stay as they are. Grants only add: what the sheet has stays, nothing is taken away, a name a box holds is not added twice, and every value stays editable by hand. A pick not made grants nothing.
- SRD rows: Expertise (Rogue, Bard), Bonus Proficiencies (College of Lore: three skills), Bonus Proficiency (Life Domain: heavy armor), Dwarven Combat Training, Tool Proficiency (Dwarf: one of three tools), Keen Senses, Menacing, Elf Weapon Training.
- A first level in a class other than the first gives the SRD's Multiclassing subset (`class:<class>:multiclass proficiencies`, which an instance row may add for a book's class): armor and weapons, thieves' tools, and one skill (the class's own list for Ranger and Rogue, any for Bard) and one instrument. No saving throws.
- The level-up's features step shows the choices as pills inside the card of the feature that gives them (a free line where the feature lists none) and the summary lists what was added; the builder's skills step shows them in a card "Given by features" only while a feature offers one. The stored total of a skill or save moves by the proficiency bonus the flag adds, so "Other" does not change. Undo takes the grants back like any other field of the level-up.

### Added (attack entries from features: SRD 5.1)
- A feature's `attack` modifier (effects/attacks.ts FeatureAttack) now also carries `properties`, `monkWeapons` and `when`. Its row appears in the sheet's existing attack list, the print view, the form PDF and the roll picker like any derived weapon row: best of the listed abilities, die by level (any formula, such as a class table), damage type, reach or range.
- Every sheet now lists an Unarmed Strike (SRD 5.1, Making an Attack): proficient, Strength to hit, 1 + the Strength modifier bludgeoning damage, after the weapon rows. A stored attack row of that name (or one made from it), or a feature's own Unarmed Strike, stands in its place.
- Monk Martial Arts: the unarmed strike and monk weapons (a shortsword, or a simple melee weapon with neither the two-handed nor the heavy property) use the higher of Strength and Dexterity, and the Martial Arts die (1d4, 1d6, 1d8, 1d10 at monk levels 1, 5, 11, 17) where it beats the weapon's own die. Only without body armor and shield, as the SRD says; with either, the plain unarmed strike stands. Previously the Martial Arts row ignored armor.
- Not covered: Dragonborn Breath Weapon is a saving throw, not an attack, and the sheet has no entry type for a save yet.

### Added (spell modifiers on a cast: SRD 5.1, passive part)
- A new modifier kind, `spellMod` (effects/spellMods.ts), with three actions: `damage` (an amount, such as an ability modifier, added to one damage roll of a spell that fits a school, a class spell list and a damage type), `heal` (extra hit points of a flat number plus the spell's level, to the creature healed or to the caster) and `maximize` (healing dice at their highest). SRD rows: Empowered Evocation (Intelligence modifier, wizard evocation spells), Elemental Affinity (Charisma modifier, spells of the draconic ancestry's type), Disciple of Life, Blessed Healer and Supreme Healing.
- Damage: a spell's damage chip on the Spells tab, and the damage a cast at a higher slot rolls, carry the bonus in the dice ("Damage 8d6+5 fire") and name it in the log line ("Fireball Damage (Empowered Evocation +5)"). It goes on the first damage roll that fits, the player has no choice to make. A spell the library does not give a school or class list for gets no bonus. The ancestry is read from a listed feature named for it ("Dragon Ancestor (Red)", "Elemental Affinity (Fire)"); without one Elemental Affinity adds nothing.
- Healing: the functions (`spellHealTerms`, `maximizesHealing`, `maximizeDice`) and the data are there, but no heal is rolled anywhere yet (the library reads damage only), so Disciple of Life, Blessed Healer and Supreme Healing change no roll until a healing roll exists. Potent Cantrip (half damage on a successful save) is not built: no saving-throw damage path exists.

### Added (death, stabilising, revival)
- Stable and dead stay read from the death save counters. `stabilize` (rules/hitPoints.ts) and `stabilizeSheet` give what a successful DC 10 Medicine check or Spare the Dying does to a dying sheet: both counters start over, three successes. A stable outcome now reads "stable (regains 1 hit point after 1d4 hours)" in the death save notice; the 1d4 hours is a line, not a clock.
- Revival spells as data (effects/revival.ts, SRD 5.1): Revivify (1 hit point), Raise Dead (1 hit point, -4), Resurrection (all hit points, -4), True Resurrection (all hit points). `reviveSheet` sets the hit points, clears the death saves and adds the penalty as one sheet effect, "Returned from death", with `bonus -4` on attack rolls, saving throws and ability checks (death saves included). The effect carries `fades: true`: each long rest takes 1 off it ("penalty -3") and it is gone at 0; it never ends by its `until`. Adding an effect by hand named "Raise Dead" or "Resurrection" gets the same penalty. Casting Spare the Dying, Gentle Repose or a revival spell adds a hint line in the log. No control calls `reviveSheet` or `stabilizeSheet` yet. Not built: the massive-damage instant death rule (excluded) and Harm's hit point maximum reduction (the model reads no `hpMax` modifier).

### Added (turn hooks of features: SRD 5.1)
- A feature carries a turn hook as a `turn` modifier (effects/turn.ts, run by services/featureTurn.ts beside the effect rows' own hooks, after the turn has passed). Survivor (Champion): at the start of the character's turn it heals 5 + Constitution modifier while it has more than 0 and no more than half its hit points, through the normal hit point change. Superior Inspiration (Bard 20) and Perfect Self (Monk 20): when the character rolls initiative with no uses of Bardic Inspiration left, or no ki points left, one use or 4 ki points go back (never more than were spent). Persistent Rage (Barbarian 15) ends the hint that comes at the end of a raging character's turn: the rage ends unless the character attacked a hostile creature or took damage since its last turn. Thief's Reflexes says at the combat's start that the character takes a second turn at its initiative minus 10.
- Results are posted as `effect.hook` notices to the GM and the character's owner, shaped as a turn hook of an effect's ('Survivor: heals 8'). The campaign's `effectClock` setting `manual` (the Table preset) only says what to do by hand; `suggest` and `auto` change the sheet. The same rule now holds for the heal and damage hooks of effect rows (they wrote regardless before). Temporary hit points keep following `effects`.
- SRD spell effects (`srdSpellEffect`, only reachable by `effect.apply` so far): Regenerate heals 1 hit point at the start of each of the target's turns for an hour; Time Stop, Blink and Delayed Blast Fireball only say their line at the end of the turn (1d4 + 1 turns in a row, the d20 for the Ethereal Plane, the bead's 1d6 growth). The tracker plays no extra turn.
- Not covered: Frenzy's exhaustion when a rage ends (the rage's end is not tracked), the rage state itself is the active effect named Rage, and a turn of a token with no character sheet has no feature hooks.

### Added (SRD 5.1 feature data for uses, pools and riders)
- SRD mapping rows: Divine Sense (1 + Charisma modifier uses, long rest) and Cleansing Touch (Charisma modifier, at least 1; Paladin 14); Wholeness of Body (one use, long rest); Improved Divine Smite (1d8 rider, Paladin 11); Divine Strike of the Life Domain (1d8, 2d8 from 14th level, once a turn); Colossus Slayer (1d8 once a turn, listed as "Hunter's Prey: Colossus Slayer"); Foe Slayer (Wisdom modifier rider, once a turn, Ranger 20); Channel Divinity: Preserve Life (pool of 5 x cleric level); Font of Inspiration (a short rest gives back spent Bardic Inspiration uses). Indomitable was already mapped.
- A damage rider's `bonus` may be an ability modifier (`{ ability: 'wis' }`), read and validated like the other riders; the `regain` rest hook gives back spent uses where the named feature has no pool.
- Origin lookup: a feature whose name is another feature's whole name ("Channel Divinity: Preserve Life" of a domain) is no longer ambiguous with the class feature it starts with ("Channel Divinity").

### Added (resistance, immunity and vulnerability on a typed hit: SRD 5.1)
- `character.hp.update` takes an optional `damageType` (one of the 13) and `magical`. A 5E character's resistances, immunities and vulnerabilities (`resist` modifiers, effects/res.ts) then act on the damage inside the same locked transaction, after every other change and before the buffer pool, temporary hit points and hit points: resistance halves (rounded down), vulnerability doubles, immunity takes all, several of one kind count once, immunity wins, and a resistance with a vulnerability to the same type apply in the SRD's order, halved (rounded down) and then doubled (7 is 6). A `nonmagical` resistance (Stoneskin) does not hold against a magical hit. Damage with no type is never changed; the concentration save and the death save follow the damage the character really took. The broadcast `character.hp.updated` carries `defense` (type, level, from, to, sources), left out where an effect hidden from the players is among its sources. With the campaign's `effects` setting on manual the damage goes in as sent and `defense.applied` is false (only said). A typed turn hook of an effect (`{ damage, type }`) meets the same defenses and its notice says so.
- Sources, all from the sheet or the table: SRD features Dwarven Resilience (poison), Hellish Resistance (fire), Purity of Body (poison immunity, Monk 10), Nature's Ward (poison immunity), the Dragonborn's Damage Resistance (the ancestry named in the race or a listed Draconic Ancestry feature), an active effect added by name (Rage, Empty Body, Stoneskin, Protection from Poison, Mind Blank, Protection from Energy (fire) and the other four types) unless it lists modifiers of its own, an item's own effects, and the table's effects on the character (`effect.apply`, including the same spells as `srdSpellEffect`).
- The sheet's own damage move (`changeHitPointsWithDeathSaves`) takes the same optional hit type, with the table's effects on the character.

### Added (random tables on a cast)
- Casting Confusion, Prismatic Spray or Reincarnate rolls the spell's SRD 5.1 table (d10 behavior, d8 ray, d100 form) after the cast line and posts the row as a normal log line ("rolls Prismatic Spray ray · 1d8 = 3: Yellow, ..."). Tables are data in effects/srdTables.ts (`spellTable`, `tableResult`). Where the campaign's `effects` rule is `manual`, or nothing can be rolled, the line only gives the table. The Wild Magic Surge table is not in the SRD 5.1 and is left out. Confusion's table is rolled once at the cast, not per target per turn, and a Prismatic Spray 8 only says to roll twice more.

### Added (temporary hit points from effects, buffer pools, class spell lists)
- The effect model gains the `tempHp` modifier (an amount, dice, or both: False Life is 1d4 + 4) and the turn-hook action `{ tempHp }` (Heroism, at each of the target's turns). When a row goes into force (`effect.apply`, or the GM accepting a proposal) the server rolls the number once, from the source character's sheet where there is one, and gives the same number to every target. A character takes them as they stand in the rules: never added to what it has, the higher of the two stays (`grantTemporaryHitPoints`), written under the row's lock and sent as `character.hp.updated`. A token with no sheet, and any target where the campaign's `effects` setting is `manual` (the Table preset), is only told to the GM and the owner (`effect.hook`: "gains 7 temporary hit points (apply by hand)"). `suggest` and `auto` both give them: a proposal on another creature already waits for the GM. For a hidden effect the owner is told only "Temporary hit points: gains N temporary hit points", never its name.
- SRD 5.1 spell effects as data (`srdSpellEffect`, effects/srdSpells.ts): False Life and Heroism, not yet upcast, and Heroism does not take its temporary hit points back when it ends.
- The `absorb` modifier marks a feature's own pool (the `pool` block: maximum, spending, recharge as for ki) as a buffer: damage meets it before temporary hit points and hit points (Arcane Ward). Healing never refills it. It acts in the server's hit point change (`character.hp.update`, an effect's turn hook) and in the sheet's own damage move (`changeHitPoints`), except where `effects` is `manual`. Damage the pool took owes no death save and no concentration save, and open sheets are sent the spent pool as a sheet change. No SRD feature uses it yet: it is data an instance or a sheet gives a feature.
- Spells carry the class lists they are on: `SpellTemplate.classes` (migration `20261213090000_spell_classes`, a text array, empty for none known). The SRD seed reads them from Open5e's `dnd_class` (the eight spellcasting classes only), the Markdown import from an optional `**Classes:** Bard, Wizard` header line, the Spell Library routes, campaign archives, the spell list and the MCP `list_spells` carry them, and the frontend has `spellOnClassList` for a picker's class filter. A re-seed fills the lists of spells already stored.

### Fixed (touch text 16 px, level-up spell tiles)
- On a touch screen the 5E sheet's Overview/Spells tabs, Cast buttons, spell filter chips, skill rows and the "prepared" button are 16 px (mouse sizes unchanged); a section heading wraps its note instead of squeezing it. Inventory rows on touch: a narrower gap and a 92 px action slot leave the name room, so names such as "Quarterstaff" wrap at word boundaries only (they broke mid-word since the 16 px Equipped pill), and an item's "N / M charges" sits on its own line at 16 px.
- Level-up spell step: the tile row fills the width (an odd last tile spans two columns on a phone, rows stretch from 640 px), tiles keep "Cantrips known" on one line at 360 px, and the footer separator has equal space above and below.

### Added (features give numbers and rolls: SRD 5.1)
- **Numbers.** A feature's proficiency is a term of the breakdown with its name, after "Other": Jack of All Trades (half the proficiency bonus, rounded down) on every skill, plain ability check and initiative without proficiency; Remarkable Athlete (rounded up) on Strength, Dexterity and Constitution; Slippery Mind (Wisdom saves) and Diamond Soul (all saves). Proficiencies do not stack: the best counts, and nothing is added where the sheet is proficient already. A plain ability check roll, a custom skill and the Initiative breakdown now add the `check.*` and `initiative` effect bonuses too (a Stone of Good Luck's +1 counts on a Strength check, and on a death saving throw: the server adds it to the d20, a hand-rolled one included, and it counts towards the 10 but never changes a natural 1 or 20). Draconic Resilience: 13 + Dexterity as the Armor Class without armor, where that is higher.
- **Initiative** is Dexterity, "Other", then the terms of effects. The stored `initiative` stays the total without them (the builder, the level-up and the editor write it so), because a stored total is read back as "Other" and would count a term twice. A Jack of All Trades typed into "Other" by hand now counts twice: the feature re-sync's dry run lists initiative with the saves and skills where a term meets a typed "Other".
- **Levels.** The level-up adds the hit points a feature gives per level (Draconic Resilience, +1 per sorcerer level; Dwarven Toughness, +1 per level) to the hit point gain, and Primal Champion raises Strength and Constitution by 4 (to at most 24) when the 20th barbarian level is taken. Both are applied once, as the level is taken; a sheet that has the feature already is not changed, and nothing is added to a stored maximum or score on read.
- **Rolls.** What features give a roll counts with the conditions: Feral Instinct (advantage on initiative, also in the initiative the server rolls) and Elusive (no advantage on attacks against the rogue, `noAdv`; nothing builds that roll with a sheet's modifiers yet). A reason that waits on a context the sheet cannot know (Danger Sense, Supreme Sneak, Brave, Fey Ancestry, Dwarven Resilience, Gnome Cunning), a floor (Reliable Talent: a d20 counts as at least 10 on a check with proficiency; Indomitable Might: a Strength check totals at least the Strength score) and no advantage are never counted: the roll's breakdown, shown before it is rolled, says them ("Advantage against magic: Gnome Cunning"), and the dice are rolled as they were. `RollSituation.context` carries tags the table says hold, and the reason then counts (nothing in the roll menu sets it yet). A custom skill (a tool) takes half proficiency and bonuses to checks, and tells Reliable Talent whether it is proficient.
- Skill rolls carry their skill and ability and the initiative roll its own marker, so a feature can name one. New context tags: `vsSeenEffect`, `movedHalfSpeed`, `withProficiency` (decided from the sheet for a skill, never asked). The `minRoll`, `roll` (`noAdv`) and `proficiency` (`halfUp`) modifier kinds and `ability.*`/`hpMaxPerLevel` bonuses are evaluated. Features of books get their mappings from the instance's feature mappings, not from the repository.

### Added (5E 2014 automation, stage 2: dice actions after a roll)
- A feature's `die` block (`DieAction`, rules/fifthEdition.ts, a pair): roll a die and add it to a roll (`add`), take it off another creature's roll (`reduce`, `whose: 'other'`), count a check's or save's d20 as 20 (`set20`), or roll the d20 test again with the new roll counting (`reroll`). The die is a size or follows a class level; the cost is the feature's own pool points (`amount`, 1 where not given), else one of its uses, or one use of another feature by name (`from`). Read, validated and stored like the other blocks (`blocksMode.die`, the feature re-sync and the level-up keep its counters); a pool die is a feature with a `pool` and a `die`.
- An action is a roll of its own, never an edit of a roll already made: pick it in the roll menu on the same stat once the roll is seen. `dice.roll` takes `dieAction { characterId, featureIndex, featureName }` and the roll's `kind`: the server reads the die off the feature, pays in the transaction that stores the roll (refused with none left, for a roll the action does not name, or beside another spend) and rolls it alone, naming it ("Athletics Check (+d10 ...)", "(-d6 ...)"), or rolls the plain d20 test with 20 as its d20. Reroll rules never apply to a die rolled alone. Without a table: `POST /api/characters/:id/feature-dice/spend` pays a die action or an extra d20, and the page rolls what it is told. A die taken off or added to another creature's roll has no menu row yet (rolled by the same request); nothing in the sheet offers it.
- The roll menu (SheetRollPopup) lists, under the modes and unless the campaign keeps conditions on rolls by hand (`conditionsOnRolls` is not `manual`; the Table preset is all manual): the sheet's usable dice actions, the dice granted to the sheet that fit the roll, and the extra d20 of a feature with a use left (a plain d20 test). Granted dice and extra d20s had a server path but no menu row until now. A granted die from the menu is rolled alone, like a feature's die (`grantedDie.alone`), so it is added once the roll is seen; the older request, without `alone`, still adds it to the roll. Under `manual` the roll's note lists what could be added, and nothing is spent. The menu is as tall as the screen at most and scrolls.
- A die rolled beside an attack no longer clears the pre-set critical hit of the attack before it.
- A granted die can name the rolls it fits (`GrantedDie.on`): the server refuses it on another roll and keeps it. `character.die.grant` takes `spell` in place of a feature for the SRD cantrips that give a die: Guidance (d4, checks) and Resistance (d4, saves), to a giver who knows the cantrip, spending nothing.
- SRD 5.1 as data: Stroke of Luck (a check's d20 counts as 20, once until a short rest), Dark One's Own Luck (+d10 on a check or save, once until a short rest), Peerless Skill (+ a Bardic Inspiration die on a check, for a use of it), Cutting Words (- a Bardic Inspiration die from another creature's attack, check or damage roll, for a use of it), Indomitable (a failed save rolled again and the new roll counts, uses by fighter level; a reroll, not an extra d20 to pick from). Instance mappings carry a `die` block like the others (`PUT /api/admin/feature-mappings`, the MCP's `set_feature_mapping`): the feature re-sync writes it computed, keeping spent points.

### Added (5E 2014 automation, stage 2: rest hooks, casting subclasses, spells a feature teaches)
- Rest hooks, as a modifier of kind `rest` in the effect model (`effects/rest.ts`), read from the SRD table, a feature's own effects or an instance mapping: `regain` (points back to a pool in a short rest), `slots` (an action that gives spent slots back, once until a long rest), `heal` (extra healing once for each creature that spends Hit Dice in a short rest) and `hitDie` (a Hit Die heals at least a multiple of the Constitution modifier, at least 2).
- SRD 5.1 as data: Sorcerous Restoration (4 sorcery points back in a short rest, from 20th level; `takeRest` applies it and lists it), Eldritch Master (every spent Pact Magic slot back, once until a long rest), Song of Rest (the bard's die, `restHealDice`, named in a short rest's changes), and Arcane Recovery and Natural Recovery, which now read their budget and highest slot from the same hook instead of a fixed list in code (same numbers). The existing recovery picker offers Eldritch Master too.
- A subclass can carry its own casting (`progression.spellcasting`: caster kind, ability, cantrips and spells known by class level). A class that casts nothing (a third caster's) then takes slots from the third-caster table, the ability and the counts at the level-up, and the level-up wizard and the builder's spell step read the subclass. Data only: no subclass names in the code.
- A mapping can say what a feature lets a character learn (`learn`: spells to pick by count, level and class list, and cantrips given outright). The level-up adds the cantrips it gives (not already known), and the spell step shows the pick ("Bonus Cantrip: choose 1 cantrip from the Druid list") with the library's level filter set. The SRD's Circle of the Land Bonus Cantrip is mapped.
- A short rest's hooks follow the campaign's "Durations and round clock" setting (`effectClock`, `auto` where unset): only `auto` writes the sheet (Sorcerous Restoration); `suggest` and `manual` list what to do by hand, as does Song of Rest's extra die.
- A feature's name finds its mapping whatever trails it: "Arcane Recovery (1/day)", "(PHB)" or "Natural Recovery." (a trailing full stop is ignored by `baseFeatureName`), and a sheet that lists a feature as its bare name is read by the evaluation as well.
- Not done: the spell library has no class lists yet, so the pick cannot filter by list (it is shown, not applied); the wizard reads SRD mappings only until a read route for the instance's mappings exists.

### Added (feature mappings on the instance, and the feature re-sync)
- `FeatureMapping` (new table): what a library feature or item does on this instance, in the SRD table's shape (uses, pool, grant, reroll, rider, effects), keyed by kind, owner and name rather than by a library row, so it outlasts a book's delete-by-tag, its re-import and an SRD re-seed. Book data stays on the instance. Admins write it through `PUT /api/admin/feature-mappings` (`mapping: null` deletes) and read it through `GET /api/admin/feature-mappings`, and the MCP's new `set_feature_mapping` and `list_feature_mappings`.
- `POST /api/characters/:id/feature-sync` with `dryRun` (the character's owner, or the GM of its campaign; another player or a spectator is told it is not there): gives each feature without an origin its origin, read off the sheet and the library (one owner found, else it is listed and left alone, as is a name listed twice), then writes its mapping's blocks (the instance's before the SRD's) wherever a block is computed. A block set by hand stays as it is, byte for byte, and is marked manual; spent uses and pool points are kept; a second run changes nothing. The answer lists the changes, the features left alone, and the saves and skills where an effect term is counted beside a typed "Other" (a Ring of Protection +1 typed in by hand counts twice).
- The level-up and the character builder write each new feature's origin (class, subclass, species, background, feat) and its SRD mapping's blocks, marked computed. Undoing a level-up also finds a feature whose pool was spent since.

### Added (magic items: fixed bonuses)
- `ItemTemplate.bonus`: a magic item's bonus, a whole number from -5 to +5, or null (migration `20261212160000_item_bonus`, a nullable column; validators/items.ts). The Markdown item import (`import_items_markdown` and the admin import) reads it from a "+N" in the name ("+1 Longsword", "Longsword, +2", "+3 Shield"); a name with several ("Weapon, +1, +2, or +3") has none. The library list and item answers carry it; a campaign archive keeps it. Rows imported before stay null until imported again: every reader falls back to the name, so no backfill script.
- One name parser for both (`magicNameBonus`, effects/attacks.ts). An attack takes the library item's bonus before the name's (-5 to +5).
- Armor Class: a worn armor or shield (equipped, attuned where it asks) with a "+N" in its name adds it as a term of its own ("+1 Chain Mail (magic)"), only where the row sets no bonus itself: a row's `acBonus`, or its `armor.bonus` (set by hand, or from a library item's `bonus` through `armorOf`, which reads only plain armor table rows), wins and the name is not read, so nothing counts twice.
- Changed: a worn row with no armor data now counts as the SRD armor its name gives, a "+N" aside (`srdArmorByName`, as the character builder and the equip check already read it): "+1 Chain Mail" is 16 + 1, and a plain "Chain mail" row without data now counts too (16) instead of being flagged as armor without data. A row whose name is no SRD armor is flagged as before.
- SRD 5.1 items in the mapping table: Cloak of Protection (+1 AC, +1 saves), Bracers of Defense (+2 AC with no armor and no shield), Stone of Good Luck (+1 ability checks, skill checks and saves). An item row's mapping is now found by its base name, so "Stone of Good Luck (Luckstone)" matches.

### Added (instance mappings and library origins for every signed-in user)
- `GET /api/feature-mappings` (any signed-in user, read only): the instance's mappings as kind, owner, name and mapping, without the admin fields. `GET /api/feature-mappings/origins`: the library rows a sheet's class, subclass, species and background names point at, in the shape the re-sync's `inferOrigin` reads (one service function with the re-sync's own, `originLibraryOf`); the rows are the ones the library's own read routes list for that reader (a campaign's listed sources and own rows for its members, 403 for anyone else, the instance's alone without a campaign), names and feature names only.
- The level-up wizard and the character builder read the instance's mappings through that route, before the SRD table (the SRD table alone while they load or if the read fails).
- Features & Traits: a feature with no stored origin and no library pointer is placed by the library (`inferOrigin`): Reckless Attack and Danger Sense land under the Barbarian, a book's features under their class, subclass, species or background. A name two of the sheet's classes list, or one the sheet lists twice, is never guessed: it stays where the SRD table or Other had it. While the library is loading or offline the groups use the SRD table as before. Instance mappings only act once the FeatureMapping table has rows.

### Fixed (small fixes: touch chips, party overview, feature groups, expired proposals)
- 5E sheet chips (roll chips, the attack "Auto" tag, rest and edit buttons), the Normal/Advantage/Disadvantage segments, the toggle and row pills (Inspired, Equip), the row action and tile pills and the saving-throw tiles set their text at 16 px on a touch screen (`pointer: coarse`), as well as the 44 px height they had; a mouse sees them as before. Done in their shared classes (the segments also take tighter tracking and padding on touch, so "Disadvantage" has room in a third of 360 px). Still smaller on touch: the Overview/Spells tabs, the spell filter chips and the Cast buttons.
- GM party overview: a long name or a multiclass line ("Wizard 5 / Cleric 2 / ...") wraps in its card instead of being cut off; the cards of a row keep their rows aligned.
- Features & Traits: a mapped SRD feature with no stored origin and no library pointer (Rage, Sneak Attack, Lucky ...) is grouped under the sheet's own class, subclass, species or background that the SRD mapping names, instead of "Other". Two possible owners, or none, still leave it in "Other".
- An expired effect proposal that is deleted by a state request or by a refused apply now sends the updated effects to the whole campaign, not only to whoever asked.

### Added (sheet: attacks worked out, critical hits)
- The 5E sheet's Actions list shows a row for each equipped weapon (attuned where it asks) beside the stored attack rows, in the same layout: its dice, damage type and properties from its Item Library item, or without one from the SRD 5.1 weapon table by name (`srdWeaponByName`, "Crossbow, light" and plurals read). Strength in melee and for a thrown weapon, Dexterity at range, the higher of the two with finesse; the proficiency bonus unless the equip check says not proficient; a magic bonus in the name ("+1 Longsword"); the effects' `attack.*` and `damage.*` bonuses. A versatile weapon shows its two-handed damage as a further damage line. Bless's dice are named, never counted in the number; riders are named and offered as today, never added. Pure, in `utils/rules/effects/attacks.ts` (`deriveAttacks`, byte-identical on both sides).
- Worked-out rows are shown live and never stored. An equipped weapon that already has a stored attack row (by its name, or made manual from it) shows that row only, so an existing sheet looks the same unless it holds an equipped weapon with no attack row. No migration.
- Each worked-out row has an **Auto** tag: what the bonus to hit and the damage are made of, where the dice come from, and **Make manual**, which writes the row into the sheet's `attacks[]` with `derivedFrom` (inventory row, library item, or feature) and `mode: 'manual'`, to be changed by hand from then on.
- A feature may give an attack: the `attack` modifier kind (name, abilities, die, damage type, range). Martial Arts is the SRD example: an unarmed strike with the higher of Strength and Dexterity and the Monk table's Martial Arts die.
- Critical hits: after a natural 20 on an attack rolled from the sheet, its damage chips roll every die twice and never the flat bonus (`critExpression`: "1d8+3" → "2d8+3"), named "Longsword Damage (Critical)" in the log. In the campaign's sheet viewer and on the play page (at the table or rolled in the browser).
- A magic weapon's bonus: the library item's own number where it holds one (`ItemTemplate.bonus`), else one written in the name ("+1 Longsword", "+2 Shortbow").
- The worked-out attacks are also on the print view, in the Form PDF and in the roll picker, in the order and with the numbers of the Actions list (stored rows first, then the worked-out rows no stored row stands for). Weapons linked to the Item Library are read through it on the print page and in the picker.
- Two-weapon fighting (SRD 5.1): with two equipped light melee weapons (the inventory marks no hand, so the first two), the second also gets an **Off-hand** row, a bonus action, with no ability modifier in its damage unless that is negative. With the Two-Weapon Fighting fighting style (the `offhandAbility` modifier kind, mapped from the feature of that name) the modifier is added. A shield in use takes a hand, so it gives no Off-hand row. An Off-hand row is no Opportunity Attack; made manual, it keeps `derivedFrom.feature: "Off-hand"`.

### Changed (Rules tab: automation presets and rule tiles)
- The Automation card opens with a preset: Digital (every rule Auto, dice in the app), Hybrid (dice at the table, slots, ammunition and durations Auto, combat rules Suggest, conditions and death saves Auto) and Table (every rule By hand, dice at the table). A preset saves every setting at once; the preset shown is derived from the stored values, and any single change reads Custom. A campaign that never chose reads Custom with its old defaults unchanged.
- The rules sit in groups (Dice, Bookkeeping, Combat, Effects) as tiles with a one-line note, the segments under the text and a "Coming" tag on rules nothing reads yet; 1, 2 or 3 columns by width.
- `Campaign.automation` accepts `effectClock`, `damageDefenses`, `opportunityAttacks`, `reactions` and `effects` (auto, suggest, manual) and `dice` (app, table), all optional. Stored and shown only so far; no migration (the field is JSON).

### Added (effects at the table: the store and the round clock)
- An effect that ends by itself or comes from another creature is a stored row (`ActiveEffect`), not part of a sheet: a whole-sheet save can neither drop it nor bring it back. A row is on a character (every token bound to it shows it) or on a token with no character, and carries a round clock, a concentration link, who applied it and where it came from. A character's own hand effects (`activeEffects` on the sheet) are unchanged and still work without a campaign.
- `effect.apply`, `effect.end`, `effect.accept` and `effects.request_state`. The GM applies any effect to anyone, hidden ones included. A player applies only from a character of their own, to what the server sends them (not a hidden token, not an obscured token they do not control), never hidden. On a creature they do not control the new campaign setting **Effects on others** (`automation.effects`, in Rules, Automation) decides: Automatic applies it, Suggest (the default) holds it for the GM to accept, By hand refuses it. The GM, whoever applied it, the owner of its source and the owner or controller of its target may end it.
- A proposal the GM has not accepted within 10 minutes expires: it is deleted the next time the effects are sent, a proposal is made or one is accepted (no timer), accepting it is refused with "That proposal has expired.", and it no longer counts toward the player's 10 waiting proposals.
- `effects.state` is sent to each member as they may see it: a player gets no hidden row, no turn hooks, no ids of who applied it, and the source named "Unknown" where the creature it came from is not one they are sent. A campaign archive carries no row.
- The round clock: each turn start of the effect's clock token (the caster's, unless the GM names one) counts a round, and the effect ends at 0; where the clock token is not in the order it counts when the round wraps. Turn hooks run at the start or end of a turn: a heal or damage on a character goes through its hit point change, the others are said to the GM and the target's owner (`effect.hook`).
- **Pass time** (`time.pass`, GM only): minutes at ten rounds each, or a short rest (an hour) or long rest (eight), which also ends what lasts until it.
- A failed concentration save in the campaign's automatic mode, or a sheet that stops concentrating, ends every effect the concentration held, on every character and token, in one transaction. A deleted token or map, and a character taken out of or moved from its campaign, take their effects with them.
- The sheet's Active Effects list and the token card list the effects with what is left of each and an End button. The GM's Party panel has a Pass time control.
- `npcStatValue` (the effect rules, both sides): an NPC's stat block Armor Class, walking speed and saving throws with the bonuses of the effects on it, each a term named after its source.

### Added (sheet: effect core, definitions and evaluation)
- One effect model for 5E in `utils/rules/effects/` (a duplicated directory, byte-identical in backend and frontend, one parity test over it): an `Effect` is a name, a source and modifiers (`bonus`, `set`, `roll`, and the kinds later steps evaluate: `minRoll`, `resist`, `conditionImmunity`, `proficiency`, `sense`, `spell`, `rider`, `reroll`), with formulas over class levels, ability modifiers, the proficiency bonus and the total level. The server checks them (`validators/effects.ts`).
- One SRD mapping table (`SRD_FEATURES`, keyed `kind:owner:name`, SRD 5.1 names only) replaces the two name-keyed tables: the uses a known feature starts with (`knownFeatureUses`) and the blocks offered for a feature (`srdFeatureBlocks`) now read from it, with the same results.
- Unarmored Defense (Barbarian, Monk), Fast Movement and Unarmored Movement are data in that table instead of code, applied while the sheet has the class (from the level where they come), as before. Every Armor Class, speed, save, skill and spell number of the stored-sheet fixtures and of a grid of class, level, armor and effect shapes is unchanged, terms included (a snapshot recorded before the move).
- The Armor Class, speed, save, skill, spell save DC and spell attack breakdowns count effects: each term is named after its source. They take an optional list of modifiers and, without one, count the sheet's own (its classes, features, active effects and items in use). An active effect's `acBase` and `acBonus` are read through as before, and an active effect may carry `modifiers`. Roll modes take `extra` reasons from effects.
- Ring of Protection (SRD) as an item mapping: while equipped, and attuned where the row asks, it adds +1 to the Armor Class and to every saving throw, each a term "Ring of Protection". A row with its own typed `acBonus` keeps that as its Armor Class bonus (no double count); `effectsOff` on the row switches the mapping off. A player who typed the ring's +1 into a save's Other sees it twice until they clear it.
- A feature entry may carry `effects` (its own copy, used instead of the mapping), `origin` (`kind`, `owner`, `level`) and `blocksMode` (computed or manual per block); nothing writes them yet. The MCP's `get_character` names the new fields.

### Changed (Party overview)
- The GM's **Party overview** follows `docs/mockups/gm-overview.html`. Inspiration and Approve level are pills (TogglePill's look: 44 px and 16 px text on a touch screen), their text centred on its cap height and their icons drawn at one height. With the campaign's **Inspiration as points** the card shows the count between − and +, saved through the same character update as before. The whole name row (44 px) opens the sheet. The yes/no pill beside the name is gone, since the Inspiration pill shows the same. "4 PCs" and "Approval on" sit on a line of their own under the title at every width, so a phone shows them too (Modal's new `titleBelow`). Values are one size with lining figures ("36/44"), labels on one top line. Spell slots are the sheet's slot strip, read-only, in the character's colour. Every card has the same rows, with "None" and "No spell slots" where there is nothing, so cards side by side line up. No route or stored data changed.

### Changed (Documents: the row highlight)
- A Documents row under the pointer gets a rounded fill that sits inside the row's own space: 6 px in front of the icon and from the folder's guide line, 6 px past the ⋯ slot and 4 px in from the top and bottom, instead of a fill that ran to the panel's edge. Nothing in the row moves. Rows in a folder sit 4 px further from the guide line to make room.

### Added (sheet: spell slots by caster kind, edition and multiclass)
- The slot rules are pure functions in `rules/fifthEdition.ts` with the SRD tables as data, each checked against the SRD 5.1 and SRD 5.2 text: full, half (from 2nd level in 2014, from 1st in 2024), third (a generic kind, in neither SRD), Pact Magic and the Multiclass Spellcaster table, used only where two or more classes have the Spellcasting feature. Half casters count half their levels rounded down (2014) or up (2024), each class on its own; warlock levels never count. A level-up reads the campaign's edition (the builder too).
- Pact slots are a pool of their own (`spellcasting.pactSlots: { total, expended, level }`), back on a short or a long rest, and cast either class's spells; a cast at their level spends a pact slot first. The Mystic Arcanum features get one use each, back on a long rest. No migration: a sheet keeps its stored slots until its next level-up, and a sheet without `pactSlots` behaves as before (an older warlock's pact slots stay among the others until then, spent ones kept spent when they move).
- Font of Magic (SRD 5.1 and 5.2) on the sorcery-point pool, as functions only (no button yet, as the pools have none): `createSlotFromPoints` spends 2/3/5/6/7 points for a slot of 1st to 5th level (2024 also needs sorcerer level 2/3/5/7/9) and records it in `spellcasting.createdSlots`; `slotToPoints` spends a slot for points equal to its level; a long rest takes the created slots away again.
- Every reader of the slots counts the pact pool kept apart: the Pact chip's tag names its level ("PACT 3"), the spell list shows the pact slots under their level, Arcane Recovery and Natural Recovery offer spent pact slots at their level, a damage rider that spends a slot (Divine Smite) can spend a pact slot, the GM overview shows "Pact L3", the print sheet "Pact (3)", the PDF form counts them in their level's box, and the MCP's `get_character` names `pactSlots`.
- `slotsMode` (computed, also where absent, or manual): a slot total typed in the editor is kept by later level-ups, and **Set by level-ups** hands the totals back to them. The editor has a Pact slots box; the slot strip, the GM overview and the print sheet show a Pact chip, the PDF form counts pact slots in their level's box.
- A druid's Natural Recovery (SRD Circle of the Land) works as Arcane Recovery does: slot levels up to half the druid level rounded up, none above 5th, once a long rest.
- The slot chips keep one column of the phone grid at any count, every pip a 44 px target: a pip per slot up to four, more as the number with its stepper (it used to draw up to eight across two columns). The pact pool is a **Pact** chip after the levels: a PACT tag in the gem's place, drawn like the gem, with two pips, more as the number. The level number sits 1.25 px higher in the gem, on the kite's wide upper body.
- Spell rows may name their `class`; the prepared maximum then also lists each prepared class's own maximum (`byClass`), as if single-classed. `slotChips(sheet)` lists the slots for a chip grid, a `Pact` chip included.

### Changed (Library rows: grey second line, line icons)
- The second line of a Library row (Options, Creatures, Spells, Items, Tokens) is grey and regular weight (13 px, 6 px under the name) in fixed columns, each as wide as its longest value, with a 1 x 14 px hairline in front of a column only where a value stands to its left. The source pill sits in a fixed slot (at least 48 px, 28 px high, grey), and the search fields lose their ellipsis ("Search species").
- Options: species are size | speed | first movement or sense ("Fly 50 ft", "Darkvision"; "Medium" for a species with no size), classes hit die | caster kind (No spells, Half caster, Full caster, Third caster, Pact magic) | primary abilities ("STR · CHA", the SRD's by name, else the spellcasting ability; last, so nothing trails after them), feats the prerequisite as text ("Requires STR 13", "No prerequisite") with the score a half-feat raises. The feat type pill is gone from the rows (the Type filter stays).
- Options rows have a 40 px ring in the tab's colour (species green, classes violet, backgrounds teal, feats amber, conditions red) in place of the shared placeholder portrait. Species get a 20 px line icon: one for each of the nine SRD species, found by name whatever the source (an imported book's "Elf" too), and the generic one for any other name. Classes keep the Library's class symbols in the ring (an administrator's pick, else the SRD name's own, whatever the source), the generic line icon for a class with none. Backgrounds, feats and conditions have one generic icon each.

### Changed (Notes is what you write, Documents is what everyone reads)
- **Notes** has two tabs, Notes and Sessions, both private to their writer. The Lore tab is gone. A lore note a player wrote is listed under their Notes, as it is private; no data changed, and the MCP tools (`list_notes` and the others) are unchanged.
- **Documents** is one folder list of everything the table reads: the GM's lore notes (`kind: 'lore'`, edited in place with the Notes editor), the campaign's documents (handouts, uploads) and the rulebooks of the server Library added to the campaign. The folders Lore, Handouts and Rules are always there for the GM; a player sees only the folders with something shared in them. Existing lore notes keep their folders and show inside Lore (no folder is Lore, "The Harbour Town" is Lore/The Harbour Town, a folder that already starts with Lore, Handouts or Rules stays where it says); documents shared before folders existed read as Handouts, and a Library document added from now on goes to Rules.
- The GM's rows carry a fixed-width **Shared / Hidden** pill (tap to toggle: a lore note's `shared`, a document's new `hidden`) and a ⋯ menu (Open, Edit for notes, Move to folder, Remove or Delete). "+" offers New lore note, Upload document and Add from library. A player's list is read-only and holds shared items only.
- A hidden document never reaches a player: `GET /api/campaigns/:campaignId/documents` leaves it out (so does the asset list), its file answers 404 (`GET /api/assets/documents/:id`), and the pictures it names are no longer lent to the table. Hidden lore was and is left out of the notes lists by the server (`shared: false`).
- API: `CampaignDocument` (the campaign-document link) gains `folder` (a path, null reads as Handouts) and `hidden` (migration `campaign_document_folder_hidden`; both new, nothing rewritten). `GET .../documents` gives each document `folder` and `hidden`; `POST` takes optional `folder` and `hidden` (a global document files under Rules); the new `PATCH /api/campaigns/:campaignId/documents/:assetId` (GM) files or hides a document of the campaign, its own uploads included (they get a link row to hold both). `shared` in the list now means "shared in by link, removable" only.

### Added (sheet: feature building blocks, rules and server)
- Four kinds of data a 5E feature may carry, set by its owner (or offered for an SRD feature by `srdFeatureBlocks`), each with pure functions in `rules/fifthEdition.ts` (both copies). Nothing writes them onto a stored sheet. Every number can be typed by hand: a typed number wins over a formula.
  - A **level formula** (`{ class, times?, divideUp?, plus?, fromLevel?, steps? }`) for a number that follows a class's level: Lay on Hands 5 × paladin level, ki and sorcery points the class level from 2nd, Sneak Attack ceil(rogue level / 2) d6, the Bardic Inspiration die d6/d8/d10/d12 at 1/5/10/15, the Rage bonus +2/+3/+4 at 1/9/16.
  - **`pool: { max, used, recharge }`**: spent and given back in any amount (`spendFromPool`, `restoreToPool`, `setPoolRemaining`), `max` a number (up to 999) or a formula. Spending past what is left is kept with a warning. A rest brings back the pools that recharge on it, and says so ("Pools back: Lay on Hands (12)").
  - **`grant: { die }`**: the feature grants a die to another character. `character.die.grant` spends one use and adds `{ die, from, featureName }` to the recipient's new `grantedDice` (at most 10), both rows locked in one transaction. The giver's owner or the GM may grant, to a 5E character of the same campaign. `dice.roll` takes `grantedDie: { characterId, index, die, from, featureName }`: the die is added to the roll and taken off the sheet in the transaction that stores the roll, refused when the sheet does not hold that very die there. Without a table: `POST /api/characters/:id/granted-dice/spend`.
  - **`reroll`**: `{ type: 'reroll', on, atMost, weaponOnly? }` rolls a die at or below `atMost` once more (the halfling's Lucky on the d20 of attacks, checks and saves; Great Weapon Fighting on a weapon's damage dice). It is applied by the server when `dice.roll` carries `characterId` (and `weapon` for weapon damage); the breakdown lists `rerolls` and the purpose names them ("Lucky: 1 → 11"). `{ type: 'extraD20', on }` spends one of the feature's uses for one more d20 with the roll's modifiers (`dice.roll` with `extraD20`), checked and spent as a granted die is.
  - **`rider`**: damage the roll menu adds with one tap: dice and/or a bonus, a spell slot spent for more dice (`slot`), more dice against creature types (`versus`), once a turn. Divine Smite, Sneak Attack and Rage as data; `riderDamage` works out the addition, and the frontend's `featureBlocks.ts` lists the riders for the menu and spends the slot.
- The dice parser takes an optional reroll rule (both copies) and records each die rolled again in its term's `rerolls`.

### Changed (phone fixes: one layout at every size)
- Inventory rows have the same columns at every width: symbol, name over a short grey line (a weapon's damage and range, an armor's AC), the quantity in a column of its own, one action slot, the chevron. Equip is offered for what is worn or wielded only (the library kind, armor data, an attack of its name, an SRD weapon or armor name, or a worn magic item), Use for items with charges, Drink or Use for what is used up; a flag on the row (`equippable`) still decides. Attune, Attack and Equip on a charged item moved behind the chevron, with the weight and the other weapon properties.
- Equipping armor, a shield or a weapon the character is not proficient with (read from the sheet's Armor and Weapons text: light, medium, heavy armor, shields, simple and martial weapons, or the item by name) is allowed and says so softly on the row, "Not proficient · Fine if your GM allows it", with the SRD's effect behind the chevron. Shown only; no roll is changed.
- Gallery rows: picture, name over a grey line naming who sees it, one status pill (Hidden, Everyone, 2 players) that opens the choice of players, and one ⋯ menu (Rename, Move to folder, Remove), at every size.
- The conditions Edit button sits in the header of Proficiencies & Senses. **Undo last level-up** is a chip under the header buttons at every width, no longer a lone line under Inspiration.
- **Spell slots** are chips under the tabs, left-aligned at every width: the level's gem and a pip per slot (filled = available, ring = spent; tapping a pip spends or frees it). Under 60 rem a grid of three equal columns, from 60 rem one row; five to eight pips take two columns, more than eight are the number "5/9" in the chip with a stepper. `SlotChip` takes an optional `label` (for a later "Pact" chip).
- **Feature uses and item charges** are 22 px pips, filled while available, with a grey tag for the recharge ("Long rest"), no "2/3" text; six or more keep the number and stepper, with the tag.
- Fixed: in WebKit the dice marks of the second column of skills were painted in a column under the list (an opacity layer inside CSS columns); the marks no longer use opacity.
- A feature the sheet holds back ("See School of Evocation in the class library.", "See Elf in the character options.") has a link for the name that opens the library's text under it.

### Added (sheet: foretold rolls)
- A generic mechanic for a feature whose holder rolls d20s in advance after a long rest and later replaces a d20 roll with one of them. The owner sets **Foretold rolls** (0 to 5, 0 is none, nothing sets it by itself) on a feature in the editor: `foretold: { count }` on the entry. The sheet stores the unused results as `foretoldRolls` (whole numbers 1 to 20, at most 5), read by the owner and the GM only (the server leaves the field out of every other member's copy of the sheet).
- A long rest rolls the count of d20s as a secret roll (the owner and the GM see the values in their dice logs), replaces the list and says "rolls 2 foretold d20" in the chat, no values. A row of pills under the feature shows the unused values on one line: tap one then the check to replace the d20 of someone else's roll (the log says "replaces the d20 with 17"), roll them again, or type them in by hand ("14, 3"). The roll menu of a plain d20 test (check, save, attack) has a "Foretold" row; tapping a value uses it as the d20 instead of rolling, as Normal (advantage and disadvantage do not apply) and takes it out of the list.
- At a table the server spends the value: `dice.roll` takes `foretold: { characterId, value }`, checks the sender (owner or GM, in this campaign, a 5E sheet), a plain single `1d20` expression, and that the stored list holds the value, then removes it under the character's row lock, so two tabs spending one value spend it once and a forged value is refused. The value is spent in the same transaction that stores the roll: if storing it fails, the value stays in the list. A sheet with no table, and a value spent on someone else's roll, spend through `POST /api/characters/:id/foretold/spend` (owner or the campaign's GM, the same lock and check) before the page rolls. Not supported in the death save and concentration prompts, which the server rolls itself: use "Use foretold roll" and enter the value by hand.

### Added (Align on map: a grid printed on the picture)
- **Align on map** in Create Scene and Edit Scene: the picture over the whole dialog at its own pixels or larger (drag, pinch, wheel), tap the centre of one cell and of another N cells away, and the grid size (decimal), offset, cells and picture size follow for squares, pointy hexes and flat hexes. The points stay draggable, with nudges of 0.5 and 5 px for the offset and 0.05 px for the size, and the drawn grid shows in magenta, one pixel wide, over the picture, and an Overlay switch puts it away. Measured on a 117.35 px test grid 20 cells apart, the drawn centres are within 1 px of the printed ones at the far corner of the picture.
- A map can hold the picture at a size of its own (`pictureWidth`, `pictureHeight`, nullable; null stays stretched across the frame as before), because a printed pitch that is not a whole fraction of the picture cannot lie on `width` whole cells. Saving a changed grid carries the scene along: walls, lights, drawings and areas scale with the picture, tokens go to the nearest cell, revealed fog and explored areas follow square by square. The dialog says how many tokens will be re-snapped.
- **Map has its own grid** (`gridLinesHidden`): hides the drawn grid lines for everyone; snapping, measuring and fog keep using the grid. Also **Grid lines: Hidden | Shown** in the Grid popover, in the campaign export and in the MCP `update_map_settings`; `get_map` lists `pictureWidth` and `pictureHeight`.
- The grid size slider no longer rounds a size such as 117.35 to a whole pixel when touched.

### Added (rules at the table: crits at 0, stored proposals, concentration saves, one-taps)
- A critical hit on a 5E character at 0 hit points: `character.hp.update` takes `critical: true` with damage (two death save failures, through the campaign's death save mode: auto applies, suggest proposes, manual says what to mark). The sheet's hit point panel and the roster's stepper show a **Crit** pill at 0 hit points, pre-set when the newest damage roll in the log followed a natural 20 attack by the same roller.
- Death save proposals of the suggest mode are stored (`DeathSaveProposal`, migration `death_save_proposals`), so a restart keeps them, and go to the character's owner and the GM alone (`deathSave.proposals`, asked for on every join); they keep their ten-minute limit.
- Concentration saves owed: damage to a concentrating 5E character, from any path (the roster, the sheet, the editor, the MCP), notes a save on the sheet (`concentration.pendingSaves`, DC 10 or half the damage). It shows on the table page, the play page and the sheet until rolled (`concentration.roll`, on the server, once) or dismissed; auto rolls it on the owner's page and ends the concentration on a failure.
- The roll menu: **Fear source in sight** for a Frightened roller, **Prone target: Within 5 ft / Farther** for attacks, one tap each. A save a condition fails outright (Paralyzed, Petrified, Stunned, Unconscious on Strength and Dexterity) is logged as an automatic failure in auto; in suggest its row offers **Fail** beside the roll.

### Changed
- Attunement past three is the table's call: the server no longer refuses it, and the sheet shows "4 / 3 attuned" in a warning tone with "Fine if your GM allows it".

### Added (sheet: prepared spells, Armor Class and speed gaps)
- Prepared spells: the Spells tab shows "N / max prepared", the maximum worked out per class from the SRD 5.1 (Cleric and Druid: Wisdom modifier + level, Wizard: Intelligence modifier + level, Paladin: Charisma modifier + half the level rounded down, each at least 1, a multiclass sheet adds its classes). Bard, Sorcerer, Warlock and Ranger know their spells: no maximum, no prepare mode. The 2024 edition has no table yet and uses the typed maximum. Tapping the count opens a prepare mode where each levelled spell's Cast button becomes a pill (saved through `saveSheet`, set not flipped, so a conflict retry cannot undo it). Over the maximum is allowed and said in one line. New sheet fields `preparedMax`, `preparedMaxMode` (absent reads as computed, like no hand override), `alwaysPrepared` on a spell (not counted, shown prepared and locked). Also in the editor, the print sheet, the PDF check boxes and the MCP `update_character`.
- Armor Class: an active effect may carry `acBase` (Mage Armor, added by name, sets the base 13 + Dexterity without body armor when higher) and an inventory row `acBonus` (ring, cloak) counted while equipped and attuned where asked. Speed: Barbarian Fast Movement and Monk Unarmored Movement as terms. The builder reads the SRD armor and shield by name, wears them and starts Armor Class as computed.

### Changed (Notes: a list like the Scenes, notes read rendered)
- The **Notes** panel lists its notes as the Scenes list its scenes, in place of the Folder and Choose a note selectors: a search field, the folders, nested up to four deep and foldable (this device remembers which are shut), each with its notes, and last the notes in no folder under **No folder**, which shows only when there are any. Each row has a ring icon, the name in bold (it wraps, never cut off) and a grey line under it with the date, **Shared** on a lore note you share and **From the GM** on the GM's. A search names each hit's folder. The Notes, Lore and Sessions tabs list their own kind.
- A note opens **rendered** when it has text (headings, bold, lists, tables), with its title as a heading and its folder and date under it; the pencil switches to the editor and the eye back. A new or empty note starts in the editor. **All notes** (**All lore**, **All sessions**) goes back to the list and saves what you typed first. A folder's **⋯** has **New note here**, **Move up** and **Move down**; **+** makes a note in the folder last opened or used (the first folder if none yet, no folder only where there are none), named on the button. **Move to folder…** offers **No folder** but never preselects it, and nothing is called Top level any more. A note's **⋯** keeps **Move to folder…**, **Move up**, **Move down** and **Move to** another tab, and the GM's **Shared with players** switch stays on a lore note.

### Added (sheet: Armor Class and speed that follow the sheet)
- The 5E sheet works out Armor Class from the armor and shield worn (light: Dexterity, medium: Dexterity up to 2, heavy: none; shield +2; unarmored 10 + Dexterity, plus Constitution for a Barbarian and Wisdom for a Monk without a shield; `acBonus` of active effects), and speed from a species `baseSpeed` less 10 feet for armor whose Strength requirement is not met. A number typed by hand always wins: the tile says "computed" or "manual · computed N", opens the breakdown on tap, and Use computed drops the typed number. New optional 5E fields: `acMode`, `speedMode` (`computed` or `manual`), `baseSpeed`, and an inventory row's `armor` (`{ kind, base, bonus?, strengthReq? }`, filled from the Item Library by the sheet and by give-item where its kind, weight class and AC read plainly, and settable in the editor). A sheet saved before keeps its stored numbers: one that differs from the computed one counts as manual, and nothing is written when a sheet is opened. Not worked out: Mage Armor and other spells that set the base, a magic item's flat AC bonus outside its armor row, class movement.

### Added (play page)
- `/characters/:id/play`: a 5E character's sheet as a play surface of its own, for a player at a table without the VTT. Hit points, death saves, slots, casting, items, coins, conditions, exhaustion, rests and hit dice are taps saved as the sheet's other taps are; a roll log bar at the top shows the latest roll or cast on one line and opens to a compact list. Play is on the Characters list (the card's menu and, in the open sheet, beside Close). A character in a campaign rolls at its table, says its casts in the chat and reads its library through the campaign; one without a campaign rolls on the page (the log is kept in the browser), reads the instance's Spell and Item Library, and its owner gives themselves inspiration and XP. No level-up without a campaign.

### Added (sheet mechanics, data layer)
- 5E sheet fields, all optional: an item's `charges` (`{ max, used, recharge, rechargeRoll? }`, a feature's uses plus the roll it regains them by), `useRoll` and `consumable`; a spell row's `castingTime`, `range`, `duration` and `school` for a spell of the player's own; `concentration` (`{ spell, librarySpellId?, startedAt?, duration? }` or null) and `activeEffects` (at most 50: `{ id, name, source?, until?, note?, acBonus? }`). A rest brings back item charges as it does feature uses (dawn with a long rest; an item with a recharge roll is named for the roll instead), ends the effects that last until it, and a long rest ends concentration and the effects hanging on it. Helpers in `frontend/src/utils/sheetMechanics.ts`: slots spent and restored, concentration, charges, using an item up, equipping and attuning (three at most).
- Spell Library columns `damage`, `saveAbility`, `attackType`, `higherLevel` and `castingTimeKind`, read from a spell's description where not given (`services/spellMechanics.ts`) by the Markdown import, the SRD seed, a GM's spell and a campaign archive; listed with every spell and by the MCP tools `list_spells` and `get_spell`. Existing spells: `node dist/scripts/backfillSpellMechanics.js` (see backend/DATABASE_MIGRATIONS.md). Migration `spell_mechanics`.

### Added (library editions and sources, backend)
- Library sources (`LibrarySource`): one per imported book and the SRD, with its edition (2014 or 2024), an optional display title and when it was imported; existing sources are backfilled as 2014. Every import takes a required `edition` (and an optional `name`) and records its source; the SRD seeds record `srd`.
- A campaign has an `edition` (2014 by default) and lists only the sources it allows: those of its edition, and in a 2024 campaign a 2014 book its GM allows; a 2024 book never in a 2014 campaign. Only choices that differ from that default are stored (`CampaignSource`), so a new book is listed where its edition matches. Lists and searches (creatures, spells, items, classes, character options) are filtered on the server; a row read by id still answers. `GET /api/campaigns/:id/sources`, `PUT /api/campaigns/:id/sources/:tag`.
- Admin: `GET /api/admin/library` (sources with counts per kind, names two sources share), `PATCH /api/admin/library/:tag` (title, edition) and `DELETE /api/admin/library/:tag` (every server row of an imported source and the source; not the SRD). A per-kind delete of imported rows removes the source once none of its rows are left.
- Species, backgrounds and feats import from a book's Markdown (`POST /api/character-options/{species,backgrounds,feats}/import-markdown`, delete by tag), and the MCP tools `import_species_markdown`, `import_backgrounds_markdown`, `import_feats_markdown` with their delete tools.
- A fresh instance imports the SRD library from Open5e in the background once setup completes.
- Campaign `automation` setting (attack damage, conditions on rolls, concentration, death saves, slots on cast, ammunition: auto, suggest or manual), stored only, and `abilityMethods`, the ability score methods the character builder offers (a non-empty subset of standard, point buy, roll and manual; all four by default), which the builder will enforce. Migration `library_sources`.

### Added (Notes: Lore and Sessions)
- The Notes panel has three tabs, **Notes**, **Lore** and **Sessions** (`PersonalNote.kind`, remembered per campaign), each with its own folders; a note moves between them from its ⋯ menu. A new session note is titled "Session N — date" and starts from a Recap / Happened / Loose ends template. The GM can share a lore note with the players (`PersonalNote.shared`, the **Shared with players** pill): they read it in their Lore tab under "From the GM", read-only; it stops being served when it is unshared or its writer is no longer the GM. Migration `note_kind`.

### Added (GM character overview & level-up approval)
- **Party overview** for the GM (opened from **Overview** in the Campaign Roster header): shows all characters in the campaign side by side in a responsive card grid with name, class and level, HP (current/max and temporary), AC, derived passive Perception, hit dice remaining/total, active conditions and exhaustion, spell slots remaining/total (only levels that exist), and inspiration (Yes/No), staying in sync over the existing character and roster WebSocket events. The GM can toggle inspiration directly on each card (saving through the existing character update route).
- **Optional level-up approval** (`Campaign.requireLevelUpApproval`, off by default, toggled in Campaign Settings): when on, the **Level up** button on a player's 5E sheet is disabled with *"Waiting for your GM"* until the GM approves that character in the Party overview (`Character.levelUpApproved`). Enforced server-side on `PUT /api/characters/:id`; applying a level-up clears the approval flag; the GM can always level up. New GM-only routes: `GET /api/campaigns/:campaignId/characters/overview` and `PUT /api/campaigns/:campaignId/characters/:characterId/level-up-approval`. Migration `level_up_approval`.

### Added (character builder, stage 3)
- The builder's ability step offers every Ability Score Improvement of the class up to the chosen level (+2 to one score, +1 to two, or a feat of the campaign's options or one's own) and extra feats; saves, skills and hit points follow. Chosen spells are grouped by level and the Spells step scrolls; a spell of one's own takes a description (`spells[].description` on the 5E sheet). Added items show their names.
- A feat that raises an ability score does so in the builder, with a choice of the ability where it offers one (`data.abilityBonus` of a feat); a species that gives a feat has a row for it (`featChoices`). A subspecies may replace its species' ability bonuses (`replacesAbilityBonuses`).
- Feature uses on the 5E sheet: a feature may count uses (`uses: { max, used, recharge }`, recharging on a short rest, a long rest, at dawn or by hand), set in the editor and ticked off on the sheet as 44-px pips (a stepper on a phone past five). The builder and the level-up count the SRD's Second Wind, Action Surge, Channel Divinity, Relentless Endurance, Bardic Inspiration (Charisma), Rage (the class table) and Ki (monk level), and keep Rage, Ki and Bardic Inspiration current as levels and Charisma rise. Short rest and Long rest on the sheet, each confirmed with what it changes: a long rest restores hit points, half the hit dice, spell slots and one level of exhaustion. A feat in the character options may carry `uses` for an import.
- A background's skills can be a choice (`skillChoices: { count, from? }` in its data, any skill without `from`), in the import route and the campaign archive; the builder's Background step offers that many skill selects, each skill once and none the character has already, and marks the picks proficient in the background's colour.
- Character options for the coming builder: species (with their subspecies), backgrounds and feats, scoped as classes are (SRD, the server's own, a campaign's own), numbers and names apart from their texts, an imported row's texts following the campaign's switch for imported texts. The administrator's "Import SRD character options" (formerly "Import SRD classes") now also brings in the nine SRD 5.1 species with their SRD subspecies, its background and its feat from Open5e. A class now also records its skill choices, proficiencies and starting equipment. A campaign's members read the options (`GET /api/campaigns/:id/character-options`); a campaign archive carries the campaign's own (`character-options/`). Migration `character_options`.
- The guided character builder: New character now asks how to start (Guided, Blank sheet as before, Import file) and, for Guided, in which 5E campaign; that campaign's sources are shown. Eight steps (species, class, background, ability scores by standard array, point buy, rolling or by hand, skills with tools and languages, equipment from the class's and background's starting choices or the item library, spells from the Spell Library, name and picture), each skippable and each taking an entry of the player's own. The result is a plain 5E character, its class recorded in `classes` so the level-up assistant continues from it; a starting level above 1 runs the level-up engine per level with average hit points. "Save as draft" creates the character from what is chosen so far. Full screen; on a phone the steps as bars and a step menu.

### Changed (level-up look)
- The level-up assistant follows the approved design boards: six steps (Class, Hit points, New features, Ability scores or feat, Spells, Summary; the class split first where a sheet needs it), class cards with the class's mark, hit points as two big choice cards, 110-px stat cards with before → after values, ability scores as − number + steppers under a three-way segment (+1 to two, +2 to one, a feat), spell slots and new spells on one step with chosen spells as pills, and **Advance to level N** to finish. Every choice keeps a 2-px border chosen or not, the dialog is as tall as its content, and on a phone it is a sheet from the bottom with one class pill beside the title.

### Added (class library)
- Class and character-option import for administrators (`POST /api/classes/import`, `DELETE /api/classes/imported/:sourceTag`): classes, subclasses, species, backgrounds and feats as structured JSON in the class library's own shape, under a source tag (`custom:<tag>`), with a dry run that reports each entry as found or failed; one that does not fit is reported and the others are stored. Importing again updates in place. For a book's chapters converted outside the server; their texts follow the campaign's switch for imported texts. Where a book's class, subclass, species, background or feat has an SRD one's name, the campaign's lists show the book's only; the SRD row stays stored.
- A class library for the coming level-up assistant: classes and subclasses scoped as spells are (SRD, the server's own, a campaign's own). An administrator imports the twelve SRD 5.1 classes with one SRD subclass each from Open5e (`POST /api/classes/seed`); a class's numbers and feature names come from its own table, its texts from its headings. A campaign's members read them (`GET /api/campaigns/:id/classes`, `/classes/:classId`); an imported class's texts follow the campaign's switch for imported texts, its numbers are always shown. No interface yet; migration `class_templates`.
- The level-up assistant on the 5E sheet ("Level up", for the owner and the GM, in a campaign): confirm the class split once where the sheet has none, pick the class (multiclassing allowed, its prerequisites shown), hit points rolled or average plus Constitution, the new features (an imported book's by name and reference only), ability improvement or feat at its levels, spell slots, new spells from the Spell Library up to the highest slot level or written in, proficiency bonus, then a summary to apply. It saves with the version it read, so a change made meanwhile is reported, not overwritten. "Undo last level-up" takes it back and lists beforehand the fields changed by hand since, which stay. On a phone the assistant opens as a sheet from the bottom.
- The level-up engine behind the coming assistant (`frontend/src/utils/levelUp.ts`, no interface yet): a 5E sheet and the choices (class, hit die rolled or average plus Constitution, ability improvement or feat, subclass, new spells) give the next level's plain values (level, proficiency bonus, hit points, hit dice, features with their texts (an imported book's as its name and a pointer to the class library, so a sheet never hands its text to players), spell slots for single and multiclass casters, the totals the sheet stores) and a history entry of each field it changed. Undoing the last level-up puts back only fields still as it wrote them, so changes by hand stay. A 5E sheet may now hold `classes` (levels per class, for multiclassing; `class` stays the text shown and `level` the total) and `levelUps` (that history, at most 20). A level-up can be prepared as plain JSON and applied later (`prepareLevelUp`, `applyLevelUp`), refused if the sheet moved on meanwhile, for a later GM approval. A level-up needs the character's classes recorded or confirmed (`classes`); a split proposed from the class text (`proposeClassSplit`) is for the player to confirm, never guessed. A campaign archive carries the campaign's own classes and subclasses (`classes/`), each with its source; administrators import the SRD classes from the Spell Library's import menu.

## [1.2.0] - 2026-12-06

Fixes and additions from the first table test of 1.1.0. Upgrading needs no manual step; the database migrations run on start, including `night_picture` and `players_read_imported_texts`.

### Changed (panel headers)
- Every side-panel tab (Party, Initiative, Dice, Chat, Notes, Gallery, Table, Documents) has the tall header of Library and Scenes: the tab's icon in a tile, the title, and a line about the panel, worded for players where theirs differs; on the phone's bottom sheet, the tablet and the desktop panel.
- On a phone, tapping a tab opens the bottom sheet fully instead of at 40 %; the grip still drags it down to 40 % or folds it, and another tab keeps the height chosen. The tablet still opens at 40 %.
- Admin Panel: the header buttons of every tab (Refresh, Create Backup, Create User, Invite User) are one size, 44 px tall, on one line, and wrap under the heading on a phone; icons in admin buttons are 16 px and no longer shrink (Refresh's was 1–2 px wide at 390 px); on a phone, "Signed in as" and the name sit on two lines, right-aligned.

### Added (stop the music)
- **Stop and clear queue** on the GM's Now playing card in the Atmosphere panel, while something plays: one press, without asking, stops the music for everyone and empties **Up next**. The mood, the volume and **Players may add** stay as they are, and a player who joins or reloads afterwards hears nothing. New: `atmosphere.control` takes `action: 'stop'` (GM only).

### Added (seek)
- **Seek** on the GM's Now playing card: the progress bar is a slider. Drag or click it (a 44 px tall touch area), or use the arrow keys (5 s) and Home/End; the time dragged to shows while you drag, and the music jumps there for everyone when you let go. Paused, it moves the paused position. A seek is not a track change, so nothing crossfades, and a crossfade under way when you seek back ends. Players and a track of unknown length keep the plain bar. New: `atmosphere.control` takes `action: 'seek', value: seconds` (GM only).

### Added (fog undo)
- **Undo** and **Redo** in the GM tools card's **Fog** tab, and Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z or Ctrl/Cmd+Y while a fog tool is up (with a wall tool up they undo walls, as before; Ctrl/Cmd+Shift+Z now also works there where the browser reports the key as a capital). A step is one box, brush stroke, lasso, **Reveal all** or **Hide all**, and undoing it hides or reveals only the squares that step changed, so a change made meanwhile on another device stays. Up to 50 steps, kept on this page: a map switch, a grid resize or a reload forgets them. Players get an undo as any other fog change. Hiding fog again does not forget what players explored: that ground shows as fog, and greyed again once revealed; **Reset explored areas** forgets it.

### Added (print and PDF)
- **Print / PDF** on a 5E sheet (owner, GM, and players reading another player's sheet) opens the character's print view in a new tab, `/characters/:id/print`: the **Sheet**, the **Spellbook** or **Both**, the spellbook as **Cards** (nine to a page) or as a **List** by level with the full text. The browser's own print dialog saves it as a PDF (on an iPad: Share, Print, then share the preview); each part starts a new page and boxes are not split. Spell stats and text come from the campaign's Spell Library as the server gives them to the reader: a text kept from players prints as *Text available to the GM*. Spells, skills, features and items typed by hand print like the rest; a card too long for its card says the list has the full text.
- **Form PDF**: an administrator uploads one fillable 5E character sheet form PDF in **Admin → Settings → Sheet form PDF** (a PDF with form fields, up to 10 MB; the server refuses anything else); the panel says how many of its fields Mistwarden fills. While one is uploaded, a 5E character's print view offers **Form PDF**: the form filled in the browser with the character (identity, abilities and saves, skills, combat numbers, three attack rows, coins, equipment, features, proficiencies and languages, details, and the spellcasting page with slots and spells by level, prepared ones ticked) and opened in a new tab to save or share. Fields the form lacks are skipped; what does not fit (more spells or attacks than rows, longer text than a box holds) goes on a plain page added at the end. New: `GET`/`PUT`/`DELETE /api/sheet-form`; `/api/config` answers `sheetForm.available`. New dependency: pdf-lib 1.17.1 (MIT), loaded only when a form is filled.

### Added (music queue)
- **Music queue** in the Atmosphere panel: **Up next** under Now playing lists what plays before the playlist, for everyone (players open it as **Music** in the top bar, or in **⋯** on a phone). **Play next** and **Add to end** on your audio (**Queue a track from your audio**) and on a YouTube link's card add a track or video; the GM drags items by their grip to reorder (or uses the arrow keys) and takes them out, and **Next** skips to the next item. An add never cuts what plays: while nothing plays it starts at once, otherwise the queue follows at the end of the track (or at **Next**), and once it is empty the playlist, a mood's too, goes on at its next track. A single track or YouTube video started over a playlist hands back to the playlist at the track and point it left, instead of ending in quiet. **Players may add** (off by default, kept in an export, which leaves the queue itself out) lets players add their own audio and YouTube links, five items each and six adds a minute, and take out their own; the server refuses a player's add while it is off. Players can read only the item playing and the next one. New: socket `atmosphere.queue`; `GET`/`POST /api/campaigns/:campaignId/atmosphere/queue`; `atmosphere.state` carries `queue`, `fromQueue`, `resume` and `playersMayQueue`; `POST …/youtube/lookup` is open to players while the switch is on; MCP tools `get_music_queue` and `queue_music`.

### Added (own playlists)
- **Your Playlists** on the Dashboard: playlists that belong to you, not to a campaign, made with the campaign playlist editor from your own audio and the global library's. They play by reference in every campaign where you are the GM: in the Atmosphere panel under **Yours, in every campaign**, and from a mood that names one. The server checks on every start (play, mood, next, resume) that you own it and are that campaign's GM. An edit, a delete, a shuffle or one of its files deleted from the Library reaches every campaign playing it. Another GM activating a mood that names your playlist gets its tint and weather without music, and a notice; their shuffle of it is refused with a reason. Deleting your account stops your playlists wherever they still play. Players read only the track playing and the next one, at their own table. Archives leave your playlists out and export a mood's link to one as none. **Up next** says **Waits for Next: the track loops** while a looping single track holds the queue. A music change that kept clashing with other writes is now refused (and logged) instead of answering as done. New: `GET`/`POST /api/playlists`, `PATCH`/`DELETE /api/playlists/:playlistId`.

### Changed (the GM's View menu)
- **As player ▾** in the top bar is now **View** (the eye), a menu in two parts. **Look through**: **Nobody (GM view)**, **All player tokens**, each player, each token and **Follow my selection**, each with a line saying what it shows. **Display**: switches for this device only, which send nothing to anyone and keep the menu open: **Fog tint** (on by default, and now drawn over the **Lighting preview** too), **Lighting preview**, **Hidden tokens** (shown by default; hidden, they are neither drawn nor clickable, and leave the selection) and **Markers**. A dot on the eye marks a view changed from the default, so hidden tokens after a reload are not taken for lost ones. While you look through someone the switches show what that player sees and cannot be changed. The eye is offered on every map; while you prepare a scene the table is not on, only the switches work.

### Changed
- The remaining tick boxes and the import's sliding switch are pills, as the Atmosphere's are: **Concentration** and **Ritual** in the spell form, **Carries a light**, the template's **Show HP Bar**, **Also email them an invitation**, **Save game state** when a session ends, **Import tokens** (now **On**/**Off**), the Paint tools' **Snap to grid**, **15 degree steps** and shape choice (in the Mapmaker's own colours), and the characters to bring along when accepting an invitation (each row is the pill). A ticked pill has the accent frame and tint, an unticked one a grey frame; a horror sheet's read-only conditions show a dot instead of a box. Rows of a fixed set of choices take the segment look (a tinted track, the chosen one tinted and ringed, flush with both edges): the Token Manager's and token editor's type, display mode, disposition, size and layer, the Creature form's disposition, the map dialogs' **Grid Type** and **Grid Scale**, the asset upload's type and scope, the ZIP import's **Import as** and **Save to**, **Create User**'s role, the sheet's **Roll mode**, the asset library's folder filter (**All Assets**, **Global**, **Personal**, **Campaign**) and grid/list switch, the Time of Day periods and the 5E editor's **Exhaustion** levels (dispositions, Spirit, Advantage/Disadvantage and an exhaustion level keep their colours). The asset library's tag filters, an asset's **Move to…** choices, the ZIP import's two options, a picture's **Show to**, the light presets, the 5E editor's weapon properties and the token editor's conditions and effects are pills in the accent colour (conditions in amber) instead of amber, square or solid green. Choice lists with descriptions (**Diagonal Movement**, the invitee search results, the character templates, **Assign to Campaign** and the stale-save choice) draw a round mark in the accent colour instead of the browser's radio button, outlined while the keyboard is on it. **Grid Type** reads **Squares**, **Pointy hex**, **Flat hex**, so it stays on one line.
- The GM tool cards' chosen segment (Fog, Walls, Lights, Draw, spirit layer, AI writer) shows the same tinted fill and accent ring as the other segment rows, the new-document format switch takes that look, and its scope choices are pills.
- **Time of Day** (was the Vibe Tracker) only tints the map: switching it no longer ends the mood in force or starts, stops or changes music, and the period editor no longer offers a track per period (an old one is kept in the data, never played, and dropped when the editor is saved). While a mood is in force its tint stays over the period's. Music comes from moods and the Atmosphere panel; a one-shot track or YouTube video now ends in quiet. The period editor's subtitle is no longer cut off at the top. `PUT /api/campaigns/:campaignId/vibe/current` no longer answers `audioNotice`.
- **Scenes** panel, new layout: its header (icon tile, **Scenes** with a count pill, **Maps of this campaign**; under it two tabs, **Scenes** and **Templates (n)**, as icon tiles across the panel like the Library's **Tokens · Creatures · Spells · Items**; then **Import UVTT** and **Create scene**, and the search) stays put and nothing scrolls under it. The search looks in the chosen tab. Scene cards are compact (picture, name, size, **⋯**): a tap on a card opens it to prepare; **Set active**, **Open to prepare** and **Back to the table** are at the top of its **⋯**. Templates keep their **Use template** button. The **Template** badge and the folded Templates section are gone.
- **Laser pointer**: a dot in your colour follows the press live on every screen, with a tail of the last 150 ms of movement that narrows and fades toward its end, so a fast sweep leaves a long tail and a slow one a short one. Let go and the tail runs into the dot, which stays for a second and fades out over a quarter second (was: a trail that faded over 3 seconds). The dot is a share of a grid square, so it grows as you zoom in. Its end frame now carries `laser: true`.
- **Library**: Creatures, Spells, Items and the Token Manager list their entries in one row form: a 40 px symbol or picture, the name, and a second line with the main value in bold (**CR 1/4**, **Level 3** or **Cantrip**, the item's kind, **Material** or **Spirit**) and a fact (size and type; range as **Touch**, **Self** or **150 ft**; the price in its largest whole coin, right-aligned; who controls a token and whether it is hidden) in columns that line up down the list and stay put while you search, with thin dividers between them. Spells carry their school and items their rarity as a coloured pill on the right, all pills of a tab the same width. A book's or the server's entry shows its source as a pill after it (**SRD**, an import's tag in capitals, **Server**); the campaign's own show none. Symbol and pills are centred on the row, and nothing is cut off. Spells get a symbol for their school and items one for their kind (game-icons.net, CC BY 3.0), ringed in the school's or rarity's colour. The open row now holds what the row showed before: a creature's favourite star; an item's subtype, exact cost, weight, *Changed here* and *Hidden from players*. The Token Manager lists the map's tokens first, its form behind **+ New token**, and a token's actions open with its row. The Library and the side panel beside the tabs are wider: 384 px (on a phone on its side too), 448 from 1,280 px. The count beside **Library** is a fixed 20 px pill centred on the title, and the search fields' magnifier is 18 px.
- On a wide screen a Library, Scenes or Documents panel's close button names where it leads: **← Initiative** (the tab under it), or the fold icon when no tab is open under it, in place of an ×.
- The side rail is 92 px wide (was 84) and its chosen tab keeps its normal weight, so a long name such as Documents has room on both sides.
- Atmosphere: the weather is a row of pills, each with its icon (**Rain**, **Mist**, **Leaves**, **Sparkles**, **Snow**, **Wind**, **None**), under **Weather** (was **Particle Overlay**), below the moods and the music.
- **Library** and the top bar get a new look: the Library header has an icon tile, the title over **Your campaign's collection** and a framed **×**; **Tokens · Creatures · Spells · Items** are four tiles with an icon over the name, and **Manager · Templates** underlined text tabs. From tablet width the GM's **Atmosphere** is a pill naming the track playing, with a small level that moves while it plays (still with reduced motion), and **Settings**, **Keyboard shortcuts**, **AI**, **As player ▾** and **⋯** are framed icon buttons (**As player** an eye, its name in the tooltip). A phone's bar is unchanged.
- Buttons fit their labels: the Token Manager's and the token editor's choice rows (type, display mode, disposition and the like) are equal columns with padded, one-line labels (**NPC / Creature** is now **NPC**). On a tablet the panel sheet is as wide as the other sheets (672 px, centred), and the panel's content lines up with its title.
- **Party › Token Roster**: a token's conditions and effects are written out in full under its name and hit points, as small amber pills, so the map's two-letter badges (**PO**, **PR**) can be looked up at a glance. The selected token's card already names them in full; it now shows a condition you typed as you typed it, without capitalising it.
- **Party › Token Roster**: a token's five actions (edit, hide, obscure, duplicate, remove) are one framed **⋯** button at the end of its row, instead of a row of icons under every token (on a touch screen) or on hover (with a mouse). It opens them as a menu, on a touch screen as a sheet.
- **Party** roster and the token editor: a character's or NPC's hit points are a field to type the new value into (Enter or leaving the field sets it, Escape keeps the old one; clamped to 0 and the maximum; temporary hit points stay as they are), between a **−1** and a **+1** button. The token editor's **−10 −5 −1 +1 +5 +10** row is gone too. `character.hp.update` takes `current` in place of `delta` to set a character's hit points. The **−5** and **+5** buttons are gone. On a touch screen the field and buttons are 44 px and the field's text 16 px, so the iPad does not zoom in. Every HP bar (map, roster, token editor) draws the temporary hit points straight after the hit points on one track, instead of from the bar's other end with a gap between; when both together pass the maximum the track holds both. In the token editor **Temporary HP** and **HP bar for players** are rows with the label on the left; the bar's **Off**/**On** switch is a pill, **Shown** or **Hidden**.
- Map labels (area and spell-area labels, the AoE preview's size, the ruler's distance, the fog selection's size, ping names, token name plates) share one plate: a rounded, translucent panel-tone pill with a faint light edge and a soft drop, in the UI font; an area's label carries a dot in its element's colour, a ping's in the sender's. A black ruler's distance is written in the plate's light ink.
- Scenes: a subfolder sits inside its parent folder's block, under the parent's one line and at its sibling cards' edge, instead of beside the parent with a shorter indent; every folder's **⋯** lines up with the cards' **⋯**.
- Table layout: the panel tabs are grouped with thin lines between them, **Party · Initiative · Dice · Chat │ Notes · Gallery │ Scenes · Library │ Documents │ Table** (players see the same without **Scenes**). **Library** is its own tab with the text tabs **Tokens · Creatures · Spells** under its header, and under **Tokens** a smaller switch, **Manager · Templates** (a player's Library holds the Spells); it opens on the sub-tab last used. **Scenes**, **Library** and **Documents** come back after a reload as the other tabs do, a player's on the Spells where the GM last left this device on Creatures, Tokens or Templates. **Documents** is a tab for everyone in place of the **Campaign documents** window, with the same rules; a long document name wraps instead of being cut. The top bar's **Library ▾** menu is gone. On the wide layout the GM's **Atmosphere** and **Settings** and everyone's **Keyboard shortcuts** are buttons in the top bar (on a tablet the GM's two as icons), no longer in **⋯**. On an iPad on its side, or any screen up to 800 px tall, the tab column's tabs are 48 px tall so all ten fit. On a phone the seven tabs stay as they were and **Scenes**, **Library** (as **Tokens**, **Creatures**, **Spells**) and **Documents** are tiles at the top of **⋯**; the **Token Templates** tile is gone (Tokens › Templates). A stored tab that no longer exists, or never was a session panel, opens the Chat.
- GM view: `V` turns the **Lighting preview** on or off, as `W` does the **Markers**; the Grid popover names both keys.
- Moving tokens: a click or a tap on a token only selects it and shows its card; press on it and drag (button or finger held) to move it, and let go to put it down. Press and hold (touch) or right-click still opens its menu. The tap-to-hold state and its **Put back** bar are gone.
- Map navigation: a two-finger trackpad scroll or the mouse wheel pans the map; a trackpad pinch, Ctrl/Cmd with the wheel, or Ctrl/Cmd + and − zoom (Ctrl/Cmd 0 fits). The zoom buttons step by 10 %, and a click on the zoom percentage lets you type any zoom. Touch is unchanged: one finger pans, two fingers pinch.
- Token bar: a selected token gets a small bar of buttons over it with its menu's most used commands (the GM's **Stat block**, **Roll...**, **Edit Token**, **Hide from Players**/**Reveal to Players**, **Remove from Map**; a player's turns and sheet) and **⋯** for the rest. `H` hides or reveals the GM's selected token.
- Token Roster: groups follow the ring colours, **Players**, **Allies** (friendly), **NPCs** (neutral, or no disposition yet), **Enemies** (hostile) and **Objects**, each with a dot in its colour; empty groups are left out, and group names keep their case ("NPCs").
- Friendly tokens are drawn in a forest green instead of teal, everywhere the disposition colour shows; it stays darker than the HP bar's green.
- The rail's **Grid** cell is drawn pressed only while its popover is open, and only one rail popover or card is open at a time (opening one closes the others and disarms **Ping**).
- Dashboard: the practice campaign is no longer listed under **Your Campaigns** (open it with **Practice campaign**); the owner or an admin can delete a campaign from its card.
- Dice log: each roll is a card with a coloured edge and word for its kind (attack, save, check, damage, initiative, hit die), what it was for, an **Advantage**/**Disadvantage** pill, the expression on its own line, then each die as a tile (the kept die outlined, the dropped one struck through); the total stays large on the right, with **Critical Hit!**, **Critical Success!** or **Critical Miss!** under it for a natural 20 or 1 on a single d20. Rolls now store their kind and label; older rows are read from their purpose. The MCP `roll_dice` tool takes an optional kind and label.
- Spell areas: each element is drawn as a layered effect instead of a repeated pattern: marks on the ground, a moving body of noise in the element's colours, particles and accents (embers, snow, glints, bolts, bubbles, the thunder's wave), under the template's crisp edge. Animated areas move about thirty frames a second while one is on the screen and a repaint of the map's top layer is cheap (ten otherwise, as the mist alone); a just-placed area starts with a 1.5 s burst. Every screen and every reload draws an area the same way (seeded from its id). With **Animate spell areas** off or reduced motion an area is one still picture. A time budget steps the effects down on a slow device: no particles, then half resolution, then the still picture. It steps back up when the areas cost at most half the budget for a while, and the still picture tries half resolution again after 3 s, then 6, 12, 24 and at most 48 s while each try is still too slow; another zoom step or a changed area list tries at once. While the areas are still and no mist moves, the map's top layer repaints twice a second only for that retry; with **Animate spell areas** off, reduced motion or no animated area on the screen it does not repaint on a timer at all. Up to 24 areas on the screen get the effect; more than that are drawn as plain templates. **None**, and an element the page does not know, stays a plain template.
- Practice campaign: the courtyard holds one spell area of each element, named after it; two reach into the fog. A reset puts them back.
- Practice campaign: Wolf and Skeleton carry the stat block of the instance's creature of the same name (the SRD one first, else one imported for the whole instance); a reset brings it to an existing practice campaign.
- Practice campaign: a sample of every feature, to try each on its own. The courtyard gains a locked back door and a window. A second scene, **Practice wilds**, has a hex grid, Practice Hero (linked to the sample character) riding a horse, a hidden token, an obscured one, one whose name is hidden, an object, a guard with conditions and temporary hit points, a torchbearer carrying a light, a spirit on the spirit plane, a drawing of each kind (one for the GM alone) and spell areas of the other four shapes (one plain, one for the GM alone). Also new: the scene template **Template: river camp** on a flat-topped hex grid, a past **Session 0** with notes, a second gallery picture in a **Maps** folder, the **Practice handbook** document, the **Bandit** and **Campfire** token templates, the Dusk vibe, falling leaves and the ethereal spirit style. With a player in the campaign, a reset gives them Practice Hero and the Horse (a player rides only a token they control) and shows them the sketch; without one these are left out. A reset also clears the campaign's token templates and ended sessions (an open session stays), puts the handbook's text back and brings the new content to an existing practice campaign. A test fails when the app gains a kind of thing (spell area element or shape, token type or state, drawing kind, wall type, grid type, game system) the practice campaign lacks.
- Practice campaign: samples of vision off, revealing an obscured token to one player, a creature down, scene and note folders, the Item and Spell Library links and the PDF reader. In the wilds the Horse has vision off, a **Fallen Bandit** lies down at 0 hit points (hidden from players), and a **Masked Courier**, obscured, is revealed to the first player at a reset. The two scenes are in a **Practice scenes** folder and its subfolder, the GM's note in a **Getting started** note folder. The campaign has its own items (**Ferry Lantern**, mundane; **Moonwater Flask**, uncommon; **Sealed Letter**, hidden) and spell (**Hearth Spark**); Practice Hero's sheet carries the flask, linked to the library with an out-of-date copy so the sheet offers to apply the change, and the spell, linked. A one-page **Practice leaflet** PDF sits beside the handbook for the PDF reader. The GM's note points to **Dice sound** (a device setting). A reset deletes and makes again the campaign's own items and spells. Token picture framing has no sample: the practice campaign has no token pictures.
- Practice campaign: a fight under way when it is made or reset. The courtyard's initiative tracker holds the Scout, the Wolf, a **Cellar Rat** hidden from the players, the Warden and the Skeleton in round 1 (kept in memory: a server restart empties it until the next reset); the chat holds a system message and two GM messages (one out of character); the Dice panel holds one roll of each kind and one plain roll, among them a natural 20, a roll with advantage and a secret GM roll. With a player, a reset also gives them the Scout, so the player tour's token step has a token on the current map, and whispers to them. A reset now deletes the campaign's chat. A test fails when the dice log gains a roll kind the practice campaign lacks.

### Added

- Time of Day: a period can let **lights decide** (**Lights decide** Off | On in the period editor, under **Map picture**; `lightsDecide` in `vibeSettings.periods`, and in the MCP server's `update_campaign`). While it is in force, Global light is off on every scene with dynamic lighting, so players see only what lights and darkvision show them; the scenes' own setting is not changed and applies again after it. The GM's **Lights** panel shows Global light as off with the reason. A period without it, whatever its name, changes nothing, so existing campaigns look as before. Switching to or from such a period, or changing it while in force, sends players their view again at once.
- **Night picture** per scene: an optional second picture of a map, the same pixel width and height as its picture (**Night Picture (optional)** in Create scene and Edit scene, under the spirit layer; the server refuses another size with both sizes named, also when the picture is replaced later). Each **Time of Day** period chooses **Day** or **Night** as its map picture (a period stored without the choice is Night when it is named "night"); while a Night period is in force every member sees the night picture, with no period tint over it, and a map without one shows its picture under the period's tint as before. A mood's tint still goes over either. Paint and Draw work at night too: Paint paints the picture on screen (the night picture at night, on a drawn one) and Save writes that one; a drawn picture of a day and night pair keeps its size on Save. New defaults for **Restore Defaults** and new campaigns: Day untinted, Dawn a mild cool pink, Dusk a mild warm orange, Night dark blue (stored periods are left as they are). The night picture goes along when a scene is duplicated, saved as or made from a template, exported and imported, counts as in use, and opens for a player only while the table is on its map. `Map.nightImageUrl` (`POST`/`PUT /maps`, sent with the map to everyone); a period's `picture` (`"day"`/`"night"`) in `vibeSettings.periods`; MCP: `create_map_from_image` `nightPath`, `update_map_settings` `nightPicturePath` (null removes), `hasNightPicture` in `list_maps` and `get_map`, `picture` in `update_campaign`'s periods.
- Scenes: pinned scenes. Up to six scenes can be pinned (**Pin** in a scene's **⋯**); they sit at the top of the **Scenes** tab under **Pinned** as two-column tiles in the order they were pinned, each with its picture, a pin badge that unpins it, its name and **Show**, which makes it active (asking about the table's tokens as **Set active** does). Pins are the GM's, kept on the server (`Map.pinnedAt`), shown live on the GM's other pages (new socket event `map:pinned`, to GMs only), and carried by a campaign archive (at most six; never on a template). `PUT /api/campaigns/:id/maps/:mapId` takes `pinned` (409 past six or on a template); the MCP server's `update_map_settings` takes `pinned` and `list_maps` reports it.
- Atmosphere › Music › **YouTube** (off unless the server sets `YOUTUBE_ENABLED=true`): the GM pastes a watch, `youtu.be`, Shorts or embed link, sees the video's title (asked from YouTube's oEmbed endpoint by the server, with a 4 s timeout, or typed by the GM) and plays it for everyone. The video is part of the one now-playing state (`source: 'youtube'`, `videoId`, `title`), so **Pause**, **Next**, the volume, late joiners and the end of the video (the vibe's track comes back) work as for the campaign's own audio. Every member's page shows YouTube's own player, 200 by 200 px and never hidden, in a small card at the top right of the map (on a phone above the tab bar), started by the same **Sound on** tap and kept within a few seconds of the server's position; it may show ads, which nothing blocks or skips. The server checks the video id (`^[A-Za-z0-9_-]{11}$`) and refuses playlist links and other addresses. New route `POST /api/campaigns/:campaignId/youtube/lookup` (GM); new `atmosphere.control` action `{ action: 'youtube', videoId, title }`; `GET /api/config` gives `youtube.enabled`. While it is on, the page's Content Security Policy also allows `https://www.youtube.com` in `script-src` and `https://www.youtube-nocookie.com` in `frame-src` (backend and the frontend's nginx; the frontend image renders its nginx config from `YOUTUBE_ENABLED`). With it off there is no YouTube in the page, the policy is unchanged, and the server refuses YouTube controls and reads a stored video as stopped. A campaign archive does not carry the video that was playing.
- An optional starter music pack: an administrator's script (`import-starter-music`, [DEPLOYMENT.md](docs/DEPLOYMENT.md#optional-starter-music-pack)) downloads CC BY 4.0 tracks by Kevin MacLeod from incompetech.com, checks each as an audio upload, stores it in the global library with its licence credit as its description, and with `--campaign <id>` makes one playlist per mood in that campaign and sets it on the campaign's mood of the same name where that mood has no playlist yet (seeding the starter moods first if the campaign never had them). `--dry-run` lists what it would do; running it again skips what is there. The repository holds only the track list, no audio.
- Atmosphere › Music: playlists of the campaign's audio, made in **New playlist from your audio** (name, tracks, order), played, paused, edited and deleted from their row. A **Now playing** card shows the track, its source, its progress and times, **Previous**/**Pause**/**Next**, the table's volume, **Crossfade** (4 s, or off) and **Shuffle**, and how many players hear the music. The server keeps one now-playing state per campaign (the last GM action wins) with its own clock, so every page plays the same point of the track, a late joiner comes in where the table is, and the table moves on to the next track, or back to the vibe's track after a one-shot, when the track ends on any member's page, without the GM's tab. New socket events `atmosphere.control`, `atmosphere.state`, `atmosphere.track.ended`, `atmosphere.listening`, `atmosphere.state.request` and `atmosphere.listeners`; new routes `GET`/`POST /api/campaigns/:campaignId/playlists` and `PATCH`/`DELETE /api/campaigns/:campaignId/playlists/:playlistId`. A player can fetch only the campaign track playing and the one after it. Volume and fades use the audio element's volume; a browser that ignores a volume set from script plays at the device's volume and cuts to the next track at the end instead of fading. While a browser waits for a tap before it plays, a **Sound on** pill shows; one tap starts the sound. Playlists go into a campaign archive, with their tracks when **Include audio assets** is ticked; an import without them leaves those tracks out and says which. The Ambient Audio list in the Atmosphere panel is gone: a single track still plays through `atmosphere.audio.set`, the REST route and the vibe periods.
- Atmosphere › Moods: one tap sets the map's tint, the weather and a playlist together. Every campaign starts with six moods (Crypt, Misty Forest, Haunted House, Thunderstorm, Tavern, Campfire), each with its tint and weather and no playlist until you pick one; **New mood** and **Edit** make, change and delete your own (name, tint, weather, playlist). The mood in force shows **Active**; tapping it again ends its tint. A mood's tint is drawn over the map instead of the vibe's until you switch the vibe or end the mood; the vibe itself is unchanged. A mood without a playlist leaves the music as it is, and one whose playlist is already playing lets it play on. The mood in force is part of the server's now-playing state (`state.mood`, its id and tint), written with the weather and the playlist in one step, so players get all three at once and keep them over a reload. New socket action `atmosphere.control` `{ action: 'mood', moodId }`; new routes `GET`/`POST /api/campaigns/:campaignId/moods` and `PATCH`/`DELETE /api/campaigns/:campaignId/moods/:moodId`. Moods go into a campaign archive; an import points each at its own copy of the playlist, or none.
- **Library › Items** for the GM (on a phone **⋯ › Items**): the campaign's Item Library, as the server lists it, with search and filters for source and rarity; each item shows its type, rarity, value in gp/sp/cp, weight, where it comes from (**Campaign**, **Changed**, **Server** or its import tag) and **Hidden**. **Change for this campaign** saves a server item's new price or other fields as the campaign's own version of it (a save that changes nothing makes none), and **Reset to server's** drops it again. **New item**, **Edit** and **Delete** for the campaign's own items (name, type, rarity, attunement, value, weight, hidden, description); **Hide from players**/**Show to players**; **Give to character…** gives a 5E character of the campaign a quantity of the item. A sheet holding a changed item shows **Library changed — apply?** in its editor. The list is read again when the tab opens and after each change. Players get no Items tab; their Library stays the Spells. The Library's text tabs now take each its label's width so four fit the panel.

- A creature at 0 hit points or fewer is shown as down to the whole table, even with its HP bar off: its token is faded and crossed out on the map, and the hover card and the initiative tracker say **Down** (the tracker fades its picture). A player not sent the hit points gets `down: true` from the server instead, never the numbers; a hidden token, and an obscured one not revealed to them, carries nothing. The GM's view works it out from the hit points. A player's map no longer counts such a creature as standing in the way.

### Fixed

- The page's security policy lets the music player play its moment of silence (`media-src 'self' data:`), so the tap that unlocks the music works behind the bundled nginx too.
- Alignment and spacing: Dice tab rows and roll history, dialogs (title, close button, icon, buttons), the token card's padding, the Party panel, the Gallery list and the panels' content inset (now under the panel title), the Spell area number fields (no native spin arrows beside the select).
- Token Manager, Spell area card and dialogs on the shared UI parts: the Token Manager's header is the panels' header, its rows list each token's name and pills with the actions as outlined buttons under them (Hide, Obscure, Spirit and Move drawn pressed while on), and it has no text under 12 px; dialogs keep their close button's icon on the padding edge and give it a 44-px touch area around its drawn box; a confirmation's warning icon sits small in its title, its message runs from the same left edge as the title and the buttons, and its two buttons share the footer's width; the cards beside the map's rail keep their close icon 16 px in and a focused control's ring in view. The developer geometry sweep can now measure these surfaces too.
- Notes, the Library panels (Creatures, Token Templates, Spells), Scenes, Mapmaker and every dialog footer on the shared UI parts. Dialog buttons: from 640 px wide they sit at the right at their own width (at least 96 px), the main one last; narrower, two share the row and three or a long label stack, never cut off (Create User and the scene copy dialog now put Cancel first). Library panels have the panels' header (title, count, close 16 px in, no icon) and wrap long names instead of cutting them; the Creature Library's CR filter keeps its width beside Source. Scenes: the header's close button is 16 px in like the title, scene titles wrap in full, **Templates** has its own header with a count at the end of the scene list's scroll instead of a section pinned under it, and Active, Preparing and Template are pills. Mapmaker: one header (title, **Save**, **✕ Done**) that is also the handle to move the panel, no card inside the card, the tools with Undo and Redo on one five-column grid, **Another colour** round like the other swatches, the colour pills as tall as the Texture list, and no text under 12 px. Notes: its controls are the shared field, list and icon buttons. The geometry sweep starts each surface in a fresh browser context and can open the Library panels, Mapmaker, Invite, About and Crop Avatar; `scripts/seed-ui-fixtures.mjs` adds the scenes, template, creatures, token templates, spell and note they need.
- A public roll for a token whose name is hidden no longer carries the name in its purpose or label; the server replaces it with *Unknown creature*, as it already did for the roller's name.
- Hidden tokens show on the GM's map at three quarters instead of half, with a dashed ring besides the red dot, so they stand out on dark maps.
- The AI writing help card no longer cuts off the focus ring of its request field at the sides.
- The stat block card's header keeps the same space above the name as at its sides.
- "No map loaded" was shown twice; the hint now says to open a scene when the campaign has some, and tells a player the GM has not opened one.

### Fixed (Library rows and filters)
- **Library**: on Creatures and in the Token Manager the second line's columns line up down the list again after the panel was closed or another tab opened; before, the bold value and the fact started at a different place on every row.
- **Creatures**: a creature the book gives no challenge rating (a sidekick's **Challenge —**) shows **CR —**, unknown rather than 0, and keeps its columns.
- **Library** filters, the same on every tab: the source filter lists each import's tag (as its source pill shows it) under **Imported**, after **All imported**, on Spells, Creatures and Items. Creatures show **All CRs** and **All sources** side by side, as Spells do, instead of behind **Filters**. Items put the rarity first and the source second. `GET /api/campaigns/:campaignId/creatures` answers `importedSources` and reads `source` as `campaign`, `instance`, `imported` or one source as stored (`srd`, `custom`, `custom:<tag>`, as before).
- **Library**: Spells filter by range between level and source (**All ranges**, **Touch**, **Ranged**; a Self spell shows only under **All ranges**), and Creatures list only the campaign's game system's creatures (and those with none recorded), without the game system select that offered all systems.
- **Spells**: a campaign setting, **Players may read imported spell texts** (off by default, kept in a campaign archive), lets that campaign's players read the description of a spell imported from Markdown; imported items and creatures stay the GM's. Players keep a read-only Spell Library. `PUT /api/campaigns/:campaignId` takes `playersReadImportedTexts`.
- **Library**: in a narrow panel the filter selects of Spells, Creatures and Items show short labels instead of cut-off ones (**Level**, **Range**, **Source**, **CR**, **Rarity**; a choice as **Lv 3**, **Touch**, **CR 1/4**, **Own**, or an import's tag); the open list and the name a screen reader reads keep the full words.
- **Library**: on every tab only the header, the tabs and the search row stay put; the filters, any open import and the list scroll as one, with a round **Back to top** button once a screen down. Beside the search, **+** makes one at once (**New spell**, **New creature**, **New item**, **New Template**) and the import button starts the tab's one import or opens a menu of several; each shows only to whoever may use it. The SRD credit sits under the list it credits. The Token Manager, which has no search row, keeps **New token** and gains the scrolling and Back to top.
- **Scenes**: **+** beside the scene search opens **Create scene** at once (it asks for a picture or a drawing), and the import button starts **Import UVTT**, in place of the two wide buttons above the search; a scene from a template comes from **Use template** on the Templates tab.
- **Scenes**: an **All scenes** button beside the search switches between the folders and one list of every scene by name (kept per device; no moving there), and the heading over the scenes in no folder reads **No folder**, shown only where some scene is in none and folders or pins stand beside it.
- **Library** sort: a button right of the search field on Spells and Creatures (as tall as the field, a 44 px target on a touch screen) goes from name A–Z to the level or CR lowest first, then highest first; its icon and name say the sort in force, and each device keeps its choice. Cantrips count as level 0, fractional CRs as numbers (0 < 1/8 < 1/4 < 1/2 < 1), a creature without a CR comes last either way, and ties go by name. Creatures are sorted by the server, so every page follows the sort: `GET /api/campaigns/:campaignId/creatures` takes `sort` (`name`, `cr`, `-cr`).

### Fixed (conditions on the sheet and the token)

- A player character's conditions are kept in one place, its character sheet. A 5E or Horror d100 sheet's conditions (and a 5E sheet's exhaustion, as **Exhausted**) show on every token of that character, on every map of its campaign, as soon as the sheet is saved; a listed condition the GM, or the player on their own token, marks or takes off on the token is ticked or unticked on the sheet, so it counts for the rules too (Poisoned and exhaustion cancel advantage on initiative). Effects and conditions typed by hand stay on the token alone. Only the character's owner and the GM change the sheet's conditions: a player controlling a token of someone else's character is refused them there (403) and may still change the token's own. A new token for a character takes its sheet's conditions as well as any it is given. When a character comes into the campaign later (assigned, or its owner joins by invitation), its sheet and its tokens there are merged the same way. Tokens reach players through the same filtering as before (a hidden token is not sent, an obscured one carries no conditions, an out-of-sight one on a lit map is not sent); a condition marked on a hidden token of the character is still the character's, so its sheet, which every member can read, and its visible tokens show it. On upgrade, a migration merges the two lists once, losing nothing: each sheet takes the listed conditions its tokens carried, and each token the ones its sheet recorded. Fantasy d20 sheets, whose conditions are free text, are not linked.

### Added (PDF viewer)

- Documents: a PDF shows inside the reader in Chrome, Edge, Safari and on phones and tablets, drawn by PDF.js (`pdfjs-dist` 5.5.207, Apache-2.0, its legacy build, documented for Safari 16.4 and later) onto canvases: the pages scroll fitted to the reader's width, with the page in view (**Page 3 of 12**) and **−**/**+** zoom. Only the page in view and its neighbours are drawn, one at a time, at most about 4 megapixels each, and PDF.js loads only when a PDF is opened. It shows pictures only: no text layer, links, forms or scripts. The Content-Security-Policy is unchanged; PDF.js's worker and its JavaScript JPEG 2000 decoder are served from `assets/pdfjs-<version>/`, and it uses neither WebAssembly nor `eval`. Firefox on a computer keeps its own viewer. If a PDF cannot be shown, **Open this PDF in a new tab** is offered as before. Text in a font the PDF does not embed may show in a substitute font.

### Fixed (token links)

- A token linked to a creature through the token update route (as the MCP's `update_token` does) now takes the creature's stat block, and its full hit points when it has none, so the token card offers its Stat block; a creature of another campaign is refused.
- Stat block card: the same space under the header as above the name, the divider midway.

### Changed (under the token)

- The HP bar sits across a token's top edge with its hit points in it ("7/13 +4"), screen-sized and readable at any zoom; the name plate (13 px) sits under the token; condition badges stand above the bar. **HP numbers** under Display on this device turns the numbers off for a thin bar. Who sees a bar is unchanged.
- Campaign card: one role pill, status pills of equal size, the delete button beside the role pill. Token card: Close drawn as a box like Stat block, the same inset on both sides.

### Added (follow-up)

- **Select** tool on the map's rail (key `S`): drag a box to select several tokens, Shift/Cmd-click to add or take one out; drag one to move them all (offsets kept, snapped and kept on the map, permissions per token), the arrow keys move them all; the GM's bar shows the count with Hide/Reveal and Remove for all, and `H` hides or reveals them all. Touch: with the tool on, one finger draws the box.
- **Scenes** tab for the GM in the tab column and the tablet dock (Library ▾ › Scenes stays; on a phone it stays in ⋯ › Library).

### Fixed (follow-up)

- Token Manager: equal picture tiles, pictures shown whole, one picked style for every tile, None as a circle; number fields without spin arrows.
- Gallery: folder names keep their case with a count pill; outlined, evenly spaced action buttons with a folder icon; the sharing state said plainly (Hidden from players / Shown to …) with the pills under "Show to"; rows aligned with their picture.
- Token name plates: 12 px text centred on its capitals, more room at the sides, measured again once the font has loaded.

### Added (folders)

- **Scenes** panel: scenes go in folders, folders in folders ("Act I/Arc C", at most four deep, 200 characters). Folders fold open and shut (remembered on the device) and show their scene count. **Move to folder…** in a scene's or template's menu picks a folder as a pill or takes a new path; **Move up**/**Move down** move a scene in its folder and a folder among its siblings. Never-moved scenes keep the natural order of their names ("Room 2" before "Room 10"). A search field at the top filters scenes and templates by name, inside folders too, and shows each hit's folder.
- **Notes** panel: a **Folder** selector; **Choose a note…** lists the notes of that folder in their order; **Move to folder…**, **Move up** and **Move down** in a note's **⋯** menu, the folder's own order in the folder's **⋯**.
- API: `folder` and `position` on creating, updating, duplicating and template copies of maps (the UVTT import too) and on personal notes; `PUT /api/campaigns/:campaignId/maps/folders` (GM) and `PUT /api/campaigns/:campaignId/notes/folders` store the folder order. `GET …/maps` (GM) and `GET …/notes` answer in panel order with `folders`. Players never receive a scene's folder or the folder orders. Campaign exports carry scene folders and their order; older exports import as before.
- MCP: optional `folder` and `position` on `create_map_from_image`, `import_uvtt`, `update_map_settings`, `duplicate_scene`, `save_scene_as_template`, `create_scene_from_template`, `create_note` and `update_note`; `list_maps` and `list_notes` give each item's folder and position.

### Added (large map pictures, server)

- `MAP_PICTURE_MAX_SIDE` sets the longest side a map picture is kept at (1024 to 16384 px, default 4096 as before), so large battle maps can stay sharp; `GET /api/config` reports it as `mapPictureMaxSide`. Raise `MAX_MAP_SIZE_MB`, `NGINX_MAX_BODY_SIZE` and `BACKEND_MEMORY_LIMIT` with it (see Upload Size Limits in `docs/DEPLOYMENT.md`). Pictures shrunk before stay shrunk; upload them again.
- `GET /api/assets/maps/:id?size=4096` or `?size=8192` serves a smaller copy of a large map picture, for devices that cannot hold the picture itself. Copies are made on the first request, one at a time, kept in `uploads/cache/maps/`, deleted with their picture, and left out of Admin Panel backups and campaign exports; the leftover-file report lists a copy whose picture is gone.

### Added (large map pictures, client)

- The map loads a map picture's 4,096 px copy first and a sharper one once zoomed in past it: the picture itself on a laptop or desktop, the 8,192 px copy on an iPhone or iPad or a device reporting 4 GB of memory or less. The copy stays drawn until the sharper picture has decoded, and every copy is stretched across the map, so walls and tokens stay aligned. The grid preview in Create/Edit scene and the Gallery viewers always use the 4,096 px copy; the spirit layer does on an iPhone, iPad or low-memory device.
- A device whose page closed while loading the sharper picture keeps that map at the smaller copy and says so when it opens (a marker per picture and level in the browser's storage, set before the larger load and cleared five seconds after it is shown).
- **Display on this device › Large map pictures**: **Light** keeps every map at the 4,096 px copy on that device.

### Changed (large map pictures, client)

- Zoom out goes down to the whole map: the floor of 10 % is lowered to the fit of a larger map, so a 16,000 px map fits on a tablet; **Fit map** and Ctrl/Cmd 0 fit it whole.

### Changed (dice rolls for tokens, server)

- `dice.roll` and `POST /api/campaigns/:id/dice-rolls` take an optional `tokenId` and `mapId`. The server then names the roll by the token: one whose name is kept from the table (obscured, name hidden, hidden or on the spirit layer) goes under "Unknown creature" whatever name the client sends, and its own name is stored in a new `DiceRoll.realName` column (migration `dice_roll_real_name`) and sent as `realName` to GMs only, live and in `GET …/dice-rolls`; a player's copy has no such key. Initiative rolls store and send it the same way. Older rolls keep a null `realName`.
- A roll for a hidden token (`visible: false`) is secret unless the request sends `secret`, so the table is not told that something hidden acts. A player naming a token they are not sent gets an ordinary roll.

### Changed (dice history and rolls for tokens, client)

- The Dice log's rows are larger and cut nothing short: line 1 names who rolled and what for, wrapping, with the time on its baseline; line 2 the expression and the dice; on the right the time, and under it the total, larger and bold (green for a natural 20, red for a natural 1, with **Crit!** or **Fumble!** under it). No line starts with the "·", "(hidden)" or the Secret mark.
- A GM sees a roll for a token kept from the table under the token's own name, marked "(hidden)"; players still see "Unknown creature".
- On a phone the seven dice wait behind **More options** with the other choices, so the half-height Dice sheet shows a whole roll; the expression and **Roll** stay in sight.
- Rolls from a token's Roll..., its stat block card, its sheet and the Initiative rows name the token (`tokenId`, `mapId`) and leave `secret` to the server, so a hidden token's roll is secret by itself. Rolls while the GM prepares a map the table is not on stay secret as before.

### Changed (the Mistwarden name)

- Campaign exports are `.mistwarden` files. `.cozyvtt` archives from earlier versions still import.
- Exported character files carry `mistwardenVersion`; files with the old `cozyVttVersion`, such as those in `Examples/`, still import.
- An instance whose name was still the old default, `CozyVTT`, is renamed `Mistwarden` (Admin Panel → Settings). A name you chose stays.
- `backup.sh` writes `mistwarden_*.sql.gz` and `mistwarden_*.uploads.tar.gz`. Older `cozyvtt_*` files are still kept private, pruned and listed by `restore.sh`; a script of your own that copies backups by name should match both.
- The picture of a drawn map is tagged `mistwarden-drawn-map`; a migration renames the old `cozyvtt-drawn-map` tag, and the old tag still counts, so a backup from before the upgrade restores with its drawn maps paintable. Going back to an earlier release after the upgrade needs a backup taken before it.
- The theme once called **Cozy Default** is **Warm Earth**; a user or instance that chose it keeps it. The guides, `SECURITY.md` and the issue templates name Mistwarden and link to this repository.

### Added (Item Library, server)

- Item Library on the server, with no interface yet. The instance holds imported items (`custom:<tag>`) and an administrator's own; a campaign has its own items, which its GM may hide from the players, and overrides of instance items (a copy that keeps the source and takes the instance item's place in that campaign). Members list and read what they are shown; an imported item's description goes only to the GM and administrators, as for imported spells (one shared check now). A hidden item is shown only to the GM and to a player whose character holds it; another player's sheet comes without its link, over HTTP and the socket.
- The GM can give a 5E character an item (`POST /api/campaigns/:id/characters/:characterId/inventory`): a new inventory row copied from it (value in gp from the item's cost in copper), or more of the row already linked to it. It is sent to the table at once; an editor open on that sheet must reload before it saves.
- 5E inventory rows carry `libraryItemId`, `libraryAppliedId` and `librarySyncedAt`, spell rows `librarySpellId`, `libraryAppliedId` and `librarySyncedAt`, all optional. A save that adds a link to an item or spell its editor cannot see is refused; a new character (a character file from elsewhere, say) has such links dropped and keeps the rows. Sheets without links are unchanged.
- Item import from Markdown for administrators (`POST /api/items/import-markdown`, dry run by default in the MCP tool): equipment tables (name and cost columns, kind from the heading, group rows as subtypes) and magic item entries (a heading and a type line, or both on one heading; several rarities stored as *varies*, the subtype keeping the book's rarities). `stopAtHeadings` ends an item's text at named headings, for a book whose headings are all of one level; services priced per day are skipped. `DELETE /api/items/imported/:tag` removes an import and leaves campaign overrides.
- A character that goes into a campaign (assigned, or brought along when accepting an invitation) or is created keeps only the library links usable there; the rows stay.
- MCP tools `search_items`, `get_item`, `give_item` (co-GM only), `import_items_markdown` and `delete_imported_items`.
- Campaign export and import carry the campaign's own items, hidden ones and overrides included; an override finds its instance item again by source and name, or stays as an item of its own with a warning.

### Added (sheet library pickers)

- 5E sheet editor: **Add from library** on the Inventory and Spells tabs of a character in a campaign, for the GM and for players on sheets they can edit. Each opens a searchable list of the campaign's Item Library (filters for kind and rarity; a player never sees a hidden item) or Spell Library (filter by level). An item becomes a row with its name, weight, value (its cost in gp), whether it is equippable or needs attunement, and its damage, properties and armor class as the notes; picking an item the sheet already holds adds one to that row. A spell becomes an unprepared row with its level, ritual and concentration, once per sheet. Rows are linked to the library and saved with the sheet; free-text rows work as before.
- A linked row shows **From the library**, which opens what the library says of it now (an item's type, attunement and stats, a spell's casting time, range, components, duration and area, and the description where the reader may read it), on the sheet and in the editor. In the editor, a row whose library entry changed since it was copied (edited, or the campaign's override made or removed) shows **Library changed — apply?**; **Apply** copies the library's fields again and keeps the quantity, equipped, attuned and notes (a spell keeps prepared). A linked spell's **Place area** uses that spell, whatever the row is named.
- The campaign spell list (`GET /api/campaigns/:id/spells`) now includes each spell's `updatedAt`.

### Changed (Item Library, server)

- Spell import and the SRD spell seed leave a stored row whose content is unchanged alone (reported as `unchanged`), so its `updatedAt` stays.

### Added (dice sound)

- **Display on this device › Dice sound** (**Off** or **On**, off by default): a short, quiet rattle when a roll this device may see lands (your own and others' public rolls, never someone else's secret roll), only while the tab is visible and at most one per 150 ms. It is made with the Web Audio API, so there is no audio file; on an iPad it starts after the first tap or key press once the setting is on, and follows the device's volume and silent switch.

### Added (token vision and reveals)

- Vision on or off per token (Edit Token, under **Sight**; GM only): a token with its vision off (a familiar, a mount, an unconscious character) is still drawn and still sent to its controller, but on a lit map it gives them no sight beyond its own square, on the server and in their browser. Stored on the token as `visionEnabled` (absent is on); sent only to the token's controller. The MCP `update_token` and `update_tokens` tools take `visionEnabled`, and `list_tokens` and `get_map` report it.
- Reveal an obscured token to chosen players (Edit Token, **Show its identity to**, shown while the token is obscured; GM only): those players are sent it as it is and as not obscured, everyone else still the nameless shape, on every path (map fetch, the map re-sent after a change, moves, the initiative order). Taking a player off the list sends them the shape again at once. The list (`revealedTo`) holds only players of the campaign (anyone else named is dropped) and is sent to no player. Hit points, darkvision and a hidden name stay as for any player who does not control the token. A plain map copy keeps the list; a scene template and a scene made from one do not; a campaign export leaves it out, like the controller. The GM's player preview shows a revealed token as that player sees it. The dice log still names an obscured token *Unknown creature* to everyone.

### Added (token picture framing)

- **Adjust framing** for a token picture, in the Asset Library's details of a token picture and in **Edit Token** (Token Image): drag the picture in a circle (mouse, finger or pen) or move it with the arrow keys, zoom it with the slider (100 to 400 %), **Reset** to the whole picture, **Save**. Its owner, its campaign's GM or an admin may change it. The picture is cut the same way wherever it is drawn: on the map (also while carried), in the token card and the compact token sheet, the Party roster, the Token Roster, the Token Manager, the initiative list and its add list, Edit Token, the Asset Library's tiles and the picture grids, the token templates, the Creature Library and the character cards. A picture with no framing set looks as before. The map draws a part of the same picture, so no extra picture is held in memory. Open tables redraw at once (`asset.framing.updated`, sent only to members who may read the picture).
- `PATCH /api/assets/:id/framing` sets it (`focusX`, `focusY` 0 to 1, `zoom` 1 to 4) and `GET /api/assets/framing?ids=` reads it for up to 100 pictures; asset lists and `GET /api/assets/:id` carry the three fields. Campaign export and import carry them; an archive without them imports with the whole picture.
- MCP: `set_token_framing`, and `list_tokens` gives each token's `picture` (asset id and framing).

[Compare 1.1.0...1.2.0](https://github.com/robinesken97/mistwarden/compare/v1.1.0...v1.2.0)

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

The first Mistwarden release: CozyVTT 1.7.0 with its own look and name. No feature changes.

### Added

- The Mistwarden theme (dark surfaces, lilac accent, lantern glow) and the Mistwarden font (Iowan Old Style or Palatino headings, the device's own text font). Both are the defaults for a new instance; CozyVTT's 16 themes and 8 fonts stay selectable.
- The lantern as logo, favicon and home-screen icon, a night scene behind the pages outside a campaign, and corner marks on the sign-in and welcome cards.

### Changed

- The name Mistwarden in page headers, the browser tab, setup, sign-in, messages, emails, the authenticator issuer, the example settings and the README. The About window says Mistwarden is based on CozyVTT and links this repository's source.
- Dashboard cards open with a quiet arrow button, icons take their text's colour, Log out is a quiet button, icon buttons are centred for a mouse as well as a finger, the map's zoom readout is the toolbar's text size, Player Preview's controls use line icons, and fields the browser fills in keep the theme's colours.

### Upgrading from CozyVTT 1.7.0

No manual step. One database migration changes only the defaults for a new instance's name, theme and font; an existing instance keeps the ones it has. Campaign archives keep the `.cozyvtt` format and import in both directions.

---

# CozyVTT history

The entries below are CozyVTT's, up to the 1.7.0 release Mistwarden is based on.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/).

The notes for 1.5.4 and earlier were shortened in 1.6.0. The full notes of each release are in `CHANGELOG.md` at its tag, such as [v1.5.4](https://github.com/CheekyChinchilla/CozyVTT/blob/v1.5.4/CHANGELOG.md).

Game systems and the game master's role are called by their current names throughout.

---

## [1.7.0] - 2026-11-12

### Upgrading from 1.6.0

**This release changes your database. Back up before you upgrade.** The names CozyVTT stores for its game systems and for the game master's role have changed, and the Horror d100 character sheet has been rebuilt on the open d100 rules. Every campaign, character and template you have is kept. Every saved Horror d100 character is converted to the rebuilt sheet and keeps its original values beside the new ones. Once you have upgraded, the only way back to 1.6.0 is the backup you take now.

1. Back up, with the stack running (see [Database Backups](docs/DEPLOYMENT.md#database-backups)):

   ```bash
   ./backend/scripts/backup.sh
   ```

   It ends with `Backup complete:` and the file it wrote, `./backups/cozyvtt_YYYYMMDD_HHMMSS.sql.gz`. Copy the `backend/uploads/` folder somewhere safe as well. A backup made with **Create Backup** in the Admin Panel holds both and does as well.

2. Rebuild and restart:

   ```bash
   git pull origin main
   docker compose up -d --build
   ```

On the first start two things happen by themselves, in this order, before CozyVTT answers anyone:

1. **A database migration renames the stored values.** Each campaign, character, character template and creature keeps its game system under the system's new name, and each GM keeps the role under its new name. The GM's chat messages, the drawings for the GM alone, and the stat blocks of creatures and tokens are renamed the same way. Anything a script stored for the unfinished fourth game system is kept and now has no game system. No row is deleted, and the migration is undone as a whole if any part of it fails.
2. **The backend converts every saved Horror d100 character and character template to the rebuilt sheet,** one at a time. **What you will notice** below says what changes on them. Sheets of the other systems are left as they are.

The first start takes longer than usual on a large instance. The migration writes the campaigns, characters, character templates and creatures out again, so the database's disk needs free space of about their size for it; if the disk fills, the migration fails with nothing changed. To see how it went:

```bash
docker compose logs backend | grep -i -e migrat -e "Horror d100"
```

You should see `Migrations completed successfully`. If the instance has Horror d100 characters or templates from before this release, a line reading `Converted the stored Horror d100 sheets to the rebuilt sheet` follows, with how many were converted (`converted`), how many of those kept a value it could not place (`keptValues`) and how many could not be converted (`failed`). Each sheet that kept such a value has a line of its own with the sheet's id, and so does each that could not be converted. A sheet that could not be converted is still shown in the rebuilt shape, and every later start tries it again.

There is no new or removed setting, and no manual step. The backend and frontend containers are rebuilt with the new code. `nginx/nginx.conf` and `docker-compose.yml` do not change, so `git pull` does not stop at your own edits to them, and a proxy of your own in place of the bundled nginx needs nothing new.

Coming from 1.5.4 or earlier, read the **Upgrading** notes of every release in between too, oldest first. The commands are the same, and the migration and the conversion run whatever version you come from.

An install without Docker upgrades with the commands in [Without Docker](docs/DEPLOYMENT.md#without-docker): its `npx prisma migrate deploy` runs the migration, and the restart after it converts the sheets.

**If the migration fails.** The backend's log shows `Migration failed`, and `docker compose ps` shows the backend as `Restarting`. Your data is as it was before the upgrade. The database has noted a migration that did not finish, though, and the backend does not start until you clear that note and let the migration run again. The log gives the cause once, at the first failure, and the section linked below shows how to find it. Where there is a cause you can remove, such as a full disk, remove it first. Then:

```bash
docker compose run --rm -u appuser --entrypoint ./node_modules/.bin/prisma backend migrate resolve --rolled-back 20261112013825_name_systems_and_gm_role
docker compose up -d
```

The first command should say the migration is marked as rolled back. The backend may then take a minute or two to come up, after which `docker compose ps` shows it as `healthy`. `docker compose exec` is no use here, because it needs a running backend. Without Docker, run `npx prisma migrate resolve --rolled-back 20261112013825_name_systems_and_gm_role` in the `backend` folder, then `npx prisma migrate deploy` again. If the migration fails a second time, go back to 1.6.0 as described next and open an issue with the last lines of `docker compose logs backend`. See [The backend keeps restarting, and its log says `Migration failed`](docs/DEPLOYMENT.md#the-backend-keeps-restarting-and-its-log-says-migration-failed).

**Going back to 1.6.0 needs the backup from step 1.** 1.6.0 cannot read a database this release has renamed, so checking out the old code is not enough. From the CozyVTT folder, with your own backup's name in the second line:

```bash
docker compose stop backend
./backend/scripts/restore.sh ./backups/cozyvtt_20260101_030000.sql.gz
git checkout v1.6.0
docker compose up -d --build
```

The backend is stopped first so that this release cannot upgrade the restored database again. The restore script asks you to type `yes`, and prints `Restore complete` when it is done; leave out the restart it then suggests, since the last line starts 1.6.0. Everyone signs in again afterwards. With a backup from the Admin Panel, a `.zip`, use these three lines in place of the second, then delete `restore-me.sql.gz`:

```bash
(umask 077; sudo unzip -p backend/backups/backup-2026-01-01T03-00-00.zip database.sql | gzip > restore-me.sql.gz)
./backend/scripts/restore.sh restore-me.sql.gz
sudo unzip -o backend/backups/backup-2026-01-01T03-00-00.zip 'uploads/*' -d backend/
```

The restore also takes back everything done since the upgrade. After going back, reload every open CozyVTT tab, since a page still open from this release sends 1.6.0 requests it refuses. To upgrade again later, run `git checkout main` before `git pull origin main`. Without Docker, stop the backend, restore the backup with `DATABASE_URL` set as [Via the included scripts](docs/DEPLOYMENT.md#via-the-included-scripts) shows, run `git checkout v1.6.0`, then run the commands in [Without Docker](docs/DEPLOYMENT.md#without-docker) from `cd backend` on, which build and start 1.6.0.

**Campaign exports and character files go forward only.** A campaign archive or a character file made by any older version imports into this release with its game system, and a Horror d100 character file is converted as it is imported. The files this release writes carry the new names. 1.6.0 and older refuse such a character file, and import such an archive with no game system and without its drawings for the GM alone.

**Backups from older versions still restore.** A backup made by any version from 1.5.0 to 1.6.0 restores into this release and ends up renamed and converted, as an upgraded instance does. The Admin Panel's restore does that before it finishes. After `restore.sh`, restart the backend straight away, because the running backend cannot read the restored database until it has. See [Database Backups](docs/DEPLOYMENT.md#database-backups).

#### What you will notice

- **People who registered, and the administrator the setup wizard made, show when they last signed in.** In the Admin Panel's **Users** tab, an account that still shows **Never signed in** gets its date the next time its owner opens CozyVTT.

- **Someone who uploaded a campaign picture but does not run the campaign may be asked to try again later before deleting or moving it.** That happens while handouts from before 1.6.0 are still being checked for the pictures they show.

- **The game systems are now called 5E (SRD 5.1), Fantasy d20 (ORC) and Horror d100.** Every campaign, character and template keeps its system under the new name.

- **The campaign's game master is now called the GM.** A player sees it in the **Campaign Roster**, in **Campaign Info** and in the chat's **To** list.

- **The Admin Panel's Status card may say Degraded where it said Healthy.** Its **WS** part now tries a live connection from your browser, so behind a proxy that does not pass WebSocket connections it says **Polling only**. See [Minimum proxy requirements](docs/DEPLOYMENT.md#minimum-proxy-requirements).

- **A Horror d100 character's characteristics are on a new scale: each old number divided by 5 and rounded to the nearest whole number.** A STR of 60 is now 12, and a click on it rolls at five times that, 60%.

- **A Horror d100 character's APP is now CHA.** Its number is converted like the others, and EDU is now optional.

- **Luck on a Horror d100 sheet is a roll at five times POW.** The Luck score a character had is kept in **Original values** and is no longer used.

- **Every Horror d100 skill the rebuilt sheet lists keeps the value it had.** Some sit under new names, such as **Insight** for Psychology and **Fine Manipulation** for Locksmith.

- **Charm, Intimidate, Survival and Art/Craft are under Own Skills where a character had used them.** One left at its starting value, with no specialisation, note or tick, is off the sheet and still listed in **Original values**.

- **A Horror d100 character's hit points and power points are worked out again from the new characteristics.** The damage taken and the points spent are kept.

- **A Horror d100 character's maximum Sanity is now 100 less its Knowledge (Blasphemous Lore), and at most 99.** Current Sanity above the new maximum comes down to it, and the Sanity numbers the character had are in **Original values**.

- **MOV is 10 on every converted Horror d100 character.** You can change it in the editor.

- **Each filled box of the Horror d100 Backstory tab is now a titled note on the Story tab.** So are a character's talents, its long-term insanity tick and the notes it had under Luck, and notes can be added, renamed, moved and removed.

- **Original values, at the bottom of a converted character's Story tab, lists the numbers it had before the upgrade.** The character's owner and the campaign's GM see it, and nobody can change it. See [Horror d100](docs/USER_GUIDE.md#horror-d100).

#### What to do afterwards, if it applies to you

- **Reload any CozyVTT page left open through the upgrade.** Until you do, it can lose the GM's controls, and it shows a Horror d100 sheet wrongly and cannot save one.

- **If you play Horror d100, ask each player to look over their character.** Any number on it can be set to what your table wants, and **Original values** shows what it was. See [Horror d100](docs/USER_GUIDE.md#horror-d100).

- **If the backend log names a Horror d100 sheet that kept values it could not place, open that character.** The values are listed under **Kept as written** in its **Original values**, for its owner or the GM to put where they belong.

- **If you copied very deeply nested folders into `backend/uploads/` by hand, make a new backup after the upgrade.** A restore now refuses a backup holding a name over 1,024 bytes; this version's **Create Backup** leaves such a file out and logs its name. See [Database Backups](docs/DEPLOYMENT.md#database-backups).

- **If a campaign has a picture or sound uploaded before 1.5.2 under a file name over 500 characters, export it again.** An archive made before this version leaves that file out when it is imported. See [Campaign Export & Import](docs/GM_GUIDE.md#campaign-export--import).

- **If other people use your instance, keep About CozyVTT where they can open it.** The licences of the game rules CozyVTT uses ask for their credits, which that window shows, so a change of your own to the app must leave it in place. See [the hardening checklist](docs/DEPLOYMENT.md#hardening-checklist).

### Added

- **The GM can make a member a spectator, or a player again.** Choose **Player** or **Spectator** beside them on the **Members** tab of **Campaign Settings**, and their open page follows at once. Each button on a member's row is now big enough for a finger. See [Changing a member's role](docs/GM_GUIDE.md#changing-a-members-role).

- **You can change your email address from your Profile & Settings page.** **Change Email** asks for your current password, and the old address is sent a notice when your instance sends email. Five tries an hour are allowed. See [Changing Your Email Address](docs/USER_GUIDE.md#changing-your-email-address).

- **A player with no token on a lit map is told why it is black.** A line at the foot of the map tells them to ask the GM for a token to see through, in the spirit realm too. **Preview Player View** shows it. See [Why parts of the map are dark](docs/PLAYER_GUIDE.md#why-parts-of-the-map-are-dark).

- **A 5E character can roll initiative with advantage.** Tick **Advantage on initiative** on the sheet's **Combat** tab, and initiative rolls two d20s and keeps the higher. A level of exhaustion or the Poisoned condition on the sheet cancels it. See [Rolling Your Own Initiative](docs/PLAYER_GUIDE.md#rolling-your-own-initiative).

- **About CozyVTT shows the credits for the game rules it uses, and CozyVTT's own licence notices.** Open it from the dashboard, your profile, the sign-in page or a campaign's **Campaign Info**. See [Credits](docs/USER_GUIDE.md#credits).

- **A Horror d100 sheet lists armor.** Each piece has a name, an armor value and notes, on the **Combat** tab. See [Horror d100](docs/USER_GUIDE.md#horror-d100).

### Changed

- **Changes for scripts and integrations.** See [API changes in 1.7.0](docs/api-changes/1.7.0.md).

- **CozyVTT stores the game systems and the GM's role under its own names.** The upgrade renames them in your database, and campaign archives and character files written from now on carry the new names. Files from older versions still import; an older version does not read the new ones in full. See [Importing a Campaign](docs/GM_GUIDE.md#importing-a-campaign).

- **The Horror d100 sheet is rebuilt on the open d100 rules.** Characteristics are on the rules' scale, with CHA in place of APP and EDU optional, and each rolls at five times its value. Hit points, power points, the damage modifier and maximum Sanity follow the rules' formulas. See [Horror d100](docs/USER_GUIDE.md#horror-d100).

- **Every saved Horror d100 character and template is converted to the rebuilt sheet.** Each keeps its damage taken, its text and the value of every skill the rebuilt sheet has, and **Original values** on the Story tab shows the owner and the GM every number it had. See [Horror d100](docs/USER_GUIDE.md#horror-d100).

- **The initiative tracker shows you its up and down arrows while you move through a combatant's row with the keyboard.** They show over the combatant's picture. A screen reader now names the combatant on each row's dice button and bin. See [Managing Turn Order](docs/GM_GUIDE.md#managing-turn-order).

- **Mapmaker adds your rooms' walls in one step when you save.** A save with many rooms can no longer be stopped part-way by the request limit everyone on one internet connection shares. Mapmaker says how many walls the map could not take, and why. See [Drawing a map](docs/GM_GUIDE.md#drawing-a-map).

- **Mapmaker shows a texture while you drag.** A **Brush** stroke, a filled **Rectangle** or **Ellipse** and a **Room**'s floor showed in their plain colour until you let go. They now show in the **Texture** they are painted in. See [Drawing a map](docs/GM_GUIDE.md#drawing-a-map).

- **The backend no longer installs the unzipper package and the ten packages it brought.** Campaign imports and backup restores read archives with yauzl, which brings one. Every archive CozyVTT has written is read as before.

- **Horror d100 skills are the open rules' list, in six categories, each with its base chance.** Skills with specialties, such as Firearm, Knowledge and Science, take the rows you add, **Own Skills** takes any other skill, and every skill has a line for notes. A value can be anything from 0 up. See [Horror d100](docs/USER_GUIDE.md#horror-d100).

- **The Horror d100 Backstory tab is now the Story tab, with notes you title yourself.** **Add Note** adds one, and each can be renamed, moved up or down and removed. See [Horror d100](docs/USER_GUIDE.md#horror-d100).

- **A Horror d100 weapon's damage takes `+dm` for the damage modifier.** `+DB` rolls it too, and a modifier of None adds nothing. **Add Weapon** starts a weapon as a fist, **Brawl** at `1D3+dm`, and each weapon has a line for notes. See [Horror d100](docs/USER_GUIDE.md#horror-d100).

- **A Horror d100 roll is named for what it tests.** A click on STR rolls Effort, and the other characteristics roll Stamina, Idea, Luck, Agility, Charm and Knowledge, each at five times the characteristic. SIZ has no roll. See [Rolling from your sheet](docs/PLAYER_GUIDE.md#rolling-from-your-sheet).

- **A Horror d100 character's hit points can go below 0.** The **−** and **−5** buttons on the roster card stopped at 0. The open rules keep count below it, so the card now shows a negative number. See [Party](docs/PLAYER_GUIDE.md#the-party-tab).

- **Opening and saving a Horror d100 sheet changes only what you edit.** The editor used to work the derived numbers out again each time it opened.

- **The token editor offers four Horror d100 conditions: Major Wound, Dying, Unconscious and Temporary Insanity.** The rebuilt sheet has no fifth. A token that carries it keeps it, shown as one you typed, and a character's tick for it became a note on the Story tab. See [Editing Tokens During Play](docs/GM_GUIDE.md#editing-tokens-during-play).

- **A Horror d100 creature's sixth characteristic is labelled CHA.** It was APP, and no creature's numbers change. See [Saving Throws and Skills](docs/GM_GUIDE.md#saving-throws-and-skills).

- **The example characters are rewritten.** The ready-made characters and the example character files are new, the Horror d100 detective spends the skill points the open d100 rules give a starting character, and the 5E **Background** box and **Create Campaign**'s name box show new examples. Characters you already made from them stay as they are.

- **The token editor's Effects list no longer offers Hexed.** A token already marked **Hexed** keeps it, shown as a condition of your own. See [Editing Tokens During Play](docs/GM_GUIDE.md#editing-tokens-during-play).

- **CozyVTT calls the campaign's game master the GM everywhere.** The screens, messages and guides say GM, and the invitation email, **Create Campaign** and an empty dashboard say game master. See the [GM Guide](docs/GM_GUIDE.md).

- **The 5E sheet's text for each level of exhaustion is reworded.** The effects are the same. The examples under the spell save DC, in the Creature Library's and the Token Manager's name boxes and for a saved roll's name are new.

- **The Creature Library shows the SRD 5.1's credit wherever its creatures may be shown.** The credit is the SRD's own sentence in larger type, with a line saying CozyVTT reformatted and reworded the material, and it shows for **Favorites** and for copies too. The source filter's **SRD (Official)** is now **SRD 5.1**.

- **The three game systems have new names.** The fifth edition fantasy system is **5E (SRD 5.1)**, the three-action fantasy system is **Fantasy d20 (ORC)**, whose first **Theme Color** choice is now called **Royal Blue**, and the percentile horror system is **Horror d100**. See [Character Sheets by Game System](docs/USER_GUIDE.md#character-sheets-by-game-system).

- **The third-party credits are now in `THIRD_PARTY_CREDITS.md`.** The file was `THIRD_PARTY_LICENSES.md`; its content is the same, and a bookmark to the old name needs the new one.

### Removed

- **The unfinished sheet for a fourth game system is gone.** The app never offered it, but a script could make campaigns, characters, templates and creatures for it. All are kept, with no game system: such a campaign plays as one with none, and such a character or template opens as a Flexible sheet. See [Unsupported system](docs/USER_GUIDE.md#unsupported-system).

- **The Horror d100 sheet no longer has half and fifth values, a Luck score, Build, or a lore box of its own.** A character's old Luck score, Build and MOV are in **Original values**, and Knowledge (Blasphemous Lore) on the Skills tab holds the larger of the lore skill and the old box, at most 99. See [Horror d100](docs/USER_GUIDE.md#horror-d100).

### Fixed

- **A token moved just after you lost control of it goes back where it stands on your screen.** A move with the arrow keys, or a drag your screen still allowed, was refused but stayed where you put it until the token moved again or the page was reloaded.

- **A campaign page that reconnects after you left, were removed or the campaign was deleted says so and goes to your dashboard.** It stayed on a table that no longer worked. Opening a campaign you are not in does the same. See [If you leave or are removed](docs/PLAYER_GUIDE.md#if-you-leave-or-are-removed).

- **A campaign page joining the table as you leave the campaign says you left.** It used to say you were removed.

- **The setup wizard's administrator and people who registered now show when they last signed in.** In the Admin Panel's **Users** tab they showed **Never signed in**, with **Invite** offered. Accounts already in use correct themselves when their owner next opens CozyVTT. See [User Accounts](docs/USER_GUIDE.md#user-accounts).

- **Someone who uploaded a campaign picture but does not run the campaign, a former GM among them, can no longer delete or move it while a handout from before 1.6.0 still shows it.** Those handouts are checked first, and you are asked to try again later while some are unchecked. See [Viewing and Managing Assets](docs/USER_GUIDE.md#viewing-and-managing-assets).

- **The notes under the portrait in the sheet editors stay under the portrait.** On a wider screen **Saves as personal token** ran into the field beside it, such as the Horror d100 **Age** box. They now wrap to the portrait's width.

- **A Fantasy d20 sheet waits for you to choose its Class DC's Key Attribute.** New sheets started with Strength, and on a sheet with none the editor showed a different Class DC from the sheet. Both now read 10 until you choose one. See [Fantasy d20 (ORC)](docs/USER_GUIDE.md#fantasy-d20-orc).

- **A Horror d100 creature can have characteristics over 30 and skills over 50.** The Creature Library and the token editor would not save them. A characteristic and a skill can now each be up to 999. See [Saving Throws and Skills](docs/GM_GUIDE.md#saving-throws-and-skills).

- **In a 5E campaign, a creature made for another game system rolls a plain d20 for initiative.** Its Dexterity was read as a 5E score, which could give it up to +10. See [Adding Combatants](docs/GM_GUIDE.md#adding-combatants).

- **Mapmaker's notice of room walls not added after a save reads correctly.** It had a capital letter mid-sentence when none were added, and a second full stop after some reasons. On a map that holds as many walls as it can, it now says to remove some before drawing the rest. See [Drawing a map](docs/GM_GUIDE.md#drawing-a-map).

- **A turn the server refuses shows the token facing the way the server holds it, another member's turn included.** If someone else turned the token while your turn waited, the refusal showed the facing from before your turn until something on the map changed again. See [Turning a Token](docs/GM_GUIDE.md#turning-a-token).

- **A quick third tap or click where you ended a wall line starts a new line there.** It did nothing with a mouse, on a zoomed-out touch screen or with **Snap to grid** off. A double tap or double-click no longer drops a wall polygon under three corners. See [The Wall Drawing Tool](docs/GM_GUIDE.md#the-wall-drawing-tool).

- **The Admin Panel's Status card checks live connections from your browser.** Its **WS** light was green whenever the backend ran, even behind a proxy that refused live connections. Each part now says **Working** or **Down** in words, and **WS** can say **Polling only**. See [Health Check Endpoint](docs/DEPLOYMENT.md#health-check-endpoint).

- **On a touch screen, Mapmaker shows the see-through stamp as soon as your finger touches the map.** It showed only once the finger slid, so you could not see where a tap would paint the stamp before lifting. See [Drawing a map](docs/GM_GUIDE.md#drawing-a-map).

- **Done in Mapmaker finishes the polygon or curve you are drawing.** It dropped them. Each is painted as `Enter` paints it, and a polygon with fewer than three corners is kept for when you open Mapmaker again. See [Drawing a map](docs/GM_GUIDE.md#drawing-a-map).

- **Mapmaker adds your rooms' walls where their floors are, even if the map's size is changed on another device while you save.** The walls went in at the size your screen still showed, away from the floors.

- **Mapmaker puts down a selection you moved or pasted, and keeps it in your draft, when you switch to another tab or app.** A phone that closed the page in the background lost it, with no draft at all if it was your only change. See [Drawing a map](docs/GM_GUIDE.md#drawing-a-map).

- **A damaged or hand-made backup or campaign archive no longer stops the server.** A backup holding a file name the server cannot write ended the backend, and an archive the import refused could too. Both are now refused with the reason, and nothing changes. See [Database Backups](docs/DEPLOYMENT.md#database-backups).

- **A damaged campaign archive is refused with a plain message.** One whose directory placed a file far past its end was answered as a server problem. The import window now says "The file is not a ZIP archive, or it is damaged." See [Campaign Export & Import](docs/GM_GUIDE.md#campaign-export--import).

- **A campaign exports and imports with a picture or sound uploaded before 1.5.2 under a file name over 500 characters.** The import left that file out. The archive now carries the name shortened to 255 characters. See [Campaign Export & Import](docs/GM_GUIDE.md#campaign-export--import).

- **After you remove a member, the keyboard focus stays in the Members list.** It fell to the page, so you had to tab from the top again. It now moves to the next member, or the one above when you removed the last. See [Removing a Player](docs/GM_GUIDE.md#removing-a-player).

- **A creature's ability score of 0 stays 0 in the Creature Library and the token editor.** Typing 0, or emptying the box, changed it to 10. An emptied box now keeps its score, and one past the highest allowed drops to it when you leave the box. See [Saving Throws and Skills](docs/GM_GUIDE.md#saving-throws-and-skills).

- **Campaign Info names your role as Player or Spectator.** **Your role** showed it in capitals, as PLAYER or SPECTATOR.

- **What you draw with the wall tool on a touch screen shows at once.** A **Polygon**'s corners and edges stayed hidden, and walls kept their old colour after you picked a **Wall color**, until something else redrew the map. See [The Wall Drawing Tool](docs/GM_GUIDE.md#the-wall-drawing-tool).

- **A creature's score boxes show the whole score.** In **Edit Token** a score of two or more digits could be cut off at the edge of its box. Scores of up to four digits now fit there and in the Creature Library's form. See [Editing Tokens During Play](docs/GM_GUIDE.md#editing-tokens-during-play).

- **A backend stopped while it is still starting no longer takes ten and a half minutes to stop.** Stopped, restarted or upgraded while it waited for the database or ran its migrations, it ran until Docker ended it at that limit. It now stops once that step is done. See [Stopping and Starting](docs/DEPLOYMENT.md#stopping-and-starting).

- **A roll's subtracted modifier shows with a minus.** Under a roll such as `1d20-1`, the small box for the modifier read "+1". It now reads "-1", and a multiplied or divided one reads "×2" or "÷2".

- **The roll menu heads a Horror d100 character's first rolls Characteristics.** It read **Abilities**, which the sheet does not call them.

- **Add Combatant names each token's kind as NPC, Player or Object.** It read "Npc".

- **A GM's own secret roll says it is hidden from the players.** It said the GM could still see it, which is how it reads for a player's roll.

## [1.6.0] - 2026-11-09

### Upgrading from 1.5.4

The upgrade is the usual one. Back up first, as always (see [Database Backups](docs/DEPLOYMENT.md#database-backups)), then rebuild and restart:

```bash
git pull origin main
docker compose up -d --build
```

There is a database change, made by itself on the first start in five steps, one after another. All of it is added; no message, map, campaign, saved roll or document you have is changed or removed:

- Chat messages gain a column for the person a whisper is for, and an index, and the kinds of chat message gain one, the whisper.
- Maps gain a table for what is drawn on them, and campaigns a column for whether players may draw, which is on for every campaign you have.
- Maps gain a column for the colour a map drawn with **Mapmaker** is made in, empty on every map you have.
- Saved rolls gain two columns, for the character a roll is made as and what it is for. Both are empty on every saved roll you have, so each rolls as it did.
- Documents gain a table of the pictures each one shows by its address, and uploads a column for when a document was last read for it; both start empty. The server fills them as a document is uploaded, written or saved. It reads the plain text and Markdown documents you already have after the upgrade, each once, five at a time whenever a player opens their Asset Library or a picture or anyone deletes an asset, until all have been read.

There is no new server setting and no manual step. The backend and frontend containers are rebuilt with the new code. `nginx/nginx.conf` and `docker-compose.yml` do not change, so `git pull` does not stop at your own edits to them, and a proxy of your own in place of the bundled nginx needs nothing new.

To go back to 1.5.4 after upgrading, restore the backup you took before the upgrade. The restore also takes back everything done since the upgrade, the drawings and whispers among it. Without the restore, 1.5.4 cannot read a whisper: the chat of a campaign where one was sent shows an error in place of its history. After going back, reload every open CozyVTT tab, since a page still open from this release would send a message meant as a whisper to the whole table.

#### What you will notice

- **The chat has a To list above the message box.** It starts at **Everyone**, so a message goes to the whole table until someone chooses a person.
- **On a phone or a tablet, the map's toolbar, the menus and many buttons are bigger, and text in boxes is at least 16 pixels high.** With a mouse they look as before.
- **Players can draw on the map.** **Players may draw** is on in every campaign after the upgrade (turn it off in **Campaign Settings**, on the **General** tab), and drawings show over fog and the dark for everyone, so a note to keep from players needs **Only I can see this**.
- **A 5E or Fantasy d20 sheet you can roll from has Roll mode in its header.** It starts at **Normal** each time the sheet opens, so a click rolls as before.
- **In a long session the chat holds the newest 400 messages.** **Load More**, at the top of the chat, brings back older ones.
- **A player can no longer turn their token while the session is paused or has ended.** The GM turns any token at any time.
- **Below 1,024 pixels wide the campaign page has a phone layout, and the Desktop Required notice is gone.** That is a phone, most tablets held upright, or a narrow browser window at the usual text size.
- **A player's Asset Library no longer lists the pictures of maps the table is not on.** Each comes back while the table is on a map using it.
- **Just after the upgrade, a map picture in an older handout may not load for players.** The server reads each handout once, a few at a time as the table plays; opening the handout again afterwards shows the picture.
- **Each map's card in the Map Library, except the active map's, has Open to prepare beside Set Active.**
- **A backup of tens of thousands of uploaded files takes longer to make.** About 18 seconds for 40,000 files, where 1.5.4 took about 9; about a minute for 80,000 and two minutes for 100,000.

#### What to do afterwards, if it applies to you

- **Reload any CozyVTT page left open through the upgrade.** Until you do, it shows a whisper to you as an ordinary message; only you and its sender are sent it.
- **If you have put a symbolic link in `backend/uploads`, back up what it points to on its own.** A backup leaves the link out and the backend log names it, and a backup made before the upgrade did not hold those files either. See [Via the Admin Panel](docs/DEPLOYMENT.md#via-the-admin-panel).

### Added

- **Whisper to one person in the chat.** ([#45](https://github.com/CheekyChinchilla/CozyVTT/issues/45)) Choose someone in the **To** list above the chat box, or type `/w` and their name; only the two of you see it, and the GM sees a whisper only when they are one of the two. Whispers are stored like the rest of the chat, so whoever runs the server can read them in its database and backups. See [Whispering to one person](docs/USER_GUIDE.md#whispering-to-one-person).

- **Draw on the map.** ([#46](https://github.com/CheekyChinchilla/CozyVTT/issues/46)) **Draw**, in the map's toolbar, has a pen, lines, arrows, shapes and text labels that everyone on the map sees, over tokens, fog and the dark. The GM can keep a drawing to themselves with **Only I can see this**, and players draw while **Players may draw** is on, except while the session is paused or has ended. See [Drawing on the map](docs/GM_GUIDE.md#drawing-on-the-map) and [Drawing and pointing](docs/PLAYER_GUIDE.md#drawing-and-pointing).

- **A laser pointer for the map.** **Laser pointer**, in the drawing tools, draws a trail everyone sees as you drag, which fades within 3 seconds and is never kept. See [Drawing and pointing](docs/PLAYER_GUIDE.md#drawing-and-pointing).

- **Draw a map in CozyVTT.** ([#46](https://github.com/CheekyChinchilla/CozyVTT/issues/46)) **Create Map** has **Draw a map**, a blank map you paint with **Mapmaker**: brushes, shapes, textures, rooms that add their own walls, stamps, fill, text and more. **Save** writes the painting over the map's picture after asking and keeps no earlier version, so download the picture first to keep it; an unsaved painting is kept as a draft in the browser. See [Drawing a map](docs/GM_GUIDE.md#drawing-a-map).

- **Prepare a map while your players keep playing.** **Open to prepare**, on a map's card in the **Map Library**, opens a map on the GM's screen only; players are sent nothing of it until **Bring everyone here**. See [Preparing a map while the table plays](docs/GM_GUIDE.md#preparing-a-map-while-the-table-plays).

- **The campaign page fits a phone.** ([#31](https://github.com/CheekyChinchilla/CozyVTT/issues/31)) Below 1,024 pixels wide the map fills the screen, with **Map**, **Chat**, **Dice**, **Initiative**, **Party** and **More** along the bottom, each opening its panel as a sheet over the map. Every control there is at least 44 by 44 pixels, and the on-screen keyboard never covers what you type. See [The campaign page on a phone or tablet](docs/USER_GUIDE.md#the-campaign-page-on-a-phone-or-tablet).

- **CozyVTT can go on a phone's or a tablet's home screen,** from the browser's own menu. It opens full screen at the dashboard, without the browser's address bar; on Android, Chrome installs it full screen only from an `https://` address. See [Adding CozyVTT to your home screen](docs/USER_GUIDE.md#adding-cozyvtt-to-your-home-screen).

- **The table works by touch on a tablet.** Pinch to zoom, drag to move the view, slide a finger to carry a token, and press and hold a token or a door for its menu or empty ground to ping it. A tap on a token shows its card, and the new **Ping** button pings the next spot you tap. See [On a touch screen](docs/PLAYER_GUIDE.md#on-a-touch-screen).

- **Double tap the map to ping it on a touch screen.** Two quick taps on empty ground ping the spot for the whole table, while no tool is up. See [Pointing at the Map](docs/PLAYER_GUIDE.md#pointing-at-the-map).

- **A roll from a character sheet shows that it went.** The stat pressed gives a short pulse, a phone that allows it gives a short buzz, and while the **Dice** panel is off the screen a message gives the result, such as "Longsword Attack: 17". See [Rolling from your sheet](docs/PLAYER_GUIDE.md#rolling-from-your-sheet).

- **Roll with advantage or disadvantage from a sheet on a phone or a tablet.** On a 5E or Fantasy d20 sheet, press and hold a stat for its **Normal**, **Advantage** and **Disadvantage** menu. A 5E or Fantasy d20 sheet also has **Roll mode** in its header on every device, which applies to every check, save, skill and attack you roll from it until you change it or close the sheet. See [Rolling from your sheet](docs/PLAYER_GUIDE.md#rolling-from-your-sheet).

- **Move, turn and step through tokens from the keyboard.** Click a token to select it, then use the arrow keys to move it, **[** and **]** to turn it, **,** and **.** to step to the next token and **Enter** for its menu. Keyboard moves follow the same rules as the mouse. See [Moving Your Token](docs/PLAYER_GUIDE.md#moving-your-token).

- **A list of the map's keyboard shortcuts.** Press **?** on the map, or click **Keyboard shortcuts** in the header, to see every key the map takes. See [Keyboard Shortcuts](docs/GM_GUIDE.md#keyboard-shortcuts).

- **While you hold a token, the map shows how far it has come.** The bottom left of the map shows the distance, such as "Carried 15 ft (3 sq)", measured as the **Ruler** measures. See [Moving Your Token](docs/PLAYER_GUIDE.md#moving-your-token).

- **Follow my selection in Player Preview.** The box beside **Preview Player View** offers **Follow my selection**, which shows what the token you select sees; it never falls back to your own view. See [Previewing the Player View](docs/GM_GUIDE.md#previewing-the-player-view).

- **The AoE Shape panel has a Snap to grid box.** Unticked, a shape goes exactly where you click or tap, which a finger or a stylus could not do before. On a touch screen, slide from a cone's or a line's origin to aim it. See [Measuring and Spell Areas](docs/PLAYER_GUIDE.md#measuring-and-spell-areas).

- **On a touch screen the GM moves a combatant up or down the order with arrows on its row.** Dragging by touch does not work in every browser. See [Managing Turn Order](docs/GM_GUIDE.md#managing-turn-order).

- **Reset position puts the GM's tool panels back in their corner.** The bar above the **Fog of War**, **Walls** and **Lights** panels offers it once you have moved them.

- **The Walls panel has buttons for what took a key or a double-click.** **Done**, **Cancel**, **Add to selection** and **Delete segment** sit in the panel, and its **Undo** now does what **Ctrl+Z** does. See [The Wall Drawing Tool](docs/GM_GUIDE.md#the-wall-drawing-tool).

- **Edit Token offers 5E effects beside the conditions.** **Blessed**, **Concentrating**, **Hasted** and six more each have a badge no condition shares. See [Editing Tokens During Play](docs/GM_GUIDE.md#editing-tokens-during-play).

- **Give temporary hit points from a token's menu or the roster.** **Temporary HP...** asks how many and, when the creature already has some, whether to keep those or take the new ones. It is not offered for Horror d100. See [Granting Temporary Hit Points](docs/GM_GUIDE.md#granting-temporary-hit-points).

- **Players and spectators can leave a campaign.** **Leave Campaign**, under **Your role** in **Campaign Info**, asks first. Your characters go back to **My Characters**, and your notes and saved rolls stay readable on your dashboard. See [Leaving a campaign](docs/PLAYER_GUIDE.md#leaving-a-campaign).

- **A saved roll can keep a character and a purpose of its own.** In **Saved**, a roll has optional **Character** and **Purpose** boxes; a saved roll you already have rolls as before. See [Rolling Dice](docs/USER_GUIDE.md#rolling-dice).

### Changed

- **Changes for scripts and integrations.** See [API changes in 1.6.0](docs/api-changes/1.6.0.md).

- **A player can no longer turn their token while the session is paused or has ended, as with moving it.** The GM turns any token at any time, and a player can still change their token's conditions.

- **Lighting on a very large map is worked out at a slightly lower resolution.** On a lit map of more than 16,777,216 pixels, such as 5,000 by 3,400, the edges of light and shadow are a little softer. That is the largest canvas Safari on an iPhone or iPad can hold.

- **On a touch screen the ruler measures by taps.** The GM taps a start and an end; a player's ruler starts at their token and a tap sets the end. See [Measuring and Area Templates](docs/GM_GUIDE.md#measuring-and-area-templates) and [Measuring and Spell Areas](docs/PLAYER_GUIDE.md#measuring-and-spell-areas).

- **A click or a tap on a combatant's name in the initiative tracker opens its menu.** A double-click still opens a character's sheet at once.

- **On a phone or a tablet, the map's toolbar, the menus and many buttons are at least 44 by 44 pixels.** With a mouse they keep their size. See [On a touch screen](docs/PLAYER_GUIDE.md#on-a-touch-screen).

- **The Dice panel shows more rolls.** Each roll takes two lines with its total large beside them, where it repeated its numbers three times. The seven dice share one row, **d20** first, and **Character** and **Purpose** wait behind **More**. See [Rolling Dice](docs/USER_GUIDE.md#rolling-dice).

- **System notices in the chat take one quiet line.** A session paused or resumed, or the spirit layer shown or hidden, is a small centred line in place of a card like a message, and the message box's placeholder no longer repeats the keys written under it.

- **Pop-up messages have a solid background.** They were see-through, so one over the map or a character sheet's heading was hard to read.

- **The chat box grows as you type,** up to six lines on a computer and four on a phone, then scrolls, and shrinks back once the message is sent. It stayed two lines tall on a computer. See [The Chat Panel](docs/USER_GUIDE.md#the-chat-panel).

- **The chat holds the newest 400 messages, and Load More brings back older ones.** A long session made the page heavier the longer the table played. Nothing is deleted: the whole history stays on the server. See [The Chat Panel](docs/USER_GUIDE.md#the-chat-panel).

- **A backup leaves out a symbolic link in the uploads folder, and the backend log names it.** A restore turned such a link into a small file holding its path, and the files behind it were never in the backup. A campaign export leaves out a linked picture or sound the same way. See [Via the Admin Panel](docs/DEPLOYMENT.md#via-the-admin-panel).

### Removed

- **The Desktop Required notice is gone.** Below 1,024 pixels the campaign page now uses its phone layout, a narrow browser window on a computer included, and the remembered **Continue anyway** is no longer read. See [The campaign page on a phone or tablet](docs/USER_GUIDE.md#the-campaign-page-on-a-phone-or-tablet).

### Fixed

- **On a lit map without fog of war, players no longer see a strip of the map's edge.**

- **A token template copied to another campaign soon after the library opened says where it went.** The library loaded its list a second time just after opening, which took the message away.

- **Create Backup says when the Admin Panel could not restore the backup it made.** A backup over the restore's limits (4 GB, 100,000 files or 10 GiB unpacked) is still made, now with a warning pointing to the command-line restore. See [Database Backups](docs/DEPLOYMENT.md#database-backups).

- **A backup of tens of thousands of uploaded files no longer runs the backend out of memory.** With the usual 512 MB a backup of about 60,000 files used to stop part-way; 100,000 files now back up within about 275 MB.

- **A backup no longer holds a file that makes the restore refuse it.** A file in `backend/uploads` with two dots in a row or a backslash in its name is left out and named in the backend log; rename it to back it up. See [Via the Admin Panel](docs/DEPLOYMENT.md#via-the-admin-panel).

- **An imported campaign's pictures and sounds keep their names, descriptions and tags.** Export the campaign again from a server running this version; an older archive does not carry them. See [Exporting a Campaign](docs/GM_GUIDE.md#exporting-a-campaign).

- **A campaign export stopped part-way no longer keeps a file open in the backend.**

- **Text holding the null character is refused with a message, and a campaign archive holding one imports.** Pasted text carrying the invisible character U+0000 failed to save with a vague error; it is now refused with "Text cannot contain the null character (U+0000)." Type the text again instead of pasting it. An archive is imported with the character taken out.

- **Stopping the backend no longer forgets what a player explored in the second before the stop.**

- **A password reset email asked for just before the backend stops is still sent.** A mail server slower than 2 seconds can still miss it; asking again after 5 minutes sends a new link.

- **A GM who handed the GM seat over can no longer delete the new GM's map pictures.** A member who does not run the campaign may delete or move a file they uploaded only while nothing but their own characters, tokens and documents use it. See [Viewing and Managing Assets](docs/USER_GUIDE.md#viewing-and-managing-assets).

- **Deleting a picture asks first when a document can show it.** A text or Markdown document showing the picture by its address, such as a handout, is now listed in the question. See [Viewing and Managing Assets](docs/USER_GUIDE.md#viewing-and-managing-assets).

- **A refused move no longer names a creature hidden under fog.** The note says "Someone" for a creature the player cannot see.

- **A token someone is carrying goes back to its square when they are removed from the campaign.**

- **Players' pages stop hearing about a map once the table has left it.** For up to a second after a switch made from another tab or by a script, a few updates for the old map could still arrive; they carried nothing players had not just been shown.

- **A map's spirit layer picture is never drawn over another map.**

- **A player's fog of war is drawn even when something drawn before it on the map fails.**

- **A fog box over most of a large map, and a wide view of explored ground, are no longer lost.** Ground lost this way before the upgrade is remembered once a token sees it again after the map is next opened.

- **A large lit map pans smoothly for players.** A frame while panning a 5,600 by 4,200 lit map took about 1.15 seconds in a slowed test and now takes 17 milliseconds.

- **The map is drawn at your screen's resolution.** On phones, tablets and high-density displays the map, tokens and walls are sharp, up to three pixels per point.

- **A new map fits the view even when its picture arrives before the map area has a size.**

- **Changing a map's picture during play no longer blanks the map while the new picture loads.** The old picture stays until the new one is ready.

- **In Player Preview a click no longer picks up a creature the preview does not show.** To move a hidden creature, return to your own view first.

- **A token you have picked up keeps its hit-point bar, condition badges and rings** while it waits on its own square.

- **A wall or a light the map has no room for is no longer drawn.** At 5,000 walls or 200 lights the tools refuse before drawing, and anything else the server refuses is taken off your map again. See [The Wall Drawing Tool](docs/GM_GUIDE.md#the-wall-drawing-tool).

- **A wall line you had started no longer waits, unseen, in another tool.** Choosing another tool drops it; the walls its clicks placed stay.

- **Esc closes only the roll picker or the menu it is pressed in,** and no longer also puts away the map's tool.

- **Tab moves on from a panel divider while the pointer rests on the map.** Tab pings only while the map has the keyboard.

- **Tab no longer pings beside the map's picture.**

- **Edit Token saves to the map its token is on,** even if the map on screen changes while it is open.

- **Edit Token offers no 51st condition.** At 50, the conditions a token does not carry are greyed out, with a note saying why.

- **A token turned several times in quick succession ends up facing the way it was turned last.** Each turn was sent at once, so the server could store them out of order, and two refused turns could leave the token showing a facing never stored. A refused turn now puts back the facing the server last stored.

- **A token's or a door's menu, and a Roll... picker opened from it, close when the map changes.**

- **A token's or a door's menu closes when a character's menu opens.**

- **A door's menu stays on the screen** near the right or bottom edge.

- **A token's menu opens with Move to Map… shut.**

- **A token's menu shows one divider above Remove from Map in a campaign with one map.**

- **A tap on a menu over a divider between the page's columns works.**

- **The initiative tracker opens a combatant's character sheet whatever map their token is on.** **Roll...** is still offered only for a combatant on the map on screen, and players' trackers are unchanged. See [A Combatant's Sheet and Rolls](docs/GM_GUIDE.md#a-combatants-sheet-and-rolls).

- **The AoE Shape panel no longer covers the map's toolbar with a mouse.**

- **The map's toolbar fits a narrow map.** It wraps onto a second row, and the panels below it start under that row.

- **The campaign page stays above the browser's toolbar on a phone or a tablet.**

- **The chat and the Dice log stay at the newest message or roll when their panel gets shorter.**

- **The Dice panel's colours follow the app's theme whether your computer is set to light or dark, and its quick dice stay readable under the pointer.**

- **Damage and hit dice the dice cannot roll are no longer offered as a roll.** The **Roll...** pickers leave such damage out, and on a sheet damage such as `1d8 slashing` shows as written and says why it cannot roll; **Custom Roll** explains a refusal before sending. See [Rolling from your sheet](docs/PLAYER_GUIDE.md#rolling-from-your-sheet).

- **A character sheet's roll menu stays on the screen, and Esc closes only the menu.**

- **On a phone or a tablet a character sheet shows which stats roll.** The dice icons that showed only under a mouse pointer now show all the time.

- **Character sheets and their editors fit a phone.** Below 640 pixels wide or 500 tall they take the whole screen, and the 5E, Fantasy d20, Horror d100 and Flexible layouts are rearranged to fit a phone. See [The Character Editor](docs/USER_GUIDE.md#the-character-editor).

- **Every tab of a character sheet can be reached on a phone.** Tabs wrap onto a second row where they do not fit.

- **On a phone or a tablet, a swipe on a Flexible sheet's editor scrolls the page.** A finger drags a section or an entry by its grip.

- **A sheet editor's two notes under the portrait no longer overlap.**

- **Text dragged from one box to another in a character sheet opened from the map now lands there.**

- **A Horror d100 creature is no longer given 5E's Challenge Rating and worked-out saves and skills.** The Creature Library and the token editor name its characteristics as its stat block does, and take its skills as printed. See [Saving Throws and Skills](docs/GM_GUIDE.md#saving-throws-and-skills).

- **Importing a character file made for a game system this CozyVTT doesn't have gives a message.** Choosing the file used to break the preview; it's now refused there, naming the system. See [Character Templates](docs/USER_GUIDE.md#character-templates).

- **The Horror d100 skills list puts its headings over its columns.**

- **A Horror d100 age saved as text shows in the editor and is kept until you type a number.** An age already replaced by 0 is in a backup taken before that save.

- **The My Characters page and the character editor's page no longer scroll sideways on a phone.**

- **Tapping a box on an iPhone or an iPad no longer zooms the page.**

- **Dialogs, side panels and pop-up messages fit a phone.**

- **The dashboard fits a phone narrower than 400 pixels when you are an administrator.**

- **The Admin Panel fits a phone.** Its tabs scroll sideways in their own row.

- **The Crop Avatar window works on a phone, a tablet and the keyboard.**

- **Every map card in the Map Library can be deleted on a phone.**

- **On a screen narrower than 1,024 pixels, the Creature Library's and Token Templates' forms open in place of the list.** See [Creating Custom Creatures](docs/GM_GUIDE.md#creating-custom-creatures).

- **Create Custom in the Creature Library opens an empty form while a creature is being edited.**

- **Create Map's and Edit Map's buttons no longer sit over the form.**

- **The grid preview in Create Map and Edit Map is sharp on a phone.**

- **Edit Map shows the grid preview beside the grid's settings,** with the lighting and fog switches in a **Lighting and Fog** section below.

- **Create Map and Edit Map describe the Alternating diagonal rule at the map's Grid Scale,** such as "10/20/10/20 ft diagonals" on 10 ft squares.

- **Each Confirm? in the Fog of War panel stays readable.**

- **The Lights panel spells Global Illumination as Edit Map does.**

- **Deleting a campaign tells its owner once.**

- **Remove from Campaign names the character,** as in "Remove Ash's hero from the campaign?"

- **The remove button is no longer shown beside the campaign's owner** on the **Members** tab of **Campaign Settings**.

- **Removing a spectator from a campaign calls them a spectator.**

- **The Members tab in Campaign Settings writes each role as the rest of the app does.**

- **The dashboard no longer shows a campaign you have just been removed from.**

- **Character sheet tabs and the Admin Panel's tabs work as tabs for a screen reader and the keyboard.** **Tab** stops on the open tab, and the arrow keys, **Home** and **End** move between them.

- **A screen reader names more controls.** Every remove button in the sheet editors, the size boxes in Create Map and Edit Map, **Include audio assets**, the ✕ on the Creature Library and Token Templates forms, **Preview Player View**, and the buttons that show only an icon on a phone.

- **The keyboard reaches your avatar on the Profile page.** It is a button, **Change avatar**, that **Tab** reaches.

### Security

- **Players no longer see map pictures before the table goes there.** A map picture in a campaign's library shows to players and spectators only while their table is on a map using it; handouts the GM shares keep their pictures. See [Uploading Assets](docs/USER_GUIDE.md#uploading-assets).

- **What one account can make the server hold for its live connections is bounded.** A signed-in account could make the server keep answers in memory until the backend passed its memory limit and restarted, dropping every table. Messages from one account are now rate limited, and a connection that stops reading is closed.

- **A condition named `constructor` or `__proto__` on a token no longer breaks the map.**

## [1.5.4] - 2026-10-25

### Upgrading from 1.5.3

The upgrade is the usual one. Back up first, as always (see [Database Backups](docs/DEPLOYMENT.md#database-backups)), then rebuild and restart:

```bash
git pull origin main
docker compose up -d --build
```

There is one new setting, `BACKEND_MEMORY_LIMIT`, which you can leave out: without it the backend keeps the 512 MB it has always had (see [Backend memory](docs/DEPLOYMENT.md#backend-memory)). No setting is removed, and there is no database change or manual step. The backend and frontend containers are rebuilt with the new code. The nginx container is recreated, because `docker-compose.yml` now stops it with a different signal.

If you have edited `docker-compose.yml`, `git pull` stops at it because this release changes it. Set your edits aside and bring them back with `git stash`, `git pull origin main` and `git stash pop`, as described in [Updating after you've edited `docker-compose.yml`](docs/DEPLOYMENT.md#updating-after-youve-edited-docker-composeyml). If you deleted the `nginx` service to use your own proxy, `git stash pop` reports a conflict there, because this release changes that service. Keep it deleted: remove the lines from `
#### What you will notice

- **The app needs Firefox 128 or newer.** Chrome and Edge 111 and Safari 16.4 are still enough.
- **A new map, token or avatar picture has size limits.** At most 16,384 pixels a side, and for an animation at most 1,000 frames; pictures already uploaded are kept as they are.
- **Character sheets take your theme.** A dark theme no longer shows a pale card with light text on it.
- **An invitation sent from the app runs out after 14 days.** One that has run out can be sent again, and **Campaign Settings → Members** lists the ones still open.
- **A player rolls initiative once per fight.** A second roll is refused; the GM can still change the number.
- **A saved roll that cannot work is refused when it is used,** such as one that could divide by zero, with the reason; edit it to fix it.

#### What to do afterwards, if it applies to you

- **If you serve CozyVTT with your own Nginx** following [Serve with Nginx](docs/DEPLOYMENT.md#5-serve-with-nginx), you can narrow its security policy as the bundled one now is: copy the `map $host $csp_socket_sources` block from the top of the example into the top of your site file, and in your `Content-Security-Policy` line change `connect-src 'self' ws: wss:` to `connect-src 'self' $csp_socket_sources`. Then `sudo nginx -t` and `sudo systemctl reload nginx`. Your current line keeps working if you leave it.

- **If your `DATABASE_URL` names a schema** (it ends in `?schema=` followed by a name other than `public`), everyone is signed out by the upgrade and signs in once more: sign-ins are now kept in that schema. The ones from before stay in a `session` table in the `public` schema, which CozyVTT no longer reads. If nothing else on that database uses a table of that name, you can remove it with `DROP TABLE public.session;`.

- **If your `DATABASE_URL` names a schema and you kept backups made with `backup.sh`,** those files hold the whole database, so neither the dashboard nor the scripts restore them now. Keep them, and make a new backup with **Create Backup** on the Admin Panel's **Backups** tab after the upgrade: it holds your schema alone and restores as usual. To restore one of the older files, follow [Restoring an older script backup of an install that names a schema](docs/DEPLOYMENT.md#restoring-an-older-script-backup-of-an-install-that-names-a-schema).

### Added

- **The backend's memory limit is a setting.** Set `BACKEND_MEMORY_LIMIT` in `.env` (`1G`, `2G`) and run `docker compose up -d`; without it 512 MB applies, as before, and it cannot go below 256M. See [Backend memory](docs/DEPLOYMENT.md#backend-memory).

- **See and clear an account's sign-in lock from the Admin Panel.** In **Admin → Users** a locked account shows **Locked until**, and **Clear lock** lets it sign in at once with its usual password. See [Logging In](docs/USER_GUIDE.md#logging-in).

- **A Horror d100 character's contacts, and notes on Luck and wealth, can be edited.** **Edit** has a **Contacts** list on the **Possessions** tab, a note under **Luck Score** and **Wealth notes** under **Assets**.

- **Specialised skills can be added to a Horror d100 character.** Fighting, Firearms and science specialisations come from the rulebook's list at their base values, and **Add Language** and **Add Skill** add others.

- **A 5E sheet shows an item's value, the character's carrying capacity and the player's name.**

- **See and withdraw the invitations you have sent.** **Campaign Settings → Members** lists them under **Invited**, with an **×** to withdraw each, and an invitation now runs out after 14 days.

- **Continue anyway on the campaign page in a narrow window.** ([#85](https://github.com/CheekyChinchilla/CozyVTT/issues/85)) Below 1024 pixels wide the **Desktop Required** notice gained a button that opens the desktop layout; your browser remembers the choice.

- **Jump to newest in the chat and the Dice panel.** While you are scrolled up, a button at the bottom of the list takes you down to what has arrived.

- **Open a combatant's sheet and roll for them from the initiative tracker.** ([#90](https://github.com/CheekyChinchilla/CozyVTT/issues/90)) Right-click a combatant for **View Character Sheet** and **Roll...**, or double-click a player character's row for their sheet. See [A Combatant's Sheet and Rolls](docs/GM_GUIDE.md#a-combatants-sheet-and-rolls).

- **Tokens can be turned to face any direction.** ([#89](https://github.com/CheekyChinchilla/CozyVTT/issues/89)) Right-click a token for **Rotate Left** and **Rotate Right**, 45 degrees a turn; the GM can type an exact **Facing** in **Edit Token**. See [Turning a Token](docs/GM_GUIDE.md#turning-a-token).

### Changed

- **Changes for scripts and integrations.** See [API changes in 1.5.4](docs/api-changes/1.5.4.md).

- **A server admin moving someone's personal file into a campaign is written to the activity log,** under **Recent Admin Actions** on the Admin Panel's **Activity** tab.

- **The placeholders in the 5E and Fantasy d20 editors' headers take the header's own colour.**

- **The Asset Library, the pickers and the Map Library load small previews of maps and tokens,** so a library of large maps opens faster. A picture imported from an archive, or uploaded before previews were made, is still shown full size.

- **In Chrome, Edge, Safari and on phones, the document reader offers a PDF as a button to open it in a new tab.** Those browsers will not show a PDF inside the reader; Firefox on a computer still does.

- **Only an asset's uploader can move it to their Personal library.** A campaign's GM can still delete such an asset and make the other moves.

- **The app now needs Firefox 128, from July 2024, or a newer version.** The styles moved to Tailwind CSS 4, which uses features Firefox added in 128. Chrome and Edge 111 and Safari 16.4 are still enough, and Firefox ESR 128 and later are new enough.

### Removed

- **The backend no longer installs the mathjs package,** about 20 MB with its dependencies. Dice roll as before.

- **The Horror d100 read-only sheet no longer has a palette button.** Choose the header colour in **Edit**, as on the other sheets.

### Fixed

- **Stopping or upgrading CozyVTT during a restore lets the restore finish,** for up to 10 minutes, and `docker compose logs backend` says it is waiting.

- **A database password with a `%` that encodes nothing works for every backup and restore.** A password such as `pa%ss` or `100%` broke them all; percent-encoded characters such as `%40` are decoded as before.

- **Backups and restores work on an install whose database address carries settings of the app's, and keep to the schema it names.** On an address that names a schema, a backup and a restore cover that schema alone. The backup and restore scripts work with the `public` schema only, and refuse another, pointing to the Admin Panel's backups.

- **A restore sent a damaged upload says so:** "The upload could not be read. Nothing was changed."

- **A backup no longer holds an empty backups folder among the uploaded files.**

- **A restore is listed in Admin → Activity when the database update after it fails.**

- **A backup the restore refuses part-way gives its disk space back at once.**

- **The warning about a missing or example session secret names the right file:** the `.env` in the CozyVTT folder for Docker, and `backend/.env` without Docker.

- **A notes download someone stops part-way is no longer logged as an error.**

- **The backend's log no longer shows an error each time two overlapping changes are sorted out.** Each retry is logged only with `LOG_LEVEL=debug`, and an error only when the backend gives up after 5 tries.

- **The backend container finds a database whose address names no port.** It uses PostgreSQL's usual port, 5432.

- **The backend starts when its uploads or logs folder is on a NAS or network share that refuses a change of owner.** It warns if it cannot write there, naming the user ID to give the folder to. See [the backend's log says it cannot write to `/app/uploads` or `/app/logs`](docs/DEPLOYMENT.md#the-backends-log-says-it-cannot-write-to-appuploads-or-applogs).

- **A second stop while the backend is stopping no longer logs an error.**

- **Stopping CozyVTT no longer waits 10 seconds while a player is connected.**

- **The instance's name and branding arrive once the server answers,** on a page opened while CozyVTT was restarting.

- **The two-factor setup page says when the server is not answering.**

- **Copy works for a new user's temporary password on a plain-HTTP instance,** and says so when it cannot.

- **A one-letter display name can be chosen on every page.**

- **Two refusals name their buttons as the app shows them:** **Send Reset Link** and **Change Password**.

- **The server refuses a sign-up whose email address holds `<` or `>`.**

- **A campaign keeps showing a map or token picture from the personal library of someone who deleted their account.** A personal file used only by one campaign the account was in now becomes that campaign's own; others get a line in **Activity**. Files kept by an earlier deletion show under the **No Uploader (account deleted)** filter on the Admin Panel's **Assets** tab, for an administrator to move.

- **A map you switch to cannot be deleted at the same moment.**

- **The Campaign Roster keeps up with characters deleted, created into the campaign, or moved to another one.**

- **A campaign's name and description can be as long as the server allows,** 200 and 5,000 characters.

- **A campaign that exports can be imported again, however large.** Maps, pictures and sounds are limited only by the archive's 1,000 files, and custom creatures and token templates by 2,000 each; **Export Campaign** says when a campaign is over those.

- **A campaign import keeps picture and sound names within an upload's limits,** 200 characters for a name and 255 for a file name.

- **A new invitation appears on the dashboard without pressing Refresh.**

- **An invitation names the campaign's GM,** where it named the owner.

- **Campaign Settings shows Danger Zone only to those who may delete the campaign:** its owner and administrators.

- **Emptying a campaign's description in Campaign Settings clears it.**

- **Open Campaign after an import opens the campaign.**

- **Remove from Campaign in the Campaign Roster removes the character, for the GM too.**

- **A character taken out of a campaign leaves the campaign page at once.**

- **A chat cooldown the GM turns on during play reaches the players at the table,** as do the other saved **Campaign Settings**.

- **Saving Campaign Settings, removing a player and handing over the GM seat leave the table as it is.**

- **Sending an invitation leaves the page as it is.**

- **The Campaign Roster keeps its list while it updates.**

- **A campaign that is still loading when you open another one can no longer replace it.**

- **A character's name reads on a pale header colour,** in every system's sheet and editor.

- **The buttons on a character sheet's header read clearly on every header colour.**

- **A GM opening a player's sheet sees the player's name.**

- **A sheet opened from the Characters page no longer offers rolls it cannot make.**

- **Save and Cancel can be tapped in a character editor on a phone.**

- **Character sheets follow your theme,** with the theme's paper, text, borders and colours in every system.

- **The header colour you pick is drawn everywhere a sheet uses it.**

- **The built-in character templates follow the rules.** Characters already made from a template keep their numbers; the Horror d100 editor works a character's out again when it is next saved.

- **The Fantasy d20 and Horror d100 editors say which name is missing** before a save is refused.

- **A feature listed twice is kept twice.**

- **Save as Template works for a character with a picture.** The template is published without the picture, unless it is already a global asset.

- **Two people editing one character template no longer undo each other.**

- **A copied character keeps "(Copy)" in its name when it is saved.**

- **A Flexible sheet's add buttons stop where the server does:** 100 sections, 200 stats in a section, 1,000 list entries, and 50 columns and 1,000 rows in a table.

- **Game systems are named in words everywhere,** where some places showed a code such as `DND_5E`.

- **You can delete your character while its campaign is being played,** after a warning naming the campaign.

- **Create & Publish as Template publishes the character you made, and says so when it cannot.**

- **Choosing a Flexible campaign in Create New Character makes the character Flexible.**

- **Create New Character says what happens after Create.**

- **Create New Character takes a name as long as the sheet does,** 200 characters.

- **A refused template sheet save names the boxes to fix.**

- **Edit Template no longer offers a token picture it cannot use.**

- **A screen reader names every box in the three character editors, and the boxes stop at the length a sheet stores.**

- **A Horror d100 character whose CON and SIZ add up to less than 10 can be saved.**

- **A Horror d100 character's own language follows EDU.**

- **The Horror d100 sheet shows the derived attributes a character's characteristics give.**

- **A Horror d100 character's token picture is checked and named after the character.**

- **A Horror d100 weapon rolls its damage bonus and its skill's current value.** Damage such as "1d3+DB" rolls the damage bonus.

- **The Horror d100 read-only sheet reads clearly.**

- **Every Horror d100 skill rolls from the sheet, named once.**

- **A Horror d100 box can be cleared and retyped.**

- **A Horror d100 character stored without skills can be saved.**

- **A Horror d100 character with POW 100 can be saved, and current Sanity stays within the maximum.**

- **The lore skill typed on a Horror d100 sheet lowers maximum Sanity.**

- **A Horror d100 major wound threshold rounds up.**

- **A Fantasy d20 ancestry or class with 0 hit points counts as 0.**

- **An item's value keeps fractions of a gold piece on the 5E and Fantasy d20 sheets.**

- **The Fantasy d20 sheet and editor agree on more of a character.**

- **Fantasy d20 spell slots never show more used than there are.**

- **A Fantasy d20 lore named with "Lore" rolls under its own name.**

- **The Fantasy d20 sheet shows and rolls the saves, Perception and skills its own numbers give.**

- **A Fantasy d20 check penalty lowers the skill however it is typed.**

- **The Fantasy d20 focus pool holds what your character has.**

- **A Fantasy d20 feat with no level is listed first on the sheet.**

- **A Fantasy d20 feat from a built-in template opens with its text in the editor.**

- **A Fantasy d20 character stored with spellcasting but no spell attack or spell DC can be saved.**

- **A Fantasy d20 spell DC uses its own item bonus, and one spellcasting rank sets both spell attack and spell DC.** A character whose DC changes because of this gets a note above the sheet when it opens.

- **Fantasy d20 Bulk follows the rules on the sheet and in the editor.**

- **A Fantasy d20 character whose AC, Class DC or Spell DC works out under 10 can be saved.**

- **Every Fantasy d20 Add Feat button has its colour.**

- **The 5E editor says when it has brought a stored number within range.**

- **The 5E editor says what to fix before a save is refused.**

- **A row added by mistake no longer stops a 5E sheet from saving.**

- **A 5E character's Proficiency Bonus follows their level.** See [Levelling up (5E)](docs/PLAYER_GUIDE.md#levelling-up-5e).

- **A 5E sheet stops adding skills and damage rolls where it can still be saved.**

- **Unticking Requires Attunement on a 5E item ends its attunement.**

- **A 5E sheet's Total Weight counts items with no weight or quantity.**

- **Naming a 5E spellcasting ability raises the spell save DC and spell attack.** A sheet saved before with the ability empty shows a negative **Other bonus** on its Spells tab; set it back to 0.

- **A 5E character stored without its saving throws can be saved from the editor.**

- **Coloured messages, labels, text and buttons read clearly in every theme.**

- **Text boxes, checkboxes and dropdown lists are dark in a dark theme.**

- **The panels show a token's disposition and HP in the map's own colours.**

- **The Spirit Realm badge over the map can be read over any map.**

- **Personal notes follow your theme.**

- **A screen reader no longer reads out older chat messages as they load.**

- **Three more controls read correctly to a screen reader.**

- **An asset card's View, Download and Delete buttons can be reached with Tab and are always shown on a touch screen.**

- **The GM can reorder initiative and edit a value from the keyboard.**

- **Screen readers hear new dice rolls and the connection status, and the dice panel's boxes and windows have names.**

- **The map's Fog of War, Walls and Lights panels open and fold from the keyboard.**

- **The GM's side panels work from the keyboard and are announced as dialogs.**

- **With reduce motion turned on, windows and notifications fade out where they are.**

- **With one window open over another, Escape and Tab act on the top one only.**

- **The Desktop Required notice is no longer hidden behind an open window.**

- **A screen reader reads a Creature Library row and its favourite star as two controls.**

- **The Atmosphere panel's volume slider tells the table however it is moved.**

- **A document saved twice at the same moment records the size of the text it keeps.**

- **Every sound file and document you may use is offered.**

- **The picture pickers can find every picture you may use,** by part of a name or a whole tag, with **Load more**.

- **The Asset Library's search and sort cover the whole library.**

- **An MP1 or MP2 sound file is refused when it is uploaded or imported.** Convert it to MP3, Ogg or WAV.

- **A PDF uploaded under another name opens as a PDF.**

- **A document you stop editing after a refused save shows its text again.**

- **The Upload Asset window's progress bar shows how much of the file has been sent.**

- **A picture that fails to load no longer breaks the asset pickers.**

- **The Asset Library's detail panel slides away when you close it.**

- **In Firefox, the Asset Library's cards fade in once as it opens.**

- **An asset you move in the Asset Library takes its new place at once.**

- **The Asset Library offers Campaign as a place to move an asset only when one of your campaigns can take it.**

- **The Asset Library offers Delete and Move to whoever may use them.**

- **A move the Asset Library refuses says why.**

- **A file whose name has accented or other non-ASCII letters keeps its name.** Files uploaded before keep their stored names; upload one again to show its name correctly.

- **The Upload Asset window takes Ogg and WAV sound files in Firefox, and Markdown documents in every browser.**

- **Searching a library for `%` or `_` finds only names that hold one.**

- **A mistyped `ASSET_UPLOAD_RATE_LIMIT` no longer turns the upload limit off.** A value that is not a number is ignored, with a warning in the log, and the default of 30 uploads a minute per user applies.

- **A campaign archive is uploaded once when you import it.**

- **Changing a creature's ability scores or Challenge Rating moves its saves and skills, and saves them.**

- **A Fantasy d20 stat block shows the creature's level, its attribute modifiers and Fort, Ref and Will.**

- **Stat blocks in Flexible campaigns and those of a fourth game system print negative saves and skills properly.**

- **The Creature Library and Token Templates say why a save was refused, and their boxes stop at the server's limits.**

- **Copying a token template to another campaign says it worked, naming the campaign, or says why it was refused.**

- **Deleting a favourite creature takes it out of the Creature Library's Favorites too.**

- **Edit Token shows changes made elsewhere while it is open, and no longer undoes them.**

- **A token whose controller is no longer a player says so.**

- **The Token Manager no longer offers to send an object to the spirit realm.**

- **The Token Manager says why the server refused.**

- **A Player token from the Token Manager can stand for a character,** chosen from a **Character** list.

- **A token's conditions follow the campaign's game system, and you can type your own.** See [Editing Tokens During Play](docs/GM_GUIDE.md#editing-tokens-during-play).

- **A token added, changed or removed reaches everyone at once, from wherever it was changed.**

- **A token goes back where it stands when whoever was carrying it loses their connection.**

- **Damage from the minus buttons takes temporary hit points first, on the roster and in Edit Token.**

- **A player who right-clicks a creature or an object on the map no longer gets an empty menu.**

- **More actions say why when they fail.**

- **Players no longer see walls and doors through the fog of war.**

- **Moving a token on a lit map with many walls no longer holds up the server.** On a map of 1,000 walls, a move seen by 12 players took about 345 ms of the server's time and now takes about 21.

- **The GM tool panels stay on the map,** and double-clicking the bar above them puts them back in their corner.

- **A light's colour can be typed into the Lights panel.**

- **The Spirit Layer panel shows the veil and the style as the server has them.**

- **Saving the vibe periods updates everyone's table at once.**

- **Saving the vibe periods keeps the weather, and the ambient track, as they are.**

- **Moving the pointer over the map does less work.**

- **Token pictures load together when a map opens, and one that cannot be loaded is not asked for again every time a token moves.**

- **A burst of edits to one map no longer holds up the rest of the server.**

- **Fog of war fades away over the squares you reveal.**

- **The AoE Shape tool's cone has the right shape for your game:** as wide as it is long in 5E, a quarter circle in Fantasy d20.

- **Walls, doors and lights stay on the map's picture when you change its Width, Height or Grid Size.**

- **Players see an edit to the map on screen straight away.**

- **The map's Zoom In and Zoom Out buttons zoom about the middle of the view.**

- **A player opening or closing a door while you drag walls keeps their change.**

- **Clicking a token beside a door picks the token up, or puts the one you are holding down there.**

- **Switching maps lets go of whatever you were holding on the last one,** and **Esc** puts a held token back.

- **Letting go of the mouse button off the map finishes what you were doing.**

- **The ruler counts alternating diagonals at the map's own scale.**

- **Preview Player View can always be ended.**

- **The light tool's Select does nothing during a preview.**

- **The GM's spirit token button on the map toolbar says what a click does.**

- **The right mouse button pans the map under every wall, fog and light tool, and opens no menu there.**

- **Clicking near a polygon's first corner closes the shape.**

- **Esc puts the light tool away, as it does the wall tools.**

- **Reset explored areas clears every player's memory of the map.**

- **Export as .uvtt file says why a map cannot be exported, and saves only a real file.**

- **Export as .uvtt file works for a map picture of more than 16,383 by 16,383 pixels.**

- **Ending a session with Save game state unticked keeps the snapshot taken when you paused.**

- **Starting, pausing and ending a session from two tabs at once can no longer leave two sessions open, or an ended session marked Paused.** A campaign an earlier version left marked **Paused** or **Active** with no session open offers **Start Session**.

- **The session timer counts from the session's start after Resume Session.**

- **The paused-session notices say which rolls stay private:** only rolls from the **Dice** tab.

- **Advantage, disadvantage and a plain d20 show their critical in the Dice panel.**

- **Initiative rolls stay in the Dice panel after a reload.**

- **A player rolls initiative once per fight.** Taking their token out of the order and putting it back lets them roll again.

- **A token deleted while its initiative was being rolled no longer appears in the order.**

- **A dice expression is read the same way everywhere, and one that cannot work is refused when it is rolled or saved.** A saved roll stored before that breaks the rules is refused when used, with the reason; edit it to fix it.

- **A roll from a character sheet, the roster or the map's Roll... menu says why when it does not go through,** and spending a hit die keeps the die when its roll is refused.

- **What the table refuses is shown as a message, and the Dice panel shows only what happened to its own rolls.**

- **A saved roll shows its name in the dice log.**

- **Coming back after a dropped connection brings back what the GM changed meanwhile.**

- **Coming back after a long disconnect fills in the chat messages you missed,** up to 500.

- **Chat times move on.**

- **Enter no longer sends a chat message or a roll while you are picking characters in an input method.**

- **The Dice and Chat boxes keep the keyboard after you roll or send.**

- **A failed Load More in chat no longer leaves its message up for good, or makes the list jump later.**

- **A chat message that does not get through says so,** marked **Not sent** with **Retry** and **Discard**. A message stops at 2,000 characters.

- **Firefox no longer logs "Invalid URI. Load of media resource failed" on every campaign page.**

- **Hit point changes during a fight do less work.**

- **The Session tab at the top of the right-hand panel is no longer cut off.**

- **The campaign page no longer scrolls sideways.**

- **The campaign page opens when the browser refuses to store site data.**

- **The dark backdrop behind a character sheet opened from the campaign roster covers the whole window.**

- **A failed save or request no longer copies what it sent into the browser's console.**

- **Pop-up messages leave one at a time, each after its own few seconds.**

### Security

- **Ten security advisories against five of the backend's libraries are cleared,** in body-parser, multer, zod, nodemailer and fast-uri. The updates change nothing in how the app behaves.

- **A map, token or avatar picture is held to limits that keep an animation from swamping players' browsers.** At most 16,384 pixels a side, and an animation at most 1,000 frames and 200 million pixels across them for a map, 50 million for a token or an avatar. Pictures already uploaded are not affected.

- **A crafted map in a campaign archive no longer costs the import far more memory than its size.**

- **On an install whose database address names a schema, a password change or a removed account ends the other sign-ins.** The sign-in store also keeps to the address's `connection_limit`.

- **The live table connects only to the instance itself.** A reverse proxy of your own should pass the browser's host name on (`proxy_set_header Host $host;` in Nginx); where it does not, the live table still works over a slower connection.

- **A server admin who runs a campaign can share only their own documents and global ones with it.**

- **An invited administrator has the full 7 days to set up two-factor authentication,** counted from when they set their password.

- **Forgot password answers as quickly for an address with an account as for one without.**

- **A flood of sign-ins can no longer stall the server.** At most 2 passwords are checked at a time, with 50 more waiting; past that the forms say "The server is busy, try again in a moment."

- **A player removed or demoted while their page is switching campaigns loses the access at once.**

- **A game tab left open is disconnected when its sign-in ends.**

- **A character saved as a template leaves the player's name and the GM's Notes behind.**

- **A picture whose campaign was deleted no longer has its details shown to everyone.**

- **A text document opened from the browser's cache keeps its sandbox.**

- **Asking for something you may not see is answered as if it were not there.**

- **With fog of war on, a player can open or close only a door beside a square revealed to them.**

- **The security advisories against the tools that build and test CozyVTT are cleared.** None of them was ever in an instance.

## [1.5.3] - 2026-10-17

### Upgrading from 1.5.2

The upgrade is the usual one. Back up first, as always (see [Database Backups](docs/DEPLOYMENT.md#database-backups)), then rebuild and restart:

```bash
git pull origin main
docker compose up -d --build
```

Coming from 1.5.1 or earlier, read the **Upgrading** notes of every release in between too, oldest first. The commands are the same, and each release's notes say what it needs from you.

This release moves CozyVTT to new versions of what it is built on and adds no features. There is no new setting, required or optional, no setting is removed, and there is no manual step. Two database updates run by themselves on the first start. One records the table that keeps sign-ins, which the backend made for itself when it first started, so it finds the table there and changes nothing, and nobody is signed out. The other clears the author of any custom creature whose author's account was already deleted, since it named an account that no longer exists; the creatures themselves are kept. Nothing else you have stored is rewritten.

All four containers are recreated, because `docker-compose.yml` changes each of them: every container drops the Linux capabilities its start-up does not use, the backend's and the bundled nginx's files become read-only, as the frontend's already were, and the frontend image is no longer built with `VITE_API_URL` and `VITE_SOCKET_URL` (see **Changed** and **Security** below). Compose makes two new volumes on the first start, `nginx_temp` for uploads and downloads on their way through nginx and `backend_tmp` for the backend's `/tmp`; neither needs a backup. Your campaigns, uploads and backups are not touched; Docker's own log of each container starts afresh. The images stay on Node.js 26, nginx 1.30 and PostgreSQL 15, `nginx/nginx.conf` does not change, and `.env.example` gains no setting and loses none.

If you have edited `docker-compose.yml`, `git pull` stops at it because this release changes it. Set your edits aside and bring them back with `git stash`, `git pull origin main` and `git stash pop`, as described in [Updating after you've edited `docker-compose.yml`](docs/DEPLOYMENT.md#updating-after-youve-edited-docker-composeyml). If you deleted the `nginx` service to use your own proxy, `git stash pop` reports a conflict there, because this release changes that service. Keep it deleted: remove the lines from `
If you use your own proxy in place of the bundled nginx, it needs nothing new. It must send `/api/` and `/socket.io/` to the backend on the page's own address, as [Using an External Reverse Proxy](docs/DEPLOYMENT.md#using-an-external-reverse-proxy) shows, which is now the only way the page reaches the backend: a `VITE_API_URL` or `VITE_SOCKET_URL` left in `.env` is no longer built into the app.

An install without Docker stays on Node.js 26 and upgrades with the usual commands in [Without Docker](docs/DEPLOYMENT.md#without-docker). `npm run build` in the `backend` folder now also prepares the database client, which `npm install` no longer does, so run both, in the order the guide gives.

#### What you will notice

- **The app needs Chrome or Edge 111, Firefox 114 or Safari 16.4, or a newer version.** An older browser, such as Safari on an iPad that cannot update past iPadOS 15, no longer loads the app.

- **Many of the app's icons are drawn a little differently.** Each still stands for what it did.

- **The database's log shows two harmless `chmod: ... Operation not permitted` lines each time it starts.** Its folders already have the right permissions.

- **A browser that has used your instance over HTTPS keeps to HTTPS for its name for a year,** up from 180 days. Read [HTTPS is remembered by browsers](docs/DEPLOYMENT.md#https-is-remembered-by-browsers) before you ever move the name back to plain HTTP.

- **People in one home who connect over IPv6 share the request and sign-in limits,** as people behind one IPv4 address already did.

#### What to do afterwards, if it applies to you

- **If you run commands in the backend container, add `-u appuser`,** such as `docker compose exec -u appuser backend node dist/scripts/migrate-sheet-fields.js --dry-run`. Run Prisma's own commands as `./node_modules/.bin/prisma` in place of `npx prisma`, such as `docker compose exec -u appuser backend ./node_modules/.bin/prisma migrate status`, because `npx` writes to a folder that is now read-only. A command that writes a file of its own must write it under `/tmp`; copy it out with `docker compose cp backend:/tmp/the-file .`.

- **If your `docker-compose.override.yml` adds a program that needs a Linux capability, such as a network tool,** give it back there with `cap_add`, as [the deployment guide](docs/DEPLOYMENT.md#a-container-stops-with-permission-denied-operation-not-permitted-or-read-only-file-system) shows. Without it, that program fails with `Operation not permitted`.

- **If a file of yours in `nginx/conf.d` writes a log to a file of its own,** send that log to `/dev/stdout` instead, such as `access_log /dev/stdout;`. Otherwise nginx stops with `Read-only file system`.

- **If `.env` still sets `VITE_API_URL` or `VITE_SOCKET_URL`,** you can delete both lines: nothing reads them any more.

### Changed

- **Changes for scripts and integrations.** See [API changes in 1.5.3](docs/api-changes/1.5.3.md).

- **The backend's database library moves to Prisma 7.** It opens at most 10 connections for its own queries, and settings in `DATABASE_URL`, such as `sslmode`, apply to every connection. Deleting an account now clears the author of the creatures it made and keeps the creatures. See [Without Docker](docs/DEPLOYMENT.md#without-docker) for the build order outside Docker.

- **The app now needs Chrome or Edge 111, Firefox 114 or Safari 16.4, all released in 2023, or a newer version.** Until now Chrome 87, Firefox 78 and Safari 14 were enough.

- **The libraries CozyVTT is built on are updated to recent releases,** among them Express 5 and React 19. Nobody is signed out, and campaign exports and backups hold the same files as before.

- **A browser that has used your instance over HTTPS now keeps to HTTPS for its name for a year,** up from 180 days. An instance only ever used over plain HTTP is not affected. See [HTTPS is remembered by browsers](docs/DEPLOYMENT.md#https-is-remembered-by-browsers).

- **Visitors who connect over IPv6 are counted by their network for the request and sign-in limits.** All the addresses in one /56 block share one allowance; the limits for each account are unchanged. See [Visitor addresses and sign-in limits](docs/DEPLOYMENT.md#visitor-addresses-and-sign-in-limits).

- **Many of the app's icons are drawn a little differently.** Screen readers now pass over icons that are only decoration.

- **`VITE_API_URL` and `VITE_SOCKET_URL` in `.env` no longer reach the app.** The page always reaches the backend on its own address, so a proxy of your own must send `/api/` and `/socket.io/` there. See [Using an External Reverse Proxy](docs/DEPLOYMENT.md#using-an-external-reverse-proxy).

- **For people working on CozyVTT: after this update, start the development stack once with `docker compose -f docker-compose.dev.yml up --build -V`.** Without it the development containers keep running the old packages.

### Security

- **Security advisories against the tools that build and test CozyVTT are cleared.** None of their code is part of a running instance.

- **The check of who belongs to a campaign takes the campaign from the request's address alone.** No request could reach the old path.

- **Two security advisories against the library that moves between the app's pages are cleared.** Neither could be reached in CozyVTT.

- **Each container keeps only the powers its start-up needs.** All four drop the Linux capabilities their start-up does not use, which is why backend commands now take `-u appuser`. See [the deployment guide](docs/DEPLOYMENT.md#a-container-stops-with-permission-denied-operation-not-permitted-or-read-only-file-system).

- **The bundled nginx can no longer change its own files.** Its filesystem is read-only, with uploads and downloads on the new `nginx_temp` volume.

- **The backend can no longer change its own program files.** Only `backend/uploads`, `backend/backups`, `backend/logs` and `/tmp` (the new `backend_tmp` volume) are writable, and a database copy left in `/tmp` by a stopped backup is removed at each start.

- **Building CozyVTT stops at a package that wants to run a program while it installs, unless CozyVTT has approved it.**

## [1.5.2] - 2026-10-14

### Upgrading from 1.5.1

The upgrade is the usual one. Back up first, as always (see [Database Backups](docs/DEPLOYMENT.md#database-backups)), then rebuild and restart:

```bash
git pull origin main
docker compose up -d --build
```

Coming from 1.5.0 or earlier, read the **Upgrading** notes of every release in between too, oldest first. The commands are the same, and each release's notes say what it needs from you.

**If a Cloudflare Tunnel or another proxy sits in front of CozyVTT, change `.env` before you pull or straight after.** The bundled nginx now believes only the proxies you list about who each visitor is. Until now it believed any machine on a private network, so anything that could reach nginx from such an address, an ordinary visitor over IPv6 included, could choose the address CozyVTT counts it as. For a tunnel or proxy on the same server, add:

```env
NGINX_TRUSTED_PROXIES=172.16.0.0/12
HTTP_PORT=127.0.0.1:80
HTTPS_PORT=127.0.0.1:443
```

then run `docker compose up -d`. `172.16.0.0/12` is the range on most servers ([check yours](docs/DEPLOYMENT.md#the-range-for-a-proxy-on-the-same-server)). The two port lines keep nginx's ports to this server, so visitors can only arrive through the tunnel; keep your own port numbers if you changed them, and leave the two lines out if your proxy reaches nginx from another machine. Without the first line, every visitor counts as the proxy's one address: a few wrong passwords from anyone lock everybody out of signing in for 15 minutes, the whole table shares one limit of 300 requests a minute, and sign-in cookies are no longer marked HTTPS-only. 1.5.1 ignores the first line and already reads the other two, so you can add all three before you pull. Requests a tunnel sends straight to the backend, without the bundled nginx, are unaffected. Other setups, and a check that it worked, are in [Visitor addresses and sign-in limits](docs/DEPLOYMENT.md#visitor-addresses-and-sign-in-limits).

There is no database change and no new required setting, and nothing you have stored is rewritten. A production instance whose `SESSION_SECRET` is shorter than 32 characters, or an example value from the guides, now refuses to start; **What you will notice** below says what to do. All four containers are recreated, because `docker-compose.yml` changes each of them: every container gets Docker's `no-new-privileges` option, the frontend container's files become read-only, the backend is given longer to stop, and nginx moves to its stable 1.30 releases with a reworked `nginx/nginx.conf`. Your campaigns, uploads and backups are not touched; Docker's own log of each container starts afresh. The backend image now runs on Node.js 26, and the app is built with it. An install without Docker needs Node.js 26 before it is upgraded: follow [Install Node.js 26](docs/DEPLOYMENT.md#1-install-nodejs-26) and check that `node --version` prints a version starting `v26`.

If you have edited `docker-compose.yml`, `git pull` stops at it because this release changes it. Set your edits aside and bring them back with `git stash`, `git pull origin main` and `git stash pop`, as described in [Updating after you've edited `docker-compose.yml`](docs/DEPLOYMENT.md#updating-after-youve-edited-docker-composeyml).

If you have edited `nginx/nginx.conf`, to turn on HTTPS or to add a proxy's addresses, this is the last time `git pull` stops at it. HTTPS now goes in a file of your own in the new `nginx/conf.d/` folder, which git leaves alone, and a proxy's addresses go in `.env`. Move your edits over once, before you pull:

1. Keep a copy of what you changed: `git diff nginx/nginx.conf > ~/my-nginx-changes.txt`
2. Put the shipped file back: `git checkout nginx/nginx.conf`
3. Pull: `git pull origin main` (with the `git stash` steps above if you also edited `docker-compose.yml`)
4. For HTTPS, create `nginx/conf.d/https.conf` from the example in [SSL/TLS with Let's Encrypt](docs/DEPLOYMENT.md#configure-nginx-to-use-the-certificate), with your domain. Your certificates stay where they are, in `nginx/certs/`. If your copy of the HTTPS block had a `Strict-Transport-Security` line turned on, turn on the one in the example too.
5. For `set_real_ip_from` lines you added, put those addresses in `NGINX_TRUSTED_PROXIES` in `.env`, separated by spaces.
6. `docker compose up -d --build`, then open your site over HTTPS to check it.

Skip step 4 and, after step 6, your instance answers over plain HTTP only.

If you use your own proxy in place of the bundled nginx, it must send `/api/` and `/socket.io/` to the backend on the page's own address, as [Using an External Reverse Proxy](docs/DEPLOYMENT.md#using-an-external-reverse-proxy) shows: `VITE_API_URL` and `VITE_SOCKET_URL`, for a backend on another address, are no longer offered in `.env.example` (see **Removed** below). Your proxy may also compress the backend's answers, as the bundled nginx now does, and if it replaces CozyVTT's security headers with a policy of its own, you can remove `fonts.googleapis.com` and `fonts.gstatic.com` from it.

There are two new settings for `.env`, both optional. `NGINX_TRUSTED_PROXIES` lists the proxies in front of the bundled nginx; leave it out and nginx believes none. `SETUP_TOKEN` matters only on a fresh install; leave it out and the backend prints a token for the setup wizard in its log.

#### What you will notice

- **A weak `SESSION_SECRET` stops a production instance starting.** If `docker compose logs backend` shows `[FATAL] SESSION_SECRET`, put the output of `openssl rand -hex 32` in `.env` and run `docker compose up -d`; a new secret signs everyone out once.

- **A sign-in ends 30 days after it was made, however active it has been.** `REMEMBER_ME_MAX_AGE` in `.env`, if you set it, is now the longest any sign-in lasts.

- **An administrator without two-factor authentication has 7 days to set it up.** After the date on the banner, the account can only set it up, change its password or sign out.

- **On a fresh install only, the setup wizard asks for a setup token.** Find it with `docker compose logs backend | grep "setup token"`.

- **The browser tab shows your instance's name,** and the Timezone box is gone from the setup wizard and **Admin Panel → Settings**.

- **Only an administrator can import the 5E SRD creatures, and Invite Player finds people by name.** Type at least 2 letters of a display name.

- **New limits, set far above what a table uses,** on characters, templates, invitation emails, sheet lists and uploads. What is already saved stays.

- **The Profile page has a Remove Avatar button,** and uploading a new avatar deletes the old picture.

#### What to do afterwards, if it applies to you

- **If you got a Let's Encrypt certificate with the deployment guide's earlier steps, check that it can renew.** Run `sudo certbot renew --dry-run`. If it says `Could not bind TCP port 80`, follow [If you obtained your certificate with the earlier steps](docs/DEPLOYMENT.md#if-you-obtained-your-certificate-with-the-earlier-steps).

- **If you installed without Docker, update your Nginx site file from the example in [Manual Deployment](docs/DEPLOYMENT.md#5-serve-with-nginx).** Copy its `gzip` lines and `server_tokens off;`, the headers in its `location /` block, the `if (-d $request_filename)` block and the `try_files $uri /index.html;` line that replaces the old one, the two `X-Forwarded` lines in its `/socket.io/` block, and the `X-Real-IP`, `X-Forwarded-For` and `X-Forwarded-Proto` lines in its `/health` block, then run `sudo nginx -t` and `sudo systemctl reload nginx`. Without them the app page has no Content-Security-Policy, the app's scripts and styles and the backend's answers are not compressed, and reloading or bookmarking the Asset Library page (`/assets`) shows "403 Forbidden".

- **To remove the files of accounts deleted before this release,** open the **Assets** tab of the Admin Panel and choose **Uploader**: **No Uploader (account deleted)**.

### Added

- **Administrators can find and delete files that nothing uses.** The Admin Panel's **Assets** tab has a **Leftover Files** check, and filters for files whose uploader was deleted and for documents. See [Files with no owner, and leftover files](docs/USER_GUIDE.md#files-with-no-owner-and-leftover-files-admins).

- **The app shows how many two-factor backup codes you have left,** on the Profile page and after signing in with one.

- **Signing in takes you to the page you were trying to open,** when it is a page of your own instance.

- **The Admin Panel warns when the disk holding the uploads is nearly full,** above 80%, under **Storage** in **System Overview**. See [File Storage](docs/DEPLOYMENT.md#file-storage).

### Changed

- **Changes for scripts and integrations.** See [API changes in 1.5.2](docs/api-changes/1.5.2.md).

- **Deleting an account now deletes its avatar and the personal files nothing uses.** Campaign files and shared documents stay, with no owner, and so does a personal file a campaign uses, which the campaign cannot show until an administrator moves it there. Accounts deleted earlier keep their files; find them with **No Uploader (account deleted)** on the Admin Panel's **Assets** tab.

- **A player removed from a campaign can still read their notes and saved rolls from it,** on their dashboard under **Notes From Campaigns You Have Left**. See [Removing a Player](docs/GM_GUIDE.md#removing-a-player).

- **The bundled nginx, and the web server inside the frontend image, now use nginx's stable 1.30 releases.**

- **The fonts now come from your own instance, so visitors' browsers no longer contact Google.** A proxy of your own that replaces CozyVTT's security headers can drop `fonts.googleapis.com` and `fonts.gstatic.com` from its policy.

- **The app's scripts and styles, and everything the backend sends as data, are now compressed on their way to the browser.** An install without Docker needs the new `gzip` lines in its Nginx site file.

- **HTTPS, and any other nginx settings of your own, now go in a file in the new `nginx/conf.d/` folder, which git leaves alone.** See [SSL/TLS with Let's Encrypt](docs/DEPLOYMENT.md#ssltls-with-lets-encrypt).

- **CozyVTT now runs on Node.js 26,** supported until April 2029. An install without Docker needs it before upgrading.

### Removed

- **The Timezone setting is gone from the setup wizard and from Admin Panel → Settings.** Nothing used it; times are shown in each viewer's own time zone.

- **`.env.example` no longer offers `VITE_API_URL` and `VITE_SOCKET_URL`.** A backend on another address left pictures, sounds and PDFs blank. If you set them, empty them, have your proxy send `/api/` and `/socket.io/` to the backend on the page's own address, and run `docker compose up -d --build`. See [Using an External Reverse Proxy](docs/DEPLOYMENT.md#using-an-external-reverse-proxy).

### Fixed

- **Dice rolls made in the same instant keep one order in the dice history.**

- **A Flexible character sheet or template laid out wrongly is no longer saved.**

- **A published character template keeps only the fields its sheet has.**

- **A character sheet that cannot be shown no longer takes the whole page with it.**

- **A Flexible sheet already stored in a shape its page could not read opens again, and can be put right.**

- **The 5E Spells tab opens for every caster, and spell slots are held to 20 of each level.**

- **The 5E "other bonus" boxes for initiative, passive Perception, spell save DC and spell attack take -30 to +30.**

- **The name written on a character sheet is held to 200 characters, like the name a character is created with.**

- **Every box on a character sheet now has a length limit:** 100,000 characters for notes and other long text, 1,000 for most boxes. A sheet stored with more keeps loading, but the longer box must be shortened before the sheet can be saved again.

- **The Import Campaign window works with a screen reader and the keyboard.**

- **A screen reader names the 5E editor's Alignment and Background boxes.**

- **Saving a text or Markdown document can no longer leave it empty or cut off.**

- **An upload that cannot be saved no longer leaves files behind on the server.**

- **A session or rate-limit setting that is not a whole number no longer breaks sign-in or turns the limit off.** A bad `SESSION_MAX_AGE`, `REMEMBER_ME_MAX_AGE` or `RATE_LIMIT_MAX_REQUESTS` falls back to the default, and the log says so.

- **The sign-in, sign-up, two-factor code and password reset pages say why they refused.**

- **Correct two-factor codes entered at the same moment from one address are all accepted.**

- **Two setup wizards submitted at the same moment no longer both change the instance's settings, and a setup that fails part-way no longer locks the instance.**

- **The instance always keeps an administrator, whatever happens at the same moment.**

- **Deleting the account of someone who runs a campaign they did not create is refused until they hand the GM seat on.**

- **A campaign keeps exactly one GM when its seat changes hands at the same moment as something else.**

- **The Custom theme shows the colours that were picked.**

- **Dragging a custom colour on the Profile page saves it once.**

- **The instance name is now the browser tab's title and is used in emails.**

- **Create User and Invite User in the Admin Panel check the display name the way sign-up does, and refuse an email address holding `<` or `>`.**

- **Only one restore runs at a time, and nothing changes the database while a restore replaces it.** During a restore, every request is answered "The instance is being restored from a backup. Try again in a minute; everyone signs in again once it has finished."

- **A backup the restore refuses now says why.**

- **An uploaded backup left behind by a restore that was cut short is cleaned up.**

- **The backup and restore scripts accept a database password written percent-encoded.**

- **The restore script reads a backup with very long lines quickly.**

- **A sound that a time of day plays counts as in use.**

- **The Admin Panel's status card shows how the server really is:** **Healthy**, **Degraded** or **Unknown**.

- **Admin Panel settings that could not be loaded can no longer be saved over the real ones.**

- **After a restore, Go to Login opens the sign-in page.**

- **The Admin Panel's Create User and Invite User window works with a screen reader and the keyboard.**

- **The Admin Panel's Assets tab keeps showing what its filters say.**

- **A sign-in never waits more than 15 seconds behind other attempts still being checked.**

- **A wrong password or code on the Profile page is now said on the form.**

- **A server restart no longer sends everyone to the sign-in page.** The page says "Can't reach the server" and opens once the server answers.

- **The Forgot your password? page no longer says a link was sent when none was.** An instance without email says "Password reset by email is not available".

- **A backup code mistyped at sign-in can be corrected with Backspace.**

- **Going back to the sign-up or two-factor code page after signing in no longer shows a blank page.**

- **Back to login on the two-factor code page goes back to the sign-in page.**

- **The Copy buttons for the two-factor key and the backup codes work over plain HTTP, and say when they could not copy.**

- **Reloading the two-factor setup page keeps you on it, and the browser asks before you leave unsaved backup codes.**

- **The password strength meter no longer calls a password Strong that the page then refuses.**

- **A campaign page says why its table has ended, and leaves it.**

- **A campaign page reconnects by itself however long the server is away, and shows Connected once it has.**

- **On a lit map, a token two squares or taller sees from its middle.**

- **On a lit map, a player can open or close only a door one of their tokens can see.**

- **The quick editor no longer shows a token change that was not saved.**

- **The token menu offers View Character Sheet only for a character in the campaign, and says why when a sheet cannot be opened.**

- **A Universal VTT import that fails while saving leaves nothing behind.**

- **Universal VTT imports use less of the server's memory, and wait their turn when several arrive at once.** An import waits at most 20 seconds for its turn and runs for at most 30. See [Importing a Universal VTT file](docs/GM_GUIDE.md#importing-a-universal-vtt-file).

- **Stopping or upgrading CozyVTT while the Admin Dashboard is making a backup now lets the backup finish,** for up to 10 minutes.

- **An error the backend cannot recover from is now written to its log files,** in `backend/logs/error.log`.

- **The API guide shows what the server really sends.**

- **The WebSocket guide for scripts and integrations is corrected.**

- **The restore script says plainly which address to check afterwards.**

- **The example settings file and the deployment guide now say what the database password and email need.** The database password must use letters and digits only, and email counts as set up only when `SMTP_HOST`, `SMTP_USER` and `SMTP_PASS` are all set.

- **The Let's Encrypt steps in the deployment guide now keep the certificate renewing.**

- **The deployment guide now says that browsers remember HTTPS for your instance's name.**

- **The deployment guide's steps for an install without Docker work as written.**

- **The User, Player and GM Guides were checked against the app and corrected.**

- **The User Guide says how a token is moved.**

- **The Player Guide no longer says a token is dragged, and no longer lists a fourth game system.**

- **The GM Guide says how a token is moved and which tokens send a player to the spirit realm.**

- **The guides for people working on CozyVTT match the code again.**

- **The bug report form and the security policy now say what to send and what to leave out.**

- **The README says how a token is moved.**

- **A connection still being made when you leave a campaign no longer breaks the next campaign you open.**

- **Reloading or bookmarking the Asset Library page now opens it.** On an instance with a port in its address, a browser may remember the old redirect until its cache is cleared.

- **Uploading a large file on a slow connection no longer fails with "Failed to upload asset".**

- **The Import Campaign window can no longer be closed while an import is running.**

- **A refused character sheet save names the boxes to fix, in the editor at the table as well.**

- **The lists on a 5E, Fantasy d20 or Horror d100 sheet hold up to 500 entries.** A sheet already stored with more keeps loading, and its next save names the list to shorten.

- **Fantasy d20 item bonuses are held to -30 to +30, and spell slots to 20 a rank.**

- **An Ogg sound file recorded in Opus can now be uploaded, and Ogg files carrying FLAC or Speex now play.** A FLAC or Speex file uploaded before that does not play has to be uploaded again.

- **The Creature Library credits the 5E SRD whenever it lists SRD creatures.**

### Security

- **A sign-in ends 30 days after it was made, and an account keeps at most 20 sign-ins.**

- **A failure to end someone's sign-ins is no longer reported as success, and deleting an account ends its sign-ins in the same step.**

- **Administrator accounts must use two-factor authentication.** An administrator without it has 7 days, then can only set it up, change their password or sign out.

- **The setup wizard can no longer be claimed by a stranger.** It asks for a setup token, printed in the backend log while setup is not complete, or chosen with the optional `SETUP_TOKEN` in `.env`.

- **Password reset and invitation links are stored hashed.**

- **One password reset email per account every five minutes.**

- **An administrator can no longer reset their own two-factor authentication or password from the Admin Panel.**

- **Signing in with an email that has no account takes as long as a wrong password.**

- **Ten wrong passwords in an hour lock an account from every address, and the admins are told** in **Admin → Activity**. A new password opens the account at once.

- **The password you confirm when changing your password, your email address or deleting your account now has an attempt limit,** 10 wrong passwords per 15 minutes.

- **A sign-in waiting at the two-factor code step ends with the password that started it, and expires after five minutes.**

- **Sign-in and registration no longer answer with the server's own error text.**

- **A production instance refuses to start on a session secret that could be guessed:** an example value from the guides, or one shorter than 32 characters.

- **Everything an administrator does to someone's account is now written to Admin → Activity, with who did it.** See [The activity log](docs/USER_GUIDE.md#the-activity-log-admins).

- **The instance's default theme colours are checked before they are saved.**

- **An invitation can be sent again only to an account that has never signed in.**

- **Signing out now clears the lists the app had loaded for you.**

- **A failed two-factor code or setup wizard no longer leaves the code or the new password in the browser's console.**

- **On a lit map, a token carried out of a player's sight leaves their map at that point.**

- **Only someone who could delete a document can rewrite it, and only someone who could delete a global asset can take it out of the library.**

- **A GM's change to a player's token picture changes only the tokens in campaigns that GM runs.**

- **Horror d100 GM's Notes are now the GM's alone.**

- **Players' browsers are no longer told which doors are locked or where the lights that are off are.** See [What players' browsers receive](docs/GM_GUIDE.md#what-players-browsers-receive).

- **Pictures in a document or note load only from the asset library, and links open in a new tab.** See [Safety](docs/USER_GUIDE.md#safety).

- **A map picture uploaded from Create Map goes to your personal library unless you choose the campaign's.** Pictures already in the campaign's library stay there; to hide one, move it to **Personal** in the Asset Library. See [Adding Maps to Your Campaign](docs/GM_GUIDE.md#adding-maps-to-your-campaign).

- **A GM can have the instance send 20 invitation emails an hour, and the email's subject no longer quotes the campaign.**

- **The Invite Player dialog searches by name, and no longer lists everyone on the instance.** See [Inviting Players](docs/GM_GUIDE.md#inviting-players).

- **Display names no longer keep invisible characters.**

- **One account can publish up to 500 character templates, and the template list loads without every template's sheet.**

- **One account can have up to 1,000 characters, and the Characters page no longer loads every sheet at once.**

- **An upload's name, description and tags have limits:** 200 characters, 1,000, and 50 tags of 50 characters.

- **A new avatar deletes the old picture, and an avatar can be removed.**

- **Only an administrator can import the SRD creatures, and the import gives up on Open5e after 15 seconds.**

- **Refused dice rolls now count towards the dice roll limit.**

- **The development stack, `docker-compose.dev.yml`, now opens its ports to the computer it runs on and no one else.** See [Local Setup (With Docker)](docs/DEVELOPMENT.md#local-setup-with-docker).

- **The bundled nginx believes a visitor's address, and whether they used HTTPS, only from proxies you list** in the new optional `NGINX_TRUSTED_PROXIES`. See [Visitor addresses and sign-in limits](docs/DEPLOYMENT.md#visitor-addresses-and-sign-in-limits).

- **Every container now runs with Docker's `no-new-privileges` option, the container that serves the app's files is read-only, and neither bundled nginx names its version.**

- **The Nginx example for an install without Docker now gives the app page its Content-Security-Policy and Permissions-Policy.** The dashboard's backups need `pg_dump` on the machine the backend runs on.

- **Environment files in the `backend` folder are now kept out of its Docker image.**

- **The libraries the backend and the app are built on are updated to recent releases within the versions they already used, which fixes a security advisory in the image library.**

- **Two-factor codes are checked by a maintained library, and a code is accepted only as exactly six digits.** Authenticator apps already set up keep working.

- **A map's picture and spirit layer picture can only be map pictures from the asset library.**

- **The server reads a stored picture only once it has checked that the file is a PNG, JPEG, WebP or GIF image.** A map whose picture is another kind of file cannot be exported as `.uvtt`; choose a map picture for it in **Edit Map**.

- **Asking for a password reset now gives the same answer for every address even when the server has trouble saving the link.**

## [1.5.1] - 2026-10-10

### Upgrading from 1.5.0

The upgrade is the usual one. Back up first, as always (see [Database Backups](docs/DEPLOYMENT.md#database-backups)), then rebuild and restart:

```bash
git pull origin main
docker compose up -d --build
```

There is no database change, no new required setting and no manual step. Nothing you have stored is rewritten. All four containers are recreated, because `docker-compose.yml` now gives Docker's own log of each container a size limit. Your campaigns, uploads and backups are kept in a volume and in folders that the recreation does not touch, but Docker's old container logs are removed with the old containers.

If you have edited `nginx/nginx.conf`, for example to turn on HTTPS, or `docker-compose.yml`, `git pull` stops at it because this release changes both files. Set your edits aside and bring them back with `git stash`, `git pull origin main` and `git stash pop`, as described in [Updating after you've edited `docker-compose.yml`](docs/DEPLOYMENT.md#updating-after-youve-edited-docker-composeyml). If `git stash pop` reports a conflict in `nginx/nginx.conf`, keep your own lines, then compare your HTTPS block with the new commented-out one and add what it has that yours lacks:

- the two `set` lines after `server_name`, naming `$cozyvtt_backend` and `$cozyvtt_frontend`,
- `$cozyvtt_backend` in place of `http://backend:4000`, and `$cozyvtt_frontend` in place of `http://frontend:80`, in every `proxy_pass` line,
- the whole `location /api/campaigns/import` block.

The new `resolver` line near the top of the file covers both blocks.

If you use your own proxy instead of the bundled nginx, give `/api/campaigns/import` a body limit of at least 505 MB and 300 seconds to answer, as [Minimum proxy requirements](docs/DEPLOYMENT.md#minimum-proxy-requirements) describes, or larger campaign archives cannot be imported. There is one new setting, `CAMPAIGN_ARCHIVE_RATE_LIMIT`, and it is optional: leave it out and the default of 20 applies.

#### What you will notice

- **New limits, set far above what a table or a GM preparing a campaign does.** A map is 1 to 500 squares a side with up to 1,000 tokens, a stat block up to 64 KB, and each account may preview, import and export 20 campaign archives an hour; existing maps over these keep loading. Fog of war and explored areas are refused on a map of more than 250,000 squares.
- **Deleting something now asks first,** and shows where a picture or sound is still used.
- **A PDF is no longer accepted as a map picture.** PDF map pictures you already have are kept.
- **CozyVTT now accepts a Universal VTT file of up to 75 MB** with the default map limit. The bundled nginx still stops one over 55 MB unless you raise `NGINX_MAX_BODY_SIZE`; see [Upload Size Limits](docs/DEPLOYMENT.md#upload-size-limits).
- **5E skills and saving throws have a box for other bonuses.** Opening an existing sheet in the editor puts any difference there, so no total changes.
- **Edits lost before this release are not brought back by it.** A backup from before the loss is the only way back.

#### What to do afterwards, if it applies to you

- **If you set up a `logrotate` rule for `backend/logs`, remove it.** The backend now rotates its own log files, and the two would fight over them.
- **Log lines written before the upgrade still contain full email addresses.** New lines keep only the first letter and the domain. To remove the old lines, follow [Persistent Log Files](docs/DEPLOYMENT.md#persistent-log-files).

### Changed

- **Changes for scripts and integrations.** See [API changes in 1.5.1](docs/api-changes/1.5.1.md).

- **PDF files are no longer accepted as a map picture.** A map takes PNG, JPEG or WebP; PDFs still go in the Documents library, and a map already stored as a PDF is kept.

- **Deleting an asset that is still in use now shows where it is used before anything is removed.** The file goes only with **Delete anyway**, in the Asset Library, the Documents pages and the Admin Panel's Assets tab.

- **The Admin Panel asks before deleting a backup or changing someone's role.**

- **Deleting a custom creature, a token template or a token from the map now asks first.**

- **Dice rolls allow far more before the limit:** 200 a minute and 50 in any one second, where 30 a minute was reachable.

### Fixed

- **A Universal VTT import that is refused now says why.**

- **A Universal VTT import can no longer exhaust the server's memory.** One person runs one import at a time.

- **Exporting a map to a Universal VTT file is quick on large maps, and keeps more of the map.**

- **The proxy size advice now covers Universal VTT imports.** See [Upload Size Limits](docs/DEPLOYMENT.md#upload-size-limits).

- **Closing a document you are writing or editing no longer throws the text away without asking.**

- **The backend's log files say what went wrong.**

- **Log files no longer grow until the disk is full.** The backend keeps five 10 MB files of each of its two logs, and Docker five of 10 MB for each container, from the next `docker compose up -d`.

- **The backend keeps running when the database restarts.**

- **Audio tracks are served correctly from any point in the file.**

- **Stopping, restarting or upgrading the stack is quick and clean,** usually within a second.

- **Markdown documents opened from the Documents page are formatted.**

- **Typing in a token's stat block no longer saves, and resends the whole map to every player, on every keystroke.**

- **Dragging the ambient sound's volume slider no longer sends every step to the whole table.**

- **A chat cooldown longer than a minute now lasts its full length.**

- **The dice log keeps up with new rolls.**

- **Uploaded file names keep their double quotes.**

- **Exporting a large campaign no longer risks stopping the server, and works on slow connections.** An export over 500 MB, the most an import accepts, is refused with its size.

- **Campaign archives up to 500 MB can be imported through the bundled nginx.**

- **A large campaign import or backup restore on a slow connection is no longer cut off after five minutes.** It now has an hour.

- **The site no longer answers 502 after only the backend is recreated.**

- **The deployment guide's section on the API documentation is corrected.**

- **The GM Guide's map export and campaign import sections match the app.**

- **The Characters page shows a character as you last saved it.** ([#40](https://github.com/CheekyChinchilla/CozyVTT/issues/40))

- **Saving in the Character Editor no longer copies the whole sheet into the browser's console.**

- **Opening a 5E sheet's editor and cancelling leaves the sheet as it was.**

- **A 5E sheet with cantrips typed in counts as saved once you save it.**

- **What you type while a sheet is saving is kept.**

- **A save refused because the character changed keeps your edits.** ([#40](https://github.com/CheekyChinchilla/CozyVTT/issues/40)) The editor lists them under **This character has changed**, with **Save my changes** and **Keep editing**.

- **Edit Template keeps your sheet edits when a save fails.**

- **Saving a Flexible sheet keeps everything stored in it.**

- **A colour you pick for a 5E or Fantasy d20 sheet stays picked while you edit.**

- **Players can no longer see through a wall that has the same identifier as another.**

- **Editing one light through the API can no longer leave its dim radius smaller than its bright radius.**

- **A single wall can be set to a locked door through the API.**

- **Tokens always stand on whole squares, with all of them on the map.**

- **Wall, door, light and fog changes made at the same moment are all kept.**

- **Undoing a wall change after switching maps no longer puts the old map's walls on the new one.**

- **Typing in the chat box, or any other text box, no longer edits the map's walls.**

- **The GM's map tool panels keep one width.**

- **Walls, doors and lights can be drawn on a map opened over plain HTTP from another device.**

- **The GM's map shows doors players open, and the GM's next wall edit no longer closes them again.**

- **Handing over the GM seat no longer mixes up the spirit realm for the two people involved.**

- **Reconnecting brings back doors and lights changed while you were away.**

- **Switching a map's lighting or fog no longer brings back its old picture.**

- **Saving Edit Map no longer removes the map's spirit layer picture.**

- **5E features that share a name are all kept.** One already lost is only in a backup taken before.

- **Horror d100: Dodge keeps the points put into it.** A Dodge already reset has to be typed in again, or restored from a backup.

- **Editing a token template no longer deletes its hit points.** Hit points already lost have to be entered again in **Max HP**.

- **Fantasy d20 characters made from a built-in template keep their skill bonuses.** One saved with the lower numbers gets them back when next saved in the editor.

- **Typing a list into a character sheet works.**

- **5E: an older sheet's languages show under Languages.** A language already saved under Weapons has to be moved by hand.

- **5E: skills and saving throws can include bonuses the sheet cannot work out, and keep them.** A bonus an earlier save removed has to be typed in again, or restored from a backup.

- **Moving a character's older fields no longer deletes what it has not moved.** Run `migrate:sheet-fields` and check its report before saving such a character in the editor; content lost before the upgrade is only in a backup.

- **The character maintenance commands report problems properly,** and end with an error status when they fail.

- **A map name set through the API is limited to 200 characters, as everywhere else.**

- **An uploaded picture, sound file or document is recorded as what it really is.**

- **A campaign import that fails part-way no longer leaves a half-made campaign behind.**

- **Importing a campaign no longer loses whole maps, and says what it changed or left out,** under **Changed to fit** and **Left out**.

- **Imported creatures and templates can be placed on a map and edited.**

- **"Include audio assets" now puts your atmosphere's sound in a campaign export.** An archive exported before holds no sound; export it again.

- **An imported campaign's maps are listed in the order they were in.**

### Security

- **One player can no longer flood the chat, hit points, hit dice or token moves.** Each has a limit per player far above what a table sends; the GM's chat cooldown still works on top.

- **One account can no longer hold unlimited live connections, or rejoin a campaign in a loop.** An account may have 40 open at once.

- **The GM's live controls have limits too.**

- **A dice roll's character name and purpose are limited in length,** 200 and 300 characters.

- **Exploring a map no longer rewrites a player's whole memory of it several times a second.**

- **Signing in with the right password can no longer lock anyone out.** Only wrong answers count toward the limit of five in fifteen minutes from one address.

- **A damaged upload can no longer shut the server down or leave it stuck.**

- **A signed-in user can no longer fill the server's disk through its log.**

- **A malformed request is no longer logged with the text around the mistake.**

- **Log files no longer keep full email addresses,** only the first letter and the domain. See [Persistent Log Files](docs/DEPLOYMENT.md#persistent-log-files) to remove older lines.

- **A specially crafted email address could make the server stop responding for minutes.** An address over 254 characters is refused.

- **A specially crafted atmosphere setting could make the server stop responding for minutes.**

- **A specially crafted hit dice entry on a character sheet could freeze the browser of anyone who opened the sheet.**

- **Restoring a specially crafted backup from the Admin Panel could make the server stop responding.**

- **A very large map can no longer take the whole server down.** Maps are 1 to 500 squares a side, with a grid of 10 to 500 pixels and 1 to 100 feet a square; a larger older map still opens.

- **One map can no longer be grown until the server stalls.** A map holds up to 1,000 tokens and a stat block up to 64 KB; a map that has more keeps them.

- **A wall placed absurdly far away can no longer freeze the server.** Walls and lights may reach up to 500 grid squares past the map's edge.

- **A crafted campaign archive can no longer crash the server.** An archive listing more than 1,000 files is refused.

- **Campaign imports and exports are limited per person:** 20 previews, 20 imports and 20 exports an hour, one at a time, set with the optional `CAMPAIGN_ARCHIVE_RATE_LIMIT`. See [Campaign Import and Export Limits](docs/DEPLOYMENT.md#campaign-import-and-export-limits).

- **Campaign imports take only the files an upload would.**

## [1.5.0] - 2026-10-03

### Upgrading from 1.4.0

The upgrade is the usual one, but read the two lists below: a few things look different afterwards, and some instances need a step or two. Back up first, as always (see [Database Backups](docs/DEPLOYMENT.md#database-backups)), then rebuild and restart:

```bash
git pull origin main
docker compose up -d --build
```

The database is updated automatically on the first start. The update adds three settings to every map (fog on or off, Global Illumination, and remembering explored areas), set so that existing maps keep their fog and Global Illumination. Remembering explored areas starts on, so players' maps begin to keep ground they have seen, in grey. It adds one new, empty table for explored areas. It also lets two existing columns be empty (who made a dice roll, and who uploaded a file) so that a deleted account's rolls and uploads can stay. No existing row is changed or removed, and there is no manual data migration. No new setting is required.

If you have edited `nginx/nginx.conf`, for example to turn on HTTPS, `git pull` stops at it because this release changes that file too. Set your edits aside and bring them back with `git stash`, `git pull origin main` and `git stash pop`, as described in [Updating after you've edited `docker-compose.yml`](docs/DEPLOYMENT.md#updating-after-youve-edited-docker-composeyml). If `git stash pop` reports a conflict, keep your own lines, then compare your HTTPS block with the new commented-out one and add what it has that yours lacks:

- `proxy_request_buffering off;` in the `location /api/admin/backups/restore` block,
- the whole `location = /health` block,
- `$remote_addr` wherever the file sets `X-Forwarded-For`.

#### What you will notice

- **Fog of war now hides the map completely.** Players see solid black where nothing has been revealed; existing maps keep fog on, with the same areas revealed.
- **Existing lit maps keep line-of-sight lighting.** They get **Global Illumination** switched on, though unlit ground is now fully dark where it was nearly dark; turn it off in Edit Map or the Lights panel when you want lights and darkvision to matter.
- **A player or spectator with no token on a lit map sees nothing.** To let a spectator watch a lit map, turn dynamic lighting off for that map.
- **Players' maps remember explored areas,** in grey, on lit maps. It is on for existing maps.
- **A token belongs to whoever is set as its controller.** A character's token set to **Nobody (GM controls)**, or to someone else, gives its player no sight on a lit map and cannot be seen by them through fog; choose them in **Edit Token → Controlled By** if they should have it.
- **Character sheets drop fields their game system does not define,** the next time each sheet is saved. Fields written by sheets before 1.3.0 are moved to where the sheet reads them, and where that place already holds something, the older copy is dropped.

#### What to do afterwards, if it applies to you

- **Regenerate your MFA backup codes.** Existing backup codes stop working, because they are now stored like passwords. Sign in with your authenticator app and use **Profile & Settings → Security → Backup Codes → Regenerate**. The authenticator app keeps working.
- **Move old backups.** Backups now live in `backend/backups/`, outside the uploads folder. If you have backups in `backend/uploads/backups/`, move them once the upgraded stack has started; the dashboard lists only the new folder. On Docker both folders belong to the backend's user inside the container, so the move needs `sudo`. The `chmod` makes the moved backups readable by that user alone, like new ones:

  ```bash
  sudo sh -c 'mv backend/uploads/backups/*.zip backend/backups/ && chmod 600 backend/backups/*.zip'
  ```

  Without Docker, the folder is created the first time the Backups tab is opened. To move backups before that, run `mkdir -p backend/backups && chmod 700 backend/backups`, then the part in quotes above on its own, without `sudo sh -c`.
- **Check your database password.** A production instance now refuses to start while `DATABASE_PASSWORD` is still the placeholder from `.env.example`. If `docker compose logs backend` shows that message, change the password inside the database first, because the database only reads `POSTGRES_PASSWORD` when it is first created. Changing `.env` alone would lock the backend out. With the stack up (the database runs even while the backend refuses to start):

  ```bash
  NEW_PASSWORD=$(openssl rand -hex 24)
  docker compose exec database psql -U cozyvtt -d cozyvtt -c "ALTER USER cozyvtt WITH PASSWORD '$NEW_PASSWORD';"
  echo "$NEW_PASSWORD"
  ```

  Put the printed value in `.env` as `DATABASE_PASSWORD`, then run `docker compose up -d`. If you changed `DATABASE_USER` or `DATABASE_NAME`, use your own names in place of `cozyvtt` (the refusal message prints the command with your names filled in). See [Changing the database password](docs/DEPLOYMENT.md#changing-the-database-password).
- **Without Docker, make the database role own the database and its `public` schema.** Restoring a backup now recreates the `public` schema, which only its owner may do. Docker installs already have this. On a manual install, run these once, with your own names if you changed them (the second is needed on PostgreSQL 14, or on a database first created on 14, and is harmless on newer versions):

  ```bash
  sudo -u postgres psql -c "ALTER DATABASE cozyvtt OWNER TO cozyvtt;"
  sudo -u postgres psql -d cozyvtt -c "ALTER SCHEMA public OWNER TO cozyvtt;"
  ```

  Nothing else needs it until you restore a backup.

**Backups made from the Admin Dashboard on 1.4.0 could not be restored.** They were not damaged, and they restore on 1.5.0, including into a fresh 1.5.0 install. An install without Docker can keep backups somewhere else with the optional `BACKUP_DIR` setting.

### Added

- **Obscure a token's identity.** Right-click a token for **Obscure Identity**: players who do not control it see a grey shape called "Unknown creature", and nothing else about it reaches their browsers. See [Obscuring a Token's Identity](docs/GM_GUIDE.md#obscuring-a-tokens-identity).

- **Maps remember what each player has explored.** On a map with dynamic lighting, **Remember Explored Areas** in Edit Map turns it on for a map, and **Reset explored areas** in the Fog of War panel clears it. See [Explored Areas](docs/GM_GUIDE.md#explored-areas).

- **Tokens have darkvision,** set in grid squares in the Token Manager or Edit Token. See [Darkvision](docs/GM_GUIDE.md#darkvision).

- **Preview the map through a token,** or **All player tokens** for the whole party. See [Previewing the Player View](docs/GM_GUIDE.md#previewing-the-player-view).

- **The GM can delete the campaign's own documents** from the Campaign documents panel.

- **Fog of war can be turned on or off for each map,** at the top of the Fog of War panel or in Edit Map. See [Turning Fog On or Off](docs/GM_GUIDE.md#turning-fog-on-or-off).

- **Each vibe period can play its own music,** chosen in the period editor. Notes typed into the old audio box are dropped the next time the periods are saved.

### Changed

- **Tied initiative keeps the order combatants were added in.**

- **Dynamic lighting limits what players see.** A player sees what their tokens' darkvision reaches and what a light lights. **Global Illumination** keeps the older line-of-sight behaviour, and is on for maps made before this release. See [Enabling Dynamic Lighting](docs/GM_GUIDE.md#enabling-dynamic-lighting).

- **Preview Player View shows one chosen player's view.**

- **New maps start with fog of war off.**

- **The Creature Library and Token Templates buttons have their own icons,** a skull and a stamp.

- **Spectators can chat but can no longer roll dice.**

### Fixed

- **Deleting an account works.** The person's chat, rolls and uploads stay, no longer linked to anyone. A campaign they created with no other GM must be handed over or deleted first.

- **Display names are checked by the server,** 1 to 50 characters.

- **A new instance gets exactly one first administrator.**

- **Accepting an invitation brings only characters that can join that campaign.**

- **Character sheets store only the fields their game system defines.**

- **Saving a sheet no longer undoes hit point changes the GM made.**

- **A save refused over a bad value keeps your edits.**

- **An emptied text box no longer stops a sheet saving.**

- **5E characters made before 1.3.0 show their proficiencies and languages.**

- **A 5E character without spellcasting details can be saved.**

- **Fantasy d20 spells no longer stop a sheet saving.**

- **Fantasy d20 spell slots show how many are used.**

- **Fantasy d20 feat descriptions show on the read-only sheet.**

- **Horror d100 skills inside a group can be edited.**

- **Horror d100 possession notes keep their dashes.**

- **A short colour code such as `#fff` works as a sheet's header colour.**

- **Screen readers can reach the character sheet and its editor.**

- **The editor that opens over a character sheet asks "Discard Changes?" only when you have changed something.**

- **Escape no longer throws away edits in the sheet editor.**

- **The Characters page shows a sheet as it was last saved.**

- **Leaving a Flexible sheet with unsaved changes asks first.**

- **Being signed out no longer loses the changes in a character sheet editor.**

- **A character sheet editor with unsaved changes keeps you signed in.**

- **Fog of war hides the map from players.**

- **Players see lighting changes straight away.**

- **The screen and the server agree on what a player can see.**

- **Move to Map… includes maps made after the page loaded.**

- **The Map Library remembers which map the table is on.**

- **Wall and fog changes made through the API reach players' open maps at once.**

- **Revealed fog no longer looks lost after a refresh.**

- **A map with no picture says so:** "This map has no picture".

- **Light edges fade softly.**

- **Carrying a player's token no longer reveals the map to them.**

- **A token picked up and put back returns for everyone.**

- **The Token Templates list shows each template's picture.**

- **Any token can be hidden from the right-click menu.**

- **A token moved to another map keeps all its details.**

- **Moving several tokens between maps no longer loses or doubles any.**

- **A moved token keeps its initiative entry, and the table stays on its map.**

- **A player's token is the one they control, on screen as on the server.**

- **The page keeps its member list up to date as people join, leave or change role.**

- **Refused changes to a token now say why.**

- **Creatures and token templates with unrecognised values can be placed.**

- **The initiative tracker follows the token.**

- **Rolling or typing initiative works for a combatant on another map.**

- **Removing the last combatant ends the fight.**

- **A roll that finishes after the fight ends, or after its combatant is removed, no longer brings either back.**

- **A combatant whose token or map is deleted now leaves the order.**

- **Resuming a paused session keeps what the GM did during the break.**

- **Role changes take effect on open pages at once.**

- **Messages and rolls sent by others during a reconnect are no longer missed.**

- **A player no longer falls behind after a dropped connection.**

- **The connection badge shows Connected after the server closes and reopens a connection.**

- **A game table whose sign-in has ended goes to the sign-in page.**

- **Deleting a campaign removes everyone still on it from its live game.**

- **A brief database error while telling the table about a change no longer reports a saved change as failed.**

- **The vibe tracker says when it is off.**

- **The vibe period editor keeps its buttons on screen.**

- **Player Preview looks only through tokens the players would have.**

- **Player Preview hides the GM's light markers.** Leave the preview to move or edit a light.

- **Backups made from the Admin Dashboard restore again,** including backups made on 1.4.0 and backups from an older version into a newer one.

- **A restore checks the file first and keeps a copy of what it replaces.**

- **The command-line restore script no longer deletes your database before the backup has loaded.**

- **Long backups and restores no longer show as failed while still running.**

- **A backup appears in the list only once it is complete.**

- **Two backups made in the same second no longer overwrite each other.**

- **A backup that fails while being written no longer stops the backend.**

- **A backups folder the backend cannot use is reported by name.**

- **The restore script explains a full temporary folder.**

- **The message shown when the backup tools are missing names the right fix.**

- **Malformed requests from scripts get a message that says what is wrong.**

- **A map whose picture was deleted before the campaign was exported now imports without a picture.**

- **`SESSION_MAX_AGE`, `REMEMBER_ME_MAX_AGE` and `LOG_LEVEL` in `.env` now work on Docker.** Use `docker compose up -d` after changing `.env`; `docker compose restart` keeps the old settings.

- **The bundled web server forwards `/health` to the backend,** which answers 503 when the database is unreachable.

- **The deployment guide covers backups behind your own proxy.**

- **Above a PDF, the document reader now says "Not showing?" and links to open it in a new tab.**

- **Imported tokens and token templates are held to the same limits as ones placed by hand.**

- **Imported tokens whose picture was not in the archive import with no picture.**

- **The API's character validation check reports real problems.**

- **Guides and in-app text corrected.**

- **Developer documentation corrections.**

### Security

- **A profile picture can only point at that user's own uploaded avatar.**

- **A page on another address can no longer act as you.** A request that changes something, and a live game connection, must come from the address in `CORS_ORIGIN`.

- **MFA backup codes are harder to guess and stored like passwords.** Existing codes stop working; regenerate them.

- **A backup code works only once, even when two sign-ins use it at the same moment.**

- **An authenticator code works only once, and wrong codes are limited per account.**

- **Setting up MFA, turning it off and regenerating backup codes have attempt limits.**

- **Changing an email address through the API, or turning on MFA, needs your current password.**

- **Only the newest password-reset or invitation link works.**

- **The forgot-password page no longer gives away which addresses have accounts by how long it takes.**

- **Ending a sign-in closes its live game connections too.**

- **Deleting your own account signs it out on every device.**

- **An instance can no longer lose its last administrator.**

- **An account registered while admin approval is required cannot sign in before it is approved.**

- **Each sign-in starts a new session.**

- **One password rule everywhere: at least 12 characters, with an uppercase letter, a lowercase letter, a number and a special character.** Passwords already set are not affected.

- **Names and descriptions typed by users appear as plain text in emails.**

- **The Creature Library's homebrew count covers only your campaign.**

- **Saving someone else's character no longer reveals its game system.**

- **Maps the GM has not shown yet are private to the GM.** Players and spectators get only the campaign's current map, though art in the campaign's asset library stays visible to every member.

- **Players are not told about combatants on a map the table is not showing.**

- **A removed player's characters leave the campaign with them.**

- **A former member can no longer delete or move campaign assets they uploaded.**

- **Deleting a campaign hands its library to the uploaders and deletes the campaign in one step.**

- **Only the GM can add assets to a campaign's library, by uploading or by moving.** Players may still add token art.

- **A picture can only be used by someone allowed to read it.**

- **Exports include only files the person exporting may open.**

- **The creature and token template libraries can be read only by the GM.**

- **The campaign overview no longer shows players a map's spirit-layer image address.**

- **Campaign settings are checked before they are saved.**

- **Only the GM's chat messages are shown as GM messages.**

- **A live connection is only ever in one campaign.**

- **Repeated requests can no longer slow the server down.**

- **Players are sent only what they may see of a token.** A creature with its HP bar off no longer looks downed to players at zero hit points.

- **The initiative tracker no longer shows players exact hit points or hidden creatures.**

- **An obscured token no longer reveals its controller, kind, facing or stored initiative to other players.**

- **Rolling initiative for a hidden creature is no longer announced to every player.**

- **Token moves reach only the players who would be sent the token.**

- **Revealing a token from the Spirit Layer panel no longer sends players its notes and position.**

- **Every token field is checked before it is stored, and a token can be bound only to a character in its own campaign.**

- **A spectator never controls a token and cannot change a character.**

- **A spectator cannot move or edit a token through the API, and only the GM can resize a token.**

- **A player opening or closing a door can only change whether it is open.**

- **Pausing or ending a session stops players moving tokens on the server as well as in the browser.**

- **Branding image paths containing a backslash or a control character are refused.**

- **A character sheet's header colour is used only if it is a preset or a `#RRGGBB` colour.**

- **Atmosphere filters and the spirit realm's custom colour are checked before use.**

- **A crafted backup file can no longer run shell commands in the backend container.** A backup is still SQL the database runs with full rights, so restore only backups made on an instance you trust.

- **Backups no longer contain sign-in sessions, and a restore signs everyone out.** After the command-line restore script, restart the backend.

- **Backups are readable only by the backend's user.** On Docker, copying a dashboard backup off the server by hand needs `sudo`.

- **The database password no longer shows in the server's process list during a backup or restore.**

- **Backups are kept outside the uploads folder,** in `backend/backups/`.

- **A production instance refuses to start with the placeholder database password.** See [Changing the database password](docs/DEPLOYMENT.md#changing-the-database-password).

- **The bundled nginx no longer saves a huge upload to the restore address from anyone who sends one.**

- **Behind a Cloudflare Tunnel or another proxy, one person's wrong passwords no longer lock everyone out.** See [Visitor addresses and sign-in limits](docs/DEPLOYMENT.md#visitor-addresses-and-sign-in-limits).

- **Dependencies updated for published advisories.** The unused OpenAI client library is removed.

## [1.4.0] - 2026-09-14

### Upgrading from 1.3.0

Nothing to do beyond the usual upgrade, and nothing you have is changed or removed. The upgrade adds two new, empty database tables (one for saved dice macros, one for documents shared with a campaign); they are created automatically on the first startup after you pull, and no existing table is touched. Back up first as always (see [Database Backups](docs/DEPLOYMENT.md#database-backups)), then rebuild and restart:

```bash
git pull origin main
docker compose up -d --build
```

**One new optional setting.** `MAX_DOCUMENT_SIZE_MB` sets the largest document a GM can upload and defaults to **50 MB** if you do not set it, so you can ignore it unless you want a different limit. It lives beside the other size limits under **Admin → Settings → Upload Size Limits**. Rulebooks are large, so if you raise it, raise `NGINX_MAX_BODY_SIZE` to match, or the bundled proxy will reject the upload before it reaches CozyVTT.

There is no manual data migration for this release.

### Added

- **Walls can be selected and moved.** Click, Shift-click, drag a box or press Ctrl+A, then drag or nudge with the arrow keys. This is also the fix when a map's walls do not sit on its artwork. See [Selecting and Moving Walls](docs/GM_GUIDE.md#selecting-and-moving-walls).

- **Rulebooks and handouts, readable inside CozyVTT.** ([#39](https://github.com/CheekyChinchilla/CozyVTT/issues/39)) A **Documents** section on the dashboard holds PDF, plain text and Markdown documents, uploaded or written in CozyVTT, and a GM shares them with a campaign. Adds a `documents/` folder under your uploads directory. See [Documents](docs/USER_GUIDE.md#documents).

- **Save the rolls you keep retyping.** ([#47](https://github.com/CheekyChinchilla/CozyVTT/issues/47)) **Saved**, beneath the dice buttons, keeps up to fifty named rolls per campaign, seen by you alone. See [Rolling Dice](docs/USER_GUIDE.md#rolling-dice).

- **The GM can hand the game to someone else.** ([#33](https://github.com/CheekyChinchilla/CozyVTT/issues/33)) The **crown** in **Campaign Settings → Members** moves the GM seat, live. The campaign's owner keeps **Owner Settings** to delete it or take the seat back. See [Handing the game to someone else](docs/GM_GUIDE.md#handing-the-game-to-someone-else).

- **Hit dice can be spent from the sheet and the roll menu.** ([#43](https://github.com/CheekyChinchilla/CozyVTT/issues/43)) A click rolls one die plus Constitution and counts it off; apply the healing with the roster's **+**. See [Spending a hit die on a short rest (5E)](docs/PLAYER_GUIDE.md#spending-a-hit-die-on-a-short-rest-5e).

- **A roll of your own, from your own token.** **Custom Roll** sits at the foot of your character's roll menu, filed under your character.

### Fixed

- **Updated the image library that makes map and token previews,** which had known flaws in reading GIF images.

- **Only the person who controls a token can drag it.**

- **Removing someone from a campaign now takes effect straight away.**

- **Changing your password now signs out your other devices,** and so does turning off two-factor authentication.

- **Taking away someone's access now takes effect at once.**

- **Homebrew creatures stay in the campaign they were made for.**

- **A failed restore no longer empties your database.** A restore is all or nothing.

- **An uploaded map or token image can no longer be served as a web page or a script.**

- **The map tool panels start out of the way,** folded.

- **Folding a tool panel away puts its tool down.**

- **An imported map is no longer pitch black for your players.** Lighting comes on only when the file has lights.

- **Maps imported from a UVTT get the same checks, and a preview, as any other upload.**

- **Maps exported as part of a bigger map now line up.**

- **Furniture can block sight now, if you want it to.** The import asks whether to bring in furniture walls.

- **A map too big to edit is now refused when you import it,** past 5000 wall segments.

- **Coloured lights from a UVTT keep their colour.**

- **A Universal VTT whose walls reach outside its own picture now says so before importing.** ([#59](https://github.com/CheekyChinchilla/CozyVTT/issues/59))

- **Instance branding images must live on your own instance.** If you set a link to another site, replace it with your own file.

- **The app now tells your browser what it is allowed to do.** A reverse proxy of your own must pass response headers through, and over HTTPS one more header can be turned on by hand, commented in `nginx/nginx.conf`. See [Minimum proxy requirements](docs/DEPLOYMENT.md#minimum-proxy-requirements).

- **An asset's scope is spelled out everywhere it appears.**

- **The atmosphere track list only offers tracks that will actually play.**

- **Atmosphere audio from the GM's own library now plays for the whole table.**

- **An uploaded audio file can no longer be served as a web page.**

- **Downloading an asset follows the same rules as viewing it.**

- **Tables and single line breaks in Markdown.**

- **Notes and documents no longer load pictures from other websites.** Upload a picture to your asset library and link to it there.

- **An upload has to look like what it claims to be.**

- **Clearing the dice history now follows who is running the game.**

- **Two settings CozyVTT offered but ignored,** `VITE_API_URL` and `VITE_SOCKET_URL`, are read from `.env`. Leave them blank unless the backend answers at another address.

- **Dice rolls live in the Dice panel, and always have.** The guides now say so, and rolls no longer write a hidden copy into the chat log.

- **Chat history goes all the way back again.** ([#44](https://github.com/CheekyChinchilla/CozyVTT/issues/44))

- **A roll now says who it is for, not just who pressed the button,** with **(GM rolled)** beside a roll the GM made for someone.

- **Only you and your GM can roll your character's dice.** ([#42](https://github.com/CheekyChinchilla/CozyVTT/issues/42)) Others can still read your sheet.

- **The backup script runs on Linux and macOS.**

- **CozyVTT declares its licence correctly,** AGPL-3.0-only.

## [1.3.0] - 2026-09-04

### Upgrading from 1.2.2

`docker compose up -d --build`. No configuration changes.

This release adds one new table, for the personal notes feature. The backend container applies it on start; you don't run anything by hand. It is purely additive: no existing table or row is altered, so campaigns, characters, maps and history all carry over untouched. If the migration fails, the backend refuses to start, so it never serves a half-updated database.

As with any release that migrates, take a database dump first, since migrations here are forward-only:

```bash
./backend/scripts/backup.sh
```

**Fantasy d20 tables have one command to run afterwards.** The starter templates used to fill in fields the sheet never read, and this moves that content to where it is displayed:

```bash
docker compose exec backend npm run migrate:sheet-fields
```

Add `-- --dry-run` first if you would like to see what it would change. 5E sheets need nothing; they are read correctly as they are.

**One change worth telling your players about.** Dynamic lighting now requires line of sight: a lit room is only visible to someone who can actually see into it. If your maps relied on a light revealing a room to the whole table, those rooms will now stay dark until a character can see them.

### Added

- **Notes of your own, in a new Notes tab.** Up to two hundred Markdown notes per campaign, saved as you type and private to you, the GM included. See [Your Own Notes](docs/USER_GUIDE.md#your-own-notes).

- **You can add skills of your own to a 5E sheet,** under **Your Own Skills**, for tool proficiencies or homebrew skills. See [Skills the sheet doesn't have (5E)](docs/PLAYER_GUIDE.md#skills-the-sheet-doesnt-have-5e).

- **The notes your GM writes at the end of a session are finally readable,** in **Past Sessions** on the **Session** tab, for the whole campaign. Notes written before this release appear too, so a GM who used the box as a private reminder should read them first; the pencil on each entry edits or clears it. See [Editing or clearing a past session's notes](docs/GM_GUIDE.md#editing-or-clearing-a-past-sessions-notes).

- **The Horror d100 sheet can record what the rules ask a character to track:** conditions, the lore skill and spells, appearance, and GM's Notes.

- **A weapon you add yourself can carry properties,** the eleven from the rules or your own.

- **A weapon can have more than one damage roll,** each rollable on its own. See [Weapons that do more than one thing](docs/PLAYER_GUIDE.md#weapons-that-do-more-than-one-thing).

- **A feature or trait can carry its description.**

### Changed

- **The dice panel reads like a conversation,** a running list with the newest at the bottom.

- **The token details panel is bigger and properly laid out,** with the token's picture, HP, conditions and initiative.

- **Exhaustion is tracked properly, in its six levels.**

- **Spell save DC and spell attack are worked out for you,** each with an **Other bonus** box. Numbers you had typed are kept as that bonus.

- **A misleading promise about secret rolls has been corrected.** The box reads **"hidden from other players"**: the GM has always seen secret rolls.

- **The roster's "Reassign to Player" menu entry is gone.** It never did anything.

- **Internal: the codebase is strictly typed again.** Nothing about how CozyVTT behaves changes.

- **Three unnecessary packages removed from the backend install.**

### Fixed

- **Signing in successfully no longer counts towards the lockout.** Five wrong answers in fifteen minutes still lock an address; creating accounts is limited to ten an hour per address.

- **Players can see the map and the token art again.** A picture a campaign uses can be seen by everyone in that campaign.

- **Character sheets now show the features and proficiencies they were built with.** Fantasy d20 characters need the one command in the upgrade notes.

- **Fantasy d20 sheets show the right Armor Class, Class DC and Initiative.**

- **Your character keeps the name you gave it.**

- **Characters no longer claim to be wizards.**

- **A Fantasy d20 sheet no longer breaks when a strike has no proficiency recorded.**

- **The Fantasy d20 sheet shows everything it lets you record,** with deity and alignment added.

- **A Fantasy d20 character with a ritual can be saved again.**

- **Adding a feature to a sheet works, and a deleted one stays deleted.**

- **A 5E sheet with an empty Hit Dice total opens again.**

- **Your 5E languages stay where you put them.**

- **Hit points changed on a character sheet show up straight away.**

- **A character created for a campaign now actually appears in it.**

- **The GM can put any player's character on the map,** by dragging from the roster or with **Add to Map**.

- **Your own secret rolls stay in your list,** with a **Secret** button to hide them.

- **The roll picker now offers the rolls a Fantasy d20 or Horror d100 character actually has.**

- **Pointing at the dark no longer tells you what is standing in it.**

- **You cannot lose your own token underneath someone else's.** Creatures no longer share a square, and a creature at zero hit points is drawn faded and can be stood on; the GM may still stack tokens. See [Two creatures can't stand in the same square](docs/PLAYER_GUIDE.md#two-creatures-cant-stand-in-the-same-square).

- **Messages from the map are readable again.**

- **A token added to the initiative tracker starts with no initiative.**

- **A GM can now mark an NPC with any of the fifteen 5E conditions.**

- **The setup wizard now keeps the settings it asks you for.**

- **Finishing setup takes you to your dashboard, signed in.**

- **Uploaded files are filed by what they are.** Files you already have stay where they are.

- **A lit room behind a wall is no longer visible, or readable, through the wall.** ([#29](https://github.com/CheekyChinchilla/CozyVTT/issues/29)) You see something when you have line of sight to it and it is lit.

- **A character's new picture reaches its token again.**

- **One unreadable dice roll no longer takes down the whole campaign screen.**

- **The backup and restore scripts work on a Docker install.**

- **A large save no longer fails with an unexplained error.** The request limit is 1 MB.

- **The SRD attribution now says the right thing.** CozyVTT uses the System Reference Document 5.1 under Creative Commons Attribution 4.0, and the files are renamed `SRD_ATTRIBUTION.md` and `SRD_LICENSE.txt`.

- **The rest of the documentation has been checked against the code.**

- **The WebSocket protocol is documented in one place, and the event list can no longer fall behind.**

- **Twelve endpoints that no longer exist have been removed from `docs/API_REFERENCE.md`.**

- **The backend route reference is accurate again, and is no longer described as a public API.**

### Security

- **A token's hit points, size, conditions and stat block are now checked before they are stored.**

## [1.2.2] - 2026-08-27

### Upgrading from 1.2.1

`docker compose up -d --build`. No configuration changes.

This release adds one nullable column, which the backend container applies on start; you don't run anything by hand. It is purely additive and touches no existing row: campaigns simply start with no "history cleared" timestamp, which means every roll you have already made stays visible. If the migration fails, the backend refuses to start, so it never serves a half-updated database.

As with any release that migrates, take a database dump first, since migrations here are forward-only:

```bash
./backend/scripts/backup.sh
```

### Added

- **Campaign invitation emails are now opt-in.** The invite dialog has **Also email them an invitation**, unticked to start; the invitation shows on the player's dashboard either way.

### Changed

- **Clicking a character in your gallery opens it for reading, not for editing,** with **Edit** on the sheet.

- **Players joining and leaving no longer post to chat.** A green or grey dot beside each name in the **Campaign Roster** shows who is in the session. A GM can clear old notices with the eraser button on the chat panel.

### Fixed

- **The Roll button no longer sticks on "Rolling…",** and chat, the roster, the map and the initiative tracker keep working after a dropped connection.

- **A character's name now appears on its sheet,** and **Player Name** is filled in from the owner's display name. Characters created before this release are not changed.

- **Number fields on character sheets can be cleared and retyped.**

- **Changing a character's token image updates the map,** without changing a token's name.

- **Roll history survives a refresh.** ([#25](https://github.com/CheekyChinchilla/CozyVTT/issues/25)) Secret rolls stay secret; rolls made while the session is paused stay in the browser.

- **Clearing roll history now sticks.** The rolls themselves are kept.

- **Leaving the character editor asks before discarding your work, and only then.**

- **Invitation links now open the "choose a password" screen instead of the sign-in page.** ([#22](https://github.com/CheekyChinchilla/CozyVTT/issues/22))

- **The character sheet no longer shows two Save buttons.** ([#23](https://github.com/CheekyChinchilla/CozyVTT/issues/23))

- **Save and Cancel no longer sit on top of Experience Points and the colour picker.** ([#23](https://github.com/CheekyChinchilla/CozyVTT/issues/23))

- **The character sheet viewer no longer shows two Edit buttons.**

- **The close button on the character sheet window is back on the window.**

- **Players can roll their own initiative,** from their row in the tracker or **Roll Initiative** on their token, once the GM has added them and until combat starts. See [Rolling Your Own Initiative](docs/PLAYER_GUIDE.md#rolling-your-own-initiative).

- **Token conditions are readable on the map.** ([#27](https://github.com/CheekyChinchilla/CozyVTT/issues/27)) Each shows as a two-letter badge, and hovering a token names its conditions in full.

- **Initiative rolls now follow each game system's rules.** 5E adds Dexterity and an **Initiative other bonus**, Fantasy d20 the stat its **Uses:** names, and Horror d100 sets DEX order with no roll. 5E characters made before keep the total they had.

- **Passive Perception is right on a 5E sheet, expertise included.** ([#26](https://github.com/CheekyChinchilla/CozyVTT/issues/26)) An **Other bonus** box takes a feat's bonus and the like.

- **Renaming a character updates it everywhere.**

- **Horror d100 characteristics are in the same order whether you are reading or editing.**

- **The token right-click menu is only as wide as it needs to be, and no longer lists "Roll…" twice.**

## [1.2.1] - 2026-08-23

### Upgrading from 1.2.0

`docker compose up -d --build`. No configuration changes.

This release adds a database table, which the backend container applies on start; you don't run anything by hand. If the migration fails, the backend refuses to start, so a broken upgrade cannot go unnoticed.

The change is additive and touches no existing data: one new table nothing previously read, and one new permission column that defaults to off. **Nobody gains the template editor permission on upgrade**: an admin grants it per user. Your characters, campaigns, maps and creatures are untouched.

As with any release that migrates, take a database dump first. Migrations here are forward-only, so rolling back to 1.2.0 means restoring one:

```bash
./backend/scripts/backup.sh
```

### Added

- **Character templates, shareable starter sheets.** Publish one from the **Character Templates** page, from a sheet with **Save as Template**, while creating a character, or by importing a character JSON; copying one makes a character of your own. A per-user **template editor** permission, granted in the Admin Panel, lets someone edit anyone's. See [Character Templates](docs/USER_GUIDE.md#character-templates).

- **Alt+click places an area template freely,** off the grid.

### Fixed

- **A global asset manager can delete their own global assets again.**

- **Cone and line templates now sweep around the square you pin them on.**

- **Esc now closes the area template tool,** first dropping the placement, then putting the tool away.

- **A token with no image no longer shows a heart icon.**

## [1.2.0] - 2026-08-22

### Upgrading from 1.1.2

`docker compose up -d --build` is all that is required: **no database migration, and no configuration changes.** Creature stat blocks are stored as JSON and every new field is optional, so existing creatures, tokens, token templates and campaign archives load unchanged.

Your existing creatures keep their exact numbers. CozyVTT works backwards from each stored bonus to show the right proficiency checkboxes, so an SRD Goblin opens already showing Stealth as expertise at its printed +6 without anything being rewritten.

One optional follow-up:

- **Record proficiency on your seeded SRD creatures.** The editor infers it on the fly regardless, so this is a tidiness step, not a fix. It writes the structure into the stored stat blocks so it doesn't have to be re-derived each time:

  ```bash
  # See what would change without writing anything
  docker compose exec backend node dist/scripts/backfillCreatureProficiency.js --dry-run

  # Apply it
  docker compose exec backend node dist/scripts/backfillCreatureProficiency.js
  ```

  It only touches creatures with `source: 'srd'` (**your custom creatures are never read or written**) and it never changes a printed bonus, only records the reasoning behind it. Safe to run more than once; a second run reports everything as already done. Add `--verbose` for a per-creature breakdown. On a full SRD library expect roughly 212 of 322 creatures updated, with a handful of entries left as overrides where the published stat block doesn't follow the CR proficiency table (the Night Hag is one).

### Added

- **Ping a location on the map with Tab.** A dot with rings, in your colour and labelled with your name, shows to everyone for about a second and a half. See [Pointing at the Map](docs/PLAYER_GUIDE.md#pointing-at-the-map).

- **The acting combatant's token is highlighted on the map** with a pulsing gold ring, never shown for a creature players cannot see.

- **Hovering an initiative row highlights that token on the map, and the other way round.**

- **Creature saving throws and skills are worked out for you** from proficiency, ability scores and Challenge Rating, with overrides for homebrew. Existing creatures keep their exact numbers. See [Saving Throws and Skills](docs/GM_GUIDE.md#saving-throws-and-skills).

### Changed

- **Creature rolls now depend on your game system.** Horror d100 and a fourth game system offer **Custom Roll** only.

- **Fantasy d20 creatures use the system's own structure:** Fortitude, Reflex and Will, a Level, and attribute modifiers, entered as printed.

- **The Creature Library now shows your campaign's game system by default,** with **All game systems** in Filters, and the seeding button reads **Import 5E SRD**.

- **Challenge Rating is chosen from a list.**

- **Fog of war is now a box selection instead of a brush,** snapped to whole squares. The brush and its size slider are gone; revealed areas carry over. See [Revealing and Hiding](docs/GM_GUIDE.md#revealing-and-hiding).

### Fixed

- **Editing a creature no longer deletes its saving throws and skills,** XP or notes.

- **A creature can no longer be given an impossible saving throw.**

- **Negative bonuses no longer display as `+-1`,** and multi-word skills read as "Sleight of Hand".

- **Editing one creature straight after another no longer carries the first one's data across.**

- **AoE templates now line up with the grid.**

- **Creature token images can be chosen from the asset library, not just uploaded.**

- **Creature token images were broken even when uploaded.**

- **Changing a token's image updates the map immediately for everyone.**

- **The NPC Quick Editor's close button is no longer pushed off the panel edge.**

- **The initiative tracker no longer freezes after a WebSocket reconnect.**

- **The documentation covers creatures, character templates, the ruler and the AoE Shape tool, and the asset deletion rules,** and several guide sections were corrected to match the app.

## [1.1.2] - 2026-08-21

A readability and account-management release: text is legible on every theme, admins can invite users by email instead of handing out passwords, and the external reverse proxy documentation now describes a setup that works.

### Upgrading from 1.1.1

```bash
git pull
docker compose up -d --build
```

No database migration, no configuration changes. Verified by upgrading a 1.1.1 instance in place: existing accounts sign in with their original passwords and are **not** forced to reset, campaigns, characters and uploaded files are untouched, and saved theme choices, custom colours included, carry over exactly.

Two changes are visible immediately and are intentional:

- Muted and accent-coloured text shifts slightly (darker on light themes, lighter on dark ones): that text was below the readable minimum on most themes
- Error, success and warning panels now tint with your theme instead of always being pale pink or green

If your instance has SMTP configured, **Admin → Users** gains an **Invite User** button; if it doesn't, Create User behaves exactly as before.

### Added

- **Invite users by email.** With SMTP configured, **Admin → Users → Invite User** sends a link valid for 7 days, and the person chooses their own password. **Invite** on a user who has never signed in sends a fresh one.

### Changed

- **Custom theme colours are checked for readability,** with each key pair's contrast shown and anything under 4.5:1 flagged.

- **The temporary password from Create User is shown only when it cannot be emailed.**

- **Password requirement checklists are defined once,** so they match what the server enforces.

### Fixed

- **Text is now readable on every theme,** at 4.5:1 or better everywhere.

- **Screens now follow your theme,** where panels, badges and stat blocks used fixed colours.

- **Stat blocks are readable on the dark themes.**

- **The Fantasy d20 and Horror d100 stat block accents render.**

- **Faint labels on character sheets and the GM's map panels are readable.**

- **Admin-issued temporary passwords now stop working once used.** Until it is replaced, the account can only change its password.

- **Resetting a user's password from the admin panel signs out their existing sessions.**

- **The external reverse proxy instructions describe a setup that works,** with a new Cloudflare Tunnel section, a troubleshooting section and a `docker-compose.override.example.yml` for your own changes. See [Using an External Reverse Proxy](docs/DEPLOYMENT.md#using-an-external-reverse-proxy).

- **The health check instructions work,** using `docker compose exec`.

- **`docker-compose.yml`'s header lists what running without the bundled nginx needs.**

## [1.1.1] - 2026-08-17

A bug-fix release for two settings that looked configurable but weren't: upload size limits set in `.env`, and a creature's HP Max.

### Upgrading from 1.1.0

`docker compose up -d --build` is all that is required: no migration, no configuration changes.

Two optional follow-ups:
- To give SRD monsters their hit points, open a campaign's creature library and click **Seed SRD**. It backfills HP onto the SRD creatures already in your library and leaves custom creatures alone.
- If you raise a `MAX_*_SIZE_MB` above about 50 MB, also raise `NGINX_MAX_BODY_SIZE` (bundled Nginx) or your own proxy's body limit; the backend logs a warning at startup telling you the value it needs.

### Added

- **`NGINX_MAX_BODY_SIZE`** sets the bundled Nginx request body cap, `55M` by default, without editing `nginx/nginx.conf`. See [Upload Size Limits](docs/DEPLOYMENT.md#upload-size-limits).

- **A public endpoint returns the server's upload limits,** so a change takes effect on restart without rebuilding the frontend.

### Changed

- **Default upload limits in code match the documented ones,** 50 MB for maps and 20 MB for audio.

- **The bundled Nginx reads its body size from `NGINX_MAX_BODY_SIZE`,** and `nginx/nginx.conf` is mounted as a template.

- **The backend logs its upload limits at startup,** and warns when they pass the proxy's cap, including Cloudflare's 100 MB.

- **The upload dialog shows the largest size for the asset type,** and the admin panel the body limit your proxy needs.

### Fixed

- **Creature HP Max now saves,** and a creature is placed with its own hit points.

- **SRD monsters now carry their real hit points.** Re-running **Seed SRD** fills them in for creatures already imported.

- **Upload size limits set in `.env` are now applied:** `MAX_MAP_SIZE_MB`, `MAX_TOKEN_SIZE_MB`, `MAX_AUDIO_SIZE_MB` and `MAX_AVATAR_SIZE_MB`.

- **An oversize upload names the asset type and its real limit.**

- **Files dropped onto the upload dialog are checked against the type selected.**

- **Avatars are checked against the server's avatar limit after cropping.**

## [1.1.0] - 2026-07-12

A modernisation release: faster real-time play, a resizable session workspace, a shared component layer, a hardened backend, and accessibility and polish throughout, with no breaking changes for existing installs.

### Changed

- **The map draws on three stacked canvases,** so dragging a token repaints only the tokens.

- **Lit maps with many walls stay smooth,** since moving one token or light works out only that source again.

- **Spirit-layer and lighting updates no longer do more database work for each player at the table.**

- **Opening a campaign loads only what it shows,** so large campaigns open quickly.

- **Token moves no longer redraw the whole campaign page,** and the Dashboard, Characters and Asset Library keep what they have loaded.

- **Pictures are cached by the browser,** and the default logo and mascot shrink from 1.4 MB to 64 KB.

- **The session screen is a resizable workspace.** Drag the dividers to resize the three columns, or collapse the side ones; the layout is remembered per browser.

- **Chat, Dice, Initiative and Session are full-height tabs,** with an unread badge on Chat.

- **The GM's header buttons are grouped icon buttons** with tooltips.

- **Buttons and dialogs share one look,** and follow the theme throughout.

- **The browser tab and home screen have a proper icon.**

- **Animation respects the system's reduce motion setting.**

- **The backend is reorganised and better tested,** with structured logs in `backend/logs/error.log`. Nothing changes for an install.

### Fixed

- **The setup wizard appears on a brand-new install.**

- **Completing the setup wizard reliably marks the instance as configured.**

- **Session status updates live for players.**

- **Uploading a token image from a character sheet inside a campaign saves.**

- **Ending combat and restoring a backup ask in the app's own dialog.**

- **A connection that has not joined the campaign can no longer change hit points.**

### Security

- **Dependencies updated to clear every known advisory in shipped code.**

- **A backup restore checks the archive before unpacking it,** against files written outside the restore folder and archives that unpack to far more than their size.

- **One connection can no longer flood the map with token moves or wall and light edits.**

## [1.0.0] - 2026-05-17

Initial public release.

### Added

- **A self-hosted tabletop for several campaigns at once,** each run by its own GM, with Admin, GM and Player roles, a setup wizard, an admin dashboard with backups, and registration with optional admin approval.

- **16 colour themes, a custom theme builder and 8 open-licence fonts,** chosen per user, with the admin's choice as the default and on the sign-in page. Branding images are replaced in `frontend/public/`.

- **Sign-in with email and password, two-factor authentication with backup codes,** Remember me for 30 days, password reset by email or a temporary password from an admin, request limits, and file checks on every upload.

- **Character sheets for 5E, Fantasy d20 and Horror d100,** and a Flexible sheet for any other system.

- **Campaigns and sessions:** invitations, the roster, starting, pausing and ending a session, session notes, and campaign export and import.

- **The map:** a grid, tokens moved live for everyone, players, NPCs and objects with hit points, conditions and stat blocks, the spirit layer and fog of war.

- **Walls and dynamic lighting:** six wall tools, doors and windows, snapping, undo and redo, light sources with bright and dim radii, and a preview of the player view.

- **The Creature Library** of SRD creatures, with custom and duplicated creatures, **Token Templates**, and rolls from a creature's stat block.

- **The Asset Library,** with Global, Campaign and personal files and upload limits per type.

- **Atmosphere:** the vibe tracker, six atmosphere effects (rain, mist, leaves, sparkles, snow and wind), spirit layer styles and ambient audio.

- **Chat, a dice roller with secret rolls, and an initiative tracker.**

- **Docker Compose deployment** with an internal network, a development stack, structured logs, a `/health` check, configurable ports, and support for a reverse proxy of your own.

Known limitations at release: assets could not be moved between scopes, the global asset manager permission had no admin control, branding had no upload screen, a campaign could not be imported without its tokens, there was no built-in log rotation, the sheet of a fourth game system was unfinished, and accessibility had not been audited.
