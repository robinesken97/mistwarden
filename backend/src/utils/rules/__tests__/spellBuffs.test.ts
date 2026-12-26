// Added for Mistwarden on 2026-12-13.
/**
 * The SRD spells that change a creature's numbers (effects/srdSpells.ts), each
 * shown by its term in the breakdown it lands in; the `hpMax` target read
 * through (effects/evaluate.ts hpMaxBonus, hitPoints.ts hitPointsWithMaxBonus);
 * and the strongest sense among effects (strongestSense).
 */
import { collectModifiers, deriveAttacks, hpMaxBonus, hpMaxTerms, sheetRollReasons, strongestSense, type Effect } from '../effects';
import { srdSpellEffect } from '../effects/srdSpells';
import { applyHitPointChange, effectiveMaxHitPoints, hitPointsWithMaxBonus } from '../hitPoints';
import { fifthEditionArmorClassBreakdown, fifthEditionSaveBreakdown, fifthEditionSpeedBreakdown } from '../fifthEdition';

const spell = (name: string): Effect => {
  const effect = srdSpellEffect(name);
  if (!effect) throw new Error(`no row for ${name}`);
  return effect;
};
const scores = { strength: { score: 10 }, dexterity: { score: 14 }, constitution: { score: 12 }, intelligence: { score: 10 }, wisdom: { score: 10 }, charisma: { score: 10 } };
/** Level 1, Dexterity 14 (+2), no armor, speed 30, 12 hit points. */
const sheet = (extra: Record<string, unknown> = {}) => ({ level: 1, proficiencyBonus: 2, stats: scores, baseSpeed: 30, hp: { current: 12, maximum: 12, temporary: 0 }, ...extra });
const mods = (data: unknown, ...names: string[]) => collectModifiers({ sheet: data, applied: names.map(spell) });

describe('Aid: the hpMax target', () => {
  it('adds 5 to the maximum as a term labelled by the spell', () => {
    const data = sheet();
    expect(hpMaxTerms(data, mods(data, 'Aid'))).toEqual([expect.objectContaining({ label: 'Aid', amount: 5 })]);
    expect(hpMaxBonus(data, mods(data, 'Aid'))).toBe(5);
    expect(hpMaxBonus(data, mods(data))).toBe(0);
  });

  it('shows stored + 5, heals up to it, and never changes the stored maximum', () => {
    const stored = { current: 10, max: 12, temp: 0 };
    const bonus = hpMaxBonus(sheet(), mods(sheet(), 'Aid'));
    expect(effectiveMaxHitPoints(stored.max, bonus)).toBe(17);
    const shown = hitPointsWithMaxBonus(stored, bonus);
    expect(shown).toEqual({ current: 10, max: 17, temp: 0 });
    // Healing stops at the shown maximum, not the stored one.
    expect(applyHitPointChange(shown, 20).current).toBe(17);
    expect(stored.max).toBe(12);
  });

  it('caps current hit points at the stored maximum again once the effect ends', () => {
    expect(hitPointsWithMaxBonus({ current: 17, max: 12, temp: 3 }, 0)).toEqual({ current: 12, max: 12, temp: 3 });
    // Below the maximum, nothing changes.
    expect(hitPointsWithMaxBonus({ current: 8, max: 12, temp: 0 }, 0)).toEqual({ current: 8, max: 12, temp: 0 });
  });

  it('never reads a maximum below 0', () => {
    expect(effectiveMaxHitPoints(3, -10)).toBe(0);
    expect(effectiveMaxHitPoints(12, Number.NaN)).toBe(12);
  });
});

