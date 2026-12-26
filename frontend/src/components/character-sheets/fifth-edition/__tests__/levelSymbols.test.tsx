// Added for Mistwarden on 2026-12-26.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { levelSymbols } from '../print/PrintSymbol';

/** jsdom has no layout: every element gets the box given here, moved by its and its parents' `top`. */
function box(top: number, height: number, left: number): DOMRect {
  return { top, height, left, bottom: top + height, right: left + 15, width: 15, x: left, y: top } as DOMRect;
}
const shift = (el: Element | null): number => (el ? (parseFloat((el as HTMLElement).style.top) || 0) + shift(el.parentElement) : 0);

afterEach(() => vi.restoreAllMocks());

describe('levelSymbols', () => {
  it('puts the word and the symbol on whole pixels, the drawing on the middle of the capitals, and does nothing twice', () => {
    document.body.innerHTML = '<div class="pp-framed"><div class="row"><span class="pp-ico"><svg viewBox="0 0 20 20"></svg></span><strong style="display: block">Inspiration</strong></div></div>';
    const page = document.querySelector<HTMLElement>('.pp-framed')!;
    const svg = document.querySelector('svg')!;
    const strong = document.querySelector('strong')!;
    Object.defineProperty(svg, 'viewBox', { value: { get baseVal() { const [x, y, width, height] = svg.getAttribute('viewBox')!.split(' ').map(Number); return { x, y, width, height }; } } });
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      return this === page ? box(100.4, 500, 0) : box(150.9 + shift(this), 15, 0);
    });
    Range.prototype.getClientRects = () => [box(149.7 + shift(strong), 16, 20)] as unknown as DOMRectList;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ measureText: () => ({ fontBoundingBoxAscent: 12.9, actualBoundingBoxAscent: 9.4 }) } as unknown as RenderingContext);

    levelSymbols(document);

    // The word's line at 49.3 goes to 49, its capitals' middle is 49 + 13 - 4.7 = 57.3.
    expect(149.7 + shift(strong) - 100.4).toBeCloseTo(49, 3);
    const top = 150.9 + shift(svg) - 100.4;
    expect(top).toBeCloseTo(50, 3);
    // A box of 15 px from 50 has its middle at 57.5: the drawing goes up by 0.2 px of 15, in a view of 20.
    expect(svg.viewBox.baseVal.y).toBeCloseTo((0.2 * 20) / 15, 3);

    const before = document.body.innerHTML;
    levelSymbols(document);
    expect(document.body.innerHTML).toBe(before);
  });
});
