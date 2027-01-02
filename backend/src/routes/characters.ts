import { createHash } from 'crypto';
import { Router, Response } from 'express';
import { AuthenticatedRequest } from '../middleware/rbac';
import { authenticated } from '../middleware/compose';
import { prisma } from '../config/database';
import { ownerStillIn, mayReadCharacter } from '../utils/characterCampaign';
import { removeForetold } from '../utils/foretold';
import { dieActionOf, takeDieCost, takeExtraD20Use, takeGrantedDie, passInspiration } from '../utils/featureSpend';
import { choiceRowsFor, mappingRowsFor, syncAccess, syncFeatures } from '../services/featureMappings';
import { withEffectsOnSave } from '../services/itemEffects';
import { forgetRestedSlots, noteCastSlot } from '../services/takeBack';
import { undoableSheet } from '../services/tableUndo';
import { sheetForReader, withTypedNames, withoutForeignSources } from '../services/heldEntries';
import { libraryReader, readsInstanceText } from '../services/libraryText';
import type { LibraryReader } from '../services/librarySources';
import { FeatureSyncSchema } from '../validators/featureMappings';
import { ChoiceRequestSchema, ChoicesQuerySchema, ImbueSchema, type ChoiceRequest } from '../validators/characterChoices';
import { changeChoice, choicesOnSave, imbue, listChoices } from '../services/characterChoices';
import { GRANT_DIE_SIDES, DIE_PICKS_MAX, REROLL_ROLL_KINDS, equipSlotsMode, fifthEditionAttunementMax, withOneBodyArmor } from '../utils/rules/fifthEdition';
import { holdCharacter, addToMemberCharacters, removeFromMemberCharacters, removeFromEveryMemberCharacters } from '../utils/memberCharacters';
import type { Prisma } from '@prisma/client';
import { normalizeAssetUrl } from '../utils/asset-urls';
import { canReferenceAsset, isTokenPicture } from '../services/permissions';
import {
  GAME_SYSTEM_NOT_SUPPORTED, isSupportedGameSystem,
} from '../game-systems';
import {
  validateCharacterData,
  validateFlexibleSheet,
  sheetIssues,
  applyIdentityToSheet,
  sheetNameFor,
} from '../validators/game-systems';
import { inspirationCount } from '../validators/game-systems/fifthEdition.schema';
import { CreateCharacterSchema, UpdateCharacterSchema } from '../validators/characters';
import { effectsLeft, endEffectsLeaving } from '../services/characterLeaving';
import { syncStandIns } from '../services/standIn';
import { afterLifecycle, clearEffectConditions, endRows, type EndedRow } from '../services/effects';
import { dropLinksOnMove, dropUnknownLinks, linkItemSpells, refuseUnknownLinks, withoutHiddenLinks } from '../services/itemLinks';
import { effectsOn } from '../services/effectClock';
import { dropItemSecretsOfOthers, tellSecretsChanged } from '../services/itemSecrets';
import { tellDeath } from '../services/deathNotice';
import { endSacredWeapon, sacredWeaponLetGo, withoutSacredWeapon } from '../services/weaponStates';
import { cursesOnSave, tellCurses, type CursesOnSave } from '../services/itemCurses';
import { TOKEN_IMAGE_NOT_A_TOKEN_PICTURE_MESSAGE, TokenSightRadiusSchema } from '../validators/tokens';
import { areasOfRecast, concentrationChange, effectsOfConcentration } from '../services/areaConcentration';
import { endAreas, zonesAfterCharacter } from '../services/areaZones';
import { bestEffort, broadcastToCampaign, emitCharacterUpdated, getSocketInstance } from '../websocket/utils';
import { sheetOffEffects } from '../services/effectFollow';
import { openSave, sheetKeepingHiddenSaves, withoutConcentration } from '../utils/concentrationSaves';
import { cappedForPlayers, characterSentTo, emitHitPoints, emitSheetMarkChange, emitSheetRosterChange, emitTokensChanged, hpMaxBonuses, sheetReadByAll, sheetReadRule, withConcentrationSaveAsShown, withCurrentHp, withinMaximum } from '../services/sheetHp';
import { resendSheetNames } from '../services/sheetNames';
import { broadcastMapData } from '../websocket/shared';
import {
  characterForReader, clearGmNotes, hasGmNotes, isGmOf, sheetKeepingGmNotes, sheetWithoutGmNotes,
} from '../utils/gmNotes';
import { restedFromChase, sheetKeepingDowntime, sheetKeepingTravelFields } from '../utils/travelFields';
import { sheetKeepingAhead } from '../utils/aheadDice';
import { keepLasting } from '../utils/lastingChanges';
import { keepScoreParts } from '../utils/scoreParts';
import { changesOrigin, classReplaced, withOriginBonuses } from '../utils/originBonuses';
import { characterOptions } from './campaignCharacterOptions';
import { lastingChanges } from '../utils/rules/effects/lasting';
import { sayClosed } from '../services/lastingChanges';
import { forgetLevelTraining } from '../services/levelTraining';
import { restedWhileHeld } from '../services/calendar';
import { tellSecondLongRest } from '../services/longRest';
import { endNight, wakeOnDamage } from '../services/nightWatch';
import { cardState, closeForRest, restTaken, storeForRest, type HeldOffer } from '../services/restOffers';
import { campaignConcentrationMode } from '../websocket/handlers/characters';
import { resendInitiative } from '../websocket/handlers/initiative';
import { markDeathSaveRolled } from '../websocket/initiativeState';
import logger from '../utils/logger';
import { noteUnversionedWrite } from '../utils/unversionedWrite';
import { cutText } from '../utils/cutText';
import { readTokens, toJson, readJsonObject, sheetPortrait } from '../utils/prisma-json';
import { currentHpInPlay, extractCharacterHp, sameCharacterHp } from '../utils/characterHp';
import { DEAD_NOT_HEALED, deathSavesAfterHitPoints, deathSavesMode, effectiveMaxHitPoints, sheetIsDead, type DeathSaves } from '../utils/rules/hitPoints';
import { collectModifiers, hpMaxBonus, sheetSenses } from '../utils/rules/effects/evaluate';
import { isRaging } from '../utils/rules/effects/turn';
import { hitPointsFell, stirred } from '../services/idleTurn';
import { keptWithIt } from '../services/concentration';
import { forHit, hitOfSavedEnd, savedPutAside } from '../services/concentrationHits';
import { droppedForm, endForm, endFormsLeaving, formOf, formsLeft, withStoredForm } from '../services/transform';
import { migrateLegacySheetFields } from '../utils/sheetFieldMigrations';
import { attunementFullReason, curseBrokenReason, overAttuned, secondCopyAttuned, secondCopyReason } from '../utils/rules/itemUse';
import { withMapsLocked } from '../utils/mapTokens';
import { settleHitPoints, sheetOffAtZero } from '../services/bindingConditions';
import { hiddenSheetConditions, reconcileSheetConditions, sameConditions, sheetConditions, sheetKeepingHiddenConditions, sheetWithoutHiddenConditions, tokensFollowSheetConditions } from '../utils/sheetConditions';
import { systemsCompatible } from '../utils/gameSystemCompatibility';
import { classMinimums, longRestHeals, tableRulesOf } from '../utils/rules/tableRules';
import { heldOptions } from './campaignCharacterOptions';
import { heldClasses, listClasses } from './campaignClasses';
import { addedLevelUps, addsLevelUpOrClass, changesLevels, levelUpRefusal, optionalFeatureRefusal, sheetLevel } from '../utils/levelUpRules';
import { optionalRulesOf } from '../utils/rules/optionalRules';
import { holdOwnerCreates } from '../utils/ownerLimit';
import { getCharacterTemplate } from '../utils/character-templates';
import { FLEXIBLE_TEMPLATES } from '../utils/character-templates/flexible-templates';
import { normaliseGameSystem } from '../legacy/gameSystemAliases';
import { classesOf } from '../utils/sheetClasses';
import { isHorrorD100, sheetAsRead, sheetAsSent, sheetKeepingConversionRecord } from '../legacy/sheetConversion';
import { playsSheet } from '../utils/standIns';

const router = Router();

/** Whether the incoming sheet has a level-up entry the stored one lacks. */
const addsLevelUp = (stored: unknown, next: unknown): boolean =>
  addedLevelUps(readJsonObject(stored as Prisma.JsonValue), readJsonObject(next as Prisma.JsonValue)).length > 0;

/** Who asks, for the library's DM only entries, where the route knows their place in the character's campaign. */
const libraryReaderOf = (req: AuthenticatedRequest, isGm: boolean): LibraryReader => ({ ...libraryReader(req), isGm });

/** A sheet as its DM saves it: the items they added that cast a DM only spell, linked to it (services/itemLinks.ts). Anybody else's as it is. */
async function withItemSpellLinks(campaignId: string | null, editor: LibraryReader, stored: unknown, sheet: unknown): Promise<unknown> {
  const rows = (data: unknown) => { const list = (data as { inventory?: unknown } | null | undefined)?.inventory; return Array.isArray(list) ? list : []; };
  return rows(sheet).length > 0 ? { ...(sheet as object), inventory: await linkItemSpells(campaignId, editor, rows(stored), rows(sheet)) } : sheet;
}

/** How many levels the incoming sheet adds over the stored one (a new levelUps entry counts as 1). */
function fifthEditionLevelsGained(storedData: Prisma.JsonValue, nextData: unknown): number {
  const prev = readJsonObject(storedData);
  const next = readJsonObject(nextData as Prisma.JsonValue);
  const gained = sheetLevel(next) - sheetLevel(prev);
  return gained > 0 ? gained : addsLevelUp(storedData, nextData) ? 1 : 0;
}

/**
 * Whether an incoming 5E character sheet save increases the character's level
 * or appends a new level-up entry. Used to enforce Campaign.requireLevelUpApproval
 * (and clear Character.levelUpApproved once applied) and the level-up training rule.
 */
function isFifthEditionLevelUp(storedData: Prisma.JsonValue, nextData: unknown): boolean {
  return fifthEditionLevelsGained(storedData, nextData) > 0;
}

/** The campaign's table rules applied to the level-ups an incoming sheet adds (utils/levelUpRules.ts), for a player. Null if all are within the rules. */
async function levelUpRuleRefusal(campaignId: string, storedData: Prisma.JsonValue, nextData: unknown) {
  const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { rules: true, optionalRules: true } });
  const rules = tableRulesOf(campaign?.rules);
  const { multiclassing, optionalFeatures } = optionalRulesOf(campaign?.optionalRules);
  const stored = readJsonObject(storedData);
  const next = readJsonObject(nextData as Prisma.JsonValue);
  const judgesMinimums = multiclassing && rules.multiclassMinimums;
  // What a class of the campaign's library states itself (its minimums, its optional features), read from the list the level-up offers.
  const rows = judgesMinimums || !optionalFeatures ? (await listClasses(campaignId, { userId: '', isGm: false }, false, next)).classes : [];
  return levelUpRefusal(rules, multiclassing, stored, next, judgesMinimums ? classMinimums(rows) : undefined)
    ?? (optionalFeatures ? null : optionalFeatureRefusal(stored, next, rows));
}

/**
 * Tell a campaign's open pages that one of its characters came, went or was
 * deleted; they refetch the roster. Only to whom may read it whole (`userId`
 * is its owner): a player is not told of an NPC sheet (services/sheetHp.ts).
 * Never throws: the change is saved.
 */
async function announceCharacter(
  campaignId: string,
  action: 'character.assigned' | 'character.unassigned' | 'character.deleted',
  characterId: string,
  userId: string,
  npc?: boolean | null,
): Promise<void> {
  try {
    // campaignId as every roster.updated carries it: a page follows the event
    // only for its own campaign.
    const payload = { action, characterId, userId, campaignId };
    // `npc` for a sheet already deleted, whose mark the rule can no longer read.
    const sheet = { id: characterId, userId, ...(npc !== undefined && { npc }) };
    if (await sheetReadByAll(campaignId, sheet)) broadcastToCampaign(campaignId, 'roster.updated', payload);
    else await emitSheetRosterChange(getSocketInstance(), campaignId, sheet, payload);
  } catch (error) {
    logger.error('Failed to broadcast roster update', { err: error });
  }
  // A token bound to it names the sheet by where it now is (services/sheetHp.ts sheetIdsSentTo): sent again.
  await resendSheetNames(campaignId);
}

/** What a refused Flexible sheet answers, beside the list of its problems. */
const FLEXIBLE_SHEET_REFUSED = 'Character data does not match the Flexible sheet layout';

/**
 * The most characters one account may own, copies included. Each one can be
 * up to the 1 MB body limit. A player keeps a handful and a GM who builds
 * sheets for a table in advance a few dozen; 1,000 is far above either.
 */
export const MAX_CHARACTERS_PER_USER = 1000;
const CHARACTER_LIMIT_REACHED =
  `You already have ${MAX_CHARACTERS_PER_USER} characters, the most one account can. ` +
  'Delete one you no longer need to make room.';

/** Refused inside a create's transaction when the owner is at the ceiling. */
class CharacterLimitReached extends Error {}

/** Inside a create's transaction: refuse when the owner already has the most characters allowed. */
async function roomForCharacter(tx: Prisma.TransactionClient, userId: string): Promise<void> {
  await holdOwnerCreates(tx, 'characters', userId);
  if ((await tx.character.count({ where: { userId } })) >= MAX_CHARACTERS_PER_USER) {
    throw new CharacterLimitReached();
  }
}

/**
 * The mark (Character.npc) of a sheet entering a campaign, by who brings it: the GM's an NPC, a player's their
 * character, a spectator's (or anyone else's) unmarked, read by the owner's role as before.
 */
const markFor = (role: string | undefined): boolean | null => (role === 'GM' ? true : role === 'PLAYER' ? false : null);

/** The longest a character name may be, as the create and update schemas hold it. */
const MAX_CHARACTER_NAME_LENGTH = 200;
const COPY_SUFFIX = ' (Copy)';

/** A copy's name: the original's with " (Copy)", cut so the whole stays a name the editor can save. */
export function copyName(original: string): string {
  return `${cutText(original, MAX_CHARACTER_NAME_LENGTH - COPY_SUFFIX.length)}${COPY_SUFFIX}`;
}

/** The 400 body for a character of one game system joining a campaign of another. */
function gameSystemMismatch(characterSystem: string | null | undefined, campaignSystem: string | null | undefined) {
  return {
    error: 'Game System Mismatch',
    message: `Cannot assign a ${characterSystem ?? 'flexible'} character to a ${campaignSystem ?? 'flexible'} campaign. ` +
      'Character and campaign game systems must match.',
  };
}

