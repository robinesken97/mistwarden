// Added for Mistwarden on 2026-12-25.
/** The token editor's Substance: what each control saves, and the suggestions of the SRD's tables. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { TokenType, type Token } from '@/types';
import type { TokenObject } from '@/utils/rules/worldRules';
import { chooseOption } from '@/test/select';
import ObjectFold from '../npcEditor/ObjectFold';

const save = vi.fn();
const iron: TokenObject = { substance: 'iron', sturdiness: 'resilient', damageThreshold: 10 };
const show = (object: TokenObject | null, squares = 1) => {
  render(<ObjectFold token={{ id: 't', name: 'Door', type: TokenType.OBJECT, characterId: null, object, hp: null, conditions: [], position: { x: 0, y: 0 }, size: { width: squares, height: squares } } as unknown as Token} feetPerSquare={5} save={save} />);
  fireEvent.click(screen.getByRole('button', { name: /Substance/ }));
};
const type = (name: string, value: string) => {
  const box = screen.getByRole('spinbutton', { name });
  fireEvent.change(box, { target: { value } });
  fireEvent.blur(box);
};

beforeEach(() => save.mockReset());

describe('ObjectFold', () => {
  it('asks only what it is made of until that is set', () => {
    show(null);
    expect(screen.queryByRole('spinbutton')).toBeNull();
    chooseOption(screen.getByRole('combobox', { name: 'Made of' }), 'wood');
    expect(save).toHaveBeenCalledWith({ object: { substance: 'wood', sturdiness: 'resilient' } });
  });

  it('saves the whole object with each change, and leaves out what is taken off', () => {
    show(iron);
    type('Armor Class', '21');
    type('Damage threshold', '');
    type('Break DC', '99');
    fireEvent.click(screen.getByRole('radio', { name: 'Fragile' }));
    fireEvent.click(screen.getByRole('switch', { name: 'Areas hit it' }));
    expect(save.mock.calls.map(([c]) => c.object)).toEqual([
      { ...iron, ac: 21 }, { substance: 'iron', sturdiness: 'resilient' }, { ...iron, breakDc: 30 }, { ...iron, sturdiness: 'fragile' }, { ...iron, takesAreas: true },
    ]);
    chooseOption(screen.getByRole('combobox', { name: 'Made of' }), 'Not set');
    expect(save).toHaveBeenLastCalledWith({ object: null });
  });

  it('suggests the hit points of its size, and none for a huge one', () => {
    show(iron);
    fireEvent.click(screen.getByRole('button', { name: 'Use 18 hit points' }));
    expect(save).toHaveBeenCalledWith({ hp: { current: 18, max: 18, temp: 0 } });
  });

  it('leaves a huge object\'s hit points to the DM', () => {
    show(iron, 3);
    expect(screen.queryByRole('button', { name: /hit points/ })).toBeNull();
    expect(screen.getByText(/by section/)).toBeInTheDocument();
  });
});
