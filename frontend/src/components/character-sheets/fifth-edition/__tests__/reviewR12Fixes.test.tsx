// Added for Mistwarden on 2026-12-18.
/**
 * Review r12 (code findings, nothing drawn changes): the description's higher-level paragraph leaves only where the Upcast line says
 * all of it, the concentration hint's "DC 15" and its ability are two words to a reader, and a spell's save box is a named group.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SpellcastingBlock } from '../components/SpellcastingBlock';
import { ConcentrationHint } from '../components/LivePanels';

const SPELLS: Record<string, { summary: Record<string, unknown>; description: string }> = {
  f: {
    summary: { id: 'f', name: 'Fireball', level: 3, school: 'Evocation', classes: ['Wizard'], damage: '8d6 fire', higherLevel: '1d6', saveAbility: 'dexterity' },
    description: 'A bright streak flashes.\n\n**At Higher Levels.** When you cast this spell using a spell slot of 4th level or higher, the damage increases by 1d6 for each slot level above 3rd.',
  },
  a: {
    summary: { id: 'a', name: 'Armor of Agathys', level: 1, school: 'Abjuration', classes: ['Warlock'], damage: '5 cold', higherLevel: '5' },
    description: 'A protective magical force surrounds you.\n\n**At Higher Levels.** When you cast this spell using a spell slot of 2nd level or higher, both the temporary hit points and the cold damage increase by 5 for each slot level above 1st.',
  },
  h: {
    summary: { id: 'h', name: 'Hold Person', level: 2, school: 'Enchantment', classes: ['Wizard'], saveAbility: 'wisdom' },
    description: 'Choose a humanoid that you can see within range.\n\n**At Higher Levels.** When you cast this spell using a spell slot of 3rd level or higher, you can target one additional humanoid for each slot level above 2nd. The humanoids must be within 30 feet of each other when you target them.',
  },
};

vi.mock('@/services/api', () => ({ default: { getCampaignSpell: vi.fn(async (_campaign: unknown, id: string) => ({ description: SPELLS[id].description })) } }));
vi.mock('@/hooks/queries', () => ({ useServerConfigQuery: () => ({ data: undefined }) }));
vi.mock('../components/LibraryLink', () => ({
  LibraryChangedNotice: () => null,
  useLibraryReadable: () => true,
  useLinkedSpells: (_campaign: unknown, rows: Array<{ librarySpellId?: string }>) => ({ linked: rows.map((row) => SPELLS[row.librarySpellId ?? '']?.summary ?? null) }),
}));

const stat = (score: number) => ({ score, modifier: Math.floor((score - 10) / 2) });
function open(id: string) {
  const { name, level } = SPELLS[id].summary as { name: string; level: number };
  const character = {
    level: 5, proficiencyBonus: 3, class: 'Wizard', classes: [{ name: 'Wizard', level: 5 }],
    stats: { strength: stat(8), dexterity: stat(14), constitution: stat(14), intelligence: stat(18), wisdom: stat(10), charisma: stat(10) },
    spellcasting: { ability: 'Intelligence', slots: { [level]: { total: 2, expended: 0 } }, spells: [{ name, level, prepared: true, librarySpellId: id }] },
  };
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <SpellcastingBlock spellcasting={character.spellcasting as never} character={character} campaignId="c" onRollDamage={vi.fn()} />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: `Details of ${name}` }));
}
const description = () => document.querySelector('[data-spell-description]')?.textContent ?? '';
const upcast = () => document.querySelector('[data-upcast]')?.textContent ?? '';

describe('the higher-level paragraph beside an Upcast line', () => {
  it('leaves out a paragraph the Upcast line says all of (Fireball: +1d6 per level)', async () => {
    open('f');
    expect(await screen.findByText('A bright streak flashes.')).toBeInTheDocument();
    expect(upcast()).toContain('+1d6');
    expect(description()).not.toMatch(/higher levels|increases by 1d6/i);
  });
  it('keeps a paragraph that grows two things where the line names one (Armor of Agathys)', async () => {
    open('a');
    expect(await screen.findByText(/A protective magical force/)).toBeInTheDocument();
    expect(upcast()).toContain('+5');
    expect(description()).toMatch(/both the temporary hit points and the cold damage increase by 5/);
  });
  it('keeps a paragraph with a rule the line does not carry (Hold Person: within 30 feet of each other)', async () => {
    open('h');
    await waitFor(() => expect(description()).toMatch(/within 30 feet of each other/));
    expect(upcast()).toContain('+1 target per level');
  });
});

describe('a spell save box', () => {
  it('is a group named by its save, so a reader announces the name', async () => {
    open('f');
    expect(screen.getByRole('group', { name: 'dexterity save, DC 15' })).toHaveAttribute('data-spell-save');
  });
});

describe('the concentration hint before the roll', () => {
  it('reads "DC 15 CON save." with a real space between the DC and the ability', () => {
    const live = { concentrationMode: 'manual', rollConSave: vi.fn(), endConcentration: vi.fn(), dismissConcentrationCheck: vi.fn() } as never;
    render(<ConcentrationHint check={{ dc: 15, damage: 30, spell: 'Bless' }} live={live} holding />);
    const line = screen.getByText(/^DC 15/).parentElement!;
    expect(line.querySelector('svg[aria-label="Save"]')).not.toBeNull();
    expect(line.textContent).toBe('DC 15 CON save.');
  });
});
