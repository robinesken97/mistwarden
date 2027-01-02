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

  it("leaves a table cell where it is, so the row keeps one baseline, and brings a Mark's ring onto the word's middle", () => {
    document.body.innerHTML = '<div class="pp-framed"><table class="pp-values"><tbody><tr><td style="display: table-cell"><span class="pp-mark"><i></i></span>Save</td></tr></tbody></table></div>';
    const page = document.querySelector<HTMLElement>('.pp-framed')!;
    const cell = document.querySelector('td')!;
    const ring = document.querySelector('i')!;
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      return this === page ? box(100, 500, 0) : box(150 + shift(this), 9.8, 0);
    });
    Range.prototype.getClientRects = () => [box(149.3, 12.6, 20)] as unknown as DOMRectList;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ measureText: () => ({ fontBoundingBoxAscent: 12.9, actualBoundingBoxAscent: 9.4 }) } as unknown as RenderingContext);

    levelSymbols(document);

    expect(cell.style.top).toBe('');
    // The capitals' middle is 49.3 + 13 - 4.7 = 57.6 (the canvas is the one the module already has); the ring's own middle lands there, not on a whole pixel's.
    expect(150 + shift(ring) + 4.9 - 100).toBeCloseTo(57.6, 3);
  });

  it('moves nothing until it has read everything, so that the paper is laid out once', () => {
    const line = '<div class="row"><span class="pp-ico"><svg viewBox="0 0 20 20"></svg></span><strong style="display: block">Inspiration</strong></div>';
    document.body.innerHTML = `<div class="pp-framed">${line.repeat(3)}</div>`;
    for (const svg of document.querySelectorAll('svg')) Object.defineProperty(svg, 'viewBox', { value: { baseVal: { x: 0, y: 0, width: 20, height: 20 } } });
    let late = 0;
    const read = (given: DOMRect) => { if (document.querySelector('[style*="top"]')) late += 1; return given; };
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) { return read(this.matches('.pp-framed') ? box(100.4, 500, 0) : box(150.9, 15, 0)); });
    Range.prototype.getClientRects = () => [read(box(149.7, 16, 20))] as unknown as DOMRectList;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ measureText: () => ({ fontBoundingBoxAscent: 12.9, actualBoundingBoxAscent: 9.4 }) } as unknown as RenderingContext);

    levelSymbols(document);

    expect(late).toBe(0);
    for (const word of document.querySelectorAll('strong')) expect(shift(word)).toBeCloseTo(-0.3, 3);
  });
});
