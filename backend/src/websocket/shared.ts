// Modified for Mistwarden on 2026-11-24: messages name Mistwarden.
// ============================================
// WebSocket shared state & helpers
//
// Extracted from the former events.ts monolith so the
// per-domain handler modules can share the rate limiters, fog helpers,
// and the Token shape. Behaviour is unchanged — this is a verbatim lift.
// ============================================

import type { FogState, FogOperation, CarriedLight } from '../types/walls';
import type { CreatureCombatState } from '../utils/creatureState';
import type { SharedFact } from '../utils/tokenMask';
import type { TokenSummon } from '../validators/tokens';
import type { TokenObject } from '../utils/rules/worldRules';
import type { SiegeLogEntry, TokenSiege } from '../utils/rules/siegeWeapons';
import type { FormSight } from '../utils/visibilityRule';
import type { SentMemory } from '../utils/exploredMemory';
import type { Server } from 'socket.io';
import type { AuthenticatedSocket } from './auth';
import type { SocketAck } from './ack';
import { ChangedOnly } from './changedOnly';
import type { Map as MapRow } from '@prisma/client';
import { getSpiritVisibilityBatch, filterMapData, sameLightList, sameWallList, TIME_OF_DAY_SELECT, type MapSent } from '../utils/spirit-layer';
import { effectiveGlobalIllumination } from '../utils/lightsDecide';
import { campaignSockets, stillInCampaign } from './utils';
import { prisma } from '../config/database';
import { canReadMap } from '../services/permissions';
import logger from '../utils/logger';
import { inBackgroundAfter, type WaitingWork } from '../utils/backgroundWork';
import { MAP_LIMITS, MAX_FOG_CELLS } from '../validators/maps';
import { emitNewestState } from './outgoingQueue';
import { withAreaWalls } from '../services/areaZones';
import { fogCoverOf, FOG_SELECT } from '../services/fogCover';
import { inSendTurn, wholeMapSent, type SendTurn } from '../utils/mapTokens';
// A cycle (mapAreas.ts imports this file), used at call time only.
import { resendFollowingAreas } from '../services/mapAreas';
import { tokenSheetIdsSentTo } from '../services/sheetHp';
import { weatherChanged } from '../services/sceneWeather';

/** `Token.turned`. */
export interface TurnedToken {
  effectId: string;
  /** The creature it is now. */
  name: string;
  source: { kind: 'spell' | 'feature'; name: string };
  spellLevel?: number;
  permanentAfterFull?: boolean;
  permanent?: true;
  was: Pick<Token, 'statBlock' | 'hp' | 'size' | 'imageUrl' | 'creatureTemplateId' | 'creatureState'>;
}

/**
 * A token as stored in the `Map.tokens` JSON column.
 *
 * This is the single declaration of that shape for the backend — `routes/maps.ts`
 * imports it rather than keeping its own. It used to keep its own, and the two
 * drifted: this copy was missing `type`, `disposition`, `hp` and `initiative`,
 * all of which the REST routes write and the websocket handlers read. Nothing
 * caught it because every reader reached the column through `as any[]`.
 *
 * The fields the REST routes only set conditionally are optional here, because
 * tokens placed by older versions of the app genuinely do not carry them.
 */
export interface Token {
  id: string;
  characterId?: string | null;
  name: string;
  imageUrl: string;
  position: { x: number; y: number };
  size: { width: number; height: number };
  layer: 'token' | 'spirit';
  visible: boolean;
  controlledBy?: string | null;
  rotation: number;
  conditions: string[];
  metadata: Record<string, unknown>;
  type?: 'player' | 'npc' | 'object';
  disposition?: 'friendly' | 'neutral' | 'hostile' | null;
  /** How an NPC takes to the party; the DM's alone. */
  attitude?: 'friendly' | 'indifferent' | 'hostile' | null;
  hp?: { current: number; max: number; temp: number } | null;
  showHpBar?: boolean;
  notes?: string;
  initiative?: number | null;
  sightRadius?: number;
  /** Sight in squares the effects on the creature give (a Darkvision spell); a copy kept by utils/sheetConditions.ts tokensFollowEffectSight, never typed. */
  effectSightRadius?: number;
  displayMode?: 'pog' | 'top-down' | 'full-art';
  statBlock?: Record<string, unknown> | null;
  creatureTemplateId?: string | null;
  /** Identity hidden from players who do not control it; see utils/tokenMask.ts. GM-only on write. */
  obscured?: boolean;
  /** A torch or lantern the token carries, lit at its centre; see playerSightOnLitMap. GM-only on write. */
  light?: CarriedLight | null;
  /** The token this one rides; the two move as one. See utils/mounts.ts. */
  mountedOn?: string | null;
  /** How its mount acts in a fight (services/riding.ts): `withRider`, on the rider's turn with Dash, Disengage and Dodge alone, or `alone`, on a turn of its own. Counts only while it rides. */
  mountActs?: 'withRider' | 'alone' | null;
  /** The symbol drawn without a picture (utils/tokenIcons.ts); null works it out. GM-only on write. */
  icon?: string | null;
  /** XP was awarded for this creature, so it is not awarded again (routes/campaignXp.ts). Sent to no player. */
  xpPaid?: boolean;
  /** The name is sent to nobody but the controller; see utils/tokenMask.ts. GM-only on write. */
  nameHidden?: boolean;
  /** False: the token gives its controller no sight (playerSightOnLitMap); absent is true. GM-only on write. */
  visionEnabled?: boolean;
  /** Players who see this obscured token unmasked; sent to nobody but the GM. See utils/tokenMask.ts. GM-only on write. */
  revealedTo?: string[];
  /** The conditions of `conditions` only the GM sees; on a token bound to a character those its sheet marks (utils/sheetConditions.ts); see utils/tokenMask.ts. GM-only on write. */
  hiddenConditions?: string[];
  /** How high the token flies, in feet; absent or 0 on the ground. */
  elevation?: number;
  /** Blindsight and truesight in squares (like `sightRadius`), and two flags; the controller's alone (utils/tokenMask.ts), see utils/visibilityRule.ts sensesOf. GM-only on write. */
  blindsightRadius?: number;
  truesightRadius?: number;
  seesInvisible?: boolean;
  ignoresMagicalDarkness?: boolean;
  /** The special senses of the form its character is in, in place of its own (utils/visibilityRule.ts formSensed). */
  formSight?: FormSight;
  /** On another plane through an effect, or out of the world in a zone without magic: what took it, how many squares it sees of the world it left and where it left it (services/planes.ts). Sent to no player, and written only by the server. */
  away?: { by: string; sees: number; from: { x: number; y: number }; /** It was shown, and is hidden while it is gone. */ hid?: true };
  /** Never stored: what a player is sent in place of hit points they may not see; see utils/tokenMask.ts. */
  down?: boolean;
  /**
   * Mistwarden, 2026-12-18: a creature's state in combat (spent recharges, legendary actions and resistances used,
   * damage types taken since its turn began, what it concentrates on); services/creatureCombat.ts. The GM's alone: not in PLAYER_TOKEN_FIELDS,
   * and written only by the server and the GM's `token.creature.update`, never by a token update.
   */
  creatureState?: CreatureCombatState | null;
  /**
   * Mistwarden, 2026-12-26: a stat block creature a spell turned into another (services/transform.ts turnToken): the effect that times it and
   * what the creature was, back at its end. The GM's alone: not in PLAYER_TOKEN_FIELDS. Written only by the server.
   */
  turned?: TurnedToken | null;
  /** Mistwarden, 2027-01-02: what of its stat block the GM shares (services/sharedFacts.ts); the players are sent it in words (`facts`, utils/tokenMask.ts). Written only by the server. */
  sharedFacts?: SharedFact[];
  /** Mistwarden, 2026-12-25: the spell that summoned it (services/summons.ts); its controller is sent part of it, nobody else any (utils/tokenMask.ts). GM-only on write. */
  summon?: TokenSummon | null;
  /** Mistwarden, 2027-01-01: whether the features of its summoner or owner count on it (services/companions.ts); absent until the campaign's automation or the GM has said. The GM's alone: not in PLAYER_TOKEN_FIELDS. GM-only on write. */
  boons?: 'on' | 'off' | null;
  /** Mistwarden, 2026-12-25: what an object token is made of (utils/rules/worldRules.ts objectOf). The GM's alone: not in PLAYER_TOKEN_FIELDS. GM-only on write. */
  object?: TokenObject | null;
  /** Mistwarden, 2027-01-02: the siege weapon an object token is (utils/rules/siegeWeapons.ts); a player is sent its steps alone (utils/tokenMask.ts). GM-only on write. */
  siege?: TokenSiege | null;
  /** The steps taken of late, to take them back (services/siege.ts). The GM's alone: not in PLAYER_TOKEN_FIELDS. Written only by the server. */
  siegeLog?: SiegeLogEntry[];
  /** Mistwarden, 2027-01-01: the whole party's one token on a travel map, at most one a map; no fog covers it. GM-only on write. */
  party?: boolean;
  /** A place's own scene. The GM's alone: not in PLAYER_TOKEN_FIELDS. Emptied when that scene is deleted. GM-only on write. */
  sceneId?: string | null;
  /** How many cells round a hidden place the trail leaves under the fog, 1 to 3; absent is 1. The GM's alone, as `sceneId`. */
  hiddenGround?: number;
}

