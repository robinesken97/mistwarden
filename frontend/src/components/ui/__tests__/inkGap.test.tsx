import { beforeAll, expect, it, vi } from 'vitest';
import { fitInkGaps, watchInkGaps } from '../inkGap';

// jsdom draws nothing: a shield's ink, 3 to 21 of its 24, in an 18 px box.
beforeAll(() => {
  Object.defineProperty(SVGElement.prototype, 'getBBox', { configurable: true, value: () => ({ x: 4, y: 2, width: 16, height: 20 }) });
  Object.defineProperty(SVGSVGElement.prototype, 'viewBox', { configurable: true, get: () => ({ baseVal: { x: 0, width: 24 } }) });
});

const symbol = (html: string) => {
  document.body.innerHTML = html;
  return document.querySelector('svg')!;
};
const SVG = '<svg class="ink-gap" style="width:18px;stroke-width:2"><path/></svg>';

it('takes the drawing\'s own air off the gap to its word', () => {
  const svg = symbol(`<span>${SVG}DC 14</span>`);
  expect(fitInkGaps([svg])).toEqual([]);
  // 5 px less 3/24 of 18.
  expect(svg.style.marginRight).toBe('0.172rem');
});

it('leaves the flex line\'s own gap out of the margin', () => {
  const svg = symbol(`<span style="display:flex;column-gap:6px">${SVG}DC</span>`);
  fitInkGaps([svg]);
  expect(svg.style.marginRight).toBe('-0.203rem');
});

it('fits a marked box round the symbol, and takes in what reaches out of it', async () => {
  document.body.innerHTML = '';
  watchInkGaps(document.body);
  const rect = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) { return { right: this.tagName === 'svg' ? 16 : 14 } as DOMRect; });
  document.body.insertAdjacentHTML('beforeend', `<div><span data-ink-gap=""><svg style="width:18px;stroke-width:2"><path/></svg></span>Light source</div>`);
  await Promise.resolve();
  rect.mockRestore();
  // 5 px, 2 px the drawing reaches past its box, less 3/24 of 18.
  expect(document.querySelector('span')!.style.marginRight).toBe('0.297rem');
});

it('keeps the margin of a symbol no word follows', () => {
  const svg = symbol(`<span>8 ${SVG}</span>`);
  fitInkGaps([svg]);
  expect(svg.style.marginRight).toBe('');
});

it('keeps the column of a fact list\'s labels', () => {
  const svg = symbol(`<dl><dt>${SVG}Range</dt><dd>60 ft</dd></dl>`);
  fitInkGaps([svg]);
  expect(svg.style.marginRight).toBe('');
});

it('fits what is drawn later', async () => {
  document.body.innerHTML = '';
  watchInkGaps(document.body);
  document.body.insertAdjacentHTML('beforeend', `<p>${SVG}Fly</p>`);
  await Promise.resolve();
  expect(document.querySelector('svg')!.style.marginRight).toBe('0.172rem');
});

it('reads all of them before it writes one, so that a long list lays out once', () => {
  document.body.innerHTML = `<p>${SVG}A</p><p>${SVG}B</p><p>${SVG}C</p>`;
  const svgs = [...document.querySelectorAll('svg')];
  const steps: string[] = [];
  const read = vi.spyOn(SVGElement.prototype as SVGGraphicsElement, 'getBBox').mockImplementation(() => { steps.push('read'); return { x: 4, y: 2, width: 16, height: 20 } as DOMRect; });
  for (const svg of svgs) Object.defineProperty(svg.style, 'marginRight', { configurable: true, set: () => { steps.push('write'); } });
  fitInkGaps(svgs);
  read.mockRestore();
  expect(steps).toEqual(['read', 'read', 'read', 'write', 'write', 'write']);
});
