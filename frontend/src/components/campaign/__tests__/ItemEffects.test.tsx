// Added for Mistwarden on 2026-12-25.
/** The item editor's Effects group and its window: what the item's save sends, what is built in, and that the window is part of the item's form. */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ItemForm } from '../ItemEditor';
import { ItemEffects } from '../ItemEffects';
import type { ItemInput, ItemSummary } from '@/types/items';
import { EMPTY_STRUCTURE } from '@/utils/rules/effects/itemFields';
import type { Effect, Modifier } from '@/utils/rules/effects/model';

const mappings = vi.hoisted(() => ({ rows: [] as unknown[] }));
vi.mock('@/hooks/useFeatureMappings', () => ({ useFeatureMappingsQuery: () => ({ data: mappings.rows }) }));
afterEach(() => { cleanup(); mappings.rows = []; });

const effect = (m: Modifier, name = 'Ring'): Effect => ({ name, source: { kind: 'item', name }, modifiers: [m] });
const AC: Modifier = { kind: 'bonus', target: 'ac', amount: 1 };
const item = (over: Partial<ItemSummary> = {}): ItemSummary => ({
  ...EMPTY_STRUCTURE, id: 'i1', name: 'Ring', source: 'custom', gameSystem: null, campaignId: 'c1', kind: 'ring', subtype: null, rarity: 'rare', requiresAttunement: true, attunementNote: null, costCp: null, weightLb: null,
  damage: null, properties: [], armorClass: null, strengthReq: null, bonus: null, stealthDisadvantage: false, hidden: false, baseItemId: null, updatedAt: '2026-12-25T00:00:00.000Z', ...over,
});
function show(over: Partial<ItemSummary> = {}, onSave = vi.fn<(input: ItemInput) => Promise<void>>().mockResolvedValue(undefined)) {
  const onClose = vi.fn();
  render(<ItemForm item={item(over)} description="" origin="campaign" showWeight={false} onSave={onSave} onClose={onClose}
    extra={({ name, effects, setEffects }) => <ItemEffects name={name} effects={effects} onChange={setEffects} />} />);
  return { onSave, onClose };
}
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const dialog = (name: string) => screen.getByRole('dialog', { name: new RegExp(name) });
const pick = (box: string, option: string) => {
  fireEvent.click(screen.getByRole('combobox', { name: box }));
  fireEvent.click(screen.getByRole('option', { name: option }));
};
const save = async (onSave: ReturnType<typeof show>['onSave']) => {
  fireEvent.click(within(dialog('Edit item')).getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
  return onSave.mock.calls[0][0].effects;
};

describe('the Effects group', () => {
  it('adds one in the window, which saves nothing itself, and the item\'s save sends it', async () => {
    const { onSave } = show();
    expect(button(/^Add effect/).textContent).toContain('What the item does while equipped or attuned.');
    expect(button(/^Add effect/)).toHaveAttribute('type', 'button');
    fireEvent.click(button(/^Add effect/));
    pick('To', 'Every save');
    fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '2' } });
    fireEvent.click(within(dialog('New effect')).getByRole('button', { name: 'Add' }));
    expect(screen.queryByRole('dialog', { name: /New effect/ })).toBeNull();
    expect(onSave).not.toHaveBeenCalled();
    expect(button(/\+2 to every save/).textContent).toContain('While in use');
    expect(await save(onSave)).toEqual([effect({ kind: 'bonus', target: 'save.all', amount: 2 })]);
  });

  it('edits and removes one', async () => {
    const { onSave } = show({ effects: [effect(AC), effect({ kind: 'sense', sense: 'darkvision', feet: 60 })] });
    fireEvent.click(button(/Darkvision 60 ft/));
    expect(screen.queryByRole('combobox', { name: 'When' })).toBeNull();
    fireEvent.change(screen.getByLabelText('Feet'), { target: { value: '120' } });
    fireEvent.click(within(dialog('Edit effect')).getByRole('button', { name: 'Save' }));
    fireEvent.click(button(/\+1 to Armor Class/));
    fireEvent.click(button('Remove'));
    expect(await save(onSave)).toEqual([effect({ kind: 'sense', sense: 'darkvision', feet: 120 })]);
  });

  it('shows the damage symbol beside the dice of a damage row, named for a screen reader', () => {
    show({ effects: [{ ...effect(AC), modifiers: [], trigger: { on: 'natural1', action: { damage: { count: 1, sides: 6 }, type: 'necrotic' } } }] });
    const row = button(/On a Natural 1/);
    expect(within(row).getByRole('img', { name: 'Necrotic' })).toBeInTheDocument();
    expect(row.textContent).toContain('1d6');
    expect(row.textContent).not.toContain('necrotic damage');
  });

  it('adds what a natural 1 does: damage, a condition or a text', async () => {
    const { onSave } = show();
    const add = () => fireEvent.click(within(dialog('New effect')).getByRole('button', { name: 'Add' }));
    const open = () => { fireEvent.click(button(/^Add effect/)); pick('What', 'On a Natural 1'); };
    open();
    expect(screen.getByText('Choose the die.')).toBeInTheDocument();
    expect(screen.getByText('It happens to the holder on a Natural 1. A weapon counts its own attacks, a worn item any weapon attack.')).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'When' })).toBeNull();
    pick('Die', 'd6');
    pick('Damage type', 'Necrotic');
    add();
    open();
    fireEvent.click(screen.getByRole('radio', { name: /Condition/ }));
    pick('Conditions', 'Poisoned');
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' });
    add();
    open();
    fireEvent.click(screen.getByRole('radio', { name: 'Text' }));
    expect(screen.getByText('Write what happens.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Text'), { target: { value: 'The blade stays stuck.' } });
    add();
    const one = (action: object) => ({ name: 'Ring', source: { kind: 'item', name: 'Ring' }, modifiers: [], trigger: { on: 'natural1', action } });
    expect(button(/^1d6\s*Necrotic/).textContent).toContain('On a Natural 1');
    expect(await save(onSave)).toEqual([
      one({ damage: { count: 1, sides: 6 }, type: 'necrotic' }),
      one({ modifiers: [{ kind: 'condition', condition: 'poisoned' }] }),
      one({ prompt: 'The blade stays stuck.' }),
    ]);
  });

  it('makes the item a poison for a weapon, and opens it again', async () => {
    const add = () => fireEvent.click(within(dialog('New effect')).getByRole('button', { name: 'Add' }));
    const { onSave } = show({});
    fireEvent.click(button(/^Add effect/));
    pick('What', 'Poison for a weapon');
    expect(screen.getByText('Give damage or a condition.')).toBeInTheDocument();
    pick('Die', 'd6');
    add();
    fireEvent.click(button(/^1d6 poison damage/));
    expect(screen.queryByRole('combobox', { name: 'What' })).toBeNull();
    fireEvent.click(within(dialog('Edit effect')).getByRole('button', { name: 'Save' }));
    expect(await save(onSave)).toEqual([{
      name: 'Ring', source: { kind: 'item', name: 'Ring' }, modifiers: [],
      trigger: { on: 'hit', save: { ability: 'con', dc: 10, half: true }, action: { damage: { count: 1, sides: 6 }, type: 'poison' }, coats: { pieces: 1 } },
    }]);
  });

  it('adds healing by the damage a hit deals, and opens it again', async () => {
    const { onSave } = show();
    fireEvent.click(button(/^Add effect/));
    pick('What', 'Healing on a hit');
    pick('Damage type', 'Necrotic');
    fireEvent.click(within(dialog('New effect')).getByRole('button', { name: 'Add' }));
    fireEvent.click(button(/Regain half the necrotic damage dealt/));
    expect(screen.queryByRole('combobox', { name: 'What' })).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: 'All the damage' }));
    fireEvent.click(within(dialog('Edit effect')).getByRole('button', { name: 'Save' }));
    expect(await save(onSave)).toEqual([{ name: 'Ring', source: { kind: 'item', name: 'Ring' }, modifiers: [], trigger: { on: 'hit', action: { healDealt: 'all', type: 'necrotic' } } }]);
  });

  it('adds what summoned creatures get, as numbers of the summoner', async () => {
    const { onSave } = show();
    fireEvent.click(button(/^Add effect/));
    pick('What', 'Summoned creatures');
    expect(screen.getByText('Give the creatures something.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Hit points'), { target: { value: 'much' } });
    expect(screen.getByText('Hit points: write a number, PB, or a level such as Wizard level.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Hit points'), { target: { value: 'Wizard level' } });
    fireEvent.change(screen.getByLabelText('Damage'), { target: { value: 'PB' } });
    fireEvent.change(screen.getByLabelText('Summoned with'), { target: { value: 'Animate Dead, Create Undead' } });
    fireEvent.click(screen.getByRole('switch', { name: 'Magical attacks' }));
    fireEvent.click(within(dialog('New effect')).getByRole('button', { name: 'Add' }));
    expect(button(/Summoned creatures: \+Wizard level hit points, \+PB damage, magical attacks/).textContent).toContain('summoned with Animate Dead or Create Undead');
    expect(await save(onSave)).toEqual([effect({ kind: 'summonBuff', hp: { class: 'wizard' }, damage: { proficiency: true }, magical: true, spells: ['Animate Dead', 'Create Undead'] })]);
  });

  it('adds who can use the item', async () => {
    const { onSave } = show();
    fireEvent.click(button(/^Add effect/));
    pick('What', 'Who can use it');
    expect(screen.getByText('Name a class, a level or attunement.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Classes'), { target: { value: 'Cleric, Druid,' } });
    fireEvent.change(screen.getByLabelText('From level'), { target: { value: '5' } });
    fireEvent.click(within(dialog('New effect')).getByRole('button', { name: 'Add' }));
    expect(button(/Only for Cleric or Druid from level 5/)).toBeInTheDocument();
    expect(await save(onSave)).toEqual([effect({ kind: 'itemGate', classes: ['Cleric', 'Druid'], level: 5 })]);
  });

  it('keeps a stored natural 1 as it is, and one it cannot show whole stays a row to remove', async () => {
    const trigger = { on: 'natural1' as const, action: { damage: { count: 2, sides: 8 as const }, type: 'fire' as const } };
    const plain: Effect = { name: 'Ring', source: { kind: 'item', name: 'Ring' }, modifiers: [], trigger };
    const saving: Effect = { ...plain, name: 'Backfire', trigger: { ...trigger, save: { ability: 'con', dc: 15 } } };
    const { onSave } = show({ effects: [plain, saving] });
    fireEvent.click(button(/^2d8\s*Fire/));
    expect(screen.queryByRole('combobox', { name: 'What' })).toBeNull();
    fireEvent.click(within(dialog('Edit effect')).getByRole('button', { name: 'Save' }));
    expect(button('Remove Backfire')).toBeInTheDocument();
    expect(JSON.stringify(await save(onSave))).toBe(JSON.stringify([plain, saving]));
  });

  it('cannot be added while something is missing, and says what', () => {
    show();
    fireEvent.click(button(/^Add effect/));
    pick('What', 'Condition immunity');
    expect(within(dialog('New effect')).getByRole('button', { name: 'Add' })).toBeDisabled();
    expect(screen.getByText('Choose a condition.')).toBeInTheDocument();
    pick('Conditions', 'Charmed');
    expect(within(dialog('New effect')).getByRole('button', { name: 'Add' })).toBeEnabled();
  });

  it('an effect typed counts as a change of the item: closing the item asks first', () => {
    const { onClose } = show({ effects: [effect(AC)] });
    fireEvent.click(button(/\+1 to Armor Class/));
    fireEvent.click(button('Remove'));
    fireEvent.click(within(dialog('Edit item')).getByRole('button', { name: 'Cancel' }));
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByText('Close without saving?')).toBeInTheDocument();
  });

  it('shows the rules the app has by the name as built in, never as the item\'s own, and says when its own take their place', async () => {
    const { onSave } = show({ name: 'Cloak of Protection' });
    expect(screen.getByText('+1 to Armor Class')).toBeInTheDocument();
    expect(screen.getAllByText('Built in')).toHaveLength(2);
    expect(screen.queryByRole('button', { name: /Armor Class/ })).toBeNull();
    fireEvent.click(button(/^Add effect/));
    fireEvent.click(within(dialog('New effect')).getByRole('button', { name: 'Add' }));
    expect(screen.getAllByText('Off while the item has effects of its own.')).toHaveLength(2);
    expect(await save(onSave)).toEqual([effect(AC, 'Cloak of Protection')]);
  });

  it('takes the instance\'s mapping for the name before the SRD\'s', () => {
    mappings.rows = [{ kind: 'item', owner: '*', name: 'cloak of protection', mapping: { effects: [effect({ kind: 'sense', sense: 'blindsight', feet: 10 })] } }];
    show({ name: 'Cloak of Protection' });
    expect(screen.getByText('Blindsight 10 ft')).toBeInTheDocument();
    expect(screen.queryByText('+1 to Armor Class')).toBeNull();
  });

  it('leaves one the window cannot show as it is stored, but for its removal, and stops at ten', async () => {
    const odd = effect({ kind: 'speedScale', factor: 2 }, 'Quick');
    const { onSave } = show({ effects: [odd, ...Array.from({ length: 9 }, () => effect(AC))] });
    expect(screen.queryByRole('button', { name: /^Add effect/ })).toBeNull();
    expect(screen.getByText('An item has at most 10 effects.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Quick/ })).toBeNull();
    fireEvent.click(button('Remove Quick'));
    expect(await save(onSave)).toEqual(Array.from({ length: 9 }, () => effect(AC)));
  });

  it('shows the server\'s refusal in the item\'s window', async () => {
    show({}, vi.fn().mockRejectedValue({ response: { data: { message: 'Effect too large' } } }));
    fireEvent.click(within(dialog('Edit item')).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Effect too large')).toBeInTheDocument();
  });
});
