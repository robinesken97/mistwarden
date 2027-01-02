// Added for Mistwarden on 2026-12-19.
/**
 * The combat event cards at the table: a player answers a save (the app rolls, a d20 typed in, a choice of ability, let it fail), what the card
 * says with and without the DC, a refusal leaves it open, a reload's re-send does not bring an answered one back; the GM sees who waits, rolls for
 * one, resolves, applies once, puts a card away, and is told what was not set.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, within, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { TableNoticeHost } from '@/components/campaign/DeathSaveTurnNotice';
import { ToastProvider } from '@/contexts/ToastContext';
import { useCombatEvents } from '@/stores/combatEventsStore';
import { useGameStore } from '@/stores/gameStore';
import type { Token } from '@/types';
import type { CampaignAutomation } from '@/types/librarySources';
import type { CombatEventSent, CombatSaveAnswer, CombatSavePrompt, CombatTargetSent } from '@/utils/rules/effects/combatEvent';
import { CombatSavePrompts, GmCombatCards } from '../CombatPrompts';
import { useUndo } from '@/stores/undoStore';

/** The sheet of a saving character, where a test gives the orc one. */
const sheetOf = vi.hoisted(() => ({ now: undefined as unknown }));
vi.mock('@/hooks/useSheetOf', () => ({ useSheetOf: () => sheetOf.now }));

const ok = { ok: true as const };
const socket = {
  answerSave: vi.fn(async (_: CombatSaveAnswer): Promise<{ ok: true } | { ok: false; error: string }> => ok),
  resolveCombatEvent: vi.fn(async (_: string) => ok),
  applyCombatEvent: vi.fn(async (_: string) => ok),
  undoCombatEvent: vi.fn(async (_: string, _how?: object) => ok),
  spareCombatTarget: vi.fn(async (_: string, _tokenId: string, _on: boolean) => ok),
};
const store = () => useCombatEvents.getState();
const creature = (id: string, name: string) => ({ tokenId: id, mapId: 'm1', name });
const PROMPT: CombatSavePrompt = { eventId: 'e1', tokenId: 'orc', mapId: 'm1', name: 'Grak', ability: 'dex', dc: 15, by: 'Maren', spell: 'Fireball' };
const event = (over: Partial<CombatEventSent> = {}): CombatEventSent => ({
  id: 'e1', kind: 'save', stage: 'rolled', groupId: null, actor: creature('maren', 'Maren'), spell: { id: null, name: 'Fireball', slotLevel: 3 },
  against: { kind: 'dc', dc: 15, ability: 'dex' }, onSuccess: { damage: 'half' }, damage: { rollId: null, total: 28, parts: [{ amount: 28, type: 'fire' }] },
  targets: [
    { creature: creature('orc', 'Grak'), pending: true },
    { creature: creature('imp', 'Imp'), roll: { rollId: null, total: 9, face: 6 }, outcome: 'fail', damage: { amount: 28, applied: false } },
  ],
  round: 1, turn: null, secret: false, createdAt: '2026-12-19T10:00:00.000Z', ...over,
} as CombatEventSent);
const resolved = (over: Partial<CombatEventSent> = {}) => event({
  stage: 'resolved',
  targets: [
    { creature: creature('orc', 'Grak'), roll: { rollId: null, total: 17, face: 15 }, outcome: 'success', damage: { amount: 14, applied: false } },
    { creature: creature('imp', 'Imp'), roll: { rollId: null, total: 9, face: 6 }, outcome: 'fail', damage: { amount: 28, applied: false } },
  ] as CombatTargetSent[],
  ...over,
});
const held = (stage: 'resolved' | 'applied', status: 'proposed' | 'applied') => event({
  stage, spell: { id: null, name: 'Hold Person', slotLevel: 2 }, damage: undefined, against: { kind: 'dc', dc: 13, ability: 'wis' },
  targets: [{ creature: creature('imp', 'Imp'), roll: { rollId: null, total: 9, face: 6 }, outcome: 'fail', consequences: [{ kind: 'condition', condition: 'paralyzed', status }] }] as unknown as CombatTargetSent[],
});

const show = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient()}><ToastProvider><TableNoticeHost />{ui}</ToastProvider></QueryClientProvider>);
const player = (automation: CampaignAutomation = {}, onRefused?: (e: string) => void) => show(<CombatSavePrompts socket={socket} automation={automation} onRefused={onRefused} />);
const gm = (automation: CampaignAutomation = {}) => show(<GmCombatCards socket={socket} automation={automation} />);
const button = (name: string | RegExp) => screen.getByRole('button', { name });

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  store().reset();
  store().setLater(new Set());
  useCombatEvents.setState({ closed: [] });
  useGameStore.setState({
    effects: [],
    tokens: { orc: { id: 'orc', name: 'Grak', type: 'npc', statBlock: { abilities: { str: 16, dex: 14 }, savingThrows: { dex: 4 } } } as unknown as Token },
  });
});

