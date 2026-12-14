// Added for Mistwarden on 2026-12-14 (p05b).
import { describe, it, expect } from 'vitest';
import { defendedNpcHit } from '@/utils/rules/effects/evaluate';
import { characterDamageRequest, hitPieces, previewPieces, hitTraits, tokenDamageRequest, turnAttacker, type HandWeapon, type Piece } from '../handDamage';

const words = (pieces: Piece[]) => pieces.map((p) => (typeof p === 'string' ? p : 'what' in p ? p.what : p.capital ? p.type.toUpperCase() : p.type)).join('');
const WIGHT = { damageResistances: 'necrotic; bludgeoning, piercing, and slashing from nonmagical attacks that aren\'t silvered' };
const none = { magical: false, silvered: false, adamantine: false };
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

  it('says a resistance against non-magical, non-silvered weapons, and that a magical hit gets through', () => {
    const resisted = defendedNpcHit(WIGHT, [], [{ amount: 10, type: 'piercing' }], hitTraits(longbow, none));
    expect(resisted.amount).toBe(5);
    expect(words(hitPieces(resisted.amount, resisted))).toBe(' resists piercing from non-magical, non-silvered weapons: 10 becomes 5');
    const magic = defendedNpcHit(WIGHT, [], [{ amount: 10, type: 'piercing' }], { magical: true });
    expect(words(hitPieces(magic.amount, magic))).toBe(' takes 10, the resistance does not apply, magical weapon');
    const silver = defendedNpcHit(WIGHT, [], [{ amount: 10, type: 'slashing' }], hitTraits(silvered, none));
    expect(words(hitPieces(silver.amount, silver))).toBe(' takes 10, the resistance does not apply, silvered weapon');
  });

  it('says no resistance, immunity, a part in full, effects kept by hand, and only the damage without defenses', () => {
    const plain = defendedNpcHit({}, [], [{ amount: 15, type: 'piercing' }], none);
    expect(words(hitPieces(plain.amount, plain))).toBe(' takes 15, no resistance');
    const immune = defendedNpcHit({ damageImmunities: 'poison' }, [], [{ amount: 8, type: 'poison' }], none);
    expect(words(hitPieces(immune.amount, immune))).toBe(' is immune to poison, takes 0');
    const two = defendedNpcHit(WIGHT, [], [{ amount: 11, type: 'piercing' }, { amount: 3, type: 'radiant' }], none);
    expect(words(hitPieces(two.amount, two))).toBe(' resists piercing from non-magical, non-silvered weapons: 11 becomes 5. RADIANT 3 in full. Takes 8');
    expect(words(hitPieces(10, defendedNpcHit(WIGHT, [], [{ amount: 10, type: 'piercing' }], none), false))).toBe(' resists piercing from non-magical, non-silvered weapons: 10 becomes 5. Not applied, effects are kept by hand: takes 10');
    expect(words(hitPieces(5, undefined))).toBe(' takes 5');
  });

  it('says before Apply what the defenses make of the hit (mock ride 12)', () => {
    const resisted = defendedNpcHit(WIGHT, [], [{ amount: 10, type: 'piercing' }], none);
    expect(words(previewPieces('Wight', resisted.parts))).toBe('Resisted: piercing ×½ (10 → 5). The Wight resists non-magical, non-silvered piercing');
    expect(words(previewPieces('Wight', defendedNpcHit(WIGHT, [], [{ amount: 10, type: 'piercing' }], { magical: true }).parts))).toBe('Full damage, the resistance does not apply, magical weapon');
    expect(words(previewPieces('Ogre', defendedNpcHit({}, [], [{ amount: 10, type: 'fire' }], none).parts))).toBe('Full damage, no resistance');
    expect(words(previewPieces('Wight', resisted.parts, false))).toBe('Resisted: piercing ×½ (10 → 5). The Wight resists non-magical, non-silvered piercing. Not applied, effects are kept by hand');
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
