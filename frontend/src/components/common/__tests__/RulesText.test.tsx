// Added for Mistwarden on 2026-12-16 (descriptions pilot).
/**
 * RulesText: the hand-made marks of the pilot's samples (pages/dev/descriptions) each find their words, change no word of the text, and look B
 * keeps the symbol only on the first mention of an element in a paragraph.
 */

import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import RulesText, { RulesFacts, RulesFactTiles, type Fact } from '../RulesText';
import { MARKS } from '@/pages/dev/descriptions/marks';
import { UNITS, equipmentParts, featureParts, skillChoice } from '@/pages/dev/descriptions/units';
import { FIGHTER } from '@/pages/dev/descriptions/srdSamples';

describe('RulesText marks', () => {
  it('every unit has a text, and every mark names words in it', () => {
    expect(Object.keys(MARKS).filter((id) => !(id in UNITS))).toEqual([]);
  });

  it.each(Object.keys(MARKS))('%s: each mark is found and no word of the text changes', (id) => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const marked = render(<RulesText text={UNITS[id]} marks={MARKS[id]} look="A" />);
    const plain = render(<RulesText text={UNITS[id]} />);
    expect(error).not.toHaveBeenCalled();
    expect(marked.container.querySelectorAll('[data-el]')).toHaveLength(MARKS[id].length);
    expect(marked.container.textContent).toBe(plain.container.textContent);
    error.mockRestore();
  });

  it('look B draws a symbol on the first mention of an element in a paragraph only', () => {
    const symbols = (look: 'A' | 'B') => {
      const { container } = render(<RulesText text={UNITS['spider:action:Bite']} marks={MARKS['spider:action:Bite']} look={look} />);
      return [...container.querySelectorAll('[data-el]')].map((el) => el.querySelector('svg') !== null);
    };
    // Lead-ins and numbers have no symbol in either look: of the 14 marks of the Bite, 10 have one in A (the distance "5 ft" has the ruler)
    expect(symbols('A').filter(Boolean)).toHaveLength(10);
    // and the second d8, the second "poison" damage and the second "poisoned" lose theirs in B
    expect(symbols('B').filter(Boolean)).toHaveLength(7);
  });
});

describe('the head of a description', () => {
  const fact = (label: string, text: string): Fact => ({ label, symbol: 'duration', text, value: text });

  it('head 1 gives every fact its symbol, and sets all facts as stacks when one label is long', () => {
    const rows = [fact('Duration', 'Instantaneous'), fact('Casting time', '1 action')];
    const side = render(<RulesFacts facts={rows} />);
    expect(side.container.querySelectorAll('dt svg')).toHaveLength(2);
    expect(side.container.querySelector('dl')?.className).toContain('grid');
    const long = render(<RulesFacts facts={[...rows, fact('Hit Points at Higher Levels', '1d10')]} />);
    expect(long.container.querySelector('dl')?.className).toContain('flex-col');
  });

  it('head 2 gives a value or a label that does not fit half a tile the whole row', () => {
    const { container } = render(<RulesFactTiles facts={[fact('Duration', 'Instantaneous'), fact('Components', 'V, S, M (a tiny ball of bat guano)'), fact('Hit Points at 1st Level', '10')]} />);
    const tiles = [...container.firstElementChild!.children].map((t) => t.className.includes('basis-64'));
    expect(tiles).toEqual([false, true, true]);
  });
});

describe('the parts of a class', () => {
  const words = (text: string) => text.split(/\s+/).filter((w) => w && w !== '####' && w !== '*').join(' ');

  it('a feature is cut into its text and its choices without losing a word, and one without choices stays whole', () => {
    for (const text of Object.values(FIGHTER.featureTexts)) {
      const { intro, choices } = featureParts(text);
      expect(words([intro, ...choices.flatMap((c) => [c.name, c.text])].join(' '))).toBe(words(text));
    }
    expect(featureParts(FIGHTER.featureTexts['Fighting Style']).choices.map((c) => c.name)).toEqual(['Archery', 'Defense', 'Dueling', 'Great Weapon Fighting', 'Protection', 'Two-Weapon Fighting']);
    expect(featureParts(FIGHTER.featureTexts['Second Wind']).choices).toEqual([]);
  });

  it('the equipment is cut into its sentence and its choices without losing a word', () => {
    const text = FIGHTER.description.split('**Equipment**')[1].trim();
    const { intro, choices } = equipmentParts(text);
    expect(choices).toHaveLength(4);
    expect(words([intro, ...choices].join(' '))).toBe(words(text));
  });

  it('a skill choice is read only when every word of it is known', () => {
    expect(skillChoice('Choose two skills from Acrobatics, Animal, Handling, and Survival')).toEqual({
      lead: 'Choose two skills from', skills: [expect.objectContaining({ label: 'Acrobatics' }), expect.objectContaining({ label: 'Animal Handling' }), expect.objectContaining({ label: 'Survival' })],
    });
    expect(skillChoice('Choose any three')).toBeNull();
    expect(skillChoice('Choose two from Arcana, Alchemy, and Survival')).toBeNull();
  });
});