/**
 * What the list returns for each character: everything but the sheet, which
 * GET /:id serves. The list is unpaged, and every sheet can be up to the 1 MB
 * body limit.
 */
const CHARACTER_SUMMARY_SELECT = {
  id: true,
  userId: true,
  campaignId: true,
  gameSystem: true,
  name: true,
  tokenImageUrl: true,
  createdAt: true,
  updatedAt: true,
  // The sheet viewer opened from the gallery reads the campaign's inspiration rule here.
  campaign: { select: { id: true, name: true, trackEncumbrance: true, inspirationAsPoints: true, inspirationEffect: true, advancement: true, automation: true, rules: true, optionalRules: true } },
} as const;

/**
 * Character Management Routes
 * Character Management
 */

/** The id of the character a `requestId` of this user makes, always the same one: the database then holds it once, over a restart too. */
function createdId(userId: string, requestId: string): string {
  const hex = createHash('sha256').update(JSON.stringify([userId, requestId])).digest('hex');
  // In the form of a version 8 UUID (RFC 9562), as every other id.
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/**
 * POST /api/characters
 * Create a new character
 * Requires: Authentication
 */
router.post('/', authenticated, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.session.userId!;

    const parsed = CreateCharacterSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Validation Error',
        message: parsed.error.issues[0]?.message ?? 'Invalid character data',
      });
    }
    const { name, data, tokenImageUrl, gameSystem, campaignId, npc, choiceChanges, requestId } = parsed.data;

    // Made before with this requestId: answered with that one, whatever else the request says.
    const ownId = requestId ? createdId(userId, requestId) : undefined;
    const madeBefore = async () => {
      const character = ownId ? await prisma.character.findFirst({ where: { id: ownId, userId } }) : null;
      if (!character) return null;
      return { message: 'Character created already', character: { ...characterForReader(character, await isGmOf(userId, character.campaignId)), ...classesOf(character.gameSystem, character.data) } };
    };
    const before = await madeBefore();
    if (before) return res.status(200).json(before);

    // Determine final gameSystem value
    let finalGameSystem = gameSystem;

    // Creating straight into a campaign. The membership has to be checked here
    // and updated below, because campaign membership is recorded in two places:
    // `Character.campaignId`, and the `characterIds` array on the member's
    // `CampaignMembership`. Nearly everything a player sees reads the second —
    // the roster is built from it, and services/permissions.ts asks it whether
    // a player may move a token. Writing only the column left a character that
    // was in the campaign but invisible in it, and whose own owner could not
    // move its token. POST /:id/assign has always written both; this mirrors it.
    let membershipToJoin: { userId: string; role: string } | null = null;

    if (campaignId) {
      const campaign = await prisma.campaign.findUnique({
        where: { id: campaignId },
        select: { gameSystem: true },
      });

      if (!campaign) {
        return res.status(404).json({
          error: 'Not Found',
          message: 'Campaign not found',
        });
      }

      membershipToJoin = await prisma.campaignMembership.findUnique({
        where: { userId_campaignId: { userId, campaignId } },
        select: { userId: true, role: true },
      });

      // A campaign the caller is not in answers as one that is not there.
      if (!membershipToJoin) {
        return res.status(404).json({
          error: 'Not Found',
          message: 'Campaign not found',
        });
      }

      const campaignSystem = campaign.gameSystem;
      if (!gameSystem) {
        finalGameSystem = campaignSystem;
      }

      // Created into a campaign, it joins it, so it is held to the rule that
      // assigning and accepting an invitation apply.
      if (!systemsCompatible(finalGameSystem, campaignSystem)) {
        return res.status(400).json(gameSystemMismatch(finalGameSystem, campaignSystem));
      }
    }

    // Put the name the user typed, and their display name, into the sheet
    // itself. The sheet blob carries its own name field separate from the
    // `name` column, and nothing joined the two — so a character created as
    // "Aldra" opened showing the factory placeholder "New Character" with an
    // empty player name. Done here rather than in the modal so it also covers
    // copying a template and any API client.
    const owner = await prisma.user.findUnique({
      where: { id: userId },
      select: { displayName: true },
    });
    // A Horror d100 sheet in the shape before 1.7.0, a character file an
    // older version exported among them, is converted to the rebuilt sheet.
    // A sheet in the shape of a version before 1.3.0 has its older fields
    // moved where the sheet reads them first, since validation drops them.
    // The conditions only the DM saw go while the sheet still says which they are: validation drops the marks.
    const sent = sheetWithoutHiddenConditions(sheetAsSent(finalGameSystem, data));
    const dataWithIdentity = applyIdentityToSheet(
      finalGameSystem,
      migrateLegacySheetFields(finalGameSystem, sent) as Record<string, unknown> | undefined,
      name,
      owner?.displayName ?? ''
    );
    // What gets stored: the schema's parsed output once validated, so a key
    // the sheet does not declare never reaches the database.
    let sheetData: unknown = dataWithIdentity;

    // Validate gameSystem if provided
    if (finalGameSystem !== undefined && finalGameSystem !== null) {
      // Validate character data against schema if gameSystem is specified
      const validationResult = validateCharacterData(finalGameSystem, dataWithIdentity);
      if (!validationResult.success) {
        return res.status(400).json({
          error: 'Validation Error',
          message: 'Character data does not match game system schema',
          validationErrors: validationResult.errors.issues.map((issue) => ({
            path: issue.path.join('.'),
            message: issue.message,
            code: issue.code,
          })),
        });
      }
      // A conversion record is kept as validated: the one this conversion
      // wrote, or the one the request carries, as a character file exported
      // from 1.7.0 does (legacy/sheetConversion.ts).
      // A form is the server's to write (services/transform.ts): a created or imported sheet brings none along.
      sheetData = sheetKeepingAhead(droppedForm(validationResult.data), null);
      if (finalGameSystem === 'FIFTH_EDITION') {
        sheetData = await withEffectsOnSave(null, sheetData, () => mappingRowsFor(campaignId ?? null, libraryReaderOf(req, membershipToJoin?.role === 'GM'), async () => []));
        // Before anything is worked out from the sheet: it names no DM only entry's book its maker may not see.
        const maker = libraryReaderOf(req, membershipToJoin?.role === 'GM');
        sheetData = await withTypedNames(campaignId ?? null, maker, null, sheetData);
        sheetData = await withoutForeignSources(campaignId ?? null, maker, null, sheetData);
        sheetData = await withItemSpellLinks(campaignId ?? null, maker, null, sheetData);
        // Its own lasting changes and items: an imported file is held to the maximum they leave, as a save is.
        sheetData = withinMaximum(sheetData, hpMaxBonus(sheetData));
      }
    } else if (data !== undefined) {
      // A Flexible sheet, checked as sent: the identity step above would turn
      // a string or a list into an object before it could be refused.
      const flexible = validateFlexibleSheet(data);
      if (!flexible.success) {
        return res.status(400).json({
          error: 'Validation Error',
          message: FLEXIBLE_SHEET_REFUSED,
          validationErrors: sheetIssues(flexible.errors),
        });
      }
      sheetData = flexible.data;
    }
    // The builder's picks (a Fighting Style, invocations), held to the rules the sheet's picker holds them to.
    if (choiceChanges) {
      if (finalGameSystem !== 'FIFTH_EDITION' || data === undefined) return res.status(400).json({ error: 'Validation Error', message: 'Choices go with a 5E sheet.' });
      const made = await choicesOnSave(campaignId || null, libraryReaderOf(req, await isGmOf(userId, campaignId || null)), sheetData, choiceChanges);
      if (!made.ok) return res.status(made.status).json({ error: 'Validation Error', message: made.error });
      sheetData = made.sheet;
    }

    // Normalize tokenImageUrl to full path if provided
    const normalizedTokenImageUrl = tokenImageUrl ? normalizeAssetUrl(tokenImageUrl, 'tokens') : null;

    // The image has to be one the caller may read. Storing an unchecked
    // reference is what let a member read a fellow member's private asset:
    // a character pointing at it counted as the campaign using it.
    if (!(await canReferenceAsset(normalizedTokenImageUrl, req.session.userId!))) {
      return res.status(403).json({ error: 'Forbidden', message: 'You do not have access to that image' });
    }
    // And only a token picture, which is what the sheet editors upload (isTokenPicture).
    if (!(await isTokenPicture(normalizedTokenImageUrl))) {
      return res.status(400).json({ error: 'Validation Error', message: TOKEN_IMAGE_NOT_A_TOKEN_PICTURE_MESSAGE });
    }
    // The sheet's portrait is checked the same way.
    const portrait = sheetPortrait(sheetData);
    if (!(await canReferenceAsset(portrait, req.session.userId!))) {
      return res.status(403).json({ error: 'Forbidden', message: 'You do not have access to that image' });
    }
    if (!(await isTokenPicture(portrait))) {
      return res.status(400).json({ error: 'Validation Error', message: TOKEN_IMAGE_NOT_A_TOKEN_PICTURE_MESSAGE });
    }

    // GM's Notes are written only by the GM of the campaign
    // the character is created in. Anyone else's are not stored.
    const isGm = await isGmOf(userId, campaignId || null);
    // The NPC mark (Character.npc) is the campaign GM's to give; a player's own is always a player's character.
    if (npc !== undefined && !isGm) {
      return res.status(403).json({ error: 'Forbidden', message: 'Only the DM of the campaign can mark a character as an NPC or a player character' });
    }
    if (!isGm) sheetData = sheetWithoutGmNotes(finalGameSystem ?? null, sheetData);
    // Library links only to rows the creator is shown where the character goes;
    // others (a character file from elsewhere) are dropped, the rows kept.
    sheetData = await dropUnknownLinks(finalGameSystem ?? null, campaignId || null, libraryReaderOf(req, isGm), sheetData) as typeof sheetData;

    // Both halves in one transaction. Written separately, a failure between
    // them would produce exactly the state this fixes: a character carrying a
    // campaignId that the campaign itself does not know about.
    const character = await prisma.$transaction(async (tx) => {
      await roomForCharacter(tx, userId);
      const created = await tx.character.create({
        data: {
          ...(ownId && { id: ownId }),
          userId,
          name,
          data: toJson(sheetData),
          tokenImageUrl: normalizedTokenImageUrl,
          campaignId: campaignId || null,
          gameSystem: finalGameSystem || null,
          // Made in a campaign: by its GM an NPC unless they say otherwise, by a player their character; a
          // spectator's is left unmarked, theirs and the GM's alone as before (services/sheetHp.ts).
          ...(campaignId && { npc: npc ?? markFor(membershipToJoin?.role) }),
        },
      });

      if (campaignId && membershipToJoin) await addToMemberCharacters(tx, userId, campaignId, created.id);

      return created;
    }).catch(async (error: unknown) => {
      // Two of one requestId at once: the other one made it.
      const other = await madeBefore();
      if (!other) throw error;
      res.status(200).json(other);
      return null;
    });
    if (!character) return;

    // The campaign's open pages bring the new character into their roster.
    if (campaignId) await announceCharacter(campaignId, 'character.assigned', character.id, userId);

    return res.status(201).json({
      message: 'Character created successfully',
      // With its classes, as the list gives each row, so the list is right without reading again.
      character: { ...characterForReader(character, isGm), ...classesOf(character.gameSystem, character.data) },
    });
  } catch (error) {
    if (error instanceof CharacterLimitReached) {
      return res.status(400).json({ error: 'Validation Error', message: CHARACTER_LIMIT_REACHED });
    }
    logger.error('Error creating character', { err: error });
    return res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to create character.',
    });
  }
});

/**
 * GET /api/characters
 * List all characters owned by the authenticated user, without their sheets
 * (GET /:id returns one with its sheet).
 * Requires: Authentication
 */
router.get('/', authenticated, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.session.userId!;

    const characters = await prisma.character.findMany({
      where: { userId },
      // The sheet is read here for its classes alone and not sent (classesOf).
      select: { ...CHARACTER_SUMMARY_SELECT, data: true },
      orderBy: {
        createdAt: 'desc',
      },
    });

    return res.status(200).json({ characters: characters.map(({ data, ...summary }) => ({ ...summary, ...classesOf(summary.gameSystem, data) })) });
  } catch (error) {
    logger.error('Error fetching characters', { err: error });
    return res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to fetch characters.',
    });
  }
});

/**
 * GET /api/characters/templates/:gameSystem/:templateName
 * Get a specific character template for a game system
 * Requires: Authentication
 * NOTE: This route MUST come before GET /:id to avoid route conflicts
 */
router.get(
  '/templates/:gameSystem/:templateName',
  authenticated,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const { templateName } = req.params;
      // A system's value from an older version is read as its new one.
      const gameSystem = normaliseGameSystem(req.params.gameSystem) ?? req.params.gameSystem;

      // Handle flexible templates (no game system)
      if (!gameSystem || gameSystem === 'null' || gameSystem === 'undefined') {
        // Only the names defined there: the list is a plain object, so
        // `constructor` or `__proto__` would otherwise find an inherited one.
        const template = Object.hasOwn(FLEXIBLE_TEMPLATES, templateName)
          ? FLEXIBLE_TEMPLATES[templateName]()
          : undefined;

        if (!template) {
          return res.status(404).json({
            error: 'Template Not Found',
            message: `Template '${templateName}' not found for flexible characters`,
          });
        }

        return res.status(200).json({
          message: 'Template retrieved successfully',
          ...template,
        });
      }

      // Validate game system
      if (!isSupportedGameSystem(gameSystem)) {
        return res.status(400).json({ error: 'Validation Error', message: GAME_SYSTEM_NOT_SUPPORTED });
      }

      // Get the template
      const template = getCharacterTemplate(gameSystem, templateName);

      return res.status(200).json({
        message: 'Template retrieved successfully',
        ...template,
      });
    } catch (error) {
      logger.error('Error fetching character template', { err: error });
      return res.status(500).json({
        error: 'Internal Server Error',
        message: 'Failed to fetch character template.',
      });
    }
  }
);

/**
 * GET /api/characters/:id
 * Get a specific character
 * Requires: Authentication
 * Authorization: Character owner OR campaign GM (if character is in a campaign)
 */
