import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import TokenResizeHandle from '../TokenResizeHandle';

const box = { left: 100, top: 100, width: 50, height: 50 };

describe('TokenResizeHandle', () => {
  it('snaps a drag to whole squares, names the size while dragging, and sends it on letting go', () => {
    const onResize = vi.fn();
    render(<TokenResizeHandle box={box} cells={1} cellPx={50} name="Wolf" onResize={onResize} />);
    const handle = screen.getByRole('button', { name: 'Resize Wolf' });
    expect(handle).toHaveStyle({ left: '142px', top: '142px' });

    fireEvent.pointerDown(handle, { pointerId: 1, button: 0, clientX: 150, clientY: 150 });
    fireEvent.pointerMove(handle, { pointerId: 1, clientX: 190, clientY: 170 });
    expect(screen.getByRole('status')).toHaveTextContent('2 × 2');
    expect(handle).toHaveStyle({ left: '192px', top: '192px' });
    fireEvent.pointerMove(handle, { pointerId: 1, clientX: 600, clientY: 160 });
    expect(screen.getByRole('status')).toHaveTextContent('4 × 4');
    expect(onResize).not.toHaveBeenCalled();

    fireEvent.pointerUp(handle, { pointerId: 1, clientX: 600, clientY: 160 });
    expect(onResize).toHaveBeenCalledWith(4);
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('sends nothing for a drag that ends at the size it started, or is cancelled', () => {
    const onResize = vi.fn();
    render(<TokenResizeHandle box={box} cells={2} cellPx={50} name="Wolf" onResize={onResize} />);
    const handle = screen.getByRole('button', { name: 'Resize Wolf' });

    fireEvent.pointerDown(handle, { pointerId: 1, button: 0, clientX: 150, clientY: 150 });
    fireEvent.pointerMove(handle, { pointerId: 1, clientX: 160, clientY: 150 });
    fireEvent.pointerUp(handle, { pointerId: 1 });
    fireEvent.pointerDown(handle, { pointerId: 2, button: 0, clientX: 150, clientY: 150 });
    fireEvent.pointerMove(handle, { pointerId: 2, clientX: 250, clientY: 150 });
    fireEvent.pointerCancel(handle, { pointerId: 2 });
    expect(onResize).not.toHaveBeenCalled();
  });
});
