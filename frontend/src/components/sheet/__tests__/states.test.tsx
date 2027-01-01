// Added for Mistwarden on 2026-12-23.
// The behaviour of the old sheet's death, hit point, form and foot controls, kept by the new one (5d S5b).
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DEV_LIVE } from '@/pages/dev/sheet/live';
import { useGameStore } from '@/stores/gameStore';
import { srdSpellEffect } from '@/utils/rules/effects/srdSpells';
import { settle } from '@/components/character-sheets/fifth-edition/components/justShown';
import Sheet from '../Sheet';
import { aldric, bear, character, effect, inForm } from './fixtures';

// The Attacks group asks the Item Library for its items: these renders have no query client.
vi.mock('@/components/character-sheets/fifth-edition/components/LibraryLink', async (original) => ({ ...(await original<object>()), useLinkedItems: () => ({ linked: [] }) }));

type Live = typeof DEV_LIVE;
const live = (over: Partial<Live> = {}): Live => ({ ...DEV_LIVE, ...over });
const aldricId = character().id;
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
    // Scrolling does not shrink the head and take the number with it.
    const body = screen.getByRole('tabpanel');
    Object.entries({ scrollTop: 50, scrollHeight: 2000 }).forEach(([key, value]) => Object.defineProperty(body, key, { configurable: true, writable: true, value }));
    fireEvent.scroll(body);
    expect((screen.getByLabelText('Rolled d20') as HTMLInputElement).value).toBe('14');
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
    expect(document.body.textContent).toContain('The penalty counts for attacks, saves and checks.');
    fireEvent.click(within(spells).getByRole('button', { name: 'Revive with Raise Dead' }));
    expect(revive).toHaveBeenCalledWith('Raise Dead');
  });
});

// Its button is in the whole head alone, and the notice over the map stays away while the sheet is in sight.
describe('a death save that comes due while the head is shrunk', () => {
  it('opens the head for as long as it is due', () => {
    const turn = (due: boolean) => live({ deathSave: { due, roll: vi.fn(), rollByHand: vi.fn(), pending: null, dismiss: vi.fn() } });
    const view = render(<Sheet character={down()} live={turn(false)} />);
    const panel = screen.getByRole('tabpanel');
    for (const [key, value] of Object.entries({ scrollTop: 50, scrollHeight: 2000, clientHeight: 400 })) Object.defineProperty(panel, key, { configurable: true, writable: true, value });
    fireEvent.scroll(panel);
    none('Failures: 3 of 3');
    view.rerender(<Sheet character={down()} live={turn(true)} />);
    expect(button('Death save')).toBeInTheDocument();
    view.rerender(<Sheet character={down()} live={turn(false)} />);
    none('Failures: 3 of 3');
  });
});

describe('the hit point panel', () => {
  const open = () => fireEvent.click(screen.getAllByRole('button', { name: /hit points/i })[0]!);
  const amount = (value: string) => fireEvent.change(screen.getByLabelText('Amount'), { target: { value } });

  it('deals damage on Enter, heals, halves and grants temporary points, and closes after each', () => {
    const hitPoints = vi.fn();
    render(<Sheet character={character()} live={live({ hitPoints })} />);
    const use = (value: string, act: () => void) => { open(); amount(value); act(); expect(screen.queryByLabelText('Amount')).toBeNull(); };
    const more = (name: string) => { fireEvent.click(button('More for the hit points')); fireEvent.click(button(name)); };
    use('9', () => fireEvent.keyDown(screen.getByLabelText('Amount'), { key: 'Enter' }));
    use('4', () => fireEvent.click(button('Heal')));
    use('9', () => more('Half damage 4'));
    use('6', () => more('Temporary hit points'));
    expect(hitPoints.mock.calls.map((c) => c.slice(0, 3))).toEqual([['damage', 9, false], ['heal', 4, false], ['damage', 4, false], ['temp', 6, false]]);
  });

  it('refuses no number, and at 0 hit points asks for a critical hit and takes the hand row\'s place', () => {
    const hitPoints = vi.fn();
    render(<Sheet character={down()} live={live({ hitPoints })} />);
    open();
    expect(screen.queryByLabelText('Rolled d20')).toBeNull();
    const off = () => ['Damage', 'Heal'].map((name) => (button(name) as HTMLButtonElement).disabled);
    expect(off()).toEqual([true, true]);
    amount('0');
    expect(off()).toEqual([true, true]);
    amount('2');
    expect(off()).toEqual([false, false]);
    amount('');
    fireEvent.keyDown(screen.getByLabelText('Amount'), { key: 'Enter' });
    expect(screen.getByRole('alert').textContent).toBe('Enter a whole number, 1 or more.');
    expect(hitPoints).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('switch', { name: 'Critical hit' }));
    amount('3');
    fireEvent.click(button('Damage'));
    expect(hitPoints).toHaveBeenCalledWith('damage', 3, true);
  });
});

