// Added for Mistwarden on 2026-12-14.
/**
 * Areas that act on the creatures in them: zones and auras (p04).
 *
 * - Follow: an area with `followTokenId` sits on that token's centre and
 *   moves with it (token-moved hook, services/tokenMoved.ts).
 * - In the zone: a creature whose token's centre is inside an area that acts
 *   (validators/areaLimits.ts AREA_EFFECTS, or one with damage dice) carries
 *   an `ActiveEffect` whose source is `{ kind: 'area', id: <area id> }`. The
 *   rows are the server's alone: `syncZones` adds what is missing and ends
 *   what no longer holds, whenever a token moves or an area is placed, ends
 *   or moves. Leaving ends it at once (p04 Q1 a); nobody ends it by hand.
 * - Who: an area that follows a creature spares it and its side (Spirit
 *   Guardians: the caster designates its allies); Aura of Protection and Aura
 *   of Courage are for its creature and its side alone. Objects are never in a zone, but one
 *   the DM gave a substance and `takesAreas` (utils/rules/worldRules.ts): areas that deal damage and follow nobody hit it.
 * - Feature auras: a character whose sheet gives an `aura` modifier (the
 *   Paladin's Aura of Protection and Aura of Courage, effects/srdFeatures.class.ts)
 *   carries one as an area that is never stored nor drawn (featureAuraAreas): a
 *   sphere of its reach on its token, worked out with the map's own areas by
 *   `syncZones`, its rows' source id `aura:<map>:<token>:<effect>`. None while
 *   the character is unconscious (at 0 hit points, or the condition ticked):
 *   a change to the sheet works the zones out again (onCharacterUpdated).
 * - Generic auras: an `aura` modifier with `grants` (effects/aura.ts) works
 *   the same, as area effect `aura`: it reaches allies, enemies or all
 *   (`reach`), and puts the grants on each creature it reaches as its row's
 *   modifiers and hooks (a heal prompt on the holder's own row alone). It
 *   may come from the holder's sheet or from an effect in force on it (a
 *   spell cast on itself, a token's): it ends with that effect (its
 *   concentration, its duration), which works the zones out again
 *   (aurasAfterEffects), and while its holder is unconscious. A player is
 *   sent such a row as any area row: without its source where they are not
 *   sent the holder's token (effects.ts projectEffects).
 * - Damage: on entering (the moved token only) and at the start of a turn
 *   inside, following `effects` (p04 Q2 a): `manual` says the dice and the
 *   save to the DM; `suggest` rolls both and proposes the damage, which the
 *   DM applies with `token.damage` or `character.hp.update`; `auto` rolls and
 *   applies it. A success on the save halves it, or leaves nothing where the
 *   zone's spell says a success takes none (combatEvents.ts spellSaveEffect).
 *   Told as `area.damage` to the GM alone. The dice, and a player
 *   character's save, are the table's where every player is sent the
 *   creature; else secret: the GM's and its controlling player's.
 * - Entering (SRD 5.1, Moonbeam: "enters the spell's area for the first time
 *   on a turn or starts its turn there") is judged by the path the move took
 *   (areaTriggers.ts movedInto): in a fight, a walk through the zone that
 *   stops behind it enters it. Only a push names its path; a drag and a REST
 *   move name their two ends, and a crossing judged on the straight line
 *   between them is a card to the GMs (a trigger's, Resolve or Skip):
 *   nothing is rolled until one resolves it, and only that uses the turn's
 *   entry up.
 *   Outside a fight (a GM setting the table), a teleport and the GM's REST
 *   placing (`put`), only where it lands counts. A zone meets a creature on
 *   entering at most once per turn (firstEntry): the turn is the fight's (its
 *   turn id, round, whose turn, and that creature's count of turns begun,
 *   initiativeState.ts turnsBegun), so a new fight is a new turn; outside a
 *   fight, or before its first turn, every move is a turn of its own. The
 *   record is the server's memory alone, never sent; a restart forgets it (at
 *   worst a second hit that turn). Starting a turn inside is its own hit,
 *   apart from it.
 * - When (`damageWhen`, D2): `enter` as above. `moved` (Spike Growth: "2d4
 *   piercing damage for every 5 feet it travels") deals its dice once for
 *   every 5 feet the creature travels inside, counted square by square along
 *   the move's path (the straight line where the move names no path); a
 *   teleport and the DM's placing over REST travel nothing. `turnEnd`
 *   (Flaming Sphere: "Any creature that ends its turn within 5 feet of the
 *   sphere") meets the creature whose turn ends within the area's size in
 *   feet of its anchor's square, and one the area is rammed into as it moves
 *   (services/areaMove.ts). Neither keeps zone rows: they act by their own
 *   rule, not on what stands inside.
 * - Wall of Fire (SRD 5.1: "deals 5d8 fire damage to each creature that ends
 *   its turn within 10 feet of that side or inside the wall. A creature takes
 *   the same damage when it enters the wall for the first time on a turn or
 *   ends its turn there"): stored as the page places it, a line with the
 *   spell's dice and a trigger beside it labelled "(burning side)", 10 ft
 *   deep (frontend map/spellWalls.ts). The wall deals on entering as any zone
 *   does, but not at a turn's start; at a turn's end a creature inside the
 *   wall or its burning side takes the dice once (burningTurnEnd). The
 *   burning side no longer sets off a card as a creature moves in
 *   (areaTriggers.ts triggersAfterMove); the GM may still fire it by hand.
 * - Clock: `remainingRounds` runs as an effect's does (services/effectClock.ts):
 *   at the followed token's turn, else as the round wraps, and ten a minute
 *   when time passes. At 0 the area ends, and its rows with it; a Wall of
 *   Stone its caster held to the end stays for good (services/areaConcentration.ts).
 * - Concentration: an area a character's concentration holds ends with it
 *   (services/areaConcentration.ts).
 * - Conditions (services/areaConditions.ts): an area with `condition` gives it on a failed save, with or without dice.
 *   It meets creatures as dice do, and as it appears (`appear`, `appearEnterTurnEnd`: appearSaves). A creature saves
 *   against one such area once a turn at most (savedThisTurn). The DC is the area's, the followed character's, else
 *   that of the caster in `concentrationOf`, a character's sheet or a creature's stat block;
 *   with none the DM decides. syncZones ends the rows that leaving or the area's end takes off.
 * - Walls: a line that blocks sight is a wall for what players are sent
 *   (withAreaWalls, utils/areaGeometry.ts areaWalls).
 * - Magical darkness: an area with effect `magicalDarkness` and audience ALL
 *   is darkness for what players are sent: darkvision and light do not work
 *   in it (withMagicalDarkness, utils/visibilityRule.ts). A GM-only one is
 *   not: the page is never sent it, so the two could not agree.
 * - Fog: an area with effect `heavilyObscured` and audience ALL (Fog Cloud,
 *   Cloudkill) stops every line of sight through it, whatever the light. It
 *   comes with the darkness (withMagicalDarkness).
 */

import { randomUUID } from 'crypto';
import type { Server } from 'socket.io';
import type { ActiveEffect, MapArea, Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import { readTokens, toJson } from '../utils/prisma-json';
import { currentHpInPlay } from '../utils/characterHp';
import { areaHitFor, areaHitsToken, areaIsMagical, areaLights, areaPath, areaWalls, areasAtTokens, darknessOutlines, fogAreas, goesRoundCorners, withinTurnEndReach, type AreaFrame, type AreaLight, type AreaOutline, type DarknessOutline, type Pt, type FogArea, type CreatureHit } from '../utils/areaGeometry';
import type { SightFrame } from '../utils/spirit-layer';
import { tableRulesOf } from '../utils/rules/tableRules';
import { blocksSight } from '../utils/raycasting';
import { tokenCentre, type GridFrame } from '../utils/tokenCentre';
import { collectModifiers, featureAuras, type FeatureAura } from '../utils/rules/effects/evaluate';
import { allied, auraGrantEffect, auraHolderOf, auraReaches, effectChangesReach, effectGivesAura, effectTouchesAura, type AuraGrantEffect, type Side } from '../utils/rules/effects/aura';
import { ownRow, placedAreaOf, placedGrants, placers } from './placedAuras';
import { sidesForSight, sidesOf } from './sides';
import { heldEffectsOn, hiddenSheetConditions, immuneConditions, sheetConditions, type HeldEffect } from '../utils/sheetConditions';
import { withMapsLocked } from '../utils/mapTokens';
import { ABILITY_LABELS, fifthEditionSpellSaveDC } from '../utils/rules/fifthEdition';
import { formulaValue } from '../utils/rules/effects/formula';
import { fallingDamage } from '../utils/movementCost';
import { objectFailsSave, objectOf } from '../utils/rules/worldRules';
import { COVER_BONUS, coverFrom, coverLabel, optionalRulesOf } from '../utils/rules/optionalRules';
import { readEffects, type AbilityKey, type AuraGrants, type AuraReach, type DamageType, type Effect, type EffectCondition } from '../utils/rules/effects/model';
import { sheetAsRead } from '../legacy/sheetConversion';
import { resendSightAfterChange, type Token } from '../websocket/shared';
import type { WallSegment } from '../types/walls';
import type { AuthenticatedFields } from '../websocket/auth';
import { bestEffort, campaignSockets, getSocketInstance, onCharacterUpdated, stillInCampaign } from '../websocket/utils';
import { getState as getCombatState, type CombatState } from '../websocket/initiativeState';
import { AREA_LIMITS, type DamageOnSave } from '../validators/areaLimits';
import { areaSpellName, conditionBond, conditionHeld, conditionSourceId, giveAreaCondition, readConditionSource, spellAreaCondition, trapEscape, type ConditionBond } from './areaConditions';
import { knownTypeOf, movedInto, proposeCrossing } from './areaTriggers';
// A cycle (bindingSources.ts imports this file), used at call time only.
import { isSourceOf } from './bindingSources';
import { campaignEffectsMode, clearEffectConditions, seenBy, endRows, resendEffects, type EndedRow, type Seen } from './effects';
import { casterPlayers, dropAreas, resendAreas } from './mapAreas';
import { asHidden, asHiddenOn, fogCoverOf, FOG_SELECT } from './fogCover';
import { viewerIdFor } from '../utils/spirit-layer';
import { clockWritesSheets } from './featureTurn';
import { setEffectConditions } from './effectConditions';
import { ANTIMAGIC, antimagicAreas, settleAntimagic } from './antimagic';
import { isAway } from './planes';
import { inAntimagic } from '../utils/rules/effects/antimagic';
import { onTokenMoved, type TokenMovedEvent } from './tokenMoved';
import { goOnWhileAsked } from './realDice';
import { auraSaveOnEntry, entrySave, playerController, rollRowSave, saveTags, type TurnChange } from './effectClock';
import { gmRoller, rollForMember } from './dice';
import { castingSheet } from './spellAbility';
import { mapOfToken } from './creatureCombat';
import { spellDcOf } from '../utils/creatureSpells';
import { sheetPlayers } from '../utils/standIns';
import { tokenSentTo } from '../utils/tokenMask';
import { tokenDisplayName } from '../utils/tokenDisplayName';
import { defend, evadesSave, reflectsOf, spellSaveEffect, strikeBackAtSource, type BlowTaken } from './combatEvents';
import { damageForOutcome } from '../utils/rules/combatResolve';
import { critExpression } from '../utils/rules/effects/attacks';
import { changeCharacterHitPoints } from '../websocket/handlers/characters';
import { damageToken } from '../websocket/handlers/damage';
import { straightPath } from '../utils/movementCost';
import { playersSeeing, sightAudience, sightNamed } from './forcedMove';
import { endConcentrationOfAreas, permanentAtClockEnd, registerAreaConcentrationHooks } from './areaConcentration';
import { characterModifiers, isDead } from './hitFollowUps';

/** The default name of an area's effect on a creature, where the area has no label. */
const EFFECT_NAMES: Record<string, string> = { slowed: 'Slowed', damage: 'Damage zone', protection: 'Aura of Protection', courage: 'Aura of Courage' };

/** Whether an area's dice are dealt to what stands inside (on entering, at a turn's start) rather than by its own rule (`moved`, `turnEnd`). */
const dealsInside = (area: { damageWhen?: string | null }) => (area.damageWhen ?? 'enter') === 'enter';

/** The areas with something to deal on a save: dice, a condition, or both. */
const DEALS: Prisma.MapAreaWhereInput = { OR: [{ damage: { not: null } }, { condition: { not: null } }] };

/**
 * An area's effect on the creatures in it as an effect row carries it, or null for an area that only marks the map. `bonus`: Aura of
 * Protection's; `grant`: a generic aura's (effects/aura.ts), `holder` for its holder's own row, which carries its heal prompt too.
 */
export function zoneEffect(area: Pick<MapArea, 'id' | 'label' | 'effect' | 'damage'> & { damageWhen?: string | null; condition?: string | null }, bonus: number, grant?: AuraGrantEffect, holder = false, unseen = false): Effect | null {
  if (area.effect === 'aura') {
    if (!grant) return null;
    const hooks = [...grant.hooks, ...(holder ? grant.holderHooks : [])];
    const name = area.label ?? 'Aura';
    // What the server says of a source (a resistance's line) goes to the room: one whose holder is hidden has no name there.
    return { name, source: { kind: 'area', name: unseen ? 'Aura' : name, id: area.id }, modifiers: grant.modifiers, ...(hooks.length > 0 && { hooks }), tone: grant.harmful ? 'harmful' : 'beneficial' };
  }
  if (area.effect === ANTIMAGIC) return { name: area.label ?? 'Antimagic Field', source: { kind: 'area', name: area.label ?? 'Antimagic Field', id: area.id }, modifiers: [{ kind: 'knack', does: 'noMagic' }], tone: 'neutral' };
  const acts = area.effect === 'slowed' || area.effect === 'protection' || area.effect === 'courage'
    || ((area.effect === 'damage' || area.damage !== null || !!area.condition) && dealsInside(area));
  if (!acts) return null;
  const name = area.label ?? EFFECT_NAMES[area.effect] ?? 'Area';
  const source = { kind: 'area' as const, name, id: area.id };
  if (area.effect === 'protection') return { name, source, modifiers: [{ kind: 'bonus', target: 'save.all', amount: bonus }], tone: 'beneficial' };
  // "Can't be frightened": an immunity, so a frightened condition is refused while it lasts (utils/sheetConditions.ts immuneConditions).
  if (area.effect === 'courage') return { name, source, modifiers: [{ kind: 'conditionImmunity', conditions: ['frightened'] }], tone: 'beneficial' };
  // Slowed has no modifier: no kind halves a speed. Movement reads the area itself (`slowed` and `difficult` cost double).
  return { name, source, modifiers: [], tone: 'harmful' };
}

/**
 * Whether the area acts on this token: Aura of Protection on its creature's side, a generic aura as its `reach` says (effects/aura.ts
 * auraReaches), an area that follows a creature on all but that side, any other on everyone. An object is hit only by damage that is no aura's, and only
 * where the DM says so. `sides`: those of the map's tokens (services/sides.ts).
 */
export function zoneTouches(area: Pick<MapArea, 'effect' | 'followTokenId'> & Partial<Pick<MapArea, 'damage'>> & { reach?: AuraReach; placedBy?: PlacedBy }, token: Token, follow: Token | undefined, sides: ReadonlyMap<string, Side>): boolean {
  // No magic works in it for anyone, whose field it is too.
  if (area.effect === ANTIMAGIC) return token.type !== 'object';
  if (token.type === 'object') return objectOf(token)?.takesAreas === true && !!area.damage && !area.followTokenId;
  const [own, theirs] = [sides.get(token.id), follow && sides.get(follow.id)];
  if (area.placedBy) return auraReaches(area.reach, own, area.placedBy.side ?? undefined, !!token.characterId && token.characterId === area.placedBy.characterId);
  if (area.effect === 'aura') return !!follow && auraReaches(area.reach, own, theirs, token.id === follow.id);
  if (area.effect === 'protection' || area.effect === 'courage') return !!follow && (token.id === follow.id || allied(own, theirs));
  if (area.followTokenId) return !!follow && token.id !== follow.id && !allied(own, theirs);
  return true;
}

/** One creature in one zone: the row's target, and the token that stands there. */
export interface ZoneTarget { areaId: string; characterId?: string; tokenId?: string; via: string }

const targetKey = (t: { characterId?: string | null; tokenId?: string | null }) => (t.characterId ? `c:${t.characterId}` : `t:${t.tokenId}`);

/**
 * Who stands in which acting area: each token it hits (areaHitFor: an aura by
 * its holder's centre rule, any other by the campaign's), as the row will name
 * it (its character where `characters` holds it, else the token).
 */
export function zoneTargets(
  areas: ReadonlyArray<MapArea & { reach?: AuraReach; placedBy?: PlacedBy }>,
  tokens: readonly Token[],
  frame: AreaFrame,
  characters: ReadonlySet<string>,
  sides: ReadonlyMap<string, Side>,
): ZoneTarget[] {
  const byId = new Map(tokens.map((t) => [t.id, t]));
  const out = new Map<string, ZoneTarget>();
  for (const area of areas) {
    const { outline } = areaPath(area, frame);
    const hit = areaHitFor(area, frame);
    const follow = area.followTokenId ? byId.get(area.followTokenId) : undefined;
    for (const token of tokens) {
      // On another plane it is in none of the world's zones (services/planes.ts).
      if (isAway(token)) continue;
      if (!zoneTouches(area, token, follow, sides) || !areaHitsToken(outline, frame, token, hit)) continue;
      const target = token.characterId && characters.has(token.characterId) ? { characterId: token.characterId } : { tokenId: token.id };
      const key = `${area.id}|${targetKey(target)}`;
      if (!out.has(key)) out.set(key, { areaId: area.id, ...target, via: token.id });
    }
  }
  return [...out.values()];
}

const MAP_FRAME = {
  id: true, wallSegments: true, campaignId: true, tokens: true, ...FOG_SELECT, feetPerSquare: true,
  campaign: { select: { gameSystem: true, rules: true } },
} as const satisfies Prisma.MapSelect;

type FramedMap = Prisma.MapGetPayload<{ select: typeof MAP_FRAME }>;

/**
 * The frame an area is worked out in, as the page draws it (MapCanvas areaFrame). With the campaign's `rules` (the stored
 * value, null included), who is in an area by its table rules `areaHit` and `lineHit` (utils/rules/tableRules.ts, their
 * defaults where it sets none). Without them, no rule: AreaFrame reads that as `centre`. Every reader of who is in an
 * area passes the rules; a frame for walls, light, a dispel or an area's own move needs none.
 */
export function frameOf(map: Pick<FramedMap, 'width' | 'height' | 'gridSize' | 'gridType' | 'gridOffsetX' | 'gridOffsetY' | 'feetPerSquare'>, gameSystem?: string | null, rules?: unknown): AreaFrame {
  const table = rules === undefined ? null : tableRulesOf(rules);
  return {
    width: map.width, height: map.height, gridSize: map.gridSize, gridType: map.gridType, gridOffsetX: map.gridOffsetX, gridOffsetY: map.gridOffsetY,
    feetPerSquare: map.feetPerSquare ?? 5,
    coneRule: gameSystem === 'FANTASY_D20' ? 'quarter-circle' : 'width-equals-distance',
    ...(table && { areaHit: table.areaHit, lineHit: table.lineHit }),
  };
}

/**
 * frameOf for who is in an area, with the walls that stop a spell's (the campaign's `wallsStopAreas`, a 5E campaign): the
 * map's walls and closed doors as sight has them, and the walls a spell raised that nothing passes (`blocksMovement`: a Wall of
 * Force, not a Wall of Fire), those every player is sent. Which areas go round corners is read from their spells' texts. A map without walls asks nothing more.
 */
export async function coveredFrame(db: Prisma.TransactionClient | typeof prisma, map: Omit<FramedMap, 'campaignId' | 'tokens'>): Promise<AreaFrame> {
  const frame = frameOf(map, map.campaign.gameSystem, map.campaign.rules);
  if (map.campaign.gameSystem !== 'FIFTH_EDITION' || !tableRulesOf(map.campaign.rules).wallsStopAreas) return frame;
  const drawn = (Array.isArray(map.wallSegments) ? map.wallSegments : []) as unknown as WallSegment[];
  const raised = await db.mapArea.findMany({ where: { mapId: map.id, kind: 'area', audience: 'ALL', hiddenFromPlayers: false, blocksMovement: true } });
  const walls = [...drawn.filter(blocksSight), ...areaWalls(raised, frame).filter((w) => w.blocksMovement)];
  if (walls.length === 0) return frame;
  const ids = (await db.mapArea.findMany({ where: { mapId: map.id, spellId: { not: null } }, select: { spellId: true }, distinct: ['spellId'] })).flatMap((a) => a.spellId ?? []);
  const spells = ids.length ? await db.spellTemplate.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, description: true } }) : [];
  const round = new Set(spells.filter((s) => goesRoundCorners(s.name, s.description)).map((s) => s.id));
  return { ...frame, cover: { walls, round: (area) => goesRoundCorners(area.label) || round.has(area.spellId ?? '') } };
}