/** One window of a flood ceiling: at most `limit` events in any `windowMs`. */
export interface CeilingWindow {
  limit: number;
  windowMs: number;
}

/** Every limiter, so the housekeeping below reaches each one without a list to keep in step. */
const everyLimiter = new Set<RateLimiter>();

/**
 * Rate Limiter for WebSocket Events
 * Tracks timestamps of recent events per user
 * Rate Limiting
 */
export class RateLimiter {
  private events: Map<string, number[]> = new Map();
  /** The longest window any check has used: how long an event can still be counted. */
  private longestWindowMs = 0;

  constructor() {
    everyLimiter.add(this);
  }

  /**
   * Check if user is within rate limit
   * @param userId - User ID
   * @param limit - Maximum number of events allowed
   * @param windowMs - Time window in milliseconds
   * @returns true if within limit, false if exceeded
   */
  check(userId: string, limit: number, windowMs: number): boolean {
    return this.checkAll(userId, [{ limit, windowMs }]);
  }

  /**
   * Whether one more event fits every window at once, counting it if so. A
   * refused event is not counted, so a flood does not push the allowance
   * further away.
   */
  checkAll(key: string, windows: readonly CeilingWindow[]): boolean {
    const now = Date.now();
    const longest = Math.max(...windows.map((w) => w.windowMs));
    if (longest > this.longestWindowMs) this.longestWindowMs = longest;

    // Remove timestamps outside the longest window
    const recentEvents = (this.events.get(key) || []).filter((timestamp) => now - timestamp < longest);
    const within = windows.every(
      ({ limit, windowMs }) => recentEvents.filter((timestamp) => now - timestamp < windowMs).length < limit
    );
    if (within) recentEvents.push(now);
    if (recentEvents.length > 0) this.events.set(key, recentEvents);
    else this.events.delete(key);
    return within;
  }

  /** Forget everything counted (tests). */
  clear(): void {
    this.events.clear();
  }

  /**
   * Forget the events no check can count any more. Pruned by the longest
   * window this limiter has been checked with, not one the caller picks: the
   * chat cooldown runs up to five minutes, and pruning it at one let a player
   * post before their cooldown was over.
   */
  cleanup(): void {
    const now = Date.now();
    for (const [userId, timestamps] of this.events.entries()) {
      const recentEvents = timestamps.filter((timestamp) => now - timestamp < this.longestWindowMs);
      if (recentEvents.length === 0) {
        this.events.delete(userId);
      } else {
        this.events.set(userId, recentEvents);
      }
    }
  }
}

// Rate limiter instances (shared across handler modules)
export const chatMessageLimiter = new RateLimiter();
export const fogOperationLimiter = new RateLimiter(); // Max 10 fog ops/second per user

// flood ceilings for the high-frequency map surfaces. Generous
// enough that no legitimate interaction is ever throttled (a drag emits ~60
// token.move/s; human wall/light edits are a few per second) — these exist to
// blunt a misbehaving/malicious client, so over-limit events are dropped
// silently rather than surfaced as an error toast (same policy as fog).
export const tokenMoveLimiter = new RateLimiter(); // Max 150 drag frames (token.move)/second per user
export const mapEditLimiter = new RateLimiter();   // Max MAP_EDITS_PER_SECOND wall/light edits/second per user
/** Wall and light edits one user may send a second, the eight edit events together. */
export const MAP_EDITS_PER_SECOND = 40;
/** What an edit past that ceiling is answered, when it came with an acknowledgement. */
export const TOO_MANY_MAP_EDITS_MESSAGE = 'Too many wall and light edits at once. Wait a moment, then try again.';
// Map pings are a deliberate human gesture, so the ceiling is low compared to
// the drag/edit streams above. Over-limit pings are dropped silently — an error
// toast for pressing the ping key too often is worse than nothing happening.
export const pingLimiter = new RateLimiter();      // Max 10 pings/10s per user
// Preview frames of a drawing on its way, and the laser pointer: the draw
// tool sends at most 20 a second while a stroke is drawn. Over-limit frames
// are dropped silently, as drag frames are; the stroke itself is a
// drawing:add, under SOCKET_CEILINGS below.
export const drawingPreviewLimiter = new RateLimiter();
/** Preview frames one user may send a second, every stroke and socket together. */
export const DRAWING_PREVIEWS_PER_SECOND = 60;
// Explored-memory reveals arrive as a player's vision moves; a client sends
// a few a second, and one sight of a large map in parts. Over-limit reveals
// are dropped silently.
export const explorationRevealLimiter = new RateLimiter(); // Max REVEALS_PER_SECOND reveals/second per user (handlers/exploration.ts)

