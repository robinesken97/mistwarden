// Added for Mistwarden on 2026-12-14.
/**
 * The effect kinds of 2026-12-14 (effects/model.ts): dice off a roll (Bane), a
 * floor on the Armor Class (Barkskin), a scaled speed (Haste, Slow, Haste's
 * lethargy), a feature aura (Aura of Protection, Aura of Courage); a spell's
 * upcast (effects/upcast.ts), Dispel Magic's need (effects/dispel.ts) and the
 * instance's spell mappings before the SRD table (srdSpells.ts spellEffectFor).
 */
import { collectModifiers, deriveAttacks, featureAuras, rollDiceExpression, rollDiceTerms, sheetRollReasons, type Effect } from '../effects';
import { srdSpellEffect, spellEffectFor } from '../effects/srdSpells';
import { castSpellEffect, upcastSteps } from '../effects/upcast';
import { dispelNeed } from '../effects/dispel';
import { fifthEditionArmorClassBreakdown, fifthEditionSaveBreakdown, fifthEditionSpeedBreakdown } from '../fifthEdition';
import { effectSchema } from '../../../validators/effects';
import { FeatureMappingWriteSchema } from '../../../validators/featureMappings';

const spell = (name: string): Effect => {
  const effect = srdSpellEffect(name);
  if (!effect) throw new Error(`no row for ${name}`);
  return effect;
};
const scores = { strength: { score: 10 }, dexterity: { score: 14 }, constitution: { score: 12 }, intelligence: { score: 10 }, wisdom: { score: 16 }, charisma: { score: 16 } };
/** Level 1, Dexterity 14 (+2), no armor (AC 12), speed 30. */
const sheet = (extra: Record<string, unknown> = {}) => ({ level: 1, proficiencyBonus: 2, stats: scores, baseSpeed: 30, hp: { current: 12, maximum: 12, temporary: 0 }, ...extra });
const mods = (data: unknown, ...effects: Effect[]) => collectModifiers({ sheet: data, applied: effects });

describe('Bane: a die taken off attack rolls and saving throws', () => {
  it('is -1d4 on the attack roll, never a number, and on saves', () => {
    const data = sheet({ inventory: [{ name: 'Dagger', equipped: true }] });
    const [dagger] = deriveAttacks(data, mods(data, spell('Bane')));
    expect(dagger.toHitDice).toEqual([{ label: 'Bane', dice: '-1d4' }]);
    expect(rollDiceTerms(['save.wis', 'save.all'], mods(data, spell('Bane')), data)).toEqual([{ label: 'Bane', dice: '-1d4' }]);
    expect(fifthEditionSaveBreakdown(data, 'wisdom', mods(data, spell('Bane'))).total).toBe(fifthEditionSaveBreakdown(data, 'wisdom', mods(data)).total);
  });

  it('a die against the creature a state names counts only where the roll is said to be against it', () => {
    const data = sheet();
    const ward: Effect = { name: 'Test Ward', source: { kind: 'feature', name: 'Test Ward' }, modifiers: [{ kind: 'bonus', target: 'save.all', dice: { count: 1, sides: 6 }, when: ['vsMarked'] }] };
    expect([rollDiceTerms(['save.all'], mods(data, ward), data), rollDiceTerms(['save.all'], mods(data, ward), data, true)]).toEqual([[], [{ label: 'Test Ward', dice: '1d6' }]]);
  });

  it('stands beside Bless in a roll\'s expression', () => {
    const data = sheet();
    expect(rollDiceExpression(rollDiceTerms(['save.all'], mods(data, spell('Bless'), spell('Bane')), data))).toBe('+1d4-1d4');
    expect(rollDiceExpression([])).toBe('');
  });
});

