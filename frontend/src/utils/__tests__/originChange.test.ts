// Added for Mistwarden on 2027-01-02.
/** Another class, species or background on a sheet that is played already (utils/originChange.ts), with the SRD's rows. */
import { describe, expect, it } from 'vitest';
import { SRD_BACKGROUNDS, SRD_CLASSES, SRD_SPECIES, SRD_SUBCLASSES } from '@/test/srdOrigins';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { buildCharacter, emptyBuilderState, previewBuild, type BuilderState, type Improvement } from '../characterBuilder';
import { levelUp, undoLastLevelUp, type LevelUpChoices } from '../levelUp';
import { addedPick, bringsBack, changeBack, hitDieLevels, OriginChangeError, planChange, recordedRolls, storedState, withHitDieRolls, type ChangeLibrary, type ChangedRow, type OriginChange } from '../originChange';
import { readProficiencyGroups } from '../proficiencies';
import { featureDescription } from '../levelUp';

type Sheet = FifthEditionCharacterData;
const SPELLS = [
  ...['Fire Bolt', 'Light', 'Mage Hand', 'Prestidigitation'].map((name) => ({ name, level: 0, classes: ['Wizard', 'Sorcerer'] })),
  ...['Magic Missile', 'Shield', 'Sleep'].map((name) => ({ name, level: 1, classes: ['Wizard', 'Sorcerer'] })),
  { name: 'Fireball', level: 3, classes: ['Wizard', 'Sorcerer'] }, { name: 'Bless', level: 1, classes: ['Cleric', 'Paladin'] },
];
const LIBRARY: ChangeLibrary = { species: SRD_SPECIES, backgrounds: SRD_BACKGROUNDS, classes: SRD_CLASSES, subclasses: SRD_SUBCLASSES, feats: [], mappings: [], spells: SPELLS };
const ABILITIES = ['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'] as const;
// The server's blank sheet, as far as it matters here.
const STARTER = {
  characterName: 'New Character', class: 'Fighter', level: 1, race: 'Human', proficiencyBonus: 2,
  stats: Object.fromEntries(ABILITIES.map((a) => [a, { score: 10, modifier: 0 }])), hp: { maximum: 10, current: 10, temporary: 0 }, hitDice: [],
  currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 }, inventory: [], featuresAndTraits: [], proficienciesAndLanguages: [], spellcasting: { class: '', ability: '', cantrips: [], spells: [], slots: Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => [n, { total: 0, expended: 0 }])) },
} as unknown as Sheet;
const cls = (name: string) => SRD_CLASSES.find((c) => c.name === name)!;
const sub = (name: string) => SRD_SUBCLASSES.find((s) => s.className === name)!;

function build(className: string, level: number, over: Partial<BuilderState> = {}): Sheet {
  const c = cls(className);
  const subclass = level >= c.progression.subclassLevel ? sub(className) : undefined;
  const state: BuilderState = {
    ...emptyBuilderState(), name: 'Mira', species: { name: 'Elf', id: 'elf', subspecies: 'High Elf' }, background: { name: 'Acolyte', id: 'acolyte' },
    cls: { name: className, level, hitDie: c.progression.hitDie, ...(subclass && { subclass: subclass.name }) }, languages: ['Draconic', 'Dwarvish', 'Giant'],
    classSkills: (c.progression.skillChoices?.from.length ? c.progression.skillChoices.from : ['Arcana', 'Stealth', 'Athletics']).filter((s) => !['Insight', 'Religion', 'Perception'].includes(s)).slice(0, c.progression.skillChoices?.count), ...over,
  };
  const context = {
    species: SRD_SPECIES.find((s) => s.name === state.species?.name), background: SRD_BACKGROUNDS.find((b) => b.name === state.background?.name), cls: c, subclass, library: SRD_CLASSES, feats: [], mappings: [], spellLibrary: SPELLS,
  };
  // The first of what each feature offers, as a person would pick something.
  const grantPicks = Object.fromEntries(previewBuild(state, context).offers.map((o) => [o.id, (o.from ?? ['Own tools']).slice(0, o.count)]));
  return buildCharacter(STARTER, { ...state, grantPicks: { ...grantPicks, ...over.grantPicks } }, context);
}
/** A sheet from before the record was kept. */
const older = (sheet: Sheet): Sheet => { const { originPicks: _picks, ...rest } = sheet; return rest as Sheet; };
const gain = (sheet: Sheet, className: string, over: Partial<LevelUpChoices> = {}) =>
  levelUp(sheet, { cls: cls(className), hp: 'average', library: SRD_CLASSES, subclasses: SRD_SUBCLASSES, spellLibrary: SPELLS, at: new Date('2027-01-02T10:00:00Z'), ...over }).sheet;
const toClass = (name: string, more: Partial<BuilderState> = {}, subclass: string | null = sub(name)?.name ?? null): OriginChange =>
  ({ what: 'class', state: { cls: { name, level: 1, hitDie: 8, ...(subclass && { subclass }) }, ...more } });
const toSpecies = (name: string, subspecies?: string, more: Partial<BuilderState> = {}): OriginChange => ({ what: 'species', state: { species: { name, ...(subspecies && { subspecies }) }, ...more } });
const features = (sheet: Sheet) => (sheet.featuresAndTraits ?? []).map((f) => (typeof f === 'string' ? f : f.name));
const skilled = (sheet: Sheet) => Object.entries(sheet.skills ?? {}).filter(([, s]) => s.proficient).map(([k]) => k).sort();
const boxes = (sheet: Sheet) => Object.fromEntries(Object.entries(readProficiencyGroups(sheet)).map(([k, v]) => [k, v.split(',').map((x: string) => x.trim().toLowerCase().replace(/^and /, '')).filter(Boolean).sort()]));
const named = (rows: ChangedRow[], group: ChangedRow['group'], what: ChangedRow['what']) => rows.filter((r) => r.group === group && r.what === what).map((r) => r.name);
/** A sheet to compare: the boxes by their entries, and the lists whose order says nothing in one order. */
const plain = (sheet: Sheet) => {
  const { proficiencies: _p, proficienciesAndLanguages: _l, originPicks, ...rest } = sheet;
  return { ...rest, boxes: boxes(sheet), originPicks: [...(originPicks ?? [])].sort((a, b) => (a.id < b.id ? -1 : 1)) };
};

