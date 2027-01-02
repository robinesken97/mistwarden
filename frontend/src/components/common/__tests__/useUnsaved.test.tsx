/**
 * One answer for every window that holds typed text (useUnsaved): its own ways out, the browser's Back and a reload ask
 * before the text is lost, and a window with nothing typed just closes.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { useUnsaved } from '../useUnsaved';
import { leavePageWith } from '@/services/pageLeave';

const onHeldEntry = () => (window.history.state as Record<string, unknown> | null)?.mistwardenSheet === true;
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 40)));
async function pressBack() {
  act(() => { window.history.back(); });
  await settle();
}

const closed = vi.fn();
function Typing({ busy }: { busy?: boolean }) {
  const [text, setText] = useState('');
  const unsaved = useUnsaved(text !== '', closed, { busy });
  return (
    <div>
      <input aria-label="Text" value={text} onChange={(e) => setText(e.target.value)} />
      <button type="button" onClick={unsaved.close}>Close</button>
      <button type="button" onClick={() => setText('')}>Save</button>
      {unsaved.dialog}
    </div>
  );
}
/** The window goes when it is closed, as every dialog does. */
function Page({ busy }: { busy?: boolean }) {
  const [open, setOpen] = useState(true);
  closed.mockImplementation(() => setOpen(false));
  return open ? <Typing busy={busy} /> : null;
}

const type = () => userEvent.type(screen.getByLabelText('Text'), 'Marsh');
const press = (name: string) => userEvent.click(screen.getByRole('button', { name }));
const question = () => screen.queryByText('Discard changes?');

beforeEach(() => {
  closed.mockReset();
  window.history.pushState({}, '', '/dashboard');
  window.history.pushState({}, '', '/campaigns/c1');
});
afterEach(async () => {
  cleanup();
  await waitFor(() => expect(onHeldEntry()).toBe(false));
});

describe('useUnsaved', () => {
  it('closes at once with nothing typed, and holds neither Back nor a reload', async () => {
    render(<Page />);
    expect(window.dispatchEvent(new Event('beforeunload', { cancelable: true }))).toBe(true);
    expect(onHeldEntry()).toBe(false);
    await press('Close');
    expect(closed).toHaveBeenCalledTimes(1);
  });

  it('asks before its own close drops the text', async () => {
    render(<Page />);
    await type();
    await press('Close');
    expect(closed).not.toHaveBeenCalled();
    await press('Keep editing');
    expect(screen.getByLabelText('Text')).toHaveValue('Marsh');
    await press('Close');
    await press('Discard');
    expect(closed).toHaveBeenCalledTimes(1);
  });

  it('asks on the browser\'s Back: a no keeps the text and the page, a yes leaves', async () => {
    render(<Page />);
    await type();
    await pressBack();
    expect(question()).not.toBeNull();
    await press('Keep editing');
    await settle();
    expect(screen.getByLabelText('Text')).toHaveValue('Marsh');
    expect(window.location.pathname).toBe('/campaigns/c1');
    await pressBack();
    await press('Discard');
    await settle();
    expect(closed).toHaveBeenCalledTimes(1);
    expect(window.location.pathname).toBe('/dashboard');
  });

  it('asks on the page\'s own way out', async () => {
    render(<Page />);
    await type();
    // As the router does it, in the place of the held entry.
    const go = vi.fn(() => window.history.replaceState({}, '', '/dashboard'));
    act(() => leavePageWith(go));
    expect(go).not.toHaveBeenCalled();
    await press('Discard');
    await settle();
    expect(go).toHaveBeenCalledTimes(1);
  });

  it('holds a reload while there is text, and no longer once it is saved', async () => {
    render(<Page />);
    await type();
    expect(window.dispatchEvent(new Event('beforeunload', { cancelable: true }))).toBe(false);
    await press('Save');
    expect(window.dispatchEvent(new Event('beforeunload', { cancelable: true }))).toBe(true);
  });

  it('waits while a save runs', async () => {
    render(<Page busy />);
    await type();
    await press('Close');
    await pressBack();
    expect(question()).toBeNull();
    expect(closed).not.toHaveBeenCalled();
    expect(window.location.pathname).toBe('/campaigns/c1');
  });

  it('reads the question out, and Keep editing goes back to the field', async () => {
    render(<Page />);
    await type();
    await press('Close');
    expect(screen.getByRole('dialog', { name: 'Discard changes?' })).toHaveAccessibleDescription('Your changes will be lost.');
    await press('Keep editing');
    expect(screen.getByLabelText('Text')).toHaveFocus();
  });

  it('has its question drawn by every window that uses it', () => {
    const sources = import.meta.glob<string>(['/src/**/*.tsx', '!/src/**/__tests__/**'], { query: '?raw', import: 'default', eager: true });
    const count = (text: string, pattern: RegExp) => text.match(pattern)?.length ?? 0;
    const users = Object.entries(sources).filter(([path, text]) => !path.endsWith('/useUnsaved.tsx') && /= useUnsaved\(/.test(text));
    expect(users.length).toBeGreaterThan(20);
    expect(users.filter(([, text]) => count(text, /\{(unsaved\.)?dialog\}/g) < count(text, /= useUnsaved\(/g)).map(([path]) => path)).toEqual([]);
  });
});
