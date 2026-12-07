// Added for Mistwarden on 2026-12-07.
import { describe, expect, it } from 'vitest';
import { inspirationRerollFields, inspirationRerollPick } from '../inspiration';

const roll = (id: string | undefined, userId: string, characterName: string | null, sides = 20) => ({ id, userId, characterName, breakdown: { rolls: [{ type: 'dice', sides }] } });
const chars = [{ id: 'c1', name: 'Mira' }, { id: 'c2', name: 'Tobin' }];

describe('inspirationRerollPick', () => {
  it('offers the newest own roll for a matching character', () => {
    const rolls = [roll('r3', 'other', 'Mira'), roll('r2', 'me', ' Mira '), roll('r1', 'me', 'Tobin')];
    expect(inspirationRerollPick(rolls, 'me', chars)).toEqual({ roll: rolls[1], character: chars[0] });
  });

  it('offers nothing for an older roll, an unstored roll, no name or no unambiguous match', () => {
    expect(inspirationRerollPick([roll('r2', 'me', null), roll('r1', 'me', 'Mira')], 'me', chars)).toBeNull();
    expect(inspirationRerollPick([roll(undefined, 'me', 'Mira')], 'me', chars)).toBeNull();
    expect(inspirationRerollPick([roll('r1', 'me', 'Goblin')], 'me', chars)).toBeNull();
    expect(inspirationRerollPick([roll('r1', 'me', 'Mira')], 'me', [...chars, { id: 'c3', name: 'Mira' }])).toBeNull();
    expect(inspirationRerollPick([roll('r1', 'other', 'Mira')], 'me', chars)).toBeNull();
  });

  it('offers nothing for a roll without a d20, such as damage', () => {
    expect(inspirationRerollPick([roll('r1', 'me', 'Mira', 8)], 'me', chars)).toBeNull();
  });
});

describe('inspirationRerollFields', () => {
  it('keeps the kind and marks label and purpose once', () => {
    expect(inspirationRerollFields({ kind: 'attack', label: 'Longsword', purpose: 'Longsword Attack' }))
      .toEqual({ kind: 'attack', label: 'Longsword (Inspiration)', purpose: 'Longsword Attack (Inspiration)' });
    expect(inspirationRerollFields({ kind: 'attack', label: 'Longsword (Inspiration)', purpose: 'Longsword Attack (Inspiration)' }))
      .toEqual({ kind: 'attack', label: 'Longsword (Inspiration)', purpose: 'Longsword Attack (Inspiration)' });
  });

  it('reads an old roll\'s kind off its purpose, and marks a free roll', () => {
    expect(inspirationRerollFields({ purpose: 'Dexterity Saving Throw' })).toEqual({ kind: 'save', label: 'Dexterity (Inspiration)', purpose: 'Dexterity Saving Throw (Inspiration)' });
    expect(inspirationRerollFields({})).toEqual({ kind: 'custom', label: 'Inspiration', purpose: undefined });
  });
});
