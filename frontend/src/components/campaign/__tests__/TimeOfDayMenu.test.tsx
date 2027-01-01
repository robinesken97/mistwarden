/**
 * The atmosphere in the top bar: its symbol is the weather's, without any the period's own, its word the period. The DM's opens
 * one card with the moods, the time of day and the weather; a player's is text. Each group's own behaviour: AtmosphereMoods,
 * VibeTracker and AtmosphereWeather's tests.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import type { Campaign } from '@/types';
import type { Weather } from '@/utils/weather';
import { SIDEWAYS_QUERY } from '@/constants/layout';
import { useWeatherStore } from '@/stores/weatherStore';

const emitVibeUpdate = vi.fn();
const emitTimePass = vi.fn().mockResolvedValue({ ok: true });
const campaign = {
  id: 'c1', currentVibe: 'day', vibeSettings: { periods: ['day', 'night'].map((name) => ({ name, hue: '#FF9966', filter: 'none' })) },
} as unknown as Campaign;
vi.mock('@/contexts/WebSocketContext', () => ({ useWebSocket: () => ({ socket: { emitVibeUpdate, emitTimePass } }) }));
vi.mock('@/contexts/CampaignContext', () => ({ useCampaign: () => ({ campaign, userRole: 'GM', currentVibe: campaign.currentVibe }) }));
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));
vi.mock('@/services/map.service', () => ({ default: { updateMap: vi.fn().mockResolvedValue({}) } }));
vi.mock('@/services/api', () => {
  const client = { listMoods: vi.fn().mockResolvedValue({ moods: [{ id: 'm1', name: 'Crypt', hue: '#3b2a5e', effect: 'mist', playlistId: null }] }) };
  return { api: client, default: client };
});

import { api } from '@/services/api';
import mapService from '@/services/map.service';
import TimeOfDayMenu, { TimeOfDayText } from '../TimeOfDayMenu';

const weather = (kind: Weather['kind'] | null) => useWeatherStore.setState({
  scene: kind && { mapId: 'm1', weather: { kind, wind: 0.5, direction: 180, density: 0.5 }, sheltered: [] },
});
/** The symbols drawn at every width, and those a narrow card draws instead of the word. */
const symbols = (root: Element) => [...root.querySelectorAll('[aria-hidden] > svg')]
  .map((svg) => `${[...svg.classList].find((c) => c.startsWith('lucide-'))}${svg.classList.contains('hidden') ? ' (narrow)' : ''}`);

beforeEach(() => {
  vi.clearAllMocks();
  weather(null);
});

describe('the control', () => {
  it.each([
    ['day', null, 'Day, no weather.', ['lucide-sun']],
    ['day', 'rain', 'Day, rain.', ['lucide-cloud-rain', 'lucide-sun (narrow)']],
    ['night', 'rain', 'Night, rain.', ['lucide-cloud-rain', 'lucide-moon (narrow)']],
    ['night', null, 'Night, no weather.', ['lucide-moon']],
    [null, 'snow', 'Time of day not set, snow.', ['lucide-snowflake', 'lucide-sun (narrow)']],
  ] as const)('of %s with %s says "%s"', (currentVibe, kind, says, icons) => {
    weather(kind);
    render(<TimeOfDayMenu campaign={{ ...campaign, currentVibe } as Campaign} />);
    expect(symbols(screen.getByRole('button', { name: says }))).toEqual(icons);
  });

  it('is text for a player, with the same symbol, word and tooltip, and nothing to press', () => {
    weather('rain');
    const { container } = render(<TimeOfDayText period="night" />);
    expect(container.querySelector('button, [role=combobox]')).toBeNull();
    expect(container).toHaveTextContent('Night');
    expect(screen.getByText('Night, rain.')).toHaveClass('sr-only');
    expect(symbols(container)).toEqual(['lucide-cloud-rain', 'lucide-moon (narrow)']);
  });
});

