// Added for Mistwarden on 2027-01-02.
import { change, differences, replay, savesOwed, turnBack, type HpChange, type Link, type Pools } from '../takeBack';

const at = (current: number, temp = 0, form: number | null = null): Pools => ({ current, temp, form, max: 30, wards: null, saves: null });
/** The chain of these changes made one after the other. */
function chain(start: Pools, ...did: HpChange[]): Link[] {
  let now = start;
  return did.map((d, i) => { const before = now; now = change(before, d); return { id: i + 1, undone: false, before, after: now, did: d }; });
}
const hit = (n: number) => ({ amount: -n, max: 30 });
const heal = (n: number) => ({ amount: n, max: 30 });

describe('hit points taken back', () => {
  it('two hits in both orders, the second past 0', () => {
    const links = chain(at(10), hit(8), hit(8));
    const first = replay(links, new Set([1]), at(0));
    expect(first).toMatchObject({ now: at(2), elsewhere: false });
    expect(replay(first.links, new Set([2]), first.now).now).toEqual(at(10));
    const second = replay(links, new Set([2]), at(0));
    expect(second.now).toEqual(at(2));
    expect(replay([links[0], ...second.links], new Set([1]), second.now).now).toEqual(at(10));
  });

  it('a heal held by the maximum gives no more than it did', () => {
    const links = chain(at(30), hit(8), heal(10));
    expect(links[1].after).toEqual(at(30));
    expect(replay(links, new Set([1]), at(30)).now).toEqual(at(30));
    expect(replay(links, new Set([2]), at(30)).now).toEqual(at(22));
  });

  it('temporary hit points and a form take their share again', () => {
    const links = chain(at(20, 5, 6), hit(8), hit(8));
    expect(links[1].after).toEqual(at(15, 0, null));
    expect(replay(links, new Set([1]), at(15)).now).toEqual(at(20, 0, 3));
    expect(replay(links, new Set([2]), at(15)).now).toEqual(at(20, 0, 3));
  });

  it('a trait that left it at 1 does so again, and only where the hit would fell it', () => {
    const links = chain(at(5), hit(3), { ...hit(6), floor: 1 });
    expect(replay(links, new Set([1]), at(1)).now).toEqual(at(1));
  });

  it('put on again it is as before', () => {
    const links = chain(at(10), hit(8), hit(8));
    const back = replay(links, new Set([1]), at(0));
    expect(replay(back.links, new Set([1]), back.now)).toMatchObject({ now: at(0), links });
  });

  it('says where something else changed them, and keeps that change', () => {
    const links = chain(at(20), hit(8));
    expect(replay(links, new Set([1]), at(15))).toMatchObject({ now: at(23), elsewhere: true });
  });
});

