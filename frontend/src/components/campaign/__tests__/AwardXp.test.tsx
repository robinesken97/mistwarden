// Added for Mistwarden on 2026-12-26.
/** Award XP: what is counted and shared is the server's, and the same creatures are awarded under one request id. */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ getCampaignCharacters: vi.fn(), previewXp: vi.fn(), awardXp: vi.fn() }));
vi.mock('@/services/api', () => ({ default: api, api }));
const showToast = vi.hoisted(() => vi.fn());
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }) }));

import AwardXp, { awardId } from '../AwardXp';

const POINTS: Record<string, number | null> = { ogre: 450, wolf: 50, thing: null };
const NAMES: Record<string, string> = { ogre: 'Ogre', wolf: 'Wolf', thing: 'Thing' };
/** The server's sum and shares (routes/campaignXp.ts), Smith being an NPC sheet. */
const preview = async (_c: string, tokenIds: string[], characterIds: string[]) => {
  const creatures = tokenIds.map((tokenId) => ({ tokenId, name: NAMES[tokenId], points: POINTS[tokenId] }));
  const sum = creatures.reduce((n, c) => n + (c.points ?? 0), 0);
  const taking = characterIds.filter((id) => id !== 'smith');
  return {
    creatures, unknownTokenIds: [], sum, unknown: 0,
    share: taking.length ? { each: Math.floor(sum / taking.length), rest: sum % taking.length, characterIds: taking } : null,
    skipped: characterIds.includes('smith') ? [{ characterId: 'smith', name: 'Smith', reason: 'An NPC sheet' }] : [],
  };
};
const hero = (id: string, name: string) => ({ id, name, tokenImageUrl: null });
const onClose = vi.fn();
const show = () => render(
  <QueryClientProvider client={new QueryClient()}>
    <AwardXp campaignId="c1" creatures={[{ tokenId: 'ogre', on: true }, { tokenId: 'wolf', on: false }, { tokenId: 'thing', on: false }]} onClose={onClose} />
  </QueryClientProvider>,
);
const award = async () => {
  await waitFor(() => expect(screen.getByRole('button', { name: 'Award' })).toBeEnabled());
  await userEvent.click(screen.getByRole('button', { name: 'Award' }));
};

beforeEach(() => {
  vi.clearAllMocks();
  api.getCampaignCharacters.mockResolvedValue({ roster: [
    { userId: 'dm', role: 'GM', characters: [hero('villain', 'Villain')] },
    { userId: 'p1', role: 'PLAYER', characters: [hero('aria', 'Aria'), hero('smith', 'Smith')] },
    { userId: 'p2', role: 'PLAYER', characters: [hero('borin', 'Borin')] },
  ] });
  api.previewXp.mockImplementation(preview);
  api.awardXp.mockResolvedValue({ each: 225, rest: 0, awarded: [{ characterId: 'aria', name: 'Aria', experiencePoints: 900, reachesLevel: 3 }, { characterId: 'borin', name: 'Borin', experiencePoints: 300, reachesLevel: null }], skipped: [] });
});

it('lists what each is worth, who takes no part and why, and awards the parts shown', async () => {
  show();
  expect(await screen.findAllByText('Gets 225 XP')).toHaveLength(2);
  expect(screen.getByText('XP unknown, counted as none.')).toBeInTheDocument();
  expect(screen.getByText('An NPC sheet.')).toBeInTheDocument();
  expect(screen.getByRole('switch', { name: 'Smith shares' })).toBeDisabled();
  expect(screen.queryByText('Villain')).toBeNull();
  await award();
  expect(api.awardXp).toHaveBeenCalledWith('c1', { requestId: awardId(['ogre']), characterIds: ['aria', 'borin'], pointsEach: 225, tokenIds: ['ogre'] });
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  expect(showToast).toHaveBeenCalledWith('Awarded 225 XP each. Aria has enough for level 3.', 'success');
});

it('works the parts out again for other creatures and characters', async () => {
  show();
  await screen.findAllByText('Gets 225 XP');
  await userEvent.click(screen.getByRole('switch', { name: 'Wolf counts' }));
  expect(await screen.findAllByText('Gets 250 XP')).toHaveLength(2);
  await userEvent.click(screen.getByRole('switch', { name: 'Borin shares' }));
  expect(await screen.findByText('Gets 500 XP')).toBeInTheDocument();
  expect(screen.getByText('Takes no part.')).toBeInTheDocument();
  await award();
  expect(api.awardXp).toHaveBeenCalledWith('c1', { requestId: awardId(['wolf', 'ogre']), characterIds: ['aria'], pointsEach: 500, tokenIds: ['ogre', 'wolf'] });
});