describe('Barkskin: the Armor Class is at least 16', () => {
  it('lifts a lower Armor Class with a term of its own', () => {
    const data = sheet();
    const ac = fifthEditionArmorClassBreakdown(data, mods(data, spell('Barkskin')));
    expect(ac.total).toBe(16);
    expect(ac.terms).toContainEqual({ label: 'Barkskin (at least 16)', amount: 4, kind: 'spell' });
  });

  it('leaves a higher one as it is', () => {
    const data = sheet({ inventory: [{ name: 'Plate', equipped: true, armor: { kind: 'heavy', base: 18 } }] });
    const plain = fifthEditionArmorClassBreakdown(data, mods(data)).total;
    expect(fifthEditionArmorClassBreakdown(data, mods(data, spell('Barkskin'))).total).toBe(Math.max(16, plain));
    const shielded = sheet({ inventory: [{ name: 'Shield', equipped: true, armor: { kind: 'shield', base: 2 } }] });
    // 12 + 2 = 14, lifted to 16: the floor counts after the shield and every bonus.
    expect(fifthEditionArmorClassBreakdown(shielded, mods(shielded, spell('Barkskin'), spell('Shield of Faith'))).total).toBe(16);
  });
});

describe('Haste and Slow: the speed scaled', () => {
  it('Haste doubles the speed, +2 AC, advantage on Dexterity saves', () => {
    const data = sheet();
    const m = mods(data, spell('Haste'));
    expect(fifthEditionSpeedBreakdown(data, undefined, m)!.total).toBe(60);
    expect(fifthEditionSpeedBreakdown(data, undefined, m)!.terms).toContainEqual({ label: 'Haste (×2)', amount: 30 });
    expect(fifthEditionArmorClassBreakdown(data, m).total).toBe(14);
    expect(sheetRollReasons(data, { kind: 'save', ability: 'dex' }, m)).toEqual([{ label: 'Haste', effect: 'adv' }]);
  });

  it('doubles the speed after a bonus (Longstrider)', () => {
    const data = sheet();
    expect(fifthEditionSpeedBreakdown(data, undefined, mods(data, spell('Longstrider'), spell('Haste')))!.total).toBe(80);
  });

  it('Haste ends in its lethargy: an end hook that stops the speed for the creature\'s next turn', () => {
    const lethargy = spell('Haste').onEnd!;
    expect(lethargy).toMatchObject({ name: 'Haste (lethargy)', duration: { rounds: 2 }, modifiers: [{ kind: 'speedScale', factor: 0 }] });
    expect(lethargy.hooks?.[0]).toMatchObject({ at: 'turnStart', of: 'target' });
    const data = sheet();
    expect(fifthEditionSpeedBreakdown(data, undefined, mods(data, lethargy))!.total).toBe(0);
  });

  it('Slow halves the speed (down to 5 feet), -2 AC and Dexterity saves, a Wisdom save each turn end', () => {
    const data = sheet({ baseSpeed: 25 });
    const m = mods(data, spell('Slow'));
    expect(fifthEditionSpeedBreakdown(data, undefined, m)!.total).toBe(10);
    expect(fifthEditionArmorClassBreakdown(data, m).total).toBe(10);
    expect(fifthEditionSaveBreakdown(data, 'dexterity', m).total).toBe(fifthEditionSaveBreakdown(data, 'dexterity', mods(data)).total - 2);
    expect(spell('Slow').hooks).toContainEqual({ at: 'turnEnd', of: 'target', action: { save: { ability: 'wis', dc: 'sourceSpellDC' }, onSuccess: 'end' } });
  });

  it('Haste and Slow together cancel out', () => {
    const data = sheet();
    expect(fifthEditionSpeedBreakdown(data, undefined, mods(data, spell('Haste'), spell('Slow')))!.total).toBe(30);
  });
});

describe('the new SRD spells pass the effect schema, end hook and upcast included', () => {
  it.each(['Bane', 'Barkskin', 'Haste', 'Slow', 'Spiritual Weapon', "Hunter's Mark", 'Branding Smite', 'False Life', 'Aid'])('%s', (name) => {
    expect(effectSchema.parse(spell(name))).toEqual(spell(name));
  });

  it('refuses an end hook with an end hook of its own', () => {
    const haste = spell('Haste');
    expect(effectSchema.safeParse({ ...haste, onEnd: { ...haste.onEnd, onEnd: haste.onEnd } }).success).toBe(false);
  });

  it('refuses a speed factor it does not know', () => {
    expect(effectSchema.safeParse({ name: 'X', source: { kind: 'spell', name: 'X' }, modifiers: [{ kind: 'speedScale', factor: 3 }] }).success).toBe(false);
  });
});

