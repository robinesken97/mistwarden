// Added for Mistwarden on 2026-12-14.
/**
 * Spell riders on weapon attacks (effects/attacks.ts AttackRider, attackDamage),
 * the SRD 5.1 riders (Hunter's Mark, Divine Favor, Branding Smite), and typed
 * damage by hand with the weapon a hit is made with (effects/res.ts itemHit).
 */
import {
  attackDamage,
  collectModifiers,
  defendedNpcHit,
  deriveAttacks,
  itemHit,
  RIDER_OFF_NO_TARGET,
  RIDER_OFF_NOT_MARKED,
  type AttackTarget,
  type Effect,
} from '../effects';
import { srdSpellEffect } from '../effects/srdSpells';
import { readDamageRider } from '../fifthEdition';
import { effectSchema } from '../../../validators/effects';

const stats = { strength: { score: 16 }, dexterity: { score: 18 }, constitution: { score: 10 }, intelligence: { score: 10 }, wisdom: { score: 14 }, charisma: { score: 10 } };
/** Level 5 (+3 proficiency), Dexterity 18 (+4): a Longbow is 1d8+4 piercing. */
const ranger = { level: 5, proficiencyBonus: 3, stats, inventory: [{ name: 'Longbow', equipped: true }] };
const marked = (markTargetId?: string): Effect => ({ ...srdSpellEffect("Hunter's Mark")!, ...(markTargetId && { markTargetId }) });
const longbow = (applied: Effect[], target?: AttackTarget) => deriveAttacks(ranger, collectModifiers({ sheet: ranger, applied }), undefined, { target })[0];

describe('the SRD riders', () => {
  it.each([["Hunter's Mark", { dice: { count: 1, sides: 6 }, onlyMarked: true }], ['Divine Favor', { dice: { count: 1, sides: 4 }, type: 'radiant' }], ['Branding Smite', { dice: { count: 2, sides: 6 }, type: 'radiant', oneHit: true }]])(
    '%s is a concentration spell with its rider, and passes the effect schema',
    (name, rider) => {
      const effect = srdSpellEffect(name as string)!;
      expect(effect).toMatchObject({ source: { kind: 'spell', name }, concentration: true, modifiers: [{ kind: 'rider', rider }] });
      expect(effectSchema.safeParse(effect).success).toBe(true);
    },
  );

  it('readDamageRider keeps the type, the mark and the one hit, and refuses a type that is none', () => {
    const rider = { dice: { count: 2, sides: 6 }, type: 'radiant', onlyMarked: true, oneHit: true };
    expect(readDamageRider(rider)).toEqual(rider);
    expect(readDamageRider({ dice: { count: 1, sides: 4 }, type: 'holy' })).toBeUndefined();
  });

  it('the effect schema keeps an instance\'s mark', () => {
    const parsed = effectSchema.safeParse(marked('tok-wight'));
    expect(parsed.success && parsed.data.markTargetId).toBe('tok-wight');
  });
});

describe('a marked rider by target', () => {
  it('is on against the marked token', () => {
    const [rider] = longbow([marked('tok-wight')], { tokenId: 'tok-wight' }).riders;
    expect(rider).toMatchObject({ name: "Hunter's Mark", on: true, type: null, markTargetId: 'tok-wight' });
    expect(rider.reasonOff).toBeUndefined();
  });

  it('is on against a token of the marked character', () => {
    expect(longbow([marked('char-1')], { tokenId: 'tok-any', characterId: 'char-1' }).riders[0].on).toBe(true);
  });

  it('is off, with the reason, against another creature', () => {
    expect(longbow([marked('tok-wight')], { tokenId: 'tok-bandit' }).riders[0]).toMatchObject({ on: false, reasonOff: RIDER_OFF_NOT_MARKED });
  });

  it('is off, with the reason, with no target picked or no mark set', () => {
    expect(longbow([marked('tok-wight')]).riders[0]).toMatchObject({ on: false, reasonOff: RIDER_OFF_NO_TARGET });
    expect(longbow([marked()], { tokenId: 'tok-wight' }).riders[0]).toMatchObject({ on: false, reasonOff: RIDER_OFF_NOT_MARKED });
  });

  it('a rider with no mark (Divine Favor) is on with or without a target', () => {
    expect(longbow([srdSpellEffect('Divine Favor')!]).riders[0]).toMatchObject({ on: true, type: 'radiant' });
  });

  it('a feature\'s rider that spends a slot stays off, without a reason', () => {
    const smite: Effect = { name: 'Divine Smite', source: { kind: 'feature', name: 'Divine Smite' }, modifiers: [{ kind: 'rider', rider: { dice: { count: 2, sides: 8 }, slot: { fromLevel: 1, perLevel: 1, maxDice: 5 } } }] };
    const [rider] = longbow([smite], { tokenId: 'tok-wight' }).riders;
    expect(rider.on).toBe(false);
    expect(rider.reasonOff).toBeUndefined();
  });
});

