<!-- This file holds material under the ORC License, beside CozyVTT's own text under the AGPL-3.0. -->
<!-- See GAME_CONTENT_NOTICES.md for the notice and credits. -->

# Mistwarden DM Guide

So you're running the show as the Dungeon Master, the DM for short. Welcome to the DM side of Mistwarden — where you get all the tools to build worlds, set the atmosphere, and guide your players through whatever story you have waiting for them.

This guide focuses on DM-specific features. For general platform features (character sheets, dice, chat, etc.), refer to the [User Guide](USER_GUIDE.md).

---

## Table of Contents

1. [Creating and Managing Campaigns](#creating-and-managing-campaigns)
2. [Preparing Your Maps](#preparing-your-maps)
3. [Setting Up Tokens](#setting-up-tokens)
4. [The Creature Library](#the-creature-library)
5. [The Spell Library](#the-spell-library)
6. [Entries Only the DM Sees](#entries-only-the-dm-sees)
7. [The Item Library](#the-item-library)
8. [Saved Tokens](#saved-tokens)
9. [Campaign Export & Import](#campaign-export--import)
10. [Managing Your Players](#managing-your-players)
11. [Running a Session](#running-a-session)
12. [Combat and Initiative](#combat-and-initiative)
13. [Fog of War](#fog-of-war)
14. [Walls & Dynamic Lighting](#walls--dynamic-lighting)
15. [The spirit layer](#the-spirit-layer)
16. [Atmosphere Controls](#atmosphere-controls)
17. [Session State and Continuity](#session-state-and-continuity)
18. [Tips and Best Practices](#tips-and-best-practices)

---

## Creating and Managing Campaigns

### Creating a Campaign

From the **Dashboard**, click **Create campaign** under **Your campaigns**. Where the page says **Ask your DM for an invitation.** instead, only administrators create campaigns on your server. Fill in:

- **Campaign name** — The title your players will see
- **Game system** — The rules you're playing under.
- **Description** — A brief blurb about the campaign (optional but recommended)

Click **Create campaign** and you're taken directly to the campaign page.

*Screenshot pending — Campaign creation modal.*

### Campaign Settings

Once inside the campaign, choose **Campaign settings** in the top bar (a gear, on a phone **⋯ › Campaign settings**) to open the page over the table. It has two tabs, **Campaign** and **Rules**, and saves every change at once, a text or a number when you leave its box. **Campaign** holds:

- **General** — the **Name** and **Description**
- **Chat and players** — **Show older messages to new players** decides whether players and spectators read the chat and dice log from before they joined. It is off in a new campaign and on in one from before this setting. Whoever left and comes back always reads what they wrote, rolled and were whispered, and you read everything. **Message cooldown**, off by default, makes everyone, you included, wait between messages, for the **Seconds between messages** you set (1 to 300). While someone waits, a line above their message box counts down, such as "Wait 5 s before sending another message." **Players may use AI writing help** can be switched on when the server has an AI set up, with a limit of **Drafts per player per day**
- **Members** — everyone in the campaign, with **Invite player** as the last row, the role picker that makes a member a **Player** or a **Spectator** (see [Changing a member's role](#changing-a-members-role)), and a **⋯** menu with **Make DM**, which hands the DM seat on (see [Handing the game to someone else](#handing-the-game-to-someone-else)), and **Remove** (see [Removing a Player](#removing-a-player)). The ring round each member's picture is their color (laser pointer, pings, new drawings): everyone gets one of their own on joining, and you can change any of them with **Color** in their **⋯** menu (a player changes their own under **⋯ › Members**)
- **Invitations** — the players you have invited who have not answered yet, each with an **×** to withdraw the invitation. Point at a row for the date it runs out
- **Export** — **Export campaign**, with or without the audio (see [Exporting a Campaign](#exporting-a-campaign))
- **Delete campaign** — shown only to the campaign's owner (whether or not they are still its DM) and to administrators. The button works once the campaign's name is typed to confirm. It deletes the maps, tokens, chat history and session records. Characters stay with their owners, and each uploaded file moves to the personal library of whoever uploaded it

The **Rules** tab holds the rules of the table, in one column. **Search rules** at its top finds a rule by any word of its name or its description, in the folded groups too.

1. **Before the first session** is what to look at first. **How you play** sets the whole automation with one press: **Digital** (the app rolls and applies every rule), **Hybrid** (dice at the table, the app keeps slots, uses, durations and saves in step) or **Table** (the app is only sheet and map). At a table with real dice each player switches on **Roll real dice** in the menu of their own sheet. They can still attack a creature on the map: they type what the dice show, the app adds the bonus, and the log says **typed** beside the roll. Your creatures' attacks are rolled in the app. The message that follows a press on **How you play** has **Undo**, which brings back the settings you had. Below it stand **Player results**, **Books in this campaign** (press the row for its books and **Book editions**), **Leveling**, **Ability scores** and the three switches for what players see.
2. **Common choices** are the rules many tables settle sooner or later. A rule that needs another stands under it, such as **Free feat at level 1** under **Feats**. **Cover** and **Instant death** are basic rules of the SRD, yet off until you switch them on.
3. **For experts** holds folded groups: **Combat**, **Spells**, **Rests and checks**, **Characters**, **Map** and **Automation in detail**. A group's head says how many of its rules you have changed, such as "2 changed".
4. **House rules** come last.

A link such as **Automation, Opportunity attacks** in a note at the table opens the tab at that rule. Among the rules:

- **Players may draw**, under **Common choices**, on in every campaign until you turn it off (see [Drawing on the map](#drawing-on-the-map)).
- **Player results**: when a player's attack, spell or feature takes effect. With **Wait for the DM**, set in every campaign until you change it, you press **Apply** on the card. With **Apply at once** the damage, the healing and the effects go on by themselves, after every reaction has been asked and answered. A spell that needs concentration goes on once the caster's sheet holds it. What the app cannot decide still waits for you: a creature without an Armor Class or a saving throw, defenses it cannot read, the player's own word on what the creature is (Divine Smite), a spell you judge (Heat Metal), one that harms without a save or an attack (Sleep), one that names whom it works on where the target is not known to be such a creature (Hold Person on a beast or on a creature without a type in its stat block; a spell that is not the SRD's always waits where its text names a creature type), one the library has no entry for, a new form, and any target the player does not see. **Apply at once** trusts your players' dice: the app compares a roll with the Armor Class or the DC, but never the dice and bonuses with the character sheet, in the app as at the table. Nor does it check a spell's range, the size of its area or how many targets it allows at its slot. Nothing goes on by itself while **Effects on others** or the attack damage is on **By hand**. The presets leave the switch as you set it.
- **Creature size from stat block**, on in new campaigns (see [Creature size](#creature-size)).
- **Players read book texts**, off at first: whether players may read the texts of imported spells, classes, races and feats.
- **Instant death**: damage that takes a character to 0 hit points with their hit point maximum or more left over kills them. Off at first, and you decide.
- **Material components**: whether a spell needs its materials from the inventory. **Off** asks for none, **Costly** for those with a price or that are used up, **All** for every material, with a component pouch or focus for those without a price.
- **A caster that cannot speak**: a creature that stands in a **Silence** area, or has **Gagged**, **Silenced**, **Mute** or **Unable to speak** typed as a condition or as an effect's name, cannot cast a spell with a verbal component. With **Effects** on **Auto** a player's cast is refused and nothing is spent; on **Suggest**, and for you always, it is a warning. If the area or the mark is hidden from the player, or the area follows a creature they do not see, their cast goes through and only you are told.
- **Initiative**, under **Combat**: **Standard** rolls a d20 for each creature, as the SRD does. **Fixed score** rolls nothing: 10 plus the modifier, 5 more with advantage and 5 less with disadvantage; a condition or an aura your players are not shown is left out of it, so set such a number yourself. **Sides** rolls one d20 for the players' characters with their friends and one for everyone else; a side is rolled once a fight, and only your rolling again for one that has its number rolls its side anew. **Weapon speed** rolls everyone anew as each round begins, adding for a small creature or a light or finesse melee weapon and taking off for a large one, a heavy or two-handed melee weapon or a loading ranged one; add a spell's level yourself. Under it **Previous turn** does not go back into the round before.
- **Morale check prompts**: a card reminds you of a morale check when one of your creatures falls to half its hit points or fewer. Nothing is rolled. Off at first, as a house rule.
- **Walls stop players' tokens**: on a scene with dynamic lighting a player cannot drop a token behind a wall (see [Walls and the players' tokens](#walls-and-the-players-tokens)). On until you turn it off.
- **Coins have weight**, under **Encumbrance**: fifty coins weigh a pound. It needs Encumbrance on.
- **Lasting injury prompts** and **Shock prompts**, under **Combat**, **Optional rules**, and off at first: a card for you alone as a character takes a critical hit or drops to 0 hit points, or takes half their hit point maximum or more at once and still stands (with a DC 15 Constitution save to ask for). A roll table of yours named **Lasting injuries** or **Shock effects** is offered on the card.
- **Mixed potions** and **Failed scrolls**, in the same place and off at first: a card for you alone as a character drinks a potion while another may still work, or as a Spell Scroll fails. Switching one on adds a table named **Potions mixed** or **Failed scrolls** to **Library › Tables**, unless you have one of that name. Its results are plain ones of the app's own, for you to change or replace. **Roll on table** on the card shows what happens, and **Apply** puts its damage or effect on the character. With **Effects** on **Automatic** the roll does both. The app does not read how long a potion lasts: it counts one hour of the time you let pass, and a healing potion is over at once.
- **Fortune dice**: each character has 5 plus half their level, new at each level. On the sheet's **Effects** tab **Use** spends one and rolls a d6 to add. **Turn a failed death save** spends one to make the failed save just rolled a success, and only that one: a failure from damage, one that stood before, a natural 1 (two failures) and a third failure that has already killed are not turned, and neither is a save once anything else changed the sheet, the server restarted, or death saves are marked by hand. You set the count there.
- **Crowd attacks**: open an attack on a creature's stat block, type the **Attackers** and the **Target AC**, and **Roll crowd damage** rolls the damage of as many hits as the odds say, rounded down.
- **Reloading and spray fire**: a weapon with the property **Reload (6)**, or another number, fires that many shots and then needs **Reload** in the inventory (the bonus action, or the action once that is used). One with **Spray fire** has **Spray**, which takes the action: select a creature, and ten pieces of ammunition spray a 10-foot cube around it (DC 15 Dexterity save or the weapon's damage; a player's result waits or goes on as their other results do). The sheet's attack rows do not stop a player whose weapon is empty; the player is told.
- **Facing**: an attack from the quarter circle behind the way a token faces (turn it with the token menu) has advantage. A token never turned faces up. Square grids only.
- **Optional class features**, under **Characters**: features a book offers a class beside its own or in their place, taken at level-up.
- **House rules**: up to ten moments of your own rules, such as a creature falling to half its hit points, a critical hit, a large hit or the end of a turn. **Add house rule** asks for a name, when it fires, for whom, and if you like a saving throw, a random table and a note. The switch beside a rule turns it off without losing it. Players see none of them.

*Screenshot pending — Campaign settings panel.*

The settings page closes with **Escape** or the **×** at its top (at least 44 pixels square), and you are back at the table as you left it. The **Music** panel closes the same way, or with a click outside it. While either is open, Tab moves only among its controls. A window it opens, such as **Invite player**, closes alone on Escape and leaves it open. The token editor is a card beside the map and closes with **Escape** pressed inside it or its **×**. The map stays usable meanwhile.

The **Scenes** and **Library** (**Tokens** with **Manager** and **Saved tokens**, **Creatures**, **Spells**, **Items**, **Options**, **Tables**) panels open in the panel beside the tab column on a wide screen, where the map and the tabs stay usable: **Escape** inside the panel or the button at its top right closes it, and the tab that was open shows again: the button reads **← Initiative** (the name of that tab), or shows the fold icon when no tab was open; pressing a tab shows that tab, and pressing **Scenes** or **Library** again closes it and folds the panel (**Library** reopens on the sub-tab you used last). On a tablet or a phone they open as a sheet over the map, which also closes on a tap above it or the browser's Back.

### The guided tour

**Tour**, in the **⋯** menu of the top bar, walks you past the tools you run a game with: the map, the grid, fog, walls and doors, lights, tokens and giving one to a player, initiative, dice and chat, time and rest, spell areas, pressing a token, choosing a target, **Place area**, **Handouts**, **Scenes**, **View**, starting the session and **Display on this device**. On your first visits to a table on a device, a line offers it until you start it or close the line. It starts only when you press it. Each step rings the control it is about and opens what holds it first, such as the **Session** tab, the folded panel or **⋯** (on a tablet or phone it first folds a panel that lies over the map); a step whose control is not on screen shows its card without a ring. The ring lets presses through, so the control can be used with the tour open. **Next** goes on, **Back** goes back, and **End tour** (the **×**) or **Escape** stops it. The arrow beside **End tour** folds the card to its two buttons at the left edge of the screen, out of the way of a panel or a dialog, until the next step. The step you are on is kept on this device, so a reload comes back to it.

In a campaign of your own the tour only explains. In your practice campaign each step also asks you to try the thing, with **Done** and **Skip**.

### The table on a wide screen

On a screen 1,024 pixels wide or more (an iPad held sideways, a laptop, a desktop) the campaign page has three parts. Narrower screens keep the top bar and map and put the tabs in a dock (see [On a phone](#on-a-phone)).

- **Top bar**, two cards over the map: **Dashboard**, the campaign's title, then behind a line the session's state, the time of day and the weather. The state is a button from a tablet up: **Start session** while none runs, else **Live** or **Paused**, which opens the **Session** tab. On a phone it is a dot. Beside it stands a symbol with a word: the word is the time of day, the symbol the scene's weather, or without any the time of day's own (where the space is narrow, both symbols and no word). For you it is a button that opens **Atmosphere**, a card with the moods, the time of day and the weather (see [Atmosphere Controls](#atmosphere-controls)); players read it. The scene's conditions your players know of stand beside it. A connection status shows only while it connects or is down, with **Retry**. On the right: **Music**, a button with a music note (the note alone while nothing plays, then the track's name with a small moving level beside it), then icon buttons with thin lines between the groups: **View** (an eye: look through a player, or change what your own view shows), **Keyboard shortcuts** (a keyboard, on a wide screen) with **Campaign settings** (a gear) and **AI writing help** (a wand, when the server has an AI set up), and **⋯** (**Mapmaker** where the map offers it, **Tour**, **DM guide**, **Display on this device**, **Campaign info**, **Profile**, and what is not in the bar: **Keyboard shortcuts** on a tablet or phone, **Music** and **Campaign settings** on a phone).
- **AI writing help** (the wand): choose **NPC**, **Read-aloud** or **Notes**, say what to write and **Generate**. What is sent to the AI is your request, the campaign's name and its game system. The text shows as a preview, which nothing keeps until you choose **Insert into note**, which puts it at the cursor of the note open in **Notes** (greyed out while none is), or **Save as note**, which keeps it as a new private note. A card under the button; on a phone a sheet.
- **Left tabs:** **Sheet** (in a 5E campaign), **Party** │ **Initiative**, **Dice** │ **Notes**, **Handouts** │ **Scenes**, **Library** │ **Session**, in groups with thin lines between; **Library** has the sub-tabs **Tokens** (**Manager**, **Saved tokens**), **Creatures**, **Spells**, **Items**, **Options** and **Tables**. **Sheet** shows a character of the campaign. A tab opens its panel beside the column; press the open tab again, or the panel's fold button, to fold it away. The panel starts folded under 1,280 pixels and open from 1,280; each device remembers your choice.
- **Map rail**, on the map's right edge: from top to bottom **Hide tools** │ **Measure**, **Spell area**, **Ping**, **Draw**, **Laser pointer**, **Select tokens** │ **Active effects**, **DM tools** │ **Grid**, **Zoom out**, **Zoom in**, **Fit map**. The top cell, **Hide tools** (an arrow up), folds the rail away; **Show tools** brings it back. Folded, only that cell stands there, plus the cell of a tool that is on or of a card or popover that is open. The choice is kept on this device. **Grid** opens a small popover beside it; **Measure**, **Spell area**, **Draw**, **Active effects** and **DM tools** each open a card left of it, one at a time, and **Mapmaker** its panel. **Laser pointer** switches the laser on at once, without a card, and pressed again off; players have it wherever they may draw. On a phone the cards lie across the foot of the map. On a short screen the rail becomes two columns: the tools inside, the rest outside.
- **Token card**, at the map's bottom left: the picture as a banner (a press on it shows it whole), name and, where it has them, **HP**, initiative, conditions and effects of the token you point at, or of a selected one with neither a stat block nor a character sheet. A click on a token with one opens that instead (see [Stat blocks during play](#stat-blocks-during-play)). While you carry a token, **Carried** and the distance show there.

### Inviting Players

Click **Invite player**, the last row under **Players** in the **Party** tab, or under **Members** in **Campaign settings**. The window has two ways in: the invitation link first, and under it the search by name.

#### The invitation link

For a player without an account, or several at once, make a link:

1. Choose how long it is valid (**1 day**, **7 days** or **30 days**) and for how many people (6 unless you change it, 20 at most), then press **Create link**
2. Press **Copy** and send it to your players, or let them scan the **QR code**
3. Whoever opens it sees the campaign's name and yours, signs in or creates an account on the same page, and is in the campaign as a player. The window to choose or make a character opens next

The window says how many have joined with the link, which counts those who left again. Somebody whose account waits for approval is named beside that ("1 waits"), and so is the place of somebody approved who has not come in yet ("1 place held"). With every place taken it says "no place left". A place stays taken when somebody declines or their account is deleted; somebody who leaves and comes back by the same link takes no second one. **Campaign settings → Invitations** lists a link that is on, and pressing it opens this window. **Turn off** ends the link at once. A campaign has one link at a time: **New link** ends the one before. The link is shown only when you make it, since the server does not keep it in a readable form, so copy it then; later you can only turn it off or make a new one.

Treat the link like a key: anyone who has it can join until it runs out or is used up. When you remove a player, the link goes off by itself and the app says so; make a new one for the others. The player you removed cannot come back with that one either, only by an invitation by name. Somebody who left on their own can.

Creating an account this way works even when registration is closed on your instance, unless the administrator switched that off; the window then says that the link creates no accounts, and the player needs one first. If the administrator approves new accounts, the player waits for that first. Their place is kept, and the invitation is on their dashboard when they can sign in. Until then the window says how many wait for approval. If you are an administrator too, **Open Users** beside it leads to where you approve them. Once approved they can also open your link again; that takes no second place. To turn them away, withdraw their invitation under **Campaign settings → Invitations**, before or after the approval: that turns the link off as well.

#### By name

Somebody who has an account on this server can be invited by name:

1. Type at least 2 letters of their display name in **Search by display name**, then pick them from the people who match. The search finds anyone on your instance whose name contains what you typed, and who isn't already a member, already invited, or waiting for an administrator to approve their account. If their whole name is one letter, type that letter: a single letter finds only people whose name is exactly that letter. It shows at most 20 people; if there are more, it says so, and typing more of the name narrows them down. They must have an account first
2. Optionally switch on **Also email them an invitation**, then click **Invite**
3. The player sees the invitation under **Pending invitations** on their dashboard. It runs out after 14 days if they have not answered; after that, or once you withdraw it from **Campaign settings → Invitations**, you can invite them again

*Screenshot pending — Invite player flow.*

**About that switch.** It's off by default, and the invitation reaches them either way — the dashboard is what they actually accept from. Switch it on only when a nudge in their inbox is genuinely useful; if they're sitting across the table from you, it isn't. If your instance has no mail server set up the option is greyed out and says so, rather than pretending to send something.

The email's subject line names your instance and nothing else ("You have a new campaign invitation on Mistwarden"); the campaign's name, its description and your display name are in the body. Each DM can have the instance send 20 invitation emails an hour. Past that, **Invite** with the switch on says so and how many minutes to wait; switch it off and the invitation goes through at once, without the email.

The search deliberately shows display names and profile pictures and not email addresses, and lists nobody until you type, so running a campaign doesn't become a way to collect everyone's address or a list of everyone on the instance. Two people can have the same display name; their profile pictures are how to tell them apart, and if neither has one, ask your player which they are.

When a player accepts, they'll choose which of their characters to bring. Once they've joined, their character appears in the campaign roster in the **Party** tab.

**Spectators.** A member can also be a spectator: someone watching the game without a character in it. A spectator sees the map as a player with no token does, without the line telling a player they have no token to see through, can read and write in the log and ping the map, and keeps private notes and dice macros of their own, but cannot roll dice or initiative, move or edit tokens, or edit a character sheet at the table, not even through a token that still names them from when they were a player: such a token is treated as nobody's, so they see it as any other player would and it gives them no sight on a lit map. A character they brought while a player stays in the roster, but they cannot edit it while they are a spectator; you can. They can still add one of their own characters to the roster, take one out, or delete it. **Edit Token** and the **Add token** window offer only players as a token's controller. A token still naming someone who has since become a spectator, or left the campaign, says so in both (*not a player* in the Token Manager's list, *no longer a player here* under **Controlled by** in **Edit Token**), and they cannot move it; choose a player or **Nobody (DM controls)**. Everyone you invite joins as a player; to make someone a spectator, or a spectator a player, see [Changing a member's role](#changing-a-members-role).

### The Campaign Roster

The roster in the **Party** tab shows everyone in your campaign, under **Dungeon Master**, **Players** and **Spectators**, along with their characters. It is a quick reference during sessions for names, character names and party composition — and it is also how you get a player's character onto the map.

**Moving a token to another scene.** Switching scenes offers to bring tokens along, a token's right-click menu offers **Move to scene**, its **⋯** menu in the Token roster **Move to another scene**, and in the Token Manager the map icon (**Move to another scene**) opens **Move to which scene?**. A token that moves keeps everything about it: its type, who controls it, its darkvision, hit points, conditions, notes and stat block.

**Placing a character.** Drag any character from the roster onto the canvas, or right-click it and choose **Add to map**, which puts it in the middle of what your screen shows of the map, on the nearest free square. On a touch screen, drag it by the grip at the start of its row, or press and hold the row for the menu. Either works whether or not the character has a token picture: one without a picture is drawn as a dark disc with its class's symbol or its initial, the same as a creature with no art. The token is created as a **player** token, controlled by whoever owns the character while they are a player, so they can move it themselves; a character of your own, or one a spectator owns, is placed with no controller, so you move it. Only the controller can, and the map is drawn from the controller's point of view; change it any time in **Edit Token → Token → Controlled by**.

**Hit points and the character menu.** A character with hit points on its sheet shows a bar on its roster row and the figure at the row's end. Press the figure to change them. A player can on their own characters only. The row opens with a field, **Damage**, **Heal** and **⋯**. Type a number, then press **Damage** (or Enter) or **Heal**. Escape empties the field. **Damage** in 5E and Fantasy d20 takes temporary hit points first, as the rules do, and only what is left comes off the character's hit points, which stop at 0. A Horror d100 character's hit points go below 0 when the damage is more than is left, since its rules keep track of the number. **Heal** goes up to the maximum, and never adds temporary hit points. **⋯** has **Half damage**, **Temporary hit points** and **Set hit points**, which leaves temporary hit points as they are. Click a character to read its sheet, or right-click it (on a touch screen, press and hold it) for **View character sheet**, **Roll**, **Temporary hit points** (see [Granting Temporary Hit Points](#granting-temporary-hit-points)), **Edit character sheet**, **Add to map**, **Remove character from campaign** and **Make DM**. Remove character from campaign takes the character out of the campaign and leaves it with its owner; you can do it to any player's character, and the player can bring it back with **Assign to campaign** on their Characters page.

**What an ability score is made of.** On a 5E sheet, **Edit**, **Stats** and a press on an ability's name list its base and every bonus with where it comes from. A player in your campaign changes the base; you also correct a bonus, take it away or add one of your own with **Bonus with a custom source**. A corrected or removed bonus keeps a button back to what the rules gave. A bonus a player's save changes all the same is put back. Characters that join bring their parts as they are, so look at them then.

**Stacking tokens is a DM privilege.** Players are stopped from finishing a move on a square someone else is standing in — the rules say you cannot end your move in another creature's space, and the map now enforces it. You are exempt: place a rider on a mount, pile up a swarm or arrange scenery however you need to. A creature at zero hit points does not block anyone; it is drawn faded with a cross over it and can be stood on. Players only know a creature is down if they can see its hit points, so for them this applies to characters, their own tokens and creatures whose **HP bar for players** is on; a creature whose bar you keep off still looks standing to them, and still blocks its square, until you remove it. And if you do stack a token on top of a player's, they can still click the square and get their own token back.

**Who's actually here.** A small dot beside each person's name shows whether they're connected right now — green for in session, grey for not. It updates as people arrive and leave, so you can tell at a glance whether the quiet player is thinking or has dropped off. Someone with the campaign open in two tabs stays green until they close the last one.

This replaced the "X has joined the campaign" messages that used to appear in chat. Those fired on every page load and every momentary disconnect, so a player with a patchy connection could bury the conversation without saying a word. If your campaign still has a backlog of them, **⋯** (**More**) at the top of the **Dice** tab, then **Clear join and leave messages**, clears them for everyone — it only removes those notices, and leaves the rest of the conversation alone. Nothing was deleted automatically when you upgraded.

### When a player is away

Another player can play their character. Open **⋯** at the end of the character's row in the **Party** tab
and choose **Stand-in**, then the player and how long: **For this session**, offered while one runs, or
**Until I end it**. The stand-in then plays the character beside their own: its sheet, rolls, spells, rests and
inventory, its token with what it sees, and what the table asks of it. The player who owns the character keeps every
right, and prompts reach both; the first answer counts.

A stand-in cannot delete, copy or move the character, nor change its name, picture or levels, and never gets its
player's private notes. The Party tab and the head of the sheet say who stands in.

It ends with the session, with **End stand-in** in the same menu, or when the stand-in stops being a player here or the
character leaves the campaign. Reopening the last session brings back the stand-ins named for it.

### Handing the game to someone else

Sometimes the person running the game needs to change: you are handing a
campaign to a co-DM, you are stepping back but the group plays on, or you want
someone else to narrate while you play a character for a session.

Open **Campaign settings** and choose **Make DM** in the **⋯** menu of whoever
should take over, under **Members**, or in their menu in the **Party** tab. You will be asked to confirm, because it takes effect at once.

What happens:

- **They become the DM** and get the DM's controls — maps, tokens, fog, the lot.
- **You become a player** in the same campaign. You keep your characters and
  stay at the table; you simply stop having the DM's controls.
- **It happens live.** Nobody has to reload. If you are both in the session when
  you do it, the controls move between you there and then.
- **Owning the campaign does not move.** If you created it, you still own it —
  which means you can still delete it, and you can be made DM again later.

**A campaign has exactly one DM**, so handing it over is a swap rather than an
addition. If you want two people running a game at once, that is not something
Mistwarden does yet.

> **Getting it back.** The new DM can hand it back the same way. And if the
> campaign is yours — you created it — you keep a way in regardless: **Owner
> Settings** appears in the **⋯** menu of the top bar, holding the two things that stay
> yours, deleting the campaign and taking the DM seat back. So handing the
> game over can never lock you out of your own campaign. If you are *not* the owner,
> ask the new DM, or your instance's administrator can move it for you.

**Leaving a campaign you run.** The DM cannot leave a campaign, so hand the seat
to another member first; **Leave campaign** then appears for you in
**⋯ › Campaign info**, as it does for every player. Whoever owns the campaign
cannot leave it at all, since only the DM could let them back in: if it is
yours and you no longer want it, use **Delete campaign** at the end of
**Campaign settings** (**Owner settings** once someone else is the DM).

---

## Preparing Your Maps

Good maps make great sessions. Here's how to get them into Mistwarden.

### Uploading Map Assets

Before you can use a map in your campaign, it needs to live in the **Asset Library**.

1. Open the **Asset Library** from your dashboard
2. Click **Upload asset**
3. Choose your image file (JPEG, PNG, and WebP work great), at most 16,384 pixels on each side. An animated WebP map has limits on its frames as well (see [Asset Types](USER_GUIDE.md#asset-types) in the User Guide)
4. Set the type to **Map**
5. Set **Save to** to **Campaign** (shared with the campaign: its players and spectators see a map picture in the asset library only while the table is on a map using it) or **Personal** (private to you until the players are shown something that uses it)
6. Give it a descriptive name — you'll thank yourself later when you have twenty maps
7. Add tags if you like (e.g., "dungeon", "outdoor", "tavern"). The tag `mistwarden-drawn-map` is kept for maps drawn in Mistwarden, and the window does not add it
8. Click **Upload**

*GIF pending — Uploading a map to the asset library.*

### Adding Maps to Your Campaign

Once your map is in the asset library:

1. Inside your campaign, open the **Scenes** tab (on a phone **⋯ › Scenes**)
2. The **Scenes** panel opens, with the tabs **Scenes**, **Tokens** (the tokens on the map on screen) and **Templates**. On a wide screen it sits in the left panel slot beside the tab column with the **Scenes** tab lit; the button at its top right returns you to the tab that was open. On a phone it opens as a sheet
3. Click **+** (**New scene**) beside the scene search and choose **New scene**. In **Create scene** choose **Use a picture**, pick your uploaded image (or click **Upload New** to add one, choosing where it goes as below) and check the grid settings. Or choose **Draw a map** to draw one in Mistwarden (see [Drawing a map](#drawing-a-map)), or press **Use** beside a template on the **Templates** tab to start from a [scene template](#scene-templates)
4. The scene is now available to switch to at any time

**Where an Upload New picture goes.** The upload window offers two places for the map picture, and for the spirit layer picture, with a line under each saying what it means. **Personal** is selected at first.

| Choice | Who can see the picture | When you leave the campaign or delete your account |
|---|---|---|
| **Personal** | You, in your own library. Players see it only once you switch to the map, and whoever is the campaign's DM sees it on every map. | It stays yours, so the table loses it. Once you leave the campaign, nobody in it can load it, the new DM included: maps using it show "Failed to load map image" until the DM picks another picture in **Edit scene**. If you delete your account after handing the DM seat over, the file is kept, owned by no one: when this campaign is the only one using it, it becomes the campaign's own and the table goes on seeing it (if you are still in the campaign); otherwise nobody in the campaign can load it, and only an administrator can open it. |
| **Campaign** | You and whoever is the campaign's DM, in the campaign's library. Players and spectators see it there only once you switch to a map using it, and no longer once the table moves on. | It stays with the campaign, for the table and whoever runs it next. |

Handing the DM seat over and staying in the campaign as a player changes nothing: the new DM and the players still see your **Personal** pictures. A **Campaign** picture you uploaded becomes the new DM's to delete or move out of the campaign once anything there uses it, such as a map, a creature or a handout; you keep that only for pictures nothing but your own characters, the tokens you control and your own documents use. If you mean to leave, move the pictures your maps use to **Campaign** in the Asset Library first, while you are still the DM.

You can change a map's **Width**, **Height** and **Grid size** later with **Edit** (in the **⋯** menu of the scene's row) in the Scenes panel. The dialog is titled **Edit scene**. Walls, doors and lights move with the picture, so they stay on it. Changing the **Width** or **Height** resets that map's fog of war to fully covered and forgets what every player has explored of it; changing only the **Grid size** keeps both. Whatever you change on the map on screen, its picture and name included, reaches your players at once.

**Map size limits.** A map can be:

| Setting | Smallest | Largest |
|---|---|---|
| Width and Height (grid squares) | 1 | 500 |
| Grid size (pixels per square, not necessarily whole) | 10 | 500 |
| Grid offset X and Y (pixels) | -500 | 500 |
| Feet per square (**Grid scale**) | 1 | 100, or 30 miles on a travel map |

Create scene and Edit scene offer nothing outside these, and applying a **Grid detected** suggestion keeps it inside them. A Universal VTT file whose map is more than 500 squares on a side is refused when you import it. A map you draw in Mistwarden has a limit of its own besides (see [Drawing a map](#drawing-a-map)).

A map holds up to **1,000 tokens**. Adding one more, or moving tokens onto a map that would take it past 1,000, is refused with a message; a map that already had more before version 1.5.1 keeps them, and you can still move, edit and remove them.

A map made before version 1.5.1 may be larger than this. It still opens, and Edit scene still saves changes that leave its size alone, but fog of war and explored areas cannot be turned on for a map with more than 250,000 squares (500 by 500). Turning either on there says so, and a map that already had fog on shows none. To use fog on it, make it 500 squares or fewer on each side in Edit scene.

*Screenshot pending — Scenes panel with multiple scenes.*

### Hex grids and the grid offset

Under **Grid** in Create scene and Edit scene, **Grid type** picks **Squares**, **Pointy hex** (hexes point up: rows of hexes, every other row moved half a hex right) or **Flat hex** (hexes flat on top: columns of hexes, every other column moved half a hex down). On a hex map:

- **Grid size** is the distance between the centres of two neighbouring hexes, in map pixels. The map's size in pixels stays **Width** × **Grid size** by **Height** × **Grid size**, so the picture, walls, doors, lights, drawings and fog stay where they are when you switch.
- A token stands on one hex, whatever its size; a large creature is drawn around that hex's centre. A hex counts as on the map when its centre lies inside the picture. When you switch the grid type, or change the grid size or offset, every token moves to the cell nearest where it stood on the picture, and a rider stays on its mount. A token can land up to about half a cell away, and switching to hexes and back can leave it one square off where it started. A token whose hex is no longer on the map after a change of width or height moves to the nearest one.
- The ruler and a carried token's readout count hexes, each step to a neighbour one, times the **Grid scale**; **Diagonal movement** is hidden, since hexes have no diagonals.
- The arrow keys move a selected token to a neighbouring hex: Left and Right along the row (on flat-topped hexes, across the columns), Up and Down to the hex above or below, which on pointy hexes falls half a hex left and right by turns, so a run of presses keeps to its column.
- What stays square: **fog of war** (one square cell per grid square, as before), area templates, which are placed freely rather than snapped, and wall snapping, which is off on hexes. **Grid detected** looks for squares only, so it is not offered while a hex type is chosen. A hex map cannot be exported as a **Universal VTT** file (the format has square grids only); an imported file always makes a square map.

**Grid offset (px)**, on square and hex maps alike, moves the whole grid by that many map pixels from the picture's top-left corner, to line it up with a grid printed on the picture that starts inside a border. On a square map, fog squares move with the grid. Applying a **Grid detected** suggestion now sets the offset it found as well as the size, and keeps a size between whole pixels (70.4, say) rather than rounding it. The offset is exact when the picture is a whole number of squares wide and high; otherwise the picture is stretched a little differently each way and the lines can drift by up to half a square at the far edge.

### The grid's look

A map stores how its grid is drawn, the same for everyone at the table: a colour (`gridColor`, `#rrggbb`), how opaque it is (`gridOpacity`, 0.1 to 1) and how wide its lines are on screen (`gridLineWidth`, 1 thin, 2 medium or 3 thick pixels, whatever the zoom). Every map starts with the look the grid always had: black at 0.4, 2 pixels. You set it with `PUT /api/campaigns/:id/maps/:mapId` or the MCP server's `update_map_settings`; every member's page is told at once, and it travels with the map in a campaign export and in a copy of the map. Each player keeps only their own **show grid** on or off.

**Grid lines** (Create scene and Edit scene, and the Grid popover under *For everyone on this scene*), switched off, hides the drawn lines for everyone when the picture already has a printed grid. It is `gridLinesHidden`, a switch of its own rather than an opacity of 0, because the opacity keeps its 0.1 floor and its value for when the lines come back. Tokens still snap to the grid, the measuring tool and area templates still count in it, and fog still reveals by its squares, so set the grid up first.

### Aligning the grid on a printed one

**Align on map** (under **Grid** in Create scene and Edit scene) opens **Fit the grid** in place of the dialog, with the picture at its own pixels or larger: drag to move, pinch or scroll to zoom. Choose the grid type, tap the centre of one cell, then the centre of another a known number of cells away along a row (a column for flat hexes, along any line of hexes for either hex type) and type how many **Cells apart** they are; it guesses from the grid now set. The grid size, offset and the number of cells follow at once and the drawn grid shows in magenta over the picture, one pixel wide so the printed lines stay visible beside it (the **Overlay** switch puts it away to see the printed grid bare); drag a point, or nudge the whole grid by 0.5 or 5 pixels or the size by 0.05 under **Fine tune**, until it sits on the printed lines. **Use this grid** fills the dialog; **Create** or **Save** stores it. The picture then lies in the frame at its own size (`pictureWidth`, `pictureHeight`), so the pitch you measured is exact over the whole picture, however many cells wide it is. When the saved grid differs from the old one, the dialog says how many tokens will be re-snapped: walls, lights, drawings, fog and explored areas stay where they are on the picture. **Grid detected** still looks for squares only and is offered only when the picture is switched; for hexes, or any grid it misses, use Align on map.

In the web app, the **Grid** cell on the map's rail opens a small popover in two groups. **Only on your screen** has the switches **Grid** and, for you, **Place freely** (below). Two more switches for your screen are in the **View** menu (the eye in the top bar), under **Display**: **Markers** and, on a map with dynamic lighting, **Lighting preview**. **Markers** are the wall and window lines and the light icons. They are hidden unless you show them here or with `W`, so a large map's picture shows through; doors are always drawn, so you can open them, and a wall or light tool shows its markers anyway. **Lighting preview** (`V` turns it on and off) shows you the map as its lights fall, including lights your visible tokens carry: unlit ground is dimmed but still readable, there is no fog tint, and you need not pick a token. Your tokens, hidden ones too, stay drawn over the dark. It records nothing as explored, and steps aside while a fog tool or Mapmaker is up. Both are remembered on this device only. **For everyone on this scene**: **Line color** (five colours, or any other with the colour wheel), **Opacity** (10 to 100 %), **Line width** (**Thin | Medium | Thick**), **Grid lines** (a switch), **Snap tokens: Grid | Off** (the setting below) and **Grid settings**, which opens the scene's settings at the grid. Each change is drawn at once and reaches every player's map.

### Tokens between squares

**Snap tokens**, under **Grid** in Create scene and Edit scene, is on for every map unless you turn it off.

- **On** (the default): tokens stand on whole squares, as they always have. You, the DM, can still put one between squares: hold **Alt** (**Option** on a Mac) while you move it and when you put it down, or, on a touch screen, switch on **Place freely** in the **Grid** popover on the map's rail. It is offered only on a square grid whose tokens snap, and not while Mapmaker is on. A player's token always lands on a whole square here.
- **Off**: anyone moving a token, players included, can stop it between squares, to a hundredth of a square. The token is drawn, sees and is seen from exactly where it stands, and a press anywhere on it takes it up to carry. The ruler and the carried-token readout still count whole squares, rounded, and a player still cannot end a move overlapping another creature.
- **Turning it back on** moves every token to its nearest whole square, kept on the map, and a rider onto its mount's square.
- A **hex map** always snaps, so the choice shows On and is greyed out there; switching a map to hexes turns snapping on.

Changing the grid of a map whose tokens do not snap keeps each token where it stood on the picture, to a hundredth of a square, and tokens moved to another map follow that map's setting. The server decides all of this from the map and who is moving, never from the page.

### Drawing a map

No map ready for the scene? Draw one in Mistwarden: a room or a clearing sketched while your players wait, or a dungeon drawn with care before the session. A drawn map is a map like any other: tokens, walls, lights, fog of war, export and import work on it as on an uploaded one.

**Making one**

1. Open the **Scenes** tab, click **+** (**New scene**) beside the search and choose **New scene**.
2. Choose **Draw a map**.
3. Fill in the map's name, its **Width** and **Height** in grid squares, its **Detail (pixels per square)** (70 at first), the **Grid** settings, and a **Background colour**: parchment at first, one of the colours offered, or any colour with **Another colour**.
4. Click **Create**. Mistwarden puts a blank picture of that colour in the campaign's Asset Library, and opens the new map on your screen only, as **Open to prepare** does (see [Preparing a map while the table plays](#preparing-a-map-while-the-table-plays)), with **Mapmaker** on (below). Your players stay where they are. When it is ready, click **Bring everyone here** on the banner, or **Show to players** in the Scenes panel.

If the picture cannot be made, the window says so and nothing is created: "This browser could not make the map's picture" means the device ran short, so choose fewer squares and try again.

**How large a drawn map can be.** It is painted at its squares times its pixels per square. So that it can be painted on any device, a phone or a tablet included, that is kept within 16,777,216 pixels (4,096 by 4,096) and within 16,384 pixels on each side. Where the squares you ask for would make it larger, the window draws it at fewer pixels a square and says so, for example "Drawn at 40 px a square so it can be edited on any device.", and the map's **Grid size** is that number. It never goes below 10 pixels a square, so a drawn map has at most 167,772 squares; a larger one is refused with a message and **Create** stays greyed out.

| Squares | Drawn at |
|---|---|
| 20 by 20 | 70 pixels a square, as asked |
| 59 by 59 | 69 |
| 100 by 100 | 40 |
| 409 by 409, or 500 by 335 | 10 |
| 410 by 410, or 500 by 336 | Refused |

**Its picture in the Asset Library.** Each drawn map's picture is in the campaign's library, named **Drawn map** and tagged `mistwarden-drawn-map` (`cozyvtt-drawn-map` on one drawn before the rename). Until what you paint is saved, it is one pixel a square of the map's colour, which the map stretches over its grid, so a new drawn map takes almost no room. So **Save** a drawn map at least once before you export it to Universal VTT: until then the export carries that one-pixel-a-square picture, and another tabletop shows a picture as many pixels across as the map has squares. As with every map picture, your players do not see it there until the table is on its map.

**Painting it**

**Mapmaker**, in the **⋯** menu of the top bar, is yours on a map you drew, and on a map with no picture, or whose picture has been deleted from the Asset Library, where it starts a blank parchment picture the map's size: that is how such a map gets a picture again. It is not offered on a map whose picture you uploaded; mark one of those up with **Draw** (see [Drawing on the map](#drawing-on-the-map)).

1. Click **Mapmaker**. Its card opens beside the map's rail, and you can drag it by its head (on a phone it lies across the foot of the map, above the dock: see [On a phone](#on-a-phone)), and the map shows its material plane without your fog of war or the spirit layer, so you see the picture as you paint it. **Draw**, the ruler, the area template, **Ping**, **Select tokens** and **View** are put away while Mapmaker is on; choosing a wall, fog or light tool puts Mapmaker away.
2. Choose a tool (below) and a colour: the earth tones first, then the drawing colours, or any colour with the colour wheel at the end. **Color** is what a tool paints with. The tools that need two also show **Second color**, which fills a rectangle, an ellipse, a polygon, a room's floor and a stamp. Set the **Width**, from 1 to 64 pixels, for the tools that paint a line; Select, Fill and the Eyedropper have none, and a stamp has a **Size**.
3. Paint with the tool. A stroke shows as you drag, and goes into the picture when you let go.

| Tool | Key | How |
|---|---|---|
| **Select** | `S` | Drag a box around part of the picture. Drag inside it to move it, or a corner to resize it: where it was is left in the map's own colour. Click or tap outside it, press `Enter`, choose another tool, **Save** or put Mapmaker away to put it down; switching to another tab or app, or your phone's screen going off, puts it down too, so your draft keeps it (see **Drafts** below). **Undo** while it is moving puts it back. Pixels moved or pasted and not yet put down count as painting not saved, so **Save** is offered and leaving asks first. `Delete` erases the box to the map's own colour. `Ctrl + C`, `Ctrl + X` and `Ctrl + V` copy, cut and paste (a paste lands a square right and down, to move where you want it), and `Ctrl + A` selects the whole picture; the same are buttons under the tools (**Copy**, **Cut**, **Paste**, **Delete**, **Select all**), for a phone or a tablet. Select moves the picture only: a room's walls stay where the room was drawn, so move a room before you save it by undoing it and drawing it again, or move its walls with the wall tool after. |
| **Brush** | `B` | Drag to paint in the colour, or click or tap for a dot. With a mouse or a pen, a circle as wide as the brush shows where it would paint, half filled with the colour or the texture; on a touch screen it shows under your finger as you paint. |
| **Eraser** | `E` | Drag to erase back to the map's own colour: the one it was made in (for a map drawn before 1.6.0 kept it, the colour of the picture's top-left corner). It has no colour of its own, so the colours are hidden while it is chosen; the **Width** sets how wide it erases, and its circle under the pointer, in the map's own colour, is dashed. |
| **Line** | `L` | Drag from one end to the other. Switch on **15 degree steps**, or hold `Shift` as you drag, to keep it to 15 degree steps. |
| **Rectangle**, **Ellipse** | `R`, `O` | Drag from one corner to the other. Choose **Outline** (in the colour), **Filled** (with the colour) or **Both** (outlined in the colour, filled with the second colour). |
| **Polygon** | `G` | Click or tap each corner. Click the first corner again, press `Enter` or put Mapmaker away with **Done**, to close it; `Backspace` takes the last corner back and `Esc` drops it. A polygon needs three corners: one with fewer is dropped by `Enter`, and kept by **Done** to go on with when you open Mapmaker again on that map. It is outlined, filled or both, as a rectangle is, and **Snap to grid** puts its corners on the grid. |
| **Curve** | `C` | Drag from one end to the other, then drag again anywhere to bend it towards the pointer: it is painted when that second drag ends. `Enter` or **Done** paints it straight, `Esc` drops it. |
| **Room** | `M` | Drag from one corner of the grid to another: a floor in the second colour, outlined in the colour at the **Width**, with its corners always on the grid's corners. Its four walls are added to the map when you save, as if drawn with the wall tool, so sight and fog follow them: until then they are on your screen only, **Undo** takes them back with the floor, and your draft keeps them. Once saved they are the map's walls: **Undo** after **Save** takes back the floor alone, and the walls are removed with the wall tool. A side two rooms share, or a wall the map already has, is added once. |
| **Stamp** | `P` | Click or tap to paint a stamp: **Door**, **Double door**, **Stairs**, **Pillar**, **Table**, **Chair**, **Bed**, **Chest**, **Barrel**, **Tree**, **Bush**, **Rock**, **Pool**, **Torch**, **Trap** or **Altar**, outlined in the colour and filled with the second. **Size**, in place of the width, makes it half a square to six squares across, for a boulder, a great tree or a gate: a door grows along its wall. With **Snap to grid** (on to start) a stamp an odd number of squares across sits in the middle of the square clicked and an even number on the nearest corner of the grid, a door sits on the grid line nearest the click as a door stands in a wall, and a double door spans twice its size along it; with it off, a stamp's middle is where you click. **Turn** turns the next one, by 0°, 90°, 180° or 270°, so a door can stand in a wall running either way. With a mouse or a pen, a see-through stamp shows where a click would put it, at its size and turn and in its colours. On a touch screen, the see-through stamp shows where your finger touches: lift it to paint the stamp there, or slide it first to move the stamp; a second finger landing first paints nothing. |
| **Fill** | `F` | Click or tap an area to fill it with the colour: it spreads side to side and up and down, not across corners. **Tolerance** (10% to start) takes in colours that far from the one clicked, so the soft edge of a stroke fills too; at 0% only the exact colour fills. On a touch screen a finger's drag moves the map under it. If the device runs short of memory for a very large area, the fill stops with "This device could not fill an area that large.", and **Undo** takes back any part it filled. |
| **Text** | `T` | Click or tap where a line of text goes, type up to 200 characters, and press `Enter`; `Esc` drops it. It is painted in the colour, its letters four times the **Width** tall, in the app's own type. A finger's drag moves the map under it. |
| **Eyedropper** | `I` | Click or tap the picture to make its colour there the colour, and go back to the tool you had. |

**Snap to grid**, for a line, a rectangle, an ellipse, a polygon and a curve, puts their ends and corners on the grid's corners and the middles of its squares, as Draw's does.

**Texture**, for the **Brush**, a **Rectangle**, **Ellipse** or **Polygon**'s fill, a **Room**'s floor and **Fill**: **Stone**, **Bricks**, **Cobbles**, **Tiles**, **Wood**, **Grass**, **Sand** or **Water**, drawn in lighter and darker shades of the colour it paints, so grey stone, red brick or blue water are a colour away. Each texture is one square of the grid across and lines up with it, so neighbouring areas join. **None** paints the plain colour. A stroke, a rectangle, an ellipse or a room shows its texture while you drag it, lined up as it will be painted; a polygon shows only its outline until you close it. A shape's outline, a line, a curve, a stamp and the eraser are never textured.

4. **Undo** and **Redo** under the tools, or `Ctrl + Z` and `Ctrl + Y`, take back a stroke, a shape (a polygon or a curve too), a room, a stamp, a fill or a moved selection and put it back.
5. Click **Done** at the foot of the Mapmaker card or the **×** at its top, press `Esc` or click **Mapmaker** again to put Mapmaker away. A first `Esc` while you drag drops that stroke instead.

While Mapmaker is on, it takes the map: a click or a tap paints, so no token is moved, no door opened and no wall drawn, and a right-click or holding a finger opens no menu. The right mouse button, or two fingers, move and zoom the map; a second finger landing while you paint drops that stroke. Tokens, walls and lights stay drawn over the paint, and so does the grid, which **Grid** on the map's rail hides.

Undo keeps up to 50 changes. It keeps only the part of the picture each change touched, packed small, so even strokes across the whole map leave at least 30 to take back; on a picture with a great deal of fine detail the oldest may go sooner.

**Saving.** What you paint is on your screen only until you click **Save**, at the foot of the Mapmaker card beside **Done**. Until then it stays on the map when you put Mapmaker away, and your browser keeps a draft of it (below). The map's size and grid do not change when you save, so its tokens, walls, lights and fog stay where they are. Players on the map see the new picture as the save lands; otherwise they see it when you bring them there. What you paint while a save is under way stays to be saved next time.

**Rooms' walls.** Saving adds the walls of the rooms you painted since the last save, all in one step, once the picture is saved; players on the map then see by them. If the map refuses some of them, such as once it holds 5,000 walls, the walls it takes are added, Mapmaker says how many were not added and why, and you draw those with the wall tool. A map that is full refuses the wall tool too, so remove walls it no longer needs first; Mapmaker says so when that is the reason. Undoing a room after it is saved takes back its floor but leaves its walls: remove them with the wall tool.

**Save overwrites the picture.** Saving writes your painting over the map's picture: the same picture in the Asset Library, not a new one. So everything that shows that picture shows your newest painting: the map, a shared Document or a note that shows it by its address, and any other map using it. **No earlier version is kept**, and a save cannot be undone. That is why **Save** asks, every time you press it, "Overwrite the map's picture?": "Saving will overwrite the current picture of Crypt, and no earlier version is kept. Are you sure you want to continue?" If another map of the campaign uses the same picture, it lists that map under **Also changes**, since it changes too. Click **Save over it** to save, or **Not now** (or press `Esc`) to keep painting with nothing saved. A map with no picture yet is given one without the question: its first save puts a new **Drawn map** picture in the campaign's Asset Library.

**To keep the picture as it was**, or to give another map a copy of its own before you paint, make the copy first:

1. Download the picture: in the Asset Library, choose **Download** in the **⋯** menu of the map's **Drawn map** picture, or in Mapmaker, choose **Download picture** in **⋯** before you paint anything. Your browser saves it as a PNG file.
2. Upload it as a new picture: in the Asset Library, click **Upload asset**, choose **Map** and **Campaign**, and pick the file. Or, to start a new map on it, use **Upload New** in **Create scene** under **Use a picture**. It shows in the Asset Library as an ordinary map picture.
3. If it is for another map, pick the uploaded picture for that map in **Edit scene**.

An uploaded picture is never painted over, so the copy stays as it is. (Mapmaker is not offered on it; mark it up with **Draw**.)

**Drafts.** While you have paint not saved, your browser keeps a draft of it: at least every 10 seconds, and at once when you switch to another tab or app or your phone's screen goes off. If the page is reloaded or closed, or your phone drops it, open the map again and click **Mapmaker**. It asks "Restore your unsaved painting from 14:05?" (the time the draft was last written, and the day if it was not today):

| Answer | What happens |
|---|---|
| **Restore my painting** | Mapmaker opens with your painting put back, not yet saved. **Undo** takes the restore back |
| **Discard it** | The draft is dropped and Mapmaker opens on the picture as it was saved |
| **Not now** (or `Esc`) | Nothing changes: the draft stays and Mapmaker stays off, until you click **Mapmaker** again |

If the map's picture was saved or changed since the draft was written, or **Edit scene** changed the map's squares or grid size, the question says the painting "was painted on an older picture of this map". **Restore it over this picture** puts back what you painted, and only that, over the picture the map has now: what the newer picture holds around your strokes stays as it is. If the map's size changed, your painting is stretched with the picture, so it lands where you painted it on the map. **Undo** takes the restore back. **Save**, **Discard my painting** and deleting the scene in the Scenes panel clear the draft, and a draft of a map deleted from another device is dropped the next time you open the campaign.

A draft is kept in that browser only, for you and that map, and for each tab: two tabs painting one map keep a draft each, and neither touches the other's. **Mapmaker** offers the newest draft of the map from that tab, or from a tab you have closed since; a tab still open keeps its own. If **Mapmaker** opened before your browser had looked a draft up (it waits at most 3 seconds), that draft is kept, and offered once what you paint now is saved or discarded. (Over plain `http://`, unless the server is on the same computer, a browser cannot tell which tabs are open, so it offers the newest draft of any tab.) Another browser or device has its own drafts. Signing out deletes your drafts in that browser, so the next person to use it cannot find your unsaved painting there: save what you want to keep first (leaving the campaign page with paint not saved asks you first, as below). A tab still open with paint on screen keeps that paint, and keeps its draft too, except over plain `http://` with the server on another computer, where its draft is deleted with the rest and written again only after your next stroke in that tab. Clearing the browser's site data clears them too, and Safari (on a Mac, an iPhone or an iPad) may clear what a site keeps after seven days in which you have not used it, so do not leave a painting unsaved for a week. If the browser cannot keep drafts (some private windows), Mapmaker says "This browser cannot keep a draft of your painting, so save it often: what is not saved is lost if the page closes." once, and you paint on as before; if it is out of room it says "This browser has no room left to keep a draft of your painting" instead.

**Asked before paint not saved goes.** With paint not saved on the map, Mapmaker asks "Save your painting?" before anything takes it off your screen: **Open to prepare** on another scene, **Back to the table** (and your phone's **Back** while you prepare a map), **Show to players** on another scene, the top bar's **Dashboard** button, and your browser's **Back**, on a computer or a phone. On a phone, **Back** closes any sheet or window that is open first, as it always does, and asks only after that.

| Answer | What happens |
|---|---|
| **Save my painting** | It is saved over the map's picture, without the question **Save** asks (the question's own words say "Saving overwrites the map's picture."), then what you asked for happens. If the save is refused, nothing else happens and your paint stays |
| **Discard my painting** | Your paint and its draft are dropped, then what you asked for happens |
| **Not now** (or `Esc`) | Nothing happens, and your paint stays |

Deleting the scene in the Scenes panel asks "Discard your painting?" with **Discard my painting** and **Not now** only: a picture saved then would go with the map. **Bring everyone here**, and **Show to players** on the scene you are on, ask nothing: the map stays on your screen and your paint with it, not yet saved, so your players see the picture as it was last saved until you click **Save** (if a save is under way, they are brought once it has landed).

Reloading the page, closing the tab or typing another address gets your browser's own question instead, in the browser's words; if the browser does not ask, the draft keeps your painting. While you have paint not saved, Mistwarden keeps you signed in, and if you are signed out anyway the page stays where it is and the Mapmaker card says so: sign in again in a new tab, then click **Save**.

If the table is moved to another map from somewhere else (another tab of yours, say) while you have paint not saved on its map, your screen stays on that map, as a map you are preparing, with your paint. If the map leaves your screen without asking (it is deleted from another tab or device, or someone else becomes the DM), Mistwarden says "Your painting was not saved" and offers **Download my painting**, which saves it on your device as a PNG picture, or **Discard my painting**; until you choose, leaving the page is asked about as with paint not saved.

**Download picture**, in **⋯** at the foot of the Mapmaker card, saves the picture as it is now on your device, as a PNG named after the map, with what you painted and whether or not it is saved. It is the way to keep paint that cannot be saved: a picture over the server's size limit, a campaign deleted while you paint, or a sign-in that must be changed before anything else is saved.

**Painting during play.** **Mapmaker** works on the map the table is on as well as on one you are preparing, so you can add a side passage while your players play. They see none of your strokes, and keep moving their tokens meanwhile: a token moved while you paint moves on your screen too, and your stroke and your paint not yet saved stay as they are. When you click **Save**, their picture changes where they are, without moving their view or dropping a token they are holding.

A save can be refused: the picture must be within your server's size limit for a map picture (`MAX_MAP_SIZE_MB`, 50 MB unless your administrator changed it), and a painted picture of a large map with much detail can pass it, which the message says with both sizes.

A save never deletes a picture: the drawn picture is written over, and an uploaded picture is never written over. If the map's picture was changed to an uploaded one elsewhere (below) and you save your painting over it, the painting becomes a new **Drawn map** picture and the uploaded one stays as it was in the Asset Library.

**If the picture changes elsewhere.** If the map's picture is changed somewhere else while you have paint here not saved (in **Edit scene**, or by a save from another tab or device), your screen shows the new picture and asks what to do with your painting: **Save my painting over it**, **Discard my painting**, or **Not now**, which keeps it; **Mapmaker** then asks again when you press it. **Save** checks the map first, so a picture saved meanwhile from another tab is never replaced without asking. With nothing unsaved, Mapmaker simply gives way to the new picture. While a new picture is still loading on your screen, after a save from another device for instance, the picture before it stays on the map and **Mapmaker** is not offered until the new one has loaded; if it fails to load, the map says "Failed to load map image" and **Mapmaker** stays away until you reload the page. If that picture has been deleted from the Asset Library, **Mapmaker** is offered and starts a blank picture, as on a map with no picture. Mapmaker only ever opens on the map's picture as it is now, or blank.

**Deleting a drawn map.** The scene the table is on cannot be deleted. For any other, the **Delete scene** question in the Scenes panel asks, for a scene you drew (never for one whose picture you uploaded), "Its picture in the Asset Library" with **Keep** or **Delete**. **Keep** is chosen at first. **Delete** takes the picture with the scene, unless something else still uses it: then it stays, and the panel says so. With **Keep**, the picture stays in the Asset Library for you to delete there.

### Switching scenes

Open the **Scenes** panel and press **Show to players** on the row of the scene you want; its **⋯** menu has it too. A press on the row itself opens the scene for you alone. This immediately updates the view for all connected players — no need to coordinate. When there are tokens on the map the table is on, you are first asked which to bring along. If they cannot be read (a dropped connection, say), the switch stops and the panel says why; press **Show to players** again. **Show to players** always takes your own screen with the table, so if you were preparing another map (below), you stop preparing it.

*GIF pending — Switching scenes, showing player view update.*

When you choose a new picture for the map on screen in **Edit scene**, everyone keeps the old picture until the new one has loaded, then changes at once. If it cannot be loaded, the old one stays with "Failed to load map image" over it, and the map can still be used.

Plan the order of your scenes loosely in advance (forest → cave entrance → dungeon interior), but don't worry about locking anything in. You can switch scenes freely during a session.

### Preparing a map while the table plays

You can work on any map of the campaign on your own screen while your players stay on theirs: draw its walls, place lights and creatures, hide tokens, paint fog and draw on it, then bring the table there when it is ready.

1. Open the **Scenes** panel and tap the row of the scene you want, or choose **Open to prepare** in its **⋯** menu. Every row but the active scene's has it.
2. The map opens on your screen. On a wide screen the panel stays open beside it; on a tablet or phone the sheet closes to show the map. A banner over it reads, for example, "Preparing **Crypt**. The table is on **Village**." The scene stands under **Preparing** at the top of the list, and its row has **Show to players**, and its **⋯** menu **Back to the table**; a tap on the active scene's row, under **Live**, also takes you back to the table.
3. Work on it as on any map. Your players are sent nothing of it: not its picture, its tokens, its walls, lights and fog, its drawings or its name, and nothing tells them you are preparing a map. The token pictures and sounds you upload into the campaign's library are not in their Asset Library either, before or during play.
4. When you are done, either:
   - choose **Back to the table** to see the table's map again. The map you prepared stays as you left it; or
   - click **Bring everyone here** to make it the active map, as **Show to players** does. You are asked which of the tokens on the table's map to bring along, and everyone, you included, is then on the new map.

While you prepare a map:

| What | How it works then |
|---|---|
| The table's map | Your players keep playing on it. Their token moves, pings and drawings are not shown on your screen; **Back to the table** loads the table's map again, as it is by then |
| Looking through a player (**View**) | Its choices are dimmed, and a line says they are off while you prepare. Your players have never seen this map, so there is nothing to preview. After **Back to the table** it is offered again, and starts off |
| Rolls from its tokens | A roll from a token's **Roll**, from its sheet, or from its row in the initiative tracker goes to you alone, as a secret roll, so the creature's name never reaches the log |
| The initiative tracker | Shows the table's fight. **Add Combatant** lists the tokens of the map you are preparing; your players are not sent a combatant you add there until the table comes to that map |
| The campaign's own controls | Still change every player's screen, as **What reaches the table?** on the banner says: the **Spirit layer** (opening it, its style, who is on the layer), the music, the moods, the time of day and the session controls. Anything you do to the map itself (its walls, lights, fog, tokens, drawings and settings) is for the map you are preparing |
| Reloading the page | Brings you back to the map you were preparing, in that tab only. Another tab of yours stays on the table's map, unless you made it by duplicating this one, which copies what it was showing |
| Two of your tabs on one prepared map | Each shows the other's walls, lights, fog and drawings as you make them, but not an **Edit scene** save, a token's switches or a placement; open the map again in the other tab to see those |
| Your phone's **Back** | Takes you back to the table, as **Back to the table** does, asking first about paint not saved (see [Drawing a map](#drawing-a-map)) |
| Another tab, or a handover of the DM seat | Making the map you are preparing active from anywhere ends preparing and shows it with the table. If someone else becomes the DM, or the map is deleted, your screen goes back to the table's map and a message says why; paint not saved on it is offered to you as a picture to download |

A map picture you upload while preparing stays out of your players' Asset Library until the table is on a map using it (see **Prepare ahead** below).

### Pinned scenes

Pin the scenes you switch between most, up to six, and they stand near the top of the **Scenes** tab under **Pinned**, in the order you pinned them. Choose **Pin** in a scene's **⋯** menu; when six are pinned it reads **Pin (6 pinned already)** and is off until you unpin one. Like every other row, each has **Show to players**. The active scene stands under **Live** instead. **Unpin** in the scene's **⋯** unpins it. A pinned scene keeps its row in the list too. The group is hidden while you search, in the one list by name and on the **Templates** tab; a template cannot be pinned.

Pins are kept on the server, so they are the same on every device you use as the DM, and a pin made on one shows on your other open pages at once. Players never see them. A campaign export keeps them (at most six, in the same order). Through the API, send `pinned: true` or `false` to `PUT /api/campaigns/:id/maps/:mapId`; the MCP server's `update_map_settings` takes `pinned` and `list_maps` says which scenes are pinned.

### Duplicating a scene

A copy of a scene starts a new one from one already built: the same picture, grid and grid look, settings, walls and doors (open, closed or locked as they are), lights, spell areas, and unless you leave them out its tokens, its fog and its drawings. Tokens get new ids and keep everything else, hidden ones still hidden, a rider still on its mount, a torch still lit. What your players explored on the original is not copied, nor the initiative order or a token's initiative. The copy is named "Crypt (copy)", "Crypt (copy 2)" and so on unless you name it, and it is a prepared scene: it is not made active, and your players are sent nothing of it until you switch to it.

To make one, open the **⋯** menu on the scene's row in the Scenes panel and choose **Duplicate**. The **Duplicate scene** dialog asks for a **Name** ("Crypt (copy)" at first) and, as two-segment choices, **Tokens**: **Leave out** or **Copy**, **Fog**: **Reset** or **Copy**, and **Drawings**: **Leave out** or **Copy**. All three are on **Copy** at first. The picture, grid, walls and lights are always copied. **Duplicate** makes the copy and opens it on your screen only; the table stays where it is. Or use `POST /api/campaigns/:id/maps/:mapId/duplicate` (see the [API reference](API_REFERENCE.md)) or the MCP server's `duplicate_scene`.

### Scene templates

A scene template is a scene you keep to make others from: an inn, a crossroads, a cave you use again and again. In the Scenes panel, choose **Save as template** in a scene's **⋯** menu (the dialog has the same shape as **Duplicate scene**, and the name starts as the scene's name) and a copy is kept as a template of this campaign. Templates are listed in the panel's **Templates** tab, beside **Scenes** and **Tokens**. A template's row has one button, **Use**, which makes a fresh scene copy and opens it to prepare. A template's **⋯** menu has **Move to folder**, **Edit**, **Duplicate** (the copy stays a template) and **Delete**. Through the API: save any map as a template (`POST /api/campaigns/:id/maps/:mapId/save-as-template`, or the MCP server's `save_scene_as_template`) and make a scene from it whenever you need one (`.../create-from-template`, or `create_scene_from_template`); both copy as duplicating does, and keep the name, adding "(copy)" only when it is taken. A template is never shown to your players: it cannot be made the active map (making it active is refused), and nothing of it reaches them. Your campaign export keeps your templates as templates.

### Folders and search

In the Scenes panel, **Move to folder** in a scene's or template's **⋯** menu files it in a folder: pick one of the folders shown or type a new one. A `/` puts a folder inside another ("Act I/Arc C"), at most four deep; an empty name is the top level. Folders open and shut with a click on their row, and this device remembers which are shut. **Move up** and **Move down** in a scene's menu, or a folder's own **⋯** menu, change the order; a scene never moved stays where its name falls ("Room 2" before "Room 10"). The search field at the top finds scenes, or templates on the **Templates** tab, by name, inside folders too, and shows each one's folder. Scenes in no folder come first, under **No folder** where folders or pinned scenes stand beside them. The **All scenes in one list** button beside the search (a list icon) shows every scene once in one list by name instead, each with its folder, and this device remembers the choice; moving scenes is for the folder view, so their **⋯** menus leave it out there. Players never see your folders.

Your notes have folders of the same kind, listed as scenes are: each folder, nested and foldable, then the notes in no folder under **No folder** (only when there are any), with a search field above. Tap a note to open it: it reads laid out, **Edit** (a pencil) edits it and **Preview** (an eye) reads it again, and **All notes** goes back to the list. The Notes panel has the tabs **My notes**, which are private, and **Sessions**, the recaps everyone reads (plus **Drafts** for the AI's drafts). Your lore notes are not there: they are in **Handouts** (see [Sharing Rulebooks and Handouts](#sharing-handouts)). **+** makes a note or a session note in the folder you last opened or used; a folder's **⋯** makes one in that folder and moves the folder; a note's **⋯** moves it.

### Creature size

**Creature size from stat block** (**Off** or **On**, `useCreatureSize` in the API, on by default in a campaign made since it became the default; a campaign made before keeps its setting) decides how big a token placed from a creature starts: on, as its stat block says (2×2 for a large creature); off, 1×1. It applies to the Creature Library and to the MCP server's `place_creature`; you can resize any token afterwards (see [Token size](#token-size)). Set it on the **Rules** tab of **Campaign settings**; it is saved at once. Or use `PUT /api/campaigns/:id` or the MCP server's `update_campaign`.

### Map Best Practices

- **Resolution matters** — Maps look best at 70–100 pixels per grid square. Going higher increases load time without visible benefit at normal zoom levels.
- **Large map pictures** — The server keeps a map picture up to the size its administrator set (`MAP_PICTURE_MAX_SIDE`, 4,096 pixels on the longer side unless raised; see `docs/DEPLOYMENT.md`). Every screen first loads a copy at most 4,096 pixels long, and a sharper one once you zoom in past what that copy shows: a laptop or desktop goes on to the picture itself, an iPhone or iPad (or a device with 4 GB of memory or less) stops at 8,192 pixels, since a tablet cannot hold a 16,000 pixel picture. The sharper picture replaces the copy once it is ready, without a blank moment; every copy covers the same squares, so walls, tokens and fog stay where they are. If a device ever closed the page while loading the sharper picture, it keeps that map at the smaller copy from then on and says so when the map opens. **Display on this device › Large map pictures › Light** keeps every map at the first copy on that device. Zooming out goes down to the whole map, however large.
- **Label your maps** — Use descriptive names like "Session 3 - Goblin Cave" rather than "map_final_v3.png"
- **Prepare ahead** — Load all maps you might need before the session starts so there's no fumbling during play, or prepare the next one during play with **Open to prepare** (see [Preparing a map while the table plays](#preparing-a-map-while-the-table-plays)). Players cannot see a map until you switch to it: its picture, walls, lights and tokens stay yours alone while you prepare it. A map picture stays out of your players' Asset Library until the table is on a map using it, whether it is in your **Personal** library or the campaign's, and leaves it again when the table moves on. **Upload New** in the Create scene window puts the map image, and the spirit layer image, in your **Personal** library unless you choose **Campaign** (see [Adding Maps to Your Campaign](#adding-maps-to-your-campaign) for what each choice means when you leave). Token pictures and sounds you upload into the campaign's library are never in theirs: the map shows a token's picture once the token is there, and the music plays. A picture in the **Global** library is not hidden, it is everyone's. Your instance's administrators can open every picture on it, a prepared map's included
- **Keep backups** — Export important maps so you can recover them if needed
- **Your campaign's library** — In the Asset Library you can delete or move any asset in your campaign's library, the ones your players uploaded included. Only the player who uploaded one can move it to **Personal**, since that is their own library and would take it out of the campaign
- **Deleting art a map uses** — Nothing deletes art without asking. Saving a drawn map writes over its picture, after asking (see [Drawing a map](#drawing-a-map)). Delete in the Asset Library asks first. If a map, a token, a character, a template, a creature, the campaign's ambient sound or the sound of one of its times of day still uses the file, or a document that someone in the campaign who can see the picture wrote shows it by its address, a second window lists them (you see names for the campaigns you run, your own characters, your own documents, global documents, the documents of the campaigns you run and shared character templates; anything else is only counted) and removes it only if you choose **Delete anyway**. A map whose picture you delete this way shows "Failed to load map image" until you choose another in **Edit scene**, and a deleted file cannot be brought back

---

## Setting Up Tokens

Tokens are the visual representations of everyone (and everything) on the map.

### Opening the Token Manager

Choose **Library › Tokens › Manager** (on a phone **⋯ › Tokens**) to open the Token Manager. It lists the tokens on the current map, one row each, as the other Library tabs list theirs (see [Library rows](#the-creature-library)): its picture or symbol, its name, and under it **Material** or **Spirit**, who controls it and whether it is hidden. Tap or click a row for its actions: obscure or reveal, hide or show, the spirit layer, move to another map, remove. The **Tokens** tab of the Scenes panel lists the same tokens as the Token roster does (see [Token Roster](#token-roster)).

*Screenshot pending — Token Manager panel.*

### Creating a Token

Click **New token** above the list, or **+** (**New token**) on the **Tokens** tab of the Scenes panel, to open the **Add token** window. Fill in what applies, then click **Create**; the token appears in the middle of the current map, ready to move into position.

- **Token type** — **Player**, **NPC** (any creature that is not a player character) or **Object**
- **Character** — for a Player token, the character it stands for, listed by name with its owner in brackets. The token then opens that character's sheet and rolls with its numbers. Picking one names the token after the character if you have not typed a name, sets **Controlled by** to its owner while they are a player, and uses the character's token picture if you pick no image. **No character** leaves the token linked to nothing. Dragging a character from the roster, or **Add to Map** on it, does the same in one step
- **Token image** — Upload one, pick a token image from your library, or leave it empty for a placeholder
- **Token Name** — Shown when anyone points at the token
- **Display mode** — Round, Top-Down or Full Art (see below)
- **Disposition** (Friendly, Indifferent or Hostile), **HP max** (0 means no HP bar; once it is above 0, **Show HP bar to players** appears, on for a friendly or indifferent creature and off for a hostile one; picking a disposition resets it) and **Initiative** — for creatures
- **DM Notes** (never shown to players) and **Hidden from players on placement** — for creatures and objects, on at first for an object
- **Size** — Tiny, Medium, Large or Huge
- **Darkvision** — How far the token sees with no light, in grid squares (0 = none; at the usual 5 ft a square, 12 = 60 ft, and the hint works it out for the map's own scale); not offered for Objects
- **Carries a light** — A torch or lantern the token carries (see [Carried Lights](#carried-lights))
- **Controlled by** — Which player may move it

**Whose side a creature is on** decides whom auras reach, who gets opportunity attacks, who counts as an ally beside a target and whether players see an invisible creature. A token a player controls, or a friendly one, is on the party's side; hostile and neutral count as set. With no disposition, a player's character is on the party's side and any other creature is hostile. Your own character sheets count as NPCs: set the token of one that travels with the party to **Friendly**.

*Screenshot pending — Token creation form.*

### Token Roster

The **Token roster** (visible only to you, in the **Party** tab, and on the **Tokens** tab of the Scenes panel) lists all tokens on the current map, in the groups **Party**, **Friendly**, **Neutral**, **Hostile** and **Objects**. Each token has one **⋯** button at the end of its row for its actions: edit it, hide or show it, obscure or reveal its identity, send it to the Spirit Realm, duplicate it, move it to another map, or remove it. With a mouse they open as a menu; on a phone or a tablet the button is at least 44 pixels square and opens them as a list (see the player guide's [On a touch screen](PLAYER_GUIDE.md#on-a-touch-screen)). Under a token's name stand its hit points and its conditions and effects, each written out in full with its symbol, so you can read what the badges on the map stand for. If an action fails, a message pops up saying what went wrong. Removing a token, here, in the Token Manager, in **Edit Token** or with **Remove from Map** in the token's right-click menu, asks first and names the token.

### Placing Tokens on the Map

Tokens aren't automatically placed on the map. Where they come from depends on what they are:

- **Player characters** — drag one from the roster in the **Party** tab, or right-click a character there and choose **Add to map**.
- **NPCs and monsters** — the **Place** button on an opened creature in the **Creature Library**, or on an opened token template.
- **Anything you built yourself** — **New token** in the **Token Manager**.

Everything except a character dragged from the roster lands in the middle of the current map. Move it where it belongs the way you move any token: **press** the mouse button on it, move the pointer to the square with the button held, and **let go** to put it down; a click without moving selects it and opens it (see [Stat blocks during play](#stat-blocks-during-play)). While you carry it, right-click, press **Esc**, or move the pointer off the map, to put the token back where it was. While you carry one, the bottom left of the map shows how far it has come from its square, such as "Carried 15 ft (3 sq)" (in the bottom left corner the way alone), measured as the ruler measures (the player guide's [Moving Your Token](PLAYER_GUIDE.md#moving-your-token) has it in full); while you look through a player it shows only for a token that player sees. You can move any token at any time, a paused or ended session included. On a touch screen, put your finger on a token and slide it to the square (a tap selects and opens it), as the player guide's [On a touch screen](PLAYER_GUIDE.md#on-a-touch-screen) describes; with a wall, fog or light tool or **Draw** up, your finger goes to the tool instead.

A selected token gets a small bar of buttons over it (under it near the map's top edge): **Roll**, **Edit Token** (hit points, conditions and the rest), **Hide from Players** or **Reveal to Players**, **Remove from Map**, and **⋯** (**More actions**) for the rest of its menu. `H` hides or reveals the selected token too.

Clicking a token selects it, with a ring round it in the theme's accent colour, and right-clicking a token selects the one whose menu opens. A click on empty ground clears the selection; dragging the map leaves it alone. While a wall, fog or light tool, **Draw**, the ruler or the area template is up, or **Ping** is pressed, a click goes to that tool, so the selection stays as it was. Switching maps starts with nothing selected.

**From the keyboard.** Once you have clicked the map, the arrow keys move the selected token a square, or five with **Shift**, with the view following it, and **[** and **]** turn it 45 degrees. **,** and **.** (or **<** and **>**) step through every token the map shows you, hidden ones included: in the turn order during a fight, the rest row by row from the top, and the view pans to keep the selection in sight, two squares in from the edge. **Enter** opens the token's menu at the token, panning it into view first and keeping the menu inside the map. **Esc** lets go of one thing a press: the menu, the armed **Ping**, a carried token, your tool, then the selection. While the wall **Select** tool holds walls, the arrow keys move the walls instead (see [Selecting and Moving Walls](#selecting-and-moving-walls)). The keys go to the map only while it has the keyboard: a click anywhere else, such as on the log or a panel, gives them to that, a window open over the map takes them, and **Shift+Tab** takes the keyboard back to the page. A selected token your screen no longer draws, such as one the player you look through cannot see, stays selected and the keys leave it alone.

*GIF pending — Placing a token and moving it into position.*

### Token Display Modes

Tokens support three display modes that control how they appear on the map:

| Mode | Appearance | Best for |
|------|-----------|----------|
| **Round** | Circular token with the image cropped to a circle | Classic tabletop token style |
| **Top-Down** | Image rendered from above, no border | Overhead dungeon art, top-down tokens |
| **Full-Art** | Full rectangular image shown at token size | Character portraits, scenic tokens |

Choose the display mode in the **Add token** window when you make a token. It can't be changed once the token is on the map.

**Placeholders:** Tokens without an image show a dark disc with a symbol, for the creature's type or the character's class, or with the first letter of the token's name where there is none. The ring round it gives the kind: player tokens are blue; creatures are red when hostile, green when friendly and amber when neutral; objects and creatures with no disposition are grey — making it easy to distinguish dispositions at a glance. An obscured token keeps its look on your own map, with a small **?** badge as a reminder; players who do not control it, and you while you look through one of them, see a grey shape with a question mark whatever it is.

### Editing Tokens During Play

Right-click any token on the map and choose **Edit**, or **Edit token** in its **⋯** menu in the Token roster, to open the token editor beside the map. It opens for player, NPC and object tokens; the hit points, stat block and disposition are shown for NPCs. From here you can:

- Change its hit points: type a number, then press **Damage** or **Heal**, or choose **Half damage**, **Temporary hit points** or **Set hit points** in **⋯**. **Damage** asks for the type and the weapon, so the creature's resistances count. It takes temporary hit points first, and only what is left comes off the creature's hit points. **Heal** never adds temporary hit points. A creature without hit points has **Track hit points**, which asks for the maximum
- Set its initiative and its height off the ground (**Height** in the token's menu sets it too)
- Rename the token: press its name at the top
- View and edit the stat block (for NPC tokens), with **Edit** and **View** in the **⋯** menu of **Stat block**. A token without one offers **Add stat block**. An edit is saved a moment after you stop typing, or straight away when you click out of the stat block, switch it back to **View** or close the editor
- **Change the token image** — click the token's picture at the top of the editor to open the **Token image** window
- **Picture in the card** — in the same **Token image** window, or on the picture in the asset library: drag and zoom the picture as the banner of the token's card shows it. The round arrow goes back to the cut the app finds by itself. It applies to every token with that picture
- **Save the image back to the creature template** — so future placements of that creature reuse the same image
- Under **What players see**: **Visible to players**, the same switch as the one in the roster and as **Players see → Hide from Players** on the right-click menu, **Hide name from players**, **Obscure identity**, the same switch as on the right-click menu, in the roster and in the Token Manager (see [Obscuring a Token's Identity](#obscuring-a-tokens-identity)), and **HP bar for players**
- Set which way the token faces in **Light and facing**, in degrees clockwise (see [Turning a Token](#turning-a-token))
- Choose who controls it, in **Token → Controlled by**
- Apply or remove conditions. **Add condition** opens a window with a search field and the lists. Press the ones the token should carry, or press them again to take them off, then **Done**. A 5E campaign is offered all fifteen 5E conditions, the same set the character sheet uses, and a Horror d100 campaign the sheet's four: Major Wound, Dying, Unconscious and Temporary Insanity. A token that carries a condition offered before 1.7.0 keeps it, shown as one you typed. Under the 5E conditions, an **Effects** group offers the states a spell, a class feature or an action leaves a creature in, which the rules do not count as conditions: **Baned**, **Blessed**, **Concentrating**, **Dodging**, **Hasted**, **Hunter's Mark**, **Raging** and **Slowed**. An effect goes on and comes off as a condition does. A token marked **Hexed** before 1.7.0 keeps it, shown as a condition of your own. In every game system you can also type a condition of your own into the search field, such as *Frightened 2* or *Marked*, and press Enter or **Add** to add it; it can be up to 60 characters, and a token can carry up to 50 conditions and effects. At 50, the listed ones it doesn't carry are greyed out, with a note saying so, until you take one off. Typing a listed condition or effect adds the listed one, in any capitals and with a straight or a curly apostrophe, and one the token already has, spelled either way, is not added twice. The **×** beside a condition in the editor takes it off, and the eye beside it keeps it from the players or shows it again. On a token linked to a player's character in a 5E or Horror d100 campaign, the listed conditions are the character sheet's: marking one ticks it on the sheet, taking one off unticks it there, and a box the player ticks on the sheet shows on every token of that character, on every map of the campaign, as soon as it is saved. **Exhausted** is the sheet's exhaustion level: marked on a sheet with none it sets level 1, taken off it sets 0. Effects and conditions you type stay on the token alone. A player controlling a token of someone else's character can't change the sheet's conditions there, only the token's own. On the map a token shows them as small round badges, one for what harms it (red), one for what helps it (green) and one for the rest. A badge with one condition shows that condition's own symbol, and one with more shows their number. Anyone can hover a token, and the card at the map's bottom left names its conditions in full, a typed one as you typed it, players included; you also see them written out under the token's name in the **Token roster** — they can't act around a condition they can't identify

If a change cannot be saved, for example while the connection is down, a message says why. A switch or a list goes back to what it was; what you typed into a box (the name, initiative, notes or the stat block) stays there, so you can put it right and save it again. Changes made to the token elsewhere while the editor is open, by you in another tab or by a player on their own token, show as they arrive. **Visible to players** and **Obscure identity** change only once the change is saved, and always show the token as your players have it, however it was last changed.

### Granting Temporary Hit Points

Right-click a token (on a touch screen, press and hold it), or a character in the roster, and choose **Temporary hit points**. Type how many, from 1 to 99,999, and press **Grant**.

Temporary hit points don't add together, in 5E or in Fantasy d20. When the creature already has some, the window offers **Keep N**, which leaves the ones it has, and **Take M**, which swaps them for the new ones. The rules let the creature decide, and whoever grants them chooses for it: you choose for the table's creatures, and for a player's character, so ask the player. With none, the new ones are given at once.

- **On a creature's token** they go on the token's own hit points, the ones **Edit Token** shows. It's offered once the token has hit points; add them in **Edit Token** first.
- **On a character's token, or a character in the roster,** they go on the character's sheet, and every token of that character shows them.
- **Players** get the item on their own characters, from the roster or from their token, but not on a creature they control or on another player's character.

A Horror d100 sheet keeps no temporary hit points, since its rules give a character none. So the item isn't offered there, nor in a campaign with no game system.

*Screenshot pending — NPC token editor with image picker.*

#### Turning a Token

A token can face any direction, to show which way a creature is looking or a cart is pointing:

- **Right-click the token**, open **Rotate** and choose **Rotate Left** or **Rotate Right** to turn it 45 degrees. The menu stays open, so press again to keep turning.
- **Select the token and press [ or ]** to turn it 45 degrees anticlockwise or clockwise, held or not.
- **For an exact angle,** open **Edit Token** and type it in **Light and facing**, in degrees clockwise: 0 is the picture as uploaded, 90 a quarter turn to the right. A full turn wraps round, so 405 becomes 45.

The token's picture turns, or its letter when it has no picture. Its rings, hit point bar and condition badges stay upright so they stay readable. Everyone at the table sees the turn at once. Quick turns are sent one after another, so the token ends facing the way it was turned last; a turn the server refuses goes back to the facing it last stored, with a message saying why. A player can turn a token they control the same way, from its right-click menu or with **[** and **]**, whenever they can move it; while the session is paused or has ended, as with moving, they can't. Players who don't control an obscured token see it facing straight up, since which way it faces could give it away. **Duplicate**, **Move to scene** and a campaign export keep the facing; a token placed from a token template starts facing up.

#### Changing a Token's Image

1. Right-click the token on the map and choose **Edit**
2. Click the token's picture (top-left of the editor, with a small image icon on it)
3. The **Token image** window opens, showing the token images you have access to: platform-wide assets, your own uploads, and assets from campaigns you're a member of, newest first. Type in its search box to find one by part of its name or a whole tag, or press **Load more** under the pictures for older ones
4. Select an image, or click **Upload** to upload a fresh asset
5. Click **None** to remove the image and revert to the placeholder

The map updates immediately for everyone at the table — no one needs to refresh. This changes only that one token; to change the image every future placement uses, edit the creature template instead (see [Creature Token Images](#creature-token-images)).

A player's character carries a token picture of its own, on its sheet. When its player changes it, every token of that character follows, except in a campaign where they are a spectator. When you change it, with **Edit character sheet** from the roster's right-click menu, only the character's tokens on the maps of campaigns you run change; tokens it left in a campaign someone else runs keep their picture.

#### Saving an Image to a Creature Template

After setting a token's image, you can save it back to the creature template so every future placement of that creature uses the same image:

1. In the token editor, click the token's picture, then **Save image to creature template** in the **Token image** window

**SRD creatures are read-only.** If the token is based on an SRD creature (imported from Open5e), Mistwarden will automatically create a custom duplicate of that creature for your campaign:

- You'll be prompted to **name the duplicate** (e.g., "Ancient Red Dragon (Fire Variant)"), then click **Create and save**
- If a duplicate of that SRD creature already exists in your campaign, a warning appears asking if you want to create another
- The new custom creature gets the image, and the token is relinked to it
- Future placements from the Creature Library use the custom version with the image

### Token size

Every token starts at 1 × 1, a library creature's too unless [Creature size](#creature-size) is on. To make one larger or smaller, select it and drag the dot at its bottom-right corner: it snaps to whole squares from 1 × 1 to 4 × 4, shows the new size beside it while you drag and keeps the token's top-left corner where it is. Or choose **Size** in its right-click menu (on a touch screen, press and hold it), under **Rotate**, which also offers ½ × ½ for a Tiny creature. A rider grows from its square, since moving it would move its mount. Players cannot resize tokens.

### Stat blocks during play

A click or a tap on a creature's token opens its stat block in a card beside the map, for you alone. So does **Stat block** in the token's menu, or in the menu of its row in **Initiative**. A token with a character opens that character's sheet instead (the **Sheet** panel in 5E, a window in the other systems), and an object, or a creature without a stat block, shows the token card at the map's bottom left. Dragging a token opens nothing, and neither does a click with `Shift` or with **Select tokens** on. While you look through a player, a click shows only the card, as that player sees it. On a phone a small head with name, hit points and Armor Class shows at the foot first; tap that for the whole. **Apply effect** is in the token's menu, on the token card and in the stat block. The rolls of a creature in **Initiative** are in the same menu, on a right-click or a long-press of the row. Drag the card by its header to move it, and **×** closes it. The header gives the token's square (**Square 12, 4**), on a 5E stat block only while two cards of the same name are open. Where the map is 800 px wide or more two cards fit side by side: a new one replaces the card not pinned, **Pin** keeps one open, and with both pinned the older one goes. With room for one there is no **Pin**. On a phone the opened stat block is a sheet at half height; drag its handle up for the whole screen. A 5E stat block has the tabs **Block**, **Effects** and **Info**. A press on an ability, a save, a skill or the initiative rolls into the dice log as **Roll** does, secretly while you prepare a map the table is not on. A press on an attack, a save action or a breath, on its name or its die, asks for the target on the map first, or for the place of its area. The bar at the foot of the block says what to choose. Click the token, and set disadvantage or advantage there if you need it. **Without target** rolls it plainly, and the **×** drops the choice. To read the entry instead, right-click it or press and hold it. A hidden creature's attack stays secret. Where the campaign rolls damage by hand, the dice roll straight away. The stat block also stays in **Edit Token**.

With the sheet or the block open, a **Prone** creature in a fight stands up from its Prone row in the **Effects** tab (**Stand up**), an opened effect on a character's sheet has **Hide**, and a combatant's menu in **Initiative** marks it **Surprised** or **Not surprised** while the fight runs.

A creature whose stat block has the Shapechanger trait with named forms (a vampire's bat and mist, a werewolf's hybrid and wolf) has a **Form** select at the top of the card's **Block** tab. Choosing a form sets the token's size where the trait gives one and marks the entries that belong to another form; **True form** brings the size back. Name and picture stay as they are, and players only see the size change. Armor Class and speed stay as the trait's text says them: they are not changed on the card. A form ends at 0 hit points where the trait says the creature reverts when it dies. When a creature with Misty Escape drops to 0 hit points, a message reminds you of its rules; choose **Mist** if it escapes.

### Rolling for NPC Tokens

Right-click an NPC token on the map (DM only) and choose **Roll** to open the NPC roll picker. It surfaces every rollable option from the token's stat block:

- **Abilities** — STR, DEX, CON, INT, WIS, CHA (1d20 + ability modifier)
- **Saving throws** — all six saves. A proficient save is marked ●, an expert one ◆
- **Skills** — the skills the stat block records a bonus for, each labelled with the ability it uses. Anything else is covered by the ability checks above
- **Combat** — attack rolls (`+N to hit` parsed from action descriptions) and damage rolls (every `XdY+Z` expression extracted from each action)

For d20 systems (5E, Fantasy d20) the picker also has a **Roll mode** list of **Normal**, **Advantage** and **Disadvantage**, which rewrites the dice expression before rolling (`2d20kh1` / `2d20kl1`). In Fantasy d20 it reads **Normal**, **Fortune** and **Misfortune**.

> **Rolling from a player's sheet.** You can roll from any player character's sheet, opened from the roster in the **Party** tab, as its player can: a click rolls a stat, a right-click on an ability, a save, a skill or an attack (on a touch screen, press and hold it) offers **Normal**, **Advantage** and **Disadvantage** for that roll, and **Roll mode** sets one of them for every such roll until you change it or close the sheet. It is in the **⋯** menu of a 5E sheet and in the header of the others. It starts at **Normal** each time the sheet opens and is not saved. A Fantasy d20 sheet names them **Fortune** and **Misfortune**; a Horror d100 sheet has neither. The roll goes to the dice log under the character's name. See [Rolling from your sheet](PLAYER_GUIDE.md#rolling-from-your-sheet).

> **Tokens linked to a player's character** are the exception. They roll from the character sheet rather than from a stat block, so their menu offers the sheet's own **Roll** and a **View Character Sheet** entry instead of the NPC picker. Both used to be listed at once, which put two identical-looking roll entries on the same menu. Both are offered only while the character is in this campaign: a token keeps its character after the character leaves, and then offers neither. A sheet that cannot be loaded says why.

> **Spending a player's hit dice.** A 5E character's menu includes a **Hit dice** section, under **Roll**, and choosing one rolls a single die plus their Constitution and takes one off their pool, and heals them by the total — on *their* sheet, not a copy of it. That is deliberate, so you can cover a short rest for someone who isn't at the table, but it is a change to their character rather than just a roll.

> **Changing a character someone has open.** Hit points you change from the roster, and hit dice you spend, reach a sheet that player has open to read straight away. If they have it open in the editor, their next save is refused rather than putting the old values back. Their editor stays open, puts their own changes onto the new version, which keeps the hit points you set, and asks them to confirm before saving; where you both changed the same thing, they choose which to keep. The same goes the other way when you are editing a sheet the player changes, including one opened with **Edit character sheet** from the roster's right-click menu.

**What each system offers.** The rolls on the menu depend on your campaign's game system, because not every system has something meaningful to compute from a stat block:

| System | Stat-block rolls |
|---|---|
| 5E | Full — abilities, saves, skills and combat, with bonuses derived from ability scores and Challenge Rating |
| Fantasy d20 | Full — using the modifiers printed on the stat block, with Fortitude/Reflex/Will saves |
| Horror d100 | Custom Roll only — a percentile system has no d20 rolls to offer |

If a token doesn't have a stat block, or you're running one of the systems above that offers none, there's a custom roll box at the bottom of the picker — type any valid dice expression (e.g. `3d8+2`) and an optional label, then click **Roll**. The result appears in the log for everyone, with the token's name as context (e.g. *"Goblin: Scimitar Damage = 5"*); an obscured or hidden token, or one on the spirit layer, is named *Unknown creature* there, since the log reaches players who are not sent it.

*Screenshot pending — NPC roll picker with stat-block-derived options.*

### Roll History

The **Dice** tab keeps the rolls made in your campaign and the messages in one scrolling list, oldest at the top and newest at the bottom. It's stored on the server, so it survives a refresh, a navigation away and back, and a dropped connection — yours and your players'. Come back the next evening and last session's rolls are still there, initiative rolls included. An initiative roll for a token not every player can see (hidden, on the spirit layer, or on a map you have not switched to) is kept as a secret roll: you and whoever rolled it see it.

**What each person sees.** Players see the open rolls plus their own secret ones. You see everything, including your players' secret rolls, marked as such — the same oversight you have live. That filtering happens on the server, so a player reloading the page never picks up a roll they weren't meant to see.

**Personal notes are the exception.** The **Notes** tab gives every member their own Markdown notes for the campaign, and those you cannot see — not through the interface, and not by any request the app will answer. It is the one place a player has that you have no window into, deliberately: unlike a secret roll, nothing about a player's private planning needs settling by you. You get the same tab for your own notes, equally private from them.

**Downloading notes.** The **+** menu of the **Notes** tab has **Download my notes** for every member: their own notes and saved rolls as one Markdown file, as the download for a campaign they have left. For you it also has **Download campaign notes**: your lore notes, shown to the players or not, the lore a former DM of the campaign had shared with the players, and the recap of every past session. Each note names who wrote it, and the line above the list says how many of whom are in the file. Lore a former DM never shared, or changed after handing over the seat, is not in it, and no player's note is in either of your files. Do this before you delete a campaign, as everyone's notes and handouts go with it.

Your players are told this plainly now. The secret-roll checkbox used to read "only you can see", which was not true and set an expectation you could not keep; it reads "hidden from other players" instead, and the confirmation says your DM can still see it. Nobody is going to be surprised later that you were watching.

**Clearing it.** Only you can, with **⋯** (**More**) at the top of the log, then **Clear roll history**, and confirming with **Clear history**. It takes the rolls out of the log for everyone, and they stay out when they reload. The rolls aren't destroyed — they're hidden from the log from that point on, so a dispute about what someone rolled an hour ago is still settleable from the database. Ending a session does *not* clear history; if you want a clean slate, clear it yourself.

> A pause stops no dice: players' rolls reach the table and the history while a session is **paused**, wherever they roll.

### Managing Token Visibility

Some tokens shouldn't be visible to players until the right moment. A token on the spirit layer is seen only by players on the spirit layer (see [The spirit layer](#the-spirit-layer)).

To hide a token from players entirely, right-click it on the map and choose **Players see → Hide from Players**, open **Edit Token** and switch off **Visible to players**, or choose **Hide from players** in its **⋯** menu in the Token roster. All three work for any token, whether it is a character, a creature or an object. A creature or an object can also be placed already hidden: switch on **Hidden from players on placement** in the **Add token** window, which is how you stage a monster in a room before the table knows it is there. A hidden token is never sent to players at all, so it cannot be found by pointing at its square or by reading the page, and it stops lending its sight to any player view or preview. **Show to players** (on the right-click menu, **Hide from Players** again, which takes its check mark off) puts it back. On your own map a hidden token stays, slightly faded, with a small crossed-out eye at its upper left. A roll you make for it (its **Roll**, stat block card, sheet or initiative row) is a secret roll by itself, so the table is not told that something hidden acts; in your dice log it carries the token's own name, marked *(hidden)*.

### Riders and Mounts

A token can ride another, a rider on a horse or a driver on a cart. Right-click the rider (long-press on a touch screen) and choose **Mount on**, then the mount; the rider moves onto the mount's square and is drawn on top of it. From then on the two move as one, whichever of them is moved, by dragging or with the arrow keys, and at the map's edge they stop together. **Dismount** on the rider's menu lets it go; it stays where it stands. A mount may carry several riders, but a rider cannot carry riders of its own, and both must be on the same map and plane.

You may couple any two tokens. A player may couple only two tokens they control, and may always take their own rider off. Coupling is how a player moves a mount they do not control: once you put their character on your horse, dragging their character takes the horse along. The horse itself still answers only to you. Giving either token a new controller, sending either to the other plane, removing the mount or moving only one of them to another map ends the coupling.

A hidden mount stays hidden: its rider is still shown to the table and moves as usual, while the horse beneath it moves unseen. Duplicating a rider, or saving it as a template, gives a token that rides nothing, and a campaign export leaves couplings out.

### Taking a Grappled Creature Along

A creature grappled through a won contest moves with its grappler: drag the grappler, and the creature ends beside it. In a fight each foot then costs double, unless the creature is two or more sizes smaller. To leave it behind, right-click the grappler and take the check off **Take along**. A player has the same on their own token.

### What an Object Is Made Of

For a token of the type Object, **Edit Token** has **Substance**. Choose what it is made of and attacks meet its Armor Class, while poison and psychic damage do nothing. **Sturdiness** and its size give the hit points the rules suggest, which **Use** puts on the token. **Armor Class**, **Damage threshold** and **Break DC** are yours to set, and **Areas hit it** lets damaging areas on the map deal it damage. Players are not told any of it.

### What Befalls a Creature

The rarer things you do to a creature in a 5E campaign stand in its right-click menu (press and hold it on a touch screen), each only on a token it applies to. Players never see these entries.

- **Roll initiative as group**, with several creatures selected: one roll for identical creatures, one each for the others. They join the order if they are not in it yet.
- **More → Mark as in Lair**, on a creature in the initiative order whose stat block has lair actions. A check mark shows it; choosing it again takes the mark off.
- **More → Out of breath**, in a fight: the creature's last rounds are counted as an effect, and then it drops to 0 hit points. End the effect when it can breathe again.
- **Weakness**, on a creature whose traits name one, such as a vampire spawn: **Sunlight**, **Running water** or **Stake to the heart**. A drow has **Sunlight** alone.
- **More → Affliction** opens a window with the SRD's sample diseases, poisons and madness. Choose the targets and whether the effect is **Hidden** from the players, then press **Apply to**. The window then says for each creature what happened and what is left for you to do by hand, such as damage or exhaustion. With several creatures selected it starts with all of them.

On the **Effects** tab of a creature's stat block or a character's sheet, and on the token card of a creature with neither, a disease or a poison has its next step on its row: **Next save**, which the server rolls (**Passed** and **Failed** appear where it cannot), **Show symptoms** for a disease that incubates, and for Sight Rot **Next rest** and **Eyebright**, a rest with a dose of the ointment. Under a **Charmed** or **Frightened** you set by hand, **From** says which creature on the map it comes from.

In a fight, the movement in the turn line of the stat block or the sheet also has **Fly** and **Burrow** for a creature with that speed. A player has them for their own character.

### Placing Summoned and Raised Creatures

In a 5E campaign, a cast of Conjure Animals, Conjure Celestial, Conjure Elemental, Conjure Fey, Conjure Minor Elementals, Conjure Woodland Beings, Animate Dead or Create Undead has **Place creatures** under its line in your log. The caster's right-click menu has it too and then also asks for the spell. Players never see either.

1. Check the slot, then choose how many creatures and which. The window offers what the spell and its slot allow, from the campaign's Creature Library.
2. Press a square on the map for each. The dashed ring is the spell's range. A square that is out of range, behind a wall or taken is marked in red with the reason. You may still use it. With the keyboard on the map, the arrow keys move a square and Enter takes it.
3. **Undo last** takes the last square back. **Done** places all of them at once, and only then do the players see them. You may place fewer than the spell allows.

Escape, or the **X** in the bar, drops the choice. The creatures belong to the player who controls the caster's token, and they leave with the spell. A caster who no longer concentrates on a conjuring spell cannot place its creatures.

A feature or an item of your own books can change the creatures its holder summons: more hit points, a bonus to hit, to damage and to saves, magical attacks, temporary hit points as they arrive. With **Effects** on **Automatic** they have it as they are placed. On **Suggest** a card asks you, with **Apply** and **Leave as it is**. On **Manual** nothing happens by itself. **Features of its summoner** in the token's editor switches it on or off at any time. The creature's stat block names each feature under **From its summoner**, for you alone. The same goes for a companion bound to a character by the **Owner** in its creature editor.

### Obscuring a Token's Identity

Sometimes the table should see that something is there without knowing what: a creature the party has not identified, a shape in the dark, an ally in disguise. Right-click the token and choose **Players see → Obscure Identity**, or use the same switch in **Edit Token**, the Token roster or the Token Manager. Players who do not control the token then see a plain grey shape with a question mark where it stands, the hover card calls it an unknown creature, and so does its row in the initiative tracker. Its name, picture, conditions, hit points, disposition, facing, who controls it and what kind of token it is are not sent to their browsers at all, so nothing can be read from the page either. You keep seeing the token as it is, with a small **?** badge as a reminder, and looking through a player (**View**) shows you the shape the table sees. Rolls you make for it from its stat block, and its initiative roll, appear in the players' dice log as *Unknown creature* (in yours under its own name, marked *(hidden)*); the roll's label and dice still show, so when the attack's name would give the creature away, use a custom roll with a plain label. A roll a player makes from their character's sheet is headed with the character's name, with the player shown beside it as *(rolled by …)*, so obscuring a player's token hides the token, not the player or their character. **Reveal identity** (on the right-click menu, **Obscure Identity** again) puts everything back.

Obscuring is a switch you set by hand. It does not follow the light, since the rules have no half-seen state between dim light (a creature is lightly obscured) and darkness (heavily obscured), and a player's own token is never obscured to them.

---

## The Creature Library

The Creature Library is your DM-side catalog of creature templates — stat blocks, images, and metadata ready to place on the map as NPC tokens.

### Opening the Creature Library

Choose **Library › Creatures** (on a phone **⋯ › Creatures**) to open the Creature Library panel. The library shows all available creature templates: both **SRD creatures** (imported from Open5e) and **custom creatures** you've created for this campaign.

**Library rows.** The Creatures, Spells, Items and Tokens tabs list their entries in the same rows: a round symbol or picture, the name, and under it a few facts. Creatures show their **CR** with their size and type, spells their level (or **Cantrip**), school and range (**Touch**, **Self** or so many ft), and items what their kind needs, such as a weapon's damage or an armor's AC, and their price. Tap or click a row to open it for its details and its **...** menu, which a right-click, a long press or the context menu key on the row opens too. An open creature, spell or item ends with **Source:**, which names the book it is from, **SRD 5.1**, **Server** or **This campaign**. The first heading over the creatures and the spells has the order: by name, or by CR or level, lowest or highest first.

### SRD Creature Seeding

The first time you open the Creature Library on a new server, it may be empty. An administrator clicks **Import 5E SRD creatures** in the empty list, or **+** beside the search and then **Import SRD creatures**, to fetch the full 5E SRD bestiary from Open5e. This populates the library with hundreds of ready-to-use creatures, for every campaign on the server. Once they are in, the same menu offers **Update SRD creatures**.

**Only an administrator can run the import**, because every campaign on the server shares what it adds. If you are a DM but not an administrator, the empty library says so instead of offering the button: ask your server's administrator to open the Creature Library in any campaign of theirs and import the creatures, and they appear in yours too.

- The button names the system it imports because it always seeds **5E** content, whatever system your campaign uses. It stays available in any campaign — a 5E stat block is a reasonable starting point for homebrew — but you'll be importing 5E monsters
- Seeding takes a few seconds, and the button says so while it runs. If Open5e cannot be reached, or takes more than 15 seconds over a page, the import stops, says why, and adds nothing; try again later
- SRD creatures are **global** (shared across all campaigns on the instance) and **read-only**
- You can duplicate any SRD creature to create an editable custom version
- **Update SRD creatures** rewrites the SRD entries from Open5e. Pictures, favourites and links from tokens stay, and custom creatures and imported books are never modified. Creatures already on maps, and your own copies, keep their old stat block: place them again

### Importing Stat Blocks from Markdown

An administrator can add creatures to every campaign's library from Markdown files of 5e-style stat blocks, such as your own homebrew notes, under **Administration › Library › Import book**:

1. Pick one or more `.md` files, give the **Book name**, a **Tag** (letters, digits and dashes, such as `homebrew`) and the book's **Edition**.
2. Leave **Replace entries this tag already holds** off unless you want a file imported before under the same tag to overwrite what is stored. Off, an entry the tag already holds is kept as stored (with any corrections made by hand) and counted as **kept as stored**.
3. Click **Check import**. Nothing is stored; each file is read for creatures, spells, items, species, backgrounds and feats, and the dialog shows under **Found** how many of each kind it would bring, how many it keeps as stored and how many it refuses. For creatures it also counts their lair actions, their regional effects and the characters of their descriptions, so a section that was not read is noticed. Switch off a kind you do not want. **Warnings** lists, per file, line and entry, what to look at in the book: a text that stops mid-sentence or is empty, a word a space seems to split (`ad vantage`), stray characters (`]*`, `~`), a creature with no Challenge line, no actions or no hit points, a spell without classes, a field kept as a trait because it holds no number, a magic weapon's damage or an armor's Armor Class read from its text, or one its text does not give. Such text is never changed or completed.
4. Click **Import** to store them.

What the import cleans by itself, and only this: page comments (`<!-- Book p. 12 -->`) left in a text, a word a line end split with a hyphen (`crea-` / `ture`), and a paragraph printed twice. An item's text also ends at the next heading of its own level (listed as skipped) unless that heading holds a table.

A class or subclass feature, a species trait and a feat may bring a short line of their own: a first paragraph `**In short:** One sentence.` in its text, of at most 180 characters. The import takes it out of the text and stores it beside it. Players read it only where they may read the text, and a line that is too long or more than one sentence stays in the text as it was written and is listed under **Warnings to check**.

A text can also say what the app is to do with the feature. Write a paragraph of its own that starts with one of these labels in bold; the words stay in the text, and the check lists what was read as rules and what was not:

| Paragraph | What it does |
|---|---|
| `**Always prepared:** Bless, Aid; 5th level: Haste` | These spells are always prepared, from the level named |
| `**Added to the spell list:** Light; 5th level: Fly` | These spells can be learned or prepared with the class's own |
| `**Uses:** PB per long rest` | A count of uses. A number, `PB`, `level`, `2 x Druid level`, `Wisdom modifier`, or a sum with `+` |
| `**Die:** add d6 to your checks; 5th level: d8` | A die for attacks, checks, saves or damage. `take d6 off another's attacks` lowers a roll |
| `**Heals:** 2d6 + Wisdom modifier, one creature, 30 feet, bonus action` | Healing with **Use** on the sheet |
| `**Once per creature:** until a long rest` | The healing in the same text works once on each creature until it rests |
| `**Choose:** 2; 6th level: 3 of Keen Wick, Warm Plate` | A choice from a list |
| `**In items at once:** 2; 6th level: 3` | The chosen options go into items, so many at once |
| `**In an item:** weapon or armor, +1, attunement, resistance to cold` | In the text of such an option: what the item gains |

In the text of a magic weapon, `**On a Natural 1:** 1d4 fire damage` hurts the one who attacks with it; any other words are shown when it happens. A companion whose numbers grow with its owner has a trait `**Grows with Its Owner.** Armor Class + PB; hit points at least 4 x Ranger level; attack bonus + PB; save DC + PB; damage + PB; saving throws + PB`. A number such as `11 + PB` replaces the printed one, `+ PB` is added to it (each attack and damage keeps its own number), and `at least 20` takes the higher of the two. Damage is the hit's own: `1 piercing damage` grows too, and so does the damage with two hands, extra damage after it does not. Saving throws are those the stat block lists, or all six where it lists none. A hit point maximum you type on the token stays as the least it has. The editor refuses a class that neither the rules nor your library has. The import keeps it and warns, and the number counts 0 until the library has the class. Its token takes the numbers of the character that summoned it, or of the only character of the player who controls it, and follows when that character gains a level. The editor of a grown stat block shows the printed numbers: a number typed there is the printed one and grows from there.

What you or an administrator set for a feature before is never written over, and rules set by an import stay when the book is deleted. Players' sheets take them with **Update features**.

What is read: a `### Name` heading per creature, its size, type and alignment in italics, fields with bold labels (`**Armor Class** 15 (natural armor)`, or `- **Armor Class:** 15` in a list), the six scores as a `| STR | DEX | CON | INT | WIS | CHA |` table, traits and actions as `**Name.** text`, and sections as a bold line or a `####` heading (**Actions**, **Bonus Actions**, **Reactions**, **Legendary Actions**, also in the singular; **Actions for …** and any other **… Actions**, such as **Juggler Actions**, group ordinary actions under their name). Paragraphs after an action, such as numbered options or a spell list, stay with it. A block ends at the next heading, a page marker `<!-- p. 12 -->`, a `---` rule or a lair section. A heading with no Armor Class (a template or a variant) and an older block whose fields are not bold are skipped and listed. Paragraphs after the last action that do not go on with its rules are kept as the creature's description, which only the DM sees; the warnings say how many and where they start.

What a creature's text says in its own way is kept:

- **A sentence where a number belongs** (`**Hit Points** equal to its keeper's level`, `**Challenge** — (0 XP)`) stands among the creature's traits, and the number stays empty; a leading number is taken. The same goes for the Armor Class. A token placed from a creature without hit points starts at 10, one without an Armor Class is attacked with the hit or miss left to you, and the encounter rating lists one without a challenge apart. The form for editing a copy shows 10 in an empty **AC** or **HP max**, and saves it
- **A bonus action that offers options** ("one of the following:") keeps the entries under it as its options, as many as it counts, or all to the end of the section; the warnings name them
- **An object** may have its fields on one line without bold marks (`Armor Class: 12 Hit Points: 40`), with its attacks below. It is stored with 10 in each ability score and a speed of 0 ft.

Species, backgrounds and feats:

- **A species** is a heading with a `... Traits` heading below it, or with its traits as a list of bold labels right under it, where **Size** names a size, a choice of sizes (the first is stored) or a height, and **Speed** a number of feet; rules on what these mean are no species, nor is a heading that ends in `Template`. Under a plural or paired heading (`## Moths and Half-Moths`) its name is the traits heading's. A **Size** without a size word is worked out from the height: Small from 2 to 4 feet, Medium from 4 to 8
- **A subrace** may stand under `... Subraces`, or say that it has "the wisp traits plus the traits below". It joins its species and takes its size, speed and traits. The species must be in the same file or in the SRD; else the subrace is refused and the warnings name it
- **A feat** is a heading, or anywhere a line `**Feat: Lantern Keeper**` with `*Prerequisite: ...*` below it. The other headings of that file are read as feats too where one of them has a prerequisite or an ability increase, or under a heading **Feats**; else none is, and the warnings name them
- A species' description over 20,000 characters is cut to the text next to its traits

Words outside the blocks are given to the creatures they are about, wherever in the file they stand:

- **A lair**: a `##` or `####` heading such as `A Gloomwing's Lair`, with its **Lair Actions** and **Regional Effects**, goes to the creatures whose name holds that name and which have legendary actions, or, where none has, to the creature of just that name. The longest lair name wins, and a lair section printed right after a stat block wins over one from elsewhere
- **Lore**: the words under a `#`, `##` or `####` heading go to the creatures whose name holds the heading's (`Gloomwings` finds `Ashen Gloomwing`, and `Wyrm` finds `Emberwyrm` unless the file has a heading of that creature's own name; a lair in the same chapter still finds it). Under a `#` or `##` heading before its creatures, they go also to the blocks that follow it, up to the next such heading or a block that has a heading of its own. A `####` heading reaches other chapters only for names that begin with it. A chapter with words but no stat blocks (`Demons`) goes to the later blocks whose type carries it as a tag (`fiend (demon)`), up to the next `#`
- **Optional rules**: a `Variant: ...` heading (`####`, or `###` without an Armor Class) goes, under its title, to the creatures of the `#` or `##` heading above it, or only to those of them its title names; a title that names nobody goes to the creature whose own `####` heading stands nearest above, or to the whole group if it has the group's name in it. `### Sidebar: Variant: ...` is read the same. Nothing in it becomes a trait or an action

A description holds the words on the group first, then the kind, the creature itself, its lair, and last any optional rules. Words that match no creature are left out; the warnings say so where they stand beside a stat block.

- An imported creature names its book, or the **tag** where the book has no name, after **Source:** in its open row, where others say **SRD 5.1** or **This campaign**. Every campaign's DM can place and duplicate them; no player can read them. A campaign archive leaves them out, since they belong to no campaign, but it carries what the campaign made from them: a copy made with **Duplicate** is the campaign's own, and a placed token keeps its stat block on the map. Its description is the exception: unless typed on the token, it is read from the library creature, so it goes when that creature is deleted and is not in an archive
- Importing a file again keeps the creatures the tag already holds as they are, and only gives one with no description, lair actions or regional effects the file's; with **Replace entries this tag already holds** on, it updates them in place, keeping their pictures, favourites and, where the file has none, their descriptions. A creature of the same name as an SRD one is kept beside it, and listed first
- **DM only** in **Administration › Library** keeps a book or a single entry from players (see [Entries Only the DM Sees](#entries-only-the-dm-sees))
- **Delete book** in the book's **...** menu in **Administration › Library** removes every row it brought, creatures included, and its **DM only** switch with it. Tokens already placed keep their stat blocks, without the description read from the library
- **Match token pictures**, in the menu of the Creature Library's **+**, gives each imported creature without a picture the server's **global** token picture of the same name (case, spaces and punctuation aside), such as one uploaded in a ZIP of tokens. A creature with none shows the symbol of its type. Run it again after uploading more

### Tables and rules of your own books

**Administration › Library** also lists the classes, races and feats with their symbols; choose a row to pick another one. A feat without a pick shows its kind, read from the English words of its text.

**Administration › Library › Tables and rules** takes what your own books bring beside their entries. Each is a JSON file:

- **Encounter budget**: the XP thresholds by level and the factors by number of creatures that encounters are rated by. Mistwarden brings none. **Import** stores the file in place of the one there, **Remove** in its **...** menu deletes it after a question.
- **Roll tables**: every roll table of one book. **Check import** says first what is new, changed or deleted: a table of that book that is not in the file is deleted. **Import** then stores them. For a file without any table it asks once more, as that deletes all tables of the book.
- **Feature rules**: what features of your own books do on a sheet. **Download** in its **...** menu saves those stored as a file that can be imported again. An import replaces the rules it names, removes those whose `mapping` is `null` in the file, and leaves the rest. The window says how many will be removed before you press **Import**. It lists every rule the server refused, and every warning. A long file takes a few minutes, as the server takes a limited number of requests a minute.

A feature rule can say, beside what the SRD's own features do:

- a resistance that holds only against damage from spells
- extra dice on a spell's damage, on every roll or once a cast; extra healing by a formula; healing dice at their highest on a creature at 0 hit points
- an aura that gives attackers of its holder's side advantage, hinders saves, changes initiative, stops a creature or speeds it up, or deals damage or gives temporary hit points as a turn starts or ends. While its holder is hidden, players do not read its name
- crit dice, a damage reroll or a bonus to weapon damage for one damage type
- healing dice rolled again (`reroll` with `on: ["heal"]`), on every healing roll of the character
- cantrips, or the spells of one school, cast as a bonus action (`bonusAction` with `castCantrip`, `castEvocation` and so on). In a fight such a spell takes the action while it is free, and the bonus action after that, so take your other action first

A rule for a spell holds one effect, or up to six with names of their own. With several, **Apply effect** asks which one the spell is cast with, and a cast at a target is rolled without one.

The shapes of the files stand in the [API catalogue](../backend/docs/API_DOCUMENTATION.yaml), under the `PUT` of `/api/admin/encounter-table`, `/api/admin/library-tables` and `/api/admin/feature-mappings`.

### Browsing and Searching

The library supports:

- **Search** — Type in the search bar to filter by creature name
- **Challenge Rating filter** (**CR**) — Narrow down by CR
- **Type filter** — One creature type, such as Undead
- **Source filter** — **Campaign** for your own, **Server**, **SRD 5.1**, or one or several books
- **Pagination** — Results load in pages; scroll down and click **Load more** to fetch additional creatures. Sorted by challenge rating, the list says how many creatures there are in all, and the button how many are left

The library lists your campaign's game system's creatures, and those with no system recorded; no other system's are offered. A campaign with no game system set lists every creature.

### Favorites

Star your most-used creatures for quick access. Choose **Add to favorites** in a creature's **...** menu, and **Remove from favorites** to take it out again. Favorites are stored **per-campaign, per-user** — your favorites in one campaign don't affect another.

Favorites appear in a collapsible **Favorites** section at the top of the Creature Library panel, above the main creature list. Expand it to see all your starred creatures with one click.

> **Note:** Favorites are per campaign — starring a creature in Campaign A does not star it in Campaign B.

### Placing Creatures on the Map

Click any creature in the library to expand its details, then click **Place**. A new NPC token is created in the middle of what your screen shows of the map, on the nearest square no other token stands on. While the **Hidden** switch over the list is on, as it is at first, a hostile creature is placed hidden from the players; **Reveal to Players**, in the bar at the token, shows it. Token templates have the same switch, and it holds for these two lists alone: **Add token** has a switch of its own, and a summoned creature is hidden only if its caster's token is. The token has:

- The creature's name
- Its stat block (viewable and editable in the token editor)
- Its hit points, taken from the stat block's **HP Max** (creatures with no HP recorded start at 10 — adjust in the token editor)
- Its HP bar **shown to players** only when its disposition is friendly or neutral; a hostile creature, or one with no disposition, keeps its hit points secret until you switch on **HP bar for players** in the token editor
- Its image (if one has been associated)
- Default disposition from the template (hostile, friendly, or neutral)
- Display mode from the template (round, top-down, or full art)

### Creating Custom Creatures

Click **+** beside the search at the top of the Creature Library (an administrator then chooses **New creature** in its menu) to create a custom creature. The form opens in a window of its own, and **Edit** in a custom creature's **...** menu opens the same one. **Create** or **Save** keeps it, and closing a window you typed in asks first. Fill in:

- **Name** — Required
- **Token image** — Optional. Click **Browse Assets** to pick from token images already in your asset library, or **Upload New** to add one. See [Creature Token Images](#creature-token-images) below
- **Creature type** and **Alignment** — Optional (e.g., Small humanoid, neutral evil)
- **AC** and **Speed**
- **HP max** — Hit points given to tokens placed from this creature, at least 1
- **CR** — Chosen from a list. Used for filtering, and in 5E it also sets the creature's proficiency bonus — see [Saving Throws and Skills](#saving-throws-and-skills) below
- **Disposition** — Friendly, neutral or hostile
- **Ability scores**
- **Traits, actions and more** — A fold with the rest, open while you make a new creature: saving throws and skills (you mark which ones the creature is proficient or expert in, and the bonuses are worked out for you), damage and condition defenses, senses, languages, traits, actions, bonus actions, reactions, legendary actions and a description

Custom creatures are scoped to your campaign and fully editable. **Delete** in a custom creature's **...** menu asks first, naming it; tokens already on a map keep their own copy of its stats. A custom creature belongs to the campaign: if the account that made it is deleted, it stays in the campaign's library, and whoever runs the campaign can still edit or delete it.

A stat block can hold up to 64 KB of text in all, about ten times the largest creature in the SRD (the Vampire). That is room for very long homebrew descriptions; a stat block over it is refused when you save it, with a message saying it is too large (64 KB maximum). If a very long stat block will not save, shorten its text and try again. Each box also stops at its own limit as you type:

| Box | Longest |
|---|---|
| Name, Creature type, Speed, a trait's or action's name | 200 characters |
| Alignment | 100 characters |
| Damage vulnerabilities, resistances and immunities, Condition immunities, Senses, Languages | 500 characters each |
| A trait's or action's description, Notes | 5,000 characters |
| Description | 10,000 characters |

Each list of traits, actions, bonus actions, reactions or legendary actions holds up to 50 entries. When the server refuses a creature or template for any other reason, the form shows that reason, naming the field it is about.

### Saving Throws and Skills

Rather than typing a number for each save and skill, you mark what the creature is
good at and Mistwarden works out the bonus. This applies everywhere a stat block is
edited: the Creature Library, the editor of a saved token, and the token editor on a
token already on the map.

**In 5E**, each save and skill has a round mark, and each press on it goes one step on:

- **Proficient** — adds the creature's proficiency bonus
- **Expertise** — doubles it. The next press takes both away again

The bonus shown with each one is the total that gets rolled, and it is the
ability modifier plus whatever proficiency you've marked. A commoner with Wisdom
14 who is proficient in Perception shows **+4** — +2 from Wisdom, +2 from
proficiency. Make her an expert and it becomes +6.

**Where the proficiency bonus comes from.** It's derived from Challenge Rating,
on exactly the same scale a player character's comes from level — a CR 7 monster
gets the same +3 a 7th-level character does. It's shown at the top of the section
with its source ("From CR 1/4"), and changing the CR or an ability score updates
every derived bonus immediately.

| Challenge Rating | Proficiency Bonus |
|---|---|
| 0 – 4 (including 1/8, 1/4, 1/2) | +2 |
| 5 – 8 | +3 |
| 9 – 12 | +4 |
| 13 – 16 | +5 |
| 17 – 20 | +6 |
| 21 – 24 | +7 |
| 25 – 28 | +8 |
| 29 – 30 | +9 |

**Overriding a value.** Homebrew doesn't always follow the table, and a few
published creatures don't either. Press the number of any save or skill to type a
value directly. A small pencil marks it, and emptying the number puts it back to the
derived one. If a typed value is far outside what the creature's abilities and CR
could support, it's marked with a warning triangle and a line that says so. The value
is still saved, it's just flagged so a typo doesn't pass unnoticed. You can also override the proficiency bonus itself.

**Existing creatures keep their numbers.** SRD creatures and anything you made
earlier are read, not rewritten. Mistwarden works backwards from the printed bonus to
show the right marks — an SRD Goblin opens already showing Stealth as
expertise, still at its printed +6. Where a printed value doesn't fit the rules
(the Night Hag is one), it's kept exactly as published and marked as set by hand.
Change its Dexterity or CR and the bonuses it is proficient in follow: give that
Goblin Dexterity 16 and its Stealth becomes +7.

**Ability scores.** A creature's ability score can be from 0 to 30. A bigger
number stops at 30 when you leave the box, and a box you leave empty keeps the
score it had.

**In Fantasy d20** this section looks different, because that system works
differently: creature stat blocks print final modifiers rather than deriving them
from proficiency ranks. You'll see **Fortitude, Reflex and Will** instead of six
ability saves, a **Level** instead of a Challenge Rating, **Attribute modifiers**
(Str +4, Dex -1) instead of ability scores, and you enter each modifier directly.
Mistwarden warns if a number looks far off for the creature's level, but never
changes it. The stat block then reads as that system prints one: its level, its
modifiers, and Fort, Ref and Will. A 5E creature used in a Fantasy d20 campaign
keeps its Challenge Rating, shown as CR.

**In Horror d100** nothing is worked out, because the rules have no
Challenge Rating or proficiency bonus. There's no Challenge Rating box, and a
rating a creature was given before 1.6.0 is kept but no longer shown. The six
score boxes are named as the stat block shows them (STR, DEX, CON, INT, POW and
CHA), and **Skills** takes each skill by name with the number the creature's
stat block prints. A characteristic can be from 0 to 999 and a skill up to 999,
enough for the largest creatures the rules describe. There's no box for SIZ or
EDU yet.

### Editing Custom Creatures

Open a custom creature's row and choose **Edit** in its **...** menu to open it for editing. You can update any field — name, stat block, saving throws and skills, image, disposition, and everything under **Traits, actions and more** (traits, actions, legendary actions, etc.).

SRD creatures, and those an administrator imported from a book, belong to every campaign on the server. **Edit** in the **...** menu of one opens it all the same, and **Save** makes a copy with your changes for your campaign, named with **(Custom)** unless you change the name. The original stays as it was, and closing the window without saving makes nothing.

### Creature Token Images

The **Token image** field in the creature editor gives you two ways to set a picture:

- **Browse Assets** — opens a grid of the token images already available to you. Use the search box to filter by name, then click one to select it. Click it again to deselect.
- **Upload New** — adds a new image. The upload dialog opens pre-set to a **token** asset scoped to **this campaign**, which is what you usually want: everyone in the campaign can then use it, and it appears in Browse Assets from then on. You can change the type or scope in the dialog if you need to.

The grid only ever shows images you have access to: platform-wide assets, your own personal uploads, and assets belonging to campaigns you're a member of. Uploads are validated by their actual file contents rather than their file extension, so renaming a document to `.png` won't get it through.

*Screenshot pending — Creature editor with the token image picker expanded.*

Whatever you choose here becomes the default image for every token placed from that creature. To change the image on a single token that's already on the map without touching the template, use the token editor instead — see [Changing a Token's Image](#changing-a-tokens-image).

### Duplicating SRD Creatures

To customize an SRD creature without modifying the original:

1. Click the creature in the library to expand it
2. Choose **Duplicate** in its **...** menu
3. A new custom copy is created with "(Custom)" appended to the name
4. Edit the duplicate freely — change stats, add an image, rename it

---

## The Spell Library

The Spell Library lists the spells a campaign can use, each with its level, school, casting time, range, components, duration and, where it has one, the area it fills: a circle (a sphere seen from above), a cylinder, a cone, a line or a cube, with a look such as fire or cold. Open it with **Library › Spells** (a player's **Library** tab holds **Spells** and **Options** alone), or **⋯ › Spells** on a phone. Every member of the campaign can read it; players cannot change it.

Each row shows the spell's level (or **Cantrip**), school and range (**Touch**, **Self** or so many ft); the rest shows when you open it. The **Level**, **Range** and **Source** filters narrow the list. It holds four kinds of spell, which the **Source:** line of an open spell and the **Source** filter tell apart:

- **SRD 5.1**: the spells of the System Reference Document 5.1, which an administrator imports with **Import SRD spells** (in the menu of the **+** beside the search), once, for every campaign on the server. The server fetches them from Open5e and reads each spell's area from its own text (a "20-foot-radius sphere", a "line 100 feet long and 5 feet wide"). A spell whose text names no area clearly, such as one that only makes light, gets none; give a campaign spell of the same name an area if you want one. The entry then reads **Update SRD spells**: it adds no spell twice and brings the stored ones up to date. They cannot be edited.
- **Server**: spells an administrator adds for every campaign on the server.
- **Imported**, named by its book or its source tag: spells an administrator imports from Markdown files for every campaign on the server (see below). Players see everything of one but its description, which they are told is available to the DM, unless you turn on **Players read book texts** in the **Rules** tab of **Campaign settings** (off by default; it lets this campaign's players read the texts of imported spells, classes, species and feats, and is kept in a campaign export); you and an administrator read it in full. They cannot be edited, only imported again, and no campaign export carries them.
- **Campaign**: spells you add with **+** beside the search (an administrator then chooses **New spell** in its menu), for this campaign only. **Edit** and **Delete** stand in an open spell's **...** menu. The spell's window has a field **Material** for the material component and its price, such as "a pearl worth 100 gp", which **Material components** in the **Rules** tab goes by when the spell is cast. No other campaign sees them, and a campaign export carries them (the SRD's and the server's stay on the server).

Two spells may share a name. Where they do, the campaign's is the one a character sheet uses, then the server's, then an imported one, then the SRD's, so a campaign's own Fireball replaces the SRD's at your table. Where the one used has no area but one of the same name further down the list has (an imported spell whose text names none, beside the SRD's), **Place area** and **From spell** place that one's area, and its look if the spell used has none.

**Importing spells from Markdown.** An administrator can add spells to every campaign's library from Markdown files of 5e-style spells with **Administration › Library › Import book**, as for stat blocks (see Importing Stat Blocks from Markdown).

What is read: a heading per spell (any level), its level and school in italics (`*3rd-level evocation*`, `*Evocation cantrip*`, with `(ritual)` after the school for a ritual), then the fields with bold labels, `**Casting Time:**`, `**Range:**`, `**Components:**` and `**Duration:**`, one per line or as list items (`- **Range:** 60 feet`). An optional `**Classes:** Bard, Wizard` line names the class spell lists the spell is on, for a class filter; the SRD spells carry theirs. A duration starting with "Concentration" marks the spell as one. Everything after the fields is the description, an "At Higher Levels." paragraph included, up to the next heading or a page marker `<!-- p. 12 -->`; `---` rules are left out and dice written as LaTeX are read as plain text. A name written in capitals is stored in title case. The area and the look are read from the spell's own words as for the SRD spells. A heading with no Casting Time, such as a chapter title, a spell list or a summary, is skipped and listed. Text longer than the library keeps refuses the spell rather than cutting it.

- Importing a file again updates its spells in place. A spell of the same name as an SRD one is kept beside it, and a character sheet uses the imported one
- **Delete book** in the book's **...** menu in **Administration › Library** removes its spells with the rest of what it brought

**Placing a spell's area.** In the **Spell area** card, **From spell** opens a picker that searches the library by name and level. Choosing a spell sets the shape and size, the look and the label, and turns on **Place for everyone** where you may place areas. The picker lists the spells with an area, and **Any spell** in its **Area** filter lists the others too. On a 5E character sheet, a spell the library knows by name, in any case, and has an area for, has **Place area** in its row's "..." menu while the campaign shows a map (open the row, or right-click or long-press it); an item that makes an area has it too. It casts nothing and spends nothing: it opens the **Spell area** tool with that spell, and a sheet that lies over the map folds away. A placed area keeps its own copy of the shape, size, look and label, so changing or deleting the spell later changes nothing on the map. Players place areas for everyone only while **Players may draw** is on; for them **Place for everyone** is on at first, and they can delete their own areas. A player needs no character sheet or token to use the tool.

The SRD credit its licence asks for is shown at the foot of the library whenever it may list an SRD spell.

## Entries Only the DM Sees

An adventure book spoils its own treasures and villains when players can read them in the library. An administrator can keep a whole book, or a single entry, from players: **Administration › Library › DM only** has a switch for each book and a search for single entries.

- A book's switch also covers what is imported into it later. Switch a single entry off and players may see it again, while the rest of the book stays hidden.
- Players do not find a **DM only** entry anywhere: not in the library, not in the character builder, with or without a campaign.
- In your own campaign you see it as before. Open its row: **DM only** stands under its source.
- **Show** lets the players of this campaign see it, and **Hide** takes it back. It is in the **...** menu of an item, a spell or a creature, and a button in the open row of a class, race, background or feat. Other campaigns are not affected.
- What a character already has stays readable on its sheet, for everybody who may read the sheet. So you can give a player a **DM only** item without showing it in the library. A scroll or a staff you give casts its **DM only** spell too.
- A name typed on a sheet does not open a **DM only** entry while an entry players may see has the same name. The sheet then shows the one players may see.
- Where several books tell one name, players get a version that is not **DM only**, whatever book was picked before. You see that one too, and **Version** in the opened row, or in the character builder, has the **DM only** one beside it.
- Your own version of an item that you made before the administrator hid it stays as you set it. Use **Hide** if the players should not see it.

This is for keeping surprises, not for secrets: whoever runs a campaign of their own on the server sees these entries there. An administrator can close that with **Who can create campaigns** under **Administration › Settings**.

## The Item Library

The Item Library holds the items of your campaign: the server's items (which an administrator adds or imports for every campaign) and the campaign's own. Open it with **Library › Items**, or **⋯ › Items** on a phone. Only you see this tab; players add the items they may see to their 5E sheets with **Add item** on the sheet's **Inventory** tab, and never see a hidden one.

Each item's row shows what its kind needs, such as a weapon's damage or an armor's AC, whether it asks for attunement, its price (in its largest whole coin: **1,500 gp**, **15 sp**) and **Hidden** for one the players cannot see. Open an item for its rarity, exact cost (in gp, sp and cp), weight (where the campaign tracks encumbrance), description and the rest, with **Changed here** for a server item you changed for this campaign, **Hidden from players** for a hidden one, and its **Source:** at the end. Search by name, and filter by **Kind**, **Rarity** (**Mundane** for ordinary items) or **Source**, which also has **Changed here** and **Hidden**. An open item has **Give** and a **...** menu:

- **Change** (a server item): change its price, or anything else in the form, for this campaign alone; the server's item stays as it is. The item then shows **Changed here** when open, and **Reset** drops your changes again. Saving without a change keeps nothing.
- **Edit** and **Delete** (your own items), and **+** (**New item**) beside the search: one window with the name, item type, whether it is magical, its rarity and whether it needs attunement (and by whom), what its type asks for, such as a weapon's damage and properties, its value, its weight where the campaign tracks encumbrance, a description and whether it is hidden.
- **Hide** and **Show**: a hidden item is shown only to you and to a player whose character holds it. Hiding a server item keeps a hidden version of it for this campaign.
- **Give**: pick a 5E character of the campaign and a quantity in the **Give item** window; the item is added to its inventory, or the row that already holds it gets more. With an **Unidentified name** the player sees only that name. The fold **Cursed** gives the item with a curse its player does not know of, with or without an unidentified name: what it does, whether it **Holds the attunement** or **Cannot be taken off**, and when it **Shows itself** (**When attuned**, **When worn or held** or **When the DM reveals it**). Without a text there is no curse. The SRD's cursed items bring their own, so the window has no fold for them and asks for an unidentified name (see [Unidentified and Cursed Items](#unidentified-and-cursed-items)).

**Effects** at the end of an item's window say what the item does while it is equipped, and attuned where it asks for that: a bonus or a penalty, a value it sets, advantage or disadvantage, damage resistance, condition immunity or a sense. **Add effect** opens one window for each, and **When** lets it wait, for example for no armor. Three more kinds: **Healing on a hit** gives the holder the damage the hit dealt, or half of it, after the target's defenses. An object gives nothing. **Summoned creatures** is what its holder's summons get, with numbers such as `PB` or `Wizard level`. **Who can use it** names classes, a level or attunement: for anyone else the item's effects do nothing, and while **Ammunition and charges** is on **Automatic** a player cannot cast from it either. A thief's Use Magic Device ignores classes and levels. The sheet of a character that holds the item counts them. An item whose rules the app knows by its name, such as a Cloak of Protection, shows them as **Built in**. They apply only while the item has no effects of its own. The app reads no effects from an item's description, an imported book's included, except what a weapon does on a Natural 1 and an injury poison.

**Poison for a weapon** under **Add effect** makes an item an injury poison: the save DC, the poison damage, the conditions and how long they last, and how long it stays on the weapon. A new one starts with plain values for you to change. Whoever carries the item then has **Coat a weapon** in the sheet's Inventory. The next hit asks for the save and does the rest. Basic Poison, Drow Poison, Purple Worm Poison, Serpent Venom and Wyvern Poison are built in by their names. What you put on the weapon of a creature whose sheet the players cannot read stays hidden from them. After a secret attack the poison stays on the weapon, and the event tells you to end it by hand.

A sheet's row from the library keeps a copy of the item's name, weight, value, attunement and effects. When you change the item (or change or reset a server item for the campaign), the sheet's editor shows **Library changed — apply?** under the row, and **Apply** copies the new values; quantity, equipped, attuned and notes stay the player's.

## Roll Tables

**Library › Tables** (on a phone **⋯ › Tables**) is for you alone: your campaign's random tables and those an administrator imported from a book. Players see no table and no roll you keep to yourself. A table opens in place with its rows, what each gives, and where it is from.

- **Roll** shows the result to you alone. **Roll and tell** also posts the rolled text in the chat, without the table's name and its dice. The button decides it before the roll.
- **+** (**Import a table**) adds a table from a JSON file with a `name`, a `die` such as `d100` or `2d6`, and `rows`. A row has `from`, `to` and `text`, and may name what it `gives`. The [API reference](API_REFERENCE.md#random-tables) has the whole shape. The server refuses a file whose rows do not cover the die, and says which totals are missing.
- **...**, also by right click or long press, has **Download**, **Replace with a file** and **Delete** for your own tables, and **Copy to my tables** and **Download** for the library's. There is no editor: download a table, change the file and replace the table with it.

**Treasure.** In a 5E campaign, a result with coins or items is given out in the same window. The coins are shared evenly among the characters whose switch is on, and what does not divide goes to the first of them. Each item goes to the character you choose, or to nobody. Nothing is on a sheet until you press **Give**, and then all of it is or none: if one sheet refuses, the window says why. Pressing **Give** again after a lost connection gives nothing twice. The SRD's cursed items cannot be given here, as they need an unidentified name: give them from **Library › Items**.

**Damage, healing and effects.** In a 5E campaign, a row can also hurt, heal or put an effect on creatures. The result's window then has **Targets**, which start with the creatures selected on the map. Press **Apply** and it happens to each of them, with their own resistances counted. The window says what was done to whom. With **Effects** on **Automatic** in the campaign's **Automation** settings, it happens at once to the creatures you have selected as you roll, and the opened table names them first. With nobody selected it waits for you as before. An effect goes by the name in the row, never by the table's.

## Saved Tokens

Saved tokens (token templates in the API) let you keep reusable token configurations — image, stats, HP, size, disposition, and more — so you can place them on any map without re-configuring each time.

### Opening the Saved Tokens

Choose **Library › Tokens › Saved tokens** (on a phone **⋯ › Tokens › Saved tokens**). The panel opens in the same place as the Creature Library. It lists the first 100 and says so when there are more; the search finds the others.

### Saving a Token

There are two ways to make one:

1. **From the library** — Click **+** (**New saved token**) beside the search and fill in the window of that name: name, image, token type (object, NPC or player), display mode, size, max HP, disposition, notes, and for an NPC an optional stat block.
2. **From the map** — Right-click any token on the map, or press and hold it, and select **More → Save to Library**. This captures the token's current image, type, disposition, display mode, size, HP, notes, and stat block.

**Max HP** is the saved token's hit points. **Show HP bar** only decides whether players see them, so a monster can have hit points with its bar hidden. Leave Max HP empty for something that has no hit points, such as a chest.

### Placing Saved Tokens on a Map

Expand a saved token in the library and click **Place** to create a new token from it on the current map, placed as a creature is, the **Hidden** switch included. The token has all of its properties.

### Editing and Deleting Saved Tokens

Expand a saved token and choose **Edit** in its **...** menu to modify its properties, or **Delete** to remove it permanently. Delete asks first, naming it.

**Save** changes only what you edited. One saved from a wounded token keeps its current hit points when you rename it, and changing Max HP keeps a full one full. Changing an NPC to another type removes its stat block.

For a saved **NPC**, **Stat block** in the window opens the full stat block editor, in the sections **Stats**, **Skills**, **Actions** and **Details** — AC, ability scores, saves, skills, traits, actions, bonus actions, reactions, and legendary actions — so you can build a complete monster once and reuse it across maps and campaigns. Saves and skills work exactly as they do in the Creature Library: mark what the creature is proficient in and the bonus is derived from its ability scores and Challenge Rating (see [Saving Throws and Skills](#saving-throws-and-skills)). The right-click NPC roll picker (see [Rolling for NPC Tokens](#rolling-for-npc-tokens)) reads from the same stat block, so a saved token with a well-filled-in action list gets clickable attack and damage rolls automatically.

### Copying Saved Tokens to Another Campaign

If you DM multiple campaigns, you can copy a saved token from one campaign to another. Expand it, choose **Copy to campaign** in its **...** menu, and pick the target campaign from the list. A message at the top of the library names the campaign the copy went to, or says why it could not be made. You must have the DM role in both campaigns.

---

## Campaign Export & Import

Export your campaign as a portable `.mistwarden` archive and import it on another Mistwarden instance. It is not a full backup: characters, the players' notes, handouts and sessions are not in it (see **What's NOT included** below). For a full backup, whoever runs the server uses **Backups** in the Admin Panel.

### Exporting a Campaign

1. Open the campaign and choose **Campaign settings** (the gear in the top bar, on a phone in **⋯**)
2. In the **Campaign** tab, find **Export**
3. Optionally switch on **Include audio** (off by default to reduce file size). It adds the sound your atmosphere plays: the ambient track and the tracks of your playlists (and any track an older time-of-day period still names, though it is never played)
4. Click **Export campaign**
5. In Chrome and Edge, choose where to save the file; the archive is written there as it arrives. Other browsers download it as they would any file, and save it once it has all arrived

A large campaign takes as long to export as your connection needs; nothing gives up after a set time. Choose where to save within a minute or so: on a large campaign, the web proxy that comes with Mistwarden gives up on a download that nothing has taken for longer than that, and the export has to be started again.

**Size limit.** A campaign archive can hold up to **500 MB** of pictures, sound and campaign data, which is the most an import accepts. If the campaign's files add up to more, **Export campaign** says how large they are instead of making an archive no server could import. If leaving out audio would bring it under the limit, the message says so; otherwise remove maps or pictures the campaign no longer uses and export again. Each person can export 20 campaigns an hour, one at a time.

**What's included:**
- All maps (images, grid settings, wall segments, fog, lighting, and the drawings, those for you alone included)
- All tokens placed on maps
- Custom creatures and their stat blocks
- Saved tokens, and the campaign's own spells, items, classes, species, backgrounds, feats and random tables
- Your own notes, lore and session notes, unless you turn **Include my notes** off: with their folders, and which lore the players read. The pictures in their text go with them. **Whoever gets the archive can read them all**, so turn it off for a copy you give away
- All associated asset files (map images, token images) that you can open yourself. Those in the campaign's own library and in your own **Personal** library go with their name, description and tags, so the Asset Library shows them in the imported campaign as it does here, and its search and tag chips find them as they did. A picture from another member's own library that the campaign uses, such as a player's token art, goes as its file alone, named after it in the imported campaign: what its owner called it stays theirs. A picture's or sound file's name over 255 characters, which versions of CozyVTT before 1.5.2 kept from an upload, goes shortened to 255 with its extension kept, as an upload shortens it today. A picture that has been deleted, or that someone uploaded to their own library and who has since left the campaign, is left out: the map or token that used it arrives without a picture, with everything else intact. Such a map shows "This map has no picture" until you choose one in **Edit scene**; a token without one is drawn as a plain marker until you choose one in the token editor
- Campaign settings: name, description, game system, time of day, spirit layer, the **Chat and players** settings and everything on the **Rules** tab, **Automation** and the ability score methods included. An archive made before automation, ability score methods, the message cooldown and the AI permissions were carried imports with those at their defaults
- With **Include audio** on, the sound files the atmosphere uses, so the ambient track plays again in the imported campaign. Without it, the imported campaign's ambient sound has no track, its playlists come without the tracks that were left out, the import window says which, and you can choose new ones in the Music panel

**What's NOT included:**
- Character sheets (player privacy)
- Handouts: documents, gallery pictures and who sees them
- Everyone else's notes, and everyone's saved rolls. **Download my notes** and **Download campaign notes** in the **+** menu of the **Notes** tab save yours as text files
- Session records and recaps
- Chat history and the dice log
- Effects in force, running clocks and the initiative order
- What is secret about an item, favorite creatures, which books the campaign allows, and which **DM only** entries you show the players
- Files nothing in the archive uses
- SRD creatures (they're re-imported on the target instance)
- User accounts or membership data
- A picture or sound file that is itself a symbolic link on the server; the backend log names it

### Importing a Campaign

1. On the **Dashboard**, choose **Import campaign** in the **...** menu beside **Create campaign** (a row of its own while you have no campaign)
2. Drop a `.mistwarden` archive (or an older `.cozyvtt` one) on the window, or click the drop area (or press Enter on it) to choose one
3. Review the preview: scene count, creature count, saved tokens, asset count, and total size. The window reads these from the archive on your computer, so nothing is uploaded until you import
4. Optionally rename the campaign and switch **Import tokens** on or off
5. Click **Import campaign**
6. Once complete, click **Open campaign** to jump in

While **Importing campaign** is showing, the window cannot be closed: Escape, a click outside it and the X do nothing, so you always see how the import ended. The window can be closed again once it says the import is complete or has failed.

An archive can be up to **500 MB**. Anyone with an account can import one, players included, and becomes the new campaign's DM. Each person can import 20 campaigns an hour, one at a time. If the import window says the archive is larger than the server accepts, the web proxy in front of the server has a lower size limit than Mistwarden's; whoever runs the server can raise it as the deployment guide describes.

The imported campaign is created fresh with new IDs — it does not interfere with any existing campaigns. You become the DM automatically.

An archive exported by an older version imports into a newer one, with its game system and its drawings for the DM alone. It does not work the other way: 1.7.0 changed the names an archive gives the game systems and the DM, so 1.6.0 and older import an archive from 1.7.0 or later with no game system and without the drawings for the DM alone.

**What comes back as it was, what is shortened, and what is left out.** Everything in the archive is held to what Mistwarden itself can store, so whatever arrives can be opened, edited and saved again. When the import finishes, its window lists anything it had to change under **Changed to fit**, and anything it could not bring in under **Left out**, each with the reason. The map count it shows is the maps it made.

- **Kept as it was:** everything a campaign made in Mistwarden holds, up to the limits the app itself has: maps up to 500 by 500 squares with any grid size from 10 to 500, up to 1,000 tokens, 5,000 walls and doors and 200 lights on each map, and their fog. The Map Library lists the maps in the order the original did, and the campaign opens on the oldest.
- **Refused as a whole:** an archive of more than 1,000 files (one for each map and each picture or sound file), or with more than 10 MB of creatures, of token templates or of one map's data. Nothing is imported. Exporting checks the same limits and says when a campaign is over them, so a campaign that exports can be imported again.
- **Creatures and token templates past 2,000:** an archive carries up to 2,000 of each. Any after the first 2,000 are left out and listed under **Left out** as one line. Exporting a campaign with more than 2,000 custom creatures or token templates says so instead of saving an archive.
- **Shortened:** a map name over 200 characters, a token name over 200 characters, an asset's name over 200 characters or description over 1,000, token notes over 5,000 characters, and text or lists in a stat block longer than the creature editor allows (an action's description over 5,000 characters, say, or more than 50 actions). Older versions stored some of these at any length, and an imported creature that kept them could not be placed on a map or saved.
- **Game system:** a campaign or creature whose game system this server does not know, from a hand-edited archive for example, is imported with none.
- **Moved:** a token that is not on a whole square, or that hangs off the edge of its map, is put on the nearest whole square inside it. On a map whose tokens do not snap, a token between squares keeps its place, to a hundredth of a square.
- **Left out on its own:** a token that Mistwarden cannot store (one with no position, for example), and any tokens past the first 1,000 on a map. The rest of the map is imported. A stat block that cannot be stored even when shortened is left off its token or template, which are kept; a creature, which needs one, is left out.
- **Walls, doors and lights left behind:** a wall, door or light that Mistwarden cannot store, one more than 500 squares outside its map, and any past the first 5,000 walls and doors or the first 200 lights on a map are not imported. The rest of the map is. The window lists these under **Changed to fit**, as a note on the map they belonged to, and not under **Left out**.
- **Left out whole:** a map larger than the map limits (more than 500 squares on a side, a grid size outside 10 to 500, or more than 30 miles per square). Make the map smaller on the server it came from, export again and import that.
- **Files built too deeply:** a data file built far more deeply than any export writes, as a damaged or hand-made file can be, costs only what it holds. For a map, that map is left out; the creatures file leaves out every creature, and the token templates file every template, each listed under **Left out**. In the campaign's own files (its settings and the lists of what the archive holds) it stops the import, with a message naming the file.
- **Pictures and sound** that are missing from the archive, larger than an upload of their kind may be, or not a format the upload window accepts, are left out, and whatever used them arrives without them. So is a picture over the size and frame limits an upload has (see [Asset Types](USER_GUIDE.md#asset-types) in the User Guide), with the limit it is over as the reason.

An import either brings in the whole campaign or nothing at all. If it stops part-way, because the archive turns out to be damaged or the server runs into a problem of its own, no half-made campaign is left in your list and none of its pictures are left on the server. The window says what went wrong; when the problem was the server's, it says so and whoever runs the server can find the details in its log. Try again once that is sorted out.

### Security Notes

Imported archives are validated at multiple levels:
- File paths are sanitized to prevent directory traversal
- Each file inside the archive is unpacked a piece at a time and stopped as soon as it passes its limit, so a small archive that would unpack to gigabytes (a "zip bomb") is refused without harm. The limits are 10 MB for each of the campaign's data files, the upload limit of its kind for each picture or sound file (50 MB for a map picture unless your server's admin has changed it), and 500 MB for the whole archive. A picture or sound file over its limit is left out of the import; anything else over a limit stops the import with a message saying which
- An archive listing more than 1,000 files is refused before it is opened
- An archive with a file name longer than 1,024 bytes is refused before any file in it is read. An export from this version never writes one: a picture's name in the archive is its ID and its extension
- Each picture and sound file must be, by its content, a format the upload window accepts for its kind (a map picture is PNG, JPEG or WebP; a token picture PNG, JPEG, WebP or GIF; a sound file MP3, Ogg or WAV), and is stored as what it really is, whatever the archive calls it. Anything else is left out of the import
- All JSON data is validated against strict schemas with size limits, the same ones the app applies when you make or edit a map, token, creature or template. Data built more than 32 levels deep, far deeper than any export writes, leaves out the map holding it, or every creature or every template when it is in their file, and stops the import when it is in the campaign's own files
- New UUIDs are generated for all entities — nothing from the archive can reference existing data

---

## Managing Your Players

### Preparing Character Sheets Before Players Join

If your players are new to the system — or haven't accepted the invite yet — you can build sheets for them in advance and let them pick one up when they arrive.

Open **Character Templates** from the dashboard and click **New template**, or build a character normally and use **Save as Template** in the editor. Either way the result is visible to everyone on your instance, and a player copies it with one click: they get a character of their own, fully theirs to edit, and your template is unchanged.

This is worth doing for a one-shot or a new group. Rather than talking four people through character creation at the table, publish four templates beforehand and let each player take one and rename it.

Templates are per game system, so a 5E template is only useful to a 5E character. See [Character Templates](USER_GUIDE.md#character-templates) in the user guide for the full details, including why a template's image has to be a global asset.

### Viewing the Roster

The roster in the **Party** tab gives you a real-time view of all players and their characters. During a session, you can see who's connected.

### Changing a member's role

1. Open **Campaign settings** (the gear in the top bar, on a phone in **⋯**) and find **Members** in its **Campaign** tab.
2. Beside the member, choose **Player** or **Spectator** in the role picker.

The change is saved as soon as you choose, and you are told so, as "Mara is now a spectator". If it is refused, for example because they have just left the campaign, the picker goes back to their role and the message says why.

**It takes effect at once**, even if they are in the session: their page changes its controls without a reload, and the map, the initiative order and the drawings are sent to them again as their new role sees them. A spectator watches: they see the map as a player with no token does, chat, whisper and ping, but cannot roll dice or initiative, move or edit tokens, draw, or edit a character (see **Spectators** under [Inviting Players](#inviting-players)). Their characters stay in the roster, and a token that names them stays theirs: they cannot move it while they are a spectator, and can again once they are a player. What a character of theirs has going, such as a held spell or an open reaction card, stays too, and is yours to end or answer meanwhile.

The picker is beside everyone but you, the campaign's owner included. An owner you make a spectator keeps what owning the campaign gives them: **Owner settings**, deleting the campaign and taking the DM seat back. The DM's own role does not change here: to step down, hand the seat on (see [Handing the game to someone else](#handing-the-game-to-someone-else)).

### Removing a Player

To remove a player from your campaign, open **Campaign settings**, choose **Remove** in the **⋯** menu beside them under **Members**, and confirm with **Remove**. For somebody without a character, the **⋯** menu in the **Party** tab has **Remove from campaign**, which asks the same. For a spectator the question is **Remove spectator** and the message "Spectator removed from campaign". The keyboard focus then moves to the next member in the list (the one above when you removed the last), or to **Invite player** when no other member can be changed.

**It takes effect at once**, even if they are in the session at that moment.
They stop being able to chat, roll or move anything, and stop seeing what the
rest of the table is doing, without waiting for them to close the page. Their
page says "You were removed from this campaign." and takes them to their
dashboard. Deleting a campaign does the same for everyone at its table, with
"This campaign was deleted."

**Their characters leave with them.** Each of their characters is taken out of
the campaign: it stays theirs, but you and the other players can no longer open
or edit its sheet, and nothing they change on it reaches your table except its
picture. What the character had going ends:
spells it cast on others or held by concentration, their areas and summoned
creatures, grapples, control it had taken, and its open reaction cards. A token on the map that was bound to one of those characters stays
where it is, and follows the character's picture if they change it. Whether
someone at your table can see that picture depends on which campaign the
character was in when the picture was saved:

- **Your campaign:** the picture is in your campaign's library, and everyone at
  your table goes on seeing it.
- **No campaign:** it is the player's own file, which someone at your table can
  see only while they share a campaign with the player.
- **Another campaign:** it is that campaign's file, which someone at your table
  can see only while they share a campaign with the player, or are in that
  other campaign themselves.

So once the player is out, the token shows its placeholder on every screen that
can no longer see its picture. A picture they choose after they are out is
saved the same way, as their own file while the character is in no campaign or
as the other campaign's file while it is in one, so your table cannot see it
either, apart from the cases above.

**Their personal notes and saved rolls stay theirs.** Nothing they wrote in the
**Notes** tab or saved under **Saved** is deleted. They can still read it, and
download it, from their dashboard, and it is back in the campaign if you invite
them again. You still cannot see any of it. If you delete the campaign, their
notes and saved rolls for it are deleted with it, along with everyone else's.

**Players and spectators can also leave on their own**, with **Leave
campaign** at the end of their **Party** tab or in **⋯**; you are not asked. Leaving does
what removing does: their characters leave with them, their notes and saved
rolls stay theirs, their page says "You left this campaign.", and the rest of
the table sees them go as after a removal. Their tokens stay where they are on
the map, and their entries in the initiative order stay, for you to keep or
remove. To have them back, invite them again, by name or with the invitation link.

Two people cannot be removed: whoever is currently the DM, and whoever owns the
campaign. If you were handed the DM seat by the owner, they stay at the table as
a player and you cannot remove them, so their menu has no **Remove**. Hand the seat back if you want to step away
(see [Handing the game to someone else](#handing-the-game-to-someone-else)).

### Horror d100: DM's Notes

A Horror d100 character's sheet has a **DM's Notes** box, on the **Story** tab of the sheet's editor, for you alone. Open it with **Edit character sheet** from the roster's right-click menu; the box says "Only you, as the DM, can see or change these." Only the DM of the campaign the character is in sees or changes the notes. The character's player and the rest of the table are never sent them, and a save by anyone else leaves them as they are.

The notes stay with your campaign. If the character is moved into another campaign, brought into one when its owner accepts an invitation, or copied, the notes are left behind, and a character in no campaign shows them to nobody. **Save as Template** leaves them behind too, since everyone on the instance can read a template, even when you are the one saving it. Notes written before version 1.5.2, including any a player typed into the box, are shown to the DM only.

**Original values.** A character made before version 1.7.0 was converted to the rebuilt sheet, and the bottom of its **Story** tab lists what it held before: the old characteristics, hit points, Sanity, Luck, MOV and every old skill value. You see it for every such character in your campaign, as its owner does, and nobody can change it, so it settles what a number was when a player asks. **Kept as written**, at its end, lists any value the rebuilt sheet had no place for, exactly as it was typed; the player or you can copy it to where it belongs. See [Horror d100](USER_GUIDE.md#horror-d100).

### Character Assignment

Players assign their own characters to your campaign when they accept an invitation. If a player needs to swap characters (e.g., death, retirement, trying a new one), they can reassign from their Characters page, or you can coordinate with them.

### Sharing Handouts

The **Handouts** tab holds what you show your players, in one list: pictures, the campaign's documents and your lore notes. **Notes** is what you write for yourself; **Handouts** is what you show. The list stands in your folders, with what is in none under **No folder** first; a lore note or document whose folder is just **Lore** or **Handouts** counts as that. **One list without folders**, the button in the panel's head, sorts everything by date instead. **All**, **Pictures**, **Documents** and **Lore** narrow the list, and the search field finds an entry by name. Tap a folder's head to fold it; the **⋯** beside its name (or a right-click, or press and hold) has **Add pictures here**, **Rename** and, for a folder of pictures, **Move up** and **Move down**.

Each row says who sees it: **Everyone**, **Players** (a picture or a document, for the players you choose) or **Hidden**. A lore note is for everyone or hidden, and its editor says which; sharing or hiding one changes the players' open lists at once. What is hidden stays in your list only: a player's list, the document's file and the pictures it names never reach them. A player's list goes by the day they were shown each entry and names no folder.

**+** has four entries: **Upload pictures** (hidden until you show them), **Upload document** (a PDF, text or Markdown file that belongs to the campaign; the window asks who sees it, **Everyone** at once, the **Players** you choose right after the upload, or nobody yet with **Hidden**), **Add from library** (one of your own documents, or a global one such as a rulebook an admin uploaded to the Library, shared at once; it stays where it is and is not copied, so if you edit it later the table reads the new version) and **New lore note** (hidden until you share it). A picture shown to a player opens on their screen.

A row's **⋯** menu has **Open**, **Edit** (lore notes), **Rename** (pictures), **Move to folder** (a `/` in a name makes a subfolder, listed under its full path) and **Remove** (a picture leaves Handouts; its file stays in your library), **Remove from campaign** (a shared-in document: it leaves the campaign and is not deleted) or **Delete** (a lore note, or a document that belongs to the campaign: for everyone and for good, after asking; if something still uses the document, a second window says where and removes it only if you choose **Delete anyway**). Delete is also how to remove a document whose uploader has since deleted their account. A global document hidden from the campaign leaves its list, but the Library file itself stays readable to every account on the instance, as it always was.

A picture in the campaign's library, uploaded with **Campaign**, that you embed in a handout by its address as the User Guide shows, shows to every member of the campaign in that handout, even a map picture of a map the table is not on: sharing the handout is showing the picture. That holds for a handout you wrote or uploaded yourself, written in the campaign or shared with it from your own documents or the global ones, while you are the campaign's DM; a handout of another campaign of yours shared with this one does not show this one's pictures; after the DM seat is handed over, it holds for the new DM's handouts and no longer for yours. A picture in your **Personal** library is not shown this way, and nor is a global document someone else wrote. A document is read for its pictures when you upload, write or save it: only its first 1 MB, and its first 200 addresses, far more than a handout holds, so a picture named after those does not count. Take a picture out of the handout, or stop sharing it, and players see it only while the table is on a map using it again. A player sees the shared list and can read and open everything on it, and nothing else. They cannot share, unshare, or edit a document that is not theirs, and the server refuses those regardless of what the page offers. **Edit** shows in the reader only for someone who can edit that document: who can is who can delete it (see [Editing](USER_GUIDE.md#editing) in the user guide).

As the DM you can edit any of the campaign's own documents, whoever wrote them, for example a co-DM who has since left. A DM who hands the seat on and leaves the campaign can no longer edit the documents they wrote there. A document shared in from someone's own library stays theirs to edit.

**Keeping notes current.** Text and Markdown documents can be edited in place: open one and press **Edit**. This is the natural home for a running session log or a set of house rules that change as the campaign goes on, since the table always reads the latest text and you never re-upload. See [Documents](USER_GUIDE.md#documents) in the user guide for formats, sizes and what is and is not allowed.

---

## Running a Session

### Measuring and Area Templates

Two tools on the map's rail help you work out what a spell or a move actually reaches. Both draw on your screen only — they aren't saved to the map, and nobody else sees what you're measuring, unless you switch on **Place for everyone** for a spell area.

**Your players have both tools too**, working the same way on their own screens, so a player can check their own spell's reach without asking you to measure it for them. The one difference is the ruler, below.

**Ruler** (**Measure**, the ruler icon) — click a start point, then move the cursor to measure the distance between two squares in feet, using the map's own scale and its diagonal rule. For a player there's nothing to click: their ruler always measures from their own token. On a touch screen, tap the start, which shows as a dot, and then the end, and the line stays; the third tap starts again. Or put your finger on the start and slide it to the end. While the ruler is up a finger measures and does not move the map; use two fingers for that. While you hold a token you tapped, a tap puts it down, as it would with the ruler away.

**Spell area** (the target icon) — opens its card beside the rail and overlays a spell area on the map. Pick the **Shape** (**Circle**, **Cone**, **Line** or **Square**), set the size in feet (or pick one of the common sizes beside it), and move the cursor to position it. Click the map to pin the shape in place; with a shape pinned, moving the cursor aims cone and line templates. Press **Esc** to drop the placement, and again to put the tool away.

**Aiming a cone or line.** Click the square the effect comes from — usually the caster's token — and that square becomes the pivot. Moving the cursor then swings the shape around it, and the point it starts from slides around that square's edge to follow: straight out the middle of an edge when you aim along a row or column, out the corner when you aim diagonally. It always leaves on the side you're aiming at, so the shape sweeps *around* the token rather than back through it. The pivot stays put however far you swing, so you can keep turning until you've found what the attack actually catches.

**Placing something away from the caster.** Some effects aren't measured from anyone — a wall of fire is a line you drop wherever you like within range. **Alt+click** places the shape freely: it ignores the grid and pins the origin exactly where you clicked, and the shape then turns about that point. Setting **Snap** to **Off** in the **Spell area** card does the same for every click or tap until you set it back to **Grid**, which is the way on a touch screen.

Otherwise templates snap to your map's grid, so a shape covers whole squares rather than straddling them:

- **Square** (a cube) — always axis-aligned, covering exactly the squares it should. A 10 ft cube on a 5 ft grid covers 2×2 squares; a 15 ft cube covers 3×3. It doesn't rotate, because a tilted square can't line up with a square grid
- **Line** — starts at the edge of the square you pinned and is centred across its width, so a 20 ft × 5 ft line laid along a row or column covers exactly 4×1 squares. Widths that come to an *even* number of squares (10 ft on a 5 ft grid) sit half a square into the rows either side, because the line is centred on the square you pinned rather than on the line between two squares — Alt+click if you need one placed exactly
- **Cone** — its point sits on the edge of the square you pinned, so the cone leaves that square evenly. Its shape follows your campaign's system: in 5E it is as wide at its far end as it is long, and in Fantasy d20 it is a quarter circle. The spreading edges are at an angle, so they'll still cut across squares — that's the shape, not a bug
- **Circle** (a sphere or a cylinder) — centred on the square under the cursor

**Who is in a placed area.** By default a square counts when the area covers any part of it; a square that only shares an edge or a corner with the area does not. A creature is in the area when any square it stands on counts, whatever its size, so a Huge creature with one of its nine squares in a Fireball is caught. A line counts a square by **Who is in a line** in the Rules tab: **Middle** (the default) when it covers the square's middle, **Third** or **Quarter** when it covers at least that much of the square, **Touched** when it covers any part. On a hex map the same goes for each creature's hex; a token placed between squares counts by the squares it covers where it stands. Changing either setting updates who is in each zone at once; nobody takes an area's damage for it. This decides who rolls a spell's save, who a zone acts on, the feet a creature walks inside Spike Growth and the squares an area makes difficult terrain. An aura ("within 10 feet of you") keeps counting by the centre of a creature's space. To count every area that way, as before, set **Who is in an area** in the Rules tab from **Touched squares** to **Centre**; lines then count that way too, and their row is off.

**Optional check rules.** In the Rules tab, three switches change the checks and saves you ask for. **Automatic success**: an ability or skill check succeeds without luck where its DC is at most the ability score less 5, or, with proficiency, 10 or less (15 from level 11). With **Show the DC** on, nothing is rolled; with the DC hidden the dice fall as ever and only you are told that it succeeded. A d20 or a total thrown with real dice is kept as thrown and passes by the same rule. A creature in a form always rolls. **Proficiency die**: for a character, a die stands in for the proficiency bonus (+2 a d4, +3 a d6, +4 a d8, +5 a d10, +6 a d12, two dice with expertise). The exception is real dice: a player who types their total keeps the fixed bonus, as the sheet shows it. A player who types only the d20 has the app roll the proficiency die. **Skills with another ability** (on to begin with): off, a skill is asked with its own ability only. Rolls made from a sheet itself are not changed.

**An NPC's attitude.** On the card of an NPC on the map, **DM notes** list what a Charisma check can get from it at DC 0, 10 and 20. **Attitude in conversation** follows the token's disposition until you pick another, so a foe drawn as friendly can still be hostile. Players are never sent your pick.

**Campaign scores.** For renown, sanity or any other count of your own, the **Party** tab lists each player under **Scores**. Press the pencil to add, change or remove their counters. A player sees their own under **Your scores**, and nobody else's.

**Container capacity.** With **Container capacity** on (under **Encumbrance**), an item's opened row on the Inventory tab has **Kept in**. A backpack or a sack holds 30 pounds of gear, a basket 40, a chest 300, a pouch 6 and a Bag of Holding 500. A fuller one says so; nothing is stopped. A container kept in another weighs there with what it holds, but for a Bag of Holding. Containers are known by these names, and what is kept in one still counts in the carried weight, in a Bag of Holding too.

**Walls and spell areas.** On a map with walls, a spell's area does not reach a square that lies wholly behind a wall or a closed door, seen from where the area starts. A wall a spell raised stops it too if nothing can pass that wall: a Wall of Force does, a Wall of Fire does not. An open door and a window stop nothing. A cube is traced from the creature that casts it; one placed on the map by hand is not stopped. Spells whose text says that they spread around corners, such as Fireball or Fog Cloud, reach round it. An area you draw by hand, without a spell, reaches through walls. A player who names a creature behind a wall is told that the wall keeps the area from it. You can still name one as a target yourself. The squares that count as difficult terrain are not cut at walls. To play without it, switch off **Walls stop spell areas** in the Rules tab.

**A cast on the map.** A spell or feature with an area, cast from a sheet or a stat block with its targets on the map, shows its shape to everyone who can see its caster: it bursts once, then stands as an outline until its damage is applied, or is gone at once when it deals none. Undoing the cast or countering it takes the shape away. A creature in it that a player cannot see stays unknown to them. A template you place by hand stays until you delete it.

**Darkness and Fog Cloud.** Players see them as an opaque area that covers other creatures' tokens; their own stay on top. You see through it. On a map with dynamic lighting players are not sent a creature their characters cannot see in there. On a map without it the cover is only a picture: every token that is not hidden is still sent to the players' browsers. Hide a token whose place must stay secret.

> Sizes use the map's **feet per square** setting (**Grid scale** in Edit scene), which defaults to 5 ft. If your templates look twice or half the size you expect, check that value first.

### Drawing on the map

Draw is for marking up any map with a picture, and the whole table sees it live; to change a map's own picture, on a map you drew, use **Mapmaker** (see [Drawing a map](#drawing-a-map)). On a map with no picture, or one showing "Failed to load map image", **Draw** is not on the rail until the map has a picture again. Click **Draw** (the pencil on the map's rail) to open the drawing tools in a card left of the rail, with the pen chosen. What you draw shows on every screen that has the map, live as you draw it, and stays on the map until it is erased. Click **Draw** again or the **×** on the card, or press **Esc** with nothing half-drawn to put the tools away.

| Tool | How |
|---|---|
| **Pen** | Drag to draw freehand. A click makes a dot. |
| **Line**, **Arrow** | Drag from one end to the other. An arrow's head is where you let go, and grows with the width. |
| **Rectangle**, **Ellipse** | Drag from one corner of the box to the other. |
| **Polygon** | Click or tap each corner, then the first corner again, or **Done** in the card, to close it once it has three. **Cancel**, or **Esc**, drops it. |
| **Text label** | Click or tap where the label's top left corner goes, type up to 200 characters and press **Enter**. **Esc** drops it, and a click elsewhere on the map keeps it and starts another. Its letters are four times the width tall. |
| **Eraser** | Click or tap a drawing to erase it. |

- **Color**: **Your color** first (your player colour, the one your pings have and your laser pointer always takes, where the pen starts), then eight named ones, or any other with the colour wheel or a typed hex code.
- **Width**: from 1 to 64, in the map's own pixels, so a stroke grows and shrinks with the zoom like the map does.
- **Fill: Outline | Filled**: fills a rectangle, an ellipse or a polygon with its colour, which the map shows through.
- **Snap to grid**, a switch: puts the ends of lines and arrows, and the corners of shapes and polygons, on the nearest corner or middle of a square.
- **Who sees it: Everyone | Only me**: with **Only me** the drawing is yours alone. On your screen it is dashed and faded, so you can tell it from what the table sees; it never reaches a player's browser, and it is left out while you look through a player with **View**.

While the drawing tools are up a click draws: it moves no token and opens no door. The right mouse button moves the map, and with a finger two fingers move and pinch it. One finger draws; for the eraser, the text label and the polygon a tap acts and a slide moves the map. A second finger, or **Esc**, drops a stroke you are drawing from every screen; the laser pointer is let go as on a release.

**Laser pointer** has its own button on the rail, under **Draw**, and is not in the card. It always has your player colour, whatever colour the pen has. Press and drag to point. Everyone sees a dot in your colour follow the press live, with a tail of the last moment of movement, so a fast sweep leaves a long tail and a slow one a short tail. Let go and the tail runs into the dot, which stays for a second and then fades; nothing is kept. The dot is sized to the map's squares (about a third of one across), so it grows as you zoom in. With reduced motion turned on in your system there is no tail and the dot does not fade: it goes about a second after you let go. Everyone sees it.

Drawings are the topmost layer of the map: they show over the tokens, and over a player's fog and the dark of a lit map, so the table can plan over ground it cannot see yet ("we'll head this way"). A drawing for everyone shows to every player wherever it is; to keep a note from the players, set **Who sees it** to **Only me**. Looking through a player with **View** (the eye in the top bar) shows the drawings over the fog, as a player sees them, and none of yours alone.

Players can draw too, while **Players may draw** is on in the **Rules** tab of **Campaign settings**, except while the session is paused or has ended; a spectator cannot. The switch is on in every campaign until you turn it off. While a player may not draw, their **Draw** offers only the eraser and **Clear mine**, for drawings of their own on the map, and is gone when they have none. When you turn the switch off, a stroke a player is drawing fades from the other screens within about 4 seconds, and the drawings players made stay until erased. A player can erase only their own drawings, with the eraser or **Clear mine**, and you can erase anyone's. **Clear drawings** erases every drawing on the map, yours and the players', after asking. The **⋯** beside it lists each other member with drawings on the map, with how many, as **Clear Mara's drawings (3)**: it erases that member's drawings alone, for everyone, after asking, and leaves everyone else's. Someone who has left the campaign is listed as **Clear the drawings of someone who has left**.

A map's drawing is shared out: your drawings, and every drawing for you alone, have room of their own, and the players' drawings share the rest, so one player cannot fill the map and stop you drawing. Each share holds 1,000 drawings, and 100,000 points between them, so that a map always fits in a campaign export. Past either, a new drawing is refused, "Your share of this map's drawing is full. Erase some first." for you and "The players' share of this map's drawing is full. Erase some first." for a player, and the stroke goes from the map. The drawings for everyone of someone who has left the DM's seat, or the campaign, count to the players' share; their drawings for the DM alone stay in yours, so the players' share holds only drawings the players can see. A pen stroke keeps only the points it needs to follow its line to within 2 pixels on screen. A campaign export carries every drawing, yours alone among them, and an import brings them back; a Universal VTT export does not carry drawings. When **Edit scene** changes a map's size, its drawings are stretched with it, as its walls are.

### Starting a Session

When your players are ready, click **Start session** in the top bar or in the **Session** tab, which only you have. This:

- Changes the campaign status to **Live** (the **Live** chip in the top bar)
- Lets players move their tokens again if the last session had ended (a paused session is continued with **Resume**, below)
- Logs a system message in chat announcing the session has started
- Starts the timer beside the session number, which counts from the start, breaks included, with **Running** and the time it started under it

While none runs after the last one ended, a banner over the map tells the players that their tokens wait for you, and gives you **Start session** too. **✕** puts your banner away.

**Start session** is there only while no session is running or paused: a paused session is resumed or ended first, so each session has one start and one end.

*GIF pending — Starting a session and seeing the status change.*

### Pausing a Session

Need a break? Click **Pause**. This:

- Changes the campaign status to **Paused**
- Stops players moving and turning their tokens and drawing on the map; they can still erase their own drawings
- Shows players a banner above the map: *The session is paused. Your tokens wait. You can still roll dice.*

*Screenshot pending — Paused session indicator from player view.*

Click **Resume** when you're ready to continue. The same session carries on, and its timer still counts from when it started. Anything you change on the map during the break, such as tokens you hide, move or add, or a map you switch to, stays as you left it: the snapshot pausing takes is a record of where the break began, not something the app puts back.

### Ending a Session

Click **End session** when the adventure is done for the night. The top bar then says **Start session** to you and **No session** to the players, who cannot move tokens or draw until you start the next session. Nothing needs saving: token positions, fog, walls, lights, drawings, chat and the dice history are stored as you play. An initiative order is stored too and is still there next time, so end combat before you finish if you want a clean slate.

An ended session cannot be resumed with **Resume**; the next game is a new session, unless you reopen the last one (below).

The dialog also offers a **Recap for everyone** box. Whatever you write there is kept with that session and shown to **everyone in the campaign** in **Notes**, on the **Sessions** tab, newest first under its month, with the date and how long you played. It is the recap your players read before the next game, so write it for them. Your own plans belong in **Notes**, under **My notes**, which only you can read. **Past sessions** in the **Session** tab leads to the recaps.

Leaving it blank is fine; the session still appears in the list, marked as having no recap.

*Screenshot pending — End session confirmation dialog.*

### A forgotten session ends by itself

A session you never ended, running or paused, ends by itself once nothing has happened at the table for 24 hours: no chat message, roll, attack or damage, no turn in the initiative tracker, no change to a character sheet of the campaign and none to the map the table is on, such as a moved token. A page left open counts as nothing. It is the time since the last of these, not since the start. The session's end time is that last activity, so the length shown stays true, and the chat says *Session 12 ended by itself after 24 hours without play.* The server checks every few minutes, and when it starts.

Cards nobody answered close too: a result still to apply, a saving throw, or a trap that went off, once it is older than the end of the session or than 24 hours. The log then says *Not answered.*, and nothing of it is applied.

**End a forgotten session**, in **Campaign settings** under **Session**, sets this to 12, 24 or 48 hours, or **Off**.

### Reopening the last session

Ended too early, or by itself? While no session is open, **Reopen session 12** stands beside **Start session**. It opens the last ended session again, however it ended, with the same number, notes and log. The time it was closed does not count: its timer and its length are the time you played. When you end it again, the notes box starts with what you wrote before, and what you save there replaces it; empty the box to clear it. Once you have started a newer session, the older one stays ended.

### Editing or clearing a past session's notes

On the **Sessions** tab of **Notes**, open a session's row. Only you have
**Edit** there: click it to rewrite that session's notes, then **Save** or
**Cancel**.

**To delete a recap entirely, clear the box and save.** The entry stays in the
list — it is a record that the session happened — but it goes back to reading
"No recap was written."

This exists for a specific reason. Mistwarden saved session notes long before
anything displayed them, so the first time you open the **Sessions** tab you may find
recaps going back months that nobody has ever seen — including any you wrote as
private reminders to yourself, back when nothing showed them to anyone. Read
through them and clear anything you would rather the table did not see.

Notes are limited to 2,000 characters, the same as the box in the end-session
dialog.

<a id="the-chat-panel-dm-view"></a>

### The Log (DM View)

As the DM, the log works the same as it does for players: type and hit Enter to send, and roll with the dice under the list. Anyone can press **Secret rolls** under the dice; it stays on, coloured, until it is pressed again. A secret roll of yours is seen by you alone: players receive nothing, not even a notice that you rolled. A player's secret roll is hidden from the other players and shown to you, marked as secret.

This is perfect for behind-the-screen perception checks, wandering monster rolls, and dramatic reveals.

**Whispers.** Choose one member in the list beside the message box, which reads **Everyone** until you do, or start a message with `/w` or `/whisper` and their name, and only the two of you see it (see [Whispering to one person](USER_GUIDE.md#whispering-to-one-person)). Your messages carry a **D** in place of a picture, whispers too, and players find you in a **DM** group of your own near the top of that list, so nobody can pass for you by taking your name. Players can whisper to you and to each other, and a whisper between two players is theirs alone: you do not see it, live or in the chat history. Whispers are stored like all chat, so whoever runs the server can read them in its database and its backups. If someone uses whispers to harass another member, removing them from the campaign stops it at once (see [Removing a Player](#removing-a-player)).

*Screenshot pending — Secret dice roll option.*

### Time of Day

**Time of day**, in the top bar's **Atmosphere** card, sets the time of day for the scene. A new campaign has four periods, dawn, day, dusk and night; click one to switch (with more than five periods they are a list). Each period tints the whole map for everyone with its own colour filter, fading over a few seconds, and its name shows with a symbol in everyone's top bar. Time of Day changes only how the map looks: it never starts, stops or changes music, and a mood in force stays in force (see [Moods and the time of day](#moods)). The pencil beside the heading, **Edit times of day**, opens the period editor, where you open a period to rename it, set its colour and its filter with sliders, or delete it, and add new ones. Saving the period editor updates everyone's view at once. Edit the period in force and its new colour applies straight away. Rename or delete the period in force and the time of day ends for everyone: the tint fades. Pick a period to set it again. Changing only the capitals of a name, such as dawn to Dawn, keeps that period in force. If Time of Day has been switched off for the campaign, the card says so in place of the periods, and saving the period editor turns it back on.

Periods from older versions may still name an audio track; it is kept but never played, and saving the period editor drops it. Music comes from moods and the **Music** panel.

Switching the period as the story moves on, from a bright afternoon to a cold night on the road, sets the mood before you say a word.

**Night pictures.** A scene can have a second picture for the night: pick it under **Night picture** in **Create scene** or **Edit scene** (**Clear** takes it off). It must be exactly as many pixels wide and high as the map picture, so walls, lights and tokens sit on it where they sit by day; a picture of another size is refused with both sizes named, and so is a new map picture of another size while the scene has a night picture. Each period in the period editor chooses **Day** or **Night** under **Map picture** (night is Night, the others Day, until you choose), and has a switch **Lights decide** (off until you turn it on; see [Global light](#global-light)). While a Night period is in force, everyone sees the scene's night picture, without the period's tint, since the picture is the night; a scene without a night picture shows its picture under the period's tint as before. A mood's tint still goes over either. Drawing works at night as by day, and the drawings show at both. Mapmaker paints the picture on screen, at night the night picture (when it is one drawn in Mapmaker), and Save writes that picture, keeping its size. On a scene with a night picture, Mapmaker opens only where Save can keep that size, so not on a scene too large to edit on a tablet; Draw works there by day and at night; if the time of day turns while you have paint not saved, you are asked whether to save it to the picture you painted. A player's device holds one picture at a time, so a switch shows the new picture a moment later, starting at its first sharpness level. **Restore defaults** in the period editor gives Day without a tint, Dawn a mild cool pink, Dusk a mild warm orange and Night dark blue (for scenes without a night picture).

*GIF pending — DM changing the time of day and player view updating.*

### Keyboard Shortcuts

Every key in the player guide's [Keyboard Shortcuts](PLAYER_GUIDE.md#keyboard-shortcuts) works for you too, on every token the map shows you. Press `?` on the map, or press the keyboard button in the top bar (on a tablet **⋯ › Keyboard shortcuts**), to see them all on screen. These are yours alone: `E` for **Active effects**, `T` for the DM tools, `H` for a token's visibility, `W` for the walls and lights on your screen, `V` for the lighting preview, keys for the walls (see [Selecting and Moving Walls](#selecting-and-moving-walls)) and their undo, and for **Mapmaker** (see [Drawing a map](#drawing-a-map)):

| Action | Shortcut |
|--------|---------|
| Open or close **Active effects** | `E` |
| Open or close the DM tools | `T` |
| Hide the selected token from players, or reveal it | `H` |
| Show or hide the walls and lights on your screen | `W` |
| Turn the lighting preview on or off on your screen | `V` |
| Nudge the selected walls one pixel | `Arrow keys` |
| Nudge the selected walls one square | `Shift + arrow keys` |
| Select every wall, in **Select** mode | `Ctrl + A` |
| Add a wall to the selection, or take it out | `Shift + click` |
| Delete the selected walls | `Delete` `Backspace` |
| Finish a wall line | `Double-click` |
| Undo the last wall change | `Ctrl + Z` |
| Redo a wall change | `Ctrl + Y` `Ctrl + Shift + Z` |
| Undo the last light change, while the **Lights** tab is open | `Ctrl + Z` |
| Redo a light change, while the **Lights** tab is open | `Ctrl + Y` `Ctrl + Shift + Z` |
| Select part of the picture, while **Mapmaker** is on | `S` |
| Paint with the brush, while **Mapmaker** is on | `B` |
| Erase to the map's own colour, while **Mapmaker** is on | `E` |
| Paint a line, while **Mapmaker** is on | `L` |
| Paint a rectangle, while **Mapmaker** is on | `R` |
| Paint an ellipse, while **Mapmaker** is on | `O` |
| Paint a polygon, corner by corner, while **Mapmaker** is on | `G` |
| Paint a curve, bent by a second drag, while **Mapmaker** is on | `C` |
| Close a polygon or paint a curve as it is, while **Mapmaker** is on | `Enter` |
| Take a polygon's last corner back, while **Mapmaker** is on | `Backspace` |
| Paint a room, whose walls are added when it is saved, while **Mapmaker** is on | `M` |
| Paint a stamp into a square, while **Mapmaker** is on | `P` |
| Fill an area, while **Mapmaker** is on | `F` |
| Paint a line of text, while **Mapmaker** is on | `T` |
| Take a colour from the picture, while **Mapmaker** is on | `I` |
| Copy, cut or paste the selection, while **Mapmaker** is on | `Ctrl + C` `Ctrl + X` `Ctrl + V` |
| Select the whole picture, while **Mapmaker** is on | `Ctrl + A` |
| Erase the selection to the map's own colour, while **Mapmaker** is on | `Delete` `Backspace` |
| Put the selection down, while **Mapmaker** is on | `Enter` |
| Keep a painted line to 15 degree steps | `Shift + drag` |
| Make the brush narrower or wider, while **Mapmaker** is on | `[` `]` |
| Undo the last change to the picture, while **Mapmaker** is on | `Ctrl + Z` |
| Redo a change to the picture, while **Mapmaker** is on | `Ctrl + Y` `Ctrl + Shift + Z` |

On a Mac, use **Cmd** where it says Ctrl. The arrows go to the walls only while the **Select** wall tool holds some; otherwise they move the selected token. While **Mapmaker** is on, `[` and `]` change the brush's width and turn no token, `Ctrl + Z` undoes a stroke and no wall change, the arrows do nothing, and `Delete` and `Backspace` act only on Mapmaker's selection or the polygon you are painting, never on a token or a wall.

### On a touch screen

On a tablet, everything the player guide's [On a touch screen](PLAYER_GUIDE.md#on-a-touch-screen) describes works for you, on every token. And:

| To | Do this |
|---|---|
| Open a token's menu, for **Edit**, **Players see** and the rest | Press and hold the token for half a second. It is the menu a right-click opens there, item for item. |
| Lock or unlock a door | Press and hold the door for its menu. A tap opens or closes it, and on a locked door opens the menu, as a click does. |
| Put a character on the map | Drag it by the grip at the start of its row in the **Party** tab, or press and hold the row and choose **Add to map**. |
| Reorder the initiative tracker | Drag a combatant by the grip at the left of its row, or press and hold the row and choose **Move up** or **Move down** to move it one place. |
| Put Mapmaker's card back in its corner | Tap **⋯** at its foot, then **Reset position**, there once you have moved it. |
| Paint a map you drew | One finger paints and a tap makes a dot; two fingers move and zoom the map, and a second finger landing while you paint drops that stroke. A stylus paints as a finger does. See [Drawing a map](#drawing-a-map). |
| Use a wall, fog or light tool, or **Draw** | Your finger is the mouse (see [The Wall Drawing Tool](#the-wall-drawing-tool) and [Drawing on the map](#drawing-on-the-map)). While one of these tools is up, holding a finger still opens no menu and pings nothing, so you can rest it on a wall's end and then drag, and a double tap pings nothing either. To finish a wall line, tap **Done** in the Walls panel. Put the tool away to open a menu by holding, or to ping by a double tap. |

A stylus never opens a menu by holding; use a finger.

### On a phone

On a tablet held upright the table keeps the wide layout's top bar and rail, and the tabs move into a dock along the bottom (see [The campaign page on a phone or tablet](USER_GUIDE.md#the-campaign-page-on-a-phone-or-tablet)). On a phone your tools are all there too, in slightly different places:

| On a computer or tablet | On a phone |
|---|---|
| The **Scenes** and **Library** tabs: **Scenes**, **Tokens** (**Manager**, **Saved tokens**), **Creatures**, **Spells**, **Items**, **Options**, **Tables** | **⋯**, at the top of its sheet, as tiles (**Scenes**, **Tokens**, **Creatures**, **Spells**, **Items**, **Options**, **Tables**; saved tokens under **Tokens › Saved tokens**) |
| The **Music** pill and **Campaign settings** (a gear) in the top bar; **Keyboard shortcuts**, a keyboard icon on a wide screen (in **⋯** on a tablet; not on a device with only a touch screen) | **⋯**, under the tiles (**Music**, **Campaign settings**, **Keyboard shortcuts**) |
| **⋯**: **Mapmaker** (where offered), **Tour**, **DM guide**, **Display on this device**, **Campaign info**, **Profile**; **Owner settings** for the owner once someone else is the DM | **⋯**, the same rows under the tiles |
| **View** (an eye) and **AI writing help** (a wand, where offered) in the top bar | The same, with the eye in a frame |
| The tabs | The dock along the bottom, or the top bar on a phone on its side |
| The map's rail: **Measure**, **Spell area**, **Ping**, **Draw**, **Laser pointer**, **Select tokens**, **Active effects**, **DM tools**, **Grid**, the zoom | The same rail with eleven cells, **Hide tools** on top: of the zoom only **Fit map** (pinch to zoom) |
| **Draw** and **Mapmaker** open a card beside the rail | The same card lies across the foot of the map, above the dock, with the map above it to draw or paint on |
| The banner over a map you are preparing | The same, with **Back to the table** and **Bring everyone here** in a row of their own; on its side they read **Back** and **Bring everyone**. The phone's **Back** goes back to the table |

A token's menu, a door's and a character's open as a list from the bottom of the screen, item for item the menus a right-click opens on the desktop. To put a character on the map, press and hold it in **Party**'s roster and choose **Add to map**. Turning a tablet between upright and sideways keeps everything as it was, the view through a player and **Mapmaker** with what you have painted included, so a tablet propped up for the table stays in the players' view.

---

## Combat and Initiative

### Starting the Initiative Tracker

The **Initiative** tab is always there, for you and your players. Add the combatants (below), roll or set their initiative, then click **Start combat**: round one begins with the first combatant in the order. Players see each combatant in their own tracker as you add it, apart from creatures you have hidden, ones on a map you have not switched to, and ones on the other plane from the player (see [The spirit layer](#the-spirit-layer)).

*Screenshot pending — Initiative tracker with active combat.*

### Adding Combatants

Combatants are the tokens already on your map — you don't type names in by hand. There are two ways to add one:

- Click **Add combatant** at the end of the list in the Initiative tab and pick a token from the list. It lists only tokens players can see, so add a hidden creature the second way.
- Right-click a token on the map and choose **Add to Initiative**.

Each combatant shows its token's name, portrait and HP, and follows the token: change any of them on the token and every tracker updates. A player sees a creature's HP there only when its **HP bar for players** is on or they control the token (a character's token carries no HP of its own, so a player's own hit points stay on the sheet and roster card), and never sees a hidden creature listed at all, nor one standing on a map you have not switched to, nor one on the other plane from them, nor one under fog of war (a player's character stays listed), so an ambusher you add to the order before revealing it stays your secret; rolling its initiative shows in your log alone. A creature that is merely out of a player's sight, in the dark, is still listed, so hide a token to keep it out of the order. A combatant joins with its token's details but **not an initiative value** — a die stands in its place until something rolls for it (players see **–** beside a combatant that is not theirs). Joining the fight and having a place in it are separate steps, so a token added to tonight's fight never arrives carrying last week's result. Press the die on the row to roll a value, or choose **Set initiative** in the row's menu to type one (right-click the row, or press and hold it on a touch screen).

**Roll for all creatures.** In the **...** menu beside **Start combat**: every creature that still has no value is rolled for at once, with one roll for identical ones. The players' own characters are left out. Values already rolled or typed stay.

**How hard the fight is.** In a 5E campaign, once your administrator has stored an encounter budget (**Administration**, **Library**, **Tables and rules**), a line over **Start combat** names the step the fight reaches for your party and its adjusted XP. Players never see it.

**Players can roll their own.** Once you've added a player's token, a die appears for them too — but only on their own row, and only for a token they control. They can also right-click their token on the map and pick **Roll Initiative** under **Roll**. Either way it lands in your turn order and the roll shows in the log. They roll once, and only before you click **Start combat**; a second roll is refused, and once combat has started the option is gone for them, so only you can change their initiative. Removing their token from the order and adding it again lets them roll again.

You keep everything else: only you decide who is in the fight, drag the order around, type a value in by hand, advance the turn, or end combat. You can still roll for any combatant, players included — useful when someone is away from the keyboard as the fight starts. A player who isn't in the tracker yet has nothing to roll: the option doesn't appear until you add them.

**What gets rolled follows the game system**, worked out from the combatant's sheet or stat block rather than being a plain d20:

| System | Initiative |
|---|---|
| **5E** | `d20 +` Dexterity modifier, plus the sheet's **other bonus** box (a feat's +5, Jack of All Trades, and so on); two d20s keeping the higher when the sheet's **Advantage on initiative** box is ticked |
| **Fantasy d20** | `d20 +` the stat named by the sheet's **Uses:** dropdown — Perception by default, Stealth when someone is sneaking |
| **Horror d100** | **No roll.** Characters are ranked in DEX order, so the control reads **Set Initiative** and takes their DEX. Nothing appears in the log, because no dice were thrown |
| **NPCs** | A 5E stat block rolls from its recorded Dexterity. A stat block made for another game system, and a token with no sheet or stat block, rolls a plain d20 |

Two things worth knowing. **In Horror d100**, whatever moves a character's place for one round, such as a spell, which is cast one place later for each of its levels, depends on the round rather than the character, so click the value and type it in when it applies. And a 5E character with **Advantage on initiative** ticked rolls two d20s and keeps the higher, unless their sheet shows a level of exhaustion or the **Poisoned** condition, which cancel it ([Rolling Your Own Initiative](PLAYER_GUIDE.md#rolling-your-own-initiative)). A condition you mark on their token counts too, since it is written to their sheet.

Since values are saved on the token, you can always click a number and correct it, whatever produced it.

*GIF pending — Adding combatants and setting initiative order.*

### Managing Turn Order

Combatants are sorted by initiative automatically. You can drag and drop to reorder if there are ties or special circumstances; on a touch screen, drag a combatant by the grip at the left of its row, since holding the rest of the row opens its menu. **Move up** and **Move down** in that menu move it one place, as the arrow keys below do. A browser that cannot drag by touch still has the menu.

To reorder from the keyboard:

1. Press **Tab** until the grip at the left of a combatant's row has the focus (a screen reader calls it **Move** and the combatant's name). With a mouse the grip shows only while it has the keyboard focus.
2. Press the **Up** or **Down** arrow key to move that combatant one place. The focus stays on the grip, so press again to move further; a screen reader says the new place, such as "Goblin moved to 3 of 5".
3. Or press **Tab** once more for the combatant's name, press the menu key or **Shift+F10**, and choose **Move up** or **Move down**. The focus then goes to the grip, in the combatant's new place. The first combatant's **Move up** and the last one's **Move down** are off.

A screen reader calls a row's die **Roll initiative for** and the combatant's name.

To change a value from the keyboard, Tab to the number, press **Enter**, type the new value and press **Enter** again (**Escape** leaves it as it was).

Click **Next turn** to advance to the next combatant in the order. After the last combatant the next round starts at the top. **Next round**, in the **...** menu beside it, passes the turns left in this round and starts the next round at the top; it asks first, saying how many turns it passes. Those turns count for effects as if you had clicked **Next turn** through them (durations tick and end-of-turn saves are said); only their turn prompts are left out. Your players can end their own turn too (**End turn** in their tracker); it does exactly what **Next turn** does.

Clicked too far? **Previous turn**, the first entry of the **...** menu beside **Next turn**, moves the marker one combatant back, over the start of a round into the round before, but never before the fight's first turn. It undoes nothing: damage, ended effects, recharges and saves stay as they are, and the creature keeps what it has already spent this turn. **Next turn** then goes on without counting effects or asking for saves a second time.

**Surprise.** With the campaign's surprise rule on its 2014 setting (the default), **Start combat** first asks who is surprised: switch on each creature that did not notice the threat. A surprised creature cannot move or act on its first turn and cannot take reactions until that turn ends; the mark comes off by itself when its first turn ends. In a 5E campaign the switches come on for creatures that notice no opponent, by the Stealth totals rolled and their passive Perception, with the reason under the name. An attack out of hiding before the fight keeps its surprise: the attacker's total still counts here against those who were there and did not notice, though it no longer hides them. One that cannot be judged stays off and says so. What you switch yourself stays as you set it. Under the 2024 setting the fight starts at once and any surprise mark is taken off.

**A second group.** When hostile creatures that are not in the order come into the party's sight during a fight, the server tells you as it does outside one, and can add them in one step with their initiative. It suggests surprise for the newcomers alone: nobody who fights already is marked. Creatures in sight when you start the fight and left out of it are not reported again. *The card for this follows in a later version.*

The active combatant is highlighted in two places, for everyone at the table:

- **In the tracker** — the row stands on a lighter ground, and the foot of the panel says *"[Name]’s turn"*.
- **On the map** — a gold ring is drawn around the acting token. This is the quickest way to tell which of five identical goblins is up.

The ring uses a gold band edged in black so it stays visible over any map image, light or dark. It follows the normal visibility rules: if a token is hidden from players or sitting in unexplored fog, players see no ring — so an ambusher waiting in the dark stays secret even when their turn comes around. You'll still see the ring on your own screen.

### Unidentified and Cursed Items

To give an item that its player does not know, open its row under **Library › Items** and press **Give**. In the **Give item** window, **Unidentified name** is all the player sees of it, and the fold **Cursed** holds the same fields as **Curse** below. An SRD item that is cursed brings its own curse, so it has no such fold and needs an unidentified name.

To deal with it later, open the character's sheet and its **Inventory** tab. A row whose item its player does not know carries a **DM only** note with the true name; players see none of it.

- **Identify** puts the true item on the sheet. Say how it was identified, which words the chat line, and for a cursed item whether the player learns of the curse.
- **Curse** in the row's **...** sets a curse: what it does, whether it holds the attunement or keeps the item on, and what makes it show itself. **Change curse** and **Remove curse** stand there afterwards.
- **Reveal** shows a hidden curse on the sheet. **Lift** is for Remove Curse: the attunement ends and the item can be given up, the curse stays with it.
- **Forget** drops what an item truly is and leaves the sheet as the player knows it. An item its player renamed, gave away or used up stands under **DM only, not on the sheet**, where you can still identify it as a new row.

### Cards the Table Asks You

What waits for you comes up as a card over the map. The newest stands open, the older ones are one line each; press one to open it.

- **A check you asked for**: who has rolled and who has not. The die beside a creature rolls for it. **End** closes the request with what was rolled, **Withdraw** takes it back.
- **A hit that waits for its damage**: a player decides about a smite, or types the dice they threw at the table. **Resolve** rolls the damage in the app instead. **Later** puts the card away until you bring it back.
- **A reminder** of one of your own rules: **Ask for the save** sends the save to the creature's player, **Roll on table** rolls on the table you chose and shows the result to you alone.
- **A lair action** on initiative count 20, for a creature in its lair: pick what the lair does and press **Use**. The action of the round before is marked. Mistwarden only notes it; play what it does yourself.
- **Legendary actions left**: one line after each turn, for the creatures that still have some.
- **Turn Undead** and **Turn the Unholy**: every creature near enough is checked. Take the check off one that neither sees nor hears it, then press **Roll saves**. The result says who was turned or destroyed; players are told of the creatures they see.

- **A creature's concentration**: a creature with a stat block that takes damage while it concentrates has a card with its name, the damage and the DC. **Roll CON save** rolls it in secret with the creature's own bonus; **Dismiss** closes it for a save rolled by hand. After a failure the card offers **End concentration** or **Keep concentration**, and stays until one is pressed, after a reload too; a character's card does the same for its player. With **Concentration saves** on Auto the roll and the end come by themselves.

A creature with a stat block starts to concentrate when a concentration spell is cast with it on the map, or when you place a spell area and choose the creature under **Concentration**. If it already concentrates on another spell, you are asked before the cast or the placed area ends that one; on Auto the old spell ends at once. The **Effects** tab of its stat block shows what it concentrates on, and **End concentration** there ends the spell with every effect and area it holds up. It also ends with a long rest and when the creature's token is removed. Players are never told what a creature concentrates on beyond the effects they already see.

Some notices at the top of the screen carry a button: **Apply fall damage** when a flying creature falls, and **End concentration** when a creature can no longer concentrate.

### Finding a Combatant on the Map

Turn order and map don't always line up in your head — especially with a row of identical monsters. Hover to connect the two:

- **Hover a row in the tracker** → that token lights up on the map: a slight brightening and a small pointer mark at its upper left. It's quieter than the gold turn ring, and a token can show both at once.
- **Hover a token on the map** → its row in the tracker tints to match.

This works for players too, and it's read-only — hovering never selects, moves or changes anything. Like the turn ring, it respects visibility: hovering the row of a hidden or fogged creature lights it up on your screen but not on your players'.

### A Combatant's Sheet and Rolls

You can roll for a combatant, or look something up on their sheet, straight from the tracker, without finding their token on the map:

- **Right-click a combatant's row**, or press and hold it on a touch screen, for its menu: **Stat block** for a creature that has one, **View character sheet** for a player's character, which opens in the **Sheet** panel beside the map, and **Roll attack, check or save**, which opens the character's rolls or, for a creature, the rolls from its stat block.
- **Click or tap the row** of a combatant with hit points on the map on your screen to open its hit points under it, with the same menu behind their **...**. Another click folds them away. On a combatant without them, a click on the name opens the menu.
- **From the keyboard**, press **Tab** until the combatant's name has the focus and press the menu key or **Shift+F10** to open the same menu.

**The Sheet panel** (5E campaigns) keeps the character you opened last. The players' characters stand in a row at its top, so one press changes between them. A sheet opened from that row or from Party rolls for the whole table; one opened from a token rolls under that token's name, and a hidden token's rolls go to you alone.

**View character sheet** works whatever map a combatant's token is on: one on a map you are preparing, or one at the table while you prepare another. **Stat block** and **Roll attack, check or save** need the token itself, so they are offered only for a combatant on the map on your screen; switch to its map, or open it to prepare, to roll for it. Rolls for a combatant on a map the table is not on, from the menu or from its sheet, go to you alone. Players get a menu too, with a click on the name: the sheet of any character whose token their map shows them, and rolls for their own character. On a map with lighting, a character out of a player's sight is listed in their tracker with no sheet to open, so the order never tells them who a combatant is before the map does.

### Pinging a Location

Click the map, put the cursor where you mean and press **Tab**. A dot with radiating rings appears there for everyone, in your colour with your name beside it — far quicker than describing a spot out loud.

- The cursor has to be over the map's picture; Tab does nothing over the sidebar, the log or the empty space around the map.
- Tab pings only once you have clicked the map. While you type, or with a button or a panel divider focused, Tab moves between controls as usual, and **Shift+Tab** leaves the map.
- Everyone can ping, and each person's colour is assigned automatically and stays consistent.
- Pings are drawn above dynamic lighting on purpose, so you can point into an unlit area and players will still see the mark — pointing at somewhere dark is exactly when you need it. Note this means a ping does **not** respect fog: it marks a spot, so don't use it to gesture at something your players aren't meant to know about yet.
- Rapid repeat pings are rate-limited server-side and quietly dropped.

Without a keyboard, click or tap **Ping** on the map's rail, then the spot. On a touch screen you can also tap an empty part of the map twice, quickly, while no tool is up, or press and hold it for half a second; a press and hold on a token or a door opens its menu instead (see [On a touch screen](#on-a-touch-screen)). Two taps on a token select it and ping nothing, so to point at a token use **Ping** or **Tab**. The player guide's [Pointing at the Map](PLAYER_GUIDE.md#pointing-at-the-map) has the double tap in full.

### Updating HP

Change a creature's hit points in the tracker (click its row) or in the token editor (**Edit** in the token's menu), and the tracker follows: everyone who is allowed to see that creature's HP sees the new value at once. The same goes for its name and portrait, and for hiding it, which takes it out of the players' trackers until you reveal it again.

### Removing Combatants

Choose **Remove from initiative** in a combatant's menu to pull them from the tracker (when they flee, are defeated, or the situation changes).

### Checks, Stealth and XP

The **...** menu (**More**) at the foot of the **Initiative** tab has three more windows in a 5E campaign, in a fight or outside one. **Ask for a check** is also a button under the dice in the **Dice** tab, where the answers appear, and **Compare Stealth** is in **⋯** at the top of that tab. Players see none of them.

- **Ask for a check** asks up to 20 creatures for a skill check, an ability check or a saving throw. It opens with the players' characters, and **Add creature** lists the rest of the map. With a **DC** a group check succeeds when at least half of the group does. Each player is asked for their own creatures only, and learns the DC only if you switch on **Show the DC**. A **Stealth** check counts like **Hide** on the sheet: the total is kept for the character's token on the table's map, shows in **Compare Stealth** and counts for surprise. Only you and whoever rolled it see it. In 5E each creature hides with its own roll, so leave the DC empty. Sneaking as a party is for 5E sheets: a player's token without one is not among those the app asks for Stealth, and it does not tell you that hostile creatures are near such a token. With **Needs sight** a blinded creature fails without a roll while **Conditions on rolls** is **Automatic**. On **Suggest**, or where only you know that it is blinded, it rolls and you are told.
- **The Search action** in a fight rolls Perception by itself while **Standard actions** is **Automatic**, against the Stealth of whoever hides from that creature. Only you are told what it found, and nothing is shown until you show it. On **Suggest** you are told that the creature searches, and ask for the check yourself.
- **Compare Stealth** lists each creature that has rolled Stealth on the table's map, with its total, who notices it and what their passive Perception counts. On a scene with dynamic lighting it also says **Sees it clearly** for an opponent the creature cannot hide from, and names the feature where one lets it hide all the same: **Naturally Stealthy** behind a creature at least one size larger, or a feature of your own books where it is only lightly obscured, as in dim light, heavy rain or fog. You are told of it as the Stealth is rolled too, also for a check you asked for, and you decide whether the roll counts. **Clear** forgets a total, and the player's sheet offers **Hide** again. It hides and reveals nothing by itself. A creature's total goes once it attacks, grapples or shoves, hit or miss, and once it casts a spell with a verbal component. You are told so, your players are not. With **Standard actions** on **Suggest** a spell only gives you a reminder, as you decide whether it was heard; by hand, nothing goes by itself.
- **Award XP** is there while the campaign levels by XP, and opens once by itself when you end a fight. Switch on the creatures that count and the characters who share: it shows each one's part, rounded down. The same selection of creatures cannot be awarded twice within an hour. Nobody gains a level by it alone.

### Ending Combat

Choose **End combat** in the **...** menu beside **Next turn** and confirm with **End combat**. The order is cleared for everyone; the initiative values stay on the tokens, and the next fight starts from an empty order as you add combatants to it.

### What the App Applies by Itself

- **Spell range.** A spell cast at a creature on the map is checked against its range (5E). Past it, **Effects** on **Automatic** refuses a player and asks you, **Suggest** asks whoever casts (**Cast anyway**), **Manual** warns. A spell with an area, and one that acts from something it made (Spiritual Weapon, Guardian of Faith), is not checked; nor is a reaction. A familiar delivering a touch spell is not known to it: pass it yourself.
- **Wall corners.** With **Movement** on **Automatic**, on a square map a diagonal step past the corner of a wall or closed door counts two squares. A wall that only runs past, slanted or curved, is no corner. Creatures that fly or have Incorporeal Movement pay nothing. **Place anyway** stands as always.
- **Stabilizing.** With a fallen character's token selected, **Medicine** on the **Sheet** tab rolls the check and, on 10 or more within 5 feet, makes a dying character stable. It does not mark the action.

### Rare Rules in a Fight

- **A readied spell.** A player picks the spell with **Ready**. When its trigger happens, press **Fire** on the creature's Ready row as for any readied action. Once they use the reaction they cast the spell from the sheet, without a slot. You are told when a readied spell is lost. A creature without a sheet concentrates on the spell it holds as a character does: readying one ends its old concentration, and with the concentration the spell is lost. Mark its slot yourself.
- **Long casting times.** In a fight a spell that takes a minute or more needs the action of ten turns a minute. With **Standard actions** on **Auto** a player cannot cast it with one action; on **Suggest**, and for you always, **Cast** asks: **Begin casting** starts it, **Cast anyway** casts the spell at once, on another creature's turn too. A casting begun as a ritual counts for the ritual only. Switch it off with **Long casting times** in the Rules tab. When the fight ends, a casting under way ends too: outside a fight the spell is simply cast.
- **Under water.** A creature that moves by swimming, or stands in an area of water, takes half damage from fire. Water a spell made and water hidden from the players do not count. **Fire under water** in the Rules tab switches it off.
- **Squeezing.** Give a creature in a space one size too small the **Squeezing** mark, in the list under the conditions. Its movement costs double, its attacks and Dexterity saves have disadvantage, and attacks against it have advantage. The map does not set it by itself, as it does not know how wide a gap is.
- **Dodge** does not count against an attacker the creature cannot see, nor while it is incapacitated, grappled or restrained. When your own creature attacks out of the dark, only you are told that the Dodge would not count, and you choose the roll.
- **Unseen attackers and targets.** With **Conditions on rolls** on Auto the server adds disadvantage to an attack on a target the attacker cannot see, and advantage where the target cannot see the attacker: walls, light, magical darkness and fog count, each creature by its own senses. Where both hold, the roll is normal. Nothing you hide counts in an open roll, and a roll mode somebody chose by hand stands.

The first time long casting times, fire under water or the limit on long rests acts in your campaign, a notice tells you so and where to switch it off.

### The Date

**Pass time** holds the campaign's calendar. **Keep a calendar** sets the day, month, year and time; from then on the date moves with every minute, rest, travel day and day of downtime you let pass. The window shows the season and the phase of the moon with it, and everyone reads the date in **Campaign info**. The year has the twelve months of 365 days and no leap day; the moon takes 29 and a half days. **Stop the calendar** removes it. Rests taken from a sheet alone do not move it.

### One Long Rest in 24 Hours

A character's sheet keeps how much of the campaign's time has passed since its last long rest. **Long rest** in **Pass time** asks you once more if a character finished one too recently, and **Rest anyway** goes on. If a player takes a second one from the sheet, you are told and the rest stands. The app only knows the time you let pass, so nothing is said if you pass none. The rule holds for the normal length of rests; **One long rest a day** in the Rules tab switches it off.

### What a Rest Brings Back

A rest taken from the sheet gives back uses, pools, charges and slots by itself. A feature's **Recharge** can also say that its uses come back only once all are spent, or after 1d4 rests. The charges an item regains by a die, such as 1d6+1, are rolled with the rest and said in the log. With **Ammunition and charges** not on **Auto**, or with dice rolled by hand, the sheet names the roll to make instead.

Two optional rules in the Rules tab are off until you switch them on:

- **Healer's kit for Hit Dice.** The first Hit Die a character spends after a rest takes one use of a healer's kit from their inventory. Without one a player is refused; you are not.
- **Hit Dice in a fight.** On their turn a character may spend up to half of their Hit Dice with an action, once between rests. A short rest gives back a quarter of all Hit Dice, a long rest gives back all.

Both rules hold at the table, with dice rolled on screen or by hand. A sheet used away from the table, or while the session is paused, still takes the healer's kit, but it knows of no fight, so no turn, action or limit of half is checked there.

### Days Between Adventures

**Pass time** in a 5E campaign also has **Days of downtime**. Set the days, the lifestyle and what the characters do, and the window lists what each one pays.

1. **Craft an item** asks for its market value: half of it goes into materials when it is begun, and each crafter makes 5 gp of it a day. **Train a language or tool** takes 250 days at 1 gp a day. Both go on under the same name where they stopped.
2. **Copy a spell into a spellbook** costs 50 gp and 2 hours for each level of the spell (10 gp and 1 hour for one of their own into another book), half of both for an evocation spell where the character has Evocation Savant. The hours have to fit the days, eight a day. Add the spell to the sheet from the library.
3. **Craft a magic item** and **Train for a level** take the price and days you set; the coins are taken when the work begins. The SRD names none. **Train for a level** is offered while **Level-ups need training** is on in the Rules tab (off to begin with): a player can then level up only once their training is done. You can always level them up, and only you can take a character out of the campaign while the rule is on. Training finished is not charged again; it is forgotten when the character leaves the campaign.
4. **Practice a profession** pays for the lifestyle, **Research** costs 1 gp a day more, and after three days of **Recuperate** the save is rolled for the player and you. What a success ends is yours to do.
5. **Work for pay**, **Carouse**, **Gamble**, **Religious service** and **Sell a magic item** have checks, and so can **Research**. The SRD prints no numbers for them, so the window starts with plain ones and all of them are yours to say: up to three checks with their DC, the days, what it costs, what each passed check brings and the chance of a **Complication**. With **Apply** the server rolls each check for the player and you, and adds the coins to the purse. An item sells where every check is passed. Take it off the sheet then. Only you are told of a complication. If you have a table named **Downtime complications**, it is rolled and its words stand in the row. What a research, a night out or a service brings besides coins is yours to tell.
6. **Services** adds hirelings for all the days, and a spell cast for the character at your price.
7. **Characters** says for whom. If they do different things, apply the days for one after the other and let the time pass only once, under **Afterwards**.

**Apply** takes the coins. A purse that holds too little pays nothing and gets nothing. The days end with a long rest for the effects on the table; the sheets' own rests are the players'.

### A Day of Travel

**Pass time**, in the tracker's **...** menu or at its foot, or under **Time of day** in the top bar's **Atmosphere** card, lets minutes or a rest pass. Press one, read what it does, and press the button to let it pass; **Back** changes nothing. A message then says that it passed. In a 5E campaign it also has **Travel day**, which works out a day on the road by the SRD's rules.

1. Set **Travel by**, the pace (a ship has its **Vessel** instead), the hours, **Difficult terrain** and **Hot weather** (a scene with that condition has it on already), and what each character gets to eat and drink. The window says the miles, and lists whose exhaustion or days without food would change, with the saves. **0 to 2** means that failed saves lead to 2.
2. **Check** asks for a Wisdom (Survival) check to navigate or forage, with your DC and of those you choose. It goes out as the usual check request when you press **Travel**.
3. **Travelers** says who comes along, and gives one character another ration than the rest. It counts the rations in each pack. Nothing is taken off a sheet.
4. **Afterwards** lets the hours pass for effects and says the miles in the chat. Both are on to begin with.

**Travel by** changes the rules of the day. **Mount** can add an hour at a gallop at a fast pace, and the riders' exhaustion does not slow the mounts. A **Ship** goes at its vessel's speed for all the hours, with no effect of the pace and no forced march. **Swim** halves the miles unless everyone has a swimming speed, and in difficult terrain leaves a third of them. A character without a swimming speed also makes a DC 10 Constitution save after each full hour, each failure a level of exhaustion. That hourly save is this app's addition and not part of the SRD. A wagon or carriage travels as on foot.

**The pace counts in the scene it leads to.** After a day at a fast pace every passive Perception of the party is 5 lower, for hidden creatures, traps, secret doors and surprise. At a fast or a normal pace the party does not sneak: a Stealth total is kept but does not count, and you are told. This lasts until you open a second scene without travel in between, a fight starts, you pass a rest or downtime, or you clear the pace. Who is surprised in that fight is still judged by it. A voyage by ship has no pace. **Conditions on rolls** and **Standard actions** in the Rules tab switch the two effects as they do elsewhere.

**Travel** rolls the saves. With the campaign's effects on automatic the levels are written at once. On suggest, the window shows them and **Apply** writes them. By hand, nothing is rolled or written, and the hours do not pass. Exhaustion 6 is death and always waits for **Apply**. If a sheet was changed in the meantime, its row says so and waits for you.

If the connection is lost on the way, close the window, reload the page or not: the day is kept, and pressing **Travel** again counts it once. **New day** starts another in its place. If the check could not be asked, **Ask again** sends it from the same window.

### A Travel Map

A map whose **Grid scale** is set to **Miles** is a travel map. The whole party is one token there, which the app puts in the middle; drag it to where they start. In a 5E campaign you draw their way from it and press **Travel**.

- The party walks until the day's eight hours are over, until something comes, or until the way ends. Time passes with every walk, and the fog opens a mile and a half round their trail. Players see the trail, the party and the fog. The way ahead, the stops and the places you keep hidden are yours alone.
- **Random encounters:** a random table of this name is rolled for each four hours begun, before they walk. A row that gives creatures always stops them. A row without creatures stops them too, unless it is empty or begins with "No", "None", "Nothing" or "Quiet".
- **Food and water** count once a calendar day, however often they stop. Hours past eight are a forced march, counted over the whole day. Without a calendar, a day ends only with **Rest, go on**.
- **Rest, go on** lets the night pass. The party sets out at eight the next morning, and each player gets the card for a long rest.
- **Who travels:** the players' characters. An NPC sheet of yours comes along once you pick it under **Travelers**. In a scene it is hidden until you show it, unless the players saw its token elsewhere.
- **Fight** puts the characters into the scene you choose and the creatures there hidden. Only you see it until you bring everyone. When the table comes back from that scene to the travel map, the encounter counts as fought.
- **Places** are object tokens. A hidden one keeps the ground round it under the fog, one to three squares as you set it, because its name may be printed on the picture. Players can see that the fog stays there. Showing, moving or deleting the place opens that ground as far as the party has seen it.
- **Take back the last walk** puts back the party, the trail, the fog, the date, the sheets and the effects that ran out. It works as long as nothing else has happened since. If someone changed a sheet or an effect while the party walked, you are told that this walk cannot be taken back. Lines in the log stay.
- **Back to feet:** set **Grid scale** to feet again and the party's token and its trail go. Other tokens and their lights are as they were.

### A Rest for the Whole Party

In a 5E campaign, **Short rest** and **Long rest** in **Pass time** also send each player a card for their own character. The card opens the rest window of the sheet, which lists what comes back, and nothing is written until the player confirms. **Not now** closes it, and the player can still rest from the sheet. The log says who rested.

- One card is one rest: on two devices, or with the card and the sheet's own button, it counts once.
- A player who pressed the rest on the sheet up to half an hour before, with no time passed since, gets no card for it.
- A new rest replaces a card still open, and a card nobody answers is gone after four hours.
- A player gets a card for each of their characters on the map the table is on. With none there, it is the character they changed last. Dead characters get none.
- NPC sheets and your own characters get none: rest them from their sheets. Days of downtime send no cards.

### What Else Passing Time Does

Whenever time passes (**Pass time**, a travel day, days of downtime):

- A character that is **stable** at 0 hit points regains 1 after 1d4 hours. The die is rolled as time first passes for it. Where **Death saves** are not automatic, you are told and set it by hand.
- A **candle** (1 hour), **torch** (1 hour), **lamp** or **lantern** (6 hours) that a token of the current scene carries burns down and goes out. The app knows which it is by the **Light source** chosen for the token. A light lit again after it burned out, or changed to another source, starts fresh. Lights placed on the map never go out, and nothing burns down while the effect clock is kept by hand.
- A creature with a **disease or poison** that asks for a save after each long rest or each day: you get one line for it that says which save is due and its DC. Nothing is rolled and nothing gets worse until you advance it. Players are not told.
- With a random table named **Random encounters**, it is rolled once for every 4 hours begun, and the result is told to you alone. Put the chance of nothing happening into its rows, and begin those with "No" or "Nothing". No check under an hour, over a day, or during downtime.
- A long rest can have a watch. The server knows who is awake, all night or in turns, and says so when an encounter comes up. The rest then stops at that moment. Whoever sleeps is surprised, and is unconscious from the start of the fight until it takes damage, another creature beside it spends an action to wake it, or the fight ends. After less than an hour of fighting and moving about the rest goes on for what was left of it; after an hour it has to begin anew. Everybody is awake once you let time pass, and the rest no longer waits after a day of travel or a long rest on a player's sheet. Name elves and others who do not sleep as on watch. The SRD allows two hours of watch in a long rest, which the app leaves to you. *The buttons for this follow in a later version.*

---

## Fog of War

Fog of war covers your map and lets you reveal it a piece at a time, so players discover a dungeon room by room instead of seeing the whole floor plan at once. You control it by hand — nothing is revealed until you say so.

**Under fog, players' screens show nothing at all**: not the map artwork, not the tokens standing there, not the walls, doors or light glows. The one exception is a player's own token, which is always drawn wherever it stands. You see fogged areas as a translucent tint instead, so you can keep working under it. A player cannot choose a creature under fog as a target either, and the turn order does not list it. The creatures under fog do not reach a player's browser at all. The picture and the walls do: [What players' browsers receive](#what-players-browsers-receive) below says exactly what.

> 💡 **Fog of war and dynamic lighting are two different things.** Fog is manual: you decide what has been revealed, and it stays revealed. Dynamic lighting (the next section) is automatic and depends on where each character is standing and what walls block their view. You can use either on its own, or both together.

### Turning Fog On or Off

Fog is a per-map setting, and **a new map starts with it off**. Switch on **Fog** at the top of the **Fog** tab in **DM tools**, or **Fog of war** in **Edit scene**; the map is fully covered until you reveal something. Switch it off again and fog is off for that map: players see the whole map at once (dynamic lighting, if on, still applies). What you had revealed is kept, so turning fog back on shows the same areas as before.

Maps made before this setting existed have fog on, exactly as they always did.

### Revealing and Hiding

Press **DM tools** on the map's rail. Its card opens left of the rail, with the tabs **Fog**, **Walls**, **Lights** and, on a square grid, **Terrain** (press **DM tools** again or the card's ✕ to hide it; a card taller than the room left scrolls). On the **Fog** tab, pick a mode:

- **Reveal** — drag a box over the map to show that area to players
- **Hide** — drag a box to cover an area back up

**Drag a box over the area you want.** The selection snaps to whole grid squares as you drag, and the size is shown in the middle of the box as you go — so you can drag exactly `4 × 7` and get exactly those 28 squares. Release to apply.

To toggle a single square, just click it without dragging. Before you start a drag, the square under your cursor is outlined, so you always know which one a click would take.

*GIF pending — Dragging a fog reveal box across a corridor.*

**Brush and Lasso** (Mistwarden). Under Reveal and Hide the tab offers three shapes:

- **Box** — the box described above.
- **Brush** — paint over the map; what the brush touches is revealed or hidden as you go, and sent when you let go. **Small**, **Medium** and **Large** set its size: half a square, one square or two squares round the pointer.
- **Lasso** — draw round an area of any shape; letting go reveals or hides the fog cells whose middles lie inside it. A click without drawing takes the square under it, as the box does.

Esc, a right-drag or a second finger cancels a stroke or a lasso before anything is sent, and puts back what a cancelled brush stroke had painted.

**Mist** (Mistwarden). Players see fog as a slowly drifting mist with soft edges; hidden ground stays fully covered under it. You see the same mist, still and faint, over your translucent fog. Each device picks **Fog: Mist**, **Still mist** or **Flat** under **⋯**, **Display on this device**; a device set to reduce motion shows the mist still. The darkness of dynamic lighting is not mist; it stays black.

Some details worth knowing:

- **Drag in any direction.** Right-to-left and bottom-to-top work exactly like dragging forward.
- **Cancel a drag** with **Esc**, or by right-dragging (which pans the map instead). On a touch screen, put a second finger down: the box is dropped and the two fingers zoom the map. None of these reveals anything.
- **Dragging off the edge is fine** — the box clamps to the map.
- Only the DM sees the fog controls and the selection box. Players just see areas appear.

### Revealing or Hiding Everything

**Reveal all** and **Hide all**, in the **...** menu at the foot of the tab, apply to the entire map. Both ask for a second click (*Press again to reveal all.*), and **Undo** beside the menu takes back your last fog change — **Hide all** is the quick way to reset a map you have finished exploring, ready for next time.

### Fog and Tokens

A token standing in an unrevealed area is hidden from players entirely, even if the token itself is set to visible. That is what makes fog useful for staging: you can place a room full of monsters in advance and your players will not see them until you reveal the square they are standing in.

**Entirely** means the details panel too. Pointing at an unrevealed square tells a player nothing — no name, no picture, no hit points, no conditions. A player's own token is the one exception, and is always shown to them wherever it stands.

The table's messages keep to the same rule: a creature under fog is to the players as one you have **hidden**. Its rolls and what it casts show in your log alone unless you say otherwise, no reaction card asks about it, the turn order leaves it out, an effect it put on a character names no source, and a spell area that follows it is not shown. Once you reveal its square it is there, in the order too.

The party is known to the party. A player's character under fog keeps its place in the turn order, its name and its open rolls for everyone, a screen that joins as a spectator included. Only its token is missing from the maps of those who do not see it. A save that an effect, an aura, a ward or an area asks of it goes to those who see it, and to you. On a map whose fog is on and was never revealed, players see only their own creatures: reveal the squares the party stands on first.

This follows the fog and the creature at once. Reveal or hide a square, switch fog on or off, move a creature over the edge or make it larger, and it appears or disappears on the players' screens in the same moment. A large creature counts by the one square under its middle.

### What players' browsers receive

Fog is drawn over the map in each player's browser, so the picture and the walls under it have already arrived there. A determined player can read what their browser was sent, with the browser's developer tools, even where their screen shows nothing. For the map you are showing, each player and spectator receives:

| What | What they receive |
|---|---|
| **The map picture** | The whole picture, fogged areas included. |
| **Tokens** | Every token on the plane they are on that is not **hidden** and not under fog; their own always. With dynamic lighting on, only the tokens their own characters can see. Never your token notes or stat blocks, a creature's hit points only when its HP bar is on, and an obscured token only as a shape. |
| **Walls, windows and doors** | Every one, because their browser works out what their characters can see from them. Each door arrives open or closed. A **locked** door arrives as an ordinary closed door, so the lock is not given away, and locking or unlocking a closed door sends them nothing at all, whether you change one door or the type of a whole selection; a player who tries it is told it is locked. |
| **Lights** | Every light that is on: where it is, how far it reaches and its colour. A light you have switched off is not sent until you switch it on, and adding, moving or deleting one that is off sends them nothing at all, **Clear all** included when every light left is off. |
| **Fog** | Only which squares are revealed to them. |
| **Drawings** | Every drawing for everyone on the map, wherever it is, fog or no fog. A drawing made with **Who sees it: Only me** is never sent. |

With dynamic lighting on, a change to a wall, door or light also sends each player the tokens their characters can now see. A change that sends them nothing in the table above, such as locking a closed door, does not, so nothing reaches their browser to say that anything happened.

A map you have prepared but not switched to sends them nothing at all. So, for anything that must stay secret:

- a creature or object: set its token **hidden**;
- a whole area: keep it on a separate map until the party gets there, since a map's picture arrives whole;
- a lit room: switch its lights off until it matters.

---

## Walls & Dynamic Lighting

Walls define the physical boundaries of your map — they block line of sight and control what players can see through dynamic lighting. Dynamic lighting makes every player's view depend on where their character is standing, creating genuine exploration tension.

### The Wall Drawing Tool

Open the **Walls** tab of **DM tools** on the map's rail. While a wall, fog or light tool is up, the right mouse button pans the map and no right-click menu opens; press **Esc** to put the tool away first. The tab has six tool modes:

- **Draw** — Click to place wall endpoints; click again to extend the polyline; double-click, or click **Done** in the tab, to finish. Each pair of consecutive points creates a wall segment. A quick third click where you finished starts a new line there.
- **Select** — Click a wall segment to select it and change its type or delete it. Click an endpoint to select it; drag an endpoint to move it (all connected segments move together). Click **Merge point** to remove a bend point and join two segments into one.
- **Split** — Click on a wall segment to add a midpoint, splitting it into two segments.
- **Erase** — Click and drag to brush-erase wall segments.
- **Polygon** — Click to place corners of a room; click near the starting point, or click **Done** in the tab, to close the shape and create all wall segments at once. A double-click on a polygon of fewer than three corners keeps the corners you have placed.
- **Brush** — Paint over the map to trace walls; the brush stroke is automatically simplified into straight wall segments. With **Snap** set to **Grid**, segments align perfectly to grid intersections.

On a touch screen every tool works with one finger: a tap is a click, and dragging a finger is dragging the mouse. Finish a line, or close a polygon once it has three corners, with a double tap on its last corner, or with **Done** in the tab. The two taps come within half a second and land within 20 pixels of each other. With **Snap** set to **Grid** and a grid square 20 pixels across or more on screen, the second must also land on the same corner as the first, so two quick taps on neighbouring corners still add a wall between them; zoomed out further, a fingertip cannot pick out a corner, and any second tap that close ends the line. A quick third tap there starts a new line, or a new polygon, where it lands, and a double tap on a polygon of fewer than three corners keeps the corners you have placed. Nothing needs a keyboard: the tab's **Done**, **Cancel**, **Add to selection**, **Delete segment** and **Undo** do what a double-click, **Esc**, **Shift**, the **Delete** key and **Ctrl+Z** do. A finger held still is never a long-press while a tool is up, so it can rest on a wall's end before it drags. A second finger cancels a drag in progress, putting a moved wall or light back, and pinches the zoom instead. A stylus works as a mouse, and while it touches the screen your hand resting beside it does nothing.

Wall types are selected under **New walls** in the Walls tab, which shows while you draw:

| Type | Color | Blocks Vision | Notes |
|------|-------|---------------|-------|
| Wall | Orange (customizable) | Yes | Standard blocking wall |
| Door (closed) | Purple | Yes | Clickable to open |
| Open Door | Green | No | Click to close |
| Locked (a locked door) | Red | Yes | Players cannot open it until you unlock it |
| Window | Blue | No | Transparent to light |

**Colour, snapping and clearing.** The **Color** swatches, the colour wheel and the hex box set the colour walls are drawn in on your screen. **Snap: Grid | Endpoints | Off** pulls new points onto the grid, onto the nearest existing wall end, or nowhere. **Clear all**, in the **...** menu at the foot of the tab, deletes every wall on the map, after a second click on *Press again to clear all walls.* While a wall is selected the tab shows that wall's settings instead of the tools, **Snap** and **Color**; press **Esc** to get them back.

**Locking and unlocking a door.** Right-click a door on the map, with no wall, fog or light tool in use, for its menu: **Open Door** or **Close Door**, and for you **Lock Door** or **Unlock Door**, and **Lock and secret**, which opens the Walls tab with this door chosen, for its DCs, **Arcane Lock**, **Stuck** and **Secret**. A click or a tap on a locked door opens the menu too. **Type** in the Walls tab's **Select** mode does the same for every wall selected. Players get the same menu for the doors they are offered, without the lock. A locked door reaches their browser as an ordinary closed door, so it looks like any other until they try to open it. Then they are told it is locked, and the menu opens with **Force it** and **Pick the lock**.

#### Walls and the players' tokens

On a scene with **dynamic lighting** on, a player's token is stopped by walls, windows and doors that are shut or locked; open doors and gaps let it through. A move that no way leads to is undone: the token goes back, and the player reads **A wall or a shut door is in the way.** Where they moved several tokens, the name of the one that is stopped stands before it. Players drag roughly, so a move stands when the straight line is clear, when the token was dragged along a clear way, or when a way round exists that is at most three squares longer than the drag. A locked door is stricter: the way round it has to be dragged. This holds on square and hex maps, for arrow keys, for several tokens moved together and for a mount with its riders.

A few things to know:

- The sentence is the same at a wall, a secret door and a locked door, so a refused move tells nothing of either.
- A token larger than one square gets through where one of the squares it covers does, so it can walk and stop in a corridor one square wide, and one that grew beside a wall can still move in its own room. Known limit: such a token can stand across a wall and then leave on either side, so a player can take it through a wall in two moves. One that shrinks while it stands across a wall is left where its lower left square was. A locked door is not crossed that way: a token of any size that grew across one moves only in the room of its lower left square, the one it grew from, and no player's move ends across one. One that grew at the edge of the map where its room is too narrow for it stays there until you move it. So does a large creature that already stood in the doorway when you locked the door, if it came from the right or from above: it counts as coming from the side of its lower left square.
- A square whose middle a wall crosses, a diagonal one for example, cannot be entered.
- Walls made by spells do not stop a move, only the walls of the map.
- Your own moves are never stopped. Tokens on the spirit layer are stopped by locked doors alone. Teleports, pushes and pulls keep their own rules.

To play without it, switch off **Walls stop players' tokens** in the Rules tab; locked doors still hold then.

**A lock's DC, Arcane Lock and Knock.** Choose **Lock and secret** in the door's menu, or select the door with the Walls tab's **Select** mode, for its own rows, among them **Lock DC**, the DC to pick the lock or force the door, and **Arcane Lock**, which locks the door if it is shut, adds 10 to that DC (the row names the result) and keeps the door shut to everyone but the spell's caster and the creatures they named. Shut by a player, a door under Arcane Lock locks itself again; your own changes stand as you make them. Players never see a lock's DC or the spell. A player cannot walk a token through a locked door either: the move is refused and the token goes back, unless they dragged it round the door without crossing a wall. You can. Knock is yours to cast for now: a player who casts it asks you, and you choose **Knock** in the door's menu. Cast on a locked door, it unlocks it; on one under Arcane Lock it suppresses the spell for 10 minutes, counted as initiative rounds pass and as time passes, after which a shut door locks again. Naming the creatures an Arcane Lock lets through has no button yet: a script or a tool sends them (`lockPasses` on the door, in the WebSocket guide). An archive keeps a glyph on its door; a door left out of it turns the glyph into one you set off.

**Secret and stuck doors.** The same rows make one door **Secret**: your players have it as a plain wall while it is shut, and your map marks it with an **S**. **Find DC** is the passive Perception that notices it. Right-click the door and choose **Who notices?** to see each character's passive Perception, the light and the distance, and whether they notice it. A card tells you unasked as a character ends a move near it. Your players are told nothing: open the door or switch **Secret** off to show it to them. **Stuck** shuts and locks the door, marked with two bars: only you open it, and Knock frees it. **Break DC** is the DC to force it, where it is not the lock's.

**Glyph of Warding.** Open trap cards are kept by the server, so a restart does not lose one: reopen the map and they come back. To set a trap off yourself (a glyph on a chest or a book), select the creature that set it off, tap the area and press **Set off trap** on its card; with no creature selected it goes off with nobody named. The server also knows a glyph set off by the door it wards being opened, explosive runes that deal their dice to every creature within their burst, a spell glyph whose card names the spell it holds for you to cast at the creature (a spell of 3rd level or lower, or up to the level of a higher slot the glyph is cast with), and a glyph a player places as its caster, hidden from every player, its caster included, until it goes off. The door, the burst and the stored spell stand under **More trap rules**.

**Traps: notice and disarm.** In the **Spell area** card, choose **Trap** in place of **Area** to put a trap on a square. Placing one, open **Detection and disarming** for what makes it a trap: the DC to notice it, the DC to disarm it, the feet it drops a creature, and whether it is mechanical or magical. A magical one also takes a DC against Dispel Magic, and Arcana can disarm it. Leave the fold shut for a trap that needs none of this. Tap the trap on the map for its card. **Show** and **Hide** decide whether players have it on their map, **Disable** and **Arm** whether it goes off. **Who notices** compares each character's passive Perception with the DC, the light counted. **Disarm** takes who tries, how, and the total of the check, and with **Failure sets it off** a failed check sets the trap off. When a character ends a move near a hidden trap it notices or may notice, a card tells you, and only you. While you look at the map as a player, these cards and the trigger cards step aside, and come back afterwards.

**More trap rules.** The row **More trap rules** on the trap's card opens a window for the rest: what a made save leaves of the damage, attack rolls against the creature that set the trap off or against random ones near it, extra damage of a second type, a condition on a failed save or in any case with how long it lasts and the check to get free, what sets the trap off (a step, a door of this map, or you), a burst, a place in the initiative order, and a stored spell. **Done** takes it over and the row says what is set. A door is named by its number and its square. A trap already on the map cannot be changed: end it and place it anew.

**A trap in the initiative order.** Under **More trap rules**, **In the initiative order**, switch on **Acts by itself** and set its **Initiative** and its **Actions each round**. In every round of a fight on its scene, after everyone with the same number, the trap acts on whoever is in it. You get its usual card for each creature and each action: **Resolve** the ones it is aimed at and skip the rest. With nobody in it nothing happens, and a hidden trap stays hidden. With somebody in it, a hidden trap is shown as it acts where every player is shown that creature, and otherwise once you press **Resolve**. Disable it and it stops. The trap has its own row in your **Initiative** tab while its scene is open. Players see neither the row nor its number. The SRD has no such trap, so the numbers are yours.

**Breaking free.** An effect that a check ends, such as a net, and a grapple have **Escape** on their row: on the character sheet's Effects tab, in the creature block's Effects tab, and in a fight over the Actions. It takes the creature's action. The server rolls against the DC, or for a grapple the higher of Athletics and Acrobatics against the Athletics of the creature that holds it, where a tie changes nothing. A success ends the effect. The log shows the DC to players only while they see the target numbers. What a trap puts on a creature has **Escape** where the trap names a check to get free, and the player of that creature then sees its DC. What a spell's area puts on it has none: roll that check by hand and end the effect. An effect you keep hidden is yours alone to try, and so are its rolls.

**Sense traps.** For Find Traps, open the token menu of the caster and choose **Sense traps**. The card has a line to read out, and under it the traps in range for you alone.

**A trap that attacks.** A fired trap with several attacks, or with two kinds of damage, lists each after **Resolve**: the roll against Armor Class, hit or miss, the damage. With damage set to wait for you, each hit has its own **Apply**, which deals all of it as one hit and counts resistances. A condition the trap always gives stands beside it with the DC to get free.

Walls and lights can sit past the edge of the map, up to 500 grid squares beyond it, which is far more room than any drawing or imported map needs. One placed further out than that is refused with a message. Walls already further out, from before version 1.5.1, are kept and still save with the rest; only moving one of them somewhere still that far out is refused.

**How many a map holds.** A map holds at most 5,000 wall segments, doors and windows included, and 200 lights. On a full map the tools draw nothing more and say so, "Maximum 5000 wall segments per map" or "Maximum 200 light sources per map"; a door drawn along a wall, a split, a polygon or a brush stroke that would take the map past the limit is refused whole. Moving, changing and deleting walls and lights still work. A wall, a door, a polygon, a brush stroke, a move of walls or a light you place that the server refuses for another reason, such as a map deleted in another tab, is taken back, with the server's message; one that a later change of yours already carried to the server stays. An **Undo** the server refuses can be pressed again. Other refused changes, such as opening a door or moving a light, stay as you made them until the map is opened again, and a message pops up saying why.

### Polygon Drawing Mode

The **Polygon** tool lets you draw complex wall shapes by clicking corners:

1. Select **Polygon** mode from the Walls tab
2. Click to place each corner point — a preview line follows your cursor
3. To close the shape, click near your starting point (within the snap radius), double-click, or click **Done** in the Walls tab once there are three corners — all edges are committed as wall segments in one action
4. Press **Escape**, or click **Cancel** in the tab, to cancel the polygon without placing any walls
5. Press **Ctrl+Z**, or click the tab's **Undo**, to remove the last point while drawing

Polygon mode is great for tracing irregular room shapes without drawing each wall segment individually.

### Brush Drawing Mode

The **Brush** tool lets you paint over the map to quickly trace walls:

1. Select **Brush** mode from the Walls tab
2. Adjust the **Brush size** slider as needed
3. Click and drag over the map where walls should be
4. On release, the brush stroke is simplified into straight wall segments using Douglas-Peucker line simplification

**Tips for the brush tool:**
- Set **Snap** to **Grid** for straight, grid-aligned walls (recommended for dungeon maps)
- Disable snap for organic or curved wall layouts
- When snap is off, the tool uses image edge detection to refine wall placement

### Snap-to-Wall for Doors and Windows

When drawing a **door** or **window**, Mistwarden can automatically **snap to an existing wall** and replace a section of it — saving you from manually splitting walls.

**How it works:**

1. Select a door or **Window** under **New walls**
2. Click near an existing wall to start — the starting point snaps to the nearest wall (shown as a green dot)
3. Click a second point along the **same wall** — the endpoint also snaps
4. Mistwarden automatically:
   - Removes the original wall segment between your two points
   - Creates the door or window segment in its place
   - Preserves the remaining wall stubs on either side

**Visual feedback:**
- Green snap dots appear when your cursor is near a wall
- The preview line changes color: **violet** for doors, **blue** for windows
- Both dots turn green when snapping to the same wall (confirming the replacement will work)

This reduces the old workflow (split wall twice → delete middle segment → draw door) down to just **two clicks**.

### Editing Walls

- **Select mode** — Click a segment to change its type or delete it
- **Drag endpoints** — In Select mode, click and drag any endpoint dot to reposition it; all connected segments move together
- **Merge points** — In Select mode, click an intermediate point (connecting exactly 2 same-type segments) and click **Merge point** to join them into one straight segment
- **Split** — Click on a wall segment to add a midpoint

### Selecting and Moving Walls

In **Select** mode you can pick up walls and move them, which is the way to fix
a wall set that does not line up with its artwork.

| To do this | Do that |
|---|---|
| Select one wall | Click it |
| Add or remove one | **Shift**+click, or switch on **Add to selection** in the tab and click |
| Select an area | Drag a box over empty space; anything it touches comes with it. With **Shift** held, or **Add to selection** on, it adds to what is already selected |
| Select every wall | **Ctrl+A** (**Cmd+A** on a Mac) |
| Move what is selected | Drag any of it, or nudge with the **arrow keys** |
| Move by a whole square | **Shift** + an arrow key |
| Delete what is selected | **Delete** or **Backspace**, or the tab's **Delete segment** button (**Delete 3 segments** with three selected), whatever their types |
| Let go | **Escape** once clears the selection, again puts the tool away |

These keys, like **Ctrl+Z** and **Ctrl+Y** below, act on the map only while you
are not typing. In the message box, a note or any other text box they type as
usual and leave the walls alone.

Changing the wall type applies to everything selected, so a boxful of walls can
become windows at once. **Ctrl+Z** undoes a move or a delete like any other wall
edit, and players see the change straight away without reloading.

> **Lining walls up with a map image.** If a map's walls sit beside the artwork
> instead of on it, usually because the file they came from was cropped, select
> them all and nudge them into place with Shift and the arrow keys.

### Drawing Walls Efficiently

1. **Use the brush with snap-to-grid** — The fastest way to trace dungeon walls
2. **Trace room boundaries first** — Outline major rooms, then add hallways and secondary walls
3. **Use doors sparingly** — Every door is an interactive element players can click; use them for actual openable doors, not decorative arches
4. **Use snap-to-wall for doors/windows** — Much faster than splitting walls manually
5. **Drag endpoints to fine-tune** — Adjust wall positions without redrawing
6. **Select and move** — Pick up a wall, a room's worth, or the lot, and move them together (see above)

> **Tip:** Maps created in tools like Dungeondraft or Dungeon Alchemist can be exported as Universal VTT (.uvtt) files, which include wall data directly — no manual wall drawing needed. Use **Import map file (.uvtt)** instead.

### Importing a Universal VTT file

**Import map file (.uvtt)**, in the **+** menu (**New scene**) beside the search at the top of the Scenes panel, takes a `.uvtt`, `.dd2vtt` or
`.df2vtt` file and makes a map from it: the picture, the walls, the doors and
any lights, all placed for you. If the file brings lights, the map starts with
dynamic lighting on; otherwise it starts off, like any new map.

**The picture goes into the campaign's library.** The import files the
map's picture as a **Campaign** asset, with the map's name. Your players and
spectators do not see it in the Asset Library until you switch to that map,
as with any map picture, so an imported map stays a surprise. There is no
option to import it as Personal; moving it to **Personal** afterwards (under
**Move to** in the Asset Library) changes only what happens to it if you
leave the campaign (see [Adding Maps to Your Campaign](#adding-maps-to-your-campaign)).

**Size limits.** The picture inside the file must be a PNG, JPEG or WebP no larger than the map size limit (50 MB unless your host changed it), and at most 16,384 pixels on each side. An animated WebP also has the frame limits an uploaded map has (see [Asset Types](USER_GUIDE.md#asset-types) in the User Guide). A file whose picture is over a limit is refused with a message saying which, and nothing is imported. It travels inside the file as text, which makes the file about a third bigger than the picture, so the import accepts a file of up to the map limit plus a third plus 8 MB (75 MB at 50 MB). A file over that is refused straight away with a message saying so. A map holds at most 5,000 wall segments, doors included, and 200 lights; a file with more is refused before anything is imported, and if it would fit without its furniture walls the message says so. A file holding more than a million points, doors, lights and settings in all, far more than any map uses even with its furniture walls left in the file, is refused straight away. The map's name can be up to 200 characters. A PDF is not accepted as a map picture, here or anywhere else, since a PDF cannot be drawn on the map. If the file is refused although it is under these limits, the proxy in front of Mistwarden may have a smaller limit (your host can raise it; see *Upload Size Limits* in the Deployment guide).

**One import at a time.** Start the next import once the last one has finished. A second file sent while one is still being read is refused with "Another import is still running", and nothing is lost: send it again. Importing a folder of maps one after another is never slowed down. If another DM on the same server is importing a map at the same moment, yours waits until theirs has been read and then goes ahead; with very large files that can add a few seconds. While yours uploads, waits and runs, the entry in the **+** menu reads **Importing the map file**. Two limits keep one import from holding up everyone else's, and either way the answer comes within a minute of your file finishing its upload, in red at the top of the Scenes panel:

| What happens | What the Scenes panel shows | What to do |
|---|---|---|
| Your import would have to wait more than 20 seconds for other DMs' imports | "Another map import is running on the server. Try again in a minute." | Import the file again a minute later. Nothing was saved. |
| Your import takes longer than 30 seconds once it has started | "This map import took longer than 30 seconds and was stopped, so nothing was saved. Try again in a minute." | Import the file again a minute later. If it happens every time, the server may be too busy or too slow for a picture that large: export it smaller from your mapping tool. |

If you close the page or lose your connection while your import is waiting its turn, it is dropped and nothing is imported.

**One file is one map.** A Universal VTT holds a single picture, so a dungeon
with several levels comes as one file per level, and each one becomes its own
map in Mistwarden. That is how the format works everywhere, not a Mistwarden limit.

**Furniture walls.** Some tools keep the walls for furniture, pillars and
crates apart from the room walls. They block sight the same way a wall does, so
whether a table should hide what is behind it is your call: when a file has
them, the import asks "Bring in the furniture too?" with **Sight passes** or **Blocks sight**; **Sight passes** means only the architecture
blocks sight.

**If Mistwarden asks "Some walls sit outside this map's picture".** The file
describes walls in places its own picture does not reach. That normally means
the tool that exported it cropped the picture to part of the map but wrote out
the walls for all of it, which is a fault in that tool rather than in the file
you chose or in Mistwarden. Import it and everything inside the picture works
normally; the walls beyond the edge arrive with nothing underneath them, and
they cannot block sight, because sight stops at the edge of the map. If a whole
section of your map is missing its artwork, check whether the tool you exported
from can export that section on its own, or export the map as a PNG instead and
[add it as an ordinary map](#adding-maps-to-your-campaign).

### Exporting a Universal VTT file

Open the **Scenes** panel and choose **Export as .uvtt file** in the **⋯** menu on the scene's card. Your browser saves the map as a `.uvtt` file named after it once the whole file has arrived, which for a large map picture can take a few seconds. A script or a tool built on the unsupported HTTP surface can fetch the same file (`GET /api/campaigns/{campaignId}/maps/{id}/export-uvtt`, DM only). Importing that file back gives a map that sees and lights the same way, with the limits of the format: a window is written as an open doorway, because the format has no windows and a wall in its place would block sight, so it comes back as an open door; a locked door comes back as an ordinary closed door; and a switched-off light is kept and comes back switched off, though other tools may show it lit. Tokens, fog and the spirit layer are not included.

A map whose picture is not a PNG, JPEG, WebP or GIF image, such as a map picture an older version stored as a PDF, cannot be exported: the Scenes panel says so, and nothing is saved. Choose a map picture for it in **Edit scene**, then export it again.

### Undo / Redo

Wall edits support full undo/redo:
- **Ctrl+Z** (or Cmd+Z) — Undo last wall change
- **Ctrl+Y** / **Ctrl+Shift+Z** — Redo
- The undo/redo buttons are also in the Walls tab. Like **Ctrl+Z**, the tab's **Undo** takes back the last corner of a polygon you are drawing first, then a line you are drawing, and only then the last wall change

Undo/redo applies to: placing walls, deleting walls, splitting, merging, moving walls and dragging endpoints. Opening or closing a door is not a wall edit and is not undone; click the door again. Nor is anything someone else changes: when a player opens a door, your map shows it at once, and undoing your own last edit leaves it open.

The history belongs to the map it was made on. Switching to another map starts with nothing to undo, so an undo can never put one map's walls onto another.

### Enabling Dynamic Lighting

Dynamic lighting is off on a new map, unless the map was imported from a Universal VTT file that brought lights. To enable it:

1. Open **DM tools** on the map's rail, and there the **Walls** or the **Lights** tab
2. Set **Dynamic lighting** to On

The same switch is in **Edit scene**. While a scene has walls or lights and dynamic lighting is off, both tabs say that they change nothing the players see.

Once enabled, players only see the areas their characters have line of sight to, and within that, only what is lit or within their darkvision. The rest of the map is black.

A player sees through the tokens they control, and nothing else. A player who controls no token on the map sees all of it black, with **Global light** on or off, and a line at the foot of their map tells them they have no token to see through and to ask you for one. Give them control of a token on the map and the line goes. A preview from the **View** menu shows you the same line while you look through that player.

The same goes for a token while you carry it. A player sees it move only while it is somewhere they can see: carry it out of their sight and it leaves their map at that point, carry it into their sight and it appears there.

Sight is worked out from the middle of each token. A Large or Huge token sees from the centre of the squares it covers, and another token counts as seen when the middle of its squares can be seen: a large creature whose middle is behind a wall stays off a player's map even if its edge reaches past the wall.

*Screenshot pending — Map settings with Dynamic Lighting checkbox.*

### Global light

**Global light** is a per-map switch, in **Edit scene** and at the top of the **Walls** and **Lights** tabs in **DM tools**. With it on, everything in a token's line of sight counts as lit, so walls are all that limit what a player sees; lights only add glow. With it off, lights and darkvision decide: a player sees what their tokens' darkvision reaches, plus whatever a light source lights, and the square they stand on.

New maps start with it off. Maps made before it existed have it on, which is exactly how lighting always worked for them, so nothing changes at your table until you switch it off. When you do, the Lights tab warns you if there are no lights on the map yet: until you place one, or give the party darkvision, players see almost nothing.

**Lights decide at night.** A time-of-day period can turn Global light off on every scene while it is in force: in the period editor, set **Lights decide** to **On** for it (Night, say). Switch to that period and players see only what lights and darkvision show them, on every scene with dynamic lighting; switch to a period without it and each scene's own Global light applies again. Your setting on each scene is not changed: the **Lights** tab shows Global light as off with the reason (*Off while Night is active: lights decide.*), and its switch does nothing until the period ends; **Edit scene** still edits the scene's own setting and says why it is off for now. A period without **Lights decide**, whatever its name, changes nothing here. It has no effect on a scene without dynamic lighting.

### Explored Areas

On a map with dynamic lighting, the places a player's tokens have seen stay on that player's map, greyed and darkened, until they can see them again. What stays has the shape of what was seen: the circle of a torch, the cone of light through a door, not whole squares. Ground remembered before this version stays as whole squares. Each player has their own memory of a map, kept on the server, so it survives a reload and a change of device, and it is never used to decide what the server sends them: it only greys in map artwork they already had. The DM view never shows it; use the **View** menu to see a player's, either by picking the player or by picking a token they control. The preview keeps up with that memory as it grows, and it adds to it: move a player's token while previewing them and the ground it sees is remembered for that player, whether or not they are connected. Only where a token is put down counts: picking a player's token up and carrying it about shows the player the token moving, but reveals nothing to them and adds nothing to their memory until you put it down, and nothing at all if you put it back.

- **Remember explored areas** in **Edit scene** switches it per map. New maps start with it off; maps from before it existed have it on.
- **Reset explored areas** in the **...** menu at the foot of the **Fog** tab forgets what every player has seen of the map (it asks for a second click). Their view right now is unchanged; only the grey memory goes.

### Darkvision

Each token has a **Darkvision** value, in grid squares: how far it makes things out with no light at all. **0 means none**, which is what a new token starts with; 12 squares is 60 ft at the usual 5 ft a square, the common darkvision, and the field's hint works the feet out for the map's own scale. It never limits how far a lit thing can be noticed.

Set it in the **Add token** window when placing a token, or afterwards under **Senses** in the token editor (**Edit** in the token's right-click menu, or **Edit token** in the token's **⋯** on the Scenes panel's **Tokens** tab), which opens for player tokens too. Only you can change it: it decides what the server sends that token's player.

A 5E character sheet has a **Darkvision (ft)** box. When you change it, every token linked to that character on your maps takes it as its darkvision, converted to each map's feet per square; placing a token for the character fills it in too. A player's own entry stays on the sheet: the token editor shows it to you in squares, as **Sheet: 12 squares**, with a button **Use the sheet’s values**. Changing a map's feet per square later does not rescale its tokens, and a value you set on one token by hand is overwritten the next time you change the sheet's value.

> **Tip:** With no darkvision and no lights nearby, a player sees only the square their token stands on. If that is not what you want for a map, turn on **Global light** in the map's settings (see above).

### Light Sources

Place light sources on the map to illuminate areas for players. Each light has two radii that match standard TTRPG light rules:

- **Bright radius** — the inner zone of full, clear visibility. Characters can see normally within this area.
- **Dim radius** — the outer zone of reduced visibility. In 5E this corresponds to "lightly obscured" (disadvantage on Perception); in Fantasy d20 it grants the "concealed" condition.

When two dim zones from different light sources overlap, the combined area is treated as bright light.

#### A light does not see for your players

A light shows a player something only where their own character could already
have seen it. Walls block sight as well as light, so a lamp burning inside a
closed room reveals nothing to someone standing outside it, and the creatures in
that room are not sent to their browser at all until they can see in. This is how
dynamic lighting works in every virtual tabletop that has it, and it is what lets
you light a building in advance without spoiling what is inside.

A token's **Darkvision** governs how far it makes things out in the dark. It
does not limit how far it can notice something that is lit: a character with
little or no darkvision still sees a bonfire across a field, provided nothing
solid is in the way.

Two practical consequences when you are building a map:

- **A room stays dark until someone can see into it.** If you want a lit room
  visible from the corridor, leave a door or a gap — a sealed room reads as
  darkness, which is usually what you want.
- **Windows are not walls.** A window segment passes light and sight, so a lit
  room behind one *is* visible from outside. That is the tool for "you can see
  the lamp burning through the shutters".

> Maps made before 1.5.0 have **Global light** on, so a lit room is
> visible to everyone with line of sight into it, as it always was. Switch it
> off in **Edit scene** to make lights and darkvision decide what a player sees.

#### Placing Lights

1. Open the **Lights** tab of **DM tools** on the map's rail
2. Click **Place**, then click on the map to drop a light
3. Choose a **preset** (Candle, Torch, Lamp, Lantern, Campfire) or dial in custom bright and dim radii
4. Pick a color from the palette, or type a hex colour such as `#ff9933` (the `#` is optional); it applies once all six digits are in
5. **Undo** and **Redo** at the foot of the tab take back your last light change, **Clear all** included, and make it again. What someone else changed stays, and another scene starts with nothing to undo

Players see the result straight away: a creature a new light shows appears on their screens, and one left in the dark when a light is moved, switched off or removed disappears. Opening or closing a door works the same way. With dynamic lighting on, a player can open or close only a door one of their characters can see, and with fog of war on only a door beside a square you have revealed to them; spectators cannot open or close doors at all.

| Preset | Bright (sq) | Dim (sq) | Typical Use |
|--------|-------------|----------|-------------|
| Candle | 1 | 2 | Desk, altar |
| Torch | 4 | 8 | Wall sconce, carried torch |
| Lamp | 3 | 9 | Oil lamp on a table |
| Lantern | 6 | 12 | Hooded lantern |
| Campfire | 8 | 16 | Outdoor fire pit |

#### Editing & Moving Lights

Switch to **Select** mode to click on a light. You can then drag it to reposition, adjust its radii and color, switch off **Lit** to put it out (an extinguished torch), or click **Delete light**. Press **Esc** to put the light tool away.

> **Tip:** You see light icons on the map while a wall or light tool is up, or at any time with **Markers** on in the **View** menu. Pick a player in that menu to see how the bright/dim zones actually look to players; the icons are hidden there, as they are for players.

#### Carried Lights

A token can carry its own light, a torch or a lantern that moves with it. Open **Light and facing** in the token editor (or set it in the **Add token** window when placing it), switch on **Carries a light**, and pick a preset, radii and a colour as for a map light. Only you can give a token a light or change it; players cannot. The radii are kept in feet: when you change the map's feet per square, they are worked out again. The light is lit at the token's centre. While the token is dragged, the light follows it on every screen that sees the drag; switch off **Lights follow while dragging** in **Display on this device** to have it move only when the token is put down, as its sight does.

A carried light lights things for a player only while they can see the token carrying it: their own token's light always, another's only while one of their characters has it in line of sight. Light from a torchbearer round a corner, out of their sight, lights nothing on their screen, even where it would spill into what they can see, so a light never gives away where an unseen creature is. A hidden token's light lights nothing for any player.

### Previewing the Player View

As DM you see every token and the full map, whatever your players see. To see what a player is actually seeing:

- Open **View**, the eye in the top bar (it stays pressed while you preview), then pick whose eyes to look through under **Look through**: **All player tokens**, **Players** or **Tokens**, which open a list of the players or of single tokens, or **Follow my selection** (below); **Nobody (DM view)** ends the preview
- Your canvas switches to that view: the chosen tokens' darkvision, the lights they can see, the doors they can actually see (in their line of sight and lit, within their darkvision, or under Global light), the fog exactly as it is revealed, and the ground that player remembers, kept up to date as their token moves. Tokens that view would not have been sent are not drawn
- The character sheet and the token card read as for somebody who is not the DM: no hidden notes on items, no effect or condition kept from the players, none of your own controls on the sheet. **Give back**, **End** and **Dash** are off, with the reason; return to your own view to press them
- Your DM tools stay, so you can place lights and walls while watching the result. The light markers are hidden, as they are for players, so to select or move a light, return to your own view first. In the same way only a token the preview shows can be moved, so to move a hidden creature, return to your own view
- The preview is on the plane that viewer is on: a player whose token you have sent to the spirit layer is previewed on the spirit layer, with the spirit layer image, the spirit tint and only spirit-plane tokens, seeing through their spirit token, exactly as their own screen shows it. So is a single token on the spirit layer (the picker marks those *(spirit)*), and every view while the spirit layer is open to everyone. **All player tokens** stays on the material plane unless the spirit layer is open to everyone
- The preview shows exactly what that viewer is sent, the hover card and a token being moved included: a creature's hit points only once its HP bar is on, and an obscured token as the grey shape. **All player tokens** masks every obscured token, since nobody at a shared screen is its sole controller

**Follow my selection.** Pick it under **Look through** and the preview looks through whichever token you have selected, so clicking a token, or stepping with **,** and **.**, shows the table what that token sees. While you follow, **,** and **.** step through the party's tokens on the plane you are previewing, wherever each one stands, and through whatever else the preview shows, even before you have selected anything, so a split party is always in reach. A creature hidden from the players, or one the preview does not show, is never among them, and the view pans only to what the steps reach. Clearing the selection with **Esc** or a click on empty ground keeps the last token you followed on this map; until you select one, the preview shows what a player with no token would see. It never drops back to your own view, which would show the table every hidden token and the whole fog. Switching maps starts again with nothing followed.

**Running the game in person, on one projected screen?** You move every token yourself, so there are no player accounts to preview as. Pick a token to show the table what that character can see, or **All player tokens** for the whole party's view with the monsters' sight left out. Previewing one token also shows what the player who controls it remembers, so you see that character's explored ground as well as what they can see now, and moving the token while you preview it adds to that memory, so a game you run alone still builds up each player's explored ground. **All player tokens** shows none, because it is several people at once and their memories laid over each other would describe nobody.

Pick **Nobody (DM view)** in the **View** menu to return to your own view.

### Performance Notes

- **Under 200 wall segments** — The visibility algorithm scans all walls directly. Plenty fast for typical dungeon layouts.
- **Over 200 wall segments** — A spatial grid index activates automatically to prune distant walls from the raycasting calculation. Maps with 500+ segments run at full frame rate.

---

## The spirit layer

The spirit layer is a second plane for your map, useful for games where some characters can perceive things others can't: an astral plane, an ethereal plane, or a spirit world.

It is a **separate plane, not a see-through overlay.** Someone viewing the spirit layer sees the tokens on that plane *instead of* the ordinary ones, not as well as them. You, as DM, always see both.

### Sending players to the spirit layer

Its controls are on the **Spirit** tab of the **DM tools** card. The tab is there once **Spirit layer** is switched on in the campaign's settings, under **Rules** (off by default), and also while players see the layer or the map has a spirit layer picture or a token on it.

There are two ways a player ends up there:

- **The whole table at once.** Open the **Spirit** tab of the **DM tools** card, and switch **Spirit layer** on. The card also holds, for your screen alone, **Planes: Active | Both** and a **Spirit tokens** switch, the layer's **Atmosphere**, and a switch for each token on the spirit layer on this scene. Every player is on the spirit layer until you close it again.
- **One player at a time.** Give a player control of a token that lives on the spirit layer. Any player controlling a *visible* spirit-layer token on the current map sees the spirit realm; everyone else stays on the material plane. **Hiding that token takes the player back to the material plane:** a hidden token does not count, so hide it only when you mean them to leave. A spectator is never moved by a token, only by the whole-table switch above.

*Screenshot pending — Spirit Layer control panel.*

Players on the spirit layer see a pulsing **Spirit layer** badge in the corner of the map, so they know why the view changed.

> **A player on the spirit layer cannot see ordinary tokens — including their own.** That is the point: they have left the material plane. It has one surprising consequence, below.

### The spirit layer and dynamic lighting

On a map with **dynamic lighting** switched on, a player sees by their own token's line of sight. A player who is on the spirit layer but has no spirit-layer token has nothing to see with, so the map is **completely black** for them. A line at the foot of their map says they have no token on the spirit layer to see through, and to ask you for one.

If a player reports a black map, check whether **Spirit layer** is on in the **Spirit** tab. Either switch it off, or give that player a spirit-layer token to look through.

### Spirit layer styles

**Atmosphere** on the **Spirit** tab offers five looks for the spirit realm:

- **Wispy** — drifting mist, the default
- **Ethereal** — a shimmering silver-teal glow
- **Shadow** — dark and ominous
- **Dream** — shifting violet, for a fey or psychic realm
- **Custom** — your own colour (great for matching your game's lore, e.g., a sickly green necrotic haze), with one of four animations: **Particles**, **Shimmer**, **Shadow** or **Rainbow**

*Screenshot pending — Map with wispy spirit layer overlay.*

*Screenshot pending — Map with custom color spirit layer overlay.*

### Token visibility on the spirit layer

Every token sits on exactly one plane: the material one, or the spirit layer. Moving a token to the spirit layer is what makes it visible to players on the spirit layer — and hides it from everyone still on the material plane. This is how you show astral or spiritual entities only to the characters with the perception to see them.

Choose the plane when you place a player or creature token (**Place on layer** in the **Add token** window; objects always go on the material plane), or move one afterwards with **Send to the spirit layer** and **Back from the spirit layer** in the Token Manager's list, or with **More → Spirit Realm** on the token's right-click menu, checked while the token is there. Without the **Spirit** tab, only the way back is offered.

To clear spirit-layer tokens off your own screen, switch **Spirit tokens** off on the **Spirit** tab. Switching it on brings them back, and neither changes anything for players.

*GIF pending — Sending a token to the spirit layer.*

---

## Atmosphere Controls

Set the mood with a tint, music and weather. They are in two places:

- **Atmosphere**, a card under the top bar: press the symbol and word of the time of day at the right end of the title card. It has the **Moods**, the **Time of day** and the **Weather**. The map beside it stays as it is, so you see each change at once. On a phone held upright it rises from the bottom to the top bar; drag it down a little to see the map above it, further to close it. A press beside the card, **Escape** or **×** closes it.
- **Music**, the pill with the music note in the top bar, which names the track playing (on a phone **⋯ › Music**). It has the **Now playing** card, **Up next** and the playlists.

*Screenshot pending — Atmosphere card and Music panel.*

### Music

Upload audio files to your Asset Library (type: **Audio**; MP3, Ogg or WAV, an Ogg file recorded in Opus included), then play them from the Music panel. Every connected player hears the same track at the same point, and a player who joins late comes in where the table is.

**Now playing.** The card at the top of the panel shows the track, where it comes from (a playlist and how far along it, or a single track), how far it has played, and **Previous**, **Pause**/**Play** and **Next**. The slider beside them sets the volume for the whole table; it is sent when you let it go. In the **...** menu beside it, **Crossfade** fades each track into the next over 4 seconds (click it again to turn the fade off), and **Shuffle** plays the playlist in a random order. A browser that does not let a page set its volume plays the music at the device's volume and cuts to the next track instead of fading. Under them the card counts the players who hear the music and those who have not tapped **Sound on** yet (see below).

**Playlists.** Under **In this campaign**, **New playlist from your audio** opens a window: give the playlist a name, tick the tracks to put in, and drag them into order by their grips. The play button on a playlist's row starts it from its first track; the same button pauses and resumes it while it plays. **⋯** on the row edits or deletes it. Editing the playlist that is playing keeps its track playing and goes on in the new order; deleting it stops the music. A playlist plays round: after its last track it starts again from the first.

**Your own playlists.** A playlist you make on the Dashboard under **Your playlists** is yours, not a campaign's: it plays in every campaign where you are the DM, and edits reach all of them. In the Music panel it is listed under the campaign's playlists, under **Yours, in every campaign**, with the same play button and **⋯** (edit, or delete it from every campaign). It takes your own audio and the global library's, never a campaign's (that would play in no other campaign). Editing it on the Dashboard while it plays at one or more tables keeps their track playing in the new order; deleting it, or every track of it, stops the music there; deleting one of its files from the Library takes it out at every table playing it. It is never in a campaign export, and a mood naming it is exported without a playlist. Only you can play it: a DM you hand a campaign to gets a mood that names it without its music (see Moods).

**Which tracks you can play.** The window lists your own audio, anything in the global library, and audio uploaded to this campaign. Audio belonging to a *different* campaign is not offered, even one you play in, because it belongs to that table. If your administrator imported the optional starter music pack ([DEPLOYMENT.md](DEPLOYMENT.md#optional-starter-music-pack)), its tracks are in the global library, tagged `starter-music` and the mood they belong to, each with its licence credit in its description; the import can also give a campaign one playlist per mood and set each on the mood of the same name, unless you picked a playlist for that mood yourself. Deleting an audio file from the Library also takes it out of every playlist that had it.

**The table goes on without you.** The server keeps what is playing and moves to the next track when the current one ends on any player's screen, so you can close your tab, or your laptop can sleep, and the music goes on. A sound that does not loop ends in quiet.

**Sound on.** Browsers, and Safari on an iPad above all, do not play sound until the page has been tapped once. A player whose page is waiting sees **Sound on** at the top of the table; one tap on it, or anywhere on the page, starts the music. Until then the card counts them among those who have not tapped it.

**What your players can hear.** The sound is not relayed from your computer; each player's browser fetches the track from your Mistwarden instance. A player can fetch only the track playing and the one after it (fetched a little early, for the crossfade), including a track from your personal library while it plays. Nothing else in your library or in a playlist is exposed, and no one can browse or list your audio.

**YouTube.** If the server's admin has switched it on (`YOUTUBE_ENABLED=true`; see the deployment guide), **Music** has two tabs, **Library** (your playlists) and **YouTube**. Paste a YouTube link (a watch, `youtu.be`, Shorts or embed link) and press **Add**: the server asks YouTube for the video's title and shows it; if YouTube cannot be asked, type a title yourself. **Play for everyone** puts the video in **Now playing** in place of whatever was playing; **Pause**, **Next** and the volume work on it as on your own audio. When it ends, the playlist it took over from (a mood's too) goes on where it left off; if nothing was playing before, the table goes quiet. Playlist links, channels and other addresses are refused.

While a video plays, every screen, yours and each player's, shows YouTube's own player as a small card (200 by 200 pixels) at the top right of the map, or above the tab bar on a phone. YouTube requires it to stay visible, and it may show ads, which Mistwarden does not block or skip; your own audio has neither. Players start it with the same **Sound on** tap, and it plays at the point the table is at. A video is not kept in a campaign export: an archive brings back your playlists and moods, not the video that was playing.

**The queue.** **Up next**, under Now playing, lists what plays before the playlist, for you and every player. Add to it with **Play next** (after the item playing) or **Add to end**: from **Queue a track from your audio** under the playlists, or from a YouTube link's card. Nothing you add cuts what plays: while nothing plays the first item starts at once; otherwise the queue starts when the current track ends. A looping single track never ends by itself: the queue waits until you press **Next**. It plays in order, and when it is empty the playlist goes on at its next track (**Then back to …** under the list says which). A single track or video you start over a playlist hands back to the playlist at the same track and point. **Next** skips to the next item. Drag an item by its grip (⋮⋮) to reorder it, or focus the grip and use the arrow keys; **×** takes it out. The queue holds 50 items.

**Players may add**, under **Up next**, lets players add to the queue: their own audio and YouTube links, five items each at most, six adds a minute. A player can take out what they added; only you reorder or take out anyone's. It is off by default, and the server refuses a player's add while it is off. The switch is kept in a campaign export; the queue itself is not.

**Players see titles**, under it, decides whether players and spectators read the titles of what you play and queue, and the playlist's name. It is off by default, as a title can give away what comes: they read **Music from the DM** instead, and the server sends them no title, playlist name or file name. What a player added stays readable to everyone. Turning it on or off takes effect at once and leaves the music playing. A YouTube video always shows its own title in YouTube's player. Tracks of the server's global library are listed there by name for everyone, whatever plays. The switch is kept in a campaign export.

*GIF pending — Starting a playlist and a player hearing it start.*

### Moods

A mood, in the **Atmosphere** card, sets the map's tint, the weather and the music in one tap. Every campaign starts with six: **Crypt**, **Misty Forest**, **Haunted House**, **Thunderstorm**, **Tavern** and **Campfire**, each with its own tint and weather. None of them has music until you give it a playlist.

- **Tap a mood** to put it in force for the whole table. It is highlighted, the players' map takes its tint and weather, and its playlist starts from the first track. A mood without a playlist leaves the music as it is; a mood whose playlist is already playing lets it play on where it is.
- **Tap the active mood again** to end its tint. The weather and the music stay until you change them.
- **New mood** (the dashed one at the end) opens a window: a name, a tint (pick a colour or type it as `#RRGGBB`), the weather, and a playlist (the campaign's, or one of **Yours, in every campaign**), or none.
- A mood naming another DM's own playlist (left from before the campaign was handed to you) puts its tint and weather in force without music, and says so; pick a playlist of your own or the campaign's to give it music.
- **Right-click a mood, or press and hold it**, to edit or delete the mood. Changing the tint of the mood in force changes the map at once; deleting it ends its tint. Deleting a playlist leaves the moods that used it without music.

A mood's symbol is its weather, on its tint; its tooltip says what it sets: the tint, the weather, the music. The **Now playing** card names the mood in force.

**Moods and the time of day.** A mood's tint is drawn over the map instead of the time of day's while the mood is in force. Switching the time of day leaves the mood and its music as they are; the new period's tint shows once you end the mood (tap the active mood again).

Moods go into a campaign archive with the campaign. An imported campaign's moods use its own copies of the playlists, never the playlists of the campaign it came from.

### Weather

The weather lies on the map itself: it moves and zooms with it, under the tokens' names. It belongs to the scene you have open and is kept with it, also in a copy of the scene and in a campaign archive, and your players see the same.

Under **Weather of this scene**, in the **Atmosphere** card:

- **The kind**, a tile each: **None**, **Rain**, **Storm** (rain with lightning), **Snow**, **Mist**, **Sand**, **Ash**, **Leaves** or **Sparkles**. With **None** the three settings below are not shown. A mood sets the kind too, on the scene the table is on; wind, direction and density stay as they are.
- **Wind**: **Calm**, **Breezy** or **Gale**.
- **Direction**: where it blows to, such as **To the south-east** (**To SE** where the row is half as wide). North is the top of the map.
- **Density**: **Low**, **Mid** or **High**.
- **Sheltered areas**: no weather falls inside them, such as in a house or a cave. A press on the row puts the card away and takes up their tool on the map: drag a sheltered area, which snaps to whole squares, and tap one to remove it. **From walls** adds one for every room the walls close in (below). **Clear all** removes every one and asks once more. **Esc** or **×** puts the tool away.

**Sheltered areas from walls.** On a map with walls, **From walls** marks the inside of every building in one press. A room counts when walls, windows and doors close it in on every side. Small gaps between hand-drawn walls, up to about a third of a square, do not matter. A real opening without a door leaves the room open, and so does the map's edge. Areas made this way go by half squares and never reach past a wall, so beside a wall off the grid a strip of up to half a square may stay wet inside. Pillars, closed shapes of less than about two squares that stand free in a room, belong to the room.

- **Rooms behind secret doors** are left out where nothing but a shut secret door leads in, so that no dry ground gives them away, and the line under the button counts them. **Add room** adds them. A secret room in the middle of a house, or in the corner of one of its rooms, is part of that house: a house that is dry all over tells nothing, a wet corner would. A closed room without any door is added like others: draw its secret door first.
- **Yards**: walled ground with buildings in it, and the ground inside a wall around the whole map where there are rooms, counts as open sky and is left out. **Add yard** adds it as one area. A courtyard without a building in it is marked like a room: tap it away. A cave that fills the map is marked whole.
- Areas you already have stay. A scene holds at most 100: the largest rooms come first, and the line says how many were left out.
- **Undo** takes away what the last press that added something added. The button is off while the map has no walls.

**What players learn of sheltered areas.** Never their outlines: a player is sent only the dry ground their tokens see or have seen, by the same sight, walls, light and fog that decide which tokens they see. On a scene without fog and without dynamic lighting they see the whole picture, and so all of the dry ground. **Player preview** shows your own view of them.

A storm flashes softly at most once in several seconds. For anyone whose device asks for reduced motion the weather stands still and is lighter, and there is no lightning.

**Pro tip:** Layer effects purposefully. Spooky dungeon? Set the time of day to night and add mist. Forest ambush? Leaves with suspenseful audio. Magical temple? Sparkles with ethereal music.

---

## Session State and Continuity

Mistwarden remembers your campaign between sessions, so you can pick up exactly where you left off.

### What Gets Saved

Everything is stored as you play, so there is no save step and nothing is lost by closing the page:

- **Token positions**, fog, walls and lights: everyone stays put on the map
- **Drawings**: what you and the players drew on each map stays there until it is erased
- **Chat and dice history**: the full log is there when players rejoin
- **Map selection**: the active map remains active
- **Atmosphere settings**: audio, playlists, moods (and the one in force), effects and the time of day are remembered
- **Explored areas**: each player's memory of a lit map
- **Initiative order**: a fight in progress is still there after a restart or an upgrade

### Resuming a Session

When you're ready to play again, navigate to the campaign and click **Start session** in the **Session** tab. Players will see token positions and map exactly as you left them.

*Screenshot pending — Campaign page loading with preserved state.*

### Multi-Session Campaign Tips

- **Use your Notes tab** to leave yourself reminders about where the party is and what's happening; nobody else can read it. The session notes you write when you end a session are the recap for the table.
- **Update token HP** at session end so it reflects the party's state going into the next session
- **Tidy up old join/leave notices** if your campaign is old enough to have them — **⋯** › **Clear join and leave messages** at the top of the log removes those and nothing else (see [The Campaign Roster](#the-campaign-roster)). There's no way to clear the conversation itself, and no need to: old chat doesn't affect gameplay, and you can scroll back through it whenever you want

---

## Tips and Best Practices

### Before the Session

1. **Upload your maps early** — Don't spend the first ten minutes of a session uploading files
2. **Pre-place tokens** — Set up the starting map and place tokens in their starting positions
3. **Queue up your audio** — Test that your ambient tracks sound right before players join
4. **Double-check the roster** — Make sure all players have their characters assigned and tokens placed
5. **Start the session a few minutes early** — Let players connect and get settled before the story begins

### During the Session

- **Use Time of Day** to signal tone shifts without breaking narrative immersion
- **Roll in the open** for skill checks players would witness; roll secretly for perception checks and DM rolls
- **Switch maps with confidence** — the transition is instant; use it for dramatic scene changes
- **Keep the initiative tracker visible** during combat so players always know whose turn it is
- **Update HP as it changes** — real-time HP updates make combat feel alive

### Running Multiple Campaigns

As a DM, you can run as many campaigns as you like simultaneously. Each campaign is completely isolated — separate maps, tokens, rosters, chat logs, and state. Switch between them freely from the dashboard.

### Working with the Admin

If you're on a shared Mistwarden instance, coordinate with your platform administrator for:
- Creating or approving accounts for new players, where your [invitation link](#the-invitation-link) may not do it
- Uploading assets to the Global scope (available to all DMs on the platform)
- Recovering from any platform-level issues

---

*For player-perspective features, see the [Player Guide](PLAYER_GUIDE.md).*

*For general platform features, see the [User Guide](USER_GUIDE.md).*
