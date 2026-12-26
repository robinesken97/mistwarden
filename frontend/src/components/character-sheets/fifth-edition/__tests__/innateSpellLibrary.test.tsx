// Added for Mistwarden on 2026-12-13.
/**
 * A spell a feature gives without a slot reads the library's spell of that name: its cast level grows the dice,
 * its save DC is the feature's ability's, and a fighter who has no spellcasting of their own still sees it.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SpellsSheet, openSpells } from './spellsSheet';
import WideSheet from '@/test/wideSheet';
import type { SheetLive } from '../sheetLive';
import { fifthEditionCharacter } from './fifthEditionFixture';

const SRD: Record<string, unknown> = {
  'hellish rebuke': { id: 'hr', source: 'srd', name: 'Hellish Rebuke', level: 1, school: 'Evocation', castingTime: '1 reaction', damage: '2d10 fire', higherLevel: '1d10', saveAbility: 'dexterity', concentration: false, classes: ['Warlock'] },
  darkness: { id: 'dk', source: 'srd', name: 'Darkness', level: 2, school: 'Evocation', castingTime: '1 action', concentration: true, classes: ['Sorcerer', 'Wizard'] },
};

vi.mock('@/hooks/queries', async (original) => ({
  ...await original<object>(), useServerConfigQuery: () => ({ data: undefined }), useCampaignSpellsQuery: () => ({ data: undefined }) }));
vi.mock('../components/LibraryLink', async (original) => ({
  ...await original<object>(),
  WithLinkedItems: ({ rows, children }: { rows: unknown[]; children: (linked: null[]) => React.ReactNode }) => children(rows.map(() => null)),
  LibraryChangedNotice: () => <p>Library changed notice</p>,
  useLibraryReadable: () => true,
  useLinkedItems: () => ({ linked: [] }),
  SpellSymbols: ({ children }: { children: (symbolOf: () => undefined) => unknown }) => children(() => undefined),
  useLinkedSpells: (_campaign: unknown, rows: Array<{ byName?: string }>) => ({ linked: rows.map((row) => (row.byName ? SRD[row.byName.toLowerCase()] ?? null : null)) }),
}));

const stat = (score: number) => ({ score, modifier: Math.floor((score - 10) / 2) });
const tiefling = {
  level: 5, proficiencyBonus: 3, race: 'Tiefling', class: 'Fighter', classes: [{ name: 'Fighter', level: 5 }],
  stats: { strength: stat(16), dexterity: stat(14), constitution: stat(14), intelligence: stat(10), wisdom: stat(10), charisma: stat(16) },
  featuresAndTraits: [{ name: 'Infernal Legacy' }],
  spellcasting: {},
};

const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

describe('innate spells read from the library', () => {
  it('rolls Hellish Rebuke at the 2nd level its feature gives it (3d10), with the Charisma save DC (14), and sends the level with the cast', () => {
    const cast = vi.fn();
    const live = { cast, slotsOnCast: 'auto', concentrationMode: 'auto' } as unknown as SheetLive;
    render(
      <QueryClientProvider client={client()}>
        <SpellsSheet spellcasting={tiefling.spellcasting as never} character={tiefling} campaignId="c" live={live} onRollDamage={vi.fn()} />
      </QueryClientProvider>,
    );
    openSpells();
    // Grouped under the level it goes at, with the library's casting time.
    expect(screen.getByText('2nd level')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Hellish Rebuke' }));
    expect(screen.getByRole('button', { name: 'Roll Damage 3d10 fire for Hellish Rebuke' })).toBeInTheDocument();
    expect(document.querySelector('[data-spells-tab]')).toHaveTextContent('DC 14');
    expect(screen.queryByText('Library changed notice')).toBeNull(); // no sheet row was copied from the library, so none can be out of date
    fireEvent.click(screen.getByRole('button', { name: 'Cast Hellish Rebuke' }));
    expect(cast).toHaveBeenCalledWith(expect.objectContaining({
      name: 'Hellish Rebuke', spellLevel: 1, slotLevel: null, spend: true, innate: { key: 'infernal legacy|hellish rebuke', source: 'Infernal Legacy', level: 2 },
      damage: { expression: '3d10', purpose: 'Hellish Rebuke Damage (2nd level)', damageParts: [{ expression: '3d10', type: 'fire' }] },
    }));
  });
  it('takes the concentration of the library spell', () => {
    render(
      <QueryClientProvider client={client()}>
        <SpellsSheet spellcasting={tiefling.spellcasting as never} character={tiefling} campaignId="c" live={{ cast: vi.fn(), slotsOnCast: 'auto', concentrationMode: 'auto' } as unknown as SheetLive} />
      </QueryClientProvider>,
    );
    openSpells();
    expect(screen.getAllByText('Concentration').length).toBeGreaterThan(1); // the filter and Darkness's tag
  });
});

describe('a character with no spellcasting of their own', () => {
  const view = () => render(
    <QueryClientProvider client={client()}>
      <WideSheet character={fifthEditionCharacter({ ...tiefling, spellcasting: { spells: [], slots: {} } })} />
    </QueryClientProvider>,
  );
  it('has the Spells tab with the innate spells, and no save DC or attack tile of its own', () => {
    view();
    expect(screen.getByText('Hellish Rebuke')).toBeInTheDocument();
    const tab = within(document.querySelector<HTMLElement>('[data-spells-tab]')!);
    expect(tab.queryByText('Save DC')).toBeNull();
    expect(tab.queryByText('Prepared')).toBeNull();
  });
});
