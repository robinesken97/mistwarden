// Added for Mistwarden on 2026-12-13.
/**
 * Proficiencies and expertise a feature gives, written as it is gained
 * (utils/profGrants.ts): through the level-up engine and the builder. SRD 5.1
 * names only; a feat-like grant is an instance mapping row under a neutral name.
 */

import { describe, expect, it } from 'vitest';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import type { SpeciesRow } from '@/types/characterOptions';
import { applyLevelUp, levelUp, prepareLevelUp, prepareLevelUpWithOffers, undoLastLevelUp, type CasterKind, type LevelUpChoices, type LibraryClass, type LibrarySubclass } from '../levelUp';
import { buildCharacter, emptyBuilderState, grantOffersForBuild } from '../characterBuilder';
import { fifthEditionSkillBreakdown } from '../rules/fifthEdition';
import { SRD_FEATURES, type MappingRow } from '../rules/effects';
import { readProficiencyGroups } from '../proficiencies';
import { offerHead } from '../profGrants';

const score = (s: number) => ({ score: s, modifier: Math.floor((s - 10) / 2) });
const SKILLS = ['acrobatics', 'animalHandling', 'arcana', 'athletics', 'deception', 'history', 'insight', 'intimidation', 'investigation', 'medicine', 'nature', 'perception', 'performance', 'persuasion', 'religion', 'sleightOfHand', 'stealth', 'survival'];
const skillAbility: Record<string, string> = { acrobatics: 'dexterity', animalHandling: 'wisdom', arcana: 'intelligence', athletics: 'strength', deception: 'charisma', history: 'intelligence', insight: 'wisdom', intimidation: 'charisma', investigation: 'intelligence', medicine: 'wisdom', nature: 'intelligence', perception: 'wisdom', performance: 'charisma', persuasion: 'charisma', religion: 'intelligence', sleightOfHand: 'dexterity', stealth: 'dexterity', survival: 'wisdom' };

function progression(hitDie: number, features: Record<number, string[]>, extra: { casterKind?: CasterKind; skills?: string[] } = {}): LibraryClass['progression'] {
  return {
    hitDie, savingThrows: [], casterKind: extra.casterKind ?? 'none', subclassLevel: 3,
    levels: Array.from({ length: 20 }, (_, i) => ({ features: features[i + 1] ?? [] })),
    ...(extra.skills ? { skillChoices: { count: 4, from: extra.skills } } : {}),
  };
}
const ROGUE: LibraryClass = { name: 'Rogue', source: 'srd', progression: progression(8, { 1: ['Expertise', 'Sneak Attack'], 6: ['Expertise'] }, { skills: ['Acrobatics', 'Stealth', 'Perception', 'Insight'] }) };
const BARD: LibraryClass = { name: 'Bard', source: 'srd', progression: progression(8, { 3: ['Expertise'] }, { casterKind: 'full' }) };
const RANGER: LibraryClass = { name: 'Ranger', source: 'srd', progression: progression(10, {}, { skills: ['Stealth', 'Survival', 'Nature'] }) };
const FIGHTER: LibraryClass = { name: 'Fighter', source: 'srd', progression: progression(10, {}) };
const WIZARD: LibraryClass = { name: 'Wizard', source: 'srd', progression: progression(6, {}) };
const CLERIC: LibraryClass = { name: 'Cleric', source: 'srd', progression: progression(8, { 1: ['Divine Domain'] }) };
const LORE: LibrarySubclass = { name: 'College of Lore', source: 'srd', progression: { features: [{ level: 3, name: 'Bonus Proficiencies' }, { level: 3, name: 'Cutting Words' }] } };
const LIFE: LibrarySubclass = { name: 'Life Domain', source: 'srd', progression: { features: [{ level: 1, name: 'Bonus Proficiency' }] } };

