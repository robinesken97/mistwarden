// Added for Mistwarden on 2026-12-25.
/** The one choice of targets: its marks, what sending makes of it, and what the map takes from it. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  MAY_BE_CAST, WITHOUT_TARGET, cancelTargets, chooseTargets, clearTargetResult, closeTargetResult, escapeTargets, pickTargetLevel, pickTargetMode, placeTargetArea, pressTarget, raiseHit, rollWithoutTarget, sendTargets, tableSeen, takeBackRay,
  targetAgain, targetsComplete, useTargets, type Sent, type TargetChoice,
} from '../targetStore';
import { useCombatEvents } from '../combatEventsStore';
import { useGameStore } from '../gameStore';
import type { CombatEventSent } from '@/utils/rules/effects/combatEvent';

const state = () => useTargets.getState();
const ok: Sent = { ok: true, eventIds: ['e1'] };
const choice = (more: Partial<TargetChoice> = {}): TargetChoice => ({
  mapId: 'm', actorTokenId: 'pc', secret: false, source: { key: 'sword', name: 'Longsword', symbol: null }, need: { kind: 'one' }, reachFt: { near: 5 }, self: false,
  send: vi.fn(async () => ok), without: vi.fn(), ...more,
});
const settled = () => vi.waitFor(() => expect(state().sending).toBe(false));
/** A send that is answered by hand. */
const held = () => { let answer!: (sent: Sent) => void; return { send: vi.fn(() => new Promise<Sent>((r) => { answer = r; })), answer: (sent: Sent) => answer(sent) }; };
const there = new Set(['pc', 'orc', 'wolf']);

beforeEach(() => useTargets.setState({ choice: null, marks: [], area: null, picked: null, sending: false, refusal: null, result: null, last: null, lost: null, drawn: null, sent: {}, aside: [] }));

