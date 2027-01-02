// Added for Mistwarden on 2027-01-02.
/**
 * What the DM's Undo of an applied combat event (services/takeBack.ts) is worked out with. Pure.
 *
 * - Hit points are one chain a creature: each change of a recorded event stands in it with what was dealt or healed and how things stood before and
 *   after: the wards damage meets first, temporary hit points, a form's, the creature's own, their maximum and the death saves. Taking one out plays the
 *   later ones again without it, so the order does not matter and the limits hold: of two hits of 8 on 10 hit points the second took 2, and with
 *   the first taken back it takes its 8; of two on a ward of 10 the second went through for 6, and with the first taken back it does not.
 * - Everything else is a difference: the places that changed, with what stood there before and after. Taken back, a place gets its
 *   old value only where it still holds the new one. Counters (spent uses, death saves) go by the difference, and what was put into or taken
 *   out of a list is taken out or put back, whatever else is in it now.
 */

import { isDeepStrictEqual } from 'util';
import { concentrationSaveDc, sameConcentration, type PendingConcentrationSave } from './concentrationSaves';
import { killsOutright } from './rules/effects/relentless';
import { deathSavesAfterHitPoints } from './rules/hitPoints';

// ── Hit points ──

/** A ward with points of its own that damage meets first: an effect's row, or (`pool:` before its name) a feature's pool. `stays`: it is there with none left. */
export interface WardLeft { id: string; left: number; max: number; stays?: true; /** When an effect that is one came (ms): the oldest takes the damage first, a feature's pool after them. */ since?: number }
export interface Saves { successes: number; failures: number }
/**
 * What damage and healing meet, in their order: the wards, temporary hit points, the hit points of a form, the creature's own. `max`: its own maximum
 * with the effects in force. `saves`: its death saves, where the app counts them. Null: none, or not known at that change.
 */
export interface Pools { current: number; temp: number; form: number | null; max: number | null; wards: WardLeft[] | null; saves: Saves | null; /** The form it is in, by the effect that times it or its name; absent for none. */ shape?: string }
/**
 * What was done to them: an amount dealt (below 0) or healed, whole; temporary hit points granted, kept where it had more; an effect that came, or went
 * (`gone`), with the ward it is and what it adds to the maximum. `floor`: a trait left it at this much instead of 0.
 */
export type HpChange =
  | { amount: number; max?: number; formMax?: number; floor?: number; critical?: true; instantDeath?: true; knockOut?: true }
  | { grant: number }
  | { effect: string; ward?: WardLeft; max?: number; gone?: true };
/** `before` and `after` are null for a ward that came or went on a token: it moves no number by itself. */
export interface HpLink {
  before: Pools | null;
  after: Pools | null;
  did: HpChange;
  /** The concentration save the damage was noted with (utils/concentrationSaves.ts), without its numbers, which follow from the loss. */
  owed?: Pick<PendingConcentrationSave, 'hidden' | 'disadvantage'>;
  /** The concentration that save is for, by its cast: one cast since is not ended by it. */
  cast?: { spell?: unknown; startedAt?: unknown };
  /** That save was rolled or answered before the damage was taken back: put on again, it is not asked for again. */
  answered?: true;
  /**
   * That save was taken off the creature to be answered: when, with its numbers (services/concentrationHits.ts). `offer`: it failed and stands offered;
   * `held`: it was made, so a concentration gone since is not its doing.
   */
  taken?: { at: string; dc: number; damage: number; offer?: true; held?: true };
}
export type Link = HpLink & { id: number; undone: boolean; /** The event it came of: the darts of one are a link each. */ eventId?: string };

const within = (n: number, most: number) => Math.max(0, Math.min(most, n));

const inOrder = (wards: WardLeft[]): WardLeft[] => wards.sort((a, b) => (a.since ?? Infinity) - (b.since ?? Infinity) || 0);

function withEffect(pools: Pools, { effect, ward, max, gone }: Extract<HpChange, { effect: string }>, back = false): Pools {
  const comes = !gone !== back;
  const others = pools.wards?.filter((w) => w.id !== effect) ?? null;
  const highest = max && pools.max !== null ? pools.max + (comes ? max : -max) : pools.max;
  return { ...pools, max: highest, current: highest === null ? pools.current : Math.min(pools.current, highest), wards: ward ? inOrder([...(others ?? []), ...(comes ? [ward] : [])]) : pools.wards };
}

