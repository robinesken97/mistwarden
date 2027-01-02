// Added for Mistwarden on 2027-01-02.
import { fightTurned, orderChanged, wordsOf } from '../tableUndo';
import type { CombatantEntry, CombatState } from '../../websocket/initiativeState';

const one = (tokenId: string, initiative: number | null = 10): CombatantEntry => ({ tokenId, mapId: 'm', name: tokenId, imageUrl: '', initiative, hp: null, type: 'npc', disposition: null, characterId: null });
const order = (ids: Array<string | CombatantEntry>, more: Partial<CombatState> = {}): CombatState => ({ active: true, round: 1, currentTokenId: 'a', turnId: 't1', combatants: ids.map((c) => (typeof c === 'string' ? one(c) : c)), ...more });
const idsOf = (s: CombatState | null) => s?.combatants.map((c) => c.tokenId);

describe('the order with a change turned', () => {
  it('puts one taken out back before who stood after it, beside what came since', () => {
    const change = { was: order(['a', 'b', 'c']), is: order(['a', 'c']), ids: ['b'] };
    expect(idsOf(fightTurned(order(['a', 'c', 'new']), change, false))).toEqual(['a', 'b', 'c', 'new']);
    expect(idsOf(fightTurned(order(['a', 'b', 'c', 'new']), change, true))).toEqual(['a', 'c', 'new']);
    expect(fightTurned(order(['a', 'b', 'c']), change, false)).toBeNull();
  });
  it('gives it its turn back unless another has begun since', () => {
    const change = { was: order(['a', 'b']), is: order(['b'], { currentTokenId: 'b', turnId: 't2' }), ids: ['a'] };
    expect(fightTurned(order(['b'], { currentTokenId: 'b', turnId: 't2' }), change, false)).toMatchObject({ currentTokenId: 'a', turnId: 't1' });
    expect(fightTurned(order(['b', 'c'], { currentTokenId: 'c', turnId: 't3' }), change, false)).toMatchObject({ currentTokenId: 'c', turnId: 't3' });
  });
  it('sets an initiative back, and leaves one that was set since', () => {
    const change = { was: order([one('a', 5), 'b']), is: order(['b', one('a', 8)]), ids: ['a'] };
    expect(fightTurned(order(['b', one('a', 8)]), change, false)?.combatants.map((c) => [c.tokenId, c.initiative])).toEqual([['a', 5], ['b', 10]]);
    expect(fightTurned(order(['b', one('a', 9)]), change, false)).toBeNull();
  });
  it('sets the order back around one who joined since, not over an order changed since', () => {
    const change = { was: order(['a', 'b', 'c']), is: order(['c', 'a', 'b']) };
    expect(idsOf(fightTurned(order(['c', 'new', 'a', 'b']), change, false))).toEqual(['a', 'new', 'b', 'c']);
    expect(fightTurned(order(['b', 'a', 'c']), change, false)).toBeNull();
  });
  it('of a whole order only the sequence: who joined, left or rolled in the same moment stays so', () => {
    const change = { was: order(['a', 'b', 'gone']), is: order(['b', one('a', 17), 'new']) };
    expect(fightTurned(order(['b', one('a', 17), 'new']), change, false)?.combatants.map((c) => [c.tokenId, c.initiative])).toEqual([['a', 17], ['b', 10], ['new', 10]]);
    expect(orderChanged(order(['a', 'b']), order([one('a', 3), 'new', 'b']))).toBe(false);
  });
  it('a turn spent is no change of the order', () => {
    expect(orderChanged(order(['a', 'b']), order(['a', 'b'], { currentTokenId: 'b' }))).toBe(false);
    expect(orderChanged(order(['a', 'b']), order(['b', 'a']))).toBe(true);
  });
});

describe('the words of a step', () => {
  const goblin = { rowId: 'g', name: 'Goblin' };
  const token = (key: string, was: unknown, is: unknown) => [{ table: 'token' as const, rowId: 'g', mapId: 'm', differences: [{ path: key.split('.'), was, is }] }];
  it.each([
    [token('position', { x: 1 }, { x: 2 }), 'Goblin moved', 'Goblin is back where it was.'],
    [token('visible', true, false), 'Goblin hidden', 'Goblin is shown again.'],
    [token('hp.current', 12, 7), 'Goblin: 12 to 7 hit points', 'Goblin is back at 12 hit points.'],
    [[{ table: 'token' as const, rowId: 'g', mapId: 'm', was: { id: 'g' }, is: null }], 'Goblin deleted', 'Goblin is back on the map.'],
    [[{ table: 'token' as const, rowId: 'g', mapId: 'm', differences: [{ path: ['conditions'], gone: [], came: ['poisoned'] }] }], 'Goblin: Poisoned added', 'Goblin has the conditions it had before.'],
    [[{ table: 'effect' as const, rowId: 'e', was: null, is: { effect: { name: 'Bless' } } }], 'Goblin: Bless added', 'Bless on Goblin is ended again.'],
    [[{ table: 'sheet' as const, rowId: 'g', differences: [{ path: ['experiencePoints'], was: 0, is: 300 }] }], 'Goblin: 0 to 300 XP', 'Goblin is back at 0 XP.'],
  ])('%#', (changes, label, back) => {
    expect(wordsOf(goblin, changes)).toMatchObject({ label, back });
  });
  it('names nobody where the name is not told', () => {
    expect(wordsOf({ rowId: 'g', name: '' }, [{ table: 'effect', rowId: 'e', was: null, is: { effect: { name: 'Bless' } } }])).toEqual({ sign: { kind: 'effect', name: 'Bless' }, label: 'Bless added', back: 'Bless is ended again.', again: 'Bless is there again.' });
  });
  it('says how far, for several moved together too, and on how many', () => {
    const moved = token('position', { x: 1 }, { x: 2 });
    expect(wordsOf({ ...goblin, feet: 30 }, moved)).toMatchObject({ label: 'Goblin moved 30 feet', sign: { kind: 'move' } });
    expect(wordsOf({ ...goblin, feet: 30, count: 3 }, moved).label).toBe('3 tokens moved 30 feet');
    const bless = { table: 'effect' as const, rowId: 'e', was: { effect: { name: 'Bless' } }, is: null };
    expect(wordsOf({ rowId: '', name: '', count: 3 }, [bless])).toMatchObject({ label: 'Bless ended: 3 targets', back: 'Bless on 3 targets is there again.' });
    expect(wordsOf({ rowId: '', name: '', count: 3 }, [{ ...bless, was: null, is: bless.was }]).label).toBe('Bless: 3 targets');
  });
  it('says the initiative it had and has', () => {
    expect(wordsOf({ rowId: 'a', name: 'Ogre' }, [], { was: order([one('a', 8)]), is: order([one('a', 14)]), ids: ['a'] }).label).toBe('Ogre: initiative 8 to 14');
    expect(wordsOf({ rowId: 'a', name: 'Ogre' }, [], { was: order([one('a', null)]), is: order([one('a', 14)]), ids: ['a'] }).label).toBe('Ogre: initiative 14');
  });
  it('says no hit points where its author is told others than are stored', () => {
    expect(JSON.stringify(wordsOf({ ...goblin, hpUnsaid: true }, token('hp.current', 918, 818)))).not.toMatch(/\d/);
  });
});
