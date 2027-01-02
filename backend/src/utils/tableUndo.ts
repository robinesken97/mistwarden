// Added for Mistwarden on 2027-01-02.
/**
 * What one Undo of the table says, and how the initiative order goes back (services/tableUndo.ts). Pure.
 */

import { isDeepStrictEqual } from 'util';
import type { Difference } from './takeBack';
import { withoutCombatants, type CombatantEntry, type CombatState } from '../websocket/initiativeState';

type Plain = Record<string, unknown>;

/** What an act did to one row: to a sheet, a token, an effect or an area that went on, or the whole row where it came or went (`at`: its place in the map's list). */
export type RowChange = { table: 'sheet' | 'token' | 'effect' | 'area'; rowId: string; mapId?: string }
  & ({ differences: Difference[] } | { was: Plain | null; is: Plain | null; at?: number; round?: number });
/** The order around an act. `ids`: the combatants it was about; absent: the sequence of all who were in it before and after, and nothing else. */
export interface FightChange { was: CombatState; is: CombatState; ids?: readonly string[] }
/** What a step is, for the symbol before its words. `name`: of its condition or effect, which `label` says too. */
export interface StepSign { kind: 'move' | 'condition' | 'effect' | 'hp' | 'xp' | 'added' | 'deleted' | 'hidden' | 'shown' | 'initiative' | 'turn' | 'other'; name?: string }
/** A step in words: in the list, once it is taken back, and once it is done again. */
export interface StepWords { label: string; back: string; again: string; sign: StepSign }

/** Whom an act was about, by the name its author may read. `count`: of several moved together, or that one effect was put on. `feet`: how far it was moved, where all went as far. `hpUnsaid`: its stored hit points are not what its author is told. */
export interface Subject { rowId: string; name: string; count?: number; feet?: number | null; hpUnsaid?: boolean }

const listOf = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const capital = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);
/** What stands at a key before and after, by its differences. */
function aroundKey(differences: readonly Difference[], key: string): { was?: unknown; is?: unknown } | null {
  const d = differences.find((x) => x.path.join('.') === key);
  return d ? ('gone' in d ? { was: d.gone.map((g) => g.item), is: d.came } : d) : null;
}

/** The words say who or what first, then what happened. */
export function wordsOf({ rowId, name, count, feet, hpUnsaid }: Subject, changes: readonly RowChange[], fight?: FightChange): StepWords {
  const own = changes.find((c) => c.rowId === rowId && (c.table === 'token' || c.table === 'sheet'));
  if (own && !('differences' in own)) {
    return own.is ? { sign: { kind: 'added' }, label: `${name} added`, back: `${name} is off the map again.`, again: `${name} is on the map again.` }
      : { sign: { kind: 'deleted' }, label: `${name} deleted`, back: `${name} is back on the map.`, again: `${name} is deleted again.` };
  }
  // A bound token's hit points and conditions are its sheet's.
  const all = changes.flatMap((c) => ((c.table === 'token' || c.table === 'sheet') && 'differences' in c ? c.differences : []));
  const keys = new Set(own ? own.differences.map((d) => String(d.path[0])) : all.map((d) => String(d.path[0])));
  if (keys.has('position')) {
    const moved = `moved${feet ? ` ${feet} ${feet === 1 ? 'foot' : 'feet'}` : ''}`;
    return count && count > 1 ? { sign: { kind: 'move' }, label: `${count} tokens ${moved}`, back: 'They are back where they were.', again: 'They are where they were moved to.' }
      : { sign: { kind: 'move' }, label: `${name} ${moved}`, back: `${name} is back where it was.`, again: `${name} is where it was moved to.` };
  }
  const visible = own && keys.size === 1 ? aroundKey(own.differences, 'visible') : null;
  if (visible) {
    return visible.is === false ? { sign: { kind: 'hidden' }, label: `${name} hidden`, back: `${name} is shown again.`, again: `${name} is hidden again.` }
      : { sign: { kind: 'shown' }, label: `${name} shown`, back: `${name} is hidden again.`, again: `${name} is shown again.` };
  }
  const hp = aroundKey(all, 'hp.current') ?? aroundKey(all, 'hp.form.current');
  if (hp && hpUnsaid) return { sign: { kind: 'hp' }, label: `${name}: hit points changed`, back: `${name} has the hit points it had before.`, again: `${name}: hit points changed again.` };
  if (hp && typeof hp.was === 'number' && typeof hp.is === 'number') {
    return { sign: { kind: 'hp' }, label: `${name}: ${hp.was} to ${hp.is} hit points`, back: `${name} is back at ${hp.was} hit points.`, again: `${name} is at ${hp.is} hit points again.` };
  }
  const xp = aroundKey(all, 'experiencePoints');
  if (xp) return { sign: { kind: 'xp' }, label: `${name}: ${Number(xp.was ?? 0)} to ${Number(xp.is ?? 0)} XP`, back: `${name} is back at ${Number(xp.was ?? 0)} XP.`, again: `${name} is at ${Number(xp.is ?? 0)} XP again.` };
  const effect = changes.find((c) => c.table === 'effect' && 'was' in c);
  if (effect && 'was' in effect) {
    const called = (effect.is ?? effect.was)!.effect as { name?: string } | null;
    const what = called?.name ?? 'Effect';
    const several = !name && count && count > 1 ? `${count} targets` : '';
    const on = name || several ? ` on ${name || several}` : '';
    const sign = { kind: 'effect' as const, name: what };
    // A player's effect on another creature waits for the DM.
    const added = effect.is?.pending ? 'suggested' : 'added';
    const label = (done: string) => (name ? `${name}: ${what} ${done}` : several ? `${what}${done === 'added' ? '' : ` ${done}`}: ${several}` : `${what} ${done}`);
    return effect.is ? { sign, label: label(added), back: `${what}${on} is ended again.`, again: `${what}${on} is there again.` }
      : { sign, label: label('ended'), back: `${what}${on} is there again.`, again: `${what}${on} is ended again.` };
  }
  const conditions = aroundKey(all, 'conditions');
  if (conditions) {
    const [gone, came] = [listOf(conditions.was), listOf(conditions.is)].map((list) => list.map(capital));
    const said = [...came.map((c) => `${c} added`), ...gone.map((c) => `${c} removed`)].join(', ') || 'conditions changed';
    return { sign: { kind: 'condition', name: came[0] ?? gone[0] }, label: `${name}: ${said}`, back: `${name} has the conditions it had before.`, again: `${name}: ${said} again.` };
  }
  if (!own && fight) {
    const has = (s: CombatState) => s.combatants.some((c) => c.tokenId === rowId);
    if (fight.ids && has(fight.was) !== has(fight.is)) {
      return has(fight.is) ? { sign: { kind: 'initiative' }, label: `${name} added to the initiative`, back: `${name} is out of the initiative again.`, again: `${name} is in the initiative again.` }
        : { sign: { kind: 'initiative' }, label: `${name} taken out of the initiative`, back: `${name} is back in the initiative.`, again: `${name} is out of the initiative again.` };
    }
    if (!fight.ids) return { sign: { kind: 'initiative' }, label: 'Initiative order changed', back: 'The initiative order is as it was.', again: 'The initiative order is changed again.' };
  }
  if (fight?.ids && (!own || [...keys].every((k) => k === 'initiative'))) {
    const [was, is] = [fight.was, fight.is].map((s) => s.combatants.find((c) => c.tokenId === rowId)?.initiative ?? null);
    return { sign: { kind: 'initiative' }, label: is === null || was === is ? `${name}: initiative changed` : `${name}: initiative ${was === null ? '' : `${was} to `}${is}`, back: `${name} has the initiative it had before.`, again: `${name}: initiative changed again.` };
  }
  return { sign: { kind: 'other' }, label: `${name} changed`, back: `${name} is as it was.`, again: `${name} is changed again.` };
}

