/**
 * Atmosphere filters and spirit styles are matched against patterns, and a
 * pattern run over a megabyte of crafted text could hold the server. What
 * keeps that from happening is that an over-long value is refused on its
 * length before any pattern sees it, so that is what these check. They used
 * to time each parse against 50 ms, which a busy machine's scheduler or a
 * garbage collection could exceed on its own.
 */

import { SPIRIT_STYLE_PATTERN, VIBE_FILTER_PATTERN } from '../../utils/styleAllowlists';
import { CampaignSettingsSchema } from '../campaignImport';
import { AutomationSchema, UpdateCampaignSchema, VibePeriodSchema } from '../campaigns';

const period = (filter: string) => ({ name: 'Dusk', hue: '#336699', filter });

describe('an atmosphere period filter', () => {
  afterEach(() => jest.restoreAllMocks());

  it.each(['', 'none', 'brightness(0.9) saturate(1.1)', '  contrast(1.10)  ', 'hue-rotate(-15deg)'])(
    'accepts %j, stored as sent',
    (filter) => {
      const result = VibePeriodSchema.safeParse(period(filter));
      expect(result.success).toBe(true);
      expect(result.data?.filter).toBe(filter);
    },
  );

  it.each(['url(x)', 'brightness(1) url(x)', 'blur(5px)', 'brightness(1)saturate(1)'])('refuses %j', (filter) => {
    const result = VibePeriodSchema.safeParse(period(filter));
    expect(result.success).toBe(false);
    expect(result.error?.issues[0].message).toBe(
      'A period filter may only use brightness(), saturate(), contrast() and hue-rotate()',
    );
  });

  it('refuses a crafted 100,000-character filter without matching it against the pattern', () => {
    const test = jest.spyOn(VIBE_FILTER_PATTERN, 'test');
    const result = UpdateCampaignSchema.safeParse({ vibeSettings: { periods: [period(' '.repeat(100_000) + '!')] } });
    expect(result.success).toBe(false);
    expect(test).not.toHaveBeenCalled();
  });

  // Nothing after the length check looks at an over-long value.
  it('refuses an over-long filter on its length alone', () => {
    const result = VibePeriodSchema.safeParse(period(' '.repeat(300) + '!'));
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => issue.code)).toEqual(['too_big']);
  });

  it('refuses a 1 MB filter without matching it against the pattern', () => {
    const test = jest.spyOn(VIBE_FILTER_PATTERN, 'test');
    const result = VibePeriodSchema.safeParse(period(' '.repeat(1_000_000) + '!'));
    expect(result.success).toBe(false);
    expect(test).not.toHaveBeenCalled();
  });

  it('still matches a filter of an ordinary length against the pattern', () => {
    const test = jest.spyOn(VIBE_FILTER_PATTERN, 'test');
    expect(VibePeriodSchema.safeParse(period('brightness(0.9)')).success).toBe(true);
    expect(test).toHaveBeenCalled();
  });

  it('is checked the same way in an imported campaign, a 1 MB filter never reaching the pattern', () => {
    const test = jest.spyOn(VIBE_FILTER_PATTERN, 'test');
    const result = CampaignSettingsSchema.safeParse({
      name: 'Imported',
      vibeSettings: { periods: [period(' '.repeat(1_000_000) + '!')] },
    });
    expect(test).not.toHaveBeenCalled();
    // The importer drops atmosphere settings it cannot use.
    expect(result.success).toBe(true);
    expect(result.data?.vibeSettings).toBeUndefined();
  });
});

describe("a period's picture", () => {
  it('is kept as sent, and left out when not sent: stored periods keep their shape', () => {
    expect(VibePeriodSchema.parse({ ...period(''), name: 'Moonlit', picture: 'night' }).picture).toBe('night');
    expect(VibePeriodSchema.parse({ ...period(''), name: 'Night' })).not.toHaveProperty('picture');
  });

  it('is refused when it is neither day nor night', () => {
    const result = VibePeriodSchema.safeParse({ ...period(''), picture: 'dusk' });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0].message).toBe('A period picture must be "day" or "night"');
  });

  it('is read as none in an imported campaign when this version does not know it, keeping the period', () => {
    const result = CampaignSettingsSchema.safeParse({ name: 'Imported', vibeSettings: { periods: [{ ...period(''), picture: 'eclipse' }, { ...period(''), name: 'Night', picture: 'night' }] } });
    expect(result.success).toBe(true);
    expect(result.data?.vibeSettings?.periods.map((p) => p.picture)).toEqual([undefined, 'night']);
  });
});

