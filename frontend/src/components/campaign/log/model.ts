// Added for Mistwarden on 2026-12-22.
/**
 * The roll log as a list of blocks: round bars, and groups under one head (a turn, or the person who rolled) with their rows.
 * Pure: it takes today's merged items oldest first (utils/combatEventRows.ts, the sheet's playLogItems.ts) and never sorts them.
 * An attack and the first damage roll that names it (`attackRollId`) are one row; every further one is a row of its own right after it, so
 * no number is ever a sum of several rolls. The damage of an attack that is not in the list stands alone.
 * The head is made from what was sent only: a roll in a fight whose turn the viewer is not told never stands under another's turn,
 * it gets a head of its own by the name the viewer is sent.
 */

import type { CombatEventSent } from '@/utils/rules/effects/combatEvent';
import type { DiceRolledEvent } from '@/types';

export type LogSource<R extends DiceRolledEvent = DiceRolledEvent> =
  | { kind: 'roll'; key: string; roll: R }
  | { kind: 'line'; key: string; text: string; timestamp: string; who?: string }
  | { kind: 'event'; key: string; event: CombatEventSent; rolls: R[] };

/**
 * `who`: set where the row is someone else's than its group's head. `hidden`: the row's name is one the players are not sent, and no head over it says so.
 * `said`: the head over an event already names its actor, so the event's own line of it can go.
 */
export type LogRow<R extends DiceRolledEvent = DiceRolledEvent> =
  | { kind: 'roll'; key: string; roll: R; damage?: R; who?: string; hidden?: boolean }
  | { kind: 'line'; key: string; text: string; timestamp: string; who?: string }
  | { kind: 'event'; key: string; event: CombatEventSent; rolls: R[]; said: boolean };

/** `hidden`: the name is one the players are not sent. `tokenId`: whose ring stands beside the head, where the viewer is told. */
export interface LogHead { name: string; turn: boolean; hidden: boolean; tokenId?: string }

export type LogBlock<R extends DiceRolledEvent = DiceRolledEvent> =
  | { kind: 'round'; key: string; round: number }
  | { kind: 'group'; key: string; head: LogHead | null; at: string; rows: LogRow<R>[] };

/**
 * A row further than this from the row before it, or in another quarter hour of the clock, starts a new head under a person's name, so that
 * a head's time stays true. Measured from the row before alone: the oldest entry may drop off and no head moves.
 */
export const HEAD_GAP_MS = 5 * 60_000;
const QUARTER_MS = 15 * 60_000;
// `before` is later than `now` where a damage rolled since hangs on the attack above.
const sameStretch = (before: number, now: number) => now - before <= HEAD_GAP_MS && Math.floor(now / QUARTER_MS) <= Math.floor(before / QUARTER_MS);

/** The characters' pictures by their name, as a head names them. */
export const characterPictures = (characters: ReadonlyArray<{ name: string; tokenImageUrl?: string | null }>): Record<string, string> =>
  Object.fromEntries(characters.flatMap((c) => (c.tokenImageUrl ? [[c.name, c.tokenImageUrl]] : [])));

export const rollSubject = (roll: DiceRolledEvent): string => roll.realName ?? roll.characterName ?? roll.userName ?? 'A deleted account';

/**
 * `kept`: the group and the round bar each entry stood under last time, filled here; a list that passes it keeps their keys while the
 * entries under them come and go.
 */
