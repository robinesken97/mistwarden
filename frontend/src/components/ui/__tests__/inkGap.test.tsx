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

it('begins the words of a column on one line, whatever the symbol before them', () => {
  document.body.innerHTML = `<dl><dt>${SVG}Range</dt><dd><span>${SVG}<b>INT</b></span> or ${SVG}WIS</dd><dt>Damage</dt><dd>1d8 ${SVG} slashing</dd><dt>Skill</dt><dd><svg class="ink-gap"><title>Stealth</title></svg>Stealth</dd></dl>`;
  const [label, first, second, late, named] = [...document.querySelectorAll<SVGSVGElement>('svg')];
  fitInkGaps([label, first, second, late, named]);
  // 5.5 px after the slot, less the letter's own air (1 px where nothing can be drawn), not the drawing's.
  for (const svg of [label, first, named]) expect(svg.style.marginRight).toBe('0.281rem');
  // A symbol further on in the line keeps its ink gap, and leaves no slot empty in the rows without one.
  for (const svg of [second, late]) expect(svg.style.marginRight).toBe('0.172rem');
  expect([label, first, second, late, named].map((svg) => svg.hasAttribute('data-leads'))).toEqual([false, true, false, false, true]);
});

it('fits what is drawn later', async () => {
  document.body.innerHTML = '';
  watchInkGaps(document.body);
  document.body.insertAdjacentHTML('beforeend', `<p>${SVG}Fly</p>`);
  await Promise.resolve();
  expect(document.querySelector('svg')!.style.marginRight).toBe('0.172rem');
});

it('reads all of them before it writes one, so that a long list lays out once', () => {
  // Three drawings: one alone is read once (inkInset.ts).
  document.body.innerHTML = ['A', 'B', 'C'].map((name) => `<p>${SVG.replace('<path', `<path data-of="${name}"`)}${name}</p>`).join('');
  const svgs = [...document.querySelectorAll('svg')];
  const steps: string[] = [];
  const read = vi.spyOn(SVGElement.prototype as SVGGraphicsElement, 'getBBox').mockImplementation(() => { steps.push('read'); return { x: 4, y: 2, width: 16, height: 20 } as DOMRect; });
  for (const svg of svgs) Object.defineProperty(svg.style, 'marginRight', { configurable: true, set: () => { steps.push('write'); } });
  fitInkGaps(svgs);
  read.mockRestore();
  expect(steps).toEqual(['read', 'read', 'read', 'write', 'write', 'write']);
});

it('reads the same drawing once', () => {
  document.body.innerHTML = ['D', 'E'].map((name) => `<p>${SVG.replace('<path', '<path data-of="same"')}${name}</p>`).join('');
  const read = vi.spyOn(SVGElement.prototype as SVGGraphicsElement, 'getBBox').mockImplementation(() => ({ x: 4, y: 2, width: 16, height: 20 }) as DOMRect);
  const svgs = [...document.querySelectorAll('svg')];
  fitInkGaps(svgs);
  expect(read).toHaveBeenCalledTimes(1);
  read.mockRestore();
  expect(svgs[1]!.style.marginRight).toBe(svgs[0]!.style.marginRight);
});
