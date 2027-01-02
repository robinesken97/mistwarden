# Mistwarden Database Schema

Prisma schema and migrations for Mistwarden. PostgreSQL 14+, Prisma 7. The
command-line tools read their settings, the database address included, from
[`../prisma.config.ts`](../prisma.config.ts); the app's client connects
through the `pg` driver (`src/config/prismaClient.ts`).

## Models

The schema is in [`schema.prisma`](./schema.prisma) — 57 models grouped by domain:

**User & auth**
- `User` — accounts with optional MFA, which an administrator must turn on within 7 days
- `PasswordResetToken` — password reset links (1 hour) and admin invitation links (7 days), stored as the SHA-256 of the token (`services/passwordResetTokens.ts`)
- `LoginSession` — the `session` table where `connect-pg-simple` keeps sign-ins. `@@ignore` leaves it out of the Prisma client; the session store and `services/sessionStore.ts` read and write it with SQL of their own. Its migration, `20261015032229_add_login_session_table`, uses `IF NOT EXISTS`, so on an instance whose backend already made the table it changes nothing

**Campaigns & membership**
- `Campaign` — game-system, vibe settings, spirit-layer config, status, and whether players may draw on the map (`playersMayDraw`, default on)
- `CampaignMembership` — join table with role (`GM`, `PLAYER` or `SPECTATOR`)
- `CampaignInvitation` — pending/accepted/declined invites; `viaLink` marks one made for an account that came by the invitation link and waits for approval
- `CampaignInviteLink` — the campaign's one invitation link: the SHA-256 of its token, until when, for how many and how many used it (`services/inviteLinks.ts`)
- `CampaignRemoval` — a member the GM removed, whom the link does not let back in; gone once they accept an invitation by name
- `Session` — live game sessions with full state snapshots
- `DeathSaveProposal` — a death save outcome the suggest mode proposes for a 5E character at 0 hit points, kept until the owner or the GM accepts or declines it, or 10 minutes pass (`services/deathSaveProposals.ts`); sent only to the owner and the GM
- `ActiveEffect` — an effect on one character or one unbound token that ends by itself or involves a second creature: a round clock (`remainingRounds`, counted at the turn start of `clockTokenId`), a concentration link (`concentrationOf`), a source (`sourceCharacterId`, `sourceTokenId`), `hidden` (GM only) and `pending` (a player's proposal for the GM, neither evaluated nor counted). Never on the sheet, so a sheet save cannot touch it; it goes with its character or campaign, and with its token or map (`services/effects.ts`). Not in a campaign archive. Sent per recipient as `effects.state`

**Game content**
- `Character` — flexible JSON-backed character sheets, optionally bound to a campaign + game system
- `CharacterStandIn` — the player who plays a character while its owner is away, for one session or until the GM ends it (`services/standIn.ts`)
- `RestCardTaken` — a rest card a 5E character's rest was saved with, written in that save, so that a retry after a server restart counts once (`services/restOffers.ts`); sent to nobody, cleared after the four hours a card lasts as the next one is taken
- `Map` — base + spirit layer, tokens, walls, lights, fog, annotations; per-map switches for fog of war, Global Illumination and explored memory (`fogEnabled`, `globalIllumination`, `explorationEnabled`, all default on so existing maps keep their behaviour); `drawnBackground`, the colour a map drawn in Mistwarden is made in (null for one made from a picture); the grid: `gridSize` (a float since `20261127200000_hex_grid`: pixels between neighbouring cell centres), `gridType` (`square`, `hexPointy`, `hexFlat`) and `gridOffsetX`/`gridOffsetY` (map pixels, default 0), placed by `src/utils/tokenCentre.ts`; `pictureWidth`/`pictureHeight` (nullable floats from `20261212130000_grid_calibration`: the picture's own size in map pixels from the frame's corner, null for a picture stretched across the frame) and `gridLinesHidden` (the picture has a grid of its own: the overlay is hidden for everyone, snapping and fog keep using the grid)
- `MapExploration` — one player's explored cells on one map; never read when deciding which tokens to send
- `MapDrawing` — one drawing on one map (a stroke, a shape or a text label): its kind, colours, width and points in whole map pixels from the top-left, who drew it (`authorId`, null once their account is deleted) and who is sent it (`audience`, `ALL` or `GM`). It goes with its map. `layer` is `MARKUP` for everything drawn so far; `GROUND`, `pattern` and `stamp` are kept for GM-drawn map art and not accepted yet
- `MapArea` — one spell area on one map (a sphere, cylinder, cone, line or cube): its anchor in map pixels, its aim in radians, its size in feet so it is drawn by the map's feet per square, its element's look, label, who placed it (`authorId`, null once their account is deleted) and who is sent it (`audience`). It goes with its map. A trigger (`kind` `trigger`) also says what sets it off (`triggerOn`, `triggerDoorId`), its burst (`burstFt`) and the spell it holds (`storedSpellId`, `storedSpellName`, `storedSpellLevel`, up to `glyphSlotLevel` when the glyph is cast with a slot above 3rd): Glyph of Warding (`services/areaTriggers.ts`). A trap's `detectDc`, `disableDc`, `magical`, `dispelDc` and `disabled` are the GM's alone (`services/trapDetection.ts`), as is what it does as it goes off: `attack` (JSON `{ bonus, count, targets, rangeFt? }`), `extraDamage`, `extraDamageType`, `damageOnSave`, `extraDamageOnSave`, `conditionAlways`, `fallFt`, `escapeDc`, `escapeAbility` (`services/trapAttacks.ts`)
- `TriggerCard` — an open trigger card: the `trigger.fired` card, the trigger and the creature as they were when it fired, kept until the GM resolves or skips it so a restart loses none; a campaign keeps its newest 50. It goes with its campaign and its map (`services/areaTriggers.ts`)
- `CreatureTemplate` — SRD bestiary + custom creatures (campaign-scoped or global). `source` says which; `createdById` is the author, null for SRD creatures and once the author's account is deleted
- `CreatureFavorite` — GM's per-campaign starred creatures
- `SpellTemplate` — the Spell Library: SRD 5.1 spells an administrator imports (`source` `srd`), the server's own (`custom`, no campaign) and a campaign's own. `area` is `{ shape, sizeFt, widthFt? }` as a `MapArea` takes it, or null; `element` its look. A placed area copies what it needs and keeps only the id, in `MapArea.spellId`. No unique index on the name, which Postgres would not apply where `campaignId` is null: the SRD import finds a spell by name under a lock, and a custom spell's name is checked within its scope
- `ClassTemplate`, `SubclassTemplate` — the class library (Mistwarden), scoped as `SpellTemplate` is: the SRD 5.1 classes an administrator imports (`source` `srd`, one SRD subclass each), the server's own and a campaign's own. `progression` holds the numbers and feature names (`validators/classes.ts`), `description` and `featureTexts` the texts, which an imported row (`custom:<tag>`) shows only to the GM and an administrator unless the campaign lets players read imported texts. A subclass names its class by `className`
- `SpeciesTemplate`, `BackgroundTemplate`, `FeatTemplate` — the character options for the builder (Mistwarden), scoped and split as `ClassTemplate`: `data` the numbers and names (`validators/characterOptions.ts`), `description` and `featureTexts` the texts; a species' subspecies sit in its `data`
- `LibrarySource`, `CampaignSource` — the library's sources (Mistwarden): one per imported book and the SRD (`tag`, the rows' `source`), with its `edition` (`2014` or `2024`), an optional title and when it was imported; a campaign's choice for a source where it differs from the default, which is its edition's sources (`services/librarySources.ts`). `dmOnly` keeps a source's rows from players; each row of the library has a `dmOnly` of its own that goes before it (null: as the source says)
- `CampaignShownEntry` — a DM only row of the server's library that a campaign's GM shows the players there, by the row's id
- `ShownVersion` — the book an administrator picked for a name that several books print differently (Mistwarden): `key` is kind, class, name and edition, `source` the book's tag, or `players` where the players choose; no row shows the fullest book (`services/librarySources.ts`)
- `ItemTemplate` — the Item Library: the server's items (`campaignId` null; imported from Markdown as `custom:<tag>`, or an administrator's `custom`) and a campaign's own. `kind` is what it is made as, `rarity` set makes it magic (`varies` for several); `costCp` is copper. A campaign row with `baseItemId` overrides that instance row in its campaign (set null when the base is deleted, one per base and campaign); a `hidden` campaign row is shown to players only once a character of theirs links to it (`services/itemLinks.ts`). No unique index on the name, for the reason given for spells: the import finds an item by tag and name under a lock
- `FeatureMapping` — what a library feature or item does on this instance (Mistwarden): book data in the SRD table's shape (`utils/rules/effects/srdFeatures.ts`), keyed by `kind`, `owner` and `name` (lower case, `*` for any owner) rather than by a template row, so it outlasts a book's delete-by-tag, its re-import and an SRD re-seed. Read before the SRD table by a character's feature re-sync (`services/featureMappings.ts`), written by an administrator
- `EncounterTable` — the numbers an encounter is rated by (Mistwarden), stored by an administrator (`validators/encounter.ts`). One row or none: the app ships no table, and a check on `id` keeps it to one
- `TokenTemplate` — reusable token configurations copyable across campaigns
- `CharacterTemplate` — shareable starter sheets any signed-in user can copy
- `PersonalNote` — a player's own Markdown notes for one campaign. **Private to
  the author, the GM included** — every route scopes its query by the session's
  own user id, and a note that is not yours answers 404 rather than 403 so the
  response cannot confirm the id exists. Not to be confused with
  `Session.notes`, which the whole campaign reads.
