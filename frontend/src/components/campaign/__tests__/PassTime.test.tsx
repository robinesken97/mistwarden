// Added for Mistwarden on 2026-12-12.
/** The GM's Pass time control: five buttons in two rows that each fill the width, every one sending its own `time.pass`. */
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import PassTime from '../PassTime';

const emitTimePass = vi.fn((_request: unknown): Promise<{ ok: boolean }> => Promise.resolve({ ok: true }));
vi.mock('@/contexts/WebSocketContext', () => ({ useWebSocket: () => ({ socket: { emitTimePass } }) }));

describe('PassTime', () => {
  it.each([
    ['1 minute', { minutes: 1 }],
    ['10 minutes', { minutes: 10 }],
    ['1 hour', { minutes: 60 }],
    ['Short rest', { rest: 'short' }],
    ['Long rest', { rest: 'long' }],
  ])('%s sends %o', async (label, request) => {
    emitTimePass.mockClear();
    const { container } = render(<PassTime />);
    await userEvent.click(screen.getByRole('button', { name: label }));
    expect(emitTimePass).toHaveBeenCalledWith(request);
    await waitFor(() => expect(container.querySelector('[data-pass-time-said]')!.textContent).not.toBe(''));
  });

  it('a double click lets the time pass once while the first is unanswered (logic audit 2026-12-14)', async () => {
    emitTimePass.mockClear();
    let answer: (value: { ok: boolean }) => void = () => undefined;
    emitTimePass.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
    render(<PassTime />);
    const button = screen.getByRole('button', { name: 'Long rest' });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(emitTimePass).toHaveBeenCalledTimes(1);
    answer({ ok: true });
    await waitFor(() => expect(button).not.toBeDisabled());
  });

  it('fills the width in each row, with 44 px buttons and no wrapping text', () => {
    render(<PassTime />);
    const buttons = screen.getAllByRole('button');
    expect(buttons.map((b) => b.className.match(/col-span-\d/)?.[0])).toEqual(['col-span-2', 'col-span-2', 'col-span-2', 'col-span-3', 'col-span-3']);
    for (const b of buttons) expect(b.className).toContain('h-11');
    expect(buttons[0].parentElement!.className).toContain('grid-cols-6');
  });

  // "10 minutes" broke onto two lines in a third of a 296 px row: the short words are what is shown, the long ones what the buttons are called.
  it('shows short words that stay on one line, and keeps the long names', () => {
    render(<PassTime />);
    const shown = screen.getAllByRole('button').map((b) => b.textContent);
    expect(shown).toEqual(['1 min', '10 min', '1 hour', 'Short rest', 'Long rest']);
    for (const b of screen.getAllByRole('button')) expect(b.className).toContain('whitespace-nowrap');
    expect(screen.getByRole('button', { name: '10 minutes' })).toHaveTextContent('10 min');
  });

  it('says nothing in its text with a semicolon or an ellipsis', () => {
    const { container } = render(<PassTime />);
    expect(container.textContent).not.toMatch(/[;…]|\.\.\./);
  });

  // The rest variant (Rules tab) sets how long a rest takes; the server passes that much time.
  it.each([
    [undefined, 'A short rest takes 1 hour, a long rest 8 hours'],
    [{ restVariant: 'gritty' }, 'A short rest takes 8 hours, a long rest 7 days'],
    [{ restVariant: 'epic' }, 'A short rest takes 5 minutes, a long rest 1 hour'],
  ])('says how long a rest takes under %o', (stored, said) => {
    const { container } = render(<PassTime rules={stored} />);
    expect(container.textContent).toContain(said);
  });
});
