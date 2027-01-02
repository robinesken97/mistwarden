// Added for Mistwarden on 2027-01-02.
/**
 * What the DM's Undo of an applied combat event (services/takeBack.ts) is worked out with. Pure.
 *
 * - Hit points are one chain a creature: each change of a recorded event stands in it with the hit points before and after and what was dealt or
 *   healed. Taking one out plays the later ones again without it, so the order does not matter and the limits at 0 and at the maximum hold: of two
 *   hits of 8 on 10 hit points the second took 2, and with the first taken back it takes its 8.
 * - Everything else is a difference: the places that changed, with what stood there before and after. Taken back, a place gets its
 *   old value only where it still holds the new one. Counters (spent uses, death saves) go by the difference, and what was put into or taken
 *   out of a list is taken out or put back, whatever else is in it now.
 */

import { isDeepStrictEqual } from 'util';

// ── Hit points ──

/** The hit points a creature has in play; `form`: those of the form it is in, which damage meets before its own. */
export interface Pools { current: number; temp: number; form: number | null }
/** What was done to them. `floor`: a trait left it at this much instead of 0. `grant`: temporary hit points, kept where it had more. */
export type HpChange =
  | { amount: number; max: number; formMax?: number; floor?: number }
  | { grant: number };
export interface HpLink { before: Pools; after: Pools; did: HpChange }

const same = (a: Pools, b: Pools) => a.current === b.current && a.temp === b.temp && a.form === b.form;

/** `did` done to these hit points, as the change itself counts it (rules/hitPoints.ts applyHitPointChange, rules/transform.ts formDamage). */
export function change(pools: Pools, did: HpChange): Pools {
  if ('grant' in did) return { ...pools, temp: Math.max(pools.temp, did.grant) };
  if (did.amount >= 0) {
    return pools.form === null
      ? { ...pools, current: Math.max(pools.current, Math.min(did.max, pools.current + did.amount)) }
      : { ...pools, form: Math.max(pools.form, Math.min(did.formMax ?? pools.form, pools.form + did.amount)) };
  }
  const temp = Math.max(0, pools.temp + did.amount);
  let left = -did.amount - (pools.temp - temp);
  let form = pools.form;
  if (form !== null && left > 0) {
    const met = Math.min(form, left);
    left -= met;
    form = form - met > 0 ? form - met : null;
  }
  const lowest = did.floor !== undefined && pools.current > 0 ? Math.min(pools.current, did.floor) : 0;
  return { current: Math.max(lowest, pools.current - left), temp, form };
}

/** `now` moved by what somebody else changed between `left` and `found`. */
function moved(now: Pools, left: Pools, found: Pools): Pools {
  const by = (a: number, was: number, is: number) => Math.max(0, a + is - was);
  return {
    current: by(now.current, left.current, found.current),
    temp: by(now.temp, left.temp, found.temp),
    form: found.form === null ? (left.form === null ? now.form : null) : now.form !== null && left.form !== null ? by(now.form, left.form, found.form) : found.form,
  };
}

/**
 * The chain from the first link that is turned on, as it stands with each link of `turned` on its other side. `links`: in the order they
 * were made; `undone`: taken back as things stand. `elsewhere`: the hit points were also changed by something that is not in the chain.
 */
export function replay(links: ReadonlyArray<HpLink & { id: number; undone: boolean }>, turned: ReadonlySet<number>, live: Pools): { now: Pools; links: Array<HpLink & { id: number; undone: boolean }>; elsewhere: boolean } {
  const first = links.findIndex((l) => turned.has(l.id));
  const out: Array<HpLink & { id: number; undone: boolean }> = [];
  if (first === -1) return { now: live, links: out, elsewhere: false };
  let now = links[first].before;
  let left = links[first].before;
  let elsewhere = false;
  for (const link of links.slice(first)) {
    if (!same(left, link.before)) elsewhere = true;
    const before = moved(now, left, link.before);
    const undone = turned.has(link.id) ? !link.undone : link.undone;
    now = undone ? before : change(before, link.did);
    left = link.after;
    out.push({ ...link, before, after: now, undone });
  }
  if (!same(left, live)) elsewhere = true;
  return { now: moved(now, left, live), links: out, elsewhere };
}

// ── Everything else ──

type Key = string | { at: number; named: string };
/** One place that changed. `was` or `is` missing: nothing stood there. `gone` and `came`: what left a list and what joined it. */
export type Difference = { path: Key[] } & ({ was?: unknown; is?: unknown } | { gone: Array<{ at: number; item: unknown }>; came: unknown[]; /** There was no list before, or is none after. */ none?: 'was' | 'is' });

