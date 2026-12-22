/**
 * utils/combatCast (Mistwarden, 2026-12-19): a cast at targets is sent to the server first and spent by the sheet only
 * on an ok answer, once per cast; the server's dice are not rolled again by the sheet.
 */

import { describe, expect, it, vi } from 'vitest';
import { castWithTargets, usesCombatEvents } from '@/utils/combatCast';
import type { CastRequest } from '@/components/character-sheets/fifth-edition/sheetLive';
import type { CombatRequest } from '@/utils/rules/effects/combatEvent';
import type { CombatRequestAck } from '@/services/socket';

/** The sheet's cast path as far as spending goes: a 2nd-level slot and sorcery points, spent as useSheetActions cast spends them. */
function sheetPath() {
  const sheet = { slots: 3, sorceryPoints: 5 };
  const cast = vi.fn(async (request: CastRequest) => {
    if (request.spend && request.slotLevel !== null) sheet.slots -= 1;
    sheet.sorceryPoints -= (request.metamagic ?? []).length;
  });
  return { sheet, cast };
}

const spell: CastRequest = {
  name: 'Scorching Ray', spellLevel: 2, slotLevel: 2, ritual: false, spend: true, metamagic: ['Twinned Spell'],
  damage: { expression: '2d6', purpose: 'Scorching Ray damage' },
};
const ray = (target: string): CombatRequest => ({
  kind: 'attack', mapId: 'map-1', actorTokenId: 'pc', targetTokenId: target, roll: { expression: '1d20+7' },
  damage: { expression: '2d6', parts: [{ expression: '2d6', type: 'fire' }] }, spell: { name: 'Scorching Ray', slotLevel: 2 }, casting: { metamagic: ['Twinned Spell'] },
});

