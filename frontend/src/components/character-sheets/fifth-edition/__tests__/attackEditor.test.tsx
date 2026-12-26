/**
 * The attack editor of the Combat tab (Robin 23.12., variant A): nothing an attack holds is lost by opening, editing and
 * saving, a damage type that is not one of the 13 stays as it is, and the new controls write the fields they stand for.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { FifthEditionCharacterEditor } from '../FifthEditionCharacterEditor';
import { fifthEditionCharacter } from './fifthEditionFixture';

vi.mock('@/hooks/queries', () => ({
  useServerConfigQuery: () => ({ data: undefined }),
}));

type Attack = Record<string, unknown>;

const full = {
  name: 'Dagger of the Tides',
  attackBonus: 5,
  damageRoll: '1d4+3',
  damageType: 'piercing',
  range: 20,
  properties: ['finesse', 'Homebrew'],
  notes: 'silvered',
  additionalDamage: [{ label: 'underwater', damageRoll: '1d6', damageType: 'cold' }],
  derivedFrom: { inventoryIndex: 0 },
  mode: 'manual',
};

function open(attacks: Attack[]) {
  const onSave = vi.fn();
  render(<FifthEditionCharacterEditor character={fifthEditionCharacter({ attacks })} onSave={onSave} onCancel={vi.fn()} />);
  fireEvent.click(screen.getByRole('radio', { name: /Attacks/ }));
  return async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    return (onSave.mock.calls[0][0] as { attacks: Attack[] }).attacks;
  };
}

const pick = (combobox: string, option: string) => {
  fireEvent.click(screen.getByRole('combobox', { name: combobox }));
  fireEvent.click(screen.getByRole('option', { name: option }));
};

describe('an attack in the editor', () => {
  it('is saved as it was when nothing is changed, and when one field is', async () => {
    const save = open([full]);
    fireEvent.change(screen.getByLabelText('Notes'), { target: { value: 'silvered, returns' } });
    expect(await save()).toEqual([{ ...full, notes: 'silvered, returns' }]);
  });

  it.each(['', 'Slashing', 'piercing and fire'])('keeps a stored damage type "%s" until it is changed', async (damageType) => {
    const save = open([{ ...full, damageType, additionalDamage: [{ label: '', damageRoll: '1d6', damageType }] }]);
    const shown = damageType === '' ? 'No type' : damageType;
    expect(screen.getByRole('combobox', { name: 'Damage Type' })).toHaveTextContent(shown);
    expect(screen.getByRole('combobox', { name: 'Damage type of roll 1' })).toHaveTextContent(shown);
    const [saved] = await save();
    expect(saved.damageType).toBe(damageType);
    expect(saved.additionalDamage).toEqual([{ label: '', damageRoll: '1d6', damageType }]);
  });

  it('writes the picked, the typed and the cleared damage type', async () => {
    const save = open([{ ...full, damageType: 'piercing and fire' }]);
    pick('Damage Type', 'Fire');
    pick('Damage type of roll 1', 'Other');
    const box = screen.getByLabelText('Damage type of roll 1');
    fireEvent.change(box, { target: { value: 'brine' } });
    fireEvent.blur(box);
    const [saved] = await save();
    expect(saved.damageType).toBe('fire');
    expect(saved.additionalDamage).toEqual([{ label: 'underwater', damageRoll: '1d6', damageType: 'brine' }]);
  });

  it('writes the attack bonus typed with its sign', async () => {
    const save = open([full]);
    const box = screen.getByLabelText('Attack Bonus');
    expect(box).toHaveValue('+5');
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: '+7' } });
    fireEvent.blur(box);
    expect((await save())[0].attackBonus).toBe(7);
  });

  it('takes a property from its chip and from the menu, and an own one typed there', async () => {
    const save = open([full]);
    fireEvent.click(screen.getByRole('button', { name: 'Remove Finesse' }));
    pick('Add property to attack 1', 'Thrown');
    const own = screen.getByLabelText('Add a custom weapon property');
    fireEvent.change(own, { target: { value: '  Brine-forged ' } });
    fireEvent.keyDown(own, { key: 'Enter' });
    expect((await save())[0].properties).toEqual(['Homebrew', 'thrown', 'Brine-forged']);
  });

  it('adds an own property still typed when the menu closes, but not one over the limit', async () => {
    const save = open([full, { ...full, name: 'Second', properties: Array.from({ length: 20 }, (_, i) => `p${i}`) }]);
    const type = (number: number, text: string) => {
      const combobox = screen.getByRole('combobox', { name: `Add property to attack ${number}` });
      fireEvent.click(combobox);
      const own = screen.getByLabelText('Add a custom weapon property');
      fireEvent.change(own, { target: { value: text } });
      fireEvent.keyDown(own, { key: 'Escape' });
      expect(screen.queryByLabelText('Add a custom weapon property')).toBeNull();
    };
    type(1, 'Brine-forged');
    type(2, 'One too many');
    const saved = await save();
    expect(saved[0].properties).toEqual([...full.properties, 'Brine-forged']);
    expect(saved[1].properties).toHaveLength(20);
  });

  it('adds an extra damage roll and removes it and the attack', async () => {
    const save = open([full, { ...full, name: 'Second' }]);
    fireEvent.click(screen.getAllByRole('button', { name: 'Add damage roll' })[1]!);
    fireEvent.click(screen.getAllByRole('button', { name: 'Remove damage roll 1' })[0]!);
    fireEvent.click(screen.getByRole('button', { name: 'Remove Second' }));
    const saved = await save();
    expect(saved).toHaveLength(1);
    expect(saved[0]!.additionalDamage).toEqual([]);
  });

  const typeOwn = (number: number, text: string, keys: string[]) => {
    fireEvent.click(screen.getByRole('combobox', { name: `Add property to attack ${number}` }));
    const own = screen.getByLabelText('Add a custom weapon property');
    fireEvent.change(own, { target: { value: text } });
    for (const key of keys) fireEvent.keyDown(own, { key });
  };
  const openAndClose = (number: number) => {
    const combobox = screen.getByRole('combobox', { name: `Add property to attack ${number}` });
    fireEvent.click(combobox);
    fireEvent.click(combobox);
  };

  it('never carries a refused property on to another attack', async () => {
    const save = open([full, { ...full, name: 'Second', properties: [] }]);
    typeOwn(1, 'Finesse', ['Enter', 'Escape']);
    fireEvent.click(screen.getByRole('button', { name: 'Remove Dagger of the Tides' }));
    openAndClose(1);
    expect((await save())[0]!.properties).toEqual([]);
  });

  it('says that a property typed into a list that just filled up was not added, and drops it', async () => {
    const save = open([{ ...full, properties: Array.from({ length: 19 }, (_, i) => `p${i}`) }]);
    typeOwn(1, 'Blessed', []);
    fireEvent.click(screen.getByRole('option', { name: 'Light' }));
    openAndClose(1);
    expect(screen.getByText('"Blessed" was not added.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Remove p0' }));
    openAndClose(1);
    const [saved] = await save();
    expect(saved!.properties).toContain('light');
    expect(saved!.properties).not.toContain('Blessed');
  });

  it('keeps the focus when a chip is removed and after Enter in the "Other" box', () => {
    open([full]);
    fireEvent.click(screen.getByRole('button', { name: 'Remove Finesse' }));
    expect(screen.getByRole('button', { name: 'Remove Homebrew' })).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: 'Remove Homebrew' }));
    expect(screen.getByRole('combobox', { name: 'Add property to attack 1' })).toHaveFocus();
    pick('Damage Type', 'Other');
    fireEvent.keyDown(screen.getByLabelText('Damage Type'), { key: 'Enter' });
    expect(screen.getByRole('combobox', { name: 'Damage Type' })).toHaveFocus();
  });

  it.each([['cold', false], ['bludgeoning', true]])('takes its narrow phone layout only for a long type beside an X (%s)', (damageType, narrow) => {
    open([{ ...full, additionalDamage: [{ label: '', damageRoll: '1d6', damageType }] }]);
    expect(screen.getByRole('button', { name: 'Remove damage roll 1' }).classList.contains('max-[440px]:w-6')).toBe(narrow);
  });
});
