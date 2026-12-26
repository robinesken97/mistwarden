import { beforeAll, expect, it } from 'vitest';
import { fitInkGap, watchInkGaps } from '../inkGap';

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
  expect(fitInkGap(svg)).toBe(true);
  // 5 px less 3/24 of 18.
  expect(svg.style.marginRight).toBe('0.172rem');
});

it('leaves the flex line\'s own gap out of the margin', () => {
  const svg = symbol(`<span style="display:flex;column-gap:6px">${SVG}DC</span>`);
  fitInkGap(svg);
  expect(svg.style.marginRight).toBe('-0.203rem');
});

it('keeps the margin of a symbol no word follows', () => {
  const svg = symbol(`<span>8 ${SVG}</span>`);
  fitInkGap(svg);
  expect(svg.style.marginRight).toBe('');
});

it('fits what is drawn later', async () => {
  document.body.innerHTML = '';
  watchInkGaps(document.body);
  document.body.insertAdjacentHTML('beforeend', `<p>${SVG}Fly</p>`);
  await Promise.resolve();
  expect(document.querySelector('svg')!.style.marginRight).toBe('0.172rem');
});
