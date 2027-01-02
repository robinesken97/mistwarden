import { io, Socket } from 'socket.io-client';
import { randomId } from '@/utils/uuid';
import type { ManagerOptions, SocketOptions } from 'socket.io-client';
import { socketTarget } from '@/utils/socketTarget';
import { api } from '@/services/api';
import { pageSocket } from '@/services/pageSocket';
import { useUndo, type StepSign, type Taken } from '@/stores/undoStore';
import { apiErrorStatus, errorMessage } from '@/utils/errors';
import { diceOfToken } from '@/utils/diceWord';
import type { AntimagicListAck, AskedThrow, BurningLight, CreatureRef, EffectApplyAck, EffectApplyRequest, EffectDefiedAck, EffectDispelAck, EffectDispelRequest, EffectGiveBackAck, EffectHookEvent, TokenFallAck, TokenFallRequest, TokenUnseatRequest, EffectMarkAck, EffectsStateEvent, EscapeAck, LastingClosed, LastingEndAck, LastingGiveAck, LastingOffer, ReducedToZeroEvent, TimePassRequest, TokenDamageAck, TokenDamagedEvent, TokenDamageRequest } from '@/types/effects';
import type { LastingChange, LastingEnd, LastingSpell } from '@/utils/rules/effects/lasting';
import type {
  CombatTurnFields, Contest, ContestAck, ContestRollRequest, ContestStartRequest, EconomyAck, EconomyEquipAck, EconomyEquipRequest, EconomySetRequest, EconomyUseRequest,
  ReactionOffer, ReactionResolved, ReadyFireAck,
} from '@/types/economy';
import type { AfflictionAdvanceAck, AfflictionAdvanceRequest, AfflictionApplyAck, AfflictionApplyRequest, BreathOutAck, ConditionSourceRequest, GroupRollAck, WeaknessAck, WeaknessRequest, FactsAck, FactShareRequest } from '@/types/creatureActions';
import type { StealthCompareAck, SurpriseSuggestAck } from '@/types/initiativeTools';
import type { NightView, RestNightEvent, RestWakeAck, RestWakeEvent, StealthHidingEvent, StealthRollGroupAck, TravelPaceClearAck, TravelPaceEvent } from '@/types/beforeFight';
import type { ChaseAck, ChaseAddRequest, ChaseComplicationRequest, ChaseEditRequest, ChaseEndRequest, ChaseEndTurnRequest, ChaseInitiativeRequest, ChaseMoveRequest, ChaseOneRequest, ChaseSearchRequest, ChaseSettleRequest, ChaseStartRequest, ChaseStateEvent } from '@/types/chase';
import type { EncounterAttackEvent, EncounterClosedEvent, EncounterDismissAck, EncounterDismissEvent, EncounterNearEvent, EncounterResetAck, EncounterSpottedEvent, EncounterStartAck, EncounterStartEvent, InitiativeAskEvent, InitiativeMissingEvent } from '@/types/encounters';
import type { FeatureChanceAck, FeatureChanceRequest, FeatureHealAck, FeatureHealRequest } from '@/types/featureHeal';
import type { FeatureUseAck, FeatureUseRequest } from '@/types/featureUse';
import type { CombatAreaMoment, CombatDamageAnswer, CombatDamageAsked, CombatEventSent, CombatRequest, CombatSaveAnswer, CombatSavePrompt, CombatSpare } from '@/utils/rules/effects/combatEvent';
import { TURN_CARDS_OPEN } from '@/utils/rules/effects/combatEvent';
import type { AmmoRecovered, ItemCast, ScrollReading } from '@/utils/rules/itemUse';
import type { FormView, TransformRule } from '@/utils/rules/transform';
import type { FifthEditionForm } from '@/types/game-systems/fifthEdition';
import type { AreaMoveAck, AreaMoveRequest, DifficultCellsUpdatedEvent, ForcedMoveAck, ForcedMoveRequest, TeleportAck, TeleportRequest } from '@/types/movement';
import type {
  CampaignMap,
  TokenMoveStartEvent,
  TokenMoveEvent,
  TokenMoveEndEvent,
  TokenMoveRefusedEvent,
  TokenMovedEvent,
  DiceRollEvent,
  TypedRoll,
  DiceRolledEvent,
  DiceRolledSecretEvent,
  ChatMessageEvent,
  ChatMessageAck,
  AmmoOffer, DiceRollAck,
  GrantDieAck,
  DoneAck,
  ChatMessageBroadcast,
  ChatSystemBroadcast,
  SessionStartedBroadcast,
  SessionPausedBroadcast,
  VibeUpdateEvent,
  VibeUpdatedBroadcast,
  SpiritLayerToggleEvent,
  SpiritLayerToggledBroadcast,
  SpiritLayerTokenToggledBroadcast,
  AtmosphereAudioSetEvent,
  AtmosphereAudioUpdatedBroadcast,
  AtmosphereControlEvent,
  AtmosphereQueueEvent,
  AtmosphereStateBroadcast,
  AtmosphereListenersBroadcast,
  CharacterHpUpdateEvent,
  CharacterTemporaryHpEvent,
  CharacterHpUpdatedBroadcast,
  DeathSavePromptEvent,
  GmTransferredBroadcast,
  MemberRoleChangedBroadcast,
  HitDiceSpendEvent,
  CombatState,
  InitiativeAddEvent,
  InitiativeRemoveEvent,
  InitiativeSetEvent,
  InitiativeRollEvent,
  InitiativeReorderEvent,
  InitiativeStartEvent,
  InitiativeEndTurnEvent,
  MapPingEvent,
  MapPingedBroadcast,
  AccessRevoked,
  GalleryPicture,
} from '@/types';
import type {
  DrawingAddEvent,
  DrawingAddAck,
  DrawingRemoveEvent,
  DrawingClearMineEvent,
  DrawingClearEvent,
  DrawingPreviewEvent,
  DrawingsRequestEvent,
  DrawingAddedBroadcast,
  DrawingRemovedBroadcast,
  DrawingsClearedBroadcast,
  DrawingPreviewedBroadcast,
  DrawingsStateBroadcast,
} from '@/types/drawings';
import type {
  AreaAddEvent, AreaAddAck, AreaRemoveEvent, AreaClearEvent, AreasRequestEvent,
  AreaAddedBroadcast, AreaRemovedBroadcast, AreasClearedBroadcast, AreasStateBroadcast, AreaDamageEvent,
  TriggerFiredEvent, TriggerFireEvent, TriggerResolveEvent, TriggerResolveAck, TriggerResolvedEvent,
  TrapNoticeAck, TrapNoticedEvent, TrapStateEvent, TrapStateAck, TrapDisarmEvent, TrapDisarmAck, TrapSenseAck,
} from '@/types/areas';
import type { DoorKnockAck, DoorKnockEvent, DoorNoticeAck, DoorNoticedEvent, WallSegment } from '@/types/walls';
import { withDoorLock } from '@/utils/doorLocks';
import type {
  CharacterDiedEvent, CheckAnswer, CheckAnswerAck, CheckPrompt, CheckRequest, CheckRequestAck, CheckState, RestOffer, CurseNoticeEvent, CurseRevealedEvent, EventPromptCard,
  IdentifyAskedEvent, LairNotice, LairUseAck, LegendaryNotice, UndeadTurnCard, UndeadTurned, RegionalLairsEvent, RegionalRolled, RegionalRollRequest } from '@/types/tableCards';

export { TURN_CARDS_OPEN };
/** What Next and Next round answer. */
export type TurnPassAnswer = { ok: true; advanced?: boolean } | { ok: false; error: string };

/** `combat.request`'s answer: the event's id, and its group (a cast's later rays send it back as `groupId`). */
/** `warning`: what the rules say against it where the server went on all the same (the action used, a spell not prepared). */
export type CombatRequestAck = { ok: true; eventId: string; groupId: string | null; warning?: string; /** A Flurry of Blows strike in a fight: it begins a flurry (1 ki) or is the second strike of one (none). */ ki?: boolean; /** Answered from memory: the first request of this `requestId` counted, nothing was done now. */ repeated?: true; /** Suggest mode: the piece the attack's weapon fires, not taken. */ ammo?: AmmoOffer; /** An area save that holds no creature the asker is sent: no result comes. */ nobody?: true } | { ok: false; error: string; /** Sent again with `anyway: true`, the cast goes on (a missing material component). */ anyway?: true; /** With `anyway`: the question is the spell's range, answered with `beyondRange: true` instead. */ range?: true; /** Not the server's answer (askFor): sent again with its `requestId`, it counts once. */ local?: true; /** With `local`: it never left (no connection). */ unsent?: true };

/**
 * A character's form (backend services/transform.ts, validators/transform.ts): taken by a feature use (Wild Shape) or a
 * spell (Polymorph), from the Creature Library. `form` is the sheet's stored form (`hp.form`).
 * shortcut: `creature` (backend utils/creatureState.ts CreatureView) is untyped here, as no client copy of that type
 * exists; type it from a shared copy when a screen reads it.
 */
export interface FormStartRequest {
  characterId: string;
  creatureId: string;
  source: { kind: 'feature' } | { kind: 'spell'; name: string; casterCharacterId?: string };
}
/** One creature a cast took hold of, whose new form is still to be chosen (`awaitsForm` of its event; backend services/castForms.ts). */
export interface WaitingCast { eventId: string; tokenId: string }
export type FormStartAck = { ok: true; form: FifthEditionForm; view: FormView; /** What the turn did not allow, where it was done all the same. */ warning?: string } | { ok: false; error: string };
/** A creature the character's feature allows as a form, as `character.form.options` lists it (backend services/transform.ts formOptions). */
export interface FormOption { id: string; name: string; challengeRating: string | null; creatureType: string | null; speed: string | null; picture?: string }
/** `limit`: what the list was chosen by, for the line above it; without `maxCr` for a cast at a creature this viewer does not read whole. */
export type FormOptionsAck = { ok: true; options: FormOption[]; limit: Pick<TransformRule, 'types' | 'noSpeeds'> & Partial<Pick<TransformRule, 'maxCr'>> } | { ok: false; error: string };
/**
 * The form's page (backend services/transform.ts viewForm FormPage), for whoever reads the sheet whole; `form` without
 * the copy of its creature, which `view` reads. Without a form
 * every field is null: the sheet's own page. `view` holds the printed stat block (`printed`), its attacks as sheet rows
 * (`attacks`), `keepsProficiencies` and the Armor Class with the effects on the character; it is null too where the
 * form's creature is gone from the library and the form kept no copy of it. `remainingRounds`: the rounds left on the
 * row that times it (null: no clock). `picture`: the creature's picture where the server serves it to this viewer.
 * `canRevert`: the viewer may end the form (a feature's: the owner, the GM; a spell's: the GM, whoever runs its caster).
 */
export type FormViewAck = {
  ok: true; form: FifthEditionForm | null; view: FormView | null; remainingRounds: number | null; picture: string | null; canRevert: boolean;
} | { ok: false; error: string };

/** GM: a stat block creature's legendary actions, Legendary Resistance and recharges by hand (backend validators/creatureCombat.ts). At least one change. */
export interface CreatureUpdateRequest {
  mapId: string;
  tokenId: string;
  recharge?: { key: string; ready: boolean; rolled?: number };
  legendary?: { spend: string } | { used: number } | { step: 1 | -1 };
  legendaryMax?: number | null;
  resistance?: { spend: true } | { used: number } | { step: 1 | -1 };
  daily?: { key: string } & ({ used: number } | { step: 1 | -1 });
  /** Its spell slots of a level, and the uses of a spell of "x/day" (`key`: the spell's name). */
  slot?: { level: number } & ({ used: number } | { step: 1 | -1 });
  spell?: { key: string } & ({ used: number } | { step: 1 | -1 });
  clearDamage?: true;
  /** A form its Shapechanger trait names; null for its true one. */
  form?: string | null;
  /** Its concentration, sent alone: begun or ended by hand (with all it holds up), or the oldest save it owes rolled by the server or taken off. */
  concentration?: { start: { spell: string; librarySpellId?: string } } | { end: true } | { save: 'roll' | 'dismiss'; offer?: true };
}
export type CreatureAck = { ok: true; creature: unknown } | { ok: false; error: string };

