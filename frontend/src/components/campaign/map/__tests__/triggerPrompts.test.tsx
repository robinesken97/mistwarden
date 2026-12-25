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
import { TableNoticeHost } from '@/components/campaign/DeathSaveTurnNotice';
import type { AreaDamageEvent, TriggerFiredEvent } from '@/types/areas';
import { TableTriggerPrompts } from '../TriggerPrompts';

const listeners = new Map<string, (data: unknown) => void>();
const socket = {
  onTriggerFired: (cb: (d: unknown) => void) => listeners.set('trigger.fired', cb),
  onTriggerResolved: (cb: (d: unknown) => void) => listeners.set('trigger.resolved', cb),
  onAreaDamage: (cb: (d: unknown) => void) => listeners.set('area.damage', cb),
  off: vi.fn(),
  resolveTrigger: vi.fn(async ({ id }: { id: string }) => ({ ok: true as const, id })),
  emitCharacterHpUpdate: vi.fn(),
  emitTokenDamage: vi.fn(async () => ({ ok: true })),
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
  render(<QueryClientProvider client={new QueryClient()}><ToastProvider><TableNoticeHost /><TableTriggerPrompts /></ToastProvider></QueryClientProvider>);
});

describe('the DM\'s trigger card', () => {
  it('shows one card per trigger, however often it is sent, with the Hidden pill and the dice', async () => {
    send('trigger.fired', fired);
    send('trigger.fired', fired);
    expect(screen.getAllByRole('region', { name: 'Trigger Glyph of Warding' })).toHaveLength(1);
    expect(screen.getByText('Brann')).toBeTruthy();
    expect(screen.getByText('Hidden')).toBeTruthy();
    expect(screen.getByText('DC 14 DEX')).toBeTruthy();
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
    expect(socket.emitCharacterHpUpdate).toHaveBeenCalledWith({ characterId: 'char-brann', delta: -26, damageType: 'fire', magical: true });
    expect(screen.queryByRole('region', { name: /Trigger Glyph of Warding/ })).toBeNull();
  });

  it('sends the share\'s id back with Apply, so the server deals it once', async () => {
    send('trigger.fired', fired);
    send('trigger.resolved', { id: 'c1', areaId: 'a1', mapId: 'm1', choice: 'resolve' });
    send('area.damage', { ...dealt, shareId: 's1' });
    await userEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(socket.emitCharacterHpUpdate).toHaveBeenCalledWith(expect.objectContaining({ shareId: 's1' }));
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
