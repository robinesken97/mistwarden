// Added for Mistwarden on 2026-12-25.
/** A saved sheet's rows find what they were by what they say, not by their place: a row deleted before them moves it. */
import type { FeatureMapping } from '../../utils/rules/effects/srdFeatures';

const mapped = [{ name: 'Mapped', source: { kind: 'item', name: 'Mapped' }, modifiers: [] }];
jest.mock('../featureMappings', () => ({ mappingRows: jest.fn(async () => [] as FeatureMapping[]) }));
jest.mock('../../utils/rules/effects/resync', () => ({ withItemEffects: (row: object) => ({ ...row, effects: mapped }) }));
import { withEffectsOnSave } from '../itemEffects';

const effect = (name: string) => [{ name, source: { kind: 'item', name }, modifiers: [] }];
const sheet = (...inventory: object[]) => ({ inventory });
const saved = async (before: object[], after: object[]) => (await withEffectsOnSave(sheet(...before), sheet(...after))).inventory;

const TORCH = { name: 'Torch', quantity: 1, effects: [] };
const synced = (name: string, at: string, over: object = {}) => ({ name, quantity: 1, libraryItemId: `lib-${name}`, librarySyncedAt: at, ...over });

describe('withEffectsOnSave', () => {
  it('leaves the effects of a row off, when a row before it is deleted', async () => {
    const [cloak, ring] = [synced('Cloak', 'monday', { effects: effect('Cloak') }), synced('Ring', 'tuesday', { effects: [] })];
    expect(await saved([TORCH, cloak, ring], [cloak, ring])).toEqual([cloak, ring]);
    // Changed in the same save.
    expect(await saved([TORCH, ring], [{ ...ring, quantity: 3 }])).toEqual([{ ...ring, quantity: 3 }]);
    expect(await saved([TORCH, ring], [{ ...ring, name: 'My ring' }])).toEqual([{ ...ring, name: 'My ring' }]);
  });

  it('gives a row brought up to its library item the mapping, wherever it stands and whatever its twin has', async () => {
    const ring = synced('Ring', 'monday', { effects: [] });
    const now = { ...ring, librarySyncedAt: 'friday' };
    expect(await saved([TORCH, ring], [now])).toEqual([{ ...now, effects: mapped }]);
    expect(await saved([now, ring], [now, now])).toEqual([now, { ...now, effects: mapped }]);
  });

  it('keeps the effects of the row it was, for a page that does not send them', async () => {
    const [first, second] = [{ name: 'Ring', notes: 'red', effects: effect('Fire') }, { name: 'Ring', notes: 'blue', effects: effect('Frost') }];
    const bare = ({ effects: _gone, ...row }: typeof first) => row;
    expect(await saved([first, second], [bare(second)])).toEqual([second]);
    expect(await saved([first, second], [bare(second), bare(first)])).toEqual([second, first]);
    // In their places, one changed.
    expect(await saved([first, second], [{ ...bare(first), notes: 'worn' }, bare(second)])).toEqual([{ ...first, notes: 'worn' }, second]);
    // Two that say the same: their places tell them apart, and once one is gone nothing does. The one left has no effects, not a guess.
    const twin = { ...first, effects: effect('Frost') };
    expect(await saved([first, twin], [bare(first), bare(twin)])).toEqual([first, twin]);
    expect(await saved([first, twin], [bare(twin)])).toEqual([bare(twin)]);
    // One gone and the other changed: nobody can say which it was.
    expect(await saved([first, second], [{ name: 'Ring', notes: 'worn' }])).toEqual([{ name: 'Ring', notes: 'worn' }]);
  });

  it('matches equal rows in order when their number is the same, wherever they have moved', async () => {
    const [first, second] = [{ name: 'Ring', effects: effect('Fire') }, { name: 'Ring', effects: effect('Frost') }];
    const bare = () => ({ name: 'Ring' });
    // Something added before them.
    expect(await saved([first, second], [TORCH, bare(), bare()])).toEqual([TORCH, first, second]);
    // Something removed before them.
    expect(await saved([TORCH, first, second], [bare(), bare()])).toEqual([first, second]);
    // One more than there was: nobody can say which is new.
    expect(await saved([first, second], [TORCH, bare(), bare(), bare()])).toEqual([TORCH, bare(), bare(), bare()]);
  });
});