describe('another class', () => {
  it('takes the old class’s gifts away and brings the new one’s', () => {
    const fighter = build('Fighter', 5);
    const { sheet, rows } = planChange(fighter, toClass('Wizard'), LIBRARY);
    expect(sheet).toMatchObject({ class: 'Wizard', level: 5, classes: [{ name: 'Wizard', level: 5, subclass: 'School of Evocation' }], hitDice: [{ class: 'Wizard', die: 'd6', maximum: 5, remaining: 5 }] });
    expect(features(sheet)).toEqual(expect.arrayContaining(['Arcane Recovery', 'Keen Senses', 'Shelter of the Faithful']));
    for (const gone of ['Second Wind', 'Action Surge (one use)', 'Extra Attack', 'Improved Critical', 'Fighting Style']) expect(features(sheet)).not.toContain(gone);
    expect(sheet.savingThrows).toMatchObject({ strength: { proficient: false }, constitution: { proficient: false }, intelligence: { proficient: true }, wisdom: { proficient: true } });
    expect(boxes(sheet).armor).toEqual([]);
    expect(boxes(sheet).weapons).toEqual(expect.arrayContaining(['daggers', 'longsword']));
    expect(boxes(sheet).weapons).not.toContain('martial weapons');
    // Skills: the species' and the background's stay, the class's are asked again.
    expect(skilled(sheet)).toEqual(['insight', 'perception', 'religion']);
    expect(sheet.spellcasting).toMatchObject({ class: 'Wizard', ability: 'Intelligence', slots: { 1: { total: 4 }, 2: { total: 3 }, 3: { total: 2 } } });
    // d10 to d6, first die whole: 10 + 4 × 6 to 6 + 4 × 4.
    expect(sheet.hp!.maximum).toBe(fighter.hp!.maximum - 12);
    expect(named(rows, 'taken', 'feature')).toContain('Second Wind');
    expect(named(rows, 'added', 'feature')).toContain('Arcane Recovery');
    expect(rows).toContainEqual({ group: 'changed', what: 'hitDie', name: 'Wizard', from: 10, to: 6 });
  });

  it('gives a skill bonus back with the proficiency, and every total follows', () => {
    const sheet = planChange(build('Fighter', 5), toClass('Wizard', { classSkills: ['Arcana', 'History'] }), LIBRARY).sheet;
    const like = build('Wizard', 5, { classSkills: ['Arcana', 'History'] });
    expect(sheet.skills).toEqual(like.skills);
    expect(sheet.savingThrows).toEqual(like.savingThrows);
    expect(sheet.passivePerception).toBe(like.passivePerception);
    expect(sheet.hp).toEqual(like.hp);
  });

  it('leaves the person’s own entries and unknown fields alone, and says so', () => {
    const made = build('Fighter', 5);
    const own = {
      ...made, house: { rule: 7 }, featuresAndTraits: [...made.featuresAndTraits!, 'Blessing of the Well', { name: 'Owed a favor', description: 'By the smith.' }],
      skills: { ...made.skills!, stealth: { ...made.skills!.stealth, proficient: true, bonus: 5 } }, proficiencies: { ...readProficiencyGroups(made), languages: `${readProficiencyGroups(made).languages}, Old Tongue` },
      inventory: [...made.inventory!, { name: 'Silver key', quantity: 1 }], attacks: [{ name: 'Old knife', attackBonus: 3 }],
    } as unknown as Sheet;
    const { sheet, rows } = planChange(own, toClass('Rogue'), LIBRARY);
    expect(sheet).toMatchObject({ house: { rule: 7 }, attacks: [{ name: 'Old knife', attackBonus: 3 }] });
    expect(features(sheet)).toEqual(expect.arrayContaining(['Blessing of the Well', 'Owed a favor']));
    expect(sheet.skills!.stealth).toMatchObject({ proficient: true, bonus: 5 });
    expect(sheet.proficienciesAndLanguages).toContain('Old Tongue');
    expect(sheet.inventory!.map((i) => i.name)).toContain('Silver key');
    expect(named(rows, 'kept', 'feature')).toEqual(['Blessing of the Well', 'Owed a favor']);
    expect(named(rows, 'kept', 'skill')).toEqual(['Stealth']);
    expect(named(rows, 'kept', 'languages')).toEqual(['Old Tongue']);
  });

  it.each([['Fighter', 'Wizard'], ['Wizard', 'Bard'], ['Cleric', 'Monk'], ['Warlock', 'Druid']])('%s to %s and back is the sheet before', (from, to) => {
    const before = build(from, 5);
    const there = planChange(before, toClass(to), LIBRARY).sheet;
    const { improvements: _raised, ...picks } = storedState(before, LIBRARY);
    const back = planChange(there, { what: 'class', state: picks }, LIBRARY).sheet;
    expect(plain(back)).toEqual(plain(before));
  });

  it('asks for what the new class lets one choose, in the creator’s terms', () => {
    const { open } = planChange(build('Fighter', 5), toClass('Rogue', {}, null), LIBRARY);
    expect(open.find((o) => o.kind === 'skills')).toMatchObject({ field: 'classSkills', count: 4, left: 4 });
    expect(open.find((o) => o.kind === 'subclass')).toMatchObject({ title: 'Roguish Archetype', options: ['Thief'], left: 1 });
    expect(open.find((o) => o.kind === 'grant')).toMatchObject({ field: 'grantPicks', offer: { expertise: true, count: 2 }, left: 2 });
    const bard = planChange(build('Fighter', 5), toClass('Bard'), LIBRARY).open;
    expect(bard.find((o) => o.kind === 'spells')).toMatchObject({ cantrips: { count: 3, chosen: 0 }, spells: { count: 8, chosen: 0 }, left: 11 });
    const done = planChange(build('Wizard', 1), toClass('Fighter', { choicePicks: { 'class:fighter:fighting style': [{ action: 'pick', feature: 'class:fighter:fighting style', option: 'defense' }] } }), LIBRARY);
    expect(features(done.sheet)).toContain('Fighting Style: Defense');
    expect(done.open.find((o) => o.kind === 'feature')).toMatchObject({ left: 0 });
  });

  it.each([['Cleric', 1], ['Wizard', 2], ['Fighter', 3]])('asks a %s for the subclass from level %i on', (name, level) => {
    const asked = (at: number) => planChange(build(name === 'Fighter' ? 'Monk' : 'Fighter', at), toClass(name, {}, null), LIBRARY).open.some((o) => o.kind === 'subclass');
    expect(asked(level)).toBe(true);
    if (level > 1) expect(asked(level - 1)).toBe(false);
  });

  it('at level 20 the capstone’s scores go and come, and the improvements both have stay', () => {
    const improvements: BuilderState['improvements'] = { 4: { mode: 'one', abilities: ['strength'], feat: null }, 6: { mode: 'one', abilities: ['constitution'], feat: null }, 8: { mode: 'two', abilities: ['constitution', 'dexterity'], feat: null } };
    const fighter = build('Fighter', 20, { improvements });
    const barbarian = planChange(fighter, toClass('Barbarian'), LIBRARY);
    // Level 6 is an improvement the barbarian does not have; Primal Champion gives 4 to Strength and Constitution.
    expect(barbarian.sheet.stats.strength.score).toBe(fighter.stats.strength.score + 4);
    expect(barbarian.sheet.stats.constitution.score).toBe(fighter.stats.constitution.score - 2 + 4);
    expect(barbarian.sheet.scoreParts!.strength!.bonuses.map((b) => b.source)).toEqual(['Barbarian 4', 'Barbarian 20']);
    expect(barbarian.open.some((o) => o.kind === 'improvement')).toBe(false);
    const again = planChange(barbarian.sheet, toClass('Fighter'), LIBRARY).sheet;
    expect(again.stats.strength.score).toBe(fighter.stats.strength.score);
    expect(again.scoreParts!.constitution!.bonuses.map((b) => b.source)).toEqual(['Fighter 8']);
    // The fighter's own two, at levels 6 and 14, are asked for.
    const open = planChange(barbarian.sheet, toClass('Fighter', { improvements: { 6: { mode: 'one', abilities: ['wisdom'], feat: null } } }), LIBRARY);
    expect(open.open.flatMap((o) => (o.kind === 'improvement' ? [[o.level, o.left]] : []))).toEqual([[6, 0], [14, 1]]);
    expect(open.sheet.scoreParts!.wisdom!.bonuses).toEqual([{ kind: 'improvement', source: 'Fighter 6', what: 'Ability Score Improvement', amount: 2, level: 6 }]);
  });

  it('spells of the class go and its slots with them; a spell of one’s own stays', () => {
    const made = build('Wizard', 5, { spells: [{ name: 'Fire Bolt', level: 0 }, { name: 'Magic Missile', level: 1 }, { name: 'Fireball', level: 3 }] });
    const own = { ...made, spellcasting: { ...made.spellcasting!, spells: [...made.spellcasting!.spells!, { level: 1, name: 'Whisper of Ash', prepared: false, ritual: false, concentration: false }, { level: 1, name: 'Sleep', prepared: false, ritual: false, concentration: false }] } };
    const { sheet, rows } = planChange(own, toClass('Fighter'), LIBRARY);
    expect(sheet.spellcasting!.spells!.map((s) => s.name)).toEqual(['Whisper of Ash']);
    expect(sheet.spellcasting).toMatchObject({ class: '', ability: '', slots: STARTER.spellcasting!.slots });
    expect(named(rows, 'kept', 'spell')).toEqual(['Whisper of Ash']);
    const warlock = planChange(own, toClass('Warlock'), LIBRARY).sheet;
    expect(warlock.spellcasting!.pactSlots).toMatchObject({ total: 2, level: 3 });
    expect(Object.values(warlock.spellcasting!.slots!).every((s) => s.total === 0)).toBe(true);
  });

  it('another subclass leaves everything of the class', () => {
    const library = { ...LIBRARY, subclasses: [...SRD_SUBCLASSES, { ...sub('Wizard'), id: 'ember', name: 'School of Embers', source: 'custom', progression: { features: [{ level: 2, name: 'Ember Sight' }] } } as typeof SRD_SUBCLASSES[number]] };
    const made = build('Wizard', 5, { spells: [{ name: 'Magic Missile', level: 1 }] });
    const { sheet, open } = planChange(made, toClass('Wizard', {}, 'School of Embers'), library);
    expect(sheet).toMatchObject({ class: 'Wizard', classes: [{ name: 'Wizard', level: 5, subclass: 'School of Embers' }], hp: made.hp, skills: made.skills, spellcasting: made.spellcasting, inventory: made.inventory });
    expect(features(sheet)).toContain('Ember Sight');
    expect(features(sheet)).not.toContain('Sculpt Spells');
    expect(features(sheet)).toContain('Arcane Recovery');
    expect(open).toEqual([]);
  });

  it('a feat of an improvement the new class has too stays, one of a level it lacks goes', () => {
    const improvement = (name: string) => ({ mode: 'feat' as const, abilities: [], feat: { name } });
    const made = build('Fighter', 6, { improvements: { 4: improvement('Grappler'), 6: improvement('Keen Ear') } });
    const { sheet, rows } = planChange(made, toClass('Wizard'), LIBRARY);
    expect(features(sheet)).toContain('Grappler');
    expect(features(sheet)).not.toContain('Keen Ear');
    expect(named(rows, 'taken', 'feat')).toEqual(['Keen Ear']);
    expect(sheet.originPicks).toContainEqual({ id: 'class:wizard:feat 4', names: ['Grappler'] });
    // Another species or background leaves both.
    expect(features(planChange(made, toSpecies('Dwarf', 'Hill Dwarf'), LIBRARY).sheet)).toEqual(expect.arrayContaining(['Grappler', 'Keen Ear']));
  });

  it('a maximum set by hand moves by what the two classes differ, damage taken stays taken', () => {
    const made = build('Fighter', 5);
    const hurt = { ...made, hp: { maximum: made.hp!.maximum + 7, current: 9, temporary: 3 } };
    expect(planChange(hurt, toClass('Rogue'), LIBRARY).sheet.hp).toEqual({ maximum: hurt.hp.maximum - 6, current: 3, temporary: 3 });
    expect(planChange({ ...hurt, hp: { ...hurt.hp, current: 0 } }, toClass('Barbarian'), LIBRARY).sheet.hp!.current).toBe(0);
  });

  it('trades the starting gear as it was given, and keeps what was made one’s own', () => {
    const fighter = build('Fighter', 1, { weaponPicks: { '1:A martial weapon and a shield': [{ name: 'Longsword', quantity: 1 }] } });
    const mine = { ...fighter, inventory: fighter.inventory!.map((i) => (i.name === 'Longsword' ? { ...i, notes: 'My mother’s.' } : i)) };
    const { sheet, rows } = planChange(mine, toClass('Wizard', {}, null), LIBRARY);
    const items = sheet.inventory!.map((i) => i.name);
    expect(items).toEqual(expect.arrayContaining(['Longsword', 'Quarterstaff', 'Spellbook', 'Vestments']));
    expect(items).not.toContain('Chain mail');
    expect(rows).toContainEqual({ group: 'kept', what: 'item', name: 'Longsword', why: 'own' });
    expect(planChange(mine, { ...toClass('Wizard', {}, null), keepGear: true }, LIBRARY).sheet.inventory).toEqual(mine.inventory);
  });

  it('all SRD classes against all at level 5, recorded and older sheets, without an error', () => {
    for (const from of SRD_CLASSES) {
      const before = build(from.name, 5);
      for (const to of SRD_CLASSES) {
        if (from === to) continue;
        for (const sheet of from.name < to.name ? [before] : [older(before)]) {
          const made = planChange(sheet, toClass(to.name), LIBRARY).sheet;
          const like = build(to.name, 5, { classSkills: [], grantPicks: {} });
          const own = (s: Sheet) => features(s).filter((f) => !/^(Fighting Style|Hunter's Prey|Favored|Natural)/.test(f)).sort();
          expect(own(made), `${from.name} to ${to.name}`).toEqual(own(like));
          expect(made.hp!.maximum, `${from.name} to ${to.name}`).toBe(like.hp!.maximum);
          expect(made.savingThrows, `${from.name} to ${to.name}`).toEqual(like.savingThrows);
          expect(Object.values(made.spellcasting!.slots!).map((s) => s.total).filter(Boolean)).toEqual(Object.values(like.spellcasting!.slots!).map((s) => s.total).filter(Boolean));
          expect(made.hitDice).toEqual(like.hitDice);
        }
      }
    }
  }, 60_000);

  it.each([1, 20])('at level %i as the creator would have made it', (level) => {
    SRD_CLASSES.forEach((from, i) => {
      const to = SRD_CLASSES[(i + 5) % 12].name;
      const { sheet } = planChange(build(from.name, level), toClass(to), LIBRARY);
      const like = build(to, level, { classSkills: [], grantPicks: {} });
      expect([sheet.hp, sheet.stats, sheet.savingThrows, sheet.hitDice], `${from.name} to ${to}`).toEqual([like.hp, like.stats, like.savingThrows, like.hitDice]);
    });
  }, 60_000);

  it('refuses a class the character has already, and a sheet whose levels do not add up', () => {
    const two = gain(build('Fighter', 3), 'Rogue');
    expect(() => planChange(two, toClass('Rogue'), LIBRARY)).toThrow(OriginChangeError);
    expect(() => planChange({ ...two, level: 9 }, toClass('Wizard'), LIBRARY)).toThrow(/do not add up/);
  });
});

describe('a character of several classes', () => {
  it('keeps what the other class still gives', () => {
    const two = gain(gain(build('Fighter', 3), 'Ranger', { grantPicks: {} }), 'Ranger');
    const { sheet } = planChange(two, { ...toClass('Wizard'), of: 'Fighter' }, LIBRARY);
    expect(sheet.classes!.map((c) => [c.name, c.level])).toEqual([['Wizard', 3], ['Ranger', 2]]);
    expect(sheet.class).toBe('Wizard 3 / Ranger 2');
    // A ranger taken second gives light and medium armor, shields, simple and martial weapons.
    expect(boxes(sheet).armor).toEqual(['light armor', 'medium armor', 'shields']);
    expect(boxes(sheet).weapons).toEqual(expect.arrayContaining(['martial weapons', 'simple weapons', 'daggers']));
    expect(sheet.savingThrows).toMatchObject({ strength: { proficient: false }, intelligence: { proficient: true } });
    expect(features(sheet)).toEqual(expect.arrayContaining(['Favored Enemy', 'Arcane Recovery']));
    expect(sheet.hitDice!.map((p) => [p.class, p.die, p.maximum])).toEqual([['Wizard', 'd6', 3], ['Ranger', 'd10', 2]]);
  });

  it('changes the second class alone, its saves and skills never given', () => {
    const two = gain(build('Fighter', 3), 'Rogue');
    const { sheet, open } = planChange(two, { ...toClass('Cleric'), of: 'Rogue' }, LIBRARY);
    expect(sheet.classes!.map((c) => c.name)).toEqual(['Fighter', 'Cleric']);
    expect(features(sheet)).toEqual(expect.arrayContaining(['Second Wind', 'Spellcasting', 'Divine Domain']));
    expect(features(sheet)).not.toContain('Sneak Attack');
    expect(sheet.savingThrows).toEqual(two.savingThrows);
    expect(open.some((o) => o.kind === 'skills' || o.kind === 'gear')).toBe(false);
    expect(sheet.levelUps).toMatchObject([{ className: 'Cleric', classLevel: 1, level: 4 }]);
  });
});

describe('levels on record', () => {
  const climbed = () => {
    let sheet = build('Fighter', 2);
    sheet = gain(sheet, 'Fighter', { subclass: sub('Fighter'), hp: { roll: 9 } });
    sheet = gain(sheet, 'Fighter', { asi: { constitution: 2 } });
    return gain(sheet, 'Fighter', { hp: { roll: 2 } });
  };

  it('Remove level takes the new class’s levels back one by one', () => {
    const { sheet, rows } = planChange(climbed(), toClass('Wizard', { spells: [{ name: 'Fire Bolt', level: 0 }, { name: 'Magic Missile', level: 1 }, { name: 'Fireball', level: 3 }] }), LIBRARY);
    expect(sheet.levelUps!.map((e) => [e.className, e.classLevel, e.hpRoll])).toEqual([['Wizard', 3, undefined], ['Wizard', 4, undefined], ['Wizard', 5, undefined]]);
    expect(rows.filter((r) => r.what === 'hitPointRoll')).toEqual([{ group: 'taken', what: 'hitPointRoll', name: 'Fighter 3', from: 9, to: 4 }, { group: 'taken', what: 'hitPointRoll', name: 'Fighter 5', from: 2, to: 4 }]);
    const like = (level: number, over: Partial<BuilderState> = {}) => build('Wizard', level, { classSkills: [], ...over });
    const raised = { improvements: { 4: { mode: 'one' as const, abilities: ['constitution' as const], feat: null } } };
    expect(sheet.hp!.maximum).toBe(like(5, raised).hp!.maximum);
    const four = undoLastLevelUp(sheet)!;
    expect(four.kept).toEqual([]);
    expect(four.sheet).toMatchObject({ level: 4, class: 'Wizard', classes: [{ name: 'Wizard', level: 4 }], hp: { maximum: like(4, raised).hp!.maximum }, hitDice: [{ class: 'Wizard', die: 'd6', maximum: 4 }] });
    expect(four.sheet.spellcasting!.spells!.map((s) => s.name)).toEqual(['Fire Bolt', 'Magic Missile']);
    expect(four.sheet.spellcasting!.slots![3].total).toBe(0);
    const three = undoLastLevelUp(four.sheet)!;
    expect(three.sheet.stats.constitution.score).toBe(like(3).stats.constitution.score);
    const two = undoLastLevelUp(three.sheet)!;
    expect(two.sheet.hp).toEqual(like(2).hp);
    expect(features(two.sheet).sort()).toEqual(features(like(2)).sort());
    expect(two.sheet.levelUps).toBeUndefined();
  });

  it('Remove level works after another species too, and a level of the class that stayed', () => {
    const before = gain(climbed(), 'Rogue');
    const { sheet } = planChange(before, toSpecies('Dwarf', 'Hill Dwarf'), LIBRARY);
    const undone = undoLastLevelUp(sheet)!;
    expect(undone.kept).toEqual([]);
    const other = planChange(undoLastLevelUp(before)!.sheet, toSpecies('Dwarf', 'Hill Dwarf'), LIBRARY).sheet;
    expect(undone.sheet.hp).toEqual(other.hp);
    expect(undone.sheet.stats).toEqual(other.stats);
    expect(features(undone.sheet).sort()).toEqual(features(other).sort());
    expect(boxes(undone.sheet)).toEqual(boxes(other));
  });

  it('each SRD class climbed to 8 beside another, changed in every way, is taken back to its first level', () => {
    SRD_CLASSES.forEach((from, i) => {
      const [to, other] = [SRD_CLASSES[(i + 3) % 12], SRD_CLASSES[(i + 6) % 12]];
      let sheet = build(from.name, 1);
      for (let n = 2; n <= 5; n++) sheet = gain(sheet, from.name, { ...(n >= from.progression.subclassLevel && { subclass: sub(from.name) }), ...(n === 4 && { asi: { constitution: 1, wisdom: 1 } }), hp: n % 2 ? 'average' : { roll: 3 } });
      for (let n = 1; n <= 3; n++) sheet = gain(sheet, other.name, n >= other.progression.subclassLevel ? { subclass: sub(other.name) } : {});
      const changes: OriginChange[] = [toClass(to.name), { ...toClass(to.name), of: other.name }, toSpecies('Dwarf', 'Hill Dwarf'), { what: 'background', state: { background: { name: 'Scout' } } }];
      for (const change of changes) {
        let now = planChange(sheet, change, LIBRARY).sheet;
        for (let left = now.levelUps!.length; left > 0; left--) {
          const undone = undoLastLevelUp(now)!;
          expect(undone.kept, `${from.name}, ${JSON.stringify(change)}`).toEqual([]);
          now = undone.sheet;
        }
        if (change.what !== 'class' || change.of) continue;
        const like = build(to.name, 1, { classSkills: [], grantPicks: {} });
        expect([features(now).sort(), now.hp, now.stats, now.hitDice]).toEqual([features(like).sort(), like.hp, like.stats, like.hitDice]);
      }
    });
  }, 60_000);

  it('a class begun on record leaves with its levels', () => {
    const before = gain(gain(build('Fighter', 2), 'Wizard'), 'Wizard', { subclass: sub('Wizard') });
    const { sheet } = planChange(before, { ...toClass('Cleric'), of: 'Wizard' }, LIBRARY);
    const back = undoLastLevelUp(undoLastLevelUp(sheet)!.sheet)!.sheet;
    expect(plain({ ...back, spellcasting: undefined })).toEqual(plain({ ...build('Fighter', 2), spellcasting: undefined }));
  });
});

describe('another species', () => {
  it('moves the scores, hit points, speed, sight, languages and traits', () => {
    const elf = build('Fighter', 5);
    const { sheet, open } = planChange(elf, toSpecies('Dwarf', 'Hill Dwarf'), LIBRARY);
    const like = build('Fighter', 5, { species: { name: 'Dwarf', id: 'dwarf', subspecies: 'Hill Dwarf' }, languages: ['Dwarvish', 'Giant'] });
    expect(sheet).toMatchObject({ race: 'Hill Dwarf', speed: 25, baseSpeed: 25, darkvisionFeet: 60 });
    expect(sheet.stats).toEqual(like.stats);
    expect(sheet.scoreParts).toEqual(like.scoreParts);
    expect(sheet.hp).toEqual(like.hp);
    expect(features(sheet)).toEqual(features(like));
    expect(skilled(sheet)).not.toContain('perception');
    expect(boxes(sheet).languages).toEqual(['common', 'dwarvish', 'giant']);
    expect(open.find((o) => o.kind === 'grant')).toMatchObject({ offer: { what: 'tool', count: 1 }, left: 1 });
  });

  it('there and back is the sheet before', () => {
    const before = build('Rogue', 5);
    const there = planChange(before, toSpecies('Half-Orc'), LIBRARY).sheet;
    const { species, languages, grantPicks, lessons } = storedState(before, LIBRARY);
    expect(plain(planChange(there, { what: 'species', state: { species, languages, grantPicks, lessons } }, LIBRARY).sheet)).toEqual(plain(before));
  });

  it('a subspecies alone leaves the species’ own', () => {
    const high = build('Fighter', 1);
    const { sheet, rows } = planChange(high, toSpecies('Elf'), LIBRARY);
    expect(sheet.race).toBe('Elf');
    expect(features(sheet)).toEqual(expect.arrayContaining(['Keen Senses', 'Trance']));
    expect(features(sheet)).not.toContain('Elf Weapon Training');
    expect(sheet.stats.intelligence.score).toBe(high.stats.intelligence.score - 1);
    expect(named(rows, 'taken', 'languages')).toEqual(['Draconic']);
    const { species, languages, grantPicks, lessons } = storedState(high, LIBRARY);
    expect(plain(planChange(sheet, { what: 'species', state: { species, languages, grantPicks, lessons } }, LIBRARY).sheet)).toEqual(plain(high));
  });

  it('asks a half-elf for the scores, skills and language', () => {
    const { open, sheet } = planChange(build('Fighter', 1), toSpecies('Half-Elf', undefined, { speciesChoices: ['strength'] }), LIBRARY);
    expect(open.map((o) => [o.kind, o.left])).toEqual(expect.arrayContaining([['abilities', 1], ['skills', 2], ['languages', 1]]));
    expect(sheet.scoreParts!.strength!.bonuses).toMatchObject([{ kind: 'race', source: 'Half-Elf', amount: 1 }]);
  });

  it('a skill the background gives as well stays, and another is offered where both give it', () => {
    const scout = build('Fighter', 1, { background: { name: 'Scout', id: 'scout' }, species: { name: 'Half-Orc', id: 'half-orc' }, languages: [] });
    const { sheet, open } = planChange(scout, toSpecies('Elf', 'High Elf'), LIBRARY);
    expect(open.some((o) => o.kind === 'grant' && o.offer.instead === 'Perception')).toBe(true);
    const back = planChange(sheet, toSpecies('Half-Orc'), LIBRARY).sheet;
    expect(back.skills!.perception.proficient).toBe(true);
  });
});

describe('another background', () => {
  it('trades its skills, tools, languages, feature and gear', () => {
    const { sheet, open } = planChange(build('Fighter', 3), { what: 'background', state: { background: { name: 'Scout' } } }, LIBRARY);
    expect(sheet.background).toBe('Scout');
    expect(features(sheet)).toContain('Known Paths');
    expect(features(sheet)).not.toContain('Shelter of the Faithful');
    expect(skilled(sheet)).toEqual(expect.arrayContaining(['perception', 'survival']));
    expect(skilled(sheet)).not.toContain('religion');
    expect(boxes(sheet)).toMatchObject({ tools: ["navigator's tools"], languages: ['common', 'draconic', 'elvish', 'goblin'] });
    expect(sheet.inventory!.map((i) => i.name)).toEqual(expect.arrayContaining(['Spyglass', 'Chain mail']));
    expect(sheet.inventory!.map((i) => i.name)).not.toContain('Vestments');
    expect(sheet.currency).toEqual(build('Fighter', 3).currency);
    expect(open.some((o) => o.kind === 'grant' && o.offer.instead === 'Perception')).toBe(true);
  });
});

describe('a sheet from before the record', () => {
  it('reads the class’s skills off what no other origin explains', () => {
    const { sheet } = planChange(older(build('Fighter', 5)), toClass('Wizard'), LIBRARY);
    expect(skilled(sheet)).toEqual(['insight', 'perception', 'religion']);
  });

  it('keeps skills it cannot tell from the person’s own, and says so', () => {
    const made = older(build('Fighter', 5));
    const more = { ...made, skills: { ...made.skills!, survival: { ...made.skills!.survival, proficient: true } } };
    const { rows, sheet } = planChange(more, toClass('Wizard'), LIBRARY);
    expect(rows.filter((r) => r.why === 'unsure').map((r) => r.name).sort()).toEqual(['Acrobatics', 'Animal Handling', 'Fighter 4', 'Survival']);
    expect(sheet.skills!.survival.proficient).toBe(true);
  });

  it('knows features without an origin by their names', () => {
    const made = older(build('Fighter', 5));
    const bare = { ...made, featuresAndTraits: features(made) };
    const { sheet } = planChange(bare, toClass('Wizard'), LIBRARY);
    expect(features(sheet)).not.toContain('Second Wind');
    expect(features(sheet)).toEqual(expect.arrayContaining(['Keen Senses', 'Arcane Recovery']));
  });

  it('takes the species’ fixed bonuses off a score that does not say what it is made of', () => {
    const { scoreParts: _parts, ...made } = older(build('Fighter', 1));
    const { sheet, rows } = planChange(made as Sheet, { what: 'species', state: { species: { name: 'Half-Orc' } } }, LIBRARY);
    expect(sheet.stats.dexterity.score).toBe(made.stats.dexterity.score - 2);
    expect(sheet.stats.strength.score).toBe(made.stats.strength.score + 2);
    expect(rows.find((r) => r.what === 'score' && r.name === 'Dexterity')).toMatchObject({ why: 'assumed' });
  });

  it.each(['High Elf', 'Elf (High Elf)', 'Elf, High Elf', 'High Elf Elf'])('reads the subspecies out of "%s"', (race) => {
    expect(storedState({ ...older(build('Fighter', 1)), race }, LIBRARY).species).toMatchObject({ name: 'Elf', subspecies: 'High Elf' });
  });
});

describe('what the person made their own, and what nobody can tell', () => {
  const longsword: Partial<BuilderState> = { weaponPicks: { '1:A martial weapon and a shield': [{ name: 'Longsword', quantity: 1 }] } };
  const item = (over: object) => ({ id: 'ls', name: 'Longsword', source: 'srd', gameSystem: null, campaignId: null, kind: 'weapon', subtype: 'Martial melee weapon', rarity: null, requiresAttunement: false, attunementNote: null, costCp: 1500, weightLb: 3, damage: '1d8 slashing', properties: ['Versatile (1d10)'], armorClass: null, strengthReq: null, bonus: null, stealthDisadvantage: false, hidden: false, baseItemId: null, updatedAt: '2027-01-01', ...over }) as unknown as NonNullable<ChangeLibrary['items']>[number];
  const withRow = (sheet: Sheet, name: string, over: object): Sheet => ({ ...sheet, inventory: sheet.inventory!.map((i) => (i.name === name ? { ...i, ...over } : i)) });
  const left = (sheet: Sheet, library = LIBRARY) => planChange(sheet, toClass('Wizard', {}, null), library).sheet.inventory!.map((i) => i.name);

  it.each<[string, string, object]>([
    ['a bonus', 'Longsword', { bonus: 1 }], ['armor’s bonus', 'Chain mail', { armor: { kind: 'heavy', base: 16, strengthReq: 13, stealthDisadvantage: true, bonus: 2 } }], ['a bonus to Armor Class', 'Longsword', { acBonus: 1 }],
    ['charges', 'Longsword', { charges: { max: 3, used: 0, recharge: 'dawn' } }], ['a rarity', 'Longsword', { rarity: 'rare' }], ['spells', 'Longsword', { itemSpells: { spells: [{ name: 'Light' }] } }],
    ['being the chosen weapon', 'Longsword', { chosenWeapon: true }], ['its own damage', 'Longsword', { damage: '2d6 slashing' }], ['another armor value', 'Chain mail', { armor: { kind: 'heavy', base: 18 } }],
  ])('starting gear with %s stays', (_what, name, over) => {
    const fighter = build('Fighter', 1, longsword);
    expect(left(fighter)).not.toContain(name);
    expect(left(withRow(fighter, name, over))).toContain(name);
  });

  it('a linked row goes while it is as its item, and stays once it differs', () => {
    const library = { ...LIBRARY, items: [item({})] };
    const linked = withRow(build('Fighter', 1, longsword), 'Longsword', { libraryItemId: 'ls', kind: 'weapon', subtype: 'Martial melee weapon', damage: '1d8 slashing', properties: ['Versatile (1d10)'], weight: 3, value: 15 });
    expect(left(linked, library)).not.toContain('Longsword');
    expect(left(withRow(linked, 'Longsword', { damage: '1d10 slashing' }), library)).toContain('Longsword');
  });

  it('what the library’s item has itself is no improvement; where the library changed since, it stays as unsure', () => {
    const fine = [item({ bonus: 1, rarity: 'uncommon' })];
    const row = { libraryItemId: 'ls', libraryAppliedId: 'ls', librarySyncedAt: '2027-01-01', kind: 'weapon', damage: '1d8 slashing', bonus: 1, rarity: 'uncommon' };
    const linked = withRow(build('Fighter', 1, longsword), 'Longsword', row);
    expect(left(linked, { ...LIBRARY, items: fine })).not.toContain('Longsword');
    const why = (sheet: Sheet, items: ChangeLibrary['items']) => planChange(sheet, toClass('Wizard', {}, null), { ...LIBRARY, items }).rows.find((r) => r.what === 'item' && r.name === 'Longsword');
    expect(why(withRow(linked, 'Longsword', { damage: '2d6 slashing' }), fine)).toMatchObject({ group: 'kept', why: 'own' });
    expect(why(linked, [item({ bonus: 2, rarity: 'uncommon', updatedAt: '2027-02-01' })])).toMatchObject({ group: 'kept', why: 'unsure' });
  });

  it.each([['gone', []], ['not passed', undefined]])('a linked weapon whose item is %s goes as the SRD has it, and stays as unsure with numbers of its own', (_what, items) => {
    const linked = (damage: string) => withRow(build('Fighter', 1, longsword), 'Longsword', { libraryItemId: 'ls', kind: 'weapon', subtype: 'Martial melee weapon', damage, properties: ['Versatile (1d10)'] });
    const rows = (damage: string) => planChange(linked(damage), toClass('Wizard', {}, null), { ...LIBRARY, items }).rows.filter((r) => r.what === 'item' && r.name === 'Longsword');
    expect(rows('1d8 slashing')).toEqual([{ group: 'taken', what: 'item', name: 'Longsword' }]);
    expect(rows('2d8 slashing')).toEqual([{ group: 'kept', what: 'item', name: 'Longsword', why: 'unsure' }]);
  });

  it('of an improved and a plain one the plain one goes', () => {
    const fighter = build('Fighter', 1, longsword);
    const two = { ...fighter, inventory: [{ name: 'Longsword', quantity: 1, bonus: 1 }, ...fighter.inventory!] };
    expect(planChange(two, toClass('Wizard', {}, null), LIBRARY).sheet.inventory!.filter((i) => i.name === 'Longsword')).toEqual([{ name: 'Longsword', quantity: 1, bonus: 1 }]);
  });

  it('an attack keeps its numbers when its weapon goes, the others follow their rows', () => {
    const fighter = build('Fighter', 1, longsword);
    const made = { ...fighter, inventory: [...fighter.inventory!, { name: 'Old club', quantity: 1 }] };
    const at = (name: string) => made.inventory.findIndex((i) => i.name === name);
    const attack = (name: string) => ({ name, attackBonus: 5, derivedFrom: { inventoryIndex: at(name), libraryItemId: name }, mode: 'manual' as const });
    const { sheet, rows } = planChange({ ...made, attacks: [attack('Longsword'), attack('Old club')] }, toClass('Wizard', {}, null), LIBRARY);
    expect(sheet.attacks![0]).toEqual({ name: 'Longsword', attackBonus: 5, mode: 'manual' });
    expect(sheet.inventory![sheet.attacks![1].derivedFrom!.inventoryIndex!].name).toBe('Old club');
    expect(rows).toContainEqual({ group: 'kept', what: 'attack', name: 'Longsword', why: 'own' });
  });

  const without = (name: string): ChangeLibrary => ({ ...LIBRARY, classes: SRD_CLASSES.filter((c) => c.name !== name) });
  const totals = (sheet: Sheet) => Object.values(sheet.spellcasting!.slots!).map((s) => s.total);

  it('an old class the library lacks: its slots go by the classes that are known, its saves stay as unsure', () => {
    const { sheet, rows } = planChange(build('Wizard', 5), toClass('Fighter'), without('Wizard'));
    expect(totals(sheet).every((n) => n === 0)).toBe(true);
    expect(rows.filter((r) => r.what === 'save' && r.group === 'kept')).toEqual([{ group: 'kept', what: 'save', name: 'Intelligence', why: 'unsure' }, { group: 'kept', what: 'save', name: 'Wisdom', why: 'unsure' }]);
  });

  it('slots stay, with a row, where another class is missing or they are typed', () => {
    const two = gain(build('Wizard', 3), 'Cleric');
    const missing = planChange(two, { ...toClass('Fighter'), of: 'Wizard' }, without('Cleric'));
    expect(totals(missing.sheet)).toEqual(totals(two));
    expect(missing.rows).toContainEqual({ group: 'kept', what: 'slots', name: 'Spell slots', why: 'unsure' });
    const typed = { ...build('Wizard', 3), slotsMode: 'manual' as const };
    const kept = planChange(typed, toClass('Fighter'), LIBRARY);
    expect(totals(kept.sheet)).toEqual(totals(typed));
    expect(kept.rows).toContainEqual({ group: 'kept', what: 'slots', name: 'Spell slots', why: 'own' });
    // None typed, and a class that would give some.
    expect(planChange({ ...build('Fighter', 3), slotsMode: 'manual' }, toClass('Wizard'), LIBRARY).rows).toContainEqual({ group: 'kept', what: 'slots', name: 'Spell slots', why: 'own' });
  });

  it('a species the library lacks leaves its bonuses in an older sheet’s scores, and says so', () => {
    const { scoreParts: _parts, ...made } = older(build('Fighter', 1));
    const { rows } = planChange({ ...made, race: 'Star Child' } as Sheet, toSpecies('Half-Orc'), LIBRARY);
    expect(rows).toContainEqual({ group: 'kept', what: 'score', name: 'Bonuses of Star Child', why: 'unsure' });
  });
});

describe('what a feat of the new origin lets pick', () => {
  const mappings = [
    { kind: 'feat', owner: 'Handy', name: 'Handy', mapping: { grants: [{ what: 'skill', pick: { count: 3 } }] } },
    { kind: 'feat', owner: 'Hedge Study', name: 'Hedge Study', mapping: { learn: { pick: { count: 1, level: 0, list: 'wizard' } } } },
  ] as unknown as NonNullable<ChangeLibrary['mappings']>;
  const wanderer = (name: string, feat: string) => ({ ...SRD_BACKGROUNDS[0], id: name, name, data: { ...SRD_BACKGROUNDS[0].data, feat, languageChoices: 0 } });
  const library: ChangeLibrary = {
    ...LIBRARY, mappings, backgrounds: [...SRD_BACKGROUNDS, wanderer('Tinker', 'Handy'), wanderer('Hedge Scholar', 'Hedge Study')],
    species: [...SRD_SPECIES, { ...SRD_SPECIES.find((s) => s.name === 'Human')!, id: 'free', name: 'Free Folk', data: { ...SRD_SPECIES.find((s) => s.name === 'Human')!.data, abilityBonuses: [], languageChoices: 0, featChoices: 1 } }],
  };
  const to = (name: string, more: Partial<BuilderState> = {}): OriginChange => ({ what: 'background', state: { background: { name }, ...more } });

  it('is asked for, written, kept on record and taken away with it', () => {
    const before = build('Fighter', 1);
    const offer = planChange(before, to('Tinker'), library).open.find((o) => o.kind === 'grant');
    expect(offer).toMatchObject({ left: 3, offer: { what: 'skill', count: 3 } });
    const id = offer!.kind === 'grant' ? offer!.offer.id : '';
    const made = planChange(before, to('Tinker', { grantPicks: { [id]: ['Arcana', 'History', 'Stealth'] } }), library);
    expect(skilled(made.sheet)).toEqual(expect.arrayContaining(['arcana', 'history', 'stealth']));
    expect(made.sheet.originPicks).toContainEqual({ id, names: ['Arcana', 'History', 'Stealth'] });
    const gone = planChange(made.sheet, to('Acolyte'), library).sheet;
    expect(skilled(gone)).toEqual(skilled(before));
    expect(gone.originPicks!.some((p) => p.id.startsWith('feat:'))).toBe(false);
  });

  it('a lesson of spells the same way, and for a species’ feat', () => {
    const before = build('Fighter', 1);
    const first = planChange(before, to('Hedge Scholar'), library).open.find((o) => o.kind === 'lesson');
    expect(first).toMatchObject({ field: 'lessons', left: 1 });
    const key = first!.kind === 'lesson' ? first!.lesson.key : '';
    const { sheet } = planChange(before, to('Hedge Scholar', { lessons: { [key]: { spells: [{ name: 'Light', level: 0 }] } } }), library);
    expect(sheet.spellcasting!.spells!.map((s) => s.name)).toEqual(['Light']);
    expect(sheet.originPicks).toContainEqual({ id: `lesson:${key.toLowerCase()}`, names: ['Light'] });
    const gone = planChange(sheet, to('Acolyte'), library).sheet;
    expect(gone.spellcasting!.spells).toEqual([]);
    expect(gone.originPicks!.some((p) => p.id.startsWith('lesson:hedge'))).toBe(false);
    const folk = planChange(before, toSpecies('Free Folk', undefined, { speciesFeats: [{ name: 'Handy' }] }), library);
    expect(folk.open).toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'grant', left: 3 })]));
  });
});

