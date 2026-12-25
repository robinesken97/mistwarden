// Added for Mistwarden on 2026-12-23.
/**
 * The new sheet's Effects tab (components/sheet/tab-effects): what the old sheet's ActiveEffects, Inspiration and
 * concentration did, on the new rows. A reader without `live` and without a connection has nothing to press.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthContext } from '@/contexts/AuthContext';
import { useGameStore } from '@/stores/gameStore';
import type { EffectView } from '@/types/effects';
import { CAMPAIGN_ROLE_SHORT } from '@/utils/campaignRoles';
import { CampaignRole } from '@/types';
import { forgetCasts, noteDispelCast } from '@/utils/spellTurn';
import { srdSpellEffect } from '@/utils/rules/effects/srdSpells';
import Sheet from '../Sheet';
import { effectSummary } from '../tab-effects/model';
import { api } from '@/services/api';
import type { SheetProps } from '../types';
import { aldric, bear, character } from './fixtures';

const socket = { emitEffectEnd: vi.fn(), emitEffectAccept: vi.fn(), emitEffectDispel: vi.fn(), escapeEffect: vi.fn() };
let connected = true;
vi.mock('@/contexts/WebSocketContext', () => ({ useOptionalWebSocket: () => (connected ? { socket } : undefined), useWebSocket: () => ({ socket }) }));

const view = (name: string, over: Partial<EffectView> = {}): EffectView => ({
  id: `fx-${name}`, targetCharacterId: 'c1', remainingRounds: null, pending: false, concentration: false, canEnd: true, canAccept: false,
  effect: { name, source: { kind: 'spell', name }, modifiers: [] }, ...over,
} as unknown as EffectView);
const shield = view('Shield of Faith', { remainingRounds: 10, sourceCharacterId: 'other' });

const live = () => ({ endConcentration: vi.fn(), endEffect: vi.fn(), addEffect: vi.fn(), toggleCondition: vi.fn(), changeExhaustion: vi.fn() });
const DISPEL = { level: 3, name: 'Dispel Magic', prepared: true };
const slots = (expended: number) => ({ '3': { total: 2, expended } });
const caster = (spellcasting: object = {}) => ({ ...aldric, class: 'Wizard', classes: [{ name: 'Wizard', level: 9 }], spellcasting: { ability: 'intelligence', slots: slots(0), spells: [DISPEL], ...spellcasting } });

function show(data: object = aldric, props: Partial<SheetProps> = {}, over: object | null = live()) {
  // The first tab, which this does not look at, needs more around it.
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Sheet character={character(data)} live={(over ?? undefined) as never} content={{ sheet: () => null }} {...props} />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole('tab', { name: /Effects/ }));
  return within(screen.getByRole('tabpanel'));
}
/** The whole row (its open details included) that names `title`. */
const row = (panel: ReturnType<typeof show>, title: string) => panel.getByText(title, { ignore: 'option' }).closest('[data-row-item]') as HTMLElement;
const press = (panel: ReturnType<typeof show>, title: string, button: string | RegExp) => userEvent.click(within(row(panel, title)).getByRole('button', { name: button }));
const open = (panel: ReturnType<typeof show>, title: string) => userEvent.click(panel.getByText(title));

beforeEach(() => {
  cleanup();
  connected = true;
  Object.values(socket).forEach((fn) => fn.mockReset());
  useGameStore.getState().clearGameState();
  forgetCasts();
});

