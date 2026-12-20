// Added for Mistwarden on 2026-12-19.
// ============================================
// What the new log forms (B, A, N) draw, read once from the viewer's own copy of the fight: the log's merged list (utils/combatEventRows
// mergeEventRolls, as the live logs build it) as acts in order, each with who did it, what, the number they rolled and the creatures it
// met. Nothing is looked up and nothing is hidden here: what the server withheld is absent.
// ============================================

import type { DiceRolledEvent } from '@/types';
import { combatEventRows, mergeEventRolls, rowCreature, type CombatEventHead, type CombatTargetRow, type MergedLogItem, type RowCreature } from '@/utils/combatEventRows';
import { rollKindLabel, rollParts, type RollKind } from '@/utils/rollKinds';
import { damageByType } from '@/utils/rules/effects/damageParts';
import type { CombatEventSent } from '@/utils/rules/effects/combatEvent';
import type { DamageType } from '@/utils/rules/effects/model';
import type { HitPart } from '@/utils/rules/effects/res';
import { PLACES, turnCreature, type FightEvent, type Viewer } from './data';

export type LogItem = MergedLogItem<DiceRolledEvent>;

/** One thing a creature did. */
export interface Act {
  key: string;
  item: LogItem;
  kind: 'attack' | 'cast' | 'heal' | RollKind | 'custom';
  who: RowCreature;
  /** "Longsword", "Fireball", "Perception". */
  what: string;
  /** "check", "save": the word after the name of a roll that needs it. */
  word: string | null;
  head: CombatEventHead | null;
  rows: CombatTargetRow[];
  /** The d20 the actor rolled (an attack's, a check's); its `total` even where the roll itself is not in the log. */
  roll: DiceRolledEvent | null;
  total: number | null;
  /** The damage or healing the actor rolled. */
  rolled: { total: number; parts: HitPart[]; roll: DiceRolledEvent | null } | null;
  /** An attack nobody was picked for. */
  noTarget: boolean;
  secret: boolean;
  /** A bow or a sling, not a blade: the symbol of the deed. */
  ranged: boolean;
  time: string;
  round: number | null;
  turn: RowCreature | null;
  /** The actor acts on its own turn: the turn's head names it. */
  own: boolean;
}

/** The viewer's fight as the log's merged list, oldest first. */
export function logItems(events: Readonly<Record<string, CombatEventSent>>, rolls: readonly DiceRolledEvent[]): LogItem[] {
  return mergeEventRolls({ rolls, order: 'oldestFirst', events, rendered: Object.keys(events) });
}

const place = (roll: DiceRolledEvent, viewer: Viewer) => {
  const p = PLACES[roll.id ?? ''];
  return { tokenId: p?.tokenId ?? null, round: p?.round ?? null, turn: p?.turnOf ? rowCreature(turnCreature(viewer)) : null };
};

export function toActs(items: readonly LogItem[], viewer: Viewer): Act[] {
  const acts: Act[] = [];
  for (const item of items) {
    if (item.kind === 'event') {
      const { head, rows } = combatEventRows(item.event, { viewerIsGm: viewer === 'gm' });
      const find = (id: string | null | undefined) => item.rolls.find((r) => r.id === id) ?? null;
      const turn = item.event.turn && rowCreature(item.event.turn);
      const who = head.actor ?? { name: '', realName: null, tokenId: null, masked: false };
      const heal = item.event.kind === 'heal' ? item.rolls.find((r) => r.kind === 'heal') ?? null : null;
      acts.push({
        key: item.key, item, kind: item.event.kind === 'heal' ? 'heal' : head.spell ? 'cast' : 'attack', who, what: head.spell?.name ?? (item.event as FightEvent).weapon?.name ?? 'Attack', word: null, head, rows,
        roll: find(head.roll?.rollId), total: head.roll?.total ?? null,
        rolled: heal ? { total: heal.result, parts: [], roll: heal } : head.damage && { total: head.damage.total, parts: head.damage.parts, roll: find(head.damage.rollId) },
        noTarget: false, secret: head.secret, ranged: (item.event as FightEvent).weapon?.ranged === true, time: head.createdAt, round: head.round, turn, own: turn?.tokenId != null && turn.tokenId === who.tokenId,
      });
      continue;
    }
    const { roll } = item;
    const { kind, label } = rollKindLabel(roll);
    const { tokenId, round, turn } = place(roll, viewer);
    const what = rollParts(kind, label).what || label || 'Roll';
    const before = acts[acts.length - 1];
    // shortcut: an attack and its damage with no target are two rolls the server does not link; the same roller, name and weapon one after the other are one shot. Link them on the server before this is built.
    if (kind === 'damage' && before?.noTarget && !before.rolled && before.who.tokenId === tokenId && before.what === what) {
      before.rolled = { total: roll.result, parts: damageByType(roll) ?? [], roll };
      continue;
    }
    acts.push({
      key: item.key, item, kind: kind ?? 'custom', who: { name: roll.characterName ?? roll.userName ?? '', realName: roll.realName ?? null, tokenId, masked: false }, what, word: kind === 'check' || kind === 'save' ? kind : null,
      head: null, rows: [], roll, total: roll.result, rolled: null, noTarget: kind === 'attack', secret: roll.secret === true, ranged: PLACES[roll.id ?? '']?.ranged === true, time: roll.timestamp, round, turn, own: turn !== null && turn.tokenId === tokenId,
    });
  }
  return acts;
}

