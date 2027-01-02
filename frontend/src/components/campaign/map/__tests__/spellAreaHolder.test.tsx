// Added for Mistwarden on 2026-12-25.
/** Whose concentration the Spell area card offers to hold an area: for the DM a creature with a stat block too, for a player a character alone. */
import { useState } from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import type { Token } from '@/types';
import { WebSocketContext } from '@/contexts/WebSocketContext';
import { useGameStore } from '@/stores/gameStore';
import SpellAreaCard, { useAreaChoices, type AreaChoices } from '../SpellAreaCard';

const token = (id: string, over: object) => ({ id, name: id, type: 'npc', controlledBy: 'p1', characterId: null, ...over }) as unknown as Token;
const TOKENS = [token('Aria', { characterId: 'char-aria' }), token('Hedge Mage', { id: 'mage-token', statBlock: {} }), token('Rat', {})];
let choices: AreaChoices;
let shape: { shape: string; sizeFt: number };
function Card({ isGM, feetPerSquare }: { isGM: boolean; feetPerSquare?: number }) {
  choices = useAreaChoices();
  const [config, setConfig] = useState<never>({ shape: 'sphere', sizeFt: 20, widthFt: 5, element: 'none', animated: false } as never);
  shape = config;
  return (
    <SpellAreaCard campaignId={undefined} isGM={isGM} mayDraw coarsePointer={false} userId="p1" tokens={TOKENS} config={config} setConfig={setConfig as never} anchored={false} clearAnchor={() => {}}
      snap setSnap={() => {}} persist setPersist={() => {}} choices={choices} feetPerSquare={feetPerSquare} areas={{ areas: [], mayErase: () => false } as never} onSpell={() => {}} onCleared={() => {}} />
  );
}
const offered = async (isGM: boolean) => {
  render(<QueryClientProvider client={new QueryClient()}><Card isGM={isGM} /></QueryClientProvider>);
  act(() => choices.setConcentrationOf('char-aria'));
  await userEvent.click(screen.getByRole('combobox', { name: 'Concentration' }));
  return screen.getAllByRole('option').map((o) => o.textContent);
};

describe('the caster of an area', () => {
  it('is for the DM a character or a creature with a stat block, by its token', async () => {
    expect((await offered(true)).slice(1)).toEqual(['Aria', 'Hedge Mage']);
    await userEvent.click(screen.getByRole('option', { name: 'Hedge Mage' }));
    expect(choices.concentrationOf).toBe('mage-token');
  });
  it('is for a player a character alone', async () => {
    expect((await offered(false)).slice(1)).toEqual(['Aria']);
  });
});

describe('the save DC of a creature that holds the area', () => {
  const trait = (saveDc: number | null, ...names: string[]) => ({ saveDc, atWill: names.map((name) => ({ name })), levels: [], perDay: [] });
  const card = (spellcasting: object[]) => {
    const getCreature = vi.fn(async () => ({ ok: true, creature: { spellcasting } }));
    useGameStore.setState({ tokensMapId: 'm1' });
    render(<WebSocketContext.Provider value={{ socket: { getCreature } } as never}><QueryClientProvider client={new QueryClient()}><Card isGM /></QueryClientProvider></WebSocketContext.Provider>);
    act(() => { choices.applySpell({ element: 'none', label: 'Web', spellId: 'sp1', concentration: true } as never); });
    act(() => { choices.setSaveAbility('dex'); choices.setConcentrationOf('mage-token'); });
    return getCreature;
  };

  it('is the one of the trait that lists the spell, as the server takes it', async () => {
    const getCreature = card([trait(11, 'fog cloud'), trait(15, 'web')]);
    expect(await screen.findByText("Hedge Mage's DC")).toBeInTheDocument();
    expect(screen.getByRole('spinbutton', { name: 'Save DC' })).toHaveAttribute('placeholder', '15');
    expect(getCreature).toHaveBeenCalledWith('m1', 'mage-token');
  });

  it('is asked for where the trait that lists the spell names none', async () => {
    const getCreature = card([trait(11, 'fog cloud'), trait(null, 'web')]);
    await waitFor(() => expect(getCreature).toHaveBeenCalled());
    expect(screen.getByText('Type the DC')).toBeInTheDocument();
  });
});

describe('an area of a cast (the target bar\'s Place area)', () => {
  it('has the caster\'s concentration and save DC filled in', () => {
    render(<QueryClientProvider client={new QueryClient()}><Card isGM={false} /></QueryClientProvider>);
    act(() => { choices.applySpell({ element: 'none', label: 'Web', spellId: 'sp1', concentration: true, casterId: 'char-aria', zone: { rounds: 600, damage: null, damageType: null, saveAbility: null, saveDc: 15 } } as never); });
    expect(screen.getByRole('combobox', { name: 'Concentration' })).toHaveTextContent('Aria');
    expect(screen.getByRole('spinbutton', { name: 'Save DC' })).toHaveValue(15);
  });

  it('keeps that caster for that one area only; one picked by hand stays', () => {
    render(<QueryClientProvider client={new QueryClient()}><Card isGM={false} /></QueryClientProvider>);
    const cast = { element: 'none', label: 'Web', spellId: 'sp1', concentration: true, casterId: 'char-aria' };
    const other = { element: 'none', label: 'Fog Cloud', spellId: 'sp2', concentration: true };
    const apply = (spell: object) => act(() => { choices.applySpell(spell as never); });
    apply(cast);
    apply(other);
    expect(choices.concentrationOf).toBeNull();
    apply(cast);
    act(() => { choices.placed(); });
    expect(choices.concentrationOf).toBeNull();
    apply(cast);
    act(() => { choices.setSpellId(null); });
    expect(choices.concentrationOf).toBeNull();
    act(() => { choices.setConcentrationOf('mage-token'); });
    apply(other);
    act(() => { choices.placed(); });
    expect(choices.concentrationOf).toBe('mage-token');
  });

  it('sends the sheet it was cast from for that one area too, concentrating or not', () => {
    render(<QueryClientProvider client={new QueryClient()}><Card isGM={false} /></QueryClientProvider>);
    const zone = () => choices.zone('sphere', false);
    act(() => { choices.applySpell({ element: 'fire', label: 'Fireball', spellId: 'sp1', sheetId: 'char-aria' } as never); });
    expect(zone()).toMatchObject({ casterCharacterId: 'char-aria', concentrationOf: null });
    act(() => { choices.placed(); });
    expect(zone()).not.toHaveProperty('casterCharacterId');
  });
});

describe('the map\'s scale changing under the open card', () => {
  const at = (feetPerSquare: number) => <QueryClientProvider client={new QueryClient()}><Card isGM feetPerSquare={feetPerSquare} /></QueryClientProvider>;
  it('keeps a trigger one square, and an area its feet', () => {
    const { rerender } = render(at(5));
    rerender(at(10));
    expect(shape.sizeFt).toBe(20);
    act(() => choices.setKind('trigger'));
    expect(shape.sizeFt).toBe(10);
    rerender(at(5));
    expect(shape.sizeFt).toBe(5);
  });
});
