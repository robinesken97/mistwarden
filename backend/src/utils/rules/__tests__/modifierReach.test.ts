// Added for Mistwarden on 2026-12-25.
/**
 * What a DM's own feature or spell can say beyond the SRD's, as data: each part checked by the validator, and read once
 * through a test feature of no book.
 */

import { collectModifiers, critDiceOf, damageAfterDefenses, deriveAttacks, type Effect, type Modifier } from '../effects';
import { auraGrantEffect, auraHolderOf } from '../effects/aura';
import { defendedDamage, sheetRollReasons, speedFactor, statTerms } from '../effects/evaluate';
import { typesOfDice } from '../effects/damageParts';
import { defensesAgainst } from '../effects/res';
import { spellEffectFor, spellVariantsFor, srdSpellVariants, type SpellMappingRow } from '../effects/srdSpells';
import { readRerollRule, rerollReason, rerollsFor } from '../fifthEdition';
import { rerollRuleSchema } from '../../../validators/game-systems/featureEntry.schema';
import { maximizesHealing, spellHealTerms, spellTermText, withSpellDamageMods } from '../effects/spellMods';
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

describe('what a feature does to its holder\'s spells', () => {
  const mod = (m: Extra): Modifier => ({ kind: 'spellMod', mod: m }) as unknown as Modifier;
  const spark = { do: 'damage', dice: { count: 1, sides: 8 } };
  const cast = { level: 3 };
  const rolls = (m: Extra, later = false, parts = [{ expression: '8d6+3', type: 'fire' }]) => {
    const data = sheet([mod(m)]);
    return withSpellDamageMods(parts, data, collectModifiers({ sheet: data }), cast, later)[0];
  };

  it('is accepted with dice, once a cast, a formula for healing and a creature at 0 hit points; damage needs an amount or dice', () => {
    for (const m of [spark, { ...spark, once: true, amount: { ability: 'wis' } }, { do: 'heal', flat: 0, amount: { proficiency: true }, to: 'target' }, { do: 'maximize', on: 'healing', atZeroHp: true }]) expect(modifierSchema.parse(mod(m))).toEqual(mod(m));
    for (const m of [{ do: 'damage' }, { do: 'damage', once: true }, { ...spark, once: false }, { do: 'heal', amount: 2, to: 'target' }, { do: 'maximize', on: 'healing', atZeroHp: 'yes' }]) expect(accepts(mod(m))).toBe(false);
  });

  it('adds dice before the flat part, with a number beside them, and says both', () => {
    expect(rolls(spark)).toMatchObject({ expression: '8d6+1d8+3', terms: [{ label: 'Test Ward', dice: '1d8' }] });
    const both = rolls({ ...spark, amount: { ability: 'wis' } });
    expect(both.expression).toBe('8d6+1d8+7');
    expect(both.terms.map(spellTermText)).toEqual(['Test Ward +1d8+4']);
    expect(rolls(spark).terms.map(spellTermText)).toEqual(['Test Ward +1d8']);
    expect(rolls({ ...spark, type: 'cold' }).expression).toBe('8d6+3');
    expect(rolls(spark, false, [{ expression: '5', type: 'fire' }]).expression).toBe('1d8+5');
  });

  it('counts on every roll of a cast, or only on the first', () => {
    expect([rolls(spark).expression, rolls(spark, true).expression]).toEqual(['8d6+1d8+3', '8d6+1d8+3']);
    expect([rolls({ ...spark, once: true }).expression, rolls({ ...spark, once: true }, true).expression]).toEqual(['8d6+1d8+3', '8d6+3']);
    expect(rolls({ ...spark, once: true }).terms.map(spellTermText)).toEqual(['Test Ward +1d8 once a cast']);
  });

  it('heals by a formula of the caster\'s sheet, beside the flat number and the spell\'s level', () => {
    const terms = (m: Extra) => { const data = sheet([mod(m)]); return spellHealTerms(collectModifiers({ sheet: data }), cast, 'target', data).map((t) => t.amount); };
    expect(terms({ do: 'heal', flat: 1, amount: { ability: 'wis' }, plusSpellLevel: true, to: 'target' })).toEqual([8]);
    expect(terms({ do: 'heal', flat: 2, plusSpellLevel: true, to: 'target' })).toEqual([5]);
    expect(terms({ do: 'heal', flat: 0, amount: { ability: 'cha', min: 0 }, to: 'target' })).toEqual([]);
  });

  it('puts healing dice at their highest on a creature shown as down alone', () => {
    const named = (m: Extra, down?: boolean) => maximizesHealing(collectModifiers({ sheet: sheet([mod(m)]) }), down);
    const down = { do: 'maximize', on: 'healing', atZeroHp: true };
    expect([named(down), named(down, false), named(down, true)]).toEqual([undefined, undefined, 'Test Ward']);
    expect([named({ do: 'maximize', on: 'healing' }), named({ do: 'maximize', on: 'healing' }, true)]).toEqual(['Test Ward', 'Test Ward']);
  });
});

