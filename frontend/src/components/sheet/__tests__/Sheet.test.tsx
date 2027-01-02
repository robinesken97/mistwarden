import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { TokenType } from '@/types';
import Sheet from '../Sheet';
import type { TabProps } from '../types';
import { aldric, bear, character, inForm } from './fixtures';

// The Attacks group asks the Item Library for its items: these renders have no query client.
vi.mock('@/components/character-sheets/fifth-edition/components/LibraryLink', async (original) => ({ ...(await original<object>()), useLinkedItems: () => ({ linked: [] }) }));

// Nor the Spell Library, for Place area in a row's menu.
vi.mock('@/hooks/queries', async (original) => ({ ...(await original<object>()), useCampaignSpellsQuery: () => ({ data: undefined }) }));

// The stub draws nothing; these two buttons are what it will have.
vi.mock('../states/FormSwitch', () => ({
  default: ({ onPage }: { onPage: (own: boolean) => void }) => (
    <>
      <button type="button" onClick={() => onPage(true)}>own page</button>
      <button type="button" onClick={() => onPage(false)}>form page</button>
    </>
  ),
}));

// What the other stubs are handed, and where they stand.
const roll = vi.hoisted(() => ({ seen: {} as Record<string, unknown> }));
vi.mock('../states/HeadDown', () => ({ default: (p: { roll: unknown }) => { roll.seen.down = p.roll; return <i data-stub="down" />; } }));
vi.mock('../states/FootStrips', () => ({ default: (p: { roll: unknown }) => { roll.seen.foot = p.roll; return <i data-stub="foot" />; } }));
vi.mock('../HitPointPanel', () => ({ default: () => <i data-stub="hp" /> }));
vi.mock('../SheetMenu', () => ({ default: (p: { core: unknown }) => { roll.seen.menu = p.core; return null; } }));

const opens = (key: string) => ({ openRow }: TabProps) => <button type="button" onClick={() => openRow.toggle(key)}>{openRow.key ?? 'none'}</button>;
const size = (el: Element, sizes: Record<string, number>) => Object.entries(sizes).forEach(([name, value]) => Object.defineProperty(el, name, { configurable: true, writable: true, value }));