- `AiDraft` — a draft the server's AI wrote for a player (a backstory or a session summary), kept for the campaign's DM and counted against the player's daily limit
- `DiceMacro` — a player's saved dice rolls for one campaign, shown as buttons in
  the dice panel. **Private to whoever saved them**, scoped and answered exactly
  the way `PersonalNote` is. The `expression` column is checked against the real
  dice parser when it is written, so a stored macro is always one that can be
  rolled — see `validators/diceMacros.ts`. `characterName` and `purpose`,
  null unless set, are the character the roll is made as when the dice panel's
  Character box is empty and what it is for; the character is free text, not a
  link to a `Character`
- `CampaignDocument` — shares a `DOCUMENT` asset with one campaign. A document
  is private to its uploader until linked; the link is what lets that
  campaign's members read it, and `canReadAsset` in `services/permissions.ts`
  is where that is decided. `hidden` keeps it from the players but for the
  members in `shownTo` (`utils/documentViewers.ts`), and a member who leaves is
  taken off that list. Deleting the campaign removes the link and keeps the
  document; deleting the asset removes every link to it
- `GalleryPicture` — (Mistwarden) a `MAP` asset filed in one campaign's gallery,
  with a name, a folder and who sees it (`shownToAll`, or the user ids in
  `shownTo`). The map-picture rule keeps the picture from players; a row
  showing it to a player opens it for them (`services/permissions.ts`)