/** `oneBlow`: with the one that brought it to 0 hit points, so that it costs no failed death save there. `did` done to these, as the change itself counts it (pointWards.ts, rules/hitPoints.ts applyHitPointChange, rules/transform.ts formDamage). */
export function change(pools: Pools, did: HpChange, oneBlow = false): Pools {
  if ('grant' in did) return { ...pools, temp: Math.max(pools.temp, did.grant) };
  if ('effect' in did) return withEffect(pools, did);
  const before = pools.current;
  if (did.amount >= 0) {
    if (pools.form !== null) return { ...pools, form: Math.max(pools.form, Math.min(did.formMax ?? pools.form, pools.form + did.amount)) };
    const current = Math.max(before, Math.min(pools.max ?? did.max ?? before, before + did.amount));
    return { ...pools, current, saves: pools.saves && before <= 0 && current > 0 ? { successes: 0, failures: 0 } : pools.saves };
  }
  let left = -did.amount;
  const take = (from: number) => { const met = Math.min(Math.max(0, from), left); left -= met; return from - met; };
  const wards = pools.wards?.map((w) => ({ ...w, left: take(w.left) })).filter((w) => w.left > 0 || w.stays) ?? null;
  const temp = take(pools.temp);
  const form = pools.form === null ? null : take(pools.form) || null;
  const lowest = did.floor !== undefined && before > 0 ? Math.min(before, did.floor) : 0;
  const current = Math.max(lowest, before - left);
  const { shape, ...rest } = pools;
  return { ...rest, ...(shape !== undefined && (form !== null || pools.form === null) && { shape }), current, temp, form, wards, saves: pools.saves && oneBlow ? pools.saves : pools.saves && savesAfter(pools.saves, { before, after: current, through: left, max: pools.max ?? did.max ?? 0 }, did) };
}

/** The death saves after damage, as websocket/handlers/characters.ts withDeathSaves stores them. */
function savesAfter(saves: Saves, { before, after, through, max }: { before: number; after: number; through: number; max: number }, did: Extract<HpChange, { amount: number }>): Saves {
  const knockedOut = did.knockOut === true && before > 0 && after <= 0;
  if (did.instantDeath && !knockedOut && killsOutright({ before, after, damage: through, max }) && saves.failures < 3) return { successes: 0, failures: 3 };
  if (did.instantDeath && knockedOut) return { successes: 3, failures: 0 };
  return deathSavesAfterHitPoints({ before, after, damageThrough: through }, saves, 'auto', did.critical === true)?.proposed ?? saves;
}

/** `left` with what a later record knows better. */
const known = (left: Pools, found: Pools): Pools => ({ ...found, max: found.max ?? left.max, wards: found.wards ?? left.wards, saves: found.saves ?? left.saves });

/** `now` moved by what somebody else changed between `left` and `found`. Temporary hit points never add up: of some given since and its own it has the higher. */
function moved(now: Pools, left: Pools, found: Pools): Pools {
  const by = (a: number, was: number, is: number) => Math.max(0, a + is - was);
  const wards = !found.wards ? now.wards : !now.wards || !left.wards ? found.wards : inOrder([
    ...now.wards.flatMap((w) => {
      const [was, is] = [left.wards!.find((l) => l.id === w.id), found.wards!.find((f) => f.id === w.id)];
      if (is) return [was ? { ...w, max: is.max, left: within(w.left + is.left - was.left, is.max) } : w];
      // Gone without a change of the chain: it ended by itself. One the chain used up is not there to be found.
      return was ? [] : [w];
    }),
    ...found.wards.filter((f) => !now.wards!.some((w) => w.id === f.id) && !left.wards!.some((l) => l.id === f.id)),
  ]);
  const max = found.max === null ? now.max : now.max === null || left.max === null ? found.max : by(now.max, left.max, found.max);
  return {
    // Never above the maximum, as it would not have been then: what a rest or a potion gave past it was nothing.
    // And what fell only because the maximum did is no damage: both are held by the maximum found before they are compared.
    current: Math.min(by(Math.min(now.current, max ?? Infinity), Math.min(left.current, found.max ?? Infinity), found.current), max ?? Infinity),
    temp: found.temp > left.temp ? Math.max(now.temp, found.temp) : found.temp === 0 && left.temp > 0 ? 0 : by(now.temp, left.temp, found.temp),
    form: now.form === null || found.form === null || left.form === null ? now.form : by(now.form, left.form, found.form),
    max,
    wards,
    saves: !found.saves ? now.saves : !now.saves || !left.saves ? found.saves
      : { successes: within(now.saves.successes + found.saves.successes - left.saves.successes, 3), failures: within(now.saves.failures + found.saves.failures - left.saves.failures, 3) },
    ...(now.shape !== undefined && { shape: now.shape }),
  };
}
/** Whether somebody else's change is one the DM is asked about: the hit points, or temporary ones lost. */
const differs = (left: Pools, found: Pools) => left.current !== found.current || left.form !== found.form || found.temp < left.temp;