describe('Sheet', () => {
  it('moves between the tabs by keyboard and keeps each tab\'s open row', () => {
    render(<Sheet character={character()} content={{ sheet: opens('a'), inventory: opens('b') }} />);
    fireEvent.click(screen.getByRole('button', { name: 'none' }));
    const first = screen.getByRole('tab', { name: 'Sheet' });
    fireEvent.keyDown(first, { key: 'ArrowRight' });
    expect(screen.getByRole('tab', { name: 'Inventory' }).getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Inventory' }));
    expect(screen.getByRole('tabpanel').getAttribute('aria-labelledby')).toBe(screen.getByRole('tab', { name: 'Inventory' }).id);
    fireEvent.click(screen.getByRole('button', { name: 'none' }));
    expect(screen.getByRole('button', { name: 'b' })).toBeTruthy();
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Inventory' }), { key: 'ArrowLeft' });
    expect(screen.getByRole('button', { name: 'a' })).toBeTruthy();
  });

  it('keeps an opened attack row open across a tab change', () => {
    render(<Sheet character={character()} />);
    const title = () => screen.getByRole('button', { name: 'Longsword' });
    fireEvent.click(title());
    fireEvent.click(screen.getByRole('tab', { name: 'Inventory' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Sheet' }));
    expect(title().getAttribute('aria-expanded')).toBe('true');
  });

  it('rolls a save on a press and counts the rings past three', () => {
    const onRoll = vi.fn();
    const many = { ...aldric, conditions: ['Deafened', 'Prone', 'Poisoned'] };
    render(<Sheet character={character(many)} onRoll={onRoll} />);
    expect(screen.getByRole('button', { name: '2 more effects' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Charisma saving throw/ }));
    expect(onRoll).toHaveBeenCalledWith('1d20+6', 'Charisma Save');
  });

  it('shrinks the head only where the body still scrolls, keeps each tab its scroll, and opens into the head', () => {
    const view = render(<Sheet character={character()} />);
    const shrunk = () => screen.queryByRole('button', { name: 'Show the whole head of Aldric' });
    const panel = screen.getByRole('tabpanel');
    size(view.container.querySelector('[data-sheet-head]')!, { offsetHeight: 200 });
    const scroll = (top: number, height: number) => {
      size(panel, { scrollTop: top, scrollHeight: height, clientHeight: 400 });
      fireEvent.scroll(panel);
    };
    // The body gains 140 px when the head shrinks: with less than that left to scroll it would jump straight back.
    scroll(50, 500);
    expect(shrunk()).toBeNull();
    scroll(50, 700);
    expect(shrunk()).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'Inventory' }));
    expect(panel.scrollTop).toBe(0);
    fireEvent.click(screen.getByRole('tab', { name: 'Sheet' }));
    expect(panel.scrollTop).toBe(50);
    fireEvent.click(shrunk()!);
    expect(document.activeElement).toBe(view.container.querySelector('[data-sheet-head]'));
    scroll(50, 700);
    scroll(0, 700);
    expect(shrunk()).toBeNull();
  });

  it('keeps the head whole on every tab in a form and with the hit point panel open, and shrinks it at 0 hit points', () => {
    const shrunk = () => screen.queryByRole('button', { name: /^Show the whole head/ });
    // A sheet lower than 800 px, where the other tabs start shrunk.
    const height = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(700);
    const show = (node: React.ReactElement) => {
      const view = render(node);
      fireEvent.click(screen.getByRole('tab', { name: 'Inventory' }));
      return view;
    };
    show(<Sheet character={character()} />).unmount();
    show(<Sheet character={character()} />);
    expect(shrunk()).toBeTruthy();
    cleanup();
    const view = show(<Sheet character={inForm()} form={bear} />);
    expect(shrunk()).toBeNull();
    const inForms = screen.getByRole('tabpanel');
    size(view.container.querySelector('[data-sheet-head]')!, { offsetHeight: 200 });
    size(inForms, { scrollTop: 50, scrollHeight: 2000 });
    fireEvent.scroll(inForms);
    expect(shrunk()).toBeNull();
    cleanup();
    // At 0 hit points it shrinks like any other, the state where the bar was (kleinfragen/frage-4).
    show(<Sheet character={character({ ...aldric, hp: { current: 0, maximum: 44 } })} />);
    expect(shrunk()).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Hit points 0, of 44, Dying' }).textContent).toBe('0 / 44Dying');
    cleanup();
    // The panel opened from the hit points stands in the head: scrolling must not take it away.
    render(<Sheet character={character()} live={{} as never} />);
    fireEvent.click(screen.getByRole('button', { name: /^Hit points/ }));
    const panel = screen.getByRole('tabpanel');
    size(panel, { scrollTop: 50, scrollHeight: 2000 });
    fireEvent.scroll(panel);
    expect(shrunk()).toBeNull();
    height.mockRestore();
  });

  it('is view only without a roller or live controls, and takes hit points only with them', () => {
    const view = render(<Sheet character={character()} />);
    expect(screen.getByText('View only')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Hit points/ })).toBeNull();
    view.rerender(<Sheet character={character()} live={{} as never} />);
    expect(screen.queryByText('View only')).toBeNull();
    expect(screen.getByRole('button', { name: /^Hit points/ })).toBeTruthy();
  });

  // jsdom lays nothing out: the classes are what hold the first line off the portrait's edge and break a long word.
  it('lines the first fact up with the portrait by its capitals and breaks a long word', () => {
    render(<Sheet character={character({ ...aldric, alignment: 'Lawful good', backstory: 'Raised.' })} />);
    expect(screen.getByText('Alignment').closest('dl')!.className).toContain('trim-start_cap_alphabetic');
    expect(screen.getByText('Raised.').className).toContain('break-words');
  });

  it('gives a viewer the notes as the Sheet tab\'s last group, never the GM\'s', () => {
    const own = { ...aldric, alignment: 'Lawful good', backstory: 'Raised by the order.', personality: { traits: 'Kind.' }, notes: 'SECRET notes', gmNotes: 'SECRET from the GM' };
    const view = render(<Sheet character={character(own)} />);
    const tab = screen.getByRole('tabpanel');
    for (const text of ['Biography', 'Lawful good', 'Raised by the order.', 'Kind.']) expect(tab.textContent).toContain(text);
    expect(document.body.textContent).not.toContain('SECRET');
    // With the live controls the notes stay in the "..." window.
    view.rerender(<Sheet character={character(own)} live={{} as never} />);
    expect(screen.getByRole('tabpanel').textContent).not.toContain('Raised by the order.');
  });

  it('hands the stubs what they need, the hit point panel under the hit points and the dying block', () => {
    const view = render(<Sheet character={character()} />);
    // The head's left side, which is no box of its own in this form.
    const head = view.container.querySelector('[data-sheet-head] > :first-child')!;
    const at = [...head.children].findIndex((el) => el.matches('[data-stub="hp"]'));
    // The dying block draws nothing on a standing character, so the panel is then directly under the hit points.
    expect(head.children[at - 1]!.matches('[data-stub="down"]')).toBe(true);
    expect(head.children[at - 2]!.textContent).toContain('38');
    expect(roll.seen.down).toHaveProperty('rollTest');
    expect(roll.seen.foot).toHaveProperty('rollTest');
    expect(roll.seen.menu).toHaveProperty('mods');
  });

  it('scrolls whole on a very low sheet, as a phone held sideways has it', () => {
    const height = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(312);
    const low = render(<Sheet character={character()} />);
    expect(low.container.querySelector('[data-sheet]')!.className).toContain('overflow-y-auto');
    expect(screen.getByRole('tabpanel').className).toContain('shrink-0');
    cleanup();
    height.mockReturnValue(700);
    expect(render(<Sheet character={character()} />).container.querySelector('[data-sheet]')!.className).not.toContain('overflow-y-auto');
    height.mockRestore();
  });

  it('carries the character\'s colour, and scrolls whole when the head cannot shrink', () => {
    const view = render(<Sheet character={character({ ...aldric, themeColor: '#336699' })} />);
    const root = view.container.querySelector<HTMLElement>('[data-sheet]')!;
    expect(root.style.getPropertyValue('--sheet-accent')).not.toBe('');
    expect(root.className).not.toContain('overflow-y-auto');
    view.rerender(<Sheet character={character({ ...aldric, hp: { current: 0, maximum: 44 } })} />);
    expect(root.className).toContain('overflow-y-auto');
    // Down, the body keeps a low floor, so that its fade stays above the question's strip at the foot.
    expect(screen.getByRole('tabpanel').className).toContain('min-h-12');
    view.rerender(<Sheet character={inForm()} form={bear} />);
    expect(screen.getByRole('tabpanel').className).toContain('min-h-48');
  });

  it('switches between the form and the own sheet, for that form only', () => {
    const sheet = (effectId?: string) => <Sheet character={inForm(effectId)} form={bear} live={{} as never} />;
    const view = render(sheet());
    const onForm = () => screen.queryByText('Human') === null;
    expect(onForm()).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'own page' }));
    expect(onForm()).toBe(false);
    // The own hit points wait while the form stands.
    expect(screen.queryByRole('button', { name: /^Hit points/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'form page' }));
    expect(onForm()).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'own page' }));
    view.rerender(sheet('e2'));
    expect(onForm()).toBe(true);
  });

  describe('with a picture over its head', () => {
    const portrait = { src: 'blob:map', own: 'blob:own', token: { type: TokenType.PLAYER, disposition: null }, gmView: false };
    const picture = (view: { container: Element }) => view.container.querySelector('.portrait-picture');
    const press = () => screen.queryByRole('button', { name: 'Show the picture of Aldric' });

    it('opens it whole, and keeps its mark while the head is shrunk', () => {
      const view = render(<Sheet character={character()} portrait={portrait} end={<i data-stub="fold" />} />);
      expect(press()).toBeTruthy();
      expect(view.container.querySelector('.portrait-buttons [data-stub="fold"]')).toBeTruthy();
      const panel = screen.getByRole('tabpanel');
      size(panel, { scrollTop: 50, scrollHeight: 2000, clientHeight: 400 });
      fireEvent.scroll(panel);
      expect(press()).toBeNull();
      expect(view.container.querySelector('[data-pictured]')).toBeTruthy();
    });

    it('has the plain head without one, with one that does not load, and on the wide page', () => {
      const view = render(<Sheet character={character()} portrait={portrait} />);
      // Once more without reading its pixels, then it is given up.
      fireEvent.error(picture(view)!);
      fireEvent.error(picture(view)!);
      expect([picture(view), view.container.querySelector('[data-pictured]')]).toEqual([null, null]);
      expect(screen.getByRole('heading', { name: 'Aldric' })).toBeTruthy();
      cleanup();
      expect(picture(render(<Sheet character={character()} portrait={{ ...portrait, src: undefined }} />))).toBeNull();
      cleanup();
      expect(picture(render(<Sheet character={character()} portrait={portrait} content={{ sheet: () => null, spells: () => null, effects: () => null }} wide />))).toBeNull();
    });

    it('follows the page shown in a changed form', () => {
      const view = render(<Sheet character={inForm()} form={bear} portrait={portrait} content={{ sheet: () => null }} />);
      expect(picture(view)?.getAttribute('src')).toBe('blob:map');
      fireEvent.click(screen.getByRole('button', { name: 'own page' }));
      expect(picture(view)?.getAttribute('src')).toBe('blob:own');
    });
  });
});