- `DocumentPicture` — one asset a plain text or Markdown document names by its
  address (`/api/assets/<kind>/<id>`), read from the first 1 MiB of its text,
  at most 200 of them, when it is uploaded, written or saved
  (`services/sharedDocumentPictures.ts`). The pictures a shared handout shows
  players, and what keeps a picture from a delete that is not forced, are read
  from here, never from the files. It goes with the document and with the
  asset it names

**Assets & messages**
- `Asset` — file metadata (the actual files live in `backend/uploads/`); scoped GLOBAL / USER / CAMPAIGN. When the uploader's account is deleted, `uploadedById` becomes null on the uploads that stay (those in a campaign or the global library, and personal ones still in use or shared into a campaign); the avatar and every other personal upload are deleted, row and file (`services/accountDeletion.ts`). `picturesReadAt` is when a document's text was last read for `DocumentPicture`; it is null on every other asset, and on a document stored before those rows were kept until a request has read it
- `Message` — chat history (player, GM, system, dice rolls, character actions, whispers). A `WHISPER` is for one member, named in `recipientId`; when that account is deleted the column becomes null and the whisper stays
- `DiceRoll` — historical dice rolls with breakdowns; `userId` becomes null when the roller's account is deleted, and the roll stays. `combatEventId` names the combat event a roll belongs to (null for every other roll, and once the event is deleted)
- `CombatEvent` — one attack or save resolved on the server (`services/combatEvents.ts`): `data` is the whole event (`utils/rules/effects/combatEvent.ts`), read back through `validators/combatEvent.ts` and only ever sent through `projectCombatEvent`; `groupId` joins the rays of one cast; `useTakenBack` says that the use of the turn behind it was taken back. Deleted with its campaign. Not in a campaign archive
- `AppliedChange` — one thing applying a `CombatEvent` changed, for the DM's Undo (`services/appliedChanges.ts`, `services/takeBack.ts`): what it was and what it became, of which sheet, token, effect or area. Server only, goes with its event
- `AtmospherePlaylist` — a GM's playlist of the campaign's audio tracks (`campaignId`), with whether it plays shuffled; `ownerUserId` is for a user's own playlists, which nothing makes yet. Deleted with its campaign or owner
- `AtmospherePlaylistTrack` — one track of a playlist: the audio asset, its `position`, and its duration in seconds when the GM's browser read it. Deleted with its playlist or its asset. What plays now is not a row: it is the `atmosphereAudio` key of `Campaign.vibeSettings` (`services/nowPlaying.ts`)
- `AtmosphereMood` — a GM's mood (`campaignId`): a name, the map's tint (`hue`, `#RRGGBB`), the `effect` (a kind of weather, `utils/weather.ts`) it sets on the table's scene or none, and a playlist or none (`SetNull` when the playlist is deleted), in `position` order. `ownerUserId` is for a user's own moods, which nothing makes yet. A campaign gets the six starter moods the first time its moods are listed, once (`Campaign.moodsSeeded`). The mood in force is not a row: it is `mood` in the now-playing state. Deleted with its campaign or owner
- `CampaignTable` — a GM's random table (`campaignId`): a name, a die expression and its `rows` as JSON (`from`, `to`, `text`, optionally the `tableId` of another table of the campaign or a `libraryTable`, and what the row `gives`). The rows cover the die's totals once each (`services/randomTables.ts`). Sent to the GM alone; a roll is not a row. Deleted with its campaign
- `TimeClock` — what the time a GM lets pass still counts (Mistwarden): the minutes left of a stable creature's 1d4 hours, and the minutes a carried light has burned (`services/timePassing.ts`). Keyed by campaign and `key`; sent to nobody; deleted with its campaign, not in a campaign archive
- `TravelWalk` — one walk on a travel map (Mistwarden), by campaign and `dayId`: the day as it was worked out, so a repeat walks nothing, and for the last walk what it changed, for taking it back (`services/travelMap.ts`, `services/travelUndo.ts`). Sent to nobody; deleted with its map or campaign, not in a campaign archive
- `LibraryTable` — a random table of the instance's library, stored by an administrator under a `source` with a `key` unique within it; the other fields as `CampaignTable`'s. Rows name one by source and key, not by id, so storing a source again keeps them (`services/libraryTables.ts`). Deleted with its source; not in a campaign archive
- `ItemSecret` — what an item on a character's 5E sheet truly is while its player does not know (`campaignId`, `characterId`): `kind` (`unidentified`), the `visibleName` its row was given, by which the row is found, and the `trueRow` as JSON. A row of kind `curse` is a curse its player does not know of (`services/itemCurses.ts`): the item's name, and `{ curse, libraryItemId? }` in `trueRow`. The sheet holds only what the player may know. Read by those two services alone and sent to the GM alone. It stays while the character is out of the campaign and is deleted when it enters another one. Deleted with its character or campaign. Not in a campaign archive, which carries no characters

