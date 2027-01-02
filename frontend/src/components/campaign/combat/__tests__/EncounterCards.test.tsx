// Added for Mistwarden on 2027-01-01.
import { useState, type ComponentProps } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { SpottedPair } from '@/types/encounters';
import { LayoutProvider } from '@/contexts/LayoutContext';
import { useTableChrome } from '@/stores/tableChromeStore';
import { NO_CHANGES } from '@/utils/encounterCard';
import { InitiativePromptCard, InitiativeWaitCard, SpottedCard, SpottedStrip } from '../EncounterCards';
import WholeRowsList, { wholeRowsClip, wholeRowsHeight, wholeRowsLine, wholeRowsPad } from '../WholeRowsList';

const pair = (creature: string, character: string, hidden = false): SpottedPair => ({
  creature: { tokenId: creature, name: creature, hidden }, character: { tokenId: character, name: character }, creatureSees: true, characterSees: true, distanceFt: 30, isNew: false,
});

function Card(props: Omit<ComponentProps<typeof SpottedCard>, 'changes' | 'onChange'>) {
  const [changes, setChanges] = useState(NO_CHANGES);
  return <SpottedCard {...props} changes={changes} onChange={setChanges} />;
}

describe('SpottedCard', () => {
  it('sends what the DM left in, with the marks as they stand', () => {
    const onStart = vi.fn();
    render(<Card event={{ encounterId: 'e', mapId: 'm', pairs: [pair('Wolf', 'Aria'), pair('Ogre', 'Aria', true)], surprise: { surprised: ['Wolf'], unknown: ['Aria'] }, surpriseWhy: [] }} nobody="" onStart={onStart} onDismiss={vi.fn()} />);
    expect(screen.queryByRole('switch', { name: 'Ogre surprised' })).toBeNull();
    fireEvent.click(screen.getByText('Add someone surprised'));
    expect(screen.getAllByRole('switch').map((s) => s.getAttribute('aria-label'))).toEqual(['Wolf surprised', 'Ogre surprised']);
    fireEvent.click(screen.getByRole('switch', { name: 'Ogre surprised' }));
    // What the server cannot say: nothing chosen yet, then a no, which the switch in its place turns into a yes.
    expect(screen.getByText('You decide')).toBeTruthy();
    expect(screen.getByText('Anyone still undecided is not surprised.')).toBeTruthy();
    // The server's reason stays with whom it judged; the DM's own mark is told apart, and the group counts both.
    expect(screen.getByText('Aria: you decide on surprise. Wolf notices no opponent and would be surprised. With your changes, Ogre would be surprised.')).toBeTruthy();
    expect(screen.getByText('Surprised', { selector: '.group-head *' }).closest('.group-head')!.textContent).toBe('Surprised2');
    expect(screen.getAllByRole('radio').map((b) => b.getAttribute('aria-checked'))).toEqual(['false', 'false']);
    fireEvent.click(screen.getByRole('radio', { name: 'Not surprised' }));
    // All is answered: it stands with the surprised, first, and is counted there once it is a yes.
    const head = () => screen.getByText('Surprised', { selector: '.group-head *' }).closest('.group-head')!.textContent;
    expect([screen.queryByText('You decide'), head()]).toEqual([null, 'Surprised2']);
    expect(document.activeElement).toBe(screen.getByRole('switch', { name: 'Aria surprised', checked: false }));
    fireEvent.click(screen.getByRole('switch', { name: 'Aria surprised' }));
    expect([head(), screen.getAllByRole('switch').map((s) => s.getAttribute('aria-label'))]).toEqual(['Surprised3', ['Aria surprised', 'Wolf surprised', 'Ogre surprised']]);
    expect(screen.queryByText('1 of 2 creatures')).toBeNull();
    fireEvent.click(screen.getByRole('checkbox', { name: /Wolf/ }));
    expect(screen.getByText('1 of 2 creatures').parentElement!.textContent).toBe('1 of 2 creatures join.');
    fireEvent.click(screen.getByRole('button', { name: 'Roll initiative' }));
    expect(onStart).toHaveBeenCalledWith({ mapId: 'm', tokenIds: ['Ogre', 'Aria'], show: ['Ogre'], surprised: ['Ogre', 'Aria'] });
    fireEvent.click(screen.getByRole('checkbox', { name: /Ogre/ }));
    expect((screen.getByRole('button', { name: 'Roll initiative' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('No creature').parentElement!.textContent).toBe('No creature joins.');
  });

  it('says what Dismiss does where no tooltip can', () => {
    const card = <Card event={{ encounterId: 'e', mapId: 'm', pairs: [pair('Ogre', 'Aria', true)], surprise: { surprised: [], unknown: [] }, surpriseWhy: [] }} nobody="" onStart={vi.fn()} onDismiss={vi.fn()} />;
    const { unmount } = render(card);
    expect(screen.queryByText(/Dismiss closes this/)).toBeNull();
    unmount();
    render(<LayoutProvider compact layout="phone">{card}</LayoutProvider>);
    expect(screen.getByText('Roll initiative shows Ogre to the players. Dismiss closes this until they meet again.')).toBeTruthy();
  });
});

describe('SpottedStrip', () => {
  it('says what the press shows, starts with all as the server holds them, or opens the card', () => {
    const on = { onStart: vi.fn(), onDismiss: vi.fn(), onLook: vi.fn() };
    render(<SpottedStrip {...on} event={{ encounterId: 'e', mapId: 'm', pairs: [pair('Wolf', 'Aria'), pair('Ogre', 'Aria', true)], surprise: { surprised: ['Wolf'], unknown: ['Aria'] }, surpriseWhy: [] }} nobody="" />);
    expect(screen.getByText('Aria: you decide on surprise. Wolf would be surprised. Roll initiative shows Ogre to the players.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Roll initiative' }));
    expect(on.onStart).toHaveBeenCalledWith({ mapId: 'm', tokenIds: ['Wolf', 'Ogre', 'Aria'], show: ['Ogre'], surprised: ['Wolf'] });
    fireEvent.click(screen.getByRole('button', { name: 'Look' }));
    expect(on.onLook).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(on.onDismiss).toHaveBeenCalled();
  });
  it('adds them to a fight that runs', () => {
    render(<SpottedStrip event={{ encounterId: 'e', mapId: 'm', duringFight: true, pairs: [pair('Wolf', 'Aria')], surprise: { surprised: [], unknown: [] }, surpriseWhy: [] }} nobody="Nobody rolled Stealth, so nobody is surprised." onStart={vi.fn()} onDismiss={vi.fn()} onLook={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Add to the fight' })).toBeTruthy();
    expect(screen.getByText('Nobody rolled Stealth, so nobody is surprised. Add to the fight rolls their initiative.')).toBeTruthy();
  });
});

describe('SpottedStrip with little room', () => {
  const px = (at: Record<string, (text: string) => number>) => {
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) { return 20 * (Object.entries(at).find(([cls]) => this.classList.contains(cls))?.[1](this.textContent ?? '') ?? 0); });
    vi.spyOn(window, 'getComputedStyle').mockReturnValue({ lineHeight: '20px' } as CSSStyleDeclaration);
  };
  afterEach(() => vi.restoreAllMocks());
  it('counts the characters where their names wrap, and keeps the surprise rather than whom the press shows', () => {
    const words = (width: number, wholeParty = false) => {
      const lines = (text: string) => Math.ceil(text.length / width);
      px({ 'row-title': lines, 'row-line': lines });
      const { container, unmount } = render(<SpottedStrip wholeParty={wholeParty} event={{ encounterId: 'e', mapId: 'm', pairs: [pair('Wolf', 'Aria'), pair('Ogre', 'Borin', true), pair('Spy', 'Aria', true)], surprise: { surprised: ['Wolf', 'Ogre', 'Spy'], unknown: [] }, surpriseWhy: [] }} nobody="" onStart={vi.fn()} onDismiss={vi.fn()} onLook={vi.fn()} />);
      const said = ['.row-title', '.row-line'].map((at) => container.querySelector(at)?.textContent);
      unmount();
      return said;
    };
    const why = 'All 3 notice no opponent and would be surprised.';
    expect(words(110)).toEqual(['3 creatures meet Aria and Borin.', `${why} Roll initiative shows Ogre and Spy to the players.`]);
    // Whom the press shows is not worth a second line.
    expect(words(60)).toEqual(['3 creatures meet Aria and Borin.', why]);
    expect(words(31)).toEqual(['3 creatures meet 2 characters.', why]);
    expect(words(26)).toEqual(['3 creatures meet 2 characters.', 'All 3 would be surprised.']);
    // "The party" only where all of it was met.
    expect(words(26, true)[0]).toBe('3 creatures meet the party.');
  });
});

describe('SpottedStrip on a phone', () => {
  it('is one line while a panel stands in front of it, and a press opens the card', () => {
    const onLook = vi.fn();
    render(<LayoutProvider compact layout="phone"><SpottedStrip event={{ encounterId: 'e', mapId: 'm', pairs: [pair('Wolf', 'Aria')], surprise: { surprised: [], unknown: [] }, surpriseWhy: [] }} nobody="" onStart={vi.fn()} onDismiss={vi.fn()} onLook={onLook} /></LayoutProvider>);
    act(() => useTableChrome.setState({ sheetUp: true }));
    expect(screen.getAllByRole('button')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: /^Open: Encounter/ }));
    expect(onLook).toHaveBeenCalledOnce();
    act(() => useTableChrome.setState({ sheetUp: false }));
    expect(screen.getByRole('button', { name: 'Roll initiative' })).toBeTruthy();
  });
  const say = (surprise: { surprised: string[]; unknown: string[] }, hidden = true) => {
    const { container, unmount } = render(<LayoutProvider compact layout="phone"><SpottedStrip event={{ encounterId: 'e', mapId: 'm', pairs: [pair('Wolf', 'Aria'), pair('Ogre', 'Aria', hidden)], surprise, surpriseWhy: [] }} nobody="Nobody rolled Stealth, so nobody is surprised." onStart={vi.fn()} onDismiss={vi.fn()} onLook={vi.fn()} /></LayoutProvider>);
    const line = container.querySelector('.row-line')?.textContent;
    unmount();
    return line;
  };
  it('says on surprise and why, and whom the press shows where it shows somebody', () => {
    expect([say({ surprised: ['Wolf'], unknown: [] }), say({ surprised: [], unknown: [] }, false)]).toEqual([
      'Wolf notices no opponent and would be surprised. Roll initiative shows Ogre to the players.', 'Nobody rolled Stealth, so nobody is surprised.',
    ]);
  });
});

