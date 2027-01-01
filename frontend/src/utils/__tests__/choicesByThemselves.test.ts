/** A proficiency gained twice, starting wealth by class and level, and a class of some spell schools only. */
import { describe, expect, it } from 'vitest';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import type { BackgroundRow, SpeciesRow } from '@/types/characterOptions';
import { fromLesson, outsideSchools, pickedLesson, prepareLevelUpWithOffers, type LearnOffer, type LibraryClass } from '../levelUp';
import { buildCharacter, emptyBuilderState, grantOffersForBuild, rollWealth, startingGold, startingItems, type BuilderState } from '../characterBuilder';
import { applyGrants, grantOffers, type GrantSource } from '../profGrants';

const ORC: SpeciesRow = {
  id: 'o', name: 'Half-Orc', source: 'srd', description: '',
  data: { abilityBonuses: [], speed: 30, traits: ['Menacing'], skills: ['Intimidation'], languages: ['Common'], proficiencies: [], subspecies: [] },
} as unknown as SpeciesRow;
const SOLDIER: BackgroundRow = { id: 's', name: 'Soldier', source: 'custom', description: '', data: { skills: ['Intimidation'], tools: [], languages: [], equipment: [], gold: 10, feature: '' } } as unknown as BackgroundRow;
const FIGHTER: LibraryClass = {
  name: 'Fighter', source: 'srd',
  progression: {
    hitDie: 10, savingThrows: [], casterKind: 'none', subclassLevel: 3, levels: Array.from({ length: 20 }, () => ({ features: [] })),
    startingEquipment: [['Chain mail']], startingWealth: { dice: '5d4', times: 10 }, startingAtLevel: [{ level: 5, gold: 500, items: ['Rope'] }, { level: 11, gold: 5000 }],
  },
};
const state = (over: Partial<BuilderState> = {}): BuilderState => ({ ...emptyBuilderState(), cls: { name: 'Fighter', level: 1, hitDie: 10 }, ...over });
const STARTER = { characterName: '', class: '', level: 1, race: '', proficiencyBonus: 2, stats: Object.fromEntries(['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'].map((a) => [a, { score: 10, modifier: 0 }])), hp: { maximum: 10, current: 10, temporary: 0 }, hitDice: [], currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 }, inventory: [], featuresAndTraits: [], proficienciesAndLanguages: [], spellcasting: { class: '', ability: '', cantrips: [], spells: [], slots: {} } } as unknown as FifthEditionCharacterData;

describe('a proficiency gained twice', () => {
  const ctx = { species: ORC, background: SOLDIER, cls: FIGHTER, library: [FIGHTER] };
  const chosen = state({ species: { id: 'o', name: 'Half-Orc' } as never, background: { id: 's', name: 'Soldier' } as never });

  it('the species and the background give one skill: another is offered, once', () => {
    const offers = grantOffersForBuild(chosen, ctx);
    expect(offers.map((o) => [o.what, o.instead, o.count])).toEqual([['skill', 'Intimidation', 1]]);
    expect(offers[0].from).not.toContain('Intimidation');
    const built = buildCharacter(STARTER, { ...chosen, grantPicks: { [offers[0].id]: ['Survival'] } }, ctx);
    expect([built.skills!.intimidation.proficient, built.skills!.survival.proficient]).toEqual([true, true]);
  });

  it('a row and its own feature give one tool: nothing is offered, whoever else gives it still is', () => {
    const own: GrantSource = { id: 'species:x:craft#0', feature: 'Craft', grants: [{ what: 'tool', give: ["Smith's tools"] }] };
    const held = { ...STARTER, proficiencies: { armor: '', weapons: '', tools: "Smith's tools", languages: '' } } as FifthEditionCharacterData;
    expect(grantOffers(held, [own], {}, { species: ["Smith's tools"] })).toEqual([]);
    expect(grantOffers(held, [own], {}, { class: ["Smith's tools"] }).map((o) => o.instead)).toEqual(["Smith's tools"]);
  });

  it('a language gained twice offers nothing: the SRD swaps skills and tools', () => {
    const source: GrantSource = { id: 'feat:x:x#0', feature: 'X', grants: [{ what: 'language', give: ['Elvish'] }] };
    const held = { ...STARTER, proficiencies: { armor: '', weapons: '', tools: '', languages: 'Elvish' } } as FifthEditionCharacterData;
    expect(grantOffers(held, [source])).toEqual([]);
  });

  const source: GrantSource = { id: 'feat:x:x#0', feature: 'X', grants: [{ what: 'tool', give: ["Thieves' tools"] }] };
  const held = { ...STARTER, proficiencies: { armor: '', weapons: '', tools: "Thieves' tools", languages: '' } } as FifthEditionCharacterData;

  it('a feature that gives what is held offers another of its kind, which is added beside it', () => {
    const [offer] = grantOffers(held, [source]);
    expect(offer).toMatchObject({ what: 'tool', instead: "Thieves' tools", count: 1 });
    const next = applyGrants(held, [source], { [offer.id]: ["Smith's tools"] });
    expect((next.proficiencies as { tools: string }).tools).toBe("Thieves' tools, Smith's tools");
    // Not picked, nothing changes: what was typed stays.
    expect(applyGrants(held, [source])).toEqual(held);
  });
});

