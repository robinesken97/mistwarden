// Added for Mistwarden on 2026-12-14.
/** A healing spell cast from the Spells tab hands the sheet its heal roll (dice at the slot, ability modifier, Disciple of Life, Supreme Healing). */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SpellcastingBlock } from '../components/SpellcastingBlock';
import type { SheetLive } from '../sheetLive';

const CURE = { id: 'c', name: 'Cure Wounds', level: 1, school: 'Evocation', classes: ['Cleric'], healing: '1d8+mod', higherLevel: '1d8' };

vi.mock('@/hooks/queries', () => ({ useServerConfigQuery: () => ({ data: undefined }) }));
vi.mock('../components/LibraryLink', () => ({
  LibraryChangedNotice: () => null,
  useLibraryReadable: () => true,
  useLinkedSpells: (_campaign: unknown, rows: unknown[]) => ({ linked: rows.map(() => CURE) }),
}));

const stat = (score: number) => ({ score, modifier: Math.floor((score - 10) / 2) });
const sheet = (features: string[]) => ({
  level: 17, proficiencyBonus: 6, class: 'Cleric', classes: [{ name: 'Cleric', level: 17 }],
  stats: { strength: stat(8), dexterity: stat(14), constitution: stat(14), intelligence: stat(10), wisdom: stat(16), charisma: stat(10) },
  featuresAndTraits: features.map((name) => ({ name })),
  spellcasting: { ability: 'Wisdom', slots: { 1: { total: 4, expended: 0 }, 2: { total: 3, expended: 0 } }, spells: [{ name: 'Cure Wounds', level: 1, prepared: true, librarySpellId: 'c' }] },
});

function castAt(features: string[], button: RegExp) {
  const cast = vi.fn();
  const live = { cast, slotsOnCast: 'manual', concentrationMode: 'manual' } as unknown as SheetLive;
  const data = sheet(features);
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <SpellcastingBlock spellcasting={data.spellcasting as never} character={data} campaignId="c" live={live} />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Details of Cure Wounds' }));
  fireEvent.click(screen.getByRole('button', { name: 'Cast Cure Wounds' }));
  fireEvent.click(screen.getByRole('button', { name: button }));
  return cast;
}

describe('casting a healing spell', () => {
  it('rolls the dice of the slot, the Wisdom modifier and Disciple of Life', () => {
    const cast = castAt(['Disciple of Life'], /^Cast at 2nd level/);
    expect(cast).toHaveBeenCalledWith(expect.objectContaining({
      heal: expect.objectContaining({ expression: '2d8+3+4', purpose: 'Cure Wounds Healing (2nd level, Disciple of Life +4)', terms: [{ label: 'Disciple of Life', amount: 4 }] }),
    }));
  });
  it('puts the dice at their highest with Supreme Healing', () => {
    const cast = castAt(['Disciple of Life', 'Supreme Healing'], /^Cast at 2nd level/);
    expect(cast).toHaveBeenCalledWith(expect.objectContaining({ heal: expect.objectContaining({ expression: '16+3+4', maximizedBy: 'Supreme Healing' }) }));
  });
  it('rolls just the dice and the modifier at the spell\'s own level without a feature', () => {
    const cast = castAt([], /^Cast at 1st level/);
    expect(cast).toHaveBeenCalledWith(expect.objectContaining({ heal: expect.objectContaining({ expression: '1d8+3', purpose: 'Cure Wounds Healing (1st level)' }) }));
  });
});
