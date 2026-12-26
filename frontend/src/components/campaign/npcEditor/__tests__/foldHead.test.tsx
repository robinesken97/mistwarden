// Added for Mistwarden on 2026-12-26.
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import FoldHead from '../FoldHead';

/** jsdom measures nothing: the word's box is 200 px, its one-line content as wide as given. */
const widths = (content: number) => {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(200);
  vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(content);
};

describe('a fold head\'s summary', () => {
  afterEach(() => { vi.restoreAllMocks(); });
  const show = () => render(<FoldHead title="Condition" value="Prone, Restrained">body</FoldHead>);
  const inHead = () => screen.getByRole('button', { name: /Condition/ }).textContent;

  it('stands beside the word where it fits', () => {
    widths(180);
    const { container } = show();
    expect(inHead()).toBe('ConditionProne, Restrained');
    expect(container.querySelector('[data-head-fact]')).toBeNull();
  });

  it('goes under the head where it does not, and away while the group is open', () => {
    widths(320);
    const { container } = show();
    expect(inHead()).toBe('Condition');
    expect(container.querySelector('[data-head-fact]')?.textContent).toBe('Prone, Restrained');
    fireEvent.click(screen.getByRole('button', { name: /Condition/ }));
    expect(container.querySelector('[data-head-fact]')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Condition/ }));
    expect(container.querySelector('[data-head-fact]')?.textContent).toBe('Prone, Restrained');
  });
});
