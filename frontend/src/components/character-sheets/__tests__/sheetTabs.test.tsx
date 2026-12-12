/**
 * The tab bars of the tabbed sheets.
 *
 * The 5E sheet and editor, the Fantasy d20 editor and the Horror d100
 * sheet and editor each wrote the same bar, a row of six or five tabs
 * that never wrapped inside a sheet that clips what overflows it. The 5E and
 * Fantasy d20 bars need about 810 and 850 px, so on a phone, and on an iPad held
 * upright, the last tabs were cut off and a finger could not reach them. All
 * five now draw one SheetTabs, which wraps onto a second row, or a third, where
 * the bar is too narrow; on a desktop it is one row as before. The open tab
 * is underlined in the header colour and labelled in the theme's text colour.
 *
 * The bar was buttons with the open one marked `aria-current`, so a screen
 * reader heard no tabs and the arrow keys did nothing. It is a row of tabs
 * now (`tablist`, `tab`, `aria-selected`) over the sheet's body as their
 * panel: the arrows open the tab before or after, Home and End the first and
 * the last, and Tab goes from the open tab into the sheet.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Swords, Target } from 'lucide-react';
import { SheetTabs, sheetTabPanel, type SheetTab } from '../SheetTabs';
import { FifthEditionCharacterView } from '../fifth-edition/FifthEditionCharacterView';
import { FifthEditionCharacterEditor } from '../fifth-edition/FifthEditionCharacterEditor';
import { FantasyD20CharacterEditor } from '../fantasy-d20/FantasyD20CharacterEditor';
import { HorrorD100CharacterView } from '../horror-d100/HorrorD100CharacterView';
import { HorrorD100CharacterEditor } from '../horror-d100/HorrorD100CharacterEditor';
import { fifthEditionCharacter } from '../fifth-edition/__tests__/fifthEditionFixture';
import { fantasyD20Character } from '../fantasy-d20/__tests__/fantasyD20Fixture';
import { horrorD100Character } from '../horror-d100/__tests__/sheetFixture';

vi.mock('@/hooks/queries', () => ({ useServerConfigQuery: () => ({ data: undefined }) }));

const noop = () => Promise.resolve();
const classes = (element: Element | null) => (element?.getAttribute('class') ?? '').split(/\s+/).filter(Boolean);

// The underlined bar wraps; the 5E editor's boxed one is two or three to a row
// and one row of equal tabs where its own width has room (a container query,
// on the wrapper around it), whatever the screen's width. The 5E sheet's is a
// row of two text tabs, Overview and Spells, over a thin rule.
const WRAPS = ['flex', 'flex-wrap', 'gap-1'];
const BOXED = ['grid', 'grid-cols-2'];
const SHEET = ['flex', 'flex-wrap', 'border-b'];

describe.each([
  ['the 5E sheet', () => render(<FifthEditionCharacterView character={fifthEditionCharacter()} />), 2, SHEET],
  ['the 5E editor', () => render(<FifthEditionCharacterEditor character={fifthEditionCharacter()} onSave={noop} onCancel={vi.fn()} />), 6, BOXED],
  ['the Fantasy d20 editor', () => render(<FantasyD20CharacterEditor character={fantasyD20Character()} onSave={noop} onCancel={vi.fn()} />), 6, WRAPS],
  ['the Horror d100 sheet', () => render(<HorrorD100CharacterView character={horrorD100Character()} />), 5, WRAPS],
  ['the Horror d100 editor', () => render(<HorrorD100CharacterEditor character={horrorD100Character()} onSave={noop} onCancel={vi.fn()} />), 5, WRAPS],
])('%s', (_name, show, count, layout) => {
  it('draws its tabs with the shared bar, every row reachable', () => {
    const { container } = show();
    const bars = container.querySelectorAll('[data-sheet-tabs]');
    expect(bars).toHaveLength(1);
    expect(classes(bars[0])).toEqual(expect.arrayContaining(layout));
    expect(classes(bars[0])).not.toContain('space-x-1');
    if (layout === BOXED) {
      expect(classes(bars[0].parentElement)).toContain('@container');
      expect(classes(bars[0]).filter((c) => c.endsWith(':grid-flow-col'))).toHaveLength(1);
      expect(classes(bars[0]).find((c) => c.endsWith(':grid-flow-col'))).toMatch(/^@min-\[\d+rem\]:/);
      for (const tab of bars[0].querySelectorAll('[role=tab]')) {
        expect(classes(tab)).toContain('min-h-11');
        // A label wider than its tab overflows rather than wrapping to two lines.
        expect(classes(tab.querySelector('span'))).toContain('whitespace-nowrap');
      }
    }
    expect(bars[0]).toHaveAttribute('role', 'tablist');
    expect(bars[0].querySelectorAll('[role=tab]')).toHaveLength(count);
  });

  it('is a row of tabs over the sheet as their panel, and the arrows open the next', () => {
    show();
    const tabs = screen.getAllByRole('tab');
    const open = tabs.filter((tab) => tab.getAttribute('aria-selected') === 'true');
    expect(open).toHaveLength(1);
    expect(open[0]).toBe(tabs[0]);
    expect(screen.getByRole('tabpanel', { name: tabs[0].textContent ?? '' })).toBeInTheDocument();

    fireEvent.keyDown(tabs[0], { key: 'ArrowRight' });
    const next = screen.getAllByRole('tab')[1];
    expect(next).toHaveAttribute('aria-selected', 'true');
    expect(next).toHaveFocus();
    expect(screen.getByRole('tabpanel', { name: next.textContent ?? '' })).toBeInTheDocument();
  });
});

describe('SheetTabs', () => {
  type Id = 'stats' | 'combat';
  const TABS: SheetTab<Id>[] = [
    { id: 'stats', label: 'Stats & Skills', icon: Target },
    { id: 'combat', label: 'Combat', icon: Swords },
  ];

  const bar = (props: Partial<{ active: Id; onSelect: (id: Id) => void }> = {}) => (
    <SheetTabs id="sheet" tabs={TABS} active={props.active ?? 'stats'} onSelect={props.onSelect ?? vi.fn()} underline="#123456" />
  );

  it('opens the tab that is pressed', async () => {
    const onSelect = vi.fn();
    render(bar({ onSelect }));
    await userEvent.click(screen.getByRole('tab', { name: 'Combat' }));
    expect(onSelect).toHaveBeenCalledWith('combat');
  });

  it('underlines the open tab in the header colour and labels it in the theme text', () => {
    render(bar({ active: 'combat' }));
    const open = screen.getByRole('tab', { name: 'Combat' });
    expect(open).toHaveStyle({ borderBottomColor: '#123456' });
    expect(open).toHaveClass('text-ink', 'border-b-2');
    expect(open).toHaveAttribute('aria-selected', 'true');
    const closed = screen.getByRole('tab', { name: 'Stats & Skills' });
    expect(closed).toHaveClass('text-ink-secondary');
    expect(closed).toHaveAttribute('aria-selected', 'false');
  });

  it('is one stop for Tab, on the open tab, and names the panel it controls', () => {
    render(bar({ active: 'combat' }));
    expect(screen.getByRole('tablist')).toHaveAccessibleName('Sheet sections');
    expect(screen.getByRole('tab', { name: 'Combat' })).toHaveAttribute('tabindex', '0');
    expect(screen.getByRole('tab', { name: 'Stats & Skills' })).toHaveAttribute('tabindex', '-1');
    for (const tab of screen.getAllByRole('tab')) expect(tab).toHaveAttribute('aria-controls', 'sheet-panel');
    expect(sheetTabPanel('sheet', 'combat')).toEqual({ role: 'tabpanel', id: 'sheet-panel', 'aria-labelledby': 'sheet-tab-combat' });
  });

  it('opens the tab before or after on an arrow, round the ends, and the first or last on Home or End', () => {
    const onSelect = vi.fn();
    render(bar({ onSelect }));
    const stats = screen.getByRole('tab', { name: 'Stats & Skills' });
    fireEvent.keyDown(stats, { key: 'ArrowLeft' });
    expect(onSelect).toHaveBeenLastCalledWith('combat');
    expect(screen.getByRole('tab', { name: 'Combat' })).toHaveFocus();
    fireEvent.keyDown(stats, { key: 'End' });
    expect(onSelect).toHaveBeenLastCalledWith('combat');
    fireEvent.keyDown(stats, { key: 'Home' });
    expect(onSelect).toHaveBeenLastCalledWith('stats');
    onSelect.mockClear();
    fireEvent.keyDown(stats, { key: 'Enter' });
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('never submits a form it is in', () => {
    render(bar());
    for (const tab of screen.getAllByRole('tab')) expect(tab).toHaveAttribute('type', 'button');
  });
});

describe('the sheets', () => {
  const SOURCES = import.meta.glob(['/src/components/character-sheets/**/*.tsx', '!/src/**/__tests__/**'], {
    query: '?raw',
    import: 'default',
    eager: true,
  }) as Record<string, string>;

  it('are read, so the check is looking at the right files', () => {
    expect(Object.keys(SOURCES).length).toBeGreaterThan(20);
  });

  // One bar, so a change to it reaches every sheet; a copy would drift.
  it('write the tab bar only in SheetTabs', () => {
    const copies = Object.entries(SOURCES)
      .filter(([file, source]) => !file.endsWith('/SheetTabs.tsx') && /border-b-2 border-ink\/10 bg-ink\/5/.test(source))
      .map(([file]) => file);
    expect(copies).toEqual([]);
  });
});

describe("the 5E sheet's two tabs", () => {
  const caster = () => fifthEditionCharacter({
    spellcasting: {
      ability: 'Intelligence',
      cantrips: ['Light'],
      slots: { '1': { total: 4, expended: 1 }, '2': { total: 2, expended: 2 } },
      spells: [{ name: 'Sleep', level: 1, prepared: true, ritual: false, concentration: false }],
    },
  });

  it('are Overview and Spells, the old Combat, Inventory, Features and Biography gone', () => {
    render(<FifthEditionCharacterView character={caster()} />);
    expect(screen.getAllByRole('tab').map((tab) => tab.getAttribute('id')?.replace(/^.*-tab-/, ''))).toEqual(['overview', 'spells']);
    for (const old of [/Combat/, /Inventory/, /Features/, /Biography/]) expect(screen.queryByRole('tab', { name: old })).toBeNull();
  });

  it('count the spells on the Spells tab, and show the slots left in a strip of their own on either tab', () => {
    render(<FifthEditionCharacterView character={caster()} />);
    expect(screen.getByRole('tab', { name: /^Spells/ })).toHaveTextContent(/^Spells2$/);
    const first = screen.getByRole('img', { name: 'Level 1 slots: 3 of 4 left' });
    // A chip: the gem with the level, then a pip per slot, filled while the slot is left and a ring once spent.
    expect(first).toHaveTextContent('1');
    const pips = [...first.querySelectorAll('span[aria-hidden]')];
    expect(pips.map((p) => p.className.includes('bg-(--sheet-accent)'))).toEqual([true, true, true, false]);
    // The gem is filled while a slot of its level is left, an outline once none is.
    const gem = (name: string) => screen.getByRole('img', { name }).querySelector('path')!.getAttribute('class');
    expect(gem('Level 1 slots: 3 of 4 left')).toContain('fill-(--sheet-accent)');
    expect(gem('Level 2 slots: 0 of 2 left')).toContain('fill-none');
    fireEvent.click(screen.getByRole('tab', { name: /^Spells/ }));
    expect(document.querySelector('[data-slot-strip]')).not.toBeNull();
  });

  it('lays the chips out in three equal columns up to 60 rem and in one left-aligned row of natural widths from there, at any count', () => {
    const nine = Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8, 9].map((l) => [String(l), { total: 4, expended: l % 2 }]));
    render(<FifthEditionCharacterView character={fifthEditionCharacter({ spellcasting: { ability: 'intelligence', slots: nine, spells: [] } })} />);
    const strip = document.querySelector('[data-slot-strip]')!;
    // Under the tabs, a row of its own, the same structure at every width.
    expect(strip.parentElement!.className).not.toContain('grid-cols-[minmax(0,1fr)_auto]');
    const chips = strip.querySelector('[role=group]')!;
    expect(chips.className.split(' ')).toEqual(expect.arrayContaining(['grid', 'grid-cols-3', 'gap-2', '@min-[60rem]:flex', '@min-[60rem]:flex-nowrap']));
    expect(chips.className).not.toContain('justify-between');
    expect(strip.querySelectorAll('[data-slot-chip]')).toHaveLength(9);
    for (const chip of strip.querySelectorAll('[data-slot-chip]')) {
      expect(chip.className.split(' ')).toEqual(expect.arrayContaining(['h-11', 'rounded-full', 'border', 'justify-start']));
      expect(chip.querySelectorAll('span[aria-hidden]')).toHaveLength(4);
    }
  });

  it('leave the count off for a character who casts nothing', () => {
    render(<FifthEditionCharacterView character={fifthEditionCharacter()} />);
    expect(screen.getByRole('tab', { name: /^Spells/ })).toHaveTextContent(/^Spells$/);
    fireEvent.click(screen.getByRole('tab', { name: /^Spells/ }));
    expect(screen.getByText('This character is not a spellcaster')).toBeInTheDocument();
  });

  it('put the skills, inventory, actions, features and senses on the Overview', () => {
    render(<FifthEditionCharacterView character={caster()} />);
    for (const heading of ['All Skills', 'Inventory', 'Actions', 'Features & Traits', 'Proficiencies & Senses']) {
      expect(screen.getByRole('heading', { name: new RegExp(`^${heading}`) })).toBeInTheDocument();
    }
  });

  it('keep the death saves above them, shown on either tab', () => {
    render(<FifthEditionCharacterView character={caster()} />);
    const saves = screen.getByRole('heading', { name: 'Death Saves' });
    expect(saves.compareDocumentPosition(screen.getByRole('tablist')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: /^Spells/ }));
    expect(screen.getByRole('heading', { name: 'Death Saves' })).toBeInTheDocument();
    expect(screen.getAllByRole('img', { name: /of 3$/ })).toHaveLength(2);
  });
});
