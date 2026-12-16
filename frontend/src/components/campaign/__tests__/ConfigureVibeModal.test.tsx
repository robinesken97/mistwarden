/**
 * The Time of Day period editor: pinned layout, the subtitle outside the
 * scrolling list, and no track picker.
 *
 * Layout: the Restore Defaults, Cancel and Save Periods buttons must stay on
 * screen while the period list scrolls. They used to sit below the list
 * inside one scrolling body, so on an ordinary window they were off the
 * bottom with nothing saying the dialog scrolls, and a GM reported the
 * editor had no save button at all.
 *
 * Audio: a period no longer plays a track (music comes from moods), so the
 * editor offers none and a save sends every period without one, an old
 * track or free-text note included.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Campaign } from '@/types';

const mockState: { campaign: Partial<Campaign> } = { campaign: {} };
const updateVibeSettings = vi.fn();

vi.mock('@/contexts/CampaignContext', () => ({
  useCampaign: () => ({
    campaign: mockState.campaign,
    updateVibeSettings,
  }),
}));

vi.mock('@/services/api', () => ({
  default: { updateVibeSettings: vi.fn(), listAssets: vi.fn() },
  api: { updateVibeSettings: vi.fn(), listAssets: vi.fn() },
}));

import api from '@/services/api';
import ConfigureVibeModal from '../ConfigureVibeModal';

const listAssets = api.listAssets as ReturnType<typeof vi.fn>;
const putVibe = api.updateVibeSettings as ReturnType<typeof vi.fn>;

const day = { name: 'Day', hue: '#FF9966', filter: 'none', audio: null };

describe('ConfigureVibeModal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    putVibe.mockResolvedValue({ vibeSettings: { enabled: true, periods: [day] } });
    mockState.campaign = { id: 'c1', vibeSettings: { enabled: false, periods: [day] } };
  });

  it('keeps the footer buttons outside the scrolling period list, and Restore Defaults at the very end of it', async () => {
    render(<ConfigureVibeModal onClose={vi.fn()} />);
    const scrollRegions = ['Save Periods', 'Cancel'].map(
      (label) => screen.getByRole('button', { name: label }).closest('.overflow-y-auto'),
    );
    expect(scrollRegions).toEqual([null, null]);
    const list = screen.getByDisplayValue('Day').closest('.overflow-y-auto');
    const restore = screen.getByRole('button', { name: 'Restore Defaults' });
    expect(list?.contains(restore)).toBe(true);
    const inList = screen.getAllByRole('button').filter((b) => list?.contains(b));
    expect(inList[inList.length - 1]).toBe(restore);
  });

  // The footer is the dialog's own row of buttons (DIALOG_ACTIONS): Cancel, then the main one, which shares the row
  // below sm and keeps its own width, at the right, from sm up.
  it('puts Cancel and Save Periods in the dialog footer, the main button last', async () => {
    render(<ConfigureVibeModal onClose={vi.fn()} />);
    const classes = (element: Element | null) => (element?.getAttribute('class') ?? '').split(/\s+/);
    const save = screen.getByRole('button', { name: 'Save Periods' });
    const cancel = screen.getByRole('button', { name: 'Cancel' });

    expect(save.parentElement).toBe(cancel.parentElement);
    expect(cancel.nextElementSibling).toBe(save);
    expect(classes(save.parentElement)).toEqual(expect.arrayContaining(['flex', 'flex-wrap', 'sm:justify-end']));
  });

  it('puts the period cards inside a scrollable region', async () => {
    render(<ConfigureVibeModal onClose={vi.fn()} />);
    const nameInput = screen.getByDisplayValue('Day');
    expect(nameInput.closest('.overflow-y-auto')).not.toBeNull();
  });

  // Its -mt-4 tucks it under the title; inside the scrolling list that cut its first line off.
  it('is titled Time of Day, with its subtitle outside the scrolling list', () => {
    render(<ConfigureVibeModal onClose={vi.fn()} />);
    expect(screen.getByRole('heading', { name: 'Time of Day' })).toBeTruthy();
    expect(screen.getByText(/Define the time-of-day periods/).closest('.overflow-y-auto')).toBeNull();
  });

  it('offers no track and loads no audio library', () => {
    render(<ConfigureVibeModal onClose={vi.fn()} />);
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.queryByText(/audio/i)).toBeNull();
    expect(listAssets).not.toHaveBeenCalled();
  });

  it('saves every period without a track, an old track or free-text note included', async () => {
    mockState.campaign = {
      id: 'c1',
      vibeSettings: { enabled: true, periods: [{ ...day, audio: '11111111-1111-4111-8111-111111111111' }, { ...day, name: 'Night', audio: 'birds_chirping.mp3' }] },
    };
    render(<ConfigureVibeModal onClose={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Save Periods' }));
    await waitFor(() => expect(putVibe).toHaveBeenCalled());
    expect(putVibe.mock.calls[0][1].periods.map((p: { audio: unknown }) => p.audio)).toEqual([null, null]);
  });

  it('offers each period Day or Night as its map picture, reading one stored without by its name, and saves the choice', async () => {
    mockState.campaign = { id: 'c1', vibeSettings: { enabled: true, periods: [day, { ...day, name: 'Night' }] } };
    render(<ConfigureVibeModal onClose={vi.fn()} />);
    const groups = screen.getAllByRole('radiogroup', { name: 'Map picture' });
    expect(groups.map((g) => g.querySelector('[aria-checked="true"]')?.textContent)).toEqual(['Day', 'Night']);
    await userEvent.click(within(groups[0]).getByRole('radio', { name: 'Night' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save Periods' }));
    await waitFor(() => expect(putVibe).toHaveBeenCalled());
    expect(putVibe.mock.calls[0][1].periods.map((p: { picture: unknown }) => p.picture)).toEqual(['night', 'night']);
  });

  it('offers each period Lights decide, off unless stored on, and saves the choice', async () => {
    mockState.campaign = { id: 'c1', vibeSettings: { enabled: true, periods: [{ ...day, name: 'Night' }, { ...day, name: 'Dark', lightsDecide: true }] } };
    render(<ConfigureVibeModal onClose={vi.fn()} />);
    const groups = screen.getAllByRole('switch', { name: 'Lights decide' });
    expect(groups.map((g) => g.getAttribute('aria-checked'))).toEqual(['false', 'true']);
    expect(groups[0].getAttribute('aria-describedby')).toBeTruthy();
    await userEvent.click(groups[0]);
    await userEvent.click(screen.getByRole('button', { name: 'Save Periods' }));
    await waitFor(() => expect(putVibe).toHaveBeenCalled());
    expect(putVibe.mock.calls[0][1].periods.map((p: { lightsDecide?: boolean }) => p.lightsDecide)).toEqual([true, true]);
  });

  // A rename or delete of the period in force ends the vibe; the GM's page
  // takes that from the answer, as everyone else's does from the broadcast.
  it('takes the vibe the save leaves in force', async () => {
    putVibe.mockResolvedValue({ vibeSettings: { enabled: true, periods: [{ ...day, name: 'Noon' }] }, currentVibe: null });
    render(<ConfigureVibeModal onClose={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Save Periods' }));
    await waitFor(() => expect(updateVibeSettings).toHaveBeenCalledWith({ enabled: true, periods: [{ ...day, name: 'Noon' }] }, null));
  });
});
