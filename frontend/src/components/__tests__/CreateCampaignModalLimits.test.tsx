/**
 * New Campaign takes the names and descriptions the server takes.
 *
 * It refused a name of more than 100 characters, or of one letter, and its
 * description box had no limit, while the server takes a name of 1 to 200
 * characters and a description of up to 5,000. Both dialogs now stop each
 * box at the server's limits, from one file both sides share.
 */

import { it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { chooseOption } from '@/test/select';
import { CAMPAIGN_LIMITS } from '@/constants/campaignLimits';

const createCampaign = vi.hoisted(() => vi.fn());
vi.mock('@/services/campaign.service', () => ({ default: { createCampaign } }));

import CreateCampaignModal from '../CreateCampaignModal';

beforeEach(() => {
  createCampaign.mockReset().mockResolvedValue({ id: 'c1', name: 'x' });
});

const open = () => render(<CreateCampaignModal isOpen onClose={() => {}} onSuccess={() => {}} />);

it('stops the name and description at the server\'s limits', () => {
  open();
  expect((screen.getByPlaceholderText('The Lantern Road') as HTMLInputElement).maxLength).toBe(CAMPAIGN_LIMITS.maxNameLength);
  expect((screen.getByPlaceholderText(/A classic fantasy adventure/) as HTMLTextAreaElement).maxLength).toBe(CAMPAIGN_LIMITS.maxDescriptionLength);
});

it.each([
  ['a name of 150 characters', 'N'.repeat(150)],
  ['a one-letter name', 'Q'],
])('creates a campaign with %s', async (_label, name) => {
  open();
  fireEvent.change(screen.getByPlaceholderText('The Lantern Road'), { target: { value: name } });
  fireEvent.click(screen.getByRole('button', { name: /Create campaign/ }));
  // Nothing chosen: 5E (2014 rules).
  await waitFor(() => expect(createCampaign).toHaveBeenCalledWith(expect.objectContaining({ name, gameSystem: 'FIFTH_EDITION' })));
});

// The first place a new GM reads the role's name says what it is.
it('tells its creator they will be the DM', () => {
  open();
  expect(screen.getByText(/You will be the DM/)).toHaveTextContent(
    'You will be the DM of this campaign.'
  );
});

// The edition and the rule parameters change nothing yet, so the dialog does not ask for them (Campaign settings, Rules).
it.each(['FIFTH_EDITION', 'FANTASY_D20'])('asks nothing about rulesets for %s, and still sends the 2014 values', async (system) => {
  open();
  chooseOption(screen.getByLabelText('Game system'), system);
  for (const name of ['Ruleset', 'Content policy', 'Grapple']) expect(screen.queryByRole('radiogroup', { name })).toBeNull();
  fireEvent.change(screen.getByPlaceholderText('The Lantern Road'), { target: { value: 'The Keep' } });
  fireEvent.click(screen.getByRole('button', { name: /Create campaign/ }));
  await waitFor(() => expect(createCampaign).toHaveBeenCalledWith(expect.objectContaining({
    gameSystem: system, edition: '2014', contentPolicy: '2014-only', rules: expect.objectContaining({ exhaustion: '2014-levels', bloodied: false }),
  })));
});

it('asks before it drops what was typed, and closes at once without a change', async () => {
  const onClose = vi.fn();
  render(<CreateCampaignModal isOpen onClose={onClose} onSuccess={() => {}} />);
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(onClose).toHaveBeenCalledTimes(1);
  fireEvent.change(screen.getByPlaceholderText('The Lantern Road'), { target: { value: 'The Keep' } });
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(onClose).toHaveBeenCalledTimes(1);
  fireEvent.click(await screen.findByRole('button', { name: 'Discard' }));
  expect(onClose).toHaveBeenCalledTimes(2);
});