// 5d S5b, second round: what the readers of the first round found.
describe('the hit point panel, second round', () => {
  const open = () => fireEvent.click(button(/^Hit points/));
  const up = (deathSaves = { successes: 0, failures: 2 }) => character({ ...aldric, deathSaves });
  /** Behind the panel's "...", the window every way to the maximum opens. */
  const maximumWindow = () => { open(); fireEvent.click(button('More for the hit points')); fireEvent.click(button('Hit point maximum')); return screen.getByRole('dialog', { name: 'Hit point maximum' }); };
  const typeMaximum = (value: string) => {
    const dialog = maximumWindow();
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Hit point maximum' }), { target: { value } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Done' }));
    return dialog;
  };
  const savesFromMenu = () => { fireEvent.click(button('More for the hit points')); fireEvent.click(button('Death saves')); };

  it('keeps left-over death save marks at hand above 0 hit points and clears them', () => {
    const toggle = vi.fn(), clear = vi.fn();
    render(<Sheet character={up()} live={live({ toggleDeathSave: toggle, clearDeathSaves: clear })} />);
    open();
    expect(screen.queryByRole('group', { name: 'Death saves' })).toBeNull();
    savesFromMenu();
    const row = screen.getByRole('group', { name: 'Death saves' });
    fireEvent.click(within(row).getByRole('button', { name: 'Failures: 2 of 3' }));
    expect(toggle).toHaveBeenCalledWith('failures', 1);
    fireEvent.click(within(row).getByRole('button', { name: 'Clear' }));
    expect(clear).toHaveBeenCalled();
  });

  it('has no death save row with empty counters, and none twice while dying', () => {
    const view = render(<Sheet character={up({ successes: 0, failures: 0 })} live={live()} />);
    open();
    fireEvent.click(button('More for the hit points'));
    none('Death saves');
    view.unmount();
    render(<Sheet character={down()} live={live()} />);
    open();
    fireEvent.click(button('More for the hit points'));
    none('Death saves');
  });

  it('marks nothing in the head of a stable character, and corrects it in the panel', () => {
    render(<Sheet character={down({ successes: 3, failures: 0 })} live={live()} />);
    none(/Successes: /);
    open();
    savesFromMenu();
    expect(within(screen.getByRole('group', { name: 'Death saves' })).getByRole('button', { name: 'Successes: 3 of 3' })).toBeTruthy();
  });

  it('holds the press that follows Damage, so Stabilize cannot be hit by the same finger', () => {
    const stabilize = vi.fn();
    render(<Sheet character={down()} live={live({ death: { stabilize, revive: vi.fn() } })} />);
    open();
    fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '3' } });
    fireEvent.click(button('Damage'));
    // Only now: the presses up to here must pass although a test before this one just said justShown.
    settle.ms = 350;
    fireEvent.click(button('Stabilize'), { detail: 1 });
    expect(stabilize).not.toHaveBeenCalled();
    settle.ms = 0;
  });

  it('holds a press on what moves up after Damage, a roll included', () => {
    const roll = vi.fn(async () => true);
    render(<Sheet character={character()} live={live()} onRoll={roll} />);
    open();
    fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '3' } });
    fireEvent.click(button('Damage'));
    // Only now: the presses up to here must pass although a test before this one just said justShown.
    settle.ms = 350;
    fireEvent.click(button(/^Strength saving throw/), { detail: 1 });
    expect(roll).not.toHaveBeenCalled();
    settle.ms = 0;
  });

  it('takes a typed maximum as the sum the head shows, effects included', () => {
    act(() => useGameStore.setState({ effects: [effect('Aid', { effect: srdSpellEffect('Aid')! })] }));
    const setMax = vi.fn();
    render(<Sheet character={character()} live={live({ setMaxHitPoints: setMax })} />);
    const dialog = maximumWindow();
    // It opens on the number the head shows.
    expect(within(dialog).getByRole('textbox')).toHaveValue('49');
    expect(dialog.textContent).toContain('Type the total: +5 from effects is in it.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    typeMaximum('51');
    expect(setMax).toHaveBeenCalledWith(46);
    typeMaximum('5');
    expect(screen.getByRole('alert').textContent).toBe('The maximum is more than the +5 from effects.');
    act(() => useGameStore.setState({ effects: [] }));
  });

  it('shows half the maximum at exhaustion 4, once, and takes a typed one as the maximum that comes back', () => {
    const setMax = vi.fn();
    const c = character();
    const hp = (c.data as unknown as { hp: { maximum: number } }).hp;
    act(() => useGameStore.setState({ effects: [effect('Aid', { effect: srdSpellEffect('Aid')! })] }));
    const { container } = render(<Sheet character={{ ...c, data: { ...c.data, exhaustionLevel: 4 } } as typeof c} live={live({ setMaxHitPoints: setMax })} />);
    const half = Math.floor((hp.maximum + 5) / 2);
    expect(container.textContent).toContain(`max ${half} while exhausted`);
    typeMaximum('50');
    expect(setMax).toHaveBeenCalledWith(45);
    act(() => useGameStore.setState({ effects: [] }));
  });

  it('gives temporary hit points with a button of their own, off without a number', () => {
    const hitPoints = vi.fn();
    render(<Sheet character={character()} live={live({ hitPoints })} />);
    open();
    expect(button('Temporary hit points')).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '8' } });
    fireEvent.click(button('Temporary hit points'));
    expect(hitPoints).toHaveBeenCalledWith('temp', 8, false);
    expect(screen.queryByLabelText('Amount')).toBeNull();
  });

  it('takes the maximum back to what the classes give', () => {
    const setMax = vi.fn();
    render(<Sheet character={character({ ...aldric, hitDice: [{ class: 'Paladin', die: 'd10', maximum: 5, remaining: 5 }], hp: { current: 38, maximum: 60, temporary: 0 } })} live={live({ setMaxHitPoints: setMax })} />);
    const dialog = maximumWindow();
    // 10 and four times 6, Constitution +2 on each of five levels.
    expect(dialog.textContent).toContain('Your classes give 44.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Back to 44' }));
    expect(setMax).toHaveBeenCalledWith(44);
  });

  it('sets the maximum, not in a form', () => {
    const setMax = vi.fn();
    const view = render(<Sheet character={character()} live={live({ setMaxHitPoints: setMax })} />);
    typeMaximum('50');
    expect(setMax).toHaveBeenCalledWith(50);
    view.unmount();
    render(<Sheet character={inForm()} form={bear} live={live()} />);
    open();
    fireEvent.click(button('More for the hit points'));
    none('Hit point maximum');
    expect(screen.getByText('Damage past 0 goes to Aldric, and the form ends.')).toBeTruthy();
  });

  it('closes when the sheet becomes a form it cannot show', () => {
    const view = render(<Sheet character={character(aldric, { campaignId: 'k1' })} live={live()} />);
    open();
    expect(screen.getByLabelText('Amount')).toBeTruthy();
    view.rerender(<Sheet character={inForm()} live={live()} />);
    expect(screen.queryByLabelText('Amount')).toBeNull();
  });
});