describe('the player\'s save prompt', () => {
  it('says who, what, the DC and the own bonus, without its event too, and closes once the server took the roll', async () => {
    store().promptArrived(PROMPT);
    player();
    const card = screen.getByRole('region', { name: 'Saving throw' });
    expect(card).toHaveTextContent(/Maren casts Fireball at you/);
    expect(card).toHaveTextContent(/DC\s*15/);
    expect(card).toHaveTextContent(/DEX \+4/);
    expect(card).not.toHaveTextContent(/success/);
    expect(card).toHaveTextContent('Real dice? Type the total with your bonus.');
    act(() => store().eventArrived(event()));
    expect(card).toHaveTextContent('A fail takes the full damage, a success half.');
    await userEvent.click(button('Roll save'));
    expect(socket.answerSave).toHaveBeenCalledExactlyOnceWith({ eventId: 'e1', tokenId: 'orc', choice: 'roll' });
    expect(screen.queryByRole('region')).toBeNull();
    // A reload's re-send after the answer: the event says the save is in, so a late prompt stays closed.
    act(() => { store().reset(); store().eventArrived(resolved()); store().promptArrived(PROMPT); });
    expect(screen.queryByRole('region')).toBeNull();
  });

  it('names the creature action that asks, and on the GM\'s card too', () => {
    store().promptArrived({ ...PROMPT, spell: null, action: 'Acid Breath (Recharge 5-6)' });
    player();
    expect(screen.getByRole('region', { name: 'Saving throw' })).toHaveTextContent('Maren\'s Acid Breath asks for a saving throw');
    cleanup();
    store().reset();
    store().eventArrived(event({ spell: undefined, action: { name: 'Acid Breath (Recharge 5-6)' } }));
    gm();
    expect(screen.getByRole('region', { name: 'Acid Breath, saves' })).toHaveTextContent('Maren\'s Acid Breath asks for a saving throw');
  });

  it('letters the own symbol by the prompt\'s name where no token is on screen', () => {
    useGameStore.setState({ tokens: {} });
    store().promptArrived(PROMPT);
    player();
    expect(screen.getByRole('region', { name: 'Saving throw' }).querySelector('.symbol-disc')).toHaveTextContent('G');
  });

  it('names no DC when the campaign keeps it from players', () => {
    store().promptArrived({ ...PROMPT, dc: null });
    player();
    const card = screen.getByRole('region', { name: 'Saving throw' });
    expect(card).not.toHaveTextContent('DC');
    expect(card).toHaveTextContent('DEX');
  });

  it('takes the total of real dice in place of the roll, and nothing else where the table rolls them', async () => {
    store().promptArrived(PROMPT);
    player({ dice: 'table' });
    expect(screen.queryByRole('button', { name: 'Roll save' })).toBeNull();
    const field = screen.getByRole('textbox', { name: 'Total of Grak' });
    await userEvent.type(field, '1-');
    expect(button('Use total')).toBeDisabled();
    expect(screen.getByText('A total is a whole number from -20 to 99.')).toBeInTheDocument();
    await userEvent.clear(field);
    await userEvent.type(field, '17{Enter}');
    expect(socket.answerSave).toHaveBeenCalledExactlyOnceWith({ eventId: 'e1', tokenId: 'orc', choice: 'typed', total: 17 });
  });

  describe('with the character\'s switch for real dice', () => {
    const asCharacter = (sheet: unknown) => {
      sheetOf.now = sheet;
      localStorage.setItem('sheet-view:c1', JSON.stringify({ realDice: true }));
      useGameStore.setState({ tokens: { orc: { id: 'orc', name: 'Grak', characterId: 'c1' } as unknown as Token } });
      store().promptArrived(PROMPT);
    };
    afterEach(() => { sheetOf.now = undefined; localStorage.clear(); });

    it.each(['app', 'table'] as const)('takes only the total (dice in the %s)', async (dice) => {
      asCharacter({ savingThrows: { dexterity: { bonus: 4 } } });
      player({ dice });
      expect(screen.getByRole('region')).toHaveTextContent('DEX +4');
      expect(button('Use total')).toBeDisabled();
      await userEvent.type(screen.getByRole('textbox'), '17{Enter}');
      expect(socket.answerSave).toHaveBeenCalledExactlyOnceWith({ eventId: 'e1', tokenId: 'orc', choice: 'typed', total: 17 });
    });

    it('asks for two d20 as the server rules them for that ability, its flat number in the bonus', () => {
      asCharacter({ savingThrows: { dexterity: { bonus: 4 } } });
      store().reset();
      store().promptArrived({ ...PROMPT, disadvantage: 'Heightened Spell', d20: { dex: { mode: 'advantage', modifier: -1 }, str: { mode: 'disadvantage' } } });
      player();
      expect(screen.getByRole('region')).toHaveTextContent('Roll the d20 twice and type the total of the higher with your bonus.');
      expect(screen.getByRole('region')).toHaveTextContent('DEX +3');
    });

    it('names what the server says counts on this save alone', () => {
      asCharacter({ savingThrows: { dexterity: { bonus: 2 } } });
      store().reset();
      store().promptArrived({ ...PROMPT, d20: { dex: { plus: { label: 'Test Cover', amount: 3 } } } });
      player();
      expect(screen.getByText('Test Cover +3')).toBeInTheDocument();
    });

    it('names the dice that count against who asks, on top of the sheet\'s own as they are now', () => {
      asCharacter({ savingThrows: { dexterity: { bonus: 2 } } });
      store().reset();
      store().promptArrived({ ...PROMPT, dice: { dex: '+1d6' } });
      player();
      // Put on while the card is open.
      act(() => useGameStore.setState({ effects: [{ id: 'bless', targetCharacterId: 'c1', effect: { name: 'Bless', source: { kind: 'spell', name: 'Bless' }, modifiers: [{ kind: 'bonus', target: 'save.all', dice: { count: 1, sides: 4 } }] } }] as never }));
      expect(screen.getByRole('region')).toHaveTextContent('+1d6');
      expect(screen.getByRole('region')).toHaveTextContent('+1d4');
      useGameStore.setState({ effects: [] });
    });
  });

  it('a choice of ability starts on the best bonus and sends the picked one', async () => {
    store().promptArrived({ ...PROMPT, ability: 'str', abilities: ['str', 'dex'] });
    player();
    expect(screen.getByRole('radio', { name: 'DEX +4' })).toBeChecked();
    await userEvent.click(screen.getByRole('radio', { name: 'STR +3' }));
    await userEvent.click(button('Roll save'));
    expect(socket.answerSave).toHaveBeenCalledWith({ eventId: 'e1', tokenId: 'orc', choice: 'roll', ability: 'str' });
  });

  it('one press sends once, a refusal leaves the card and is said where no one else says it', async () => {
    let answer: (a: { ok: false; error: string }) => void = () => {};
    socket.answerSave.mockImplementationOnce(() => new Promise((r) => { answer = r; }));
    store().promptArrived(PROMPT);
    const refused = vi.fn();
    player({}, refused);
    await userEvent.dblClick(button('Let it fail'));
    expect(socket.answerSave).toHaveBeenCalledExactlyOnceWith({ eventId: 'e1', tokenId: 'orc', choice: 'fail' });
    await act(async () => answer({ ok: false, error: 'The session is paused' }));
    expect(refused).toHaveBeenCalledExactlyOnceWith('The session is paused');
    expect(button('Roll save')).toBeEnabled();
  });

  it('a refusal for good (answered already, not yours) closes the card so the next one comes up; any other refusal keeps it', async () => {
    store().promptArrived(PROMPT);
    store().promptArrived({ ...PROMPT, tokenId: 'imp', name: 'Imp' });
    player();
    socket.answerSave.mockResolvedValueOnce({ ok: false, error: 'This campaign rolls its dice in the app' });
    await userEvent.click(button('Roll save'));
    expect(screen.getByRole('region')).toHaveTextContent('Grak');
    socket.answerSave.mockResolvedValueOnce({ ok: false, error: 'Not connected to server' });
    await userEvent.click(button('Roll save'));
    expect(screen.getByRole('region')).toHaveTextContent('Grak');
    socket.answerSave.mockResolvedValueOnce({ ok: false, error: 'That save is not yours to answer' });
    await userEvent.click(button('Roll save'));
    expect(screen.getByRole('region')).toHaveTextContent('Imp');
    socket.answerSave.mockResolvedValueOnce({ ok: false, error: 'That save is answered already' });
    await userEvent.click(button('Roll save'));
    expect(screen.queryByRole('region')).toBeNull();
  });

  it('shows one at a time, the next after the first is answered', async () => {
    store().promptArrived(PROMPT);
    store().promptArrived({ ...PROMPT, tokenId: 'imp', name: 'Imp' });
    player();
    expect(screen.getAllByRole('region')).toHaveLength(1);
    await userEvent.click(button('Roll save'));
    expect(screen.getByRole('region')).toHaveTextContent('Imp');
  });
});

