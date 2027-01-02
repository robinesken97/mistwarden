// Added for Mistwarden on 2027-01-01.
import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useByContent } from '../useByContent';

describe('useByContent', () => {
  it('is the same object while the value says the same, and a new one when it does not', () => {
    const { result, rerender } = renderHook(({ value }) => useByContent<{ cells: number[] } | null>(value), { initialProps: { value: { cells: [1, 2] } as { cells: number[] } | null } });
    const first = result.current;
    rerender({ value: { cells: [1, 2] } });
    expect(result.current).toBe(first);
    rerender({ value: { cells: [1, 3] } });
    expect(result.current).toEqual({ cells: [1, 3] });
    rerender({ value: null });
    expect(result.current).toBeNull();
  });
});
