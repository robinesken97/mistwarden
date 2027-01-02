# Changelog

All notable changes to Mistwarden are documented in this file. Mistwarden is based on [CozyVTT](https://github.com/CheekyChinchilla/CozyVTT) 1.7.0 by CheekyChinchilla (AGPL-3.0).

## Unreleased

### Added

- The character creator's **Abilities** step starts with Point Buy, shows each ability's modifier large, and says how the chosen way works, which ability matters most to your class and why, and why a step up is not possible. **Suggest** places the scores for your class and can be undone. Press an ability's name to read what each of the six does.
- The character creator's **Spells** step (5E, 2014 rules) is the class's own list: every spell by level with where it comes from, each opens its text, the circle chooses it and takes it back. A cleric, druid or paladin prepares from the whole list, a wizard says what is in the book and what is prepared, the others what they know. What a domain always prepares stands first in its level. The step says what to choose and how much is left, suggests a beginner's choice, and too many spells or one of another list are said at once, never refused. A class without spells yet has no such step and says when they come. A spell the DM hides is not on the list. At the table a cast of a listed spell that is not on the sheet goes through as before, and the player and the DM are told that it is not prepared.
- A finished cleric, druid or paladin (5E, 2014 rules) prepares from the class's whole list too: the sheet's **Spells** tab shows what is prepared, and **All Cleric spells** opens every spell by level with its text and where it comes from. A circle prepares it and takes it back, and too many is a note with its reason, never a stop. The same list stands in the level-up, which marks what the sheet has already, says what the level brings and keeps what a feature gives apart, and in the change of class. What a cleric, druid or paladin chooses at a level-up is prepared. In every library picker that takes several, a second press on a chosen spell or item takes it back.
- The character creator's **Spells** step (5E, 2014 rules) is the class's own list: every spell by level with where it comes from, each opens its text, the circle chooses it and takes it back. A cleric, druid or paladin prepares from the whole list, a wizard says what is in the book and what is prepared, the others what they know. What a domain always prepares stands first in its level. The step says what to choose and how much is left, suggests a beginner's choice, and too many spells or one of another list are said at once, never refused. A class without spells yet has no such step and says when they come. A spell the DM hides is not on the list. At the table a listed spell that is not on the sheet can be cast or readied all the same, and the player and the DM are told that it is not prepared.
- The Item Library has the SRD's adventuring gear, equipment packs and tools, 140 entries with their prices and weights, from a torch to thieves' tools. On a server that has its library already, an administrator presses **Update SRD items** once in **Library › Items**. A pack's entry lists what is in it, and **Unpack** in its opened row on a 5E sheet puts each of those things in the inventory. Arrows, bolts, bullets and needles are sold by the bundle and go on the sheet by the piece. Where a book has gear of the same name, the list shows the entry that says more.
- **Change class or subclass**, **Change race** and **Change background** on a finished 5E character: in **Edit** and in the sheet's own text of each, for the character's player and the DM. The creator's picker and its choices open, one page says what goes, what comes and what stays before anything is saved, and **Undo** in the message afterwards brings the old sheet back. If something else on the sheet was changed since, it names that and asks first. An inventory or coins changed since stay as they are. Starting gear is traded only if you want it.
- A character's sheet (5E) on the table has the character's picture at its top, as a token's card does: the sheet's portrait, or the picture the map shows while it has none, is changed or is disguised. Tap it to see it whole; it goes as the sheet is scrolled. Nobody is shown more there than the map shows them. **Picture in the card** under **Character** in the sheet editor sets how your own picture is cut.
- More of a creature's traits count by themselves, read from the stat block's text, so that imported creatures have them too (5E): **Blood Frenzy**, **Ambusher**, **Assassinate**, **Grappler**, **Sure-Footed** and **Relentless**. For **Reckless** the DM is told as its turn starts and switches it on with **Attack recklessly** in the token's menu. A swarm deals its lower damage at half its hit points, and no healing reaches it.
- The server part of small helpers for the DM (5E), the screens to follow: the regional effects of a lair with what each lets roll, weather rolled by climate and season, a hoard rolled by challenge rating with magic items from the campaign's library, seven ready hazards from quicksand to thin ice, and one fact of a creature's stat block shared with the players, such as its Armor Class, a resistance or its hit points as a word. **Mark as in Lair** now also works outside a fight and stays for the next one.
- The server part of chases (5E), the screen to follow. The DM names who flees and who follows, from tokens or sheets, with or without a map, and the app keeps each distance, the turns and who takes the Dash action: a few Dashes are free, each further one may tire, until a rest. Something may be in the way of the next one, from a table of the DM's or one of two the app brings, for a town and for the wild. Who is out of sight may get away at the end of a round. A chase can start in a fight and end in one, goes as far by itself as the campaign's automation says, and every step can be taken back. Players see who they know of and the distances they see. Needs a database migration.
- The server part of siege weapons (5E), the screens to follow: a ballista, a catapult, a trebuchet, a cannon, a battering ram, a cauldron of oil and a siege tower as objects on the map, every number the DM's to change. Whoever stands next to one loads, aims and fires it, a step an action, and each step can be taken back. Doors, and the wall pieces the DM gives hit points, can be damaged like any object and break open. A saved token keeps what an object is made of.
- The server part of artifacts (5E), the screens to follow: the DM writes minor and major properties, good and bad, and can edit them. The player sees those the DM shows, and only these count.
- The server part of sentient items (5E), the screens to follow: the DM keeps an item's scores, senses, languages and purpose and shows its player the parts they choose. When its owner acts against its will, both roll Charisma. Refused, the item can try once a day to take control, with a save and a charm for 1d12 hours. It follows **Effects on others**, and every result can be typed or taken back.
- The DM can take back damage, healing and effects that were already applied, also where the app applied them at once: **Undo** on the result's card, for one target or for all, in any order, and **Apply again** after it. Hit points, temporary ones, a form, death saves, concentration, conditions and the reaction and slot a target spent go back; what somebody changed since stays, and the card says which value. The log marks the same entry as taken back. This update adds a table to the database.
- The DM’s **Tour** opens a list of chapters: **On the map** and **Build a scene**, and in the practice campaign also **One fight, three ways** and **The player’s side**, which needs no second account. There every step can be played on its own, also after **Skip**. The fight can be played **Digital**, **Hybrid** or **At the table**: a switch on the card sets the practice campaign to that way and puts the fight back to its start. Its last card takes the way to a campaign of your own, after showing every setting that changes. The tour’s card, a player’s too, stands clear of what its step is about and of what a press has just changed, or folds to its title and what to try. Its frame moves to what is pressed next. The notice that offers the tour stands under the top bar, also below a line over the whole page, and covers no control.
- The last effect blocks for class and subclass features of your own books, listed in ARCHITECTURE under **Effect blocks**: a mark that doubles the next hit, forms to pick from, a spirit with temporary hit points at its start, a spell slot spent to heal, natural weapons of a state, a small table a feature rolls on, a given die for Armor Class, and a companion that acts on its owner's turn and comes back after a long rest.
- What happened before a fight counts in it (5E). A long rest can have a **Night watch**, all night or in turns, chosen in **Pass time**: an encounter in the night stops the rest, a strip at the top of the DM's map says what broke it and who is awake, **Fight** puts the creatures on the map and has everybody roll initiative, the players learn the hour only once the night is over or combat starts, when its hours pass for effects, lights and potions too, and the sleepers are surprised and unconscious until they wake. **Wake** stands in a sleeper's menu for whoever is beside them, and after a shorter fight **Go on resting** lets the night pass, or **End the night** ends it (on a journey the Travel card offers it first). The pace of the last travel counts for passive Perception and Stealth in the scene it leads to, and stands at the top of the DM's map with **Clear**. Hostile creatures that come into sight during a fight are told to the DM, who can add them in one step with their initiative
- Pressing a feature's button says more: the map asks for an ally or an enemy by name and dims who it cannot go to, a feature that costs points says how many are left, and points spent by mistake are given back from its "..." menu. A ward with points of its own says how many are left, on the sheet and on the token. A companion that waits for a command says so on its card, and the order says whom it acts after. An entry of the log has a menu for the DM, with **Undo** for what it applied in the last 24 hours.
- Effect blocks for resources and prompts, for features of your own books, listed in ARCHITECTURE under **Effect blocks**: points traded for spell slots and back, a price that is chosen, an ally who acts at once, a ward with hit points of its own, dice rolled ahead, items a feature makes, an aura that stands at a point, and a creature's defenses told to one player. The opened row of such a feature on the sheet has a button for each (**Make a slot**, **Give a command**, **Place**, **Study**, **Make**, **Roll ahead**), says what it costs before it is pressed, and takes the total of your own dice. Dice rolled ahead also stand in the roll menu.
- **Encounters**: when a hostile creature and the party come into each other's sight during a session, a strip at the top of the DM's map says who met whom and who would be surprised, and why. **Look** opens the whole card with distances, sight and a switch for everyone who joins, **Roll initiative** shows the hidden creatures that join, puts all in the order and asks the players for their rolls, each on a card of their own with the app's dice or a typed total. The DM's card then says who is still to roll, can roll for them, tries a part that failed again, or calls it off. **Look for encounters** in the **Initiative** tab brings a dismissed one back. **Encounters** under **Automation in detail** in the **Rules** tab turns all of it off.
- A new 5E character keeps where its picked skills, languages, tools, feats and starting gear came from, and a level up adds its own, so that another class, species or background can later take away what the old one gave.
- Ability score bonuses placed with **Custom origin** in the character creator are kept under that name, not the species', so that another species leaves them.
- A player in a campaign who changes a 5E character's species or class gets exactly the ability score bonuses the new one gives by the campaign's library; anything else is put back, as before. A change of class counts as no level-up, and as no multiclass where it is the character's only one.
- Effect blocks for the moments of a fight, for features of your own books, listed in ARCHITECTURE under **Effect blocks**: after a cast, as a creature falls, and more. Each applies itself, asks or is only said, as **Effects** in the campaign's automation is set.
- A campaign export carries the DM's own notes with their folders, which lore the players read and the pictures in the text, and an import brings them back. Whoever gets the archive can read them. Nobody else's notes are in it. Turning **Include my notes** off leaves them out.
- As time passes, the DM gets one card with every save the party's diseases and poisons ask for: after a long rest for Cackle Fever and Sewer Plague, every 24 hours for Pale Tincture. **Roll** rolls one, **Roll all** the rest, and a result rolled at the table is given with **Success** or **Fail**. What the players do not know of is marked **Hidden from the players**, and they are not told.
- On the table, a healing potion in the 5E sheet's Inventory has **Drink** and **Give**: the app rolls it, or takes the total of your dice, and heals the drinker, also one at 0 hit points. A torch, candle, lamp or hooded lantern has **Light** and **Put out** in its row and says how long it still burns. Ten minutes before it goes out, and when it has, a card tells its holder and the DM.
- A Stealth check the DM asks for now counts as **Hide** does: its total is kept, compared with passive Perception and counted for surprise, and only its roller and the DM read it. The sheet shows **Stop hiding** on every device of whoever rolled, also after a reload, and goes back to **Hide** once the DM clears the total. **Sneak**, in the **Initiative** tab and in the DM tools, asks the whole party in one press and lists who hides with what, **Stop sneaking** ends it, and **Hide** in the menu of a creature or of several selected ones rolls Stealth for each, for the DM alone. The player's card says that the total is secret and why the d20 is rolled twice.
- An attack out of hiding before the fight no longer spoils the surprise: what the attacker's Stealth was still counts for who is surprised when the DM starts combat. The DM is also told of an attack made outside a fight, with **Roll initiative** beside it, and, in 5E campaigns on scenes with dynamic lighting, once for each group of hostile creatures within 60 feet of a character before either side sees the other, so that the party can be asked for Stealth in time. **Creatures near** in the **Rules** tab turns that off.
- **Ask for a check** (5E) says what the check is for: a trap, a secret door or a creature in hiding on the scene, or a contest against another creature's skill. The DC fills in where the app knows it. The DM's card says who succeeds or who wins, and showing what was found, or disarming the trap, is one press there. The player's card takes the total of real dice beside its **Roll** button, as the initiative card does. **Helped** is a switch for each creature, and the player's card has a button for each die another character gave (Guidance, Resistance, Bardic Inspiration). When a character notices a trap, **Ask the player** has them disarm it. The **Search** action rolls Perception against who hides while **Standard actions** is **Automatic**, and otherwise asks the DM. **Help** works outside a fight, and a door can be forced or picked with real dice.
- With real dice, a feature that rolls a failed save again, such as Indomitable, is offered too: its prompt takes the new total. The cards for checks and saves say in one wording what to type, the bonus and the d4 of Guidance included, and keep the saves still to roll at the top.
- **Who can create campaigns** under **Administration › Settings**: everyone, as before, or administrators only. Then the dashboard says to ask a DM for an invitation. The practice campaign stays open to everyone.
- **DM only** in **Administration › Library**: an administrator keeps a whole book, or a single entry, from players, so that an adventure book gives nothing away in the library or the character builder. The DM sees these entries in their campaigns and can show one to the players there. What a character has stays readable on its sheet; a name a player only types onto a sheet opens nothing. Nothing is marked at first.
- **Travel maps**: set a map's **Grid scale** to **Miles** and the party is one token that walks the way you draw. Encounters from your **Random encounters** table stop it, the day ends after eight hours, the fog opens round the trail, and the last walk can be taken back. Players see only the trail, the party and a moon where they slept. Where the way passes a hidden place, the card says so before they set out and offers to show it. The DM can drag the party by hand too, and with a printed map on the table the app keeps the time, the food and the place. Details in the DM guide under **A Travel Map**.
- Any injury poison coats a weapon or ammunition with **Coat a weapon**, not basic poison alone: the SRD's by their names, and an item of your library with the new effect **Poison for a weapon**, which an import also reads off the item's text. The next hit asks for the save and brings the damage and the condition, and the poison is gone from the weapon with that hit. Coated ammunition is counted, hit or missed.
- **Compare Stealth** says who sees the hiding creature clearly, on a scene with dynamic lighting, and the DM is told as the Stealth is rolled. **Naturally Stealthy** allows hiding behind a creature one size larger, and a feature of your own books can allow hiding where it is only lightly obscured.
- A random table's row can deal damage, heal or put an effect on creatures, beside the coins, items and further rolls it gives. The result's window asks for the **Targets** and **Apply** does it, once. With **Effects** on **Automatic** it happens at once to the creatures selected on the map.
- Two optional rules, off at first: **Mixed potions** and **Failed scrolls**. The DM alone gets a card as a character drinks a potion while another may still work, or as a Spell Scroll fails, with a table to roll on. Switching one on adds a starting table to change. A reminder card's table can now **Apply** its damage, healing and effects to the creature the card is about.
- More **Days of downtime**: **Work for pay**, **Carouse**, **Gamble**, **Religious service** and **Sell a magic item**, and checks for **Research**. The DM sets the checks, the days, the cost, what a passed check brings and the chance of a complication, starting from plain numbers. The server rolls the checks and pays the purse, and tells the DM alone of a complication.
- A trap can have its own place in the initiative order and up to five actions there, under **More trap rules**. It acts in every round on whoever is in it, with a card for the DM for each creature and action, and has a row in the DM's **Initiative** tab. Needs a database migration.
- More for features and items of a DM's own books: one can change the creatures its holder summons (hit points, attacks, saves, magical attacks), heal its holder by the damage a hit deals, or be for some classes, a level or attunement alone. A companion's saving throws grow with its owner too. **Ask for a check** has **Needs sight**, which a blinded creature fails.
- More effect blocks for features of your own books, listed in ARCHITECTURE under **Effect blocks**: what a state suspends or switches on, thrown weapons, damage types, reach, spells, tools, difficult terrain, creature type and size. Mindless Rage suspends a charm or fright the barbarian already has, Enlarge/Reduce changes the token, and adamantine armor turns a critical hit rolled on the map into a normal one.
- Players with **Roll real dice** on can attack a target: after the creature is chosen the sheet asks for the d20 (both with advantage or disadvantage), and after a hit for the damage dice. The app adds the bonuses and does the rest, from critical hits and resistance to reactions and hit points. Spells with an attack roll and the attack of a reaction work the same way, and the log marks these rolls as typed.
- **Download my notes** in the **+** menu of the **Notes** tab: every member saves their own notes and saved rolls as one Markdown file while they are in the campaign. The DM also has **Download campaign notes**, with their lore, the lore a former DM had shared, and the recaps of past sessions. No file holds another member's personal notes.
- **Tables**, a tab of its own in the **Library** for the DM's random tables, which were a category of **Options**.
- A campaign export carries which books of the server's library the DM turned on or off, and the DM only entries shown to the players. An import finds them by name, and says which the server does not have.
- A campaign export carries the **Automation** settings, the ability score methods, the message cooldown and the AI permissions. Older archives import as before, with these at their defaults.
- **Edit** on an SRD creature, or one from an imported book: saving makes a copy for the campaign.
- An easier way from the first visit to the table: a new player's dashboard shows the name to give the DM, **Practice campaign** keeps its row until it has been opened once, and **⋯** and the foot of the dashboard link the player and DM guides. **Invite player** says how someone gets an account, and lets an administrator create it there. The shield on the dashboard and the **Users** tab show how many accounts wait for approval.
- **Invitation link** in the **Invite player** window: one link for a campaign, with **Copy** and a QR code, valid for 1, 7 or 30 days and for up to 20 people. Whoever opens it signs in or creates an account there and is in the campaign, where choosing a character comes next. It works while registration is closed, unless an administrator switches off **Invitation links may create accounts** in the Admin Panel's **Settings**. Removing a player turns the link off, and the removed player cannot come back with a later one. Needs a database migration.
- **Invite player** has the invitation link first and the search by name under it. It counts only those who have joined and says who waits beside that; **Campaign settings** list a link that is on. On the dashboard an open invitation is the lit button. In the **Party** tab the menu of a player without a character has **Remove from campaign**.
- Walls stop the tokens players move. On a scene with dynamic lighting a player's drop behind a wall, a window or a shut door is undone, unless a short way round exists or the token was dragged along a clear one. **Walls stop players' tokens** in the campaign's **Rules** settings, on by default, switches it off. The DM moves every token as before.
- Easier play on a tablet, for people new to a virtual tabletop. The DM's **Short rest** or **Long rest** in **Pass time** sends each player a card for their own character, and the log says who rested. A banner says why tokens wait while no session runs and gives the DM **Start session**, which the top bar has too. **Secret rolls** is a button under the dice that stays on until pressed again, with **Ask for a check** beside it. Passing time asks first and says when it is done. Characters in **Party** have a **⋯** button, the DM's sheet menu has **Allow level**, and the tour is offered once. The **Log** tab is now **Dice**. A pause no longer keeps players' rolls from the table. **Save game state**, the second time of day control and **Leave campaign** in the **Party** tab are gone; **End a forgotten session** is in **Campaign settings**.
- The 5E sheet has a way back from values typed by hand: a **Back to ...** button with the value under Armor Class, Speed, hit point maximum, Hit Dice, other bonuses, spell slots, items and spells of the library, feature uses, own attacks and more, only while they differ.
- In the 5E sheet's head, Armor Class and Speed are changed by pressing them, and **Temporary** stands beside **Damage** and **Heal**. **Short rest** and **Long rest** are in the sheet's menu too, and XP just added can be undone.
- The map is easier to use without a mouse or keyboard. **Dynamic lighting** and **Global light** are switches in the DM tools' **Walls** and **Lights** tabs, which say so when walls or lights do nothing yet. Creatures, templates and new tokens land in the middle of what the screen shows, each on a free square, and a hostile one is placed hidden while the new **Hidden** switch over the list is on. Every scene's row has **Show to players** (was **Set active**). A tap on a locked door opens its menu, which has **Lock and secret** for the DM. Lights and your own drawings have **Undo** and **Redo**. **Height** is in the DM's token menu, a trigger is called **Trap**, and **Markers** and **Lighting preview** are only in the **View** menu.
- **Players see titles**, a switch under **Up next** in the Music panel, off by default: players and spectators read **Music from the DM** in place of the titles and the playlist's name of what the DM plays and queues, and the server sends them none. What players added stays named, and a YouTube video shows its own title.
- More the app applies by itself: optional rules, off until switched on, for lasting injury and shock prompts, fortune dice, crowd attacks, reloading and spray fire, and advantage from behind a creature's facing; coins exchanged in the sheet's purse; an in-game date with season and moon phase that moves as time passes; challenge rating figures in the token's editor; and a stat block's damage dice doubled after its critical hit.
- The server notices when a hostile creature and the party come into each other's sight outside a fight, in 5E campaigns on scenes with dynamic lighting: it tells the DM alone who sees whom, how far apart they are and who may be surprised. The DM can then make the fight ready in one step, which shows the creatures, adds everyone to the order, rolls for the creatures and asks each player for initiative. Players can also be asked for combatants already in the order. `automation.encounters` turns the notice off.
- A player's token beside a shut door can force it or pick its lock from the door menu (**Force it**, **Pick the lock**): the server rolls Strength, or Dexterity with thieves' tools, against the door's DC and opens or unlocks it. A crowbar gives advantage and a portable ram +4. The DC is never told; a door without one is the DM's to decide.
- Gear used from the inventory in play: a **Hunting Trap** is set on your square (a DC 13 save, 1d4 piercing, held until freed, 1 more at each failed try), **Manacles**, **Rope** and **Chain** restrain a creature until it gets free (a player's only one that is grappled or helpless, within 5 feet), and a **Climber's Kit** anchors you, so the DM's fall notice counts no more than 25 feet.
- A **Hooded Lantern** in the inventory also has **Hood down** (dim light 5 feet) and **Hood up**, and its light goes with your token. The light presets have **Lantern, hooded**.
- More scene conditions, as optional scene rules: **Strong wind** (disadvantage on ranged attacks and on Perception by hearing), **Extreme heat** and **Extreme cold** (each hour that passes, the characters on the map save against exhaustion by themselves; medium or heavy armor gives disadvantage in the heat, resistance and cold weather gear protect) and **High altitude** (an hour of travel counts as two toward a forced march). The dead and those immune to exhaustion make no save.
- **Container capacity**, a switch under **Carrying** in the campaign's rules: on the Inventory tab an item can be **Kept in** a backpack, basket, chest, pouch, sack or Bag of Holding, and the container says when it holds more than it can.
- A 5E character keeps what each ability score is made of: base, race, the increases of its levels and feats, and bonuses added by hand. Press an ability under **Edit**, **Stats** to see it. In a campaign a player changes the base and the DM the bonuses too; the server holds every save to that.
- Campaign scores: named counters such as renown or sanity for each player, on the **Party** tab. The DM edits them; a player sees their own.
- An NPC's card on the map shows under **DM notes** the DCs a conversation with it has, by its **Attitude in conversation**: its disposition's until you pick another. Only the DM sees it.
- A player who holds Inspiration can hand it to another player's character: on the sheet's **Effects** tab, open the **Inspiration** row and press the name.
- Optional check rules under **Campaign settings › Rules**, for the checks and saves the DM asks for: **Automatic success**, **Proficiency die** and **Skills with another ability** (on, as the SRD offers it; off, a skill uses its own ability).
- Days of downtime also copy a spell into a spellbook (half price and time with Evocation Savant), craft a magic item at your price, and train for a level. The new table rule **Level-ups need training** (off by default) asks players for that training.
- Level-up and character choices apply more by themselves: a rest window offers to choose again what a rest lets you change (Fiendish Resilience); a class or subclass row can limit its spells to some schools and give starting wealth and extra gold and items from a level on; a feature of your own books can add another class's whole spell list, raise the picks of a choice, or keep picked spells always prepared; a skill or tool gained twice offers another one in its place.
- The book import reads more of a species and a background: variant sidebars as subspecies that take the place of a trait (the species builder drops that trait; options to pick from stay in the variant's text, and the check quotes what it leaves out of a sidebar), the languages of a lineage's general rule and of an **Extra Language** trait, Aquan, Auran, Ignan and Terran, and the feat a background's feature gives, which the builder adds to the sheet. Entries you already have change only when you import the file again with **Replace entries this tag already holds** turned on.
- Stabilizing takes one press: with another character's fallen token selected, **Medicine** on the sheet's **Sheet** tab rolls the check and, on 10 or more within 5 feet, makes a dying character stable.
- In 5E on a square map with **Movement** on **Automatic**, a diagonal step past a wall corner counts two squares, as the two steps round it would, and the ruler shows it. Open doors and walls that only run past do not count, and creatures that fly or move through walls pay nothing.
- A spell cast at a creature on the map is checked against its range (5E). Past it, **Effects** on **Automatic** refuses a player's cast and asks the DM, **Suggest** asks whoever casts, who may **Cast anyway**, and **Manual** only warns. Nothing is judged without a map, nor for areas and reactions.
- **Initiative** in the campaign's **Rules** settings: the SRD's d20, a fixed score, one roll for each side, or weapon speed.
- A combatant with Thief's Reflexes takes its second turn in the first round by itself, at its initiative minus 10, unless surprised.
- A weapon counts as magical while every piece of ammunition carried for it is magic, and so do the weapon attacks of a creature or form whose stat block says they are magical.
- In a fight, Help with a task ends after one ability check, and a healer's kit, antitoxin, a drunk potion and a failed Spell Scroll take the action they cost. Points spent on a feature's action open a bonus attack that waits on them.
- Optional combat actions in the campaign's **Rules** settings, each off by default: climbing onto bigger creatures, disarming, marking a foe, overrunning, shoving aside and cleaving.
- The practice campaign has a third scene, **Practice yard**, with three sheets and foes of two sizes to try the rules added since 2.0.0: moving the cheapest way, **Spike Growth** and **Moonbeam**, Colossus Slayer, Horde Breaker, Halfling Nimbleness, Mire the Mind and sample features for auras, reactions, teleport, turning, marks and more. Its note says where to look. **Reset campaign** adds the scene to a practice campaign you already have.
- **Travel day** has **Travel by**: foot or wagon, mount (with an hour at a gallop at a fast pace), ship with its vessel's speed and no march, or swimming, where a character without a swimming speed saves after every hour (the app’s own addition, not an SRD rule).
- Time you let pass does more by itself. A stable character at 0 hit points regains 1 after 1d4 hours. A candle, torch, lamp or lantern that a token of the current scene carries burns down and goes out. A random table named **Random encounters** is rolled for you alone, once for every 4 hours begun. Needs a database migration.
- Uses of a feature can come back only once all are spent, or after 1d4 rests (chosen at **Recharge** in the features editor), and a rest takes care of it. Item charges that come back by a die roll ("1d6+1") are rolled by the rest and said in the log, while **Ammunition and charges** is on **Automatic** and dice are not rolled by hand. Two optional rules in the campaign's **Rules** settings, both off: **Healer's kit for Hit Dice** and **Hit Dice in a fight** (an action spends up to half of them; rests give more back).
- A feature of your own books can keep concentration after a failed save (for any spell or named ones, for a use where it counts them), let your turnings reach further creature types, pull a target closer on a hit, bring a dead character back with its healing (with a penalty if you say), heal only while transformed, and take two uses for a form only it allows. An administrator sets these in **Feature rules**.
- **Morale check prompts** switch in the campaign's **Rules** settings, off by default: a card for the DM as one of their creatures drops to half its hit points or fewer.
- A feature of your own books can let its holder cast the cantrips, or the spells of one school, as a bonus action: in a fight such a spell takes the bonus action where the action is already used. It can also have healing dice rolled again. The printed spell cards show the longer range of attack spells where a feature gives one.
- Every tool on the map's rail has its own key, and pointing at its button says it, such as **Draw (D)**: **M** Measure, **A** Spell area, **P** Ping, **D** Draw, **L** Laser pointer, **S** Select tokens, **G** Grid, and for the DM **E** Active effects and **T** DM tools. The keys do nothing while you type, while a window is open or while Mapmaker is on.
- The glow of a fire flickers: torches, candles, lanterns, campfires and fire spells. Every light and every carried light has a **Flicker** switch, on by itself for fire colors. What is seen and what is bright or dim stays the same, and with reduced motion the glow stands still.
- Campaign settings, the sheet viewer and editor, the character builder and level-up open and close with the same short fade and slide as the table’s panels (at once with reduced motion).
- Every member of a campaign, the DM too, gets a colour of their own on joining. The member changes it under **⋯ › Members**, the DM for anyone under **Members** in **Campaign settings**. The laser pointer, pings and new drawings take it; the laser always, whatever colour the pen has.
- Menus are as wide as their longest entry where the window allows, so their words stay on one line.
- A Spell Scroll's spell can be picked from the library in the item's fields; the sheet and the print then name it where the item's name does not. A name such as **Spell Scroll (Fireball)** works as before. A scroll with a picked spell takes no further copies of the blank item into its row. The sheet's editor now reads library links outside a campaign, as the sheet itself does.
- The character builder keeps your choices on the device: after a reload or a closed tab, **Create character** offers **Continue where you left off** or **Start over**. **Save as draft** in the question on closing leaves them there. There is one draft for each campaign, without the picture. What the library no longer has is named and chosen again, and a character the server may have made already is asked about before a second one.
- In the character builder a score from paper is typed between minus and plus under **Manual**, with a line for each bonus and where it comes from. The spells step says how many spells you can prepare, what a wizard's spellbook holds and which spells come without a pick.
- **Level up** on a phone shows the chosen class under its row, with the subclass first, and says what **Next** waits for.
- The map's rail folds away: its top cell hides the tools and shows them again, for the DM and players, and the choice is kept on the device. A tool that is on and an open card keep their cell. Folding is animated, and the rail’s cards and popovers slide in and out (at once with reduced motion).
- The zoom in percent is gone from the map's rail; on a phone and a tablet **Fit map** has its own symbol.
- The square under the pointer is no longer shown. On a screen 1,024 pixels wide or more, how far a held token has come stands under the tabs on the left.
- The top bar says the weather and the time of day in one: the symbol is the scene's weather (without any the time of day's own), the word the time of day. For the DM it opens **Atmosphere**, a card beside the undimmed map with the moods, the time of day, **Pass time** and the weather. The Atmosphere panel holds the music alone and is called **Music**.
- In the top bar a line stands between the campaign's name and its state, and the buttons on the right are ordered music, **View**, **Keyboard shortcuts** and **Campaign settings**, **⋯**.
- The **Grid** popover is wider, and its heading **For everyone on this scene** stands on one line. On a phone, where the popover is narrower, it reads **For everyone**.
- An aura of a feature of your own books can give half cover: the larger of it and the cover of walls and creatures counts, against attacks and against Dexterity saves for the damage of areas.
- An aura of a feature of your own books can ask its save of a creature that moves into it, once a turn, in place of or besides as its turn starts there.
- An aura of a feature of your own books can give disadvantage on some saves alone: those against its holder's own spells and features, or against damage of the types it names.
- An aura of a feature of your own books can be limited: advantage for melee attacks alone or for others than its holder, disadvantage for foes that attack anybody but its holder, and effects only on creatures with a condition, for as long as they have it.
- An aura of a feature of your own books can act only on creatures its holder charms or frightens, spare those that are immune to a condition at that moment or can neither see nor hear, and give disadvantage on saves against spells alone.
- A feature of your own books can answer an attack once it is over: after an attack on its holder, hit or miss (on request only by a creature of a given size or larger), and after a hit by somebody else on a foe near its holder. The card goes to its holder's player and the DM, and using it spends the reaction.
- A feature of your own books can answer a save made against being charmed or frightened, its holder's own or one near it: its holder picks another creature it sees, that one makes the save, and a failure charms or frightens it for a minute.
- A feature of your own books can ask a caster for a save as a reaction, on request only when the spell targets its holder alone: on a failure the spell fails, its slot stays spent.
- A feature of your own books can change a hit before its damage is rolled, its holder's own or one on a creature near it: make a critical hit a normal one, or turn the same roll on another creature its holder picks, which may then react itself.
- A feature of your own books can answer a save at who asked for it: with damage once its holder or a creature near it made the save, or with a save of its own where somebody tried to charm or frighten its holder.
- A feature of your own books can take none of the damage of a hit or a save as a reaction and end a state of its holder's with it, attack back as a trait such as Relentless Endurance keeps its holder at 1 hit point, and ask a caster for a save with the ability it casts with, where a failure spares its holder alone.
- A feature of your own books can have an attack on its holder made on another creature before the roll: one beside it that gives it cover, or, where the attacker fails a save, the one nearest to the attacker. The new target may react itself.
- A feature of your own books can react to a foe that starts or ends its turn near its holder or comes near it: with a save against damage, conditions or a push or pull, or with a move of the holder's that no opportunity attack answers.
- A feature of your own books can change a failed save before it counts: with a bonus or a die on it, or with a new d20, for its holder or for a creature near it, as a reaction or for one of its uses alone.
- A reaction of your own books that makes an attack miss can go on to an attack on the attacker, asked for on a second card and part of the same reaction.
- A reaction of your own books can be an attack on a creature that asks for a save, made before that save. Where it hits, the save succeeds.
- **Laser pointer** has its own button on the map's rail, under **Draw**: one press and it is on, without a card. It is no longer among the tools of **Draw**.
- The map's rail is ordered by use: the tools on top, the DM's below them, **Grid** and the zoom last; in two columns the tools stand inside. The laser pointer's symbol is a comet.
- **Spirit layer** switch in the campaign's **Rules** settings, off by default. The spirit layer has no button on the rail any more: its controls are a **Spirit** tab of the DM tools, there while the switch is on, while players see the layer or while the map has a spirit layer picture or a token on it. The menus and texts call it the spirit layer everywhere.
- On a square map with **Movement** on **Automatic**, a move in a fight takes the cheapest way square by square, and the ruler shows it: round difficult terrain, round foes, through friends at double cost. A foe's space is closed unless it is two sizes larger or smaller than the mover; Halfling Nimbleness passes through any larger creature. Where creatures leave no way, the move is refused and the ruler says so.
- Opportunity attacks and spell areas follow that way: a creature that passes through a reach in one move provokes an attack from the square it leaves, and an area on its way, such as Spike Growth or Moonbeam, is counted at once instead of asking the DM.
- A feature can say that its holder may make an opportunity attack on a creature that moves within its reach.
- **Color theme** at the table: choose your account's theme under **⋯**, **Display on this device**, without leaving the game. Own colors are still made in the profile. The list now stays open while you change its choices. The map takes the new colors at once.
- A feature's own mapping can give creatures an effect when it is used (advantage, a die, armor for a while): chosen on the map, taken with its use and action in one step, and put on by the campaign's setting for effects. Using it again takes the place of the earlier one. A feature that can also turn creatures has a **Turn** button beside **Use**.
- A feature's own mapping can add a number to an attack once it is seen to miss, as often as its points allow, or take the disadvantage off a roll. It counts on the attack's card, where a miss that reaches the Armor Class becomes a hit with its damage. One that helps others has a **Use** button on the sheet, for the last attack of an ally in reach. Nothing is spent on an attack that hit already.
- A feature of your own books can keep a character at 1 hit point instead of 0: for a use of its own, for another feature's points, or on a save whose DC grows with the damage and which some damage types or a critical hit rule out. It acts by itself where **Death saves** are automatic, and is only said otherwise.
- A feature, an item or an effect of your own books can deal damage back by itself, without a reaction, to who hit or damaged its holder: a number, or the damage taken, whole or half. The damage of an area, an aura or a running effect counts too, where the app deals it by itself and knows who keeps it up. Not yet for an area a player placed, for area damage the DM applies by hand, or for a running effect on a creature without a sheet. It may ask for a melee attack, a distance or a damage type. With **Effects on others** on Auto it happens once the blow lands, otherwise the DM and the holder are told the amount. A secret attack's is only told to the DM.
- More of what a feature of your own books does as a reaction happens by one press on its card. Against a hit or a failed save: half the damage or less of it for some damage types alone, points off for the level of a spell slot, a miss (for sure, or on a die). Against the attacker: damage without a save, and a save whose DC comes from an ability you name.
- A character can react to a hit on another creature near it before the damage lands: cut that damage, raise that creature's Armor Class, or take the damage in its place. The card asks the reacting player alone, names the creature, and is not offered for one that player cannot see. A feature with two reactions shows both on one card.
- **Player results** in the **Rules** tab: when a player's attack or spell takes effect. **Wait for the DM** is as before and stays set in every campaign, **Apply at once** puts it on without the DM's **Apply**. Reactions such as Shield and Uncanny Dodge are asked and answered first. What the app cannot decide still waits for the DM: an unknown Armor Class or save, the player's own word on what the creature is, a spell the DM judges or the library has no entry for, a spell on a creature not known to be of the type it names (Hold Person on a beast), and any target the player does not see. At once trusts the players' dice, rolled in the app or at the table: the app does not compare them with the character sheet, nor check a spell's range, area or number of targets.
- Rules a server's own feature mappings can say: what weapons count as (another ability for their attacks, a monk weapon, a finesse one), for named kinds, magic weapons or one weapon marked in the inventory as **Chosen weapon**. A spell a feature gives can cost points of another feature (2 Ki) or take a pact slot beside its daily use. Attacks can count as magical by name, as a monk weapon or in a beast's form. The die of a card after a hit can step up with a class level (d8, from 10th level d10). A feature you switch on can make a spell's damage of a type the most it can be, or add damage of another type to it. Casting a spell or spending a feature's points with the action can open an attack as a bonus action, and a feature can give temporary hit points on a Reckless Attack.
- The seven warlock invocations that cast a spell once a day (Mire the Mind and its kind) list that spell on the sheet: a cast takes a warlock slot and the day's use.
- A feature's own mapping can say a teleport: its range, the action it takes and its uses, swapping places with a willing creature or moving only that one, together with Action Surge, and resistance it gives until your next turn. Its **Use** button on the sheet opens the Teleport card; the server takes the range from the sheet and spends the use and the action.
- A feature's own mapping can say a turning: the creature types it turns, only one chosen creature, only those who hear you, and whether the turned keep their reactions. Its **Use** button rolls the Wisdom saves as Turn Undead does and takes the use from the sheet.
- Attack features can wait on the target and the fight: extra damage on a hurt or surprised target or on your first turn (Colossus Slayer adds its die by itself where the target's hit points are known to you, and stays your switch where not), advantage against a creature that has not taken a turn yet, a critical hit on a surprised one, and Sneak Attack while only the target stands within 5 feet of you.
- Attack features can give one more attack a turn, which the turn then counts by itself: on the first turn of a fight, on a second creature next to the first (Horde Breaker), after a miss, for an advantage given up (a switch at the attack), or more Flurry of Blows strikes, each against another creature.
- A feature that heals its user or gives temporary hit points on a hit does so by itself, also where the hit kills. A feature's own attack can be a bonus action whose use goes with the hit.
- A feature of your own books can name a creature without gaining advantage against it: its extra damage, a wider critical range or its reaction then hold against that creature alone, and two such features never share their bonus.
- A hit can leave a mark: the creature has disadvantage on attacks against others than who marked it (at any distance, or only near that one), what it hits besides that one takes half damage, or the next hit by an ally adds damage and ends the mark. A feature can also ask for a hit on its own turn, or for the first hit in the first round of a fight.
- Multiattack Defense counts by itself: once a creature hits its holder, the Armor Class is 4 higher against that creature's other attacks for the rest of the turn.
- An effect a feature of your own books gives can end with the roll it is for: the next attack (or only a melee one), initiative, or a check of a named skill. A teleport's effect can also end with the turn.
- A feature of your own books that names a creature can do more: move to another creature once the named one falls, add a die to saves that creature asks for and to checks to escape its grapple, or give advantage on attacks while its holder and the creature it names, such as a double, both stand within 5 feet of the target.
- An aura of a feature of your own books can act on every creature but its holder.
- An effect a feature of your own books gives to allies can be bound to its user's rage, cost no action, and give the user temporary hit points for each creature chosen.
- The token card and a creature's card open with the token's picture as a banner behind the name, in place of the small round one. The app finds the figure and cuts the banner to its head, and **Picture in the card** in the token's **Token image** window and in the asset library sets the cut by hand, with a way back to the automatic one. A press on the banner shows the whole picture, for a player only where the DM has not framed the token. Outside a fight the **Actions** of a creature's card say how to use them. Needs a database migration.
- Weather is drawn anew, on the map itself, so it moves and zooms with it: **Rain**, **Storm** with lightning, **Snow**, **Mist**, **Sand**, **Ash**, **Leaves** and **Sparkles**, each with its **Wind**, **Direction** and **Density** in the top bar's **Atmosphere** card. **Sheltered areas**, which you draw on the map, stay dry; players are sent only the dry ground they see or have seen. With reduced motion it stands still and never flashes. Needs a database migration.
- **From walls** in the sheltered areas' card marks every room that walls, windows and doors close in with one press, so that it does not rain into buildings. Walled yards and rooms behind secret doors are left out and named, and a press adds them; **Undo** takes a press back. The MCP server does the same with `shelter_rooms`, with a dry run.
- When it rains or snows into the closed rooms of a scene, the **Atmosphere** card says so once and **Keep them dry** marks them in one press.
- Falls (5E): a flying creature that cannot stay up lands with its damage and lies prone, by itself or with one press, as **Effects on others** in the campaign's automation is set. **Slow Fall** and **Feather Fall** are asked about before the damage, real dice can be typed in, and **Take back** undoes a fall.
- Mounted combat (5E): getting on or off a mount takes half the speed, a horse acts on its rider's turn and a creature with a mind of its own on its own, a rider saves to stay on a mount that is pushed, and lands on their feet with a reaction when it goes down. An opportunity attack on a mount can go to its rider. Three effect blocks for a rider's features are listed in ARCHITECTURE under **Effect blocks**.
- 5E: Feeblemind, Contagion and Geas last as the rules say: lowered scores and no spells on the sheet, three saves each way, a save every 30 days, and the spells that end them.
- Hex maps count as square maps do (5E): terrain on a hex map, painted or made by a spell, now costs movement, and other creatures' spaces now slow or block a move, with the way round them. So do cover, flanking, and moving a Flaming Sphere or a Moonbeam. Painted terrain stays on the picture when the grid changes between squares and hexes.
- 5E: Blink and Etherealness take a creature out of the world: nobody left behind sees or hits it, it sees 60 feet of the world, and it comes back at the nearest free place.
- 5E: in an Antimagic Field spells and magic items pause and come back outside, nobody casts into it or out of it, and summoned creatures vanish while they are in it.

### Changed

- Everything that appears on the screen comes and goes with the same short movement: cards and banners from the side they belong to, menus from their button, notices and toasts with a rise and a fade while the others move up smoothly, tooltips with a fade alone. Nothing waits for it. With reduced motion cards and menus change at once, and toasts only fade.
- Dice in rules text, in the library, notes, handouts, the sheet and the character builder, carry their die's symbol, and **Charmed** has a handshake heart in place of the heart of hit points, on the map too. In a table there a word or a die no longer breaks in the middle, a first column of dice or numbers is narrow and as wide in each table, and a table wider than the text scrolls on its own.
- In **Administration › Users** the roles stand under each other, and the two switches in a user's menu say what they allow: **Manage global assets** and **Edit all templates**, here, in the activity log and in the guide.
- The card of a saving throw and its combat result show a player the DC of their own save only where **Players see AC and DC** is on.
- **Use** at a legendary action counts it and starts the attack or save it stands for. Called off or refused, the action comes back.
- A household signs in at once: up to ten more people of one internet address wait a moment for their turn, where the third was refused. Wrong passwords count as before, for the address and for the account.
- **Add combatant** stays open until **Done** and marks who is in the order, so that a whole group is added at once.
- Damage by hand, in the tracker and on a token's card, takes one press: type the number, press **Damage**. Where the creature resists, is immune or is vulnerable to something, or has a trait that goes by the type of damage, such as Regeneration, it still asks for the type and the weapon first, and **Damage by type or weapon** in **⋯** always does.
- The short rest's window has the character's Hit Dice, each with **Use**, also with real dice.
- On a sheet started blank, a level or class typed under **Edit** takes the hit point maximum and the Hit Dice along, as long as nobody has typed those numbers. So does a typed Constitution on any sheet of one class. A character from the builder gets its levels with **Level up**, as before.
- Scenes, Creatures, Items and the sheet's inventory open faster in a large campaign. Reading the library no longer redraws the character sheet behind it, and a list that did not change stays as it is when it is opened again.
- Hiding an item, showing a spell or an item to the players and **DM only** in **Administration › Library** take effect as soon as the server has answered, without waiting for a whole list to be read again.
- The print page opens in about half the time and the table a good part sooner, and opening a row on a 5E sheet draws its own tab alone.
- A table that stays open all evening no longer keeps every scene it has shown: in a large campaign each change of scene left about half a megabyte behind, for the DM and for the players.
- Flickering fire lights look as before and take far less graphics memory in Safari: they share one canvas in place of a layer each.
- Dice are thrown over the map: they bounce off each other, roll out, turn their results to you and fly into the log one after the other. The log shows a roll at once and its figures as the dice turn. A natural 20 glows, a natural 1 lands dull and cracks. 6 and 9 are underlined on every die. With reduced motion the dice only lie there, and **Simple** shows the same throw without 3D graphics. Where the browser has no graphics card to draw with, the **Simple** dice are thrown, as the 3D ones would freeze the table for seconds.
- On a wide screen the **Atmosphere** card stands beside the tabs, where an open tab's panel stands, and the tabs stay in use: a press on one opens it in place of the card.
- On a hex map the edge of the fog follows the hexes instead of cutting them into squares.
- **Edit** on a 5E sheet opens the creator's window: the species, classes, background and abilities the character has, each ability score with its base and its bonuses, and every field of the sheet under **All fields**. Only the DM corrects a bonus of a character in a campaign. **Level up** and **Remove level** are in its **Class** step, and the sheet's own page opens it in place. Closing a window with unsaved changes asks the same question everywhere, with **Keep editing** first.
- The tabs of the character sheet, the Library, Scenes, Notes, campaign settings, administration, the stat block and the DM tools look calmer: no dark band, the open tab has a line in the accent colour under it. On the character's own wide page the count of effects stands beside the word, no longer on it.
- The DM, player and user guides and the README are checked against the app: names, places and rules are right again, what is new since 2.0.0 is in them, and the DM guide and the player guide start with a short path from nothing to the first fight and the first roll. A check in CI finds a name in bold that the app no longer has.
- The limit of 10 wrong passwords per quarter of an hour for an account also counts setting up two-factor sign-in, turning it off and making new backup codes. A new password or an administrator clears the count. The log masks the sign-in inside an address and a few more names of credentials.
- Large maps are quicker: on a castle of 5000 wall pieces a move costs the server a fraction of what it did, a torch that moves no longer sends every player all the walls again, and a door far away no longer makes the browser work out every light. A player's list of files opens quickly in a campaign of hundreds of scenes.
- Searching a large **Library** and the sheet's **Add from library** is much quicker: a list draws the rows near the screen and the rest as you scroll, a creature search asks the server for less, and a slow answer no longer replaces a newer one under **Saved tokens**. Long lists of scenes and notes are drawn the same way, a player's list of pictures no longer slows down with the number of scenes, and a server with many feature mappings answers faster in a fight.
- A player or spectator who joins a campaign reads its chat and dice log from when they joined on. **Show older messages to new players**, under **Campaign settings › Chat and players**, opens the older ones. It is off in a new campaign and on in the campaigns that exist already, so nobody there loses anything. Whoever left and comes back always reads what they wrote, rolled and were whispered, and the DM reads everything.
- The character sheet's **Sheet** tab: out of a fight and in view only, the chevron at **Actions** opens a list with a row for every standard action and the sheet's own number (Dash, Hide, Search, Grapple, Shove), and a press on one opens what it does, as it does under **More** in a fight. The list stands open on a phone and in four columns. In three and four columns the groups run down one column and then the next, without gaps, and their order is the same at every size. With several classes each pool of Hit Dice is named by its class.
- A species, background, feat or subclass that several of your books print stands in the lists once: the fullest book's, with the subspecies of the others under it, each with its book's name. Characters made before keep the book they were made with, in a level-up too. An opened entry in the character builder names its source at the end.
- **Administration > Library > In several books**: for each name whose books differ, an administrator can pick another version than the fullest book's, the SRD's included, or let the players choose: the opened entry then has a **Version** list.
- A value beside its symbol looks the same everywhere: bold, in the softer ink, as INT and WIS do. Hit dice and kinds of spellcasting (full, half, third, pact) have a symbol of their own, and a class's, species' and background's facts stand in ruled lines.
- Leveling up into another class: where the campaign asks for the multiclass minimums, a class you do not meet them for is greyed out and its line says what is missing ("Needs WIS 13, you have 10."). The DM can still pick it. A class taken after the first shows no saving throws, as it gives none.
- In the character builder and at a level-up an ability's tile shows its modifier large and the score under it (before and after for the one that rises), and a class's features stand under a head per level on the phone too, each opening to its whole text. A closed feature says in one line what it does, an opened class begins with a sentence on what it is, and a class you have names the skills it gave you. Advantage and disadvantage carry their symbols in rules texts.
- **End session**, **New campaign** and **New character template** ask before they close with text you typed. **Import book** names every refused entry, its reasons as whole sentences. A double click on a creature near the edge of the map no longer picks another one that the moved map brought under the pointer. Every notice ends as a sentence. The library marks a hidden entry in its closed row, a feature that costs no reaction no longer asks as one, and a trap is turned off and on with **Turn off** and **Turn on**.
- The note at **Export campaign** names what an export leaves out, and the guide no longer calls it a backup. The questions before a campaign is deleted say that everyone's notes and handouts go with it.
- **Creature size from stat block** is on for new campaigns. Existing campaigns keep their setting. Needs a database migration.
- Clearer words: **Saved tokens** for the Library's token templates (**Save to Library** in a token's menu), **Round** for the display mode **Pog**, **Import map file (.uvtt)** for **Import UVTT**, **Traits, actions and more** for a creature's **Advanced stats**, open on a new creature. The list of saved tokens says when it shows only the first 100, and **Options** says that books are imported by an administrator.
- The server's address opens the sign-in page at once; the start page with one button is gone. **Create account** keeps the page you came from, and an invited person finds their email filled in after choosing a password. **Profile** is in the table's **⋯**, a campaign that fails to load has **Try again**, and the admin area speaks of **Server**, **Role**, **Email** and two-factor, its first tab being **Overview**.
- The weather belongs to the scene instead of the campaign, and is kept in its copies and in campaign archives. The weather a campaign had goes onto the scene it shows; **Wind** becomes leaves in a gale. For scripts: `PUT .../maps/:id` takes `weather` (any of its fields, the others stay) and `shelteredAreas`, the socket events `atmosphere.effect.set` and `atmosphere.effect.updated` are gone, `weather:request` and `weather:state` are new, and `PUT .../atmosphere/effect` answers 409 while no scene is shown.
- The **Rules** tab of **Campaign settings** is ordered by when a rule matters: **Before the first session** with **How you play** (the automation preset), then **Common choices**, then folded groups for experts that say how many of their rules you have changed, then the house rules. It has a search field, a preset can be undone from its message, and a link such as **Automation, Reactions** opens it at that rule. Every rule keeps its value. The six rule parameters, which did nothing, are no longer shown, here or when a campaign is created, and the edition only once the server has a 2024 book.
- Notes, handouts and sessions are easier on a touch screen: **Handouts** has a **Lore** filter, a lore note the DM shares or hides changes the players' open lists at once, and the **Session** tab leads to **Past sessions**. The notes of an ended session are called **Recap for everyone**, and fields everyone or only you can read say so.
- The app says **Race** and **Subrace** in a campaign of the 2014 rules and without one, and **Species** in a campaign of the 2024 rules: in the builder, the sheet, its editor and print, the library and the settings. What is stored and imported is unchanged.
- 5E sheet and editor: **Notes** in the sheet's menu is **Biography**, **Hit point maximum** is one window everywhere and takes the total shown, and words follow the SRD (Inspiration, temporary hit points, Spell slots (Pact Magic), At dawn). The **Play** button and **Import file** in the character chooser are gone: press the row, and use **Import** on the page.
- The MCP server's file reading skips hidden files and folders, and `share_document` reads only `.md` and `.txt` files.
- The backend log writes `[Hidden]` for values under keys such as `password` or `token`.
- The setup docs run `chmod 600 .env` after copying the example file.
- Update dependencies, among them the mail library with its fixes to how addresses are read.
- The way to a first character is shorter: accepting an invitation opens the campaign, or a new character for it, every **Create character** opens the window with the campaign chosen, also for a blank sheet, and the new character's sheet opens once it is made. Coming from the table, **Back to the table** leads back there.
- In the character builder **Save as draft** is now **Create as it is**, and asks first: it made the character, and the steps did not come back. **Level up** is in the sheet's menu without a campaign too, with the reason it is off, and **Level** in the editor says what it does not change.
- In the character builder the starting level, the subclass and the subspecies stand over the long text, where they are seen without scrolling.
- In the character builder and at a level-up the details of a race, class or background use the free width and, on a large screen, two columns. What the choice gives comes first and the book's story last, under **From the book**, closed where it is long. Everything is a quarter smaller on screens from 1800 px, where it was enlarged twice.
- The DM's library says who cannot see an entry: **Hidden from players** instead of **Hidden**, and its menu says **Show to players** and **Hide from players**.
- In the roll window **Feature dice** are rows like the others, with the die's symbol, the name and a switch.
- **Remember me** on the sign-in page is on to begin with.
- Players and spectators no longer find a campaign's token pictures and sounds in the asset library and its pickers, except those they uploaded: the names told them what is to come. The map still shows the pictures, and the music still plays.
- The panels beside the table's tabs and the Library's sheet open and close with a short movement, and what a panel shows fades in from one tab to the next. With reduced motion on they change at once.
- While nothing plays, the **Music** button in the table's top bar is the music note alone, and thin lines part the bar's groups of buttons.
- Changing tabs at the table and opening the map's tools answers much faster, above all on a tablet: a press shows at once, a tab draws only its own panel and not the whole page and the map, and the browser no longer works out the styles of the whole page at every press.

### Fixed

- The heads of panels, cards and pages have even distances, a tablet's most of all: the panel's title stands as far from its grip as from its line, fold buttons and closing X stand in one column everywhere, the way back has the same air on both sides, and a notice that fits on one line stays on it. The campaign's name stands on up to three lines in the table's top bar, and the bar at a token keeps clear of the notices.
- A window with something typed in it no longer loses the text to the browser's **Back**, a reload, Escape or a press beside it: every dialog with text fields asks first, in the same words.
- Even distances between symbols, words and lines in the spell filters, the token list, the invitation window, the party overview, the theme settings and the attack's switches, which wrap on a phone without touching the line below. The **Backstory** label stands on the middle at every width.
- With **Roll real dice** on, or in a campaign on **Hybrid**, the app no longer rolls a player's saves without asking: the one in a creature's hit, in an area or beside a creature with an aura, at a turn's start or end, against a ward, at 0 hit points, in extreme weather, on a march, between adventures and against a sentient item. The player types the number, and what the save decides waits for it. The DM can have the app roll it, skip the save of a hit, or settle another by hand.
- A creature that comes back from another plane no longer lands on an invisible player character whose token names neither its player nor its side. Where two creatures stand on one place after a return, the DM is told which.
- On a phone the map takes the free room between the top bar and the target bar while a target is chosen, with whoever can be taken in sight. It stayed at the top of the screen, its far creatures under the bar.
- The first step of the character builder is marked done once something is chosen on it, and the menus of tokens and doors on the map are menus for screen readers too.
- The **Party** tab shows a character's new level, class and name at once. It kept the old ones until the page was loaded again.
- The X of a folded stat block closes it again. It opened the block instead.
- On the 5E sheet a spell that cannot be aimed on the map, such as Sleep, no longer says its damage was rolled when it was not. A spell that was refused offers **Try again** in place of **Cast on 0**, and Slow reads −2 AC, not +-2.
- A new blank 5E sheet works Armor Class and speed out from the scores and the armor filled in. It kept Armor Class 10 as if somebody had typed it, until **Back to Armor Class** was pressed.
- 5E: Magic Missile is aimed on the map: a target for each dart, no attack roll and no save, one damage roll for all darts, and the slot goes only once it is cast. Shield stops it, each dart asks for a concentration save of its own, and real dice, the automation modes, creatures that cast it and **Undo** work with it.
- 5E: a Wizard with Sculpt Spells is asked whom an evocation spell spares once its area is placed, from the creatures in it they see. The DM can correct it on the card until the result is applied.
- The DM's **Undo** of a hit brings back the concentration its failed save had ended, with its effects, areas and summoned creatures and the rounds left, however the save was answered. It came back only where the hit took the caster to 0 hit points. **Apply again** ends it without a new roll.
- An opportunity attack comes up also where the creature climbs or sinks on its way through the reach (5E). Only the two ends of such a move were looked at.
- A character sheet whose species and class only just fit beside the head's buttons no longer trembles: the head measured itself again in every frame, which also cost battery.
- A menu that opens upwards near the lower edge of the screen no longer covers the row or button it belongs to, in the Party and on the character sheet.
- Words in tabs and buttons keep at least 8 px to the edge of their own field: **Handouts** in the table's tab column and the open tab on a phone, the filters of Handouts and Notes, **Choose** and **Change** on a phone's character sheet, and the buttons beside the hit points.
- Character templates: the first line of a description is no longer cut off at the top
- Create map, Party overview, token roster and the token card: the last uneven gaps above headings and under names are gone
- The Library's list of items ends with the SRD credit where it shows SRD items, as the spells and creatures do.
- On a phone the map no longer moves under your finger as a notice comes up or grows while you choose a target.
- The dice of a creature's own features and reactions go to those who are sent the creature, and name the feature only where all of them are. Who lost sight of a fight before a d20 was rolled again reads the second one in no log, history or summary either. For the DM such a roll is no longer marked as theirs alone, and opens no **Secret roll** window.
- A review of what is new since the last one: the DM of a practice campaign, which everybody may have, is shown no random table of a book marked **DM only**; an item a feature makes is read from the library as the sheet's own player may read it, also where the DM presses the button; importing a campaign archive takes no longer for the maps it only names.
- **A creature no longer lies under its own stat block.** When you press a token, the map moves where the block would cover it, so the creature and those beside it stay in sight to be chosen as a target. A phone shows the block's head alone and stays where it is.
- Where the guides were right and the app was not: a **Hunting Trap** and a **Climber's Kit** are used on yourself without asking for a creature, **Esc** puts the **Measure** tool away, **Cancel** in a sheet's editor asks before it drops unsaved changes, and rolls from a 5E sheet's own page reach the table during a pause. Players see no wall lines while **Dynamic lighting** is off, only the doors and windows. **Import book** says why it refused the first three entries, and **Export campaign** says before the download starts that the files are over the limit, with their size. **Travel day** and **Days of downtime** open without a wait.
- The **View** and **⋯** menus at the top of the table, and the cards beside the map's tools such as **DM tools** and **Grid**, open in front of the table's cards, which could cover them.
- On a touch screen the one-time hint at the map tools waits while a question to you is open, which could lie over it.
- A database migration that stops half-way, on a full disk for example, is undone as a whole. Its first steps stayed before, and the next start could not go on even with the cause removed. The backend's log now names the migration that stopped and the command that lets it run again, and says when the disk is full.
- Restoring a backup on a server just set up no longer mixes the SRD library still being imported into the restored one, and waits for what the server was still writing, such as explored ground.
- A gallery picture shown to named players is no longer shown to one who left or was removed and comes back, as it already was with documents.
- A character that leaves a campaign or is deleted takes along the time still counted for it there, such as the hours until it wakes.
- **Days of downtime** sent again after a lost answer say whether the time passed, and can always be sent again.
- A random table's result, an attack, an item or a healing feature counts once even if something fails right after it. The app says that it counted in place of "Try again".
- The character builder makes one character of two presses or two open tabs, and names the spells a class from another book does not have.
- **Undo** in the **Lights** tab changes only the lights it is about, so what another DM changed at the same moment stays.
- A spell such as Bless keeps its number of targets when the connection is bad.
- A player is told what a hidden trap did to their creature, such as falling prone in a pit, once the trap itself is shown. It stayed DM only even after the DM accepted it.
- An opportunity attack hits a creature that steps into the dark or behind a wall as it leaves the player's reach. It was offered and then refused with "Token not found".
- **Help** against a creature gives its advantage to the ally it names, no longer to whoever attacks first. A magic weapon of the SRD whose name has no bonus, such as Flame Tongue, counts as magical against resistances when it is a typed attack too.
- A placed light keeps its reach in feet when the scene's feet per square change, as tokens and the lights they carry do. The light presets follow the scene's scale, and an open light or trigger shows its new size at once. Back on the old scale a light is the same as before, also a very small or large one.
- Two pages that change the sheltered areas of one scene at once no longer undo each other.
- Deleting an account at the moment it accepts an invitation or joins by a link no longer ends in a server error: whichever came first counts.
- A player can no longer read the name of a token picture or a sound from the DM's own library by asking the server for it directly.
- A full reset of the practice campaign closes the attack cards, save prompts and reactions still open on everybody's screen.
- A token linked to a character no longer shows old hit points of its own in the initiative order.
- **Picture in the card**: a framed picture stays under the pointer from the first drag instead of jumping, and can be moved to either side of a wide card.
- A character draft that moves to another book's species, class or background says so, and drops only the choices that book does not have.
- **In several books** in the admin's library: the open menu is as wide as its field, and the line above says that each player picks the book.
- A token that grew to three or more squares a side beside a locked door moves in its own room and does not get past the door. Getting on a mount is stopped by walls and locked doors as a move is.
- A rest from the DM's card counts once even where the server restarts between the save and its answer, and with nobody on the map the card goes to the character played last. Needs a database migration.
- A scroll of a spell your domain, oath or other class feature keeps always prepared is read as one of your class's spells, on the class's list or not.
- **Invite player** counts only those who joined with the link, not somebody who declined or whose account was deleted; names a place held for an approved account; and no longer promises an account where the server lets the link create none. Needs a migration.
- In the **Party** tab the menu of a character says **Remove character from campaign**, apart from removing the player.
- A roll that players read no longer counts or names a creature one of them is not sent: an ally for a trait such as Pack Tactics, a creature whose aura or spell asks for the save, or one a feature names. The DM is told what was left out.
- A d20 that a feature rolls again, or an extra one for an attack, goes to those who read the first roll, in the log and the dice history too, and names the feature only where all of them are sent its creature.
- A character's save at a turn's end, against an aura or against a ward such as Sanctuary goes to those who are sent the character, as a zone's save does, so a spectator or a player who sees neither creature no longer takes a feature's dice or an aura's disadvantage out of it. Dice and disadvantage against one creature now also count in a contest, in the grappler's check against an escape, in a save against a ward and in one against Turn Undead. The DM is told of half cover that is left out, and an effect only the DM knows of no longer picks the ability of a save players read.
- In every search field the words keep the same distance from the magnifying glass (they nearly touched it on wide screens), and letters appear as they are typed while a long list of items, spells or creatures still filters. A name that wraps to two or more lines keeps its distance from the edge of its opened row.
- On a phone or tablet the table no longer stops with an error when a concentration save and its character's sheet show up at the same moment.
- The cleric's spell list holds the SRD cleric spells only, so the character builder no longer offers the spells of every domain; those of the chosen domain are given as before. A spell the character has already reads **Chosen** or **Given** in place of **Add**. Needs a migration.
- Asked to act with, grapple with, or have an area follow or be held by a creature a player is not shown, the server answers them as for one that is not there. The DM setting off a trap that is not on one of their campaign's maps is told so.
- In the character editor on a phone, **Character** no longer runs to the edge of its highlight.
- On the printed sheet the circle to tick stands level with the shield and the word beside it, a weapon’s name keeps the baseline of its table row at every zoom, and a negative modifier is written with a real minus sign.
- Painted difficult terrain stays on the picture when a square map's grid or size is changed.
- A spell readied with a feature's free use ticks that use (or pays its cost, and takes the pact slot it needs), as the campaign's rule for spell slots says.
- The dice effects add to a save, a check or a concentration save are listed in the order the effects were put on.
- The sheet's "..." menu stays on the screen where the character's name is short: it opened past the left edge, with "Level up" and "Edit" cut off.
- A class whose book writes "All simple weapons" or "All martial weapons" is proficient with them: the sheet left the proficiency bonus off their attacks. Sheets made before are right too.
- **Create character** opens after a library list was shown in the same visit. It ended in "Something went wrong" there.
- **Open** on a character of the dashboard opens that character, not the list. The window that creates an account no longer says its owner chooses the password where they are mailed a temporary one.
- The printed pages for your things are headed **Inventory**, as the app's tab is, and are calmer: **Weapons and Armor**, **Potions and Scrolls**, **Magic Items** and **Gear**, one head to each group. Weapons and potions are tables with column heads (**Equipped**, **One-handed**, **Two-handed**, **Properties**, **AC**, **Value**, **Weight**; **Used**, **Effect**, **Value**, **Weight**), the columns parted by short lines: a die stands in the column of the hands that swing it, a versatile weapon's larger die under **Two-handed**, written and empty rows look alike, and a row with more to say grows. **Gear** stands three to a row under its own heads. The circles for what is used up stand in the first column, no longer beside the name.

- A trait of a species that several books add to (a halfling's **Brave**, with three halfling entries) finds its text in the book that has it, where the sheet and its print said "The library has no text for this."
- **Delete campaign** in the campaign settings stands as far under the last row as every other group does.
- A character in no campaign gets spells and items from the library in the editor, too, and saving or cancelling the editor's own page leads to the sheet instead of a card to look at.
- On paper the spell cards' labels and the table heads keep room at their sides. In Safari with the page zoomed out, which lifts small type to 9 px, the print preview wraps and parts its pages as the paper does. The Treasure is a table like the others (item, value), and an item's symbol stays beside its name and small print when a long text follows.
- The night scene's tower stands in the free room at the board's left on wide screens, on every page at the same place.
- Printing from Safari with the page zoomed out no longer puts an empty sheet behind every page. Safari no longer crashes when printing while the sheet is open in another tab (over https). The number of pages for notes can be chosen, 0 to 4.
- Every printed page has its number: the d20 of the log among the symbols at its foot (past page 20 too), without artwork a plain figure.
- The print preview is the printed page drawn smaller: its lines break where the paper's do, so no last line is stretched any more. The pages are drawn once, when every text is there.
- On paper a word with a symbol is hyphenated like any other, a spell moves up where a page would stay half empty, a long item text goes on over the page's end, Gear has a Value column two to a row, tables in item texts are centred, and a thing kept by its plain name takes price and weight from the library.
- A cantrip kept as a bare name opens with the library's text on the sheet, too.
- The print page: a cantrip kept as a bare name prints with its text, "Room to write" answers in Safari within a second or two instead of six on a full caster's sheet, and the Inventory follows on the page before with a long scroll or potion no longer taking its whole group to a page of its own.
- Opening or closing the campaign settings no longer loads the whole table again, which blanked the map, and no longer empties the campaign's description or says that its name cannot be empty.
- The printed **Spellcasting** stands in tiles over the whole width, built as the abilities are, with **Spell Save DC** and **Spell Attack** written out; three casting classes and more have a table.
- The print page starts with **Both** for a character with spells, tables in a printed text have lines and air between their columns, and the sheet menu's button no longer lights up into the class line under it.
- The printed sheet and the form PDF of a character in no campaign give the text of every feature from your books, where they said "See Halfling in the character options." The form PDF does so for characters in a campaign too.
- On a phone, the Draw card can no longer be pushed sideways.
- On a phone or tablet, a Library list no longer jumps by the height of the panel's header whenever scrolling changes direction: the rows stand still while the header comes and goes. On Scenes the search row scrolls with the list, as in the Library.
- A sheet whose form names no creature of the library no longer takes the numbers or the picture of an unrelated one.
- A saving throw that nothing decides no longer changes hit points on its own. Where neither the spell nor the area says what a passed save leaves of the damage, the half stays a proposal and waits for the DM's **Apply**, also with **Effects on others** on Auto. The other targets still take theirs at once. The same holds for the damage of a zone whose save has no DC. The DM's card says which half is a guess.
- A player can no longer ask for the bare effect of a spell that needs a saving throw or an attack (Hold Person): the server refuses it.
- A feature whose own mapping gives its uses only from a later level gets them on levelling up to it, and offers or accepts nothing that spends them before that.
- On a small screen, the notices at the table no longer cover the top bar while a page's reminder stands above it, and the offer of the tour no longer lies over an open window or beside the map tools' own hint.
- The Scenes list leaves a scene's name more room: where the panel is narrow, its button says Show. What stands in no folder comes first in **Scenes** and **Notes**, as in **Handouts**, and a folder's menu opens by right-click, press and hold or the menu key.
- **Create campaign** starts with 5E chosen, and every window asks the same before it drops what you typed: "Discard changes?"
- The second lines of the Party tab have their dividers again, and the mark of a hidden creature in the dice log stands clear of its name.
- Boxes too narrow for their words. A menu that is wider than its field ends at the field's edge, and a long name in a menu wraps instead of being cut off. The menus **View** and **More** of the top bar open over the prompt cards, and the time of day card ends inside the window. On a phone the **Rules** of a campaign no longer scroll sideways (the **Initiative** choice is a menu now), and **Damage**, **Place**, **Delete** in Mapmaker and the mood buttons have room for their words. Long tags and the player of a token are shown in full. The rectangle of **Draw** and **Mapmaker** is called **Box**, as in **Fog**. In **Invite player** and other windows the values of menus under each other stand on one line, and the rows under the search have the same lines and space as everywhere else.
- Even spacing through the app: the same air above and below the lines between rows, and the same distance from a text, a row or a closed group to the next heading, among others in the libraries, the character creator, the token window and the cards for a contest.
- A reset of the practice campaign, or of its fight, takes every attack off the table: cards that say what was not set, a hit that waits before its roll and the outlines of casts stayed until the page was loaded again.
- The name of a class feature nobody typed vouches for an option of a **DM only** book only where it is a whole part of the name, not one word of it.
- A concentration save the DM rolls in secret is the DM's alone. The player was sent the total, and a failed one was offered on their sheet or ended the spell. Now the save only goes from the sheet, as when the DM puts it aside, and the DM ends the concentration or lets it go on.
- Taking a hit or a cast back also takes back the effect that one of your features set at that moment, such as a bonus for bringing a foe to 0 hit points. An earlier one it took the place of returns.
- An effect whose hit was taken back stays away: after a restart of the server too, when the DM undoes or applies a later hit, and when a save for it is answered only afterwards. Taking back a siege weapon's shot ends such effects as well.
- The head of a 5E sheet shows what is there when the library's answer lacks a part.

## [2.0.0] - 2026-12-27

### Upgrading from 1.2.0

Take a backup first: `./backend/scripts/backup.sh` (the database and the uploaded files). Then update as under "Updating Mistwarden" in `docs/DEPLOYMENT.md`. The database migrations run by themselves on the first start. Until step 1 is done, do not hand a campaign's GM seat to someone else.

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

Going back means restoring the backup, not only checking out the older code: an older version does not know what this one saves, and refuses or drops parts of a sheet, and overwrites the ground players have explored. The commands are under "Going back to the version you came from" in `docs/DEPLOYMENT.md`; from 1.2.0 the version to check out is `v1.2.0`.

### What Mistwarden can do now

Mistwarden 2.0 is a virtual tabletop you host yourself, for playing by the SRD 5.1 rules, with simpler sheets for other games.

#### Character sheet

- A new sheet for 5E characters that opens beside the map or on a page of its own, on phone, tablet and desktop.
- On a wide screen a character's own page uses the full width: tabs with their groups side by side, and a head that stays as one line with the hit points while you scroll.
- Armor Class, speed, initiative, attacks, spell slots and how many spells can be prepared are worked out from the character. Armor Class, speed, initiative, attacks and spell DCs show where they come from.
- Features keep count of their uses and have Use buttons; items, charges and active effects work from the sheet.
- SRD class features act by themselves where the app has a rule for them. For the features and feats of your own books an administrator imports rules (**Administration**, **Library**, **Feature rules**): extra dice, rerolls, reactions, auras, bonus attacks, maneuvers, metamagic, spells from another list, healing, a push on a hit, a state against one named creature. What stays by hand is said on the row of the feature.
- A character in another form (Wild Shape, Polymorph) has that form's sheet.

#### Building and levelling

- A guided character builder, and a level-up assistant that can be undone, with DM approval if the campaign wants it.
- Multiclassing and feats; choices are asked where a feature is gained, and a known spell can be swapped.
- Classes, species, backgrounds and feats from the SRD, and from books an administrator imports.
- With an AI provider set up and **Players may use AI writing help** switched on, players can ask for a backstory while building a character, or for a session summary in their notes.

#### Combat and the log

- Choose targets on the map or in the turn order; the server rolls the attack, damage and saves. What the DM's creatures do can be applied at once; what a player rolls waits for the DM's **Apply**.
- Cards ask a player to react, for example with an opportunity attack, Uncanny Dodge or Counterspell.
- The turn shows what is left of action, bonus action, reaction and movement, with Dash, Disengage, Dodge, Help, Hide, Ready, grapple and shove.
- The DM asks for checks, compares Stealth, handles surprise and group initiative, goes back a turn and awards XP.
- Death saves, stabilising, revival, resistances and immunities; cover and flanking as optional rules.
- One log holds the rolls, the fights and the messages.
- Results and saves nobody answers close as "Not answered" after a day or when the session ends, and nothing of them is applied.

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
- A creature's hit can leave a lasting change on a 5E character, such as a wight's Life Drain, a shadow's Strength Drain, mummy rot or lycanthropy. The DM can give one by hand, too, from the **Effects** tab or the token's menu. A rest ends what a rest can end, Greater Restoration and Remove Curse end what the DM chooses, and the DM ends the others on the **Effects** tab.
- Time passes by minutes and rests, with days of travel, food and water, and downtime.

#### Map, fog and walls

- Upload a map or draw one in the Mapmaker, on a square or hex grid that can be fitted to a printed one.
- Fog of war, walls, doors, lights and senses decide what each player sees.
- **Light cuts through the squares.** The circle of a torch, the cone through a door and the shadow behind a corner keep their exact shape, in sight and in what a player remembers, with nothing behind a wall and with soft edges in every browser. Ground remembered before the update stays as whole squares.
- Panning and zooming are smoother and follow the finger, mouse and trackpad. On a phone the map tools stay in one column meanwhile.
- Secret and stuck doors, traps that can be found and disarmed, objects that can be broken, and conditions of a scene such as heavy rain.
- Measuring, pinging, a laser pointer, drawing, difficult terrain, water, climbing, swimming and flying.
- The DM can look at the map the way a player sees it.

#### Library and own books

- Creatures, spells, items, character options and roll tables in one library, with treasure handed out from a table.
- Search and filters scroll away with the list, and **Back to top** brings them back.
- Import your own books from Markdown or JSON; features of those books can be given rules of their own.
- Each campaign picks which books it lists, and can use the 2024 exhaustion and one spell slot per turn. A 2024 surprise or grapple is rolled by hand.

#### Notes, handouts and printing

- Handouts hold pictures, documents and lore, shown to everyone, to chosen players or to nobody.
- Private notes and session recaps, with AI writing help if set up.
- Print a 5E sheet and spellbook or a blank sheet, or save them as PDF; an administrator can supply a form PDF.
- The print view shows the paper as large as the room allows, beside a column with what to print. The pages come out the same on a phone as on a desktop.

#### Playing at the table

- Choose how much the app does: Digital, Hybrid, Table or Custom, rule by rule.
- At a table with real dice, players type what they rolled.
- Invite players, make any of them a spectator, hand the DM seat to someone else, or leave a campaign.
- **A stand-in for a player who is away.** The DM names another player in a character's menu in the Party tab, for the session or until they end it. The stand-in plays the character's sheet and token as its player would, and nothing of it stays when it ends.
- The DM marks a character as a player character or an NPC from its menu in the Party tab.
- The last session can be reopened, and the time in between does not count toward its length.
- Music, playlists, weather and time of day for the scene.
- A guided tour and a practice campaign to try the tools.

#### Look

- A near-black theme by default, three more and a custom one; the other thirteen older themes are replaced by the closest of these, light for light and dark for dark.
- One set of dice and symbols across the app, with room for the map on wide screens and layouts for phone and iPad.
- The start page shows the campaign last played as a large tile over a new night scene.
- Rows open and close with one short movement, and at once with reduced motion.

#### Safety and hosting

- Runs on your own server with Docker, with two-factor sign-in, an admin panel, backups and campaign export and import.
- An optional MCP server lets an AI assistant build scenes in a campaign and, if switched on, help run the game. It also fits a map's grid to its picture, sets traps and triggers, paints difficult terrain, keeps playlists and moods, gives creatures a picture, and reports what players are sent of a map.
- Security: a creature under the fog of war is no longer sent to players' browsers or given away by the turn order, and players can only target what their map shows.
- Security: hidden effects and hit point changes stay with the DM, and a hidden token name no longer gives away its character sheet or name in rolls and chat.
- Security: rolls and saves the server makes for the DM's creatures, zones and traps no longer reach other players, also after the DM seat was handed over.
- Security: an area's save DC, a push's chat line and a player's AI session summary no longer tell players what they may not see.
- Security: an asset's tags are shown only to its uploader, the campaign's DM and administrators (everyone for global assets).
- Security: the Asset Library and the token picker list the pictures of the creature library only to users who run a campaign. A figure on the map still shows its picture.
- Security: `mysql2`, which the `prisma` command line tool brings along, is pinned to 3.26.1 (GHSA-f763-mv98-7rv9).

#### Fixed since 1.2.0

- A server set up before this release can import the SRD weapons, armor and magic items, and update imported SRD creatures.
- SRD spells such as Haste no longer ask for a saving throw they do not have, once the SRD spells are updated.
- Conditions, exhaustion and critical hits follow the SRD more closely.
- A roll the server refuses no longer switches **Secret roll** off.
- Flaming Sphere is 5 feet across on squares of 10 feet too.
- A browser that had kept the old browser icon loads the new one.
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
