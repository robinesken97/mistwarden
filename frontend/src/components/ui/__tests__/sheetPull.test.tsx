import { render, renderHook, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import Modal from '../Modal';
import { useSheetPull } from '../sheetPull';

const pullBy = (onClose: () => void, y: number, speed = 0) => {
  const { result } = renderHook(() => useSheetPull(onClose, true));
  result.current.motionProps.onDragEnd!(new MouseEvent('pointerup'), { offset: { x: 0, y }, velocity: { x: 0, y: speed }, point: { x: 0, y: 0 }, delta: { x: 0, y: 0 } });
};

const grip = () => screen.getByRole('dialog').querySelector('[data-sheet-handle]');

describe("a sheet's handle", () => {
  it('closes when pulled far or flicked, not when nudged', () => {
    const onClose = vi.fn();
    pullBy(onClose, 40);
    expect(onClose).not.toHaveBeenCalled();
    pullBy(onClose, 120);
    pullBy(onClose, 10, 800);
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('is there on a phone sheet only, and not on a window that cannot be closed', () => {
    const modal = (props: { phoneSheet?: boolean; closeDisabled?: boolean }) => <Modal open onClose={() => undefined} title="Add token" {...props}>Body</Modal>;
    const { rerender } = render(modal({ phoneSheet: true }));
    expect(grip()).not.toBeNull();
    rerender(modal({ phoneSheet: true, closeDisabled: true }));
    expect(grip()).toBeNull();
    rerender(modal({}));
    expect(grip()).toBeNull();
  });
});
