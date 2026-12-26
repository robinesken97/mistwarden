// Added for Mistwarden on 2026-12-25.
/**
 * What the rebuilt token editor does that its other tests do not press: the
 * two tiles, "Track hit points", the senses (no rounding of an untouched
 * box, the sheet's values in one press) and Escape around the panel.
 */

import { it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { waitForDialogFocus } from '@/test/dialogFocus';
import type { Token } from '@/types';
import { TokenLayer, TokenType } from '@/types';
import { useGameStore } from '@/stores/gameStore';

const updateToken = vi.fn();
const getCharacter = vi.fn();
const onClose = vi.fn();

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
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock('@/contexts/WebSocketContext', () => ({ useWebSocket: () => ({ socket: null }) }));
vi.mock('@/contexts/CampaignContext', () => ({
  useCampaign: () => ({ campaign: { id: 'campaign-1', memberships: [] }, currentMap: { id: 'map-1', feetPerSquare: 25 }, viewedMap: { id: 'map-1', feetPerSquare: 25 } }),
  useOptionalCampaign: () => null,
}));
vi.mock('@/services/api', () => {
  const client = {
    updateToken: (...args: unknown[]) => updateToken(...args),
    getCharacter: (...args: unknown[]) => getCharacter(...args),
    listAssets: vi.fn().mockResolvedValue({ assets: [], pagination: {} }),
  };
  return { api: client, default: client };
});
vi.mock('@/components/assets/AssetGrid', () => ({ default: () => null }));

import NpcQuickEditor from '../NpcQuickEditor';

const goblin: Token = {
  id: 'goblin', name: 'Goblin', characterId: null, imageUrl: '', position: { x: 0, y: 0 }, size: { width: 1, height: 1 },
  layer: TokenLayer.TOKEN, visible: true, controlledBy: null, rotation: 0, conditions: [], metadata: {},
  type: TokenType.NPC, disposition: null, hp: { current: 7, max: 7, temp: 0 }, showHpBar: false, notes: '', initiative: null, obscured: false,
};

function open(over: Partial<Token> = {}) {
  const token = { ...goblin, ...over };
  useGameStore.getState().setTokens([token]);
  render(<NpcQuickEditor token={token} campaignId="campaign-1" mapId="map-1" onClose={onClose} onTokenUpdate={(t) => useGameStore.getState().replaceToken(t)} />);
}
const sent = () => updateToken.mock.calls.map((call) => call[3]);
const type = (label: string, value: string) => {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
  fireEvent.blur(screen.getByLabelText(label));
};

beforeEach(() => {
  vi.clearAllMocks();
  updateToken.mockResolvedValue({ token: null });
  useGameStore.getState().clearGameState();
});

it.each([['-2', -2], ['', null]])('saves an initiative typed as %j on leaving the tile', async (typed, initiative) => {
  open({ initiative: 14 });
  fireEvent.click(screen.getByRole('button', { name: /Initiative/ }));
  type('Initiative', typed);
  await waitFor(() => expect(sent()).toEqual([{ initiative }]));
});

it('saves a flying height, and nothing when it did not change', () => {
  open({ elevation: 10 });
  fireEvent.click(screen.getByRole('button', { name: /Flying height/ }));
  type('Flying height', '10');
  expect(updateToken).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: /Flying height/ }));
  type('Flying height', '30');
  expect(sent()).toEqual([{ elevation: 30 }]);
});

it('starts tracking hit points at the typed maximum', async () => {
  open({ hp: null });
  fireEvent.change(screen.getByRole('textbox', { name: 'Max HP' }), { target: { value: '22' } });
  fireEvent.click(screen.getByRole('button', { name: 'Track hit points' }));
  await waitFor(() => expect(sent()).toEqual([expect.objectContaining({ hp: { current: 22, max: 22, temp: 0 } })]));
});

it('does not round a sense left untouched', () => {
  open({ sightRadius: 2.4 });
  fireEvent.click(screen.getByRole('button', { name: /^Senses/ }));
  fireEvent.blur(screen.getByLabelText('Darkvision in grid squares'));
  expect(updateToken).not.toHaveBeenCalled();
});

it("takes a linked sheet's senses in one press, in this map's squares", async () => {
  getCharacter.mockResolvedValue({ character: { gameSystem: 'FIFTH_EDITION', data: { darkvisionFeet: 60 } } });
  open({ characterId: 'sheet-1', hp: null });
  fireEvent.click(screen.getByRole('button', { name: /^Senses/ }));
  fireEvent.click(await screen.findByRole('button', { name: 'Use the sheet’s values' }));
  expect(sent()).toEqual([{ sightRadius: 2.4 }]);
});

it('keeps the panel open on Escape in a window it opened', async () => {
  open();
  fireEvent.click(screen.getByRole('button', { name: 'Add condition' }));
  const window = await waitForDialogFocus(screen.getByRole('dialog', { name: 'Add condition' }));
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(onClose).not.toHaveBeenCalled();
});

it.each([['Initiative', '12.5', { initiative: 12 }], ['Flying height', '7,5', { elevation: 8 }]])('reads a typed decimal %s as the old field did', async (label, typed, change) => {
  open();
  fireEvent.click(screen.getByRole('button', { name: new RegExp(label) }));
  type(label, typed);
  await waitFor(() => expect(sent()).toEqual([change]));
});

it('keeps the focus in the editor after a command of a menu, and after its damage form, so Escape closes it', () => {
  open();
  const more = screen.getByRole('button', { name: 'More for the hit points' });
  fireEvent.click(more);
  fireEvent.click(screen.getByRole('menuitem', { name: 'Temporary hit points' }));
  expect(more).toHaveFocus();
  fireEvent.click(screen.getByRole('button', { name: 'Damage' }));
  expect(document.activeElement).not.toBe(document.body);
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
  expect(onClose).toHaveBeenCalled();
});
