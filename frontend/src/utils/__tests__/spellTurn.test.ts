// Added for Mistwarden on 2026-12-14.
/** The spells of a turn (SRD 5.1, Casting a Spell: Bonus Action) and the One slot per turn toggle. */
import { afterEach, describe, expect, it } from 'vitest';
import { castsThisTurn, castTurnKey, forgetCasts, noteCast, spellTurnWarning, type TurnCast } from '../spellTurn';

const bonus = (level: number): TurnCast => ({ level, slot: level > 0, cost: 'bonus' });
const action = (level: number): TurnCast => ({ level, slot: level > 0, cost: 'action' });
const reaction = (level: number): TurnCast => ({ level, slot: level > 0, cost: 'reaction' });

describe('spellTurnWarning', () => {
  it('a leveled spell after a bonus-action spell, or the other way round', () => {
    expect(spellTurnWarning([bonus(1)], action(3), false)).toMatch(/^Cast anyway\..*only be a cantrip/);
    expect(spellTurnWarning([action(1)], bonus(1), false)).toMatch(/only be a cantrip/);
  });

  it('a cantrip with the action after a bonus-action spell is fine, and so is a reaction spell', () => {
    expect(spellTurnWarning([bonus(1)], action(0), false)).toBeNull();
    expect(spellTurnWarning([bonus(1)], reaction(1), false)).toBeNull();
    expect(spellTurnWarning([action(0)], bonus(2), false)).toBeNull();
    expect(spellTurnWarning([], action(5), false)).toBeNull();
  });

  it('One slot per turn: a second slot in the turn, whatever the casting time', () => {
    expect(spellTurnWarning([reaction(1)], action(1), true)).toMatch(/^Cast anyway\. One spell slot per turn/);
    expect(spellTurnWarning([reaction(1)], action(1), false)).toBeNull();
    expect(spellTurnWarning([action(0)], action(1), true)).toBeNull();
  });
});

describe('the turn\'s casts', () => {
  afterEach(() => forgetCasts());
  const combat = (currentTokenId: string, round = 1) => ({ active: true, round, currentTokenId, combatants: [{ tokenId: 't1', characterId: 'c1' }, { tokenId: 't2', characterId: null }] }) as never;

  it('counts only on the character\'s own turn in a fight', () => {
    expect(castTurnKey(combat('t1'), 'c1')).toBe('1:t1');
    expect(castTurnKey(combat('t2'), 'c1')).toBeNull();
    expect(castTurnKey({ active: false, round: 0, currentTokenId: null, combatants: [] }, 'c1')).toBeNull();
  });

  it('starts again in the next turn', () => {
    noteCast('c1', '1:t1', bonus(1));
    noteCast('c1', '1:t1', action(0));
    expect(castsThisTurn('c1', '1:t1')).toHaveLength(2);
    expect(castsThisTurn('c1', '2:t1')).toEqual([]);
    noteCast('c1', null, action(1));
    expect(castsThisTurn('c1', '1:t1')).toHaveLength(2);
  });
});