**Platform**
- `SystemLog` — admin-visible audit log. The admin MFA rule also reads its rows: the policy's start date and each administrator's 7-day restart are lines there (`services/adminMfaPolicy.ts`)
- `SystemSettings` — singleton row holding instance-wide config (setup state, instance name and timezone, registration policy, theme and branding, campaign export size limit; upload limits come from the environment)

## Enums

| Enum | Values |
|---|---|
| `PlatformRole` | `ADMIN`, `USER` |
| `CampaignStatus` | `PREPARATION`, `ACTIVE`, `PAUSED`, `INACTIVE`, `COMPLETED`, `ARCHIVED` |
| `CampaignRole` | `GM`, `PLAYER`, `SPECTATOR` |
| `GameSystem` | `FIFTH_EDITION`, `FANTASY_D20`, `HORROR_D100` |
| `AssetType` | `MAP`, `TOKEN`, `AUDIO`, `AVATAR`, `DOCUMENT`, `OTHER` |
| `AssetScope` | `GLOBAL`, `USER`, `CAMPAIGN` |
| `MessageType` | `PLAYER`, `GM`, `SYSTEM`, `DICE_ROLL`, `CHARACTER_ACTION`, `WHISPER` |
| `LogLevel` | `INFO`, `WARNING`, `ERROR`, `CRITICAL` |
| `InvitationStatus` | `PENDING`, `ACCEPTED`, `DECLINED` |
| `DrawingAudience` | `ALL`, `GM` |
| `DrawingLayer` | `MARKUP`, `GROUND` |

