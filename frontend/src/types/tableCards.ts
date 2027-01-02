// Added for Mistwarden on 2026-12-25.
// ============================================
// What the server asks a player or tells the DMs in play, as it is sent
// (backend services/rollRequests.ts, eventPrompts.ts, lairTurn.ts,
// turnUndead.ts, itemCurses.ts, itemSecrets.ts, deathNotice.ts).
// ============================================

import type { TypedRoll } from '.';
import type { AbilityKey } from '@/utils/rules/effects/model';
import type { SituationOffer } from '@/utils/rules/effects/evaluate';
import type { CreatureRef } from './effects';

/** What a request asks: `skill` with a skill check. */
export interface AskedCheck { kind: 'ability' | 'skill' | 'tool' | 'save'; ability: AbilityKey; skill?: string; tool?: string; /** A blinded creature fails it. */ sight?: true }

/** For real dice, what the server would do to the d20: kept high or low, and a flat number (2024 exhaustion). No reason is sent. `plus`: a bonus of the roller's own feature that counts on this save, by name. */
export interface D20Ruling { mode?: 'advantage' | 'disadvantage'; modifier?: number; plus?: { label: string; amount: number } }

/** `check.prompt`: one creature's prompt, to its players. `dc` only where the DM shows it. */
export interface CheckPrompt {
  requestId: string;
  creatureId: string;
  characterId: string | null;
  /** Null where this player is not sent the token. */
  tokenId: string | null;
  name: string;
  check: AskedCheck;
  /** "Strength (Athletics) Check", "Dexterity Save". */
  label: string;
  /** What the check is about: in a chase what is in the way, as its DM's card says it. */
  text?: string;
  dc?: number;
  /** The DM set advantage by another's help; counted in `d20`. */
  helped?: true;
  d20?: D20Ruling;
  /** What the creature's features do in a situation the app cannot know: a switch each. */
  offers?: SituationOffer[];
  /** `d20` with one that gives advantage switched on; absent for a plain d20. */
  d20Told?: D20Ruling;
}

/** `total` null: a condition decided a save without a roll (`automatic`). `success` null: no DC. */
export interface CheckResult { total: number | null; success: boolean | null; automatic?: true; /** The DM's alone: the automatic success rule decided, whatever was rolled. */ byRule?: true; /** Of a Stealth check: the token whose total is kept now. */ kept?: string }

/**
 * What a check is for (backend services/checkPurposes.ts), the DMs' alone. Each brings its own DC or a second creature's check, so a
 * request with one names no `dc`; `showDc` goes with `disarm` alone.
 */
export type CheckPurpose =
  | { kind: 'trap'; areaId: string }
  | { kind: 'secretDoor'; mapId: string; wallId: string }
  /** Without `tokenId` whoever of the other side hides. */
  | { kind: 'hidden'; tokenId?: string }
  | { kind: 'contest'; against: CheckTarget; check: CheckAsk }
  | { kind: 'disarm'; areaId: string; setsOff?: boolean };

/** One that hides, against a search. `light`: how its place is to the searcher; in the `dark` it is found by hearing alone. */
export interface HiddenSought { tokenId: string; name: string; stealth: number; found: boolean; light?: 'dim' | 'dark' | 'blocked' }

/**
 * What a creature's check came to. Nothing found is shown by itself: a trap is with `trap.state { areaId, hidden: false }`, a secret door
 * with `wall:update`, the door without `secret`, a hidden creature with its token made visible.
 */
export type CheckOutcome =
  | { kind: 'trap'; found: true; areaId: string; mapId: string; name: string | null }
  | { kind: 'secretDoor'; found: true; mapId: string; wallId: string }
  | { kind: 'trap' | 'secretDoor'; found: false }
  | { kind: 'hidden'; found: boolean; creatures: HiddenSought[] }
  | { kind: 'contest'; result: 'won' | 'lost' | 'tie'; against: { creatureId: string; name: string; total: number | null } }
  /** Not `applied`: `disarm` is the body `trap.disarm` takes, for the DM to send. */
  | { kind: 'disarm'; success: boolean; applied: boolean; areaId: string; setOff?: boolean; disarm?: { areaId: string; tokenId: string; total: number; how: 'tools' | 'arcana' | 'dispel'; setsOff: boolean; /** Sent as it is: two presses are one disarm. */ requestId: string }; problem?: string };

