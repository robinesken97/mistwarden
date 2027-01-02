// Added for Mistwarden on 2026-12-06.
/** A feature's uses on a stored sheet: kept, checked, and absent where a feature has none. */

import { featureEntrySchema, fifthEditionFeatureEntrySchema } from '../featureEntry.schema';
import { readFeatureEntries } from '../../../utils/featureEntries';
import { featureMappingSchema } from '../../featureMappings';

describe('fifthEditionFeatureEntrySchema uses', () => {
  it('keeps uses on a feature and leaves a feature without them as it was', () => {
    const uses = { max: 1, used: 1, recharge: 'short' };
    expect(fifthEditionFeatureEntrySchema.parse({ name: 'Second Wind', description: '', uses })).toEqual({ name: 'Second Wind', description: '', uses });
    expect(fifthEditionFeatureEntrySchema.parse({ name: 'Darkvision' })).toEqual({ name: 'Darkvision', description: '' });
    expect(fifthEditionFeatureEntrySchema.parse('Keen Senses')).toEqual({ name: 'Keen Senses', description: '' });
  });

  it('refuses more spent than there are, no uses, and an unknown recharge', () => {
    for (const uses of [{ max: 1, used: 2, recharge: 'short' }, { max: 0, used: 0, recharge: 'short' }, { max: 2, used: 0, recharge: 'weekly' }]) {
      expect(fifthEditionFeatureEntrySchema.safeParse({ name: 'Rage', uses }).success).toBe(false);
    }
  });

  it('is not taken by the plain entry Fantasy d20 keeps', () => {
    expect(featureEntrySchema.parse({ name: 'Rage', uses: { max: 2, used: 0, recharge: 'long' } })).toEqual({ name: 'Rage', description: '' });
  });

  it('is read back by the shared reader', () => {
    expect(readFeatureEntries([{ name: 'Ki', description: '', uses: { max: 4, used: 9, recharge: 'short' } }, { name: 'Darkvision' }]))
      .toEqual([{ name: 'Ki', description: '', uses: { max: 4, used: 4, recharge: 'short' } }, { name: 'Darkvision', description: '' }]);
  });

  it('asks for uses where the feature rolls dice ahead, on a sheet and in a mapping', () => {
    const effects = [{ name: 'Test Omen', source: { kind: 'feature', name: 'Test Omen' }, modifiers: [{ kind: 'rollAhead', count: 3, sides: 6, does: 'add' }] }];
    const uses = { max: 1, used: 0, recharge: 'long' };
    expect(fifthEditionFeatureEntrySchema.safeParse({ name: 'Test Omen', effects, uses }).success).toBe(true);
    const refused = fifthEditionFeatureEntrySchema.safeParse({ name: 'Test Omen', effects });
    expect([refused.success, JSON.stringify(refused.error?.issues)]).toEqual([false, expect.stringContaining('needs uses')]);
    expect(featureMappingSchema.safeParse({ effects, uses: { max: 1, recharge: 'long' } }).success).toBe(true);
    expect(featureMappingSchema.safeParse({ effects }).error?.issues[0].message).toContain('needs uses');
  });
});
