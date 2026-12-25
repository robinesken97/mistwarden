/**
 * Delete character on a character in a campaign being played.
 *
 * The server lets an owner delete a character in an active or paused
 * campaign, and the guides say so, but the dialog refused it. It now deletes
 * it, after a warning that names the campaign.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import DeleteCharacterModal from '../DeleteCharacterModal';
import type { Campaign, CharacterSummary } from '@/types';

const getCharacter = vi.fn().mockResolvedValue({ character: { data: { classes: [{ name: 'Fighter', level: 3 }, { name: 'Rogue', level: 1 }] } } });
vi.mock('@/services/api', () => ({ api: { getCharacter: (id: string) => getCharacter(id) } }));

const character = {
  id: 'char-1', userId: 'user-1', name: 'Aldra', gameSystem: 'FIFTH_EDITION', campaignId: 'camp-1',
  tokenImageUrl: null, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
} as unknown as CharacterSummary;
const campaign = (status: string) => ({ id: 'camp-1', name: 'Dragons of the North', status }) as unknown as Campaign;

describe.each(['ACTIVE', 'PAUSED'])('Delete character in a campaign that is %s', (status) => {
  it('warns, naming the campaign, and deletes', async () => {
    const onConfirm = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();
    render(<DeleteCharacterModal isOpen character={character} campaign={campaign(status)} onClose={onClose} onConfirm={onConfirm} />);

    expect(screen.getByText(/is in a campaign being played/)).toBeInTheDocument();
    expect(screen.getByText(/Deleting it takes it off/)).toHaveTextContent('Dragons of the North');
    expect(screen.queryByText(/Cannot Delete/)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Delete character/ }));
    await waitFor(() => expect(onConfirm).toHaveBeenCalledWith('char-1'));
    expect(onClose).toHaveBeenCalled();
  });
});

describe('Delete character', () => {
  it('names the classes of the sheet, each behind its symbol, and the game system', async () => {
    render(<DeleteCharacterModal isOpen character={character} onClose={vi.fn()} onConfirm={vi.fn()} />);
    expect(await screen.findByText('Fighter')).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Deleted' }).textContent).toBe('AAldraFighter 3Rogue 15E (SRD 5.1)');
    expect(getCharacter).toHaveBeenCalledWith('char-1');
  });

  it('says why it was refused, over the buttons', async () => {
    const onConfirm = vi.fn().mockRejectedValue({ response: { data: { message: 'You cannot delete this character.' } } });
    render(<DeleteCharacterModal isOpen character={character} onClose={vi.fn()} onConfirm={onConfirm} />);
    fireEvent.click(screen.getByRole('button', { name: /Delete character/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('You cannot delete this character.');
  });
});
