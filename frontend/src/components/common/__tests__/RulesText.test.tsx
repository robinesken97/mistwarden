// Added for Mistwarden on 2026-12-16 (descriptions pilot).
/**
 * RulesText: the hand-made marks of the pilot's samples (pages/dev/descriptions) each find their words, change no word of the text, and look B
 * keeps the symbol only on the first mention of an element in a paragraph.
 */

import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import { DieIcon } from '@/components/ui/DieButton';
import RulesText, { RulesFacts, type Fact } from '../RulesText';
import { FACT_SYMBOLS, hitDiceSymbol } from '../factSymbols';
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

  it('a fact takes a symbol component as well as a name', () => {
    const { container } = render(<RulesFacts facts={[{ ...fact('Hit Dice', '1d6'), symbol: hitDiceSymbol('1d6') }]} />);
    expect(container.querySelectorAll('dt svg')).toHaveLength(1);
  });
});

describe('the die of the Hit Dice', () => {
  const html = (text: string) => render(<>{(() => { const S = hitDiceSymbol(text); return <S />; })()}</>).container.innerHTML;
  const face = (f: 4 | 6 | 8 | 10 | 12 | 20) => render(<DieIcon face={f} size={14} />).container.innerHTML;

  it.each([['1d6 per wizard level', 6], ['1d8 per bard level', 8], ['1d10 per fighter level', 10], ['1d12 per barbarian level', 12], ['4d10+4', 10]] as const)('%s is a d%i', (text, f) => {
    expect(html(text)).toBe(face(f));
  });

  it('a value with two dice takes the first, one with none or an unknown die the plain d20', () => {
    expect(html('2d6 + 1d8')).toBe(face(6));
    expect(html('see the table')).toBe(face(20));
    expect(html('1d100')).toBe(face(20));
  });

  it('the dice are told apart', () => {
    expect(new Set([4, 6, 8, 10, 12, 20].map((f) => face(f as 4))).size).toBe(6);
  });
});

describe('the ritual fact', () => {
  it('is the circle with a one-line five-pointed star, drawn by the app\'s own glyph set', () => {
    const S = FACT_SYMBOLS.ritual;
    const paths = render(<S />).container.querySelectorAll('path');
    expect(paths).toHaveLength(2);
    expect(paths[1].getAttribute('d')?.match(/[ML]/g)).toHaveLength(5);
  });
});

describe('the saving throws fact', () => {
  it('takes the check shield', () => {
    const html = (S: (typeof FACT_SYMBOLS)['savingThrows']) => render(<S />).container.innerHTML;
    expect(html(FACT_SYMBOLS.savingThrows)).toContain('lucide-shield-check');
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