router.get('/:id', authenticated, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.session.userId!;
    const { id } = req.params;

    const character = await prisma.character.findUnique({
      where: { id },
      include: {
        campaign: {
          select: {
            id: true,
            name: true,
            requireLevelUpApproval: true,
            trackEncumbrance: true,
            inspirationAsPoints: true,
            inspirationEffect: true,
            advancement: true,
            automation: true,
            rules: true,
            optionalRules: true,
          },
        },
        user: {
          select: {
            id: true,
            displayName: true,
            avatarUrl: true,
            // SECURITY: never embed `email` — this endpoint can be hit by
            // any campaign member viewing another player's character.
          },
        },
      },
    });

    if (!character) {
      return res.status(404).json({
        error: 'Not Found',
        message: 'Character not found',
      });
    }

    // The reader's place in the character's campaign: whether they may read
    // it there, and whether they are its GM, who alone is sent
    // the GM's Notes.
    const membership = character.campaignId
      ? await prisma.campaignMembership.findUnique({
          where: {
            userId_campaignId: {
              userId,
              campaignId: character.campaignId,
            },
          },
        })
      : null;
    const isGm = membership?.role === 'GM';

    // Check authorization: who plays it can always view
    if (playsSheet(userId, character)) {
      return res.status(200).json({ character: await characterSentTo(character, isGm) });
    }

    // If character is in a campaign, check if requester is a campaign member
    // All campaign members can VIEW characters, but only owner/GM can EDIT
    // Any campaign member (GM, player or spectator) can view characters in
    // the campaign, while the owner is still a member of it.
    // An NPC sheet only to whom may read it whole; its hit points reach a
    // player who may have them through the roster and their events (services/sheetHp.ts).
    const reader = { userId, role: membership?.role };
    if (
      character.campaignId && membership && (await ownerStillIn(character.userId, character.campaignId))
      && (await sheetReadRule(character.campaignId, [character], [reader])).whole(reader, character)
    ) {
      // A link to a hidden library item reaches only whom it is shown (services/itemLinks.ts).
      const sent = isGm ? character : await withoutHiddenLinks(character.campaignId, character, userId);
      return res.status(200).json({ character: await characterSentTo(sent, isGm, userId) });
    }

    // Anyone else is answered as if it were not there.
    return res.status(404).json({
      error: 'Not Found',
      message: 'Character not found',
    });
  } catch (error) {
    logger.error('Error fetching character', { err: error });
    return res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to fetch character.',
    });
  }
});

/**
 * GET /api/characters/:id/validate
 * Validate character data against game system schema
 * Requires: Authentication
 * Authorization: Character owner only
 */
router.get('/:id/validate', authenticated, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.session.userId!;
    const { id } = req.params;

    const character = await prisma.character.findUnique({
      where: { id },
      select: {
        id: true,
        userId: true,
        gameSystem: true,
        campaignId: true,
        data: true,
      },
    });

    if (!character) {
      return res.status(404).json({
        error: 'Not Found',
        message: 'Character not found',
      });
    }

    if (!(await mayReadCharacter(character, userId))) {
      return res.status(404).json({
        error: 'Not Found',
        message: 'Character not found',
      });
    }

    // Only character owner can validate (prevent info leakage)
    if (character.userId !== userId) {
      return res.status(403).json({
        error: 'Forbidden',
        message: 'You do not have permission to validate this character',
      });
    }

    // The validator reports rather than throws; a bad sheet is a 200 with
    // the reasons, as documented, since asking is not an error.
    const system = character.gameSystem;
    // Judged on the sheet as its owner is sent it: a report on the GM's
    // Notes would tell a player something of what is written there, and a
    // Horror d100 sheet still in the shape before 1.7.0 is judged converted.
    // A Flexible character (no game system) is held to the Flexible layout.
    const sentSheet = sheetAsRead(system, character.data);
    const ownSheet = (await isGmOf(userId, character.campaignId))
      ? sentSheet
      : sheetWithoutGmNotes(system, sentSheet);
    const result = system
      ? validateCharacterData(system, ownSheet)
      : validateFlexibleSheet(ownSheet);
    if (result.success) {
      return res.status(200).json({ isValid: true });
    }
    return res.status(200).json({
      isValid: false,
      errors: result.errors.issues.map((issue) => ({
        path: issue.path.join('.') || 'root',
        message: issue.message,
        code: issue.code,
      })),
    });
  } catch (error) {
    logger.error('Error validating character', { err: error });
    return res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to validate character.',
    });
  }
});

/**
 * PUT /api/characters/:id
 * Update a character
 * Requires: Authentication
 * Authorization: Character owner OR campaign GM (if character is in a campaign)
 */
