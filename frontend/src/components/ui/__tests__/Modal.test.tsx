/**
 * A click beside a window never closes it: typed input in a form survives a
 * stray click. Escape and the X close it, unless closing is disabled.
 */

import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import Modal, { OVER_FOOTER } from '../Modal';
import { Sparkles } from 'lucide-react';

function renderModal(onClose = vi.fn(), closeDisabled = false) {
  render(
    <Modal open onClose={onClose} title="Invite Player" closeDisabled={closeDisabled}>
      <input aria-label="Name" />
    </Modal>
  );
  return onClose;
}

describe('Modal', () => {
  it('stays open on a click beside the window', () => {
    const onClose = renderModal();
    const dialog = screen.getByRole('dialog', { name: 'Invite Player' });
    const beside = dialog.parentElement as HTMLElement;
    const backdrop = beside.previousElementSibling as HTMLElement;

    fireEvent.click(beside);
    fireEvent.click(backdrop);

    expect(onClose).not.toHaveBeenCalled();
  });

  it('closes on Escape and on the X', () => {
    const onClose = renderModal();
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: 'Close dialog' }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('does not close while closing is disabled', () => {
    const onClose = renderModal(vi.fn(), true);
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: 'Close dialog' }));
    expect(onClose).not.toHaveBeenCalled();
  });
});

/**
 * A window fits a phone. Its 16 px margin and 24 px of padding left a 360 px
 * phone about 280 px for what it holds; below `sm` they are 8 and 16 px, and
 * from `sm` up as before. Its height follows what the browser shows (`dvh`),
 * so a phone's toolbar never covers its foot, and its buttons go onto a
 * second line where they do not fit on one. On a touch screen its X is
 * 44 px. jsdom evaluates no media query, so the classes are what is checked.
 */
