/**
 * The quick editor reads the scale of the map on screen.
 *
 * While the GM prepares a map, the map on screen is not the table's, and its
 * feet per square can differ: the senses are counted in squares of that map,
 * named with its feet.
 */

import { it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { Token } from '@/types';
import { TokenLayer, TokenType } from '@/types';

const showToast = vi.fn();
const onClose = vi.fn();
const emitMapChange = vi.fn();
const view = vi.hoisted(() => ({ mapId: 'map-1' }));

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
vi.mock('@/contexts/WebSocketContext', () => ({ useWebSocket: () => ({ socket: { emitMapChange } }) }));
vi.mock('@/contexts/CampaignContext', () => ({
  useCampaign: () => ({ campaign: { id: 'campaign-1', memberships: [] }, currentMap: { id: 'map-table', feetPerSquare: 5 }, viewedMap: { id: view.mapId, feetPerSquare: 10 } }),
}));
const api = vi.hoisted(() => ({
  deleteToken: vi.fn(),
  updateToken: vi.fn(),
  listAssets: vi.fn(),
}));
vi.mock('@/services/api', () => ({ api, default: api }));
vi.mock('@/components/assets/AssetGrid', () => ({ default: () => null }));

import { useGameStore } from '@/stores/gameStore';
import NpcQuickEditor from '../NpcQuickEditor';

const goblin: Token = {
  id: 'goblin', name: 'Goblin', characterId: null, imageUrl: '', position: { x: 0, y: 0 }, size: { width: 1, height: 1 },
  layer: TokenLayer.TOKEN, visible: true, controlledBy: null, rotation: 0, conditions: [], metadata: {},
  type: TokenType.NPC, disposition: null, hp: null, showHpBar: false, notes: '', initiative: null, obscured: false,
};

beforeEach(() => {
  vi.clearAllMocks();
  api.listAssets.mockResolvedValue({ assets: [], pagination: {} });
  api.updateToken.mockResolvedValue({});
  view.mapId = 'map-1';
  useGameStore.getState().clearGameState();
});

const editor = () => <NpcQuickEditor token={goblin} campaignId="campaign-1" mapId="map-1" onClose={onClose} onTokenUpdate={() => {}} />;

it('names the feet of a square as the map on screen measures them', () => {
  render(<NpcQuickEditor token={goblin} campaignId="campaign-1" mapId="map-1" onClose={onClose} onTokenUpdate={() => {}} />);
  fireEvent.click(screen.getByRole('button', { name: /^Senses/ }));
  expect(screen.getByText('In squares, 10 ft each.')).toBeInTheDocument();
});

it('closes when another map comes on screen, writing what was typed to the map it was opened on', async () => {
  useGameStore.getState().setTokens([{ ...goblin, statBlock: { ac: 15, speed: '30 ft.', abilities: { str: 10, dex: 14, con: 10, int: 10, wis: 8, cha: 8 } } }], 'map-1');
  const { rerender, unmount } = render(editor());
  fireEvent.click(screen.getByRole('button', { name: 'More for the stat block' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Edit' }));
  fireEvent.change(screen.getByPlaceholderText('30 ft., fly 60 ft.'), { target: { value: '25 ft.' } });
  expect(onClose).not.toHaveBeenCalled();
  view.mapId = 'map-2';
  rerender(editor());
  expect(onClose).toHaveBeenCalled();
  await act(async () => unmount());
  expect(api.updateToken).toHaveBeenCalledWith('campaign-1', 'map-1', 'goblin', { statBlock: expect.objectContaining({ speed: '25 ft.' }) });
});

it('closes when its token is deleted', () => {
  useGameStore.getState().setTokens([goblin], 'map-1');
  render(editor());
  expect(onClose).not.toHaveBeenCalled();
  act(() => useGameStore.getState().removeToken('goblin', 'map-1'));
  expect(onClose).toHaveBeenCalled();
});