describe('SRD buff spells in the breakdowns', () => {
  it('Bless: 1d4 on attack rolls (a die, never a number in the bonus), and on saving throws', () => {
    const data = sheet({ inventory: [{ name: 'Dagger', equipped: true }] });
    const [dagger] = deriveAttacks(data, mods(data, 'Bless'));
    expect(dagger.toHitDice).toEqual([{ label: 'Bless', dice: '1d4' }]);
    expect(spell('Bless').modifiers).toContainEqual({ kind: 'bonus', target: 'save.all', dice: { count: 1, sides: 4 } });
    // A die is not a term: the save's number stays.
    expect(fifthEditionSaveBreakdown(data, 'wisdom', mods(data, 'Bless')).total).toBe(fifthEditionSaveBreakdown(data, 'wisdom', mods(data)).total);
  });

  it('Shield of Faith: +2 AC', () => {
    const data = sheet();
    const b = fifthEditionArmorClassBreakdown(data, mods(data, 'Shield of Faith'));
    expect(b.terms).toContainEqual(expect.objectContaining({ label: 'Shield of Faith', amount: 2 }));
    expect(b.total).toBe(14);
  });

  it('Mage Armor: a base of 13 + Dexterity without body armor, none in armor', () => {
    const data = sheet();
    const b = fifthEditionArmorClassBreakdown(data, mods(data, 'Mage Armor'));
    expect(b.terms).toEqual([expect.objectContaining({ label: 'Mage Armor', amount: 13 }), expect.objectContaining({ label: 'Dexterity', amount: 2 })]);
    expect(b.total).toBe(15);
    const armored = sheet({ inventory: [{ name: 'Chain Mail', equipped: true, armor: { kind: 'heavy', base: 16 } }] });
    expect(fifthEditionArmorClassBreakdown(armored, mods(armored, 'Mage Armor')).terms.map((t) => t.label)).not.toContain('Mage Armor');
  });

  it('Longstrider: +10 feet of walking speed', () => {
    const data = sheet();
    const b = fifthEditionSpeedBreakdown(data, undefined, mods(data, 'Longstrider'))!;
    expect(b.terms).toContainEqual(expect.objectContaining({ label: 'Longstrider', amount: 10 }));
    expect(b.total).toBe(40);
  });

  it('Haste: +2 AC and advantage on Dexterity saving throws, not on others', () => {
    const data = sheet();
    const m = mods(data, 'Haste');
    expect(fifthEditionArmorClassBreakdown(data, m).terms).toContainEqual(expect.objectContaining({ label: 'Haste', amount: 2 }));
    expect(sheetRollReasons(data, { kind: 'save', ability: 'dex' }, m)).toEqual([{ label: 'Haste', effect: 'adv' }]);
    expect(sheetRollReasons(data, { kind: 'save', ability: 'wis' }, m)).toEqual([]);
  });

  it('stack as their terms: Shield of Faith on Mage Armor', () => {
    const data = sheet();
    expect(fifthEditionArmorClassBreakdown(data, mods(data, 'Mage Armor', 'Shield of Faith')).total).toBe(17);
  });

  it('concentration and duration as the SRD gives them', () => {
    expect(spell('Bless')).toMatchObject({ concentration: true, duration: { rounds: 10 } });
    expect(spell('Shield of Faith')).toMatchObject({ concentration: true, duration: { rounds: 100 } });
    expect(spell('Haste')).toMatchObject({ concentration: true, duration: { rounds: 10 } });
    expect(spell('Mage Armor')).toMatchObject({ duration: { rounds: 4800 } });
    expect(spell('Mage Armor').concentration).toBeUndefined();
    expect(spell('Longstrider')).toMatchObject({ duration: { rounds: 600 } });
    expect(spell('Aid')).toMatchObject({ duration: { rounds: 4800 } });
  });
});

describe('strongestSense', () => {
  it('Darkvision: 60 feet', () => {
    expect(strongestSense([spell('Darkvision')], 'darkvision')).toBe(60);
  });

  it('the farthest counts, they never add up, and a switched-off effect counts for nothing', () => {
    const far: Effect = { name: 'Goggles', source: { kind: 'item', name: 'Goggles' }, modifiers: [{ kind: 'sense', sense: 'darkvision', feet: 120 }] };
    expect(strongestSense([spell('Darkvision'), far], 'darkvision')).toBe(120);
    expect(strongestSense([{ ...far, off: true }], 'darkvision')).toBe(0);
    expect(strongestSense([spell('Darkvision')], 'blindsight')).toBe(0);
    expect(strongestSense(undefined, 'darkvision')).toBe(0);
  });
});