type Plain = Record<string, unknown>;
const isPlain = (v: unknown): v is Plain => !!v && typeof v === 'object' && !Array.isArray(v);
const nameOf = (v: unknown): string => { const { id, name } = isPlain(v) ? v : {} as Plain; return typeof id === 'string' ? id : typeof name === 'string' ? name : ''; };
/** A concentration is one value while it is not the same spell still: another one never takes over parts of it. */
const oneValue = (key: Key | undefined, was: unknown, is: unknown): boolean =>
  key === 'concentration' && !(isPlain(was) && isPlain(is) && was.spell === is.spell && was.startedAt === is.startedAt);

/** What differs between two values; `skip`: places that are looked after elsewhere, as "hp.current". */
export function differences(was: unknown, is: unknown, skip: ReadonlySet<string> = new Set(), path: Key[] = []): Difference[] {
  if (isDeepStrictEqual(was, is) || skip.has(path.filter((k) => typeof k === 'string').join('.'))) return [];
  if (!oneValue(path.at(-1), was, is)) {
    if (isPlain(was) && isPlain(is)) {
      return [...new Set([...Object.keys(was), ...Object.keys(is)])].flatMap((key) => differences(was[key], is[key], skip, [...path, key]));
    }
    if ((was === undefined && Array.isArray(is)) || (is === undefined && Array.isArray(was))) {
      const list = { path, gone: (was as unknown[] | undefined ?? []).map((item, at) => ({ at, item })), came: (is as unknown[] | undefined) ?? [] };
      return [{ ...list, none: was === undefined ? 'was' : 'is' }];
    }
    if (Array.isArray(was) && Array.isArray(is)) {
      if (was.length === is.length && was.every((v, i) => isPlain(v) && isPlain(is[i]) && nameOf(v) === nameOf(is[i]))) {
        return was.flatMap((v, i) => differences(v, is[i], skip, [...path, { at: i, named: nameOf(v) }]));
      }
      const rest = [...is] as unknown[];
      const gone = (was as unknown[]).flatMap((item, at) => { const i = rest.findIndex((r) => isDeepStrictEqual(r, item)); if (i === -1) return [{ at, item }]; rest.splice(i, 1); return []; });
      return [{ path, gone, came: rest }];
    }
  }
  return [{ path, ...(was !== undefined && { was }), ...(is !== undefined && { is }) }];
}

/** Places that count something, where a change goes by its difference. */
const COUNTS = new Set(['used', 'spent', 'remaining', 'left', 'successes', 'failures', 'timesUsed']);
const inList = (list: readonly unknown[], { at, named }: { at: number; named: string }): number => (nameOf(list[at]) === named && at < list.length ? at : named ? list.findIndex((v) => nameOf(v) === named) : -1);

/**
 * `root` (changed in place) with `differences` taken back, or put on `again`. Gives back those that were left alone: another value stands there now.
 * With `whatever` every one is set.
 */
export function turnBack(root: Plain, list: readonly Difference[], again = false, whatever = false): Difference[] {
  const left: Difference[] = [];
  for (const d of again ? list : [...list].reverse()) {
    let at: unknown = root;
    for (const key of d.path.slice(0, -1)) at = typeof key === 'string' ? (isPlain(at) ? at[key] : undefined) : Array.isArray(at) ? at[inList(at, key)] : undefined;
    const last = d.path.at(-1);
    if (typeof last !== 'string' || !isPlain(at)) { left.push(d); continue; }
    const now = at[last];
    if ('gone' in d) {
      const list = Array.isArray(now) ? [...now as unknown[]] : now === undefined ? [] : null;
      if (!list) { left.push(d); continue; }
      const [out, back] = again ? [d.gone.map((g) => g.item), d.came.map((item) => ({ at: list.length, item }))] : [d.came, d.gone];
      let missed = false;
      for (const item of out) { const i = list.findIndex((v) => isDeepStrictEqual(v, item)); if (i === -1) missed = true; else list.splice(i, 1); }
      for (const { at: place, item } of back) if (!list.some((v) => isDeepStrictEqual(v, item))) list.splice(Math.min(place, list.length), 0, item);
      if (list.length === 0 && d.none === (again ? 'is' : 'was')) delete at[last];
      else at[last] = list;
      // What had come and is gone by itself needs no taking out; the caller says so where it matters (a save rolled since).
      if (missed && !again) left.push(d);
      continue;
    }
    const [from, to] = again ? [d.was, d.is] : [d.is, d.was];
    if (!isDeepStrictEqual(now, from) && !whatever) {
      if (COUNTS.has(last) && typeof now === 'number' && typeof from === 'number' && typeof to === 'number') at[last] = Math.max(0, now + to - from);
      else left.push(d);
    } else if (to === undefined) delete at[last];
    else at[last] = to;
  }
  return left;
}