describe('riders on the attacks an effect gives (SRD 5.1: Divine Favor and Hunter\'s Mark ride on weapon attacks)', () => {
  const applied = [srdSpellEffect('Spiritual Weapon')!, srdSpellEffect('Divine Favor')!, marked('tok-wight')];
  const rowsOf = (sheet: object) => deriveAttacks(sheet, collectModifiers({ sheet, applied }), undefined, { target: { tokenId: 'tok-wight' } });

  it('leaves them off a spell attack (Spiritual Weapon), on every weapon', () => {
    const rows = rowsOf(ranger);
    expect(rows.find((a) => a.name === 'Spiritual Weapon')).toMatchObject({ spellAttack: true, riders: [] });
    for (const weapon of rows.filter((a) => a.name !== 'Spiritual Weapon')) {
      expect(weapon.riders.map((r) => r.name)).toEqual(['Divine Favor', "Hunter's Mark"]);
      expect(weapon).not.toHaveProperty('spellAttack');
    }
  });

  it('keeps them on a feature\'s own strike (Martial Arts)', () => {
    const monk = { ...ranger, classes: [{ name: 'Monk', level: 5 }] };
    const strike = rowsOf(monk).find((a) => a.source === 'feature' && a.name === 'Unarmed Strike');
    expect(strike?.riders.map((r) => r.name)).toEqual(['Divine Favor', "Hunter's Mark"]);
  });

  it('finds a spell whose name is written with a curly apostrophe', () => {
    expect(srdSpellEffect(' Hunter\u2019s Mark ')?.name).toBe("Hunter's Mark");
  });
});

describe('attackDamage', () => {
  const attack = longbow([marked('tok-wight'), srdSpellEffect('Divine Favor')!], { tokenId: 'tok-wight' });

  it('the stored row\'s damage holds no rider', () => {
    expect(attack.damageRoll).toBe('1d8+4');
  });

  it('adds the riders that are on, each as a typed part: the mark in the weapon\'s type, Divine Favor radiant', () => {
    expect(attackDamage(attack)).toEqual({
      expression: '1d8+4+1d6+1d4',
      parts: [
        { label: 'Longbow', expression: '1d8+4', type: 'piercing' },
        { label: "Hunter's Mark", expression: '1d6', type: 'piercing' },
        { label: 'Divine Favor', expression: '1d4', type: 'radiant' },
      ],
      spent: [],
    });
  });

  it('the player\'s switch turns a rider off, and a critical hit doubles every die', () => {
    expect(attackDamage(attack, { on: { "Hunter's Mark": false }, critical: true }).expression).toBe('2d8+4+2d4');
  });

  it('a rider off by target is not added', () => {
    const other = longbow([marked('tok-wight')], { tokenId: 'tok-bandit' });
    expect(attackDamage(other).expression).toBe('1d8+4');
  });

  it('a one-hit rider (Branding Smite) is spent by the hit, and not when switched off', () => {
    const smite = longbow([srdSpellEffect('Branding Smite')!]);
    expect(attackDamage(smite)).toMatchObject({ expression: '1d8+4+2d6', spent: [{ name: 'Branding Smite', effectName: 'Branding Smite', oneHit: true }] });
    expect(attackDamage(smite, { on: { 'Branding Smite': false } }).spent).toEqual([]);
  });
});

describe('damage by hand with a weapon', () => {
  const wight = { damageResistances: "necrotic; bludgeoning, piercing, and slashing from nonmagical attacks that aren't silvered" };

  it('itemHit: the type from the damage, magic from a bonus or a rarity, silver and adamantine from the name', () => {
    expect(itemHit({ name: 'Longbow', damage: '1d8 piercing' })).toEqual({ type: 'piercing', traits: { magical: false, silvered: false, adamantine: false } });
    expect(itemHit({ name: 'Longbow', damage: '1d8 piercing', bonus: 1 }).traits.magical).toBe(true);
    expect(itemHit({ name: 'Flame Tongue', damage: '1d8 slashing', rarity: 'rare' }).traits.magical).toBe(true);
    expect(itemHit({ name: 'Silvered Shortsword', damage: '1d6 piercing' }).traits).toMatchObject({ magical: false, silvered: true });
    expect(itemHit({ name: 'Gear', damage: null }).type).toBeNull();
  });

  it('a nonmagical hit is resisted (with what the defense holds against), the radiant part in full', () => {
    const hit = defendedNpcHit(wight, [], [{ amount: 11, type: 'piercing' }, { amount: 3, type: 'radiant' }], itemHit({ name: 'Longbow', damage: '1d8 piercing' }).traits);
    expect(hit.amount).toBe(8);
    expect(hit.parts[0]).toMatchObject({ type: 'piercing', from: 11, amount: 5, level: 'resistance', nonmagical: { except: 'silvered' } });
    expect(hit.parts[1]).toMatchObject({ type: 'radiant', from: 3, amount: 3, level: null });
  });

  it.each([['magical', { name: '+1 Longbow', damage: '1d8 piercing' }], ['silvered', { name: 'Silvered Longbow', damage: '1d8 piercing' }]])(
    'a %s weapon gets through, and says so',
    (by, item) => {
      const hit = defendedNpcHit(wight, [], [{ amount: 11, type: 'piercing' }], itemHit(item).traits);
      expect(hit.amount).toBe(11);
      expect(hit.parts[0]).toMatchObject({ level: null, bypassed: { by, sources: ['Stat block'] } });
    },
  );
});
