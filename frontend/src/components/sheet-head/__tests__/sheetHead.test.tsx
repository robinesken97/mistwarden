// Added for Mistwarden on 2026-12-22.
import { it, expect, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { BookOpen, Sparkles, User } from 'lucide-react';
import { sheetTabPanel } from '@/components/character-sheets/SheetTabs';
import HeadAbilities from '../HeadAbilities';
import HeadFacts from '../HeadFacts';
import HeadHitPoints from '../HeadHitPoints';
import HeadName from '../HeadName';
import HeadShrunk from '../HeadShrunk';
import HeadState from '../HeadState';
import HeadTabs from '../HeadTabs';
import HeadTurn from '../HeadTurn';
import { turnFields } from '../turnState';

const one = { left: 1 };
const fresh = { action: one, bonus: one, reaction: one, movement: { left: 30 } };
const words = (turn: Parameters<typeof turnFields>[0]) => turnFields(turn).map(({ word, used, badge, said }) => [word, used, badge, said]);

it('words one left, more than one, a part of an Attack action, none left and the feet', () => {
  expect(words(fresh)).toEqual([
    ['Action', false, undefined, 'Action: 1 left'],
    ['Bonus', false, undefined, 'Bonus action: 1 left'],
    ['Reaction', false, undefined, 'Reaction: 1 left'],
    ['30 ft', false, undefined, 'Movement: 30 ft left'],
  ]);
  expect(words({ action: { left: 2 }, bonus: { left: 0 }, reaction: { left: 0, label: '1 attack' }, movement: { left: 0 } })).toEqual([
    ['Action', false, '2', 'Action: 2 left'],
    ['Bonus', true, undefined, 'Bonus action: used'],
    ['1 attack', false, undefined, 'Reaction: 1 attack left'],
    ['0 ft', true, undefined, 'Movement: used'],
  ]);
  expect(words({ action: { left: 1, label: '1 attack', extra: 1 }, bonus: one, reaction: one })[0])
    .toEqual(['1 attack', false, '+1', 'Action: 1 attack left, and 1 more']);
});

it('leaves movement out without the rule and says an unknown speed in the owner’s words', () => {
  expect(turnFields({ action: one, bonus: one, reaction: one })).toHaveLength(3);
  expect(words({ ...fresh, movement: { left: null, label: 'Moved 15 ft' } })[3])
    .toEqual(['Moved 15', false, undefined, 'Movement: Moved 15 ft']);
  expect(turnFields({ ...fresh, movement: { left: null, label: 'Moved 15 ft' } })[3].tail).toBe(' ft');
});

it('opens the owner’s menu for the field pressed and runs its command', () => {
  const run = vi.fn();
  const menu = vi.fn(() => [{ kind: 'command' as const, id: 'dash', label: 'Dash', run }]);
  render(<HeadTurn turn={fresh} menu={menu} />);
  const movement = screen.getByRole('button', { name: 'Movement: 30 ft left' });
  expect(movement).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(movement);
  expect(menu).toHaveBeenCalledWith('movement');
  expect(movement).toHaveAttribute('aria-expanded', 'true');
  fireEvent.click(screen.getByRole('button', { name: 'Dash' }));
  expect(run).toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: 'Dash' })).toBeNull();
  expect(movement).toHaveAttribute('aria-expanded', 'false');
});

it('closes the menu by its own field', () => {
  render(<HeadTurn turn={fresh} menu={() => [{ kind: 'command', id: 'use', label: 'Use', run: () => {} }]} />);
  const action = screen.getByRole('button', { name: 'Action: 1 left' });
  fireEvent.click(action);
  fireEvent.mouseDown(action);
  fireEvent.click(action);
  expect(screen.queryByRole('button', { name: 'Use' })).toBeNull();
});

it('cannot be pressed without a menu (view only)', () => {
  render(<HeadTurn turn={fresh} />);
  expect(screen.queryByRole('button')).toBeNull();
  expect(screen.getByRole('group', { name: 'Reaction: 1 left' })).toBeInTheDocument();
});

it('names hit points with temporary points and the state, and is a button only with a callback', () => {
  const onPress = vi.fn();
  const { rerender } = render(<HeadHitPoints current={38} max={44} temp={5} onPress={onPress} />);
  fireEvent.click(screen.getByRole('button', { name: 'Hit points 38, 5 temporary, of 44' }));
  expect(onPress).toHaveBeenCalled();
  rerender(<HeadHitPoints current={0} max={44} word="Dying" />);
  expect(screen.queryByRole('button')).toBeNull();
  expect(screen.getByRole('img', { name: 'Hit points 0, of 44, Dying' })).toBeInTheDocument();
});

