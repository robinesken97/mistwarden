// Added for Mistwarden on 2026-12-14.
/**
 * The item editor (mock itemedit): its groups follow the type, a group the
 * type hides keeps its values, an untouched save sends what the item holds
 * (read from its text where the structured fields are still empty), and
 * mithral clears the Strength requirement and Stealth disadvantage.
 */

import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import { ItemForm, type ItemFormProps } from '../ItemEditor';
import { EMPTY_STRUCTURE } from '@/utils/rules/effects/itemFields';
import type { ItemInput, ItemSummary } from '@/types/items';

const item = (over: Partial<ItemSummary>): ItemSummary => ({
  ...EMPTY_STRUCTURE, id: 'i1', name: 'Longsword', source: 'srd', gameSystem: null, campaignId: 'c1', kind: 'gear', subtype: null, rarity: null,
  requiresAttunement: false, attunementNote: null, costCp: 1500, weightLb: 3, damage: null, properties: [], armorClass: null, strengthReq: null,
  bonus: null, stealthDisadvantage: false, hidden: false, baseItemId: null, updatedAt: '2026-12-14T00:00:00.000Z', ...over,
});

// Stored before the editor's fields: only its text says what it is.
const LONGSWORD = item({ kind: 'weapon', subtype: 'Martial Melee Weapons', damage: '1d8 slashing', properties: ['Versatile (1d10)'] });
const PLATE = item({ name: 'Plate', kind: 'armor', subtype: 'Heavy Armor', armorClass: '18', strengthReq: 15, stealthDisadvantage: true });

function renderForm(over: Partial<ItemFormProps> = {}) {
  const onSave = vi.fn<(input: ItemInput) => Promise<void>>().mockResolvedValue(undefined);
  render(<ItemForm item={null} description="" origin="campaign" showWeight onSave={onSave} onClose={() => {}} {...over} />);
  return { dialog: screen.getByRole('dialog'), onSave };
}

const groups = (dialog: HTMLElement) => within(dialog).getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
const pickType = (dialog: HTMLElement, type: string) => fireEvent.click(within(dialog).getByRole('radio', { name: type }));
const save = async (dialog: HTMLElement, onSave: ReturnType<typeof vi.fn>) => {
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(onSave).toHaveBeenCalled());
  return onSave.mock.calls[0][0] as ItemInput;
};

