// Added for Mistwarden on 2026-12-16.
/** The shared menu's check column, its action row, and what its search leaves (MenuPanel; the keys of a Select are Select.test.tsx). */
import { useRef, useState } from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { wholeRows } from '../anchorPanel';
import { MenuPanel, type MenuItem, type MenuPanelProps } from '../MenuPanel';

const ROLLS: MenuItem[] = ['Longsword', 'Dagger', 'Club', 'Mace', 'Spear', 'Sling', 'Javelin', 'Handaxe'].map((label) => ({ label, selected: false, value: '1d20' }));
const ACTION: MenuItem = { label: 'Add or edit rolls', selected: false, action: true };
const LOOK = { compact: true, search: { label: 'Search rolls', air: 12 } } as const;

function Menu({ onChoose = () => {}, ...props }: Partial<MenuPanelProps> & { items: MenuItem[] }) {
  const anchor = useRef<HTMLButtonElement>(null);
  const [active, setActive] = useState(-1);
  return (
    <>
      <button ref={anchor} type="button">Rolls</button>
      <MenuPanel id="m" anchor={anchor} active={active} onActive={setActive} onChoose={onChoose} aria-label="Rolls" {...props} />
    </>
  );
}

const columns = () => screen.getByRole('listbox').style.gridTemplateColumns;
const names = () => screen.queryAllByRole('option').map((o) => o.textContent);
const search = (text: string) => fireEvent.change(screen.getByRole('searchbox', { name: 'Search rolls' }), { target: { value: text } });
/** Whether a hairline stands right over the row. */
const ruled = (name: RegExp) => !!screen.getByRole('option', { name }).previousElementSibling?.className.includes('border-t');

afterEach(() => vi.restoreAllMocks());

describe('MenuPanel', () => {
  it('keeps a column for the check only where a row is or can be checked', () => {
    const { rerender } = render(<Menu items={ROLLS} />);
    expect(columns()).toBe('0px minmax(0px, 1fr) auto 0px');
    rerender(<Menu items={ROLLS.map((r, i) => ({ ...r, selected: i === 1 }))} />);
    expect(columns()).toBe('0px minmax(0px, 1fr) auto 1rem 0px');
    rerender(<Menu items={ROLLS} aria-multiselectable />);
    expect(columns()).toBe('0px minmax(0px, 1fr) auto 1rem 0px');
    rerender(<Menu items={[{ label: 'Rare', selected: true, color: 'red' }]} />);
    expect(columns()).toBe('0px 8px minmax(0px, 1fr) 1rem 0px');
  });

  it('draws a hairline over the action row, none over a choice, and none where the action is the only row', () => {
    const { rerender } = render(<Menu items={[...ROLLS, ACTION]} />);
    expect(ruled(/^Add or edit/)).toBe(true);
    expect(ruled(/^Handaxe/)).toBe(false);
    rerender(<Menu items={[ACTION]} />);
    expect(ruled(/^Add or edit/)).toBe(false);
  });

  it('keeps the action row while a search hides rows, alone when nothing fits, in reach of the keys', () => {
    const onChoose = vi.fn();
    render(<Menu items={[...ROLLS, ACTION]} look={LOOK} onChoose={onChoose} />);
    search('dag');
    expect(names()).toEqual(['Dagger1d20', 'Add or edit rolls']);
    expect(ruled(/^Add or edit/)).toBe(true);
    search('zzz');
    expect(names()).toEqual(['Add or edit rolls']);
    expect(ruled(/^Add or edit/)).toBe(false);
    const field = screen.getByRole('searchbox');
    fireEvent.keyDown(field, { key: 'ArrowDown' });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(onChoose).toHaveBeenCalledWith(8);
  });

  it('does not count the action row for the search field, nor for a group that has no row left', () => {
    const { rerender } = render(<Menu items={[...ROLLS.slice(1), ACTION]} look={LOOK} />);
    expect(screen.queryByRole('searchbox')).toBeNull();
    rerender(<Menu items={[{ label: 'Weapons', selected: false, head: true }, ...ROLLS, ACTION]} look={LOOK} />);
    search('add');
    expect(names()).toEqual(['Add or edit rolls']);
  });

  it('keeps the first row as far from the search field as from a line after it, and 8 px where rows follow', () => {
    const first = () => screen.getAllByRole('option')[0]!.className;
    const { rerender } = render(<Menu items={ROLLS} look={LOOK} />);
    expect(first()).toMatch(/(^| )mt-2( |$)/);
    rerender(<Menu items={[{ label: 'All', selected: true }, ...ROLLS.map((r) => ({ ...r, group: 'Weapons' }))]} look={LOOK} />);
    expect(first()).toContain('mt-[calc(var(--grp-line)');
    expect(first()).not.toMatch(/(^| )mt-2( |$)/);
  });

  it('stands 8 px over its trigger where there is no room below, by its drawn height (the border counts)', () => {
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(200);
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const menu = this.getAttribute('role') === 'listbox';
      return DOMRect.fromRect({ x: 20, y: menu ? 0 : 700, width: 120, height: menu ? 202 : 40 });
    });
    render(<Menu items={ROLLS} />);
    expect(screen.getByRole('listbox').style.top).toBe('490px');
  });
});

describe('wholeRows', () => {
  it('ends a menu that scrolls under a whole row, and leaves the height where no row fits', () => {
    expect(wholeRows([40, 80, 120], 110, 7)).toBe(87);
    expect(wholeRows([40, 80, 120], 127, 7)).toBe(127);
    expect(wholeRows([40], 30, 7)).toBe(30);
  });
});

describe('a menu that scrolls or has group heads', () => {
  const menu = () => screen.getByRole('listbox');

  it('scrolls the row the keys are on clear of the 48 px fade', () => {
    render(<Menu items={ROLLS} />);
    expect(menu()).toHaveClass('scroll-py-12');
  });

  it('fades the foot of a two-column menu that has more under it', () => {
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(400);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(100);
    render(<Menu items={ROLLS} columns={2} />);
    // The fade lies over the panel: a mask on the panel would make its own surface see-through.
    expect(document.querySelector('[data-menu-fade="end"]')).toBeInTheDocument();
    expect(document.querySelector('[data-menu-fade="start"]')).not.toBeInTheDocument();
    expect(menu().className).not.toContain('mask-image');
    expect(menu()).toHaveClass('scroll-py-12');
  });

  it('starts a row fill under a group head below the head on a touch screen, the row still 44 px', () => {
    const { rerender } = render(<Menu items={ROLLS.map((r) => ({ ...r, group: 'Weapons' }))} look={{ compact: true }} />);
    expect(screen.getByRole('option', { name: /^Club/ })).toHaveClass('pointer-coarse:border-y-6', 'pointer-coarse:py-0', 'pointer-coarse:min-h-11', 'pointer-coarse:bg-clip-padding');
    rerender(<Menu items={ROLLS} look={{ compact: true }} />);
    expect(screen.getByRole('option', { name: /^Club/ })).not.toHaveClass('pointer-coarse:border-y-6');
  });

  it('lets a name with no tag run on through the tags\' column', () => {
    render(<Menu items={[{ label: 'Pond by the road', hint: 'Last used', selected: true }, { label: 'Camp under the pines', selected: false }]} />);
    expect(screen.getByText('Camp under the pines')).toHaveClass('col-span-2');
    expect(screen.getByText('Pond by the road')).not.toHaveClass('col-span-2');
  });
});
