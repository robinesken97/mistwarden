// Added for Mistwarden on 2026-12-22.
/**
 * A combat event as the log's entry (model.ts), from the event as its viewer was sent it and the rolls of it in their log. Who may read what
 * is the server's (backend/src/services/combatEventView.ts): a field it left out leaves its place empty here, and nothing is worked out in
 * its stead. That a reaction is open is never said: a hit whose damage is not there yet reads "Hit", whatever it waits for.
 */

import type { DiceRolledEvent, Token } from '@/types';
import { combatEventRows, dartsText, eventWord, notSetOn, rowCreature, type CombatEventHead, type CombatTargetRow, type RowCreature } from '@/utils/combatEventRows';
import { NOT_CONFIRMED, type CombatConsequence, type CombatEventSent, type CombatTargetSent } from '@/utils/rules/effects/combatEvent';
import type { HitPart } from '@/utils/rules/effects/res';
import { rollKindLabel } from '@/utils/rollKinds';
import { isHiddenRoll } from '@/utils/secretRolls';
import { mayTakeBack } from '@/utils/undoCards';
import { spellKind } from '@/utils/spellKinds';
import { UNKNOWN_CREATURE } from '@/utils/tokenDisplayName';
import type { LogCaption, LogDetails, LogEntry, LogMiddle, LogName, LogNote, LogPart, LogResult, LogRing, LogRollLine, LogRoller, LogRow, LogState } from './model';
import { d20Middle, figureTypes, muted, namedIn, naturalSave, rolledMiddle, rollEntry, rollLine, slotCaption } from './rollEntry';

export interface LogViewer {
  isGm: boolean;
  /** A token among those this viewer was sent. */
  lookup: (tokenId: string) => Token | null | undefined;
  /** Whether a token is this player's own (utils/tokenOwnership.ts controlsToken). */
  controls: (token: Token) => boolean;
  /** The members who play, by user id. */
  players?: ReadonlySet<string>;
  /** The play page: who pressed this roll, said in the head. The table says none. */
  rolledBy?: (roll: DiceRolledEvent) => LogRoller | null;
  /** The roll whose dice still roll over the map (dice/rolling.ts). */
  rolling?: string | null;
}

export const nameOf = (c: Pick<RowCreature, 'name' | 'realName'>): LogName => (c.realName ? { text: c.realName, hidden: true } : { text: c.name });
/** Whose a roll is. A real name marks a creature kept from the table; a group's "Wolf x3" over creatures the table reads is only its name. */
export function rollName(roll: DiceRolledEvent): LogName {
  const name = roll.characterName || roll.userName || 'A deleted account';
  if (roll.kind === 'initiative' && name !== UNKNOWN_CREATURE && / x\d+$/.test(roll.realName ?? '')) return { text: roll.realName! };
  return nameOf({ name, realName: roll.realName ?? null });
}
export const ringOf = (tokenId: string | null | undefined, viewer: LogViewer): LogRing => ({ kind: 'creature', token: (tokenId && viewer.lookup(tokenId)) || null });

/** What it was done with: the entry's title over several targets, a part of the second line under a single one. */
function source(event: CombatEventSent, head: CombatEventHead): { ring: LogRing; name: string; part: LogPart | null } {
  const { spell, weapon } = head;
  if (spell) {
    const tone = spellKind({ name: spell.name, healing: event.heal && 'x', damage: event.damage && 'x', attackType: head.against?.kind === 'ac' ? 'x' : null, saveAbility: head.against?.kind === 'dc' ? 'x' : null });
    return { ring: { kind: 'symbol', symbol: { kind: 'spell', name: spell.name }, tone }, name: spell.name, part: { kind: 'spell', name: spell.name, tone } };
  }
  if (weapon) return { ring: { kind: 'symbol', symbol: { kind: 'weapon', name: weapon.name }, tone: 'plain' }, name: weapon.name, part: { kind: 'weapon', name: weapon.name } };
  const name = eventWord(head);
  const heals = name === 'Healing';
  const kind = head.against?.kind === 'ac' ? 'attack' : head.against ? 'save' : heals ? 'heal' : 'effect';
  return { ring: { kind: 'symbol', symbol: { kind }, tone: heals ? 'helps' : 'plain' }, name, part: head.against?.kind === 'dc' ? null : { kind: 'text', text: name } };
}

