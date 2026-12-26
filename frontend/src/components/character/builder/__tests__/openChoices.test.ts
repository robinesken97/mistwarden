import { describe, expect, it } from 'vitest';
import { emptyBuilderState, speciesNumbers } from '@/utils/characterBuilder';
import type { ClassProgression } from '@/utils/levelUp';
import { openChoices } from '../openChoices';

const numbers = speciesNumbers(undefined, undefined);
const prog = { casterKind: 'full', skillChoices: { count: 2, from: [] }, levels: [{ cantripsKnown: 2, spellsKnown: 3 }] } as unknown as ClassProgression;
const cls = { name: 'Bard', level: 1 } as never;

describe('openChoices', () => {
  it('counts nothing while nothing is asked', () => {
    expect(openChoices(emptyBuilderState(), numbers, undefined, [], 0)).toEqual({ skills: 0, spells: 0 });
  });

  it('counts skill, grant and language picks and the spells the class knows', () => {
    const state = { ...emptyBuilderState(), cls, classSkills: ['Arcana'], languages: ['Elvish'], spells: [{ name: 'Glimmer', level: 0 }] };
    const offers = [{ id: 'x', feature: 'Expertise', what: 'skills' as never, expertise: true, count: 2, chosen: ['Arcana'] }];
    expect(openChoices(state, numbers, prog, offers, 2)).toEqual({ skills: 3, spells: 4 });
  });

  it('counts the open picks of the features\' choices with the skills', () => {
    expect(openChoices(emptyBuilderState(), numbers, undefined, [], 0, [{ open: 1 }, { open: 2 }])).toEqual({ skills: 3, spells: 0 });
  });

  it('counts Magical Secrets within the spells known, another lesson on top', () => {
    const state = {
      ...emptyBuilderState(), cls, spells: [{ name: 'Sleep', level: 1 }],
      lessons: { secrets: { spells: [{ name: 'Fireball', level: 3 }] }, lore: { spells: [{ name: 'Shield', level: 1 }] } },
    };
    const lesson = (key: string, withinKnown?: true) => ({ key, pick: { count: 2, level: 9, ...(withinKnown && { withinKnown }) } }) as never;
    expect(openChoices(state, numbers, prog, [], 0, [], [lesson('secrets', true), lesson('lore')]).spells).toBe(2 + 1);
  });
});