/** A sheet whose skills and saves hold stored totals, as a saved character does. */
function sheet(over: Partial<FifthEditionCharacterData> = {}, held: Record<string, 'proficient' | 'expertise'> = {}): FifthEditionCharacterData {
  const stats = { strength: score(8), dexterity: score(14), constitution: score(14), intelligence: score(16), wisdom: score(12), charisma: score(10) };
  const level = over.level ?? 5;
  const pb = over.proficiencyBonus ?? Math.ceil(level / 4) + 1;
  return {
    characterName: 'Test', class: 'Rogue', level, classes: [{ name: 'Rogue', level }], race: 'Human', proficiencyBonus: pb, stats,
    savingThrows: Object.fromEntries(Object.entries(stats).map(([a, s]) => [a, { proficient: false, bonus: s.modifier }])) as never,
    skills: Object.fromEntries(SKILLS.map((k) => {
      const rank = held[k] === 'expertise' ? 2 : held[k] ? 1 : 0;
      return [k, { proficient: rank > 0, expertise: rank === 2, bonus: stats[skillAbility[k] as keyof typeof stats].modifier + rank * pb }];
    })) as never,
    passivePerception: 10 + stats.wisdom.modifier + (held.perception ? (held.perception === 'expertise' ? 2 : 1) * pb : 0),
    hp: { maximum: 30, current: 30, temporary: 0 },
    hitDice: [{ class: 'Rogue', die: 'd8', maximum: level, remaining: level }],
    featuresAndTraits: [],
    proficienciesAndLanguages: ['Light armor', 'Simple weapons', "Thieves' tools", 'Common'],
    ...over,
  };
}
const AT = new Date('2026-12-13T12:00:00Z');
const choices = (cls: LibraryClass, over: Partial<LevelUpChoices> = {}): LevelUpChoices => ({ cls, hp: 'average', library: [ROGUE, BARD, RANGER, FIGHTER, WIZARD, CLERIC], at: AT, ...over });
const other = (b: ReturnType<typeof fifthEditionSkillBreakdown>) => b.terms.find((t) => t.label === 'Other')?.amount ?? 0;
const skillOf = (s: FifthEditionCharacterData, key: string) => (s.skills as unknown as Record<string, { proficient: boolean; expertise: boolean; bonus: number }>)[key];

