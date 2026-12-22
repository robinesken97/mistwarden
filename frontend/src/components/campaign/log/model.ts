// Added for Mistwarden on 2026-12-22.
/**
 * The roll log as a list of blocks: round bars, and groups under one head (a turn, or the person who rolled) with their rows.
 * Pure: it takes today's merged items oldest first (utils/combatEventRows.ts, the sheet's playLogItems.ts) and never sorts them.
 * An attack and the damage rolls that name it (`attackRollId`) are one row; the damage of an attack that is not in the list stands alone.
 * The head is made from what was sent only: a roll whose turn the viewer is not told joins the open turn under its roller's name.
 */

import type { CombatEventSent } from '@/utils/rules/effects/combatEvent';
import type { DiceRolledEvent } from '@/types';

export type LogSource<R extends DiceRolledEvent = DiceRolledEvent> =
  | { kind: 'roll'; key: string; roll: R }
  | { kind: 'line'; key: string; text: string; timestamp: string; who?: string }
  | { kind: 'event'; key: string; event: CombatEventSent; rolls: R[] };

/** `who`: set where the row is someone else's than its group's head. */
export type LogRow<R extends DiceRolledEvent = DiceRolledEvent> =
  | { kind: 'roll'; key: string; roll: R; damage: R[]; who?: string }
  | { kind: 'line'; key: string; text: string; timestamp: string; who?: string }
  | { kind: 'event'; key: string; event: CombatEventSent; rolls: R[]; who?: undefined };

/** `hidden`: the name is one the players are not sent. `tokenId`: whose ring stands beside the head, where the viewer is told. */
export interface LogHead { name: string; turn: boolean; hidden: boolean; tokenId?: string }

export type LogBlock<R extends DiceRolledEvent = DiceRolledEvent> =
  | { kind: 'round'; key: string; round: number }
  | { kind: 'group'; key: string; head: LogHead | null; at: string; rows: LogRow<R>[] };

/** A person's rolls further apart than this get a head of their own, so that the head's time stays true. */
export const HEAD_GAP_MS = 5 * 60_000;

export const rollSubject = (roll: DiceRolledEvent): string => roll.realName ?? roll.characterName ?? roll.userName ?? 'A deleted account';

export function logBlocks<R extends DiceRolledEvent>(items: ReadonlyArray<LogSource<R>>): Array<LogBlock<R>> {
  const listed = new Set(items.flatMap((i) => (i.kind === 'roll' && i.roll.id ? [i.roll.id] : [])));
  const damageOf = new Map<string, R[]>();
  const linked = (roll: R) => roll.attackRollId !== undefined && roll.attackRollId !== roll.id && listed.has(roll.attackRollId);
  for (const item of items) {
    if (item.kind !== 'roll' || !linked(item.roll)) continue;
    const id = item.roll.attackRollId!;
    damageOf.set(id, [...(damageOf.get(id) ?? []), item.roll]);
  }

  const blocks: Array<LogBlock<R>> = [];
  let round: number | null = null;
  // The open group, what it is grouped by, and when its last row was made.
  let open = null as Extract<LogBlock<R>, { kind: 'group' }> | null;
  let openBy = '';
  let openAt = 0;

  for (const item of items) {
    if (item.kind === 'roll' && linked(item.roll)) continue;
    const roll = item.kind === 'roll' ? item.roll : null;
    const at = item.kind === 'event' ? item.event.createdAt : item.kind === 'line' ? item.timestamp : item.roll.timestamp;
    // A sheet's line carries no fight of its own: it leaves the round as it is.
    const itemRound: number | null = roll ? roll.fight?.round ?? null : item.kind === 'event' ? item.event.round : round;
    if (itemRound !== round) {
      round = itemRound;
      open = null;
      if (round !== null) blocks.push({ kind: 'round', key: `round:${item.key}`, round });
    }

    const turn = roll ? roll.fight?.turn : item.kind === 'event' ? item.event.turn : null;
    const name = item.kind === 'roll' ? rollSubject(item.roll) : item.kind === 'line' ? item.who : item.event.actor?.name;
    let head: LogHead | null;
    let by: string;
    let joins: boolean;
    if (turn && 'tokenId' in turn) {
      head = { name: turn.realName ?? turn.name, turn: true, hidden: !!turn.realName, tokenId: turn.tokenId };
      by = `turn:${turn.tokenId}`;
      joins = openBy === by;
    } else if (open?.head?.turn && itemRound !== null) {
      // The turn is not ours to know: the row joins the one that is open, under its own name.
      head = open.head;
      by = openBy;
      joins = true;
    } else if (item.kind === 'event') {
      head = null;
      by = 'none';
      joins = false;
    } else if (item.kind === 'line') {
      // The sheet's own line: under the head that is open unless it names someone else.
      joins = open?.head != null && (!name || name === open.head.name);
      head = joins ? open!.head : name ? { name, turn: false, hidden: false } : null;
      by = joins ? openBy : `name:${name ?? ''}`;
    } else {
      head = { name: name!, turn: false, hidden: !!roll!.realName, tokenId: roll!.fight?.tokenId };
      by = `name:${name}`;
      joins = openBy === by && Date.parse(at) - openAt <= HEAD_GAP_MS;
    }

    if (!open || !joins) {
      open = { kind: 'group', key: `group:${item.key}`, head, at, rows: [] };
      openBy = by;
      blocks.push(open);
    }
    openAt = Date.parse(at);

    // Whose row it is, where the head does not say so: by token where both are known, else by name.
    const headToken = open.head?.tokenId;
    const rowToken = roll?.fight?.tokenId;
    const other = !!open.head && !!name && (headToken && rowToken ? headToken !== rowToken : name !== open.head.name);
    const who = other ? name : undefined;
    if (item.kind === 'roll') open.rows.push({ kind: 'roll', key: item.key, roll: item.roll, damage: (item.roll.id && damageOf.get(item.roll.id)) || [], who });
    else if (item.kind === 'line') open.rows.push({ kind: 'line', key: item.key, text: item.text, timestamp: item.timestamp, who });
    else open.rows.push({ kind: 'event', key: item.key, event: item.event, rolls: item.rolls });
  }
  return blocks;
}