describe('a tool held twice since a class change', () => {
  const library: ChangeLibrary = { ...LIBRARY, backgrounds: [...SRD_BACKGROUNDS, { ...SRD_BACKGROUNDS[0], id: 'lock', name: 'Locksmith', data: { ...SRD_BACKGROUNDS[0].data, tools: ["Thieves' tools"] } }] };
  const smith = () => planChange(build('Fighter', 1), { what: 'background', state: { background: { name: 'Locksmith' } } }, library).sheet;

  it('offers another, writes it, and takes it back with the class', () => {
    const before = smith();
    const offer = planChange(before, toClass('Rogue', {}, null), library).open.flatMap((o) => (o.kind === 'grant' && o.offer.instead ? [o.offer] : []));
    expect(offer).toMatchObject([{ what: 'tool', instead: "Thieves' tools", count: 1 }]);
    const { sheet } = planChange(before, toClass('Rogue', { grantPicks: { [offer[0].id]: ['Disguise kit'] } }, null), library);
    expect(boxes(sheet).tools).toEqual(['disguise kit', "thieves' tools"]);
    expect(sheet.originPicks).toContainEqual({ id: offer[0].id, names: ['Disguise kit'] });
    const back = planChange(sheet, toClass('Fighter', {}, null), library).sheet;
    expect(boxes(back).tools).toEqual(["thieves' tools"]);
    expect(back.originPicks!.some((p) => p.id === offer[0].id)).toBe(false);
  });

  it('one that stood before the change is not asked again', () => {
    const rogue = planChange(smith(), toClass('Rogue', {}, null), library).sheet;
    const open = planChange(rogue, toSpecies('Human'), library).open;
    expect(open.some((o) => o.kind === 'grant' && o.offer.instead)).toBe(false);
  });
});

