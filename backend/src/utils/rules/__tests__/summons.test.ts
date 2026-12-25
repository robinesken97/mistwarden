// Added for Mistwarden on 2026-12-25.
// The numbers per slot of the SRD 5.1 spells that bring creatures (utils/rules/effects/summons.ts).
import { animateDeadCount, conjureOptions, createUndeadOptions, FIND_FAMILIAR_FORMS, goneAtZero, hostileRounds, outlastsControl } from '../effects/summons';

const counts = (spell: string, slot: number) => conjureOptions(spell, slot)?.map((o) => o.count) ?? null;

describe('conjuring spells', () => {
  it.each([
    ['Conjure Animals', [null, null, [1, 2, 4, 8], [1, 2, 4, 8], [2, 4, 8, 16], [2, 4, 8, 16], [3, 6, 12, 24], [3, 6, 12, 24], [4, 8, 16, 32]]],
    ['Conjure Minor Elementals', [null, null, null, [1, 2, 4, 8], [1, 2, 4, 8], [2, 4, 8, 16], [2, 4, 8, 16], [3, 6, 12, 24], [3, 6, 12, 24]]],
    ['Conjure Woodland Beings', [null, null, null, [1, 2, 4, 8], [1, 2, 4, 8], [2, 4, 8, 16], [2, 4, 8, 16], [3, 6, 12, 24], [3, 6, 12, 24]]],
  ])('%s: how many, by slot 1 to 9', (spell, bySlot) => {
    expect(bySlot.map((_, i) => counts(spell, i + 1))).toEqual(bySlot);
    expect(conjureOptions(spell, 9)!.map((o) => o.maxCr)).toEqual([2, 1, 0.5, 0.25]);
  });

  it.each([
    ['Conjure Elemental', [5, 6, 7, 8, 9], [5, 6, 7, 8, 9]],
    ['Conjure Fey', [6, 7, 8, 9], [6, 7, 8, 9]],
    ['Conjure Celestial', [7, 8, 9], [4, 4, 5]],
  ])('%s: one creature, its challenge rating by slot', (spell, slots, ratings) => {
    expect(slots.map((s) => conjureOptions(spell, s))).toEqual(ratings.map((maxCr) => [{ count: 1, maxCr }]));
    expect(conjureOptions(spell, slots[0] - 1)).toBeNull();
  });

  it('knows no other spell and no other slot, in any case of the name', () => {
    expect(conjureOptions(' conjure ANIMALS ', 3)).toHaveLength(4);
    for (const [spell, slot] of [['Fireball', 3], ['constructor', 5], ['Conjure Animals', 10], ['Conjure Animals', 3.5]] as const) expect(conjureOptions(spell, slot)).toBeNull();
  });
});

it('Animate Dead raises, or keeps, two more for each slot above 3rd', () => {
  expect([2, 3, 4, 9].map(animateDeadCount)).toEqual([null, { animate: 1, reassert: 4 }, { animate: 3, reassert: 6 }, { animate: 13, reassert: 16 }]);
});

it('Create Undead offers more and stronger forms from the 8th slot on', () => {
  const said = (slot: number) => createUndeadOptions(slot)?.map((o) => `${o.count} ${o.forms.join('/')}`);
  expect([5, 6, 7, 8, 9].map(said)).toEqual([undefined, ['3 ghoul'], ['4 ghoul'], ['5 ghoul', '2 ghast/wight'], ['6 ghoul', '3 ghast/wight', '2 mummy']]);
});

it('Find Familiar offers fifteen forms, once each', () => {
  expect(new Set(FIND_FAMILIAR_FORMS).size).toBe(15);
});

it('how each lets its creature go', () => {
  const spells = ['Conjure Animals', 'Conjure Elemental', 'Conjure Fey', 'Find Familiar', 'Find Steed', 'Animate Dead', 'Create Undead', 'Another Spell'];
  expect(spells.map(hostileRounds)).toEqual([null, 600, 600, null, null, null, null, null]);
  expect(spells.map(goneAtZero)).toEqual([true, true, true, true, true, false, false, false]);
  expect(spells.map(outlastsControl)).toEqual([false, false, false, false, false, true, true, false]);
});
