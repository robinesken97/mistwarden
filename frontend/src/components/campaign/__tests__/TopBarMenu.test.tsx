import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Eye } from 'lucide-react';
import TopBarMenu, { MenuRow } from '../TopBarMenu';

const show = (sheet = false) => {
  const onSelect = vi.fn();
  const { container } = render(
    <TopBarMenu label="View" icon={Eye} sheet={sheet}><MenuRow label="Markers" keepOpen onSelect={onSelect} /><MenuRow label="Tour" onSelect={onSelect} /></TopBarMenu>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'View' }));
  return { container, onSelect };
};
const press = (el: Element) => { fireEvent.pointerDown(el); fireEvent.click(el); };

describe('TopBarMenu', () => {
  it.each([false, true])('draws its list on the body, over the cards on the map, and counts a press in it as its own (sheet: %s)', async (sheet) => {
    const { container, onSelect } = show(sheet);
    const list = screen.getByRole('group', { name: 'View' });
    expect(container).not.toContainElement(list);
    // The tour's offer would lie over it, and makes way (ToastContainer).
    expect(document.body.hasAttribute('data-window-open')).toBe(true);
    press(screen.getByRole('button', { name: 'Markers' }));
    expect(list).toBeInTheDocument();
    press(screen.getByRole('button', { name: 'Tour' }));
    expect(onSelect).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(list).not.toBeInTheDocument());
    await waitFor(() => expect(document.body.hasAttribute('data-window-open')).toBe(false));
  });

  it('closes on a press outside it, and on Escape with the keys back on its button', () => {
    show();
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole('group', { name: 'View' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'View' }));
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(screen.queryByRole('group', { name: 'View' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'View' })).toHaveFocus();
  });

  it('stays flush with its button, no wider than the page beside it', () => {
    const page = vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(390);
    const at = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ bottom: 56, left: 238, right: 282 } as DOMRect);
    render(<TopBarMenu label="Undo" icon={Eye} align="right"><MenuRow label="Goblin moved" onSelect={vi.fn()} /></TopBarMenu>);
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    const { right, maxWidth } = screen.getByRole('group', { name: 'Undo' }).style;
    expect([right, maxWidth]).toEqual(['108px', '274px']);
    for (const spy of [page, at]) spy.mockRestore();
  });
});