describe('Modal on a phone', () => {
  const classes = (element: Element | null) => (element?.getAttribute('class') ?? '').split(/\s+/).filter(Boolean);

  function show(props: Partial<Parameters<typeof Modal>[0]> = {}) {
    render(
      <Modal open onClose={vi.fn()} title="Invite Player" footer={<button type="button">Send</button>} {...props}>
        <input aria-label="Name" />
      </Modal>
    );
    const dialog = screen.getByRole('dialog', { name: 'Invite Player' });
    return { dialog, margin: dialog.parentElement, footer: screen.getByRole('button', { name: 'Send' }).parentElement };
  }

  it('keeps 8 px from the screen edge on a phone and 16 px from sm up', () => {
    const { margin } = show();
    expect(classes(margin)).toEqual(expect.arrayContaining(['p-u8', 'sm:p-u16']));
    expect(classes(margin)).not.toContain('p-u16');
  });

  it('pads 16 px at every width and draws a line under the head, 16 px below its ink and over the content', () => {
    const { dialog } = show();
    expect(classes(dialog)).toContain('p-u16');
    expect(classes(dialog).filter((c) => /(^|:)p-u24$/.test(c))).toEqual([]);
    const head = dialog.querySelector('[data-modal-head-box]') as HTMLElement;
    expect(classes(head)).toEqual(expect.arrayContaining(['-mx-u16', 'px-u16', 'pb-u16', 'mb-u16', 'border-b', 'border-hairline']));
  });

  it('takes its height from what the browser shows', () => {
    const { dialog } = show();
    expect(classes(dialog)).toContain('max-h-[90dvh]');
    expect(classes(dialog).filter((c) => /vh\]$/.test(c) && !c.includes('dvh'))).toEqual([]);
  });

  it('takes its height from what the browser shows when pinned to the screen', () => {
    const { dialog } = show({ fitViewport: true });
    expect(classes(dialog)).toContain('h-[90dvh]');
    expect(classes(dialog).filter((c) => /vh\]$/.test(c) && !c.includes('dvh'))).toEqual([]);
  });

  it('shares its row between the buttons on a phone, and from sm up keeps their own width at the right', () => {
    const { footer } = show({ size: 'lg' });
    expect(classes(footer)).toEqual(expect.arrayContaining([
      'flex', 'flex-wrap', '*:whitespace-nowrap', '*:grow', '*:basis-[calc(50%-0.25rem)]', 'has-[>:nth-child(3)]:flex-col',
      'sm:not-in-data-[narrow]:justify-end', 'sm:not-in-data-[narrow]:*:grow-0', 'sm:not-in-data-[narrow]:*:basis-auto', 'sm:not-in-data-[narrow]:*:min-w-24',
      'sm:not-in-data-[narrow]:has-[>:nth-child(3)]:flex-row',
    ]));
  });

  it('has as much air over the footer buttons as the card has under them: 16 px (a panel of its own pads 16 on every side)', () => {
    const { dialog, footer } = show();
    // One variable on the panel: the footer's padding and OVER_FOOTER's margin both read it, so they cannot drift apart.
    expect(classes(footer)).toContain('pt-(--foot-air)');
    expect(classes(dialog)).toContain('[--foot-air:var(--spacing-u16)]');
    // The card's bottom padding is the same.
    expect(classes(dialog)).toContain('p-u16');
    expect(OVER_FOOTER).toContain('var(--foot-air)');
    cleanup();
    const custom = show({ panelClassName: 'p-u16 border-ink/10 bg-surface' });
    expect(classes(custom.footer)).toContain('pt-(--foot-air)');
    expect(classes(custom.dialog)).toContain('[--foot-air:var(--spacing-u16)]');
  });

  it('marks the narrow sizes (sm, md), whose footer buttons fill the row at every screen size, and no wide one', () => {
    const marked = (props: Partial<Parameters<typeof Modal>[0]>) => {
      const { unmount } = render(<Modal open onClose={vi.fn()} title="Sized" {...props}><p>Body</p></Modal>);
      const has = screen.getByRole('dialog', { name: 'Sized' }).hasAttribute('data-narrow');
      unmount();
      return has;
    };
    expect(marked({})).toBe(true);
    expect(marked({ size: 'sm' })).toBe(true);
    expect(marked({ size: 'md' })).toBe(true);
    expect(marked({ size: 'lg' })).toBe(false);
    expect(marked({ size: 'xl' })).toBe(false);
    // A panel that sets its own width is judged by that width, which the Modal cannot read: it keeps the wide rule.
    expect(marked({ panelClassName: 'max-w-6xl p-u16' })).toBe(false);
  });

  it('gives its X the ghost icon button look (rules §3): no fill at rest, a 44 px box moved to the edge, the ring for the keyboard only', () => {
    show();
    const close = screen.getByRole('button', { name: 'Close dialog' });
    const c = classes(close);
    // The box is the hit area at every pointer, so no separate touch area. The fill (hover, press) and the ring belong to the icon, a 32 px square
    // centred on the glyph (Robin 19.12.), not to the box, which reaches the card's edge on a phone.
    expect(c).toEqual(expect.arrayContaining([
      'size-11', 'left-4', 'pr-2', '[&>svg]:box-content', '[&>svg]:size-5', '[&>svg]:p-[0.375rem]', '[&>svg]:mr-0.5', 'hover:[&>svg]:bg-fill', 'active:[&>svg]:bg-fill-on', 'focus-visible:[&>svg]:outline-2',
    ]));
    expect(c).not.toContain('bg-fill');
    expect(c).not.toContain('hover:bg-fill');
    expect(c).not.toContain('focus-visible:outline-2');
    expect(c).not.toContain('touch-hit');
    expect(c.some((k) => k.startsWith('border') || k.startsWith('focus:'))).toBe(false);
  });
});

