// Added for Mistwarden on 2026-12-22.
/**
 * The log as a list of blocks (model.ts): round heads, groups under one head (a turn, or the person who rolled) with their entries, and what was said.
 * Pure: it takes the merged items oldest first (utils/combatEventRows.ts mergeEventRolls) and never sorts them.
 * An attack and the first damage roll that names it (`attackRollId`) are one entry; every further one is an entry of its own right after it,
 * so no number is ever a sum of several rolls. The damage of an attack that is not in the list stands alone.
 * The heads are made from what was sent only: what was done in a fight whose turn the viewer is not told never stands under another's turn,
 * it gets a head of its own by the name the viewer is sent.
 */

import type { DiceRolledEvent } from '@/types';
import { rowCreature, type MergedLogItem } from '@/utils/combatEventRows';
import { rollKindLabel } from '@/utils/rollKinds';
import type { CombatEventSent } from '@/utils/rules/effects/combatEvent';
import type { LogBlock, LogEntry, LogGroup, LogName, LogRoller, LogRoundHead, LogRow, LogSaid, LogSum } from './model';
import { eventEntry, nameOf, ringOf, rollName, type LogViewer } from './eventEntry';
import { rollEntry } from './rollEntry';

/** Whose an entry is, or a head: `tokenId` null where the viewer is not told. `userId`: who rolled it, where a roll says whose it is. */
interface Subject { name: LogName; tokenId: string | null; userId?: string | null; roller?: LogRoller | null }

const rollSubject = (roll: DiceRolledEvent, viewer: LogViewer): Subject => ({
  roller: viewer.rolledBy?.(roll),
  name: rollName(roll),
  tokenId: roll.fight?.tokenId ?? null,
  userId: roll.userId,
});

/** By token where both are known, else by name. */
const same = (a: Subject, b: Subject): boolean =>
  (a.tokenId && b.tokenId ? a.tokenId === b.tokenId : a.name.text === b.name.text) && !a.name.hidden === !b.name.hidden;

/**
 * An entry further than this from the one before it, or in another quarter hour of the clock, starts a new head under a person's name, so
 * that a head's time stays true. Measured from the entry before alone: the oldest entry may drop off and no head moves.
 */
export const HEAD_GAP_MS = 5 * 60_000;
const QUARTER_MS = 15 * 60_000;
// `before` is later than `now` where a damage rolled since hangs on the attack above.
const sameStretch = (before: number, now: number) => now - before <= HEAD_GAP_MS && Math.floor(now / QUARTER_MS) <= Math.floor(before / QUARTER_MS);

/** An amount that belongs to this event's targets and that this viewer has not been sent. Never told by why it is missing (`awaitsDamage`). */
const lacksAmount = (event: CombatEventSent, { isGm }: LogViewer): boolean => event.targets.some((t) => {
  // Waiting, or the DM's call: whatever was rolled is no result yet.
  if (t.pending || t.outcome === null) return !!event.damage || !!event.heal || event.against?.kind === 'ac';
  // The DM is sent all of an applied event: a passed save without damage took none (Evasion, Sculpt Spells).
  const spared = t.outcome === 'success' && (event.onSuccess?.damage === 'none' || (isGm && event.stage === 'applied' && !t.damage));
  const hurt = t.outcome === 'hit' || (!!event.damage && t.outcome !== 'miss' && !spared);
  return (hurt && t.damage?.amount === undefined) || (!!event.heal && !t.heal?.withheld && t.heal?.amount === undefined);
});

/** Damage or healing rolled by itself: who took how much of it is not told. */
const rolledAlone = (roll: DiceRolledEvent) => ['damage', 'heal'].includes(rollKindLabel(roll).kind ?? '');

/** Which of an entry's rows wait for the dice of roll `key`, see LogRow `late`. `hungOn`: the damage that stands in an attack's row. */
function lateRow(item: MergedLogItem<DiceRolledEvent>, entry: LogEntry, hungOn: string | undefined, key: string): (row: LogRow, i: number) => LogRow['late'] {
  if (item.kind === 'roll') return () => (entry.key === key ? 'all' : hungOn === key ? 'result' : undefined);
  const { event, rolls } = item;
  if (event.roll?.rollId === key) return () => 'all';
  if (event.damage?.rollId === key || event.heal?.rollId === key) return (row) => (event.against?.kind === 'ac' || (entry.head && row !== entry.head) ? 'result' : 'all');
  if (event.targets.length === 0) return () => (rolls.some((r) => r.id === key) ? 'all' : undefined);
  return (row, i) => (row !== entry.head && event.targets[i].roll?.rollId === key ? 'all' : undefined);
}

interface Listed { entry: LogEntry; subject: Subject | null; lacks: boolean }