describe('the GM\'s cards', () => {
  it('who still waits: rolls for one, resolves for all, and shows no damage yet', async () => {
    store().eventArrived(event());
    gm();
    const card = screen.getByRole('region', { name: 'Fireball, saves' });
    expect(card).toHaveTextContent('1 of 2 saves are in. Waiting for Grak.');
    expect(card).not.toHaveTextContent('28');
    await userEvent.click(button('Roll the save for Grak'));
    expect(socket.answerSave).toHaveBeenCalledExactlyOnceWith({ eventId: 'e1', tokenId: 'orc', choice: 'roll' });
    await userEvent.click(button('Roll the rest and go on'));
    expect(socket.resolveCombatEvent).toHaveBeenCalledExactlyOnceWith('e1');
  });

  it('a long list is cut inside a row, but not where the card already holds it lower (a phone)', () => {
    let room = 120;
    const computed = window.getComputedStyle;
    const spies = [
      vi.spyOn(window, 'getComputedStyle').mockImplementation((el) => (el.getAttribute('data-scroll') ? ({ maxHeight: '150px' } as CSSStyleDeclaration) : computed(el))),
      vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(900),
      vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(() => room),
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
        // The list starts at 0, its rows are 100 each.
        const i = this.hasAttribute('data-scroll') ? 0 : [...document.querySelectorAll('[data-scroll] [data-log-entry]')].indexOf(this);
        return { top: i * 100, bottom: i * 100 + 100, height: 100 } as DOMRect;
      }),
    ];
    store().eventArrived(event());
    gm();
    const list = () => document.querySelector<HTMLElement>('[data-scroll="targets"]')!;
    expect(list().style.maxHeight).toBe('');
    room = 150;
    act(() => void window.dispatchEvent(new Event('resize')));
    expect(list().style.maxHeight).not.toBe('');
    spies.forEach((s) => s.mockRestore());
  });

  it('the result opens though the waiting card was put away, Apply is sent once, and an applied event has no card', async () => {
    store().eventArrived(event());
    gm();
    await userEvent.click(button('Later'));
    expect(button('Fireball waits for saves')).toBeInTheDocument();
    act(() => store().eventArrived(resolved()));
    expect(screen.getByRole('region', { name: 'Fireball, result' })).toHaveTextContent(/28 fire damage rolled, half on a passed save/);
    let done: (a: typeof ok) => void = () => {};
    socket.applyCombatEvent.mockImplementationOnce(() => new Promise((r) => { done = r; }));
    await userEvent.dblClick(button('Apply 42 damage to 2'));
    expect(socket.applyCombatEvent).toHaveBeenCalledExactlyOnceWith('e1');
    await act(async () => done(ok));
    act(() => store().eventArrived(resolved({ stage: 'applied' })));
    expect(screen.queryByRole('region')).toBeNull();
  });

  it('says that a half nothing told the app is a guess, and that it waits under auto too', () => {
    store().eventArrived(resolved({ onSuccess: { damage: 'half', from: 'default' }, open: ['goblin'] }));
    gm();
    const card = screen.getByRole('region', { name: 'Fireball, result' });
    expect(card).toHaveTextContent('28 fire damage rolled. Nothing says what a passed save takes, so half is a guess.');
    expect(card).toHaveTextContent('What the app cannot decide, or a player does not see, waits for you.');
  });

  it('counts only what an Apply that failed halfway left, also where the event comes with a reload', () => {
    const [orc, imp] = resolved().targets;
    const landed = { ...orc, damage: { ...orc.damage!, applied: true } };
    store().eventArrived(resolved({ targets: [landed, imp] }));
    gm();
    expect(button('Apply 28 damage')).toBeEnabled();
    // Everything landed, only the event was not closed.
    act(() => store().eventArrived(resolved({ targets: [landed, { ...imp, damage: { ...imp.damage!, applied: true } }] })));
    expect(button('Done')).toBeEnabled();
    expect(screen.getByRole('region')).not.toHaveTextContent('The app sets nothing here');
    const heal = (applied: boolean) => ({ amount: 12, applied });
    act(() => { store().reset(); store().eventArrived(event({ stage: 'resolved', against: null, damage: undefined, onSuccess: undefined, spell: undefined, kind: 'heal', heal: { rollId: null, total: 12 }, targets: [{ creature: creature('orc', 'Grak'), heal: heal(true) }, { creature: creature('imp', 'Imp'), heal: heal(false) }] })); });
    expect(button('Apply 12 healing')).toBeEnabled();
  });

  it('a hit that waits for its damage: who hit whom, Resolve has the server roll it, Later keeps it as one button', async () => {
    store().eventArrived(event({ kind: 'attack', spell: undefined, damage: undefined, against: { kind: 'ac' }, weapon: { name: 'Bite' }, awaitsDamage: true, targets: [{ creature: creature('imp', 'Imp'), outcome: 'hit' }] as CombatTargetSent[] }));
    gm();
    const card = screen.getByRole('region', { name: 'Attack, waiting for the damage' });
    expect(card).toHaveTextContent('Bite hit Imp.');
    expect(card).toHaveTextContent('Waiting for the damage.');
    await userEvent.click(button('Later'));
    await userEvent.click(button('Attack waits for its damage'));
    await userEvent.click(button('Resolve'));
    expect(socket.resolveCombatEvent).toHaveBeenCalledExactlyOnceWith('e1');
  });

  it('says what a hit brings besides, one row each, Apply putting it on and a told one bringing no button', async () => {
    store().eventArrived(resolved({ targets: [{
      creature: creature('imp', 'Imp'), outcome: 'fail', consequences: [{ kind: 'condition', condition: 'restrained', status: 'proposed', followUp: 0 }],
      followUps: [
        { name: 'Net', from: 'action', result: 'takes', does: 'Strength saving throw, DC 11: Restrained', save: { ability: 'str', dc: 11 } },
        { name: 'Grapple', from: 'action', result: 'byHand', does: 'takes a reaction' },
      ],
    }] as CombatTargetSent[] }));
    gm();
    const rows = document.querySelector<HTMLElement>('[data-follow-ups]')!;
    // The DC and the ability stand once, in their own part.
    expect(rows).not.toHaveTextContent('saving throw');
    expect(rows).toHaveTextContent(/DC 11.*STR.*Restrained/i);
    expect(rows).toHaveTextContent('GrappleTakes a reaction');
    expect(within(rows).queryByRole('button')).toBeNull();
    await userEvent.click(button('Apply Restrained'));
    expect(socket.applyCombatEvent).toHaveBeenCalledExactlyOnceWith('e1');
  });

  it('Later puts a result away as one button that brings it back', async () => {
    store().eventArrived(resolved());
    gm();
    await userEvent.click(button('Later'));
    expect(screen.queryByRole('region')).toBeNull();
    await userEvent.click(button('Fireball waits for your Apply'));
    expect(screen.getByRole('region', { name: 'Fireball, result' })).toBeInTheDocument();
  });

  it('names the effect Apply puts on, and says that a player\'s result waits under auto', () => {
    store().eventArrived(held('resolved', 'proposed'));
    gm({ effects: 'auto' });
    expect(button('Apply Paralyzed')).toBeInTheDocument();
    expect(screen.getByRole('region')).toHaveTextContent('A player\'s result waits for you');
    expect(within(screen.getByRole('region')).queryByText('not set')).toBeNull();
  });

  it('healing and an effect that wait: what Apply does, no save and no attack', () => {
    const heal = (withheld?: 'undead') => ({ amount: 12, applied: false, ...(withheld && { withheld }) });
    const plain = { stage: 'resolved' as const, against: null, damage: undefined, onSuccess: undefined, spell: undefined };
    store().eventArrived(event({ ...plain, kind: 'heal', heal: { rollId: null, total: 12 }, targets: [{ creature: creature('orc', 'Grak'), heal: heal() }, { creature: creature('imp', 'Zombie'), heal: heal('undead') }] }));
    gm();
    const card = screen.getByRole('region', { name: 'Healing, result' });
    expect(card).toHaveTextContent(/Maren heals Grak and Zombie/);
    expect(card).toHaveTextContent('Not healed: undead.');
    expect(button('Apply 12 healing')).toBeEnabled();
    act(() => { store().reset(); store().eventArrived(event({ ...plain, kind: 'effect', spell: { id: null, name: 'Bless', slotLevel: 1 }, targets: ['orc', 'imp'].map((id) => ({ creature: creature(id, id), consequences: [{ kind: 'effect', name: 'Bless', status: 'proposed' }] })) as CombatTargetSent[] })); });
    expect(button('Apply Bless to 2')).toBeEnabled();
    expect(screen.getByRole('region', { name: 'Bless, result' })).not.toHaveTextContent(/fail|save|attack/i);
  });

  it('says what was not set after Apply, until Done, after a reload too', async () => {
    store().eventArrived(held('applied', 'proposed'));
    const { unmount } = gm();
    const card = screen.getByRole('region', { name: 'Hold Person, not all set' });
    expect(card).not.toHaveTextContent('was not set');
    expect(card).not.toHaveTextContent('Apply effect');
    expect(within(card).getByText('not set')).toBeInTheDocument();
    await userEvent.click(button('Done'));
    expect(screen.queryByRole('region')).toBeNull();
    unmount();
    gm();
    expect(screen.queryByRole('region')).toBeNull();
    act(() => store().eventArrived({ ...held('applied', 'applied'), id: 'e2' }));
    expect(screen.queryByRole('region')).toBeNull();
  });

  it('says that the app sets nothing where a spell landed and nothing is proposed (by hand, immune)', () => {
    const e = held('resolved', 'proposed');
    store().eventArrived({ ...e, targets: e.targets.map(({ consequences: _none, ...t }) => t) });
    gm({ effects: 'manual' });
    expect(button('Done')).toBeInTheDocument();
    expect(screen.getByRole('region')).toHaveTextContent('The app sets nothing here. Apply effect sets it by hand.');
  });

  it('a row shows the d20 box and what is added to it, none where the face is the total', () => {
    store().eventArrived(resolved({ targets: [
      { creature: creature('orc', 'Grak'), roll: { rollId: null, total: 15, face: 15 }, outcome: 'success', damage: { amount: 14, applied: false } },
      { creature: creature('imp', 'Imp'), roll: { rollId: null, total: 9, face: 6 }, outcome: 'fail', damage: { amount: 28, applied: false } },
    ] as CombatTargetSent[] }));
    gm();
    const bonus = document.querySelectorAll('[data-bonus]');
    expect(bonus).toHaveLength(1);
    expect(bonus[0]).toHaveTextContent('+ 3');
  });

  it('names how many targets the damage lands on and keeps an attack\'s numbers out of its note', () => {
    const r = resolved();
    store().eventArrived({ ...r, kind: 'attack', against: { kind: 'ac' }, roll: { rollId: null, total: 19, face: 14 }, targets: [{ ...r.targets[0], ac: 15, outcome: 'hit' }] } as unknown as CombatEventSent);
    gm();
    const card = screen.getByRole('region', { name: 'Fireball, result' });
    expect(card).toHaveTextContent('Against AC 15.');
    expect(card).not.toHaveTextContent('to hit');
    expect(button('Apply 14 damage')).toBeInTheDocument();
  });

  describe('an attack\'s card', () => {
    const attack = (over: Partial<CombatEventSent> = {}) => {
      const r = resolved();
      return { ...r, kind: 'attack', spell: undefined, against: { kind: 'ac' }, roll: { rollId: null, total: 20, face: 14 }, targets: [{ ...r.targets[0], ac: 15, outcome: 'hit' }], ...over } as unknown as CombatEventSent;
    };

    it('names the weapon only where the server sent it', () => {
      store().eventArrived(attack({ weapon: { name: 'Longsword' } }));
      gm();
      expect(screen.getByRole('region', { name: 'Attack, result' })).toHaveTextContent('Maren attacks Grak with Longsword');
    });

    it('says "Attack" without a weapon where none was sent, a masked actor\'s included', () => {
      store().eventArrived(attack({ actor: { masked: true, name: 'Unknown creature' } } as Partial<CombatEventSent>));
      gm();
      const card = screen.getByRole('region', { name: 'Attack, result' });
      expect(card).toHaveTextContent('attacks Grak');
      expect(card).not.toHaveTextContent(' with ');
    });

    it('shows the d20 box and its bonus like a save does, and the mode arrow the event carries', () => {
      store().eventArrived(attack({ roll: { rollId: null, total: 20, face: 14, mode: 'advantage' } }));
      gm();
      expect(document.querySelector('[data-bonus]')).toHaveTextContent('+ 6');
      expect(screen.getByRole('img', { name: 'Advantage' })).toBeInTheDocument();
    });

    it('shows no arrow for a plain roll', () => {
      store().eventArrived(attack());
      gm();
      expect(screen.queryByRole('img', { name: /advantage/i })).toBeNull();
      expect(document.querySelector('[data-bonus]')).toHaveTextContent('+ 6');
    });
  });

  it('leaves a target the server could not decide to the GM', () => {
    const r = resolved();
    store().eventArrived({ ...r, targets: [{ creature: creature('orc', 'Grak'), outcome: null }, r.targets[1]] });
    gm();
    expect(button('Apply 28 damage')).toBeInTheDocument();
    expect(screen.getByRole('region')).toHaveTextContent('Grak is yours to decide: Apply changes nothing there.');
  });
});