function stateOf(event: CombatEventSent, c: CombatConsequence): LogState {
  const status = c.status === 'applied' ? 'set' : notSetOn(event, c) ? 'notSet' : 'proposed';
  const rest = { status, dmOnly: c.hidden === true || status !== 'set' } as const;
  switch (c.kind) {
    case 'down': case 'killed': return { kind: c.kind, text: c.kind === 'down' ? 'Down' : 'Killed', ...rest };
    case 'condition': return { kind: 'condition', text: c.condition, ...rest };
    case 'effect': return { kind: 'effect', text: c.name, ...rest };
    case 'moved': return { kind: 'other', text: `Moved ${c.feet} ft.`, ...rest };
    case 'transformed': return { kind: 'other', text: c.into, ...rest };
    case 'banished': return { kind: 'other', text: 'Banished', ...rest };
    case 'concentrationBroken': return { kind: 'other', text: 'Concentration broken', ...rest };
  }
}

/** The types of what a target took: the DM's copy says how much of each; else what was rolled, with its shares only where all of it was taken. */
export function takenTypes(event: CombatEventSent, target: CombatTargetSent, row: CombatTargetRow) {
  const { amount, marks } = row.damage!;
  const told: readonly HitPart[] | undefined = target.damage?.parts;
  if (told?.length && told.reduce((sum, p) => sum + p.amount, 0) === amount) return figureTypes(told, true);
  return figureTypes((event.damage?.parts ?? []).map((p) => ({ ...p, amount: p.amount * (row.darts ?? 1) })), marks.length === 0 && amount === row.damage!.rolled);
}

/** A hit point change sent for this target, or null. */
function figureOf(event: CombatEventSent, target: CombatTargetSent, row: CombatTargetRow): LogResult | null {
  // An undecided target's amount is no result yet.
  if (row.state === 'waiting' || row.state === 'gmCall') return null;
  const back = row.takenBack && { applied: false, takenBack: true as const };
  if (row.damage && row.damage.amount !== null && row.outcome !== 'miss') {
    return { kind: 'figure', value: row.damage.amount, of: 'damage', basis: 'taken', applied: row.damage.applied, types: takenTypes(event, target, row), ...back };
  }
  if (row.heal && row.heal.amount !== null && !row.heal.withheld && !row.heal.failed) {
    return { kind: 'figure', value: row.heal.amount, of: 'heal', basis: 'taken', applied: row.heal.applied, types: [], ...back };
  }
  return null;
}

const OUTCOME = { hit: ['Hit', 'success'], miss: ['Miss', 'danger'], success: ['Success', 'success'], fail: ['Fail', 'danger'] } as const;

function wordOf(row: CombatTargetRow, automatic: boolean): LogResult | null {
  const word = (text: string, tone: Extract<LogResult, { kind: 'word' }>['tone'], caption: string | null = null): LogResult => ({ kind: 'word', word: text, tone, caption });
  if (row.state === 'waiting') return word('Waiting', 'muted');
  if (row.state === 'gmCall') return word("DM's call", 'plain');
  if (row.heal?.withheld || row.heal?.failed) return word('Not healed', 'muted', row.heal.withheld ?? null);
  if (!row.outcome) return null;
  // A Shield against darts that hit by themselves: nobody rolled, so nothing missed.
  if (row.darts && row.outcome === 'miss') return word('Stopped', 'muted');
  const [text, tone] = OUTCOME[row.outcome];
  return word(text, tone, automatic ? 'automatic' : row.noEffect && row.outcome !== 'miss' ? 'No effect' : null);
}