/**
 * The key a per-socket flood ceiling is counted under: the user, so that
 * opening more sockets does not multiply the budget. Thirty sockets of one
 * player each at their own limit stalled the server; one player is one
 * budget. Before authentication the socket id stands in.
 */
export function limiterKey(socket: { userId?: string; id: string }): string {
  return socket.userId ?? socket.id;
}

// The requests a client makes when it opens a map or reconnects: walls,
// lights, fog, explored memory, presence, the initiative order. A client
// sends each once per load; a flood of any of them is database work for
// nothing (the initiative reply alone runs several queries), so each is
// answered at most a few times a second per user and the rest are dropped
// silently, like the other ceilings.
export const stateRequestLimiter = new RateLimiter();
const STATE_REQUESTS_PER_SECOND = 5;

export function stateRequestAllowed(socket: { userId?: string; id: string }, event: string): boolean {
  return stateRequestLimiter.check(`${limiterKey(socket)}:${event}`, STATE_REQUESTS_PER_SECOND, 1000);
}

/** A per-user flood ceiling on one event, and what the sender is told when it is reached. */
export interface SocketCeiling {
  windows: readonly CeilingWindow[];
  refusal: string;
}

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const tokenMoves: SocketCeiling = {
  windows: [{ limit: 30, windowMs: SECOND }],
  refusal: 'Too many token moves at once. Wait a moment, then move it again.',
};
/** The GM's events, each its own budget: a click apiece in the web client, a tool call apiece from the bridge. */
const gmEvent = (what: string): SocketCeiling => ({
  windows: [{ limit: 50, windowMs: SECOND }],
  refusal: `Too many ${what} at once. Wait a moment, then try again.`,
});
/** A roll of its own kind (a check, Stealth): as many a minute as `dice.roll`, each a line in the dice log. */
const rolls = (what: string): SocketCeiling => ({ ...gmEvent(what), windows: [{ limit: 50, windowMs: SECOND }, { limit: 200, windowMs: MINUTE }] });
/** Clearing drawings: a click and a confirmation each. */
const drawingClears: SocketCeiling = {
  windows: [{ limit: 5, windowMs: 10 * SECOND }],
  refusal: 'Too many clears of the drawings at once. Wait a few seconds, then try again.',
};
const atmosphere = gmEvent('atmosphere changes');
const spiritLayer = gmEvent('spirit layer changes');
const initiative = gmEvent('initiative changes');

/**
 * Abuse ceilings on the events a member sends by hand, each its own budget
 * per user across all their sockets. Each is at least five times the busiest
 * real use of that event, from the web client at a fast table or from the
 * community MCP bridge, whichever is higher, so nobody playing reaches one;
 * they exist to stop a script. busyTable.integration.test.ts plays that use
 * and fails if a number here drops below five times it.
 *
 * The web client sends one pick-up and one drop per drag, one change per HP
 * button, one message per send. The bridge sends one event per tool call
 * and paces only dice.
 */
