import { describe, expect, it } from 'vitest';
import { emptyBuilderState, speciesNumbers } from '@/utils/characterBuilder';
import type { ClassProgression } from '@/utils/levelUp';
import { openChoices } from '../openChoices';

const numbers = speciesNumbers(undefined, undefined);
const prog = { casterKind: 'full', skillChoices: { count: 2, from: [] }, levels: [{ cantripsKnown: 2, spellsKnown: 3 }] } as unknown as ClassProgression;
const cls = { name: 'Bard', level: 1 } as never;

describe('openChoices', () => {
  it('counts nothing while nothing is asked', () => {
    expect(openChoices(emptyBuilderState(), numbers, undefined, [], 0)).toEqual({ skills: 0, spells: 0, gear: 0 });
  });

  it('counts skill, grant and language picks and the spells the class knows', () => {
    const state = { ...emptyBuilderState(), cls, classSkills: ['Arcana'], languages: ['Elvish'], spells: [{ name: 'Glimmer', level: 0 }] };
    const offers = [{ id: 'x', feature: 'Expertise', what: 'skills' as never, expertise: true, count: 2, chosen: ['Arcana'] }];
    expect(openChoices(state, numbers, prog, offers, 2)).toEqual({ skills: 3, spells: 4, gear: 0 });
  });

  it('counts the open picks of the features\' choices with the skills', () => {
    expect(openChoices(emptyBuilderState(), numbers, undefined, [], 0, [{ open: 1 }, { open: 2 }])).toEqual({ skills: 3, spells: 0, gear: 0 });
  });

  it('counts Magical Secrets within the spells known, another lesson on top', () => {
    const state = {
      ...emptyBuilderState(), cls, spells: [{ name: 'Sleep', level: 1 }],
      lessons: { secrets: { spells: [{ name: 'Fireball', level: 3 }] }, lore: { spells: [{ name: 'Shield', level: 1 }] } },
    };
    const lesson = (key: string, withinKnown?: true) => ({ key, pick: { count: 2, level: 9, ...(withinKnown && { withinKnown }) } }) as never;
    expect(openChoices(state, numbers, prog, [], 0, [], [lesson('secrets', true), lesson('lore')]).spells).toBe(2 + 1);
  });

  it('counts a Magical Secrets name once, not one taught on top, and a cantrip among the spells known', () => {
    const lesson = (key: string, withinKnown?: true) => ({ key, pick: { count: 2, level: 9, ...(withinKnown && { withinKnown }) } }) as never;
    // 2 cantrips stay open throughout, 3 spells are known.
    const open = (lessons: Record<string, { spells: Array<{ name: string; level: number }> }>) =>
      openChoices({ ...emptyBuilderState(), cls, lessons }, numbers, prog, [], 0, [], [lesson('lore'), lesson('ten', true), lesson('fourteen', true)]).spells - 2;
    const fireball = { name: 'Fireball', level: 3 };
    expect(open({ ten: { spells: [fireball] }, fourteen: { spells: [{ name: 'fireball ', level: 3 }] } })).toBe(2);
    expect(open({ lore: { spells: [fireball] }, ten: { spells: [fireball] } })).toBe(3);
    expect(open({ ten: { spells: [{ name: 'Glimmer', level: 0 }] } })).toBe(2);
  });

  it('does not count a class spell that another lesson teaches already', () => {
    const state = { ...emptyBuilderState(), cls, spells: [{ name: 'Shield', level: 1 }], lessons: { lore: { spells: [{ name: 'shield', level: 1 }] } } };
    expect(openChoices(state, numbers, prog, [], 0, [], [{ key: 'lore', pick: { count: 1, level: 9 } } as never]).spells).toBe(2 + 3);
  });

  it('counts a weapon still to pick, only where the library has one', () => {
    const martial = { ...prog, startingEquipment: [['Two martial weapons']] } as ClassProgression;
    const items = [{ id: 'blade', name: 'Longsword', kind: 'weapon', subtype: 'martial melee', damage: '1d8 slashing', properties: [], rarity: null, requiresAttunement: false }] as never;
    const picked = { ...emptyBuilderState(), weaponPicks: { '0:Two martial weapons': [{ name: 'Longsword', quantity: 1 }, null] } };
    expect(openChoices(emptyBuilderState(), numbers, martial, [], 0, [], [], items).gear).toBe(2);
    expect(openChoices(picked, numbers, martial, [], 0, [], [], items).gear).toBe(1);
    expect(openChoices(emptyBuilderState(), numbers, martial, [], 0).gear).toBe(0);
  });
});
