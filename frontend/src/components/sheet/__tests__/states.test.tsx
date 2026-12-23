// Added for Mistwarden on 2026-12-23.
// The behaviour of the old sheet's death, hit point, form and foot controls, kept by the new one (5d S5b).
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DEV_LIVE } from '@/pages/dev/sheet/live';
import Sheet from '../Sheet';
import { aldric, bear, character, inForm } from './fixtures';

// The Attacks group asks the Item Library for its items: these renders have no query client.
vi.mock('@/components/character-sheets/fifth-edition/components/LibraryLink', async (original) => ({ ...(await original<object>()), useLinkedItems: () => ({ linked: [] }) }));

type Live = typeof DEV_LIVE;
const live = (over: Partial<Live> = {}): Live => ({ ...DEV_LIVE, ...over });
const down = (deathSaves = { successes: 1, failures: 2 }) => character({ ...aldric, hp: { current: 0, maximum: 44, temporary: 0 }, deathSaves });
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const none = (name: string | RegExp) => expect(screen.queryByRole('button', { name })).toBeNull();

describe('a sheet at 0 hit points', () => {
  it('rolls the death save only while it is due, takes a d20 from 1 to 20 by hand, marks by hand and stabilizes', () => {
    const roll = vi.fn(), rollByHand = vi.fn(), toggle = vi.fn(), stabilize = vi.fn(), dismiss = vi.fn();
    const turn = (due: boolean) => live({ deathSave: { due, roll, rollByHand, pending: null, dismiss }, toggleDeathSave: toggle, death: { stabilize, revive: vi.fn() } });
    const view = render(<Sheet character={down()} live={turn(false)} />);
    none('Death save');
    expect(screen.queryByLabelText('Rolled d20')).toBeNull();
    fireEvent.click(button('Failures: 3 of 3'));
    expect(toggle).toHaveBeenCalledWith('failures', 2);
    fireEvent.click(button('Stabilize'));
    expect(stabilize).toHaveBeenCalled();

    view.rerender(<Sheet character={down()} live={turn(true)} />);
    fireEvent.click(button('Death save'));
    expect(roll).toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Rolled d20'), { target: { value: '21' } });
    expect(button('I rolled it').hasAttribute('disabled')).toBe(true);
    fireEvent.change(screen.getByLabelText('Rolled d20'), { target: { value: '14' } });
    fireEvent.click(button('I rolled it'));
    expect(rollByHand).toHaveBeenCalledWith(14);
  });

  it('shows the counts and nothing to press to someone who only looks', () => {
    render(<Sheet character={down()} />);
    expect(screen.getByRole('img', { name: 'Failures: 2 of 3' })).toBeTruthy();
    none(/Death save|Stabilize|Revive|Failures: /);
  });

  it('says what dead means and revives with the chosen spell, with what it gives and takes', () => {
    const revive = vi.fn();
    render(<Sheet character={down({ successes: 0, failures: 3 })} live={live({ death: { stabilize: vi.fn(), revive } })} />);
    expect(screen.getByText('Only magic brings Aldric back.')).toBeTruthy();
    none('Stabilize');
    fireEvent.click(button('Revive'));
    const spells = screen.getByRole('group', { name: 'Revival spells' });
    expect(spells.textContent).toContain('\u22124 penalty');
    fireEvent.click(within(spells).getByRole('button', { name: 'Revive with Raise Dead' }));
    expect(revive).toHaveBeenCalledWith('Raise Dead');
  });
});