export const SOCKET_CEILINGS = {
  'chat.message': {
    windows: [{ limit: 50, windowMs: SECOND }, { limit: 300, windowMs: MINUTE }],
    refusal: 'Too many chat messages at once. Wait a few seconds, then send yours again.',
  },
  // A player's initiative.roll counts against the same budget. The web
  // client's dice panel waits a short while after a refusal that starts
  // "Rate limit exceeded".
  'dice.roll': {
    windows: [{ limit: 50, windowMs: SECOND }, { limit: 200, windowMs: MINUTE }],
    refusal: 'Rate limit exceeded: too many dice rolls at once. Wait a few seconds, then roll again.',
  },
  'dice.hand': {
    windows: [{ limit: 20, windowMs: SECOND }],
    refusal: 'Too many changes at once. Wait a moment, then try again.',
  },
  'character.hp.update': {
    windows: [{ limit: 50, windowMs: SECOND }],
    refusal: 'Too many hit point changes at once. Wait a moment, then try again.',
  },
  'character.hp.temporary': {
    windows: [{ limit: 20, windowMs: SECOND }],
    refusal: 'Too many temporary hit point changes at once. Wait a moment, then try again.',
  },
  'character.hitdice.spend': {
    windows: [{ limit: 50, windowMs: SECOND }],
    refusal: 'Too many hit dice spent at once. Wait a moment, then try again.',
  },
  // One tap per die a feature grants (Mistwarden, 2026-12-12).
  'character.die.grant': {
    windows: [{ limit: 20, windowMs: SECOND }],
    refusal: 'Too many dice granted at once. Wait a moment, then try again.',
  },
  // Their own budget, apart from the drag frames: each drop is a write under
  // the map's lock, and on a lit map line of sight for every player.
  'token.move.start': tokenMoves,
  'token.move.end': tokenMoves,
  // A page joins once per socket, and again after each reconnect; a browser
  // restoring its tabs joins with all of them at once.
  authenticate: {
    windows: [{ limit: 50, windowMs: 10 * SECOND }],
    refusal: 'Too many attempts to join a campaign at once. Wait a few seconds, then reload the page.',
  },
  // The GM's. Any user can run a campaign of their own, so these are as open
  // to a script as the players' events. map.change is the costly one: the
  // whole map, rebuilt for and sent to every member.
  'map.change': gmEvent('map updates'),
  'atmosphere.audio.set': atmosphere,
  'atmosphere.control': atmosphere,
  // The queue (Mistwarden): a player's adds are held lower in services/nowPlaying.ts.
  'atmosphere.queue': atmosphere,
  // Any member's page: one report per track end, one per sound unlock, one
  // state request per join or wake; far fewer than these at a real table.
  'atmosphere.track.ended': { windows: [{ limit: 10, windowMs: 10 * SECOND }], refusal: 'Too many track reports at once.' },
  'atmosphere.listening': { windows: [{ limit: 10, windowMs: 10 * SECOND }], refusal: 'Too many sound reports at once.' },
  'atmosphere.state.request': { windows: [{ limit: 10, windowMs: 10 * SECOND }], refusal: 'Too many requests for the music at once. Wait a few seconds.' },
  'vibe.update': atmosphere,
  'spirit_layer.toggle': spiritLayer,
  'spirit_layer.style_change': spiritLayer,
  'spirit_layer.token.toggle': spiritLayer,
  'initiative.add': initiative,
  'initiative.remove': initiative,
  'initiative.set': initiative,
  'initiative.reorder': initiative,
  'initiative.start': initiative,
  'initiative.next': initiative,
  'initiative.previous': initiative,
  'initiative.nextRound': initiative,
  'initiative.end': initiative,
  'initiative.lair.set': initiative,
  'initiative.lair.use': initiative,
  'lair.regional.get': initiative,
  'lair.regional.roll': initiative,
  // A combatant's own End turn (the GM's or its player's): one tap a turn.
  'initiative.endTurn': {
    windows: [{ limit: 20, windowMs: SECOND }],
    refusal: 'Too many turn ends at once. Wait a moment, then try again.',
  },
  // The GM's own rolls; a player's count against their dice rolls.
  'initiative.roll': initiative,
  'initiative.rollGroup': initiative,
  'dice.clearHistory': gmEvent('requests to clear the dice log'),
  'exploration:reset': gmEvent('explored-area resets'),
  // Drawing on the map: one add per stroke, shape or label, which is a
  // write under the map's lock, and one remove per tap of the eraser.
  'drawing:add': {
    windows: [{ limit: 20, windowMs: SECOND }, { limit: 300, windowMs: MINUTE }],
    refusal: 'Too many drawings at once. Wait a moment, then draw again.',
  },
  'drawing:remove': {
    windows: [{ limit: 20, windowMs: SECOND }],
    refusal: 'Too many drawings erased at once. Wait a moment, then try again.',
  },
  'drawing:clear_mine': drawingClears,
  'drawing:clear': drawingClears,
  // Spell areas: one add per template placed, one remove per erase.
  'area:add': {
    windows: [{ limit: 20, windowMs: SECOND }, { limit: 300, windowMs: MINUTE }],
    refusal: 'Too many areas at once. Wait a moment, then place it again.',
  },
  'area:remove': {
    windows: [{ limit: 20, windowMs: SECOND }],
    refusal: 'Too many areas erased at once. Wait a moment, then try again.',
  },
  'area:clear': {
    windows: [{ limit: 5, windowMs: 10 * SECOND }],
    refusal: 'Too many clears of the areas at once. Wait a few seconds, then try again.',
  },
  // A trigger's card answered (Mistwarden, C-p10).
  'trigger.resolve': gmEvent('trigger answers'),
  // A trigger the DM sets off by hand, and Knock cast on a door (Mistwarden, D3).
  'trigger.fire': gmEvent('triggers set off'),
  // Traps found, disarmed and sensed (Mistwarden, services/trapDetection.ts).
  'trap.notice': gmEvent('trap checks'),
  'door.notice': gmEvent('trap checks'),
  'trap.state': gmEvent('trap changes'),
  'trap.disarm': gmEvent('trap checks'),
  'trap.sense': gmEvent('trap checks'),
  'door.try': {
    windows: [{ limit: 5, windowMs: SECOND }],
    refusal: 'Too many tries at a door at once. Wait a moment, then try again.',
  },
  'wall.damage': gmEvent('hits on walls'),
  'wall.dismiss': gmEvent('hits on walls'),
  'wall.attack': {
    windows: [{ limit: 10, windowMs: SECOND }],
    refusal: 'Too many attacks at once. Wait a moment, then try again.',
  },
  'wall.attack.damage': {
    windows: [{ limit: 10, windowMs: SECOND }],
    refusal: 'Too many attacks at once. Wait a moment, then try again.',
  },
  'siege.step': {
    windows: [{ limit: 10, windowMs: SECOND }],
    refusal: 'Too many steps at once. Wait a moment, then try again.',
  },
  'siege.undo': {
    windows: [{ limit: 10, windowMs: SECOND }],
    refusal: 'Too many steps taken back at once. Wait a moment, then try again.',
  },
  'door.knock': {
    windows: [{ limit: 5, windowMs: SECOND }],
    refusal: 'Too many doors knocked at once. Wait a moment, then try again.',
  },
  // Effects at the table (Mistwarden, 2026-12-12): a tap each in the web client, a tool call each from the bridge.
  'effect.apply': {
    windows: [{ limit: 50, windowMs: SECOND }],
    refusal: 'Too many effects applied at once. Wait a moment, then try again.',
  },
  'effect.end': {
    windows: [{ limit: 50, windowMs: SECOND }],
    refusal: 'Too many effects ended at once. Wait a moment, then try again.',
  },
  'character.lasting.give': {
    windows: [{ limit: 50, windowMs: SECOND }],
    refusal: 'Too many lasting changes at once. Wait a moment, then try again.',
  },
  'character.lasting.end': {
    windows: [{ limit: 50, windowMs: SECOND }],
    refusal: 'Too many lasting changes ended at once. Wait a moment, then try again.',
  },
  // Dispel Magic: a check rolled and posted each.
  'effect.dispel': {
    windows: [{ limit: 10, windowMs: SECOND }],
    refusal: 'Too many dispels at once. Wait a moment, then try again.',
  },
  'effect.accept': {
    windows: [{ limit: 50, windowMs: SECOND }],
    refusal: 'Too many effects accepted at once. Wait a moment, then try again.',
  },
  'effect.hide': {
    windows: [{ limit: 50, windowMs: SECOND }],
    refusal: 'Too many effects hidden at once. Wait a moment, then try again.',
  },
  'condition.source': gmEvent('condition sources set'),
  'effect.mark': {
    windows: [{ limit: 20, windowMs: SECOND }],
    refusal: 'Too many marks moved at once. Wait a moment, then try again.',
  },
  'effect.defied': gmEvent('geas damage dealt'),
  'effect.giveBack': {
    windows: [{ limit: 20, windowMs: SECOND }],
    refusal: 'Too many creatures given back at once. Wait a moment, then try again.',
  },
  // The DM's diseases, poisons and madness: an effect row each, and a save for a step.
  'affliction.apply': gmEvent('diseases and poisons applied'),
  'affliction.advance': gmEvent('diseases and poisons advanced'),
  // A creature out of breath: one effect row.
  'breath.out': gmEvent('creatures marked as out of breath'),
  // A fall landed, begun or taken back.
  'token.fall': gmEvent('falls'),
  'token.unseat': gmEvent('riders brought off their mounts'),
  // The GM's hand damage to a creature without a sheet: a write under the map's lock each.
  'token.damage': {
    windows: [{ limit: 20, windowMs: SECOND }],
    refusal: 'Too many hit point changes at once. Wait a moment, then try again.',
  },
  // Turn Undead: a use of Channel Divinity each, a save rolled per undead near; then the DM's card and the weaknesses.
  'undead.turn': {
    windows: [{ limit: 5, windowMs: SECOND }],
    refusal: 'Too many uses of Turn Undead at once. Wait a moment, then try again.',
  },
  'undead.turn.resolve': gmEvent('Turn Undead answers'),
  'event.prompt.close': gmEvent('event prompts closed'),
  'undead.weakness': {
    windows: [{ limit: 20, windowMs: SECOND }],
    refusal: 'Too many weaknesses set off at once. Wait a moment, then try again.',
  },
  // The GM's view of a stat block creature in combat, and a change by hand: a read, or a write under the map's lock.
  'token.creature.get': {
    windows: [{ limit: 30, windowMs: SECOND }],
    refusal: 'Too many creature lookups at once. Wait a moment, then try again.',
  },
  'token.facts.get': gmEvent('looks at what may be shared'),
  'token.fact.share': gmEvent('facts shared'),
  'token.creature.update': {
    windows: [{ limit: 20, windowMs: SECOND }],
    refusal: 'Too many creature changes at once. Wait a moment, then try again.',
  },
  // Combat events (Mistwarden, 2026-12-18): one request per attack or save, one answer per pending save; each rolls dice.
  'combat.request': {
    windows: [{ limit: 10, windowMs: SECOND }],
    refusal: 'Too many attacks at once. Wait a moment, then try again.',
  },
  'combat.save': gmEvent('saves'),
  'combat.damage': gmEvent('damage rolls'),
  'combat.resolve': gmEvent('events resolved'),
  'combat.apply': gmEvent('events applied'),
  'combat.undo': gmEvent('events taken back'),
  'combat.spare': gmEvent('creatures spared'),
  // A character's form (services/transform.ts, Mistwarden 2026-12-18): a tap each; a start writes a sheet and the maps its tokens are on.
  'character.form.start': {
    windows: [{ limit: 10, windowMs: SECOND }],
    refusal: 'Too many shape changes at once. Wait a moment, then try again.',
  },
  'character.form.revert': {
    windows: [{ limit: 10, windowMs: SECOND }],
    refusal: 'Too many shape changes at once. Wait a moment, then try again.',
  },
  'character.form.view': {
    windows: [{ limit: 20, windowMs: SECOND }],
    refusal: 'Too many requests for a form at once. Wait a moment, then try again.',
  },
  // Reads the whole creature library: once as the list opens.
  'character.form.options': {
    windows: [{ limit: 5, windowMs: SECOND }, { limit: 20, windowMs: MINUTE }],
    refusal: 'Too many requests for forms at once. Wait a moment, then try again.',
  },
  'time.pass': gmEvent('time passes'),
  'rest.decline': gmEvent('rest answers'),
  'rest.wake': gmEvent('creatures woken'),
  'travel.pace.clear': gmEvent('changes to the pace'),
  // The turn economy (Mistwarden, 2026-12-14): a tap each on the turn card, a reaction card or a contest.
  'economy.use': gmEvent('actions'),
  'economy.set': gmEvent('changes to the turn'),
  'economy.equip': gmEvent('equipment changes'),
  'contest.start': gmEvent('contests'),
  'contest.roll': gmEvent('contest rolls'),
  // An action each, so one a turn: it reads every map of the campaign.
  'effect.escape': {
    windows: [{ limit: 5, windowMs: SECOND }],
    refusal: 'Too many tries to break free at once. Wait a moment, then try again.',
  },
  // Hiding and surprise (services/stealth.ts).
  'stealth.roll': rolls('Stealth rolls'),
  'stealth.roll.group': gmEvent('Stealth rolls'),
  'stealth.ask.party': gmEvent('checks asked for'),
  'stealth.clear': gmEvent('Stealth totals cleared'),
  'antimagic.list': gmEvent('lists of paused magic'),
  'stealth.compare': gmEvent('Stealth comparisons'),
  'surprise.suggest': gmEvent('surprise checks'),
  // An encounter in sight, and the players asked for initiative (services/encounters.ts).
  'encounter.start': gmEvent('encounters started'),
  'encounter.join': gmEvent('creatures joining the fight'),
  'encounter.dismiss': gmEvent('encounters dismissed'),
  'encounter.reset': gmEvent('encounters reset'),
  'initiative.ask.all': gmEvent('requests for initiative'),
  // The table's Undo (services/tableUndo.ts).
  'undo.take': gmEvent('steps taken back'),
  // A chase (services/chase.ts).
  'chase.start': gmEvent('chases started'),
  'chase.add': gmEvent('creatures joining the chase'),
  'chase.remove': gmEvent('creatures taken out of the chase'),
  'chase.edit': gmEvent('changes to the chase'),
  'chase.complication': gmEvent('rolls for a complication'),
  'chase.escape': gmEvent('tries to get away'),
  'chase.settle': gmEvent('answers in the chase'),
  'chase.end': gmEvent('chases ended'),
  'chase.undo': gmEvent('steps taken back'),
  'chase.move': gmEvent('moves in the chase'),
  'chase.endTurn': gmEvent('turns ended'),
  'chase.search': rolls('searches'),
  'chase.initiative': rolls('initiative rolls'),
  // The DM's roll requests (services/rollRequests.ts).
  'check.request': gmEvent('checks asked for'),
  'check.answer': gmEvent('checks rolled'),
  'check.close': gmEvent('requests closed'),
  'check.roll': rolls('checks'),
  'reaction.resolve': gmEvent('reaction answers'),
  'ready.fire': gmEvent('readied triggers'),
  // Item use (Mistwarden, C4): a shot, a search after the battle, a spell from a wand or staff, a scroll read, gear used.
  'item.ammo.spend': gmEvent('shots'),
  'item.ammo.recover': gmEvent('searches for ammunition'),
  'item.charges.cast': gmEvent('spells cast from items'),
  'item.scroll.read': gmEvent('scrolls read'),
  'item.use': gmEvent('items used'),
  'item.drunk': gmEvent('potions drunk'),
  'item.burning': gmEvent('questions about lights'),
  // A tap on an item, and a card on the DM's screen.
  'item.identify.ask': {
    windows: [{ limit: 5, windowMs: 10 * SECOND }],
    refusal: 'Too many questions about items at once. Wait a few seconds, then ask again.',
  },
  // A feature that heals (services/featureHeal.ts): it rolls dice and writes sheets.
  'feature.heal': {
    windows: [{ limit: 10, windowMs: SECOND }],
    refusal: 'Too many healings at once. Wait a moment, then try again.',
  },
  // A feature that works by chance (services/featureChance.ts): it rolls dice and writes a sheet.
  'feature.chance': {
    windows: [{ limit: 10, windowMs: SECOND }],
    refusal: 'Too many features used at once. Wait a moment, then try again.',
  },
  // A feature whose effect says what its use does (services/featureUse.ts): it writes sheets and effects.
  'feature.use': {
    windows: [{ limit: 10, windowMs: SECOND }],
    refusal: 'Too many features used at once. Wait a moment, then try again.',
  },
  // A teleport (Mistwarden, C-p08): a spell cast, or the dialog's preview as the destination is picked.
  'token.teleport': gmEvent('teleports'),
  // Forced movement and a moving area (Mistwarden, D2): a push, a pull, a Flaming Sphere moved, or their previews.
  'token.push': gmEvent('pushes'),
  'area.move': gmEvent('areas moved'),
  // A check that the connection still answers, which the web client never
  // sends; each is answered with a `pong` to the sender.
  ping: {
    windows: [{ limit: 10, windowMs: SECOND }],
    refusal: 'Too many connection checks (ping) at once. Wait a moment, then try again.',
  },
} satisfies Record<string, SocketCeiling>;