type Effected = Extract<HpChange, { effect: string }>;
/** Which effects of the chain are there. One the chain never saw come was there from the start. */
class Present {
  private readonly there = new Map<string, boolean>();
  constructor(links: readonly Link[]) { for (const { did } of links) if ('effect' in did && !did.gone) this.there.set(did.effect, false); }
  has = (id: string): boolean => this.there.get(id) ?? true;
  /** This change made: false where it changes nothing, as the end of an effect that is not there. */
  turn({ effect, gone }: Effected): boolean {
    if (this.has(effect) === !gone) return false;
    this.there.set(effect, !gone);
    return true;
  }
}

/**
 * What is not worked out, so that nothing may be changed: the creature changed `shape` since the last link turned, or an effect that raises the `maximum`
 * is turned and something else changed the maximum since.
 */
export type Told = 'shape' | 'maximum';

/**
 * The chain from the first link that is turned on, as it stands with each link of `turned` on its other side. `links`: all of the creature, in the order
 * they were made; `undone`: taken back as things stand. `elsewhere`: the hit points were also changed by something that is not in the chain.
 */
export function replay(links: readonly Link[], turned: ReadonlySet<number>, live: Pools): { now: Pools; links: Link[]; elsewhere: boolean; told?: Told } {
  const first = links.findIndex((l) => turned.has(l.id));
  const out: Link[] = [];
  if (first === -1) return { now: live, links: out, elsewhere: false };
  /** What it would be, and what it was; null until a link, or the creature as it stands, says so. */
  let at: { now: Pools; left: Pools } | null = null;
  const [nowHas, leftHad] = [new Present(links), new Present(links)];
  const effects = new Map<string, Effected>();
  for (const { did, undone } of links.slice(0, first)) if ('effect' in did && !undone) { nowHas.turn(did); leftHad.turn(did); }
  let elsewhere = false;
  let told: Told | undefined;
  const raises = links.some((l) => turned.has(l.id) && 'effect' in l.did && !!l.did.max);
  /** The event that brought it to 0 hit points, while it lies there: its later darts are one blow with that one, as where it is applied (services/combatEvents.ts). */
  let felledBy: string | undefined;
  /** The shape the last link turned left it in. */
  let shape: { of: string | undefined } | null = null;
  const reach = (found: Pools): { now: Pools; left: Pools } => {
    if (!at) {
      const other = [...effects.values()].filter(({ effect }) => nowHas.has(effect) !== leftHad.has(effect));
      return { now: other.reduce((p, did) => withEffect(p, { ...did, gone: undefined }, !nowHas.has(did.effect)), found), left: found };
    }
    if (differs(at.left, found)) elsewhere = true;
    if (raises && at.left.max !== null && found.max !== null && at.left.max !== found.max) told ??= 'maximum';
    if (shape && shape.of !== found.shape) told = 'shape';
    return { now: moved(at.now, at.left, found), left: known(at.left, found) };
  };
  for (const link of links.slice(first)) {
    const undone = turned.has(link.id) ? !link.undone : link.undone;
    const { did } = link;
    if ('effect' in did) {
      effects.set(did.effect, did);
      if (link.before) at = reach(link.before);
      const [counts, counted] = [!undone && nowHas.turn(did), !link.undone && leftHad.turn(did)];
      const before = link.before && at!.now;
      if (at) at = { now: counts ? change(at.now, did) : at.now, left: counted ? change(at.left, did) : at.left };
      out.push({ ...link, undone, ...(before && { before, after: at!.now }) });
      continue;
    }
    const { now: before, left } = reach(link.before!);
    const after = undone ? before : change(before, did, before.current <= 0 && felledBy !== undefined && felledBy === link.eventId);
    if (after.current > 0) felledBy = undefined; else if (before.current > 0) felledBy = link.eventId;
    at = { now: after, left: known(left, link.after!) };
    out.push({ ...link, before, after, undone });
    if (turned.has(link.id)) shape = { of: link.after!.shape };
    else if (shape && shape.of !== link.after!.shape) told = 'shape';
  }
  const { now } = reach(live);
  return { now, links: out, elsewhere, ...(told && { told }) };
}