describe('bonuses placed by Custom origin', () => {
  const made = () => build('Fighter', 1, { customOrigin: { strength: 2, constitution: 1 } });

  it('have a name of their own and stay with another species, whose own do not come beside them', () => {
    const before = made();
    expect(before.scoreParts!.strength!.bonuses).toEqual([{ kind: 'own', source: 'Custom origin', what: 'Ability Score Increase', amount: 2 }]);
    const { sheet, open } = planChange(before, toSpecies('Half-Elf'), LIBRARY);
    expect(planChange(before, toSpecies('Half-Elf'), LIBRARY).rows).toContainEqual({ group: 'kept', what: 'score', name: 'Custom origin', why: 'own' });
    expect(sheet.stats).toEqual(before.stats);
    expect(sheet.scoreParts).toEqual(before.scoreParts);
    expect(open.some((o) => o.kind === 'abilities')).toBe(false);
    // Switched off, they make room for the species' own.
    const off = planChange(before, toSpecies('Half-Orc', undefined, { customOrigin: null }), LIBRARY).sheet;
    expect(off.scoreParts!.strength!.bonuses).toMatchObject([{ kind: 'race', source: 'Half-Orc', amount: 2 }]);
    expect(off.stats.strength.score).toBe(before.stats.strength.score);
  });

  it('under the species’ name, as older sheets have them, they stay and a row says so', () => {
    const before = made();
    const named = Object.fromEntries(Object.entries(before.scoreParts!).map(([a, p]) => [a, { ...p, bonuses: p!.bonuses.map((b) => ({ ...b, kind: 'race' as const, source: 'High Elf' })) }]));
    const { sheet, rows } = planChange({ ...older(before), scoreParts: named }, toSpecies('Half-Orc'), LIBRARY);
    expect(sheet.stats).toEqual(before.stats);
    expect(rows).toContainEqual({ group: 'kept', what: 'score', name: 'Custom origin', why: 'unsure' });
  });

  it('a species’ bonuses are none, with its name typed over or the library corrected since', () => {
    const { scoreParts: _parts, ...bare } = build('Fighter', 1, { species: { name: 'Half-Orc', id: 'half-orc' }, languages: [] });
    const elf = build('Fighter', 1);
    for (const sheet of [{ ...older(elf), race: 'Hill Dwarf' }, { ...elf, race: 'Hill Dwarf' }]) {
      const orc = planChange(sheet, toSpecies('Half-Orc'), LIBRARY).sheet;
      expect([orc.stats.dexterity.score, orc.stats.intelligence.score, orc.stats.strength.score]).toEqual([bare.stats.dexterity.score, bare.stats.intelligence.score, bare.stats.strength.score]);
    }
    const corrected = { ...LIBRARY, species: SRD_SPECIES.map((s) => (s.name === 'Elf' ? { ...s, data: { ...s.data, abilityBonuses: [{ ability: 'wisdom' as const, value: 2 }] } } : s)) };
    expect(planChange(elf, toSpecies('Half-Orc'), corrected).sheet.stats).toEqual(bare.stats);
  });
});