router.put('/:id', authenticated, undoableSheet(async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.session.userId!;
    const { id } = req.params;

    const parsed = UpdateCharacterSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Validation Error',
        message: parsed.error.issues[0]?.message ?? 'Invalid character data',
      });
    }
    const { name, data, tokenImageUrl, gameSystem, npc, rest, restOffer, healHitPoints, castEventId, updatedAt: loadedAt, choiceChanges } = parsed.data;

    // Find character first to check authorization
    const character = await prisma.character.findUnique({
      where: { id },
    });

    if (!character) {
      return res.status(404).json({
        error: 'Not Found',
        message: 'Character not found',
      });
    }

    if (!(await mayReadCharacter(character, userId))) {
      return res.status(404).json({
        error: 'Not Found',
        message: 'Character not found',
      });
    }

    // Check authorization: the owner, or the GM of the character's campaign.
    // A spectator in that campaign may not edit even their own character: a
    // token bound to it follows the sheet on every screen (its bar, its
    // downed fade, its picture), and spectators change nothing at the table.
    const membership = character.campaignId
      ? await prisma.campaignMembership.findUnique({
          where: { userId_campaignId: { userId, campaignId: character.campaignId } },
        })
      : null;
    if (membership?.role === 'SPECTATOR') {
      return res.status(403).json({
        error: 'Forbidden',
        message: 'Spectators cannot edit a character in this campaign',
      });
    }
    const isAuthorized =
      playsSheet(userId, character) ||
      (membership?.role === 'GM' && character.campaignId !== null && (await ownerStillIn(character.userId, character.campaignId)));
    // The GM of the character's campaign alone reads and writes
    // the GM's Notes.
    const isGm = membership?.role === 'GM';

    if (!isAuthorized) {
      return res.status(403).json({
        error: 'Forbidden',
        message: 'You do not have permission to edit this character',
      });
    }
    // A stand-in plays the character (utils/standIns.ts); its name, its picture and its levels stay its owner's.
    const standsIn = !isGm && character.userId !== userId;
    const ownersAlone = () => res.status(403).json({ error: 'Forbidden', code: 'STAND_IN', message: 'A stand-in plays the character. Its name, picture and levels are for its own player.' });
    const changedMeanwhile = () => res.status(409).json({
      error: 'Conflict',
      code: 'CHARACTER_CHANGED',
      message: 'This character was changed after you loaded it. Load it again and make your change on the new version.',
    });
    // Before what is refused a stand-in below: a name or a picture its player gave the sheet meanwhile is no change of the stand-in's.
    if (standsIn && loadedAt !== undefined && new Date(loadedAt).getTime() !== character.updatedAt.getTime()) return changedMeanwhile();
    if (standsIn && ((name !== undefined && name.trim() !== character.name) || (tokenImageUrl !== undefined && (tokenImageUrl ? normalizeAssetUrl(tokenImageUrl, 'tokens') : null) !== character.tokenImageUrl) || choiceChanges)) return ownersAlone();
    // The NPC mark (Character.npc) is the GM's of the character's campaign alone, never its owner's as a player.
    if (npc !== undefined && !isGm) {
      return res.status(403).json({ error: 'Forbidden', message: 'Only the DM of the campaign can mark a character as an NPC or a player character' });
    }

    // Prevent changing gameSystem after creation. Checked after the permission
    // check, so the answer tells a stranger nothing about the character.
    if (gameSystem !== undefined && gameSystem !== character.gameSystem) {
      return res.status(400).json({
        error: 'Bad Request',
        message: 'Cannot change game system after character creation. Create a new character instead.',
      });
    }

    const sheetSystem = character.gameSystem;

    // Validate the sheet against its game system's schema, or the Flexible
    // layout when it has none. What gets stored is the schema's parsed output,
    // so a key the sheet does not declare never reaches the database. A sheet
    // still carrying fields from before 1.3.0 has them moved where the sheet
    // reads them first, or that would drop their content before
    // `migrate:sheet-fields` could move it.
    // A Horror d100 sheet in the shape before 1.7.0, from a tab opened
    // before the upgrade or a script, is converted to the rebuilt sheet first.
    let sheetData: unknown = data;
    // The DM was sent every save: what they send is all there is.
    const sent = isGm ? sheetAsSent(sheetSystem, data) : sheetKeepingHiddenSaves(sheetAsSent(sheetSystem, data), character.data);
    if (sheetSystem && data !== undefined) {
      const validationResult = validateCharacterData(
        sheetSystem,
        migrateLegacySheetFields(sheetSystem, sent)
      );
      if (!validationResult.success) {
        return res.status(400).json({
          error: 'Validation Error',
          message: 'Character data does not match game system schema',
          validationErrors: validationResult.errors.issues.map((issue) => ({
            path: issue.path.join('.'),
            message: issue.message,
            code: issue.code,
          })),
        });
      }
      sheetData = validationResult.data;
      if (sheetSystem === 'FIFTH_EDITION') {
        const editor = libraryReaderOf(req, isGm);
        sheetData = await withEffectsOnSave(character.data, sheetData, () => mappingRowsFor(character.campaignId, editor, async () => [character.data]));
        // Before anything is worked out from the sheet, its choices first: a player's save names no DM only entry's book the stored sheet does not.
        sheetData = await withTypedNames(character.campaignId, editor, character.data, sheetData);
        sheetData = await withoutForeignSources(character.campaignId, editor, character.data, sheetData);
        sheetData = await withItemSpellLinks(character.campaignId, editor, character.data, sheetData);
      }
    } else if (data !== undefined) {
      const flexible = validateFlexibleSheet(data);
      if (!flexible.success) {
        return res.status(400).json({
          error: 'Validation Error',
          message: FLEXIBLE_SHEET_REFUSED,
          validationErrors: sheetIssues(flexible.errors),
        });
      }
      sheetData = flexible.data;
    }

    // The sheet carries the name and a picture as well. What the save leaves as it was read passes, also where the
    // sheet's name and the character's differed before; the stored one is read as its page and this save read it.
    if (standsIn && data !== undefined) {
      const stored = migrateLegacySheetFields(sheetSystem, sheetAsRead(sheetSystem, character.data)) as Record<string, unknown> | null;
      const sheetName = sheetNameFor(sheetSystem, sheetData as Record<string, unknown>);
      const renames = sheetName !== sheetNameFor(sheetSystem, stored) && sheetName !== character.name.trim();
      if (renames || (sheetPortrait(sheetData) || null) !== (sheetPortrait(stored) || null) || changesLevels(stored, sheetData) || changesOrigin(stored, sheetData)) return ownersAlone();
    }

    // Build update data
    const updateData: {
      name?: string;
      data?: Prisma.InputJsonValue;
      tokenImageUrl?: string | null;
      levelUpApproved?: boolean;
      npc?: boolean;
    } = {};
    if (npc !== undefined) updateData.npc = npc;

    // Level-up approval enforcement (Mistwarden, 2026-12-06):
    // When Campaign.requireLevelUpApproval is on, a player cannot apply a
    // level-up unless the GM has approved that character. Applying a level-up
    // always clears the per-character flag. The GM can always level up.
    const isLevelUp =
      sheetSystem === 'FIFTH_EDITION' &&
      data !== undefined &&
      isFifthEditionLevelUp(character.data, sheetData);
    let requireApprovalOnWrite = false;
    if (isLevelUp) {
      if (!isGm && character.campaignId !== null) {
        const campaignSettings = await prisma.campaign.findUnique({
          where: { id: character.campaignId },
          select: { requireLevelUpApproval: true, rules: true },
        });
        // The table rule: a level only once it is trained, at a price (services/downtime.ts). Nothing is used up, so a level undone may be taken again.
        if (tableRulesOf(campaignSettings?.rules).levelUpTraining && sheetLevel(readJsonObject(sheetData as Prisma.JsonValue)) > (character.trainedForLevel ?? 0)) {
          return res.status(403).json({
            error: 'Forbidden',
            code: 'LEVEL_UP_TRAINING_REQUIRED',
            message: 'This level needs training first. Your DM enters it under Days of downtime.',
          });
        }
        if (campaignSettings?.requireLevelUpApproval) {
          if (!character.levelUpApproved) {
            return res.status(403).json({
              error: 'Forbidden',
              code: 'LEVEL_UP_APPROVAL_REQUIRED',
              message: 'Level-up requires DM approval for this character.',
            });
          }
          // One approval buys one level.
          if (fifthEditionLevelsGained(character.data, sheetData) > 1) {
            return res.status(403).json({
              error: 'Forbidden',
              code: 'LEVEL_UP_ONE_LEVEL_ONLY',
              message: 'An approval covers one level at a time.',
            });
          }
          requireApprovalOnWrite = true;
        }
      }
      if (character.levelUpApproved) {
        updateData.levelUpApproved = false;
      }
    }
    // The table rules for hit points and new classes bind a player, as the approval does; the GM can always level up.
    // A new class is judged on any 5E save that adds one, a level-up entry or not.
    if (sheetSystem === 'FIFTH_EDITION' && data !== undefined && !isGm && character.campaignId !== null
      && addsLevelUpOrClass(readJsonObject(character.data), readJsonObject(sheetData as Prisma.JsonValue))) {
      const refusal = await levelUpRuleRefusal(character.campaignId, character.data, sheetData);
      if (refusal) return res.status(403).json(refusal);
    }
    // The picks a level-up brings (a Fighting Style, invocations), made as the sheet's picker makes them and kept in its entry.
    if (choiceChanges) {
      // Written into the level's own entry: without a new one they would go to the level before, and Undo take back the wrong one.
      if (!isLevelUp || !addsLevelUp(character.data, sheetData)) return res.status(400).json({ error: 'Validation Error', message: 'Choices are saved with a level-up, or through the choices route.' });
      const made = await choicesOnSave(character.campaignId, libraryReaderOf(req, isGm), sheetData, choiceChanges, true);
      if (!made.ok) return res.status(made.status).json({ error: 'Validation Error', message: made.error });
      sheetData = made.sheet;
    }
    // No attunement to a second copy of an item (SRD 5.1, Attunement): a player's save in a campaign is refused, the DM's never,
    // nor the owner's where there is no DM. Two stored before stay.
    if (sheetSystem === 'FIFTH_EDITION' && data !== undefined && !isGm && character.campaignId !== null) {
      const inventoryOf = (sheet: unknown) => (sheet as { inventory?: unknown } | null)?.inventory;
      const copy = secondCopyAttuned(inventoryOf(character.data), inventoryOf(sheetData));
      if (copy !== null) return res.status(403).json({ error: 'Forbidden', code: 'ATTUNED_TO_A_COPY', message: secondCopyReason(copy) });
      // Nor to more than three items, or what the sheet and the table's effects its player is shown make of it. More stored before stay.
      if (overAttuned(inventoryOf(character.data), inventoryOf(sheetData), 0)) {
        const applied = await effectsOn(character.campaignId, { targetCharacterId: id, targetTokenId: null }, false);
        const max = fifthEditionAttunementMax(sheetData, collectModifiers({ sheet: sheetData, applied }));
        if (overAttuned(inventoryOf(character.data), inventoryOf(sheetData), max)) {
          return res.status(403).json({ error: 'Forbidden', code: 'ATTUNEMENT_FULL', message: attunementFullReason(max) });
        }
      }
    }
    // Inspiration is stored as a count (Mistwarden, 2026-12-07). Without the
    // campaign's "Inspiration as points" (or outside a campaign) every write,
    // the GM's too, is clamped to one, the rules default.
    if (sheetSystem === 'FIFTH_EDITION' && data !== undefined) {
      const sheet = sheetData as { inspiration?: boolean | number };
      if (sheet.inspiration !== undefined) {
        const count = inspirationCount(sheet.inspiration);
        const asPoints = character.campaignId !== null && (await prisma.campaign.findUnique({
          where: { id: character.campaignId },
          select: { inspirationAsPoints: true },
        }))?.inspirationAsPoints === true;
        sheet.inspiration = asPoints ? count : Math.min(count, 1);
      }
    }
    // A player who was sent current hit points capped (services/sheetHp.ts) and saves them as they came keeps the stored ones.
    // A level-up adds one gain to the maximum and to what it was sent: the stored ones gain the same. Any other number is taken as typed.
    const capped = sheetSystem === 'FIFTH_EDITION' && data !== undefined ? await cappedForPlayers(character.campaignId, character) : null;
    if (capped !== null && !isGm) {
      const stored = (character.data as { hp: { current: number; maximum: number } }).hp;
      const sent = (sheetData as { hp?: { current?: unknown; maximum?: unknown } }).hp;
      if (typeof sent?.current === 'number' && typeof sent.maximum === 'number') {
        const step = sent.current - capped;
        if (step === 0 || step === sent.maximum - stored.maximum) sheetData = withCurrentHp(sheetData, stored.current + step);
      }
    }
    // Dead stays dead (utils/rules/hitPoints.ts sheetIsDead): a player's save raises no hit points while the sheet it leaves
    // still says dead. One that clears the counters is the Revive action; a level-up is kept, its hit points as they stood.
    if (sheetSystem === 'FIFTH_EDITION' && data !== undefined && sheetIsDead(character.data)) {
      type Dying = { hp?: { current?: unknown }; deathSaves?: unknown; exhaustionLevel?: unknown };
      const [stood, sheet] = [character.data as Dying, sheetData as Dying];
      const [was, now] = [stood.hp?.current, sheet.hp?.current];
      if (typeof was === 'number' && typeof now === 'number' && now > was && sheetIsDead({ ...sheet, hp: { ...sheet.hp, current: was } })) {
        if (isLevelUp) sheetData = withCurrentHp(sheetData, was);
        else if (!isGm) return res.status(403).json({ error: 'Forbidden', code: 'CHARACTER_DEAD', message: DEAD_NOT_HEALED });
      }
    }
    // Healing from 0 resets the death saves (utils/rules/hitPoints.ts), for a
    // save that sets hit points as a whole (the editor, update_character).
    // Only when the save leaves the counters as stored: a sheet that applied
    // the rule itself, or set them by hand, is kept as sent. Damage at 0 is
    // 0 to 0 here, which a whole sheet cannot tell from no change, so it is
    // the socket's and the sheet's own.
    if (sheetSystem === 'FIFTH_EDITION' && data !== undefined && character.campaignId !== null) {
      type Saves = { hp?: { current?: unknown }; deathSaves?: DeathSaves };
      const sheet = sheetData as Saves;
      const storedSheet = readJsonObject(character.data) as Saves;
      const before = storedSheet.hp?.current;
      const after = sheet.hp?.current;
      const same = (sheet.deathSaves?.successes ?? 0) === (storedSheet.deathSaves?.successes ?? 0)
        && (sheet.deathSaves?.failures ?? 0) === (storedSheet.deathSaves?.failures ?? 0);
      if (typeof before === 'number' && typeof after === 'number' && before <= 0 && after > 0 && same) {
        const campaign = await prisma.campaign.findUnique({ where: { id: character.campaignId }, select: { automation: true } });
        const reset = deathSavesAfterHitPoints({ before, after, damageThrough: 0 }, sheet.deathSaves, deathSavesMode(campaign?.automation));
        if (reset?.applied) sheet.deathSaves = reset.proposed;
      }
    }
    // The Equipment slots rule at Auto: a save that wears a second body armor keeps the one newly put on (utils/rules/fifthEdition.ts).
    if (sheetSystem === 'FIFTH_EDITION' && data !== undefined && character.campaignId !== null) {
      const worn = withOneBodyArmor(character.data, sheetData);
      if (worn !== sheetData) {
        const campaign = await prisma.campaign.findUnique({ where: { id: character.campaignId }, select: { automation: true } });
        if (equipSlotsMode(campaign?.automation) === 'auto') sheetData = worn;
      }
    }
    // "You can't ... concentrate on them while raging" (SRD 5.1, Rage): a save that starts a rage ends the concentration it still
    // holds where the campaign's concentration rule is on Auto; the effects it held end below, as for any dropped one.
    if (sheetSystem === 'FIFTH_EDITION' && data !== undefined && character.campaignId !== null
      && (sheetData as { concentration?: unknown }).concentration && isRaging(sheetData) && !isRaging(character.data)
      && (await campaignConcentrationMode(character.campaignId)) === 'auto') sheetData = withoutConcentration(sheetData);
    // A form is the server's (services/transform.ts): a whole sheet keeps the stored one, whatever it sent.
    const hpOf = (sheet: unknown) => (sheet as { hp?: Prisma.JsonValue } | null | undefined)?.hp;
    const namesHp = hpOf(sheetData) !== undefined;
    if (sheetSystem === 'FIFTH_EDITION' && data !== undefined) sheetData = withStoredForm(character.data, sheetData);
    // Run under the row's lock, in the transaction that writes the sheet: an effect that starts or ends meanwhile changes the
    // maximum, and what caps its sheet (services/effectFollow.ts) waits for the same lock.
    // Current hit points stay within the maximum the saved sheet leaves (services/sheetHp.ts withinMaximum): exhaustion 4, an
    // item that raised Constitution taken off. The stored ones are held to it as well, so what the maximum took is no damage.
    // The paladin's Sacred Weapon ends with the weapon it is on (services/weaponStates.ts).
    const weaponLetGo = sheetSystem === 'FIFTH_EDITION' && data !== undefined && sacredWeaponLetGo(character.data, sheetData);
    if (weaponLetGo) sheetData = withoutSacredWeapon(sheetData);
    // Hit points lost while concentrating owe a Constitution save, noted on the sheet for its prompt (utils/concentrationSaves.ts); a player's, by the number they were sent.
    const settlesHitPoints = sheetSystem === 'FIFTH_EDITION' && data !== undefined;
    // A long rest that asks for it is filled in this one save, to a maximum only the server knows: an answer lost on the way leaves
    // no half of a rest. A player's character at 0 hit points has no long rest (SRD 5.1); the DM may give one all the same.
    const restores = healHitPoints === true && rest === 'long' && settlesHitPoints && character.campaignId !== null && (isGm || (currentHpInPlay(hpOf(character.data)) ?? 1) > 0)
      && longRestHeals(tableRulesOf((await prisma.campaign.findUnique({ where: { id: character.campaignId }, select: { rules: true } }))?.rules).longRestHealing);
    // The exhaustion of a chase goes with a rest (services/chase.ts); once, however often the transaction runs.
    const chaseRest = rest && settlesHitPoints && character.campaignId !== null ? tableRulesOf((await prisma.campaign.findUnique({ where: { id: character.campaignId }, select: { rules: true } }))?.rules).chaseExhaustionRest : null;
    const beforeRest = sheetData;
    let scoreBonusesKept: string[] = [];
    // Another species or class brings other bonuses: what a player may have of them is the library's to say (utils/originBonuses.ts).
    const originRows = settlesHitPoints && !isGm && character.campaignId !== null && (changesOrigin(character.data, sheetData) || classReplaced(character.data, sheetData))
      // As the player may read it: a DM only species or class is none they can choose. The class the character has is there all the same.
      ? { species: (await characterOptions(character.campaignId, { userId, isGm: false }, false)).species, classes: (await listClasses(character.campaignId, { userId, isGm: false }, false, character.data)).classes } : null;
    const holdHitPoints = async (tx: Prisma.TransactionClient, storedData: Prisma.JsonValue) => {
      if (!settlesHitPoints) return;
      if (chaseRest && sheetData === beforeRest) sheetData = restedFromChase(sheetData, storedData, rest, chaseRest);
      // What the ability scores are made of (utils/scoreParts.ts): a player in a campaign changes the base, the DM the bonuses too.
      const scores = keepScoreParts(originRows ? withOriginBonuses(storedData, sheetData, originRows) : storedData, sheetData, isGm || character.campaignId === null);
      sheetData = scores.sheet;
      scoreBonusesKept = scores.putBack;
      // Only the DM gives or removes a lasting change (utils/lastingChanges.ts); in no campaign all of the sheet is its owner's.
      if (!isGm && character.campaignId !== null) sheetData = keepLasting(storedData, sheetData, rest);
      const { gameSystem, campaignId } = character;
      const bonus = campaignId !== null
        ? (await hpMaxBonuses(tx, campaignId, [{ id, gameSystem, data: sheetData }])).get(id)?.all ?? 0
        : hpMaxBonus(sheetData);
      sheetData = withConcentrationSaveAsShown(withinMaximum(character.data, bonus), withinMaximum(sheetData, bonus), capped, isGm);
      const maximum = (hpOf(sheetData) as { maximum?: unknown } | undefined)?.maximum;
      if (restores && typeof maximum === 'number') sheetData = withCurrentHp(sheetData, effectiveMaxHitPoints(maximum, bonus));
    };
    // Curses (services/itemCurses.ts), against the sheet stored now, its row locked: a player's save keeps the ones shown and
    // breaks free of none, and one that attunes or puts on an item may reveal its curse. The name of the item it may not give up.
    let curses: CursesOnSave | null = null;
    const holdCurses = async (tx: Prisma.TransactionClient, storedData: Prisma.JsonValue): Promise<string | null> => {
      if (!settlesHitPoints) return null;
      curses = await cursesOnSave(tx, { campaignId: character.campaignId, characterId: id, dm: isGm, owner: playsSheet(userId, character) }, storedData, sheetData);
      if (curses.broken === null && (sheetData as { inventory?: unknown }).inventory !== undefined) sheetData = { ...(sheetData as object), inventory: curses.inventory };
      return curses.broken;
    };
    const cursed = (item: string) => res.status(403).json({ error: 'Forbidden', code: 'ITEM_CURSED', message: curseBrokenReason(item) });
    if (name !== undefined) updateData.name = name;
    // A save by anyone but the GM keeps the GM's Notes as stored,
    // whatever it sent for them.
    const keepsGmNotes = data !== undefined && !isGm && hasGmNotes(character.gameSystem);
    // Every save keeps the stored conversion record, whoever saves and
    // whatever the request sent for it, and writes none the stored sheet
    // does not have.
    const sheetToStore = (storedData: Prisma.JsonValue) => {
      // The form stored now: one that started or ended since the read above is not put back.
      // Dice rolled ahead of time are the server's too (utils/aheadDice.ts), and over with a long rest.
      const kept = sheetSystem === 'FIFTH_EDITION' ? sheetKeepingAhead(withStoredForm(storedData, sheetData), storedData, rest) : sheetData;
      const form = restores ? formOf(storedData) : null;
      const formed = form ? { ...(kept as object), hp: { ...(hpOf(kept) as object), form: { ...form, current: form.maximum } } } : kept;
      // Hit points the save did not name came with the form read above: where that form is over, its end wrote newer ones.
      if (!namesHp && hpOf(formed) !== undefined && !formOf(storedData)) Object.assign(formed as object, { hp: hpOf(storedData) });
      const withRecord = sheetKeepingConversionRecord(sheetSystem, formed, storedData);
      // A 5E save that does not name the food count and its like keeps the stored ones: an older client drops them.
      // Which conditions only the DM sees is the server's to say (utils/sheetConditions.ts).
      const travelled = sheetSystem === 'FIFTH_EDITION' ? sheetKeepingTravelFields(withRecord, storedData) : withRecord;
      const whole = sheetSystem === 'FIFTH_EDITION' ? sheetKeepingHiddenConditions(isGm ? travelled : sheetKeepingDowntime(travelled, storedData), storedData, isGm) : withRecord;
      return keepsGmNotes ? sheetKeepingGmNotes(character.gameSystem, whole, storedData) : whole;
    };
    if (data !== undefined) {
      updateData.data = toJson(sheetToStore(character.data));
    }

    // Keep the `name` column in step with the name typed on the sheet.
    //
    // A character carries its name twice — the column, which the gallery, the
    // roster and the editor's title bar read, and a field inside the sheet blob,
    // which is what the sheet's own input edits. Renaming on the sheet updated
    // only the blob, so everything outside the sheet went on showing the name
    // the character was created with. The sheet is the thing the user typed
    // into, so it wins; an explicit `name` in the request still takes priority.
    // A stand-in's save never renames: a sheet name that differed before stays only the sheet's.
    if (!standsIn && name === undefined && data !== undefined && character.gameSystem) {
      const sheetName = sheetNameFor(character.gameSystem, sheetData as Record<string, unknown>);
      if (sheetName && sheetName !== character.name) {
        updateData.name = sheetName;
      }
    }
    if (tokenImageUrl !== undefined) {
      // Normalize tokenImageUrl to full path (or null), and check what is stored
      const normalizedTokenImageUrl = tokenImageUrl ? normalizeAssetUrl(tokenImageUrl, 'tokens') : null;
      // The picture already on the sheet may be sent back as it is.
      if (!(await canReferenceAsset(normalizedTokenImageUrl, req.session.userId!, character.tokenImageUrl))) {
        return res.status(403).json({ error: 'Forbidden', message: 'You do not have access to that image' });
      }
      if (!(await isTokenPicture(normalizedTokenImageUrl, character.tokenImageUrl))) {
        return res.status(400).json({ error: 'Validation Error', message: TOKEN_IMAGE_NOT_A_TOKEN_PICTURE_MESSAGE });
      }
      updateData.tokenImageUrl = normalizedTokenImageUrl;
    }
    if (data !== undefined) {
      // The sheet's portrait, as the token picture above; the stored one may be sent back.
      const portrait = sheetPortrait(sheetData);
      const storedPortrait = sheetPortrait(character.data);
      if (!(await canReferenceAsset(portrait, req.session.userId!, storedPortrait))) {
        return res.status(403).json({ error: 'Forbidden', message: 'You do not have access to that image' });
      }
      if (!(await isTokenPicture(portrait, storedPortrait))) {
        return res.status(400).json({ error: 'Validation Error', message: TOKEN_IMAGE_NOT_A_TOKEN_PICTURE_MESSAGE });
      }
    }

    // A library link the stored sheet does not have must be to a row the editor
    // is shown, or a player could read a hidden item by linking to it.
    if (data !== undefined) {
      const linkRefusal = await refuseUnknownLinks(sheetSystem, character.campaignId, libraryReaderOf(req, isGm), sheetData, character.data);
      if (linkRefusal) return res.status(400).json({ error: 'Validation Error', message: linkRefusal });
    }

    // A concentration save answered with this save (real dice), or the end of a failed one: kept with the hit it is for, for the DM's Undo.
    const mayAnswer = settlesHitPoints && character.campaignId !== null && rest === undefined && !hitPointsFell(character.data, sheetData) && isRaging(sheetData) === isRaging(character.data);
    const answers = mayAnswer ? await hitOfSavedEnd(character.campaignId!, id, character.data, sheetData, isGm ? () => true : openSave) : null;
    const withHit = <T>(work: () => Promise<T>): Promise<T> => forHit(character.campaignId!, answers, work, true);

    const withCampaign = { campaign: { select: { id: true, name: true, requireLevelUpApproval: true, trackEncumbrance: true, inspirationAsPoints: true, inspirationEffect: true, advancement: true, automation: true, rules: true, optionalRules: true } } } as const;
    let updatedCharacter;
    // A rest closes the card the DM's rest sent for it, under the row's lock: one card is one rest (services/restOffers.ts).
    const rests = rest !== undefined && settlesHitPoints && character.campaignId !== null ? { kind: rest, campaignId: character.campaignId } : null;
    let restCard: HeldOffer | null = null;
    const card = async (db: Parameters<typeof cardState>[0]) => (restOffer === undefined ? 'open' : rests ? cardState(db, restOffer, id, rests.campaignId, rests.kind) : 'over');
    const notOffered = (state: 'taken' | 'over') => res.status(410).json(state === 'taken'
      ? { error: 'Gone', code: 'REST_TAKEN', message: 'This rest was taken already. It counts once.' }
      : { error: 'Gone', code: 'REST_NOT_OFFERED', message: 'The DM no longer offers this rest. Nothing was changed.' });
    const before = await card(prisma);
    if (before !== 'open') return notOffered(before);
    // Without the version it was loaded from, the save is written over whatever is stored, as before (utils/unversionedWrite.ts).
    if (loadedAt === undefined) noteUnversionedWrite('PUT /api/characters/:id', { userId, userAgent: req.get('user-agent') });
    if (loadedAt !== undefined) {
      // Saved only if the character is still the version the caller loaded.
      // Checked in the write itself, so a change landing after the read above
      // is caught too. Without it, a sheet open while the GM took hit points
      // put the old number back on its next save.
      const { count, held, over } = await withHit(() => prisma.$transaction(async (tx): Promise<{ count: number; held: string | null; over?: 'taken' | 'over' }> => {
        if (settlesHitPoints) {
          await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${id} FOR UPDATE`;
          const fresh = await tx.character.findUniqueOrThrow({ where: { id }, select: { data: true, updatedAt: true } });
          // Another version by now: the 409 below, whatever the save asks.
          if (fresh.updatedAt.getTime() !== new Date(loadedAt).getTime()) return { count: 0, held: null };
          const state = await card(tx);
          if (state !== 'open') return { count: 0, held: null, over: state };
          await holdHitPoints(tx, fresh.data);
          const held = await holdCurses(tx, fresh.data);
          if (held !== null) return { count: 0, held };
          updateData.data = toJson(sheetToStore(character.data));
        }
        const { count } = await tx.character.updateMany({
          where: {
            id,
            updatedAt: new Date(loadedAt),
            ...(requireApprovalOnWrite ? { levelUpApproved: true } : {}),
          },
          data: updateData,
        });
        if (count > 0) await curses?.written(tx);
        if (count > 0 && rests) restCard = await storeForRest(tx, rests.campaignId, id, rests.kind);
        return { count, held: null };
      }));
      if (over) return notOffered(over);
      if (held !== null) return cursed(held);
      if (count === 0) return changedMeanwhile();
      updatedCharacter = await prisma.character.findUniqueOrThrow({ where: { id }, include: withCampaign });
    } else if (keepsGmNotes || settlesHitPoints || (data !== undefined && isHorrorD100(sheetSystem)) || requireApprovalOnWrite) {
      // Saved whatever changed in between, so the GM's notes and the
      // conversion record kept are the ones stored at the moment of the
      // write, under the row's lock: a GM's edit or the conversion of the
      // stored sheet landing after the read above is not put back.
      const txResult = await withHit(() => prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${id} FOR UPDATE`;
        const fresh = await tx.character.findUniqueOrThrow({ where: { id }, select: { data: true, levelUpApproved: true } });
        if (requireApprovalOnWrite && !fresh.levelUpApproved) {
          return null;
        }
        await holdHitPoints(tx, fresh.data);
        const held = await holdCurses(tx, fresh.data);
        if (held !== null) return held;
        const written = await tx.character.update({
          where: { id },
          data: data === undefined ? updateData : { ...updateData, data: toJson(sheetToStore(fresh.data)) },
          include: withCampaign,
        });
        await curses?.written(tx);
        if (rests) restCard = await storeForRest(tx, rests.campaignId, id, rests.kind);
        return written;
      }));
      if (typeof txResult === 'string') return cursed(txResult);
      if (!txResult) {
        return res.status(403).json({
          error: 'Forbidden',
          code: 'LEVEL_UP_APPROVAL_REQUIRED',
          message: 'Level-up requires DM approval for this character.',
        });
      }
      updatedCharacter = txResult;
    } else {
      updatedCharacter = await prisma.character.update({
        where: { id },
        data: updateData,
        include: withCampaign,
      });
    }

    if (settlesHitPoints && character.campaignId !== null && (castEventId || rest)) {
      const { campaignId } = character;
      let freed = false;
      await bestEffort('combat.castSlot', async () => { if (rest) await forgetRestedSlots(campaignId, id, character.data, sheetData); else freed = await noteCastSlot(getSocketInstance(), campaignId, castEventId!, id, character.data, sheetData); });
      // The DM had taken the cast back already: the answer holds the sheet with its slot free.
      if (freed) updatedCharacter = await prisma.character.findUniqueOrThrow({ where: { id }, include: withCampaign });
    }

    if (mayAnswer) await bestEffort('concentration.hit', () => savedPutAside(character.campaignId!, id, character.data, sheetData));

    // A concentration the sheet no longer holds ends every effect it held, on every character and token (services/effects.ts). One
    // that moved to another spell or was cast again ends those of the spell it held before. The effects of a cast made through a combat
    // event are on before the sheet is saved (the client sends the request first): effectsOfConcentration leaves those of the cast this
    // save belongs to. A script that applies an effect first by hand loses it, as before.
    if (sheetSystem === 'FIFTH_EDITION' && data !== undefined && updatedCharacter.campaignId) {
      const campaignId = updatedCharacter.campaignId;
      const concentrating = (sheet: unknown) => !!(sheet as { concentration?: unknown } | null)?.concentration;
      const moved = concentrationChange(character.data, sheetData);
      if (concentrating(character.data) && (!concentrating(sheetData) || moved)) {
        const ended: EndedRow[] = [];
        const held = moved ? { campaignId, id: { in: await effectsOfConcentration(campaignId, id, character.data, sheetData) } } : { campaignId, concentrationOf: id };
        await withHit(async () => {
          await afterLifecycle(campaignId, 'concentration ended', await endRows(prisma, held, ended));
          // The save says what the sheet concentrates on now: a spell cast again keeps its new concentration.
          await clearEffectConditions(ended, { concentration: false });
          await keptWithIt(campaignId, id);
        });
      }
    }

    if (rests) {
      closeForRest(rests.campaignId, id, rests.kind, restCard);
      await restTaken(rests.campaignId, updatedCharacter, rests.kind, restCard);
      if (rests.kind === 'long') await restedWhileHeld(rests.campaignId, id);
      // A long rest of a player's character: the night that waited is over. Not by a card: a broken night sends none, so it is an earlier one's. Nor while its hour is the DM's: the date would jump for the player.
      if (rests.kind === 'long' && restOffer === undefined && updatedCharacter.npc !== true) await endNight(rests.campaignId, { held: false });
    }

    // A second long rest within 24 hours is told to the DM (services/longRest.ts); of one the DM passed, they were asked.
    if (sheetSystem === 'FIFTH_EDITION' && data !== undefined && updatedCharacter.campaignId && !isGm && !restCard) await tellSecondLongRest(updatedCharacter.campaignId, updatedCharacter.name, character.data, sheetData);

    // Lasting changes this save ended (a rest's) go from the DMs' open card of them, as those the DM ends do.
    if (sheetSystem === 'FIFTH_EDITION' && data !== undefined && updatedCharacter.campaignId) {
      const kept = new Set(lastingChanges(updatedCharacter.data).map((e) => e.id));
      const over = lastingChanges(character.data).map((e) => e.id).filter((entry) => !kept.has(entry));
      if (over.length > 0) await sayClosed(updatedCharacter.campaignId, id, over);
    }

    if (weaponLetGo && updatedCharacter.campaignId) {
      const { campaignId } = updatedCharacter;
      await bestEffort('states.sacredWeapon', () => endSacredWeapon(getSocketInstance(), campaignId, id));
    }

    // A concentration spell cast again from the sheet ends the areas of the cast before (services/areaConcentration.ts).
    if (sheetSystem === 'FIFTH_EDITION' && data !== undefined && updatedCharacter.campaignId) {
      const campaignId = updatedCharacter.campaignId;
      await bestEffort('areas.recast', async () => {
        const before = await areasOfRecast(campaignId, id, character.data, sheetData);
        if (before.length) await endAreas(getSocketInstance(), campaignId, before);
      });
    }

    // Hit points a save lowered are damage (services/idleTurn.ts).
    if (sheetSystem === 'FIFTH_EDITION' && data !== undefined && updatedCharacter.campaignId) {
      if (hitPointsFell(character.data, updatedCharacter.data)) {
        stirred(updatedCharacter.campaignId, { characterId: id });
        // Awake (services/nightWatch.ts), and the answer holds the sheet as it is then.
        if (await wakeOnDamage(updatedCharacter.campaignId, id)) updatedCharacter = await prisma.character.findUniqueOrThrow({ where: { id }, include: withCampaign });
      }
    }

    // To 0 hit points, or up from it: unconscious or awake (services/bindingConditions.ts), and the answer holds the sheet as it is then.
    if (sheetSystem === 'FIFTH_EDITION' && data !== undefined && updatedCharacter.campaignId
      && await settleHitPoints(updatedCharacter.campaignId, id, extractCharacterHp(sheetSystem, readJsonObject(character.data))?.current ?? null)) {
      updatedCharacter = await prisma.character.findUniqueOrThrow({ where: { id }, include: withCampaign });
    }

    // A map token stores its own COPY of the character's image, taken when it
    // was placed — there is no Token table, tokens live as JSON on the map. So
    // changing the sheet's token image left every placed token showing the old
    // picture until the GM removed and re-added it.
    //
    // This has to happen here rather than from the client: `imageUrl` is a
    // GM-only field on PUT /maps/:id/tokens/:tokenId, so a player editing their
    // own character would be refused.
    //
    // Only the image is synced. A token's NAME is deliberately left alone: the
    // GM may have renamed it ("Aldra (charmed)", or A/B for duplicates) and
    // silently overwriting that on the player's next save would be its own bug.
    //
    // The 5E sheet's darkvision rides the same visit, as the tokens' sight in
    // the map's squares. Only a GM of the map's campaign writes it, whoever
    // owns the character: `sightRadius` decides what the server sends a
    // player, which is why the token route keeps it GM-only, and the owner
    // may save this sheet. A player's change stays on the sheet for the GM to
    // apply. Only a change in this save is applied, so a GM's own override on
    // one token stands until the sheet value changes again.
    let tokensChanged = false;
    const campaignsWithChangedTokens = new Set<string>();
    const imageChanged =
      updateData.tokenImageUrl !== undefined &&
      updateData.tokenImageUrl !== character.tokenImageUrl;
    // The senses the sheet gives, its features' among them (Darkvision 60, a
    // feature's blindsight): its own `darkvisionFeet` or a `sense` modifier,
    // the farthest (utils/rules/effects/evaluate.ts sheetSenses). Each token
    // field follows only the senses this save changed. One that waits for a
    // state is left out: nothing would take it off the token as the state ends.
    const sensesOf = (sheet: unknown) => {
      const senses = sheetSenses(sheet, undefined, true);
      return { sightRadius: senses.darkvision, blindsightRadius: senses.blindsight, truesightRadius: senses.truesight };
    };
    const senseFeet: Partial<Record<'sightRadius' | 'blindsightRadius' | 'truesightRadius', number>> = {};
    if (data !== undefined && sheetSystem === 'FIFTH_EDITION') {
      const [after, before] = [sensesOf(sheetData), sensesOf(character.data)];
      for (const field of ['sightRadius', 'blindsightRadius', 'truesightRadius'] as const) if (after[field] !== before[field]) senseFeet[field] = after[field];
    }
    const sensesChanged = Object.keys(senseFeet).length > 0;
    if (imageChanged || sensesChanged) {
      try {
        // Maps are found by the binding itself — a token carrying this
        // `characterId` — rather than by the character's own `campaignId`.
        //
        // Scoping by campaignId silently missed most of the cases it needed to
        // cover, because a character reaches a mismatched state easily:
        // unassigning it nulls `campaignId` and leaves its tokens where they
        // were, a character with tokens in two campaigns can only point at one
        // of them, and a GM placing a player's character writes the token's
        // `characterId` without touching the character. In every one of those
        // the player saw their new picture on the sheet while the token kept the
        // old one, and only removing and re-adding the token helped.
        //
        // `@>` is jsonb containment, so this is one indexable query rather than
        // reading every map in the campaign.
        const boundMaps = await prisma.$queryRaw<
          Array<{ id: string; campaignId: string; tokens: Prisma.JsonValue }>
        >`
          SELECT id, "campaignId", tokens
          FROM "Map"
          WHERE tokens @> ${JSON.stringify([{ characterId: updatedCharacter.id }])}::jsonb
        `;

        // Whose tokens this edit may repaint. The owner's: every campaign
        // bound to the character, except one where the owner is only a
        // spectator, since spectators change nothing at the table and this is
        // the one write of theirs that would otherwise reach it. A GM editing
        // a player's character: only the campaigns that GM runs. The tokens a
        // character left in another campaign are that campaign's, and its GM
        // did not choose the picture.
        const editorRoles = new Map(
          (await prisma.campaignMembership.findMany({
            where: { userId, campaignId: { in: boundMaps.map((m) => m.campaignId) } },
            select: { campaignId: true, role: true },
          })).map((m) => [m.campaignId, m.role])
        );
        const isOwner = character.userId === userId;
        const mayRepaint = (campaignId: string) =>
          isOwner ? editorRoles.get(campaignId) !== 'SPECTATOR' : editorRoles.get(campaignId) === 'GM';

        const mayResight = (campaignId: string) => editorRoles.get(campaignId) === 'GM';

        for (const map of boundMaps) {
          const repaint = imageChanged && mayRepaint(map.campaignId);
          const resight = sensesChanged && mayResight(map.campaignId);
          if (!repaint && !resight) continue;
          // Rewritten from the list as it is under the map's lock, like every
          // other write to a map's tokens; the list the query above returned
          // only says which maps to visit.
          const written = await withMapsLocked([map.id], async (tx) => {
            const fresh = await tx.map.findUniqueOrThrow({ where: { id: map.id }, select: { tokens: true, feetPerSquare: true } });
            // Plain feet over the map's scale, within the token schema's bounds.
            const squares = (feet: number) => Math.min(TokenSightRadiusSchema.maxValue ?? 200, Math.max(0, feet / (fresh.feetPerSquare || 5)));
            const sight = resight ? Object.entries(senseFeet).map(([field, feet]) => [field as keyof typeof senseFeet, squares(feet!)] as const) : [];
            let painted = false;
            let sighted = false;
            const nextTokens = readTokens(fresh.tokens).map((token) => {
              if (token?.characterId !== updatedCharacter.id) return token;
              let next = token;
              if (repaint) {
                painted = true;
                next = { ...next, imageUrl: updateData.tokenImageUrl ?? '' };
              }
              for (const [field, value] of sight) {
                if ((token[field] ?? 0) === value) continue;
                sighted = true;
                next = { ...next, [field]: value };
              }
              return next;
            });
            if (!painted && !sighted) return null;
            const row = await tx.map.update({ where: { id: map.id }, data: { tokens: toJson(nextTokens) } });
            return { row, painted, sighted };
          });

          // Either change is a token change: the `character.updated` below
          // has a page showing a prepared map refetch it.
          if (written) {
            tokensChanged = true;
            campaignsWithChangedTokens.add(map.campaignId);
          }
          if (written?.sighted) {
            // As the token route re-sends a sight change: the map again, as
            // each member may see it, since a token's sight decides what its
            // player is sent. broadcastMapData sends nothing for a map the
            // table is not on.
            try {
              await broadcastMapData(getSocketInstance(), map.campaignId, written.row);
            } catch (err) {
              logger.warn('Map not re-sent to the table after a sheet darkvision change; the change stands', { err, mapId: map.id });
            }
          }
        }
      } catch (error) {
        // The character update itself already succeeded and is what the user
        // asked for; a failure to repaint tokens must not fail the request.
        logger.error('Failed to sync tokens after character update', { err: error });
      }
    }

    // Mistwarden, 2026-12-05: a change to the conditions the sheet records
    // reaches every token coupled to it (utils/sheetConditions.ts), whoever
    // saved, since the token's are a copy of the sheet's.
    if (
      data !== undefined &&
      updatedCharacter.campaignId &&
      !(sameConditions(sheetConditions(sheetSystem, sheetAsRead(sheetSystem, character.data)), sheetConditions(sheetSystem, updatedCharacter.data))
        && sameConditions(hiddenSheetConditions(character.data), hiddenSheetConditions(updatedCharacter.data)))
    ) {
      try {
        if ((await tokensFollowSheetConditions(updatedCharacter.id)).length > 0) {
          tokensChanged = true;
          campaignsWithChangedTokens.add(updatedCharacter.campaignId);
        }
      } catch (error) {
        // The sheet is saved, as the token sync above.
        logger.error('Failed to sync token conditions after character update', { err: error });
      }
    }

    // A death save counted by hand on the pips, on the character's own turn, is that turn's save (or the one owed from a turn Next Round passed over): the prompt goes.
    if (data !== undefined && updatedCharacter.campaignId && updatedCharacter.gameSystem === 'FIFTH_EDITION') {
      const counts = (sheet: unknown) => (sheet as { deathSaves?: DeathSaves } | null)?.deathSaves;
      const [was, now] = [counts(character.data), counts(updatedCharacter.data)];
      const added = (now?.successes ?? 0) > (was?.successes ?? 0) || (now?.failures ?? 0) > (was?.failures ?? 0);
      const marked = added ? markDeathSaveRolled(updatedCharacter.campaignId, updatedCharacter.id) : 'notTurn';
      if (marked === 'marked' || marked === 'owed') campaignsWithChangedTokens.add(updatedCharacter.campaignId);
    }

    // A combatant bound to this character shows the token's picture, which
    // the sync above may just have changed.
    for (const affectedCampaignId of campaignsWithChangedTokens) {
      await resendInitiative(affectedCampaignId);
    }

    // Broadcast character update to campaign if character is in a campaign,
    // and its owner is still a member there: a character a removal left
    // naming the campaign is not that table's to read.
    const sheetCampaignId =
      updatedCharacter.campaignId && (await ownerStillIn(updatedCharacter.userId, updatedCharacter.campaignId))
        ? updatedCharacter.campaignId
        : null;
    if (sheetCampaignId) {
      try {
        await emitCharacterUpdated(sheetCampaignId, updatedCharacter, {
          characterId: updatedCharacter.id,
          userId,
          // Lets the map refetch only when a token actually changed, rather
          // than on every sheet save — HP edits broadcast through here too.
          tokensChanged,
        });

        // Hit points additionally go out as `character.hp.updated`, the narrow
        // event the campaign screen's HP cache is built on — it feeds both the
        // roster cards and the HP bars drawn on map tokens.
        //
        // Until this was added, only the roster's own +/- control emitted it,
        // from a WebSocket handler. Editing HP on the sheet took this route
        // instead, so the new value reached the database and the broadcast above
        // but never the cache, and the campaign screen went on showing the old
        // number until the page was refreshed and the roster refetched.
        //
        // Sent only when the value really moved: every roster card and token bar
        // re-renders on this, and most sheet saves do not touch hit points.
        const previousHp = extractCharacterHp(
          updatedCharacter.gameSystem,
          readJsonObject(character.data)
        );
        const currentHp = extractCharacterHp(
          updatedCharacter.gameSystem,
          readJsonObject(updatedCharacter.data)
        );
        // The maximum moves with exhaustion 4 and a Constitution item as well, the stored hit points standing still.
        const maximumMoved = sheetSystem === 'FIFTH_EDITION' && hpMaxBonus(character.data) !== hpMaxBonus(updatedCharacter.data);
        if (currentHp && (maximumMoved || !sameCharacterHp(previousHp, currentHp))) {
          await emitHitPoints(getSocketInstance(), sheetCampaignId, updatedCharacter.id);
        }
      } catch (error) {
        logger.error('Failed to broadcast character update', { err: error });
        // Don't fail the request if broadcast fails
      }
    }

    // The save stands by now: whose curse showed itself, or may have.
    const { told } = (curses as CursesOnSave | null) ?? { told: [] };
    if (sheetCampaignId && told.length > 0) {
      await tellCurses(sheetCampaignId, updatedCharacter, told);
      if (told.some(({ event }) => event === 'revealed')) await tellSecretsChanged(sheetCampaignId, id);
    }
    if (sheetCampaignId && sheetSystem === 'FIFTH_EDITION' && data !== undefined) await tellDeath(sheetCampaignId, id, character.data, updatedCharacter.data);

    // A campaign whose map holds a token for this character still needs to
    // repaint it, even when the character does not belong to that campaign —
    // which is the ordinary case once `campaignId` is null, and the reason the
    // token used to sit on the old picture until it was removed and re-added.
    //
    // The sheet itself is deliberately NOT sent here. Membership of the
    // character's campaign is what entitles someone to read it, and these
    // campaigns are by definition not that one; they get the id and the fact
    // that a token moved on, which is all a repaint needs, and only who is
    // sent a token of it (services/sheetHp.ts emitTokensChanged).
    try {
      for (const affectedCampaignId of campaignsWithChangedTokens) {
        if (affectedCampaignId === sheetCampaignId) continue;
        await emitTokensChanged(getSocketInstance(), affectedCampaignId, updatedCharacter);
      }
    } catch (error) {
      logger.error('Failed to broadcast token repaint', { err: error });
    }
    // Marked NPC or player's character anew: who reads it changed, so those who read it now, or did before, refetch.
    if (sheetCampaignId && npc !== undefined && npc !== character.npc) {
      await bestEffort('Announcing a changed NPC mark', () => emitSheetMarkChange(getSocketInstance(), sheetCampaignId, updatedCharacter, character.npc, npc));
      // Whom its tokens name it to changed too (services/sheetHp.ts sheetIdsSentTo).
      await resendSheetNames(sheetCampaignId);
      await syncStandIns(sheetCampaignId);
      await bestEffort('zones after a changed NPC mark', () => zonesAfterCharacter(getSocketInstance(), sheetCampaignId, updatedCharacter.id));
    }

    return res.status(200).json({
      message: 'Character updated successfully',
      character: await characterSentTo(updatedCharacter, isGm),
      ...(scoreBonusesKept.length > 0 && { scoreBonusesKept }),
    });
  } catch (error) {
    logger.error('Error updating character', { err: error });
    return res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to update character.',
    });
  }
}));