/** The concentration save a change owes, as withConcentrationSave notes it: for what was lost in all, none where nothing is left. */
export function owes({ before, after, undone, owed, did }: Link): PendingConcentrationSave | null {
  if ('effect' in did || undone || !before || !after || (after.form ?? after.current) <= 0) return null;
  const all = (p: Pools) => p.current + p.temp + (p.form ?? 0);
  const damage = all(before) - all(after);
  return damage > 0 ? { dc: concentrationSaveDc(damage), damage, ...owed } : null;
}

/**
 * The saves owed once the chain was played again (`were`, `are`: the same links, before and after): each change's own goes, comes or counts the damage
 * that reaches the creature now. One that is not there any more was answered, and stays so (`answered` is set on the link).
 */
export function savesOwed(saves: readonly PendingConcentrationSave[], were: readonly Link[], are: readonly Link[]): PendingConcentrationSave[] {
  const list = [...saves];
  let at = list.length;
  for (let i = are.length - 1; i >= 0; i--) {
    const [was, is] = [owes(were[i]), owes(are[i])];
    // One taken off to be answered is no other hit's that looks the same.
    const found = was && !were[i].taken ? list.slice(0, at).map((s) => s.total === undefined && s.damage === was.damage && s.dc === was.dc).lastIndexOf(true) : -1;
    if (was && found === -1) {
      if (!is) are[i].answered = true;
      continue;
    }
    if (found !== -1) at = found;
    if (was && !is) list.splice(found, 1);
    else if (was && is) list[found] = { ...list[found], dc: is.dc, damage: is.damage };
    else if (is && are[i].answered) delete are[i].answered;
    else if (is) { list.splice(at, 0, is); are[i].owed ??= {}; delete are[i].cast; }
  }
  return list;
}

// ── Everything else ──

type Key = string | { at: number; named: string };
/** One place that changed. `was` or `is` missing: nothing stood there. `gone` and `came`: what left a list and what joined it. */
export type Difference = { path: Key[] } & ({ was?: unknown; is?: unknown } | { gone: Array<{ at: number; item: unknown; /** How many equal ones the list held; missing: 1. */ held?: number }>; came: unknown[]; /** There was no list before, or is none after. */ none?: 'was' | 'is' });

type Plain = Record<string, unknown>;
const isPlain = (v: unknown): v is Plain => !!v && typeof v === 'object' && !Array.isArray(v);
const nameOf = (v: unknown): string => { const { id, name } = isPlain(v) ? v : {} as Plain; return typeof id === 'string' ? id : typeof name === 'string' ? name : ''; };
/** A concentration is one value while it is not the same spell still: another one never takes over parts of it. */
const oneValue = (key: Key | undefined, was: unknown, is: unknown): boolean =>
  key === 'concentration' && !(isPlain(was) && isPlain(is) && was.spell === is.spell && was.startedAt === is.startedAt);

const equalIn = (list: readonly unknown[], item: unknown): number => list.filter((v) => isDeepStrictEqual(v, item)).length;

