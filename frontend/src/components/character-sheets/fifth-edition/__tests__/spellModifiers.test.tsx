// Added for Mistwarden on 2026-12-13.
/**
 * Spell modifiers on the Spells tab (Empowered Evocation, utils/rules/effects/spellMods.ts): a damage chip
 * rolls the bonus and names it in the log line, and so does the damage a higher slot rolls on the cast.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SpellcastingBlock } from '../components/SpellcastingBlock';
import type { SheetLive } from '../sheetLive';

/** The cast window's own Cast button, which finishes: the row's button is out of sight while the window is open. */
const footCast = () => within(document.querySelector('[data-cast-picker]') as HTMLElement).getByRole('button', { name: 'Cast' });

const FIREBALL = { id: 'f', name: 'Fireball', level: 3, school: 'Evocation', classes: ['Sorcerer', 'Wizard'], damage: '8d6 fire', higherLevel: '1d6', saveAbility: 'dexterity' };

vi.mock('@/hooks/queries', () => ({ useServerConfigQuery: () => ({ data: undefined }) }));
vi.mock('../components/LibraryLink', () => ({
  LibraryChangedNotice: () => null,
  useLibraryReadable: () => true,
  useLinkedSpells: (_campaign: unknown, rows: unknown[]) => ({ linked: rows.map(() => FIREBALL) }),
}));

const stat = (score: number) => ({ score, modifier: Math.floor((score - 10) / 2) });
const sheet = (features: string[]) => ({
  level: 10, proficiencyBonus: 4, class: 'Wizard', classes: [{ name: 'Wizard', level: 10 }],
  stats: { strength: stat(8), dexterity: stat(14), constitution: stat(14), intelligence: stat(20), wisdom: stat(10), charisma: stat(10) },
  featuresAndTraits: features.map((name) => ({ name })),
  spellcasting: { ability: 'Intelligence', slots: { 3: { total: 3, expended: 0 }, 4: { total: 3, expended: 0 } }, spells: [{ name: 'Fireball', level: 3, prepared: true, librarySpellId: 'f' }] },
});

function show(features: string[], extra: { live?: SheetLive } = {}) {
  const data = sheet(features);
  const onRollDamage = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <SpellcastingBlock spellcasting={data.spellcasting as never} character={data} campaignId="c" onRollDamage={onRollDamage} {...extra} />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Details of Fireball' }));
  return onRollDamage;
}

describe('a spell chip with Empowered Evocation', () => {
  it('rolls the Intelligence modifier and names it', () => {
    const onRollDamage = show(['Empowered Evocation']);
    fireEvent.click(screen.getByRole('button', { name: 'Roll Damage 8d6+5 fire for Fireball' }));
    expect(onRollDamage).toHaveBeenCalledWith('8d6+5', 'Fireball Damage (Empowered Evocation +5)', [{ expression: '8d6+5', type: 'fire' }]);
  });
  it('rolls the spell as written without the feature', () => {
    const onRollDamage = show([]);
    fireEvent.click(screen.getByRole('button', { name: 'Roll Damage 8d6 fire for Fireball' }));
    expect(onRollDamage).toHaveBeenCalledWith('8d6', 'Fireball Damage', [{ expression: '8d6', type: 'fire' }]);
  });
  it('rolls the bonus on a cast at a higher slot as well', () => {
    const cast = vi.fn();
    const live = { cast, slotsOnCast: 'manual', concentrationMode: 'manual' } as unknown as SheetLive;
    show(['Empowered Evocation'], { live });
    fireEvent.click(screen.getByRole('button', { name: 'Cast Fireball' }));
    fireEvent.click(screen.getByRole('radio', { name: '4th' }));
    expect(screen.getByRole('button', { name: 'Roll damage 9d6+5 fire for Fireball' })).toBeInTheDocument();
    fireEvent.click(footCast());
    expect(cast).toHaveBeenCalledWith(expect.objectContaining({ damage: { expression: '9d6+5', purpose: 'Fireball Damage (4th level, Empowered Evocation +5)', damageParts: [{ expression: '9d6+5', type: 'fire' }] } }));
  });
});