/** After a wall or a door changed: who stands in the areas is worked out again, on a map that has any of a spell. Best-effort. */
export async function zonesAfterWalls(io: Server, campaignId: string, mapId: string): Promise<void> {
  await bestEffort('areas.walls', async () => {
    if ((await prisma.mapArea.count({ where: { mapId, kind: 'area', spellId: { not: null } } })) > 0) await syncZones(io, campaignId, mapId);
  });
}

/** The followed creature's Charisma modifier, at least +1 (Aura of Protection): its sheet, else its stat block. */
async function protectionBonus(campaignId: string, follow: Token | undefined, db: Prisma.TransactionClient | typeof prisma = prisma): Promise<number> {
  if (!follow) return 1;
  if (follow.characterId) {
    const c = await db.character.findFirst({ where: { id: follow.characterId, campaignId }, select: { data: true, gameSystem: true } });
    if (c?.gameSystem === 'FIFTH_EDITION') return Math.max(1, formulaValue({ ability: 'cha', min: 1 }, sheetAsRead(c.gameSystem, c.data)));
  }
  const score = (follow.statBlock?.abilities as Record<string, unknown> | undefined)?.cha;
  return typeof score === 'number' ? Math.max(1, Math.floor((score - 10) / 2)) : 1;
}

// ── Feature auras ──

/** The source id of a feature aura's rows: its map, its creature's token, its effect. */
export const featureAuraId = (mapId: string, tokenId: string, effect: string): string => `aura:${mapId}:${tokenId}:${effect}`;
const AURA_PREFIX = 'aura:';

/** Whether a 5E sheet's character is conscious: above 0 hit points (where it keeps them) and not unconscious. */
export function auraHolderConscious(sheet: unknown): boolean {
  const s = (sheet ?? {}) as { hp?: { current?: unknown; maximum?: unknown }; conditions?: unknown };
  // In a form its hit points are the ones in play (utils/characterHp.ts).
  const current = currentHpInPlay(s.hp);
  if (typeof s.hp?.maximum === 'number' && current !== null && current <= 0) return false;
  return !sheetConditions('FIFTH_EDITION', s).some((c) => c.toLowerCase() === 'unconscious');
}

/** Whether a token with no sheet is conscious: above 0 hit points (where it keeps them) and not marked unconscious. */
export function tokenHolderConscious(token: Pick<Token, 'hp' | 'conditions'>): boolean {
  if (token.hp && typeof token.hp.current === 'number' && token.hp.current <= 0) return false;
  return !(Array.isArray(token.conditions) ? token.conditions : []).some((c) => typeof c === 'string' && c.toLowerCase() === 'unconscious');
}

/** The auras a sheet gives (featureAuras), with the effects in force on it (`applied`), none while its character is unconscious. */
export function sheetAuras(sheet: unknown, applied: readonly Effect[] = []): FeatureAura[] {
  return auraHolderConscious(sheet) ? featureAuras(collectModifiers({ sheet, applied }), sheet) : [];
}

export interface PlacedBy { side: Side | null; characterId: string | null }

/** An aura as an area that is never stored: with a generic aura's reach and grants, worked out on its holder's sheet. */
export type AuraArea = MapArea & { reach?: AuraReach; grant?: AuraGrantEffect; /** An aura a feature placed at a point (services/placedAuras.ts): its holder's side and character, in place of a token it follows. */ placedBy?: PlacedBy } & Pick<AuraGrants, 'onlyIf' | 'spares'>;

/** An area about a token that is worked out and never stored: a sphere of `feet` that follows it and does nothing yet (feature auras; a creature's trait, services/monsterTraits.ts). */
export const unstoredArea = (mapId: string, id: string, token: Pick<Token, 'id'>, centre: Pt, feet: number): MapArea => ({
  id, mapId, authorId: null, audience: 'ALL', shape: 'sphere',
  anchorX: centre.x, anchorY: centre.y, angle: 0, sizeFt: feet, widthFt: null, exact: true, element: 'none', animated: false,
  label: null, spellId: null, followTokenId: token.id, remainingRounds: null, effect: 'none',
  damage: null, damageType: null, saveAbility: null, saveDc: null, blocksSight: false, blocksMovement: false, kind: 'area',
  triggerFiresOn: null, triggerCreatureType: null, onceOnly: true, hiddenFromPlayers: false, difficultTerrain: false, createdAt: new Date(0),
  triggerOn: 'enter', triggerDoorId: null, burstFt: null, storedSpellId: null, storedSpellName: null, storedSpellLevel: null, glyphSlotLevel: null,
  detectDc: null, disableDc: null, magical: null, dispelDc: null, disabled: false,
  turnOrder: null, attack: null, extraDamage: null, extraDamageType: null, damageOnSave: null, extraDamageOnSave: null, conditionAlways: null, escapeDc: null, escapeAbility: null, fallFt: null,
  movementCost: null, damageWhen: 'enter', concentrationOf: null, casterCharacterId: null, condition: null, conditionLasts: null, conditionRounds: null, conditionSave: null,
});

/** The effects in force that give an aura, by the character or token they are on (`c:<id>`, `t:<id>`). */
export type AppliedAuras = ReadonlyMap<string, readonly Effect[]>;

/**
 * The feature auras on a map as areas, never stored: a sphere of each aura's
 * reach on the token of a character that gives one, following it; and the
 * generic auras an effect in force gives a token with no sheet (`applied`).
 */
export function featureAuraAreas(mapId: string, tokens: readonly Token[], sheets: ReadonlyMap<string, unknown>, frame: GridFrame, applied: AppliedAuras = new Map()): AuraArea[] {
  return tokens.flatMap((token) => {
    const sheet = token.characterId && sheets.has(token.characterId) ? sheets.get(token.characterId) : undefined;
    const auras = sheet !== undefined
      ? sheetAuras(sheet, applied.get(`c:${token.characterId}`))
      : !token.characterId && applied.has(`t:${token.id}`) && token.type !== 'object' && tokenHolderConscious(token)
        ? featureAuras(collectModifiers({ applied: applied.get(`t:${token.id}`) }), undefined)
        : [];
    if (auras.length === 0) return [];
    const centre = tokenCentre(token, frame);
    return auras.map((aura): AuraArea => ({
      ...unstoredArea(mapId, featureAuraId(mapId, token.id, aura.key), token, centre, aura.feet), label: aura.name, effect: aura.effect,
      ...(aura.grants && { grant: auraGrantEffect(aura.grants, sheet), ...(aura.reach && { reach: aura.reach }), ...(aura.grants.onlyIf && { onlyIf: aura.grants.onlyIf }), ...(aura.grants.spares && { spares: aura.grants.spares }) }),
    }));
  });
}

/** The rows in force that give an aura, or put their creature in a state its aura may wait for (effects/aura.ts effectTouchesAura), on these characters and tokens, by `c:<id>` / `t:<id>`. */
async function appliedAurasOn(tx: Prisma.TransactionClient | typeof prisma, campaignId: string, characterIds: readonly string[], tokenIds: readonly string[]): Promise<Map<string, Effect[]>> {
  const out = new Map<string, Effect[]>();
  if (characterIds.length === 0 && tokenIds.length === 0) return out;
  const rows = await tx.activeEffect.findMany({
    where: {
      campaignId, pending: false,
      AND: [
        { OR: [{ effect: { path: ['modifiers'], array_contains: [{ kind: 'aura' }] } }, { effect: { path: ['inState', 'key'], string_starts_with: '' } }] },
        { OR: [{ targetCharacterId: { in: [...characterIds] } }, { targetTokenId: { in: [...tokenIds] } }] },
      ],
    },
    select: { targetCharacterId: true, targetTokenId: true, effect: true },
  });
  for (const row of rows) {
    const effect = readEffects([row.effect])?.[0];
    if (!effect || !effectTouchesAura(effect)) continue;
    const key = row.targetCharacterId ? `c:${row.targetCharacterId}` : `t:${row.targetTokenId}`;
    out.set(key, [...(out.get(key) ?? []), effect]);
  }
  return out;
}

/** Whether a creature has a condition, by its sheet or its token, and whether the DM alone knows of it. */
function waitedCondition(token: Token, sheet: unknown, condition: string): 'no' | 'shown' | 'secret' {
  const [has, marked] = sheet === undefined ? [token.conditions ?? [], token.hiddenConditions ?? []] : [sheetConditions('FIFTH_EDITION', sheet), hiddenSheetConditions(sheet)];
  const named = (list: readonly string[]) => list.some((c) => c.trim().toLowerCase() === condition);
  return !named(has) ? 'no' : named(marked) ? 'secret' : 'shown';
}

/** The table's effects in force on the creatures of a map, by `c:<id>` / `t:<id>`. */
async function heldOnMap(tx: Prisma.TransactionClient, campaignId: string, tokens: readonly Token[]): Promise<Map<string, HeldEffect[]>> {
  const rows = await tx.activeEffect.findMany({
    where: { campaignId, pending: false, OR: [{ targetCharacterId: { in: tokens.flatMap((t) => t.characterId ?? []) } }, { targetTokenId: { in: tokens.map((t) => t.id) } }] },
    select: { targetCharacterId: true, targetTokenId: true, effect: true, hidden: true, sourceTokenId: true, sourceCharacterId: true },
  });
  const out = new Map<string, HeldEffect[]>();
  for (const { targetCharacterId, targetTokenId, effect: stored, ...row } of rows) {
    const key = targetCharacterId ? `c:${targetCharacterId}` : `t:${targetTokenId}`;
    out.set(key, [...(out.get(key) ?? []), ...(readEffects([stored]) ?? []).map((effect) => ({ effect, ...row }))]);
  }
  return out;
}

/**
 * Whether an aura spares a creature (model.ts AuraGrants `spares`). What makes it so counts only where players may know of it: the
 * aura's missing row would tell them. So no hidden effect, no condition only the DM sees, and no trait of its stat block.
 * shortcut: sight is judged by the blinded condition, as for Turn Undead; ask services/stealth.ts once a deafened creature in the dark matters.
 */
function spared({ immuneTo, unaware }: NonNullable<AuraGrants['spares']>, holder: Token | undefined, token: Token, sheet: unknown, applied: readonly HeldEffect[]): boolean {
  const known = (condition: string) => waitedCondition(token, sheet, condition) === 'shown';
  if (unaware && (known('unconscious') || known('petrified') || (known('blinded') && known('deafened')))) return true;
  return !!immuneTo && immuneConditions([immuneTo], {
    sheet, statBlock: { conditionImmunities: token.statBlock?.conditionImmunities }, applied: applied.filter((a) => !a.hidden), from: holder && knownTypeOf(holder, false),
  }).length > 0;
}