describe('the card', () => {
  const open = () => fireEvent.click(screen.getByRole('button', { name: /^Day/ }));

  it.each([[false], [true]])('holds the moods, the time of day and the weather, in this order (phone: %s)', async (phone) => {
    render(<TimeOfDayMenu campaign={campaign} phone={phone} />);
    expect(api.listMoods).not.toHaveBeenCalled();
    open();
    await screen.findByRole('button', { name: 'Crypt' });
    expect(screen.getAllByRole('dialog', { name: 'Atmosphere' })).toHaveLength(1);
    expect(screen.getAllByRole('heading').map((h) => h.textContent).filter((t) => t !== 'Atmosphere')).toEqual(['Moods', 'Time of day', 'Weather of this scene']);
  });

  it('switches the period and the weather and stays open, so the map shows each', async () => {
    weather('rain');
    render(<TimeOfDayMenu campaign={campaign} />);
    open();
    await screen.findByRole('button', { name: 'Crypt' });
    fireEvent.click(screen.getByRole('radio', { name: 'night' }));
    expect(emitVibeUpdate).toHaveBeenCalledWith({ period: 'night' });
    // Never disabled meanwhile: that would drop the keyboard's focus.
    expect(screen.getByRole('radio', { name: 'night' })).toBeEnabled();
    fireEvent.click(screen.getByRole('radio', { name: 'Gale' }));
    await waitFor(() => expect(mapService.updateMap).toHaveBeenCalledWith('c1', 'm1', { weather: { wind: 1 } }));
    expect(screen.getByRole('dialog', { name: 'Atmosphere' })).toBeInTheDocument();
  });

  it('closes by its X, by Escape, and as the sheltered areas are edited on the map', async () => {
    weather('rain');
    render(<TimeOfDayMenu campaign={campaign} />);
    for (const close of [
      () => fireEvent.click(screen.getByRole('button', { name: 'Close' })),
      () => fireEvent.keyDown(document, { key: 'Escape' }),
      () => fireEvent.click(screen.getByRole('button', { name: 'Edit sheltered areas' })),
    ]) {
      open();
      await screen.findByRole('button', { name: 'Crypt' });
      close();
      expect(screen.queryByRole('dialog')).toBeNull();
    }
  });

  it('opens the Pass time window over it, which lets the time pass', async () => {
    render(<TimeOfDayMenu campaign={campaign} />);
    open();
    await screen.findByRole('button', { name: 'Crypt' });
    fireEvent.click(screen.getByRole('button', { name: 'Pass time' }));
    const window = await screen.findByRole('dialog', { name: 'Pass time' });
    // The first press asks, the second sends.
    fireEvent.click(within(window).getByRole('button', { name: /^1 hour/ }));
    fireEvent.click(within(window).getByRole('button', { name: /^1 hour/ }));
    await waitFor(() => expect(emitTimePass).toHaveBeenCalledWith({ minutes: 60 }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Pass time' })).toBeNull());
    expect(screen.getByRole('dialog', { name: 'Atmosphere' })).toBeInTheDocument();
  });

  it('stays open as Escape closes the menu of a mood in it', async () => {
    render(<TimeOfDayMenu campaign={campaign} />);
    open();
    fireEvent.contextMenu(await screen.findByRole('button', { name: 'Crypt' }));
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(screen.getByRole('dialog', { name: 'Atmosphere' })).toBeInTheDocument();
  });

  it('is a tall sheet on a phone held upright, and the floating card on its side', async () => {
    const card = () => document.querySelector('[data-hides-panel]');
    const { unmount } = render(<TimeOfDayMenu campaign={campaign} phone />);
    open();
    await screen.findByRole('button', { name: 'Crypt' });
    expect(card()).toBeNull();
    expect(screen.getByRole('button', { name: 'Make Atmosphere half height' })).toBeInTheDocument();
    unmount();
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === SIDEWAYS_QUERY, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    render(<TimeOfDayMenu campaign={campaign} phone />);
    open();
    await screen.findByRole('button', { name: 'Crypt' });
    expect(card()).not.toBeNull();
    vi.unstubAllGlobals();
  });

  it('says what the players see, and has the editor of the times of day in their head', async () => {
    render(<TimeOfDayMenu campaign={campaign} />);
    open();
    await screen.findByRole('button', { name: 'Crypt' });
    expect(screen.getByText('Players see time, tint and weather')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Edit times of day' })).toHaveLength(1);
  });

  it("takes the dock panel's place on a phone, and gives it back", async () => {
    const onFoldDock = vi.fn();
    const menu = (dockTab: string | null) => <TimeOfDayMenu campaign={campaign} phone dockTab={dockTab} onFoldDock={onFoldDock} />;
    const { rerender } = render(menu('party'));
    open();
    await screen.findByRole('button', { name: 'Crypt' });
    expect(onFoldDock).toHaveBeenCalledOnce();
    rerender(menu(null));
    expect(screen.getByRole('dialog', { name: 'Atmosphere' })).toBeInTheDocument();
    rerender(menu('log'));
    expect(screen.getByRole('button', { name: /^Day/ })).toHaveAttribute('aria-expanded', 'false');
  });
});
