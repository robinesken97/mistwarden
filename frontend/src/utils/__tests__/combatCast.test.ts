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
    expect(send.mock.calls.map(([r]) => (r.kind === 'attack' ? r.groupId : 'save'))).toEqual([undefined, 'g1', 'g1']);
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

describe('usesCombatEvents', () => {
  it('follows the Attack and damage rule: auto and suggest (the default) with a target; manual or no target keeps the sheet\'s roll', () => {
    expect(usesCombatEvents({ attackDamage: 'auto' }, true)).toBe(true);
    expect(usesCombatEvents({}, true)).toBe(true);
    expect(usesCombatEvents(null, true)).toBe(true);
    expect(usesCombatEvents({ attackDamage: 'manual' }, true)).toBe(false);
    expect(usesCombatEvents({ attackDamage: 'auto' }, false)).toBe(false);
  });
});
