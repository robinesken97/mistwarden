// Added for Mistwarden on 2026-12-25.
import { describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { closeEverywhere, useSharedClose } from '../useSharedClose';

describe('a result held in two views', () => {
  it('closes in every view that shows it, no other one, and none after unmounting', () => {
    const [sheet, notice, other] = [vi.fn(), vi.fn(), vi.fn()];
    const first = renderHook(() => useSharedClose('death:c1', sheet));
    renderHook(() => useSharedClose('death:c1', notice));
    renderHook(() => useSharedClose('death:c2', other));
    closeEverywhere('death:c1');
    expect(sheet).toHaveBeenCalledOnce();
    expect(notice).toHaveBeenCalledOnce();
    expect(other).not.toHaveBeenCalled();
    first.unmount();
    closeEverywhere('death:c1');
    expect(sheet).toHaveBeenCalledOnce();
    expect(notice).toHaveBeenCalledTimes(2);
  });
});