describe('InitiativeWaitCard', () => {
  it('rolls for a player, tries a failed part again and calls it off', () => {
    const on = { onRoll: vi.fn(), onRetry: vi.fn(), onCallOff: vi.fn(), onStart: vi.fn() };
    render(<InitiativeWaitCard {...on} nameOf={(id) => id} playerOf={(id) => id} missing={[{ tokenId: 'Borin', mapId: 'm', name: 'Borin', userIds: [] }]} rolled={[]} creatures={[{ tokenId: 'Wolf', name: 'Wolf', value: 15 }]} surprised={['Wolf', 'Bat']} judged={['Wolf']}
      failed={[{ step: 'show', tokenIds: ['Ogre'], error: 'Still under the fog: reveal the fog there to show it' }, { step: 'add', tokenIds: ['Rat'], error: 'No longer on the map' }]} />);
    expect(screen.getByText('In combat, but the players do not see it.')).toBeTruthy();
    expect(screen.getByText('Wolf noticed no opponent and is surprised. Bat is surprised. Anyone who has not rolled when combat starts acts last.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Rolled/, expanded: false }));
    expect(screen.getByText('15')).toBeTruthy();
    expect(screen.getByText('Surprised')).toBeTruthy();
    expect(screen.getByText('No player can roll')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Try again for Rat' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Try again for Ogre' }));
    expect(on.onRetry).toHaveBeenCalledWith('show', 'Ogre');
    fireEvent.click(screen.getByRole('button', { name: 'Roll for Borin' }));
    expect(on.onRoll).toHaveBeenCalledWith('Borin');
    fireEvent.click(screen.getByRole('button', { name: 'Call it off' }));
    expect(on.onCallOff).toHaveBeenCalled();
  });
});