describe('castWithTargets', () => {
  it('leaves the slot and the sorcery points untouched when the server refuses the request', async () => {
    const { sheet, cast } = sheetPath();
    const send = vi.fn(async (): Promise<CombatRequestAck> => ({ ok: false, error: 'It cannot cast spells in this form' }));
    expect(await castWithTargets(send, cast, spell, [ray('orc'), ray('goblin')])).toEqual({ ok: false, error: 'It cannot cast spells in this form' });
    expect(cast).not.toHaveBeenCalled();
    expect(sheet).toEqual({ slots: 3, sorceryPoints: 5 });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('spends once on an ok answer, without the damage the server rolled, and sends the later rays in the first one\'s group', async () => {
    const { sheet, cast } = sheetPath();
    let n = 0;
    const send = vi.fn(async (_request: CombatRequest): Promise<CombatRequestAck> => ({ ok: true, eventId: `e${++n}`, groupId: 'g1' }));
    expect(await castWithTargets(send, cast, spell, [ray('orc'), ray('goblin'), ray('orc')])).toEqual({ ok: true, eventIds: ['e1', 'e2', 'e3'] });
    expect(sheet).toEqual({ slots: 2, sorceryPoints: 4 });
    expect(cast).toHaveBeenCalledTimes(1);
    expect(cast.mock.calls[0][0].damage).toBeUndefined();
    expect(cast.mock.calls[0][0].onServer).toBe(true);
    expect(send.mock.calls.map(([r]) => (r.kind === 'attack' ? r.groupId : 'save'))).toEqual([undefined, 'g1', 'g1']);
  });

  it('marks the healing the server rolled, its own terms kept, and leaves a heal cast with a save to the sheet', async () => {
    const { cast } = sheetPath();
    const send = vi.fn(async (): Promise<CombatRequestAck> => ({ ok: true, eventId: 'e1', groupId: null }));
    const heal = { expression: '1d8+3', purpose: 'Cure Wounds Healing', terms: [], selfTerms: [{ label: 'Blessed Healer', amount: 3 }], healsOther: true } as unknown as NonNullable<CastRequest['heal']>;
    await castWithTargets(send, cast, { ...spell, heal }, [{ kind: 'heal', mapId: 'map-1', actorTokenId: 'pc', targetTokenIds: ['bob'], heal: { expression: '1d8+3' } }]);
    expect(cast.mock.lastCall![0].heal).toEqual({ ...heal, onServer: true });
    await castWithTargets(send, cast, { ...spell, heal }, [ray('orc')]);
    expect(cast.mock.lastCall![0].heal).toEqual(heal);
  });

  it('leaves a cast only told to the sheet whole: its damage, its effect on the caster', async () => {
    const { cast } = sheetPath();
    const send = vi.fn(async (): Promise<CombatRequestAck> => ({ ok: true, eventId: 'e1', groupId: null }));
    await castWithTargets(send, cast, spell, [{ kind: 'cast', mapId: 'map-1', actorTokenId: 'pc', targetTokenIds: [], spell: { name: 'Blur', slotLevel: 2 } }]);
    expect(cast.mock.lastCall![0]).toEqual(spell);
  });

  it('sends the request before it spends', async () => {
    const order: string[] = [];
    await castWithTargets(async () => { order.push('send'); return { ok: true, eventId: 'e1', groupId: null }; }, async () => { order.push('spend'); }, spell, [ray('orc')]);
    expect(order).toEqual(['send', 'spend']);
  });

  it('sends nothing and spends nothing without a target', async () => {
    const { cast } = sheetPath();
    const send = vi.fn();
    expect((await castWithTargets(send, cast, spell, [])).ok).toBe(false);
    expect(send).not.toHaveBeenCalled();
    expect(cast).not.toHaveBeenCalled();
  });
});

describe('castWithTargets at its edges (pinned as they are: request first, sheet after)', () => {
  it('a sheet that refuses the spend without saying so: ok, the event stands and nothing is spent', async () => {
    const sheet = { slots: 1 };
    const refuse = vi.fn(async () => { /* the last slot went in another tab: the sheet says why itself and spends nothing */ });
    const send = vi.fn(async (): Promise<CombatRequestAck> => ({ ok: true, eventId: 'e1', groupId: 'g1' }));
    expect(await castWithTargets(send, refuse, spell, [ray('orc')])).toEqual({ ok: true, eventIds: ['e1'] });
    expect(sheet.slots).toBe(1);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('a sheet whose cast throws after the first request: the error goes up, the event stands, the later rays are never sent, and the cast ran once', async () => {
    const cast = vi.fn(async () => { throw new Error('The sheet could not be saved.'); });
    const send = vi.fn(async (): Promise<CombatRequestAck> => ({ ok: true, eventId: 'e1', groupId: 'g1' }));
    await expect(castWithTargets(send, cast, spell, [ray('orc'), ray('goblin'), ray('orc')])).rejects.toThrow('The sheet could not be saved.');
    expect(send).toHaveBeenCalledTimes(1);
    expect(cast).toHaveBeenCalledTimes(1);
  });

  it('a middle ray the server refuses is left out; the third is still sent, in the group, and the slot is spent once', async () => {
    const { sheet, cast } = sheetPath();
    const answers: CombatRequestAck[] = [{ ok: true, eventId: 'e1', groupId: 'g1' }, { ok: false, error: 'That cast is over' }, { ok: true, eventId: 'e3', groupId: 'g1' }];
    const send = vi.fn(async (_request: CombatRequest): Promise<CombatRequestAck> => answers.shift()!);
    expect(await castWithTargets(send, cast, spell, [ray('orc'), ray('goblin'), ray('orc')])).toEqual({ ok: true, eventIds: ['e1', 'e3'] });
    expect(send.mock.calls.map(([r]) => (r.kind === 'attack' ? r.groupId : 'save'))).toEqual([undefined, 'g1', 'g1']);
    expect(sheet).toEqual({ slots: 2, sorceryPoints: 4 });
  });

  it('a first answer with no group (a save, or a spell the server did not group) sends the later requests as they are, with no groupId', async () => {
    const { cast } = sheetPath();
    let n = 0;
    const send = vi.fn(async (_request: CombatRequest): Promise<CombatRequestAck> => ({ ok: true, eventId: `e${++n}`, groupId: null }));
    await castWithTargets(send, cast, spell, [ray('orc'), ray('goblin')]);
    expect(send.mock.calls.map(([r]) => (r.kind === 'attack' ? r.groupId : 'save'))).toEqual([undefined, undefined]);
    expect(cast).toHaveBeenCalledTimes(1);
  });
});

describe('usesCombatEvents', () => {
  it('follows the Attack and damage rule: auto and suggest (the default) with a target; manual or no target keeps the sheet\'s roll', () => {
    expect(usesCombatEvents({ attackDamage: 'auto' }, true)).toBe(true);
    expect(usesCombatEvents({}, true)).toBe(true);
    expect(usesCombatEvents(null, true)).toBe(true);
    expect(usesCombatEvents({ attackDamage: 'manual' }, true)).toBe(false);
    expect(usesCombatEvents({ attackDamage: 'auto' }, false)).toBe(false);
  });
});