Until 1.7.0 the game systems and the GM's value had other names; the
`20261112013825_name_systems_and_gm_role` migration renamed every stored
one, and gave no system to the rows of an
unreleased system that never shipped. Requests, archives, character files and
scripts that still send an old value are read through
`src/legacy/gameSystemAliases.ts`.

Note: `AssetType` includes `OTHER`, but the upload route rejects it — only MAP / TOKEN / AUDIO / AVATAR / DOCUMENT are accepted from clients. `OTHER` is reserved for future use.

## Important constraints

- **Email uniqueness** — `User.email` unique index, case-folded to lowercase before insert
- **One GM per campaign** — enforced in `routes/campaigns.ts` (the hand-over and the role route) and `services/campaignMembers.ts` (a removal or a leave never takes the GM out), not by a constraint, because the GM role is a value in the membership row. The database enforces one membership per user per campaign (`@@unique([userId, campaignId])`)
- **Cascade deletions** — deleting a campaign removes its memberships, invitations, invitation link, maps (and their explored memory and drawings), sessions, messages, dice rolls, creature templates and favourites, token templates, personal notes, dice macros, playlists, moods and document links. Its campaign-scoped assets are kept: the delete route turns each into its uploader's USER asset first, and `Asset.campaignId` is `SetNull`
- **Unbounded text is bounded by the validator, not the column** — `PersonalNote.content` is `TEXT`, which Postgres would let grow to a gigabyte. The 100,000-character limit lives in `validators/personalNotes.ts` so the column never has to change if it is revisited, and the list endpoint does not select the column at all
- **Soft references** — `Character.campaignId` uses `SetNull` so deleting a campaign doesn't kill the player's character
- **Deleting a user** keeps their chat messages, dice rolls, the uploads that stay (see `Asset` above), their published character templates and the creatures they made, with the user column set to null. Whispers sent to them stay too, with `Message.recipientId` set to null, and so does what they drew on maps, with `MapDrawing.authorId` set to null. `Campaign.ownerId` still refuses the deletion: `services/accountDeletion.ts` passes a campaign they own to its sitting GM first, and refuses while they hold the GM seat of any campaign, owned or not, or own one with nobody in the seat. It also refuses the instance's only admin

## JSON columns

Several models use Prisma's `Json` type for flexibility:

| Model.field | Shape |
|---|---|
| `Campaign.vibeSettings` | Vibe periods with color/audio config |
| `Map.tokens` | Array of token objects (position, image, HP, conditions, stat block, etc.) |
| `Map.annotations` | Shown nowhere: members are sent it as `[]`, and new maps and imports write `[]`. The session snapshot (`captureGameState` in `services/sessionState.ts`) still copies the current map's into `Session.savedState`, which nothing reads back. A map imported from an archive by 1.5.4 or earlier can still hold up to 500 records that archive carried, which the GM's replies that return the stored row whole include. Drawings are rows of `MapDrawing`, which a campaign archive carries under each map file's `drawings` (fog is `Map.fogData`) |
| `Map.wallSegments` | Wall geometry (`WallSegment[]`) |
| `Map.lights` | Light sources (`LightSource[]`) |
| `Map.fogData` | Fog-of-war reveal state |
| `MapDrawing.points` | `[[x, y], ...]` in whole map pixels from the map's top-left corner |
| `MapExploration.explored` | One player's explored cells on one map, in the fog grid's shape; never read when deciding which tokens to send |
| `Character.data` | Per-game-system sheet (validated by Zod at the route layer) |
| `Message.metadata` | Optional context (e.g. character ID for character actions) |
| `DiceRoll.breakdown` | Full roll math — individual dice, kept/dropped, modifiers |
| `Session.savedState` | Game state snapshot for resume |
| `SystemLog.context` | Free-form context object |
| `User.preferences` | Per-user theme + font choice |
| `TokenTemplate.statBlock` | NPC stat block (`NpcStatBlock`) |
| `TokenTemplate.size`, `CreatureTemplate.size` | Footprint in squares (`{ width, height }`) |
| `TokenTemplate.hp` | `{ current, max, temp }`, or null |
| `CreatureTemplate.statBlock` | The creature's stat block |
| `ClassTemplate.progression` | Hit die, saving throws, caster kind, subclass level, and per level the feature names, cantrips and spells known, pact slots and the table's other columns (`ClassProgressionSchema`) |
| `SubclassTemplate.progression` | `{ features: [{ level, name }] }` (`SubclassProgressionSchema`) |
| `ClassTemplate.featureTexts`, `SubclassTemplate.featureTexts` | Feature name to its text |
| `SpeciesTemplate.data`, `BackgroundTemplate.data`, `FeatTemplate.data` | A species' ability bonuses, skills, languages, proficiencies, traits and subspecies; a background's skills, tools, languages, equipment, gold and feature; a feat's prerequisite (`validators/characterOptions.ts`) |
| `SpellTemplate.area` | `{ shape, sizeFt, widthFt? }` as a map area takes it, or null for a spell with none |
| `CharacterTemplate.data` | A published template's sheet, validated as a character's is |
| `SystemSettings.customThemeColors` | The instance's custom theme colours |
| `EncounterTable.table` | The steps' names, the thresholds by level, the ladder of factors, the creature counts and party sizes that choose a rung, optionally a day's budget by level |