describe('a new multiclass', () => {
  it('whose first feature gives what its multiclass proficiencies gave offers no replacement', () => {
    const rogue: LibraryClass = { name: 'Rogue', source: 'srd', progression: { ...FIGHTER.progression, hitDie: 8, levels: FIGHTER.progression.levels.map((l, i) => (i === 0 ? { features: ['Cant'] } : l)) } };
    const mappings = [{ kind: 'class', owner: 'rogue', name: 'cant', mapping: { grants: [{ what: 'tool' as const, give: ["Thieves' tools"] }] } }];
    const held = { ...STARTER, level: 1, class: 'Fighter', classes: [{ name: 'Fighter', level: 1 }] } as FifthEditionCharacterData;
    const { offers } = prepareLevelUpWithOffers(held, { cls: rogue, hp: 'average', mappings, library: [FIGHTER, rogue] });
    expect(offers.filter((o) => o.instead)).toEqual([]);
  });
});

describe('starting wealth and equipment by class and level', () => {
  it('rolls the class\'s dice', () => {
    expect(rollWealth({ dice: '5d4', times: 10 }, () => 0)).toBe(50);
    expect(rollWealth({ dice: '2d4' }, () => 0.99)).toBe(8);
  });

  it('wealth taken is in place of the equipment and gold of class and background, not of the level\'s', () => {
    const outfitted = { ...SOLDIER, data: { ...SOLDIER.data, equipment: ['Common clothes'] } };
    expect(startingItems(state(), FIGHTER, outfitted).map((i) => i.name)).toEqual(['Chain mail', 'Common clothes']);
    expect(startingItems(state({ wealth: 120 }), FIGHTER, outfitted)).toEqual([]);
    expect(startingGold(state({ wealth: 120 }), FIGHTER.progression, outfitted)).toBe(120);
    expect(startingItems(state(), FIGHTER, undefined).map((i) => i.name)).toEqual(['Chain mail']);
    const level5 = { name: 'Fighter', level: 6, hitDie: 10 };
    expect(startingItems(state({ cls: level5, wealth: 120 }), FIGHTER, undefined).map((i) => i.name)).toEqual(['Rope']);
    expect(startingGold(state({ cls: level5, wealth: 120 }), FIGHTER.progression, SOLDIER)).toBe(620);
  });

  it('gold typed by hand stays as typed', () => {
    expect(startingGold(state({ gold: 7, wealth: 120 }), FIGHTER.progression, SOLDIER)).toBe(7);
  });
});

describe('a spell past a lesson\'s count', () => {
  const offers = [{ feature: 'Any Spell', pick: { count: 1, level: 1 } }] as LearnOffer[];
  it('is not the lesson\'s, so the class\'s schools hold for it', () => {
    expect(fromLesson(pickedLesson(offers, { level: 1 }))).toEqual({ lesson: 'Any Spell' });
    expect(fromLesson(pickedLesson(offers, { level: 1 }, undefined, [{ lesson: 'Any Spell' }]))).toEqual({});
  });
});

describe('a class of some spell schools only', () => {
  const limit = { schools: ['Evocation', 'Abjuration'] };
  it('covers levelled spells of a known school', () => {
    expect(outsideSchools(limit, { level: 1, school: 'Illusion' })).toBe(true);
    expect(outsideSchools(limit, { level: 1, school: 'evocation' })).toBe(false);
    expect(outsideSchools(limit, { level: 0, school: 'Illusion' })).toBe(false);
    expect(outsideSchools(limit, { level: 1, school: null })).toBe(false);
    expect(outsideSchools(undefined, { level: 1, school: 'Illusion' })).toBe(false);
  });
});