/**
 * POST /api/characters/:id/foretold/spend  { value }
 * Spends one foretold d20 (utils/foretold.ts) outside a table roll: on someone else's roll, or by a sheet with no table.
 * Takes one occurrence of `value` out of the stored list under the row's lock; refuses a value the sheet does not hold.
 * Authorization: the character's owner, or the GM of its campaign; not a spectator; a 5E sheet.
 */
router.post('/:id/foretold/spend', authenticated, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.session.userId!;
    const value = (req.body as { value?: unknown } | undefined)?.value;
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 20) {
      return res.status(400).json({ error: 'Validation Error', message: 'value must be a whole number from 1 to 20' });
    }
    const character = await prisma.character.findUnique({ where: { id: req.params.id }, select: { userId: true, campaignId: true, gameSystem: true } });
    const membership = character?.campaignId
      ? await prisma.campaignMembership.findUnique({ where: { userId_campaignId: { userId, campaignId: character.campaignId } } })
      : null;
    const mine = playsSheet(userId, character && { id: req.params.id, userId: character.userId });
    const gmOf = membership?.role === 'GM' && !!character?.campaignId && (await ownerStillIn(character.userId, character.campaignId));
    // Anyone else is answered as if it were not there.
    if (!character || (!mine && !gmOf) || membership?.role === 'SPECTATOR') {
      return res.status(404).json({ error: 'Not Found', message: 'Character not found' });
    }
    if (character.gameSystem !== 'FIFTH_EDITION') {
      return res.status(400).json({ error: 'Validation Error', message: 'Foretold rolls are for 5E characters only' });
    }
    const taken = await prisma.$transaction((tx) => removeForetold(tx, req.params.id, value));
    if (!taken.ok) return res.status(taken.status).json({ error: taken.status === 404 ? 'Not Found' : 'Validation Error', message: taken.error });
    const updated = taken.character;
    if (updated.campaignId && (await ownerStillIn(updated.userId, updated.campaignId))) {
      await emitCharacterUpdated(updated.campaignId, updated, { characterId: updated.id, userId, tokensChanged: false });
    }
    return res.status(200).json({ character: await characterSentTo(updated, membership?.role === 'GM', userId) });
  } catch (error) {
    logger.error('Error spending a foretold roll', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to spend the foretold roll.' });
  }
});

