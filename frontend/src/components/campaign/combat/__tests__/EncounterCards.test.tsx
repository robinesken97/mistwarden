// Added for Mistwarden on 2027-01-01.
import { useState, type ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { SpottedPair } from '@/types/encounters';
import { LayoutProvider } from '@/contexts/LayoutContext';
import { useTableChrome } from '@/stores/tableChromeStore';
import { NO_CHANGES } from '@/utils/encounterCard';
import { InitiativePromptCard, InitiativeWaitCard, SpottedCard, SpottedStrip } from '../EncounterCards';
import { wholeRowsClip, wholeRowsHeight, wholeRowsLine, wholeRowsPad } from '../WholeRowsList';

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
    expect(screen.getAllByRole('radio').map((b) => b.getAttribute('aria-checked'))).toEqual(['false', 'false']);
    fireEvent.click(screen.getByRole('radio', { name: 'Not surprised' }));
    expect(screen.getByText('Not surprised.')).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole('switch', { name: 'Aria surprised', checked: false }));
    fireEvent.click(screen.getByRole('switch', { name: 'Aria surprised' }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Wolf/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Roll initiative' }));
    expect(onStart).toHaveBeenCalledWith({ mapId: 'm', tokenIds: ['Ogre', 'Aria'], show: ['Ogre'], surprised: ['Ogre', 'Aria'] });
    fireEvent.click(screen.getByRole('checkbox', { name: /Ogre/ }));
    expect((screen.getByRole('button', { name: 'Roll initiative' }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('SpottedStrip', () => {
  it('says what the press shows, starts with all as the server holds them, or opens the card', () => {
    const on = { onStart: vi.fn(), onDismiss: vi.fn(), onLook: vi.fn() };
    render(<SpottedStrip {...on} event={{ encounterId: 'e', mapId: 'm', pairs: [pair('Wolf', 'Aria'), pair('Ogre', 'Aria', true)], surprise: { surprised: ['Wolf'], unknown: ['Aria'] }, surpriseWhy: [] }} nobody="" />);
    expect(screen.getByText('Aria: you decide on surprise. Anyone still undecided is not surprised. Rolling initiative reveals Ogre to the players.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Roll initiative' }));
    expect(on.onStart).toHaveBeenCalledWith({ mapId: 'm', tokenIds: ['Wolf', 'Ogre', 'Aria'], show: ['Ogre'], surprised: ['Wolf'] });
    fireEvent.click(screen.getByRole('button', { name: 'Look' }));
    expect(on.onLook).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(on.onDismiss).toHaveBeenCalled();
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
      'Wolf notices no opponent and would be surprised. Rolling initiative reveals Ogre to the players.', 'Nobody rolled Stealth, so nobody is surprised.',
    ]);
  });
});

describe('InitiativeWaitCard', () => {
  it('rolls for a player, tries a failed part again and calls the fight off', () => {
    const on = { onRoll: vi.fn(), onRetry: vi.fn(), onCallOff: vi.fn(), onStart: vi.fn() };
    render(<InitiativeWaitCard {...on} nameOf={(id) => id} playerOf={(id) => id} missing={[{ tokenId: 'Borin', mapId: 'm', name: 'Borin', userIds: [] }]} rolled={[]} creatures={[{ tokenId: 'Wolf', name: 'Wolf', value: 15 }]} surprised={['Wolf']}
      failed={[{ step: 'show', tokenIds: ['Ogre'], error: 'Still under the fog: reveal the fog there to show it' }, { step: 'add', tokenIds: ['Rat'], error: 'No longer on the map' }]} />);
    expect(screen.getByText('In the fight, but the players do not see it.')).toBeTruthy();
    expect(screen.getByText('Wolf is surprised. Anyone who has not rolled when combat starts acts last.')).toBeTruthy();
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
  const tokens = [{ tokenId: 'a', name: 'Aria', bonus: '+0' }, { tokenId: 'o', name: 'Owl' }];
  it('sends the typed total and lets the server roll the rest; nothing while a total is wrong', () => {
    const onRoll = vi.fn();
    render(<InitiativePromptCard tokens={tokens} onRoll={onRoll} onClose={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Roll for 2' })).toBeTruthy();
    expect([screen.getByText('Bonus +0'), screen.getByText('Bonus not known')]).toHaveLength(2);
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
