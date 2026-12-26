/**
 * A roll from a sheet opened on a token is filed under the name the whole
 * table may see. Opened from a hidden, spirit-plane or obscured token, the
 * dice log named the character anyway, while Roll... on the same menu said
 * "Unknown creature".
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import type { Character, CampaignMembership } from '@/types';
import CharacterSheetViewerModal from '../CharacterSheetViewerModal';

const rollDice = vi.fn().mockResolvedValue({ ok: true, id: 'r' });

// The parts of a roll are the hook's own test (sheetRollTerms.test.ts); here it would read the library.
vi.mock('@/components/sheet/useSheetRollTerms', () => ({ useSheetRollTerms: () => () => ({}) }));
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: () => undefined }) }));
vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'dm', platformRole: 'USER' } }),
}));
vi.mock('@/contexts/WebSocketContext', () => ({
  useOptionalWebSocket: () => ({ socket: { rollDice, emitHitDiceSpend: vi.fn(), emitDeathSaveProposalsRequest: vi.fn(), on: vi.fn(), off: vi.fn() } }),
}));
vi.mock('@/services/api', () => ({
  api: { getUser: vi.fn().mockResolvedValue({ user: { displayName: 'Owner' } }) },
}));
vi.mock('../../sheet/Sheet', () => ({
  default: ({ onRoll }: { onRoll?: (expression: string, purpose: string) => void }) => (
    <button type="button" onClick={() => onRoll?.('1d20+3', 'Stealth')}>Stealth</button>
  ),
}));

const character = {
  id: 'char-1', userId: 'owner', name: 'Shadow Assassin', gameSystem: 'FIFTH_EDITION', data: {}, campaignId: 'camp-1',
} as unknown as Character;
const membership = { userId: 'dm', campaignId: 'camp-1', role: 'GM', characterIds: [] } as unknown as CampaignMembership;

describe('CharacterSheetViewerModal rolls', () => {
  it('names the character when no public name is given', () => {
    rollDice.mockClear();
    render(<CharacterSheetViewerModal character={character} campaignId="camp-1" membership={membership} onClose={() => {}} />);
    fireEvent.click(screen.getByText('Stealth'));
    expect(rollDice).toHaveBeenCalledWith(expect.objectContaining({ characterName: 'Shadow Assassin' }));
  });

  it('says whose sheet a 5E roll is from, for its reroll rules', () => {
    rollDice.mockClear();
    render(<CharacterSheetViewerModal character={character} campaignId="camp-1" membership={membership} onClose={() => {}} />);
    fireEvent.click(screen.getByText('Stealth'));
    expect(rollDice).toHaveBeenCalledWith(expect.objectContaining({ characterId: 'char-1' }));
  });

  it('files the roll under the public name it was opened with', () => {
    rollDice.mockClear();
    render(
      <CharacterSheetViewerModal
        character={character}
        campaignId="camp-1"
        membership={membership}
        publicName="Unknown creature"
        onClose={() => {}}
      />
    );
    fireEvent.click(screen.getByText('Stealth'));
    expect(rollDice).toHaveBeenCalledWith(expect.objectContaining({ characterName: 'Unknown creature' }));
  });
});
