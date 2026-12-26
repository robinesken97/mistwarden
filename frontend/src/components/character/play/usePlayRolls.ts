/**
 * The play page's rolls and its roll log.
 *
 * Rolls go to the campaign's table when the character has one, the page is
 * joined to it and the session is not paused (the server's dice, shown to the
 * table); otherwise they are worked out here with the same parser the server
 * rolls by (utils/dice-parser.ts, byte for byte). The log lists what the table
 * rolled while the page is joined, plus the page's own lines (a cast). Without a
 * campaign the last entries are kept in this browser (localStorage), a
 * campaign's are kept by the server.
 */

import { useEffect, useRef, useState } from 'react';
import { noteRoll } from '@/utils/critDamage';
import { useToast } from '@/contexts/ToastContext';
import { rollForResult, rollForTotal, useTableRoll } from '@/hooks/useTableRoll';
import { useRollFeedback } from '@/hooks/useRollFeedback';
import api from '@/services/api';
import { rollDice as rollExpression } from '@/utils/dice-parser';
import { diceExpressionProblem } from '@/utils/diceExpression';
import { rollKindLabel } from '@/utils/rollKinds';
import { withDamageParts, type DamageRollPart } from '@/utils/rules/effects/damageParts';
import { mayDisplayRoll } from '@/utils/secretRolls';
import { foretoldFromRoll, withForetoldD20 } from '@/utils/foretold';
import { offTableDieRoll, tableDieRoll } from '@/utils/dieRolls';
import type { DieUse } from '@/utils/featureBlocks';
import { errorSummary } from '@/utils/errors';
import type { SheetRollHandler } from '@/components/character-sheets/useSheetRolls';
import type { RollTermsOf } from '@/components/sheet/useSheetRollTerms';
import type { DiceRolledEvent } from '@/types';
import type socketClient from '@/services/socket';

export type PlayLogEntry =
  | { key: string; kind: 'roll'; roll: DiceRolledEvent }
  | { key: string; kind: 'line'; text: string; timestamp: string; /** The name the line starts with, so it can be drawn in parts. */ who?: string };

/** Entries kept on the page; the oldest go first. */
export const PLAY_LOG_LIMIT = 50;
/** How many rolls of the table's history are read when the page joins. */
const HISTORY_ROLLS = 30;

const storageKey = (characterId: string) => `mistwarden.play-log.${characterId}`;

function stored(characterId: string): PlayLogEntry[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(storageKey(characterId)) ?? '[]');
    return Array.isArray(parsed) ? (parsed as PlayLogEntry[]).filter((e) => e && typeof e.key === 'string').slice(-PLAY_LOG_LIMIT) : [];
  } catch {
    return [];
  }
}

const rollKey = (roll: DiceRolledEvent) => roll.id ?? `${roll.userId}-${roll.timestamp}`;

/** `entries` plus `incoming`, each roll once (by its id), oldest first, the newest PLAY_LOG_LIMIT. */
function merged(entries: PlayLogEntry[], incoming: PlayLogEntry[]): PlayLogEntry[] {
  const seen = new Set(entries.map((e) => e.key));
  const fresh = incoming.filter((e) => !seen.has(e.key));
  if (fresh.length === 0) return entries;
  const at = (e: PlayLogEntry) => (e.kind === 'roll' ? e.roll.timestamp : e.timestamp);
  return [...entries, ...fresh].sort((a, b) => at(a).localeCompare(at(b))).slice(-PLAY_LOG_LIMIT);
}

export interface PlayRollsOptions {
  character: { id: string; name: string; gameSystem?: string | null };
  user: { id: string; displayName: string };
  /** The campaign's id, when the character has one. */
  campaignId: string | null;
  /** The page's connection to the campaign; absent without one. */
  socket?: typeof socketClient;
  /** Joined to the campaign (the socket's status is connected). */
  joined: boolean;
  /** Joins again (a number that changes each time the page joins), to read the history then. */
  joinedEpoch?: number;
  /** The campaign's session is paused and this user is not its GM: the table is not rolled at. */
  paused: boolean;
  /** What a roll of this sheet is made of, as the field of a roll (components/sheet/useSheetRollTerms.ts). */
  termsOf?: RollTermsOf;
}