/** What differs between two values; `skip`: places that are looked after elsewhere, as "hp.current". */
export function differences(was: unknown, is: unknown, skip: ReadonlySet<string> = new Set(), path: Key[] = []): Difference[] {
  // A creature's state is not there while it is empty: a concentration that came or went with the whole of it is a difference of its own all the same.
  if (path.at(-1) === 'creatureState' && (was === undefined) !== (is === undefined)) {
    const { concentration, ...rest } = (was ?? is) as Plain;
    const side = (v: unknown, value: unknown) => (v === undefined ? undefined : value);
    if (concentration) return [...(Object.keys(rest).length > 0 ? differences(side(was, rest), side(is, rest), skip, path) : []), ...differences(side(was, concentration), side(is, concentration), skip, [...path, 'concentration'])];
  }
  if (isDeepStrictEqual(was, is) || skip.has(path.filter((k) => typeof k === 'string').join('.'))) return [];
  if (!oneValue(path.at(-1), was, is)) {
    if (isPlain(was) && isPlain(is)) {
      return [...new Set([...Object.keys(was), ...Object.keys(is)])].flatMap((key) => differences(was[key], is[key], skip, [...path, key]));
    }
    if ((was === undefined && Array.isArray(is)) || (is === undefined && Array.isArray(was))) {
      const list = { path, gone: (was as unknown[] | undefined ?? []).map((item, at, all) => { const held = equalIn(all, item); return { at, item, ...(held > 1 && { held }) }; }), came: (is as unknown[] | undefined) ?? [] };
      return [{ ...list, none: was === undefined ? 'was' : 'is' }];
    }
    if (Array.isArray(was) && Array.isArray(is)) {
      if (was.length === is.length && was.every((v, i) => isPlain(v) && isPlain(is[i]) && nameOf(v) === nameOf(is[i]))) {
        return was.flatMap((v, i) => differences(v, is[i], skip, [...path, { at: i, named: nameOf(v) }]));
      }
      const rest = [...is] as unknown[];
      const gone = (was as unknown[]).flatMap((item, at) => {
        const i = rest.findIndex((r) => isDeepStrictEqual(r, item));
        if (i !== -1) { rest.splice(i, 1); return []; }
        const held = equalIn(was, item);
        return [{ at, item, ...(held > 1 && { held }) }];
      });
      return [{ path, gone, came: rest }];
    }
  }
  return [{ path, ...(was !== undefined && { was }), ...(is !== undefined && { is }) }];
}

/**
 * `list` as it is to be taken back while `earlier` ones of other events are taken back already: what those had taken out of the same place was there
 * then too, and what they had put in was not. So of two equal entries that went one by one each comes back, in any order.
 */
export function withEarlier(list: readonly Difference[], earlier: readonly Difference[]): Difference[] {
  return list.map((d) => {
    if (!('gone' in d)) return d;
    const same = earlier.flatMap((e) => ('gone' in e && isDeepStrictEqual(e.path, d.path) ? [e] : []));
    return same.length === 0 ? d : { ...d, gone: d.gone.map((g) => ({ ...g, held: (g.held ?? 1) + same.reduce((n, e) => n + equalIn(e.gone.map((x) => x.item), g.item) - equalIn(e.came, g.item), 0) })) };
  });
}

/** Places that count something, where a change goes by its difference. */
const COUNTS = new Set(['used', 'spent', 'remaining', 'left', 'successes', 'failures', 'timesUsed', 'absorbed', 'expended', 'exhaustionLevel']);
/** A count that is not there is none yet. */
const count = (v: unknown): number | null => (v === undefined ? 0 : typeof v === 'number' ? v : null);
const inList = (list: readonly unknown[], { at, named }: { at: number; named: string }): number => (nameOf(list[at]) === named && at < list.length ? at : named ? list.findIndex((v) => nameOf(v) === named) : -1);

/** The counts of a creature's state by entry, each a place that counts something. */
const COUNTED_BY_NAME = new Set(['dailyUsed', 'slotsUsed', 'spellsUsed']);
/**
 * A creature's state that came or went whole with the change, and has had more written in it since: what the change spent goes by its difference, and
 * its entries out of `spent`. The damage types it took stay, as another hit may have dealt them too. Null where it holds anything else that differs.
 */