it('spreads what the owner gives onto each value’s button, and shows bare values without it', () => {
  const press = vi.fn();
  const roll = { 'data-sheet-roll': '', onClick: press };
  render(
    <>
      <HeadFacts facts={[{ id: 'ac', figure: 18, word: 'AC', icon: null, buttonProps: roll }, { id: 'speed', figure: 30, word: 'Speed', icon: null }]} />
      <HeadAbilities
        abilities={[{ ability: 'strength', modifier: '+4', score: 18, buttonProps: roll }]}
        saves={[
          { ability: 'strength', bonus: '+4', proficient: true, buttonProps: roll },
          { ability: 'dexterity', bonus: '+0', fail: true, buttonProps: roll },
          { ability: 'charisma', bonus: '+6' },
        ]}
      />
    </>,
  );
  for (const name of ['AC 18', 'Strength check +4, score 18', 'Strength saving throw +4, proficient', 'Dexterity saving throw fails']) {
    const button = screen.getByRole('button', { name });
    expect(button).toHaveAttribute('data-sheet-roll');
    fireEvent.click(button);
  }
  expect(press).toHaveBeenCalledTimes(4);
  expect(screen.getAllByRole('button')).toHaveLength(4);
  expect(screen.getByRole('group', { name: 'Speed 30' })).toBeInTheDocument();
  expect(screen.getByRole('group', { name: 'Charisma saving throw +6' })).toHaveTextContent('+6');
  expect(screen.getByRole('button', { name: 'Dexterity saving throw fails' })).toHaveTextContent('Fail');
});

it('keeps the faded tile under a dead character’s saves, which cannot be pressed', () => {
  render(<HeadAbilities saves={[{ ability: 'strength', bonus: '+4', proficient: true, dim: true }, { ability: 'charisma', bonus: '+6' }]} />);
  expect(screen.getByRole('group', { name: 'Strength saving throw +4, proficient' })).toHaveClass('bg-fill/42', 'text-ink-muted');
  expect(screen.getByRole('group', { name: 'Charisma saving throw +6' }).className).not.toContain('bg-');
});

it('is a button for a state ring only with a callback', () => {
  const onClick = vi.fn();
  const { rerender } = render(<HeadState label="Unconscious" tone="harm" onClick={onClick}>Zz</HeadState>);
  fireEvent.click(screen.getByRole('button', { name: 'Unconscious' }));
  expect(onClick).toHaveBeenCalled();
  rerender(<HeadState label="Unconscious" tone="harm">Zz</HeadState>);
  expect(screen.queryByRole('button')).toBeNull();
  expect(screen.getByRole('img', { name: 'Unconscious' })).toBeInTheDocument();
  expect(screen.getByRole('img', { name: 'Unconscious' })).toHaveClass('border-ring-harm', 'text-ring-harm');
});

it('leaves out the maximum and its bar where it is unknown', () => {
  const { container } = render(<><HeadHitPoints current={12} /><HeadShrunk name="Aldric" hp={{ current: 7 }} onOpen={() => {}} /></>);
  expect(screen.getByRole('img', { name: 'Hit points 12' })).toBeInTheDocument();
  expect(screen.getByRole('img', { name: 'Hit points 7' })).toBeInTheDocument();
  expect(container.textContent).not.toMatch(/\/|undefined/);
  expect(screen.queryByRole('progressbar')).toBeNull();
});

it('says the state at 0 hit points where the bar is', () => {
  render(<HeadShrunk name="Maren of the Marsh" hp={{ current: 0, max: 31, word: 'Dying' }} onOpen={() => {}} />);
  expect(screen.getByRole('img', { name: 'Hit points 0, of 31, Dying' }).textContent).toBe('0 / 31Dying');
  expect(screen.queryByRole('progressbar')).toBeNull();
});

it('leaves out what a viewer has no numbers for', () => {
  const { container } = render(<><HeadName name="Stranger" type={[]} /><HeadAbilities /></>);
  expect(container).toHaveTextContent(/^Stranger$/);
});

function Tabs() {
  const [active, setActive] = useState<'sheet' | 'spells' | 'effects'>('sheet');
  return (
    <>
      <HeadTabs id="t" active={active} onSelect={setActive} tabs={[{ id: 'sheet', label: 'Sheet', icon: User }, { id: 'spells', label: 'Spells', icon: BookOpen }, { id: 'effects', label: 'Effects', icon: Sparkles, badge: 4 }]} />
      <div {...sheetTabPanel('t', active)}>body</div>
    </>
  );
}

