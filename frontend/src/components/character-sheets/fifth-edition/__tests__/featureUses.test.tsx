// Added for Mistwarden on 2026-12-06.
/** A feature's uses on the sheet: a pill in its row, a button for an editor (a tap spends one, a long press gives one back), the count for a reader. */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FifthEditionCharacterView } from '../FifthEditionCharacterView';
import { fifthEditionCharacter } from './fifthEditionFixture';

const features = [
  { name: 'Darkvision', description: 'You see in dim light.' },
  'Keen Senses',
  { name: 'Second Wind', description: 'Regain hit points.', uses: { max: 3, used: 1, recharge: 'long' } },
];
const box = () => screen.getByRole('heading', { name: 'Features & traits' }).closest('section')!;
const pill = (left: number, max = 3) => within(box()).getByRole('button', { name: `Spend a use of Second Wind, ${left} of ${max} left` });

afterEach(() => { vi.useRealTimers(); });

describe('feature uses on the sheet', () => {
  it('shows a feature without uses as a row that opens its text, and a bare name as a row with nothing to open', async () => {
    render(<FifthEditionCharacterView character={fifthEditionCharacter({ featuresAndTraits: features.slice(0, 2) })} onSetFeatureUses={vi.fn()} />);
    expect(within(box()).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual(['Darkvision']);
    expect(within(box()).getByText('Keen Senses')).toBeInTheDocument();
    expect(within(box()).queryByText('You see in dim light.')).toBeNull();
    await userEvent.click(within(box()).getByRole('button', { name: 'Darkvision' }));
    expect(within(box()).getByText('You see in dim light.')).toBeInTheDocument();
  });

  it('spends a use with a tap on the pill, without opening the row', async () => {
    const onSet = vi.fn();
    render(<FifthEditionCharacterView character={fifthEditionCharacter({ featuresAndTraits: features })} onSetFeatureUses={onSet} />);
    expect(pill(2)).toHaveTextContent('2/3');
    await userEvent.click(pill(2));
    expect(onSet).toHaveBeenLastCalledWith(2, 'Second Wind', 2);
    expect(within(box()).getByRole('button', { name: 'Second Wind' })).toHaveAttribute('aria-expanded', 'false');
  });

  it('gives a use back with a long press or Backspace, and not a spend as well', async () => {
    vi.useFakeTimers();
    const onSet = vi.fn();
    render(<FifthEditionCharacterView character={fifthEditionCharacter({ featuresAndTraits: features })} onSetFeatureUses={onSet} />);
    fireEvent.pointerDown(pill(2));
    act(() => { vi.advanceTimersByTime(500); });
    fireEvent.pointerUp(pill(2));
    fireEvent.click(pill(2));
    expect(onSet.mock.calls).toEqual([[2, 'Second Wind', 0]]);
    // A short press is a tap.
    fireEvent.pointerDown(pill(2));
    act(() => { vi.advanceTimersByTime(200); });
    fireEvent.pointerUp(pill(2));
    fireEvent.click(pill(2));
    expect(onSet).toHaveBeenLastCalledWith(2, 'Second Wind', 2);
    fireEvent.keyDown(pill(2), { key: 'Backspace' });
    expect(onSet).toHaveBeenLastCalledWith(2, 'Second Wind', 0);
  });

  it('spends nothing at none left, but still gives one back', async () => {
    vi.useFakeTimers();
    const onSet = vi.fn();
    const spent = { ...features[2] as object, uses: { max: 1, used: 1, recharge: 'short' } };
    render(<FifthEditionCharacterView character={fifthEditionCharacter({ featuresAndTraits: [spent] })} onSetFeatureUses={onSet} />);
    const button = pill(0, 1);
    expect(button).toHaveTextContent('0/1');
    expect(button).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(button);
    expect(onSet).not.toHaveBeenCalled();
    fireEvent.pointerDown(button);
    act(() => { vi.advanceTimersByTime(500); });
    expect(onSet).toHaveBeenLastCalledWith(0, 'Second Wind', 0);
  });

  it('shows a reader who may not edit the count only, and when the uses come back in the open row', async () => {
    render(<FifthEditionCharacterView character={fifthEditionCharacter({ featuresAndTraits: features })} />);
    expect(within(box()).queryAllByRole('button', { name: /use/ })).toEqual([]);
    expect(within(box()).getByRole('img', { name: 'Second Wind: 2 of 3 uses left' })).toHaveTextContent('2/3');
    expect(within(box()).queryByText('Long rest')).toBeNull();
    await userEvent.click(within(box()).getByRole('button', { name: 'Second Wind' }));
    expect(within(box()).getByText('Long rest').closest('[data-recharge-tag]')).not.toBeNull();
  });

  it('counts many uses in the same pill', async () => {
    const onSet = vi.fn();
    const pool = { name: 'Sorcery Points', description: '', uses: { max: 20, used: 5, recharge: 'long' } };
    render(<FifthEditionCharacterView character={fifthEditionCharacter({ featuresAndTraits: [pool] })} onSetFeatureUses={onSet} />);
    await userEvent.click(within(box()).getByRole('button', { name: 'Spend a use of Sorcery Points, 15 of 20 left' }));
    expect(onSet).toHaveBeenLastCalledWith(0, 'Sorcery Points', 6);
  });

  it('has nothing to open for uses that never come back and no text', () => {
    const counted = { name: 'Lucky Charm', description: '', uses: { max: 2, used: 0, recharge: 'none' } };
    render(<FifthEditionCharacterView character={fifthEditionCharacter({ featuresAndTraits: [counted] })} onSetFeatureUses={vi.fn()} />);
    expect(within(box()).queryByRole('button', { name: 'Lucky Charm' })).toBeNull();
    expect(within(box()).getByRole('button', { name: 'Spend a use of Lucky Charm, 2 of 2 left' })).toBeInTheDocument();
  });

  it('offers the rests to an editor only', async () => {
    const onRest = vi.fn();
    const { unmount } = render(<FifthEditionCharacterView character={fifthEditionCharacter()} onRest={onRest} />);
    await userEvent.click(screen.getByRole('button', { name: 'Short rest' }));
    await userEvent.click(screen.getByRole('button', { name: 'Long rest' }));
    expect(onRest.mock.calls).toEqual([['short'], ['long']]);
    unmount();
    render(<FifthEditionCharacterView character={fifthEditionCharacter()} />);
    expect(screen.queryByRole('button', { name: 'Long rest' })).toBeNull();
  });
});