/** What an act cost (or gave) a creature, as its figure: the types' symbols and the amount. Null: nothing to show. */
export interface Figure { amount: number; types: DamageType[]; heal: boolean; /** Not applied yet, or the rolled sum where the viewer is not sent what the creature took: muted. */ open: boolean; tip: string | null }

const typesOf = (parts: readonly HitPart[] | undefined) => (parts ?? []).flatMap((p) => (p.type ? [p.type] : []));

export function figureOf(act: Act, row: CombatTargetRow): Figure | null {
  const types = typesOf(act.rolled?.parts);
  if (row.heal?.amount != null) return { amount: row.heal.amount, types: [], heal: true, open: !row.heal.applied, tip: null };
  if (row.damage?.amount != null) return { amount: row.damage.amount, types, heal: false, open: !row.damage.applied, tip: row.damage.changed ? `${row.damage.rolled} rolled.` : null };
  // A player is not told what a creature took: an attack's dice are on the table, so the sum stands here, muted, as rolled.
  if (act.kind === 'attack' && row.outcome === 'hit' && act.rolled) return { amount: act.rolled.total, types, heal: false, open: true, tip: `${act.rolled.total} rolled.` };
  return null;
}

/** The word a damage figure stands with where it stands alone: its type ("slashing"), or "damage" when there are several (the types follow in words). No word for healing or a total. */
export const damageWord = (figure: Figure): string | null => (figure.heal || figure.types.length === 0 ? null : figure.types.length === 1 ? figure.types[0] : 'damage');

/** The row of an act whose figure carries the words: the first one with damage. Later rows keep their symbols alone. */
export function wordRow(act: Act): CombatTargetRow | null {
  return act.rows.find((r) => { const f = figureOf(act, r); return f !== null && damageWord(f) !== null; }) ?? null;
}

/** The figure an act has of its own: a check's total, the damage of a shot without a target. */
export function ownFigure(act: Act): Figure | null {
  if (act.head) return null;
  if (act.noTarget) return act.rolled && { amount: act.rolled.total, types: typesOf(act.rolled.parts), heal: false, open: false, tip: null };
  return act.total === null ? null : { amount: act.total, types: act.kind === 'damage' ? typesOf(damageByType(act.item.kind === 'roll' ? act.item.roll : { result: 0 }) ?? []) : [], heal: act.kind === 'heal', open: false, tip: null };
}

/** Every figure and total of a list as text, for its one figure box; from what was sent, so a withheld number never widens it. */
export const figuresOf = (acts: readonly Act[]): string[] => acts.flatMap((a) => [ownFigure(a), ...a.rows.map((r) => figureOf(a, r))].flatMap((f) => (f ? [String(f.amount)] : [])));
export const mostTypes = (acts: readonly Act[]): number => Math.max(1, ...acts.flatMap((a) => [ownFigure(a), ...a.rows.map((r) => figureOf(a, r))].map((f) => f?.types.length ?? 0)));

/** The acts cut into rounds, and each round into runs of one creature's turn. Heads come from what this viewer is shown, so a turn nobody here sees has none. */
export interface Run { key: string; turn: RowCreature | null; acts: Act[] }
export interface Round { key: string; round: number | null; runs: Run[] }
export function rounds(acts: readonly Act[]): Round[] {
  const out: Round[] = [];
  for (const act of acts) {
    let round = out[out.length - 1];
    if (!round || round.round !== act.round) out.push(round = { key: `round:${act.key}`, round: act.round, runs: [] });
    const run = round.runs[round.runs.length - 1];
    const id = act.turn?.tokenId ?? null;
    if (run && (run.turn?.tokenId ?? null) === id) run.acts.push(act);
    else round.runs.push({ key: `turn:${act.key}`, turn: act.turn, acts: [act] });
  }
  return out;
}