describe('a result of several damage types', () => {
  const typed = (parts: Array<{ amount: number; type: string }>) => {
    const amount = parts.reduce((n, p) => n + p.amount, 0);
    act(() => store().eventArrived(event({
      stage: 'resolved', damage: { rollId: null, total: amount, parts },
      targets: [{ creature: creature('imp', 'Imp'), roll: { rollId: null, total: 9, face: 6 }, outcome: 'fail', damage: { amount, applied: false, defenses: [], parts } }],
    } as unknown as Partial<CombatEventSent>)));
    gm();
  };
  const column = () => document.querySelector('[data-damage-column]')!;
  it('says the sum with "total" for three, the types in the row\'s second line', () => {
    typed([{ amount: 12, type: 'slashing' }, { amount: 10, type: 'fire' }, { amount: 7, type: 'radiant' }]);
    expect(column()).toHaveTextContent(/^29 total damage$/);
    expect(document.querySelector('[data-damage-types]')!.querySelectorAll('svg')).toHaveLength(3);
    expect(document.querySelector('[data-damage-types]')).toHaveTextContent('12107');
  });
  it('keeps each figure and symbol for two', () => {
    typed([{ amount: 12, type: 'slashing' }, { amount: 10, type: 'fire' }]);
    expect(column()).toHaveTextContent(/^22\s*12 Slashing, 10 Fire damage$/);
    expect(document.querySelector('[data-damage-types]')).toBeNull();
  });
});

