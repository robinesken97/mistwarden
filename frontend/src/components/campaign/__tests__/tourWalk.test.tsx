// Added for Mistwarden on 2027-01-02.
/**
 * Every step of every chapter at 390 x 844 and 1180 x 820, as it opens and after what it asks for was done: the card never
 * covers what the step asks for, explains or has just produced. tourWalk.json holds what stood where in WebKit while each
 * step was played: the page's parts with their boxes (`nodes`, a parent by its place in the walk's `tree`), the map's
 * cover, the creatures in sight, the card's sizes, and in `free` the boxes that must stay free.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { LayoutProvider } from '@/contexts/LayoutContext';
import { useGameStore } from '@/stores/gameStore';
import { NO_COVER, useTableChrome } from '@/stores/tableChromeStore';
import { useTargets, type TargetChoice } from '@/stores/targetStore';
import type { Token } from '@/types';
import TableTour from '../TableTour';
import { saveTour, TOURS, type PlayWay, type TourKind } from '../tour/tourSteps';
import walked from './tourWalk.json?raw';

vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn(), dismissToast: vi.fn() }) }));

type Rect = [number, number, number, number];
type Shape = 'open' | 'task' | 'slim' | 'line';
interface Walk {
  at: string; kind: TourKind; step: number; way: PlayWay | null; view: [number, number]; cover: Rect;
  card: Rect; shape: Shape; sizes: Partial<Record<Shape, [number, number]>>; tokens: Record<string, Rect>; free: [string, Rect][]; tree: number[];
}
const { nodes, walks } = JSON.parse(walked) as { nodes: [string, Record<string, string>, Rect, number][]; walks: Walk[] };

// A shape the card never took on that walk.
const SIZES: Record<Shape, [number, number]> = { open: [352, 420], task: [352, 90], slim: [224, 110], line: [248, 52] };

const rects = new WeakMap<Element, Rect>();
const box = ([x, y, width, height]: Rect) => new DOMRect(x, y, width, height);
const [windowWidth, windowHeight] = [window.innerWidth, window.innerHeight];

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) { return box(rects.get(this) ?? [0, 0, 0, 0]); });
  useGameStore.setState({ tokens: { t1: { id: 't1', controlledBy: 'u1' } as Partial<Token> as Token } });
});
afterEach(() => {
  cleanup();
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.useRealTimers();
  window.localStorage.clear();
  Object.assign(window, { innerWidth: windowWidth, innerHeight: windowHeight });
  useGameStore.setState({ tokens: {} });
  useTableChrome.setState({ mapCover: NO_COVER, tokenBoxes: null });
  useTargets.setState({ choice: null });
});

/** The card where the real TableTour puts it on the page of this walk. */
async function cardOn(walk: Walk): Promise<Rect> {
  const [innerWidth, innerHeight] = walk.view;
  Object.assign(window, { innerWidth, innerHeight });
  const made: HTMLElement[] = [];
  for (const [tag, attributes, rect, parent] of walk.tree.map((i) => nodes[i])) {
    const el = document.createElement(tag);
    Object.entries(attributes).forEach(([name, value]) => el.setAttribute(name, value));
    rects.set(el, rect);
    (made[parent] ?? document.body).append(el);
    made.push(el);
  }
  const size = (card: HTMLElement): [number, number] => {
    const shape: Shape = !card.querySelector('[aria-label="Show the step"]') ? 'open' : !card.querySelector('p:not(.sr-only):not([id] p)') ? 'line' : card.classList.contains('w-56') ? 'slim' : 'task';
    return walk.sizes[shape] ?? SIZES[shape];
  };
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) { return size(this)[0]; });
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) { return size(this)[1]; });
  const [top, right, bottom, left] = walk.cover;
  const tokenBoxes = (names: readonly string[]) => names.filter((name) => walk.tokens[name]).map((name) => { const [x, y, width, height] = walk.tokens[name]; return { x, y, width, height }; });
  useTableChrome.setState({ mapCover: { top, right, bottom, left }, tokenBoxes });
  saveTour('c1', walk.kind, walk.step);
  render(
    <LayoutProvider compact={innerWidth < 1024}>
      <TableTour campaignId="c1" kind={walk.kind} practice live userId="u1" role={walk.kind === 'player' ? 'PLAYER' : 'GM'} way={walk.way ?? undefined} />
    </LayoutProvider>,
  );
  if (made.some((el) => el.hasAttribute('data-target-bar'))) act(() => useTargets.setState({ choice: {} as TargetChoice }));
  await act(() => vi.advanceTimersByTimeAsync(4000));
  const card = document.querySelector<HTMLElement>('[data-tour-card]')!;
  const [width, height] = size(card);
  return [parseFloat(card.style.left), parseFloat(card.style.top), width, height];
}

const meets = ([x, y, width, height]: Rect, [left, top, wide, high]: Rect, air: number) =>
  Math.min(x + width, left + wide) - Math.max(x, left) > -air && Math.min(y + height, top + high) - Math.max(y, top) > -air;

describe('the tour’s card on every step', () => {
  it('has a walk of each step at both sizes', () => {
    const missing = Object.entries(TOURS).flatMap(([kind, steps]) => [390, 1180].flatMap((width) => steps.flatMap((_, step) =>
      (walks.some((walk) => walk.kind === kind && walk.step === step && walk.view[0] === width) ? [] : [`${kind} ${step + 1} at ${width}`]))));
    expect(missing).toEqual([]);
  });

  it.each(walks.map((walk) => [walk.at, walk] as const))('covers nothing its step is about: %s', async (_, walk) => {
    const card = await cardOn(walk);
    // A creature is its plates too, and they keep 8 px of air.
    expect({ card, covers: walk.free.filter(([name, rect]) => meets(card, rect, name.startsWith('token:') ? 8 : 0)).map(([name]) => name) }).toEqual({ card, covers: [] });
  });
});
