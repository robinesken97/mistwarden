// Added for Mistwarden on 2027-01-02.
import { chaseForArchive, feetLeft, freeSprintsOf, freshTurn, hazardOf, importedChase, inOrder, isOver, movedBy, nextAfter, sprintsOwed, type Chase, type ChaseParticipant } from '../chase';

const who = (id: string, side: 'flees' | 'follows', more: Partial<ChaseParticipant> = {}): ChaseParticipant => ({
  id, side, tokenId: `token-${id}`, characterId: null, name: id, state: 'in', initiative: null, speeds: {}, speed: { kind: 'walk', feet: 30 }, freeSprints: 3, sprints: 0, turn: freshTurn(), exhaustion: 0, ...more,
});
const limited = { chaseSprintLimit: true };

it('a move takes one that flees from every hunter, and a hunter to everyone it hunts but past nobody', () => {
  const distances = [{ flees: 'a', follows: 'x', feet: 50 }, { flees: 'b', follows: 'x', feet: 20 }, { flees: 'a', follows: 'y', feet: 90 }];
  expect(movedBy(distances, who('a', 'flees'), 30).map((d) => d.feet)).toEqual([80, 20, 120]);
  expect(movedBy(distances, who('x', 'follows'), 30).map((d) => d.feet)).toEqual([20, 0, 90]);
});

it('a turn has the speed, once more for each sprint, less what was lost and gone', () => {
  expect(feetLeft(who('a', 'flees', { turn: { moved: 10, sprints: 1, lost: 15 } }))).toBe(35);
  expect(feetLeft(who('a', 'flees', { turn: { moved: 30, sprints: 0, lost: 15 } }))).toBe(0);
  expect(feetLeft(who('a', 'flees', { speed: { kind: 'walk', feet: null } }))).toBeNull();
});

it('three sprints and the Constitution modifier are free, one at least; only this turn\'s beyond them ask for a check', () => {
  expect([3, 0, -1, -4].map(freeSprintsOf)).toEqual([6, 3, 2, 1]);
  const turn = (sprints: number) => ({ ...freshTurn(), sprints });
  expect(sprintsOwed(who('a', 'flees', { sprints: 3, turn: turn(1) }), limited)).toBe(0);
  expect(sprintsOwed(who('a', 'flees', { sprints: 4, turn: turn(2) }), limited)).toBe(1);
  expect(sprintsOwed(who('a', 'flees', { sprints: 9, turn: turn(2) }), limited)).toBe(2);
  expect(sprintsOwed(who('a', 'flees', { sprints: 9, turn: turn(2) }), { chaseSprintLimit: false })).toBe(0);
});

it('the turn goes round those still in it, and a chase without one of the sides is over', () => {
  const list = [who('a', 'flees'), who('b', 'flees', { state: 'escaped' }), who('x', 'follows')];
  expect([nextAfter(list, null), nextAfter(list, 'a'), nextAfter(list, 'x')].map(({ next, wraps }) => [next?.id, wraps])).toEqual([['a', false], ['x', false], ['a', true]]);
  expect(isOver({ participants: list })).toBe(false);
  expect(isOver({ participants: list.map((p) => (p.id === 'a' ? { ...p, state: 'caught' as const } : p)) })).toBe(true);
  expect(inOrder([who('a', 'flees'), who('b', 'flees', { initiative: 4 }), who('c', 'flees', { initiative: 11 }), who('d', 'flees', { initiative: 4 })]).map((p) => p.id)).toEqual(['c', 'b', 'd', 'a']);
});

it('a table\'s result is what its last row puts in the way, with the damage and effects of all', () => {
  const check = { kind: 'save' as const, ability: 'dex' as const, dc: 12 };
  expect(hazardOf([{ result: 'Roll again.' }, { result: 'A cart.', given: { hindrance: { check, feet: 10 } } }], [{ amount: 3, type: null }])).toEqual({
    text: 'Roll again. A cart.', check: { kind: 'save', ability: 'dex' }, dc: 12, cost: { feet: 10, damage: [{ amount: 3, type: null }] },
  });
  expect(hazardOf([{ result: 'Nothing.' }])).toEqual({ text: 'Nothing.' });
});

it('an archive has no account, sheet or open step, and a broken one is not read', () => {
  const chase: Chase = {
    id: 'c', round: 3, turnId: 't', currentId: 'x', tableId: 'old', note: 'To the bridge', steps: [{ id: 's', kind: 'complication', for: 'x' }],
    participants: [who('a', 'flees', { characterId: 'sheet', knownTo: ['user'], sight: 'unseen' }), who('x', 'follows')], distances: [{ flees: 'a', follows: 'x', feet: 40 }, { flees: 'x', follows: 'a', feet: 1 }],
  };
  const text = JSON.parse(JSON.stringify(chaseForArchive(chase))) as unknown;
  expect(JSON.stringify(text)).not.toMatch(/sheet|user|complication/);
  let n = 0;
  const back = importedChase(text, () => `new-${++n}`, (id) => (id === 'token-a' ? 'token-new' : undefined), () => undefined)!;
  expect(back).toMatchObject({ round: 3, currentId: 'new-2', tableId: null, note: 'To the bridge', steps: [], distances: [{ flees: 'new-1', follows: 'new-2', feet: 40 }] });
  expect(back.participants).toMatchObject([{ name: 'a', tokenId: 'token-new', sight: 'unseen', speed: { feet: 30, byHand: true } }, { name: 'x', tokenId: null }]);
  for (const bad of [undefined, null, {}, { round: 0, participants: [], distances: [] }]) expect(importedChase(bad, () => 'id', () => undefined, () => undefined)).toBeNull();
});
