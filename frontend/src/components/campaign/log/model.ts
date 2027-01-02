// Added for Mistwarden on 2026-12-22.
/**
 * What the log's rows show, as plain data: the adapters beside this file (eventEntry.ts, rollEntry.ts, logBlocks.ts) make it from the
 * events and rolls a viewer was sent, the components draw it and decide nothing. What was not sent is null or absent here, never a guess:
 * a component shows nothing in its place, and says nothing about it.
 */

import type { MarkKind } from '@/components/ui/ConsequenceMark';
import type { Message, Token } from '@/types';
import type { RollTerm } from '@/utils/rollKinds';
import type { RollTerm as BonusTerm } from '@/utils/rules/effects/rollTerms';
import type { CombatEventSent } from '@/utils/rules/effects/combatEvent';
import type { AbilityKey, DamageType } from '@/utils/rules/effects/model';
import type { SpellKind } from '@/utils/spellKinds';

// ── The list ──

/** `round` null: outside a fight. */
export interface LogRoundHead { kind: 'round'; key: string; round: number | null }

/** A turn, or the person or creature who rolled where no turn is told, with what they did. */
export interface LogGroup {
  kind: 'group';
  key: string;
  /** Null: nobody to name (an area acting on its own outside a fight). */
  head: LogTurnHead | null;
  entries: LogEntry[];
}

/** What someone wrote, a block of its own: it ends the group before it, never the round. */
export interface LogMessage {
  kind: 'message';
  key: string;
  /** ISO time. */
  at: string;
  /** The character's name, the role's short label for the DM; a display name where neither tells the writer apart. */
  name: string;
  /** The DM wrote it. Read this, never the name: a member writes their own. */
  dm: boolean;
  /** This viewer wrote it. */
  own: boolean;
  text: string;
  /** Null: to everyone. `mine`: "Whisper to {peer}", else "Whisper to you". `canReply`: the other one is still a member. */
  whisper: { mine: boolean; peer: string; canReply: boolean } | null;
  /** `reason`: why the server did not take it. */
  state: { kind: 'sent' } | { kind: 'sending' } | { kind: 'notSent'; reason: string };
  /** For Retry, Discard and whispering back. */
  message: Message;
}

/** A line the app wrote ("Session paused", older versions' "joined the campaign"). */
/** `inkNumbers`: the figures and dice terms of the text stand in ink (the play page's lines without a die). */
export interface LogSystemLine { kind: 'system'; key: string; at: string; text: string; inkNumbers?: true }

export type LogSaid = LogMessage | LogSystemLine;
export type LogBlock = LogRoundHead | LogGroup | LogSaid;

/** `shown`: muted after the name, null where the sheet's owner rolled; `said`: the sentence for screen readers. */
export interface LogRoller { shown: string | null; said: string }

export interface LogTurnHead {
  name: LogName;
  ring: LogRing;
  /** ISO time of the first entry. */
  at: string;
  /** Every entry under it is DM only. */
  dmOnly: boolean;
  /** The play page: who pressed, where the name may not say it. */
  by?: LogRoller;
  /** A player's own secret roll: it says "Secret", not "DM only". */
  own?: true;
  /** Null: fewer than two amounts, or one is not told, not decided or only proposed. */
  sum: LogSum | null;
}

/** What the turn's rows say their targets took and got back. `type` null: several types. DM-only entries count only where all are. */
export interface LogSum { damage: { total: number; type: DamageType | null } | null; heal: number | null; /** As on a row. */ late?: true }

/** An attack, a spell with its targets, a roll: a box of its own unless `joined`. */
export interface LogEntry {
  key: string;
  /** ISO time. */
  at: string;
  /** Who did it, only where the head over it names someone else or nobody. */
  who: LogName | null;
  /** Players are not sent it (a player's own secret roll: the other players). */
  dmOnly: boolean;
  /** As on the head: the viewer is a player, so a hidden entry is their own secret roll. */
  own?: true;
  /** It stands in the box of the entry before it, after a hairline (the attacks of one turn). */
  joined: boolean;
  /** `notApplied`: "Not applied yet". `unanswered`: nobody answered it in time. `cancelled`: a reaction stopped the whole event; `name` is the reaction's, null with `by` where the viewer is not told whose it was: "Cancelled" alone. Null: nothing to say. */
  status: { kind: 'notApplied' } | { kind: 'unanswered' } | { kind: 'cancelled'; name: string; by: LogName } | { kind: 'cancelled'; name: null; by: null } | null;
  /** The spell's own row over several targets or a damage roll. Null: the rows say it all. */
  head: LogRow | null;
  /** A row per target; a plain roll or a cast without targets is one row. */
  rows: LogRow[];
  /** The sheet line that made it (sheetLines.ts): what a summoning cast is read from. */
  line?: { text: string; userId: string | null };
  /** A character's cast that names a slot, for "Place creatures" (useLogSummon.tsx). */
  cast?: { characterId: string; spell: string; slotLevel: number };
  /** The applied event this DM may still take back: what the entry's menu opens the card of. */
  undo?: CombatEventSent;
}

