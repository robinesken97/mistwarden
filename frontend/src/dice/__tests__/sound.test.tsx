// Added for Mistwarden on 2026-12-05.
/**
 * The dice sound: off until this device turns it on, then one rattle per roll
 * this viewer may see, never for someone else's secret roll, at most one per
 * 150 ms, and only while the tab is visible.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { DiceRolledEvent } from '@/types';

const h = vi.hoisted(() => ({
  rolled: [] as Array<(e: DiceRolledEvent) => void>,
  contexts: 0,
  starts: 0,
  visibility: 'visible' as DocumentVisibilityState,
}));

vi.mock('@/dice/layer', () => ({ createDiceLayer: () => ({ el: document.createElement('div'), play: async () => {}, destroy: () => {} }) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'me' } }) }));
vi.mock('@/contexts/CampaignContext', () => ({ useCampaign: () => ({ userRole: 'PLAYER' }) }));
vi.mock('@/contexts/WebSocketContext', () => ({
  useWebSocket: () => ({
    socket: {
      onDiceRolled: (fn: (e: DiceRolledEvent) => void) => h.rolled.push(fn),
      off: (_: string, fn: (e: DiceRolledEvent) => void) => h.rolled.splice(h.rolled.indexOf(fn), 1),
    },
  }),
}));

class FakeAudioContext {
  state: AudioContextState = 'suspended';
  sampleRate = 8000;
  destination = {};
  constructor() { h.contexts++; }
  resume() { this.state = 'running'; return Promise.resolve(); }
  createBuffer(_: number, length: number) { const data = new Float32Array(length); return { getChannelData: () => data }; }
  createBufferSource() { return { buffer: null, connect: () => {}, start: () => { h.starts++; } }; }
  createBiquadFilter() { return { type: '', frequency: { value: 0 }, Q: { value: 0 }, connect: () => {} }; }
  createGain() { return { gain: { value: 0 }, connect: () => {} }; }
}

const roll = (over: Partial<DiceRolledEvent> = {}): DiceRolledEvent => ({
  id: `r${Math.random()}`, userId: 'me', userName: 'Me', expression: '1d20', result: 12,
  breakdown: { expression: '1d20', rolls: [], total: 12, formula: '' }, timestamp: '2026-12-05T20:00:00Z',
  ...over,
} as DiceRolledEvent);

let now = 1_000_000;
async function setup(soundOn: boolean) {
  if (soundOn) window.localStorage.setItem('mistwarden.diceSound', 'on');
  const { default: DiceOverlay } = await import('@/components/campaign/DiceOverlay');
  render(<DiceOverlay />);
  // The first tap after the setting is on unlocks the audio (iOS).
  fireEvent.pointerUp(document.body);
  await act(async () => {});
  return (r: DiceRolledEvent) => { now += 1000; act(() => h.rolled.forEach((fn) => fn(r))); };
}

beforeEach(() => {
  vi.resetModules();
  window.localStorage.clear();
  Object.assign(h, { rolled: [], contexts: 0, starts: 0, visibility: 'visible' });
  vi.stubGlobal('AudioContext', FakeAudioContext);
  vi.spyOn(Date, 'now').mockImplementation(() => now);
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => h.visibility);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('dice sound', () => {
  it('is off by default: no audio is made, and the toggle reads Off', async () => {
    const send = await setup(false);
    send(roll());
    expect(h.contexts).toBe(0);
    expect(h.starts).toBe(0);
    const { DisplaySettings } = await import('@/components/campaign/DisplaySettings');
    render(<DisplaySettings />);
    expect(within(screen.getByRole('radiogroup', { name: 'Dice sound' })).getByRole('radio', { name: 'Off' })).toBeChecked();
  });

  it('turned on in the settings, unlocks at once and rattles once for a roll it can see', async () => {
    const { DisplaySettings } = await import('@/components/campaign/DisplaySettings');
    const { default: DiceOverlay } = await import('@/components/campaign/DiceOverlay');
    render(<><DisplaySettings /><DiceOverlay /></>);
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Dice sound' })).getByRole('radio', { name: 'On' }));
    await act(async () => {});
    expect(window.localStorage.getItem('mistwarden.diceSound')).toBe('on');
    expect(h.contexts).toBe(1);
    act(() => h.rolled.forEach((fn) => fn(roll({ userId: 'someone-else' }))));
    expect(h.starts).toBe(1);
  });

  it('plays for own rolls once unlocked by a tap', async () => {
    const send = await setup(true);
    send(roll());
    expect(h.starts).toBe(1);
  });

  it('stays silent for another player\'s secret roll, which this viewer may not see', async () => {
    const send = await setup(true);
    send(roll({ userId: 'someone-else', secret: true }));
    expect(h.starts).toBe(0);
  });

  it('stays silent while the tab is hidden', async () => {
    const send = await setup(true);
    h.visibility = 'hidden';
    send(roll());
    expect(h.starts).toBe(0);
  });

  it('makes one rattle for rolls that arrive within 150 ms', async () => {
    const send = await setup(true);
    send(roll());
    act(() => { now += 100; h.rolled.forEach((fn) => fn(roll())); });
    act(() => { now += 40; h.rolled.forEach((fn) => fn(roll())); });
    expect(h.starts).toBe(1);
    act(() => { now += 20; h.rolled.forEach((fn) => fn(roll())); });
    expect(h.starts).toBe(2);
  });
});