/** The amounts the rows say were taken and given back. A spell's own roll and a plain roll say nothing of that. */
function sumOf(all: readonly Listed[], dmOnly: boolean): LogSum | null {
  const counted = all.filter((l) => (dmOnly || !l.entry.dmOnly) && l.entry.status?.kind !== 'cancelled');
  if (counted.some((l) => l.lacks)) return null;
  const figures = counted.flatMap((l) => l.entry.rows).flatMap(({ result }) => (result?.kind === 'figure' && result.basis === 'taken' && !result.takenBack ? [result] : []));
  // A proposed amount may still change.
  if (figures.length < 2 || figures.some((f) => !f.applied)) return null;
  const total = (of: 'damage' | 'heal') => figures.filter((f) => f.of === of).reduce((sum, f) => sum + f.value, 0);
  const hits = figures.filter((f) => f.of === 'damage');
  const types = new Set(hits.flatMap((f) => (f.types.length > 0 ? f.types.map((t) => t.type) : [null])));
  return {
    damage: hits.length > 0 ? { total: total('damage'), type: types.size === 1 ? [...types][0] : null } : null,
    heal: figures.length > hits.length ? total('heal') : null,
  };
}

/** Rows of targets under one head follow each other in one box. */
const isTargetRows = (e: LogEntry) => e.head === null && e.status === null && e.rows[0]?.ring.kind === 'creature';
const joins = (before: LogEntry | undefined, e: LogEntry) =>
  !!before && isTargetRows(before) && isTargetRows(e) && before.dmOnly === e.dmOnly && before.who?.text === e.who?.text;

/**
 * The keys of `blocks`, given only now that every entry is under its own: a block keeps the key any of its entries stood under last time
 * (older ones may have joined above them, the oldest may have dropped off), and one that has none makes its own of its first entry.
 */
function giveKeys(blocks: ReadonlyArray<{ block: LogGroup | LogRoundHead; items: readonly string[]; own: string }>, kept: Map<string, string>, prefix: string) {
  const used = new Set<string>();
  const unnamed = blocks.filter(({ block, items }) => {
    block.key = items.map((i) => kept.get(prefix + i)).find((key) => key !== undefined && !used.has(key)) ?? '';
    if (block.key) used.add(block.key);
    return !block.key;
  });
  for (const { block, own } of unnamed) {
    block.key = own;
    for (let n = 2; used.has(block.key); n++) block.key = `${own}:${n}`;
    used.add(block.key);
  }
  for (const { block, items } of blocks) for (const i of items) kept.set(prefix + i, block.key);
}

/**
 * `kept`: the group and the round head each entry stood under last time, filled here; a list that passes it keeps their keys while the
 * entries under them come and go. It belongs to one campaign's log and grows with it: the caller starts a new one when the campaign changes.
 * `said`: the messages, oldest first; each stands where its time puts it and ends the group before it.
 */