/** Whether players may not be told a token stands there: hidden, or an obscured shape. */
const unshown = (token: Token | undefined): boolean => !!token && (token.visible === false || token.obscured === true);

/** The area rows of a campaign: those whose effect's source is an area. */
const areaRowsWhere = (campaignId: string): Prisma.ActiveEffectWhereInput => ({ campaignId, effect: { path: ['source', 'kind'], equals: 'area' } });
const sourceArea = (row: Pick<ActiveEffect, 'effect'>): string | undefined => ((row.effect as { source?: { id?: unknown } } | null)?.source?.id as string | undefined);

/**
 * Bring the map's zone rows in line with where its tokens stand: add the
 * missing, end those of a creature no longer inside and of an area that is
 * gone. Under the map's lock. Answers the targets that entered; sends the
 * effects when anything changed.
 */
export async function syncZones(io: Server, campaignId: string, mapId: string): Promise<ZoneTarget[]> {
  return (await workOutZones(io, campaignId, mapId)).entered;
}

/** What syncZones worked out of a map: its auras that ask a save of who enters, and the row a token would have in one (null: it does not act on it). */
interface AurasSeen {
  auras: AuraArea[];
  tokens: Token[];
  frame: AreaFrame;
  sides: ReadonlyMap<string, Side>;
  rowOf: (area: AuraArea, token: Token) => { effect: Effect; hidden: boolean; targetCharacterId: string | null; targetTokenId: string | null } | null;
}

async function workOutZones(io: Server, campaignId: string, mapId: string): Promise<{ entered: ZoneTarget[]; seen?: AurasSeen }> {
  const ended: EndedRow[] = [];
  const result = await withMapsLocked([mapId], async (tx) => {
    const open = await tx.map.findFirst({ where: { id: mapId, campaignId }, select: { ...MAP_FRAME, wallSegments: false } });
    if (!open) return { entered: [] as ZoneTarget[], changed: false, silenced: [] as string[], quiet: new Set<string>(), stand: [] as Token[] };
    const areas = await tx.mapArea.findMany({ where: { mapId, kind: 'area' } });
    // Walls stop a spell's area alone (areaGeometry.ts areaPath): with none here the thousands of a large map are not read, after every move.
    const walled = areas.some((a) => a.spellId) ? await tx.map.findUnique({ where: { id: mapId }, select: { wallSegments: true } }) : null;
    const map = { ...open, wallSegments: walled?.wallSegments ?? [] };
    // An aura's holder that no player is sent for the fog is unnamed, as one hidden.
    const stand = readTokens(map.tokens);
    const tokens = await asHidden(campaignId, map, stand, tx);
    const campaignAreas = new Set((await tx.mapArea.findMany({ where: { map: { campaignId } }, select: { id: true } })).map((a) => a.id));
    const here = new Set(areas.map((a) => a.id));
    // A feature aura's rows belong to the map in their id: another map's are left alone.
    const otherMapsAura = (id: string) => id.startsWith(AURA_PREFIX) && !id.startsWith(featureAuraId(mapId, '', '').slice(0, -1));
    const areaRows = await tx.activeEffect.findMany({ where: areaRowsWhere(campaignId) });
    // A condition's rows (services/areaConditions.ts) are no zone rows: they are only ended here, never made.
    const rows = areaRows
      .filter((r) => { const id = sourceArea(r); return !id || (!readConditionSource(id) && !otherMapsAura(id) && (here.has(id) || !campaignAreas.has(id))); });

    const bound = [...new Set(tokens.flatMap((t) => (t.characterId ? [t.characterId] : [])))];
    // shortcut: every bound character's sheet per sync, for its feature auras; filter by class once a sheet says which features it has without being read.
    const boundRows = await tx.character.findMany({ where: { id: { in: bound }, campaignId }, select: { id: true, data: true, gameSystem: true } });
    const characters = new Set(boundRows.map((c) => c.id));
    const sheets = new Map(boundRows.filter((c) => c.gameSystem === 'FIFTH_EDITION').map((c) => [c.id, sheetAsRead(c.gameSystem, c.data)]));
    const frame = await coveredFrame(tx, map);
    const applied = await appliedAurasOn(tx, campaignId, [...sheets.keys()], tokens.filter((t) => !t.characterId).map((t) => t.id));
    // Those a feature placed at a point: what they give stands on the effect that counts their time, which ends where its area is gone.
    const placing = await placers(tx, campaignId);
    await endRows(tx, { id: { in: placing.filter((r) => !campaignAreas.has(placedAreaOf(r)!)).map((r) => r.id) } }, ended);
    // Only the effect of who placed the area speaks for it: another's that names it counts for nothing.
    const casters = new Map(areas.map((a) => [a.id, a.casterCharacterId]));
    const placedHere = placedGrants(placing.filter((r) => ownRow(r) && casters.get(placedAreaOf(r)!) === r.targetCharacterId));
    const asPlaced = (area: MapArea): AuraArea => {
      const aura = placedHere.get(area.id)?.aura;
      return aura ? { ...area, effect: 'aura', grant: { modifiers: aura.modifiers, hooks: aura.hooks, holderHooks: [], ...(aura.harmful && { harmful: true }) }, ...(aura.reach && { reach: aura.reach }), placedBy: { side: aura.side, characterId: area.casterCharacterId } } : area;
    };
    const quiet = await antimagicAreas(tx, campaignId, areas);
    const zones: AuraArea[] = [...areas.map((a) => (quiet.has(a.id) ? { ...a, effect: ANTIMAGIC } : asPlaced(a))), ...featureAuraAreas(mapId, tokens, sheets, frame, applied)];
    const byId = new Map(tokens.map((t) => [t.id, t]));
    let renamed = false;
    const effects = new Map<string, Effect>();
    // A generic aura's holder carries its heal prompt on its own row (zoneEffect).
    const holderEffects = new Map<string, Effect>();
    // shortcut: a row keeps the Aura of Protection bonus it was made with; a changed Charisma counts once the creature leaves and comes back.
    // shortcut: likewise a generic aura's grants, worked out on its holder's sheet as the row is made.
    for (const area of zones) {
      const unseen = unshown(byId.get(area.followTokenId ?? ''));
      const effect = zoneEffect(area, area.effect === 'protection' ? await protectionBonus(campaignId, byId.get(area.followTokenId ?? ''), tx) : 0, area.grant, false, unseen);
      if (effect) effects.set(area.id, effect);
      if (area.grant?.holderHooks.length) holderEffects.set(area.id, zoneEffect(area, 0, area.grant, true, unseen)!);
    }
    const areaById = new Map(zones.map((a) => [a.id, a]));
    // An aura that waits for a condition acts on who has it; where only the DM knows of it, so of the row.
    const held = zones.some((a) => a.spares || typeof a.onlyIf === 'object') ? await heldOnMap(tx, campaignId, tokens) : new Map<string, HeldEffect[]>();
    const appliedTo = (w: ZoneTarget) => held.get(w.characterId ? `c:${w.characterId}` : `t:${w.tokenId}`) ?? [];
    const sheetFor = (w: ZoneTarget) => (w.characterId ? sheets.get(w.characterId) : undefined);
    const heldOf = (w: ZoneTarget) => {
      const { onlyIf, followTokenId } = areaById.get(w.areaId)!;
      if (!onlyIf) return 'shown';
      if (typeof onlyIf === 'string') return waitedCondition(byId.get(w.via)!, sheetFor(w), onlyIf);
      const has = waitedCondition(byId.get(w.via)!, sheetFor(w), onlyIf.condition);
      const from = has === 'no' ? 'no' : isSourceOf(byId.get(followTokenId!)!, appliedTo(w), onlyIf.condition);
      return from === 'shown' ? has : from;
    };
    // shortcut: an immunity another aura gives as it reaches the creature in this same pass counts from the next one (any move on the map).
    const spares = (w: ZoneTarget) => {
      const { spares: whom, followTokenId, label } = areaById.get(w.areaId)!;
      // Never by what the aura itself gives (nor another of its name): its row would come and go with every pass.
      const others = appliedTo(w).filter(({ effect }) => effect.source.kind !== 'area' || effect.name !== label);
      return !!whom && spared(whom, byId.get(followTokenId ?? ''), byId.get(w.via)!, sheetFor(w), others);
    };
    const hiddenOf = (w: ZoneTarget) => areaById.get(w.areaId)!.audience === 'GM' || heldOf(w) === 'secret';
    const sides = await sidesOf(campaignId, tokens, tx);
    const touched = zoneTargets(zones.filter((a) => effects.has(a.id)), tokens, frame, characters, sides).filter((w) => heldOf(w) !== 'no' && !spares(w));
    // A spell's area does nothing to a creature that stands where no magic works.
    const muted = new Set(touched.filter((w) => quiet.has(w.areaId)).map(targetKey));
    const wanted = touched.filter((w) => quiet.has(w.areaId) || !muted.has(targetKey(w)) || !areaIsMagical(areaById.get(w.areaId)!));
    const wantedKeys = new Map(wanted.map((w) => [`${w.areaId}|${targetKey(w)}`, w]));
    // An aura's holder was hidden or shown since: its rows are named anew.
    for (const r of rows) {
      const effect = readEffects([r.effect])?.[0];
      const now = effects.get(sourceArea(r) ?? '')?.source.name;
      if (!effect || !now || !auraHolderOf(effect) || effect.source.name === now) continue;
      await tx.activeEffect.update({ where: { id: r.id }, data: { effect: toJson({ ...effect, source: { ...effect.source, name: now } }) } });
      renamed = true;
    }
    for (const r of rows) {
      const w = wantedKeys.get(`${sourceArea(r)}|${targetKey({ characterId: r.targetCharacterId, tokenId: r.targetTokenId })}`);
      if (!w || !areaById.get(w.areaId)!.onlyIf || r.hidden === hiddenOf(w)) continue;
      await tx.activeEffect.update({ where: { id: r.id }, data: { hidden: !r.hidden } });
      renamed = true;
    }
    const haveKeys = new Set(rows.map((r) => `${sourceArea(r)}|${targetKey({ characterId: r.targetCharacterId, tokenId: r.targetTokenId })}`));

    const stale = rows.filter((r) => !wantedKeys.has(`${sourceArea(r)}|${targetKey({ characterId: r.targetCharacterId, tokenId: r.targetTokenId })}`));
    // Those whose area is gone, and those that end as their creature leaves it (a staying trigger's too).
    const conditionRows = areaRows.filter((r) => readConditionSource(sourceArea(r)));
    const triggers = conditionRows.length ? await tx.mapArea.findMany({ where: { mapId, kind: 'trigger' } }) : [];
    const lost = conditionRows.filter((r) => {
      const { bond, areaId } = readConditionSource(sourceArea(r))!;
      if (bond === 'free') return false;
      if (!campaignAreas.has(areaId)) return true;
      const area = bond === 'inside' ? [...areas, ...triggers].find((a) => a.id === areaId) : undefined;
      if (!area) return false;
      // Its creature's tokens on this map: with none here any more, it has left.
      const its = tokens.filter((t) => (r.targetCharacterId ? t.characterId === r.targetCharacterId : t.id === r.targetTokenId));
      const outline = areaPath(area, frame).outline;
      return !its.some((t) => areaHitsToken(outline, frame, t, areaHitFor(area, frame)));
    });
    const over = [...stale, ...lost];
    const count = over.length ? await endRows(tx, { id: { in: over.map((r) => r.id) } }, ended) : 0;
    // A dead creature gets no new row; one it has stays until it leaves.
    const added = wanted.filter((w) => !haveKeys.has(`${w.areaId}|${targetKey(w)}`));
    const dead = new Set<string>();
    for (const id of new Set(added.map((w) => w.via))) if (await isDead(campaignId, byId.get(id)!, tx)) dead.add(id);
    const entered = added.filter((w) => !dead.has(w.via));
    const silenced: string[] = [];
    if (entered.length) {
      await tx.activeEffect.createMany({
        data: entered.map((w): Prisma.ActiveEffectCreateManyInput => {
          const area = areaById.get(w.areaId)!;
          const id = randomUUID();
          if (quiet.has(w.areaId)) silenced.push(id);
          return {
            id, campaignId,
            ...(w.characterId ? { targetCharacterId: w.characterId } : { targetTokenId: w.tokenId }),
            sourceTokenId: area.followTokenId, appliedById: area.authorId, hidden: hiddenOf(w),
            effect: ((w.via === area.followTokenId && holderEffects.get(w.areaId)) || effects.get(w.areaId)) as unknown as Prisma.InputJsonValue,
          };
        }),
      });
    }
    const seen: AurasSeen = {
      auras: zones.filter((a) => a.grant && entrySave(a.grant)), tokens, frame, sides,
      rowOf: (area, token) => {
        const characterId = token.characterId && characters.has(token.characterId) ? token.characterId : undefined;
        const w: ZoneTarget = { areaId: area.id, via: token.id, ...(characterId ? { characterId } : { tokenId: token.id }) };
        return heldOf(w) === 'no' || spares(w) ? null : { effect: effects.get(area.id)!, hidden: hiddenOf(w), targetCharacterId: characterId ?? null, targetTokenId: characterId ? null : token.id };
      },
    };
    return { entered, changed: count > 0 || ended.length > 0 || entered.length > 0 || renamed, seen, silenced, quiet: new Set(wanted.filter((w) => quiet.has(w.areaId)).map((w) => w.via)), stand };
  });
  if (result.changed) {
    await resendEffects(campaignId, io);
    await clearEffectConditions(ended);
    await setEffectConditions(io, campaignId, result.silenced);
  }
  await settleAntimagic(io, campaignId, mapId, result.quiet, result.silenced.length > 0 || ended.some((r) => inAntimagic(readEffects([r.effect]))), result.stand);
  return result;
}

/** Move the areas that follow this token, which stood at `from`, onto its centre; true where one moved (they are sent again). */
async function followToken(campaignId: string, mapId: string, tokenId: string, from?: { x: number; y: number }): Promise<boolean> {
  let sight = false;
  let to: 'gm' | 'token' | 'spirit' = 'gm';
  let fogged: { map: FramedMap; token: Token } | null = null;
  const moved = await withMapsLocked([mapId], async (tx) => {
    const following = await tx.mapArea.findMany({ where: { mapId, followTokenId: tokenId }, select: { id: true, effect: true, audience: true } });
    if (following.length === 0) return false;
    const map = await tx.map.findFirst({ where: { id: mapId, campaignId }, select: MAP_FRAME });
    const token = map && readTokens(map.tokens).find((t) => t.id === tokenId);
    if (!map || !token) return false;
    // Nothing of it reaches a player: neither the area again nor their sight, which would tell them that something moved.
    // Of the players, those on the token's plane alone may have it.
    if (token.visible !== false && following.some((a) => a.audience === 'ALL')) to = token.layer === 'spirit' ? 'spirit' : 'token';
    if (map.fogEnabled) fogged = { map, token };
    sight = to !== 'gm' && following.some((a) => a.audience === 'ALL' && (a.effect === 'magicalDarkness' || a.effect === 'heavilyObscured'));
    const centre = tokenCentre(token, frameOf(map, map.campaign.gameSystem, map.campaign.rules));
    await tx.mapArea.updateMany({ where: { id: { in: following.map((a) => a.id) } }, data: { anchorX: centre.x, anchorY: centre.y, exact: true } });
    return true;
  });
  // Under the painted fog before and after, it moved for nobody but whose own it is.
  const members = fogged && to !== 'gm' ? await sentBeforeOrAfter(campaignId, fogged, from) : undefined;
  if (members === null) to = 'gm';
  if (moved) await resendAreas(campaignId, mapId, to, members ?? undefined);
  // Darkness or fog that moves changes who sees whom (a wall that follows does not resend; unchanged).
  if (moved && sight && to !== 'gm') resendSightAfterChange(getSocketInstance(), campaignId, mapId, to);
  return moved;
}

