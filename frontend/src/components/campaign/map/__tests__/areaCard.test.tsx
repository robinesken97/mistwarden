// Added for Mistwarden on 2026-12-19.
/** The tapped area's card (map/AreaCard.tsx): what it shows and what it can still do, and Move's three looks. */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AreaCard, { AreaCardFloat, areaFactParts, areaTitle, DOCK_BELOW, type AreaCardProps } from '../AreaCard';
import type { Token } from '@/types';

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
    expect(text(SPHERE)).toBe('5 ft2d6 Fire');
    expect(text({ ...SPHERE, shape: 'line', sizeFt: 60, widthFt: null, damage: null, damageType: null, audience: 'GM' })).toBe('60 ft × 5 ftFireDM only');
    expect(text({ ...SPHERE, element: 'none', damage: '3d8', damageType: 'radiant' })).toBe('5 ft3d8 RadiantNone');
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

/** The card on a canvas of the given size, its area's box ending at `y`; layout is stood in for by a card of 336 x 400 (jsdom has none). */
describe('the card on the map', () => {
  const CARD = { width: 336, height: 400 };
  function stand() {
    Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, get() { return this.dataset?.docked ? Number.parseFloat(this.style.width) : CARD.width; } });
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get() { return CARD.height; } });
    class RO { constructor(private cb: () => void) {} observe() { this.cb(); } unobserve() {} disconnect() {} }
    vi.stubGlobal('ResizeObserver', RO);
  }
  const float = (at: { x: number; y: number }, bounds: { width: number; height: number }, over: Partial<AreaCardProps> = {}, extra: { bottomInset?: number; centreY?: number } = {}) => (
    <AreaCardFloat area={SPHERE} covers={[]} move={move()} onClose={() => undefined} at={at} bounds={bounds} {...extra} {...over} />
  );
  const put = () => screen.getByRole('dialog', { name: 'Spell area' }).style;
  const num = (v: string) => Number.parseFloat(v);
  beforeEach(stand);
  afterEach(() => {
    vi.unstubAllGlobals();
    // @ts-expect-error back to the prototype's own (jsdom) properties
    delete HTMLElement.prototype.offsetWidth;
    // @ts-expect-error see above
    delete HTMLElement.prototype.offsetHeight;
  });

  it('sits under its area, and stays 8 px inside the canvas at all four edges', () => {
    const bounds = { width: 800, height: 700 };
    const place = (at: { x: number; y: number }) => { const view = render(float(at, bounds)); const s = put(); const r = { left: num(s.left), top: num(s.top) }; view.unmount(); return r; };
    expect(place({ x: 100, y: 100 })).toEqual({ left: 100, top: 108 });
    expect(place({ x: -50, y: -50 })).toEqual({ left: 8, top: 8 });
    const right = place({ x: 790, y: 100 });
    expect(right.left).toBe(800 - CARD.width - 8);
    const bottom = place({ x: 100, y: 690 });
    expect(bottom.top).toBe(700 - CARD.height - 8);
    // A canvas smaller than the card: the card is held to canvas less margins and scrolls.
    render(float({ x: 10, y: 10 }, { width: 300, height: 300 }));
    const small = put();
    expect(num(small.maxWidth)).toBe(284);
    expect(num(small.maxHeight)).toBe(284);
    expect(num(small.left)).toBe(8);
    expect(num(small.top)).toBe(8);
  });

  const armedMove = () => move({ armed: true, ready: false, words: 'Tap or drag on the map to where it goes.' });

  it('docks across a narrow canvas to the edge farther from the area while armed: area high, card at the foot', () => {
    const bounds = { width: 360, height: 600 };
    render(float({ x: 100, y: 120 }, bounds, { move: armedMove() }, { bottomInset: 40 }));
    const s = put();
    expect(screen.getByRole('dialog').getAttribute('data-docked')).toBe('bottom');
    expect(num(s.left)).toBe(8);
    expect(num(s.width)).toBe(344);
    expect(num(s.bottom)).toBe(48);
    expect(s.top).toBe('');
  });

  it('docks to the top when the area is low, and does not move to the other edge while armed', () => {
    const bounds = { width: 360, height: 600 };
    const view = render(float({ x: 100, y: 500 }, bounds, { move: armedMove() }));
    expect(screen.getByRole('dialog').getAttribute('data-docked')).toBe('top');
    expect(num(put().top)).toBe(8);
    // The area's box moves to the middle of the other half (a pan, a pick that changes the picture): the card stays where it was.
    view.rerender(float({ x: 100, y: 100 }, bounds, { move: armedMove() }));
    expect(screen.getByRole('dialog').getAttribute('data-docked')).toBe('top');
    // Done or put away: back under the area, the latch gone.
    view.rerender(float({ x: 100, y: 100 }, bounds, { move: move() }));
    expect(screen.getByRole('dialog').getAttribute('data-docked')).toBeNull();
    expect(num(put().top)).toBe(108);
    // Armed again with the area high: the other edge now.
    view.rerender(float({ x: 100, y: 100 }, bounds, { move: armedMove() }));
    expect(screen.getByRole('dialog').getAttribute('data-docked')).toBe('bottom');
  });

  it('chooses the edge by the area\'s middle, not its foot: a tall area high on the canvas that ends low docks the card at the foot', () => {
    render(float({ x: 100, y: 450 }, { width: 360, height: 600 }, { move: armedMove() }, { centreY: 200 }));
    expect(screen.getByRole('dialog').getAttribute('data-docked')).toBe('bottom');
  });

  it('does not dock on a canvas of 480 px or more, and not while idle', () => {
    const { unmount } = render(float({ x: 100, y: 100 }, { width: DOCK_BELOW, height: 700 }, { move: armedMove() }));
    expect(screen.getByRole('dialog').getAttribute('data-docked')).toBeNull();
    expect(num(put().top)).toBe(108);
    unmount();
    render(float({ x: 100, y: 100 }, { width: 360, height: 700 }));
    expect(screen.getByRole('dialog').getAttribute('data-docked')).toBeNull();
  });
});
