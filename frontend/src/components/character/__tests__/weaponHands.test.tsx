// Added for Mistwarden on 2026-12-14.
/**
 * Worn armor without proficiency gives disadvantage on a Dexterity save as the roll is made, and turns the Cast buttons
 * off at Auto, asks at Suggest; a weapon gives an attack only while it is held.
 */
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { SpellsSheet, openSpells } from '@/components/character-sheets/fifth-edition/__tests__/spellsSheet';
import { applyRollMode } from '@/utils/rollModes';
import { getCharacterRolls, rollConditionsOf } from '@/utils/characterRolls';
import { sheetDerivedAttacks } from '@/utils/sheetAttacks';
import { sheetModifiers } from '@/utils/rules/effects';
import { pickHand } from '@/utils/sheetMechanics';

vi.mock('@/hooks/queries', async (original) => ({
  ...await original<object>(), useServerConfigQuery: () => ({ data: undefined }) }));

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
        <SpellsSheet spellcasting={wizard.spellcasting!} character={wizard} live={live as never} />
      </QueryClientProvider>,
    );
    openSpells();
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
  it('gives the focus back to the row\'s button after a cantrip cast anyway, by keyboard', async () => {
    const live = spells('suggest');
    screen.getByRole('button', { name: 'Cast Fire Bolt' }).focus();
    await userEvent.keyboard('{Enter}');
    await userEvent.tab();
    await userEvent.tab();
    await userEvent.keyboard('{Enter}');
    expect(live.cast).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Cast Fire Bolt' })).toHaveFocus());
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

describe('a weapon gives an attack only while it is held', () => {
  const rows = (sheet: FifthEditionCharacterData) => sheetDerivedAttacks(sheet).map((attack) => attack.name).filter((name) => name !== 'Unarmed Strike'); // the weapon rows only; every sheet also lists an Unarmed Strike
  it('an archer has the bow\'s attack alone until the sword is picked, and then the sword\'s alone', () => {
    const archer = { ...wizard, inventory: [{ name: 'Longbow', equipped: true }, { name: 'Shortsword' }] } as unknown as FifthEditionCharacterData;
    expect(rows(archer)).toEqual(['Longbow']);
    expect(rows(pickHand(archer, 'main', { index: 1, name: 'Shortsword' }, { from: { index: 0, name: 'Longbow' } }))).toEqual(['Shortsword']);
  });
});