/** The GMs, and the players and spectators for whom a token stands in the open now or stood in it at `from`; null where that is none of them. */
async function sentBeforeOrAfter(campaignId: string, { map, token }: { map: FramedMap; token: Token }, from: { x: number; y: number } | undefined): Promise<Set<string> | null> {
  const [cover, members] = await Promise.all([
    fogCoverOf(campaignId, map),
    prisma.campaignMembership.findMany({ where: { campaignId }, select: { userId: true, role: true } }),
  ]);
  const places = [token, ...(from ? [{ ...token, position: from }] : [])];
  const sent = members.filter((m) => m.role === 'GM' || places.some((t) => !cover.covers(t, viewerIdFor(m.role, m.userId), m.userId)));
  return sent.some((m) => m.role !== 'GM') ? new Set(sent.map((m) => m.userId)) : null;
}

/** Where a token stands on the map: its centre, for an area that follows it as it is placed. */
export function followAnchor(token: Token, frame: GridFrame): { anchorX: number; anchorY: number } {
  const c = tokenCentre(token, frame);
  return { anchorX: c.x, anchorY: c.y };
}

// ── Damage ──

// shortcut: in this process's memory and the last 1000 only, as long as one server runs a campaign and nobody applies an
// older card a second time; store it with the card to change that.
const dealtShares = new Set<string>();
export const SHARE_DEALT = 'That damage is dealt already';

/** Take a proposed share for dealing: how to give it back where the dealing fails, null where it is dealt already. */
export function claimShare(campaignId: string, shareId: string): (() => void) | null {
  const key = `${campaignId} ${shareId}`;
  if (dealtShares.has(key)) return null;
  dealtShares.add(key);
  if (dealtShares.size > 1000) dealtShares.delete(dealtShares.values().next().value!);
  return () => { dealtShares.delete(key); };
}

/** `area.damage`: to the GM alone, for each creature a zone's dice meet. */
export interface AreaDamageEvent {
  areaId: string;
  mapId: string;
  /** The token that stands in it; `characterId` where it is a character's, whose hit points are its sheet's. */
  tokenId: string;
  characterId?: string;
  /** The area's label, or its effect's name. */
  name: string;
  /**
   * Entering it, starting a turn in it, a trigger the DM resolved (services/areaTriggers.ts), travelling in it
   * (`moved`: Spike Growth, `dice` already counts every 5 feet), ending a turn near it, or being rammed by it (Flaming Sphere).
   */
  when: 'enter' | 'turnStart' | 'trigger' | 'moved' | 'turnEnd' | 'ram' | 'appear';
  /** The campaign's `effects` automation (a trigger's: `attackDamage`): `manual` only says it, `suggest` proposes `amount`, `auto` applied it. */
  mode: 'auto' | 'suggest' | 'manual';
  /** As the area holds it: "3d8". */
  dice: string;
  damageType: DamageType | null;
  /** The dice rolled; absent in `manual`. */
  rolled?: number;
  /** The save; `total` and `passed` absent in `manual`, or where it is the DM's to roll. */
  save?: { ability: AbilityKey; dc: number | null; total?: number | null; passed?: boolean | null };
  /** What it comes to: halved on a success, or 0 where the zone's spell takes none on one. Absent in `manual`. */
  amount?: number;
  /** Whether the server changed the hit points (`auto`). */
  applied: boolean;
  /** The condition a failed save gives: `dice` is then empty where the area deals none. */
  condition?: EffectCondition;
  /** A trap's damage part by part, where it has two or a save leaves one of them otherwise; `damageType` is then null where they differ, and `amount` (absent in `manual`) what each comes to. */
  parts?: Array<{ dice: string; type: DamageType | null; onSave?: DamageOnSave; amount?: number }>;
  /** Only where a trap's damage is not magical, for the DM who applies it (`suggest`, `manual`); any other's is. */
  magical?: false;
  /** Beside `magical` false, where no attack roll dealt it: a defense "from nonmagical attacks" does not hold against it. */
  attack?: false;
  /** A trap's attack roll was a 20: applied to a character at 0 hit points, two failed death saves. */
  critical?: true;
  /** A proposed amount's own id, sent back with the DM's apply: of two DM windows one deals it (`claimShare`). */
  shareId?: string;
}

/** The save DC of an area: its own, else the followed character's for the area's spell; a condition's, else its caster's. */
async function areaSaveDc(campaignId: string, area: MapArea, follow: Token | undefined): Promise<number | null> {
  if (area.saveDc !== null) return area.saveDc;
  const caster = follow?.characterId ?? (area.condition ? area.concentrationOf : null);
  if (!caster) return null;
  const c = await prisma.character.findFirst({ where: { id: caster, campaignId }, select: { data: true, gameSystem: true } });
  // A creature's concentration is held by its token.
  if (!c) return spellDcOf((await mapOfToken(campaignId, caster))?.token.statBlock, await areaSpellName(prisma, area));
  if (c.gameSystem !== 'FIFTH_EDITION') return null;
  const spell = area.label || area.spellId ? { name: area.label ?? '', id: area.spellId } : undefined;
  return fifthEditionSpellSaveDC(await castingSheet(campaignId, sheetAsRead(c.gameSystem, c.data), spell));
}

async function tellGms(io: Server, campaignId: string, event: AreaDamageEvent): Promise<void> {
  for (const s of stillInCampaign(await campaignSockets(io, campaignId), campaignId)) {
    if ((s as unknown as AuthenticatedFields).role === 'GM') s.emit('area.damage', event);
  }
}

/**
 * The caster of a zone (who plays its caster's sheet now, else its author; players alone, as the GMs have `area.damage`) is told whether a creature saved,
 * by the outcome word alone: no total, bonus, DC or roll. Told by the `effect.hook` line (a toast), only of a creature
 * they are sent whole and drawn, by the name they are sent it under, and never of a hidden row (the zone's name is the GM's then).
 * A player's glyph is always hidden (services/mapAreas.ts playersGlyph), so its caster is told nothing. A creature of
 * theirs own has the roll itself, and a save rolled in public (a player character's) is told to everyone as it is.
 */
async function tellCaster(io: Server, campaignId: string, area: MapArea, row: ZoneRow, token: Token, name: string, saved: { passed: boolean; secret?: boolean }, read?: Map<string, Seen>): Promise<void> {
  if (row.hidden || saved.secret === false) return;
  const sheetId = area.casterCharacterId ?? area.concentrationOf;
  const owner = sheetId && (await casterPlayers(prisma, [area])).get(sheetId);
  const casters = owner ? sheetPlayers({ id: sheetId, userId: owner }) : area.authorId ? [area.authorId] : [];
  const players = (await prisma.campaignMembership.findMany({ where: { campaignId, userId: { in: casters }, role: 'PLAYER' }, select: { userId: true } })).map((m) => m.userId);
  if (players.length === 0) return;
  // The sight pass zoneDamage made already, where it made one.
  const sight = read ?? await seenBy(campaignId, players.map((userId) => ({ userId, role: 'PLAYER' })));
  for (const s of stillInCampaign(await campaignSockets(io, campaignId), campaignId)) {
    const { role, userId } = s as unknown as AuthenticatedFields;
    if (role !== 'PLAYER' || !userId || !players.includes(userId)) continue;
    const seen = sight.get(userId);
    const raw = seen?.raw.get(token.id);
    if (!seen || !raw || !seen.tokenIds.has(token.id) || seen.controlled.has(token.id)) continue;
    s.emit('effect.hook', { effect: name, text: `${name}: ${tokenDisplayName(tokenSentTo(raw, false, false, true))} ${saved.passed ? 'Success' : 'Fail'}`, tokenId: token.id });
  }
}

/** What zoneDamage reads off a zone's row: whom it meets, whether it is hidden, and its name. */
export type ZoneRow = Pick<ActiveEffect, 'targetCharacterId' | 'targetTokenId' | 'hidden' | 'effect'>;

/** Per campaign, who has saved against which area with a condition this turn ("area|token"): the server's memory alone. */
const savedThisTurn = new Map<string, { turn: string; saved: Set<string> }>();

/**
 * Whether this creature may save against this area with a condition now, and notes that it did. Once a turn
 * (turnKey); with no turn, always. A turn's end is read from the record of the turn that just passed.
 */
function firstSave(campaignId: string, areaId: string, tokenId: string, when: AreaDamageEvent['when']): boolean {
  const record = savedThisTurn.get(campaignId);
  const key = `${areaId}|${tokenId}`;
  if (when === 'turnEnd') return !(record?.turn.split('|')[2] === tokenId && record.saved.has(key));
  const turn = turnKey(getCombatState(campaignId));
  if (turn === null) {
    savedThisTurn.delete(campaignId);
    return true;
  }
  if (record?.turn !== turn) {
    savedThisTurn.set(campaignId, { turn, saved: new Set([key]) });
    return true;
  }
  if (record.saved.has(key)) return false;
  record.saved.add(key);
  return true;
}

/** A turn has ended and its saves are judged: its record goes, so no later turn of the same creature is read from it. */
function forgetEndedTurn(campaignId: string): void {
  if (savedThisTurn.get(campaignId)?.turn !== turnKey(getCombatState(campaignId))) savedThisTurn.delete(campaignId);
}

/** A line for the DMs alone, as a turn hook says one (`effect.hook`, a toast). */
async function gmLine(io: Server, campaignId: string, payload: { effect: string; text: string; characterId?: string; tokenId?: string }): Promise<void> {
  for (const s of stillInCampaign(await campaignSockets(io, campaignId), campaignId)) {
    if ((s as unknown as AuthenticatedFields).role === 'GM') s.emit('effect.hook', payload);
  }
}

/** What the DMs read of a save against a condition. */
async function sayCondition(io: Server, campaignId: string, row: ZoneRow, token: Token, name: string, text: string): Promise<void> {
  await gmLine(io, campaignId, { effect: name, text: `${name}: ${token.name}, ${text}`, ...(row.targetCharacterId ? { characterId: row.targetCharacterId } : { tokenId: token.id }) });
}

/**
 * A zone's dice meet one creature: said, proposed or applied as the head of this file says; `mode` in place of the
 * `effects` automation (a trigger's); `dice` in place of the area's own (a path through Spike Growth: one roll for each 5 feet).
 * An area with a condition meets it too, with dice or without (services/areaConditions.ts).
 * A trap may deal a second kind of damage, say what a passed save leaves of each, and give a condition no save prevents;
 * one with `magical` false deals nonmagical damage. One that drops a creature (`fallFt`) deals falling damage as a part of its
 * own, which no save lessens, and leaves whoever took any of it prone (SRD 5.1, Falling). `judged` hears what the save rolled came to. `critical`: its attack roll was a 20 (services/trapAttacks.ts), so all its dice are doubled.
 */
export async function zoneDamage(...args: ZoneDamage): Promise<void> {
  const [, campaignId, area, row, token] = args;
  if (!area.saveAbility) return dealZone(...args);
  // Its player is asked for the save where they throw the dice by hand: this creature's part waits, nobody else's.
  return goOnWhileAsked(campaignId, { targetCharacterId: token.characterId, targetTokenId: token.id, hidden: row.hidden || token.visible === false }, 'area.damage', () => dealZone(...args));
}

async function dealZone(...args: ZoneDamage): Promise<void> {
  const back: Array<() => Promise<void>> = [];
  try {
    await landZone(back, ...args);
  } finally {
    // After the area's own conditions: damage back may end the concentration they hang on.
    for (const strike of back) await strike();
  }
}
type ZoneDamage = Parameters<typeof landZone> extends [unknown, ...infer Rest] ? Rest : never;

