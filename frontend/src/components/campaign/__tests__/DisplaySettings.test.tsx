// Added for Mistwarden on 2026-11-27.
/**
 * The desk header's "Display on this device" button opens this device's fog
 * and dice choices in a small panel, which Escape or a press outside closes.
 */
import { beforeEach, describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { DisplaySettingsButton } from '../DisplaySettings';
import { areaDrawn, areaShow } from '../map/areaDisplay';
import ThemeChoice from '../ThemeChoice';
import { AuthContext } from '@/contexts/AuthContext';
import { api } from '@/services/api';

const applyUserPreferences = vi.hoisted(() => vi.fn());
vi.mock('@/contexts/ThemeContext', () => ({ useTheme: () => ({ appearance: null, applyUserPreferences }) }));

const follow = () => screen.getByRole('switch', { name: 'Lights follow while dragging' });

it('opens the fog and dice choices, and closes on Escape and on a press outside', () => {
  render(<DisplaySettingsButton />);
  const button = screen.getByRole('button', { name: 'Display on this device' });
  expect(button).toHaveAttribute('aria-expanded', 'false');

  fireEvent.click(button);
  expect(button).toHaveAttribute('aria-expanded', 'true');
  const panel = screen.getByRole('group', { name: 'Display on this device' });
  expect(screen.getByRole('radiogroup', { name: 'Fog' })).toBeInTheDocument();
  expect(screen.getByRole('radiogroup', { name: 'Dice animation' })).toBeInTheDocument();
  expect(follow()).toBeChecked();

  fireEvent.pointerDown(panel);
  expect(button).toHaveAttribute('aria-expanded', 'true');
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(button).toHaveAttribute('aria-expanded', 'false');
  expect(button).toHaveFocus();

  fireEvent.click(button);
  fireEvent.pointerDown(document.body);
  expect(screen.queryByRole('group', { name: 'Display on this device' })).toBeNull();
});

it('keeps whether carried lights follow a drag on this device', () => {
  window.localStorage.clear();
  render(<DisplaySettingsButton />);
  fireEvent.click(screen.getByRole('button', { name: 'Display on this device' }));
  expect(follow()).toBeChecked();
  fireEvent.click(follow());
  expect(follow()).not.toBeChecked();
  expect(window.localStorage.getItem('mistwarden.lightsFollowDrag')).toBe('off');
  fireEvent.click(follow());
  expect(follow()).toBeChecked();
  expect(window.localStorage.getItem('mistwarden.lightsFollowDrag')).toBe('on');
});

it('keeps the token names choice on this device, always until changed', () => {
  window.localStorage.clear();
  const heard = vi.fn();
  window.addEventListener('mistwarden:tokennames', heard);
  render(<DisplaySettingsButton />);
  fireEvent.click(screen.getByRole('button', { name: 'Display on this device' }));
  const names = screen.getByRole('radiogroup', { name: 'Token names' });
  expect(within(names).getByRole('radio', { name: 'Always' })).toBeChecked();
  fireEvent.click(within(names).getByRole('radio', { name: 'On tap' }));
  expect(within(names).getByRole('radio', { name: 'On tap' })).toBeChecked();
  expect(window.localStorage.getItem('mistwarden.tokenNames')).toBe('hover');
  expect(heard).toHaveBeenCalledTimes(1);
  window.removeEventListener('mistwarden:tokennames', heard);
});

it('closes from the card\'s X and hands focus back', () => {
  render(<DisplaySettingsButton />);
  const button = screen.getByRole('button', { name: 'Display on this device' });
  fireEvent.click(button);
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  expect(screen.queryByRole('group', { name: 'Display on this device' })).toBeNull();
  expect(button).toHaveFocus();
});

it('keeps which spell areas, names and zone dots this device draws (Show on map)', () => {
  window.localStorage.clear();
  const redraw = vi.fn();
  window.addEventListener('mistwarden:areashow', redraw);
  render(<DisplaySettingsButton />);
  fireEvent.click(screen.getByRole('button', { name: 'Display on this device' }));
  const group = screen.getByRole('group', { name: 'Show on map' });
  expect(within(group).getAllByRole('switch').map((s) => s.getAttribute('aria-label'))).toEqual(['Auras', 'Zones and spell areas', 'Area names', 'Zone dots on tokens', 'Squares that are hit']);
  // Everything is drawn at first, only the lit squares wait to be turned on.
  expect(within(group).getByRole('switch', { name: 'Squares that are hit' })).not.toBeChecked();
  expect(within(group).getByRole('switch', { name: 'Auras' })).toBeChecked();
  expect(screen.getByText('Marks every square an area hits.')).toBeInTheDocument();
  fireEvent.click(within(group).getByRole('switch', { name: 'Area names' }));
  expect(within(group).getByRole('switch', { name: 'Area names' })).not.toBeChecked();
  expect(redraw).toHaveBeenCalledTimes(1);
  window.removeEventListener('mistwarden:areashow', redraw);
  expect(areaShow()).toEqual({ auras: true, zones: true, names: false, dots: true, hits: false });
  fireEvent.click(within(group).getByRole('switch', { name: 'Squares that are hit' }));
  expect(areaShow().hits).toBe(true);
  expect(within(group).getByRole('switch', { name: 'Squares that are hit' })).toBeChecked();
  expect(areaDrawn({ followTokenId: 'tok' }, { ...areaShow(), auras: false })).toBe(false);
  expect(areaDrawn({ followTokenId: null }, { ...areaShow(), auras: false })).toBe(true);
});

describe('Color theme', () => {
  beforeEach(() => { refreshUser.mockClear(); });
  const colors = { accent: '#fff' };
  const refreshUser = vi.fn(async () => {});
  const shown = (preferences: object | null) => render(
    <AuthContext.Provider value={{ user: { id: 'me', preferences }, refreshUser } as never}><ThemeChoice /></AuthContext.Provider>,
  );
  const pick = (name: string) => {
    fireEvent.click(screen.getByRole('combobox', { name: 'Color theme' }));
    fireEvent.click(screen.getByRole('option', { name }));
  };

  it('puts a theme on at once and saves it to the account, own colors kept', async () => {
    const save = vi.spyOn(api, 'updateUserPreferences').mockResolvedValue({});
    shown({ themeId: 'custom', customThemeColors: colors, fontId: 'default' });
    expect(screen.getByRole('combobox', { name: 'Color theme' })).toHaveTextContent('Own colors');
    pick('Midnight Court');
    expect(applyUserPreferences).toHaveBeenLastCalledWith({ themeId: 'midnight-court', customThemeColors: colors, fontId: 'default' });
    expect(save).toHaveBeenCalledWith('me', { themeId: 'midnight-court' });
    await waitFor(() => expect(refreshUser).toHaveBeenCalled());
  });

  it('goes back to the stored theme where the save fails, and offers no own colors where there are none', async () => {
    vi.spyOn(api, 'updateUserPreferences').mockRejectedValue(new Error('offline'));
    shown({ themeId: 'slate-modern' });
    fireEvent.click(screen.getByRole('combobox', { name: 'Color theme' }));
    expect(screen.queryByRole('option', { name: 'Own colors' })).toBeNull();
    fireEvent.click(screen.getByRole('option', { name: 'Warm Earth' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(applyUserPreferences).toHaveBeenLastCalledWith({ themeId: 'slate-modern' });
    expect(refreshUser).toHaveBeenCalled();
    expect(screen.getByRole('combobox', { name: 'Color theme' })).toHaveTextContent('Slate Modern');
  });
});

it('says that the color theme holds on all devices', () => {
  render(
    <AuthContext.Provider value={{ user: { id: 'u', preferences: {} } } as never}>
      <ThemeChoice />
    </AuthContext.Provider>,
  );
  expect(screen.getByText('On all your devices.')).toBeInTheDocument();
});
