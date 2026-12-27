/** The DM switches the time of day from the top bar; the period in force is the server's alone. */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import type { Campaign } from '@/types';

const emitVibeUpdate = vi.fn();
vi.mock('@/contexts/WebSocketContext', () => ({ useWebSocket: () => ({ socket: { emitVibeUpdate } }) }));
vi.mock('../ConfigureVibeModal', () => ({ default: () => <div role="dialog">Period editor</div> }));

import TimeOfDayMenu from '../TimeOfDayMenu';

const period = (name: string) => ({ name, hue: '#FF9966', filter: 'none' });
const campaign = (over: Partial<Campaign['vibeSettings']> = {}, currentVibe: string | null = 'day') =>
  ({ currentVibe, vibeSettings: { periods: [period('day'), period('night')], ...over } }) as unknown as Campaign;
const open = () => fireEvent.click(screen.getByRole('combobox'));
const pick = (name: string) => fireEvent.click(screen.getByRole('option', { name }));

beforeEach(() => vi.clearAllMocks());

describe('TimeOfDayMenu', () => {
  it('switches to the picked period, and shows the old one until the server says otherwise', () => {
    render(<TimeOfDayMenu campaign={campaign()} />);
    open();
    expect(screen.getByRole('option', { name: 'Day' })).toHaveAttribute('aria-selected', 'true');
    pick('Night');
    expect(emitVibeUpdate).toHaveBeenCalledWith({ period: 'night' });
    expect(screen.getByRole('combobox', { name: 'Time of day: Day' })).toHaveTextContent('Day');
  });

  it('keeps the focus after a pick, and sends no second one while the first is under way', () => {
    render(<TimeOfDayMenu campaign={campaign()} />);
    screen.getByRole('combobox').focus();
    open();
    pick('Night');
    expect(screen.getByRole('combobox')).toHaveFocus();
    expect(screen.getByRole('combobox')).toHaveAttribute('aria-disabled', 'true');
    open();
    pick('Night');
    expect(emitVibeUpdate).toHaveBeenCalledTimes(1);
  });

  it('skips periods stored as plain strings', () => {
    render(<TimeOfDayMenu campaign={campaign({ periods: ['dawn', 'day'] as never })} />);
    open();
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Edit times of day']);
  });

  it('opens the editor from the last row, sending nothing', () => {
    render(<TimeOfDayMenu campaign={campaign()} />);
    open();
    pick('Edit times of day');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(emitVibeUpdate).not.toHaveBeenCalled();
  });

  it('offers the editor alone while the tracker is off', () => {
    render(<TimeOfDayMenu campaign={campaign({ enabled: false }, null)} />);
    expect(screen.getByRole('combobox', { name: 'Time of day' })).toBeInTheDocument();
    open();
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Edit times of day']);
  });
});
