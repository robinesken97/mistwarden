// Added for Mistwarden on 2026-12-12.
/**
 * Every key of the SRD mapping table names an SRD 5.1 feature, trait or item
 * with its owner, recorded with its source in SRD_FEATURE_MAPPINGS: the
 * repository is public, and a book's mappings belong to an instance only.
 */
import { SRD_FEATURES } from '../utils/rules/effects/srdFeatures';
import { SRD_FEATURE_MAPPINGS } from './helpers/openContentNames';

describe('the SRD mapping table', () => {
  it('holds only keys whose SRD source is recorded', () => {
    expect(Object.keys(SRD_FEATURES).filter((key) => !SRD_FEATURE_MAPPINGS.has(key))).toEqual([]);
  });

  it('has every recorded name in use, each with a source', () => {
    expect([...SRD_FEATURE_MAPPINGS.keys()].filter((key) => !(key in SRD_FEATURES))).toEqual([]);
    expect([...SRD_FEATURE_MAPPINGS.values()].filter((source) => !source.trim())).toEqual([]);
  });
});