// ============================================
// WebSocket Client Configuration
// ============================================

// Where the live connection lives.
//
// Empty means the page's own origin, which is the shipped default — nginx
// proxies /socket.io/* in production, and the Vite dev server does in
// development. A configured value is split into an origin and a path, because
// socket.io reads a URL's pathname as a *namespace* rather than a location:
// passing one straight to `io()` asks for a namespace the server never
// registered. See utils/socketTarget.
const { origin: SOCKET_ORIGIN, path: SOCKET_PATH } = socketTarget(
  import.meta.env.VITE_SOCKET_URL
);

/**
 * Where and how a page reaches the live connection: the campaign page's
 * connect below, and the Admin Panel's check of live connections
 * (services/liveConnectionCheck), which must find what a table would find.
 * A fresh object each time, so neither can change the other's.
 */
export function liveConnectionTarget(): { origin: string; options: Partial<ManagerOptions & SocketOptions> } {
  return {
    origin: SOCKET_ORIGIN,
    options: {
      path: SOCKET_PATH,
      withCredentials: true,
      transports: ['websocket', 'polling'],
      // Polling when the WebSocket is refused, as by a proxy that does not
      // pass the browser's host name, which the page's policy names for it:
      // a slower table, where without this there was none.
      tryAllTransports: true,
    },
  };
}

type EventCallback<T = unknown> = (data: T) => void;

/** How long a chat message waits for the server's answer before it counts as not sent. */
const CHAT_ANSWER_TIMEOUT_MS = 10_000;
/** How long a roll, or a clear of the dice history, waits for its answer. */
const ROLL_ANSWER_TIMEOUT_MS = 10_000;

/** What the item.* events answer (backend services/itemUse.ts); `local` is no server's answer, so whether it was done is unknown. */
export type ItemAck<T> = ({ ok: true; warning?: string } & T) | { ok: false; error: string; local?: true };
export type AmmoSpentAck = ItemAck<{ spent: boolean; ammoIndex: number | null; ammoName: string | null; left: number; /** The offer's piece was taken before. */ repeated?: true }>;
export type AmmoRecoveredAck = ItemAck<{ recovered: AmmoRecovered[] }>;
/** `done` false: it did nothing, as `warning` says. */
export type GearUsedAck = ItemAck<{ done: boolean; spent: boolean; left: number; /** The gear used. */ item?: string; /** What a healing potion's dice gave. */ rolled?: number; /** The hit points its drinker got: for the DM and who plays the drinker. */ healed?: number; /** Answered from memory: the earlier use counted. */ repeated?: true }>;
export type ItemCastAck = ItemAck<ItemCast & { spent: boolean; left: number | null; lastChargeD20: boolean }>;
export type ScrollReadAck = ItemAck<ScrollReading & { spell: string; level: number; usedUp: boolean; check?: { total: number; dc: number } }>;
/** How long a drawing, an erase or a clear waits for its answer. */
const DRAWING_ANSWER_TIMEOUT_MS = 10_000;

/**
 * A listener as the registry holds it, once its payload type has been erased.
 *
 * The registry stores handlers for every event together, so it cannot name one
 * payload type. `never` is what makes that sound rather than a fiction: a
 * parameter is contravariant, so `(data: DiceRolledEvent) => void` is assignable
 * to `(data: never) => void` while `(data: unknown) => void` is not — and unlike
 * `any` it does not hand callers a free pass to read anything off the payload.
 */
type StoredCallback = (data: never) => void;

/**
 * socket.io's own listener signature. Handing it a `StoredCallback` needs one
 * cast, because socket.io types its payload as `any[]` and nothing is assignable
 * to `never`. This is the real boundary — past this point the payload is
 * whatever arrived over the wire — so the cast is confined to the three places
 * that touch it rather than spread through the registry.
 */
type SocketIoListener = (...args: unknown[]) => void;

/** The server's answer to a socket whose sign-in it does not accept. */
function isSignInRefusal(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { message?: unknown }).message === 'Unauthorized';
}

/**
 * Keeps the walls and lights each `map.changed` of one connection carries, and puts them into the next ones that come
 * without: the server leaves out what it last sent this connection for the same map, unchanged (backend
 * websocket/shared.ts withoutKept), which on a large map is nearly all of it. The same list goes in again, so what is
 * worked out from the walls sees that they are the same.
 */
export function fillKeptWalls(): (data: { mapData: CampaignMap }) => void {
  let kept: Pick<CampaignMap, 'id' | 'wallSegments' | 'lights'> | null = null;
  return ({ mapData }) => {
    const held = kept?.id === mapData.id ? kept : null;
    mapData.wallSegments ??= held?.wallSegments;
    mapData.lights ??= held?.lights;
    kept = { id: mapData.id, wallSegments: mapData.wallSegments, lights: mapData.lights };
  };
}

class SocketClient {
  private socket: Socket | null = null;
  private reconnectAttempts = 0;
  /** Sign-in checks that failed for a reason other than the sign-in; see checkSignIn. */
  private signInChecks = 0;
  /** The server refused this socket's sign-in; the disconnect that follows must not reconnect. */
  private signInRefused = false;
  /**
   * The server said this connection may no longer use its campaign
   * (`campaign.access.revoked`): removed, left, the campaign deleted, the
   * sign-in ended, or a join refused because the user is not a member
   * (`not-member`) or the campaign is gone. Nothing is reconnected after
   * that; the page says why.
   */
  private accessRevoked = false;
  /**
   * How many times in a row a socket the server refused is checked against
   * the REST API (checkSignIn), and rebuilt after a refusal. A refusal comes
   * from a server that is up, so retrying it for ever would only repeat it;
   * a socket that got no answer at all is retried for as long as it takes.
   */
  private maxReconnectAttempts = 5;
  /** Sockets rebuilt after a refusal since the last one that joined. */
  private refusedRetries = 0;
  /** The current socket was refused (an `error`) before it joined the campaign. */
  private refusedBeforeJoin = false;
  /** The current socket has joined the campaign. */
  private joined = false;
  /** The connection that joined: socket.io reconnects on its own under a new id, and is not at the table until it has joined again. */
  private joinedAs: string | undefined;
  private reconnectDelay = 1000; // Start with 1 second
  private isConnecting = false;
  private campaignId: string | null = null;
  /** The ten second limit on the connect under way, kept so leaving the page can end it. */
  private connectionTimer: ReturnType<typeof setTimeout> | null = null;
  /** The pause before the next reconnect, kept so leaving the page can cancel it. */
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  /**
   * Every application listener registered through this client, so they can be
   * re-attached when the underlying socket is replaced.
   *
   * `connect()` builds a brand new socket.io instance and throws the old one
   * away. Components subscribe from effects keyed on this client — a singleton
   * whose identity never changes — so those effects do not re-run and nothing
   * ever re-subscribed to the replacement. Listeners silently stopped firing
   * after any reconnect, which is why the dice panel could wedge on "Rolling…"
   * with no visible trigger: it never received the `dice.rolled` that clears the
   * flag.
   *
   * Keeping the registry here rather than asking each component to re-subscribe
   * means a component added later cannot reintroduce the bug.
   */
  private listeners = new Map<string, Set<StoredCallback>>();

  /**
   * Told each time a socket this client built on its own, after the server
   * closed the last one, has joined the campaign. Whoever connected listens
   * on the socket it was handed; this is how it learns there is a new one.
   */
  private rebuiltCallbacks = new Set<() => void>();

  /**
   * Told of every socket this client builds, as it is built and before it
   * has connected, so the connection badge follows each one from the start:
   * socket.io may get a socket through on its own retry after the connect
   * that built it has already failed.
   */
  private createdCallbacks = new Set<(socket: Socket) => void>();

  constructor() {
    // Socket will be initialized when connect() is called
  }

  /** Record a listener and attach it to the current socket, if there is one. */
  private addListener(event: string, callback: StoredCallback): void {
    let forEvent = this.listeners.get(event);
    if (!forEvent) {
      forEvent = new Set();
      this.listeners.set(event, forEvent);
    }
    forEvent.add(callback);
    this.socket?.on(event, callback as SocketIoListener);
  }

  /** Attach every recorded listener to a freshly created socket. */
  private reattachListeners(): void {
    if (!this.socket) return;
    for (const [event, callbacks] of this.listeners) {
      for (const callback of callbacks) {
        this.socket.on(event, callback as SocketIoListener);
      }
    }
  }

  // ============================================
  // Connection Management
  // ============================================

  connect(campaignId: string): Promise<void> {
    return new Promise((resolve, reject) => {
      if (this.socket?.connected && this.campaignId === campaignId) {
        resolve();
        return;
      }

      if (this.isConnecting) {
        reject(new Error('Connection already in progress'));
        return;
      }

      this.isConnecting = true;
      this.campaignId = campaignId;
      this.signInRefused = false;
      this.accessRevoked = false;
      this.refusedBeforeJoin = false;
      this.joined = false;

      // Disconnect and clean up any existing socket first
      if (this.socket) {
        this.socket.removeAllListeners();
        this.socket.disconnect();
        this.socket = null;
      }

      // Set up a timeout to prevent hanging forever
      const connectionTimeout = setTimeout(() => {
        console.error('[Socket] Connection timeout - server did not respond within 10 seconds');
        this.isConnecting = false;
        if (this.socket) {
          this.socket.removeAllListeners();
          this.socket.disconnect();
          this.socket = null;
        }
        reject(new Error('Connection timeout - server did not respond'));
      }, 10000);

      this.connectionTimer = connectionTimeout;

      const target = liveConnectionTarget();
      this.socket = io(target.origin, {
        ...target.options,
        reconnection: true,
        reconnectionDelay: this.reconnectDelay,
        reconnectionDelayMax: 30000,       // Cap backoff at 30s
        // For as long as it takes: a server restart or an upgrade can be
        // down for minutes, and giving up after about 30 seconds left every
        // table waiting for someone to press Retry.
        reconnectionAttempts: Infinity,
        // Jitter (±50%) so a fleet of clients dropped at the same moment
        // doesn't all hit the server in lockstep — prevents thundering herd
        // after a backend restart or transient hosting hiccup.
        randomizationFactor: 0.5,
      });

      // Before every listener: the walls and lights the server leaves out of
      // a map because this page has them (`keepsWalls` below) are put back,
      // so nothing else of the page knows of it.
      this.socket.on('map.changed', fillKeptWalls());

      // Re-attach application listeners to the new socket. Without this every
      // component subscription registered before a reconnect is lost — see the
      // note on `listeners` above.
      this.reattachListeners();
      for (const callback of this.createdCallbacks) callback(this.socket);

      // Set up authenticated listener FIRST (before any events can fire)
      this.socket.on('authenticated', () => {
        clearTimeout(connectionTimeout);
        this.isConnecting = false;
        // Only a socket that has joined counts as working. Resetting on the
        // transport's own connect let a server that closes every socket
        // before it joins be retried for ever.
        this.reconnectAttempts = 0;
        this.signInChecks = 0;
        this.refusedRetries = 0;
        this.joined = true;
        this.joinedAs = this.socket?.id;
        pageSocket.id = this.joinedAs;
        resolve();
      });

      // Backend ready — emit authenticate once we know the server is listening
      this.socket.on('connected', () => {
        if (!this.socket) {
          console.error('[Socket] Socket is null in connected handler');
          clearTimeout(connectionTimeout);
          this.isConnecting = false;
          reject(new Error('Socket is null in connected handler'));
          return;
        }

        this.socket.emit('authenticate', { campaignId, keepsWalls: true });
      });

      // Connection error
      this.socket.on('connect_error', (error) => {
        // Logged whole: socket.io's error carries no request, and its transport
        // detail is what shows a proxy that does not pass the socket through.
        console.error('[Socket] Connection error:', error);
        clearTimeout(connectionTimeout);
        this.isConnecting = false;
        reject(error);
      });

      // Disconnected
      this.socket.on('disconnect', (reason) => {
        if (reason !== 'io server disconnect') return;
        // Told why first: there is nothing to reconnect to or to ask about.
        if (this.accessRevoked) return;
        // Server disconnected us. If it no longer accepts the sign-in,
        // another socket would only be refused again: ask the REST API,
        // whose answer to an ended sign-in sends the user to sign in.
        if (this.signInRefused) {
          this.signInRefused = false;
          void this.checkSignIn();
          return;
        }
        // Refused before it joined (too many tabs open, say): the server is
        // up and said no, so only a few more tries. Closed after joining, as
        // a restart does: for as long as it takes.
        this.reconnect(this.refusedBeforeJoin);
      });

      // socket.io's own reconnecting is reported on the manager
      // (this.socket.io), where WebSocketContext listens; `authenticated`
      // above resets the count on every rejoin.

      // The connection's access has ended, with the reason: the page shows
      // it (useAccessRevoked), and the disconnect that may follow is final.
      // A join refused because the user is not a member or the campaign is
      // gone is answered this way too, and ends the connect under way.
      this.socket.on('campaign.access.revoked', (revoked: AccessRevoked) => {
        this.accessRevoked = true;
        if (this.joined) return;
        clearTimeout(connectionTimeout);
        this.isConnecting = false;
        reject(new Error(revoked.message));
      });

      // Error events from server
      this.socket.on('error', (error) => {
        // The server's own `{ message }`, logged whole.
        console.error('[Socket] Server error event:', error);
        if (isSignInRefusal(error)) this.signInRefused = true;
        if (!this.joined) this.refusedBeforeJoin = true;
        clearTimeout(connectionTimeout);
        this.isConnecting = false;
        reject(error);
      });
    });
  }