/** zoneDamage, but for the damage dealt back, left in `back`. */
async function landZone(back: Array<() => Promise<void>>, io: Server, campaignId: string, area: MapArea, row: ZoneRow, token: Token, follow: Token | undefined, when: AreaDamageEvent['when'], given?: AreaDamageEvent['mode'], dice?: string, critical = false, judged?: (passed: boolean | null) => void | Promise<void>): Promise<void> {
  // A dead creature is asked for no save and takes nothing (a character at 0 hit points still does).
  if (isAway(token) || await isDead(campaignId, token)) return;
  if (areaIsMagical(area) && inAntimagic((await heldEffectsOn(prisma, campaignId, token.characterId ? { characterId: token.characterId } : { tokenId: token.id })).map((h) => h.effect))) return;
  if (objectOf(token) && (area.condition || area.conditionAlways)) return landZone(back, io, campaignId, { ...area, condition: null, conditionAlways: null }, row, token, follow, when, given, dice, critical, judged);
  token = await asHiddenOn(campaignId, area.mapId, token);
  // An object is unaffected by what asks another save than Strength or Dexterity.
  if (objectOf(token) && area.saveAbility && !objectFailsSave(area.saveAbility)) return;
  const parts = damagePartsOf(area, dice, critical);
  const rolls = parts.length ? parts.map((p) => p.dice).join('+') : null;
  const always = area.conditionAlways as EffectCondition | null;
  const condition = (area.condition as EffectCondition | null) ?? null;
  if (!rolls && !condition && !always) return;
  const name = (row.effect as { name?: string } | null)?.name ?? area.label ?? 'Area';
  // Held already: no second condition, and no save where that is all there is (Black Tentacles: its dice, without one).
  let held = false;
  let noSave = false;
  if (condition) {
    held = (await conditionHeld(prisma, campaignId, area, row, token, name)).held;
    if (held) noSave = when === 'turnStart' && !!spellAreaCondition(await areaSpellName(prisma, area))?.heldTakesDamage;
    // A trap's Resolve says why nothing follows.
    if (held && !rolls && !always) return when === 'trigger' ? sayCondition(io, campaignId, row, token, name, `${condition} by it already.`) : undefined;
    if (!noSave && when !== 'trigger' && !firstSave(campaignId, area.id, token.id, when)) return;
  }
  let mode = given ?? await campaignEffectsMode(campaignId);
  // Robin 14.12.: a zone a player placed never applies by itself, whatever the tile says; the DM confirms. No author (feature aura, deleted account) counts as the DM's.
  if (mode === 'auto' && area.authorId && !(await prisma.campaignMembership.findFirst({ where: { campaignId, userId: area.authorId, role: 'GM' }, select: { id: true } }))) mode = 'suggest';
  // Null where the parts differ: `parts` says each.
  const type = parts.length > 0 && parts.every((p) => p.type === parts[0].type) ? parts[0].type : null;
  const split = parts.length > 1 || parts.some((p) => p.onSave);
  const partsTold = (amounts?: readonly number[]): Pick<AreaDamageEvent, 'parts'> => (split
    ? { parts: parts.map((p, i) => ({ dice: p.dice, type: p.type, ...(p.onSave && { onSave: p.onSave }), ...(amounts && { amount: amounts[i] }) })) } : {});
  const ability = noSave ? null : area.saveAbility as AbilityKey | null;
  const dc = ability ? await areaSaveDc(campaignId, area, follow) : null;
  const gives = condition && !held ? condition : null;
  const base: AreaDamageEvent = {
    areaId: area.id, mapId: area.mapId, tokenId: token.id, ...(row.targetCharacterId && { characterId: row.targetCharacterId }),
    name, when, mode, dice: rolls ?? '', damageType: type, ...partsTold(), ...(ability && { save: { ability, dc } }), applied: false, ...(parts.length > 0 && area.magical === false && { magical: false as const, ...(!area.attack && { attack: false as const }) }), ...(critical && { critical: true as const }), ...(gives && { condition: gives }),
  };
  const owed = ability && `${ABILITY_LABELS[ability]} saving throw${dc === null ? ' against the spell save DC' : `, DC ${dc}`}`;
  const byHand = async () => {
    if (rolls || condition || ability) await tellGms(io, campaignId, { ...base, mode: 'manual' });
    if (always) await sayCondition(io, campaignId, row, token, name, `${always}, whatever the save says.${escapeText(area, always)}`);
    if (area.fallFt && !objectOf(token)) await sayCondition(io, campaignId, row, token, name, `falls ${area.fallFt} feet: prone, unless it takes no damage from the fall.`);
    if (gives && owed) await sayCondition(io, campaignId, row, token, name, `${owed}: ${gives} on a failure.${escapeText(area, gives)}`);
  };
  if (mode === 'manual') return byHand();
  const gm = await gmRoller(campaignId);
  if (!gm) return byHand();
  // Dice on a creature some player is not sent would name it to them: secret then, the GMs' and the controlling player's
  // (the roll is theirs, so the dice history keeps it for them), the save below too; and the damage roll also goes to each
  // player who is sent the creature, live and in the dice history, by the ids stored with it (utils/logVisibility.ts).
  // A hidden row or token stays the GMs' alone.
  const sight = row.hidden ? null : await playersSeeing(campaignId, token.id);
  const kept = !!sight && !sight.every;
  const keeper = kept && token.visible !== false ? await playerController(campaignId, token.controlledBy ?? null) : null;
  const audience = kept && token.visible !== false && sight ? sightAudience(sight) : undefined;
  // Whose damage it is: the character a zone follows (Spirit Guardians), else the one whose concentration holds it. A creature's (its token's id) has no such features.
  const caster = follow?.characterId ?? area.concentrationOf;
  const dealer = caster ? (await prisma.character.findFirst({ where: { id: caster, campaignId }, select: { id: true } }))?.id : undefined;
  const dealt = await characterModifiers(campaignId, dealer);
  const rolled = rolls ? await rollForMember(io, keeper ?? gm, {
    expression: rolls, characterName: token.name, purpose: `${name} damage${typesText(parts)}`, kind: 'damage',
    ...((parts.length > 1 || (dealt.length > 0 && type)) && { damageParts: parts.map((p) => ({ expression: p.dice, type: p.type })) }),
    tokenId: token.id, mapId: area.mapId, ...((row.hidden || kept) && { secret: true }),
  }, undefined, undefined, undefined, audience, undefined, undefined, undefined, area.spellId ? dealt : undefined) : null;
  if (rolled && !rolled.ok) return byHand();
  // The larger of the two: half cover an effect gives (`coverOn`) is never more than any the place gives.
  const cover = ability !== 'dex' ? null : await coverFromArea(campaignId, area, token, follow);
  const saved = ability ? await rollRowSave(io, campaignId, row, ability, name, dc, cover ?? undefined, {
    // Never `vsSpellWithin5ft`: that is asked of the cast alone (services/combatEvents.ts), and what a zone does later is no spell being cast.
    askers: [follow?.id, caster], ...(ability === 'dex' && { coverOn: token }),
    tags: saveTags({ spell: !!area.spellId, trap: when === 'trigger', named: name, damage: [...new Set(parts.flatMap((p) => (p.fall ? [] : [p.type])))], effect: condition ? { modifiers: [{ kind: 'condition', condition }] } : readEffects([row.effect])?.[0] }),
    ...(kept ? { keptTo: keeper, ...(audience && { audience }) } : { namedTo: sightNamed(sight) }), mayAsk: true,
  }) : null;
  // The DM lets it go: what it would be is said.
  if (saved?.leftToDm) return byHand();
  if (saved) await judged?.(saved.passed);
  if (saved?.passed != null) await tellCaster(io, campaignId, area, row, token, name, { passed: saved.passed, secret: saved.secret }, sight?.seen);
  const savedAs = ability && { save: { ability, dc, total: saved?.total ?? null, passed: saved?.passed ?? null } };
  const diedMeanwhile = async () => {
    const map = await prisma.map.findUnique({ where: { id: area.mapId }, select: { tokens: true } });
    return isDead(campaignId, readTokens(map?.tokens).find((t) => t.id === token.id) ?? token);
  };
  let prone = false;
  let open = false;
  // The answer to its save may have taken minutes.
  if (saved && await diedMeanwhile()) return;
  if (rolled) {
    // A success halves, unless the zone's spell row says a success takes nothing (its id, else its name).
    // Black Tentacles: "or take 3d6 ... and be restrained", nothing on a success.
    const spellTakesNone = !!condition && !!spellAreaCondition(await areaSpellName(prisma, area))?.damage;
    const bySpell = saved && !spellTakesNone ? await spellSaveEffect(campaignId, { ...(area.spellId && { id: area.spellId }), name }) : null;
    const onSuccess = spellTakesNone || bySpell?.damage === 'none' ? 'none' : 'half';
    const outcome = saved?.passed == null ? null : saved.passed ? 'success' : 'fail';
    const evades = await evadesSave(campaignId, token, ability);
    const amounts = takenOnSave(parts, rolledAmounts(parts, rolled.roll), outcome, onSuccess, evades);
    // Nothing judged the save, or it halves (Evasion halves a failure) where the zone's spell does not say what a pass leaves: the DM's call.
    // An area the DM drew without a spell halves as its card says.
    const guess = !!area.spellId && bySpell?.from === 'default' && parts.some((p) => !p.onSave) && (outcome === 'success' || (outcome === 'fail' && evades));
    if (mode === 'auto' && ((saved && outcome === null) || guess)) open = true;
    const amount = amounts.reduce((sum, n) => sum + n, 0);
    const hits = mergedByType(parts.map((p, i) => ({ amount: amounts[i], type: p.type })));
    // Only a trap's attack roll is an attack: a fall and a save meet no defense "from nonmagical attacks" (utils/rules/effects/res.ts).
    const traits = { magical: area.magical !== false, ...(!area.attack && { attack: false }), ...(area.spellId && { spell: true }), ...(when === 'trigger' && { trap: true }) };
    const acts = (await campaignEffectsMode(campaignId)) !== 'manual';
    // Whether the fall itself hurts, asked before the hit: an immunity, or half of 1, leaves the creature standing.
    const fell = parts.findIndex((p) => p.fall);
    prone = !objectOf(token) && fell >= 0 && amounts[fell] > 0 && (await defend(campaignId, token, [{ amount: amounts[fell], type: 'bludgeoning' }], traits, acts, [])).amount > 0;
    let applied = false;
    if (mode === 'auto' && !open && amount > 0) {
      const attacker = follow ?? (area.concentrationOf ? await keeperOn(area.mapId, area.concentrationOf) : undefined);
      const reflecting = attacker ? await reflectsOf(campaignId, { holder: token, attacker, mapId: area.mapId }) : null;
      let blow: BlowTaken | null = null;
      if (row.targetCharacterId) {
        // The caster's damage: a kill is theirs (services/featureKill.ts).
        const [{ type: only }] = hits;
        // Of two kinds, each meets its defenses and the sheet takes one total: one hit, one save for concentration.
        const both = hits.length > 1 ? await defend(campaignId, token, hits, traits, acts, dealt) : null;
        const total = both?.amount ?? amount;
        applied = total === 0 || !!(await changeCharacterHitPoints(io, campaignId, row.targetCharacterId, -total, hits.length === 1 && only ? { type: only, ...traits } : undefined, dealer, critical, async (_tx, { taken, told, warded }) => { blow = { parts: both?.parts ?? [{ amount: taken, type: only }], taken: taken - warded, toldLess: told !== taken }; }, false, hits.flatMap((h) => h.type ?? [])));
      } else {
        const hit = await damageToken(io, campaignId, { mapId: area.mapId, tokenId: token.id, parts: hits, traits: { ...traits, silvered: false, adamantine: false }, attackerCharacterId: dealer, critical });
        applied = !('error' in hit);
        if (!('error' in hit)) blow = { parts: hit.defense.parts, taken: hit.amount };
      }
      const taken = blow;
      if (reflecting && taken) back.push(() => strikeBackAtSource(io, campaignId, reflecting, taken, row.hidden === true));
    }
    await tellGms(io, campaignId, { ...base, ...(open && { mode: 'suggest' as const }), rolled: rolled.roll.result, amount, applied, ...partsTold(amounts), ...savedAs, ...((mode === 'suggest' || open) && amount > 0 && { shareId: randomUUID() }) });
  } else if (condition || ability) {
    await tellGms(io, campaignId, { ...base, ...savedAs });
  }
  // What the damage just killed takes no condition: the token as it is now says so (a creature without a sheet keeps its hit points on it).
  if ((always || prone || gives) && await diedMeanwhile()) return;
  if (always) await giveSurely(io, campaignId, { ...area, condition: always }, row, token, name, mode !== 'auto');
  // The check to get free is not for standing up.
  if (prone) await giveSurely(io, campaignId, { ...area, condition: 'prone', escapeAbility: null, escapeDc: null }, row, token, name, mode !== 'auto' || open);
  if (!gives || !owed || saved?.passed === true) {
    if (gives && saved?.passed) await sayCondition(io, campaignId, row, token, name, `${owed}: success.`);
    return;
  }
  // Failed: on in `auto`, else the DM's to accept; so is a save nothing could judge.
  const failed = saved?.passed === false;
  const bond = await bondNow(campaignId, area, token);
  if (!bond) return sayCondition(io, campaignId, row, token, name, `${owed}: ${failed ? 'failure' : 'compare by hand'}. It left the area: ${gives} only while inside.`);
  const pending = !failed || mode !== 'auto';
  if (!(await giveAreaCondition(io, campaignId, area, row, token, name, dc, bond, pending))) return;
  const next = !failed ? `compare by hand, and accept ${gives} on a failure.` : pending ? `failure. Accept to make it ${gives}.` : `failure, ${gives}.`;
  await sayCondition(io, campaignId, row, token, name, `${owed}: ${next}${escapeText(area, gives)}`);
}

/** Who keeps an area up on this map: a character's token, or a creature's by its id (`concentrationOf` holds either). */
async function keeperOn(mapId: string, keeper: string): Promise<Token | undefined> {
  const map = await prisma.map.findUnique({ where: { id: mapId }, select: { tokens: true } });
  return readTokens(map?.tokens).find((t) => t.id === keeper || t.characterId === keeper);
}

/** One kind of damage of an area, with what a passed save leaves of it where the trap says. */
interface DamagePart { dice: string; type: DamageType | null; onSave: DamageOnSave | null; /** The fall's own part. */ fall?: true }

/** What an area deals: its dice (`dice` in their place), then a trap's second kind and its fall (movementCost.ts fallingDamage). A critical hit doubles the dice, never a whole number. */
function damagePartsOf(area: MapArea, dice: string | undefined, critical: boolean): DamagePart[] {
  const part = (expression: string | null, type: string | null, onSave: string | null): DamagePart[] =>
    (expression ? [{ dice: critical ? critExpression(expression) : expression, type: type as DamageType | null, onSave: onSave as DamageOnSave | null }] : []);
  const fall = area.fallFt ? fallingDamage(area.fallFt).expression : null;
  return [
    ...part(dice ?? area.damage, area.damageType, area.damageOnSave), ...part(area.extraDamage, area.extraDamageType, area.extraDamageOnSave),
    ...(fall ? [{ dice: fall, type: 'bludgeoning' as const, onSave: 'full' as const, fall: true as const }] : []),
  ];
}

const typesText = (parts: readonly DamagePart[]): string => {
  const types = [...new Set(parts.flatMap((p) => (p.type ? [p.type] : [])))];
  return types.length ? ` (${types.join(' and ')})` : '';
};

/**
 * What each part of a roll came to: each has one group of dice or one number, and a "+2" after its dice counts to it.
 * By part, not by type: two of one type may meet the save differently.
 */
export function rolledAmounts(parts: ReadonlyArray<{ dice: string }>, roll: { result: number; breakdown: { rolls: ReadonlyArray<{ total?: number; value?: number }> } }): number[] {
  if (parts.length === 1) return [Math.max(0, roll.result)];
  let at = 0;
  return parts.map(({ dice }) => {
    const first = roll.breakdown.rolls[at++];
    const flat = /d\d+([+-]\d+)$/.exec(dice)?.[1];
    if (flat) at++;
    return Math.max(0, (first?.total ?? first?.value ?? 0) + Number(flat ?? 0));
  });
}

/** What a save leaves of each part: `full` ones whole; the others by the area's rule or their own, those halved together rounded once. */
export function takenOnSave(parts: ReadonlyArray<{ onSave: DamageOnSave | null }>, amounts: readonly number[], outcome: 'success' | 'fail' | null, onSuccess: 'half' | 'none', evasion: boolean): number[] {
  const taken = [...amounts];
  for (const rule of ['half', 'none'] as const) {
    const at = parts.flatMap((p, i) => ((p.onSave ?? onSuccess) === rule ? [i] : []));
    if (at.length === 0) continue;
    const left = damageForOutcome(at.map((i) => ({ amount: amounts[i], type: null })), outcome, rule, evasion);
    at.forEach((i, n) => { taken[i] = left?.parts[n].amount ?? 0; });
  }
  return taken;
}

/** The parts that deal something, each type once: a resistance halves a type's damage as one. */
function mergedByType(parts: ReadonlyArray<Pick<DamagePart, 'type'> & { amount: number }>): Array<Pick<DamagePart, 'type'> & { amount: number }> {
  const by = new Map<DamageType | null, number>();
  for (const p of parts) if (p.amount > 0) by.set(p.type, (by.get(p.type) ?? 0) + p.amount);
  return [...by].map(([type, amount]) => ({ type, amount }));
}

/** What the DMs are told of getting free of a trap's condition; empty where the trap says nothing. The creature's own reminder has no DC (areaConditions.ts). */
const escapeText = (area: MapArea, condition: string): string =>
  (trapEscape(area, condition) ? ` To get free: a ${ABILITY_LABELS[area.escapeAbility as AbilityKey]} check, DC ${area.escapeDc}.` : '');

/** The condition of `area` given whatever its save says, until it is taken off: on, or for the DM to accept (`pending`). */
async function giveSurely(io: Server, campaignId: string, area: MapArea, row: ZoneRow, token: Token, name: string, pending: boolean): Promise<void> {
  const always = area.condition as EffectCondition;
  const own: MapArea = { ...area, conditionLasts: 'removed', conditionRounds: null, conditionSave: null };
  const given = await giveAreaCondition(io, campaignId, own, row, token, name, null, 'free', pending);
  const said = !given ? `${always} by it already, or waiting for you.` : pending ? `accept to make it ${always}.` : `${always}.`;
  await sayCondition(io, campaignId, row, token, name, `${said}${escapeText(area, always)}`);
}

/**
 * What the condition is bound to, for this creature where it stands now; null where it lasts only inside a zone the
 * creature has left (a walk that went on through). A trigger reaches creatures outside its square (its burst, its door):
 * theirs is bound to nothing.
 */
async function bondNow(campaignId: string, area: MapArea, token: Token): Promise<ConditionBond | null> {
  const bond = conditionBond(area);
  if (bond !== 'inside') return bond;
  const map = await prisma.map.findFirst({ where: { id: area.mapId, campaignId }, select: MAP_FRAME });
  if (!map) return null;
  const frame = await coveredFrame(prisma, map);
  const now = readTokens(map.tokens).find((t) => t.id === token.id) ?? token;
  if (areaHitsToken(areaPath(area, frame).outline, frame, now, areaHitFor(area, frame))) return 'inside';
  return area.kind === 'trigger' ? 'free' : null;
}