/** Whether the order says another thing now: who is in it, their initiative, in which order; of `ids`, whether they are in it and with what, else the sequence of those who stayed. What a creature spends on its turn is no act of this kind. */
export function orderChanged(was: CombatState, is: CombatState, ids?: readonly string[]): boolean {
  const has = (s: CombatState, id: string) => s.combatants.find((c) => c.tokenId === id);
  const said = (s: CombatState, other: CombatState) => (ids ? ids.map((id) => { const c = has(s, id); return c ? [c.initiative] : null; })
    : s.combatants.map((c) => c.tokenId).filter((id) => has(other, id)));
  return !isDeepStrictEqual(said(was, is), said(is, was));
}

/** `order` with these alone where `like` has them: the others were moved by somebody else meanwhile. */
function put(order: readonly string[], like: readonly string[], ids: readonly string[]): string[] {
  const out = order.filter((id) => !ids.includes(id));
  for (const id of like.filter((l) => ids.includes(l)).reverse()) {
    const after = like.slice(like.indexOf(id) + 1).find((l) => out.includes(l));
    out.splice(after ? out.indexOf(after) : out.length, 0, id);
  }
  return out;
}

/** The order `now` with that change turned, whatever else has gone on in it since; null where what it changed has changed since. */
export function fightTurned(now: CombatState, { was, is, ids }: FightChange, again: boolean): CombatState | null {
  const [from, to] = again ? [was, is] : [is, was];
  // The last one out ended the fight: it goes on where it was.
  if (ids && from.combatants.length === 0 && now.combatants.length === 0) return structuredClone(to);
  let next: CombatState = { ...now, combatants: now.combatants.map((c) => ({ ...c })) };
  const at = (s: CombatState, id: string): CombatantEntry | undefined => s.combatants.find((c) => c.tokenId === id);
  const concerned = ids ?? [];
  for (const id of concerned) {
    const [f, t, n] = [at(from, id), at(to, id), at(next, id)];
    if (f && !t && n) next = withoutCombatants(next, (c) => c.tokenId === id) ?? next;
    if (!f && t) {
      if (n) return null;
      const after = to.combatants.slice(to.combatants.findIndex((c) => c.tokenId === id) + 1).find((c) => at(next, c.tokenId));
      next.combatants.splice(after ? next.combatants.findIndex((c) => c.tokenId === after.tokenId) : next.combatants.length, 0, structuredClone(t));
    }
    if (f && t && f.initiative !== t.initiative) {
      if (n?.initiative !== f.initiative) return null;
      n.initiative = t.initiative;
    }
  }
  const common = (s: CombatState) => s.combatants.map((c) => c.tokenId).filter((id) => at(from, id) && at(to, id) && at(now, id));
  const wanted = ids ? put(common(from), common(to), ids) : common(to);
  if (!isDeepStrictEqual(common(from), wanted)) {
    if (!isDeepStrictEqual(common(now), common(from))) return null;
    const places = new Set(wanted);
    let place = 0;
    next.combatants = next.combatants.map((c) => (places.has(c.tokenId) ? at(next, wanted[place++])! : c));
  }
  // Its turn passed with it: it is its turn again, unless another has begun since.
  if (to.currentTokenId !== from.currentTokenId && concerned.includes(String(to.currentTokenId)) && now.turnId === from.turnId) {
    next = { ...next, active: to.active, currentTokenId: to.currentTokenId, round: to.round, turnId: to.turnId };
  }
  return next;
}
