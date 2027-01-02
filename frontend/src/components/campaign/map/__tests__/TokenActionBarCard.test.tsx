// The bar keeps clear of the token card where the card comes to rest, not where it is while it rises (slideAway.ts).
import { render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { TokenActionBar } from '../TokenActionBar';

afterEach(() => { vi.restoreAllMocks(); });

it('measures the token card at rest', () => {
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(200);
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(44);
  vi.spyOn(HTMLElement.prototype, 'offsetParent', 'get').mockImplementation(function (this: HTMLElement) { return this.parentElement; });
  const at = (rise: number) => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return 'tokenCard' in this.dataset ? new DOMRect(8, 492 + rise, 384, 100) : new DOMRect(0, 0, 800, 600);
    });
    const { unmount } = render(<div><div data-token-card="" style={{ transform: rise ? `matrix(1, 0, 0, 1, 0, ${rise})` : undefined }} /><TokenActionBar actions={[]} anchor={{ x: 200, top: 494, bottom: 534 }} bounds={{ width: 800, height: 600 }} label="Bar" /></div>);
    const { left } = screen.getByRole('toolbar', { hidden: true }).style;
    unmount();
    return left;
  };
  // Right of the card, which it would touch at rest and not yet while the card is 12 px lower.
  expect(at(0)).toBe('400px');
  expect(at(12)).toBe('400px');
});