describe('concentration and inspiration', () => {
  it('ends the concentration, and lists it while down too', async () => {
    const actions = live();
    const panel = show({ ...aldric, hp: { current: 0, maximum: 44 } }, {}, actions);
    await press(panel, 'Bless', 'End Bless');
    expect(actions.endConcentration).toHaveBeenCalled();
    expect(panel.getByText('Inspiration')).toBeTruthy();
  });

  it('spends a point with Use; none held is no row', async () => {
    const use = vi.fn();
    const panel = show({ ...aldric, inspiration: 2 }, { inspirationAsPoints: true, onUseInspiration: use });
    expect(row(panel, 'Inspiration').textContent).toContain('2 points');
    await press(panel, 'Inspiration', 'Use Inspiration');
    expect(use).toHaveBeenCalled();
    cleanup();
    expect(show({ ...aldric, inspiration: false }, { onUseInspiration: use }).queryByText('Inspiration')).toBeNull();
  });

  it('lets the GM take one', async () => {
    const adjust = vi.fn();
    const panel = show({ ...aldric, inspiration: true }, { onAdjustInspiration: adjust });
    await press(panel, 'Inspiration', 'Take Inspiration');
    expect(adjust).toHaveBeenCalledWith(-1);
  });
});

describe('the table\'s effects', () => {
  it('says the rounds left and ends on End; none where it may not be ended', async () => {
    useGameStore.setState({ effects: [shield] });
    const panel = show();
    expect(row(panel, 'Shield of Faith').textContent).toContain('10 rounds');
    await press(panel, 'Shield of Faith', 'End Shield of Faith');
    expect(socket.emitEffectEnd).toHaveBeenCalledWith('fx-Shield of Faith');
    cleanup();
    useGameStore.setState({ effects: [{ ...shield, canEnd: false }] });
    expect(within(row(show(), 'Shield of Faith')).queryByRole('button', { name: 'End Shield of Faith' })).toBeNull();
  });

  it('says a proposal waits for the GM, who accepts it or declines it', async () => {
    useGameStore.setState({ effects: [view('Haste', { pending: true, canAccept: true })] });
    const panel = show();
    expect(row(panel, 'Haste').textContent).toContain(`Waiting for the ${CAMPAIGN_ROLE_SHORT[CampaignRole.GM]}`);
    await press(panel, 'Haste', 'Accept Haste');
    expect(socket.emitEffectAccept).toHaveBeenCalledWith('fx-Haste');
    await open(panel, 'Haste');
    await press(panel, 'Haste', 'Decline Haste');
    expect(socket.emitEffectEnd).toHaveBeenCalledWith('fx-Haste');
  });

  it('is not listed for another character', () => {
    useGameStore.setState({ effects: [{ ...shield, targetCharacterId: 'someone-else' }] });
    expect(show().queryByText('Shield of Faith')).toBeNull();
  });
});