/**
 * POST /api/characters/:id/granted-dice/spend  { index, die, from, featureName, kind?, drop?, copies? }
 * Spends one die granted to the character (rules/fifthEdition.ts GrantedDie) outside a table roll: by a sheet with no table,
 * which rolls the die itself. Takes `grantedDice[index]` off the sheet under the row's lock when it is still that die;
 * refuses one the sheet does not hold there, or one that names the rolls it fits (Guidance: checks) when `kind` is not one
 * (utils/featureSpend.ts). With `drop: true` the die is given up instead (its time is over), whatever rolls it fits; `copies`,
 * the number of like dice the caller saw, refuses a drop sent twice.
 * Authorization: the character's owner, or the GM of its campaign; not a spectator; a 5E sheet.
 */
router.post('/:id/granted-dice/spend', authenticated, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.session.userId!;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const { index, die, from, featureName } = body;
    if (
      typeof index !== 'number' || !Number.isInteger(index) || index < 0
      || typeof die !== 'number' || !GRANT_DIE_SIDES.includes(die)
      || typeof from !== 'string' || !from || typeof featureName !== 'string' || !featureName
    ) {
      return res.status(400).json({ error: 'Validation Error', message: `index (a whole number), die (${GRANT_DIE_SIDES.join(', ')}), from and featureName (text) are required` });
    }
    const character = await prisma.character.findUnique({ where: { id: req.params.id }, select: { userId: true, campaignId: true, gameSystem: true } });
    const membership = character?.campaignId
      ? await prisma.campaignMembership.findUnique({ where: { userId_campaignId: { userId, campaignId: character.campaignId } } })
      : null;
    const mine = playsSheet(userId, character && { id: req.params.id, userId: character.userId });
    const gmOf = membership?.role === 'GM' && !!character?.campaignId && (await ownerStillIn(character.userId, character.campaignId));
    // Anyone else is answered as if it were not there.
    if (!character || (!mine && !gmOf) || membership?.role === 'SPECTATOR') {
      return res.status(404).json({ error: 'Not Found', message: 'Character not found' });
    }
    if (character.gameSystem !== 'FIFTH_EDITION') {
      return res.status(400).json({ error: 'Validation Error', message: 'Granted dice are for 5E characters only' });
    }
    const taken = await prisma.$transaction((tx) => takeGrantedDie(tx, req.params.id, index, { die, from, featureName }, body.drop === true ? undefined : typeof body.kind === 'string' ? body.kind : null, body.drop === true && typeof body.copies === 'number' ? body.copies : undefined));
    if (!taken.ok) return res.status(taken.status).json({ error: taken.status === 404 ? 'Not Found' : 'Validation Error', message: taken.error });
    const updated = taken.character;
    if (updated.campaignId && (await ownerStillIn(updated.userId, updated.campaignId))) {
      await emitCharacterUpdated(updated.campaignId, updated, { characterId: updated.id, userId, tokensChanged: false });
    }
    return res.status(200).json({ character: await characterSentTo(updated, membership?.role === 'GM', userId) });
  } catch (error) {
    logger.error('Error spending a granted die', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to spend the granted die.' });
  }
});

