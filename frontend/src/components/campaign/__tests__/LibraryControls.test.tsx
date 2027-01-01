/**
 * What every Library tab draws the same: the filter row (equal columns, the label
 * centred between the left edge and the chevron) and the empty state.
 */

import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Skull } from 'lucide-react';
import { LibraryEmpty, LibraryFilterRow } from '../LibraryControls';
import { FilterSelect } from '../LibraryRow';
import { optionLabels } from '@/test/select';

describe('LibraryFilterRow and FilterSelect', () => {
  it('draws the panel\'s filters as one track, and hairlines between them only inside a picker', () => {
    const filters = () => [
      <FilterSelect key="t" short="Type" widest={['Type']} aria-label="Type"><option>All types</option></FilterSelect>,
      <FilterSelect key="s" short="Source" widest={['Source 20']} aria-label="Source"><option>All sources</option></FilterSelect>,
    ];
    const classes = () => Array.from(screen.getByRole('group', { name: 'Filters' }).children, (e) => e.className);
    const { unmount } = render(<LibraryFilterRow>{false}{filters()}</LibraryFilterRow>);
    expect(screen.getByRole('group', { name: 'Filters' })).toHaveClass('library-filter-track');
    expect(classes()).toEqual(['library-filter', 'library-filter']);
    unmount();
    render(<LibraryFilterRow inline>{false}{filters()}</LibraryFilterRow>);
    expect(classes()).toEqual(['library-filter', 'library-filters-line', 'library-filter']);
  });

  it('holds its slot open for every long word, chosen or not, without a second copy of it or a tooltip in the page', () => {
    const { container } = render(<FilterSelect short="Lv 3" widest={['Lv 9', 'Cantrip']} aria-label="Level"><option value="">All levels</option></FilterSelect>);
    expect(Array.from(container.querySelectorAll('.library-filter-widest'), (e) => [e.getAttribute('data-words'), e.textContent])).toEqual([['Lv 9', ''], ['Cantrip', '']]);
    expect(container.querySelector('[title]')).toBeNull();
  });

  it('shows the short label as wide as its words, the select keeping its words', () => {
    render(<FilterSelect short="CR" widest={['CR 30']} aria-label="Challenge rating"><option value="">All CRs</option></FilterSelect>);
    const select = screen.getByRole('combobox', { name: 'Challenge rating' });
    // The button shows the short label, as wide as its words (the row places it); the words stay in the hidden native select.
    expect(select).toHaveClass('w-auto');
    expect(select).toHaveTextContent('CR');
    expect(select).toHaveAttribute('aria-label', 'Challenge rating');
    expect(optionLabels(select)).toEqual(['All CRs']);
  });
});

describe('LibraryEmpty', () => {
  it('centres an icon over one line, and what to do under it', () => {
    const { container } = render(<LibraryEmpty icon={Skull} title="No creatures yet.">Import some.</LibraryEmpty>);
    expect(container.firstElementChild).toHaveClass('flex', 'flex-col', 'items-center', 'text-center');
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByText('No creatures yet.')).toBeInTheDocument();
    expect(screen.getByText('Import some.')).toBeInTheDocument();
  });
});