/** A spell's area that saves as it appears (Entangle, Grease): every creature inside it now is met. */
export async function appearSaves(io: Server, campaignId: string, areaId: string): Promise<void> {
  const area = await prisma.mapArea.findUnique({ where: { id: areaId } });
  if (!area || area.kind !== 'area' || (area.damageWhen !== 'appear' && area.damageWhen !== 'appearEnterTurnEnd')) return;
  const map = await prisma.map.findFirst({ where: { id: area.mapId, campaignId }, select: MAP_FRAME });
  if (!map) return;
  const frame = await coveredFrame(prisma, map);
  const tokens = readTokens(map.tokens);
  const follow = area.followTokenId ? tokens.find((t) => t.id === area.followTokenId) : undefined;
  const { outline } = areaPath(area, frame);
  const sides = await sidesOf(campaignId, tokens);
  for (const token of tokens) {
    if (!zoneTouches(area, token, follow, sides) || !areaHitsToken(outline, frame, token, areaHitFor(area, frame))) continue;
    await bestEffort('area.appear', async () => zoneDamage(io, campaignId, area, await rowFor(campaignId, area, token), token, follow, 'appear'));
  }
}

/**
 * The cover a token has from an area's point of origin against its Dexterity save (SRD 5.1, "Cover"), where the
 * campaign plays with Cover (Campaign.optionalRules): +2 for half cover, +5 for three-quarters, traced from the area's
 * anchor with the map's walls and creatures (utils/rules/optionalRules.ts coverFrom). Null for none. The creature an aura follows gives no cover from its own aura.
 * Total cover: a spell's area does not reach the creature at all (coveredFrame), and one that goes round the corner meets it
 * with no cover left. In an area drawn by hand, and where the campaign's `wallsStopAreas` is off, it counts as three-quarters (+5) and the DM judges.
 */
async function coverFromArea(campaignId: string, area: MapArea, token: Token, follow: Token | undefined): Promise<{ label: string; amount: number } | null> {
  const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { optionalRules: true, gameSystem: true, rules: true } });
  if (campaign?.gameSystem !== 'FIFTH_EDITION' || !optionalRulesOf(campaign.optionalRules).cover) return null;
  const map = await prisma.map.findUnique({
    where: { id: area.mapId },
    select: { ...FOG_SELECT, wallSegments: true, tokens: true },
  });
  if (!map) return null;
  const walls = (Array.isArray(map.wallSegments) ? map.wallSegments : []) as unknown as WallSegment[];
  const creatures = (await asHidden(campaignId, map, readTokens(map.tokens))).filter((t) => t.type !== 'object' && t.visible !== false && (t.layer ?? 'token') === 'token' && t.id !== follow?.id);
  const placed = creatures.find((t) => t.id === token.id) ?? token;
  const level = coverFrom({ point: { x: area.anchorX, y: area.anchorY } }, placed, map, walls, creatures);
  if (!level || level === 'none' || (level === 'total' && area.spellId && tableRulesOf(campaign.rules).wallsStopAreas)) return null;
  const counted = level === 'total' ? 'threeQuarters' : level;
  return { label: level === 'total' ? `${coverLabel('total')} +${COVER_BONUS.threeQuarters} Dex save` : coverLabel(counted, 'Dex save'), amount: COVER_BONUS[counted] };
}

/** The zone rows with dice on this token (or its character), each with its area. */
async function damageRowsOn(campaignId: string, mapId: string, token: Token, areaIds?: readonly string[]): Promise<Array<{ area: MapArea; row: ActiveEffect }>> {
  const rows = await prisma.activeEffect.findMany({
    where: { ...areaRowsWhere(campaignId), pending: false, OR: [{ targetTokenId: token.id }, ...(token.characterId ? [{ targetCharacterId: token.characterId }] : [])] },
  });
  const areas = await prisma.mapArea.findMany({ where: { mapId, kind: 'area', ...DEALS, damageWhen: 'enter', ...(areaIds && { id: { in: [...areaIds] } }) } });
  return areas.flatMap((area) => rows.filter((r) => sourceArea(r) === area.id).map((row) => ({ area, row })));
}

async function dealAll(io: Server, campaignId: string, mapId: string, token: Token, hits: Array<{ area: MapArea; row: ActiveEffect }>, when: AreaDamageEvent['when']): Promise<void> {
  if (hits.length === 0) return;
  const tokens = readTokens((await prisma.map.findUnique({ where: { id: mapId }, select: { tokens: true } }))?.tokens ?? []);
  for (const { area, row } of hits) {
    await bestEffort('area.damage', () => zoneDamage(io, campaignId, area, row, token, tokens.find((t) => t.id === area.followTokenId), when));
  }
}

// ── The move hook and the clock ──

/** After a token moved: its areas follow it, the zones are worked out again, and a zone with dice it entered on its way meets it. */
export async function areasAfterMove(io: Server, event: TokenMovedEvent): Promise<void> {
  // Most maps hold no area: a move there costs one count, no lock, unless a feature aura may be on it.
  if ((await prisma.mapArea.count({ where: { mapId: event.mapId } })) === 0
    && (await featureAuraMaps(event.campaignId, await prisma.map.findMany({ where: { id: event.mapId, campaignId: event.campaignId }, select: { id: true, tokens: true } }))).size === 0) return;
  const movers = event.group ?? [event.tokenId];
  for (const id of movers) await followToken(event.campaignId, event.mapId, id, event.groupFrom?.get(id) ?? (id === event.tokenId ? event.from : undefined));
  if (event.kind !== 'undo') await bestEffort('area.path', () => pathDamage(io, event));
  const { seen } = await workOutZones(io, event.campaignId, event.mapId);
  if (event.kind === 'undo') return;
  // Each token of a group move has its own event, with its own way: each meets what it entered there.
  await bestEffort('area.enter', () => enterDamage(io, event));
  if (seen?.auras.length) await bestEffort('aura.enter', () => enterAuras(io, event, seen));
}

/**
 * The turn as the record of who entered what reads it: the fight's turn id, round, the creature whose turn it is and the
 * count of turns that creature has begun (initiativeState.ts turnsBegun, so a GM who passes the turn back still makes a
 * new one, and so does a new fight). Null outside a fight and before its first turn: every move is a turn of its own there.
 */
export function turnKey(state: Pick<CombatState, 'active' | 'round' | 'currentTokenId' | 'turnsBegun' | 'turnId'>): string | null {
  if (!state.active || !state.currentTokenId) return null;
  // The turn id is new with each turn, and a new fight's first turn is no turn of the last one's, whatever its round and counts.
  return `${state.turnId ?? ''}|${state.round}|${state.currentTokenId}|${state.turnsBegun?.[state.currentTokenId] ?? 0}`;
}

/** Per campaign, the zones each creature has entered this turn ("area|token"): the server's memory alone, never sent. */
const enteredThisTurn = new Map<string, { turn: string; entered: Set<string> }>();

/**
 * Whether entering this zone meets this creature now, and marks it met (unless `mark` is false): once per creature, area
 * and turn. A new turn forgets the last one's. With no turn (`null`), always.
 */
export function firstEntry(campaignId: string, turn: string | null, areaId: string, tokenId: string, mark = true): boolean {
  if (turn === null) {
    enteredThisTurn.delete(campaignId);
    return true;
  }
  let record = enteredThisTurn.get(campaignId);
  if (record?.turn !== turn) {
    record = { turn, entered: new Set() };
    enteredThisTurn.set(campaignId, record);
  }
  const key = `${areaId}|${tokenId}`;
  if (record.entered.has(key)) return false;
  if (mark) record.entered.add(key);
  return true;
}

/**
 * A GM resolved a proposed crossing (areaTriggers.ts resolveTrigger): it is the entry of the turn it was made on, unless
 * that turn has met the creature already. Made on a turn gone by, it deals and marks nothing.
 */
export function crossingEntry(campaignId: string, turn: string, areaId: string, tokenId: string): boolean {
  return turn === turnKey(getCombatState(campaignId)) && firstEntry(campaignId, turn, areaId, tokenId);
}

/**
 * After a move: each zone with dice on entering that the token moved into meets it, once a turn (firstEntry). In a fight,
 * along its way; outside one, for a teleport and for the GM's REST placing, where it lands.
 * shortcut: only a push and an acting creature's counted move say their way (event `path`); for any other the straight line
 * between its ends stands in. A crossing judged on that line alone (the move ends outside) is
 * a card to the GMs (areaTriggers.ts proposeCrossing): nothing is rolled until one resolves it, and only then is it the
 * turn's entry.
 */
async function enterDamage(io: Server, event: TokenMovedEvent): Promise<void> {
  const areas = await prisma.mapArea.findMany({ where: { mapId: event.mapId, kind: 'area', ...DEALS, damageWhen: { in: ['enter', 'appearEnterTurnEnd'] } } });
  if (areas.length === 0) return;
  const map = await prisma.map.findFirst({ where: { id: event.mapId, campaignId: event.campaignId }, select: MAP_FRAME });
  const tokens = map ? readTokens(map.tokens) : [];
  const token = tokens.find((t) => t.id === event.tokenId);
  if (!map || !token || isAway(token)) return;
  const frame = await coveredFrame(prisma, map);
  const turn = turnKey(getCombatState(event.campaignId));
  const landing = turn === null || event.kind === 'teleport' || event.kind === 'put';
  const pathKnown = (event.path?.length ?? 0) > 0;
  // Web asks a creature that enters during its own turn: a shove on another's turn asks nothing. One outside the initiative
  // order has no turn of its own, so entering asks it.
  const fight = getCombatState(event.campaignId);
  const othersTurn = turn !== null && fight.currentTokenId !== token.id && fight.combatants.some((c) => c.tokenId === token.id);
  const unasked = new Set<string>();
  for (const area of othersTurn ? areas.filter((a) => a.condition) : []) {
    if (spellAreaCondition(await areaSpellName(prisma, area))?.ownTurnOnly) unasked.add(area.id);
  }
  const sides = await sidesOf(event.campaignId, tokens);
  const entered = areas.filter((a) => !unasked.has(a.id)).flatMap((area) => {
    const { outline } = areaPath(area, frame);
    const hit = areaHitFor(area, frame);
    if (!zoneTouches(area, token, tokens.find((t) => t.id === area.followTokenId), sides)) return [];
    if (!movedInto(outline, frame, token, event.from, event.to, landing, event.path, hit)) return [];
    const guessed = !landing && !pathKnown && !areaHitsToken(outline, frame, { ...token, position: event.to }, hit);
    // A guessed crossing does not use the turn's entry up: the GM's Resolve does.
    if (!firstEntry(event.campaignId, turn, area.id, token.id, !guessed)) return [];
    return [{ area, guessed }];
  });
  if (entered.length === 0) return;
  for (const { area } of entered.filter((e) => e.guessed)) {
    await bestEffort('area.crossing', () => proposeCrossing(io, event.campaignId, area, token, turn!));
  }
  const met = entered.filter((e) => !e.guessed).map((e) => e.area);
  if (met.length === 0) return;
  // Its zone row where it stopped inside; where it went on through, the row it would have had (Grease keeps none).
  const rows = await damageRowsOn(event.campaignId, event.mapId, token, met.map((a) => a.id));
  for (const area of met) {
    const row = rows.find((r) => r.area.id === area.id)?.row
      ?? { ...(await rowFor(event.campaignId, area, token)), effect: { name: zoneEffect({ ...area, damageWhen: 'enter' }, 0)?.name ?? area.label ?? 'Area' } as unknown as Prisma.JsonValue };
    await bestEffort('area.damage', () => zoneDamage(io, event.campaignId, area, row, token, tokens.find((t) => t.id === area.followTokenId), 'enter'));
  }
}

/**
 * After a move: each aura that asks a save of who enters it (AuraGrants `save.on`) asks the moved token, by the same rules as
 * enterDamage: the path taken, once a turn. A holder that moves up to a creature asks it nothing, nor one that moves along with it.
 * Its effect needs no row: a creature that went on through has none. A crossing judged on a straight line is said to the DM alone.
 */
async function enterAuras(io: Server, event: TokenMovedEvent, { auras, tokens, frame, sides, rowOf }: AurasSeen): Promise<void> {
  const token = tokens.find((t) => t.id === event.tokenId);
  if (!token || isAway(token) || (await isDead(event.campaignId, token))) return;
  const turn = turnKey(getCombatState(event.campaignId));
  const landing = turn === null || event.kind === 'teleport' || event.kind === 'put';
  for (const area of auras) {
    const { outline } = areaPath(area, frame);
    const hit = areaHitFor(area, frame);
    if (area.followTokenId === token.id || event.group?.includes(area.followTokenId!) || !zoneTouches(area, token, tokens.find((t) => t.id === area.followTokenId), sides)) continue;
    const row = rowOf(area, token);
    if (!row || !movedInto(outline, frame, token, event.from, event.to, landing, event.path, hit)) continue;
    const guessed = !landing && !event.path?.length && !areaHitsToken(outline, frame, { ...token, position: event.to }, hit);
    if (!firstEntry(event.campaignId, turn, area.id, token.id, !guessed)) continue;
    const save = entrySave(row.effect)!;
    if (guessed) await sayCondition(io, event.campaignId, { ...row, effect: toJson(row.effect) as Prisma.JsonValue }, token, row.effect.name, `may have gone through the aura: if it did, ask it for a DC ${save.dc} ${ABILITY_LABELS[save.ability]} save`);
    else await bestEffort('aura.save', () => auraSaveOnEntry(io, event.campaignId, { ...row, id: randomUUID(), sourceCharacterId: null, sourceTokenId: area.followTokenId }, row.effect, save));
  }
}

/**
 * These areas of a map are about to end: a condition one of them holds a creature by goes on by another area of the same
 * caster's spell that holds the creature too (Web cast again over the old one). That one asked no save of it, as it was
 * held already (conditionHeld). Only between two areas the same members are sent.
 * shortcut: the area cast again goes on holding the creature without its new save; ask that save at the cast if it is ever wanted.
 */
async function passOnConditions(campaignId: string, mapId: string, ending: readonly MapArea[]): Promise<void> {
  const bound = ending.filter((a) => a.condition && a.concentrationOf);
  if (bound.length === 0) return;
  await withMapsLocked([mapId], async (tx) => {
    const others = await tx.mapArea.findMany({ where: { mapId, kind: 'area', condition: { not: null }, concentrationOf: { not: null }, id: { notIn: ending.map((a) => a.id) } }, orderBy: { createdAt: 'desc' } });
    const map = others.length ? await tx.map.findFirst({ where: { id: mapId, campaignId }, select: MAP_FRAME }) : null;
    if (!map) return;
    const frame = await coveredFrame(tx, map);
    const tokens = readTokens(map.tokens);
    const spellOf = async (area: MapArea) => (await areaSpellName(tx, area))?.trim().toLowerCase();
    const rows = await tx.activeEffect.findMany({ where: areaRowsWhere(campaignId) });
    for (const area of bound) {
      const spell = await spellOf(area);
      for (const next of others) {
        if (next.concentrationOf !== area.concentrationOf || next.condition !== area.condition || next.audience !== area.audience || next.hiddenFromPlayers !== area.hiddenFromPlayers || !spell || (await spellOf(next)) !== spell) continue;
        const { outline } = areaPath(next, frame);
        for (const row of rows) {
          const effect = readEffects([row.effect])?.[0];
          const from = readConditionSource(effect?.source.id);
          if (!effect || !from || from.bond === 'free' || from.areaId !== area.id) continue;
          const inside = tokens.some((t) => (row.targetCharacterId ? t.characterId === row.targetCharacterId : t.id === row.targetTokenId) && areaHitsToken(outline, frame, t, areaHitFor(next, frame)));
          const has = rows.some((r) => r.targetCharacterId === row.targetCharacterId && r.targetTokenId === row.targetTokenId && readConditionSource(sourceArea(r))?.areaId === next.id);
          if (!inside || has) continue;
          const held = toJson({ ...effect, source: { ...effect.source, id: conditionSourceId(from.bond, next.id) } });
          await tx.activeEffect.update({ where: { id: row.id }, data: { effect: held } });
          row.effect = held as Prisma.JsonValue;
        }
      }
    }
  });
}