describe('what damage meets before the hit points', () => {
  const ward = (left: number, more: object = {}) => ({ id: 'w', left, max: left, ...more });
  const warded = (left: number, more?: object): Pools => ({ ...at(15), wards: [ward(left, more)] });

  it.each([[1, 2], [2, 1]])('a ward two hits used up, %i first', (first, second) => {
    const links = chain(warded(10), hit(8), hit(8));
    expect(links[1].after).toMatchObject({ current: 9, wards: [] });
    const one = replay(links, new Set([first]), links[1].after!);
    expect(one.now).toMatchObject({ current: 15, wards: [{ left: 2 }] });
    const rest = [...links.slice(0, 2 - one.links.length), ...one.links];
    expect(replay(rest, new Set([second]), one.now).now).toMatchObject({ current: 15, wards: [{ left: 10 }] });
  });

  it('a ward its caster never put on: what it took goes through', () => {
    const on: HpChange = { effect: 'w', ward: ward(10) };
    const up = change(at(15), on);
    const struck: Link = { id: 2, undone: false, before: up, after: change(up, hit(8)), did: hit(8) };
    const { now } = replay([{ id: 1, undone: false, before: null, after: null, did: on }, struck], new Set([1]), struck.after!);
    expect(now).toMatchObject({ current: 7, wards: [] });
  });

  it('a ward that stays is there with none left, and one that ended by itself does not come back', () => {
    const links = chain(warded(5, { stays: true }), hit(8));
    expect(links[0].after!.wards).toEqual([ward(0, { max: 5, stays: true })]);
    const some = chain(warded(10), hit(4));
    expect(replay(some, new Set([1]), { ...at(15), wards: [] })).toMatchObject({ now: { current: 15, wards: [] }, elsewhere: false });
  });

  it('death saves count again as if the first hit had not felled it', () => {
    const start = { ...at(10), saves: { successes: 0, failures: 0 } };
    const links = chain(start, hit(12), hit(11), { ...hit(3), critical: true });
    expect(links[2].after).toMatchObject({ current: 0, saves: { failures: 3 } });
    expect(replay(links, new Set([1]), links[2].after!).now).toMatchObject({ current: 0, saves: { failures: 2 } });
  });

  it('the darts after the one that brings it to 0 are one blow with it: no failed save, but for another event\'s', () => {
    const of = (links: Link[], ...events: string[]) => links.map((l, i) => ({ ...l, eventId: events[i] }));
    const start = { ...at(7), saves: { successes: 0, failures: 0 } };
    const links = of(chain(start, heal(8), hit(4), hit(4), hit(4), hit(1)), 'heal', 'darts', 'darts', 'darts', 'other');
    const { now, links: played } = replay(links, new Set([1]), links[4].after!);
    expect(now).toMatchObject({ current: 0, saves: { failures: 1 } });
    expect(played.map((l) => l.after!.saves!.failures)).toEqual([0, 0, 0, 0, 1]);
    // Darts at one who lies there already count each.
    const down = of(chain({ ...start, current: 2 }, heal(8), hit(2), hit(4), hit(4)), 'heal', 'hit', 'darts', 'darts');
    expect(replay(down, new Set([1]), down[3].after!).now).toMatchObject({ current: 0, saves: { failures: 2 } });
  });

  it('temporary hit points given since: the higher, and nothing to ask', () => {
    const links = chain(at(20, 5), hit(7));
    expect(replay(links, new Set([1]), at(18, 8))).toMatchObject({ now: { current: 20, temp: 8 }, elsewhere: false });
    expect(replay(links, new Set([1]), at(18, 3))).toMatchObject({ now: { current: 20, temp: 5 }, elsewhere: false });
  });
});

describe('any hits, healing and effects with undos in any order', () => {
  /** A generator of its own, so that a failure names the seed that makes it again. */
  const dice = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };

  it('end as if what stands taken back had never been', () => {
    for (let seed = 1; seed <= 4000; seed++) {
      const roll = dice(seed);
      const upTo = (n: number) => Math.floor(roll() * n);
      const start: Pools = { current: 1 + upTo(30), temp: upTo(6), form: upTo(4) === 0 ? 1 + upTo(15) : null, max: 30, wards: [], saves: { successes: 0, failures: 0 } };
      let live = start;
      let links: Link[] = [];
      for (let step = 0; step < 14; step++) {
        if (links.length > 0 && upTo(3) === 0) {
          // One event's changes go together, as an Aid heals and raises the maximum.
          const turned = new Set(links.filter(() => upTo(links.length) === 0).map((l) => l.id));
          const done = replay(links, turned, live);
          // A later hit ended the form: told, and nothing changes.
          if (done.told) { expect({ seed, step, told: done.told }).toEqual({ seed, step, told: 'shape' }); continue; }
          if (turned.size > 0) expect({ seed, step, elsewhere: done.elsewhere }).toEqual({ seed, step, elsewhere: false });
          links = [...links.slice(0, links.length - done.links.length), ...done.links];
          live = done.now;
          const there = new Set<string>();
          const never = links.reduce((p, { undone, did }) => {
            if (undone || ('effect' in did && did.gone && !there.has(did.effect))) return p;
            if ('effect' in did) { if (did.gone) there.delete(did.effect); else there.add(did.effect); }
            return change(p, did);
          }, start);
          expect({ seed, step, ...live }).toEqual({ seed, step, ...never });
          continue;
        }
        const kind = upTo(7);
        const raised = live.max! > 30 ? links.find((l) => 'effect' in l.did && l.did.max && !l.did.gone && !l.undone && !links.some((g) => 'effect' in g.did && g.did.gone && !g.undone && g.did.effect === (l.did as { effect: string }).effect)) : undefined;
        const did: HpChange = kind < 3 ? { amount: -1 - upTo(14), max: 30, ...(upTo(4) === 0 && { critical: true as const }), ...(seed % 2 === 0 && { instantDeath: true as const }) }
          : kind === 3 ? { amount: 1 + upTo(14), max: 30, formMax: 15 }
            : kind === 4 ? { grant: 1 + upTo(10) }
              : kind === 6 ? (raised ? { ...raised.did as Extract<HpChange, { effect: string }>, gone: true } : { amount: -1, max: 30 })
                : upTo(2) === 0 ? { effect: `e${step}`, max: 5 } : { effect: `e${step}`, ward: { id: `e${step}`, since: step, left: 12, max: 12, ...(upTo(2) === 0 && { stays: true as const }) } };
        const after = change(live, did);
        links.push({ id: step, undone: false, did, ...('effect' in did && !did.max ? { before: null, after: null } : { before: live, after }) });
        live = after;
      }
    }
  });
});