/**
 * POST /api/characters/:id/inspiration/give  { to }
 * Hands one Inspiration of this character to `to`, a player's 5E character of the same campaign (utils/featureSpend.ts).
 * Authorization: who plays the giving character, or the GM of its campaign; not a spectator. Spending one is an ordinary
 * sheet save.
 */
router.post('/:id/inspiration/give', authenticated, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.session.userId!;
    const to = (req.body as { to?: unknown } | undefined)?.to;
    if (typeof to !== 'string' || !to || to === req.params.id) {
      return res.status(400).json({ error: 'Validation Error', message: 'to must name another character' });
    }
    const select = { userId: true, campaignId: true, gameSystem: true, npc: true } as const;
    const character = await prisma.character.findUnique({ where: { id: req.params.id }, select });
    const campaignId = character?.campaignId ?? null;
    const membership = campaignId
      ? await prisma.campaignMembership.findUnique({ where: { userId_campaignId: { userId, campaignId } } })
      : null;
    const mine = playsSheet(userId, character && { id: req.params.id, userId: character.userId });
    const gmOf = membership?.role === 'GM' && !!campaignId && (await ownerStillIn(character!.userId, campaignId));
    // Anyone else is answered as if it were not there.
    if (!character || !campaignId || !membership || membership.role === 'SPECTATOR' || (!mine && !gmOf)) {
      return res.status(404).json({ error: 'Not Found', message: 'Character not found' });
    }
    // A player character alone receives it: an NPC sheet, or one of another campaign, is not there to a giver.
    const target = await prisma.character.findFirst({ where: { id: to, campaignId, gameSystem: 'FIFTH_EDITION' }, select });
    const owner = target && target.npc !== true
      ? await prisma.campaignMembership.findUnique({ where: { userId_campaignId: { userId: target.userId, campaignId } }, select: { role: true } })
      : null;
    if (owner?.role !== 'PLAYER' || character.gameSystem !== 'FIFTH_EDITION') {
      return res.status(404).json({ error: 'Not Found', message: 'Character not found' });
    }
    const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { inspirationAsPoints: true } });
    const given = await prisma.$transaction((tx) => passInspiration(tx, req.params.id, to, campaign?.inspirationAsPoints === true));
    if (!given.ok) return res.status(given.status).json({ error: given.status === 404 ? 'Not Found' : 'Validation Error', message: given.error });
    for (const sheet of [given.from, given.to]) {
      await bestEffort('character.updated after giving Inspiration', () => emitCharacterUpdated(campaignId, sheet, { characterId: sheet.id, userId, tokensChanged: false }));
    }
    return res.status(200).json({ character: await characterSentTo(given.from, membership.role === 'GM', userId) });
  } catch (error) {
    logger.error('Error giving Inspiration', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to give the Inspiration.' });
  }
});

/**
 * POST /api/characters/:id/feature-dice/spend  { use: 'die' | 'extraD20', featureIndex, featureName, kind, picks? }
 * Pays for a feature's dice action ('die', rules/fifthEdition.ts DieAction) or a use that rolls an extra d20 ('extraD20')
 * outside a table roll: by a sheet with no table, which rolls the die itself. Answers the character and, for 'die', what
 * the action rolls or adds (`{ do, sides, flat }`; `picks`: how many times it takes its number, 1 where not given). `kind` is the roll it is for (attack, check, save or damage).
 * Authorization: the character's owner, or the GM of its campaign; not a spectator; a 5E sheet.
 */
router.post('/:id/feature-dice/spend', authenticated, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.session.userId!;
    const { use, featureIndex, featureName, kind, picks = 1 } = (req.body ?? {}) as Record<string, unknown>;
    if (
      (use !== 'die' && use !== 'extraD20') || typeof featureIndex !== 'number' || !Number.isInteger(featureIndex) || featureIndex < 0 || featureIndex > 1000
      || typeof featureName !== 'string' || !featureName || featureName.length > 1000 || typeof kind !== 'string' || !(REROLL_ROLL_KINDS as readonly string[]).includes(kind)
      || typeof picks !== 'number' || !Number.isInteger(picks) || picks < 1 || picks > DIE_PICKS_MAX
    ) {
      return res.status(400).json({ error: 'Validation Error', message: `use ('die' or 'extraD20'), featureIndex (a whole number), featureName (text) and kind (${REROLL_ROLL_KINDS.join(', ')}) are required` });
    }
    const character = await prisma.character.findUnique({ where: { id: req.params.id }, select: { userId: true, campaignId: true, gameSystem: true } });
    const membership = character?.campaignId
      ? await prisma.campaignMembership.findUnique({ where: { userId_campaignId: { userId, campaignId: character.campaignId } } })
      : null;
    const mine = playsSheet(userId, character && { id: req.params.id, userId: character.userId });
    const gmOf = membership?.role === 'GM' && !!character?.campaignId && (await ownerStillIn(character.userId, character.campaignId));
    // Anyone else is answered as if it were not there.
    if (!character || (!mine && !gmOf) || membership?.role === 'SPECTATOR') {
      return res.status(404).json({ error: 'Not Found', message: 'Character not found' });
    }
    if (character.gameSystem !== 'FIFTH_EDITION') {
      return res.status(400).json({ error: 'Validation Error', message: 'Feature uses are for 5E characters only' });
    }
    let rolls: { do: string; sides: number | undefined; flat: number | undefined } | undefined;
    let taken;
    if (use === 'die') {
      const found = await dieActionOf(req.params.id, featureIndex, featureName, kind, picks);
      if (!found.ok) return res.status(found.status).json({ error: found.status === 404 ? 'Not Found' : 'Validation Error', message: found.error });
      rolls = { do: found.action.do, sides: found.sides, flat: found.flat };
      taken = await prisma.$transaction((tx) => takeDieCost(tx, req.params.id, featureIndex, featureName, { do: found.action.do, sides: found.sides, flat: found.flat }, picks));
    } else {
      taken = await prisma.$transaction((tx) => takeExtraD20Use(tx, req.params.id, featureIndex, featureName, kind));
    }
    if (!taken.ok) return res.status(taken.status).json({ error: taken.status === 404 ? 'Not Found' : 'Validation Error', message: taken.error });
    const updated = taken.character;
    if (updated.campaignId && (await ownerStillIn(updated.userId, updated.campaignId))) {
      await emitCharacterUpdated(updated.campaignId, updated, { characterId: updated.id, userId, tokensChanged: false });
    }
    return res.status(200).json({ character: await characterSentTo(updated, membership?.role === 'GM', userId), ...(rolls && { die: rolls }) });
  } catch (error) {
    logger.error('Error spending a feature die', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to spend the feature die.' });
  }
});

/**
 * POST /api/characters/:id/feature-sync  { dryRun? }
 * Brings the character's features up to the instance's and the SRD's mappings (services/featureMappings.ts,
 * rules/effects/resync.ts): `{ changes, unmapped, otherConflicts }`, and the character where it changed; the items' effects with it. A dry run
 * writes nothing. Authorization: the character's owner, or the GM of its campaign; not a spectator; a 5E sheet.
 */
router.post('/:id/feature-sync', authenticated, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.session.userId!;
    const parsed = FeatureSyncSchema.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ error: 'Validation Error', message: 'dryRun must be true or false' });
    const access = await syncAccess(req.params.id, userId);
    if (!access.ok) return res.status(access.status).json({ error: access.status === 404 ? 'Not Found' : 'Validation Error', message: access.error });
    const dryRun = parsed.data.dryRun === true;
    const outcome = await syncFeatures(req.params.id, libraryReaderOf(req, access.isGm), dryRun);
    if (!outcome.ok) return res.status(outcome.status).json({ error: outcome.status === 404 ? 'Not Found' : 'Validation Error', message: outcome.error });
    const updated = outcome.character;
    if (updated?.campaignId && (await ownerStillIn(updated.userId, updated.campaignId))) {
      const campaignId = updated.campaignId;
      await bestEffort('character.updated after a feature re-sync', () => emitCharacterUpdated(campaignId, updated, { characterId: updated.id, userId, tokensChanged: false }));
    }
    return res.status(200).json({ dryRun, ...outcome.result, ...(updated && { character: await characterSentTo(updated, access.isGm, userId) }) });
  } catch (error) {
    logger.error('Error re-syncing features', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to re-sync the features.' });
  }
});

/**
 * GET /api/characters/:id/library
 * What the sheet has of the library's DM only entries (services/heldEntries.ts): its classes, subclasses, species,
 * backgrounds and feats as the library's lists carry them, and the feature mappings of what it has. The lists leave these
 * out for everyone but the campaign's DM and an administrator. Nearly always empty.
 * Authorization: whoever may read the sheet whole, as GET /:id; a sheet of another system has none.
 */
router.get('/:id/library', authenticated, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const reader = libraryReader(req);
    const sheet = await sheetForReader(req.params.id, reader);
    if (!sheet) return res.status(404).json({ error: 'Not Found', message: 'Character not found' });
    if (sheet.gameSystem !== 'FIFTH_EDITION') return res.json({ classes: [], subclasses: [], species: [], backgrounds: [], feats: [], mappings: [] });
    const { data, campaignId } = sheet;
    const here: LibraryReader = { ...reader, isGm: sheet.isGm };
    const readsText = here.isGm || here.isAdmin === true || (campaignId
      ? (await prisma.campaign.findUnique({ where: { id: campaignId }, select: { playersReadImportedTexts: true } }))?.playersReadImportedTexts === true
      : await readsInstanceText(req));
    const player: LibraryReader = { userId: reader.userId, isGm: false };
    const [classes, options, all, open] = await Promise.all([
      heldClasses(campaignId, here, data),
      heldOptions(campaignId, here, readsText, data),
      choiceRowsFor(campaignId, player, data),
      mappingRowsFor(campaignId, player, async () => []),
    ]);
    const openKeys = new Set(open.map((m) => `${m.kind}:${m.owner}:${m.name}`));
    return res.json({ ...classes, ...options, mappings: all.filter((m) => !openKeys.has(`${m.kind}:${m.owner}:${m.name}`)) });
  } catch (error) {
    logger.error('Error reading the library entries of a sheet', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to read the library entries of the sheet.' });
  }
});

/**
 * GET /api/characters/:id/choices[?class=&level=]
 * The character's choices (rules/effects/choices.ts): each feature that lets it choose from a list, with its picks, how
 * many are still open and the options with their prerequisites. With `class` and `level`, also `levelUp`: what taking
 * that class to that level opens, for the level-up's choice step.
 * Authorization: the character's owner, or the GM of its campaign; not a spectator; a 5E sheet.
 */
router.get('/:id/choices', authenticated, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const query = ChoicesQuerySchema.safeParse(req.query);
    if (!query.success) return res.status(400).json({ error: 'Validation Error', message: query.error.issues[0]?.message ?? 'class (text) and level (1 to 20) go together' });
    const access = await syncAccess(req.params.id, req.session.userId!, 'Choices');
    if (!access.ok) return res.status(access.status).json({ error: access.status === 404 ? 'Not Found' : 'Validation Error', message: access.error });
    const { class: className, level } = query.data;
    const listed = await listChoices(req.params.id, libraryReaderOf(req, access.isGm), className && level ? { className, level } : undefined);
    if (!listed.ok) return res.status(listed.status).json({ error: 'Not Found', message: listed.error });
    const { ok: _ok, ...body } = listed;
    return res.status(200).json(body);
  } catch (error) {
    logger.error('Error listing choices', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to list the choices.' });
  }
});

/**
 * POST /api/characters/:id/choices  { action: 'pick', feature, option, detail? } | { action: 'unpick', feature, option }
 *   | { action: 'swap', feature, out, option, detail? } | { action: 'learn', feature, option, spellId } | { action: 'forget', feature, option, spell }
 *   | { action: 'imbue', feature, option, item?: { index, name } }: a picked option put into an item, or taken out of the one it is in
 *   | { changes: [...] }: a picker's whole draft, these changes of one choice made in order and written as one, or (one refused) none.
 * Picks an option of a choice (its count, its group and its prerequisites checked), takes one back (refused while
 * another pick needs it), or replaces one known by another where the choice allows it (one per class level). The pick
 * is written as a feature entry the effect engine reads. Answers the character, the choice as it now stands, and for a
 * pick the spells the option lets the character learn (`learn`, as the level-up's spell step reads it). `learn` writes one
 * such spell (a library spell the campaign shows, by id) into the sheet's spells and onto the pick; `forget` takes one back.
 * Authorization: the character's owner, or the GM of its campaign; not a spectator; a 5E sheet.
 */