describe('whom Sculpt Spells spares, and darts that hit by themselves', () => {
  const spared = { creature: creature('orc', 'Grak'), outcome: 'success', passedBy: 'Sculpt Spells' };
  const burnt = (id: string, name: string, over: object = {}) => ({ creature: creature(id, name), outcome: 'fail', damage: { amount: 28, applied: false }, ...over });

  it('the DM puts one under it and takes it off, while nothing is applied; the caster has no button', async () => {
    store().eventArrived(resolved({ spares: 4, targets: [spared, burnt('imp', 'Imp'), burnt('maren', 'Maren')] as CombatTargetSent[] }));
    gm();
    expect(screen.getByRole('region', { name: 'Fireball, result' })).toHaveTextContent('Sculpt Spells');
    await userEvent.click(button('Spare Imp'));
    expect(socket.spareCombatTarget).toHaveBeenLastCalledWith('e1', 'imp', true);
    await userEvent.click(button('Stop sparing Grak'));
    expect(socket.spareCombatTarget).toHaveBeenLastCalledWith('e1', 'orc', false);
    expect(screen.queryByRole('button', { name: /[Ss]par.* Maren/ })).toBeNull();
    act(() => store().eventArrived(resolved({ spares: 1, targets: [spared, burnt('imp', 'Imp')] as CombatTargetSent[] })));
    expect(screen.queryByRole('button', { name: 'Spare Imp' })).toBeNull();
    act(() => store().eventArrived(resolved({ spares: 4, targets: [spared, burnt('imp', 'Imp', { damage: { amount: 28, applied: true } })] as CombatTargetSent[] })));
    expect(screen.queryByRole('button', { name: 'Stop sparing Grak' })).toBeNull();
  });

  it('offers it beside the roll while the saves come in, and never for a cast without the feature', async () => {
    store().eventArrived(event({ spares: 4 }));
    gm();
    await userEvent.click(button('Spare Grak'));
    expect(socket.spareCombatTarget).toHaveBeenLastCalledWith('e1', 'orc', true);
    expect(button('Roll the save for Grak')).toBeInTheDocument();
    act(() => store().eventArrived(event()));
    expect(screen.queryByRole('button', { name: 'Spare Grak' })).toBeNull();
  });

  it('darts: how many struck whom, one roll for all, and the one a Shield stopped', () => {
    store().eventArrived(resolved({
      kind: 'cast', spell: { id: null, name: 'Magic Missile', slotLevel: 1 }, against: null, onSuccess: undefined, damage: { rollId: null, total: 4, parts: [{ amount: 4, type: 'force' }] },
      targets: [{ creature: creature('orc', 'Grak'), outcome: 'hit', darts: 2, damage: { amount: 8, applied: false } }, { creature: creature('imp', 'Imp'), outcome: 'miss', darts: 1 }] as CombatTargetSent[],
    }));
    gm();
    const card = screen.getByRole('region', { name: 'Magic Missile, result' });
    expect(card).toHaveTextContent(/4\s+force damage rolled for each dart\./);
    expect(card).toHaveTextContent(/Grak\s*2 darts/);
    expect(card).toHaveTextContent(/Imp\s*1 dart\s*Stopped/);
    expect(button('Apply 8 damage')).toBeInTheDocument();
  });
});