describe('choosing', () => {
  it('one target is sent as it is pressed, with the mode picked, and leaves its result', async () => {
    const c = choice();
    chooseTargets(c);
    pickTargetMode('advantage');
    pressTarget('orc');
    expect(state().sending).toBe(true);
    await settled();
    expect(c.send).toHaveBeenCalledWith(['orc'], undefined, { mode: 'advantage' });
    expect(state()).toMatchObject({ choice: null, marks: [], picked: null, result: { source: c.source, targets: ['orc'], eventIds: ['e1'] } });
  });

  it('the same row pressed again cancels, another replaces the choice and puts the result away', async () => {
    chooseTargets(choice());
    pressTarget('orc');
    await settled();
    chooseTargets(choice());
    expect(state().result).toBeNull();
    chooseTargets(choice({ source: { key: 'bow', name: 'Longbow', symbol: null } }));
    expect(state().choice?.source.key).toBe('bow');
    chooseTargets(choice({ source: { key: 'bow', name: 'Longbow', symbol: null } }));
    expect(state().choice).toBeNull();
  });

  it('what is the actor\'s own is sent at once, on itself', async () => {
    const c = choice({ need: { kind: 'one', own: true }, self: true });
    chooseTargets(c);
    await settled();
    expect(c.send).toHaveBeenCalledWith(['pc'], undefined, expect.anything());
    expect(state()).toMatchObject({ choice: null, result: { targets: ['pc'] } });
  });

  it('only a token drawn for this viewer can be marked', () => {
    chooseTargets(choice({ need: { kind: 'several', max: 3 } }));
    tableSeen({ mapId: 'm', there, drawn: new Set(['pc', 'orc']) });
    pressTarget('wolf');
    pressTarget('orc');
    expect(state().marks).toEqual(['orc']);
  });

  it('Escape lets go of what was said, then the marks, then the choice, then nothing', () => {
    chooseTargets(choice({ need: { kind: 'several', max: 3 } }));
    pressTarget('orc');
    useTargets.setState({ refusal: { text: 'No.', anyway: false } });
    expect(escapeTargets()).toBe(true);
    expect(state()).toMatchObject({ refusal: null, marks: ['orc'] });
    expect(escapeTargets()).toBe(true);
    expect(state()).toMatchObject({ marks: [], choice: { mapId: 'm' } });
    expect(escapeTargets()).toBe(true);
    expect(state().choice).toBeNull();
    expect(escapeTargets()).toBe(false);
  });

  it('several are marked and unmarked up to the count, the own token only where it may be', async () => {
    const c = choice({ need: { kind: 'several', max: 2 }, self: true });
    chooseTargets(c);
    for (const id of ['orc', 'pc', 'wolf']) pressTarget(id);
    expect(state().marks).toEqual(['orc', 'pc']);
    pressTarget('orc');
    expect(state().marks).toEqual(['pc']);
    expect(c.send).not.toHaveBeenCalled();
    await sendTargets();
    expect(c.send).toHaveBeenCalledWith(['pc'], undefined, {});
    chooseTargets(choice());
    pressTarget('pc');
    expect(state().marks).toEqual([]);
  });

  it('rays may name one creature again, are taken back one by one, and go once all are named', async () => {
    const c = choice({ need: { kind: 'rays', count: 3 } });
    chooseTargets(c);
    for (const id of ['orc', 'orc', 'wolf', 'wolf']) pressTarget(id);
    expect(state().marks).toEqual(['orc', 'orc', 'wolf']);
    takeBackRay(1);
    expect(state().marks).toEqual(['orc', 'wolf']);
    await sendTargets();
    expect(c.send).not.toHaveBeenCalled();
    takeBackRay(0);
    for (const id of ['orc', 'wolf']) pressTarget(id);
    expect(targetsComplete(state())).toBe(true);
    await sendTargets();
    expect(c.send).toHaveBeenCalledWith(['wolf', 'orc', 'wolf'], undefined, {});
  });

  it('another slot level takes its own count and its own cast, and marks past it go', async () => {
    const sends = { 1: vi.fn(async () => ({ ok: true as const, eventIds: ['e1'] })), 2: vi.fn(async () => ({ ok: true as const, eventIds: ['e2'] })) };
    const at = (level: number): Pick<TargetChoice, 'need' | 'send' | 'without' | 'levels'> =>
      ({ need: { kind: 'several', max: level + 1 }, send: sends[level as 1 | 2], without: null, levels: { at: level, of: [1, 2], to: at } });
    const c = choice(at(2));
    chooseTargets(c);
    for (const id of ['orc', 'wolf', 'pc2']) pressTarget(id);
    pickTargetLevel(3);
    expect(state().choice).toBe(c);
    pickTargetLevel(1);
    expect(state()).toMatchObject({ marks: ['orc', 'wolf'], choice: { levels: { at: 1 } } });
    expect(state().choice!.source).toBe(c.source);
    await sendTargets();
    expect([sends[1].mock.calls.length, sends[2].mock.calls.length]).toEqual([1, 0]);
  });

  it('an area is sent as it is placed, whoever is in it', async () => {
    const c = choice({ need: { kind: 'area', area: { shape: 'sphere', sizeFt: 20 } } });
    const area = { shape: 'sphere', anchorX: 1, anchorY: 2, angle: 0, sizeFt: 20, widthFt: null, exact: false };
    chooseTargets(c);
    pressTarget('orc');
    expect(state().marks).toEqual([]);
    placeTargetArea(area);
    await settled();
    expect(c.send).toHaveBeenCalledWith([], area, {});
  });

  it('without a target: today\'s roll, and the choice is over', () => {
    const c = choice();
    chooseTargets(c);
    rollWithoutTarget();
    expect(c.without).toHaveBeenCalledTimes(1);
    expect(state().choice).toBeNull();
  });
});