function stateTurned(now: unknown, from: unknown, to: unknown): Plain | null {
  const [n, f, t] = [now, from, to].map((v) => (v === undefined || v === null ? {} : isPlain(v) ? v : null));
  if (!n || !f || !t) return null;
  const next: Plain = { ...n };
  for (const key of new Set([...Object.keys(f), ...Object.keys(t)])) {
    if (isDeepStrictEqual(f[key], t[key]) || key === 'damagedBy') continue;
    if (COUNTED_BY_NAME.has(key)) {
      const [has, was, will] = [n[key], f[key], t[key]].map((v) => (isPlain(v) ? v : {}));
      const counts = Object.fromEntries([...new Set([has, was, will].flatMap((v) => Object.keys(v)))]
        .map((name) => [name, Math.max(0, (count(has[name]) ?? 0) + (count(will[name]) ?? 0) - (count(was[name]) ?? 0))] as const).filter(([, c]) => c > 0));
      if (Object.keys(counts).length > 0) next[key] = counts; else delete next[key];
    } else if (key === 'spent') {
      const [has, was, will] = [n[key], f[key], t[key]].map((v) => (Array.isArray(v) ? v as unknown[] : []));
      const list = [...new Set([...has.filter((v) => will.includes(v) || !was.includes(v)), ...will.filter((v) => !was.includes(v))])];
      if (list.length > 0) next[key] = list; else delete next[key];
    } else if (isDeepStrictEqual(n[key], f[key])) {
      if (t[key] === undefined) delete next[key]; else next[key] = t[key];
    } else return null;
  }
  return next;
}

/**
 * `root` (changed in place) with `differences` taken back, or put on `again`. Gives back those that were left alone: another value stands there now.
 * With `whatever` every one is set.
 */
export function turnBack(root: Plain, list: readonly Difference[], again = false, whatever = false): Difference[] {
  const left: Difference[] = [];
  for (const d of again ? list : [...list].reverse()) {
    if (d.path[0] === 'creatureState' && d.path.length > 1) root.creatureState ??= {};
    let at: unknown = root;
    for (const key of d.path.slice(0, -1)) at = typeof key === 'string' ? (isPlain(at) ? at[key] : undefined) : Array.isArray(at) ? at[inList(at, key)] : undefined;
    const last = d.path.at(-1);
    if (typeof last !== 'string' || !isPlain(at)) { left.push(d); continue; }
    const now = at[last];
    if ('gone' in d) {
      const list = Array.isArray(now) ? [...now as unknown[]] : now === undefined ? [] : null;
      if (!list) { left.push(d); continue; }
      const [out, back] = again ? [d.gone.map((g) => g.item), d.came.map((item) => ({ at: list.length, item, held: 1 }))] : [d.came, d.gone];
      let missed = false;
      for (const item of out) { const i = list.findIndex((v) => isDeepStrictEqual(v, item)); if (i === -1) missed = true; else list.splice(i, 1); }
      for (const { at: place, item, held = 1 } of back) if (equalIn(list, item) < held) list.splice(Math.min(place, list.length), 0, item);
      if (list.length === 0 && d.none === (again ? 'is' : 'was')) delete at[last];
      else at[last] = list;
      // What had come and is gone by itself needs no taking out; the caller says so where it matters (a save rolled since).
      if (missed && !again) left.push(d);
      continue;
    }
    const [from, to] = again ? [d.was, d.is] : [d.is, d.was];
    const [n, f, t] = [now, from, to].map(count);
    // The same cast is the same concentration, whatever saves it owes by now.
    if (!isDeepStrictEqual(now, from) && !(last === 'concentration' && sameConcentration(now, from)) && !whatever) {
      const named = d.path[0] === 'creatureState' && typeof d.path[1] === 'string' && COUNTED_BY_NAME.has(d.path[1]);
      const state = named || d.path[0] !== 'creatureState' || d.path.length > 1 ? null : stateTurned(now, from, to);
      if (state) at[last] = Object.keys(state).length > 0 ? state : null;
      else if (named && d.path.length === 2) {
        const turned = stateTurned({ [last]: now }, { [last]: from }, { [last]: to })!;
        if (turned[last]) at[last] = turned[last]; else delete at[last];
      } else if ((named || COUNTS.has(last)) && n !== null && f !== null && t !== null) {
        at[last] = Math.max(0, n + t - f);
        if (named && at[last] === 0) delete at[last];
      } else left.push(d);
    } else if (to === undefined) delete at[last];
    else at[last] = to;
  }
  if (isPlain(root.creatureState) && Object.keys(root.creatureState).length === 0 && list.some((d) => d.path[1] === 'concentration')) delete root.creatureState;
  return left;
}