export type CeilingEvent = keyof typeof SOCKET_CEILINGS;

/**
 * How many sockets one user may hold open at once, in every campaign
 * together. Each campaign page is one; a connection that dropped without
 * closing lingers for up to 85 seconds until its heartbeat times out. Every
 * fan-out to a campaign is worked out per socket, so this bounds how far one
 * account can multiply what the rest of the table's events cost.
 */
export const MAX_SOCKETS_PER_USER = 40;
export const TOO_MANY_SOCKETS =
  `Too many Mistwarden tabs or devices are open on this account at once (the most is ${MAX_SOCKETS_PER_USER}). Close one, then reload this page.`;

/**
 * The most events one socket may send in a second, every event together.
 * The ceilings above are each event's own, per user; this is the one place
 * every event passes, so a flood of any of them, or of events no handler
 * takes, stops here. A page at a fast table sends under 80 a second from
 * one socket (busyTable.integration.test.ts).
 */
export const SOCKET_EVENTS_PER_SECOND = 500;
/**
 * The events a page sends to join a campaign and load its map, after every
 * reconnect, when socket.io sends at once whatever the page emitted while
 * the connection was down. The budget never drops them: a page that lost one
 * stays unjoined or without its walls. Each has a small ceiling of its own
 * (SOCKET_CEILINGS, stateRequestAllowed).
 */