describe('upcasting (upcast.ts castSpellEffect)', () => {
  it('counts the steps above the spell\'s own level, by `every`', () => {
    expect(upcastSteps({ base: 2, every: 2 }, 2)).toBe(0);
    expect(upcastSteps({ base: 2, every: 2 }, 3)).toBe(0);
    expect(upcastSteps({ base: 2, every: 2 }, 4)).toBe(1);
    expect(upcastSteps({ base: 2, every: 2 }, 9)).toBe(3);
    expect(upcastSteps({ base: 1 }, 5)).toBe(4);
    expect(upcastSteps(undefined, 5)).toBe(0);
  });

  it('Spiritual Weapon: +1d8 for every two slot levels above 2nd', () => {
    const die = (slot: number) => (castSpellEffect(spell('Spiritual Weapon'), slot).modifiers[0] as Extract<Effect['modifiers'][number], { kind: 'attack' }>).attack.die.count;
    expect([2, 3, 4, 5, 6, 8].map(die)).toEqual([1, 1, 2, 2, 3, 4]);
  });

  it('Branding Smite: +1d6 per slot level above 2nd', () => {
    const rider = castSpellEffect(spell('Branding Smite'), 4).modifiers[0];
    expect(rider).toMatchObject({ kind: 'rider', rider: { dice: { count: 4, sides: 6 } } });
  });

  it("Hunter's Mark: 8 hours at 3rd and 4th, 24 hours from 5th; the dice stay", () => {
    expect(castSpellEffect(spell("Hunter's Mark"), 1).duration).toEqual({ rounds: 600 });
    expect(castSpellEffect(spell("Hunter's Mark"), 3).duration).toEqual({ rounds: 4800 });
    expect(castSpellEffect(spell("Hunter's Mark"), 4).duration).toEqual({ rounds: 4800 });
    expect(castSpellEffect(spell("Hunter's Mark"), 5).duration).toEqual({ rounds: 14400 });
    expect(castSpellEffect(spell("Hunter's Mark"), 5).modifiers).toEqual(spell("Hunter's Mark").modifiers);
  });

  it('False Life and Aid: +5 per slot level above their own', () => {
    expect(castSpellEffect(spell('False Life'), 3).modifiers[0]).toEqual({ kind: 'tempHp', amount: 14, dice: { count: 1, sides: 4 } });
    expect(castSpellEffect(spell('Aid'), 4).modifiers[0]).toEqual({ kind: 'bonus', target: 'hpMax', amount: 15 });
  });

  it('keeps the slot as the instance\'s spell level, never below the spell\'s own; a copy', () => {
    const base = spell('Aid');
    expect(castSpellEffect(base, 5).spellLevel).toBe(5);
    expect(castSpellEffect(base, 1).spellLevel).toBe(2);
    expect(castSpellEffect(base).spellLevel).toBeUndefined();
    castSpellEffect(base, 9).modifiers.length = 0;
    expect(base.modifiers).toHaveLength(1);
  });
});

describe('Dispel Magic (dispel.ts dispelNeed)', () => {
  const at = (level?: number): Effect => ({ name: 'Haste', source: { kind: 'spell', name: 'Haste' }, modifiers: [], ...(level !== undefined && { spellLevel: level }) });

  it('ends a spell of 3rd level or lower outright with a 3rd-level slot', () => {
    expect(dispelNeed(at(1), 3)).toEqual({ ends: true });
    expect(dispelNeed(at(3), 3)).toEqual({ ends: true });
  });

  it('needs a check, DC 10 + the spell\'s level, above the slot', () => {
    expect(dispelNeed(at(4), 3)).toEqual({ check: { dc: 14 } });
    expect(dispelNeed(at(9), 5)).toEqual({ check: { dc: 19 } });
  });

  it('ends one up to the slot\'s level outright when cast higher', () => {
    expect(dispelNeed(at(5), 5)).toEqual({ ends: true });
  });

  it('takes the level given where the effect has none, and refuses without one', () => {
    expect(dispelNeed(at(), 3, 6)).toEqual({ check: { dc: 16 } });
    expect(dispelNeed(at(), 3)).toHaveProperty('refused');
  });

  it('refuses a feature\'s effect and a slot below 3rd', () => {
    expect(dispelNeed({ source: { kind: 'feature', name: 'Rage' } }, 3, 1)).toHaveProperty('refused');
    expect(dispelNeed(at(2), 2)).toHaveProperty('refused');
  });
});

