// Added for Mistwarden on 2027-01-01.
/**
 * An encounter in sight and the players asked for initiative, as the server sends and answers them (backend services/encounters.ts and
 * services/initiativeAsks.ts; the rules in backend/docs/WEBSOCKET_DOCUMENTATION.md, "Encounters"). All but `initiative.ask` is the DM's alone.
 */

type Refused = { ok: false; error: string };

/** A hostile creature and a character that met. */
export interface SpottedPair {
  /** `hidden`: the DM keeps its token from the players. `underFog`: the painted fog does, though the token is not hidden. */
  creature: { tokenId: string; name: string; hidden: boolean; underFog?: true };
  character: { tokenId: string; name: string };
  creatureSees: boolean;
  characterSees: boolean;
  distanceFt: number;
  /** Told for the first time in this event. */
  isNew: boolean;
}

/** `encounter.spotted`: the whole open encounter each time; one with the same `encounterId` takes the place of the one before. */
export interface EncounterSpottedEvent {
  encounterId: string;
  mapId: string;
  pairs: SpottedPair[];
  /** As `surprise.suggest` answers (types/initiativeTools.ts), for the tokens in `pairs`. */
  surprise: { surprised: string[]; unknown: string[]; byHearingOnly?: string[]; reasons?: string[] };
  /** Why each of them is surprised or not. Empty where the campaign's surprise rule marks nobody. */
  surpriseWhy: SurpriseWhy[];
  /** A fight runs and the creatures are not in it: `encounter.join` adds them. `surprise` and `surpriseWhy` are of them alone. */
  duringFight?: true;
}

/**
 * `surprised` null: unknown. `reason`: `nobodySneaks` on the other side; `notAllSneak`, one that does not is noticed; `noticed`, all sneak and a
 * passive Perception is above a total; `noneNoticed`; `unaware`, unconscious, petrified or asleep; `alert`, never surprised by a feature; `unknown`.
 */
export interface SurpriseWhy {
  tokenId: string;
  surprised: boolean | null;
  reason: 'nobodySneaks' | 'notAllSneak' | 'noticed' | 'noneNoticed' | 'unaware' | 'alert' | 'unknown';
  /** The other side. `total` null: it does not sneak. `passive`: this creature's passive Perception against it, null where unknown, and `notices` then too. */
  opponents: Array<{ tokenId: string; total: number | null; passive: number | null; unaware?: true; byHearingOnly?: true; notices: boolean | null }>;
}

/**
 * `encounter.near`: hostile creatures within 60 feet of a player's character, and neither side sees the other yet. The whole open hint each time,
 * as `encounter.spotted`; there is one of the two open at most. `encounter.dismiss` takes its id.
 */
export interface EncounterNearEvent {
  encounterId: string;
  mapId: string;
  groups: Array<{ creatures: SpottedPair['creature'][]; /** From the nearest of them to the nearest character. */ nearestFt: number; isNew: boolean }>;
}

/** `encounter.attack`: an attack was made while no fight runs. `encounter.start` takes the two as its `tokenIds`. `surprise` is of the two alone. */
export interface EncounterAttackEvent extends Pick<EncounterSpottedEvent, 'mapId' | 'surprise' | 'surpriseWhy'> { attacker: { tokenId: string; name: string }; target: { tokenId: string; name: string } }

/** `encounter.closed`, for either. `spotted`, `sneaking` and `gone` (its creatures are dead, deleted or more than 90 feet away): a hint alone. */
export interface EncounterClosedEvent { encounterId: string; reason: 'spotted' | 'sneaking' | 'gone' | 'dismissed' | 'reset' | 'started' | 'joined' | 'ended' | 'map' | 'session' | 'off' }

/** `encounter.dismiss`; `dismissed` false: it was not open any more. */
export interface EncounterDismissEvent { encounterId: string }
export type EncounterDismissAck = { ok: true; dismissed: boolean } | Refused;
/** `encounter.reset`, sent with `{}`. */
export type EncounterResetAck = { ok: true } | Refused;

/** `encounter.start`: `show` and `surprised` name tokens of `tokenIds`. */
export interface EncounterStartEvent { mapId: string; tokenIds: string[]; show?: string[]; surprised?: string[] }
/** What was done, and in `failed` each part that was not, for the tokens it names. */
export type EncounterStartAck = {
  ok: true;
  mapId: string;
  shown: string[];
  /** Without those in the order before. */
  added: string[];
  surprised: string[];
  rolls: Array<{ tokenIds: string[]; value: number }>;
  asked: string[];
  failed: Array<{ step: 'show' | 'add' | 'surprise' | 'ask' | 'roll'; tokenIds: string[]; error: string }>;
} | Refused;

/** `encounter.join`: creatures into the fight that runs. One in it already is named in `failed`, and so is a player's, who rolls in the tracker; `asked` is empty. */
export type EncounterJoinEvent = EncounterStartEvent;
export type EncounterJoinAck = EncounterStartAck;

/** `initiative.ask`, to each player: their own creatures that still have to roll, the whole list each time; empty closes the card. `bonus`: what is added to its d20, left out where nothing is rolled. Answered with `initiative.roll`. */
export interface InitiativeAskEvent { tokens: Array<{ tokenId: string; mapId: string; bonus?: number }> }
/** `initiative.missing`, to the DM: everyone asked who has not rolled. `userIds`: who may roll for it; empty where nobody can now. */
export interface InitiativeMissingEvent { tokens: Array<{ tokenId: string; mapId: string; name: string; userIds: string[] }> }
/** `initiative.ask.all`, sent with `{}`. `unasked`: without a value and nobody to ask, the DM's to roll. */
export type InitiativeAskAllAck = { ok: true; asked: string[]; unasked: string[] } | Refused;
