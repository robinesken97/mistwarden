/**
 * What every Library tab draws the same: the search row (the field, then
 * Sort, "+", Import, 40 px each), the filter row (equal columns, the label
 * centred between the left edge and the chevron) and the empty state.
 */

import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Skull } from 'lucide-react';
import { LibraryEmpty, LibraryFilterRow, LibrarySearchRow } from '../LibraryControls';
import { FilterSelect, LibrarySortButton } from '../LibraryRow';
import { optionLabels } from '@/test/select';
import type { MenuAction } from '@/components/ui/menu';

const command = (id: string, label: string): MenuAction => ({ kind: 'command', id, label, run: vi.fn() });
const sort = <LibrarySortButton sort="name" onNext={() => {}} value="CR" />;

/** The row's controls as a screen reader names them, left to right. */
const buttons = () => screen.getAllByRole('button').map((b) => b.getAttribute('aria-label'));

describe('LibrarySearchRow', () => {
  it('draws Sort, New, Import in that order, each only where the tab has it', () => {
    const { unmount } = render(<LibrarySearchRow noun="creatures" value="" onChange={() => {}} lead={sort} add={{ label: 'New creature', run: vi.fn() }} imports={[command('i', 'Import')]} />);
    expect(buttons()).toEqual(['Sort: name, A to Z', 'New creature', 'Import']);
    unmount();

    // Templates and Items: New alone. Documents: New and Import, no Sort. A player's Spells: Sort alone.
    const tabs: Array<[Partial<Parameters<typeof LibrarySearchRow>[0]>, Array<string | null>]> = [
      [{ add: { label: 'New template', run: vi.fn() } }, ['New template']],
      [{ add: { label: 'New document', run: vi.fn() }, imports: [command('u', 'Import document')] }, ['New document', 'Import document']],
      [{ lead: sort }, ['Sort: name, A to Z']],
    ];
    for (const [props, names] of tabs) {
      const { unmount: done } = render(<LibrarySearchRow noun="things" value="" onChange={() => {}} {...props} />);
      expect(buttons()).toEqual(names);
      done();
    }
  });

  it("puts a lead in Sort's place before New and Import", () => {
    render(<LibrarySearchRow noun="scenes" value="" onChange={() => {}} lead={<button type="button" aria-label="All scenes" />} add={{ label: 'New scene', run: vi.fn() }} imports={[command('u', 'Import UVTT')]} />);
    expect(buttons()).toEqual(['All scenes', 'New scene', 'Import UVTT']);
  });

  it('names and sizes the field and the buttons the same on every tab', () => {
    render(<LibrarySearchRow noun="spells" value="" onChange={() => {}} lead={sort} add={{ label: 'New spell', run: vi.fn() }} />);
    const field = screen.getByRole('searchbox', { name: 'Search spells' });
    expect(field).toHaveAttribute('placeholder', 'Search spells');
    expect(field).toHaveClass('h-10', 'pl-10', 'text-sm');
    for (const name of ['Sort: name, A to Z', 'New spell']) {
      // 40 px, 44 on a touch screen: the same box as the field beside it.
      expect(screen.getByRole('button', { name })).toHaveClass('size-10!', 'pointer-coarse:size-11!');
    }
  });
});

describe('LibraryFilterRow and FilterSelect', () => {
  it('lays the selects in equal columns, 8 px apart, whatever their number, in the one filter row FilterBar draws', () => {
    const { container } = render(
      <LibraryFilterRow>
        <FilterSelect short="CR" aria-label="Challenge rating"><option>All CRs</option></FilterSelect>
        <FilterSelect short="Source" aria-label="Source"><option>All sources</option></FilterSelect>
      </LibraryFilterRow>,
    );
    expect(container.firstElementChild).toHaveClass('px-4', 'pt-1');
    expect(screen.getByRole('group', { name: 'Filters' })).toHaveClass('library-filters', 'grid', 'auto-cols-fr', 'grid-flow-col', 'gap-2');
  });

  it('shows the short label as wide as its words, the select keeping its words', () => {
    render(<FilterSelect short="CR" aria-label="Challenge rating"><option value="">All CRs</option></FilterSelect>);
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