describe('breaking free', () => {
  const net = (over: Partial<EffectView> = {}) => view('Net', { effect: { name: 'Net', source: { kind: 'item', name: 'Net' }, modifiers: [{ kind: 'condition', condition: 'restrained' }], tone: 'harmful', escape: { dc: 10, ability: 'str' } } as never, ...over });
  /** A page signed in as `userId`, with the character's token `controlledBy` them or another. */
  const held = (effect: EffectView, controlledBy = 'me') => {
    useGameStore.setState({ effects: [effect], tokens: { t1: { id: 't1', name: 'Aldric', characterId: 'c1', controlledBy } } as never });
    render(
      <AuthContext.Provider value={{ user: { id: 'me' } } as never}>
        <QueryClientProvider client={new QueryClient()}><Sheet character={character(aldric)} live={live() as never} content={{ sheet: () => null }} /></QueryClientProvider>
      </AuthContext.Provider>,
    );
    fireEvent.click(screen.getByRole('tab', { name: /Effects/ }));
    return within(screen.getByRole('tabpanel'));
  };

  it('says the DC, asks for the token, and says a failure on the row', async () => {
    socket.escapeEffect.mockResolvedValue({ ok: true, free: false, total: 7, dc: 10 });
    const panel = held(net());
    expect(row(panel, 'Net').textContent).toContain('DC 10');
    await press(panel, 'Net', 'Escape Net');
    expect(socket.escapeEffect).toHaveBeenCalledWith({ effectId: 'fx-Net', tokenId: 't1', requestId: expect.any(String) });
    expect((await panel.findByRole('status')).textContent).toBe('Still held: 7 against DC 10.');
    // Ending it by hand stays, in the opened row.
    await press(panel, 'Net', 'Remove Net');
    expect(socket.emitEffectEnd).toHaveBeenCalledWith('fx-Net');
  });

  it('is offered on a grapple too, whoever holds them told or not', () => {
    for (const name of ['Grapple', 'Unknown']) {
      cleanup();
      const panel = held(view('Grappled', { effect: { name: 'Grappled', source: { kind: 'condition', name }, modifiers: [{ kind: 'condition', condition: 'grappled' }], tone: 'harmful' } as never }));
      expect(within(row(panel, 'Grappled')).getByRole('button', { name: 'Escape Grappled' })).toBeTruthy();
    }
  });

  it('is not offered to who may not act for the character, on a proposal, or on an effect that says nothing of it', () => {
    expect(within(row(held(net(), 'other'), 'Net')).queryByRole('button', { name: /^Escape/ })).toBeNull();
    cleanup();
    expect(within(row(held(net({ pending: true })), 'Net')).queryByRole('button', { name: /^Escape/ })).toBeNull();
    cleanup();
    expect(within(row(held(shield), 'Shield of Faith')).queryByRole('button', { name: /^Escape/ })).toBeNull();
  });

  it("says the server's refusal, and sends the same try again where no answer came", async () => {
    socket.escapeEffect.mockResolvedValueOnce({ ok: false, error: 'No answer from the server.', local: true }).mockResolvedValue({ ok: false, error: 'The action is used this turn.' });
    const panel = held(net());
    await press(panel, 'Net', 'Escape Net');
    await press(panel, 'Net', 'Escape Net');
    expect((await panel.findByRole('status')).textContent).toBe('The action is used this turn.');
    await press(panel, 'Net', 'Escape Net');
    const ids = socket.escapeEffect.mock.calls.map(([data]) => (data as { requestId: string }).requestId);
    expect(ids[1]).toBe(ids[0]);
    expect(ids[2]).not.toBe(ids[1]);
  });

  it('is a new try on another turn, where the last answer was lost', async () => {
    socket.escapeEffect.mockResolvedValue({ ok: false, error: 'No answer from the server.', local: true });
    const turn = (round: number) => act(() => useGameStore.setState({ combat: { active: true, round, currentTokenId: 't1', combatants: [] } as never }));
    const panel = held(net());
    turn(1);
    await press(panel, 'Net', 'Escape Net');
    await press(panel, 'Net', 'Escape Net');
    turn(2);
    await press(panel, 'Net', 'Escape Net');
    const ids = socket.escapeEffect.mock.calls.map(([data]) => (data as { requestId: string }).requestId);
    expect(ids[1]).toBe(ids[0]);
    expect(ids[2]).not.toBe(ids[0]);
  });
});

