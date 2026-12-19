// Added for Mistwarden on 2026-12-19.
/** The tapped area's card (map/AreaCard.tsx): what it shows and what it can still do, and Move's three looks. */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AreaCard, { areaFactParts, areaTitle, type AreaCardProps } from '../AreaCard';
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
});