router.post('/:id/choices', authenticated, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.session.userId!;
    const into = ImbueSchema.safeParse(req.body ?? {});
    const parsed = into.success ? into : ChoiceRequestSchema.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ error: 'Validation Error', message: "action ('pick', 'unpick', 'swap', 'learn' or 'forget'), feature and option are required; a swap names out too, learn a spellId, forget a spell; or changes: a list of these of one choice" });
    const access = await syncAccess(req.params.id, userId, 'Choices');
    if (!access.ok) return res.status(access.status).json({ error: access.status === 404 ? 'Not Found' : 'Validation Error', message: access.error });
    const outcome = into.success ? await imbue(req.params.id, libraryReaderOf(req, access.isGm), into.data) : await changeChoice(req.params.id, libraryReaderOf(req, access.isGm), parsed.data as ChoiceRequest);
    if (!outcome.ok) return res.status(outcome.status).json({ error: outcome.status === 404 ? 'Not Found' : 'Validation Error', message: outcome.error });
    const updated = outcome.character;
    if (updated.campaignId && (await ownerStillIn(updated.userId, updated.campaignId))) {
      const campaignId = updated.campaignId;
      await bestEffort('character.updated after a choice', () => emitCharacterUpdated(campaignId, updated, { characterId: updated.id, userId, tokensChanged: false }));
    }
    return res.status(200).json({ character: await characterSentTo(updated, access.isGm, userId), choice: outcome.view, ...(outcome.learn !== undefined && { learn: outcome.learn }) });
  } catch (error) {
    logger.error('Error changing a choice', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to change the choice.' });
  }
});

/**
 * DELETE /api/characters/:id
 * Delete a character
 * Requires: Authentication
 * Authorization: Character owner only
 */
router.delete('/:id', authenticated, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.session.userId!;
    const { id } = req.params;

    const character = await prisma.character.findUnique({
      where: { id },
    });

    if (!character) {
      return res.status(404).json({
        error: 'Not Found',
        message: 'Character not found',
      });
    }

    if (!(await mayReadCharacter(character, userId))) {
      return res.status(404).json({
        error: 'Not Found',
        message: 'Character not found',
      });
    }

    // Only owner can delete
    if (character.userId !== userId) {
      return res.status(403).json({
        error: 'Forbidden',
        message: 'Only the character owner can delete this character',
      });
    }

    // A form ends first, as every other way ends it (services/transform.ts): the bound tokens look as they did, its row ends.
    if (character.campaignId && formOf(character.data)) {
      const formCampaign = character.campaignId;
      await bestEffort('the form of a deleted character', async () => { await endForm(getSocketInstance(), formCampaign, id, 'ended'); });
    }

    // Off every member's list as it goes, so no list names a character that
    // is not there, and the campaign's open pages take it off their roster.
    const { deletedFrom, effects } = await prisma.$transaction(async (tx) => {
      const held = await holdCharacter(tx, id);
      await removeFromEveryMemberCharacters(tx, id);
      // The effects on it would go with it (the database's cascade), and the casters who held them would never hear.
      const effects = await endEffectsLeaving(tx, { id });
      await tx.character.delete({ where: { id } });
      return { deletedFrom: held?.campaignId ?? null, effects };
    });
    if (deletedFrom) await announceCharacter(deletedFrom, 'character.deleted', id, userId, character.npc);
    await effectsLeft(effects);

    return res.status(200).json({
      message: 'Character deleted successfully',
    });
  } catch (error) {
    logger.error('Error deleting character', { err: error });
    return res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to delete character.',
    });
  }
});

/**
 * POST /api/characters/:id/assign
 * Assign a character to a campaign (or unassign if campaignId is null/empty)
 * Requires: Authentication
 * Authorization: Character owner only
 * Validation: User must be a member of the target campaign (if assigning)
 */
router.post('/:id/assign', authenticated, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.session.userId!;
    const { id } = req.params;
    const { campaignId } = req.body;

    // A campaign id, or null, "" or nothing to unassign.
    if (campaignId !== undefined && campaignId !== null && typeof campaignId !== 'string') {
      return res.status(400).json({
        error: 'Validation Error',
        message: 'campaignId must be a campaign id, or null to unassign',
      });
    }

    const character = await prisma.character.findUnique({
      where: { id },
    });

    if (!character) {
      return res.status(404).json({
        error: 'Not Found',
        message: 'Character not found',
      });
    }

    if (!(await mayReadCharacter(character, userId))) {
      return res.status(404).json({
        error: 'Not Found',
        message: 'Character not found',
      });
    }

    const unassigning = !campaignId || campaignId === '';

    // The owner assigns and unassigns their character. The GM of the
    // campaign it is in may also take it out of that campaign, as the GM
    // guide says; it stays with its owner. A character still naming a
    // campaign its owner has left is the owner's alone, as for reading and
    // editing it. Nobody else may do either.
    if (character.userId !== userId) {
      const runsItsCampaign = unassigning && character.campaignId !== null
        && (await prisma.campaignMembership.findUnique({
          where: { userId_campaignId: { userId, campaignId: character.campaignId } },
          select: { role: true },
        }))?.role === 'GM'
        && (await ownerStillIn(character.userId, character.campaignId));
      if (!runsItsCampaign) {
        return res.status(403).json({
          error: 'Forbidden',
          message: unassigning
            ? 'Only the character owner, or the DM of its campaign, can take it out of a campaign'
            : 'Only the character owner can assign this character to a campaign',
        });
      }
    }
    const ownerId = character.userId;

    // While its campaign requires level-up approval or training (the table rule levelUpTraining), only that campaign's GM
    // may move a character out of it: otherwise a player could level it up
    // outside and assign it back.
    if (character.campaignId && (unassigning || campaignId !== character.campaignId)) {
      const current = await prisma.campaign.findUnique({
        where: { id: character.campaignId },
        select: { requireLevelUpApproval: true, rules: true },
      });
      const training = tableRulesOf(current?.rules).levelUpTraining;
      if ((current?.requireLevelUpApproval || training) && !(await isGmOf(userId, character.campaignId))) {
        return res.status(403).json({
          error: 'Forbidden',
          ...(current?.requireLevelUpApproval
            ? { code: 'LEVEL_UP_APPROVAL_LOCKED', message: 'Only the DM can take this character out of a campaign that requires level-up approval' }
            : { code: 'LEVEL_UP_TRAINING_LOCKED', message: 'Only the DM can take this character out of a campaign where level-ups need training' }),
        });
      }
    }

    // Handle unassignment (campaignId is null, empty string, or undefined)
    if (unassigning) {
      // Out of the campaign the character is in as it stands under its lock,
      // and off the owner's list there, whoever asked.
      const { updatedCharacter, leftCampaignId, effects, forms } = await prisma.$transaction(async (tx) => {
        const held = await holdCharacter(tx, id);
        const leftCampaignId = held?.campaignId ?? null;
        const forms = await endFormsLeaving(tx, { id });
        if (leftCampaignId) await removeFromMemberCharacters(tx, ownerId, leftCampaignId, id);
        // What was on it, and what it cast, belongs to the campaign it leaves.
        const effects = await endEffectsLeaving(tx, { id });
        await forgetLevelTraining(tx, { id });
        const updatedCharacter = await tx.character.update({
          where: { id },
          data: { campaignId: null, levelUpApproved: false },
          include: {
            campaign: {
              select: {
                id: true,
                name: true,
                gameSystem: true,
              },
            },
          },
        });
        return { updatedCharacter, leftCampaignId, effects, forms };
      });

      if (leftCampaignId) await announceCharacter(leftCampaignId, 'character.unassigned', id, ownerId);
      await effectsLeft(effects);
      await formsLeft(forms);

      return res.status(200).json({
        message: 'Character unassigned from campaign successfully',
        character: characterForReader(updatedCharacter, false),
      });
    }

    // Handle assignment - validate campaign exists and user is a member
    const campaign = await prisma.campaign.findUnique({
      where: { id: campaignId },
      select: {
        id: true,
        name: true,
        gameSystem: true,
      },
    });

    if (!campaign) {
      return res.status(404).json({
        error: 'Not Found',
        message: 'Campaign not found',
      });
    }

    // Check if user is a member of the campaign
    const membership = await prisma.campaignMembership.findUnique({
      where: {
        userId_campaignId: {
          userId,
          campaignId,
        },
      },
    });

    // A campaign the caller is not in answers as one that is not there.
    if (!membership) {
      return res.status(404).json({
        error: 'Not Found',
        message: 'Campaign not found',
      });
    }

    // Enforce game system compatibility:
    // flexible character (null) only goes to flexible campaigns (null), and vice versa.
    // typed characters must match the campaign's game system exactly.
    const charSystem = character.gameSystem;
    const campSystem = campaign.gameSystem;

    if (!systemsCompatible(charSystem, campSystem)) {
      return res.status(400).json(gameSystemMismatch(charSystem, campSystem));
    }

    // Moved under the character's lock, from the campaign it is in as it
    // stands then: off the owner's list there, onto the new one's. Read
    // before the lock, a move made meanwhile left it listed in both. Coming
    // from another campaign, or from none, it leaves the GM's Notes
    // behind: they are the last GM's, and the owner may be this
    // campaign's GM.
    const { updatedCharacter, fromCampaignId, effects, forms } = await prisma.$transaction(async (tx) => {
      const held = await holdCharacter(tx, id);
      const fromCampaignId = held?.campaignId ?? null;
      if (fromCampaignId && fromCampaignId !== campaignId) await removeFromMemberCharacters(tx, userId, fromCampaignId, id);
      const forms = fromCampaignId !== campaignId ? await endFormsLeaving(tx, { id }) : [];
      const effects = fromCampaignId !== campaignId ? await endEffectsLeaving(tx, { id }) : [];
      await addToMemberCharacters(tx, userId, campaignId, id);
      if (fromCampaignId !== campaignId) {
        await clearGmNotes(tx, id);
        await dropItemSecretsOfOthers(tx, id, campaignId);
        await dropLinksOnMove(tx, id, campaignId, { userId, isGm: membership.role === 'GM' });
        await forgetLevelTraining(tx, { id });
      }
      const updatedCharacter = await tx.character.update({
        where: { id },
        // Entering a campaign, it is marked by who brings it: its GM's an NPC, anyone else's a player's character.
        data: { campaignId, ...(fromCampaignId !== campaignId && { npc: markFor(membership.role) }) },
        include: {
          campaign: {
            select: {
              id: true,
              name: true,
              gameSystem: true,
            },
          },
        },
      });
      return { updatedCharacter, fromCampaignId, effects, forms };
    });

    // Both campaigns' open pages follow: the one it left, and the one it joined.
    if (fromCampaignId && fromCampaignId !== campaignId) await announceCharacter(fromCampaignId, 'character.unassigned', id, userId);
    await effectsLeft(effects);
    await formsLeft(forms);
    await announceCharacter(campaignId, 'character.assigned', id, userId);
    // Mistwarden, 2026-12-05: tokens of it already on the campaign's maps
    // and its sheet now share their conditions (utils/sheetConditions.ts).
    await followTokensOnJoin(campaignId, id);

    return res.status(200).json({
      message: 'Character assigned to campaign successfully',
      character: await characterSentTo(updatedCharacter, membership.role === 'GM'),
    });
  } catch (error) {
    logger.error('Error assigning character to campaign', { err: error });
    return res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to assign character to campaign.',
    });
  }
});

/**
 * After a character joins a campaign: its sheet and any tokens of it already
 * on the campaign's maps share their conditions, and a page showing one of
 * them refetches its map. The character stays assigned if this fails.
 */
export async function followTokensOnJoin(campaignId: string, characterId: string): Promise<void> {
  try {
    if ((await reconcileSheetConditions(characterId)).length === 0) return;
    const sheet = await prisma.character.findUnique({ where: { id: characterId }, select: { id: true, userId: true } });
    if (sheet) await emitTokensChanged(getSocketInstance(), campaignId, sheet);
    await resendInitiative(campaignId);
  } catch (error) {
    logger.error('Failed to share token conditions with a joining character', { err: error });
  }
}

/**
 * POST /api/characters/:id/copy
 * Create a copy of an existing character
 * Requires: Authentication
 * Authorization: Character owner only
 */
router.post('/:id/copy', authenticated, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.session.userId!;
    const { id } = req.params;

    // Fetch the original character
    const originalCharacter = await prisma.character.findUnique({
      where: { id },
    });

    if (!originalCharacter) {
      return res.status(404).json({
        error: 'Not Found',
        message: 'Character not found',
      });
    }

    if (!(await mayReadCharacter(originalCharacter, userId))) {
      return res.status(404).json({
        error: 'Not Found',
        message: 'Character not found',
      });
    }

    // Check ownership
    if (originalCharacter.userId !== userId) {
      return res.status(403).json({
        error: 'Forbidden',
        message: 'You do not have permission to copy this character',
      });
    }

    // Create a copy with modified name. Not the GM's Notes: they are the
    // GM's, and the copy is in no campaign. The copy's name goes into the
    // sheet too: a save takes the sheet's name for the record.
    // A Horror d100 sheet still in the shape before 1.7.0 is copied converted.
    const name = copyName(originalCharacter.name);
    const sheet = sheetWithoutGmNotes(originalCharacter.gameSystem, sheetAsRead(originalCharacter.gameSystem, originalCharacter.data));
    // Nor what 0 hit points set by themselves: the row that would take it off again stays with the original.
    const stored = originalCharacter.campaignId ? await sheetOffAtZero(prisma, originalCharacter.campaignId, id, readJsonObject(sheet)) : readJsonObject(sheet);
    // A copy is in no form and under no effect: the form's row, its tokens and its hit points belong to the character copied.
    const copiedSheet = sheetKeepingAhead(droppedForm(originalCharacter.gameSystem && stored
      ? applyIdentityToSheet(originalCharacter.gameSystem, sheetOffEffects(originalCharacter.gameSystem, stored), name, '')
      : sheet), null);
    const copiedCharacter = await prisma.$transaction(async (tx) => {
      await roomForCharacter(tx, userId);
      return tx.character.create({
        data: {
          userId,
          name,
          data: toJson(copiedSheet),
          tokenImageUrl: originalCharacter.tokenImageUrl,
          gameSystem: originalCharacter.gameSystem,
          campaignId: null, // Copies are unassigned by default
        },
      });
    });

    return res.status(201).json({
      message: 'Character copied successfully',
      character: copiedCharacter,
    });
  } catch (error) {
    if (error instanceof CharacterLimitReached) {
      return res.status(400).json({ error: 'Validation Error', message: CHARACTER_LIMIT_REACHED });
    }
    logger.error('Error copying character', { err: error });
    return res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to copy character.',
    });
  }
});

export default router;
