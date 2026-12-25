// Added for Mistwarden on 2026-12-26.
/** How hard the fight is, by the administrator's table: nothing without one. */
import { render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ rateEncounter: vi.fn() }));
vi.mock('@/services/api', () => ({ default: api, api }));

import EncounterLine from '../EncounterLine';

const RATING = { adjustedXp: 1200, thresholds: [{ name: 'Calm', xp: 100 }, { name: 'Rough', xp: 900 }], step: { index: 1, name: 'Rough' }, creatures: [{ name: 'Ogre' }], withoutXp: [] };
const refusal = (message: string, status = 400) => ({ response: { status, data: { message } } });
const show = () => render(<QueryClientProvider client={new QueryClient()}><EncounterLine campaignId="c1" tokenIds={['h', 'g']} /></QueryClientProvider>);
const answered = () => waitFor(() => expect(api.rateEncounter).toHaveBeenCalled());

beforeEach(() => { vi.resetAllMocks(); });

it('names the step and the adjusted XP, and who has none', async () => {
  api.rateEncounter.mockResolvedValue({ ...RATING, withoutXp: [{ name: 'Thing' }] });
  show();
  expect(await screen.findByText('Rough')).toBeInTheDocument();
  expect(screen.getByText('1,200 adjusted XP. 1 without XP.')).toBeInTheDocument();
  expect(api.rateEncounter).toHaveBeenCalledWith('c1', ['g', 'h']);
});

it('says when it is below the first step', async () => {
  api.rateEncounter.mockResolvedValue({ ...RATING, step: null, adjustedXp: 25 });
  show();
  expect(await screen.findByText('Below Calm')).toBeInTheDocument();
});

it.each([
  ['no table is stored', () => api.rateEncounter.mockRejectedValue(refusal('No encounter table is stored'))],
  ['the server cannot be asked', () => api.rateEncounter.mockRejectedValue(refusal('Too many table actions at once.', 429))],
  ['only the party is in the order', () => api.rateEncounter.mockResolvedValue({ ...RATING, creatures: [] })],
])('is absent where %s', async (_why, answer) => {
  answer();
  const { container } = show();
  await answered();
  await new Promise((r) => setTimeout(r, 20));
  expect(container).toBeEmptyDOMElement();
  expect(api.rateEncounter).toHaveBeenCalledTimes(1);
});

it('shows any other refusal', async () => {
  api.rateEncounter.mockRejectedValue(refusal('No character of the party has a level to rate by.'));
  show();
  expect(await screen.findByText('No character of the party has a level to rate by.')).toBeInTheDocument();
});
