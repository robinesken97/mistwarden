// Added for Mistwarden on 2026-12-25.
/** A creature's slots and "x/day" spells in its block (the DM): dots, pips and what a cast spends. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { TokenLayer, TokenType, type NpcStatBlock, type Token } from '@/types';
import { ToastProvider } from '@/contexts/ToastContext';
import { useGameStore } from '@/stores/gameStore';
import { cancelTargets, pressTarget, sendTargets, useTargets } from '@/stores/targetStore';
import type { CreatureCasting, CreatureParts } from '../../creatureParts';
import { settle } from '@/components/character-sheets/fifth-edition/components/justShown';
import SpellGroups from '../SpellGroups';
import { PLACE_SPELL_AREA_EVENT, SpellAreaCampaign } from '@/utils/spells';

const socket = vi.hoisted(() => ({ requestCombat: vi.fn(async () => ({ ok: true, eventId: 'e1' })), updateCreature: vi.fn(async () => ({ ok: true })), emitEffectApply: vi.fn(async () => ({ ok: true })), setEconomy: vi.fn(async () => ({ ok: true })), on: vi.fn(), off: vi.fn(), emit: vi.fn() }));
const campaign = vi.hoisted(() => ({
  campaign: { id: 'c', gameSystem: 'FIFTH_EDITION', automation: {} as Record<string, string> },
  userRole: 'GM', isPreparing: false, viewedMap: { id: 'm', gridSize: 50, width: 1000, height: 1000 },
}));
const library = vi.hoisted(() => [
  { id: 'gb', name: 'Guiding Bolt', level: 1, school: 'Evocation', castingTime: '1 action', range: '120 feet', attackType: 'ranged', damage: '4d6 radiant' },
  { id: 'sh', name: 'Shield', level: 1, school: 'Abjuration', castingTime: '1 reaction', range: 'Self' },
  { id: 'fi', name: 'Fireball', level: 3, school: 'Evocation', castingTime: '1 action', range: '150 feet', saveAbility: 'dexterity', damage: '8d6 fire', higherLevel: '1d6 per slot level above 3rd' },
  { id: 'fo', name: 'Fog Cloud', level: 1, school: 'Conjuration', castingTime: '1 action', range: 'Self', concentration: true },
  { id: 'mm', name: 'Magic Missile', level: 1, school: 'Evocation', castingTime: '1 action', range: '120 feet', damage: '1d4+1 force', projectiles: 3, projectilesPerSlot: 1 },
  { id: 'fs', name: 'Fire Shield', level: 4, school: 'Evocation', castingTime: '1 action', range: 'Self', damage: '2d8 fire' },
  { id: 'is', name: 'Ice Storm', level: 4, school: 'Evocation', castingTime: '1 action', range: '300 feet', saveAbility: 'dexterity', damage: '2d8 bludgeoning;4d6 cold' },
  { id: 'cc', name: 'Cone of Cold', level: 5, school: 'Evocation', castingTime: '1 action', range: 'Self', area: { shape: 'cone', sizeFt: 60 }, saveAbility: 'constitution', damage: '8d8 cold', concentration: true },
  { id: 'ma', name: 'Mage Armor', level: 1, school: 'Abjuration', castingTime: '1 action', range: 'Touch', duration: '8 hours' },
  { id: 'sw', name: 'Spiritual Weapon', level: 2, school: 'Evocation', castingTime: '1 bonus action', range: '60 feet', attackType: 'melee' },
  { id: 'fb', name: 'Flame Blade', level: 2, school: 'Evocation', castingTime: '1 bonus action', range: 'Self', attackType: 'melee', damage: '3d6 fire', concentration: true },
  { id: 'li', name: 'Light', level: 0, school: 'Evocation', castingTime: '1 action', range: 'Touch', duration: '1 hour' },
]);
vi.mock('@/hooks/queries', async (actual) => ({ ...await actual<object>(), useCampaignSpellsQuery: (id: string | null) => ({ data: id ? library : undefined }) }));
vi.mock('@/contexts/WebSocketContext', () => ({ useOptionalWebSocket: () => ({ socket, status: 'connected' }) }));
vi.mock('@/contexts/CampaignContext', () => ({ useOptionalCampaign: () => campaign }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u' } }) }));
vi.mock('@/hooks/useFeatureMappings', () => ({ useFeatureMappingsQuery: () => ({ data: [] }) }));
vi.mock('@/components/character-sheets/fifth-edition/components/LibraryLink', () => ({
  useLinkedSpells: (_: unknown, rows: Array<{ byName: string }>) => ({ linked: rows.map((r) => library.find((s) => s.name.toLowerCase() === r.byName) ?? null), loading: false }),
}));
vi.mock('@/services/api', () => ({ default: { getCampaignSpell: vi.fn(async () => ({ description: 'You make a ranged spell attack against one creature.' })) } }));

const casting: CreatureCasting = {
  trait: 'Spellcasting', innate: false, ability: 'int', saveDc: 14, attackBonus: 6, casterLevel: 9, atWill: [],
  levels: [
    { level: 1, spells: [{ name: 'guiding bolt' }, { name: 'shield' }], slots: { max: 4, used: 0, left: 4 } },
    { level: 3, spells: [{ name: 'fireball' }], slots: { max: 2, used: 1, left: 1 } },
  ],
  perDay: [{ name: 'fog cloud', max: 3, used: 0, left: 3 }],
};
const block = { creatureType: 'Medium humanoid', challengeRating: '6', ac: 12, speed: '30 ft.', hpMax: 40, abilities: { str: 9, dex: 14, con: 11, int: 17, wis: 12, cha: 11 } } as NpcStatBlock;
const token = (id: string, x: number): Token => ({
  id, name: id === 'orc' ? 'Orc' : 'Mage', characterId: null, imageUrl: '', position: { x, y: 2 }, size: { width: 1, height: 1 }, layer: TokenLayer.TOKEN,
  visible: true, controlledBy: null, rotation: 0, conditions: [], metadata: {}, type: TokenType.NPC, disposition: null,
  hp: null, showHpBar: false, initiative: null,
} as Token);

/** 1st level alone: with a higher slot left, Cast asks which. */
const first: Partial<CreatureCasting> = { levels: [casting.levels[0]!], perDay: [] };
const stepSlot = vi.fn(async (_level: number, _step: number) => true);
const stepSpell = vi.fn(async (_name: string, _step: number) => true);
const onRoll = vi.fn();
/** The campaign a placed area would go to: null without a map. */
let map: string | null = null;
function show(over: Partial<CreatureCasting> = {}, extra: Partial<CreatureParts> = {}) {
  const client = new QueryClient();
  const tree = (next: Partial<CreatureCasting>) => {
    const creature = { casting: [{ ...casting, ...next }], stepSlot, stepSpell, ...extra } as unknown as CreatureParts;
    return (
      <QueryClientProvider client={client}>
        <SpellAreaCampaign.Provider value={map}>
          <ToastProvider><SpellGroups tokenId="mage" statBlock={block} creature={creature} onRoll={onRoll} /></ToastProvider>
        </SpellAreaCampaign.Provider>
      </QueryClientProvider>
    );
  };
  const view = render(tree(over));
  return { change: (next: Partial<CreatureCasting>) => view.rerender(tree(next)) };
}
const press = async (name: string | RegExp) => { await act(async () => { fireEvent.click(screen.getByRole('button', { name })); }); };

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
  cancelTargets();
  settle.ms = 0;
  useGameStore.getState().clearGameState();
  useGameStore.getState().setTokens([token('mage', 1), token('orc', 2)]);
  useTargets.setState({ choice: null, refusal: null, sent: {} });
  campaign.campaign.automation = {};
  map = null;
});