describe('the hit point panel', () => {
  const open = () => fireEvent.click(screen.getAllByRole('button', { name: /hit points/i })[0]!);
  const amount = (value: string) => fireEvent.change(screen.getByLabelText('Amount'), { target: { value } });

  it('deals damage on Enter, heals, halves and grants temporary points, and closes after each', () => {
    const hitPoints = vi.fn();
    render(<Sheet character={character()} live={live({ hitPoints })} />);
    const use = (value: string, act: () => void) => { open(); amount(value); act(); expect(screen.queryByLabelText('Amount')).toBeNull(); };
    use('9', () => fireEvent.keyDown(screen.getByLabelText('Amount'), { key: 'Enter' }));
    use('4', () => fireEvent.click(button('Heal')));
    use('9', () => fireEvent.click(button('Half 4')));
    use('6', () => fireEvent.click(button('Temp HP')));
    expect(hitPoints.mock.calls.map((c) => c.slice(0, 3))).toEqual([['damage', 9, false], ['heal', 4, false], ['damage', 4, false], ['temp', 6, false]]);
  });

  it('refuses no number, and at 0 hit points asks for a critical hit and takes the hand row\'s place', () => {
    const hitPoints = vi.fn();
    render(<Sheet character={down()} live={live({ hitPoints })} />);
    open();
    expect(screen.queryByLabelText('Rolled d20')).toBeNull();
    fireEvent.click(button('Damage'));
    expect(screen.getByRole('alert').textContent).toBe('Enter a whole number, 1 or more.');
    expect(hitPoints).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('switch', { name: 'Critical hit' }));
    amount('3');
    fireEvent.click(button('Damage'));
    expect(hitPoints).toHaveBeenCalledWith('damage', 3, true);
  });
});

describe('a character in a form', () => {
  it('switches the view between the form and the own sheet, and reverts', () => {
    const onRevert = vi.fn();
    render(<Sheet character={inForm()} form={{ ...bear, onRevert }} />);
    const which = screen.getByRole('group', { name: 'Which sheet' });
    const own = within(which).getByRole('button', { name: /^Aldric, 38 / });
    fireEvent.click(own);
    expect(own.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(button('Revert from Brown Bear'));
    expect(onRevert).toHaveBeenCalled();
  });

  it('lists the form\'s own senses and traits, on its page only', () => {
    const printed = { senses: 'darkvision 60 ft., passive Perception 13', traits: [{ name: 'Keen Smell', description: 'Advantage on smell.' }] };
    render(<Sheet character={inForm()} form={{ ...bear, printed: printed as typeof bear.printed }} />);
    expect(screen.getByText('Keen Smell')).toBeTruthy();
    expect(screen.getByText(/Darkvision 60 ft\./)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Aldric, 38 / }));
    expect(screen.queryByText('Keen Smell')).toBeNull();
  });
});

describe('the questions at the foot', () => {
  it('rolls the concentration save, lets it end, or closes without one', () => {
    const rollConSave = vi.fn(), endConcentration = vi.fn(), dismissConcentrationCheck = vi.fn();
    render(<Sheet character={character()} live={live({ concentrationCheck: { dc: 10, damage: 9, spell: 'Bless' }, rollConSave, endConcentration, dismissConcentrationCheck })} />);
    expect(screen.getByText(/DC 10 to keep Bless/)).toBeTruthy();
    fireEvent.click(button('Roll CON save'));
    expect(rollConSave).toHaveBeenCalled();
    fireEvent.click(button('Dismiss'));
    expect(dismissConcentrationCheck).toHaveBeenCalledTimes(1);
    expect(endConcentration).not.toHaveBeenCalled();
    fireEvent.click(button('Let it end'));
    expect(endConcentration).toHaveBeenCalled();
  });

  it('applies a potion\'s healing and accepts a proposed death save', () => {
    const applyHeal = vi.fn(), accept = vi.fn();
    render(<Sheet character={down()} live={live({
      pendingHeal: { item: 'Potion of Healing', amount: 7 }, applyHeal,
      deathSave: { ...DEV_LIVE.deathSave, pending: { text: 'Rolled 14: a success.', accept } },
    })} />);
    fireEvent.click(button('Heal 7'));
    fireEvent.click(button('Accept'));
    expect(applyHeal).toHaveBeenCalled();
    expect(accept).toHaveBeenCalled();
  });
});
