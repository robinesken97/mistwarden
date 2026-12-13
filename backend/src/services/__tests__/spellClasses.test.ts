// Added for Mistwarden on 2026-12-13.
/** A spell's class lists as the SRD seed reads them from Open5e (spellSeed.ts). */
import { spellClassesFromOpen5e, transformSpell } from '../spellSeed';
import { CreateSpellSchema } from '../../validators/spells';

describe('spellClassesFromOpen5e', () => {
  it('keeps the SRD classes, in alphabetical order, and leaves out what is no class', () => {
    expect(spellClassesFromOpen5e('Wizard, Ritual Caster, Cleric, bard')).toEqual(['Bard', 'Cleric', 'Wizard']);
    expect(spellClassesFromOpen5e('Ritual Caster')).toEqual([]);
    expect(spellClassesFromOpen5e(undefined)).toEqual([]);
    expect(spellClassesFromOpen5e('')).toEqual([]);
  });
});

describe('transformSpell', () => {
  const open5e = { name: 'Heroism', desc: 'A willing creature is brave.', higher_level: '', range: 'Touch', components: 'V, S', material: '', ritual: 'no', duration: 'Up to 1 minute', concentration: 'yes', casting_time: '1 action', level_int: 1, school: 'Enchantment' };

  it('stores the class lists of a spell Open5e names them for', () => {
    expect(transformSpell({ ...open5e, dnd_class: 'Bard, Paladin' }).classes).toEqual(['Bard', 'Paladin']);
  });

  it('stores none where Open5e names none', () => {
    expect(transformSpell(open5e).classes).toEqual([]);
  });
});

describe('CreateSpellSchema classes', () => {
  const spell = (classes: unknown) => CreateSpellSchema.safeParse({ name: 'Test Spell', level: 1, classes });

  it('trims, and lists each class once whatever the case', () => {
    expect(spell([' Wizard ', 'wizard', 'Bard'])).toMatchObject({ success: true, data: { classes: ['Wizard', 'Bard'] } });
  });

  it('refuses an empty name, a long one, too many and a non-list', () => {
    expect(spell(['']).success).toBe(false);
    expect(spell(['x'.repeat(41)]).success).toBe(false);
    expect(spell(Array.from({ length: 21 }, (_v, i) => `C${i}`)).success).toBe(false);
    expect(spell('Wizard').success).toBe(false);
  });

  it('is optional', () => {
    expect(CreateSpellSchema.parse({ name: 'Test Spell', level: 1 }).classes).toBeUndefined();
  });
});
