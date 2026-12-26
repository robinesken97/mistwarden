// Added for Mistwarden on 2026-12-19.
// ============================================
// The combat events (stores/combatEventsStore.ts) as the rows a log draws: the
// Log tab, the sheet's wide log, the target pick's log (all drawn by
// components/campaign/combat/EventLog.tsx). Pure: no component,
// no store, no token lookup. A screen passes in the events it read from the
// store and the rolls of its own dice log; nothing here knows the viewer
// beyond what the server sent them.
//
// The rules this file is here to keep, each in one place:
// 1. A save waits while its target says `pending: true`. `outcome: null` is the
//    GM's call (the server could not decide), never "waiting".
// 2. A target the viewer may not see comes masked: no token id. It is named by
//    the placeholder the server sent (or UNKNOWN_CREATURE), never looked up.
// 3. Column widths are read off the event AS SENT (CombatEventSent), so a
//    withheld number never widens a column a player can measure.
// 4. Every roll of an event also comes as a `dice.rolled` naming the event
//    (`combatEventId`); mergeEventRolls keeps it from
//    showing twice.
// ============================================

import type { DiceRolledEvent } from '@/types';
import type { CombatRoll } from '@/utils/rules/effects/combatEvent';
import type { MarkKind } from '@/components/ui/ConsequenceMark';
import { FOLD_AT } from '@/components/ui/DiceFold';
import { dieForExpression, type DieFace } from '@/utils/rollFormula';
import { damageTermTypes, displayExpression } from '@/utils/rollKinds';
import { UNKNOWN_CREATURE } from '@/utils/tokenDisplayName';
import { COMBAT_CONSEQUENCE_KINDS } from '@/utils/rules/effects/combatEvent';
import type {
  CombatConsequence,
  CombatCreature,
  CombatEventKind,
  CombatEventSent,
  CombatEventStage,
  CombatMaskedCreature,
  CombatOutcome,
  CombatTargetSent,
} from '@/utils/rules/effects/combatEvent';
import type { AbilityKey, DamageType } from '@/utils/rules/effects/model';
import type { HitPart } from '@/utils/rules/effects/res';

// ── Creatures ──

/** A creature as a row names it. `tokenId` null: masked (the viewer is not sent its token). */
export interface RowCreature {
  name: string;
  /** GMs only: the creature's own name where `name` is the table's placeholder. */
  realName: string | null;
  tokenId: string | null;
  masked: boolean;
}

const isMasked = (c: CombatCreature | CombatMaskedCreature): c is CombatMaskedCreature => 'masked' in c && c.masked === true;

/** A creature as the event names it; a masked one by the server's placeholder, never by a lookup. */
export function rowCreature(c: CombatCreature | CombatMaskedCreature): RowCreature {
  if (isMasked(c) || !('tokenId' in c) || typeof c.tokenId !== 'string') {
    return { name: c.name?.trim() ? c.name : UNKNOWN_CREATURE, realName: null, tokenId: null, masked: true };
  }
  return { name: c.name?.trim() ? c.name : UNKNOWN_CREATURE, realName: c.realName ?? null, tokenId: c.tokenId, masked: false };
}

// ── The event's head ──

