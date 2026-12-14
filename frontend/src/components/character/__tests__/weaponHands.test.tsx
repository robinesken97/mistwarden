// Added for Mistwarden on 2026-12-14.
/**
 * Every weapon takes hands, set by the row's Two-handed switch; worn armor without proficiency gives disadvantage on a
 * Dexterity save as the roll is made, and turns the Cast buttons off at Auto, asks at Suggest.
 */
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { InventoryList } from '@/components/character-sheets/fifth-edition/components/InventoryList';
import { SpellcastingBlock } from '@/components/character-sheets/fifth-edition/components/SpellcastingBlock';
import { applyRollMode } from '@/utils/rollModes';
import { getCharacterRolls, rollConditionsOf } from '@/utils/characterRolls';
import { sheetDerivedAttacks } from '@/utils/sheetAttacks';
import { sheetModifiers } from '@/utils/rules/effects';
import { setItemHands } from '@/utils/sheetMechanics';

vi.mock('@/hooks/queries', () => ({ useServerConfigQuery: () => ({ data: undefined }) }));

describe('the Two-handed switch', () => {
  it('is prefilled from the weapon and sets its hands', () => {
    const live = { equipSlots: 'suggest', toggleItemStatus: vi.fn(), setItemHands: vi.fn() };
    render(<InventoryList live={live as never} inventory={[{ name: 'Longsword', equipped: true }, { name: 'Greatsword' }, { name: 'Rope' }]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Details of Longsword' }));
    const longsword = screen.getByRole('switch', { name: 'Longsword: two-handed' });
    expect(longsword).toHaveAttribute('aria-checked', 'false');
    expect(longsword).toHaveAccessibleDescription('Versatile: both hands roll 1d10');
    fireEvent.click(longsword);
    expect(live.setItemHands).toHaveBeenCalledWith(0, 'Longsword', 2);
    fireEvent.click(screen.getByRole('button', { name: 'Details of Greatsword' }));
    expect(screen.getByRole('switch', { name: 'Greatsword: two-handed' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.queryByRole('switch', { name: 'Rope: two-handed' })).toBeNull();
  });
  it('stores the hands on the row, and a shield then warns of three hands', () => {
    const sheet = { inventory: [{ name: 'Shield', equipped: true }, { name: 'Sword of Sharpness', kind: 'weapon', equipped: true }] } as FifthEditionCharacterData;
    const after = setItemHands(sheet, 1, 'Sword of Sharpness', 2);
    expect(after.inventory?.[1]).toMatchObject({ hands: 2 });
    render(<InventoryList live={{ equipSlots: 'manual', toggleItemStatus: vi.fn() } as never} inventory={after.inventory} />);
    // Said in each row's warning badge (Robin 14.12.), not as a line under the row.
    expect(screen.getAllByRole('img', { name: 'Three hands in use' })).toHaveLength(2);
    expect(screen.queryByText('Three hands in use')).toBeNull();
  });
});

const score = (n: number) => ({ score: n, modifier: Math.floor((n - 10) / 2) });
const wizard = {
  level: 3, proficiencyBonus: 2, class: 'Wizard',
  stats: { strength: score(8), dexterity: score(14), constitution: score(12), intelligence: score(16), wisdom: score(10), charisma: score(10) },
  proficiencies: { armor: 'None', weapons: 'Daggers' },
  inventory: [{ name: 'Leather', equipped: true }],
  spellcasting: { ability: 'Intelligence', spells: [{ name: 'Fire Bolt', level: 0, prepared: true }] },
} as unknown as FifthEditionCharacterData;

describe('armor without proficiency', () => {
  it('rolls a Dexterity save at disadvantage, and names why', () => {
    const rolled = applyRollMode('1d20+2', 'Dexterity Save', 'normal', 'FIFTH_EDITION', { kind: 'save', ability: 'dexterity', sheet: wizard, effects: sheetModifiers(wizard), automation: {} });
    expect(rolled.expression).toBe('2d20kl1+2');
    expect(rolled.purpose).toContain('Leather (not proficient)');
  });

  it('rolls the sheet\'s Stealth and weapon attack at disadvantage through the roll picker\'s options', () => {
    const chain = { ...wizard, proficiencies: { armor: 'Light armor', weapons: 'Martial weapons' }, skills: { stealth: { proficient: false } }, inventory: [{ name: 'Chain Mail', equipped: true }, { name: 'Longsword', equipped: true }] } as unknown as FifthEditionCharacterData;
    const rolls = getCharacterRolls('FIFTH_EDITION', chain, sheetDerivedAttacks(chain));
    const stealth = rolls.skills.find((o) => o.purpose === 'Stealth Check')!;
    const attack = rolls.combat.find((o) => o.kind === 'attack' && o.purpose.startsWith('Longsword'))!;
    for (const option of [stealth, attack]) {
      const rolled = applyRollMode(option.expression, option.purpose, 'normal', 'FIFTH_EDITION', rollConditionsOf(option, chain, { automation: {} }));
      expect(rolled.expression).toMatch(/^2d20kl1/);
    }
  });

  const spells = (equipSlots: string) => {
    const live = { cast: vi.fn(), slotsOnCast: 'auto', concentrationMode: 'manual', equipSlots };
    render(
      <QueryClientProvider client={new QueryClient()}>
        <SpellcastingBlock spellcasting={wizard.spellcasting!} character={wizard} live={live as never} />
      </QueryClientProvider>,
    );
    return live;
  };
  it('turns Cast off at Auto, with the reason', () => {
    const live = spells('auto');
    const cast = screen.getByRole('button', { name: 'Cast Fire Bolt' });
    expect(cast).toBeDisabled();
    expect(cast).toHaveAccessibleDescription(/Not proficient with Leather, so no spellcasting/);
    fireEvent.click(cast);
    expect(live.cast).not.toHaveBeenCalled();
  });
  it('asks before a cast at Suggest', () => {
    const live = spells('suggest');
    fireEvent.click(screen.getByRole('button', { name: 'Cast Fire Bolt' }));
    expect(live.cast).not.toHaveBeenCalled();
    expect(screen.getByText('Not proficient with Leather, so no spellcasting. Cast anyway?')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cast' }));
    expect(live.cast).toHaveBeenCalledTimes(1);
  });
});