it('a new improvement counts from the score as it is, the species’ bonus once', () => {
  const wizard = build('Wizard', 6, { species: { name: 'Tiefling', id: 'tiefling' }, languages: [], base: { strength: 10, dexterity: 10, constitution: 10, intelligence: 17, wisdom: 10, charisma: 10 } });
  const { sheet } = planChange(wizard, toClass('Fighter', { improvements: { 6: { mode: 'one', abilities: ['intelligence'], feat: null } } }), LIBRARY);
  expect([wizard.stats.intelligence.score, sheet.stats.intelligence.score]).toEqual([18, 20]);
});

it('a book’s text never reaches the sheet with a new class', () => {
  const library = { ...LIBRARY, classes: [...SRD_CLASSES, { ...cls('Monk'), name: 'Lamplighter', source: 'custom:book', id: 'lamp', featureTexts: { 'Martial Arts': 'The text of the book.' } } as typeof SRD_CLASSES[number]] };
  const { sheet } = planChange(build('Fighter', 1), toClass('Lamplighter', {}, null), library);
  expect(JSON.stringify(sheet)).not.toContain('The text of the book.');
  expect(JSON.stringify(sheet)).toContain(featureDescription({ ...cls('Monk'), name: 'Lamplighter', source: 'custom:book' }, 'Martial Arts'));
});