/** The roll of `id` in this log, else what the event says of it. A roll that is not in the log is not looked for. */
function lineOf(rolls: readonly DiceRolledEvent[], sent: { rollId: string | null; total: number; mode?: 'advantage' | 'disadvantage' } | null, state?: 'critical' | 'fumble' | null): LogRollLine | null {
  if (!sent) return null;
  const roll = rollOf(rolls, sent.rollId);
  const line = roll ? rollLine(roll, state) : { terms: [], expression: null, mode: null, reason: null, added: [] };
  return { ...line, total: sent.total, mode: sent.mode ?? line.mode };
}
const rollOf = (rolls: readonly DiceRolledEvent[], id: string | null) => (id === null ? undefined : rolls.find((r) => r.id === id));

const isOwn = (tokenId: string | null, viewer: LogViewer): boolean => {
  const token = tokenId && viewer.lookup(tokenId);
  return !!token && viewer.controls(token);
};

/** The damage it took, where the row's figure needs a word: changed on its way, or it brought the creature down. */
function tookNote(row: CombatTargetRow, figure: LogResult | null): LogNote | null {
  if (figure?.kind !== 'figure' || figure.of !== 'damage' || !figure.applied) return null;
  const { rolled, marks, changed } = row.damage!;
  const fell = row.consequences.find((c) => c.status === 'applied' && (c.kind === 'killed' || c.kind === 'down'));
  const down = fell?.kind === 'killed' || fell?.kind === 'down' ? fell.kind : null;
  if (!changed && marks.length === 0 && !down) return null;
  return { kind: 'took', amount: figure.value, rolled, marks, type: figure.types.length === 1 ? figure.types[0].type : null, down };
}

/** What decided or changed this target's result. A player reads of the options, the cover and the reactions no more than the log told before: their own creature's reactions. */
function notesOf(target: CombatTargetSent, row: CombatTargetRow, viewer: LogViewer): LogNote[] {
  const reactions = (target.reactions ?? []).filter((r) => viewer.isGm || isOwn(rowCreature(r.by).tokenId, viewer));
  return [
    ...(target.automatic ?? []).map((a): LogNote => (a.reason === NOT_CONFIRMED ? { kind: 'notConfirmed' } : { kind: 'automatic', result: a.result, reason: a.reason, dmOnly: a.hidden === true })),
    ...(viewer.isGm && row.passedBy ? [{ kind: 'passedBy', text: row.passedBy } as const] : []),
    ...(viewer.isGm && row.disadvantage ? [{ kind: 'disadvantage', text: row.disadvantage } as const] : []),
    ...(viewer.isGm && row.cover ? [{ kind: 'cover', text: `${row.cover.label} +${row.cover.amount}` } as const] : []),
    ...reactions.map((r) => ({ kind: 'reaction', text: r.name }) as const),
  ];
}

/** Who stopped it, and with what, is said as a reaction is (notesOf): to the DM, and to a player of their own creature's. */
function statusOf({ cancelledBy, notApplied, unanswered }: CombatEventHead, viewer: LogViewer): LogEntry['status'] {
  if (!cancelledBy) return unanswered ? { kind: 'unanswered' } : notApplied ? { kind: 'notApplied' } : null;
  const told = viewer.isGm || isOwn(cancelledBy.by.tokenId, viewer);
  return told ? { kind: 'cancelled', name: cancelledBy.name, by: nameOf(cancelledBy.by) } : { kind: 'cancelled', name: null, by: null };
}