describe('a form and a revival, second round', () => {
  it('counts the own hit points against the maximum the effects give', () => {
    act(() => useGameStore.setState({ effects: [effect('Aid', { effect: srdSpellEffect('Aid')! })] }));
    render(<Sheet character={inForm()} form={bear} />);
    expect(screen.getByRole('button', { name: /^Aldric, 38 \/ 49 / })).toBeTruthy();
    act(() => useGameStore.setState({ effects: [] }));
  });

  it('offers no Revert where the form page gives none', () => {
    render(<Sheet character={inForm()} form={bear} onRevertForm={vi.fn()} />);
    none(/Revert/);
  });

  it('says where the form\'s hit points are changed, from the own sheet', () => {
    render(<Sheet character={inForm()} form={bear} live={live()} />);
    fireEvent.click(screen.getByRole('button', { name: /^Aldric, 38 / }));
    fireEvent.click(screen.getByRole('img', { name: /^Hit points 38/ }));
    expect(screen.getByRole('tooltip', {}).textContent).toBe('Damage goes to Brown Bear first. Change hit points there.');
  });

  it('drops the revival window when another device has revived', () => {
    const death = { stabilize: vi.fn(), revive: vi.fn() };
    const view = render(<Sheet character={down({ successes: 0, failures: 3 })} live={live({ death })} />);
    fireEvent.click(button('Revive'));
    expect(screen.getByRole('group', { name: 'Revival spells' })).toBeTruthy();
    view.rerender(<Sheet character={character()} live={live({ death })} />);
    view.rerender(<Sheet character={down({ successes: 0, failures: 3 })} live={live({ death })} />);
    expect(screen.queryByRole('group', { name: 'Revival spells' })).toBeNull();
  });

  const fight = (turnId: string) => act(() => useGameStore.setState((st) => ({ combat: { ...st.combat, active: true, turnId, combatants: [{ id: 'c1', characterId: aldricId }] as never } })));
  const noFight = () => act(() => useGameStore.setState((st) => ({ combat: { ...st.combat, active: false, turnId: undefined as never, combatants: [] } })));
  const state = (deathSave: Live['deathSave'], more: Partial<Live> = {}) => live({ deathSave, death: { stabilize: vi.fn(), revive: vi.fn() }, ...more });
  const rolled = { text: 'Rolled 14: 1 success. Apply it?', title: '14 is a success', line: 'Death save, rolled by hand.', accept: vi.fn() };
  const due = { due: true, own: true, roll: vi.fn(), rollByHand: vi.fn(), pending: null, dismiss: vi.fn() };
  const d20 = () => screen.getByLabelText('Rolled d20') as HTMLInputElement;

  it('keeps the owner\'s roll controls in place and off while a rolled d20 waits, in the turn and after it', () => {
    fight('t1');
    const toggle = vi.fn();
    const view = render(<Sheet character={down()} live={state(due)} />);
    fireEvent.change(d20(), { target: { value: '14' } });
    fireEvent.click(button('I rolled it'));
    view.rerender(<Sheet character={down()} live={state({ ...due, due: false, pending: rolled }, { toggleDeathSave: toggle })} />);
    expect(d20().value).toBe('14');
    expect(screen.getByText('14 is a success')).toBeTruthy();
    // Off but still there and focusable, so that the reason is reachable.
    const off = () => [button('Death save'), button('I rolled it'), d20(), button('Failures: 3 of 3')].map((el) => el.getAttribute('aria-disabled'));
    expect(off()).toEqual(['true', 'true', 'true', 'true']);
    for (const el of [button('Death save'), button('I rolled it'), d20(), button('Failures: 3 of 3')]) expect(el).toHaveAccessibleDescription('Accept or dismiss the roll first.');
    fireEvent.click(button('Death save'));
    fireEvent.click(button('I rolled it'));
    fireEvent.click(button('Failures: 3 of 3'));
    fireEvent.keyDown(d20(), { key: 'Enter' });
    expect(due.roll).not.toHaveBeenCalled();
    expect(due.rollByHand).toHaveBeenCalledTimes(1);
    expect(toggle).not.toHaveBeenCalled();
    expect((button('Stabilize') as HTMLButtonElement).disabled).toBe(false);
    fight('t2');
    expect(d20().value).toBe('');
    expect(off()).toEqual(['true', 'true', 'true', 'true']);
    // The character's next turn, the proposal still open: still off.
    view.rerender(<Sheet character={down()} live={state({ ...due, pending: rolled })} />);
    expect(off()).toEqual(['true', 'true', 'true', 'true']);
    noFight();
  });

  it('gives the DM no roll controls while a rolled d20 waits, in the turn and after it', () => {
    fight('t1');
    const gm = state({ ...due, due: false, own: false, pending: rolled });
    render(<Sheet character={down()} live={gm} />);
    for (const turnId of ['t1', 't2']) {
      fight(turnId);
      none('Death save');
      none('I rolled it');
      expect(screen.queryByLabelText('Rolled d20')).toBeNull();
      expect(button('Accept')).toBeTruthy();
      expect(button('Dismiss')).toBeTruthy();
    }
    noFight();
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
    expect(screen.getByText(/While you are a Brown Bear, its AC, Speed, Initiative/)).toBeTruthy();
    fireEvent.click(button('Revert from Brown Bear'));
    expect(onRevert).toHaveBeenCalled();
  });

  it('says on the form\'s page whose the six abilities are', () => {
    const view = render(<Sheet character={inForm()} form={bear} />);
    const said = () => view.container.querySelector('[data-form-switch]')!.textContent;
    expect(said()).toContain('STR, DEX and CON are the Brown Bear\'s, INT, WIS and CHA are Aldric\'s own.');
    fireEvent.click(within(screen.getByRole('group', { name: 'Which sheet' })).getByRole('button', { name: /^Aldric, 38 / }));
    expect(said()).not.toContain('are Aldric\'s own');
    view.unmount();
    const polymorphed = inForm();
    const data = polymorphed.data as { hp: { form: { mind: string } } };
    const changed = render(<Sheet character={{ ...polymorphed, data: { ...data, hp: { ...data.hp, form: { ...data.hp.form, mind: 'form' } } } as never }} form={bear} />);
    // Polymorph leaves none of the character's own scores: no line says so.
    expect(changed.container.textContent).not.toContain('abilities are');
  });

  it('lists the form\'s own senses and traits, on its page only', () => {
    const printed = { senses: 'darkvision 60 ft., passive Perception 13', traits: [{ name: 'Keen Smell', description: 'Advantage on smell.' }] };
    render(<Sheet character={inForm()} form={{ ...bear, printed: printed as typeof bear.printed }} />);
    expect(screen.getByText('Keen Smell')).toBeTruthy();
    expect(screen.getByText(/Darkvision 60 ft\./)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Aldric, 38 / }));
    expect(screen.queryByText('Keen Smell')).toBeNull();
  });

  it('lists the form\'s bonus actions, legendary actions and languages', () => {
    const printed = {
      languages: 'Common, Sylvan', bonusActions: [{ name: 'Quick Hop', description: 'It moves 10 feet.' }],
      legendaryActions: [{ name: 'Tail Sweep', description: 'One creature is knocked over.' }],
    };
    render(<Sheet character={inForm()} form={{ ...bear, printed: printed as typeof bear.printed }} />);
    for (const name of ['Quick Hop', 'Tail Sweep']) expect(screen.getByText(name)).toBeTruthy();
    expect(screen.getByText('Sylvan')).toBeTruthy();
    // A dash is the library's "none".
    fireEvent.click(screen.getByRole('button', { name: /^Aldric, 38 / }));
    expect(screen.queryByText('Quick Hop')).toBeNull();
  });
});