// ── A row ──

export interface LogRow {
  key: string;
  ring: LogRing;
  name: LogName;
  /** Beside the name. */
  states: LogState[];
  /** The second line, in order. */
  second: LogPart[];
  middle: LogMiddle | null;
  /** The right column. Null: empty. */
  result: LogResult | null;
  /** The row's tint: an attack's critical hit or its natural 1, a save's 20 or 1. */
  tint: 'critical' | 'fumble' | null;
  /** Null: the row does not open. */
  details: LogDetails | null;
  /** Its dice still roll over the map: what they say stands here already, unseen. `result`: the damage or healing alone, the d20 is known. */
  late?: 'all' | 'result';
}

/** `hidden`: the DM's own name for a creature the players know by another: "(hidden)" follows it. `term`: the name is a formula ("2d6 + 3"), drawn as dice terms. */
export interface LogName { text: string; hidden?: true; term?: true }

export type LogRing =
  /** `token` null: not among the tokens this viewer was sent (masked, gone, another map): the neutral ring with the name's letter. */
  /** `player`: no token, but a player's own roll: their ring, as over their messages. */
  | { kind: 'creature'; token: Token | null; player?: true }
  /** `tone`: the ring's colour, by what the spell does. */
  | { kind: 'symbol'; symbol: LogSymbol; tone: SpellKind };

export type LogSymbol =
  | { kind: 'spell' | 'weapon' | 'skill'; name: string }
  | { kind: 'ability'; ability: AbilityKey }
  /** `type` null: several, or none read. */
  | { kind: 'damage'; type: DamageType | null }
  /** `faces` null: no single die (mixed dice, a flat number). `own`: the die is the thing itself (a class's Hit Die): the ring draws it. */
  | { kind: 'die'; faces: number | null; own?: true }
  /** A thing's own picture by its address (an item, a class feature); the play page reads it from the sheet. */
  | { kind: 'item'; src: string }
  | { kind: 'attack' | 'save' | 'heal' | 'effect' | 'initiative' };

/** What followed for the creature. `text` is a condition's key ("poisoned"), an effect's name, or the words to show. */
export interface LogState {
  kind: 'down' | 'killed' | 'condition' | 'effect' | 'other';
  text: string;
  /** `set`: it is on. `proposed`: it waits for the DM. `notSet`: the event is applied and this was not put on ("not set"). The last two reach the DM only. */
  status: 'set' | 'proposed' | 'notSet';
  /** The players are not sent it. */
  dmOnly: boolean;
}

export type LogPart =
  /** `tone`: the small ring's, as LogRing. */
  | { kind: 'spell'; name: string; tone: SpellKind }
  | { kind: 'weapon'; name: string }
  /** `dc` null: not told, the abilities stand alone. Several abilities: the target may choose. None: the row's name says it. */
  | { kind: 'save'; dc: number | null; abilities: AbilityKey[]; /** An ability check's DC: the target symbol, as ui/DcPart. */ check?: true }
  /** What changed the damage: half, Resisted, Immune, Vulnerable. */
  | { kind: 'mark'; mark: MarkKind }
  | { kind: 'text'; text: string };

export interface LogMiddle {
  /** Null: the caption stands alone (a spell without a roll). */
  show:
    /** `figure`: the total ("22") or what is added ("+5"), the caption says which; null for a bare die. */
    | { kind: 'die'; die: LogDie; figure: string | null }
    /** Two dice, their total in the right column. */
    | { kind: 'dice'; dice: LogDie[] }
    /** Three dice or more: "8d6 + 3". */
    | { kind: 'term'; expression: string }
    /** No roll was made: this condition or effect decided it, its name stands where the caption does (over it, where there is one). `dmOnly`: the players are not told which. */
    | { kind: 'reason'; name: string; dmOnly: boolean }
    /** The total alone: the die is not told. */
    | { kind: 'total'; total: number }
    | null;
  caption: LogCaption | null;
  /** The arrow at the caption. */
  mode: 'advantage' | 'disadvantage' | null;
}

