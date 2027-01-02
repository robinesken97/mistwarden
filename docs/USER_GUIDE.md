<!-- This file holds material under the ORC License, beside CozyVTT's own text under the AGPL-3.0. -->
<!-- See GAME_CONTENT_NOTICES.md for the notice and credits. -->

# Mistwarden User Guide

Welcome to Mistwarden — your self-hosted virtual tabletop for adventuring with friends. Whether you're rolling dice across a dungeon crawl or weaving stories through the astral plane, Mistwarden keeps everyone at the same table, no matter where they are.

This guide covers everything you need to get started, from the setup wizard to advanced session features.

---

## Table of Contents

1. [Getting Started](#getting-started)
2. [The Dashboard](#the-dashboard)
3. [Campaign Management](#campaign-management)
4. [Character Management](#character-management)
5. [The Asset Library](#the-asset-library)
6. [Documents](#documents)
7. [Running Sessions](#running-sessions)
8. [Advanced Features](#advanced-features)
9. [Your Profile](#your-profile)
10. [Credits](#credits)
11. [Troubleshooting & FAQ](#troubleshooting--faq)

---

## Getting Started

### First-Time Setup (Admin Only)

When you first navigate to your Mistwarden instance, a short setup wizard opens. Its four steps create the administrator account and configure the platform. Nobody else has an account until it is done, so run it before you share the address with anyone.

*Screenshot pending — Setup wizard welcome screen.*

**Step 1: Welcome.**
Read the brief intro and click **Next** to begin. The whole process takes about two minutes.

**Step 2: Create admin account.**
Create the administrator account. This is the most powerful account on the platform — keep these credentials safe!

- **Setup token** — Proves you run this server, so a stranger who finds a new instance first cannot make themselves its administrator. The backend prints it in its log when it starts: on the server, `docker compose logs backend | grep "setup token"` shows it. If you set `SETUP_TOKEN` in `.env`, enter that value instead. See [Complete the setup wizard](DEPLOYMENT.md#4-complete-the-setup-wizard)
- **Display name** — What other users will see (1 to 50 characters)
- **Email** — Your login email address
- **Password** — Must be at least 12 characters with an uppercase letter, a lowercase letter, a number and a special character: one of `! @ # $ % ^ & * ( ) _ + - = [ ] { } ; ' : " \ | , . < > / ?` (a space, `~` or an accented letter does not count)
- **Confirm password** — The same password again
- A live password strength meter gives you instant feedback as you type. It shows **Good** or **Strong** only for a password that meets every rule above, so a password it calls **Weak** or **Fair** will be refused

*Screenshot pending — Admin account creation form with password strength indicator.*

**Step 3: System configuration.**
Give your instance its identity:

- **Server name** — Appears in the browser tab and in every email the server sends (e.g., "The Mossy Lantern"). You can change it later under **Admin Panel → Settings**.
- **Public registration** — Switch it on to let new users register themselves. For private groups, leave it off: new players come in by a DM's [invitation link](GM_GUIDE.md#the-invitation-link), or you create accounts from the Admin Panel

Earlier versions also asked for a **Timezone** here and showed it under **Admin Panel → Settings**. Nothing ever used it, so it has been removed; times are shown in each person's own browser time zone, as they always were. An instance that saved one keeps it stored, unused.

*Screenshot pending — System configuration step.*

**Step 4: Review and confirm.**
Double-check everything, then click **Complete setup**. If anything looks wrong, use the **Back** button to correct it.

Once setup is complete, you'll be logged in as the administrator and taken to your dashboard.

**The SRD library fills by itself.** Right after the setup the server fetches the 5E SRD's creatures, spells, classes, character options and items from Open5e in the background. You can go on meanwhile. It needs the internet: if the server could not reach Open5e, an administrator imports them later in the **Library** tab of a campaign they run, each with the **+** beside the search (see [SRD Creature Seeding](GM_GUIDE.md#srd-creature-seeding)). **Creatures** has **Import SRD creatures**, **Items** has **Import SRD items**, and **Spells** has both **Import SRD spells** and **Import SRD character options**.

---

### Logging In

Navigate to your Mistwarden URL and enter your email and password. If Multi-Factor Authentication (MFA) is enabled on your account, you'll be prompted for your authenticator code after entering your password. If you opened a link to a page, such as a campaign, while signed out, signing in takes you on to that page.

**Too many wrong passwords locks sign-in for a while.** There are two limits. A correct password never counts towards either, so signing in normally cannot lock you out.

| Limit | What the sign-in page says | When it lifts |
|---|---|---|
| Five wrong passwords in 15 minutes from one internet address, such as everyone on your home network (a password reset link that does not work counts too) | "Too many authentication attempts, please try again later" | 15 minutes after the oldest of the five |
| Ten wrong passwords in an hour for your account, from every device together | "Too many failed sign-ins for this account, please try again later" | An hour after the oldest of the ten, or at once when you get a new password: set it with the **Forgot password?** link (if your instance sends email), or ask an administrator for a temporary one. An administrator can also clear the lock, and your password stays as it was |

If you connect over IPv6, your internet provider usually gives your home or office a whole block of addresses, and the first limit counts all of them as one, as it counts everyone behind one IPv4 address.

Only two passwords from one internet address are checked at the same moment. A third person on that address pressing **Sign in** in the same second sees "Too many password checks from your address at once. Please try again in a moment." Trying again a moment later works, and it counts towards neither limit.

When the second limit locks an account, the Admin Panel's **Activity** tab gets a line naming the account and the address the last wrong password came from (see [The activity log](#the-activity-log-admins)).

**Clearing a sign-in lock (admins).** In the **Users** tab of the Admin Panel, a locked account shows **Locked until** and the time the lock ends by itself. The lock counts wrong passwords, and on an account with two-factor sign-in wrong codes too (five in fifteen minutes); the time shown is whichever ends later. **Clear sign-in lock** in that row's **⋯** menu asks you to confirm with **Clear lock**, then lets the account sign in at once with its usual password, and writes a line to the **Activity** tab. If the owner did not make those attempts, someone may be guessing the password, so consider resetting it as well. The locks are kept in the backend's memory, so restarting it also clears them, and the list shows a lock as it stood when the tab was opened: **Refresh** reads it again. The same goes for the password you confirm when changing your password, your email address or deleting your account: ten wrong ones in fifteen minutes, and those three say "Too many wrong passwords, please try again later".

**How long a sign-in lasts.** **Remember me** on the sign-in page is on, so you stay signed in between visits. Switch it off on a device that others use. Without it, a sign-in ends after an hour with no activity; with it, after 30 days with no activity. Those are the usual lengths. The person who runs your instance can change them. A campaign page that is open counts as activity, and so does a character sheet with unsaved changes, so neither drops you in the middle of a game. Whichever you choose, a sign-in lasts at most 30 days, however much you use it. When the 30 days run out you are taken to the sign-in page, which says "Your sign-in has reached its 30-day limit. Sign in again." Signing in again takes you back to the page you were on.

*GIF pending — Login flow with MFA step.*

**Forgot your password?** If your instance has email configured, use the **Forgot password?** link on the sign-in page; it opens a page headed **Forgot your password?**. Otherwise contact your platform administrator, who can email you a reset link or generate a temporary password from the Admin Panel. On an instance that cannot send email, the page the link opens says "Password reset by email is not available" and offers no form. If the page says "Your request could not be completed, so no email was sent", try again in a few minutes. Only the newest link works: asking for another one cancels the one before, and each link can be used once. Asking again within five minutes sends nothing new, and the link you already have keeps working; if it has not arrived after five minutes, ask again.

**First time signing in?** An account someone else created for you always ends its first sign-in with you choosing your own password. Until you do, the temporary password you were given won't open anything else — so nobody, including the admin who created the account, keeps a way in.

---

### User Accounts

Mistwarden has two platform-level roles:

| Role | What they can do |
|------|-----------------|
| **Admin** | Manage the entire platform: users, settings, backups, and global assets |
| **User** | Create campaigns (as Dungeon Master, or DM), join campaigns (as player), manage characters |

Your role badge is visible on your profile page.

**Never signed in (admins).** In the **Users** tab of the Admin Panel, each account's row shows when it last signed in (**Last login**). An account whose owner has not signed in yet, such as one you invited or created, shows **Never signed in** there instead. On an instance with email set up, such a row's **⋯** menu also has **Resend invitation**, which emails a fresh invitation link and cancels any link sent before. Running the setup wizard counts as signing in, and so does registering when it signs the person in straight away; an account that had to wait for an administrator's approval counts from its first sign-in. Once the owner has signed in, that entry goes away and **Reset password** in the same menu, then **Send reset link**, is the way to help them.

**Accounts by invitation link (admins).** A DM can make an invitation link for their campaign, and a new player can create an account with it even while **Allow public registration** is off. **Invitation links may create accounts** under **Admin Panel → Settings** decides that; it is on by default. While everyone can create campaigns, everyone with an account can then let new people in, at most 20 with one link. Switched off, a link only brings in people who have an account. **Require admin approval** holds for these accounts too: they stand under **Waiting for approval** at the top of **Users** until you approve them. The rules for passwords and the limit of 10 new accounts an hour from one address stay as they are.

### The activity log (admins)

The **Activity** tab of the Admin Panel, reloaded with its **Refresh** button, has four lists: **Currently online** (the accounts with a live sign-in, with each one's role, last login and when its sign-in expires), **Recent admin actions** (the newest 100 lines of the admins' activity log), **Recent registrations** (the 50 newest accounts) and **Recent game sessions** (the 20 most recent). The rest of this section is about the activity log. A line is written each time an administrator:

- creates, invites, approves or deletes an account;
- makes someone an administrator, or takes the role away;
- grants or takes away **Global assets** or **Templates** (editing anyone's character template);
- changes someone else's email address, display name, avatar or bio (the line says the bio changed and keeps none of its text);
- resets someone's password or two-factor authentication, or sends them a reset link or an invitation;
- clears an account's sign-in lock;
- changes the instance's settings or default theme (only the settings whose value changed are listed, and saving without changing anything writes no line);
- makes, deletes or restores a backup, or deletes leftover files;
- moves someone else's personal file into a campaign or to **Global** (the line names the file, its owner and where it went);
- changes a book of the library, deletes one, or changes the data and feature rules of the server's books;
- sends a test email from the **Settings** tab.

The instance writes lines of its own too, such as an account locked after too many wrong passwords. Each line of **Recent admin actions** shows what was done, when and by whom. Press a line to open the rest:

| Part | What it shows |
|---|---|
| What was done | The action, naming the account it was done to by its email address |
| When | The date and time it happened |
| By whom | The administrator who acted, by display name, and in the opened line by email address too. **The server** for a line the server wrote itself |
| **Level** | **Info**, or **Warning** for the more serious actions, such as deleting an account or changing someone's email address. The symbol before the line shows it, and the opened line names it |
| What changed | In the opened line, for a change to an account or to the settings: each value before and after, except a bio, which shows only "Bio: changed". Lines about the settings written by earlier versions list every setting that was sent, with its new value only |

**What the log keeps, and for how long.** Lines are kept for as long as the instance exists: nothing removes them, and there is no control to clear them. A line names the account it was about by its email address, and deleting that account leaves the line as it is. The administrator's name is looked up each time the tab opens, so if their own account is deleted later, their lines stay and show **Deleted account** instead. **What a line stores about an account change.** The email address, display name and avatar address before and after, and whether Global Assets and template editing were granted or taken away. For a bio it stores only that the bio changed: none of the old or new text is kept, so nothing a person wrote about themselves stays in the log. Lines written by earlier versions, CozyVTT's included, still hold the bio text they stored; they are not rewritten. The log is part of every backup.

### Campaign Roles

Within a campaign you have one of three roles. Whoever creates a campaign is its Dungeon Master (DM), and everyone the DM invites joins as a player:

| Role | What they can do |
|------|-----------------|
| **DM** | Everything: maps, tokens, fog and lighting, the initiative order, inviting and removing members |
| **Player** | Move the tokens they control, roll dice, chat and whisper, draw on the map while the DM allows it, keep notes, and read and edit their own characters. They can leave the campaign with **Leave campaign**, in the **Campaign info** window under **⋯** ([Leaving a campaign](PLAYER_GUIDE.md#leaving-a-campaign)) |
| **Spectator** | Watch the map, follow and write in the log, whispers included, and ping the map; they keep private notes and dice macros of their own, but cannot roll dice or initiative, move or edit tokens, draw on the map, or edit a character sheet, even their own, while they are a spectator. They can still add one of their characters to the campaign's roster, take one out of it, or delete one of their own characters, and leave the campaign as a player can. The DM makes someone a spectator, or a player again, under **Members** in **Campaign settings** ([Changing a member's role](GM_GUIDE.md#changing-a-members-role)) |

---

## The Dashboard

After logging in, the **Dashboard** is your home base. From here you can see everything happening across your campaigns at a glance.

*Screenshot pending — Full dashboard view.*

### What's on the Dashboard

**Pending invitations.** If a DM has invited you to a campaign, it is listed here. **View** opens the invitation. You can accept (and choose which of your characters to bring), which opens the campaign, or decline. With no character to bring, **Accept and create character** takes you straight to a new one for it. While you have no campaign and no invitation, the page shows the display name to give your DM.

*Screenshot pending — Pending invitation.*

**Your campaigns.** A list of your campaigns. The one played last stands at the top as a large card: press **Open** on it. The others are rows: click one to open it. Each shows the campaign's name, a symbol for your role, the DM where that is somebody else, the current session status, the game system and when it was last played. **Import campaign** is in the **...** menu beside **Create campaign**.

**Practice campaign.** A ready campaign of your own to learn the table with. It has a row of its own until you have opened it once. After that it is in the **...** menu beside **Create campaign**. It has three scenes: a courtyard to start in, a hex map, and a practice yard with sheets and foes to try the newer rules. A note in its **Notes** tab says what to try where. **Reset campaign** in its **Campaign settings** puts everything back, and adds a scene that is missing.

*Screenshot pending — Campaign list with session status.*

**Campaigns you have left.** Shown only if you left a campaign, or a DM removed you from one, in which you kept personal notes or saved rolls. Clicking a campaign shows each note and your saved rolls, and **Download** in the window it opens saves them all as one Markdown file. They cannot be changed here. If the campaign is deleted, they are deleted with it.

**Your playlists.** Playlists of your own audio and the global library's that belong to you, not to one campaign. Make, edit and delete them here (**New playlist from your audio**, **⋯** on a row). They play from the **Music** panel of every campaign you run as DM (see [Music](GM_GUIDE.md#music)). There is no preview here.

**Your characters** lists two of your characters, and **All characters** opens the page with all of them. Under **Files and sheets**, **Asset library**, **Documents** and **Character templates** each open their page.

The foot of the page links the **Player guide** and the **DM guide**, and **About**. At a campaign's table your guide is in **⋯**.

**For administrators.** The shield at the top opens the Admin Panel. While accounts wait for approval it shows their number, and so does the **Users** tab there.

### Creating a New Campaign

Click **Create campaign** on the dashboard to open the campaign creation form. An administrator can keep this to administrators with **Who can create campaigns** under **Administration › Settings**. Then the dashboard has no such button and says **Ask your DM for an invitation.** The practice campaign stays open to everyone.

*GIF pending — Creating a new campaign.*

Fill in:
- **Campaign name** — Required. Keep it evocative!
- **Description** — Optional, but players will see this when they're invited
- **Game system** — What ruleset you'll be playing under. It starts as **Flexible (No System)**: choose 5E for the rules automation

Click **Create campaign** and it appears under **Your campaigns**. Open it there. You are its DM.

---

## Campaign Management

### Campaign Page Overview

The campaign page is your command center during play. On a computer, or a tablet held sideways, the map fills the page, with the tabs and tools as cards over it (on a phone it has a layout of its own; see [The campaign page on a phone or tablet](#the-campaign-page-on-a-phone-or-tablet)):

*Screenshot pending — Full campaign page layout with labeled panels.*

- **The tabs, on the left.** **Sheet** (your character, in a 5E campaign), **Party** (the members and their characters), **Initiative**, **Dice** (dice rolls and messages), **Notes**, **Handouts** and **Library**. The DM also has **Scenes** and **Session** (session controls). The DM's **Library** has **Tokens**, **Creatures**, **Spells**, **Items**, **Options** and **Tables** (random tables), a player's **Spells** and **Options**. A tab opens its panel beside the tabs. A badge on the Dice tab shows unread messages while the log is not on screen
- **The map.** The battle map where tokens live and adventures happen
- **The rail, on the map's right edge.** The map's tools, the grid and the zoom (see [Moving Around the Map](#moving-around-the-map))

Press the open tab again, or **Fold panel** at the top of the panel, to fold the panel away and give the map more room. The panel starts folded in a window under 1,280 pixels wide and open from there. Whether it is open and your last-used tab are remembered per browser. The top bar has the way back to the **Dashboard**, the campaign's name, the session's state, and the time of day with the weather's symbol. On the right are **Music**, for the DM **View**, **Keyboard shortcuts**, for the DM **Campaign settings**, and **⋯**. While no session runs, the DM sees **Start session** in place of the state. A connection status shows only while the page is not connected.

**Narrow windows.** In a window narrower than 1,024 pixels, such as a phone, a tablet held upright, or a laptop with two windows side by side, the page keeps its top bar and map and moves the tabs into a dock, described in the next section.

**Tablets held sideways.** On a tablet in landscape, 1,024 pixels wide or more, the table opens as on a computer and works by touch: slide a token with your finger, tap a token to open its sheet, stat block or details, press and hold a token, a door, a character or a combatant for its menu, and pinch to zoom (see [On a touch screen](PLAYER_GUIDE.md#on-a-touch-screen)). The page is as tall as the browser shows it, so on a phone or a tablet its bottom stays above the browser's toolbar.

### The campaign page on a phone or tablet

On a phone, on a tablet held upright and in a browser window narrower than 1,024 pixels, the map fills the screen under the top bar, with the map's rail on its right and the tabs in a dock along the bottom (for the DM on a phone, **Scenes** and **Library** move to **⋯**, while a tablet shows every tab). Nothing is left out: every tab, tool and window of the wide layout is one or two taps away. The layout starts below 64 times the browser's text size, which is 1,024 pixels at the usual 16. Every control on the map and in the panels is at least 44 by 44 pixels.

*Screenshot pending — The campaign page on a phone, with the Dice panel open.*

**The dock.** It is folded to its tab row until you use it. Tap a tab and its panel rises as a sheet over the map. Tap the tab again, or **Fold panel** at the top of the sheet (an arrow down on a tablet, an X on a phone), to fold it. Drag the bar at the top of the sheet to resize it: on a tablet it snaps to folded, 40 % of the screen or tall, on a phone to folded, its lower height or right up under the top bar. A tap on the bar switches between the two heights. The map keeps its zoom and place underneath. A phone's rail goes away while the sheet leaves no room for it. Each device remembers the dock as you left it.

**The top bar on a tablet.** It is the wide layout's. The DM has **Music**, **View**, **Campaign settings**, **AI writing help** where the server offers it, and **⋯**. A player has **Music** and **⋯**. **Keyboard shortcuts** is in **⋯**, where a mouse or trackpad is connected. The dock's tab row has every tab, the rail has every cell, and a token's menu opens beside it.

**The top bar on a phone.** It is slimmer: the session's state is a dot, and **⋯** rises as a sheet. For the DM, **View** stays in the bar, and **AI writing help** where the server offers it. In **⋯** are, from the top:

- for the DM, the **Scenes** and **Library** tabs as tiles (**Scenes**, **Tokens**, **Creatures**, **Spells**, **Items**, **Options**, **Tables**, with saved tokens under **Tokens › Saved tokens**), then **Mapmaker** where it is offered, **Music** and **Campaign settings**
- for everyone else, **Music** and **Members and colour**, where you change your own color (the owner of a campaign that somebody else runs has **Owner settings** in its place)
- **Keyboard shortcuts** where a mouse or trackpad is connected, **Tour**, **DM guide** or **Player guide**, **Display on this device**, **Campaign info** and **Profile**
- **Leave campaign**, for a player or spectator who does not own the campaign

**The rail on a phone.** From the top it has **Hide tools**, **Measure**, **Spell area**, **Ping**, **Draw**, **Laser pointer** and **Select tokens**, for the DM **Active effects** and **DM tools**, then **Grid** and **Fit map**. Pinch to zoom. Where the map is too short for one column it splits into two. **Draw** and **Mapmaker** open their tools in a card across the foot of the map, above the dock. Menus rise from the bottom of the screen: press and hold a token, a door, a character in the roster or a combatant. The browser's **Back** closes a window opened over the map, and a character editor with changes not yet saved asks "Discard changes?" first.

**Preparing a map.** A DM preparing a map the table is not on sees a banner across the top of the map naming the map on their screen and the one the table is on, with **What reaches the table?**, **Back to the table** and **Bring everyone here** (on a phone upright the two buttons share a row of their own; on its side they read **Back** and **Bring everyone**). The phone's **Back** goes back to the table. Players see nothing of it (see [Preparing a map while the table plays](GM_GUIDE.md#preparing-a-map-while-the-table-plays) in the DM Guide).

**A phone on its side.** It has no room for a dock, so the tabs move into the top bar and a tab opens its panel on the left, as on a computer. The rail goes to two columns.

**Turning a tablet.** Turning it between upright and sideways switches between the dock and the tab column without losing anything: a message you were typing, a token you were carrying, the zoom, what **View** shows and any window you had open stay as they were.

**A narrow browser window on a computer.** The compact layout works with the mouse and the keyboard: click where you would tap, and the keys work as on the wide page; **Esc** also closes the open sheet. Make the window 1,024 pixels wide or more for the wide layout.

**A notch or a home indicator.** The page keeps clear of them, upright and on its side. The on-screen keyboard never covers what you type: on Android the page makes room for it, and on an iPhone an open sheet, such as the chat, rises to stand on it.

<!-- The heading below was "Adding CozyVTT to your home screen": this keeps links made to it working. -->
<a id="adding-cozyvtt-to-your-home-screen"></a>

### Adding Mistwarden to your home screen

Mistwarden can sit on a phone's or a tablet's home screen like an app: it opens full screen, without the browser's address bar, at your dashboard. It is the same Mistwarden, from your server; nothing is installed or kept offline.

**The option is in your browser's own menu, not inside Mistwarden.** Mistwarden has no button for it, because each browser adds a site to the home screen in its own way.

**On an iPhone or an iPad, in Safari:**

1. Open your Mistwarden in Safari and sign in.
2. Tap **Share** (the square with an arrow pointing up), at the foot of the screen on an iPhone or at the top on an iPad.
3. Scroll down the list that opens and tap **Add to Home Screen**. If it is not there, tap **Edit Actions…** at the very end of the list and add it.
4. Tap **Add**.

You should see the Mistwarden icon on your home screen. Tapping it opens your dashboard full screen.

**On an iPhone or an iPad, in Chrome:**

1. Open your Mistwarden in Chrome and sign in.
2. Tap **Share** in the address bar (the square with an arrow pointing up).
3. Tap **Add to Home Screen**, then **Add**.

**On Android, in Chrome:**

1. Open your Mistwarden in Chrome and sign in.
2. Tap **⋮** (top right), then **Install app** or **Add to Home screen**.
3. Tap **Install** or **Add**.

You should see the Mistwarden icon on your home screen or in your app list.

**Full screen on Android needs `https://`.** Chrome installs Mistwarden as an app, opening full screen, only from an address that starts with `https://`. Over plain `http://` it offers **Add to Home screen** in place of **Install app**, and the icon then opens Mistwarden in an ordinary browser tab with the address bar showing. To get the full-screen app, serve Mistwarden over HTTPS, as [SSL/TLS with Let's Encrypt](DEPLOYMENT.md#ssltls-with-lets-encrypt) in the deployment guide describes, or through a tunnel that gives it an `https://` address.

Other browsers have the same option in their own menu, often named **Add to Home screen** or **Install**.

---

### Adding Maps

Maps are the battlegrounds, taverns, and dungeons your players will explore. Before a session, upload your map images to the **Asset library** (see [The Asset Library](#the-asset-library)), then add them to your campaign, or draw a map in Mistwarden.

As the DM, open the **Scenes** tab (on a phone, **⋯ › Scenes**). The panel opens beside the tab column on a wide screen, and as a sheet on a tablet or phone. It has three tabs: **Scenes**, **Tokens** (the tokens of the scene on your screen) and **Templates**.

*Screenshot pending — Scenes panel.*

From here you can:
- Make a scene: press **+** beside the search, then **New scene**. **Use a picture** takes a map picture from your asset library, or one you add there with **Upload**, which goes to your **Personal** library unless you choose **Campaign** (see [Adding Maps to Your Campaign](GM_GUIDE.md#adding-maps-to-your-campaign)). **Draw a map** starts a blank map of the size and color you choose (see [Drawing a map](GM_GUIDE.md#drawing-a-map))
- Bring in a map from a mapping tool with its walls and lights: **+ › Import map file (.uvtt)**
- Start from a scene template you saved: **Use** beside it on the **Templates** tab (see [Scene templates](GM_GUIDE.md#scene-templates))
- **Show to players**, on a scene's row and in its **⋯** menu, moves all players to that scene at once. Where the table's scene has tokens, it first asks which of them come along. A new scene is on no player's screen until you press it, your first one included
- **Open to prepare**, in the **⋯** menu or by clicking the scene, opens a scene on your own screen only, while the table stays where it is (see [Preparing a map while the table plays](GM_GUIDE.md#preparing-a-map-while-the-table-plays))
- More in a scene's **⋯** menu: **Pin**, **Move to folder**, **Duplicate**, **Save as template**, **Edit**, **Export as .uvtt file** and **Delete**. The scene the players are on cannot be deleted

*GIF pending — Switching the active map mid-session.*

### Managing Campaign Settings

Click **Campaign settings** (the gear icon) in the top bar (on a phone, in **⋯**). The **Campaign** tab has the campaign's name, description, members and other properties. The **Rules** tab has the rules of your table, with a search field at its top. Among them are **Players may draw**, which lets players draw on the map and is on until you turn it off (see [Drawing on the map](GM_GUIDE.md#drawing-on-the-map)), and **Creature size from stat block** (see [Creature size](GM_GUIDE.md#creature-size)). [Campaign Settings](GM_GUIDE.md#campaign-settings) in the DM Guide goes through them.

### Managing Your Roster

Players join your campaign through an invitation link or by accepting an invitation. Once they're in, they appear in the campaign roster in the **Party** tab. You can see all current members and their characters, with the hit points of each (see [The Campaign Roster](GM_GUIDE.md#the-campaign-roster)).

To invite someone, click **Invite player** in the **Party** tab, or under **Members** in **Campaign settings**:
- **Invitation link.** Make a link and send it to your players, or show them its QR code. Somebody without an account can create one through it, unless the administrator switched that off. The window says which. See [The invitation link](GM_GUIDE.md#the-invitation-link)
- **By name.** Type at least 2 letters of their display name in **Search by display name**, or the whole name if it is one letter long, pick them from the people who match and press **Invite**. This finds only people who have an account. They see a pending invitation on their dashboard. See [By name](GM_GUIDE.md#by-name)
- **Create an account**, for administrators alone: make the player's account from here, then pick them in the list

**Handing the campaign to someone else.** A campaign has one DM, and that seat
can be passed to another member — useful when you are handing off to a co-DM or
stepping back from a game that carries on without you. It does not change who
*owns* the campaign, so if you created it you can still delete it and can take
the seat back later. See
[Handing the game to someone else](GM_GUIDE.md#handing-the-game-to-someone-else).

---

### Tokens

Tokens represent characters, monsters, NPCs, and objects on the map.

**Placing tokens.** Open the **Token Manager** (**Library › Tokens › Manager**) to add tokens with **New token** and manage the ones on the map. DMs can also place creatures directly from **Library › Creatures** (see [DM Guide](GM_GUIDE.md#the-creature-library)).

*Screenshot pending — Token Manager panel.*

Each token has:
- **Token name** — Displayed under the token. Each device chooses whether always, on hover or tap, or never, under **⋯ › Display on this device**
- **Token image** — A token picture from your asset library, or none for a symbol or a letter
- **Token type** — **Player**, **NPC** (any creature that is not a player character) or **Object**
- **Hit points** — Players see them only for their own token, or once the DM turns on **HP bar for players**
- **Size** — How many grid squares the token occupies (1×1 to begin with)
- **Display mode** — **Round** (the picture cut to a circle with a ring), **Top-down** (overhead art) or **Full art** (the full rectangular picture)
- **Disposition** — **Hostile** (red), **Friendly** (green) or **Indifferent** (amber). It sets the color of a creature's ring
- **Conditions** — Symbols on the token's edge for status effects, red for harmful, green for helpful and grey for neither, with a number from two of a kind up. Hover any token to read its conditions in full
- **Spirit layer** — A token moved there is seen only by players on the spirit layer. The choice shows once the campaign uses the spirit layer
- **Darkvision** — How far it sees without light, in grid squares
- **Hide from Players** and **Obscure Identity** — A hidden token is not sent to players at all. An obscured one shows only as a question mark in a grey ring
- **Stat block** — An NPC can carry one with AC, HP, speed, attacks and abilities

**Tokens without a picture.** Tokens without an assigned image display a symbol, from a creature's type or a character's class, or else the first letter of their name, on a dark disc with a colored ring. Player tokens have a blue ring. For creatures the color reflects the disposition, and objects are grey.

**Moving tokens.** Press the mouse button on a token, move the pointer to where it should go with the button held, and let go over that square to put it down. A click without moving selects the token and opens it: for the DM a creature's stat block or a character's sheet, for a player their own character's sheet, and otherwise its card. On a phone a small head shows first. While you carry it, right-click, press **Esc**, or move the pointer off the map, to put the token back where it was. Everyone who can see the token sees it move. The DM can move tokens at any time. Players cannot while the session is paused or has ended.

**Selecting and the keyboard.** Clicking a token also selects it, marked with a ring in the theme's accent colour, and the keyboard then acts on it: the arrow keys move it a square (five with **Shift**), **,** and **.** step to the previous or next token you can act on, and **Enter** opens its menu. Press **?** on the map for every key, or see [Keyboard Shortcuts](PLAYER_GUIDE.md#keyboard-shortcuts).

**Turning tokens.** Right-click a token, open **Rotate** and choose **Rotate Left** or **Rotate Right** to turn it 45 degrees, to show which way it faces, or select it and press **[** or **]**. The DM can turn any token at any time, and set an exact angle in the token's editor (**Edit** in its menu); a player can turn the tokens they control whenever they can move them, which is at any time except while the session is paused or has ended.

*GIF pending — Picking up a token and putting it down across the map.*

---

## Character Management

### Your Character Library

The **My characters** page (**All characters** under **Your characters** on the dashboard) shows all the characters you own across every campaign and game system, grouped by campaign.

*Screenshot pending — My characters page.*

From here you can:
- Make a new character with **Create character**
- Click a character to read its sheet. A 5E character opens on a page of its own, where you can also play it, and the others in a window. **Edit** is on the sheet when you want to change something (on a 5E sheet, in its **⋯** menu)
- From a character's **⋯** menu: **Edit** directly, skipping the reading step, **Duplicate** it (great for variants or backup sheets), **Assign to campaign** (**Change campaign** once it is in one), which is also where you unassign it if they've hung up their boots, **Print** a 5E sheet, **Export as JSON** (for backups or sharing), or **Delete character** (with a confirmation prompt)
- Bring in a character from a JSON file with **Import** at the top

One account can have up to 1,000 characters, copies included. Past that, creating, copying or importing another says so; deleting one you no longer need makes room. A copy's name is the original's with " (Copy)" added, shortened if needed so the whole name stays within 200 characters.

### Creating a Character

Click **Create character**. A window asks how you want to start. **Guided** builds a 5E character step by step, a new one or one you have on paper, at any level. **Blank sheet** is an empty sheet for any system.

For a blank sheet:

1. Choose **Blank sheet** and press **Let's go**.
2. Give the character a name.
3. Choose the **Campaign**, or leave it unassigned for later. A campaign decides the game system.
4. Without a campaign, choose the **Game system**. It determines which sheet you fill out.
5. Press **Create character**. The new character's sheet opens. Choose **Edit** on it, in the **⋯** menu of a 5E sheet, to fill it in.

*Screenshot pending — New character dialog with game system selector.*

For **Guided**, **Books from** sets which campaign's books the steps offer, and **Add to this campaign** whether the character joins it. The last step ends with **Create character** too. **Create as it is** ends it early with what you have chosen so far: the rest is then filled in with **Edit**, as the steps do not come back.

Until then your choices are kept on the device you build on, so a reload or a closed tab loses nothing. If you close the steps, **Save as draft** in the question that follows leaves them there. **Create character** then offers **Continue where you left off**, or **Start over**, which deletes the draft. There is one draft for each campaign. A picture is not in it, and another device does not see it. If the connection failed as you pressed **Create character**, the draft stays and says that the character may have been created already: look in your characters first.

### The Character Editor

The Character Editor is where you fill in every detail about your character — stats, skills, equipment, backstory, the works. What you see here depends on your game system. On a screen less than 640 pixels wide, or less than 500 pixels tall such as a phone turned sideways, a sheet and its editor take the whole screen.

*Screenshot pending — Character editor with 5E sheet open.*

Click **Save** to save your progress. A timestamp in the header shows when your character was last saved. If you try to leave with changes you haven't saved, you'll be asked to confirm first — that covers the back arrow and closing or reloading the browser tab. After a save, leaving is silent. Anything you type while a save is still going through stays in the editor, which then stays open with it, counted as unsaved, until you press **Save** again.

**If a save is refused for length.** When a box is too long or a list has too many entries, a message starting "Not saved." names the first five boxes at fault and what is wrong with each, such as `backstory: Can be at most 100,000 characters`, and says how many more there are. Nothing you typed is lost; the editor stays open. Shorten or remove what the message names, then press **Save** again. A sheet saved before a limit existed still opens as it was; the limit is checked the next time you save. This works the same in the editor that opens over a character sheet on the My characters page or at the table.

**The 5E editor checks a sheet before saving it.** If **Race** (**Species** in a campaign of the 2024 rules) or **Class** is empty, maximum hit points or **Armor Class** is below 1, an attack, item or spell you typed in has no name, a hit die has no class, or the spell save DC or passive Perception would be below 1, nothing is saved. A red box at the top of the editor lists what to fix, the editor opens the section the first one is in, and a note under each box says what is wrong; it goes as soon as you change that box. The boxes also stop at what a sheet stores when you leave them: **Armor Class** and maximum hit points at 1, a custom skill's **Other bonus** at -30 to +30, and the **Other bonus** of the spell save DC and of passive Perception where either would reach 1; the text boxes stop at the length a sheet stores. An attack holds at most 20 properties. A sheet stored with more than 20 spell slots of a level, or an initiative, passive Perception or spellcasting bonus outside -30 to +30, opens with that number brought within range and a note at the top of the editor naming each one, such as "level 3 spell slots (24 to 20)"; saving keeps the new values.

**The Fantasy d20 and Horror d100 editors check names before saving.** If a Fantasy d20 sheet's ancestry, heritage or class is empty, or a strike, lore, spell, ritual, item or feat has no name, or a Horror d100 sheet's profession or era is empty, one of its seven characteristics has no number, or a weapon or a piece of armor has no name, nothing is saved. A red box above the sheet lists what to fill in, and the editor opens the tab the first one is on.

**If the character changed while you were editing it.** If your DM took hit points at the table, for example, or you saved it from another window, your save is refused so that it cannot put the old values back. Nothing you typed is lost. The editor stays open and a box headed "This character has changed" lists your changes, already put onto the newest version of the character. Press **Save my changes** to save them, or **Keep editing** to go back to the editor without saving anything. If you changed something that was also changed in the newer version, it is listed under **Changed in both places** with both values; pick the one to keep for each, and **Save my changes** becomes available. This works the same in the editor that opens over a character sheet on the My characters page or at the table.

**Lists on a sheet stop at 500 entries.** On a 5E, Fantasy d20 or Horror d100 sheet that covers inventory or possessions, attacks, strikes or weapons, spells, cantrips, features, feats and the other lists, and the boxes that take a list, such as languages, senses and possessions; the traits of one Fantasy d20 strike stop at 50, a 5E sheet's **Your own skills** at 30, and the extra damage rolls of one 5E attack at 10, while a Horror d100 sheet's Firearm specialties run to 503 and its **Own Skills** to 504, so that a character converted from before 1.7.0 keeps every one it had. At 500 the button that adds one is greyed out and a note under it says the list is full; remove an entry to add another. The Cantrips box and the boxes that take a list stop taking entries at the limit. On a Fantasy d20 sheet an item bonus is from -30 to +30 and a spell rank has at most 20 slots, no more of them used than there are; the boxes correct a number outside that when you leave them, and lowering a rank's total brings its used count down with it. A sheet saved with more entries opens with all of them, and cannot be saved until the list is shortened; the message after **Save** names the list.

**If you are signed out while editing.** While a sheet has changes you haven't saved, you stay signed in, up to the 30 days a sign-in lasts at most. If you are signed out anyway, for example because your computer slept for over an hour or your password was changed on another device, your changes are not lost. Pressing **Save** shows "You've been signed out" above the sheet and keeps everything you typed. Click **Sign in in a new tab**, sign in there, come back to the editor and press **Save** again. This works the same in the editor that opens over a character sheet on the My characters page or at the table.

**A number typed over in the 5E editor has a way back.** While it differs from what the sheet works out or the library says, a button such as **Back to 16** stands under it. See [Going back to the worked-out value](PLAYER_GUIDE.md#going-back-to-the-worked-out-value-5e).

You can also click **Export** in the editor header at any time to download a JSON backup copy.

### Levelling up and printing (5E)

**Level up** in a sheet's **...** menu walks through the new level step by step: class, hit points, features, ability scores or a feat, spells and a summary. It needs a character in a campaign, and is greyed out with the reason while something is missing. **Undo level-up** takes the last one back. With **DM approves level-ups** on, the DM allows each level with **Allow level** in the sheet's **...** menu, or from **Overview** at the top of the **Party** tab.

**Print** in the same menu makes a paper sheet, a spellbook, both, or a blank sheet, on A4 or Letter. The inventory is printed in one place with empty rows, coin lines and magic item cards to write on, unless **Room to write** is off.

### Character Templates

A template is a starter sheet somebody has already filled in and shared. If you're new to a system — or your DM has prepared something for you — starting from one saves you a blank page.

Open **Character templates** from the dashboard. Every template on the instance is listed; filter by game system or search by name. Your own stand first under **Yours**, the rest under **From others**.

**Using one.** Click **Use** on any template. That creates a character that belongs entirely to you — you can rename it and change anything you like, and the original template is untouched. Whoever published it has no control over your character.

**Publishing one.** There are four ways:

- **New template** on the templates page, which starts from a blank sheet for the system you pick
- **Save as Template** in the character editor, which publishes the sheet you're looking at. The character's picture goes with it only if it is a global asset; a picture you uploaded yourself is left out, and a message says so (see the note on template images below)
- **Create & publish as template** while creating a character from a blank sheet, if you want to keep the character and share it at the same time
- **Import** on the templates page, which publishes a character JSON file as a template

Templates you publish are visible to everyone on your instance, so a template never keeps the player's name, and a Horror d100 character's DM's Notes are left out. You can edit or delete your own at any time while you have an account; if you delete your account, they stay in the library for everyone, no longer linked to you. One account can publish up to 500 templates; past that, publishing another says so, and deleting one you no longer need makes room.

**Editing one.** **Edit** in the **⋯** menu of one of your templates opens **Edit Template**, with the name and description at the top and the sheet below. **Save Details** saves the name and description and closes the dialog; the sheet's own **Save** saves the sheet, and the dialog stays open showing it. If the sheet has changes you haven't saved, closing the dialog asks first, and **Save Details** keeps it open so you can save them. The template's sheet has no token picture box, because a template's picture has to be a global asset (see the note below).

If someone else saved the template while you had it open, such as a template editor tidying it, your save is refused so that it cannot put the older version back. For the sheet, a box headed "This template has changed" lists your changes, already put onto the newest version, and works as it does for a character (see [The Character Editor](#the-character-editor)): **Save my changes** saves them, **Keep editing** goes back without saving. For **Save Details**, if the other person changed the name or description too, a message under the name says what it is now called, and pressing **Save Details** again saves yours in its place; otherwise yours is saved straight away.

**Importing from another instance.** The **Import** button accepts any character JSON — one you exported from this instance, one you wrote yourself, or one exported from a *different* Mistwarden server. That last case is the useful one: export a character from wherever you built it, bring the file to a new instance, and publish it there for that group to copy. Character exports and templates hold the same thing — a sheet plus a game system — so no conversion is involved. You'll see a preview before anything is published, and you can set the name and description at that point. A file made for a game system this instance doesn't have is refused when you choose it, with the message "This character is for a game system this Mistwarden does not have."

> **A note on template images.** A template's picture has to be a **global** asset, because everyone who can see the template needs to be able to load it — a personal asset would show as broken for everyone but you. If you don't have permission to upload global assets, pick an existing global one or leave the image blank.

> **Template editors.** Admins can grant a user **Templates**, in the **⋯** menu of the **Users** tab. It lets them tidy up or correct anyone's template. Nobody has it by default. If someone edits a template you published, that's why.

### Assigning a Character to a Campaign

A character has to belong to a campaign before it shows up in that campaign's roster. There are two ways:

- When you create it, choose the campaign in the window. The character joins the roster straight away.
- Afterwards, open a character's **⋯** menu on the My characters page, choose **Assign to campaign** (**Change campaign** for a character already in one), and pick the campaign.

You can only choose a campaign you are already a member of.

*GIF pending — Assigning a character to a campaign.*

Once assigned, that character becomes available as a token in the campaign, and the DM can see them in the campaign roster.

---

### Character Sheets by Game System

Mistwarden includes sheets for several popular game systems. Here's a quick overview of what each one covers:

Every box on a sheet has a length limit, far above what a sheet needs: a character's name can be up to 200 characters, notes, descriptions, backstories and features up to 100,000, the 5E proficiency boxes up to 2,000, a few short 5E boxes (a skill of your own's name, a further damage line, a hit die, a weapon property) up to 40 to 60, and any other box up to 1,000.

#### 5E (SRD 5.1)

Covers all the 5E essentials:

- Ability scores and modifiers
- Skills with proficiency tracking
- Hit points, armor class, and saving throws
- Skill and saving throw bonuses worked out from your scores, with an **Other** box beside each for anything else that adds to it
- Initiative, passive Perception, spell save DC and spell attack worked out for you, each with an **Other bonus** box that takes -30 to +30
- An **Advantage on initiative** box, for a character whose initiative rolls two d20s and keeps the higher ([Rolling Your Own Initiative](PLAYER_GUIDE.md#rolling-your-own-initiative))
- Spells, spell slots (up to 20 of each level), and spellcasting stats
- Equipment, weapons, and inventory
- Features, traits, and background info

*Screenshot pending — 5E character sheet.*

#### Fantasy d20 (ORC)

The action-economy tactician's dream:

- Attributes (STR, DEX, CON, INT, WIS, CHA) with ancestry, class, and item bonuses
- Skills with trained/expert/master/legendary proficiencies
- Class features, feats, and focus points: the pool holds 1 point with your first focus spell, up to 3 as you set it, and the points left stay within it
- Spells and spell slots, with the spell attack and spell DC worked out from one **Spellcasting proficiency** and each its own item bonus
- Class DC worked out from the **Key Attribute** your class names and its proficiency. A new sheet has none chosen: its Class DC reads 10, the proficiency is greyed out, and nothing is saved for it until you choose one
- Inventory with bulk tracking: ten light items make 1 Bulk, and you are encumbered only above 5 + Strength
- Ancestry, background, and heritage

*Screenshot pending — Fantasy d20 character sheet.*

#### Horror d100

For when the vibes turn from cozy to eldritch. The sheet follows the open d100 rules: its characteristics, what it works out from them, its skills and its terms are theirs, in Mistwarden's own words. It has five tabs:

- **Overview.**
  - Characteristics: STR, CON, SIZ, INT, POW, DEX and CHA, and EDU, which is optional (untick **Use EDU** in the editor to leave it out). Under each is the roll it gives at five times its value: Effort for STR, Stamina for CON, Idea for INT, Luck for POW, Agility for DEX, Charm for CHA and Knowledge for EDU. SIZ gives none.
  - Sanity: current, starting and maximum. Maximum Sanity is 100 less **Knowledge (Blasphemous Lore)**, and never above 99; when that skill rises, current Sanity comes down to the new maximum. The bar, and the word beside it (Stable, Shaken, Fragile or Breaking), show how much of the Sanity the character started with is left.
  - Derived attributes, worked out for you: maximum hit points (CON plus SIZ, halved and rounded up), the major wound level (half of that, rounded up), maximum power points (equal to POW), the damage modifier (from STR plus SIZ) and the experience bonus (half INT, rounded up). Changing a characteristic moves them, and keeps the damage you have taken and the power points you have spent.
  - Current hit points, which can go below 0, current power points, and MOV, which starts at 10 and is yours to change.
  - Four conditions to tick: Major Wound, Dying, Unconscious and Temporary Insanity.
- **Skills.** The rules' skills in their six categories (Combat, Communication, Manipulation, Mental, Perception and Physical), each with its base chance beside your value. A value can be anything from 0 up, below the base chance too. Each skill has an experience check to tick, except Status and Knowledge (Blasphemous Lore), which experience does not raise, and a notes button that opens a line for notes. Skills that come in specialties, such as Firearm, Knowledge, Language, Melee Weapon, Drive, Repair and Science, are added with the one add control under their category: choose the skill in its list and press **Add**. Firearm, Knowledge, Melee Weapon and Science list the rules' choices at their base chances (Firearm (Shotgun), 30%; Knowledge (Occult), 5%; Melee Weapon (Sword), 15%; Science (Physics), 1%) and **Other**, which adds one for you to name; the rest add a row to name. Perception has no such skills, so it has no add control. **Own Skills**, at the bottom, takes any skill the list lacks. Each added row has a name box and a remove button. Dodge starts at twice DEX, Gaming at INT plus POW and Language (Own) at five times INT (or EDU if higher); when you change one of those characteristics, the skill moves by the same amount as its base chance, so the points you put in stay.
- **Combat.** Weapons and armor. A weapon rolls at the sheet's value for the **Skill** it names, such as **Brawl** or Firearm (Handgun), or at its own **Value** where the sheet has no such skill, and **Add Weapon** starts one as a fist: Brawl, `1D3+dm`, range Short. On a phone each weapon is a card of its own, with its figures under their names. In a weapon's damage, `+dm` rolls your damage modifier (`+DB`, as older sheets wrote it, does too). Each weapon has a line for notes. Each piece of armor has a name, an armor value and notes.
- **Possessions.** Wealth (a level such as Average or Affluent, cash, assets and notes), possessions, one to a line, and contacts.
- **Story.** Notes with titles of your own: **Add Note** adds one, and each can be renamed, moved up or down, and removed. Below them are distinctive features and spells, one to a line, and appearance.

The read-only sheet shows the same things, and at the table a click on a characteristic, a skill or a weapon rolls it.

**DM's Notes**, on the Story tab, are for the DM alone: only the DM of the character's campaign can see or change them, so the character's player and the rest of the table never see them. They stay with the campaign: moving the character into another campaign, bringing it into one when you accept an invitation, or copying it, leaves them behind.

**Characters made before version 1.7.0.** Such a character was converted when your instance was upgraded, when the sheet was rebuilt on the open d100 rules. Each characteristic was divided by 5, with APP becoming CHA; hit points and power points were worked out again, keeping the damage taken and the points spent; maximum Sanity was worked out from Knowledge (Blasphemous Lore), and current Sanity came down to it where it was higher; every skill the rebuilt sheet lists kept its value under the skill it became (Locksmith under Fine Manipulation, Psychology under Insight, Natural World under Knowledge (Natural History)); Art/Craft, Charm, Intimidate and Survival went under **Own Skills** where you had used them (a value other than the starting one, a specialisation, a note or a tick) and otherwise left the sheet; the Luck score became the Luck roll at five times POW; MOV became 10; and each filled box of the old Backstory tab became a note on the Story tab, as did the character's talents, its long-term insanity tick and the notes under Luck. Nothing was thrown away: at the bottom of the Story tab, **Original values** lists what the character held before, every old skill value and the old Sanity numbers among them. It is shown to the character's owner and the campaign's DM, and cannot be changed. A value the rebuilt sheet had no place for, such as a specialisation typed on a skill that takes none, is listed there under **Kept as written**, exactly as it was typed; copy it to where it belongs, for example into a note on the Story tab. Most characters have nothing under that heading, and then it is not shown. Check the character over, and set any value you want different.

*Screenshot pending — Horror d100 character sheet.*

#### Flexible System

Running a homebrew game or a system that doesn't have a dedicated sheet? The **Flexible** sheet is a customizable, free-form character sheet where you define your own fields and sections. Perfect for rules-light games, narrative systems, or anything in between.

A Flexible sheet can hold up to 100 sections. A stats section holds up to 200 stats, a list or a table up to 1,000 rows, a table up to 50 columns, and a text section up to 100,000 characters.

To put the sections, or the entries of a list, in another order, drag them up or down. With a mouse you can take hold of one anywhere but in a text box; on a phone or a tablet, take hold of the grip, the six dots at its left, so that a swipe anywhere else scrolls the sheet.

*Screenshot pending — Flexible character sheet.*

#### Unsupported system

Mistwarden once held the start of a sheet for a fourth game system. It never offered that system in its lists, but a script could make campaigns, characters, templates and creatures for it. The upgrade to 1.7.0 keeps every one of them and gives each no game system:

- A character or template shows **Flexible** where its system is named, and opens as a Flexible sheet with no sections. What it held is still stored with it: saving the sheet keeps it, and for a character it is in the file **Export** writes.
- A campaign plays as any campaign with no system: it takes Flexible characters, and its creatures, rolls and initiative are those of a campaign with none.
- A creature stays in the Creature Library with no system.

Importing a campaign archive that names that system makes a campaign with no system and says so in the import window. A character file that names it is imported the same way: the window says *This file's game system is no longer supported, so the character is imported with none, as a Flexible sheet.*, and what the file held is stored with the character.

**Unsupported system** is what the app shows wherever it names a game system it does not know. The sheet of such a character opens as a Flexible sheet that you can read but not change, under the line *This character was made for a game system Mistwarden no longer supports. Its data is kept. You can export or delete it.* A template's opens the same way, under the line *This template was made for a game system Mistwarden no longer supports. Its data is kept. You can delete it.* Since 1.7.0 the server neither stores nor sends such a system, so you should meet neither unless a page was left open across an upgrade; reload it.

---

## The Asset Library

The Asset Library is where all your campaign media lives — maps, token images, ambient audio, and avatar images.

*Screenshot pending — Asset Library grid view.*

### Asset Types

| Type | What it's for | Files it takes |
|------|--------------|----------------|
| **Map** | Battle maps, dungeon layouts, world maps | PNG, JPEG or WebP |
| **Token** | Character portraits, monster icons, object images | PNG, JPEG, WebP or GIF |
| **Audio** | Ambient soundscapes, background music | MP3, Ogg or WAV |
| **Avatar** | Your personal profile picture | PNG, JPEG or WebP |

A PNG that is animated is refused for now, for every kind of picture.

A map drawn in Mistwarden keeps its picture in the campaign's library too, named **Drawn map** and tagged `mistwarden-drawn-map`, one for each drawn map: each save writes over it, and no earlier version is kept (see [Drawing a map](GM_GUIDE.md#drawing-a-map)).

A map, token or avatar picture can be at most 16,384 pixels wide and 16,384 pixels tall (a WebP at most 16,383, the most the format allows). An animated GIF or WebP also has limits, because every player's browser unpacks every frame of it:

| Limit for an animated picture | Map | Token or avatar |
|------|-----|-----------------|
| Frames | 1,000 | 1,000 |
| Pixels across all its frames (width × height × frames) | 200 million | 50 million |

For example, a token animation of 1,000 × 1,000 pixels can have up to 50 frames. A picture over a limit is refused, and the upload window says which limit and by how much; make it smaller, or give it fewer frames, in an image editor and upload it again. Pictures uploaded before these limits came in are kept as they are.

An Ogg sound file is taken whatever it was recorded in, Opus included. An Ogg file in FLAC or Speex uploaded before version 1.5.2 may not play; upload it again.

Rulebooks and handouts are not here. They have their own **Documents** section, described below, so a PDF never sits among your map thumbnails.

### Uploading Assets

Click **Upload asset** to add a new asset. You'll choose:
- The file to upload
- A name for the asset, up to 200 characters (the file's own name is filled in for you)
- An optional description, up to 1,000 characters
- The **Scope**, which is where this asset lives:
  - **Personal** — Only you can see and use it
  - **Campaign** — Belongs to a specific campaign: one you run, or, for a token picture, one you play in. Its DM sees all of it. Players and spectators do not find the token pictures and sounds of others in their asset library or when they pick a picture, since the names would tell them what is to come. They still see the tokens on the map and hear what plays. A map picture's players and spectators see it only while a table they sit at is on a map using it, or in a document shared with the campaign, and it leaves their library when the table moves on, so a map the DM is preparing stays a surprise. A player who put such a picture in their own notes, or chose it as a character's picture, may stop seeing it there once the table leaves that map, and a browser that has shown it before can go on showing it from its cache
  - **Global** — Available platform-wide (administrators, and users an administrator gave **Global assets**)
- Optional tags for easy filtering later: up to 50, each up to 50 characters

*GIF pending — Uploading a new map asset.*

### Importing a ZIP of pictures

Click **Import ZIP** beside **Upload asset** to add a whole collection at once, such as a folder of token pictures downloaded as a ZIP. Every picture becomes an asset of its own, named after its file (underscores read as spaces) and tagged with the folders it sits in: `Beasts/Horses/brown_horse.png` becomes "brown horse", tagged Beasts and Horses, so searching for *Horses* finds it here and in the token picker. You choose:
- **Tokens** or **Maps**
- Where they go: **Personal**, **Campaign** (a campaign you run as its DM) or **Global** (administrators, and users an administrator gave **Global assets**)
- **Extra tags** given to every picture
- **Leave out the shared top folder** (on at first): when every picture sits in one folder, usually the downloaded folder's own name, that folder does not become a tag
- **Import duplicates too** (off at first): a picture whose name and tags an asset of that kind already has in that library is skipped otherwise

Each picture is held to the same limits as an upload of its kind and stored written afresh, without anything else the file carried. Files that are not pictures, links, and entries whose path would leave the archive are skipped and listed with the reason; hidden files and macOS's `__MACOSX` folder are passed over. A ZIP may be up to 500 MB and 5,000 entries on a standard install (your admin can change this). The bar shows the upload and then the import; once it is done you see how many pictures were imported, which were already there and which were skipped. You can import one ZIP at a time.

### Finding Assets

Use the search field to find assets across your whole library, by part of a name or by a whole tag. Filter by scope (Global, Personal, Campaign), type (Maps, Tokens, Audio, Avatars), and sort by date, name or size; the sort covers the whole library too. The library shows 24 assets at a time; once there are more, **Previous** and **Next** under the grid move between pages. The **Tags** filter lists the tags on the page on screen: choose one to show only the assets on that page with that tag. You see and search the tags of global assets, of your own uploads and of the assets in campaigns you run as DM; on anything else in a campaign you play in, no tags are shown.

If you run no campaign (the practice campaign does not count), the pictures of creatures are not listed: those the creature library uses, global tokens with the name of one of its creatures (not of one that belongs to a campaign you are not in), and tokens tagged `creature`. An administrator can add that tag to every picture of a ZIP with **Extra tags**.

### Viewing and Managing Assets

Click any asset to open its details on the right, with its preview, description and tags. Tags cannot be changed after the upload. The panel also has **Download**, **Move to**, which moves the asset to another library, and a button to delete it. You may move or delete:

- an asset in your **Personal** library
- any asset in the library of a campaign you run as its DM
- an asset you uploaded to a campaign you play in, while you are still in it and nothing uses it but your own characters, the tokens you control and your own documents. Otherwise it is refused, and the DM can do it
- a **Global** asset you uploaded, while you still have **Global assets**
- any asset at all, as an administrator

Just after an upgrade from a version before 1.6.0, deleting or moving an asset in a campaign you play in first checks up to 100 older documents of its other members for the pictures they show. While some are left unchecked, it is refused with a message saying so: try again later. If the file of such a document is missing or cannot be read, only the campaign's DM can delete or move the asset.

Only the person who uploaded an asset can move it to **Personal**, which is their own library. An avatar always stays in your personal library. On a token picture, **Adjust framing** sets how the round token is cut, and **Picture in the card** sets the cut of the banner at the top of its card (see [Changing a Token's Image](GM_GUIDE.md#changing-a-tokens-image)). Press **Escape**, click **Close** (the **×** at its top) or click outside the panel to close it.

**Deleting an asset asks first, and warns you if it is still in use.** The first question names the asset. If a map, a token, a character, a character template, a creature, a saved token, a campaign's ambient sound or the sound of one of a campaign's times of day still uses it, or a text or Markdown document can show it (one that names it by its address, written by someone in the campaign who can see the picture, or by its uploader), nothing is deleted yet: a second window lists where it is used, and the file is removed only if you choose **Delete anyway**. A deleted file cannot be brought back, and everything in that list is left without its picture or sound. You see names for the campaigns you run, your own characters and documents, global documents and shared character templates; anything else is only counted ("2 maps you cannot see"), so the list never reveals other people's campaigns. Documents work the same way from the Documents page. A note that shows a picture by its address is not checked. An administrator deleting a file from the **Assets** tab of the Admin Panel is asked the same two questions, and sees everything in the list by name, whoever's campaign it is in.

*Screenshot pending — Asset detail panel.*

### Files with no owner, and leftover files (admins)

Two kinds of file can end up reachable by administrators alone. Both are found on the **Assets** tab of the Admin Panel.

**Files with no owner.** When an account is deleted, its avatar and the personal files nothing uses are deleted with it, and the files it uploaded that a campaign still uses stay, with no owner. A personal file that only one campaign uses or shares becomes that campaign's own when the account was in that campaign, so its table goes on seeing it; one that several campaigns use, a campaign the account was not in, or something outside a campaign such as a character template, stays personal with no owner, and the **Activity** tab gets a line naming it. A campaign's own files that outlive their uploader and then their campaign end up the same way. To list them, choose **No uploader (account deleted)** in the filter that reads **Any uploader**. Documents are listed only when the type filter is set to **Document**. From there each one can be moved to Global or into a campaign, so people can use it again, or deleted.

**Leftover files.** These are files in the uploads folder that no asset names at all: for example a file that could not be removed when its asset was deleted, or one that a restored backup brought back although the restored database does not know it. Nothing in Mistwarden shows or uses them; they only take up disk space.

1. Under **Leftover files**, press **Check for leftover files**. You see the list, each file's size and when it last changed, and the total. Checking deletes nothing. At most 5,000 files are listed at a time; once those are deleted, check again for the rest.
2. If you want them gone, press the button under the list that names how many it deletes, such as "Delete 12 files", and confirm with **Delete files**. Each file is checked again first and kept if an asset names it by then. You are told how many were deleted and how many were kept.

A file changed in the last hour is not listed, since an upload may still be finishing; the check tells you how many it left out, and checking again later lists them. A deleted file cannot be brought back without a backup of the uploads folder. Only the folders Mistwarden writes uploads to are looked at; anything else you keep in the uploads folder is left alone. Do not run the check while a backup is being restored.

**How full the disk is.** Mistwarden does not limit how much one account uploads in total, so keep an eye on the disk. The **System overview** on the Admin Panel's **Overview** tab shows, under **Storage**, how much space is free on the disk that holds the uploads. Once that disk is more than 80% full, a red warning at the top of the page says how full it is and what to do: delete files nobody needs from the **Assets** tab, delete old backups, or move the uploads folder to a larger disk (see [File Storage](DEPLOYMENT.md#file-storage)).

---

## Documents

Rulebooks, house rules, handouts: the things a table reads rather than looks at. **Documents** on your dashboard keeps them apart from maps and tokens, and lets you read them without leaving Mistwarden.

### What you can keep here

| Format | How it gets here | Editable later? |
|--------|------------------|-----------------|
| **PDF** | Upload | No, it is a file; upload a new one to replace it |
| **Plain text** (`.txt`) | Upload, or **Write one** | Yes, by whoever uploaded or wrote it (see [Editing](#editing)) |
| **Markdown** (`.md`) | Upload, or **Write one** | Yes, by whoever uploaded or wrote it (see [Editing](#editing)) |

Markdown documents render headings, lists, emphasis, tables, task lists and links. A single press of Enter starts a new line, the way it does in a chat message, so notes read the way you typed them.

The size limit is set by whoever runs your instance; the default is 50 MB, enough for most rulebook PDFs. Written documents are limited to about 900 KB of text, which is a very long document, and anything bigger is a file to upload.

### Who can read a document

This is decided by where you put it when you upload or write it:

| Scope | Who can read it |
|-------|-----------------|
| **Personal** | You alone, until a DM shares it with a campaign (see below). |
| **Campaign** | Every member of that campaign, immediately, unless the DM hides it from some or all of them under **Handouts**. Only the campaign's DM can put a document here. |
| **Global** | Everyone on the instance. Only an administrator or a global asset manager can put a document here. |

A DM can share their own documents, and Global ones, with their campaign from inside it, and stop sharing later. A document someone else shared with a table you play at is yours to read there, not to share on. Sharing does not copy the file; the campaign's members read the same document you have, and if you edit it they see the new text next time they open it.

### Reading

Click a document to open it in a reader over whatever page you are on. **Open in a new tab**, at the top of the reader and in the document's **⋯** menu, does what it says, for reading on a second screen while play continues. Firefox on a computer shows a PDF with its own PDF viewer. Chrome, Edge, Safari and phone and tablet browsers show it with Mistwarden's own viewer: scroll through the pages, see which page you are on, and zoom with **−** and **+**. If that viewer cannot open a PDF, the reader offers **Open this PDF in a new tab** in its place. If a PDF does not appear in Firefox, use **Open this PDF in a new tab** above it, or **Open in a new tab** at the top of the reader.

### Editing

Open a text or Markdown document and press **Edit** (the pencil). Who can edit a document is who can delete it, and **Edit** in the reader and **Delete** in a document's **⋯** menu on the **Documents** page show only for someone who can:

| Scope | Who can edit it |
|-------|-----------------|
| **Personal** | You, and an administrator. |
| **Campaign** | Whoever wrote or uploaded it while they are still in the campaign, the campaign's DM, and an administrator. Someone who leaves or is removed from the campaign can no longer edit what they put there. |
| **Global** | An administrator, and whoever wrote or uploaded it while they are still a global asset manager. |

What you type is saved exactly as typed, and replaces the old text all at once: a save the server cannot finish, because it was restarted for example, leaves the document as it was before. If a save is refused, your text stays in the box and the reason is shown. Closing the editor or the **New document** window with Escape, the X or Cancel asks first once there is something typed or changed, and **Keep writing** or **Keep editing** takes you back to the text. Nothing is asked when there is nothing to lose.

### Safety

Uploads are checked rather than trusted. A PDF must really be a PDF, and a text or Markdown file must really be text; a program renamed to `.md` is refused. Documents are always shown as text or as a PDF, never as a web page, so a file that contains HTML or a script is displayed as-is and nothing in it can run. There is no need to avoid typing `<` or `>` in a document; they show as typed.

Pictures in a Markdown document or note only load from your own Mistwarden, and only a map, token or avatar picture from the asset library. An image that points at another website would make every reader's browser contact that site, revealing who opened the document, and one that points anywhere else on your Mistwarden would make every reader's browser ask for that page as them; instead its description (or *image not shown*, when it has none) is shown and nothing is fetched. To show a picture, upload it to your asset library as a map or token image and use its address, which looks like `/api/assets/maps/` or `/api/assets/tokens/` followed by a long id: for example `![The old mill](/api/assets/maps/bc5f19c0-158b-4330-a5cc-6133666a4fec)`. To find it, right-click the picture in the **Asset library** and choose your browser's **Open image in new tab**: the address bar of the new tab shows it. For a handout, a DM uploads its picture with **Campaign** as the scope: a map picture in the campaign's library, in a handout the DM wrote or uploaded and shared with the campaign, shows to every member of that campaign, as long as its address is within the handout's first 1 MB. A picture in the DM's **Personal** library is not shown that way, and anywhere else, such as your own notes, a campaign's map picture shows to its players only while the table is on a map using it (see [Uploading Assets](#uploading-assets)).

Links in a document or note open in a new tab, so following one never takes you away from the table.

---

## Running Sessions

This section is primarily for players during an active session. For DM-specific features, see the [DM Guide](GM_GUIDE.md).

### Joining a Session

Open your campaign from the dashboard and the page connects by itself. If the DM has started a session, **Live** stands in the top bar (on a phone, a green dot).

*GIF pending — Connecting to an active session.*

The campaign page reconnects by itself whenever the connection drops, however long it is gone, and your position is restored when you come back (see [I lost connection mid-session](#i-lost-connection-mid-session)).

<a id="the-chat-panel"></a>

### The Log

The **Dice** tab is how everyone communicates during a session: messages and dice rolls stand in one list, with the dice and the message box under it.

*Screenshot pending — Dice tab with example messages and rolls.*

Type your message in the input field and press **Enter** to send (**Shift+Enter** starts a new line). The box grows as you type, up to six lines on a computer and four on a phone, then scrolls, and shrinks back once the message is sent. Messages show your display name and how long ago they were sent. System notices, such as a session starting, pausing or ending, are a small line across the list, so people's messages stand out. A message can be up to 2,000 characters; the count appears above the box as you get close.

Your message shows as *Sending.* until the server has it. If it doesn't get through, because the connection drops at that moment or the DM's chat cooldown hasn't run out yet, it is marked **Not sent** with the reason. While the page is not connected, the message box takes no text and keeps what stands in it. Click **Retry** to send it again, or **Discard** to remove it. If the first try did reach the server after all, retrying within ten minutes does not post it twice (a restart of the server in between forgets that it arrived).

While you are scrolled up reading earlier entries, new ones don't pull you down; a **Newest** button appears at the bottom instead, and takes you to them. A roll of your own always brings you down to it.

The list holds the newest entries: while you are at the newest one, the oldest leave it as new ones arrive, and **Load more**, at the top of the list, brings older ones back. The whole history stays on the server, except rolls the DM clears. A message marked **Not sent** stays until you retry or discard it.

#### Whispering to one person

A whisper is a message that only you and one other member of the campaign can see.

1. In the list to the left of the message box, which reads **Everyone** at first, choose the person. The DM has a group of their own at the top, **DM** (or **DM, not in session**). The other members in the session right now come next, under **In session**, and the rest under **Not in session**.
   You should see "Only you and Mara can see this." with a lock above the dice (with their name in place of Mara's). When the person is the DM, it says "Only you and the DM can see this."
2. Type your message and press **Enter**.
   It appears in the log with a lock, "Whisper to Mara" and a dashed frame. Mara sees it under your name with a lock and **Whisper to you**.
3. To talk to the whole table again, choose **Everyone** in the list. It keeps the person you chose until you change it.

To whisper a single message without changing the list, start it with `/w` (or `/whisper`) and the person's name, such as `/w Mara Meet me by the well`. A name with a space in it works as you would type it (`/w Mara Lee Over here`), and the start of a name is enough when it fits only one person. When one member's name is another's with a word added, such as Mara and Mara Lee, either name fits both of them, so nobody can choose a name that catches whispers meant for someone else. As you type, the line above the dice names who the message will reach, whatever the list says, so check it before you press **Enter**. If the name fits more than one person, or nobody, the line says so, and the message is not sent; choose the person in the list instead.

**Two members with the same name.** They are never shown alike, since anyone can choose their own name. Beside the name stands the role, **DM**, **PC** for a player or **SP** for a spectator:

| When | What is shown beside the name |
|---|---|
| Two members share a name | Their role, and a player's character: "Dana (DM)", "Mara (PC, Nesk)", "Mara (PC)", "Ash (SP)" |
| That is still the same for two of them | The day each joined: "Mara (PC, joined 3 Oct)" |
| They joined on the same day | Their order of joining, the earlier first: "Mara (PC, joined 3 Oct, 1)", "Mara (PC, joined 3 Oct, 2)" |

A name alone cannot make someone the DM: only the real DM is in the **DM** group, and only for them does the line say "the DM".

To reply to a whisper, click **Whisper to you** (or "Whisper to Mara" on one of your own) beside its name: the list switches to that person.

**Who can read a whisper.** You and the person you chose, and nobody else. The DM sees a whisper only when they are one of the two. Whispers stay in the log like other messages, so the two of you see them again after a refresh. They are stored on the server like all chat, so whoever runs the server can read them in its database and its backups.

If the person leaves the campaign, the list keeps them, the line says they are no longer in the campaign, and nothing is sent until you choose someone else. **Retry** on a whisper that was not sent sends it to the same person again.

### Rolling Dice

The dice stand in the **Dice** tab, under the list. Click one of the seven dice (**d20** first, then d4 to d100) to roll it. The calculator button beside them (**Write a roll**) opens the rest: an expression of your own (press **Enter** or **Roll**), **Advantage**, **Disadvantage**, your saved rolls and the **Character** and **Purpose** boxes. A row in the list says who rolled and what for, the die, the total, and Miss, Fail or Success where there was something to beat; press it to see every die, with the one that does not count dimmed. A formula typed into the message box, such as `2d6+3`, gets a **Roll it** button beside it. A Natural 20 says **Critical** and a Natural 1 **Natural 1**.

*GIF pending — Rolling dice and seeing the result in the log.*

**Saving a roll you use often.** Open **Saved** in the calculator and choose
**Manage rolls** to keep a named roll — a house rule, a homebrew subsystem,
`4d6kh3` for rolling up a character. It then stands in the **Saved** menu, and
choosing it rolls it. Saved rolls are private to you and belong to the one
campaign, and **Manage rolls** is where you rename, edit or delete them.

A saved roll can also keep a **Character** and a **Purpose** of its own, both
optional, up to 200 characters each. This is for a DM who saves a creature's
attack, say "Hobgoblin" and "Longsword attack", and does not want to retype the
name every time:

| When you choose the saved roll | The roll is made as | The roll is for |
|---|---|---|
| The calculator's **Character** box is empty | the saved roll's own character, or you under your own name if it has none | the saved roll's own purpose, or its name if it has none |
| The **Character** box has a name in it | the name in the box | the saved roll's own purpose, or its name if it has none |

The calculator's own **Purpose** box is for rolls you type; a saved roll leaves
it alone.

The character is plain text, like the **Character** box: it is not linked to a
character sheet, so renaming or deleting a character changes nothing in your
saved rolls. To clear a saved roll's character or purpose, edit it under
**Manage rolls**, empty the box and save. See the
[Player Guide](PLAYER_GUIDE.md#the-log) for the full description.

**Supported dice notation:**
- `d20` — Roll a single d20
- `2d6` — Roll two d6s and sum them
- `4d6kh3` — Roll four d6s and keep the highest three (great for ability score generation!)
- `1d20+5` — Roll a d20 and add 5
- `2d6-1` — Roll 2d6 and subtract 1
- `4d6dl1`: Roll four d6s and drop the lowest one
- `1d20*2`, `4d6/2`: multiply or divide; multiplication and division come first, and a fractional total is rounded down

One roll can hold up to 100 dice in all (the [Player Guide](PLAYER_GUIDE.md#the-log) lists the other limits).

Dice results go into the log, where everyone can see them. It follows along
as they come in unless you have scrolled up to read something earlier, and it
survives a refresh.

**Secret rolls.** Press **Secret rolls** under the dice before rolling
and the other players never see it. It stays on, coloured, until you press it again. Your DM does — deliberately, so they can
settle an argument about what was really rolled — and the window that shows
you the result says so. Your own secret rolls stay in your list marked as secret, so you can
look back at them; the eye (**Secret**) at the top of the panel, which appears
once the list holds a secret roll, hides them from your own view if you would
rather keep the list to open rolls, which changes nothing for anyone else.

### Your Own Notes

The **Notes** tab has **My notes**, which are yours alone, and **Sessions**, the
[past sessions](#past-sessions). Keep up to 1,000 notes for each campaign — a
plan for next session, what the party has worked out about the villain, a
running list of who owes whom money.

Notes are written in **Markdown**, so headings, lists, bold, quotes and links
all work, and the bar under the text puts them in for you. The eye button
switches to a laid-out preview, the pencil back to writing. Click a note in the
list to open it. The **+** button has **New note** and **New session note**. **Download my notes** in the same menu
saves all of yours, with your saved rolls, as one Markdown file. They save themselves a moment after
you stop typing; the line underneath tells you whether everything is saved.

**These are private.** Nobody else can read them — your DM included. That is
enforced by the server, not just hidden in the page. A single note can run to
100,000 characters, roughly fifty printed pages.

### Past Sessions

**Notes** has a **Sessions** tab for everyone: every finished session, newest
first under its month, with its date, how long you played, and, in its opened
row, the recap: what the DM wrote about it when they ended it, or later. It is the thing to read before the next game.

Everyone in the campaign sees the same list. A session the DM wrote nothing for
still appears, and says **No recap was written.**

### Moving Around the Map

The rail on the map's right edge holds the tools and the controls for your own view. Point at a cell to see its name, or on a touch screen press and hold it. Each tool has a key of its own, which stands behind its name, such as D for **Draw** (see [Keyboard Shortcuts](PLAYER_GUIDE.md#keyboard-shortcuts)). On a phone the rail has no zoom buttons, only **Fit map** (see [The campaign page on a phone or tablet](#the-campaign-page-on-a-phone-or-tablet)). On a map too short for one column, the cells stand in two. The DM's rail also has **Active effects** and **DM tools**. Nothing you do there changes anyone else's view, except a **Ping**, what you draw, and what the DM sets for everyone.

| Control | What it does |
|---|---|
| **Measure**, **Spell area** | Measure a distance and lay a spell area over the map, drawn as its element's moving effect, or still with **Display on this device › Animate spell areas** off or reduced motion (see [Measuring and Spell Areas](PLAYER_GUIDE.md#measuring-and-spell-areas)) |
| **Ping** | The next click or tap on the map shows everyone that spot, as **Tab** does over the map (see [Pointing at the Map](PLAYER_GUIDE.md#pointing-at-the-map)). Click it again, or press **Esc**, to put it away without pinging. On a touch screen, two quick taps on empty ground ping too, while no tool is up |
| **Draw** | Opens the drawing tools: a pen, lines, arrows, rectangles, ellipses, polygons, text labels and an eraser, in a colour and width you choose. The pen starts in your player colour. The table sees what you draw as you draw it. The DM always has it; a player has it while the DM lets players draw, except while the session is paused or has ended; while they may not draw, it offers only the **Eraser** and **Clear mine**, and only while the map holds drawings of theirs; a spectator does not have it, and nobody has it on a map with no picture or one whose picture failed to load (see [Drawing and pointing](PLAYER_GUIDE.md#drawing-and-pointing) and, for the DM, [Drawing on the map](GM_GUIDE.md#drawing-on-the-map)) |
| **Laser pointer** | Points at the map while you press and drag, in your player colour, for everyone to see. Nothing of it stays. You have it wherever you may draw |
| **Select tokens** | Selects several tokens at once (see [Selecting Several Tokens](#selecting-several-tokens)) |
| **Grid** | Opens a small panel. Its **Grid** switch shows or hides the grid lines on your screen, which start shown. The DM also sets the lines' colour, opacity and width there, for everyone on the scene (see [The grid's look](GM_GUIDE.md#the-grids-look)) |
| **Hide tools**, **Show tools** | The top cell folds the rail away and brings it back. Folded, only that cell stands there, plus the cell of a tool that is on or of a card or popover that is open. The choice is kept on this device |
| **Zoom out**, **Zoom in** | Change the zoom, from 10% (or the whole map, for a map too large to fit at 10%) to 300%, keeping the middle of the map view where it is. **Ctrl** (**Cmd** on a Mac) with the mouse wheel, or a trackpad pinch, zooms too, towards the pointer, as do **Ctrl**/**Cmd** with **+** and **−**; **Ctrl**/**Cmd** with **0** fits the map. The plain wheel, or two fingers sliding on a trackpad, moves the view. On a touch screen pinching two fingers on the map zooms, about your fingers |
| **Fit map** | Shows the whole map in the space available |
| **Mapmaker** | In **⋯**, not on the rail. The DM's, on a map drawn in Mistwarden or one with no picture: paints the map's picture with brushes and textures, shapes, rooms that add their own walls, stamps, a fill bucket, text and more, on the DM's screen until **Save** makes it the map's picture (see [Drawing a map](GM_GUIDE.md#drawing-a-map)) |

**Your colour.** Every member of a campaign gets a colour of their own on joining. Your laser pointer, your pings and your new drawings take it. To change it, open **⋯ › Members and colour**, then **⋯** beside your name, and choose **Color**. The DM finds the same menu under **Members** in **Campaign settings**, for everyone.

To move the view, drag an empty part of the map, or scroll with the wheel or two fingers on a trackpad; on a touch screen, drag it with one finger.

### Selecting Several Tokens

The **Select tokens** tool on the map's rail (key `S`) selects several tokens at once: drag a box over the map, and every token you can see whose middle lies in it is selected; hold **Shift** to add to what is selected. **Shift**-click (or **Cmd**/**Ctrl**-click) adds a token to the selection or takes it out, with or without the tool. Drag one of the selected tokens and all of them you may move go with it, keeping their places to one another; the arrow keys move them all too. A player moves only their own tokens this way. With the tool on, a finger dragged over empty ground draws the box instead of moving the map (two fingers still move and zoom it), and the right mouse button moves the map. Press **Esc** to put the tool away, and again to clear the selection. For the DM, the bar over a selection of several tokens shows how many there are, with **Hide from Players**/**Reveal to Players** and **Remove from Map** for all of them; `H` hides or reveals them all.

### Moving Your Token

When the DM has placed your character's token on the map, you can move it: press the mouse button on the token, move the pointer to where you want it with the button held, and let go over that square to put it down. While you carry it, right-click, press **Esc**, or move the pointer off the map, to put it back where it was.

A click on the token selects it and opens your character's sheet, and moves nothing. Then the arrow keys move it one square at a time, or five with **Shift**, and **[** and **]** turn it (see [Moving Your Token](PLAYER_GUIDE.md#moving-your-token) in the player guide).

On a touch screen, put your finger on the token, slide it to the square and lift. A tap on the token selects it and opens your character's sheet, on a phone a small head first, and moves nothing. Press and hold it for its menu. See [On a touch screen](PLAYER_GUIDE.md#on-a-touch-screen) in the player guide.

*GIF pending — Moving a player token.*

Everyone who can see your token on their map sees it move as you carry it.

**Walls stop your token.** On a map with dynamic lighting, a token you drop behind a wall, a window or a shut door goes back to where it stood, unless a short way round exists or you dragged it along a clear one. The DM can switch this off.

> **Note:** Token movement is disabled while the session is paused and after the DM has ended it, until the next session starts.

### Time of Day

The DM sets the time of day for the table on the **Atmosphere** card, which the time of day in the top bar opens for them: dawn, day, dusk and night by default, or periods the DM has named. Each one tints the whole map with its own colour filter. The top bar shows everyone which is current, except on a phone held sideways, where there is no room for it. The symbol before the word is the scene's weather, or the time of day's own while there is none. A scene can also have a night picture of its own: at night you then see that picture instead of the day one, without a tint over it.

*Screenshot pending — Time of Day showing the current period.*

### The Initiative Tracker

The **Initiative** tab shows the turn order as the DM adds combatants, who's active once combat starts, and HP for creatures whose HP bar the DM has turned on and for any creature token you control; your own character's hit points are on your sheet and roster card, not in the tracker. A creature the DM has hidden is not listed, nor one under the fog of war (the party's characters stay listed), nor one on a map the DM has not switched to, nor one on the other plane when the DM uses the spirit layer; one that is merely out of your sight, in the dark or behind a wall, is.

*Screenshot pending — Initiative tracker panel during combat.*

During your turn, you'll see your name highlighted. Use your token to move and the log to narrate your actions!

Whoever's turn it is also gets a gold ring around their token on the map, so it's clear which creature is acting even when several look alike. Hovering a name in the tracker marks that token on the map, and hovering a token on the map tints its row in the list. Click or tap a character's name in the tracker, or right-click it, for a menu with their sheet and, on your own character, its rolls. On a touch screen you can also press and hold the row.

---

## Advanced Features

### Session State Saving

Mistwarden saves as you play: token positions, fog, walls, lights, drawings, chat and dice history, and the atmosphere are all stored the moment they change, so there is no save button and nothing is lost by closing the page. When you come back, everything is right where you left it. An initiative order is stored too, until the DM ends combat.

Ending a session records it, with the recap the DM wrote, on the **Sessions** tab of **Notes**.

### Several scenes

A campaign can have several scenes, each with its own map. The DM can press **Show to players** on another scene at any time, and all players are taken to its map immediately.

*GIF pending — DM switching scenes mid-session.*

### The spirit layer

The spirit layer is a second plane for the map, used for games where some characters can perceive things others can't — astral space, the ethereal plane, the spirit world. It is a separate plane rather than a see-through overlay: a player viewing the spirit layer sees the tokens on that plane instead of the ordinary ones, including instead of their own. The DM chooses which tokens live on it, who can see it, and the visual style.

If you are a player and the map has gone dark or your token has vanished, ask your DM whether the spirit layer is switched on — see [The spirit layer](GM_GUIDE.md#the-spirit-layer) in the DM guide.

*Screenshot pending — Map with spirit layer overlay.*

### Ambient Atmosphere

DMs play audio tracks from the **Music** panel and set the scene's weather from the **Atmosphere** card under the top bar: rain, storm, snow, mist, sand, ash, leaves or sparkles. Players see the weather automatically, and hear the audio too. With your device's reduced motion setting on, the weather stands still, is lighter, and a storm never flashes. If the browser holds the sound back, they press **Sound on** once.

Players open **Music** (top bar; on a phone in **⋯**) to see what plays and the queue after it, and, when the DM allows it, to add to the queue. The DM's own music reads **Music from the DM** there unless the DM lets players see the titles.

The track your DM chooses is fetched by your own browser from the instance, which is why you can hear a track that lives in the DM's personal library. That access covers only the track that plays and the one that comes next, and ends when they have played.

*Screenshot pending — Atmosphere card.*

### Dynamic Lighting

When a DM enables dynamic lighting on a map, players only see what their tokens can make out. Bright light shows clearly. Dim light, and the dark within a token's **Darkvision**, show half-dark. Everything else is black.

- **Darkvision.** The DM sets it for each token, in grid squares (12 is 60 ft at 5 ft a square), and can take it from a 5E character sheet. Without it a token sees nothing in the dark but its own square.
- **Global light.** With this setting of a map on, everything in line of sight counts as lit. New maps start with it off. Maps made before 1.5.0 have it on, which is how lighting always behaved.
- **Explored areas.** While the DM has **Remember explored areas** on for a map, places you have seen stay on your map in grey until you can see them again. Each player has their own memory of a map, and the DM can reset it. New maps start with it off.
- **Lights decide.** The DM can set this for a time of day, such as Night. While it is in force, Global light is off on every map with dynamic lighting, so you see only what lights and your tokens' darkvision show you. When the time of day moves on, each map's own setting applies again.

A light the DM places has two zones:

- **Bright light:** full visibility and a strong glow, such as the inner 20 ft of a torch.
- **Dim light:** reduced visibility with a fainter glow, such as the outer 20 ft of a torch.

Where the dim light of two lights overlaps, the area counts as bright light. This is Mistwarden's own rule, not one of the SRD's. The glow of a fire, such as a torch or a campfire, flickers. What you see stays the same, and with reduced motion the glow stands still.

**Light does not see for you.** A lit area is only visible to you if your token
could actually see it — walls block sight as well as light, so a lamp burning
inside a closed room shows you nothing from outside it, and the creatures in
there stay hidden until you can see in. Your token's darkvision governs how
far you make things out in the dark; it does not stop you noticing a lit room
across a courtyard once you have a clear line to it.

*Screenshot pending — Map with dynamic lighting and bright/dim zones.*

### Appearance & Theming

Mistwarden theming works in two layers:

**For your account.** On your **Profile & Settings** page you pick the theme and font you want to see (see [Themes & Fonts](#themes--fonts)).

**For the whole instance (admins).** Platform administrators set the default theme, which the sign-in page uses and every user sees until they pick their own. It is under **Admin Panel → Appearance**:

- **Color theme:** four built-in themes, **Mistwarden**, **Warm Earth**, **Midnight Court** and **Slate Modern**, or **Custom** with your own primary, accent, background and text colors. Only the primary is needed: the others may stay **Automatic**, for a light or a dark theme.
- **Font:** 9 choices. The first, Mistwarden, uses fonts your device has.
- **Readability:** the contrast ratio of each key text and background pair of the chosen theme. It marks anything below the 4.5:1 minimum, and Mistwarden adjusts custom colors automatically where it can.

Changes show at once on your own screen. **Save default theme** keeps them for everyone.

**Your own logo, mascot and favicon.** They are not part of the **Appearance** tab yet. The instance
already honours custom images — they appear on the login page and across the app, system-wide
regardless of each user's theme — but there is no upload screen, so a self-hoster sets them by
replacing the default images in `frontend/public/` (`default-logo.png`, `default-mascot.png`,
`favicon.svg`, which most browsers show in the tab, `favicon-32.png`, `favicon-192.png`, and for the home-screen icon `apple-touch-icon.png`, 180 by
180 pixels, and `icon-512.png`, 512 by 512) and rebuilding. The name under the home-screen icon is
`name` and `short_name` in `frontend/public/manifest.webmanifest`.

The branding settings on `PUT /api/admin/settings` name a path this instance serves, such as
`/default-logo.png`. An address on another website is refused: it would have every visitor's
browser contact that site before they have even signed in, and the app only displays images it
serves itself.

An admin upload UI is on the roadmap — see [Future Features](FUTURE_FEATURES.md).

---

## Your Profile

Click your avatar (the round picture at the top right of the dashboard) to reach your **Profile & Settings** page.

*Screenshot pending — Profile page.*

### Updating Your Profile

Choose **Edit profile** from the **⋯** menu under **Profile information** to change your display name or bio, then click **Save changes**. Your email address is changed on its own, with **Change** beside **Email** (see [Changing Your Email Address](#changing-your-email-address)).

The Profile page takes a display name of 1 to 50 characters, and a bio of up to 500. Invisible characters, such as zero-width spaces and the marks that turn text round to read right to left, are removed when it is saved, so a name cannot look blank or pretend to be someone else's by reversing part of it. The invisible joiners that emoji such as families and skin tones, and Persian, Urdu and Indic names, need are kept only where the characters on both sides are neither spaces nor plain ASCII (the unaccented English letters, digits and punctuation of a US keyboard), so a joiner between two accented letters such as é is kept too; next to a plain ASCII character or a space, at either end, or two in a row, they are removed. The invisible tags that make up the Scotland, Wales and England flags are kept in those flags and removed anywhere else. Display names are not unique: someone else on your instance can have the same one.

### Changing Your Email Address

Your email address is how you sign in, and where a password reset link is sent.

1. On your **Profile & Settings** page, click **Change** beside **Email** in **Profile information**.
2. Type the new address in **New email address** and your password in **Current password**.
3. Click **Change email**. **Cancel**, or **Escape** while the form has the focus, closes it and changes nothing.

If it worked, the page says "Email changed to" and the new address, and shows the new address in **Profile information**. Sign in with the new address from now on.

When the address changes:

- Any password reset or invitation link already sent to your account stops working.
- If your instance sends email, the old address gets a notice that the address was changed, so you hear about it if it was not you. The form says whether a notice will be sent.

If it is refused, the form says why and keeps what you typed:

| Message | What it means |
|---|---|
| "Enter a valid email address." | The new address is not shaped like an address. Nothing was sent |
| "That is already your email address." | The new address is the one you have now, perhaps in different capitals. Nothing was sent |
| "Current password is incorrect" | The password was wrong. It counts towards the ten wrong passwords in fifteen minutes described under [Logging In](#logging-in) |
| "Too many wrong passwords, please try again later" | Ten wrong passwords in fifteen minutes, counted together with changing your password and deleting your account. Try again fifteen minutes after the first of the ten |
| "Email already in use" | Another account on this instance has that address |
| "You have tried to change your email address 5 times in the last hour, the most this server allows. Please try again later." | Every try that reaches this check counts, with the right password or a wrong one, and whether or not the address was taken. The two refusals at the top of this table are made by the page, and a try refused with "Too many wrong passwords" is turned away before the check; none of those count. You can try again an hour after the first of the five. The limit stops someone using your sign-in to find out which addresses have accounts |
| "The server is busy, try again in a moment." | Too many passwords were being checked on the server at once. Try again shortly; the try still counts towards the five |

The count is kept in the backend's memory, so restarting it also clears it. Someone using your signed-in browser can use up your five tries for an hour even without your password, since a try with a wrong password counts; they cannot change the address without it.

**Uploading an avatar:**
Click on your current avatar (or the placeholder), or press **Tab** until it is outlined and then **Enter**, to choose an image file (JPEG, PNG or WebP, smaller than 10 MB). The **Crop avatar** window opens: drag the picture with the mouse, a finger or a pen to frame it, or move it with the arrow keys (hold **Shift** to move it further), and use the zoom slider to dial in exactly the right framing, then click **Apply and upload** to save. **Cancel** or **Esc** closes the window without changing your avatar. On a phone turned on its side the picture and its controls sit side by side, so the whole window fits on the screen.

A new avatar replaces the old one: the old picture is deleted from the server. **Remove avatar**, in the **⋯** menu beside your name, takes it away and deletes the picture, and you are shown with the placeholder again. Deleting your avatar picture from the **Asset Library** does the same. A picture you have also used somewhere else, such as a token's picture, is kept until nothing uses it, but it is no longer your avatar.

*GIF pending — Avatar crop and upload flow.*

### Changing Your Password

In the **Change password** section, enter your current password and your new password (twice, to confirm), then click **Change password**. The new one needs at least 12 characters, with an uppercase and a lowercase letter, a number and a special character.

A wrong current password is said on the form ("Current password is incorrect"), and what you typed stays in the boxes. The same goes for the password, and the code, asked for when you delete your account, turn MFA off or make new backup codes.

**Changing your password signs you out everywhere else.** Any other browser or
device still signed in to your account is signed out straight away, and an open
game table on it is disconnected in the same moment and taken to the sign-in
page, which says why, unless a character sheet is open there with unsaved changes, which stays
open and says how to sign in again; the one you are using stays where it is. If you ever think somebody else has got into your account, changing
your password is what removes them. Turning off MFA does the same thing, and so
does resetting your password from the sign-in page's **Forgot password?** link,
which signs out every device, the one you are holding included. Changing or
resetting your password also cancels any reset or invitation link you have been
emailed and not used.

### Multi-Factor Authentication (MFA)

For extra account security, press **Enable** beside **Two-factor authentication** in the **Security** section. You'll be asked for your current password first, then use an authenticator app (like Google Authenticator, Authy, or 1Password) to scan a QR code. After that, every login will ask for a one-time code.

**Turning MFA on signs you out everywhere else.** Turning it off does the same: any other browser or device signed in to your account is signed out, and the one you are using stays where it is.

**Each code works once.** If you sign in on two devices within the same half-minute, the second one will refuse the code you just used; wait for your app to show the next one. After five wrong codes in 15 minutes, the code step is locked for your account for a while, from every device.

**You have five minutes to enter the code.** They start when your password is accepted. After that the page says "Your sign-in timed out at the code step. Sign in again with your password.", and you start again from the sign-in page. Changing or resetting your password also ends any sign-in that was waiting at the code step, on every device. **Back to sign in** on the code page ends the waiting sign-in too, so you can start again with another account or password.

You'll also receive 10 **backup codes** when you set up MFA: store these somewhere safe. They're your lifeline if you lose access to your authenticator app: on the code page, **Can't access your app? Use a backup code** takes one in place of the code, and each one works once. They are shown once: until you switch on **I have saved my backup codes in a secure location**, the browser asks before you reload or close the page. If you lose them anyway, make new ones with **New backup codes**, in the **⋯** menu beside **Two-factor authentication** on your Profile page, with your password. The Profile page shows how many you have left beside **Enabled** (for example "7 of 10 backup codes left"), and after you sign in with a backup code a line at the top of the next page says how many remain, with a reminder to make new ones once three or fewer are left.

**Administrators must use MFA.** If your account is a platform administrator and MFA is off, a banner on every page says by which date it has to be on (7 days from when your account became subject to the rule: the upgrade that introduced it, your account's creation, the moment you were made an administrator or, if you were invited, the moment you set your password from the invitation email, whichever is latest), with a **Set it up now** link to the setup page. After that date the app takes you to the setup page, and until MFA is on the account can do only three things: set it up, change its password, or sign out. Other accounts are not affected. An administrator cannot turn MFA off; if you lose your authenticator and your backup codes, another administrator can reset it with **Reset two-factor** in the **⋯** menu of your account under **Admin Panel → Users**, which gives you 7 days to set it up again.

### Themes & Fonts

From the **Color theme** and **Font** sections of your profile, pick the color theme and font *you* want to see across the app:

- Pick one of four built-in themes: Mistwarden, Warm Earth, Midnight Court or Slate Modern
- Pick from 9 fonts
- Or click **Custom** to dial in your own primary color, and accent / background / text colors where you do not want the automatic ones

Your choice is saved to your account and applies immediately. While you drag one of the **Custom** colours, the page follows the colour as it changes and saves it once you let go for a moment. It stays when you sign out and in again. At the table you can change the theme without leaving the game: **⋯ › Display on this device**, **Color theme**. It is the same choice for your account, and your own colors are still made in the profile. Unauthenticated visitors and brand-new users see whatever theme the platform admin has set as the instance default.

### Signing Out

Click **Sign out** in the **Security** section of your profile, or in the **⋯** menu at the top of the dashboard or of **My characters**. It signs you out on this device. From a campaign's table, **⋯ › Profile** opens your profile; its way back leads to the table.

---

## Credits

Mistwarden's three game systems draw on rules their publishers released under open licences, and those licences ask for a credit wherever the rules are used. **About Mistwarden** shows those credits, with Mistwarden's own licence, its no-warranty notice and a link to its source code.

To open it, click **About Mistwarden**:

| Where | What you see |
|---|---|
| The dashboard | At the foot of the page, where the button reads **About** |
| Your **Profile & Settings** page | At the foot of the page |
| The sign-in page | Under the sign-in form, so it can be read without an account |
| A campaign | In the **Campaign info** window, opened from **⋯**, under **Your role** |

The window lists each game system's credit under the system's name, then the statements Mistwarden makes about its own material, among them the credit for the material it takes from CozyVTT, which Mistwarden is based on. The web addresses in a credit open in a new tab. Close the window with **Close**, the **X** or `Esc`.

The full notices are in [GAME_CONTENT_NOTICES.md](../GAME_CONTENT_NOTICES.md), which also says what each game system takes from its open rules. The open game rules Mistwarden draws on are not offered under its own licence, the AGPL-3.0: each stays under its own.

The Creature Library also credits the SRD 5.1 at its foot while it may show SRD material: when it lists an SRD creature, in its list or under **Favorites**, or any creature on an instance that holds SRD creatures, since a copy of one is marked only **Custom**.

If you host Mistwarden for other people, leave **About Mistwarden** where they can open it; [the hardening checklist](DEPLOYMENT.md#hardening-checklist) says why.

---

## Troubleshooting & FAQ

### Mistwarden does not open on an old phone, tablet or computer

Mistwarden needs Chrome or Edge 111, Firefox 128 or Safari 16.4 (iPadOS 16.4 on an iPad), or a newer version: Chrome, Edge and Safari from 2023, Firefox from 2024. An older browser may not load the app, or may draw parts of it wrongly. Update the browser, or the device's system software if that is what holds the browser back. An iPad that cannot update past iPadOS 15 needs another device. A phone or computer that installs its browser updates is not affected.

### I can't connect to my campaign

- Check that you have an active internet connection
- Look at the top bar, beside the campaign's name: a connection status shows there only while you are not connected. On a phone it is an icon alone: a spinning one while it connects, and one with a red dot when the connection has dropped. You don't need a live session to connect
- Try refreshing the page — Mistwarden will reconnect automatically
- If the problem persists, check with your platform administrator that the server is running

### A page says "Can't reach the server"

Mistwarden did not answer when the page checked who is signed in, usually because the server is restarting, being upgraded or being restored from a backup. A restart or an upgrade does not sign you out. The page tries again by itself, after a few seconds and then every 30 seconds, and opens as soon as the server answers; **Try again** checks at once. If it stays for more than a few minutes, ask your platform administrator whether the server is running.

### A page says "The instance is being restored from a backup"

An administrator is restoring Mistwarden from a backup. When the restore starts, an open campaign page goes to the sign-in page, which says "The instance is being restored from a backup. Sign in again once it has finished." Until it has finished, signing in answers "The instance is being restored from a backup. Try again in a minute; everyone signs in again once it has finished." and a page you open says "Can't reach the server". Wait a minute or two and sign in again: a finished restore signs everyone out, and everything is as it was when the backup was made.

### My token disappeared from the map

Ask your DM. Only the DM places tokens, so yours may not be on this map yet, or the DM has taken it off, hidden it or moved it to another scene. When the spirit layer is open, you see the tokens there in place of the ordinary ones, your own included.

### I can't see the maps or my character sheet is blank

Refresh the page first. If the map stays black and a line at its foot says **You have no token on this scene to see through. Ask your DM for one.**, the map uses dynamic lighting and you control no token on it: your DM can give you one. If the map's picture does not load for anyone, the DM checks it in the **Asset Library**.

If a character sheet window says **Error loading character sheet**, that sheet holds something the page cannot show. Only the sheet window is affected: the map and the rest of the page carry on, and **Try again** draws the sheet again. If it keeps happening, tell your platform administrator which character it is.

### I lost connection mid-session

Mistwarden reconnects by itself for as long as the connection is away, trying again every few seconds at first and then every 30 seconds, and at once when you come back to a tab or a phone screen you had left. The connection indicator shows **Connecting.** meanwhile. Your session state (token positions, etc.) is preserved, and chat messages other people sent while you were away, a pause or the end of the session, the map the table moved to, the time of day, the weather and ambient track, the spirit layer, and a dice history the DM cleared are all brought up to date once you're back. The message box takes no text while you are disconnected. A message that was on its way when the connection dropped is marked **Not sent**: click **Retry** once you are back. If the indicator shows **Connection Error** or **Disconnected**, press **Retry**, or refresh the page; everything should be right where you left it.

If the page says "You were removed from this campaign." or "This campaign was deleted.", the DM has removed you or the campaign is gone, and the page takes you to your dashboard. It says "You left this campaign." when you have left it, from this tab or another. A page that reconnects more than a minute after you left or were removed says "You are not a member of this campaign." instead, and one that reconnects after the campaign was deleted says "This campaign does not exist. It may have been deleted." See [If you leave or are removed](PLAYER_GUIDE.md#if-you-leave-or-are-removed).

### Someone else is editing my character

Only you (the character's owner) and the DM of the campaign it is in can edit a character, and a player the DM asked to play it while you are away. If you think someone else has access they shouldn't, contact your platform administrator.

### My dice rolls aren't showing up

Rolls appear in the **Dice** tab, between the messages. If none are there, check whether the top bar shows a connection status: rolls need a live connection to the campaign. If only your secret rolls are missing, press the eye (**Secret**) at the top of the panel.

### How do I change my email address?

Click **Change** beside **Email** on your **Profile & Settings** page; see [Changing Your Email Address](#changing-your-email-address). If you can no longer sign in, ask your platform administrator. The Admin Panel has no control for changing someone else's address: an admin does it through the API, with `PUT /api/users/:id` (see the [API Reference](API_REFERENCE.md)).

### How do I delete my account?

Go to your **Profile** page and scroll to the **Delete account** section. Click **Delete account**, type `DELETE` to confirm, enter your password, and click **Delete my account**. This is permanent. It removes your account, your characters, your personal notes and your saved dice rolls. It also deletes your avatar, and every personal file you uploaded that nothing uses: a file in your own library that no map, token, character, template, creature or campaign sound uses, and that you have not shared into a campaign, is removed from the server, a moment after the page says your account is gone.

Your messages and the dice rolls you made stay in their campaigns, no longer linked to you. So do the files you uploaded into a campaign, and documents you shared into a campaign stay shared, so the table's history, its handouts and its own art are not lost. A whisper stays readable by the other person in it: one you sent by the person you sent it to, and one sent to you by its sender. Character templates you published stay in the shared library for everyone to use, and token templates and custom creatures you made as a DM stay in their campaigns, all no longer linked to you. Once your account is gone you cannot edit or delete them: a published template can then be removed by an administrator or someone allowed to edit templates, and a token template or creature by the campaign's DM. Delete any you want gone before you delete your account. A personal file that a campaign still uses, such as a map picture you chose from your own library, stays on the server with no owner. When only one campaign uses or shares it, and you are in that campaign, it becomes that campaign's own file and the table goes on seeing it. When more than one campaign uses it, or a campaign you are not in, none of them can show it until an administrator moves it, so move it where you want it from your asset library before you delete your account, if your role there allows it.

Every other browser or device signed in to the account is signed out at the same moment.

> **If you run a campaign:** whether you created it or were handed the DM seat, hand the seat to someone else in the campaign's settings, or delete the campaign, before you delete your account; until then the deletion is refused and tells you which campaigns are in the way. A campaign you created but someone else now runs as DM passes to them automatically.

If you are the instance's only admin, the deletion is refused with a message saying so: an instance must always have an admin. Promote another user to admin from the Admin Panel first, then delete your account.

### I forgot my password

Use the **Forgot password?** link on the sign-in page if your instance sends email. Otherwise contact your platform administrator; they can reset your password from the Admin Panel and give you a temporary password to log in with.

---

*For DM-specific features like map management, atmosphere controls, and running combat, see the [DM Guide](GM_GUIDE.md).*

*For a player-focused quick-start, see the [Player Guide](PLAYER_GUIDE.md).*