export function logBlocks(items: ReadonlyArray<MergedLogItem<DiceRolledEvent>>, viewer: LogViewer, kept: Map<string, string> = new Map(), said: readonly LogSaid[] = []): LogBlock[] {
  const listed = new Set(items.flatMap((i) => (i.kind === 'roll' && i.roll.id ? [i.roll.id] : [])));
  const linked = (roll: DiceRolledEvent) => roll.attackRollId !== undefined && roll.attackRollId !== roll.id && listed.has(roll.attackRollId);
  const damageOf = new Map<string, Array<{ key: string; roll: DiceRolledEvent }>>();
  for (const item of items) {
    if (item.kind !== 'roll' || !linked(item.roll)) continue;
    const id = item.roll.attackRollId!;
    damageOf.set(id, [...(damageOf.get(id) ?? []), item]);
  }

  // "Outside a fight" is said only where the log has a fight.
  const fights = items.some((i) => (i.kind === 'event' ? i.event.round !== null : !!i.roll.fight));
  const blocks: LogBlock[] = [];
  const groups: Array<{ group: LogGroup; subject: Subject | null; at: string; listed: Listed[]; items: string[] }> = [];
  const rounds: Array<{ block: LogRoundHead; items: string[]; own: string }> = [];
  let round: number | null | undefined;
  let open = null as (typeof groups)[number] | null;
  let openTurn: string | null = null;
  let lastAt = 0;
  let next = 0;

  for (const item of items) {
    if (item.kind === 'roll' && linked(item.roll)) continue;
    const at = item.kind === 'event' ? item.event.createdAt : item.roll.timestamp;
    for (; next < said.length && Date.parse(said[next].at) < Date.parse(at); next++) {
      blocks.push(said[next]);
      open = null;
    }
    const itemRound = item.kind === 'event' ? item.event.round : item.roll.fight?.round ?? null;
    if (fights && itemRound !== round) {
      round = itemRound;
      open = null;
      const block: LogRoundHead = { kind: 'round', key: '', round };
      rounds.push({ block, items: [], own: `round:${round ?? 'none'}` });
      blocks.push(block);
    }

    const actor = item.kind === 'event' && item.event.actor ? rowCreature(item.event.actor) : null;
    const subject: Subject | null = item.kind === 'roll' ? rollSubject(item.roll, viewer) : actor && { name: nameOf(actor), tokenId: actor.tokenId };
    const sentTurn = item.kind === 'event' ? item.event.turn : item.roll.fight?.turn;
    const turn = sentTurn && 'tokenId' in sentTurn ? sentTurn : null;
    const whose: Subject | null = turn ? { name: nameOf({ name: turn.name, realName: turn.realName ?? null }), tokenId: turn.tokenId } : subject;
    // Under another's turn its head names no one for this roll.
    const by = whose && turn ? { ...whose, roller: subject && same(subject, whose) ? subject.roller : null } : whose;
    // A creature that has been shown since gets a head of its own, so that nothing open stands under "(hidden)".
    const stays = open !== null && (turn?.tokenId ?? null) === openTurn && (by && open.subject ? same(by, open.subject) : by === open.subject)
      // Another's press gets a head that names them.
      && (by?.roller?.shown ?? null) === (open.subject?.roller?.shown ?? null) && (turn !== null || sameStretch(lastAt, Date.parse(at)));
    // The damage that hangs on an attack is part of its entry, for the next one's gap too.
    const hung = (item.kind === 'roll' && item.roll.id && damageOf.get(item.roll.id)) || [];
    lastAt = Math.max(Date.parse(at), ...hung.map((d) => Date.parse(d.roll.timestamp)));

    if (!open || !stays) {
      const group: LogGroup = { kind: 'group', key: '', head: null, entries: [] };
      open = { group, subject: by, at, listed: [], items: [] };
      openTurn = turn?.tokenId ?? null;
      blocks.push(group);
      groups.push(open);
    }
    const keys = [item.key, ...hung.map((d) => d.key)];
    open.items.push(...keys);
    rounds[rounds.length - 1]?.items.push(...keys);

    const made: Listed[] = item.kind === 'event'
      ? [{ entry: eventEntry(item.key, item.event, item.rolls, viewer), subject, lacks: lacksAmount(item.event, viewer) }]
      : [
        { entry: rollEntry(item.key, item.roll, hung[0]?.roll), subject, lacks: hung.length > 0 || rolledAlone(item.roll) },
        ...hung.slice(1).map((d) => ({ entry: rollEntry(d.key, d.roll), subject: rollSubject(d.roll, viewer), lacks: true })),
      ];
    if (viewer.rolling) {
      const key = viewer.rolling;
      made.forEach((l, n) => {
        const late = lateRow(item, l.entry, n === 0 ? hung[0]?.key : undefined, key);
        const mark = (row: LogRow, i: number) => { const is = late(row, i); return is ? { ...row, late: is } : row; };
        l.entry = { ...l.entry, head: l.entry.head && mark(l.entry.head, 0), rows: l.entry.rows.map(mark) };
      });
    }
    for (const l of made) {
      // Whose it is, where the head names someone else.
      const who = l.subject && !(open.subject && same(l.subject, open.subject)) ? l.subject.name : null;
      // What is hidden from others and still sent to a player is that player's own.
      const entry: LogEntry = { ...l.entry, who, ...(l.entry.dmOnly && !viewer.isGm && { own: true }) };
      entry.joined = joins(open.group.entries[open.group.entries.length - 1], entry);
      open.group.entries.push(entry);
      open.listed.push({ ...l, entry });
    }
  }

  blocks.push(...said.slice(next));
  giveKeys(groups.map(({ group, items: own }) => ({ block: group, items: own, own: `group:${own[0]}` })), kept, '');
  giveKeys(rounds, kept, 'bar:');

  for (const { group, subject, at, listed: all } of groups) {
    if (!subject) continue;
    const dmOnly = group.entries.every((e) => e.dmOnly);
    const found = ringOf(subject.tokenId, viewer);
    // Outside a fight a roll names no token: a player's still wears their ring.
    const ring = found.kind === 'creature' && !found.token && subject.userId && viewer.players?.has(subject.userId) ? { ...found, player: true as const } : found;
    const sum = sumOf(all, dmOnly), waits = sum && group.entries.some((e) => e.head?.late || e.rows.some((r) => r.late));
    group.head = { name: subject.name, ring, at, dmOnly, ...(dmOnly && !viewer.isGm && { own: true }), ...(subject.roller && { by: subject.roller }), sum: waits ? { ...sum, late: true } : sum };
  }
  return blocks;
}