/** End these areas (their clock ran out, their concentration ended): each map's readers are told, and its zones worked out again. */
export async function endAreas(io: Server, campaignId: string, rows: readonly MapArea[]): Promise<void> {
  for (const mapId of new Set(rows.map((r) => r.mapId))) {
    await bestEffort('areas.recast', () => passOnConditions(campaignId, mapId, rows.filter((r) => r.mapId === mapId)));
    await dropAreas(campaignId, mapId, rows.filter((r) => r.mapId === mapId));
    await syncZones(io, campaignId, mapId);
  }
}

/**
 * These areas' clocks ran out: each ends, but a Wall of Stone held to the end stays, its clock and caster let go (areaConcentration.ts).
 * With the round clock by hand they stay at 0, and the GMs are told of those in `ran`, whose clock ran out just now.
 */
async function expire(io: Server, campaignId: string, rows: readonly MapArea[], ran: ReadonlySet<string>): Promise<void> {
  const stays = await permanentAtClockEnd(rows);
  if (stays.size) {
    await prisma.mapArea.updateMany({ where: { id: { in: [...stays] } }, data: { remainingRounds: null, concentrationOf: null } });
    for (const mapId of new Set(rows.filter((r) => stays.has(r.id)).map((r) => r.mapId))) await resendAreas(campaignId, mapId);
  }
  const ended = rows.filter((r) => !stays.has(r.id));
  const nameOf = (row: MapArea) => row.label ?? EFFECT_NAMES[row.effect] ?? 'Area';
  if (rows.length && !(await clockWritesSheets(campaignId))) {
    await prisma.mapArea.updateMany({ where: { id: { in: ended.map((r) => r.id) }, remainingRounds: { lt: 0 } }, data: { remainingRounds: 0 } });
    for (const row of rows.filter((r) => stays.has(r.id))) await gmLine(io, campaignId, { effect: nameOf(row), text: `${nameOf(row)}: it is permanent now.` });
    for (const row of ended.filter((r) => ran.has(r.id))) {
      await resendAreas(campaignId, row.mapId);
      await gmLine(io, campaignId, { effect: nameOf(row), text: `${nameOf(row)}: its time is over. Remove the area to end it.` });
    }
    return;
  }
  await endAreas(io, campaignId, ended);
  // The spell's duration is over, and so is the concentration on it.
  await endConcentrationOfAreas(campaignId, ended);
}

/**
 * The turn has passed (services/effectClock.ts onTurnChange): count the
 * areas' rounds, end what ran out, and meet the new combatant with the dice
 * of each zone it starts its turn in.
 */
export async function onAreaTurn(io: Server, campaignId: string, change: TurnChange): Promise<void> {
  await bestEffort('areas.clock', async () => {
    const inOrder = new Set(getCombatState(campaignId).combatants.map((c) => c.tokenId));
    const clocked = await prisma.mapArea.findMany({ where: { map: { campaignId }, remainingRounds: { not: null } }, select: { id: true, followTokenId: true, remainingRounds: true } });
    const ticking = clocked.filter((a) => (change.next !== null && a.followTokenId === change.next) || (change.roundWrapped && !(a.followTokenId && inOrder.has(a.followTokenId))));
    if (ticking.length) {
      await prisma.mapArea.updateMany({ where: { id: { in: ticking.map((a) => a.id) }, remainingRounds: { gt: 0 } }, data: { remainingRounds: { decrement: 1 } } });
      const ran = new Set(ticking.filter((a) => a.remainingRounds === 1).map((a) => a.id));
      await expire(io, campaignId, await prisma.mapArea.findMany({ where: { id: { in: ticking.map((a) => a.id) }, remainingRounds: { lte: 0 } } }), ran);
    }
    if (!change.prev && !change.next) return;
    const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { currentMapId: true } });
    const map = campaign?.currentMapId ? await prisma.map.findUnique({ where: { id: campaign.currentMapId }, select: { ...MAP_FRAME, id: true } }) : null;
    const ending = map && change.prev ? readTokens(map.tokens).find((t) => t.id === change.prev) : undefined;
    if (map && ending) await turnEndDamage(io, campaignId, map.id, ending);
    if (map && ending) await burningTurnEnd(io, campaignId, map.id, ending);
    forgetEndedTurn(campaignId);
    const token = map && change.next ? readTokens(map.tokens).find((t) => t.id === change.next) : undefined;
    if (!map || !token) return;
    // The net under every way a creature stands again: whoever does takes its rows before their dice.
    await bestEffort('zones at a turn start', async () => { await syncZones(io, campaignId, map.id); });
    // A Wall of Fire deals at a turn's end, not its start.
    const burning = new Set((await fireWallsOn(map.id, frameOf(map, map.campaign.gameSystem, map.campaign.rules))).flatMap((w) => (w.wall ? [w.wall.id] : [])));
    await dealAll(io, campaignId, map.id, token, (await damageRowsOn(campaignId, map.id, token)).filter((h) => !burning.has(h.area.id)), 'turnStart');
  });
}

/** Time passes outside a fight: ten rounds a minute off every area's clock, and what ran out ends. */
export async function passAreaTime(io: Server, campaignId: string, minutes: number): Promise<void> {
  await bestEffort('areas.time', async () => {
    const running = await prisma.mapArea.findMany({ where: { map: { campaignId }, remainingRounds: { gt: 0, lte: minutes * 10 } }, select: { id: true } });
    await prisma.mapArea.updateMany({ where: { map: { campaignId }, remainingRounds: { not: null } }, data: { remainingRounds: { decrement: minutes * 10 } } });
    await expire(io, campaignId, await prisma.mapArea.findMany({ where: { map: { campaignId }, remainingRounds: { lte: 0 } } }), new Set(running.map((a) => a.id)));
  });
}

/**
 * The map as a player is sent it, with each line area that blocks sight as a
 * wall: so which tokens they are sent, and the sight their page draws, stop
 * at it. A no-op for a map without such areas. Magical darkness comes with it
 * (withMagicalDarkness).
 */
export async function withAreaWalls<M extends Parameters<typeof frameOf>[0] & { id: string; wallSegments: Prisma.JsonValue }>(map: M): Promise<M & MagicalDarkness> {
  const lit = await withMagicalDarkness(map);
  // Lines only: the cone rule does not change one.
  // A DM-only area is no player's wall: they are never sent it.
  const areas = await prisma.mapArea.findMany({ where: { mapId: map.id, kind: 'area', audience: 'ALL', blocksSight: true } });
  if (areas.length === 0) return lit;
  const walls: WallSegment[] = areaWalls(areas, frameOf(map)).filter((w) => w.blocksSight)
    .map((w) => ({ id: w.id, x1: w.x1, y1: w.y1, x2: w.x2, y2: w.y2, type: 'wall' }));
  const stored = Array.isArray(map.wallSegments) ? map.wallSegments : [];
  return { ...lit, wallSegments: [...stored, ...walls] as unknown as Prisma.JsonValue };
}

/** A map with the magical darkness, the fog and the area lights players are sent on it (utils/spirit-layer.ts SightFrame). */
export interface MagicalDarkness { magicalDarkness?: DarknessOutline[]; heavilyObscured?: FogArea[]; borneAt?: SightFrame['borneAt']; areaLights?: AreaLight[]; sides?: SightFrame['sides'] }

/** The area effects sight reads off the map: magical darkness, fog, and the light a Light or Daylight sheds. */
export const SIGHT_EFFECTS = ['magicalDarkness', 'heavilyObscured', 'light', 'dimLight'] as const;

/**
 * The map with the outlines of its magical darkness (effect `magicalDarkness`,
 * audience ALL), its fog (effect `heavilyObscured`) and the lights its areas shed (effect `light` or `dimLight`),
 * for the sight a player's tokens have on it: the same areas their page draws
 * darkness and light from. A no-op for a map without any. Read afresh
 * wherever a map is read to decide who sees a token. An area that follows a
 * token stands where the map's own `tokens` have it, not at its stored anchor,
 * which moves only after the move is told (followToken).
 */
export async function withMagicalDarkness<M extends Parameters<typeof frameOf>[0] & { id: string; tokens?: unknown }>(map: M): Promise<M & MagicalDarkness> {
  return (await sightMapReader(map))(map.tokens);
}

/** withMagicalDarkness for the same map with its tokens as they stood at different moments (before and after a move), the areas read once. */
export async function sightMapReader<M extends Parameters<typeof frameOf>[0] & { id: string; tokens?: unknown }>(map: M): Promise<(tokens: unknown) => M & MagicalDarkness> {
  const areas = await prisma.mapArea.findMany({ where: { mapId: map.id, kind: 'area', audience: 'ALL', effect: { in: [...SIGHT_EFFECTS] } } });
  // Whom an invisible creature is hidden from hangs on its side.
  const sides = await sidesForSight(async () => (await prisma.map.findUnique({ where: { id: map.id }, select: { campaignId: true } }))?.campaignId, readTokens(map.tokens as Prisma.JsonValue));
  const known = sides.size > 0 ? { ...map, sides } : map;
  if (areas.length === 0) return () => known;
  // Only a cone depends on the game system (its rule).
  const gameSystem = areas.some((a) => a.shape === 'cone')
    ? (await prisma.map.findUnique({ where: { id: map.id }, select: { campaign: { select: { gameSystem: true } } } }))?.campaign.gameSystem
    : undefined;
  const frame = frameOf(map, gameSystem);
  const sightOf = (standing: MapArea[]) => {
    const fog = fogAreas(standing, frame);
    return { magicalDarkness: darknessOutlines(standing, frame), ...(fog.length > 0 && { heavilyObscured: fog }) };
  };
  return (tokens) => {
    const standing = areasAtTokens(areas, readTokens(tokens as Prisma.JsonValue), frame);
    const lights = areaLights(standing, frame);
    const borne = new Set(standing.flatMap((a) => (a.followTokenId ? [a.followTokenId] : [])));
    return {
      ...known, ...sightOf(standing),
      ...(borne.size > 0 && { borneAt: (id: string, at: Pt) => (borne.has(id) ? sightOf(standing.map((a) => (a.followTokenId === id ? { ...a, anchorX: at.x, anchorY: at.y, exact: true } : a))) : null) }),
      ...(lights.length > 0 && { areaLights: lights }),
    };
  };
}

/** The maps a feature aura may be on: a row of one there, an effect in force that gives one on a token there, or a bound character whose sheet gives one. */
async function featureAuraMaps(campaignId: string, maps: ReadonlyArray<{ id: string; tokens: Prisma.JsonValue }>): Promise<Set<string>> {
  const rows = await prisma.activeEffect.findMany({ where: areaRowsWhere(campaignId), select: { effect: true } });
  const on = maps.map((m) => {
    const tokens = readTokens(m.tokens);
    return { id: m.id, tokens: tokens.map((t) => t.id), bound: tokens.flatMap((t) => (t.characterId ? [t.characterId] : [])) };
  });
  const bound = [...new Set(on.flatMap((m) => m.bound))];
  const applied = await appliedAurasOn(prisma, campaignId, bound, on.flatMap((m) => m.tokens));
  const characters = bound.length === 0 ? [] : await prisma.character.findMany({ where: { id: { in: bound }, campaignId, gameSystem: 'FIFTH_EDITION' }, select: { id: true, data: true, gameSystem: true } });
  const sheetGives = new Set(characters.filter((c) => { const sheet = sheetAsRead(c.gameSystem, c.data); return featureAuras(collectModifiers({ sheet, applied: applied.get(`c:${c.id}`) }), sheet).length > 0; }).map((c) => c.id));
  const given = (key: string) => !!applied.get(key)?.some(effectGivesAura);
  return new Set(on.filter((m) => rows.some((r) => sourceArea(r)?.startsWith(featureAuraId(m.id, '', '').slice(0, -1)))
    || m.tokens.some((id) => given(`t:${id}`)) || m.bound.some((id) => given(`c:${id}`) || sheetGives.has(id))).map((m) => m.id));
}

/** The side of creatures on these maps changed (a controller an effect gave or took, a summon let go): whom the auras reach is worked out again. */
export async function zonesAfterSides(io: Server, campaignId: string, mapIds: Iterable<string>): Promise<void> {
  for (const mapId of mapIds) await bestEffort('zones after a changed side', async () => { await syncZones(io, campaignId, mapId); });
}

/** The same on the map the table is on, where a member's role changed or a member left: whose tokens a player controls did too. */
export async function zonesAfterMembers(io: Server, campaignId: string): Promise<void> {
  const shown = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { currentMapId: true } });
  await zonesAfterSides(io, campaignId, shown?.currentMapId ? [shown.currentMapId] : []);
}

/**
 * The same on each map with its token, for a character whose sheet changed (its aura came, widened or ended, or it
 * was revived and takes the rows it was refused while dead) or was marked an NPC's or a player's anew.
 */
export async function zonesAfterCharacter(io: Server, campaignId: string, characterId: string): Promise<void> {
  const maps = await prisma.map.findMany({ where: { campaignId, tokens: { array_contains: [{ characterId }] } }, select: { id: true, tokens: true } });
  if (maps.length === 0) return;
  // A sheet changes often and a party stands on many maps: only where an area lies or an aura is or was.
  const areas = await prisma.mapArea.findMany({ where: { mapId: { in: maps.map((m) => m.id) } }, select: { mapId: true } });
  await zonesAfterSides(io, campaignId, new Set([...areas.map((a) => a.mapId), ...(await featureAuraMaps(campaignId, maps))]));
}

/** The conditions of a token without a sheet changed: an aura there may wait for one (`onlyIf`). A sheet's come with zonesAfterCharacter. */
export async function zonesAfterConditions(io: Server, campaignId: string, mapId: string): Promise<void> {
  await bestEffort('zones after conditions', async () => {
    const map = await prisma.map.findFirst({ where: { id: mapId, campaignId }, select: { id: true, tokens: true } });
    if (map && (await featureAuraMaps(campaignId, [map])).has(mapId)) await syncZones(io, campaignId, mapId);
  });
}

/** Tokens were hidden or shown (routes/maps.ts, fogChange.ts): the rows of the auras they hold are named for them (zoneEffect). */
export async function aurasAfterShown(io: Server, campaignId: string, mapId: string, tokenIds: readonly string[]): Promise<void> {
  if (await radiating(campaignId, new Set(tokenIds))) await syncZones(io, campaignId, mapId);
}

/** Whether a row of an aura one of these tokens holds is on any creature. */
async function radiating(campaignId: string, tokenIds: ReadonlySet<string>): Promise<boolean> {
  const rows = await prisma.activeEffect.findMany({ where: areaRowsWhere(campaignId), select: { effect: true } });
  return rows.some((r) => { const id = sourceArea(r); return !!id && id.startsWith(AURA_PREFIX) && tokenIds.has(id.split(':')[2]); });
}

/**
 * A map was deleted, and its areas with it (routes/maps.ts): a condition that lasts only as long as one of them ends on
 * the creatures that live on, a character's sheet among them. No map is left to work its zones out on.
 */
export async function endOrphanedConditions(io: Server, campaignId: string): Promise<void> {
  const ended: EndedRow[] = [];
  // The rows first: an area placed between the two reads is then known when its condition is judged.
  const rows = await prisma.activeEffect.findMany({ where: areaRowsWhere(campaignId) });
  const areas = new Set((await prisma.mapArea.findMany({ where: { map: { campaignId } }, select: { id: true } })).map((a) => a.id));
  const orphaned = rows.filter((r) => {
    const from = readConditionSource(sourceArea(r));
    return !!from && from.bond !== 'free' && !areas.has(from.areaId);
  });
  if (orphaned.length === 0 || (await endRows(prisma, { id: { in: orphaned.map((r) => r.id) } }, ended)) === 0) return;
  await resendEffects(campaignId, io);
  await clearEffectConditions(ended);
}