describe('a creature\'s spells in its block', () => {
  it('places a spell\'s area from a button, with the creature\'s save DC', async () => {
    map = 'c';
    show({ levels: [{ level: 5, spells: [{ name: 'cone of cold' }], slots: { max: 1, used: 0, left: 1 } }], perDay: [] });
    await press('Cone of Cold');
    const placed = vi.fn();
    window.addEventListener(PLACE_SPELL_AREA_EVENT, placed);
    await press('Place area');
    window.removeEventListener(PLACE_SPELL_AREA_EVENT, placed);
    expect(placed.mock.calls[0]![0].detail).toMatchObject({ label: 'Cone of Cold', config: { shape: 'cone', sizeFt: 60 }, zone: { saveDc: 14 } });
  });

  it('has a group per level with the slot dots, and a press on a dot spends or gives back', async () => {
    show();
    expect(screen.getByText('1st level')).toBeTruthy();
    expect(screen.getByText('3 per day')).toBeTruthy();
    await press(/1st level.*slot 1/i);
    expect(stepSlot).toHaveBeenCalledWith(1, 1);
  });

  it('spends one use of "3/day" as a step, never a number from the view', async () => {
    show();
    await press('Cast Fog Cloud');
    await waitFor(() => expect(stepSpell).toHaveBeenCalledWith('fog cloud', 1));
    expect(screen.queryByRole('button', { name: /Undo: Fog Cloud/ })).toBeNull();
  });

  const fog = (used: number, max = 3): Partial<CreatureCasting> => ({ levels: [], perDay: [{ name: 'fog cloud', max, used, left: max - used }] });

  it('says how many are used and gives one back', async () => {
    show(fog(1));
    expect(screen.getByText('1 of 3 used')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cast Fog Cloud' })).toBeTruthy();
    await press('Undo: Fog Cloud');
    expect(stepSpell).toHaveBeenCalledWith('fog cloud', -1);
  });

  it('shows "Used" and only "Undo" once a spell of 1/day is spent', () => {
    show(fog(1, 1));
    expect(screen.getByText('Used')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Cast Fog Cloud' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Undo: Fog Cloud' }).textContent).toContain('Undo');
  });

  it('keeps a hand mark for a use where the campaign counts by hand', async () => {
    campaign.campaign.automation = { slotsOnCast: 'manual' };
    show(fog(0));
    await press('Cast Fog Cloud');
    expect(stepSpell).not.toHaveBeenCalled();
    await press('Mark Fog Cloud used');
    expect(stepSpell).toHaveBeenCalledWith('fog cloud', 1);
  });

  it('spends the slot of a cast that needs no target', async () => {
    show(first);
    await press('Cast Shield');
    await waitFor(() => expect(stepSlot).toHaveBeenCalledWith(1, 1));
  });

  // No sheet to derive the weapon from: 1d8 + the trait's ability modifier (WIS 12, +1; INT 17, +3), one die more per two slot levels above 2nd.
  it.each([[2, 'wis', '1d8+1'], [3, 'int', '1d8+3'], [4, 'int', '2d8+3'], [6, 'str', '3d8-1']] as const)('sends the first attack of Spiritual Weapon from a slot of level %i with its damage (%s)', async (level, ability, expression) => {
    show({ ...list('spiritual weapon', level), ability });
    await press('Cast Spiritual Weapon');
    await waitFor(() => expect(useTargets.getState().choice).toBeTruthy());
    await act(async () => pressTarget('orc'));
    await waitFor(() => expect(socket.requestCombat).toHaveBeenCalledWith(expect.objectContaining({ kind: 'attack', damage: { expression, parts: [{ expression, type: 'force' }] } }), expect.anything()));
  });

  it.each([['auto', 1], ['suggest', 1], ['manual', 0]] as const)('keeps Spiritual Weapon on the creature once the cast is taken, at its slot (effects %s)', async (effects, times) => {
    campaign.campaign.automation = { effects };
    show(list('spiritual weapon', 4));
    await press('Cast Spiritual Weapon');
    await waitFor(() => expect(useTargets.getState().choice).toBeTruthy());
    expect(socket.emitEffectApply).not.toHaveBeenCalled();
    await act(async () => pressTarget('orc'));
    await waitFor(() => expect(stepSlot).toHaveBeenCalled());
    expect(socket.emitEffectApply).toHaveBeenCalledTimes(times);
    if (times) expect(socket.emitEffectApply).toHaveBeenCalledWith({
      targets: [{ tokenId: 'mage' }], sourceTokenId: 'mage', castEventId: 'e1',
      effect: expect.objectContaining({ name: 'Spiritual Weapon', duration: { rounds: 10 }, modifiers: [{ kind: 'attack', attack: expect.objectContaining({ die: { count: 2, sides: 8 } }) }] }),
    });
  });

  it('keeps no effect of another spell on the creature', async () => {
    show(first);
    await press('Cast Guiding Bolt');
    await waitFor(() => expect(useTargets.getState().choice).toBeTruthy());
    await act(async () => pressTarget('orc'));
    await waitFor(() => expect(stepSlot).toHaveBeenCalled());
    expect(socket.emitEffectApply).not.toHaveBeenCalled();
  });

  const list = (name: string, level = 1): Partial<CreatureCasting> => ({ levels: [], perDay: [], atWill: level ? [] : [{ name }], ...(level && { levels: [{ level, spells: [{ name }], slots: { max: 4, used: 0, left: 4 } }] }) });

  it('asks for the target first and spends once the server took the cast', async () => {
    show(first);
    await press('Cast Guiding Bolt');
    await waitFor(() => expect(useTargets.getState().choice).toBeTruthy());
    expect(useTargets.getState().choice?.source.key).toBe('spell:Spellcasting:1st level:guiding bolt');
    expect(stepSlot).not.toHaveBeenCalled();
    await act(async () => pressTarget('orc'));
    await waitFor(() => expect(stepSlot).toHaveBeenCalledWith(1, 1));
    expect(socket.requestCombat).toHaveBeenCalled();
  });

  it('refuses without a slot left, and the DM casts anyway without spending', async () => {
    show({ levels: [{ level: 1, spells: [{ name: 'shield' }], slots: { max: 2, used: 2, left: 0 } }], perDay: [] });
    await press('Cast Shield');
    expect(screen.getByText('No spell slot left.')).toBeTruthy();
    await press('Cast anyway');
    expect(stepSlot).not.toHaveBeenCalled();
  });

  it('asks before spending where the campaign only suggests', async () => {
    campaign.campaign.automation = { slotsOnCast: 'suggest' };
    show(first);
    await press('Cast Shield');
    expect(await screen.findByText('Spend a 1st-level slot?')).toBeTruthy();
    await press('Keep slot');
    await waitFor(() => expect(screen.queryByText('Spend a 1st-level slot?')).toBeNull());
    expect(stepSlot).not.toHaveBeenCalled();
  });

  it('spends nothing where the campaign counts by hand', async () => {
    campaign.campaign.automation = { slotsOnCast: 'manual' };
    show({ levels: [{ level: 1, spells: [{ name: 'shield' }], slots: { max: 2, used: 0, left: 2 } }], perDay: [] });
    await press('Cast Shield');
    expect(stepSlot).not.toHaveBeenCalled();
  });

  it('offers the higher slot that is left', async () => {
    show();
    await press('Cast Shield');
    await act(async () => { fireEvent.click(screen.getByRole('menuitem', { name: /3rd level/ })); });
    await waitFor(() => expect(stepSlot).toHaveBeenCalledWith(3, 1));
  });

  it('casts once on a double click', async () => {
    stepSlot.mockImplementationOnce(() => new Promise<boolean>(() => undefined));
    show(first);
    await press('Cast Shield');
    await press('Cast Shield');
    expect(stepSlot).toHaveBeenCalledTimes(1);
  });

  it('takes no second click on "Undo" where "Cast" stood: a double click keeps the use', async () => {
    const view = show(fog(0, 1));
    await press('Cast Fog Cloud');
    settle.ms = 10_000;
    view.change(fog(1, 1));
    await press('Undo: Fog Cloud');
    expect(stepSpell.mock.calls).toEqual([['fog cloud', 1]]);
    settle.ms = 0;
    await press('Undo: Fog Cloud');
    expect(stepSpell).toHaveBeenLastCalledWith('fog cloud', -1);
  });

  it('takes no second click where "Undo" left "Cast" and "Mark used" behind', async () => {
    campaign.campaign.automation = { slotsOnCast: 'manual' };
    const view = show(fog(1, 1));
    await press('Undo: Fog Cloud');
    settle.ms = 10_000;
    view.change(fog(0, 1));
    await press('Mark Fog Cloud used');
    await press('Cast Fog Cloud');
    expect(stepSpell.mock.calls).toEqual([['fog cloud', -1]]);
    expect(onRoll).not.toHaveBeenCalled();
  });

  it('takes no click on what the server\'s late answer has just moved', async () => {
    const view = show(fog(1, 1));
    settle.ms = 10_000;
    // A minute after whatever showed it: only the change itself holds.
    const later = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 60_000);
    view.change(fog(0, 1));
    await press('Cast Fog Cloud');
    later.mockRestore();
    expect(useTargets.getState().choice).toBeFalsy();
    expect(stepSpell).not.toHaveBeenCalled();
  });

  it('refuses "Without target" once the last slot went while the target was chosen', async () => {
    const view = show(first);
    await press('Cast Guiding Bolt');
    await waitFor(() => expect(useTargets.getState().choice).toBeTruthy());
    view.change({ ...first, levels: [{ level: 1, spells: [{ name: 'guiding bolt' }], slots: { max: 4, used: 4, left: 0 } }] });
    await act(async () => { useTargets.getState().choice!.without!(); });
    expect(useTargets.getState().refusal?.text).toBe('No spell slot left.');
    expect(stepSlot).not.toHaveBeenCalled();
    expect(onRoll).not.toHaveBeenCalled();
  });

  it('writes Mage Armor\'s AC from the creature\'s DEX', () => {
    show(list('mage armor'));
    expect(document.body.textContent).toContain('AC 15');
  });

  const without = async () => { await waitFor(() => expect(useTargets.getState().choice).toBeTruthy()); await act(async () => { useTargets.getState().choice!.without!(); }); };

  it('shares the darts of Magic Missile out on the map, and spends the slot once it is taken', async () => {
    show(list('magic missile'));
    await press('Cast Magic Missile');
    await waitFor(() => expect(useTargets.getState().choice).toMatchObject({ need: { kind: 'rays', count: 3, darts: true } }));
    expect(useTargets.getState().choice!.mode).toBeUndefined();
    await act(async () => { for (let i = 0; i < 3; i++) pressTarget('orc'); });
    expect(stepSlot).not.toHaveBeenCalled();
    await act(async () => { await sendTargets(); });
    expect(socket.requestCombat).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ kind: 'darts', targetTokenIds: ['orc'], darts: [3], damage: expect.objectContaining({ expression: '1d4+1' }) }), expect.anything());
    expect(stepSlot).toHaveBeenCalledExactlyOnceWith(1, 1);
    expect(onRoll).not.toHaveBeenCalled();
  });

  it('rolls each dart of Magic Missile without a target, and says so on its line', async () => {
    show(list('magic missile'));
    expect(document.body.textContent).toContain('3 \u00d7');
    await press('Cast Magic Missile');
    await without();
    await waitFor(() => expect(onRoll).toHaveBeenCalledTimes(3));
    expect(onRoll).toHaveBeenLastCalledWith('1d4+1', 'Magic Missile Damage 3 of 3');
  });

  it('rolls no damage for a spell whose damage is no part of the cast', async () => {
    show(list('fire shield', 4));
    await press('Cast Fire Shield');
    await waitFor(() => expect(stepSlot).toHaveBeenCalledWith(4, 1));
    expect(onRoll).not.toHaveBeenCalled();
    expect(useTargets.getState().refusal?.text).toBe('Cast Fire Shield, nothing to roll.');
  });

  it('makes no attack at the cast of Flame Blade: it strikes later', async () => {
    show(list('flame blade', 2));
    await press('Cast Flame Blade');
    await waitFor(() => expect(useTargets.getState().refusal?.text).toBe('Cast Flame Blade, nothing to roll.'));
    expect(onRoll).not.toHaveBeenCalled();
  });

  it('rolls every entry of damage that adds up', async () => {
    show(list('ice storm', 4));
    await press('Cast Ice Storm');
    if (!onRoll.mock.calls.length) await without();
    await waitFor(() => expect(onRoll.mock.calls.map((c) => c[0])).toEqual(['2d8', '4d6']));
  });

  it('says a cast that shows nothing', async () => {
    show(list('light', 0));
    await press('Cast Light');
    await waitFor(() => expect(useTargets.getState().refusal?.text).toBe('Cast Light, nothing to roll.'));
  });

  it('sends nothing where the last slot went while the target was chosen', async () => {
    const view = show(first);
    await press('Cast Guiding Bolt');
    await waitFor(() => expect(useTargets.getState().choice).toBeTruthy());
    view.change({ ...first, levels: [{ level: 1, spells: [{ name: 'guiding bolt' }], slots: { max: 4, used: 4, left: 0 } }] });
    await act(async () => pressTarget('orc'));
    await waitFor(() => expect(useTargets.getState().refusal?.text).toBe('No spell slot left.'));
    expect(socket.requestCombat).not.toHaveBeenCalled();
    expect(stepSlot).not.toHaveBeenCalled();
  });

  it('writes a self area with its size and shape, concentration before the DC', () => {
    show(list('cone of cold', 5));
    const text = document.body.textContent!;
    expect(text).toContain('60 ft cone');
    expect(text.indexOf('Concentration')).toBeLessThan(text.indexOf('DC 14'));
  });

  it('says that a spell list could not be read', () => {
    show({}, { unread: true });
    expect(screen.getByText('A spell list of this stat block could not be read. Count it by hand.')).toBeTruthy();
  });

  const toldFog = expect.objectContaining({ kind: 'cast', mapId: 'm', actorTokenId: 'mage', targetTokenIds: [], spell: { name: 'Fog Cloud', slotLevel: 1, id: 'fo' } });

  it.each(['auto', 'suggest', 'manual'])('tells the server of a cast without a target, once, and leaves concentration and turn to it: %s', async (mode) => {
    campaign.campaign.automation = { attackDamage: mode, concentration: mode };
    useGameStore.getState().setTokens([{ ...token('mage', 1), creatureState: { concentration: { spell: 'Bane' } } } as Token, token('orc', 2)], 'm');
    show();
    await press('Cast Fog Cloud');
    await waitFor(() => expect(stepSpell).toHaveBeenCalledWith('fog cloud', 1));
    expect(socket.requestCombat.mock.calls.map((c) => (c as unknown[])[0])).toEqual([toldFog]);
    expect(stepSpell).toHaveBeenCalledTimes(1);
    expect(socket.updateCreature).not.toHaveBeenCalled();
    expect(socket.setEconomy).not.toHaveBeenCalled();
    expect(useTargets.getState().refusal?.text).toBe('Cast Fog Cloud, nothing to roll.');
  });

  it('tells it too of a readied spell let go, whose concentration of holding it is over by then', async () => {
    useGameStore.getState().setTokens([token('mage', 1), token('orc', 2)], 'm');
    useGameStore.setState({ combat: { ...useGameStore.getState().combat, active: true, combatants: [{ tokenId: 'mage', economy: { action: true, reaction: true, readied: { released: true, spell: { name: 'Fog Cloud', slotLevel: 1 } } } }] as never } });
    show();
    await press('Cast Fog Cloud');
    await waitFor(() => expect(socket.requestCombat).toHaveBeenCalledTimes(1));
    expect(socket.requestCombat).toHaveBeenCalledWith(toldFog, expect.anything());
    expect(socket.updateCreature).not.toHaveBeenCalled();
    expect(socket.setEconomy).not.toHaveBeenCalled();
  });

  it('spends and rolls nothing where the server refuses, and "Cast anyway" does it all once', async () => {
    socket.requestCombat.mockResolvedValueOnce({ ok: false, error: 'Concentrating on Bane', anyway: true } as never);
    show();
    await press('Cast Fog Cloud');
    await waitFor(() => expect(useTargets.getState().refusal).toMatchObject({ text: 'Concentrating on Bane', anyway: true }));
    expect(stepSpell).not.toHaveBeenCalled();
    await act(async () => { await sendTargets(true); });
    expect(socket.requestCombat).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'cast', anyway: true }), expect.anything());
    expect(stepSpell).toHaveBeenCalledTimes(1);
  });

  it('tells it too where "Without target" is pressed on the choice, so that Counterspell is asked', async () => {
    show(first);
    await press('Cast Guiding Bolt');
    await waitFor(() => expect(useTargets.getState().choice).toBeTruthy());
    await act(async () => { useTargets.getState().choice!.without!(); });
    await waitFor(() => expect(stepSlot).toHaveBeenCalledWith(1, 1));
    expect(socket.requestCombat).toHaveBeenCalledWith(expect.objectContaining({ kind: 'cast', actorTokenId: 'mage', targetTokenIds: [] }), expect.anything());
  });

  it('keeps a reaction on its card: nothing is told', async () => {
    show(first);
    await press('Cast Shield');
    await waitFor(() => expect(stepSlot).toHaveBeenCalledWith(1, 1));
    expect(socket.requestCombat).not.toHaveBeenCalled();
  });
});
