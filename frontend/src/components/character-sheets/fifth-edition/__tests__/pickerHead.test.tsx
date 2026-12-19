// Added for Mistwarden on 2026-12-19.
/** The shared picker's head: filters in the Library's row (none drawn when none is passed), a group's count beside its head, no number said twice. */
import { describe, it, expect } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { Sparkles } from 'lucide-react';
import { PickerDialog } from '../components/LibraryPicker';
import { FilterSelect } from '@/components/campaign/LibraryRow';

const DONE = { isLoading: false, isError: false, error: null };
const rows = (groups: string[]) => groups.flatMap((group, g) => [0, 1].map((n) => ({ id: `${group}${n}`, name: `Spell ${g}${n}`, group })));
const open = (groups: string[], filters?: React.ReactNode) => render(
  <PickerDialog title="Choose a spell" icon={Sparkles} what="spells" search="" onSearch={() => {}} filters={filters} query={DONE} total={4} rows={rows(groups)} onPick={() => ''} onClose={() => {}} />,
);
const filter = (name: string) => <FilterSelect key={name} aria-label={name} widest={[name]} short={name} value="" onChange={() => {}}><option value="">All</option></FilterSelect>;

describe('PickerDialog head', () => {
  it('draws no filter row where no filter is passed', () => {
    open(['A'], [false, false]);
    expect(screen.queryByRole('group', { name: 'Filters' })).toBeNull();
  });

  it('puts two filters in the Library row with its hairline between them', () => {
    open(['A', 'B'], [filter('Level'), filter('Class')]);
    const row = screen.getByRole('group', { name: 'Filters' });
    expect(within(row).getAllByRole('combobox')).toHaveLength(2);
    expect(row.querySelectorAll('.library-filters-line')).toHaveLength(1);
  });

  it('leaves the hit count out where the one group says it, and keeps it over several groups', () => {
    const { unmount } = open(['A']);
    expect(screen.queryByText('2 spells')).toBeNull();
    expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent('A2');
    unmount();
    open(['A', 'B']);
    expect(screen.getByText('4 spells')).toBeInTheDocument();
  });
});
