// Added for Mistwarden on 2026-12-25.
/** A cleric and wizard (SRD 5.1, Multiclassing): each spell shows the save DC and attack of its own class's ability, on the new sheet and the old one. */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SpellcastingBlock } from '@/components/character-sheets/fifth-edition/components/SpellcastingBlock';
import { fifthEditionCharacter } from '@/components/character-sheets/fifth-edition/__tests__/fifthEditionFixture';
import type { SheetLive } from '@/components/character-sheets/fifth-edition/sheetLive';
import { queryKeys } from '@/hooks/queries';
import type { SpellSummary } from '@/types/spells';
import Sheet from '../Sheet';

const lib = (over: Partial<SpellSummary>) => ({ id: over.name, source: 'srd', castingTime: '1 action', range: '60 feet', duration: 'Instantaneous', concentration: false, ritual: false, classes: [], ...over }) as unknown as SpellSummary;
const LIBRARY = [
  lib({ name: 'Sacred Flame', level: 0, school: 'Evocation', damage: '1d8 radiant', saveAbility: 'dexterity', classes: ['Cleric'] }),
  lib({ name: 'Fire Bolt', level: 0, school: 'Evocation', damage: '1d10 fire', attackType: 'ranged', classes: ['Sorcerer', 'Wizard'] }),
  lib({ name: 'Fireball', level: 3, school: 'Evocation', damage: '8d6 fire', saveAbility: 'dexterity', classes: ['Sorcerer', 'Wizard'] }),
];

const stat = (score: number) => ({ score, modifier: Math.floor((score - 10) / 2) });
// Proficiency +3, Wisdom +3, Intelligence +4: the cleric's DC 14 and +6, the wizard's DC 15 and +7.
const character = fifthEditionCharacter({
  level: 6, proficiencyBonus: 3, class: 'Cleric', classes: [{ name: 'Cleric', level: 3 }, { name: 'Wizard', level: 3 }],
  stats: { strength: stat(10), dexterity: stat(10), constitution: stat(10), intelligence: stat(18), wisdom: stat(16), charisma: stat(10) },
  spellcasting: {
    class: 'Cleric', ability: 'wisdom', slots: { level3: { maximum: 3, remaining: 3 } }, cantrips: [],
    spells: [
      { name: 'Sacred Flame', level: 0, prepared: true, librarySpellId: 'Sacred Flame' },
      { name: 'Fire Bolt', level: 0, prepared: true, class: 'Wizard', librarySpellId: 'Fire Bolt' },
      { name: 'Fireball', level: 3, prepared: true, librarySpellId: 'Fireball' },
    ],
  },
});
character.campaignId = 'camp';
const client = () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  qc.setQueryData(queryKeys.campaignSpells('camp'), LIBRARY);
  return qc;
};
const live = { cast: vi.fn(), slotsOnCast: 'auto', concentrationMode: 'suggest' } as unknown as SheetLive;

describe('a spell of a second casting class', () => {
  it('on the new sheet: its own DC and attack, by the row\'s class or the class lists', () => {
    render(<QueryClientProvider client={client()}><Sheet character={character} onRoll={vi.fn()} /></QueryClientProvider>);
    fireEvent.click(screen.getByRole('tab', { name: /^Spells/ }));
    const row = (name: string) => within(screen.getByRole('button', { name }).closest<HTMLElement>('[data-row-item]')!);
    expect(row('Sacred Flame').getByText(/DC 14/)).toBeInTheDocument();
    expect(row('Fireball').getByText(/DC 15/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Fire Bolt' }));
    expect(row('Fire Bolt').getByRole('button', { name: 'Roll spell attack for Fire Bolt, +7' })).toBeInTheDocument();
  });

  it('on the old sheet too', () => {
    const data = character.data as Record<string, unknown>;
    render(<QueryClientProvider client={client()}><SpellcastingBlock spellcasting={data.spellcasting as never} character={data} campaignId="camp" live={live} onRollAttack={vi.fn()} onRollDamage={vi.fn()} /></QueryClientProvider>);
    for (const name of ['Sacred Flame', 'Fire Bolt', 'Fireball']) fireEvent.click(screen.getByRole('button', { name: `Details of ${name}` }));
    expect(screen.getByText(/DC 14/)).toBeInTheDocument();
    expect(screen.getByText(/DC 15/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Attack.*\+7.*Fire Bolt|Fire Bolt.*\+7/ })).toBeInTheDocument();
  });
});
