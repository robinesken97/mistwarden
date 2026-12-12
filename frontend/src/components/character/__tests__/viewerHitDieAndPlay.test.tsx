// Added for Mistwarden on 2026-12-11.
/**
 * The campaign dialog spends a hit die as it always did, through the table's socket (the server applies it),
 * never as a saved sheet change (that is the play page's). Play, where the dialog offers it, sits in the strip
 * beside Close and not among the header's chips.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import type { Character, CampaignMembership } from '@/types';
import CharacterSheetViewerModal from '../CharacterSheetViewerModal';

const h = vi.hoisted(() => ({ rollDice: vi.fn(), emitHitDiceSpend: vi.fn(), emitDeathSaveProposalsRequest: vi.fn(), updateCharacter: vi.fn() }));
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: () => undefined }) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'owner', platformRole: 'USER' } }) }));
vi.mock('@/contexts/WebSocketContext', () => ({
  useOptionalWebSocket: () => ({ socket: { rollDice: h.rollDice, emitHitDiceSpend: h.emitHitDiceSpend, emitDeathSaveProposalsRequest: h.emitDeathSaveProposalsRequest, on: vi.fn(), off: vi.fn() } }),
}));
vi.mock('@/services/api', () => {
  const api = { getUser: vi.fn().mockResolvedValue({ user: { displayName: 'Owner' } }), updateCharacter: h.updateCharacter, getCharacter: vi.fn() };
  return { api, default: api };
});
vi.mock('../../character-sheets/fifth-edition/FifthEditionCharacterView', () => ({
  FifthEditionCharacterView: ({ onRoll, onSpendHitDie }: { onRoll?: (e: string, p: string) => Promise<boolean> | void; onSpendHitDie?: (i: number) => void }) => (
    <button type="button" onClick={() => void Promise.resolve(onRoll?.('1d6', 'Spend a Hit Die')).then(() => onSpendHitDie?.(0))}>Spend</button>
  ),
}));

const character = { id: 'char-1', userId: 'owner', name: 'Tess', gameSystem: 'FIFTH_EDITION', data: {}, campaignId: 'camp-1' } as unknown as Character;
const membership = { userId: 'owner', campaignId: 'camp-1', role: 'PLAYER', characterIds: ['char-1'] } as unknown as CampaignMembership;

describe('the campaign dialog', () => {
  it('spends a hit die through the socket and saves nothing itself', async () => {
    h.rollDice.mockResolvedValue({ ok: true, id: 'r1' });
    render(<CharacterSheetViewerModal character={character} campaignId="camp-1" membership={membership} onClose={() => {}} />);
    fireEvent.click(screen.getByText('Spend'));
    await waitFor(() => expect(h.emitHitDiceSpend).toHaveBeenCalledWith({ characterId: 'char-1', index: 0 }));
    expect(h.updateCharacter).not.toHaveBeenCalled();
  });

  it('puts Play beside Close when given one, and nowhere when not', () => {
    const onPlay = vi.fn();
    const { rerender } = render(<CharacterSheetViewerModal character={character} membership={membership} onPlay={onPlay} onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    expect(onPlay).toHaveBeenCalled();
    rerender(<CharacterSheetViewerModal character={character} membership={membership} onClose={() => {}} />);
    expect(screen.queryByRole('button', { name: 'Play' })).not.toBeInTheDocument();
  });
});
