// Added for Mistwarden on 2026-12-19.
/** The tapped area's card (map/AreaCard.tsx): what it shows and what it can still do, and Move's three looks. */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AreaCard, { AreaCardFloat, areaFactParts, areaTitle, DOCK_BELOW, type AreaCardProps } from '../AreaCard';
import type { Token } from '@/types';
import { NO_COVER, type MapCover } from '@/stores/tableChromeStore';

const SPHERE: AreaCardProps['area'] = { label: 'Flaming Sphere', shape: 'sphere', sizeFt: 5, widthFt: null, element: 'fire', damage: '2d6', damageType: 'fire', audience: 'ALL' };
const move = (over: Partial<AreaCardProps['move']> = {}): AreaCardProps['move'] => ({ reach: { feet: 30, cost: 'bonus' }, armed: false, refused: false, words: null, ready: true, busy: false, go: vi.fn(async () => undefined), ...over });
const tokens = (...names: string[]) => names.map((name, i) => ({ id: `t${i}`, name, type: 'npc' }) as unknown as Token);
const card = (over: Partial<AreaCardProps> = {}) => render(<AreaCard area={SPHERE} covers={[]} move={move()} onClose={() => undefined} {...over} />);

describe('the tapped area card', () => {
  it('names the area, with a look and shape title when it has no label', () => {
    expect(areaTitle({ label: null, shape: 'sphere', element: 'fire' })).toBe('Fire circle');
    expect(areaTitle({ label: null, shape: 'cone', element: 'cold' })).toBe('Cold cone');
    card();
    expect(screen.getByRole('dialog', { name: 'Spell area' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Flaming Sphere' })).toBeTruthy();
  });

  it('says the size, the dice with their type, the look and who sees it, as parts and not with middle dots', () => {
    const text = (area: AreaCardProps['area']) => render(<p>{areaFactParts(area)}</p>).container.textContent;
    expect(text(SPHERE)).toBe('5 ft2d6');
    expect(text({ ...SPHERE, shape: 'line', sizeFt: 60, widthFt: null, damage: null, damageType: null, audience: 'GM' })).toBe('60 ft × 5 ftFireDM only');
    expect(text({ ...SPHERE, element: 'none', damage: '3d8', damageType: 'radiant' })).toBe('5 ft3d8');
    expect(areaTitle({ label: null, shape: 'sphere', element: 'none' })).toBe('Circle');
    card();
    expect(document.body.textContent).not.toContain('·');
  });

  it('lists what it covers with a count, or says it covers nothing', () => {
    const { unmount } = card({ covers: tokens('Ilse', 'Goblin') });
    expect(within(screen.getByRole('heading', { name: /Covers/ })).getByText('2')).toBeTruthy();
    expect(screen.getByText('Goblin')).toBeTruthy();
    unmount();
    card();
    expect(screen.getByText('No tokens you can see.')).toBeTruthy();
  });

  it('gives each covered creature its picture or symbol in the row\'s leading slot, with no name of its own on it', () => {
    const withPicture = { id: 'p', name: 'Bandit', type: 'npc', imageUrl: '/api/assets/tokens/x' } as unknown as Token;
    card({ covers: [...tokens('Goblin'), withPicture] });
    const rows = [...document.querySelectorAll('[data-area-covers] .row')];
    expect(rows).toHaveLength(2);
    for (const row of rows) expect(row.querySelector('.row-ring')).not.toBeNull();
    expect(rows[0].querySelector('.row-ring img')?.getAttribute('src') ?? '').not.toContain('/tokens/');
    const picture = rows[1].querySelector('.row-ring img');
    expect(picture?.getAttribute('src')).toContain('/api/assets/tokens/x');
    expect(picture?.getAttribute('alt')).toBe('');
  });

  it('closes, and deletes only where it is given the means', async () => {
    const onClose = vi.fn(); const onDelete = vi.fn();
    const { unmount } = card({ onClose, onDelete });
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    await userEvent.click(screen.getByRole('button', { name: 'Delete area' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onDelete).toHaveBeenCalledTimes(1);
    unmount();
    card();
    expect(screen.queryByRole('button', { name: 'Delete area' })).toBeNull();
  });

  it('shows no Move where the area does not move for this member', () => {
    card({ move: move({ reach: null }) });
    expect(screen.queryByRole('button', { name: 'Move' })).toBeNull();
  });

  it('keeps Move apart in three looks: idle, armed (not disabled, waiting) and refused (off, with an alert)', async () => {
    const idle = move();
    const { unmount } = card({ move: idle });
    const button = () => screen.getByRole('button', { name: 'Move' });
    await userEvent.click(button());
    expect(idle.go).toHaveBeenCalledTimes(1);
    expect(button().getAttribute('aria-pressed')).toBe('false');
    unmount();

    const armed = move({ armed: true, ready: false, words: 'Tap or drag on the map to where it goes.' });
    const second = card({ move: armed });
    expect((button() as HTMLButtonElement).disabled).toBe(false);
    expect(button().getAttribute('aria-disabled')).toBe('true');
    expect(button().getAttribute('aria-pressed')).toBe('true');
    await userEvent.click(button());
    expect(armed.go).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).toBeNull();
    second.unmount();

    const refused = move({ armed: true, refused: true, ready: false, words: 'Surprised: no move and no action on its first turn.' });
    card({ move: refused });
    expect((button() as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole('alert').textContent).toBe('Surprised: no move and no action on its first turn.');
  });

  it('the armed look is told from idle: the accent fill, not the soft one', () => {
    const { unmount } = card({ move: move() });
    const idleClass = screen.getByRole('button', { name: 'Move' }).className;
    expect(idleClass).toContain('bg-fill');
    unmount();
    card({ move: move({ armed: true, ready: false, words: 'Tap or drag on the map to where it goes.' }) });
    const armedClass = screen.getByRole('button', { name: 'Move' }).className;
    expect(armedClass).toContain('bg-accent');
    expect(armedClass).not.toContain('bg-fill');
    expect(armedClass).not.toBe(idleClass);
  });

  it('tells a picked square from a pick still to make: only the picked one says how to send it', async () => {
    const picked = move({ armed: true, ready: true, words: 'It moves 15 ft of 30.' });
    const { unmount } = card({ move: picked });
    expect(screen.getByText('It moves 15 ft of 30. Press Move to send it.')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Move' }));
    expect(picked.go).toHaveBeenCalledTimes(1);
    unmount();
    card({ move: move({ armed: true, ready: false, words: 'Tap or drag on the map to where it goes.' }) });
    expect(document.body.textContent).not.toContain('Press Move');
  });

  it('shrinks while Move is armed to the head, Move and its line, and brings the rest back after', () => {
    const full = { covers: tokens('Ilse', 'Goblin'), onDelete: () => undefined };
    const { rerender } = card(full);
    expect(screen.getByRole('heading', { name: /Covers/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Delete area' })).toBeTruthy();
    expect(document.querySelector('.parts-line')).not.toBeNull();

    const armed = move({ armed: true, ready: false, words: 'Tap or drag on the map to where it goes.' });
    rerender(<AreaCard area={SPHERE} move={armed} onClose={() => undefined} {...full} />);
    expect(screen.getByRole('heading', { name: 'Flaming Sphere' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Close' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Move' })).toBeTruthy();
    expect(screen.getByText('Tap or drag on the map to where it goes.')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: /Covers/ })).toBeNull();
    expect(screen.queryByText('Goblin')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete area' })).toBeNull();
    expect(document.querySelector('.parts-line')).toBeNull();

    rerender(<AreaCard area={SPHERE} move={move()} onClose={() => undefined} {...full} />);
    expect(screen.getByRole('heading', { name: /Covers/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Delete area' })).toBeTruthy();
  });

  it('keeps an empty Covers note 12 px under its sub-header by the group-empty class, not a nudge', () => {
    card();
    const note = screen.getByText('No tokens you can see.');
    expect(note.classList.contains('group-empty')).toBe(true);
    expect(note.className).not.toMatch(/-mt-/);
  });
});

/** The card on the map, by its area's box (canvas pixels); layout is stood in for by a card of 336 x 400 (jsdom has none). */
describe('the card on the map', () => {
  const CARD = { width: 336, height: 400 };
  function stand() {
    Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, get() { return this.dataset?.docked ? Number.parseFloat(this.style.width) : CARD.width; } });
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get() { return CARD.height; } });
    class RO { constructor(private cb: () => void) {} observe() { this.cb(); } unobserve() {} disconnect() {} }
    vi.stubGlobal('ResizeObserver', RO);
  }
  /** An area's box, square, with its top-left at x, y. */
  const at = (x: number, y: number, size = 100) => ({ minX: x, minY: y, maxX: x + size, maxY: y + size });
  type Box = ReturnType<typeof at>;
  const float = (box: Box, bounds: { width: number; height: number }, over: Partial<AreaCardProps> = {}, extra: { cover?: MapCover } = {}) => (
    <AreaCardFloat area={SPHERE} covers={[]} move={move()} onClose={() => undefined} box={box} bounds={bounds} {...extra} {...over} />
  );
  const put = () => screen.getByRole('dialog', { name: 'Spell area' }).style;
  const num = (v: string) => Number.parseFloat(v);
  const rect = () => { const s = put(); return { left: num(s.left), top: num(s.top) }; };
  /** Whether the card covers any of `box`. */
  const covers = (box: Box) => { const { left, top } = rect(); return left < box.maxX && left + CARD.width > box.minX && top < box.maxY && top + CARD.height > box.minY; };
  const armedMove = () => move({ armed: true, ready: false, words: 'Tap or drag on the map to where it goes.' });
  const phone = { width: 360, height: 600 };
  beforeEach(stand);
  afterEach(() => {
    vi.unstubAllGlobals();
    // @ts-expect-error back to the prototype's own (jsdom) properties
    delete HTMLElement.prototype.offsetWidth;
    // @ts-expect-error see above
    delete HTMLElement.prototype.offsetHeight;
  });

  it('sits under its area, and is held to a canvas smaller than itself', () => {
    render(float(at(100, 100), { width: 800, height: 700 }));
    expect(rect()).toEqual({ left: 100, top: 208 });
    cleanup();
    // A canvas lower than the card: the card is held to canvas less margins and scrolls.
    render(float(at(10, 10, 20), { width: 500, height: 300 }));
    const small = put();
    expect(num(small.maxWidth)).toBe(484);
    expect(num(small.maxHeight)).toBe(284);
    expect(num(small.left)).toBe(38); // no room below or above: beside it
  });

  it('goes above the area where there is no room below, and does not lie over it', () => {
    const area = at(100, 500);
    render(float(area, { width: 800, height: 700 }));
    expect(rect()).toEqual({ left: 100, top: 500 - 8 - CARD.height });
    expect(covers(area)).toBe(false);
  });

  it('goes beside the area where there is room neither below nor above: right first, else left', () => {
    const area = at(100, 100, 500);
    render(float(area, { width: 1200, height: 700 }));
    expect(rect().left).toBe(608);
    expect(covers(area)).toBe(false);
    cleanup();
    const low = at(700, 100, 500);
    render(float(low, { width: 1200, height: 700 }));
    expect(rect().left).toBe(700 - 8 - CARD.width);
    expect(covers(low)).toBe(false);
  });

  it('where nothing is free it takes the place that covers least of the area', () => {
    // 700 x 700 on 800 x 800: below would cover 336 x 348, above 336 x 368, the left 304 x 400, the right (held inside the canvas) 284 x 400, the least.
    const area = at(40, 40, 700);
    render(float(area, { width: 800, height: 800 }));
    const { left, top } = rect();
    const overlap = (Math.min(left + CARD.width, area.maxX) - Math.max(left, area.minX)) * (Math.min(top + CARD.height, area.maxY) - Math.max(top, area.minY));
    expect(overlap).toBe(284 * 400);
  });

  it('keeps its side while a pointer is down and while Move is armed, and chooses again after', () => {
    const bounds = { width: 800, height: 700 };
    const view = render(float(at(100, 100), bounds));
    expect(rect().top).toBe(208);
    fireEvent.pointerDown(window);
    // The area is panned low under the finger: the card stays below (held inside the canvas), it does not jump above.
    view.rerender(float(at(100, 500), bounds));
    expect(rect().top).toBe(700 - CARD.height - 8);
    fireEvent.pointerUp(window);
    expect(rect().top).toBe(500 - 8 - CARD.height);
    view.rerender(float(at(100, 100), bounds));
    expect(rect().top).toBe(208);
    view.rerender(float(at(100, 100), bounds, { move: armedMove() }));
    view.rerender(float(at(100, 500), bounds, { move: armedMove() }));
    expect(rect().top).toBe(700 - CARD.height - 8);
    view.rerender(float(at(100, 500), bounds));
    expect(rect().top).toBe(500 - 8 - CARD.height);
  });

  it('docks across a narrow canvas to the edge farther from the area, idle too: area high, card at the foot', () => {
    render(float(at(50, 70), phone, {}, { cover: { ...NO_COVER, bottom: 40 } }));
    const s = put();
    expect(screen.getByRole('dialog').getAttribute('data-docked')).toBe('bottom');
    expect(num(s.left)).toBe(8);
    expect(num(s.width)).toBe(344);
    expect(num(s.bottom)).toBe(48);
    expect(s.top).toBe('');
  });

  it('docks to the top when the area is low, and does not move to the other edge while armed or while a pointer is down', () => {
    const view = render(float(at(50, 450), phone, { move: armedMove() }));
    expect(screen.getByRole('dialog').getAttribute('data-docked')).toBe('top');
    expect(num(put().top)).toBe(8);
    view.rerender(float(at(50, 50), phone, { move: armedMove() }));
    expect(screen.getByRole('dialog').getAttribute('data-docked')).toBe('top');
    // Done or put away: the edge is chosen again, the foot now (the area is high).
    view.rerender(float(at(50, 50), phone));
    expect(screen.getByRole('dialog').getAttribute('data-docked')).toBe('bottom');
    fireEvent.pointerDown(window);
    view.rerender(float(at(50, 450), phone));
    expect(screen.getByRole('dialog').getAttribute('data-docked')).toBe('bottom');
    fireEvent.pointerUp(window);
    expect(screen.getByRole('dialog').getAttribute('data-docked')).toBe('top');
  });

  it('holds a docked card to the room between its edge and the area, so it scrolls and does not lie over it', () => {
    // A 100 px area in the middle band of a 360 x 510 canvas: a full card (400) would reach over it from either edge.
    const area = at(100, 240);
    render(float(area, { width: 360, height: 510 }));
    const s = put();
    const edge = screen.getByRole('dialog').getAttribute('data-docked');
    expect(edge).toBe('top');
    expect(num(s.top) + num(s.maxHeight)).toBeLessThanOrEqual(area.minY - 8);
    cleanup();
    // Low in the canvas: from the top there is room for the head, Move and its line only; the floor holds.
    const tight = at(100, 100, 60);
    render(float(tight, { width: 360, height: 300 }));
    expect(num(put().maxHeight)).toBeGreaterThanOrEqual(160);
  });

  it('chooses the edge by the area\'s middle: a tall area high on the canvas that ends low docks the card at the foot', () => {
    render(float({ minX: 50, maxX: 150, minY: 100, maxY: 450 }, phone, { move: armedMove() }));
    expect(screen.getByRole('dialog').getAttribute('data-docked')).toBe('bottom');
  });

  it('stands and docks inside what is uncovered on all four sides', () => {
    const cover = { top: 50, right: 30, bottom: 40, left: 100 };
    render(float(at(200, 100), { width: 900, height: 700 }, {}, { cover }));
    expect(rect()).toEqual({ left: 200, top: 208 });
    cleanup();
    // Low on the map it stands no lower than 8 px above what covers the foot.
    render(float(at(200, 550), { width: 900, height: 700 }, {}, { cover }));
    expect(rect().top + CARD.height).toBeLessThanOrEqual(700 - 40 - 8);
    expect(rect().top).toBeGreaterThanOrEqual(50 + 8);
    cleanup();
    // 490 wide with 130 of it covered is narrow: the card docks across the 360 that are left.
    render(float(at(200, 120), { width: 490, height: 690 }, {}, { cover }));
    const s = put();
    expect(num(s.left)).toBe(108);
    expect(num(s.width)).toBe(344);
    expect(num(s.bottom)).toBe(48);
  });

  it('does not dock on a canvas of 480 px or more', () => {
    render(float(at(100, 100), { width: DOCK_BELOW, height: 700 }, { move: armedMove() }));
    expect(screen.getByRole('dialog').getAttribute('data-docked')).toBeNull();
    expect(rect().top).toBe(208);
  });
});
