// Added for Mistwarden on 2026-12-06.
/** A feature's uses on the sheet: pips to tick off for an editor, the count for a reader, and features without uses as before. */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FifthEditionCharacterView } from '../FifthEditionCharacterView';
import { fifthEditionCharacter } from './fifthEditionFixture';

const features = [
  { name: 'Darkvision', description: 'You see in dim light.' },
  'Keen Senses',
  { name: 'Second Wind', description: 'Regain hit points.', uses: { max: 3, used: 1, recharge: 'long' } },
];
const box = () => screen.getByRole('heading', { name: 'Features & Traits' }).parentElement!;

describe('feature uses on the sheet', () => {
  it('shows features without uses as before: one line each, nothing to press', () => {
    render(<FifthEditionCharacterView character={fifthEditionCharacter({ featuresAndTraits: features.slice(0, 2) })} onSetFeatureUses={vi.fn()} />);
    expect([...box().querySelectorAll('p')].map((p) => p.textContent)).toEqual(['Darkvision. You see in dim light.', 'Keen Senses']);
    expect(within(box()).queryAllByRole('button')).toEqual([]);
  });

  it('ticks a use off and back on', async () => {
    const onSet = vi.fn();
    render(<FifthEditionCharacterView character={fifthEditionCharacter({ featuresAndTraits: features })} onSetFeatureUses={onSet} />);
    const pips = within(box()).getAllByRole('button', { name: /^Second Wind: use/ });
    // The available pips first, filled; the spent one last, a ring (pressed).
    expect(pips.map((p) => p.getAttribute('aria-pressed'))).toEqual(['false', 'false', 'true']);
    expect(pips[0].firstElementChild).toHaveClass('bg-(--sheet-accent)', 'size-5.5');
    expect(pips[2].firstElementChild).not.toHaveClass('bg-(--sheet-accent)');
    // The recharge as a tag, no "2/3" text.
    expect(within(box()).getByText('Long rest').closest('[data-recharge-tag]')).not.toBeNull();
    expect(within(box()).queryByText(/2\/3/)).toBeNull();
    await userEvent.click(pips[2]);
    expect(onSet).toHaveBeenLastCalledWith(2, 'Second Wind', 0);
    await userEvent.click(pips[0]);
    expect(onSet).toHaveBeenLastCalledWith(2, 'Second Wind', 3);
  });

  it('shows a reader who may not edit the count only', () => {
    render(<FifthEditionCharacterView character={fifthEditionCharacter({ featuresAndTraits: features })} />);
    expect(within(box()).queryAllByRole('button')).toEqual([]);
    expect(within(box()).getByRole('img', { name: 'Second Wind: 2 of 3 uses left' })).toBeInTheDocument();
    expect(within(box()).getByText('Long rest')).toBeInTheDocument();
  });

  it('keeps the number and stepper for twenty uses, with the same tag, and says the count to a reader', async () => {
    const onSet = vi.fn();
    const pool = { name: 'Sorcery Points', description: '', uses: { max: 20, used: 5, recharge: 'long' } };
    const { unmount } = render(<FifthEditionCharacterView character={fifthEditionCharacter({ featuresAndTraits: [pool] })} onSetFeatureUses={onSet} />);
    expect(within(box()).getByText('15/20')).toBeInTheDocument();
    expect(within(box()).getByText('Long rest')).toBeInTheDocument();
    expect(within(box()).queryAllByRole('button', { name: /^Sorcery Points: use/ })).toEqual([]);
    unmount();
    render(<FifthEditionCharacterView character={fifthEditionCharacter({ featuresAndTraits: [pool] })} />);
    expect(within(box()).getByText('15/20')).toBeInTheDocument();
    expect(within(box()).queryAllByRole('button')).toEqual([]);
  });

  it('offers a stepper for more than five uses', async () => {
    const onSet = vi.fn();
    const ki = { name: 'Ki', description: '', uses: { max: 6, used: 2, recharge: 'short' } };
    render(<FifthEditionCharacterView character={fifthEditionCharacter({ featuresAndTraits: [ki] })} onSetFeatureUses={onSet} />);
    await userEvent.click(within(box()).getByRole('button', { name: 'Spend a use of Ki' }));
    expect(onSet).toHaveBeenLastCalledWith(0, 'Ki', 3);
    await userEvent.click(within(box()).getByRole('button', { name: 'Get a use of Ki back' }));
    expect(onSet).toHaveBeenLastCalledWith(0, 'Ki', 1);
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