describe('the new class’s hit dice', () => {
  it('a level on record keeps its roll, the others only move the hit points', () => {
    // Levels 1 and 2 from the creator, 3 and 4 gained.
    const fighter = gain(gain(build('Fighter', 2), 'Fighter', { subclass: sub('Fighter') }), 'Fighter', { asi: { strength: 2 } });
    const { sheet } = planChange(fighter, toClass('Wizard'), LIBRARY);
    expect(hitDieLevels(sheet, 'Wizard')).toEqual([2, 3, 4]);
    const made = withHitDieRolls(sheet, 'Wizard', { 2: 6, 3: 1, 4: 5 });
    // The average of a d6 is 4.
    expect(made.loose).toBe(2);
    expect(made.sheet.hp).toMatchObject({ maximum: sheet.hp!.maximum + 2 - 3 + 1, current: sheet.hp!.current + 2 - 3 + 1 });
    expect(recordedRolls(made.sheet, 'Wizard')).toEqual({ 3: 1, 4: 5 });
    const undone = undoLastLevelUp(made.sheet)!;
    expect(undone.kept.filter((path) => path.startsWith('hp'))).toEqual([]);
    expect(undone.sheet.hp!.maximum).toBe(undoLastLevelUp(sheet)!.sheet.hp!.maximum + 2 - 3);
    expect(undoLastLevelUp(undone.sheet)!.sheet.hp!.maximum).toBe(undoLastLevelUp(undoLastLevelUp(sheet)!.sheet)!.sheet.hp!.maximum + 2);
  });
  it('a class taken later has its first level rolled too', () => {
    const both = gain(build('Fighter', 2), 'Rogue');
    expect(hitDieLevels(both, 'Rogue')).toEqual([1]);
    expect(hitDieLevels(both, 'Fighter')).toEqual([2]);
  });
});