describe('the questions at the foot', () => {
  it('rolls the concentration save, lets it end, or closes without one', () => {
    const rollConSave = vi.fn(), endConcentration = vi.fn(), dismissConcentrationCheck = vi.fn();
    const ask = (concentrationMode: 'suggest' | 'manual') => <Sheet character={character()} live={live({ concentrationMode, concentrationCheck: { dc: 10, damage: 9, spell: 'Bless' }, rollConSave, endConcentration, dismissConcentrationCheck })} />;
    const view = render(ask('suggest'));
    expect(screen.getByText(/DC 10 to keep Bless/)).toBeTruthy();
    // A save rolled with real dice is closed by the X, in every mode.
    fireEvent.click(button('Dismiss'));
    expect(dismissConcentrationCheck).toHaveBeenCalledTimes(1);
    // The dice an effect adds are on the button too.
    act(() => useGameStore.setState({ effects: [effect('Bless', { effect: srdSpellEffect('Bless')! })] }));
    fireEvent.click(button('Roll +2 + 1d4'));
    expect(rollConSave).toHaveBeenCalled();
    act(() => useGameStore.setState({ effects: [] }));
    view.rerender(ask('manual'));
    fireEvent.click(button('Dismiss'));
    expect(dismissConcentrationCheck).toHaveBeenCalledTimes(2);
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

// Ported from the old sheet's tests (formSheet, sheetWithoutHp, deathSaveTurn), and the views they left out.
describe('the states as the old sheet held them', () => {
  it('says the form and ends it without its page, and says nothing of a form left on a sheet without a campaign', () => {
    const revert = vi.fn();
    const view = render(<Sheet character={inForm()} onRevertForm={revert} />);
    expect(screen.getByText('You are a Brown Bear.')).toBeTruthy();
    expect(screen.queryByRole('group', { name: 'Which sheet' })).toBeNull();
    fireEvent.click(button('Revert from Brown Bear'));
    expect(revert).toHaveBeenCalled();
    view.unmount();
    render(<Sheet character={{ ...inForm(), campaignId: null }} onRevertForm={revert} />);
    expect(screen.queryByText('You are a Brown Bear.')).toBeNull();
  });

  it('gives a reader of the form no Revert', () => {
    render(<Sheet character={inForm()} form={bear} />);
    none(/Revert/);
  });

  it('renders a sheet sent without its hit points, without a hit point line and without NaN', () => {
    const { container } = render(<Sheet character={character({ ...aldric, hp: undefined })} live={live()} />);
    none(/^Hit points/);
    expect(container.textContent).not.toContain('NaN');
  });

  it('gives the game master marks, Stabilize, Revive and a proposal to accept, but not the player\'s roll', () => {
    const accept = vi.fn(), toggle = vi.fn(), revive = vi.fn(), stabilize = vi.fn();
    const gm = live({ toggleDeathSave: toggle, death: { stabilize, revive }, deathSave: { due: false, pending: { text: 'Rolled 14: a success.', accept }, dismiss: vi.fn() } });
    const view = render(<Sheet character={down()} live={gm} />);
    none('Death save');
    expect(screen.queryByLabelText('Rolled d20')).toBeNull();
    fireEvent.click(button('Successes: 2 of 3'));
    fireEvent.click(button('Stabilize'));
    fireEvent.click(button('Accept'));
    expect(toggle).toHaveBeenCalled();
    expect(stabilize).toHaveBeenCalled();
    expect(accept).toHaveBeenCalled();
    view.rerender(<Sheet character={down({ successes: 0, failures: 3 })} live={gm} />);
    expect(button('Revive')).toBeTruthy();
  });

  it('says a failed concentration save, with End where the table does not end it itself', () => {
    const endConcentration = vi.fn(), dismiss = vi.fn();
    const failed = (mode: 'auto' | 'suggest') => live({ concentrationMode: mode, endConcentration, dismissConcentrationCheck: dismiss, concentrationCheck: { dc: 10, damage: 9, spell: 'Bless', result: { total: 7, passed: false } } });
    const view = render(<Sheet character={character()} live={failed('suggest')} />);
    expect(document.querySelector('[data-dc]')?.parentElement?.textContent).toBe('7 against DC 10 ');
    fireEvent.click(button('End concentration'));
    expect(endConcentration).toHaveBeenCalled();
    view.rerender(<Sheet character={character()} live={failed('auto')} />);
    expect(screen.getByText(/concentration ended/)).toBeTruthy();
    none('End concentration');
    fireEvent.click(button('Dismiss'));
    expect(dismiss).toHaveBeenCalled();
  });

  it('offers a stored failed save in every mode: the spell still runs', () => {
    render(<Sheet character={character()} live={live({ concentrationMode: 'auto', concentrationCheck: { dc: 10, damage: 9, spell: 'Bless', offer: true, result: { total: 7, passed: false } } })} />);
    expect(screen.queryByText(/concentration ended/)).toBeNull();
    expect(button('End concentration')).toBeTruthy();
    expect(button('Keep it')).toBeTruthy();
  });

  it('follows the sheet while the hit point panel is open', () => {
    const view = render(<Sheet character={character()} live={live()} />);
    fireEvent.click(button(/^Hit points/));
    fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '3' } });
    expect(screen.queryByRole('switch', { name: 'Critical hit' })).toBeNull();
    view.rerender(<Sheet character={down()} live={live()} />);
    expect(screen.getByRole('switch', { name: 'Critical hit' })).toBeTruthy();
    expect((screen.getByLabelText('Amount') as HTMLInputElement).value).toBe('3');
  });
});
