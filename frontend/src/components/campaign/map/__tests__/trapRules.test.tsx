// Added for Mistwarden on 2026-12-26.
/** The rest of a trap's rules (map/trapRules.ts, TrapRulesWindow.tsx): what the trigger is sent with, what is refused before it is, and the window's Done and Cancel. */
import { describe, expect, it, vi } from 'vitest';
import { act, render, renderHook, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { chooseOption, optionLabels } from '@/test/select';
import type { WallSegment } from '@/types/walls';
import { useAreaChoices } from '../SpellAreaCard';
import TrapRulesWindow, { TrapRulesLine } from '../TrapRulesWindow';
import { NO_TRAP_RULES, trapDoors, trapRuleFields, trapRulesProblem, type TrapCard, type TrapRules } from '../trapRules';

const CARD: TrapCard = { deals: true, saveAbility: 'dex', saveDc: 15, fallFt: null };
const rules = (over: Partial<TrapRules>): TrapRules => ({ ...NO_TRAP_RULES, ...over });

describe('what a trap is sent with', () => {
  it('is nothing more where nothing is set', () => {
    expect(trapRuleFields(NO_TRAP_RULES, CARD)).toEqual({});
    expect(trapRulesProblem(NO_TRAP_RULES, { saveAbility: null, saveDc: null, fallFt: 20 })).toBeNull();
  });

  it('names each rule set, in the fields the server takes', () => {
    const all = rules({
      attacks: true, attack: { bonus: 8, count: 2, targets: 'trigger', rangeFt: 20 }, onSave: 'full', extraDice: ' 2D6 ', extraOnSave: 'none',
      condition: 'poisoned', lasts: 'save', lastsSave: 'con', always: 'restrained', escapeAbility: 'str', escapeDc: 12, setOffBy: 'door', doorId: 'd1', burstFt: 10,
      spellName: ' Hold Person ', spellLevel: 4, glyphSlot: 5,
    });
    expect(trapRuleFields(all, CARD)).toEqual({
      attack: { bonus: 8, count: 2, targets: 'trigger' }, damageOnSave: 'full', extraDamage: '2d6', extraDamageType: 'poison', extraDamageOnSave: 'none',
      condition: 'poisoned', conditionLasts: 'save', conditionSave: 'con', conditionAlways: 'restrained', escapeAbility: 'str', escapeDc: 12,
      triggerOn: 'door', triggerDoorId: 'd1', burstFt: 10, storedSpellName: 'Hold Person', storedSpellLevel: 4, glyphSlotLevel: 5,
    });
  });

  it('leaves out what the server would refuse beside it', () => {
    // Attacks at random creatures have a range and no burst; what a save leaves needs a save and dice; an escape needs a condition.
    expect(trapRuleFields(rules({ attacks: true, attack: { bonus: 5, count: 1, targets: 'random', rangeFt: 30 }, burstFt: 20 }), CARD)).toEqual({ attack: { bonus: 5, count: 1, targets: 'random', rangeFt: 30 } });
    expect(trapRuleFields(rules({ onSave: 'none', extraDice: '3', extraOnSave: 'full' }), { deals: false, saveAbility: null })).toEqual({ extraDamage: '3', extraDamageType: 'poison' });
    expect(trapRuleFields(rules({ escapeAbility: 'str', setOffBy: 'manual', doorId: 'd1' }), CARD)).toEqual({ triggerOn: 'manual' });
    expect(trapRuleFields(rules({ acts: true, turn: { initiative: 15, actions: 2 } }), CARD)).toEqual({ turnOrder: { initiative: 15, actions: 2 }, onceOnly: false });
    expect(trapRuleFields(rules({ condition: 'prone', lasts: 'rounds', rounds: 3 }), CARD)).toEqual({ condition: 'prone', conditionLasts: 'rounds', conditionRounds: 3 });
  });

  it('says why it cannot be placed', () => {
    expect(trapRulesProblem(rules({ attacks: true }), { ...CARD, fallFt: 20 })).toMatch(/^A trap that attacks drops nobody/);
    expect(trapRulesProblem(rules({ extraDice: 'lots' }), CARD)).toMatch(/extra damage/);
    expect(trapRulesProblem(rules({ condition: 'prone' }), { ...CARD, saveAbility: null })).toMatch(/needs the save/);
    expect(trapRulesProblem(rules({ setOffBy: 'door' }), CARD)).toMatch(/Choose the door/);
  });

  it('goes with the trigger as it is placed, the save too where only a condition follows it', () => {
    const { result } = renderHook(() => useAreaChoices());
    act(() => { result.current.setKind('trigger'); result.current.setSaveAbility('dex'); result.current.setSaveDc(13); result.current.setTrapRules(rules({ condition: 'restrained' })); });
    expect(result.current.zone('cube', true)).toMatchObject({ kind: 'trigger', damage: null, saveAbility: 'dex', saveDc: 13, condition: 'restrained', conditionLasts: 'removed' });
    expect(result.current.zone('cube', false)).not.toHaveProperty('condition');
    act(() => result.current.setSaveAbility(null));
    expect(result.current.zone('cube', true)).toMatch(/needs the save/);
  });

  it('names a map\'s doors by number and square, and no other wall', () => {
    const wall = (id: string, type: string, x: number, y: number) => ({ id, type, x1: x, y1: y, x2: x, y2: y + 50 }) as WallSegment;
    expect(trapDoors([wall('w', 'wall', 0, 0), wall('a', 'door-closed', 260, 100), wall('b', 'door-locked', 10, 10)], { gridSize: 50 })).toEqual([{ id: 'a', name: 'Door 1 at 6, 3' }, { id: 'b', name: 'Door 2 at 1, 1' }]);
  });
});

describe('the card row\'s second line', () => {
  const line = (over: Partial<TrapRules>) => render(<TrapRulesLine rules={rules(over)} saves />).container;

  it('names what the window holds where nothing is set', () => {
    expect(line({}).textContent).toBe('Attack, condition, set off by, stored spell');
  });

  it('gives each thing set a part of its own, with the heads\' symbols', () => {
    const parts = [...line({ attacks: true, attack: { bonus: 8, count: 2, targets: 'trigger', rangeFt: 20 }, onSave: 'none', condition: 'prone', setOffBy: 'door', spellName: 'Hold Person' }).querySelectorAll('.library-row-parts > span')];
    expect(parts.map((p) => p.textContent)).toEqual(['Attack +8, 2', 'No damage on a save', 'Prone', 'A door', 'Hold Person']);
    expect(parts[0].querySelector('svg')).not.toBeNull();
  });
});

describe('the window', () => {
  const show = (start: Partial<TrapRules> = {}, card = CARD, doors = [{ id: 'd1', name: 'Door 1 at 6, 3' }]) => {
    const onDone = vi.fn(); const onClose = vi.fn();
    render(<TrapRulesWindow rules={rules(start)} card={card} doors={doors} onDone={onDone} onClose={onClose} />);
    return { onDone, onClose };
  };
  const fold = (name: string) => userEvent.click(screen.getByRole('button', { name: new RegExp(`^${name}`) }));
  const press = (name: string) => userEvent.click(screen.getByRole('button', { name }));

  it('hands over what was set with Done', async () => {
    const { onDone, onClose } = show();
    await fold('Attack');
    await userEvent.click(screen.getByRole('switch', { name: 'It attacks' }));
    await userEvent.click(screen.getByRole('radio', { name: 'Random creatures' }));
    await fold('Condition');
    chooseOption(screen.getByRole('combobox', { name: 'Condition on a failed save' }), 'restrained');
    // The other one offers it no more: a trap gives each condition once.
    expect(optionLabels(screen.getByRole('combobox', { name: 'Condition in any case' }))).not.toContain('Restrained');
    chooseOption(screen.getByRole('combobox', { name: 'Escape ability' }), 'str');
    await press('Done');
    expect(onDone).toHaveBeenCalledWith(rules({ attacks: true, attack: { ...NO_TRAP_RULES.attack, targets: 'random' }, condition: 'restrained', escapeAbility: 'str' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('holds a burst of 15 ft typed digit by digit, and a small one to the least a burst has', async () => {
    const { onDone } = show({ burstFt: 10 });
    await fold('Set off by');
    const burst = screen.getByRole('spinbutton', { name: 'Burst radius in feet' });
    await userEvent.clear(burst);
    await userEvent.type(burst, '15');
    expect(burst).toHaveValue(15);
    await userEvent.clear(burst);
    await userEvent.type(burst, '2');
    await press('Done');
    expect(onDone).toHaveBeenCalledWith(rules({ burstFt: 5 }));
  });

  it('keeps the trap as it was with Cancel', async () => {
    const { onDone, onClose } = show();
    await userEvent.click(screen.getByRole('radio', { name: 'None' }));
    await press('Cancel');
    expect(onClose).not.toHaveBeenCalled();
    await press('Discard');
    expect(onDone).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('handed the same rules back where nothing was changed', async () => {
    const start = { attacks: true, always: 'poisoned' as const, burstFt: 15, spellName: 'Hold Person', glyphSlot: 4, spellLevel: 4 };
    const { onDone } = show(start);
    await press('Done');
    expect(onDone).toHaveBeenCalledWith(rules(start));
  });

  it('asks for the door, and says where the map has none', async () => {
    show({ setOffBy: 'door' }, CARD, []);
    await fold('Set off by');
    expect(screen.getByText('This scene has no door.')).toBeTruthy();
    expect(screen.getByRole('alert')).toHaveTextContent('Choose the door that sets it off.');
    expect(screen.getByRole('button', { name: 'Done' })).toBeDisabled();
  });
});
