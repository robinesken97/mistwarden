// Added for Mistwarden on 2027-01-01.
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { SpottedPair } from '@/types/encounters';
import { InitiativePromptCard, InitiativeWaitCard, SpottedCard, SpottedStrip } from '../EncounterCards';
import { wholeRowsClip, wholeRowsHeight, wholeRowsPad } from '../WholeRowsList';

const pair = (creature: string, character: string, hidden = false): SpottedPair => ({
  creature: { tokenId: creature, name: creature, hidden }, character: { tokenId: character, name: character }, creatureSees: true, characterSees: true, distanceFt: 30, isNew: false,
});

describe('SpottedCard', () => {
  it('sends what the DM left in, with the marks as they stand', () => {
    const onStart = vi.fn();
    render(<SpottedCard event={{ encounterId: 'e', mapId: 'm', pairs: [pair('Wolf', 'Aria'), pair('Ogre', 'Aria', true)], surprise: { surprised: ['Wolf'], unknown: ['Aria'] } }} onStart={onStart} onDismiss={vi.fn()} />);
    expect(screen.queryByRole('switch', { name: 'Ogre surprised' })).toBeNull();
    fireEvent.click(screen.getByText('Add someone surprised'));
    expect(screen.getAllByRole('switch').map((s) => s.getAttribute('aria-label'))).toEqual(['Aria surprised', 'Wolf surprised', 'Ogre surprised']);
    fireEvent.click(screen.getByRole('switch', { name: 'Ogre surprised' }));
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
    render(<SpottedStrip {...on} event={{ encounterId: 'e', mapId: 'm', pairs: [pair('Wolf', 'Aria'), pair('Ogre', 'Aria', true)], surprise: { surprised: ['Wolf'], unknown: ['Aria'] } }} />);
    expect(screen.getByText('Aria: you decide on surprise. Wolf would be surprised. Shows Ogre to the players and asks them to roll.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Roll initiative' }));
    expect(on.onStart).toHaveBeenCalledWith({ mapId: 'm', tokenIds: ['Wolf', 'Ogre', 'Aria'], show: ['Ogre'], surprised: ['Wolf'] });
    fireEvent.click(screen.getByRole('button', { name: 'Look' }));
    expect(on.onLook).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(on.onDismiss).toHaveBeenCalled();
  });
});

describe('InitiativeWaitCard', () => {
  it('rolls for a player, tries a failed part again and calls the fight off', () => {
    const on = { onRoll: vi.fn(), onRetry: vi.fn(), onCallOff: vi.fn(), onStart: vi.fn() };
    render(<InitiativeWaitCard {...on} nameOf={(id) => id} playerOf={(id) => id} missing={[{ tokenId: 'Borin', mapId: 'm', name: 'Borin', userIds: [] }]} rolled={[]} creatures={[{ tokenId: 'Wolf', name: 'Wolf', value: 15 }]} surprised={['Wolf']}
      failed={[{ step: 'show', tokenIds: ['Ogre'], error: 'Still under the fog: reveal the fog there to show it' }, { step: 'add', tokenIds: ['Rat'], error: 'No longer on the map' }]} />);
    expect(screen.getByText('In the fight, but the players do not see it.')).toBeTruthy();
    expect(screen.getByText('Wolf is surprised. Who has not rolled by the start acts last.')).toBeTruthy();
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
  const tokens = [{ tokenId: 'a', name: 'Aria' }, { tokenId: 'o', name: 'Owl' }];
  it('sends the typed total and lets the server roll the rest; nothing while a total is wrong', () => {
    const onRoll = vi.fn();
    render(<InitiativePromptCard tokens={tokens} onRoll={onRoll} onClose={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Roll for 2' })).toBeTruthy();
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
  it('adds blank under the last row so that the end starts with a whole row', () => {
    expect([[[65, 130, 195], 130], [[65, 130, 195], 100], [[65, 130], 200]].map(([ends, height]) => wholeRowsPad(ends as number[], height as number))).toEqual([0, 35, 0]);
  });
  it('clips the row cut at the lower edge, never one taller than the list', () => {
    expect([[0, 130], [65, 100], [0, 40]].map(([top, height]) => wholeRowsClip([65, 130, 195], top, height))).toEqual([0, 35, 0]);
  });
});