describe('what an aura can do besides', () => {
  const all = {
    attackedAdvantage: true as const, saveDisadvantage: ['wis' as const, 'cha' as const], initiative: { ability: 'cha' as const }, speed: 0 as const,
    turns: [{ at: 'turnStart' as const, damage: { count: { ability: 'wis' as const }, sides: 6 as const }, type: 'fire' as const }, { at: 'turnEnd' as const, tempHp: { proficiency: true as const } }],
  };
  const aura = (grants: Extra) => ({ kind: 'aura', feet: 10, reach: 'enemies', grants });

  it('is accepted as data, and refused half written', () => {
    expect(modifierSchema.parse(aura(all))).toEqual(aura(all));
    for (const grants of [{ speed: { turnStart: 10 } }, { saveDisadvantage: 'all' }, { turns: [{ at: 'turnEnd', tempHp: { count: 1, sides: 4 } }] }]) expect(accepts(aura(grants))).toBe(true);
    for (const grants of [
      { speed: 10 }, { speed: {} }, { saveDisadvantage: [] }, { saveDisadvantage: ['luck'] }, { attackedAdvantage: false }, { turns: [] },
      { turns: [{ at: 'turnStart', damage: { count: 1, sides: 6 } }] }, { turns: [{ at: 'never', tempHp: 3 }] }, { turns: [{ at: 'turnStart', tempHp: 3, damage: { count: 1, sides: 6 }, type: 'fire' }] },
    ]) expect(accepts(aura(grants))).toBe(false);
  });

  it('puts plain numbers of its holder\'s sheet on who is in it, marked as harmful', () => {
    const given = auraGrantEffect(all, sheet());
    expect(given).toEqual({
      harmful: true, holderHooks: [],
      modifiers: [
        { kind: 'roll', on: { kind: 'attackAgainst' }, mode: 'adv', when: ['fromAuraSide'] },
        { kind: 'roll', on: { kind: 'save', ability: 'wis' }, mode: 'dis' }, { kind: 'roll', on: { kind: 'save', ability: 'cha' }, mode: 'dis' },
        { kind: 'bonus', target: 'initiative', amount: -1 }, { kind: 'speedScale', factor: 0 },
      ],
      hooks: [
        { at: 'turnStart', of: 'target', action: { damage: { count: 4, sides: 6 }, type: 'fire' } },
        { at: 'turnEnd', of: 'target', action: { tempHp: 3 } },
      ],
    });
    const mods = collectModifiers({ sheet: sheet(), applied: [feature(...given.modifiers)] });
    expect(sheetRollReasons(sheet(), { kind: 'save', ability: 'wis' }, mods)).toEqual([{ label: 'Test Ward', effect: 'dis' }]);
    expect(sheetRollReasons(sheet(), { kind: 'save', ability: 'dex' }, mods)).toEqual([]);
    expect(statTerms(['initiative'], mods, sheet()).map((t) => t.amount)).toEqual([-1]);
    expect(speedFactor(mods).factor).toBe(0);
  });

  it('a speed for who starts its turn there is a hook; what helps is no harm, and nothing worked out as nothing is left out', () => {
    expect(auraGrantEffect({ speed: { turnStart: 10 }, initiative: 2 }, sheet())).toEqual({ modifiers: [{ kind: 'bonus', target: 'initiative', amount: 2 }], hooks: [{ at: 'turnStart', of: 'target', action: { speed: 10 } }], holderHooks: [] });
    expect(auraGrantEffect({ speed: { turnStart: 0 }, initiative: 0, turns: [{ at: 'turnEnd', tempHp: { ability: 'cha' } }] }, sheet())).toEqual({ modifiers: [], hooks: [], holderHooks: [] });
  });

  it('names its holder\'s token by its row alone', () => {
    const source = (kind: 'area' | 'spell', id?: string) => ({ source: { kind, name: 'x', ...(id && { id }) } });
    expect([auraHolderOf(source('area', 'aura:m1:tok-1:g-ring')), auraHolderOf(source('area', 'a-1')), auraHolderOf(source('spell', 'aura:m1:tok-1:g-ring')), auraHolderOf(source('area'))]).toEqual(['tok-1', undefined, undefined, undefined]);
  });
});

