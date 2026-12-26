import { describe, it, expect } from 'vitest';
import type { AssetUse } from '@/types';
import { assetUseRow } from '../assetUse';
import { apiAssetInUse } from '../errors';

const use = (over: Partial<AssetUse>): AssetUse => ({
  kind: 'map', name: 'Goblin Cave', campaignId: 'c1', campaignName: 'The Hollow Crown', count: 1, ...over,
});

describe('assetUseRow', () => {
  it.each([
    [use({}), 'Goblin Cave', ['Map', 'The Hollow Crown'], null],
    [use({ kind: 'token', name: 'Ambush Road', count: 3 }), 'Ambush Road', ['Tokens on this map', 'The Hollow Crown'], 3],
    [use({ kind: 'character', name: 'Hannah', campaignId: null, campaignName: null }), 'Hannah', ['Character'], null],
    [use({ kind: 'campaignSetting', name: 'The Hollow Crown' }), 'The Hollow Crown', ['Ambient sound of the campaign'], null],
    [use({ kind: 'vibePeriod', name: 'Dawn' }), 'Dawn', ['Sound of this time of day', 'The Hollow Crown'], null],
  ])('describes %j', (entry, title, parts, count) => {
    expect(assetUseRow(entry)).toEqual({ title, parts, count });
  });

  it('counts what the viewer may not see without naming it', () => {
    const hidden = { name: null, campaignId: null, campaignName: null };
    expect(assetUseRow(use({ ...hidden, count: 1 })).title).toBe('1 map you cannot see');
    expect(assetUseRow(use({ ...hidden, kind: 'tokenTemplate', count: 4 })).title).toBe('4 token templates you cannot see');
    expect(assetUseRow(use({ ...hidden, kind: 'vibePeriod', count: 2 })).title).toBe('2 time-of-day sounds you cannot see');
    expect(assetUseRow(use({ ...hidden, kind: 'document', count: 3 })).title).toBe('3 documents you cannot see');
  });
});

describe('apiAssetInUse', () => {
  const refusal = (data: object, status = 409) => ({ response: { status, data } });

  it('reads the list of uses from the refusal', () => {
    const parsed = apiAssetInUse(refusal({
      code: 'ASSET_IN_USE',
      usage: [
        { kind: 'map', name: 'Cave', campaignId: 'c1', campaignName: 'Mine', count: 1 },
        { kind: 'bogus', name: 'x' },
        'not an entry',
        { kind: 'token', name: null, campaignId: null, campaignName: null, count: 2 },
        { kind: 'vibePeriod', name: 'Dawn', campaignId: 'c1', campaignName: 'Mine', count: 1 },
        { kind: 'document', name: 'Handout', campaignId: 'c1', campaignName: 'Mine', count: 1 },
      ],
      omitted: 5,
    }));
    expect(parsed).toEqual({
      usage: [
        { kind: 'map', name: 'Cave', campaignId: 'c1', campaignName: 'Mine', count: 1 },
        { kind: 'token', name: null, campaignId: null, campaignName: null, count: 2 },
        { kind: 'vibePeriod', name: 'Dawn', campaignId: 'c1', campaignName: 'Mine', count: 1 },
        { kind: 'document', name: 'Handout', campaignId: 'c1', campaignName: 'Mine', count: 1 },
      ],
      omitted: 5,
    });
  });

  it('is undefined for every other failure', () => {
    expect(apiAssetInUse(refusal({ code: 'SOMETHING_ELSE' }))).toBeUndefined();
    expect(apiAssetInUse(refusal({ message: 'Forbidden' }, 403))).toBeUndefined();
    expect(apiAssetInUse(new Error('network'))).toBeUndefined();
  });
});