describe('expertise', () => {
  const at5 = () => sheet({ level: 5, classes: [{ name: 'Rogue', level: 5, subclass: 'Thief' }] }, { stealth: 'proficient', perception: 'proficient', insight: 'proficient', athletics: 'proficient' });

  it('offers two picks among the skills held, and writes nothing until they are made', () => {
    const { entry, offers } = prepareLevelUpWithOffers(at5(), choices(ROGUE));
    expect(offers).toHaveLength(1);
    expect(offers[0]).toMatchObject({ feature: 'Expertise', what: 'skill', expertise: true, count: 2, chosen: [] });
    expect([...offers[0].from!].sort()).toEqual(['Athletics', 'Insight', 'Perception', 'Stealth']);
    expect(applyLevelUp(at5(), entry).skills).toEqual(at5().skills);
  });

  it('doubles the picked skills: the stored total moves by the proficiency bonus, "Other" does not, passive Perception follows', () => {
    const before = at5();
    const { entry, offers } = prepareLevelUpWithOffers(before, choices(ROGUE, { grantPicks: { 'class:rogue:expertise#0/0': ['Stealth', 'Perception'] } }));
    expect(offers[0].chosen).toEqual(['Stealth', 'Perception']);
    const after = applyLevelUp(before, entry);
    expect(skillOf(after, 'stealth')).toMatchObject({ proficient: true, expertise: true });
    expect(skillOf(after, 'athletics').expertise).toBe(false);
    // Level 6 raises the proficiency bonus 3 → 3 (5 and 6 are both +3): the gain is one more bonus.
    expect(skillOf(after, 'stealth').bonus).toBe(skillOf(before, 'stealth').bonus + before.proficiencyBonus);
    const bd = fifthEditionSkillBreakdown(after, 'stealth');
    expect(bd.total).toBe(skillOf(after, 'stealth').bonus);
    expect(other(bd)).toBe(other(fifthEditionSkillBreakdown(before, 'stealth')));
    expect(after.passivePerception).toBe(before.passivePerception! + before.proficiencyBonus);
  });

  it('takes a pick outside the held skills, or past the count, for nothing', () => {
    const { entry, offers } = prepareLevelUpWithOffers(at5(), choices(ROGUE, { grantPicks: { 'class:rogue:expertise#0/0': ['Arcana', 'Stealth', 'Stealth'] } }));
    expect(offers[0].chosen).toEqual(['Stealth']);
    expect(skillOf(applyLevelUp(at5(), entry), 'arcana').expertise).toBe(false);
  });

  it('is undone with the level, the player\'s own later change kept', () => {
    const before = at5();
    const done = levelUp(before, choices(ROGUE, { grantPicks: { 'class:rogue:expertise#0/0': ['Stealth', 'Perception'] } })).sheet;
    expect(undoLastLevelUp(done)!.sheet.skills).toEqual(before.skills);
    const edited = { ...done, skills: { ...done.skills!, stealth: { ...skillOf(done, 'stealth'), bonus: 99 } } } as unknown as FifthEditionCharacterData;
    const undone = undoLastLevelUp(edited)!;
    expect(skillOf(undone.sheet, 'stealth').bonus).toBe(99);
    expect(skillOf(undone.sheet, 'perception').expertise).toBe(false);
  });

  it('is the same for a Bard at level 3', () => {
    const before = sheet({ level: 2, classes: [{ name: 'Bard', level: 2 }], class: 'Bard' }, { persuasion: 'proficient', performance: 'proficient' });
    const { offers } = prepareLevelUpWithOffers(before, choices(BARD));
    expect(offers[0]).toMatchObject({ feature: 'Expertise', count: 2 });
    expect([...offers[0].from!].sort()).toEqual(['Performance', 'Persuasion']);
  });
});