describe('the DM\'s Undo of what was applied', () => {
  const on = (id: string, name: string, over: object = {}) => ({ creature: creature(id, name), outcome: 'fail', damage: { amount: 28, applied: true }, ...over });
  const applied = (targets: object[], over: Partial<CombatEventSent> = {}) => event({ stage: 'applied', undoable: true, targets: targets as CombatTargetSent[], ...over });
  const open = () => userEvent.click(button('Undo Fireball'));

  it('waits behind one button, and takes back all of it, then puts it on again', async () => {
    store().eventArrived(applied([on('imp', 'Imp')]));
    gm({ effects: 'auto' });
    expect(screen.queryByRole('region')).toBeNull();
    await open();
    expect(screen.getByRole('region', { name: 'Fireball, applied' })).toHaveTextContent('Applied.');
    await userEvent.click(button('Undo'));
    expect(socket.undoCombatEvent).toHaveBeenLastCalledWith('e1', {});
    act(() => store().eventArrived(applied([on('imp', 'Imp', { takenBack: true })])));
    expect(screen.getByRole('region', { name: 'Fireball, applied' })).toHaveTextContent('Taken back.');
    await userEvent.click(button('Apply again'));
    expect(socket.undoCombatEvent).toHaveBeenLastCalledWith('e1', { again: true });
  });

  it('is a step of the table\'s Undo, for the DM who asked for it or applied it only', async () => {
    useUndo.setState({ steps: [], undone: [], events: ['e1'] });
    store().eventArrived(applied([on('imp', 'Imp')], { id: 'of-another-dm' }));
    store().eventArrived(resolved());
    gm({ effects: 'auto' });
    expect(useUndo.getState().steps).toEqual([]);
    act(() => store().eventArrived(applied([on('imp', 'Imp')])));
    expect(useUndo.getState()).toMatchObject({ steps: [{ label: 'Fireball: Imp', sign: { kind: 'spell', name: 'Fireball' } }], events: [] });
    let taken: object | null = null;
    await act(async () => { taken = await useUndo.getState().take(); });
    expect(socket.undoCombatEvent).toHaveBeenLastCalledWith('e1', {}, true);
    expect(taken).toMatchObject({ ok: true, said: 'Fireball is taken back.' });
    await act(async () => { taken = await useUndo.getState().take({ again: true }); });
    expect(socket.undoCombatEvent).toHaveBeenLastCalledWith('e1', { again: true }, true);
    useUndo.setState({ events: ['e2', 'e3'] });
    act(() => store().eventArrived(applied([on('imp', 'Imp'), on('orc', 'Grak')], { id: 'e2' })));
    act(() => store().eventArrived(applied([on('imp', 'Imp')], { id: 'e3', spell: undefined, weapon: { name: 'Longsword' } as never })));
    expect(useUndo.getState().steps.slice(-2)).toMatchObject([{ label: 'Fireball: 2 targets' }, { label: 'Longsword: Imp', sign: { kind: 'weapon', name: 'Longsword' } }]);
  });

  it('for one of several, and for the rest; a target nothing is on has none', async () => {
    store().eventArrived(applied([on('orc', 'Grak', { takenBack: true }), on('imp', 'Imp'), { creature: creature('rat', 'Rat'), outcome: 'success' }]));
    gm();
    await open();
    expect(screen.queryByRole('button', { name: /for Rat/ })).toBeNull();
    await userEvent.click(button('Undo for Imp'));
    expect(socket.undoCombatEvent).toHaveBeenLastCalledWith('e1', { targetTokenId: 'imp' });
    await userEvent.click(button('Apply again for Grak'));
    expect(socket.undoCombatEvent).toHaveBeenLastCalledWith('e1', { targetTokenId: 'orc', again: true });
    await userEvent.click(button('Undo the rest'));
    expect(socket.undoCombatEvent).toHaveBeenLastCalledWith('e1', {});
  });

  it('says what stayed and what ran on, and takes that back too where the DM says so', async () => {
    store().eventArrived(applied([on('imp', 'Imp', { takenBack: true, leftAsIs: [{ what: 'Imp: hit points', now: '15', back: '23' }], ranOn: ['Bless would be over by now.'] })]));
    gm();
    await open();
    expect(screen.getByRole('region', { name: 'Fireball, applied' })).toHaveTextContent('Taken back. Imp: hit points changed since, left as is: 15 now, 23 without this. Bless would be over by now.');
    await userEvent.click(button('Undo that too'));
    expect(socket.undoCombatEvent).toHaveBeenLastCalledWith('e1', { changedToo: true });
  });

  it('applied again, it says what the DM has to look at', async () => {
    store().eventArrived(applied([on('imp', 'Imp', { ranOn: ['Imp: the hit points changed since by something else. Check them: 12 now.'] })]));
    gm();
    await open();
    expect(screen.getByRole('region', { name: 'Fireball, applied' })).toHaveTextContent('Check them: 12 now.');
    expect(button('Undo')).toBeInTheDocument();
  });

  it('Done closes the card for good; an event with nothing to take back has none', async () => {
    store().eventArrived(applied([on('imp', 'Imp')]));
    store().eventArrived(applied([on('imp', 'Imp')], { id: 'e2', undoable: undefined }));
    gm();
    await open();
    await userEvent.click(button('Done'));
    expect(screen.queryByRole('region')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Undo/ })).toBeNull();
  });

  it('opened from its entry in the log it stands open, however old and though it was closed, until it is closed again', async () => {
    const old = applied([on('imp', 'Imp')], { id: 'old', createdAt: '2026-01-01T00:00:00.000Z' });
    store().eventArrived(old);
    store().close('old');
    for (const id of ['a', 'b', 'c', 'd', 'e']) store().eventArrived(applied([on('imp', 'Imp')], { id }));
    gm();
    expect(screen.queryByRole('region')).toBeNull();
    act(() => store().askUndo(old));
    expect(screen.getByRole('region', { name: 'Fireball, applied' })).toBeInTheDocument();
    await userEvent.click(button('Undo'));
    expect(socket.undoCombatEvent).toHaveBeenLastCalledWith('old', {});
    await userEvent.click(button('Done'));
    expect(screen.queryByRole('region')).toBeNull();
  });

  it('says what a press does, also for several', () => {
    store().eventArrived(applied([on('imp', 'Imp')]));
    store().eventArrived(applied([on('imp', 'Imp')], { id: 'e2' }));
    gm();
    expect(button('Undo one of 2 results')).toBeInTheDocument();
  });

  it('stands beside the card that waits for the DM, and never in its place', () => {
    store().eventArrived(applied([on('imp', 'Imp')], { id: 'e0' }));
    store().eventArrived(resolved());
    gm();
    expect(screen.getByRole('region', { name: 'Fireball, result' })).toBeInTheDocument();
    expect(button('Undo Fireball')).toHaveAttribute('aria-expanded', 'false');
  });
});

