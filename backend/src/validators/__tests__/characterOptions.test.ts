// Added for Mistwarden on 2026-12-06.
/** A background's skill choice: what the import route and the campaign archive accept. */

import { BackgroundDataSchema, CreateBackgroundSchema } from '../characterOptions';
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