export const REJOIN_EVENTS: ReadonlySet<string> = new Set([
  'authenticate', 'walls:request', 'lights:request', 'fog:request_state', 'exploration:request', 'weather:request', 'drawings:request', 'areas:request',
  'presence.request', 'initiative.request_state', 'effects.request_state', 'reactions.request_state', 'chase.request_state',
]);
/** What a socket past it is told, once in REFUSAL_NOTICE_MS. */
export const TOO_MANY_SOCKET_EVENTS =
  'Too many messages at once from this page, so some were dropped. Reload the page if the table stops keeping up.';

/** One socket's events in the current second, for SOCKET_EVENTS_PER_SECOND. */
export interface EventBudget {
  windowStart: number;
  sent: number;
}

/**
 * Whether a socket may send one more event now, counting it. Counted in
 * windows of a second from the first event of each: a fixed count, so a
 * flood costs the check nothing more than one event does.
 */
export function withinSocketBudget(budget: EventBudget, now = Date.now()): boolean {
  if (now - budget.windowStart >= SECOND) {
    budget.windowStart = now;
    budget.sent = 0;
  }
  budget.sent += 1;
  return budget.sent <= SOCKET_EVENTS_PER_SECOND;
}

const ceilingLimiter = new RateLimiter();
/** Every user starts anew under each ceiling (tests). */
export const clearCeilings = (): void => ceilingLimiter.clear();
/** One refusal notice per socket and event in this long; the rest are refused quietly. */
const REFUSAL_NOTICE_MS = 10 * SECOND;
const refusalNotices = new RateLimiter();

/**
 * Whether this socket's user may send one more `event` now, counting it if
 * so. Checked before any work. A refused event changes nothing; its socket
 * is told once in REFUSAL_NOTICE_MS, not once per event, and nothing is
 * logged, so a flood fills neither the socket nor the log. A request that
 * came with an acknowledgement is answered through it every time instead:
 * the client asked for an answer to that request.
 */
export function withinCeiling(socket: AuthenticatedSocket, event: CeilingEvent, ack: SocketAck | null = null): boolean {
  const ceiling: SocketCeiling = SOCKET_CEILINGS[event];
  if (ceilingLimiter.checkAll(`${limiterKey(socket)}:${event}`, ceiling.windows)) return true;
  refuseOncePerNotice(socket, ack, event, ceiling.refusal);
  return false;
}

/**
 * Refuse a request a client may send many of, as withinCeiling refuses one
 * past its ceiling: through its acknowledgement every time, and otherwise
 * with `error` once in REFUSAL_NOTICE_MS for this socket and `kind`.
 */
export function refuseOncePerNotice(socket: AuthenticatedSocket, ack: SocketAck | null, kind: string, message: string): void {
  if (ack) {
    ack({ ok: false, error: message });
  } else if (refusalNotices.check(`${socket.id}:${kind}`, 1, REFUSAL_NOTICE_MS)) {
    socket.emit('error', { message });
  }
}

// Cleanup old events every 5 minutes, in every limiter there is. unref() so
// this housekeeping timer never holds the process open on its own (matters
// for test runners and graceful shutdown — the HTTP server keeps the process
// alive in production).
setInterval(() => {
  for (const limiter of everyLimiter) limiter.cleanup();
}, 5 * 60 * 1000).unref();

// ── Fog/Wall Helpers ─────────────────────────────────────────────────────────

/**
 * A map has more grid squares than fog can cover (MAX_FOG_CELLS). Only a map
 * stored before the size limits existed can be this large; it still loads,
 * and every fog and explored-area path answers with this message instead.
 */
export class FogTooLargeError extends Error {
  constructor(width: number, height: number) {
    super(
      `This map is too big for fog of war and explored areas: it is ${width} by ${height} squares, ` +
      `and they work on maps of up to ${MAX_FOG_CELLS.toLocaleString('en-US')} squares ` +
      `(${MAP_LIMITS.maxSide} by ${MAP_LIMITS.maxSide}). ` +
      `Make the map smaller in Edit Map to use them.`
    );
    this.name = 'FogTooLargeError';
  }
}

/** Whether fog can be built for a map of this size. */
export function fogFits(map: { width: number; height: number }): boolean {
  return map.width * map.height <= MAX_FOG_CELLS;
}

/**
 * A fresh, fully hidden fog grid for a map. Refuses a map with more squares
 * than MAX_FOG_CELLS, before allocating anything: the grid is a dense array,
 * and one for a map of tens of thousands of squares a side exhausted the
 * heap, which no try/catch survives.
 */
export function buildWsFogState(map: { width: number; height: number; gridSize: number }): FogState {
  if (!fogFits(map)) throw new FogTooLargeError(map.width, map.height);
  // One fog cell per grid square so fog perfectly aligns with the visible grid.
  const cellPx = map.gridSize;
  const fogCols = map.width;   // grid columns
  const fogRows = map.height;  // grid rows
  return {
    fogCols,
    fogRows,
    cellPx,
    revealed: new Array(fogCols * fogRows).fill(false),
  };
}

/**
 * Load fog state from DB. A grid of the map's columns and rows is kept, at the
 * map's cell size: a grid-size change draws the same squares larger or
 * smaller, so what was revealed stays revealed. Anything else, a different
 * width or height or a grid that is not one cell per square (such as one
 * stored before fog cells were squares), is rebuilt fully hidden.
 * Throws FogTooLargeError for a map too large for fog, whatever is stored.
 */
export function loadFogState(map: { width: number; height: number; gridSize: number }, stored: FogState | null): FogState {
  const expected = buildWsFogState(map);
  if (
    !stored
    || stored.fogCols !== expected.fogCols
    || stored.fogRows !== expected.fogRows
    || !Array.isArray(stored.revealed)
    || stored.revealed.length !== expected.revealed.length
  ) {
    return expected; // Reset: stale/misaligned fog data
  }
  return stored.cellPx === expected.cellPx ? stored : { ...stored, cellPx: expected.cellPx };
}

