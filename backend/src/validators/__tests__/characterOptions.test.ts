// Added for Mistwarden on 2026-12-06.
/** A background's skill choice: what the import route and the campaign archive accept. */

import { BackgroundDataSchema, CreateBackgroundSchema, FeatDataSchema, SpeciesDataSchema } from '../characterOptions';
import { CHARACTER_OPTION_IMPORT_SCHEMAS } from '../campaignImport';

describe('BackgroundDataSchema skillChoices', () => {
  it('keeps a count with the skills to pick from', () => {
    const data = BackgroundDataSchema.parse({ skillChoices: { count: 2, from: ['Arcana', 'Religion', 'Survival'] } });
    expect(data.skillChoices).toEqual({ count: 2, from: ['Arcana', 'Religion', 'Survival'] });
    expect(data.skills).toEqual([]);
  });

  it('takes a count without a list as any skill', () => {
    expect(BackgroundDataSchema.parse({ skillChoices: { count: 1 } }).skillChoices).toEqual({ count: 1 });
  });

  it('refuses a count below one or above the eighteen skills, and a fraction', () => {
    for (const count of [0, 19, 1.5]) {
      expect(BackgroundDataSchema.safeParse({ skillChoices: { count } }).success).toBe(false);
    }
    expect(BackgroundDataSchema.safeParse({ skillChoices: { count: 1, from: [''] } }).success).toBe(false);
  });

  it('leaves it out of a background that has none', () => {
    expect('skillChoices' in BackgroundDataSchema.parse({ skills: ['History'] })).toBe(false);
  });
});

describe('an archive background', () => {
  const row = { name: 'Lamplighter', source: 'custom', description: '', featureTexts: {} };

  it('from before the field still imports, without one', () => {
    const parsed = CHARACTER_OPTION_IMPORT_SCHEMAS.background.parse({ ...row, data: { skills: ['Insight'], languageChoices: 1, gold: 10 } });
    expect(parsed.data).toEqual({ skills: ['Insight'], tools: [], languages: [], languageChoices: 1, equipment: [], gold: 10 });
  });

  it('with one keeps it, as the import route does', () => {
    const data = { skillChoices: { count: 2, from: ['Insight', 'Perception'] } };
    expect(CHARACTER_OPTION_IMPORT_SCHEMAS.background.parse({ ...row, data }).data.skillChoices).toEqual(data.skillChoices);
    expect(CreateBackgroundSchema.parse({ name: 'Lamplighter', data }).data.skillChoices).toEqual(data.skillChoices);
  });
});

describe('FeatDataSchema uses', () => {
  it('keeps a count and its recharge, and an older feat without them parses as before', () => {
    expect(FeatDataSchema.parse({ uses: { max: 3, recharge: 'long' } }).uses).toEqual({ max: 3, recharge: 'long' });
    expect(CHARACTER_OPTION_IMPORT_SCHEMAS.feat.parse({ name: 'Sturdy', data: { prerequisite: 'Constitution 13' } }).data).toEqual({ prerequisite: 'Constitution 13' });
  });

  it('refuses no uses, too many, and an unknown recharge', () => {
    for (const uses of [{ max: 0, recharge: 'long' }, { max: 100, recharge: 'long' }, { max: 1, recharge: 'weekly' }]) {
      expect(FeatDataSchema.safeParse({ uses }).success).toBe(false);
    }
  });
});

describe('FeatDataSchema abilityBonus', () => {
  it('keeps the abilities it may raise, through the archive too', () => {
    const abilityBonus = { value: 1, from: ['dexterity', 'charisma'] };
    expect(FeatDataSchema.parse({ abilityBonus })).toEqual({ abilityBonus });
    expect(CHARACTER_OPTION_IMPORT_SCHEMAS.feat.parse({ name: 'Whistler', data: { abilityBonus } }).data).toEqual({ abilityBonus });
  });

  it('refuses no ability, an unknown one, and no value', () => {
    for (const abilityBonus of [{ value: 1, from: [] }, { value: 1, from: ['luck'] }, { value: 0, from: ['wisdom'] }]) {
      expect(FeatDataSchema.safeParse({ abilityBonus }).success).toBe(false);
    }
  });
});

describe('SpeciesDataSchema feats', () => {
  it('keeps a subspecies\' feats and that it replaces the ability bonuses', () => {
    const data = SpeciesDataSchema.parse({ subspecies: [{ name: 'Odd Folk', featChoices: 1, replacesAbilityBonuses: true }] });
    expect(data.subspecies[0]).toMatchObject({ featChoices: 1, replacesAbilityBonuses: true });
    expect(SpeciesDataSchema.safeParse({ featChoices: 1.5 }).success).toBe(false);
  });
});
