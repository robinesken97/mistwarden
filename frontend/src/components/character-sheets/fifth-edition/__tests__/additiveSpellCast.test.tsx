// Added for Mistwarden on 2026-12-22.
/**
 * A cast that rolls its damage with it (a higher slot, Overchannel): a spell whose damage entries add up
 * (utils/spellDice.ts ADDITIVE_SPELLS) rolls them all as one roll with a typed part each.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SpellsSheet, openSpells } from './spellsSheet';
import type { SheetLive } from '../sheetLive';
import { rollDice } from '@/utils/dice-parser';
import { damageByType, withDamageParts } from '@/utils/rules/effects/damageParts';
import { hitAfterDefenses } from '@/utils/rules/effects/res';
import { maximizedDice } from '@/utils/rules/effects/castingOptions';

const SPELLS = {
  'Flame Strike': { level: 5, classes: ['Cleric'], damage: '4d6 fire; 4d6 radiant', higherLevel: '1d6' },
  'Ice Storm': { level: 4, classes: ['Druid', 'Sorcerer', 'Wizard'], damage: '2d8 bludgeoning; 4d6 cold', higherLevel: '1d8' },
  'Meteor Swarm': { level: 9, classes: ['Sorcerer', 'Wizard'], damage: '20d6 fire; 20d6 bludgeoning', higherLevel: '' },
  'Spirit Guardians': { level: 3, classes: ['Cleric'], damage: '3d8 radiant; 3d8 necrotic', higherLevel: '1d8' },
};
type Name = keyof typeof SPELLS;
let linkedSpell: unknown;

vi.mock('@/hooks/queries', async (original) => ({
  ...await original<object>(), useServerConfigQuery: () => ({ data: undefined }) }));
vi.mock('../components/LibraryLink', async (original) => ({
  ...await original<object>(),
  LibraryChangedNotice: () => null,
  useLibraryReadable: () => true,
  useLinkedSpells: (_campaign: unknown, rows: unknown[]) => ({ linked: rows.map(() => linkedSpell) }),
}));

const stat = (score: number) => ({ score, modifier: Math.floor((score - 10) / 2) });

/** Cast `name` with the slot of `slot`, with Overchannel where asked; what the cast sends. */
function castAt(name: Name, slot: number, overchannel = false) {
  const spell = SPELLS[name];
  linkedSpell = { id: name, source: 'srd', name, school: 'Evocation', saveAbility: 'dexterity', ...spell };
  const slots = Object.fromEntries([3, 4, 5, 6, 9].map((level) => [level, { total: 1, expended: 0 }]));
  const data = {
    level: 17, proficiencyBonus: 6, class: 'Wizard', classes: [{ name: 'Wizard', level: 17 }],
    stats: { strength: stat(8), dexterity: stat(14), constitution: stat(14), intelligence: stat(20), wisdom: stat(10), charisma: stat(10) },
    featuresAndTraits: [{ name: 'Overchannel' }],
    spellcasting: { ability: 'Intelligence', slots, spells: [{ name, level: spell.level, prepared: true, librarySpellId: name }] },
  };
  const cast = vi.fn();
  const live = { cast, slotsOnCast: 'manual', concentrationMode: 'manual' } as unknown as SheetLive;
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <SpellsSheet spellcasting={data.spellcasting as never} character={data} campaignId="c" live={live} />
    </QueryClientProvider>,
  );
  openSpells();
  fireEvent.click(screen.getByRole('button', { name: `Cast ${name}` }));
  const row = document.querySelector<HTMLElement>(`[data-cast-row="${slot}"]`);
  if (row) fireEvent.click(row);
  if (overchannel) fireEvent.click(document.querySelector<HTMLElement>('[data-cast-option="Overchannel"]')!);
  const confirm = screen.queryByRole('button', { name: 'Cast' });
  if (confirm) fireEvent.click(confirm);
  expect(cast).toHaveBeenCalledTimes(1);
  return cast.mock.calls[0][0];
}

/** The roll as the server keeps it (dice.ts: parts beside the dice), read back by type, with every die a 3. */
function rolled({ expression, damageParts }: { expression: string; damageParts: unknown }) {
  const roll = rollDice(expression, () => 0.4);
  return damageByType({ result: roll.total, kind: 'damage', breakdown: withDamageParts(roll, damageParts) })!;
}

describe('a cast of a spell whose damage entries add up', () => {
  it('rolls both types with a higher slot, Flame Strike\'s extra die on the first', () => {
    expect(castAt('Flame Strike', 6).damage).toEqual({
      expression: '5d6+4d6', purpose: 'Flame Strike Damage (6th level)',
      damageParts: [{ expression: '5d6', type: 'fire' }, { expression: '4d6', type: 'radiant' }],
    });
  });

  it('rolls Ice Storm\'s cold beside the bludgeoning with a higher slot', () => {
    expect(castAt('Ice Storm', 5).damage).toMatchObject({ expression: '3d8+4d6', damageParts: [{ type: 'bludgeoning' }, { type: 'cold' }] });
  });

  it('rolls both types with Overchannel at the spell\'s own level, and keeps them apart at their most', () => {
    const request = castAt('Ice Storm', 4, true);
    expect(request).toMatchObject({ overchannel: true, damage: { expression: '2d8+4d6' } });
    // As useSheetActions cast sends it.
    const most = { expression: maximizedDice(request.damage.expression), damageParts: request.damage.damageParts.map((p: { expression: string }) => ({ ...p, expression: maximizedDice(p.expression) })) };
    expect(rolled(most)).toEqual([{ type: 'bludgeoning', amount: 16 }, { type: 'cold', amount: 24 }]);
  });

  it('is resisted in the one type only', () => {
    const resists = [{ effectName: 'Hide', source: { kind: 'feature' as const, name: 'Hide' }, modifier: { kind: 'resist' as const, damage: ['fire' as const], level: 'resistance' as const } }];
    const parts = rolled(castAt('Flame Strike', 6).damage);
    expect(hitAfterDefenses(parts, true, resists).parts.map((p) => [p.type, p.from, p.amount])).toEqual([['fire', 15, 7], ['radiant', 12, 12]]);
  });

  it('rolls nothing with the cast at its own level: the dice of its details do', () => {
    for (const [name, level] of [['Flame Strike', 5], ['Ice Storm', 4], ['Meteor Swarm', 9]] as const) {
      expect(castAt(name, level).damage).toBeUndefined();
      document.body.innerHTML = '';
    }
  });
});

describe('a cast of a spell whose damage entries are alternatives', () => {
  it('rolls the first entry alone with a higher slot', () => {
    expect(castAt('Spirit Guardians', 4).damage).toMatchObject({ expression: '4d8', damageParts: [{ expression: '4d8', type: 'radiant' }] });
  });
});