describe('InitiativePromptCard', () => {
  const tokens = [{ tokenId: 'a', name: 'Aria', adds: 'Bonus +0' }, { tokenId: 'o', name: 'Owl', adds: 'No bonus' }];
  it('sends the typed total and lets the server roll the rest; nothing while a total is wrong', () => {
    const onRoll = vi.fn();
    render(<InitiativePromptCard tokens={tokens} onRoll={onRoll} onClose={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Roll for 2' })).toBeTruthy();
    expect([screen.getByText('Bonus +0'), screen.getByText('No bonus')]).toHaveLength(2);
    fireEvent.change(screen.getByLabelText('Total of Aria'), { target: { value: '1x' } });
    expect((screen.getByRole('button', { name: 'Roll for 1' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Total of Aria'), { target: { value: '17' } });
    fireEvent.click(screen.getByRole('button', { name: 'Use 17, roll for 1' }));
    expect(onRoll).toHaveBeenCalledWith([{ tokenId: 'a', typed: { total: 17 } }, { tokenId: 'o' }]);
  });
  it('asks only for what has not rolled, and closes once all have', () => {
    const onRoll = vi.fn(), onClose = vi.fn();
    const { rerender } = render(<InitiativePromptCard tokens={[{ ...tokens[0], value: 17 }, tokens[1]]} onRoll={onRoll} onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: 'Roll for 1' }));
    expect(onRoll).toHaveBeenCalledWith([{ tokenId: 'o' }]);
    rerender(<InitiativePromptCard tokens={tokens.map((t) => ({ ...t, value: 9 }))} onRoll={onRoll} onClose={onClose} />);
    expect(screen.queryByRole('textbox')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalled();
  });
});

describe('WholeRowsList', () => {
  it('settles where only the last air is cut, though its own line takes more room than that', () => {
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) { return this.parentElement?.querySelector(':scope > li + li:not([hidden])') ? 105 : 150; });
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(160);
    render(<ul><WholeRowsList><div className="row" /></WholeRowsList></ul>);
    expect(screen.getByText('More below')).toBeInTheDocument();
    vi.restoreAllMocks();
  });
  it('fades the one row left over, but not where only its air is cut', () => {
    const fadedWith = (all: number) => {
      vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(150);
      vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(all);
      const { container, unmount } = render(<ul><WholeRowsList><div className="row" /></WholeRowsList></ul>);
      const faded = container.querySelector('[data-scroll]')!.className.includes('mask-image');
      unmount();
      vi.restoreAllMocks();
      return faded;
    };
    expect([162, 163].map(fadedWith)).toEqual([false, true]);
  });

  it('closes up under its last whole row once the scroll rests, and stands still until then', () => {
    vi.useFakeTimers();
    // Four rows of 65 px in a list that has room for 150, 45 of it the line "More below".
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) { return this.dataset.scroll ? parseFloat(this.style.maxHeight) || 150 : 0; });
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(300);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) { return (this.dataset.at ? { top: Number(this.dataset.at), bottom: Number(this.dataset.at) + Number(this.dataset.tall) } : { top: 0, bottom: 0 }) as DOMRect; });
    const row = (at: number, tall: number) => <div key={at} className="row" data-at={at} data-tall={tall} />;
    const { container } = render(<ul><WholeRowsList>{[row(0, 50), row(50, 50), row(100, 80), row(180, 120)]}</WholeRowsList></ul>);
    const list = container.querySelector<HTMLElement>('[data-scroll]')!;
    expect([list.style.maxHeight, list.style.marginBottom]).toEqual(['100px', '']);
    const to = (top: number) => { list.scrollTop = top; for (const r of list.querySelectorAll<HTMLElement>('.row')) r.dataset.at = String(Number(r.dataset.from ??= r.dataset.at) - top); fireEvent.scroll(list); };
    to(100);
    expect([list.style.marginBottom, list.style.clipPath]).toEqual(['', 'inset(0px 0px 21px)']);
    act(() => vi.advanceTimersByTime(200));
    expect([list.style.marginBottom, list.style.clipPath]).toEqual(['-20px', 'inset(0px 0px 21px)']);
    // Scrolled back, what was closed up stays cut until the list rests again.
    to(0);
    expect([list.style.marginBottom, list.style.clipPath]).toEqual(['-20px', 'inset(0px 0px 21px)']);
    act(() => vi.advanceTimersByTime(200));
    expect([list.style.marginBottom, list.style.clipPath]).toEqual(['', '']);
    vi.restoreAllMocks();
    vi.useRealTimers();
  });
  it('ends the list under the last row that fits whole, at least under the first', () => {
    expect([200, 130, 129, 40].map((room) => wholeRowsHeight([65, 130, 195], room))).toEqual([195, 130, 65, 65]);
  });
  it('has the line for more only where at least two rows stay hidden', () => {
    expect([150, 129, 40].map((room) => wholeRowsLine([65, 130, 195], room))).toEqual([false, true, true]);
  });
  it('adds blank under the last row so that the end starts with a whole row', () => {
    const at = (starts: number[], ends: number[], height: number) => wholeRowsPad(starts, ends, height);
    expect([130, 100, 200].map((height) => at([0, 65, 130], [65, 130, 195], height))).toEqual([0, 35, 0]);
    // 5 px of a row's own blank may go, and under a head the row itself will do.
    expect([at([0, 65, 130], [65, 130, 195], 125), at([40, 105], [105, 170], 135)]).toEqual([0, 5]);
    // Everything fits, the height only rounded down.
    expect(at([77, 142], [142, 207.2], 207)).toBe(0);
  });
  it('clips the row cut at the lower edge, never one taller than the list', () => {
    expect([[0, 130], [65, 100], [0, 40]].map(([top, height]) => wholeRowsClip([65, 130, 195], top, height))).toEqual([0, 35, 0]);
  });
});
