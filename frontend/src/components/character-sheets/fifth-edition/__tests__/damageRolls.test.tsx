/**
 * A 5E attack's damage on the read-only sheet is offered as a roll only
 * when the dice parser rolls it, as the Roll... picker offers it. Damage it
 * cannot roll, such as "1d8 slashing", is shown as text that does not look
 * like a roll: its own title gives the parser's reason, in place of the
 * attack's "Click: roll", and a click on it never rolls the attack around it.
 * The click hands the damage to the table, which says why it cannot roll it
 * and sends nothing (useTableRoll).
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { AttacksList } from '../components/AttacksList';
import { getCharacterRolls } from '@/utils/characterRolls';
import { fifthEditionCharacter } from './fifthEditionFixture';

/** The element whose title the browser shows for this one, its own or the nearest above it. */
const shownTitle = (element: HTMLElement) => element.closest('[title]')?.getAttribute('title');

describe("an attack's damage on the sheet", () => {
  it('rolls damage the dice can roll', () => {
    const onRollDamage = vi.fn();
    render(
      <AttacksList
        attacks={[{ name: 'Longsword', attackBonus: 5, damageRoll: '1d8+3', damageType: 'slashing' }]}
        onRollAttack={vi.fn()}
        onRollDamage={onRollDamage}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Damage 1d8+3' }));
    // The type rides in the purpose's line, for the log's header (rollKinds.ts rollParts).
    expect(onRollDamage).toHaveBeenCalledWith('1d8+3', 'Longsword Damage (slashing)', [{ expression: '1d8+3', type: 'slashing' }]);
  });

  it('says the damage is a two-handed melee weapon\'s, for Great Weapon Fighting, and only then', () => {
    const onRollDamage = vi.fn();
    render(
      <AttacksList
        attacks={[
          { name: 'Greatsword', attackBonus: 5, damageRoll: '2d6+3', damageType: 'slashing', range: 5, properties: ['Heavy', 'Two-Handed'] },
          { name: 'Longsword', attackBonus: 5, damageRoll: '1d8+3', damageType: 'slashing', range: 5, properties: ['Versatile (1d10)'] },
          { name: 'Longbow', attackBonus: 5, damageRoll: '1d8+2', damageType: 'piercing', range: 150, properties: ['Heavy', 'Two-Handed'] },
        ]}
        onRollAttack={vi.fn()}
        onRollDamage={onRollDamage}
      />
    );
    for (const name of ['Damage 2d6+3', 'Damage 1d8+3', 'Damage 1d8+2']) fireEvent.click(screen.getByRole('button', { name }));
    expect(onRollDamage.mock.calls.map((call) => call[3])).toEqual([true, undefined, undefined]);
  });

  it('rolls a fixed damage from the square with its damage symbol, as a damage roll', () => {
    const onRollDamage = vi.fn();
    render(<AttacksList attacks={[{ name: 'Unarmed Strike', attackBonus: 1, damageRoll: '5', damageType: 'bludgeoning' }]} onRollAttack={vi.fn()} onRollDamage={onRollDamage} />);
    const button = screen.getByRole('button', { name: 'Damage 5' });
    expect(button.querySelector('svg')).not.toBeNull();
    fireEvent.click(button);
    expect(onRollDamage).toHaveBeenCalledWith('5', 'Unarmed Strike Damage (bludgeoning)', [{ expression: '5', type: 'bludgeoning' }]);
  });

  it('shows damage the dice cannot roll as no roll, and hands a click on it to the table to say why', () => {
    const onRollAttack = vi.fn();
    const onRollDamage = vi.fn();
    render(
      <AttacksList
        attacks={[
          { name: 'Longsword', attackBonus: 5, damageRoll: '1d8 slashing' },
          // Every character is a dice character, but the parser refuses it.
          { name: 'Dagger', attackBonus: 5, damageRoll: '1d4+' },
        ]}
        onRollAttack={onRollAttack}
        onRollDamage={onRollDamage}
      />
    );
    for (const [text, reason] of [
      ['1d8 slashing', 'Invalid dice expression: Missing an operator between "1d8" and "slashing"'],
      ['1d4+', 'Invalid dice expression: Failed to evaluate expression.'],
    ]) {
      const damage = screen.getByText(text);
      fireEvent.click(damage);
      expect(onRollDamage).toHaveBeenLastCalledWith(text, `${text === '1d4+' ? 'Dagger' : 'Longsword'} Damage`);
      expect(shownTitle(damage)).toBe(reason);
      expect(damage.closest('[data-not-a-roll]')).toHaveClass('cursor-default');
    }
    expect(onRollAttack).not.toHaveBeenCalled();
  });

  it('draws damage that does not roll as no button, apart from the attack it belongs to', () => {
    render(
      <AttacksList
        attacks={[{ name: 'Longsword', attackBonus: 5, damageRoll: '1d8 slashing' }]}
        onRollAttack={vi.fn()}
        onRollDamage={vi.fn()}
      />
    );
    const damage = screen.getByText('1d8 slashing').closest('[data-not-a-roll]') as HTMLElement;
    expect(damage).toHaveAttribute('data-not-a-roll');
    expect(damage.tagName).toBe('SPAN');
    // No highlight under the pointer on damage that does not roll (the old row's hover:not-has rule).
    expect(damage).toHaveClass('cursor-default');
    expect(damage.className).not.toMatch(/(^|\s)hover:bg-/);
    // The attack rolls from its own chip; nothing that rolls holds the damage.
    expect(damage.closest('[data-roll]')).toBeNull();
    expect(screen.getByRole('button', { name: 'To hit +5' })).toHaveAttribute('data-roll', '1d20+5');
  });

  it('offers a further damage line as a roll only when the dice can roll it', () => {
    const onRollAttack = vi.fn();
    const onRollDamage = vi.fn();
    render(
      <AttacksList
        attacks={[{
          name: 'Longsword',
          attackBonus: 5,
          damageRoll: '1d8+3',
          additionalDamage: [
            { label: 'Two-handed', damageRoll: '1d10+3' },
            { label: 'Flame Tongue', damageRoll: '2d6 fire' },
          ],
        }]}
        onRollAttack={onRollAttack}
        onRollDamage={onRollDamage}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Two-handed 1d10+3' }));
    expect(onRollDamage).toHaveBeenCalledTimes(1);
    expect(onRollDamage).toHaveBeenCalledWith('1d10+3', 'Longsword Damage (Two-handed)', [{ expression: '1d10+3', type: null }]);

    const unrollable = screen.getByText('2d6 fire');
    fireEvent.click(unrollable);
    expect(onRollDamage).toHaveBeenLastCalledWith('2d6 fire', 'Longsword Damage (Flame Tongue)');
    expect(onRollAttack).not.toHaveBeenCalled();
    expect(shownTitle(unrollable)).toBe('Invalid dice expression: Missing an operator between "2d6" and "fire"');
    expect(unrollable.closest('[data-not-a-roll]')).toHaveClass('cursor-default');
    expect(unrollable.closest('span.cursor-default')).toHaveAttribute('data-not-a-roll');
  });
});

describe('a damage roll\'s name', () => {
  // The sheet named a further damage line "Longsword — Two-handed" and the
  // Roll... picker "Longsword Damage (Two-handed)", so the Dice panel named
  // one roll two ways. Both take it from rollPurposes.ts now.
  it('is the one the Roll... picker gives the same roll', () => {
    const attack = { name: 'Longsword', attackBonus: 5, damageRoll: '1d8+3', additionalDamage: [{ label: 'Two-handed', damageRoll: '1d10+3' }] };
    const onRollAttack = vi.fn();
    const onRollDamage = vi.fn();
    render(<AttacksList attacks={[attack]} onRollAttack={onRollAttack} onRollDamage={onRollDamage} />);
    fireEvent.click(screen.getByRole('button', { name: 'Damage 1d8+3' }));
    fireEvent.click(screen.getByRole('button', { name: 'Two-handed 1d10+3' }));
    fireEvent.click(screen.getByRole('button', { name: 'To hit +5' }));
    const sheet = fifthEditionCharacter({ attacks: [attack] });
    const picker = getCharacterRolls(sheet.gameSystem, sheet.data).combat;
    const option = (expression: string) => picker.find((roll) => roll.expression === expression);
    const named = (expression: string) => option(expression)?.purpose;
    // Its typed parts are the same too.
    expect(onRollDamage.mock.calls).toEqual(['1d8+3', '1d10+3'].map((e) => [e, named(e), option(e)?.damageParts]));
    expect(onRollAttack.mock.calls[0]?.[1]).toBe(named('1d20+5'));
  });
});