## Commands

```bash
# Generate the Prisma Client into node_modules (after schema edits)
npx prisma generate

# Create + apply a new migration in dev; it no longer generates the client,
# so run prisma generate after it
npx prisma migrate dev --name <descriptive_name>

# Apply pending migrations (production — runs automatically on container start)
npx prisma migrate deploy

# Open Prisma Studio (web UI for browsing rows)
npx prisma studio

# Drop the local dev DB and rebuild it from the migrations (DESTRUCTIVE).
# It no longer seeds or generates: run npx prisma db seed (prisma/seed.ts,
# which seeds nothing yet) and npx prisma generate after it
npx prisma migrate reset
```

## Migration strategy

- Create schema migrations with Prisma's own tooling (`prisma migrate dev`, or `prisma migrate diff` where `migrate dev` refuses to run; `docs/DEVELOPMENT.md` shows both). A migration that changes rows is written by hand in SQL, and has to be safe to run twice and safe to fail half-way: `20260417000000_migrate_light_bright_dim`, which rewrites every map's lights, and `20261015033738_creature_template_author_set_null`, which clears the author of each creature whose author's account was already deleted, and `20261112013825_name_systems_and_gm_role`, which renames the game systems and the GM's value in the enums and in stat blocks' JSON, are the three so far. Never edit a migration that has shipped: a database that already ran it would no longer match the file.
- **Production deployments** run `npx prisma migrate deploy` on backend startup — this only applies migrations that haven't run on the target DB. It never modifies existing migration history.
- The `migrations/` directory is **tracked in git**. Every PR that touches `schema.prisma` should also commit the generated migration file alongside it.
- Migrations are forward-only. There's no `prisma migrate down`. To "revert," write a new migration that undoes the previous change.

## Security notes

- **No raw queries with user input.** The application's queries go through Prisma, and its raw SQL only as tagged `$queryRaw` and `$executeRaw` templates, which parameterize; nothing outside the tests uses the `Unsafe` forms. The exceptions are the session store (`connect-pg-simple`, with its own `pg` pool) and backup and restore (`pg_dump` and `psql`).
- **Password hashing happens at the application layer**, not the database. Argon2id; see `backend/src/services/auth.ts`.
- **MFA backup codes are hashed** with Argon2id before storage (`backend/src/utils/backupCodes.ts`). Plaintext is shown to the user exactly once, at setup or when they regenerate them.
- **Session data is stored via `express-session` + `connect-pg-simple`**, in the `session` table (`LoginSession` above). The session middleware reads and writes it and makes it if it is missing; the schema describes it so that the migrations make it and `prisma db push` keeps it. Before 1.5.3 no migration made it, so `prisma migrate dev` reported drift on a database the backend had run against and offered to reset it, and `prisma db push` offered to drop the table; on a database that has applied every migration, neither does.
- **File paths are stored relatively** (e.g. `uploads/maps/global/<uuid>.png`) while `UPLOAD_DIR` is relative, as it is by default. Path-traversal mitigation lives at the upload layer.