describe('the instance\'s spell mappings before the SRD table (srdSpells.ts spellEffectFor)', () => {
  const ward: Effect = { name: 'Warding Glow', source: { kind: 'spell', name: 'Warding Glow' }, modifiers: [{ kind: 'acFloor', value: 15 }], upcast: { base: 2, rounds: [{ from: 4, rounds: 100 }] } };
  const rows = [{ kind: 'spell', owner: '*', name: 'warding glow', mapping: { effects: [ward] } }];

  it('finds a book spell on the instance, upcast with the slot', () => {
    expect(spellEffectFor('Warding Glow', rows, 4)).toMatchObject({ name: 'Warding Glow', spellLevel: 4, duration: { rounds: 100 } });
    expect(spellEffectFor('Warding Glow')).toBeUndefined();
  });

  it('lets the instance replace an SRD spell, and falls back to the table otherwise', () => {
    const own = [{ kind: 'spell', owner: '*', name: 'bless', mapping: { effects: [{ ...ward, name: 'Bless (house)' }] } }];
    expect(spellEffectFor('Bless', own)?.name).toBe('Bless (house)');
    expect(spellEffectFor('Barkskin', own)?.modifiers).toEqual([{ kind: 'acFloor', value: 16 }]);
    // A class feature named the same is no spell.
    expect(spellEffectFor('Bless', [{ ...own[0], kind: 'class' }])?.name).toBe('Bless');
  });

  it('writes a spell mapping keyed spell:<name>, with no owner, one effect only', () => {
    const write = FeatureMappingWriteSchema.parse({ kind: 'spell', name: 'Warding Glow', mapping: { effects: [ward] } });
    expect(write).toMatchObject({ kind: 'spell', owner: '*', name: 'warding glow' });
    expect(FeatureMappingWriteSchema.safeParse({ kind: 'spell', owner: 'wizard', name: 'x', mapping: { effects: [ward] } }).success).toBe(false);
    expect(FeatureMappingWriteSchema.safeParse({ kind: 'spell', name: 'x', mapping: { effects: [ward, ward] } }).success).toBe(false);
    expect(FeatureMappingWriteSchema.safeParse({ kind: 'spell', name: 'x', mapping: { effects: [ward], uses: { max: 1, recharge: 'long' } } }).success).toBe(false);
    expect(FeatureMappingWriteSchema.safeParse({ kind: 'spell', name: 'x', mapping: { effects: [{ ...ward, source: { kind: 'feature', name: 'x' } }] } }).success).toBe(false);
    expect(FeatureMappingWriteSchema.parse({ kind: 'spell', name: 'x', mapping: null })).toMatchObject({ owner: '*', mapping: null });
    // Every other kind still needs its owner.
    expect(FeatureMappingWriteSchema.safeParse({ kind: 'class', name: 'rage', mapping: null }).success).toBe(false);
  });
});

describe('Aura of Protection and Aura of Courage: feature auras (SRD Paladin)', () => {
  const paladin = (level: number) => ({ ...sheet(), level, classes: [{ name: 'Paladin', level }] });
  const auras = (level: number) => featureAuras(collectModifiers({ sheet: paladin(level) }), paladin(level));

  it('gives none before 6th level', () => {
    expect(auras(5)).toEqual([]);
  });

  it('gives Aura of Protection at 10 feet from 6th, Aura of Courage from 10th, both 30 feet at 18th', () => {
    expect(auras(6)).toEqual([{ effect: 'protection', key: 'protection', feet: 10, name: 'Aura of Protection' }]);
    expect(auras(10)).toEqual([{ effect: 'protection', key: 'protection', feet: 10, name: 'Aura of Protection' }, { effect: 'courage', key: 'courage', feet: 10, name: 'Aura of Courage' }]);
    expect(auras(18).map((a) => a.feet)).toEqual([30, 30]);
  });

  it('adds nothing to the paladin\'s own numbers: the zone row does', () => {
    const data = paladin(6);
    expect(fifthEditionSaveBreakdown(data, 'wisdom', collectModifiers({ sheet: data })).total).toBe(fifthEditionSaveBreakdown(sheet({ level: 6 }), 'wisdom', collectModifiers({ sheet: sheet({ level: 6 }) })).total);
  });
});