const LEVEL_WORD = ['', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th'];

/** "3rd level" for a slot, "Cantrip" for none. */
export const levelLabel = (slotLevel: number | null): string =>
  slotLevel === null || slotLevel < 1 ? 'Cantrip' : `${LEVEL_WORD[slotLevel] ?? `${slotLevel}th`} level`;

/** What an event is called where it names no spell or weapon (a potion, a masked actor's). */
export const eventWord = ({ kind, against }: { kind: CombatEventKind; against: { kind: 'ac' | 'dc' } | null }): string =>
  against?.kind === 'ac' ? 'Attack' : against || (kind !== 'heal' && kind !== 'effect') ? 'Saving throw' : kind === 'heal' ? 'Healing' : 'Effect';

export interface CombatEventHead {
  eventId: string;
  kind: CombatEventKind;
  stage: CombatEventStage;
  /** Null for an area or trap acting on its own. */
  actor: RowCreature | null;
  spell: { name: string; slotLevel: number | null; level: string } | null;
  /** The weapon an attack is made with ("attacks with Longsword"); null where the event names none (a stored one from before). */
  weapon: { name: string } | null;
  /**
   * What the rolls are compared with. `dc` null: the viewer is not sent it (not their save, not their cast, the table's
   * switch off). The ability is always sent.
   */
  against: { kind: 'ac' } | { kind: 'dc'; dc: number | null; ability: AbilityKey; abilities: AbilityKey[] } | null;
  /** An attack's d20 (or a lone check's). `rollId`: its `dice.rolled` entry (the bonus is not total - face: Bless and Bane add dice). */
  roll: { rollId: string | null; total: number; face: number | null; mode?: 'advantage' | 'disadvantage' } | null;
  /** The damage rolled: public, the dice are on the table. `rollId`: its `dice.rolled` entry. */
  damage: { rollId: string | null; total: number; parts: HitPart[] } | null;
  /** The healing rolled, once for every target. */
  heal: { rollId: string | null; total: number } | null;
  options: string[];
  /** Resolved and not applied yet: the log says so once, on the head. */
  notApplied: boolean;
  /** A reaction stopped the whole event: who, with what. */
  cancelledBy: { name: string; by: RowCreature } | null;
  /** Targets still waiting for their save (`pending: true`). */
  waiting: number;
  /** Targets the server left to the GM (`outcome: null`, not pending). */
  gmCalls: number;
  secret: boolean;
  round: number | null;
  groupId: string | null;
  createdAt: string;
}

export function eventHead(event: CombatEventSent): CombatEventHead {
  const a = event.against;
  const cancel = (event.reactions ?? []).find((r) => r.cancels);
  return {
    eventId: event.id,
    kind: event.kind,
    stage: event.stage,
    actor: event.actor ? rowCreature(event.actor) : null,
    spell: event.spell ? { name: event.spell.name, slotLevel: event.spell.slotLevel ?? null, level: event.spell.slotLevel === undefined ? '' : levelLabel(event.spell.slotLevel) } : null,
    weapon: event.weapon ? { name: event.weapon.name } : null,
    against: a === null ? null
      : a.kind === 'ac' ? { kind: 'ac' }
        : { kind: 'dc', dc: a.dc ?? null, ability: a.ability, abilities: a.abilities ?? [a.ability] },
    roll: event.roll ? { rollId: event.roll.rollId, total: event.roll.total, face: event.roll.face, ...(event.roll.mode && { mode: event.roll.mode }) } : null,
    damage: event.damage ? { rollId: event.damage.rollId, total: event.damage.total, parts: event.damage.parts } : null,
    heal: event.heal ? { rollId: event.heal.rollId, total: event.heal.total } : null,
    options: event.options ?? [],
    notApplied: event.stage === 'resolved',
    cancelledBy: cancel ? { name: cancel.name, by: rowCreature(cancel.by) } : null,
    waiting: event.targets.filter(isWaiting).length,
    gmCalls: event.targets.filter(isGmCall).length,
    secret: event.secret,
    round: event.round,
    groupId: event.groupId,
    createdAt: event.createdAt,
  };
}

// ── A target's row ──

/** A target's save or roll: waiting for its owner, left to the GM, decided, or none asked (damage, heal, effect). */
export type RowSaveState = 'waiting' | 'gmCall' | 'decided' | 'none';

/** Rule 1: waiting is `pending: true` and nothing else. */
export const isWaiting = (t: CombatTargetSent): boolean => t.pending === true;
/** The GM's call: an outcome the server could not decide (`null`) on a target that does not wait. */
export const isGmCall = (t: CombatTargetSent): boolean => t.pending !== true && t.outcome === null;

export function saveState(t: CombatTargetSent): RowSaveState {
  if (isWaiting(t)) return 'waiting';
  if (t.outcome === null) return 'gmCall';
  if (t.outcome === undefined) return 'none';
  return 'decided';
}

export interface RowDamage {
  /** The hit point change; null where the viewer is not sent it (not applied yet, or withheld): the row shows no amount, no lone symbol, no marks line. */
  amount: number | null;
  applied: boolean;
  /**
   * Half, then each defense, each once (ui/ConsequenceMark): up to four, half and all three defenses where the types differ. An amount with
   * none stands alone, centred on its row; with them, amount and marks are one group (EventLog.tsx DamageOnLine).
   */
  marks: MarkKind[];
  /** The event's rolled sum; null where none was rolled. */
  rolled: number | null;
  /** The amount is sent and differs from the rolled sum (halved, a defense, a reaction): the amount's tooltip says "{rolled} rolled." */
  changed: boolean;
}

export interface CombatTargetRow {
  /** A key unique in its event: the token id, or the masked row's place. */
  key: string;
  creature: RowCreature;
  state: RowSaveState;
  /** Null for waiting, the GM's call and no roll; `state` says which. */
  outcome: CombatOutcome | null;
  critical: boolean;
  /** The target's own save or check, where the viewer is sent it; `rollId`: its `dice.rolled` entry. */
  roll: { rollId: string | null; total: number; face: number | null } | null;
  /**
   * The ability it saves with: its own pick where sent; else the event's, unless the event offers a choice (`abilities`), when the pick is
   * not known (withheld, or not made yet): null. Null for no save.
   */
  ability: AbilityKey | null;
  /** An attack's Armor Class where the viewer is sent it. */
  ac: number | null;
  cover: { label: string; amount: number } | null;
  damage: RowDamage | null;
  /** `withheld`: the server gives such a creature no healing by itself (GMs only are sent it). `failed`, for a GM: the event is applied and the healing did not go on (no hit points kept, the sheet gone). */
  heal: { amount: number | null; applied: boolean; withheld?: 'undead' | 'construct'; failed?: true } | null;
  /** What followed, the kinds this client knows only (a later one shows nothing). */
  consequences: CombatConsequence[];
  /**
   * The GM's log of a settled event (resolved or applied: a reaction can no longer change it): the roll went the target's way (a miss, a
   * passed save) and nothing followed (06c). Never on a hit or a failed save, whose damage or effect may come by hand.
   */
  noEffect: boolean;
  passedBy: string | null;
  disadvantage: string | null;
  reactions: string[];
}

const KNOWN_CONSEQUENCES: ReadonlySet<string> = new Set(COMBAT_CONSEQUENCE_KINDS);

/** Half, then each defense; 'both' (a resistance and a vulnerability that met, both applied: res.ts FACTOR '×½ ×2') is both marks. */
function damageMarks(d: NonNullable<CombatTargetSent['damage']>): MarkKind[] {
  const marks: MarkKind[] = d.half ? ['half'] : [];
  for (const level of d.defenses ?? []) {
    const add: MarkKind[] = level === 'both' ? ['resistance', 'vulnerability'] : [level];
    for (const m of add) if (!marks.includes(m)) marks.push(m);
  }
  return marks;
}

/** The target's own pick, else the event's ability where it offers no choice. */
function saveAbility(event: CombatEventSent, t: CombatTargetSent): AbilityKey | null {
  if (t.ability) return t.ability;
  const a = event.against;
  if (a?.kind !== 'dc') return null;
  return (a.abilities?.length ?? 0) > 1 ? null : a.ability;
}

/**
 * A spell's effect or condition the server did not put on though the event is applied (refused, the caster no longer concentrates, cast again
 * since): it stays `proposed` there. Only a GM is sent one.
 */
export const notSetOn = ({ stage, awaitsForm }: Pick<CombatEventSent, 'stage' | 'awaitsForm'>, c: CombatConsequence): boolean => stage === 'applied' && !awaitsForm && c.status === 'proposed' && (c.kind === 'condition' || c.kind === 'effect');

export interface RowOptions {
  /** The viewer is a GM: a settled target nothing happened to says "No effect" (a player is never sent hidden consequences, so never there), and healing that did not go on is said. */
  viewerIsGm?: boolean;
}

export function targetRow(event: CombatEventSent, t: CombatTargetSent, index: number, opts: RowOptions = {}): CombatTargetRow {
  const creature = rowCreature(t.creature);
  const state = saveState(t);
  const rolled = event.damage?.total ?? null;
  const damage: RowDamage | null = t.damage
    ? {
      amount: t.damage.amount ?? null,
      applied: t.damage.applied,
      marks: damageMarks(t.damage),
      rolled,
      changed: t.damage.amount !== undefined && rolled !== null && t.damage.amount !== rolled,
    }
    : null;
  const consequences = (t.consequences ?? []).filter((c) => KNOWN_CONSEQUENCES.has(c.kind));
  const nothing = damage?.amount == null && !t.heal && consequences.length === 0;
  const settled = event.stage === 'resolved' || event.stage === 'applied';
  const wentItsWay = t.pending !== true && (t.outcome === 'miss' || t.outcome === 'success');
  return {
    key: creature.tokenId ?? `masked:${index}`,
    creature,
    state,
    outcome: state === 'decided' ? (t.outcome as CombatOutcome) : null,
    critical: t.critical === true,
    roll: t.roll ? { rollId: t.roll.rollId, total: t.roll.total, face: t.roll.face } : null,
    ability: saveAbility(event, t),
    ac: typeof t.ac === 'number' ? t.ac : null,
    cover: t.cover ?? null,
    damage,
    heal: t.heal ? { amount: t.heal.amount ?? null, applied: t.heal.applied, ...(t.heal.withheld ? { withheld: t.heal.withheld } : opts.viewerIsGm && event.stage === 'applied' && !t.heal.applied && { failed: true as const }) } : null,
    consequences,
    noEffect: opts.viewerIsGm === true && !creature.masked && settled && wentItsWay && nothing,
    passedBy: t.passedBy ?? null,
    disadvantage: t.disadvantage ?? null,
    reactions: (t.reactions ?? []).map((r) => r.name),
  };
}

export interface CombatEventRows {
  head: CombatEventHead;
  rows: CombatTargetRow[];
}

/** An event as its head and a row per target, in the order sent. An event with no targets (an area that held none) is a head alone. */
export function combatEventRows(event: CombatEventSent, opts: RowOptions = {}): CombatEventRows {
  return { head: eventHead(event), rows: event.targets.map((t, i) => targetRow(event, t, i, opts)) };
}

// ── Column sizing (rule 3) ──

export interface CombatColumns {
  /** The totals a list shows, as text: pass them as `extra` to DiceResult's rollColumns so the dice log keeps one total column. */
  totals: string[];
  /** The total column's width in digits, two at least (rollColumns' rule). */
  digits: number;
  /** The damage column: none sent, an amount alone, or an amount with what changed it (marks) under it. */
  damage: 'none' | 'amount' | 'changed';
  /** The longest amount sent, in digits, one at least: the list's one amount box (EventLog.tsx --dmg-digits). */
  amountDigits: number;
  /** The most marks under one amount, up to four (half and all three defenses): the narrow damage column holds three, four need a wider one (EventLog.tsx --dmg-col). */
  maxMarks: number;
  /** The conditions the list shows, each once, in order: the consequence column's one word box (EventLog.tsx). */
  conditions: string[];
}

const DAMAGE_RANK = { none: 0, amount: 1, changed: 2 } as const;

/**
 * The widths of the events' columns, from what the viewer was sent and nothing else: a total or an amount withheld
 * from them never counts. Pass every event of one list so its rows share one width, and the totals of the list's other
 * entries (`others`: ordinary rolls), whose figures stand in the same column.
 */
export function combatColumns(events: readonly CombatEventSent[], others: readonly string[] = []): CombatColumns {
  const totals: string[] = [...others];
  const conditions: string[] = [];
  let damage: CombatColumns['damage'] = 'none';
  let amountDigits = 1;
  let maxMarks = 0;
  for (const event of events) {
    if (event.damage) totals.push(String(event.damage.total));
    if (event.roll) totals.push(String(event.roll.total));
    for (const t of event.targets) {
      if (t.roll) totals.push(String(t.roll.total));
      for (const c of t.consequences ?? []) if (c.kind === 'condition' && !conditions.includes(c.condition)) conditions.push(c.condition);
      const d = t.damage;
      if (d?.amount === undefined) continue;
      amountDigits = Math.max(amountDigits, String(d.amount).length);
      maxMarks = Math.max(maxMarks, damageMarks(d).length);
      const changed = d.half === true || (d.defenses?.length ?? 0) > 0 || (event.damage !== undefined && event.damage.total !== d.amount);
      const here = changed ? 'changed' : 'amount';
      if (DAMAGE_RANK[here] > DAMAGE_RANK[damage]) damage = here;
    }
  }
  return { totals, digits: Math.max(2, ...totals.map((s) => s.length)), damage, amountDigits, maxMarks, conditions };
}

// ── The head's dice (DieRow, DiceFold, the sums beside their groups) ──

/** One damage type's dice in the head: a DieRow of `faces`; `sum` is the type's sum (with its flat terms) for the raster variant's sum beside the group. */
export interface DamageDiceLine {
  type: DamageType | null;
  /** The type's dice terms as rolled ("8d6", "2d6+1d8"). */
  expression: string;
  faces: number[];
  sum: number | null;
}

export interface DamageDice {
  lines: DamageDiceLine[];
  /** Every die rolled. */
  count: number;
  /** More than FOLD_AT dice: the boxes fold to "[die] 40 dice" (DiceFold). */
  folded: boolean;
  /** The fold's die symbol: the one die size rolled, null for mixed sizes. */
  foldFace: DieFace | null;
  /** A folded roll of several types: its sums per type over the total in the right column. */
  sums: HitPart[];
  /** The roll's formula as the log prints it (displayExpression) and the type of each of its dice terms (DiceResult Formula). */
  formula: string;
  types: Array<DamageType | null> | null;
  /** The formula has a flat part ("1d8 + 3"), which `lines` leaves out. */
  flat: boolean;
}

/**
 * The head's rolled dice, from the event's damage roll as the dice log has it: the event names its sums only, the faces are in that
 * `dice.rolled` (by `damage.rollId`, else the event's damage roll by `combatEventId`). Null where that roll is not in the list (the history
 * not read that far): the head shows its total and sums alone. Types per dice term as DiceResult reads them (damageTermTypes).
 */
export function eventDamageDice(event: CombatEventSent, rolls: readonly DiceRolledEvent[]): DamageDice | null {
  const damage = event.damage;
  if (!damage) return null;
  const roll = (damage.rollId !== null ? rolls.find((r) => r.id === damage.rollId) : undefined)
    ?? rolls.find((r) => r.combatEventId === event.id && r.kind === 'damage');
  if (!roll) return null;
  const groups = (Array.isArray(roll.breakdown?.rolls) ? roll.breakdown.rolls : []).filter((g) => g.type === 'dice');
  const termTypes = damageTermTypes(roll);
  // Unread types: one type rolled is every term's; several, none (the sums stay the head's).
  const fallback = damage.parts.length === 1 ? damage.parts[0].type ?? null : null;
  const lines: DamageDiceLine[] = [];
  groups.forEach((g, i) => {
    const type = termTypes?.length === groups.length ? termTypes[i] : fallback;
    const term = g.notation ?? `${g.count ?? g.results?.length ?? 0}d${g.sides ?? 0}`;
    const line = lines.find((l) => l.type === type);
    if (line) {
      line.expression += `+${term}`;
      line.faces.push(...(g.results ?? []));
    } else {
      lines.push({ type, expression: term, faces: [...(g.results ?? [])], sum: damage.parts.find((p) => (p.type ?? null) === type)?.amount ?? null });
    }
  });
  const count = lines.reduce((n, l) => n + l.faces.length, 0);
  const sides = new Set(groups.flatMap((g) => (g.sides !== undefined ? [g.sides] : [])));
  const folded = count > FOLD_AT;
  const formula = displayExpression(roll.expression, roll.breakdown);
  return {
    lines,
    formula,
    types: termTypes,
    flat: /(?:^|\s)\d+$/.test(formula),
    count,
    folded,
    foldFace: sides.size === 1 ? dieForExpression(`1d${[...sides][0]}`) : null,
    sums: folded && lines.length > 1 ? damage.parts : [],
  };
}

// ── The dice log's double rolls (rule 4) ──

/** What a dice log entry must carry to be matched with its event: DiceRolledEvent's id and combatEventId. */
export type EventRoll = Pick<DiceRolledEvent, 'id' | 'clientKey' | 'combatEventId' | 'timestamp'>;

/** Every stored roll id an event names: its d20, its damage, its healing, each target's save, each reaction's. */
export function eventRollIds(event: CombatEventSent): string[] {
  const ids = [
    event.roll?.rollId,
    event.damage?.rollId,
    event.heal?.rollId,
    ...event.targets.map((t) => t.roll?.rollId),
    ...(event.reactions ?? []).map((r) => r.rollId),
    ...event.targets.flatMap((t) => (t.reactions ?? []).map((r) => r.rollId)),
  ];
  return [...new Set(ids.filter((id): id is string => typeof id === 'string'))];
}

/** The rendered event a roll belongs to: by its `combatEventId`, else by its id among the events' roll ids. Undefined: a roll of its own, or one whose event is not rendered. */
function ownerOf(events: CombatEventSent[]): (roll: EventRoll) => CombatEventSent | undefined {
  const byId = new Map(events.map((e) => [e.id, e]));
  const byRoll = new Map<string, CombatEventSent>();
  for (const e of events) for (const id of eventRollIds(e)) byRoll.set(id, e);
  return (roll) => (roll.combatEventId !== undefined ? byId.get(roll.combatEventId) : undefined) ?? (roll.id !== undefined ? byRoll.get(roll.id) : undefined);
}

/** The kinds a log draws as an entry: the ones a `combat.request` makes. Another kind's rolls stay ordinary rolls. */
export const LOGGED_KINDS: ReadonlySet<CombatEventKind> = new Set(['attack', 'save', 'heal', 'effect', 'cast']);

/**
 * The events a log renders as entries (mergeEventRolls `rendered`), of those it may show (the caller leaves out what its viewer has hidden,
 * such as secret ones). One none of whose rolls is in the log is left out where it has none there because the log dropped them:
 * - `full`: the log keeps its newest rolls only and is full, so an event from before its oldest roll has scrolled out with them;
 * - `cleared`: the events kept when the dice history was cleared;
 * - `since`: how far back the log is read (ISO time): an event from before stands in a page not read yet.
 */
export function loggedEvents(events: Readonly<Record<string, CombatEventSent>>, rolls: readonly EventRoll[], { full = false, cleared, since = '' }: { full?: boolean; cleared?: ReadonlySet<string>; since?: string } = {}): string[] {
  const oldest = full ? rolls.reduce((min, r) => (r.timestamp < min ? r.timestamp : min), rolls[0]?.timestamp ?? '') : since;
  const owned = new Set(rolls.map((r) => r.combatEventId));
  const ids = new Set(rolls.map((r) => r.id));
  return Object.values(events)
    .filter((e) => LOGGED_KINDS.has(e.kind) && (owned.has(e.id) || eventRollIds(e).some((id) => ids.has(id)) || (!cleared?.has(e.id) && e.createdAt >= oldest)))
    .map((e) => e.id);
}

export type MergedLogItem<R> =
  | { kind: 'roll'; key: string; roll: R }
  | { kind: 'event'; key: string; event: CombatEventSent; /** The event's own `dice.rolled` entries, oldest first: for a tooltip or the dice boxes. */ rolls: R[] };

export interface MergeInput<R> {
  /** The dice log's rolls, in the order the log keeps them. */
  rolls: readonly R[];
  /** Which way `rolls` runs: the Log's held rolls are newest first, the sheet's play log oldest first. The result runs the same way. */
  order: 'newestFirst' | 'oldestFirst';
  /** The events kept (the store's `events` record), to look the rendered ones up in. */
  events: Readonly<Record<string, CombatEventSent>>;
  /** The ids of the events this log renders as entries: only their rolls are taken in, every other roll stays an ordinary roll. */
  rendered: Iterable<string>;
}

/**
 * One list of the dice log's rolls and the rendered events, each roll once: a roll of a rendered event goes into that event's entry, which
 * stands where its first (oldest) roll stood. A rendered event none of whose rolls is in the list (an effect, the history not read that far)
 * stands by its time: after the rolls made before it or at the same moment, before those made after it (two such events of one moment: by id).
 * The rolls' own order is kept, in `order`'s direction.
 */
export function mergeEventRolls<R extends EventRoll>({ rolls, order, events, rendered }: MergeInput<R>): Array<MergedLogItem<R>> {
  const list = [...new Set(rendered)].flatMap((id) => (events[id] ? [events[id]] : [])).sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  const owner = ownerOf(list);
  // Worked oldest first; a roll keeps its key from its place in the list as given.
  const indexed = rolls.map((roll, i) => ({ roll, key: roll.id ?? roll.clientKey ?? `roll:${i}:${roll.timestamp}` }));
  if (order === 'newestFirst') indexed.reverse();
  const items: Array<MergedLogItem<R>> = [];
  const entryOf = new Map<string, Extract<MergedLogItem<R>, { kind: 'event' }>>();
  for (const { roll, key } of indexed) {
    const event = owner(roll);
    if (!event) {
      items.push({ kind: 'roll', key, roll });
      continue;
    }
    const entry = entryOf.get(event.id);
    if (entry) {
      entry.rolls.push(roll);
      continue;
    }
    const created = { kind: 'event' as const, key: `event:${event.id}`, event, rolls: [roll] };
    entryOf.set(event.id, created);
    items.push(created);
  }
  // The rendered events with no roll in the list, each before the first entry made after it.
  const placed: Array<MergedLogItem<R>> = [];
  const loose = list.filter((e) => !entryOf.has(e.id));
  let next = 0;
  for (const item of items) {
    const at = item.kind === 'roll' ? item.roll.timestamp : item.event.createdAt;
    while (next < loose.length && loose[next].createdAt < at) {
      placed.push({ kind: 'event', key: `event:${loose[next].id}`, event: loose[next], rolls: [] });
      next++;
    }
    placed.push(item);
  }
  for (; next < loose.length; next++) placed.push({ kind: 'event', key: `event:${loose[next].id}`, event: loose[next], rolls: [] });
  return order === 'newestFirst' ? placed.reverse() : placed;
}

/** A roll the server marks secret (`secret: true`, sent to GMs; #458 adds it to the mirrored CombatRoll type, so it is read off it here). */
export const markedSecret = (roll: CombatRoll | null | undefined): boolean => (roll as (CombatRoll & { secret?: boolean }) | null | undefined)?.secret === true;
