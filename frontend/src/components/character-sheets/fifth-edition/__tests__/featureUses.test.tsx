// Added for Mistwarden on 2026-12-06.
/** A feature's uses on the sheet: the count in its row, Use for an editor (Give one back in the opened row: sheetTabRest.test), the count alone for a reader. */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import WideSheet from '@/test/wideSheet';
import { fifthEditionCharacter } from './fifthEditionFixture';

const features = [
  { name: 'Darkvision', description: 'You see in dim light.' },
  'Keen Senses',
  { name: 'Second Wind', description: 'Regain hit points.', uses: { max: 3, used: 1, recharge: 'long' } },
];
const box = () => screen.getByRole('group', { name: 'Other features' });
const use = (name = 'Second Wind') => screen.getByRole('button', { name: `Use ${name}` });

describe('feature uses on the sheet', () => {
  it('shows a feature without uses as a row that opens its text, and a bare name as a row with nothing to open', async () => {
    render(<WideSheet character={fifthEditionCharacter({ featuresAndTraits: features.slice(0, 2) })} onSetFeatureUses={vi.fn()} />);
    expect(within(box()).getAllByRole('button').map((b) => b.textContent)).toEqual(['Darkvision']);
    expect(within(box()).getByText('Keen Senses')).toBeInTheDocument();
    expect(within(box()).queryByText('You see in dim light.')).toBeNull();
    await userEvent.click(within(box()).getByRole('button', { name: 'Darkvision' }));
    expect(within(box()).getByText('You see in dim light.')).toBeInTheDocument();
  });

  it('spends a use with Use, without opening the row', async () => {
    const onSet = vi.fn();
    render(<WideSheet character={fifthEditionCharacter({ featuresAndTraits: features })} onSetFeatureUses={onSet} />);
    expect(document.body).toHaveTextContent('2 of 3');
    await userEvent.click(use());
    expect(onSet).toHaveBeenLastCalledWith(2, 'Second Wind', 2);
    expect(screen.getByRole('button', { name: /^Second Wind/ })).toHaveAttribute('aria-expanded', 'false');
  });

  it('shows a reader who may not edit the count only, and when the uses come back in the open row', async () => {
    render(<WideSheet character={fifthEditionCharacter({ featuresAndTraits: features })} />);
    expect(screen.queryByRole('button', { name: /^Use (?!an Object)/ })).toBeNull();
    expect(document.body).toHaveTextContent('2 of 3');
    await userEvent.click(screen.getByRole('button', { name: /^Second Wind/ }));
    expect(document.body).toHaveTextContent(/Recharge\W*Long rest/i);
  });

  it('counts many uses in the same row', async () => {
    const onSet = vi.fn();
    const pool = { name: 'Lucky Coins', description: '', uses: { max: 20, used: 5, recharge: 'long' } };
    render(<WideSheet character={fifthEditionCharacter({ featuresAndTraits: [pool] })} onSetFeatureUses={onSet} />);
    expect(document.body).toHaveTextContent('15 of 20');
    await userEvent.click(use('Lucky Coins'));
    expect(onSet).toHaveBeenLastCalledWith(0, 'Lucky Coins', 6);
  });

  it('has nothing to open for uses that never come back and no text', () => {
    const counted = { name: 'Lucky Charm', description: '', uses: { max: 2, used: 0, recharge: 'none' } };
    render(<WideSheet character={fifthEditionCharacter({ featuresAndTraits: [counted] })} onSetFeatureUses={vi.fn()} />);
    expect(screen.queryByRole('button', { name: /^Lucky Charm/ })).toBeNull();
    expect(use('Lucky Charm')).toBeInTheDocument();
  });

  it('offers the rests to an editor only', async () => {
    const onRest = vi.fn();
    const { unmount } = render(<WideSheet character={fifthEditionCharacter()} onRest={onRest} />);
    await userEvent.click(screen.getByRole('button', { name: 'Short rest' }));
    await userEvent.click(screen.getByRole('button', { name: 'Long rest' }));
    expect(onRest.mock.calls).toEqual([['short'], ['long']]);
    unmount();
    render(<WideSheet character={fifthEditionCharacter()} />);
    expect(screen.queryByRole('button', { name: 'Long rest' })).toBeNull();
  });
});