/**
 * The campaign's `areaHit` or `lineHit` changed (routes/campaigns.ts): each of its maps with an area works out its zones
 * again, so a creature that counts only since the change gets its zone's row and one that no longer counts loses it.
 * Rows only: no dice on entering and no trigger, for nobody moved. Auras read no table rule and stay as they are.
 */
export async function zonesAfterAreaRule(campaignId: string): Promise<void> {
  const maps = await prisma.map.findMany({ where: { campaignId, areas: { some: { kind: 'area' } } }, select: { id: true } });
  if (maps.length === 0) return;
  const io = getSocketInstance();
  for (const map of maps) await syncZones(io, campaignId, map.id);
}

/**
 * Effects that give an aura were put on or ended (a generic aura from a spell: cast, its concentration broken, its duration run
 * out): the zones of each map with a token of their creatures are worked out again. The same for one that puts its creature in
 * a state (`inState`), where that creature has an aura now or had one until now: its feature's aura may wait for the state.
 * One that makes its creature immune, or says who frightens it, may change whom another's aura acts on. A no-op for any other effect.
 */
export async function aurasAfterEffects(io: Server, campaignId: string, rows: ReadonlyArray<Pick<ActiveEffect, 'targetCharacterId' | 'targetTokenId' | 'effect'>>): Promise<void> {
  const read = rows.map((row) => ({ row, effect: readEffects([row.effect])?.[0] }));
  const holders = read.flatMap(({ row, effect }) => (effect && effectGivesAura(effect) ? [row] : []));
  const inState = read.flatMap(({ row, effect }) => (effect && !effectGivesAura(effect) && effectTouchesAura(effect) ? [row] : []));
  await aurasAfterStates(io, campaignId, inState);
  const reached = read.flatMap(({ row, effect }) => (effect && effectChangesReach(effect) ? [row.targetCharacterId ?? row.targetTokenId] : []));
  if (reached.length > 0) {
    const all = await prisma.map.findMany({ where: { campaignId }, select: { id: true, tokens: true } });
    for (const map of all) if (readTokens(map.tokens).some((t) => reached.includes(t.id) || (!!t.characterId && reached.includes(t.characterId)))) await zonesAfterConditions(io, campaignId, map.id);
  }
  if (holders.length === 0) return;
  const characterIds = new Set(holders.flatMap((r) => (r.targetCharacterId ? [r.targetCharacterId] : [])));
  const tokenIds = new Set(holders.flatMap((r) => (r.targetTokenId ? [r.targetTokenId] : [])));
  const maps = await prisma.map.findMany({ where: { campaignId }, select: { id: true, tokens: true } });
  for (const map of maps) {
    if (readTokens(map.tokens).some((t) => tokenIds.has(t.id) || (!!t.characterId && characterIds.has(t.characterId)))) await syncZones(io, campaignId, map.id);
  }
}

/** Creatures entered or left a state: a character's zones as after any change to it, a token's where an effect on it gives an aura or it held one. */
async function aurasAfterStates(io: Server, campaignId: string, rows: ReadonlyArray<Pick<ActiveEffect, 'targetCharacterId' | 'targetTokenId'>>): Promise<void> {
  const characterIds = [...new Set(rows.flatMap((r) => (r.targetCharacterId ? [r.targetCharacterId] : [])))];
  if (characterIds.length > 0) {
    for (const id of characterIds) await zonesAfterCharacter(io, campaignId, id);
  }
  const tokenIds = new Set(rows.flatMap((r) => (r.targetTokenId ? [r.targetTokenId] : [])));
  if (tokenIds.size === 0) return;
  const applied = [...(await appliedAurasOn(prisma, campaignId, [], [...tokenIds])).values()].flat();
  if (!applied.some(effectGivesAura) && !(await radiating(campaignId, tokenIds))) return;
  const maps = await prisma.map.findMany({ where: { campaignId }, select: { id: true, tokens: true } });
  for (const map of maps) if (readTokens(map.tokens).some((t) => tokenIds.has(t.id))) await syncZones(io, campaignId, map.id);
}

// ── Dice by their own rule: along a path (Spike Growth), at a turn's end (Flaming Sphere) ──

/** `dice` taken `times` over, as one roll: "2d4" four times is "8d4", a flat part as many times. Null past 99 dice. */
export function timesDice(dice: string, times: number): string | null {
  const m = /^(\d+)d(\d+)([+-]\d+)?$/.exec(dice.trim());
  if (!m || times < 1) return null;
  const count = Number(m[1]) * times;
  if (count > 99) return null;
  const flat = m[3] ? Number(m[3]) * times : 0;
  return `${count}d${m[2]}${flat > 0 ? `+${flat}` : flat < 0 ? flat : ''}`;
}

/**
 * The feet a token travels inside an area along a path: each step to a square
 * where the area hits it (areaHitsToken by `hit`) counts the map's feet per
 * square (a diagonal one square, 5E). `from` is not counted: entering the area
 * is a step into it.
 */
export function feetInside(token: Token, from: { x: number; y: number }, path: ReadonlyArray<{ x: number; y: number }>, outline: AreaOutline, frame: AreaFrame, hit: CreatureHit): number {
  let feet = 0;
  let prev = from;
  for (const cell of path) {
    if (cell.x === prev.x && cell.y === prev.y) continue;
    if (areaHitsToken(outline, frame, { ...token, position: cell }, hit)) feet += frame.feetPerSquare;
    prev = cell;
  }
  return feet;
}

/** The row zoneDamage meets a creature through where no zone row holds it (a path, a turn's end): the token, or its character. */
async function rowFor(campaignId: string, area: MapArea, token: Token): Promise<ZoneRow> {
  const character = token.characterId ? await prisma.character.findFirst({ where: { id: token.characterId, campaignId }, select: { id: true } }) : null;
  return {
    targetCharacterId: character?.id ?? null, targetTokenId: character ? null : token.id, hidden: area.audience === 'GM',
    effect: { name: area.label ?? 'Area' } as unknown as Prisma.JsonValue,
  };
}

/** After a walk or a push: each `moved` area the token travelled in deals its dice for every 5 feet (Spike Growth). */
async function pathDamage(io: Server, event: TokenMovedEvent): Promise<void> {
  if (event.kind === 'teleport' || event.kind === 'put') return;
  const areas = await prisma.mapArea.findMany({ where: { mapId: event.mapId, kind: 'area', damageWhen: 'moved', ...DEALS } });
  if (areas.length === 0) return;
  const map = await prisma.map.findFirst({ where: { id: event.mapId, campaignId: event.campaignId }, select: MAP_FRAME });
  const tokens = map ? readTokens(map.tokens) : [];
  const token = tokens.find((t) => t.id === event.tokenId);
  // A rider is carried: its mount travels.
  if (!map || !token || token.mountedOn) return;
  const frame = await coveredFrame(prisma, map);
  const sides = await sidesOf(event.campaignId, tokens);
  const from = { x: Math.round(event.from.x), y: Math.round(event.from.y) };
  const path = event.path && event.path.length > 0 ? event.path.map((c) => ({ x: Math.round(c.x), y: Math.round(c.y) })) : straightPath(from, event.to, frame);
  for (const area of areas) {
    const follow = area.followTokenId ? tokens.find((t) => t.id === area.followTokenId) : undefined;
    if (!zoneTouches(area, token, follow, sides)) continue;
    const steps = Math.floor(feetInside(token, from, path, areaPath(area, frame).outline, frame, areaHitFor(area, frame)) / 5);
    const dice = steps > 0 && area.damage ? timesDice(area.damage, steps) : null;
    if (steps === 0 || (area.damage && !dice)) continue;
    await bestEffort('area.damage', async () => zoneDamage(io, event.campaignId, area, await rowFor(event.campaignId, area, token), token, follow, 'moved', undefined, dice ?? undefined));
  }
}

/** Whether a token stands within a `turnEnd` area's reach: its size in feet from the square its anchor lies in (areaGeometry.ts, the rule the page draws). */
export function withinAreaReach(area: Pick<MapArea, 'anchorX' | 'anchorY' | 'sizeFt'>, token: Pick<Token, 'position' | 'size'>, frame: AreaFrame): boolean {
  return withinTurnEndReach(area, token, frame);
}

/** A creature's turn ended: each `turnEnd` area it stands within reach of deals its dice (Flaming Sphere), and each `appearEnterTurnEnd` area it stands in (Grease). */
async function turnEndDamage(io: Server, campaignId: string, mapId: string, token: Token): Promise<void> {
  if (token.type === 'object' && !objectOf(token)?.takesAreas) return;
  const areas = await prisma.mapArea.findMany({ where: { mapId, kind: 'area', damageWhen: { in: ['turnEnd', 'appearEnterTurnEnd'] }, ...DEALS } });
  if (areas.length === 0) return;
  const map = await prisma.map.findFirst({ where: { id: mapId, campaignId }, select: MAP_FRAME });
  if (!map) return;
  const frame = await coveredFrame(prisma, map);
  const tokens = readTokens(map.tokens);
  const sides = await sidesOf(campaignId, tokens);
  for (const area of areas) {
    const follow = area.followTokenId ? tokens.find((t) => t.id === area.followTokenId) : undefined;
    const inReach = area.damageWhen === 'turnEnd' ? withinAreaReach(area, token, frame) : areaHitsToken(areaPath(area, frame).outline, frame, token, areaHitFor(area, frame));
    if (!zoneTouches(area, token, follow, sides) || !inReach) continue;
    await bestEffort('area.damage', async () => zoneDamage(io, campaignId, area, await rowFor(campaignId, area, token), token, follow, 'turnEnd'));
  }
}

/** An area moved into a creature (Flaming Sphere's ram, services/areaMove.ts): its dice and save meet it. */
export async function ramDamage(io: Server, campaignId: string, area: MapArea, token: Token, follow: Token | undefined): Promise<void> {
  await zoneDamage(io, campaignId, area, await rowFor(campaignId, area, token), token, follow, 'ram');
}

// ── Wall of Fire: a wall and its burning side ──

/** The label a wall's burning side ends with (frontend map/spellWalls.ts burningSideArea, areaConcentration.ts companions). */
const BURNING_SIDE = ' (burning side)';

/** Whether an area is a wall's burning side: a trigger the page places beside a Wall of Fire. */
export const isBurningSide = (area: Pick<MapArea, 'kind' | 'label'>): boolean => area.kind === 'trigger' && !!area.label?.endsWith(BURNING_SIDE);

/** Where the page puts the burning side of this wall that is `side`'s depth (frontend map/spellWalls.ts burningSideArea). */
function sideAnchorOf(wall: MapArea, side: Pick<MapArea, 'widthFt'>, frame: AreaFrame): { x: number; y: number } | null {
  const { outline } = areaPath(wall, frame);
  if (outline.kind !== 'polygon') return null;
  // Corners 0 and 3 are the ends of the wall's near edge; the side lies to the right of the aim, map y pointing down.
  const [p0, , , p3] = outline.points;
  const off = Math.hypot(p0.x - p3.x, p0.y - p3.y) / 2 + (((side.widthFt ?? 0) / frame.feetPerSquare) * frame.gridSize) / 2;
  return { x: (p0.x + p3.x) / 2 - Math.sin(wall.angle) * off, y: (p0.y + p3.y) / 2 + Math.cos(wall.angle) * off };
}

/**
 * Each burning side among these areas, with the wall it was placed with: a line of the same map, spell, aim, length and
 * concentration whose label it carries (cut to fit, as the page cuts it). One to one: the pairs whose side stands
 * nearest where that wall's side would be placed go first, each wall and side once. None where that wall is gone.
 */
export function fireWalls(areas: readonly MapArea[], frame: AreaFrame): Array<{ side: MapArea; wall: MapArea | undefined }> {
  const sides = areas.filter(isBurningSide);
  const pairs = sides.flatMap((side) => areas
    .filter((a) => a.kind === 'area' && a.shape === 'line' && a.mapId === side.mapId && a.spellId === side.spellId
      && a.angle === side.angle && a.sizeFt === side.sizeFt && a.concentrationOf === side.concentrationOf
      && `${(a.label ?? 'Wall').slice(0, AREA_LIMITS.maxLabelLength - BURNING_SIDE.length)}${BURNING_SIDE}` === side.label)
    .map((wall) => {
      const at = sideAnchorOf(wall, side, frame) ?? { x: wall.anchorX, y: wall.anchorY };
      return { side, wall, distance: Math.hypot(at.x - side.anchorX, at.y - side.anchorY) };
    }))
    .sort((a, b) => a.distance - b.distance);
  const wallOf = new Map<string, MapArea>();
  const taken = new Set<string>();
  for (const { side, wall } of pairs) {
    if (wallOf.has(side.id) || taken.has(wall.id)) continue;
    wallOf.set(side.id, wall);
    taken.add(wall.id);
  }
  return sides.map((side) => ({ side, wall: wallOf.get(side.id) }));
}

/** The burning side placed with this wall (fireWalls), for a caster's wall: read while it lies, or the side pairs with another. */
export async function burningSideOf(db: Prisma.TransactionClient, wall: MapArea): Promise<MapArea | undefined> {
  if (wall.kind !== 'area' || wall.shape !== 'line' || !wall.concentrationOf) return undefined;
  const map = await db.map.findUniqueOrThrow({ where: { id: wall.mapId }, select: MAP_FRAME });
  const areas = await db.mapArea.findMany({ where: { mapId: wall.mapId, concentrationOf: wall.concentrationOf } });
  return fireWalls(areas, frameOf(map, map.campaign.gameSystem, map.campaign.rules)).find((pair) => pair.wall?.id === wall.id)?.side;
}

/** The burning sides of a map with their walls; one query, none for a map without a burning side. */
async function fireWallsOn(mapId: string, frame: AreaFrame): Promise<ReturnType<typeof fireWalls>> {
  const sides = await prisma.mapArea.findMany({ where: { mapId, kind: 'trigger', label: { endsWith: BURNING_SIDE } } });
  if (sides.length === 0) return [];
  return fireWalls([...sides, ...(await prisma.mapArea.findMany({ where: { mapId, kind: 'area', shape: 'line' } }))], frame);
}

/** A creature's turn ended: each Wall of Fire it stands in, or in whose burning side, deals its dice once (the wall's, else the side's). */
async function burningTurnEnd(io: Server, campaignId: string, mapId: string, token: Token): Promise<void> {
  if (token.type === 'object' && !objectOf(token)?.takesAreas) return;
  const map = await prisma.map.findFirst({ where: { id: mapId, campaignId }, select: MAP_FRAME });
  if (!map) return;
  const frame = frameOf(map, map.campaign.gameSystem, map.campaign.rules);
  const walls = await fireWallsOn(mapId, frame);
  if (walls.length === 0) return;
  for (const { side, wall } of walls) {
    const inside = [side, ...(wall ? [wall] : [])].some((a) => areaHitsToken(areaPath(a, frame).outline, frame, token, areaHitFor(a, frame)));
    const dealer = wall?.damage ? wall : side;
    if (!inside || !dealer.damage) continue;
    await bestEffort('area.damage', async () => zoneDamage(io, campaignId, dealer, await rowFor(campaignId, dealer, token), token, undefined, 'turnEnd'));
  }
}

let unhook: (() => void) | null = null;

/** Hook the areas onto token moves and character changes, once per process; and their end onto the concentration that holds them. */
export function registerAreaZoneHooks(): void {
  registerAreaConcentrationHooks(endAreas);
  if (unhook) return;
  const moves = onTokenMoved((event) => areasAfterMove(getSocketInstance(), event));
  const changes = onCharacterUpdated((event) => {
    if (event.gameSystem !== 'FIFTH_EDITION') return;
    void bestEffort('areas.auras', () => zonesAfterCharacter(getSocketInstance(), event.campaignId, event.characterId));
  });
  unhook = () => { moves(); changes(); };
}
