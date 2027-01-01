// Added for Mistwarden on 2027-01-01.
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { SpottedPair } from '@/types/encounters';
import { InitiativePromptCard, InitiativeWaitCard, SpottedCard } from '../EncounterCards';

const pair = (creature: string, character: string, hidden = false): SpottedPair => ({
  creature: { tokenId: creature, name: creature, hidden }, character: { tokenId: character, name: character }, creatureSees: true, characterSees: true, distanceFt: 30, isNew: false,
});

describe('SpottedCard', () => {
  it('sends what the DM left in, with the marks as they stand', () => {
    const onStart = vi.fn();
    render(<SpottedCard event={{ encounterId: 'e', mapId: 'm', pairs: [pair('Wolf', 'Aria'), pair('Ogre', 'Aria', true)], surprise: { surprised: ['Wolf'], unknown: ['Aria'] } }} onStart={onStart} onDismiss={vi.fn()} />);
    expect(screen.queryByRole('switch', { name: 'Ogre surprised' })).toBeNull();
    fireEvent.click(screen.getByText('Someone else'));
    fireEvent.click(screen.getByRole('switch', { name: 'Ogre surprised' }));
    fireEvent.click(screen.getByRole('switch', { name: 'Aria surprised' }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Wolf/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Roll initiative' }));
    expect(onStart).toHaveBeenCalledWith({ mapId: 'm', tokenIds: ['Ogre', 'Aria'], show: ['Ogre'], surprised: ['Ogre', 'Aria'] });
    fireEvent.click(screen.getByRole('checkbox', { name: /Ogre/ }));
    expect((screen.getByRole('button', { name: 'Roll initiative' }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('InitiativeWaitCard', () => {
  it('asks again only while somebody is missing and names what did not work', () => {
    const shared = { nameOf: (id: string) => id, playerOf: (id: string) => id, onRoll: vi.fn(), onAskAgain: vi.fn(), onStart: vi.fn() };
    const { rerender } = render(<InitiativeWaitCard {...shared} missing={[{ tokenId: 'Borin', mapId: 'm', name: 'Borin', userIds: [] }]} rolled={[]} failed={[{ step: 'show', tokenIds: ['Ogre'], error: 'Still under the fog' }]} />);
    expect(screen.getByText('Still under the fog.')).toBeTruthy();
    expect(screen.getByText('No player can roll')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Roll for Borin' }));
    expect(shared.onRoll).toHaveBeenCalledWith('Borin');
    rerender(<InitiativeWaitCard {...shared} missing={[]} rolled={[{ tokenId: 'Borin', name: 'Borin', userIds: [], value: 12 }]} failed={[]} />);
    expect(screen.queryByRole('button', { name: 'Ask again' })).toBeNull();
  });
});

describe('InitiativePromptCard', () => {
  const tokens = [{ tokenId: 'a', name: 'Aria' }, { tokenId: 'o', name: 'Owl' }];
  it('sends the typed total and lets the server roll the rest; nothing while a total is wrong', () => {
    const onRoll = vi.fn();
    render(<InitiativePromptCard tokens={tokens} atTable onRoll={onRoll} />);
    fireEvent.change(screen.getByLabelText('Total of Aria'), { target: { value: '1x' } });
    expect((screen.getByRole('button', { name: 'Roll the rest' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Total of Aria'), { target: { value: '17' } });
    fireEvent.click(screen.getByRole('button', { name: 'Roll the rest' }));
    expect(onRoll).toHaveBeenCalledWith([{ tokenId: 'a', typed: { total: 17 } }, { tokenId: 'o' }]);
  });
  it('has no field where the app rolls', () => {
    render(<InitiativePromptCard tokens={tokens} atTable={false} onRoll={vi.fn()} />);
    expect(screen.queryByRole('textbox')).toBeNull();
  });
});
