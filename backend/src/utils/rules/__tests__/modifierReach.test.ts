// Added for Mistwarden on 2026-12-25.
/**
 * What a DM's own feature or spell can say beyond the SRD's, as data: each part checked by the validator, and read once
 * through a test feature of no book.
 */

import { collectModifiers, damageAfterDefenses, type Effect, type Modifier } from '../effects';
import { auraGrantEffect } from '../effects/aura';
import { defendedDamage } from '../effects/evaluate';
import { defensesAgainst } from '../effects/res';
import { effectSchema, modifierSchema, TokenDamageSchema } from '../../../validators/effects';

type Extra = Record<string, unknown>;
const stat = (score: number) => ({ score, modifier: Math.floor((score - 10) / 2) });
const feature = (...modifiers: Modifier[]): Effect => ({ name: 'Test Ward', source: { kind: 'feature', name: 'Test Ward' }, modifiers });
const sheet = (modifiers: Modifier[] = [], extra: Extra = {}) => ({
  classes: [{ name: 'Cleric', level: 5 }], level: 5, proficiencyBonus: 3, inventory: [],
  stats: { strength: stat(16), dexterity: stat(14), constitution: stat(12), intelligence: stat(10), wisdom: stat(18), charisma: stat(8) },
  featuresAndTraits: modifiers.length ? [{ name: 'Test Ward', description: '', effects: [feature(...modifiers)] }] : [], ...extra,
});
const accepts = (m: unknown) => modifierSchema.safeParse(m).success;

describe('a resistance to damage from spells', () => {
  const ward: Modifier = { kind: 'resist', damage: ['fire'], level: 'resistance', fromSpells: true };

  it('is accepted on a modifier and in an aura, there only beside its damage types', () => {
    expect(modifierSchema.parse(ward)).toEqual(ward);
    expect(accepts({ ...ward, fromSpells: false })).toBe(false);
    const aura = (grants: Extra) => ({ kind: 'aura', feet: 10, grants });
    expect(accepts(aura({ resist: ['fire'], fromSpells: true }))).toBe(true);
    expect(accepts(aura({ fromSpells: true }))).toBe(false);
    expect(accepts(aura({ conditionImmunity: ['charmed'], fromSpells: true }))).toBe(false);
  });

  it('halves a spell\'s damage and no other, also where nobody says what deals it', () => {
    const taken = (hit?: Parameters<typeof defendedDamage>[4]) => defendedDamage(sheet([ward]), [], 11, 'fire', hit).amount;
    expect([taken({ magical: true, spell: true }), taken({ magical: true }), taken({ spell: false }), taken(true), taken()]).toEqual([5, 11, 11, 11, 11]);
    expect(damageAfterDefenses(11, 'fire', { magical: true }, collectModifiers({ sheet: sheet([ward]) }))).toEqual({ amount: 11, level: null, sources: [] });
  });

  it('comes from an aura as well, and what ignores a resistance ignores it', () => {
    const given = auraGrantEffect({ resist: ['fire'], fromSpells: true }, sheet());
    const mods = collectModifiers({ applied: [feature(...given.modifiers)] });
    const pierce = collectModifiers({ applied: [feature({ kind: 'defensePierce', damage: ['fire'], pierce: 'ignoreResistance' })] });
    expect(damageAfterDefenses(11, 'fire', { spell: true }, mods).amount).toBe(5);
    expect(damageAfterDefenses(11, 'fire', { spell: true }, defensesAgainst(pierce, mods)).amount).toBe(11);
  });

  it('leaves one without the field as it was, and `token.damage` takes the trait', () => {
    const plain: Modifier = { kind: 'resist', damage: ['fire'], level: 'resistance' };
    expect(defendedDamage(sheet([plain]), [], 11, 'fire', { magical: true }).amount).toBe(5);
    const hit = { mapId: 'm', tokenId: 't', parts: [{ amount: 5, type: 'fire' }] };
    expect(TokenDamageSchema.safeParse({ ...hit, spell: true }).success).toBe(true);
    expect(TokenDamageSchema.safeParse({ ...hit, spell: 'yes' }).success).toBe(false);
    expect(effectSchema.safeParse(feature(ward)).success).toBe(true);
  });
});
