// Added for Mistwarden on 2026-12-22.
/**
 * The log as a list of blocks (model.ts): round heads, and groups under one head (a turn, or the person who rolled) with their entries.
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
import type { LogBlock, LogEntry, LogGroup, LogName, LogSum } from './model';
import { eventEntry, nameOf, ringOf, type LogViewer } from './eventEntry';
import { rollEntry } from './rollEntry';

/** Whose an entry is, or a head: `tokenId` null where the viewer is not told. */
interface Subject { name: LogName; tokenId: string | null }

const rollSubject = (roll: DiceRolledEvent): Subject => ({
  name: nameOf({ name: roll.characterName ?? roll.userName ?? 'A deleted account', realName: roll.realName ?? null }),
  tokenId: roll.fight?.tokenId ?? null,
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

interface Listed { entry: LogEntry; subject: Subject | null; lacks: boolean }

/** The amounts the rows say were taken and given back. A spell's own roll and a plain roll say nothing of that. */
function sumOf(all: readonly Listed[], dmOnly: boolean): LogSum | null {
  const counted = all.filter((l) => (dmOnly || !l.entry.dmOnly) && l.entry.status?.kind !== 'cancelled');
  if (counted.some((l) => l.lacks)) return null;
  const figures = counted.flatMap((l) => l.entry.rows).flatMap(({ result }) => (result?.kind === 'figure' && result.basis === 'taken' ? [result] : []));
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
 * `kept`: the group and the round head each entry stood under last time, filled here; a list that passes it keeps their keys while the
 * entries under them come and go. It belongs to one campaign's log and grows with it: the caller starts a new one when the campaign changes.
 */
export function logBlocks(items: ReadonlyArray<MergedLogItem<DiceRolledEvent>>, viewer: LogViewer, kept: Map<string, string> = new Map()): LogBlock[] {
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
  const groups: Array<{ group: LogGroup; subject: Subject | null; at: string; listed: Listed[] }> = [];
  let round: number | null | undefined;
  let open = null as (typeof groups)[number] | null;
  let openTurn: string | null = null;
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
    const at = item.kind === 'event' ? item.event.createdAt : item.roll.timestamp;
    const itemRound = item.kind === 'event' ? item.event.round : item.roll.fight?.round ?? null;
    if (fights && itemRound !== round) {
      round = itemRound;
      open = null;
      bar = unused(kept.get(`bar:${item.key}`) ?? `round:${round ?? 'none'}`);
      blocks.push({ kind: 'round', key: bar, round });
    }

    const actor = item.kind === 'event' && item.event.actor ? rowCreature(item.event.actor) : null;
    const subject: Subject | null = item.kind === 'roll' ? rollSubject(item.roll) : actor && { name: nameOf(actor), tokenId: actor.tokenId };
    const sentTurn = item.kind === 'event' ? item.event.turn : item.roll.fight?.turn;
    const turn = sentTurn && 'tokenId' in sentTurn ? sentTurn : null;
    const by: Subject | null = turn ? { name: nameOf({ name: turn.name, realName: turn.realName ?? null }), tokenId: turn.tokenId } : subject;
    // A creature that has been shown since gets a head of its own, so that nothing open stands under "(hidden)".
    const stays = open !== null && (turn?.tokenId ?? null) === openTurn && (by && open.subject ? same(by, open.subject) : by === open.subject)
      && (turn !== null || sameStretch(lastAt, Date.parse(at)));
    // The damage that hangs on an attack is part of its entry, for the next one's gap too.
    const hung = (item.kind === 'roll' && item.roll.id && damageOf.get(item.roll.id)) || [];
    lastAt = Math.max(Date.parse(at), ...hung.map((d) => Date.parse(d.roll.timestamp)));

    if (!open || !stays) {
      const group: LogGroup = { kind: 'group', key: unused(kept.get(item.key) ?? `group:${item.key}`), head: null, entries: [] };
      open = { group, subject: by, at, listed: [] };
      openTurn = turn?.tokenId ?? null;
      blocks.push(group);
      groups.push(open);
    }
    for (const { key } of [item, ...hung]) {
      kept.set(key, open.group.key);
      if (bar) kept.set(`bar:${key}`, bar);
    }

    const made: Listed[] = item.kind === 'event'
      ? [{ entry: eventEntry(item.key, item.event, item.rolls, viewer), subject, lacks: lacksAmount(item.event, viewer) }]
      : [
        { entry: rollEntry(item.key, item.roll, hung[0]?.roll), subject, lacks: hung.length > 0 || rolledAlone(item.roll) },
        ...hung.slice(1).map((d) => ({ entry: rollEntry(d.key, d.roll), subject: rollSubject(d.roll), lacks: true })),
      ];
    for (const l of made) {
      // Whose it is, where the head names someone else.
      const who = l.subject && !(open.subject && same(l.subject, open.subject)) ? l.subject.name : null;
      const entry = { ...l.entry, who };
      entry.joined = joins(open.group.entries[open.group.entries.length - 1], entry);
      open.group.entries.push(entry);
      open.listed.push({ ...l, entry });
    }
  }

  for (const { group, subject, at, listed: all } of groups) {
    if (!subject) continue;
    const dmOnly = group.entries.every((e) => e.dmOnly);
    group.head = { name: subject.name, ring: ringOf(subject.tokenId, viewer), at, dmOnly, sum: sumOf(all, dmOnly) };
  }
  return blocks;
}
