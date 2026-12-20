// Added for Mistwarden on 2026-12-19.
/**
 * Whether a push a combat event granted is over (rules/effects/combatEvent.ts casterTurnBegan): it holds until its
 * caster's own next turn begins. Where the event kept how many turns its caster had begun and the server counts them
 * (initiativeState.ts turnsBegun), that count decides, whatever the GM does to the order meanwhile.
 */

import { casterTurnBegan, type FightOrder } from '../effects/combatEvent';

const order = (...ids: string[]) => ids.map((tokenId) => ({ tokenId }));
const fight = (over: Partial<FightOrder> & { turnsBegun?: Record<string, number> }): FightOrder & { turnsBegun?: Record<string, number> } => ({
  round: 1, currentTokenId: 'orc', combatants: order('orc', 'goblin', 'ilse'), ...over,
});

describe('casterTurnBegan with the turns the caster has begun', () => {
  it('holds for a caster the GM sorts ahead of the current creature before its turn came', () => {
    // Made on the orc's turn of round 1; Ilse (last) has begun no turn yet. The GM then sorts her ahead of the goblin, whose turn it is.
    const event = { round: 1, turnTokenId: 'orc', casterTurnsBegun: 0 };
    const sorted = fight({ currentTokenId: 'goblin', combatants: order('orc', 'ilse', 'goblin'), turnsBegun: { orc: 1, goblin: 1 } });
    expect(casterTurnBegan(event, 'ilse', sorted)).toBe(false);
    // Her turn begins: it is over.
    expect(casterTurnBegan(event, 'ilse', { ...sorted, currentTokenId: 'ilse', turnsBegun: { orc: 1, goblin: 1, ilse: 1 } })).toBe(true);
  });

  it('holds past the round where the creature whose turn it was has left the order, until the caster\'s turn', () => {
    // Made on the goblin's turn of round 1, after Ilse's own; the goblin then leaves the order.
    const event = { round: 1, turnTokenId: 'goblin', casterTurnsBegun: 1 };
    const without = fight({ round: 2, currentTokenId: 'orc', combatants: order('orc', 'ilse'), turnsBegun: { orc: 2, goblin: 1, ilse: 1 } });
    expect(casterTurnBegan(event, 'ilse', without)).toBe(false);
    expect(casterTurnBegan(event, 'ilse', { ...without, currentTokenId: 'ilse', turnsBegun: { orc: 2, goblin: 1, ilse: 2 } })).toBe(true);
  });

  it('is over once the caster begins its next turn, made on its own turn', () => {
    const event = { round: 1, turnTokenId: 'ilse', casterTurnsBegun: 1 };
    expect(casterTurnBegan(event, 'ilse', fight({ round: 2, currentTokenId: 'goblin', turnsBegun: { orc: 2, goblin: 2, ilse: 1 } }))).toBe(false);
    expect(casterTurnBegan(event, 'ilse', fight({ round: 2, currentTokenId: 'ilse', turnsBegun: { orc: 2, goblin: 2, ilse: 2 } }))).toBe(true);
  });

  it('reads the order as before where the event kept no count (an older event) or the copy has none (a viewer\'s)', () => {
    const event = { round: 1, turnTokenId: 'orc' };
    // Ilse sorted ahead of the current goblin: the order alone says her turn has passed.
    expect(casterTurnBegan(event, 'ilse', fight({ currentTokenId: 'goblin', combatants: order('orc', 'ilse', 'goblin'), turnsBegun: { orc: 1 } }))).toBe(true);
    expect(casterTurnBegan({ ...event, casterTurnsBegun: 0 }, 'ilse', fight({ currentTokenId: 'goblin', combatants: order('orc', 'ilse', 'goblin') }))).toBe(true);
  });

  it('holds for the event\'s own round where the caster has left the order, counted or not', () => {
    const event = { round: 1, turnTokenId: 'orc', casterTurnsBegun: 0 };
    const gone = fight({ currentTokenId: 'goblin', combatants: order('orc', 'goblin'), turnsBegun: { orc: 1, goblin: 1 } });
    expect(casterTurnBegan(event, 'ilse', gone)).toBe(false);
    expect(casterTurnBegan(event, 'ilse', { ...gone, round: 2 })).toBe(true);
  });
});
