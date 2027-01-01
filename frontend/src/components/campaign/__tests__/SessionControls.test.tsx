/**
 * The GM's session buttons follow the session that is open, and the timer
 * counts from when it started.
 *
 * They followed the campaign's status alone, so a campaign an older version
 * left marked PAUSED or ACTIVE with its session already ended offered only
 * Resume or Pause, which had no session to act on. And Resume restarted the
 * GM's timer from the moment of resuming while everyone else, and the GM
 * after a reload, counted from the session's start.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { CampaignStatus, type OpenSession } from '@/types';

const startSession = vi.fn();
const resumeSession = vi.fn();
const endSession = vi.fn();
const setActiveSession = vi.fn();
const updateCampaignStatus = vi.fn();
const listSessions = vi.fn();
const reopenSession = vi.fn();
const updateCampaign = vi.fn();
const refreshCampaign = vi.fn();
let context: { status: CampaignStatus; activeSession: OpenSession | null };

vi.mock('@/contexts/CampaignContext', () => ({
  useCampaign: () => ({
    campaign: { id: 'campaign-1', status: context.status },
    userRole: 'GM',
    activeSession: context.activeSession,
    setActiveSession,
    updateCampaignStatus,
    refreshCampaign,
  }),
}));
vi.mock('@/services/api', () => {
  const client = { startSession: (...args: unknown[]) => startSession(...args), resumeSession: (...args: unknown[]) => resumeSession(...args), endSession: (...args: unknown[]) => endSession(...args), listSessions: (...args: unknown[]) => listSessions(...args), reopenSession: (...args: unknown[]) => reopenSession(...args), updateCampaign: (...args: unknown[]) => updateCampaign(...args) };
  return { api: client, default: client };
});

import SessionControls from '../SessionControls';
import { useGameStore } from '@/stores/gameStore';

const open = { id: 'session-3', sessionNumber: 3, startedAt: '2026-10-18T18:00:00.000Z' };
const button = (name: string) => screen.queryByRole('button', { name });

beforeEach(() => {
  startSession.mockReset();
  resumeSession.mockReset();
  endSession.mockReset();
  setActiveSession.mockReset();
  updateCampaignStatus.mockReset();
  listSessions.mockReset().mockResolvedValue({ sessions: [] });
  reopenSession.mockReset();
  updateCampaign.mockReset().mockResolvedValue({});
  refreshCampaign.mockReset();
});

describe('SessionControls', () => {
  it.each([CampaignStatus.PAUSED, CampaignStatus.ACTIVE])('offers Start when the campaign says %s but no session is open', (status) => {
    context = { status, activeSession: null };
    render(<SessionControls />);
    expect(button('Start session')).not.toBeNull();
    expect(button('Resume')).toBeNull();
    expect(button('Pause')).toBeNull();
    expect(button('End session')).toBeNull();
  });

  it('offers Resume and End for a paused session', () => {
    context = { status: CampaignStatus.PAUSED, activeSession: open };
    render(<SessionControls />);
    expect(button('Resume')).not.toBeNull();
    expect(button('End session')).not.toBeNull();
    expect(button('Start session')).toBeNull();
    expect(button('Pause')).toBeNull();
  });

  it('offers Pause and End for an open session the campaign does not call paused', () => {
    context = { status: CampaignStatus.INACTIVE, activeSession: open };
    render(<SessionControls />);
    expect(button('Pause')).not.toBeNull();
    expect(button('End session')).not.toBeNull();
    expect(button('Start session')).toBeNull();
  });

  it('keeps the session start time on resume', async () => {
    context = { status: CampaignStatus.PAUSED, activeSession: open };
    resumeSession.mockResolvedValue({ message: 'ok', session: open });
    render(<SessionControls />);

    fireEvent.click(button('Resume')!);

    await waitFor(() => expect(setActiveSession).toHaveBeenCalledWith(open));
    expect(updateCampaignStatus).toHaveBeenCalledWith(CampaignStatus.ACTIVE);
  });

  it('says what a pause does, and only while paused', () => {
    context = { status: CampaignStatus.PAUSED, activeSession: open };
    render(<SessionControls />);
    expect(screen.getByText('Session 3')).toBeInTheDocument();
    expect(screen.getByText('Paused')).toBeInTheDocument();
    expect(screen.getByText(/Players can’t move tokens/)).toBeInTheDocument();
  });

  it('shows a refused request in the panel', async () => {
    context = { status: CampaignStatus.PAUSED, activeSession: open };
    resumeSession.mockRejectedValue(new Error('no'));
    render(<SessionControls />);
    fireEvent.click(button('Resume')!);
    expect(await screen.findByRole('alert')).toHaveTextContent(/no|Failed to resume session/);
  });

  it.each([
    ['the server refuses', { response: { data: { message: 'The session is already over.' } } }, 'The session is already over.'],
    ['the network fails', new Error('Network Error'), 'Failed to end session.'],
  ])('shows the failure in the End dialog when %s, keeps the note and lets it be pressed again', async (_how, failure, said) => {
    context = { status: CampaignStatus.ACTIVE, activeSession: open };
    endSession.mockRejectedValueOnce(failure).mockResolvedValueOnce({});
    render(<SessionControls />);
    fireEvent.click(button('End session')!);
    const dialog = screen.getByRole('dialog');
    const end = () => within(dialog).getByRole('button', { name: 'End session' });
    fireEvent.change(within(dialog).getByLabelText(/Recap for everyone/), { target: { value: 'The ford held.' } });
    fireEvent.click(end());
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(said);
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(within(dialog).getByLabelText(/Recap for everyone/)).toHaveValue('The ford held.');
    expect(end()).toBeEnabled();
    fireEvent.click(end());
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(endSession).toHaveBeenLastCalledWith('campaign-1', 'session-3', true, 'The ford held.');
    expect(screen.queryByText(said)).toBeNull();
  });

  it('shows a refused Start after the session ended elsewhere with the End dialog open', async () => {
    context = { status: CampaignStatus.ACTIVE, activeSession: open };
    const { rerender } = render(<SessionControls />);
    fireEvent.click(button('End session')!);
    context = { status: CampaignStatus.INACTIVE, activeSession: null };
    rerender(<SessionControls />);
    startSession.mockRejectedValue(new Error('no'));
    fireEvent.click(button('Start session')!);
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });
});

describe('reopening and the forgotten session', () => {
  const ended = { ...open, endedAt: '2026-10-18T22:00:00.000Z', notes: null };

  it('offers the last ended session beside Start and reopens it', async () => {
    context = { status: CampaignStatus.INACTIVE, activeSession: null };
    listSessions.mockResolvedValue({ sessions: [ended] });
    reopenSession.mockResolvedValue({ session: open });
    render(<SessionControls />);

    fireEvent.click(await screen.findByRole('button', { name: 'Reopen session 3' }));

    await waitFor(() => expect(reopenSession).toHaveBeenCalledWith('campaign-1', 'session-3'));
    await waitFor(() => expect(setActiveSession).toHaveBeenCalledWith(open));
    expect(updateCampaignStatus).toHaveBeenCalledWith(CampaignStatus.ACTIVE);
  });

  it('offers none while a session is open', () => {
    context = { status: CampaignStatus.ACTIVE, activeSession: open };
    render(<SessionControls />);
    expect(listSessions).not.toHaveBeenCalled();
  });

  it('leads to the past sessions, which are read in Notes', async () => {
    context = { status: CampaignStatus.INACTIVE, activeSession: null };
    render(<SessionControls />);
    fireEvent.click(screen.getByRole('button', { name: 'Past sessions' }));
    expect(useGameStore.getState()).toMatchObject({ sessionTab: 'notes', notesTab: 'sessions' });
    await waitFor(() => expect(listSessions).toHaveBeenCalled());
  });

  it('saves the hours after which a forgotten session ends', async () => {
    context = { status: CampaignStatus.INACTIVE, activeSession: null };
    render(<SessionControls />);

    fireEvent.change(document.querySelector('select')!, { target: { value: '48' } });

    await waitFor(() => expect(updateCampaign).toHaveBeenCalledWith('campaign-1', { endSessionAfterHours: 48 }));
    await waitFor(() => expect(refreshCampaign).toHaveBeenCalled());
  });

  it('leaves the time a reopened session was closed out of its timer', () => {
    const week = 7 * 24 * 3_600_000;
    context = { status: CampaignStatus.ACTIVE, activeSession: { ...open, startedAt: new Date(Date.now() - week).toISOString(), closedMs: week - 95 * 60_000 } };
    render(<SessionControls />);
    expect(screen.getByText('1:35:00')).toBeInTheDocument();
  });

  it('sends an emptied recap as empty, so that it is cleared', async () => {
    context = { status: CampaignStatus.ACTIVE, activeSession: { ...open, notes: 'The ford held.' } };
    endSession.mockResolvedValue({});
    render(<SessionControls />);
    fireEvent.click(button('End session')!);
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/Recap for everyone/), { target: { value: '' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'End session' }));
    await waitFor(() => expect(endSession).toHaveBeenCalledWith('campaign-1', 'session-3', true, ''));
  });
});