/** `check.state`: a whole request, to the DMs. */
export interface CheckState {
  requestId: string;
  check: AskedCheck;
  label: string;
  dc: number | null;
  showDc: boolean;
  status: 'open' | 'done' | 'closed' | 'withdrawn';
  creatures: Array<{ creatureId: string; characterId: string | null; tokenId: string | null; name: string; result: CheckResult | null; helped?: true; /** A contest's other side, with its own check. */ against?: true; check?: AskedCheck; label?: string; outcome?: CheckOutcome }>;
  successes: number | null;
  /** The `creatureId` of each that has not rolled. */
  missing: string[];
  /** Of those, whom no player was there to be asked for: the DM's to roll. */
  unasked?: string[];
  /** A group check's, once it has ended; a saving throw has none. */
  verdict: 'success' | 'failure' | null;
  purpose?: CheckPurpose;
  /** The app asks for it, as the player rolls real dice: what it decides waits for the answer. */
  byApp?: true;
  /** What the check is about, as the prompts say it. */
  text?: string;
}

/** `check.answer`. `bonus` is the DM's alone, for a creature whose bonus the server cannot read. */
export interface CheckAnswer { requestId: string; creatureId: string; face?: number; /** Rolled with real dice (the sheet's switch). */ typed?: TypedRoll; bonus?: number; /** A die the character holds (its sheet's `grantedDice`), rolled with it and used up; a typed total holds it already. */ die?: { index: number; die: number; from: string; featureName: string }; /** The keys of the `offers` switched on. */ told?: string[] }
/** A player is told `success` only with the DC shown, or where a condition decided the save. */
export type CheckAnswerAck = { ok: true; creatureId: string; total: number | null; success?: boolean | null; automatic?: true; rollId?: string } | { ok: false; error: string };
/** `check.request`: the DM asks up to 20 creatures for one roll each. */
/** What is asked. A tool names its ability; thieves' tools go with Dexterity. */
export type CheckAsk = { kind: 'save'; ability: AbilityKey } | { kind: 'ability'; ability: AbilityKey; sight?: true } | { kind: 'skill'; skill: string; ability?: AbilityKey; sight?: true } | { kind: 'tool'; tool: string; ability?: AbilityKey; sight?: true };
/** `helped`: another helps it, so it has advantage. */
export type CheckTarget = CreatureRef & { helped?: true };
export interface CheckRequest { targets: CheckTarget[]; check: CheckAsk; dc?: number; showDc?: boolean; purpose?: CheckPurpose }
/** `warning`: who carries no such tool. */
export type CheckRequestAck = { ok: true; request: CheckState; warning?: string } | { ok: false; error: string };

/** `rest.offer`: the DM's rest, for one character of this player (backend services/restOffers.ts). Its sheet takes it. */
export interface RestOffer { offerId: string; characterId: string; name: string; rest: 'short' | 'long' }

/** What one entry of the DM's own rules asks for. */
export interface EventAsks { save?: { ability: AbilityKey; dc?: number }; tableId?: string; note?: string }
/** `event.prompt`: a moment of the DM's own rules, to the DMs. The same `id` again takes the earlier card's place. */
export interface EventPromptCard extends EventAsks {
  id: string;
  labels: string[];
  /** Null on the card that counts the rest. */
  who: { name: string; characterId?: string; tokenId?: string; mapId?: string } | null;
  /** Where several entries were called for: each with its own. */
  entries?: Array<EventAsks & { label: string }>;
  /** On the card that counts the rest: how many were not made. */
  more?: number;
  /** Creatures a feature of their summoner would change, which closing the card with `apply` does. */
  boons?: { mapId: string; tokenIds: string[] };
}