describe('the picks a screen hands in', () => {
  const sheet = build('Fighter', 3);
  const stored = storedState(sheet, LIBRARY);
  const rogue = { cls: { name: 'Rogue', level: 3, hitDie: 8 }, classSkills: [], spells: [] };
  it('hold nothing that is no part of the change', () => {
    expect(addedPick('species', stored, {}, { species: { name: 'Human' }, customOrigin: null, gold: 5 })).toEqual({ species: { name: 'Human' } });
  });
  it('the one the sheet has is no change, and another one starts anew', () => {
    const picks = addedPick('class', stored, addedPick('class', stored, {}, rogue), { classSkills: ['Stealth'] });
    expect(picks).toEqual({ ...rogue, classSkills: ['Stealth'] });
    expect(addedPick('class', stored, picks, { cls: { name: 'Fighter', level: 3, hitDie: 10 } })).toEqual({});
    expect(addedPick('class', stored, picks, { cls: { name: 'Bard', level: 3, hitDie: 8 } })).toEqual({ cls: { name: 'Bard', level: 3, hitDie: 8 } });
    // Its subclass alone.
    expect(addedPick('class', stored, {}, { cls: { ...stored.cls!, subclass: 'Another' } })).toMatchObject({ cls: { subclass: 'Another' } });
  });
});