  /**
   * The server refused the sign-in on a socket. The REST client redirects on
   * a 401 (to sign in) or a required password change, so any authenticated
   * request settles it; if the request succeeds, the sign-in is still good
   * and the refusal was momentary, so reconnect as usual.
   */
  private async checkSignIn(): Promise<void> {
    try {
      await api.listCampaigns();
    } catch (error) {
      // Signed out or held for a password change: the API client sends the
      // page to sign in, and there is nothing to reconnect to. Anything else
      // (the network, a server that could not read its sessions) says nothing
      // about the sign-in, so ask again after a while, within the attempts.
      const status = apiErrorStatus(error);
      if (status === 401 || status === 403) return;
      if (this.signInChecks >= this.maxReconnectAttempts) return;
      const delay = Math.min(this.reconnectDelay * Math.pow(2, this.signInChecks), 30000);
      this.signInChecks++;
      setTimeout(() => { void this.checkSignIn(); }, delay);
      return;
    }
    // The checks have attempts of their own, so a run the network cut short
    // still leaves the reconnect its own. Each reconnect spends one of those,
    // so a socket refused every time while the REST API takes the same
    // sign-in (a proxy dropping the cookie on /socket.io) still stops.
    this.signInChecks = 0;
    this.reconnect(true);
  }

  /** Call `callback` whenever this client has replaced its socket on its own; returns the unsubscribe. */
  onRebuilt(callback: () => void): () => void {
    this.rebuiltCallbacks.add(callback);
    return () => { this.rebuiltCallbacks.delete(callback); };
  }

  /** Call `callback` with every socket this client builds, as it is built; returns the unsubscribe. */
  onCreated(callback: (socket: Socket) => void): () => void {
    this.createdCallbacks.add(callback);
    return () => { this.createdCallbacks.delete(callback); };
  }

