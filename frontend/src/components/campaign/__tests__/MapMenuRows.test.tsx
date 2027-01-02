/**
 * The rows of the map's popover menus: what MapCanvasMenus.test.tsx does not
 * press, the arrow keys into and out of a submenu and its form on a touch
 * screen.
 */

import { useState } from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import MapMenuRows from '../MapMenuRows';
import { findCommand, submenuRows, type MenuItem } from '@/components/ui/menu';

const run = vi.fn();
const ITEMS: MenuItem[] = [
  { kind: 'command', id: 'edit', label: 'Edit', run },
  { kind: 'command', id: 'rotate', label: 'Rotate', children: [
    { id: 'left', label: 'Rotate Left', run, keepsOpen: true },
    { id: 'right', label: 'Rotate Right', run, keepsOpen: true },
  ] },
];

function Menu({ onClose }: { onClose: () => void }) {
  const [open, setOpen] = useState<string | null>(null);
  return <MapMenuRows items={ITEMS} onClose={onClose} openSubmenu={open} onToggleSubmenu={(id) => setOpen((o) => (o === id ? null : id))} />;
}

const button = (name: string) => screen.getByRole('menuitem', { name });

afterEach(() => { vi.unstubAllGlobals(); run.mockReset(); });

describe('MapMenuRows', () => {
  it('opens a submenu with ArrowRight, walks within it, and comes back with ArrowLeft', async () => {
    render(<Menu onClose={() => undefined} />);
    fireEvent.keyDown(button('Rotate'), { key: 'ArrowRight' });
    await waitFor(() => expect(button('Rotate Left')).toHaveFocus());

    fireEvent.keyDown(button('Rotate Left'), { key: 'ArrowUp' });
    expect(button('Rotate Right')).toHaveFocus();
    fireEvent.keyDown(button('Rotate Right'), { key: 'ArrowDown' });
    expect(button('Rotate Left')).toHaveFocus();

    fireEvent.keyDown(button('Rotate Left'), { key: 'ArrowLeft' });
    expect(screen.queryByRole('menuitem', { name: 'Rotate Left' })).toBeNull();
    expect(button('Rotate')).toHaveFocus();
  });

  it('keeps the menu open for a choice that says so, and closes it for a command', () => {
    const onClose = vi.fn();
    render(<Menu onClose={onClose} />);
    fireEvent.click(button('Rotate'));
    fireEvent.click(button('Rotate Right'));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(button('Edit'));
    expect(onClose).toHaveBeenCalledOnce();
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('opens beside its row with a mouse, and in place under it on a touch screen', () => {
    const { container, unmount } = render(<Menu onClose={() => undefined} />);
    fireEvent.click(button('Rotate'));
    expect(container.querySelector('[data-submenu]')).toHaveClass('absolute', 'left-full');
    unmount();

    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(pointer: coarse)', addEventListener: () => undefined, removeEventListener: () => undefined }));
    const touch = render(<Menu onClose={() => undefined} />);
    fireEvent.click(button('Rotate'));
    expect(touch.container.querySelector('[data-submenu]')).not.toHaveClass('absolute');
  });
});

describe('a submenu as rows', () => {
  it('rules before a choice that asks for one, never at the top', () => {
    const rows = submenuRows([{ id: 'a', label: 'A', run, rule: true }, { id: 'b', label: 'B', run }, { id: 'c', label: 'C', run, rule: true }]);
    expect(rows.map((r) => (r.kind === 'separator' ? '---' : r.id))).toEqual(['a', 'b', '---', 'c']);
  });

  it('is searched by findCommand', () => {
    expect(findCommand(ITEMS, 'right')?.label).toBe('Rotate Right');
    expect(findCommand(ITEMS, 'edit')?.label).toBe('Edit');
    expect(findCommand(ITEMS, 'gone')).toBeUndefined();
  });
});
