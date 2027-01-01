/**
 * The Token Manager says why the server refused.
 *
 * Every action but Move to scene reported a refusal as a fixed sentence, such
 * as "Failed to add token to map.", so a GM who hit the limit of 1,000 tokens
 * on a map, a rate limit or a picture the server would not take had nothing
 * to go on. Each now shows the server's reason, and the fixed sentence only
 * when there is none.
 */

import { it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { waitForDialogFocus } from '@/test/dialogFocus';
import userEvent from '@testing-library/user-event';
import type { Token } from '@/types';
import { TokenLayer, TokenType } from '@/types';
import { useGameStore } from '@/stores/gameStore';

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
vi.mock('@/contexts/CampaignContext', () => ({
  useCampaign: () => ({
    campaign: { id: 'campaign-1', spiritLayerTool: true, memberships: [], maps: [{ id: 'map-1', name: 'Cave' }] },
    currentMap: { id: 'map-1', width: 20, height: 20 },
    viewedMap: { id: 'map-1', width: 20, height: 20 },
  }),
}));
vi.mock('@/contexts/WebSocketContext', () => ({ useWebSocket: () => ({ socket: null }) }));
vi.mock('@/components/assets/AssetGrid', () => ({ default: () => null }));

const api = vi.hoisted(() => ({ addToken: vi.fn(), updateToken: vi.fn(), deleteToken: vi.fn(), uploadAsset: vi.fn(), listAssets: vi.fn() }));
vi.mock('@/services/api', () => ({ api, default: api }));

import TokenManager from '../TokenManager';

const goblin: Token = {
  id: 'goblin', name: 'Goblin', characterId: null, imageUrl: '', position: { x: 0, y: 0 }, size: { width: 1, height: 1 },
  layer: TokenLayer.TOKEN, visible: true, controlledBy: null, rotation: 0, conditions: [], metadata: {},
  type: TokenType.NPC, disposition: null, hp: null, showHpBar: false, notes: '', initiative: null, obscured: false,
};

const refusal = (message: string) => Object.assign(new Error('Request failed'), { response: { status: 400, data: { error: 'Limit Exceeded', message } } });

beforeEach(() => {
  vi.clearAllMocks();
  api.listAssets.mockResolvedValue({ assets: [], pagination: {} });
  useGameStore.getState().setTokens([goblin]);
});

it('says why Create was refused', async () => {
  api.addToken.mockRejectedValue(refusal('A map can hold at most 1000 tokens'));
  render(<TokenManager isOpen onClose={() => {}} />);
  fireEvent.click(screen.getByRole('button', { name: 'New token' })); // the form opens behind New token
  await waitForDialogFocus(screen.getByRole('dialog', { name: 'Add token' }));
  await userEvent.type(screen.getByPlaceholderText('e.g. Goblin, Party Wizard'), 'Goblin');
  await userEvent.click(screen.getByRole('button', { name: 'Create' }));
  expect(await screen.findByText('A map can hold at most 1000 tokens')).toBeInTheDocument();
});

it.each([
  ['hiding a token', 'Hide from players'],
  ['obscuring a token', 'Obscure identity'],
  ['sending a token to the spirit layer', 'Send to the spirit layer'],
])('says why %s was refused', async (_action, title) => {
  api.updateToken.mockRejectedValue(refusal('Too many requests, please slow down'));
  render(<TokenManager isOpen onClose={() => {}} />);
  fireEvent.click(screen.getByRole('button', { name: /^(Goblin|Chest)/ })); // a token's actions open with its row
  await userEvent.click(screen.getByTitle(title));
  expect(await screen.findByText('Too many requests, please slow down')).toBeInTheDocument();
});

it('says why removing a token was refused', async () => {
  api.deleteToken.mockRejectedValue(refusal('Token not found'));
  render(<TokenManager isOpen onClose={() => {}} />);
  fireEvent.click(screen.getByRole('button', { name: /^(Goblin|Chest)/ })); // a token's actions open with its row
  await userEvent.click(screen.getByRole('button', { name: 'Remove Goblin from map' }));
  await userEvent.click(within(await screen.findByRole('dialog', { name: 'Remove token' })).getByRole('button', { name: 'Remove' }));
  expect(await screen.findByText('Token not found')).toBeInTheDocument();
});

it('words the form for a finger: Round for the shape, and no right click for showing a hidden token', async () => {
  render(<TokenManager isOpen onClose={() => {}} />);
  fireEvent.click(screen.getByRole('button', { name: 'New token' }));
  const form = screen.getByRole('dialog', { name: 'Add token' });
  await waitForDialogFocus(form);
  expect(form).toHaveTextContent('Round cuts the picture to a circle with a ring.');
  fireEvent.click(screen.getByRole('radio', { name: 'NPC' }));
  expect(form).toHaveTextContent('Show it later with Reveal to Players, in the bar at the token.');
  expect(form).not.toHaveTextContent(/Pog|right-click/i);
});
