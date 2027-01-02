// Added for Mistwarden on 2026-12-19.
/**
 * A leak sweep before a live deploy: one realistic stretch of a session, driven over real sockets, with every emit each
 * member's socket receives captured (onAny, attached before `authenticate`, every argument) and checked per role, the
 * answers to the member's own requests (acks) too. No step waits a fixed time: each waits for the events it causes, and
 * a capture is read only after a public roll made last has reached every socket (barrier()).
 *
 * Roles: the GM; Alice, a player who owns token A (her wizard, Shield prepared); Bob, a player who owns another token;
 * Carl, a player who owns nothing; a spectator.
 *
 * The stretch: initiative (added, set, rolled by the player, started), a player's attack, a GM's NPC attack (an open one
 * and a secret one), a GM's area save spell with a DC (Fireball), a hidden trigger the GM's creature walks into and the GM
 * resolves, secret dice rolls (the GM's and a player's), a reaction offer (Shield), then every socket reconnects and asks
 * for what a page asks for on load (`reactions.request_state` among them). Then the GM turns `playersSeeTargetNumbers`
 * on and attacks and casts again. Last, on a lit map with a wall, a zone meets the orc and the orc is pushed out of
 * everyone's sight but Bob's.
 *
 * Checked for each player and the spectator:
 * - every event, and every field path of every payload, is on that role's allowlist (ALLOWED below): a new event or
 *   field fails here until it is listed, so it is looked at before it reaches a player;
 * - no NPC Armor Class or DC while `playersSeeTargetNumbers` is off (the DC only on their own save), both once it is on;
 *   never an NPC's save bonus or hit points (its bar is off);
 * - never a hidden token's name, token id or sheet; never an NPC sheet's id or own name;
 * - no secret event, no secret roll, no `trigger.fired` / `trigger.resolved` (the GM's open trigger cards,
 *   services/areaTriggers.ts openTriggers, are re-sent through `trigger.fired`);
 * - the REST reads a page makes on load: the campaign, the roster, the map, its areas, the dice history, another
 *   player's sheet (read by all members, by design: services/sheetHp.ts), NPC sheets and another's choices (404);
 * - a document shown to one player by name, its picture, and the event that says a list changed.
 * - the names and the order of the GM's folders of documents, pictures and shared lore.
 * The GM is checked to receive each sentinel in each form a member's check looks for (AC_FORMS and the rest), in both
 * stretches, so a sentinel that never left the server cannot make a check pass.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { siegeTokenBody } from '../../utils/rules/siegeWeapons';
import { randomUUID } from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { Prisma } from '@prisma/client';
import request from 'supertest';
import type { Socket as ClientSocket } from 'socket.io-client';
import { sendEffectsState } from '../../services/effects';
import { prisma } from '../../config/database';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { mountedRoutes, routeKey, runs } from '../../__tests__/helpers/routeInventory';
import { requireCampaignMember, requireGM } from '../../middleware/rbac';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { cleanupUsers, createTestUser, TEST_PASSWORD } from '../../__tests__/helpers/db';
import logger from '../../utils/logger';
import { backgroundWork } from '../../utils/backgroundWork';
import { readTokens, toJson } from '../../utils/prisma-json';
import { tokenCentre } from '../../utils/tokenCentre';
import { DROW, MAGE, VAMPIRE_FORMS } from '../../__tests__/helpers/srdCreatures';
import { clearState, getState, setState as putState, projectCombatState, toldEconomy, type CombatState } from '../initiativeState';
import { forgetSentOrders, rollInitiative } from '../../services/initiative';
import { spellEffectFor } from '../../utils/rules/effects/srdSpells';
import { clearRestOffers } from '../../services/restOffers';
import { onFeatureTurn } from '../../services/featureTurn';
import { playersSeeing } from '../../services/forcedMove';
import { clearOffers, offerReaction, openFor, type ReactionOffer } from '../../services/reactions';
import { clearEffectConditions } from '../../services/effectConditions';
import { openCombatEvents, pastCombatEvents, openSavePrompts } from '../../services/combatEvents';
import { clearEncounters } from '../../services/encounters';
import { attacksGone } from '../../services/practiceCampaign';
import { setPace } from '../../services/travelPace';
import { clearTurnings } from '../../services/turnUndead';
import { clearEventPrompts } from '../../services/eventPrompts';
import { visibleLog } from '../../services/playerAi';
import { campaignLogPage } from '../../services/campaignLog';
import { promptDeathSave } from '../../services/deathSavePrompt';
import { onReducedToZero } from '../../services/featureKill';
import { zoneDamage } from '../../services/areaZones';
import { emitTokensChanged } from '../../services/sheetHp';
import { srdSpellEffect } from '../../utils/rules/effects/srdSpells';
import { switchableStates } from '../../utils/rules/effects/evaluate';
import { syncZones } from '../../services/areaZones';
import { onTurnChange, rollRowSave, runHook } from '../../services/effectClock';
import { afterTokenMoved } from '../../services/tokenMoved';
import { changeCharacterHitPoints } from '../handlers/characters';
import { askBoons } from '../../services/companions';
import { broadcastMapData } from '../shared';
import * as shared from '../shared';
import { emitCharacterUpdated, getSocketInstance, gmLineFor } from '../utils';
import type { CombatEvent, CombatEventSent } from '../../utils/rules/effects/combatEvent';

/** A fight put in place without a send: what each was sent before says nothing of it. */
const setState: typeof putState = (...of) => { forgetSentOrders(); putState(...of); };

jest.setTimeout(120000);

const app = createTestApp();
const runId = randomUUID().slice(0, 8);
const email = (name: string) => `leaksweep-${name}-${runId}@test.mistwarden.local`;

type Who = 'gm' | 'alice' | 'bob' | 'carl' | 'spec';
type Member = Exclude<Who, 'gm'>;
const WHO: Who[] = ['gm', 'alice', 'bob', 'carl', 'spec'];
const MEMBERS: Member[] = ['alice', 'bob', 'carl', 'spec'];

// Sentinels: values no payload a player or the spectator receives may hold (unless a check says otherwise).
const NPC_AC = 87;
const DC = 39;
/** The orc's Dexterity save bonus (its stat block). */
const NPC_SAVE = 23;
/** The orc's hit points; its bar is off. */
const NPC_HP = 9887;
/** The NPC sheet the GM keeps, bound to the visible Warden token. */
const NPC_NAME = 'Orvane Thistle';
/** The hidden token's own name, and the NPC sheet bound to it. */
const HIDDEN_NAME = 'Gravemaw';
const HIDDEN_SHEET_NAME = 'Sable Quillon';
const HIDDEN_TOKEN = `lurker-${runId}`;
const SECRET_LABEL = `Hushed ${runId}`;
/** The description and notes of the orc's stat block: the DM's alone. */
const PROSE = `Prose ${runId}`;
const TRIGGER_NAME = `Glyph ${runId}`;
/** The hidden trigger's save DC (an area's DC is at most 30). */
const TRIGGER_DC = 27;

/**
 * Each sentinel in every form the stretch sends it in, one pattern a form: a member's check is that no form matches, the
 * GM's that every form does, so a form that never leaves the server cannot make a member's check pass. Forms no payload
 * carries, even the GM's (`"armorClass":87`, `AC 87`, `DC 39`, `"saveBonus"`), are left out for that reason: a new field
 * that would carry one fails the allowlist instead.
 */
type Forms = Record<string, RegExp>;
const AC_FORMS: Forms = { 'json ac': new RegExp(`"ac":${NPC_AC}\\b`) };
const DC_FORMS: Forms = { 'json dc': new RegExp(`"dc":${DC}\\b`) };
const TRIGGER_DC_FORMS: Forms = {
  'json dc': new RegExp(`"dc":${TRIGGER_DC}\\b`), 'json saveDc': new RegExp(`"saveDc":${TRIGGER_DC}\\b`), 'label DC': new RegExp(`DC ${TRIGGER_DC}\\b`),
};
const SAVE_FORMS: Forms = {
  'json savingThrows': /"savingThrows"/, 'json dex': new RegExp(`"dex":${NPC_SAVE}\\b`), 'json value': new RegExp(`"value":${NPC_SAVE}\\b`), 'expression +': new RegExp(`\\+ ?${NPC_SAVE}\\b`),
};
// Bounded as sheetHpPrivacy's are: a bare number can sit inside a UUID.
const HP_FORMS: Forms = { 'number': new RegExp(`[^\\w-]${NPC_HP}[^\\w-]`) };
const HIDDEN_FORMS: Forms = { 'token name': new RegExp(HIDDEN_NAME), 'sheet name': new RegExp(HIDDEN_SHEET_NAME), 'token id': new RegExp(HIDDEN_TOKEN) };
/** The forms of a sentinel the text holds. */
const found = (text: string, forms: Forms) => Object.keys(forms).filter((form) => forms[form].test(text));
const every = (forms: Forms) => Object.keys(forms);

/**
 * What each member may be sent: event → every field path (paths() below) its payloads may hold. Built from a run of this
 * stretch and read through field by field; a path is here because it is the member's to know (their own creature, what
 * the map shows them, a PC every member reads, the table's dice), never because it was seen.
 */
const SHARED: Record<string, string[]> = {
  authenticated: ['campaignId', 'role', 'timestamp', 'userId'],
  'presence.state': ['campaignId', 'onlineUserIds[]'],
  'user.joined': ['timestamp', 'userId'],
  'user.left': ['timestamp', 'userId'],
  'atmosphere.state': [
    'serverNow', 'state.assetId', 'state.crossfadeSeconds', 'state.duration', 'state.fromQueue', 'state.loop', 'state.mood',
    'state.nextAssetId', 'state.order', 'state.pausedAt', 'state.playSince', 'state.playersMayQueue', 'state.playersSeeTitles', 'state.playlistId',
    'state.playlistName', 'state.queue', 'state.resume', 'state.setBy', 'state.shuffle', 'state.source', 'state.startedAt',
    'state.title', 'state.trackId', 'state.trackIndex', 'state.version', 'state.videoId', 'state.volume',
  ],
  'effects.state': ['effects'],
  'areas:state': ['areas', 'mapId'],
  // The sheltered ground a member sees, as plain rectangles (services/sceneWeather.ts).
  'weather:state': [
    'mapId', 'sheltered', 'sheltered[].height', 'sheltered[].width', 'sheltered[].x', 'sheltered[].y', 'weather.density', 'weather.direction', 'weather.kind', 'weather.wind',
  ],
  'walls:replaced': ['mapId', 'segments'],
  'lights:replaced': ['lights', 'mapId'],
  'fog:cells': ['cellPx', 'fogCols', 'fogRows', 'mapId', 'revealedCells', 'revealedCells[]'],
  'drawings:state': ['drawings', 'mapId'],
  'exploration:state': ['cols', 'mapId', 'rows', 'runs', 'userId', 'whole'],
  'token.move.start': ['mapId', 'movedBy', 'tokenId'],
  'token.moved': ['mapId', 'movedBy', 'tokenId', 'x', 'y'],
  // A PC's hit points: every member reads a PC sheet (services/sheetHp.ts).
  'character.hp.updated': ['characterId', 'hp.current', 'hp.max', 'hp.temp'],
  'initiative.state': [
    'active', 'combatants', 'combatants[].characterId', 'combatants[].disposition', 'combatants[].economy.action',
    'combatants[].economy.bonus', 'combatants[].economy.budgetFt', 'combatants[].economy.movementFt',
    'combatants[].economy.reaction', 'combatants[].economy.walkFt', 'combatants[].hp', 'combatants[].imageUrl', 'combatants[].initiative',
    'combatants[].mapId', 'combatants[].name', 'combatants[].tokenId', 'combatants[].type', 'currentTokenId', 'round', 'turnId',
  ],
  // The map as tokenForRecipient sends it: no stat block, no symbol worked out from it (the orc's; none here has one the
  // GM chose), no hit points on a creature whose bar is off.
  'map.changed': [
    'mapData.annotations', 'mapData.baseLayerUrl', 'mapData.campaignId', 'mapData.createdAt', 'mapData.diagonalRule',
    'mapData.difficultCells', 'mapData.drawnBackground', 'mapData.explorationEnabled', 'mapData.feetPerSquare',
    'mapData.fogData', 'mapData.fogEnabled', 'mapData.folder', 'mapData.globalIllumination', 'mapData.gridColor',
    'mapData.gridLineWidth', 'mapData.gridLinesHidden', 'mapData.gridOffsetX', 'mapData.gridOffsetY', 'mapData.gridOpacity',
    'mapData.gridSize', 'mapData.gridType', 'mapData.height', 'mapData.id', 'mapData.imageUrl', 'mapData.isTemplate',
    'mapData.lightingEnabled', 'mapData.lights', 'mapData.name', 'mapData.nightImageUrl', 'mapData.pictureHeight',
    'mapData.pictureWidth', 'mapData.pinnedAt', 'mapData.sceneConditions', 'mapData.shelteredAreas', 'mapData.snapTokens', 'mapData.sortIndex', 'mapData.spiritLayerUrl',
    // Null on any map but a travel map, where it holds the trail alone (the journey's own block below).
    'mapData.travel',
    'mapData.tokens[].characterId', 'mapData.tokens[].conditions', 'mapData.tokens[].controlledBy',
    'mapData.tokens[].disposition', 'mapData.tokens[].hp', 'mapData.tokens[].id',
    'mapData.tokens[].imageUrl', 'mapData.tokens[].initiative', 'mapData.tokens[].layer', 'mapData.tokens[].metadata',
    'mapData.tokens[].name', 'mapData.tokens[].position.x', 'mapData.tokens[].position.y', 'mapData.tokens[].rotation',
    'mapData.tokens[].showHpBar', 'mapData.tokens[].size.height', 'mapData.tokens[].size.width', 'mapData.tokens[].type',
    'mapData.tokens[].visible', 'mapData.updatedAt', 'mapData.wallSegments', 'mapData.weather', 'mapData.weather.density', 'mapData.weather.direction', 'mapData.weather.kind',
    'mapData.weather.wind', 'mapData.width', 'mapId', 'spiritVisible',
  ],
  'dice.rolled': [
    'breakdown.expression', 'breakdown.formula', 'breakdown.parts[].expression', 'breakdown.parts[].type',
    'breakdown.rolls[].count', 'breakdown.rolls[].kept[]', 'breakdown.rolls[].notation', 'breakdown.rolls[].results[]',
    'breakdown.rolls[].sides', 'breakdown.rolls[].total', 'breakdown.rolls[].type', 'breakdown.rolls[].value',
    'breakdown.total', 'characterName', 'combatEventId', 'expression', 'id', 'kind', 'label', 'purpose', 'result', 'secret',
    'timestamp', 'userId', 'userName',
    // The fight a roll was made in and what it belongs to (utils/logVisibility.ts rollFactsSentTo): never `critMin` or `fight.turn.realName`.
    'attackRollId', 'critical', 'fight.round', 'fight.tokenId', 'fight.turn', 'fight.turn.name', 'fight.turn.tokenId',
  ],
  // services/combatEventView.ts projectCombatEvent: no `ac`, no `against.dc`, no `added`, no `realName`, no `breakdown`,
  // no `spell.slotLevel` (a player character's alone, met in the Fear stretch).
  // A target's `roll` is a PC's (read by all) or the viewer's own creature's; a plain creature's or an NPC sheet's is
  // checked absent below. `damage.amount` and `defenses` on a PC once applied.
  'combat.event': [
    'actor', 'actor.characterId', 'actor.mapId', 'actor.name', 'actor.tokenId', 'against.ability', 'against.kind',
    // Where a save's area lies while it stands (CombatShape).
    'area.anchorX', 'area.anchorY', 'area.damageType', 'area.mapId', 'area.shape', 'area.sizeFt',
    'createdAt', 'damage.parts[].amount', 'damage.parts[].type', 'damage.rollId', 'damage.total', 'damage.traits.magical',
    'groupId', 'id', 'kind', 'onSuccess.damage', 'onSuccess.from', 'roll.face', 'roll.rollId', 'roll.total', 'round',
    'secret', 'spell.id', 'spell.name', 'stage', 'targets[].creature.characterId',
    'targets[].creature.mapId', 'targets[].creature.name', 'targets[].creature.tokenId', 'targets[].damage.amount',
    'targets[].damage.applied', 'targets[].damage.defenses', 'targets[].damage.half', 'targets[].outcome',
    'targets[].pending', 'targets[].roll.face', 'targets[].roll.rollId', 'targets[].roll.total', 'turn.mapId', 'turn.name',
    'turn.tokenId',
    // A PC's turn (not met here, the orc's turn being set first): kept only for a viewer who reads the sheet
    // (combatEventView.ts stripReal), as every member reads a PC's; an NPC sheet's id is checked absent (npcId).
    'turn.characterId',
    // A creature the viewer is not sent, as its placeholder (CombatMaskedCreature): `name` is "Unknown creature".
    'turn.masked',
  ],
  // The moment an area goes off (services/combatEvents.ts sendShape), over whomever: see "an area over a hidden creature" below.
  'combat.area': ['area.anchorX', 'area.anchorY', 'area.damageType', 'area.mapId', 'area.shape', 'area.sizeFt', 'eventId', 'secret', 'spell.id', 'spell.name'],
  // A refusal the page's own requests may draw.
  error: ['message'],
};
/** A DC on their own save, and the save prompt itself: Alice's and Bob's creatures stand in the Fireball. */
const OWN_SAVE: Record<string, string[]> = {
  'combat.event': ['against.dc'],
  'combat.save.prompt': ['ability', 'by', 'dc', 'eventId', 'mapId', 'name', 'spell', 'tokenId'],
};
/** Their own sheet's open death save proposals (services/deathSaveProposals.ts: the owner and the GM). */
const OWN_SHEET: Record<string, string[]> = { 'deathSave.proposals': ['characterId', 'proposals'] };
/** Alice alone rolls with parts in these stretches; whose roll may carry them is the last block's ("what the bonus of a roll is made of"). */
const OWN_TERMS: Record<string, string[]> = { 'dice.rolled': ['terms[].amount', 'terms[].key', 'terms[].kind', 'terms[].label'] };
/** The answers to Alice's own requests (ask() captures them as `ack:<event>`); no other member makes one. */
const OWN_REQUESTS: Record<string, string[]> = {
  'ack:combat.request': ['eventId', 'groupId', 'ok'],
  'ack:combat.save': ['ok'],
  'ack:dice.roll': ['id', 'ok'],
};
/** Alice's Shield card, and its close once she skips it. */
const OWN_REACTION: Record<string, string[]> = {
  'reaction.offer': [
    'eventId', 'expiresAt', 'id', 'kind', 'mapId', 'mode', 'options[].key', 'options[].name', 'options[].slotLevels[]',
    'reactorName', 'reactorTokenId', 'text', 'triggerName', 'triggerTokenId',
  ],
  'reaction.resolved': ['by', 'choice', 'id'],
};
/** With playersSeeTargetNumbers on: the Armor Class, the DC and the slot of a spell no player character cast to every member. */
const TARGET_NUMBERS: Record<string, string[]> = { 'combat.event': ['against.dc', 'spell.slotLevel', 'targets[].ac'] };

/** The attacks and casts counted on the turn of Alice's own token (services/combatCosts.ts), and what she is warned of; whose they are is checked in a describe of its own below. */
const OWN_TURN: Record<string, string[]> = {
  'initiative.state': ['attacks.left', 'attacks.of', 'counted[].attack', 'counted[].id', 'counted[].spell', 'counted[].took'].map((f) => `combatants[].economy.${f}`),
  'ack:combat.request': ['warning'],
};

function merged(...lists: Array<Record<string, string[]>>): Record<string, Set<string>> {
  const out: Record<string, Set<string>> = {};
  for (const list of lists) for (const [event, ps] of Object.entries(list)) out[event] = new Set([...(out[event] ?? []), ...ps]);
  return out;
}
const ALLOWED = (switchOn: boolean): Record<Member, Record<string, Set<string>>> => {
  const numbers = switchOn ? [TARGET_NUMBERS] : [];
  return {
    alice: merged(SHARED, OWN_SHEET, OWN_TERMS, OWN_SAVE, OWN_REACTION, OWN_REQUESTS, OWN_TURN, ...numbers),
    bob: merged(SHARED, OWN_SHEET, OWN_SAVE, ...numbers),
    carl: merged(SHARED, ...numbers),
    spec: merged(SHARED, ...numbers),
  };
};

/** The lit map's stretch: the sphere itself, placed for everyone; nothing of whom it met. */
const ZONES: Record<string, string[]> = {
  // An area for everyone as the map draws it. `area.saveDc` is a path of it (null to a player: its value is checked below,
  // the DC of the stretch is in no payload a member is sent); `concentrationOf` is null to all but the GM and its caster's player.
  'area:added': [
    'area.angle', 'area.anchorX', 'area.anchorY', 'area.animated', 'area.audience', 'area.authorId', 'area.blocksMovement',
    'area.blocksSight', 'area.burstFt', 'area.concentrationOf', 'area.createdAt', 'area.damage', 'area.damageType',
    'area.damageWhen', 'area.difficultTerrain', 'area.effect', 'area.element', 'area.exact', 'area.followTokenId',
    'area.glyphSlotLevel', 'area.hiddenFromPlayers', 'area.id', 'area.kind', 'area.label', 'area.movementCost', 'area.onceOnly',
    'area.remainingRounds', 'area.saveAbility', 'area.saveDc', 'area.shape', 'area.sizeFt', 'area.spellId',
    'area.storedSpellId', 'area.storedSpellLevel', 'area.storedSpellName', 'area.triggerCreatureType', 'area.triggerDoorId',
    'area.triggerFiresOn', 'area.triggerOn', 'area.widthFt', 'mapId',
  ],
  // Every wall goes to every member (utils/spirit-layer.ts wallSentTo); a member sent no token gets an empty list.
  'map.changed': ['mapData.tokens', ...['id', 'type', 'x1', 'x2', 'y1', 'y2'].map((field) => `mapData.wallSegments[].${field}`)],
};
const ALLOWED_LIT = (who: Member) => merged(SHARED, ZONES, ...(who === 'alice' ? [OWN_REACTION] : []));

/**
 * Every field path of a payload, array positions as `[]`: `targets[].creature.name`. A key that is an id (a UUID) or a
 * number is written `*`, so a record keyed by id is one path; an empty array or object is its own path.
 */
function paths(value: unknown, prefix = ''): string[] {
  if (Array.isArray(value)) return value.length === 0 ? [prefix] : [...new Set(value.flatMap((v) => paths(v, `${prefix}[]`)))];
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length === 0) return [prefix];
    return [...new Set(entries.flatMap(([k, v]) => paths(v, `${prefix ? `${prefix}.` : ''}${/^[0-9a-f]{8}-[0-9a-f]{4}-|^\d+$/.test(k) ? '*' : k}`)))];
  }
  return [prefix];
}

/** Every event, and every path, received that the allowlist does not hold: `event` or `event: path`. */
function outsideAllowlist(heardThen: Array<[string, unknown]>, allowed: Record<string, Set<string>>): string[] {
  const out = new Set<string>();
  for (const [event, payload] of heardThen) {
    const list = allowed[event];
    if (!list) out.add(event);
    else for (const p of paths(payload)) if (!list.has(p)) out.add(`${event}: ${p}`);
  }
  return [...out].sort();
}

let server: WsTestServer;
const ids = {} as Record<Who, string>;
const cookies = {} as Record<Who, string>;
let campaignId: string, mapId: string, wizardId: string, bobPcId: string, npcId: string, hiddenSheetId: string;
const sockets = {} as Record<Who, ClientSocket>;
const heard: Record<Who, Array<[string, unknown]>> = { gm: [], alice: [], bob: [], carl: [], spec: [] };

const stats = {
  strength: { score: 10, modifier: 0 }, dexterity: { score: 12, modifier: 1 }, constitution: { score: 14, modifier: 2 },
  intelligence: { score: 16, modifier: 3 }, wisdom: { score: 12, modifier: 1 }, charisma: { score: 8, modifier: -1 },
};
const sheet = (name: string, extra: Record<string, unknown> = {}) => ({
  characterName: name, class: 'Wizard', classes: [{ name: 'Wizard', level: 3 }], level: 3, race: 'Human', proficiencyBonus: 2,
  spellcastingAbility: 'intelligence', acMode: 'manual', armorClass: 12, stats,
  hp: { maximum: 300, current: 300, temporary: 0 }, deathSaves: { successes: 0, failures: 0 }, ...extra,
});
const wizard = () => sheet('Aldra', {
  spellcasting: { slots: { ...Object.fromEntries([2, 3, 4, 5, 6, 7, 8, 9].map((n) => [n, { total: 0, expended: 0 }])), 1: { total: 2, expended: 0 } }, spells: [{ name: 'Shield', level: 1, prepared: true, ritual: false, concentration: false }] },
});

const FRAME = { width: 12, height: 12, gridSize: 50, gridType: 'square', gridOffsetX: 0, gridOffsetY: 0 };
/** The manual fog, on as on any new map, with every square revealed but `under`. */
const noFog = (...under: Array<{ x: number; y: number }>) => {
  const revealed = new Array(FRAME.width * FRAME.height).fill(true);
  for (const { x, y } of under) revealed[(FRAME.height - 1 - y) * FRAME.width + x] = false;
  return toJson({ fogCols: FRAME.width, fogRows: FRAME.height, cellPx: FRAME.gridSize, revealed });
};
const base = { imageUrl: '', size: { width: 1, height: 1 }, rotation: 0, metadata: {}, visible: true, layer: 'token', conditions: [] as string[], showHpBar: false };
const block = { ac: NPC_AC, savingThrows: { dex: NPC_SAVE }, abilities: { str: 14, dex: 12, con: 14, int: 8, wis: 10, cha: 8 }, creatureType: 'Medium humanoid', description: PROSE, notes: PROSE };
const tokens = () => [
  { ...base, id: 'pc', name: 'Aldra', position: { x: 1, y: 1 }, characterId: wizardId, controlledBy: ids.alice, type: 'player', hp: null },
  { ...base, id: 'bob', name: 'Brannoc', position: { x: 2, y: 1 }, characterId: bobPcId, controlledBy: ids.bob, type: 'player', hp: null },
  { ...base, id: 'orc', name: 'Orc', position: { x: 3, y: 6 }, controlledBy: null, type: 'npc', disposition: 'hostile', hp: { current: NPC_HP, max: NPC_HP, temp: 0 }, statBlock: block },
  { ...base, id: 'warden', name: 'Warden', position: { x: 9, y: 1 }, characterId: npcId, controlledBy: null, type: 'npc', disposition: 'hostile', hp: null },
  { ...base, id: HIDDEN_TOKEN, name: HIDDEN_NAME, visible: false, position: { x: 4, y: 2 }, characterId: hiddenSheetId, controlledBy: null, type: 'npc', disposition: 'hostile', hp: null },
];
const NPC_TOKENS = new Set(['orc', 'warden', HIDDEN_TOKEN]);

/** The copies of one map a socket was sent. */
const heardMaps = (list: Array<[string, unknown]>, id: string) => list.filter(([e, p]) => e === 'map.changed' && (p as { mapId: string }).mapId === id).map(([, p]) => (p as { mapData: Record<string, unknown> }).mapData);

type Reply = { ok: boolean; error?: string; eventId?: string; id?: string };
/** A request with an answer: the answer is captured too, as `ack:<event>`, and checked as any emit is. */
async function ask(who: Who, event: string, payload?: unknown): Promise<Reply> {
  const reply = (await sockets[who].timeout(10000).emitWithAck(event, payload)) as Reply;
  heard[who].push([`ack:${event}`, reply]);
  return reply;
}
const combatEvents = (list: Array<[string, unknown]>, id: string) => list.filter(([e, p]) => e === 'combat.event' && (p as CombatEventSent).id === id).map(([, p]) => p as CombatEventSent);
const last = (who: Who, id: string) => combatEvents(heard[who], id).at(-1);
/** The events a list tells the DC of. */
const dcTold = (list: Array<[string, unknown]>) => [...new Set(list.flatMap(([e, p]) => (e === 'combat.event' && typeof (p as { against?: { dc?: unknown } }).against?.dc === 'number' ? [(p as CombatEventSent).id] : [])))].sort();
const of = (who: Who, event: string) => heard[who].filter(([e]) => e === event).map(([, p]) => p);
/** Waits for a condition on what was captured; no step waits a fixed time. */
async function until(check: () => boolean, what: string, missing?: () => string[]): Promise<void> {
  for (let i = 0; i < 300; i++) {
    if (check()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`timed out waiting for ${what}${missing ? `: ${missing().join(', ')}` : ''}`);
}
type Order = { active?: boolean; combatants?: Array<{ tokenId: string; initiative: number | null }> };
/** The last initiative order a socket was sent. */
const order = (who: Who) => of(who, 'initiative.state').at(-1) as Order | undefined;
const initiativeOf = (who: Who, tokenId: string) => order(who)?.combatants?.find((c) => c.tokenId === tokenId)?.initiative;

/** Connect and authenticate, capturing every emit from the first one after the server's `connected`. */
async function join(who: Who): Promise<void> {
  const client = await server.connectClient(cookies[who]);
  // Every argument: a second one (none is sent today) is captured as an event of its own, `<event>#1`, which no allowlist holds.
  client.onAny((event: string, ...args: unknown[]) => {
    heard[who].push([event, args[0]]);
    args.slice(1).forEach((extra, i) => heard[who].push([`${event}#${i + 1}`, extra]));
  });
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${who}: no "authenticated" within 5s`)), 5000);
    client.once('authenticated', () => { clearTimeout(timer); resolve(); });
    client.emit('authenticate', { campaignId });
  });
  sockets[who] = client;
}

/** The answer each of the page's requests has whatever is open (reactions.request_state and the death saves aside). */
const PAGE_ANSWERS = (who: Who) => [
  'presence.state', 'initiative.state', 'effects.state', 'atmosphere.state', 'areas:state', 'walls:replaced', 'lights:replaced',
  // handlers/fog.ts: the GM is sent the whole fog, a member the revealed cells.
  who === 'gm' ? 'fog:updated' : 'fog:cells', 'drawings:state', 'exploration:state',
];
const ROLE: Record<Who, string> = { gm: 'GM', alice: 'PLAYER', bob: 'PLAYER', carl: 'PLAYER', spec: 'SPECTATOR' };

/**
 * What a page asks for once it has joined (frontend: the stores' request events), and the wait for every answer:
 * reactions.request_state sends what is open (none of it when nothing is), so the same reads the handler makes
 * (handlers/economy.ts) say what to wait for; each death save request is answered with the proposals or a refusal.
 */
async function loadPage(who: Who): Promise<void> {
  const s = sockets[who];
  const from = heard[who].length;
  const offers = openFor(campaignId, ROLE[who], ids[who]).offers.map((o) => o.id);
  const prompts = (await openSavePrompts(campaignId, ROLE[who], ids[who])).length;
  const events = (await openCombatEvents(campaignId, ROLE[who], ids[who])).map((e) => e.id);
  s.emit('presence.request');
  s.emit('initiative.request_state');
  s.emit('effects.request_state');
  s.emit('reactions.request_state');
  s.emit('atmosphere.state.request');
  s.emit('areas:request', { mapId });
  s.emit('walls:request', { mapId });
  s.emit('lights:request', { mapId });
  s.emit('fog:request_state', { mapId });
  s.emit('drawings:request', { mapId });
  s.emit('exploration:request', { mapId });
  for (const characterId of [wizardId, bobPcId]) s.emit('deathSave.proposals.request', { characterId });
  const got = () => heard[who].slice(from);
  const named = (event: string) => got().filter(([e]) => e === event).map(([, p]) => (p as { id: string }).id);
  const missing = () => [
    ...PAGE_ANSWERS(who).filter((answer) => !got().some(([e]) => e === answer)),
    ...(got().filter(([e]) => e === 'deathSave.proposals' || e === 'error').length >= 2 ? [] : ['the death save answers']),
    ...offers.filter((id) => !named('reaction.offer').includes(id)).map((id) => `reaction.offer ${id}`),
    ...(got().filter(([e]) => e === 'combat.save.prompt').length >= prompts ? [] : ['the save prompts']),
    ...events.filter((id) => !named('combat.event').includes(id)).map((id) => `combat.event ${id}`),
  ];
  await until(() => missing().length === 0, `${who}'s page`, missing);
}

/**
 * Before a capture is read: the GM makes a public roll now, and every socket is waited for until it has it. A socket's
 * emits arrive in the order they were sent, so whatever the stretch sent a socket before has arrived by then.
 */
async function barrier(): Promise<void> {
  const label = `barrier ${randomUUID().slice(0, 8)}`;
  let rolled = await ask('gm', 'dice.roll', { expression: '1d1', label });
  // This file makes more marks than the 200 rolls a minute one user has: on a fast machine a mark waits for its turn.
  for (let i = 0; i < 60 && !rolled.ok && /^Rate limit exceeded/.test(rolled.error ?? ''); i++) {
    await new Promise((r) => setTimeout(r, 500));
    rolled = await ask('gm', 'dice.roll', { expression: '1d1', label });
  }
  expect(rolled).toMatchObject({ ok: true });
  await until(() => WHO.every((who) => of(who, 'dice.rolled').some((p) => (p as { label?: string }).label === label)), 'the barrier roll on every socket');
}

/** Every member asks for a state, and has the answer: nothing acknowledges such a request, and the DM's roll of the barrier can overtake it. */
async function askState(request: string, answer: string): Promise<void> {
  const had = Object.fromEntries(WHO.map((who) => [who, of(who, answer).length])) as Record<Who, number>;
  for (const who of WHO) sockets[who].emit(request);
  await until(() => WHO.every((who) => of(who, answer).length > had[who]), `${answer} on every socket`);
  await barrier();
}
const askEffects = () => askState('effects.request_state', 'effects.state');

/** Every member reloads; done once each socket is sent this event again, the round's last. */
async function reload(eventId: string): Promise<void> {
  const copies = (who: Who) => combatEvents(heard[who], eventId).length;
  const before = Object.fromEntries(WHO.map((who) => [who, copies(who)])) as Record<Who, number>;
  for (const who of WHO) { sockets[who].emit('effects.request_state'); sockets[who].emit('reactions.request_state'); }
  await until(() => WHO.every((who) => copies(who) > before[who]), 'the reload on every socket');
  await barrier();
}

/**
 * The GM sends the table its map; done once every socket is sent it. `map.change` has no answer and the server works on
 * it beside the next request, so barrier()'s roll can be handled first and the map arrive in the next capture.
 */
async function sendMap(): Promise<void> {
  const maps = (who: Who) => of(who, 'map.changed').length;
  const before = Object.fromEntries(WHO.map((who) => [who, maps(who)])) as Record<Who, number>;
  sockets.gm.emit('map.change', { mapId });
  await until(() => WHO.every((who) => maps(who) > before[who]), 'the map on every socket');
}

/** The GM moves a visible creature; done once every socket is sent the move. */
async function move(tokenId: string, x: number, y: number): Promise<void> {
  const moves = (who: Who) => of(who, 'token.moved').filter((p) => (p as { tokenId: string }).tokenId === tokenId).length;
  const before = Object.fromEntries(WHO.map((who) => [who, moves(who)])) as Record<Who, number>;
  sockets.gm.emit('token.move.start', { tokenId, mapId });
  sockets.gm.emit('token.move.end', { tokenId, mapId, x, y });
  await until(() => WHO.every((who) => moves(who) > before[who]), `the move of ${tokenId} on every socket`);
}

const attack = (actorTokenId: string, targetTokenId: string, total: number, extra: Record<string, unknown> = {}) => ({
  kind: 'attack', mapId, actorTokenId, targetTokenId, roll: { expression: `1d1+${total - 1}` },
  damage: { expression: '1d1+4', parts: [{ expression: '1d1+4', type: 'slashing' }] }, ...extra,
});

/** The hidden trigger's save on the orc: rolled by services/effectClock.ts rollRowSave, the GM's alone (see the last describe). */
const isTriggerSave = ([event, payload]: [string, unknown]) =>
  event === 'dice.rolled' && (payload as { kind?: string }).kind === 'save' && !!(payload as { purpose?: string }).purpose?.includes(TRIGGER_NAME);

/** `shownSave`: the save made while players were shown the target numbers. `fear`: Alice's own spell. */
const made = { secretEvent: '', openNpcAttack: '', playerAttack: '', fireball: '', shieldAttack: '', gmSecretRoll: '', aliceSecretRoll: '', shownSave: '', fear: '' };
/** The only events a member is told the DC of once the numbers are off again: the one told while they were on, their own save and their own spell. */
const dcTo = (who: Member) => [made.shownSave, ...(who === 'alice' || who === 'bob' ? [made.fireball] : []), ...(who === 'alice' ? [made.fear] : [])].sort();
/** Each member's emits up to the end of the switch-off stretch, the reload included. */
const firstStretch = {} as Record<Who, Array<[string, unknown]>>;

beforeAll(async () => {
  // The barriers alone are more rolls a minute than one person can make: the flood ceiling (200 `dice.roll` a minute) refused some on a quick run.
  jest.spyOn(shared, 'withinCeiling').mockReturnValue(true);
  // So with the effects asked for again, five a second: a block whose request is dropped has nothing to read.
  jest.spyOn(shared.stateRequestLimiter, 'check').mockReturnValue(true);
  for (const who of WHO) ids[who] = (await createTestUser({ email: email(who), displayName: `Sweep ${who}` })).id;
  campaignId = (await prisma.campaign.create({ data: { name: `Sweep ${runId}`, ownerId: ids.gm, vibeSettings: {}, status: 'ACTIVE', gameSystem: 'FIFTH_EDITION' } })).id;
  wizardId = (await prisma.character.create({ data: { userId: ids.alice, campaignId, name: 'Aldra', gameSystem: 'FIFTH_EDITION', data: toJson(wizard()) } })).id;
  bobPcId = (await prisma.character.create({ data: { userId: ids.bob, campaignId, name: 'Brannoc', gameSystem: 'FIFTH_EDITION', data: toJson(sheet('Brannoc')) } })).id;
  npcId = (await prisma.character.create({ data: { userId: ids.gm, campaignId, name: NPC_NAME, gameSystem: 'FIFTH_EDITION', data: toJson(sheet(NPC_NAME)) } })).id;
  hiddenSheetId = (await prisma.character.create({ data: { userId: ids.gm, campaignId, name: HIDDEN_SHEET_NAME, gameSystem: 'FIFTH_EDITION', data: toJson(sheet(HIDDEN_SHEET_NAME)) } })).id;
  await prisma.campaignMembership.createMany({
    data: [
      { userId: ids.gm, campaignId, role: 'GM', characterIds: [npcId, hiddenSheetId] },
      { userId: ids.alice, campaignId, role: 'PLAYER', characterIds: [wizardId] },
      { userId: ids.bob, campaignId, role: 'PLAYER', characterIds: [bobPcId] },
      { userId: ids.carl, campaignId, role: 'PLAYER', characterIds: [] },
      { userId: ids.spec, campaignId, role: 'SPECTATOR', characterIds: [] },
    ],
  });
  mapId = (await prisma.map.create({
    data: { campaignId, name: 'Hall', imageUrl: '/api/assets/maps/none', baseLayerUrl: '/api/assets/maps/none', width: FRAME.width, height: FRAME.height, gridSize: FRAME.gridSize, annotations: [], tokens: toJson(tokens()), fogData: noFog() },
  })).id;
  // Effects auto: the GM's own events apply themselves; attacks and damage suggest (a trigger's card waits for Resolve).
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId, automation: { effects: 'auto', attackDamage: 'suggest' } } });
  server = await createWsTestServer();
  for (const who of WHO) cookies[who] = await server.loginAs(ids[who]);

  for (const who of WHO) await join(who);
  await Promise.all(WHO.map(loadPage));

  // Initiative: the GM adds everyone (the hidden creature too) and sets the NPCs', Alice rolls her own, the GM starts.
  const everyone = ['orc', 'pc', 'bob', 'warden', HIDDEN_TOKEN];
  for (const tokenId of everyone) sockets.gm.emit('initiative.add', { tokenId, mapId });
  await until(() => everyone.every((tokenId) => initiativeOf('gm', tokenId) !== undefined), 'the GM\'s order with everyone in it');
  sockets.gm.emit('initiative.set', { tokenId: 'orc', mapId, value: 20 });
  sockets.gm.emit('initiative.set', { tokenId: 'bob', mapId, value: 12 });
  sockets.gm.emit('initiative.set', { tokenId: 'warden', mapId, value: 8 });
  sockets.gm.emit('initiative.roll', { tokenId: HIDDEN_TOKEN, mapId });
  sockets.alice.emit('initiative.roll', { tokenId: 'pc', mapId });
  await until(() => initiativeOf('gm', 'orc') === 20 && initiativeOf('gm', 'bob') === 12 && initiativeOf('gm', 'warden') === 8
    && initiativeOf('gm', HIDDEN_TOKEN) != null && initiativeOf('gm', 'pc') != null, 'the set and rolled initiatives');
  // Both rolls were made (the hidden creature's secret, for a hidden token); their places are set so the orc acts first
  // in every run. Alice's 1d20+1 beat the orc's 20 one run in ten, and the turn named her sheet (turn.characterId).
  sockets.gm.emit('initiative.set', { tokenId: HIDDEN_TOKEN, mapId, value: 3 });
  sockets.gm.emit('initiative.set', { tokenId: 'pc', mapId, value: 15 });
  await until(() => initiativeOf('gm', HIDDEN_TOKEN) === 3 && initiativeOf('gm', 'pc') === 15, 'the hidden creature\'s and Alice\'s places');
  expect(await ask('gm', 'initiative.start', {})).toMatchObject({ ok: true });
  await until(() => WHO.every((who) => order(who)?.active === true), 'the started order on every socket');

  // A player's attack on the orc.
  const playerAttack = await ask('alice', 'combat.request', attack('pc', 'orc', 110));
  expect(playerAttack).toMatchObject({ ok: true });
  made.playerAttack = playerAttack.eventId!;

  // The GM's NPC attacks on Bob: the Warden's (an NPC sheet), open; the orc's, secret.
  const open = await ask('gm', 'combat.request', attack('warden', 'bob', 2));
  expect(open).toMatchObject({ ok: true });
  made.openNpcAttack = open.eventId!;
  const secret = await ask('gm', 'combat.request', attack('orc', 'bob', 2, { secret: true }));
  expect(secret).toMatchObject({ ok: true });
  made.secretEvent = secret.eventId!;
  await until(() => !!last('gm', made.secretEvent) && !!last('gm', made.openNpcAttack), 'the GM\'s attacks');

  // The GM's Fireball (DC 39) over everyone: the players' saves wait, the rest are rolled, the hidden one is added.
  const fireball = await ask('gm', 'combat.request', {
    kind: 'save', mapId, actorTokenId: null, targetTokenIds: ['pc', 'bob', 'orc', 'warden'], ability: 'dex', dc: DC,
    area: { shape: 'sphere', anchorX: 250, anchorY: 300, sizeFt: 500 },
    damage: { expression: '1d1+19', parts: [{ expression: '1d1+19', type: 'fire' }] }, spell: { name: 'Fireball', slotLevel: 3 }, onSuccess: 'half',
  });
  expect(fireball).toMatchObject({ ok: true });
  made.fireball = fireball.eventId!;
  await until(() => of('alice', 'combat.save.prompt').length > 0 && of('bob', 'combat.save.prompt').length > 0, 'the save prompts');
  expect(await ask('alice', 'combat.save', { eventId: made.fireball, tokenId: 'pc', choice: 'roll' })).toMatchObject({ ok: true });
  // Bob's is rolled by the GM's Resolve; effects auto applies the GM's own event once resolved.
  expect(await ask('gm', 'combat.resolve', { eventId: made.fireball })).toMatchObject({ ok: true });
  // Applied on every socket, and the hidden creature's save (its sheet's name on the roll) rolled for the GM.
  await until(() => WHO.every((who) => last(who, made.fireball)?.stage === 'applied')
    && of('gm', 'dice.rolled').some((p) => JSON.stringify(p).includes(HIDDEN_SHEET_NAME)), 'the applied Fireball');

  // A hidden trigger (once only) the orc walks into; the GM resolves its card.
  const { x, y } = tokenCentre({ position: { x: 5, y: 6 }, size: { width: 1, height: 1 } }, FRAME);
  const placed = await ask('gm', 'area:add', {
    mapId, area: {
      kind: 'trigger', shape: 'cube', sizeFt: 5, anchorX: x, anchorY: y, exact: false, element: 'fire', label: TRIGGER_NAME,
      damage: '2d6', damageType: 'fire', saveAbility: 'dex', saveDc: TRIGGER_DC, hiddenFromPlayers: true,
    },
  });
  expect(placed).toMatchObject({ ok: true });
  await move('orc', 7, 6);
  await until(() => of('gm', 'trigger.fired').length > 0, 'trigger.fired');
  expect(await ask('gm', 'trigger.resolve', { id: (of('gm', 'trigger.fired')[0] as { id: string }).id, choice: 'resolve' })).toMatchObject({ ok: true });
  await until(() => heard.gm.some(isTriggerSave), 'the trigger\'s save');

  // Secret rolls: the GM's, and Alice's own.
  const gmRoll = await ask('gm', 'dice.roll', { expression: '1d20+5', secret: true, label: SECRET_LABEL });
  expect(gmRoll).toMatchObject({ ok: true });
  made.gmSecretRoll = gmRoll.id!;
  const aliceRoll = await ask('alice', 'dice.roll', { expression: '1d20+3', secret: true, label: SECRET_LABEL });
  expect(aliceRoll).toMatchObject({ ok: true });
  made.aliceSecretRoll = aliceRoll.id!;

  // A reaction offer: the orc's attack (15) hits Alice's wizard (Armor Class 12), who has Shield prepared.
  const shield = await ask('gm', 'combat.request', attack('orc', 'pc', 15));
  expect(shield).toMatchObject({ ok: true });
  made.shieldAttack = shield.eventId!;
  await until(() => of('alice', 'reaction.offer').length > 0 && WHO.every((who) => !!last(who, made.shieldAttack)), 'Alice\'s Shield card and the attack on every socket');

  // Everyone reloads: a fresh socket and the page's requests; the open card and events are sent again.
  await barrier();
  for (const who of WHO) {
    sockets[who].disconnect();
    await join(who);
    await loadPage(who);
  }
  await barrier();
  for (const who of WHO) firstStretch[who] = [...heard[who]];
});

afterAll(async () => {
  for (const s of Object.values(sockets)) s?.disconnect();
  await server?.close();
  clearOffers();
  clearState(campaignId);
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.triggerCard.deleteMany({ where: { campaignId } });
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.combatEvent.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.mapArea.deleteMany({ where: { mapId } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: Object.values(ids) } } });
});

/** What the sentinel checks read: the whole stretch, the trigger's save roll included (its own describe, at the end). */
const sweepText = (who: Who) => JSON.stringify(firstStretch[who]);
/** The part of a capture from the last `authenticated` on: what the reload sent. */
const afterReload = (list: Array<[string, unknown]>) => list.slice(list.map(([e]) => e).lastIndexOf('authenticated'));

describe('a session with playersSeeTargetNumbers off', () => {
  it('sends the GM every sentinel the other checks look for, so their absence is meaningful', () => {
    const gm = JSON.stringify(firstStretch.gm);
    for (const forms of [AC_FORMS, DC_FORMS, TRIGGER_DC_FORMS, SAVE_FORMS, HP_FORMS, HIDDEN_FORMS]) expect(found(gm, forms)).toEqual(every(forms));
    for (const text of [NPC_NAME, npcId, hiddenSheetId, SECRET_LABEL, TRIGGER_NAME, made.gmSecretRoll, made.aliceSecretRoll]) expect(gm).toContain(text);
    // A roll stored as secret is marked so for the GM alone: the secret attack's, and the Fireball saves of NPC sheets (the allowlists hold no `roll.secret` path for a player).
    expect(last('gm', made.secretEvent)!.roll).toMatchObject({ secret: true });
    expect(last('gm', made.fireball)!.targets.some((t) => t.roll && 'secret' in t.roll && t.roll.secret === true)).toBe(true);
    const events = new Set(firstStretch.gm.map(([e]) => e));
    for (const e of ['trigger.fired', 'trigger.resolved', 'dice.rolled.secret', 'reaction.offer']) expect({ e, got: events.has(e) }).toEqual({ e, got: true });
    expect(combatEvents(firstStretch.gm, made.secretEvent).length).toBeGreaterThan(0);
    expect(last('gm', made.fireball)?.targets.some((t) => 'tokenId' in t.creature && t.creature.tokenId === HIDDEN_TOKEN)).toBe(true);
  });

  it('sends every member something of each step, so an empty capture cannot pass', () => {
    for (const who of MEMBERS) {
      const events = new Set(firstStretch[who].map(([e]) => e));
      for (const e of ['authenticated', 'initiative.state', 'combat.event', 'dice.rolled', 'token.moved', 'map.changed']) expect({ who, e, got: events.has(e) }).toEqual({ who, e, got: true });
      expect(combatEvents(firstStretch[who], made.fireball).at(-1)?.stage).toBe('applied');
      expect(combatEvents(firstStretch[who], made.playerAttack).length).toBeGreaterThan(0);
    }
  });

  it.each(MEMBERS)('%s receives no event and no field outside their allowlist', (who) => {
    expect(outsideAllowlist(firstStretch[who], ALLOWED(false)[who])).toEqual([]);
  });

  it.each(MEMBERS)('%s receives no NPC Armor Class, save bonus, hit points or hidden creature; the DC only on their own save', (who) => {
    const all = sweepText(who);
    for (const forms of [AC_FORMS, SAVE_FORMS, HP_FORMS, HIDDEN_FORMS]) expect(found(all, forms)).toEqual([]);
    expect(all).not.toContain(hiddenSheetId);
    expect(all).not.toContain(NPC_NAME);
    expect(all).not.toContain(npcId);
    expect(all).not.toContain(PROSE);
    if (who === 'carl' || who === 'spec') expect(found(all, DC_FORMS)).toEqual([]);
    else expect(found(all, DC_FORMS)).not.toEqual([]);
  });

  it.each(MEMBERS)('%s receives no secret event, no secret roll but their own, and no GM-only trigger data', (who) => {
    expect(combatEvents(firstStretch[who], made.secretEvent)).toEqual([]);
    const events = new Set(firstStretch[who].map(([e]) => e));
    for (const e of ['trigger.fired', 'trigger.resolved', 'dice.rolled.secret', 'area:added', 'area:removed', 'area.damage', 'token.damaged']) expect({ e, got: events.has(e) }).toEqual({ e, got: false });
    const all = sweepText(who);
    expect(found(all, TRIGGER_DC_FORMS)).toEqual([]);
    expect(all).not.toContain(made.gmSecretRoll);
    expect(all).not.toContain('openTriggers');
    if (who === 'alice') {
      expect(all).toContain(made.aliceSecretRoll);
    } else {
      expect(all).not.toContain(made.aliceSecretRoll);
      expect(all).not.toContain(SECRET_LABEL);
    }
  });

  it.each(MEMBERS)('%s is sent no NPC target\'s save roll, ability pick or Armor Class in any combat event', (who) => {
    for (const [event, payload] of firstStretch[who]) {
      if (event !== 'combat.event') continue;
      for (const t of (payload as CombatEventSent).targets) {
        if (!('tokenId' in t.creature) || !NPC_TOKENS.has(t.creature.tokenId)) continue;
        expect(t).not.toHaveProperty('roll');
        expect(t).not.toHaveProperty('ability');
        expect(t).not.toHaveProperty('ac');
      }
    }
  });

  it('answers a sheet\'s death save proposals to its owner alone', () => {
    const own: Record<Member, string[]> = { alice: [wizardId], bob: [bobPcId], carl: [], spec: [] };
    for (const who of MEMBERS) {
      const named = firstStretch[who].filter(([e]) => e === 'deathSave.proposals').map(([, p]) => (p as { characterId: string }).characterId);
      expect(new Set(named)).toEqual(new Set(own[who]));
    }
  });

  it('offers the reaction to the creature\'s player and the GM alone, again after the reload', () => {
    const offers = (who: Who) => firstStretch[who].filter(([e]) => e === 'reaction.offer').map(([, p]) => p as ReactionOffer);
    expect(offers('alice').length).toBeGreaterThanOrEqual(2);
    expect(new Set(offers('alice').map((o) => o.eventId))).toEqual(new Set([made.shieldAttack]));
    expect(afterReload(firstStretch.alice).some(([e]) => e === 'reaction.offer')).toBe(true);
    for (const who of ['bob', 'carl', 'spec'] as const) expect(offers(who)).toEqual([]);
  });

  it('re-sends the open events after the reload to the GM with the secret one, to no member with it', () => {
    const resent = (who: Who) => afterReload(firstStretch[who]).filter(([e]) => e === 'combat.event').map(([, p]) => (p as CombatEventSent).id);
    expect(resent('gm')).toContain(made.secretEvent);
    for (const who of MEMBERS) {
      expect(resent(who)).toContain(made.shieldAttack);
      expect(resent(who)).not.toContain(made.secretEvent);
    }
  });
});

describe('the same table once the GM turns playersSeeTargetNumbers on', () => {
  const second = {} as Record<Who, Array<[string, unknown]>>;
  let secretAgain = '';
  beforeAll(async () => {
    // Alice skips her card: the card closes and the attack goes on, on every socket, before the capture starts again.
    const before = Object.fromEntries(WHO.map((who) => [who, combatEvents(heard[who], made.shieldAttack).length])) as Record<Who, number>;
    expect(await ask('alice', 'reaction.resolve', { id: (of('alice', 'reaction.offer')[0] as ReactionOffer).id, choice: 'skip' })).toMatchObject({ ok: true });
    await until(() => of('alice', 'reaction.resolved').length > 0
      && WHO.every((who) => combatEvents(heard[who], made.shieldAttack).length > before[who]), 'the closed card and the attack going on');
    await prisma.campaign.update({ where: { id: campaignId }, data: { playersSeeTargetNumbers: true } });
    for (const who of WHO) heard[who] = [];
    const hit = await ask('alice', 'combat.request', attack('pc', 'orc', 110));
    expect(hit).toMatchObject({ ok: true });
    const save = await ask('gm', 'combat.request', { kind: 'save', mapId, actorTokenId: null, targetTokenIds: ['orc', 'warden'], ability: 'dex', dc: DC });
    expect(save).toMatchObject({ ok: true });
    made.shownSave = save.eventId!;
    const secret = await ask('gm', 'combat.request', attack('orc', 'bob', 2, { secret: true }));
    expect(secret).toMatchObject({ ok: true });
    secretAgain = secret.eventId!;
    // The orc's and the Warden's saves are rolled for the GM (dice.rolled with the event's id).
    const savesRolled = () => of('gm', 'dice.rolled').filter((p) => (p as { combatEventId?: string }).combatEventId === save.eventId).length;
    await until(() => MEMBERS.every((who) => !!last(who, hit.eventId!) && !!last(who, save.eventId!)) && !!last('gm', secretAgain) && savesRolled() >= 2, 'the events');
    await Promise.all(WHO.map(loadPage));
    await barrier();
    for (const who of WHO) second[who] = [...heard[who]];
  });

  it('sends the GM the sentinels the checks below look for, so their absence is meaningful here too', () => {
    const gm = JSON.stringify(second.gm);
    // The forms this stretch sends (no map is sent, no sheet's roll is made): the members' checks test every form.
    expect(found(gm, AC_FORMS)).toEqual(['json ac']);
    expect(found(gm, DC_FORMS)).toEqual(['json dc']);
    expect(found(gm, SAVE_FORMS)).toEqual(['json value', 'expression +']);
    expect(found(gm, HP_FORMS)).toEqual(['number']);
    expect(found(gm, HIDDEN_FORMS)).toEqual(['token name', 'token id']);
    for (const text of [NPC_NAME, npcId]) expect(gm).toContain(text);
    expect(combatEvents(second.gm, secretAgain).length).toBeGreaterThan(0);
    const npcRolls = second.gm.filter(([e]) => e === 'combat.event').flatMap(([, p]) => (p as CombatEventSent).targets)
      .filter((t) => 'tokenId' in t.creature && NPC_TOKENS.has(t.creature.tokenId) && 'roll' in t);
    expect(npcRolls.length).toBeGreaterThan(0);
  });

  it.each(MEMBERS)('%s now reads the Armor Class and the DC, and still no field outside their allowlist', (who) => {
    expect(outsideAllowlist(second[who], ALLOWED(true)[who])).toEqual([]);
    const all = JSON.stringify(second[who]);
    expect(found(all, AC_FORMS)).not.toEqual([]);
    expect(found(all, DC_FORMS)).not.toEqual([]);
  });

  it.each(MEMBERS)('%s still receives no save bonus, hit points, hidden creature, NPC sheet or secret event', (who) => {
    const all = JSON.stringify(second[who]);
    for (const forms of [SAVE_FORMS, HP_FORMS, HIDDEN_FORMS]) expect(found(all, forms)).toEqual([]);
    expect(all).not.toContain(NPC_NAME);
    expect(all).not.toContain(npcId);
    expect(combatEvents(second[who], secretAgain)).toEqual([]);
    for (const [event, payload] of second[who]) {
      if (event !== 'combat.event') continue;
      for (const t of (payload as CombatEventSent).targets) {
        if ('tokenId' in t.creature && NPC_TOKENS.has(t.creature.tokenId)) expect(t).not.toHaveProperty('roll');
      }
    }
  });
});

/** What this member reads back of the past: the dice history and the log. */
const historyText = async (agent: ReturnType<typeof request.agent>): Promise<string> =>
  JSON.stringify(await Promise.all(['dice-rolls', 'log'].map(async (route) => (await agent.get(`/api/campaigns/${campaignId}/${route}?limit=100`).expect(200)).body as unknown)));

describe('the REST reads a page makes on load', () => {
  const agents = {} as Record<Who, ReturnType<typeof request.agent>>;
  beforeAll(async () => {
    for (const who of WHO) {
      agents[who] = request.agent(app);
      expect((await agents[who].post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
    }
  });
  const get = (who: Who, url: string) => agents[who].get(url);
  const loadUrls = () => ({
    campaign: `/api/campaigns/${campaignId}`,
    roster: `/api/campaigns/${campaignId}/characters`,
    map: `/api/campaigns/${campaignId}/maps/${mapId}`,
    areas: `/api/campaigns/${campaignId}/maps/${mapId}/areas`,
    dice: `/api/campaigns/${campaignId}/dice-rolls?limit=100`,
    log: `/api/campaigns/${campaignId}/log?limit=100`,
  });

  it('gives the GM the orc\'s description with the map, so its absence below is meaningful', async () => {
    expect(JSON.stringify((await get('gm', loadUrls().map)).body)).toContain(PROSE);
  });

  it.each(MEMBERS)('%s reads the campaign, the roster, the map, its areas, the dice history and the log without an NPC sheet, a hidden creature or a secret', async (who) => {
    const bodies: Record<string, unknown> = {};
    for (const [name, url] of Object.entries(loadUrls())) {
      const res = await get(who, url);
      expect({ url, status: res.status }).toEqual({ url, status: 200 });
      bodies[name] = res.body;
    }
    expect((bodies.dice as { rolls: unknown[] }).rolls.length).toBeGreaterThan(0);
    expect((bodies.log as { items: Array<{ kind: string }> }).items.map((i) => i.kind)).toEqual(expect.arrayContaining(['roll', 'event']));
    const all = JSON.stringify(bodies);
    for (const forms of [SAVE_FORMS, HP_FORMS, HIDDEN_FORMS, TRIGGER_DC_FORMS]) expect(found(all, forms)).toEqual([]);
    expect(all).not.toContain(hiddenSheetId);
    expect(all).not.toContain(npcId);
    expect(all).not.toContain(NPC_NAME);
    expect(all).not.toContain(made.gmSecretRoll);
    expect(all).not.toContain(PROSE);
    expect(all).not.toMatch(/"statBlock"|"realName"|@test\.mistwarden\.local|"email"|"passwordHash"/);
    if (who === 'alice') expect(all).toContain(made.aliceSecretRoll);
    else expect(all).not.toContain(made.aliceSecretRoll);
    // The campaign lists only the PCs; the GM's membership names no NPC sheet.
    const { campaign } = bodies.campaign as { campaign: { characters: Array<{ id: string }>; memberships: Array<{ role: string; characterIds: string[] }> } };
    expect(campaign.characters.map((c) => c.id).sort()).toEqual([wizardId, bobPcId].sort());
    expect(campaign.memberships.find((m) => m.role === 'GM')?.characterIds).toEqual([]);
    expect((bodies.roster as { tokenSheets: unknown[] }).tokenSheets).toEqual([]);
    const { map } = bodies.map as { map: { tokens: Array<{ id: string; characterId?: string | null }> } };
    expect(map.tokens.map((t) => t.id).sort()).toEqual(['bob', 'orc', 'pc', 'warden']);
    expect(map.tokens.find((t) => t.id === 'warden')?.characterId ?? null).toBeNull();
  });

  it('answers the GM the sentinels the checks above look for', async () => {
    const all = JSON.stringify(await Promise.all(Object.values(loadUrls()).map(async (url) => (await get('gm', url)).body)));
    for (const forms of [SAVE_FORMS, HP_FORMS, HIDDEN_FORMS]) expect(found(all, forms)).toEqual(every(forms));
    // The once-only trigger is gone once fired; its DC stays in its save roll's label in the dice history.
    expect(found(all, TRIGGER_DC_FORMS)).toEqual(['label DC']);
    expect(all).toContain(npcId);
    expect(all).toContain(hiddenSheetId);
    expect(all).toContain(made.gmSecretRoll);
    for (const id of [npcId, hiddenSheetId, wizardId, bobPcId]) expect((await get('gm', `/api/characters/${id}`)).status).toBe(200);
    expect((await get('gm', `/api/characters/${wizardId}/choices`)).status).toBe(200);
  });

  it.each(MEMBERS)('%s is answered 404 for an NPC sheet, the hidden creature\'s sheet, and the choices of a sheet not theirs', async (who) => {
    for (const id of [npcId, hiddenSheetId]) {
      expect((await get(who, `/api/characters/${id}`)).status).toBe(404);
      expect((await get(who, `/api/characters/${id}/choices`)).status).toBe(404);
    }
    expect((await get(who, `/api/characters/${who === 'alice' ? bobPcId : wizardId}/choices`)).status).toBe(404);
  });

  it('answers a player their own choices', async () => {
    expect((await get('alice', `/api/characters/${wizardId}/choices`)).status).toBe(200);
    expect((await get('bob', `/api/characters/${bobPcId}/choices`)).status).toBe(200);
  });

  it.each(MEMBERS)('%s reads another player\'s character sheet with the allowlisted fields alone', async (who) => {
    const res = await get(who, `/api/characters/${who === 'bob' ? wizardId : bobPcId}`);
    expect(res.status).toBe(200);
    expect(Object.keys(res.body).sort()).toEqual(['character']);
    expect(Object.keys(res.body.character).sort()).toEqual([
      'campaign', 'campaignId', 'createdAt', 'data', 'gameSystem', 'id', 'levelUpApproved', 'name', 'npc', 'tokenImageUrl', 'updatedAt', 'user', 'userId',
    ]);
    expect(Object.keys(res.body.character.user).sort()).toEqual(['avatarUrl', 'displayName', 'id']);
    expect(Object.keys(res.body.character.campaign).sort()).toEqual([
      'advancement', 'automation', 'id', 'inspirationAsPoints', 'inspirationEffect', 'name', 'optionalRules', 'requireLevelUpApproval', 'rules', 'trackEncumbrance',
    ]);
    expect(JSON.stringify(res.body)).not.toMatch(/@test\.mistwarden\.local|"passwordHash"|"email"|"foretold"/);
  });
});

/**
 * Every address of the campaign that any member may read, from the routers, so a new one is read here without being
 * listed. One that needs the id of something this table has none of is named in ELSEWHERE, with the file that reads it as
 * a player: a new one fails until somebody has looked at what it tells.
 */
describe('every campaign address open to members', () => {
  const ELSEWHERE: Record<string, string> = {
    'GET /api/campaigns/:campaignId/classes/:classId': 'routes/__tests__/classes.e2e.test.ts',
    'GET /api/campaigns/:campaignId/items/:itemId': 'routes/__tests__/items.e2e.test.ts',
    'GET /api/campaigns/:campaignId/macros/:macroId': 'routes/__tests__/diceMacros.e2e.test.ts',
    'GET /api/campaigns/:campaignId/notes/:noteId': 'routes/__tests__/personalNotes.e2e.test.ts',
    'GET /api/campaigns/:campaignId/spells/:spellId': 'routes/__tests__/spells.e2e.test.ts',
  };
  const open = mountedRoutes(app).filter((r) => r.method === 'GET' && runs(r, requireCampaignMember) && !runs(r, requireGM));
  const read = open.filter((r) => !(routeKey(r) in ELSEWHERE));
  const signedIn = async (who: Who) => {
    const agent = request.agent(app);
    expect((await agent.post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
    return agent;
  };
  const everything = async (who: Who) => {
    const agent = await signedIn(who);
    const told: Record<string, string> = {};
    for (const route of read) {
      const res = await agent.get(route.path.replace(':campaignId', campaignId).replace('/maps/:id', `/maps/${mapId}`));
      // The AI's help is for who plays; a spectator is refused.
      const refused = who === 'spec' && route.path.endsWith('/ai/player-help');
      expect([routeKey(route), res.status]).toEqual([routeKey(route), refused ? 403 : 200]);
      told[routeKey(route)] = `${res.text ?? ''}${JSON.stringify(res.body)}`;
    }
    return told;
  };

  it('is read here, or named with the file that reads it', () => {
    expect(open.length).toBeGreaterThan(20);
    expect(Object.keys(ELSEWHERE).filter((key) => !open.some((r) => routeKey(r) === key))).toEqual([]);
    for (const file of Object.values(ELSEWHERE)) expect(fs.existsSync(path.resolve(__dirname, '../..', file))).toBe(true);
    expect(read.filter((r) => /:(?!campaignId\b)/.test(r.path.replace('/maps/:id', ''))).map(routeKey)).toEqual([]);
  });

  it.each(MEMBERS)('tells %s nothing of an NPC sheet, a hidden creature, a secret roll or an account', async (who) => {
    for (const [route, text] of Object.entries(await everything(who))) {
      const leaked = [NPC_NAME, npcId, hiddenSheetId, made.gmSecretRoll, PROSE, '@test.mistwarden.local', '"passwordHash"', '"tokenHash"'].filter((t) => text.includes(t));
      expect([route, leaked, found(text, HIDDEN_FORMS)]).toEqual([route, [], []]);
    }
  });

  it('tells the GM each of them, so their absence above is meaningful', async () => {
    const all = Object.values(await everything('gm')).join('\n');
    for (const text of [NPC_NAME, npcId, hiddenSheetId, made.gmSecretRoll, PROSE]) expect(all).toContain(text);
    expect(found(all, HIDDEN_FORMS)).toEqual(every(HIDDEN_FORMS));
  });
});

/**
 * What an ability score is made of (utils/scoreParts.ts), saved by the GM on a sheet the players are not sent and on Alice's: part of the
 * sheet, it goes where the sheet goes. What the save put back is told to who saved alone.
 */
describe('the bonuses on an ability score, of a hidden creature\'s sheet and of a player\'s', () => {
  const [SECRET, OPEN] = ['Sentinel Hidden Boon', 'Sentinel Open Boon'];
  const sent = {} as Record<Who, string>;
  let sheets: Array<{ id: string; data: Prisma.JsonValue }>;
  let putBack: unknown;

  beforeAll(async () => {
    sheets = await prisma.character.findMany({ where: { id: { in: [hiddenSheetId, wizardId] } }, select: { id: true, data: true } });
    const agents = { gm: request.agent(app), alice: request.agent(app) };
    for (const who of ['gm', 'alice'] as const) expect((await agents[who].post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
    const withBoon = (id: string, source: string, amount = 1) => {
      const data = sheets.find((s) => s.id === id)!.data as { stats: Record<string, { score: number }> };
      const { score } = data.stats.wisdom;
      return { ...data, stats: { ...data.stats, wisdom: { score: score + amount, modifier: Math.floor((score + amount - 10) / 2) } }, scoreParts: { wisdom: { base: score, bonuses: [{ kind: 'own', source, amount }] } } };
    };
    await barrier();
    for (const who of WHO) heard[who] = [];
    expect((await agents.gm.put(`/api/characters/${hiddenSheetId}`).send({ data: withBoon(hiddenSheetId, SECRET) })).status).toBe(200);
    expect((await agents.gm.put(`/api/characters/${wizardId}`).send({ data: withBoon(wizardId, OPEN) })).status).toBe(200);
    putBack = (await agents.alice.put(`/api/characters/${wizardId}`).send({ data: withBoon(wizardId, OPEN, 2) })).body.scoreBonusesKept;
    await barrier();
    for (const who of WHO) sent[who] = JSON.stringify(heard[who]);
  });
  afterAll(async () => {
    for (const { id, data } of sheets) await prisma.character.update({ where: { id }, data: { data: toJson(data) } });
  });

  it('reach the GM, both of them, so the checks below are meaningful', () => {
    expect(sent.gm).toContain(SECRET);
    expect(sent.gm).toContain(OPEN);
    expect(putBack).toEqual(['wisdom']);
  });

  it.each(MEMBERS)('%s is sent none of the hidden one\'s, nor what a save put back', (who) => {
    expect(sent[who]).not.toContain(SECRET);
    expect(sent[who]).not.toContain('scoreBonusesKept');
  });
});

/**
 * The campaign's invitation link: made by the GM, used by somebody new, turned off. The table hears that somebody joined,
 * with the fields every join has, and nobody but the GM can read that there is a link, until when or for how many.
 */
describe('the invitation link, made, used and turned off', () => {
  const agents = {} as Record<Who, ReturnType<typeof request.agent>>;
  const stretch = {} as Record<Who, Array<[string, unknown]>>;
  const link = () => `/api/campaigns/${campaignId}/invite-link`;
  let guestId: string, token: string, hash: string;

  beforeAll(async () => {
    const guest = request.agent(app);
    guestId = (await createTestUser({ email: email('guest'), displayName: 'Sweep guest' })).id;
    expect((await guest.post('/api/auth/login').send({ email: email('guest'), password: TEST_PASSWORD })).status).toBe(200);
    for (const who of WHO) {
      agents[who] = request.agent(app);
      expect((await agents[who].post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
    }
    await barrier();
    for (const who of WHO) heard[who] = [];
    const made = await agents.gm.post(link()).send({});
    expect(made.status).toBe(201);
    token = made.body.url.split('#')[1];
    hash = (await prisma.campaignInviteLink.findUniqueOrThrow({ where: { campaignId } })).tokenHash;
    expect((await guest.post('/api/invitations/link/join').send({ inviteToken: token })).status).toBe(200);
    await barrier();
    for (const who of WHO) stretch[who] = [...heard[who]];
  });
  afterAll(async () => {
    await agents.gm.delete(link());
    await cleanupUsers([guestId]);
  });

  it('tells everyone who joined, and no one of the link', () => {
    for (const who of WHO) {
      expect(stretch[who].filter(([event]) => event === 'roster.updated').map(([, payload]) => payload)).toEqual([
        { action: 'member.joined', userId: guestId, campaignId, characterIds: [] },
      ]);
      expect(JSON.stringify(stretch[who])).not.toMatch(new RegExp(`${token}|${hash}|maxUses|inviteLink`));
    }
  });

  it.each(MEMBERS)('%s can neither read, make nor end it, and no page they load tells of it', async (who) => {
    expect([(await agents[who].get(link())).status, (await agents[who].post(link()).send({})).status, (await agents[who].delete(link())).status]).toEqual([403, 403, 403]);
    for (const url of ['', '/characters', '/members', '/log?limit=100']) {
      expect(JSON.stringify((await agents[who].get(`/api/campaigns/${campaignId}${url}`)).body)).not.toMatch(new RegExp(`${token}|${hash}|maxUses|inviteLink`));
    }
  });

  it('reads to the GM without the link itself', async () => {
    const read = await agents.gm.get(link());
    expect(read.body.link).toMatchObject({ uses: 1, maxUses: 6 });
    expect(JSON.stringify(read.body)).not.toMatch(new RegExp(`${token}|${hash}`));
  });
});

/**
 * A document the GM shows to Alice alone, written in the campaign, with a map picture in it: the list, the read, the asset
 * list and the picture are the GM's and hers. Then it is shown to Bob in her place. `documents.changed` reaches those whose
 * own list changed, with the campaign's id alone; the rest hear nothing, and nobody is told who else sees it.
 */
describe('a document shown to one player by name', () => {
  const TITLE = `Sealed Letter ${runId}`;
  const agents = {} as Record<Who | 'stranger', ReturnType<typeof request.agent>>;
  const stretch = {} as Record<Who, Array<[string, unknown]>>;
  let documentId: string, pictureId: string, strangerId: string;
  const documents = () => `/api/campaigns/${campaignId}/documents`;
  const capture = async (body: object) => {
    await barrier();
    for (const who of WHO) heard[who] = [];
    expect((await agents.gm.patch(`${documents()}/${documentId}`).send(body)).status).toBe(200);
    await barrier();
    for (const who of WHO) stretch[who] = [...heard[who]];
  };
  /** What each may read of it: the list, the document, the asset list, the picture inside it. */
  const reads = async (who: Who) => {
    const [list, read, docs, maps, picture] = await Promise.all([
      agents[who].get(documents()), agents[who].get(`/api/assets/documents/${documentId}`),
      agents[who].get(`/api/assets?campaignId=${campaignId}&type=DOCUMENT`), agents[who].get(`/api/assets?campaignId=${campaignId}&type=MAP`),
      agents[who].get(`/api/assets/${pictureId}`),
    ]);
    const assets = JSON.stringify([docs.body, maps.body]);
    return { list: list.body, read: read.status, picture: picture.status, assets, all: JSON.stringify([list.body, read.body, assets, picture.body]) };
  };

  beforeAll(async () => {
    strangerId = (await createTestUser({ email: email('stranger'), displayName: 'Sweep stranger' })).id;
    for (const who of [...WHO, 'stranger'] as const) {
      agents[who] = request.agent(app);
      expect((await agents[who].post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
    }
    pictureId = (await prisma.asset.create({ data: {
      type: 'MAP', scope: 'CAMPAIGN', campaignId, uploadedById: ids.gm, filename: 'letter.png', originalName: 'letter.png',
      mimeType: 'image/png', fileSize: 1, filePath: '/nonexistent/letter.png', name: `Letter seal ${runId}`,
    } })).id;
    const written = await agents.gm.post('/api/assets/documents').send({ name: TITLE, format: 'md', content: `![](/api/assets/maps/${pictureId})`, scope: 'CAMPAIGN', campaignId });
    expect(written.status).toBe(201);
    documentId = written.body.asset.id;
    await capture({ hidden: true, shownTo: [ids.alice] });
  });
  afterAll(async () => {
    await agents.gm.delete(`/api/assets/${documentId}`);
    await prisma.asset.deleteMany({ where: { id: { in: [documentId, pictureId] } } });
    await cleanupUsers([strangerId]);
  });

  it('reads whole to the GM and to Alice, and to no one else', async () => {
    for (const who of WHO) {
      const got = await reads(who);
      const sees = who === 'gm' || who === 'alice';
      expect({ who, listed: got.list.documents.length, read: got.read, picture: got.picture }).toEqual({ who, listed: sees ? 1 : 0, read: sees ? 200 : 404, picture: sees ? 200 : 404 });
      expect({ who, inAssets: [documentId, pictureId].map((id) => got.assets.includes(id)) }).toEqual({ who, inAssets: [sees, sees] });
      if (!sees) expect(got.all).not.toMatch(new RegExp(`${TITLE}|${documentId}`));
      if (who !== 'gm') expect(got.all).not.toContain('shownTo');
    }
    expect((await agents.gm.get(documents())).body.documents[0]).toMatchObject({ hidden: true, shownTo: [ids.alice] });
    expect((await agents.alice.get(documents())).body.documents[0].hidden).toBe(false);
    expect((await agents.stranger.get(documents())).status).toBe(403);
    for (const id of [`documents/${documentId}`, documentId, pictureId]) expect((await agents.stranger.get(`/api/assets/${id}`)).status).toBe(404);
  });

  const changes = (who: Who) => stretch[who].filter(([event]) => event === 'documents.changed').map(([, payload]) => payload);
  it('told everyone who lost it, and not Alice, who sees it as before', () => {
    expect(Object.fromEntries(WHO.map((who) => [who, changes(who)]))).toEqual({
      gm: [{ campaignId }], alice: [], bob: [{ campaignId }], carl: [{ campaignId }], spec: [{ campaignId }],
    });
    for (const who of WHO) expect(JSON.stringify(stretch[who])).not.toMatch(new RegExp(`${TITLE}|${documentId}`));
  });

  it('shown to Bob in her place: both are told, Carl and the spectator are not, and the reads follow', async () => {
    await capture({ hidden: true, shownTo: [ids.bob] });
    expect(Object.fromEntries(WHO.map((who) => [who, changes(who)]))).toEqual({
      gm: [{ campaignId }], alice: [{ campaignId }], bob: [{ campaignId }], carl: [], spec: [],
    });
    for (const who of MEMBERS) {
      const got = await reads(who);
      expect({ who, read: got.read, picture: got.picture }).toEqual({ who, read: who === 'bob' ? 200 : 404, picture: who === 'bob' ? 200 : 404 });
    }
  });
});

/**
 * A lore note the GM shares, edits, hides, shares again and deletes. `documents.changed` tells the campaign when what it reads
 * changed, with the campaign's id alone; a note kept to the GM, and an edit of a shared one, are told to nobody.
 */
describe('a lore note shared and hidden', () => {
  const TITLE = `Sunken Oath ${runId}`;
  let gm: ReturnType<typeof request.agent>;
  const notes = () => `/api/campaigns/${campaignId}/notes`;
  /** What each heard of one request, the barrier's roll apart. */
  const heardOf = async (send: () => Promise<{ status: number }>) => {
    await barrier();
    for (const who of WHO) heard[who] = [];
    expect((await send()).status).toBeLessThan(300);
    await barrier();
    return WHO.map((who) => heard[who].filter(([event]) => !/dice\.roll/.test(event)));
  };
  const nobody = WHO.map(() => []);
  const everyone = () => WHO.map(() => [['documents.changed', { campaignId }]]);

  beforeAll(async () => {
    gm = request.agent(app);
    expect((await gm.post('/api/auth/login').send({ email: email('gm'), password: TEST_PASSWORD })).status).toBe(200);
  });
  afterAll(async () => { await prisma.personalNote.deleteMany({ where: { campaignId } }); });

  it('tells everyone that it was shared, hidden or deleted, never which note, and nobody of anything else', async () => {
    let id = '';
    expect(await heardOf(async () => {
      const made = await gm.post(notes()).send({ title: TITLE, kind: 'lore', content: 'The bell.' });
      id = made.body.note.id;
      return made;
    })).toEqual(nobody);
    const put = (body: object) => heardOf(() => gm.put(`${notes()}/${id}`).send(body));
    expect(await put({ content: 'The bell tolls.' })).toEqual(nobody);
    expect(await put({ shared: true })).toEqual(everyone());
    expect(await put({ shared: true })).toEqual(nobody);
    expect(await put({ title: `${TITLE} II`, content: 'Twice.' })).toEqual(nobody);
    expect(await put({ kind: 'note' })).toEqual(everyone());
    expect(await put({ kind: 'lore', shared: true })).toEqual(everyone());
    expect(await heardOf(() => gm.delete(`${notes()}/${id}`))).toEqual(everyone());
    expect(await heardOf(() => gm.post(notes()).send({ title: TITLE, kind: 'lore', shared: true }))).toEqual(everyone());
  });
});

/**
 * A gallery picture shown to Alice, then to Bob beside her, then to all. Each is told since when they see it, in the list
 * and in `gallery.shown`, and nothing of the others: no list, no map of dates, no other member's id.
 */
describe('a gallery picture shown to one player, then to more', () => {
  const NAME = `Sealed Vault ${runId}`;
  const agents = {} as Record<Who, ReturnType<typeof request.agent>>;
  let assetId: string, url: string;
  /** Changes who sees it, and answers what each heard. */
  const show = async (body: object) => {
    await barrier();
    for (const who of WHO) heard[who] = [];
    expect((await agents.gm.patch(url).send(body)).status).toBe(200);
    await barrier();
    return Object.fromEntries(WHO.map((who) => [who, heard[who].filter(([event]) => event === 'gallery.shown').map(([, payload]) => payload)])) as Record<Who, unknown[]>;
  };
  const list = async (who: Who) => (await agents[who].get(`/api/campaigns/${campaignId}/gallery`)).body.pictures;

  beforeAll(async () => {
    for (const who of WHO) {
      agents[who] = request.agent(app);
      expect((await agents[who].post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
    }
    assetId = (await prisma.asset.create({ data: {
      type: 'MAP', scope: 'CAMPAIGN', campaignId, uploadedById: ids.gm, filename: 'vault.png', originalName: 'vault.png',
      mimeType: 'image/png', fileSize: 1, filePath: '/nonexistent/vault.png', name: NAME,
    } })).id;
    const filed = await agents.gm.post(`/api/campaigns/${campaignId}/gallery`).send({ assetId, name: NAME });
    url = `/api/campaigns/${campaignId}/gallery/${filed.body.picture.id}`;
  });
  afterAll(async () => { await prisma.asset.deleteMany({ where: { id: assetId } }); });

  it('tells each their own date alone', async () => {
    for (const [body, newTo] of [
      [{ shownTo: [ids.alice] }, ['alice']], [{ shownTo: [ids.alice, ids.bob] }, ['bob']], [{ shownToAll: true }, ['carl', 'spec']],
    ] as const) {
      const before = await list('alice');
      const told = await show(body);
      if (before.length > 0) expect(await list('alice')).toEqual(before);
      for (const who of MEMBERS) {
        const pictures = await list(who);
        expect({ who, told: told[who] }).toEqual({ who, told: (newTo as readonly string[]).includes(who) ? [{ campaignId, picture: pictures[0] }] : [] });
        for (const picture of pictures) expect(Object.keys(picture).sort()).toEqual(['assetId', 'id', 'name', 'shownAt', 'thumbnailUrl', 'url']);
        expect(JSON.stringify([pictures, told[who]])).not.toMatch(new RegExp(WHO.map((other) => ids[other]).join('|')));
      }
      expect(told.gm).toEqual([]);
    }
    const [alice, bob, carl] = await Promise.all((['alice', 'bob', 'carl'] as const).map(async (who) => (await list(who))[0].shownAt));
    expect(alice < bob && bob < carl).toBe(true);
    expect(JSON.stringify(await list('gm'))).not.toContain('shownAt');
  });
});

/**
 * The names of the GM's folders. A document, a picture and a lore note shown to everyone, each filed in a folder, then
 * moved and their folder renamed, then hidden and shown again: no answer and no event names a folder to a member, the
 * order of an answer says nothing of them, and a move is not even announced. (A campaign has one GM, so every other
 * role is a member here.) A member's folders of their own notes are theirs as before.
 */
describe('the names of the DM\'s folders', () => {
  const FIRST = `Quiet Lanterns ${runId}`, MOVED = `Drowned Choir ${runId}`, RENAMED = `Ashen Stair ${runId}`;
  const NAMES = new RegExp([FIRST, MOVED, RENAMED].join('|'));
  const ALICES = `Aldra's clues ${runId}`;
  const agents = {} as Record<Who, ReturnType<typeof request.agent>>;
  let documentId: string, pictureAsset: string, pictureId: string, noteId: string;
  const base = () => `/api/campaigns/${campaignId}`;
  const send = async (method: 'patch' | 'put', path: string, body: object) => expect((await agents.gm[method](`${base()}${path}`).send(body)).status).toBe(200);
  const newNote = async (who: Who, body: object) => (await agents[who].post(`${base()}/notes`).send(body)).body.note.id as string;

  /** Everything a page reads of the three, by name: the lists, each alone, and the campaign. */
  const reads = async (who: Who) => Object.fromEntries(await Promise.all(Object.entries({
    documents: `${base()}/documents`, gallery: `${base()}/gallery`, notes: `${base()}/notes`,
    note: `${base()}/notes/${noteId}`, document: `/api/assets/documents/${documentId}`, documentFacts: `/api/assets/${documentId}`,
    pictureFacts: `/api/assets/${pictureAsset}`, assets: `/api/assets?campaignId=${campaignId}`, search: `/api/assets?campaignId=${campaignId}&search=${encodeURIComponent(FIRST)}`,
    campaign: base(), campaigns: '/api/campaigns',
  }).map(async ([name, url]) => {
    const res = await agents[who].get(url);
    return [name, { status: res.status, body: Object.keys(res.body).length > 0 ? res.body : res.text }] as const;
  }))) as Record<string, { status: number; body: any }>; // eslint-disable-line @typescript-eslint/no-explicit-any

  /** What each heard of `change`, the barrier's roll apart. */
  const heardOf = async (change: () => Promise<unknown>) => {
    await barrier();
    for (const who of WHO) heard[who] = [];
    await change();
    await barrier();
    return Object.fromEntries(WHO.map((who) => [who, heard[who].filter(([event]) => !/dice\.roll/.test(event))])) as Record<Who, Array<[string, unknown]>>;
  };
  const show = (on: boolean) => async () => {
    await send('patch', `/documents/${documentId}`, { hidden: !on });
    await send('patch', `/gallery/${pictureId}`, { shownToAll: on });
    await send('put', `/notes/${noteId}`, { shared: on });
  };

  beforeAll(async () => {
    for (const who of WHO) {
      agents[who] = request.agent(app);
      expect((await agents[who].post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
    }
    const written = await agents.gm.post('/api/assets/documents').send({ name: 'Harbour rules', format: 'md', content: 'No fires.', scope: 'CAMPAIGN', campaignId });
    documentId = written.body.asset.id;
    pictureAsset = (await prisma.asset.create({ data: {
      type: 'MAP', scope: 'CAMPAIGN', campaignId, uploadedById: ids.gm, filename: 'harbour.png', originalName: 'harbour.png',
      mimeType: 'image/png', fileSize: 1, filePath: '/nonexistent/harbour.png', name: 'Harbour',
    } })).id;
    pictureId = (await agents.gm.post(`${base()}/gallery`).send({ assetId: pictureAsset, name: 'Harbour', folder: FIRST })).body.picture.id;
    noteId = await newNote('gm', { title: 'The harbour', kind: 'lore', content: 'Old stones.', folder: FIRST });
    await send('patch', `/documents/${documentId}`, { folder: FIRST });
    await show(true)();
  });
  afterAll(async () => {
    await agents.gm.delete(`/api/assets/${documentId}`);
    await prisma.asset.deleteMany({ where: { id: { in: [documentId, pictureAsset] } } });
    await prisma.personalNote.deleteMany({ where: { campaignId } });
  });

  it('are in the GM\'s lists, so their absence below is meaningful', async () => {
    const got = await reads('gm');
    for (const name of ['documents', 'gallery', 'notes', 'note']) expect({ name, named: JSON.stringify(got[name]).includes(FIRST) }).toEqual({ name, named: true });
  });

  it.each(MEMBERS)('%s reads all three, in the lists and alone, with no folder', async (who) => {
    const got = await reads(who);
    expect(JSON.stringify(got)).not.toMatch(NAMES);
    for (const [name, { status }] of Object.entries(got)) expect({ name, status }).toEqual({ name, status: 200 });
    expect(Object.keys(got.documents.body.documents[0]).sort()).toEqual(
      ['canEdit', 'description', 'fileSize', 'filename', 'hidden', 'id', 'linkedBy', 'mimeType', 'name', 'originalName', 'shared', 'shownAt', 'uploadedBy']);
    expect(Object.keys(got.gallery.body)).toEqual(['pictures']);
    expect(Object.keys(got.gallery.body.pictures[0]).sort()).toEqual(['assetId', 'id', 'name', 'shownAt', 'thumbnailUrl', 'url']);
    expect(got.notes.body.folders).toEqual([]);
    expect(Object.keys(got.notes.body.notes[0]).sort()).toEqual(['fromGm', 'id', 'kind', 'shared', 'shownAt', 'title', 'updatedAt']);
    expect(Object.keys(got.note.body.note).sort()).toEqual(['campaignId', 'content', 'fromGm', 'id', 'kind', 'shared', 'shownAt', 'title', 'updatedAt']);
  });

  it('moving all three, ordering the folders and renaming one: the GM is told, a member hears and reads nothing new', async () => {
    // The campaign's own reads are apart: their `updatedAt` and the order of the members follow any change the GM saves.
    const ofTheThree = async (who: Member) => { const { campaign: _campaign, campaigns: _campaigns, ...rest } = await reads(who); return rest; };
    const before = Object.fromEntries(await Promise.all(MEMBERS.map(async (who) => [who, await ofTheThree(who)])));
    const told = await heardOf(async () => {
      await send('patch', `/documents/${documentId}`, { folder: MOVED });
      await send('patch', `/gallery/${pictureId}`, { folder: MOVED });
      await send('put', `/notes/${noteId}`, { folder: MOVED });
      await send('put', '/gallery/folders', { folders: [MOVED, FIRST] });
      await send('put', '/notes/folders', { folders: [MOVED, FIRST] });
      await send('patch', '/gallery/folders/rename', { from: MOVED, to: RENAMED });
    });
    expect(told).toEqual({
      gm: [['documents.changed', { campaignId }], ...Array.from({ length: 3 }, () => ['gallery.changed', { campaignId }])],
      alice: [], bob: [], carl: [], spec: [],
    });
    expect((await reads('gm')).gallery.body.pictures[0].folder).toBe(RENAMED);
    for (const who of MEMBERS) expect(await ofTheThree(who)).toEqual(before[who]);
  });

  it('hidden and shown again: each member is told, and nothing they are sent names a folder', async () => {
    const hidden = await heardOf(show(false));
    for (const who of MEMBERS) {
      const got = await reads(who);
      expect([got.note, got.document, got.pictureFacts].map(({ status }) => status)).toEqual([404, 404, 404]);
      expect([got.documents.body.documents, got.gallery.body.pictures, got.notes.body.notes]).toEqual([[], [], []]);
      // The last is the lore note's.
      expect(hidden[who]).toEqual([['documents.changed', { campaignId }], ['gallery.changed', { campaignId }], ['documents.changed', { campaignId }]]);
      expect(JSON.stringify(got)).not.toMatch(NAMES);
    }
    const shown = await heardOf(show(true));
    for (const who of MEMBERS) {
      const got = await reads(who);
      expect(shown[who]).toEqual([
        ['documents.changed', { campaignId }], ['gallery.changed', { campaignId }], ['gallery.shown', { campaignId, picture: got.gallery.body.pictures[0] }],
        ['documents.changed', { campaignId }],
      ]);
      expect(got.note.body.note).toMatchObject({ title: 'The harbour', fromGm: true });
      expect(JSON.stringify([got, shown[who]])).not.toMatch(NAMES);
    }
  });

  it('shared lore comes newest first whatever its folder, after a member\'s own notes in their own folders', async () => {
    // Filed so that folder order, name order and the order of sharing all differ.
    const at = async (id: string, day: number) => { await prisma.personalNote.update({ where: { id }, data: { sharedAt: new Date(Date.UTC(2099, 0, day)) } }); return id; };
    const oldest = await at(await newNote('gm', { title: 'C', kind: 'lore', shared: true, folder: FIRST }), 1);
    const newest = await at(await newNote('gm', { title: 'B', kind: 'lore', shared: true, folder: MOVED }), 3);
    const middle = await at(await newNote('gm', { title: 'A', kind: 'lore', shared: true, folder: FIRST }), 2);
    const filed = await newNote('alice', { title: 'Mine, filed', folder: ALICES });
    const loose = await newNote('alice', { title: 'Mine, loose' });
    const list = async (who: Who) => (await agents[who].get(`${base()}/notes`)).body as { notes: Array<{ id: string; folder?: string | null }>; folders: string[] };
    for (const folders of [[FIRST, MOVED], [MOVED, FIRST]]) {
      await send('put', '/notes/folders', { folders });
      expect((await list('gm')).folders).toEqual(folders);
      const lore = [newest, middle, oldest, noteId];
      for (const who of MEMBERS) {
        const got = await list(who);
        expect(got.notes.map((n) => n.id)).toEqual(who === 'alice' ? [loose, filed, ...lore] : lore);
        expect(got.folders).toEqual(who === 'alice' ? [ALICES] : []);
        expect(JSON.stringify(got)).not.toMatch(NAMES);
      }
    }
    expect((await list('alice')).notes[1]).toMatchObject({ folder: ALICES, fromGm: false });
  });
});

/** Personal notes are their author's alone, the GM included; shared lore is read in the app and is in nobody else's download. */
describe('the notes each may download', () => {
  const PRIVATE = { gm: `Sunken vault ${runId}`, alice: `Alice's doubt ${runId}`, bob: `Bob's debt ${runId}` } as Record<Who, string>;
  const LORE = `Ember throne ${runId}`;
  const url = () => `/api/campaigns/${campaignId}/notes/download`;
  const agents = {} as Record<Who, ReturnType<typeof request.agent>>;

  beforeAll(async () => {
    for (const who of WHO) {
      agents[who] = request.agent(app);
      expect((await agents[who].post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
      if (PRIVATE[who]) await prisma.personalNote.create({ data: { campaignId, userId: ids[who], title: 'Mine', content: PRIVATE[who] } });
    }
    await prisma.personalNote.create({ data: { campaignId, userId: ids.gm, title: 'Lore', kind: 'lore', content: LORE } });
  });
  afterAll(async () => { await prisma.personalNote.deleteMany({ where: { campaignId } }); });

  it('are the GM\'s lore in the campaign\'s download, so its absence below is meaningful', async () => {
    const got = await agents.gm.get(`${url()}/campaign`);
    expect(got.text).toContain(LORE);
    for (const text of Object.values(PRIVATE)) expect(got.text).not.toContain(text);
  });

  it.each(WHO)('%s downloads their own and nobody else\'s', async (who) => {
    const got = await agents[who].get(url());
    expect(got.status).toBe(200);
    for (const [author, text] of Object.entries(PRIVATE)) expect({ author, has: got.text.includes(text) }).toEqual({ author, has: author === who });
    expect(got.text.includes(LORE)).toBe(who === 'gm');
  });

  it.each(MEMBERS)('%s is refused the campaign\'s', async (who) => {
    const got = await agents[who].get(`${url()}/campaign`);
    expect(got.status).toBe(403);
    expect(got.text).not.toContain(LORE);
  });
});

/** A random table and its roll are the DM's (routes/campaignTables.ts); a shared roll is a chat message of its results. */
describe('the tags of the DM\'s asset', () => {
  // The names of an imported ZIP's folders are stored as tags.
  const TAG = `Betrayers ${runId}`;
  const agents = {} as Record<Who, ReturnType<typeof request.agent>>;
  let assetId: string;

  /** The asset in the campaign's list, alone, and what a search for its tag answers. */
  const reads = async (who: Who) => {
    const list = await agents[who].get('/api/assets').query({ campaignId });
    const search = await agents[who].get('/api/assets').query({ campaignId, search: TAG });
    const alone = await agents[who].get(`/api/assets/${assetId}`);
    return { listed: (list.body.assets as Array<{ id: string; tags: string[] }>).find((a) => a.id === assetId), alone: alone.body.asset as { tags: string[] } | undefined, found: search.body.pagination.total as number };
  };

  beforeAll(async () => {
    for (const who of WHO) {
      agents[who] = request.agent(app);
      expect((await agents[who].post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
    }
    assetId = (await prisma.asset.create({ data: {
      type: 'TOKEN', scope: 'CAMPAIGN', campaignId, uploadedById: ids.gm, filename: 'baker.png', originalName: 'baker.png',
      mimeType: 'image/png', fileSize: 1, filePath: '/nonexistent/baker.png', name: 'Baker', tags: [TAG],
    } })).id;
  });
  afterAll(async () => { await prisma.asset.deleteMany({ where: { id: assetId } }); });

  it('are in what the GM reads, so their absence below is meaningful', async () => {
    expect(await reads('gm')).toMatchObject({ listed: { tags: [TAG] }, alone: { tags: [TAG] }, found: 1 });
  });

  it.each(MEMBERS)('%s is not told of the asset in the list nor alone, and does not find it by them', async (who) => {
    const got = await reads(who);
    expect(got).toMatchObject({ listed: undefined, alone: undefined, found: 0 });
    expect(JSON.stringify(got)).not.toContain(TAG);
  });
});

describe('the titles of the DM\'s music', () => {
  const NAMES = { on: `Lich wakes ${runId}`, next: `Traitor's theme ${runId}`, queued: `Dragon lands ${runId}`, video: `Siege begins ${runId}`, list: `Betrayal ${runId}` };
  const SECRETS = new RegExp(Object.values(NAMES).join('|'));
  const ALICES = `Lute of Alice ${runId}`;
  const VIDEO = 'abcdefghijk';
  const was = process.env.YOUTUBE_ENABLED;
  const agents = {} as Record<Who, ReturnType<typeof request.agent>>;
  const files = {} as Record<'on' | 'next' | 'queued' | 'alices', string>;
  let folder: string, playlistId: string, before: Prisma.JsonValue;

  const track = async (name: string, owner: string, scope: 'CAMPAIGN' | 'USER') => {
    const filePath = path.join(folder, `${randomUUID()}.mp3`);
    fs.writeFileSync(filePath, Buffer.concat([Buffer.from('ID3\x04\x00\x00\x00\x00\x00\x00'), Buffer.alloc(64)]));
    return (await prisma.asset.create({ data: {
      type: 'AUDIO', scope, campaignId: scope === 'CAMPAIGN' ? campaignId : null, uploadedById: owner, filename: path.basename(filePath), originalName: `${name}.mp3`,
      mimeType: 'audio/mpeg', fileSize: 74, filePath, name, description: `${name}, by nobody`, tags: [name],
    } })).id;
  };
  /** Send a control as `who` and wait until every socket has the state it stored. */
  const act = async (who: Who, event: string, payload: object) => {
    const from = Object.fromEntries(WHO.map((w) => [w, of(w, 'atmosphere.state').length])) as Record<Who, number>;
    sockets[who].emit(event, payload);
    await until(() => WHO.every((w) => of(w, 'atmosphere.state').length > from[w]), `${event} on every socket`);
  };
  const last = (who: Who) => (of(who, 'atmosphere.state').at(-1) as { state: Record<string, unknown> }).state;

  /** All that REST answers of the music: the campaign, the lists, a search, each file's facts, headers and download name. */
  const reads = async (who: Who) => {
    const urls = [
      `/api/campaigns/${campaignId}`, '/api/campaigns', '/api/assets?type=AUDIO', `/api/assets?campaignId=${campaignId}`,
      `/api/assets?search=${encodeURIComponent(NAMES.on)}`,
      ...[files.on, files.next, files.queued].flatMap((id) => [`/api/assets/${id}`, `/api/assets/audio/${id}`, `/api/assets/${id}/download`]),
      `/api/campaigns/${campaignId}/playlists`, `/api/campaigns/${campaignId}/moods`, `/api/campaigns/${campaignId}/atmosphere/queue`,
    ];
    return Promise.all(urls.map(async (url) => {
      const res = await agents[who].get(url);
      // A search repeats nothing of itself, so every name found below was the server's to give.
      return { url: url.split('?')[0], status: res.status, headers: res.headers, body: Buffer.isBuffer(res.body) ? null : res.body };
    }));
  };

  beforeAll(async () => {
    process.env.YOUTUBE_ENABLED = 'true';
    folder = fs.mkdtempSync(path.join(os.tmpdir(), 'mw-titles-'));
    before = (await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId } })).vibeSettings;
    for (const who of WHO) {
      agents[who] = request.agent(app);
      expect((await agents[who].post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
    }
    files.on = await track(NAMES.on, ids.gm, 'CAMPAIGN');
    files.next = await track(NAMES.next, ids.gm, 'CAMPAIGN');
    files.queued = await track(NAMES.queued, ids.gm, 'USER');
    files.alices = await track(ALICES, ids.alice, 'USER');
    playlistId = (await prisma.atmospherePlaylist.create({
      data: { campaignId, name: NAMES.list, tracks: { create: [files.on, files.next].map((assetId, position) => ({ assetId, position })) } },
    })).id;
    await barrier();
    for (const who of WHO) heard[who] = [];
    await act('gm', 'atmosphere.queue', { action: 'players', value: true });
    await act('gm', 'atmosphere.control', { action: 'play', playlistId });
  });
  afterAll(async () => {
    await act('gm', 'atmosphere.control', { action: 'stop' });
    await prisma.campaign.update({ where: { id: campaignId }, data: { vibeSettings: before ?? {} } });
    await prisma.atmospherePlaylist.deleteMany({ where: { id: playlistId } });
    await prisma.asset.deleteMany({ where: { id: { in: Object.values(files) } } });
    fs.rmSync(folder, { recursive: true, force: true });
    if (was === undefined) delete process.env.YOUTUBE_ENABLED; else process.env.YOUTUBE_ENABLED = was;
  });

  it('are in no answer to a member while the playlist plays, and in the DM\'s', async () => {
    const dm = JSON.stringify(await reads('gm'));
    for (const name of Object.values(NAMES).filter((n) => n !== NAMES.video)) expect(dm).toContain(name);
    for (const who of MEMBERS) {
      const got = await reads(who);
      expect({ who, named: got.filter((r) => SECRETS.test(decodeURIComponent(JSON.stringify(r)))).map((r) => r.url) }).toEqual({ who, named: [] });
      // The track and the next still load, under a name that says nothing; their details are not there.
      const at = (url: string) => got.find((r) => r.url === url)!;
      for (const id of [files.on, files.next]) {
        expect({ who, audio: at(`/api/assets/audio/${id}`).status }).toEqual({ who, audio: 200 });
        expect(at(`/api/assets/${id}/download`).headers['content-disposition']).toBe('attachment; filename=audio.mp3');
      }
      for (const id of [files.on, files.next, files.queued]) expect({ who, status: at(`/api/assets/${id}`).status }).toEqual({ who, status: 404 });
    }
  });

  it('are in no answer to a member who tries to delete the track, nor are the places it is used in', async () => {
    for (const who of MEMBERS) {
      const res = await agents[who].delete(`/api/assets/${files.on}`);
      expect({ who, status: res.status, usage: res.body.usage }).toEqual({ who, status: 403, usage: undefined });
      expect(SECRETS.test(JSON.stringify(res.body))).toBe(false);
    }
    expect((await agents.gm.delete(`/api/assets/${files.on}`)).body.usage).toEqual([expect.objectContaining({ kind: 'campaignSetting' })]);
  });

  it('reach no member\'s socket through a queue, a one-shot, a video, a save of the times of day or a page that loads', async () => {
    await act('gm', 'atmosphere.queue', { action: 'add', assetId: files.queued });
    await act('gm', 'atmosphere.queue', { action: 'add', videoId: VIDEO, title: NAMES.video });
    await act('alice', 'atmosphere.queue', { action: 'add', assetId: files.alices });
    expect((await agents.gm.put(`/api/campaigns/${campaignId}/vibe`).send({ vibeSettings: { enabled: true, periods: [{ name: 'Day', hue: '#ffffff', filter: 'none', audio: null }] } })).status).toBe(200);
    for (const who of WHO) sockets[who].emit('atmosphere.state.request');
    await barrier();
    for (const who of MEMBERS) {
      // What the DM queued is there as an item of the DM's; what Alice added is read by all.
      expect(last(who)).toMatchObject({ title: null, playlistName: null, queue: [{ title: null, videoId: null, addedBy: ids.gm }, { title: null, videoId: null }, { title: ALICES, addedBy: ids.alice }] });
    }
    expect(last('gm')).toMatchObject({ title: NAMES.on, playlistName: NAMES.list, queue: [{ title: NAMES.queued }, { title: NAMES.video, videoId: VIDEO }, { title: ALICES }] });
    await act('gm', 'atmosphere.audio.set', { assetId: files.queued });
    await act('gm', 'atmosphere.control', { action: 'youtube', videoId: VIDEO, title: NAMES.video });
    await barrier();
    for (const who of MEMBERS) {
      expect({ who, events: heard[who].filter(([, p]) => SECRETS.test(JSON.stringify(p) ?? '')).map(([e]) => e) }).toEqual({ who, events: [] });
      expect(last(who)).toMatchObject({ source: 'youtube', videoId: VIDEO, title: null, resume: { playlistId, playlistName: null } });
      expect((await reads(who)).filter((r) => SECRETS.test(decodeURIComponent(JSON.stringify(r)))).map((r) => r.url)).toEqual([]);
    }
    expect(heard.alice.filter(([e]) => e === 'vibe.settings.updated')).toHaveLength(1);
    expect(SECRETS.test(JSON.stringify(heard.gm))).toBe(true);
  });

  it('are everybody\'s once the DM shows them, and the DM\'s alone again once not', async () => {
    await act('gm', 'atmosphere.audio.set', { assetId: files.queued });
    await act('gm', 'atmosphere.queue', { action: 'titles', value: true });
    for (const who of WHO) {
      expect(last(who)).toMatchObject({ title: NAMES.queued, resume: { playlistName: NAMES.list } });
      expect(JSON.stringify((await agents[who].get(`/api/campaigns/${campaignId}`)).body)).toContain(NAMES.queued);
    }
    // The campaign's own sounds stay out of a member's library, whatever the switch says.
    for (const who of MEMBERS) expect(JSON.stringify((await agents[who].get('/api/assets?type=AUDIO')).body)).not.toMatch(SECRETS);
    await act('gm', 'atmosphere.queue', { action: 'titles', value: false });
    expect(last('gm')).toMatchObject({ title: NAMES.queued });
    for (const who of MEMBERS) {
      expect(SECRETS.test(JSON.stringify(last(who)))).toBe(false);
      expect((await reads(who)).filter((r) => SECRETS.test(decodeURIComponent(JSON.stringify(r)))).map((r) => r.url)).toEqual([]);
    }
  });
});

describe('a roll on the DM\'s random table', () => {
  const TABLE = `Wolf table ${runId}`;
  const RESULT = `A wolf howls ${runId}`;
  const SECRETS = new RegExp([TABLE, RESULT].join('|'));
  const agents = {} as Record<Who, ReturnType<typeof request.agent>>;
  const tables = () => `/api/campaigns/${campaignId}/tables`;
  let tableId: string;

  const roll = async (share: boolean) => {
    await barrier();
    for (const who of WHO) heard[who] = [];
    const res = await agents.gm.post(`${tables()}/${tableId}/roll`).send({ share });
    await barrier();
    return { res, told: Object.fromEntries(WHO.map((who) => [who, heard[who].filter(([event]) => !/dice\.roll/.test(event))])) as Record<Who, Array<[string, unknown]>> };
  };
  const loads = async (who: Who) => JSON.stringify(await Promise.all(['', '/log?limit=100', '/messages?limit=100'].map(async (rest) => (await agents[who].get(`/api/campaigns/${campaignId}${rest}`).expect(200)).body as unknown)));

  beforeAll(async () => {
    for (const who of WHO) {
      agents[who] = request.agent(app);
      expect((await agents[who].post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
    }
    const made = await agents.gm.post(tables()).send({ name: TABLE, die: 'd6', rows: [{ from: 1, to: 6, text: RESULT }] });
    expect(made.status).toBe(201);
    tableId = made.body.table.id;
  });
  afterAll(async () => {
    await prisma.campaignTable.deleteMany({ where: { campaignId } });
    await prisma.message.deleteMany({ where: { campaignId, content: RESULT } });
  });

  it.each(MEMBERS)('%s is refused the tables and the roll', async (who) => {
    for (const res of [await agents[who].get(tables()), await agents[who].post(`${tables()}/${tableId}/roll`).send({ share: true })]) {
      expect(res.status).toBe(403);
      expect(JSON.stringify(res.body)).not.toMatch(SECRETS);
    }
  });

  it('kept secret, is sent to nobody and is in no read', async () => {
    const { res, told } = await roll(false);
    expect(JSON.stringify(res.body)).toContain(RESULT);
    expect(told).toEqual({ gm: [], alice: [], bob: [], carl: [], spec: [] });
    for (const who of WHO) expect(await loads(who)).not.toMatch(SECRETS);
  });

  it('shared, tells every member the result and never the table\'s name', async () => {
    const { res, told } = await roll(true);
    expect(res.body.shared).toBe(true);
    for (const who of WHO) {
      expect(told[who]).toEqual([['chat.message', expect.objectContaining({ type: 'GM', content: RESULT })]]);
      expect(JSON.stringify(told[who])).not.toContain(TABLE);
      expect(JSON.stringify(told[who])).not.toContain(tableId);
    }
    for (const who of MEMBERS) {
      const all = await loads(who);
      expect(all).toContain(RESULT);
      expect(all).not.toContain(TABLE);
    }
  });
});

/**
 * A library table rolled by the DM and what it gave put on a player's and an NPC's sheet (services/libraryTables.ts,
 * loot.ts): no member is sent a table, a roll or a creature of it, only the changed sheets each of them reads.
 */
describe('a library table, its roll and the gift of it', () => {
  const SOURCE = `custom:sweep-${runId}`;
  const TABLE = `Hoard table ${runId}`;
  const TEXT = `Chest of ${runId}`;
  const GEM = `Blue stone ${runId}`;
  const SECRETS = new RegExp([SOURCE, TABLE, TEXT, `Beast of ${runId}`].join('|'));
  const live = {} as Record<Who, Array<[string, unknown]>>;
  const refused = {} as Record<Member, Array<{ status: number; body: unknown }>>;
  const before = new Map<string, Prisma.JsonValue>();
  let rolled: Record<string, unknown>;

  beforeAll(async () => {
    const agents = {} as Record<Who, ReturnType<typeof request.agent>>;
    for (const who of WHO) {
      agents[who] = request.agent(app);
      expect((await agents[who].post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
    }
    for (const id of [wizardId, npcId]) before.set(id, (await prisma.character.findUniqueOrThrow({ where: { id } })).data);
    await prisma.libraryTable.create({ data: { source: SOURCE, key: 'hoard', name: TABLE, die: 'd10', rows: [{ from: 1, to: 10, text: TEXT, gives: { coins: [{ dice: 10, coin: 'gp' }], items: [{ name: GEM, value: 10 }], creatures: [{ name: `Beast of ${runId}` }] } }] } });
    const url = (rest: string) => `/api/campaigns/${campaignId}${rest}`;
    const table = `/library-tables/${encodeURIComponent(SOURCE)}/hoard`;
    await barrier();
    for (const who of WHO) heard[who] = [];
    expect((await agents.gm.get(url('/library-tables'))).status).toBe(200);
    const res = await agents.gm.post(url(`${table}/roll`)).send({});
    expect(res.status).toBe(200);
    rolled = res.body;
    const gives = [wizardId, npcId].map((characterId) => ({ characterId, coins: { gp: 10 }, items: [{ name: GEM, value: 10 }] }));
    expect((await agents.gm.post(url('/loot/give')).send({ requestId: `gift-${runId}`, gives })).status).toBe(200);
    for (const who of MEMBERS) {
      refused[who] = [
        await agents[who].get(url('/library-tables')), await agents[who].get(url(table)), await agents[who].post(url(`${table}/roll`)).send({ share: true }),
        await agents[who].post(url(`${table}/copy`)).send({}), await agents[who].post(url('/loot/give')).send({ requestId: 'theirs', gives }),
      ];
    }
    await barrier();
    for (const who of WHO) live[who] = [...heard[who]];
  });
  afterAll(async () => {
    for (const [id, data] of before) await prisma.character.update({ where: { id }, data: { data: toJson(data) } });
    await prisma.libraryTable.deleteMany({ where: { source: SOURCE } });
  });

  it('answers the DM with all of it, so its absence below is meaningful', () => {
    expect(rolled).toMatchObject({ steps: [{ tableName: TABLE, result: TEXT }], coins: { gp: 10 }, items: [{ name: GEM }], creatures: [{ name: `Beast of ${runId}` }] });
    expect(live.gm.filter(([e]) => e === 'character.updated')).toHaveLength(2);
  });

  it.each(MEMBERS)('%s is refused each route, and is sent the PC\'s sheet alone', (who) => {
    expect(refused[who].map((r) => r.status)).toEqual([403, 403, 403, 403, 403]);
    const text = JSON.stringify([live[who], refused[who].map((r) => r.body)]);
    expect(text).not.toMatch(SECRETS);
    expect(text).not.toContain(npcId);
    // The order goes out again after any change of a combatant's sheet.
    const events = live[who].filter(([e]) => e !== 'dice.rolled' && e !== 'initiative.state');
    expect(events.map(([e, p]) => [e, (p as { characterId: string }).characterId])).toEqual([['character.updated', wizardId]]);
  });
});

/**
 * The short lines a book's class, subclass, species and feat bring (`shorts`, services/shortLine.ts) go with their texts: the DM's
 * alone, until the campaign lets its players read imported texts.
 */
describe('the short line of an imported feature', () => {
  const SOURCE = `custom:short-${runId}`;
  const NAME = `Shortbook ${runId}`;
  const LINE = `Glows for ${runId}.`;
  const agents = {} as Record<Who, ReturnType<typeof request.agent>>;
  let urls: string[];

  beforeAll(async () => {
    for (const who of WHO) {
      agents[who] = request.agent(app);
      expect((await agents[who].post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
    }
    const row = { name: NAME, source: SOURCE, shorts: { Glow: LINE } };
    const progression = { features: [{ level: 3, name: 'Glow' }], levels: [] };
    const cls = await prisma.classTemplate.create({ data: { ...row, progression } });
    await prisma.subclassTemplate.create({ data: { ...row, className: NAME, progression } });
    await prisma.speciesTemplate.create({ data: { ...row, data: { traits: ['Glow'] } } });
    await prisma.backgroundTemplate.create({ data: { ...row, data: { feature: 'Glow' } } });
    await prisma.featTemplate.create({ data: { ...row, data: {} } });
    await prisma.librarySource.create({ data: { tag: SOURCE, edition: '2014' } });
    urls = [`/api/campaigns/${campaignId}/classes`, `/api/campaigns/${campaignId}/classes/${cls.id}`, `/api/campaigns/${campaignId}/character-options?all=1`, '/api/character-options?all=1'];
  });
  afterAll(async () => {
    const where = { where: { source: SOURCE } };
    await prisma.campaign.update({ where: { id: campaignId }, data: { playersReadImportedTexts: false } });
    await Promise.all([prisma.classTemplate.deleteMany(where), prisma.subclassTemplate.deleteMany(where), prisma.speciesTemplate.deleteMany(where),
      prisma.backgroundTemplate.deleteMany(where), prisma.featTemplate.deleteMany(where), prisma.librarySource.deleteMany({ where: { tag: SOURCE } })]);
  });
  const read = async (who: Who) => {
    const all = await Promise.all(urls.map((url) => agents[who].get(url)));
    expect(all.map((r) => r.status)).toEqual([200, 200, 200, 200]);
    return JSON.stringify(all.map((r) => r.body));
  };
  const lines = (text: string) => text.split(LINE).length - 1;

  it('reaches the DM for the class, its subclass, the species, the background and the feat', async () => {
    expect(lines(await read('gm'))).toBe(5);
  });

  it.each(MEMBERS)('%s is sent the entries without it', async (who) => {
    const text = await read(who);
    expect(text).toContain(NAME);
    expect(lines(text)).toBe(0);
  });

  it('reaches the players with the texts once the campaign shows them', async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { playersReadImportedTexts: true } });
    for (const who of MEMBERS) expect(lines(await read(who))).toBe(5);
  });
});

/**
 * A condition of the scene the DM keeps to themselves (utils/sceneConditions.ts), then shows: hidden, no member is sent an event,
 * the entry or the word that there is one, and Alice's Perception against a creature rolls as without it.
 */
describe('a condition of the scene, hidden and then shown', () => {
  const LABEL = 'Ashfall-Probe';
  const entry = (shown: boolean) => ({ id: 'probe', label: LABEL, shown, effects: ['rangedDisadvantage', 'sightPerceptionDisadvantage'] });
  const got = {} as Record<'hidden' | 'shown', Record<Who, Array<[string, unknown]>>>;
  const maps = {} as Record<'hidden' | 'shown', Record<Who, unknown>>;
  const checks = {} as Record<'hidden' | 'shown', Reply & { mode?: string; reasons?: unknown[] }>;

  beforeAll(async () => {
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()), lightingEnabled: false, wallSegments: toJson([]) } });
    const agents = {} as Record<Who, ReturnType<typeof request.agent>>;
    for (const who of WHO) {
      agents[who] = request.agent(app);
      expect((await agents[who].post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
    }
    const url = `/api/campaigns/${campaignId}/maps/${mapId}`;
    for (const at of ['hidden', 'shown'] as const) {
      await barrier();
      for (const who of WHO) heard[who] = [];
      expect((await agents.gm.put(url).send({ sceneConditions: [entry(at === 'shown')] })).status).toBe(200);
      await barrier();
      got[at] = Object.fromEntries(WHO.map((who) => [who, [...heard[who]]])) as Record<Who, Array<[string, unknown]>>;
      maps[at] = Object.fromEntries(await Promise.all(WHO.map(async (who) => [who, (await agents[who].get(url).expect(200)).body]))) as Record<Who, unknown>;
      checks[at] = await ask('alice', 'check.roll', { tokenId: 'pc', skill: 'perception', targetTokenId: 'orc' });
      // The map as the socket sends it.
      await broadcastMapData(getSocketInstance(), campaignId, await prisma.map.findUniqueOrThrow({ where: { id: mapId } }));
      await barrier();
      for (const who of WHO) got[at][who] = [...got[at][who], ...heard[who].slice(got[at][who].length)];
    }
  });
  afterAll(async () => {
    await prisma.map.update({ where: { id: mapId }, data: { sceneConditions: toJson([]) } });
  });
  const scenes = (list: Array<[string, unknown]>) => list.filter(([e]) => e === 'map.changed').map(([, p]) => (p as { mapData: { sceneConditions: unknown } }).mapData.sceneConditions);

  it('reaches the GM whole, so its absence below is meaningful', () => {
    expect(scenes(got.hidden.gm)).toEqual([[entry(false)]]);
    expect(JSON.stringify(maps.hidden.gm)).toContain(LABEL);
  });

  it.each(MEMBERS)('%s is sent nothing of it while it is hidden', (who) => {
    // The one map is the copy asked for: the DM's save sent none.
    expect(scenes(got.hidden[who])).toEqual([[]]);
    expect(JSON.stringify([got.hidden[who], maps.hidden[who]])).not.toMatch(/Ashfall-Probe|"shown"/);
  });

  it.each(MEMBERS)('%s is sent the entry once it is shown, without the word that it can be hidden', (who) => {
    const { shown: _shown, ...sent } = entry(true);
    expect(scenes(got.shown[who])).toEqual([[sent], [sent]]);
    expect(JSON.stringify([got.shown[who], maps.shown[who]])).not.toContain('"shown"');
  });

  it('changes Alice\'s check only once it is shown', () => {
    expect(checks.hidden).toMatchObject({ ok: true, mode: 'normal', reasons: [] });
    expect(checks.shown).toMatchObject({ ok: true, mode: 'disadvantage', reasons: [{ label: LABEL, effect: 'dis' }] });
  });
});

/**
 * The boxes no weather falls inside (services/sceneWeather.ts), behind a wall the party stands in front of: one reaches past it, one
 * lies wholly behind. Alice and Bob are sent the part before the wall as plain ground, and nothing at all when only what lies behind
 * it changes: neither an id, a count nor the edge a box has in the dark.
 */
describe('the sheltered areas of a scene, one out of sight', () => {
  const SKY = { kind: 'rain', wind: 0.5, direction: 180, density: 0.5 };
  const ACROSS = { id: `across-${runId}`, x: 200, y: 50, width: 275, height: 50 };
  const BEHIND = { id: `behind-${runId}`, x: 411, y: 311, width: 77, height: 77 };
  const got = {} as Record<'drawn' | 'moved', Record<Who, Array<[string, unknown]>>>;
  const maps = {} as Record<Who, unknown>;
  const answers = {} as Record<Who, unknown>;

  let before: Prisma.MapUpdateInput;

  beforeAll(async () => {
    const was = await prisma.map.findUniqueOrThrow({ where: { id: mapId } });
    before = {
      tokens: toJson(was.tokens), lightingEnabled: was.lightingEnabled, globalIllumination: was.globalIllumination, fogEnabled: was.fogEnabled,
      explorationEnabled: was.explorationEnabled, wallSegments: toJson(was.wallSegments), shelteredAreas: toJson([]), weather: toJson({ ...SKY, kind: 'none' }),
    };
    await prisma.map.update({ where: { id: mapId }, data: {
      tokens: toJson(tokens()), lightingEnabled: true, globalIllumination: true, fogEnabled: false, explorationEnabled: false,
      wallSegments: toJson([{ id: 'wall', x1: 300, y1: 0, x2: 300, y2: 600, type: 'wall' }]),
    } });
    const agents = {} as Record<Who, ReturnType<typeof request.agent>>;
    for (const who of WHO) {
      agents[who] = request.agent(app);
      expect((await agents[who].post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
    }
    const url = `/api/campaigns/${campaignId}/maps/${mapId}`;
    /** Every one of these was told of the weather, and whatever went out with it has arrived. */
    const told = async (whom: readonly Who[], what: string) => {
      await until(() => whom.every((who) => of(who, 'weather:state').length > 0), `the weather ${what}`, () => whom.filter((who) => of(who, 'weather:state').length === 0));
      // A send still to come would be a leak too.
      await backgroundWork.finished();
      await barrier();
    };
    for (const who of WHO) heard[who] = [];
    // As their pages do once the map is open.
    for (const who of WHO) sockets[who].emit('weather:request', { mapId });
    await told(WHO, 'each asked for');
    for (const at of ['drawn', 'moved'] as const) {
      for (const who of WHO) heard[who] = [];
      expect((await agents.gm.put(url).send({ weather: SKY, shelteredAreas: at === 'drawn' ? [ACROSS, BEHIND] : [ACROSS, { ...BEHIND, x: 430 }, { ...BEHIND, id: 'third', y: 200 }] })).status).toBe(200);
      // All are told in one go, so once the DM has it, a member who was sent nothing was sent nothing.
      await told(at === 'drawn' ? WHO : ['gm'], at);
      got[at] = Object.fromEntries(WHO.map((who) => [who, [...heard[who]]])) as Record<Who, Array<[string, unknown]>>;
    }
    for (const who of WHO) {
      maps[who] = (await agents[who].get(url).expect(200)).body;
      const answer = new Promise((resolve) => sockets[who].once('weather:state', resolve));
      sockets[who].emit('weather:request', { mapId });
      answers[who] = await answer;
    }
  });
  afterAll(async () => {
    await prisma.map.update({ where: { id: mapId }, data: before });
  });
  const sent = (list: Array<[string, unknown]>) => list.filter(([e]) => e === 'weather:state').map(([, p]) => p as { weather: unknown; sheltered: unknown[] });

  it('reach the GM whole, each change, so their absence below is meaningful', () => {
    expect(sent(got.drawn.gm)).toEqual([{ mapId, weather: SKY, sheltered: [ACROSS, BEHIND] }]);
    expect(sent(got.moved.gm)).toHaveLength(1);
    expect(JSON.stringify(maps.gm)).toContain(BEHIND.id);
  });

  it.each(['alice', 'bob'] as const)('%s is sent the ground before the wall, and nothing when only what is behind it changes', (who) => {
    const ground = { mapId, weather: SKY, sheltered: [{ x: 200, y: 50, width: 100, height: 50 }] };
    expect(sent(got.drawn[who])).toEqual([ground]);
    expect(sent(got.moved[who])).toEqual([]);
    expect(answers[who]).toEqual(ground);
  });

  it.each(MEMBERS)('%s is sent no id and no part behind the wall', (who) => {
    const text = JSON.stringify([got.drawn[who], got.moved[who], maps[who], answers[who]]);
    expect(text).not.toMatch(/across-|behind-|"third"|[^\w.-](411|430|311|275|77)[^\w.-]/);
    expect((maps[who] as { map: { shelteredAreas: unknown; weather: unknown } }).map).toMatchObject({ shelteredAreas: [], weather: SKY });
    for (const { sheltered } of [...sent(got.drawn[who]), answers[who] as { sheltered: unknown[] }]) {
      for (const box of sheltered as Array<{ x: number; width: number }>) expect(box.x + box.width).toBeLessThanOrEqual(300);
    }
  });
});

/**
 * A companion's hit points may carry `owed`, what a lowered maximum has no room for (utils/companionGrowth.ts). It is part of the
 * hit points: who is not sent those is sent nothing of it, also once damage or healing keeps it (applyHitPointChange).
 */
describe('what a companion still owes of its hit points', () => {
  const OWED = { mine: 1717, beast: 2929, open: 4141 };
  const got = {} as Record<Who, string>;
  let stored: Array<{ id: string; hp: unknown }> = [];
  let before: { tokens: unknown; lightingEnabled: boolean; wallSegments: unknown };
  let fight: ReturnType<typeof getState>;

  beforeAll(async () => {
    before = await prisma.map.findUniqueOrThrow({ where: { id: mapId }, select: { tokens: true, lightingEnabled: true, wallSegments: true } });
    fight = structuredClone(getState(campaignId));
    const companion = (id: keyof typeof OWED, more: Record<string, unknown>) => ({
      ...base, id, name: `Companion ${id}`, position: { x: 1, y: 3 }, type: 'npc', controlledBy: null, showHpBar: false,
      hp: { current: 1, max: 4, temp: 0, owed: { at: 1, lost: OWED[id] } }, ...more,
    });
    const placed = [...tokens(), companion('mine', { controlledBy: ids.alice }), companion('beast', {}), companion('open', { showHpBar: true })];
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(placed), lightingEnabled: false, wallSegments: toJson([]) } });
    const entry = (tokenId: string) => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative: 5, hp: null, type: 'npc' as const, disposition: null, characterId: null });
    clearState(campaignId);
    setState(campaignId, { active: true, round: 1, currentTokenId: 'pc', combatants: Object.keys(OWED).map(entry) });
    const agents = {} as Record<Who, ReturnType<typeof request.agent>>;
    for (const who of WHO) {
      agents[who] = request.agent(app);
      expect((await agents[who].post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
    }
    const url = `/api/campaigns/${campaignId}/maps/${mapId}`;
    await barrier();
    for (const who of WHO) heard[who] = [];
    for (const id of Object.keys(OWED)) expect((await agents.gm.put(`${url}/tokens/${id}`).send({ hpChange: { delta: 1 } })).status).toBe(200);
    await barrier();
    for (const who of WHO) sockets[who].emit('initiative.request_state');
    await until(() => WHO.every((who) => of(who, 'initiative.state').length > 0), 'the initiative on every socket');
    await barrier();
    for (const who of WHO) got[who] = JSON.stringify([heard[who], (await agents[who].get(url).expect(200)).body]);
    stored = (await prisma.map.findUniqueOrThrow({ where: { id: mapId }, select: { tokens: true } })).tokens as typeof stored;
  });
  afterAll(async () => {
    setState(campaignId, fight);
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(before.tokens), lightingEnabled: before.lightingEnabled, wallSegments: toJson(before.wallSegments) } });
  });

  const owedIn = (text: string) => Object.entries(OWED).filter(([, lost]) => text.includes(`"lost":${lost}`)).map(([id]) => id);

  it('stays on the token through the change', () => {
    for (const [id, lost] of Object.entries(OWED)) expect(stored.find((t) => t.id === id)?.hp).toEqual({ current: 2, max: 4, temp: 0, owed: { at: 1, lost } });
  });

  it.each([['gm', ['mine', 'beast', 'open']], ['alice', ['mine', 'open']], ['bob', ['open']], ['carl', ['open']], ['spec', ['open']]] as const)('%s is sent it for %s alone, whose hit points they are sent', (who, expected) => {
    expect(owedIn(got[who])).toEqual(expected);
  });
});

/** An NPC's attitude toward the party, for the conversation DCs: on the token, and the DM's alone. */
describe('a creature\'s attitude', () => {
  const got = {} as Record<Who, string>;
  const refused = {} as Record<Member, number>;

  beforeAll(async () => {
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()), lightingEnabled: false, wallSegments: toJson([]) } });
    const agents = {} as Record<Who, ReturnType<typeof request.agent>>;
    for (const who of WHO) {
      agents[who] = request.agent(app);
      expect((await agents[who].post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
    }
    const url = `/api/campaigns/${campaignId}/maps/${mapId}`;
    const placed = (await prisma.map.findUniqueOrThrow({ where: { id: mapId }, select: { tokens: true } })).tokens as Array<{ id: string; type?: string; visible?: boolean; characterId?: string | null }>;
    const orc = placed.find((t) => t.type === 'npc' && t.visible !== false && !t.characterId)!.id;
    await barrier();
    for (const who of WHO) heard[who] = [];
    for (const who of MEMBERS) refused[who] = (await agents[who].put(`${url}/tokens/${orc}`).send({ attitude: 'friendly' })).status;
    expect((await agents.gm.put(`${url}/tokens/${orc}`).send({ attitude: 'indifferent' })).status).toBe(200);
    await sendMap();
    await barrier();
    for (const who of WHO) got[who] = JSON.stringify([heard[who], (await agents[who].get(url).expect(200)).body]);
  });
  afterAll(async () => {
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()) } });
  });

  it('is on the DM\'s map, so its absence below is meaningful', () => {
    expect(got.gm).toContain('"attitude":"indifferent"');
  });

  it.each(MEMBERS)('%s may not set it and is never sent it', (who) => {
    expect(refused[who]).toBe(403);
    expect(got[who]).not.toContain('attitude');
  });
});

/**
 * Facts of a stat block the DM shares (services/sharedFacts.ts): of the orc its Armor Class and a trait, of the hidden creature the same.
 * The members are sent the orc's two and nothing beside them, over the socket and with the map read by REST; asking or sharing is the DM's alone.
 */
describe('one fact of a stat block, of a creature in sight and of a hidden one', () => {
  const [TRAIT, OTHER, TEXT] = [`Mirrored hide ${runId}`, `Fear of salt ${runId}`, `It melts in brine ${runId}`];
  const got = {} as Record<Who, string>;
  let facts: Record<Who, unknown>;
  let before: unknown;

  beforeAll(async () => {
    before = (await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens;
    const open = { ...block, ac: 47, traits: [{ name: TRAIT, description: TEXT }, { name: OTHER, description: TEXT }] };
    const lurking = { ...block, ac: 48, traits: [{ name: OTHER, description: TEXT }] };
    await prisma.map.update({ where: { id: mapId }, data: { lightingEnabled: false, wallSegments: toJson([]), tokens: toJson(tokens().map((t) => (
      t.id === 'orc' ? { ...t, statBlock: open } : t.id === HIDDEN_TOKEN ? { ...t, characterId: null, statBlock: lurking } : t))) } });
    await barrier();
    for (const who of WHO) heard[who] = [];
    for (const who of MEMBERS) {
      expect(await ask(who, 'token.facts.get', { mapId, tokenId: 'orc' })).toMatchObject({ ok: false });
      expect(await ask(who, 'token.fact.share', { mapId, tokenId: 'orc', fact: { kind: 'ac' }, shared: true })).toMatchObject({ ok: false });
    }
    for (const [tokenId, fact] of [['orc', { kind: 'ac' }], ['orc', { kind: 'trait', name: TRAIT }], [HIDDEN_TOKEN, { kind: 'ac' }], [HIDDEN_TOKEN, { kind: 'trait', name: OTHER, withText: true }]] as const) {
      expect(await ask('gm', 'token.fact.share', { mapId, tokenId, fact, shared: true })).toMatchObject({ ok: true });
    }
    await sendMap();
    await barrier();
    facts = Object.fromEntries(WHO.map((who) => [who, (of(who, 'map.changed').at(-1) as { mapData: { tokens: Array<{ id: string; facts?: unknown }> } }).mapData.tokens.find((t) => t.id === 'orc')?.facts])) as Record<Who, unknown>;
    for (const who of WHO) {
      const agent = request.agent(app);
      expect((await agent.post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
      got[who] = JSON.stringify([heard[who], (await agent.get(`/api/campaigns/${campaignId}/maps/${mapId}`).expect(200)).body]);
    }
  });
  afterAll(async () => {
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(before) } });
  });

  it('the DM is sent all of it, so its absence below is meaningful', () => {
    for (const text of [TRAIT, OTHER, TEXT, '"ac":48', 'sharedFacts']) expect(got.gm).toContain(text);
  });

  it.each(MEMBERS)('%s is sent the two facts in words and nothing beside them', (who) => {
    expect(facts[who]).toEqual([{ kind: 'ac', text: '47' }, { kind: 'trait', text: TRAIT }]);
    // The hidden creature's Armor Class as a fact or a stat block would carry it: a bare 48 is a minute of some time too.
    for (const text of [OTHER, TEXT, '"text":"48"', '"ac":48', HIDDEN_TOKEN, 'sharedFacts', 'statBlock']) expect({ text, found: got[who].includes(text) }).toEqual({ text, found: false });
  });
});

/** Saves of a scene's conditions that come due as time passes (services/sceneSaves.ts): the DM's line alone, of a shown one too. */
describe('saves of the scene that come due', () => {
  const save = { ability: 'con', dc: 27, everyMinutes: 60 };
  const maps = {} as Record<Who, unknown>;
  const live = {} as Record<Who, Array<[string, unknown]>>;

  beforeAll(async () => {
    const list = [{ id: 's', label: 'Drizzle-Probe', shown: true, effects: [], save }, { id: 'h', label: 'Fumes-Probe', shown: false, effects: [], save }];
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()), lightingEnabled: false, wallSegments: toJson([]), sceneConditions: toJson(list) } });
    await barrier();
    for (const who of WHO) heard[who] = [];
    expect(await ask('gm', 'time.pass', { minutes: 130 })).toMatchObject({ ok: true });
    await barrier();
    for (const who of WHO) live[who] = [...heard[who]];
    await broadcastMapData(getSocketInstance(), campaignId, await prisma.map.findUniqueOrThrow({ where: { id: mapId } }));
    await barrier();
    for (const who of WHO) maps[who] = heard[who].filter(([e]) => e === 'map.changed');
  });
  afterAll(async () => {
    await prisma.map.update({ where: { id: mapId }, data: { sceneConditions: toJson([]) } });
  });

  it('are told to the GM, so their absence below is meaningful', () => {
    expect(live.gm.filter(([e]) => e === 'effect.hook').map(([, p]) => (p as { text: string }).text)).toEqual([expect.stringMatching(/^Drizzle-Probe: 2 saves due, DC 27/), expect.stringMatching(/^Fumes-Probe: 2 saves due, DC 27/)]);
    expect(JSON.stringify(maps.gm)).toContain('"passedMinutes":10');
  });

  it.each(MEMBERS)('%s is sent no line, no map as the time passes, and of the save nothing at all', (who) => {
    expect(live[who].map(([e]) => e).filter((e) => e === 'effect.hook' || e.startsWith('map'))).toEqual([]);
    expect(maps[who]).toHaveLength(1);
    expect(JSON.stringify(maps[who])).toContain('Drizzle-Probe');
    expect(JSON.stringify([live[who], maps[who]])).not.toMatch(/Fumes-Probe|"save"|passedMinutes|everyMinutes|DC 27|"dc":27|saves? due/);
  });
});

/** What else passing time does (services/timePassing.ts): the table rolled, a torch burned out and who wakes are the DM's to hear. */
describe('encounter checks and a hidden creature\'s torch as time passes', () => {
  const ENCOUNTER = `Ambush ${runId}`;
  const live = {} as Record<Who, Array<[string, unknown]>>;

  beforeAll(async () => {
    await prisma.campaignTable.create({ data: { campaignId, name: 'Random encounters', die: 'd6', rows: toJson([{ from: 1, to: 6, text: ENCOUNTER }]) } });
    const lit = tokens().map((t) => (t.id === HIDDEN_TOKEN ? { ...t, light: { brightRadius: 4, dimRadius: 8, color: '#ffcc66', enabled: true } } : t));
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(lit), lightingEnabled: false, wallSegments: toJson([]) } });
    await barrier();
    for (const who of WHO) heard[who] = [];
    expect(await ask('gm', 'time.pass', { minutes: 60 })).toMatchObject({ ok: true });
    await barrier();
    for (const who of WHO) live[who] = [...heard[who]];
  });
  afterAll(async () => {
    await prisma.campaignTable.deleteMany({ where: { campaignId } });
    await prisma.timeClock.deleteMany({ where: { campaignId } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()) } });
  });

  it('are told to the GM, so their absence below is meaningful', () => {
    const said = live.gm.filter(([e]) => e === 'effect.hook').map(([, p]) => (p as { text: string }).text);
    expect(said).toEqual([`${HIDDEN_NAME}: the torch has burned out.`, expect.stringContaining(ENCOUNTER)]);
  });

  it.each(MEMBERS)('%s is sent no line, nothing of the creature and nothing of the table', (who) => {
    expect(live[who].filter(([e]) => e === 'effect.hook')).toEqual([]);
    expect(JSON.stringify(live[who])).not.toMatch(new RegExp([ENCOUNTER, 'Random encounters', 'burned out', HIDDEN_NAME, HIDDEN_TOKEN].join('|')));
  });
});

/** A torch lit from a character's inventory (services/timePassing.ts sayBurned): that it goes out is said to its holder and the DM, and to nobody else. */
describe('a torch Alice lit, as time passes', () => {
  const live = {} as Record<Who, Array<[string, unknown]>>;
  const said = (who: Who) => live[who].filter(([e]) => e === 'effect.hook').map(([, p]) => p as { text: string; tokenId?: string });

  beforeAll(async () => {
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson({ ...wizard(), inventory: [{ name: 'Torch', quantity: 1 }] }) } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()), lightingEnabled: false, wallSegments: toJson([]) } });
    const fight = getState(campaignId);
    const running = fight.active;
    fight.active = false;
    expect(await ask('alice', 'item.use', { characterId: wizardId, itemIndex: 0, light: 'lit' })).toMatchObject({ ok: true, item: 'torch' });
    await barrier();
    for (const who of WHO) heard[who] = [];
    for (const minutes of [52, 8]) expect(await ask('gm', 'time.pass', { minutes })).toMatchObject({ ok: true });
    await barrier();
    fight.active = running;
    for (const who of WHO) live[who] = [...heard[who]];
  });
  afterAll(async () => {
    await prisma.timeClock.deleteMany({ where: { campaignId } });
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson(wizard()) } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()) } });
  });

  it('is told to the GM with its token, and to Alice without', () => {
    for (const who of ['gm', 'alice'] as const) expect(said(who).map((h) => h.text)).toEqual([expect.stringMatching(/the torch goes out in 8 minutes\.$/), expect.stringMatching(/the torch has burned out\.$/)]);
    expect(said('gm').every((h) => !!h.tokenId)).toBe(true);
    expect(said('alice').some((h) => 'tokenId' in h)).toBe(false);
    for (const who of ['gm', 'alice'] as const) expect(live[who].filter(([e]) => e === 'item.burning')).toHaveLength(2);
  });

  it.each(MEMBERS.filter((who) => who !== 'alice'))('%s is sent no line', (who) => {
    expect(said(who)).toEqual([]);
    expect(JSON.stringify(live[who])).not.toMatch(/burned out|goes out in|minutesLeft/);
    expect(live[who].filter(([e]) => e === 'item.burning')).toEqual([]);
  });
});

/**
 * The journey on a travel map (services/travelMap.ts): a player is sent the trail with its nights, the party's token and the fog, and nothing of where they are
 * bound, what stopped them, which places are hidden and what they open, or how many creatures wait in the fight's scene.
 */
describe('a journey on a travel map: the way, a stop, the fight\'s scene, the way back and the walk taken back', () => {
  const CASTLE = `castle-${runId}`, CASTLE_NAME = `Greywatch ${runId}`, MET = `Gnashers ${runId}`, WOLF = `Gnasher${runId}`, FIGHT = `Pond ${runId}`, GUIDE = `Vesper ${runId}`;
  const SECRETS = [CASTLE, CASTLE_NAME, MET, WOLF, FIGHT, GUIDE, 'Random encounters', '"route"', '"stop"', '"today"', '"canTakeBack"', '"lastSceneId"', '"setups"', '"travelFrom"', '"sceneId"', '"hiddenGround"', '"fed"', '"fought"', '"night"'];
  const SIDE = 30;
  const got = {} as Record<Who, string>;
  const beforeScene = {} as Record<Who, Array<[string, unknown]>>;
  const atScene = {} as Record<Who, Array<[string, unknown]>>;
  const heardOf = {} as Record<Who, Array<[string, unknown]>>;
  const opened = {} as Record<Who, { tokens: Array<{ name: string; visible: boolean }> }>;
  const refused: Record<string, number> = {};
  const logged: string[] = [];
  let valley: string, pond: string, guide: string, trailSeen: unknown;

  beforeAll(async () => {
    const agents = {} as Record<Who, ReturnType<typeof request.agent>>;
    for (const who of WHO) {
      agents[who] = request.agent(app);
      expect((await agents[who].post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
    }
    const map = { campaignId, imageUrl: '/api/assets/maps/none', baseLayerUrl: '/api/assets/maps/none', annotations: [], gridSize: 50 };
    // A sheet of the DM's own that stands on no map: it comes along because the DM picked it.
    guide = (await prisma.character.create({ data: { userId: ids.gm, campaignId, name: GUIDE, npc: true, gameSystem: 'FIFTH_EDITION', data: toJson(sheet(GUIDE)) } })).id;
    await prisma.campaignMembership.update({ where: { userId_campaignId: { userId: ids.gm, campaignId } }, data: { characterIds: { push: guide } } });
    pond = (await prisma.map.create({ data: { ...map, name: FIGHT, width: 20, height: 20, tokens: [], fogEnabled: false } })).id;
    valley = (await prisma.map.create({ data: {
      ...map, name: 'Valley', width: SIDE, height: SIDE, feetPerSquare: 1320, fogEnabled: true, fogData: toJson({ fogCols: SIDE, fogRows: SIDE, cellPx: 50, revealed: new Array(SIDE * SIDE).fill(false) }),
      tokens: toJson([
        { ...base, id: 'party', name: 'The party', party: true, type: 'player', position: { x: 2, y: 10 }, controlledBy: null, characterId: null, hp: null },
        { ...base, id: CASTLE, name: CASTLE_NAME, type: 'object', visible: false, position: { x: 14, y: 12 }, sceneId: pond, hiddenGround: 2, controlledBy: null, characterId: null, hp: null },
      ]),
    } })).id;
    await prisma.campaignTable.create({ data: { campaignId, name: 'Random encounters', die: 'd6', rows: toJson([{ from: 1, to: 6, text: MET, gives: { creatures: [{ name: WOLF, count: 3 }] } }]) } });
    const answers: Record<Who, unknown[]> = { gm: [], alice: [], bob: [], carl: [], spec: [] };
    const read = async () => {
      await backgroundWork.finished();
      await barrier();
      for (const who of WHO) {
        for (const path of ['', '/characters', '/maps', `/maps/${valley}`, `/maps/${pond}`]) answers[who].push((await agents[who].get(`/api/campaigns/${campaignId}${path}`)).body);
      }
    };
    const url = `/api/campaigns/${campaignId}/maps/${valley}/travel`;
    const route = (n: number, x = 2) => Array.from({ length: n + 1 }, (_, i) => ({ x: x + i, y: 10 }));
    const day = (way: object[]) => ({ route: way, characterIds: [wizardId, bobPcId, guide], pace: 'normal', hours: 8, perCharacter: { pounds: 1, gallons: 1 }, passTime: true, announce: true, dayId: randomUUID() });
    const current = async (id: string) => expect((await agents.gm.put(`/api/campaigns/${campaignId}/maps/${id}/set-current`).send({})).status).toBe(200);
    const lines = jest.spyOn(logger, 'info').mockImplementation((...args: unknown[]) => { logged.push(JSON.stringify(args)); return logger; });
    await current(valley);
    await read();
    for (const who of WHO) { heard[who] = []; answers[who] = []; }

    const sent = day(route(20));
    for (const who of MEMBERS) for (const [path, body] of [['', sent], ['/undo', {}], ['/scene', { sceneId: pond, characterIds: [wizardId] }]] as const) refused[`${who}${path}`] = (await agents[who].post(`${url}${path}`).send(body)).status;
    expect((await agents.gm.post(url).send(sent)).status).toBe(200);
    await read();
    trailSeen = ((await prisma.map.findUniqueOrThrow({ where: { id: valley } })).travel as { trail: unknown }).trail;
    expect((await agents.gm.put(`/api/campaigns/${campaignId}/maps/${valley}/tokens/${CASTLE}`).send({ hiddenGround: 3 })).status).toBe(200);
    for (const who of WHO) { await barrier(); beforeScene[who] = [...heard[who]]; }
    const from = heard.alice.length;
    expect((await agents.gm.post(`${url}/scene`).send({ sceneId: pond, characterIds: [wizardId, bobPcId, guide], creatures: [{ name: WOLF, count: 3 }] })).status).toBe(200);
    await backgroundWork.finished();
    await barrier();
    atScene.alice = heard.alice.slice(from);
    await current(pond);
    await read();
    for (const who of WHO) opened[who] = (answers[who].at(-1) as { map: (typeof opened)[Who] }).map;
    await current(valley);
    await read();
    // On without a further stop, and the last walk taken back.
    const { travel } = (answers.gm.at(-2) as { map: { travel: { route: object[] } } }).map;
    expect((await agents.gm.post(url).send({ ...day(travel.route), rest: 'long' })).status).toBe(200);
    await read();
    expect((await agents.gm.post(`${url}/undo`).send({})).status).toBe(200);
    await read();
    for (const who of WHO) { heardOf[who] = [...heard[who]]; got[who] = JSON.stringify([heard[who], answers[who]]); }
    lines.mockRestore();
  });
  afterAll(async () => {
    await prisma.campaignTable.deleteMany({ where: { campaignId } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
    await prisma.map.deleteMany({ where: { id: { in: [valley, pond] } } });
    const { characterIds } = await prisma.campaignMembership.findUniqueOrThrow({ where: { userId_campaignId: { userId: ids.gm, campaignId } } });
    await prisma.campaignMembership.update({ where: { userId_campaignId: { userId: ids.gm, campaignId } }, data: { characterIds: characterIds.filter((id) => id !== guide) } });
    await prisma.character.delete({ where: { id: guide } });
    await barrier();
    for (const who of WHO) heard[who] = [];
  });

  it('reaches the GM whole, so its absence below is meaningful', () => {
    expect(SECRETS.filter((secret) => !got.gm.includes(secret))).toEqual(['"setups"', '"fed"', '"night"'].filter((s) => !got.gm.includes(s)));
    expect(opened.gm.tokens.filter((t) => t.name.startsWith(WOLF))).toHaveLength(3);
  });

  it.each(MEMBERS)('%s is sent the trail and the party, and none of the rest', (who) => {
    // The fight's scene is the table's for a while, and its name theirs to read then.
    expect(SECRETS.filter((secret) => secret !== FIGHT && got[who].includes(secret))).toEqual([]);
    expect(JSON.stringify(beforeScene[who])).not.toContain(FIGHT);
    const maps = heardMaps(beforeScene[who], valley);
    expect(maps.length).toBeGreaterThan(0);
    for (const { travel } of maps) expect(travel === null || Object.keys(travel as object).join() === 'trail').toBe(true);
    // Where they slept is theirs to see: the cell and the day, and nothing of what waited there.
    const slept = heardMaps(heardOf[who], valley).flatMap(({ travel }) => (travel as { nights?: object[] } | null)?.nights ?? []);
    expect(slept.length).toBeGreaterThan(0);
    for (const night of slept) expect(Object.keys(night).filter((key) => !['x', 'y', 'day'].includes(key))).toEqual([]);
    expect(maps.at(-1)).toMatchObject({ travel: { trail: trailSeen } });
    expect((maps.at(-1)!.tokens as Array<{ id: string }>).map((t) => t.id)).toEqual(['party']);
  });

  it.each(MEMBERS)('%s is not told how many creatures wait on the scene they come to', (who) => {
    expect(opened[who].tokens.map((t) => t.name).sort()).toEqual(['Aldra', 'Brannoc']);
  });

  it('tells nobody that a scene is being set up', () => {
    expect(atScene.alice.map(([event]) => event).filter((event) => !event.startsWith('dice.') && !event.startsWith('ack:'))).toEqual([]);
  });

  it.each(MEMBERS)('%s is refused each of its routes', (who) => {
    expect(['', '/undo', '/scene'].map((path) => refused[`${who}${path}`])).toEqual([403, 403, 403]);
  });

  it('writes nothing of it to the log', () => {
    expect(SECRETS.filter((secret) => logged.some((line) => line.includes(secret)))).toEqual([]);
  });

  it('leaves the hidden place\'s ground out of the squares the players are told are open', () => {
    const cells = new Set(beforeScene.bob.filter(([e, p]) => e === 'fog:cells' && (p as { mapId: string }).mapId === valley).flatMap(([, p]) => (p as { revealedCells: number[] }).revealedCells));
    expect(cells.size).toBeGreaterThan(0);
    for (let dx = -2; dx <= 2; dx++) for (let dy = -2; dy <= 2; dy++) if (Math.hypot(dx, dy) <= 2) expect(cells.has((SIDE - 1 - (12 + dy)) * SIDE + 14 + dx)).toBe(false);
  });
});

/** The DM's rest (services/restOffers.ts): each player is sent the card of their own character and hears nothing of another's, nor of an NPC sheet that rests. */
describe('the cards of the DM\'s rest, and an NPC sheet that rests', () => {
  const live = {} as Record<Who, Array<[string, unknown]>>;
  const again = {} as Record<Who, Array<[string, unknown]>>;
  const cards = (list: Array<[string, unknown]>) => list.filter(([e]) => e.startsWith('rest.'));
  let sheets: Array<{ id: string; data: Prisma.JsonValue }>;

  beforeAll(async () => {
    sheets = await prisma.character.findMany({ where: { campaignId }, select: { id: true, data: true } });
    const gm = request.agent(app);
    expect((await gm.post('/api/auth/login').send({ email: email('gm'), password: TEST_PASSWORD })).status).toBe(200);
    await barrier();
    for (const who of WHO) heard[who] = [];
    expect(await ask('gm', 'time.pass', { rest: 'short' })).toMatchObject({ ok: true });
    const { data } = await prisma.character.findUniqueOrThrow({ where: { id: hiddenSheetId } });
    expect((await gm.put(`/api/characters/${hiddenSheetId}`).send({ data, rest: 'short' })).status).toBe(200);
    await barrier();
    for (const who of WHO) { live[who] = [...heard[who]]; heard[who] = []; sockets[who].emit('reactions.request_state'); }
    await until(() => (['alice', 'bob'] as const).every((who) => cards(heard[who]).length > 0), 'the open cards again');
    await barrier();
    for (const who of WHO) again[who] = [...heard[who]];
  });
  afterAll(async () => {
    clearRestOffers(campaignId);
    await prisma.message.deleteMany({ where: { campaignId, type: 'SYSTEM', content: { contains: 'took a' } } });
    for (const { id, data } of sheets) await prisma.character.update({ where: { id }, data: { data: toJson(data) } });
  });

  it.each(WHO)('%s is sent the cards of their own characters alone, live and after a reload', async (who) => {
    const own = (await prisma.character.findMany({ where: { campaignId, userId: ids[who], gameSystem: 'FIFTH_EDITION' }, select: { id: true, npc: true } })).filter((c) => c.npc !== true).map((c) => c.id).sort();
    const player = who !== 'gm' && who !== 'spec';
    for (const list of [live[who], again[who]]) {
      expect(cards(list).map(([, p]) => (p as { characterId: string }).characterId).sort()).toEqual(player ? own : []);
      expect(outsideAllowlist(cards(list), { 'rest.offer': new Set(['characterId', 'name', 'offerId', 'rest']) })).toEqual([]);
    }
  });

  it.each(MEMBERS)('%s reads nothing of the NPC sheet\'s rest', (who) => {
    expect(JSON.stringify(live[who])).not.toMatch(/took a (short|long) rest/);
    expect(found(JSON.stringify(live[who]), { ...HIDDEN_FORMS, sheet: new RegExp(hiddenSheetId) })).toEqual([]);
  });
});

/** The creatures of a spell placed in one step (POST .../summons), hidden: the DM's alone, their names, number and library row too. */
describe('a spell\'s creatures placed hidden', () => {
  const NAME = `Summoned-Probe ${runId}`;
  const live = {} as Record<Who, Array<[string, unknown]>>;
  const refused = {} as Record<Member, number>;
  let before: Prisma.JsonValue;
  let creatureId: string;
  let placed: string[] = [];

  beforeAll(async () => {
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()), lightingEnabled: false, wallSegments: toJson([]) } });
    before = (await prisma.character.findUniqueOrThrow({ where: { id: wizardId } })).data;
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson({ ...(before as object), concentration: { spell: 'Conjure Animals', startedAt: new Date().toISOString() } }) } });
    creatureId = (await prisma.creatureTemplate.create({ data: { campaignId, name: `${NAME} row`, creatureType: 'Medium beast', challengeRating: '1/4', gameSystem: 'FIFTH_EDITION', statBlock: { ac: 10 } } })).id;
    const agents = {} as Record<Who, ReturnType<typeof request.agent>>;
    for (const who of WHO) {
      agents[who] = request.agent(app);
      expect((await agents[who].post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
    }
    const token = { name: NAME, position: { x: 2, y: 3 }, creatureTemplateId: creatureId, visible: false, controlledBy: null };
    const cast = (who: Who) => agents[who].post(`/api/campaigns/${campaignId}/maps/${mapId}/summons`).send({ casterCharacterId: wizardId, spell: 'Conjure Animals', slotLevel: 3, option: 3, tokens: [token, token] });
    await barrier();
    for (const who of WHO) heard[who] = [];
    for (const who of MEMBERS) refused[who] = (await cast(who)).status;
    const res = await cast('gm');
    expect(res.status).toBe(201);
    placed = res.body.tokenIds;
    // The map goes out a moment after the answer (resendSoonIfCurrent).
    for (let i = 0; i < 200 && !JSON.stringify(heard.gm).includes(NAME); i++) await new Promise((r) => setTimeout(r, 25));
    await barrier();
    for (const who of WHO) live[who] = [...heard[who]];
  });
  afterAll(async () => {
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()) } });
    await prisma.activeEffect.deleteMany({ where: { targetTokenId: { in: placed } } });
    await prisma.creatureTemplate.delete({ where: { id: creatureId } });
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson(before) } });
  });

  it('are on the GM\'s map, so their absence below is meaningful', () => {
    const text = JSON.stringify(live.gm);
    for (const secret of [NAME, creatureId, ...placed]) expect(text).toContain(secret);
  });

  it.each(MEMBERS)('%s is refused the route and sent nothing of them', (who) => {
    expect(refused[who]).toBe(403);
    const text = JSON.stringify(live[who]);
    for (const secret of [NAME, creatureId, ...placed, 'Conjure Animals']) expect(text).not.toContain(secret);
  });
});

/** A hidden creature's teleport by a feature of its sheet, and the effect it puts on itself: the GM's alone. */
describe('a hidden creature\'s teleport by a feature', () => {
  const FEATURE = `Blink-Probe ${runId}`;
  const live = {} as Record<Who, Array<[string, unknown]>>;
  let before: Prisma.JsonValue;

  beforeAll(async () => {
    // A sheet whose one token is hidden: an effect on a sheet shows on every token of it.
    before = (await prisma.character.findUniqueOrThrow({ where: { id: hiddenSheetId } })).data;
    const feature = { name: FEATURE, description: '', effects: [{ name: FEATURE, source: { kind: 'feature', name: FEATURE }, modifiers: [{ kind: 'teleport', feet: 30, action: 'bonus', after: { modifiers: [{ kind: 'resist', damage: ['fire'], level: 'resistance' }] } }] }] };
    await prisma.character.update({ where: { id: hiddenSheetId }, data: { data: toJson({ ...(before as object), featuresAndTraits: [feature] }) } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()), lightingEnabled: false, wallSegments: toJson([]) } });
    await barrier();
    for (const who of WHO) heard[who] = [];
    expect(await ask('gm', 'token.teleport', { tokenId: HIDDEN_TOKEN, mapId, spell: FEATURE, feature: 0, to: { x: 6, y: 3 } })).toMatchObject({ ok: true, moved: true });
    await backgroundWork.finished();
    await barrier();
    for (const who of WHO) live[who] = [...heard[who]];
  });
  afterAll(async () => {
    await prisma.activeEffect.deleteMany({ where: { campaignId, targetCharacterId: hiddenSheetId } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()) } });
    await prisma.character.update({ where: { id: hiddenSheetId }, data: { data: toJson(before) } });
  });

  it('is told to the GM with its effect, so their absence below is meaningful', () => {
    expect(JSON.stringify(live.gm)).toContain(FEATURE);
  });

  it.each(MEMBERS)('%s is sent nothing of it', (who) => {
    const text = JSON.stringify(live[who]);
    for (const secret of [HIDDEN_NAME, HIDDEN_TOKEN, hiddenSheetId, FEATURE]) expect({ secret, found: text.includes(secret) }).toEqual({ secret, found: false });
  });
});

/**
 * Creatures on another plane (services/planes.ts): the orc, whom every member saw, and a hidden one. Once gone neither is sent to a
 * member, nor what took them, nor a refused attack's reason; Alice's wizard, gone too, is sent to her alone.
 */
describe('creatures taken to another plane', () => {
  const live = {} as Record<Who, Array<[string, unknown]>>;
  let refusal: Reply;
  const ids: string[] = [];
  const away = async (tokenId: string) => {
    const done = await ask('gm', 'effect.apply', { targets: [{ tokenId }], effect: srdSpellEffect('etherealness'), hidden: tokenId !== 'pc' }) as Reply & { applied: string[] };
    expect(done).toMatchObject({ ok: true });
    ids.push(...done.applied);
  };

  beforeAll(async () => {
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()), lightingEnabled: false, wallSegments: toJson([]) } });
    await barrier();
    await away('orc');
    await away(HIDDEN_TOKEN);
    await barrier();
    for (const who of WHO) heard[who] = [];
    await away('pc');
    refusal = await ask('bob', 'combat.request', { kind: 'attack', mapId, actorTokenId: 'pc', targetTokenId: 'orc', roll: { expression: '1d20' } });
    await barrier();
    for (const who of WHO) live[who] = [...heard[who]];
  });
  afterAll(async () => {
    for (const id of ids) await ask('gm', 'effect.end', { id });
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()) } });
  });

  const maps = (who: Who) => live[who].filter(([e]) => e === 'map.changed').map(([, p]) => (p as { mapData: { tokens: Array<{ id: string }> } }).mapData.tokens.map((t) => t.id));

  it('are on the GM\'s map, with what took them', () => {
    expect(maps('gm').at(-1)).toEqual(expect.arrayContaining(['orc', HIDDEN_TOKEN, 'pc']));
    expect(JSON.stringify(live.gm)).toContain('"away"');
  });

  it.each(MEMBERS)('%s is not sent what they may not see of it', (who) => {
    expect(maps(who).length).toBeGreaterThan(0);
    const seen = maps(who).at(-1)!;
    expect(seen).not.toContain(HIDDEN_TOKEN);
    if (who !== 'alice') for (const id of ['orc', 'pc']) expect(seen).not.toContain(id);
    expect(JSON.stringify(live[who])).not.toMatch(/"away"|"sees"/);
  });

  it('a refused attack does not say why', () => {
    expect(refusal.ok).toBe(false);
    expect(JSON.stringify(refusal)).not.toMatch(/plane/i);
  });
});

/**
 * A field where no magic works that the DM keeps to themselves (services/antimagic.ts), over the whole map, with a hidden creature and a
 * shown one in it that a spell holds: who pauses is the DM's list. A condition that goes off the shown creature is all a member sees of it.
 */
describe('a hidden field that suppresses magic', () => {
  const FIELD_FORMS: Forms = { name: /Antimagic/i, marker: /noMagic/, spell: /Hold Person/ };
  const live = {} as Record<Who, Array<[string, unknown]>>;
  const answers = {} as Record<Who, Reply>;
  let areaId: string;

  beforeAll(async () => {
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()), lightingEnabled: false, wallSegments: toJson([]) } });
    for (const targetTokenId of ['orc', HIDDEN_TOKEN]) await prisma.activeEffect.create({ data: { campaignId, targetTokenId, hidden: true, remainingRounds: 10, effect: srdSpellEffect('hold person') as object } });
    await barrier();
    for (const who of WHO) heard[who] = [];
    areaId = (await prisma.mapArea.create({ data: { mapId, authorId: null, audience: 'GM', shape: 'sphere', anchorX: 0, anchorY: 0, sizeFt: 300, label: 'Antimagic Field' } })).id;
    await syncZones(getSocketInstance(), campaignId, mapId);
    for (const who of WHO) answers[who] = await ask(who, 'antimagic.list', {});
    for (const who of WHO) { sockets[who].emit('effects.request_state'); sockets[who].emit('areas:request', { mapId }); }
    await barrier();
    for (const who of WHO) live[who] = [...heard[who]];
  });
  afterAll(async () => {
    await prisma.mapArea.deleteMany({ where: { id: areaId } });
    await syncZones(getSocketInstance(), campaignId, mapId);
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()) } });
  });

  it('is listed to the GM, who is in it too', () => {
    expect(found(JSON.stringify(live.gm), FIELD_FORMS)).toEqual(every(FIELD_FORMS));
    expect(JSON.stringify(answers.gm)).toContain(HIDDEN_TOKEN);
  });

  it.each(MEMBERS)('%s is refused the list and told nothing of it', (who) => {
    expect(answers[who].ok).toBe(false);
    expect(live[who].filter(([e]) => e === 'antimagic.state')).toEqual([]);
    // Their own refused question is named after the event.
    expect(found(JSON.stringify(live[who].filter(([e]) => e !== 'ack:antimagic.list')), FIELD_FORMS)).toEqual([]);
  });
});

/**
 * A character in a form (services/transform.ts viewForm): its page (the printed stat block, its attacks, its Armor Class)
 * goes to whoever reads the sheet whole, as the sheet does: a PC's to every member, an NPC's to the GM alone. A spell's
 * form is its caster's and the GM's to revert (`canRevert`), here the GM's alone, not its owner's; a member who sees only the NPC's token learns nothing of its form.
 */
describe('a character in a form: its page, and who may revert it', () => {
  const PC_FORM = `Marsh Boar ${runId}`;
  const NPC_FORM = `Fenhound ${runId}`;
  /** The NPC's form's Armor Class and trait: sentinels no member may be sent. */
  const NPC_FORM_AC = 71;
  const NPC_FORM_TRAIT = `Bogsense ${runId}`;
  const creatures: string[] = [];
  const stretch = {} as Record<Who, Array<[string, unknown]>>;
  type Page = Reply & { form?: unknown; view?: { ac?: number; attacks?: Array<{ name: string }>; printed?: unknown } | null; canRevert?: boolean };
  const view = (who: Who, characterId: string) => ask(who, 'character.form.view', { characterId }) as Promise<Page>;
  const beastOf = (name: string, ac: number, trait: string) => prisma.creatureTemplate.create({ data: {
    name, gameSystem: 'FIFTH_EDITION', source: 'srd', challengeRating: '1', creatureType: 'Medium beast', size: { width: 1, height: 1 },
    statBlock: { ac, hpMax: 20, speed: '40 ft.', abilities: { str: 14, dex: 12, con: 14, int: 3, wis: 10, cha: 5 },
      traits: [{ name: trait, description: 'It senses its prey.' }],
      actions: [{ name: 'Gore', description: 'Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 8 (1d10 + 3) piercing damage.' }] },
  } });

  beforeAll(async () => {
    for (const who of WHO) heard[who] = [];
    const boar = await beastOf(PC_FORM, 14, 'Charge');
    const hound = await beastOf(NPC_FORM, NPC_FORM_AC, NPC_FORM_TRAIT);
    creatures.push(boar.id, hound.id);
    expect(await ask('gm', 'character.form.start', { characterId: wizardId, creatureId: boar.id, source: { kind: 'spell', name: 'Polymorph' } })).toMatchObject({ ok: true });
    expect(await ask('gm', 'character.form.start', { characterId: npcId, creatureId: hound.id, source: { kind: 'spell', name: 'Polymorph' } })).toMatchObject({ ok: true });
    await until(() => MEMBERS.every((who) => of(who, 'character.form.started').length > 0), 'the PC\'s form on every member\'s socket');
    await barrier();
  });

  afterAll(async () => {
    for (const characterId of [wizardId, npcId]) await ask('gm', 'character.form.revert', { characterId });
    await prisma.activeEffect.deleteMany({ where: { campaignId, targetCharacterId: { in: [wizardId, npcId] } } });
    await prisma.creatureTemplate.deleteMany({ where: { id: { in: creatures } } });
  });

  it('answers the GM the PC\'s page with a way to revert, its owner and every other member the page without one', async () => {
    for (const who of WHO) {
      const page = await view(who, wizardId);
      expect({ who, page }).toMatchObject({ who, page: { ok: true, canRevert: who === 'gm', view: { ac: 14, attacks: [{ name: 'Gore' }] } } });
    }
  });

  it.each(MEMBERS)('refuses %s a Revert of a PC a spell holds in its form', async (who) => {
    expect(await ask(who, 'character.form.revert', { characterId: wizardId })).toMatchObject({ ok: false });
  });

  it('answers the GM the NPC\'s page, with the sentinels the checks below look for', async () => {
    const page = await view('gm', npcId);
    expect(page).toMatchObject({ ok: true, canRevert: true, view: { ac: NPC_FORM_AC } });
    expect(JSON.stringify(page)).toContain(NPC_FORM_TRAIT);
    expect(JSON.stringify(heard.gm)).toContain(NPC_FORM);
  });

  it('names the forms in the order: a PC\'s to everyone who may read its sheet, the others to the GM, and a creature\'s change of form to nobody else', async () => {
    const before = getState(campaignId);
    type Forms = { combatants: Array<{ tokenId: string; form?: string }> };
    const formsTo = (who: Who) => Object.fromEntries((of(who, 'initiative.state').at(-1) as Forms).combatants.map((c) => [c.tokenId, c.form]));
    const place = (tokenId: string, characterId: string | null) => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type: 'npc' as const, disposition: null, characterId });
    try {
      await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().map((t) => (t.id === 'orc' ? { ...t, statBlock: VAMPIRE_FORMS } : t))) } });
      setState(campaignId, { ...before, active: true, round: 1, currentTokenId: 'orc', combatants: [place('pc', wizardId), place('warden', npcId), place('orc', null)] });
      for (const who of WHO) { heard[who] = []; sockets[who].emit('initiative.request_state'); }
      await until(() => WHO.every((who) => of(who, 'initiative.state').length > 0), 'the order on every socket');
      expect(formsTo('gm')).toEqual({ pc: PC_FORM, warden: NPC_FORM, orc: undefined });
      for (const who of MEMBERS) expect({ who, forms: formsTo(who) }).toEqual({ who, forms: { pc: PC_FORM, warden: undefined, orc: undefined } });
      await barrier();
      for (const who of WHO) heard[who] = [];
      expect(await ask('gm', 'token.creature.update', { mapId, tokenId: 'orc', form: 'mist' })).toMatchObject({ ok: true });
      await until(() => of('gm', 'initiative.state').length > 0, 'the GM\'s order');
      await barrier();
      expect(formsTo('gm')).toEqual({ pc: PC_FORM, warden: NPC_FORM, orc: 'mist' });
      for (const who of MEMBERS) expect({ who, orders: of(who, 'initiative.state') }).toEqual({ who, orders: [] });
    } finally {
      setState(campaignId, before);
      await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()) } });
      for (const who of WHO) heard[who] = [];
    }
  });

  it.each(MEMBERS)('%s sees only the NPC\'s token: no page, no form, no name, no Armor Class, no trait of it', async (who) => {
    expect(await view(who, npcId)).toEqual({ ok: false, error: 'Character not found' });
    expect(await ask(who, 'character.form.revert', { characterId: npcId })).toMatchObject({ ok: false });
    await barrier();
    for (const w of WHO) stretch[w] = [...heard[w]];
    const all = JSON.stringify(stretch[who]);
    for (const text of [NPC_FORM, NPC_FORM_TRAIT, `"ac":${NPC_FORM_AC}`, npcId, NPC_NAME]) expect(all).not.toContain(text);
  });
});

/**
 * A lasting change the DM gives (services/lastingChanges.ts) goes with the sheet: on a PC's to every member, who reads
 * that sheet whole, on an NPC's to the GM alone. A hit point maximum of 0 is said to the GM alone, the PC's owner included.
 */
describe('a lasting change on a PC and on an NPC sheet', () => {
  const PC_SOURCE = `Marsh fever ${runId}`;
  const NPC_SOURCE = `Grave curse ${runId}`;
  const DRAIN_SOURCE = `Barrow bite ${runId}`;
  let before: unknown;

  beforeAll(async () => {
    before = (await prisma.character.findUniqueOrThrow({ where: { id: wizardId } })).data;
    for (const who of WHO) heard[who] = [];
    const give = (characterId: string, source: string, change: object) => ask('gm', 'character.lasting.give', { characterId, source, change, ends: 'removeCurse' });
    expect(await give(wizardId, PC_SOURCE, { kind: 'score', ability: 'cha', reduceBy: 1 })).toMatchObject({ ok: true, dies: false });
    expect(await give(npcId, NPC_SOURCE, { kind: 'damage', level: 'resistance', damage: 'cold' })).toMatchObject({ ok: true });
    expect(await give(wizardId, DRAIN_SOURCE, { kind: 'hpMax', reduceBy: 999 })).toMatchObject({ ok: true, dies: true });
    await until(() => of('gm', 'effect.hook').length > 0, 'the DM\'s notice');
    await barrier();
  });

  afterAll(async () => {
    for (const characterId of [wizardId, npcId]) expect(await ask('gm', 'character.lasting.end', { characterId, by: 'removeCurse' })).toMatchObject({ ok: true });
    // The drain left the wizard at 0 hit points: the blocks after this one get the sheet as it was.
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson(before) } });
  });

  it('sends the GM both, and says to the GM that the maximum is 0', () => {
    const all = JSON.stringify(heard.gm);
    expect(all).toContain(PC_SOURCE);
    expect(all).toContain(NPC_SOURCE);
    expect(of('gm', 'effect.hook')).toEqual([{ effect: DRAIN_SOURCE, text: expect.stringContaining('is 0') }]);
  });

  it.each(MEMBERS)('%s is sent the PC\'s with its sheet, nothing of the NPC\'s, and no notice', async (who) => {
    const all = JSON.stringify(heard[who]);
    expect(all).toContain(PC_SOURCE);
    for (const text of [NPC_SOURCE, npcId, NPC_NAME]) expect(all).not.toContain(text);
    expect(of(who, 'effect.hook')).toEqual([]);
    expect(await ask(who, 'character.lasting.give', { characterId: npcId, source: 'x', change: { kind: 'hpMax', reduceBy: 1 }, ends: 'manual' })).toEqual({ ok: false, error: 'Only the DM can give a lasting change' });
  });
});

/** The level a character has trained for (services/downtime.ts) is its player's and the DM's, as the training itself is. */
describe('a level trained for', () => {
  beforeAll(async () => {
    await prisma.character.update({ where: { id: wizardId }, data: { trainedForLevel: 17 } });
    for (const who of WHO) heard[who] = [];
    await emitCharacterUpdated(campaignId, await prisma.character.findUniqueOrThrow({ where: { id: wizardId } }), { characterId: wizardId, userId: ids.gm, tokensChanged: false });
    await barrier();
  });

  afterAll(async () => { await prisma.character.update({ where: { id: wizardId }, data: { trainedForLevel: null } }); });

  it('goes to the GM and its player', () => {
    for (const who of ['gm', 'alice'] as const) expect(JSON.stringify(heard[who])).toContain('"trainedForLevel":17');
  });

  it.each(['bob', 'carl', 'spec'] as const)('%s is not told, by event or page', async (who) => {
    expect(JSON.stringify(heard[who])).not.toContain('trainedForLevel');
    const agent = request.agent(app);
    expect((await agent.post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
    const page = await agent.get(`/api/characters/${wizardId}`);
    expect(JSON.stringify(page.body)).not.toContain('trainedForLevel');
  });
});

/**
 * A Polymorph a player casts at an NPC whose sheet nobody but the GM reads (services/castForms.ts): its caster chooses from the
 * server's list and is told neither what it is limited to nor whose sheet it is; the others learn that the spell took hold.
 */
describe('a form chosen for another\'s cast: what its caster and the others learn', () => {
  const SMALL = `Reed Hound ${runId}`;
  const GREAT = `Fen Behemoth ${runId}`;
  const made: string[] = [];
  let eventId: string;
  type Listed = Reply & { limit?: object; options?: Array<{ id: string; name: string }> };
  const cast = () => ({ eventId, tokenId: 'warden' });
  let before: unknown;

  beforeAll(async () => {
    before = (await prisma.character.findUniqueOrThrow({ where: { id: npcId } })).data;
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()) } });
    for (const [name, challengeRating] of [[SMALL, '0'], [GREAT, '30']]) {
      made.push((await prisma.creatureTemplate.create({ data: { name, gameSystem: 'FIFTH_EDITION', source: 'srd', challengeRating, creatureType: 'Medium beast', size: { width: 1, height: 1 }, statBlock: { ac: 12, hpMax: 9, speed: '40 ft.', abilities: { str: 14, dex: 12, con: 14, int: 3, wis: 10, cha: 5 } } } })).id);
    }
    for (const who of WHO) heard[who] = [];
    const asked = await ask('gm', 'combat.request', { kind: 'save', mapId, actorTokenId: 'pc', targetTokenIds: ['warden'], ability: 'wis', dc: 40, spell: { name: 'Polymorph', slotLevel: 4 } }) as Reply & { eventId: string };
    expect(asked).toMatchObject({ ok: true });
    ({ eventId } = asked);
    await ask('gm', 'combat.save', { eventId, tokenId: 'warden', choice: 'fail' });
    await ask('gm', 'combat.apply', { eventId });
    await until(() => MEMBERS.every((who) => of(who, 'combat.event').some((e) => (e as { stage?: string }).stage === 'applied')), 'the applied cast on every socket');
    await barrier();
  });

  afterAll(async () => {
    await ask('gm', 'character.form.revert', { characterId: npcId });
    await prisma.activeEffect.deleteMany({ where: { campaignId, targetCharacterId: npcId } });
    await prisma.combatEvent.deleteMany({ where: { id: eventId } });
    await prisma.creatureTemplate.deleteMany({ where: { id: { in: made } } });
    await prisma.character.update({ where: { id: npcId }, data: { data: toJson(before) } });
  });

  it('only its caster and the GM are told that it waits, and only they may ask or choose', async () => {
    for (const who of WHO) {
      const mayChoose = who === 'alice' || who === 'gm';
      expect({ who, waits: (of(who, 'combat.event').at(-1) as { awaitsForm?: string[] }).awaitsForm }).toEqual({ who, waits: mayChoose ? ['warden'] : undefined });
      if (mayChoose) continue;
      expect(await ask(who, 'character.form.options', { cast: cast() })).toMatchObject({ ok: false });
      expect(await ask(who, 'character.form.start', { cast: cast(), creatureId: made[0] })).toMatchObject({ ok: false });
    }
  });

  it('its caster gets the list without its limit, and a refusal that does not name it', async () => {
    const mine = await ask('alice', 'character.form.options', { cast: cast() }) as Listed;
    expect(mine.options!.map((o) => o.name)).toContain(SMALL);
    expect(mine.options!.map((o) => o.name)).not.toContain(GREAT);
    expect(mine.limit).not.toHaveProperty('maxCr');
    expect((await ask('gm', 'character.form.options', { cast: cast() }) as Listed).limit).toHaveProperty('maxCr');
    expect(await ask('alice', 'character.form.start', { cast: cast(), creatureId: made[1] })).toEqual({ ok: false, error: `${GREAT} is not on the list` });
  });

  it('in the form: no member hears whose sheet it is, its name or its page, its caster included', async () => {
    expect(await ask('alice', 'character.form.start', { cast: cast(), creatureId: made[0] })).toEqual({ ok: true });
    await until(() => MEMBERS.every((who) => JSON.stringify(of(who, 'combat.event').at(-1)).includes('"status":"applied"')), 'the form told');
    await barrier();
    expect(JSON.stringify(heard.gm)).toContain(SMALL);
    for (const who of MEMBERS) {
      for (const text of [npcId, NPC_NAME, SMALL, GREAT]) expect({ who, text, heard: heard[who].filter((entry) => !entry[0].startsWith('ack:') && JSON.stringify(entry).includes(text)) }).toEqual({ who, text, heard: [] });
      expect(await ask(who, 'character.form.view', { characterId: npcId })).toEqual({ ok: false, error: 'Character not found' });
    }
  });
});

/** A hidden creature's True Polymorph that ran its whole hour (services/transform.ts): the row that lasts is the DM's alone, as the one it follows was. */
describe('a hidden caster\'s form that lasts', () => {
  const SPELL = 'True Polymorph';
  let beast: string;
  let eventId: string;

  beforeAll(async () => {
    beast = (await prisma.creatureTemplate.create({ data: { name: `Mire Toad ${runId}`, gameSystem: 'FIFTH_EDITION', source: 'srd', challengeRating: '0', creatureType: 'Medium beast', size: { width: 1, height: 1 }, statBlock: { ac: 12, hpMax: 9, speed: '40 ft.', abilities: { str: 14, dex: 12, con: 14, int: 3, wis: 10, cha: 5 } } } })).id;
    for (const who of WHO) heard[who] = [];
    ({ eventId } = await ask('gm', 'combat.request', { kind: 'save', mapId, actorTokenId: HIDDEN_TOKEN, targetTokenIds: ['pc'], ability: 'wis', dc: 40, spell: { name: SPELL, slotLevel: 9 }, secret: true }) as Reply & { eventId: string });
    await ask('gm', 'combat.save', { eventId, tokenId: 'pc', choice: 'fail' });
    await ask('gm', 'combat.apply', { eventId });
    expect(await ask('gm', 'character.form.start', { cast: { eventId, tokenId: 'pc' }, creatureId: beast })).toEqual({ ok: true });
    await prisma.activeEffect.updateMany({ where: { campaignId, targetCharacterId: wizardId }, data: { remainingRounds: 1 } });
    expect(await ask('gm', 'time.pass', { minutes: 1 })).toMatchObject({ ok: true });
    const lasting = () => prisma.activeEffect.count({ where: { campaignId, targetCharacterId: wizardId, remainingRounds: null } });
    for (let i = 0; i < 100 && (await lasting()) === 0; i += 1) await new Promise((r) => { setTimeout(r, 50); });
    expect(await lasting()).toBe(1);
    await barrier();
  });

  afterAll(async () => {
    await ask('gm', 'character.form.revert', { characterId: wizardId });
    await prisma.activeEffect.deleteMany({ where: { campaignId, targetCharacterId: wizardId } });
    await prisma.combatEvent.deleteMany({ where: { id: eventId } });
    await prisma.creatureTemplate.delete({ where: { id: beast } });
  });

  it('is in the GM\'s list of effects and in no member\'s', () => {
    expect(JSON.stringify(of('gm', 'effects.state').at(-1))).toContain(SPELL);
    for (const who of MEMBERS) expect({ who, told: of(who, 'effects.state').filter((state) => JSON.stringify(state).includes(SPELL)) }).toEqual({ who, told: [] });
  });

  it.each(MEMBERS)('%s is told of no hidden caster', (who) => {
    for (const text of [HIDDEN_TOKEN, HIDDEN_NAME]) expect(JSON.stringify(heard[who])).not.toContain(text);
  });
});

describe('the senses of a character\'s form, on its token', () => {
  let beast: string;
  const sent = (who: Who) => (of(who, 'map.changed') as Array<{ mapData: { tokens: Array<{ id: string; formSight?: unknown }> } }>)
    .map((m) => m.mapData.tokens.find((t) => t.id === 'pc'));

  beforeAll(async () => {
    beast = (await prisma.creatureTemplate.create({ data: {
      name: `Cave Bat ${runId}`, gameSystem: 'FIFTH_EDITION', source: 'srd', challengeRating: '1', creatureType: 'Medium beast', size: { width: 1, height: 1 },
      statBlock: { ac: 12, hpMax: 20, speed: '30 ft.', senses: 'blindsight 60 ft.', abilities: { str: 10, dex: 12, con: 12, int: 2, wis: 12, cha: 4 }, actions: [] },
    } })).id;
    for (const who of WHO) heard[who] = [];
    expect(await ask('gm', 'character.form.start', { characterId: wizardId, creatureId: beast, source: { kind: 'spell', name: 'Polymorph' } })).toMatchObject({ ok: true });
    await until(() => WHO.every((who) => of(who, 'map.changed').length > 0), 'the map on every socket');
    await barrier();
  });

  afterAll(async () => {
    await ask('gm', 'character.form.revert', { characterId: wizardId });
    await prisma.activeEffect.deleteMany({ where: { campaignId, targetCharacterId: wizardId } });
    await prisma.creatureTemplate.deleteMany({ where: { id: beast } });
  });

  it.each(['gm', 'alice'] as const)('are sent to %s', (who) => {
    expect(sent(who).at(-1)?.formSight).toEqual({ darkvision: 0, blindsight: 12, truesight: 0 });
  });

  it.each(['bob', 'carl', 'spec'] as const)('are not sent to %s', (who) => {
    expect(sent(who).at(-1)).toMatchObject({ id: 'pc' });
    expect(JSON.stringify(heard[who])).not.toContain('formSight');
  });
});

/**
 * The DM's creature list (routes/creatures.ts), with the filter menus' entries and without them (`menus=0`, as a typed search asks):
 * the DM alone is answered, and neither the rows, their number nor a menu names a creature or book of another campaign or of a
 * source this one does not list.
 */
describe('the creature list and what its filter menus offer', () => {
  const tag = (what: string) => `custom:${what}-${runId}`.slice(0, 39);
  const [OPEN, BARRED, FOREIGN] = [tag('open'), tag('barred'), tag('foreign')];
  const name = (what: string) => `${what} Lurker ${runId}`;
  const KINDS = { open: `Openkind${runId}`, barred: `Barredkind${runId}`, foreign: `Foreignkind${runId}` };
  let otherCampaignId = '';
  const agents = {} as Record<Who, ReturnType<typeof request.agent>>;
  const list = (who: Who, query = '') => agents[who].get(`/api/campaigns/${campaignId}/creatures?limit=100${query}`);

  beforeAll(async () => {
    for (const who of WHO) {
      agents[who] = request.agent(app);
      expect((await agents[who].post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
    }
    otherCampaignId = (await prisma.campaign.create({ data: { name: `Lurkers ${runId}`, ownerId: ids.carl, vibeSettings: {}, gameSystem: 'FIFTH_EDITION' } })).id;
    await prisma.librarySource.createMany({ data: [{ tag: OPEN, edition: '2014' }, { tag: BARRED, edition: '2014' }] });
    await prisma.campaignSource.create({ data: { campaignId, tag: BARRED, allowed: false } });
    await prisma.creatureTemplate.createMany({ data: [
      { name: name('Open'), source: OPEN, statBlock: { creatureType: `Medium ${KINDS.open}` } },
      { name: name('Barred'), source: BARRED, statBlock: { creatureType: `Medium ${KINDS.barred}` } },
      { name: name('Foreign'), source: FOREIGN, campaignId: otherCampaignId, statBlock: { creatureType: `Medium ${KINDS.foreign}` } },
    ] });
  });
  afterAll(async () => {
    await prisma.creatureTemplate.deleteMany({ where: { name: { endsWith: ` Lurker ${runId}` } } });
    await prisma.librarySource.deleteMany({ where: { tag: { in: [OPEN, BARRED] } } });
    await prisma.campaign.deleteMany({ where: { id: otherCampaignId } });
  });

  it('answers the DM alone', async () => {
    for (const who of ['alice', 'bob', 'carl', 'spec'] as const) {
      for (const query of ['', '&menus=0', '&search=Lurker&menus=0']) {
        const answer = await list(who, query);
        expect(answer.status).toBe(403);
        expect(JSON.stringify(answer.body)).not.toContain(runId);
      }
    }
  });

  it('names no other campaign\'s creature or book, and none of a source that is off', async () => {
    const whole = await list('gm', `&search=${encodeURIComponent(`Lurker ${runId}`)}`);
    expect(whole.body).toMatchObject({ total: 1, creatures: [{ name: name('Open') }] });
    expect(whole.body.importedSources).toContain(OPEN);
    expect(JSON.stringify(whole.body.creatureKinds).toLowerCase()).toContain(KINDS.open.toLowerCase());
    const typed = await list('gm', `&search=${encodeURIComponent(`Lurker ${runId}`)}&menus=0`);
    expect(typed.body).toMatchObject({ total: 1, creatures: [{ name: name('Open') }] });
    expect(Object.keys(typed.body).sort()).toEqual(['creatures', 'limit', 'offset', 'total']);
    for (const text of [JSON.stringify(whole.body), JSON.stringify(typed.body)].map((t) => t.toLowerCase())) {
      for (const secret of [BARRED, FOREIGN, name('Barred'), name('Foreign'), KINDS.barred, KINDS.foreign]) expect(text).not.toContain(secret.toLowerCase());
    }
    // A type only such a creature has finds nothing either.
    for (const kind of [KINDS.barred, KINDS.foreign]) expect((await list('gm', `&type=${kind}&menus=0`)).body.total).toBe(0);
  });
});

/**
 * The beasts a druid may take (services/transform.ts formOptions, `character.form.options`): the character's player and the
 * GM alone are answered, each row with exactly five fields. Nothing of the stat block, no creature the feature refuses, none
 * of a source or campaign that is not theirs; the campaign's own creatures reach the GM only, since a name may give one away.
 */
describe('the beasts a character may become', () => {
  const FIELDS = ['challengeRating', 'creatureType', 'id', 'name', 'speed'];
  const MARK = `Marker${runId}`;
  const HIDDEN_TAG = `custom:sweep-${runId}`;
  type Row = Record<string, unknown> & { name: string };
  type Listed = Reply & { options?: Row[] };
  const options = (who: Who, characterId: string) => ask(who, 'character.form.options', { characterId }) as Promise<Listed>;
  const named = (what: string) => `${what} ${runId}`;
  const mine = (answer: Listed) => (answer.options ?? []).map((o) => o.name).filter((n) => n.includes(runId));
  let druidId = '', npcDruidId = '', otherCampaignId = '';

  beforeAll(async () => {
    const druid = toJson(sheet('Rowan', { class: 'Druid', classes: [{ name: 'Druid', level: 2 }], level: 2, featuresAndTraits: [{ name: 'Wild Shape', uses: { max: 2, used: 0, recharge: 'short' } }] }));
    druidId = (await prisma.character.create({ data: { userId: ids.alice, campaignId, name: 'Rowan', gameSystem: 'FIFTH_EDITION', data: druid } })).id;
    npcDruidId = (await prisma.character.create({ data: { userId: ids.gm, campaignId, name: 'Sedge', gameSystem: 'FIFTH_EDITION', data: druid } })).id;
    otherCampaignId = (await prisma.campaign.create({ data: { name: `Elsewhere ${runId}`, ownerId: ids.carl, vibeSettings: {}, gameSystem: 'FIFTH_EDITION' } })).id;
    await prisma.librarySource.create({ data: { tag: HIDDEN_TAG, edition: '2014' } });
    await prisma.campaignSource.create({ data: { campaignId, tag: HIDDEN_TAG, allowed: false } });
    const creature = (name: string, extra: Record<string, unknown> = {}, speed = '40 ft.') => ({
      name: named(name), gameSystem: 'FIFTH_EDITION' as const, source: 'srd', challengeRating: '1/4', creatureType: 'Medium beast', size: { width: 1, height: 1 },
      imageUrl: `/api/assets/tokens/${MARK}`,
      statBlock: {
        ac: 12, hpMax: 9, speed, notes: MARK, description: MARK, abilities: { str: 10, dex: 12, con: 12, int: 3, wis: 12, cha: 6 },
        traits: [{ name: MARK, description: MARK }], actions: [{ name: MARK, description: MARK }],
      },
      ...extra,
    });
    await prisma.creatureTemplate.createMany({ data: [
      creature('Marten'),
      creature('Imported Marten', { source: `custom:${MARK}` }),
      creature('Shambler', { creatureType: 'Medium undead' }),
      creature('Beastmaster', { creatureType: 'Medium humanoid (beastfolk)' }),
      creature('Great Elk', { challengeRating: '1/2' }),
      creature('Kestrel', {}, '10 ft., fly 60 ft.'),
      creature('Otter', {}, '20 ft., swim 40 ft.'),
      creature('Barred Marten', { source: HIDDEN_TAG }),
      creature('Own Marten', { source: 'homebrew', campaignId }),
      creature('Foreign Marten', { source: 'homebrew', campaignId: otherCampaignId }),
    ] });
  });
  afterAll(async () => {
    await prisma.creatureTemplate.deleteMany({ where: { name: { endsWith: ` ${runId}` }, imageUrl: `/api/assets/tokens/${MARK}` } });
    await prisma.librarySource.deleteMany({ where: { tag: HIDDEN_TAG } });
    await prisma.campaignSource.deleteMany({ where: { campaignId, tag: HIDDEN_TAG } });
    await prisma.character.deleteMany({ where: { id: { in: [druidId, npcDruidId] } } });
    await prisma.campaign.deleteMany({ where: { id: otherCampaignId } });
  });

  it('gives its player those it may take and nothing else, five fields each', async () => {
    const answer = await options('alice', druidId);
    expect(answer.ok).toBe(true);
    expect(mine(answer)).toEqual([named('Imported Marten'), named('Marten')]);
    expect(Object.keys(answer).sort()).toEqual(['limit', 'ok', 'options']);
    for (const row of answer.options!) expect(Object.keys(row).sort()).toEqual(FIELDS);
    expect(JSON.stringify(answer)).not.toContain(MARK);
  });

  it('gives the GM the campaign\'s own creatures too, still five fields, none of another campaign or a barred source', async () => {
    const answer = await options('gm', druidId);
    expect(mine(answer)).toEqual([named('Imported Marten'), named('Marten'), named('Own Marten')]);
    for (const row of answer.options!) expect(Object.keys(row).sort()).toEqual(FIELDS);
    expect(JSON.stringify(answer)).not.toContain(MARK);
  });

  it('refuses another player and a spectator, the same for a character of the GM\'s as for one that is not there', async () => {
    const nobody = await options('bob', randomUUID());
    expect(nobody).toEqual({ ok: false, error: 'Character not found' });
    for (const who of ['bob', 'carl'] as const) for (const id of [druidId, npcDruidId]) expect(await options(who, id)).toEqual(nobody);
    expect(await options('alice', npcDruidId)).toEqual(nobody);
    for (const id of [druidId, npcDruidId]) expect(await options('spec', id)).toEqual({ ok: false, error: 'A spectator cannot change a character' });
  });

  it('refuses a socket of no campaign, and the GM of another one', async () => {
    const stranger = await server.connectClient(await server.loginAs(ids.carl));
    const listed = () => stranger.timeout(10000).emitWithAck('character.form.options', { characterId: druidId }) as Promise<Listed>;
    expect(await listed()).toEqual({ ok: false, error: 'Not authenticated to a campaign' });
    await prisma.campaignMembership.create({ data: { userId: ids.carl, campaignId: otherCampaignId, role: 'GM', characterIds: [] } });
    const joined = new Promise((resolve) => { stranger.once('authenticated', resolve); });
    stranger.emit('authenticate', { campaignId: otherCampaignId });
    await joined;
    expect(await listed()).toEqual({ ok: false, error: 'Character not found' });
    stranger.disconnect();
  });
});

/**
 * DM only entries of the server's library (Mistwarden, 2027-01-01, services/librarySources.ts) on the live events that
 * answer with library entries: the shapes a character may take, the shape itself and a hit made with an item. What each
 * route answers is in routes/__tests__/dmOnlyEntries.e2e.test.ts.
 */
describe('a beast and a weapon the administrator keeps from players', () => {
  const TAG = `custom:dmonly-${runId}`;
  const BEAST = `Gloam Marten ${runId}`;
  const BLADE = `Gloam Blade ${runId}`;
  const SECRETS = new RegExp([TAG, BEAST, BLADE].join('|'));
  let druidId = '', beastId = '', bladeId = '';
  const options = async (who: Who) => JSON.stringify(await ask(who, 'character.form.options', { characterId: druidId }));
  const start = (who: Who) => ask(who, 'character.form.start', { characterId: druidId, creatureId: beastId, source: { kind: 'feature' } });

  beforeAll(async () => {
    const druid = toJson(sheet('Rowan', { class: 'Druid', classes: [{ name: 'Druid', level: 2 }], level: 2, featuresAndTraits: [{ name: 'Wild Shape', uses: { max: 2, used: 0, recharge: 'short' } }] }));
    druidId = (await prisma.character.create({ data: { userId: ids.alice, campaignId, name: 'Rowan', gameSystem: 'FIFTH_EDITION', data: druid } })).id;
    await prisma.librarySource.create({ data: { tag: TAG, edition: '2014', name: TAG, dmOnly: true } });
    beastId = (await prisma.creatureTemplate.create({ data: {
      name: BEAST, gameSystem: 'FIFTH_EDITION', source: TAG, challengeRating: '1/4', creatureType: 'Medium beast',
      statBlock: { ac: 12, hpMax: 9, speed: '40 ft.', abilities: { str: 10, dex: 12, con: 12, int: 3, wis: 12, cha: 6 } },
    } })).id;
    bladeId = (await prisma.itemTemplate.create({ data: { name: BLADE, gameSystem: 'FIFTH_EDITION', source: TAG, kind: 'weapon', damage: '1d6 slashing', damageType: 'slashing' } })).id;
  });
  afterAll(async () => {
    await prisma.campaignShownEntry.deleteMany({ where: { campaignId } });
    await prisma.creatureTemplate.deleteMany({ where: { source: TAG } });
    await prisma.itemTemplate.deleteMany({ where: { source: TAG } });
    await prisma.librarySource.deleteMany({ where: { tag: TAG } });
    await prisma.character.deleteMany({ where: { id: druidId } });
  });

  it('are offered to the DM alone, and taken by no player who knows the id', async () => {
    await barrier();
    for (const who of WHO) heard[who] = [];
    expect(await options('gm')).toContain(BEAST);
    expect(await options('alice')).not.toMatch(SECRETS);
    expect((await start('alice')).ok).toBe(false);
    sockets.alice.emit('character.hp.update', { characterId: druidId, delta: -1, itemId: bladeId });
    await until(() => of('alice', 'error').length > 0, 'the hit refused');
    expect(of('alice', 'error')).toEqual([expect.objectContaining({ message: 'Item not found' })]);
    await barrier();
    for (const who of MEMBERS) expect(JSON.stringify(heard[who])).not.toMatch(SECRETS);
  });

  it('say nothing to anybody as the DM shows one, which is offered from then on', async () => {
    const agent = request.agent(app);
    await agent.post('/api/auth/login').send({ email: email('gm'), password: TEST_PASSWORD }).expect(200);
    const shown = (on: boolean) => agent.put(`/api/campaigns/${campaignId}/sources/entries/shown`).send({ kind: 'creatures', id: beastId, shown: on }).expect(200);
    await barrier();
    for (const who of WHO) heard[who] = [];
    await shown(true);
    await barrier();
    for (const who of MEMBERS) expect(JSON.stringify(heard[who])).not.toMatch(SECRETS);
    expect(await options('alice')).toContain(BEAST);
    await shown(false);
    expect(await options('alice')).not.toMatch(SECRETS);
  });
});

/**
 * A form's hit points (Mistwarden, 2026-12-20): the bars, their numbers and the party overview show a character's form's
 * hit points (utils/characterHp.ts `form`), so they go out with the hit points, to exactly whom the hit points go. The GM
 * turns the Warden's bar on, so every member is sent its sheet's hit points but not its sheet (services/sheetHp.ts),
 * polymorphs it and the hidden creature's sheet, which no member reads, damages the Warden in its form and gives it
 * temporary hit points there. A member who reads the Warden's hit points is
 * sent the form's two numbers beside the own ones they were sent already, never what the form is (its creature's name or
 * id, its source); nothing of the hidden one reaches a member; the same after a reload (the roster); and once the forms
 * end, the own hit points alone again.
 */
describe('a form taken by NPC sheets, one of them shown by its bar', () => {
  const FORM_NAME = `Thornback ${runId}`;
  /** The form's hit points: a member who reads the Warden's hit points reads these too. */
  const FORM_HP = 8871;
  /** The damage dealt in the form, and the temporary hit points taken in it. */
  const HIT = 5;
  const TEMP = 4;
  const formed = {} as Record<Who, Array<[string, unknown]>>;
  const roster = {} as Record<Member, unknown>;
  let creatureId = '';
  /** The Warden's own hit points as its sheet holds them when the form starts (the stretch's Fireball took some). */
  let own = { current: 0, max: 0, temp: 0 };
  type HpSent = { characterId: string; hp: Record<string, unknown> | null };
  const hpSends = (list: Array<[string, unknown]>, characterId: string) =>
    list.filter(([e, p]) => e === 'character.hp.updated' && (p as HpSent).characterId === characterId).map(([, p]) => p as HpSent);
  const formEvents = (list: Array<[string, unknown]>, characterId: string) =>
    list.filter(([e, p]) => e.startsWith('character.form.') && (p as { characterId?: string }).characterId === characterId);
  /** What this stretch adds for a member, each path read before it was listed: the form's two numbers, and that a form came and went on a sheet whose hit points they read. */
  const ALLOWED_FORM: Record<string, string[]> = {
    'character.hp.updated': ['hp.form.current', 'hp.form.max'],
    'character.form.started': ['characterId'],
    'character.form.ended': ['characterId'],
    // The Warden's token changes its picture with the form, and back (services/transform.ts): the map, the order, the refetch.
    'character.updated': ['characterId', 'tokensChanged'],
  };
  /** The GM turns the Warden's bar on or off as the token card does (routes/maps.ts): each member is sent its sheet's hit points, or `hp: null`. */
  const wardenBar = async (on: boolean) => {
    const gm = request.agent(app);
    expect((await gm.post('/api/auth/login').send({ email: email('gm'), password: TEST_PASSWORD })).status).toBe(200);
    expect((await gm.put(`/api/campaigns/${campaignId}/maps/${mapId}/tokens/warden`).send({ showHpBar: on })).status).toBe(200);
  };

  beforeAll(async () => {
    creatureId = (await prisma.creatureTemplate.create({
      data: {
        name: FORM_NAME, campaignId, gameSystem: 'FIFTH_EDITION', source: 'homebrew', challengeRating: '1', creatureType: 'Medium beast', imageUrl: null, size: { width: 1, height: 1 },
        statBlock: { ac: 13, hpMax: FORM_HP, speed: '40 ft.', abilities: { str: 12, dex: 15, con: 12, int: 3, wis: 12, cha: 6 } },
      },
    })).id;
    const hp = ((await prisma.character.findUniqueOrThrow({ where: { id: npcId } })).data as { hp: { current: number; maximum: number; temporary: number } }).hp;
    own = { current: hp.current, max: hp.maximum, temp: hp.temporary };
    await barrier();
    for (const who of WHO) heard[who] = [];
    // The bar first: every member is sent the Warden's own hit points, before any form.
    await wardenBar(true);
    await until(() => MEMBERS.every((who) => hpSends(heard[who], npcId).length > 0), 'the Warden\'s hit points on every member\'s socket');
    for (const characterId of [npcId, hiddenSheetId]) {
      expect(await ask('gm', 'character.form.start', { characterId, creatureId, source: { kind: 'spell', name: 'Polymorph' } })).toMatchObject({ ok: true });
    }
    const formHpTo = (who: Who) => hpSends(heard[who], npcId).some((p) => (p.hp?.form as { max?: number } | undefined)?.max === FORM_HP);
    await until(() => WHO.every(formHpTo) && of('gm', 'character.form.started').length >= 2, 'the forms\' hit points on every socket');
    // Damage in the form, then temporary hit points taken in it: each send carries the form's numbers, still nothing more.
    const lastForm = (who: Who) => hpSends(heard[who], npcId).at(-1)?.hp;
    sockets.gm.emit('character.hp.update', { characterId: npcId, delta: -HIT });
    await until(() => WHO.every((who) => (lastForm(who)?.form as { current?: number } | undefined)?.current === FORM_HP - HIT), 'the damage in the form on every socket');
    sockets.gm.emit('character.hp.temporary', { characterId: npcId, temporary: TEMP });
    await until(() => WHO.every((who) => lastForm(who)?.temp === TEMP), 'the temporary hit points in the form on every socket');
    // A reload: what the roster answers each member, the form's hit points among them.
    for (const who of MEMBERS) {
      const agent = request.agent(app);
      expect((await agent.post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
      roster[who] = (await agent.get(`/api/campaigns/${campaignId}/characters`).expect(200)).body;
    }
    for (const characterId of [npcId, hiddenSheetId]) expect(await ask('gm', 'character.form.revert', { characterId })).toMatchObject({ ok: true });
    await until(() => of('gm', 'character.form.ended').length >= 2 && MEMBERS.every((who) => !hpSends(heard[who], npcId).at(-1)?.hp?.form), 'the forms ended on every socket');
    await barrier();
    for (const who of WHO) formed[who] = [...heard[who]];
  });

  afterAll(async () => {
    await wardenBar(false);
    await prisma.activeEffect.deleteMany({ where: { campaignId, targetCharacterId: { in: [npcId, hiddenSheetId] } } });
    await prisma.creatureTemplate.deleteMany({ where: { id: creatureId } });
  });

  it('sends the GM what the form is and its hit points, so their absence below is meaningful', () => {
    const gm = JSON.stringify(formed.gm);
    for (const text of [FORM_NAME, creatureId, 'Polymorph', hiddenSheetId]) expect(gm).toContain(text);
    expect(hpSends(formed.gm, npcId).map((p) => p.hp?.form)).toContainEqual({ current: FORM_HP, max: FORM_HP });
  });

  it.each(MEMBERS)('%s receives no event and no field outside their allowlist', (who) => {
    const allowed = ALLOWED(false)[who];
    for (const [event, list] of Object.entries(ALLOWED_FORM)) allowed[event] = new Set([...(allowed[event] ?? []), ...list]);
    expect(outsideAllowlist(formed[who], allowed)).toEqual([]);
  });

  it.each(MEMBERS)('%s reads the Warden\'s form\'s two numbers beside the own ones, and never what the form is', (who) => {
    const sent = hpSends(formed[who], npcId);
    // The bar's send, the form's start, damage in it, temporary hit points taken in it, its end: the form's two numbers on
    // the sends while it stands, none before and after.
    const inForm = { current: FORM_HP - HIT, max: FORM_HP };
    expect(sent.map((p) => p.hp?.form ?? null)).toEqual([null, { current: FORM_HP, max: FORM_HP }, inForm, inForm, null]);
    // The own hit points beside them are those the bar sent before the form: the sheet's, unchanged; the temporary ones the character's.
    for (const p of sent) expect(p.hp).toMatchObject({ current: own.current, max: own.max });
    expect(sent.map((p) => p.hp?.temp)).toEqual([own.temp, own.temp, own.temp, TEMP, TEMP]);
    expect(formEvents(formed[who], npcId).map(([e, p]) => [e, p])).toEqual([['character.form.started', { characterId: npcId }], ['character.form.ended', { characterId: npcId }]]);
    const all = JSON.stringify(formed[who]);
    for (const text of [FORM_NAME, creatureId, 'Polymorph', NPC_NAME]) expect({ text, found: all.includes(text) }).toEqual({ text, found: false });
  });

  it.each(MEMBERS)('%s is told nothing of the hidden creature\'s form', (who) => {
    const all = JSON.stringify(formed[who]);
    expect(all).not.toContain(hiddenSheetId);
    expect(found(all, HIDDEN_FORMS)).toEqual([]);
  });

  it.each(MEMBERS)('%s reads the same after a reload: the roster holds the form\'s two numbers for the Warden alone', (who) => {
    const all = JSON.stringify(roster[who]);
    for (const text of [FORM_NAME, creatureId, 'Polymorph', hiddenSheetId]) expect({ text, found: all.includes(text) }).toEqual({ text, found: false });
    const sheets = (roster[who] as { tokenSheets?: Array<{ id: string; hp: Record<string, unknown> | null }> }).tokenSheets ?? [];
    expect(sheets.map((t) => t.id)).toEqual([npcId]);
    expect(sheets[0].hp).toEqual({ current: own.current, max: own.max, temp: TEMP, form: { current: FORM_HP - HIT, max: FORM_HP } });
  });
});

/**
 * Found by this sweep (2026-12-19) and fixed in #447: a GM trigger's or zone's save on a plain creature (a stat block, no
 * sheet) was rolled in the open, its save bonus in the expression ("1d20+23") and the trigger's DC in the label
 * ("Glyph · DC 27"), with `playersSeeTargetNumbers` off. services/effectClock.ts rollRowSave now makes it secret, the GM's
 * and the controlling player's, as a combat event keeps the same roll (services/combatEventView.ts readsSave).
 */
describe('a hidden trigger\'s save on a plain creature', () => {
  it.each(MEMBERS)('%s is sent neither its roll nor its DC, live or in the dice history', async (who) => {
    const live = firstStretch[who].filter(isTriggerSave);
    expect(firstStretch.gm.filter(isTriggerSave).length).toBeGreaterThan(0);
    expect(live.map(([, p]) => JSON.stringify(p))).toEqual([]);
    const agent = request.agent(app);
    expect((await agent.post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
    const { rolls } = (await agent.get(`/api/campaigns/${campaignId}/dice-rolls?limit=100`)).body as { rolls: Array<{ kind: string; purpose: string | null }> };
    expect(rolls.filter((r) => r.kind === 'save' && r.purpose?.includes(TRIGGER_NAME))).toEqual([]);
  });
});

/**
 * A hidden trap of the GM's (services/trapDetection.ts) with DCs nobody but the GM may read: Alice's wizard passes beside it, she asks
 * for the areas and names its id in every event about traps and areas; the GM disarms it, arms it and lets a failure go by. Then it is
 * found, and every member is sent a trap without one of its rules.
 */
describe('a hidden trap a player passes, then found', () => {
  const DETECT = 17;
  const DISPEL = 19;
  const DISABLE = 23;
  const LABEL = `Dart trap ${runId}`;
  // 9d10 is hexadecimal too: not within an id.
  const RULES: Forms = {
    'a dc': new RegExp(`Dc":(${DETECT}|${DISPEL}|${DISABLE})\\b`), 'a field of it': /detectDc|disableDc|dispelDc|"disabled"/, dice: /(?<![\w-])9d10(?![\w-])|"necrotic"/, condition: /"condition"|poisoned/, kind: /"undead"/, 'the save': /"saveDc":\d|"saveAbility":"con"/,
  };
  const quiet = {} as Record<Who, Array<[string, unknown]>>;
  const passing = {} as Record<Who, Array<[string, unknown]>>;
  /** What the one move beside the armed trap sent, and no more. */
  const beside = {} as Record<Who, Array<[string, unknown]>>;
  const shown = {} as Record<Who, Array<[string, unknown]>>;
  const guesses: Array<[string, Reply, Reply]> = [];
  let trapId = '';
  beforeAll(async () => {
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()), lightingEnabled: false, wallSegments: toJson([]) } });
    await barrier();
    const { x, y } = tokenCentre({ position: { x: 3, y: 3 }, size: { width: 1, height: 1 } }, FRAME);
    const placed = await ask('gm', 'area:add', { mapId, area: {
      kind: 'trigger', shape: 'cube', sizeFt: 5, anchorX: x, anchorY: y, label: LABEL, damage: '9d10', damageType: 'necrotic', saveAbility: 'con', saveDc: 21, condition: 'poisoned',
      triggerFiresOn: 'kind', triggerCreatureType: 'undead', hiddenFromPlayers: true, onceOnly: false, detectDc: DETECT, disableDc: DISABLE, magical: true, dispelDc: DISPEL,
    } });
    expect(placed).toMatchObject({ ok: true });
    trapId = placed.id!;
    // A passive nobody can read, so the GM is told.
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson({ characterName: 'Aldra' }) } });
    await barrier();
    for (const who of WHO) heard[who] = [];
    // One move far from it with the trap disabled, one near it armed: what the members hear of the two is compared.
    expect(await ask('gm', 'trap.state', { areaId: trapId, disabled: true })).toMatchObject({ ok: true });
    await move('pc', 1, 2);
    await barrier();
    for (const who of WHO) { quiet[who] = [...heard[who]]; heard[who] = []; }
    expect(await ask('gm', 'trap.state', { areaId: trapId, disabled: false })).toMatchObject({ ok: true });
    await move('pc', 2, 2);
    await until(() => of('gm', 'trap.noticed').length === 1, 'the GM\'s report');
    await barrier();
    for (const who of WHO) { passing[who] = [...heard[who]]; beside[who] = [...heard[who]]; }
    const nowhere = randomUUID();
    const tries: Array<[string, (areaId: string) => object]> = [
      ['trap.notice', (areaId) => ({ areaId })], ['trap.state', (areaId) => ({ areaId, hidden: false })], ['trap.disarm', (areaId) => ({ areaId, tokenId: 'pc', total: 99, how: 'tools', setsOff: true })],
      ['trap.sense', () => ({ tokenId: 'pc' })], ['area:remove', (areaId) => ({ mapId, areaId })], ['trigger.fire', (areaId) => ({ mapId, areaId, tokenId: 'pc' })], ['area.move', (areaId) => ({ mapId, areaId, to: { x: 100, y: 100 } })],
    ];
    for (const [event, payload] of tries) guesses.push([event, await ask('alice', event, payload(trapId)), await ask('alice', event, payload(nowhere))]);
    for (const total of [DISABLE - 1, DISABLE]) expect(await ask('gm', 'trap.disarm', { areaId: trapId, tokenId: 'pc', total, how: 'tools' })).toMatchObject({ ok: true, disabled: total === DISABLE });
    expect(await ask('gm', 'trap.sense', { tokenId: 'pc' })).toMatchObject({ ok: true });
    for (const who of WHO) { sockets[who].disconnect(); await join(who); await loadPage(who); }
    await barrier();
    const hiddenPart = Object.fromEntries(WHO.map((who) => [who, [...heard[who]]])) as Record<Who, Array<[string, unknown]>>;
    for (const who of WHO) { passing[who] = [...passing[who], ...hiddenPart[who]]; heard[who] = []; }
    expect(await ask('gm', 'trap.state', { areaId: trapId, hidden: false })).toMatchObject({ ok: true, hidden: false });
    for (const who of WHO) sockets[who].emit('areas:request', { mapId });
    await until(() => WHO.every((who) => of(who, 'areas:state').length > 0), 'the areas on every socket');
    await barrier();
    for (const who of WHO) shown[who] = [...heard[who]];
  });
  afterAll(async () => {
    await prisma.mapArea.deleteMany({ where: { id: trapId } });
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson(wizard()) } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()) } });
  });

  it('tells the GM of it, so its absence below is meaningful', () => {
    const gm = JSON.stringify(passing.gm);
    for (const text of [trapId, LABEL, `"detectDc":${DETECT}`, `"dispelDc":${DISPEL}`, 'trap.noticed']) expect(gm).toContain(text);
  });

  it.each(MEMBERS)('%s is sent neither its id, its name nor a number of it while it is hidden', (who) => {
    const text = JSON.stringify(passing[who]);
    for (const secret of [trapId, LABEL]) expect(text).not.toContain(secret);
    expect(found(text, RULES)).toEqual([]);
    // `magical` is a word of combat events too; elsewhere it would be the trap's.
    expect(passing[who].filter(([e, p]) => e !== 'combat.event' && JSON.stringify(p).includes('"magical"')).map(([e]) => e)).toEqual([]);
    expect(passing[who].filter(([e]) => e.startsWith('trap.') || e === 'area:added' || e === 'area:removed')).toEqual([]);
  });

  it.each(MEMBERS)('%s hears the same events of a move past it as of one with nothing to notice', (who) => {
    expect(beside[who].map(([e]) => e)).toEqual(quiet[who].map(([e]) => e));
  });

  it('answers Alice\'s guess at its id as it answers any other id', () => {
    for (const [event, real, none] of guesses) {
      expect({ event, ok: real.ok }).toEqual({ event, ok: false });
      expect({ event, real }).toEqual({ event, real: none });
    }
  });

  it.each(MEMBERS)('%s is sent the found trap by its place, shape, label and look, and none of its rules', (who) => {
    const areas = shown[who].flatMap(([e, p]) => (e === 'area:added' ? [(p as { area: { id: string } }).area] : e === 'areas:state' ? (p as { areas: Array<{ id: string }> }).areas : [])).filter((a) => a.id === trapId);
    expect(areas).toHaveLength(2);
    for (const area of areas) {
      expect(area).toMatchObject({ kind: 'trigger', label: LABEL, shape: 'cube', damage: null, triggerFiresOn: null, triggerCreatureType: null, onceOnly: true });
      expect(found(JSON.stringify(area), RULES)).toEqual([]);
      expect(area).not.toHaveProperty('magical');
    }
  });
});

/**
 * A hidden creature and the party come into each other's sight on a lit map (services/encounters.ts): a door between them is opened,
 * once with the setting off and once with it on. What the members hear of the two is the same, event for event. Then the GM opens the
 * fight with the creature still hidden: each player is asked for their own initiative and hears of nobody else.
 */
describe('a hidden creature that comes into sight of the party, and the fight opened with it', () => {
  const DOOR = randomUUID();
  const scenes = {} as Record<'off' | 'suggest', Record<Who, Array<[string, unknown]>>>;
  const opened = {} as Record<Who, Array<[string, unknown]>>;
  const refusals: unknown[] = [];
  let answer: unknown;
  let fight: ReturnType<typeof getState>;
  let before: Prisma.MapGetPayload<object>;
  const wanted = () => of('gm', 'encounter.spotted').length > 0;

  async function scene(encounters: 'off' | 'suggest'): Promise<void> {
    clearEncounters(campaignId);
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { encounters } } });
    // The PCs on one side of the door, the hidden creature alone on the other.
    await prisma.map.update({ where: { id: mapId }, data: {
      tokens: toJson(tokens().filter((t) => ['pc', 'bob', HIDDEN_TOKEN].includes(t.id)).map((t) => (t.id === HIDDEN_TOKEN ? { ...t, position: { x: 9, y: 2 } } : t))),
      lightingEnabled: true, globalIllumination: true, wallSegments: toJson([{ id: DOOR, x1: 300, y1: 0, x2: 300, y2: 600, type: 'door-closed' }]),
    } });
    await barrier();
    for (const who of WHO) heard[who] = [];
    sockets.gm.emit('wall:update', { mapId, segment: { id: DOOR, x1: 300, y1: 0, x2: 300, y2: 600, type: 'door-open' } });
    await until(() => WHO.every((who) => of(who, 'wall:updated').length > 0), 'the door on every socket');
    if (encounters === 'suggest') await until(wanted, 'the GM\'s encounter');
    await backgroundWork.finished();
    await barrier();
    scenes[encounters] = Object.fromEntries(WHO.map((who) => [who, heard[who].filter(([, p]) => !String((p as { label?: string } | null)?.label ?? '').startsWith('barrier '))])) as Record<Who, Array<[string, unknown]>>;
  }

  beforeAll(async () => {
    before = await prisma.map.findUniqueOrThrow({ where: { id: mapId } });
    fight = structuredClone(getState(campaignId));
    clearState(campaignId);
    await scene('off');
    await scene('suggest');
    const { encounterId } = of('gm', 'encounter.spotted')[0] as { encounterId: string };
    for (const who of ['alice', 'spec'] as const) {
      for (const [event, payload] of [['encounter.start', { mapId, tokenIds: [HIDDEN_TOKEN] }], ['encounter.dismiss', { encounterId }], ['encounter.reset', {}], ['initiative.ask.all', {}]] as const) refusals.push(await ask(who, event, payload));
    }
    // What a page asks for as it comes back, the encounter still open.
    await askState('initiative.request_state', 'initiative.state');
    for (const who of MEMBERS) scenes.suggest[who] = [...scenes.suggest[who], ...heard[who].filter(([e]) => e.startsWith('encounter'))];
    for (const who of WHO) heard[who] = [];
    answer = await ask('gm', 'encounter.start', { mapId, tokenIds: ['pc', 'bob', HIDDEN_TOKEN] });
    await backgroundWork.finished();
    await barrier();
    for (const who of WHO) opened[who] = [...heard[who]];
  });

  afterAll(async () => {
    clearEncounters(campaignId);
    clearState(campaignId);
    setState(campaignId, fight);
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: {} } });
    const { tokens: was, wallSegments, lightingEnabled, globalIllumination } = before;
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(was), wallSegments: toJson(wallSegments), lightingEnabled, globalIllumination } });
  });

  it('tells the GM who meets whom, so its absence below is meaningful', () => {
    expect(scenes.off.gm.filter(([e]) => e.startsWith('encounter'))).toEqual([]);
    const spotted = scenes.suggest.gm.filter(([e]) => e === 'encounter.spotted').map(([, p]) => p as { pairs: Array<{ creature: object; character: { tokenId: string } }> });
    expect(spotted).toHaveLength(1);
    expect(spotted[0].pairs.map((p) => p.character.tokenId).sort()).toEqual(['bob', 'pc']);
    expect(spotted[0].pairs[0].creature).toEqual({ tokenId: HIDDEN_TOKEN, name: HIDDEN_NAME, hidden: true });
    expect(answer).toMatchObject({ ok: true, added: ['pc', 'bob', HIDDEN_TOKEN], rolls: [{ tokenIds: [HIDDEN_TOKEN] }], asked: ['pc', 'bob'], failed: [] });
  });

  it.each(MEMBERS)('%s hears the same events, as often, as with the setting off', (who) => {
    expect(scenes.suggest[who].map(([e]) => e)).toEqual(scenes.off[who].map(([e]) => e));
    expect(found(JSON.stringify(scenes.suggest[who]), HIDDEN_FORMS)).toEqual([]);
  });

  it('refuses who is no GM with one answer', () => {
    expect(new Set(refusals.map((r) => JSON.stringify(r)))).toEqual(new Set([JSON.stringify({ ok: false, error: 'Only the DM can do that with an encounter' })]));
  });

  it.each(MEMBERS)('%s hears of the opened fight their own ask alone, and nothing of the hidden creature', (who) => {
    const own = { alice: ['pc'], bob: ['bob'], carl: [], spec: [] }[who];
    expect(opened[who].filter(([e]) => e === 'initiative.ask').map(([, p]) => p)).toEqual(own.map((tokenId) => ({ tokens: [{ tokenId, mapId, bonus: expect.any(Number) }] })));
    expect([...new Set(opened[who].map(([e]) => e))].filter((e) => !['dice.rolled', 'initiative.state', 'initiative.ask'].includes(e))).toEqual([]);
    expect(opened[who].filter(([e, p]) => e === 'dice.rolled' && !String((p as { label?: string }).label ?? '').startsWith('barrier '))).toEqual([]);
    expect(found(JSON.stringify(opened[who]), HIDDEN_FORMS)).toEqual([]);
  });
});

/**
 * The same hidden creature near the party behind a shut door (services/encounters.ts `encounter.near`), then its attack before any fight
 * (`encounter.attack`): the GM is told of both, the members of neither, and of the door they hear as often as with the hint off.
 */
describe('a hidden creature near the party, and its attack before the fight', () => {
  const DOOR = { id: randomUUID(), x1: 300, y1: 0, x2: 300, y2: 600 };
  const scenes = {} as Record<'off' | 'suggest', Record<Who, Array<[string, unknown]>>>;
  const struck = {} as Record<Who, Array<[string, unknown]>>;
  let fight: ReturnType<typeof getState>;
  let before: Prisma.MapGetPayload<object>;
  const snap = () => Object.fromEntries(WHO.map((who) => [who, heard[who].filter(([, p]) => !String((p as { label?: string } | null)?.label ?? '').startsWith('barrier '))])) as Record<Who, Array<[string, unknown]>>;

  async function scene(encountersNear: 'off' | 'suggest'): Promise<void> {
    clearEncounters(campaignId);
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { encountersNear } } });
    await prisma.map.update({ where: { id: mapId }, data: {
      tokens: toJson(tokens().filter((t) => ['pc', 'bob', HIDDEN_TOKEN].includes(t.id)).map((t) => (t.id === HIDDEN_TOKEN ? { ...t, position: { x: 9, y: 2 } } : t))),
      lightingEnabled: true, globalIllumination: true, wallSegments: toJson([{ ...DOOR, type: 'door-closed' }]),
    } });
    await barrier();
    for (const who of WHO) heard[who] = [];
    sockets.gm.emit('wall:update', { mapId, segment: { ...DOOR, type: 'door-locked' } });
    await until(() => of('gm', 'wall:updated').length > 0, 'the door');
    if (encountersNear === 'suggest') await until(() => of('gm', 'encounter.near').length > 0, 'the hint');
    await backgroundWork.finished();
    await askState('initiative.request_state', 'initiative.state');
    scenes[encountersNear] = snap();
  }

  beforeAll(async () => {
    before = await prisma.map.findUniqueOrThrow({ where: { id: mapId } });
    fight = structuredClone(getState(campaignId));
    clearState(campaignId);
    await scene('off');
    await scene('suggest');
    for (const who of WHO) heard[who] = [];
    await ask('gm', 'stealth.roll', { tokenId: HIDDEN_TOKEN, bonus: 5 });
    expect(await ask('gm', 'combat.request', { mapId, kind: 'attack', actorTokenId: HIDDEN_TOKEN, targetTokenId: 'bob', roll: { expression: '1d20-30' } })).toMatchObject({ ok: true });
    await until(() => of('gm', 'encounter.attack').length > 0, 'the attack');
    await barrier();
    Object.assign(struck, snap());
  });

  afterAll(async () => {
    await ask('gm', 'stealth.clear', {});
    clearEncounters(campaignId);
    clearState(campaignId);
    setState(campaignId, fight);
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: {} } });
    const { tokens: was, wallSegments, lightingEnabled, globalIllumination } = before;
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(was), wallSegments: toJson(wallSegments), lightingEnabled, globalIllumination } });
  });

  it('tells the GM, so its absence below is meaningful', () => {
    expect(scenes.off.gm.filter(([e]) => e.startsWith('encounter'))).toEqual([]);
    const near = scenes.suggest.gm.filter(([e]) => e === 'encounter.near');
    expect(near).toHaveLength(2);
    expect(near[0][1]).toMatchObject({ groups: [{ creatures: [{ tokenId: HIDDEN_TOKEN, name: HIDDEN_NAME, hidden: true }] }] });
    expect(struck.gm.filter(([e]) => e === 'encounter.attack').map(([, p]) => p)).toEqual([{ mapId, attacker: { tokenId: HIDDEN_TOKEN, name: HIDDEN_NAME }, target: { tokenId: 'bob', name: expect.any(String) } }]);
  });

  it.each(MEMBERS)('%s hears the same as without the hint, and nothing of the creature or that it attacked before a fight', (who) => {
    expect(scenes.suggest[who].map(([e]) => e)).toEqual(scenes.off[who].map(([e]) => e));
    expect([...scenes.suggest[who], ...struck[who]].filter(([e]) => /^(encounter|stealth)\./.test(e))).toEqual([]);
    expect(found(JSON.stringify([scenes.suggest[who], struck[who]]), HIDDEN_FORMS)).toEqual([]);
  });
});

/**
 * What happened before a fight (services/nightWatch.ts, travelPace.ts, 2027-01-02): a night an encounter broke off, the pace of a travel, and the
 * hidden creature as it comes into sight of a running fight and joins it. The GM is told of each; the members of none, live or as a page joins,
 * but for who is put to sleep once the fight runs.
 */
describe('a broken night, the travel pace and a second group in a fight', () => {
  const DOOR = { id: randomUUID(), x1: 300, y1: 0, x2: 300, y2: 600 };
  const ROW = `Night raid ${runId}`;
  const TOLD = /^(encounter|travel|rest\.night|rest\.offer|effect\.hook|stealth)/;
  const calm = {} as Record<Who, Array<[string, unknown]>>;
  const joined = {} as Record<Who, Array<[string, unknown]>>;
  const refusals: unknown[] = [];
  let fight: ReturnType<typeof getState>;
  let before: Prisma.MapGetPayload<object>;
  const snap = (into: typeof calm) => { for (const who of WHO) { into[who] = [...heard[who]]; heard[who] = []; } };

  beforeAll(async () => {
    before = await prisma.map.findUniqueOrThrow({ where: { id: mapId } });
    fight = structuredClone(getState(campaignId));
    clearState(campaignId);
    clearEncounters(campaignId);
    await prisma.campaignTable.create({ data: { campaignId, name: 'Random encounters', die: 'd6', rows: toJson([{ from: 1, to: 6, text: ROW }]) } });
    await prisma.map.update({ where: { id: mapId }, data: {
      tokens: toJson(tokens().filter((t) => ['pc', 'bob', HIDDEN_TOKEN].includes(t.id)).map((t) => (t.id === HIDDEN_TOKEN ? { ...t, position: { x: 9, y: 2 } } : t))),
      lightingEnabled: true, globalIllumination: true, wallSegments: toJson([{ ...DOOR, type: 'door-closed' }]),
    } });
    await barrier();
    for (const who of WHO) heard[who] = [];
    await setPace(campaignId, 'slow');
    for (const who of WHO) sockets[who].emit('initiative.request_state');
    await until(() => of('gm', 'travel.pace').length > 1, 'the pace, live and again');
    expect(await ask('gm', 'time.pass', { rest: 'long', anyway: true, watch: [[wizardId]] })).toMatchObject({ ok: true, night: { asleep: [{ characterId: bobPcId }] } });
    for (const who of WHO) sockets[who].emit('initiative.request_state');
    await until(() => of('gm', 'rest.night').length > 1, 'the night, live and again');
    for (const who of MEMBERS) refusals.push(await ask(who, 'rest.wake', { characterId: bobPcId, tokenId: who === 'alice' ? 'pc' : 'bob' }), await ask(who, 'travel.pace.clear', {}));
    await backgroundWork.finished();
    await barrier();
    snap(calm);

    await ask('gm', 'encounter.start', { mapId, tokenIds: ['pc', 'bob'] });
    sockets.gm.emit('initiative.start');
    await until(() => getState(campaignId).active && WHO.every((who) => of(who, 'effects.state').length > 0), 'the fight, and who sleeps in it');
    await backgroundWork.finished();
    sockets.gm.emit('wall:update', { mapId, segment: { ...DOOR, type: 'door-open' } });
    await until(() => of('gm', 'encounter.spotted').length > 0, 'the second group');
    expect(await ask('gm', 'encounter.join', { mapId, tokenIds: [HIDDEN_TOKEN] })).toMatchObject({ ok: true, added: [HIDDEN_TOKEN], rolls: [{ tokenIds: [HIDDEN_TOKEN] }] });
    await backgroundWork.finished();
    await barrier();
    snap(joined);
  });

  afterAll(async () => {
    sockets.gm.emit('initiative.end');
    await until(() => !getState(campaignId).active, 'the end of the fight');
    await backgroundWork.finished();
    clearEncounters(campaignId);
    clearState(campaignId);
    setState(campaignId, fight);
    await prisma.campaignTable.deleteMany({ where: { campaignId } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { beforeFight: Prisma.DbNull } });
    await prisma.activeEffect.deleteMany({ where: { campaignId, effect: { path: ['name'], equals: 'Asleep' } } });
    const bob = await prisma.character.findUniqueOrThrow({ where: { id: bobPcId } });
    await prisma.character.update({ where: { id: bobPcId }, data: { data: toJson({ ...(bob.data as object), conditions: [] }) } });
    const { tokens: was, wallSegments, lightingEnabled, globalIllumination } = before;
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(was), wallSegments: toJson(wallSegments), lightingEnabled, globalIllumination } });
  });

  it('are told to the GM, so their absence below is meaningful', () => {
    const events = calm.gm.map(([e]) => e);
    expect(events).toEqual(expect.arrayContaining(['travel.pace', 'rest.night', 'effect.hook']));
    expect(JSON.stringify(calm.gm)).toContain(ROW);
    expect(joined.gm.filter(([e]) => e === 'encounter.spotted').map(([, p]) => p)).toEqual([expect.objectContaining({ duringFight: true })]);
  });

  it.each(MEMBERS)('%s is told nothing of the night, the pace or the creature', (who) => {
    expect([...calm[who], ...joined[who]].filter(([e]) => TOLD.test(e))).toEqual([]);
    expect(JSON.stringify(calm[who])).not.toMatch(/asleep":|Asleep/);
    expect(JSON.stringify([calm[who], joined[who]])).not.toContain(ROW);
    expect(found(JSON.stringify([calm[who], joined[who]]), HIDDEN_FORMS)).toEqual([]);
  });

  it('answers every member alike, whoever sleeps', () => {
    expect(new Set(refusals.map((r) => JSON.stringify(r)))).toEqual(new Set([{ ok: false, error: 'That creature is not asleep' }, { ok: false, error: 'Only the DM can clear the travel pace' }].map((r) => JSON.stringify(r))));
  });
});

/**
 * A chase (services/chase.ts, 2027-01-02): Aldra and Brannoc flee from the orc and the hidden creature.
 * The same chase runs twice, without and with that one, the DM's notes and what is coming: the members hear the same of both, live and as a page joins.
 */
describe('a chase with a hidden hunter, notes and something in the way', () => {
  const NOTE = `Ambush ${runId}`;
  const IN_THE_WAY = `Collapsed bridge ${runId}`;
  // A chase goes by the token's name, never its sheet's.
  const KEPT: Forms = { 'token name': HIDDEN_FORMS['token name'], 'token id': HIDDEN_FORMS['token id'], note: new RegExp(NOTE), coming: new RegExp(IN_THE_WAY) };
  const SENT = ['id', 'round', 'currentId', 'turnId', 'undo', ...['id', 'name', 'side', 'state', 'tokenId'].map((f) => `participants[].${f}`), ...['flees', 'follows', 'feet'].map((f) => `distances[].${f}`)];
  const OWN = ['mine', 'speed.kind', 'speed.feet', 'speeds', 'speeds.walk', 'turn.moved', 'turn.sprints', 'turn.lost', 'turn.acted', 'feetLeft', 'freeSprints', 'sprints', 'exhaustion', 'initiative', 'owed'].map((f) => `participants[].${f}`);
  const scenes: Record<'plain' | 'kept', Record<Who, Array<[string, unknown]>>> = { plain: {} as never, kept: {} as never };
  const reloaded = {} as Record<Who, Array<[string, unknown]>>;
  let fight: ReturnType<typeof getState>;
  const of = (list: Array<[string, unknown]>) => list.filter(([e]) => e === 'chase.state').map(([, p]) => (p as { chase: Record<string, unknown> | null }).chase);

  async function run(which: 'plain' | 'kept'): Promise<void> {
    await barrier();
    for (const who of WHO) heard[who] = [];
    const hidden = which === 'kept';
    const { id: table } = await prisma.campaignTable.create({ data: { campaignId, name: 'In the way', die: 'd4', rows: toJson([{ from: 1, to: 4, text: IN_THE_WAY, gives: { hindrance: { check: { kind: 'save', ability: 'dex', dc: 19 }, feet: 15 } } }]) } });
    expect(await ask('gm', 'chase.start', {
      participants: [{ tokenId: 'pc', side: 'flees', initiative: 9 }, { tokenId: 'bob', side: 'flees', initiative: 8 }, { tokenId: 'orc', side: 'follows', initiative: 7 }, ...(hidden ? [{ tokenId: HIDDEN_TOKEN, side: 'follows', initiative: 1 }] : [])],
      ...(hidden && { note: NOTE, table }),
    })).toMatchObject({ ok: true });
    const now = async () => (await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId }, select: { chase: true } })).chase as unknown as { now: { currentId: string; turnId: string; participants: Array<{ id: string; tokenId: string }> } };
    const { now: { currentId, turnId, participants } } = await now();
    if (hidden) {
      const lurker = participants.find((p) => p.tokenId === HIDDEN_TOKEN)!.id;
      expect(await ask('gm', 'chase.edit', { participantId: lurker, patch: { note: NOTE, sprints: 4, edge: { mode: 'advantage', why: NOTE } } })).toMatchObject({ ok: true });
    }
    expect(await ask('alice', 'chase.move', { participantId: currentId, turnId, sprint: true, feet: 50 })).toMatchObject({ ok: true });
    expect(await ask('alice', 'chase.endTurn', { turnId })).toMatchObject({ ok: true });
    if (hidden) expect(await ask('gm', 'chase.complication', {})).toMatchObject({ ok: true, text: IN_THE_WAY });
    await backgroundWork.finished();
    await barrier();
    for (const who of WHO) scenes[which][who] = [...heard[who]];
    if (!hidden) {
      await ask('gm', 'chase.end', {});
      await prisma.campaignTable.deleteMany({ where: { campaignId } });
      return;
    }
    for (const who of WHO) { heard[who] = []; sockets[who].emit('chase.request_state'); }
    await until(() => WHO.every((who) => of(heard[who]).length > 0), 'the chase again');
    await barrier();
    for (const who of WHO) reloaded[who] = [...heard[who]];
  }

  beforeAll(async () => {
    fight = structuredClone(getState(campaignId));
    clearState(campaignId);
    await prisma.map.update({ where: { id: mapId }, data: { lightingEnabled: false, tokens: toJson(tokens()) } });
    await run('plain');
    await run('kept');
  });

  afterAll(async () => {
    await ask('gm', 'chase.end', {});
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()) } });
    await prisma.campaignTable.deleteMany({ where: { campaignId } });
    clearState(campaignId);
    setState(campaignId, fight);
  });

  it('a creature whose token is gone is unknown until the GM shows it, and then by no name its token hid', async () => {
    await ask('gm', 'chase.end', {});
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().map((t) => (t.id === HIDDEN_TOKEN ? { ...t, visible: true, nameHidden: true } : t))) } });
    await ask('gm', 'chase.start', { participants: [{ tokenId: 'pc', side: 'flees' }, { tokenId: 'orc', side: 'follows' }, { tokenId: HIDDEN_TOKEN, side: 'follows' }] });
    const names = (who: Who) => (of(heard[who]).at(-1)?.participants as Array<{ name: string }> | undefined)?.map((p) => p.name);
    await barrier();
    for (const who of MEMBERS) expect(names(who)).toEqual(['Aldra', 'Orc', 'Unknown creature']);
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().filter((t) => t.id !== HIDDEN_TOKEN)) } });
    const lurker = (of(heard.gm).at(-1)!.participants as Array<{ id: string; tokenId: string }>).find((p) => p.tokenId === HIDDEN_TOKEN)!.id;
    await ask('gm', 'chase.edit', { note: 'its token is gone' });
    await barrier();
    for (const who of MEMBERS) expect(names(who)).toEqual(['Aldra', 'Orc']);
    await ask('gm', 'chase.edit', { participantId: lurker, patch: { shown: true } });
    await barrier();
    for (const who of MEMBERS) {
      expect(names(who)).toEqual(['Aldra', 'Orc', 'Unknown creature']);
      // Its token stood in sight before, so its id is no news.
      expect(found(JSON.stringify(heard[who]), { 'token name': HIDDEN_FORMS['token name'], 'sheet name': HIDDEN_FORMS['sheet name'] })).toEqual([]);
    }
  });

  it('is told to the GM whole, so what is missing below is meaningful', () => {
    expect(found(JSON.stringify(scenes.kept.gm), KEPT)).toEqual(every(KEPT));
    expect(found(JSON.stringify(reloaded.gm), KEPT)).toEqual(every(KEPT));
  });

  it.each(MEMBERS)('%s is sent who they know of and no more, and hears nothing more often for the rest', (who) => {
    for (const list of [scenes.kept[who], reloaded[who]]) expect(found(JSON.stringify(list), { ...HIDDEN_FORMS, ...KEPT })).toEqual([]);
    const events = (list: Array<[string, unknown]>) => list.map(([e]) => e);
    expect(events(scenes.kept[who])).toEqual(events(scenes.plain[who]));
    const states = [...of(scenes.kept[who]), ...of(reloaded[who])];
    expect(states.length).toBeGreaterThan(1);
    const may = new Set([...SENT, ...(who === 'alice' || who === 'bob' ? OWN : [])]);
    expect([...new Set(states.flatMap((s) => paths(s)))].filter((p) => !may.has(p))).toEqual([]);
    for (const s of states) {
      const taking = s!.participants as Array<Record<string, unknown>>;
      expect(taking.map((p) => p.name)).toEqual(['Aldra', 'Brannoc', 'Orc']);
      const own = { alice: 'Aldra', bob: 'Brannoc' }[who as string];
      expect(taking.filter((p) => 'speed' in p || 'sprints' in p || 'exhaustion' in p || p.mine).map((p) => p.name)).toEqual(own ? [own] : []);
      // Whose turn it is names theirs alone.
      if (s!.turnId) expect(taking.find((p) => p.id === s!.currentId)?.name).toBe(own);
    }
  });

  it('what is in the way goes with the check once it is met, to the player of the one it meets alone', async () => {
    await ask('gm', 'chase.end', {});
    const table = (await prisma.campaignTable.findFirstOrThrow({ where: { campaignId }, select: { id: true } })).id;
    expect(await ask('gm', 'chase.start', { participants: [{ tokenId: 'pc', side: 'flees', initiative: 9 }, { tokenId: 'bob', side: 'flees', initiative: 8 }, { tokenId: 'orc', side: 'follows', initiative: 7 }], table })).toMatchObject({ ok: true });
    await barrier();
    for (const who of WHO) heard[who] = [];
    const now = (await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId }, select: { chase: true } })).chase as unknown as { now: { participants: Array<{ id: string; tokenId: string }> } };
    const { stepId } = await ask('gm', 'chase.complication', { participantId: now.now.participants.find((p) => p.tokenId === 'bob')!.id }) as unknown as { stepId: string };
    await barrier();
    for (const who of MEMBERS) expect(JSON.stringify(heard[who])).not.toContain(IN_THE_WAY);
    expect(await ask('gm', 'chase.settle', { stepId, ask: true })).toMatchObject({ ok: true });
    await barrier();
    const prompts = (who: Who) => heard[who].filter(([e]) => e === 'check.prompt').map(([, p]) => p as Record<string, unknown>);
    for (const who of MEMBERS) expect([who, prompts(who).map((p) => p.text)]).toEqual([who, who === 'bob' ? [IN_THE_WAY] : []]);
    // The DC is the DM's.
    expect(prompts('bob')[0]).not.toHaveProperty('dc');
  });
});

/**
 * Traps with a place in the initiative order (services/trapTurns.ts, 2027-01-01): one the players see and one they do not, with
 * only the hidden creature in it. That they act, when and how often is the DMs' alone, live and as a page joins; the hidden one
 * is sent to nobody else though it acts, as that would tell of itself and of the creature.
 */
describe('traps that act in the initiative order', () => {
  const SHOWN_TRAP = `Swinging Axe ${runId}`;
  const KEPT_TRAP = `Acid Spout ${runId}`;
  const TURN: Forms = { place: /turnOrder|trapRounds/, card: /trigger\.|"acts"/, count: /"initiative":37\b/, kept: new RegExp(KEPT_TRAP) };
  const shot = {} as Record<Who, Array<[string, unknown]>>;
  let fight: ReturnType<typeof getState>;

  beforeAll(async () => {
    fight = getState(campaignId);
    clearState(campaignId);
    await prisma.triggerCard.deleteMany({ where: { campaignId } });
    const at: Record<string, [number, number]> = { orc: [5, 5], [HIDDEN_TOKEN]: [9, 9] };
    await prisma.map.update({ where: { id: mapId }, data: { lightingEnabled: false, wallSegments: toJson([]), tokens: toJson(tokens().map((t) => ({ ...t, position: at[t.id] ? { x: at[t.id][0], y: at[t.id][1] } : { x: 1, y: 1 } }))) } });
    await barrier();
    for (const who of WHO) heard[who] = [];
    for (const [label, x, hiddenFromPlayers] of [[SHOWN_TRAP, 5, false], [KEPT_TRAP, 9, true]] as const) {
      const centre = tokenCentre({ position: { x, y: x }, size: { width: 1, height: 1 } }, FRAME);
      expect(await ask('gm', 'area:add', { mapId, area: { kind: 'trigger', shape: 'cube', sizeFt: 5, anchorX: centre.x, anchorY: centre.y, label, onceOnly: false, hiddenFromPlayers, turnOrder: { initiative: 37, actions: 2 } } })).toMatchObject({ ok: true });
    }
    setState(campaignId, { active: false, round: 0, currentTokenId: null, combatants: ['orc', 'pc'].map((tokenId, i) => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative: 12 - i, hp: null, type: 'npc', disposition: null, characterId: tokenId === 'pc' ? wizardId : null })) });
    expect(await ask('gm', 'initiative.start', {})).toMatchObject({ ok: true });
    await until(() => of('gm', 'trigger.fired').length === 4, 'the cards');
    for (const who of WHO) { sockets[who].disconnect(); await join(who); await loadPage(who); }
    await barrier();
    for (const who of WHO) shot[who] = [...heard[who]];
  });
  afterAll(async () => {
    putState(campaignId, fight);
    await prisma.triggerCard.deleteMany({ where: { campaignId } });
    await prisma.mapArea.deleteMany({ where: { mapId, label: { in: [SHOWN_TRAP, KEPT_TRAP] } } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()) } });
  });

  it('the GM is sent the places and the cards, so their absence is meaningful', () => {
    expect(found(JSON.stringify(shot.gm), { ...TURN, place: /turnOrder/ })).toEqual(every(TURN));
  });

  it.each(MEMBERS)('%s is sent the shown trap alone, and not that it acts', (who) => {
    expect(JSON.stringify(shot[who])).toContain(SHOWN_TRAP);
    expect(found(JSON.stringify(shot[who]), TURN)).toEqual([]);
  });
});

/**
 * A trap the players have on their map shoots darts (services/trapAttacks.ts): one hits the orc everybody sees, one the hidden
 * creature. Every die shows its highest face, so both are critical hits. The members are told of the orc's damage alone.
 */
describe('a shown trap whose darts hit a creature the players see and a hidden one', () => {
  const LABEL = `Dart wall ${runId}`;
  const BONUS = 19;
  const SAVE_DC = 29;
  const ESCAPE = 27;
  const RULES: Forms = {
    'an attack': /"attacks?":[[{]|"kind":"attack"|1d20\+19|"rangeFt"/, 'a bonus': new RegExp(`\\+${BONUS}\\b|"bonus":${BONUS}\\b`), 'a dc': new RegExp(`"(dc|saveDc|escapeDc)":(${SAVE_DC}|${ESCAPE})\\b|DC (${SAVE_DC}|${ESCAPE})\\b`),
    'a field of it': /"(attack|extraDamage|extraDamageType|damageOnSave|extraDamageOnSave|conditionAlways|escapeDc|escapeAbility|escape|extra|fallFt)":/,
  };
  const shot = {} as Record<Who, Array<[string, unknown]>>;
  let trapId = '';
  let pitId = '';
  let history = '';
  let before: { playersSeeTargetNumbers: boolean };
  beforeAll(async () => {
    const { automation, playersSeeTargetNumbers } = await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId } });
    before = { playersSeeTargetNumbers };
    // Off, so the DC to get free is no target number the table is shown (services/effects.ts escapeTold).
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'auto', attackDamage: 'auto' }, playersSeeTargetNumbers: false } });
    // The orc beside the hidden creature, everyone else out of the darts' range.
    await prisma.map.update({ where: { id: mapId }, data: { lightingEnabled: false, wallSegments: toJson([]), tokens: toJson(tokens().map((t) => ({ ...t, position: { orc: { x: 10, y: 9 }, [HIDDEN_TOKEN]: { x: 10, y: 10 }, pc: { x: 1, y: 1 }, bob: { x: 2, y: 1 } }[t.id] ?? t.position }))) } });
    const { x, y } = tokenCentre({ position: { x: 9, y: 10 }, size: { width: 1, height: 1 } }, FRAME);
    await barrier();
    for (const who of WHO) heard[who] = [];
    const placed = await ask('gm', 'area:add', { mapId, area: {
      kind: 'trigger', shape: 'cube', sizeFt: 5, anchorX: x, anchorY: y, label: LABEL, onceOnly: false, magical: false, attack: { bonus: BONUS, count: 2, targets: 'random', rangeFt: 10 },
      damage: '1d4', damageType: 'piercing', damageOnSave: 'full', extraDamage: '2d10', extraDamageType: 'poison', extraDamageOnSave: 'half', saveAbility: 'con', saveDc: SAVE_DC, conditionAlways: 'restrained', escapeDc: ESCAPE, escapeAbility: 'str',
    } });
    expect(placed).toMatchObject({ ok: true });
    trapId = placed.id!;
    const pit = await ask('gm', 'area:add', { mapId, area: { kind: 'trigger', shape: 'cube', sizeFt: 5, anchorX: 25, anchorY: 25, label: `${LABEL} pit`, onceOnly: false, magical: false, fallFt: 40 } });
    expect(pit).toMatchObject({ ok: true });
    pitId = pit.id!;
    expect(await ask('gm', 'trigger.fire', { mapId, areaId: trapId, tokenId: null })).toMatchObject({ ok: true });
    await until(() => of('gm', 'trigger.fired').length === 1, 'the GM\'s card');
    const real = Math.random;
    let nth = 0;
    const random = jest.spyOn(Math, 'random').mockImplementation(() => {
      const caller = (new Error().stack ?? '').split('\n').slice(1).find((line) => !/jest-mock|integration\.test/.test(line)) ?? '';
      return /trapAttacks\.ts/.test(caller) ? [0.1, 0.9][nth++ % 2] : /dice-parser/.test(caller) ? 0.9999 : real();
    });
    try {
      expect(await ask('gm', 'trigger.resolve', { id: (of('gm', 'trigger.fired')[0] as { id: string }).id, choice: 'resolve' })).toMatchObject({ ok: true });
      await until(() => of('gm', 'area.damage').length === 2, 'both hits');
    } finally {
      random.mockRestore();
    }
    for (const who of WHO) { sockets[who].disconnect(); await join(who); await loadPage(who); }
    await barrier();
    for (const who of WHO) shot[who] = [...heard[who]];
    const agent = request.agent(app);
    expect((await agent.post('/api/auth/login').send({ email: email('alice'), password: TEST_PASSWORD })).status).toBe(200);
    history = JSON.stringify(((await agent.get(`/api/campaigns/${campaignId}/dice-rolls?limit=100`)).body as { rolls: Array<{ purpose: string | null }> }).rolls.filter((r) => r.purpose?.includes(LABEL)));
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: toJson(automation) } });
  });
  afterAll(async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: before });
    await prisma.mapArea.deleteMany({ where: { id: { in: [trapId, pitId] } } });
    await prisma.activeEffect.deleteMany({ where: { campaignId, effect: { path: ['name'], equals: LABEL } } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()) } });
  });
  const rolls = (who: Who) => shot[who].filter(([e, p]) => e.startsWith('dice.rolled') && JSON.stringify(p).includes(LABEL)).map(([, p]) => p as { kind: string; characterName: string });

  it('tells the GM of both attacks, so their absence below is meaningful', () => {
    const resolved = shot.gm.find(([e]) => e === 'trigger.resolved')![1] as { attacks: Array<{ tokenId: string; outcome: string }> };
    expect(resolved.attacks.map((a) => [a.tokenId, a.outcome]).sort()).toEqual([[HIDDEN_TOKEN, 'hit'], ['orc', 'hit']].sort());
    expect(found(JSON.stringify(shot.gm), RULES)).toEqual(every(RULES));
    expect(rolls('gm').filter((r) => r.kind === 'attack')).toHaveLength(2);
  });

  it.each(MEMBERS)('%s is told of one hit, and neither of an attack, a bonus, a DC nor the hidden creature', (who) => {
    expect(rolls(who).filter((r) => r.kind === 'damage').map((r) => r.characterName)).toEqual(['Orc']);
    expect(rolls(who).filter((r) => r.kind === 'attack')).toEqual([]);
    // A page is sent the open combat events of the tests before again, attacks among them.
    const telling = shot[who].filter(([e, p]) => e !== 'combat.event' && found(JSON.stringify(p), RULES).length > 0).map(([e, p]) => [e, found(JSON.stringify(p), RULES)]);
    expect(telling).toEqual([]);
    expect(JSON.stringify(shot[who].filter(([e]) => e === 'combat.event'))).not.toContain(LABEL);
    expect(found(JSON.stringify(shot[who]), HIDDEN_FORMS)).toEqual([]);
    expect(shot[who].filter(([e]) => e.startsWith('trigger.') || e === 'area.damage')).toEqual([]);
  });

  it.each(MEMBERS)('%s has the trap on the map by its place, shape, label and look', (who) => {
    const areas = shot[who].flatMap(([e, p]) => (e === 'area:added' ? [(p as { area: { id: string } }).area] : e === 'areas:state' ? (p as { areas: Array<{ id: string }> }).areas : [])).filter((a) => a.id === trapId);
    expect(areas.length).toBeGreaterThan(1);
    for (const area of areas) expect(area).toMatchObject({ kind: 'trigger', label: LABEL, damage: null, damageType: null, saveAbility: null, saveDc: null });
  });

  it('shows a pit beside it to the GM with its depth, and to nobody else', () => {
    const pits = (who: Who) => shot[who].flatMap(([e, p]) => (e === 'area:added' ? [(p as { area: { id: string } }).area] : e === 'areas:state' ? (p as { areas: Array<{ id: string }> }).areas : [])).filter((a) => a.id === pitId);
    for (const area of pits('gm')) expect(area).toMatchObject({ fallFt: 40 });
    for (const who of MEMBERS) {
      expect(pits(who).length).toBeGreaterThan(1);
      for (const area of pits(who)) expect(area).not.toHaveProperty('fallFt');
    }
  });

  it('tells the DC to get free of it to Alice alone, once it holds her, and never its save\'s', async () => {
    const { automation } = await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'auto', attackDamage: 'auto' } } });
    const from = Object.fromEntries(WHO.map((who) => [who, heard[who].length])) as Record<Who, number>;
    const net = await ask('gm', 'area:add', { mapId, area: {
      kind: 'trigger', shape: 'cube', sizeFt: 5, anchorX: 75, anchorY: 25, label: LABEL, onceOnly: false, saveAbility: 'dex', saveDc: SAVE_DC, condition: 'prone', conditionLasts: 'removed', conditionAlways: 'restrained', escapeDc: ESCAPE, escapeAbility: 'str',
    } });
    expect(net).toMatchObject({ ok: true });
    try {
      const cards = of('gm', 'trigger.fired').length;
      expect(await ask('gm', 'trigger.fire', { mapId, areaId: net.id!, tokenId: 'pc' })).toMatchObject({ ok: true });
      await until(() => of('gm', 'trigger.fired').length > cards, 'the net\'s card');
      expect(await ask('gm', 'trigger.resolve', { id: (of('gm', 'trigger.fired').at(-1) as { id: string }).id, choice: 'resolve' })).toMatchObject({ ok: true });
      await until(() => JSON.stringify(heard.gm.slice(from.gm).filter(([e]) => e === 'effects.state')).includes(`"escape":{"dc":${ESCAPE}`), 'the net on her');
      await barrier();
      const got = (who: Who) => JSON.stringify(heard[who].slice(from[who]));
      expect(got('alice')).toMatch(new RegExp(`"escape":\\{"dc":${ESCAPE},"ability":"str"\\}`));
      expect(got('alice')).not.toMatch(new RegExp(`[dD][cC]":${SAVE_DC}\\b|DC ${SAVE_DC}`));
      for (const who of MEMBERS.filter((m) => m !== 'alice')) expect(got(who)).not.toMatch(new RegExp(`"escape":|DC ${ESCAPE}|DC ${SAVE_DC}`));
    } finally {
      await prisma.mapArea.deleteMany({ where: { id: net.id! } });
      await prisma.activeEffect.deleteMany({ where: { campaignId, targetCharacterId: wizardId, effect: { path: ['name'], equals: LABEL } } });
      await prisma.campaign.update({ where: { id: campaignId }, data: { automation: toJson(automation) } });
    }
  });

  it('is in Alice\'s dice history by the same one roll', () => {
    expect(JSON.parse(history)).toHaveLength(1);
    expect(found(history, RULES)).toEqual([]);
    expect(found(history, HIDDEN_FORMS)).toEqual([]);
  });
});

/** A spell area's check to get free is against its save DC, which the table is told only with the target numbers. */
describe('a player character held by a spell\'s area', () => {
  const SAVE_DC = 29;
  const got = (who: Who) => JSON.stringify(heard[who]);
  let before: { playersSeeTargetNumbers: boolean; automation: unknown };
  let areaId = '';
  beforeAll(async () => {
    before = await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId }, select: { playersSeeTargetNumbers: true, automation: true } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'auto', attackDamage: 'auto' }, playersSeeTargetNumbers: false } });
    await prisma.map.update({ where: { id: mapId }, data: { lightingEnabled: false, wallSegments: toJson([]), tokens: toJson(tokens()) } });
    await barrier();
    for (const who of WHO) heard[who] = [];
    const { x, y } = tokenCentre(tokens().find((t) => t.id === 'pc')!, FRAME);
    const placed = await ask('gm', 'area:add', { mapId, area: { kind: 'area', shape: 'cube', sizeFt: 5, anchorX: x, anchorY: y, label: 'Entangle', saveAbility: 'str', saveDc: SAVE_DC, condition: 'restrained', conditionLasts: 'area', damageWhen: 'appear' } });
    expect(placed).toMatchObject({ ok: true });
    areaId = placed.id!;
    await until(() => JSON.stringify(heard.alice.filter(([e]) => e === 'effects.state')).includes('"canEscape":true'), 'the roots on her');
    await barrier();
  });
  afterAll(async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { playersSeeTargetNumbers: before.playersSeeTargetNumbers, automation: toJson(before.automation) } });
    await prisma.mapArea.deleteMany({ where: { id: areaId } });
    await prisma.activeEffect.deleteMany({ where: { campaignId, targetCharacterId: wizardId, effect: { path: ['name'], equals: 'Entangle' } } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()) } });
  });

  it('tells its DC to no player, and Alice alone that she may try to get free', async () => {
    const effect = await prisma.activeEffect.findFirstOrThrow({ where: { campaignId, targetCharacterId: wizardId, effect: { path: ['name'], equals: 'Entangle' } } });
    const answer = await ask('alice', 'effect.escape', { effectId: effect.id, tokenId: 'pc', requestId: `web-${runId}` });
    expect(answer).toMatchObject({ ok: true, free: false });
    expect(answer).not.toHaveProperty('dc');
    await barrier();
    expect(got('gm')).toContain(`"escape":{"dc":${SAVE_DC}`);
    for (const who of MEMBERS) expect(got(who)).not.toMatch(new RegExp(`"(dc|saveDc|escapeDc)":${SAVE_DC}\\b|DC ${SAVE_DC}|"escape":`));
    for (const who of MEMBERS.filter((m) => m !== 'alice')) expect(got(who)).not.toContain('"canEscape"');
  });
});

/**
 * A locked secret door beside a plain wall of the same length (utils/spirit-layer.ts playersWall): Alice loads the map, tries to open
 * each, drags her wizard across each by socket and REST, casts Knock on each and names each as a glyph's door. All she gets of the
 * two is equal but for the id and the place. Then the GM changes its DC, shows it, hides it, opens it, and Alice shuts it.
 */
describe('a secret door beside a plain wall', () => {
  const WALL = randomUUID();
  const DOOR = randomUUID();
  const FIELDS = /"(findDc|breakDc|stuck|lockDc)"|door-|door\.noticed/;
  // On the line between the squares 5 and 6: the wall beside rows 0 and 1, the door beside rows 2 and 3.
  const wall = { id: WALL, x1: 300, y1: 500, x2: 300, y2: 600, type: 'wall' };
  const place = { id: DOOR, x1: 300, y1: 400, x2: 300, y2: 500 };
  const door = (over: Record<string, unknown> = {}) => ({ ...place, type: 'door-locked', secret: true, findDc: 17, breakDc: 20, lockDc: 15, ...over });
  const ROW = { [WALL]: 1, [DOOR]: 3 };
  const all = {} as Record<Who, Array<[string, unknown]>>;
  const got = {} as Record<string, unknown>;
  const loaded: unknown[] = [];
  let changed = {} as Record<Who, Array<[string, unknown]>>;
  let shown = {} as Record<Who, Array<[string, unknown]>>;
  let hiddenAgain = {} as Record<Who, Array<[string, unknown]>>;
  let opened = {} as Record<Who, Array<[string, unknown]>>;
  let shut = {} as Record<Who, Array<[string, unknown]>>;
  /** What everyone hears while this runs, the barrier's own roll aside. */
  const during = async (run: () => Promise<unknown> | unknown) => {
    // The report of the door goes beside the move and once alone: one that came after the last stretch was read counts too.
    if (all.gm) all.gm.push(...heard.gm.filter((h) => h[0] === 'door.noticed' && !all.gm.includes(h)));
    for (const who of WHO) heard[who] = [];
    await run();
    await barrier();
    return Object.fromEntries(WHO.map((who) => {
      all[who] = [...(all[who] ?? []), ...heard[who]];
      return [who, heard[who].filter(([e]) => !e.includes('dice'))];
    })) as Record<Who, Array<[string, unknown]>>;
  };
  /**
   * One edit of a wall, and everyone it is sent to waited for: the barrier's roll is the GM's own socket, so it can
   * overtake an edit the server is still working on.
   */
  const edit = (from: 'alice' | 'gm', to: readonly Who[], data: Record<string, unknown>) => during(async () => {
    sockets[from].emit('wall:update', { mapId, ...data });
    await until(() => to.every((who) => of(who, 'wall:updated').length > 0), 'the wall after its edit');
  });
  /** With both ids, the places and the rows taken out. */
  const alike = (value: unknown) => JSON.parse(JSON.stringify(value).replaceAll(WALL, 'ID').replaceAll(DOOR, 'ID'), (key, v: unknown) => (['x1', 'y1', 'x2', 'y2', 'y', 'updatedAt', 'timestamp', 'opId'].includes(key) ? 0 : v)) as unknown;
  const put = (id: string) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().map((t) => (t.id === 'pc' ? { ...t, position: { x: 5, y: ROW[id] } } : t))) } });

  beforeAll(async () => {
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()), lightingEnabled: false, wallSegments: toJson([wall, door()]) } });
    const { playersMayDraw, status } = await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId } });
    // A passive nobody can read, so the GM is told of the door.
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson({ characterName: 'Aldra' }) } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { playersMayDraw: true, status: 'ACTIVE' } });
    const agent = request.agent(app);
    expect((await agent.post('/api/auth/login').send({ email: email('alice'), password: TEST_PASSWORD })).status).toBe(200);
    const url = `/api/campaigns/${campaignId}/maps/${mapId}`;
    await during(async () => {
      for (const who of WHO) { sockets[who].disconnect(); await join(who); await loadPage(who); }
      loaded.push((await agent.get(url).expect(200)).body, (await agent.get(`${url}/walls`).expect(200)).body);
    });
    // Under fog Alice would have to see the open door to shut it.
    await prisma.map.update({ where: { id: mapId }, data: { fogEnabled: false } });
    for (const id of [WALL, DOOR]) {
      const answers: Record<string, unknown> = {};
      const segment = { ...(id === WALL ? wall : place), type: 'door-open' };
      answers.open = (await edit('alice', ['alice'], { segment, opId: 'try' })).alice;
      await put(id);
      answers.drag = (await during(async () => {
        sockets.alice.emit('token.move.start', { tokenId: 'pc', mapId });
        sockets.alice.emit('token.move.end', { tokenId: 'pc', mapId, x: 6, y: ROW[id] });
        await until(() => of('alice', 'token.moved').length > 0, 'Alice\'s move');
      })).alice;
      await put(id);
      answers.rest = (await during(async () => {
        const { status: code, body } = await agent.put(`${url}/tokens/pc`).send({ position: { x: 6, y: ROW[id] } });
        answers.body = { code, message: (body as { message?: string }).message };
        await until(() => WHO.every((who) => of(who, 'map.changed').length > 0), 'the map after the move');
      })).alice;
      answers.knock = await ask('alice', 'door.knock', { mapId, doorId: id });
      answers.notice = await ask('alice', 'door.notice', { mapId, wallId: id });
      answers.glyph = await ask('alice', 'area:add', { mapId, area: { kind: 'trigger', shape: 'cube', sizeFt: 5, anchorX: 275, anchorY: 475, triggerOn: 'door', triggerDoorId: id, hiddenFromPlayers: true, onceOnly: true } });
      answers.patch = (await agent.patch(`${url}/walls/${id}`).send({ type: 'door-open' })).status;
      got[id] = alike(answers);
    }
    // It is sent beside the move: it may come once the last stretch is read, or within one.
    const told = (list: Array<[string, unknown]>) => list.some(([e]) => e === 'door.noticed');
    await until(() => told(all.gm) || told(heard.gm), 'the GM\'s report');
    if (!told(all.gm)) all.gm.push(...heard.gm);
    const write = (over: Record<string, unknown>, to: readonly Who[] = WHO) => edit('gm', to, { segment: door(over) });
    changed = await write({ findDc: 18, lockDc: 12, type: 'door-closed' }, ['gm']);
    shown = await write({ secret: undefined });
    hiddenAgain = await write({});
    opened = await write({ type: 'door-open' });
    shut = await edit('alice', WHO, { segment: { ...place, type: 'door-closed' }, opId: 'alice-shuts' });
    await prisma.campaign.update({ where: { id: campaignId }, data: { playersMayDraw, status } });
  });
  afterAll(async () => {
    await prisma.mapArea.deleteMany({ where: { mapId, triggerDoorId: { in: [WALL, DOOR] } } });
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson(wizard()) } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()), fogEnabled: true, wallSegments: toJson([]) } });
  });
  const walls = (list: Array<[string, unknown]>) => list.filter(([e]) => e.startsWith('wall'));

  it('is a door to the GM, who is told of it, so its absence below is meaningful', () => {
    const text = JSON.stringify(all.gm);
    for (const part of ['"findDc":17', '"secret":true', 'door-locked', 'door.noticed']) expect(text).toContain(part);
  });

  it('answers Alice as the wall does, whatever she tries', () => {
    expect(got[DOOR]).toEqual(got[WALL]);
    expect(got[DOOR]).toMatchObject({
      open: [['error', { message: 'Players may only toggle doors' }], ['wall:updated', { mapId, segment: { id: 'ID', x1: 0, y1: 0, x2: 0, y2: 0, type: 'wall' } }]],
      body: { code: 200 }, knock: { ok: false }, notice: { ok: false }, glyph: { ok: false }, patch: 403,
    });
  });

  it('is loaded as a wall in its place, by the map and by its walls', () => {
    for (const body of loaded) {
      expect(JSON.stringify(body)).not.toMatch(FIELDS);
      expect(JSON.stringify(body)).toContain(DOOR);
    }
    expect((loaded[1] as { segments?: unknown }).segments ?? loaded[1]).toEqual([wall, { ...place, type: 'wall' }]);
  });

  it.each(MEMBERS)('%s is sent it as a wall until it is shown, then one door', (who) => {
    const lists = all[who].filter(([e]) => e === 'walls:replaced').map(([, p]) => (p as { segments: unknown[] }).segments);
    expect(lists.length).toBeGreaterThan(0);
    for (const list of lists) expect(list).toEqual([wall, { ...place, type: 'wall' }]);
    expect(changed[who]).toEqual([]);
    expect(shown[who]).toEqual([['wall:updated', { mapId, segment: { ...place, type: 'door-closed' } }]]);
    expect(walls(hiddenAgain[who])).toEqual([['wall:updated', { mapId, segment: { ...place, type: 'wall' } }]]);
    expect(walls(opened[who])).toEqual([['wall:updated', { mapId, segment: { ...place, type: 'door-open' } }]]);
    expect(walls(shut[who])).toEqual([['wall:updated', { mapId, segment: { ...place, type: 'wall' } }]]);
    const before = all[who].slice(0, all[who].findIndex(([e, p]) => e === 'wall:updated' && JSON.stringify(p).includes('door-')));
    expect(before.filter((entry) => FIELDS.test(JSON.stringify(entry)))).toEqual([]);
    expect(JSON.stringify(all[who])).not.toMatch(/"(findDc|breakDc|stuck|lockDc)"|door\.noticed/);
  });
});

describe('a locked door a player forces', () => {
  const DOOR = randomUUID();
  const door = { id: DOOR, x1: 100, y1: 500, x2: 100, y2: 550, type: 'door-locked', lockDc: 27, breakDc: 28 };
  let got: Record<Who, Array<[string, unknown]>>;
  let reply: Reply;
  beforeAll(async () => {
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()), lightingEnabled: false, fogEnabled: false, wallSegments: toJson([door]) } });
    // Out of a fight: one an earlier block left running has her action spent.
    const fight = getState(campaignId);
    const running = fight.active;
    fight.active = false;
    for (const who of WHO) heard[who] = [];
    reply = await ask('alice', 'door.try', { doorId: DOOR, how: 'force' });
    await barrier();
    fight.active = running;
    got = Object.fromEntries(WHO.map((who) => [who, [...heard[who]]])) as typeof got;
  });
  afterAll(async () => {
    await prisma.map.update({ where: { id: mapId }, data: { fogEnabled: true, wallSegments: toJson([]) } });
  });

  it('rolls for her, so what follows is meaningful', () => {
    expect(reply).toMatchObject({ ok: true, how: 'force' });
  });

  it.each(MEMBERS)('%s is told nothing of the lock or its DC', (who) => {
    expect(JSON.stringify(got[who])).not.toMatch(/lockDc|breakDc|DC 2[78]|door-locked/);
  });
});

describe('a siege weapon in sight and a hidden one, a door and a secret door with hit points', () => {
  const WALL = randomUUID();
  const DOOR = randomUUID();
  const SECRETS: Forms = {
    hidden: /Night Engine|nightEngine/, numbers: /"shot"|"bonus":17|\b9d7\b/, log: /siegeLog|crewTokenId/, structure: /"structure"|mithral|"damageThreshold"/, struck: /wall\.struck/, over: /wall\.struck\.over/, dc: /"findDc"|lockDc/, stat: /to hit, range/,
  };
  const weapon = (id: string, name: string, more: object) => {
    const body = siegeTokenBody('ballista');
    return { ...base, ...body, id, name, controlledBy: null, siege: { ...body.siege, shot: { ...body.siege.shot!, bonus: 17, damage: '9d7' } }, ...more };
  };
  const told = {} as Record<Who, Array<[string, unknown]>>;
  let before: unknown;

  beforeAll(async () => {
    before = (await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens;
    const structure = { substance: 'mithral', hp: { current: 44, max: 44 }, damageThreshold: 3 };
    await prisma.map.update({ where: { id: mapId }, data: { lightingEnabled: false, fogEnabled: false, tokens: toJson([
      ...tokens(), weapon('engine', 'Ballista', { position: { x: 2, y: 2 } }), weapon('nightEngine', 'Night Engine', { position: { x: 4, y: 4 }, visible: false }),
    ]), wallSegments: toJson([
      { id: WALL, x1: 300, y1: 100, x2: 300, y2: 200, type: 'wall', structure }, { id: DOOR, x1: 350, y1: 100, x2: 350, y2: 200, type: 'door-closed', secret: true, findDc: 17, structure },
    ]) } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'auto', attackDamage: 'auto', standardActions: 'manual' } } });
    const fight = getState(campaignId);
    const running = fight.active;
    fight.active = false;
    await barrier();
    for (const who of WHO) heard[who] = [];
    await sendMap();
    for (const tokenId of ['engine', 'nightEngine']) {
      for (const step of [0, 1]) expect(await ask('gm', 'siege.step', { mapId, tokenId, step })).toMatchObject({ ok: true });
    }
    const shot = await ask('gm', 'siege.step', { mapId, tokenId: 'nightEngine', step: 2, target: { wallId: WALL }, typed: [15] }) as Reply & { wall?: { strikeId?: string } };
    expect(await ask('gm', 'wall.attack.damage', { strikeId: shot.wall?.strikeId, typed: [30] })).toMatchObject({ ok: true, applied: true });
    expect(await ask('gm', 'siege.undo', { mapId, tokenId: 'nightEngine' })).toMatchObject({ ok: true });
    for (const wallId of [WALL, DOOR]) expect(await ask('gm', 'wall.damage', { mapId, wallId, parts: [{ amount: 9, type: 'fire' }] })).toMatchObject({ ok: true });
    // A hit that waits for the GM, and is let go.
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'suggest', attackDamage: 'suggest', standardActions: 'manual' } } });
    const waits = await ask('gm', 'siege.step', { mapId, tokenId: 'nightEngine', step: 2, target: { wallId: WALL }, typed: [15] }) as Reply & { wall?: { strikeId?: string } };
    expect(await ask('gm', 'wall.attack.damage', { strikeId: waits.wall?.strikeId, typed: [30] })).toMatchObject({ ok: true });
    await barrier();
    const strikeId = heard.gm.filter(([e]) => e === 'wall.struck').map(([, p]) => (p as { strikeId?: string }).strikeId).at(-1);
    expect(await ask('gm', 'wall.dismiss', { strikeId })).toMatchObject({ ok: true });
    await ask('alice', 'siege.step', { mapId, tokenId: 'nightEngine', crewTokenId: 'pc', step: 2 });
    await ask('alice', 'siege.step', { mapId, tokenId: 'engine', crewTokenId: 'pc', step: 2, ask: true, target: { wallId: DOOR } });
    await ask('alice', 'siege.undo', { mapId, tokenId: 'nightEngine' });
    await barrier();
    fight.active = running;
    for (const who of WHO) told[who] = [...heard[who]];
  });

  afterAll(async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: {} } });
    await prisma.map.update({ where: { id: mapId }, data: { fogEnabled: true, wallSegments: toJson([]), tokens: toJson(before) } });
  });

  it('reaches the GM whole, so its absence below is meaningful', () => {
    expect(found(JSON.stringify(told.gm), { ...SECRETS, dc: /./ })).toEqual(Object.keys(SECRETS));
  });

  it.each(MEMBERS)('%s is sent how far the weapon in sight is, and nothing else of any of them', async (who) => {
    const engines = told[who].filter(([e]) => e === 'map.changed').flatMap(([, p]) => (p as { mapData: { tokens: Array<{ id: string; siege?: unknown }> } }).mapData.tokens.filter((t) => t.id === 'engine'));
    expect(engines.at(-1)?.siege).toEqual({ kind: 'ballista', steps: siegeTokenBody('ballista').siege.steps, done: 2 });
    // What the wizard's player asked of the weapon she works is hers: no damage but in that answer.
    const unasked = told[who].filter(([e]) => e !== 'ack:siege.step');
    expect(found(JSON.stringify(unasked), SECRETS)).toEqual([]);
    // The barrier's own roll aside.
    expect(unasked.filter(([e, p]) => e.startsWith('wall') || (e.startsWith('dice') && !JSON.stringify(p).includes('"1d1"')) || e === 'combat.event')).toEqual([]);
    const agent = request.agent(app);
    expect((await agent.post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
    expect(found(JSON.stringify((await agent.get(`/api/campaigns/${campaignId}/maps/${mapId}`).expect(200)).body), SECRETS)).toEqual([]);
  });
});

describe('a hunting trap a player sets from their inventory', () => {
  let got: Record<Who, Array<[string, unknown]>>;
  let reply: Reply;
  beforeAll(async () => {
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()), lightingEnabled: false, fogEnabled: false, wallSegments: toJson([]) } });
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson({ ...wizard(), inventory: [{ name: 'Hunting Trap', quantity: 1 }] }) } });
    const fight = getState(campaignId);
    const running = fight.active;
    fight.active = false;
    for (const who of WHO) heard[who] = [];
    reply = await ask('alice', 'item.use', { characterId: wizardId, itemIndex: 0 });
    await barrier();
    fight.active = running;
    got = Object.fromEntries(WHO.map((who) => [who, [...heard[who]]])) as typeof got;
  });
  afterAll(async () => {
    await prisma.mapArea.deleteMany({ where: { mapId, label: 'Hunting Trap' } });
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson(wizard()) } });
    await prisma.map.update({ where: { id: mapId }, data: { fogEnabled: true } });
  });

  it('is set, and the DM is sent its DCs, so their absence below is meaningful', () => {
    expect(reply).toMatchObject({ ok: true, item: 'huntingTrap' });
    expect(JSON.stringify(got.gm)).toContain('"saveDc":13');
  });

  it.each(MEMBERS)('%s is sent the trap without its DCs', (who) => {
    const areas = got[who].filter(([e]) => e === 'area:added');
    expect(areas).toHaveLength(1);
    expect(JSON.stringify(areas)).not.toMatch(/"(saveDc|escapeDc|detectDc|disableDc)":\d/);
  });
});

/**
 * The same pair on a lit map, where walls stop the tokens players move (the table rule wallsStopPlayers, services/wayRound.ts):
 * Alice drags her wizard at each, by socket and REST. Both refuse her with the same words and send the same back.
 */
describe('a move refused at a secret door, and at a plain wall', () => {
  const WALL = randomUUID();
  const DOOR = randomUUID();
  const ROW = { [WALL]: 1, [DOOR]: 3 };
  const got = {} as Record<string, unknown>;
  const others = {} as Record<string, unknown>;
  const put = (id: string) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().map((t) => (t.id === 'pc' ? { ...t, position: { x: 5, y: ROW[id] } } : t))) } });

  beforeAll(async () => {
    const before = await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId }, select: { status: true } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { status: 'ACTIVE' } });
    await prisma.map.update({ where: { id: mapId }, data: { fogEnabled: false, lightingEnabled: true, wallSegments: toJson([
      { id: WALL, x1: 300, y1: 500, x2: 300, y2: 600, type: 'wall' },
      { id: DOOR, x1: 300, y1: 400, x2: 300, y2: 500, type: 'door-locked', secret: true, findDc: 17, lockDc: 15 },
      { id: randomUUID(), x1: 300, y1: 0, x2: 300, y2: 400, type: 'wall' },
    ]) } });
    const agent = request.agent(app);
    expect((await agent.post('/api/auth/login').send({ email: email('alice'), password: TEST_PASSWORD })).status).toBe(200);
    for (const id of [WALL, DOOR]) {
      await put(id);
      for (const who of WHO) heard[who] = [];
      sockets.alice.emit('token.move.start', { tokenId: 'pc', mapId });
      sockets.alice.emit('token.move.end', { tokenId: 'pc', mapId, x: 6, y: ROW[id] });
      await until(() => of('alice', 'token.moved').length > 0 && of('alice', 'error').length > 0, 'Alice\'s token put back, and why');
      const { status: code, body } = await agent.put(`/api/campaigns/${campaignId}/maps/${mapId}/tokens/pc`).send({ position: { x: 6, y: ROW[id] } });
      await barrier();
      const sent = (who: Who) => heard[who].filter(([e]) => !e.includes('dice')).map(([e, p]) => [e, JSON.parse(JSON.stringify(p), (key, v: unknown) => (['y', 'timestamp'].includes(key) ? 0 : v))]);
      got[id] = { socket: sent('alice'), code, body: body as unknown };
      others[id] = Object.fromEntries(WHO.filter((who) => who !== 'alice').map((who) => [who, sent(who)]));
    }
    await prisma.campaign.update({ where: { id: campaignId }, data: { status: before.status } });
  });
  afterAll(async () => {
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()), fogEnabled: true, lightingEnabled: false, wallSegments: toJson([]) } });
  });

  it('tells Alice the same of both', () => {
    expect(got[DOOR]).toEqual(got[WALL]);
    expect(got[DOOR]).toEqual({
      socket: [['token.moved', { tokenId: 'pc', mapId, x: 5, y: 0, movedBy: null }], ['error', { message: 'A wall or a shut door is in the way.' }]],
      code: 403, body: { error: 'Forbidden', message: 'A wall or a shut door is in the way.' },
    });
  });

  it('tells the others the same of both', () => {
    expect(others[DOOR]).toEqual(others[WALL]);
  });
});

/**
 * What an NPC sheet's items do, used by the GM (services/itemUse.ts, 2026-12-22): a scroll's ability check is rolled and logged,
 * with the sheet's name, the spell and the DC. It is the GM's alone, whether the page says how it files its rolls or, an old one, does not.
 */
describe('a Spell Scroll read, a wand cast and arrows fired on NPC sheets', () => {
  const SPELL = `Winter Cone ${runId}`;
  const WAND = `Ashen Wand ${runId}`;
  const items = [
    { name: `Spell Scroll (${SPELL})`, quantity: 1 },
    { name: WAND, quantity: 1, charges: { max: 7, used: 0, recharge: 'dawn' }, itemSpells: { from: 'wielder', spells: [{ name: SPELL, level: 5, charges: 1 }] } },
    { name: 'Longbow', quantity: 1, properties: ['Ammunition (range 150/600)'] },
    { name: 'Arrows', quantity: 4 },
  ];
  const told = {} as Record<Who, string>;

  beforeAll(async () => {
    await prisma.spellTemplate.create({ data: { name: SPELL, level: 5, campaignId, classes: ['Wizard'] } });
    await prisma.character.update({ where: { id: npcId }, data: { data: toJson(sheet(NPC_NAME, { inventory: items })) } });
    await prisma.character.update({ where: { id: hiddenSheetId }, data: { data: toJson(sheet(HIDDEN_SHEET_NAME, { inventory: items })) } });
    await barrier();
    for (const who of WHO) heard[who] = [];
    // An old page files nothing; a new one names the token it has the sheet open for.
    for (const [characterId, roll] of [[npcId, undefined], [hiddenSheetId, { characterName: HIDDEN_SHEET_NAME, tokenId: HIDDEN_TOKEN, mapId }]] as const) {
      expect(await ask('gm', 'item.scroll.read', { characterId, itemIndex: 0, ...(roll && { roll }) })).toMatchObject({ ok: true, check: { dc: 15 } });
    }
    expect(await ask('gm', 'item.charges.cast', { characterId: npcId, itemIndex: 0, itemName: WAND, spell: SPELL })).toMatchObject({ ok: true, spent: true });
    expect(await ask('gm', 'item.ammo.spend', { characterId: npcId, weaponIndex: 1 })).toMatchObject({ ok: true, spent: true });
    expect(await ask('gm', 'item.ammo.recover', { characterId: npcId })).toMatchObject({ ok: true });
    await barrier();
    for (const who of WHO) told[who] = JSON.stringify(heard[who]);
  });

  afterAll(async () => {
    await prisma.spellTemplate.deleteMany({ where: { campaignId, name: SPELL } });
  });

  it('the GM is sent both checks, so their absence is meaningful', () => {
    expect(told.gm).toContain(SPELL);
    expect(told.gm).toContain('Spell Scroll · DC 15');
  });

  it.each(MEMBERS)('%s is sent no name, spell, wand or DC, live or in the dice history', async (who) => {
    const agent = request.agent(app);
    expect((await agent.post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
    const history = await historyText(agent);
    for (const text of [told[who], history]) {
      for (const sentinel of [NPC_NAME, HIDDEN_SHEET_NAME, SPELL, WAND, 'Spell Scroll · DC 15']) expect(text).not.toContain(sentinel);
    }
  });
});

/**
 * An item its player does not know (services/itemSecrets.ts, 2026-12-26): what it truly is lies in a table no member's path
 * reads. The DM gives it, its owner saves, asks, attacks and rests, everyone reads every sheet route, and nothing names it
 * until the DM identifies it.
 */
describe('an item given unidentified', () => {
  const TRUE_NAME = 'Zinnober-Probe';
  const VISIBLE = `Slim sword ${runId}`;
  const agents = {} as Record<Who, ReturnType<typeof request.agent>>;
  const told = {} as Record<Who, string>;
  const read = {} as Record<Who, string>;
  const answers: unknown[] = [];
  let trueId: string, plainId: string, secretId: string, swingId: string;
  /** Its name, its library id and its entry's; and any word that would say there is something to find out. */
  const sentinels = () => [TRUE_NAME, trueId, secretId, 'item-secrets', 'item.secrets', 'itemSecret', 'secretId', 'trueRow', 'unidentified', 'very rare'];
  /** Its price, in gold pieces and copper, and its bonus, as the DM's list has them. */
  const NUMBERS: Forms = { value: /"value":76543\b/, costCp: /7654300/, bonus: /"bonus":3\b/ };
  const base = () => `/api/campaigns/${campaignId}/characters/${wizardId}`;

  /** Every read a member has of a sheet, an item, the chat and the log, with what each answers. */
  const reads = async (who: Who) => JSON.stringify(await Promise.all([
    `/api/campaigns/${campaignId}`, `/api/campaigns/${campaignId}/characters`, `/api/campaigns/${campaignId}/characters/overview`,
    '/api/characters', `/api/characters/${wizardId}`, `/api/characters/${wizardId}/validate`, `/api/characters/${wizardId}/choices`,
    `/api/campaigns/${campaignId}/items`, `/api/campaigns/${campaignId}/log?limit=100`, `/api/campaigns/${campaignId}/messages?limit=100`,
  ].map(async (path) => { const res = await agents[who].get(path); return [res.status, res.body as unknown]; })));

  beforeAll(async () => {
    for (const who of WHO) {
      agents[who] = request.agent(app);
      expect((await agents[who].post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
    }
    const weapon = { campaignId, kind: 'weapon', subtype: 'Martial melee', damage: '1d8 slashing', weightLb: 3 };
    trueId = (await prisma.itemTemplate.create({ data: { ...weapon, name: TRUE_NAME, rarity: 'very rare', requiresAttunement: true, hidden: true, bonus: 3, costCp: 7654300 } })).id;
    plainId = (await prisma.itemTemplate.create({ data: { ...weapon, name: `Plain sword ${runId}` } })).id;
    await barrier();
    for (const who of WHO) heard[who] = [];

    const given = await agents.gm.post(`${base()}/inventory`).send({ itemId: trueId, unidentified: { name: VISIBLE, looksLike: plainId } });
    expect(given.status).toBe(200);
    secretId = given.body.secret.id;
    const stored = async () => (await prisma.character.findUniqueOrThrow({ where: { id: wizardId } })).data as { inventory: Array<Record<string, unknown>> };
    const alice = async (send: Promise<{ status: number; body: unknown }>) => { const { status, body } = await send; answers.push([status, body]); return status; };
    // Alice saves the sheet with a rope beside it, attunes and equips the item, asks about both, attacks and rests.
    const data = await stored();
    const saved = { ...data, inventory: [{ ...data.inventory[0], equipped: true, attuned: true }, { name: 'Rope', quantity: 1 }] };
    expect(await alice(agents.alice.put(`/api/characters/${wizardId}`).send({ data: saved }))).toBe(200);
    expect(await alice(agents.alice.put(`/api/characters/${wizardId}`).send({ data: saved, updatedAt: new Date(0).toISOString() }))).toBe(409);
    expect(await ask('alice', 'item.identify.ask', { characterId: wizardId, inventoryIndex: 0, name: VISIBLE })).toEqual({ ok: true, asked: true });
    expect(await ask('alice', 'item.identify.ask', { characterId: wizardId, inventoryIndex: 1, name: 'Rope' })).toEqual({ ok: true, asked: true });
    const swing = await ask('alice', 'combat.request', attack('pc', 'orc', 12, { weapon: { name: VISIBLE } }));
    expect(swing).toMatchObject({ ok: true });
    swingId = swing.eventId!;
    expect(await ask('alice', 'dice.roll', { expression: '1d8', label: VISIBLE })).toMatchObject({ ok: true });
    expect(await alice(agents.alice.put(`/api/characters/${wizardId}`).send({ data: { ...saved, hp: { maximum: 300, current: 300, temporary: 0 } } }))).toBe(200);
    for (const who of MEMBERS) {
      answers.push((await agents[who].get(`${base()}/item-secrets`)).body, (await agents[who].post(`${base()}/item-secrets/${randomUUID()}/identify`).send({})).body);
      expect((await agents[who].get(`/api/campaigns/${campaignId}/items/${trueId}`)).status).toBe(404);
    }
    const copy = await agents.alice.post(`/api/characters/${wizardId}/copy`);
    expect(copy.status).toBe(201);
    answers.push(copy.body);
    // The copy's sheet, brought in again as a file.
    const imported = await agents.alice.post('/api/characters').send({ name: 'Again', gameSystem: 'FIFTH_EDITION', data: copy.body.character.data });
    expect(imported.status).toBe(201);
    answers.push(imported.body);
    await prisma.character.deleteMany({ where: { id: { in: [copy.body.character.id, imported.body.character.id] } } });
    await barrier();
    for (const who of WHO) { told[who] = JSON.stringify(heard[who]); read[who] = await reads(who); }
  });
  afterAll(async () => {
    await prisma.itemSecret.deleteMany({ where: { campaignId } });
    // Else a later stretch's reload sends the attack again.
    await prisma.combatEvent.deleteMany({ where: { id: swingId } });
    await prisma.itemTemplate.deleteMany({ where: { id: { in: [trueId, plainId] } } });
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson(wizard()) } });
  });

  it('reaches the DM as what it is, so its absence below is meaningful', async () => {
    expect(of('gm', 'item.secrets.changed')).toEqual([{ characterId: wizardId }]);
    // Two cards sent apart from each other, in either order.
    const cards = of('gm', 'item.identify.asked');
    expect(cards).toHaveLength(2);
    expect(cards).toEqual(expect.arrayContaining([expect.objectContaining({ name: VISIBLE, secretIds: [secretId] }), expect.objectContaining({ name: 'Rope', secretIds: [] })]));
    expect(read.gm).toContain(TRUE_NAME);
    const list = JSON.stringify((await agents.gm.get(`${base()}/item-secrets`)).body);
    expect(list).toContain(TRUE_NAME);
    expect(found(list + read.gm, NUMBERS)).toEqual(every(NUMBERS));
  });

  it.each(MEMBERS)('%s is told nothing of it, live or in any read', (who) => {
    expect(told[who]).toContain(VISIBLE);
    expect(read[who]).toContain(VISIBLE);
    for (const sentinel of sentinels()) {
      expect(told[who]).not.toContain(sentinel);
      expect(read[who]).not.toContain(sentinel);
    }
    expect(found(told[who] + read[who], NUMBERS)).toEqual([]);
    expect(of(who, 'item.identify.asked')).toEqual([]);
  });

  it('is in no answer to a member\'s own request', () => {
    for (const sentinel of [TRUE_NAME, trueId, secretId, 'trueRow', 'very rare']) expect(JSON.stringify(answers)).not.toContain(sentinel);
    expect(found(JSON.stringify(answers), NUMBERS)).toEqual([]);
  });

  it('is its owner\'s to know once identified', async () => {
    const done = await agents.gm.post(`${base()}/item-secrets/${secretId}/identify`).send({ how: 'rest', inventoryIndex: 0, expectedName: VISIBLE });
    expect(done.status).toBe(200);
    await until(() => JSON.stringify(of('alice', 'character.updated')).includes(TRUE_NAME), 'the identified item');
    expect(await reads('alice')).toContain(trueId);
    expect((await agents.alice.get(`/api/campaigns/${campaignId}/items/${trueId}`)).status).toBe(200);
    // Another member reads the row's name on the sheet, and not the hidden library row it links to.
    expect(await reads('bob')).not.toContain(trueId);
  });
});

/**
 * An item with effects (the row's `effects`, 2026-12-25) given unidentified. Alice uses it, saves and re-syncs her sheet and rolls
 * a save: neither the effects nor what they are called reach a player, live, in a read or in an answer, until it is identified.
 */
describe('an item with effects given unidentified', () => {
  const TRUE_NAME = `Ochre-Probe ${runId}`;
  const LABEL = `Ochre hum ${runId}`;
  /** What the library item itself says it does: the row's, before the mapping's. */
  const OWN_LABEL = `Ochre own ${runId}`;
  const VISIBLE = `Dull band ${runId}`;
  const agents = {} as Record<Who, ReturnType<typeof request.agent>>;
  const told = {} as Record<Who, string>;
  const read = {} as Record<Who, string>;
  const answers: unknown[] = [];
  const mapping = { kind: 'item', owner: '*', name: TRUE_NAME.toLowerCase() };
  let itemId: string, secretId: string;
  const base = () => `/api/campaigns/${campaignId}/characters/${wizardId}`;
  const reads = async (who: Who) => JSON.stringify(await Promise.all([
    `/api/campaigns/${campaignId}/characters`, `/api/campaigns/${campaignId}/characters/overview`, `/api/characters/${wizardId}`,
    `/api/characters/${wizardId}/validate`, `/api/characters/${wizardId}/choices`, `/api/campaigns/${campaignId}/log?limit=100`, `/api/campaigns/${campaignId}/items`,
  ].map(async (path) => { const res = await agents[who].get(path); return [res.status, res.body as unknown]; })));
  const inventory = async () => ((await prisma.character.findUniqueOrThrow({ where: { id: wizardId } })).data as { inventory: Array<Record<string, unknown>> }).inventory;

  beforeAll(async () => {
    for (const who of WHO) {
      agents[who] = request.agent(app);
      expect((await agents[who].post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
    }
    await prisma.featureMapping.create({ data: { ...mapping, mapping: toJson({ effects: [{ name: LABEL, source: { kind: 'item', name: LABEL }, modifiers: [{ kind: 'bonus', target: 'save.all', amount: 1 }, { kind: 'bonus', target: 'ac', amount: 1 }] }] }) } });
    itemId = (await prisma.itemTemplate.create({ data: { campaignId, name: TRUE_NAME, kind: 'wondrous', hidden: true, effects: toJson([{ name: OWN_LABEL, source: { kind: 'item', name: OWN_LABEL }, modifiers: [{ kind: 'bonus', target: 'ac', amount: 1 }] }]) } })).id;
    await barrier();
    for (const who of WHO) heard[who] = [];
    const given = await agents.gm.post(`${base()}/inventory`).send({ itemId, unidentified: { name: VISIBLE } });
    expect(given.status).toBe(200);
    secretId = given.body.secret.id;
    expect(JSON.stringify(given.body)).toContain(OWN_LABEL);
    const rows = await inventory();
    const at = rows.findIndex((r) => r.name === VISIBLE);
    const saved = await agents.alice.put(`/api/characters/${wizardId}`).send({ data: { ...wizard(), inventory: rows.map((r, i) => (i === at ? { ...r, equipped: true } : r)) } });
    expect(saved.status).toBe(200);
    const synced = await agents.alice.post(`/api/characters/${wizardId}/feature-sync`).send({});
    expect(synced.status).toBe(200);
    answers.push(saved.body, synced.body, await ask('alice', 'item.use', { characterId: wizardId, itemIndex: at }));
    await barrier();
    for (const who of WHO) { told[who] = JSON.stringify(heard[who]); read[who] = await reads(who); }
  });
  afterAll(async () => {
    await prisma.featureMapping.deleteMany({ where: mapping });
    await prisma.itemSecret.deleteMany({ where: { campaignId } });
    await prisma.itemTemplate.deleteMany({ where: { id: itemId } });
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson(wizard()) } });
  });

  it.each(MEMBERS)('%s is sent the row without its effects and its true name', (who) => {
    expect(told[who]).toContain(VISIBLE);
    expect(read[who]).toContain(VISIBLE);
    for (const text of [told[who], read[who]]) for (const sentinel of [TRUE_NAME, LABEL, OWN_LABEL, itemId, secretId]) expect(text).not.toContain(sentinel);
  });

  it('is in no answer to its owner', () => {
    expect(answers).toHaveLength(3);
    for (const sentinel of [TRUE_NAME, LABEL, OWN_LABEL, itemId, secretId]) expect(JSON.stringify(answers)).not.toContain(sentinel);
  });

  it('brings them once identified, so their absence above is meaningful', async () => {
    for (const who of WHO) heard[who] = [];
    const inventoryIndex = (await inventory()).findIndex((r) => r.name === VISIBLE);
    expect((await agents.gm.post(`${base()}/item-secrets/${secretId}/identify`).send({ how: 'dm', inventoryIndex, expectedName: VISIBLE })).status).toBe(200);
    await barrier();
    expect(JSON.stringify(of('alice', 'character.updated'))).toContain(OWN_LABEL);
    expect(await reads('alice')).toContain(OWN_LABEL);
  });
});

/**
 * A sentient item (services/itemLore.ts, 2027-01-02) whose owner knows of no mind: the DM keeps one, has it contest with Alice's
 * wizard and take control of it, and the properties of an artifact with it. No player is sent that the item is more than a blade until the row shows a part, and then that part alone.
 */
describe('a sentient item whose mind its owner does not know', () => {
  const BLADE = `Plain blade ${runId}`;
  const PURPOSE = 'Saffron-Probe';
  const NATURE = 'Vermilion-Probe';
  const CURSE_TEXT = 'Cerulean-Probe';
  const SHOWN_TEXT = 'Viridian-Probe';
  let propertyIds: string[];
  const agents = {} as Record<Who, ReturnType<typeof request.agent>>;
  const base = () => `/api/campaigns/${campaignId}/characters/${wizardId}`;
  let id: string;
  const sentinels = () => [PURPOSE, NATURE, CURSE_TEXT, SHOWN_TEXT, ...propertyIds, 'majorBad', 'minorGood', '"artifact"', id, 'controlDc', 'controlUsed', 'item-lore', 'Controlled by', 'The will of', 'telepathy', '"mind"'];
  const reads = async (who: Who) => JSON.stringify(await Promise.all([
    `/api/campaigns/${campaignId}`, `/api/campaigns/${campaignId}/characters`, `/api/campaigns/${campaignId}/characters/overview`,
    `/api/characters/${wizardId}`, `/api/campaigns/${campaignId}/log?limit=100`, `/api/campaigns/${campaignId}/messages?limit=100`,
  ].map(async (path) => { const res = await agents[who].get(path); return [res.status, res.body as unknown]; })));

  beforeAll(async () => {
    for (const who of WHO) {
      agents[who] = request.agent(app);
      expect((await agents[who].post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
    }
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson({ ...wizard(), inventory: [{ name: BLADE, quantity: 1 }] }) } });
    await barrier();
    for (const who of WHO) heard[who] = [];
    const mind = { scores: { int: 10, wis: 10, cha: 18 }, voice: 'telepathy', purpose: PURPOSE, nature: NATURE };
    const artifact = [{ kind: 'majorBad', text: CURSE_TEXT, modifiers: [{ kind: 'bonus', target: 'ac', amount: -1 }] }, { kind: 'minorGood', text: SHOWN_TEXT }];
    const kept = await agents.gm.put(`${base()}/item-lore`).send({ inventoryIndex: 0, expectedName: BLADE, mind, artifact });
    expect(kept.status).toBe(200);
    id = kept.body.lore.id;
    propertyIds = kept.body.lore.artifact.map((p: { id: string }) => p.id);
    expect((await agents.gm.post(`${base()}/item-lore/contest`).send({ secretId: id, demand: PURPOSE, typed: { item: 20, owner: 2 } })).body).toMatchObject({ winner: 'item' });
    expect((await agents.gm.post(`${base()}/item-lore/contest`).send({ secretId: id })).status).toBe(200);
    expect((await agents.gm.post(`${base()}/item-lore/control`).send({ secretId: id, result: { passed: false, hours: 2 } })).body).toMatchObject({ applied: true });
    await barrier();
  });
  afterAll(async () => {
    await prisma.activeEffect.deleteMany({ where: { campaignId, effect: { path: ['source', 'id'], equals: `mind:${id}` } } });
    await prisma.itemSecret.deleteMany({ where: { campaignId } });
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson(wizard()) } });
  });

  it('reaches the DM whole, so its absence below is meaningful', async () => {
    const told = JSON.stringify(heard.gm);
    expect(told).toContain(PURPOSE);
    expect(told).toContain('Controlled by');
    expect(JSON.stringify((await agents.gm.get(`${base()}/item-secrets`)).body)).toContain(NATURE);
  });

  it.each(MEMBERS)('%s is told nothing of it, live or in any read', async (who) => {
    const [told, read] = [JSON.stringify(heard[who]), await reads(who)];
    for (const sentinel of sentinels()) { expect(told).not.toContain(sentinel); expect(read).not.toContain(sentinel); }
    expect(of(who, 'item.secrets.changed')).toEqual([]);
    expect((await agents[who].get(`${base()}/item-secrets`)).status).toBe(403);
  });

  it('shows its owner the part the DM picks and no more', async () => {
    expect((await agents.gm.post(`${base()}/item-lore/show`).send({ secretId: id, inventoryIndex: 0, expectedName: BLADE, mind: ['voice'], artifact: [propertyIds[1]] })).status).toBe(200);
    await until(() => JSON.stringify(of('alice', 'character.updated')).includes('telepathy'), 'the voice of the item');
    const all = JSON.stringify(heard.alice) + await reads('alice');
    expect(all).toContain('telepathy');
    expect(all).toContain(SHOWN_TEXT);
    for (const sentinel of [PURPOSE, NATURE, CURSE_TEXT, propertyIds[0], 'majorBad', id, 'controlDc', 'Controlled by']) expect(all).not.toContain(sentinel);
  });
});

/**
 * A cursed item before it shows itself (services/itemCurses.ts, 2026-12-25). Alice and Bob hold the same axe on the same sheet,
 * and only Alice's is cursed: whatever each does with it, each is answered and told the same, ids and times apart, until the
 * curse shows itself.
 */
describe('two characters with the same axe, one cursed', () => {
  const TEXT = `Curse words ${runId}`;
  const AXE = { name: `Plain axe ${runId}`, quantity: 1, requiresAttunement: true, attuned: false, equipped: false };
  const agents = {} as Record<Who, ReturnType<typeof request.agent>>;
  const OWNERS = { alice: () => wizardId, bob: () => bobPcId } as const;
  type Owner = keyof typeof OWNERS;
  const answers: Record<Owner, unknown[]> = { alice: [], bob: [] };
  const told = {} as Record<Who, Array<[string, unknown]>>;
  let secretId = '';
  const base = (owner: Owner) => `/api/campaigns/${campaignId}/characters/${OWNERS[owner]()}`;
  /** Text as either owner would read it: the ids and names of who and what, and the times, taken out. */
  const plain = (owner: Owner, value: unknown) => JSON.stringify(value)
    .replaceAll(OWNERS[owner](), 'CHARACTER').replaceAll(ids[owner], 'OWNER').replaceAll(`Sweep ${owner}`, 'NAME')
    .replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, 'TIME');
  /**
   * What an owner was sent from `start` on, in order. The initiative order holds everybody's creature, so only that it came:
   * how often is a matter of time, as a send that a newer one overtakes is dropped (sendInitiativeState).
   */
  const sentSince = (owner: Owner, start: number) => {
    const sent = heard[owner].slice(start).filter(([event, payload]) => !event.startsWith('ack:') && !/barrier/.test(JSON.stringify(payload) ?? ''));
    return [...sent.filter(([event]) => event !== 'initiative.state'), ...(sent.some(([event]) => event === 'initiative.state') ? [['initiative.state']] : [])];
  };

  beforeAll(async () => {
    for (const who of WHO) {
      agents[who] = request.agent(app);
      expect((await agents[who].post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
    }
    const twin = () => sheet('Twin', { inventory: [AXE] });
    for (const owner of ['alice', 'bob'] as const) await prisma.character.update({ where: { id: OWNERS[owner]() }, data: { name: 'Twin', data: toJson(twin()), tokenImageUrl: null } });
    await barrier();
    for (const who of WHO) heard[who] = [];
    const set = await agents.gm.put(`${base('alice')}/item-curses`).send({ inventoryIndex: 0, expectedName: AXE.name, curse: { text: TEXT, bindsAttunement: true, bindsWearing: true } });
    expect(set.status).toBe(200);
    secretId = set.body.id;
    for (const owner of ['alice', 'bob'] as const) {
      const put = async (row: object, more: object = {}) => {
        const res = await agents[owner].put(`/api/characters/${OWNERS[owner]()}`).send({ data: { ...twin(), inventory: [row] }, ...more });
        answers[owner].push(res.status, res.body);
        // The order goes out again in the background after a sheet change (services/movement.ts): each before the next save, for both.
        await backgroundWork.finished();
        return res.status;
      };
      await barrier();
      const start = heard[owner].length;
      const loaded = (await agents[owner].get(`/api/characters/${OWNERS[owner]()}`)).body;
      answers[owner].push(loaded);
      expect(await put({ ...AXE, notes: 'mine' }, { updatedAt: loaded.character.updatedAt })).toBe(200);
      for (const row of [{ ...AXE, equipped: true }, AXE, { ...AXE, quantity: 0 }, { ...AXE, name: 'Other' }, AXE]) expect(await put(row)).toBe(200);
      answers[owner].push(await ask(owner, 'item.identify.ask', { characterId: OWNERS[owner](), inventoryIndex: 0, name: AXE.name }));
      answers[owner].push(await ask(owner, 'item.use', { characterId: OWNERS[owner](), itemIndex: 0 }));
      for (const id of [secretId, randomUUID()]) {
        const refused = [await agents[owner].post(`${base(owner)}/item-curses/reveal`).send({ secretId: id }), await agents[owner].delete(`${base(owner)}/item-secrets/${id}`)];
        answers[owner].push(refused.map((r) => [r.status, r.body as unknown]));
      }
      await barrier();
      // The initiative order follows a save in its own time: as many of them, after the rest.
      const sent = sentSince(owner, start) as Array<[string, ...unknown[]]>;
      const order = ([event]: [string, ...unknown[]]) => event === 'initiative.state';
      answers[owner].push(['heard', [...sent.filter((e) => !order(e)), ...sent.filter(order)]]);
    }
    for (const who of WHO) told[who] = [...heard[who]];
  });
  afterAll(async () => {
    await prisma.itemSecret.deleteMany({ where: { campaignId } });
    await prisma.character.update({ where: { id: wizardId }, data: { name: 'Aldra', data: toJson(wizard()) } });
    await prisma.character.update({ where: { id: bobPcId }, data: { name: 'Brannoc', data: toJson(sheet('Brannoc')) } });
  });

  it('is in the DM\'s list, so its absence below is meaningful', async () => {
    expect(JSON.stringify((await agents.gm.get(`${base('alice')}/item-secrets`)).body)).toContain(TEXT);
  });

  it('answers and tells both owners the same', () => {
    expect(answers.alice.length).toBeGreaterThan(10);
    expect((answers.alice.at(-1) as [string, unknown[]])[1].length).toBeGreaterThan(5);
    expect(answers.alice.map((a) => plain('alice', a))).toEqual(answers.bob.map((b) => plain('bob', b)));
  });

  it.each(MEMBERS)('%s is told nothing of the curse, live or in a read', async (who) => {
    const reads = await Promise.all([`/api/characters/${wizardId}`, `/api/campaigns/${campaignId}/characters`, `/api/campaigns/${campaignId}/log?limit=100`].map(async (path) => (await agents[who].get(path)).body as unknown));
    for (const text of [JSON.stringify(told[who]), JSON.stringify(reads)]) for (const sentinel of [TEXT, secretId, 'item.curse', 'bindsAttunement']) expect(text).not.toContain(sentinel);
  });

  it('is on the sheet of everyone who reads it once the axe is attuned, its event the owner\'s and the DM\'s', async () => {
    for (const who of WHO) heard[who] = [];
    const res = await agents.alice.put(`/api/characters/${wizardId}`).send({ data: sheet('Twin', { inventory: [{ ...AXE, attuned: true }] }) });
    expect(res.status).toBe(200);
    await barrier();
    for (const who of WHO) expect(JSON.stringify(of(who, 'character.updated'))).toContain(TEXT);
    expect(WHO.filter((who) => of(who, 'item.curse.revealed').length > 0)).toEqual(['gm', 'alice']);
  });
});

/**
 * Adventuring gear used (services/itemUse.ts useGear, 2026-12-25). Alice's healer's kit does nothing for a creature that has hit
 * points, is dead or keeps no sheet, and says so in one sentence; a creature she is not sent is answered as one that is not there.
 * What the DM does with it on NPC sheets, and the note on a creature without death saves, reach the DM alone.
 */
describe('a healer\'s kit used on creatures the players know little of', () => {
  const HELD = 'The healer\'s kit cannot help that creature';
  const KIT = { name: 'Healer\'s Kit', quantity: 1 };
  const NOTE = 'which makes no death saves';
  const down = { hp: { maximum: 300, current: 0, temporary: 0 } };
  const told = {} as Record<Who, string>;
  const answers: Record<string, string | undefined> = {};

  beforeAll(async () => {
    const npc = (more: Record<string, unknown>) => prisma.character.update({ where: { id: npcId }, data: { data: toJson(sheet(NPC_NAME, { inventory: [KIT], ...more })) } });
    const orcAt = (current: number) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().map((t) => (t.id === 'orc' ? { ...t, hp: { current, max: NPC_HP, temp: 0 } } : t))) } });
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson({ ...wizard(), inventory: [KIT] }) } });
    await prisma.character.update({ where: { id: hiddenSheetId }, data: { data: toJson(sheet(HIDDEN_SHEET_NAME, down)) } });
    await barrier();
    for (const who of WHO) heard[who] = [];
    const use = async (targetTokenId: string) => (await ask('alice', 'item.use', { characterId: wizardId, itemIndex: 0, targetTokenId })).error;
    await npc({});
    answers.standing = await use('warden');
    await npc({ ...down, deathSaves: { successes: 0, failures: 3 } });
    answers.dead = await use('warden');
    await orcAt(NPC_HP);
    answers.orc = await use('orc');
    await orcAt(0);
    answers.orcDown = await use('orc');
    answers.hidden = await use(HIDDEN_TOKEN);
    answers.missing = await use('no-such-token');
    // The DM's own: the Warden's kit on the hidden creature, then on itself.
    await npc(down);
    for (const targetTokenId of [HIDDEN_TOKEN, 'warden']) expect(await ask('gm', 'item.use', { characterId: npcId, itemIndex: 0, targetTokenId })).toMatchObject({ ok: true, done: true, spent: true });
    await barrier();
    for (const who of WHO) told[who] = JSON.stringify(heard[who]);
  });
  afterAll(async () => {
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson(wizard()) } });
    await prisma.character.update({ where: { id: npcId }, data: { data: toJson(sheet(NPC_NAME)) } });
    await prisma.character.update({ where: { id: hiddenSheetId }, data: { data: toJson(sheet(HIDDEN_SHEET_NAME)) } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()) } });
  });

  it('answers Alice one sentence whatever the reason, and a hidden creature as one that is not there', () => {
    expect([answers.standing, answers.dead, answers.orc, answers.orcDown]).toEqual([HELD, HELD, HELD, HELD]);
    expect(answers.hidden).toBe(answers.missing);
  });

  it('the GM is sent the note and both sheets, so their absence is meaningful', () => {
    for (const sentinel of [NOTE, NPC_NAME, HIDDEN_SHEET_NAME]) expect(told.gm).toContain(sentinel);
  });

  it.each(MEMBERS)('%s is sent no note, sheet name, id of a sheet or hidden creature', (who) => {
    for (const sentinel of [NOTE, NPC_NAME, HIDDEN_SHEET_NAME, HIDDEN_NAME, npcId, hiddenSheetId]) expect(told[who]).not.toContain(sentinel);
  });
});

/**
 * A healing potion given (services/itemUse.ts givePotion). Alice is told what her dice gave, in the same words for a creature that
 * is dead, keeps no hit points or is hurt; one she is not sent is answered as one that is not there. The DM's, given to a hidden
 * creature, is rolled in secret.
 */
describe('a healing potion given to creatures the players know little of', () => {
  const POTIONS = { name: 'Potion of Healing', quantity: 9, useRoll: '2d4+2', heals: true };
  const told = {} as Record<Who, string>;
  const secretRolls = {} as Record<Who, number>;
  const answers: Record<string, Reply> = {};

  beforeAll(async () => {
    const npc = (more: Record<string, unknown>) => prisma.character.update({ where: { id: npcId }, data: { data: toJson(sheet(NPC_NAME, { inventory: [POTIONS], ...more })) } });
    // All beside each other.
    const near = tokens().map((t) => ({ ...t, position: { x: 2, y: 2 }, ...(t.id === 'orc' && { hp: null }) }));
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(near), lightingEnabled: false, fogEnabled: false, wallSegments: toJson([]) } });
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson({ ...wizard(), inventory: [POTIONS] }) } });
    await prisma.character.update({ where: { id: hiddenSheetId }, data: { data: toJson(sheet(HIDDEN_SHEET_NAME, { hp: { maximum: 300, current: 1, temporary: 0 } })) } });
    const fight = getState(campaignId);
    const running = fight.active;
    fight.active = false;
    const use = (targetTokenId: string) => ask('alice', 'item.use', { characterId: wizardId, itemIndex: 0, targetTokenId, typed: { total: 7 } });
    await npc({ hp: { maximum: 300, current: 0, temporary: 0 }, deathSaves: { successes: 0, failures: 3 } });
    answers.dead = await use('warden');
    await npc({ hp: { maximum: 300, current: 299, temporary: 0 } });
    answers.nearlyWhole = await use('warden');
    answers.noHitPoints = await use('orc');
    answers.hidden = await use(HIDDEN_TOKEN);
    answers.missing = await use('no-such-token');
    await barrier();
    for (const who of WHO) told[who] = JSON.stringify(heard[who]);
    for (const who of WHO) heard[who] = [];
    answers.gm = await ask('gm', 'item.use', { characterId: npcId, itemIndex: 0, targetTokenId: HIDDEN_TOKEN });
    await barrier();
    for (const who of WHO) {
      secretRolls[who] = heard[who].filter(([e, p]) => e.startsWith('dice.') && (p as { kind?: string }).kind === 'heal').length;
      told[who] += JSON.stringify(heard[who]);
    }
    fight.active = running;
  });
  afterAll(async () => {
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson(wizard()) } });
    await prisma.character.update({ where: { id: npcId }, data: { data: toJson(sheet(NPC_NAME)) } });
    await prisma.character.update({ where: { id: hiddenSheetId }, data: { data: toJson(sheet(HIDDEN_SHEET_NAME)) } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()), fogEnabled: true } });
  });

  it('answers Alice the same whatever became of it, and a hidden creature as one that is not there', () => {
    const given = { ok: true, item: 'healingPotion', done: true, spent: true, rolled: 7 };
    expect([answers.dead, answers.nearlyWhole, answers.noHitPoints]).toEqual([{ ...given, left: 8 }, { ...given, left: 7 }, { ...given, left: 6 }]);
    expect(answers.hidden).toMatchObject({ ok: false });
    expect(answers.hidden).toEqual(answers.missing);
  });

  it('the GM is sent the sheets and the secret roll, so their absence is meaningful', () => {
    expect(answers.gm).toMatchObject({ ok: true, healed: expect.any(Number) });
    for (const sentinel of [NPC_NAME, HIDDEN_SHEET_NAME, 'Apply it by hand']) expect(told.gm).toContain(sentinel);
    expect(secretRolls.gm).toBeGreaterThan(0);
  });

  it.each(MEMBERS)('%s is sent no sheet name, sheet id, hidden creature, note or secret roll', (who) => {
    for (const sentinel of [NPC_NAME, HIDDEN_SHEET_NAME, HIDDEN_NAME, npcId, hiddenSheetId, 'Apply it by hand']) expect(told[who]).not.toContain(sentinel);
    expect(secretRolls[who]).toBe(0);
  });
});

/**
 * Potions mixed in an NPC (services/potions.ts, 2027-01-01): the card, the potions' names and the table are the DMs' alone, as the one
 * for Alice's own potions is.
 */
describe('a potion drunk while another may still work', () => {
  const FIRST = 'Elixir of Glasswort';
  const SECOND = 'Elixir of Duskmint';
  const TABLE = `Potions mixed`;
  const told = {} as Record<Who, string>;
  const answers: Reply[] = [];

  beforeAll(async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { rules: { potionMixing: true } } });
    await prisma.campaignTable.create({ data: { campaignId, name: TABLE, die: 'd4', rows: toJson([{ from: 1, to: 4, text: 'Fizz' }]) } });
    await barrier();
    for (const who of WHO) heard[who] = [];
    for (const itemName of [FIRST, SECOND]) await ask('gm', 'item.drunk', { characterId: npcId, itemName });
    for (const itemName of [FIRST, SECOND]) answers.push(await ask('alice', 'item.drunk', { characterId: wizardId, itemName }));
    await until(() => of('gm', 'event.prompt').length >= 2, 'the cards');
    await barrier();
    for (const who of WHO) told[who] = JSON.stringify(heard[who]);
  });
  afterAll(async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { rules: {} } });
    // Held cards are sent again to a DM who joins later.
    clearEventPrompts(campaignId);
    await prisma.campaignTable.deleteMany({ where: { campaignId, name: TABLE } });
    await prisma.timeClock.deleteMany({ where: { campaignId } });
  });

  it('the GM is sent both cards, so their absence is meaningful', () => {
    for (const sentinel of [FIRST, SECOND, TABLE, NPC_NAME]) expect(told.gm).toContain(sentinel);
  });

  it('answers Alice alike whether two met or not', () => expect(answers).toEqual([{ ok: true }, { ok: true }]));

  it.each(MEMBERS)('%s is sent nothing of it', (who) => {
    for (const sentinel of [FIRST, SECOND, TABLE, NPC_NAME]) expect(told[who]).not.toContain(sentinel);
  });
});

/**
 * A weapon coated with an injury poison (services/itemUse.ts coatWeapon, 2027-01-01). What the DM puts on an NPC's blade is the
 * DM's alone: its name, its DC and its dice reach nobody else, as it is put on and as a hit takes it off.
 */
describe('a poison the DM puts on an NPC\'s weapon', () => {
  const VENOM = 'Sable Resin';
  let eventId = '';
  const told = {} as Record<Who, string>;
  const effect = { name: VENOM, source: { kind: 'item', name: VENOM }, modifiers: [], trigger: { on: 'hit', save: { ability: 'con', dc: 27 }, action: { damage: { count: 13, sides: 4 }, type: 'poison' }, coats: { pieces: 1 } } };

  beforeAll(async () => {
    await prisma.character.update({ where: { id: npcId }, data: { data: toJson(sheet(NPC_NAME, { inventory: [{ name: VENOM, quantity: 1, effects: [effect] }, { name: 'Dagger', equipped: true }] })) } });
    await barrier();
    for (const who of WHO) heard[who] = [];
    expect(await ask('gm', 'item.use', { characterId: npcId, itemIndex: 0, weapon: 'Dagger' })).toMatchObject({ ok: true, done: true });
    const hit = await ask('gm', 'combat.request', {
      kind: 'attack', mapId, actorTokenId: 'warden', targetTokenId: 'pc', roll: { expression: '1d1+99' }, weapon: { name: 'Dagger' }, weaponAttack: { range: 5 },
      damage: { expression: '1d1+1', parts: [{ expression: '1d1+1', type: 'piercing' }] },
    });
    expect(hit).toMatchObject({ ok: true });
    eventId = hit.eventId!;
    await barrier();
    for (const who of WHO) told[who] = JSON.stringify(heard[who]);
  });
  afterAll(async () => {
    // An open event is sent again to every page that joins later.
    await prisma.combatEvent.deleteMany({ where: { id: eventId } });
    await prisma.activeEffect.deleteMany({ where: { campaignId, targetCharacterId: npcId } });
    await prisma.character.update({ where: { id: npcId }, data: { data: toJson(sheet(NPC_NAME)) } });
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson(wizard()) } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()) } });
  });

  it('the GM is sent it, so its absence is meaningful', () => {
    expect(told.gm).toContain(`${VENOM}: Dagger`);
  });

  it.each(MEMBERS)('%s is sent neither its name nor its dice', (who) => {
    expect(told[who]).not.toContain(VENOM);
    expect(told[who]).not.toContain('13d4');
  });
});

describe('a weapon\'s spray that catches a hidden creature', () => {
  const RIFLE = { name: 'Rifle', quantity: 1, equipped: true, kind: 'weapon', subtype: 'Martial ranged weapon', damage: '2d8 piercing', properties: ['Ammunition (range 40/120)', 'Spray fire'] };
  const told = {} as Record<Who, string>;
  let before: string[] = [];

  beforeAll(async () => {
    before = (await prisma.combatEvent.findMany({ where: { campaignId }, select: { id: true } })).map((e) => e.id);
    await prisma.campaign.update({ where: { id: campaignId }, data: { rules: toJson({ firearms: true }) } });
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson({ ...wizard(), inventory: [RIFLE, { name: 'Rifle Bullets', quantity: 30, subtype: 'Ammunition' }] }) } });
    // The hidden creature stands beside Bob's character, in the cube around it.
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().map((t) => (t.id === HIDDEN_TOKEN ? { ...t, position: { x: 3, y: 1 } } : t))) } });
    await barrier();
    for (const who of WHO) heard[who] = [];
    expect((await ask('alice', 'item.use', { characterId: wizardId, itemIndex: 0, fire: 'spray', targetTokenId: 'bob' })).error).toBeUndefined();
    await barrier();
    for (const who of WHO) told[who] = JSON.stringify(heard[who]);
  });
  afterAll(async () => {
    // A later block's reload would be sent this save again.
    await prisma.combatEvent.deleteMany({ where: { campaignId, id: { notIn: before } } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { rules: toJson({}) } });
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson(wizard()) } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()) } });
  });

  it('the GM is sent the hidden creature among its targets, so its absence is meaningful', () => {
    expect(told.gm).toContain(HIDDEN_TOKEN);
  });

  it.each(MEMBERS)('%s is sent nothing of the hidden creature or its sheet', (who) => {
    for (const sentinel of [HIDDEN_TOKEN, HIDDEN_NAME, HIDDEN_SHEET_NAME, hiddenSheetId]) expect(told[who]).not.toContain(sentinel);
  });
});

describe('a Medicine check and a far spell on creatures the players know little of', () => {
  type Aid = { ok: boolean; error?: string; firstAid?: string };
  const answers = {} as Record<string, Aid>;

  beforeAll(async () => {
    const down = { hp: { maximum: 300, current: 0, temporary: 0 } };
    const dead = { deathSaves: { successes: 0, failures: 3 } };
    const npc = (more: Record<string, unknown>) => prisma.character.update({ where: { id: npcId }, data: { data: toJson(sheet(NPC_NAME, more)) } });
    await prisma.character.update({ where: { id: hiddenSheetId }, data: { data: toJson(sheet(HIDDEN_SHEET_NAME, down)) } });
    const check = async (key: string, targetTokenId: string) => { answers[key] = (await ask('alice', 'check.roll', { tokenId: 'pc', skill: 'medicine', targetTokenId })) as Aid; };
    // The Warden stands 40 feet from Aldra.
    await npc(down);
    await check('dying', 'warden');
    await npc({ ...down, ...dead });
    await check('dead', 'warden');
    await check('hidden', HIDDEN_TOKEN);
    await check('missing', 'no-such-token');
    const cast = async (key: string, target: string) => { answers[key] = (await ask('alice', 'combat.request', { kind: 'cast', mapId, actorTokenId: 'pc', targetTokenIds: [target], spell: { name: 'Cure Wounds' } })) as Aid; };
    await cast('castHidden', HIDDEN_TOKEN);
    await cast('castMissing', 'no-such-token');
  });
  afterAll(async () => {
    await prisma.character.update({ where: { id: npcId }, data: { data: toJson(sheet(NPC_NAME)) } });
    await prisma.character.update({ where: { id: hiddenSheetId }, data: { data: toJson(sheet(HIDDEN_SHEET_NAME)) } });
  });

  it('tells a far player nothing of whether the creature is dying or dead', () => {
    expect([answers.dying?.ok, answers.dying?.firstAid]).toEqual([true, 'outOfReach']);
    expect([answers.dead?.ok, answers.dead?.firstAid]).toEqual([true, 'outOfReach']);
  });

  it('answers of a hidden creature as of one that is not there', () => {
    expect(answers.hidden?.firstAid).toBeUndefined();
    expect(answers.missing?.firstAid).toBeUndefined();
    expect([answers.hidden?.ok, answers.hidden?.error]).toEqual([answers.missing?.ok, answers.missing?.error]);
    expect(answers.castHidden).toEqual(answers.castMissing);
  });
});

/**
 * The orc stands under the map's manual fog: Alice's page holds its token and does not draw it. Whatever she aims at it is
 * answered as a creature that is not there, and nobody but her hears of it. Her own character under the fog stays hers to name.
 */
describe('a creature under the manual fog, named by a player', () => {
  const KIT = { name: 'Healer\'s Kit', quantity: 1 };
  const EFFECT = { name: 'Chilled', source: { kind: 'spell', name: 'Chilled' }, modifiers: [] };
  const aims: Record<string, (targetTokenId: string) => [event: string, payload: object]> = {
    // No d20: a natural 20 on the attack that goes on would be a critical hit, which later reloads send again.
    'an attack': (targetTokenId) => ['combat.request', { kind: 'attack', mapId, actorTokenId: 'pc', targetTokenId, roll: { expression: '1d1+5' }, damage: { expression: '1d4' } }],
    'an effect': (targetTokenId) => ['effect.apply', { targets: [{ tokenId: targetTokenId }], effect: EFFECT, sourceCharacterId: wizardId }],
    'an item': (targetTokenId) => ['item.use', { characterId: wizardId, itemIndex: 0, targetTokenId }],
    'a grapple': (targetTokenId) => ['contest.start', { kind: 'grapple', mapId, tokenId: 'pc', targetTokenId }],
    'healing': (targetTokenId) => ['feature.heal', { requestId: randomUUID(), characterId: wizardId, featureIndex: 0, featureName: 'Lay on Hands', targets: [{ tokenId: targetTokenId, points: 1 }], anyway: true }],
    'a mark': (targetTokenId) => ['effect.mark', { id: markId, target: { tokenId: targetTokenId } }],
    'Help': (targetTokenId) => ['economy.use', { tokenId: 'pc', action: 'help', help: 'check', targetTokenId }],
    'a push': (tokenId) => ['token.push', { mapId, tokenId, fromTokenId: 'pc', feet: 5, direction: 'away' }],
  };
  const SEE = 'You cannot see that token';
  const FIND = 'Token not found';
  /** The sight's own words, so that no other refusal stands in for it. */
  const words: Record<string, string> = { 'an attack': FIND, 'an effect': SEE, 'an item': SEE, 'a grapple': FIND, healing: SEE, 'a mark': SEE, Help: FIND, 'a push': `${FIND}.` };
  let markId = '';
  let before: ReturnType<typeof getState>;

  beforeAll(async () => {
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson({
      ...wizard(), inventory: [KIT], level: 4, classes: [{ name: 'Paladin', level: 4 }],
      featuresAndTraits: [{ name: 'Lay on Hands', description: '', pool: { max: { class: 'paladin', times: 5 }, used: 0, recharge: 'long' } }],
    }) } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()), fogEnabled: true, fogData: noFog({ x: 3, y: 6 }, { x: 1, y: 1 }) } });
    before = getState(campaignId);
    const place = (tokenId: string, characterId: string | null) => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type: 'npc' as const, disposition: null, characterId });
    setState(campaignId, { ...before, active: true, round: 1, currentTokenId: 'pc', combatants: [place('pc', wizardId), place('bob', bobPcId)] });
    expect(await ask('alice', 'effect.apply', { targets: [{ tokenId: 'pc' }], sourceCharacterId: wizardId, effect: srdSpellEffect("Hunter's Mark") })).toMatchObject({ ok: true });
    markId = (await prisma.activeEffect.findFirstOrThrow({ where: { campaignId, targetCharacterId: wizardId, effect: { path: ['name'], equals: "Hunter's Mark" } } })).id;
    await barrier();
  });
  afterAll(async () => {
    setState(campaignId, before);
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson(wizard()) } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()), fogData: noFog() } });
  });

  it.each(Object.keys(aims))('%s at it is answered as at a creature that is not there, and tells nobody', async (what) => {
    for (const who of WHO) heard[who] = [];
    const [there, missing] = [await ask('alice', ...aims[what]('orc')), await ask('alice', ...aims[what]('no-such-token'))];
    expect(there).toEqual({ ok: false, error: words[what] });
    expect(there).toEqual(missing);
    await barrier();
    const [[, first], [, second]] = heard.alice.filter(([e]) => e.startsWith('ack:'));
    expect(first).toEqual(second);
    // The barrier's own roll names the turn it was made in.
    const isBarrier = (p: unknown) => ((p as { label?: string | null }).label ?? '').startsWith('barrier ');
    for (const who of WHO) expect({ who, heard: heard[who].filter(([, p]) => !isBarrier(p) && /"orc"|Orc/.test(JSON.stringify(p))) }).toEqual({ who, heard: [] });
  });

  it.each(Object.keys(aims))('%s at it asks the database as much as at one that is not there, so the time tells nothing', async (what) => {
    const reads = async (target: string) => {
      await barrier();
      const spies = [
        jest.spyOn(prisma.map, 'findFirst'), jest.spyOn(prisma.map, 'findUnique'), jest.spyOn(prisma.map, 'findMany'), jest.spyOn(prisma.campaign, 'findUnique'),
        jest.spyOn(prisma.character, 'findMany'), jest.spyOn(prisma.character, 'findFirst'), jest.spyOn(prisma.activeEffect, 'findMany'),
      ];
      await ask('alice', ...aims[what](target));
      const counts = spies.map((s) => s.mock.calls.length);
      spies.forEach((s) => s.mockRestore());
      return counts;
    };
    const there = await reads('orc');
    expect(there.some((n) => n > 0)).toBe(true);
    expect(await reads('no-such-token')).toEqual(there);
  });

  it('a spell on it is dispelled by nobody who is not shown it: answered as an effect that is not there', async () => {
    expect(await ask('gm', 'effect.apply', { targets: [{ tokenId: 'orc' }], effect: { ...srdSpellEffect('Bless'), name: 'Bless' }, sourceTokenId: 'orc' })).toMatchObject({ ok: true });
    const { id } = await prisma.activeEffect.findFirstOrThrow({ where: { campaignId, targetTokenId: 'orc' } });
    const dispel = (effectId: string) => ask('alice', 'effect.dispel', { id: effectId, slotLevel: 3, casterCharacterId: wizardId, slotSpent: true });
    expect(await dispel(id)).toEqual({ ok: false, error: 'Effect not found' });
    expect(await dispel(randomUUID())).toEqual({ ok: false, error: 'Effect not found' });
    expect(await prisma.activeEffect.count({ where: { id } })).toBe(1);
  });

  it('pushed by the GM, it is named in the chat to the GM alone; once it stands in the open and stays there, to all', async () => {
    const lines = (who: Who) => of(who, 'chat.system').map((p) => (p as { content: string }).content);
    const push = async () => {
      for (const who of WHO) heard[who] = [];
      expect(await ask('gm', 'token.push', { mapId, tokenId: 'orc', fromTokenId: 'warden', feet: 5, direction: 'away' })).toMatchObject({ ok: true, moved: true });
      await until(() => lines('gm').length > 0, 'the push\'s line');
      await barrier();
    };
    await push();
    expect(lines('gm')).toEqual([expect.stringMatching(/^Orc is pushed/)]);
    for (const who of MEMBERS) expect({ who, lines: lines(who) }).toEqual({ who, lines: [] });
    await prisma.map.update({ where: { id: mapId }, data: { fogData: noFog() } });
    await push();
    for (const who of MEMBERS) expect({ who, lines: lines(who) }).toEqual({ who, lines: [expect.stringMatching(/^Orc is pushed/)] });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()), fogData: noFog({ x: 3, y: 6 }, { x: 1, y: 1 }) } });
  });

  it('is hers to aim at once its square is revealed, and the GM\'s before, so the refusals above are the fog\'s', async () => {
    expect(await ask('gm', 'effect.apply', { targets: [{ tokenId: 'orc' }], effect: EFFECT })).toMatchObject({ ok: true });
    expect(await ask('alice', 'effect.apply', { targets: [{ tokenId: 'pc' }], effect: EFFECT, sourceCharacterId: wizardId })).toMatchObject({ ok: true });
    await prisma.map.update({ where: { id: mapId }, data: { fogData: noFog() } });
    expect(await ask('alice', ...aims['an attack']('orc'))).toMatchObject({ ok: true });
  });
});

/**
 * Alice's Lay on Hands (services/featureHeal.ts) on creatures she knows little of: her answer reads the same whatever they are and
 * whatever they carry, a creature she is not sent is answered as one that is not there, and who got what goes to the DM alone.
 */
describe('a pool of healing spent on creatures the players know little of', () => {
  const FEATURE = { name: 'Lay on Hands', description: '', pool: { max: { class: 'paladin', times: 5 }, used: 0, recharge: 'long' } };
  const told = {} as Record<Who, string>;
  const live = {} as Record<Who, Array<[string, unknown]>>;
  const answers: Record<string, unknown> = {};

  beforeAll(async () => {
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson({ ...wizard(), level: 4, classes: [{ name: 'Paladin', level: 4 }], featuresAndTraits: [FEATURE] }) } });
    const orc = (more: Record<string, unknown>) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().map((t) => (t.id === 'orc' ? { ...t, ...more } : t))) } });
    await barrier();
    for (const who of WHO) heard[who] = [];
    const use = async (tokenId: string, extra: Record<string, unknown> = {}) => {
      const { points, ...answer } = await ask('alice', 'feature.heal', { requestId: randomUUID(), characterId: wizardId, featureIndex: 0, featureName: 'Lay on Hands', targets: [{ tokenId, points: 2, ...extra }], anyway: true }) as unknown as Record<string, unknown>;
      return { ...answer, spent: (points as { spent: number } | undefined)?.spent };
    };
    await orc({ hp: { current: 1, max: NPC_HP, temp: 0 } });
    answers.hurt = await use('orc');
    await orc({});
    answers.full = await use('orc');
    await orc({ hp: { current: 1, max: NPC_HP, temp: 0 }, statBlock: { ...block, creatureType: 'Medium undead' } });
    answers.undead = await use('orc');
    answers.npc = await use('warden');
    answers.hidden = await use(HIDDEN_TOKEN);
    answers.missing = await use('no-such-token');
    await barrier();
    for (const who of WHO) { live[who] = [...heard[who]]; told[who] = JSON.stringify(heard[who]); }
  });
  afterAll(async () => {
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson(wizard()) } });
    await prisma.character.update({ where: { id: npcId }, data: { data: toJson(sheet(NPC_NAME)) } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()) } });
  });

  it('answers Alice the same for a hurt, a full and an undead creature and an NPC\'s sheet', () => {
    expect(answers.hurt).toEqual({ ok: true, total: 2, spent: 2, healed: [{ tokenId: 'orc' }] });
    expect(answers.full).toEqual(answers.hurt);
    expect(answers.undead).toEqual(answers.hurt);
    expect(answers.npc).toEqual({ ...(answers.hurt as object), healed: [{ tokenId: 'warden' }] });
    expect(answers.hidden).toEqual(answers.missing);
  });

  it('sends every member as many events for the undead as for the others', () => {
    for (const who of MEMBERS) expect(live[who].filter(([e]) => e === 'effect.hook')).toEqual([]);
    expect(live.gm.filter(([e]) => e === 'effect.hook')).toHaveLength(4);
  });

  it('the GM is told who got what, so its absence is meaningful', () => {
    expect(told.gm).toContain('no effect on an undead');
  });

  it.each(MEMBERS)('%s is sent no note, no type, no hit points and no name of the NPC sheet or the hidden creature', (who) => {
    for (const sentinel of ['no effect on', 'undead', NPC_NAME, HIDDEN_NAME, HIDDEN_TOKEN, npcId]) expect(told[who]).not.toContain(sentinel);
    expect(found(told[who], HP_FORMS)).toEqual([]);
  });
});

/**
 * A plain creature's spellcasting (utils/creatureSpells.ts): what the GM's state counts of it goes to no member, not even
 * the one who controls the creature, as of a summoned one.
 */
describe('a spellcasting creature a player controls', () => {
  const SENTINELS = ['cone of cold', 'greater invisibility', 'level spellcaster', 'slotsUsed', 'spellsUsed', 'spellsUnread', 'creatureState', 'saveDc'];
  const told = {} as Record<Who, string>;
  let before: unknown;

  beforeAll(async () => {
    before = (await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens;
    const casting = { ...block, traits: [...MAGE.traits, ...DROW.traits] };
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().map((t) => (t.id === 'orc' ? { ...t, controlledBy: ids.carl, statBlock: casting } : t))) } });
    await barrier();
    for (const who of WHO) heard[who] = [];
    for (const change of [{ slot: { level: 5, step: 1 } }, { spell: { key: 'darkness', step: 1 } }]) {
      expect(await ask('gm', 'token.creature.update', { mapId, tokenId: 'orc', ...change })).toMatchObject({ ok: true });
    }
    for (const who of MEMBERS) {
      expect(await ask(who, 'token.creature.get', { mapId, tokenId: 'orc' })).toMatchObject({ ok: false });
      expect(await ask(who, 'token.creature.update', { mapId, tokenId: 'orc', slot: { level: 1, step: 1 } })).toMatchObject({ ok: false });
    }
    await sendMap();
    await barrier();
    for (const who of WHO) told[who] = JSON.stringify(heard[who]);
  });

  afterAll(async () => {
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(before) } });
  });

  it('the GM is sent the slots and the spells, so their absence is meaningful', () => {
    for (const sentinel of ['cone of cold', 'saveDc', 'spellsUnread']) expect(told.gm).toContain(sentinel);
  });

  it.each(MEMBERS)('%s is sent neither the state nor the spells, live or with the map', async (who) => {
    const agent = request.agent(app);
    expect((await agent.post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
    const map = JSON.stringify((await agent.get(`/api/campaigns/${campaignId}/maps/${mapId}`).expect(200)).body);
    for (const text of [told[who], map]) {
      for (const sentinel of SENTINELS) expect({ sentinel, found: text.includes(sentinel) }).toEqual({ sentinel, found: false });
    }
  });
});

/** The damage of a told cast stands with its combat event (services/dice.ts castOf): a hidden creature's two are both the GM's. */
describe('the damage of a hidden creature\'s told cast', () => {
  const SPELL = `Gloom Lance ${runId}`;
  const linked = async (id: string) => (await prisma.diceRoll.findUniqueOrThrow({ where: { id }, select: { combatEventId: true } })).combatEventId;
  const told = {} as Record<Who, string>;
  const past = {} as Record<Who, string>;
  let eventId = '';
  let own: string | null = 'none';

  beforeAll(async () => {
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()) } });
    await barrier();
    for (const who of WHO) heard[who] = [];
    eventId = (await ask('gm', 'combat.request', { kind: 'cast', mapId, actorTokenId: HIDDEN_TOKEN, targetTokenIds: [], spell: { name: SPELL } })).eventId!;
    const damage = await ask('gm', 'dice.roll', { expression: '1d1', purpose: `${SPELL} damage`, kind: 'damage', sheetId: hiddenSheetId, tokenId: HIDDEN_TOKEN, mapId, castEventId: eventId });
    expect(await linked(damage.id!)).toBe(eventId);
    // A player who names the GM's cast for a roll of her own.
    const tried = await ask('alice', 'dice.roll', { expression: '1d1', purpose: 'Claimed damage', kind: 'damage', sheetId: wizardId, castEventId: eventId });
    own = await linked(tried.id!);
    await barrier();
    for (const who of WHO) told[who] = JSON.stringify(heard[who]);
    for (const who of MEMBERS) {
      const agent = request.agent(app);
      expect((await agent.post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
      past[who] = JSON.stringify((await agent.get(`/api/campaigns/${campaignId}/dice-rolls?limit=100`).expect(200)).body);
    }
  });

  it('the GM is sent both as one, so their absence is meaningful', () => {
    expect(told.gm).toContain(SPELL);
    expect(told.gm).toContain(`"combatEventId":"${eventId}"`);
    expect(own).toBeNull();
  });

  it.each(MEMBERS)('%s is sent nothing of either, live or in the history', (who) => {
    for (const text of [told[who], past[who]]) {
      for (const sentinel of [SPELL, eventId, HIDDEN_NAME]) expect({ sentinel, found: text.includes(sentinel) }).toEqual({ sentinel, found: false });
    }
  });
});

/** A public roll names its cast to each member who has a copy of the cast, live and in the history; to everyone else it is the same roll, a free one. */
describe('the damage of a cast one player was not sent', () => {
  const SPELL = `Ember Lance ${runId}`;
  const told = {} as Record<Who, Array<[string, unknown]>>;
  const past = {} as Record<Who, Array<{ id: string; combatEventId?: string }>>;
  const log = {} as Record<Who, Array<{ kind: string; roll?: { id: string }; event?: { id: string }; rolls?: Array<{ id: string; combatEventId?: string }> }>>;
  let eventId = '';
  let rollId = '';
  let linked: string | null = 'none';
  let open: Array<string | null> = [];

  beforeAll(async () => {
    // Bob stands east of a wall, Alice's creature west of it.
    const at: Record<string, [number, number]> = { pc: [1, 1], bob: [9, 9] };
    await prisma.map.update({
      where: { id: mapId },
      data: {
        tokens: toJson(tokens().map((t) => (at[t.id] ? { ...t, position: { x: at[t.id][0], y: at[t.id][1] } } : t))),
        lightingEnabled: true, globalIllumination: true, wallSegments: toJson([{ id: 'wall', x1: 300, y1: 0, x2: 300, y2: 600, type: 'wall' }]),
      },
    });
    await barrier();
    for (const who of WHO) heard[who] = [];
    eventId = (await ask('gm', 'combat.request', { kind: 'cast', mapId, actorTokenId: 'bob', targetTokenIds: [], spell: { name: SPELL } })).eventId!;
    rollId = (await ask('bob', 'dice.roll', { expression: '1d1', purpose: `${SPELL} damage`, kind: 'damage', sheetId: bobPcId, tokenId: 'bob', mapId, castEventId: eventId })).id!;
    linked = (await prisma.diceRoll.findUniqueOrThrow({ where: { id: rollId }, select: { combatEventId: true } })).combatEventId;
    await barrier();
    for (const who of WHO) told[who] = [...heard[who]];
    for (const who of MEMBERS) {
      const agent = request.agent(app);
      expect((await agent.post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
      past[who] = (await agent.get(`/api/campaigns/${campaignId}/dice-rolls?limit=100`).expect(200)).body.rolls;
      log[who] = (await agent.get(`/api/campaigns/${campaignId}/log?limit=100`).expect(200)).body.items;
    }
    // On an unlit map again (as the later blocks expect it), everybody is sent the next cast.
    await prisma.map.update({ where: { id: mapId }, data: { lightingEnabled: false, wallSegments: toJson([]) } });
    const seenByAll = (await ask('gm', 'combat.request', { kind: 'cast', mapId, actorTokenId: 'bob', targetTokenIds: [], spell: { name: SPELL } })).eventId!;
    const second = (await ask('bob', 'dice.roll', { expression: '1d1', purpose: `${SPELL} damage`, kind: 'damage', sheetId: bobPcId, tokenId: 'bob', mapId, castEventId: seenByAll })).id!;
    open = [(await prisma.diceRoll.findUniqueOrThrow({ where: { id: second }, select: { combatEventId: true } })).combatEventId, seenByAll];
  });

  // A later block's reload would send these casts again.
  afterAll(async () => {
    await prisma.combatEvent.deleteMany({ where: { id: { in: [eventId, open[1]!] } } });
  });

  it('a cast everybody was sent takes its roll', () => {
    expect(open[0]).toBe(open[1]);
  });

  it('Alice is not sent the cast, so the check below is meaningful', () => {
    expect(JSON.stringify(told.bob.filter(([e]) => e === 'combat.event'))).toContain(eventId);
    expect(told.alice.filter(([e]) => e === 'combat.event')).toEqual([]);
  });

  it('Bob, who was sent the cast, and the GM have the roll with it, live and in the history', () => {
    expect(linked).toBe(eventId);
    for (const who of ['gm', 'bob'] as const) {
      const live = told[who].filter(([e, p]) => e === 'dice.rolled' && (p as { id: string }).id === rollId).map(([, p]) => (p as { combatEventId?: string }).combatEventId);
      expect({ who, live }).toEqual({ who, live: [eventId] });
    }
    expect(past.bob.find((r) => r.id === rollId)?.combatEventId).toBe(eventId);
    expect(log.bob.find((i) => i.event?.id === eventId)?.rolls).toEqual([expect.objectContaining({ id: rollId, combatEventId: eventId })]);
    expect(log.bob.filter((i) => i.roll?.id === rollId)).toEqual([]);
  });

  it('Alice has the same roll as a free one, once, with no trace of the cast', () => {
    const live = told.alice.filter(([e, p]) => e === 'dice.rolled' && (p as { id: string }).id === rollId).map(([, p]) => p as Record<string, unknown>);
    const bobs = told.bob.find(([e, p]) => e === 'dice.rolled' && (p as { id: string }).id === rollId)![1] as Record<string, unknown>;
    expect(live).toHaveLength(1);
    expect(live[0].result).toBe(bobs.result);
    expect(past.alice.filter((r) => r.id === rollId)).toHaveLength(1);
    expect(log.alice.filter((i) => i.roll?.id === rollId)).toHaveLength(1);
    for (const text of [told.alice, past.alice, log.alice].map((x) => JSON.stringify(x))) {
      expect(text).toContain(rollId);
      expect(text).not.toContain(eventId);
      expect(text).not.toContain('ofCast');
    }
  });
});

/**
 * What a creature concentrates on (services/creatureConcentration.ts): the GM's alone, also for one a player controls. Its
 * spell is on itself and hidden from the players, so that nothing of it is theirs to read, its beginning and its end least of all.
 */
describe('a creature a player controls that concentrates, is hurt and lets go', () => {
  const SPELL = `Umbral Veil ${runId}`;
  const SENTINELS = [SPELL, 'creatureState', 'pendingSaves', 'token.creature.state', 'concentration.result', 'Constitution Save', 'Concentration'];
  const told = {} as Record<Who, string>;
  const quiet = {} as Record<Who, string[]>;
  /** What Carl is answered as he goes on with the spell, while the creature holds it and once it holds nothing. */
  const wentOn: unknown[] = [];
  const hooks = {} as Record<Who, number>;
  let before: unknown;
  let automation: unknown;
  const names = (who: Who) => heard[who].filter(([e, p]) => !(e === 'dice.rolled' && String((p as { label?: string }).label).startsWith('barrier'))).map(([e]) => e);

  beforeAll(async () => {
    before = (await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens;
    ({ automation } = await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId }, select: { automation: true } }));
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { concentration: 'suggest' } } });
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().map((t) => (t.id === 'orc' ? { ...t, controlledBy: ids.carl } : t))) } });
    await barrier();
    for (const who of WHO) heard[who] = [];
    const change = (concentration: object) => ask('gm', 'token.creature.update', { mapId, tokenId: 'orc', concentration });
    expect(await change({ start: { spell: SPELL } })).toMatchObject({ ok: true });
    await prisma.activeEffect.create({ data: { campaignId, targetTokenId: 'orc', sourceTokenId: 'orc', concentrationOf: 'orc', hidden: true, effect: toJson({ name: SPELL, source: { kind: 'spell', name: SPELL }, modifiers: [], concentration: true }) } });
    for (const who of MEMBERS) {
      expect(await ask(who, 'token.creature.update', { mapId, tokenId: 'orc', concentration: { end: true } })).toMatchObject({ ok: false });
      expect(await ask(who, 'token.creature.update', { mapId, tokenId: 'orc', concentration: { save: 'roll' } })).toMatchObject({ ok: false });
    }
    await barrier();
    for (const who of WHO) quiet[who] = names(who);
    expect(await ask('gm', 'token.damage', { mapId, tokenId: 'orc', parts: [{ amount: 4 }] })).toMatchObject({ ok: true });
    await until(() => of('gm', 'token.creature.state').length > 1, 'the save owed at the GM');
    expect(await change({ save: 'roll' })).toMatchObject({ ok: true });
    await until(() => of('gm', 'concentration.result').length > 0, 'the save at the GM');
    await sendMap();
    await barrier();
    for (const who of WHO) told[who] = JSON.stringify(heard[who]);
    for (const who of WHO) heard[who] = [];
    expect(await change({ end: true })).toMatchObject({ ok: true });
    await barrier();
    for (const who of WHO) quiet[who].push(...names(who));
    const goOn = async () => {
      const { eventId, ...answer } = await ask('carl', 'combat.request', { kind: 'cast', mapId, actorTokenId: 'orc', targetTokenIds: [], spell: { name: SPELL }, goesOn: {} });
      wentOn.push({ ...answer, event: typeof eventId });
      // Later stretches reload, and would be sent it again.
      await prisma.combatEvent.deleteMany({ where: { id: eventId } });
    };
    await goOn();
    expect(await change({ start: { spell: SPELL } })).toMatchObject({ ok: true });
    await goOn();
    expect(await change({ end: true })).toMatchObject({ ok: true });
    await until(() => of('gm', 'effect.hook').some((p) => (p as { text: string }).text.includes('does not run on it')), 'the word to the GM');
    await barrier();
    for (const who of WHO) hooks[who] = of(who, 'effect.hook').length;
  });

  afterAll(async () => {
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: toJson(automation ?? {}) } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(before) } });
  });

  it('the GM is sent the spell, the save and its result, so their absence is meaningful', () => {
    for (const sentinel of SENTINELS) expect({ sentinel, found: told.gm.includes(sentinel) }).toEqual({ sentinel, found: true });
  });

  it.each(MEMBERS)('%s is sent none of it, live or with the map', async (who) => {
    const agent = request.agent(app);
    expect((await agent.post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
    const map = JSON.stringify((await agent.get(`/api/campaigns/${campaignId}/maps/${mapId}`).expect(200)).body);
    for (const text of [told[who], map]) {
      for (const sentinel of SENTINELS) expect({ sentinel, found: text.includes(sentinel) }).toEqual({ sentinel, found: false });
    }
  });

  it('answers its player who goes on with the spell the same whether it runs or not, and tells the GM alone', () => {
    expect(wentOn[0]).toMatchObject({ ok: true, event: 'string' });
    expect(wentOn[0]).not.toHaveProperty('warning');
    expect(wentOn[1]).toEqual(wentOn[0]);
    expect(MEMBERS.map((who) => hooks[who])).toEqual([0, 0, 0, 0]);
  });

  it.each(MEMBERS)('%s is sent nothing at all as it begins and as it ends', (who) => {
    // The refusals above are answered to who asked, some as an `error` beside the acknowledgement.
    expect(quiet[who].filter((e) => e !== 'error' && !e.startsWith('ack:'))).toEqual([]);
  });
});

describe('a failed concentration save offered on a player\'s sheet, its numbers the DM\'s', () => {
  let before: Prisma.JsonValue;
  let automation: unknown;

  beforeAll(async () => {
    before = (await prisma.character.findUniqueOrThrow({ where: { id: wizardId } })).data;
    ({ automation } = await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId }, select: { automation: true } }));
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { concentration: 'suggest' } } });
    const concentration = { spell: 'Bless', startedAt: new Date().toISOString(), pendingSaves: [{ dc: 93, damage: 187, hidden: true }] };
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson({ ...(before as object), concentration }) } });
    await barrier();
    for (const who of WHO) heard[who] = [];
    heard.alice.length = 0;
    sockets.gm.emit('concentration.roll', { characterId: wizardId, secret: true });
    await until(() => of('gm', 'concentration.result').length > 0, 'the save at the DM');
    await barrier();
  });

  afterAll(async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: toJson(automation ?? {}) } });
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson(before) } });
  });

  it('tells no member that or how the DM rolled it, its DC or its damage, live or read again', async () => {
    const stored = (await prisma.character.findUniqueOrThrow({ where: { id: wizardId } })).data as { concentration: { pendingSaves: unknown[] } };
    expect(stored.concentration.pendingSaves).toEqual([{ dc: 93, damage: 187, hidden: true, total: null }]);
    const agent = request.agent(app);
    expect((await agent.post('/api/auth/login').send({ email: email('alice'), password: TEST_PASSWORD })).status).toBe(200);
    const read = (await agent.get(`/api/characters/${wizardId}`).expect(200)).body;
    const text = JSON.stringify([...MEMBERS.map((who) => heard[who]), read]);
    expect(text).toContain('pendingSaves');
    for (const number of ['"dc":93', '"damage":187']) expect(text).not.toContain(number);
    expect(JSON.stringify(read.character?.data?.concentration ?? read.data?.concentration)).toContain('"pendingSaves":[]');
    expect(text).not.toContain('"total":null');
    expect(MEMBERS.map((who) => of(who, 'concentration.result'))).toEqual([[], [], [], []]);
  });
});

/** The lair an import gives a creature (services/statblockMarkdown.ts): the GM's alone, also for one a player controls. */
describe('a creature with a lair a player controls', () => {
  const LAIR = `Soot falls ${runId}`;
  const REGION = `Lamps burn low ${runId}`;
  const told = {} as Record<Who, string>;
  let before: unknown;

  beforeAll(async () => {
    before = (await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens;
    const housed = { ...block, lairActions: [{ name: 'Lair Actions', description: LAIR }], regionalEffects: [{ name: 'Regional Effects', description: REGION }] };
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().map((t) => (t.id === 'orc' ? { ...t, controlledBy: ids.carl, statBlock: housed } : t))) } });
    await barrier();
    for (const who of WHO) heard[who] = [];
    expect(JSON.stringify(await ask('gm', 'token.creature.get', { mapId, tokenId: 'orc' }))).toContain(LAIR);
    for (const who of MEMBERS) expect(await ask(who, 'token.creature.get', { mapId, tokenId: 'orc' })).toMatchObject({ ok: false });
    await sendMap();
    await barrier();
    for (const who of WHO) told[who] = JSON.stringify(heard[who]);
  });

  afterAll(async () => {
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(before) } });
  });

  it('the GM is sent it, so its absence is meaningful', () => {
    for (const text of [LAIR, REGION]) expect(told.gm).toContain(text);
  });

  it.each(MEMBERS)('%s is sent nothing of it, live or with the map', async (who) => {
    const agent = request.agent(app);
    expect((await agent.post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
    const map = JSON.stringify((await agent.get(`/api/campaigns/${campaignId}/maps/${mapId}`).expect(200)).body);
    for (const text of [told[who], map]) {
      for (const sentinel of [LAIR, REGION, 'lairActions', 'regionalEffects']) expect({ sentinel, found: text.includes(sentinel) }).toEqual({ sentinel, found: false });
    }
  });
});

/** The same creature with the scene marked as its lair, and one of its regional effects rolled (services/regionalEffects.ts): no member is sent an event more, its controller neither. */
describe('a scene marked as the lair of a creature a player controls', () => {
  const REGION = `Lamps gutter ${runId}`;
  const told = {} as Record<Who, string>;
  let before: unknown;

  beforeAll(async () => {
    before = (await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens;
    const housed = { ...block, regionalEffects: [{ name: REGION, description: 'They go out for 1d4 hours.' }] };
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().map((t) => (t.id === 'orc' ? { ...t, controlledBy: ids.carl, statBlock: housed } : t))) } });
    await barrier();
    for (const who of WHO) heard[who] = [];
    for (const who of MEMBERS) {
      expect(await ask(who, 'lair.regional.get', { mapId })).toMatchObject({ ok: false });
      expect(await ask(who, 'lair.regional.roll', { mapId, tokenId: 'orc', effect: 0, roll: 0 })).toMatchObject({ ok: false });
    }
    expect(await ask('gm', 'initiative.lair.set', { tokenId: 'orc', inLair: true, mapId })).toMatchObject({ ok: true });
    expect(await ask('gm', 'lair.regional.roll', { mapId, tokenId: 'orc', effect: 0, roll: 0 })).toMatchObject({ ok: true });
    await sendMap();
    await barrier();
    for (const who of WHO) told[who] = JSON.stringify(heard[who]);
  });
  afterAll(async () => {
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(before) } });
  });

  it('the DMs are told, so its absence is meaningful', () => {
    for (const text of [REGION, '"lair.regional"', '"lair":true']) expect(told.gm).toContain(text);
  });

  it.each(MEMBERS)('%s is sent nothing of it', (who) => {
    for (const text of [REGION, '"lair.regional"', 'regionalEffects', '"lair"', '1d4 hours']) expect({ text, found: told[who].includes(text) }).toEqual({ text, found: false });
  });
});

/**
 * A spell cast by a raging creature (services/combatEvents.ts `warning`, 2026-12-25): the answer says so to the DM and to who owns
 * the sheet. Carl, who only controls the DM's creature, is answered as for any other cast, and nobody is sent a word of it.
 */
describe('a spell cast by a raging creature whose sheet is the DM\'s', () => {
  const told = {} as Record<Who, string>;
  const answers = {} as Record<'gm' | 'carl', Reply>;

  beforeAll(async () => {
    await prisma.character.update({ where: { id: npcId }, data: { data: toJson(sheet(NPC_NAME, { activeEffects: [{ id: 'rage', name: 'Rage' }] })) } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().map((t) => (t.id === 'warden' ? { ...t, controlledBy: ids.carl } : t))) } });
    await barrier();
    for (const who of WHO) heard[who] = [];
    for (const who of ['gm', 'carl'] as const) answers[who] = await ask(who, 'combat.request', { kind: 'cast', mapId, actorTokenId: 'warden', targetTokenIds: [], spell: { name: 'Mending' } });
    await barrier();
    for (const who of WHO) told[who] = JSON.stringify(heard[who]);
  });
  afterAll(async () => {
    // Casts only told stay in the history a reload sends, which the describes below read.
    await prisma.combatEvent.deleteMany({ where: { id: { in: Object.values(answers).map((a) => (a as { eventId?: string }).eventId ?? '') } } });
    await prisma.character.update({ where: { id: npcId }, data: { data: toJson(sheet(NPC_NAME)) } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()) } });
  });

  it('the DM is told in the answer, so its absence is meaningful', () => {
    expect(answers.gm).toMatchObject({ ok: true, warning: expect.stringMatching(/^Raging/) });
  });
  it('Carl\'s own cast goes through and says nothing of it', () => {
    expect(answers.carl).toMatchObject({ ok: true });
    expect(JSON.stringify(answers.carl)).not.toMatch(/rag/i);
  });
  it.each(MEMBERS)('%s is sent no word of the rage', (who) => {
    expect(told[who]).not.toMatch(/raging|"Rage"/i);
  });
});

/**
 * Turn Undead by Alice's character (services/turnUndead.ts), first on a card the GM resolves, then at once: a creature of
 * undead kind in plain sight that stands its ground, one that is turned, one destroyed, and a hidden and an obscured one that
 * only hear her. No member learns of the last two, of the one that stood, of a challenge rating, a save, a trait or how many
 * were asked; then sunlight on the first, the GM's alone.
 */
describe('undead turned by a player, some of them not in her sight', () => {
  const UNSEEN = `veiled-${runId}`;
  const FORMS: Forms = {
    'the hidden creature': new RegExp(`${HIDDEN_NAME}|${HIDDEN_TOKEN}`), 'the obscured creature\'s name': /Mournful Shade/, 'challenge rating': /challengeRating|destroyedOnFail/,
    'the save': /Wisdom Save|"total":\d+,"note"|"outcome":"stands"/, trait: /Turn Resistance/, sunlight: /In Sunlight/, 'the text for the DM': /cannot willingly move/,
  };
  const turned = {} as Record<Who, Array<[string, unknown]>>;
  let from = new Date();
  let before: { map: { tokens: unknown }; sheet: unknown; automation: unknown };

  beforeAll(async () => {
    before = {
      map: await prisma.map.findUniqueOrThrow({ where: { id: mapId }, select: { tokens: true } }),
      sheet: (await prisma.character.findUniqueOrThrow({ where: { id: wizardId } })).data,
      automation: (await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId } })).automation,
    };
    const undead = (wis: number, challengeRating: string, traits: string[] = []) => ({
      characterId: null, hp: { current: 9, max: 9, temp: 0 },
      statBlock: { ...block, creatureType: 'Medium undead', challengeRating, savingThrows: { wis }, traits: traits.map((name) => ({ name, description: PROSE })) },
    });
    const now = tokens();
    const placed = [
      ...now.filter((t) => t.id === 'pc' || t.id === 'bob'),
      { ...now.find((t) => t.id === 'orc')!, position: { x: 3, y: 2 }, ...undead(90, '1/4', ['Turn Resistance', 'Sunlight Sensitivity']) },
      { ...now.find((t) => t.id === 'warden')!, position: { x: 4, y: 1 }, ...undead(-90, '3') },
      { ...base, id: 'bones', name: 'Bones', type: 'npc', disposition: 'hostile', controlledBy: null, position: { x: 5, y: 1 }, ...undead(-90, '1/4') },
      { ...now.find((t) => t.id === HIDDEN_TOKEN)!, ...undead(-90, '1/4') },
      { ...base, id: UNSEEN, name: 'Mournful Shade', obscured: true, type: 'npc', disposition: 'hostile', controlledBy: null, position: { x: 2, y: 3 }, ...undead(-90, '3') },
    ];
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(placed) } });
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson(sheet('Aldra', { class: 'Cleric', classes: [{ name: 'Cleric', level: 5 }], level: 5 })) } });
    await barrier();
    from = new Date();
    for (const who of WHO) heard[who] = [];
    clearTurnings();
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'suggest' } } });
    expect(await ask('alice', 'undead.turn', { mapId, tokenId: 'pc' })).toEqual({ ok: true });
    await until(() => of('gm', 'undead.turn.card').length > 0, 'the GM\'s card');
    for (const who of WHO) sockets[who].emit('reactions.request_state');
    const { id } = of('gm', 'undead.turn.card')[0] as { id: string };
    for (const who of MEMBERS) {
      expect(await ask(who, 'undead.turn.resolve', { id, choice: 'resolve' })).toEqual({ ok: false, error: 'Only the DM can answer a Turn Undead' });
      expect(await ask(who, 'undead.weakness', { mapId, tokenId: 'orc', weakness: 'sunlight' })).toMatchObject({ ok: false });
    }
    expect(await ask('gm', 'undead.turn.resolve', { id, choice: 'resolve' })).toEqual({ ok: true });
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'auto' } } });
    clearTurnings();
    expect(await ask('alice', 'undead.turn', { mapId, tokenId: 'pc' })).toEqual({ ok: true });
    await until(() => of('gm', 'undead.turned').length === 2, 'both outcomes');
    expect(await ask('gm', 'undead.weakness', { mapId, tokenId: 'orc', weakness: 'sunlight' })).toMatchObject({ ok: true });
    // The hidden one alone: nothing comes of it for a member, as with no undead at all.
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(placed.filter((t) => t.id === 'pc' || t.id === UNSEEN)) } });
    clearTurnings();
    expect(await ask('alice', 'undead.turn', { mapId, tokenId: 'pc' })).toEqual({ ok: true });
    await until(() => of('gm', 'undead.turned').length === 3, 'the last outcome');
    await barrier();
    for (const who of WHO) turned[who] = [...heard[who]];
  });

  afterAll(async () => {
    clearTurnings();
    await prisma.activeEffect.deleteMany({ where: { campaignId, effect: { path: ['name'], string_contains: 'Turned' } } });
    await prisma.activeEffect.deleteMany({ where: { campaignId, effect: { path: ['name'], string_contains: 'In Sunlight' } } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(before.map.tokens) } });
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson(before.sheet) } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: toJson(before.automation) } });
  });

  it('the GM is told every creature, in every form the checks below look for', () => {
    expect(found(JSON.stringify(turned.gm), FORMS)).toEqual(every(FORMS));
    const [first] = turned.gm.filter(([e]) => e === 'undead.turned').map(([, p]) => (p as { results: Array<{ tokenId: string; outcome: string }> }).results);
    expect(Object.fromEntries(first.map((r) => [r.tokenId, r.outcome]))).toEqual({ orc: 'stands', warden: 'turned', bones: 'destroyed', [HIDDEN_TOKEN]: 'destroyed', [UNSEEN]: 'turned' });
  });

  it.each(MEMBERS)('%s learns only which creatures in plain sight were turned or destroyed', async (who) => {
    const own = turned[who].filter(([e]) => e.startsWith('undead.'));
    const told = (results: unknown[]) => ['undead.turned', { mapId, clericTokenId: 'pc', results }];
    // The second time Bones is down already.
    expect(own).toEqual([told([{ tokenId: 'warden', outcome: 'turned' }, { tokenId: 'bones', outcome: 'destroyed' }]), told([{ tokenId: 'warden', outcome: 'turned' }])]);
    expect(turned[who].filter(([e]) => e === 'effect.hook' || e === 'dice.rolled.secret')).toEqual([]);
    const agent = request.agent(app);
    expect((await agent.post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
    const history = JSON.stringify((await agent.get(`/api/campaigns/${campaignId}/dice-rolls?limit=100`).expect(200)).body);
    // The log holds rolls of earlier stretches: only what this one adds is looked for there.
    expect(history).not.toMatch(/Turn Undead|Mournful Shade/);
    expect(await visibleLog(campaignId, ids[who], false, from, new Date())).not.toMatch(/Turn Undead|Mournful Shade/);
    expect(found(JSON.stringify(turned[who]), FORMS)).toEqual([]);
  });
});

/**
 * A group's initiative (services/initiative.ts rollInitiativeGroup): three wolves, one hidden and one obscured under
 * another name, beside an orc of the same value; the same scene without the hidden wolf; and the same with a single roll
 * for each. The obscured one rolls alone. Members get the order and one log row for the open wolf, the same each time;
 * which wolves rolled together, and how many, is the GM's alone.
 */
describe('initiative rolled for a group with a hidden and an obscured member', () => {
  const [OPEN, HIDDEN, VEILED] = ['open', 'hidden', 'veiled'].map((n) => `wolf-${n}-${runId}`);
  const VEILED_NAME = `Snowcoat ${runId}`;
  const KIND = `Wolf ${runId}`;
  const scenes = {} as Record<'with' | 'without' | 'single', Record<Who, Array<[string, unknown]>>>;
  let answer: unknown;
  let refusal: unknown;
  let before: unknown;
  let fight: ReturnType<typeof getState>;
  let templateId = '';

  async function scene(name: 'with' | 'without' | 'single'): Promise<void> {
    const wolf = (id: string, extra: object) => ({ ...base, id, name: KIND, position: { x: 5, y: 5 }, controlledBy: null, type: 'npc', disposition: 'hostile', hp: null, creatureTemplateId: templateId, statBlock: { abilities: { dex: 14 } }, ...extra });
    const wolves = [...(name !== 'without' ? [wolf(HIDDEN, { visible: false })] : []), wolf(VEILED, { name: VEILED_NAME, obscured: true }), wolf(OPEN, {})];
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([...tokens(), ...wolves]) } });
    clearState(campaignId);
    // The orc's place among the ties: after the hidden wolf, before those the players are sent.
    setState(campaignId, { active: false, round: 0, currentTokenId: null, combatants: [...(name !== 'without' ? [HIDDEN] : []), 'orc', VEILED, OPEN].map((tokenId) => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative: 12, hp: null, type: 'npc' as const, disposition: null, characterId: null })) });
    await barrier();
    for (const who of WHO) heard[who] = [];
    const random = jest.spyOn(Math, 'random').mockReturnValue(9 / 20 + 0.01);
    try {
      if (name === 'single') {
        const orders = of('gm', 'initiative.state').length;
        for (const [n, w] of wolves.entries()) {
          sockets.gm.emit('initiative.roll', { mapId, tokenId: w.id });
          await until(() => of('gm', 'initiative.state').length > orders + n, 'the order after a single roll');
        }
      } else {
        const asked = await ask('gm', 'initiative.rollGroup', { mapId, tokenIds: wolves.map((w) => w.id) });
        expect(asked).toMatchObject({ ok: true });
        if (name === 'with') answer = asked;
      }
    } finally {
      random.mockRestore();
    }
    await barrier();
    scenes[name] = Object.fromEntries(WHO.map((who) => [who, heard[who].filter(([, p]) => !String((p as { label?: string } | null)?.label ?? '').startsWith('barrier '))])) as Record<Who, Array<[string, unknown]>>;
  }

  beforeAll(async () => {
    before = (await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens;
    fight = structuredClone(getState(campaignId));
    templateId = (await prisma.creatureTemplate.create({ data: { name: KIND, campaignId, gameSystem: 'FIFTH_EDITION', source: 'custom', statBlock: { abilities: { dex: 14 } }, size: { width: 1, height: 1 } } })).id;
    await scene('without');
    await scene('with');
    await scene('single');
    refusal = await ask('alice', 'initiative.rollGroup', { mapId, tokenIds: [OPEN] });
  });

  afterAll(async () => {
    setState(campaignId, fight);
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(before) } });
    await prisma.creatureTemplate.delete({ where: { id: templateId } });
  });

  it('tells the DM the group and its size, so their absence below is meaningful', () => {
    expect(answer).toEqual({ ok: true, rolls: [{ tokenIds: [HIDDEN, OPEN], value: 12 }, { tokenIds: [VEILED], value: 12 }] });
    expect(scenes.with.gm.filter(([e]) => e === 'dice.rolled').map(([, p]) => (p as { realName?: string }).realName)).toEqual([`${KIND} x2`, VEILED_NAME]);
  });

  it('refuses a player', () => {
    expect(refusal).toEqual({ ok: false, error: 'Only the DM can roll initiative for a group' });
  });

  it.each(MEMBERS)('%s is sent the order and one row under the open wolf\'s name, the same as without the hidden one', async (who) => {
    const plain = (list: Array<[string, unknown]>) => JSON.stringify(list)
      .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, 'id').replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, 'time').replace(/barrier [0-9a-f]+/g, 'barrier');
    expect(scenes.with[who].map(([e]) => e)).toEqual(['dice.rolled', 'initiative.state']);
    expect(scenes.with[who][0][1]).toMatchObject({ characterName: KIND, purpose: `${KIND} Initiative`, result: 12, secret: false });
    expect(plain(scenes.with[who])).toBe(plain(scenes.without[who]));
    // After single rolls the last order and the open wolf's row are the same; the obscured one's row, there public, names nobody.
    const rows = (name: 'with' | 'single') => scenes[name][who].filter(([e]) => e === 'dice.rolled');
    expect(plain(rows('single').filter(([, p]) => (p as { characterName?: string }).characterName !== 'Unknown creature'))).toBe(plain(rows('with')));
    expect(plain(scenes.single[who].filter(([e]) => e === 'initiative.state').slice(-1).map(([, p]) => ['order', (p as Order).combatants?.map((c) => [c.tokenId, c.initiative]).sort()])))
      .toBe(plain(scenes.with[who].filter(([e]) => e === 'initiative.state').map(([, p]) => ['order', (p as Order).combatants?.map((c) => [c.tokenId, c.initiative]).sort()])));
    const agent = request.agent(app);
    expect((await agent.post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
    for (const text of [JSON.stringify(scenes.with[who]), await historyText(agent)]) {
      for (const sentinel of [HIDDEN, VEILED_NAME, `${KIND} x`, 'realName', templateId, 'tokenIds']) expect({ sentinel, found: text.includes(sentinel) }).toEqual({ sentinel, found: false });
    }
  });
});

/**
 * Alice's features that ask others for a save (services/featureSave.ts): a cry that does nothing to fiends, over a creature that
 * passes, a fiend nobody knows for one and a hidden creature; the same with the hidden one alone and with nobody; a presence the
 * creature withstands; and Turn the Unholy, which the fiend withstands. No member learns of the hidden creature, of what was
 * left out or why, or of the mark a success leaves; the prompt and the event name the feature where its user is seen.
 */
describe('saves a player\'s feature asks for, a disguised fiend and a hidden creature among those near', () => {
  const FORMS: Forms = {
    ...HIDDEN_FORMS, 'left out': /leftOut/, 'the mark': /Safe from Sombre Gaze/, 'the effect kept with the event': /"immunity"|"feature":\{"name":"[^"]*",/, 'who stood its ground': /"outcome":"stands"/,
  };
  const CRY = 'Sombre Cry';
  const GAZE = 'Sombre Gaze';
  const SHOVE = 'Sombre Shove';
  const own = (name: string, attack: object) => ({ name, description: '', effects: [{ name, source: { kind: 'feature', name }, modifiers: [{ kind: 'saveAttack', action: 'action', atWill: true, ability: 'wis', dc: 15, ...attack }] }] });
  const shoved = {} as Record<Who, CombatEventSent[]>;
  const got = {} as Record<Who, Array<[string, unknown]>>;
  const answers: Record<string, Reply> = {};
  let before: { tokens: unknown; sheet: unknown; hidden: unknown; automation: unknown };

  beforeAll(async () => {
    before = {
      tokens: (await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens,
      sheet: (await prisma.character.findUniqueOrThrow({ where: { id: wizardId } })).data,
      hidden: (await prisma.character.findUniqueOrThrow({ where: { id: hiddenSheetId } })).data,
      automation: (await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId } })).automation,
    };
    const creature = (id: string, creatureType: string, x: number) => ({
      ...base, id, name: id === 'orc' ? 'Orc' : 'Stranger', type: 'npc', disposition: 'hostile', controlledBy: null, position: { x, y: 2 }, hp: { current: 50, max: 50, temp: 0 },
      statBlock: { ...block, creatureType, savingThrows: { wis: 90 } },
    });
    const now = tokens();
    const place = (...list: object[]) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([now.find((t) => t.id === 'pc')!, ...list]) } });
    const hidden = now.find((t) => t.id === HIDDEN_TOKEN)!;
    const bob = now.find((t) => t.id === 'bob')!;
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson(sheet('Aldra', {
      class: 'Paladin', classes: [{ name: 'Paladin', level: 6, subclass: 'Oath of Devotion' }], level: 6,
      featuresAndTraits: [
        own(CRY, { area: { shape: 'sphere', feet: 30 }, damage: { dice: { count: 2, sides: 6 }, type: 'thunder' }, half: true, notOn: ['fiend'] }),
        own(GAZE, { area: { shape: 'one', feet: 30 }, condition: { gives: 'frightened', rounds: 1, untilTurnEnd: true }, immuneRounds: 14400 }),
        { name: 'Channel Divinity', description: '', uses: { max: 1, used: 0, recharge: 'short' } },
        own(SHOVE, { area: { shape: 'one', feet: 30 }, dc: 99, move: 5 }),
      ],
    })) } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'auto' } } });
    clearTurnings();
    await barrier();
    for (const who of WHO) heard[who] = [];
    const use = (index: number, name: string, targetTokenIds: string[] = []) =>
      ask('alice', 'combat.request', { kind: 'save', requestId: randomUUID(), mapId, actorTokenId: 'pc', targetTokenIds, feature: { index, name } });
    const applied = async (reply: Reply) => { expect(await ask('gm', 'combat.apply', { eventId: reply.eventId })).toEqual({ ok: true }); };
    await place(creature('orc', 'Medium humanoid', 2), creature('stranger', 'Medium fiend', 3), hidden, bob);
    answers.cry = await use(0, CRY);
    expect(await ask('bob', 'combat.save', { eventId: answers.cry.eventId, tokenId: 'bob', choice: 'fail' })).toEqual({ ok: true });
    await applied(answers.cry);
    answers.gaze = await use(1, GAZE, ['orc']);
    await applied(answers.gaze);
    answers.unseen = await use(1, GAZE, [HIDDEN_TOKEN]);
    answers.nobody = await use(1, GAZE, ['no-such-token']);
    expect(await ask('alice', 'undead.turn', { mapId, tokenId: 'pc', feature: 'Turn the Unholy' })).toEqual({ ok: true });
    await until(() => of('gm', 'undead.turned').length === 1, 'what came of the turning');
    answers.shove = await use(3, SHOVE, ['orc']);
    await barrier();
    for (const who of WHO) shoved[who] = combatEvents(heard[who], answers.shove.eventId!);
    for (const who of WHO) heard[who] = heard[who].filter(([, p]) => !JSON.stringify(p).includes(answers.shove.eventId!));
    await place(hidden);
    answers.hidden = await use(0, CRY);
    await place();
    answers.empty = await use(0, CRY);
    await barrier();
    for (const who of WHO) got[who] = [...heard[who]];
  });

  afterAll(async () => {
    clearTurnings();
    // Sent again on a later stretch's reload otherwise.
    await prisma.combatEvent.deleteMany({ where: { id: { in: Object.values(answers).flatMap((a) => a.eventId ?? []) } } });
    await prisma.activeEffect.deleteMany({ where: { campaignId, sourceCharacterId: wizardId } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(before.tokens) } });
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson(before.sheet) } });
    await prisma.character.update({ where: { id: hiddenSheetId }, data: { data: toJson(before.hidden) } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: toJson(before.automation) } });
  });

  it('the GM is told all of it, in every form the checks below look for', () => {
    expect(found(JSON.stringify(got.gm), FORMS)).toEqual(every(FORMS));
  });

  it('Alice is answered the same over a hidden creature and over nobody, and for one she is not sent as for none', () => {
    expect(answers.hidden).toEqual({ ...answers.empty, eventId: answers.hidden.eventId });
    expect(answers.unseen).toEqual(answers.nobody);
  });

  it.each(MEMBERS)('%s learns of nobody hidden or left out, and reads the fiend as any creature that passed', (who) => {
    expect(found(JSON.stringify(got[who]), FORMS)).toEqual([]);
    const cry = combatEvents(got[who], answers.cry.eventId!);
    expect(cry.at(-1)!.feature).toEqual({ name: CRY });
    for (const event of cry) {
      const [orc, stranger] = ['orc', 'stranger'].map((id) => event.targets.find((t) => 'tokenId' in t.creature && t.creature.tokenId === id)!);
      const { creature: _one, ...passed } = orc;
      const { creature: _other, ...left } = stranger;
      expect(left).toEqual(passed);
      expect(event.targets).toHaveLength(3);
    }
    expect(combatEvents(got[who], answers.hidden.eventId!)).toEqual([]);
    expect(got[who].filter(([e]) => e === 'undead.turned' || e === 'effect.hook')).toEqual([]);
  });

  it('how far a failed save lets the creature be moved is told to its user and the GM alone', () => {
    for (const who of ['gm', 'alice'] as const) expect(shoved[who].at(-1)!.feature).toMatchObject({ name: SHOVE, move: 5 });
    for (const who of ['bob', 'carl', 'spec'] as const) expect(shoved[who].at(-1)!.feature).toEqual({ name: SHOVE });
  });

  it('Bob\'s prompt names the feature of the creature he sees', () => {
    expect(got.bob.filter(([e]) => e === 'combat.save.prompt').map(([, p]) => p)).toEqual([expect.objectContaining({ feature: CRY, spell: null, tokenId: 'bob' })]);
    for (const who of ['alice', 'carl', 'spec'] as const) expect(got[who].filter(([e]) => e === 'combat.save.prompt')).toEqual([]);
  });
});

/**
 * Traits that act by themselves (services/monsterTraits.ts) of creatures the players do not know of: a hidden ghast beside
 * Alice's character as its turn starts, and a hidden mephit that dies beside it, with `effects` auto. Both are said to the GM
 * alone: no member reads the creature, the trait, its save, nor that anything happened.
 */
describe('a hidden creature\'s stench at a turn\'s start, and another\'s burst as it dies', () => {
  const STENCH = `Fume ${runId}`;
  const BURST = `Shards ${runId}`;
  const MEPHIT = `mephit-${runId}`;
  const FORMS: Forms = { 'the ghast': new RegExp(`${HIDDEN_NAME}|${HIDDEN_TOKEN}`), 'the mephit': new RegExp(`Cindermote|${MEPHIT}`), 'the traits': new RegExp(`${STENCH}|${BURST}`), 'their saves': /saving throw, DC 1[01]/ };
  const got = {} as Record<Who, Array<[string, unknown]>>;
  let from = new Date();
  let fight: ReturnType<typeof getState>;
  let before: { tokens: unknown; automation: unknown };

  beforeAll(async () => {
    before = {
      tokens: (await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens,
      automation: (await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId } })).automation,
    };
    const now = tokens();
    const creature = (trait: { name: string; description: string }) => ({ characterId: null, hp: { current: 4, max: 4, temp: 0 }, statBlock: { ...block, creatureType: 'Medium undead', traits: [trait] } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([
      now.find((t) => t.id === 'pc')!, now.find((t) => t.id === 'bob')!,
      { ...now.find((t) => t.id === HIDDEN_TOKEN)!, position: { x: 1, y: 2 }, ...creature({ name: STENCH, description: 'Any creature that starts its turn within 5 ft. of the ghast must succeed on a DC 10 Constitution saving throw or be poisoned until the start of its next turn.' }) },
      { ...now.find((t) => t.id === HIDDEN_TOKEN)!, id: MEPHIT, name: 'Cindermote', position: { x: 0, y: 1 }, ...creature({ name: BURST, description: 'When the mephit dies, it explodes in a burst of jagged ice. Each creature within 5 ft. of it must make a DC 11 Dexterity saving throw, taking 4 (1d8) slashing damage on a failed save, or half as much damage on a successful one.' }) },
    ]) } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'auto' } } });
    fight = getState(campaignId);
    clearState(campaignId);
    await barrier();
    from = new Date();
    for (const who of WHO) heard[who] = [];
    setState(campaignId, { active: true, round: 1, currentTokenId: 'pc', turnId: randomUUID(), combatants: ['pc', 'bob'].map((tokenId) => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type: 'player' as const, disposition: null, characterId: null })) });
    await onTurnChange(getSocketInstance(), campaignId, { prev: 'bob', next: 'pc', roundWrapped: false });
    expect(await ask('gm', 'token.damage', { mapId, tokenId: MEPHIT, parts: [{ amount: 4 }] })).toMatchObject({ ok: true });
    await until(() => JSON.stringify(of('gm', 'effect.hook')).includes(BURST), 'the GM\'s line of the burst');
    await barrier();
    for (const who of WHO) got[who] = [...heard[who]];
  });

  afterAll(async () => {
    setState(campaignId, fight);
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(before.tokens) } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: toJson(before.automation) } });
  });

  it('the GM is told both, in every form the checks below look for', () => {
    expect(found(JSON.stringify(got.gm), FORMS)).toEqual(every(FORMS));
  });

  it.each(MEMBERS)('%s reads nothing of either, live or in the log', async (who) => {
    expect(found(JSON.stringify(got[who]), FORMS)).toEqual([]);
    expect(got[who].filter(([e, p]) => e === 'effect.hook' || e === 'area.damage' || (e.startsWith('dice.rolled') && !/barrier/.test(JSON.stringify(p))))).toEqual([]);
    expect(found(await visibleLog(campaignId, ids[who], false, from, new Date()), FORMS)).toEqual([]);
  });
});

/** The turn passes from one hidden creature to the next: nobody but the DM hears a thing, and who asks is told what they were told before. */
describe('the turn of one hidden creature after another\'s', () => {
  const LURKERS = [`firstlurker-${runId}`, `secondlurker-${runId}`];
  type Order = { turnId?: string; currentTokenId: string | null };
  const told = {} as Record<Who, { first: Order | undefined; passed: Array<[string, unknown]>; asked: Order | undefined }>;
  let before: { tokens: unknown };
  let fight: ReturnType<typeof getState>;
  let real: Array<string | undefined>;

  beforeAll(async () => {
    before = await prisma.map.findUniqueOrThrow({ where: { id: mapId }, select: { tokens: true } });
    const now = readTokens(before.tokens as never);
    const hidden = now.find((t) => t.id === HIDDEN_TOKEN)!;
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([...now, ...LURKERS.map((id) => ({ ...hidden, id, name: id, characterId: null, hp: null }))]) } });
    fight = getState(campaignId);
    clearState(campaignId);
    const entry = (tokenId: string, initiative: number) => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative, hp: null, type: 'npc' as const, disposition: null, characterId: null });
    setState(campaignId, { active: false, round: 0, currentTokenId: null, combatants: [entry('orc', 20), entry(LURKERS[0], 15), entry(LURKERS[1], 10)] });
    const orders = (who: Who) => of(who, 'initiative.state') as unknown as Order[];
    const next = async () => expect(await ask('gm', 'initiative.next', { turnId: getState(campaignId).turnId })).toEqual({ ok: true, advanced: true });
    expect(await ask('gm', 'initiative.start', {})).toEqual({ ok: true });
    await next();
    await barrier();
    const first = getState(campaignId).turnId;
    for (const who of WHO) told[who] = { first: orders(who).at(-1), passed: [], asked: undefined };
    for (const who of WHO) heard[who] = [];
    await next();
    await barrier();
    real = [first, getState(campaignId).turnId];
    for (const who of WHO) told[who].passed = heard[who].filter(([, p]) => !String((p as { label?: string } | null)?.label ?? '').startsWith('barrier '));
    for (const who of WHO) { heard[who] = []; sockets[who].emit('initiative.request_state'); }
    await until(() => WHO.every((who) => orders(who).length > 0), 'every answer');
    for (const who of WHO) told[who].asked = orders(who).at(-1);
  });

  afterAll(async () => {
    setState(campaignId, fight);
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(before.tokens) } });
  });

  it('the DM hears the pass', () => {
    expect(told.gm.passed.some(([event]) => event === 'initiative.state')).toBe(true);
    expect(told.gm.asked).toMatchObject({ currentTokenId: LURKERS[1], turnId: real[1] });
  });

  it.each(MEMBERS)('%s hears nothing, and asked is told the same turn', (who) => {
    expect(told[who].passed).toEqual([]);
    expect(told[who].first).toMatchObject({ currentTokenId: null, turnId: real[0] });
    expect(told[who].asked).toEqual(told[who].first);
  });
});

describe('a combatant with a second turn in the first round', () => {
  let fight: ReturnType<typeof getState>;
  beforeAll(() => {
    fight = getState(campaignId);
    clearState(campaignId);
    setState(campaignId, { active: false, round: 0, currentTokenId: null, combatants: [
      { tokenId: 'orc', mapId, name: 'orc', imageUrl: '', initiative: 20, hp: null, type: 'npc', disposition: null, characterId: null, secondTurn: { first: 20 } },
    ] });
    for (const who of WHO) { heard[who] = []; sockets[who].emit('initiative.request_state'); }
  });
  afterAll(() => setState(campaignId, fight));

  it('the DM is sent the mark, no one else', async () => {
    await until(() => WHO.every((who) => of(who, 'initiative.state').length > 0), 'every answer');
    const marked = (who: Who) => JSON.stringify(of(who, 'initiative.state')).includes('secondTurn');
    expect(marked('gm')).toBe(true);
    for (const who of MEMBERS) expect(marked(who)).toBe(false);
  });
});

/**
 * A lair's turn at count 20 (services/lairTurn.ts): the same round watched twice, once with a hidden creature in its lair
 * in the order and once without the lair. The DM presses Next once more; every member's events, their answers included,
 * are the same but for ids and times.
 */
describe('a round with a hidden creature in its lair, and the same without', () => {
  const LURKER = `mothqueen-${runId}`;
  const LAIR = `Soot falls ${runId}`;
  const runs = { lair: {}, plain: {} } as Record<'lair' | 'plain', Record<Who, Array<[string, unknown]>>>;
  const presses = { lair: 0, plain: 0 };
  const pressesARound = { lair: 0, plain: 0 };
  let before: unknown;
  let fight: ReturnType<typeof getState>;
  /** Ids and times taken out; the rolls that mark the end of a stretch are the test's own. */
  const same = (list: Array<[string, unknown]>) => list.filter(([, p]) => !String((p as { label?: string } | null)?.label ?? '').startsWith('barrier ')).map(([event, p]) => [event, JSON.stringify(p)
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, 'id').replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, 'time')]);

  async function round(which: 'lair' | 'plain'): Promise<void> {
    clearState(campaignId);
    const entry = (tokenId: string, initiative: number, characterId: string | null = null) => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative, hp: null, type: 'npc' as const, disposition: null, characterId });
    setState(campaignId, { active: false, round: 0, currentTokenId: null, combatants: [entry('bob', 25, bobPcId), entry('pc', 21, wizardId), entry('orc', 15), entry(LURKER, 5)] });
    await barrier();
    for (const who of WHO) heard[who] = [];
    if (which === 'lair') expect(await ask('gm', 'initiative.lair.set', { tokenId: LURKER, inLair: true })).toEqual({ ok: true });
    expect(await ask('gm', 'initiative.start', {})).toEqual({ ok: true });
    const next = async () => {
      presses[which]++;
      const { lairStop, turnId } = getState(campaignId);
      expect(await ask('gm', 'initiative.next', { turnId: lairStop?.turnId ?? turnId })).toEqual({ ok: true, advanced: true });
    };
    await next();
    // Alice ends her own turn, the last before count 20.
    expect(await ask('alice', 'initiative.endTurn', { tokenId: 'pc', turnId: getState(campaignId).turnId })).toEqual({ ok: true, advanced: true });
    if (which === 'lair') {
      expect(getState(campaignId).lairStop).toBeDefined();
      expect(await ask('gm', 'initiative.lair.use', { tokenId: LURKER, action: LAIR })).toEqual({ ok: true });
      await next();
    }
    for (let i = 0; i < 3; i++) await next();
    expect(getState(campaignId)).toMatchObject({ round: 2, currentTokenId: 'pc' });
    pressesARound[which] = presses[which];
    // Again on Alice's turn, held this time by the DM's press: Bob's and Alice's End turn are answered as without a stop.
    if (which === 'lair') {
      await next();
      expect(getState(campaignId).lairStop).toBeDefined();
    }
    const { turnId } = getState(campaignId);
    expect(await ask('bob', 'initiative.endTurn', { tokenId: 'pc', turnId })).toEqual({ ok: false, error: 'You can only end your own turn' });
    expect(await ask('alice', 'initiative.endTurn', { tokenId: 'pc', turnId })).toEqual({ ok: true, advanced: true });
    if (which === 'lair') await next();
    expect(getState(campaignId)).toMatchObject({ round: 2, currentTokenId: 'orc' });
    await barrier();
    for (const who of WHO) runs[which][who] = [...heard[who]];
  }

  beforeAll(async () => {
    before = (await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens;
    fight = structuredClone(getState(campaignId));
    const lurker = { ...base, id: LURKER, name: HIDDEN_NAME, visible: false, position: { x: 4, y: 3 }, controlledBy: null, type: 'npc', disposition: 'hostile', hp: null,
      statBlock: { ...block, lairActions: [{ name: 'Lair Actions', description: LAIR }], legendaryDescription: 'It can take 3 legendary actions.', legendaryActions: [{ name: 'Glide', description: 'It moves.' }] } };
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([...tokens(), lurker]) } });
    await round('plain');
    await round('lair');
  });

  afterAll(async () => {
    setState(campaignId, fight);
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(before) } });
  });

  it('the DM presses once more and is told of the lair and the legendary actions, so their absence below is meaningful', () => {
    expect(pressesARound.lair - pressesARound.plain).toBe(1);
    const events = runs.lair.gm.map(([e]) => e);
    expect(events).toEqual(expect.arrayContaining(['initiative.lair', 'initiative.legendary']));
    expect(JSON.stringify(runs.lair.gm)).toContain(LAIR);
  });

  it.each(MEMBERS)('%s is sent the same events, no more and no other', (who) => {
    expect(runs.plain[who].filter(([e]) => e === 'initiative.state').length).toBeGreaterThan(3);
    // The answers apart from the events: the one to Alice's held End turn comes before the turn passes, as the DM has still to press.
    const parts = (list: Array<[string, unknown]>) => [same(list.filter(([e]) => e.startsWith('ack:'))), same(list.filter(([e]) => !e.startsWith('ack:')))];
    expect(parts(runs.lair[who])).toEqual(parts(runs.plain[who]));
    for (const text of [LAIR, LURKER, HIDDEN_NAME, 'legendary', 'lair']) expect({ text, found: JSON.stringify(runs.lair[who]).includes(text) }).toEqual({ text, found: false });
  });
});

/**
 * The DM's Previous turn (services/initiative.ts previousTurn) onto a hidden creature's turn, and off it: a member is sent
 * the copy of the order that Next onto the same turn gave them, and nothing of what the server keeps to do it. A stop at
 * count 20 lifted by it reaches nobody but the DM.
 */
describe('the turn taken back onto a hidden creature\'s, and a lair\'s stop lifted', () => {
  const LURKER = `prowler-${runId}`;
  const sent = {} as Record<Who, { byNext: unknown[]; byPrevious: unknown[]; lifted: Array<[string, unknown]> }>;
  let before: unknown;
  let fight: ReturnType<typeof getState>;
  const orders = (who: Who) => heard[who].filter(([e]) => e === 'initiative.state').map(([, p]) => p);
  const fresh = async () => { await barrier(); for (const who of WHO) heard[who] = []; };

  beforeAll(async () => {
    before = (await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens;
    fight = structuredClone(getState(campaignId));
    const lurker = { ...base, id: LURKER, name: HIDDEN_NAME, visible: false, position: { x: 4, y: 3 }, controlledBy: null, type: 'npc', disposition: 'hostile', hp: null,
      statBlock: { ...block, lairActions: [{ name: 'Lair Actions', description: 'Soot falls.' }] } };
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([...tokens(), lurker]) } });
    clearState(campaignId);
    const entry = (tokenId: string, initiative: number, characterId: string | null = null) => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative, hp: null, type: 'npc' as const, disposition: null, characterId });
    setState(campaignId, { active: false, round: 0, currentTokenId: null, combatants: [entry('bob', 15, bobPcId), entry(LURKER, 12), entry('pc', 10, wizardId)] });
    const press = async (event: string) => {
      const { lairStop, turnId } = getState(campaignId);
      expect(await ask('gm', event, { turnId: lairStop?.turnId ?? turnId })).toEqual({ ok: true, advanced: true });
    };
    expect(await ask('gm', 'initiative.start', {})).toEqual({ ok: true });
    await fresh();
    await press('initiative.next');
    await barrier();
    for (const who of WHO) sent[who] = { byNext: orders(who), byPrevious: [], lifted: [] };
    await press('initiative.next');
    await fresh();
    await press('initiative.previous');
    expect(getState(campaignId)).toMatchObject({ round: 1, currentTokenId: LURKER });
    await barrier();
    for (const who of WHO) sent[who].byPrevious = orders(who);
    await press('initiative.next');
    // Held at count 20 of round 2, on Alice's turn, and lifted again.
    expect(await ask('gm', 'initiative.lair.set', { tokenId: LURKER, inLair: true })).toEqual({ ok: true });
    await press('initiative.next');
    expect(getState(campaignId).lairStop).toBeDefined();
    await fresh();
    await press('initiative.previous');
    expect(getState(campaignId)).toMatchObject({ round: 1, currentTokenId: 'pc' });
    expect(getState(campaignId).lairStop).toBeUndefined();
    await barrier();
    for (const who of WHO) sent[who].lifted = heard[who].filter(([e]) => e.startsWith('initiative.'));
  });

  afterAll(async () => {
    setState(campaignId, fight);
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(before) } });
  });

  it('the DM is told whose turn it is, so its absence below is meaningful', () => {
    expect(sent.gm.byPrevious.at(-1)).toMatchObject({ round: 1, currentTokenId: LURKER });
    expect(sent.gm.lifted.map(([e]) => e)).toEqual(['initiative.state']);
  });

  it.each(MEMBERS)('%s is sent the order as Next sent it, with nobody acting, and nothing of the stop', (who) => {
    expect(sent[who].byNext).toHaveLength(1);
    expect(sent[who].byPrevious).toEqual(sent[who].byNext);
    expect(sent[who].byPrevious[0]).toMatchObject({ currentTokenId: null });
    expect(sent[who].lifted).toEqual([]);
    for (const text of [LURKER, HIDDEN_NAME, '"turns"', 'turnsBegun', 'ended']) expect({ text, found: JSON.stringify(sent[who]).includes(text) }).toEqual({ text, found: false });
  });
});

/**
 * The table events of the DM and of a player the blocks above do not name, each made for the hidden creature by the DM, and
 * tried by a member: a control given back, a readied trigger fired, equipment changed, a teleport, the areas cleared, the
 * explored areas forgotten, a round skipped, a combatant removed and the order rearranged.
 */
describe('the other events of a fight, made for a hidden creature', () => {
  const TRIGGER = `The gong sounds ${runId}`;
  const HANDED = `Hollow Command ${runId}`;
  const EVENTS = ['effect.giveBack', 'ready.fire', 'economy.equip', 'token.teleport', 'area:clear', 'exploration:reset', 'initiative.nextRound', 'initiative.reorder', 'initiative.remove'] as const;
  const live = {} as Record<(typeof EVENTS)[number], Record<Who, Array<[string, unknown]>>>;
  const effectIds: string[] = [];
  let before: { tokens: Prisma.InputJsonValue; fight: ReturnType<typeof getState> };

  beforeAll(async () => {
    before = { tokens: (await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens as Prisma.InputJsonValue, fight: getState(campaignId) };
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()) } });
    const entry = (tokenId: string, characterId: string | null = null, more: object = {}) => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type: 'npc' as const, disposition: null, characterId, ...more });
    setState(campaignId, { active: true, round: 1, currentTokenId: 'pc', combatants: [
      entry('pc', wizardId), entry(HIDDEN_TOKEN, hiddenSheetId, { economy: { action: true, bonus: false, reaction: false, movementFt: 0, readied: { trigger: TRIGGER } } }), entry('bob', bobPcId), entry('orc'),
    ] });
    const { id } = await prisma.activeEffect.create({ data: {
      campaignId, targetTokenId: HIDDEN_TOKEN, hidden: true, control: { controlledBy: null, returnsTo: null, endsOnDamage: false, held: true },
      effect: toJson({ name: HANDED, source: { kind: 'spell', name: HANDED }, modifiers: [] }),
    } });
    effectIds.push(id);
    const at = tokenCentre({ position: { x: 6, y: 3 }, size: { width: 1, height: 1 } }, FRAME);
    await prisma.mapArea.create({ data: { mapId, authorId: ids.gm, kind: 'trigger', shape: 'cube', sizeFt: 5, anchorX: at.x, anchorY: at.y, label: TRIGGER_NAME, hiddenFromPlayers: true } });
    const made = async (event: (typeof EVENTS)[number], payload: unknown, answered = true) => {
      await barrier();
      for (const who of WHO) heard[who] = [];
      if (answered) expect(await ask('gm', event, payload)).toMatchObject({ ok: true });
      else sockets.gm.emit(event, payload);
      await barrier();
      await backgroundWork.finished();
      await barrier();
      live[event] = Object.fromEntries(WHO.map((who) => [who, [...heard[who]]])) as Record<Who, Array<[string, unknown]>>;
    };
    await made('effect.giveBack', { id });
    await made('ready.fire', { tokenId: HIDDEN_TOKEN });
    clearOffers();
    await made('economy.equip', { tokenId: HIDDEN_TOKEN, change: 'shield' });
    await made('token.teleport', { tokenId: HIDDEN_TOKEN, mapId, to: { x: 8, y: 8 }, spell: 'Misty Step', override: true });
    await made('area:clear', { mapId });
    await made('exploration:reset', { mapId }, false);
    await made('initiative.nextRound', {});
    await made('initiative.reorder', { orderedTokenIds: [HIDDEN_TOKEN, 'orc', 'bob', 'pc'] }, false);
    await made('initiative.remove', { tokenId: HIDDEN_TOKEN }, false);
  });
  afterAll(async () => {
    clearOffers();
    await prisma.activeEffect.deleteMany({ where: { id: { in: effectIds } } });
    setState(campaignId, before.fight);
    await prisma.map.update({ where: { id: mapId }, data: { tokens: before.tokens } });
  });

  it('the DM is told of the creature by those that name it, so its absence below is meaningful', () => {
    for (const event of ['ready.fire', 'token.teleport', 'initiative.nextRound', 'initiative.reorder'] as const) expect({ event, found: found(JSON.stringify(live[event].gm), { id: HIDDEN_FORMS['token id'] }) }).toEqual({ event, found: ['id'] });
    expect(JSON.stringify(live['ready.fire'].gm)).toContain(TRIGGER);
    expect(live['area:clear'].gm.map(([e]) => e)).toContain('areas:cleared');
    expect(JSON.stringify(live['initiative.remove'].gm.filter(([e]) => e === 'initiative.state').at(-1))).not.toContain(HIDDEN_TOKEN);
  });

  it.each(MEMBERS)('%s is sent none of it: no name, id, trigger, effect or area', (who) => {
    for (const event of EVENTS) {
      const text = JSON.stringify(live[event][who]);
      expect({ event, found: found(text, HIDDEN_FORMS) }).toEqual({ event, found: [] });
      for (const word of [TRIGGER, HANDED, TRIGGER_NAME, 'reaction.offer', 'areas:cleared']) expect({ event, word, sent: text.includes(word) }).toEqual({ event, word, sent: false });
    }
    // Forgotten for everyone alike, whoever had explored what.
    expect(live['exploration:reset'][who].filter(([e]) => e.startsWith('exploration'))).toEqual([['exploration:state', { mapId, userId: null, cols: 96, rows: 96, whole: true, runs: [] }]]);
  });

  it('answers a member who names the hidden creature or effect as for one that is not there', async () => {
    const nobody = `nobody-${runId}`;
    const to = { x: 8, y: 8 };
    for (const who of ['alice', 'spec'] as const) {
      for (const [event, hidden, none] of [
        ['effect.giveBack', { id: effectIds[0] }, { id: randomUUID() }],
        ['economy.equip', { tokenId: HIDDEN_TOKEN, change: 'shield' }, { tokenId: nobody, change: 'shield' }],
        ['token.teleport', { tokenId: HIDDEN_TOKEN, mapId, to, spell: 'Misty Step' }, { tokenId: nobody, mapId, to, spell: 'Misty Step' }],
        ['ready.fire', { tokenId: HIDDEN_TOKEN }, { tokenId: nobody }],
        ['initiative.nextRound', {}, {}],
      ] as const) {
        const [a, b] = [await ask(who, event, hidden), await ask(who, event, none)];
        expect({ who, event, answer: a }).toEqual({ who, event, answer: b });
        expect(a.ok).toBe(false);
      }
    }
    expect(await ask('spec', 'area:clear', { mapId })).toMatchObject({ ok: false });
  });
});

/**
 * The stretch the first one left out (2026-12-19): a lit map. Bob's token stands with the orc east of a wall, Alice's
 * west of it; Carl and the spectator have no token, so a lit map shows them none. A Flaming Sphere burns the orc as its turn ends
 * and is rammed into it, then the GM pushes the orc. Only Bob is sent the orc: its damage dice go to him and the GM (the saves are the
 * GM's), and the push's line, which has no way per member, is the GM's.
 */
describe('a lit map with a creature only Bob is sent', () => {
  const ZONE = 'Flaming Sphere';
  const lit = {} as Record<Who, Array<[string, unknown]>>;
  const zoneRolls = (list: unknown[]) => list.filter((p) => (p as { purpose?: string | null }).purpose?.includes(ZONE));
  const rollsOf = (who: Who) => zoneRolls(lit[who].filter(([e]) => e === 'dice.rolled' || e === 'dice.rolled.secret').map(([, p]) => p));
  /** The grapple check the GM rolls for the orc: a roll names its creature to whoever it goes to. */
  const GRAPPLE = 'Grapple';
  const contestRolls = (who: Who) => lit[who].filter(([e, p]) => (e === 'dice.rolled' || e === 'dice.rolled.secret') && (p as { purpose?: string | null }).purpose?.includes(GRAPPLE)).map(([, p]) => (p as { kind: string }).kind);
  beforeAll(async () => {
    const at: Record<string, [number, number]> = { pc: [1, 1], bob: [9, 9], orc: [7, 6], warden: [9, 1] };
    await prisma.map.update({
      where: { id: mapId },
      data: {
        tokens: toJson(tokens().map((t) => (at[t.id] ? { ...t, position: { x: at[t.id][0], y: at[t.id][1] } } : t))),
        lightingEnabled: true, globalIllumination: true, wallSegments: toJson([{ id: 'wall', x1: 300, y1: 0, x2: 300, y2: 600, type: 'wall' }]),
      },
    });
    await prisma.campaign.update({ where: { id: campaignId }, data: { playersSeeTargetNumbers: false, automation: { effects: 'suggest', attackDamage: 'suggest' } } });
    await barrier();
    for (const who of WHO) heard[who] = [];
    const dealt = (when: string) => of('gm', 'area.damage').some((p) => (p as { when?: string }).when === when);
    const { x, y } = tokenCentre({ position: { x: 7, y: 7 }, size: { width: 1, height: 1 } }, FRAME);
    const placed = await ask('gm', 'area:add', {
      mapId, area: { shape: 'sphere', sizeFt: 5, anchorX: x, anchorY: y, exact: true, element: 'fire', label: ZONE, damage: '2d6', damageType: 'fire', damageWhen: 'turnEnd', saveAbility: 'dex', saveDc: TRIGGER_DC, casterCharacterId: npcId },
    });
    expect(placed).toMatchObject({ ok: true });
    expect(order('gm') ?? { currentTokenId: 'orc' }).toMatchObject({ currentTokenId: 'orc' });
    expect(await ask('gm', 'initiative.next', { skipCards: true })).toMatchObject({ ok: true });
    await until(() => dealt('turnEnd'), 'the sphere\'s dice at the orc\'s turn end');
    expect(await ask('gm', 'area.move', { mapId, areaId: placed.id, to: tokenCentre({ position: { x: 7, y: 6 }, size: { width: 1, height: 1 } }, FRAME) })).toMatchObject({ ok: true, result: { rammed: 'orc' } });
    await until(() => dealt('ram'), 'the ram\'s dice');
    expect(await ask('gm', 'token.push', { mapId, tokenId: 'orc', fromTokenId: 'warden', feet: 10, direction: 'toward' })).toMatchObject({ ok: true, moved: true });
    await until(() => of('gm', 'chat.system').length > 0, 'the push\'s line');
    const contest = await ask('gm', 'contest.start', { tokenId: 'orc', targetTokenId: 'warden', mapId, kind: 'grapple', spend: false }) as Reply & { contest?: { id: string } };
    expect(contest).toMatchObject({ ok: true });
    expect(await ask('gm', 'contest.roll', { contestId: contest.contest!.id, side: 'attacker', skill: 'athletics', expression: '1d20+4' })).toMatchObject({ ok: true });
    await barrier();
    for (const who of WHO) lit[who] = [...heard[who]];
  });

  it('sends the GM the dice, the saves, the DC in every form and the push\'s line the checks below look for', () => {
    expect(rollsOf('gm')).toHaveLength(4);
    expect(lit.gm.filter(([e]) => e === 'chat.system').map(([, p]) => (p as { content: string }).content)).toEqual([expect.stringMatching(/^Orc is pulled 10 ft toward Warden/)]);
    expect(found(JSON.stringify(lit.gm), TRIGGER_DC_FORMS)).toEqual(every(TRIGGER_DC_FORMS));
  });

  it.each(MEMBERS)('%s receives no event and no field outside their allowlist', (who) => {
    expect(outsideAllowlist(lit[who], ALLOWED_LIT(who))).toEqual([]);
  });

  it.each(MEMBERS)('%s is not told whose sheet cast the sphere, which the GM is', (who) => {
    expect(JSON.stringify(lit.gm)).toContain('"casterCharacterId"');
    expect(JSON.stringify(lit[who])).not.toContain('casterCharacterId');
  });

  it.each(MEMBERS)('%s is sent the sphere\'s DC in no form: its field is null', (who) => {
    const all = JSON.stringify(lit[who]);
    expect(found(all, TRIGGER_DC_FORMS)).toEqual([]);
    const added = lit[who].filter(([e]) => e === 'area:added').map(([, p]) => (p as { area: { saveDc: number | null } }).area.saveDc);
    expect(added).toEqual([null]);
  });

  // Bob stands east of the wall with the orc, so the sight rule itself sends him the damage (per member: zoneDiceMembers.integration.test.ts); the saves are the GM's.
  it.each(MEMBERS)('%s is sent the zone\'s dice only where they are sent the orc, never the push\'s line, live or in the history', async (who) => {
    const sentDamage = who === 'bob' ? ['damage', 'damage'] : [];
    expect(rollsOf(who).map((p) => (p as { kind: string }).kind)).toEqual(sentDamage);
    expect(contestRolls(who)).toEqual(who === 'bob' ? ['check'] : []);
    expect(lit[who].filter(([e]) => e === 'chat.system')).toEqual([]);
    const all = JSON.stringify(lit[who]);
    for (const forms of [AC_FORMS, SAVE_FORMS, HP_FORMS, HIDDEN_FORMS]) expect(found(all, forms)).toEqual([]);
    const agent = request.agent(app);
    expect((await agent.post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
    const get = async (path: string) => (await agent.get(`/api/campaigns/${campaignId}/${path}`).expect(200)).body as { rolls: unknown[]; messages: Array<{ content: string }> };
    expect(zoneRolls((await get('dice-rolls?limit=100')).rolls).map((p) => (p as { kind: string }).kind)).toEqual(sentDamage);
    const grapples = (await get('dice-rolls?limit=100')).rolls.filter((p) => (p as { purpose?: string | null }).purpose?.includes(GRAPPLE));
    expect(grapples).toHaveLength(who === 'bob' ? 1 : 0);
    // The players' AI summary holds the same rolls as the history, no more.
    const ai = (await visibleLog(campaignId, ids[who], false, new Date(0), new Date())).split('\n').filter((l) => l.includes(ZONE) || l.includes(GRAPPLE));
    expect(ai).toHaveLength(who === 'bob' ? 3 : 0);
    expect((await get('messages')).messages.filter((m) => /pulled|^$/.test(m.content))).toEqual([]);
  });

  it.each(MEMBERS)('%s reads the orc only where they are sent it: in the fight\'s order, and Bob on his map', (who) => {
    const naming = lit[who].filter(([e, p]) => e !== 'initiative.state' && /"orc"|"Orc"/.test(JSON.stringify(p))).map(([e]) => e);
    if (who === 'bob') expect(naming).not.toEqual([]);
    else expect(naming).toEqual([]);
  });
});

/**
 * Fog on the lit map (an area with effect `heavilyObscured`): the orc and the warden, an NPC sheet, stand in a Fog Cloud in bright
 * light, out of every player's sight. Each path that could name them is driven: placing the cloud, a move and a push inside it, the
 * order, an attack between the two, an attack Alice tries, a check the GM asks of them, the map sent again, and a reload over the
 * socket and the REST reads.
 */
describe('a cloud of fog with two creatures in it', () => {
  type Heard = Array<[string, unknown]>;
  const FOGGED: Forms = { 'the orc': /"orc"|\bOrc\b/, 'the warden': /"warden"|\bWarden\b/, ...HIDDEN_FORMS };
  const fogged = {} as Record<Who, Heard>;
  const moved = {} as Record<Who, Heard>;
  const orders = {} as Record<Who, unknown[]>;
  const refusals: Record<string, Reply> = {};
  const rest = {} as Record<Member, string>;
  let sheetName: RegExp;
  let areaId = '';
  let from = new Date();
  let fight = '';
  /** Fights told before the cloud came: a reload sends them again as they were told then. */
  let earlier = new Set<string>();
  let before: { map: Prisma.MapUpdateInput; order: ReturnType<typeof getState> };
  beforeAll(async () => {
    const stood = await prisma.map.findUniqueOrThrow({ where: { id: mapId }, select: { tokens: true, wallSegments: true, lightingEnabled: true, globalIllumination: true } });
    before = { map: { ...stood, tokens: stood.tokens as Prisma.InputJsonValue, wallSegments: stood.wallSegments as Prisma.InputJsonValue }, order: structuredClone(getState(campaignId)) };
    earlier = new Set((await prisma.combatEvent.findMany({ where: { campaignId }, select: { id: true } })).map((e) => e.id));
    sheetName = new RegExp(`${npcId}|${NPC_NAME}`);
    const at: Record<string, [number, number]> = { pc: [1, 1], bob: [2, 1], orc: [8, 8], warden: [8, 9], [HIDDEN_TOKEN]: [9, 9] };
    await prisma.map.update({ where: { id: mapId }, data: {
      tokens: toJson(tokens().map((t) => ({ ...t, position: { x: at[t.id][0], y: at[t.id][1] } }))),
      lightingEnabled: true, globalIllumination: true, wallSegments: toJson([]),
    } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { playersSeeTargetNumbers: false, automation: { effects: 'suggest', attackDamage: 'suggest' } } });
    // The turn of a creature stands on every public roll: it is one of the players' here.
    for (let i = 0; i < 6 && !['pc', 'bob'].includes(getState(campaignId).currentTokenId ?? ''); i++) await ask('gm', 'initiative.next', { skipCards: true });
    await barrier();
    for (const who of WHO) heard[who] = [];
    const { x, y } = tokenCentre({ position: { x: 8, y: 8 }, size: { width: 1, height: 1 } }, FRAME);
    const placed = await ask('gm', 'area:add', { mapId, area: { shape: 'sphere', sizeFt: 15, anchorX: x, anchorY: y, exact: true, element: 'none', label: 'Fog Cloud', effect: 'heavilyObscured' } });
    expect(placed).toMatchObject({ ok: true });
    areaId = placed.id!;
    await until(() => MEMBERS.every((who) => of(who, 'map.changed').length > 0), 'the map sent again to every member');
    await barrier();
    from = new Date();

    // A move and a push inside the cloud: what the members are sent of them is kept apart, for its number.
    const marks = Object.fromEntries(WHO.map((who) => [who, heard[who].length])) as Record<Who, number>;
    sockets.gm.emit('token.move.start', { tokenId: 'orc', mapId });
    sockets.gm.emit('token.move.end', { tokenId: 'orc', mapId, x: 9, y: 8 });
    await until(() => of('gm', 'token.moved').some((p) => (p as { tokenId: string }).tokenId === 'orc'), 'the GM\'s move');
    await barrier();
    for (const who of WHO) moved[who] = heard[who].slice(marks[who]);

    expect(await ask('gm', 'token.push', { mapId, tokenId: 'orc', fromTokenId: 'warden', feet: 5, direction: 'away' })).toMatchObject({ ok: true });
    const struck = await ask('gm', 'combat.request', attack('orc', 'warden', 110));
    expect(struck).toMatchObject({ ok: true });
    fight = struck.eventId!;
    const check = { kind: 'skill', skill: 'intimidation', ability: 'str' };
    const asked = await ask('gm', 'check.request', { targets: [{ tokenId: 'orc' }, { tokenId: 'warden' }, { characterId: wizardId }], check, dc: 15 }) as Reply & { request: { requestId: string } };
    expect(asked).toMatchObject({ ok: true });
    expect(await ask('gm', 'check.answer', { requestId: asked.request.requestId, creatureId: 'orc' })).toMatchObject({ ok: true });
    for (const target of ['orc', 'warden', `nobody-${runId}`]) {
      refusals[target] = await ask('alice', 'combat.request', attack('pc', target, 110));
      refusals[`contest ${target}`] = await ask('alice', 'contest.start', { tokenId: 'pc', targetTokenId: target, mapId, kind: 'grapple' });
    }
    sockets.gm.emit('initiative.set', { tokenId: 'orc', mapId, value: 19 });
    await sendMap();
    await barrier();
    for (const who of WHO) { sockets[who].disconnect(); await join(who); await loadPage(who); }
    await barrier();
    expect(await ask('gm', 'check.close', { requestId: asked.request.requestId, withdraw: true })).toMatchObject({ ok: true });
    await barrier();
    for (const who of WHO) {
      fogged[who] = [...heard[who]];
      orders[who] = of(who, 'initiative.state');
    }
    for (const who of MEMBERS) {
      const agent = request.agent(app);
      expect((await agent.post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
      const get = async (path: string) => JSON.stringify((await agent.get(`/api/campaigns/${campaignId}/${path}`).expect(200)).body);
      rest[who] = `${await get(`maps/${mapId}`)}${await get(`maps/${mapId}/areas`)}${JSON.stringify((await visibleLog(campaignId, ids[who], false, from, new Date())))}`;
    }
  });
  afterAll(async () => {
    await ask('gm', 'area:remove', { mapId, areaId });
    await prisma.map.update({ where: { id: mapId }, data: before.map });
    setState(campaignId, before.order);
    await barrier();
  });
  const sinceTheCloud = (list: Heard) => list.filter(([e, p]) => e !== 'combat.event' || !earlier.has((p as CombatEventSent).id));

  it('sends the GM both creatures, on the map and in every event the checks below look for', () => {
    expect(found(JSON.stringify(fogged.gm), FOGGED)).toEqual(expect.arrayContaining(['the orc', 'the warden', 'token id']));
    for (const event of ['token.moved', 'combat.event', 'chat.system', 'initiative.state', 'ack:check.request']) expect({ event, got: fogged.gm.some(([e]) => e === event) }).toEqual({ event, got: true });
  });

  it.each(MEMBERS)('%s is sent the cloud, and neither creature in it by any event but the order\'s own line', (who) => {
    expect(fogged[who].some(([e]) => e === 'area:added')).toBe(true);
    const naming = sinceTheCloud(fogged[who]).filter(([e, p]) => e !== 'initiative.state' && found(JSON.stringify(p), FOGGED).length > 0).map(([e]) => e);
    expect(naming).toEqual([]);
    expect(combatEvents(fogged.gm, fight).length).toBeGreaterThan(0);
    expect(combatEvents(fogged[who], fight)).toEqual([]);
    expect(JSON.stringify(sinceTheCloud(fogged[who]))).not.toMatch(sheetName);
    expect(found(JSON.stringify(orders[who]), HIDDEN_FORMS)).toEqual([]);
  });

  it.each(MEMBERS)('%s is sent nothing at all while one of them moves inside it', (who) => {
    expect(moved.gm.map(([e]) => e)).toContain('token.moved');
    // The barrier's own public roll.
    expect(moved[who].map(([e]) => e)).toEqual(['dice.rolled']);
  });

  it.each(MEMBERS)('%s reads neither in the map, the areas or the log over REST', (who) => {
    expect(rest[who]).toContain('Fog Cloud');
    expect(found(rest[who], FOGGED)).toEqual([]);
    expect(rest[who]).not.toMatch(sheetName);
  });

  it('refuses Alice\'s attack and grapple on one in the words it has for no creature at all', () => {
    for (const target of ['orc', 'warden']) {
      expect(refusals[target]).toEqual(refusals[`nobody-${runId}`]);
      expect(refusals[`contest ${target}`]).toEqual(refusals[`contest nobody-${runId}`]);
    }
    expect(refusals.orc.ok).toBe(false);
  });
});

/**
 * A cast's area as the maps draw it (`combat.area`, `combat.event` area), on the lit map of the cloud above: a hidden creature casts over
 * a player's, the orc over the hidden one alone, and the orc over nobody, then again from under the manual fog.
 */
describe('an area over a hidden creature, over nobody, and by a hidden caster', () => {
  const swept = {} as Record<Who, Array<[string, unknown]>>;
  const ids3 = { hiddenCaster: '', overHidden: '', overNobody: '', underFog: '' };
  const shapes = (who: Who, id: string) => swept[who].filter(([, p]) => (p as { area?: unknown; eventId?: string; id?: string }).area && [(p as { eventId?: string }).eventId, (p as { id?: string }).id].includes(id)).map(([e]) => e);
  let before: { tokens: Prisma.InputJsonValue; fogEnabled: boolean; fogData: Prisma.InputJsonValue };
  beforeAll(async () => {
    before = await prisma.map.findUniqueOrThrow({ where: { id: mapId }, select: { tokens: true, fogEnabled: true, fogData: true } }) as typeof before;
    const at: Record<string, [number, number]> = { pc: [1, 1], bob: [2, 1], orc: [1, 4], warden: [9, 1], [HIDDEN_TOKEN]: [6, 6] };
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().map((t) => ({ ...t, position: { x: at[t.id][0], y: at[t.id][1] } }))) } });
    await barrier();
    for (const who of WHO) heard[who] = [];
    const cast = async (actorTokenId: string, [x, y]: [number, number], over: object = {}) => {
      const c = tokenCentre({ position: { x, y }, size: { width: 1, height: 1 } }, FRAME);
      const asked = await ask('gm', 'combat.request', {
        kind: 'save', mapId, actorTokenId, targetTokenIds: [], ability: 'dex', dc: TRIGGER_DC, spell: { name: 'Fireball', slotLevel: 3 }, secret: false,
        area: { shape: 'sphere', anchorX: c.x, anchorY: c.y, sizeFt: 5 }, damage: { expression: '1d1+4', parts: [{ expression: '1d1+4', type: 'fire' }] }, ...over,
      });
      expect(asked).toMatchObject({ ok: true });
      return asked.eventId!;
    };
    ids3.hiddenCaster = await cast(HIDDEN_TOKEN, [9, 9], { targetTokenIds: ['orc'] });
    ids3.overHidden = await cast('orc', [6, 6]);
    ids3.overNobody = await cast('orc', [4, 8]);
    await prisma.map.update({ where: { id: mapId }, data: { fogEnabled: true, fogData: noFog({ x: at.orc[0], y: at.orc[1] }) } });
    ids3.underFog = await cast('orc', [4, 8]);
    await until(() => !!last('gm', ids3.overHidden), 'the GM\'s events');
    await barrier();
    for (const who of WHO) swept[who] = [...heard[who]];
  });
  afterAll(async () => {
    // Their events are open still: a later reload would send them again.
    await prisma.combatEvent.deleteMany({ where: { id: { in: Object.values(ids3) } } });
    await prisma.map.update({ where: { id: mapId }, data: before });
    await barrier();
  });

  it('shows the GM all four', () => {
    for (const id of Object.values(ids3)) expect(shapes('gm', id)).toContain('combat.area');
  });

  it.each(MEMBERS)('%s is sent neither the hidden caster\'s area nor a sign that the other held anybody', (who) => {
    expect(shapes(who, ids3.hiddenCaster)).toEqual([]);
    expect(JSON.stringify(swept[who])).not.toContain(ids3.underFog);
    // Carl and the spectator see nothing on this map, the casting orc neither.
    const heardIt = who === 'alice' || who === 'bob' ? ['combat.area'] : [];
    expect(shapes(who, ids3.overHidden)).toEqual(heardIt);
    expect(shapes(who, ids3.overNobody)).toEqual(heardIt);
    expect(combatEvents(swept[who], ids3.overHidden)).toEqual([]);
    const all = JSON.stringify(swept[who]);
    expect(found(all, HIDDEN_FORMS)).toEqual([]);
    expect(found(all, TRIGGER_DC_FORMS)).toEqual([]);
    // The masked caster: Bob's token is hit by the orc this reader does not see.
    const allowed = ALLOWED_LIT(who);
    allowed['combat.event'] = new Set([...(allowed['combat.event'] ?? []), 'actor.masked']);
    expect(outsideAllowlist(swept[who], allowed)).toEqual([]);
  });
});

/** An area with nobody in it to be told of answers its caster so (`nobody`), the same whether it held only a hidden creature or none. */
describe('a player\'s area over a hidden creature, over nobody and over a creature they see', () => {
  const RUNS = ['hidden', 'none', 'seen'] as const;
  type Run = (typeof RUNS)[number];
  const answered = { alone: {}, countered: {} } as Record<'alone' | 'countered', Record<Run, Record<string, unknown>>>;
  const offered: boolean[] = [];
  let before: Prisma.MapUpdateInput;
  let holderSheet: Prisma.InputJsonValue;
  beforeAll(async () => {
    before = (await prisma.map.findUniqueOrThrow({ where: { id: mapId }, select: { tokens: true, lightingEnabled: true, wallSegments: true, fogEnabled: true } })) as Prisma.MapUpdateInput;
    holderSheet = (await prisma.character.findUniqueOrThrow({ where: { id: npcId } })).data as Prisma.InputJsonValue;
    const at: Record<string, [number, number]> = { pc: [1, 1], bob: [2, 1], orc: [1, 4], warden: [9, 1], [HIDDEN_TOKEN]: [6, 6] };
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().map((t) => ({ ...t, position: { x: at[t.id][0], y: at[t.id][1] } }))), lightingEnabled: false, wallSegments: toJson([]), fogEnabled: false } });
    const order = getState(campaignId);
    const { automation } = await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId }, select: { automation: true } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'suggest' } } });
    const entry = (tokenId: string, type: 'player' | 'npc') => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative: 5, hp: null, type, disposition: type === 'npc' ? 'hostile' as const : null, characterId: null });
    const spots = { hidden: at[HIDDEN_TOKEN], none: [4, 8], seen: at.orc };
    for (const holder of ['alone', 'countered'] as const) {
      if (holder === 'countered') await prisma.character.update({ where: { id: npcId }, data: { data: toJson(sheet('Warden', {
        classes: [{ name: 'Wizard', level: 9 }],
        spellcasting: { ability: 'intelligence', slots: { 3: { total: 2, expended: 0 } }, spells: [{ name: 'Counterspell', level: 3, prepared: true, ritual: false, concentration: false }] },
      })) } });
      for (const run of RUNS) {
        const [x, y] = spots[run];
        const c = tokenCentre({ position: { x, y }, size: { width: 1, height: 1 } }, FRAME);
        clearOffers();
        clearState(campaignId);
        setState(campaignId, { active: true, round: 1, currentTokenId: 'pc', combatants: [entry('pc', 'player'), entry('bob', 'player'), entry('orc', 'npc'), entry('warden', 'npc')] });
        await barrier();
        for (const who of WHO) heard[who] = [];
        answered[holder][run] = await ask('alice', 'combat.request', {
          kind: 'save', mapId, actorTokenId: 'pc', targetTokenIds: [], ability: 'dex', spell: { name: 'Fireball', slotLevel: 3 }, secret: false,
          area: { shape: 'sphere', anchorX: c.x, anchorY: c.y, sizeFt: 5 }, damage: { expression: '1d1+4', parts: [{ expression: '1d1+4', type: 'fire' }] },
        });
        await barrier();
        if (holder === 'countered') offered.push(of('gm', 'reaction.offer').length > 0);
      }
    }
    clearOffers();
    clearState(campaignId);
    setState(campaignId, order);
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: toJson(automation) } });
  });
  afterAll(async () => {
    const ids = Object.values(answered).flatMap((runs) => Object.values(runs)).flatMap((a) => (a.eventId as string | undefined) ?? []);
    await prisma.combatEvent.deleteMany({ where: { id: { in: ids } } });
    await prisma.map.update({ where: { id: mapId }, data: before });
    await prisma.character.update({ where: { id: npcId }, data: { data: holderSheet } });
    await barrier();
  });

  const plain = ({ eventId: _id, ...rest }: Record<string, unknown>) => rest;

  it.each(['alone', 'countered'] as const)('answers the hidden creature as nobody, and a seen one not (%s)', (holder) => {
    expect(plain(answered[holder].hidden)).toMatchObject({ ok: true, groupId: null, nobody: true });
    expect(plain(answered[holder].none)).toEqual(plain(answered[holder].hidden));
    expect(answered[holder].seen).toMatchObject({ ok: true });
    expect(answered[holder].seen.nobody).toBeUndefined();
  });

  it('answers the same whether somebody can counter the spell or not', () => {
    expect(offered).toEqual([true, true, true]);
    for (const run of RUNS) expect(plain(answered.countered[run])).toEqual(plain(answered.alone[run]));
  });
});

/**
 * The orc under the map's manual fog (services/effects.ts seenBy), beside Alice's wizard who holds a reaction spell: it attacks her,
 * casts over nobody, moves past her, is hurt and drops to 0. Once under the fog, once hidden by hand, once with the fog lifted.
 */
describe('a creature under the manual fog that attacks, casts, moves past a player, is hurt and drops to 0', () => {
  type Run = 'fogged' | 'hidden' | 'drawn';
  const runs = {} as Record<Run, Record<Who, Array<[string, unknown]>>>;
  const told = (run: Run, who: Who) => runs[run][who];
  /** The same whichever run it is: without ids made for it, times and the faces of dice. */
  const plainOf = (list: Array<[string, unknown]>) => list.map(([e, p]) => [e, JSON.parse(JSON.stringify(p ?? null, (key, value) => (/^(createdAt|rolledAt|updatedAt|timestamp|at|expiresAt|result|total|natural|rolls|dice|breakdown)$/.test(key) ? null : value))
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, '#').replace(/barrier [0-9a-f]+/g, 'barrier'))]);
  const START = { x: 2, y: 2 };
  const END = { x: 7, y: 7 };
  beforeAll(async () => {
    const map = await prisma.map.findUniqueOrThrow({ where: { id: mapId }, select: { tokens: true, fogEnabled: true, fogData: true, lightingEnabled: true, wallSegments: true } });
    const { data } = await prisma.character.findUniqueOrThrow({ where: { id: wizardId } });
    const { automation } = await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId }, select: { automation: true } });
    const order = getState(campaignId);
    const entry = (tokenId: string, type: 'player' | 'npc') => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative: 5, hp: null, type, disposition: type === 'npc' ? 'hostile' as const : null, characterId: null });
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'auto' } } });
    for (const run of ['fogged', 'hidden', 'drawn'] as const) {
      await prisma.character.update({ where: { id: wizardId }, data: { data: toJson(sheet('Aldra', {
        classes: [{ name: 'Wizard', level: 9 }],
        spellcasting: { ability: 'intelligence', slots: { 3: { total: 2, expended: 0 } }, spells: [{ name: 'Counterspell', level: 3, prepared: true, ritual: false, concentration: false }] },
      })) } });
      await prisma.map.update({ where: { id: mapId }, data: {
        tokens: toJson(tokens().map((t) => (t.id === 'orc' ? { ...t, position: START, visible: run !== 'hidden', showHpBar: true } : t))),
        lightingEnabled: false, wallSegments: toJson([]), fogEnabled: true, fogData: run === 'fogged' ? noFog(START, END) : noFog(),
      } });
      clearOffers();
      clearState(campaignId);
      setState(campaignId, { active: true, round: 1, currentTokenId: 'orc', combatants: [entry('orc', 'npc'), entry('pc', 'player'), entry('bob', 'player')] });
      await barrier();
      for (const who of WHO) heard[who] = [];
      const hit = await ask('gm', 'combat.request', attack('orc', 'pc', 30, { secret: false }));
      expect(hit).toMatchObject({ ok: true });
      await until(() => last('gm', hit.eventId!)?.stage === 'applied', 'the attack');
      expect(await ask('gm', 'combat.request', {
        kind: 'save', mapId, actorTokenId: 'orc', targetTokenIds: [], ability: 'dex', dc: TRIGGER_DC, spell: { name: 'Fireball', slotLevel: 3 }, secret: false,
        area: { shape: 'sphere', anchorX: 525, anchorY: 75, sizeFt: 5 }, damage: { expression: '1d1+4', parts: [{ expression: '1d1+4', type: 'fire' }] },
      })).toMatchObject({ ok: true });
      if (run === 'drawn') {
        const card = () => (of('alice', 'reaction.offer') as ReactionOffer[])[0];
        await until(() => !!card(), 'the card');
        expect(await ask('alice', 'reaction.resolve', { id: card().id, choice: 'skip' })).toMatchObject({ ok: true });
      }
      await until(() => of('gm', 'combat.area').length > 0, 'the cast');
      const moves = of('gm', 'token.moved').length;
      sockets.gm.emit('token.move.start', { tokenId: 'orc', mapId });
      sockets.gm.emit('token.move.end', { tokenId: 'orc', mapId, ...END });
      await until(() => of('gm', 'token.moved').length > moves, 'the move');
      // What it puts on a player, what follows it, what it grapples, and whose turn it is.
      expect(await ask('gm', 'effect.apply', { targets: [{ tokenId: 'pc' }, { tokenId: 'orc' }], sourceTokenId: 'orc', effect: { name: 'Long Doubt', source: { kind: 'spell', name: 'Bane' }, modifiers: [] } })).toMatchObject({ ok: true });
      const follows = await ask('gm', 'area:add', { mapId, area: { shape: 'sphere', anchorX: 375, anchorY: 225, sizeFt: 5, exact: true, element: 'none', effect: 'slowed', followTokenId: 'orc' } }) as Reply & { id: string };
      expect(follows).toMatchObject({ ok: true });
      const contest = await ask('gm', 'contest.start', { tokenId: 'orc', targetTokenId: 'pc', mapId, kind: 'grapple', spend: false }) as Reply & { contest?: { id: string } };
      expect(contest).toMatchObject({ ok: true });
      expect(await ask('gm', 'contest.roll', { contestId: contest.contest!.id, side: 'attacker', skill: 'athletics', expression: '1d20+40' })).toMatchObject({ ok: true });
      expect(await ask('gm', 'contest.roll', { contestId: contest.contest!.id, side: 'target', skill: 'athletics', expression: '1d20+1' })).toMatchObject({ ok: true });
      sockets.gm.emit('token.move.start', { tokenId: 'orc', mapId });
      sockets.gm.emit('token.move', { tokenId: 'orc', mapId, ...START });
      sockets.gm.emit('token.move.end', { tokenId: 'orc', mapId, ...END });
      expect(await ask('gm', 'initiative.next', { skipCards: true })).toMatchObject({ ok: true });
      for (const amount of [7, NPC_HP]) expect(await ask('gm', 'token.damage', { mapId, tokenId: 'orc', parts: [{ amount, type: 'slashing' }], attackerCharacterId: wizardId })).toMatchObject({ ok: true });
      await until(() => of('gm', 'creature.reducedToZero').length > 0, 'the drop');
      await barrier();
      runs[run] = Object.fromEntries(WHO.map((who) => [who, [...heard[who]]])) as Record<Who, Array<[string, unknown]>>;
      await prisma.combatEvent.deleteMany({ where: { id: hit.eventId } });
      await prisma.activeEffect.deleteMany({ where: { campaignId } });
      await prisma.mapArea.deleteMany({ where: { id: follows.id } });
    }
    clearOffers();
    clearState(campaignId);
    setState(campaignId, order);
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: toJson(automation) } });
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson(data) } });
    await prisma.map.update({ where: { id: mapId }, data: map as Prisma.MapUpdateInput });
    await barrier();
  });

  const NAMED = /"orc"|\bOrc\b|Fireball/;

  it('is told to the GM each time, and to the players once the fog is lifted', () => {
    for (const run of ['fogged', 'hidden', 'drawn'] as const) {
      const events = told(run, 'gm').filter(([, p]) => NAMED.test(JSON.stringify(p))).map(([e]) => e);
      expect(events).toEqual(expect.arrayContaining(['combat.event', 'combat.area', 'token.damaged', 'creature.reducedToZero']));
    }
    const alice = told('drawn', 'alice').map(([e]) => e);
    expect(alice).toEqual(expect.arrayContaining(['combat.event', 'combat.area', 'token.damaged', 'creature.reducedToZero']));
    expect((told('drawn', 'alice').filter(([e]) => e === 'reaction.offer').map(([, p]) => (p as ReactionOffer).text))).toEqual(['Orc casts a spell.', 'Orc leaves your reach.']);
  });

  it.each(MEMBERS)('%s is told nothing that names it, and hears no more than of one that is not sent', (who) => {
    const fogged = told('fogged', who);
    // A contest names its sides by token to whoever may read it, as for one hidden by hand: without a name.
    expect(fogged.filter(([e, p]) => NAMED.test(e === 'contest.state' ? JSON.stringify(p).replace('"tokenId":"orc"', '') : JSON.stringify(p)))).toEqual([]);
    expect(fogged.map(([e]) => e).filter((e) => /^(reaction\.|creature\.|token\.damaged|combat\.area|effect\.hook)/.test(e))).toEqual([]);
    expect(found(JSON.stringify(runs.fogged[who]), { ...AC_FORMS, ...TRIGGER_DC_FORMS, ...HIDDEN_FORMS })).toEqual([]);
    // Every message of the fight by its content, each kind in its order: two kinds sent by work side by side may change places.
    const byKind = (run: Run) => plainOf(told(run, who)).sort(([a], [b]) => String(a).localeCompare(String(b)));
    expect(byKind('fogged')).toEqual(byKind('hidden'));
  });
});

/** What a stroke of the fog gives and takes against what the map itself sends right after: always the same tokens, whatever the creatures under it carry. */
describe('the strokes of the manual fog, against a read of the map after each', () => {
  type Page = Record<Who, string[]>;
  const steps: Array<{ name: string; stroke: Page; map: Page }> = [];
  beforeAll(async () => {
    const map = await prisma.map.findUniqueOrThrow({ where: { id: mapId }, select: { tokens: true, fogEnabled: true, fogData: true, lightingEnabled: true, globalIllumination: true, wallSegments: true } });
    const AT: Record<string, { x: number; y: number }> = { pc: { x: 1, y: 1 }, bob: { x: 1, y: 3 }, orc: { x: 5, y: 2 }, warden: { x: 6, y: 2 } };
    const under = [AT.orc, AT.warden].map(({ x, y }) => (FRAME.height - 1 - y) * FRAME.width + x);
    const torch = { enabled: true, brightRadius: 3, dimRadius: 6, color: '#ffffff' };
    const held = {} as Record<Who, Set<string>>;
    const readMap = async (): Promise<Page> => {
      for (const who of WHO) heard[who] = [];
      sockets.gm.emit('map.change', { mapId });
      await until(() => WHO.every((who) => of(who, 'map.changed').length > 0), 'the map');
      return Object.fromEntries(WHO.map((who) => [who, (of(who, 'map.changed').at(-1) as { mapData: { tokens: Array<{ id: string }> } }).mapData.tokens.map((t) => t.id).sort()])) as Page;
    };
    for (const [carries, effect] of [['nothing', null], ['a torch', null], ['darkness', 'magicalDarkness'], ['a fog cloud', 'heavilyObscured']] as const) {
      const area = effect && await prisma.mapArea.create({ data: { mapId, authorId: ids.gm, kind: 'area', shape: 'sphere', anchorX: 275, anchorY: 275, sizeFt: 15, exact: true, element: 'none', effect, audience: 'ALL', followTokenId: 'orc' } as Prisma.MapAreaUncheckedCreateInput });
      await prisma.map.update({ where: { id: mapId }, data: {
        tokens: toJson(tokens().map((t) => ({ ...t, ...(AT[t.id] && { position: AT[t.id] }), ...(carries === 'a torch' && t.id === 'orc' && { light: torch }) }))),
        lightingEnabled: true, globalIllumination: carries !== 'a torch', wallSegments: toJson([]), fogEnabled: true, fogData: noFog(),
      } });
      const first = await readMap();
      for (const who of WHO) held[who] = new Set(first[who]);
      for (const operation of [{ op: 'hide', cells: under }, { op: 'reveal', cells: under }, { op: 'hide_all' }, { op: 'reveal_all' }, { op: 'hide', cells: under.slice(0, 1) }, { op: 'reveal', cells: under.slice(0, 1) }]) {
        for (const who of WHO) heard[who] = [];
        sockets.gm.emit('fog:operation', { mapId, operation });
        await until(() => of('gm', 'fog:updated').length > 0 && MEMBERS.every((who) => of(who, 'fog:cells').length > 0), 'the stroke');
        for (const who of MEMBERS) {
          for (const { tokens: change } of of(who, 'fog:cells') as Array<{ tokens?: { appeared: Array<{ id: string }>; gone: string[] } }>) {
            for (const t of change?.appeared ?? []) held[who].add(t.id);
            for (const id of change?.gone ?? []) held[who].delete(id);
          }
        }
        const stroke = Object.fromEntries(WHO.map((who) => [who, [...held[who]].sort()])) as Page;
        steps.push({ name: `${carries}, ${operation.op}`, stroke, map: await readMap() });
      }
      if (area) await prisma.mapArea.delete({ where: { id: area.id } });
    }
    await prisma.map.update({ where: { id: mapId }, data: map as Prisma.MapUpdateInput });
    await barrier();
  });

  it('shows the orc to a player where it carries nothing, so that its absence elsewhere is meaningful', () => {
    expect(steps).toHaveLength(24);
    expect(steps[1].map.alice).toContain('orc');
    expect(steps[0].map.alice).not.toContain('orc');
  });

  it.each(MEMBERS)('%s holds the same tokens after each stroke as the map sends', (who) => {
    expect(steps.map((s) => [s.name, s.stroke[who]])).toEqual(steps.map((s) => [s.name, s.map[who]]));
    for (const s of steps.filter(({ name }) => /^(darkness|a fog cloud)/.test(name))) expect([s.name, s.stroke[who].includes('orc')]).toEqual([s.name, false]);
  });
});

/** A player's character and the orc under the fog side by side, in a fight: the party is known to the party, the orc to nobody. */
describe('a player\'s character under the manual fog, beside a creature under it', () => {
  const got = {} as Record<Who, Array<[string, unknown]>>;
  beforeAll(async () => {
    const map = await prisma.map.findUniqueOrThrow({ where: { id: mapId }, select: { tokens: true, fogEnabled: true, fogData: true, lightingEnabled: true, wallSegments: true } });
    const order = getState(campaignId);
    const entry = (tokenId: string, type: 'player' | 'npc') => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative: 5, hp: null, type, disposition: null, characterId: null });
    const AT = { pc: { x: 1, y: 1 }, orc: { x: 2, y: 1 } };
    await prisma.map.update({ where: { id: mapId }, data: {
      tokens: toJson(tokens().map((t) => (t.id === 'pc' || t.id === 'orc' ? { ...t, position: AT[t.id] } : t))),
      lightingEnabled: false, wallSegments: toJson([]), fogEnabled: true, fogData: noFog(AT.pc, AT.orc),
    } });
    clearState(campaignId);
    setState(campaignId, { active: true, round: 1, currentTokenId: 'orc', combatants: [entry('orc', 'npc'), entry('pc', 'player'), entry('bob', 'player')] });
    await barrier();
    for (const who of WHO) heard[who] = [];
    sockets.gm.emit('map.change', { mapId });
    await until(() => WHO.every((who) => of(who, 'map.changed').length > 0), 'the map');
    expect(await ask('gm', 'initiative.next', { skipCards: true })).toMatchObject({ ok: true });
    expect(await ask('alice', 'dice.roll', { expression: '1d20', tokenId: 'pc', mapId, characterName: 'Aldra', kind: 'check', purpose: 'Check' })).toMatchObject({ ok: true });
    expect(await ask('gm', 'combat.request', attack('orc', 'pc', 30, { secret: false }))).toMatchObject({ ok: true });
    await barrier();
    for (const who of WHO) got[who] = [...heard[who]];
    clearState(campaignId);
    setState(campaignId, order);
    await prisma.map.update({ where: { id: mapId }, data: map as Prisma.MapUpdateInput });
    await barrier();
  });
  const sent = (who: Who, event: string) => got[who].filter(([e]) => e === event).map(([, p]) => p);

  it.each(MEMBERS)('%s reads the character in the order and on its roll, its token only where it is theirs, and nothing that names the orc', (who) => {
    const order = sent(who, 'initiative.state').at(-1) as { currentTokenId: string | null; combatants: Array<{ tokenId: string; name: string }> };
    expect(order.currentTokenId).toBe('pc');
    expect(order.combatants.map((c) => c.tokenId)).toEqual(['pc', 'bob']);
    expect(sent(who, 'dice.rolled').filter((p) => (p as { purpose?: string }).purpose === 'Check')).toMatchObject([{ characterName: 'Aldra' }]);
    const map = sent(who, 'map.changed')[0] as { mapData: { tokens: Array<{ id: string }> } };
    expect(map.mapData.tokens.some((t) => t.id === 'pc')).toBe(who === 'alice');
    expect(map.mapData.tokens.some((t) => t.id === 'orc')).toBe(false);
    expect(JSON.stringify(got[who])).not.toMatch(/"orc"|\bOrc\b/);
  });
});

/**
 * Help, Grapple and Shove that name a creature (services/turnEconomy.ts), on the lit map above: Alice is sent neither the
 * orc nor the hidden creature, and no refusal tells her of one, its distance or its size.
 */
describe('a player\'s Help and contest against what they are not sent', () => {
  let before: { tokens: Prisma.InputJsonValue };
  beforeAll(async () => {
    const map = await prisma.map.findUniqueOrThrow({ where: { id: mapId }, select: { tokens: true } });
    before = { tokens: map.tokens as Prisma.InputJsonValue };
    const at: Record<string, [number, number]> = { pc: [1, 1], bob: [2, 1], warden: [1, 2], orc: [7, 6] };
    await prisma.map.update({
      where: { id: mapId },
      data: {
        tokens: toJson(tokens().map((t) => ({
          ...t,
          ...(at[t.id] && { position: { x: at[t.id][0], y: at[t.id][1] } }),
          ...(t.id === 'warden' && { statBlock: { creatureType: 'Huge giant' } }),
        }))),
      },
    });
    await barrier();
  });
  afterAll(async () => {
    await prisma.activeEffect.deleteMany({ where: { campaignId, effect: { path: ['source', 'name'], equals: 'Help' } } });
    await prisma.map.update({ where: { id: mapId }, data: before });
  });

  it('answers "Token not found" for one, in reach or not', async () => {
    const gone = { ok: false, error: 'Token not found' };
    for (const target of ['orc', HIDDEN_TOKEN]) {
      expect(await ask('alice', 'contest.start', { tokenId: 'pc', targetTokenId: target, mapId, kind: 'grapple' })).toEqual(gone);
      expect(await ask('alice', 'economy.use', { tokenId: 'pc', action: 'help', help: 'check', targetTokenId: target })).toEqual(gone);
      expect(await ask('alice', 'economy.use', { tokenId: 'pc', action: 'help', help: 'attack', targetTokenId: target, allyTokenId: 'bob' })).toEqual(gone);
      expect(await ask('alice', 'economy.use', { tokenId: 'pc', action: 'help', help: 'attack', targetTokenId: 'warden', allyTokenId: target })).toEqual(gone);
    }
  });

  it('says only that a creature they see is too large', async () => {
    expect(await ask('alice', 'contest.start', { tokenId: 'pc', targetTokenId: 'warden', mapId, kind: 'shove' })).toEqual({ ok: false, error: 'The target is too large to shove' });
  });

  it('keeps a hidden ally\'s token out of the effect the DM\'s Help puts on a player', async () => {
    const from = heard.alice.length;
    expect(await ask('gm', 'economy.use', { tokenId: 'warden', action: 'help', help: 'attack', targetTokenId: 'pc', allyTokenId: HIDDEN_TOKEN, spend: false })).toMatchObject({ ok: true });
    await barrier();
    const got = JSON.stringify(heard.alice.slice(from));
    expect(got).toContain('Helped against');
    expect(got).not.toContain(HIDDEN_TOKEN);
  });

  /** Breaking free (services/escape.ts): a grapple by the hidden creature, a net with a DC, and an effect only the DM knows of. */
  describe('and breaking free', () => {
    // Within the 40 an escape may have, and over any roll here.
    const DC = 39;
    const DC_FORMS: Forms = { 'json dc': new RegExp(`"dc":${DC}\\b`), 'text dc': new RegExp(`DC ${DC}\\b`) };
    const put = async (effect: object, row: object = {}) => (await prisma.activeEffect.create({ data: {
      campaignId, targetCharacterId: wizardId, effect: toJson({ name: 'Net', source: { kind: 'item', name: 'Net' }, modifiers: [{ kind: 'condition', condition: 'restrained' }], tone: 'harmful', ...effect }), ...row,
    } })).id;
    const free = (who: Who, effectId: string) => ask(who, 'effect.escape', { effectId, tokenId: 'pc', requestId: randomUUID() });
    afterEach(() => prisma.activeEffect.deleteMany({ where: { campaignId, targetCharacterId: wizardId } }));

    it('tells no player who holds her, nor that creature\'s roll', async () => {
      await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().map((t) => (t.id === HIDDEN_TOKEN ? { ...t, statBlock: { abilities: { str: 24 } } } : t))) } });
      const id = await put({ name: 'Grappled', source: { kind: 'condition', name: 'Grapple' }, modifiers: [{ kind: 'condition', condition: 'grappled' }] }, { sourceTokenId: HIDDEN_TOKEN });
      const from = Object.fromEntries(WHO.map((who) => [who, heard[who].length])) as Record<Who, number>;
      const answer = await free('alice', id);
      expect(answer).toMatchObject({ ok: true });
      expect(Object.keys(answer).sort()).toEqual(['free', 'ok', 'total']);
      await barrier();
      expect(JSON.stringify(heard.gm.slice(from.gm))).toContain('Athletics (Grapple)');
      for (const who of MEMBERS) {
        const got = JSON.stringify(heard[who].slice(from[who]));
        expect(got).not.toContain('Athletics (Grapple)');
        expect(found(got, HIDDEN_FORMS)).toEqual([]);
      }
    });

    it('answers "Effect not found" for one the DM hides, one that is not there, and one on somebody else', async () => {
      const gone = { ok: false, error: 'Effect not found' };
      const hidden = await put({ escape: { dc: DC, ability: 'str' } }, { hidden: true });
      const shown = await put({ escape: { dc: DC, ability: 'str' } });
      expect(await free('alice', hidden)).toEqual(gone);
      expect(await free('alice', randomUUID())).toEqual(gone);
      expect(await free('bob', shown)).toEqual(gone);
      expect(await ask('alice', 'effect.escape', { effectId: shown, tokenId: 'warden', requestId: randomUUID() })).toEqual(gone);
    });

    it('tells the DC to the player whose creature is held and the DM, never in the log or to another', async () => {
      const id = await put({ escape: { dc: DC, ability: 'str' } });
      // The grapple above took her action, where the fight is still on.
      await ask('gm', 'economy.set', { tokenId: 'pc', patch: { action: false } });
      const from = Object.fromEntries(WHO.map((who) => [who, heard[who].length])) as Record<Who, number>;
      expect(await free('alice', id)).toMatchObject({ ok: true, free: false, dc: DC });
      await barrier();
      const logged = (who: Who) => heard[who].slice(from[who]).filter(([event]) => event.startsWith('dice.'));
      expect(JSON.stringify(logged('alice'))).toContain('Escape (Strength)');
      expect(found(JSON.stringify(logged('alice')), DC_FORMS)).toEqual([]);
      for (const who of MEMBERS.filter((m) => m !== 'alice')) expect(found(JSON.stringify(heard[who].slice(from[who])), DC_FORMS)).toEqual([]);
    });
  });
});

/**
 * A spell's effect on who failed its save (a combat event, services/combatEvents.ts): Alice's Fear, naming the orc, by area over
 * the hidden creature standing next to it, her sheet concentrating on it, the GM applies. Frightened lands on both
 * through `applyEffect`: the orc's reaches the table as a map condition and an `effects.state` row (without its hooks, so
 * without the save's DC), the hidden creature's reaches no player in any form, live or after the reload.
 */
describe('what the optional combat actions keep of a turn', () => {
  it('sends the spaces an overrun opened to the DM and the controller alone, and the free opportunity attack to nobody', () => {
    const economy = { action: true, bonus: false, reaction: false, movementFt: 0, passes: ['hidden-creature'], markStruck: 'turn-1' };
    const toController = toldEconomy(economy, { all: false, acting: true });
    const toGm = toldEconomy(economy, { all: true, acting: true });
    for (const sent of [toController, toGm]) {
      expect(sent).toMatchObject({ passes: ['hidden-creature'] });
      expect(sent).not.toHaveProperty('markStruck');
    }
    const entry = { tokenId: 'brann', economy } as unknown as CombatState['combatants'][number];
    const tokens = new Map([['brann', { name: 'brann', controlledBy: 'owner' } as never]]);
    const table = projectCombatState({ active: true, round: 1, currentTokenId: 'brann', combatants: [entry] }, tokens, false, false, 'somebody-else');
    expect(JSON.stringify(table)).not.toContain('hidden-creature');
  });
});

describe('a spell\'s effect on a creature that failed its save, one of them hidden', () => {
  const FEAR_DC = 33;
  const FEAR_DC_FORMS: Forms = { 'json dc': new RegExp(`"dc":${FEAR_DC}\\b`) };
  const feared = {} as Record<Who, Array<[string, unknown]>>;
  let eventId = '';
  /**
   * What this stretch adds for a player, each path read before it was listed: the consequence's kind, condition and status
   * (never `effectId`, never `hidden`), the slot Alice's character cast it with, the orc's condition on the map, and the orc's row in `effects.state` as
   * `projectEffects` shows it to a player: `concentration` is only whether a caster holds it, the row has no `hooks` (where
   * the save's DC stands), no `clockTokenId`, no `concentrationOf`; the caster's sheet is a PC's, which every member reads.
   * `against.dc` is that of a save made while players were shown the numbers, which a reload sends as it was told then;
   * Fear's own is looked for by its value below.
   */
  const ALLOWED_EFFECT: Record<string, string[]> = {
    'combat.event': ['targets[].consequences[].condition', 'targets[].consequences[].kind', 'targets[].consequences[].status', 'spell.slotLevel', 'against.dc'],
    'combat.area': ['spell.slotLevel'],
    'map.changed': ['mapData.tokens[].conditions[]'],
    'effects.state': [
      'effects[].canAccept', 'effects[].canEnd', 'effects[].concentration', 'effects[].effect.concentration', 'effects[].effect.duration.rounds',
      'effects[].effect.modifiers[].condition', 'effects[].effect.modifiers[].kind', 'effects[].effect.name', 'effects[].effect.source.kind',
      'effects[].effect.source.name', 'effects[].effect.spellLevel', 'effects[].effect.tone', 'effects[].id', 'effects[].pending',
      'effects[].remainingRounds', 'effects[].sourceCharacterId', 'effects[].targetTokenId',
    ],
  };
  beforeAll(async () => {
    const at: Record<string, [number, number]> = { pc: [1, 1], bob: [9, 9], orc: [3, 6], warden: [9, 1], [HIDDEN_TOKEN]: [3, 7] };
    await prisma.map.update({
      where: { id: mapId },
      data: { tokens: toJson(tokens().map((t) => (at[t.id] ? { ...t, position: { x: at[t.id][0], y: at[t.id][1] } } : t))), lightingEnabled: false, wallSegments: toJson([]) },
    });
    // Her save DC is her sheet's (33 here, read back from the event below), over any save either creature can roll (a flat +0 and a sheet's +1).
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson({ ...wizard(), proficiencyBonus: 25, concentration: { spell: 'Fear' } }) } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { playersSeeTargetNumbers: false, automation: { effects: 'auto', attackDamage: 'suggest' } } });
    await barrier();
    for (const who of WHO) heard[who] = [];
    const { x, y } = tokenCentre({ position: { x: 3, y: 7 }, size: { width: 1, height: 1 } }, FRAME);
    const cast = await ask('alice', 'combat.request', {
      kind: 'save', mapId, actorTokenId: 'pc', targetTokenIds: ['orc'], ability: 'wis', spell: { name: 'Fear', slotLevel: 3 },
      area: { shape: 'sphere', anchorX: x, anchorY: y, sizeFt: 5 },
    });
    expect(cast).toMatchObject({ ok: true });
    eventId = made.fear = cast.eventId!;
    await until(() => last('gm', eventId)?.stage === 'resolved' && last('gm', eventId)!.targets.length === 2, 'the resolved Fear', () => [JSON.stringify(last('gm', eventId))]);
    expect(await ask('gm', 'combat.apply', { eventId })).toMatchObject({ ok: true });
    await until(() => last('gm', eventId)?.stage === 'applied' && of('gm', 'effects.state').some((p) => (p as { effects: unknown[] }).effects.length === 2), 'Fear put on both creatures');
    await barrier();
    await reload(eventId);
    for (const who of WHO) feared[who] = [...heard[who]];
  });

  it('puts Frightened on both creatures and sends the GM every form the checks below look for', () => {
    const gm = JSON.stringify(feared.gm);
    expect(last('gm', eventId)!.targets.map((t) => t.consequences?.[0])).toEqual([
      expect.objectContaining({ kind: 'condition', condition: 'frightened', status: 'applied' }), expect.objectContaining({ kind: 'condition', condition: 'frightened', status: 'applied' }),
    ]);
    expect(last('gm', eventId)!.against).toMatchObject({ kind: 'dc', dc: FEAR_DC });
    expect(found(gm, FEAR_DC_FORMS)).toEqual(every(FEAR_DC_FORMS));
    expect(found(gm, HIDDEN_FORMS)).toEqual(every(HIDDEN_FORMS));
  });

  it.each(MEMBERS)('%s receives no event and no field outside their allowlist', (who) => {
    // The reload re-sends the stretch's open events and cards, so the first stretch's allowlist holds too.
    const allowed = ALLOWED(false)[who];
    for (const [event, list] of Object.entries(ALLOWED_EFFECT)) allowed[event] = new Set([...(allowed[event] ?? []), ...list]);
    expect(outsideAllowlist(feared[who], allowed)).toEqual([]);
    expect(dcTold(feared[who])).toEqual(dcTo(who));
  });

  it.each(MEMBERS)('%s is sent one row, on the orc, and an event that names one creature: no masked row of the hidden one', (who) => {
    const states = feared[who].filter(([e]) => e === 'effects.state').map(([, p]) => (p as { effects: Array<{ targetTokenId?: string }> }).effects);
    expect(states.at(-1)!.map((r) => r.targetTokenId)).toEqual(['orc']);
    for (const rows of states) expect(rows.every((r) => r.targetTokenId === 'orc')).toBe(true);
    const copies = combatEvents(feared[who], eventId);
    expect(copies.length).toBeGreaterThan(0);
    for (const copy of copies) expect(copy.targets.map((t) => (t.creature as { tokenId?: string }).tokenId)).toEqual(['orc']);
  });

  it.each(MEMBERS)('%s is told nothing of the hidden creature or of the DC they may not read', (who) => {
    const all = JSON.stringify(feared[who]);
    expect(found(all, HIDDEN_FORMS)).toEqual([]);
    if (who !== 'alice') expect(found(all, FEAR_DC_FORMS)).toEqual([]);
    // The row carries the save's hooks (where the DC stands) for the GM alone.
    expect(all).not.toMatch(/"hooks"|"sourceSpellDC"/);
  });
});

/**
 * A disease the DM keeps hidden (services/afflictions.ts), on the orc and on Alice's wizard, then a long rest each with the
 * save rolled by the server: no member is told its name, its state or the save, their own creature's included.
 */
describe('a hidden disease put on a creature and advanced', () => {
  const DISEASE_FORMS: Forms = { name: /Cackle Fever/i, state: /aff:cackle/ };
  const sick = {} as Record<Who, Array<[string, unknown]>>;
  beforeAll(async () => {
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await barrier();
    for (const who of WHO) heard[who] = [];
    const put = (await ask('gm', 'affliction.apply', { affliction: 'cackle-fever', targets: [{ tokenId: 'orc' }, { characterId: wizardId }] })) as Reply & { targets: Array<{ id: string }> };
    expect(put).toMatchObject({ ok: true });
    for (const target of put.targets) expect(await ask('gm', 'affliction.advance', { id: target.id })).toMatchObject({ ok: true, save: expect.anything() });
    await barrier();
    await askEffects();
    for (const who of WHO) sick[who] = [...heard[who]];
  });

  afterAll(async () => {
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
  });

  it('sends the GM the name, the state and both secret saves', () => {
    expect(found(JSON.stringify(sick.gm), DISEASE_FORMS)).toEqual(every(DISEASE_FORMS));
    expect(sick.gm.filter(([e, p]) => e.startsWith('dice.rolled') && (p as { kind?: string }).kind === 'save')).toHaveLength(2);
  });

  it.each(MEMBERS)('%s is told nothing of it', (who) => {
    expect(found(JSON.stringify(sick[who]), DISEASE_FORMS)).toEqual([]);
    expect(sick[who].filter(([e, p]) => e.startsWith('dice.rolled') && (p as { kind?: string }).kind === 'save')).toEqual([]);
    expect(sick[who].filter(([e]) => e === 'effects.state').flatMap(([, p]) => (p as { effects: unknown[] }).effects)).toEqual([]);
    expect(sick[who].filter(([e]) => e === 'effect.hook')).toEqual([]);
  });
});

/** A hidden geas and a hidden Contagion on the orc: defied, its saves counted, and ended by a spell. The DM alone hears of any of it. */
describe('a hidden geas defied and a hidden contagion counted', () => {
  const RESULT_FORMS: Forms = { geas: /Geas/i, disease: /Contagion|Seizure/i };
  const told = {} as Record<Who, Array<[string, unknown]>>;
  beforeAll(async () => {
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await barrier();
    for (const who of WHO) heard[who] = [];
    const on = (effect: object) => prisma.activeEffect.create({ data: { campaignId, targetTokenId: 'orc', hidden: true, remainingRounds: 1000, effect: effect as object } });
    const geas = await on(srdSpellEffect('geas')!);
    const disease = await on(srdSpellEffect('contagion (seizure)')!);
    expect(await ask('gm', 'effect.defied', { id: geas.id })).toMatchObject({ ok: true });
    const effect = { ...srdSpellEffect('contagion (seizure)')! };
    await runHook(getSocketInstance(), campaignId, { row: disease, effect, hook: { at: 'turnEnd', of: 'target', action: { save: { ability: 'con', dc: 12 }, onSuccess: 'end', tally: 3 } } });
    await barrier();
    for (const who of WHO) { sockets[who].emit('effects.request_state'); }
    await barrier();
    for (const who of WHO) told[who] = [...heard[who]];
  });

  afterAll(async () => {
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await prisma.timeClock.deleteMany({ where: { campaignId, key: { startsWith: 'geas:' } } });
  });

  it('tells the GM both, with the count', () => {
    expect(found(JSON.stringify(told.gm), RESULT_FORMS)).toEqual(every(RESULT_FORMS));
    expect(JSON.stringify(told.gm)).toContain('tallied');
  });

  it.each(MEMBERS)('%s is told nothing of it', (who) => {
    expect(found(JSON.stringify(told[who]), RESULT_FORMS)).toEqual([]);
    expect(JSON.stringify(told[who])).not.toContain('tallied');
    expect(told[who].filter(([e]) => e === 'effect.hook')).toEqual([]);
  });
});

/** Saves that come due after a long rest (services/timePassing.ts dueSaves), of a hidden and of a shown disease: the DM's line alone. */
describe('the saves of diseases that come due as the party rests', () => {
  const live = {} as Record<Who, Array<[string, unknown]>>;
  const said = (who: Who) => live[who].filter(([e]) => e === 'effect.hook').map(([, p]) => p as { effect: string; text: string });

  beforeAll(async () => {
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    expect(await ask('gm', 'affliction.apply', { affliction: 'cackle-fever', targets: [{ tokenId: HIDDEN_TOKEN }, { characterId: wizardId }] })).toMatchObject({ ok: true });
    expect(await ask('gm', 'affliction.apply', { affliction: 'sewer-plague', targets: [{ characterId: wizardId }], hidden: false })).toMatchObject({ ok: true });
    await barrier();
    for (const who of WHO) heard[who] = [];
    expect(await ask('gm', 'time.pass', { rest: 'long', anyway: true })).toMatchObject({ ok: true });
    await barrier();
    for (const who of WHO) live[who] = [...heard[who]];
  });
  afterAll(async () => {
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await prisma.timeClock.deleteMany({ where: { campaignId } });
    clearRestOffers(campaignId);
  });

  it('are told to the GM, one line a creature', () => {
    const due = said('gm').filter((h) => h.effect === 'Save due');
    expect(due).toHaveLength(2);
    expect(JSON.stringify(due)).toMatch(/Cackle Fever.*Sewer Plague/);
  });

  it.each(MEMBERS)('%s is told of none', (who) => {
    expect(said(who).filter((h) => h.effect === 'Save due')).toEqual([]);
    expect(JSON.stringify(live[who])).not.toMatch(/save due|Cackle Fever|aff:|DC 11|DC 13/i);
  });
});

/**
 * The DM's event prompts (services/eventPrompts.ts) with a filled list: hit points of the wizard, the orc and a hidden sheet
 * change, a setting is saved, and everyone reads the campaign and asks for the open cards. The list and the cards are the DM's.
 */
describe('the DM\'s reminders of their own rules', () => {
  const PROMPT = `Gloaming Scar ${runId}`;
  const NOTE = `Whisper of the ${runId} pact`;
  const PROMPT_FORMS: Forms = { label: new RegExp(PROMPT), note: new RegExp(NOTE), event: /event\.prompt/ };
  const reminded = {} as Record<Who, Array<[string, unknown]>>;
  beforeAll(async () => {
    const before = await prisma.character.findMany({ where: { id: { in: [wizardId, hiddenSheetId] } }, select: { id: true, data: true } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { eventPrompts: toJson((['half', 'zero', 'turnEnd'] as const).map((when) => ({ id: when, label: PROMPT, note: NOTE, when, who: 'both', on: true }))) } });
    await barrier();
    for (const who of WHO) heard[who] = [];
    for (const id of [wizardId, hiddenSheetId]) await changeCharacterHitPoints(getSocketInstance(), campaignId, id, -9999);
    expect(await ask('gm', 'token.damage', { mapId, tokenId: 'orc', parts: [{ amount: 9999, type: 'slashing' }] })).toMatchObject({ ok: true });
    for (const who of WHO) {
      const agent = request.agent(app);
      expect((await agent.post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
      if (who === 'gm') expect((await agent.put(`/api/campaigns/${campaignId}`).send({ playersMayDraw: true })).status).toBe(200);
      for (const url of ['/api/campaigns', `/api/campaigns/${campaignId}`]) heard[who].push([url, (await agent.get(url).expect(200)).body]);
      const list = await agent.get(`/api/campaigns/${campaignId}/event-prompts`);
      expect(list.status).toBe(who === 'gm' ? 200 : 403);
      heard[who].push(['the list', list.body]);
      sockets[who].emit('reactions.request_state');
    }
    await barrier();
    for (const who of WHO) reminded[who] = [...heard[who]];
    for (const { id, data } of before) await prisma.character.update({ where: { id }, data: { data: data as Prisma.InputJsonValue } });
  });

  afterAll(async () => {
    clearEventPrompts(campaignId);
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { eventPrompts: [] } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()) } });
  });

  it('tells the GM of all three creatures, live and again on request', () => {
    expect(found(JSON.stringify(reminded.gm), PROMPT_FORMS)).toEqual(every(PROMPT_FORMS));
    expect(reminded.gm.filter(([e]) => e === 'event.prompt')).toHaveLength(6);
    // The settings went out to everyone.
    expect(reminded.alice.filter(([e]) => e === 'campaign.settings.updated')).toHaveLength(1);
  });

  it.each(MEMBERS)('%s is told nothing of them', (who) => {
    expect(found(JSON.stringify(reminded[who]), PROMPT_FORMS)).toEqual([]);
    expect(JSON.stringify(reminded[who])).not.toContain('eventPrompts');
  });
});

/**
 * A creature marked as out of breath (services/suffocating.ts), on a hidden token and on the orc the players see: no member is
 * told the mark, the rounds that give its Constitution away, nor what each turn says, and none may set it.
 */
describe('creatures out of breath, one of them hidden', () => {
  const BREATH_FORMS: Forms = { name: /Out of breath/i, source: /suffocating/i, rounds: /last round|rounds? left/ };
  const choked = {} as Record<Who, Array<[string, unknown]>>;
  const marked = {} as Record<Who, Array<[string, unknown]>>;
  const refused: Reply[] = [];
  let automation: Prisma.InputJsonValue;
  beforeAll(async () => {
    automation = (await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId }, select: { automation: true } })).automation as Prisma.InputJsonValue;
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { ...(automation as object), effects: 'manual' } } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().map((t) => (t.id === 'orc' || t.id === HIDDEN_TOKEN ? { ...t, characterId: null, statBlock: { ...block, abilities: { str: 10, dex: 10, con: 14, int: 10, wis: 10, cha: 10 } } } : t))) } });
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await barrier();
    for (const who of WHO) heard[who] = [];
    for (const who of MEMBERS) refused.push(await ask(who, 'breath.out', { tokenId: 'orc' }));
    for (const who of WHO) heard[who] = [];
    for (const tokenId of ['orc', HIDDEN_TOKEN]) expect(await ask('gm', 'breath.out', { tokenId })).toMatchObject({ ok: true, hidden: true, rounds: 2 });
    await barrier();
    for (const who of WHO) marked[who] = [...heard[who]];
    for (let turn = 0; turn < 3; turn++) for (const next of ['orc', HIDDEN_TOKEN]) await onTurnChange(getSocketInstance(), campaignId, { prev: null, next, roundWrapped: false });
    await barrier();
    await askEffects();
    for (const who of WHO) choked[who] = [...heard[who]];
  });

  afterAll(async () => {
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()) } });
  });

  it('tells the GM the mark and each turn of both', () => {
    expect(found(JSON.stringify(choked.gm), BREATH_FORMS)).toEqual(every(BREATH_FORMS));
    expect(choked.gm.filter(([e]) => e === 'effect.hook')).toHaveLength(6);
  });

  it('refuses every member the mark', () => {
    expect(refused.map((r) => r.ok)).toEqual(MEMBERS.map(() => false));
  });

  it.each(MEMBERS)('%s is told nothing of it', (who) => {
    // Not even an unchanged copy of the effects, the order or the map as the mark is set.
    expect(marked[who].filter(([e]) => ['effects.state', 'initiative.state', 'map.data'].includes(e))).toEqual([]);
    expect(found(JSON.stringify(choked[who]), BREATH_FORMS)).toEqual([]);
    expect(choked[who].filter(([e]) => e === 'effect.hook')).toEqual([]);
  });
});

/**
 * Falls (services/landing.ts) of a hidden token and of the orc the players see: why it falls, its height, the damage after
 * defenses and what the DM may do about it are the GMs' alone, and no member may begin, land or take back one.
 */
describe('falls, one of them of a hidden creature', () => {
  const FALL_FORMS: Forms = { line: /\bfell \d+ ft/, word: /by the DM's word/, undo: /"undo"/ };
  const fallen = {} as Record<Who, Array<[string, unknown]>>;
  const refused: Reply[] = [];
  let automation: Prisma.InputJsonValue;
  beforeAll(async () => {
    automation = (await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId }, select: { automation: true } })).automation as Prisma.InputJsonValue;
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { ...(automation as object), effects: 'auto' } } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().map((t) => (t.id === 'orc' || t.id === HIDDEN_TOKEN ? { ...t, characterId: null, elevation: 30, hp: { current: 90, max: 90, temp: 0 } } : t))) } });
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await barrier();
    const { fallId } = await ask('gm', 'token.fall', { mapId, tokenId: HIDDEN_TOKEN, feet: 10 }) as Reply & { fallId: string };
    for (const who of MEMBERS) for (const request of [{ mapId, tokenId: 'pc', feet: 30 }, { mapId, tokenId: HIDDEN_TOKEN }, { undo: fallId }]) refused.push(await ask(who, 'token.fall', request));
    await barrier();
    for (const who of WHO) heard[who] = [];
    for (const tokenId of ['orc', HIDDEN_TOKEN]) expect(await ask('gm', 'token.fall', { mapId, tokenId })).toMatchObject({ ok: true, prone: true });
    await barrier();
    for (const who of WHO) { sockets[who].emit('effects.request_state'); }
    await barrier();
    for (const who of WHO) fallen[who] = [...heard[who]];
  });

  afterAll(async () => {
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()) } });
  });

  it('tells the GM both, each with its way back', () => {
    const told = fallen.gm.filter(([e]) => e === 'effect.hook');
    expect(told).toHaveLength(2);
    expect(found(JSON.stringify(told), { line: FALL_FORMS.line, undo: FALL_FORMS.undo })).toEqual(['line', 'undo']);
  });

  it('refuses every member, whichever fall it names', () => {
    expect(refused.map((r) => r.ok)).toEqual(MEMBERS.flatMap(() => [false, false, false]));
  });

  it.each(MEMBERS)('%s is told no fall, and of the hidden creature nothing at all', (who) => {
    expect(fallen[who].filter(([e]) => e === 'effect.hook')).toEqual([]);
    expect(found(JSON.stringify(fallen[who]), { ...FALL_FORMS, ...HIDDEN_FORMS })).toEqual([]);
  });
});

/**
 * A hidden mount under a rider the players see (services/riding.ts, services/unseating.ts): that it was pushed or knocked prone, the
 * save and the reaction it asks for, and the place it takes in the order are the GMs' alone, its rider's player told of nothing.
 */
describe('a hidden mount under a player\'s character', () => {
  const ridden = {} as Record<Who, Array<[string, unknown]>>;
  const refused: Reply[] = [];
  let automation: Prisma.InputJsonValue;
  let before: ReturnType<typeof getState>;
  let kept: string[] = [];
  beforeAll(async () => {
    kept = (await prisma.combatEvent.findMany({ where: { campaignId }, select: { id: true } })).map((e) => e.id);
    before = getState(campaignId);
    automation = (await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId }, select: { automation: true } })).automation as Prisma.InputJsonValue;
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { ...(automation as object), effects: 'auto' } } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().map((t) => (t.id === HIDDEN_TOKEN ? { ...t, characterId: null, size: { width: 2, height: 2 }, hp: { current: 90, max: 90, temp: 0 } } : t.id === 'pc' ? { ...t, position: { x: 3, y: 2 } } : t))) } });
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    const place = (tokenId: string) => ({ ...before.combatants[0], tokenId, mapId, name: tokenId, characterId: null, economy: undefined });
    setState(campaignId, { ...before, active: true, round: 5, currentTokenId: 'pc', turnId: 'riding-turn', combatants: ['orc', 'pc', 'bob'].map(place) });
    await barrier();
    const agent = request.agent(app);
    expect((await agent.post('/api/auth/login').send({ email: email('gm'), password: TEST_PASSWORD })).status).toBe(200);
    for (const who of WHO) heard[who] = [];
    expect((await agent.put(`/api/campaigns/${campaignId}/maps/${mapId}/tokens/pc`).send({ mountedOn: HIDDEN_TOKEN, mountActs: 'withRider' })).status).toBe(200);
    for (const who of MEMBERS) refused.push(await ask(who, 'token.unseat', { mapId, tokenId: 'pc' }));
    expect(await ask('gm', 'token.push', { mapId, tokenId: HIDDEN_TOKEN, from: { x: 0, y: 125 }, feet: 5, direction: 'away' })).toMatchObject({ ok: true });
    await barrier();
    // The save was rolled for it: back on, whatever it came to.
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    const settled = readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens);
    const under = settled.find((t) => t.id === HIDDEN_TOKEN)!;
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(settled.map((t) => (t.id === 'pc' ? { ...t, conditions: [], mountedOn: HIDDEN_TOKEN, position: under.position } : t))) } });
    expect((await agent.put(`/api/campaigns/${campaignId}/maps/${mapId}/tokens/${HIDDEN_TOKEN}`).send({ conditions: ['Prone'] })).status).toBe(200);
    await until(() => of('gm', 'reaction.offer').length > 0, 'the rider\'s card');
    const { id } = of('gm', 'reaction.offer')[0] as { id: string };
    expect(await ask('alice', 'reaction.resolve', { id, choice: 'use' })).toMatchObject({ ok: false });
    expect(await ask('gm', 'reaction.resolve', { id, choice: 'skip' })).toMatchObject({ ok: true });
    await barrier();
    for (const who of WHO) { sockets[who].emit('initiative.request_state'); sockets[who].emit('reactions.request_state'); }
    await barrier();
    for (const who of WHO) ridden[who] = [...heard[who]];
  });
  afterAll(async () => {
    setState(campaignId, before);
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await prisma.combatEvent.deleteMany({ where: { campaignId, id: { notIn: kept } } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()) } });
  });

  it('is named to the GM, in the order and beside its rider', () => {
    expect(found(JSON.stringify(ridden.gm), { 'token name': HIDDEN_FORMS['token name'], 'token id': HIDDEN_FORMS['token id'] })).toEqual(['token name', 'token id']);
    expect(refused.map((r) => r.ok)).toEqual(MEMBERS.map(() => false));
  });

  it.each(MEMBERS)('%s is never told of it', (who) => {
    expect(found(JSON.stringify(ridden[who]), HIDDEN_FORMS)).toEqual([]);
    expect(JSON.stringify(ridden[who])).not.toMatch(/mountedOn":"|mountActs/);
    expect(ridden[who].filter(([e]) => e === 'effect.hook')).toEqual([]);
    expect(JSON.stringify(ridden[who])).not.toMatch(/Stay mounted|knocked prone/);
  });
});

/** A disease the DM shows the table: its name and what it does, never the state in `source.id` (the DC, the incubation, a d100). */
describe('a disease the DM shows, on a creature the players are sent', () => {
  const STATE_FORMS: Forms = { state: /aff:/ };
  const shown = {} as Record<Who, Array<[string, unknown]>>;
  beforeAll(async () => {
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await barrier();
    for (const who of WHO) heard[who] = [];
    expect(await ask('gm', 'affliction.apply', { affliction: 'cackle-fever', targets: [{ tokenId: 'orc' }], hidden: false, incubating: true })).toMatchObject({ ok: true });
    await barrier();
    await askEffects();
    for (const who of WHO) shown[who] = [...heard[who]];
  });

  afterAll(async () => {
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
  });

  it('sends the GM the state', () => {
    expect(found(JSON.stringify(shown.gm), STATE_FORMS)).toEqual(every(STATE_FORMS));
  });

  it.each(MEMBERS)('%s is sent its name without the state', (who) => {
    expect(JSON.stringify(shown[who])).toContain('Cackle Fever');
    expect(found(JSON.stringify(shown[who]), STATE_FORMS)).toEqual([]);
  });
});

/**
 * What follows by itself at 0 hit points and while incapacitated (services/bindingConditions.ts): the NPC sheet falls to 0,
 * which its token tells no player; Aldra, concentrating, is held by an effect only the GM knows, and is told that the
 * concentration ends and that she cannot act, never why. The others hear nothing of either.
 */
describe('an NPC sheet at 0 hit points, and a caster held by a hidden effect', () => {
  const SECRET_FORMS: Forms = { effect: /Umbral Grip/, reason: /Paralyzed: /, rule: /incapacitated/i };
  const bound = {} as Record<Who, Array<[string, unknown]>>;
  let refused: Reply;
  let before: { automation: Prisma.InputJsonValue; tokens: Prisma.InputJsonValue; npc: Prisma.InputJsonValue; wizard: Prisma.InputJsonValue };
  beforeAll(async () => {
    const dataOf = async (id: string) => (await prisma.character.findUniqueOrThrow({ where: { id }, select: { data: true } })).data as Prisma.InputJsonValue;
    before = {
      automation: (await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId }, select: { automation: true } })).automation as Prisma.InputJsonValue,
      tokens: (await prisma.map.findUniqueOrThrow({ where: { id: mapId }, select: { tokens: true } })).tokens as Prisma.InputJsonValue,
      npc: await dataOf(npcId), wizard: await dataOf(wizardId),
    };
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'auto', concentration: 'suggest' } } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()) } });
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson({ ...wizard(), concentration: { spell: 'Bless' } }) } });
    await prisma.character.update({ where: { id: npcId }, data: { data: toJson(sheet('Warden', { hp: { maximum: 30, current: 30, temporary: 0 } })) } });
    await barrier();
    for (const who of WHO) heard[who] = [];
    expect(await ask('gm', 'character.hp.update', { characterId: npcId, delta: -30 })).toMatchObject({ ok: true });
    expect(await ask('gm', 'effect.apply', {
      targets: [{ characterId: wizardId }], hidden: true, effect: { name: 'Umbral Grip', source: { kind: 'spell', name: 'Umbral Grip' }, modifiers: [{ kind: 'condition', condition: 'paralyzed' }] },
    })).toMatchObject({ ok: true });
    refused = await ask('alice', 'combat.request', { kind: 'attack', mapId, actorTokenId: 'pc', targetTokenId: 'warden', roll: { expression: '1d20' } });
    await until(() => of('gm', 'effect.hook').length >= 2 && of('alice', 'effect.hook').length >= 1, 'both notices');
    await barrier();
    for (const who of WHO) bound[who] = [...heard[who]];
  });

  afterAll(async () => {
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: before.automation } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: before.tokens } });
    await prisma.character.update({ where: { id: npcId }, data: { data: before.npc } });
    await prisma.character.update({ where: { id: wizardId }, data: { data: before.wizard } });
  });

  const hooks = (who: Who) => bound[who].filter(([e]) => e === 'effect.hook').map(([, p]) => p as { text: string; characterId?: string });

  it('tells the GM both, with the reason', () => {
    expect(hooks('gm').map((h) => h.characterId).sort()).toEqual([npcId, wizardId].sort());
    expect(found(JSON.stringify(bound.gm), SECRET_FORMS)).toEqual(every(SECRET_FORMS));
  });

  it('tells the caster\'s player that it is over, and nothing of why', () => {
    expect(hooks('alice')).toEqual([{ text: 'Concentration: is over. End Bless on the sheet.', characterId: wizardId }]);
    expect(refused).toEqual({ ok: false, error: 'It cannot act now' });
    expect(found(JSON.stringify(bound.alice), SECRET_FORMS)).toEqual([]);
  });

  it.each(MEMBERS)('%s hears nothing of the NPC at 0 hit points, nor of a hidden effect', (who) => {
    expect(found(JSON.stringify(bound[who]), SECRET_FORMS)).toEqual([]);
    if (who !== 'alice') expect(hooks(who)).toEqual([]);
    expect(JSON.stringify(bound[who])).not.toMatch(/At 0 hit points/);
    const warden = bound[who].filter(([e]) => e === 'map.changed').flatMap(([, p]) => (p as { mapData: { tokens: Array<{ id: string; conditions: string[] }> } }).mapData.tokens).filter((t) => t.id === 'warden');
    expect(warden.flatMap((t) => t.conditions)).toEqual([]);
  });
});

/**
 * Casts with neither an attack nor a save (`heal`, `effect`, `cast`), asked by the GM: Aldra heals Bob's rogue, the orc and
 * the hidden creature with one roll; the hidden creature then puts Shield of Faith on the orc and makes a cast with no
 * target. Members are sent what was rolled, never what the orc gained (its hit points are nobody's to read), nothing of the
 * hidden creature, not even that one target more was healed, and nothing at all of the cast.
 */
describe('healing, an effect and a cast only told, a hidden creature among them', () => {
  // The orc is GAINED below its maximum, under what is rolled: the number is its hit points.
  const GAINED = 613;
  const GAINED_FORMS: Forms = { 'json amount': new RegExp(`"amount":${GAINED}\\b`) };
  const told = {} as Record<Who, Array<[string, unknown]>>;
  let heal = '', effect = '', cast = '';
  /** What this stretch adds for a player: the healing rolled, whether each creature was healed, a player character's gain, and the orc's Shield of Faith; `condition` is the Fear before it and `against.dc` a save made while players were shown the numbers, which a reload in their round sends again. */
  const ALLOWED_PLAIN: Record<string, string[]> = {
    'combat.event': [
      'against', 'against.dc', 'heal.rollId', 'heal.total', 'spell.slotLevel', 'targets[].heal.amount', 'targets[].heal.applied', 'actor.masked',
      'targets[].consequences[].kind', 'targets[].consequences[].name', 'targets[].consequences[].status', 'targets[].consequences[].condition',
    ],
    'effects.state': [
      'effects[].canAccept', 'effects[].canEnd', 'effects[].concentration', 'effects[].effect.concentration', 'effects[].effect.duration.rounds',
      'effects[].effect.modifiers[].amount', 'effects[].effect.modifiers[].kind', 'effects[].effect.modifiers[].target', 'effects[].effect.modifiers[].value', 'effects[].effect.name',
      'effects[].effect.source.kind', 'effects[].effect.source.name', 'effects[].effect.spellLevel', 'effects[].effect.tone', 'effects[].id', 'effects[].pending',
      'effects[].remainingRounds', 'effects[].sourceCharacterId', 'effects[].targetTokenId',
    ],
  };
  beforeAll(async () => {
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await prisma.map.update({
      where: { id: mapId },
      data: { tokens: toJson(tokens().map((t) => (t.id === 'orc' ? { ...t, hp: { current: 5000, max: 5000 + GAINED, temp: 0 } } : t))), lightingEnabled: false, wallSegments: toJson([]) },
    });
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson(wizard()) } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { playersSeeTargetNumbers: false, automation: { effects: 'auto', attackDamage: 'suggest' } } });
    await barrier();
    for (const who of WHO) heard[who] = [];
    // Told on purpose (`secret: false`): by itself a hidden creature's event is the GM's alone.
    const plain = { mapId, actorTokenId: HIDDEN_TOKEN, targetTokenIds: ['orc'], secret: false };
    const asked = [
      await ask('gm', 'combat.request', { ...plain, kind: 'heal', actorTokenId: 'pc', targetTokenIds: ['bob', 'orc', HIDDEN_TOKEN], heal: { expression: '1d1+899' }, spell: { name: 'Mass Heal', slotLevel: 9 } }),
      await ask('gm', 'combat.request', { ...plain, kind: 'effect', spell: { name: 'Shield of Faith', slotLevel: 1 } }),
      await ask('gm', 'combat.request', { ...plain, kind: 'cast', targetTokenIds: [], spell: { name: 'Misty Step', slotLevel: 2 } }),
    ];
    for (const reply of asked) expect(reply).toMatchObject({ ok: true });
    [heal, effect, cast] = asked.map((reply) => reply.eventId!);
    await until(() => [heal, effect, cast].every((id) => last('gm', id)?.stage === 'applied'), 'the three casts');
    await barrier();
    await reload(effect);
    for (const who of WHO) told[who] = [...heard[who]];
  });

  it('heals all three, and sends the GM every form the checks below look for', () => {
    expect(last('gm', heal)!.targets.map((t) => t.heal)).toEqual([{ amount: expect.any(Number), applied: true }, { amount: GAINED, applied: true }, { amount: expect.any(Number), applied: true }]);
    const gm = JSON.stringify(told.gm);
    expect(found(gm, GAINED_FORMS)).toEqual(every(GAINED_FORMS));
    // Nothing here names its sheet, not to the GM either.
    expect(found(gm, HIDDEN_FORMS)).toEqual(['token name', 'token id']);
  });

  it.each(MEMBERS)('%s receives no event and no field outside their allowlist', (who) => {
    const allowed = ALLOWED(false)[who];
    for (const [event, list] of Object.entries(ALLOWED_PLAIN)) allowed[event] = new Set([...(allowed[event] ?? []), ...list]);
    expect(outsideAllowlist(told[who], allowed)).toEqual([]);
    expect(dcTold(told[who])).toEqual(dcTo(who));
  });

  it.each(MEMBERS)('%s is sent the healing on the two creatures they see, the effect by an unknown creature and nothing of the cast', (who) => {
    const healed = combatEvents(told[who], heal).at(-1)!;
    expect(healed).toMatchObject({ kind: 'heal', heal: { total: 900 } });
    expect(healed.targets.map((t) => (t.creature as { tokenId?: string }).tokenId)).toEqual(['bob', 'orc']);
    expect(healed.targets[1].heal).toEqual({ applied: true });
    const put = combatEvents(told[who], effect).at(-1)!;
    expect(put.kind).toBe('effect');
    expect(put.actor).toEqual({ masked: true, name: 'Unknown creature' });
    expect(put).not.toHaveProperty('spell');
    expect(combatEvents(told[who], cast)).toEqual([]);
  });

  it.each(MEMBERS)('%s is told nothing of the hidden creature, of what the orc gained or of the cast', (who) => {
    const all = JSON.stringify(told[who]);
    expect(found(all, HIDDEN_FORMS)).toEqual([]);
    expect(found(all, GAINED_FORMS)).toEqual([]);
    expect(all).not.toMatch(/Misty Step/);
  });
});

/**
 * What a creature's page sends for a spell cast without a target (c7b2c5060), by one of which only the GM knows: Counterspell is
 * on Alice's sheet and in range, and she is asked about a creature she is sent alone.
 */
describe('a hidden creature\'s spell told without a target, with Counterspell in range', () => {
  const sent = {} as Record<'hidden' | 'told' | 'seen', Record<Who, Array<[string, unknown]>>>;
  const castIds = {} as Record<keyof typeof sent, string>;
  let before: { tokens: unknown; lightingEnabled: boolean; wallSegments: unknown; data: unknown; automation: unknown };
  let fight: ReturnType<typeof getState>;
  beforeAll(async () => {
    before = {
      ...(await prisma.map.findUniqueOrThrow({ where: { id: mapId }, select: { tokens: true, lightingEnabled: true, wallSegments: true } })),
      data: (await prisma.character.findUniqueOrThrow({ where: { id: wizardId } })).data,
      automation: (await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId } })).automation,
    };
    fight = structuredClone(getState(campaignId));
    const counter = sheet('Aldra', {
      classes: [{ name: 'Wizard', level: 9 }],
      spellcasting: { ability: 'intelligence', slots: { 3: { total: 2, expended: 0 } }, spells: [{ name: 'Counterspell', level: 3, prepared: true, ritual: false, concentration: false }] },
    });
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson(counter) } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'suggest', attackDamage: 'suggest' } } });
    const entry = (tokenId: string, type: 'player' | 'npc') => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative: 5, hp: null, type, disposition: type === 'npc' ? 'hostile' as const : null, characterId: null });
    const cast = async (into: keyof typeof sent, visible: boolean, more: Record<string, unknown>) => {
      await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().map((t) => (t.id === HIDDEN_TOKEN ? { ...t, visible } : t))), lightingEnabled: false, wallSegments: toJson([]) } });
      clearState(campaignId);
      setState(campaignId, { active: true, round: 1, currentTokenId: HIDDEN_TOKEN, combatants: [entry(HIDDEN_TOKEN, 'npc'), entry('pc', 'player')] });
      clearOffers();
      await barrier();
      for (const who of WHO) heard[who] = [];
      const reply = await ask('gm', 'combat.request', { kind: 'cast', mapId, actorTokenId: HIDDEN_TOKEN, targetTokenIds: [], spell: { name: 'Fireball', slotLevel: 3 }, ...more });
      expect(reply).toMatchObject({ ok: true });
      castIds[into] = reply.eventId!;
      await barrier();
      sockets.alice.emit('reactions.request_state');
      await barrier();
      sent[into] = Object.fromEntries(WHO.map((who) => [who, [...heard[who]]])) as Record<Who, Array<[string, unknown]>>;
    };
    // As the page sends it for a hidden creature, then told on purpose all the same, then the control: the creature in sight.
    await cast('hidden', false, { secret: true });
    await cast('told', false, { secret: false });
    await cast('seen', true, { secret: false });
  });
  afterAll(async () => {
    setState(campaignId, fight);
    clearOffers();
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(before.tokens), lightingEnabled: before.lightingEnabled, wallSegments: toJson(before.wallSegments) } });
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson(before.data) } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: toJson(before.automation) } });
  });

  const offers = (list: Array<[string, unknown]>) => list.filter(([event]) => event === 'reaction.offer');

  it('asks Alice about the same creature once she is sent it, so the range and the slot are there', () => {
    expect(offers(sent.seen.alice)).not.toEqual([]);
  });

  it.each(MEMBERS)('%s is sent nothing of the hidden cast, and nobody is asked about the one told', (who) => {
    expect(offers(sent.hidden[who])).toEqual([]);
    expect(offers(sent.told[who])).toEqual([]);
    expect(found(JSON.stringify([sent.hidden[who], sent.told[who]]), HIDDEN_FORMS)).toEqual([]);
    // Not the casts themselves either (the request above also resends older entries of the log).
    expect(JSON.stringify(sent.hidden[who])).not.toContain(castIds.hidden);
    expect(JSON.stringify(sent.told[who])).not.toContain(castIds.told);
  });
});

/**
 * Hunter's Mark on Alice's wizard, its mark put by the GM on the creature no player is sent (services/effects.ts projectEffects):
 * Alice, who owns the caster, learns that a mark is set (`marked`), and nobody but the GM whose it is.
 */
describe('a spell\'s mark on a hidden creature', () => {
  type Row = { marked?: true; effect: { name: string; markTargetId?: string } };
  const marked = {} as Record<Who, Array<[string, unknown]>>;
  const rowsOf = (who: Who) => marked[who].filter(([e]) => e === 'effects.state')
    .flatMap(([, p]) => (p as { effects: Row[] }).effects).filter((r) => r.effect.name === "Hunter's Mark");

  beforeAll(async () => {
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await barrier();
    for (const who of WHO) heard[who] = [];
    expect(await ask('gm', 'effect.apply', {
      targets: [{ characterId: wizardId }], sourceCharacterId: wizardId, effect: srdSpellEffect("Hunter's Mark"), markTarget: { tokenId: HIDDEN_TOKEN },
    })).toMatchObject({ ok: true });
    await barrier();
    await askEffects();
    for (const who of WHO) marked[who] = [...heard[who]];
  });
  afterAll(() => prisma.activeEffect.deleteMany({ where: { campaignId } }));

  it('names the mark to the GM', () => {
    expect(rowsOf('gm').length).toBeGreaterThan(0);
    expect(rowsOf('gm').every((r) => !!r.effect.markTargetId && !r.marked)).toBe(true);
  });

  it('tells the caster\'s owner that a mark is set', () => {
    expect(rowsOf('alice').length).toBeGreaterThan(0);
    expect(rowsOf('alice').every((r) => r.marked === true)).toBe(true);
  });

  it.each(MEMBERS.filter((who) => who !== 'alice'))('%s is not told that there is one', (who) => {
    expect(rowsOf(who).filter((r) => 'marked' in r)).toEqual([]);
  });

  it.each(MEMBERS)('%s is told nothing of the marked creature', (who) => {
    expect(rowsOf(who).filter((r) => 'markTargetId' in r.effect)).toEqual([]);
    const all = JSON.stringify(marked[who]);
    expect(found(all, HIDDEN_FORMS)).toEqual([]);
    expect(all).not.toContain(hiddenSheetId);
  });
});

/**
 * A feature's state (`effect.inState`, utils/rules/effects/states.ts) goes with the row that switches it on: a member reads the
 * one shown on Alice's wizard, and nothing of one the GM keeps hidden on the orc, or of one on the creature no player is sent.
 */
describe('a feature\'s state, one hidden and one on a hidden creature', () => {
  const stated = {} as Record<Who, Array<[string, unknown]>>;
  const on = (key: string) => ({ name: `Test ${key}`, source: { kind: 'feature', name: `Test ${key}` }, modifiers: [], duration: { rounds: 10 }, inState: { key } });
  const keysOf = (who: Who) => [...new Set(JSON.stringify(stated[who].filter(([e]) => e === 'effects.state')).match(/(shown|kept|unseen)-stance/g) ?? [])].sort();

  beforeAll(async () => {
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await barrier();
    for (const who of WHO) heard[who] = [];
    expect(await ask('gm', 'effect.apply', { targets: [{ characterId: wizardId }], effect: on('shown-stance') })).toMatchObject({ ok: true });
    expect(await ask('gm', 'effect.apply', { targets: [{ tokenId: 'orc' }], effect: on('kept-stance'), hidden: true })).toMatchObject({ ok: true });
    expect(await ask('gm', 'effect.apply', { targets: [{ tokenId: HIDDEN_TOKEN }], effect: on('unseen-stance') })).toMatchObject({ ok: true });
    await barrier();
    await askEffects();
    for (const who of WHO) stated[who] = [...heard[who]];
  });
  afterAll(() => prisma.activeEffect.deleteMany({ where: { campaignId } }));

  it('sends the GM all three', () => {
    expect(keysOf('gm')).toEqual(['kept-stance', 'shown-stance', 'unseen-stance']);
  });

  it.each(MEMBERS)('%s is sent the shown one alone', (who) => {
    expect(keysOf(who)).toEqual(['shown-stance']);
    expect(JSON.stringify(stated[who])).not.toMatch(/(kept|unseen)-stance/);
  });
});

/** A state that names a creature the players are not sent, and marks (`halfToOthers`, `nextHitTaken`): from a hidden creature, on one, and one the DM hides. */
describe('a named creature and a mark, hidden and shown', () => {
  const stated = {} as Record<Who, string>;
  const mark = (name: string, over: object, effect: object = { modifiers: [{ kind: 'halfToOthers' }, { kind: 'nextHitTaken', damage: { count: 2, sides: 8 }, type: 'psychic' }] }) => prisma.activeEffect.create({ data: {
    campaignId, appliedById: ids.gm, ...over, effect: toJson({ name, source: { kind: 'feature', name }, ...effect }),
  } });

  beforeAll(async () => {
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await mark('Test Names', { targetCharacterId: wizardId }, { modifiers: [], inState: { key: 'prey', foe: true }, markTargetId: HIDDEN_TOKEN });
    await mark('Test Shown', { targetTokenId: 'orc', sourceCharacterId: wizardId });
    await mark('Test From', { targetTokenId: 'orc', sourceTokenId: HIDDEN_TOKEN });
    await mark('Test On', { targetTokenId: HIDDEN_TOKEN, sourceCharacterId: wizardId });
    await mark('Test Kept', { targetTokenId: 'orc', sourceCharacterId: wizardId, hidden: true });
    await barrier();
    for (const who of WHO) heard[who] = [];
    await askEffects();
    for (const who of WHO) stated[who] = JSON.stringify(heard[who].filter(([e]) => e === 'effects.state'));
  });
  afterAll(() => prisma.activeEffect.deleteMany({ where: { campaignId } }));

  it('sends the GM all of them', () => {
    for (const name of ['Names', 'Shown', 'From', 'On', 'Kept']) expect(stated.gm).toContain(`Test ${name}`);
    expect(stated.gm).toContain(HIDDEN_TOKEN);
  });

  it.each(MEMBERS)('%s is sent no hidden mark and no trace of the hidden creature', (who) => {
    expect(stated[who]).toContain('Test Shown');
    expect(stated[who]).not.toMatch(/Test (On|Kept)/);
    expect(stated[who]).not.toContain(HIDDEN_TOKEN);
  });
});

/** That a state's creature may be named anew (`markFree`): the owner of who it comes from is told so of one that names none, never of one that names a creature they are not sent. */
describe('a state free to name another creature, and one that names a hidden one', () => {
  const free = {} as Record<Who, string[]>;
  beforeAll(async () => {
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    const named = (name: string, more: object) => prisma.activeEffect.create({ data: {
      campaignId, appliedById: ids.gm, targetCharacterId: wizardId, sourceCharacterId: wizardId, effect: toJson({ name, source: { kind: 'feature', name }, modifiers: [], inState: { key: name.toLowerCase().replace(' ', '-'), foe: true }, ...more }),
    } });
    await named('Test Free', {});
    await named('Test Held', { markTargetId: HIDDEN_TOKEN });
    await barrier();
    for (const who of WHO) heard[who] = [];
    await askEffects();
    for (const who of WHO) {
      const views = heard[who].filter(([e]) => e === 'effects.state').flatMap(([, p]) => (p as { effects: Array<{ markFree?: true; effect: { name: string } }> }).effects);
      free[who] = [...new Set(views.filter((v) => v.markFree).map((v) => v.effect.name))];
    }
  });
  afterAll(() => prisma.activeEffect.deleteMany({ where: { campaignId } }));

  it('tells the GM and the owner of the free one alone', () => {
    expect([free.gm, free.alice]).toEqual([['Test Free'], ['Test Free']]);
  });

  it.each(MEMBERS.filter((who) => who !== 'alice'))('%s is told of none', (who) => {
    expect(free[who]).toEqual([]);
  });
});

/**
 * Countercharm from a bard the players are not sent (SRD 5.1; rules/effects/srdFeatures.class.ts): an aura on their own characters
 * beside it, which they are told of as of any aura from a holder they are not sent: "Aura" from "Unknown". Then the orc performs, in everyone's sight, so what is missing before is meaningful.
 */
describe('Countercharm by a hidden bard, and by a creature in sight', () => {
  const COUNTER = /ountercharm/;
  const heardThen = {} as Record<Who, string>;
  const heardOpen = {} as Record<Who, string>;
  let sheetBefore: Prisma.JsonValue;
  const performance = { name: 'Countercharm', source: { kind: 'feature', name: 'Countercharm' }, modifiers: [], duration: { rounds: 2 }, inState: { key: 'countercharm', ends: ['incapacitated', 'silenced'] } };
  const listen = async (into: Record<Who, string>, act: () => Promise<void>) => {
    await barrier();
    for (const who of WHO) heard[who] = [];
    await act();
    await barrier();
    await askEffects();
    for (const who of WHO) into[who] = JSON.stringify(heard[who]);
  };
  /** The characters the players are sent that stand in the hidden bard's aura. */
  const reached = () => prisma.activeEffect.count({ where: { campaignId, targetCharacterId: { in: [wizardId, bobPcId] }, effect: { path: ['source', 'kind'], equals: 'area' } } });

  beforeAll(async () => {
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    sheetBefore = (await prisma.character.findUniqueOrThrow({ where: { id: hiddenSheetId } })).data;
    await prisma.character.update({ where: { id: hiddenSheetId }, data: { data: toJson({ ...(sheetBefore as object), classes: [{ name: 'Bard', level: 6 }], level: 6, hp: { current: 20, maximum: 20, temporary: 0 }, conditions: [] }) } });
    // On the party's side: a sheet alone puts it on none (effects/aura.ts sideOf).
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().map((t) => (t.id === HIDDEN_TOKEN ? { ...t, disposition: 'friendly' } : t))) } });
    await listen(heardThen, async () => {
      expect(await ask('gm', 'effect.apply', { targets: [{ characterId: hiddenSheetId }], effect: performance })).toMatchObject({ ok: true });
      expect(await reached()).toBe(2);
    });
    await listen(heardOpen, async () => {
      expect(await ask('gm', 'effect.apply', { targets: [{ tokenId: 'orc' }], effect: { ...performance, name: 'Countercharm (open)' } })).toMatchObject({ ok: true });
    });
  });
  afterAll(async () => {
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await prisma.character.update({ where: { id: hiddenSheetId }, data: { data: toJson(sheetBefore) } });
  });

  it('the GM is told both', () => {
    expect(heardThen.gm).toMatch(COUNTER);
    expect(heardOpen.gm).toMatch(/Countercharm \(open\)/);
  });

  it.each(MEMBERS)('%s is told nothing of the hidden one, by name, place or effect, and the open one', (who) => {
    expect(heardThen[who]).not.toMatch(COUNTER);
    // As every aura: its rows alone, with neither name nor holder.
    expect(heardThen[who]).toMatch(/"name":"Aura"/);
    expect(found(heardThen[who], HIDDEN_FORMS)).toEqual([]);
    expect(heardOpen[who]).toMatch(/Countercharm \(open\)/);
  });
});

/** As the next one, for an aura that asks its save on entering. */
describe('a hidden enemy whose aura asks a save of who enters it, and weakens saves against itself alone', () => {
  const DREAD = /Karmin|karmin|vsAuraHolder|vsDamage/;
  const told = {} as Record<Who, string>;
  let sheets: Array<{ id: string; data: Prisma.JsonValue }>;
  let fight: ReturnType<typeof getState>;
  let secret: Array<{ visibleTo: string; expression: string }>;

  beforeAll(async () => {
    fight = structuredClone(getState(campaignId));
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    sheets = await prisma.character.findMany({ where: { id: { in: [hiddenSheetId, wizardId] } }, select: { id: true, data: true } });
    await prisma.character.update({ where: { id: hiddenSheetId }, data: { data: toJson({ ...(sheets.find((s) => s.id === hiddenSheetId)!.data as object), hp: { current: 20, maximum: 20, temporary: 0 }, conditions: [] }) } });
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson({ ...wizard(), hp: { current: 60, maximum: 60, temporary: 0 } }) } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()) } });
    const all = tokens() as unknown as Array<{ id: string; characterId?: string; position: { x: number; y: number } }>;
    const holder = all.find((t) => t.characterId === hiddenSheetId)!;
    expect(await ask('gm', 'effect.apply', { targets: [{ characterId: hiddenSheetId }], effect: { name: 'Karmin Dread', source: { kind: 'feature', name: 'Karmin Dread' }, modifiers: [{ kind: 'aura', feet: 60, reach: 'all', grants: { saveDisadvantage: { ofHolder: true }, save: { ability: 'wis', dc: 30, gives: 'frightened', on: 'enter' } } }] } })).toMatchObject({ ok: true });
    await barrier();
    for (const who of WHO) heard[who] = [];
    const from = new Date();
    clearState(campaignId);
    const at = all.find((t) => t.id === 'pc')!.position;
    await afterTokenMoved({ campaignId, mapId, tokenId: 'pc', from: { x: at.x + 40, y: at.y }, to: at, kind: 'drop' });
    // A running effect of the hidden holder's asks its save: its own roll mode is not changed by what nobody may know.
    const effect = { name: 'Test Snare', source: { kind: 'spell', name: 'Test Snare' }, modifiers: [], hooks: [{ at: 'turnEnd', of: 'target', action: { save: { ability: 'wis', dc: 12 } } }] };
    const row = await prisma.activeEffect.create({ data: { campaignId, targetCharacterId: wizardId, sourceTokenId: holder.id, effect: toJson(effect) } });
    await runHook(getSocketInstance(), campaignId, { row, effect: effect as never, hook: effect.hooks[0] as never });
    await barrier();
    await askEffects();
    secret = await prisma.diceRoll.findMany({ where: { campaignId, kind: 'save', rolledAt: { gte: from } }, orderBy: { rolledAt: 'asc' } }) as never;
    for (const who of WHO) told[who] = JSON.stringify(heard[who]);
  });
  afterAll(async () => {
    setState(campaignId, fight);
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    for (const s of sheets) await prisma.character.update({ where: { id: s.id }, data: { data: toJson(s.data) } });
  });

  it('the DM reads the save and what came of it', () => {
    expect(secret).toHaveLength(2);
    expect(secret[1].expression).not.toMatch(/2d20/);
    expect(told.gm).toMatch(/Karmin Dread/);
  });

  it.each(WHO.filter((who) => who !== 'gm'))('the %s reads no trace of it', (who) => {
    expect(DREAD.exec(told[who])).toBeNull();
    expect(told[who]).not.toMatch(/frightened/i);
  });
});

/**
 * The hidden creature's own feature harms who is near it: damage as a turn starts, a disadvantage on saves, less initiative, a
 * resistance against spells it shares with all. A player whose character stands in it sees the hit points go, and is sent
 * no name, no reason and no line of it, live, after a reload or in the sheet.
 */
describe('a hidden enemy with a damaging aura', () => {
  const DREAD = /Zinnober|zinnober|fromAuraSide|notVsMarker/;
  const told = {} as Record<Who, string>;
  const hpOf = async (id: string) => ((await prisma.character.findUniqueOrThrow({ where: { id } })).data as { hp: { current: number } }).hp.current;
  let sheets: Array<{ id: string; data: Prisma.JsonValue }>;
  let hurt = 0;
  let fight: ReturnType<typeof getState>;

  beforeAll(async () => {
    fight = structuredClone(getState(campaignId));
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    sheets = await prisma.character.findMany({ where: { id: { in: [hiddenSheetId, wizardId] } }, select: { id: true, data: true } });
    await prisma.character.update({ where: { id: hiddenSheetId }, data: { data: toJson({ ...(sheets.find((s) => s.id === hiddenSheetId)!.data as object), hp: { current: 20, maximum: 20, temporary: 0 }, conditions: [] }) } });
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson({ ...wizard(), hp: { current: 60, maximum: 60, temporary: 0 } }) } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()) } });
    await barrier();
    for (const who of WHO) heard[who] = [];
    const from = new Date();
    const grants = { turns: [{ at: 'turnStart', damage: { count: 2, sides: 6 }, type: 'fire' }], saveDisadvantage: 'all', attackedAdvantage: true, attackOthersDisadvantage: true, initiative: -3, resist: ['fire'], fromSpells: true };
    expect(await ask('gm', 'effect.apply', { targets: [{ characterId: hiddenSheetId }], effect: { name: 'Zinnober Dread', source: { kind: 'feature', name: 'Zinnober Dread' }, modifiers: [{ kind: 'aura', feet: 60, reach: 'all', grants }] } })).toMatchObject({ ok: true });
    expect(await prisma.activeEffect.count({ where: { campaignId, targetCharacterId: wizardId } })).toBe(1);
    setState(campaignId, { active: true, round: 1, currentTokenId: 'pc', combatants: [{ tokenId: 'pc', mapId, name: 'pc', imageUrl: '', initiative: 12, hp: null, type: 'player', disposition: null, characterId: wizardId }] });
    await onTurnChange(getSocketInstance(), campaignId, { prev: null, next: 'pc', roundWrapped: false });
    hurt = 60 - await hpOf(wizardId);
    // A spell's fire meets the shared resistance, whose line the whole room may read; then initiative, and a save the server rolls.
    sockets.gm.emit('character.hp.update', { characterId: wizardId, delta: -10, damageType: 'fire', magical: true, spell: true });
    await until(() => of('gm', 'character.hp.updated').some((p) => JSON.stringify(p).includes('"defense"')), 'the resisted hit');
    expect(await rollInitiative(getSocketInstance(), { campaignId, userId: ids.gm, role: 'GM' }, { tokenId: 'pc', mapId }, null)).toMatchObject({ ok: true });
    await rollRowSave(getSocketInstance(), campaignId, { targetCharacterId: wizardId, targetTokenId: null, hidden: false }, 'wis', 'Test Snare', 12);
    await barrier();
    await askEffects();
    for (const who of WHO) {
      const agent = request.agent(app);
      expect((await agent.post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
      const { rolls } = (await agent.get(`/api/campaigns/${campaignId}/dice-rolls?limit=100`).expect(200)).body as { rolls: Array<{ createdAt: string }> };
      const { messages } = (await agent.get(`/api/campaigns/${campaignId}/messages?limit=100`).expect(200)).body as { messages: Array<{ createdAt: string }> };
      const sheet = await agent.get(`/api/characters/${wizardId}`);
      told[who] = JSON.stringify([heard[who], rolls.filter((r) => new Date(r.createdAt) >= from), messages.filter((m) => new Date(m.createdAt) >= from), sheet.body]);
    }
  });
  afterAll(async () => {
    setState(campaignId, fight);
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    for (const s of sheets) await prisma.character.update({ where: { id: s.id }, data: { data: toJson(s.data) } });
  });

  it('the GM is told it by name, and the damage was done', () => {
    expect(told.gm).toMatch(/Zinnober Dread: takes \d+ fire damage/);
    expect(hurt).toBeGreaterThan(0);
  });

  it.each(MEMBERS)('%s is told neither the aura, a reason, nor its holder', (who) => {
    expect(told[who]).not.toMatch(DREAD);
    expect(found(told[who], HIDDEN_FORMS)).toEqual([]);
    expect(told[who]).not.toMatch(/"effect\.hook"/);
  });
});

/** An aura the table sees, of a creature it sees, that acts only on the frightened: a fear only the DM knows of must not show by what the aura does. */
describe('an aura that waits for a condition only the DM sees', () => {
  const aura = (name: string) => ({ name, source: { kind: 'feature', name }, modifiers: [{ kind: 'aura', feet: 60, reach: 'all', grants: { speed: 0, onlyIf: 'frightened' } }] });
  const fear = { name: 'Quiet Terror', source: { kind: 'spell', name: 'Quiet Terror' }, modifiers: [{ kind: 'condition', condition: 'frightened' }] };
  afterAll(async () => { await prisma.activeEffect.deleteMany({ where: { campaignId } }); });

  it('sends nobody but the DM its row, and everyone once the fear is shown', async () => {
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    // Nobody else on the map is frightened, whatever a test before this one left on a sheet.
    for (const { id, data } of await prisma.character.findMany({ where: { campaignId } })) await prisma.character.update({ where: { id }, data: { data: toJson({ ...(data as object), conditions: [] }) } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()) } });
    expect(await ask('gm', 'effect.apply', { targets: [{ tokenId: 'orc' }], effect: aura('Leaden Fear') })).toMatchObject({ ok: true });
    const zoneOn = (who: Who) => (of(who, 'effects.state').at(-1) as { effects: Array<{ targetTokenId?: string | null; effect: { source: { kind: string } } }> } | undefined)?.effects.filter((e) => e.effect.source.kind === 'area') ?? [];
    for (const who of WHO) heard[who] = [];
    const secret = await ask('gm', 'effect.apply', { targets: [{ tokenId: 'orc' }], effect: fear, hidden: true }) as Reply & { applied?: string[] };
    expect(secret).toMatchObject({ ok: true });
    await until(() => zoneOn('gm').length === 1, 'the row of the secret fear');
    await askEffects();
    for (const who of MEMBERS) {
      expect(zoneOn(who)).toEqual([]);
      // The aura itself says whom it waits for.
      expect(JSON.stringify(heard[who]).replaceAll('"onlyIf":"frightened"', '')).not.toMatch(/Quiet Terror|rightened|speedScale/);
    }
    expect(await ask('gm', 'effect.hide', { id: secret.applied![0], hidden: false })).toMatchObject({ ok: true });
    await until(() => MEMBERS.every((who) => zoneOn(who).length === 1), 'the row shown to all');
  });

  it('sends nobody but the DM the row of a fear whose source only the DM knows, and keeps the row of a creature secretly blind and deaf', async () => {
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    const set = (orc: object) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().map((t) => (t.id === 'orc' ? { ...t, ...orc } : t))) } });
    const zones = (who: Who, name: string) => (of(who, 'effects.state').at(-1) as { effects: Array<{ targetTokenId?: string | null; effect: { name: string; source: { kind: string } } }> } | undefined)
      ?.effects.filter((e) => e.effect.source.kind === 'area' && e.effect.name === name && e.targetTokenId === 'orc') ?? [];
    await set({ conditions: ['Frightened'] });
    for (const who of WHO) heard[who] = [];
    const given = (name: string, grants: object) => ask('gm', 'effect.apply', { targets: [{ tokenId: 'warden' }], effect: { name, source: { kind: 'feature', name }, modifiers: [{ kind: 'aura', feet: 600, reach: 'all', grants }] } });
    expect(await given('Leaden Fear', { speed: 0, onlyIf: { condition: 'frightened', ofHolder: true } })).toMatchObject({ ok: true });
    expect(await ask('gm', 'effect.apply', { targets: [{ tokenId: 'orc' }], effect: fear, sourceTokenId: 'warden', hidden: true })).toMatchObject({ ok: true });
    await until(() => zones('gm', 'Leaden Fear').length === 1, 'the row of the fear with a secret source');
    await barrier();
    for (const who of MEMBERS) {
      expect(zones(who, 'Leaden Fear')).toEqual([]);
      expect(JSON.stringify(heard[who])).not.toMatch(/Quiet Terror|speedScale/);
    }
    // Were the row missing, it would say that the orc neither sees nor hears.
    await set({ conditions: ['Blinded', 'Deafened'], hiddenConditions: ['Blinded', 'Deafened'] });
    expect(await given('Snarl', { attackOthersDisadvantage: true, spares: { unaware: true } })).toMatchObject({ ok: true });
    await until(() => WHO.every((who) => zones(who, 'Snarl').length === 1), 'the row sent to all');
  });
});

/**
 * Dispel Magic on a spell the Warden (the GM's NPC sheet) cast on the orc at 9th level: the check's DC is 10 + that level, which
 * no player is told (services/effects.ts levelTold). Alice casts it, then the GM; the total and whether it ended stay known.
 */
describe('the check of Dispel Magic on a spell whose level no player is told', () => {
  const LEVEL_FORMS: Forms = { 'text dc': /DC 19\b/, 'json dc': /"dc":19\b/, 'json level': /"spellLevel":9\b/ };
  const told = {} as Record<Who, string>;
  const answers = {} as Record<'alice' | 'gm', Awaited<ReturnType<typeof ask>> & { check?: { total: number } }>;

  beforeAll(async () => {
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { playersSeeTargetNumbers: false } });
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson({ ...wizard(), spellcasting: { ability: 'intelligence' } }) } });
    await barrier();
    for (const who of WHO) heard[who] = [];
    const from = new Date();
    for (const who of ['alice', 'gm'] as const) {
      const put = await ask('gm', 'effect.apply', { targets: [{ tokenId: 'orc' }], sourceTokenId: 'warden', effect: { ...srdSpellEffect('Barkskin'), spellLevel: 9 } }) as { applied?: string[] };
      const cast = who === 'gm' ? { checkBonus: 0 } : { casterCharacterId: wizardId, slotSpent: true };
      answers[who] = await ask(who, 'effect.dispel', { id: put.applied![0], slotLevel: 3, ...cast }) as (typeof answers)['alice'];
    }
    await barrier();
    await askEffects();
    for (const who of WHO) {
      const agent = request.agent(app);
      expect((await agent.post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
      // After a reload: what this stretch left in the two histories.
      const since = <T extends { createdAt?: string; timestamp?: string }>(rows: T[]) => rows.filter((r) => new Date(r.createdAt ?? r.timestamp ?? 0) >= from);
      const { rolls } = (await agent.get(`/api/campaigns/${campaignId}/dice-rolls?limit=100`).expect(200)).body as { rolls: Array<{ createdAt: string }> };
      const { messages } = (await agent.get(`/api/campaigns/${campaignId}/messages?limit=100`).expect(200)).body as { messages: Array<{ createdAt: string }> };
      expect(since(rolls).length).toBeGreaterThan(0);
      told[who] = JSON.stringify([heard[who], since(rolls), since(messages), who === 'alice' || who === 'gm' ? answers[who] : null]);
    }
  });
  afterAll(() => prisma.activeEffect.deleteMany({ where: { campaignId } }));

  it('tells the GM every form the check below looks for, and the caster the total', () => {
    expect(found(told.gm, LEVEL_FORMS)).toEqual(every(LEVEL_FORMS));
    expect(answers.alice).toMatchObject({ ok: true, check: { total: expect.any(Number) } });
  });

  it.each(MEMBERS)('%s is told neither the DC nor the level', (who) => {
    expect(found(told[who], LEVEL_FORMS)).toEqual([]);
  });
});

describe('Dispel Magic\'s check thrown by hand', () => {
  const answers = {} as Record<9 | 1, unknown>;
  let thrown: { ok: boolean; check?: { dc?: number; total: number } };
  let logged: { expression: string; purpose: string | null };

  beforeAll(async () => {
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { playersSeeTargetNumbers: false } });
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson({ ...wizard(), spellcasting: { ability: 'intelligence' } }) } });
    let id = '';
    for (const spellLevel of [1, 9] as const) {
      const put = await ask('gm', 'effect.apply', { targets: [{ tokenId: 'orc' }], sourceTokenId: 'warden', effect: { ...srdSpellEffect('Barkskin'), spellLevel } }) as { applied?: string[] };
      id = put.applied![0];
      answers[spellLevel] = await ask('alice', 'effect.dispel', { id, slotLevel: 3, casterCharacterId: wizardId, slotSpent: true, ask: true });
    }
    thrown = await ask('alice', 'effect.dispel', { id, slotLevel: 3, casterCharacterId: wizardId, slotSpent: true, typed: { total: 30 } }) as typeof thrown;
    logged = await prisma.diceRoll.findFirstOrThrow({ where: { campaignId, purpose: { startsWith: 'Dispel Magic' } }, orderBy: { rolledAt: 'desc' } });
  });
  afterAll(() => prisma.activeEffect.deleteMany({ where: { campaignId } }));

  it('is asked with the caster\'s dice alone, the same whatever the level', () => {
    expect(answers[9]).toEqual({ ok: true, expression: expect.stringMatching(/^1d20[+-]\d+$/) });
    expect(answers[1]).toEqual(answers[9]);
  });

  it('takes the typed total for the check and tells a player no DC', () => {
    expect(thrown).toMatchObject({ ok: true, check: { total: 30 } });
    expect(thrown.check).not.toHaveProperty('dc');
    expect(logged).toMatchObject({ expression: '30', purpose: expect.stringMatching(/\(typed\)$/) });
  });
});

/**
 * Found before the release (2026-12-19): a roll copy named its creature to a member the map does not send that creature
 * (services/dice.ts), live for a plain stat block's combat roll, in the history for an NPC sheet's too. A roll now names
 * its creature per reader as the combat event names its actor (services/combatEventView.ts). On a lit map with a wall,
 * the orc (a plain stat block) and the Warden (the GM's NPC sheet) stand east of it and attack Alice's wizard west of it,
 * and Bob's fighter, obscured, stands west beside her and attacks her too: Alice and Bob are sent the target, not the
 * orc or the Warden, and Alice is sent Bob's fighter as a shape only. Carl and the spectator are sent no token.
 */
describe('a roll for a creature some member is not sent', () => {
  type Roll = { characterName: string | null; purpose: string | null; label: string | null; combatEventId?: string };
  const UNKNOWN = 'Unknown creature';
  const steps = { orc: '', warden: '', bob: '' };
  /** Each step's creature as each member is told it; null where they are sent none of its rolls. The actor's owner: the GM for the orc and the Warden, Bob for his fighter. */
  const EXPECTED: Record<keyof typeof steps, Record<Who, string | null>> = {
    orc: { gm: 'Orc', alice: UNKNOWN, bob: UNKNOWN, carl: null, spec: null },
    warden: { gm: NPC_NAME, alice: UNKNOWN, bob: UNKNOWN, carl: null, spec: null },
    bob: { gm: 'Brannoc', alice: UNKNOWN, bob: 'Brannoc', carl: null, spec: null },
  };
  const STEPS = Object.keys(steps) as Array<keyof typeof steps>;
  const named = (rolls: Roll[]) => Object.fromEntries(STEPS.map((s) => [s, [...new Set(rolls.filter((r) => r.combatEventId === steps[s]).map((r) => r.characterName))]]));
  const want = (who: Who) => Object.fromEntries(STEPS.map((s) => [s, EXPECTED[s][who] === null ? [] : [EXPECTED[s][who]]]));
  const live = {} as Record<Who, Roll[]>;
  let from = new Date();
  const agentOf = async (who: Who) => {
    const agent = request.agent(app);
    expect((await agent.post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
    return agent;
  };
  const history = async (who: Who) => ((await (await agentOf(who)).get(`/api/campaigns/${campaignId}/dice-rolls?limit=100`).expect(200)).body as { rolls: Roll[] }).rolls;

  beforeAll(async () => {
    const at: Record<string, [number, number]> = { pc: [1, 1], bob: [2, 3], orc: [8, 6], warden: [9, 1], [HIDDEN_TOKEN]: [10, 10] };
    await prisma.map.update({
      where: { id: mapId },
      data: {
        tokens: toJson(tokens().map((t) => (at[t.id] ? { ...t, position: { x: at[t.id][0], y: at[t.id][1] }, ...(t.id === 'bob' && { obscured: true }) } : t))),
        lightingEnabled: true, globalIllumination: true, wallSegments: toJson([{ id: 'wall', x1: 300, y1: 0, x2: 300, y2: 600, type: 'wall' }]),
      },
    });
    await prisma.campaign.update({ where: { id: campaignId }, data: { playersSeeTargetNumbers: false, automation: { effects: 'suggest', attackDamage: 'suggest' } } });
    await barrier();
    from = new Date();
    for (const who of WHO) heard[who] = [];
    for (const [step, by] of [['orc', 'gm'], ['warden', 'gm'], ['bob', 'bob']] as const) {
      const asked = await ask(by, 'combat.request', attack(step, 'pc', 110));
      expect({ step, asked }).toMatchObject({ step, asked: { ok: true } });
      steps[step] = asked.eventId!;
      await until(() => of('gm', 'dice.rolled').some((p) => (p as Roll).combatEventId === steps[step]), `${step}'s attack roll`);
    }
    await barrier();
    for (const who of WHO) live[who] = heard[who].filter(([e]) => e === 'dice.rolled' || e === 'dice.rolled.secret').map(([, p]) => p as Roll);
  });

  it.each(WHO)('live: %s reads each creature only where the map sends it to them', (who) => {
    expect(named(live[who])).toEqual(want(who));
  });

  it.each(WHO)('in the dice history: %s reads the same names', async (who) => {
    expect(named(await history(who))).toEqual(want(who));
  });

  it.each(WHO)('after a rejoin: %s reads the same names', async (who) => {
    sockets[who].disconnect();
    await join(who);
    expect(named(await history(who))).toEqual(want(who));
  });

  it.each(WHO)('in the AI summary: %s is told no name the history keeps from them', async (who) => {
    const log = await visibleLog(campaignId, ids[who], who === 'gm', from, new Date());
    const kept = who === 'gm' ? [] : ['Orc', NPC_NAME, 'Warden', 'Brannoc'].filter((name) => !STEPS.some((s) => EXPECTED[s][who] === name));
    expect(kept.filter((name) => log.includes(`${name} rolled`) || log.includes(`(${name}`))).toEqual([]);
    // To the GM the summary names an NPC sheet's roll by the sheet, as the history does.
    if (who === 'gm') for (const name of ['Orc', NPC_NAME, 'Brannoc']) expect(log).toContain(`${name} rolled`);
  });

  it.each(MEMBERS)('in the export: %s may not download it (the GM\'s holds no roll)', async (who) => {
    expect((await (await agentOf(who)).get(`/api/campaigns/${campaignId}/export`)).status).toBe(403);
  });
});

/**
 * A die the GM's NPC sheet gives (character.die.grant) says who it is from on the sheet that holds it: the giver's name only
 * where every member may read the giver's sheet, else nobody's, whoever reads the recipient's now.
 */
describe('a die given by a creature whose sheet the players do not read', () => {
  const feature = (max: number) => ({ name: 'Bardic Inspiration', description: '', uses: { max, used: 0, recharge: 'long' }, grant: { die: 8 } });
  const setData = async (id: string, change: Record<string, unknown>) => {
    const { data } = await prisma.character.findUniqueOrThrow({ where: { id } });
    await prisma.character.update({ where: { id }, data: { data: toJson({ ...(data as Record<string, unknown>), ...change }) } });
  };
  const given = async (wardenShown: boolean, recipientId = wizardId) => {
    await prisma.map.update({ where: { id: mapId }, data: { lightingEnabled: false, wallSegments: toJson([]), tokens: toJson(tokens().map((t) => (t.id === 'warden' ? { ...t, visible: wardenShown } : t))) } });
    await setData(npcId, { featuresAndTraits: [feature(3)] });
    await setData(recipientId, { grantedDice: undefined });
    await barrier();
    for (const who of WHO) heard[who] = [];
    expect(await ask('gm', 'character.die.grant', { fromCharacterId: npcId, featureIndex: 0, featureName: 'Bardic Inspiration', toCharacterId: recipientId })).toMatchObject({ ok: true });
    await barrier();
    const stored = (await prisma.character.findUniqueOrThrow({ where: { id: recipientId } })).data as { grantedDice: unknown[] };
    return stored.grantedDice;
  };
  let before: { map: unknown; npc: unknown; wizard: unknown };
  beforeAll(async () => {
    const data = async (id: string) => (await prisma.character.findUniqueOrThrow({ where: { id } })).data;
    before = { map: await prisma.map.findUniqueOrThrow({ where: { id: mapId }, select: { lightingEnabled: true, wallSegments: true, tokens: true } }), npc: await data(npcId), wizard: await data(wizardId) };
  });
  afterAll(async () => {
    await prisma.map.update({ where: { id: mapId }, data: before.map as object });
    await prisma.character.update({ where: { id: npcId }, data: { data: toJson(before.npc) } });
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson(before.wizard) } });
  });

  it('keeps no name on a sheet no member reads, which the GM may share later', async () => {
    const hidden = (await prisma.character.findUniqueOrThrow({ where: { id: hiddenSheetId } })).data;
    expect(await given(false, hiddenSheetId)).toEqual([{ die: 8, from: 'Unknown creature', featureName: 'Bardic Inspiration' }]);
    await prisma.character.update({ where: { id: hiddenSheetId }, data: { data: toJson(hidden) } });
  });

  it.each([true, false])('with its token shown: %s, it is from nobody', async (shown) => {
    const from = 'Unknown creature';
    expect(await given(shown)).toEqual([{ die: 8, from, featureName: 'Bardic Inspiration' }]);
    for (const who of MEMBERS) {
      expect(JSON.stringify(heard[who])).not.toContain(NPC_NAME);
      const agent = request.agent(app);
      expect((await agent.post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
      const read = await agent.get(`/api/characters/${wizardId}`);
      expect(JSON.stringify(read.body)).not.toContain(NPC_NAME);
      if (who === 'alice') expect(JSON.stringify(read.body)).toContain(`"from":"${from}"`);
    }
  });
});

/**
 * What a GM does from an NPC's sheet, in rolls that say whose they are in a nested field alone or by name alone
 * (services/dice.ts), and in the chat (services/chat.ts), for the Warden, whom every player is sent, and for the creature
 * behind the hidden token, whom none is.
 */
describe('what an NPC\'s sheet rolls and says', () => {
  const FEATURE = `Quorble ${runId}`;
  const SPELL = `Vexing Gust ${runId}`;
  const FORMS: Forms = { npcName: /Orvane|Thistle/, hidden: new RegExp(HIDDEN_NAME), hiddenSheet: new RegExp(HIDDEN_SHEET_NAME), feature: new RegExp(FEATURE) };
  const features = {
    foretoldRolls: [17], grantedDice: [{ die: 6, from: 'Lia', featureName: FEATURE }],
    featuresAndTraits: [
      { name: FEATURE, description: '', uses: { max: 9, used: 0, recharge: 'long' }, reroll: { type: 'extraD20', on: ['check'] } },
      ...(['reroll', 'set20'] as const).map((act) => ({ name: FEATURE, description: '', uses: { max: 9, used: 0, recharge: 'long' }, die: { do: act, on: ['check'], whose: 'own' } })),
    ],
  };
  const kinds = (characterId: string): object[] => [
    {}, { characterId }, { foretold: { characterId, value: 17 } }, { extraD20: { characterId, featureIndex: 0, featureName: FEATURE } },
    { dieAction: { characterId, featureIndex: 1, featureName: FEATURE } }, { dieAction: { characterId, featureIndex: 2, featureName: FEATURE } },
    { grantedDie: { characterId, index: 0, die: 6, from: 'Lia', featureName: FEATURE } },
  ];
  const made4 = { shown: [] as string[], hidden: [] as string[], shownLine: '', hiddenLine: '' };
  const got = {} as Record<Who, Array<[string, unknown]>>;
  let from = new Date();
  const stored = async (who: Who) => {
    const agent = request.agent(app);
    expect((await agent.post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
    const rolls = (await agent.get(`/api/campaigns/${campaignId}/dice-rolls?limit=100`).expect(200)).body as { rolls: Array<{ id: string }> };
    const lines = (await agent.get(`/api/campaigns/${campaignId}/messages?limit=100`).expect(200)).body as { messages: Array<{ id: string }> };
    const mine = new Set([...made4.shown, ...made4.hidden, made4.shownLine, made4.hiddenLine]);
    return [...rolls.rolls, ...lines.messages].filter((r) => mine.has(r.id));
  };

  beforeAll(async () => {
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()), lightingEnabled: false, wallSegments: toJson([]) } });
    for (const [id, name] of [[npcId, NPC_NAME], [hiddenSheetId, HIDDEN_SHEET_NAME]]) await prisma.character.update({ where: { id }, data: { data: toJson(sheet(name, features)) } });
    await barrier();
    from = new Date();
    for (const who of WHO) heard[who] = [];
    for (const [key, id, name] of [['shown', npcId, NPC_NAME], ['hidden', hiddenSheetId, HIDDEN_SHEET_NAME]] as const) {
      for (const fields of kinds(id)) {
        const roll = await ask('gm', 'dice.roll', { expression: '1d20', kind: 'check', characterName: name, purpose: `${name} Athletics`, label: name, ...fields });
        expect(roll).toMatchObject({ ok: true });
        made4[key].push(roll.id!);
      }
      const line = await ask('gm', 'chat.message', { content: `casts ${SPELL}`, type: 'PLAYER', sheet: { characterId: id } });
      expect(line).toMatchObject({ ok: true });
      made4[`${key}Line`] = line.id!;
    }
    await barrier();
    for (const who of WHO) got[who] = [...heard[who]];
  });
  afterAll(async () => {
    for (const [id, name] of [[npcId, NPC_NAME], [hiddenSheetId, HIDDEN_SHEET_NAME]]) await prisma.character.update({ where: { id }, data: { data: toJson(sheet(name)) } });
  });

  it('reaches the GM whole, live and in the histories', async () => {
    const rows = await stored('gm');
    expect(rows).toHaveLength(16);
    for (const text of [JSON.stringify(got.gm), JSON.stringify(rows)]) {
      expect(found(text, FORMS)).toEqual(expect.arrayContaining(['npcName', 'hiddenSheet', 'feature']));
      for (const name of [NPC_NAME, HIDDEN_SHEET_NAME]) expect(text).toContain(`${name} casts ${SPELL}`);
    }
  });

  it.each(MEMBERS)('%s is told what the Warden does under its token\'s name, and nothing of the hidden creature', async (who) => {
    const rows = await stored(who);
    expect(rows.map((r) => r.id).sort()).toEqual([...made4.shown, made4.shownLine].sort());
    for (const text of [JSON.stringify(got[who]), JSON.stringify(rows), await visibleLog(campaignId, ids[who], false, from, new Date())]) {
      expect(found(text, FORMS)).toEqual([]);
      expect(text).toContain(`Warden casts ${SPELL}`);
      expect(text.split(SPELL)).toHaveLength(2);
      for (const id of made4.hidden) expect(text).not.toContain(id);
    }
  });

  describe('the name that heads a sheet\'s line in the log', () => {
    const live = (who: Who) => got[who].flatMap(([e, p]) => (e === 'chat.message' ? [(p as { sheetName?: string }).sheetName] : []));
    const kept = async (who: Who) => (await stored(who)).flatMap((r) => ('content' in r ? [(r as { metadata?: unknown }).metadata] : []));

    it('is the sheet\'s own to the GM, live and in the history', async () => {
      expect(live('gm')).toEqual([NPC_NAME, HIDDEN_SHEET_NAME]);
      expect(await kept('gm')).toEqual(expect.arrayContaining([{ sheetName: NPC_NAME }, { sheetName: HIDDEN_SHEET_NAME, secret: true }]));
      // The hidden creature's line says it is for the GMs alone, so it stands in the log as secret as it is.
      expect(got.gm.flatMap(([e, p]) => (e === 'chat.message' ? [(p as { secret?: boolean }).secret] : []))).toEqual([undefined, true]);
    });

    it.each(MEMBERS)('is to %s the name its line starts with, and nothing else is kept with it', async (who) => {
      expect(live(who)).toEqual(['Warden']);
      expect(got[who].filter(([e, p]) => e === 'chat.message' && 'secret' in (p as object))).toEqual([]);
      expect(await kept(who)).toEqual([{ sheetName: 'Warden' }]);
    });

    it('is, to a member who was not told the line then, the name the open line has', () => {
      const metadata = { gmContent: `${NPC_NAME} casts x`, gmName: NPC_NAME, told: { a: 'Warden casts x' }, toldNames: { a: 'Warden' }, sentTo: ['a'], sheetName: 'Unknown creature' };
      expect(gmLineFor({ content: 'Unknown creature casts x', metadata }, false, 'b')).toEqual({ content: 'Unknown creature casts x', metadata: { sheetName: 'Unknown creature' } });
    });
  });
});

/**
 * `character.hitdice.spend` with `heal` files its roll as `dice.roll` files the sheet's: only the GM's from a sheet not every
 * member reads is secret; a player's, from their own companion, is the table's, named to who may read the sheet.
 */
describe('a Hit Die spent from a sheet not every member reads', () => {
  type Roll = { characterName: string | null; purpose: string | null; secret: boolean };
  const COMPANION = `Fennick ${runId}`;
  const hitDice = [{ class: 'Wizard', die: 'd6', maximum: 3, remaining: 3 }];
  let companionId: string;
  const got = { bob: {} as Record<Who, Array<[string, unknown]>>, gm: {} as Record<Who, Array<[string, unknown]>> };
  const rolled = (list: Array<[string, unknown]>) => list.filter(([e, p]) => e.startsWith('dice.rolled') && (p as Roll).purpose?.startsWith('Spend a Hit Die')).map(([, p]) => p as Roll);

  beforeAll(async () => {
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()), lightingEnabled: false, wallSegments: toJson([]) } });
    companionId = (await prisma.character.create({ data: { userId: ids.bob, campaignId, name: COMPANION, npc: true, gameSystem: 'FIFTH_EDITION', data: toJson(sheet(COMPANION, { hitDice })) } })).id;
    await prisma.character.update({ where: { id: npcId }, data: { data: toJson(sheet(NPC_NAME, { hitDice })) } });
    for (const [by, characterId] of [['bob', companionId], ['gm', companionId], ['gm', npcId]] as const) {
      await barrier();
      for (const who of WHO) heard[who] = [];
      expect(await ask(by, 'character.hitdice.spend', { characterId, index: 0, heal: true })).toEqual({ ok: true });
      await barrier();
      if (characterId === companionId) for (const who of WHO) got[by][who] = [...heard[who]];
      else for (const who of WHO) got.gm[who].push(...heard[who]);
    }
  });
  afterAll(async () => {
    await prisma.character.delete({ where: { id: companionId } });
    await prisma.character.update({ where: { id: npcId }, data: { data: toJson(sheet(NPC_NAME)) } });
  });

  it.each(WHO)('a player\'s from their companion: %s reads the roll, named only where the sheet is theirs to read', (who) => {
    const name = who === 'gm' || who === 'bob' ? COMPANION : 'Unknown creature';
    expect(rolled(got.bob[who])).toMatchObject([{ characterName: name, secret: false }]);
    if (name !== COMPANION) expect(JSON.stringify(got.bob[who])).not.toContain(COMPANION);
  });

  it.each(MEMBERS)('the GM\'s from that companion and from an NPC\'s sheet: %s is told neither roll', (who) => {
    expect(rolled(got.gm.gm)).toMatchObject([{ secret: true }, { secret: true }]);
    expect(rolled(got.gm[who])).toEqual([]);
  });
});

describe('experience points awarded to several sheets at once', () => {
  const got = {} as Record<Who, Array<[string, unknown]>>;
  const refused = {} as Record<Member, { status: number; body: unknown }[]>;
  let answer: { awarded: Array<{ characterId: string }>; skipped: Array<{ characterId: string }> };
  const url = (route: string) => `/api/campaigns/${campaignId}/xp/${route}`;

  beforeAll(async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { advancement: 'xp' } });
    const agents = {} as Record<Who, ReturnType<typeof request.agent>>;
    for (const who of WHO) {
      agents[who] = request.agent(app);
      expect((await agents[who].post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
    }
    await barrier();
    for (const who of WHO) heard[who] = [];
    const body = { requestId: `sweep-${runId}`, characterIds: [wizardId, npcId], pointsEach: 450 };
    const res = await agents.gm.post(url('award')).send(body);
    expect(res.status).toBe(200);
    answer = res.body;
    for (const who of MEMBERS) {
      refused[who] = [
        await agents[who].post(url('preview')).send({ tokenIds: ['orc'] }),
        await agents[who].post(url('award')).send(body),
      ];
    }
    await barrier();
    for (const who of WHO) got[who] = [...heard[who]];
  });
  afterAll(async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { advancement: 'milestone' } });
  });

  it('awards the PC, skips the NPC sheet and tells the GM, so the absences below are meaningful', () => {
    expect(answer.awarded.map((a) => a.characterId)).toEqual([wizardId]);
    expect(answer.skipped.map((a) => a.characterId)).toEqual([npcId]);
    expect(got.gm.map(([e]) => e)).toContain('character.updated');
  });

  it.each(MEMBERS)('%s is refused both routes and hears nothing of the NPC sheet or a creature', (who) => {
    expect(refused[who].map((r) => r.status)).toEqual([403, 403]);
    const all = JSON.stringify([got[who], refused[who].map((r) => r.body)]);
    expect(all).not.toContain(npcId);
    expect(all).not.toContain(NPC_NAME);
    expect(all).not.toMatch(/"statBlock"|"challengeRating"/);
    // A PC sheet is every member's to read (services/sheetHp.ts); nothing else is sent.
    for (const [event, payload] of got[who].filter(([e]) => e === 'character.updated')) {
      expect({ event, id: (payload as { characterId: string }).characterId }).toEqual({ event, id: wizardId });
    }
  });
});

/**
 * A day of travel (services/travelDay.ts) of Alice's wizard, an NPC sheet and a hidden creature's, every save failed: a save
 * is its player's and the DM's, the food count its owner's and the DM's, a DC nobody else's, the DM's own (17) included.
 */
describe('a day of travel, a hidden creature among the travellers', () => {
  const live = {} as Record<Who, Array<[string, unknown]>>;
  const refused = {} as Record<Member, { status: number; body: unknown }[]>;
  const answers: Array<{ status: number; body: Record<string, unknown> }> = [];
  const before = new Map<string, Prisma.JsonValue>();
  let automation: Prisma.JsonValue;
  const DAY_DCS: Forms = { 'json dc': /"dc":(11|15|17)\b/, 'label DC': /DC (11|15|17)\b/ };
  const FOOD = /daysWithoutFood|needsExhaustion|lastTravelDay/;
  const isSave = ([e, p]: [string, unknown]) => e.startsWith('dice.rolled') && (p as { kind?: string }).kind === 'save';

  beforeAll(async () => {
    const travellers = [wizardId, npcId, hiddenSheetId];
    automation = (await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId } })).automation;
    await prisma.campaign.update({ where: { id: campaignId }, data: { playersSeeTargetNumbers: false, automation: { effects: 'auto', attackDamage: 'suggest' } } });
    for (const id of travellers) before.set(id, (await prisma.character.findUniqueOrThrow({ where: { id } })).data);
    const agents = {} as Record<Who, ReturnType<typeof request.agent>>;
    for (const who of WHO) {
      agents[who] = request.agent(app);
      expect((await agents[who].post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
    }
    await barrier();
    for (const who of WHO) heard[who] = [];
    const url = (route: string) => `/api/campaigns/${campaignId}/travel/${route}`;
    const day = { characterIds: travellers, pace: 'normal', hours: 9, perCharacter: { pounds: 0.5, gallons: 0.5 }, check: { purpose: 'navigate', dc: 17 } };
    answers.push(await agents.gm.post(url('preview')).send(day));
    const random = jest.spyOn(Math, 'random').mockReturnValue(0);
    try { answers.push(await agents.gm.post(url('apply')).send({ ...day, dayId: `day-${runId}`, announce: true })); } finally { random.mockRestore(); }
    for (const who of MEMBERS) {
      refused[who] = [];
      for (const route of ['preview', 'apply', 'confirm']) refused[who].push(await agents[who].post(url(route)).send({ ...day, dayId: `day-${runId}` }));
    }
    await barrier();
    for (const who of WHO) live[who] = [...heard[who]];
  });
  afterAll(async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: toJson(automation) } });
    for (const [id, data] of before) await prisma.character.update({ where: { id }, data: { data: toJson(data) } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()) } });
  });

  it('reaches the GM whole, so its absence below is meaningful', () => {
    expect(answers.map((r) => r.status)).toEqual([200, 200]);
    expect((answers[1].body.characters as Array<{ status: string }>).map((c) => c.status)).toEqual(['applied', 'applied', 'applied']);
    expect(answers[1].body.check).toMatchObject({ request: { dc: 17 } });
    expect(live.gm.filter(isSave)).toHaveLength(6);
    const text = JSON.stringify(live.gm);
    expect(text).toMatch(FOOD);
    expect(text).toMatch(/DC 11\b/);
    expect(text).toContain(HIDDEN_SHEET_NAME);
  });

  it.each(MEMBERS)('%s is refused every route, and hears of their own saves and food alone, and of no DC', (who) => {
    expect(refused[who].map((r) => r.status)).toEqual([403, 403, 403]);
    const text = JSON.stringify([live[who], refused[who].map((r) => r.body)]);
    expect(found(text, DAY_DCS)).toEqual([]);
    expect(found(text, HIDDEN_FORMS)).toEqual([]);
    expect(text).not.toContain(npcId);
    expect(text).not.toContain(NPC_NAME);
    expect(live[who].filter(isSave).map(([, p]) => (p as { characterName: string }).characterName)).toEqual(who === 'alice' ? ['Aldra', 'Aldra'] : []);
    if (who !== 'alice') expect(text).not.toMatch(FOOD);
    // The wizard's sheet, which every member reads, the tokens' badges, and the miles.
    expect([...new Set(live[who].map(([e]) => e))].filter((e) => !['character.updated', 'map.changed', 'initiative.state', 'dice.rolled', 'dice.rolled.secret', 'chat.system'].includes(e))).toEqual([]);
    expect(live[who].filter(([e]) => e === 'chat.system').map(([, p]) => (p as { content: string }).content)).toEqual(['The group travels 27 miles at a normal pace.']);
  });
});

/** That a companion is dying or was hit is told to nobody who may not read its sheet: its saves stay with their roller and the GM, unlike a Hit Die its player chooses to spend. */
describe('a death save and a concentration save rolled from a player\'s companion', () => {
  type Roll = { characterName: string | null; purpose: string | null; label: string | null; secret: boolean };
  const COMPANION = `Wickham ${runId}`;
  const down = () => toJson(sheet(COMPANION, { hp: { maximum: 300, current: 0, temporary: 0 }, concentration: { spell: 'Bless', pendingSaves: [{ dc: 17, damage: 34 }] } }));
  const SAVES = [['deathSave.roll', 'Death Saving Throw', {}], ['concentration.roll', 'Constitution Save (Concentration)', {}], ['deathSave.roll', 'Death Saving Throw (typed, natural 1)', { result: 1 }]] as const;
  const got = { bob: {} as Record<Who, Roll[]>, gm: {} as Record<Who, Roll[]> };
  const text = {} as Record<Who, string>;
  const rolls = (list: Array<[string, unknown]>) => list.filter(([e, p]) => e.startsWith('dice.rolled') && SAVES.some(([, purpose]) => (p as Roll).purpose === purpose)).map(([, p]) => p as Roll);
  let companionId: string;
  let fight: ReturnType<typeof getState>;

  beforeAll(async () => {
    // Outside a fight every death save counts.
    fight = getState(campaignId);
    clearState(campaignId);
    companionId = (await prisma.character.create({ data: { userId: ids.bob, campaignId, name: COMPANION, npc: true, gameSystem: 'FIFTH_EDITION', data: down() } })).id;
    for (const by of ['bob', 'gm'] as const) {
      await barrier();
      for (const who of WHO) heard[who] = [];
      for (const [event, purpose, byHand] of SAVES) {
        await prisma.character.update({ where: { id: companionId }, data: { data: down() } });
        sockets[by].emit(event, { characterId: companionId, ...byHand });
        await until(() => rolls(heard.gm).some((r) => r.purpose === purpose), `${by}'s ${purpose}`);
      }
      await barrier();
      for (const who of WHO) got[by][who] = rolls(heard[who]);
      if (by === 'bob') for (const who of WHO) text[who] = JSON.stringify(heard[who].filter(([e]) => e.startsWith('dice.')));
    }
  });
  afterAll(async () => {
    await prisma.character.delete({ where: { id: companionId } });
    setState(campaignId, fight);
  });

  it.each(['gm', 'bob'] as const)('its player\'s own: %s reads the rolls, the one typed too', (who) => {
    expect(got.bob[who]).toMatchObject([
      { characterName: COMPANION, label: 'Death Save', secret: true },
      { characterName: COMPANION, label: 'Concentration · DC 17', secret: true },
      { characterName: COMPANION, label: 'Death Save', secret: true },
    ]);
  });

  it.each(WHO.filter((who) => who !== 'gm' && who !== 'bob'))('its player\'s own: %s is told neither roll', (who) => {
    expect(got.bob[who]).toEqual([]);
    expect(text[who]).not.toContain(COMPANION);
  });

  it.each(MEMBERS)('the GM\'s from that companion: %s is told neither roll', (who) => {
    expect(got.gm.gm).toMatchObject([{ secret: true }, { label: 'Concentration · DC 17', secret: true }, { label: 'Death Save', secret: true }]);
    expect(got.gm[who]).toEqual([]);
  });
});

/** The Song of Rest die says whose it is only where every member reads that bard's sheet; live and in the histories after a reload. */
describe('a Song of Rest die from a bard not every member reads', () => {
  type Roll = { purpose: string | null; label: string | null };
  const BARD = `Ysolde ${runId}`;
  const hitDice = [{ class: 'Wizard', die: 'd6', maximum: 3, remaining: 3 }];
  const singer = (name: string) => toJson(sheet(name, { classes: [{ name: 'Bard', level: 3 }], featuresAndTraits: [{ name: 'Song of Rest', description: '' }] }));
  const got = {} as Record<Who, Array<[string, unknown]>>;
  const reloaded = {} as Record<Who, string>;
  const songs = (list: Array<[string, unknown]>) => list.filter(([e, p]) => e.startsWith('dice.rolled') && (p as Roll).label === 'Song of Rest').map(([, p]) => p as Roll);
  let companionId: string;

  beforeAll(async () => {
    companionId = (await prisma.character.create({ data: { userId: ids.bob, campaignId, name: BARD, npc: true, gameSystem: 'FIFTH_EDITION', data: toJson(sheet(BARD)) } })).id;
    await prisma.campaignMembership.updateMany({ where: { campaignId, userId: ids.bob }, data: { characterIds: [bobPcId, companionId] } });
    await barrier();
    for (const who of WHO) heard[who] = [];
    const from = new Date();
    // The GM's NPC bard sings for Alice's character, then Bob's companion for Bob's.
    const spends = [
      { by: 'alice', characterId: wizardId, spender: { ...wizard(), hitDice }, bardId: npcId, bard: NPC_NAME },
      { by: 'bob', characterId: bobPcId, spender: sheet('Brannoc', { hitDice }), bardId: companionId, bard: BARD },
    ] as const;
    for (const { by, characterId, spender, bardId, bard } of spends) {
      await prisma.character.update({ where: { id: npcId }, data: { data: toJson(sheet(NPC_NAME)) } });
      await prisma.character.update({ where: { id: bardId }, data: { data: singer(bard) } });
      await prisma.character.update({ where: { id: characterId }, data: { data: toJson(spender) } });
      expect(await ask(by, 'character.hitdice.spend', { characterId, index: 0, heal: true })).toEqual({ ok: true });
    }
    await barrier();
    for (const who of WHO) got[who] = [...heard[who]];
    for (const who of WHO) {
      const agent = request.agent(app);
      expect((await agent.post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
      const history = (await agent.get(`/api/campaigns/${campaignId}/dice-rolls?limit=100`).expect(200)).body as { rolls: Roll[] };
      const chat = (await agent.get(`/api/campaigns/${campaignId}/messages?limit=100`).expect(200)).body as unknown;
      reloaded[who] = JSON.stringify([history.rolls.filter((r) => r.label === 'Song of Rest'), chat, await visibleLog(campaignId, ids[who], who === 'gm', from, new Date())]);
    }
  });
  afterAll(async () => {
    await prisma.campaignMembership.updateMany({ where: { campaignId, userId: ids.bob }, data: { characterIds: [bobPcId] } });
    await prisma.character.delete({ where: { id: companionId } });
    for (const [id, data] of [[npcId, sheet(NPC_NAME)], [wizardId, wizard()], [bobPcId, sheet('Brannoc')]] as const) {
      await prisma.character.update({ where: { id }, data: { data: toJson(data) } });
    }
  });

  it.each(WHO)('%s reads both dice as "Song of Rest" alone, live and after a reload', (who) => {
    expect(songs(got[who])).toMatchObject([{ purpose: 'Song of Rest' }, { purpose: 'Song of Rest' }]);
    expect(reloaded[who]).toContain('"purpose":"Song of Rest"');
    expect(reloaded[who]).not.toContain('Song of Rest (');
    if (who === 'gm') return;
    expect(JSON.stringify(songs(got[who])) + reloaded[who]).not.toMatch(/Orvane|Thistle/);
    if (who !== 'bob') expect(JSON.stringify(got[who]) + reloaded[who]).not.toContain(BARD);
  });
});

/**
 * The fight a roll was made in (services/rollFight.ts): on a hidden creature's turn, and on one whose name is kept, a member
 * reads the round, the turn as the turn order names it, and the token that rolled only where the roll itself names it.
 */
describe('the round and turn a roll carries', () => {
  type Roll = { id: string; characterName: string | null; fight?: { round: number; turn: { tokenId: string; name: string; realName?: string } | null; tokenId?: string } };
  const KEPT_NAME = `Vashti ${runId}`;
  const made3 = { hiddenTurn: '', maskedTurn: '', maskedRoller: '' };
  const live = {} as Record<Who, Roll[]>;
  let before: ReturnType<typeof getState>;
  const rollIds = () => Object.values(made3);

  beforeAll(async () => {
    before = getState(campaignId);
    await prisma.map.update({
      where: { id: mapId },
      data: { tokens: toJson(tokens().map((t) => (t.id === 'orc' ? { ...t, name: KEPT_NAME, nameHidden: true } : t))), lightingEnabled: false, wallSegments: toJson([]) },
    });
    await barrier();
    for (const who of WHO) heard[who] = [];
    const place = (tokenId: string) => ({ ...getState(campaignId).combatants[0], tokenId, mapId, name: tokenId, characterId: null });
    const turnOf = (tokenId: string) => setState(campaignId, { ...getState(campaignId), active: true, round: 4, currentTokenId: tokenId, combatants: ['pc', 'orc', HIDDEN_TOKEN].map(place) });
    const roll = async (who: Who, data: object) => {
      const made = (await sockets[who].timeout(10000).emitWithAck('dice.roll', { expression: '1d20', kind: 'check', ...data })) as { ok: boolean; id: string };
      expect(made).toMatchObject({ ok: true });
      return made.id;
    };
    turnOf(HIDDEN_TOKEN);
    made3.hiddenTurn = await roll('alice', { purpose: 'Athletics', characterName: 'Aldra', tokenId: 'pc', mapId });
    turnOf('orc');
    made3.maskedTurn = await roll('alice', { purpose: 'Athletics', characterName: 'Aldra', tokenId: 'pc', mapId });
    made3.maskedRoller = await roll('gm', { purpose: 'Stealth', characterName: KEPT_NAME, tokenId: 'orc', mapId });
    await barrier();
    for (const who of WHO) live[who] = heard[who].filter(([e]) => e === 'dice.rolled').map(([, p]) => p as Roll).filter((r) => rollIds().includes(r.id));
    // Shown to the table afterwards: the history says what was said then.
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().map((t) => ({ ...t, visible: true }))) } });
  });
  afterAll(async () => {
    setState(campaignId, before);
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()) } });
  });

  const read = async (who: Who) => {
    const agent = request.agent(app);
    expect((await agent.post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
    return ((await agent.get(`/api/campaigns/${campaignId}/dice-rolls?limit=100`).expect(200)).body as { rolls: Roll[] }).rolls.filter((r) => rollIds().includes(r.id));
  };
  const fights = (rolls: Roll[]) => Object.fromEntries(Object.entries(made3).map(([step, id]) => [step, rolls.find((r) => r.id === id)?.fight]));

  it('tells the GM all of it, live and in the history, so its absence below is meaningful', async () => {
    const turn = { tokenId: 'orc', name: 'Unknown creature', realName: KEPT_NAME };
    const all = {
      hiddenTurn: { round: 4, turn: { tokenId: HIDDEN_TOKEN, name: 'Unknown creature', realName: HIDDEN_NAME }, tokenId: 'pc' },
      maskedTurn: { round: 4, turn, tokenId: 'pc' }, maskedRoller: { round: 4, turn, tokenId: 'orc' },
    };
    expect(fights(live.gm)).toEqual(all);
    expect(fights(await read('gm'))).toEqual(all);
  });

  it.each(MEMBERS)('%s reads the round, no hidden turn, no kept name and no token of an unknown roller', async (who) => {
    const turn = { tokenId: 'orc', name: 'Unknown creature' };
    const history = await read(who);
    for (const rolls of [live[who], history]) {
      expect(fights(rolls)).toEqual({ hiddenTurn: { round: 4, turn: null, tokenId: 'pc' }, maskedTurn: { round: 4, turn, tokenId: 'pc' }, maskedRoller: { round: 4, turn } });
      const text = JSON.stringify(rolls);
      for (const kept of [KEPT_NAME, HIDDEN_NAME, HIDDEN_TOKEN, 'realName', 'toldTurn', 'toldToken']) expect(text).not.toContain(kept);
    }
    expect(outsideAllowlist(heard[who].filter(([e]) => e === 'dice.rolled'), ALLOWED(false)[who as Member])).toEqual([]);
  });
});

/**
 * Alice's character and the Warden (an NPC sheet) stand on the map with their names hidden, the Warden's bar on. Through a
 * fight, effects, a check, a death save and a reload, no payload another member is sent holds a hidden name's token
 * together with the id or the name of the sheet behind it (utils/tokenMask.ts tokenSentTo, services/sheetHp.ts `named`);
 * the hit points they were shown on it before are on the token. Alice, who controls hers, keeps the link.
 */
describe('a character\'s token whose name is hidden, and an NPC sheet\'s beside it', () => {
  type Heard = Array<[string, unknown]>;
  type SentToken = { id: string; name: string; characterId: string | null; hp?: { current: number; max: number } | null; showHpBar?: boolean; down?: boolean };
  type Effects = { effects: Array<{ targetTokenId?: string; targetCharacterId?: string; sourceTokenId?: string; sourceCharacterId?: string; effect: { name: string } }> };
  const OTHERS = ['bob', 'carl', 'spec'] as const;
  const all = {} as Record<Who, Heard>;
  const rest = {} as Record<Who, { map: SentToken[]; log: string }>;
  const hits = {} as Record<Who, { shown: SentToken | undefined; kept: SentToken | undefined; down: SentToken | undefined }>;
  const quietHit = {} as Record<Who, string[]>;
  const handedOver = {} as Record<Who, Heard>;
  const tokenChange = {} as Record<Who, Heard>;
  const gone = {} as Record<Who, Heard>;
  const fights: string[] = [];
  let order: ReturnType<typeof getState>;
  let earlier = new Set<string>();
  let from = new Date();
  const PC = () => [wizardId, '"Aldra"'];
  const NPC = () => [npcId, NPC_NAME];
  const place = (bar: boolean, controlledBy: string | null = ids.alice) => prisma.map.update({ where: { id: mapId }, data: {
    lightingEnabled: false, wallSegments: toJson([]),
    tokens: toJson(tokens().map((t) => (t.id === 'pc' ? { ...t, nameHidden: true, controlledBy } : t.id === 'warden' ? { ...t, nameHidden: true, showHpBar: bar } : t.id === 'orc' ? { ...t, characterId: null, showHpBar: true } : t))),
  } });
  const sentMaps = (who: Who) => of(who, 'map.changed').map((p) => (p as { mapData: { tokens: SentToken[] } }).mapData.tokens);
  const lastToken = (who: Who, id: string) => sentMaps(who).at(-1)?.find((t) => t.id === id);
  const hurt = async (characterId: string, delta: number) => { expect(await ask('gm', 'character.hp.update', { characterId, delta })).toMatchObject({ ok: true }); await barrier(); };
  /** The events of a list that hold this token and one of the words that say whose it is. */
  const linked = (list: Heard, tokenId: string, words: string[]) =>
    [...new Set(list.filter(([, p]) => { const text = JSON.stringify(p) ?? ''; return text.includes(`"${tokenId}"`) && words.some((w) => text.includes(w)); }).map(([e]) => e))];

  beforeAll(async () => {
    order = structuredClone(getState(campaignId));
    earlier = new Set((await prisma.combatEvent.findMany({ where: { campaignId }, select: { id: true } })).map((e) => e.id));
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson(wizard()) } });
    await prisma.character.update({ where: { id: npcId }, data: { data: toJson(sheet(NPC_NAME)) } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { playersSeeTargetNumbers: false, automation: { effects: 'auto', attackDamage: 'suggest' } } });
    await place(true);
    // The turn of a creature stands on every public roll: the orc's here.
    const entry = (tokenId: string, characterId: string | null) => ({ ...getState(campaignId).combatants[0], tokenId, mapId, name: tokenId, characterId });
    setState(campaignId, { ...getState(campaignId), active: true, round: 6, currentTokenId: 'orc', combatants: [entry('orc', null), entry('pc', wizardId), entry('warden', npcId), entry('bob', bobPcId)] });
    await barrier();
    from = new Date();
    for (const who of WHO) heard[who] = [];
    await sendMap();

    // Effects on both and from both.
    const bless = { ...srdSpellEffect('Bless')!, name: 'Bless' };
    for (const [target, source] of [['pc', 'warden'], ['warden', 'pc'], ['orc', 'pc']] as const) {
      expect(await ask('gm', 'effect.apply', { targets: [{ tokenId: target }], sourceTokenId: source, effect: bless })).toMatchObject({ ok: true });
    }
    expect(await ask('gm', 'effect.apply', { targets: [{ characterId: wizardId }], sourceCharacterId: wizardId, effect: { ...bless, name: 'Own' } })).toMatchObject({ ok: true });

    // Attacks by and on them, and a save of each.
    for (const [who, body] of [['alice', attack('pc', 'orc', 110)], ['gm', attack('warden', 'pc', 2)], ['bob', attack('bob', 'warden', 2)]] as const) {
      const made4 = await ask(who, 'combat.request', body);
      expect(made4).toMatchObject({ ok: true });
      fights.push(made4.eventId!);
    }
    const storm = await ask('gm', 'combat.request', {
      kind: 'save', mapId, actorTokenId: 'orc', targetTokenIds: ['pc', 'warden'], ability: 'dex', dc: 12,
      damage: { expression: '1d1', parts: [{ expression: '1d1', type: 'fire' }] }, spell: { name: 'Burning Hands', slotLevel: 1 }, onSuccess: 'half',
    });
    expect(storm).toMatchObject({ ok: true });
    fights.push(storm.eventId!);
    expect(await ask('alice', 'combat.save', { eventId: storm.eventId, tokenId: 'pc', choice: 'roll' })).toMatchObject({ ok: true });
    await until(() => last('gm', storm.eventId!)?.stage === 'applied', 'the applied spell');

    // A check asked of her, a grapple of her, and a roll she makes for herself.
    const asked = await ask('gm', 'check.request', { targets: [{ tokenId: 'pc' }, { tokenId: 'warden' }], check: { kind: 'skill', skill: 'athletics', ability: 'str' }, dc: 10 }) as Reply & { request: { requestId: string } };
    expect(asked).toMatchObject({ ok: true });
    await ask('alice', 'dice.roll', { expression: '1d20', kind: 'check', purpose: 'Athletics', characterName: 'Aldra', characterId: wizardId, tokenId: 'pc', mapId });
    await barrier();

    // A cloud meets her: its damage and her save, public rolls both.
    const cloud = { mapId, shape: 'sphere', anchorX: 75, anchorY: 75, angle: 0, sizeFt: 5, exact: true, label: 'Stinging Cloud', damage: '1d4', damageType: 'poison', saveAbility: 'con', saveDc: 10 };
    const area = await prisma.mapArea.create({ data: { ...cloud, kind: 'zone', element: 'none' } });
    const her = readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).find((t) => t.id === 'pc')!;
    await zoneDamage(getSocketInstance(), campaignId, area, { targetCharacterId: wizardId, targetTokenId: null, hidden: false, effect: { name: 'Stinging Cloud' } }, her, undefined, 'enter', 'suggest');
    await prisma.mapArea.delete({ where: { id: area.id } });
    await barrier();

    // A spell that holds her asks its save as her turn ends, and a disease its own after a long rest.
    const hold = { name: 'Holding Spell', source: { kind: 'spell', name: 'Holding Spell' }, modifiers: [], hooks: [{ at: 'turnEnd', of: 'target', action: { save: { ability: 'wis', dc: 30 }, onSuccess: 'end' } }] };
    expect(await ask('gm', 'effect.apply', { targets: [{ tokenId: 'pc' }], effect: hold })).toMatchObject({ ok: true });
    const fight = structuredClone(getState(campaignId));
    for (const next of ['pc', 'warden']) {
      expect(await ask('gm', 'initiative.next', { skipCards: true })).toMatchObject({ ok: true });
      expect(getState(campaignId).currentTokenId).toBe(next);
    }
    await until(() => WHO.every((who) => of(who, 'dice.rolled').some((p) => JSON.stringify(p).includes('Holding Spell'))), 'the save at the end of her turn');
    setState(campaignId, fight);
    const ill = (await ask('gm', 'affliction.apply', { affliction: 'cackle-fever', targets: [{ tokenId: 'pc' }], hidden: false })) as Reply & { targets: Array<{ id: string }> };
    expect(ill).toMatchObject({ ok: true });
    expect(await ask('gm', 'affliction.advance', { id: ill.targets[0].id })).toMatchObject({ ok: true, save: expect.anything() });
    await prisma.activeEffect.deleteMany({ where: { campaignId, NOT: ['Bless', 'Own'].map((name) => ({ effect: { path: ['name'], equals: name } })) } });
    await barrier();

    // The hit points of both, shown: hers as every member's, the Warden's by its bar.
    const now = async (id: string) => ((await prisma.character.findUniqueOrThrow({ where: { id } })).data as { hp: { current: number } }).hp.current;
    await hurt(wizardId, 211 - (await now(wizardId)));
    await hurt(npcId, 187 - (await now(npcId)));
    for (const who of WHO) hits[who] = { shown: lastToken(who, 'pc'), kept: lastToken(who, 'warden'), down: undefined };
    await hurt(wizardId, -211);
    for (const who of WHO) hits[who].down = lastToken(who, 'pc');
    await hurt(wizardId, 150);

    // Bob's hit drops her, as an applied attack tells it.
    await onReducedToZero(getSocketInstance(), campaignId, bobPcId, { tokenId: 'pc', characterId: wizardId, name: 'Aldra', hostile: false });
    // Heard before the sockets close.
    await barrier();

    // Everyone reloads.
    for (const who of WHO) { sockets[who].disconnect(); await join(who); await loadPage(who); }
    await barrier();
    expect(await ask('gm', 'check.close', { requestId: asked.request.requestId, withdraw: true })).toMatchObject({ ok: true });
    for (const who of WHO) {
      all[who] = heard[who].filter(([e, p]) => e !== 'combat.event' || !earlier.has((p as CombatEventSent).id));
      const agent = request.agent(app);
      expect((await agent.post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
      const get = async (path: string) => (await agent.get(`/api/campaigns/${campaignId}/${path}`).expect(200)).body;
      const { rolls } = await get('dice-rolls?limit=100') as { rolls: Array<{ combatEventId?: string | null }> };
      rest[who] = { map: (await get(`maps/${mapId}`)).map.tokens, log: JSON.stringify([rolls.filter((r) => fights.includes(r.combatEventId ?? '')), (await get('characters')).tokenSheets, await visibleLog(campaignId, ids[who], who === 'gm', from, new Date())]) };
    }

    // The Warden's bar off: its hit points are kept back.
    await place(false);
    await sendMap();
    await barrier();
    for (const who of WHO) heard[who] = [];
    await hurt(npcId, -20);
    for (const who of WHO) quietHit[who] = heard[who].map(([e]) => e);

    // Her character's token in the DM's hands: Alice owns the sheet and does not control the token.
    await place(false, null);
    // Everyone is sent the order anew, so that its copy can be read below.
    forgetSentOrders();
    for (const who of WHO) heard[who] = [];
    await sendMap();
    await hurt(wizardId, -(await now(wizardId)));
    setState(campaignId, { ...getState(campaignId), currentTokenId: 'pc' });
    await promptDeathSave(getSocketInstance(), campaignId);
    const again = await ask('gm', 'check.request', { targets: [{ tokenId: 'pc' }], check: { kind: 'skill', skill: 'athletics', ability: 'str' }, dc: 10 }) as Reply & { request: { requestId: string } };
    expect(again).toMatchObject({ ok: true });
    await loadPage('alice');
    await barrier();
    for (const who of WHO) handedOver[who] = [...heard[who]];

    // Changes of the token itself, then its removal.
    const agent = request.agent(app);
    expect((await agent.post('/api/auth/login').send({ email: email('gm'), password: TEST_PASSWORD })).status).toBe(200);
    const url = `/api/campaigns/${campaignId}/maps/${mapId}/tokens/pc`;
    for (const who of WHO) heard[who] = [];
    for (const change of [{ showHpBar: true }, { visible: false }, { visible: true }]) expect((await agent.put(url).send(change)).status).toBe(200);
    await emitTokensChanged(getSocketInstance(), campaignId, { id: wizardId, userId: ids.alice });
    await barrier();
    for (const who of WHO) { tokenChange[who] = heard[who]; heard[who] = []; }
    expect((await agent.delete(url)).status).toBe(200);
    await barrier();
    for (const who of WHO) gone[who] = heard[who];
    expect(await ask('gm', 'check.close', { requestId: again.request.requestId, withdraw: true })).toMatchObject({ ok: true });
  });
  afterAll(async () => {
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson(wizard()) } });
    await prisma.character.update({ where: { id: npcId }, data: { data: toJson(sheet(NPC_NAME)) } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()) } });
    setState(campaignId, order);
    await barrier();
  });

  it('sends the GM both links, and Alice her own, live and after a reload', () => {
    for (const [id, words] of [['pc', PC()], ['warden', NPC()]] as const) {
      expect(linked(all.gm, id, words)).toEqual(expect.arrayContaining(['map.changed', 'initiative.state', 'combat.event', 'check.state']));
      expect(rest.gm.map.find((t) => t.id === id)).toMatchObject({ characterId: words[0] });
    }
    expect(linked(all.alice, 'pc', PC())).toEqual(expect.arrayContaining(['map.changed', 'initiative.state', 'combat.event', 'check.prompt']));
    const own = (all.alice.filter(([e]) => e === 'effects.state').at(-1)![1] as Effects).effects;
    expect(own.filter((row) => row.targetCharacterId === wizardId).map((row) => row.effect.name)).toEqual(['Bless', 'Own']);
    expect(rest.alice.map.find((t) => t.id === 'pc')).toMatchObject({ characterId: wizardId, name: 'Aldra' });
    expect(linked(all.alice, 'warden', NPC())).toEqual([]);
  });

  it.each(OTHERS)('%s is sent neither the id nor the name of a sheet beside its token, live or after a reload', (who) => {
    expect(linked(all[who], 'pc', PC())).toEqual([]);
    expect(linked(all[who], 'warden', NPC())).toEqual([]);
    // The maps of that stretch: what is heard now came after her token was removed.
    const maps = all[who].filter(([e]) => e === 'map.changed').map(([, p]) => (p as { mapData: { tokens: SentToken[] } }).mapData.tokens);
    expect(maps.length).toBeGreaterThan(0);
    for (const list of [...maps, rest[who].map]) for (const id of ['pc', 'warden']) expect(list.find((t) => t.id === id)).toMatchObject({ name: '', characterId: null });
    expect(JSON.stringify(all[who])).not.toContain(npcId);
  });

  it.each(OTHERS)('%s reads the rolls of those fights without her name, live and in the history', (who) => {
    const live = all[who].filter(([e, p]) => e === 'dice.rolled' && fights.includes((p as { combatEventId?: string }).combatEventId ?? '')).map(([, p]) => p);
    expect(live.length).toBeGreaterThan(0);
    expect(JSON.stringify(live)).not.toMatch(/Aldra|Orvane/);
    expect(rest[who].log).not.toContain(npcId);
    expect(JSON.stringify(JSON.parse(rest[who].log)[0])).not.toMatch(/Aldra|Orvane/);
  });

  it.each(OTHERS)('%s reads the effects on and from them by the token', (who) => {
    const { effects } = all[who].filter(([e]) => e === 'effects.state').at(-1)![1] as Effects;
    const ends = effects.filter((r) => r.effect.name === 'Bless').map((r) => [r.sourceTokenId, r.targetTokenId]);
    expect(ends).toEqual([['warden', 'pc'], ['pc', 'warden'], ['pc', 'orc']]);
    expect(effects.find((r) => r.effect.name === 'Own')).toMatchObject({ targetTokenId: 'pc', sourceTokenId: 'pc' });
    expect(JSON.stringify(effects)).not.toContain(wizardId);
  });

  it.each(OTHERS)('hit points shown: %s has them on the token, as they change, and sees her drop', (who) => {
    expect(hits[who].shown).toMatchObject({ hp: { current: 211, max: 300 }, showHpBar: true });
    expect(hits[who].kept).toMatchObject({ hp: { current: 187, max: 300 }, showHpBar: true });
    expect(hits[who].down).toMatchObject({ hp: { current: 0 } });
    expect(rest[who].map.find((t) => t.id === 'pc')).toMatchObject({ hp: { current: 150 } });
  });

  it.each(OTHERS)('hit points kept back: %s is told nothing of a hit, and the token carries none', (who) => {
    // The barrier's own public roll, and the order, which goes out again after any change to a sheet in it.
    expect(quietHit[who].filter((e) => e !== 'initiative.state')).toEqual(['dice.rolled']);
    expect(quietHit.gm).toContain('character.hp.updated');
  });

  it.each([['at the end of her turn', 'Holding Spell'], ['against a disease', 'Cackle Fever']])('names her on a save %s to her player and the GM alone', (_when, what) => {
    const save = (who: Who) => all[who].filter(([e, p]) => e === 'dice.rolled' && JSON.stringify(p).includes(what)).map(([, p]) => p as { kind: string; characterName: string });
    for (const who of OTHERS) {
      expect(save(who)).toMatchObject([{ kind: 'save', characterName: 'Unknown creature' }]);
      expect(JSON.stringify(save(who))).not.toMatch(/Aldra/);
    }
    for (const who of ['alice', 'gm'] as const) expect(save(who)).toMatchObject([{ kind: 'save', characterName: 'Aldra' }]);
  });

  it('tells Bob the drop of the creature as he knows it, and the GM whose it is', () => {
    const drop = (who: Who) => all[who].filter(([e]) => e === 'creature.reducedToZero').map(([, p]) => p);
    expect(drop('gm')).toMatchObject([{ targetTokenId: 'pc', targetCharacterId: wizardId, targetName: 'Aldra' }]);
    expect(drop('bob')).toEqual([{ attackerCharacterId: bobPcId, targetTokenId: 'pc', targetName: 'Unknown creature', hostile: false }]);
  });

  it('keeps the link for her owner who does not control the token, so her death save can be rolled on its turn', () => {
    const got = (event: string) => handedOver.alice.filter(([e]) => e === event).map(([, p]) => p);
    expect(got('deathSave.prompt')).toEqual([{ characterId: wizardId, tokenId: 'pc', round: 6 }]);
    expect(got('check.prompt')).toMatchObject([{ characterId: wizardId, tokenId: 'pc', name: 'Aldra' }, { characterId: wizardId, tokenId: 'pc' }]);
    const map = (got('map.changed').at(-1) as { mapData: { tokens: SentToken[] } }).mapData.tokens;
    expect(map.find((t) => t.id === 'pc')).toMatchObject({ name: '', characterId: wizardId });
    // What the page asks before it offers the save (useDeathSaves.ts).
    const state = got('initiative.state').at(-1) as ReturnType<typeof getState>;
    expect(state).toMatchObject({ active: true, currentTokenId: 'pc' });
    expect(state.combatants.find((c) => c.tokenId === 'pc')).toMatchObject({ characterId: wizardId });
    expect(state).not.toHaveProperty('deathSaveRolled');
  });

  it.each(OTHERS)('%s holds no link while her token is in the DM\'s hands either', (who) => {
    expect(linked(handedOver[who], 'pc', PC())).toEqual([]);
    expect(handedOver[who].some(([e]) => e === 'initiative.state')).toBe(true);
  });

  it.each(OTHERS)('%s is not told her sheet by a change or the removal of the token; the owner is', (who) => {
    for (const list of [tokenChange, gone]) {
      expect(JSON.stringify(list[who])).not.toContain(wizardId);
      expect(list.alice.some(([e, p]) => e === 'character.hp.updated' && (p as { characterId: string }).characterId === wizardId)).toBe(true);
    }
    expect(tokenChange[who]).toContainEqual(['character.updated', { tokensChanged: true }]);
    expect(tokenChange.alice).toContainEqual(['character.updated', { characterId: wizardId, tokensChanged: true }]);
  });

  it('names her on neither roll of a cloud she stands in, but the save to her player', () => {
    const rolls = (who: Who) => all[who].filter(([e, p]) => e === 'dice.rolled' && JSON.stringify(p).includes('Stinging Cloud')).map(([, p]) => p as { kind: string; characterName: string });
    for (const who of OTHERS) expect(rolls(who).map((r) => [r.kind, r.characterName])).toEqual([['damage', 'Unknown creature'], ['save', 'Unknown creature']]);
    expect(rolls('alice').find((r) => r.kind === 'save')).toMatchObject({ characterName: 'Aldra' });
    expect(rolls('gm').find((r) => r.kind === 'save')).toMatchObject({ characterName: 'Aldra' });
  });

  it('sends the same fields as of a creature without a sheet whose bar is on', () => {
    for (const who of OTHERS) {
      const list = rest[who].map;
      const keys = (id: string) => Object.keys(list.find((t) => t.id === id)!).sort();
      for (const id of ['pc', 'warden']) expect(keys(id)).toEqual(expect.arrayContaining(keys('orc').filter((k) => k !== 'disposition')));
      for (const id of ['pc', 'warden']) expect(keys('orc')).toEqual(expect.arrayContaining(keys(id)));
    }
  });
});

/**
 * Alice walks past a hidden creature and then into its space, and a flying creature falls (services/movement.ts,
 * services/falls.ts). The feet moved, a refusal or the walking speed would tell a player of the creature: only the GM is.
 */
describe('a move through and into the space of a hidden creature, and a flyer that falls', () => {
  const steps: Array<{ x: number; y: number }> = [{ x: 6, y: 3 }, { x: 4, y: 3 }];
  const feet: Record<Who, number[]> = { gm: [], alice: [], bob: [], carl: [], spec: [] };
  const live = {} as Record<Who, Array<[string, unknown]>>;
  let taken: Array<[string, unknown]> = [];
  let before: ReturnType<typeof getState>;
  let fogEnabled = false;
  const orders = (who: Who, list = heard[who]) => list.filter(([e]) => e === 'initiative.state').map(([, p]) => p as { combatants: Array<{ tokenId: string; economy: Record<string, unknown> }> });
  const entry = (who: Who, tokenId: string) => orders(who).at(-1)?.combatants.find((c) => c.tokenId === tokenId);

  beforeAll(async () => {
    before = getState(campaignId);
    ({ fogEnabled } = await prisma.map.findUniqueOrThrow({ where: { id: mapId }, select: { fogEnabled: true } }));
    const at: Record<string, object> = {
      pc: { position: { x: 2, y: 3 } }, [HIDDEN_TOKEN]: { position: { x: 4, y: 3 } },
      orc: { position: { x: 9, y: 9 }, elevation: 20, statBlock: { ...block, speed: '30 ft., fly 65 ft.' } },
    };
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().map((t) => ({ ...t, ...at[t.id] }))), lightingEnabled: false, wallSegments: toJson([]), fogEnabled: false } });
    const place = (tokenId: string) => ({ ...before.combatants[0], tokenId, mapId, name: tokenId, characterId: null, economy: undefined });
    setState(campaignId, { ...before, active: true, round: 5, currentTokenId: 'pc', combatants: ['pc', 'bob', 'orc', HIDDEN_TOKEN].map(place) });
    await barrier();
    for (const who of WHO) heard[who] = [];
    let total = 0;
    for (const to of steps) {
      total += Math.abs(to.x - (total ? 6 : 2)) * 5;
      sockets.alice.emit('token.move.end', { tokenId: 'pc', mapId, ...to });
      const wanted = total;
      await until(() => WHO.every((who) => entry(who, 'pc')?.economy.movementFt === wanted), `the ${wanted} feet moved on every socket`);
      for (const who of WHO) feet[who].push(entry(who, 'pc')!.economy.movementFt as number);
    }
    const agent = request.agent(app);
    expect((await agent.post('/api/auth/login').send({ email: email('gm'), password: TEST_PASSWORD })).status).toBe(200);
    expect((await agent.put(`/api/campaigns/${campaignId}/maps/${mapId}/tokens/orc`).send({ conditions: ['Prone'] })).status).toBe(200);
    await until(() => of('gm', 'effect.hook').length >= 3, 'the GM\'s three notices');
    await barrier();
    for (const who of WHO) live[who] = [...heard[who]];
    // Into a creature Alice is sent: refused, and not named.
    sockets.alice.emit('token.move.end', { tokenId: 'pc', mapId, x: 2, y: 1 });
    await until(() => of('alice', 'error').length > 0, 'the refusal');
    taken = heard.alice.filter(([e]) => e === 'error');
  });
  afterAll(async () => {
    setState(campaignId, before);
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()), fogEnabled, fogData: noFog() } });
  });

  it('tells the GM, so its absence below is meaningful', () => {
    const said = live.gm.filter(([e]) => e === 'effect.hook').map(([, p]) => (p as { text: string }).text);
    expect(said).toEqual([
      expect.stringMatching(new RegExp(`crosses the space of ${HIDDEN_NAME}`)), expect.stringMatching(new RegExp(`ends in the space of ${HIDDEN_NAME}`)), expect.stringMatching(/^Orc fell 20 ft/),
    ]);
    expect(orders('gm', live.gm).at(-1)!.combatants.find((c) => c.tokenId === 'orc')!.economy).toMatchObject({ walkFt: 30, budgetFt: 65 });
  });

  it.each(MEMBERS)('%s reads the plain feet, no notice, no refusal and no speed of the orc', (who) => {
    expect(feet[who]).toEqual([20, 30]);
    expect(live[who].filter(([e]) => e === 'effect.hook' || e === 'error')).toEqual([]);
    expect(found(JSON.stringify(live[who]), HIDDEN_FORMS)).toEqual([]);
    for (const order of orders(who, live[who])) {
      for (const c of order.combatants) {
        const own = (who === 'alice' && c.tokenId === 'pc') || (who === 'bob' && c.tokenId === 'bob');
        if (!own) expect(Object.keys(c.economy)).not.toEqual(expect.arrayContaining([expect.stringMatching(/^(walkFt|budgetFt)$/)]));
      }
    }
    expect(outsideAllowlist(live[who].filter(([e]) => e === 'initiative.state' || e === 'token.moved'), ALLOWED(false)[who])).toEqual([]);
  });

  it('a creature under the manual fog is as hidden: Alice\'s move into it is not refused, only the GM is told', async () => {
    const place = (id: string, x: number) => ({ ...tokens().find((t) => t.id === id)!, position: { x, y: 5 } });
    await prisma.map.update({ where: { id: mapId }, data: {
      tokens: toJson([place('pc', 2), { ...place('orc', 5), size: { width: 1, height: 1 } }]), fogEnabled: true,
      // Over the orc's square alone: the others are sent Alice's creature, and its feet with it.
      fogData: toJson({ fogCols: 12, fogRows: 12, cellPx: 50, revealed: Array.from({ length: 144 }, (_, cell) => cell !== 6 * 12 + 5) }),
    } });
    const spent = entry('gm', 'pc')!.economy.movementFt as number;
    for (const who of WHO) heard[who] = [];
    sockets.alice.emit('token.move.end', { tokenId: 'pc', mapId, x: 5, y: 5 });
    await until(() => of('gm', 'effect.hook').length > 0, 'the GM\'s notice');
    await barrier();
    await prisma.map.update({ where: { id: mapId }, data: { fogEnabled: false } });
    expect(of('gm', 'effect.hook')).toEqual([expect.objectContaining({ text: expect.stringMatching(/ends in the space of Orc/) })]);
    for (const who of MEMBERS) {
      expect(heard[who].filter(([e]) => e === 'effect.hook' || e === 'error')).toEqual([]);
    }
    expect(entry('alice', 'pc')!.economy.movementFt).toBe(spent + 15);
    // Her token is gone for the others once it stands there; her place in the order is not.
    for (const who of ['bob', 'carl', 'spec'] as const) {
      expect(entry(who, 'pc')).toBeDefined();
      expect(of(who, 'token:disappeared')).toEqual([expect.objectContaining({ tokenId: 'pc' })]);
    }
  });

  it('a refusal names no creature', () => {
    expect(taken).toEqual([['error', { message: 'Another creature stands there: a move cannot end in its space' }]]);
  });
});

/**
 * Alice's wizard is charmed and frightened by a hidden creature, which an orc drags about (services/bindingSources.ts,
 * drag.ts). Her moves, her attack and her check are answered as if nothing were known; only the GM is told. Then the source
 * is a creature she is sent, and what she is told names none.
 */
describe('a charm and a fear from a hidden creature, dragged by another', () => {
  const live = {} as Record<Who, Array<[string, unknown]>>;
  const told: Array<[string, unknown]> = [];
  let answers: Reply[] = [];
  let before: ReturnType<typeof getState>;
  let kept: { fogEnabled: boolean; automation: unknown };
  let secondStretch: Array<[string, unknown]> = [];
  const bind = (sourceTokenId: string, name: string, condition: string, extra: object = {}) => prisma.activeEffect.create({ data: {
    campaignId, targetCharacterId: wizardId, sourceTokenId, effect: toJson({ name, source: { kind: 'spell', name }, modifiers: [{ kind: 'condition', condition }], tone: 'harmful' }), ...extra,
  } });
  const drop = async (who: Who, tokenId: string, x: number, y: number, extra: object = {}) => {
    const from = heard[who].length;
    sockets[who].emit('token.move.end', { tokenId, mapId, x, y, ...extra });
    await until(() => heard[who].slice(from).some(([e, p]) => e === 'error' || (e === 'token.moved' && (p as { tokenId: string }).tokenId === tokenId)), `the drop of ${tokenId}`);
  };

  beforeAll(async () => {
    before = getState(campaignId);
    kept = {
      ...(await prisma.map.findUniqueOrThrow({ where: { id: mapId }, select: { fogEnabled: true } })),
      ...(await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId }, select: { automation: true } })),
    };
    const at: Record<string, object> = { pc: { position: { x: 1, y: 3 } }, [HIDDEN_TOKEN]: { position: { x: 6, y: 3 } }, orc: { position: { x: 7, y: 3 } } };
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().map((t) => ({ ...t, ...at[t.id] }))), lightingEnabled: false, wallSegments: toJson([]), fogEnabled: false } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { ...(kept.automation as object), conditionsOnRolls: 'auto' } } });
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson({ ...wizard(), conditions: ['Charmed', 'Frightened'] }) } });
    setState(campaignId, { ...before, active: false, currentTokenId: null, combatants: [] });
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await bind(HIDDEN_TOKEN, 'Fear', 'frightened');
    await bind(HIDDEN_TOKEN, 'Charm Person', 'charmed');
    await prisma.activeEffect.create({ data: {
      campaignId, targetCharacterId: hiddenSheetId, sourceTokenId: 'orc',
      effect: toJson({ name: 'Grappled', source: { kind: 'condition', name: 'Grapple' }, modifiers: [{ kind: 'condition', condition: 'grappled' }] }),
    } });
    for (const who of WHO) heard[who] = [];
    await drop('alice', 'pc', 2, 3);
    answers = [
      await ask('alice', 'combat.request', { kind: 'attack', mapId, actorTokenId: 'pc', targetTokenId: HIDDEN_TOKEN, roll: { expression: '1d20' } }),
      await ask('alice', 'check.roll', { tokenId: 'pc', skill: 'athletics' }),
      await ask('alice', 'condition.source', { tokenId: 'pc', condition: 'frightened', sourceTokenId: HIDDEN_TOKEN }),
    ];
    await drop('alice', 'pc', 3, 3, { drag: [HIDDEN_TOKEN] });
    await drop('gm', 'orc', 9, 3, { drag: [HIDDEN_TOKEN] });
    await until(() => of('gm', 'effect.hook').length >= 2, 'the GM\'s notices');
    await barrier();
    for (const who of WHO) live[who] = [...heard[who]];
    // The source is the orc now, which Alice is sent.
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await bind('orc', 'Fear', 'frightened');
    await bind('orc', 'Charm Person', 'charmed');
    for (const who of WHO) heard[who] = [];
    await drop('alice', 'pc', 3, 3);
    await ask('alice', 'combat.request', { kind: 'attack', mapId, actorTokenId: 'pc', targetTokenId: 'orc', roll: { expression: '1d20' } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { ...(kept.automation as object), conditionsOnRolls: 'suggest' } } });
    await drop('alice', 'pc', 3, 3);
    await until(() => of('alice', 'effect.hook').length > 0, 'Alice\'s warning');
    await barrier();
    told.push(...heard.alice.filter(([e]) => ['error', 'effect.hook', 'ack:combat.request'].includes(e)));
    secondStretch = [...heard.bob, ...heard.carl, ...heard.spec].filter(([e]) => e === 'effect.hook' || e === 'error');
  });
  afterAll(async () => {
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson(wizard()) } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: kept.automation as object } });
    setState(campaignId, before);
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()), fogEnabled: kept.fogEnabled } });
  });

  it('tells the GM, so its absence below is meaningful', () => {
    expect(live.gm.filter(([e]) => e === 'effect.hook').map(([, p]) => (p as { text: string }).text)).toEqual([
      expect.stringMatching(new RegExp(`moved closer to ${HIDDEN_NAME}`)), expect.stringMatching(new RegExp(`though ${HIDDEN_NAME}, which frightens it, is in sight`)),
    ]);
    expect(live.gm.filter(([e, p]) => e === 'token.moved' && (p as { tokenId: string }).tokenId === HIDDEN_TOKEN)).toHaveLength(1);
  });

  it('Alice is answered as for a creature that is not there', () => {
    expect(answers.map(({ ok, error }) => (ok ? 'ok' : error))).toEqual(['Token not found', 'ok', 'Only the DM can say what a condition comes from']);
    expect(live.alice.filter(([e]) => e === 'error')).toEqual([['error', { message: 'Token not found' }]]);
    expect(live.alice.filter(([e]) => e === 'dice.rolled').map(([, p]) => (p as { expression: string }).expression).filter((e) => e !== '1d1')).toEqual([expect.stringMatching(/^1d20/)]);
  });

  it.each(MEMBERS)('%s hears no notice and nothing of the hidden creature', (who) => {
    expect(live[who].filter(([e]) => e === 'effect.hook')).toEqual([]);
    expect(found(JSON.stringify(live[who]), HIDDEN_FORMS)).toEqual([]);
  });

  it('a refusal and a warning name no creature, and only the mover hears them', () => {
    expect(told).toEqual([
      ['error', { message: 'You cannot move closer to what frightens you.' }],
      ['ack:combat.request', { ok: false, error: 'You are charmed: you cannot attack your charmer or target it with anything harmful' }],
      ['effect.hook', { effect: 'Frightened', text: 'Frightened: you moved closer to what frightens you.', tokenId: 'pc' }],
    ]);
    expect(secondStretch).toEqual([]);
  });
});

/**
 * The attacks a creature has left (services/combatCosts.ts): the DM and the creature's own player read them, live and after
 * a reload, and nobody else; of a hidden creature's turn a member is told nothing at all.
 */
describe('attacks counted on the turn of a hidden creature, a visible one and Alice\'s own', () => {
  const COUNTED = ['attacks', 'bonusAttacks', 'hasteUsed', 'surged', 'counted'];
  type Order = { combatants: Array<{ tokenId: string; economy: Record<string, unknown> }> };
  const live = {} as Record<Who, Array<[string, unknown]>>;
  let before: ReturnType<typeof getState>;

  beforeAll(async () => {
    before = getState(campaignId);
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()) } });
    const place = (tokenId: string) => ({ ...before.combatants[0], tokenId, mapId, name: tokenId, characterId: null, economy: undefined });
    await barrier();
    for (const who of WHO) heard[who] = [];
    for (const [who, actorTokenId, targetTokenId] of [['gm', HIDDEN_TOKEN, 'orc'], ['gm', 'orc', 'pc'], ['alice', 'pc', 'orc']] as const) {
      setState(campaignId, { ...before, active: true, round: 6, currentTokenId: actorTokenId, combatants: ['pc', 'bob', 'orc', HIDDEN_TOKEN].map(place) });
      expect(await ask(who, 'combat.request', { kind: 'attack', mapId, actorTokenId, targetTokenId, roll: { expression: '1d20+1' } })).toMatchObject({ ok: true });
      await until(() => of('gm', 'initiative.state').some((p) => !!(p as Order).combatants.find((c) => c.tokenId === actorTokenId)?.economy.attacks), `the attack of ${actorTokenId}`);
      if (who === 'gm') for (const m of MEMBERS) expect(found(JSON.stringify(heard[m].filter(([e]) => e === 'initiative.state')), HIDDEN_FORMS)).toEqual([]);
    }
    await barrier();
    for (const who of WHO) live[who] = [...heard[who]];
  });
  afterAll(() => { setState(campaignId, before); });

  it('a secret attack of a creature the members see marks nothing they are sent', async () => {
    const place = (tokenId: string) => ({ ...before.combatants[0], tokenId, mapId, name: tokenId, characterId: null, economy: undefined });
    setState(campaignId, { ...before, active: true, round: 7, currentTokenId: 'orc', combatants: ['pc', 'orc'].map(place) });
    for (const who of WHO) heard[who] = [];
    expect(await ask('gm', 'combat.request', { kind: 'attack', mapId, actorTokenId: 'orc', targetTokenId: 'pc', roll: { expression: '1d20+1' }, secret: true })).toMatchObject({ ok: true });
    await barrier();
    for (const who of MEMBERS) {
      for (const order of of(who, 'initiative.state') as Order[]) expect(order.combatants.find((c) => c.tokenId === 'orc')?.economy.action ?? false).toBe(false);
    }
    expect(getState(campaignId).combatants.find((c) => c.tokenId === 'orc')!.economy).toBeUndefined();
  });

  it('whom an attack was made at and what opened it are the DM\'s, in the turn of Alice\'s own token too', async () => {
    const OPENED = `Unsealed ${runId}`;
    const place = (tokenId: string) => ({ ...before.combatants[0], tokenId, mapId, name: tokenId, characterId: null,
      economy: { action: true, bonus: true, reaction: false, movementFt: 0, counted: [{ id: 'struck', attack: true as const, took: 'bonus' as const, unlocked: OPENED, aim: { target: HIDDEN_TOKEN, weapon: 'club' } }] } });
    setState(campaignId, { ...before, active: true, round: 8, currentTokenId: 'pc', combatants: ['pc', 'orc'].map(place) });
    for (const who of WHO) heard[who] = [];
    expect(await ask('gm', 'economy.set', { tokenId: 'pc', patch: { reaction: true } })).toMatchObject({ ok: true });
    await barrier();
    const orders = (who: Who) => JSON.stringify(of(who, 'initiative.state'));
    for (const word of ['"aim"', '"unlocked"', OPENED]) expect(orders('gm')).toContain(word);
    expect(orders('alice')).toContain('"counted"');
    for (const who of MEMBERS) for (const word of ['"aim"', '"unlocked"', OPENED, HIDDEN_TOKEN]) expect(orders(who)).not.toContain(word);
  });

  it.each([['a number', { heal: 3 }], ['what the hit dealt', { healDealt: 'all' }]])('the hit points a hit gives the orc by a hidden effect are the DM\'s: %s', async (_, action) => {
    const DRAIN = `Leeching ${runId}`;
    const { automation } = await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: toJson({ ...(automation as object), effects: 'auto', attackDamage: 'auto', reactions: 'manual' }) } });
    const { id } = await prisma.activeEffect.create({ data: { campaignId, targetTokenId: 'orc', hidden: true, effect: toJson({ name: DRAIN, source: { kind: 'manual', name: DRAIN }, modifiers: [], trigger: { on: 'hit', action } }) } });
    try {
      for (const who of WHO) heard[who] = [];
      const answer = await ask('gm', 'combat.request', { kind: 'attack', mapId, actorTokenId: 'orc', targetTokenId: 'pc', roll: { expression: '1d1+99', settled: true }, weapon: { name: 'Club' }, damage: { expression: '3' } }) as { eventId?: string };
      await until(() => last('gm', answer.eventId!)?.stage === 'applied', 'the applied hit');
      await barrier();
      expect(last('gm', answer.eventId!)!.targets[0].followUps).toMatchObject([{ name: DRAIN, gains: { amount: 3 }, gained: true }]);
      expect(of('gm', 'effect.hook')).toMatchObject([{ effect: DRAIN }]);
      for (const who of MEMBERS) expect(JSON.stringify(heard[who])).not.toMatch(new RegExp(`${DRAIN}|"gain|followUp`));
    } finally {
      await prisma.activeEffect.delete({ where: { id } });
      await prisma.campaign.update({ where: { id: campaignId }, data: { automation: toJson(automation) } });
    }
  });

  /** The tokens whose counted attacks a member was sent. */
  const told = (who: Who) => [...new Set(live[who].filter(([e]) => e === 'initiative.state')
    .flatMap(([, p]) => (p as Order).combatants.filter((c) => COUNTED.some((k) => k in c.economy)).map((c) => c.tokenId)))].sort();

  it('tells the GM all three, so their absence below is meaningful', () => {
    expect(told('gm')).toEqual([HIDDEN_TOKEN, 'orc', 'pc'].sort());
  });

  it.each(MEMBERS)('%s is sent the count of no creature but their own', (who) => {
    expect(told(who)).toEqual(who === 'alice' ? ['pc'] : []);
    expect(live[who].filter(([e]) => e === 'initiative.state').length).toBeGreaterThan(0);
  });
});

/**
 * Spells held until they go off (services/heldSpells.ts), of the hidden creature, a visible one and Alice's own wizard: what is
 * readied or being cast, its trigger, and that it was lost are the DM's and the creature's player's; the rest see an action
 * spent, of the hidden creature nothing at all.
 */
describe('spells readied and cast over turns by a hidden creature, a visible one and Alice\'s own', () => {
  const SPELL = `Vesperal Ward ${runId}`;
  const TRIGGER = `The bell tolls ${runId}`;
  type Order = { combatants: Array<{ tokenId: string; economy: Record<string, unknown> }> };
  const live = {} as Record<Who, Array<[string, unknown]>>;
  let before: ReturnType<typeof getState>;
  let wizard: Prisma.JsonValue;

  beforeAll(async () => {
    before = getState(campaignId);
    wizard = (await prisma.character.findUniqueOrThrow({ where: { id: wizardId } })).data;
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson({ ...(wizard as object), spellcasting: { ability: 'intelligence', slots: { 1: { total: 4, expended: 0 } }, spells: [{ name: SPELL, level: 1, castingTime: '1 action', concentration: false, ritual: false, prepared: true }] } }) } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()) } });
    const place = (tokenId: string) => ({ ...before.combatants[0], tokenId, mapId, name: tokenId, characterId: tokenId === 'pc' ? wizardId : null, economy: undefined });
    await barrier();
    for (const who of WHO) heard[who] = [];
    for (const [who, tokenId] of [['gm', HIDDEN_TOKEN], ['gm', 'orc'], ['alice', 'pc']] as const) {
      setState(campaignId, { ...before, active: true, round: 6, currentTokenId: tokenId, combatants: ['pc', 'bob', 'orc', HIDDEN_TOKEN].map(place) });
      expect(await ask(who, 'economy.use', { tokenId, action: 'ready', trigger: TRIGGER, spell: { name: SPELL, slotLevel: 1 }, endsConcentration: true })).toEqual(expect.objectContaining({ ok: true }));
      await barrier();
      if (who === 'gm') for (const m of MEMBERS) expect(found(JSON.stringify(heard[m]), HIDDEN_FORMS)).toEqual([]);
    }
    // Alice's is lost as her sheet stops concentrating.
    const held = await prisma.character.findUniqueOrThrow({ where: { id: wizardId } });
    const { concentration: _held, ...over } = held.data as Prisma.JsonObject;
    await emitCharacterUpdated(campaignId, await prisma.character.update({ where: { id: wizardId }, data: { data: toJson(over) } }), { characterId: wizardId });
    await until(() => JSON.stringify(of('gm', 'effect.hook')).includes('is lost'), 'the readied spell is lost');
    await barrier();
    for (const who of WHO) live[who] = [...heard[who]];
  });
  afterAll(async () => {
    setState(campaignId, before);
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson(wizard) } });
  });

  const told = (who: Who) => [...new Set(live[who].filter(([e]) => e === 'initiative.state')
    .flatMap(([, p]) => (p as Order).combatants.filter((c) => 'readied' in c.economy || 'casting' in c.economy).map((c) => c.tokenId)))].sort();

  it('tells the GM all three and the loss, so their absence below is meaningful', () => {
    expect(told('gm')).toEqual([HIDDEN_TOKEN, 'orc', 'pc'].sort());
    expect(JSON.stringify(live.gm)).toContain(`the readied ${SPELL} is lost`);
  });

  it.each(MEMBERS)('%s is sent the held spell of no creature but their own', (who) => {
    expect(told(who)).toEqual(who === 'alice' ? ['pc'] : []);
    const text = JSON.stringify(live[who].filter(([e]) => e !== 'character.updated'));
    expect(text.includes(SPELL)).toBe(who === 'alice');
    expect(text.includes(TRIGGER)).toBe(who === 'alice');
    expect(found(text, HIDDEN_FORMS)).toEqual([]);
    // The wizard's sheet, which every member reads, says to the others that it concentrates and not on what.
    const concentrations = live[who].filter(([e]) => e === 'character.updated').flatMap(([, p]) => (p as { character?: { data?: { concentration?: { spell?: string } | null } } }).character?.data?.concentration?.spell ?? []);
    expect([...new Set(concentrations)]).toEqual([who === 'alice' ? SPELL : 'A held spell']);
  });
});

/**
 * Carl standing in for Alice's wizard (services/standIn.ts): what the wizard's player alone is sent reaches him while he
 * does, and neither before nor after. Nothing of the hidden creature ever does, and to Bob and the spectator it is all one.
 */
describe('a member who stands in for the wizard\'s player, before, meanwhile and after', () => {
  const SPELL = `Lent Ward ${runId}`;
  const TRIGGER = `The gate opens ${runId}`;
  const WEAPON = `Lent Pike ${runId}`;
  const STAGES = ['before', 'meanwhile', 'after'] as const;
  type Stage = (typeof STAGES)[number];
  type Order = { combatants: Array<{ tokenId: string; economy: Record<string, unknown> }> };
  const live = {} as Record<Stage, Record<Who, Array<[string, unknown]>>>;
  const opened = {} as Record<Stage, string>;
  let gm: ReturnType<typeof request.agent>;
  let before: { fight: ReturnType<typeof getState>; wizard: Prisma.JsonValue; tokens: Prisma.InputJsonValue };
  const standIn = () => `/api/campaigns/${campaignId}/characters/${wizardId}/stand-in`;

  /** The wizard readies a spell and is offered a card for the hidden creature, and every page is loaded anew. */
  async function stage(at: Stage): Promise<void> {
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson({ ...(before.wizard as object), concentration: null, spellcasting: { ability: 'intelligence', slots: { 1: { total: 4, expended: 0 } }, spells: [{ name: SPELL, level: 1, castingTime: '1 action', prepared: true }] } }) } });
    const place = (tokenId: string) => ({ ...before.fight.combatants[0], tokenId, mapId, name: tokenId, characterId: tokenId === 'pc' ? wizardId : null, economy: undefined });
    setState(campaignId, { ...before.fight, active: true, round: 6, currentTokenId: 'pc', combatants: ['pc', 'bob', 'orc', HIDDEN_TOKEN].map(place) });
    expect(await ask('alice', 'economy.use', { tokenId: 'pc', action: 'ready', trigger: TRIGGER, spell: { name: SPELL, slotLevel: 1 }, endsConcentration: true })).toMatchObject({ ok: true });
    const card = await offerReaction(getSocketInstance(), campaignId, { characterId: wizardId, controlledBy: ids.alice }, {
      kind: 'opportunityAttack', reactorTokenId: 'pc', mapId, reactorName: 'Aldra', triggerTokenId: null, triggerName: null, text: 'A creature leaves your reach.', mode: 'auto', options: [{ key: 'attack', name: `Attack with ${WEAPON}`, weapons: [WEAPON] }],
    }, null, undefined, undefined, { triggerTokenId: HIDDEN_TOKEN, triggerName: HIDDEN_NAME, text: `${HIDDEN_NAME} leaves its reach.` });
    opened[at] = card!.id;
    for (const who of WHO) await loadPage(who);
    await barrier();
    live[at] = Object.fromEntries(WHO.map((who) => [who, [...heard[who]]])) as Record<Who, Array<[string, unknown]>>;
    clearOffers();
    await barrier();
    for (const who of WHO) heard[who] = [];
  }

  beforeAll(async () => {
    before = {
      fight: getState(campaignId), wizard: (await prisma.character.findUniqueOrThrow({ where: { id: wizardId } })).data,
      tokens: (await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens as Prisma.InputJsonValue,
    };
    gm = request.agent(app);
    expect((await gm.post('/api/auth/login').send({ email: email('gm'), password: TEST_PASSWORD })).status).toBe(200);
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()) } });
    await barrier();
    for (const who of WHO) heard[who] = [];
    await stage('before');
    expect((await gm.put(standIn()).send({ userId: ids.carl, until: 'manual' })).status).toBe(200);
    await stage('meanwhile');
    expect((await gm.delete(standIn())).status).toBe(200);
    await backgroundWork.finished();
    await barrier();
    for (const who of WHO) heard[who] = [];
    await stage('after');
  });
  afterAll(async () => {
    clearOffers();
    await prisma.characterStandIn.deleteMany({ where: { campaignId } });
    setState(campaignId, before.fight);
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson(before.wizard) } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: before.tokens } });
  });

  /** What of the wizard's own a member was sent: the held spell and its trigger, the card, the open death save proposals. */
  const own = (at: Stage, who: Who) => {
    const list = live[at][who];
    const order = list.filter(([e]) => e === 'initiative.state').at(-1)?.[1] as Order | undefined;
    return {
      readied: 'readied' in (order?.combatants.find((c) => c.tokenId === 'pc')?.economy ?? {}),
      trigger: JSON.stringify(list).includes(TRIGGER),
      weapon: list.some(([e, p]) => e.startsWith('reaction.') && JSON.stringify(p).includes(WEAPON)),
      card: list.some(([e, p]) => e === 'reaction.offer' && (p as { id: string }).id === opened[at]),
      deathSaves: list.some(([e, p]) => e === 'deathSave.proposals' && (p as { characterId: string }).characterId === wizardId),
    };
  };
  const all = { readied: true, trigger: true, weapon: true, card: true, deathSaves: true };
  const none = { readied: false, trigger: false, weapon: false, card: false, deathSaves: false };

  it.each(STAGES)('%s: the player reads it all', (at) => expect(own(at, 'alice')).toEqual(all));
  it.each(STAGES)('%s: the stand-in reads it only while standing in', (at) => expect(own(at, 'carl')).toEqual(at === 'meanwhile' ? all : none));
  it.each(STAGES)('%s: the others read none of it, and no member anything of the hidden creature', (at) => {
    for (const who of ['bob', 'spec'] as const) expect(own(at, who)).toEqual(none);
    for (const who of MEMBERS) expect(found(JSON.stringify(live[at][who]), HIDDEN_FORMS)).toEqual([]);
  });
  it('the DM reads the hidden creature on the card, so its absence is meaningful', () => {
    expect(JSON.stringify(live.meanwhile.gm)).toContain(HIDDEN_NAME);
  });
  it('the stand-in\'s sheet and character list are those of any member again', async () => {
    const carl = request.agent(app);
    expect((await carl.post('/api/auth/login').send({ email: email('carl'), password: TEST_PASSWORD })).status).toBe(200);
    expect((await carl.put(`/api/characters/${wizardId}`).send({ data: before.wizard })).status).toBe(403);
  });
});

/**
 * A member who goes in the middle of a fight (services/characterLeaving.ts, campaignMembers.ts): made a spectator, leaving, or
 * removed. Dana's Doran holds the orc in a spell, and by one the DM hides the hidden creature; its card for that creature's
 * attack is open, in the DM's words with its name. What the others and Dana are sent is the same with the hidden hold as without.
 */
describe.each(['is made a spectator', 'leaves', 'is removed'] as const)('a member with an open card and a held effect who %s', (way) => {
  const HOLD = `Umbral Grip ${runId}`;
  const SECRET_HOLD = `Unseen Grip ${runId}`;
  type Heard = Array<[string, unknown]>;
  interface Told { all: Record<Who, Heard>; dana: Heard; late: Heard; answers: Reply[] }
  const told = {} as Record<'with' | 'without', Told>;
  const people: string[] = [];
  let before: { tokens: Prisma.InputJsonValue; fight: ReturnType<typeof getState> };

  async function run(hiddenHold: boolean): Promise<Told> {
    const user = await createTestUser({ email: email(`dana-${people.length}-${randomUUID().slice(0, 4)}`), displayName: 'Sweep dana' });
    people.push(user.id);
    const doran = (await prisma.character.create({ data: { userId: user.id, campaignId, name: 'Doran', gameSystem: 'FIFTH_EDITION', data: toJson(sheet('Doran')) } })).id;
    await prisma.campaignMembership.create({ data: { userId: user.id, campaignId, role: 'PLAYER', characterIds: [doran] } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([...tokens(),
      { ...base, id: 'dana', name: 'Doran', position: { x: 5, y: 5 }, characterId: doran, controlledBy: user.id, type: 'player', hp: null }]) } });
    const entry = (tokenId: string, characterId: string | null = null) => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type: 'npc' as const, disposition: null, characterId });
    setState(campaignId, { active: true, round: 1, currentTokenId: 'orc', combatants: [entry('orc'), entry('dana', doran), entry('bob', bobPcId), entry(HIDDEN_TOKEN)] });
    const hold = (name: string, targetTokenId: string, hidden: boolean) => prisma.activeEffect.create({ data: {
      campaignId, targetTokenId, hidden, sourceCharacterId: doran, concentrationOf: doran, effect: toJson({ name, source: { kind: 'spell', name }, modifiers: [{ kind: 'bonus', target: 'ac', amount: -1 }] }),
    } });
    const shown = await hold(HOLD, 'orc', false);
    if (hiddenHold) await hold(SECRET_HOLD, HIDDEN_TOKEN, true);

    const all: Heard = [];
    const client = await server.connectClient(await server.loginAs(user.id));
    client.onAny((event: string, payload: unknown) => { all.push([event, payload]); });
    const joined = new Promise<void>((resolve) => { client.once('authenticated', () => resolve()); });
    client.emit('authenticate', { campaignId });
    await joined;
    const card = await offerReaction(getSocketInstance(), campaignId, { controlledBy: user.id }, {
      kind: 'opportunityAttack', reactorTokenId: 'dana', mapId, reactorName: 'Doran', triggerTokenId: null, triggerName: null, text: 'A creature leaves your reach.', mode: 'auto',
    }, null, undefined, undefined, { triggerTokenId: HIDDEN_TOKEN, triggerName: HIDDEN_NAME, text: `${HIDDEN_NAME} leaves its reach.` });
    await until(() => all.some(([e]) => e === 'reaction.offer'), 'Dana\'s card');
    await barrier();
    await until(() => all.some(([, p]) => /barrier/.test(JSON.stringify(p))), 'the barrier on Dana\'s socket');
    const early = all.splice(0);
    for (const who of WHO) heard[who] = [];

    const gm = request.agent(app);
    const own = request.agent(app);
    const signIn = async (agent: typeof gm, address: string) => expect((await agent.post('/api/auth/login').send({ email: address, password: TEST_PASSWORD })).status).toBe(200);
    if (way === 'leaves') {
      await signIn(own, user.email);
      expect((await own.post(`/api/campaigns/${campaignId}/leave`)).status).toBe(200);
    } else {
      await signIn(gm, email('gm'));
      const member = `/api/campaigns/${campaignId}/members/${user.id}`;
      expect((await (way === 'is removed' ? gm.delete(member) : gm.put(`${member}/role`).send({ role: 'SPECTATOR' }))).status).toBe(200);
    }
    await backgroundWork.finished();
    await barrier();
    // What Dana still tries: the card, the hold, the creature's turn. Her own answers come last on her socket.
    const answers: Reply[] = [];
    for (const [event, payload] of [
      ['reaction.resolve', { id: card!.id, choice: 'use' }], ['effect.end', { id: shown.id }], ['economy.use', { tokenId: 'dana', action: 'dodge' }],
    ] as const) answers.push((await client.timeout(10000).emitWithAck(event, payload)) as Reply);
    const result: Told = { all: Object.fromEntries(WHO.map((who) => [who, [...heard[who]]])) as Record<Who, Heard>, dana: early, late: [...all], answers };
    client.disconnect();
    clearOffers();
    await prisma.activeEffect.deleteMany({ where: { campaignId, sourceCharacterId: doran } });
    await prisma.character.delete({ where: { id: doran } });
    await prisma.campaignMembership.deleteMany({ where: { campaignId, userId: user.id } });
    return result;
  }

  beforeAll(async () => {
    before = { tokens: (await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens as Prisma.InputJsonValue, fight: getState(campaignId) };
    told.with = await run(true);
    told.without = await run(false);
  });
  afterAll(async () => {
    setState(campaignId, before.fight);
    await prisma.map.update({ where: { id: mapId }, data: { tokens: before.tokens } });
    await prisma.diceRoll.deleteMany({ where: { userId: { in: people } } });
    await cleanupUsers(people);
  });

  const stays = way === 'is made a spectator';
  const names = (list: Heard) => list.map(([e]) => e);
  const holds = (list: Heard) => (list.filter(([e]) => e === 'effects.state').at(-1)?.[1] as { effects: Array<{ effect: { name: string } }> } | undefined)?.effects.map((e) => e.effect.name) ?? [];

  it('the DM reads both holds, and the card as closed only where nobody plays the creature any more', () => {
    expect(holds(told.with.all.gm)).toEqual(stays ? expect.arrayContaining([HOLD, SECRET_HOLD]) : expect.not.arrayContaining([HOLD, SECRET_HOLD]));
    expect(names(told.with.all.gm).includes('reaction.resolved')).toBe(!stays);
  });

  it.each(MEMBERS)('%s learns that the shown hold ended or stands, and nothing of the hidden creature or the card', (who) => {
    const sent = told.with.all[who];
    expect(holds(sent).includes(HOLD)).toBe(stays);
    const text = JSON.stringify(sent);
    expect(found(text, HIDDEN_FORMS)).toEqual([]);
    expect(text).not.toContain(SECRET_HOLD);
    expect(names(sent).filter((e) => e.startsWith('reaction.') || e === 'effect.hook')).toEqual([]);
    // As many sends, of the same kinds, as where the DM hides nothing.
    expect(names(sent).sort()).toEqual(names(told.without.all[who]).sort());
  });

  it('Dana was offered the card without the creature\'s name, and is sent no more of the fight than a spectator, or nothing', () => {
    const { dana, late, answers } = told.with;
    expect(names(dana)).toContain('reaction.offer');
    for (const list of [dana, late]) {
      expect(found(JSON.stringify(list), HIDDEN_FORMS)).toEqual([]);
      expect(JSON.stringify(list)).not.toContain(SECRET_HOLD);
    }
    expect(names(late).filter((e) => e.startsWith('reaction.'))).toEqual([]);
    expect(answers.map((a) => a.ok)).toEqual([false, false, false]);
    expect(answers).toEqual(told.without.answers);
    if (stays) expect(names(late)).toContain('campaign.role.changed');
    // Out of the campaign: the one word why, and what goes to her account wherever she is.
    else expect(names(late).filter((e) => !['campaign.access.revoked', 'roster.updated'].includes(e))).toEqual([]);
  });
});

/**
 * What this turn has opened (services/turnCosts.ts openBonuses): the DM and the creature's own player read `open`, nobody else;
 * the events behind it reach nobody, and one that came of a creature its player is not sent the DM alone.
 */
describe('bonus action attacks opened on the turn of a hidden creature, a visible one, Bob\'s and Alice\'s own', () => {
  type Order = { combatants: Array<{ tokenId: string; economy: Record<string, unknown> }> };
  const KEYS = ['open', 'events', 'straight'];
  const live = {} as Record<Who, Array<[string, unknown]>>;
  let before: ReturnType<typeof getState>;
  const hook = (feature: string) => ({ feature, on: 'hit' as const, unlock: { do: 'attack' as const } });
  const economy = () => ({
    action: true, bonus: false, reaction: false, movementFt: 0, straight: { step: { x: 1, y: 0 }, feet: 10, at: { x: 1, y: 1 }, acts: 0 },
    events: [
      { id: 'seen', on: ['attackAction' as const, 'hit' as const], hooks: [hook('Test Feat')] },
      { id: 'unseen', on: ['attackAction' as const, 'hit' as const], hidden: ['hit' as const], hooks: [hook('Test Secret')] },
    ],
  });

  beforeAll(async () => {
    before = getState(campaignId);
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()) } });
    await barrier();
    for (const who of WHO) heard[who] = [];
    const ALL = ['pc', 'bob', 'orc', HIDDEN_TOKEN];
    for (const acting of ALL) {
      setState(campaignId, { ...before, active: true, round: 8, currentTokenId: acting, combatants: ALL.map((tokenId) => ({ ...before.combatants[0], tokenId, mapId, name: tokenId, characterId: null, economy: economy() })) });
      expect(await ask('gm', 'economy.set', { tokenId: acting, patch: { reaction: true } })).toMatchObject({ ok: true });
      if (acting === 'pc') expect(await ask('alice', 'economy.set', { tokenId: 'pc', patch: { reaction: false } })).toMatchObject({ ok: true });
      await until(() => of('gm', 'initiative.state').some((p) => !!(p as Order).combatants.find((c) => c.tokenId === acting)?.economy.open), `what is open to ${acting}`);
    }
    await barrier();
    for (const who of WHO) live[who] = [...heard[who]];
  });
  afterAll(() => { setState(campaignId, before); });

  const told = (who: Who) => [...new Set(live[who].filter(([e]) => e === 'initiative.state')
    .flatMap(([, p]) => (p as Order).combatants.filter((c) => KEYS.some((k) => k in c.economy)).map((c) => c.tokenId)))].sort();

  it('tells the GM of each, the unseen one too, so its absence below is meaningful', () => {
    expect(told('gm')).toEqual(['pc', 'bob', 'orc', HIDDEN_TOKEN].sort());
    expect(JSON.stringify(live.gm)).toContain('Test Secret');
  });

  it.each(MEMBERS)('%s is told only what their own creature has open, never by what', (who) => {
    expect(told(who)).toEqual(who === 'alice' ? ['pc'] : who === 'bob' ? ['bob'] : []);
    const text = JSON.stringify(live[who]);
    for (const secret of ['Test Secret', '"events"', '"straight"', '"hidden"']) expect(text).not.toContain(secret);
    expect(text.includes('Test Feat')).toBe(who === 'alice' || who === 'bob');
    expect(live[who].filter(([e]) => e === 'initiative.state').length).toBeGreaterThan(0);
  });
});

/**
 * Holy water (services/thrownFlasks.ts) hurts by the creature's type, which is the DM's to know: thrown at a creature of
 * another type and at one of none it reads as an immunity, and nothing says why. What a flask leaves on a creature the
 * members are not sent reaches none of them.
 */
describe('flasks thrown by Alice, at a creature with a type, at one without, and at a hidden one', () => {
  const live = {} as Record<Who, Array<[string, unknown]>>;
  let before: ReturnType<typeof getState>;
  let sheet: unknown;
  const ids: Record<'typed' | 'untyped' | 'hidden', string> = { typed: '', untyped: '', hidden: '' };

  beforeAll(async () => {
    before = getState(campaignId);
    clearState(campaignId);
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    const { data } = await prisma.character.findUniqueOrThrow({ where: { id: wizardId } });
    sheet = data;
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson({ ...(data as object), inventory: [{ name: 'Holy Water', quantity: 5 }, { name: 'Oil', quantity: 5 }] }) } });
    const stand = (statBlock: object) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().map((t) => (t.id === 'orc' ? { ...t, position: { x: 3, y: 2 }, statBlock } : t))) } });
    await barrier();
    for (const who of WHO) heard[who] = [];
    const lob = async (who: Who, name: string, targetTokenId: string) => {
      const { ok, eventId } = await ask(who, 'combat.request', { kind: 'attack', mapId, actorTokenId: 'pc', targetTokenId, roll: { expression: '1d1+109' }, weapon: { name } });
      expect(ok).toBe(true);
      await ask('gm', 'combat.apply', { eventId });
      return eventId!;
    };
    await stand(block);
    ids.typed = await lob('alice', 'Holy Water', 'orc');
    await stand({ ...block, creatureType: undefined });
    ids.untyped = await lob('alice', 'Holy Water', 'orc');
    ids.hidden = await lob('gm', 'Oil', HIDDEN_TOKEN);
    await barrier();
    for (const who of WHO) live[who] = [...heard[who]];
  });
  afterAll(async () => {
    setState(campaignId, before);
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson(sheet) } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()) } });
  });
  const lastOf = (who: Who, id: string) => combatEvents(live[who], id).at(-1);

  it('tells the GM the reason and the oil, so their absence below is meaningful', () => {
    expect(lastOf('gm', ids.typed)).toMatchObject({ flask: 'holyWater', targets: [{ damage: { amount: 0 }, followUps: [{ name: 'Holy Water', result: 'notFor' }] }] });
    expect(lastOf('gm', ids.untyped)).toMatchObject({ targets: [{ damage: { amount: 0 }, followUps: [{ result: 'byHand', notes: [expect.stringContaining('type is not known')] }] }] });
    expect(JSON.stringify(live.gm.filter(([e]) => e === 'effects.state'))).toContain('Covered in Oil');
  });

  it.each(MEMBERS)('%s reads neither the type nor a reason, the same of both creatures, and nothing of the hidden one', (who) => {
    const text = JSON.stringify(live[who].filter(([e]) => e !== 'character.updated'));
    for (const word of ['humanoid', 'undead', 'fiend', 'notFor', 'byHand', 'followUps', '"flask"', '"oil"', 'Covered in Oil']) expect(text).not.toContain(word);
    const shape = (id: string) => {
      const event = lastOf(who, id);
      return event && { stage: event.stage, keys: Object.keys(event).sort(), targets: event.targets.map((t) => ({ ...t, creature: null })) };
    };
    expect(shape(ids.typed)).toBeTruthy();
    expect(shape(ids.typed)).toEqual(shape(ids.untyped));
  });
});

/** Alice's character in Bob's hands, ammunition only suggested (services/itemUse.ts offerShot): what its quiver holds is Alice's and the DM's. */
describe('an arrow offered for the shot of a character another player controls', () => {
  const live = {} as Record<Who, Array<[string, unknown]>>;
  let before: ReturnType<typeof getState>;
  let sheet: unknown;
  let automation: unknown;
  const answers: unknown[] = [];

  beforeAll(async () => {
    before = getState(campaignId);
    clearState(campaignId);
    sheet = (await prisma.character.findUniqueOrThrow({ where: { id: wizardId } })).data;
    automation = (await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId } })).automation;
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: toJson({ ...(automation as object | null), ammoCharges: 'suggest' }) } });
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson({ ...(sheet as object), inventory: [{ name: 'Shortbow', equipped: true }, { name: 'Arrows', quantity: 7 }] }) } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().map((t) => (t.id === 'pc' ? { ...t, controlledBy: ids.bob } : t))) } });
    await barrier();
    for (const who of WHO) heard[who] = [];
    answers.push(await ask('bob', 'combat.request', { kind: 'attack', mapId, actorTokenId: 'pc', targetTokenId: 'orc', roll: { expression: '1d1+1' }, weapon: { name: 'Shortbow' }, weaponAttack: { range: 80, properties: ['ammunition'] } }));
    answers.push(await ask('bob', 'dice.roll', { expression: '1d1+1', kind: 'attack', purpose: 'Shortbow Attack', tokenId: 'pc', mapId, shot: { characterId: wizardId, attack: 'Shortbow' } }));
    for (let i = 0; i < 40 && heard.gm.filter(([e]) => e === 'ammo.offer').length < 2; i++) await new Promise((r) => setTimeout(r, 25));
    await barrier();
    for (const who of WHO) live[who] = [...heard[who]];
  });
  afterAll(async () => {
    setState(campaignId, before);
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: toJson(automation) } });
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson(sheet) } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()) } });
  });

  it.each(['gm', 'alice'] as Who[])('%s is offered it, for the attack and for the plain roll', (who) => {
    const offer = { id: expect.any(String), characterId: wizardId, characterName: expect.any(String), ownerId: ids.alice, attack: 'Shortbow', ammoName: 'Arrows', left: 7 };
    expect(live[who].filter(([e]) => e === 'ammo.offer').map(([, p]) => p)).toEqual([offer, offer]);
  });

  it.each(['bob', 'carl', 'spec'] as Who[])('%s reads nothing of it', (who) => {
    expect(JSON.stringify(live[who])).not.toMatch(/arrows|ammo/i);
  });

  it('nor do the answers to who attacked', () => {
    for (const answer of answers) expect(answer).toMatchObject({ ok: true });
    expect(JSON.stringify(answers)).not.toMatch(/arrows|ammo/i);
  });
});

/**
 * A hidden creature sneaks up on the players (services/stealth.ts): the GM rolls its Stealth, compares it and asks who is
 * surprised. No member is sent anything of it, live, in an answer, in the history or in the players' AI summary; Alice's own
 * Stealth is hers and the GM's.
 */
describe('the Stealth of a hidden creature near the players', () => {
  const made4 = { hidden: '', alice: '' };
  const live = {} as Record<Who, Array<[string, unknown]>>;
  type Hidden = { tokenId: string; opponents: Array<{ tokenId: string; passive: number | null }> };
  let compared: Reply & { hidden?: Hidden[] };
  let suggested: Reply & { surprised?: string[]; unknown?: string[] };
  let before: ReturnType<typeof getState>;

  beforeAll(async () => {
    before = getState(campaignId);
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()), lightingEnabled: false, wallSegments: toJson([]) } });
    const place = (tokenId: string) => ({ ...before.combatants[0], tokenId, mapId, name: tokenId, characterId: null });
    setState(campaignId, { ...before, combatants: ['pc', 'bob', HIDDEN_TOKEN].map(place) });
    await barrier();
    for (const who of WHO) heard[who] = [];
    const roll = async (who: Who, tokenId: string) => {
      const answer = await ask(who, 'stealth.roll', { tokenId }) as Reply & { rollId?: string };
      expect(answer).toMatchObject({ ok: true });
      return answer.rollId!;
    };
    made4.hidden = await roll('gm', HIDDEN_TOKEN);
    made4.alice = await roll('alice', 'pc');
    compared = await ask('gm', 'stealth.compare', {}) as typeof compared;
    suggested = await ask('gm', 'surprise.suggest', {}) as typeof suggested;
    await barrier();
    for (const who of WHO) live[who] = [...heard[who]];
  });
  afterAll(async () => {
    await ask('gm', 'stealth.clear', {});
    setState(campaignId, before);
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()) } });
  });

  const rollsIn = (who: Who) => live[who].filter(([e]) => e.startsWith('dice.rolled')).map(([, p]) => (p as { id: string }).id).filter((id) => Object.values(made4).includes(id));

  it('reaches the GM whole, so its absence below is meaningful', () => {
    expect(rollsIn('gm').sort()).toEqual(Object.values(made4).sort());
    expect(JSON.stringify(live.gm)).toContain(HIDDEN_TOKEN);
    expect(compared.hidden!.find((h) => h.tokenId === HIDDEN_TOKEN)!.opponents).toEqual([
      expect.objectContaining({ tokenId: 'pc', passive: 11 }), expect.objectContaining({ tokenId: 'bob', passive: 11 }),
    ]);
    expect(suggested).toMatchObject({ ok: true, unknown: [] });
  });

  it.each(MEMBERS)('%s is sent nothing but the barrier, and Alice her own total', (who) => {
    const rest = live[who].filter(([e, p]) => !(e === 'dice.rolled' && String((p as { label?: string }).label).startsWith('barrier')));
    expect(rest.map(([e]) => e).sort()).toEqual(who === 'alice' ? ['ack:stealth.roll', 'dice.rolled', 'stealth.kept'] : []);
    expect(rollsIn(who)).toEqual(who === 'alice' ? [made4.alice] : []);
    if (who === 'alice') expect(paths(rest.find(([e]) => e === 'ack:stealth.roll')![1]).sort()).toEqual(['ok', 'rollId', 'tokenId', 'total']);
    expect(found(JSON.stringify(live[who]), HIDDEN_FORMS)).toEqual([]);
  });

  it.each(MEMBERS)('%s reads no roll of it in the history or the AI summary', async (who) => {
    const agent = request.agent(app);
    expect((await agent.post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
    const body = (await agent.get(`/api/campaigns/${campaignId}/dice-rolls?limit=100`).expect(200)).body as { rolls: Array<{ id: string }> };
    expect(body.rolls.map((r) => r.id).filter((id) => Object.values(made4).includes(id))).toEqual(who === 'alice' ? [made4.alice] : []);
    expect(found(await visibleLog(campaignId, ids[who], false, new Date(0), new Date()), HIDDEN_FORMS)).toEqual([]);
  });

  it.each(MEMBERS)('%s asking is refused in the same words whether the creature is there or not', async (who) => {
    for (const event of ['stealth.roll', 'stealth.clear']) {
      const there = await ask(who, event, { tokenId: HIDDEN_TOKEN });
      expect(there.ok).toBe(false);
      expect(await ask(who, event, { tokenId: `nobody-${runId}` })).toEqual(there);
    }
    for (const event of ['stealth.compare', 'surprise.suggest']) expect(await ask(who, event, {})).toEqual({ ok: false, error: expect.stringMatching(/^Only the DM/) });
  });
});

/** The switches a prompt offers (model.ts `situation`) are the asked player's own, and one of an effect the DM hid is in nobody's. */
describe('a check the DM asks for, with a switch of a feature and one of a hidden effect', () => {
  const offered: Record<Who, string> = {} as Record<Who, string>;
  const gives = (name: string) => ({ name, source: { kind: 'feature' as const, name }, modifiers: [{ kind: 'situation' as const, on: { kind: 'check' as const, ability: 'int' as const, skill: 'history' }, does: 'adv' as const, text: 'about old stonework' }] });

  beforeAll(async () => {
    const put = (name: string, hidden: boolean) => prisma.activeEffect.create({ data: { campaignId, targetCharacterId: wizardId, effect: toJson(gives(name)), hidden } });
    const rows = [await put('Open Lore', false), await put('Kept Lore', true)];
    try {
      await barrier();
      for (const who of WHO) heard[who] = [];
      const reply = await ask('gm', 'check.request', { targets: [{ characterId: wizardId }, { characterId: bobPcId }], check: { kind: 'skill', skill: 'history' } }) as Reply & { request: { requestId: string } };
      expect(reply).toMatchObject({ ok: true });
      await barrier();
      for (const who of WHO) offered[who] = JSON.stringify(heard[who].filter(([e]) => e === 'check.prompt'));
      await ask('gm', 'check.close', { requestId: reply.request.requestId, withdraw: true });
      await barrier();
    } finally {
      await prisma.activeEffect.deleteMany({ where: { id: { in: rows.map((r) => r.id) } } });
    }
  });

  it('offers her player the open one alone', () => {
    expect(offered.alice).toContain('Open Lore');
    expect(offered.alice).not.toContain('Kept Lore');
  });

  it.each(MEMBERS.filter((who) => who !== 'alice'))('%s is offered neither', (who) => { expect(offered[who]).not.toMatch(/Lore|offers|d20Told/); });
});

/**
 * The party sneaks past a hidden creature that hides too (services/partyStealth.ts): the DM asks the players' characters, rolls for the
 * creature and for Brannoc, and stops the party. Alice reads her own total and nothing else; the others read no total at all, and
 * nobody anything of the creature, live, on a page opened later or in the history.
 */
describe('the party sneaking, and a hidden creature with it', () => {
  const live = {} as Record<Who, Array<[string, unknown]>>;
  const OWN_TOTAL = 27;
  const BOB_TOTAL = 26;
  const TOTALS: Forms = { alice: new RegExp(`"total":${OWN_TOTAL}\\b`), bob: new RegExp(`"total":${BOB_TOTAL}\\b`) };
  let made: Reply & { rolls?: Array<{ tokenId: string; rollId: string }> };
  let rollIds: { alice: string; bob: string; hidden: string };

  beforeAll(async () => {
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()), lightingEnabled: false, wallSegments: toJson([]) } });
    await barrier();
    for (const who of WHO) heard[who] = [];
    const { request: r } = await ask('gm', 'stealth.ask.party', {}) as Reply & { request: { requestId: string; creatures: Array<{ creatureId: string; tokenId: string }> } };
    const answer = async (who: Who, tokenId: string, total: number) => (await ask(who, 'check.answer', { requestId: r.requestId, creatureId: r.creatures.find((c) => c.tokenId === tokenId)!.creatureId, typed: { total } }) as Reply & { rollId: string }).rollId;
    const alice = await answer('alice', 'pc', OWN_TOTAL);
    const bob = await answer('gm', 'bob', BOB_TOTAL);
    made = await ask('gm', 'stealth.roll.group', { tokenIds: [HIDDEN_TOKEN], bonus: 5 }) as typeof made;
    rollIds = { alice, bob, hidden: made.rolls![0].rollId };
    for (const who of WHO) sockets[who].emit('reactions.request_state');
    await until(() => of('gm', 'stealth.kept').length >= 4 && of('alice', 'stealth.kept').length >= 2, 'the totals, as rolled and for an opened page');
    await ask('gm', 'stealth.clear', { party: true });
    await ask('gm', 'check.close', { requestId: r.requestId, withdraw: true });
    await barrier();
    for (const who of WHO) live[who] = [...heard[who]];
  });
  afterAll(() => ask('gm', 'stealth.clear', {}));

  it('reaches the GM whole, so its absence below is meaningful', () => {
    expect(found(JSON.stringify(live.gm), TOTALS)).toEqual(['alice', 'bob']);
    expect(live.gm.filter(([e]) => e === 'stealth.kept').map(([, p]) => (p as { tokenId: string }).tokenId)).toContain(HIDDEN_TOKEN);
  });

  it.each(MEMBERS)('%s is sent of Stealth totals only their own', (who) => {
    const stealth = live[who].filter(([e]) => e.startsWith('stealth.'));
    const own = ['stealth.kept', { tokenId: 'pc', mapId, total: OWN_TOTAL }];
    expect(stealth).toEqual(who === 'alice' ? [own, own, ['stealth.ended', { tokenId: 'pc' }]] : []);
    expect(found(JSON.stringify(live[who]), TOTALS)).toEqual(who === 'alice' ? ['alice'] : []);
    expect(found(JSON.stringify(live[who]), HIDDEN_FORMS)).toEqual([]);
    for (const [name, id] of Object.entries(rollIds)) expect({ name, sent: JSON.stringify(live[who]).includes(id) }).toEqual({ name, sent: who === 'alice' && name === 'alice' });
  });

  it.each(MEMBERS)('%s reads no other roll of it in the history or the AI summary', async (who) => {
    const agent = request.agent(app);
    expect((await agent.post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
    const body = (await agent.get(`/api/campaigns/${campaignId}/dice-rolls?limit=100`).expect(200)).body as { rolls: Array<{ id: string }> };
    expect(body.rolls.map((r) => r.id).filter((id) => Object.values(rollIds).includes(id))).toEqual(who === 'alice' ? [rollIds.alice] : []);
    expect(found(await visibleLog(campaignId, ids[who], false, new Date(0), new Date()), HIDDEN_FORMS)).toEqual([]);
  });
});

/**
 * The DM asks for a check (services/rollRequests.ts): the same requests of Aldra and Brannoc three times, the
 * hidden creature and the orc among those asked the second time, missing the DC, and the third, reaching it; Aldra always
 * reaches it and Brannoc misses. Each member is sent the same messages every time, of their own creature alone, the DC only
 * with showDc and the verdict never.
 */
describe('a check the DM asks for, a hidden creature among those asked', () => {
  type Heard = Array<[string, unknown]>;
  const CHECK_DC = 15;
  const CHECK_DC_FORMS: Forms = { 'json dc': new RegExp(`"dc":${CHECK_DC}\\b`) };
  const rounds: Array<Record<Who, Heard>> = [];
  const again: Array<Record<Who, Heard>> = [];
  const PROMPT = ['characterId', 'check.ability', 'check.kind', 'check.skill', 'creatureId', 'label', 'name', 'requestId', 'tokenId'];
  const CHECKS: Record<string, string[]> = {
    'check.prompt': [...PROMPT, 'dc'], 'check.answered': ['creatureId', 'requestId', 'success', 'total'], 'check.over': ['requestId', 'withdrawn'],
  };
  const checks = (list: Heard) => list.filter(([e]) => e.startsWith('check.'));
  /** What was sent with the ids and the dice left out, which differ from one request to the next. */
  const shape = (list: Heard) => checks(list).map(([e, p]) => {
    const { requestId: _id, total, ...rest } = p as Record<string, unknown>;
    return [e, { ...rest, ...(total !== undefined && { total: typeof total }) }];
  });

  beforeAll(async () => {
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()), lightingEnabled: false, wallSegments: toJson([]) } });
    const pcs = [{ characterId: wizardId }, { characterId: bobPcId }];
    const check = { kind: 'skill', skill: 'intimidation', ability: 'str' };
    const hiddenToo = [{ tokenId: HIDDEN_TOKEN }, { tokenId: 'orc' }];
    /** The DM rolls for a creature, the d20 showing this. */
    const roll = async (requestId: string, creatureId: string, face: number) => {
      const random = jest.spyOn(Math, 'random').mockReturnValue((face - 0.5) / 20);
      try { expect(await ask('gm', 'check.answer', { requestId, creatureId })).toMatchObject({ ok: true }); } finally { random.mockRestore(); }
    };
    for (const [others, face] of [[[], 1], [hiddenToo, 1], [hiddenToo, 20]] as const) {
      await barrier();
      for (const who of WHO) heard[who] = [];
      const request = async (extra: object) => {
        const reply = await ask('gm', 'check.request', { targets: [...others, ...pcs], check, dc: CHECK_DC, ...extra }) as Reply & { request: { requestId: string } };
        expect(reply).toMatchObject({ ok: true });
        return reply.request.requestId;
      };
      for (const showDc of [false, true]) {
        // One rolled out by all, the DM rolling for the others; one closed with Alice's roll in; one withdrawn.
        const all = await request({ showDc });
        for (const creatureId of others.length ? [hiddenSheetId, 'orc'] : []) await roll(all, creatureId, face);
        await roll(all, wizardId, 20);
        await roll(all, bobPcId, 1);
        const closed = await request({ showDc });
        await roll(closed, wizardId, 20);
        expect(await ask('gm', 'check.close', { requestId: closed })).toMatchObject({ ok: true });
        expect(await ask('gm', 'check.close', { requestId: await request({ showDc }), withdraw: true })).toMatchObject({ ok: true });
      }
      await barrier();
      rounds.push(Object.fromEntries(WHO.map((who) => [who, [...heard[who]]])) as Record<Who, Heard>);
      // One left open while every page loads again.
      const open = await request({});
      await barrier();
      for (const who of WHO) { heard[who] = []; sockets[who].emit('reactions.request_state'); }
      await until(() => (['gm', 'alice', 'bob'] as const).every((who) => checks(heard[who]).length > 0), 'the open request again');
      await barrier();
      again.push(Object.fromEntries(WHO.map((who) => [who, [...heard[who]]])) as Record<Who, Heard>);
      expect(await ask('gm', 'check.close', { requestId: open, withdraw: true })).toMatchObject({ ok: true });
    }
    await barrier();
  });

  it('reaches the GM whole, so its absence below is meaningful', () => {
    const text = JSON.stringify(rounds[1].gm);
    // A creature with a sheet goes by the sheet's name.
    expect(found(text, HIDDEN_FORMS)).toEqual(['sheet name', 'token id']);
    expect(found(text, CHECK_DC_FORMS)).toEqual(every(CHECK_DC_FORMS));
    const verdicts = rounds.map((round) => round.gm.filter(([e, p]) => e === 'check.state' && (p as { status: string }).status === 'done').map(([, p]) => (p as { verdict: string }).verdict));
    expect(verdicts).toEqual([['success', 'success'], ['failure', 'failure'], ['success', 'success']]);
  });

  /** The part without showDc, and the part with it. */
  const halves = (list: Heard): [Heard, Heard] => {
    const events = checks(list);
    const at = events.findIndex(([e, p]) => e === 'check.prompt' && 'dc' in (p as object));
    return at < 0 ? [events, []] : [events.slice(0, at), events.slice(at)];
  };

  it.each(MEMBERS)('%s is sent the same whether the hidden creature was asked too or not, and however it did', (who) => {
    for (const round of rounds.slice(1)) expect(shape(round[who])).toEqual(shape(rounds[0][who]));
    expect(shape(again[1][who])).toEqual(shape(again[0][who]));
    const rolls = (list: Heard) => list.filter(([e]) => e.startsWith('dice.rolled')).map(([e, p]) => [e, (p as { characterName: string }).characterName, (p as { purpose: string }).purpose]);
    expect(rolls(rounds[1][who])).toEqual(rolls(rounds[0][who]));
    for (const list of [rounds[1][who], rounds[2][who], again[1][who]]) {
      expect(found(JSON.stringify(list), { ...HIDDEN_FORMS, sheet: new RegExp(hiddenSheetId) })).toEqual([]);
      // The orc's turn is on every public roll of this fight, so it is looked for in these messages alone.
      expect(JSON.stringify(checks(list))).not.toMatch(/"orc"/i);
      expect(outsideAllowlist(checks(list), merged(CHECKS))).toEqual([]);
    }
  });

  it.each(MEMBERS)('%s hears of their own creature alone, and of the DC only with showDc, of the verdict never', (who) => {
    const own = who === 'alice' ? wizardId : who === 'bob' ? bobPcId : null;
    const events = checks(rounds[1][who]);
    if (!own) { expect([...events, ...checks(again[1][who])]).toEqual([]); return; }
    expect(new Set(events.flatMap(([, p]) => (p as { creatureId?: string }).creatureId ?? []))).toEqual(new Set([own]));
    for (const round of rounds) {
      const [kept, shown] = halves(round[who]);
      expect(shown.length).toBeGreaterThan(0);
      expect(found(JSON.stringify(kept), CHECK_DC_FORMS)).toEqual([]);
      expect(kept.filter(([, p]) => 'success' in (p as object))).toEqual([]);
      expect(JSON.stringify([...kept, ...shown])).not.toContain('verdict');
      expect(shown.filter(([e]) => e === 'check.answered').every(([, p]) => (p as { success: boolean }).success === (who === 'alice'))).toBe(true);
    }
    // Over with their own answer: the message after it.
    const events1 = checks(rounds[1][who]);
    expect(events1.flatMap(([e], n) => (e === 'check.answered' ? [events1[n + 1]?.[0]] : [])).every((e) => e === 'check.over')).toBe(true);
    expect(checks(again[1][who]).map(([e, p]) => [e, paths(p).sort()])).toEqual([['check.prompt', PROMPT]]);
  });

  it.each(MEMBERS)('%s answering for it is refused in the same words whether it was asked or not', async (who) => {
    const { request } = await ask('gm', 'check.request', { targets: [{ tokenId: HIDDEN_TOKEN }, { characterId: wizardId }], check: { kind: 'ability', ability: 'str' } }) as Reply & { request: { requestId: string } };
    const there = await ask(who, 'check.answer', { requestId: request.requestId, creatureId: hiddenSheetId });
    expect(there.ok).toBe(false);
    expect(await ask(who, 'check.answer', { requestId: request.requestId, creatureId: `nobody-${runId}` })).toEqual(there);
    expect(await ask(who, 'check.answer', { requestId: `nothing-${runId}`, creatureId: hiddenSheetId })).toEqual(there);
    // A second answer too, with the hidden creature still to roll.
    if (who === 'alice') {
      expect(await ask(who, 'check.answer', { requestId: request.requestId, creatureId: wizardId })).toMatchObject({ ok: true });
      expect(await ask(who, 'check.answer', { requestId: request.requestId, creatureId: wizardId })).toEqual(there);
    }
    await ask('gm', 'check.close', { requestId: request.requestId, withdraw: true });
  });
});

/**
 * What a check is for (services/checkPurposes.ts): Aldra and Brannoc are asked for Perception for nothing at all, then to find a hidden
 * trap, a secret door and the hidden creature, each missed and met; then Aldra against the hidden creature's own check, and Aldra takes
 * the Search action in a fight with somebody hiding and with nobody. Each member is sent the same every time.
 */
describe('a check that finds something hidden, and one with nothing to find', () => {
  type Heard = Array<[string, unknown]>;
  const DOOR = randomUUID();
  const LABEL = `Needle trap ${runId}`;
  const FIND = 21;
  const FORMS: Forms = { ...HIDDEN_FORMS, 'its name': new RegExp(LABEL), 'the door': /secretDoor|"wallId"/, 'a dc': /Dc":21\b|"dc":21\b/, 'what it is for': /"purpose":\{|"(outcome|against|creatures|ask)"/ };
  const asked: Array<{ name: string } & Record<Who, Heard>> = [];
  const searched: Array<Record<Who, Heard> & { reply: Reply }> = [];
  let trapId = '';
  let before: ReturnType<typeof getState>;
  const shape = (list: Heard) => list.filter(([e]) => !e.startsWith('ack:')).map(([e, p]) => [e, JSON.parse(JSON.stringify(p), (key, v: unknown) => (['requestId', 'id', 'timestamp', 'rollId', 'turnId'].includes(key) ? 0 : v)) as unknown]);
  const listen = async (run: () => Promise<unknown>) => {
    await backgroundWork.finished();
    await barrier();
    for (const who of WHO) heard[who] = [];
    await run();
    await backgroundWork.finished();
    // The sockets have what was sent before this is answered.
    for (const who of WHO) await ask(who, 'check.close', {});
    return Object.fromEntries(WHO.map((who) => [who, heard[who].filter(([e]) => e !== 'ack:check.close' && e !== 'error')])) as Record<Who, Heard>;
  };
  const showing = async <T>(face: number, run: () => Promise<T>): Promise<T> => {
    const random = jest.spyOn(Math, 'random').mockReturnValue((face - 0.5) / 20);
    try { return await run(); } finally { random.mockRestore(); }
  };

  beforeAll(async () => {
    before = getState(campaignId);
    const { automation } = await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { ...(automation as object), standardActions: 'auto' } } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()), lightingEnabled: false, wallSegments: toJson([{ id: DOOR, x1: 300, y1: 400, x2: 300, y2: 500, type: 'door-closed', secret: true, findDc: FIND }]) } });
    const placed = await ask('gm', 'area:add', { mapId, area: { kind: 'trigger', shape: 'cube', sizeFt: 5, anchorX: 475, anchorY: 75, label: LABEL, damage: '1d4', damageType: 'piercing', hiddenFromPlayers: true, onceOnly: false, detectDc: FIND } });
    expect(placed).toMatchObject({ ok: true });
    trapId = placed.id!;
    setState(campaignId, { ...before, active: false });
    await showing(10, () => ask('gm', 'stealth.roll', { tokenId: HIDDEN_TOKEN }));
    const pcs = [{ characterId: wizardId }, { characterId: bobPcId }];
    const check = { kind: 'skill', skill: 'perception' };
    for (const [name, purpose] of [
      ['nothing', undefined], ['trap', { kind: 'trap', areaId: trapId }], ['door', { kind: 'secretDoor', mapId, wallId: DOOR }], ['creature', { kind: 'hidden', tokenId: HIDDEN_TOKEN }],
      ['contest', { kind: 'contest', against: { tokenId: HIDDEN_TOKEN }, check: { kind: 'skill', skill: 'stealth' } }],
    ] as const) {
      for (const face of [1, 20]) {
        asked.push({ name: `${name}, a ${face}`, ...(await listen(async () => {
          const reply = await ask('gm', 'check.request', { targets: pcs, check, ...(purpose && { purpose }) }) as Reply & { request: { requestId: string; missing: string[] } };
          expect(reply).toMatchObject({ ok: true });
          const { requestId } = reply.request;
          await showing(face, async () => {
            expect(await ask('alice', 'check.answer', { requestId, creatureId: wizardId })).toMatchObject({ ok: true });
            expect(await ask('bob', 'check.answer', { requestId, creatureId: bobPcId })).toMatchObject({ ok: true });
          });
          // Nothing of the hidden creature may be left open for the next.
          await ask('gm', 'check.close', { requestId });
        })) });
      }
    }
    const place = (tokenId: string) => ({ ...before.combatants[0], tokenId, mapId, name: tokenId, characterId: tokenId === 'pc' ? wizardId : null, economy: undefined });
    for (const hides of [false, true]) {
      if (!hides) await ask('gm', 'stealth.clear', {});
      else await showing(1, () => ask('gm', 'stealth.roll', { tokenId: HIDDEN_TOKEN }));
      setState(campaignId, { ...before, active: true, currentTokenId: 'pc', combatants: [place('pc'), place('bob')] });
      let reply: Reply = { ok: false };
      const list = await listen(async () => { reply = await showing(20, () => ask('alice', 'economy.use', { tokenId: 'pc', action: 'search' })); });
      searched.push({ ...list, reply });
    }
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: toJson(automation) } });
  });
  afterAll(async () => {
    await ask('gm', 'stealth.clear', {});
    setState(campaignId, before);
    await prisma.mapArea.deleteMany({ where: { id: trapId } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()), wallSegments: toJson([]) } });
  });

  it('tells the GM what was found, so its absence below is meaningful', () => {
    const told = (name: string) => JSON.stringify(asked.find((a) => a.name === name)!.gm);
    expect(told('trap, a 20')).toContain(LABEL);
    expect(told('door, a 20')).toContain('"kind":"secretDoor"');
    expect(told('creature, a 20')).toContain(HIDDEN_TOKEN);
    expect(told('contest, a 20')).toContain('"result":');
    expect(JSON.stringify(searched[1].gm)).toMatch(/"found":true/);
    expect(JSON.stringify(searched[0].gm)).toMatch(/Nobody hides/);
  });

  it.each(MEMBERS)('%s is sent the same whatever the check was for and whether it found it', (who) => {
    for (const [i, round] of asked.entries()) {
      expect({ name: round.name, sent: shape(round[who]) }).toEqual({ name: round.name, sent: shape(asked[i % 2][who]) });
      expect({ name: round.name, found: found(JSON.stringify(round[who]), FORMS) }).toEqual({ name: round.name, found: [] });
    }
  });

  it.each(MEMBERS)('%s is sent the same of a search with somebody hiding as of one with nobody', (who) => {
    expect(shape(searched[1][who])).toEqual(shape(searched[0][who]));
    expect(found(JSON.stringify(searched[1][who]), FORMS)).toEqual([]);
    if (who === 'alice') expect(paths(searched[1].reply)).toEqual(paths(searched[0].reply));
  });
});

/**
 * Alice's Perception check that looks at a creature (services/stealth.ts rollCheck), on a dim map: she is told of the light only where
 * she is sent the creature and makes out its square. One hidden, one behind a wall and none at all get the same answer, and nobody
 * else is told what was looked at or why the roll had disadvantage.
 */
describe('a Perception check that looks at what a player is and is not sent', () => {
  const answers = {} as Record<string, Reply & { rollId?: string; reasons?: unknown[]; mode?: string }>;
  const live = {} as Record<Who, Array<[string, unknown]>>;
  /** Sent to her, and under the manual fog. */
  const FOGGED = `mound-${runId}`;
  const UNSENT = [HIDDEN_TOKEN, 'warden', FOGGED, `nobody-${runId}`];
  beforeAll(async () => {
    // Alice (1, 1) and the orc (3, 6) stand in dim light west of the wall; the warden (9, 1) east of it, in dim light too.
    const dim = (id: string, x: number) => ({ id, x, y: 350, brightRadius: 0, dimRadius: 12, color: '#ffffff', enabled: true });
    await prisma.map.update({ where: { id: mapId }, data: {
      tokens: toJson([...tokens(), { ...tokens().find((t) => t.id === 'orc')!, id: FOGGED, name: 'Mound', position: { x: 2, y: 4 } }]), fogEnabled: true, fogData: noFog({ x: 2, y: 4 }),
      lightingEnabled: true, globalIllumination: false, lights: toJson([dim('west', 130), dim('east', 470)]),
      wallSegments: toJson([{ id: 'wall', x1: 300, y1: 0, x2: 300, y2: 600, type: 'wall' }]),
    } });
    await barrier();
    for (const who of WHO) heard[who] = [];
    for (const target of ['orc', ...UNSENT]) answers[target] = await ask('alice', 'check.roll', { tokenId: 'pc', skill: 'perception', targetTokenId: target });
    answers.none = await ask('alice', 'check.roll', { tokenId: 'pc', skill: 'perception' });
    answers.secret = await ask('gm', 'check.roll', { tokenId: 'orc', skill: 'perception', targetTokenId: HIDDEN_TOKEN, secret: true });
    await barrier();
    for (const who of WHO) live[who] = [...heard[who]];
  });
  afterAll(async () => {
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()), fogData: noFog(), lightingEnabled: false, lights: toJson([]), wallSegments: toJson([]) } });
  });
  const rollIn = (who: Who, id?: string) => live[who].find(([e, p]) => e.startsWith('dice.rolled') && (p as { id: string }).id === id)?.[1] as { expression: string; purpose: string; label: string | null } | undefined;

  it('tells her of the light on the orc, so its absence below is meaningful', () => {
    expect(answers.orc).toMatchObject({ ok: true, mode: 'disadvantage', reasons: [{ label: 'Dim light', effect: 'dis' }] });
    expect(rollIn('alice', answers.orc.rollId)).toMatchObject({ expression: '2d20kl1+1' });
    expect(rollIn('gm', answers.secret.rollId)).toBeDefined();
  });

  it.each(UNSENT)('answers for %s as for no target', (target) => {
    const told = ({ total: _t, rollId: _r, ...rest }: Record<string, unknown>) => rest;
    expect(told(answers[target])).toEqual(told(answers.none));
    expect(Object.keys(answers[target])).toEqual(Object.keys(answers.none));
    expect(answers.none).toMatchObject({ ok: true, mode: 'normal', reasons: [] });
    expect(rollIn('alice', answers[target].rollId)).toMatchObject({ expression: '1d20+1', purpose: 'Perception' });
  });

  it.each(MEMBERS)('%s reads no reason, no target and no secret check in the rolls', (who) => {
    const rolls = live[who].filter(([e]) => e !== 'ack:check.roll');
    // Which of two d20s is kept: the dice of any roll with disadvantage.
    const kept20 = { 'dice.rolled': ['breakdown.rolls[].modifier', 'breakdown.rolls[].modifierCount'] };
    expect(outsideAllowlist(rolls, merged(SHARED, kept20, ...(who === 'alice' || who === 'bob' ? [OWN_SHEET] : []), ...(who === 'alice' ? [OWN_TERMS] : [])))).toEqual([]);
    const text = JSON.stringify(rolls);
    for (const kept of ['Dim light', 'Darkness', 'orc', 'warden', HIDDEN_TOKEN, HIDDEN_NAME, FOGGED, 'Mound']) expect(text).not.toContain(kept);
    expect(rollIn(who, answers.secret.rollId)).toBeUndefined();
    if (who !== 'alice') expect(live[who].filter(([e]) => e.startsWith('ack:'))).toEqual([]);
  });

  it.each(MEMBERS)('%s asking for a creature not theirs is refused in the same words whether it is there or not', async (who) => {
    const there = await ask(who, 'check.roll', { tokenId: HIDDEN_TOKEN, skill: 'perception' });
    expect(there.ok).toBe(false);
    expect(await ask(who, 'check.roll', { tokenId: `nobody-${runId}`, skill: 'perception' })).toEqual(there);
  });
});

/**
 * The mode arrow (`roll.mode`, #470): an attack rolled as 2d20kh1. It is part of the roll, so it goes only where the roll
 * goes: the GM, and each member who is sent the event (the actor masked for those sent the target only); a secret event
 * (the GM's and the actor's controller's alone) reaches no member. A copy with a `mode` but no roll total is a leak.
 */
describe('an attack with advantage by a creature some members are not sent', () => {
  type Sent = CombatEventSent & { roll?: { total?: number; mode?: string } };
  // Picked by hand (`settled`): the wall between the two would cancel it otherwise (services/stealth.ts attackSight).
  const ADV = '2d20kh1+5';
  let open = '';
  let secretId = '';
  const copies = (who: Who, id: string) => combatEvents(heard[who], id) as Sent[];
  beforeAll(async () => {
    const at: Record<string, [number, number]> = { pc: [1, 1], bob: [2, 3], orc: [8, 6], warden: [9, 1], [HIDDEN_TOKEN]: [10, 10] };
    await prisma.map.update({
      where: { id: mapId },
      data: {
        tokens: toJson(tokens().map((t) => (at[t.id] ? { ...t, position: { x: at[t.id][0], y: at[t.id][1] } } : t))),
        lightingEnabled: true, globalIllumination: true, wallSegments: toJson([{ id: 'wall', x1: 300, y1: 0, x2: 300, y2: 600, type: 'wall' }]),
      },
    });
    await prisma.campaign.update({ where: { id: campaignId }, data: { playersSeeTargetNumbers: false, automation: { effects: 'suggest', attackDamage: 'suggest' } } });
    await barrier();
    for (const who of WHO) heard[who] = [];
    const asked = await ask('gm', 'combat.request', { ...attack('orc', 'pc', 110), roll: { expression: ADV, settled: true } });
    expect(asked).toMatchObject({ ok: true });
    open = asked.eventId!;
    const secret = await ask('gm', 'combat.request', { ...attack('orc', 'bob', 110, { secret: true }), roll: { expression: ADV, settled: true } });
    expect(secret).toMatchObject({ ok: true });
    secretId = secret.eventId!;
    await until(() => !!last('gm', open)?.roll && !!last('gm', secretId)?.roll, 'the GM\'s two attack rolls');
    await barrier();
  });

  it('is sent to the GM with its mode, and to a member with a roll beside it, so the checks below are meaningful', () => {
    expect((last('gm', open) as Sent).roll?.mode).toBe('advantage');
    expect((last('gm', secretId) as Sent).roll?.mode).toBe('advantage');
    expect(MEMBERS.some((who) => copies(who, open).some((c) => c.roll?.mode === 'advantage'))).toBe(true);
  });

  it.each(MEMBERS)('%s is sent a mode only on a copy that holds the roll, and none of the secret attack', (who) => {
    for (const copy of copies(who, open)) if (copy.roll?.mode !== undefined) expect(typeof copy.roll.total).toBe('number');
    expect(copies(who, secretId)).toEqual([]);
    // The raw text: "advantage" reaches a member only inside the open attack's roll, once per copy (a reaction card's own mode aside).
    const told = heard[who].filter(([e, p]) => e !== 'reaction.offer' && JSON.stringify(p).includes('advantage'));
    for (const [e, p] of told) expect({ e, id: (p as Sent).id, hits: JSON.stringify(p).split('advantage').length - 1 }).toEqual({ e: 'combat.event', id: open, hits: 1 });
  });
});

/**
 * What sight gives an attack (services/stealth.ts attackSight): its reason is the GM's, and an open attack by a hidden creature is
 * rolled without it. A hidden creature's running Spiritual Weapon (`effect.apply` on its own token) reaches no member at all.
 */
describe('an attack at a creature behind a wall, and a hidden creature\'s that would strike unseen', () => {
  const events = { alice: '', hidden: '' };
  const WEAPON = 'Spiritual Weapon';
  let before: { lightingEnabled: boolean; globalIllumination: boolean; wallSegments: unknown; tokens: unknown };

  beforeAll(async () => {
    before = await prisma.map.findUniqueOrThrow({ where: { id: mapId }, select: { lightingEnabled: true, globalIllumination: true, wallSegments: true, tokens: true } });
    const at: Record<string, [number, number]> = { pc: [1, 1], orc: [8, 1], [HIDDEN_TOKEN]: [1, 8] };
    await prisma.map.update({ where: { id: mapId }, data: {
      tokens: toJson(tokens().map((t) => (at[t.id] ? { ...t, position: { x: at[t.id][0], y: at[t.id][1] } } : t))),
      lightingEnabled: false, wallSegments: toJson([{ id: 'wall', x1: 300, y1: -5000, x2: 300, y2: 5000, type: 'wall' }]),
    } });
    await barrier();
    for (const who of WHO) heard[who] = [];
    const [alice, hidden] = [
      await ask('alice', 'combat.request', { ...attack('pc', 'orc', 110), roll: { expression: '1d20+5' } }),
      await ask('gm', 'combat.request', { ...attack(HIDDEN_TOKEN, 'orc', 110, { secret: false }), roll: { expression: '1d20+5' } }),
    ];
    expect([alice, hidden]).toEqual([expect.objectContaining({ ok: true }), expect.objectContaining({ ok: true })]);
    Object.assign(events, { alice: alice.eventId, hidden: hidden.eventId });
    expect(await ask('gm', 'effect.apply', { targets: [{ tokenId: HIDDEN_TOKEN }], sourceTokenId: HIDDEN_TOKEN, hidden: true, effect: spellEffectFor(WEAPON, [], 2) })).toMatchObject({ ok: true });
    await until(() => !!last('gm', events.alice)?.roll && !!last('gm', events.hidden)?.roll, 'both rolls');
    await barrier();
  });
  afterAll(async () => {
    await prisma.activeEffect.deleteMany({ where: { campaignId, targetTokenId: HIDDEN_TOKEN } });
    await prisma.map.update({ where: { id: mapId }, data: { lightingEnabled: before.lightingEnabled, globalIllumination: before.globalIllumination, wallSegments: toJson(before.wallSegments), tokens: toJson(before.tokens) } });
  });

  it('the GM reads why, and that nothing was counted for the hidden one', () => {
    expect((last('gm', events.alice) as CombatEventSent).targets[0].byTraits).toEqual([expect.stringMatching(/does not see the target/), expect.stringMatching(/does not see the attacker/)]);
    expect((last('gm', events.hidden) as CombatEventSent).targets[0].byTraits).toBeUndefined();
    expect(JSON.stringify(heard.gm)).toContain(WEAPON);
  });

  it.each(MEMBERS)('%s is told no reason, no hidden creature and nothing of its spell', (who) => {
    const text = JSON.stringify(heard[who]);
    expect(text).not.toMatch(/byTraits|does not see/);
    expect(text).not.toContain(WEAPON);
    expect(found(text, HIDDEN_FORMS)).toEqual([]);
  });
});

/**
 * The count of turns a combat event's actor had begun when it was made (`actorTurnsBegun`, for pushGrants.ts
 * casterTurnBegan): stored with the event and the GM's, never a member's, so no player is told when a creature's turn began.
 */
describe('the count of turns a combat event\'s actor had begun', () => {
  const counted = (who: Who) => firstStretch[who].filter(([e, p]) => e === 'combat.event' && (p as { actorTurnsBegun?: number }).actorTurnsBegun !== undefined);

  it('reaches the GM, so its absence below is meaningful', () => {
    expect(counted('gm').length).toBeGreaterThan(0);
  });

  it.each(MEMBERS)('%s is sent it on no combat event', (who) => {
    expect(counted(who)).toEqual([]);
  });
});

/**
 * A weapon attack named by its weapon (`weapon.name`, services/combatEvents.ts): the GM's open one on Bob, the GM's
 * secret one on Bob and Alice's secret one on the orc. A weapon's name is sent as a spell's is: with the event, so a
 * secret event's weapon reaches the GM and the actor's controller only (Alice her own), in no form to anyone else, live
 * or in the dice history (its rolls are labelled with it).
 */
describe('a weapon attack named by its weapon, two of them secret, one by a creature the players are not sent', () => {
  const OPEN_WEAPON = `Scimitar ${runId}`;
  const GM_SECRET_WEAPON = `Venom blade ${runId}`;
  const ALICE_SECRET_WEAPON = `Moon sickle ${runId}`;
  const MASKED_WEAPON = `Shade claw ${runId}`;
  const armed = {} as Record<Who, Array<[string, unknown]>>;
  const made2 = { open: '', gmSecret: '', aliceSecret: '', masked: '' };
  /** The one path this stretch adds for a player: the weapon's name, on an event they are sent; and the masked actor's placeholder flag (combatEventView.ts, as before). */
  const ALLOWED_WEAPON: Record<string, string[]> = { 'combat.event': ['weapon.name', 'actor.masked'] };
  beforeAll(async () => {
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()), lightingEnabled: false, wallSegments: toJson([]) } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { playersSeeTargetNumbers: false, automation: { effects: 'suggest', attackDamage: 'suggest' } } });
    await barrier();
    for (const who of WHO) heard[who] = [];
    const open = await ask('gm', 'combat.request', attack('orc', 'bob', 2, { weapon: { name: OPEN_WEAPON } }));
    const gmSecret = await ask('gm', 'combat.request', attack('orc', 'bob', 2, { weapon: { name: GM_SECRET_WEAPON }, secret: true }));
    const aliceSecret = await ask('alice', 'combat.request', attack('pc', 'orc', 110, { weapon: { name: ALICE_SECRET_WEAPON }, secret: true }));
    // Shown by the GM (no secret): sent to who is sent the target, with the hidden actor masked.
    const masked = await ask('gm', 'combat.request', attack(HIDDEN_TOKEN, 'orc', 2, { weapon: { name: MASKED_WEAPON }, secret: false }));
    for (const reply of [open, gmSecret, aliceSecret, masked]) expect(reply).toMatchObject({ ok: true });
    Object.assign(made2, { open: open.eventId!, gmSecret: gmSecret.eventId!, aliceSecret: aliceSecret.eventId!, masked: masked.eventId! });
    await until(() => Object.values(made2).every((id) => last('gm', id)?.stage === 'resolved'), 'the four attacks resolved');
    await barrier();
    for (const who of WHO) armed[who] = [...heard[who]];
  });

  it('sends the GM every weapon\'s name, on the event and on its rolls, so their absence below is meaningful', () => {
    expect(Object.values(made2).map((id) => last('gm', id)?.weapon?.name)).toEqual([OPEN_WEAPON, GM_SECRET_WEAPON, ALICE_SECRET_WEAPON, MASKED_WEAPON]);
    const labels = armed.gm.filter(([e]) => e === 'dice.rolled' || e === 'dice.rolled.secret').map(([, p]) => (p as { label?: string }).label);
    for (const name of [OPEN_WEAPON, GM_SECRET_WEAPON, ALICE_SECRET_WEAPON]) expect(labels).toContain(name);
  });

  it.each(MEMBERS)('%s receives no event and no field outside their allowlist: the weapon\'s name is the one new path', (who) => {
    const allowed = ALLOWED(false)[who];
    for (const [event, list] of Object.entries(ALLOWED_WEAPON)) allowed[event] = new Set([...(allowed[event] ?? []), ...list]);
    expect(outsideAllowlist(armed[who], allowed)).toEqual([]);
  });

  it.each(MEMBERS)('%s gets the open weapon\'s name, a secret one only as its actor\'s controller, live and in the dice history', async (who) => {
    expect(last(who, made2.open)?.weapon).toEqual({ name: OPEN_WEAPON });
    expect(combatEvents(armed[who], made2.gmSecret)).toEqual([]);
    const all = JSON.stringify(armed[who]);
    expect(all).not.toContain(GM_SECRET_WEAPON);
    if (who === 'alice') expect(last(who, made2.aliceSecret)?.weapon).toEqual({ name: ALICE_SECRET_WEAPON });
    else expect(all).not.toContain(ALICE_SECRET_WEAPON);
    const agent = request.agent(app);
    expect((await agent.post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
    const history = await historyText(agent);
    expect(history).not.toContain(GM_SECRET_WEAPON);
    if (who !== 'alice') expect(history).not.toContain(ALICE_SECRET_WEAPON);
  });

  it.each(MEMBERS)('%s is not sent the weapon of an actor masked for them: not on the event, its rolls or the dice history', async (who) => {
    const copy = last(who, made2.masked);
    if (copy) expect(copy.actor).toMatchObject({ masked: true });
    expect(JSON.stringify(armed[who])).not.toContain(MASKED_WEAPON);
    const agent = request.agent(app);
    expect((await agent.post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
    expect(await historyText(agent)).not.toContain(MASKED_WEAPON);
  });

  it('sends the masked actor\'s event to a player who is sent its target, so the test above is meaningful', () => {
    expect(MEMBERS.some((who) => last(who, made2.masked) !== undefined)).toBe(true);
  });
});

/**
 * The reaction windows beyond a hit (services/combatEvents.ts): the orc casts a spell of 5th level that Alice's wizard can
 * counter, and she tries; the orc attacks the Warden, next to whom Bob stands with a shield; Alice casts one that a creature she is not sent
 * counters; Alice strikes the orc, whose stat block has Parry. While the first two wait nobody but the reactor's player and the
 * GM hears of it, and her card tells neither the spell nor its level; a reaction of a creature nobody sees, and the stat
 * block's, are named to no member, live, in the history, the re-send or the AI summary.
 */
describe('a spell and attacks somebody may answer before or after the roll', () => {
  const SPELL = `Searing gale ${runId}`;
  const ALICE_SPELL = `Amber dart ${runId}`;
  const PARRY = `adds 7 to its AC against one melee attack that would hit it ${runId}`;
  const waited = {} as Record<Who, Array<[string, unknown]>>;
  const acted = {} as Record<Who, Array<[string, unknown]>>;
  const made6 = { cast: '', guarded: '', stood: '', countered: '', parried: '' };
  /** What each was sent while the hidden creature's card on Alice's cast was open. */
  const meanwhile = {} as Record<Who, Array<[string, unknown]>>;
  let from = new Date();
  const counter = (name: string) => sheet(name, {
    classes: [{ name: 'Wizard', level: 9 }],
    spellcasting: { ability: 'intelligence', slots: { 3: { total: 2, expended: 0 }, 5: { total: 1, expended: 0 } }, spells: [{ name: 'Counterspell', level: 3, prepared: true, ritual: false, concentration: false }] },
  });
  const REACTION = ['name', 'by.mapId', 'by.name', 'by.tokenId', 'by.characterId'];
  const ALLOWED_REACTIONS: Record<string, string[]> = {
    'combat.event': [
      ...['reactions[]', 'targets[].reactions[]'].flatMap((at) => REACTION.map((field) => `${at}.${field}`)), 'reactions[].failed', 'reactions[].cancels', 'reactions[].rollId', 'reactions[].by.masked',
      'targets[].reactions[].disadvantage', 'roll.mode', 'against', 'weapon.name', 'targets', 'spell.slotLevel',
      // The attacks here roll a real d20: a natural 20 marks the target, which every reader is told.
      'targets[].critical',
    ],
    'ack:reaction.resolve': ['ok'],
    // Bob's guarded attack is rolled with two d20.
    'dice.rolled': ['breakdown.rolls[].modifier', 'breakdown.rolls[].modifierCount'],
  };
  const cardOf = (who: Who, eventId: string) => (of(who, 'reaction.offer') as ReactionOffer[]).find((o) => o.eventId === eventId);

  beforeAll(async () => {
    const orc = { position: { x: 5, y: 2 }, statBlock: { ...block, actions: [{ name: 'Longsword', description: 'Melee Weapon Attack: +5 to hit, reach 5 ft., one target.' }], reactions: [{ name: 'Parry', description: `The orc ${PARRY}` }] } };
    await prisma.map.update({
      where: { id: mapId },
      data: { tokens: toJson(tokens().map((t) => (t.id === 'orc' ? { ...t, ...orc } : t.id === 'warden' ? { ...t, position: { x: 3, y: 2 }, disposition: 'friendly' } : t))), lightingEnabled: false, wallSegments: toJson([]) },
    });
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson(counter('Aldra')) } });
    const hiddenSheet = (await prisma.character.findUniqueOrThrow({ where: { id: hiddenSheetId } })).data;
    const bobSheet = (await prisma.character.findUniqueOrThrow({ where: { id: bobPcId } })).data;
    await prisma.character.update({ where: { id: hiddenSheetId }, data: { data: toJson(counter(HIDDEN_SHEET_NAME)) } });
    await prisma.character.update({ where: { id: bobPcId }, data: { data: toJson(sheet('Brannoc', { classes: [{ name: 'Fighter', level: 3 }], class: 'Fighter', featuresAndTraits: [{ name: 'Fighting Style: Protection' }], inventory: [{ id: 's', name: 'Shield', quantity: 1, equipped: true, armor: { kind: 'shield', base: 2 } }] })) } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { playersSeeTargetNumbers: false, automation: { effects: 'suggest', attackDamage: 'suggest' } } });
    const before = getState(campaignId);
    const entry = (tokenId: string, type: 'player' | 'npc') => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative: 5, hp: null, type, disposition: type === 'npc' ? 'hostile' as const : null, characterId: null });
    const fight = () => { clearState(campaignId); setState(campaignId, { active: true, round: 1, currentTokenId: 'orc', combatants: [entry('orc', 'npc'), entry('pc', 'player'), entry('bob', 'player'), entry(HIDDEN_TOKEN, 'npc')] }); };
    fight();
    clearOffers();
    await barrier();
    from = new Date();
    for (const who of WHO) heard[who] = [];
    const cast = await ask('gm', 'combat.request', { kind: 'save', mapId, actorTokenId: 'orc', targetTokenIds: ['warden'], ability: 'dex', dc: DC, damage: { expression: '1d1+4' }, spell: { name: SPELL, slotLevel: 5 }, secret: false });
    const guarded = await ask('gm', 'combat.request', attack('orc', 'warden', 2, { secret: false, roll: { expression: '1d20-30' } }));
    for (const reply of [cast, guarded]) expect(reply).toMatchObject({ ok: true });
    Object.assign(made6, { cast: cast.eventId!, guarded: guarded.eventId! });
    await until(() => !!cardOf('alice', made6.cast) && !!cardOf('bob', made6.guarded), 'the two cards');
    // Asked for again, as a page does on load.
    for (const who of WHO) sockets[who].emit('reactions.request_state');
    await until(() => (of('alice', 'reaction.offer') as ReactionOffer[]).length > 1, 'the card again');
    await barrier();
    for (const who of WHO) waited[who] = [...heard[who]];
    expect(await ask('alice', 'reaction.resolve', { id: cardOf('alice', made6.cast)!.id, choice: 'use', slotLevel: 3 })).toMatchObject({ ok: true });
    expect(await ask('bob', 'reaction.resolve', { id: cardOf('bob', made6.guarded)!.id, choice: 'use' })).toMatchObject({ ok: true });
    await until(() => [made6.cast, made6.guarded].every((id) => ['resolved', 'applied'].includes(last('gm', id)?.stage ?? '')), 'both gone on');
    const casts = () => ask('alice', 'combat.request', { kind: 'cast', mapId, actorTokenId: 'pc', targetTokenIds: [], spell: { name: ALICE_SPELL, slotLevel: 3 } });
    const stood = await casts();
    expect(stood).toMatchObject({ ok: true });
    made6.stood = stood.eventId!;
    await until(() => !!cardOf('gm', made6.stood), 'the hidden creature\'s first card');
    await barrier();
    for (const who of WHO) meanwhile[who] = [...heard[who]];
    expect(await ask('gm', 'reaction.resolve', { id: cardOf('gm', made6.stood)!.id, choice: 'skip' })).toMatchObject({ ok: true });
    await until(() => last('gm', made6.stood)?.stage === 'applied', 'the cast that stands');
    const countered = await casts();
    expect(countered).toMatchObject({ ok: true });
    made6.countered = countered.eventId!;
    await until(() => !!cardOf('gm', made6.countered), 'the hidden creature\'s card');
    expect(await ask('gm', 'reaction.resolve', { id: cardOf('gm', made6.countered)!.id, choice: 'use' })).toMatchObject({ ok: true });
    const parried = await ask('alice', 'combat.request', attack('pc', 'orc', NPC_AC + 1, { weapon: { name: 'Dagger' }, weaponAttack: { range: 5 } }));
    expect(parried).toMatchObject({ ok: true });
    made6.parried = parried.eventId!;
    await until(() => !!cardOf('gm', made6.parried), 'the orc\'s card');
    expect(await ask('gm', 'reaction.resolve', { id: cardOf('gm', made6.parried)!.id, choice: 'use' })).toMatchObject({ ok: true });
    await until(() => last('gm', made6.parried)?.targets[0].outcome === 'miss', 'the parried attack');
    await barrier();
    for (const who of WHO) acted[who] = [...heard[who]];
    clearOffers();
    clearState(campaignId);
    setState(campaignId, before);
    for (const [id, data] of [[hiddenSheetId, hiddenSheet], [bobPcId, bobSheet], [wizardId, wizard()]] as const) await prisma.character.update({ where: { id }, data: { data: toJson(data) } });
  });

  it('tells the GM all of it, so the checks below are meaningful', () => {
    expect(cardOf('gm', made6.cast)!.text).toBe(`Orc casts ${SPELL} (level 5) near Aldra.`);
    expect(last('gm', made6.countered)!.reactions).toMatchObject([{ name: 'Counterspell', by: { tokenId: HIDDEN_TOKEN }, cancels: true }]);
    expect(last('gm', made6.parried)!.targets[0].reactions).toMatchObject([{ name: 'Parry', hidden: true }]);
  });

  it.each(MEMBERS)('%s is told of Alice\'s cast at once and once, and nothing says that a hidden creature could counter it', (who) => {
    const [told, ...more] = combatEvents(meanwhile[who], made6.stood);
    expect(told).toMatchObject({ kind: 'cast', stage: 'applied' });
    expect(told).not.toHaveProperty('reactions');
    expect(JSON.stringify(told)).not.toMatch(/announced|dmWindow|awaiting/);
    expect(more).toEqual([]);
    expect(combatEvents(acted[who], made6.stood)).toEqual([told]);
  });

  it('while they wait: each card reaches its reactor\'s player alone, and no other member hears that anything waits', () => {
    expect(cardOf('alice', made6.cast)!.text).toBe('Orc casts a spell.');
    expect(cardOf('bob', made6.guarded)!.text).toBe('Orc attacks Warden near you.');
    for (const who of MEMBERS) {
      expect([made6.cast, made6.guarded].flatMap((id) => combatEvents(waited[who], id))).toEqual([]);
      expect(JSON.stringify(waited[who])).not.toMatch(new RegExp(`${SPELL}|level 5|"slotLevel":5`));
      const offers = waited[who].filter(([e]) => e === 'reaction.offer').map(([, p]) => (p as ReactionOffer).eventId);
      expect([...new Set(offers)]).toEqual(who === 'alice' ? [made6.cast] : who === 'bob' ? [made6.guarded] : []);
    }
  });

  it.each(MEMBERS)('%s receives no event and no field outside their allowlist', (who) => {
    const allowed = ALLOWED(false)[who];
    const lists = [ALLOWED_REACTIONS, ...(who === 'bob' ? [OWN_REACTION] : [])];
    for (const list of lists) for (const [event, fields] of Object.entries(list)) allowed[event] = new Set([...(allowed[event] ?? []), ...fields]);
    // The slot Alice's Counterspell took, on a sheet every member reads; the hidden creature's took one too, and nobody is told.
    const [sheets, rest] = [true, false].map((of) => acted[who].filter(([e]) => (e === 'character.updated') === of));
    expect(sheets.length).toBeGreaterThan(0);
    for (const [, p] of sheets) expect((p as { characterId?: string }).characterId).toBe(wizardId);
    // The re-send holds the open events of the stretches above too: they are judged there.
    const mine = rest.filter(([e, p]) => e !== 'combat.event' || Object.values(made6).includes((p as CombatEventSent).id));
    expect(outsideAllowlist(mine, allowed)).toEqual([]);
  });

  it.each(MEMBERS)('%s reads nothing of the hidden creature, of what it can cast, or of the Parry: live, in the history, the re-send, the AI summary', async (who) => {
    const told = last(who, made6.countered);
    expect(told?.reactions).toEqual([{ name: 'Reaction', by: { masked: true, name: 'Unknown creature' }, cancels: true }]);
    expect(last(who, made6.parried)?.targets[0]).not.toHaveProperty('reactions');
    const agent = request.agent(app);
    expect((await agent.post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
    for (const text of [JSON.stringify(acted[who]), await historyText(agent), JSON.stringify(await openCombatEvents(campaignId, ROLE[who], ids[who])), await visibleLog(campaignId, ids[who], false, from, new Date())]) {
      expect(found(text, HIDDEN_FORMS)).toEqual([]);
      expect(found(text, AC_FORMS)).toEqual([]);
      expect(text).not.toMatch(/Parry|dmWindow|announced|attackKind/);
    }
  });
});

/**
 * The caster's own effect of a cast (`effect.apply` naming it), with the temporary hit points it gives: put on at once, so that
 * Alice and the table are sent the same messages in the same order whether a hidden creature could counter the cast or not.
 */
describe('a caster\'s own effect while a hidden creature could counter the cast', () => {
  const streams = {} as Record<'free' | 'counterable', Record<Who, string[]>>;
  const answers: unknown[] = [];
  /** A message without what differs from cast to cast: ids, times and this file's own barrier. */
  const plain = (entry: unknown) => JSON.stringify(entry).replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, 'id').replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, 'time').replace(/barrier [0-9a-f]+/g, 'barrier');

  beforeAll(async () => {
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()), lightingEnabled: false, wallSegments: toJson([]) } });
    const kept = (await prisma.character.findUniqueOrThrow({ where: { id: hiddenSheetId } })).data;
    await prisma.character.update({ where: { id: hiddenSheetId }, data: { data: toJson(sheet(HIDDEN_SHEET_NAME, {
      classes: [{ name: 'Wizard', level: 9 }],
      spellcasting: { ability: 'intelligence', slots: { 3: { total: 2, expended: 0 } }, spells: [{ name: 'Counterspell', level: 3, prepared: true, ritual: false, concentration: false }] },
    })) } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'auto', attackDamage: 'suggest' } } });
    const before = getState(campaignId);
    const entry = (tokenId: string, type: 'player' | 'npc') => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative: 5, hp: null, type, disposition: type === 'npc' ? 'hostile' as const : null, characterId: null });
    const dice = jest.spyOn(Math, 'random').mockReturnValue(0.5);
    try {
      for (const way of ['free', 'counterable'] as const) {
        await prisma.activeEffect.deleteMany({ where: { campaignId } });
        await prisma.character.update({ where: { id: wizardId }, data: { data: toJson(wizard()) } });
        clearOffers();
        clearState(campaignId);
        // Its reaction spent, the hidden creature can answer nothing.
        setState(campaignId, { active: true, round: 1, currentTokenId: 'pc', combatants: [entry('pc', 'player'), { ...entry(HIDDEN_TOKEN, 'npc'), ...(way === 'free' && { economy: { reaction: true } }) }] } as Parameters<typeof setState>[1]);
        await barrier();
        for (const who of WHO) heard[who] = [];
        const cast = await ask('alice', 'combat.request', { kind: 'cast', mapId, actorTokenId: 'pc', targetTokenIds: [], spell: { name: 'False Life', slotLevel: 1 } });
        expect(cast).toMatchObject({ ok: true });
        await until(() => last('gm', cast.eventId!) !== undefined, 'the cast');
        const answer = await ask('alice', 'effect.apply', { targets: [{ characterId: wizardId }], sourceCharacterId: wizardId, effect: spellEffectFor('False Life', [], 1), castEventId: cast.eventId });
        answers.push(JSON.parse(plain(answer)));
        await barrier();
        const offered = (of('gm', 'reaction.offer') as ReactionOffer[]).find((o) => o.eventId === cast.eventId);
        expect(!!offered).toBe(way === 'counterable');
        if (offered) expect(await ask('gm', 'reaction.resolve', { id: offered.id, choice: 'skip' })).toMatchObject({ ok: true });
        await until(() => last('gm', cast.eventId!)?.stage === 'applied', 'the cast that stands');
        await barrier();
        streams[way] = Object.fromEntries(WHO.map((who) => [who, heard[who].map(plain)])) as Record<Who, string[]>;
      }
    } finally { dice.mockRestore(); }
    clearOffers();
    clearState(campaignId);
    setState(campaignId, before);
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    for (const [id, data] of [[hiddenSheetId, kept], [wizardId, wizard()]] as const) await prisma.character.update({ where: { id }, data: { data: toJson(data) } });
  });

  it('answers the caster alike, and sends the effect and its hit points', () => {
    expect(answers).toEqual([{ ok: true, applied: ['id'], pending: [] }, { ok: true, applied: ['id'], pending: [] }]);
    expect(streams.free.alice.some((m) => m.startsWith('["effects.state"') && m.includes('False Life'))).toBe(true);
    expect(streams.free.alice.some((m) => m.startsWith('["character.hp.updated"'))).toBe(true);
  });

  it.each(MEMBERS)('%s is sent the same messages in the same order', (who) => {
    expect(streams.counterable[who]).toEqual(streams.free[who]);
    for (const text of streams.counterable[who]) expect(found(text, HIDDEN_FORMS)).toEqual([]);
  });
});

/**
 * What a told cast says of itself (`said`, the ritual): Alice's to the table as her chat line said it, a hidden creature's to the
 * GM alone, though its target sees something cast on them.
 */
describe('what a told cast says of itself', () => {
  const RELIC = `Relic ${runId}`;
  const SAID = { from: RELIC, options: ['Overchannel'] };
  const events = { alice: '', hidden: '' };

  beforeAll(async () => {
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()), lightingEnabled: false, wallSegments: toJson([]) } });
    await barrier();
    for (const who of WHO) heard[who] = [];
    const [alice, hidden] = [
      await ask('alice', 'combat.request', { kind: 'cast', mapId, actorTokenId: 'pc', targetTokenIds: [], spell: { name: 'Knock', slotLevel: 2 }, said: SAID }),
      await ask('gm', 'combat.request', { kind: 'cast', mapId, actorTokenId: HIDDEN_TOKEN, targetTokenIds: ['orc'], secret: false, spell: { name: 'Bane', slotLevel: 1 }, said: SAID }),
    ];
    expect([alice, hidden]).toEqual([expect.objectContaining({ ok: true }), expect.objectContaining({ ok: true })]);
    Object.assign(events, { alice: alice.eventId, hidden: hidden.eventId });
    await barrier();
  });

  it('is told of Alice\'s cast to everybody, of the hidden creature\'s to the GM', () => {
    for (const who of WHO) expect(last(who, events.alice)).toMatchObject({ spell: { name: 'Knock', from: RELIC }, options: ['Overchannel'] });
    expect(last('gm', events.hidden)).toMatchObject({ spell: { name: 'Bane', from: RELIC }, options: ['Overchannel'] });
  });

  it.each(MEMBERS)('%s reads nothing of what the hidden creature cast from', (who) => {
    const told = last(who, events.hidden);
    expect(told).toMatchObject({ actor: { masked: true } });
    expect(JSON.stringify(told)).not.toMatch(new RegExp(`${RELIC}|Bane|Overchannel`));
  });
});

/**
 * A feature written as data that may roll one more d20 against an attack on Alice, answer a spell cast beside her and take no
 * damage on a save (rules/effects/model.ts ReactionHook): a hidden creature attacks her with a secret roll and casts beside
 * her, and no card, number or name of it reaches a member. Then the orc attacks and casts in sight: she chooses before anything is rolled.
 */
describe('reactions of a feature written as data, against a hidden creature and one in sight', () => {
  const FEATURE = `Test ward ${runId}`;
  const HUSHED = `Hushed bolt ${runId}`;
  const acted = {} as Record<Who, Array<[string, unknown]>>;
  const made7 = { hiddenAttack: '', hiddenCast: '', shownAttack: '', shownSave: '' };
  let from = new Date();
  let before7: unknown;
  const cardOf = (who: Who, eventId: string) => (of(who, 'reaction.offer') as ReactionOffer[]).find((o) => o.eventId === eventId);
  const ALLOWED_DATA: Record<string, string[]> = {
    // `critical`: the attacks here roll a real d20, and a natural 20 marks the target, which every reader is told.
    'combat.event': ['actor.masked', 'targets[].critical', ...['name', 'by.mapId', 'by.name', 'by.tokenId', 'by.characterId', 'd20', 'damage', 'rollId'].map((f) => `targets[].reactions[].${f}`)],
    'ack:reaction.resolve': ['ok'],
  };

  beforeAll(async () => {
    before7 = getState(campaignId);
    const effects = [{ name: FEATURE, source: { kind: 'feature', name: FEATURE }, modifiers: [{ on: 'attacked', do: 'd20' }, { on: 'castSpell', do: 'attack', feet: 5 }, { on: 'saved', do: 'evade' }].map((reaction) => ({ kind: 'reaction', reaction })) }];
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson(sheet('Aldra', { featuresAndTraits: [{ name: FEATURE, uses: { max: 3, used: 0, recharge: 'long' }, effects }] })) } });
    await prisma.map.update({
      where: { id: mapId },
      data: { tokens: toJson(tokens().map((t) => (t.id === HIDDEN_TOKEN ? { ...t, position: { x: 2, y: 2 } } : t.id === 'orc' ? { ...t, position: { x: 1, y: 3 } } : t))), lightingEnabled: false, wallSegments: toJson([]) },
    });
    await prisma.campaign.update({ where: { id: campaignId }, data: { playersSeeTargetNumbers: false, automation: { effects: 'auto', attackDamage: 'suggest' } } });
    const entry = (tokenId: string, type: 'player' | 'npc') => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative: 5, hp: null, type, disposition: type === 'npc' ? 'hostile' as const : null, characterId: null });
    const fight = () => { clearState(campaignId); setState(campaignId, { active: true, round: 1, currentTokenId: 'orc', combatants: [entry('orc', 'npc'), entry('pc', 'player'), entry('bob', 'player'), entry(HIDDEN_TOKEN, 'npc')] }); };
    fight();
    clearOffers();
    await barrier();
    from = new Date();
    for (const who of WHO) heard[who] = [];
    const save = (actorTokenId: string, name: string, extra: object = {}) => ask('gm', 'combat.request', { kind: 'save', mapId, actorTokenId, targetTokenIds: ['pc'], ability: 'dex', dc: 1, damage: { expression: '1d1+19', parts: [{ expression: '1d1+19', type: 'fire' }] }, spell: { name, slotLevel: 3 }, ...extra });
    const over = (id: string) => until(() => ['resolved', 'applied'].includes(last('gm', id)?.stage ?? ''), 'the event over');
    const hiddenAttack = await ask('gm', 'combat.request', attack(HIDDEN_TOKEN, 'pc', 2, { secret: true, roll: { expression: '1d20+3' } }));
    expect(hiddenAttack).toMatchObject({ ok: true });
    await over(made7.hiddenAttack = hiddenAttack.eventId!);
    const hiddenCast = await save(HIDDEN_TOKEN, HUSHED, { secret: true });
    expect(hiddenCast).toMatchObject({ ok: true });
    await over(made7.hiddenCast = hiddenCast.eventId!);
    const shownAttack = await ask('gm', 'combat.request', attack('orc', 'pc', 2, { secret: false, roll: { expression: '1d20-3' } }));
    made7.shownAttack = shownAttack.eventId!;
    await until(() => !!cardOf('alice', made7.shownAttack), 'the card of the attack');
    expect(await ask('alice', 'reaction.resolve', { id: cardOf('alice', made7.shownAttack)!.id, choice: 'use', option: `feature:${FEATURE.toLowerCase()}:lower` })).toMatchObject({ ok: true });
    await over(made7.shownAttack);
    fight();
    const shownSave = await save('orc', 'Fireball', { secret: false });
    made7.shownSave = shownSave.eventId!;
    await until(() => of('alice', 'combat.save.prompt').length > 0, 'the save');
    expect(await ask('alice', 'combat.save', { eventId: made7.shownSave, tokenId: 'pc', choice: 'roll' })).toMatchObject({ ok: true });
    await until(() => !!cardOf('alice', made7.shownSave), 'the card of the save');
    await barrier();
    // While it waits the others read an event that is not over, and nothing of a card.
    for (const who of ['bob', 'carl', 'spec'] as const) {
      expect(last(who, made7.shownSave)?.stage).toBe('rolled');
      expect(of(who, 'reaction.offer')).toEqual([]);
    }
    expect(await ask('alice', 'reaction.resolve', { id: cardOf('alice', made7.shownSave)!.id, choice: 'use' })).toMatchObject({ ok: true });
    await over(made7.shownSave);
    await barrier();
    for (const who of WHO) acted[who] = [...heard[who]];
  });
  afterAll(async () => {
    clearOffers();
    clearState(campaignId);
    setState(campaignId, before7 as Parameters<typeof setState>[1]);
    // Sent again on a later stretch's reload otherwise.
    await prisma.combatEvent.deleteMany({ where: { id: { in: Object.values(made7) } } });
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson(wizard()) } });
  });

  it('opens no card for the hidden creature, not even the GM\'s, and tells the GM both of its events', () => {
    for (const id of [made7.hiddenAttack, made7.hiddenCast]) {
      expect(last('gm', id)).toBeDefined();
      for (const who of WHO) expect(cardOf(who, id)).toBeUndefined();
    }
  });

  it.each(MEMBERS)('%s reads nothing of the hidden creature, its attack or its spell: live, in the history, the re-send, the AI summary', async (who) => {
    expect([made7.hiddenAttack, made7.hiddenCast].flatMap((id) => combatEvents(acted[who], id))).toEqual([]);
    const secretRoll = last('gm', made7.hiddenAttack)!.roll!.rollId!;
    const agent = request.agent(app);
    expect((await agent.post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
    for (const text of [JSON.stringify(acted[who]), await historyText(agent), JSON.stringify(await openCombatEvents(campaignId, ROLE[who], ids[who])), await visibleLog(campaignId, ids[who], false, from, new Date())]) {
      expect(found(text, HIDDEN_FORMS)).toEqual([]);
      expect(text).not.toContain(HUSHED);
      expect(text).not.toContain(secretRoll);
      expect(text).not.toMatch(/struck|"opportunity":|announced/);
    }
  });

  it('gives Alice a card with no number of the attack, before any copy of the event', () => {
    const at = acted.alice.findIndex(([e, p]) => e === 'reaction.offer' && (p as ReactionOffer).eventId === made7.shownAttack);
    const first = acted.alice.findIndex(([e, p]) => e === 'combat.event' && (p as CombatEventSent).id === made7.shownAttack);
    expect(at).toBeGreaterThanOrEqual(0);
    expect(first).toBeGreaterThan(at);
    expect(cardOf('alice', made7.shownAttack)!.text).toBe('Orc attacks you.');
  });

  it.each(MEMBERS)('%s receives no event and no field outside their allowlist', (who) => {
    const allowed = ALLOWED(false)[who];
    for (const [event, list] of Object.entries(ALLOWED_DATA)) allowed[event] = new Set([...(allowed[event] ?? []), ...list]);
    const own = Object.values(made7);
    // The use Alice's feature spent, on a sheet every member reads.
    for (const [, p] of acted[who].filter(([e]) => e === 'character.updated')) expect((p as { characterId?: string }).characterId).toBe(wizardId);
    expect(outsideAllowlist(acted[who].filter(([e, p]) => e !== 'character.updated' && (e !== 'combat.event' || own.includes((p as CombatEventSent).id))), allowed)).toEqual([]);
  });
});

/**
 * A hit that waits for its damage (`awaitsDamage`, services/combatEventView.ts): Alice's open one on the orc, answered
 * with her word on the orc's type, and the GM's secret one on Bob. Every member sent the event reads that the damage is
 * still to come; what is still asked is the actor's controller's and the GM's; the stored request, the word given and
 * what the server knows of it are the GM's alone, while it waits, once it is answered and in the re-send.
 */
describe('a hit that waits for its damage, answered by its player', () => {
  const WORD = `aberration-${runId}`;
  const waited = {} as Record<Who, Array<[string, unknown]>>;
  const resent = {} as Record<Who, CombatEventSent[]>;
  let open = '';
  let secret = '';
  beforeAll(async () => {
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()), lightingEnabled: false, wallSegments: toJson([]) } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { playersSeeTargetNumbers: false, automation: { effects: 'suggest', attackDamage: 'suggest' } } });
    await barrier();
    for (const who of WHO) heard[who] = [];
    const asked = await ask('alice', 'combat.request', attack('pc', 'orc', 110, { stopAfterHit: true }));
    const hidden = await ask('gm', 'combat.request', attack('orc', 'bob', 110, { stopAfterHit: true, secret: true }));
    for (const reply of [asked, hidden]) expect(reply).toMatchObject({ ok: true });
    [open, secret] = [asked.eventId!, hidden.eventId!];
    await until(() => last('gm', open)?.awaitsDamage === true && last('gm', secret)?.awaitsDamage === true, 'the two waiting hits');
    await barrier();
    for (const who of WHO) resent[who] = await openCombatEvents(campaignId, ROLE[who], ids[who]);
    const additions = [{ name: 'Divine Smite', expression: '1d1', type: 'radiant', versus: { types: [WORD], answer: true } }];
    expect(await ask('alice', 'combat.damage', { eventId: open, additions })).toEqual({ ok: true });
    expect(await ask('gm', 'combat.damage', { eventId: secret, additions })).toEqual({ ok: true });
    await until(() => last('gm', open)?.stage === 'resolved' && last('gm', secret)?.stage === 'resolved', 'both resolved');
    await barrier();
    for (const who of WHO) waited[who] = [...heard[who]];
  });

  it('sends the GM the question, the word and what the server knows, so their absence below is meaningful', () => {
    const copies = combatEvents(waited.gm, open) as CombatEvent[];
    expect(copies.some((c) => c.awaitsDamage && c.hit !== undefined)).toBe(true);
    expect(copies.some((c) => (c as CombatEventSent).damageQuestion?.targetType === 'humanoid')).toBe(true);
    expect(copies.at(-1)?.additions).toEqual([{ name: 'Divine Smite', versus: { types: [WORD], answer: true }, known: 'humanoid', differs: true }]);
  });

  it.each(MEMBERS)('%s receives no event and no field outside their allowlist: the wait is the one new path, its question Alice\'s alone', (who) => {
    const allowed = ALLOWED(false)[who];
    allowed['combat.event'] = new Set([...(allowed['combat.event'] ?? []), 'awaitsDamage', ...(who === 'alice' ? ['damageQuestion', 'damageQuestion.turnId'] : [])]);
    if (who === 'alice') allowed['ack:combat.damage'] = new Set(['ok']);
    expect(outsideAllowlist(waited[who], allowed)).toEqual([]);
  });

  it.each(MEMBERS)('%s reads that the damage is to come, and nothing of the word given or the target\'s type, live or re-sent', (who) => {
    const copies = [...combatEvents(waited[who], open), ...resent[who].filter((e) => e.id === open)];
    expect(copies.filter((c) => c.awaitsDamage).length).toBeGreaterThan(1);
    expect(copies.some((c) => c.damageQuestion !== undefined)).toBe(who === 'alice');
    const all = JSON.stringify([waited[who], resent[who]]);
    expect(all).not.toContain(WORD);
    expect(all).not.toMatch(/"hit":\{|"additions"|"versus"|"differs"|"known"|targetType|humanoid/);
    expect(all).not.toContain(secret);
  });
});

/**
 * What each member reads of a past fight in the log (services/combatEvents.ts pastCombatEvents) is what their own socket
 * was last sent of it, event by event and roll by roll, whatever changed since: open, secret and masked attacks, a save
 * two players answer at once while the GM's creature is played by Alice, and a hit on a creature hidden before its damage.
 */
describe('a past fight in the log, after the creatures were handed on, the map changed and the numbers shown', () => {
  const past: Record<string, string> = {};
  const live = {} as Record<Who, Array<[string, unknown]>>;
  const agents = {} as Record<Who, ReturnType<typeof request.agent>>;
  const place = (over: Record<string, object> = {}) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().map((t) => ({ ...t, ...over[t.id] }))) } });
  const settings = (data: Parameters<typeof prisma.campaign.update>[0]['data']) => prisma.campaign.update({ where: { id: campaignId }, data });
  let otherMapId = '';
  beforeAll(async () => {
    await place({ warden: { controlledBy: ids.alice } });
    await prisma.map.update({ where: { id: mapId }, data: { lightingEnabled: false, wallSegments: toJson([]) } });
    await settings({ playersSeeTargetNumbers: false, automation: { effects: 'suggest', attackDamage: 'suggest' } });
    await barrier();
    for (const who of WHO) {
      heard[who] = [];
      agents[who] = request.agent(app);
      expect((await agents[who].post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
    }
    const make = async (name: string, who: Who, payload: unknown) => {
      const reply = await ask(who, 'combat.request', payload);
      expect(reply).toMatchObject({ ok: true });
      past[name] = reply.eventId!;
    };
    await make('open', 'gm', attack('orc', 'bob', 2));
    await make('gmSecret', 'gm', attack('orc', 'bob', 2, { secret: true }));
    await make('gmSecretForAlice', 'gm', attack('pc', 'orc', 110, { secret: true }));
    await make('aliceSecret', 'alice', attack('pc', 'orc', 110, { secret: true }));
    await make('masked', 'gm', attack(HIDDEN_TOKEN, 'orc', 2, { secret: false }));
    await make('save', 'gm', {
      kind: 'save', mapId, actorTokenId: null, targetTokenIds: ['pc', 'bob', 'warden'], ability: 'dex', dc: DC,
      damage: { expression: '1d1+19', parts: [{ expression: '1d1+19', type: 'fire' }] }, spell: { name: 'Fireball', slotLevel: 3 }, onSuccess: 'half',
    });
    await until(() => (['alice', 'bob'] as const).every((who) => of(who, 'combat.save.prompt').some((p) => (p as { eventId: string }).eventId === past.save)), 'the two save prompts');
    for (const reply of await Promise.all([['alice', 'pc'], ['bob', 'bob']].map(([who, tokenId]) => ask(who as Who, 'combat.save', { eventId: past.save, tokenId, choice: 'roll' })))) expect(reply).toMatchObject({ ok: true });
    if (last('gm', past.save)?.stage === 'rolled') await ask('gm', 'combat.resolve', { eventId: past.save });
    await make('hidden', 'alice', attack('pc', 'orc', 110, { stopAfterHit: true }));
    await until(() => last('gm', past.hidden)?.awaitsDamage === true, 'the waiting hit');
    await place({ warden: { controlledBy: ids.alice }, orc: { visible: false } });
    expect(await ask('alice', 'combat.damage', { eventId: past.hidden, additions: [] })).toEqual({ ok: true });
    await until(() => Object.values(past).every((id) => last('gm', id)?.stage === 'resolved'), 'every event resolved');
    await barrier();
    for (const who of WHO) live[who] = [...heard[who]];

    otherMapId = (await prisma.map.create({ data: { campaignId, name: 'Road', imageUrl: '/api/assets/maps/none', baseLayerUrl: '/api/assets/maps/none', width: 10, height: 10, gridSize: 50, annotations: [], tokens: [] } })).id;
    await settings({ playersSeeTargetNumbers: true, playersSeeDefenses: true });
  });
  afterAll(async () => {
    await settings({ playersSeeTargetNumbers: false, playersSeeDefenses: false, currentMapId: mapId });
    await prisma.map.delete({ where: { id: otherMapId } });
    await place();
  });

  const SINCE: Array<[string, () => Promise<unknown>]> = [
    ['every creature is another player\'s and in the open', async () => {
      await settings({ currentMapId: mapId });
      await place(Object.fromEntries(tokens().map((t) => [t.id, { visible: true, controlledBy: t.id === 'pc' ? ids.bob : ids.carl }])));
    }],
    ['the table shows another map', () => settings({ currentMapId: otherMapId })],
    ['the tokens are gone', async () => { await settings({ currentMapId: mapId }); await prisma.map.update({ where: { id: mapId }, data: { tokens: [] } }); }],
  ];
  /** The last copy a socket was sent, no longer waiting for an answer. */
  const lastLive = (who: Who, id: string) => {
    const copy = combatEvents(live[who], id).at(-1);
    if (!copy) return undefined;
    const { awaitsDamage: _awaitsDamage, damageQuestion: _damageQuestion, ...rest } = copy;
    return rest;
  };
  const rollsHeard = (who: Who, id: string) => [...new Set(live[who].filter(([e, p]) => e.startsWith('dice.rolled') && (p as { combatEventId?: string }).combatEventId === id).map(([, p]) => (p as { id: string }).id))].sort();

  it('was sent in part, so the checks below are meaningful', () => {
    const sent = (who: Who) => Object.keys(past).filter((name) => lastLive(who, past[name]));
    expect(sent('gm')).toEqual(Object.keys(past));
    expect(sent('alice')).toEqual(['open', 'gmSecretForAlice', 'aliceSecret', 'masked', 'save', 'hidden']);
    for (const who of ['bob', 'carl', 'spec'] as const) expect(sent(who)).toEqual(['open', 'masked', 'save', 'hidden']);
    expect(lastLive('alice', past.hidden)).toMatchObject({ stage: 'resolved', targets: [{ creature: { masked: true } }] });
    expect(lastLive('bob', past.hidden)).toMatchObject({ stage: 'rolled', targets: [{ creature: { tokenId: 'orc' } }] });
    const saved = (who: Who) => lastLive(who, past.save)!.targets.filter((t) => t.roll).map((t) => (t.creature as { tokenId: string }).tokenId);
    expect(saved('alice')).toEqual(['pc', 'bob', 'warden']);
    expect(saved('carl')).toEqual(['pc', 'bob']);
  });

  it.each(SINCE)('is to each member what they were sent, once %s', async (_, since) => {
    await since();
    for (const who of WHO) {
      const { items } = (await agents[who].get(`/api/campaigns/${campaignId}/log?limit=100`).expect(200)).body as { items: Array<{ kind: string; event?: CombatEventSent; rolls?: Array<{ id: string }> }> };
      const entries = new Map(items.flatMap((i) => (i.event ? [[i.event.id, i] as const] : [])));
      for (const [name, id] of Object.entries(past)) {
        const entry = entries.get(id);
        expect({ who, name, event: entry?.event }).toEqual({ who, name, event: lastLive(who, id) });
        expect({ who, name, rolls: (entry?.rolls ?? []).map((r) => r.id).sort() }).toEqual({ who, name, rolls: rollsHeard(who, id) });
      }
      if (who === 'gm') continue;
      const allowed = ALLOWED(false)[who];
      for (const path of ['weapon.name', 'actor.masked', 'targets[].creature.masked']) allowed['combat.event'].add(path);
      expect(outsideAllowlist(Object.values(past).flatMap((id) => (entries.has(id) ? [['combat.event', entries.get(id)!.event] as [string, unknown]] : [])), allowed)).toEqual([]);
      expect(found(JSON.stringify(Object.values(past).map((id) => entries.get(id) ?? null)), HIDDEN_FORMS)).toEqual([]);
    }
  });
});

/** An attack with dice thrown at the table: what is still to be thrown is answered to its player alone, and says nothing of the target. */
describe('a hit made with a typed d20, its damage asked for', () => {
  const answers = {} as Record<Who, { ok: boolean }>;
  const told = {} as Record<Who, string>;
  beforeAll(async () => {
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()) } });
    await barrier();
    for (const who of WHO) heard[who] = [];
    const { eventId } = await ask('alice', 'combat.request', { ...attack('pc', 'orc', 110), roll: { expression: '1d20+109' }, damage: { expression: '1d6+2', parts: [{ expression: '1d6+2', type: 'fire' }] }, typed: [11] });
    await until(() => last('gm', eventId!)?.awaitsDamage === true, 'the waiting hit');
    for (const who of WHO) answers[who] = await ask(who, 'combat.damage', { eventId, additions: [], ask: true });
    expect(await ask('alice', 'combat.damage', { eventId, additions: [], typed: [4] })).toEqual({ ok: true });
    await until(() => last('gm', eventId!)?.stage === 'resolved', 'the event resolved');
    await barrier();
    for (const who of WHO) told[who] = JSON.stringify(heard[who]);
  });

  it('answers the dice, their range and the number added to its player and the DM, and no more', () => {
    for (const who of ['alice', 'gm'] as const) expect(answers[who]).toEqual({ ok: true, parts: [{ dice: '1d6', low: 1, high: 6, flat: 2, type: 'fire' }] });
  });

  it.each(MEMBERS.filter((who) => who !== 'alice'))('refuses %s as for an event that is not theirs', (who) => {
    expect(answers[who]).toMatchObject({ ok: false });
    expect(answers[who]).not.toHaveProperty('parts');
  });

  it.each(MEMBERS)('sends %s nothing of the Armor Class or of what the hit keeps', (who) => {
    expect(told.gm).toContain('"typed":true');
    expect(told[who]).not.toMatch(/"typed":|"hit":\{|"ac":/);
  });
});

/**
 * The same wait on a creature with an NPC sheet: the Warden, also while Alice plays it (she reads its sheet whole). Its
 * type is not on the sheet, so nobody is told one, Alice's word is kept as given; a player character's type is told.
 */
describe('a hit that waits for its damage on a creature with an NPC sheet, the player controlling both', () => {
  const copies = {} as Record<'played' | 'kept' | 'pc', Record<'gm' | 'alice', CombatEventSent[]>>;
  beforeAll(async () => {
    const wait = async (target: string, controlledBy: string | null) => {
      await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().map((t) => (t.id === 'warden' ? { ...t, controlledBy } : t))) } });
      const asked = await ask('alice', 'combat.request', attack('pc', target, 110, { stopAfterHit: true }));
      expect(asked).toMatchObject({ ok: true });
      const id = asked.eventId!;
      await until(() => last('alice', id)?.awaitsDamage === true && last('gm', id)?.awaitsDamage === true, `the hit waiting on ${target}`);
      const resent = (who: Who) => openCombatEvents(campaignId, ROLE[who], ids[who]).then((all) => all.filter((e) => e.id === id));
      const open = { gm: await resent('gm'), alice: await resent('alice') };
      const additions = [{ name: 'Divine Smite', expression: '1d1', type: 'radiant', versus: { types: ['undead'], answer: true } }];
      expect(await ask('alice', 'combat.damage', { eventId: id, additions })).toEqual({ ok: true });
      await until(() => last('gm', id)?.stage === 'resolved' && last('alice', id)?.stage === 'resolved', 'the hit resolved');
      return { gm: [...open.gm, ...combatEvents(heard.gm, id)], alice: [...open.alice, ...combatEvents(heard.alice, id)] };
    };
    await prisma.map.update({ where: { id: mapId }, data: { lightingEnabled: false, wallSegments: toJson([]) } });
    copies.played = await wait('warden', ids.alice);
    copies.kept = await wait('warden', null);
    copies.pc = await wait('bob', null);
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()) } });
  });

  it('asks Alice with the type of a player character, so its absence below is meaningful', () => {
    const asked = copies.pc.alice.filter((c) => c.awaitsDamage);
    expect(asked.length).toBeGreaterThan(1);
    expect(asked.every((c) => c.damageQuestion?.targetType === 'humanoid')).toBe(true);
  });

  it.each(['played', 'kept'] as const)('names no type of the NPC sheet, live or re-sent, to its player or the DM (%s)', (how) => {
    const asked = copies[how].alice.filter((c) => c.awaitsDamage);
    expect(asked.length).toBeGreaterThan(1);
    expect(asked.every((c) => c.damageQuestion !== undefined)).toBe(true);
    expect(JSON.stringify(copies[how])).not.toMatch(/targetType|humanoid|"known"|"differs"/);
    expect(JSON.stringify(copies[how].alice)).not.toMatch(/"additions"|"versus"/);
  });
});

/** The attacks of a practice campaign put back are deleted, and every page lets go of them: that is said, and nothing of any attack. */
describe('the attacks of a campaign, a secret one among them, deleted as it is put back', () => {
  it.each(WHO)('%s hears that they are gone, and not one word more', async (who) => {
    expect(await ask('gm', 'combat.request', attack('orc', 'pc', 110, { secret: true }))).toMatchObject({ ok: true });
    await barrier();
    heard[who] = [];
    await attacksGone(campaignId);
    await barrier();
    expect(heard[who].filter(([event]) => event.startsWith('combat.'))).toEqual([['combat.cleared', null]]);
  });
});

/**
 * The question of a waiting hit on a creature with a sheet of its own, asked of the player whose character made it: what kind
 * of creature it is reaches them in no form, though its token's stat block names a type, live, sent again or in the log's past.
 */
describe('a hit that waits for its damage on a creature with a sheet and a type, asked of the attacker\'s player', () => {
  const TYPE = 'undead';
  const seen = {} as Record<'sheet' | 'plain', Record<Who, unknown[]>>;
  beforeAll(async () => {
    const typed = (id: string) => prisma.map.update({ where: { id: mapId }, data: { lightingEnabled: false, wallSegments: toJson([]), tokens: toJson(tokens().map((t) => (t.id === id ? { ...t, statBlock: { ...block, creatureType: `Medium ${TYPE}` } } : t))) } });
    const wait = async (target: string) => {
      await typed(target);
      await barrier();
      for (const who of WHO) heard[who] = [];
      const asked = await ask('alice', 'combat.request', attack('pc', target, 110, { stopAfterHit: true }));
      expect(asked).toMatchObject({ ok: true });
      const id = asked.eventId!;
      await until(() => last('alice', id)?.awaitsDamage === true && last('gm', id)?.awaitsDamage === true, `the hit waiting on ${target}`);
      await barrier();
      const out = {} as Record<Who, unknown[]>;
      for (const who of WHO) {
        const resent = (await openCombatEvents(campaignId, ROLE[who], ids[who])).filter((e) => e.id === id);
        const rows = await prisma.combatEvent.findMany({ where: { id }, select: { id: true, data: true, unansweredAt: true } });
        const past = await pastCombatEvents(campaignId, { userId: ids[who], role: ROLE[who] }, rows);
        out[who] = [...combatEvents(heard[who], id), ...resent, ...past.sent.values()];
      }
      expect(await ask('gm', 'combat.resolve', { eventId: id })).toMatchObject({ ok: true });
      return out;
    };
    seen.plain = await wait('orc');
    seen.sheet = await wait('warden');
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()) } });
  });

  it('tells the DM the type of a creature without a sheet, so its absence below is meaningful', () => {
    expect((seen.plain.gm as CombatEventSent[]).some((c) => c.damageQuestion?.targetType === TYPE)).toBe(true);
  });

  it.each(['sheet', 'plain'] as const)('asks Alice the same question whatever the creature is (%s)', (which) => {
    const asked = (seen[which].alice as CombatEventSent[]).filter((c) => c.awaitsDamage);
    expect(asked.length).toBeGreaterThan(2);
    for (const copy of asked) expect(Object.keys(copy.damageQuestion ?? { none: true }).filter((k) => k !== 'turnId')).toEqual([]);
  });

  it.each(MEMBERS)('%s reads the creature\'s type nowhere', (who) => {
    for (const which of ['sheet', 'plain'] as const) {
      expect(seen[which][who].length).toBeGreaterThan(0);
      expect(JSON.stringify(seen[which][who])).not.toMatch(new RegExp(`targetType|${TYPE}|"known"`, 'i'));
      if (who !== 'alice') expect(JSON.stringify(seen[which][who])).not.toContain('damageQuestion');
    }
  });
});

/**
 * The DM's Undo of what was applied (services/takeBack.ts): that it can be taken back, what was left as it is and what ran on are the DM's, with the
 * numbers of a creature whose hit points nobody reads; of a hidden creature nobody hears at all, and of an effect the DM alone knows nothing says
 * that it went.
 */
describe('hits taken back, on an NPC sheet, on a creature nobody is sent, and a hidden effect', () => {
  const live = {} as Record<'sheet' | 'hidden' | 'effect', Record<Who, CombatEventSent[]>>;
  /** All that came to each while it was taken back, and the stored event's times and told copies before and after. */
  const all = {} as Record<'sheet' | 'hidden' | 'effect', Record<Who, string[]>>;
  const kept = {} as Record<'sheet' | 'hidden' | 'effect', unknown[]>;
  const NOW = 7719;
  let before: unknown;
  beforeAll(async () => {
    before = (await prisma.character.findUniqueOrThrow({ where: { id: npcId } })).data;
    await prisma.map.update({ where: { id: mapId }, data: { lightingEnabled: false, wallSegments: toJson([]), tokens: toJson(tokens()) } });
    const back = async (which: keyof typeof live, payload: object, between: (eventId: string) => Promise<unknown> = async () => undefined) => {
      for (const who of WHO) heard[who] = [];
      const { eventId } = await ask('gm', 'combat.request', { ...payload, mapId }) as Reply & { eventId: string };
      await ask('gm', 'combat.resolve', { eventId });
      await ask('gm', 'combat.apply', { eventId });
      await between(eventId);
      await barrier();
      for (const who of WHO) heard[who] = [];
      const times = () => prisma.combatEvent.findUniqueOrThrow({ where: { id: eventId }, select: { createdAt: true, updatedAt: true, told: true } });
      kept[which] = [await times()];
      // Only the DM's own answer: what the barrier sends is told apart by coming without an undo too.
      await barrier();
      const ofBarrier = new Set(WHO.flatMap((who) => heard[who].map(([event]) => event)));
      for (const who of WHO) heard[who] = [];
      expect(await ask('gm', 'combat.undo', { eventId })).toEqual({ ok: true });
      await barrier();
      all[which] = Object.fromEntries(WHO.map((who) => [who, heard[who].map(([event]) => event).filter((event) => !ofBarrier.has(event) && !event.startsWith('ack:'))])) as Record<Who, string[]>;
      kept[which].push(await times());
      const rows = await prisma.combatEvent.findMany({ where: { id: eventId }, select: { id: true, data: true, unansweredAt: true } });
      return Object.fromEntries(await Promise.all(WHO.map(async (who) => [who, [...combatEvents(heard[who], eventId), ...(await pastCombatEvents(campaignId, { userId: ids[who], role: ROLE[who] }, rows)).sent.values()]]))) as Record<Who, CombatEventSent[]>;
    };
    live.sheet = await back('sheet', attack('pc', 'warden', 110), async () => {
      const { data } = await prisma.character.findUniqueOrThrow({ where: { id: npcId } });
      const sheet = data as { hp: object };
      await prisma.character.update({ where: { id: npcId }, data: { data: toJson({ ...sheet, hp: { ...sheet.hp, maximum: 9000, current: NOW } }) } });
    });
    live.hidden = await back('hidden', attack('orc', HIDDEN_TOKEN, 110));
    live.effect = await back('effect', { kind: 'save', actorTokenId: 'pc', targetTokenIds: ['orc'], ability: 'wis', dc: 40, spell: { name: 'Slow', slotLevel: 3 } }, async (id) => {
      // The DM hides what it left: the row, and the word of it in the event.
      await prisma.activeEffect.updateMany({ where: { campaignId, targetTokenId: 'orc' }, data: { hidden: true } });
      await prisma.$executeRaw`UPDATE "CombatEvent" SET data = jsonb_set(data, '{targets,0,consequences,0,hidden}', 'true') WHERE id = ${id}`;
      await sendEffectsState(getSocketInstance(), campaignId);
    });
  });
  afterAll(async () => {
    await prisma.character.update({ where: { id: npcId }, data: { data: toJson(before) } });
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()) } });
  });

  it('the DM reads all of it, so its absence below is meaningful', () => {
    expect(live.sheet.gm.at(-1)).toMatchObject({ undoable: true, targets: [{ takenBack: true, leftAsIs: [{ now: String(NOW) }] }] });
    expect(live.hidden.gm.at(-1)).toMatchObject({ targets: [{ takenBack: true }] });
    expect(live.effect.gm.at(-1)).toMatchObject({ targets: [{ takenBack: true }] });
  });

  it.each(MEMBERS)('%s reads that it was taken back, and no number of it', (who) => {
    expect(live.sheet[who].at(-1)).toMatchObject({ targets: [{ takenBack: true }] });
    expect(JSON.stringify(live.sheet[who])).not.toMatch(new RegExp(`undoable|leftAsIs|ranOn|${NOW}`));
  });

  it.each(MEMBERS)('%s hears nothing of the hidden creature, nor that a hidden effect went', (who) => {
    expect(live.hidden[who]).toEqual([]);
    expect(JSON.stringify(live.effect[who])).not.toContain('takenBack');
  });

  it('the DM is sent the event and the effects again, so that nothing below is an empty list by chance', () => {
    expect(all.hidden.gm).toEqual(expect.arrayContaining(['combat.event', 'character.hp.updated']));
    expect(all.effect.gm).toEqual(expect.arrayContaining(['combat.event', 'effects.state']));
    expect(all.sheet.alice).toContain('combat.event');
  });

  it.each(MEMBERS)('%s is sent nothing at all where their own copies are as before', (who) => {
    expect({ hidden: all.hidden[who], effect: all.effect[who] }).toEqual({ hidden: [], effect: [] });
  });

  it('the log keeps its place and, for who was sent nothing, its copy', () => {
    for (const which of ['hidden', 'effect'] as const) expect(kept[which][1]).toEqual(kept[which][0]);
    const [before, after] = kept.sheet as Array<{ createdAt: Date; updatedAt: Date }>;
    expect([after.createdAt, after.updatedAt]).toEqual([before.createdAt, before.updatedAt]);
  });
});

/**
 * The DM's Undo of a hit whose failed concentration save had ended a spell (services/concentrationHits.ts): of a hidden caster, with an effect and an area
 * the DM alone knows, nobody hears a thing, neither as it ends nor as it returns; and a save the DM rolled in secret is not told by the undo either.
 */
describe('a concentration that an undo brings back: a hidden caster\'s, and one the DM rolled the save of in secret', () => {
  const CASTER = `unseen-mage-${runId}`;
  const SPELL = `Veiled ward ${runId}`;
  const startedAt = '2027-01-01T10:00:00.000Z';
  /** What came to each beside what the barrier sends, as it ended and as it returned. */
  const sent = { hidden: [] as Array<Record<Who, string[]>>, secret: {} as Record<Who, string> };
  const kept = { effects: [] as number[], areas: [] as number[], held: [] as unknown[] };
  let before: unknown;
  const heldBy = async () => (readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).find((t) => t.id === CASTER)?.creatureState as { concentration?: { spell: string } } | null | undefined)?.concentration?.spell ?? null;
  const count = async () => {
    kept.effects.push(await prisma.activeEffect.count({ where: { campaignId, concentrationOf: CASTER } }));
    kept.areas.push(await prisma.mapArea.count({ where: { mapId, concentrationOf: CASTER } }));
    kept.held.push(await heldBy());
  };
  const hit = async (on: string): Promise<string> => {
    const { eventId } = await ask('gm', 'combat.request', { ...attack('orc', on, 110), damage: { expression: '1d1+99', parts: [{ expression: '1d1+99', type: 'slashing' }] } }) as Reply & { eventId: string };
    await ask('gm', 'combat.resolve', { eventId });
    await ask('gm', 'combat.apply', { eventId });
    return eventId;
  };
  /** The events of `work` by themselves. */
  const during = async (work: () => Promise<unknown>): Promise<Record<Who, string[]>> => {
    await barrier();
    for (const who of WHO) heard[who] = [];
    await barrier();
    const ofBarrier = new Set(WHO.flatMap((who) => heard[who].map(([event]) => event)));
    for (const who of WHO) heard[who] = [];
    await work();
    await new Promise((r) => setTimeout(r, 300));
    await barrier();
    return Object.fromEntries(WHO.map((who) => [who, heard[who].map(([event]) => event).filter((event) => !ofBarrier.has(event) && !event.startsWith('ack:'))])) as Record<Who, string[]>;
  };
  beforeAll(async () => {
    before = (await prisma.character.findUniqueOrThrow({ where: { id: wizardId } })).data;
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'auto', attackDamage: 'auto', concentration: 'auto' } } });
    const mage = { ...base, id: CASTER, name: CASTER, visible: false, position: { x: 6, y: 2 }, controlledBy: null, type: 'npc', disposition: 'hostile', hp: { current: 900, max: 900, temp: 0 }, statBlock: block, creatureState: { concentration: { spell: SPELL, startedAt } } };
    await prisma.map.update({ where: { id: mapId }, data: { lightingEnabled: false, wallSegments: toJson([]), tokens: toJson([...tokens(), mage]) } });
    await prisma.activeEffect.create({ data: { campaignId, targetTokenId: 'orc', sourceTokenId: CASTER, concentrationOf: CASTER, hidden: true, effect: toJson({ name: SPELL, source: { kind: 'spell', name: SPELL }, modifiers: [{ kind: 'bonus', target: 'ac', amount: 1 }] }) } });
    await prisma.mapArea.create({ data: { mapId, authorId: ids.gm, audience: 'GM', shape: 'sphere', anchorX: 100, anchorY: 100, sizeFt: 10, exact: true, label: SPELL, concentrationOf: CASTER } });
    let eventId = '';
    await count();
    sent.hidden.push(await during(async () => { eventId = await hit(CASTER); for (let i = 0; i < 60 && (await heldBy()) !== null; i++) await new Promise((r) => setTimeout(r, 50)); }));
    await count();
    sent.hidden.push(await during(() => ask('gm', 'combat.undo', { eventId })));
    await count();

    // Alice's own save, rolled by the DM in secret: failed, and offered to the DM alone.
    const sheet = before as { hp: object };
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson({ ...sheet, hp: { ...sheet.hp, maximum: 900, current: 900 }, concentration: { spell: 'Bless', startedAt } }) } });
    eventId = await hit('pc');
    await until(() => !!last('gm', eventId)?.undoable, 'the hit on Alice');
    sockets.gm.emit('concentration.roll', { characterId: wizardId, secret: true });
    await until(() => of('gm', 'concentration.result').length > 0, 'the secret save');
    await during(() => ask('gm', 'combat.undo', { eventId }));
    sent.secret = Object.fromEntries(WHO.map((who) => [who, JSON.stringify(heard[who])])) as Record<Who, string>;
  });
  afterAll(async () => {
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson(before) } });
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await prisma.mapArea.deleteMany({ where: { mapId, concentrationOf: CASTER } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()) } });
  });

  it('it ended and came back, and the DM was sent it, so that nothing below is an empty list by chance', () => {
    expect(kept).toEqual({ effects: [1, 0, 1], areas: [1, 0, 1], held: [SPELL, null, SPELL] });
    for (const step of sent.hidden) expect(step.gm).toEqual(expect.arrayContaining(['combat.event', 'effects.state']));
    expect(sent.secret.gm).toContain('"takenBack":true');
  });

  it.each(MEMBERS)('%s is sent nothing at all of the hidden caster, by the undo', (who) => {
    expect(sent.hidden[1][who]).toEqual([]);
  });

  it.each(MEMBERS)('%s learns of no save rolled in secret', (who) => {
    expect(sent.secret[who]).not.toMatch(/"total":null|concentration\.result|ranOn|leftAsIs/);
    expect(sent.secret[who]).not.toContain(SPELL);
  });
});

/**
 * Dice effects add to an attack (services/combatEvents.ts effectDice): the die stands in the roll whoever reads it, the
 * effect's name goes only to who may know the effect. An orc under Bless and a DM-only effect, and an NPC sheet with one of its own.
 */
describe('the effects whose dice are in a creature\'s attack', () => {
  const HIDDEN_EFFECT = `Gloomward-${runId}`;
  const SHEET_EFFECT = `Palerite-${runId}`;
  const minus = [{ kind: 'minusDice', target: 'attack.all', dice: { count: 1, sides: 4 } }];
  const got = {} as Record<Who, Array<[string, unknown]>>;
  const made = { orc: '', warden: '', secret: '' };
  beforeAll(async () => {
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()), lightingEnabled: false, wallSegments: toJson([]) } });
    const { data } = await prisma.character.findUniqueOrThrow({ where: { id: npcId } });
    await prisma.character.update({ where: { id: npcId }, data: { data: toJson({ ...(data as object), activeEffects: [{ id: 'a1', name: SHEET_EFFECT, modifiers: minus }] }) } });
    const on = (name: string, hidden: boolean) => ({ campaignId, targetTokenId: 'orc', hidden, effect: toJson({ name, source: { kind: 'manual', name }, modifiers: minus }) });
    // Put on one after the other: a roll names its effects in that order, and rows of one statement share their time.
    const first = Date.now() - 1000;
    await prisma.activeEffect.createMany({ data: [on('Bane', false), on(HIDDEN_EFFECT, true)].map((row, i) => ({ ...row, createdAt: new Date(first + i) })) });
    await barrier();
    for (const who of WHO) heard[who] = [];
    for (const [key, actor, extra] of [['orc', 'orc', {}], ['warden', 'warden', {}], ['secret', 'orc', { secret: true }]] as const) {
      const asked = await ask('gm', 'combat.request', attack(actor, 'pc', 5, extra));
      expect(asked).toMatchObject({ ok: true });
      made[key] = asked.eventId!;
      await until(() => last('gm', made[key])?.roll !== undefined, `the attack (${key})`);
    }
    await barrier();
    for (const who of WHO) got[who] = [...heard[who]];
    await prisma.activeEffect.deleteMany({ where: { campaignId, targetTokenId: 'orc' } });
    await prisma.character.update({ where: { id: npcId }, data: { data: toJson(data) } });
  });
  const diceIn = (who: Who, id: string) => (combatEvents(got[who], id).at(-1) as CombatEventSent | undefined)?.roll?.dice?.map((d) => d.name);

  it('names them all to the DM, so their absence below is meaningful', () => {
    expect([made.orc, made.warden, made.secret].map((id) => diceIn('gm', id)?.sort())).toEqual([['Bane'], [SHEET_EFFECT], ['Bane', HIDDEN_EFFECT]]);
  });

  it.each(MEMBERS)('%s is named the open one alone, and receives no field outside their allowlist but the dice', (who) => {
    expect([made.orc, made.warden, made.secret].map((id) => diceIn(who, id))).toEqual([['Bane'], [undefined], undefined]);
    expect(JSON.stringify(got[who])).not.toMatch(new RegExp(`${HIDDEN_EFFECT}|${SHEET_EFFECT}`));
    const allowed = ALLOWED(false)[who];
    allowed['combat.event'] = new Set([...(allowed['combat.event'] ?? []), 'roll.dice[].name', 'roll.dice[].dice', 'roll.dice[].total']);
    expect(outsideAllowlist(got[who], allowed)).toEqual([]);
  });
});

/**
 * A weapon's name follows the rule a roll names its creature by (#467, utils/logVisibility.ts rollNamedTo): on the lit
 * map with the wall, the orc east of it attacks Alice's wizard west of it with a named weapon. Alice and Bob are sent the
 * target, not the orc; Carl and the spectator are sent neither; a member who joins afterwards is on no list. None of
 * them reads the weapon's name: not on the event (its actor is masked), not in a roll's label or purpose ("Unknown
 * creature" in its place), not in the dice history, the re-send after a reload or the AI summary. The GM reads it whole.
 */
describe('a creature a member is not sent attacks with a named weapon', () => {
  const WEAPON = `Hooked glaive ${runId}`;
  /** Two characters: under the three a roll's text is cleaned of (withoutNames), so its rolls say "Attack" and the event alone names it. Written nowhere else in the sweep. */
  const SHORT = 'Ǯǂ';
  type Roll = { characterName: string | null; purpose: string | null; label: string | null; combatEventId?: string };
  let eventId = '';
  let shortId = '';
  let lateId = '';
  let from = new Date();
  const seen = {} as Record<Who, Array<[string, unknown]>>;
  const agentFor = async (address: string) => {
    const agent = request.agent(app);
    expect((await agent.post('/api/auth/login').send({ email: address, password: TEST_PASSWORD })).status).toBe(200);
    return agent;
  };
  const historyOf = async (address: string) => historyText(await agentFor(address));

  beforeAll(async () => {
    const at: Record<string, [number, number]> = { pc: [1, 1], bob: [2, 3], orc: [8, 6], warden: [9, 1], [HIDDEN_TOKEN]: [10, 10] };
    await prisma.map.update({
      where: { id: mapId },
      data: {
        tokens: toJson(tokens().map((t) => (at[t.id] ? { ...t, position: { x: at[t.id][0], y: at[t.id][1] } } : t))),
        lightingEnabled: true, globalIllumination: true, wallSegments: toJson([{ id: 'wall', x1: 300, y1: 0, x2: 300, y2: 600, type: 'wall' }]),
      },
    });
    await prisma.campaign.update({ where: { id: campaignId }, data: { playersSeeTargetNumbers: false, automation: { effects: 'suggest', attackDamage: 'suggest' } } });
    await barrier();
    from = new Date();
    for (const who of WHO) heard[who] = [];
    const asked = await ask('gm', 'combat.request', attack('orc', 'pc', 110, { weapon: { name: WEAPON } }));
    expect(asked).toMatchObject({ ok: true });
    eventId = asked.eventId!;
    await until(() => of('gm', 'dice.rolled').filter((p) => (p as Roll).combatEventId === eventId).length >= 2, 'the attack and damage rolls');
    const short = await ask('gm', 'combat.request', attack('orc', 'pc', 110, { weapon: { name: SHORT } }));
    expect(short).toMatchObject({ ok: true });
    shortId = short.eventId!;
    await until(() => of('gm', 'dice.rolled').filter((p) => (p as Roll).combatEventId === shortId).length >= 2, 'the short weapon\'s rolls');
    await barrier();
    for (const who of WHO) seen[who] = [...heard[who]];
    lateId = (await createTestUser({ email: email('late'), displayName: 'Sweep late' })).id;
    await prisma.campaignMembership.create({ data: { userId: lateId, campaignId, role: 'PLAYER', characterIds: [] } });
  });

  afterAll(async () => {
    await prisma.campaignMembership.deleteMany({ where: { userId: lateId } });
    await prisma.user.deleteMany({ where: { id: lateId } });
  });

  it('names the weapon to the GM on the event and the rolls, and sends Alice the event with its actor masked, so the rest is meaningful', () => {
    expect(last('gm', eventId)?.weapon).toEqual({ name: WEAPON });
    const gmRolls = seen.gm.filter(([e, p]) => e === 'dice.rolled' && (p as Roll).combatEventId === eventId).map(([, p]) => p as Roll);
    expect(gmRolls.map((r) => r.label)).toEqual([WEAPON, WEAPON]);
    expect(last('alice', eventId)?.actor).toMatchObject({ masked: true });
    const aliceRolls = seen.alice.filter(([e, p]) => e === 'dice.rolled' && (p as Roll).combatEventId === eventId).map(([, p]) => p as Roll);
    expect(aliceRolls.length).toBeGreaterThan(0);
    for (const r of aliceRolls) expect(r).toMatchObject({ characterName: 'Unknown creature', label: 'Unknown creature' });
  });

  it.each(MEMBERS)('%s reads the weapon\'s name nowhere: live, in the dice history, the re-send after a reload, the AI summary', async (who) => {
    for (const name of [WEAPON, SHORT]) {
      expect(JSON.stringify(seen[who])).not.toContain(name);
      expect(await historyOf(email(who))).not.toContain(name);
      expect(JSON.stringify(await openCombatEvents(campaignId, ROLE[who], ids[who]))).not.toContain(name);
      expect(await visibleLog(campaignId, ids[who], false, from, new Date())).not.toContain(name);
    }
  });

  it('labels a two-character weapon\'s rolls "Attack" for everybody, the GM included; the GM\'s event alone names it', async () => {
    expect(last('gm', shortId)?.weapon).toEqual({ name: SHORT });
    const rolled = (await prisma.diceRoll.findMany({ where: { combatEventId: shortId }, select: { label: true, purpose: true } }));
    expect(rolled.map((r) => r.label)).toEqual(['Attack', 'Attack']);
    expect(JSON.stringify(rolled)).not.toContain(SHORT);
    expect(last('alice', shortId)?.actor).toMatchObject({ masked: true });
  });

  it('a member who joins afterwards reads it nowhere either: the history, the re-send, the AI summary', async () => {
    for (const name of [WEAPON, SHORT]) {
      expect(await historyOf(email('late'))).not.toContain(name);
      expect(JSON.stringify(await openCombatEvents(campaignId, 'PLAYER', lateId))).not.toContain(name);
      expect(await visibleLog(campaignId, lateId, false, from, new Date())).not.toContain(name);
    }
  });

  it('and is refused both histories when they are no member any more', async () => {
    const agent = await agentFor(email('late'));
    await prisma.campaignMembership.deleteMany({ where: { campaignId, userId: lateId } });
    for (const route of ['dice-rolls', 'log']) expect((await agent.get(`/api/campaigns/${campaignId}/${route}?limit=100`)).status).toBe(403);
  });
});

/**
 * A creature's stat block action named by the action (frontend utils/combatRequests.ts creatureActionRequest): the
 * request carries `weapon.name` as a weapon attack's does, with no `weaponAttack` and no `damage.weapon` (the builder's
 * stored `creatureBite`). Its name follows the weapon's rules: the orc's open action on Bob reaches every member, the
 * GM's secret one no member, and the action of a creature a member is not sent reaches them in no form, live, in the dice
 * history, the re-send after a reload or the AI summary.
 */
describe('a creature\'s stat block action named by the action, one secret, one by a creature the players are not sent', () => {
  const OPEN_ACTION = `Rusted cleaver ${runId}`;
  const SECRET_ACTION = `Gut hook ${runId}`;
  const MASKED_ACTION = `Lurker bite ${runId}`;
  /** As creatureActionRequest builds an attack action: the bonus, the damage parts, the action's name; nothing of a weapon's grip or range. */
  const action = (actorTokenId: string, targetTokenId: string, total: number, name: string, extra: Record<string, unknown> = {}) => ({
    kind: 'attack', mapId, actorTokenId, targetTokenId, roll: { expression: `1d1+${total - 1}` },
    damage: { expression: '1d1+4', parts: [{ expression: '1d1+4', type: 'slashing' }] }, weapon: { name }, ...extra,
  });
  const acted = {} as Record<Who, Array<[string, unknown]>>;
  const made3 = { open: '', secret: '', masked: '' };
  let from = new Date();
  const ALLOWED_ACTION: Record<string, string[]> = { 'combat.event': ['weapon.name', 'actor.masked'] };
  const historyOf = async (who: Who) => {
    const agent = request.agent(app);
    expect((await agent.post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
    return await historyText(agent);
  };

  beforeAll(async () => {
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()), lightingEnabled: false, wallSegments: toJson([]) } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { playersSeeTargetNumbers: false, automation: { effects: 'suggest', attackDamage: 'suggest' } } });
    await barrier();
    from = new Date();
    for (const who of WHO) heard[who] = [];
    const open = await ask('gm', 'combat.request', action('orc', 'bob', 2, OPEN_ACTION));
    const secret = await ask('gm', 'combat.request', action('orc', 'bob', 2, SECRET_ACTION, { secret: true }));
    const masked = await ask('gm', 'combat.request', action(HIDDEN_TOKEN, 'orc', 2, MASKED_ACTION, { secret: false }));
    for (const reply of [open, secret, masked]) expect(reply).toMatchObject({ ok: true });
    Object.assign(made3, { open: open.eventId!, secret: secret.eventId!, masked: masked.eventId! });
    // Each action misses (a total of 2): resolved, or applied once a miss goes straight there (attack-miss-applied).
    await until(() => Object.values(made3).every((id) => ['resolved', 'applied'].includes(last('gm', id)?.stage ?? '')), 'the three actions resolved');
    await barrier();
    for (const who of WHO) acted[who] = [...heard[who]];
  });

  it('sends the GM every action\'s name on the event, and a member the masked actor\'s event, so the checks below are meaningful', () => {
    expect(Object.values(made3).map((id) => last('gm', id)?.weapon?.name)).toEqual([OPEN_ACTION, SECRET_ACTION, MASKED_ACTION]);
    expect(MEMBERS.some((who) => last(who, made3.masked) !== undefined)).toBe(true);
  });

  it.each(MEMBERS)('%s receives no event and no field outside their allowlist: the action\'s name is the weapon\'s path', (who) => {
    const allowed = ALLOWED(false)[who];
    for (const [event, list] of Object.entries(ALLOWED_ACTION)) allowed[event] = new Set([...(allowed[event] ?? []), ...list]);
    expect(outsideAllowlist(acted[who], allowed)).toEqual([]);
  });

  it.each(MEMBERS)('%s reads the open action\'s name, and the secret one\'s and the masked creature\'s nowhere', async (who) => {
    expect(last(who, made3.open)?.weapon).toEqual({ name: OPEN_ACTION });
    expect(combatEvents(acted[who], made3.secret)).toEqual([]);
    const copy = last(who, made3.masked);
    if (copy) expect(copy.actor).toMatchObject({ masked: true });
    const history = await historyOf(who);
    const resent = JSON.stringify(await openCombatEvents(campaignId, ROLE[who], ids[who]));
    const summary = await visibleLog(campaignId, ids[who], false, from, new Date());
    for (const name of [SECRET_ACTION, MASKED_ACTION]) {
      expect(JSON.stringify(acted[who])).not.toContain(name);
      expect(history).not.toContain(name);
      expect(resent).not.toContain(name);
      expect(summary).not.toContain(name);
    }
  });
});

/**
 * What a hit causes besides (services/hitFollowUps.ts): the orc's open hits on Bob (a grapple) and on the warden (a save), a
 * hidden creature's on Bob. Nobody but the GM reads a follow-up's text, its result or its save's DC; the hidden creature's
 * action, name and effect reach no member; the DC of the escape goes to Bob alone, for his own character.
 */
describe('what follows a creature\'s hit, one by a creature the players are not sent', () => {
  const OPEN = `Barbed coil ${runId}`;
  const JAB = `Barbed jab ${runId}`;
  const UNSEEN = `Cold tendril ${runId}`;
  const LEFTOVER = `The barbs drip ${runId}`;
  const TEXT_FORMS: Forms = { followUps: /followUp/, 'its words': /saving throw, DC|escape DC/, 'its text': new RegExp(LEFTOVER), 'the save\'s DC': /"dc":26\b|DC 26\b/ };
  const UNSEEN_FORMS: Forms = { ...HIDDEN_FORMS, 'the action': new RegExp(UNSEEN) };
  const hit = 'Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 7 (1d8 + 3) piercing damage';
  const actions = [
    { name: OPEN, description: `${hit}, and the target is grappled (escape DC 28). ${LEFTOVER}.` },
    { name: UNSEEN, description: `${hit}, and the target is grappled (escape DC 28) and restrained until the grapple ends. ${LEFTOVER}.` },
    { name: JAB, description: `${hit}. If the target is a creature, it must succeed on a DC 26 Constitution saving throw or be poisoned for 1 minute. ${LEFTOVER}.` },
  ];
  const acted = {} as Record<Who, Array<[string, unknown]>>;
  const made5 = { open: '', jab: '', unseen: '' };
  let bobBefore: object = {};
  let from = new Date();

  beforeAll(async () => {
    const armed = { statBlock: { ...block, actions } };
    bobBefore = (await prisma.character.findUniqueOrThrow({ where: { id: bobPcId } })).data as object;
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await prisma.map.update({
      where: { id: mapId },
      data: { tokens: toJson(tokens().map((t) => (t.id === 'orc' ? { ...t, ...armed } : t.id === HIDDEN_TOKEN ? { ...t, ...armed, characterId: null, hp: { current: 20, max: 20, temp: 0 } } : t))), lightingEnabled: false, wallSegments: toJson([]) },
    });
    await prisma.campaign.update({ where: { id: campaignId }, data: { playersSeeTargetNumbers: false, automation: { effects: 'auto', attackDamage: 'suggest', reactions: 'manual' } } });
    await barrier();
    from = new Date();
    for (const who of WHO) heard[who] = [];
    for (const [key, actor, target, name] of [['open', 'orc', 'bob', OPEN], ['jab', 'orc', 'warden', JAB], ['unseen', HIDDEN_TOKEN, 'bob', UNSEEN]] as const) {
      const asked = await ask('gm', 'combat.request', attack(actor, target, 300, { weapon: { name } }));
      expect(asked).toMatchObject({ ok: true });
      made5[key] = asked.eventId!;
      await until(() => last('gm', made5[key])?.stage === 'applied', `the ${key} hit applied`);
    }
    await barrier();
    await reload(made5.open);
    for (const who of WHO) acted[who] = [...heard[who]];
  });

  afterAll(async () => {
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    // The conditions the grapples set go with them: the blocks below roll his saves.
    await prisma.character.update({ where: { id: bobPcId }, data: { data: bobBefore } });
  });

  it('tells the GM all of it, so the checks below are meaningful', () => {
    expect(found(JSON.stringify(acted.gm), TEXT_FORMS)).toEqual(every(TEXT_FORMS));
    expect(last('gm', made5.unseen)).toMatchObject({ secret: true, weapon: { name: UNSEEN }, targets: [{ followUps: [{ name: UNSEEN, result: 'takes' }] }] });
    expect(last('gm', made5.jab)!.targets[0].followUps![0].save).toMatchObject({ dc: 26, roll: { secret: true } });
  });

  it.each(MEMBERS)('%s reads no follow-up\'s text and nothing of the hidden creature: live, in the history, the re-send, the AI summary', async (who) => {
    const agent = request.agent(app);
    expect((await agent.post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
    for (const text of [JSON.stringify(acted[who]), await historyText(agent), JSON.stringify(await openCombatEvents(campaignId, ROLE[who], ids[who])), await visibleLog(campaignId, ids[who], false, from, new Date())]) {
      expect(found(text, TEXT_FORMS)).toEqual([]);
      expect(found(text, UNSEEN_FORMS)).toEqual([]);
    }
    expect(combatEvents(acted[who], made5.unseen)).toEqual([]);
    expect(acted[who].some(([, p]) => JSON.stringify(p).includes('"escape"'))).toBe(who === 'bob');
    // Its effect is named after the condition, as the table sees it, never after the action.
    const effects = acted[who].flatMap(([e, p]) => (e === 'effects.state' ? (p as { effects: Array<{ effect: { name: string } }> }).effects.map((x) => x.effect.name) : []));
    expect([...new Set(effects)].every((name) => ['Grappled', 'Poisoned'].includes(name))).toBe(true);
  });
});

/**
 * What a hit lowers for longer than the fight (services/hitFollowUps.ts) goes with the sheet it is on: on Bob's to every
 * member, by the action's name from the orc and as an unknown creature's from one the players are not sent; on the NPC's to
 * the GM alone, the attack on it included. A Strength of 0 is said to the GM alone.
 */
describe('a creature\'s hit that lowers a score, by the orc, by a creature the players are not sent, and on an NPC', () => {
  const OPEN = `Withering touch ${runId}`;
  const UNSEEN = `Cold drain ${runId}`;
  const text = 'Melee Weapon Attack: +4 to hit, reach 5 ft., one creature. Hit: 9 (2d6 + 2) necrotic damage, and the target\'s Strength score is reduced by 1d4. The target dies if this reduces its Strength to 0. Otherwise, the reduction lasts until the target finishes a short or long rest.';
  const acted = {} as Record<Who, Array<[string, unknown]>>;
  const made6 = { open: '', unseen: '', npc: '' };
  const sheets: Array<[string, unknown]> = [];

  beforeAll(async () => {
    const armed = { statBlock: { ...block, actions: [{ name: OPEN, description: text }, { name: UNSEEN, description: text }] } };
    for (const id of [bobPcId, npcId]) {
      const data = (await prisma.character.findUniqueOrThrow({ where: { id } })).data as { stats?: object };
      sheets.push([id, data]);
      await prisma.character.update({ where: { id }, data: { data: toJson({ ...data, stats: { ...data.stats, strength: { score: 2, modifier: -4 } } }) } });
    }
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await prisma.map.update({
      where: { id: mapId },
      data: { tokens: toJson(tokens().map((t) => (t.id === 'orc' ? { ...t, ...armed } : t.id === HIDDEN_TOKEN ? { ...t, ...armed, characterId: null, hp: { current: 20, max: 20, temp: 0 } } : t))), lightingEnabled: false, wallSegments: toJson([]) },
    });
    await prisma.campaign.update({ where: { id: campaignId }, data: { playersSeeTargetNumbers: false, automation: { effects: 'auto', attackDamage: 'suggest', reactions: 'manual' } } });
    await barrier();
    for (const who of WHO) heard[who] = [];
    for (const [key, actor, target, name] of [['open', 'orc', 'bob', OPEN], ['unseen', HIDDEN_TOKEN, 'bob', UNSEEN], ['npc', 'orc', 'warden', OPEN]] as const) {
      const asked = await ask('gm', 'combat.request', attack(actor, target, 300, { weapon: { name } }));
      expect(asked).toMatchObject({ ok: true });
      made6[key] = asked.eventId!;
      await until(() => last('gm', made6[key])?.stage === 'applied', `the ${key} hit applied`);
    }
    await barrier();
    for (const who of WHO) acted[who] = [...heard[who]];
  });

  afterAll(async () => {
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    for (const [id, data] of sheets) await prisma.character.update({ where: { id }, data: { data: toJson(data) } });
  });

  it('tells the GM all of it, so the checks below are meaningful', async () => {
    for (const key of ['open', 'unseen', 'npc'] as const) expect(last('gm', made6[key])!.targets[0]).toMatchObject({ followUps: [{ result: 'takes', lasting: { kind: 'score' } }], consequences: [{ name: 'Strength reduced', status: 'applied' }] });
    const sources = async (id: string) => ((await prisma.character.findUniqueOrThrow({ where: { id } })).data as { activeEffects: Array<{ source: string }> }).activeEffects.map((e) => e.source);
    expect(await sources(bobPcId)).toEqual(expect.arrayContaining([OPEN, 'Unknown creature']));
    expect(await sources(npcId)).toContain(OPEN);
    expect(JSON.stringify(acted.gm.filter(([e]) => e === 'effect.hook'))).toMatch(/The Strength of .* is 0/);
  });

  it.each(MEMBERS)('%s reads Bob\'s with his sheet, not whose it was, nothing of the NPC\'s, and no notice', async (who) => {
    const all = JSON.stringify(acted[who]);
    expect(all).toContain(OPEN);
    expect(all).toContain('Unknown creature');
    expect(all).not.toMatch(new RegExp(`${UNSEEN}|followUp|"reduceBy"|effectId`));
    expect(combatEvents(acted[who], made6.unseen)).toEqual([]);
    expect(JSON.stringify(combatEvents(acted[who], made6.npc))).not.toContain('Strength');
    expect(acted[who].filter(([e, p]) => e.startsWith('character.') && JSON.stringify(p).includes(npcId))).toEqual([]);
    expect(acted[who].filter(([e]) => e === 'effect.hook')).toEqual([]);
  });
});

/**
 * A curse's name may say what attacked: a werewolf and a mummy the players are not sent, and an orc whose name is hidden from
 * them, leave "Lycanthropy" and "Mummy rot" of an unknown creature on Bob's sheet, in the event and in the log; the GM reads whose.
 */
describe('a curse by a creature the players are not sent, and by one whose name is hidden', () => {
  const FANGS = `Fanged bite ${runId}`;
  const FIST = `Foul fist ${runId}`;
  const FULL = /werewolf|were wolf/i;
  const acted = {} as Record<Who, Array<[string, unknown]>>;
  const made7: Record<string, string> = {};
  const left: Record<string, unknown> = {};
  let before: unknown;
  let from: Date;

  beforeAll(async () => {
    from = new Date();
    const armed = { statBlock: { ...block, actions: [
      { name: FANGS, description: 'Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 6 (1d8 + 2) piercing damage. If the target is a humanoid, it must succeed on a DC 30 Constitution saving throw or be cursed with werewolf lycanthropy.' },
      { name: FIST, description: 'Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 10 (2d6 + 3) bludgeoning damage plus 10 (3d6) necrotic damage. If the target is a creature, it must succeed on a DC 30 Constitution saving throw or be cursed with mummy rot. The cursed target can\'t regain hit points, and its hit point maximum decreases by 10 (3d6) for every 24 hours that elapse. If the curse reduces the target\'s hit point maximum to 0, the target dies, and its body turns to dust. The curse lasts until removed by the remove curse spell or other magic.' },
    ] } };
    before = (await prisma.character.findUniqueOrThrow({ where: { id: bobPcId } })).data;
    const bob = toJson({ ...(before as object), race: 'Human', activeEffects: [] });
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await prisma.map.update({
      where: { id: mapId },
      data: { tokens: toJson(tokens().map((t) => (t.id === 'orc' ? { ...t, ...armed, nameHidden: true } : t.id === HIDDEN_TOKEN ? { ...t, ...armed, characterId: null, hp: { current: 20, max: 20, temp: 0 } } : t))), lightingEnabled: false, wallSegments: toJson([]) },
    });
    await prisma.campaign.update({ where: { id: campaignId }, data: { playersSeeTargetNumbers: false, automation: { effects: 'auto', attackDamage: 'suggest', reactions: 'manual' } } });
    await barrier();
    for (const who of WHO) heard[who] = [];
    for (const [key, actor, name] of [['unseenBite', HIDDEN_TOKEN, FANGS], ['unseenFist', HIDDEN_TOKEN, FIST], ['unnamedBite', 'orc', FANGS], ['unnamedFist', 'orc', FIST]] as const) {
      await prisma.character.update({ where: { id: bobPcId }, data: { data: bob } });
      const asked = await ask('gm', 'combat.request', attack(actor, 'bob', 300, { weapon: { name } }));
      expect(asked).toMatchObject({ ok: true });
      made7[key] = asked.eventId!;
      await until(() => last('gm', made7[key])?.stage === 'applied', `the ${key} hit applied`);
      left[key] = ((await prisma.character.findUniqueOrThrow({ where: { id: bobPcId } })).data as { activeEffects: unknown }).activeEffects;
    }
    await barrier();
    for (const who of WHO) acted[who] = [...heard[who]];
  });

  afterAll(async () => {
    await prisma.character.update({ where: { id: bobPcId }, data: { data: toJson(before) } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()) } });
  });

  it('tells the GM the curse by its full name, and leaves the short one on the sheet', () => {
    for (const [key, curse, full] of [['unseenBite', 'Lycanthropy', 'Werewolf lycanthropy'], ['unseenFist', 'Mummy rot', 'Mummy rot'], ['unnamedBite', 'Lycanthropy', 'Werewolf lycanthropy'], ['unnamedFist', 'Mummy rot', 'Mummy rot']]) {
      expect(left[key]).toMatchObject([{ name: curse, source: 'Unknown creature' }]);
      expect(last('gm', made7[key])!.targets[0]).toMatchObject({ followUps: [{ result: 'takes', lasting: { kind: 'curse', name: full } }], consequences: [{ name: curse, status: 'applied' }] });
    }
  });

  it.each(MEMBERS)('%s reads the short name alone, live and in the roll history', async (who) => {
    const agent = request.agent(app);
    expect((await agent.post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
    const { rolls } = (await agent.get(`/api/campaigns/${campaignId}/dice-rolls?limit=100`).expect(200)).body as { rolls: Array<{ createdAt: string }> };
    const history = rolls.filter((r) => new Date(r.createdAt) >= from);
    const all = JSON.stringify([acted[who], history]);
    expect(all).toContain('Lycanthropy');
    expect(all).not.toMatch(FULL);
    expect(all).not.toContain(HIDDEN_NAME);
    // An attack by a creature they see names its weapon in the event (combatEventView.ts), and nothing else does.
    expect(JSON.stringify([acted[who].filter(([e]) => e !== 'combat.event'), history])).not.toMatch(new RegExp(`${FANGS}|${FIST}`));
    for (const id of [made7.unseenBite, made7.unseenFist]) expect(combatEvents(acted[who], id)).toEqual([]);
    expect(JSON.stringify(combatEvents(acted[who], made7.unnamedBite))).toContain('"Lycanthropy"');
  });
});

/**
 * What a feature lets its attacker pick after a hit (Open Hand Technique), a percentile roll (Divine Intervention) and ground that
 * slows nobody of Land's Stride: a hidden creature pushes Bob and calls on its deity, Alice's own takes the orc's reactions, Bob's
 * strides. The card, the feature's name and the roll reach no member but Alice for her own; `strides` Bob alone.
 */
describe('a feature picked from after a hit, one of a hidden creature, its percentile roll, and who strides', () => {
  type Order = { combatants: Array<{ tokenId: string; economy: Record<string, unknown> }> };
  const acted = {} as Record<Who, Array<[string, unknown]>>;
  const events7 = { unseen: '', own: '' };
  const kept: Array<[string, object]> = [];
  const monk = (name: string) => ({
    ...sheet(name), classes: [{ name: 'Monk', level: 4, subclass: 'Way of the Open Hand' }, { name: 'Cleric', level: 10 }], level: 14, proficiencyBonus: 5,
    stats: Object.fromEntries(['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'].map((k) => [k, { score: 30, modifier: 10 }])),
    featuresAndTraits: [{ name: 'Open Hand Technique', description: '' }, { name: 'Divine Intervention', description: '', uses: { max: 1, used: 0, recharge: 'long' } }],
  });
  let before: ReturnType<typeof getState>;

  beforeAll(async () => {
    before = getState(campaignId);
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    // Room behind Bob to be pushed into.
    const at: Record<string, object> = { bob: { x: 5, y: 4 }, [HIDDEN_TOKEN]: { x: 4, y: 4 } };
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().map((t) => ({ ...t, ...(at[t.id] && { position: at[t.id] }) }))), lightingEnabled: false, wallSegments: toJson([]) } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { playersSeeTargetNumbers: false, automation: { effects: 'auto', attackDamage: 'suggest' } } });
    for (const [id, data] of [[hiddenSheetId, monk(HIDDEN_SHEET_NAME)], [wizardId, monk('Aldra')], [bobPcId, { ...sheet('Brannoc'), classes: [{ name: 'Ranger', level: 8 }], level: 8, activeEffects: [{ name: 'Test Rise', source: { kind: 'feature', name: 'Test Rise' }, modifiers: [{ kind: 'knack', does: 'quickStand' }, { kind: 'knack', does: 'nimble' }, { kind: 'terrain', ignores: 'creatures' }] }] }]] as const) {
      kept.push([id, (await prisma.character.findUniqueOrThrow({ where: { id } })).data as object]);
      await prisma.character.update({ where: { id }, data: { data: toJson(data) } });
    }
    await barrier();
    for (const who of WHO) heard[who] = [];
    const turnOf = (acting: string) => setState(campaignId, {
      ...before, active: true, round: 9, currentTokenId: acting,
      combatants: ([['pc', wizardId], ['bob', bobPcId], ['orc', null], [HIDDEN_TOKEN, hiddenSheetId]] as const).map(([tokenId, characterId]) => ({
        ...before.combatants[0], tokenId, mapId, name: tokenId, characterId, economy: { action: true, bonus: false, reaction: false, movementFt: 0, counted: [{ id: 'first', took: 'attack' as const, attack: true as const, monk: true as const }] },
      })),
    });
    for (const [key, who, actor, target, option] of [['unseen', 'gm', HIDDEN_TOKEN, 'bob', 'Push 15 ft'], ['own', 'alice', 'pc', 'orc', 'No reactions']] as const) {
      turnOf(actor);
      const asked = await ask(who, 'combat.request', attack(actor, target, 300, { weapon: { name: 'Unarmed Strike' }, weaponAttack: { range: 5 }, bonus: 'flurry' }));
      expect(asked).toMatchObject({ ok: true });
      events7[key] = asked.eventId!;
      const card = () => (of(who, 'reaction.offer') as ReactionOffer[]).find((o) => o.eventId === asked.eventId && o.options?.some((x) => x.key === option));
      await until(() => !!card(), `the card of ${actor}`);
      expect(await ask(who, 'reaction.resolve', { id: card()!.id, choice: 'use', option })).toMatchObject({ ok: true });
      if (key === 'own') {
        await until(() => last('gm', asked.eventId!)?.stage === 'resolved', 'the resolved hit');
        expect(await ask('gm', 'combat.apply', { eventId: asked.eventId })).toMatchObject({ ok: true });
      }
      await until(() => last('gm', asked.eventId!)?.stage === 'applied', `the hit of ${actor} applied`);
    }
    turnOf('bob');
    expect(await ask('gm', 'feature.chance', { requestId: randomUUID(), characterId: hiddenSheetId, featureIndex: 1, featureName: 'Divine Intervention' })).toMatchObject({ ok: true });
    expect(await ask('bob', 'economy.set', { tokenId: 'bob', patch: { reaction: true } })).toMatchObject({ ok: true });
    await until(() => of('bob', 'initiative.state').some((p) => (p as Order).combatants.some((c) => c.economy.strides)), 'Bob\'s own order');
    await barrier();
    await reload(events7.own);
    for (const who of WHO) acted[who] = [...heard[who]];
  });

  afterAll(async () => {
    setState(campaignId, before);
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    for (const [id, data] of kept) await prisma.character.update({ where: { id }, data: { data: toJson(data) } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()) } });
  });

  it('tells the GM all of it, so the checks below are meaningful', () => {
    expect(last('gm', events7.unseen)).toMatchObject({ secret: true, offered: [{ name: 'Open Hand Technique', option: 'Push 15 ft' }], targets: [{ followUps: [{ push: 15, result: 'takes' }], consequences: [{ kind: 'moved' }] }] });
    expect(acted.gm.some(([e, p]) => e.startsWith('dice.rolled') && JSON.stringify(p).includes('Divine Intervention'))).toBe(true);
  });

  it.each(MEMBERS)('%s reads nothing of the hidden creature, and no other\'s card or feature', (who) => {
    // A PC's sheet and Alice's own card are hers to read.
    const read = acted[who].filter(([e]) => !(who === 'alice' && (e === 'reaction.offer' || e.startsWith('ack:'))) && e !== 'character.updated');
    const text = JSON.stringify(read);
    expect(found(text, HIDDEN_FORMS)).toEqual([]);
    expect(text).not.toMatch(/Open Hand|Divine Intervention|"offered"|followUp|"bonusAttack"/);
    expect(combatEvents(acted[who], events7.unseen)).toEqual([]);
    expect(of(who, 'reaction.offer').length > 0).toBe(who === 'alice');
    for (const key of ['strides', 'free', 'rises', 'nimble']) {
      const told = acted[who].flatMap(([e, p]) => (e === 'initiative.state' ? (p as Order).combatants.filter((c) => key in c.economy).map((c) => c.tokenId) : []));
      expect([...new Set(told)]).toEqual(who === 'bob' ? ['bob'] : []);
    }
  });
});

/**
 * Class features from 11th level on, of a creature the players are not sent: it hurls Bob through hell, the orc brings it to 0
 * hit points in its rage (Relentless Rage's save) and it may strike back (Retaliation). And the orc, a fiend here, attacks Bob,
 * whose Purity of Spirit hinders it: why is the GM's to read, as its type is.
 */
describe('high class features of a hidden creature, and a disadvantage for a creature type', () => {
  const FEATURE_FORMS: Forms = { hurl: /hurl|returns to the space/i, rage: /relentless|zeroHpSave|\brage\b/i, retaliation: /retaliation/i, ward: /purity|its type|fiend|byTraits/i };
  const acted = {} as Record<Who, Array<[string, unknown]>>;
  const made = { hurl: '', blow: '', warded: '' };
  const kept: Array<[string, object]> = [];
  let before: ReturnType<typeof getState>;

  beforeAll(async () => {
    before = getState(campaignId);
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    const change: Record<string, object> = { bob: { position: { x: 5, y: 4 } }, [HIDDEN_TOKEN]: { position: { x: 4, y: 4 } }, orc: { position: { x: 4, y: 5 }, statBlock: { ...block, creatureType: 'Medium fiend (demon), chaotic evil' } } };
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().map((t) => ({ ...t, ...change[t.id] }))), lightingEnabled: false, wallSegments: toJson([]) } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { playersSeeTargetNumbers: false, automation: { effects: 'auto', attackDamage: 'suggest', deathSaves: 'auto', reactions: 'auto', effectClock: 'suggest' } } });
    const terror = {
      ...sheet(HIDDEN_SHEET_NAME), classes: [{ name: 'Barbarian', level: 14, subclass: 'Path of the Berserker' }, { name: 'Warlock', level: 6 }], level: 20, hp: { maximum: 200, current: 30, temporary: 0 },
      activeEffects: [{ id: 'r', name: 'Rage', until: 'manual' }], featuresAndTraits: [{ name: 'Retaliation', description: '' }, { name: 'Hurl Through Hell', description: '', uses: { max: 1, used: 0, recharge: 'long' } }],
    };
    for (const [id, data] of [[hiddenSheetId, terror], [bobPcId, { ...sheet('Brannoc'), featuresAndTraits: [{ name: 'Purity of Spirit', description: '' }] }]] as const) {
      kept.push([id, (await prisma.character.findUniqueOrThrow({ where: { id } })).data as object]);
      await prisma.character.update({ where: { id }, data: { data: toJson(data) } });
    }
    await barrier();
    for (const who of WHO) heard[who] = [];
    const order = [HIDDEN_TOKEN, 'orc', 'bob'];
    const turnOf = (acting: string) => setState(campaignId, {
      ...before, active: true, round: 9, currentTokenId: acting, turnId: randomUUID(),
      combatants: order.map((tokenId) => ({ ...before.combatants[0], tokenId, mapId, name: tokenId, characterId: tokenId === 'orc' ? null : tokenId === 'bob' ? bobPcId : hiddenSheetId, economy: undefined })),
    });
    const strike = async (actor: string, target: string, more: Record<string, unknown>) => {
      turnOf(actor);
      const asked = await ask('gm', 'combat.request', attack(actor, target, 300, more));
      expect(asked).toMatchObject({ ok: true });
      return asked.eventId!;
    };
    const card = (eventId: string) => (of('gm', 'reaction.offer') as ReactionOffer[]).find((o) => o.eventId === eventId);
    made.hurl = await strike(HIDDEN_TOKEN, 'bob', { weapon: { name: 'Claws' } });
    await until(() => !!card(made.hurl), 'the offer to hurl');
    expect(await ask('gm', 'reaction.resolve', { id: card(made.hurl)!.id, choice: 'use' })).toMatchObject({ ok: true });
    await until(() => last('gm', made.hurl)?.stage === 'applied', 'the hurling applied');
    for (const [prev, next, roundWrapped] of [[HIDDEN_TOKEN, 'orc', false], ['bob', HIDDEN_TOKEN, true], [HIDDEN_TOKEN, 'orc', false]] as const) await onTurnChange(server.io, campaignId, { prev, next, roundWrapped } as never);
    const scratch = await strike('orc', HIDDEN_TOKEN, {});
    await until(() => !!card(scratch), 'the chance to strike back');
    expect(card(scratch)).toMatchObject({ options: [{ name: 'Retaliation' }] });
    expect(await ask('gm', 'reaction.resolve', { id: card(scratch)!.id, choice: 'skip' })).toMatchObject({ ok: true });
    made.blow = await strike('orc', HIDDEN_TOKEN, { damage: { expression: '1d1+59', parts: [{ expression: '1d1+59', type: 'fire' }] } });
    await until(() => last('gm', made.blow)?.stage === 'applied', 'the blow applied');
    turnOf('orc');
    made.warded = (await ask('gm', 'combat.request', attack('orc', 'bob', 300, { roll: { expression: '1d20+300' } }))).eventId!;
    await until(() => !!last('gm', made.warded)?.roll, 'the hindered attack');
    await barrier();
    for (const who of WHO) acted[who] = [...heard[who]];
  });

  afterAll(async () => {
    setState(campaignId, before);
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    for (const [id, data] of kept) await prisma.character.update({ where: { id }, data: { data: toJson(data) } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()) } });
  });

  it('tells the GM all of it, so the checks below are meaningful', () => {
    expect(last('gm', made.hurl)).toMatchObject({ secret: true, offered: [{ name: 'Hurl Through Hell', spent: true }] });
    expect(last('gm', made.warded)).toMatchObject({ roll: { mode: 'disadvantage' }, targets: [{ byTraits: ['Protected against creatures of its type'] }] });
    const text = JSON.stringify(acted.gm);
    for (const name of ['returns to the space it left', 'Constitution Save (Relentless Rage)', 'Purity of Spirit']) expect(text).toContain(name);
  });

  it.each(MEMBERS)('%s reads none of it, live or in the history', async (who) => {
    // A PC's sheet is everybody's to read, Bob's Purity of Spirit with it.
    const text = JSON.stringify(acted[who].filter(([e]) => e !== 'character.updated'));
    expect(found(text, HIDDEN_FORMS)).toEqual([]);
    expect(found(text, FEATURE_FORMS)).toEqual([]);
    expect(combatEvents(acted[who], made.hurl)).toEqual([]);
    expect(of(who, 'reaction.offer')).toEqual([]);
    const agent = request.agent(app);
    expect((await agent.post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
    expect(found(await historyText(agent), FEATURE_FORMS)).toEqual([]);
  });
});

/**
 * An invisible villain on a lit map, once with a stat block and hostile, once with a sheet as the app places it: a player's kind of token,
 * no disposition, nobody's (services/sides.ts). Marked an NPC's, or never marked and the GM's, it is hidden from the players in every
 * send as the first is. A player's character whose player is away is invisible to nobody at the table.
 */
describe('an invisible villain with a sheet', () => {
  const GHOST = `ghost-${runId}`;
  const KINDS = {
    block: { type: 'npc', disposition: 'hostile', characterId: null },
    marked: { type: 'player', disposition: null, characterId: 'npc' },
    unmarked: { type: 'player', disposition: null, characterId: 'npc' },
    away: { type: 'player', disposition: null, characterId: 'pc' },
  } as const;
  type Kind = keyof typeof KINDS;
  const sent = {} as Record<Kind, Record<Who, { events: string[]; told: boolean; rest: boolean }>>;
  let before: ReturnType<typeof getState>;

  beforeAll(async () => {
    before = getState(campaignId);
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    clearState(campaignId);
    for (const kind of Object.keys(KINDS) as Kind[]) {
      const { characterId, ...as } = KINDS[kind];
      await prisma.character.update({ where: { id: npcId }, data: { npc: kind === 'unmarked' ? null : true } });
      const ghost = { ...tokens().find((t) => t.id === 'orc')!, id: GHOST, name: GHOST, position: { x: 4, y: 3 }, conditions: ['Invisible'], showHpBar: false, controlledBy: null, ...as, characterId: characterId === 'npc' ? npcId : characterId === 'pc' ? bobPcId : null };
      const others = tokens().filter((t) => ['pc', 'bob'].includes(t.id)).map((t) => ({ ...t, position: { x: t.id === 'pc' ? 2 : 6, y: 3 } }));
      await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([...others, ghost]), lightingEnabled: true, globalIllumination: true, wallSegments: toJson([]) } });
      await barrier();
      for (const who of WHO) heard[who] = [];
      sockets.gm.emit('map.change', { mapId });
      await until(() => WHO.every((who) => of(who, 'map.changed').length > 0), 'the map on every socket');
      // Carried a square and put down.
      sockets.gm.emit('token.move', { tokenId: GHOST, mapId, x: 4, y: 4 });
      sockets.gm.emit('token.move.end', { tokenId: GHOST, mapId, x: 4, y: 4, placeAnyway: true });
      await until(() => of('gm', 'token.moved').some((p) => JSON.stringify(p).includes(GHOST)), 'the move told');
      await barrier();
      sent[kind] = {} as never;
      for (const who of WHO) {
        const agent = request.agent(app);
        expect((await agent.post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
        const map = await agent.get(`/api/campaigns/${campaignId}/maps/${mapId}`);
        expect(map.status).toBe(200);
        const naming = heard[who].filter(([e, p]) => e !== 'token:disappeared' && JSON.stringify(p).includes(GHOST));
        sent[kind][who] = { events: heard[who].map(([e]) => e).sort(), told: naming.length > 0, rest: JSON.stringify(map.body).includes(GHOST) };
      }
    }
  });

  afterAll(async () => {
    setState(campaignId, before);
    await prisma.character.update({ where: { id: npcId }, data: { npc: true } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()), lightingEnabled: false, globalIllumination: false } });
  });

  it('is sent to the GM, so the checks below are meaningful', () => {
    for (const kind of Object.keys(KINDS) as Kind[]) expect(sent[kind].gm).toMatchObject({ told: true, rest: true });
  });

  it.each(MEMBERS)('%s is sent the same as of one with a stat block: nothing', (who) => {
    expect(sent.block[who]).toMatchObject({ told: false, rest: false });
    expect(sent.marked[who]).toEqual(sent.block[who]);
    expect(sent.unmarked[who]).toEqual(sent.block[who]);
  });

  it('its side changed and changed back, by its disposition or the mark of its sheet, it is gone again', async () => {
    const http = request.agent(app);
    expect((await http.post('/api/auth/login').send({ email: email('gm'), password: TEST_PASSWORD })).status).toBe(200);
    const token = (body: object) => http.put(`/api/campaigns/${campaignId}/maps/${mapId}/tokens/${GHOST}`).send(body);
    const mark = (npc: boolean) => http.put(`/api/characters/${npcId}`).send({ npc });
    await prisma.character.update({ where: { id: npcId }, data: { npc: true } });
    const others = tokens().filter((t) => ['pc', 'bob'].includes(t.id)).map((t) => ({ ...t, position: { x: t.id === 'pc' ? 2 : 6, y: 3 } }));
    const ghost = { ...tokens().find((t) => t.id === 'orc')!, id: GHOST, name: GHOST, position: { x: 4, y: 3 }, conditions: ['Invisible'], showHpBar: false, controlledBy: null, type: 'player', disposition: null, characterId: npcId };
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([...others, ghost]) } });
    /** Who holds the creature after the change: by the last map each was sent, and by every other event since. */
    const after = async (change: () => PromiseLike<{ status: number }>) => {
      for (const who of WHO) heard[who] = [];
      expect((await change()).status).toBe(200);
      // A changed mark sends the map to the players alone.
      await until(() => MEMBERS.every((who) => of(who, 'map.changed').length > 0), 'the map after the change');
      await barrier();
      return MEMBERS.filter((who) => JSON.stringify(of(who, 'map.changed').at(-1)).includes(GHOST)
        || heard[who].some(([e, p]) => !['map.changed', 'token:disappeared'].includes(e) && JSON.stringify(p).includes(GHOST)));
    };
    for (const [there, back] of [[() => token({ disposition: 'friendly' }), () => token({ disposition: null })], [() => mark(false), () => mark(true)]] as const) {
      expect(await after(there)).toEqual(['alice', 'bob']);
      expect(await after(back)).toEqual([]);
    }
  });

  it('a character whose player is away stays with those who look at it', () => {
    for (const who of ['alice', 'bob'] as const) expect(sent.away[who]).toMatchObject({ told: true, rest: true });
  });
});

/**
 * States of features (services/featureStates.ts): a hidden creature's rage from its start to its idle end, one the DM starts hidden on
 * Bob's character, and the marks of who attacked (services/idleTurn.ts).
 */
describe('the states of features', () => {
  const STATE_FORMS: Forms = { rage: /\brage\b/i, server: /stirred|switched|elsewhere|"dice":\{|"ends"/ };
  const acted = {} as Record<Who, Array<[string, unknown]>>;
  const kept: Array<[string, object]> = [];
  let before: ReturnType<typeof getState>;
  let refused: unknown;

  beforeAll(async () => {
    before = getState(campaignId);
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()), lightingEnabled: false, wallSegments: toJson([]) } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'auto', attackDamage: 'suggest' } } });
    const raging = (name: string) => ({ ...sheet(name), classes: [{ name: 'Barbarian', level: 5 }], hp: { maximum: 90, current: 90, temporary: 0 }, featuresAndTraits: [{ name: 'Rage', description: '', uses: { max: 3, used: 0, recharge: 'long' } }] });
    for (const [id, data] of [[hiddenSheetId, raging(HIDDEN_SHEET_NAME)], [bobPcId, raging('Brannoc')]] as const) {
      kept.push([id, (await prisma.character.findUniqueOrThrow({ where: { id } })).data as object]);
      await prisma.character.update({ where: { id }, data: { data: toJson(data) } });
    }
    await barrier();
    for (const who of WHO) heard[who] = [];
    setState(campaignId, {
      ...before, active: true, round: 9, currentTokenId: HIDDEN_TOKEN, turnId: randomUUID(), stirred: undefined, elsewhere: undefined, dice: undefined,
      combatants: [HIDDEN_TOKEN, 'orc', 'bob'].map((tokenId) => ({ ...before.combatants[0], tokenId, mapId, name: tokenId, characterId: tokenId === 'orc' ? null : tokenId === 'bob' ? bobPcId : hiddenSheetId, economy: undefined })),
    });
    const { effect } = switchableStates(raging('x')).find((s) => s.key === 'rage')!;
    const rage = (characterId: string, more: object = {}) => ask('gm', 'effect.apply', { targets: [{ characterId }], effect, sourceCharacterId: characterId, ...more }) as Promise<{ ok: boolean; applied?: string[] }>;
    const own = await rage(hiddenSheetId);
    expect(own).toMatchObject({ ok: true });
    refused = await ask('bob', 'effect.end', { id: own.applied![0], undo: true });
    expect(await rage(bobPcId, { hidden: true })).toMatchObject({ ok: true });
    // It has to miss: a natural 20 would hit Bob, whose rage is then no longer idle.
    const dice = jest.spyOn(Math, 'random').mockReturnValue(0.5);
    try { expect(await ask('gm', 'combat.request', attack(HIDDEN_TOKEN, 'bob', 0, { roll: { expression: '1d20-300' } }))).toMatchObject({ ok: true }); } finally { dice.mockRestore(); }
    // The hidden creature's turn after an attack, Bob's with a rage he does not know of, and one of the hidden creature's known to be idle.
    for (const [prev, next, roundWrapped] of [[HIDDEN_TOKEN, 'orc', false], ['bob', HIDDEN_TOKEN, true], [HIDDEN_TOKEN, 'orc', false]] as const) {
      await onTurnChange(server.io, campaignId, { prev, next, roundWrapped, by: 'player' });
    }
    await barrier();
    for (const who of WHO) acted[who] = [...heard[who]];
  });

  afterAll(async () => {
    setState(campaignId, before);
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    for (const [id, data] of kept) await prisma.character.update({ where: { id }, data: { data: toJson(data) } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()) } });
  });

  it('tells the GM all of it, so the checks below are meaningful', () => {
    const text = JSON.stringify(acted.gm);
    expect(text).toContain('Rage: is over: no attack on an enemy');
    // Bob's, which only the DM can end by one press.
    expect(text).toMatch(/Rage: ends now unless[^{}]*"ends":/);
    expect(text).toContain('"canUndo":true');
    expect(text).not.toMatch(/stirred|switched|"dice":\{/);
  });

  it.each(MEMBERS)('%s reads none of it, and a player\'s Undo is answered as for an effect that is not there', (who) => {
    // Bob's own sheet lists the feature: that is his to read, not that it is on.
    const text = JSON.stringify(acted[who].filter(([e]) => e !== 'character.updated'));
    expect(found(text, HIDDEN_FORMS)).toEqual([]);
    expect(found(text, STATE_FORMS)).toEqual([]);
    expect(refused).toEqual({ ok: false, error: 'Effect not found' });
  });
});

/**
 * A hidden creature's Draconic Presence and Quivering Palm on Bob's character, a Sanctuary the DM hides on an orc Alice attacks, and
 * an attack Bob's character may turn on another with the hidden creature beside it (services/effectClock.ts auraSaveHook,
 * hitFollowUps.ts `mark`, wards.ts, combatEvents.ts openMissedWindow).
 */
describe.each([['hidden by hand', false], ['under the painted fog', true]])('a presence, a mark and a ward the DM hides, and an attack turned away beside a creature %s', (_, fogged) => {
  const FEATURE_FORMS: Forms = { presence: /draconic|presence/i, palm: /quivering|"mark"/i, ward: /sanctuary/i, server: /"redirect|toZero|auraSave/ };
  const acted = {} as Record<Who, Array<[string, unknown]>>;
  const kept: Array<[string, object]> = [];
  let before: ReturnType<typeof getState>;
  let [open, warded] = [{} as object, {} as object];
  let turned = '';

  beforeAll(async () => {
    before = getState(campaignId);
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    const change: Record<string, object> = { bob: { position: { x: 5, y: 5 } }, [HIDDEN_TOKEN]: { position: { x: 4, y: 4 } }, orc: { position: { x: 4, y: 5 } }, pc: { position: { x: 3, y: 5 } } };
    // Under the fog the creature is not hidden by hand, and neither is its presence.
    if (fogged) change[HIDDEN_TOKEN] = { ...change[HIDDEN_TOKEN], visible: true };
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().map((t) => ({ ...t, ...change[t.id] }))), lightingEnabled: false, wallSegments: toJson([]), fogEnabled: fogged, fogData: fogged ? noFog({ x: 4, y: 4 }) : noFog() } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { playersSeeTargetNumbers: false, automation: { effects: 'auto', attackDamage: 'suggest', reactions: 'auto' } } });
    const terror = {
      ...sheet(HIDDEN_SHEET_NAME), classes: [{ name: 'Sorcerer', level: 18, subclass: 'Draconic Bloodline' }, { name: 'Monk', level: 17 }], hp: { maximum: 200, current: 200, temporary: 0 }, concentration: null,
      featuresAndTraits: [{ name: 'Draconic Presence', description: '' }, { name: 'Quivering Palm', description: '' }, { name: 'Sorcery Points', description: '', pool: { max: 18, used: 0, recharge: 'long' } }, { name: 'Ki', description: '', pool: { max: 17, used: 0, recharge: 'short' } }],
    };
    for (const [id, data] of [[hiddenSheetId, terror], [bobPcId, { ...sheet('Brannoc'), featuresAndTraits: [{ name: 'Stand Against the Tide', description: '' }] }]] as const) {
      kept.push([id, (await prisma.character.findUniqueOrThrow({ where: { id } })).data as object]);
      await prisma.character.update({ where: { id }, data: { data: toJson(data) } });
    }
    await barrier();
    for (const who of WHO) heard[who] = [];
    const turnOf = (acting: string) => setState(campaignId, {
      ...before, active: true, round: 9, currentTokenId: acting, turnId: randomUUID(),
      combatants: [HIDDEN_TOKEN, 'orc', 'bob', 'pc'].map((tokenId) => ({ ...before.combatants[0], tokenId, mapId, name: tokenId, characterId: tokenId === 'orc' ? null : tokenId === 'bob' ? bobPcId : tokenId === 'pc' ? wizardId : hiddenSheetId, economy: undefined })),
    });
    const card = (eventId: string, text: string) => (of('gm', 'reaction.offer') as ReactionOffer[]).find((o) => o.eventId === eventId && o.text?.includes(text));
    // The presence: Bob's turn starts in it, his d20 a 1.
    const { effect } = switchableStates(terror).find((s) => s.key === 'draconic-fear')!;
    expect(await ask('gm', 'effect.apply', { targets: [{ characterId: hiddenSheetId }], effect, sourceCharacterId: hiddenSheetId, hidden: !fogged })).toMatchObject({ ok: true });
    turnOf('bob');
    const dice = jest.spyOn(Math, 'random').mockReturnValue(0);
    await onTurnChange(server.io, campaignId, { prev: 'orc', next: 'bob', roundWrapped: false } as never);
    dice.mockRestore();
    // The mark, past the card of Stunning Strike.
    turnOf(HIDDEN_TOKEN);
    const blow = (await ask('gm', 'combat.request', attack(HIDDEN_TOKEN, 'bob', 300, { weapon: { name: 'Unarmed Strike' }, weaponAttack: { range: 5, properties: [] } }))).eventId!;
    await until(() => !!card(blow, 'Stunning Strike'), 'the first offer');
    await ask('gm', 'reaction.resolve', { id: card(blow, 'Stunning Strike')!.id, choice: 'skip' });
    await until(() => !!card(blow, 'Quivering Palm'), 'the offer to set the mark');
    expect(await ask('gm', 'reaction.resolve', { id: card(blow, 'Quivering Palm')!.id, choice: 'use' })).toMatchObject({ ok: true });
    await until(() => last('gm', blow)?.stage === 'applied', 'the mark set');
    // The ward on the orc: Alice's attack is answered as without it.
    turnOf('pc');
    open = await ask('alice', 'combat.request', attack('pc', 'orc', 5));
    await prisma.activeEffect.create({ data: { campaignId, targetTokenId: 'orc', sourceCharacterId: npcId, hidden: true, effect: toJson(srdSpellEffect('sanctuary')) } });
    turnOf('pc');
    warded = await ask('alice', 'combat.request', attack('pc', 'orc', 5));
    await prisma.activeEffect.deleteMany({ where: { campaignId, targetTokenId: 'orc' } });
    // The orc misses Bob: Alice's character stands beside it, and so does the hidden creature.
    turnOf('orc');
    turned = (await ask('gm', 'combat.request', attack('orc', 'bob', 2, { weaponAttack: { range: 5, properties: [] } }))).eventId!;
    await until(() => !!card(turned, 'Stand Against the Tide'), 'the chance to turn the attack');
    await barrier();
    for (const who of WHO) acted[who] = [...heard[who]];
    await ask('gm', 'reaction.resolve', { id: card(turned, 'Stand Against the Tide')!.id, choice: 'skip' });
    await until(() => last('gm', turned)?.stage === 'applied', 'the miss closed');
  });

  afterAll(async () => {
    setState(campaignId, before);
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    for (const [id, data] of kept) await prisma.character.update({ where: { id }, data: { data: toJson(data) } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()), fogEnabled: false, fogData: noFog() } });
  });

  it('tells the GM all of it, so the checks below are meaningful', () => {
    const text = JSON.stringify(acted.gm);
    for (const what of ['Wisdom saving throw, DC', 'It is frightened until the aura ends', 'Quivering Palm', 'Sanctuary: ']) expect(text).toContain(what);
  });

  it('a player\'s attack on a creature with a hidden ward is answered as any other', () => {
    expect(Object.keys(warded)).toEqual(Object.keys(open));
    expect(warded).toMatchObject({ ok: true });
  });

  it('only Bob is offered to turn the attack, and on no creature he is not sent', () => {
    const cards = (who: Who) => (acted[who].filter(([e]) => e === 'reaction.offer').map(([, p]) => p) as ReactionOffer[]).filter((o) => o.eventId === turned);
    expect(MEMBERS.filter((who) => cards(who).length > 0)).toEqual(['bob']);
    expect(cards('bob')[0].options!.map((o) => o.key)).toEqual(['feature:stand against the tide>pc']);
    expect(MEMBERS.filter((who) => who !== 'bob' && combatEvents(acted[who], turned).some((e) => e.stage === 'awaitingReaction'))).toEqual(MEMBERS.filter((who) => who !== 'bob' && combatEvents(acted[who], turned).length > 0));
  });

  it.each(MEMBERS)('%s reads none of the rest, live or in the history', async (who) => {
    const text = JSON.stringify(acted[who].filter(([e]) => e !== 'character.updated'));
    expect(found(text, HIDDEN_FORMS)).toEqual([]);
    expect(found(text, FEATURE_FORMS)).toEqual([]);
    const agent = request.agent(app);
    expect((await agent.post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
    expect(found(await historyText(agent), FEATURE_FORMS)).toEqual([]);
  });
});

/**
 * The traits of a stat block (utils/rules/creatureTraits.ts) on an orc Alice controls, whose stat block she is not sent:
 * its attack with an ally beside the target, its save against a spell, its save at 0 hit points, then a hit by hand.
 */
describe('a creature with traits, controlled by a player who is not sent its stat block', () => {
  const TRAITS = ['Pack Tactics', 'Magic Resistance', 'Undead Fortitude'];
  const TRAIT_FORMS: Forms = Object.fromEntries(TRAITS.map((name) => [name, new RegExp(name, 'i')]));
  const acted = {} as Record<Who, Array<[string, unknown]>>;
  const made4 = { attack: '', save: '' };
  let from = new Date();

  beforeAll(async () => {
    const orc = { position: { x: 3, y: 1 }, controlledBy: ids.alice, hp: { current: 20, max: 20, temp: 0 }, statBlock: { ...block, savingThrows: { dex: -30, con: 90 }, traits: TRAITS.map((name) => ({ name, description: PROSE })) } };
    await prisma.map.update({
      where: { id: mapId },
      data: { tokens: toJson(tokens().map((t) => (t.id === 'orc' ? { ...t, ...orc } : t.id === 'warden' ? { ...t, position: { x: 2, y: 2 } } : t))), lightingEnabled: false, wallSegments: toJson([]) },
    });
    await prisma.campaign.update({ where: { id: campaignId }, data: { playersSeeTargetNumbers: false, automation: { effects: 'auto', attackDamage: 'suggest' } } });
    await barrier();
    from = new Date();
    for (const who of WHO) heard[who] = [];
    const bite = await ask('alice', 'combat.request', { kind: 'attack', mapId, actorTokenId: 'orc', targetTokenId: 'bob', roll: { expression: '1d20-30' }, damage: { expression: '1d1' } });
    expect(bite).toMatchObject({ ok: true });
    const save = await ask('gm', 'combat.request', {
      kind: 'save', mapId, actorTokenId: null, targetTokenIds: ['orc'], ability: 'dex', dc: DC, spell: { name: 'Fireball', slotLevel: 3 }, onSuccess: 'half',
      damage: { expression: '1d1+29', parts: [{ expression: '1d1+29', type: 'fire' }] },
    });
    expect(save).toMatchObject({ ok: true });
    Object.assign(made4, { attack: bite.eventId!, save: save.eventId! });
    expect(await ask('alice', 'combat.save', { eventId: made4.save, tokenId: 'orc', choice: 'roll' })).toMatchObject({ ok: true });
    await until(() => WHO.every((who) => last(who, made4.save)?.stage === 'applied'), 'the applied Fireball');
    expect(await ask('gm', 'token.damage', { mapId, tokenId: 'orc', parts: [{ amount: 5, type: 'fire' }] })).toMatchObject({ ok: true, hp: { current: 1 } });
    await until(() => of('gm', 'effect.hook').length === 2, 'both notices of the trait');
    await barrier();
    await reload(made4.save);
    for (const who of WHO) acted[who] = [...heard[who]];
  });

  it('counts each trait and names it to the GM, so the checks below are meaningful', () => {
    expect(last('gm', made4.attack)).toMatchObject({ roll: { mode: 'advantage' }, targets: [{ byTraits: ['Pack Tactics'] }] });
    expect(last('gm', made4.save)!.targets[0].byTraits).toEqual(['Magic Resistance', 'Undead Fortitude']);
    expect(found(JSON.stringify(acted.gm), TRAIT_FORMS)).toEqual(TRAITS);
  });

  it.each(MEMBERS)('%s reads no trait by any event, in the history or in the AI summary', async (who) => {
    expect(found(JSON.stringify(acted[who]), TRAIT_FORMS)).toEqual([]);
    expect(JSON.stringify(acted[who])).not.toContain('byTraits');
    expect(acted[who].filter(([e]) => e === 'effect.hook' || e === 'dice.rolled.secret')).toEqual([]);
    const agent = request.agent(app);
    expect((await agent.post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
    expect(found(await historyText(agent), TRAIT_FORMS)).toEqual([]);
    expect(found(JSON.stringify(await openCombatEvents(campaignId, ROLE[who], ids[who])), TRAIT_FORMS)).toEqual([]);
    expect(found(await visibleLog(campaignId, ids[who], false, from, new Date()), TRAIT_FORMS)).toEqual([]);
  });
});

/**
 * Alice's cast without its material component, refused with an offer to pass it (services/castComponents.ts), then one that
 * uses a material up; and Alice's character killed outright where the campaign leaves that to the GM.
 */
describe('a cast that lacks a material component, and a death the GM is told of', () => {
  const MATERIAL_FORMS: Forms = { missing: /missing material/i, text: /blue opal worth/i, anyway: /"anyway"/, instant: /instant death/i };
  const spell = { name: `Opal Mending ${runId}`, slotLevel: 3 };
  const acted = {} as Record<Who, Array<[string, unknown]>>;
  let rulesBefore: Prisma.JsonValue;

  beforeAll(async () => {
    rulesBefore = (await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId } })).rules;
    await prisma.spellTemplate.create({ data: { name: spell.name, campaignId, level: 3, school: 'Necromancy', components: 'V, S, M (a blue opal worth 300 gp, which the spell consumes)' } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()), lightingEnabled: false, wallSegments: toJson([]) } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { rules: { materialComponents: 'costly', instantDeath: true }, automation: { effects: 'suggest', deathSaves: 'suggest' } } });
    const cast = (over: object = {}) => ask('alice', 'combat.request', { mapId, kind: 'effect', actorTokenId: 'pc', targetTokenIds: ['bob'], spell, ...over });
    await barrier();
    for (const who of WHO) heard[who] = [];
    expect(await cast()).toEqual({ ok: false, error: expect.stringMatching(/^Missing material component: a blue opal worth/), anyway: true });
    expect(await cast({ anyway: true })).toMatchObject({ ok: true });
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson({ ...wizard(), hp: { maximum: 30, current: 10, temporary: 0 }, inventory: [{ name: 'Blue opal', value: 300 }] }) } });
    expect(await cast()).toMatchObject({ ok: true });
    expect(await ask('gm', 'character.hp.update', { characterId: wizardId, delta: -40 })).toMatchObject({ ok: true });
    await until(() => of('gm', 'effect.hook').length > 0, 'the notice of the death');
    await barrier();
    for (const who of WHO) acted[who] = [...heard[who]];
  });
  afterAll(async () => {
    await prisma.spellTemplate.deleteMany({ where: { name: spell.name } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { rules: rulesBefore ?? {}, automation: {} } });
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson(wizard()) } });
  });

  it('answers Alice and tells the GM, so the checks below are meaningful', () => {
    expect(found(JSON.stringify(acted.alice), MATERIAL_FORMS)).toEqual(['missing', 'text', 'anyway']);
    expect(found(JSON.stringify(acted.gm), MATERIAL_FORMS)).toEqual(['instant']);
  });

  it.each(MEMBERS.filter((who) => who !== 'alice'))('%s reads neither', (who) => {
    expect(found(JSON.stringify(acted[who]), MATERIAL_FORMS)).toEqual([]);
  });
});

/**
 * Alice hides in clear view of a creature nobody is sent (services/stealth.ts sayInView, 2027-01-01): the DMs are told who sees her, and
 * her own answer is the same as where nobody does.
 */
describe('hiding in clear view of a hidden creature', () => {
  const VIEW: Forms = { view: /clear view/i, rule: /sees it clearly/i, watcher: new RegExp(HIDDEN_NAME) };
  const acted = {} as Record<Who, Array<[string, unknown]>>;
  let seen: Reply, unseen: Reply;

  beforeAll(async () => {
    const at = (x: number) => tokens().map((t) => (t.id === HIDDEN_TOKEN ? { ...t, disposition: 'hostile', position: { x, y: 1 } } : t.id === 'pc' ? { ...t, position: { x: 1, y: 1 } } : t));
    const light = { lightingEnabled: true, globalIllumination: true };
    await prisma.map.update({ where: { id: mapId }, data: { ...light, tokens: toJson(at(4)), wallSegments: toJson([]) } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { standardActions: 'auto' } } });
    await barrier();
    for (const who of WHO) heard[who] = [];
    seen = await ask('alice', 'stealth.roll', { tokenId: 'pc' });
    await until(() => of('gm', 'effect.hook').length > 0, 'the notice');
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(at(4)), wallSegments: toJson([{ id: 'w', x1: 150, y1: -500, x2: 150, y2: 5000, type: 'wall' }]) } });
    unseen = await ask('alice', 'stealth.roll', { tokenId: 'pc' });
    await barrier();
    for (const who of WHO) acted[who] = [...heard[who]];
  });
  afterAll(async () => {
    await ask('gm', 'stealth.clear', {});
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()), lightingEnabled: false, wallSegments: toJson([]) } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: {} } });
  });

  it('tells the GM who sees her, so the check below is meaningful', () => {
    expect(found(JSON.stringify(acted.gm), VIEW)).toEqual(['view', 'rule', 'watcher']);
  });

  it.each(MEMBERS)('%s reads nothing of it', (who) => {
    expect(found(JSON.stringify(acted[who]), VIEW)).toEqual([]);
    expect(acted[who].filter(([e]) => e === 'effect.hook')).toEqual([]);
  });

  it('answers Alice alike', () => {
    expect(Object.keys(seen).sort()).toEqual(Object.keys(unseen).sort());
  });
});

/**
 * Hiding that an attack ends (services/stealth.ts endHiding), of a creature nobody is sent and of Alice's own; her cast in a
 * silence the DM keeps to themselves (services/castComponents.ts voiceOf); and a spell's area that a wall stops.
 */
describe('an attack out of hiding, a silence kept from the players, and an area stopped by a wall', () => {
  const HIDING_FORMS: Forms = { hiding: /no longer hiding/i, stealth: /stealth/i, speak: /cannot speak/i };
  const spell = { name: `Spoken Word ${runId}`, slotLevel: 1 };
  const acted = {} as Record<Who, Array<[string, unknown]>>;
  let rulesBefore: Prisma.JsonValue;
  let fight: ReturnType<typeof getState>;
  let free: Reply, silenced: Reply, followed: Reply, walled: Reply, open: Reply;

  beforeAll(async () => {
    // An earlier fight would count the actions.
    fight = getState(campaignId);
    clearState(campaignId);
    rulesBefore = (await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId } })).rules;
    await prisma.spellTemplate.create({ data: { name: spell.name, campaignId, level: 1, school: 'Evocation', components: 'V' } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()), lightingEnabled: false, wallSegments: toJson([]) } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { rules: {}, automation: { effects: 'auto', standardActions: 'auto' } } });
    await ask('gm', 'stealth.roll', { tokenId: HIDDEN_TOKEN, bonus: 5 });
    await ask('gm', 'stealth.roll', { tokenId: 'pc', bonus: 5 });
    await barrier();
    for (const who of WHO) heard[who] = [];
    const cast = () => ask('alice', 'combat.request', { mapId, kind: 'effect', actorTokenId: 'pc', targetTokenIds: ['bob'], spell });
    const blast = () => ask('alice', 'combat.request', { mapId, kind: 'save', ability: 'dex', actorTokenId: 'pc', targetTokenIds: [], spell, area: { shape: 'sphere', anchorX: 0, anchorY: 0, sizeFt: 5, exact: true } });
    expect(await ask('gm', 'combat.request', { mapId, kind: 'attack', actorTokenId: HIDDEN_TOKEN, targetTokenId: 'bob', roll: { expression: '1d20-30' } })).toMatchObject({ ok: true });
    expect(await ask('alice', 'combat.request', { mapId, kind: 'attack', actorTokenId: 'pc', targetTokenId: 'orc', roll: { expression: '1d20-30' } })).toEqual({ ok: true, eventId: expect.any(String), groupId: null });
    free = await cast();
    open = await blast();
    const map = await prisma.map.findUniqueOrThrow({ where: { id: mapId } });
    await prisma.mapArea.create({ data: { mapId, authorId: ids.gm, audience: 'GM', shape: 'cube', anchorX: (map.width * map.gridSize) / 2, anchorY: (map.height * map.gridSize) / 2, sizeFt: 500, exact: true, element: 'none', effect: 'none', label: 'Silence' } });
    silenced = await cast();
    // A silence every player may have, but on a creature nobody is sent.
    await prisma.mapArea.updateMany({ where: { mapId, label: 'Silence' }, data: { audience: 'ALL', followTokenId: HIDDEN_TOKEN } });
    followed = await cast();
    // Hidden again by her own roll, and ended by her own attack: hers alone.
    await ask('alice', 'stealth.roll', { tokenId: 'pc' });
    expect(await ask('alice', 'combat.request', { mapId, kind: 'attack', actorTokenId: 'pc', targetTokenId: 'orc', roll: { expression: '1d20-30' } })).toMatchObject({ ok: true });
    await prisma.map.update({ where: { id: mapId }, data: { wallSegments: toJson([{ id: 'w', x1: 10, y1: -500, x2: 10, y2: 500, type: 'wall' }]) } });
    walled = await blast();
    await until(() => of('gm', 'effect.hook').length >= 5, 'the notices');
    await barrier();
    for (const who of WHO) acted[who] = [...heard[who]];
  });
  afterAll(async () => {
    putState(campaignId, fight);
    await prisma.mapArea.deleteMany({ where: { mapId, label: 'Silence' } });
    await prisma.spellTemplate.deleteMany({ where: { name: spell.name } });
    await prisma.map.update({ where: { id: mapId }, data: { wallSegments: toJson([]) } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { rules: rulesBefore ?? {}, automation: {} } });
  });

  it('tells the GM, so the checks below are meaningful', () => {
    expect(found(JSON.stringify(acted.gm), HIDING_FORMS)).toEqual(['hiding', 'stealth', 'speak']);
  });

  it('tells Alice alone that the hiding she rolled is over', () => {
    for (const who of WHO) expect(acted[who].filter(([e]) => e === 'stealth.ended').map(([, p]) => p)).toEqual(who === 'alice' ? [{ tokenId: 'pc' }] : who === 'gm' ? [{ tokenId: HIDDEN_TOKEN }, { tokenId: 'pc' }] : []);
  });

  it.each(MEMBERS)('%s reads nothing of it', (who) => {
    // Her own secret roll and its end aside.
    const own = who === 'alice' ? ['stealth.kept', 'stealth.ended', 'dice.rolled', 'ack:stealth.roll'] : [];
    expect(acted[who].filter(([e, p]) => !own.includes(e) && found(JSON.stringify(p), HIDING_FORMS).length > 0)).toEqual([]);
    expect(acted[who].filter(([e]) => e === 'effect.hook')).toEqual([]);
  });

  it('answers Alice the same with and without the silence, and with and without the wall', () => {
    expect({ ...silenced, eventId: '' }).toEqual({ ...free, eventId: '' });
    expect({ ...followed, eventId: '' }).toEqual({ ...free, eventId: '' });
    expect({ ...walled, eventId: '' }).toEqual({ ...open, eventId: '' });
  });
});

/**
 * SRD 5.1's Fey Ancestry and Relentless Endurance: a Sleep that does not take, put on by hand and cast in an event, on an
 * orc Alice controls and on the Warden's NPC sheet; a Small orc's swing with a heavy weapon; and a hit that leaves the
 * Warden 1 hit point, then another that a feature's own effects stop, after a save of theirs that fails.
 */
describe('a creature magic cannot put to sleep, a Small one with a heavy weapon, and one that endures a blow', () => {
  const RULE_FORMS: Forms = { sleep: /magical sleep|immune/i, fey: /fey ancestry/i, heavy: /heavy weapon|small/i, relentless: /relentless|instead of 0/i, own: /barrow will|grave ward|thorn husk/i };
  const acted = {} as Record<Who, Array<[string, unknown]>>;
  const made6 = { sleep: '', swing: '', blow: '', again: '' };
  const keeps = (name: string, modifier: object) => ({ name, uses: { max: 1, used: 0, recharge: 'long' }, effects: [{ name, source: { kind: 'feature', name }, modifiers: [modifier] }] });
  let from = new Date();
  let npcBefore: object;

  beforeAll(async () => {
    npcBefore = (await prisma.character.findUniqueOrThrow({ where: { id: npcId } })).data as object;
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await prisma.character.update({ where: { id: npcId }, data: { data: toJson({ ...npcBefore, race: 'Elf', hp: { maximum: 40, current: 10, temporary: 0 }, featuresAndTraits: ['Fey Ancestry', { name: 'Relentless Endurance', uses: { max: 1, used: 0, recharge: 'long' } },
      keeps('Barrow Will', { kind: 'zeroHpSave', ability: 'cha', dc: 30, dcDamage: true, spends: true }), keeps('Grave Ward', { kind: 'zeroHpStay' }),
      keeps('Thorn Husk', { kind: 'reflect', on: 'hit', amount: 3, type: 'necrotic' })] }) } });
    const orc = { controlledBy: ids.alice, statBlock: { ...block, creatureType: 'Small humanoid', traits: [{ name: 'Fey Ancestry', description: PROSE }] } };
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().map((t) => (t.id === 'orc' ? { ...t, ...orc } : t))), lightingEnabled: false, wallSegments: toJson([]) } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { playersSeeTargetNumbers: false, automation: { effects: 'auto', attackDamage: 'suggest' } } });
    await barrier();
    from = new Date();
    for (const who of WHO) heard[who] = [];
    expect(await ask('gm', 'effect.apply', { targets: [{ tokenId: 'orc' }, { characterId: npcId }], effect: srdSpellEffect('sleep') })).toMatchObject({ ok: true });
    const event = async (payload: object) => (await ask('gm', 'combat.request', { mapId, ...payload })).eventId!;
    made6.sleep = await event({ kind: 'effect', actorTokenId: 'warden', targetTokenIds: ['orc'], spell: { name: 'Sleep', slotLevel: 1 } });
    made6.swing = await event({ kind: 'attack', actorTokenId: 'orc', targetTokenId: 'bob', roll: { expression: '1d20-30' }, weapon: { name: 'Greataxe' } });
    made6.blow = await event({ kind: 'attack', actorTokenId: 'orc', targetTokenId: 'warden', roll: { expression: '1d1+200' }, damage: { expression: '1d1+19' } });
    await until(() => last('gm', made6.blow)?.stage === 'applied', 'the applied blow');
    made6.again = await event({ kind: 'attack', actorTokenId: 'orc', targetTokenId: 'warden', roll: { expression: '1d1+200' }, damage: { expression: '1d1+19' } });
    await until(() => last('gm', made6.again)?.stage === 'applied', 'the second blow');
    await until(() => of('gm', 'effect.hook').length >= 7, 'the notices');
    await barrier();
    for (const who of WHO) acted[who] = [...heard[who]];
  });
  afterAll(async () => {
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await prisma.character.update({ where: { id: npcId }, data: { data: toJson(npcBefore) } });
  });

  it('acts each rule and names it to the GM, so the checks below are meaningful', () => {
    expect(acted.gm.filter(([e]) => e === 'effect.hook').map(([, p]) => (p as { text: string }).text)).toEqual(expect.arrayContaining([
      'Sleep: Immune to magical sleep (Fey Ancestry): the condition was not set',
      'Sleep: Orc: Immune to magical sleep (Fey Ancestry): the condition was not set',
      'Relentless Endurance: 1 hit point instead of 0, used until a long rest',
      'Grave Ward: 1 hit point instead of 0, used until a long rest',
      'Thorn Husk: the attacker takes 3 necrotic damage',
    ]));
    expect(last('gm', made6.sleep)!.targets[0].consequences).toBeUndefined();
    expect(last('gm', made6.swing)).toMatchObject({ roll: { mode: 'disadvantage' }, targets: [{ byTraits: ['Heavy weapon for a Small creature'] }] });
    expect(last('gm', made6.blow)!.targets[0].byTraits).toEqual(['Relentless Endurance']);
    expect(last('gm', made6.again)!.targets[0].byTraits).toEqual(['Grave Ward']);
    expect(found(JSON.stringify(acted.gm), RULE_FORMS)).toEqual(Object.keys(RULE_FORMS));
  });

  it.each(MEMBERS)('%s reads no trait, size or notice by any event, in the history or in the AI summary', async (who) => {
    expect(acted[who].filter(([e]) => e === 'effect.hook')).toEqual([]);
    expect(JSON.stringify(acted[who])).not.toContain('byTraits');
    const agent = request.agent(app);
    expect((await agent.post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
    for (const text of [JSON.stringify(acted[who]), await historyText(agent), JSON.stringify(await openCombatEvents(campaignId, ROLE[who], ids[who])), await visibleLog(campaignId, ids[who], false, from, new Date())]) {
      expect(found(text, RULE_FORMS)).toEqual([]);
    }
  });
});

/**
 * A creature's forms (services/creatureCombat.ts, utils/creatureForms.ts): Carl controls the vampire the GM turns into a bat and
 * into mist, hits and brings to 0; a hidden one changes too. Members are sent the token's size and hit points as ever, never the
 * form, the trait, the prompt or the state, and nobody but the GM changes a form.
 */
describe('a creature that changes its form, controlled by a player', () => {
  const SECRETS: Forms = { mist: /\bmist\b/i, bat: /\bbat\b/i, trait: /shapechanger/i, escape: /misty|resting place/i, state: /creatureState|token\.creature\.state/ };
  const told = {} as Record<Who, Array<[string, unknown]>>;
  const hiddenChange = {} as Record<Who, string[]>;
  let before: unknown;
  let from = new Date();

  beforeAll(async () => {
    before = (await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens;
    const vampire = { ...block, savingThrows: { dex: 9 }, traits: VAMPIRE_FORMS.traits };
    const lurker = { ...base, id: 'lurker', name: HIDDEN_NAME, visible: false, position: { x: 6, y: 2 }, controlledBy: null, type: 'npc', disposition: 'hostile', hp: { current: 9, max: 9, temp: 0 }, statBlock: vampire };
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([...tokens().map((t) => (t.id === 'orc' ? { ...t, controlledBy: ids.carl, statBlock: vampire, hp: { current: 30, max: 30, temp: 0 } } : t)), lurker]), lightingEnabled: false, wallSegments: toJson([]) } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { playersSeeDefenses: true, automation: { effects: 'auto' } } });
    await sendMap();
    await barrier();
    from = new Date();
    for (const who of WHO) heard[who] = [];
    expect(await ask('gm', 'token.creature.update', { mapId, tokenId: 'lurker', form: 'bat' })).toMatchObject({ ok: true });
    await barrier();
    for (const who of WHO) hiddenChange[who] = heard[who].map(([e]) => e).filter((e) => e === 'map.changed');
    for (const who of MEMBERS) expect(await ask(who, 'token.creature.update', { mapId, tokenId: 'orc', form: 'bat' })).toMatchObject({ ok: false });
    expect(await ask('gm', 'token.creature.update', { mapId, tokenId: 'orc', form: 'bat' })).toMatchObject({ ok: true });
    await barrier();
    expect(await ask('gm', 'token.creature.update', { mapId, tokenId: 'orc', form: 'mist' })).toMatchObject({ ok: true });
    expect(await ask('gm', 'token.damage', { mapId, tokenId: 'orc', parts: [{ amount: 5, type: 'slashing' }] })).toMatchObject({ ok: true, amount: 0 });
    const save = await ask('gm', 'combat.request', {
      kind: 'save', mapId, actorTokenId: null, targetTokenIds: ['orc'], ability: 'dex', dc: DC, spell: { name: 'Fireball', slotLevel: 3 }, onSuccess: 'half',
      damage: { expression: '1d1+1', parts: [{ expression: '1d1+1', type: 'fire' }] },
    });
    expect(save).toMatchObject({ ok: true });
    expect(await ask('carl', 'combat.save', { eventId: save.eventId!, tokenId: 'orc', choice: 'roll' })).toMatchObject({ ok: true });
    await until(() => last('gm', save.eventId!)?.stage === 'applied', 'the applied Fireball on mist');
    expect(last('gm', save.eventId!)!.targets[0].byTraits).toEqual(['Shapechanger (mist form)']);
    expect(await ask('gm', 'token.damage', { mapId, tokenId: 'orc', magical: true, parts: [{ amount: 999, type: 'fire' }] })).toMatchObject({ ok: true, hp: { current: 0 } });
    await until(() => of('gm', 'effect.hook').length > 0, 'the prompt of Misty Escape');
    await barrier();
    await reload(save.eventId!);
    for (const who of WHO) told[who] = [...heard[who]];
  });

  afterAll(async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { playersSeeDefenses: false, automation: {} } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(before) } });
  });

  it('reaches the GM whole, so its absence below is meaningful', () => {
    expect(found(JSON.stringify(told.gm), SECRETS)).toEqual(Object.keys(SECRETS));
  });

  it.each(MEMBERS)('%s sees the size change and reads nothing of why', async (who) => {
    const sizes = told[who].filter(([e]) => e === 'map.changed').map(([, p]) => (p as { mapData: { tokens: Array<{ id: string; size: { width: number } }> } }).mapData.tokens.find((t) => t.id === 'orc')?.size.width);
    expect(sizes).toEqual(expect.arrayContaining([0.5, 1]));
    expect(hiddenChange[who]).toEqual([]);
    expect(found(JSON.stringify(told[who]), SECRETS)).toEqual([]);
    const agent = request.agent(app);
    expect((await agent.post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
    expect(found(JSON.stringify((await agent.get(`/api/campaigns/${campaignId}/maps/${mapId}`).expect(200)).body), SECRETS)).toEqual([]);
    expect(found(await historyText(agent), SECRETS)).toEqual([]);
    expect(found(await visibleLog(campaignId, ids[who], false, from, new Date()), SECRETS)).toEqual([]);
  });
});

/**
 * An object the DM gave a substance (utils/rules/worldRules.ts TokenObject), every value set, controlled by Carl, with its
 * defenses and target numbers open: attacked, hit below its threshold, by poison and through it, met by a Fireball, and then
 * obscured. Members read what the damage did and never why, nor any value of `object`.
 */
describe('an object with a substance, controlled by a player', () => {
  const THRESHOLD = 37;
  const BREAK_DC = 29;
  const SECRETS: Forms = {
    field: /"object":\{/, substance: /mithral/i, sturdiness: /resilient/i, threshold: /damageThreshold|threshold/i, breakDc: /breakDc/, areas: /takesAreas/, immune: /objects are immune/i,
  };
  const told = {} as Record<Who, Array<[string, unknown]>>;
  let before: unknown;
  let from = new Date();

  beforeAll(async () => {
    before = (await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens;
    const statue = {
      ...base, id: 'statue', name: 'Statue', position: { x: 4, y: 6 }, type: 'object', controlledBy: ids.carl, showHpBar: true, hp: { current: 200, max: 200, temp: 0 },
      object: { substance: 'mithral', sturdiness: 'resilient', ac: 5, damageThreshold: THRESHOLD, breakDc: BREAK_DC, takesAreas: true },
    };
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([...tokens(), statue]), lightingEnabled: false, wallSegments: toJson([]) } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { playersSeeDefenses: true, playersSeeTargetNumbers: false, automation: { effects: 'auto', attackDamage: 'auto' } } });
    await barrier();
    from = new Date();
    for (const who of WHO) heard[who] = [];
    await sendMap();
    const strike = await ask('gm', 'combat.request', { kind: 'attack', mapId, actorTokenId: 'orc', targetTokenId: 'statue', roll: { expression: '1d1+30' }, damage: { expression: '1d1+8', parts: [{ expression: '1d1+8', type: 'slashing' }] } });
    expect(strike).toMatchObject({ ok: true });
    for (const parts of [[{ amount: 9, type: 'slashing' }], [{ amount: 90, type: 'poison' }], [{ amount: 40, type: 'slashing' }]]) expect(await ask('gm', 'token.damage', { mapId, tokenId: 'statue', parts })).toMatchObject({ ok: true });
    const save = await ask('gm', 'combat.request', {
      kind: 'save', mapId, actorTokenId: null, targetTokenIds: ['statue'], ability: 'dex', dc: DC, spell: { name: 'Fireball', slotLevel: 3 }, onSuccess: 'half',
      damage: { expression: '1d1+49', parts: [{ expression: '1d1+49', type: 'fire' }] },
    });
    expect(save).toMatchObject({ ok: true });
    await until(() => WHO.every((who) => last(who, save.eventId!)?.stage === 'applied'), 'the applied Fireball');
    const now = (await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens as unknown as Array<{ id: string }>;
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(now.map((t) => (t.id === 'statue' ? { ...t, controlledBy: null, obscured: true } : t))) } });
    await sendMap();
    await barrier();
    await reload(save.eventId!);
    for (const who of WHO) told[who] = [...heard[who]];
  });

  afterAll(async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { playersSeeDefenses: false, automation: {} } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(before) } });
  });

  it('reaches the GM whole, so its absence below is meaningful', () => {
    expect(found(JSON.stringify(told.gm), SECRETS)).toEqual(Object.keys(SECRETS));
  });

  it.each(MEMBERS)('%s is sent the token and none of what it is made of, live, with the map or in the log', async (who) => {
    expect(told[who].some(([e, p]) => e === 'map.changed' && (p as { mapData: { tokens: Array<{ id: string }> } }).mapData.tokens.some((t) => t.id === 'statue'))).toBe(true);
    expect(found(JSON.stringify(told[who]), SECRETS)).toEqual([]);
    const agent = request.agent(app);
    expect((await agent.post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
    expect(found(JSON.stringify((await agent.get(`/api/campaigns/${campaignId}/maps/${mapId}`).expect(200)).body), SECRETS)).toEqual([]);
    expect(found(await historyText(agent), SECRETS)).toEqual([]);
    expect(found(await visibleLog(campaignId, ids[who], false, from, new Date()), SECRETS)).toEqual([]);
  });
});

/**
 * What a creature casts and what decided a result (services/combatEventView.ts), on the lit map with the wall: the orc
 * east of it casts a named spell on Alice's wizard, Bob and a ghoul west of it with a DM-only condition that fails the
 * save, then a visible condition's ghoul. Alice is sent the targets, not the orc. No member reads the spell's name, its
 * slot, its damage's traits or the DM-only condition, on the event, the save prompt, a roll, the history, the re-send or
 * the AI summary; the visible condition is named to who is sent the ghoul.
 */
describe('a spell cast by a creature a member is not sent, on one with a DM-only condition', () => {
  const SPELL = `Cinder veil ${runId}`;
  const KEPT = 'Petrified';
  const SHOWN = 'Unconscious';
  type Roll = { combatEventId?: string; label: string | null };
  const cast = {} as Record<Who, Array<[string, unknown]>>;
  let eventId = '';
  let from = new Date();
  /** What this stretch adds: the masked actor's flag, and the reason of an automatic result (never `hidden`). */
  const ALLOWED_CAST: Record<string, string[]> = {
    'combat.event': ['actor.masked', 'targets[].automatic[].reason', 'targets[].automatic[].result'],
    // The visible ghoul's condition, as the map shows it.
    'map.changed': ['mapData.tokens[].conditions[]'],
  };
  const ghoul = (id: string, y: number, more: object) => ({ ...base, id, name: 'Ghoul', position: { x: 2, y }, controlledBy: null, type: 'npc', disposition: 'hostile', hp: { current: 22, max: 22, temp: 0 }, statBlock: { ac: 12, savingThrows: { dex: 0 } }, ...more });

  beforeAll(async () => {
    const at: Record<string, [number, number]> = { pc: [1, 1], bob: [2, 3], orc: [8, 6], warden: [9, 1], [HIDDEN_TOKEN]: [10, 10] };
    await prisma.map.update({
      where: { id: mapId },
      data: {
        tokens: toJson([
          ...tokens().map((t) => (at[t.id] ? { ...t, position: { x: at[t.id][0], y: at[t.id][1] } } : t)),
          ghoul('ghoul-kept', 5, { conditions: [KEPT], hiddenConditions: [KEPT] }), ghoul('ghoul-shown', 7, { conditions: [SHOWN] }),
        ]),
        lightingEnabled: true, globalIllumination: true, wallSegments: toJson([{ id: 'wall', x1: 300, y1: 0, x2: 300, y2: 600, type: 'wall' }]),
      },
    });
    await prisma.campaign.update({ where: { id: campaignId }, data: { playersSeeTargetNumbers: false, automation: { effects: 'suggest', attackDamage: 'suggest' } } });
    await barrier();
    from = new Date();
    for (const who of WHO) heard[who] = [];
    const asked = await ask('gm', 'combat.request', {
      kind: 'save', mapId, actorTokenId: 'orc', targetTokenIds: ['pc', 'bob', 'ghoul-kept', 'ghoul-shown'], ability: 'dex', dc: DC, spell: { name: SPELL, slotLevel: 7 },
      damage: { expression: '1d1+4', parts: [{ expression: '1d1+4', type: 'necrotic' }] },
    });
    expect(asked).toMatchObject({ ok: true });
    eventId = asked.eventId!;
    await until(() => of('alice', 'combat.save.prompt').length > 0, 'Alice\'s prompt');
    // The open prompt again, as a reload asks for it.
    sockets.alice.emit('reactions.request_state');
    await until(() => of('alice', 'combat.save.prompt').length > 1, 'Alice\'s prompt again');
    expect(await ask('alice', 'combat.save', { eventId, tokenId: 'pc', choice: 'roll' })).toMatchObject({ ok: true });
    expect(await ask('gm', 'combat.resolve', { eventId })).toMatchObject({ ok: true });
    await until(() => last('gm', eventId)?.stage === 'resolved', 'the resolved cast');
    await barrier();
    for (const who of WHO) { sockets[who].emit('reactions.request_state'); cast[who] = [...heard[who]]; }
  });

  it('sends the GM all of it, and Alice the event with its actor masked, so the checks below are meaningful', () => {
    const gm = last('gm', eventId)!;
    expect(gm).toMatchObject({ spell: { name: SPELL, slotLevel: 7 }, damage: { traits: { magical: true } } });
    expect(gm.targets.flatMap((t) => t.automatic ?? [])).toEqual([{ result: 'fail', reason: KEPT, hidden: true }, { result: 'fail', reason: SHOWN }]);
    expect(JSON.stringify(of('gm', 'combat.save.prompt'))).toContain(SPELL);
    expect(last('alice', eventId)?.actor).toMatchObject({ masked: true });
    expect(last('alice', eventId)?.targets.flatMap((t) => t.automatic ?? [])).toEqual([{ result: 'fail', reason: SHOWN }]);
    expect(cast.alice.filter(([e, p]) => e === 'dice.rolled' && (p as Roll).combatEventId === eventId).length).toBeGreaterThan(0);
  });

  it.each(MEMBERS)('%s receives no event and no field outside their allowlist: the reason is the one new path', (who) => {
    const allowed = ALLOWED(false)[who];
    for (const [event, list] of Object.entries(ALLOWED_CAST)) allowed[event] = new Set([...(allowed[event] ?? []), ...list]);
    // The re-send holds earlier stretches' open events too: those have their own blocks.
    expect(outsideAllowlist(cast[who].filter(([e, p]) => e !== 'combat.event' || (p as CombatEventSent).id === eventId), allowed)).toEqual([]);
  });

  it.each(MEMBERS)('%s reads the spell, its slot and the DM-only condition nowhere: live, in the dice history, the re-send, the AI summary', async (who) => {
    const agent = request.agent(app);
    expect((await agent.post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
    const all = [
      JSON.stringify(heard[who]), await historyText(agent),
      JSON.stringify(await openCombatEvents(campaignId, ROLE[who], ids[who])), await visibleLog(campaignId, ids[who], false, from, new Date()),
    ];
    for (const text of all) {
      expect(text).not.toContain(SPELL);
      expect(text).not.toMatch(new RegExp(KEPT, 'i'));
    }
    // This event's only: an earlier stretch's player character tells its slot.
    expect(JSON.stringify(combatEvents(heard[who], eventId))).not.toMatch(/"slotLevel"|"traits"|"hidden"|"cast"|"from"|"groupId":"/);
  });
});

describe('a hidden trap that gives a condition', () => {
  const TRAP = 'Needle Lock';
  const after = {} as Record<Who, Array<[string, unknown]>>;
  let conditions: string[] = [];
  beforeAll(async () => {
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()) } });
    await barrier();
    for (const who of WHO) heard[who] = [];
    const { x, y } = tokenCentre({ position: { x: 3, y: 8 }, size: { width: 1, height: 1 } }, FRAME);
    expect(await ask('gm', 'area:add', {
      mapId, area: { shape: 'cube', sizeFt: 5, anchorX: x, anchorY: y, element: 'none', label: TRAP, kind: 'trigger', hiddenFromPlayers: true, damage: '1d4', damageType: 'poison', saveAbility: 'con', saveDc: 29, condition: 'poisoned', conditionLasts: 'rounds', conditionRounds: 600 },
    })).toMatchObject({ ok: true });
    // The orc is not sent to every member (a lit map), so only the GM's `token.moved` is waited for.
    sockets.gm.emit('token.move.start', { tokenId: 'orc', mapId });
    sockets.gm.emit('token.move.end', { tokenId: 'orc', mapId, x: 3, y: 8 });
    await until(() => of('gm', 'trigger.fired').length > 0, 'the trap\'s card');
    expect(await ask('gm', 'trigger.resolve', { id: (of('gm', 'trigger.fired')[0] as { id: string }).id, choice: 'resolve' })).toMatchObject({ ok: true });
    await until(() => of('gm', 'effect.hook').length > 0, 'the DM\'s line');
    const row = await prisma.activeEffect.findFirstOrThrow({ where: { campaignId, effect: { path: ['name'], equals: TRAP } } });
    expect(await ask('gm', 'effect.accept', { id: row.id })).toMatchObject({ ok: true });
    await barrier();
    for (const who of WHO) after[who] = [...heard[who]];
    conditions = readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).find((t) => t.id === 'orc')?.conditions ?? [];
    expect(await ask('gm', 'effect.end', { id: row.id })).toMatchObject({ ok: true });
    await barrier();
  });

  it('poisons the orc once the DM accepts', () => {
    expect(conditions).toContain('Poisoned');
  });

  it.each(MEMBERS)('%s is told its name by no effect, card, roll, line or message', (who) => {
    expect(JSON.stringify(after[who])).not.toMatch(new RegExp(`${TRAP}|cond:`));
    expect(after[who].map(([e]) => e).filter((e) => /trigger|area\.damage|effect\.hook/.test(e))).toEqual([]);
  });
});

/**
 * A crossing card (services/areaTriggers.ts proposeCrossing, dropStaleCrossings), the last stretch: the GM drags the orc
 * across a GM-only zone with dice in a fight, drags it back (the same card, refreshed, nothing sent), and the turn passes (the
 * card drops); the next turn's crossing is dropped by the fight's end. The GM is sent the card once and its close; no member is sent a thing of it: no card, no close, no roll, no
 * message, and the zone's name and the card's turn are nowhere in what they were sent.
 */
describe('a crossing card on a GM-only zone', () => {
  const ZONE = 'Hidden Moonbeam';
  const crossing = {} as Record<Who, Array<[string, unknown]>>;
  /** The GM's drag; the orc is not sent to every member (a lit map), so only the GM's `token.moved` is waited for. */
  const drag = async (x: number, y: number) => {
    const before = of('gm', 'token.moved').length;
    sockets.gm.emit('token.move.start', { tokenId: 'orc', mapId });
    sockets.gm.emit('token.move.end', { tokenId: 'orc', mapId, x, y });
    await until(() => of('gm', 'token.moved').length > before, 'the orc\'s drag');
  };
  beforeAll(async () => {
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().map((t) => (t.id === 'orc' ? { ...t, position: { x: 3, y: 10 } } : t))) } });
    await barrier();
    for (const who of WHO) heard[who] = [];
    const { x, y } = tokenCentre({ position: { x: 6, y: 10 }, size: { width: 1, height: 1 } }, FRAME);
    expect(await ask('gm', 'area:add', {
      mapId, area: { shape: 'sphere', sizeFt: 5, anchorX: x, anchorY: y, exact: true, element: 'none', label: ZONE, audience: 'GM', damage: '2d10', damageType: 'radiant', saveAbility: 'wis', saveDc: 28 },
    })).toMatchObject({ ok: true });
    await drag(9, 10);
    await until(() => of('gm', 'trigger.fired').length > 0, 'the crossing card');
    await drag(3, 10);
    await drag(9, 10);
    expect(await ask('gm', 'initiative.next', { skipCards: true })).toMatchObject({ ok: true });
    await until(() => of('gm', 'trigger.resolved').length > 0, 'the card dropping at the turn change');
    // The next turn's crossing is a card of its own, and the fight's end drops it.
    await drag(3, 10);
    await until(() => of('gm', 'trigger.fired').length > 1, 'the next turn\'s crossing card');
    sockets.gm.emit('initiative.end');
    await until(() => of('gm', 'trigger.resolved').length > 1, 'the card dropping at the fight\'s end');
    await barrier();
    for (const who of WHO) crossing[who] = [...heard[who]];
  });

  it('sends the GM one card a turn, though the orc crossed three times in the first, and each close: at the turn change, at the fight\'s end', () => {
    const fired = of('gm', 'trigger.fired').map((p) => p as { id: string; name: string; crossingTurn?: string });
    expect(fired).toEqual([expect.objectContaining({ name: ZONE, crossingTurn: expect.any(String) }), expect.objectContaining({ name: ZONE, crossingTurn: expect.any(String) })]);
    expect(fired[1].crossingTurn).not.toBe(fired[0].crossingTurn);
    expect(of('gm', 'trigger.resolved')).toEqual([expect.objectContaining({ id: fired[0].id, choice: 'skip' }), expect.objectContaining({ id: fired[1].id, choice: 'skip' })]);
  });

  it('leaves no open card behind', async () => {
    expect(await prisma.triggerCard.count({ where: { campaignId } })).toBe(0);
  });

  it.each(MEMBERS)('%s is sent nothing of it: no card, no close, no roll, no message, no name', (who) => {
    // The barrier's own public roll (barrier()) is the one roll every socket gets.
    const heardOf = crossing[who].filter(([e, p]) => !(e === 'dice.rolled' && String((p as { label?: string }).label).startsWith('barrier')));
    expect(heardOf.map(([e]) => e).filter((e) => /trigger|area\.damage|dice\.rolled|chat|message/.test(e))).toEqual([]);
    expect(JSON.stringify(crossing[who])).not.toMatch(new RegExp(`${ZONE}|crossingTurn`));
  });
});

/**
 * The condition an effect the DM hides gives (services/effectConditions.ts `settleSecret`), on a creature and on Alice's
 * wizard: no member reads it on a token, in the order, on the sheet, in a roll, a refusal or the log, Alice neither. The
 * DM uncovers both effects and it is there at once, covers them and it is gone again, and ends them.
 */
describe('a hidden effect that gives a condition, uncovered, covered again and ended', () => {
  const VENOM = 'Umbral Venom';
  const FORMS: Forms = { condition: /poison/i, effect: new RegExp(VENOM), mark: /hiddenConditions/ };
  const stages = ['hidden', 'uncovered', 'covered', 'ended'] as const;
  type Stage = (typeof stages)[number];
  const live = {} as Record<Stage, Record<Who, Array<[string, unknown]>>>;
  /** The part of it the DM's act itself sent. */
  const acted = {} as Record<Stage, Record<Who, Array<[string, unknown]>>>;
  /** What each member's page reads of it then: the map, the sheet, the roster, the order. */
  const read = {} as Record<Stage, Record<Who, string>>;
  const agents = {} as Record<Who, ReturnType<typeof request.agent>>;
  const saved = {} as Record<Stage, unknown>;
  let from = new Date();
  let before: { rollHistoryClearedAt: Date | null; automation: Prisma.InputJsonValue; tokens: Prisma.InputJsonValue; wizard: Prisma.InputJsonValue };

  const stored = async () => {
    const sheetNow = (await prisma.character.findUniqueOrThrow({ where: { id: wizardId } })).data as { conditions?: string[] };
    const now = readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens);
    return { sheet: sheetNow.conditions, ...Object.fromEntries(['orc', 'pc'].map((id) => [id, now.find((t) => t.id === id)!.conditions])) };
  };
  /** One stage: what `act` causes, then a public roll by each creature and a save Alice's player makes. */
  const stage = async (name: Stage, act: () => Promise<void>) => {
    await barrier();
    for (const who of WHO) heard[who] = [];
    await act();
    await barrier();
    acted[name] = Object.fromEntries(WHO.map((who) => [who, [...heard[who]]])) as Record<Who, Array<[string, unknown]>>;
    sockets.gm.emit('character.hp.temporary', { characterId: wizardId, temporary: stages.indexOf(name) + 1 });
    // A new fight each time: a player rolls once in each. Alice rolls for hers, the DM for all.
    sockets.gm.emit('initiative.end');
    await until(() => getState(campaignId).combatants.length === 0, 'no fight');
    for (const tokenId of ['pc', 'orc']) sockets.gm.emit('initiative.add', { tokenId, mapId });
    await until(() => order('alice')?.combatants?.length === 2, 'both in the order');
    sockets.alice.emit('initiative.roll', { tokenId: 'pc', mapId });
    await until(() => of('alice', 'dice.rolled').some((p) => /Initiative/.test((p as { purpose: string }).purpose)), 'Alice\'s initiative');
    sockets.gm.emit('initiative.roll', { tokenId: 'orc', mapId });
    await until(() => typeof initiativeOf('gm', 'orc') === 'number', 'the orc\'s initiative');
    await barrier();
    live[name] = Object.fromEntries(WHO.map((who) => [who, [...heard[who]]])) as Record<Who, Array<[string, unknown]>>;
    read[name] = {} as Record<Who, string>;
    for (const who of WHO) {
      const got = await Promise.all([`campaigns/${campaignId}/maps/${mapId}`, `characters/${wizardId}`, `campaigns/${campaignId}/characters`].map((path) => agents[who].get(`/api/${path}`)));
      expect(got[0].status).toBe(200);
      read[name][who] = JSON.stringify(got.map((r) => r.body));
    }
    saved[name] = await stored();
  };

  beforeAll(async () => {
    const campaign = await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId }, select: { automation: true, rollHistoryClearedAt: true } });
    before = {
      rollHistoryClearedAt: campaign.rollHistoryClearedAt,
      automation: campaign.automation as Prisma.InputJsonValue,
      tokens: (await prisma.map.findUniqueOrThrow({ where: { id: mapId }, select: { tokens: true } })).tokens as Prisma.InputJsonValue,
      wizard: (await prisma.character.findUniqueOrThrow({ where: { id: wizardId }, select: { data: true } })).data as Prisma.InputJsonValue,
    };
    for (const who of WHO) {
      agents[who] = request.agent(app);
      expect((await agents[who].post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
    }
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    // The history from here on: other blocks' rolls name poison too.
    from = new Date();
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'auto', conditionsOnRolls: 'auto' }, rollHistoryClearedAt: from } });
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson(wizard()) } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()), lightingEnabled: false, wallSegments: toJson([]) } });
    let effects: string[] = [];
    const hide = async (hidden: boolean) => { for (const id of effects) expect(await ask('gm', 'effect.hide', { id, hidden })).toMatchObject({ ok: true }); };
    await stage('hidden', async () => {
      const applied = (await ask('gm', 'effect.apply', {
        targets: [{ characterId: wizardId }, { tokenId: 'orc' }], hidden: true, effect: { name: VENOM, source: { kind: 'manual', name: VENOM }, modifiers: [{ kind: 'condition', condition: 'poisoned' }] },
      })) as Reply & { applied?: string[] };
      expect(applied).toMatchObject({ ok: true });
      effects = applied.applied!;
    });
    // What the DM only wrote down for themselves so far: the log and the history as a page loads them.
    for (const who of MEMBERS) read.hidden[who] += `${await historyText(agents[who])}${await visibleLog(campaignId, ids[who], false, from, new Date())}`;
    await stage('uncovered', () => hide(false));
    await stage('covered', () => hide(true));
    await stage('ended', async () => { for (const id of effects) expect(await ask('gm', 'effect.end', { id })).toMatchObject({ ok: true }); });
  });
  afterAll(async () => {
    sockets.gm.emit('initiative.end');
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: before.automation, rollHistoryClearedAt: before.rollHistoryClearedAt } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: before.tokens } });
    await prisma.character.update({ where: { id: wizardId }, data: { data: before.wizard } });
  });

  const maps = (list: Array<[string, unknown]>) => list.filter(([e]) => e === 'map.changed').map(([, p]) => (p as { mapData: { tokens: Array<{ id: string; conditions: string[]; hiddenConditions?: string[] }> } }).mapData.tokens);
  /** The conditions of both tokens on the map sent last. */
  const shown = (list: Array<[string, unknown]>) => ['orc', 'pc'].map((id) => maps(list).at(-1)!.find((t) => t.id === id)!.conditions);

  it('is on both creatures while it lasts, whoever is told, and gone with the effect', () => {
    const poisoned = { sheet: ['poisoned'], orc: ['Poisoned'], pc: ['Poisoned'] };
    expect(saved).toEqual({ hidden: poisoned, uncovered: poisoned, covered: poisoned, ended: { sheet: [], orc: [], pc: [] } });
  });

  it('is the DM\'s to read all along, marked as theirs alone while the effect is hidden', () => {
    for (const name of ['hidden', 'uncovered', 'covered'] as const) {
      expect(shown(acted[name].gm)).toEqual([['Poisoned'], ['Poisoned']]);
      expect(maps(acted[name].gm).at(-1)!.filter((t) => ['orc', 'pc'].includes(t.id)).map((t) => t.hiddenConditions ?? [])).toEqual(name === 'uncovered' ? [[], []] : [['Poisoned'], ['Poisoned']]);
    }
    expect(found(read.hidden.gm, FORMS)).toEqual(['condition', 'mark']);
  });

  it.each(MEMBERS)('%s reads it nowhere while the effect is hidden: live, on the map, on the sheet, in the roster, the history, the log', (who) => {
    expect(found(JSON.stringify(live.hidden[who]), FORMS)).toEqual([]);
    expect(found(read.hidden[who], FORMS)).toEqual([]);
  });

  it.each(MEMBERS)('%s sees it at once when the DM uncovers it, on the map and the sheet', (who) => {
    expect(shown(acted.uncovered[who])).toEqual([['Poisoned'], ['Poisoned']]);
    expect(found(read.uncovered[who], FORMS)).toEqual(['condition']);
  });

  it.each(MEMBERS)('%s sees it go when the DM covers it again, and nothing of its end', (who) => {
    expect(shown(acted.covered[who])).toEqual([[], []]);
    expect(found(read.covered[who], FORMS)).toEqual([]);
    expect(found(JSON.stringify(live.ended[who]), FORMS)).toEqual([]);
    expect(found(read.ended[who], FORMS)).toEqual([]);
  });

  it('rolls Alice\'s initiative by what she is told of her character', () => {
    const rolled = (name: Stage) => live[name].alice.filter(([e, p]) => e === 'dice.rolled' && /^Aldra Initiative/.test((p as { purpose: string }).purpose)).map(([, p]) => (p as { expression: string }).expression);
    expect(rolled('hidden')).toEqual([expect.stringMatching(/^1d20/)]);
    expect(rolled('uncovered')).toEqual([expect.stringMatching(/^2d20kl1/)]);
  });
});

/**
 * What a condition only the DM knows of does, on Alice's wizard and on an orc Carl controls: a hidden Restrained in a fight
 * that counts the movement (the budget in the order, the refused move and the refused standing up: services/movement.ts,
 * services/turnEconomy.ts), and a hidden Unconscious that ends a rage (services/unconsciousStates.ts).
 */
describe('a hidden condition that stops a creature, and one that ends its rage', () => {
  const FORMS: Forms = { condition: /restrain|unconscious/i, effect: /Gloom (Knot|Torpor)/, mark: /hiddenConditions/, zero: /"(budget|walk)Ft":0|\b0 ft left|speed 0/i };
  const OWN = { alice: 'pc', carl: 'orc' } as const;
  const stopped = {} as Record<Who, Array<[string, unknown]>>;
  const over = {} as Record<Who, Array<[string, unknown]>>;
  const budgets = {} as Record<Who, Record<string, number | null | undefined>>;
  let before: { automation: Prisma.InputJsonValue; tokens: Prisma.InputJsonValue; wizard: Prisma.InputJsonValue };
  let fight: ReturnType<typeof getState>;

  const place = (tokenId: string, characterId: string | null) => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type: 'npc' as const, disposition: null, characterId });
  const apply = async (name: string, condition: string | null, hidden: boolean) => expect(await ask('gm', 'effect.apply', {
    targets: [{ characterId: wizardId }, { tokenId: 'orc' }], hidden, effect: { name, source: { kind: 'manual', name }, modifiers: condition ? [{ kind: 'condition', condition }] : [] },
  })).toMatchObject({ ok: true });
  const quiet = async () => { await barrier(); for (const who of WHO) heard[who] = []; };
  const texts = (list: Array<[string, unknown]>, event: string, key: string) => list.filter(([e]) => e === event).map(([, p]) => (p as Record<string, string>)[key]);

  beforeAll(async () => {
    before = {
      automation: (await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId } })).automation as Prisma.InputJsonValue,
      tokens: (await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens as Prisma.InputJsonValue,
      wizard: (await prisma.character.findUniqueOrThrow({ where: { id: wizardId } })).data as Prisma.InputJsonValue,
    };
    fight = getState(campaignId);
    clearState(campaignId);
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'auto', movement: 'auto', standardActions: 'auto' } } });
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson({ ...wizard(), baseSpeed: 30, speedMode: 'computed', conditions: ['prone'] }) } });
    await prisma.map.update({ where: { id: mapId }, data: { lightingEnabled: false, wallSegments: toJson([]), tokens: toJson(tokens().map((t) => (
      t.id === 'orc' ? { ...t, controlledBy: ids.carl, statBlock: { ...block, speed: '40 ft.' }, conditions: ['Prone'] } : t.id === 'pc' ? { ...t, conditions: ['Prone'] } : t))) } });
    // The rage is everybody's to see.
    await apply('Rage', null, false);
    setState(campaignId, { active: true, round: 1, currentTokenId: 'pc', combatants: [place('pc', wizardId), place('orc', null)] });

    await quiet();
    await apply('Gloom Knot', 'restrained', true);
    for (const [who, tokenId] of Object.entries(OWN) as Array<[Who, string]>) {
      setState(campaignId, { ...getState(campaignId), currentTokenId: tokenId });
      expect(await ask(who, 'economy.use', { tokenId, action: 'standUp' })).toMatchObject({ ok: false });
      const refused = of(who, 'error').length;
      sockets[who].emit('token.move.end', { tokenId, mapId, x: tokenId === 'pc' ? 0 : 3, y: tokenId === 'pc' ? 1 : 7 });
      await until(() => of(who, 'error').length > refused, `${who}'s refused move`);
    }
    for (const who of WHO) {
      const sent = of(who, 'initiative.state').length;
      sockets[who].emit('initiative.request_state');
      await until(() => of(who, 'initiative.state').length > sent, 'the order');
      budgets[who] = Object.fromEntries((order(who)!.combatants as Array<{ tokenId: string; economy?: { budgetFt?: number | null } }>).map((c) => [c.tokenId, c.economy?.budgetFt]));
    }
    await barrier();
    for (const who of WHO) stopped[who] = [...heard[who]];

    await quiet();
    await apply('Gloom Torpor', 'unconscious', true);
    await until(() => of('gm', 'effect.hook').length >= 2, 'the end of both rages');
    await barrier();
    for (const who of WHO) over[who] = [...heard[who]];
  });
  afterAll(async () => {
    setState(campaignId, fight);
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: before.automation } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: before.tokens } });
    await prisma.character.update({ where: { id: wizardId }, data: { data: before.wizard } });
  });

  it('leaves the DM the true speed and the cause', () => {
    expect(budgets.gm).toEqual({ pc: 0, orc: 0 });
    expect(found(JSON.stringify(stopped.gm), FORMS)).toEqual(Object.keys(FORMS));
    expect(texts(over.gm, 'effect.hook', 'text')).toEqual(['Rage: is over: its holder fell unconscious', 'Rage: is over: its holder fell unconscious']);
  });

  it('refuses the move and the standing up of a creature its player controls, without a number or a cause, beside the budget they know of', () => {
    expect({ alice: budgets.alice.pc, carl: budgets.carl.orc }).toEqual({ alice: 30, carl: 40 });
    for (const who of Object.keys(OWN) as Array<keyof typeof OWN>) {
      expect(texts(stopped[who], 'error', 'message')).toEqual(['It cannot move there now']);
      expect(stopped[who].filter(([e]) => e === 'ack:economy.use').map(([, p]) => p)).toEqual([{ ok: false, error: 'It cannot stand up now' }]);
    }
  });

  it('tells Alice that her rage is over, and not why', () => {
    expect(texts(over.alice, 'effect.hook', 'text')).toEqual(['Rage: is over']);
  });

  it.each(MEMBERS)('%s reads neither the condition, its effect, its mark nor a speed of 0', (who) => {
    expect(found(JSON.stringify(stopped[who]), FORMS)).toEqual([]);
    expect(found(JSON.stringify(over[who]), FORMS)).toEqual([]);
  });
});

/** A Prone only the DM knows of, on an orc Carl controls: the feet its crawl costs and standing it up (services/movement.ts, services/turnEconomy.ts). */
describe('a hidden Prone on a creature that moves in a fight', () => {
  const FORMS: Forms = { condition: /prone/i, mark: /hiddenConditions/, cost: /double cost|"movementFt":(?!0\b|5\b)/ };
  let before: { automation: Prisma.InputJsonValue; tokens: Prisma.InputJsonValue };
  let fight: ReturnType<typeof getState>;
  const seen = {} as Record<Who, string>;

  beforeAll(async () => {
    before = {
      automation: (await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId } })).automation as Prisma.InputJsonValue,
      tokens: (await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens as Prisma.InputJsonValue,
    };
    fight = getState(campaignId);
    clearState(campaignId);
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { movement: 'auto', standardActions: 'auto' } } });
    await prisma.map.update({ where: { id: mapId }, data: { lightingEnabled: false, wallSegments: toJson([]), tokens: toJson(tokens().map((t) => (
      t.id === 'orc' ? { ...t, controlledBy: ids.carl, statBlock: { ...block, speed: '40 ft.' }, conditions: ['Prone'], hiddenConditions: ['Prone'] } : t))) } });
    setState(campaignId, { active: true, round: 1, currentTokenId: 'orc', combatants: [{ tokenId: 'orc', mapId, name: 'orc', imageUrl: '', initiative: 10, hp: null, type: 'npc', disposition: null, characterId: null }] });
    await barrier();
    for (const who of WHO) heard[who] = [];
    sockets.carl.emit('token.move.end', { tokenId: 'orc', mapId, x: 3, y: 7 });
    await until(() => of('gm', 'effect.hook').length > 0, 'the DM told of the crawl');
    expect(await ask('gm', 'economy.use', { tokenId: 'orc', action: 'standUp' })).toMatchObject({ ok: true });
    await barrier();
    for (const who of WHO) seen[who] = JSON.stringify(heard[who]);
  });
  afterAll(async () => {
    setState(campaignId, fight);
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: before.automation } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: before.tokens } });
  });

  it('tells the DM that no extra feet were counted', () => {
    expect(seen.gm).toContain('no extra feet were counted');
  });

  it.each(MEMBERS)('%s reads neither the condition nor what it costs, in the move or the standing up', (who) => {
    expect(seen[who]).toContain('"movementFt":5');
    expect(found(seen[who], FORMS)).toEqual([]);
  });
});

/** Aldra moves on her turn through a hidden creature and round a foe: what stands in her way is the DM's to know (services/movement.ts reserveMove). */
describe('the way of a move where a hidden creature stands', () => {
  let before: { automation: Prisma.InputJsonValue; tokens: Prisma.InputJsonValue };
  let fight: ReturnType<typeof getState>;
  const seen = {} as Record<Who, string>;

  beforeAll(async () => {
    before = {
      automation: (await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId } })).automation as Prisma.InputJsonValue,
      tokens: (await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens as Prisma.InputJsonValue,
    };
    fight = getState(campaignId);
    clearState(campaignId);
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { movement: 'auto' } } });
    const orc = tokens().find((t) => t.id === 'orc')!;
    await prisma.map.update({ where: { id: mapId }, data: { lightingEnabled: false, wallSegments: toJson([]), tokens: toJson([
      ...tokens().filter((t) => t.id === 'pc'), { ...orc, position: { x: 3, y: 2 } }, { ...orc, id: HIDDEN_TOKEN, name: HIDDEN_NAME, visible: false, position: { x: 3, y: 1 } },
    ]) } });
    setState(campaignId, { active: true, round: 1, currentTokenId: 'pc', combatants: [{ tokenId: 'pc', mapId, name: 'Aldra', imageUrl: '', initiative: 10, hp: null, type: 'player', disposition: null, characterId: wizardId }] });
    await barrier();
    for (const who of WHO) heard[who] = [];
    sockets.alice.emit('token.move.end', { tokenId: 'pc', mapId, x: 5, y: 1 });
    await until(() => of('gm', 'effect.hook').length > 0, 'the DM told of the creature crossed');
    await barrier();
    for (const who of WHO) seen[who] = JSON.stringify(heard[who]);
  });
  afterAll(async () => {
    setState(campaignId, fight);
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: before.automation } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: before.tokens } });
  });

  it('tells the DM whose space it crossed', () => {
    expect(seen.gm).toMatch(new RegExp(`crosses the space of ${HIDDEN_NAME}`));
  });

  it.each(MEMBERS)('%s reads the four squares moved, and nothing of what stood there', (who) => {
    expect(seen[who]).toContain('"movementFt":20');
    expect(seen[who]).not.toMatch(/crosses the space/);
    expect(found(seen[who], HIDDEN_FORMS)).toEqual([]);
  });
});

/**
 * Two summoned creatures (services/summons.ts): one the GM hides, one everybody sees and Bob controls. Only the GM is sent
 * who cast the spell; Bob is sent its name and slot, and nobody else that either was summoned. The end of the hidden one
 * sends the members nothing at all.
 */
describe('a creature a spell summoned, one hidden, one another player\'s', () => {
  const SPELL = 'Conjure Animals';
  const [HIDDEN_SUMMON, OPEN_SUMMON] = [`summon-hidden-${runId}`, `summon-open-${runId}`];
  const CLOCK = randomUUID();
  let before: { tokens: unknown; lightingEnabled: boolean };
  const placed = {} as Record<Who, Array<[string, unknown]>>;
  const ended = {} as Record<Who, Array<[string, unknown]>>;
  const summon = (effectId: string | null) => ({ casterCharacterId: npcId, casterTokenId: 'warden', spell: SPELL, slotLevel: 5, concentration: false, effectId, castAt: null });
  const isBarrier = ([e, p]: [string, unknown]) => e === 'dice.rolled' && String((p as { label?: string }).label).startsWith('barrier');
  /** The open creature's token in each map a member was sent. */
  const openSent = (who: Who) => placed[who].filter(([e]) => e === 'map.changed')
    .flatMap(([, p]) => (p as { mapData: { tokens: Array<{ id: string; summon?: unknown }> } }).mapData.tokens).filter((t) => t.id === OPEN_SUMMON);

  beforeAll(async () => {
    clearState(campaignId);
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    before = await prisma.map.findUniqueOrThrow({ where: { id: mapId }, select: { tokens: true, lightingEnabled: true } });
    const orc = tokens().find((t) => t.id === 'orc')!;
    // Unlit, so everybody is sent the open one.
    await prisma.map.update({ where: { id: mapId }, data: { lightingEnabled: false, tokens: toJson([
      ...tokens(),
      { ...orc, id: HIDDEN_SUMMON, name: HIDDEN_NAME, visible: false, controlledBy: null, summon: summon(CLOCK) },
      { ...orc, id: OPEN_SUMMON, name: 'Beast', visible: true, controlledBy: ids.bob, summon: summon(null) },
    ]) } });
    await prisma.activeEffect.create({ data: { id: CLOCK, campaignId, targetTokenId: HIDDEN_SUMMON, hidden: true, remainingRounds: 10, effect: toJson({ name: SPELL, source: { kind: 'spell', name: SPELL, id: `summon:${HIDDEN_SUMMON}` }, modifiers: [], duration: { rounds: 10 }, spellLevel: 5 }) } });
    await barrier();
    for (const who of WHO) heard[who] = [];
    await broadcastMapData(getSocketInstance(), campaignId, await prisma.map.findUniqueOrThrow({ where: { id: mapId } }));
    await askEffects();
    for (const who of WHO) placed[who] = [...heard[who]];
    for (const who of WHO) heard[who] = [];
    const row = await prisma.activeEffect.delete({ where: { id: CLOCK } });
    await clearEffectConditions([{ ...row, remainingRounds: 0 }]);
    await barrier();
    for (const who of WHO) ended[who] = [...heard[who]];
  });
  afterAll(async () => {
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await prisma.map.update({ where: { id: mapId }, data: { lightingEnabled: before.lightingEnabled, tokens: toJson(before.tokens) } });
  });

  it('the GM is sent both, with their caster, and told that the hidden one has gone', () => {
    const all = JSON.stringify(placed.gm);
    for (const what of [HIDDEN_SUMMON, OPEN_SUMMON, CLOCK, `"casterCharacterId":"${npcId}"`]) expect(all).toContain(what);
    expect(ended.gm).toContainEqual(['token:disappeared', { tokenId: HIDDEN_SUMMON, mapId }]);
  });

  it('Bob is sent the spell and the slot of the one he controls, not its caster', () => {
    expect(openSent('bob').length).toBeGreaterThan(0);
    for (const t of openSent('bob')) expect(t.summon).toEqual({ spell: SPELL, slotLevel: 5, concentration: false });
  });

  it.each(MEMBERS.filter((who) => who !== 'bob'))('%s is sent the creature and not that it was summoned', (who) => {
    expect(openSent(who).length).toBeGreaterThan(0);
    expect(JSON.stringify(placed[who])).not.toMatch(new RegExp(`${SPELL}|summon"`));
  });

  it.each(MEMBERS)('%s is told nothing of the hidden one, nor of any caster', (who) => {
    expect(JSON.stringify(placed[who])).not.toMatch(new RegExp(`${HIDDEN_SUMMON}|${HIDDEN_NAME}|${CLOCK}|caster(Character|Token)Id|castAt|effectId`));
  });

  it.each(MEMBERS)('%s is sent nothing as the hidden one goes', (who) => {
    expect(ended[who].filter((e) => !isBarrier(e))).toEqual([]);
  });
});

/**
 * What a feature of their summoner gives creatures (services/companions.ts): one the GM hides, one everybody sees and Bob controls.
 * The feature's name, the numbers it gives and the card that asks are the DM's; of the hidden one the members hear nothing.
 */
describe('creatures that a feature of their summoner changes, one hidden, one another player\'s', () => {
  const [HIDDEN_BOUND, OPEN_BOUND] = [`bound-hidden-${runId}`, `bound-open-${runId}`];
  const WARDEN = `Gloam Warden ${runId}`;
  let before: { tokens: unknown; lightingEnabled: boolean };
  let automation: Prisma.JsonValue;
  let sheetBefore: unknown;
  const given = {} as Record<'hidden' | 'open', Record<Who, Array<[string, unknown]>>>;
  const notBarrier = ([e, p]: [string, unknown]) => !(e === 'dice.rolled' && String((p as { label?: string }).label).startsWith('barrier'));
  const card = () => (of('gm', 'event.prompt') as Array<{ id: string }>)[0];

  beforeAll(async () => {
    clearState(campaignId);
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    before = await prisma.map.findUniqueOrThrow({ where: { id: mapId }, select: { tokens: true, lightingEnabled: true } });
    ({ automation } = await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId } }));
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: toJson({ ...(automation as object), effects: 'suggest' }) } });
    sheetBefore = (await prisma.character.findUniqueOrThrow({ where: { id: npcId } })).data;
    const feature = { name: WARDEN, effects: [{ name: WARDEN, source: { kind: 'feature', name: WARDEN }, modifiers: [{ kind: 'summonBuff', hp: 77, toHit: 6, saves: 5, magical: true }] }] };
    await prisma.character.update({ where: { id: npcId }, data: { data: toJson({ ...(sheetBefore as object), featuresAndTraits: [feature] }) } });
    const orc = tokens().find((t) => t.id === 'orc')!;
    const bound = { ...orc, statBlock: block, summon: { casterCharacterId: npcId, casterTokenId: 'warden', spell: 'Animate Dead', slotLevel: 3, concentration: false, effectId: null, castAt: null } };
    await prisma.map.update({ where: { id: mapId }, data: { lightingEnabled: false, tokens: toJson([
      ...tokens(), { ...bound, id: HIDDEN_BOUND, name: HIDDEN_NAME, visible: false, controlledBy: null }, { ...bound, id: OPEN_BOUND, name: 'Beast', visible: true, controlledBy: ids.bob },
    ]) } });
    await barrier();
    for (const [key, id] of [['hidden', HIDDEN_BOUND], ['open', OPEN_BOUND]] as const) {
      for (const who of WHO) heard[who] = [];
      const placed = readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).filter((t) => t.id === id);
      await askBoons(campaignId, mapId, placed);
      await until(() => !!card(), 'the card');
      expect(await ask('gm', 'event.prompt.close', { id: card().id, apply: true })).toMatchObject({ ok: true });
      await barrier();
      given[key] = {} as Record<Who, Array<[string, unknown]>>;
      for (const who of WHO) given[key][who] = heard[who].filter(notBarrier);
    }
  });
  afterAll(async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: toJson(automation) } });
    await prisma.character.update({ where: { id: npcId }, data: { data: toJson(sheetBefore) } });
    await prisma.map.update({ where: { id: mapId }, data: { lightingEnabled: before.lightingEnabled, tokens: toJson(before.tokens) } });
  });

  it.each(['hidden', 'open'] as const)('the GM is asked and then sent the %s one with the feature\'s name', (key) => {
    expect(given[key].gm.filter(([e]) => e === 'event.prompt')).toMatchObject([['event.prompt', { labels: [WARDEN] }]]);
    expect(JSON.stringify(given[key].gm.filter(([e]) => e === 'map.changed'))).toMatch(new RegExp(`"boons":\\[\\{[^\\]]*${WARDEN}`));
  });

  it.each(MEMBERS)('%s is sent nothing of the hidden one', (who) => {
    expect(given.hidden[who]).toEqual([]);
  });

  it.each(MEMBERS)('%s reads neither the feature nor what it gives on the open one', (who) => {
    expect(JSON.stringify(given.open[who])).not.toMatch(new RegExp(`${WARDEN}|boons|event\\.prompt|"growth"|savingThrows`));
  });
});

/**
 * A companion's stat block takes its owner's numbers as the owner's sheet changes (services/companions.ts): one hidden, one Bob
 * controls. A weapon's drawback on a natural 1 and the mark of a feature that works once on a creature are said to the DM and
 * the character's own player (services/hitFollowUps.ts, services/oncePerTarget.ts).
 */
describe('companions that grow, a natural 1 and a feature that works once, by a player and by the DM\'s creature', () => {
  const [HIDDEN_PET, OPEN_PET] = [`pet-hidden-${runId}`, `pet-open-${runId}`];
  const BLADE = `Ember Hook ${runId}`;
  const BALM = `Wick Balm ${runId}`;
  let before: { tokens: unknown; lightingEnabled: boolean };
  const sheets = {} as Record<string, unknown>;
  const grown = {} as Record<Who, Array<[string, unknown]>>;
  const burnt = {} as Record<Who, Array<[string, unknown]>>;
  const secret = {} as Record<Who, Array<[string, unknown]>>;
  const healed = {} as Record<Who, Array<[string, unknown]>>;
  const notBarrier = ([e, p]: [string, unknown]) => !(e === 'dice.rolled' && String((p as { label?: string }).label).startsWith('barrier'));
  const take = async (into: Record<Who, Array<[string, unknown]>>) => {
    await barrier();
    for (const who of WHO) { into[who] = heard[who].filter(notBarrier); heard[who] = []; }
  };
  const armed = (name: string) => sheet(name, {
    inventory: [{ name: BLADE, quantity: 1, equippable: true, equipped: true, kind: 'weapon', subtype: 'Martial Melee Weapons', damage: '1d8 slashing', effects: [{ name: BLADE, source: { kind: 'item', name: BLADE }, modifiers: [], trigger: { on: 'natural1', action: { damage: { count: 1, sides: 4 }, type: 'fire' } } }] }],
    featuresAndTraits: [{ name: BALM, description: '', uses: { max: 3, used: 0, recharge: 'long' }, effects: [{ name: BALM, source: { kind: 'feature', name: BALM }, modifiers: [{ kind: 'heal', amount: 1, to: 'one', feet: 300, action: 'action', oncePerTarget: 'long' }] }] }],
  });
  const attack = async (who: Who, actorTokenId: string, targetTokenId: string) => {
    const dice = jest.spyOn(Math, 'random').mockReturnValue(0);
    try {
      expect(await ask(who, 'combat.request', { kind: 'attack', mapId, actorTokenId, targetTokenId, roll: { expression: '1d20', settled: true }, weapon: { name: BLADE } })).toMatchObject({ ok: true });
      await barrier();
    } finally {
      dice.mockRestore();
    }
  };

  beforeAll(async () => {
    clearState(campaignId);
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    before = await prisma.map.findUniqueOrThrow({ where: { id: mapId }, select: { tokens: true, lightingEnabled: true } });
    for (const id of [wizardId, npcId]) sheets[id] = (await prisma.character.findUniqueOrThrow({ where: { id } })).data;
    const orc = tokens().find((t) => t.id === 'orc')!;
    const growing = { ...block, growth: { ac: NPC_AC, hpMax: { totalLevel: true, times: 10 }, owner: npcId } };
    await prisma.map.update({ where: { id: mapId }, data: { lightingEnabled: false, tokens: toJson([
      ...tokens(), { ...orc, id: HIDDEN_PET, name: HIDDEN_NAME, visible: false, statBlock: growing }, { ...orc, id: OPEN_PET, name: 'Moth', controlledBy: ids.bob, statBlock: growing },
    ]) } });
    await barrier();
    for (const who of WHO) heard[who] = [];
    const warden = await prisma.character.update({ where: { id: npcId }, data: { data: toJson(armed(NPC_NAME)) } });
    await emitCharacterUpdated(campaignId, warden, { characterId: npcId, tokensChanged: false });
    await until(() => heard.gm.some(([e]) => e === 'map.changed'), 'the map with the companions grown');
    await take(grown);
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson(armed('Aldra')) } });
    await attack('alice', 'pc', 'orc');
    await take(burnt);
    await attack('gm', 'warden', 'orc');
    await take(secret);
    expect(await ask('alice', 'feature.heal', { requestId: randomUUID(), characterId: wizardId, featureIndex: 0, featureName: BALM, targets: [{ tokenId: 'orc' }] })).toMatchObject({ ok: true });
    await take(healed);
  });
  afterAll(async () => {
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    for (const id of [wizardId, npcId]) await prisma.character.update({ where: { id }, data: { data: toJson(sheets[id]) } });
    await prisma.map.update({ where: { id: mapId }, data: { lightingEnabled: before.lightingEnabled, tokens: toJson(before.tokens) } });
  });

  it('the GM is sent both companions with their new numbers', () => {
    const all = JSON.stringify(grown.gm);
    for (const what of [HIDDEN_PET, OPEN_PET, '"growth"', '"hpMax":30']) expect(all).toContain(what);
  });

  it.each(MEMBERS)('%s is sent nothing of either\'s numbers, nor whom they grow with', (who) => {
    expect(JSON.stringify(grown[who])).not.toMatch(new RegExp(`growth|hpMax|${HIDDEN_PET}|${HIDDEN_NAME}|${npcId}|"ac":${NPC_AC}`));
  });

  it('a natural 1 is told to the attacker\'s player and the DM, one of the DM\'s creature to the DM alone', () => {
    const says = (of: Record<Who, Array<[string, unknown]>>) => WHO.filter((who) => of[who].some(([e, p]) => e === 'effect.hook' && (p as { text: string }).text.startsWith(`${BLADE}: Natural 1`)));
    expect([says(burnt), says(secret)]).toEqual([['gm', 'alice'], ['gm']]);
  });

  it.each(MEMBERS)('%s is sent no mark of the feature that works once', (who) => {
    expect(JSON.stringify(healed.gm)).toContain(`${BALM} used`);
    expect(JSON.stringify(healed[who])).not.toMatch(/once:| used"/);
  });
});

/** Cleansing Touch by a player (services/featureHeal.ts): the spells it can pick from are those of the target they are sent, and what they are not sent answers as nothing does. */
describe('the spells a feature can end, asked by a player', () => {
  const WHISPER = `Whispered Ember ${runId}`;
  let sheetBefore: unknown;
  let boon = '';
  const touch = (targets: object[], more: object = {}) => ask('alice', 'feature.heal', { requestId: randomUUID(), characterId: wizardId, featureIndex: 0, featureName: 'Cleansing Touch', targets, anyway: true, ...more });
  const row = (target: object, name: string, hidden: boolean) => prisma.activeEffect.create({ data: { campaignId, ...target, hidden, effect: toJson({ name, source: { kind: 'spell', name }, modifiers: [], tone: 'beneficial' }) } });
  const usedUp = async () => ((await prisma.character.findUniqueOrThrow({ where: { id: wizardId } })).data as { featuresAndTraits: Array<{ uses: { used: number } }> }).featuresAndTraits[0].uses.used;

  beforeAll(async () => {
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    sheetBefore = (await prisma.character.findUniqueOrThrow({ where: { id: wizardId } })).data;
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson({ ...sheet('Aldra'), classes: [{ name: 'Paladin', level: 14 }], featuresAndTraits: [{ name: 'Cleansing Touch', description: '', uses: { max: 5, used: 0, recharge: 'long' } }] }) } });
    boon = (await row({ targetCharacterId: wizardId }, 'Open Boon', false)).id;
    await barrier();
    for (const who of WHO) heard[who] = [];
  });
  afterAll(async () => {
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson(sheetBefore) } });
  });

  it('names those in sight alone, and refuses a hidden one as one that is not there', async () => {
    const alone = await touch([{ characterId: wizardId }]);
    expect(alone).toEqual({ ok: false, ask: 'spell', error: expect.any(String), spells: [{ id: boon, name: 'Open Boon' }] });
    const hidden = (await row({ targetCharacterId: wizardId }, WHISPER, true)).id;
    expect(await touch([{ characterId: wizardId }])).toEqual(alone);
    expect(await touch([{ characterId: wizardId }], { spell: hidden })).toEqual(await touch([{ characterId: wizardId }], { spell: randomUUID() }));
    expect(await usedUp()).toBe(0);
  });

  it('answers for a creature she does not see as for one that does not exist', async () => {
    await row({ targetTokenId: HIDDEN_TOKEN }, WHISPER, false);
    expect(await touch([{ tokenId: HIDDEN_TOKEN }])).toEqual(await touch([{ tokenId: randomUUID() }]));
    await barrier();
    for (const who of MEMBERS) expect(JSON.stringify(heard[who])).not.toContain(WHISPER);
    expect(await usedUp()).toBe(0);
  });
});

/**
 * Exhaustion 4 halves what is read of the maximum (evaluate.ts hpMaxTerms), the hidden part of it as well; and a dead
 * character's refused healing is told to who asked alone.
 */
describe('a halved maximum with a hidden effect in it, and healing the dead', () => {
  type Hp = { current: number; max: number; temp: number };
  const hps = (who: Who) => of(who, 'character.hp.updated').filter((p) => (p as { characterId: string }).characterId === wizardId).map((p) => (p as { hp: Hp }).hp);
  const put = (over: object) => prisma.character.update({ where: { id: wizardId }, data: { data: toJson({ ...wizard(), ...over }) } });

  beforeAll(async () => {
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await put({ hp: { maximum: 300, current: 100, temporary: 0 }, exhaustionLevel: 4 });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()), lightingEnabled: false, wallSegments: toJson([]) } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'auto', attackDamage: 'suggest' } } });
    const boon = { ...srdSpellEffect('Aid')!, name: 'Boon', source: { kind: 'manual', name: 'Boon' }, modifiers: [{ kind: 'bonus', target: 'hpMax', amount: 613 }] };
    expect(await ask('gm', 'effect.apply', { targets: [{ characterId: wizardId }], effect: boon, hidden: true })).toMatchObject({ ok: true });
    await barrier();
    for (const who of WHO) heard[who] = [];
  });
  afterAll(async () => {
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson(wizard()) } });
  });

  it('sends the GM half of it all (913), everyone else half of what they know of (300)', async () => {
    expect(await ask('gm', 'character.hp.update', { characterId: wizardId, delta: 900 })).toMatchObject({ ok: true });
    await until(() => WHO.every((who) => hps(who).length > 0), 'the hit points on every socket');
    expect(hps('gm')).toEqual([{ current: 456, max: 456, temp: 0 }]);
    for (const who of MEMBERS) {
      expect(hps(who)).toEqual([{ current: 150, max: 150, temp: 0 }]);
      expect(JSON.stringify(heard[who])).not.toMatch(/[^\w-](456|913|613)[^\w-]/);
    }
  });

  it('tells the GM and Alice alone why a healing event gave her dead character nothing, and only the GM of a secret one', async () => {
    for (const secret of [false, true]) {
      await put({ hp: { maximum: 300, current: 0, temporary: 0 }, deathSaves: { successes: 0, failures: 3 } });
      await barrier();
      for (const who of WHO) heard[who] = [];
      expect(await ask('gm', 'combat.request', { mapId, kind: 'heal', actorTokenId: 'pc', targetTokenIds: ['pc'], heal: { expression: '1d1+4' }, spell: { name: 'Mass Heal', slotLevel: 9 }, secret })).toMatchObject({ ok: true });
      const told: Who[] = secret ? ['gm'] : ['gm', 'alice'];
      await until(() => told.every((who) => of(who, 'effect.hook').length > 0), 'the reason');
      await barrier();
      for (const who of WHO) {
        expect(of(who, 'effect.hook')).toEqual(told.includes(who) ? [{ effect: 'Healing', text: 'Healing: heals nothing: a dead creature regains no hit points', characterId: wizardId }] : []);
      }
      expect((await prisma.character.findUniqueOrThrow({ where: { id: wizardId } })).data).toMatchObject({ hp: { current: 0 }, deathSaves: { failures: 3 } });
    }
  });

  it('tells nobody but Alice that her dead character was not healed', async () => {
    await put({ hp: { maximum: 300, current: 0, temporary: 0 }, deathSaves: { successes: 0, failures: 3 } });
    await barrier();
    for (const who of WHO) heard[who] = [];
    expect(await ask('alice', 'character.hp.update', { characterId: wizardId, delta: 5 })).toMatchObject({ ok: false });
    await barrier();
    for (const who of WHO) expect(heard[who].filter(([e, p]) => !e.startsWith('ack:') && !(e === 'dice.rolled' && String((p as { label?: string }).label).startsWith('barrier')) && !(who === 'alice' && e === 'error'))).toEqual([]);
  });
});

/**
 * An effect the GM hides that raises Alice's hit point maximum (services/sheetHp.ts hitPointsSent): the GM reads the real
 * numbers, everyone else the maximum without it and current hit points no higher, wherever a number of them is sent.
 */
describe('an effect hidden from the players that raises a character\'s hit point maximum', () => {
  // 300 on the sheet, 5 from an Aid everyone is shown, 613 from the hidden one; Alice heals and is hurt above what she knows of.
  const REAL_FORMS: Forms = Object.fromEntries([['maximum', 918], ['hurt', 818], ['healed again', 868], ['gained', 628], ['given', 613]].map(([name, n]) => [name, new RegExp(`[^\\w-]${n}[^\\w-]`)]));
  type Hp = { current: number; max: number; temp: number };
  const agents = {} as Record<Who, ReturnType<typeof request.agent>>;
  const live = {} as Record<Who, Array<[string, unknown]>>;
  let hiddenId = '';
  let healing = '';
  const hps = (who: Who) => of(who, 'character.hp.updated').filter((p) => (p as { characterId: string }).characterId === wizardId).map((p) => (p as { hp: Hp }).hp);
  const stored = async () => ((await prisma.character.findUniqueOrThrow({ where: { id: wizardId } })).data as { hp: { current: number; maximum: number } }).hp;
  const rosterHp = async (who: Who) => {
    const { roster } = (await agents[who].get(`/api/campaigns/${campaignId}/characters`).expect(200)).body as { roster: Array<{ characters: Array<{ id: string; hp: Hp }> }> };
    return roster.flatMap((m) => m.characters).find((c) => c.id === wizardId)!.hp;
  };

  beforeAll(async () => {
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()), lightingEnabled: false, wallSegments: toJson([]) } });
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson({ ...wizard(), hp: { maximum: 300, current: 290, temporary: 0 } }) } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'auto', attackDamage: 'suggest' } } });
    for (const who of WHO) {
      agents[who] = request.agent(app);
      expect((await agents[who].post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
    }
    const aid = srdSpellEffect('Aid')!;
    const boon = { ...aid, name: 'Boon', source: { kind: 'manual', name: 'Boon' }, modifiers: [{ kind: 'bonus', target: 'hpMax', amount: 613 }] };
    const on = { targets: [{ characterId: wizardId }] };
    expect(await ask('gm', 'effect.apply', { ...on, effect: aid })).toMatchObject({ ok: true });
    const hidden = (await ask('gm', 'effect.apply', { ...on, effect: boon, hidden: true })) as Reply & { applied?: string[] };
    expect(hidden).toMatchObject({ ok: true });
    hiddenId = hidden.applied![0];
    // A fight: the re-send holds an applied event only while its round lasts.
    sockets.gm.emit('initiative.add', { tokenId: 'pc', mapId });
    await until(() => initiativeOf('gm', 'pc') !== undefined, 'Alice in the order');
    expect(await ask('gm', 'initiative.start', {})).toMatchObject({ ok: true });
    await barrier();
    for (const who of WHO) heard[who] = [];
    const asked = await ask('gm', 'combat.request', { mapId, kind: 'heal', actorTokenId: 'pc', targetTokenIds: ['pc'], heal: { expression: '1d1+899' }, spell: { name: 'Mass Heal', slotLevel: 9 } });
    expect(asked).toMatchObject({ ok: true });
    healing = asked.eventId!;
    await until(() => WHO.every((who) => last(who, healing)?.stage === 'applied'), 'the healing on every socket');
    expect(await stored()).toMatchObject({ current: 918, maximum: 300 });
    // What the player's own requests are answered, and who reads the numbers after them.
    expect(await ask('alice', 'character.hp.update', { characterId: wizardId, delta: -100 })).toEqual({ ok: true });
    expect(await ask('alice', 'character.hp.update', { characterId: wizardId, delta: 50 })).toEqual({ ok: true, regained: 0 });
    sockets.alice.emit('character.hp.temporary', { characterId: wizardId, temporary: 7 });
    await until(() => WHO.every((who) => hps(who).at(-1)?.temp === 7), 'the temporary hit points on every socket');
    await barrier();
    for (const who of WHO) live[who] = [...heard[who]];
  });
  afterAll(async () => {
    sockets.gm.emit('initiative.end');
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson(wizard()) } });
  });

  /** An event as a reload brings it back: the open events of the fight, and the log. */
  const readBack = async (who: Who, eventId = healing) => {
    const { items } = (await agents[who].get(`/api/campaigns/${campaignId}/log?limit=100`).expect(200)).body as { items: Array<{ event?: CombatEventSent; rolls?: unknown[] }> };
    const logged = items.find((i) => i.event?.id === eventId);
    return { open: (await openCombatEvents(campaignId, ROLE[who], ids[who])).find((e) => e.id === eventId), logged: logged?.event, rolls: logged?.rolls };
  };

  it('sends the GM the real numbers, so their absence below is meaningful', async () => {
    expect(hps('gm')).toEqual([{ current: 918, max: 918, temp: 0 }, { current: 818, max: 918, temp: 0 }, { current: 868, max: 918, temp: 0 }, { current: 868, max: 918, temp: 7 }]);
    expect(last('gm', healing)!.targets[0].heal).toMatchObject({ amount: 628, applied: true });
    const { open, logged, rolls } = await readBack('gm');
    for (const event of [open, logged]) expect(event?.targets[0].heal).toMatchObject({ amount: 628, applied: true });
    expect(rolls).toHaveLength(1);
    expect(await rosterHp('gm')).toEqual({ current: 868, max: 918, temp: 7 });
    const res = await agents.gm.get(`/api/characters/${wizardId}`).expect(200);
    expect((res.body as { character: { data: { hp: unknown } } }).character.data.hp).toMatchObject({ current: 868, maximum: 300 });
  });

  it.each(MEMBERS)('%s reads the maximum they know of, current hit points no higher, and what was healed up to it', async (who) => {
    expect(hps(who)).toEqual([...Array(3).fill({ current: 305, max: 305, temp: 0 }), { current: 305, max: 305, temp: 7 }]);
    expect(last(who, healing)!.targets[0].heal).toEqual({ applied: true, amount: 15 });
    const back = await readBack(who);
    for (const event of [back.open, back.logged]) expect(event?.targets[0].heal).toEqual({ applied: true, amount: 15 });
    expect(back.rolls).toHaveLength(1);
    const page = [await rosterHp(who), back];
    expect(page[0]).toEqual({ current: 305, max: 305, temp: 7 });
    expect(found(JSON.stringify([live[who], page]), REAL_FORMS)).toEqual([]);
  });

  it('keeps the stored hit points when Alice saves her sheet as it was sent to her, and her numbers in every copy of it', async () => {
    for (const who of WHO) heard[who] = [];
    const { character } = (await agents.alice.get(`/api/characters/${wizardId}`).expect(200)).body as { character: { data: { hp: { current: number } } } };
    expect(character.data.hp).toMatchObject({ current: 305, maximum: 300 });
    const saved = await agents.alice.put(`/api/characters/${wizardId}`).send({ data: { ...character.data, race: 'Elf' } });
    expect({ status: saved.status, errors: (saved.body as { validationErrors?: unknown }).validationErrors }).toEqual({ status: 200, errors: undefined });
    expect(await stored()).toMatchObject({ current: 868, maximum: 300 });
    await until(() => WHO.every((who) => of(who, 'character.updated').length > 0), 'the saved sheet on every socket');
    await barrier();
    expect(found(JSON.stringify([character, saved.body]), REAL_FORMS)).toEqual([]);
    for (const who of MEMBERS) {
      const sheets = of(who, 'character.updated').map((p) => (p as { character: { data: { race: string; hp: unknown } } }).character.data);
      expect(sheets.at(-1)).toMatchObject({ race: 'Elf', hp: { current: 305, maximum: 300 } });
      expect(found(JSON.stringify(heard[who]), REAL_FORMS)).toEqual([]);
    }
    expect(of('gm', 'character.updated').at(-1)).toMatchObject({ character: { data: { hp: { current: 868 } } } });
    // A copy is under no effect: her own maximum, not the number the hidden one held.
    const copy = (await agents.alice.post(`/api/characters/${wizardId}/copy`).expect(201)).body as { character: { id: string; data: { hp: unknown } } };
    expect(copy.character.data.hp).toMatchObject({ current: 300, maximum: 300 });
    await prisma.character.delete({ where: { id: copy.character.id } });
    // A level-up adds its gain to the number she was sent: the stored one gains the same, not less.
    const hp = character.data.hp as { current: number; maximum: number };
    const gained = { ...character.data, hp: { ...hp, maximum: hp.maximum + 6, current: hp.current + 6 } };
    await agents.alice.put(`/api/characters/${wizardId}`).send({ data: gained }).expect(200);
    expect(await stored()).toMatchObject({ current: 874, maximum: 306 });
    await agents.gm.put(`/api/characters/${wizardId}`).send({ data: { ...character.data, hp: { ...hp, current: 868 } } }).expect(200);
    expect(await stored()).toMatchObject({ current: 868, maximum: 300 });
    // A number of her own is taken as she typed it, beside a maximum of her own too.
    await agents.alice.put(`/api/characters/${wizardId}`).send({ data: { ...character.data, hp: { ...hp, maximum: 310, current: 250 } } }).expect(200);
    expect(await stored()).toMatchObject({ current: 250, maximum: 310 });
    await agents.gm.put(`/api/characters/${wizardId}`).send({ data: { ...character.data, hp: { ...hp, current: 868 } } }).expect(200);
    await agents.alice.put(`/api/characters/${wizardId}`).send({ data: { ...character.data, hp: { ...character.data.hp, current: 200 } } }).expect(200);
    expect(await stored()).toMatchObject({ current: 200 });
  });

  it.each([
    ['partly off hit points nobody else is shown', { current: 868, temporary: 7 }, 607, { stored: 268, shown: 268, told: 44, owed: { dc: 303, damage: 607, hidden: true } }],
    ['wholly off them', { current: 868, temporary: 0 }, 500, { stored: 368, shown: 305, told: 0, owed: { dc: 250, damage: 500, hidden: true } }],
    ['above a maximum lowered since: from that maximum, what it took is no damage', { current: 930, temporary: 0 }, 3, { stored: 915, shown: 305, told: 0, owed: { dc: 10, damage: 3, hidden: true } }],
    ['to 0 and beyond', { current: 868, temporary: 7 }, 900, { stored: 0, shown: 0, told: 900, owed: null }],
    ['off hit points everybody is shown', { current: 200, temporary: 7 }, 100, { stored: 107, shown: 107, told: 100, owed: { dc: 50, damage: 100 } }],
  ])('tells a member no more of an applied damage than the hit points they are sent show: %s', async (_case, hp, amount, after) => {
    const { data: before } = await prisma.character.findUniqueOrThrow({ where: { id: wizardId } });
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson({ ...wizard(), hp: { maximum: 300, ...hp }, concentration: { spell: 'Bless' } }) } });
    for (const who of WHO) heard[who] = [];
    const asked = await ask('gm', 'combat.request', { kind: 'save', mapId, actorTokenId: null, targetTokenIds: ['pc'], ability: 'dex', dc: 40, damage: { expression: `1d1+${amount - 1}` } });
    expect(asked).toMatchObject({ ok: true });
    const eventId = asked.eventId!;
    expect(await ask('gm', 'combat.resolve', { eventId })).toMatchObject({ ok: true });
    await until(() => WHO.every((who) => last(who, eventId)?.stage === 'applied'), 'the damage on every socket');
    await barrier();
    expect(await stored()).toMatchObject({ current: after.stored });
    for (const who of WHO) {
      const gm = ROLE[who] === 'GM';
      const { open, logged } = await readBack(who, eventId);
      for (const event of [last(who, eventId), open, logged]) {
        expect(event?.targets[0].damage).toMatchObject({ applied: true, amount: gm ? amount : after.told });
        // That the two differ is the GM's to know.
        expect(event?.targets[0].damage?.told).toBe(gm && after.told !== amount ? after.told : undefined);
      }
      expect(hps(who).at(-1)?.current).toBe(gm ? after.stored : after.shown);
      // The concentration save it owes goes out in the sheet beside it, and says no more; at 0 hit points none is owed (utils/concentrationSaves.ts).
      const { character } = of(who, 'character.updated').at(-1) as { character: { data: { concentration?: { pendingSaves?: unknown } } } };
      expect(character.data.concentration?.pendingSaves).toEqual(after.owed ? [!gm && 'hidden' in after.owed ? { hidden: true } : after.owed] : undefined);
      if (!gm) expect(found(JSON.stringify([heard[who], open, logged]), REAL_FORMS)).toEqual([]);
    }
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson(before) } });
  });

  it('owes Alice the concentration save of what she sees lost when she changes her hit points herself', async () => {
    const { data } = await prisma.character.findUniqueOrThrow({ where: { id: wizardId } });
    const before = data as { hp: Record<string, unknown> };
    const owed = async () => ((await prisma.character.findUniqueOrThrow({ where: { id: wizardId } })).data as { concentration?: { pendingSaves?: unknown } }).concentration?.pendingSaves;
    /** Alice concentrating at 868 with 7 temporary hit points; `change` is hers, and every copy of the sheet after it owes `saves`, none where undefined. */
    const afterChange = async (change: () => Promise<unknown>, saves: Array<{ dc: number; damage: number }> | undefined) => {
      await prisma.character.update({ where: { id: wizardId }, data: { data: toJson({ ...before, hp: { ...before.hp, current: 868 }, concentration: { spell: 'Bless' } }) } });
      for (const who of WHO) heard[who] = [];
      const answer = await change();
      expect(await owed()).toEqual(saves);
      await until(() => WHO.every((who) => of(who, 'character.updated').length > 0), 'the changed sheet on every socket');
      await barrier();
      for (const who of WHO) expect((of(who, 'character.updated').at(-1) as { character: { data: { concentration?: { pendingSaves?: unknown } } } }).character.data.concentration?.pendingSaves).toEqual(saves);
      expect(found(JSON.stringify([answer, ...MEMBERS.map((who) => heard[who])]), REAL_FORMS)).toEqual([]);
      return answer;
    };
    const save = (hp: object) => async () => {
      const { character } = (await agents.alice.get(`/api/characters/${wizardId}`).expect(200)).body as { character: { data: { hp: object } } };
      return (await agents.alice.put(`/api/characters/${wizardId}`).send({ data: { ...character.data, hp: { ...character.data.hp, ...hp } } }).expect(200)).body as unknown;
    };
    const typed = await afterChange(save({ current: 200 }), [{ dc: 52, damage: 105 }]);
    expect(typed).toMatchObject({ character: { data: { hp: { current: 200 }, concentration: { pendingSaves: [{ dc: 52, damage: 105 }] } } } });
    await afterChange(save({ temporary: 0 }), [{ dc: 10, damage: 7 }]);
    expect(await stored()).toMatchObject({ current: 868 });
    await afterChange(() => ask('alice', 'character.hp.update', { characterId: wizardId, current: 205 }), [{ dc: 50, damage: 100 }]);
    // An amount is her own; one past everything she has leaves nothing to save.
    await afterChange(() => ask('alice', 'character.hp.update', { characterId: wizardId, delta: -47 }), [{ dc: 23, damage: 47 }]);
    await afterChange(() => ask('alice', 'character.hp.update', { characterId: wizardId, delta: -900 }), undefined);
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson(before) } });
  });

  describe('a concentration save the GM or the app causes', () => {
    type Owed = { dc?: number; damage?: number; hidden?: true };
    type Sheet = { hp: { current: number; temporary?: number }; concentration?: { pendingSaves?: Owed[] } };
    const HIDDEN = [{ hidden: true }];
    let before: Sheet;
    const sheet = async (who: Who) => ((await agents[who].get(`/api/characters/${wizardId}`).expect(200)).body as { character: { data: Sheet } }).character.data;
    const owed = async () => ((await prisma.character.findUniqueOrThrow({ where: { id: wizardId } })).data as unknown as Sheet).concentration?.pendingSaves;
    const typed = (current: number) => async () => {
      const data = await sheet('gm');
      await agents.gm.put(`/api/characters/${wizardId}`).send({ data: { ...data, hp: { ...data.hp, current } } }).expect(200);
    };
    const told = (change: object) => () => ask('gm', 'character.hp.update', { characterId: wizardId, ...change });
    const app = (delta: number) => () => changeCharacterHitPoints(getSocketInstance(), campaignId, wizardId, delta);
    const numbers = (saves: Owed[]): Forms => Object.fromEntries(saves.flatMap(({ dc, damage }) => [dc, damage]).map((n) => [String(n), new RegExp(`[^\\w-]${n}[^\\w-]`)]));
    /** Alice concentrating at 868 (shown 305) with 7 temporary hit points, then `change`. */
    const after = async (change: () => Promise<unknown>) => {
      await prisma.character.update({ where: { id: wizardId }, data: { data: toJson({ ...before, hp: { ...before.hp, current: 868, temporary: 7 }, concentration: { spell: 'Bless' } }) } });
      for (const who of WHO) heard[who] = [];
      await change();
      await until(() => WHO.every((who) => of(who, 'character.updated').length > 0), 'the changed sheet on every socket');
      await barrier();
    };
    const savesSent = (who: Who) => (of(who, 'character.updated').at(-1) as { character: { data: Sheet } }).character.data.concentration?.pendingSaves;

    beforeAll(async () => { before = (await prisma.character.findUniqueOrThrow({ where: { id: wizardId } })).data as unknown as Sheet; });
    afterAll(async () => { await prisma.character.update({ where: { id: wizardId }, data: { data: toJson(before) } }); });

    it.each<[string, () => Promise<unknown>, { dc: number; damage: number }]>([
      ['the GM saves the sheet with a number below what the players see', typed(100), { dc: 384, damage: 768 }],
      ['the GM saves the sheet with a number above it', typed(700), { dc: 84, damage: 168 }],
      ['the GM types a number at the table', told({ current: 100 }), { dc: 384, damage: 768 }],
      ['the GM deals an amount at the table', told({ delta: -607 }), { dc: 303, damage: 607 }],
      ['the app deals damage', app(-607), { dc: 303, damage: 607 }],
    ])('%s: the numbers are the GM\'s, a member reads that a save is owed', async (_cause, change, save) => {
      await after(change);
      expect(await owed()).toEqual([{ ...save, hidden: true }]);
      expect(savesSent('gm')).toEqual([{ ...save, hidden: true }]);
      expect((await sheet('gm')).concentration?.pendingSaves).toEqual([{ ...save, hidden: true }]);
      for (const who of MEMBERS) {
        expect(savesSent(who)).toEqual(HIDDEN);
        const read = await sheet(who);
        expect(read.concentration?.pendingSaves).toEqual(HIDDEN);
        expect(found(JSON.stringify([heard[who], read]), { ...REAL_FORMS, ...numbers([save]) })).toEqual([]);
      }
      // Alice saves the sheet as she was sent it: the stored save keeps its numbers, and she is answered without them.
      const saved = await agents.alice.put(`/api/characters/${wizardId}`).send({ data: await sheet('alice') });
      expect({ status: saved.status, errors: (saved.body as { validationErrors?: unknown }).validationErrors }).toEqual({ status: 200, errors: undefined });
      expect((saved.body as { character: { data: Sheet } }).character.data.concentration?.pendingSaves).toEqual(HIDDEN);
      expect(await owed()).toEqual([{ ...save, hidden: true }]);
      // A copy stands at no table: the save stays behind.
      const copy = (await agents.alice.post(`/api/characters/${wizardId}/copy`).expect(201)).body as { character: { id: string; data: Sheet } };
      expect(copy.character.data.concentration?.pendingSaves).toEqual([]);
      await prisma.character.delete({ where: { id: copy.character.id } });
      // Her roll is judged by the stored DC. The GM reads it in the result, she only how it went, and the roll everybody reads names none.
      for (const who of WHO) heard[who] = [];
      sockets.alice.emit('concentration.roll', { characterId: wizardId });
      await until(() => (['gm', 'alice'] as const).every((who) => of(who, 'concentration.result').length > 0), 'the result to the GM and Alice');
      await barrier();
      const result = { characterId: wizardId, spell: 'Bless', total: expect.any(Number) as number, passed: false, ended: expect.any(Boolean) as boolean };
      expect(of('gm', 'concentration.result')).toEqual([{ ...result, ...save }]);
      expect(of('alice', 'concentration.result')).toEqual([result]);
      for (const who of MEMBERS) {
        expect(of(who, 'dice.rolled')[0]).toMatchObject({ label: 'Concentration' });
        expect(found(JSON.stringify(heard[who]), { ...REAL_FORMS, ...numbers([save]) })).toEqual([]);
      }
      // Failed with the end left to somebody: it stays on the sheet, offered, its numbers still the GM's.
      const { total } = of('gm', 'concentration.result')[0] as { total: number };
      expect(await owed()).toEqual([{ ...save, hidden: true, total }]);
      expect((await sheet('alice')).concentration?.pendingSaves).toEqual([{ hidden: true, total }]);
    });

    it.each<[string, () => Promise<unknown>]>([
      ['the GM saves the sheet at 0', typed(0)],
      ['the GM types 0 at the table', told({ current: 0 })],
      ['the GM deals more than there is', told({ delta: -2000 })],
      ['the app deals more than there is', app(-2000)],
    ])('%s: no save is owed at 0 hit points, and nobody reads one', async (_cause, change) => {
      await after(change);
      expect(await stored()).toMatchObject({ current: 0 });
      for (const who of WHO) expect(savesSent(who) ?? []).toEqual([]);
      for (const who of MEMBERS) expect(found(JSON.stringify([heard[who], await sheet(who)]), REAL_FORMS)).toEqual([]);
    });

    it('one that whoever dealt the damage hinders: a member reads neither its numbers nor that', async () => {
      const hold = { name: 'Test Hinder', source: { kind: 'manual', name: 'Test Hinder' }, modifiers: [{ kind: 'concentrationHinder' }] };
      const row = await prisma.activeEffect.create({ data: { campaignId, targetCharacterId: bobPcId, appliedById: ids.gm, hidden: true, effect: toJson(hold) } });
      await after(() => changeCharacterHitPoints(getSocketInstance(), campaignId, wizardId, -607, undefined, bobPcId));
      await prisma.activeEffect.delete({ where: { id: row.id } });
      expect(await owed()).toEqual([{ dc: 303, damage: 607, hidden: true, disadvantage: true }]);
      expect(savesSent('gm')).toEqual(await owed());
      for (const who of MEMBERS) {
        expect(savesSent(who)).toEqual(HIDDEN);
        expect(JSON.stringify([heard[who], await sheet(who)])).not.toMatch(/Test Hinder|"disadvantage"/);
      }
    });

    it('damage the temporary hit points take is told as it is', async () => {
      await after(app(-5));
      for (const who of WHO) expect(savesSent(who)).toEqual([{ dc: 10, damage: 5 }]);
    });

    it('keeps the stored hit points, and owes nothing, when Alice types the number she was sent', async () => {
      await prisma.character.update({ where: { id: wizardId }, data: { data: toJson({ ...before, hp: { ...before.hp, current: 868 }, concentration: { spell: 'Bless' } }) } });
      expect(await ask('alice', 'character.hp.update', { characterId: wizardId, current: 305 })).toEqual({ ok: true });
      expect(await stored()).toMatchObject({ current: 868 });
      expect(await owed()).toBeUndefined();
    });
  });

  it('sends everyone the real numbers once the GM shows the effect', async () => {
    for (const who of WHO) heard[who] = [];
    expect(await ask('gm', 'effect.hide', { id: hiddenId, hidden: false })).toMatchObject({ ok: true });
    await until(() => WHO.every((who) => hps(who).length > 0), 'the hit points on every socket');
    for (const who of WHO) expect(hps(who).at(-1)).toEqual({ current: 200, max: 918, temp: 7 });
  });
});

/**
 * What a roll's bonus is made of (`terms`, rules/effects/rollTerms.ts) names items, features and effects of the one who rolled.
 * Alice and the GM roll the same for Alice's character, in every way there is: the GM reads the terms of all of it, Alice of what
 * she rolled herself, and no other member any sign that a roll has some, live, on a reload and in both histories.
 */
describe('what the bonus of a roll is made of', () => {
  type Roll = { id: string; userId: string; expression: string; purpose: string | null; terms?: Array<{ label: string; amount: number; dice?: string }> };
  const RING = `Ring of ${runId}`;
  const WARD = `Ward ${runId}`;
  const AURA = `Unseen Ward ${runId}`;
  const terms = (amount: number) => [{ label: 'Wisdom', amount: 1, kind: 'ability', key: 'wisdom' }, { label: RING, amount: amount - 1, kind: 'item' }];
  const effect = (name: string) => ({ name, source: { kind: 'spell', name }, modifiers: [{ kind: 'bonus', target: 'save.all', amount: 1 }, { kind: 'bonus', target: 'check.all', amount: 1 }] });
  const live = {} as Record<Who, Roll[]>;
  const text = {} as Record<Who, string>;
  const history = {} as Record<Who, { rolls: Roll[]; text: string }>;
  /** Alice's rolls while an effect she is not told the caster of counts. */
  const veiled = {} as Record<Who, Roll[]>;
  /** The damage of hits whose attack one member made and another rolls the damage of, by "<asker> <roller>". */
  const handed: Record<string, Record<Who, Roll[]>> = {};
  let blessed: Roll;
  let fight: ReturnType<typeof getState>;
  const rolled = (who: Who) => heard[who].filter(([e, p]) => e.startsWith('dice.rolled') && !(p as { label?: string }).label?.startsWith('barrier')).map(([, p]) => p as Roll);
  const count = (who: Who) => rolled(who).length;
  const down = () => toJson({ ...wizard(), hp: { maximum: 300, current: 0, temporary: 0 }, hitDice: [{ class: 'Wizard', die: 'd6', maximum: 3, remaining: 3 }], concentration: { spell: 'Bless', pendingSaves: [{ dc: 17, damage: 34 }] } });
  const hurtSheet = () => toJson({ ...(down() as object), hp: { maximum: 300, current: 5, temporary: 0 } });
  const put = (data: ReturnType<typeof toJson>) => prisma.character.update({ where: { id: wizardId }, data: { data } });
  /** Asked again while the rolls before it fill the member's allowance. */
  const patient = async (who: Who, event: string, payload: object): Promise<Reply> => {
    const reply = await ask(who, event, payload);
    if (!/^(Rate limit|Too many)/.test(reply.error ?? '')) return reply;
    await new Promise((done) => setTimeout(done, 1000));
    return patient(who, event, payload);
  };
  const emitted = async (who: Who, event: string, payload: object) => {
    const before = count('gm');
    sockets[who].emit(event, payload);
    await until(() => count('gm') > before, `${who}'s ${event}`);
  };

  beforeAll(async () => {
    fight = getState(campaignId);
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()), lightingEnabled: false, wallSegments: toJson([]) } });
    await put(hurtSheet());
    clearState(campaignId);
    setState(campaignId, { ...getState(campaignId), active: false, combatants: ['pc', 'orc'].map((tokenId) => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative: null, hp: null, type: 'npc' as const, disposition: null, characterId: null })) });
    // The die of an effect the page put into the attack itself: the server takes it out and adds its own, the term with it.
    await put(toJson(wizard()));
    expect(await ask('gm', 'effect.apply', { targets: [{ tokenId: 'pc' }], sourceTokenId: 'pc', effect: { name: 'Bless', source: { kind: 'spell', name: 'Bless' }, modifiers: [{ kind: 'bonus', target: 'attack.all', dice: { count: 1, sides: 4 } }] } })).toMatchObject({ ok: true });
    await barrier();
    for (const who of WHO) heard[who] = [];
    const swing = attack('pc', 'orc', 110);
    expect(await patient('alice', 'combat.request', { ...swing, roll: { expression: '1d1+109+1d4', terms: [...terms(109), { label: 'Bless', amount: 0, kind: 'effect', dice: '1d4' }] } })).toMatchObject({ ok: true });
    await barrier();
    [blessed] = rolled('alice');

    // A hit that waits for its damage: what the asker's sheet gave stays with the asker and the GMs.
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    const damage = { ...attack('pc', 'orc', 110).damage, terms: [{ label: AURA, amount: 4, kind: 'effect' }] };
    for (const [asker, roller] of [['gm', 'alice'], ['alice', 'alice'], ['gm', 'gm'], ['alice', 'gm']] as const) {
      for (const who of WHO) heard[who] = [];
      const { eventId } = await patient(asker, 'combat.request', attack('pc', 'orc', 110, { damage, stopAfterHit: true }));
      const additions = asker === 'alice' && roller === 'alice' ? [{ name: 'Divine Smite', expression: '1d1+2', type: 'radiant' }] : [];
      expect(await patient(roller, 'combat.damage', { eventId, additions })).toEqual({ ok: true });
      await barrier();
      handed[`${asker} ${roller}`] = Object.fromEntries(WHO.map((who) => [who, rolled(who)])) as Record<Who, Roll[]>;
    }
    await put(hurtSheet());
    expect(await ask('gm', 'effect.apply', { targets: [{ tokenId: 'pc' }], sourceTokenId: 'pc', effect: effect(WARD) })).toMatchObject({ ok: true });
    await barrier();
    const from = new Date();
    for (const who of WHO) heard[who] = [];

    for (const who of ['alice', 'gm'] as const) {
      const hers = { characterName: 'Aldra', characterId: wizardId, tokenId: 'pc', mapId };
      // Rolls the page makes.
      for (const [kind, expression] of [['check', '1d20+3'], ['save', '1d20+3'], ['attack', '1d20+3'], ['damage', '1d8+3'], ['heal', '1d8+3'], ['hitdie', '1d6+3']] as const) {
        expect(await ask(who, 'dice.roll', { ...hers, kind, expression, purpose: `Page ${kind}`, terms: terms(3) })).toMatchObject({ ok: true });
      }
      // Rolls of a combat event: to hit, damage, healing, and a save with its damage.
      const hit = attack('pc', 'orc', 110);
      expect(await ask(who, 'combat.request', { ...hit, roll: { ...hit.roll, terms: terms(109) }, damage: { ...hit.damage, terms: terms(4) } })).toMatchObject({ ok: true });
      expect(await ask(who, 'combat.request', { mapId, kind: 'heal', actorTokenId: 'pc', targetTokenIds: ['pc'], heal: { expression: '1d1+4', terms: terms(4) }, spell: { name: 'Mass Heal', slotLevel: 9 } })).toMatchObject({ ok: true });
      const storm = await ask(who, 'combat.request', { kind: 'save', mapId, actorTokenId: 'pc', targetTokenIds: ['pc'], ability: 'dex', ...(who === 'gm' && { dc: 12 }), damage: { expression: '1d1+4', parts: [{ expression: '1d1+4', type: 'fire' }], terms: terms(4) }, spell: { name: 'Burning Hands', slotLevel: 1 } });
      expect(storm).toMatchObject({ ok: true });
      expect(await ask(who, 'combat.save', { eventId: storm.eventId, tokenId: 'pc', choice: 'roll' })).toMatchObject({ ok: true });
      // Rolls the server works out.
      expect(await ask(who, 'check.roll', { tokenId: 'pc', skill: 'perception' })).toMatchObject({ ok: true });
      await emitted(who, 'initiative.roll', { mapId, tokenId: 'pc' });
      await put(hurtSheet());
      expect(await ask(who, 'character.hitdice.spend', { characterId: wizardId, index: 0, heal: true })).toMatchObject({ ok: true });
      await put(down());
      await emitted(who, 'deathSave.roll', { characterId: wizardId });
      await put(hurtSheet());
      await emitted(who, 'concentration.roll', { characterId: wizardId });
      const asked = await ask('gm', 'check.request', { targets: [{ characterId: wizardId }], check: { kind: 'skill', skill: 'athletics', ability: 'str' }, dc: 10 }) as Reply & { request: { requestId: string } };
      expect(await ask(who, 'check.answer', { requestId: asked.request.requestId, creatureId: wizardId })).toMatchObject({ ok: true });
      await barrier();
    }
    for (const who of WHO) { live[who] = rolled(who); text[who] = JSON.stringify(heard[who]); }
    for (const who of WHO) heard[who] = [];
    await reload((await prisma.combatEvent.findFirstOrThrow({ where: { campaignId }, orderBy: { createdAt: 'desc' } })).id).catch(() => undefined);
    for (const who of WHO) text[who] += JSON.stringify(heard[who]);
    for (const who of WHO) {
      const agent = request.agent(app);
      expect((await agent.post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
      const get = async (path: string) => (await agent.get(`/api/campaigns/${campaignId}/${path}?limit=100`).expect(200)).body as { rolls: Roll[] };
      const { rolls } = await get('dice-rolls');
      const own = await prisma.diceRoll.findMany({ where: { campaignId, rolledAt: { gte: from } }, select: { id: true } });
      history[who] = { rolls: rolls.filter((r) => own.some((o) => o.id === r.id) && r.purpose !== null), text: JSON.stringify([rolls, await get('log')]) };
    }

    // One on her whose caster she is not sent: its row reads "Unknown", so no term may name it, nor the rest be told without it.
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    expect(await ask('gm', 'effect.apply', { targets: [{ tokenId: 'pc' }], sourceTokenId: HIDDEN_TOKEN, effect: effect(AURA) })).toMatchObject({ ok: true });
    await barrier();
    for (const who of WHO) heard[who] = [];
    expect(await ask('alice', 'check.roll', { tokenId: 'pc', skill: 'perception' })).toMatchObject({ ok: true });
    await put(down());
    await emitted('alice', 'deathSave.roll', { characterId: wizardId });
    await barrier();
    for (const who of WHO) veiled[who] = rolled(who);
  });
  afterAll(async () => {
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await put(toJson(wizard()));
    setState(campaignId, fight);
  });

  const has = (rolls: Roll[], by: Who) => rolls.filter((r) => r.userId === ids[by]).map((r) => [r.purpose, !!r.terms] as const);

  it('tells the GM the terms of every roll of both, so their absence below is meaningful', () => {
    for (const by of ['alice', 'gm'] as const) {
      const of = has(live.gm, by);
      // Page rolls 6, event rolls 5 (to hit, damage, healing, damage, the save), the server's 6.
      expect(of).toHaveLength(17);
      expect(of.filter(([, told]) => !told)).toEqual([]);
    }
    expect(history.gm.rolls.filter((r) => !r.terms).map((r) => r.purpose)).toEqual([]);
    expect(history.gm.rolls.length).toBeGreaterThanOrEqual(34);
    for (const kept of [RING, WARD]) expect(history.gm.text).toContain(kept);
  });

  it('adds them up to what was added to the dice', () => {
    const save = live.alice.find((r) => r.purpose?.startsWith('Dexterity Save'))!;
    expect(save.terms).toEqual([expect.objectContaining({ label: 'Dexterity', amount: 1 }), expect.objectContaining({ label: WARD, amount: 1 })]);
  });

  it('tells Alice those of her own rolls and none of the GM\'s for her character', () => {
    for (const rolls of [live.alice, history.alice.rolls]) {
      expect(has(rolls, 'alice').filter(([, told]) => !told)).toEqual([]);
      expect(has(rolls, 'gm').length).toBeGreaterThan(5);
      expect(has(rolls, 'gm').filter(([, told]) => told)).toEqual([]);
    }
  });

  it.each(['bob', 'carl', 'spec'] as const)('%s reads the rolls without a sign of them', (who) => {
    expect(live[who].length).toBeGreaterThan(10);
    for (const read of [text[who], history[who].text]) {
      expect(read).not.toContain('"terms"');
      expect(read).not.toContain(RING);
    }
    expect(outsideAllowlist(heard[who].filter(([e]) => e === 'dice.rolled'), ALLOWED(false)[who])).toEqual([]);
  });

  it('keeps them out of every other event, the GM\'s own copy too', () => {
    for (const who of WHO) expect(JSON.stringify(heard[who].filter(([e]) => !e.startsWith('dice.rolled')))).not.toContain('"terms"');
  });

  it('keeps none for a roll of Alice\'s where an effect counts whose caster she is not sent', () => {
    // The effect's +1 is in both, beside her Wisdom's in the first.
    expect(veiled.alice.map((r) => r.expression)).toEqual(['1d20+2', '1d20+1']);
    for (const who of WHO) {
      expect(JSON.stringify(veiled[who])).not.toContain('"terms"');
      expect(JSON.stringify(veiled[who])).not.toContain(AURA);
    }
  });

  it('names an effect\'s die once where the page and the server both add it', () => {
    expect(blessed.expression).toBe('1d1+109+1d4');
    expect(blessed.terms).toEqual([...terms(109), { label: 'Bless', amount: 0, kind: 'effect', dice: '1d4' }]);
  });

  it('tells Alice nothing of what the GM\'s attack from her sheet was asked with when she rolls its damage', () => {
    const damageOf = (key: string, who: Who) => handed[key][who].filter((r) => r.purpose?.includes('damage'));
    expect(damageOf('gm alice', 'alice').map((r) => r.userId)).toEqual([ids.alice]);
    for (const who of ['alice', 'bob', 'carl', 'spec'] as const) expect(JSON.stringify(handed['gm alice'][who])).not.toContain(AURA);
    // Her own attack's stay hers, those of the GM's the GM's.
    expect(damageOf('alice alice', 'alice')[0].terms).toEqual([{ label: AURA, amount: 4, kind: 'effect' }, expect.objectContaining({ label: 'Divine Smite', amount: 2 }), expect.objectContaining({ label: 'Divine Smite', amount: 0, dice: '1d1' })]);
    for (const key of ['gm gm', 'alice gm']) {
      expect(damageOf(key, 'gm')[0].terms).toHaveLength(1);
      expect(damageOf(key, 'alice')[0].terms).toBeUndefined();
    }
  });
});

/** A creature action's name says what the creature is: it goes on a save's card only to who is told the creature's name. */
describe('the action a save card names, of a creature whose name a member does not know', () => {
  const ACTION = 'Probe-Breath';
  const ACTORS: Record<string, [actorTokenId: string, map: () => object]> = {
    'a hidden creature': [HIDDEN_TOKEN, () => ({})],
    'a creature under the manual fog': ['orc', () => ({ fogData: noFog({ x: 3, y: 6 }) })],
    'a creature whose name is hidden': ['orc', () => ({ tokens: toJson(tokens().map((t) => (t.id === 'orc' ? { ...t, nameHidden: true } : t))) })],
  };
  afterAll(async () => {
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()), fogData: noFog() } });
  });

  it.each(Object.keys(ACTORS))('%s: the GM is sent it, no member is, and the asked player reads who as unknown', async (how) => {
    const [actorTokenId, map] = ACTORS[how]!;
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()), lightingEnabled: false, wallSegments: toJson([]), fogEnabled: true, fogData: noFog(), ...map() } });
    for (const who of WHO) heard[who] = [];
    const asked = await ask('gm', 'combat.request', { kind: 'save', mapId, actorTokenId, targetTokenIds: ['pc'], ability: 'dex', dc: 39, secret: false, action: { name: ACTION } });
    expect(asked).toMatchObject({ ok: true });
    await until(() => of('alice', 'combat.save.prompt').length > 0, 'the prompt');
    expect(await ask('alice', 'combat.save', { eventId: asked.eventId, tokenId: 'pc', choice: 'fail' })).toMatchObject({ ok: true });
    await barrier();
    expect(JSON.stringify(heard.gm)).toContain(ACTION);
    expect(of('alice', 'combat.save.prompt')[0]).toMatchObject({ by: 'Unknown creature' });
    expect(combatEvents(heard.alice, asked.eventId!).length).toBeGreaterThan(0);
    for (const who of MEMBERS) expect(JSON.stringify(heard[who])).not.toContain(ACTION);
  });
});

/**
 * The campaign puts a player's results on at once (`automation.playerResults`): what a creature nobody is sent takes stays
 * with the DM, and the event reads applied to every member, live and in the re-send, as if only the others had been in it.
 */
describe('a player\'s area put on at once, over a creature nobody is sent', () => {
  const live = {} as Record<Who, Array<[string, unknown]>>;
  const resent = {} as Record<'fight' | 'after', Record<Who, CombatEventSent[]>>;
  const rest = {} as Record<Who, Array<[string, unknown]>>;
  let id = '';
  const spell = { name: `Burst ${runId}`, slotLevel: 3 };
  const sentAgain = async () => Object.fromEntries(await Promise.all(WHO.map(async (who) => [who, await openCombatEvents(campaignId, ROLE[who], ids[who])] as const))) as Record<Who, CombatEventSent[]>;
  beforeAll(async () => {
    const before = await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId } });
    const fight = getState(campaignId);
    await prisma.spellTemplate.create({ data: { name: spell.name, campaignId, level: 3, saveAbility: 'dexterity', saveEffect: 'half' } });
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson(wizard()) } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()), lightingEnabled: false, wallSegments: toJson([]), fogEnabled: false } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { playersSeeTargetNumbers: false, automation: { effects: 'auto', reactions: 'manual', playerResults: 'apply' } } });
    setState(campaignId, { ...fight, active: true, round: 7, currentTokenId: 'orc', combatants: ['pc', 'orc'].map((tokenId) => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type: tokenId === 'pc' ? 'player' : 'npc', disposition: null, characterId: null })) });
    await barrier();
    for (const who of WHO) heard[who] = [];
    const asked = await ask('alice', 'combat.request', {
      kind: 'save', mapId, actorTokenId: 'pc', targetTokenIds: ['orc'], ability: 'dex', spell, damage: { expression: '1d1+4', parts: [{ expression: '1d1+4', type: 'fire' }] }, area: { shape: 'sphere', anchorX: 225, anchorY: 475, sizeFt: 5 },
    });
    expect(asked).toMatchObject({ ok: true });
    id = asked.eventId!;
    await barrier();
    for (const who of WHO) { live[who] = heard[who]; heard[who] = []; }
    resent.fight = await sentAgain();
    setState(campaignId, { ...getState(campaignId), active: false });
    resent.after = await sentAgain();
    expect(await ask('gm', 'combat.apply', { eventId: id })).toMatchObject({ ok: true });
    await barrier();
    for (const who of WHO) { rest[who] = heard[who]; heard[who] = []; }
    setState(campaignId, fight);
    await prisma.campaign.update({ where: { id: campaignId }, data: { playersSeeTargetNumbers: before.playersSeeTargetNumbers, automation: toJson(before.automation) } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()) } });
  });

  it('leaves the hidden creature to the DM, who is told so, until the Apply', () => {
    expect(combatEvents(live.gm, id).at(-1)).toMatchObject({ stage: 'resolved', open: [HIDDEN_TOKEN], targets: [{ damage: { applied: true } }, { damage: { applied: false } }] });
    expect(combatEvents(rest.gm, id).at(-1)).toMatchObject({ stage: 'applied', targets: [{ damage: { applied: true } }, { damage: { applied: true } }] });
  });

  it.each(MEMBERS)('%s reads it applied, live and re-sent, with nothing of another creature or of what is open', (who) => {
    const copies = combatEvents(live[who], id);
    expect(copies.at(-1)).toMatchObject({ stage: 'applied', targets: [{ creature: { tokenId: 'orc' } }] });
    expect(resent.fight[who].find((e) => e.id === id)).toMatchObject({ stage: 'applied' });
    // The fight over, an applied event comes back no more, and neither does this one: only the DM still has it to close.
    expect(resent.after[who].some((e) => e.id === id)).toBe(false);
    const all = JSON.stringify([live[who], resent.fight[who], resent.after[who], rest[who]]);
    for (const forms of [HIDDEN_FORMS, HP_FORMS, SAVE_FORMS]) expect(found(all, forms)).toEqual([]);
    expect(all).not.toMatch(/"open":|"consequences":/);
    // The slot a player character's spell took is told to every member, Apply or not.
    expect(outsideAllowlist(live[who], ALLOWED(false)[who])).toEqual(['combat.area: spell.slotLevel', 'combat.event: spell.slotLevel']);
  });

  it.each(MEMBERS)('%s hears nothing of the event when the DM applies the rest', (who) => {
    expect(combatEvents(rest[who], id)).toEqual([]);
  });

  it('is still the DM\'s after the fight', () => expect(resent.after.gm.some((e) => e.id === id)).toBe(true));
});

/**
 * A reaction to a hit on another creature (model.ts ReactionHook `allyHit`): Bob's fighter guards the warden, a creature the
 * players are not sent guards the orc, and one hit falls on a creature Bob is not sent.
 */
describe('a reaction to a hit on another creature, by a player and by a creature nobody is sent', () => {
  const REACTION_NAME = 'Test Oathwall';
  const made: Record<'guarded' | 'taken' | 'unseen', string> = { guarded: '', taken: '', unseen: '' };
  const cardOf = (who: Who, eventId: string) => (of(who, 'reaction.offer') as ReactionOffer[]).find((o) => o.eventId === eventId);
  const guard = (name: string, reaction: object) => sheet(name, { classes: [{ name: 'Fighter', level: 5 }], class: 'Fighter', featuresAndTraits: [{ name: REACTION_NAME, effects: [{ name: REACTION_NAME, source: { kind: 'feature', name: REACTION_NAME }, modifiers: [{ kind: 'reaction', reaction: { on: 'allyHit', feet: 60, ...reaction } }] }] }] });

  beforeAll(async () => {
    const [hiddenSheet, bobSheet] = await Promise.all([hiddenSheetId, bobPcId].map(async (id) => (await prisma.character.findUniqueOrThrow({ where: { id } })).data));
    const place = (warden: object) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().map((t) => (t.id === 'orc' ? { ...t, position: { x: 5, y: 2 }, statBlock: block } : t.id === 'warden' ? { ...t, position: { x: 3, y: 2 }, disposition: 'friendly', ...warden } : t))), lightingEnabled: false, wallSegments: toJson([]) } });
    await place({});
    await prisma.character.update({ where: { id: hiddenSheetId }, data: { data: toJson(guard(HIDDEN_SHEET_NAME, { do: 'instead' })) } });
    await prisma.character.update({ where: { id: bobPcId }, data: { data: toJson(guard('Brannoc', { do: 'reduce', amount: 3 })) } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { playersSeeTargetNumbers: false, automation: { effects: 'auto', attackDamage: 'auto' } } });
    const before = getState(campaignId);
    const entry = (tokenId: string, type: 'player' | 'npc') => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative: 5, hp: null, type, disposition: type === 'npc' ? 'hostile' as const : null, characterId: null });
    clearState(campaignId);
    setState(campaignId, { active: true, round: 1, currentTokenId: 'orc', combatants: [entry('orc', 'npc'), entry('pc', 'player'), entry('bob', 'player'), entry(HIDDEN_TOKEN, 'npc')] });
    clearOffers();
    await barrier();
    for (const who of WHO) heard[who] = [];
    const hit = () => ask('gm', 'combat.request', attack('orc', 'warden', 40, { secret: false }));
    made.guarded = (await hit()).eventId!;
    await until(() => !!cardOf('bob', made.guarded), 'the guard\'s card');
    expect(await ask('bob', 'reaction.resolve', { id: cardOf('bob', made.guarded)!.id, choice: 'use' })).toMatchObject({ ok: true });
    await until(() => last('gm', made.guarded)?.stage === 'applied', 'the guarded hit');
    made.taken = (await ask('alice', 'combat.request', attack('pc', 'orc', 100, { weapon: { name: 'Dagger' }, weaponAttack: { range: 5 } }))).eventId!;
    await until(() => !!cardOf('gm', made.taken), 'the hidden creature\'s card');
    expect(await ask('gm', 'reaction.resolve', { id: cardOf('gm', made.taken)!.id, choice: 'use' })).toMatchObject({ ok: true });
    await until(() => last('gm', made.taken)?.stage === 'resolved', 'the hit it answered');
    expect(await ask('gm', 'combat.apply', { eventId: made.taken })).toMatchObject({ ok: true });
    await until(() => last('gm', made.taken)?.stage === 'applied', 'the hit it took');
    await barrier();
    getState(campaignId).combatants.find((c) => c.tokenId === 'bob')!.economy = undefined;
    await place({ visible: false });
    made.unseen = (await hit()).eventId!;
    await until(() => last('gm', made.unseen)?.stage === 'applied', 'the hit nobody sees');
    await barrier();
    clearOffers();
    clearState(campaignId);
    setState(campaignId, before);
    for (const [id, data] of [[hiddenSheetId, hiddenSheet], [bobPcId, bobSheet]] as const) await prisma.character.update({ where: { id }, data: { data: toJson(data) } });
  });

  it('tells the GM all of it, so the checks below are meaningful', () => {
    expect(last('gm', made.guarded)!.targets[0].reactions).toMatchObject([{ name: REACTION_NAME, by: { tokenId: 'bob' }, damage: 'less', reduced: 3 }]);
    expect(last('gm', made.taken)!.targets[0].reactions).toMatchObject([{ by: { tokenId: HIDDEN_TOKEN }, damage: 'none', instead: { parts: [{ amount: 5 }] } }]);
    expect(last('gm', made.unseen)!.targets[0]).not.toHaveProperty('reactions');
  });

  it('sends the card to its reactor\'s player and the GM alone, and none for a creature that player is not sent', () => {
    for (const who of MEMBERS) expect((of(who, 'reaction.offer') as ReactionOffer[]).map((o) => o.eventId)).toEqual(who === 'bob' ? [made.guarded] : []);
    expect(cardOf('gm', made.unseen)).toBeUndefined();
  });

  it.each(MEMBERS)('%s reads who guarded the warden, not the points, and nothing of what an unsent creature did for the orc', async (who) => {
    expect(last(who, made.guarded)!.targets[0].reactions).toMatchObject([{ name: REACTION_NAME, by: { tokenId: 'bob' }, damage: 'less' }]);
    expect(last(who, made.taken)).toMatchObject({ stage: 'applied' });
    expect(last(who, made.taken)!.targets[0]).not.toHaveProperty('reactions');
    for (const text of [JSON.stringify(heard[who]), JSON.stringify(await openCombatEvents(campaignId, ROLE[who], ids[who]))]) {
      expect(found(text, HIDDEN_FORMS)).toEqual([]);
      expect(text).not.toMatch(/"instead"|"reduced"|dmWindow/);
    }
  });
});

/**
 * A hit turned on another creature (ReactionHook `elsewhere`) and a save answered at who asked for it (`savePassed` `damage`): by Bob, whose
 * cards may name nobody he is not sent, and by a creature nobody is sent.
 */
describe('a hit turned on another creature and a save answered at its asker, by a player and by a creature nobody is sent', () => {
  const [BOBS, SECRET] = ['Test Cloud Veil', 'Test Unseen Veil'];
  const made: Record<'turned' | 'secret' | 'save' | 'quiet', string> = { turned: '', secret: '', save: '', quiet: '' };
  const cards = (who: Who) => of(who, 'reaction.offer') as ReactionOffer[];
  const cardOf = (who: Who, eventId: string) => cards(who).find((o) => o.eventId === eventId);
  const holder = (name: string, feature: string) => sheet(name, { featuresAndTraits: [{ name: feature, effects: [{ name: feature, source: { kind: 'feature', name: feature }, modifiers: [
    { kind: 'reaction', reaction: { on: 'allyHit', do: 'elsewhere', feet: 60 } },
    { kind: 'reaction', reaction: { on: 'savePassed', do: 'damage', abilities: ['wis'], amount: 7, type: 'force', feet: 60 } },
  ] }] }] });
  let refused: Reply;

  beforeAll(async () => {
    const held = [hiddenSheetId, bobPcId];
    const sheets = await Promise.all(held.map(async (id) => (await prisma.character.findUniqueOrThrow({ where: { id } })).data));
    await prisma.character.update({ where: { id: hiddenSheetId }, data: { data: toJson(holder(HIDDEN_SHEET_NAME, SECRET)) } });
    await prisma.character.update({ where: { id: bobPcId }, data: { data: toJson(holder('Brannoc', BOBS)) } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().map((t) => (t.id === 'orc' ? { ...t, position: { x: 3, y: 2 } } : t.id === 'warden' ? { ...t, position: { x: 4, y: 1 } } : t))), lightingEnabled: false, wallSegments: toJson([]) } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { playersSeeTargetNumbers: false, automation: { effects: 'auto', attackDamage: 'auto' } } });
    const before = getState(campaignId);
    const entry = (tokenId: string, type: 'player' | 'npc') => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative: 5, hp: null, type, disposition: type === 'npc' ? 'hostile' as const : null, characterId: null });
    clearState(campaignId);
    setState(campaignId, { active: true, round: 1, currentTokenId: 'orc', combatants: [entry('orc', 'npc'), entry('pc', 'player'), entry('bob', 'player'), entry(HIDDEN_TOKEN, 'npc')] });
    clearOffers();
    await barrier();
    for (const who of WHO) heard[who] = [];
    const ready = () => getState(campaignId).combatants.forEach((c) => { c.economy = undefined; });
    const settledNow = (id: string) => until(() => ['resolved', 'applied'].includes(last('gm', id)?.stage ?? ''), `the event ${Object.values(made).indexOf(id)}`);
    const answer = async (who: Who, id: string, reactor: string, onto: string) => {
      await until(() => cards(who).some((c) => c.eventId === id && c.reactorTokenId === reactor), `the card of ${reactor}`);
      const card = cards(who).find((c) => c.eventId === id && c.reactorTokenId === reactor)!;
      return ask(who, 'reaction.resolve', { id: card.id, choice: 'use', option: card.options![0].key.replace(/>[^>]+>/, `>${onto}>`) });
    };
    const skipRest = async (id: string) => { for (const c of cards('gm').filter((o) => o.eventId === id)) await ask('gm', 'reaction.resolve', { id: c.id, choice: 'skip' }); };
    const strike = async (who: Who, from: string, to: string) => (await ask(who, 'combat.request', who === 'gm' ? attack(from, to, 40, { secret: false }) : attack(from, to, 100, { weapon: { name: 'Dagger' }, weaponAttack: { range: 5 } }))).eventId!;
    // Brannoc turns the orc's hit on the warden; he may not name the hidden creature.
    made.turned = await strike('gm', 'orc', 'pc');
    refused = await answer('bob', made.turned, 'bob', HIDDEN_TOKEN);
    expect(await answer('bob', made.turned, 'bob', 'warden')).toMatchObject({ ok: true });
    await skipRest(made.turned);
    await settledNow(made.turned);
    ready();
    // Alice's hit on the orc is turned on the warden by the hidden creature.
    made.secret = await strike('alice', 'pc', 'orc');
    await ask('bob', 'reaction.resolve', { id: cardOf('bob', made.secret)?.id ?? '', choice: 'skip' });
    expect(await answer('gm', made.secret, HIDDEN_TOKEN, 'warden')).toMatchObject({ ok: true });
    await skipRest(made.secret);
    await settledNow(made.secret);
    ready();
    // The save Alice's character made: answered by Brannoc at the orc, and one the hidden creature asked for.
    const save = async (from: string) => {
      const { eventId } = await ask('gm', 'combat.request', { kind: 'save', mapId, actorTokenId: from, targetTokenIds: ['pc'], ability: 'wis', dc: 1, secret: false, spell: { name: 'Fear', slotLevel: 3 } });
      await ask('alice', 'combat.save', { eventId, tokenId: 'pc', choice: 'roll' });
      await settledNow(eventId!);
      await barrier();
      return eventId!;
    };
    made.save = await save('orc');
    await until(() => !!cardOf('bob', made.save), 'his card for the save');
    expect(await ask('bob', 'reaction.resolve', { id: cardOf('bob', made.save)!.id, choice: 'use' })).toMatchObject({ ok: true });
    ready();
    made.quiet = await save(HIDDEN_TOKEN);
    await barrier();
    clearOffers();
    clearState(campaignId);
    setState(campaignId, before);
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    for (const [i, id] of held.entries()) await prisma.character.update({ where: { id }, data: { data: toJson(sheets[i]) } });
  });

  it('tells the GM all of it, so the checks below are meaningful', () => {
    expect(last('gm', made.turned)!.targets).toMatchObject([{ creature: { tokenId: 'warden' }, reactions: [{ name: BOBS, by: { tokenId: 'bob' } }] }]);
    expect(last('gm', made.secret)!.targets).toMatchObject([{ creature: { tokenId: 'warden' }, reactions: [{ name: SECRET, by: { tokenId: HIDDEN_TOKEN } }] }]);
  });

  it('offers Bob only creatures he is sent, refuses one named anyway, and no answer at an asker he is not sent', () => {
    expect(cards('bob').length).toBeGreaterThan(0);
    expect(JSON.stringify(cards('bob'))).not.toContain(HIDDEN_TOKEN);
    expect(refused).toMatchObject({ ok: false });
    expect(cardOf('bob', made.quiet)).toBeUndefined();
    for (const who of MEMBERS.filter((w) => w !== 'bob')) expect(cards(who).filter((c) => c.reactorTokenId !== 'pc')).toEqual([]);
  });

  it.each(MEMBERS)('%s reads who turned the hit on the warden, and nothing of the creature that did it unseen', async (who) => {
    expect(last(who, made.turned)!.targets[0].reactions).toMatchObject([{ name: BOBS, by: { tokenId: 'bob' } }]);
    expect(last(who, made.secret)!.targets[0]).not.toHaveProperty('reactions');
    for (const text of [JSON.stringify(heard[who]), JSON.stringify(await openCombatEvents(campaignId, ROLE[who], ids[who]))]) {
      expect(found(text, HIDDEN_FORMS)).toEqual([]);
      expect(text).not.toContain(SECRET);
      expect(text).not.toMatch(/dmWindow/);
    }
  });
});

describe('an attack made on another creature before its roll, and a spell that spares one nobody is sent', () => {
  const [BOBS, SECRET] = ['Test Soft Word', 'Test Unseen Thief'];
  const made: Record<'diverted' | 'spared', string> = { diverted: '', spared: '' };
  const cards = (who: Who) => of(who, 'reaction.offer') as ReactionOffer[];
  const holder = (name: string, feature: string, hooks: object[]) => sheet(name, { featuresAndTraits: [{ name: feature, effects: [{ name: feature, source: { kind: 'feature', name: feature }, modifiers: hooks.map((hook) => ({ kind: 'reaction', reaction: hook })) }] }] });
  let refused: Reply;

  beforeAll(async () => {
    const held = [hiddenSheetId, bobPcId];
    const sheets = await Promise.all(held.map(async (id) => (await prisma.character.findUniqueOrThrow({ where: { id } })).data));
    await prisma.character.update({ where: { id: hiddenSheetId }, data: { data: toJson(holder(HIDDEN_SHEET_NAME, SECRET, [{ on: 'castSpell', do: 'save', ability: 'cha', dc: 'cha', spares: true }])) } });
    await prisma.character.update({ where: { id: bobPcId }, data: { data: toJson(holder('Brannoc', BOBS, [{ on: 'attacked', do: 'divert', to: 'cover' }, { on: 'attacked', do: 'divert', to: 'nearest', ability: 'wis', dc: 'cha' }])) } });
    // The hidden creature is the nearest to the orc and gives Brannoc cover, as the warden does.
    const spots: Record<string, object> = { orc: { position: { x: 5, y: 1 }, statBlock: { ac: 13, savingThrows: { wis: -40, cha: -40 } } }, warden: { position: { x: 3, y: 1 } }, [HIDDEN_TOKEN]: { position: { x: 3, y: 1 }, size: { width: 2, height: 1 }, disposition: 'friendly' } };
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().map((t) => ({ ...t, ...spots[t.id] }))), lightingEnabled: false, wallSegments: toJson([]) } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { playersSeeTargetNumbers: false, automation: { effects: 'auto', attackDamage: 'auto' } } });
    const before = getState(campaignId);
    const entry = (tokenId: string, type: 'player' | 'npc') => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative: 5, hp: null, type, disposition: type === 'npc' ? 'hostile' as const : null, characterId: null });
    clearState(campaignId);
    setState(campaignId, { active: true, round: 1, currentTokenId: 'orc', combatants: [entry('orc', 'npc'), entry('pc', 'player'), entry('bob', 'player'), entry(HIDDEN_TOKEN, 'npc')] });
    clearOffers();
    await barrier();
    for (const who of WHO) heard[who] = [];
    const settledNow = (id: string) => until(() => ['resolved', 'applied'].includes(last('gm', id)?.stage ?? ''), 'the event');
    made.diverted = (await ask('gm', 'combat.request', attack('orc', 'bob', 40, { secret: false }))).eventId!;
    await until(() => cards('bob').length === 1, 'his card');
    const card = cards('bob')[0];
    refused = await ask('bob', 'reaction.resolve', { id: card.id, choice: 'use', option: `${card.options!.find((o) => o.key.includes('>'))?.key.split('>')[0]}>${HIDDEN_TOKEN}` });
    expect(await ask('bob', 'reaction.resolve', { id: card.id, choice: 'use', option: card.options!.find((o) => !o.key.includes('>'))!.key })).toMatchObject({ ok: true });
    await settledNow(made.diverted);
    made.spared = (await ask('gm', 'combat.request', { kind: 'save', mapId, actorTokenId: 'orc', targetTokenIds: ['warden', HIDDEN_TOKEN], ability: 'dex', dc: 30, secret: false, spell: { name: 'Fireball', slotLevel: 3 } })).eventId!;
    await until(() => cards('gm').some((c) => c.eventId === made.spared && c.reactorTokenId === HIDDEN_TOKEN), 'its card');
    expect(await ask('gm', 'reaction.resolve', { id: cards('gm').find((c) => c.eventId === made.spared)!.id, choice: 'use' })).toMatchObject({ ok: true });
    await settledNow(made.spared);
    await barrier();
    clearOffers();
    clearState(campaignId);
    setState(campaignId, before);
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    for (const [i, id] of held.entries()) await prisma.character.update({ where: { id }, data: { data: toJson(sheets[i]) } });
  });

  it('tells the GM all of it, so the checks below are meaningful', () => {
    expect(last('gm', made.diverted)!.targets).toMatchObject([{ creature: { tokenId: 'warden' }, reactions: [{ by: { tokenId: 'bob' } }] }]);
    expect(last('gm', made.spared)).toMatchObject({ targets: [{ creature: { tokenId: 'warden' } }], reactions: [{ name: SECRET, by: { tokenId: HIDDEN_TOKEN } }] });
  });

  it('offers Bob only the creature he is sent, and refuses the other one named anyway', () => {
    expect(cards('bob')[0].options!.map((o) => o.name)).toEqual([expect.stringContaining('onto Warden'), expect.not.stringContaining('onto')]);
    expect(refused).toMatchObject({ ok: false });
    for (const who of MEMBERS.filter((w) => w !== 'bob')) expect(cards(who)).toEqual([]);
  });

  it.each(MEMBERS)('%s is told nothing of the nearer creature nor of the one the spell spared', async (who) => {
    expect(last(who, made.diverted)!.targets).toMatchObject([{ creature: { tokenId: 'warden' }, reactions: [{ by: { tokenId: 'bob' } }] }]);
    expect(last(who, made.spared)).not.toHaveProperty('reactions');
    for (const text of [JSON.stringify(heard[who]), JSON.stringify(await openCombatEvents(campaignId, ROLE[who], ids[who]))]) {
      expect(found(text, HIDDEN_FORMS)).toEqual([]);
      expect(text).not.toContain(SECRET);
      expect(text).not.toMatch(/redirected/);
    }
  });
});

/** A failed save answered by a creature near it (combatEvents.ts openSavedWindow): the warden's, whose roll is the GMs' alone, and Alice's. */
describe('a failed save changed by Bob and by a creature nobody is sent', () => {
  const [BOBS, SECRET] = ['Test Lucky Word', 'Test Veiled Luck'];
  const cards = (who: Who) => of(who, 'reaction.offer') as ReactionOffer[];
  const holder = (name: string, feature: string) => sheet(name, { featuresAndTraits: [{ name: feature, effects: [{ name: feature, source: { kind: 'feature', name: feature }, modifiers: [{ kind: 'reaction', reaction: { on: 'allySaveFailed', do: 'plus', amount: 1 } }] }] }] });
  const made: string[] = [];

  beforeAll(async () => {
    const held = [hiddenSheetId, bobPcId];
    const sheets = await Promise.all(held.map(async (id) => (await prisma.character.findUniqueOrThrow({ where: { id } })).data));
    await prisma.character.update({ where: { id: hiddenSheetId }, data: { data: toJson(holder(HIDDEN_SHEET_NAME, SECRET)) } });
    await prisma.character.update({ where: { id: bobPcId }, data: { data: toJson(holder('Brannoc', BOBS)) } });
    const spots: Record<string, object> = { warden: { position: { x: 3, y: 1 }, disposition: 'friendly' }, [HIDDEN_TOKEN]: { position: { x: 4, y: 1 }, disposition: 'friendly' } };
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().map((t) => ({ ...t, ...spots[t.id] }))), lightingEnabled: false, wallSegments: toJson([]) } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { playersSeeTargetNumbers: false, automation: { effects: 'auto', attackDamage: 'auto' } } });
    const before = getState(campaignId);
    const entry = (tokenId: string, type: 'player' | 'npc') => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative: 5, hp: null, type, disposition: type === 'npc' ? 'hostile' as const : null, characterId: null });
    clearOffers();
    await barrier();
    for (const who of WHO) heard[who] = [];
    for (const target of ['warden', 'pc']) {
      clearState(campaignId);
      setState(campaignId, { active: true, round: 1, currentTokenId: 'orc', combatants: [entry('orc', 'npc'), entry(HIDDEN_TOKEN, 'npc'), entry('warden', 'npc'), entry('pc', 'player'), entry('bob', 'player')] });
      const id = (await ask('gm', 'combat.request', { kind: 'save', mapId, actorTokenId: 'orc', targetTokenIds: [target], ability: 'dex', dc: 40, secret: false, spell: { name: 'Fireball', slotLevel: 3 } })).eventId!;
      made.push(id);
      if (target === 'pc') await ask('alice', 'combat.save', { eventId: id, tokenId: 'pc', choice: 'roll' });
      await until(() => cards('gm').some((c) => c.eventId === id && c.reactorTokenId === HIDDEN_TOKEN), 'its card');
      await barrier();
      expect(await ask('gm', 'reaction.resolve', { id: cards('gm').find((c) => c.eventId === id && c.reactorTokenId === HIDDEN_TOKEN)!.id, choice: 'use' })).toMatchObject({ ok: true });
      for (const c of cards('bob').filter((o) => o.eventId === id)) await ask('bob', 'reaction.resolve', { id: c.id, choice: 'skip' });
      await until(() => ['resolved', 'applied'].includes(last('gm', id)?.stage ?? ''), 'the event');
    }
    await barrier();
    clearOffers();
    clearState(campaignId);
    setState(campaignId, before);
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    for (const [i, id] of held.entries()) await prisma.character.update({ where: { id }, data: { data: toJson(sheets[i]) } });
  });

  it("offers Bob a save whose roll he is sent, and not the warden's", () => {
    expect(last('gm', made[0])!.targets[0].reactions).toMatchObject([{ name: SECRET, by: { tokenId: HIDDEN_TOKEN } }]);
    expect(cards('bob').map((c) => [c.eventId, c.text])).toEqual([[made[1], expect.stringMatching(/^The save of .* near you failed\.$/)]]);
    for (const who of MEMBERS.filter((w) => w !== 'bob')) expect(cards(who)).toEqual([]);
  });

  it.each(MEMBERS)('%s is told nothing of the creature that added to both', async (who) => {
    for (const id of made) expect(last(who, id)!.targets[0]).not.toHaveProperty('reactions');
    for (const text of [JSON.stringify(heard[who]), JSON.stringify(await openCombatEvents(campaignId, ROLE[who], ids[who]))]) {
      expect(found(text, HIDDEN_FORMS)).toEqual([]);
      expect(text).not.toContain(SECRET);
    }
  });
});

/**
 * A d20 rolled or typed again by a reaction (combatEvents.ts oneMoreD20, logTypedAgain): who reads it, and whose feature it names. Brannoc
 * answers a save only his player and the GM read and a hit not everyone is sent, a creature nobody is sent answers a save that everybody reads.
 */
describe('a d20 rolled or typed again goes where the first one went', () => {
  const [BOBS, SECRET, WARDENS] = ['Test Second Throw', 'Test Veiled Throw', 'Test Third Throw'];
  const cards = (who: Who) => of(who, 'reaction.offer') as ReactionOffer[];
  const holder = (name: string, feature: string, more: object[] = []) => sheet(name, { featuresAndTraits: [{ name: feature, effects: [{ name: feature, source: { kind: 'feature', name: feature }, modifiers: [{ on: 'allySaveFailed', do: 'reroll' }, ...more].map((hook) => ({ kind: 'reaction', reaction: hook })) }] }] });
  const made: Record<string, { event: string; roll: string }> = {};
  const lostSight: typeof made = {};
  type Roll = { id: string; purpose: string | null; label: string | null };
  const live: Record<Who, Roll[]> = { gm: [], alice: [], bob: [], carl: [], spec: [] };
  const held = () => [hiddenSheetId, bobPcId, npcId];
  const entry = (tokenId: string, type: 'player' | 'npc') => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative: 5, hp: null, type, disposition: type === 'npc' ? 'hostile' as const : null, characterId: null });
  const firstRoll = (who: Who, id: string) => { const event = last(who, id); return event?.roll ?? event?.targets[0].roll; };
  const secondRoll = (id: string) => last('gm', id)!.targets[0].reactions![0].rollId!;

  beforeAll(async () => {
    const sheets = await Promise.all(held().map(async (id) => (await prisma.character.findUniqueOrThrow({ where: { id } })).data));
    await prisma.character.update({ where: { id: hiddenSheetId }, data: { data: toJson(holder(HIDDEN_SHEET_NAME, SECRET)) } });
    await prisma.character.update({ where: { id: bobPcId }, data: { data: toJson(holder('Brannoc', BOBS, [{ on: 'hit', do: 'reroll' }])) } });
    // Its save fails whatever the die shows: with the block's own bonus a natural 17 makes the DC, and nobody is asked.
    const dog = { ...base, id: 'dog', name: 'Hound', position: { x: 3, y: 1 }, controlledBy: ids.bob, type: 'npc', disposition: 'friendly', hp: null, statBlock: { ...block, savingThrows: { dex: 0 } } };
    const place = (spots: Record<string, object>, map: object = {}) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([...tokens(), dog].map((t) => ({ ...t, ...spots[t.id] }))), lightingEnabled: false, wallSegments: toJson([]), ...map } });
    await place({ [HIDDEN_TOKEN]: { position: { x: 4, y: 1 }, disposition: 'friendly' } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { playersSeeTargetNumbers: false, automation: { effects: 'auto', attackDamage: 'suggest' } } });
    const before = getState(campaignId);
    const ready = () => {
      clearState(campaignId);
      setState(campaignId, { active: true, round: 1, currentTokenId: 'orc', combatants: [entry('orc', 'npc'), entry(HIDDEN_TOKEN, 'npc'), entry('dog', 'npc'), entry('warden', 'npc'), entry('bob', 'player')] });
    };
    clearOffers();
    await barrier();
    for (const who of WHO) heard[who] = [];
    const answer = async (who: Who, event: string, reactor: string, typed: boolean) => {
      await until(() => cards('gm').concat(cards(who)).some((c) => c.eventId === event && c.reactorTokenId === reactor), `the card of ${reactor}`);
      const card = cards('gm').concat(cards(who)).find((c) => c.eventId === event && c.reactorTokenId === reactor)!;
      expect(await ask(who, 'reaction.resolve', { id: card.id, choice: 'use', ...(typed && { typed: { total: 15 } }) })).toMatchObject({ ok: true });
      await barrier();
      for (const c of cards('gm').filter((o) => o.eventId === event && o.id !== card.id)) await ask('gm', 'reaction.resolve', { id: c.id, choice: 'skip' });
      await until(() => ['resolved', 'applied'].includes(last('gm', event)?.stage ?? '') && !!last('gm', event)!.targets[0].reactions?.[0]?.rollId, 'the event');
    };
    // Always an 11: the Hound's bonus makes the save with a 17, and a 1 would miss.
    const dice = jest.spyOn(Math, 'random').mockReturnValue(0.5);
    try {
      for (const [saver, who, reactor] of [['dog', 'bob', 'bob'], ['bob', 'gm', HIDDEN_TOKEN]] as const) {
        for (const choice of ['roll', 'typed'] as const) {
          ready();
          const event = (await ask('gm', 'combat.request', { kind: 'save', mapId, actorTokenId: 'orc', targetTokenIds: [saver], ability: 'dex', dc: 40, secret: false, spell: { name: 'Fireball', slotLevel: 3 } })).eventId!;
          expect(await ask('bob', 'combat.save', { eventId: event, tokenId: saver, choice, ...(choice === 'typed' && { total: 3 }) })).toMatchObject({ ok: true });
          await answer(who, event, reactor, choice === 'typed');
          made[`${saver} ${choice}`] = { event, roll: secondRoll(event) };
        }
      }
      // With dynamic lighting Carl and the spectator, who have no creature there, see nothing of the attack on Brannoc.
      await place({ bob: { position: { x: 8, y: 1 } }, orc: { position: { x: 9, y: 1 } } }, { lightingEnabled: true });
      ready();
      const event = (await ask('gm', 'combat.request', attack('orc', 'bob', 40, { secret: false, roll: { expression: '1d20+30' } }))).eventId!;
      await answer('bob', event, 'bob', false);
      made.hit = { event, roll: secondRoll(event) };
      // A creature no player controls, in sight of everybody, as the first roll is.
      await prisma.character.update({ where: { id: npcId }, data: { data: toJson(holder(NPC_NAME, WARDENS, [{ on: 'hit', do: 'reroll' }])) } });
      await place({});
      ready();
      const warden = (await ask('gm', 'combat.request', attack('orc', 'warden', 40, { secret: false, roll: { expression: '1d20+30' } }))).eventId!;
      dice.mockReturnValue(0.9);
      await answer('gm', warden, 'warden', false);
      made.warden = { event: warden, roll: secondRoll(warden) };
      // Everybody reads the first roll; before the second Carl and the spectator lose sight. The same number the second time, then another.
      for (const second of [0.5, 0.9]) {
        for (const kind of ['hit', 'save'] as const) {
          const spots = { bob: { position: { x: 8, y: 1 } }, orc: { position: { x: 9, y: 1 } }, [HIDDEN_TOKEN]: { position: { x: 7, y: 1 }, disposition: 'friendly' } };
          await place(spots);
          ready();
          dice.mockReturnValue(0.5);
          const lost = (await ask('gm', 'combat.request', kind === 'hit' ? attack('orc', 'bob', 40, { secret: false, roll: { expression: '1d20+30' } })
            : { kind: 'save', mapId, actorTokenId: 'orc', targetTokenIds: ['bob'], ability: 'dex', dc: 40, secret: false, spell: { name: 'Fireball', slotLevel: 3 } })).eventId!;
          if (kind === 'save') expect(await ask('bob', 'combat.save', { eventId: lost, tokenId: 'bob', choice: 'roll' })).toMatchObject({ ok: true });
          const reactor = kind === 'hit' ? 'bob' : HIDDEN_TOKEN;
          await until(() => cards('gm').some((c) => c.eventId === lost && c.reactorTokenId === reactor), 'the card before the dark');
          await barrier();
          await place(spots, { lightingEnabled: true });
          dice.mockReturnValue(second);
          await answer(kind === 'hit' ? 'bob' : 'gm', lost, reactor, false);
          lostSight[`${kind} ${second}`] = { event: lost, roll: secondRoll(lost) };
        }
      }
      // A typed 12 that a flat +2 makes 14, and in the dark a second one, typed as 14.
      await prisma.character.update({ where: { id: npcId }, data: { data: toJson(sheet(NPC_NAME, { featuresAndTraits: [{ name: WARDENS, effects: [{ name: WARDENS, source: { kind: 'feature', name: WARDENS }, modifiers: [{ kind: 'reaction', reaction: { on: 'allySaveFailed', do: 'plus', amount: 2 } }] }] }] })) } });
      const near = { [HIDDEN_TOKEN]: { position: { x: 4, y: 1 }, disposition: 'friendly' }, warden: { position: { x: 3, y: 2 }, disposition: 'friendly' } };
      await place(near);
      ready();
      const typed = (await ask('gm', 'combat.request', { kind: 'save', mapId, actorTokenId: 'orc', targetTokenIds: ['bob'], ability: 'dex', dc: 40, secret: false, spell: { name: 'Fireball', slotLevel: 3 } })).eventId!;
      expect(await ask('bob', 'combat.save', { eventId: typed, tokenId: 'bob', choice: 'typed', total: 12 })).toMatchObject({ ok: true });
      const cardOf = (reactor: string) => cards('gm').find((c) => c.eventId === typed && c.reactorTokenId === reactor);
      await until(() => !!cardOf('warden') && !!cardOf(HIDDEN_TOKEN), 'both cards of the typed save');
      expect(await ask('gm', 'reaction.resolve', { id: cardOf('warden')!.id, choice: 'use' })).toMatchObject({ ok: true });
      await until(() => last('carl', typed)?.targets[0].roll?.total === 14, 'the bonus in the copy of Carl');
      await place(near, { lightingEnabled: true });
      expect(await ask('gm', 'reaction.resolve', { id: cardOf(HIDDEN_TOKEN)!.id, choice: 'use', typed: { total: 14 } })).toMatchObject({ ok: true });
      await until(() => ['resolved', 'applied'].includes(last('gm', typed)?.stage ?? ''), 'the typed save');
      lostSight['typed 14'] = { event: typed, roll: last('gm', typed)!.targets[0].reactions!.flatMap((r) => r.rollId ?? []).at(-1)! };
    } finally {
      dice.mockRestore();
    }
    await barrier();
    for (const who of WHO) live[who] = of(who, 'dice.rolled').concat(of(who, 'dice.rolled.secret')) as Roll[];
    clearOffers();
    clearState(campaignId);
    setState(campaignId, before);
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    for (const [i, id] of held().entries()) await prisma.character.update({ where: { id }, data: { data: toJson(sheets[i]) } });
  });

  const history = async (who: Who) => {
    const agent = request.agent(app);
    await agent.post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD }).expect(200);
    return ((await agent.get(`/api/campaigns/${campaignId}/dice-rolls?limit=100`).expect(200)).body as { rolls: Roll[] }).rolls;
  };

  it('reaches the GM and Bob each time, so its absence below is meaningful', async () => {
    for (const who of ['gm', 'bob'] as const) {
      for (const rolls of [live[who], await history(who)]) expect(Object.values(made).map((m) => rolls.some((r) => r.id === m.roll))).toEqual(Object.values(made).map(() => true));
    }
    for (const key of ['dog roll', 'dog typed', 'hit']) expect({ key, first: firstRoll('carl', made[key].event) }).toEqual({ key, first: undefined });
    expect(live.bob.find((r) => r.id === made['dog typed'].roll)).toMatchObject({ purpose: `${BOBS} (typed)` });
  });

  it.each(MEMBERS)('%s reads the second roll only where they read the first, live and in the history', async (who) => {
    for (const rolls of [live[who], await history(who)]) {
      for (const [key, { event, roll }] of Object.entries(made)) expect({ key, read: rolls.some((r) => r.id === roll) }).toEqual({ key, read: !!firstRoll(who, event) });
    }
  });

  it.each(MEMBERS)('%s is told of no feature of a creature they are not sent', async (who) => {
    expect(live[who].find((r) => r.id === made['bob typed'].roll)).toMatchObject({ purpose: 'Save (typed)' });
    for (const text of [JSON.stringify(heard[who]), JSON.stringify(await history(who)), JSON.stringify(await openCombatEvents(campaignId, ROLE[who], ids[who]))]) {
      expect(text).not.toContain(SECRET);
      expect(found(text, HIDDEN_FORMS)).toEqual([]);
    }
  });

  it('a creature no player controls: the second roll is as open as the first', () => {
    for (const who of WHO) expect({ who, read: live[who].some((r) => r.id === made.warden.roll) }).toEqual({ who, read: true });
  });

  it('one who read the second roll finds it afterwards, also where they were sent nothing of the event since', async () => {
    const { event, roll } = made.warden;
    const copies = async () => (await prisma.combatEvent.findUniqueOrThrow({ where: { id: event }, select: { told: true } })).told as unknown as Record<string, CombatEventSent>;
    const before = await copies();
    // Another number than the first, in a copy from while the event still waited for somebody else.
    await prisma.combatEvent.update({ where: { id: event }, data: { told: toJson({ ...before, [ids.carl]: { ...before[ids.carl], stage: 'awaitingReaction' } }) } });
    expect((await history('carl')).some((r) => r.id === roll)).toBe(true);
    await prisma.combatEvent.update({ where: { id: event }, data: { told: toJson(before) } });
  });

  it.each(MEMBERS)('%s reads the second roll afterwards only where the copy they were last sent has it', async (who) => {
    const [read, log, from] = [await history(who), await campaignLogPage(campaignId, { userId: ids[who], role: ROLE[who], joinedAt: null } as never, 100, null), new Date(Date.now() - 3600_000)];
    const summary = await visibleLog(campaignId, ids[who], false, from, new Date());
    for (const [key, { event, roll }] of Object.entries(lostSight)) {
      const saw = who !== 'carl' && who !== 'spec';
      expect({ key, first: !!firstRoll(who, event) }).toEqual({ key, first: true });
      expect({ key, live: live[who].some((r) => r.id === roll), past: read.some((r) => r.id === roll), log: JSON.stringify(log).includes(roll) }).toEqual({ key, live: saw, past: saw, log: saw });
    }
    if (who === 'carl' || who === 'spec') expect(summary).not.toContain(BOBS);
  });
});

/**
 * A reaction to a turn or a move (combatEvents.ts offerAtMoment): the orc's turn passes near Brannoc and a creature nobody is sent, which then
 * has its own turn near him and moves about.
 */
describe('a reaction to a turn and a move, by a creature nobody is sent and to one', () => {
  const [BOBS, SECRET] = ['Test Watchful Eye', 'Test Veiled Haze'];
  const cards = (who: Who) => of(who, 'reaction.offer') as ReactionOffer[];
  const holder = (name: string, feature: string) => sheet(name, { featuresAndTraits: [{ name: feature, effects: [{ name: feature, source: { kind: 'feature', name: feature }, modifiers: ['turnStart', 'turnEnd', 'comesNear'].map((on) => ({ kind: 'reaction', reaction: { on, do: 'save', ability: 'con', dc: 'cha', dice: { count: 1, sides: 4 }, type: 'necrotic', feet: 30 } })) }] }] });
  let eventId = '';

  beforeAll(async () => {
    const held = [hiddenSheetId, bobPcId];
    const sheets = await Promise.all(held.map(async (id) => (await prisma.character.findUniqueOrThrow({ where: { id } })).data));
    await prisma.character.update({ where: { id: hiddenSheetId }, data: { data: toJson(holder(HIDDEN_SHEET_NAME, SECRET)) } });
    await prisma.character.update({ where: { id: bobPcId }, data: { data: toJson(holder('Brannoc', BOBS)) } });
    const spots: Record<string, object> = { orc: { position: { x: 5, y: 1 }, statBlock: { ac: 13, savingThrows: { con: -40 } } }, [HIDDEN_TOKEN]: { position: { x: 4, y: 1 } } };
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().map((t) => ({ ...t, ...spots[t.id] }))), lightingEnabled: false, wallSegments: toJson([]) } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { playersSeeTargetNumbers: false, automation: { effects: 'auto', attackDamage: 'auto' } } });
    const before = getState(campaignId);
    const entry = (tokenId: string, type: 'player' | 'npc') => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative: 5, hp: null, type, disposition: type === 'npc' ? 'hostile' as const : null, characterId: null });
    clearState(campaignId);
    setState(campaignId, { active: true, round: 1, currentTokenId: 'orc', combatants: [entry('orc', 'npc'), entry(HIDDEN_TOKEN, 'npc'), entry('pc', 'player'), entry('bob', 'player')] });
    clearOffers();
    await barrier();
    for (const who of WHO) heard[who] = [];
    // The orc's end is Brannoc's to answer, the hidden creature's start and end are nobody's.
    expect(await ask('gm', 'initiative.next', { skipCards: true })).toMatchObject({ ok: true });
    await until(() => cards('gm').length > 0, "the orc's end");
    await barrier();
    sockets.gm.emit('token.move.end', { tokenId: HIDDEN_TOKEN, mapId, x: 12, y: 9 });
    await barrier();
    sockets.gm.emit('token.move.end', { tokenId: HIDDEN_TOKEN, mapId, x: 4, y: 1 });
    await barrier();
    // Alice's character starts its turn near the hidden creature, which answers that.
    expect(await ask('gm', 'initiative.next', { skipCards: true })).toMatchObject({ ok: true });
    await until(() => cards('gm').some((c) => c.reactorTokenId === HIDDEN_TOKEN && c.triggerTokenId === 'pc'), 'its card');
    expect(await ask('gm', 'reaction.resolve', { id: cards('gm').find((c) => c.reactorTokenId === HIDDEN_TOKEN && c.triggerTokenId === 'pc')!.id, choice: 'use' })).toMatchObject({ ok: true });
    const ofHaze = () => (of('gm', 'combat.event') as CombatEventSent[]).find((e) => e.feature?.name === SECRET);
    await until(() => !!ofHaze(), 'the save');
    eventId = ofHaze()!.id;
    await ask('alice', 'combat.save', { eventId, tokenId: 'pc', choice: 'roll' });
    await until(() => ['resolved', 'applied'].includes(last('gm', eventId)?.stage ?? ''), 'the event');
    await barrier();
    clearOffers();
    clearState(campaignId);
    setState(campaignId, before);
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    for (const [i, id] of held.entries()) await prisma.character.update({ where: { id }, data: { data: toJson(sheets[i]) } });
  });

  it("offers Bob's player the orc's end alone, and nothing of the creature he is not sent", () => {
    expect(cards('gm').some((c) => c.reactorTokenId === HIDDEN_TOKEN)).toBe(true);
    expect(cards('bob').map((c) => c.text)).toEqual(['Orc ends its turn near you.']);
    expect(cards('gm').filter((c) => c.triggerTokenId === HIDDEN_TOKEN)).toEqual([]);
    for (const who of MEMBERS.filter((w) => w !== 'bob')) expect(cards(who)).toEqual([]);
  });

  it.each(MEMBERS)('%s is told nothing of who asked Alice for the save', async (who) => {
    for (const text of [JSON.stringify(heard[who]), JSON.stringify(await openCombatEvents(campaignId, ROLE[who], ids[who]))]) {
      expect(found(text, HIDDEN_FORMS)).toEqual([]);
      expect(text).not.toContain(SECRET);
    }
  });
});

/**
 * Reactions to what is over (combatEvents.ts offerAfterRoll): Alice's character makes a save against being frightened and is hit by the orc,
 * with Brannoc and a creature nobody is sent near, who each have a reaction to it.
 */
describe('a reaction to a save made and to a hit on a foe, by a player and by a creature nobody is sent', () => {
  const [BOBS, SECRET] = ['Test Stout Word', 'Test Veiled Word'];
  const made: Record<'save' | 'struck', string> = { save: '', struck: '' };
  let asked: string[] = [];
  let answer: Reply;
  const cards = (who: Who) => of(who, 'reaction.offer') as ReactionOffer[];
  const holder = (name: string, feature: string) => sheet(name, { featuresAndTraits: [{ name: feature, effects: [{ name: feature, source: { kind: 'feature', name: feature }, modifiers: [
    { kind: 'reaction', reaction: { on: 'savePassed', do: 'save', ability: 'wis', dc: 'cha', gives: ['charmed'], feet: 120 } },
    { kind: 'reaction', reaction: { on: 'foeHit', do: 'attack', feet: 120 } },
  ] }] }] });

  beforeAll(async () => {
    const held = [hiddenSheetId, bobPcId];
    const sheets = await Promise.all(held.map(async (id) => (await prisma.character.findUniqueOrThrow({ where: { id } })).data));
    await prisma.character.update({ where: { id: hiddenSheetId }, data: { data: toJson(holder(HIDDEN_SHEET_NAME, SECRET)) } });
    await prisma.character.update({ where: { id: bobPcId }, data: { data: toJson(holder('Brannoc', BOBS)) } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()), lightingEnabled: false, wallSegments: toJson([]) } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { playersSeeTargetNumbers: false, automation: { effects: 'auto', attackDamage: 'auto' } } });
    const before = getState(campaignId);
    const entry = (tokenId: string, type: 'player' | 'npc') => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative: 5, hp: null, type, disposition: type === 'npc' ? 'hostile' as const : null, characterId: null });
    clearState(campaignId);
    setState(campaignId, { active: true, round: 1, currentTokenId: 'orc', combatants: [entry('orc', 'npc'), entry('pc', 'player'), entry('bob', 'player'), entry(HIDDEN_TOKEN, 'npc')] });
    clearOffers();
    await barrier();
    for (const who of WHO) heard[who] = [];
    made.save = (await ask('gm', 'combat.request', { kind: 'save', mapId, actorTokenId: 'orc', targetTokenIds: ['pc'], ability: 'wis', dc: 1, spell: { name: 'Fear', slotLevel: 3 } }) as Reply & { eventId: string }).eventId;
    await ask('alice', 'combat.save', { eventId: made.save, tokenId: 'pc', choice: 'roll' });
    await until(() => cards('gm').length === 2, 'both cards');
    const card = cards('bob')[0];
    asked = card.options!.map((o) => o.key);
    answer = await ask('bob', 'reaction.resolve', { id: card.id, choice: 'use', option: asked[0].replace(/[^>]+$/, HIDDEN_TOKEN) });
    const secret = cards('gm').find((c) => c.reactorTokenId === HIDDEN_TOKEN)!;
    expect(await ask('gm', 'reaction.resolve', { id: secret.id, choice: 'use', option: secret.options!.find((o) => o.key.endsWith('>bob'))!.key })).toMatchObject({ ok: true });
    getState(campaignId).combatants.forEach((c) => { c.economy = undefined; });
    made.struck = (await ask('gm', 'combat.request', attack('orc', 'pc', 40, { secret: false }))).eventId!;
    // Her own Shield is asked first.
    await until(() => cards('alice').some((c) => c.eventId === made.struck), 'her card');
    await ask('alice', 'reaction.resolve', { id: cards('alice').find((c) => c.eventId === made.struck)!.id, choice: 'skip' });
    await until(() => cards('gm').some((c) => c.eventId === made.struck && c.reactorTokenId === HIDDEN_TOKEN), 'the card for the hit');
    await barrier();
    clearOffers();
    clearState(campaignId);
    setState(campaignId, before);
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    for (const [i, id] of held.entries()) await prisma.character.update({ where: { id }, data: { data: toJson(sheets[i]) } });
  });

  it('sends each card to its holder\'s player and the GM alone', () => {
    expect(cards('gm').map((c) => [c.eventId, c.reactorTokenId])).toEqual(expect.arrayContaining([[made.save, 'bob'], [made.save, HIDDEN_TOKEN], [made.struck, HIDDEN_TOKEN]]));
    for (const who of MEMBERS) expect(cards(who).map((c) => c.eventId)).toEqual(who === 'bob' ? [made.save] : who === 'alice' ? [made.struck] : []);
  });

  it('names no creature its player is not sent, and answers one named anyway as one out of reach', () => {
    expect(asked.length).toBeGreaterThan(0);
    expect(asked.join()).not.toContain(HIDDEN_TOKEN);
    expect(answer).toMatchObject({ ok: false });
  });

  it.each(MEMBERS)('%s reads nothing of the creature that turned the save on another, nor of its feature', async (who) => {
    for (const text of [JSON.stringify(heard[who]), JSON.stringify(await openCombatEvents(campaignId, ROLE[who], ids[who]))]) {
      expect(found(text, HIDDEN_FORMS)).toEqual([]);
      expect(text).not.toContain(SECRET);
    }
  });
});

/**
 * The attack that goes on from a reaction (model.ts `afterMiss`): Brannoc, then a creature nobody is sent, makes an attack of the orc's miss
 * Alice's character.
 */
describe('a reaction that makes an attack miss and goes on to one, by a player and by a creature nobody is sent', () => {
  const [BOBS, SECRET] = ['Test Stout Guard', 'Test Veiled Guard'];
  const made: string[] = [];
  const cards = (who: Who) => of(who, 'reaction.offer') as ReactionOffer[];
  const holder = (name: string, feature: string) => sheet(name, { featuresAndTraits: [{ name: feature, effects: [{ name: feature, source: { kind: 'feature', name: feature }, modifiers: [
    { kind: 'reaction', reaction: { on: 'allyHit', do: 'ac', amount: 10, feet: 120 } },
    { kind: 'reaction', reaction: { on: 'attackOver', do: 'attack', afterMiss: feature } },
  ] }] }] });

  beforeAll(async () => {
    const held = [hiddenSheetId, bobPcId];
    const sheets = await Promise.all(held.map(async (id) => (await prisma.character.findUniqueOrThrow({ where: { id } })).data));
    await prisma.character.update({ where: { id: hiddenSheetId }, data: { data: toJson(holder(HIDDEN_SHEET_NAME, SECRET)) } });
    await prisma.character.update({ where: { id: bobPcId }, data: { data: toJson(holder('Brannoc', BOBS)) } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { playersSeeTargetNumbers: false, automation: { effects: 'auto', attackDamage: 'auto' } } });
    const before = getState(campaignId);
    const entry = (tokenId: string, type: 'player' | 'npc') => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative: 5, hp: null, type, disposition: type === 'npc' ? 'hostile' as const : null, characterId: null });
    /** The orc's attack on Alice's character, with `reactor` the only other creature in the fight: its card answered, and the one that follows. */
    const round = async (reactor: string, by: Who) => {
      await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().map((t) => (t.id === HIDDEN_TOKEN && reactor === t.id ? { ...t, disposition: 'friendly' } : t))), lightingEnabled: false, wallSegments: toJson([]) } });
      clearState(campaignId);
      setState(campaignId, { active: true, round: 1, currentTokenId: 'orc', combatants: [entry('orc', 'npc'), { ...entry('pc', 'player'), economy: { action: false, bonus: false, reaction: true, movementFt: 0 } }, { ...entry(reactor, reactor === 'bob' ? 'player' : 'npc'), ...(reactor !== 'bob' && { disposition: 'friendly' as const }) }] });
      const { eventId } = await ask('gm', 'combat.request', attack('orc', 'pc', 20, { secret: false }));
      made.push(eventId!);
      const mine = () => cards('gm').filter((c) => c.eventId === eventId && c.reactorTokenId === reactor);
      await until(() => mine().length === 1, `the card of ${reactor}`);
      expect(await ask(by, 'reaction.resolve', { id: mine()[0].id, choice: 'use' })).toMatchObject({ ok: true });
      await until(() => mine().length === 2, 'the card for the strike');
      await barrier();
      clearOffers();
    };
    clearOffers();
    await barrier();
    for (const who of WHO) heard[who] = [];
    await round('bob', 'bob');
    await round(HIDDEN_TOKEN, 'gm');
    clearState(campaignId);
    setState(campaignId, before);
    for (const [i, id] of held.entries()) await prisma.character.update({ where: { id }, data: { data: toJson(sheets[i]) } });
  });

  it('asks each holder\'s player and the GM alone', () => {
    expect(cards('gm').map((c) => [c.eventId, c.reactorTokenId])).toEqual([[made[0], 'bob'], [made[0], 'bob'], [made[1], HIDDEN_TOKEN], [made[1], HIDDEN_TOKEN]]);
    for (const who of MEMBERS) expect(cards(who).map((c) => c.eventId)).toEqual(who === 'bob' ? [made[0], made[0]] : []);
  });

  it.each(MEMBERS)('%s reads nothing of the creature that nobody is sent, nor of its feature', async (who) => {
    for (const text of [JSON.stringify(heard[who]), JSON.stringify(await openCombatEvents(campaignId, ROLE[who], ids[who]))]) {
      expect(found(text, HIDDEN_FORMS)).toEqual([]);
      expect(text).not.toContain(SECRET);
    }
  });
});

/** The attack before a save (`saveAsked`): its card, and the DM's note on the save (`counter`) that a hit makes it. */
describe('an attack before the save a foe asks for, by a foe its player is sent and by one nobody is', () => {
  const FEATURE = 'Test Counter Vow';
  const made: string[] = [];
  const cards = (who: Who) => of(who, 'reaction.offer') as ReactionOffer[];

  beforeAll(async () => {
    const held = (await prisma.character.findUniqueOrThrow({ where: { id: bobPcId } })).data;
    await prisma.character.update({ where: { id: bobPcId }, data: { data: toJson(sheet('Brannoc', { featuresAndTraits: [{ name: FEATURE, effects: [{ name: FEATURE, source: { kind: 'feature', name: FEATURE }, modifiers: [{ kind: 'reaction', reaction: { on: 'saveAsked', do: 'attack' } }] }] }] })) } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { playersSeeTargetNumbers: false, automation: { effects: 'auto', attackDamage: 'auto' } } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()), lightingEnabled: false, wallSegments: toJson([]) } });
    const before = getState(campaignId);
    const entry = (tokenId: string, type: 'player' | 'npc') => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative: 5, hp: null, type, disposition: type === 'npc' ? 'hostile' as const : null, characterId: null });
    clearState(campaignId);
    setState(campaignId, { active: true, round: 1, currentTokenId: 'orc', combatants: [entry('orc', 'npc'), entry(HIDDEN_TOKEN, 'npc'), entry('pc', 'player'), entry('bob', 'player')] });
    clearOffers();
    await barrier();
    for (const who of WHO) heard[who] = [];
    for (const actorTokenId of [HIDDEN_TOKEN, 'orc']) {
      const { eventId } = await ask('gm', 'combat.request', { kind: 'save', mapId, actorTokenId, targetTokenIds: ['pc', 'bob'], ability: 'wis', dc: 15, damage: { expression: '4', parts: [{ expression: '4', type: 'psychic' }] } });
      made.push(eventId!);
      await barrier();
    }
    await until(() => cards('gm').length > 0, 'the card');
    expect(await ask('bob', 'reaction.resolve', { id: cards('gm')[0].id, choice: 'use' })).toMatchObject({ ok: true });
    await ask('alice', 'combat.save', { eventId: made[1], tokenId: 'pc', choice: 'roll' });
    await ask('gm', 'combat.request', attack('bob', 'orc', 90, { secret: false }));
    const saver = () => (of('gm', 'combat.event') as CombatEvent[]).filter((e) => e.id === made[1]).at(-1)?.targets.find((t) => 'tokenId' in t.creature && t.creature.tokenId === 'bob');
    await until(() => saver()?.outcome === 'success', 'the save the hit makes');
    await barrier();
    clearOffers();
    clearState(campaignId);
    setState(campaignId, before);
    await prisma.character.update({ where: { id: bobPcId }, data: { data: toJson(held) } });
  });

  it('is offered to its holder\'s player and the GM alone, and only against the one they are sent', () => {
    expect(cards('gm').map((c) => [c.eventId, c.reactorTokenId])).toEqual([[made[1], 'bob']]);
    for (const who of MEMBERS) expect(cards(who).map((c) => c.eventId)).toEqual(who === 'bob' ? [made[1]] : []);
  });

  it.each(MEMBERS)('%s reads nothing of the creature that nobody is sent, nor of what the save waits for', async (who) => {
    for (const text of [JSON.stringify(heard[who]), JSON.stringify(await openCombatEvents(campaignId, ROLE[who], ids[who]))]) {
      expect(found(text, HIDDEN_FORMS)).toEqual([]);
      expect(text).not.toContain('"counter"');
    }
  });
});

/**
 * What a feature adds to another creature's attack (services/lateHelp.ts; DieAction `whose`, `flat`, `feet`): the warden, an NPC sheet the players
 * read nothing of, and a creature they are not sent each help the orc, which attacks Alice's character.
 */
describe('a feature that helps another creature\'s attack, of an NPC and of a creature nobody is sent', () => {
  const HELP = 'Test Battle Word';
  const FORMS: Forms = { ...HIDDEN_FORMS, npcName: /Orvane|Thistle/, help: new RegExp(HELP) };
  let helped = '', unseen = '';
  const helper = (name: string) => sheet(name, { featuresAndTraits: [{ name: HELP, description: '', uses: { max: 3, used: 0, recharge: 'long' }, die: { do: 'add', on: ['attack'], flat: 10, whose: 'other', feet: 60 } }] });

  beforeAll(async () => {
    const sheets = await Promise.all([npcId, hiddenSheetId].map(async (id) => [id, (await prisma.character.findUniqueOrThrow({ where: { id } })).data] as const));
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()), lightingEnabled: false, wallSegments: toJson([]) } });
    for (const [id, name] of [[npcId, NPC_NAME], [hiddenSheetId, HIDDEN_SHEET_NAME]]) await prisma.character.update({ where: { id }, data: { data: toJson(helper(name)) } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { playersSeeTargetNumbers: false, automation: { effects: 'auto', attackDamage: 'suggest' } } });
    clearState(campaignId);
    await barrier();
    for (const who of WHO) heard[who] = [];
    const help = (characterId: string) => ask('gm', 'dice.roll', { expression: '1d20', kind: 'attack', purpose: 'Another creature\'s attack', characterId, dieAction: { characterId, featureIndex: 0, featureName: HELP, other: true } });
    const miss = async () => (await ask('gm', 'combat.request', attack('orc', 'pc', 2, { secret: false }))).eventId!;
    helped = await miss();
    await until(() => last('gm', helped)?.targets[0].outcome === 'miss', 'the first miss');
    expect(await help(npcId)).toMatchObject({ ok: true });
    await until(() => !!last('gm', helped)?.roll?.dice, 'the help on the card');
    unseen = await miss();
    await until(() => last('gm', unseen)?.targets[0].outcome === 'miss', 'the second miss');
    expect(await help(hiddenSheetId)).toMatchObject({ ok: true });
    await barrier();
    for (const [id, data] of sheets) await prisma.character.update({ where: { id }, data: { data: toJson(data) } });
  });

  it('is on the GM\'s card by its name', () => {
    expect(last('gm', helped)!.roll).toMatchObject({ total: 12, dice: [{ name: HELP, total: 10 }] });
    expect(last('gm', unseen)!.roll!.dice).toBeUndefined();
  });

  it.each(MEMBERS)('%s reads the new total, not which feature or whose, and nothing at all of the unsent creature\'s', async (who) => {
    expect(last(who, helped)!.roll).toMatchObject({ total: 12, dice: [{ dice: '10', total: 10 }] });
    expect(last(who, unseen)!.roll!.total).toBe(2);
    for (const text of [JSON.stringify(heard[who]), JSON.stringify(await openCombatEvents(campaignId, ROLE[who], ids[who]))]) expect(found(text, FORMS)).toEqual([]);
  });
});

/** An effect a feature gives (services/featureHeal.ts; FeatureHeal `gives`): by a creature nobody is sent, to itself and to Alice's character, and by Alice, to a creature she is not sent. */
describe('an effect a feature gives, by a creature nobody is sent and to one', () => {
  const GIFT = 'Test Rallying Gift';
  const sheets: Record<string, unknown> = {};
  const giver = (name: string) => sheet(name, { featuresAndTraits: [{ name: GIFT, description: '', uses: { max: 3, used: 0, recharge: 'long' }, effects: [{ name: GIFT, source: { kind: 'feature', name: GIFT }, modifiers: [
    { kind: 'heal', to: 'several', atMost: 3, action: 'action', gives: { modifiers: [{ kind: 'bonus', target: 'ac', amount: 1 }], duration: { rounds: 10 }, state: 'test-gift', single: true } },
  ] }] }] });
  const give = (who: Who, characterId: string, targets: object[]) => ask(who, 'feature.heal', { requestId: randomUUID(), characterId, featureIndex: 0, featureName: GIFT, targets, anyway: true });
  const lines = (who: Who) => (of(who, 'effect.hook') as Array<{ text: string }>).map((h) => h.text).filter((t) => t.includes(GIFT));

  beforeAll(async () => {
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    for (const id of [hiddenSheetId, wizardId]) sheets[id] = (await prisma.character.findUniqueOrThrow({ where: { id } })).data;
    await prisma.character.update({ where: { id: hiddenSheetId }, data: { data: toJson(giver(HIDDEN_SHEET_NAME)) } });
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson(giver('Aldra')) } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()), lightingEnabled: false, wallSegments: toJson([]) } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'auto', attackDamage: 'suggest' } } });
    clearState(campaignId);
    await barrier();
    for (const who of WHO) heard[who] = [];
    expect(await give('gm', hiddenSheetId, [{ characterId: hiddenSheetId }, { characterId: wizardId }])).toMatchObject({ ok: true });
    await barrier();
  });
  afterAll(async () => {
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    for (const id of [hiddenSheetId, wizardId]) await prisma.character.update({ where: { id }, data: { data: toJson(sheets[id]) } });
  });

  it('is told to the GM with its creature and whom it reached', () => {
    expect(lines('gm').some((t) => t.includes('gets its effect'))).toBe(true);
    expect(found(JSON.stringify(heard.gm), HIDDEN_FORMS)).not.toEqual([]);
  });

  it.each(MEMBERS)('%s reads nothing of who gave it or who else has it, nor how a use is told from another', (who) => {
    expect(lines(who)).toEqual([]);
    const all = JSON.stringify(heard[who]);
    expect(found(all, HIDDEN_FORMS)).toEqual([]);
    expect(all).not.toMatch(/named:|"single"/);
  });

  it('answers for a creature she is not sent as for one that is not there, and spends nothing', async () => {
    expect(await give('alice', wizardId, [{ tokenId: HIDDEN_TOKEN }])).toEqual(await give('alice', wizardId, [{ tokenId: randomUUID() }]));
    const { featuresAndTraits } = (await prisma.character.findUniqueOrThrow({ where: { id: wizardId } })).data as { featuresAndTraits: Array<{ uses: { used: number } }> };
    expect(featuresAndTraits[0].uses.used).toBe(0);
  });
});

describe('a creature nobody is sent whose spells hinder saves, and what the server keeps of a suspended and a resized effect', () => {
  const FOCUS = 'Test Dread Focus';
  let before: Array<{ id: string; data: unknown }>;
  let eventId: string;
  beforeAll(async () => {
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    before = await prisma.character.findMany({ where: { id: { in: [wizardId, hiddenSheetId] } }, select: { id: true, data: true } });
    const hiddenData = before.find((c) => c.id === hiddenSheetId)!.data as object;
    const feature = (name: string, modifiers: object[]) => ({ name, description: '', effects: [{ name, source: { kind: 'feature', name }, modifiers }] });
    await prisma.character.update({ where: { id: hiddenSheetId }, data: { data: toJson({ ...hiddenData, featuresAndTraits: [feature(FOCUS, [{ kind: 'spellMod', mod: { do: 'saveHinder' } }])] }) } });
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson(sheet('Aldra', { featuresAndTraits: [feature('Test Calm', [{ kind: 'conditionImmunity', conditions: ['charmed'], suspends: true, when: ['state:test-calm'] }])] })) } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()), lightingEnabled: false, wallSegments: toJson([]) } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'auto', attackDamage: 'suggest' } } });
    await barrier();
    for (const who of WHO) heard[who] = [];
    const put = (effect: object) => ask('gm', 'effect.apply', { targets: [{ characterId: wizardId }], effect });
    expect(await put({ name: 'Test Charm', source: { kind: 'spell', name: 'Test Charm' }, modifiers: [{ kind: 'condition', condition: 'charmed' }], duration: { rounds: 50 } })).toMatchObject({ ok: true });
    await barrier();
    expect(await put({ name: 'Test Calm', source: { kind: 'feature', name: 'Test Calm' }, modifiers: [{ kind: 'size', steps: 1 }], duration: { rounds: 50 }, inState: { key: 'test-calm' } })).toMatchObject({ ok: true });
    await until(() => JSON.stringify(heard.gm).includes('"suspended"'), 'the charm suspended');
    eventId = (await ask('gm', 'combat.request', { kind: 'save', mapId, actorTokenId: HIDDEN_TOKEN, targetTokenIds: ['pc'], ability: 'wis', dc: DC, spell: { name: 'Test Dread' }, secret: false })).eventId!;
    await until(() => !!last('gm', eventId), 'the save');
    await ask('gm', 'combat.resolve', { eventId });
    await barrier();
  });
  afterAll(async () => {
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    for (const { id, data } of before) await prisma.character.update({ where: { id }, data: { data: toJson(data) } });
  });

  it('tells the GM of both, so their absence below is meaningful', () => {
    const all = JSON.stringify(heard.gm);
    for (const told of [`${FOCUS}: `, 'has disadvantage on this save', '"suspended"']) expect(all).toContain(told);
    expect(all).not.toContain('"sized"');
  });

  it.each(MEMBERS)('%s reads neither who hinders the save nor the bookkeeping, and the roll is a plain one', (who) => {
    const all = JSON.stringify(heard[who]);
    expect(found(all, { 'token name': HIDDEN_FORMS['token name'], 'sheet name': HIDDEN_FORMS['sheet name'] })).toEqual([]);
    expect(all).not.toMatch(/Dread Focus|"suspended"|"sized"/);
    const shown = heard[who].filter(([e]) => e === 'dice.rolled').map(([, p]) => (p as { expression?: string }).expression ?? '');
    expect(shown.filter((x) => x.includes('2d20'))).toEqual([]);
  });
});

describe('what features do at a moment, where a creature nobody is sent is what sets it off or has the feature', () => {
  const REAPING = 'Test Reaping';
  const ARC = 'Test Arc';
  const GLOATING = 'Test Gloating';
  const CURSE = 'Test Hidden Curse';
  const PREY = `prey-${runId}`;
  let before: Array<{ id: string; data: unknown }>;
  let eventId: string;
  const hpNow = async () => ((await prisma.character.findUniqueOrThrow({ where: { id: wizardId } })).data as { hp: { current: number } }).hp.current;
  let hpBefore: number;
  beforeAll(async () => {
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    before = await prisma.character.findMany({ where: { id: { in: [wizardId, hiddenSheetId] } }, select: { id: true, data: true } });
    const hiddenData = before.find((c) => c.id === hiddenSheetId)!.data as object;
    const feature = (name: string, trigger: object) => ({ name, description: '', effects: [{ name, source: { kind: 'feature', name }, modifiers: [], trigger }] });
    await prisma.character.update({ where: { id: hiddenSheetId }, data: { data: toJson({ ...hiddenData, featuresAndTraits: [feature(GLOATING, { on: 'castSpell', action: { tempHp: 7 } })] }) } });
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson(sheet('Aldra', { hp: { current: 9, maximum: 30, temporary: 0 }, featuresAndTraits: [feature(REAPING, { on: 'diesNear', feet: 120, action: { heal: 4 } }), feature(ARC, { on: 'hit', second: 60, action: { damage: 3, type: 'lightning' } })] })) } });
    hpBefore = await hpNow();
    const orc = tokens().find((t) => t.id === 'orc')!;
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([...tokens(), { ...orc, id: PREY, name: `${HIDDEN_NAME} brood`, visible: false, hp: { current: 5, max: 5, temp: 0 } }]), lightingEnabled: false, wallSegments: toJson([]) } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'auto', attackDamage: 'auto' } } });
    await prisma.activeEffect.create({ data: { campaignId, targetCharacterId: wizardId, hidden: true, effect: toJson({ name: CURSE, source: { kind: 'spell', name: CURSE }, modifiers: [], duration: { rounds: 50 }, trigger: { on: 'castSpell', action: { damage: 2, type: 'necrotic' } } }) } });
    await barrier();
    for (const who of WHO) heard[who] = [];
    // A hit on the orc that could reach the hidden one beside it, that one's death, a cast by the hidden creature and one by the cursed wizard.
    eventId = (await ask('gm', 'combat.request', { kind: 'attack', mapId, actorTokenId: 'pc', targetTokenId: 'orc', weapon: { name: 'Mace' }, roll: { expression: '1d1+120', settled: true }, damage: { expression: '1', parts: [{ expression: '1', type: 'bludgeoning' }] } })).eventId!;
    const gm = () => JSON.stringify(heard.gm);
    await until(() => gm().includes(`${ARC}: it can also reach`), 'the second creature');
    await ask('gm', 'token.damage', { mapId, tokenId: PREY, parts: [{ amount: 50 }] });
    await until(() => gm().includes(`${REAPING}: `), 'the death near');
    await ask('gm', 'combat.request', { kind: 'cast', mapId, actorTokenId: HIDDEN_TOKEN, targetTokenIds: [], spell: { name: 'Fireball', slotLevel: 3 } });
    await until(() => gm().includes(`${GLOATING}: `), 'the hidden cast');
    await ask('alice', 'combat.request', { kind: 'cast', mapId, actorTokenId: 'pc', targetTokenIds: [], spell: { name: 'Fireball', slotLevel: 3 } });
    await until(() => gm().includes(`${CURSE}: `), 'the hidden curse');
    await barrier();
  });
  afterAll(async () => {
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    for (const { id, data } of before) await prisma.character.update({ where: { id }, data: { data: toJson(data) } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()) } });
  });

  it('tells the GM of each, so their absence below is meaningful, and nothing was done that a player could read', async () => {
    const all = JSON.stringify(heard.gm);
    for (const told of [REAPING, GLOATING, CURSE, `${HIDDEN_NAME} brood`, '"second"']) expect(all).toContain(told);
    expect(await hpNow()).toBe(hpBefore);
    expect(last('gm', eventId)).toBeDefined();
  });

  it.each(MEMBERS)('%s reads of none of them, nor of the server\'s bookkeeping', (who) => {
    const all = JSON.stringify(heard[who]);
    expect(found(all, { 'token name': HIDDEN_FORMS['token name'], 'sheet name': HIDDEN_FORMS['sheet name'] })).toEqual([]);
    expect(all).not.toContain(PREY);
    expect(all).not.toMatch(/Test Reaping: |Test Gloating|Test Hidden Curse|"spread"|"second"|"ranFt"|"newCast"/);
  });
});

/**
 * The dice of a creature's own features and reactions (forcedMove.ts ownDiceReaders): Brannoc's turn heals him, a cast of his does, and he takes off of a
 * hit, each time in plain sight, where Carl and the spectator are not sent him, and as a shape. Who is not sent him reads no such roll.
 */
describe('the dice of features and reactions, of a creature some members are not sent', () => {
  const [RENEWAL, ECHO, PARRY] = ['Test Renewal', 'Test Echo', 'Test Turning Blade'];
  const SCENES = ['open', 'unsent', 'shape'] as const;
  type Roll = { id: string; purpose: string | null; label: string | null; characterName: string | null; userId: string | null; secret: boolean; toMembers?: true };
  const made = {} as Record<(typeof SCENES)[number], { rolls: string[]; full: string[]; shape: string[] }>;
  const live = {} as Record<Who, Roll[]>;

  beforeAll(async () => {
    const before = { data: (await prisma.character.findUniqueOrThrow({ where: { id: bobPcId } })).data, state: getState(campaignId) };
    const dice = { count: 1, sides: 4 };
    const feature = (name: string, modifiers: object[], more: object = {}) => ({ name, description: '', effects: [{ name, source: { kind: 'feature', name }, modifiers, ...more }] });
    await prisma.character.update({ where: { id: bobPcId }, data: { data: toJson(sheet('Brannoc', { hp: { current: 50, maximum: 200, temporary: 0 }, featuresAndTraits: [
      feature(RENEWAL, [{ kind: 'turn', hook: { at: 'turnStart', do: 'heal', dice } }]), feature(ECHO, [], { trigger: { on: 'castSpell', action: { heal: dice } } }),
      feature(PARRY, [{ kind: 'reaction', reaction: { on: 'hit', do: 'reduce', dice } }]),
    ] })) } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { playersSeeTargetNumbers: false, automation: { effects: 'auto', attackDamage: 'auto' } } });
    const entry = (tokenId: string, type: 'player' | 'npc', characterId: string | null = null) => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative: 5, hp: null, type, disposition: type === 'npc' ? 'hostile' as const : null, characterId });
    await barrier();
    for (const who of WHO) heard[who] = [];
    const rolls = () => (of('gm', 'dice.rolled').concat(of('gm', 'dice.rolled.secret')) as Array<Roll & { kind: string; expression: string }>).filter((r) => r.expression === '1d4');
    for (const scene of SCENES) {
      const spots: Record<string, object> = { bob: { position: { x: 8, y: 1 }, ...(scene === 'shape' && { obscured: true }) }, orc: { position: { x: 9, y: 1 } } };
      await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().map((t) => ({ ...t, ...spots[t.id] }))), lightingEnabled: scene === 'unsent', wallSegments: toJson([]) } });
      clearOffers();
      clearState(campaignId);
      setState(campaignId, { active: true, round: 1, currentTokenId: 'orc', combatants: [entry('orc', 'npc'), entry('bob', 'player', bobPcId)] });
      const had = rolls().length;
      await onFeatureTurn(getSocketInstance(), campaignId, { prev: null, next: 'bob' });
      await until(() => rolls().length === had + 1, `the turn's dice, ${scene}`);
      await ask('bob', 'combat.request', { kind: 'cast', mapId, actorTokenId: 'bob', targetTokenIds: [], spell: { name: 'Shield', slotLevel: 1 } });
      await until(() => rolls().length === had + 2, `the cast's dice, ${scene}`);
      const event = (await ask('gm', 'combat.request', attack('orc', 'bob', 40, { secret: false }))).eventId!;
      const card = () => (of('bob', 'reaction.offer') as ReactionOffer[]).find((c) => c.eventId === event);
      await until(() => !!card(), `the card, ${scene}`);
      expect(await ask('bob', 'reaction.resolve', { id: card()!.id, choice: 'use' })).toMatchObject({ ok: true });
      await until(() => rolls().length === had + 3, `the reaction's dice, ${scene}`);
      const { full, shape } = await playersSeeing(campaignId, 'bob');
      made[scene] = { rolls: rolls().slice(had).map((r) => r.id), full, shape };
    }
    await barrier();
    for (const who of WHO) live[who] = of(who, 'dice.rolled').concat(of(who, 'dice.rolled.secret')) as Roll[];
    clearOffers();
    clearState(campaignId);
    setState(campaignId, before.state);
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await prisma.character.update({ where: { id: bobPcId }, data: { data: toJson(before.data) } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()), lightingEnabled: false } });
  });

  const history = async (who: Who) => {
    const agent = request.agent(app);
    await agent.post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD }).expect(200);
    return ((await agent.get(`/api/campaigns/${campaignId}/dice-rolls?limit=100`).expect(200)).body as { rolls: Roll[] }).rolls;
  };

  it('reaches the GM and Bob each time, and the scenes differ in who is sent him', async () => {
    for (const who of ['gm', 'bob'] as const) {
      for (const read of [live[who], await history(who)]) for (const scene of SCENES) expect(made[scene].rolls.filter((id) => !read.some((r) => r.id === id))).toEqual([]);
    }
    expect(made.open.full).toHaveLength(MEMBERS.length);
    for (const id of [ids.carl, ids.spec]) {
      expect(made.unsent.full.concat(made.unsent.shape)).not.toContain(id);
      expect(made.shape.shape).toContain(id);
    }
    for (const scene of ['open', 'unsent'] as const) expect(made[scene].rolls.map((id) => live.bob.find((r) => r.id === id)!.purpose)).toEqual([RENEWAL, ECHO, PARRY]);
  });

  it("says on the GM's copy alone that members are sent a roll kept from some", async () => {
    for (const read of [live.gm, await history('gm')]) {
      for (const scene of SCENES) {
        const own = made[scene].rolls.map((id) => read.find((r) => r.id === id)!);
        expect(own.map((r) => [r.secret, r.toMembers === true])).toEqual(own.map(() => (scene === 'open' ? [false, false] : [true, true])));
      }
    }
    for (const who of MEMBERS) expect(JSON.stringify([live[who], await history(who)])).not.toContain('toMembers');
  });

  it.each(MEMBERS)('%s reads them only where they are sent him, and as a shape neither his name nor the feature', async (who) => {
    for (const read of [live[who], await history(who)]) {
      for (const scene of SCENES) {
        const { rolls, full, shape } = made[scene];
        const got = rolls.flatMap((id) => read.filter((r) => r.id === id));
        expect({ scene, got: got.length }).toEqual({ scene, got: full.concat(shape).includes(ids[who]) ? 3 : 0 });
        if (!shape.includes(ids[who])) continue;
        expect(JSON.stringify(got)).not.toMatch(/Brannoc|Test /);
        expect(got.map((r) => r.userId)).toEqual([null, null, null]);
      }
    }
  });
});

/** What real dice showed for a feature's use (featureUse.ts logTyped): Brannoc heals himself and places an aura, in the same scenes. */
describe('the typed totals of a feature\'s use, of a creature some members are not sent', () => {
  const [MEND, CIRCLE] = ['Test Mending', 'Test Circle'];
  const SCENES = ['open', 'unsent', 'shape'] as const;
  type Roll = { id: string; purpose: string | null; label: string | null; characterName: string | null; userId: string | null; secret: boolean };
  const made = {} as Record<(typeof SCENES)[number], { rolls: string[]; full: string[]; shape: string[] }>;
  const live = {} as Record<Who, Roll[]>;
  const read = (who: Who) => of(who, 'dice.rolled').concat(of(who, 'dice.rolled.secret')) as Roll[];

  beforeAll(async () => {
    const before = { data: (await prisma.character.findUniqueOrThrow({ where: { id: bobPcId } })).data, state: getState(campaignId) };
    const feature = (name: string, modifier: object) => ({ name, description: '', uses: { max: 9, used: 0, recharge: 'long' }, effects: [{ name, source: { kind: 'feature', name }, modifiers: [modifier] }] });
    await prisma.character.update({ where: { id: bobPcId }, data: { data: toJson(sheet('Brannoc', { hp: { current: 50, maximum: 200, temporary: 0 }, featuresAndTraits: [
      feature(MEND, { kind: 'chosenCost', most: 1, does: { heal: { count: 1, sides: 6 } }, each: { dice: 1 } }),
      feature(CIRCLE, { kind: 'placesArea', feet: 10, range: 300, lasts: { rounds: 10 }, tempHp: { count: 1, sides: 6 }, grants: { resist: ['fire'] } }),
    ] })) } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'auto' } } });
    clearState(campaignId);
    await barrier();
    for (const who of WHO) heard[who] = [];
    for (const scene of SCENES) {
      const spots: Record<string, object> = { bob: { position: { x: 8, y: 1 }, ...(scene === 'shape' && { obscured: true }) } };
      await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().map((t) => ({ ...t, ...spots[t.id] }))), lightingEnabled: scene === 'unsent', wallSegments: toJson([]) } });
      const had = read('gm').length;
      const use = (featureIndex: number, featureName: string, what: object) => ask('bob', 'feature.use', { requestId: randomUUID(), characterId: bobPcId, featureIndex, featureName, typed: { total: 4 }, ...what });
      expect(await use(0, MEND, { do: 'spend', points: 1 })).toMatchObject({ ok: true });
      await until(() => read('gm').length === had + 1, `the healing, ${scene}`);
      expect(await use(1, CIRCLE, { do: 'place', mapId, at: { x: 425, y: 75 } })).toMatchObject({ ok: true });
      await until(() => read('gm').length === had + 2, `the temporary hit points, ${scene}`);
      const { full, shape } = await playersSeeing(campaignId, 'bob');
      made[scene] = { rolls: read('gm').slice(had).map((r) => r.id), full, shape };
    }
    await barrier();
    for (const who of WHO) live[who] = read(who);
    setState(campaignId, before.state);
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await prisma.mapArea.deleteMany({ where: { mapId, label: CIRCLE } });
    await prisma.character.update({ where: { id: bobPcId }, data: { data: toJson(before.data) } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()), lightingEnabled: false } });
  });

  it('reach the GM and Bob each time, with the feature\'s name where all who are sent him know him', () => {
    for (const who of ['gm', 'bob'] as const) for (const scene of SCENES) expect(made[scene].rolls.filter((id) => !live[who].some((r) => r.id === id))).toEqual([]);
    for (const scene of ['open', 'unsent'] as const) expect(made[scene].rolls.map((id) => live.bob.find((r) => r.id === id)!.label)).toEqual([MEND, CIRCLE]);
    expect(made.open.full).toHaveLength(MEMBERS.length);
    for (const id of [ids.carl, ids.spec]) {
      expect(made.unsent.full.concat(made.unsent.shape)).not.toContain(id);
      expect(made.shape.shape).toContain(id);
    }
  });

  it.each(MEMBERS)('%s reads them only where they are sent him, and as a shape neither his name nor the feature', async (who) => {
    const agent = request.agent(app);
    await agent.post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD }).expect(200);
    const past = ((await agent.get(`/api/campaigns/${campaignId}/dice-rolls?limit=100`).expect(200)).body as { rolls: Roll[] }).rolls;
    for (const list of [live[who], past]) {
      for (const scene of SCENES) {
        const { rolls, full, shape } = made[scene];
        const got = rolls.flatMap((id) => list.filter((r) => r.id === id));
        expect({ scene, got: got.length }).toEqual({ scene, got: full.concat(shape).includes(ids[who]) ? 2 : 0 });
        if (!shape.includes(ids[who])) continue;
        expect(JSON.stringify(got)).not.toMatch(/Brannoc|Test /);
        expect(got.map((r) => r.userId)).toEqual([null, null]);
      }
    }
  });
});

describe('what a feature\'s use does (feature.use), by a player and by a creature nobody is sent', () => {
  const [INSIGHT, OMEN, AEGIS, GLOOM, VEIL] = ['Test Insight', 'Test Omen', 'Test Aegis', 'Test Gloom', 'Test Hidden Veil'];
  let before: Array<{ id: string; data: unknown }>;
  let learned: Reply;
  beforeAll(async () => {
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    before = await prisma.character.findMany({ where: { id: { in: [wizardId, hiddenSheetId] } }, select: { id: true, data: true } });
    const feature = (name: string, modifiers: object[], more: object = {}) => ({ name, description: '', effects: [{ name, source: { kind: 'feature', name }, modifiers, ...more }] });
    const ward = { kind: 'heal', to: 'one', feet: 300, gives: { modifiers: [{ kind: 'absorb', points: 9, stays: true }], duration: { until: 'long' } } };
    const uses = { uses: { max: 9, used: 0, recharge: 'long' } };
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson(sheet('Aldra', { featuresAndTraits: [
      feature(INSIGHT, [{ kind: 'showsDefenses', feet: 300 }]), { ...feature(OMEN, [{ kind: 'rollAhead', count: 2, sides: 6, does: 'add' }]), ...uses }, { ...feature(AEGIS, [ward]), ...uses },
    ] })) } });
    const hiddenData = before.find((c) => c.id === hiddenSheetId)!.data as object;
    await prisma.character.update({ where: { id: hiddenSheetId }, data: { data: toJson({ ...hiddenData, featuresAndTraits: [
      { ...feature(GLOOM, [{ kind: 'placesArea', feet: 60, range: 300, lasts: { rounds: 10 }, reach: 'all', grants: { speed: 0 } }, { kind: 'rollAhead', count: 2, sides: 6, does: 'add' }, { kind: 'makesItem', item: { name: `${GLOOM} shard` }, atMost: 1, lasts: { rounds: 10 } }]), ...uses },
      feature(`${GLOOM} call`, [{ kind: 'allyActs', does: ['attack'], feet: 300 }]),
    ] }) } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()), lightingEnabled: false, wallSegments: toJson([]) } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'auto' } } });
    await prisma.activeEffect.create({ data: { campaignId, targetTokenId: 'orc', hidden: true, effect: toJson({ name: VEIL, source: { kind: 'spell', name: VEIL }, modifiers: [{ kind: 'resist', damage: ['psychic'], level: 'immunity' }] }) } });
    await barrier();
    for (const who of WHO) heard[who] = [];
    const use = (who: Who, characterId: string, featureIndex: number, featureName: string, what: object) => ask(who, 'feature.use', { requestId: randomUUID(), characterId, featureIndex, featureName, ...what });
    learned = await use('alice', wizardId, 0, INSIGHT, { do: 'study', target: { tokenId: 'orc' } });
    expect(await use('alice', wizardId, 1, OMEN, { do: 'rollAhead' })).toMatchObject({ ok: true });
    expect(await ask('alice', 'feature.heal', { requestId: randomUUID(), characterId: wizardId, featureIndex: 2, featureName: AEGIS, targets: [{ tokenId: 'bob' }], anyway: true })).toMatchObject({ ok: true });
    expect(await ask('gm', 'character.hp.update', { characterId: bobPcId, delta: -2 })).toMatchObject({ ok: true });
    for (const what of [{ do: 'place', mapId, at: { x: 75, y: 75 } }, { do: 'rollAhead' }, { do: 'make' }]) expect(await use('gm', hiddenSheetId, 0, GLOOM, what)).toMatchObject({ ok: true });
    await until(() => JSON.stringify(heard.gm).includes('"absorbed":2'), 'the ward');
    await until(() => JSON.stringify(heard.gm).includes(`${GLOOM} shard`), 'the made item');
    await barrier();
  });
  afterAll(async () => {
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await prisma.mapArea.deleteMany({ where: { mapId, label: GLOOM } });
    for (const { id, data } of before) await prisma.character.update({ where: { id }, data: { data: toJson(data) } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()) } });
  });

  it('answers its player alone with the defenses, without what the DM keeps hidden', () => {
    expect(learned).toMatchObject({ ok: true, shown: expect.any(Object) });
    expect(JSON.stringify(learned)).not.toMatch(/psychic|Test Hidden Veil/);
    expect(JSON.stringify(heard.gm)).toMatch(/Test Insight: .*psychic/);
  });

  it.each(MEMBERS)('%s reads of none of it but their own', (who) => {
    const all = JSON.stringify(heard[who]);
    expect(found(all, { 'token name': HIDDEN_FORMS['token name'], 'sheet name': HIDDEN_FORMS['sheet name'] })).toEqual([]);
    expect(all).not.toMatch(/Test Gloom|Test Hidden Veil|Test Insight: |psychic|"placed":/);
    expect(/"shown":/.test(all)).toBe(who === 'alice');
    // The dice rolled ahead are the wizard's, the ward's points its giver's and its bearer's.
    expect(/"aheadDice"/.test(all)).toBe(who === 'alice');
    const effects = JSON.stringify(heard[who].filter(([event]) => event === 'effects.state'));
    expect([effects.includes(AEGIS), /"absorbed"|"points"/.test(effects)]).toEqual([true, who === 'alice' || who === 'bob']);
  });
});

/** States picked from a group, what goes with a state, a table and a light, of a creature nobody is sent; a mark the DM hides; a companion bound to that creature. */
describe('the forms, the picks, the table and the companion of a creature nobody is sent', () => {
  const [SHAPE, FURY, FANGS, SURGE, MARK, HOUND] = ['Test Hidden Shape', 'Test Hidden Fury', 'Test Hidden Fangs', 'Test Hidden Surge', 'Test Hidden Opening', 'hidden-hound'];
  let before: Array<{ id: string; data: unknown }>;
  beforeAll(async () => {
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    before = await prisma.character.findMany({ where: { id: hiddenSheetId }, select: { id: true, data: true } });
    const state = (name: string, key: string, more: object = {}) => ({ name, source: { kind: 'feature', name }, modifiers: [], state: { key, duration: { rounds: 10 }, ...more } });
    const shape = state(SHAPE, 'hidden-shape', { group: 'hidden-group', change: {}, light: 10 });
    const fury = state(FURY, 'hidden-fury');
    const surge = { name: SURGE, source: { kind: 'feature', name: SURGE }, modifiers: [], trigger: { on: 'used', used: FURY, action: { table: { sides: 4, rows: [{ upTo: 2, text: `${SURGE} row`, does: { tempHp: 3 } }, { upTo: 4, text: `${SURGE} row`, does: { tempHp: 3 } }] } } } };
    await prisma.character.update({ where: { id: hiddenSheetId }, data: { data: toJson({ ...(before[0].data as object), featuresAndTraits: [
      { name: SHAPE, description: '', effects: [shape] }, { name: FURY, description: '', effects: [fury] }, { name: FANGS, description: '', effects: [state(FANGS, 'hidden-fangs', { with: 'hidden-fury' })] }, { name: SURGE, description: '', effects: [surge] },
    ] }) } });
    const hound = { ...tokens().find((t) => t.id === 'orc')!, id: HOUND, name: HOUND, visible: false, statBlock: { ac: 10, hpMax: 9, growth: { owner: hiddenSheetId, bond: { turn: 'owner', command: 'bonus', returns: 'long' } } } };
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([...tokens(), hound]), lightingEnabled: false, wallSegments: toJson([]) } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'auto' } } });
    await prisma.activeEffect.create({ data: { campaignId, targetTokenId: 'orc', hidden: true, effect: toJson({ name: MARK, source: { kind: 'feature', name: MARK }, modifiers: [{ kind: 'nextHitDoubled' }] }) } });
    await barrier();
    for (const who of WHO) heard[who] = [];
    for (const [effect, key] of [[shape, 'hidden-shape'], [fury, 'hidden-fury']] as const) {
      expect(await ask('gm', 'effect.apply', { targets: [{ characterId: hiddenSheetId }], sourceCharacterId: hiddenSheetId, effect: { name: effect.name, source: effect.source, modifiers: [], duration: { rounds: 10 }, inState: { key } } })).toMatchObject({ ok: true });
    }
    await until(() => JSON.stringify(heard.gm).includes(`${SURGE} row`), 'the table');
    await until(() => /pick one on the sheet|which one\?/.test(JSON.stringify(heard.gm)), 'the pick');
    sockets.gm.emit('initiative.add', { tokenId: HOUND, mapId });
    await until(() => JSON.stringify(heard.gm).includes('"follows"'), 'the order');
    for (const who of WHO) sockets[who].emit('effects.request_state');
    await barrier();
  });
  afterAll(async () => {
    clearState(campaignId);
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await prisma.mapArea.deleteMany({ where: { mapId, label: SHAPE } });
    for (const { id, data } of before) await prisma.character.update({ where: { id }, data: { data: toJson(data) } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()) } });
  });

  it('tells the DM of all of it, the light too', () => {
    const all = JSON.stringify(heard.gm);
    for (const told of [SHAPE, FURY, SURGE, MARK, HOUND]) expect(all).toContain(told);
    expect(heard.gm.some(([event, p]) => event === 'area:added' && JSON.stringify(p).includes(SHAPE))).toBe(true);
  });

  it.each(MEMBERS)('%s reads of none of it, nor of the server\'s bookkeeping', (who) => {
    const all = JSON.stringify(heard[who]);
    expect(found(all, { 'token name': HIDDEN_FORMS['token name'], 'sheet name': HIDDEN_FORMS['sheet name'] })).toEqual([]);
    expect(all).not.toMatch(/Test Hidden|hidden-(shape|fury|fangs|group|hound)|"follows"|"commanded"|"bond"|"lights":\["|"switched"/);
  });
});

describe('a player\'s state that names a creature nobody is sent, and what one roll of theirs ends', () => {
  const WARD = 'Test Warding Oath';
  let before: Array<{ id: string; data: unknown }>;
  let eventId: string;
  beforeAll(async () => {
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    before = await prisma.character.findMany({ where: { id: { in: [wizardId, hiddenSheetId] } }, select: { id: true, data: true } });
    const feature = (name: string, modifiers: object[]) => ({ name, description: '', effects: [{ name, source: { kind: 'feature', name }, modifiers }] });
    await prisma.character.update({ where: { id: wizardId }, data: { data: toJson(sheet('Aldra', { featuresAndTraits: [
      feature(WARD, [{ kind: 'bonus', target: 'save.all', dice: { count: 1, sides: 6 }, when: ['state:test-ward', 'vsMarked'] }]),
      feature('Test Pursuit', [{ kind: 'knack', does: 'markMoves', when: ['state:test-ward'] }]),
      feature('Test Guard', [{ kind: 'knack', does: 'guardAfterHit' }]),
    ] })) } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()), lightingEnabled: false, wallSegments: toJson([]) } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'auto', attackDamage: 'suggest' } } });
    await prisma.activeEffect.createMany({ data: [
      { campaignId, targetCharacterId: wizardId, appliedById: ids.gm, effect: toJson({ name: WARD, source: { kind: 'feature', name: WARD }, modifiers: [], inState: { key: 'test-ward', foe: true }, markTargetId: hiddenSheetId }) },
      { campaignId, targetCharacterId: wizardId, appliedById: ids.gm, effect: toJson({ name: 'Test Opening', source: { kind: 'feature', name: 'Test Opening' }, modifiers: [], once: [{ kind: 'attack', melee: true }] }) },
    ] });
    setState(campaignId, { active: true, round: 1, currentTokenId: 'pc', turnId: randomUUID(), combatants: ['pc', HIDDEN_TOKEN].map((tokenId) => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type: 'npc' as const, disposition: null, characterId: null })) } as never);
    await barrier();
    for (const who of WHO) heard[who] = [];
    // Her save against it, asked openly; two of its attacks on her in the same turn; then it falls.
    const save = await ask('gm', 'combat.request', { kind: 'save', mapId, actorTokenId: HIDDEN_TOKEN, targetTokenIds: ['pc'], ability: 'dex', dc: DC, secret: false });
    eventId = save.eventId!;
    await until(() => !!last('gm', eventId), 'the save');
    await ask('gm', 'combat.resolve', { eventId });
    for (let i = 0; i < 2; i += 1) expect(await ask('gm', 'combat.request', { kind: 'attack', mapId, actorTokenId: HIDDEN_TOKEN, targetTokenId: 'pc', roll: { expression: '1d1+40' }, secret: false })).toMatchObject({ ok: true });
    expect(await ask('gm', 'character.hp.update', { characterId: hiddenSheetId, delta: -900 })).toMatchObject({ ok: true });
    await until(() => JSON.stringify(heard.alice).includes(`${WARD} can move to another creature`), 'the word that it can move');
    await barrier();
  });
  afterAll(async () => {
    clearState(campaignId);
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    for (const { id, data } of before) await prisma.character.update({ where: { id }, data: { data: toJson(data) } });
  });

  it('tells the GM of the dice, of the Armor Class and why it can move, so their absence below is meaningful', () => {
    const all = JSON.stringify(heard.gm);
    for (const told of ['adds dice to this save', '+4 Armor Class', 'its target fell']) expect(all).toContain(told);
  });

  it.each(MEMBERS)('%s reads none of it: no asker, no dice, no reason, nor the roll that ends an effect', (who) => {
    const all = JSON.stringify(heard[who]);
    expect(found(all, { 'token name': HIDDEN_FORMS['token name'], 'sheet name': HIDDEN_FORMS['sheet name'] })).toEqual([]);
    expect(all).not.toMatch(/adds dice|\+4 Armor Class|its target fell|"once"|"marked"/);
    // By field: an id may hold the letters of a die.
    const roll = last(who, eventId)?.targets[0]?.roll;
    expect(roll?.dice).toBeUndefined();
    const shown = heard[who].filter(([e]) => e === 'dice.rolled').map(([, p]) => (p as { expression?: string }).expression ?? '');
    expect(shown.filter((x) => x.includes('1d6'))).toEqual([]);
  });
});