describe('Dispel Magic', () => {
  const dispel = async (data: object, answer: object) => {
    useGameStore.setState({ effects: [shield] });
    socket.emitEffectDispel.mockResolvedValue(answer);
    const panel = show(data);
    await open(panel, 'Shield of Faith');
    await press(panel, 'Shield of Faith', 'Dispel Magic: Shield of Faith');
    return panel;
  };

  it('casts as the sheet\'s character and says a failed check', async () => {
    const panel = await dispel(caster(), { ok: true, ended: false, check: { dc: 14, total: 9 } });
    expect(socket.emitEffectDispel).toHaveBeenCalledWith({ id: 'fx-Shield of Faith', slotLevel: 3, casterCharacterId: 'c1' });
    expect((await panel.findByRole('status')).textContent).toBe('Shield of Faith holds: 9 against DC 14');
  });

  it('says why it was refused', async () => {
    const panel = await dispel(caster(), { ok: false, error: 'Name the level the spell was cast at' });
    expect((await panel.findByRole('status')).textContent).toBe('Shield of Faith was not dispelled: Name the level the spell was cast at');
  });

  it('asks the slot level where more than one is left', async () => {
    const two = caster({ slots: { '3': { total: 3, expended: 0 }, '4': { total: 1, expended: 1 }, '5': { total: 1, expended: 0 } } });
    const panel = await dispel(two, { ok: true, ended: true });
    expect(socket.emitEffectDispel).not.toHaveBeenCalled();
    const picker = within(panel.getByRole('group', { name: 'Dispel Magic on Shield of Faith' }));
    expect(picker.getAllByRole('radio').map((r) => r.textContent)).toEqual(['3rd', '5th']);
    await userEvent.click(picker.getByRole('radio', { name: '5th' }));
    await userEvent.click(picker.getByRole('button', { name: 'Dispel' }));
    expect(socket.emitEffectDispel).toHaveBeenCalledWith({ id: 'fx-Shield of Faith', slotLevel: 5, casterCharacterId: 'c1' });
  });

  it('right after the cast from the spell list is that cast, with no second slot', async () => {
    noteDispelCast('c1', 4);
    await dispel(caster(), { ok: true, ended: true });
    expect(socket.emitEffectDispel).toHaveBeenCalledWith({ id: 'fx-Shield of Faith', slotLevel: 4, casterCharacterId: 'c1', slotSpent: true });
  });

  it('is greyed out with why, and hidden where the spell is not on the list', async () => {
    const panel = await dispel(caster({ spells: [{ ...DISPEL, prepared: false }] }), {});
    expect((within(row(panel, 'Shield of Faith')).getByRole('button', { name: 'Dispel Magic: Shield of Faith' }) as HTMLButtonElement).disabled).toBe(true);
    expect(row(panel, 'Shield of Faith').textContent).toContain('Not prepared.');
    cleanup();
    const spent = await dispel(caster({ slots: slots(2) }), {});
    expect(row(spent, 'Shield of Faith').textContent).toContain('No 3rd-level slot left.');
    cleanup();
    useGameStore.setState({ effects: [shield] });
    expect(show(caster({ spells: [] })).queryByRole('button', { name: /Dispel/ })).toBeNull();
    expect(socket.emitEffectDispel).not.toHaveBeenCalled();
  });
});

describe('what the sheet holds itself', () => {
  it('ends a hand effect by id and adds one, refusing an empty name', async () => {
    const actions = live();
    const panel = show({ ...aldric, activeEffects: [{ id: 'h1', name: 'Mage Armor', until: 'long' }] }, {}, actions);
    await press(panel, 'Mage Armor', 'End Mage Armor');
    expect(actions.endEffect).toHaveBeenCalledWith('h1');
    await userEvent.click(panel.getByRole('button', { name: 'Add effect' }));
    await userEvent.click(panel.getByRole('button', { name: 'Add' }));
    expect(panel.getByRole('alert').textContent).toBe('Give the effect a name.');
    await userEvent.type(panel.getByRole('textbox', { name: 'Name' }), 'Longstrider');
    await userEvent.click(panel.getByRole('radio', { name: 'Short rest' }));
    await userEvent.click(panel.getByRole('button', { name: 'Add' }));
    expect(actions.addEffect).toHaveBeenCalledWith('Longstrider', 'short');
  });

  it('takes a condition off and changes exhaustion by the difference', async () => {
    const actions = live();
    const panel = show({ ...aldric, exhaustionLevel: 1 }, {}, actions);
    await press(panel, 'Deafened', 'Remove Deafened');
    expect(actions.toggleCondition).toHaveBeenCalledWith('Deafened');
    await userEvent.click(panel.getByRole('combobox', { name: 'Exhaustion level' }));
    await userEvent.click(screen.getByRole('option', { name: 'Level 3' }));
    expect(actions.changeExhaustion).toHaveBeenCalledWith(2);
  });

  it('gives a reader the list and nothing to press', () => {
    connected = false;
    useGameStore.setState({ effects: [shield] });
    const panel = show({ ...aldric, activeEffects: [{ id: 'h1', name: 'Mage Armor', until: 'long' }], exhaustionLevel: 2 }, {}, null);
    for (const name of ['Bless', 'Shield of Faith', 'Mage Armor', 'Deafened', 'Exhaustion']) expect(panel.getByText(name)).toBeTruthy();
    expect(panel.queryAllByRole('button').filter((b) => b.getAttribute('aria-expanded') === null)).toEqual([]);
    expect(panel.queryByRole('combobox')).toBeNull();
  });

  it('says so where a reader has nothing to see', () => {
    expect(show({ ...aldric, concentration: undefined, conditions: [], inspiration: false }, {}, null).getByText('No effects.')).toBeTruthy();
  });
});