describe('a refusal', () => {
  it('keeps the choice, and is over with the next target', async () => {
    const answers: Sent[] = [{ ok: false, error: 'No action left' }, ok];
    const c = choice({ send: vi.fn(async () => answers.shift()!) });
    chooseTargets(c);
    pressTarget('orc');
    await settled();
    expect(state()).toMatchObject({ choice: c, marks: ['orc'], refusal: { text: 'No action left', anyway: false }, result: null });
    pressTarget('wolf');
    expect(state().refusal).toBeNull();
    await settled();
    expect(state().result?.targets).toEqual(['wolf']);
  });

  it('that may go on sends the same targets again with `anyway`', async () => {
    const answers: Sent[] = [{ ok: false, error: 'No bat guano', anyway: true }, ok];
    const c = choice({ need: { kind: 'several', max: 3 }, send: vi.fn(async () => answers.shift()!) });
    chooseTargets(c);
    pressTarget('orc');
    await sendTargets();
    expect(state().refusal).toEqual({ text: 'No bat guano', anyway: true });
    await sendTargets(true);
    expect(c.send).toHaveBeenLastCalledWith(['orc'], undefined, { anyway: true });
    expect(state().result).not.toBeNull();
  });

  it('of what no event can say becomes the plain roll, and says so', async () => {
    const c = choice({ send: async () => ({ ok: false, error: 'developer words', plain: true }) });
    chooseTargets(c);
    pressTarget('orc');
    await settled();
    expect(c.without).toHaveBeenCalledTimes(1);
    expect(state()).toMatchObject({ choice: null, refusal: { text: WITHOUT_TARGET, anyway: false } });
  });

  it('of what may have counted is no plain roll either, until its own answer or the next turn', async () => {
    const lost: Sent = { ok: false, error: 'No answer', lost: true };
    const answers: Sent[] = [lost, { ok: false, error: 'It cannot be said.', plain: true }, { ok: false, error: 'No action left.' }];
    const c = choice({ send: vi.fn(async () => answers.shift()!) });
    chooseTargets(c);
    for (const target of ['orc', 'wolf']) { pressTarget(target); await settled(); }
    expect(state().refusal?.text).toBe(MAY_BE_CAST);
    rollWithoutTarget();
    expect(c.without).not.toHaveBeenCalled();
    pressTarget('orc');
    await settled();
    rollWithoutTarget();
    expect(c.without).toHaveBeenCalledTimes(1);

    const next = choice({ send: vi.fn(async () => lost) });
    chooseTargets(next);
    pressTarget('orc');
    await settled();
    const { combat } = useGameStore.getState();
    useGameStore.setState({ combat: { ...combat, active: true, round: 2 } });
    rollWithoutTarget();
    useGameStore.setState({ combat });
    expect(next.without).toHaveBeenCalledTimes(1);
  });

  it('is said though the choice ended meanwhile, and never in another one\'s place; an error thrown is one', async () => {
    const first = held();
    chooseTargets(choice({ send: first.send }));
    pressTarget('orc');
    cancelTargets();
    first.answer({ ok: false, error: 'Incapacitated', anyway: true });
    await vi.waitFor(() => expect(state().refusal).toEqual({ text: 'Incapacitated', anyway: false }));
    clearTargetResult();

    const second = held();
    chooseTargets(choice({ send: second.send }));
    pressTarget('orc');
    const other = choice({ source: { key: 'bow', name: 'Longbow', symbol: null } });
    chooseTargets(other);
    second.answer(ok);
    await Promise.resolve();
    await Promise.resolve();
    expect(state()).toMatchObject({ choice: other, result: null, refusal: null });

    chooseTargets(choice({ send: async () => { throw new Error('offline'); } }));
    pressTarget('orc');
    await settled();
    expect(state().refusal).toEqual({ text: 'offline', anyway: false });
  });

  it('nothing is marked or sent twice while it is under way', async () => {
    const h = held();
    chooseTargets(choice({ send: h.send }));
    pressTarget('orc');
    pressTarget('wolf');
    void sendTargets();
    expect(state().marks).toEqual(['orc']);
    expect(h.send).toHaveBeenCalledTimes(1);
    h.answer(ok);
    await settled();
  });
});

