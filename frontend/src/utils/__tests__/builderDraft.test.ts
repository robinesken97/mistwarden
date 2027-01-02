// Added for Mistwarden on 2027-01-01.
/** The builder's draft on this device: kept, read, dropped, and settled on a library that changed. */
import { beforeEach, describe, expect, it } from 'vitest';
import { emptyBuilderState, type BuilderState } from '@/utils/characterBuilder';
import type { SpellSummary } from '@/types/spells';
import { creationId, draftKey, dropDraft, keepDraft, readDraft, settleDraft, settleSpells, stillGone, stillMoved } from '@/utils/builderDraft';

const KEY = draftKey('u1', 'c1');
const state = (over: Partial<BuilderState> = {}): BuilderState => ({ ...emptyBuilderState(), name: 'Aldra', ...over });

beforeEach(() => localStorage.clear());

describe('a draft on this device', () => {
  it('comes back as it was kept, for its user and campaign only, until it is dropped', () => {
    const draft = { state: state(), step: 3, rolls: [12, 9], skipped: ['gear'], join: false, creating: true };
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

describe('the id a character is created with', () => {
  it('is the same for the same choices of one draft, after a reload too, and another for others', () => {
    const draft = { id: 'd1', state: state({ cls: { name: 'Cleric', level: 1, hitDie: 8 } }), step: 7, rolls: [], skipped: [], join: true };
    keepDraft(KEY, draft);
    expect(creationId('d1', readDraft(KEY)!)).toBe(creationId('d1', draft));
    expect(creationId('d1', { ...draft, state: { ...draft.state, name: 'Mira' } })).not.toBe(creationId('d1', draft));
    expect(creationId('d1', { ...draft, join: false })).not.toBe(creationId('d1', draft));
    expect(creationId('d2', draft)).not.toBe(creationId('d1', draft));
  });
});

describe('the spells of a class that is from another book now', () => {
  const row = (id: string, name: string, classes: string[]) => ({ id, name, level: 1, classes }) as unknown as SpellSummary;
  const library = [row('n1', 'Bless', ['Cleric', 'Paladin']), row('n2', 'Shield', ['Wizard']), row('n3', 'Odd Light', [])];
  const spell = (name: string, librarySpellId?: string) => ({ name, level: 1, ...(librarySpellId && { librarySpellId }) });

  it('go where its list does not hold them or the library has them no more, and are named', () => {
    const settled = settleSpells([spell('Bless', 'old'), spell('Shield', 'n2'), spell('Lantern Hymn', 'gone'), spell('Odd Light', 'n3'), spell('My own')], library, 'Cleric', undefined);
    expect(settled.left).toEqual(['Shield', 'Lantern Hymn']);
    expect(settled.spells).toEqual([spell('Bless', 'n1'), spell('Odd Light', 'n3'), spell('My own')]);
  });

  it('stay where no spell of the library names the class', () => {
    expect(settleSpells([spell('Shield', 'n2')], library, 'Lamplighter', undefined).left).toEqual([]);
  });
});

describe('a draft on a library that changed', () => {
  const library = {
    species: [{ id: 's2', name: 'Elf', data: { subspecies: [{ name: 'High Elf' }] } }],
    backgrounds: [{ id: 'b1', name: 'Acolyte' }],
    classes: [{ id: 'k1', name: 'Cleric' }],
    subclasses: [{ id: 'd1', className: 'Cleric', name: 'Life Domain' }],
    feats: [{ id: 'f2', name: 'Grappler' }],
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
    expect(settleDraft(own, library)).toEqual({ state: own, gone: [], moved: [] });
  });

  it('names a feat that is gone until its slot is filled or gone itself', () => {
    const lost = { id: 'x', name: 'Whistler' };
    const held = state({
      extraFeats: [{ id: 'f1', name: 'Grappler' }, lost, { name: 'Candle Friend' }],
      improvements: { 4: { mode: 'feat', abilities: [], feat: lost }, 8: { mode: 'one', abilities: ['wisdom'], feat: null } },
    });
    const settled = settleDraft(held, library);
    expect(settled.state.extraFeats).toEqual([{ id: 'f2', name: 'Grappler' }, null, { name: 'Candle Friend' }]);
    expect(settled.state.improvements[4]).toEqual({ mode: 'feat', abilities: [], feat: null });
    expect(settled.gone.map((g) => g.name)).toEqual(['Whistler', 'Whistler']);
    const filled = { ...settled.state, extraFeats: settled.state.extraFeats.map((f) => f ?? { name: 'Own' }) };
    expect(stillGone(settled.gone, filled)).toHaveLength(1);
    expect(stillGone(settled.gone, { ...filled, improvements: { 4: { mode: 'one', abilities: [], feat: null } } })).toEqual([]);
  });

  it('keeps the class where only its subclass is gone', () => {
    const settled = settleDraft(full(), { ...library, subclasses: [] });
    expect(settled.state.cls).toMatchObject({ name: 'Cleric', level: 2 });
    expect(settled.state.cls?.subclass).toBeUndefined();
    expect(settled.state.classSkills).toEqual(['History']);
    expect(settled.gone).toEqual([{ what: 'subclass', name: 'Life Domain' }]);
  });

  it.each(['life-domain', 'LIFE DOMAIN'])('keeps a subclass and subspecies the library now spells otherwise: %s', (subclass) => {
    const held = { ...full(), species: { id: 's1', name: 'elf', subspecies: 'high-elf' }, cls: { ...full().cls!, subclass } };
    const settled = settleDraft(held, library);
    expect(settled.gone).toEqual([]);
    // Under the library's spelling, by which the steps show it.
    expect([settled.state.species?.subspecies, settled.state.cls?.subclass]).toEqual(['High Elf', 'Life Domain']);
  });

  it("keeps the version of a choice another book prints, after a re-import too", () => {
    const books = <T extends object>(row: T) => [{ ...row, id: 'shown', source: 'srd', versions: [{ ...row, id: 'other', source: 'custom:other' }] }];
    const shelf = { ...library, species: books(library.species[0]), backgrounds: books(library.backgrounds[0]), feats: books(library.feats[0]), subclasses: books(library.subclasses[0]) };
    const held = (id: string) => {
      const of = (row: { name: string }) => ({ id, name: row.name, source: 'custom:other' });
      return state({ species: of(library.species[0]), background: of(library.backgrounds[0]), extraFeats: [of(library.feats[0])], cls: { ...full().cls!, subclassSource: 'custom:other' } });
    };
    for (const id of ['other', 'before the import']) {
      const settled = settleDraft(held(id), shelf);
      expect(settled.gone).toEqual([]);
      expect([settled.state.species?.id, settled.state.background?.id, settled.state.extraFeats[0]?.id]).toEqual(['other', 'other', 'other']);
      expect(settled.state.cls).toMatchObject({ subclass: 'Life Domain', subclassSource: 'custom:other' });
    }
  });

  describe('whose book is gone while another prints the name', () => {
    const srd = <T extends object>(row: T, data: object) => [{ ...row, id: 'new', source: 'srd', data }];
    const shelf = {
      species: srd({ name: 'Elf' }, { subspecies: [{ name: 'High Elf' }], traits: [], skillChoices: 1, skillsFrom: ['Perception', 'Stealth'] }),
      backgrounds: srd({ name: 'Acolyte' }, { skillChoices: { count: 2, from: ['Insight', 'Religion'] } }),
      classes: [{ id: 'new', name: 'Cleric', source: 'srd', progression: { hitDie: 8, skillChoices: { count: 2, from: ['History', 'Medicine'] } } }],
      subclasses: srd({ name: 'Life Domain', className: 'Cleric' }, {}),
      feats: srd({ name: 'Grappler' }, { abilityBonus: { value: 1, from: ['strength'] } }),
    } as unknown as Parameters<typeof settleDraft>[1];
    const old = { id: 'old', source: 'custom:other' };
    const held = () => state({
      species: { ...old, name: 'Elf', subspecies: 'High Elf' }, speciesSkills: ['Arcana', 'Stealth', 'Perception'],
      background: { ...old, name: 'Acolyte' }, backgroundSkills: ['Arcana', 'Religion'], gold: 30,
      cls: { ...old, name: 'Cleric', level: 2, hitDie: 10, subclass: 'Life Domain', subclassSource: 'custom:other' }, classSkills: ['Arcana', 'History'], equipmentChoices: [1],
      extraFeats: [{ ...old, name: 'Grappler', ability: 'dexterity' }, { ...old, name: 'Grappler', ability: 'strength' }],
    });

    it('says so, takes the other book, and drops the picks it does not have', () => {
      const settled = settleDraft(held(), shelf);
      expect(settled.gone).toEqual([]);
      expect(settled.moved).toEqual(['Elf', 'Acolyte', 'Cleric', 'Life Domain', 'Grappler', 'Grappler'].map((name) => ({ name, source: 'srd' })));
      const now = { id: 'new', source: 'srd' };
      expect(settled.state).toEqual({
        ...held(),
        species: { ...now, name: 'Elf', subspecies: 'High Elf' }, speciesSkills: ['Stealth'],
        background: { ...now, name: 'Acolyte' }, backgroundSkills: ['', 'Religion'],
        cls: { ...now, name: 'Cleric', level: 2, hitDie: 8, subclass: 'Life Domain', subclassSource: 'srd' }, classSkills: ['History'], equipmentChoices: [],
        extraFeats: [{ ...now, name: 'Grappler', ability: undefined }, { ...now, name: 'Grappler', ability: 'strength' }],
      });
      expect(settleDraft(settled.state, shelf).moved).toEqual([]);
      // Named once each, and no more once another is chosen.
      expect(stillMoved(settled.moved, { ...settled.state, species: { name: 'Human' } }).map((m) => m.name)).toEqual(['Acolyte', 'Cleric', 'Life Domain', 'Grappler']);
    });

    it('claims no move for a draft that never kept its book', () => {
      const { source: _, ...species } = held().species!;
      const settled = settleDraft(state({ species, speciesSkills: ['Arcana'] }), shelf);
      expect(settled.moved).toEqual([]);
      expect(settled.state.speciesSkills).toEqual(['Arcana']);
    });
  });
});