export function applyWsFogOperation(fog: FogState, operation: FogOperation): void {
  const total = fog.fogCols * fog.fogRows;
  switch (operation.op) {
    case 'reveal_all':
      fog.revealed.fill(true);
      break;
    case 'hide_all':
      fog.revealed.fill(false);
      break;
    case 'reveal':
      for (const idx of operation.cells) {
        if (idx >= 0 && idx < total) fog.revealed[idx] = true;
      }
      break;
    case 'hide':
      for (const idx of operation.cells) {
        if (idx >= 0 && idx < total) fog.revealed[idx] = false;
      }
      break;
  }
}

/**
 * Send a map's fog to every socket in the campaign, by role: the GM gets the
 * full grid, everyone else their revealed cells. The socket handler and the
 * REST route both go through this, so a reveal reaches the table the same
 * way whichever path made it.
 */
export async function broadcastFogState(io: Server, campaignId: string, mapId: string, fog: FogState): Promise<void> {
  // A prepared map's fog is the GM's until they switch to it (canReadMap).
  const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { currentMapId: true } });
  const sockets = await campaignSockets(io, campaignId);
  for (const s of sockets) {
    const role = (s as unknown as AuthenticatedSocket).role;
    if (!canReadMap(role, mapId, campaign?.currentMapId)) continue;
    if (role === 'GM') {
      emitNewestState(s, 'fog:updated', { mapId, fogState: fog }, mapId);
    } else {
      emitNewestState(s, 'fog:cells', {
        mapId,
        revealedCells: revealedCellIndices(fog),
        fogCols: fog.fogCols,
        fogRows: fog.fogRows,
        cellPx: fog.cellPx,
      }, mapId);
    }
  }
}

/**
 * Send a user's explored memory to those who show it: that user's own
 * sockets in the campaign, so a second tab stays in step, and the GM sockets
 * whose Player Preview is on that user (previewingMemoryOf), so the preview
 * follows the memory as it grows. A whole memory replaces one not yet sent;
 * what was newly seen is only that, so each send of it counts. Nobody else: one player's memory is never another's to see.
 */
export async function broadcastExplorationState(
  io: Server,
  campaignId: string,
  mapId: string,
  userId: string,
  memory: SentMemory
): Promise<void> {
  const sockets = await campaignSockets(io, campaignId);
  // The user's own screens only for a map they may read: a write queued
  // while the table was on this map can land after it has left.
  const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { currentMapId: true } });
  for (const s of sockets) {
    const member = s as unknown as AuthenticatedSocket;
    const own = member.userId === userId && canReadMap(member.role, mapId, campaign?.currentMapId);
    if (own || (member.role === 'GM' && member.previewingMemoryOf === userId)) {
      const state = { mapId, userId, ...memory };
      if (memory.whole) emitNewestState(s, 'exploration:state', state, `${mapId}:${userId}`);
      else s.emit('exploration:state', state);
    }
  }
}

/** Derive the list of revealed cell indices from a FogState for player broadcasts. */
export function revealedCellIndices(fog: FogState): number[] {
  return fog.revealed.reduce<number[]>((acc, v, i) => {
    if (v) acc.push(i);
    return acc;
  }, []);
}

/** Context handed to every per-domain handler registrar. */
export interface HandlerContext {
  io: import('socket.io').Server;
  socket: import('./auth').AuthenticatedSocket;
}

/** How often a send of the map starts over because the map was written while it was made ready. */
export const MAP_READ_AGAIN = 3;

/**
 * The map without the walls and the lights this page holds already, as this same socket was last sent them: on a large map
 * they are nearly all of it, and a torch that moves sends it to every player. Only to a page that said it keeps them
 * (`authenticate` `keepsWalls`). Judged by the copy the member is sent, never the stored one: a door the DM locked is the same
 * closed door to a player, so their map comes without walls and tells them nothing.
 */
function withoutKept(member: AuthenticatedSocket, mapData: MapSent): MapSent | Omit<MapSent, 'wallSegments' | 'lights'> {
  if (!member.keepsWalls) return mapData;
  const { wallSegments, lights, ...rest } = mapData;
  const held = member.keptWalls?.mapId === mapData.id ? member.keptWalls : undefined;
  const sameWalls = !!held && sameWallList(held.wallSegments, wallSegments);
  const sameLights = !!held && sameLightList(held.lights, lights);
  member.keptWalls = { mapId: mapData.id, wallSegments: sameWalls ? held.wallSegments : wallSegments, lights: sameLights ? held.lights : lights };
  return { ...rest, ...(!sameWalls && { wallSegments }), ...(!sameLights && { lights }) };
}

/** To whom a send of the map goes, as broadcastMapData says. */
interface MapSend { audience?: 'everyone' | 'players'; changed?: Pick<ChangedOnly, 'passes'>; plane?: 'token' | 'spirit' }

/** broadcastMapData's own send, in the map's turn: how many players it went to, null where it did not go out. */
async function sendMap(io: Server, campaignId: string, mapId: string, turn: SendTurn, { audience, changed, plane }: MapSend = {}, again = MAP_READ_AGAIN): Promise<number | null> {
  const members = await campaignSockets(io, campaignId);
  const visibility = await getSpiritVisibilityBatch(
    campaignId,
    members.map((s) => (s as unknown as AuthenticatedSocket).userId).filter((id): id is string => !!id)
  );
  // map.changed puts every page onto the map it carries, so it only ever
  // carries the table's. Asked here, after the reads above, as well as by
  // each caller: a resend that passed its caller's check can still be under
  // way when the GM switches maps, and would put the table back. The time
  // of day is read with it, the last read before sending, so a period
  // switched meanwhile counts here (its own re-send follows).
  // A player's sight stops at a wall area too (services/areaZones.ts); the GM's copy keeps the stored walls, which the wall tools edit.
  // Read beside the campaign, so the send waits no longer than it did.
  // The map itself is read here too, never taken from the caller, whose row may be older than a send that went out since.
  const [campaign, map] = await Promise.all([
    prisma.campaign.findUnique({ where: { id: campaignId }, select: { currentMapId: true, ...TIME_OF_DAY_SELECT } }),
    prisma.map.findUnique({ where: { id: mapId } }),
  ]);
  if (campaign?.currentMapId !== mapId || !map) return null;
  const cover = await fogCoverOf(campaignId, map);
  const forPlayers = await withAreaWalls(map);
  const globalLightNow = effectiveGlobalIllumination(map.globalIllumination, campaign);
  // A token's sheet named to a player only where it is theirs to know of (services/sheetHp.ts sheetIdsSentTo).
  const sheetIdsOf = await tokenSheetIdsSentTo(campaignId, members.map((s) => s as unknown as AuthenticatedSocket), Array.isArray(map.tokens) ? (map.tokens as unknown as Token[]) : []);
  // Written while this was made ready: read again, or what the write told the table would be undone by an older copy.
  // A few times at most; each of those writes that sends the map has its own turn after this one.
  const latest = await prisma.map.findUnique({ where: { id: mapId }, select: { updatedAt: true } });
  if (again > 0 && latest?.updatedAt.getTime() !== map.updatedAt.getTime()) return sendMap(io, campaignId, mapId, turn, { audience, changed, plane }, again - 1);
  if (turn.lost) return null;
  let count = 0;
  for (const s of stillInCampaign(members, campaignId)) {
    const member = s as unknown as AuthenticatedSocket;
    if (audience === 'players' && member.role === 'GM') continue;
    const spiritVisible = member.role === 'GM' ? true : member.userId ? (visibility.get(member.userId) ?? false) : false;
    if (plane && member.role !== 'GM' && spiritVisible !== (plane === 'spirit')) continue;
    const mapData = filterMapData(cover, member.role === 'GM' ? map : forPlayers, member.role || 'PLAYER', spiritVisible, member.userId, globalLightNow, sheetIdsOf(member));
    if (changed && !changed.passes(member, 'map.changed', { mapId: map.id, mapData, spiritVisible })) continue;
    s.emit('map.changed', { mapId: map.id, mapData: withoutKept(member, mapData), spiritVisible });
    if (member.role !== 'GM') count += 1;
  }
  // What a player sees decides what they are sent of the sheltered areas.
  weatherChanged(io, campaignId, mapId);
  return count;
}

