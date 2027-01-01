// Added for Mistwarden on 2027-01-01.
/** The builder's draft on this device: kept, read, dropped, and settled on a library that changed. */
import { beforeEach, describe, expect, it } from 'vitest';
import { emptyBuilderState, type BuilderState } from '@/utils/characterBuilder';
import { draftKey, dropDraft, keepDraft, readDraft, settleDraft, stillGone } from '@/utils/builderDraft';

const KEY = draftKey('u1', 'c1');
const state = (over: Partial<BuilderState> = {}): BuilderState => ({ ...emptyBuilderState(), name: 'Aldra', ...over });

beforeEach(() => localStorage.clear());

describe('a draft on this device', () => {
  it('comes back as it was kept, for its user and campaign only, until it is dropped', () => {
    const draft = { state: state(), step: 3, rolls: [12, 9], skipped: ['gear'] };
    expect(keepDraft(KEY, draft)).toBe(true);
    expect(readDraft(KEY)).toEqual(draft);
    expect(readDraft(draftKey('u2', 'c1'))).toBeNull();
    expect(readDraft(draftKey('u1', null))).toBeNull();
    dropDraft(KEY);
    expect(readDraft(KEY)).toBeNull();
  });

  it('is none where the text is broken or of another version, and gains fields written since', () => {
    for (const text of ['{', 'null', '{"v":0,"state":{}}', '{"v":1}']) {
      localStorage.setItem(KEY, text);
      expect(readDraft(KEY)).toBeNull();
    }
    localStorage.setItem(KEY, '{"v":1,"state":{"name":"Aldra"}}');
    expect(readDraft(KEY)).toEqual({ state: state(), step: 0, rolls: [], skipped: [] });
  });
});

describe('a draft on a library that changed', () => {
  const library = {
    species: [{ id: 's2', name: 'Elf', data: { subspecies: [{ name: 'High Elf' }] } }],
    backgrounds: [{ id: 'b1', name: 'Acolyte' }],
    classes: [{ id: 'k1', name: 'Cleric' }],
    subclasses: [{ id: 'd1', className: 'Cleric', name: 'Life Domain' }],
  } as unknown as Parameters<typeof settleDraft>[1];
  const full = () => state({
    species: { id: 's1', name: 'Elf', subspecies: 'High Elf' },
    background: { id: 'b1', name: 'Acolyte' },
    cls: { id: 'k1', name: 'Cleric', level: 2, hitDie: 8, subclass: 'Life Domain' },
    classSkills: ['History'],
  });

  it('finds a row written anew by its name and keeps the rest', () => {
    const settled = settleDraft(full(), library);
    expect(settled.gone).toEqual([]);
    expect(settled.state).toEqual({ ...full(), species: { id: 's2', name: 'Elf', subspecies: 'High Elf' } });
  });

  it('takes back what is gone with what hangs on it, and keeps the entries of one\'s own', () => {
    const settled = settleDraft(full(), { ...library, classes: [], backgrounds: [] });
    expect(settled.state).toMatchObject({ name: 'Aldra', cls: null, background: null, classSkills: [] });
    expect(settled.gone).toEqual([{ what: 'background', name: 'Acolyte' }, { what: 'class', name: 'Cleric' }]);
    expect(stillGone(settled.gone, { ...settled.state, background: { name: 'Sailor' } })).toEqual([{ what: 'class', name: 'Cleric' }]);

    const own = state({ species: { name: 'Mothfolk' }, cls: { name: 'Lamplighter', level: 1, hitDie: 8 } });
    expect(settleDraft(own, library)).toEqual({ state: own, gone: [] });
  });

  it('keeps the class where only its subclass is gone', () => {
    const settled = settleDraft(full(), { ...library, subclasses: [] });
    expect(settled.state.cls).toMatchObject({ name: 'Cleric', level: 2 });
    expect(settled.state.cls?.subclass).toBeUndefined();
    expect(settled.state.classSkills).toEqual(['History']);
    expect(settled.gone).toEqual([{ what: 'subclass', name: 'Life Domain' }]);
  });
});