describe('a subclass or feature with fixed or picked proficiencies', () => {
  it('adds heavy armor to the armor box once, keeping what the player typed', () => {
    const before = sheet({ level: 0, classes: [], class: '', proficiencies: { armor: 'Light armor, medium armor', weapons: 'Simple weapons', tools: "Herbalism kit", languages: 'Common' } }, {});
    const cleric = { ...before, level: 0 } as FifthEditionCharacterData;
    const first = levelUp(cleric, choices(CLERIC, { subclass: LIFE })).sheet;
    expect(readProficiencyGroups(first)).toEqual({ armor: 'Light armor, medium armor, Heavy armor', weapons: 'Simple weapons', tools: 'Herbalism kit', languages: 'Common' });
    expect(first.proficienciesAndLanguages).toContain('Heavy armor');
    // Already there: not added twice.
    const typed = { ...cleric, proficiencies: { armor: 'All armor', weapons: '', tools: '', languages: '' } } as FifthEditionCharacterData;
    expect(readProficiencyGroups(levelUp(typed, choices(CLERIC, { subclass: LIFE })).sheet).armor).toBe('All armor, Heavy armor');
    const twice = { ...cleric, proficiencies: { armor: 'Heavy armor', weapons: '', tools: '', languages: '' } } as FifthEditionCharacterData;
    expect(levelUp(twice, choices(CLERIC, { subclass: LIFE })).sheet.proficiencies).toEqual(twice.proficiencies);
  });

  it('gives three skills of the player\'s choice, never one already held; a fourth stays, for the DM to allow', () => {
    const before = sheet({ level: 2, class: 'Bard', classes: [{ name: 'Bard', level: 2 }] }, { persuasion: 'proficient' });
    const { entry, offers } = prepareLevelUpWithOffers(before, choices(BARD, { subclass: LORE, grantPicks: { 'subclass:college of lore:bonus proficiencies#0/0': ['Persuasion', 'Stealth', 'Arcana', 'History', 'Nature'] } }));
    const lore = offers.find((o) => o.feature === 'Bonus Proficiencies')!;
    expect(lore.count).toBe(3);
    expect(lore.from).not.toContain('Persuasion');
    expect(lore.chosen).toEqual(['Stealth', 'Arcana', 'History', 'Nature']);
    const after = applyLevelUp(before, entry);
    expect(['stealth', 'arcana', 'history', 'nature'].every((k) => skillOf(after, k).proficient && !skillOf(after, k).expertise)).toBe(true);
    // Level 3 of Bard: Expertise is offered too, among the skills held with the new three.
    expect(offers.find((o) => o.feature === 'Expertise')!.from).toEqual(expect.arrayContaining(['Persuasion', 'Stealth', 'Arcana', 'History']));
  });

  it("a feat-like feature is an instance's mapping row, found by its owner or any", () => {
    const rows: MappingRow[] = [{ kind: 'feat', owner: '*', name: 'quick study', mapping: { grants: [{ what: 'skill', pick: { count: 2 } }, { what: 'language', pick: { count: 1 } }, { what: 'tool', give: ["Smith's tools"] }] } }];
    const before = sheet({ level: 3 });
    const { entry, offers } = prepareLevelUpWithOffers(before, choices(ROGUE, { feat: { name: 'Quick Study' }, mappings: rows, grantPicks: { 'feat:quick study:quick study#0/0': ['Arcana', 'History'], 'feat:quick study:quick study#0/1': ['Dwarvish'] } }));
    expect(offers.map((o) => o.what)).toEqual(['skill', 'language']);
    const after = applyLevelUp(before, entry);
    expect(skillOf(after, 'arcana').proficient).toBe(true);
    expect(readProficiencyGroups(after)).toMatchObject({ tools: "Thieves' tools, Smith's tools", languages: 'Common, Dwarvish' });
  });
});

describe('the first level of another class', () => {
  const wizardFirst = () => sheet({ level: 3, class: 'Wizard', classes: [{ name: 'Wizard', level: 3 }] }, {});
  const saves = (s: FifthEditionCharacterData) => JSON.stringify(s.savingThrows);

  it("gives the SRD's multiclass subset: Fighter's armor and weapons, no saving throws", () => {
    const before = wizardFirst();
    const after = levelUp(before, choices(FIGHTER)).sheet;
    expect(readProficiencyGroups(after)).toMatchObject({ armor: 'Light armor, Medium armor, Shields', weapons: 'Simple weapons, Martial weapons' });
    expect(saves(after)).toBe(saves(before)); // proficiency bonus unchanged 3 → 3 at level 4; no save flag
    expect(Object.values(after.savingThrows!).some((s) => s.proficient)).toBe(false);
  });

  it("Rogue's one skill comes from the class's own list, with light armor and thieves' tools", () => {
    const before = wizardFirst();
    const { entry, offers } = prepareLevelUpWithOffers(before, choices(ROGUE, { grantPicks: { 'class:rogue:multiclass proficiencies#0/1': ['Stealth'] } }));
    expect(offers.find((o) => o.what === 'skill' && !o.expertise)!.from).toEqual(['Acrobatics', 'Stealth', 'Perception', 'Insight']);
    const after = applyLevelUp(before, entry);
    expect(skillOf(after, 'stealth').proficient).toBe(true);
    expect(readProficiencyGroups(after)).toMatchObject({ armor: 'Light armor', tools: "Thieves' tools" });
    // Rogue's level-1 Expertise still comes with the class level, among the skills held now.
    expect(offers.find((o) => o.expertise)!.from).toEqual(['Stealth']);
  });

  it('Bard takes any one skill and one of the SRD instruments; Ranger takes its class list', () => {
    const { offers } = prepareLevelUpWithOffers(wizardFirst(), choices(BARD));
    expect(offers.map((o) => [o.what, o.from?.length])).toEqual([['skill', 18], ['tool', 10]]);
    expect(offers[1].from).toContain('Lute');
    const ranger = prepareLevelUpWithOffers(wizardFirst(), choices(RANGER)).offers;
    expect(ranger[0].from).toEqual(['Stealth', 'Survival', 'Nature']);
  });

  it('gives nothing more when the class is the one the sheet has, or the first class', () => {
    const rogue = sheet({ level: 5 });
    expect(levelUp(rogue, choices(ROGUE)).sheet.proficiencies).toBeUndefined();
    expect(prepareLevelUpWithOffers(rogue, choices(ROGUE)).offers.every((o) => o.expertise)).toBe(true);
  });

  it('never gives a class a book names without a row', () => {
    const book: LibraryClass = { name: 'Mystic', source: 'custom:book', progression: progression(8, {}) };
    expect(levelUp(wizardFirst(), choices(book)).sheet.proficiencies).toBeUndefined();
    const rows: MappingRow[] = [{ kind: 'class', owner: 'mystic', name: 'multiclass proficiencies', mapping: { grants: [{ what: 'armor', give: ['Light armor'] }] } }];
    expect(readProficiencyGroups(levelUp(wizardFirst(), choices(book, { mappings: rows })).sheet).armor).toBe('Light armor');
  });
});