export interface LogCaption {
  /** "to hit", "save", "bonus", "3rd level", "Critical", "Natural 1", "Fail", "Success". */
  text: string;
  tone: 'muted' | 'critical' | 'danger' | 'success';
  /** The slot's gem stands before it. */
  slot?: true;
}

export type LogResult =
  | {
    kind: 'figure';
    value: number;
    /** `total`: a roll's own, with the word "total" under it. */
    of: 'damage' | 'heal' | 'total';
    /** `rolled`: what the dice say, nothing about what a creature took. */
    basis: 'rolled' | 'taken';
    /** False: only proposed to the DM, or taken back by them: drawn muted. */
    applied: boolean;
    /** The DM took it back: it counts in no sum. */
    takenBack?: true;
    /** The damage types under the figure. `amount` null: the share of this type is not told, or it is the only one. */
    types: Array<{ type: DamageType; amount: number | null }>;
  }
  | {
    kind: 'word';
    /** "Hit", "Miss", "Success", "Fail", "Waiting", "DM's call", "Not healed". */
    word: string;
    tone: 'success' | 'danger' | 'plain' | 'muted';
    /** "automatic", "No effect", or why a creature was not healed ("undead"). */
    caption: string | null;
  };

// ── The opened row ──

export interface LogDie {
  faces: number;
  value: number;
  /** As RolledDie's: `critical` and `fumble` on a kept d20. */
  state?: 'critical' | 'fumble' | 'dropped';
  /** A feature rolled it again. */
  rerolled?: { from: number; reason: string };
}

/** Every die of one damage type (a plain roll: every die) with its flat number, or a flat number alone (`dice` empty). */
export interface LogTerm {
  dice: LogDie[];
  /** The dice are taken off (Bane). */
  negative?: true;
  /** The flat number that stands after the dice; null for none. */
  bonus: number | null;
  /** Null: no damage, or its type is not told. */
  type: DamageType | null;
}

/** A part of a roll's bonus as the opened row lists it. `rolled`: what its dice showed, signed, absent where the data cannot say; `type`: where the damage has several. */
export type LogSource = BonusTerm & { rolled?: number; type?: DamageType };

/** A roll as its own equation. `terms` empty: the dice are not in this log, or the formula is no plain sum (`expression` shows it). */
export interface LogRollLine {
  terms: LogTerm[];
  total: number;
  /** The formula as the log writes it; null where it is not told. */
  expression: string | null;
  mode: 'advantage' | 'disadvantage' | null;
  /** Why it was rolled in that mode ("Poisoned"), or in none ("Invisible, Poisoned cancel"). */
  reason: string | null;
  /** What the rules added, by name ("Disciple of Life +4"). */
  added: RollTerm[];
  /** What its bonus is made of, for the roller and the DMs; absent where it is not known or says nothing new. */
  parts?: LogSource[];
}

export type LogDetails =
  /** The ledger's two lines. `slot`: the level that gave up its place in the closed row to "Critical" or "Natural 1". `damage`: rolled, null for none. */
  | { kind: 'attack'; toHit: LogRollLine | null; ac: number | null; slot: string | null; damage: LogRollLine | null; notes: LogNote[] }
  /** Dice in full width. `of`: the word before them. */
  | { kind: 'roll'; of: 'damage' | 'heal' | 'save' | 'roll'; roll: LogRollLine | null; notes: LogNote[] };

export type LogNote =
  /** What a passed save does to the damage. */
  | { kind: 'onSuccess'; damage: 'half' | 'none' | 'full'; abilities: AbilityKey[] }
  /** A condition or effect decided it without the dice. `dmOnly`: the players are not told. */
  | { kind: 'automatic'; result: 'fail' | 'critical'; reason: string; dmOnly: boolean }
  /**
   * What became of the damage for the creature, only where that is more than the dice say: `rolled` 28, `amount` 14, `marks` why. `rolled` null:
   * none was rolled. `type` null: several, or none told. Its amount is always one this viewer was sent.
   */
  | { kind: 'took'; amount: number; rolled: number | null; marks: MarkKind[]; type: DamageType | null; down: 'down' | 'killed' | null }
  /** DM only: a critical hit was asked for and the server found no reason, so it is none. */
  | { kind: 'notConfirmed' }
  /** DM only, but for the reactions of a player's own creature. `option`: a casting option used. `passedBy`: the option that made it pass without a roll. `disadvantage`: what gave its save that. `reaction`: one that changed this result. `cover`: "Half cover +2". */
  | { kind: 'option' | 'passedBy' | 'disadvantage' | 'reaction' | 'cover'; text: string };
