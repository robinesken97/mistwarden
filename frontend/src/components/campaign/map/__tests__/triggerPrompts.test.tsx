// Added for Mistwarden on 2026-12-14 (p10 trig-item).
/**
 * The DM's trigger cards: one per `trigger.fired` id (sent again on a
 * rejoin), Resolve and Skip answered with `trigger.resolve`, the outcome of
 * `area.damage` as the log line, Apply in suggest dealing it with its type.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/contexts/ToastContext';
import ToastContainer from '@/components/common/ToastContainer';
import { TableNoticeHost } from '@/components/campaign/DeathSaveTurnNotice';
import type { AreaDamageEvent, TriggerFiredEvent } from '@/types/areas';
import { useTableChrome } from '@/stores/tableChromeStore';
import { TableTriggerPrompts } from '../TriggerPrompts';

const listeners = new Map<string, (data: unknown) => void>();
const socket = {
  onTriggerFired: (cb: (d: unknown) => void) => listeners.set('trigger.fired', cb),
  onTriggerResolved: (cb: (d: unknown) => void) => listeners.set('trigger.resolved', cb),
  onAreaDamage: (cb: (d: unknown) => void) => listeners.set('area.damage', cb),
  onTrapNoticed: (cb: (d: unknown) => void) => listeners.set('trap.noticed', cb),
  onAreasState: (cb: (d: unknown) => void) => listeners.set('areas:state', cb),
  onAreaAdded: (cb: (d: unknown) => void) => listeners.set('area:added', cb),
  onAreaRemoved: (cb: (d: unknown) => void) => listeners.set('area:removed', cb),
  onAreasCleared: (cb: (d: unknown) => void) => listeners.set('areas:cleared', cb),
  off: vi.fn(),
  isConnected: vi.fn(() => true),
  resolveTrigger: vi.fn(async ({ id }: { id: string }) => ({ ok: true as const, id })),
  changeCharacterHp: vi.fn(async (_data: unknown): Promise<unknown> => ({ ok: true })),
  emitTokenDamage: vi.fn(async (_data: unknown): Promise<unknown> => ({ ok: true })),
};
vi.mock('@/contexts/WebSocketContext', () => ({ useWebSocket: () => ({ socket }), useOptionalWebSocket: () => ({ socket }) }));

const fired: TriggerFiredEvent = {
  id: 'c1', areaId: 'a1', mapId: 'm1', tokenId: 'brann', characterId: 'char-brann', tokenName: 'Brann', name: 'Glyph of Warding', spellId: null,
  dice: '5d8', damageType: 'fire', save: { ability: 'dex', dc: 14 }, hidden: true, onceOnly: true, mode: 'suggest', triggerOn: 'enter',
};
const dealt: AreaDamageEvent = {
  areaId: 'a1', mapId: 'm1', tokenId: 'brann', characterId: 'char-brann', name: 'Glyph of Warding', when: 'trigger', mode: 'suggest',
  dice: '5d8', damageType: 'fire', rolled: 26, save: { ability: 'dex', dc: 14, total: 9, passed: false }, amount: 26, applied: false,
};
const send = (event: string, data: unknown) => act(() => listeners.get(event)!(data));

beforeEach(() => {
  cleanup();
  listeners.clear();
  vi.clearAllMocks();
  render(<QueryClientProvider client={new QueryClient()}><ToastProvider><TableNoticeHost /><ToastContainer /><TableTriggerPrompts /></ToastProvider></QueryClientProvider>);
});

describe('the DM\'s trigger card', () => {
  it('shows one card per trigger, however often it is sent, with the Hidden pill and the dice', async () => {
    send('trigger.fired', fired);
    send('trigger.fired', fired);
    expect(screen.getAllByRole('region', { name: 'Trigger Glyph of Warding' })).toHaveLength(1);
    expect(screen.getByText('Brann')).toBeTruthy();
    expect(screen.getByText('Hidden')).toBeTruthy();
    expect(screen.getByText((_, el) => el?.textContent === 'DC 14 DEX')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Skip' }));
    expect(socket.resolveTrigger).toHaveBeenCalledWith({ id: 'c1', choice: 'skip' });
    send('trigger.resolved', { id: 'c1', areaId: 'a1', mapId: 'm1', choice: 'skip' });
    expect(screen.queryByRole('region', { name: 'Trigger Glyph of Warding' })).toBeNull();
  });

  it('says the outcome after Resolve and, in suggest, applies the damage with its type', async () => {
    send('trigger.fired', fired);
    await userEvent.click(screen.getByRole('button', { name: 'Resolve' }));
    expect(socket.resolveTrigger).toHaveBeenCalledWith({ id: 'c1', choice: 'resolve' });
    send('trigger.resolved', { id: 'c1', areaId: 'a1', mapId: 'm1', choice: 'resolve' });
    send('area.damage', dealt);
    const card = screen.getByRole('region', { name: 'Trigger Glyph of Warding, resolved' });
    expect(card).toHaveTextContent('Brann set off Glyph of Warding and would take 26.');
    // The save is a line of parts under it: DC and ability, the d20's total, the outcome word.
    expect(card.querySelector('[data-save-parts]')?.textContent).toBe('DC 14 DEX9Fail');
    expect(card).toHaveTextContent('Glyph of Warding is gone, it was once only.');
    await userEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(socket.changeCharacterHp).toHaveBeenCalledWith({ characterId: 'char-brann', delta: -26, damageType: 'fire', magical: true, trap: true });
    expect(screen.queryByRole('region', { name: /Trigger Glyph of Warding/ })).toBeNull();
  });

  it('sends the share\'s id back with Apply, so the server deals it once', async () => {
    send('trigger.fired', fired);
    send('trigger.resolved', { id: 'c1', areaId: 'a1', mapId: 'm1', choice: 'resolve' });
    send('area.damage', { ...dealt, shareId: 's1' });
    await userEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(socket.changeCharacterHp).toHaveBeenCalledWith(expect.objectContaining({ shareId: 's1' }));
  });

  it('manual: the lead says what to roll, the save line holds the DC and the ability only', async () => {
    send('trigger.fired', { ...fired, mode: 'manual' });
    await userEvent.click(screen.getByRole('button', { name: 'Resolve' }));
    send('trigger.resolved', { id: 'c1', areaId: 'a1', mapId: 'm1', choice: 'resolve' });
    const { rolled: _r, amount: _a, ...manual } = dealt;
    send('area.damage', { ...manual, mode: 'manual', save: { ability: 'dex', dc: 14 } });
    const card = screen.getByRole('region', { name: 'Trigger Glyph of Warding, resolved' });
    expect(card).toHaveTextContent('Brann set off Glyph of Warding. Roll 5d8.');
    expect(card.querySelector('[data-save-parts]')?.textContent).toBe('DC 14 DEX');
  });

  it('says how a glyph went off: caught in its burst, its door opened, the DM, and a spell it holds (D3)', () => {
    send('trigger.fired', { ...fired, id: 'b', burstFt: 20 });
    expect(screen.getByText(/is caught in the/)).toHaveTextContent('Brann is caught in the Glyph of Warding burst (20 ft).');
    send('trigger.fired', { ...fired, id: 'd', triggerOn: 'door' });
    expect(screen.getByText(/opens the door/)).toHaveTextContent('Brann opens the door the Glyph of Warding wards.');
    send('trigger.fired', { ...fired, id: 's', triggerOn: 'manual', dice: null, damageType: null, save: undefined, storedSpell: { id: null, name: 'Hold Person', level: 3 } });
    expect(screen.getByText(/sets off the/)).toHaveTextContent('Brann sets off the Glyph of Warding.');
    expect(screen.getByText(/It holds Hold Person \(level 3\)/)).toBeTruthy();
  });

  it('says a glyph went off with nobody to catch, and offers only to close it', () => {
    send('trigger.fired', { ...fired, id: 'n', tokenId: null, tokenName: '', characterId: undefined, triggerOn: 'door' });
    expect(screen.getByText(/went off with nobody/)).toHaveTextContent('The Glyph of Warding went off with nobody there to catch.');
    expect(screen.getByText(/Nobody to deal it to/)).toBeTruthy();
  });

  it('closes a card the server no longer holds', async () => {
    socket.resolveTrigger.mockResolvedValueOnce({ ok: false, error: 'That trigger is no longer waiting' } as never);
    send('trigger.fired', { ...fired, mode: 'auto', hidden: false });
    expect(screen.queryByText('Hidden')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Resolve' }));
    expect(screen.queryByRole('region', { name: 'Trigger Glyph of Warding' })).toBeNull();
  });

  it('says a crossing as one: its own title and what the DM answers, a drop closes it without a word', async () => {
    send('trigger.fired', { ...fired, id: 'x', tokenName: 'Goblin', name: 'Moonbeam', onceOnly: false, hidden: false, crossingTurn: 'turn-1' });
    const card = screen.getByRole('region', { name: 'Crossed Moonbeam' });
    expect(card).toHaveTextContent('Goblin passed through it. Resolve if its way led through.');
    expect(screen.getByRole('heading', { name: 'Crossed Moonbeam' })).toBeTruthy();
    // A crossing deals in the zone's own mode (the effects tile), not the glyph's (Attack and damage).
    expect(card).toHaveTextContent('Automation, Effects');
    expect(card).not.toHaveTextContent('Attack and damage');
    await send('trigger.resolved', { id: 'x', areaId: 'a1', mapId: 'm1', choice: 'skip' });
    expect(screen.queryByRole('region', { name: 'Crossed Moonbeam' })).toBeNull();
    expect(socket.resolveTrigger).not.toHaveBeenCalled();
  });

  it('says what a resolved crossing did: the creature crossed the zone', async () => {
    send('trigger.fired', { ...fired, id: 'y', tokenName: 'Goblin', name: 'Moonbeam', onceOnly: false, hidden: false, crossingTurn: 'turn-1' });
    await userEvent.click(screen.getByRole('button', { name: 'Resolve' }));
    send('trigger.resolved', { id: 'y', areaId: 'a1', mapId: 'm1', choice: 'resolve' });
    send('area.damage', { ...dealt, tokenId: 'brann' });
    expect(screen.getByRole('region', { name: 'Crossed Moonbeam, resolved' })).toHaveTextContent('Goblin crossed Moonbeam and would take 26.');
  });
});

describe('a fired trap with attacks, two kinds of damage or a condition', () => {
  const darts: TriggerFiredEvent = { ...fired, id: 'd1', name: 'Dart Trap', dice: '1d4', damageType: 'piercing', save: undefined, extra: { dice: '1d6', damageType: 'poison' }, attack: { bonus: 8, count: 3, targets: 'trigger' } };
  const roll = (face: number, outcome: 'hit' | 'miss' | null) => ({ tokenId: 'brann', name: 'Brann', face, total: face + 8, ac: outcome === null ? null : 15, outcome });
  const hit = (amounts: [number, number], over: Partial<AreaDamageEvent> = {}): AreaDamageEvent => ({
    ...dealt, name: 'Dart Trap', damageType: 'piercing', save: undefined, amount: amounts[0] + amounts[1], magical: false,
    parts: [{ type: 'piercing', amount: amounts[0], dice: '1d4' }, { type: 'poison', amount: amounts[1], dice: '1d6' }], ...over,
  });
  const resolve = (event: TriggerFiredEvent, attacks?: unknown[]) => {
    send('trigger.fired', event);
    send('trigger.resolved', { id: event.id, areaId: 'a1', mapId: 'm1', choice: 'resolve', ...(attacks && { attacks }) });
  };
  const rows = () => screen.getAllByRole('listitem');

  it('says of a stored spell\'s area that a spell dealt it, so that its defenses are met as a spell\'s', async () => {
    const goblin = { tokenId: 'goblin', characterId: undefined };
    resolve({ ...darts, attack: undefined, extra: undefined, spellId: 'spell-1', tokenId: 'goblin', tokenName: 'Goblin', characterId: undefined, dice: '1d6', damageType: 'fire' });
    send('area.damage', hit([3, 4], goblin));
    await userEvent.click(screen.getByRole('button', { name: /^Apply/ }));
    expect(socket.emitTokenDamage).toHaveBeenCalledWith(expect.objectContaining({ tokenId: 'goblin', spell: true }));
  });

  it('has a row per attack roll, the miss with nothing to apply, and deals each hit once', async () => {
    const goblin = { tokenId: 'goblin', characterId: undefined };
    resolve({ ...darts, tokenId: 'goblin', tokenName: 'Goblin', characterId: undefined }, [{ ...roll(12, 'hit'), ...goblin }, { ...roll(2, 'miss'), ...goblin }, { ...roll(20, 'hit'), ...goblin }]);
    send('area.damage', hit([3, 4], goblin));
    send('area.damage', hit([5, 6], { ...goblin, critical: true }));
    expect(rows()).toHaveLength(3);
    expect(rows()[0]).toHaveTextContent('20 against AC 15');
    expect(rows()[1]).toHaveTextContent('Miss');
    expect(rows()[2]).toHaveTextContent('Critical hit');
    expect(screen.getAllByRole('button', { name: /^Apply/ })).toHaveLength(2);
    await userEvent.dblClick(screen.getAllByRole('button', { name: /^Apply/ })[0]);
    expect(socket.emitTokenDamage).toHaveBeenCalledTimes(1);
    expect(socket.emitTokenDamage).toHaveBeenCalledWith({ mapId: 'm1', tokenId: 'goblin', parts: [{ amount: 3, type: 'piercing' }, { amount: 4, type: 'poison' }], magical: false, trap: true });
    expect(rows()[0]).toHaveTextContent('Applied');
    expect(screen.getAllByRole('button', { name: /^Apply/ })).toHaveLength(1);
    await userEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('region', { name: /Dart Trap/ })).toBeNull();
  });

  it('deals a character a hit of two types as one change, the critical hit said', async () => {
    resolve(darts, [roll(20, 'hit')]);
    send('area.damage', hit([5, 6], { critical: true }));
    expect(rows()).toHaveLength(1);
    await userEvent.click(screen.getByRole('button', { name: 'Apply 5 piercing and 6 poison to Brann' }));
    expect(socket.changeCharacterHp.mock.calls.map(([data]) => data)).toEqual([
      { characterId: 'char-brann', parts: [{ amount: 5, type: 'piercing' }, { amount: 6, type: 'poison' }], magical: false, trap: true, critical: true },
    ]);
    expect(rows()[0]).toHaveTextContent('Applied');
    expect(screen.queryByRole('button', { name: /^Apply/ })).toBeNull();
  });

  it('steps aside for the player preview, and comes back with what was applied still applied', async () => {
    resolve(darts, [roll(12, 'hit'), roll(13, 'hit')]);
    send('area.damage', hit([3, 4]));
    send('area.damage', hit([1, 2]));
    await userEvent.click(screen.getAllByRole('button', { name: /^Apply/ })[0]);
    act(() => useTableChrome.setState({ playerPreview: true }));
    expect(screen.queryByRole('region', { name: /Dart Trap/ })).toBeNull();
    // One that comes meanwhile waits as well.
    send('trigger.fired', { ...fired, id: 'later' });
    expect(screen.queryByRole('region')).toBeNull();
    act(() => useTableChrome.setState({ playerPreview: false }));
    expect(screen.getByRole('region', { name: 'Trigger Glyph of Warding' })).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: /^Open: Trigger Dart Trap/ }));
    expect(screen.getAllByRole('button', { name: /^Apply/ })).toHaveLength(1);
    expect(socket.changeCharacterHp).toHaveBeenCalledTimes(1);
  });

  it('keeps the row on offer after a refusal and says it, and takes it off where no answer came', async () => {
    const goblin = { tokenId: 'goblin', characterId: undefined };
    resolve({ ...darts, tokenId: 'goblin', characterId: undefined }, [{ ...roll(12, 'hit'), ...goblin }]);
    send('area.damage', hit([3, 4], goblin));
    socket.emitTokenDamage.mockResolvedValueOnce({ ok: false, error: 'That token is gone' });
    await userEvent.click(screen.getByRole('button', { name: /^Apply/ }));
    expect(screen.getByText('That token is gone')).toBeTruthy();
    socket.isConnected.mockReturnValueOnce(false);
    await userEvent.click(screen.getByRole('button', { name: /^Apply/ }));
    expect(socket.emitTokenDamage).toHaveBeenCalledTimes(1);
    socket.emitTokenDamage.mockResolvedValueOnce({ ok: false, error: 'No answer', local: true });
    await userEvent.click(screen.getByRole('button', { name: /^Apply/ }));
    expect(screen.queryByRole('button', { name: /^Apply/ })).toBeNull();
    expect(rows()[0]).toHaveTextContent('No answer, check the hit points');
  });

  it('shows the condition that always applies as a chip with the DC to get free, with nothing dealt', () => {
    resolve({ ...fired, id: 'n1', name: 'Falling Net', dice: null, damageType: null, save: undefined, conditionAlways: 'restrained', escape: { ability: 'str', dc: 10 } });
    expect(rows()[0]).toHaveTextContent('Restrained, DC 10 STR to get free');
    expect(screen.queryByRole('button', { name: /^Apply/ })).toBeNull();
  });

  it('closes a trap skipped on another page', () => {
    send('trigger.fired', darts);
    expect(screen.getByRole('region', { name: 'Trigger Dart Trap' })).toHaveTextContent('3 attacks at +8');
    send('trigger.resolved', { id: 'd1', areaId: 'a1', mapId: 'm1', choice: 'skip' });
    expect(screen.queryByRole('region', { name: 'Trigger Dart Trap' })).toBeNull();
  });

  it("passes on that no attack roll dealt it, so a defense against nonmagical attacks does not hold", async () => {
    resolve({ ...fired, id: 'p1', name: 'Pit', dice: null, damageType: null, save: undefined, fallFt: 20, tokenId: 'goblin', characterId: undefined });
    send('area.damage', { ...dealt, tokenId: 'goblin', characterId: undefined, name: 'Pit', dice: '2d6', damageType: 'bludgeoning', save: undefined, amount: 7, magical: false, attack: false });
    expect(rows()[0]).toHaveTextContent('Falls 20 ft');
    await userEvent.click(screen.getByRole('button', { name: /^Apply/ }));
    expect(socket.emitTokenDamage).toHaveBeenCalledWith({ mapId: 'm1', tokenId: 'goblin', parts: [{ amount: 7, type: 'bludgeoning' }], magical: false, attack: false, trap: true });
  });

  it('says what to roll by hand in manual', () => {
    resolve({ ...darts, mode: 'manual' });
    expect(screen.getByRole('region', { name: 'Trigger Dart Trap, resolved' })).toHaveTextContent('Roll 3 attacks at +8, and the damage of each hit.');
  });

  it('a crossing of a zone with a save and no dice (Web) is rolled by Resolve, and says so', () => {
    send('trigger.fired', { ...fired, id: 'z', tokenName: 'Brann', name: 'Web', onceOnly: false, hidden: false, dice: null, damageType: null, save: { ability: 'dex', dc: 13 }, condition: 'restrained', crossingTurn: 'turn-1' });
    const card = screen.getByRole('region', { name: 'Crossed Web' });
    expect(card).toHaveTextContent('Brann\'s save');
    expect(card).not.toHaveTextContent('The trigger has no dice.');
  });

  it('a resolved crossing with no dice (Web) is worded as a crossing, with no row where nothing was said', async () => {
    send('trigger.fired', { ...fired, id: 'z', tokenName: 'Brann', name: 'Web', onceOnly: false, hidden: false, dice: null, damageType: null, save: { ability: 'dex', dc: 13 }, condition: 'restrained', crossingTurn: 'turn-1' });
    send('trigger.resolved', { id: 'z', areaId: 'a1', mapId: 'm1', choice: 'resolve' });
    const card = screen.getByRole('region', { name: 'Crossed Web, resolved' });
    expect(card).toHaveTextContent('Brann crossed Web.');
    expect(screen.queryByRole('listitem')).toBeNull();
  });
});
