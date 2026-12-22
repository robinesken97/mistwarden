/**
 * A sheet opened from a token on a map the table is not on rolls for the GM
 * alone: the dice log would otherwise tell the players of a map being
 * prepared, under the character's name. Opened anywhere else, its rolls go to
 * the whole table, as before.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import type { Campaign, Character, CampaignMembership } from '@/types';
import { useGameStore } from '@/stores/gameStore';
import type { Token } from '@/types';
import CharacterSheetViewerModal from '../CharacterSheetViewerModal';

const rollDice = vi.fn();
const sendChatMessage = vi.fn();

vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: () => undefined }) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'dm', platformRole: 'USER' } }) }));
vi.mock('@/contexts/WebSocketContext', () => ({
  useOptionalWebSocket: () => ({
    socket: { rollDice: (roll: unknown) => rollDice(roll), sendChatMessage: (line: unknown) => sendChatMessage(line), emitHitDiceSpend: vi.fn(), emitDeathSaveProposalsRequest: vi.fn(), on: vi.fn(), off: vi.fn() },
  }),
}));
vi.mock('@/services/api', () => {
  const api = {
    getUser: vi.fn().mockRejectedValue(new Error('Forbidden')),
    getCharacter: vi.fn(() => Promise.resolve({ character: { ...character, data: HANDS } })),
    updateCharacter: vi.fn((_id: string, change: object) => Promise.resolve({ character: { ...character, ...change } })),
  };
  return { api, default: api };
});
vi.mock('../../character-sheets/fifth-edition/FifthEditionCharacterView', () => ({
  FifthEditionCharacterView: ({ onRoll, rollRules, live }: { live?: { featurePools?: { shift: (...args: unknown[]) => unknown } }; onRoll?: (expression: string, purpose: string) => void; rollRules?: { secret?: boolean } }) => (
    <>
      <button type="button" data-secret={rollRules?.secret} onClick={() => onRoll?.('1d20+3', 'Perception')}>Perception</button>
      <button type="button" onClick={() => live?.featurePools?.shift(0, 'Lay on Hands', -5, true)}>Lay on Hands</button>
    </>
  ),
}));

const HANDS = { featuresAndTraits: [{ name: 'Lay on Hands', description: '', pool: { max: 25, used: 0, recharge: 'long' } }] };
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

  // Which decides whether the GM-only effects the GM holds count in the numbers (FifthEditionCharacterView rolledMods).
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

  // A pool spent on a hidden creature is as secret as its rolls: whispered to the owner and the other GM, never to the table.
  it('whisper what a pool spent when the rolls are secret', async () => {
    sendChatMessage.mockReset().mockResolvedValue({ ok: true });
    const campaign = { id: 'camp-1', memberships: [{ userId: 'dm', role: 'GM' }, { userId: 'npc-owner', role: 'PLAYER' }, { userId: 'alice', role: 'PLAYER' }] } as unknown as Campaign;
    const spend = async (secretRolls: boolean) => {
      const { unmount } = render(<CharacterSheetViewerModal character={{ ...character, data: HANDS } as unknown as Character} campaign={campaign} campaignId="camp-1" membership={membership} secretRolls={secretRolls} onClose={() => {}} />);
      await act(async () => { fireEvent.click(screen.getByText('Lay on Hands')); });
      await vi.waitFor(() => expect(sendChatMessage).toHaveBeenCalled());
      unmount();
      const lines = sendChatMessage.mock.calls.map(([line]) => [line.content, line.recipientId]);
      sendChatMessage.mockClear();
      return lines;
    };
    expect(await spend(true)).toEqual([['Lich uses Lay on Hands (5 points)', 'npc-owner']]);
    expect(await spend(false)).toEqual([['Lich uses Lay on Hands (5 points)', undefined]]);
  });
});
