import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import SceneCopyDialog from '../SceneCopyDialog';

const h = vi.hoisted(() => ({ layout: 'phone' as 'phone' | 'wide' }));
vi.mock('@/contexts/LayoutContext', () => ({ useTableLayout: () => h.layout, useCompactLayout: () => h.layout === 'phone' }));

const grip = () => document.querySelector<HTMLElement>('[data-sheet-handle]');

describe('SceneCopyDialog', () => {
  it('on a phone has a grip that a drag down past 30 percent of the sheet closes', () => {
    h.layout = 'phone';
    const onClose = vi.fn();
    render(<SceneCopyDialog kind="duplicate" sourceName="Crypt" onSubmit={vi.fn()} onClose={onClose} />);
    vi.spyOn(screen.getByRole('dialog'), 'getBoundingClientRect').mockReturnValue({ height: 500 } as DOMRect);
    const handle = grip()!;
    handle.setPointerCapture = vi.fn();

    fireEvent.pointerDown(handle, { pointerId: 1, clientY: 100 });
    fireEvent.pointerUp(handle, { pointerId: 1, clientY: 200 });
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.pointerDown(handle, { pointerId: 2, clientY: 100 });
    fireEvent.pointerUp(handle, { pointerId: 2, clientY: 260 });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('as a dialog on a wide screen has no grip', () => {
    h.layout = 'wide';
    render(<SceneCopyDialog kind="duplicate" sourceName="Crypt" onSubmit={vi.fn()} onClose={vi.fn()} />);
    expect(grip()).toBeNull();
  });
});
