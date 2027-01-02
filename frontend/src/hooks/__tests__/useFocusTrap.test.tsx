/**
 * The dialog focus trap, alone and with one dialog open over another.
 */
import { afterEach, describe, it, expect, vi } from 'vitest';
import { useState } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { isAnyTrapOpen, useFocusTrap } from '../useFocusTrap';

function nextFrame(): Promise<void> {
  return act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
}

function Dialog({ name, onClose, children }: { name: string; onClose?: () => void; children?: React.ReactNode }) {
  const ref = useFocusTrap(true, onClose);
  return (
    <div ref={ref} role="dialog" aria-label={name}>
      <button type="button">Close {name}</button>
      {children}
    </div>
  );
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('one dialog over another', () => {
  function Stacked({ onBaseClose, onTopClose }: { onBaseClose: () => void; onTopClose: () => void }) {
    return (
      <>
        <Dialog name="Base" onClose={onBaseClose}>
          <input aria-label="Base field" />
        </Dialog>
        <Dialog name="Top" onClose={onTopClose}>
          <input aria-label="Top field" />
          <button type="button">Confirm</button>
        </Dialog>
      </>
    );
  }

  it('closes only the top dialog on Escape', async () => {
    const onBaseClose = vi.fn();
    const onTopClose = vi.fn();
    render(<Stacked onBaseClose={onBaseClose} onTopClose={onTopClose} />);
    await nextFrame();

    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });

    expect(onTopClose).toHaveBeenCalledTimes(1);
    expect(onBaseClose).not.toHaveBeenCalled();
  });

  it('lets Tab reach the top dialog\'s middle controls', async () => {
    render(<Stacked onBaseClose={vi.fn()} onTopClose={vi.fn()} />);
    await nextFrame();
    const field = screen.getByLabelText('Top field');
    field.focus();

    const tab = fireEvent.keyDown(field, { key: 'Tab' });

    // Not cancelled: the browser moves focus to the next control itself.
    expect(tab).toBe(true);
    expect(document.activeElement).toBe(field);
  });

  it('hands Escape back to the lower dialog once the top one closes', async () => {
    const onBaseClose = vi.fn();
    function Harness() {
      const [top, setTop] = useState(true);
      return (
        <>
          <Dialog name="Base" onClose={onBaseClose} />
          {top && <Dialog name="Top" onClose={() => setTop(false)} />}
        </>
      );
    }
    render(<Harness />);
    await nextFrame();

    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Top' })).toBeNull();
    expect(onBaseClose).not.toHaveBeenCalled();

    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(onBaseClose).toHaveBeenCalledTimes(1);
  });
});

describe('the first focus', () => {
  it('leaves a field alone that was entered before the frame came', async () => {
    render(<Dialog name="Base"><input aria-label="Base field" /></Dialog>);
    screen.getByLabelText('Base field').focus();
    await nextFrame();
    expect(screen.getByLabelText('Base field')).toHaveFocus();
  });

  it('goes to the first control otherwise', async () => {
    render(<Dialog name="Base"><input aria-label="Base field" /></Dialog>);
    await nextFrame();
    expect(screen.getByRole('button', { name: 'Close Base' })).toHaveFocus();
  });
});

describe('Escape', () => {
  it('goes no further than the dialog it closes', async () => {
    const onWindowKey = vi.fn();
    window.addEventListener('keydown', onWindowKey);
    try {
      render(<Dialog name="Only" onClose={vi.fn()} />);
      await nextFrame();
      fireEvent.keyDown(document.body, { key: 'Escape' });
      expect(onWindowKey).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener('keydown', onWindowKey);
    }
  });
});

describe('where focus goes', () => {
  function Opener() {
    const [open, setOpen] = useState(false);
    return (
      <>
        <button type="button" onClick={() => setOpen(true)}>Create User</button>
        {open && (
          <Dialog name="Create User" onClose={() => setOpen(false)}>
            <input aria-label="Email" data-autofocus />
          </Dialog>
        )}
      </>
    );
  }

  it('starts on the field marked data-autofocus, and returns to the opener on close', async () => {
    render(<Opener />);
    const opener = screen.getByRole('button', { name: 'Create User' });
    opener.focus();
    fireEvent.click(opener);
    await nextFrame();

    expect(document.activeElement).toBe(screen.getByLabelText('Email'));

    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    expect(document.activeElement).toBe(opener);
  });

  it('starts on the first control when nothing is marked', async () => {
    render(<Dialog name="Plain"><input aria-label="Name" /></Dialog>);
    await nextFrame();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Close Plain' }));
  });
});

// The map's keys stand aside while a dialog is open, which the map asks here.
describe('whether any dialog is open', () => {
  function Toggle({ open }: { open: boolean }) {
    const ref = useFocusTrap(open);
    return <div ref={ref}>{open ? <button type="button">Inside</button> : null}</div>;
  }

  it('is no while none is, yes while one is, and no again once it closes', () => {
    expect(isAnyTrapOpen()).toBe(false);
    const { rerender, unmount } = render(<Toggle open />);
    expect(isAnyTrapOpen()).toBe(true);

    rerender(<Toggle open={false} />);
    expect(isAnyTrapOpen()).toBe(false);
    unmount();
  });

  it('stays yes while the lower of two is still open', () => {
    const { rerender, unmount } = render(<><Toggle open /><Toggle open /></>);
    rerender(<><Toggle open /><Toggle open={false} /></>);

    expect(isAnyTrapOpen()).toBe(true);
    // What the styles go by (utils/pageMarks.ts windowOpen).
    expect(document.body.hasAttribute('data-window-open')).toBe(true);
    unmount();
    expect(isAnyTrapOpen()).toBe(false);
    expect(document.body.hasAttribute('data-window-open')).toBe(false);
  });
});

// Mistwarden, 2026-11-28: the guided tour's card (TableTour.tsx) floats over a dialog.
describe('the guided tour over a dialog', () => {
  it('leaves Tab to the tour card while the focus is in it', async () => {
    render(
      <>
        <Dialog name="Under" />
        <div data-tour-card="">
          <button type="button">Next</button>
        </div>
      </>
    );
    await nextFrame();
    const next = screen.getByRole('button', { name: 'Next' });
    next.focus();
    const tab = fireEvent.keyDown(next, { key: 'Tab' });
    expect(tab).toBe(true);
    expect(next).toHaveFocus();
  });
});

describe('the focus ring on opening', () => {
  async function openedAfter(act: () => void) {
    const focus = vi.spyOn(HTMLElement.prototype, 'focus');
    act();
    render(<Dialog name="Ring" />);
    await nextFrame();
    return focus.mock.calls[focus.mock.calls.length - 1]?.[0];
  }

  it('is held back when the dialog was opened with a pointer', async () => {
    expect(await openedAfter(() => fireEvent.pointerDown(document.body))).toEqual({ focusVisible: false });
  });

  it('is left to the browser when it was opened with the keyboard', async () => {
    fireEvent.pointerDown(document.body);
    expect(await openedAfter(() => fireEvent.keyDown(document.body, { key: 'Enter' }))).toBeUndefined();
  });
});