it('moves between tabs by keyboard and labels the panel with the active one', () => {
  render(<Tabs />);
  const list = screen.getByRole('tablist');
  const [sheet, spells, effects] = within(list).getAllByRole('tab');
  expect(effects).toHaveAccessibleName('Effects, 4');
  expect(screen.getByRole('tabpanel')).toHaveAccessibleName('Sheet');
  sheet.focus();
  fireEvent.keyDown(sheet, { key: 'ArrowRight' });
  expect(spells).toHaveFocus();
  expect(spells).toHaveAttribute('aria-selected', 'true');
  expect(screen.getByRole('tabpanel')).toHaveAccessibleName('Spells');
  expect(sheet).toHaveAttribute('tabindex', '-1');
  fireEvent.keyDown(spells, { key: 'End' });
  expect(effects).toHaveFocus();
  expect(effects).toHaveAttribute('aria-controls', screen.getByRole('tabpanel').id);
});

it('puts a tab’s count on the symbol’s corner, and after the word where both share a line', () => {
  const tabs = [{ id: 'effects', label: 'Effects', icon: Sparkles, badge: 6 }];
  const { rerender } = render(<HeadTabs id="t" active="effects" onSelect={() => {}} tabs={tabs} />);
  expect(screen.getByRole('tab', { name: 'Effects, 6' }).textContent).toBe('6Effects');
  rerender(<HeadTabs id="t" active="effects" onSelect={() => {}} tabs={tabs} flat />);
  expect(screen.getByRole('tab', { name: 'Effects, 6' }).textContent).toBe('Effects6');
});

it('cuts a tab’s symbol as if it were new once the page is turned', () => {
  const svgs = SVGElement.prototype as SVGElement & { getBBox?: () => DOMRect };
  Object.defineProperty(svgs, 'getBBox', { configurable: true, value: () => ({ x: 5, y: 3, width: 14, height: 18 }) });
  Object.defineProperty(SVGElement.prototype, 'viewBox', { configurable: true, get(this: SVGElement) {
    const [x, y, width, height] = this.getAttribute('viewBox')!.split(' ').map(Number);
    return { baseVal: { x, y, width, height } };
  } });
  try {
    const tabs = [{ id: 'sheet', label: 'Sheet', icon: User }];
    const bar = (flat: boolean) => <HeadTabs id="t" active="sheet" onSelect={() => {}} tabs={tabs} flat={flat} />;
    const box = (root: HTMLElement) => { const svg = root.querySelector('svg')!; return [svg.getAttribute('viewBox'), svg.style.width, svg.style.height]; };
    const fresh = render(bar(true));
    const want = box(fresh.container);
    fresh.unmount();
    const turned = render(bar(false));
    turned.rerender(bar(true));
    expect(box(turned.container)).toEqual(want);
  } finally {
    delete svgs.getBBox;
    delete (SVGElement.prototype as { viewBox?: unknown }).viewBox;
  }
});

it('draws the line under the active tab alone, which is the one a screen reader hears as selected', () => {
  const tabs = [{ id: 'sheet', label: 'Sheet', icon: User }, { id: 'spells', label: 'Spells', icon: BookOpen }];
  const { rerender } = render(<HeadTabs id="t" active="sheet" onSelect={() => {}} tabs={tabs} />);
  const lined = () => screen.getAllByRole('tab').filter((tab) => tab.className.includes('after:bg-brand-ink')).map((tab) => tab.textContent);
  expect(screen.getByRole('tab', { selected: true })).toHaveTextContent('Sheet');
  expect(lined()).toEqual(['Sheet']);
  rerender(<HeadTabs id="t" active="spells" onSelect={() => {}} tabs={tabs} />);
  expect(screen.getByRole('tab', { selected: true })).toHaveTextContent('Spells');
  expect(lined()).toEqual(['Spells']);
});

it('gives each of a phone’s two rows its hairline, and only a bar that wraps', () => {
  const tabs = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((id) => ({ id, label: id, icon: User }));
  const { rerender } = render(<HeadTabs id="t" active="a" onSelect={() => {}} tabs={tabs} wrap />);
  const bar = screen.getByRole('tablist');
  expect(bar).toHaveClass('border-b', 'max-sm:grid-cols-4!', 'max-sm:before:bg-hairline', 'max-sm:before:top-15.5');
  // The first row's line lies where its tabs end.
  for (const tab of screen.getAllByRole('tab')) expect(tab).toHaveClass('h-15.5');
  rerender(<HeadTabs id="t" active="a" onSelect={() => {}} tabs={tabs} />);
  expect(bar).not.toHaveClass('max-sm:before:bg-hairline');
});

it('opens the full head from the shrunk one, keeps its end button its own, and names every part', () => {
  const onOpen = vi.fn();
  const end = vi.fn();
  render(<HeadShrunk name="Aldric" hp={{ current: 38, max: 44, temp: 5 }} ac={18} turn={{ ...fresh, action: { left: 0 } }} onOpen={onOpen} end={<button type="button" onClick={end}>Menu</button>} />);
  fireEvent.click(screen.getByRole('button', { name: 'Menu' }));
  expect(onOpen).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Show the whole head of Aldric' }));
  expect(onOpen).toHaveBeenCalledTimes(1);
  // The tour rings the hit points in either head.
  const hp = document.querySelector('[data-tour="sheet-hp"]')!;
  expect(hp).toHaveTextContent('38 +5 / 44');
  fireEvent.click(hp);
  expect(onOpen).toHaveBeenCalledTimes(2);
  for (const name of ['Hit points 38, 5 temporary, of 44', 'Armor Class 18', 'Action: used', 'Movement: 30 ft left']) {
    expect(screen.getByRole('img', { name })).toBeInTheDocument();
  }
});