describe('a save that a hit asks for, with real dice', () => {
  const hit = (over: Partial<CombatEventSent> = {}) => event({ kind: 'attack', spell: undefined, weapon: { name: 'Bite' }, against: { kind: 'ac' }, onSuccess: undefined, targets: [{ creature: creature('orc', 'Grak'), outcome: 'hit', pending: true }], askedSaves: [{ tokenId: 'orc', name: 'Bite', ability: 'con', dc: 11, answer: { choice: 'roll', by: { userId: 'u', role: 'GM' } } }, { tokenId: 'orc', name: 'Bite', ability: 'str', dc: 13 }], ...over });
  const asks = { ...PROMPT, spell: null, action: 'Bite', ability: 'con' as const, dc: 11, at: 0 };

  it('comes back from a reaction window, asks for the save alone, and the next one of the same hit stands after its answer', async () => {
    store().eventArrived(hit({ stage: 'awaitingReaction', targets: [{ creature: creature('orc', 'Grak'), outcome: 'hit' }] }));
    store().eventArrived(hit());
    store().promptArrived(asks);
    player();
    const card = () => screen.getByRole('region', { name: 'Saving throw' });
    expect(card()).toHaveTextContent('Maren\'s Bite asks for a saving throw');
    expect(card()).not.toHaveTextContent(/A fail takes/);
    socket.answerSave.mockImplementationOnce(async () => { store().promptArrived({ ...asks, ability: 'str', dc: 13, at: 1 }); return ok; });
    await userEvent.click(button('Let it fail'));
    expect(socket.answerSave).toHaveBeenCalledExactlyOnceWith({ eventId: 'e1', tokenId: 'orc', choice: 'fail', at: 0 });
    expect(card()).toHaveTextContent(/DC\s*13/);
  });

  it('the GM has the app roll it, or skips it: each press says which of the hit\'s saves it means', async () => {
    store().eventArrived(hit());
    gm();
    expect(screen.getByRole('region', { name: 'Attack, saves' })).toHaveTextContent('The hit asks Grak for a saving throw, with real dice. What follows waits for it.');
    expect(button('Skip the save')).toHaveAttribute('title', 'No save: only the hit lands, no half damage.');
    await userEvent.click(button('Skip the save'));
    expect(socket.answerSave).toHaveBeenCalledExactlyOnceWith({ eventId: 'e1', tokenId: 'orc', choice: 'pass', at: 1 });
    await userEvent.click(button('Roll and go on'));
    expect(socket.answerSave).toHaveBeenLastCalledWith({ eventId: 'e1', tokenId: 'orc', choice: 'roll', at: 1 });
    expect(socket.resolveCombatEvent).not.toHaveBeenCalled();
  });
});
