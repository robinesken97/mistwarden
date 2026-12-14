/** Foretold rolls on the 5E sheet: one line of pills in the feature's open row, a chip in the roll menu of a plain d20 test, and the editor's count. */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, within, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FifthEditionCharacterView } from '../FifthEditionCharacterView';
import { fifthEditionCharacter } from './fifthEditionFixture';
import type { SheetForetold } from '../components/ForetoldRolls';

const foreseer = { name: 'Foreseer', description: 'Rolls ahead.', foretold: { count: 2 } };
// The feature's row is tapped open, where its foretold d20s are.
const view = (over: Record<string, unknown> = {}, props: Record<string, unknown> = {}) => {
  const shown = render(<FifthEditionCharacterView character={fifthEditionCharacter({ featuresAndTraits: [foreseer], foretoldRolls: [17, 4], ...over })} {...props} />);
  fireEvent.click(screen.getByRole('button', { name: /^Foreseer/ }));
  return shown;
};
const line = () => screen.getByRole('group', { name: 'Foreseer foretold rolls' });
const actions = (): SheetForetold => ({ use: vi.fn(), spend: vi.fn(), reroll: vi.fn(), set: vi.fn() });

describe('the line under the feature', () => {
  it('is one row of pills, the values first and the two actions at its end', () => {
    view({}, { foretold: actions() });
    expect(within(line()).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual(['Foretold 17', 'Foretold 4', 'Roll the foretold d20s again', 'Enter the foretold d20s by hand']);
  });

  it('uses a picked value on someone else\'s roll, and takes the pick back', async () => {
    const a = actions();
    view({}, { foretold: a });
    await userEvent.click(within(line()).getByRole('button', { name: 'Foretold 17' }));
    expect(within(line()).getByRole('button', { name: 'Foretold 17' })).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(within(line()).getByRole('button', { name: 'Cancel' }));
    expect(a.spend).not.toHaveBeenCalled();
    await userEvent.click(within(line()).getByRole('button', { name: 'Foretold 4' }));
    await userEvent.click(within(line()).getByRole('button', { name: "Use foretold 4 on someone else's roll" }));
    expect(a.spend).toHaveBeenCalledWith(4);
  });

  it('takes a list typed by hand, and refuses a value that is no d20', async () => {
    const a = actions();
    view({}, { foretold: a });
    await userEvent.click(within(line()).getByRole('button', { name: 'Enter the foretold d20s by hand' }));
    const box = within(line()).getByRole('textbox', { name: /Foretold d20s/ });
    expect(box).toHaveValue('17, 4');
    await userEvent.clear(box);
    await userEvent.type(box, '14, 21');
    expect(within(line()).getByRole('alert')).toHaveTextContent('from 1 to 20');
    expect(within(line()).getByRole('button', { name: 'Save the foretold rolls' })).toBeDisabled();
    await userEvent.clear(box);
    await userEvent.type(box, '14, 3');
    await userEvent.click(within(line()).getByRole('button', { name: 'Save the foretold rolls' }));
    expect(a.set).toHaveBeenCalledWith([14, 3]);
  });

  it('shows the values as plain pills where the reader may not use them, and nothing where there are none', () => {
    const { unmount } = view();
    expect(within(line()).queryAllByRole('button')).toEqual([]);
    expect(line()).toHaveTextContent('17');
    unmount();
    view({ foretoldRolls: undefined });
    expect(screen.queryByRole('group', { name: 'Foreseer foretold rolls' })).toBeNull();
  });

  it('says none are left to the owner, who may roll or enter them', () => {
    view({ foretoldRolls: undefined }, { foretold: actions() });
    expect(line()).toHaveTextContent('None left');
  });

  it('is on a feature that foretells and on no other', () => {
    view({ featuresAndTraits: [foreseer, { name: 'Second Wind', description: '' }] }, { foretold: actions() });
    expect(screen.getAllByRole('group', { name: /foretold rolls/ })).toHaveLength(1);
  });
});

describe('the roll menu', () => {
  const open = () => fireEvent.contextMenu(screen.getByRole('button', { name: /^Dexterity Save/ }), { clientX: 40, clientY: 40 });

  it('offers each value on a d20 test, and uses the one tapped as the d20 of the roll as Normal', async () => {
    const a = actions();
    const onRoll = vi.fn();
    view({}, { foretold: a, onRoll });
    open();
    const menu = screen.getByRole('menu', { name: 'Dexterity Save' });
    expect(within(menu).getAllByRole('menuitem').map((i) => i.textContent).filter(Boolean)).toEqual(['Normal', 'Advantage', 'Disadvantage', '17', '4']);
    await userEvent.click(within(menu).getByRole('menuitem', { name: 'Use foretold 4 as the d20' }));
    expect(a.use).toHaveBeenCalledWith(4, '1d20+0', 'Dexterity Save');
    expect(onRoll).not.toHaveBeenCalled();
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('is not shown without values, or without a way to use them', () => {
    view({ foretoldRolls: undefined }, { foretold: actions(), onRoll: vi.fn() });
    open();
    expect(screen.queryByRole('menuitem', { name: /foretold/ })).toBeNull();
  });

  it('is not shown on a damage roll, which has no menu', () => {
    view({}, { foretold: actions(), onRoll: vi.fn() });
    expect(screen.queryAllByRole('menuitem')).toEqual([]);
  });
});
