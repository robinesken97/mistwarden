// Added for Mistwarden on 2026-12-18.
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import StateIcon from '../StateIcon';

describe('StateIcon trim', () => {
  it('keeps the 24-unit box by default', () => {
    const { container } = render(<StateIcon name="paralyzed" size={16} />);
    const svg = container.querySelector('svg')!;
    expect(svg.getAttribute('viewBox')).toBe('-0.5 0 24 24');
    expect(svg.style.width).toBe('1rem');
  });

  it('narrows the box to the glyph ink when asked', () => {
    const { container } = render(<StateIcon name="paralyzed" size={16} trim />);
    const svg = container.querySelector('svg')!;
    expect(svg.getAttribute('viewBox')).toBe('2.8 0 16.4 24');
    expect(parseFloat(svg.style.width)).toBeCloseTo((16.4 / 24), 3);
  });

  it('ignores trim for a glyph without ink data', () => {
    const { container } = render(<StateIcon name="poisoned" size={16} trim />);
    expect(container.querySelector('svg')!.getAttribute('viewBox')).toBe('0 -0.5 24 24');
  });
});
