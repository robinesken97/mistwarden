import { describe, it, expect } from 'vitest';
import type { DiceRolledEvent } from '@/types';
import { isOwnTurn, timelineGroups, turnRuns } from '../rollTimeline';

const roll = (id: string, extra: Partial<DiceRolledEvent> = {}): DiceRolledEvent => ({
  id, userId: 'u', userName: 'U', characterName: null, expression: '1d20', result: 10, purpose: null, timestamp: '2026-12-16T10:00:00Z',
  breakdown: { expression: '1d20', total: 10, formula: '', rolls: [] }, ...extra,
});

describe('timelineGroups', () => {
  it('cuts by round and marks the rolls after a fight, not the ones before it', () => {
    const groups = timelineGroups([roll('a'), roll('b', { round: 1 }), roll('c', { round: 1 }), roll('d', { round: 2 }), roll('e'), roll('f')]);
    expect(groups.map((g) => [g.round, g.afterFight, g.rolls.map((r) => r.id).join('')])).toEqual([[null, false, 'a'], [1, false, 'bc'], [2, false, 'd'], [null, true, 'ef']]);
  });

  it('gives an empty history and a history of rolls with no rounds no heads', () => {
    expect(timelineGroups([])).toEqual([]);
    expect(timelineGroups([roll('a'), roll('b')]).map((g) => [g.round, g.afterFight])).toEqual([[null, false]]);
  });

  it('starts a history in the middle of a round with that round', () => {
    expect(timelineGroups([roll('x', { round: 4, turnId: 't', turnName: 'Brann' })]).map((g) => g.round)).toEqual([4]);
  });
});

describe('keys', () => {
  const rolls = [roll('a'), roll('b', { round: 1, turnId: 't1' }), roll('c', { round: 2, turnId: 't1' }), roll('d'), roll('e', { round: 1, turnId: 't1' })];
  it('name a section by its round, not its place, so the oldest rolls dropping off keeps the others', () => {
    expect(timelineGroups(rolls).map((g) => g.key)).toEqual(['before', 'r1', 'r2', 'after-r2', 'r1-e']);
    expect(timelineGroups(rolls.slice(1)).map((g) => g.key).slice(0, 2)).toEqual(['r1', 'r2']);
  });
  it('name a turn by its creature', () => {
    const [group] = timelineGroups([roll('a', { round: 1, turnId: 't1' }), roll('b', { round: 1 }), roll('c', { round: 1, turnId: 't1' })]);
    expect(turnRuns(group).map((run) => run.key)).toEqual(['t1', 'free', 't1-c']);
  });
});

describe('turnRuns', () => {
  it('opens a run for each change of turn, and none for a roll with no turn', () => {
    const [group] = timelineGroups([
      roll('a', { round: 1, turnId: 't1', turnName: 'Brann' }), roll('b', { round: 1, turnId: 't1', turnName: 'Brann' }),
      roll('c', { round: 1, turnId: 't2', turnName: 'Unknown creature', turnRealName: 'Veiled Assassin' }), roll('d', { round: 1 }),
    ]);
    expect(turnRuns(group).map((run) => [run.turn?.name ?? null, run.turn?.realName ?? null, run.rolls.length])).toEqual([['Brann', null, 2], ['Unknown creature', 'Veiled Assassin', 1], [null, null, 1]]);
  });

  it('knows an entry of the creature whose turn it is', () => {
    expect(isOwnTurn(roll('a', { tokenId: 't1', turnId: 't1' }))).toBe(true);
    expect(isOwnTurn(roll('b', { tokenId: 't2', turnId: 't1' }))).toBe(false);
    expect(isOwnTurn(roll('c', { turnId: 't1' }))).toBe(false);
  });
});
