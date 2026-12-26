/**
 * Damage in Edit Token takes a creature's temporary hit points first.
 *
 * A character's damage from the roster comes off temporary hit points first
 * and only the rest off current hit points, as 5E and Fantasy d20 say.
 * A creature's damage in Edit Token came straight off current hit points and
 * left the temporary ones where they were. It now follows the same rule, and
 * healing restores current hit points only.
 *
 * Each is sent as the change (hpChange), which the server makes on the hit
 * points stored when it lands (F13): two changes made at once both count.
 */

import { it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import type { Token } from '@/types';
import { TokenLayer, TokenType } from '@/types';
import { useGameStore } from '@/stores/gameStore';
import { applyTokenHpChange } from '@/utils/rules/hitPoints';

const showToast = vi.fn();
const updateToken = vi.fn();

vi.mock('framer-motion', () => {
  const MotionDiv = (props: Record<string, unknown>) => {
    const { children, ...rest } = props as { children?: unknown } & Record<string, unknown>;
    const plain = Object.fromEntries(Object.entries(rest).filter(([k]) => !/^(initial|animate|exit|transition|layout|whileHover|whileTap)$/.test(k)));
    return <div {...(plain as Record<string, unknown>)}>{children as never}</div>;
  };
  return {
    useDragControls: () => ({ start: () => {} }),
    useReducedMotionConfig: () => false,
    useIsPresent: () => true,
    motion: new Proxy({}, { get: () => MotionDiv }),
    AnimatePresence: ({ children }: { children?: unknown }) => <>{children as never}</>,
  };
});
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }) }));
vi.mock('@/contexts/WebSocketContext', () => ({ useWebSocket: () => ({ socket: { emitMapChange: vi.fn() } }) }));
vi.mock('@/contexts/CampaignContext', () => ({
  useCampaign: () => ({ campaign: { id: 'campaign-1', memberships: [] }, currentMap: { id: 'map-1', feetPerSquare: 5 }, viewedMap: { id: 'map-1', feetPerSquare: 5 } }),
  useOptionalCampaign: () => null,
}));
vi.mock('@/services/api', () => {
  const client = { updateToken: (...args: unknown[]) => updateToken(...args), listAssets: vi.fn().mockResolvedValue({ assets: [], pagination: {} }) };
  return { api: client, default: client };
});
vi.mock('@/components/assets/AssetGrid', () => ({ default: () => null }));

import NpcQuickEditor from '../NpcQuickEditor';

const goblin: Token = {
  id: 'goblin', name: 'Goblin', characterId: null, imageUrl: '', position: { x: 0, y: 0 }, size: { width: 1, height: 1 },
  layer: TokenLayer.TOKEN, visible: true, controlledBy: null, rotation: 0, conditions: [], metadata: {},
  type: TokenType.NPC, disposition: null, hp: { current: 20, max: 30, temp: 8 }, showHpBar: false, notes: '', initiative: null, obscured: false,
};

function open(token: Token = goblin) {
  useGameStore.getState().setTokens([token]);
  render(<NpcQuickEditor token={token} campaignId="campaign-1" mapId="map-1" onClose={() => {}} onTokenUpdate={(t) => useGameStore.getState().replaceToken(t)} />);
}

const sent = () => updateToken.mock.calls.map((call) => (call[3] as { hp?: unknown; hpChange?: unknown }));
type Change = { delta: number } | { temp: number } | { current: number };
/** The server's rule (rules/hitPoints.ts, the same file on both sides): the change made on the hit points stored. */
const applied = (hp: NonNullable<Token['hp']>, change: Change) => applyTokenHpChange(hp, change);

beforeEach(() => {
  showToast.mockClear();
  // The server answers with the token as changed, which the editor takes.
  let stored: Token = goblin;
  updateToken.mockReset().mockImplementation((_c: string, _m: string, _id: string, { hpChange, ...changes }: Partial<Token> & { hpChange?: Change }) => {
    stored = { ...stored, ...changes, ...(hpChange && stored.hp && { hp: applied(stored.hp, hpChange) }) };
    return Promise.resolve({ token: stored });
  });
  useGameStore.getState().clearGameState();
});

const type = (amount: string) => fireEvent.change(screen.getByRole('textbox', { name: 'Hit points' }), { target: { value: amount } });
/** A choice behind the "..." of the hit points. */
const choose = (name: string | RegExp) => {
  fireEvent.click(screen.getByRole('button', { name: 'More for the hit points' }));
  fireEvent.click(screen.getByRole('menuitem', { name }));
};
const storedHp = () => useGameStore.getState().tokens.goblin?.hp;

it('heals current hit points only', async () => {
  open();
  type('1');
  fireEvent.click(screen.getByRole('button', { name: 'Heal' }));
  await waitFor(() => expect(sent()).toHaveLength(1));
  expect(sent()[0]).toEqual({ hpChange: { delta: 1 } });
  await waitFor(() => expect(storedHp()).toEqual({ current: 21, max: 30, temp: 8 }));
});

it('sets current hit points to a typed number, keeping temporary hit points', async () => {
  open();
  type('12');
  choose('Set hit points');
  await waitFor(() => expect(sent()).toHaveLength(1));
  expect(sent()[0]).toEqual({ hpChange: { current: 12 } });
  await waitFor(() => expect(storedHp()).toEqual({ current: 12, max: 30, temp: 8 }));
});

it('holds a typed number at the maximum', async () => {
  open();
  type('99');
  choose('Set hit points');
  await waitFor(() => expect(sent()).toHaveLength(1));
  expect(sent()[0]).toEqual({ hpChange: { current: 30 } });
});

it.each([['5', 5], ['', 0]])('gives temporary hit points from %j, so that nothing typed clears them', async (typed, temp) => {
  open();
  type(typed);
  choose('Temporary hit points');
  await waitFor(() => expect(sent()).toHaveLength(1));
  expect(sent()[0]).toEqual({ hpChange: { temp } });
});

it('opens the damage form with half of what was typed, rounded down', () => {
  open();
  type('9');
  choose('Half damage 4');
  expect(document.getElementById('hp-amount-goblin')).toHaveDisplayValue('4');
});

it('offers no half of nothing', () => {
  open();
  fireEvent.click(screen.getByRole('button', { name: 'More for the hit points' }));
  expect(screen.getByRole('menuitem', { name: 'Half damage 0' })).toBeDisabled();
});

it('never sends the hit points whole for a change: one made elsewhere meanwhile is kept', async () => {
  open();
  // Another tab dealt 5 damage after this editor opened; the store here has not heard yet.
  updateToken.mockImplementationOnce((_c: string, _m: string, _id: string, { hpChange }: { hpChange: Change }) =>
    Promise.resolve({ token: { ...goblin, hp: applied({ current: 20, max: 30, temp: 3 }, hpChange) } }));
  type('1');
  fireEvent.click(screen.getByRole('button', { name: 'Heal' }));
  await waitFor(() => expect(sent()).toHaveLength(1));
  expect(sent()[0]).not.toHaveProperty('hp');
  await waitFor(() => expect(storedHp()).toEqual({ current: 21, max: 30, temp: 3 }));
});
