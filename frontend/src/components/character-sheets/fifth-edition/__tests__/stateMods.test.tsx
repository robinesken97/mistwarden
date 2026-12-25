// Added for Mistwarden on 2026-12-25.
/**
 * A feature's spell modifier that waits for a state carried by an effect of the table: the old sheet's Spells tab, the new
 * sheet's, and a weapon's Cast row count it while the effect is on the character, and not without it.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
// First: it and LibraryLink import each other, and loaded the other way round the sheet gets the module without the mock below.
import '@/components/campaign/SpellLibrary';
import { FifthEditionCharacterView } from '../FifthEditionCharacterView';
import { AttacksList } from '../components/AttacksList';
import type { SheetLive } from '../sheetLive';
import { fifthEditionCharacter } from './fifthEditionFixture';
import Sheet from '@/components/sheet/Sheet';
import { useGameStore } from '@/stores/gameStore';
import { stateEffect, type Effect } from '@/utils/rules/effects';
import { sheetAttackModifiers, sheetDerivedAttacks } from '@/utils/sheetAttacks';
import type { EffectView } from '@/types/effects';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';

const LIBRARY: Record<string, object> = {
  Fireball: { id: 'f', source: 'srd', campaignId: null, name: 'Fireball', level: 3, school: 'Evocation', classes: ['Wizard'], damage: '8d6 fire', higherLevel: '1d6', saveAbility: 'dexterity' },
  'Divine Favor': { id: 'd', source: 'srd', campaignId: null, noCastDamage: false, name: 'Divine Favor', level: 1, school: 'Evocation', classes: ['Paladin'], damage: '1d4 radiant', higherLevel: '1d4' },
};
vi.mock('@/contexts/WebSocketContext', () => ({ useOptionalWebSocket: () => null }));
vi.mock('../components/LibraryLink', async (original) => ({
  ...(await original<object>()),
  LibraryChangedNotice: () => null,
  useLibraryReadable: () => true,
  useLinkedSpells: (_campaign: unknown, rows: Array<{ name: string } | null>) => ({ linked: rows.map((r) => (r && LIBRARY[r.name]) ?? null) }),
}));

const FOCUS: Effect = {
  name: 'Test Focus', source: { kind: 'feature', name: 'Test Focus' }, state: { key: 'test-focus', duration: { rounds: 10 } },
  modifiers: [{ kind: 'spellMod', mod: { do: 'damage', amount: 3 }, when: ['state:test-focus'] }],
};
const caster = fifthEditionCharacter({
  level: 5, inventory: [{ name: 'Dagger', equipped: true }] as never, featuresAndTraits: [{ name: 'Test Focus', description: '', effects: [FOCUS] }],
  spellcasting: { ability: 'intelligence', slots: { 1: { total: 4, expended: 0 }, 2: { total: 2, expended: 0 }, 3: { total: 2, expended: 0 } }, spells: [
    { name: 'Fireball', level: 3, prepared: true, ritual: false, concentration: false, librarySpellId: 'f' },
    { name: 'Divine Favor', level: 1, prepared: true, ritual: false, concentration: true, librarySpellId: 'd' },
  ] } as never,
});
const on: EffectView = { id: 'fx', remainingRounds: 9, pending: false, concentration: false, canEnd: true, canAccept: false, targetCharacterId: caster.id, effect: stateEffect(FOCUS)! };
const live = () => ({ cast: vi.fn(), slotsOnCast: 'manual', concentrationMode: 'manual', markSlot: vi.fn() }) as unknown as SheetLive;
const wrapped = (node: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{node}</QueryClientProvider>);

beforeEach(() => useGameStore.setState({ effects: [] }));

describe.each<[string, EffectView[], string]>([['off', [], '8d6'], ['on', [on], '8d6+3'], ['only proposed', [{ ...on, pending: true }], '8d6']])('with the state %s', (_name, effects, dice) => {
  beforeEach(() => useGameStore.setState({ effects }));

  it('the old sheet\'s Spells tab', async () => {
    wrapped(<FifthEditionCharacterView character={caster} onRoll={vi.fn()} live={live()} />);
    await userEvent.click(screen.getByRole('tab', { name: /^Spells/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Details of Fireball' }));
    expect(screen.getByRole('button', { name: `Roll Damage ${dice} fire for Fireball` })).toBeInTheDocument();
  });

  it('the new sheet\'s Spells tab', async () => {
    wrapped(<Sheet character={caster} onRoll={vi.fn()} live={live()} />);
    await userEvent.click(screen.getByRole('tab', { name: /^Spells/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Fireball' }));
    expect(screen.getByRole('button', { name: `Roll Damage ${dice} fire for Fireball` })).toBeInTheDocument();
  });

  it('a weapon\'s Cast row', async () => {
    const data = caster.data as unknown as FifthEditionCharacterData;
    const l = live();
    wrapped(<AttacksList attacks={[]} derived={sheetDerivedAttacks(data, [], { applied: effects })} applied={effects} mods={sheetAttackModifiers(data, effects)} turn={{ data }} casting={{ live: l, campaignId: 'c' }} onRollAttack={vi.fn()} onRollDamage={vi.fn()} />);
    await userEvent.click(screen.getAllByRole('button', { name: 'Cast Divine Favor' })[0]);
    await userEvent.click(document.querySelector<HTMLElement>('[data-cast-row="2"]')!);
    expect(l.cast).toHaveBeenCalledWith(expect.objectContaining({ damage: expect.objectContaining({ expression: dice.replace('8d6', '2d4') }) }));
  });
});