export interface PlayRolls {
  entries: PlayLogEntry[];
  /** For the sheet's `onRoll`. */
  roll: SheetRollHandler;
  /** For the sheet's `onRollForResult`: whether the roll was made and the roll itself (null where it was not heard in time), so a natural 20 on an attack can be told. */
  rollForResult: (expression: string, purpose: string) => Promise<{ made: boolean; result: DiceRolledEvent | null }>;
  /** Rolls and resolves with the total (null: not made, or not heard in time); for a cast's damage, an item's roll, a concentration save. */
  rollTotal: (expression: string, purpose: string, damageParts?: DamageRollPart[]) => Promise<number | null>;
  /** A d20 test with foretold d20 `value` as its d20, the value spent by the server: in the roll at a table, by its own request before the page rolls here (a value the sheet does not hold is refused and nothing is rolled); true when made. */
  rollForetold: (value: number, expression: string, purpose: string) => Promise<boolean>;
  /** A roll-menu row that spends a feature (utils/dieRolls.ts): at a table the server pays and rolls, elsewhere it pays first and the page rolls; true when made. */
  rollWithDie: (use: DieUse, expression: string, purpose: string) => Promise<boolean>;
  /** Rolls `count` d20 for the character's owner and the GM alone (secret at a table); null when not rolled. */
  rollForetoldDice: (count: number) => Promise<number[] | null>;
  /** A line of the page's own, such as a cast. */
  addLine: (text: string, who?: string) => void;
  clear: () => void;
  /** Rolls reach the table (the campaign's dice); false: they are worked out here. */
  atTable: boolean;
  /** For the sheet's container, so the stat pressed pulses. */
  onClickCapture: ReturnType<typeof useRollFeedback>['onClickCapture'];
}