describe('undo', () => {
  it('brings the class back with what was rolled, also after hit points changed', () => {
    const fighter = gain(gain(build('Fighter', 2), 'Fighter', { subclass: sub('Fighter'), hp: { roll: 9 } }), 'Fighter', { asi: { strength: 2 } });
    const made = withHitDieRolls(planChange(fighter, toClass('Wizard'), LIBRARY).sheet, 'Wizard', { 2: 6, 3: 1 });
    const hurt = { ...made.sheet, hp: { ...made.sheet.hp!, current: made.sheet.hp!.maximum - 3 } };
    const back = changeBack(hurt, fighter, { what: 'class', now: 'Wizard', loose: made.loose }, LIBRARY);
    expect(back.hp).toMatchObject({ maximum: fighter.hp!.maximum, current: fighter.hp!.maximum - 3 });
    expect(recordedRolls(back, 'Fighter')).toEqual({ 3: 9 });
    expect(features(back).sort()).toEqual(features(fighter).sort());
    expect(back.stats).toEqual(fighter.stats);
  });
  it('brings back an improvement the other class has no level for', () => {
    const fighter = build('Fighter', 6, { improvements: { 4: { mode: 'one', abilities: ['strength'], feat: null }, 6: { mode: 'one', abilities: ['dexterity'], feat: null } } });
    const rogue = planChange(fighter, toClass('Rogue'), LIBRARY).sheet;
    expect(rogue.stats).not.toEqual(fighter.stats);
    expect(changeBack(rogue, fighter, { what: 'class', now: 'Rogue' }, LIBRARY).stats).toEqual(fighter.stats);
  });
  it('a Custom origin stays through a change and back', () => {
    const custom = build('Fighter', 1, { customOrigin: { charisma: 2, wisdom: 1 } });
    const orc = planChange(custom, toSpecies('Half-Orc'), LIBRARY).sheet;
    expect(orc.stats).toEqual(custom.stats);
    expect(changeBack(orc, custom, { what: 'species', now: 'Half-Orc' }, LIBRARY).stats).toEqual(custom.stats);
  });

  // ── The gear, after any later save ──
  const armed = (over: Partial<Sheet> = {}) => ({ ...build('Fighter', 5, { weaponPicks: { '1:A martial weapon and a shield': [{ name: 'Longsword', quantity: 1 }] } }), ...over }) as Sheet;
  const undone = (before: Sheet, later: (sheet: Sheet) => Sheet = (s) => s, more: Partial<OriginChange> = {}) => {
    const plan = planChange(before, { ...toClass('Wizard'), ...more }, LIBRARY);
    const hurt = { ...plan.sheet, hp: { ...plan.sheet.hp!, current: 1 } };
    return changeBack(later(hurt), before, { what: 'class', now: 'Wizard', took: plan.took }, LIBRARY);
  };
  const pack = (sheet: Sheet) => sheet.inventory!.map((i) => [i.name, i.quantity, !!i.equipped]);
  const without = (sheet: Sheet, name: string): Sheet => ({ ...sheet, inventory: sheet.inventory!.filter((i) => i.name !== name) });
  it('gives back the gear the change took and takes the new one’s', () => {
    const before = armed();
    expect(before.inventory!.map((i) => i.name)).toEqual(expect.arrayContaining(['Chain mail', 'Longsword', 'Shield']));
    const back = undone(before);
    expect(back.inventory).toEqual(before.inventory);
    expect(back.originPicks!.find((p) => p.id === 'class:fighter:gear')).toEqual(before.originPicks!.find((p) => p.id === 'class:fighter:gear'));
  });
  it('leaves gear that was kept as it is, once', () => {
    const before = armed();
    const back = undone(before, undefined, { keepGear: true });
    expect(pack(back)).toEqual(pack(before));
    expect(back.originPicks!.find((p) => p.id === 'class:fighter:gear')).toEqual(before.originPicks!.find((p) => p.id === 'class:fighter:gear'));
    // Kept and sold after: sold it stays.
    expect(pack(undone(before, (s) => without(s, 'Chain mail'), { keepGear: true }))).toEqual(pack(without(before, 'Chain mail')));
  });
  it('does not bring back what was sold before the change', () => {
    const before = without(armed(), 'Chain mail');
    expect(pack(undone(before))).toEqual(pack(before));
  });
  it('new gear sold after the change is no matter, and its gold stays', () => {
    const before = armed();
    const back = undone(before, (s) => ({ ...without(s, 'Spellbook'), currency: { ...s.currency!, gp: 25 } }));
    expect(pack(back)).toEqual(pack(before));
    expect(back.currency!.gp).toBe(25);
  });
  it('leaves what was picked up meanwhile, and takes what is left of the new gear used up', () => {
    const before = armed();
    const found = { name: 'Silver key', quantity: 1 };
    expect(pack(undone(before, (s) => ({ ...s, inventory: [...s.inventory!, found] })))).toEqual([...pack(before), ['Silver key', 1, false]]);
    // One of two left of a stack, and a piece the person made their own.
    const wizard = build('Wizard', 5), archer = { ...toClass('Fighter', { equipmentChoices: [1, 0, 0, 0] }) };
    const plan = planChange(wizard, archer, LIBRARY);
    const shot = { ...plan.sheet, inventory: plan.sheet.inventory!.map((i) => (/arrow/i.test(i.name) ? { ...i, quantity: 3 } : i.name === 'Shield' ? { ...i, notes: 'Painted with a lily' } : i)) };
    const back = changeBack(shot, wizard, { what: 'class', now: 'Fighter', took: plan.took }, LIBRARY);
    expect(pack(back).filter(([n]) => n !== 'Shield')).toEqual(pack(wizard));
    expect(pack(back).filter(([n]) => n === 'Shield')).toHaveLength(1);
  });
  it('a stack it took a part of is one stack again', () => {
    const made = build('Fighter', 5, { equipmentChoices: [1, 0, 0, 0] });
    const before = { ...made, inventory: made.inventory!.map((i) => (/arrow/i.test(i.name) ? { ...i, quantity: 30 } : i)) };
    expect(before.inventory.some((i) => i.quantity === 30)).toBe(true);
    expect(pack(undone(before)).sort()).toEqual(pack(before).sort());
  });
  it('an attack of a weapon that comes back is that weapon’s again', () => {
    const made = armed();
    const at = made.inventory!.findIndex((i) => i.name === 'Longsword');
    const before = { ...made, attacks: [{ name: 'Old knife', attackBonus: 3 }, { name: 'Longsword, both hands', attackBonus: 6, derivedFrom: { inventoryIndex: at } }] } as unknown as Sheet;
    expect(undone(before).attacks).toEqual(before.attacks);
  });
  it('optional class features taken before come back', () => {
    const optional = [{ name: 'Practised Eye', level: 2 }, { name: 'Other Wind', level: 2, replaces: 'Action Surge (one use)' }];
    const library = { ...LIBRARY, classes: SRD_CLASSES.map((c) => (c.name === 'Fighter' ? { ...c, progression: { ...c.progression, optionalFeatures: optional } } : c)) } as ChangeLibrary;
    const fighter = library.classes.find((c) => c.name === 'Fighter')!;
    const before = levelUp(build('Fighter', 1), { cls: fighter, hp: 'average', library: [...library.classes], subclasses: SRD_SUBCLASSES, optionalFeaturesOn: true, optionalFeatures: ['Practised Eye', 'Other Wind'] }).sheet;
    expect(features(before)).toEqual(expect.arrayContaining(['Practised Eye', 'Other Wind']));
    const plan = planChange(before, toClass('Wizard'), library);
    expect(features(plan.sheet)).not.toContain('Practised Eye');
    const back = changeBack({ ...plan.sheet, notes: 'later' } as Sheet, before, { what: 'class', now: 'Wizard', took: plan.took }, library);
    expect(features(back).sort()).toEqual(features(before).sort());
    expect(undoLastLevelUp(back)!.sheet.featuresAndTraits).toEqual(undoLastLevelUp(before)!.sheet.featuresAndTraits);
    expect(back.levelUps![0].choices).toMatchObject({ optionalFeatures: ['Practised Eye', 'Other Wind'] });
    // Another species leaves them alone.
    expect(features(planChange(before, toSpecies('Human'), library).sheet)).toEqual(expect.arrayContaining(['Practised Eye', 'Other Wind']));
  });
});

describe('whether a player could bring it back', () => {
  const change = (before: Sheet, to: OriginChange, sent: Partial<ChangeLibrary> = {}) => {
    const plan = planChange(before, to, LIBRARY);
    return bringsBack(plan.preview, before, { what: to.what, now: to.state.cls?.name ?? '' }, { ...LIBRARY, ...sent });
  };
  const sub_ = (name: string, by: number) => SRD_SPECIES.map((s) => (s.name === name ? { ...s, data: { ...s.data, abilityBonuses: [{ ability: 'dexterity' as const, value: by }] } } : s));
  const fighter = build('Fighter', 6, { improvements: { 4: { mode: 'one', abilities: ['strength'], feat: null }, 6: { mode: 'one', abilities: ['dexterity'], feat: null } } });
  it('what the rows they are sent give, they can', () => {
    expect(change(fighter, toSpecies('Human'))).toBe(true);
    expect(change(fighter, toClass('Rogue'))).toBe(true);
    expect(change(fighter, { what: 'background', state: { background: { name: 'Scout' } } }, { backgrounds: [] })).toBe(true);
    expect(change(build('Fighter', 1, { customOrigin: { charisma: 2, wisdom: 1 } }), toSpecies('Half-Orc'))).toBe(true);
  });
  it('a species or class kept from them, or with other bonuses than the sheet has, they cannot', () => {
    expect(change(fighter, toSpecies('Human'), { species: SRD_SPECIES.filter((s) => s.name !== 'Elf') })).toBe(false);
    expect(change(fighter, toSpecies('Human'), { species: sub_('Elf', 1) })).toBe(false);
    expect(change(fighter, toClass('Rogue'), { classes: SRD_CLASSES.filter((c) => c.name !== 'Fighter') })).toBe(false);
    // Another subclass touches no bonus.
    expect(change(fighter, toClass('Fighter', {}, 'Another'), { classes: SRD_CLASSES.filter((c) => c.name !== 'Fighter') })).toBe(true);
  });
});

it('what both give is told as staying, not passed over', () => {
  const both = (before: Sheet, to: OriginChange) => planChange(before, to, LIBRARY).rows.filter((r) => r.why === 'both').map((r) => `${r.what}: ${r.name}`);
  const fighter = build('Fighter', 5);
  expect(both(fighter, toSpecies('Half-Orc'))).toEqual(['feature: Darkvision', 'languages: Common']);
  expect(both(fighter, toClass('Paladin'))).toEqual(expect.arrayContaining(['armor: All armor', 'weapons: Martial weapons']));
  expect(both(fighter, toClass('Rogue'))).not.toContain('armor: All armor');
});

it('an improvement or feat half made is still open', () => {
  const left = (improvement: Partial<Improvement>) => {
    const change = toClass('Fighter', { improvements: { 6: { mode: 'one', abilities: [], feat: null, ...improvement } } });
    const open = planChange(build('Wizard', 6), change, { ...LIBRARY, feats: [{ id: 'f', name: 'Steady', source: 'custom', data: { abilityBonus: { value: 1, from: ['strength', 'dexterity'] } } } as never] }).open;
    return open.find((o) => o.kind === 'improvement' && o.level === 6)?.left;
  };
  expect(left({})).toBe(1);
  expect(left({ abilities: ['strength'] })).toBe(0);
  expect(left({ mode: 'two', abilities: ['strength', ''] })).toBe(1);
  expect(left({ mode: 'two', abilities: ['strength', 'dexterity'] })).toBe(0);
  expect(left({ mode: 'feat', feat: { name: ' ' } })).toBe(1);
  expect(left({ mode: 'feat', feat: { name: 'My own' } })).toBe(0);
  expect(left({ mode: 'feat', feat: { id: 'f', name: 'Steady', source: 'custom' } })).toBe(1);
  expect(left({ mode: 'feat', feat: { id: 'f', name: 'Steady', source: 'custom', ability: 'strength' } })).toBe(0);
});