/**
 * What leaves no trace in the numbers cannot be counted, and is not asked of it here: that a rest would have taken temporary hit points a hit had used up
 * already, a maximum that went down and up again between two changes, and how much more a rest or a potion would have given than there was room for:
 * after one that filled the hit points up, no heal is taken back here.
 */
describe('hits and heals taken back with rests, potions and other maximums between them', () => {
  it.each([
    ['an Aid that ended', { ...at(22), max: 35 }, 13, at(30), 22],
    ['exhaustion', at(12), 18, { ...at(15), max: 15 }, 12],
  ])('a heal, and the maximum falls by %s: that is no damage', (_, start, healed, found, right) => {
    const links = chain(start, { amount: healed });
    expect(replay(links, new Set([1]), found).now).toEqual({ ...found, current: right });
  });

  it('end as if they had never been', () => {
    for (let seed = 1; seed <= 4000; seed++) {
      let n = seed;
      const upTo = (most: number) => { n = (n * 1664525 + 1013904223) >>> 0; return Math.floor((n / 2 ** 32) * most); };
      const start = at(10 + upTo(21), upTo(6));
      let live = start;
      let links: Link[] = [];
      /** All that happened, in order: a change of the chain by its id, or what came from outside. */
      const all: Array<number | ((p: Pools) => Pools)> = [];
      /** One thing from outside between two changes: of a second nothing would be seen but the sum. */
      let outsideLast = false;
      let [gained, full] = [false, false];
      for (let step = 0; step < 14; step++) {
        const kind = upTo(9);
        const standing = links.filter((l) => !l.undone && 'amount' in l.did && (l.did.amount < 0 || !full));
        if (kind === 0 && standing.length > 0) {
          const done = replay(links, new Set([standing[upTo(standing.length)].id]), live);
          links = [...links.slice(0, links.length - done.links.length), ...done.links];
          live = done.now;
          const never = all.reduce<Pools>((p, one) => { if (typeof one === 'function') return one(p); const link = links.find((l) => l.id === one)!; return link.undone ? p : change(p, link.did); }, start);
          expect({ seed, step, ...live }).toEqual({ seed, step, ...never });
          full ||= gained && live.current === live.max;
          if (outsideLast) break;
        } else if (kind < 4) {
          if (outsideLast) continue;
          outsideLast = true;
          const [gain, most] = [1 + upTo(12), [15, 25, 30, 35][upTo(4)]];
          const outside = kind === 1 ? (p: Pools): Pools => ({ ...p, current: p.max! })
            : kind === 2 ? (p: Pools): Pools => ({ ...p, current: Math.min(p.max!, p.current + gain) })
              : (p: Pools): Pools => ({ ...p, max: most, current: Math.min(p.current, most) });
          all.push(outside);
          live = outside(live);
          gained ||= kind < 3;
          full ||= kind < 3 && live.current === live.max;
        } else {
          const did: HpChange = kind < 7 ? { amount: -1 - upTo(12) } : kind === 7 ? { amount: 1 + upTo(12) } : { grant: 1 + upTo(8) };
          const after = change(live, did);
          links.push({ id: step, undone: false, did, before: live, after });
          all.push(step);
          outsideLast = false;
          live = after;
        }
      }
    }
  });
});

