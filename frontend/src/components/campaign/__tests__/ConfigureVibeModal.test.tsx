/**
 * The Time of day period editor: a list of periods, one opened in its place,
 * under a pinned head and footer, and no track picker.
 *
 * Layout: Cancel and Save must stay on screen while the list scrolls. They
 * used to sit below the list inside one scrolling body, so on an ordinary
 * window they were off the bottom with nothing saying the dialog scrolls, and
 * a GM reported the editor had no save button at all.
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

/** The period rows' titles, in order. */
const names = () => screen.getAllByRole('button').filter((b) => b.hasAttribute('aria-expanded')).map((b) => b.textContent);
/** Opens a period's row: its fields stand in it. */
const openPeriod = (name: string) => userEvent.click(screen.getByRole('button', { name }));
const save = () => userEvent.click(screen.getByRole('button', { name: 'Save' }));

describe('ConfigureVibeModal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    putVibe.mockResolvedValue({ vibeSettings: { enabled: true, periods: [day] } });
    mockState.campaign = { id: 'c1', vibeSettings: { enabled: false, periods: [day] } };
  });

  it('keeps the footer buttons outside the scrolling period list, and Restore defaults at the very end of it', () => {
    render(<ConfigureVibeModal onClose={vi.fn()} />);
    const scrollRegions = ['Save', 'Cancel'].map((label) => screen.getByRole('button', { name: label }).closest('.overflow-y-auto'));
    expect(scrollRegions).toEqual([null, null]);
    const list = screen.getByRole('button', { name: 'Day' }).closest('.overflow-y-auto');
    const restore = screen.getByRole('button', { name: 'Restore defaults' });
    expect(list?.contains(restore)).toBe(true);
    const inList = screen.getAllByRole('button').filter((b) => list?.contains(b));
    expect(inList.slice(-2)).toEqual([screen.getByRole('button', { name: 'Add period' }), restore]);
  });

  // The footer is the dialog's own row of buttons (DIALOG_ACTIONS): Cancel, then the main one.
  it('puts Cancel and Save in the dialog footer, the main button last', () => {
    render(<ConfigureVibeModal onClose={vi.fn()} />);
    const saveButton = screen.getByRole('button', { name: 'Save' });
    const cancel = screen.getByRole('button', { name: 'Cancel' });
    expect(saveButton.parentElement).toBe(cancel.parentElement);
    expect(cancel.nextElementSibling).toBe(saveButton);
  });

  it('is titled Time of day and opens one period at a time, inside the scrolling list', async () => {
    mockState.campaign = { id: 'c1', vibeSettings: { enabled: true, periods: [day, { ...day, name: 'night', lightsDecide: true }] } };
    render(<ConfigureVibeModal onClose={vi.fn()} />);
    expect(screen.getByRole('heading', { name: 'Time of day' })).toBeTruthy();
    expect(screen.getByText(/The periods of a day/)).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: 'Name' })).toBeNull();
    // The closed row says what sets it apart.
    expect(screen.getByText('Night picture')).toBeTruthy();
    expect(screen.getByText('Lights decide')).toBeTruthy();

    await openPeriod('Day');
    const name = screen.getByRole('textbox', { name: 'Name' });
    expect(name).toHaveValue('Day');
    expect(name.closest('.overflow-y-auto')).not.toBeNull();
    await openPeriod('Night');
    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('night');
    await openPeriod('Night');
    expect(screen.queryByRole('textbox', { name: 'Name' })).toBeNull();
  });

  it('offers no track and loads no audio library', async () => {
    render(<ConfigureVibeModal onClose={vi.fn()} />);
    await openPeriod('Day');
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
    await save();
    await waitFor(() => expect(putVibe).toHaveBeenCalled());
    expect(putVibe.mock.calls[0][1].periods.map((p: { audio: unknown }) => p.audio)).toEqual([null, null]);
  });

  it('offers each period Day or Night as its map picture, reading one stored without by its name, and saves the choice', async () => {
    mockState.campaign = { id: 'c1', vibeSettings: { enabled: true, periods: [day, { ...day, name: 'Night' }] } };
    render(<ConfigureVibeModal onClose={vi.fn()} />);
    const checked = () => screen.getByRole('radiogroup', { name: 'Map picture' }).querySelector('[aria-checked="true"]')?.textContent;
    await openPeriod('Night');
    expect(checked()).toBe('Night');
    await openPeriod('Day');
    expect(checked()).toBe('Day');
    await userEvent.click(within(screen.getByRole('radiogroup', { name: 'Map picture' })).getByRole('radio', { name: 'Night' }));
    await save();
    await waitFor(() => expect(putVibe).toHaveBeenCalled());
    expect(putVibe.mock.calls[0][1].periods.map((p: { picture: unknown }) => p.picture)).toEqual(['night', 'night']);
  });

  it('offers each period Lights decide, off unless stored on, and saves the choice', async () => {
    mockState.campaign = { id: 'c1', vibeSettings: { enabled: true, periods: [{ ...day, name: 'Night' }, { ...day, name: 'Dark', lightsDecide: true }] } };
    render(<ConfigureVibeModal onClose={vi.fn()} />);
    const lights = () => screen.getByRole('switch', { name: 'Lights decide' });
    await openPeriod('Dark');
    expect(lights()).toHaveAttribute('aria-checked', 'true');
    await openPeriod('Night');
    expect(lights()).toHaveAttribute('aria-checked', 'false');
    expect(lights().getAttribute('aria-describedby')).toBeTruthy();
    await userEvent.click(lights());
    await save();
    await waitFor(() => expect(putVibe).toHaveBeenCalled());
    expect(putVibe.mock.calls[0][1].periods.map((p: { lightsDecide?: boolean }) => p.lightsDecide)).toEqual([true, true]);
  });

  // A rename or delete of the period in force ends the vibe; the GM's page
  // takes that from the answer, as everyone else's does from the broadcast.
  it('takes the vibe the save leaves in force', async () => {
    putVibe.mockResolvedValue({ vibeSettings: { enabled: true, periods: [{ ...day, name: 'Noon' }] }, currentVibe: null });
    render(<ConfigureVibeModal onClose={vi.fn()} />);
    await save();
    await waitFor(() => expect(updateVibeSettings).toHaveBeenCalledWith({ enabled: true, periods: [{ ...day, name: 'Noon' }] }, null));
  });
  it('deletes the opened period and no other, and never the only one', async () => {
    mockState.campaign = { id: 'c1', vibeSettings: { enabled: true, periods: [day, { ...day, name: 'Night' }] } };
    render(<ConfigureVibeModal onClose={vi.fn()} />);
    await openPeriod('Night');
    await userEvent.click(screen.getByRole('button', { name: 'Delete period' }));
    expect(names()).toEqual(['Day']);
    await openPeriod('Day');
    expect(screen.getByRole('button', { name: 'Delete period' })).toBeDisabled();
  });

  it('adds a period and opens it', async () => {
    render(<ConfigureVibeModal onClose={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Add period' }));
    expect(names()).toEqual(['Day', 'Period 2']);
    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('Period 2');
  });

  describe('Restore defaults', () => {
    it('asks first when the periods are the person\'s own: Cancel keeps them, the confirm restores the four defaults', async () => {
      mockState.campaign = { id: 'c1', vibeSettings: { enabled: true, periods: [day, { ...day, name: 'Twilight' }] } };
      render(<ConfigureVibeModal onClose={vi.fn()} />);
      await userEvent.click(screen.getByRole('button', { name: 'Restore defaults' }));
      const ask = await screen.findByRole('dialog', { name: 'Restore the default periods?' });
      expect(names()).toEqual(['Day', 'Twilight']);

      await userEvent.click(within(ask).getByRole('button', { name: 'Cancel' }));
      await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Restore the default periods?' })).toBeNull());
      expect(names()).toEqual(['Day', 'Twilight']);

      await userEvent.click(screen.getByRole('button', { name: 'Restore defaults' }));
      await userEvent.click(within(await screen.findByRole('dialog', { name: 'Restore the default periods?' })).getByRole('button', { name: 'Restore' }));
      await waitFor(() => expect(names()).toEqual(['Dawn', 'Day', 'Dusk', 'Night']));
      expect(putVibe).not.toHaveBeenCalled();
    });

    it('closes only the question on Escape: the dialog stays open and the periods stay', async () => {
      mockState.campaign = { id: 'c1', vibeSettings: { enabled: true, periods: [day, { ...day, name: 'Twilight' }] } };
      const onClose = vi.fn();
      render(<ConfigureVibeModal onClose={onClose} />);
      await userEvent.click(screen.getByRole('button', { name: 'Restore defaults' }));
      await screen.findByRole('dialog', { name: 'Restore the default periods?' });
      await userEvent.keyboard('{Escape}');
      await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Restore the default periods?' })).toBeNull());
      expect(onClose).not.toHaveBeenCalled();
      expect(names()).toEqual(['Day', 'Twilight']);
    });

    it('restores at once when the periods already are the defaults: nothing to lose', async () => {
      mockState.campaign = { id: 'c1', vibeSettings: { enabled: true, periods: [
        { name: 'dawn', hue: '#E8B4C8', filter: 'brightness(0.92) saturate(0.95) hue-rotate(-5deg)', audio: null, picture: 'day' },
        { name: 'day', hue: '#FFFFFF', filter: 'brightness(1.0) saturate(1.0)', audio: null, picture: 'day' },
        { name: 'dusk', hue: '#FF9966', filter: 'brightness(0.85) saturate(1.1)', audio: null, picture: 'day' },
        { name: 'night', hue: '#1A1A2E', filter: 'brightness(0.6) saturate(0.7) contrast(1.1)', audio: null, picture: 'night' },
      ] } };
      render(<ConfigureVibeModal onClose={vi.fn()} />);
      await userEvent.click(screen.getByRole('button', { name: 'Restore defaults' }));
      expect(screen.queryByRole('dialog', { name: 'Restore the default periods?' })).toBeNull();
      expect(names()).toEqual(['Dawn', 'Day', 'Dusk', 'Night']);
    });
  });
});