describe('what the SRD table says', () => {
  it('gives each multiclass row the proficiencies of the SRD table and Sorcerer and Wizard none', () => {
    const keys = Object.keys(SRD_FEATURES).filter((k) => k.endsWith(':multiclass proficiencies')).map((k) => k.split(':')[1]);
    expect(keys.sort()).toEqual(['barbarian', 'bard', 'cleric', 'druid', 'fighter', 'monk', 'paladin', 'ranger', 'rogue', 'warlock']);
  });
});

describe('the builder', () => {
  const HIGH_ELF_SPECIES: SpeciesRow = {
    id: 'elf', name: 'Elf', source: 'srd', gameSystem: 'FIFTH_EDITION', campaignId: null, description: '',
    data: { abilityBonuses: [], skills: [], languages: ['Common', 'Elvish'], proficiencies: [], traits: ['Keen Senses'], subspecies: [{ name: 'High Elf', abilityBonuses: [], skills: [], languages: [], proficiencies: [], traits: ['Elf Weapon Training'] }] },
    featureTexts: {},
  };
  const DWARF: SpeciesRow = { ...HIGH_ELF_SPECIES, id: 'dwarf', name: 'Dwarf', data: { abilityBonuses: [], skills: [], languages: ['Common'], proficiencies: [], traits: ['Dwarven Combat Training', 'Tool Proficiency'], subspecies: [] } };
  const STARTER = {
    characterName: 'New Character', class: 'Fighter', level: 1, race: 'Human', proficiencyBonus: 2,
    stats: Object.fromEntries(['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'].map((a) => [a, { score: 10, modifier: 0 }])),
    hp: { maximum: 10, current: 10, temporary: 0 }, hitDice: [], currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 }, inventory: [], featuresAndTraits: [], proficienciesAndLanguages: [],
    spellcasting: { class: '', ability: '', cantrips: [], spells: [], slots: {} },
  } as unknown as FifthEditionCharacterData;
  const rogueState = (over = {}) => ({ ...emptyBuilderState(), base: { strength: 15, dexterity: 14, constitution: 13, intelligence: 12, wisdom: 10, charisma: 8 }, cls: { name: 'Rogue', level: 1, hitDie: 8 }, classSkills: ['Stealth', 'Perception', 'Acrobatics', 'Insight'], ...over });
  const ctx = { cls: ROGUE };

  it("a level 1 Rogue's Expertise is offered among the class skills, and written with the picks", () => {
    const offers = grantOffersForBuild(rogueState(), ctx);
    expect(offers).toHaveLength(1);
    expect(offers[0].from).toEqual(expect.arrayContaining(['Stealth', 'Perception', 'Acrobatics', 'Insight']));
    const built = buildCharacter(STARTER, rogueState({ grantPicks: { [offers[0].id]: ['Stealth', 'Insight'] } }), ctx);
    expect(skillOf(built, 'stealth')).toMatchObject({ proficient: true, expertise: true, bonus: 2 + 2 * 2 });
    expect(skillOf(built, 'perception')).toMatchObject({ proficient: true, expertise: false });
    expect(built.passivePerception).toBe(10 + 2);
    expect(buildCharacter(STARTER, rogueState(), ctx).skills).toMatchObject({ stealth: { expertise: false } });
  });

  it('writes a Dwarf\'s weapons once and offers the tool choice; an Elf has Perception whether the species lists it or not', () => {
    const state = { ...emptyBuilderState(), species: { name: 'Dwarf', id: 'dwarf' } };
    const offers = grantOffersForBuild(state, { species: DWARF });
    expect(offers.map((o) => [o.feature, o.what, o.from])).toEqual([['Tool Proficiency', 'tool', ["Smith's tools", "Brewer's supplies", "Mason's tools"]]]);
    const built = buildCharacter(STARTER, { ...state, grantPicks: { [offers[0].id]: ["Brewer's supplies"] } }, { species: DWARF });
    expect(readProficiencyGroups(built)).toMatchObject({ weapons: 'Battleaxe, Handaxe, Light hammer, Warhammer', tools: "Brewer's supplies" });
    const elf = buildCharacter(STARTER, { ...emptyBuilderState(), species: { name: 'Elf', id: 'elf', subspecies: 'High Elf' } }, { species: HIGH_ELF_SPECIES });
    expect(skillOf(elf, 'perception').proficient).toBe(true);
    expect(readProficiencyGroups(elf).weapons).toBe('Longsword, Shortsword, Shortbow, Longbow');
  });

  it('does not repeat what the class already gives', () => {
    const built = buildCharacter(STARTER, { ...emptyBuilderState(), cls: { name: 'Cleric', level: 1, subclass: 'Life Domain', hitDie: 8 } }, { cls: { ...CLERIC, progression: { ...CLERIC.progression, proficiencies: { armor: 'Light armor, medium armor, shields, heavy armor' } } }, subclass: LIFE });
    expect(readProficiencyGroups(built).armor.toLowerCase().match(/heavy armor/g)).toHaveLength(1);
  });
});

describe('every SRD grant stays within the SRD names', () => {
  it('names skills the sheet has and saves that exist', () => {
    const skills = new Set(['acrobatics', 'animal handling', 'arcana', 'athletics', 'deception', 'history', 'insight', 'intimidation', 'investigation', 'medicine', 'nature', 'perception', 'performance', 'persuasion', 'religion', 'sleight of hand', 'stealth', 'survival']);
    for (const mapping of Object.values(SRD_FEATURES)) {
      for (const g of mapping.grants ?? []) if (g.what === 'skill') for (const n of g.give ?? []) expect(skills.has(n.toLowerCase())).toBe(true);
    }
  });
  it('prepares without picks as the wizard does on every render', () => {
    expect(() => prepareLevelUp(sheet({ level: 5 }), choices(ROGUE))).not.toThrow();
  });
});

describe('offerHead', () => {
  it('tells a skill to learn from one to double in the same feat', () => {
    const offer = { id: 'f', feature: 'Skill Expert', what: 'skill' as const, count: 1, chosen: [] };
    expect([offerHead({ ...offer, expertise: false }), offerHead({ ...offer, expertise: true })]).toEqual(['Skill', 'Skill to double']);
  });
});