export function logBlocks<R extends DiceRolledEvent>(items: ReadonlyArray<LogSource<R>>, kept: Map<string, string> = new Map()): Array<LogBlock<R>> {
  const listed = new Set(items.flatMap((i) => (i.kind === 'roll' && i.roll.id ? [i.roll.id] : [])));
  const damageOf = new Map<string, Array<{ key: string; roll: R }>>();
  const linked = (roll: R) => roll.attackRollId !== undefined && roll.attackRollId !== roll.id && listed.has(roll.attackRollId);
  for (const item of items) {
    if (item.kind !== 'roll' || !linked(item.roll)) continue;
    const id = item.roll.attackRollId!;
    damageOf.set(id, [...(damageOf.get(id) ?? []), item]);
  }

  const blocks: Array<LogBlock<R>> = [];
  let round: number | null = null;
  // The open group and what it is grouped by.
  let open = null as Extract<LogBlock<R>, { kind: 'group' }> | null;
  let openBy = '';
  let lastAt = 0;
  let bar: string | null = null;
  const used = new Set<string>();
  const unused = (key: string) => {
    let free = key;
    for (let n = 2; used.has(free); n++) free = `${key}:${n}`;
    used.add(free);
    return free;
  };

  for (const item of items) {
    if (item.kind === 'roll' && linked(item.roll)) continue;
    const roll = item.kind === 'roll' ? item.roll : null;
    const at = item.kind === 'event' ? item.event.createdAt : item.kind === 'line' ? item.timestamp : item.roll.timestamp;
    // A sheet's line carries no fight of its own: it leaves the round as it is.
    const itemRound: number | null = roll ? roll.fight?.round ?? null : item.kind === 'event' ? item.event.round : round;
    if (itemRound !== round) {
      round = itemRound;
      open = null;
      bar = round === null ? null : unused(kept.get(`bar:${item.key}`) ?? `round:${round}`);
      if (bar) blocks.push({ kind: 'round', key: bar, round: round! });
    }

    const turn = roll ? roll.fight?.turn : item.kind === 'event' ? item.event.turn : null;
    const name = item.kind === 'roll' ? rollSubject(item.roll) : item.kind === 'line' ? item.who : item.event.actor?.name;
    let head: LogHead | null;
    let by: string;
    let joins: boolean;
    if (turn && 'tokenId' in turn) {
      head = { name: turn.realName ?? turn.name, turn: true, hidden: !!turn.realName, tokenId: turn.tokenId };
      // A creature that has been shown since gets a head of its own, so that nothing open stands under "(hidden)".
      by = `turn:${turn.tokenId}:${head.hidden}`;
      joins = openBy === by;
    } else if (item.kind === 'event') {
      head = null;
      by = 'none';
      joins = false;
    } else if (item.kind === 'line') {
      // The sheet's own line: under the head that is open unless it names someone else or comes later.
      joins = open?.head != null && (!name || name === open.head.name) && sameStretch(lastAt, Date.parse(at));
      head = joins ? open!.head : name ? { name, turn: false, hidden: false } : null;
      by = joins ? openBy : `name:${name ?? ''}:false`;
    } else {
      head = { name: name!, turn: false, hidden: !!roll!.realName, tokenId: roll!.fight?.tokenId };
      by = `name:${name}:${head.hidden}`;
      joins = openBy === by && sameStretch(lastAt, Date.parse(at));
    }
    // The damage that hangs on an attack is part of its row, for the next row's gap too.
    const hung = (roll?.id && damageOf.get(roll.id)) || [];
    lastAt = Math.max(Date.parse(at), ...hung.map((d) => Date.parse(d.roll.timestamp)));

    if (!open || !joins) {
      open = { kind: 'group', key: unused(kept.get(item.key) ?? `group:${item.key}`), head, at, rows: [] };
      openBy = by;
      blocks.push(open);
    }
    for (const { key } of [item, ...hung]) {
      kept.set(key, open.key);
      if (bar) kept.set(`bar:${key}`, bar);
    }

    // Whose row it is, where the head does not say so: by token where both are known, else by name.
    const headNow = open.head;
    const otherThanHead = (by: string | undefined, token: string | undefined, hidden: boolean) =>
      !!headNow && !!by && (headNow.tokenId && token ? headNow.tokenId !== token : by !== headNow.name || hidden !== headNow.hidden);
    const rollRow = (key: string, r: R, damage?: R): LogRow<R> => {
      const other = otherThanHead(rollSubject(r), r.fight?.tokenId, !!r.realName);
      return { kind: 'roll', key, roll: r, damage, who: other ? rollSubject(r) : undefined, hidden: !!r.realName && !(headNow?.hidden && !other) };
    };
    if (item.kind === 'roll') {
      const [first, ...more] = hung;
      open.rows.push(rollRow(item.key, item.roll, first?.roll), ...more.map((m) => rollRow(m.key, m.roll)));
    } else if (item.kind === 'line') {
      const who = otherThanHead(name, undefined, !!headNow?.hidden) ? name : undefined;
      open.rows.push({ kind: 'line', key: item.key, text: item.text, timestamp: item.timestamp, who });
    } else {
      // In doubt the event names its actor itself: the same creature, in the same state, and nothing secret to mark.
      const actor = item.event.actor;
      const said = !!headNow && !!actor && 'tokenId' in actor && actor.tokenId === headNow.tokenId
        && (actor.realName ?? actor.name) === headNow.name && !!actor.realName === headNow.hidden && !item.event.secret;
      open.rows.push({ kind: 'event', key: item.key, event: item.event, rolls: item.rolls, said });
    }
  }
  return blocks;
}