describe('what the old sheet did', () => {
  const own = (name: string, over: object = {}) => view(name, { concentration: true, sourceCharacterId: 'c1', ...over });
  const marking = { effect: { name: "Hunter's Mark", source: { kind: 'spell', name: "Hunter's Mark" }, modifiers: [{ kind: 'rider', rider: { onlyMarked: true } }], markTargetId: 't9' } };

  it('keeps the marked creature and Move on the concentration, and a second effect of your own as a row', async () => {
    useGameStore.setState({ effects: [own("Hunter's Mark", marking as never), own('Second Sight')], tokens: { t9: { id: 't9', name: 'Goblin' } } as never });
    const panel = show({ ...aldric, concentration: { spell: "Hunter's Mark" } });
    expect(row(panel, "Hunter's Mark").textContent).toContain('Goblin');
    await open(panel, "Hunter's Mark");
    expect(within(row(panel, "Hunter's Mark")).getByRole('button', { name: /^Move Hunter's Mark/ })).toBeTruthy();
    expect(panel.getByText('Second Sight')).toBeTruthy();
  });

  it('has the form row as the head has it: the own hit points with Aid, and no Revert where the form page gives none', () => {
    useGameStore.setState({ effects: [view('Aid', { effect: srdSpellEffect('Aid')! } as never)] });
    const own = { ...aldric, hp: { ...aldric.hp, form: { name: 'Brown Bear', current: 34, maximum: 34, effectId: 'e1', creatureId: 'm1', mind: 'own', ability: 'wis' } } };
    const panel = show(own, { character: character(own, { campaignId: 'k1' }), form: bear, onRevertForm: vi.fn() });
    const held = row(panel, 'Brown Bear');
    expect(held.textContent).toContain('Your HP 38 / 49');
    expect(within(held).queryByRole('button', { name: /^Revert/ })).toBeNull();
  });

  it('lets the GM give inspiration at none, and a fourth point', async () => {
    const adjust = vi.fn();
    await press(show({ ...aldric, inspiration: false }, { onAdjustInspiration: adjust }), 'Inspiration', 'Give Inspiration');
    expect(adjust).toHaveBeenCalledWith(1);
    cleanup();
    const panel = show({ ...aldric, inspiration: 3 }, { inspirationAsPoints: true, onAdjustInspiration: adjust });
    await userEvent.click(panel.getByRole('combobox', { name: 'Inspiration points' }));
    await userEvent.click(screen.getByRole('option', { name: '4 points' }));
    expect(adjust).toHaveBeenLastCalledWith(1);
  });

  it('says the rounds left of an effect from another creature', () => {
    useGameStore.setState({ effects: [view('Bane', { remainingRounds: 4, effect: { name: 'Bane', source: { kind: 'spell', name: 'Cult Fanatic' }, modifiers: [] } } as never)] });
    expect(row(show(), 'Bane').textContent).toContain('4 rounds');
  });

  it('counts an "Exhausted" condition as level 1, offers none to add, and clears it with the level', async () => {
    const actions = live();
    const panel = show({ ...aldric, conditions: ['exhausted'] }, {}, actions);
    expect(row(panel, 'Exhaustion').textContent).toContain('Level 1');
    await userEvent.click(panel.getByRole('combobox', { name: 'Add condition' }));
    expect(screen.queryByRole('option', { name: 'Exhausted' })).toBeNull();
    await userEvent.keyboard('{Escape}');
    await userEvent.click(panel.getByRole('combobox', { name: 'Exhaustion level' }));
    await userEvent.click(screen.getByRole('option', { name: 'Level 0' }));
    expect(actions.toggleCondition).toHaveBeenCalledWith('exhausted');
    expect(actions.changeExhaustion).not.toHaveBeenCalled();
  });

  it('names what a button acts on', () => {
    useGameStore.setState({ effects: [shield] });
    const panel = show({ ...aldric, activeEffects: [{ id: 'h1', name: 'Mage Armor', until: 'long' }] });
    for (const name of ['End Bless', 'End Shield of Faith', 'End Mage Armor', 'Remove Deafened']) expect(panel.getByRole('button', { name })).toBeTruthy();
  });

  it('counts on the tab what its groups list, a held die and inspiration while down too', () => {
    useGameStore.setState({ effects: [own("Hunter's Mark"), own('Second Sight')] });
    show({ ...aldric, concentration: { spell: "Hunter's Mark" }, conditions: ['Deafened'], inspiration: true, hp: { current: 0, maximum: 44 }, grantedDice: [{ featureName: 'Bardic Inspiration', die: 8, from: 'Maren', until: 'long' }] });
    // Concentration, Second Sight, inspiration, the die, Deafened and Unconscious.
    expect(screen.getByRole('tab', { name: /Effects/ }).textContent).toContain('6');
  });

  it('keeps the key facts in an exhaustion row and the whole table in the opened one', async () => {
    const panel = show({ ...aldric, exhaustionLevel: 3 });
    const text = row(panel, 'Exhaustion').textContent;
    expect(text).toContain('Speed halved');
    expect(text).toContain('Disadvantage on all d20 rolls');
    expect(text).not.toContain('Ability checks have disadvantage');
    await open(panel, 'Exhaustion');
    expect(row(panel, 'Exhaustion').textContent).toContain('Ability checks have disadvantage. Speed is cut to half.');
  });

  it('says what Death Ward does, on an effect and by hand, and draws a hand spell in its ring', () => {
    const panel = show({ ...aldric, concentration: undefined, activeEffects: [{ id: 'h1', name: 'Mage Armor', until: 'long' }, { id: 'h2', name: 'Death Ward', until: 'manual' }] }, {}, live());
    expect(row(panel, 'Death Ward').textContent).toContain('1 HP instead of 0, once');
    expect(row(panel, 'Death Ward').textContent).not.toContain('until ended');
    expect(row(panel, 'Mage Armor').querySelector('.border-ring-help')).toBeTruthy();
    cleanup();
    useGameStore.setState({ effects: [] } as never);
    const cast = effectSummary({ modifiers: [], source: { kind: 'spell', name: 'Death Ward' } } as never);
    expect(cast).toEqual([{ text: '1 HP instead of 0, once' }]);
  });

  it('cannot go under level 1 while the token is exhausted, and says from where', async () => {
    const actions = live();
    const panel = show({ ...aldric, conditions: [] }, { rollRules: { tokenConditions: ['Exhausted'] } as never }, actions);
    expect(row(panel, 'Exhaustion').textContent).toContain('From your token');
    await userEvent.click(panel.getByRole('combobox', { name: 'Exhaustion level' }));
    expect(screen.getByRole('option', { name: 'Level 0' }).getAttribute('aria-disabled')).toBe('true');
  });

  it('keeps a row for another concentration of its own when the spell itself has none', () => {
    useGameStore.setState({ effects: [own('Second Sight')] });
    const panel = show({ ...aldric, concentration: { spell: 'Moonbeam' } });
    expect(row(panel, 'Moonbeam')).toBeTruthy();
    expect(row(panel, 'Second Sight')).toBeTruthy();
  });

  it('says once from whom and how long in an opened row, and shows one Dispel while the slot is picked', async () => {
    useGameStore.setState({ effects: [view('Shield of Faith', { remainingRounds: 8, sourceCharacterId: 'other', canEnd: false })] });
    const panel = show(caster({ slots: { '3': { total: 1, expended: 0 }, '5': { total: 1, expended: 0 } } }));
    expect(row(panel, 'Shield of Faith').textContent!.match(/8 rounds/g)).toHaveLength(1);
    await press(panel, 'Shield of Faith', 'Dispel Magic: Shield of Faith');
    expect(row(panel, 'Shield of Faith').textContent!.match(/8 rounds/g)).toHaveLength(1);
    expect(within(row(panel, 'Shield of Faith')).getAllByRole('button', { name: /Dispel/ })).toHaveLength(1);
  });

  it('words Poisoned as key facts, and gives a rule that stands alone no bullet', async () => {
    const panel = show({ ...aldric, conditions: ['Poisoned', 'Deafened'] });
    expect(row(panel, 'Poisoned').textContent).toContain('Attacks, checksDisadvantage');
    await userEvent.click(panel.getByRole('button', { name: 'Deafened' }));
    expect(row(panel, 'Deafened').textContent).toContain('automatically fails any ability check');
    expect(row(panel, 'Deafened').querySelector('li')).toBeNull();
  });

  it('gives a row without a button the button\'s slot', () => {
    const panel = show({ ...aldric, grantedDice: [{ featureName: 'Bardic Inspiration', die: 8, from: 'Maren', until: 'long' }] });
    expect(row(panel, 'Bardic Inspiration').querySelector('span.h-11.w-18')).toBeTruthy();
  });
});

describe('the second line', () => {
  it('words each kind of modifier, and a die that is taken away once for attacks and saves', () => {
    const of = (modifiers: object[]) => effectSummary({ modifiers } as never).map((s) => s.dice ?? s.text);
    expect(of([{ kind: 'bonus', target: 'ac', amount: -2 }, { kind: 'bonus', target: 'hpMax', amount: 5 }])).toEqual(['−2 AC', '+5 maximum HP']);
    const bane = { kind: 'minusDice', dice: { count: 1, sides: 4 } };
    expect(of([{ ...bane, target: 'attack' }, { ...bane, target: 'save' }])).toEqual(['−1d4', 'Attacks and saves']);
    expect(effectSummary({ modifiers: [], hooks: [{ action: { tempHp: 5 } }] } as never)).toEqual([{ heart: true, text: 'Temp HP each turn' }]);
  });
});

describe('a spell that is not on the sheet', () => {
  const theirs = { id: 's1', name: 'Shield of Faith', source: 'srd', campaignId: null };
  const fx = () => useGameStore.setState({ effects: [shield] });

  it('opens with the library\'s text and its source', async () => {
    vi.spyOn(api, 'listCampaignSpells').mockResolvedValue([theirs] as never);
    vi.spyOn(api, 'getCampaignSpell').mockResolvedValue({ ...theirs, description: 'A shimmering field surrounds a creature.' } as never);
    fx();
    const panel = show(aldric, { character: character(aldric, { campaignId: 'k1' }) });
    await userEvent.click(await panel.findByRole('button', { name: /^Shield of Faith/, expanded: false }));
    const opened = row(panel, 'Shield of Faith');
    expect(await within(opened).findByText('A shimmering field surrounds a creature.')).toBeTruthy();
    expect(opened.textContent).toContain('Source: SRD 5.1');
    // The row keeps its End.
    expect(within(opened).getByRole('button', { name: 'End Shield of Faith' })).toBeTruthy();
  });

  it('says where the text is only the DM\'s, and never shows it', async () => {
    vi.spyOn(api, 'listCampaignSpells').mockResolvedValue([theirs] as never);
    vi.spyOn(api, 'getCampaignSpell').mockResolvedValue({ ...theirs, description: null } as never);
    fx();
    const panel = show(aldric, { character: character(aldric, { campaignId: 'k1' }) });
    await userEvent.click(await panel.findByRole('button', { name: /^Shield of Faith/, expanded: false }));
    expect(await panel.findByText('Description available to the DM.')).toBeTruthy();
  });
});