it('keeps the shrunk head\'s own button above the one that opens the head', () => {
  render(<HeadShrunk name="Ogre" onOpen={() => {}} end={<button type="button">Close</button>} creature />);
  // The opening button is positioned and comes first, so whatever is to be pressed over it has to be positioned too.
  expect(screen.getByRole('button', { name: 'Show the whole head of Ogre' })).toHaveClass('absolute');
  expect(screen.getByRole('button', { name: 'Close' }).parentElement).toHaveClass('relative', 'pointer-events-auto');
});

it('shows no turn symbols outside a fight', () => {
  render(<HeadShrunk name="Aldric" onOpen={() => {}} />);
  expect(screen.queryByRole('img', { name: /Action/ })).toBeNull();
});

it('lets a type line that cannot stand beside the buttons run full width under them', () => {
  const sizes = [
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(120),
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(350),
  ];
  const line = () => screen.getByText('Rogue 2').closest('.parts-line')!.className;
  const { rerender } = render(<HeadName name="Ilse" type={['Rogue 2']} buttons={<button type="button">More</button>} />);
  expect(line()).not.toContain('col-span-2');
  rerender(<HeadName name="Ilse" type={['Rogue 2', 'Wizard 3', 'chaotic good']} buttons={<button type="button">More</button>} />);
  expect(line()).toContain('col-span-2');
  sizes.forEach((spy) => spy.mockRestore());
});

it('raises the action’s count with its neighbours’, not on its own and not beside "1 attack"', () => {
  const raised = (turn: Parameters<typeof HeadTurn>[0]['turn']) => {
    const { container, unmount } = render(<HeadTurn turn={turn} />);
    const found = [...container.querySelectorAll('[data-turn-badge]')].map((b) => b.className.includes(':absolute'));
    unmount();
    return found;
  };
  const two = { left: 2 };
  expect(raised({ action: two, bonus: two, reaction: two })).toEqual([true, true, true]);
  expect(raised({ action: two, bonus: one, reaction: one })).toEqual([false]);
  expect(raised({ action: { left: 1, label: '1 attack', extra: 1 }, bonus: two, reaction: one })).toEqual([false, true]);
});

it('gives a name that does not fit beside the figures its own line, the figures under it', () => {
  const head = () => render(<HeadShrunk name="Seraphina" hp={{ current: 7 }} onOpen={() => {}} />).container.querySelector('[data-head-shrunk]')!;
  expect(head()).toHaveClass('py-2');
  // jsdom lays nothing out: the figures report themselves under the name.
  const top = vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (this: HTMLElement) { return this.hasAttribute('data-shrunk-figures') ? 40 : 0; });
  expect(head()).toHaveClass('pt-4');
  expect(head().querySelector('[data-shrunk-figures]')).toHaveClass('h-2.5');
  top.mockRestore();
});

it('takes the same width for the buttons in both layouts, so the measured answer stays (it swapped in every frame)', () => {
  const rem = (classes: string, pattern: RegExp) => Number(classes.match(pattern)?.[1] ?? 0) * 4;
  const slotWidth = (slot: Element) => {
    const sized = [...slot.querySelectorAll('span')].map((span) => span.className).join(' ');
    return (rem(sized, /_button\]:size-([\d.]+)!/) || 32) + 2 * rem(sized, /_button\]:mx-([\d.]+)/);
  };
  const measures: (() => void)[] = [];
  vi.stubGlobal('ResizeObserver', class { constructor(run: () => void) { measures.push(run); } observe() {} disconnect() {} });
  const width = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
    return this.matches('[data-head-slot]') ? slotWidth(this) : this.matches('.library-row-parts > *') ? 100 : 0;
  });
  // A 100 px part, 8 px of air and a 32 px button take 140 px. At 139 a 28 px button alone would fit again.
  let room = 139;
  const client = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => room);
  const { container } = render(<HeadName name="Aldric" type={['Human']} buttons={<button type="button">Close</button>} />);
  const wide = () => container.querySelector('[data-head-slot]')!.className.includes('row-span-2') === false;
  const again = () => act(() => measures[measures.length - 1]());
  expect(wide()).toBe(true);
  again();
  expect(wide()).toBe(true);
  room = 140;
  again();
  expect(wide()).toBe(false);
  width.mockRestore();
  client.mockRestore();
  vi.unstubAllGlobals();
});
