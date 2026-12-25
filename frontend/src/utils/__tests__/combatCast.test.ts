/**
 * utils/combatCast (Mistwarden, 2026-12-19): a cast at targets is sent to the server first and spent by the sheet only
 * on an ok answer, once per cast; the server's dice are not rolled again by the sheet.
 */

import { describe, expect, it, vi } from 'vitest';
import { CAST_OVER, additionSpends, castWithTargets, damageWithAdditions, usesCombatEvents, type HitAddition } from '@/utils/combatCast';
import { recordRiderUses } from '@/utils/sheetMechanics';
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

  it('a cast that is over stops the rays still to come, and says so once', async () => {
    const { cast } = sheetPath();
    const answers: CombatRequestAck[] = [{ ok: true, eventId: 'e1', groupId: 'g1', warning: 'Not prepared' }, { ok: false, error: CAST_OVER }];
    const send = vi.fn(async (_request: CombatRequest): Promise<CombatRequestAck> => answers.shift()!);
    expect(await castWithTargets(send, cast, spell, [ray('orc'), ray('goblin'), ray('orc')])).toEqual({ ok: true, eventIds: ['e1'], warning: 'Not prepared', refused: CAST_OVER });
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('a sheet that says it did not take the spend', async () => {
    const send = vi.fn(async (): Promise<CombatRequestAck> => ({ ok: true, eventId: 'e1', groupId: 'g1' }));
    expect(await castWithTargets(send, async () => false, spell, [ray('orc')])).toEqual({ ok: true, eventIds: ['e1'], unspent: true });
  });

  it('a middle ray the server refuses is left out; the third is still sent, in the group, and the slot is spent once', async () => {
    const { sheet, cast } = sheetPath();
    const answers: CombatRequestAck[] = [{ ok: true, eventId: 'e1', groupId: 'g1' }, { ok: false, error: 'No such creature' }, { ok: true, eventId: 'e3', groupId: 'g1' }];
    const send = vi.fn(async (_request: CombatRequest): Promise<CombatRequestAck> => answers.shift()!);
    expect(await castWithTargets(send, cast, spell, [ray('orc'), ray('goblin'), ray('orc')])).toEqual({ ok: true, eventIds: ['e1', 'e3'], refused: 'No such creature' });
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

describe('damageWithAdditions', () => {
  const hit = { id: '0b8f4c1e-6a51-4f0e-9d0a-3f1f5b3a2c11', damageQuestion: { turnId: 'turn-of-the-hit' } };
  const added: HitAddition[] = [
    { name: 'Divine Smite', expression: '+2d8', type: 'radiant', spend: 1, versus: { types: ['undead', 'fiend'], answer: false } },
    { name: 'Sneak Attack', expression: '3d6', type: null, once: true },
    { name: 'Hunter\'s Mark', expression: '+1d6', type: null },
  ];

  it('sends the dice without their leading plus, then records the slot and the once-per-turn use in the turn of the hit', async () => {
    const send = vi.fn(async () => ({ ok: true as const }));
    const record = vi.fn(async () => true);
    expect(await damageWithAdditions(send, record, hit, added)).toEqual({ ok: true, spent: true });
    expect(send).toHaveBeenCalledWith({
      eventId: hit.id,
      additions: [
        { name: 'Divine Smite', expression: '2d8', type: 'radiant', versus: { types: ['undead', 'fiend'], answer: false } },
        { name: 'Sneak Attack', expression: '3d6', type: null },
        { name: 'Hunter\'s Mark', expression: '1d6', type: null },
      ],
    });
    expect(record.mock.calls).toEqual([[[
      { id: `${hit.id}:0:Divine Smite`, name: 'Divine Smite', spend: 1 },
      { id: `${hit.id}:1:Sneak Attack`, name: 'Sneak Attack', turn: 'turn-of-the-hit' },
    ]]]);
  });

  it('records nothing where the answer is refused, and nothing where nothing costs anything', async () => {
    const record = vi.fn(async () => true);
    expect(await damageWithAdditions(async () => ({ ok: false, error: 'That attack is not waiting for its damage' }), record, hit, added)).toEqual({ ok: false, error: 'That attack is not waiting for its damage' });
    expect(await damageWithAdditions(async () => ({ ok: true }), record, hit, [added[2]])).toEqual({ ok: true, spent: true });
    expect(record).not.toHaveBeenCalled();
  });

  it('gives a second save the same ids, each its own and at most 64 characters, so the sheet spends a slot once', async () => {
    const long = [added[0], { ...added[0], name: 'Divine Smite against the undead of the old barrow' }, { ...added[0], name: 'Divine Smite against the undead of the old keep' }];
    const record = vi.fn(async () => false);
    expect(await damageWithAdditions(async () => ({ ok: true }), record, hit, long)).toEqual({ ok: true, spent: false });
    const uses = additionSpends(hit, long);
    expect(record).toHaveBeenCalledWith(uses);
    expect(new Set(uses.map((u) => u.id)).size).toBe(3);
    expect(Math.max(...uses.map((u) => u.id.length))).toBeLessThanOrEqual(64);
    const sheet = { spellcasting: { slots: { 1: { total: 4, expended: 0 } } } } as unknown as Parameters<typeof recordRiderUses>[0];
    const once = recordRiderUses(sheet, uses);
    expect(once.spellcasting?.slots?.[1]?.expended).toBe(3);
    expect(recordRiderUses(once, uses)).toEqual(once);
  });
});