export function eventEntry(key: string, event: CombatEventSent, rolls: readonly DiceRolledEvent[], viewer: LogViewer): LogEntry {
  const { head, rows } = combatEventRows(event, { viewerIsGm: viewer.isGm });
  const from = source(event, head);
  const attack = head.against?.kind === 'ac';
  const dc = head.against?.kind === 'dc' ? head.against : null;
  // '' (not told) and a cantrip show nothing.
  const slot = head.spell && head.spell.slotLevel ? slotCaption(head.spell.level) : null;
  const saveParts: LogPart[] = dc ? [{ kind: 'save', dc: dc.dc, abilities: dc.abilities }] : [];
  // Only told: its row says what the chat line of a cast says, to everybody.
  const told = event.kind === 'cast' && rows.length === 0;
  const castParts = [event.spell?.from, event.spell?.ritual && 'Ritual', ...(told ? head.options : [])].flatMap((text): LogPart[] => (text ? [{ kind: 'text', text }] : []));
  const ownNotes: LogNote[] = [
    ...(dc && head.damage && event.onSuccess ? [{ kind: 'onSuccess', damage: event.onSuccess.damage, abilities: dc.abilities } as const] : []),
    ...(viewer.isGm && !told ? head.options : []).map((text) => ({ kind: 'option', text }) as const),
  ];
  // The source's own row: over several targets, over a save's damage, and alone where the event has no target.
  const alone = rows.length === 0;
  // A spell's save is headed on one target too: its name and the DC in the target's second line make a third line.
  const headed = alone || (!attack && (rows.length > 1 || head.damage !== null || (dc !== null && from.part !== null)));

  const headRow = (): LogRow => {
    const of = head.damage ? 'damage' : 'heal';
    const sent = head.damage ?? head.heal;
    const roll = sent ? rollOf(rolls, sent.rollId) : undefined;
    const line = lineOf(rolls, sent);
    return {
      key: `${key}:head`,
      ring: from.ring,
      name: { text: from.name },
      states: [],
      second: saveParts.length > 0 ? saveParts : head.spell ? [{ kind: 'text', text: 'Cast' }, ...castParts] : [],
      middle: (roll && rolledMiddle(roll, slot)) ?? (slot && { show: null, caption: slot, mode: null }),
      result: sent && { kind: 'figure', value: sent.total, of, basis: 'rolled', applied: true, types: figureTypes(head.damage?.parts ?? [], true) },
      tint: null,
      details: line || ownNotes.length > 0 ? { kind: 'roll', of: sent ? of : 'roll', roll: line, notes: ownNotes } : null,
    };
  };

  const targetRowOf = (row: CombatTargetRow, target: CombatTargetSent): LogRow => {
    const figure = figureOf(event, target, row);
    const failedBy = row.outcome === 'fail' ? target.automatic?.find((a) => a.result === 'fail') : undefined;
    const outcome: LogCaption | null = figure && dc && row.outcome ? { text: OUTCOME[row.outcome][0], tone: OUTCOME[row.outcome][1] } : null;
    const took = tookNote(row, figure);
    const notes = [...notesOf(target, row, viewer), ...(took ? [took] : []), ...(headed ? [] : ownNotes)];
    const common = {
      key: `${key}:${row.key}`,
      ring: ringOf(row.creature.tokenId, viewer),
      name: nameOf(row.creature),
      // What was put on it is off again.
      states: row.takenBack ? [] : row.consequences.map((c) => stateOf(event, c)),
      second: [
        ...(row.takenBack ? [{ kind: 'text' as const, text: 'Taken back' }] : []),
        ...(headed ? [] : [...(from.part ? [from.part] : []), ...saveParts]),
        ...(row.darts ? [{ kind: 'text' as const, text: dartsText(row.darts) }] : []),
        // Which of the offered abilities it saved with.
        ...(headed && dc && dc.abilities.length > 1 && row.ability ? [{ kind: 'save' as const, dc: null, abilities: [row.ability] }] : []),
        ...(figure ? row.damage?.marks ?? [] : []).map((mark) => ({ kind: 'mark', mark }) as const),
      ],
      result: figure ?? wordOf(row, failedBy !== undefined),
    };

    if (attack) {
      const state = row.outcome === 'hit' && row.critical ? 'critical' : row.outcome === 'miss' && (row.critical || head.roll?.face === 1) ? 'fumble' : null;
      const caption: LogCaption = state === 'critical' ? { text: 'Critical', tone: 'critical' } : state === 'fumble' ? { text: 'Natural 1', tone: 'danger' } : slot ?? muted('to hit');
      const line = lineOf(rolls, head.roll, state);
      // The effects whose dice the server added, those this viewer is told of: "Bless +3".
      const dice = (event.roll?.dice ?? []).flatMap((d) => (d.name ? [{ text: `${d.name} ${d.total < 0 ? '-' : '+'}${Math.abs(d.total)}`, tone: 'brand' as const }] : []));
      const toHit = line && { ...line, added: [...line.added, ...dice.filter((d) => !namedIn(line.parts, d.text))] };
      const damage = lineOf(rolls, head.damage);
      return {
        ...common,
        middle: head.roll ? d20Middle(rollOf(rolls, head.roll.rollId), head.roll, state, caption, head.roll.mode)
          : state || slot ? { show: null, caption, mode: null } : null,
        tint: state,
        details: toHit || damage || notes.length > 0 ? { kind: 'attack', toHit, ac: row.ac, slot: state && slot ? slot.text : null, damage, notes } : null,
      };
    }

    // Healing rolled for one target stands in its row; every other roll here is the target's own.
    const healRoll = !headed && head.heal ? rollOf(rolls, head.heal.rollId) : undefined;
    const ownRoll = row.roll ? rollOf(rolls, row.roll.rollId) : undefined;
    const face = row.roll?.face;
    const bare = headed ? null : slot;
    // No die, no natural: an automatic failure, and a roll this viewer was not told the face of.
    const natural = failedBy || !row.roll ? null : naturalSave(face, row.outcome);
    let middle: LogMiddle | null;
    if (failedBy) middle = { show: { kind: 'reason', name: failedBy.reason, dmOnly: failedBy.hidden === true }, caption: outcome ?? bare, mode: null };
    else if (row.roll) middle = d20Middle(ownRoll, row.roll, natural?.tint ?? null, natural?.caption ?? outcome ?? bare ?? muted('save'));
    else if (healRoll) middle = rolledMiddle(healRoll, bare);
    else middle = outcome ?? bare ? { show: null, caption: outcome ?? bare, mode: null } : null;
    const line = !headed && head.heal ? lineOf(rolls, head.heal) : lineOf(rolls, row.roll);
    const details: LogDetails | null = line || notes.length > 0 ? { kind: 'roll', of: !headed && head.heal ? 'heal' : dc ? 'save' : 'roll', roll: line, notes } : null;
    return { ...common, middle, tint: natural?.tint ?? null, details };
  };

  // What was rolled for a told cast is stored with it (backend services/dice.ts castOf): its numbers stand in the cast's rows.
  const castRolls = told ? (['damage', 'heal'] as const).flatMap((kind) => rolls.filter((r) => rollKindLabel(r).kind === kind)) : [];
  const castRow = (roll: DiceRolledEvent, i: number): LogRow => {
    const cast = headRow();
    const { result, details } = rollEntry(key, roll).rows[0];
    return {
      ...cast,
      ...(i > 0 && { key: `${cast.key}:${i + 1}`, second: [{ kind: 'text', text: rollKindLabel(roll).kind === 'heal' ? 'Healing' : 'Damage' }] }),
      middle: rolledMiddle(roll, i === 0 ? slot : null),
      result,
      details,
    };
  };

  const targets = rows.map((row, i) => targetRowOf(row, event.targets[i]));
  const caster = event.kind === 'cast' && head.spell?.slotLevel && event.actor && !('masked' in event.actor) ? event.actor.characterId : undefined;
  return {
    key,
    at: event.createdAt,
    who: null,
    dmOnly: head.secret || castRolls.some(isHiddenRoll),
    joined: false,
    status: statusOf(head, viewer),
    head: headed && !alone ? headRow() : null,
    rows: castRolls.length > 0 ? castRolls.map(castRow) : alone ? [headRow()] : targets,
    ...(caster && { cast: { characterId: caster, spell: head.spell!.name, slotLevel: Number(event.spell!.slotLevel) } }),
    ...(viewer.isGm && mayTakeBack(event) && { undo: event }),
  };
}