  /**
   * Build a new socket after the server closed the last one, waiting longer
   * each time up to 30 seconds. After a refusal (`refused`) only a few times
   * in a row; otherwise for as long as it takes: a socket that gets no answer
   * is thrown away by connect's timeout and another is built, while one
   * socket.io is still retrying by itself is left to it.
   */
  private reconnect(refused = false) {
    if (!this.campaignId) return;
    if (refused) {
      if (this.refusedRetries >= this.maxReconnectAttempts) {
        console.error('[Socket] The server keeps refusing this connection; not trying again');
        return;
      }
      this.refusedRetries++;
    }

    // Exponential backoff capped at 30s, plus up to 1s jitter to avoid lockstep retries.
    const backoff = Math.min(this.reconnectDelay * Math.pow(2, this.reconnectAttempts), 30000);
    const delay = backoff + Math.floor(Math.random() * 1000);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.reconnectAttempts++;
      if (this.campaignId) {
        this.connect(this.campaignId)
          .then(() => { for (const callback of this.rebuiltCallbacks) callback(); })
          .catch((error) => {
            console.error('[Socket] Reconnection error:', errorMessage(error));
            if (!this.socket && !this.accessRevoked) this.reconnect();
          });
      }
    }, delay);
  }

  disconnect() {
    if (this.socket) {
      this.socket.removeAllListeners();
      this.socket.disconnect();
      this.socket = null;
    }

    // Forget the campaign whether or not a socket is held: a connect that
    // timed out leaves none, and the reconnect loop that follows it carries on
    // for as long as a campaign is named. A connect that is abandoned must
    // not time out whatever is connected after it, either.
    this.campaignId = null;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    if (this.connectionTimer) clearTimeout(this.connectionTimer);
    this.connectionTimer = null;

    // Reset connection state to allow reconnection
    this.isConnecting = false;
  }

  /** Whether a connect() is under way and has not yet joined or failed. */
  isConnectInProgress(): boolean {
    return this.isConnecting;
  }

  isConnected(): boolean {
    return this.socket?.connected ?? false;
  }

  /** Whether the connection stands and has joined its campaign: what is sent now is taken as this member's. With `campaignId`, whether that campaign is the one. */
  isAtTable(campaignId?: string): boolean {
    return (campaignId === undefined || campaignId === this.campaignId) && this.isConnected() && !!this.joinedAs && this.socket?.id === this.joinedAs;
  }

  /** Whether the current socket has joined its campaign at least once. */
  hasJoined(): boolean {
    return this.joined;
  }

  /**
   * A refusal from the server: `{ message }`, for a request sent without an
   * acknowledgement. One sent with one is answered through it instead.
   */
  onServerRefusal(callback: EventCallback<{ message?: string }>) {
    this.addListener('error', callback);
  }

  // ============================================
  // Token Movement Events
  // ============================================

  emitTokenMoveStart(data: TokenMoveStartEvent) {
    this.socket?.emit('token.move.start', data);
  }

  /**
   * A drag's frame, volatile: dropped when it cannot be sent at once, as
   * while the connection is down, where socket.io would keep every frame
   * and send them all, ahead of the page's join, on reconnect. The pick-up
   * and the put-down are kept, so the token ends where it was put.
   */
  emitTokenMove(data: TokenMoveEvent) {
    this.socket?.volatile.emit('token.move', data);
  }

  emitTokenMoveEnd(data: TokenMoveEndEvent) {
    this.socket?.emit('token.move.end', data);
  }

  onTokenMoved(callback: EventCallback<TokenMovedEvent>) {
    this.addListener('token.moved', callback);
  }

  /** The DM's drop went past the creature's speed (a player reads why through `error`). */
  onTokenMoveRefused(callback: EventCallback<TokenMoveRefusedEvent>) {
    this.addListener('token.move.refused', callback);
  }

  // ============================================
  // Dice Rolling Events
  // ============================================

  /**
   * Roll at the table and wait for the server's answer: the stored roll's id,
   * or why it was refused. With no connection, or no answer in
   * ROLL_ANSWER_TIMEOUT_MS, it counts as not made.
   */
  rollDice(data: DiceRollEvent): Promise<DiceRollAck> {
    return this.offering(this.askFor<DiceRollAck>('dice.roll', data, ROLL_ANSWER_TIMEOUT_MS, "That roll didn't come back. Check your connection and try again."));
  }

  /** An attack's answer offers the piece its weapon fires, told as `ammo.offer` (hooks/useAmmoOffers.ts). */
  private offering<T extends { ok: boolean; ammo?: AmmoOffer; repeated?: true }>(asked: Promise<T>): Promise<T> {
    return asked.then((answer) => {
      if (answer.ammo && !answer.repeated) for (const callback of this.listeners.get('ammo.offer') ?? []) (callback as (offer: AmmoOffer) => void)(answer.ammo);
      return answer;
    });
  }

  onDiceRolled(callback: EventCallback<DiceRolledEvent>) {
    this.addListener('dice.rolled', callback);
  }

  onDiceRolledSecret(callback: EventCallback<DiceRolledSecretEvent>) {
    this.addListener('dice.rolled.secret', callback);
  }

  /**
   * A 5E character's feature (`featureIndex` as the sheet lists its features)
   * grants its die to `toCharacterId`, and wait for the answer: the die, and a
   * warning where the recipient already held one from that feature and giver.
   */
  grantDie(data: { fromCharacterId: string; toCharacterId: string } & ({ featureIndex: number; featureName: string } | { spell: string })): Promise<GrantDieAck> {
    return this.askFor<GrantDieAck>('character.die.grant', data, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  // The item events (item.*): the row is named too, so a list that moved meanwhile is refused.
  spendAmmo(data: { characterId: string; weaponIndex?: number; attack?: string; weaponName?: string; ammoIndex?: number; spend?: boolean; offerId?: string }): Promise<AmmoSpentAck> {
    return this.askFor<AmmoSpentAck>('item.ammo.spend', data, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  recoverAmmo(characterId: string): Promise<AmmoRecoveredAck> {
    return this.askFor<AmmoRecoveredAck>('item.ammo.recover', { characterId }, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  /** Use a healer's kit, an antitoxin or a healing potion on the character or the creature of `targetTokenId`, light a torch, a candle or a lamp, or coat `weapon` with an injury poison: the server counts the use. */
  applyItem(data: { characterId: string; /** Left out only to put out what the gear lit (`light: 'out'`). */ itemIndex?: number; itemName?: string; targetTokenId?: string; weapon?: string; /** A poison as the bonus action (Fast Hands). */ slot?: 'action' | 'bonus'; /** A hooded lantern, a torch, a candle or a lamp: how it is left (`hooded`: the lantern alone). */ light?: 'lit' | 'hooded' | 'out'; /** A healing potion's total, rolled with real dice. */ typed?: { total: number }; spend?: boolean; /** A weapon reloaded, or fire sprayed at `targetTokenId` (the house rule `firearms`). */ fire?: 'reload' | 'spray'; /** The same again after no answer came: nothing is counted twice. */ requestId?: string }): Promise<GearUsedAck> {
    return this.askFor<GearUsedAck>('item.use', data, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server. Check the inventory before you try again.');
  }

  /** The minutes each light of the character's gear still burns, none where the campaign counts no time; `item.burning` says them again as time passes. */
  burningLeft(characterId: string): Promise<ItemAck<{ left: Partial<Record<BurningLight, number>> }>> {
    return this.askFor('item.burning', { characterId }, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  /** The character's owner asks the DM what an item is; the answer is the same whatever it is. */
  askAboutItem(data: { characterId: string; inventoryIndex: number; name: string }): Promise<DoneAck> {
    return this.askFor<DoneAck>('item.identify.ask', data, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  /** A potion was drunk and is off the sheet: the server looks whether another may still work (the table rule `potionMixing`) and tells the DM alone. */
  potionDrunk(data: { characterId: string; itemName: string }): Promise<DoneAck> {
    return this.askFor<DoneAck>('item.drunk', data, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  /** Use a feature that heals (types/featureHeal.ts); a player may be asked back (`ask`) and send it again with `anyway` and a new `requestId`. */
  healByFeature(data: FeatureHealRequest): Promise<FeatureHealAck> {
    return this.askFor<FeatureHealAck>('feature.heal', data, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  /** Use a feature that works by a percentile roll (Divine Intervention): the server rolls and spends the use. */
  chanceByFeature(data: FeatureChanceRequest): Promise<FeatureChanceAck> {
    return this.askFor<FeatureChanceAck>('feature.chance', data, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  /** Use a feature whose effect says what it does (types/featureUse.ts): the server spends its price and its action and does it. */
  useFeature(data: FeatureUseRequest): Promise<FeatureUseAck> {
    return this.askFor<FeatureUseAck>('feature.use', data, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  /** Turn Undead, a paladin's Turn the Unholy or a feature's own turning (`feature`; `target` for one that turns one creature). Answered the same whatever stands there; `repeated`: a double press, nothing was done. */
  turnUndead(data: { mapId: string; tokenId: string; feature?: string; target?: string }): Promise<{ ok: true; repeated?: true; warning?: string } | { ok: false; error: string }> {
    return this.askFor<{ ok: true; repeated?: true; warning?: string }>('undead.turn', data, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  castFromItem(data: { characterId: string; itemIndex: number; itemName: string; spell: string; charges?: number; spend?: boolean }): Promise<ItemCastAck> {
    return this.askFor<ItemCastAck>('item.charges.cast', data, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  readScroll(data: { characterId: string; itemIndex: number; itemName: string; mode?: 'advantage' | 'disadvantage'; onClassList?: boolean; typed?: TypedRoll; byHand?: boolean; look?: boolean; roll?: { characterName?: string; tokenId?: string; mapId?: string; secret?: boolean } }): Promise<ScrollReadAck> {
    return this.askFor<ScrollReadAck>('item.scroll.read', data, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  /** Whose dice this page's player throws by hand (**Roll real dice**), all of them: the server asks for their saves. */
  emitDiceHand(characterIds: string[]): void {
    if (this.socket?.connected) this.socket.emit('dice.hand', { characterIds });
  }

  /** Clear the dice history for everyone (the GM's), and wait for the answer. */
  clearDiceHistory(): Promise<DoneAck> {
    return this.askFor<DoneAck>('dice.clearHistory', undefined, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  /**
   * Send an event with an acknowledgement and resolve with the server's
   * answer, or with a refusal saying `noAnswer` when none comes in time, or
   * at once with no connection.
   */
  private askFor<T extends { ok: boolean }>(event: string, data: unknown, timeoutMs: number, noAnswer: string): Promise<T | { ok: false; error: string; local?: true; unsent?: true }> {
    const socket = this.socket;
    // `local`: this refusal is not the server's (no connection, no answer), so a caller may offer a retry.
    if (!socket?.connected) return Promise.resolve({ ok: false, error: 'Not connected to server', local: true, unsent: true });
    return new Promise((resolve) => {
      const answered = (err: Error | null, answer?: T) => resolve(err || !answer ? { ok: false, error: noAnswer, local: true } : answer);
      if (data === undefined) socket.timeout(timeoutMs).emit(event, answered);
      else socket.timeout(timeoutMs).emit(event, data, answered);
    });
  }

  /**
   * askFor, for a request that was fire-and-forget: a refusal still reaches the
   * `error` listeners (TableRefusals' message), as the server's `error` event did
   * before the request waited for its answer. `quiet`: the caller says it where it was asked.
   */
  private askAndSayRefusal<T extends { ok: boolean }>(event: string, data: unknown, quiet = false): Promise<T | { ok: false; error: string }> {
    return this.askFor<T>(event, data, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.').then((answer) => {
      if (!quiet && !answer.ok && 'error' in answer) for (const callback of this.listeners.get('error') ?? []) (callback as (data: { message: string }) => void)({ message: answer.error as string });
      return answer;
    });
  }

  onDiceHistoryCleared(callback: EventCallback<void>) {
    this.addListener('dice.historyCleared', callback);
  }

  // ============================================
  // Presence
  // ============================================

  /**
   * Who is currently connected to the campaign.
   *
   * The server sends the full set on every join and leave rather than deltas,
   * so a missed event cannot leave the roster showing the wrong people. Note a
   * user may hold several sockets (two tabs) and appears once.
   */
  onPresenceState(callback: EventCallback<{ campaignId: string; onlineUserIds: string[] }>) {
    this.addListener('presence.state', callback);
  }

  /** Ask for the current set, for a view that mounted after the last push. */
  requestPresence() {
    this.socket?.emit('presence.request');
  }

  // ============================================
  // Chat Events
  // ============================================

  /**
   * Send a chat message and wait for the server's answer: the stored id, or
   * why it was refused. With no connection, or no answer in
   * CHAT_ANSWER_TIMEOUT_MS, it counts as not sent; a resend with the same
   * `clientId` cannot post it twice.
   */
  sendChatMessage(data: ChatMessageEvent): Promise<ChatMessageAck> {
    const socket = this.socket;
    if (!socket?.connected) return Promise.resolve({ ok: false, error: 'Not connected' });
    return new Promise((resolve) => {
      socket.timeout(CHAT_ANSWER_TIMEOUT_MS).emit('chat.message', data, (err: Error | null, answer?: ChatMessageAck) => {
        resolve(err || !answer ? { ok: false, error: 'No answer from the server.' } : answer);
      });
    });
  }

  onChatMessage(callback: EventCallback<ChatMessageBroadcast>) {
    this.addListener('chat.message', callback);
  }

  onChatSystem(callback: EventCallback<ChatSystemBroadcast>) {
    this.addListener('chat.system', callback);
  }

  // Gallery (Mistwarden, 2026-11-27): the list changed, or a picture was shown to this user.
  onGalleryChanged(callback: EventCallback<{ campaignId: string }>) {
    this.addListener('gallery.changed', callback);
  }

  /** The GM, and each member whose own list changed: read the campaign's documents again. Also sent to everyone when the GM shares, hides or deletes lore. */
  onDocumentsChanged(callback: EventCallback<{ campaignId: string }>) {
    this.addListener('documents.changed', callback);
  }

  onGalleryShown(callback: EventCallback<{ campaignId: string; picture: GalleryPicture }>) {
    this.addListener('gallery.shown', callback);
  }

  // ============================================
  // Map Events
  // ============================================

  onMapChanged(callback: EventCallback<{ mapId: string; mapData: CampaignMap; spiritVisible?: boolean }>) {
    this.addListener('map.changed', callback);
  }

  // ============================================
  // Session Events
  // ============================================

  onSessionStarted(callback: EventCallback<SessionStartedBroadcast>) {
    this.addListener('session.started', callback);
  }

  onSessionPaused(callback: EventCallback<SessionPausedBroadcast>) {
    this.addListener('session.paused', callback);
  }

  onSessionEnded(callback: EventCallback<{ message: string }>) {
    this.addListener('session.ended', callback);
  }

  onSessionResumed(callback: EventCallback<SessionStartedBroadcast>) {
    this.addListener('session.resumed', callback);
  }

  // ============================================
  // Vibe Tracker Events
  // ============================================

  emitVibeUpdate(data: VibeUpdateEvent) {
    this.socket?.emit('vibe.update', data);
  }

  onVibeUpdated(callback: EventCallback<VibeUpdatedBroadcast>) {
    this.addListener('vibe.updated', callback);
  }

  // ============================================
  // Spirit Layer Events
  // ============================================

  emitSpiritLayerToggle(data: SpiritLayerToggleEvent) {
    this.socket?.emit('spirit_layer.toggle', data);
  }

  emitSpiritLayerTokenToggle(mapId: string, tokenId: string, visible: boolean) {
    this.socket?.emit('spirit_layer.token.toggle', { mapId, tokenId, visible });
  }

  onSpiritLayerToggled(callback: EventCallback<SpiritLayerToggledBroadcast>) {
    this.addListener('spirit_layer.toggled', callback);
  }

  onSpiritLayerTokenToggled(callback: EventCallback<SpiritLayerTokenToggledBroadcast>) {
    this.addListener('spirit_layer.token.toggled', callback);
  }

  emitSpiritLayerStyleChange(style: string) {
    this.socket?.emit('spirit_layer.style_change', { style });
  }

  onSpiritLayerStyleChanged(callback: EventCallback<{ style: string }>) {
    this.addListener('spirit_layer.style_changed', callback);
  }

  // ============================================
  // Atmosphere Events
  // ============================================

  emitAtmosphereAudioSet(data: AtmosphereAudioSetEvent) {
    this.socket?.emit('atmosphere.audio.set', data);
  }

  onAtmosphereAudioUpdated(callback: EventCallback<AtmosphereAudioUpdatedBroadcast>) {
    this.addListener('atmosphere.audio.updated', callback);
  }

  /** The GM plays a playlist or works the player (Mistwarden). */
  emitAtmosphereControl(data: AtmosphereControlEvent) {
    this.socket?.emit('atmosphere.control', data);
  }

  /** Add to, take out of or reorder the music queue, or let players add (Mistwarden). */
  emitAtmosphereQueue(data: AtmosphereQueueEvent) {
    this.socket?.emit('atmosphere.queue', data);
  }

  /** This page's player reached the end of the track (or YouTube video) the table is on. */
  emitAtmosphereTrackEnded(data: { version: number; assetId: string } | { version: number; videoId: string }) {
    this.socket?.emit('atmosphere.track.ended', data);
  }

  /** Whether this page's sound is unlocked, for the GM's count of listeners. */
  emitAtmosphereListening(unlocked: boolean) {
    this.socket?.emit('atmosphere.listening', { unlocked });
  }

  /** Ask for the now-playing state and the server's clock (answered as atmosphere.state). */
  emitAtmosphereStateRequest() {
    this.socket?.emit('atmosphere.state.request');
  }

  onAtmosphereState(callback: EventCallback<AtmosphereStateBroadcast>) {
    this.addListener('atmosphere.state', callback);
  }

  onAtmosphereListeners(callback: EventCallback<AtmosphereListenersBroadcast>) {
    this.addListener('atmosphere.listeners', callback);
  }

  // ============================================
  // Character HP
  // ============================================

  emitCharacterHpUpdate(data: CharacterHpUpdateEvent) {
    this.socket?.emit('character.hp.update', data);
  }

  /** The same change with the server's answer, for a caller that says it or spends for it: `regained`, what a healing gave (an older server says none); a refusal's reason comes on the `error` event too. `local`: no answer came, so the change may have been made. */
  changeCharacterHp(data: CharacterHpUpdateEvent): Promise<{ ok: true; regained?: number } | { ok: false; error: string; local?: true }> {
    return this.askFor<{ ok: true; regained?: number }>('character.hp.update', data, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server. Check the sheet before you try again.');
  }

  /** The character takes these temporary hit points in place of any it has. */
  emitCharacterTemporaryHp(data: CharacterTemporaryHpEvent) {
    this.socket?.emit('character.hp.temporary', data);
  }

  onCharacterHpUpdated(callback: EventCallback<CharacterHpUpdatedBroadcast>) {
    this.addListener('character.hp.updated', callback);
  }

  /** A 5E character at 0 hit points makes a death save: the server rolls the d20, or takes `result`, the one rolled by hand. */
  emitDeathSaveRoll(data: { characterId: string; result?: number }) {
    this.socket?.emit('deathSave.roll', data);
  }

  /** Applies a death save outcome the server proposed in suggest mode. */
  emitDeathSaveAccept(data: { characterId: string; proposalId: string }) {
    this.socket?.emit('deathSave.accept', data);
  }

  /** Asks for the character's open death save proposals, answered as `deathSave.proposals` (owner or GM). */
  emitDeathSaveProposalsRequest(data: { characterId: string }) {
    this.socket?.emit('deathSave.proposals.request', data);
  }

  /** Declines an open death save proposal: dropped unapplied, for the owner and the GM alike. */
  emitDeathSaveDismiss(data: { characterId: string; proposalId: string }) {
    this.socket?.emit('deathSave.dismiss', data);
  }

  /** A fortune die turns the failed death save just rolled (owner or GM); the server says where it cannot. */
  emitTurnDeathSave(characterId: string) {
    return this.askFor<{ ok: true; left: number }>('deathSave.turn', { characterId }, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  /** Keeps what the sheet's own hit point change proposes in suggest mode, as the server keeps its own. */
  emitDeathSavePropose(data: { characterId: string; reason: 'damage' | 'critical' | 'healed' }) {
    this.socket?.emit('deathSave.propose', data);
  }

  /** Rolls the oldest concentration save the character owes, on the server; said back as `concentration.result`. */
  emitConcentrationRoll(data: { characterId: string; mode?: 'normal' | 'advantage' | 'disadvantage'; tokenId?: string; mapId?: string; secret?: boolean }) {
    this.socket?.emit('concentration.roll', data);
  }

  /** Takes the oldest concentration save owed off unrolled; `offer`: the failed one offered, and no other. */
  emitConcentrationDismiss(data: { characterId: string; offer?: true }) {
    this.socket?.emit('concentration.dismiss', data);
  }

  // ============================================
  // Effects at the table
  // ============================================

  /** Put an effect on characters or tokens (the Apply effect dialog): answered with the rows in force and those held for the GM; the state follows as `effects.state`. */
  emitEffectApply(request: EffectApplyRequest): Promise<EffectApplyAck> {
    return this.askFor<EffectApplyAck>('effect.apply', request, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  /** A lasting change on a character, the DM's (the Lasting change window, the choice after a restoring cast). */
  emitLastingGive(request: { characterId: string; change: LastingChange; source: string; ends: LastingEnd }): Promise<LastingGiveAck> {
    return this.askFor<LastingGiveAck>('character.lasting.give', request, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  emitLastingEnd(request: { characterId: string; id?: string; ids?: string[]; by?: LastingSpell; eventId?: string }): Promise<LastingEndAck> {
    return this.askFor<LastingEndAck>('character.lasting.end', request, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  /** Hand back a creature an effect gave this member control of (or, for the GM, any); the effect stays. */
  emitEffectGiveBack(id: string): Promise<EffectGiveBackAck> {
    return this.askFor<EffectGiveBackAck>('effect.giveBack', { id }, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  /** Dispel Magic on one spell effect: answered with whether it ended and the check rolled; the new state comes as `effects.state`. */
  emitEffectDispel(data: EffectDispelRequest): Promise<EffectDispelAck> {
    return this.askFor<EffectDispelAck>('effect.dispel', data, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  /** End an effect, or decline a proposal; the new state comes as `effects.state`. Resolves once the server answered, so a button can wait. */
  emitEffectEnd(id: string, /** Take a feature's state back, with its use and its action. */ undo?: true, /** The caller says a refusal itself. */ quiet = false): Promise<DoneAck | { ok: false; error: string }> {
    return this.askAndSayRefusal<DoneAck>('effect.end', { id, ...(undo && { undo }) }, quiet);
  }

  /** End the rage a character's sheet keeps by hand; it has no effect at the table. */
  endSheetRage(characterId: string): Promise<DoneAck | { ok: false; error: string }> {
    return this.askAndSayRefusal<DoneAck>('effect.end', { id: 'sheet:rage', characterId });
  }

  /** The GM puts a player's proposed effect in force. Resolves once the server answered. */
  emitEffectAccept(id: string): Promise<DoneAck | { ok: false; error: string }> {
    return this.askAndSayRefusal<DoneAck>('effect.accept', { id });
  }

  /** The GM marks an effect DM only, or shows it to the table again. */
  emitEffectHide(id: string, hidden: boolean) {
    this.socket?.emit('effect.hide', { id, hidden });
  }

  /** What pauses in each area where no magic works, for the GM; `antimagic.state` brings the same when it changes. */
  emitAntimagicList(): Promise<AntimagicListAck> {
    return this.askFor<AntimagicListAck>('antimagic.list', {}, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  /** The GM says that a creature acted against its geas: 5d10 psychic damage, once in 24 hours. */
  emitEffectDefied(id: string): Promise<EffectDefiedAck> {
    return this.askFor<EffectDefiedAck>('effect.defied', { id }, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  /** Move an effect's mark (Hunter's Mark) to another creature; the new state comes as `effects.state`. */
  emitEffectMark(id: string, target: CreatureRef): Promise<EffectMarkAck> {
    return this.askFor<EffectMarkAck>('effect.mark', { id, target }, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  /** The GM deals typed damage to a token without a sheet: answered with its hit points and what its defenses did. */
  emitTokenDamage(data: TokenDamageRequest): Promise<TokenDamageAck> {
    return this.askFor<TokenDamageAck>('token.damage', data, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  /** A hit on a token: the GM is told its defenses; a player only the damage, unless the campaign shows them defenses. */
  onTokenDamaged(callback: EventCallback<TokenDamagedEvent>) {
    this.addListener('token.damaged', callback);
  }

  /** A character's hit brought a creature to 0 hit points (the GM and the attacker's owner are told). */
  onCreatureReducedToZero(callback: EventCallback<ReducedToZeroEvent>) {
    this.addListener('creature.reducedToZero', callback);
  }

    /** The GM lets time pass: minutes, or a rest. */
  async emitTimePass(request: TimePassRequest): Promise<{ ok: true; /** With a rest: how many characters were sent a rest card. */ offered?: number; /** A night that was broken off. */ night?: NightView } | { ok: false; error: string; /** It asks whether to go on: say it again with `anyway`. */ anyway?: true }> {
    const answer = await this.askFor<{ ok: true; offered?: number; night?: NightView } | { ok: false; error: string; anyway?: true }>('time.pass', request, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
    // A question is the window's to ask, not an error.
    if (!answer.ok && !('anyway' in answer)) for (const callback of this.listeners.get('error') ?? []) (callback as (data: { message: string }) => void)({ message: (answer as { error: string }).error });
    return answer;
  }

  // What happened before a fight (types/beforeFight.ts); the DM's alone.
  onRestNight(callback: EventCallback<RestNightEvent>) { this.addListener('rest.night', callback); }
  onTravelPace(callback: EventCallback<TravelPaceEvent>) { this.addListener('travel.pace', callback); }
  onStealthHiding(callback: EventCallback<StealthHidingEvent>) { this.addListener('stealth.hiding', callback); }

  /** Wake one who sleeps in a broken night, by a creature beside it where a player asks; or the DM ends that night. */
  wake(data: RestWakeEvent): Promise<RestWakeAck> {
    return this.askFor<RestWakeAck>('rest.wake', data, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  clearTravelPace(): Promise<TravelPaceClearAck> {
    return this.askFor<TravelPaceClearAck>('travel.pace.clear', {}, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  /** The DM puts a disease, a poison or a madness on creatures; answered with what became of each. */
  applyAffliction(request: AfflictionApplyRequest): Promise<AfflictionApplyAck> {
    return this.askFor<AfflictionApplyAck>('affliction.apply', request, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  /** The DM steps one creature's affliction on: a rest, or the next save, which the server rolls. */
  advanceAffliction(request: AfflictionAdvanceRequest): Promise<AfflictionAdvanceAck> {
    return this.askFor<AfflictionAdvanceAck>('affliction.advance', request, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  /** The DM marks a creature as out of breath: an effect counts its last rounds. */
  markOutOfBreath(tokenId: string): Promise<BreathOutAck> {
    return this.askFor<BreathOutAck>('breath.out', { tokenId }, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  /** The DM lands a fall, lets a creature fall or takes a fall back. */
  fall(request: TokenFallRequest): Promise<TokenFallAck> {
    return this.askFor<TokenFallAck>('token.fall', request, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  /** The DM brings a rider off its mount, asks it for the save to stay on, or puts one back. */
  unseat(request: TokenUnseatRequest): Promise<DoneAck> {
    return this.askFor<DoneAck>('token.unseat', request, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  /** The DM says sunlight, running water or a stake befalls a creature; answered with what it did. */
  setOffWeakness(request: WeaknessRequest): Promise<WeaknessAck> {
    return this.askFor<WeaknessAck>('undead.weakness', request, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  /** The DM says which creature a Charmed or Frightened set by hand comes from; it comes back as a DM-only effect. */
  setConditionSource(request: ConditionSourceRequest): Promise<DoneAck> {
    return this.askFor<DoneAck>('condition.source', request, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  emitEffectsRequestState() {
    this.socket?.emit('effects.request_state');
  }

  onEffectsState(callback: EventCallback<EffectsStateEvent>) {
    this.addListener('effects.state', callback);
  }

  onLastingOffer(callback: EventCallback<LastingOffer>) {
    this.addListener('character.lasting.offer', callback);
  }

  onLastingClosed(callback: EventCallback<LastingClosed>) {
    this.addListener('character.lasting.closed', callback);
  }

  /** What a turn hook of an effect says: sent to the GM and the target's owner. */
  onEffectHook(callback: EventCallback<EffectHookEvent>) {
    this.addListener('effect.hook', callback);
  }

  /** Their turn began at 0 hit points: sent to the character's owner and the GM. */
  onDeathSavePrompt(callback: EventCallback<DeathSavePromptEvent>) {
    this.addListener('deathSave.prompt', callback);
  }

  /**
   * The GM seat moved. Everyone in the campaign hears this, because everyone's
   * view of who may do what changes with it — not just the two people involved.
   */
  onGmTransferred(callback: EventCallback<GmTransferredBroadcast>) {
    this.addListener('campaign.gm.transferred', callback);
  }

  /**
   * A member's role changed. Everyone in the campaign hears it: the member's
   * own page has to change its controls, and everyone else's roster its list.
   */
  onMemberRoleChanged(callback: EventCallback<MemberRoleChangedBroadcast>) {
    this.addListener('campaign.role.changed', callback);
  }

  /**
   * Spend one hit die. The roll goes through rollDice like any other; this
   * is only the decrement, which the server applies so the count cannot be
   * kept up by a client that declines to send it.
   */
  emitHitDiceSpend(data: HitDiceSpendEvent): Promise<DoneAck | { ok: false; error: string }> {
    return this.askAndSayRefusal<DoneAck>('character.hitdice.spend', data);
  }

  // ============================================
  // Initiative Tracker Events
  // ============================================

  emitInitiativeAdd(data: InitiativeAddEvent) {
    this.socket?.emit('initiative.add', data);
  }

  emitInitiativeRemove(data: InitiativeRemoveEvent) {
    this.socket?.emit('initiative.remove', data);
  }

  emitInitiativeSet(data: InitiativeSetEvent) {
    this.socket?.emit('initiative.set', data);
  }

  emitInitiativeRoll(data: InitiativeRollEvent) {
    this.socket?.emit('initiative.roll', data);
  }

  /** The DM rolls for several tokens of a map at once, identical creatures together; the order comes as `initiative.state`. `unsetOnly` leaves a value that is there already. */
  rollInitiativeGroup(data: { mapId: string; tokenIds: string[]; unsetOnly?: true }): Promise<GroupRollAck> {
    return this.askFor<GroupRollAck>('initiative.rollGroup', data, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  /** GM: who notices no opponent as the fight starts, by Stealth and passive Perception. It only answers: nothing is marked. */
  suggestSurprise(): Promise<SurpriseSuggestAck> {
    return this.askFor<SurpriseSuggestAck>('surprise.suggest', {}, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  /** GM: each hidden creature's Stealth total against the passive Perception of its opponents on the map shown. */
  compareStealth(): Promise<StealthCompareAck> {
    return this.askFor<StealthCompareAck>('stealth.compare', {}, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  /** Forget one creature's Stealth total, or for the DM without a token every one. */
  clearStealth(tokenId?: string): Promise<DoneAck> {
    return this.askFor<DoneAck>('stealth.clear', { ...(tokenId && { tokenId }) }, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  /** The DM asks every player's character on the map shown for Stealth; each answers the card of any asked check. */
  askPartyStealth(): Promise<DoneAck> {
    return this.askFor<DoneAck>('stealth.ask.party', {}, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  /** The DM forgets the totals of the party's side on the map shown. */
  stopPartyStealth(): Promise<DoneAck> {
    return this.askFor<DoneAck>('stealth.clear', { party: true }, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  /** The DM rolls Stealth for several creatures, each its own roll. */
  rollStealthGroup(tokenIds: string[]): Promise<StealthRollGroupAck> {
    return this.askFor<StealthRollGroupAck>('stealth.roll.group', { tokenIds }, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  /** GM: the regional effects of the lairs on a map, with what each lets roll; nothing said on a refusal (a read). */
  getRegionalLairs(mapId: string): Promise<({ ok: true } & Pick<RegionalLairsEvent, 'lairs'>) | { ok: false; error: string }> {
    return this.askFor<{ ok: true } & Pick<RegionalLairsEvent, 'lairs'>>('lair.regional.get', { mapId }, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  /** GM: roll what a regional effect names, in secret. */
  rollRegionalEffect(request: RegionalRollRequest): Promise<RegionalRolled | { ok: false; error: string }> {
    return this.askFor<RegionalRolled>('lair.regional.roll', request, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  onRegionalLairs(callback: EventCallback<RegionalLairsEvent>) {
    this.addListener('lair.regional', callback);
  }

  /** The DM says that a creature of the order is in its lair, or is not (the DMs' `initiative.state` has it); with `mapId` that the scene is its lair, in a fight or not. */
  setInLair(data: { tokenId: string; inLair: boolean; mapId?: string }): Promise<DoneAck> {
    return this.askFor<DoneAck>('initiative.lair.set', data, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  emitInitiativeReorder(data: InitiativeReorderEvent) {
    this.socket?.emit('initiative.reorder', data);
  }

  emitInitiativeStart(data: InitiativeStartEvent = {}) {
    this.socket?.emit('initiative.start', data);
  }

  /**
   * Pass the turn; with `turnId`, only while that turn is the one now, so a double click passes one. Refused with
   * TURN_CARDS_OPEN while a reaction card of the turn is open (said to no `error` listener: the GM is asked instead);
   * `skipCards` closes those cards as Skip and passes.
   */
  emitInitiativeNext(turnId?: string, skipCards = false): Promise<TurnPassAnswer> {
    return this.askTurnPass('initiative.next', { ...(turnId && { turnId }), ...(skipCards && { skipCards }) });
  }

  /** The GM's Previous turn: the marker goes one combatant back and nothing is undone. Guarded and refused as Next is; the fight's first turn has none before it. */
  emitInitiativePrevious(turnId?: string, skipCards = false): Promise<TurnPassAnswer> {
    return this.askTurnPass('initiative.previous', { ...(turnId && { turnId }), ...(skipCards && { skipCards }) });
  }

  /** The GM's Next round: the acting turn ends, the next round starts at the top of the order. Refused as Next is. */
  emitInitiativeNextRound(turnId?: string, skipCards = false): Promise<TurnPassAnswer> {
    return this.askTurnPass('initiative.nextRound', { ...(turnId && { turnId }), ...(skipCards && { skipCards }) });
  }

  private askTurnPass(event: string, data: Record<string, unknown>): Promise<TurnPassAnswer> {
    // Next round passes every turn left before it answers: a minute, not a roll's ten seconds.
    return this.askFor<{ ok: true; advanced?: boolean }>(event, data, 60_000, 'No answer from the server.').then((answer) => {
      if (!answer.ok && 'error' in answer && answer.error !== TURN_CARDS_OPEN) for (const callback of this.listeners.get('error') ?? []) (callback as (data: { message: string }) => void)({ message: answer.error });
      return answer;
    });
  }

  /**
   * End the acting combatant's turn: the GM's, or the player's who controls its token. Resolves with the server's
   * answer (`advanced` false: the turn had passed already), or a refusal when none comes in time; a refusal also
   * reaches the `error` listeners, so the table says why.
   */
  emitInitiativeEndTurn(data: InitiativeEndTurnEvent): Promise<{ ok: true; advanced?: boolean } | { ok: false; error: string }> {
    return this.askAndSayRefusal<{ ok: true; advanced?: boolean }>('initiative.endTurn', { ...data, ...diceOfToken(data.tokenId) });
  }

  emitInitiativeEnd() {
    this.socket?.emit('initiative.end');
  }

  emitInitiativeRequestState() {
    this.socket?.emit('initiative.request_state');
  }

  onInitiativeState(callback: EventCallback<CombatState>) {
    this.addListener('initiative.state', callback);
  }

  // ============================================
  // A chase (types/chase.ts); up to `chase.end` the DM's alone
  // ============================================

  onChaseState(callback: EventCallback<ChaseStateEvent>) { this.addListener('chase.state', callback); }
  /** The chase as it is, answered with `chase.state`. */
  requestChaseState(): void { this.socket?.emit('chase.request_state'); }
  startChase(data: ChaseStartRequest) { return this.askFor<ChaseAck<{ id: string }>>('chase.start', data, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.'); }
  addToChase(data: ChaseAddRequest) { return this.askFor<ChaseAck>('chase.add', data, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.'); }
  removeFromChase(data: ChaseOneRequest) { return this.askFor<ChaseAck>('chase.remove', data, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.'); }
  editChase(data: ChaseEditRequest) { return this.askFor<ChaseAck>('chase.edit', data, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.'); }
  rollChaseComplication(data: ChaseComplicationRequest) { return this.askFor<ChaseAck<{ text: string; roll: number; stepId: string | null }>>('chase.complication', data, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.'); }
  tryChaseEscape(data: ChaseOneRequest) { return this.askFor<ChaseAck>('chase.escape', data, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.'); }
  settleChaseStep(data: ChaseSettleRequest) { return this.askFor<ChaseAck>('chase.settle', data, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.'); }
  endChase(data: ChaseEndRequest) { return this.askFor<ChaseAck<{ started?: boolean; without?: string[] }>>('chase.end', data, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.'); }
  moveInChase(data: ChaseMoveRequest) { return this.askFor<ChaseAck<{ feet: number; feetLeft: number | null; warning?: string }>>('chase.move', data, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.'); }
  endChaseTurn(data: ChaseEndTurnRequest) { return this.askFor<ChaseAck<{ advanced: boolean }>>('chase.endTurn', data, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.'); }
  searchInChase(data: ChaseSearchRequest) { return this.askFor<ChaseAck<{ total: number }>>('chase.search', data, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.'); }
  rollChaseInitiative(data: ChaseInitiativeRequest) { return this.askFor<ChaseAck<{ total: number }>>('chase.initiative', data, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.'); }
  undoChase(data: { stepsLeft?: number }) { return this.askFor<ChaseAck<{ undone: string; warning?: string }>>('chase.undo', data, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.'); }

  // ============================================
  // An encounter in sight and the players' initiative (types/encounters.ts); all but `initiative.ask` is the DM's alone
  // ============================================

  onEncounterSpotted(callback: EventCallback<EncounterSpottedEvent>) { this.addListener('encounter.spotted', callback); }
  onEncounterNear(callback: EventCallback<EncounterNearEvent>) { this.addListener('encounter.near', callback); }
  onEncounterAttack(callback: EventCallback<EncounterAttackEvent>) { this.addListener('encounter.attack', callback); }
  onEncounterClosed(callback: EventCallback<EncounterClosedEvent>) { this.addListener('encounter.closed', callback); }
  onInitiativeAsk(callback: EventCallback<InitiativeAskEvent>) { this.addListener('initiative.ask', callback); }
  onInitiativeMissing(callback: EventCallback<InitiativeMissingEvent>) { this.addListener('initiative.missing', callback); }

  /** Start combat from the card that waits for the rolls, refused once a fight runs, answered so that it is busy meanwhile. */
  startPreparedCombat(): Promise<EncounterResetAck> {
    return this.askFor<EncounterResetAck>('initiative.start', { beforeStart: true }, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  /** Its Call it off: empties the order, refused once the fight runs. */
  callOffInitiative(): Promise<EncounterResetAck> {
    return this.askFor<EncounterResetAck>('initiative.end', { beforeStart: true }, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  /** Make the fight ready: show, add, mark, roll and ask in one step; what did not work is in `failed`. */
  startEncounter(data: EncounterStartEvent): Promise<EncounterStartAck> {
    return this.askFor<EncounterStartAck>('encounter.start', data, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  /** The same for creatures that come into the fight that runs: they roll at once, nobody is asked. */
  joinEncounter(data: EncounterStartEvent): Promise<EncounterStartAck> {
    return this.askFor<EncounterStartAck>('encounter.join', data, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  dismissEncounter(data: EncounterDismissEvent): Promise<EncounterDismissAck> {
    return this.askFor<EncounterDismissAck>('encounter.dismiss', data, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  /** Forget what was told and look at the map anew: a dismissed encounter still in sight comes back. */
  resetEncounters(): Promise<EncounterResetAck> {
    return this.askFor<EncounterResetAck>('encounter.reset', {}, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  // ============================================
  // Turn economy, contests and reactions (types/economy.ts)
  // ============================================

  /** Take a standard action for a token in the fight; the new economy also comes in `initiative.state`. */
  takeStandardAction(data: EconomyUseRequest): Promise<EconomyAck> {
    return this.askFor<EconomyAck>('economy.use', { ...data, ...diceOfToken(data.tokenId) }, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  /** Change equipment in a fight; the server reads the cost from the campaign and marks it on the creature's turn (types/economy.ts EconomyEquipRequest). */
  equipChange(request: EconomyEquipRequest): Promise<EconomyEquipAck> {
    return this.askFor<EconomyEquipAck>('economy.equip', request, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  /** Change a token's economy by hand (a chip tapped back). */
  setEconomy(data: EconomySetRequest): Promise<EconomyAck> {
    return this.askFor<EconomyAck>('economy.set', data, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  /** Real dice: what the server would roll for a check, for the number window; the same request with `typed` then makes it. */
  askThrow(event: 'stealth.roll' | 'effect.escape' | 'effect.dispel' | 'door.try', data: object): Promise<AskedThrow> {
    return this.askFor<Extract<AskedThrow, { ok: true }>>(event, { ...data, ask: true }, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  /** A token's Medicine check on a fallen one, rolled on the server, which makes a dying character stable on a success (`firstAid`). */
  rollFirstAid(data: { tokenId: string; targetTokenId: string; mode?: 'advantage' | 'disadvantage' }): Promise<{ ok: true; total: number; firstAid?: 'stable' | 'failed' | 'outOfReach' } | { ok: false; error: string }> {
    return this.askFor<{ ok: true; total: number; firstAid?: 'stable' | 'failed' | 'outOfReach' }>('check.roll', { ...data, skill: 'medicine' }, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  /** Hide: a token's Dexterity (Stealth) check, rolled on the server, secret, its total kept there. */
  rollStealth(data: { tokenId: string; mode?: 'advantage' | 'disadvantage'; typed?: TypedRoll }): Promise<{ ok: true; tokenId: string; total: number; rollId: string } | { ok: false; error: string }> {
    return this.askFor<{ ok: true; tokenId: string; total: number; rollId: string }>('stealth.roll', data, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  /** Grapple or Shove: the contest then comes as `contest.state` to the DM and both tokens' players. */
  startContest(data: ContestStartRequest): Promise<ContestAck> {
    return this.askFor<ContestAck>('contest.start', data, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  /** A creature spends its action on the check that frees it from an effect or a grapple; the server rolls, and a success ends the effect. */
  escapeEffect(data: { effectId: string; tokenId: string; requestId: string; typed?: TypedRoll }): Promise<EscapeAck> {
    return this.askFor<EscapeAck>('effect.escape', data, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  /** One side's check, rolled on the server and logged as any roll. */
  rollContest(data: ContestRollRequest): Promise<ContestAck> {
    return this.askFor<ContestAck>('contest.roll', data, ROLL_ANSWER_TIMEOUT_MS, "That roll didn't come back. Check your connection and try again.");
  }

  /** Answer a reaction card: `use` spends the reaction, `skip` lets it pass. An event card's `use` names its pick (`ReactionOffer.options`): `option`, a spell's `slotLevel`, and as `typed` the new total of a save it asks for, or what an option's `dice` came to on the table. */
  resolveReaction(id: string, choice: 'use' | 'skip', pick?: { option?: string; slotLevel?: number; typed?: TypedRoll }): Promise<DoneAck> {
    return this.askFor<DoneAck>('reaction.resolve', { id, choice, ...pick }, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  /** The DM says a token's readied trigger happened: its player gets the reaction card. */
  fireReady(tokenId: string): Promise<ReadyFireAck> {
    return this.askFor<ReadyFireAck>('ready.fire', { tokenId }, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  /** Ask again for the open cards and contests after a (re)join: they come as `reaction.offer` and `contest.state`. */
  emitReactionsRequestState() {
    this.socket?.emit('reactions.request_state');
  }

  onContestState(callback: EventCallback<Contest>) {
    this.addListener('contest.state', callback);
  }

  onReactionOffer(callback: EventCallback<ReactionOffer>) {
    this.addListener('reaction.offer', callback);
  }

  onReactionResolved(callback: EventCallback<ReactionResolved>) {
    this.addListener('reaction.resolved', callback);
  }

  // ============================================
  // The table's other cards (types/tableCards.ts), kept in stores/tableCardsStore.ts. A refusal is the caller's to say.
  // ============================================

  /** GM: ask creatures for an ability check, a skill check or a saving throw; it comes back as `check.state`, to their players as `check.prompt`. */
  requestCheck(request: CheckRequest): Promise<CheckRequestAck> {
    return this.askFor<Extract<CheckRequestAck, { ok: true }>>('check.request', request, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  /** Roll one creature's check on the server, or with `face`, the d20 rolled at the table. */
  answerCheck(answer: CheckAnswer): Promise<CheckAnswerAck> {
    return this.askFor<Extract<CheckAnswerAck, { ok: true }>>('check.answer', answer, ROLL_ANSWER_TIMEOUT_MS, "That roll didn't come back. Check your connection and try again.");
  }

  /** GM: end a request with what was rolled, or withdraw it. */
  closeCheck(requestId: string, withdraw = false): Promise<DoneAck> {
    return this.askFor<DoneAck>('check.close', { requestId, ...(withdraw && { withdraw }) }, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  onCheckPrompt(callback: EventCallback<CheckPrompt>) {
    this.addListener('check.prompt', callback);
  }

  /** One of this player's creatures is answered for (by them or the DM). */
  onCheckAnswered(callback: EventCallback<{ requestId: string; creatureId: string }>) {
    this.addListener('check.answered', callback);
  }

  /** The request is over for this player. */
  onCheckOver(callback: EventCallback<{ requestId: string; withdrawn?: true }>) {
    this.addListener('check.over', callback);
  }

  /** The DM's rest, for a character of this player: one card a character, its sheet takes the rest. */
  onRestOffer(callback: EventCallback<RestOffer>) {
    this.addListener('rest.offer', callback);
  }

  /** The card is closed: taken, or put off. */
  onRestOver(callback: EventCallback<{ offerId: string; characterId: string }>) {
    this.addListener('rest.over', callback);
  }

  /** "Not now" on a rest card. */
  async declineRest(offerId: string): Promise<DoneAck> {
    return this.askFor<DoneAck>('rest.decline', { offerId }, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  onCheckState(callback: EventCallback<CheckState>) {
    this.addListener('check.state', callback);
  }

  /** GM: done with a card of the table's own rules; it goes from every GM's page. */
  closeEventPrompt(id: string, apply?: true): Promise<DoneAck> {
    return this.askFor<DoneAck>('event.prompt.close', { id, ...(apply && { apply }) }, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  onEventPrompt(callback: EventCallback<EventPromptCard>) {
    this.addListener('event.prompt', callback);
  }

  onEventPromptClosed(callback: EventCallback<{ id: string }>) {
    this.addListener('event.prompt.close', callback);
  }

  /** GM: mark the lair action used on initiative count 20; the mark comes in `initiative.state`. */
  markLairAction(tokenId: string, action: string): Promise<LairUseAck> {
    return this.askFor<Extract<LairUseAck, { ok: true }>>('initiative.lair.use', { tokenId, action }, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  onLairTurn(callback: EventCallback<LairNotice>) {
    this.addListener('initiative.lair', callback);
  }

  onLegendaryActions(callback: EventCallback<LegendaryNotice>) {
    this.addListener('initiative.legendary', callback);
  }

  /** GM: roll the saves of a Turn Undead card, but for the creatures in `leaveOut`, or let it pass. */
  resolveTurning(id: string, choice: 'resolve' | 'skip', leaveOut: string[] = []): Promise<DoneAck> {
    return this.askFor<DoneAck>('undead.turn.resolve', { id, choice, ...(leaveOut.length > 0 && { leaveOut }) }, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  onTurnUndeadCard(callback: EventCallback<UndeadTurnCard>) {
    this.addListener('undead.turn.card', callback);
  }

  onTurnUndeadClosed(callback: EventCallback<{ id: string }>) {
    this.addListener('undead.turn.closed', callback);
  }

  onUndeadTurned(callback: EventCallback<UndeadTurned>) {
    this.addListener('undead.turned', callback);
  }

  onCharacterDied(callback: EventCallback<CharacterDiedEvent>) {
    this.addListener('character.died', callback);
  }

  onCurseNotice(callback: EventCallback<CurseNoticeEvent>) {
    this.addListener('item.curse.notice', callback);
  }

  onCurseRevealed(callback: EventCallback<CurseRevealedEvent>) {
    this.addListener('item.curse.revealed', callback);
  }

  onIdentifyAsked(callback: EventCallback<IdentifyAskedEvent>) {
    this.addListener('item.identify.asked', callback);
  }

  onItemSecretsChanged(callback: EventCallback<{ characterId: string }>) {
    this.addListener('item.secrets.changed', callback);
  }

  // ============================================
  // Combat events (utils/rules/effects/combatEvent.ts; the server's services/combatEvents.ts)
  // A refusal is said once, through the `error` listeners (TableRefusals' message): a caller does not say it again, unless it asked for quiet.
  // ============================================

  /** An attack on one target, or saves of several: the server rolls and resolves it; the event comes as `combat.event`. `quiet`: a refusal is only answered, for a caller that says it itself. */
  requestCombat(request: CombatRequest & CombatTurnFields, quiet = false): Promise<CombatRequestAck> {
    return this.offering<CombatRequestAck>(this.askAndSayRefusal<Extract<CombatRequestAck, { ok: true }>>('combat.request', request, quiet)).then((answer) => {
      if (answer.ok && 'eventId' in answer) useUndo.getState().didEvent(answer.eventId);
      return answer;
    });
  }

  /** Answer a pending save (`combat.save.prompt`): roll it in the app, a d20 or a whole total rolled at the table, or let it fail. */
  answerSave(answer: CombatSaveAnswer): Promise<DoneAck> {
    return this.askAndSayRefusal<DoneAck>('combat.save', answer);
  }

  /** The damage of a hit that waits for it (`awaitsDamage`), with what is added to it: rolled once, a second answer is refused (utils/combatCast.ts damageWithAdditions). */
  answerDamage(answer: CombatDamageAnswer): Promise<DoneAck> {
    return this.askAndSayRefusal<DoneAck>('combat.damage', answer);
  }

  /** What `answerDamage` would roll for this hit, for real dice: nothing is rolled or spent. */
  askDamage(answer: Pick<CombatDamageAnswer, 'eventId' | 'additions'>): Promise<({ ok: true } & CombatDamageAsked) | { ok: false; error: string }> {
    return this.askAndSayRefusal<{ ok: true } & CombatDamageAsked>('combat.damage', { ...answer, ask: true });
  }

  /** GM: resolve an event at once, rolling every save still pending and a waiting hit's own damage, and skipping open reaction cards. */
  resolveCombatEvent(eventId: string): Promise<DoneAck> {
    return this.askAndSayRefusal<DoneAck>('combat.resolve', { eventId });
  }

  /** GM: accept a resolved event; its damage goes on. */
  applyCombatEvent(eventId: string): Promise<DoneAck> {
    useUndo.getState().didEvent(eventId);
    return this.askAndSayRefusal<DoneAck>('combat.apply', { eventId });
  }

  /** GM: correct whom Sculpt Spells spares from a cast that is not applied yet. */
  spareCombatTarget(eventId: string, tokenId: string, on: boolean): Promise<DoneAck> {
    return this.askAndSayRefusal<DoneAck>('combat.spare', { eventId, tokenId, on } satisfies CombatSpare);
  }

  /** GM: take back what an applied event did, to one target or to all, or put it on `again`. `changedToo`: also what somebody changed since. `quiet`: as requestCombat's. */
  undoCombatEvent(eventId: string, how: { targetTokenId?: string; again?: true; changedToo?: true } = {}, quiet = false): Promise<DoneAck> {
    return this.askAndSayRefusal<DoneAck>('combat.undo', { eventId, ...how }, quiet);
  }

  /** What this page just did can be taken back (backend services/tableUndo.ts): the step's id, its words and its kind. */
  onUndoStep(callback: EventCallback<{ id: string; label: string; sign?: StepSign }>) {
    this.addListener('undo.step', callback);
  }

  /** Take back a step of this page, or do it `again`. */
  takeUndo(id: string, again?: true): Promise<Taken> {
    return this.askFor<Extract<Taken, { ok: true }>>('undo.take', { id, ...(again && { again }) }, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  /** An event as this member may see it, each time it changes (same id); open ones come again with `reactions.request_state`. */
  onCombatEvent(callback: EventCallback<CombatEventSent>) {
    this.addListener('combat.event', callback);
  }

  /** A cast's area goes off, once: it bursts on the map. Its outline stands with `CombatEventSent.area`. */
  onCombatArea(callback: EventCallback<CombatAreaMoment>) {
    this.addListener('combat.area', callback);
  }

  /** The Stealth total this member rolled for a token, as it is kept; those that stand come again with `reactions.request_state`. */
  onStealthKept(callback: EventCallback<{ tokenId: string; mapId: string; total: number }>) {
    this.addListener('stealth.kept', callback);
  }

  /** The hiding this member rolled for this token is over: an attack, a spell, the DM or another map ended it (backend services/stealth.ts). */
  onStealthEnded(callback: EventCallback<{ tokenId: string }>) {
    this.addListener('stealth.ended', callback);
  }

  /** A save this member answers (their creature's; every one for a GM); sent again with `reactions.request_state`. */
  onCombatSavePrompt(callback: EventCallback<CombatSavePrompt>) {
    this.addListener('combat.save.prompt', callback);
  }

  // ============================================
  // A character's form, a creature's legendary actions (backend handlers/transform.ts, handlers/creatureCombat.ts)
  // A creature's refused change is said once through the `error` listeners, as for the combat events; a form's refusal is
  // answered alone, the sheet says it (components/character/useSheetForm.ts).
  // ============================================

  /** The character takes a creature's shape; the sheet comes again as `character.updated`. */
  startForm(request: FormStartRequest): Promise<FormStartAck> {
    return this.askFor<Extract<FormStartAck, { ok: true }>>('character.form.start', request, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server. Check the sheet before you try again.');
  }

  /** Back to the character's own shape. */
  revertForm(characterId: string): Promise<DoneAck & { warning?: string }> {
    return this.askFor<{ ok: true; warning?: string }>('character.form.revert', { characterId }, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server. Check the sheet before you try again.');
  }

  /** The creatures the character may become now, for its owner and the GM; nothing said on a refusal (a read). */
  formOptions(characterId: string): Promise<FormOptionsAck> {
    return this.askFor<Extract<FormOptionsAck, { ok: true }>>('character.form.options', { characterId }, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  /** The creatures a cast of Polymorph or its kin can make of its target, for who may choose; nothing said on a refusal (a read). */
  castFormOptions(cast: WaitingCast): Promise<FormOptionsAck> {
    return this.askFor<Extract<FormOptionsAck, { ok: true }>>('character.form.options', { cast }, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  /** Turn the cast's target into the creature; the event comes again without it in `awaitsForm`. */
  startCastForm(cast: WaitingCast, creatureId: string): Promise<DoneAck> {
    return this.askFor<{ ok: true }>('character.form.start', { cast, creatureId }, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server. Look at the creature before you try again.');
  }

  /** The form and its values over the sheet, for whoever reads the sheet whole; nothing said on a refusal (a read). */
  viewForm(characterId: string): Promise<FormViewAck> {
    return this.askFor<Extract<FormViewAck, { ok: true }>>('character.form.view', { characterId }, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  /** GM: what a creature's stat block gives in combat and what of it is left; nothing said on a refusal (a read). */
  getCreature(mapId: string, tokenId: string): Promise<CreatureAck> {
    return this.askFor<Extract<CreatureAck, { ok: true }>>('token.creature.get', { mapId, tokenId }, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  /** GM: change a creature's state by hand; the GM's pages are sent `token.creature.state`. */
  updateCreature(request: CreatureUpdateRequest): Promise<CreatureAck> {
    return this.askAndSayRefusal<Extract<CreatureAck, { ok: true }>>('token.creature.update', request);
  }

  /** GM: which facts of a creature's stat block the players may be told, and which they are; nothing said on a refusal (a read). */
  getFacts(mapId: string, tokenId: string): Promise<FactsAck> {
    return this.askFor<Extract<FactsAck, { ok: true }>>('token.facts.get', { mapId, tokenId }, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  /** GM: share one fact with the players, or take it back; their token has it among its `facts`. */
  shareFact(request: FactShareRequest): Promise<FactsAck> {
    return this.askFor<Extract<FactsAck, { ok: true }>>('token.fact.share', request, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  /** GM: a creature's state changed (by hand, or at its turn: a recharge, regeneration). */
  onCreatureState(callback: EventCallback<{ mapId: string; tokenId: string; creature: unknown }>) {
    this.addListener('token.creature.state', callback);
  }

  // ============================================
  // Movement and teleport (types/movement.ts)
  // ============================================

  /** Teleport a token by a spell; `preview: true` only checks range and line of sight. The map comes again as `map.changed`. */
  teleportToken(data: TeleportRequest): Promise<TeleportAck> {
    return this.askFor<TeleportAck>('token.teleport', data, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  /** Push or pull a token (forced movement); `preview: true` only says where it would stop. The map comes again as `map.changed`. */
  pushToken(data: ForcedMoveRequest): Promise<ForcedMoveAck> {
    return this.askFor<ForcedMoveAck>('token.push', data, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  /** Move an area its caster moves (Flaming Sphere); the areas come again as `areas:state`. */
  moveArea(data: AreaMoveRequest): Promise<AreaMoveAck> {
    return this.askFor<AreaMoveAck>('area.move', data, ROLL_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  /** The GM painted the map's difficult squares (PUT /maps/:id `difficultCells`). */
  onDifficultCellsUpdated(callback: EventCallback<DifficultCellsUpdatedEvent>) {
    this.addListener('map:difficult:updated', callback);
  }

  // ============================================
  // Map Pings
  // ============================================

  emitMapPing(data: MapPingEvent) {
    this.socket?.emit('map.ping', data);
  }

  onMapPinged(callback: EventCallback<MapPingedBroadcast>) {
    this.addListener('map.pinged', callback);
  }

  // ============================================
  // Drawings on the map
  // ============================================

  /**
   * Draw on a map and wait for the answer: the stored drawing's id, or why
   * it was refused. The page's own `drawing:added` comes first, carrying the
   * `opId` sent. With no connection, or no answer in
   * DRAWING_ANSWER_TIMEOUT_MS, it counts as not drawn.
   */
  addDrawing(data: DrawingAddEvent): Promise<DrawingAddAck> {
    return this.askFor<DrawingAddAck>('drawing:add', data, DRAWING_ANSWER_TIMEOUT_MS, "That drawing didn't reach the table. Check your connection and try again.");
  }

  /** Erase one drawing, and wait for the answer. */
  removeDrawing(data: DrawingRemoveEvent): Promise<DoneAck> {
    return this.askFor<DoneAck>('drawing:remove', data, DRAWING_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  /** Erase every drawing of this member's on a map, and wait for the answer. */
  clearMyDrawings(data: DrawingClearMineEvent): Promise<DoneAck> {
    return this.askFor<DoneAck>('drawing:clear_mine', data, DRAWING_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  /** Erase every drawing on a map (the GM's), and wait for the answer. */
  clearDrawings(data: DrawingClearEvent): Promise<DoneAck> {
    return this.askFor<DoneAck>('drawing:clear', data, DRAWING_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  /** One frame of a stroke on its way; nothing is answered. */
  sendDrawingPreview(data: DrawingPreviewEvent) {
    this.socket?.emit('drawing:preview', data);
  }

  /** Ask for a map's drawings; `drawings:state` answers. */
  requestDrawings(data: DrawingsRequestEvent) {
    this.socket?.emit('drawings:request', data);
  }

  onDrawingAdded(callback: EventCallback<DrawingAddedBroadcast>) {
    this.addListener('drawing:added', callback);
  }

  onDrawingRemoved(callback: EventCallback<DrawingRemovedBroadcast>) {
    this.addListener('drawing:removed', callback);
  }

  onDrawingsCleared(callback: EventCallback<DrawingsClearedBroadcast>) {
    this.addListener('drawings:cleared', callback);
  }

  onDrawingPreviewed(callback: EventCallback<DrawingPreviewedBroadcast>) {
    this.addListener('drawing:previewed', callback);
  }

  onDrawingsState(callback: EventCallback<DrawingsStateBroadcast>) {
    this.addListener('drawings:state', callback);
  }

  // ============================================
  // Spell areas on the map
  // ============================================

  /** Place an area and wait for the answer; the page's own `area:added` comes first. */
  addArea(data: AreaAddEvent): Promise<AreaAddAck> {
    return this.askFor<AreaAddAck>('area:add', data, DRAWING_ANSWER_TIMEOUT_MS, "That area didn't reach the table. Check your connection and try again.");
  }

  removeArea(data: AreaRemoveEvent): Promise<DoneAck> {
    return this.askFor<DoneAck>('area:remove', data, DRAWING_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  /** Every area on a map for the GM, a player's own for a player. */
  clearAreas(data: AreaClearEvent): Promise<DoneAck> {
    return this.askFor<DoneAck>('area:clear', data, DRAWING_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  /** Ask for a map's areas; `areas:state` answers. */
  requestAreas(data: AreasRequestEvent) {
    this.socket?.emit('areas:request', data);
  }

  onAreaAdded(callback: EventCallback<AreaAddedBroadcast>) {
    this.addListener('area:added', callback);
  }

  onAreaRemoved(callback: EventCallback<AreaRemovedBroadcast>) {
    this.addListener('area:removed', callback);
  }

  onAreasCleared(callback: EventCallback<AreasClearedBroadcast>) {
    this.addListener('areas:cleared', callback);
  }

  onAreasState(callback: EventCallback<AreasStateBroadcast>) {
    this.addListener('areas:state', callback);
  }

  /** GM: a zone's dice met a creature (said, proposed or applied, as `mode` says). */
  onAreaDamage(callback: EventCallback<AreaDamageEvent>) {
    this.addListener('area.damage', callback);
  }

  /** GM: a creature moved into a trigger; the card's Resolve or Skip goes back with resolveTrigger. Sent again with `areas:request`. */
  onTriggerFired(callback: EventCallback<TriggerFiredEvent>) {
    this.addListener('trigger.fired', callback);
  }

  /** GM: answer a trigger's card. Resolve's outcome comes as `area.damage` (`when: 'trigger'`). */
  resolveTrigger(data: TriggerResolveEvent): Promise<TriggerResolveAck> {
    return this.askFor<TriggerResolveAck>('trigger.resolve', data, DRAWING_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  /** GM: set a trigger off by hand; its card follows as `trigger.fired`. */
  fireTrigger(data: TriggerFireEvent): Promise<TriggerResolveAck> {
    return this.askFor<TriggerResolveAck>('trigger.fire', data, DRAWING_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  /** GM: who would notice a trap in passing. */
  noticeTrap(areaId: string): Promise<TrapNoticeAck> {
    return this.askFor<TrapNoticeAck>('trap.notice', { areaId }, DRAWING_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  /** GM: show or hide a trap, disable or arm it; the map's areas come again as `areas:state`. */
  setTrapState(data: TrapStateEvent): Promise<TrapStateAck> {
    return this.askFor<TrapStateAck>('trap.state', data, DRAWING_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  /** GM: the total of a check to disarm or dispel a trap. */
  disarmTrap(data: TrapDisarmEvent): Promise<TrapDisarmAck> {
    return this.askFor<TrapDisarmAck>('trap.disarm', data, DRAWING_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  /** GM: Find Traps cast by this creature. */
  senseTraps(tokenId: string): Promise<TrapSenseAck> {
    return this.askFor<TrapSenseAck>('trap.sense', { tokenId }, DRAWING_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  /** GM: a creature came near a trap it notices, or may notice. */
  onTrapNoticed(callback: EventCallback<TrapNoticedEvent>) {
    this.addListener('trap.noticed', callback);
  }

  /** GM: Knock on a door; the door itself comes as `wall:updated`. */
  knockDoor(data: DoorKnockEvent): Promise<DoorKnockAck> {
    return this.askFor<DoorKnockAck>('door.knock', data, DRAWING_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  /** A player forces or picks a locked door (`door.try`), `typed` the total thrown with real dice. The door comes as `wall:updated`; what the table is to be told of the try goes to the `error` listeners, as a refusal does. */
  async tryDoor(doorId: string, how: 'force' | 'pick', typed?: TypedRoll): Promise<void> {
    const answer = await this.askAndSayRefusal<{ ok: true; opened: boolean; total: number; warning?: string }>('door.try', { doorId, how, requestId: randomId(), ...(typed && { typed }) });
    if (!answer.ok) return;
    const said = answer.opened ? (how === 'pick' ? 'The lock is open.' : 'The door gives way.') : `The door holds (${answer.total}).`;
    for (const callback of this.listeners.get('error') ?? []) (callback as (data: { message: string }) => void)({ message: answer.warning ? `${said} ${answer.warning}` : said });
  }

  /** GM: the players find a secret door. Sent without an `opId`, so this page takes it from `wall:updated` as every other does. */
  showDoor(mapId: string, door: WallSegment): void {
    this.socket?.emit('wall:update', { mapId, segment: withDoorLock(door, { secret: false }) });
  }

  /** GM: who would notice a secret door in passing. */
  noticeDoor(mapId: string, wallId: string): Promise<DoorNoticeAck> {
    return this.askFor<DoorNoticeAck>('door.notice', { mapId, wallId }, DRAWING_ANSWER_TIMEOUT_MS, 'No answer from the server.');
  }

  /** GM: a creature came near a secret door it notices, or may notice. */
  onDoorNoticed(callback: EventCallback<DoorNoticedEvent>) {
    this.addListener('door.noticed', callback);
  }

  /** GM: a card was answered, here or on another DM page: close it. */
  onTriggerResolved(callback: EventCallback<TriggerResolvedEvent>) {
    this.addListener('trigger.resolved', callback);
  }

  // ============================================
  // Event Cleanup
  // ============================================

  on(event: string, callback: StoredCallback) {
    this.addListener(event, callback);
  }

  off(event: string, callback?: StoredCallback) {
    if (callback) {
      this.listeners.get(event)?.delete(callback);
      this.socket?.off(event, callback as SocketIoListener);
    } else {
      this.listeners.delete(event);
      this.socket?.off(event);
    }
  }

  removeAllListeners() {
    this.listeners.clear();
    this.socket?.removeAllListeners();
  }

  // ============================================
  // Socket Instance Access
  // ============================================

  getSocket(): Socket | null {
    return this.socket;
  }
}

// Export singleton instance
export const socketClient = new SocketClient();
export default socketClient;
