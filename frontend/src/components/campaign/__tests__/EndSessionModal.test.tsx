/**
 * The End session dialog asks before a session ends. Its buttons stand in the
 * Modal's footer, outside the form, so End session names the form and is the
 * only submit button: Cancel and the close button never submit.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import EndSessionModal from '../EndSessionModal';

const session = { id: 's1', sessionNumber: 4, startedAt: new Date(Date.now() - 95 * 60_000).toISOString() };

function open(over: { isSubmitting?: boolean } = {}) {
  const onConfirm = vi.fn().mockResolvedValue(undefined);
  const onClose = vi.fn();
  render(<EndSessionModal session={session} onConfirm={onConfirm} onClose={onClose} isSubmitting={over.isSubmitting ?? false} />);
  return { onConfirm, onClose };
}

describe('EndSessionModal', () => {
  it('has one submit button, End session, in the footer; every other button is type=button', () => {
    open();
    const dialog = screen.getByRole('dialog');
    const submits = [...dialog.querySelectorAll('button')].filter((b) => b.type === 'submit');
    expect(submits.map((b) => b.textContent?.trim())).toEqual(['End session']);
    expect(submits[0].getAttribute('form')).toBe(dialog.querySelector('form')?.id);
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveAttribute('type', 'button');
  });

  it('ends the session with the choices made, once, only from End session', async () => {
    const { onConfirm } = open();
    await userEvent.click(screen.getByRole('switch', { name: "Keep a copy of the map's state" }));
    fireEvent.change(screen.getByLabelText(/Recap for everyone/), { target: { value: 'The ford held.' } });
    await userEvent.click(screen.getByRole('button', { name: 'End session' }));
    await waitFor(() => expect(onConfirm).toHaveBeenCalledTimes(1));
    expect(onConfirm).toHaveBeenCalledWith(false, 'The ford held.');
  });

  it('says at the recap that everyone reads it, and asks for no plans', () => {
    open();
    expect(screen.getByText(/^Everyone in the campaign can read this/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Recap for everyone/)).toHaveAttribute('placeholder', 'What happened this session?');
  });

  it('keeps the session when Cancel is pressed', async () => {
    const { onConfirm, onClose } = open();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('names the session and how long it has run, and keeps the save switch described by its note', () => {
    open();
    expect(screen.getByText('Session 4')).toBeTruthy();
    expect(screen.getByText('1 h 35 min')).toBeTruthy();
    const save = screen.getByRole('switch', { name: "Keep a copy of the map's state" });
    expect(save.getAttribute('aria-describedby')).toBe('end-session-save-hint');
    expect(document.getElementById('end-session-save-hint')?.textContent).toMatch(/tokens of the current map/);
  });

  it('starts a reopened session with its notes, and leaves the gap out of how long it ran', () => {
    const reopened = { ...session, startedAt: new Date(Date.now() - 7 * 24 * 3_600_000).toISOString(), closedMs: 7 * 24 * 3_600_000 - 95 * 60_000, notes: 'The bridge fell.' };
    render(<EndSessionModal session={reopened} onConfirm={vi.fn()} onClose={vi.fn()} isSubmitting={false} />);
    expect(screen.getByLabelText(/Recap for everyone/)).toHaveValue('The bridge fell.');
    expect(screen.getByText('1 h 35 min')).toBeTruthy();
  });
});