describe('Modal title icon', () => {
  it('draws it inside the heading, hidden, so the title alone names the dialog', () => {
    render(
      <Modal open onClose={vi.fn()} title="Remove token" titleIcon={<svg data-testid="mark" />}>
        <p>Remove it?</p>
      </Modal>
    );
    const heading = screen.getByRole('heading', { name: 'Remove token' });
    expect(heading).toContainElement(screen.getByTestId('mark'));
    expect(screen.getByTestId('mark').parentElement).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByRole('dialog', { name: 'Remove token' })).toBeInTheDocument();
  });

  it('puts pills beside a centred title in one row, still named by the title, and closes on the X', () => {
    const onClose = vi.fn();
    render(
      <Modal open onClose={onClose} title="Level up" titleAside={<span>Level 5 → 6</span>} phoneSheet fitViewport>
        <p>Body</p>
      </Modal>
    );
    const dialog = screen.getByRole('dialog', { name: 'Level up' });
    const heading = screen.getByRole('heading', { name: 'Level up' });
    expect(heading.nextElementSibling).toHaveTextContent('Level 5 → 6');
    expect(heading.parentElement).toHaveClass('inline-flex');
    expect(dialog).toHaveClass('max-sm:rounded-b-none');
    fireEvent.click(screen.getByRole('button', { name: 'Close dialog' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  // A title that wraps (360 px): the tile and the X stand on the middle of both lines, level with the title's middle.
  it("centres the title's tile on a head of one title, and keeps it on the first line over a subtitle", () => {
    const head = (name: string) => screen.getByRole('heading', { name }).closest('[data-modal-head]')!;
    const { unmount } = render(
      <Modal open onClose={vi.fn()} title="A long title that wraps" icon={Sparkles}>
        <p>Body</p>
      </Modal>
    );
    expect(head('A long title that wraps')).toHaveClass('items-center');
    unmount();
    render(
      <Modal open onClose={vi.fn()} title="Give inspiration" subtitle="2 of 3 uses left" icon={Sparkles}>
        <p>Body</p>
      </Modal>
    );
    expect(head('Give inspiration')).toHaveClass('items-start');
  });

  // The title stands between the left padding edge and the X, not on the dialog's middle: the head's first child is the title's own column, with no spacer the X's width before it.
  it('centres the title and its pills between the left edge and the X, with no spacer before them', () => {
    render(
      <Modal open onClose={vi.fn()} title="Party overview" titleBelow={<span>3 PCs</span>}>
        <p>Body</p>
      </Modal>
    );
    const column = screen.getByRole('heading', { name: 'Party overview' }).parentElement!.parentElement!;
    const head = column.parentElement!;
    expect(head.firstElementChild).toBe(column);
    expect(head.lastElementChild).toBe(screen.getByRole('button', { name: 'Close dialog' }));
    expect(head.children).toHaveLength(2);
    expect(column).toHaveClass('flex-1', 'items-center');
    expect(head.className).not.toMatch(/\bgap-/);
  });

  // A head with pills beside the title and none below (Level up) stays on the dialog's middle at every width: a spacer as wide as the X.
  it("keeps a title with pills beside it on the dialog's middle, with a spacer as wide as the X", () => {
    render(
      <Modal open onClose={vi.fn()} title="Level up" titleAside={<span>Level 5</span>} phoneSheet>
        <p>Body</p>
      </Modal>
    );
    const column = screen.getByRole('heading', { name: 'Level up' }).parentElement!.parentElement!;
    const head = column.parentElement!;
    const spacer = head.firstElementChild!;
    expect(spacer).not.toBe(column);
    expect(spacer).toHaveClass('w-11');
    expect(spacer).not.toHaveClass('sm:hidden');
    expect(head.children).toHaveLength(3);
    expect(head).toHaveClass('gap-u8', 'sm:gap-u12');
    expect(head.lastElementChild).toBe(screen.getByRole('button', { name: 'Close dialog' }));
  });

  it("has no spacer in a phone sheet that draws no handle (the Party overview's)", () => {
    render(
      <Modal open onClose={vi.fn()} title="Party overview" titleBelow={<span>3 PCs</span>} phoneSheet phoneSheetHandle={false}>
        <p>Body</p>
      </Modal>
    );
    const head = screen.getByRole('heading', { name: 'Party overview' }).parentElement!.parentElement!.parentElement!;
    expect(head.children).toHaveLength(2);
    expect(head.className).not.toMatch(/\bgap-/);
  });

  it("draws a phone sheet's grab handle unless it is stacked over another sheet", () => {
    const handle = () => screen.getByRole('dialog').querySelector('span.rounded-full.w-10');
    const { rerender } = render(<Modal open onClose={vi.fn()} title="Sheet" phoneSheet><p>Body</p></Modal>);
    // A sheet reaches both edges of the phone, whatever its size as a dialog.
    expect(screen.getByRole('dialog').className).toContain('max-sm:max-w-none');
    expect(handle()).not.toBeNull();
    rerender(<Modal open onClose={vi.fn()} title="Sheet" phoneSheet phoneSheetHandle={false}><p>Body</p></Modal>);
    expect(handle()).toBeNull();
  });
});

describe('Modal title measure', () => {
  it("measures a resize in the next frame, not in the observer's callback, once per frame, and cancels the frame on close", () => {
    let observed: (() => void) | undefined;
    const frames = new Map<number, FrameRequestCallback>();
    let next = 0;
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: () => void) { observed = callback; }
      observe() {}
      disconnect() {}
    });
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { frames.set(++next, callback); return next; });
    vi.stubGlobal('cancelAnimationFrame', (id: number) => { frames.delete(id); });
    try {
      const { unmount } = render(<Modal open onClose={vi.fn()} title="Invite Player"><p>Body</p></Modal>);
      const heading = screen.getByRole('heading', { name: 'Invite Player' });
      const measured = vi.spyOn(heading, 'getBoundingClientRect');
      const before = next;
      observed!();
      observed!();
      expect(measured).not.toHaveBeenCalled();
      expect(next - before).toBe(1); // two resizes, one frame
      frames.get(next)!(0);
      expect(measured).toHaveBeenCalledTimes(1);
      observed!();
      const pending = next;
      expect(frames.has(pending)).toBe(true);
      unmount();
      expect(frames.has(pending)).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