/** The map and its fog, whole and to everyone, in a turn held already: what a send that lost its turn owes the pages (utils/mapTokens.ts SendTurn). */
export async function sendWholeMap(io: Server, campaignId: string, mapId: string, turn: SendTurn): Promise<number | null> {
  const sent = await sendMap(io, campaignId, mapId, turn);
  if (turn.lost) return sent;
  const map = await prisma.map.findUnique({ where: { id: mapId }, select: FOG_SELECT });
  if (map?.fogEnabled && fogFits(map)) await broadcastFogState(io, campaignId, mapId, loadFogState(map, map.fogData as FogState | null));
  if (!turn.lost) wholeMapSent(mapId);
  return sent;
}

/**
 * Send every connected member the map as they are allowed to see it: the GM
 * everything, each player only what their role, plane and sight permit. One
 * resync path for a map switch, a spirit-realm crossing, a lighting or
 * Global Illumination change, a time of day that turns Global light off or
 * back on, and a light, wall or door change on a lit map,
 * so a player is never left holding a token the server would no longer send
 * them, or missing one it now would. `players` leaves out the GM, who is
 * sent everything whatever the light. `changed`: a member is sent it only
 * where their copy changed (websocket/changedOnly.ts). `plane`: of the players,
 * only those who see this plane, where the change can reach nobody else.
 */
export async function broadcastMapData(
  io: Server,
  campaignId: string,
  { id: mapId }: Pick<MapRow, 'id'>,
  audience: 'everyone' | 'players' = 'everyone',
  changed: Pick<ChangedOnly, 'passes'> | undefined = ChangedOnly.now(),
  plane?: 'token' | 'spirit'
): Promise<void> {
  const mine: MapSend = { audience, changed, plane };
  // In line with the map's other sends (utils/mapTokens.ts mapSends).
  const sendIn = (turn: SendTurn) => (turn.owed ? sendWholeMap(io, campaignId, mapId, turn) : sendMap(io, campaignId, mapId, turn, mine));
  let turnOf: SendTurn | undefined;
  let sent = await inSendTurn(mapId, (turn) => sendIn(turnOf = turn));
  // It lost its turn before anything went out: once more, at the end of the line.
  if (sent === null && turnOf?.lost) sent = await inSendTurn(mapId, sendIn);
  if (sent === null) return;
  // No member's tokens changed, so no area that follows one did.
  if (changed && sent === 0) return;
  // The tokens a player is sent may have changed (one hidden, shown, lit): an area that follows one goes with it (services/mapAreas.ts followSentTo).
  await resendFollowingAreas(campaignId, mapId, plane);
}

/**
 * A sheet's hit points changed: who is shown them on a token whose name is hidden is sent the map again, since that copy
 * carries the numbers and not the sheet's id (services/sheetHp.ts tokenSheetIdsSentTo). Nobody else is sent anything.
 */
export async function resendHiddenNameHp(io: Server, campaignId: string, characterId: string): Promise<void> {
  const { currentMapId } = (await prisma.campaign.findUnique({ where: { id: campaignId }, select: { currentMapId: true } })) ?? {};
  const map = currentMapId && await prisma.map.findFirst({ where: { id: currentMapId, campaignId, tokens: { array_contains: [{ characterId, nameHidden: true }] } } });
  if (!map) return;
  const bound = new Set((map.tokens as unknown as Token[]).filter((t) => t.nameHidden === true && t.characterId === characterId).map((t) => t.id));
  const shown = (payload: unknown) => (payload as { mapData: { tokens: Token[] } }).mapData.tokens.some((t) => bound.has(t.id) && !!t.hp);
  await broadcastMapData(io, campaignId, map, 'players', { passes: (_reader, _event, payload) => shown(payload) });
}

/**
 * On a lit map, which tokens a player is sent depends on the lights, walls
 * and doors. After any of them changes, players are sent the map again as
 * they can now see it: a creature a new light shows, or a door opens onto,
 * appears at once, and one whose light goes out leaves their browser. Only
 * for the map the table is on, since players are sent no other.
 *
 * Callers ask for it only after a change to the walls or lights players are
 * sent (wallChangeReachesPlayers, lightReachesPlayers and the like in
 * utils/spirit-layer.ts). A closed door locked or unlocked, or a light that
 * is off and stays off, changes nothing a player can see, and the map
 * arriving would tell them that something had just changed.
 *
 * Changes come in bursts (a wall drawn as two segments, a replace after a
 * drag), so one re-send per map follows the last change of a burst by
 * SIGHT_RESEND_MS. Best-effort: the change is saved by then, so a failure is
 * logged and nothing else.
 *
 * `plane`: the change can reach only the players who see this plane (darkness
 * or fog that moved with a token on it). A burst with any other change in it
 * goes to everyone.
 */
const SIGHT_RESEND_MS = 150;
const pendingSightResends = new Map<string, { work: WaitingWork; plane?: 'token' | 'spirit' }>();

export function resendSightAfterChange(io: Server, campaignId: string, mapId: string, plane?: 'token' | 'spirit'): void {
  const key = `${campaignId}:${mapId}`;
  const waiting = pendingSightResends.get(key);
  waiting?.work.cancel();
  const only = !waiting || waiting.plane === plane ? plane : undefined;
  pendingSightResends.set(key, { ...(only && { plane: only }), work: inBackgroundAfter('sight re-sent after a light or wall change', SIGHT_RESEND_MS, async () => {
    pendingSightResends.delete(key);
    try {
      const [map, campaign] = await Promise.all([
        prisma.map.findUnique({ where: { id: mapId }, select: { id: true, campaignId: true, lightingEnabled: true } }),
        prisma.campaign.findUnique({ where: { id: campaignId }, select: { currentMapId: true } }),
      ]);
      if (!map || map.campaignId !== campaignId || !map.lightingEnabled || campaign?.currentMapId !== mapId) return;
      await broadcastMapData(io, campaignId, map, 'players', undefined, only);
    } catch (err) {
      logger.warn('Players not sent their sight after a light or wall change; the change stands', { err, mapId });
    }
  }) });
}