describe("a period's lights decide", () => {
  it('is kept as sent, left out when not sent, and refused when not true or false', () => {
    expect(VibePeriodSchema.parse({ ...period(''), lightsDecide: true }).lightsDecide).toBe(true);
    expect(VibePeriodSchema.parse({ ...period(''), name: 'Night' })).not.toHaveProperty('lightsDecide');
    expect(VibePeriodSchema.safeParse({ ...period(''), lightsDecide: 'yes' }).success).toBe(false);
  });

  it('is read as none in an imported campaign when it is not true or false, keeping the period', () => {
    const result = CampaignSettingsSchema.safeParse({ name: 'Imported', vibeSettings: { periods: [{ ...period(''), lightsDecide: 'yes' }, { ...period(''), name: 'Dark', lightsDecide: true }] } });
    expect(result.success).toBe(true);
    expect(result.data?.vibeSettings?.periods.map((p) => p.lightsDecide)).toEqual([undefined, true]);
  });
});

describe('a spirit layer style', () => {
  afterEach(() => jest.restoreAllMocks());

  it('refuses a 1 MB style on its length alone, without matching it against the pattern', () => {
    const test = jest.spyOn(SPIRIT_STYLE_PATTERN, 'test');
    const result = UpdateCampaignSchema.safeParse({ spiritLayerStyle: 'custom:#7c3aed' + ':'.repeat(1_000_000) });
    expect(result.error?.issues.map((issue) => issue.code)).toEqual(['too_big']);
    expect(test).not.toHaveBeenCalled();
  });

  it('is not matched against the pattern in an imported campaign when it is too long', () => {
    const test = jest.spyOn(SPIRIT_STYLE_PATTERN, 'test');
    const result = CampaignSettingsSchema.safeParse({ name: 'Imported', spiritLayerStyle: 'wispy'.repeat(200_000) });
    expect(result.data?.spiritLayerStyle).toBeUndefined();
    expect(test).not.toHaveBeenCalled();
  });

  it('is still matched against the pattern in an imported campaign otherwise', () => {
    const test = jest.spyOn(SPIRIT_STYLE_PATTERN, 'test');
    expect(CampaignSettingsSchema.parse({ name: 'Imported', spiritLayerStyle: 'dream' }).spiritLayerStyle).toBe('dream');
    expect(test).toHaveBeenCalled();
  });
});

describe('the inspiration effect', () => {
  it.each(['advantage', 'reroll', 'both'])('accepts %j', (inspirationEffect) => {
    expect(UpdateCampaignSchema.parse({ inspirationEffect }).inspirationEffect).toBe(inspirationEffect);
  });

  it.each(['', 'Advantage', 'none', 1, null])('refuses %j', (inspirationEffect) => {
    expect(UpdateCampaignSchema.safeParse({ inspirationEffect }).success).toBe(false);
  });

  it('reads as absent from an archive when unknown', () => {
    expect(CampaignSettingsSchema.parse({ name: 'Imported', inspirationEffect: 'never' }).inspirationEffect).toBeUndefined();
  });
});

describe('how characters level', () => {
  it.each(['milestone', 'xp'])('accepts %j', (advancement) => {
    expect(UpdateCampaignSchema.parse({ advancement }).advancement).toBe(advancement);
  });

  it.each(['', 'XP', 'levels', 1, null])('refuses %j', (advancement) => {
    expect(UpdateCampaignSchema.safeParse({ advancement }).success).toBe(false);
  });

  it('reads as absent from an archive when unknown, so the import falls back to milestone', () => {
    expect(CampaignSettingsSchema.parse({ name: 'Imported', advancement: 'never' }).advancement).toBeUndefined();
    expect(CampaignSettingsSchema.parse({ name: 'Imported', advancement: 'xp' }).advancement).toBe('xp');
  });
});

describe('the automation settings', () => {
  it('accept the old keys, the new rules and where dice are rolled, all optional', () => {
    expect(AutomationSchema.safeParse({}).success).toBe(true);
    expect(AutomationSchema.safeParse({ attackDamage: 'auto', ammoCharges: 'manual' }).success).toBe(true);
    const all = { effectClock: 'auto', damageDefenses: 'suggest', opportunityAttacks: 'manual', reactions: 'suggest', effects: 'auto', dice: 'table' };
    expect(UpdateCampaignSchema.safeParse({ automation: all }).data?.automation).toEqual(all);
  });

  it('refuse a bad mode, bad dice and an unknown key', () => {
    for (const bad of [{ reactions: 'always' }, { effectClock: true }, { dice: 'auto' }, { dice: 'suggest' }, { flanking: 'auto' }, { dice: 'app', extra: 1 }]) {
      expect(AutomationSchema.safeParse(bad).success).toBe(false);
    }
  });
});
