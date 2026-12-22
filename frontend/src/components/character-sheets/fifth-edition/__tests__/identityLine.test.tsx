/**
 * The sheet head's species and classes: each behind its symbol, the level beside its class, and the sentence a screen reader
 * hears. SRD names and invented ones only.
 */
import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import { optionIcon } from '@/components/campaign/OptionIcon';
import { FifthEditionCharacterView } from '../FifthEditionCharacterView';
import { fifthEditionCharacter } from './fifthEditionFixture';

vi.mock('@/hooks/queries', () => ({ useServerConfigQuery: () => ({ data: undefined }) }));

const head = (data: Record<string, unknown>) => {
  const { container } = render(<FifthEditionCharacterView character={fifthEditionCharacter({ alignment: '', ...data })} />);
  const line = container.querySelector('[data-identity]')!;
  const parts = [...line.querySelectorAll('.library-row-parts > *')];
  return { said: line.querySelector('.sr-only')!.textContent, parts };
};
const words = (parts: Element[]) => parts.map((part) => part.textContent!.replace(/\u00a0/g, ' '));
const symbol = (part: Element) => part.firstElementChild?.firstElementChild ?? null; // inside the wrapper that holds the gap

/** The drawing a line icon renders, to tell two icons apart. */
const drawing = (name: string) => {
  const Icon = optionIcon('species', name);
  return render(<Icon />).container.querySelector('svg')!.innerHTML;
};

describe('the sheet head\'s species and class', () => {
  it('shows one class behind its symbol with its level, the species too', () => {
    const { said, parts } = head({ race: 'Human', class: 'Paladin', level: 5, classes: [{ name: 'Paladin', level: 5 }] });
    expect(said).toBe('Human, Paladin 5');
    expect(words(parts)).toEqual(['Human', 'Paladin 5']);
    expect(symbol(parts[0])!.innerHTML).toBe(drawing('Human'));
    expect(symbol(parts[1])).not.toBeNull();
  });

  it('gives each of two classes its own part, symbol and subclass', () => {
    const { said, parts } = head({ race: 'Elf', classes: [{ name: 'Fighter', level: 3 }, { name: 'Wizard', level: 2, subclass: 'School of Evocation' }] });
    expect(said).toBe('Elf, Fighter 3 / Wizard 2 (School of Evocation)');
    expect(words(parts)).toEqual(['Elf', 'Fighter 3', 'Wizard 2 (School of Evocation)']);
    const [, fighter, wizard] = parts.map((part) => symbol(part)!.outerHTML);
    expect(fighter).not.toBe(wizard);
  });

  it('gives a species and a class it does not know the generic symbols', () => {
    const { parts } = head({ race: 'Moss Folk', classes: [{ name: 'Homebrew Smith', level: 3 }] });
    expect(words(parts)).toEqual(['Moss Folk', 'Homebrew Smith 3']);
    expect(symbol(parts[0])!.innerHTML).toBe(drawing('Moss Folk'));
    expect(drawing('Moss Folk')).not.toBe(drawing('Human'));
    expect(symbol(parts[1])).not.toBeNull();
  });

  it('reads the class line of a sheet with no class split, and keeps the alignment as words', () => {
    const { said, parts } = head({ race: '', class: 'Wizard', level: 7, classes: undefined, alignment: 'Neutral' });
    expect(said).toBe('Wizard 7, Neutral');
    expect(words(parts)).toEqual(['Wizard 7', 'Neutral']);
    expect(symbol(parts[1])).toBeNull();
  });

  it('lets the first word of a name break anywhere, so a very long one starts beside its symbol', () => {
    const { parts } = head({ race: '', classes: [{ name: 'Clockworkartificer Adept', level: 3 }] });
    expect(parts[0].querySelector('.break-all')!.textContent).toBe('Clockworkartificer');
    expect(words(parts)).toEqual(['Clockworkartificer Adept 3']);
  });
});

