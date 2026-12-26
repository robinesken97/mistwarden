/**
 * A sheet opened from a token on a map the table is not on rolls for the GM
 * alone: the dice log would otherwise tell the players of a map being
 * prepared, under the character's name. Opened anywhere else, its rolls go to
 * the whole table, as before.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import type { Character, CampaignMembership } from '@/types';
import { useGameStore } from '@/stores/gameStore';
import type { Token } from '@/types';
import CharacterSheetViewerModal from '../CharacterSheetViewerModal';

const said = vi.hoisted(() => ({ viewerId: undefined as string | undefined, logLine: undefined as ((text: string) => Promise<boolean>) | undefined, rollTotal: undefined as ((expression: string, purpose: string) => Promise<number | null>) | undefined }));
const rollDice = vi.fn();
const sendChatMessage = vi.fn();

// The parts of a roll are the hook's own test (sheetRollTerms.test.ts); here it would read the library.
vi.mock('@/components/sheet/useSheetRollTerms', () => ({ useSheetRollTerms: () => () => ({}) }));
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: () => undefined }) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'dm', platformRole: 'USER' } }) }));
vi.mock('@/contexts/WebSocketContext', () => ({
  useOptionalWebSocket: () => ({
    socket: { rollDice: (roll: unknown) => rollDice(roll), sendChatMessage: (line: unknown) => sendChatMessage(line), emitHitDiceSpend: vi.fn(), emitDeathSaveProposalsRequest: vi.fn(), on: vi.fn(), off: vi.fn() },
  }),
}));
vi.mock('@/services/api', () => ({ api: { getUser: vi.fn().mockRejectedValue(new Error('Forbidden')) } }));
// The line every sheet action says goes through the hook's `logLine`: said here by itself, without a cast.
vi.mock('../useSheetActions', async (original) => {
  const real = await original<typeof import('../useSheetActions')>();
  return { ...real, useSheetActions: (options: Parameters<typeof real.useSheetActions>[0]) => { Object.assign(said, { viewerId: options.viewerId, logLine: options.logLine, rollTotal: options.rollTotal }); return real.useSheetActions(options); } };
});
vi.mock('../../sheet/Sheet', () => ({
  default: ({ onRoll, rollRules }: { onRoll?: (expression: string, purpose: string) => void; rollRules?: { secret?: boolean } }) => (
    <button type="button" data-secret={rollRules?.secret} onClick={() => onRoll?.('1d20+3', 'Perception')}>Perception</button>
  ),
}));

const character = {
  id: 'char-1', userId: 'npc-owner', name: 'Lich', gameSystem: 'FIFTH_EDITION', data: {}, campaignId: 'camp-1',
  updatedAt: '2026-01-01T00:00:00.000Z', user: { id: 'npc-owner', displayName: 'The DM', avatarUrl: null },
} as unknown as Character;
const membership = { userId: 'dm', campaignId: 'camp-1', role: 'GM', characterIds: [] } as unknown as CampaignMembership;

beforeEach(() => {
  rollDice.mockReset().mockResolvedValue({ ok: true, id: 'roll-1' });
});

describe('rolls from a character sheet', () => {
  it('go to the DM alone when the sheet asks for secret rolls', async () => {
    render(<CharacterSheetViewerModal character={character} campaignId="camp-1" membership={membership} secretRolls onClose={() => {}} />);
    await act(async () => { fireEvent.click(screen.getByText('Perception')); });
    expect(rollDice).toHaveBeenCalledWith(expect.objectContaining({ expression: '1d20+3', secret: true }));
  });

  it('go to the whole table otherwise', async () => {
    render(<CharacterSheetViewerModal character={character} campaignId="camp-1" membership={membership} onClose={() => {}} />);
    await act(async () => { fireEvent.click(screen.getByText('Perception')); });
    expect(rollDice).toHaveBeenCalledWith(expect.not.objectContaining({ secret: true }));
  });

  // The server names the roll by the token and keeps a hidden token's roll secret.
  it('name the token the sheet was opened from, and leave secret to the server', async () => {
    render(<CharacterSheetViewerModal character={character} campaignId="camp-1" membership={membership} rollToken={{ tokenId: 'tok-1', mapId: 'map-1' }} onClose={() => {}} />);
    await act(async () => { fireEvent.click(screen.getByText('Perception')); });
    expect(rollDice).toHaveBeenCalledWith(expect.objectContaining({ expression: '1d20+3', tokenId: 'tok-1', mapId: 'map-1' }));
    expect(rollDice.mock.calls[0][0]).not.toHaveProperty('secret');
  });

  // Whoever rolls from it: the owner of an NPC companion sends no token (backend services/dice.ts).
  it('say which sheet they are from, a cast\'s damage too', async () => {
    render(<CharacterSheetViewerModal character={character} campaignId="camp-1" membership={membership} onClose={() => {}} />);
    await act(async () => { await said.rollTotal!('8d6', 'Fireball Damage'); });
    expect(rollDice.mock.lastCall![0]).toMatchObject({ expression: '8d6', sheetId: 'char-1' });
    await act(async () => { fireEvent.click(screen.getByText('Perception')); });
    expect(rollDice.mock.lastCall![0]).toMatchObject({ expression: '1d20+3', sheetId: 'char-1', characterId: 'char-1' });
  });

  // Which decides whether the GM-only effects the GM holds count in the numbers (useSheetModel).
  // A told cast needs a token this viewer controls (useSheetActions.tsx).
  it('tell the sheet who looks at it', () => {
    render(<CharacterSheetViewerModal character={character} campaignId="camp-1" membership={membership} onClose={() => {}} />);
    expect(said.viewerId).toBe('dm');
  });

  it('tell the sheet whether they are secret: asked for, or for a hidden token', () => {
    const initial = useGameStore.getState();
    const secret = (props: { secretRolls?: boolean }, visible: boolean) => {
      useGameStore.setState({ tokens: { 'tok-1': { id: 'tok-1', visible } as unknown as Token } });
      const { unmount } = render(<CharacterSheetViewerModal character={character} campaignId="camp-1" membership={membership} rollToken={{ tokenId: 'tok-1', mapId: 'map-1' }} {...props} onClose={() => {}} />);
      const said = screen.getByText('Perception').dataset.secret;
      unmount();
      return said;
    };
    expect([secret({}, true), secret({}, false), secret({ secretRolls: true }, true)]).toEqual(['false', 'true', 'true']);
    useGameStore.setState(initial, true);
  });

  // Who is sent the line, and under which name, is the server's to decide (backend services/chat.ts).
  it('and the lines it says in the chat go with the sheet, its token and secret, without the name', async () => {
    sendChatMessage.mockResolvedValue({ ok: true, id: 'line-1' });
    render(<CharacterSheetViewerModal character={character} campaignId="camp-1" membership={membership} publicName="Someone hooded" rollToken={{ tokenId: 'tok-1', mapId: 'map-1' }} secretRolls onClose={() => {}} />);
    await act(async () => { expect(await said.logLine!('casts Fireball')).toBe(true); });
    expect(sendChatMessage).toHaveBeenCalledWith(expect.objectContaining({
      content: 'casts Fireball', sheet: { characterId: 'char-1', tokenId: 'tok-1', mapId: 'map-1', secret: true },
    }));
  });
});
