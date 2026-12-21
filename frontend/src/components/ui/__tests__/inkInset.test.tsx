// Added for Mistwarden on 2026-12-20.
import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Backpack } from 'lucide-react';
import { inkRef, inkSides } from '../inkInset';

describe('inkRef', () => {
  it('leaves an icon alone where the browser cannot measure (jsdom has no getBBox)', () => {
    const { container } = render(<Backpack ref={inkRef} />);
    expect(container.querySelector('svg')!.style.getPropertyValue('--ink-lead')).toBe('');
  });

  it('sets both ink insets as fractions of the icon width, less half the stroke', () => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    svg.appendChild(path);
    vi.spyOn(window, 'getComputedStyle').mockReturnValue({ strokeWidth: '2' } as CSSStyleDeclaration);
    Object.defineProperty(svg, 'viewBox', { value: { baseVal: { x: 0, width: 24 } } });
    Object.defineProperty(svg, 'getBBox', { value: () => ({ x: 0, width: 0, height: 0 }) });
    Object.defineProperty(path, 'getBBox', { value: () => ({ x: 4, width: 10, height: 10 }) });
    inkRef(svg);
    expect(Number(svg.style.getPropertyValue('--ink-lead'))).toBeCloseTo((4 - 1) / 24, 5);
    expect(Number(svg.style.getPropertyValue('--ink-tail'))).toBeCloseTo((24 - 14 - 1) / 24, 5);
    vi.restoreAllMocks();
  });

  it('sets nothing for an icon that is not drawn (a closed tab) and waits for its size', () => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    svg.appendChild(path);
    Object.defineProperty(svg, 'viewBox', { value: { baseVal: { x: 0, width: 24 } } });
    Object.defineProperty(svg, 'getBBox', { value: () => ({ x: 0, width: 0, height: 0 }) });
    Object.defineProperty(path, 'getBBox', { value: () => ({ x: 0, width: 0, height: 0 }) });
    inkRef(svg);
    expect(svg.style.getPropertyValue('--ink-lead')).toBe('');
  });

  it('reads a picture\'s side insets from its opaque columns, nothing from an empty one', () => {
    const rgba = new Uint8ClampedArray(4 * 4 * 4);
    rgba[(0 * 4 + 1) * 4 + 3] = 255;
    rgba[(3 * 4 + 2) * 4 + 3] = 255;
    rgba[(1 * 4 + 0) * 4 + 3] = 40; // too faint to be ink
    expect(inkSides(rgba, 4)).toEqual([0.25, 0.25]);
    expect(inkSides(new Uint8ClampedArray(16), 2)).toEqual([0, 0]);
  });
});