/** What a roll on a random table gave (POST .../tables/:tableId/roll), the parts a card reads. */
export interface TableRollResult { steps: Array<{ tableName: string; roll: number; result: string }>; truncated: boolean; missing?: Array<{ source: string; key: string }> }

/** `initiative.lair`: the lairs that may act on count 20 of `round`, to the DMs. `held`: the turn waits for it. */
export interface LairNotice {
  round: number;
  held: boolean;
  lairs: Array<{ tokenId: string; mapId: string; name: string; lairActions: Array<{ name: string; description: string }>; usedLast: string | null; used: string | null }>;
}
/** `initiative.lair.use`'s answer; `warning`: the same action as the round before. */
export type LairUseAck = { ok: true; warning?: string } | { ok: false; error: string };
/** `initiative.legendary`: who may take a legendary action now that a turn has ended, to the DMs. */
export interface LegendaryNotice { creatures: Array<{ tokenId: string; mapId: string; name: string; left: number }> }

/** `undead.turn.card`: the creatures near a cleric or paladin who turns them, to the DMs. `id` null: nothing to answer. */
export interface UndeadTurnCard {
  id: string | null;
  mode: 'auto' | 'suggest' | 'manual';
  mapId: string;
  clericTokenId: string;
  clericName: string;
  dc: number;
  targets: Array<{ tokenId: string; name: string; challengeRating: string | null; destroyedOnFail: boolean; advantage?: string }>;
  /** Absent for Turn Undead. */
  feature?: string;
}
/** `undead.turned`: the DMs are told every creature with its save, anyone else only the ones they see turned or destroyed. */
export interface UndeadTurned {
  mapId: string;
  clericTokenId: string;
  dc?: number;
  results: Array<{ tokenId: string; outcome: 'turned' | 'destroyed' | 'stands' | 'byHand'; name?: string; total?: number | null; note?: string }>;
  feature?: string;
}

/** `character.died`, to the DMs: a character attuned to `attuned` items has just died. */
export interface CharacterDiedEvent { characterId: string; attuned: number }
/** `item.curse.notice`, to the DMs: a curse may have shown itself, its last row is gone, or its item was laid down. */
export interface CurseNoticeEvent { characterId: string; characterName: string; name: string; why: 'unclear' | 'gone' | 'laidDown' }
/** `item.curse.revealed`, to the DMs and the character's owner. */
export interface CurseRevealedEvent { characterId: string; characterName: string; inventoryIndex: number; name: string }
/** `item.identify.asked`, to the DMs. No `secretIds`: an ordinary item. */
export interface IdentifyAskedEvent { characterId: string; characterName: string; userId: string; inventoryIndex: number; name: string; secretIds: string[] }

/** A roll a regional effect names: dice, or a chance in a hundred. `words`: the text it stands in ("7 (2d6) fire damage"). */
export interface RegionalRoll { expression: string; chance?: number; words: string }
/** One lair of a scene with its regional effects, the DM's alone (backend services/regionalEffects.ts). `gone`: its creature is at 0 hit points. */
export interface RegionalLair {
  tokenId: string;
  name: string;
  gone: boolean;
  effects: Array<{ name: string; description: string; rolls: RegionalRoll[]; checks: Array<{ ability: AbilityKey; skill?: string; dc: number; save: boolean }> }>;
}
/** `lair.regional`, to the DMs as the mark of a lair changes; the same for a map asked with `lair.regional.get`. */
export interface RegionalLairsEvent { mapId: string; lairs: RegionalLair[] }
/** `lair.regional.roll`: `effect` and `roll` by their places in the lair's lists. */
export interface RegionalRollRequest { mapId: string; tokenId: string; effect: number; roll: number }
/** Its answer. `happens`: whether a chance came up. */
export interface RegionalRolled { ok: true; total: number; words: string; happens?: boolean }