describe('other values taken back', () => {
  const turned = (was: object, is: object, now: object, again = false, whatever = false) => {
    const root = JSON.parse(JSON.stringify(now)) as Record<string, unknown>;
    const left = turnBack(root, differences(was, is), again, whatever);
    return { root, left };
  };

  it('only where it still is as the event left it', () => {
    expect(turned({ a: 1, b: { c: 1 } }, { a: 2, b: { c: 2 } }, { a: 2, b: { c: 5 }, d: 1 })).toMatchObject({ root: { a: 1, b: { c: 5 }, d: 1 }, left: [{ path: ['b', 'c'], was: 1, is: 2 }] });
    expect(turned({ b: 1 }, { b: 2 }, { b: 5 }, false, true).root).toEqual({ b: 1 });
  });

  it('a counter by its share, never below 0', () => {
    expect(turned({ used: 1 }, { used: 2 }, { used: 3 }).root).toEqual({ used: 2 });
    expect(turned({ used: 1 }, { used: 2 }, { used: 0 }).root).toEqual({ used: 0 });
  });

  it('a list by what came and went, and a list that was not there', () => {
    const [a, b] = [{ dc: 10 }, { dc: 12 }];
    expect(turned({}, { saves: [a] }, { saves: [a, b] }).root).toEqual({ saves: [b] });
    expect(turned({}, { saves: [a] }, { saves: [a] }).root).toEqual({});
    expect(turned({ saves: [a, b] }, { saves: [b] }, { saves: [b] }).root).toEqual({ saves: [a, b] });
    expect(turned({ saves: [a] }, { saves: [a, b] }, { saves: [a] }).left).toHaveLength(1);
  });

  it('one of two equal entries, as often as it goes and comes', () => {
    const d = { die: 6, from: 'Vela' };
    const list = differences({ dice: [d, d] }, { dice: [d] });
    const root = { dice: [d] };
    const sizes = [false, true, false].map((again) => { turnBack(root, list, again); return root.dice.length; });
    expect(sizes).toEqual([2, 1, 2]);
    // Put back by hand since: not a third one.
    turnBack(root, list);
    expect(root.dice).toHaveLength(2);
  });

  it('a feature by its name, wherever it stands now', () => {
    const f = (name: string, used: number) => ({ name, uses: { used } });
    expect(turned({ l: [f('A', 0), f('B', 0)] }, { l: [f('A', 0), f('B', 1)] }, { l: [f('B', 1), f('A', 1)] }).root).toEqual({ l: [f('B', 0), f('A', 1)] });
  });

  it('a concentration as one value', () => {
    const c = (spell: string) => ({ concentration: { spell, startedAt: '1' } });
    expect(turned(c('Bless'), { concentration: null }, { concentration: null }).root).toEqual(c('Bless'));
    expect(turned(c('Bless'), { concentration: null }, c('Haste'))).toMatchObject({ root: c('Haste'), left: [{ path: ['concentration'] }] });
  });

  it('put on again', () => {
    expect(turned({ a: 1 }, { a: 2 }, { a: 1 }, true).root).toEqual({ a: 2 });
  });
});

describe('a concentration', () => {
  const bless = (more: object = {}) => ({ spell: 'Bless', startedAt: '2027-01-01T10:00:00.000Z', ...more });

  it('of the same cast is the same one, whatever saves it owes; of another it is left alone', () => {
    const ended = differences({ concentration: bless() }, { concentration: null });
    const same = { concentration: bless({ pendingSaves: [{ dc: 10, damage: 4 }] }) };
    expect(turnBack(same, ended, true)).toEqual([]);
    expect(same.concentration).toBeNull();
    const other = { concentration: bless({ startedAt: '2027-01-01T11:00:00.000Z' }) };
    expect(turnBack(other, ended)).toHaveLength(1);
    expect(turnBack(other, ended, true)).toHaveLength(1);
    const none: { concentration?: unknown } = {};
    expect(turnBack(none, ended)).toEqual([]);
    expect(none.concentration).toEqual(bless());
  });

  it('of a creature that kept nothing else goes and comes with its state', () => {
    const list = differences({ creatureState: { concentration: bless() } }, {});
    expect(list).toEqual([{ path: ['creatureState', 'concentration'], was: bless() }]);
    const token: { creatureState?: unknown } = {};
    expect(turnBack(token, list)).toEqual([]);
    expect(token).toEqual({ creatureState: { concentration: bless() } });
    turnBack(token, list, true);
    expect(token).toEqual({});
  });

  it('a save taken off to be answered is not looked for among those of other hits', () => {
    const [link] = chain(at(20), hit(8));
    const taken: Link = { ...link, taken: { at: '', dc: 10, damage: 8 } };
    const owed = [{ dc: 10, damage: 8 }];
    expect(savesOwed(owed, [link], [{ ...link, undone: true }])).toEqual([]);
    expect(savesOwed(owed, [taken], [{ ...taken, undone: true }])).toEqual(owed);
  });
});
