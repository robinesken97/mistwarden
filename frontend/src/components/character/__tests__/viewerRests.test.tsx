// Added for Mistwarden on 2026-12-06.
/** A rest from the sheet: confirmed with what it changes, then saved on the character as stored, with its version. */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Character, CampaignMembership } from '@/types';
import CharacterSheetViewerModal from '../CharacterSheetViewerModal';
import { fifthEditionCharacter } from '../../character-sheets/fifth-edition/__tests__/fifthEditionFixture';

const api = vi.hoisted(() => ({ getUser: vi.fn(), getCharacter: vi.fn(), updateCharacter: vi.fn() }));
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: () => undefined }) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'user-1', platformRole: 'USER' } }) }));
vi.mock('@/contexts/WebSocketContext', () => ({ useOptionalWebSocket: () => null }));
vi.mock('@/services/api', () => ({ api, default: api }));

const tired = fifthEditionCharacter({
  hp: { maximum: 20, current: 5, temporary: 0 },
  featuresAndTraits: [{ name: 'Second Wind', description: '', uses: { max: 1, used: 1, recharge: 'short' } }],
});

describe('a rest from the sheet', () => {
  it('says what a long rest changes, and saves it on the stored character', async () => {
    const stored = { ...tired, updatedAt: '2026-01-01T00:00:05.000Z' };
    api.getCharacter.mockResolvedValue({ character: stored });
    api.updateCharacter.mockImplementation(async (_id: string, body: { data: unknown }) => ({ character: { ...stored, data: body.data } }));
    render(<CharacterSheetViewerModal character={tired} membership={undefined as unknown as CampaignMembership} onClose={() => {}} />);

    await userEvent.click(screen.getByRole('button', { name: 'Long rest' }));
    const dialog = screen.getByRole('dialog', { name: 'Take a long rest?' });
    expect(within(dialog).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Uses back: Second Wind (1)', 'Hit points 5 → 20']);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Long rest' }));

    await waitFor(() => expect(api.updateCharacter).toHaveBeenCalledTimes(1));
    const [, body] = api.updateCharacter.mock.calls[0] as [string, { data: Character['data'] & Record<string, unknown>; updatedAt: string }];
    expect(body.updatedAt).toBe('2026-01-01T00:00:05.000Z');
    expect(body.data).toMatchObject({ hp: { current: 20 }, featuresAndTraits: [{ name: 'Second Wind', uses: { used: 0 } }] });
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Take a long rest?' })).toBeNull());
  });

  it('ticks a use and saves it', async () => {
    const fresh = fifthEditionCharacter({ featuresAndTraits: [{ name: 'Second Wind', description: '', uses: { max: 1, used: 0, recharge: 'short' } }] });
    api.getCharacter.mockResolvedValue({ character: fresh });
    api.updateCharacter.mockReset().mockImplementation(async (_id: string, body: { data: unknown }) => ({ character: { ...fresh, data: body.data } }));
    render(<CharacterSheetViewerModal character={fresh} membership={undefined as unknown as CampaignMembership} onClose={() => {}} />);
    // The uses pill in the row is the button: a tap spends one.
    await userEvent.click(screen.getAllByRole('button', { name: 'Spend a use of Second Wind, 1 of 1 left' })[0]);
    await waitFor(() => expect(api.updateCharacter).toHaveBeenCalledTimes(1));
    expect(api.updateCharacter.mock.calls[0][1]).toMatchObject({ data: { featuresAndTraits: [{ name: 'Second Wind', uses: { used: 1 } }] } });
    expect(screen.getAllByRole('button', { name: 'Spend a use of Second Wind, 0 of 1 left' })[0]).toHaveAttribute('aria-disabled', 'true');
  });
});
