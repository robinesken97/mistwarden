// Added for Mistwarden on 2026-12-06.
/** A rest from the sheet: confirmed with what it changes, then saved on the character as stored, with its version. */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Character, CampaignMembership } from '@/types';
import CharacterSheetViewerModal from '../CharacterSheetViewerModal';
import { lastingEntry } from '@/utils/rules/effects/lasting';
import { fifthEditionCharacter } from '../../character-sheets/fifth-edition/__tests__/fifthEditionFixture';

const api = vi.hoisted(() => ({ getUser: vi.fn(), getCharacter: vi.fn(), updateCharacter: vi.fn() }));
// The new sheet's Attacks group asks the Item Library for its items: these renders have no query client.
vi.mock('@/components/character-sheets/fifth-edition/components/LibraryLink', async (original) => ({ ...(await original<object>()), useLinkedItems: () => ({ linked: [] }) }));
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: () => undefined }), useOptionalToast: () => undefined }));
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
    const dialog = screen.getByRole('dialog', { name: 'Long rest' });
    expect(within(dialog).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Hit points5 to 20', 'Second Wind0 to 1']);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Long rest' }));

    await waitFor(() => expect(api.updateCharacter).toHaveBeenCalledTimes(1));
    const [, body] = api.updateCharacter.mock.calls[0] as [string, { data: Character['data'] & Record<string, unknown>; updatedAt: string }];
    expect(body.updatedAt).toBe('2026-01-01T00:00:05.000Z');
    // The server ends the DM's lasting changes that a long rest ends on this word alone.
    expect(body).toMatchObject({ rest: 'long' });
    expect(body.data).toMatchObject({ hp: { current: 20 }, featuresAndTraits: [{ name: 'Second Wind', uses: { used: 0 } }] });
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Long rest' })).toBeNull());
  });

  it('heals to the maximum a drain lowers, and tells the server which rest it was', async () => {
    const at = { source: 'Wraith', givenAt: '2026-12-21T10:00:00.000Z' };
    const drained = { ...tired, data: { ...tired.data, activeEffects: [
      lastingEntry({ kind: 'hpMax', reduceBy: 4 }, { ...at, id: 'stays', ends: 'greaterRestoration' }),
      lastingEntry({ kind: 'hpMax', reduceBy: 3 }, { ...at, id: 'ends', ends: 'longRest' }),
    ] } } as Character;
    api.getCharacter.mockResolvedValue({ character: drained });
    api.updateCharacter.mockReset().mockImplementation(async (_id: string, body: { data: unknown }) => ({ character: { ...drained, data: body.data } }));
    render(<CharacterSheetViewerModal character={drained} membership={undefined as unknown as CampaignMembership} onClose={() => {}} />);
    await userEvent.click(screen.getByRole('button', { name: 'Short rest' }));
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Short rest' })).getByRole('button', { name: 'Short rest' }));
    await waitFor(() => expect(api.updateCharacter).toHaveBeenCalledTimes(1));
    expect(api.updateCharacter.mock.calls[0][1]).toMatchObject({ rest: 'short', data: { activeEffects: [{ id: 'stays' }, { id: 'ends' }] } });

    await userEvent.click(screen.getByRole('button', { name: 'Long rest' }));
    const dialog = screen.getByRole('dialog', { name: 'Long rest' });
    expect(dialog).toHaveTextContent('Hit points5 to 16');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Long rest' }));
    await waitFor(() => expect(api.updateCharacter).toHaveBeenCalledTimes(2));
    expect(api.updateCharacter.mock.calls[1][1]).toMatchObject({ rest: 'long', data: { hp: { current: 16, maximum: 20 }, activeEffects: [{ id: 'stays' }] } });
  });

  // The campaign's table rules (Rules tab): the rest variant sets the time the dialog names, the healing rule what a long rest does for hit points.
  it.each([
    [undefined, 'It takes 8 hours.', ['Hit points5 to 20', 'Second Wind0 to 1']],
    [{ restVariant: 'gritty' }, 'It takes 7 days.', ['Hit points5 to 20', 'Second Wind0 to 1']],
    [{ restVariant: 'epic', longRestHealing: 'slow' }, 'It takes 1 hour.', ['Second Wind0 to 1', 'Hit points stay as they are: Hit Dice heal']],
    [{ longRestHealing: 'none' }, 'It takes 8 hours.', ['Second Wind0 to 1', 'Hit points stay as they are: Hit Dice heal']],
  ])('names the time and the healing a long rest has under %o', async (rules, takes, lines) => {
    const campaign = { id: 'c1', name: 'The Keep', ...(rules && { rules }) } as NonNullable<Character['campaign']>;
    render(<CharacterSheetViewerModal character={{ ...tired, campaign }} membership={undefined as unknown as CampaignMembership} onClose={() => {}} />);
    await userEvent.click(screen.getByRole('button', { name: 'Long rest' }));
    const dialog = screen.getByRole('dialog', { name: 'Long rest' });
    expect(dialog).toHaveTextContent(takes);
    expect(within(dialog).getAllByRole('listitem').map((li) => li.textContent)).toEqual(lines);
  });

  it('ticks a use and saves it', async () => {
    const fresh = fifthEditionCharacter({ featuresAndTraits: [{ name: 'Second Wind', description: '', uses: { max: 1, used: 0, recharge: 'short' } }] });
    api.getCharacter.mockResolvedValue({ character: fresh });
    api.updateCharacter.mockReset().mockImplementation(async (_id: string, body: { data: unknown }) => ({ character: { ...fresh, data: body.data } }));
    render(<CharacterSheetViewerModal character={fresh} membership={undefined as unknown as CampaignMembership} onClose={() => {}} />);
    await userEvent.click(screen.getByRole('button', { name: 'Use Second Wind' }));
    await waitFor(() => expect(api.updateCharacter).toHaveBeenCalledTimes(1));
    expect(api.updateCharacter.mock.calls[0][1]).toMatchObject({ data: { featuresAndTraits: [{ name: 'Second Wind', uses: { used: 1 } }] } });
    expect(screen.getByRole('button', { name: 'Use Second Wind' })).toBeDisabled();
  });
});
