// Added for Mistwarden on 2026-12-14 (p05b).
import { describe, it, expect } from 'vitest';
import { defendedNpcHit } from '@/utils/rules/effects/evaluate';
import { characterDamageRequest, hitResult, previewLines, hitTraits, tokenDamageRequest, turnAttacker, type HandWeapon } from '../handDamage';

const WIGHT = { damageResistances: 'necrotic; bludgeoning, piercing, and slashing from nonmagical attacks that aren\'t silvered' };
const none = { spell: false, magical: false, silvered: false, adamantine: false };
const longbow: HandWeapon = { id: 'bow', name: 'Longbow', type: 'piercing', traits: { magical: false, silvered: false, adamantine: false } };
const silvered: HandWeapon = { id: 'sword', name: 'Silvered Longsword', type: 'slashing', traits: { magical: false, silvered: true, adamantine: false } };

describe('damage typed by hand', () => {
  it('sends one typed part, the weapon, and its traits with the switches on top', () => {
    expect(tokenDamageRequest('m', 't', 10, 'piercing', longbow, { ...none, magical: true }))
      .toEqual({ mapId: 'm', tokenId: 't', parts: [{ amount: 10, type: 'piercing' }], itemId: 'bow', magical: true, silvered: false, adamantine: false });
    expect(characterDamageRequest('c', 7, 'fire', null, none))
      .toEqual({ characterId: 'c', delta: -7, damageType: 'fire', magical: false, silvered: false, adamantine: false });
    // A switch the weapon turns on stays on, as the server ORs them.
    expect(hitTraits(silvered, none).silvered).toBe(true);
  });

  it('says a spell deals it, which is magical, so that what the caster ignores counts', () => {
    const spell = { ...none, spell: true };
    expect(characterDamageRequest('c', 20, 'fire', null, spell, { characterId: 'mira', name: 'Mira' }))
      .toEqual({ characterId: 'c', delta: -20, damageType: 'fire', spell: true, magical: true, silvered: false, adamantine: false, attackerCharacterId: 'mira' });
    expect(tokenDamageRequest('m', 't', 20, 'fire', null, spell)).toMatchObject({ spell: true, magical: true });
    expect(tokenDamageRequest('m', 't', 20, 'fire', null, none)).not.toHaveProperty('spell');
  });

  it('shows a resisted type as old and new value, with the reason', () => {
    const resisted = defendedNpcHit(WIGHT, [], [{ amount: 10, type: 'piercing' }], hitTraits(longbow, none));
    expect(resisted.amount).toBe(5);
    expect(hitResult(resisted.amount, resisted)).toEqual({
      rows: [{ type: 'piercing', level: 'resistance', from: 10, amount: 5 }], total: 5,
      reasons: [['Resists non-magical, non-silvered weapons.']],
    });
  });

  it('says a magical or silvered hit gets through in full', () => {
    const magic = defendedNpcHit(WIGHT, [], [{ amount: 10, type: 'piercing' }], { ...none, magical: true });
    expect(hitResult(magic.amount, magic)).toEqual({ rows: [], total: 10, reasons: [['Full damage, magical weapon.']] });
    const silver = defendedNpcHit(WIGHT, [], [{ amount: 10, type: 'slashing' }], hitTraits(silvered, none));
    expect(hitResult(silver.amount, silver)).toMatchObject({ rows: [], total: 10, reasons: [['Full damage, silvered weapon.']] });
  });

  it('keeps one untouched type, and a player without defenses, as a short line', () => {
    const plain = defendedNpcHit({}, [], [{ amount: 15, type: 'piercing' }], none);
    expect(hitResult(plain.amount, plain)).toEqual([' takes ', { what: '15' }]);
    expect(hitResult(5, undefined)).toEqual([' takes ', { what: '5' }]);
  });

  it('shows immunity and vulnerability, and an untouched type beside a resisted one, with the sum', () => {
    const immune = defendedNpcHit({ damageImmunities: 'poison' }, [], [{ amount: 8, type: 'poison' }], none);
    expect(hitResult(immune.amount, immune)).toEqual({ rows: [{ type: 'poison', level: 'immunity', from: 8, amount: 0 }], total: 0, reasons: [['Immune to ', { type: 'poison' }, '.']] });
    const weak = defendedNpcHit({ damageVulnerabilities: 'cold' }, [], [{ amount: 7, type: 'cold' }], none);
    expect(hitResult(weak.amount, weak)).toMatchObject({ rows: [{ level: 'vulnerability', from: 7, amount: 14 }], total: 14 });
    const two = defendedNpcHit(WIGHT, [], [{ amount: 11, type: 'piercing' }, { amount: 3, type: 'radiant' }], none);
    expect(hitResult(two.amount, two)).toMatchObject({ rows: [{ type: 'piercing', level: 'resistance', from: 11, amount: 5 }, { type: 'radiant', level: null, from: 3, amount: 3 }], total: 8 });
  });

  it('says where effects are kept by hand: the defenses, and the damage that went in as typed', () => {
    const kept = defendedNpcHit(WIGHT, [], [{ amount: 10, type: 'piercing' }], none);
    expect(hitResult(10, kept, false)).toMatchObject({ total: 10, reasons: [['Resists non-magical, non-silvered weapons.'], ['Not applied, effects are kept by hand.']] });
  });

  it('shows the same lines before Apply', () => {
    const resisted = defendedNpcHit(WIGHT, [], [{ amount: 10, type: 'piercing' }], none);
    expect(previewLines(resisted.parts)).toEqual(hitResult(5, resisted));
    expect(previewLines(resisted.parts, false)).toMatchObject({ total: 10, reasons: [['Resists non-magical, non-silvered weapons.'], ['Not applied, effects are kept by hand.']] });
    expect(previewLines(defendedNpcHit({}, [], [{ amount: 10, type: 'fire' }], none).parts)).toEqual({ rows: [], total: 10, reasons: [] });
  });
});

