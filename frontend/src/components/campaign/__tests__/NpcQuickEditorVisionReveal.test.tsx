// Added for Mistwarden on 2026-12-05.
/**
 * Edit Token turns a token's vision on or off, and shows an obscured
 * token's identity to chosen players: one pill per player of the campaign
 * (never a spectator), shown only while the token is obscured.
 */

import { it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { Token } from '@/types';
import { TokenLayer, TokenType } from '@/types';
import { useGameStore } from '@/stores/gameStore';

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
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock('@/contexts/WebSocketContext', () => ({ useWebSocket: () => ({ socket: null }) }));
vi.mock('@/contexts/CampaignContext', () => ({
  useCampaign: () => ({
    campaign: {
      id: 'campaign-1', gameSystem: null,
      memberships: [
        { userId: 'pia', role: 'PLAYER', user: { displayName: 'Pia' } },
        { userId: 'rex', role: 'PLAYER', user: { displayName: 'Rex' } },
        { userId: 'wes', role: 'SPECTATOR', user: { displayName: 'Wes' } },
      ],
    },
    currentMap: { id: 'map-1', feetPerSquare: 5 },
    viewedMap: { id: 'map-1', feetPerSquare: 5 },
  }),
}));
vi.mock('@/services/api', () => {
  const client = { updateToken: (...args: unknown[]) => updateToken(...args), listAssets: vi.fn().mockResolvedValue({ assets: [], pagination: {} }) };
  return { api: client, default: client };
});
vi.mock('@/components/assets/AssetGrid', () => ({ default: () => null }));

import NpcQuickEditor from '../NpcQuickEditor';

const cultist: Token = {
  id: 'cultist', name: 'Cultist', characterId: null, imageUrl: '', position: { x: 0, y: 0 }, size: { width: 1, height: 1 },
  layer: TokenLayer.TOKEN, visible: true, controlledBy: null, rotation: 0, conditions: [], metadata: {},
  type: TokenType.NPC, disposition: null, hp: { current: 7, max: 7, temp: 0 }, showHpBar: false, notes: '', initiative: null, obscured: false,
};

function open(over: Partial<Token>) {
  const token = { ...cultist, ...over };
  useGameStore.getState().setTokens([token]);
  render(<NpcQuickEditor token={token} campaignId="campaign-1" mapId="map-1" onClose={() => {}} onTokenUpdate={() => {}} />);
}

beforeEach(() => {
  updateToken.mockReset();
  updateToken.mockResolvedValue({ token: null });
  useGameStore.getState().clearGameState();
});

const openSenses = () => fireEvent.click(screen.getByRole('button', { name: /^Senses/ }));
const pill = (name: string) => screen.getByRole('button', { name });

it('turns the token\'s vision off and on', () => {
  open({});
  openSenses();
  const vision = screen.getByRole('switch', { name: 'Vision' });
  expect(vision).toBeChecked();
  fireEvent.click(vision);
  expect(updateToken).toHaveBeenCalledWith('campaign-1', 'map-1', 'cultist', { visionEnabled: false });
});

// p09: blindsight and truesight in squares, and the two sense switches, each saved on its own.
it('sets the token\'s blindsight, truesight and the two sense switches', () => {
  open({ blindsightRadius: 0, seesInvisible: false });
  openSenses();
  const blindsight = screen.getByLabelText('Blindsight in grid squares');
  fireEvent.change(blindsight, { target: { value: '2' } });
  fireEvent.blur(blindsight);
  expect(updateToken).toHaveBeenCalledWith('campaign-1', 'map-1', 'cultist', { blindsightRadius: 2 });
  const truesight = screen.getByLabelText('Truesight in grid squares');
  fireEvent.change(truesight, { target: { value: '6' } });
  fireEvent.keyDown(truesight, { key: 'Enter' });
  expect(updateToken).toHaveBeenCalledWith('campaign-1', 'map-1', 'cultist', { truesightRadius: 6 });
  fireEvent.click(screen.getByRole('switch', { name: 'Sees invisible' }));
  expect(updateToken).toHaveBeenCalledWith('campaign-1', 'map-1', 'cultist', { seesInvisible: true });
  fireEvent.click(screen.getByRole('switch', { name: 'Ignores magical darkness' }));
  expect(updateToken).toHaveBeenCalledWith('campaign-1', 'map-1', 'cultist', { ignoresMagicalDarkness: true });
});

it('offers the players, and only while the token is obscured', () => {
  open({ obscured: false, revealedTo: ['rex'] });
  expect(screen.queryByRole('group', { name: 'Show its identity to' })).not.toBeInTheDocument();
});

it('adds a player to those shown its identity, and takes one off', () => {
  open({ obscured: true, revealedTo: ['rex'] });
  expect(screen.getByRole('group', { name: 'Show its identity to' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Wes' })).not.toBeInTheDocument();
  expect(pill('Rex')).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(pill('Pia'));
  expect(updateToken).toHaveBeenLastCalledWith('campaign-1', 'map-1', 'cultist', { revealedTo: ['rex', 'pia'] });
  // Before the first save is answered: built on the change just made, not on the table's list.
  fireEvent.click(pill('Rex'));
  expect(updateToken).toHaveBeenLastCalledWith('campaign-1', 'map-1', 'cultist', { revealedTo: ['pia'] });
});

// Added for Mistwarden on 2026-12-26: in a form the form's senses hold, and the editor shows and changes those.
it('shows the senses of the form a token is in, in place of its own', () => {
  open({ sightRadius: 12, ignoresMagicalDarkness: true, formSight: { darkvision: 0, blindsight: 2, truesight: 0 } });
  openSenses();
  expect(screen.getByLabelText('Darkvision in grid squares')).toHaveProperty('value', '0');
  expect(screen.getByLabelText('Blindsight in grid squares')).toHaveProperty('value', '2');
  expect(screen.getByRole('switch', { name: 'Ignores magical darkness' }).getAttribute('aria-checked')).toBe('false');
  expect(screen.queryByText(/Sheet:/)).toBeNull();
});
