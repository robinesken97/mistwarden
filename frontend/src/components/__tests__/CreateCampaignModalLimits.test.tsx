/**
 * New Campaign takes the names and descriptions the server takes.
 *
 * It refused a name of more than 100 characters, or of one letter, and its
 * description box had no limit, while the server takes a name of 1 to 200
 * characters and a description of up to 5,000. Both dialogs now stop each
 * box at the server's limits, from one file both sides share.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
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
  fireEvent.click(screen.getByRole('button', { name: /Create Campaign/ }));
  await waitFor(() => expect(createCampaign).toHaveBeenCalledWith(expect.objectContaining({ name })));
});

// The first place a new GM reads the role's name says what it is.
it('tells its creator they become the game master (GM)', () => {
  open();
  expect(screen.getByText(/You will be automatically assigned/)).toHaveTextContent(
    'You will be automatically assigned as the game master (GM) for this campaign.'
  );
  expect(document.body.textContent).not.toMatch(/dungeon\s+master/i);
});

describe('the ruleset picker', () => {
  const create = async () => {
    fireEvent.change(screen.getByPlaceholderText('The Lantern Road'), { target: { value: 'The Keep' } });
    fireEvent.click(screen.getByRole('button', { name: /Create Campaign/ }));
    await waitFor(() => expect(createCampaign).toHaveBeenCalledTimes(1));
    return createCampaign.mock.calls[0][0];
  };
  const picker = () => screen.getByRole('radiogroup', { name: 'Ruleset' });
  const gameSystem = (value: string) => fireEvent.change(screen.getByLabelText('Game System'), { target: { value } });
  const openFifth = () => { open(); gameSystem('FIFTH_EDITION'); };

  it('starts at 2014 and sends its edition, parameters and content policy', async () => {
    openFifth();
    expect(within(picker()).getByRole('radio', { name: '2014 rules' })).toBeChecked();
    expect(await create()).toMatchObject({ edition: '2014', contentPolicy: '2014-only', rules: { exhaustion: '2014-levels', bloodied: false } });
  });

  it('sends the 2024 values when 2024 is picked', async () => {
    openFifth();
    fireEvent.click(within(picker()).getByRole('radio', { name: '2024 rules' }));
    expect(await create()).toMatchObject({ edition: '2024', contentPolicy: '2024-legacy-fallback', rules: { exhaustion: '2024-stacking', grapple: '2024-save', bloodied: true } });
  });

  it('opens the rows under Custom, and changing one keeps it Custom', async () => {
    openFifth();
    expect(screen.queryByRole('radiogroup', { name: 'Grapple' })).toBeNull();
    fireEvent.click(within(picker()).getByRole('radio', { name: 'Custom' }));
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Grapple' })).getByRole('radio', { name: 'Save' }));
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Content policy' })).getByRole('radio', { name: '2024 only' }));
    expect(within(picker()).getByRole('radio', { name: 'Custom' })).toBeChecked();
    expect(await create()).toMatchObject({ edition: '2014', contentPolicy: '2024-strict', rules: { grapple: '2024-save', exhaustion: '2014-levels' } });
  });

  it('shows nothing of it for a campaign without a system or for another system, and still sends the stored defaults', async () => {
    open();
    expect(screen.queryByRole('radiogroup', { name: 'Ruleset' })).toBeNull();
    expect(screen.queryByRole('radiogroup', { name: 'Content policy' })).toBeNull();
    gameSystem('FANTASY_D20');
    expect(screen.queryByRole('radiogroup', { name: 'Ruleset' })).toBeNull();
    expect(await create()).toMatchObject({ gameSystem: 'FANTASY_D20', edition: '2014', contentPolicy: '2014-only' });
  });

  it('brings the picker back, with its choice, when 5E is picked again', () => {
    openFifth();
    fireEvent.click(within(picker()).getByRole('radio', { name: '2024 rules' }));
    gameSystem('');
    expect(screen.queryByRole('radiogroup', { name: 'Ruleset' })).toBeNull();
    gameSystem('FIFTH_EDITION');
    expect(within(picker()).getByRole('radio', { name: '2024 rules' })).toBeChecked();
  });
});
