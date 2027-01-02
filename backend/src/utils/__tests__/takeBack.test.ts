// Added for Mistwarden on 2027-01-02.
import { change, differences, replay, turnBack, type HpLink, type Pools } from '../takeBack';

const at = (current: number, temp = 0, form: number | null = null): Pools => ({ current, temp, form });
/** The chain of these changes made one after the other. */
function chain(start: Pools, ...did: HpLink['did'][]): Array<HpLink & { id: number; undone: boolean }> {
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
