// Added for Mistwarden on 2026-12-22.
import { describe, expect, it, vi } from 'vitest';
import { drawingParts } from '@/components/ui/RolledDie';
import { cutToInk, type CutMode } from '../parts';

const DRAWINGS = import.meta.glob('../../../../assets/dice/d*-[0-9]*.svg', { eager: true, query: '?raw', import: 'default' }) as Record<string, string>;

/** A 24 box whose shapes fill 4..20 by 2..22; jsdom measures nothing itself. */
function symbol(inner: string) {
  const host = document.createElement('div');
  host.innerHTML = `<svg viewBox="0 0 24 24">${inner}</svg>`;
  const svg = host.querySelector('svg')!;
  svg.getBBox = () => ({ x: 4, y: 2, width: 16, height: 20 }) as DOMRect;
  return svg;
}

describe('the log symbols', () => {
  it('finds lines and number in every die drawing', () => {
    expect(Object.keys(DRAWINGS).length).toBeGreaterThan(0);
    for (const [file, raw] of Object.entries(DRAWINGS)) expect(drawingParts(raw), file).not.toBeNull();
    expect(drawingParts('<svg viewBox="0 0 1 1"></svg>')).toBeNull();
  });

  it.each<[CutMode, string]>([['ink', '4 2 16 20'], ['word', '4 2 16 20'], ['name', '4 0 16 24']])('cuts a filled symbol to its ink (%s)', (mode, viewBox) => {
    const svg = symbol('<path d="M4 2h16v20z"/>');
    cutToInk(svg, 24, mode);
    expect(svg.getAttribute('viewBox')).toBe(viewBox);
    expect(svg.style.width).toBe('1rem');
  });

  it('leaves room for a stroked path', () => {
    const svg = symbol('<path d="M4 2h16v20z"/>');
    // jsdom does not compute a stroke.
    const computed = vi.spyOn(window, 'getComputedStyle').mockReturnValue({ stroke: 'rgb(0, 0, 0)' } as CSSStyleDeclaration);
    cutToInk(svg, 24, 'ink');
    computed.mockRestore();
    expect(svg.getAttribute('viewBox')).toBe('3.2 1.2 17.6 21.6');
  });

  it('cuts a symbol to a fixed height of ink, whatever its shape (tall)', () => {
    const svg = symbol('<path d="M4 2h16v20z"/>');
    const computed = vi.spyOn(window, 'getComputedStyle').mockReturnValue({ stroke: 'rgb(0, 0, 0)' } as CSSStyleDeclaration);
    cutToInk(svg, 18, 'tall');
    computed.mockRestore();
    expect(svg.getAttribute('viewBox')).toBe('3.2 1.2 17.6 21.6');
    expect(svg.style.height).toBe('1.125rem');
  });
});