it('shows a creature awarded already as marked and off, and leaves it out of the next award', async () => {
  api.previewXp.mockImplementation(async (c: string, tokenIds: string[], characterIds: string[]) => {
    const sent = await preview(c, tokenIds, characterIds);
    return { ...sent, creatures: sent.creatures.map((t) => (t.tokenId === 'ogre' ? { ...t, awarded: true } : t)) };
  });
  show();
  const ogre = await screen.findByRole('switch', { name: 'Ogre counts' });
  expect(ogre).not.toBeChecked();
  expect(ogre).toBeDisabled();
  expect(screen.getByText('450 XP, awarded already.')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Award' })).toBeDisabled();
  await userEvent.click(screen.getByRole('switch', { name: 'Wolf counts' }));
  await award();
  expect(api.awardXp).toHaveBeenCalledWith('c1', { requestId: awardId(['wolf']), characterIds: ['aria', 'borin'], pointsEach: 25, tokenIds: ['wolf'] });
});

it('sends one request for a double press, and names the same creatures alike wherever they are awarded', async () => {
  let done: (v: unknown) => void = () => {};
  api.awardXp.mockReturnValue(new Promise((r) => { done = r; }));
  show();
  await screen.findAllByText('Gets 225 XP');
  await userEvent.dblClick(screen.getByRole('button', { name: 'Award' }));
  expect(api.awardXp).toHaveBeenCalledTimes(1);
  done({ each: 225, rest: 0, awarded: [], skipped: [] });
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  expect(awardId(['a', 'b'])).toBe(awardId(['b', 'a']));
  expect(awardId(['a', 'b'])).not.toBe(awardId(['a', 'c']));
  expect(awardId(Array.from({ length: 200 }, (_, i) => `token-${i}`)).length).toBeLessThanOrEqual(100);
});

it('says so where these creatures were awarded already, and shows any other refusal', async () => {
  api.awardXp.mockRejectedValueOnce({ response: { status: 409, data: { message: 'That requestId was already used for another award.' } } })
    .mockRejectedValueOnce({ response: { status: 400, data: { message: 'This campaign levels by milestone.' } } });
  show();
  await screen.findAllByText('Gets 225 XP');
  await award();
  expect(await screen.findByRole('alert')).toHaveTextContent('XP for these creatures has been awarded already.');
  await award();
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('This campaign levels by milestone.'));
  expect(onClose).not.toHaveBeenCalled();
});

it('reads again whose XP was awarded after a refusal for that', async () => {
  api.awardXp.mockRejectedValueOnce({ response: { status: 409 } });
  show();
  await screen.findAllByText('Gets 225 XP');
  api.previewXp.mockImplementation(async (c: string, tokenIds: string[], characterIds: string[]) => {
    const sent = await preview(c, tokenIds, characterIds);
    return { ...sent, creatures: sent.creatures.map((t) => (t.tokenId === 'ogre' ? { ...t, awarded: true } : t)) };
  });
  await award();
  expect(await screen.findByText('450 XP, awarded already.')).toBeInTheDocument();
  expect(screen.getByRole('alert')).toHaveTextContent('XP for these creatures has been awarded already.');
});

it('says that a repeated award added nothing', async () => {
  api.awardXp.mockResolvedValue({ each: 225, rest: 0, awarded: [{ characterId: 'aria', name: 'Aria', experiencePoints: 900, reachesLevel: 3 }], skipped: [], repeated: true });
  show();
  await screen.findAllByText('Gets 225 XP');
  await award();
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  expect(showToast.mock.calls).toEqual([['Already awarded within the last hour. Nothing was added.', 'info']]);
});

it('awards nothing with no creature on', async () => {
  show();
  await screen.findAllByText('Gets 225 XP');
  await userEvent.click(screen.getByRole('switch', { name: 'Ogre counts' }));
  expect(screen.getByRole('button', { name: 'Award' })).toBeDisabled();
});
