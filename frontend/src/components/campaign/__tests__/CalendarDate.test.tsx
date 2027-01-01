// Added for Mistwarden on 2027-01-01.
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import CalendarDate from '../CalendarDate';

const save = vi.fn().mockResolvedValue(true);
let calendar: { day: number; minute: number } | null = null;
vi.mock('@/contexts/CampaignContext', () => ({ useCampaign: () => ({ campaign: { id: 'c', calendar } }) }));
vi.mock('../useCampaignSave', () => ({ useCampaignSave: () => ({ shown: {}, save }) }));

describe('the in-game date', () => {
  beforeEach(() => { save.mockClear(); calendar = null; });

  it('starts a calendar at the date typed', () => {
    render(<CalendarDate />);
    fireEvent.click(screen.getByRole('button', { name: 'Keep a calendar' }));
    fireEvent.change(screen.getByLabelText('Year'), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Set date' }));
    expect(save).toHaveBeenCalledWith({ calendar: { day: 365, minute: 480 } }, 'Could not change the date.');
  });

  it('says the date, the season and the moon, and stops the calendar', () => {
    calendar = { day: 0, minute: 0 };
    render(<CalendarDate />);
    expect(screen.getByText('1 January 1, 00:00')).toBeInTheDocument();
    expect(screen.getByText('Winter, new moon')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Stop the calendar' }));
    expect(save).toHaveBeenCalledWith({ calendar: null }, 'Could not change the date.');
  });
});