describe('for one damage type', () => {
  const armed = (...modifiers: Modifier[]) => sheet(modifiers, { inventory: [{ name: 'Longsword', quantity: 1, equipped: true }, { name: 'Mace', quantity: 1, equipped: true }] });
  const attacks = (...modifiers: Modifier[]) => { const data = armed(...modifiers); return deriveAttacks(data, collectModifiers({ sheet: data })); };

  it('is accepted on a weapon damage bonus, crit dice and a damage reroll, and on nothing it means nothing for', () => {
    const bonus = { kind: 'bonus', target: 'damage.all', amount: 2, damageType: 'slashing' };
    expect(modifierSchema.parse(bonus)).toEqual(bonus);
    for (const m of [{ ...bonus, target: 'ac' }, { ...bonus, target: 'attack.all' }, { ...bonus, damageType: 'sharp' }]) expect(accepts(m)).toBe(false);
    expect(accepts({ kind: 'critDice', count: 1, on: 'melee', damageType: 'slashing' })).toBe(true);
    expect(accepts({ kind: 'critDice', count: 1, on: 'melee', damageType: 'sharp' })).toBe(false);
    const rule = { type: 'reroll', on: ['damage'], atMost: 1, damageType: 'fire' };
    expect([rerollRuleSchema.parse(rule), readRerollRule(rule)]).toEqual([rule, rule]);
    expect([rerollRuleSchema.safeParse({ ...rule, damageType: 'sharp' }).success, readRerollRule({ ...rule, damageType: 'sharp' })]).toEqual([false, undefined]);
  });

  it('adds a damage bonus to the weapon of that type alone', () => {
    const rolls = (...m: Modifier[]) => Object.fromEntries(attacks(...m).map((a) => [a.name, a.damageRoll]));
    const plain = rolls();
    const slashing = rolls({ kind: 'bonus', target: 'damage.melee', amount: 2, damageType: 'slashing' });
    expect([plain.Longsword, slashing.Longsword]).toEqual(['1d8+3', '1d8+5']);
    expect({ ...slashing, Longsword: 0 }).toEqual({ ...plain, Longsword: 0 });
    expect(rolls({ kind: 'bonus', target: 'damage.melee', amount: 2 })).toMatchObject({ Longsword: '1d8+5', Mace: '1d6+5' });
  });

  it('adds crit dice where the attack says its damage is of that type', () => {
    const data = armed({ kind: 'critDice', count: 1, on: 'melee', damageType: 'slashing' }, { kind: 'critDice', count: 1, on: 'melee' });
    const count = (damageType?: string) => critDiceOf({ range: 5, damageType }, collectModifiers({ sheet: data }), data).count;
    expect([count('slashing'), count('Slashing'), count('fire'), count()]).toEqual([2, 2, 1, 1]);
  });

  it('rolls again only the dice of that type', () => {
    const rules = rerollsFor([{ name: 'Test Ember', reroll: { type: 'reroll', on: ['damage'], atMost: 1, damageType: 'fire' } }], 'damage');
    expect([rerollReason(rules, 6, 1, 'fire'), rerollReason(rules, 6, 2, 'fire'), rerollReason(rules, 6, 1, 'cold'), rerollReason(rules, 6, 1)]).toEqual(['Test Ember', null, null, null]);
    expect(rerollReason(rerollsFor([{ name: 'Any', reroll: { type: 'reroll', on: ['damage'], atMost: 1 } }], 'damage'), 6, 1)).toBe('Any');
    const spells = [{ name: 'Test Ember', reroll: readRerollRule({ type: 'reroll', on: ['damage'], atMost: 1, damageType: 'fire', spellOnly: true }) }];
    expect([rerollsFor(spells, 'damage').length, rerollsFor(spells, 'damage', true).length, rerollsFor(spells, 'damage', false, true).length]).toEqual([0, 0, 1]);
    expect(typesOfDice([{ expression: '1d8+1d4+3', type: 'slashing' }, { expression: '2d6', type: 'fire' }], '1d8+1d4+3+2d6')).toEqual(['slashing', 'slashing', 'fire']);
    expect(typesOfDice([{ expression: '1d8', type: 'fire' }], '2d6')).toEqual([]);
  });
});

describe('a spell of several effects', () => {
  const effect = (name: string): Effect => ({ name, source: { kind: 'spell', name: 'Test Hex' }, modifiers: [] });
  const row = (name: string, ...names: string[]): SpellMappingRow => ({ kind: 'spell', owner: '*', name, mapping: { effects: names.map(effect) } });

  it('gives a choice by each effect\'s own name, and no effect until one is picked', () => {
    const rows = [row('test hex', 'Slow Hex (test)', 'Blind Hex')];
    const variants = spellVariantsFor('Test Hex', rows);
    expect(variants).toEqual([{ key: 'test hex (slow hex (test))', label: 'Slow Hex (test)' }, { key: 'test hex (blind hex)', label: 'Blind Hex' }]);
    expect(spellEffectFor('Test Hex', rows)).toBeUndefined();
    expect(variants.map((v) => spellEffectFor(v.key, rows)?.name)).toEqual(['Slow Hex (test)', 'Blind Hex']);
  });

  it('is as it was with one effect, with none of the instance\'s, and for the SRD\'s own choices', () => {
    const one = [row('bestow curse', 'Test Curse')];
    expect([spellVariantsFor('Bestow Curse', one), spellEffectFor('Bestow Curse', one)?.name]).toEqual([[], 'Test Curse']);
    expect(spellVariantsFor('Bestow Curse')).toEqual(srdSpellVariants('Bestow Curse'));
    expect(srdSpellVariants('Bestow Curse')).toHaveLength(6);
    expect([spellVariantsFor('Bless'), spellEffectFor('Bless')?.name]).toEqual([[], 'Bless']);
    // Several of the instance's take the SRD's place.
    const several = [row('bestow curse', 'Test A', 'Test B')];
    expect(spellVariantsFor('Bestow Curse', several).map((v) => v.label)).toEqual(['Test A', 'Test B']);
  });
});