describe('ItemForm', () => {
  it('shows the groups the type has: weapon, armor, shield, a plain item', () => {
    const { dialog } = renderForm();
    expect(groups(dialog)).toEqual(['Magic', 'Value and weight', 'Description', 'Visibility']);
    pickType(dialog, 'Weapon');
    expect(groups(dialog)).toEqual(['Magic', 'Weapon', 'Material', 'Value and weight', 'Description', 'Visibility']);
    expect(within(dialog).getAllByRole('radio', { name: /Normal|Silvered|Adamantine|Mithral/ }).map((r) => (r as HTMLInputElement).value)).toEqual(['none', 'silvered']);
    pickType(dialog, 'Armor');
    expect(groups(dialog)).toEqual(['Magic', 'Armor', 'Material', 'Value and weight', 'Description', 'Visibility']);
    expect(within(dialog).getAllByRole('radio', { name: /Normal|Silvered|Adamantine|Mithral/ }).map((r) => (r as HTMLInputElement).value)).toEqual(['none', 'adamantine', 'mithral']);
    pickType(dialog, 'Shield');
    expect(groups(dialog)).toEqual(['Magic', 'Shield', 'Value and weight', 'Description', 'Visibility']);
  });

  it('shows Rarity, Bonus and attunement only for a magic item, the note only with attunement, the bonus for a wondrous item too', () => {
    const { dialog } = renderForm();
    pickType(dialog, 'Wondrous');
    expect(within(dialog).queryByRole('combobox', { name: 'Rarity' })).toBeNull();
    fireEvent.click(within(dialog).getByRole('switch', { name: 'Magical' }));
    expect(within(dialog).getByRole('combobox', { name: 'Rarity' })).toBeInTheDocument();
    expect(within(dialog).getByRole('radiogroup', { name: 'Bonus' })).toBeInTheDocument();
    expect(within(dialog).queryByLabelText('Attunement note')).toBeNull();
    fireEvent.click(within(dialog).getByRole('switch', { name: 'Requires attunement' }));
    expect(within(dialog).getByLabelText('Attunement note')).toHaveAttribute('placeholder', 'Anyone may attune');
    pickType(dialog, 'Potion');
    expect(within(dialog).queryByRole('radiogroup', { name: 'Bonus' })).toBeNull();
  });

  it('shows the weight only where the campaign tracks encumbrance', () => {
    const { dialog } = renderForm({ showWeight: false });
    expect(within(dialog).queryByLabelText('Weight in pounds')).toBeNull();
    expect(groups(dialog)).toContain('Value');
  });

  it('saves an untouched older weapon with the fields its text says', async () => {
    const { dialog, onSave } = renderForm({ item: LONGSWORD });
    expect(within(dialog).getByRole('radio', { name: 'Martial' })).toHaveAttribute('aria-checked', 'true');
    expect(within(dialog).getByLabelText('Die in two hands')).toHaveValue('1d10');
    expect(await save(dialog, onSave)).toMatchObject({
      kind: 'weapon', weaponCategory: 'martial', weaponRange: 'melee', damageDice: '1d8', damageType: 'slashing', hands: 'versatile', versatileDie: '1d10',
      properties: ['Versatile (1d10)'], material: 'none', rarity: null, bonus: null, costCp: 1500, weightLb: 3,
    });
  });

  it('keeps a hidden group\'s values when the type changes and changes back', async () => {
    const { dialog, onSave } = renderForm({ item: LONGSWORD });
    fireEvent.change(within(dialog).getByLabelText('Damage dice'), { target: { value: '2d6' } });
    pickType(dialog, 'Wondrous');
    expect(within(dialog).queryByLabelText('Damage dice')).toBeNull();
    pickType(dialog, 'Weapon');
    expect(within(dialog).getByLabelText('Damage dice')).toHaveValue('2d6');
    pickType(dialog, 'Gear');
    // Saved as gear, the weapon fields go along unseen (the server writes text for the gear's own kind only).
    expect(await save(dialog, onSave)).toMatchObject({ kind: 'gear', damageDice: '2d6', weaponCategory: 'martial' });
  });

  it('turns on the range in feet with Thrown, and saves the pills and hands', async () => {
    const { dialog, onSave } = renderForm({ item: item({ kind: 'weapon', weaponCategory: 'simple', weaponRange: 'melee', damageDice: '1d6', damageType: 'piercing', hands: 'one' }) });
    expect(within(dialog).queryByLabelText('Normal range in feet')).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Thrown' }));
    fireEvent.change(within(dialog).getByLabelText('Normal range in feet'), { target: { value: '20' } });
    fireEvent.change(within(dialog).getByLabelText('Long range in feet'), { target: { value: '60' } });
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Two hands' }));
    fireEvent.click(within(dialog).getByRole('radio', { name: /^Silvered/ }));
    expect(await save(dialog, onSave)).toMatchObject({ properties: ['Thrown'], rangeNormal: 20, rangeLong: 60, hands: 'two', material: 'silvered' });
  });

  it('clears the Strength requirement and Stealth disadvantage for mithral, and keeps them from being set', async () => {
    const { dialog, onSave } = renderForm({ item: PLATE });
    expect(within(dialog).getByRole('radio', { name: 'Heavy' })).toHaveAttribute('aria-checked', 'true');
    expect(within(dialog).getByLabelText('Base AC')).toHaveValue(18);
    expect(within(dialog).getByText('AC before Dexterity. Heavy armor adds no Dex bonus.')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('radio', { name: /^Mithral/ }));
    expect(within(dialog).getByRole('switch', { name: 'Stealth disadvantage' })).toBeDisabled();
    expect(within(dialog).getByRole('combobox', { name: 'Strength requirement' })).toBeDisabled();
    expect(await save(dialog, onSave)).toMatchObject({ material: 'mithral', strengthReq: null, stealthDisadvantage: false, armorCategory: 'heavy', baseAc: 18 });
  });

  it('refuses dice it cannot read, before asking the server', async () => {
    const { dialog, onSave } = renderForm({ item: LONGSWORD });
    fireEvent.change(within(dialog).getByLabelText('Damage dice'), { target: { value: '1d7' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Damage is dice');
    expect(onSave).not.toHaveBeenCalled();
  });
});
