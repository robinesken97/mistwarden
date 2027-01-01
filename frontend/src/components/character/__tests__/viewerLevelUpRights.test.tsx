// Added for Mistwarden on 2026-12-06.
/** Who is offered the level-up on a sheet: its owner and the campaign's GM, not another player. */
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { Character, CampaignMembership } from '@/types';
import CharacterSheetViewerModal from '../CharacterSheetViewerModal';

const auth = vi.hoisted(() => ({ userId: 'dm' }));
// The parts of a roll are the hook's own test (sheetRollTerms.test.ts); here it would read the library.
vi.mock('@/components/sheet/useSheetRollTerms', () => ({ useSheetRollTerms: () => () => ({}) }));
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: () => undefined }) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: auth.userId, platformRole: 'USER' } }) }));
vi.mock('@/contexts/WebSocketContext', () => ({
  useOptionalWebSocket: () => ({ socket: { rollDice: vi.fn(), emitHitDiceSpend: vi.fn(), emitDeathSaveProposalsRequest: vi.fn(), on: vi.fn(), off: vi.fn() } }),
}));
vi.mock('@/services/api', () => {
  const api = { getUser: vi.fn().mockResolvedValue({ user: { displayName: 'Owner' } }) };
  return { api, default: api };
});
vi.mock('../../sheet/Sheet', () => ({
  default: ({ onLevelUp, levelUpDisabled, levelUpHint }: { onLevelUp?: () => void; levelUpDisabled?: boolean; levelUpHint?: string }) => (
    <p>{onLevelUp ? (levelUpDisabled ? `level-up disabled: ${levelUpHint}` : 'level-up offered') : 'no level-up'}</p>
  ),
}));

const character = { id: 'char-1', userId: 'owner', name: 'Tess', gameSystem: 'FIFTH_EDITION', data: {}, campaignId: 'camp-1' } as unknown as Character;
const member = (userId: string, role: 'GM' | 'PLAYER') => ({ userId, campaignId: 'camp-1', role, characterIds: [] }) as unknown as CampaignMembership;

function shown(userId: string, role: 'GM' | 'PLAYER', c = character, requireLevelUpApproval = false) {
  auth.userId = userId;
  render(
    <CharacterSheetViewerModal
      character={c}
      campaignId="camp-1"
      campaign={{ id: 'camp-1', requireLevelUpApproval } as unknown as import('@/types').Campaign}
      membership={member(userId, role)}
      onClose={() => {}}
    />,
  );
  return screen.getByText(/level-up offered|level-up disabled|no level-up/).textContent;
}

describe('the level-up on a viewed sheet', () => {
  it('is offered to the DM who does not own the character', () => expect(shown('dm', 'GM')).toBe('level-up offered'));
  it('is offered to the owner', () => expect(shown('owner', 'PLAYER')).toBe('level-up offered'));
  it('is not offered to another player', () => expect(shown('someone', 'PLAYER')).toBe('no level-up'));
  it('is disabled with its reason outside a campaign', () => expect(shown('owner', 'PLAYER', { ...character, campaignId: null } as unknown as Character)).toBe('level-up disabled: Add the character to a campaign first'));
  it('is disabled with hint for an unapproved player when approval is on', () => {
    expect(shown('owner', 'PLAYER', { ...character, levelUpApproved: false }, true)).toBe('level-up disabled: Waiting for your DM');
  });
  it('is enabled for an approved player when approval is on', () => {
    expect(shown('owner', 'PLAYER', { ...character, levelUpApproved: true }, true)).toBe('level-up offered');
  });
  it('remains enabled for the DM even when approval is on and character is unapproved', () => {
    expect(shown('dm', 'GM', { ...character, levelUpApproved: false }, true)).toBe('level-up offered');
  });
});