export function usePlayRolls({ character, user, campaignId, socket, joined, joinedEpoch = 0, paused, termsOf = () => ({}) }: PlayRollsOptions): PlayRolls {
  const { showToast } = useToast();
  const [entries, setEntries] = useState<PlayLogEntry[]>(() => (campaignId ? [] : stored(character.id)));
  const counter = useRef(0);
  const atTable = !!campaignId && !!socket && joined && !paused;
  const tableRoll = useTableRoll(socket);
  const feedback = useRollFeedback(socket);

  // Without a campaign the log survives a reload; a campaign's comes from the server.
  useEffect(() => {
    if (campaignId) return;
    try { localStorage.setItem(storageKey(character.id), JSON.stringify(entries)); } catch { /* storage full or off: the log stays on the page */ }
  }, [entries, campaignId, character.id]);

  // What the table has rolled: the history on joining, then each roll as it comes.
  useEffect(() => {
    if (!campaignId || !socket || !joined) return;
    let cancelled = false;
    const add = (roll: DiceRolledEvent) => {
      if (!mayDisplayRoll(roll, user.id, false)) return;
      noteRoll(roll);
      setEntries((prev) => merged(prev, [{ key: rollKey(roll), kind: 'roll', roll }]));
    };
    socket.on('dice.rolled', add);
    api.getDiceRolls(campaignId, { limit: HISTORY_ROLLS })
      .then(({ rolls }) => { if (!cancelled) setEntries((prev) => merged(prev, rolls.filter((r) => mayDisplayRoll(r, user.id, false)).map((roll) => ({ key: rollKey(roll), kind: 'roll' as const, roll })))); })
      .catch((error: unknown) => console.error('Could not read the roll history:', errorSummary(error)));
    return () => { cancelled = true; socket.off('dice.rolled', add); };
  }, [campaignId, socket, joined, joinedEpoch, user.id]);

  /** Worked out here with the server's parser, and kept in the log; null when the parser refuses it. */
  const rollHere = (...given: Parameters<typeof rolledHere>): number | null => rolledHere(...given)?.result ?? null;
  const rolledHere = (expression: string, purpose: string, damageParts?: DamageRollPart[]): DiceRolledEvent | null => {
    const problem = diceExpressionProblem(expression);
    if (problem !== null) {
      showToast(`Roll not made: ${problem}`, 'error');
      return null;
    }
    const { kind, label } = rollKindLabel({ purpose });
    const timestamp = new Date().toISOString();
    const breakdown = withDamageParts(rollExpression(expression), damageParts);
    const rolled: DiceRolledEvent = {
      userId: user.id,
      userName: user.displayName,
      characterName: character.name,
      expression,
      result: breakdown.total,
      breakdown,
      purpose: purpose.trim() || null,
      kind: kind ?? 'custom',
      label: label || undefined,
      timestamp,
      secret: false,
      ...termsOf(expression, purpose),
    };
    setEntries((prev) => merged(prev, [{ key: `local-${timestamp}-${counter.current++}`, kind: 'roll', roll: rolled }]));
    return rolled;
  };

  // Whose sheet it is, for the server to name it by. The reroll rules of a 5E sheet's features count at a table (Halfling Lucky); the server refuses the field for another system.
  const rollsFor = { sheetId: character.id, ...(character.gameSystem === 'FIFTH_EDITION' && { characterId: character.id }) };

  const roll: SheetRollHandler = async (expression, purpose, damageParts, weapon) => {
    feedback.sent();
    if (atTable) return tableRoll({ expression, purpose, damageParts, ...termsOf(expression, purpose), ...(weapon && { weapon }), ...rollsFor, characterName: character.name });
    return rollHere(expression, purpose, damageParts) !== null;
  };

  const rollWithResult = async (expression: string, purpose: string) => {
    feedback.sent();
    if (atTable && socket) {
      let made = false;
      const result = await rollForResult(socket, async (r, onMade) => { made = await tableRoll(r, onMade); return made; }, { expression, purpose, ...termsOf(expression, purpose), ...rollsFor, characterName: character.name });
      return { made, result };
    }
    const result = rolledHere(expression, purpose);
    return { made: result !== null, result };
  };

  const rollTotal = (expression: string, purpose: string, damageParts?: DamageRollPart[]) => (atTable && socket
    ? rollForTotal(socket, tableRoll, { expression, purpose, damageParts, ...termsOf(expression, purpose), sheetId: character.id, characterName: character.name })
    : Promise.resolve(rollHere(expression, purpose, damageParts)));

  const rollForetold = async (value: number, expression: string, purpose: string) => {
    feedback.sent();
    if (atTable) return tableRoll({ expression, purpose, ...termsOf(expression, purpose), characterName: character.name, foretold: { characterId: character.id, value } });
    const given = withForetoldD20(expression, value);
    if (given === null) return false;
    try {
      await api.spendForetold(character.id, value);
    } catch (error) {
      showToast(`Roll not made: ${errorSummary(error)}`, 'error');
      return false;
    }
    return rollHere(given, `${purpose} (Foretold ${value})`) !== null;
  };

  const rollWithDie = async (use: DieUse, expression: string, purpose: string) => {
    feedback.sent();
    if (atTable) return tableRoll({ ...tableDieRoll(character.id, use, expression, purpose), ...termsOf(expression, purpose), characterName: character.name });
    try {
      const local = await offTableDieRoll(character.id, use, expression, purpose);
      return rollHere(local.expression, local.purpose) !== null;
    } catch (error) {
      showToast(`Roll not made: ${errorSummary(error)}`, 'error');
      return false;
    }
  };

  const rollForetoldDice = async (count: number) => {
    const expression = `${count}d20`;
    const rolled = atTable && socket
      ? (await rollForResult(socket, tableRoll, { expression, purpose: 'Foretold rolls', characterName: character.name, secret: true }))?.breakdown
      : rollExpression(expression);
    return rolled ? foretoldFromRoll(rolled, count) : null;
  };

  const addLine = (text: string, who?: string) => {
    const timestamp = new Date().toISOString();
    setEntries((prev) => merged(prev, [{ key: `line-${timestamp}-${counter.current++}`, kind: 'line', text, timestamp, who }]));
  };

  return { entries, roll, rollForResult: rollWithResult, rollTotal, rollForetold, rollWithDie, rollForetoldDice, addLine, clear: () => setEntries([]), atTable, onClickCapture: feedback.onClickCapture };
}
