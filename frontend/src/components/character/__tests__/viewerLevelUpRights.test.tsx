// Added for Mistwarden on 2026-12-06.
/** Who is offered the level-up on a sheet: its owner and the campaign's GM, not another player. */
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { Character, CampaignMembership } from '@/types';
import CharacterSheetViewerModal from '../CharacterSheetViewerModal';

const auth = vi.hoisted(() => ({ userId: 'dm' }));
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: () => undefined }) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: auth.userId, platformRole: 'USER' } }) }));
vi.mock('@/contexts/WebSocketContext', () => ({
  useOptionalWebSocket: () => ({ socket: { rollDice: vi.fn(), emitHitDiceSpend: vi.fn(), on: vi.fn(), off: vi.fn() } }),
}));
vi.mock('@/services/api', () => {
  const api = { getUser: vi.fn().mockResolvedValue({ user: { displayName: 'Owner' } }) };
  return { api, default: api };
});
vi.mock('../../character-sheets/fifth-edition/FifthEditionCharacterView', () => ({
  FifthEditionCharacterView: ({ onLevelUp }: { onLevelUp?: () => void }) => <p>{onLevelUp ? 'level-up offered' : 'no level-up'}</p>,
}));

const character = { id: 'char-1', userId: 'owner', name: 'Tess', gameSystem: 'FIFTH_EDITION', data: {}, campaignId: 'camp-1' } as unknown as Character;
const member = (userId: string, role: 'GM' | 'PLAYER') => ({ userId, campaignId: 'camp-1', role, characterIds: [] }) as unknown as CampaignMembership;

function shown(userId: string, role: 'GM' | 'PLAYER', c = character) {
  auth.userId = userId;
  render(<CharacterSheetViewerModal character={c} campaignId="camp-1" membership={member(userId, role)} onClose={() => {}} />);
  return screen.getByText(/level-up offered|no level-up/).textContent;
}

describe('the level-up on a viewed sheet', () => {
  it('is offered to the GM who does not own the character', () => expect(shown('dm', 'GM')).toBe('level-up offered'));
  it('is offered to the owner', () => expect(shown('owner', 'PLAYER')).toBe('level-up offered'));
  it('is not offered to another player', () => expect(shown('someone', 'PLAYER')).toBe('no level-up'));
  it('is not offered outside a campaign', () => expect(shown('owner', 'PLAYER', { ...character, campaignId: null } as unknown as Character)).toBe('no level-up'));
});
