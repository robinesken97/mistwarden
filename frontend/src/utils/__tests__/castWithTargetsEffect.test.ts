// Added for Mistwarden on 2026-12-26.
/**
 * A spell that keeps something on its caster and attacks or asks a save with the cast: at a target it starts the same
 * effect as without one, once, and the first attack rolls its damage (findings F11).
 */
import { describe, expect, it, vi } from 'vitest';
import type { CastRequest } from '@/components/character-sheets/fifth-edition/sheetLive';
import type { CombatRequestAck } from '@/services/socket';
import type { SpellSummary } from '@/types/spells';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { casterEffect } from '../castEffect';
import { castWithTargets } from '../combatCast';
import { spellRequests } from '../combatRequests';

const score = (n: number) => ({ score: n, modifier: Math.floor((n - 10) / 2) });
const sheet = {
  class: 'Cleric', level: 13, classes: [{ name: 'Cleric', level: 13 }], proficiencyBonus: 5, inventory: [], attacks: [],
  stats: { strength: score(10), dexterity: score(10), constitution: score(10), intelligence: score(10), wisdom: score(18), charisma: score(10) },
} as unknown as FifthEditionCharacterData;
const ctx = { mapId: 'm', actorTokenId: 'pc', gm: false, secret: false };

/** Name, level and the mechanics its library row has; `effect`: what stays on the caster. */
const spells: Array<[string, number, Partial<SpellSummary>, string | undefined]> = [
  ['Spiritual Weapon', 2, { attackType: 'melee' }, 'Spiritual Weapon'],
  ['Delayed Blast Fireball', 7, { saveAbility: 'dexterity' }, 'Delayed Blast Fireball'],
  ['Flame Blade', 2, { attackType: 'melee', damage: '3d6 fire' }, undefined],
  ['Flaming Sphere', 2, { saveAbility: 'dexterity', damage: '2d6 fire' }, undefined],
  ['Call Lightning', 3, { saveAbility: 'dexterity', damage: '3d10 lightning' }, undefined],
  ['Moonbeam', 2, { saveAbility: 'constitution', damage: '2d10 radiant' }, undefined],
];

const requestsFor = (name: string, level: number, linked: Partial<SpellSummary>, slotLevel = level) => {
  const built = spellRequests(ctx, {
    spell: { name, level }, linked: { id: name, name, level, ...linked } as SpellSummary, slotLevel, characterLevel: 13,
    sheet, mods: [], attackBonus: 9, targets: ['orc'],
  });
  if (!built.ok) throw new Error(built.reason);
  return built.requests;
};

describe.each(spells)('%s at a target', (name, level, linked, effect) => {
  it('starts what it starts without one, once', async () => {
    const request: CastRequest = { name, spellLevel: level, slotLevel: level, ritual: false, spend: true };
    const run = vi.fn((_request: CastRequest) => undefined);
    const send = async (): Promise<CombatRequestAck> => ({ ok: true, eventId: 'e1', groupId: null });
    await castWithTargets(send, run, request, requestsFor(name, level, linked));
    expect(run).toHaveBeenCalledTimes(1);
    expect(casterEffect(run.mock.calls[0][0])).toEqual(casterEffect(request));
    expect(casterEffect(run.mock.calls[0][0])?.name).toBe(effect);
    // The effect waits on this cast's event: the server drops it with a countered one.
    expect(run.mock.calls[0][0].castEventId).toBe('e1');
  });
});

describe('the damage of the first attack', () => {
  it.each([[2, '1d8+4'], [3, '1d8+4'], [4, '2d8+4'], [6, '3d8+4']])('Spiritual Weapon in a slot of level %i rolls %s', (slot, expression) => {
    expect(requestsFor('Spiritual Weapon', 2, { attackType: 'melee' }, slot)).toEqual([expect.objectContaining({ damage: { expression, parts: [{ expression, type: 'force' }], terms: [{ label: 'Wisdom', amount: 4, kind: 'ability', key: 'wisdom' }] } })]);
  });

  it('is the row\'s own dice where it has some', () => {
    expect(requestsFor('Spiritual Weapon', 2, { attackType: 'melee', damage: '3d6 fire' })).toEqual([expect.objectContaining({ damage: { expression: '3d6', parts: [{ expression: '3d6', type: 'fire' }] } })]);
  });
});