describe('the attacker of damage typed by hand (a kill is theirs)', () => {
  const combatants = [
    { tokenId: 'ilse-tok', name: 'Ilse', characterId: 'ilse' },
    { tokenId: 'goblin', name: 'Goblin', characterId: null },
  ] as never;
  const fight = (currentTokenId: string | null, active = true) => ({ active, currentTokenId, combatants });

  it("is the character whose turn it is, sent with the hit", () => {
    const attacker = turnAttacker(fight('ilse-tok'), { id: 'goblin', characterId: null });
    expect(attacker).toEqual({ characterId: 'ilse', name: 'Ilse' });
    expect(tokenDamageRequest('m', 'goblin', 5, 'fire', null, none, attacker)).toMatchObject({ attackerCharacterId: 'ilse' });
    expect(characterDamageRequest('brann', 5, 'fire', null, none, attacker)).toMatchObject({ attackerCharacterId: 'ilse' });
    expect(tokenDamageRequest('m', 'goblin', 5, 'fire', null, none, null)).not.toHaveProperty('attackerCharacterId');
  });

  it("is none out of a fight, on a creature's turn, or on the attacker's own token or character", () => {
    expect(turnAttacker(fight('ilse-tok', false), { id: 'goblin', characterId: null })).toBeNull();
    expect(turnAttacker(fight(null), { id: 'goblin', characterId: null })).toBeNull();
    expect(turnAttacker(fight('goblin'), { id: 'ilse-tok', characterId: 'ilse' })).toBeNull();
    expect(turnAttacker(fight('ilse-tok'), { id: 'ilse-tok', characterId: 'ilse' })).toBeNull();
    expect(turnAttacker(fight('ilse-tok'), { id: 'other-ilse-tok', characterId: 'ilse' })).toBeNull();
  });
});