describe('what the map shows', () => {
  it('ends the choice with its map or its actor', () => {
    for (const seen of [{ mapId: 'other', there, drawn: there }, { mapId: 'm', there: new Set(['orc']), drawn: new Set(['orc']) }, { mapId: null, there, drawn: there }]) {
      chooseTargets(choice());
      tableSeen(seen);
      expect(state().choice).toBeNull();
    }
  });

  it('a target that leaves the viewer\'s sight loses its mark and every ray at it, and the question about it', async () => {
    chooseTargets(choice({ need: { kind: 'rays', count: 4 }, send: async () => ({ ok: false, error: 'No bat guano', anyway: true }) }));
    for (const id of ['orc', 'wolf', 'orc', 'wolf']) pressTarget(id);
    await sendTargets();
    expect(state().refusal?.anyway).toBe(true);
    tableSeen({ mapId: 'm', there, drawn: new Set(['pc', 'wolf']) });
    expect(state()).toMatchObject({ marks: ['wolf', 'wolf'], refusal: null });
  });

  it('offers the last target again on the same row, until it is no longer drawn', async () => {
    chooseTargets(choice());
    pressTarget('orc');
    await settled();
    chooseTargets(choice());
    expect(targetAgain(state())).toBe('orc');
    tableSeen({ mapId: 'm', there, drawn: there });
    expect(targetAgain(state())).toBe('orc');
    chooseTargets(choice({ source: { key: 'bow', name: 'Longbow', symbol: null } }));
    expect(targetAgain(state())).toBeNull();
    chooseTargets(choice());
    tableSeen({ mapId: 'm', there, drawn: new Set(['pc', 'wolf']) });
    expect(targetAgain(state())).toBeNull();
  });

  it('does not offer again a target that left while the attack was under way', async () => {
    const h = held();
    chooseTargets(choice({ send: h.send }));
    pressTarget('orc');
    tableSeen({ mapId: 'm', there, drawn: new Set(['pc']) });
    h.answer(ok);
    await settled();
    expect(state().last).toBeNull();
  });
});

describe('a hit that waits for its damage', () => {
  const open = { id: 'e1', awaitsDamage: true, damageQuestion: {}, actor: { tokenId: 'pc', mapId: 'm', name: 'Aldra' } } as unknown as CombatEventSent;
  const sword = choice().source;
  beforeEach(async () => {
    useCombatEvents.setState({ events: { e1: open } });
    chooseTargets(choice());
    pressTarget('orc');
    await settled();
  });

  it('outlives the end of the turn; a result that is told does not', () => {
    clearTargetResult();
    expect(state().result?.eventIds).toEqual(['e1']);
    useCombatEvents.setState({ events: { e1: { ...open, awaitsDamage: undefined } as CombatEventSent } });
    clearTargetResult();
    expect(state().result).toBeNull();
  });

  it('put away stays away until the bar opens next, and is asked again in the words it was sent with', () => {
    closeTargetResult();
    expect(state()).toMatchObject({ result: null, aside: ['e1'], sent: { e1: sword } });
    raiseHit(open, { key: 'e1', name: 'Attack', symbol: null });
    expect(state()).toMatchObject({ aside: [], result: { source: sword, actorTokenId: 'pc', eventIds: ['e1'] } });
    closeTargetResult();
    chooseTargets(choice({ source: { key: 'bow', name: 'Longbow', symbol: null } }));
    expect(state().aside).toEqual([]);
  });
});

describe('part of a choice asked about', () => {
  const rest = (send: NonNullable<Extract<Sent, { ok: true }>['ask']>['send']): Sent => ({ ok: true, eventIds: ['e1'], ask: { text: 'Out of range', range: true, send } });

  it('asks in the bar, and the yes answers the range alone and shows every event', async () => {
    const again = vi.fn(async (): Promise<Sent> => ({ ok: true, eventIds: ['e2'] }));
    chooseTargets(choice({ send: vi.fn(async () => rest(again)) }));
    pressTarget('orc');
    await settled();
    expect(state().refusal).toMatchObject({ text: 'Out of range', anyway: true });
    await sendTargets(true);
    expect(again).toHaveBeenCalledWith({ beyondRange: true });
    expect(state()).toMatchObject({ choice: null, refusal: null, result: { eventIds: ['e1', 'e2'] } });
  });

  it('left unanswered, what was taken is still shown', async () => {
    chooseTargets(choice({ send: vi.fn(async () => rest(vi.fn())) }));
    pressTarget('orc');
    await settled();
    cancelTargets();
    expect(state()).toMatchObject({ choice: null, result: { eventIds: ['e1'] } });
  });

  it('a yes to one question keeps the answer to the one before it', async () => {
    const send = vi.fn<TargetChoice['send']>()
      .mockResolvedValueOnce({ ok: false, error: 'Out of range', anyway: true, range: true })
      .mockResolvedValueOnce({ ok: false, error: 'No component', anyway: true })
      .mockResolvedValue(ok);
    chooseTargets(choice({ send }));
    pressTarget('orc');
    await settled();
    await sendTargets(true);
    await sendTargets(true);
    expect(send.mock.calls.map((c) => c[2])).toEqual([{}, { beyondRange: true }, { beyondRange: true, anyway: true }]);
  });
});
