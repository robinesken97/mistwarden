// Added for Mistwarden on 2026-12-11.
/**
 * The campaign dialog spends a hit die as it always did, through the table's socket (the server applies it),
 * never as a saved sheet change (that is the play page's).
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import type { Character, CampaignMembership } from '@/types';
import CharacterSheetViewerModal from '../CharacterSheetViewerModal';
import { fifthEditionCharacter } from '../../character-sheets/fifth-edition/__tests__/fifthEditionFixture';

const h = vi.hoisted(() => ({ rollDice: vi.fn(), emitHitDiceSpend: vi.fn(), emitDeathSaveProposalsRequest: vi.fn(), updateCharacter: vi.fn() }));
// The parts of a roll are the hook's own test (sheetRollTerms.test.ts); here it would read the library.
vi.mock('@/components/sheet/useSheetRollTerms', () => ({ useSheetRollTerms: () => () => ({}) }));
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: () => undefined }) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'owner', platformRole: 'USER' } }) }));
vi.mock('@/contexts/WebSocketContext', () => ({
  useOptionalWebSocket: () => ({ socket: { rollDice: h.rollDice, emitHitDiceSpend: h.emitHitDiceSpend, emitDeathSaveProposalsRequest: h.emitDeathSaveProposalsRequest, isAtTable: () => true, on: vi.fn(), off: vi.fn() } }),
}));
vi.mock('@/services/api', () => {
  const api = { getUser: vi.fn().mockResolvedValue({ user: { displayName: 'Owner' } }), updateCharacter: h.updateCharacter, getCharacter: vi.fn() };
  return { api, default: api };
});
vi.mock('../../sheet/Sheet', () => ({
  default: ({ onSpendHitDie, onRest }: { onSpendHitDie?: (i: number, roll: { expression: string; purpose: string }) => void; onRest?: (kind: 'short' | 'long') => void }) => (
    <>
      <button type="button" onClick={() => onSpendHitDie?.(0, { expression: '1d6', purpose: 'Spend a Hit Die' })}>Spend</button>
      <button type="button" onClick={() => onRest?.('short')}>Rest a little</button>
      <button type="button" onClick={() => onRest?.('long')}>Sleep</button>
    </>
  ),
}));

const character = { id: 'char-1', userId: 'owner', name: 'Tess', gameSystem: 'FIFTH_EDITION', data: {}, campaignId: 'camp-1' } as unknown as Character;
const membership = { userId: 'owner', campaignId: 'camp-1', role: 'PLAYER', characterIds: ['char-1'] } as unknown as CampaignMembership;

describe('the campaign dialog', () => {
  it('spends a hit die through the socket, which rolls it and heals, and rolls and saves nothing itself', async () => {
    render(<CharacterSheetViewerModal character={character} campaignId="camp-1" membership={membership} onClose={() => {}} />);
    fireEvent.click(screen.getByText('Spend'));
    await waitFor(() => expect(h.emitHitDiceSpend).toHaveBeenCalledWith({ characterId: 'char-1', index: 0, heal: true, roll: { characterName: 'Tess' } }));
    expect(h.rollDice).not.toHaveBeenCalled();
    expect(h.updateCharacter).not.toHaveBeenCalled();
  });

  it('files the server\'s roll as the dialog files its own: the public name, the token, secret', async () => {
    render(<CharacterSheetViewerModal character={character} campaignId="camp-1" membership={membership} publicName="Someone hooded" rollToken={{ tokenId: 't1', mapId: 'm1' }} secretRolls onClose={() => {}} />);
    fireEvent.click(screen.getByText('Spend'));
    await waitFor(() => expect(h.emitHitDiceSpend).toHaveBeenCalledWith({
      characterId: 'char-1', index: 0, heal: true, roll: { characterName: 'Someone hooded', tokenId: 't1', mapId: 'm1', secret: true },
    }));
  });

  it('spends one in the short rest\'s window too, and offers none in the long one\'s', async () => {
    h.emitHitDiceSpend.mockClear();
    const tired = fifthEditionCharacter({ hp: { maximum: 40, current: 5, temporary: 0 }, hitDice: [{ class: 'Fighter', die: 'd10', maximum: 5, remaining: 2 }] });
    render(<CharacterSheetViewerModal character={{ ...character, data: tired.data }} campaignId="camp-1" membership={membership} onClose={() => {}} />);
    fireEvent.click(screen.getByText('Sleep'));
    expect(within(screen.getByRole('dialog', { name: 'Long rest' })).queryByRole('button', { name: /^Spend one hit die/ })).toBeNull();
    fireEvent.click(screen.getByText('Rest a little'));
    const dialog = screen.getByRole('dialog', { name: 'Short rest' });
    expect(dialog).toHaveTextContent('2 of 5');
    fireEvent.click(within(dialog).getByRole('button', { name: /^Spend one hit die \(Fighter\)/ }));
    await waitFor(() => expect(h.emitHitDiceSpend).toHaveBeenCalledWith(expect.objectContaining({ characterId: 'char-1', index: 0, heal: true })));
    expect(screen.getByRole('dialog', { name: 'Short rest' })).toBeInTheDocument();
  });
});
