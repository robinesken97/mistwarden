/** The type line of the sheet's head: species, each class with its level and subclass, alignment, one part each. SRD names and invented ones only. */
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import WideSheet from '@/test/wideSheet';
import { fifthEditionCharacter } from './fifthEditionFixture';

vi.mock('@/hooks/queries', () => ({
  useServerConfigQuery: () => ({ data: undefined }),
  useCampaignItemsQuery: () => ({ data: undefined }),
  useCampaignSpellsQuery: () => ({ data: undefined }),
}));

const typeLine = (data: Record<string, unknown>) => {
  render(<WideSheet character={fifthEditionCharacter({ alignment: '', ...data })} />);
  return [...document.querySelectorAll('[data-head-name] .library-row-parts > *')].map((part) => part.textContent?.replace(/\u00a0/g, ' '));
};

describe('the sheet head\'s species and class', () => {
  it('gives each of two classes its own part with its subclass', () => {
    expect(typeLine({ race: 'Elf', classes: [{ name: 'Fighter', level: 3 }, { name: 'Wizard', level: 2, subclass: 'School of Evocation' }] }))
      .toEqual(['Elf', 'Fighter 3', 'Wizard 2 (School of Evocation)']);
  });

  it('reads the class line of a sheet with no class split, and keeps the alignment as words', () => {
    expect(typeLine({ race: '', class: 'Wizard', level: 7, classes: undefined, alignment: 'Neutral' })).toEqual(['Wizard 7', 'Neutral']);
  });

  it('breaks a long name instead of pushing it past the sheet', () => {
    render(<WideSheet character={fifthEditionCharacter({ characterName: 'Aldrabrightwaterhollowmere' })} />);
    expect(screen.getByRole('heading', { name: 'Aldrabrightwaterhollowmere' })).toHaveClass('break-words');
  });
});
