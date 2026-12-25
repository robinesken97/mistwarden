// Added for Mistwarden on 2026-12-25.
/**
 * Multiclassing (SRD 5.1) as properties of any mix of classes and levels, not as examples, against the rules worked out on their
 * own in test/classMixes.ts.
 *
 * Every mix is reached by the level-up engine: from the sheet the rules give one level earlier (`byRule`), one level is taken, and
 * what the sheet then says is compared with the rules for the mix. With the character builder's 1st level as the beginning, each
 * step that holds makes the next one hold. A sample is also grown from that 1st level, level by level, and must be the same sheet.
 *
 * test/srdClasses.json holds the twelve SRD classes and a subclass of each as the class library stores them (backend
 * services/classSeed.ts over Open5e's SRD 5.1, CC BY 4.0): the numbers and feature names, without texts and equipment.
 */

import { describe, expect, it } from 'vitest';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import srdClasses from '@/test/srdClasses.json';
import {
  CLASS_FACTS, CLASS_NAMES, EXPERIENCE, EXTREME, MIX_SCORES, RANDOM_MIXES, SRD_INSTRUMENTS, THIRD_CASTERS,
  abilityOf, attacksOf, cantripDiceOf, casterOf, channelDivinityOf, classMixes, classNumbersOf, hitDiceOf, hitPointsOf, levelOf, mayTake, mixName, modifierOf, ownSlotsOf,
  pactOf, preparedOf, proficiencyOf, seeded, sheetByRule, shuffled, slotsOf, topSpellOf, totalLevelOf, unarmoredOf,
  type Mix, type MixAbility, type MixClass,
} from '@/test/classMixes';
import { XP_BY_LEVEL, buildCharacter, emptyBuilderState } from '../characterBuilder';
import { readFeatureEntries, type FeatureEntry } from '../featureEntries';
import { takeRest } from '../featureUses';
import { levelPreview, levelUp, mayTakeClass, prepareLevelUpWithOffers, undoLastLevelUp, withSubclassCasting, type LevelUpChoices, type LibraryClass, type LibrarySubclass } from '../levelUp';
import { boxHas } from '../profGrants';
import { readProficiencyGroups } from '../proficiencies';
import { castSlots, nextLevelXp, spendHitDie } from '../sheetMechanics';
import { spellDamage } from '../spellDice';
import {
  classCastingOf, fifthEditionArmorClass, fifthEditionPreparedMax, fifthEditionSpeed, fifthEditionSpellAttackBonus, fifthEditionSpellSaveDC, highestSpellLevelFor, numberOrFormula, poolMaximum,
  sheetClassLevels, sheetHasClass, sheetProficiencyBonus, spellIsToPrepare, type LevelFormula,
} from '../rules/fifthEdition';
import { SRD_FEATURES, attacksPerActionOf, baseFeatureName, formulaValue, mappedEntry, restHealDice, restHooks, ritualCastable, sheetModifiers, sheetTotalLevel } from '../rules/effects';
import { castMaterials } from '../rules/effects/castMaterials';
import { reactionOptions } from '../rules/effects/reactions';
import { castingClasses, withSpellAbility } from '../rules/spellAbility';
import { TABLE_RULE_DEFAULTS } from '../rules/tableRules';
import { limitsAtLevel } from '../rules/transform';

type Sheet = FifthEditionCharacterData;
type Row = LibraryClass & { subclasses: LibrarySubclass[] };

// ── The library ──

/** The counts of the invented third casters' table: any that differ from level to level. */
const knightCounts = Array.from({ length: 20 }, (_, i) => (i < 2 ? {} : { cantripsKnown: i < 9 ? 2 : 3, spellsKnown: i + 1 }));
const thirdCaster = (name: string): LibrarySubclass => ({
  name, source: 'custom:test', progression: { features: [{ level: 3, name: 'Spellcasting' }], spellcasting: { casterKind: 'third', spellcastingAbility: 'intelligence', levels: knightCounts } },
});
const TINKER: Row = {
  name: 'Tinker', source: 'custom:test', subclasses: [],
  progression: {
    hitDie: 8, savingThrows: ['constitution', 'intelligence'], casterKind: 'half-up', spellcastingAbility: 'intelligence', preparedSpells: { level: 'half' }, subclassLevel: 3,
    multiclass: { minimums: { all: ['intelligence'] }, proficiencies: [{ what: 'armor', give: ['Light armor', 'Shields'] }] },
    proficiencies: { armor: 'Light armor, shields', weapons: 'Simple weapons' },
    levels: Array.from({ length: 20 }, (_, i) => ({ features: i === 0 ? ['Spellcasting'] : [], cantripsKnown: 2 })),
  },
};
const LIBRARY: Row[] = [...(srdClasses as unknown as Row[]), TINKER];
const rowOf = (name: string): Row => LIBRARY.find((c) => c.name === name)!;
const CASTING_SUBCLASSES = Object.values(THIRD_CASTERS).map(thirdCaster);
const SUBCLASSES = [...LIBRARY.flatMap((c) => c.subclasses), ...CASTING_SUBCLASSES];
/** The subclass a class of the mix takes: the one that casts where the mix says so, else the library's. */
const subclassOf = (c: MixClass): LibrarySubclass | undefined => (c.subclass ? CASTING_SUBCLASSES.find((s) => s.name === c.subclass) : rowOf(c.name).subclasses[0]);

// ── Growing a character ──

const STARTER = {
  characterName: 'Mix', class: '', level: 1, race: 'Human', proficiencyBonus: 2, speed: 30, baseSpeed: 30, speedMode: 'computed',
  hp: { maximum: 10, current: 10, temporary: 0 }, hitDice: [], currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 }, inventory: [], featuresAndTraits: [], proficienciesAndLanguages: [],
  stats: {},
} as unknown as Sheet;

function choicesFor(c: MixClass, classLevel: number): LevelUpChoices {
  const row = rowOf(c.name);
  const subclass = subclassOf(c);
  const casts = (level: number) => level > 0 && !!abilityOf({ ...c, level });
  return {
    cls: row, hp: 'average', library: LIBRARY, subclasses: SUBCLASSES,
    ...(subclass && classLevel === row.progression.subclassLevel ? { subclass } : {}),
    // The class learns one spell of its own at the level it begins to cast.
    ...(casts(classLevel) && !casts(classLevel - 1) ? { spells: [{ name: `${c.name} spell`, level: 1 }] } : {}),
  };
}

/** The mix taken level by level from the builder's 1st, in the order of `steps` (class by class where absent). */
function grow(mix: Mix, steps: Mix = mix.flatMap((c, i) => Array.from({ length: c.level - (i === 0 ? 1 : 0) }, () => c))): Sheet {
  const reached = new Map([[mix[0].name, 1]]);
  return steps.reduce((sheet, c) => {
    const level = (reached.get(c.name) ?? 0) + 1;
    reached.set(c.name, level);
    return levelUp(sheet, choicesFor(c, level)).sheet;
  }, built(mix[0], choicesFor(mix[0], 1)));
}

/** The features of the class tables up to the mix's levels, as entries with their origin, and the uses the rules count, on the first entry of a name. */
function featuresByRule(mix: Mix, sheet: Sheet): Sheet['featuresAndTraits'] {
  const n = classNumbersOf(mix);
  const uses: Record<string, number> = {
    rage: n.rages, 'action surge': n.actionSurge, indomitable: n.indomitable, 'wild shape': n.wildShape, 'channel divinity': channelDivinityOf(mix), 'bardic inspiration': modifierOf(MIX_SCORES.charisma),
  };
  const rows = mix.flatMap((c) => {
    const row = rowOf(c.name);
    const own = row.progression.levels.slice(0, c.level).flatMap((l, i) => l.features.map((name) => ({ name, origin: { kind: 'class' as const, owner: c.name, level: i + 1 } })));
    const sub = c.level >= row.progression.subclassLevel ? subclassOf(c) : undefined;
    return [...own, ...(sub?.progression.features ?? []).filter((f) => f.level <= c.level).map((f) => ({ name: f.name, origin: { kind: 'subclass' as const, owner: sub!.name, level: f.level } }))];
  });
  const out: FeatureEntry[] = [];
  for (const { name, origin } of rows) {
    const base = baseFeatureName(name);
    const again = out.some((f) => baseFeatureName(f.name) === base);
    if (name === 'Ability Score Improvement' || (base === 'unarmored defense' && again)) continue;
    const entry = mappedEntry({ name, description: '' }, origin, [], sheet, out);
    const { uses: kept, ...rest } = entry;
    const max = uses[base];
    out.push(max === undefined ? entry : again || max === 0 ? rest : { ...rest, uses: { recharge: 'long', ...kept, used: 0, max }, blocksMode: { ...entry.blocksMode, uses: 'computed' } });
  }
  return out;
}

/** The sheet the rules give a mix: sheetByRule (classMixes.ts) with the subclasses, features and proficiencies the library names. */
function byRule(mix: Mix): Sheet {
  const base = { ...STARTER, ...sheetByRule(mix) } as unknown as Sheet;
  const hp = hitPointsOf(mix, true);
  const first = rowOf(mix[0].name).progression.proficiencies ?? {};
  const gains = mix.slice(1).flatMap((c) => CLASS_FACTS[c.name].gains);
  const box = (own: string | undefined, of: (gain: string) => boolean) => [...new Set([...(own ? [own] : []), ...gains.filter(of)])].join(', ');
  const armor = (g: string) => /armor|shield/i.test(g);
  const tools = (g: string) => /tools/i.test(g);
  const sheet: Sheet = {
    ...base,
    classes: base.classes!.map((c, i) => { const sub = mix[i].level >= rowOf(c.name).progression.subclassLevel ? subclassOf(mix[i]) : undefined; return { ...c, ...(sub && { subclass: sub.name }) }; }),
    hp: { maximum: hp, current: hp, temporary: 0 },
    proficiencies: {
      armor: [box(first.armor, armor), ...(levelOf(mix, 'Cleric') ? ['Heavy armor'] : [])].filter(Boolean).join(', '),
      weapons: box(first.weapons, (g) => !armor(g) && !tools(g)), tools: box(first.tools, tools), languages: '',
    },
  };
  return { ...sheet, featuresAndTraits: featuresByRule(mix, sheet) };
}

function built(c: MixClass, step: LevelUpChoices): Sheet {
  const state = {
    ...emptyBuilderState(), name: 'Mix', method: 'manual' as const, base: { ...MIX_SCORES },
    cls: { name: c.name, level: 1, hitDie: CLASS_FACTS[c.name].die }, ...(step.spells ? { spells: step.spells } : {}),
  };
  return buildCharacter(STARTER, state, { cls: rowOf(c.name), library: LIBRARY, ...(step.subclass ? { subclass: step.subclass } : {}) });
}

const MIXES = classMixes();

/** The mix a level earlier and the class that gains it: any of its classes but the first at its 1st level. */
function lastStep(mix: Mix, random: () => number): { before: Mix; taken: MixClass } {
  const open = mix.filter((c, i) => i > 0 || c.level > 1);
  const taken = open[Math.floor(random() * open.length)];
  return { before: mix.flatMap((c) => (c !== taken ? [c] : c.level > 1 ? [{ ...c, level: c.level - 1 }] : [])), taken };
}
const dice = seeded(1);
const SHEETS = new Map<Mix, Sheet>();
/** How a sheet of `reach` came about: the mix and the sheet the last level was taken from. */
const STEPS = new Map<Sheet, { before: Mix; taken: MixClass; from: Sheet }>();
/** The mix's sheet as the engine leaves it: the 1st level by the builder, any other from the rules' sheet a level earlier. A class taken at its 1st level is the last of the sheet. */
function reach(mix: Mix): Sheet {
  const known = SHEETS.get(mix);
  if (known) return known;
  const { before, taken } = totalLevelOf(mix) > 1 ? lastStep(mix, dice) : { before: [], taken: mix[0] };
  const from = before.length ? byRule(before) : undefined;
  const sheet = from ? levelUp(from, choicesFor(taken, taken.level)).sheet : built(taken, choicesFor(taken, 1));
  if (from) STEPS.set(sheet, { before, taken, from });
  SHEETS.set(mix, sheet);
  return sheet;
}
/** The mix in the order the sheet keeps it. */
const inOrder = (mix: Mix, sheet: Sheet): Mix => sheet.classes!.map((c) => mix.find((m) => m.name === c.name)!);

/** Runs a check on every mix, and names the mix where it fails. */
function each(check: (mix: Mix, sheet: Sheet) => void, mixes: readonly Mix[] = MIXES): void {
  for (const mix of mixes) {
    try {
      const sheet = reach(mix);
      check(inOrder(mix, sheet), sheet);
    } catch (error) {
      if (error instanceof Error) error.message = `${mixName(mix)}: ${error.message}`;
      throw error;
    }
  }
}

const totals = (sheet: Sheet): number[] => Array.from({ length: 9 }, (_, i) => (sheet.spellcasting?.slots as Record<string, { total: number }> | undefined)?.[String(i + 1)]?.total ?? 0);
const pactSlots = (sheet: Sheet) => { const p = sheet.spellcasting?.pactSlots; return p ? { total: p.total, level: p.level } : null; };
const poolsBySize = (sheet: Sheet, field: 'maximum' | 'remaining') => {
  const out: Record<string, number> = {};
  for (const hd of sheet.hitDice ?? []) out[hd.die!] = (out[hd.die!] ?? 0) + (hd[field] ?? 0);
  return out;
};
const features = (sheet: Sheet, name: string) => readFeatureEntries(sheet.featuresAndTraits).filter((f) => f.name.toLowerCase().replace(/\s*\(.*\)$/, '') === name);
/** All uses the sheet counts under a name, whichever entry holds them. */
const usesOf = (sheet: Sheet, name: string) => features(sheet, name).reduce((n, f) => n + (f.uses?.max ?? 0), 0);
const poolOf = (sheet: Sheet, name: string) => features(sheet, name).reduce((n, f) => n + (f.pool ? poolMaximum(f.pool, sheet) : 0), 0);
/** The sheet without its features, for what they have no part in: read faster. */
const bare = (sheet: Sheet): Sheet => ({ ...sheet, featuresAndTraits: [] });
const casters = (mix: Mix) => mix.filter((c) => abilityOf(c));

describe('the mixes', () => {
  it('are all thirteen classes, every pair and the random ones, within 20 levels', () => {
    expect(MIXES).toHaveLength(13 * 7 + 78 * 6 + RANDOM_MIXES + 3);
    expect(new Set(MIXES.filter((m) => m.length === 2).map((m) => m.map((c) => c.name).sort().join())).size).toBe(78);
    expect(new Set(MIXES.map((m) => m.length)).size).toBe(13);
    expect(Math.max(...MIXES.map(totalLevelOf))).toBe(20);
    expect(MIXES).toEqual(classMixes());
  });
});

describe('1. character level and class level', () => {
  it('the proficiency bonus and cantrip dice follow the total level', () => each((mix, sheet) => {
    expect([sheet.level, sheetTotalLevel(sheet)]).toEqual([totalLevelOf(mix), totalLevelOf(mix)]);
    expect([sheet.proficiencyBonus, sheetProficiencyBonus(sheet)]).toEqual([proficiencyOf(mix), proficiencyOf(mix)]);
    const [bolt] = spellDamage({ damage: '1d10 fire', higherLevel: 'cantrip:1d10', spellLevel: 0, characterLevel: sheet.level });
    expect(bolt.expression).toBe(`${cantripDiceOf(mix)}d10`);
  }));

  it('uses, pools, dice and bonuses of a class feature follow that class alone', () => each((mix, sheet) => {
    const { destroyUndeadCr: _server, ...want } = classNumbersOf(mix);
    const number = (value: unknown) => numberOrFormula(value as number | LevelFormula, sheet);
    const rider = (key: string) => SRD_FEATURES[key].rider!;
    const strike = SRD_FEATURES['class:monk:martial arts'].effects![0].modifiers[0] as unknown as { attack: { die: { sides: LevelFormula } } };
    const wild = limitsAtLevel(SRD_FEATURES['class:druid:wild shape'].transform!, levelOf(mix, 'Druid'));
    const recovery = restHooks(sheet, 'slots').find((h) => h.name === 'Arcane Recovery');
    expect({
      sneakAttackDice: number(rider('class:rogue:sneak attack').dice!.count),
      martialArtsDie: number(strike.attack.die.sides),
      unarmoredMovement: fifthEditionSpeed(sheet).value! - 30 - (levelOf(mix, 'Barbarian') >= 5 ? 10 : 0),
      ki: poolOf(sheet, 'ki'),
      rages: usesOf(sheet, 'rage'),
      rageDamage: number(rider('class:barbarian:rage').bonus),
      layOnHands: poolOf(sheet, 'lay on hands'),
      sorceryPoints: poolOf(sheet, 'font of magic'),
      bardicDie: number(SRD_FEATURES['class:bard:bardic inspiration'].grant!.die),
      songOfRestDie: Number(/d(\d+)/.exec(restHealDice(sheet).map((h) => h.expression).join())?.[1] ?? 0),
      actionSurge: usesOf(sheet, 'action surge'),
      indomitable: usesOf(sheet, 'indomitable'),
      wildShape: usesOf(sheet, 'wild shape'),
      wildShapeCr: wild.maxCr ?? 0,
      invocations: formulaValue(SRD_FEATURES['class:warlock:eldritch invocations'].choice!.count, sheet),
      arcaneRecovery: recovery ? formulaValue((recovery.hook as { budget: unknown }).budget, sheet) : 0,
    }).toEqual(want);
  }));

  it('a feature comes at its class level, once for each time the class table lists it', () => each((mix, sheet) => {
    const names = readFeatureEntries(sheet.featuresAndTraits).filter((f) => f.origin?.kind === 'class').map((f) => `${f.origin!.owner}: ${f.name}`);
    let unarmored = false;
    const want = mix.flatMap((c) => rowOf(c.name).progression.levels.slice(0, c.level).flatMap((l) => l.features)
      .filter((f) => f !== 'Ability Score Improvement' && !(f === 'Unarmored Defense' && unarmored) && ((unarmored ||= f === 'Unarmored Defense') || true)).map((f) => `${c.name}: ${f}`));
    expect(names.sort()).toEqual(want.sort());
  }));
});

describe('2. hit points and hit dice', () => {
  it('the whole die counts once, at 1st level in the first class', () => each((mix, sheet) => {
    expect(sheet.hp).toEqual({ maximum: hitPointsOf(mix, true), current: hitPointsOf(mix, true), temporary: 0 });
  }));

  it('the dice are one pool by size, spent one by one, and half of all come back in a long rest', () => each((mix, sheet) => {
    expect(poolsBySize(sheet, 'maximum')).toEqual(hitDiceOf(mix));
    expect(poolsBySize(sheet, 'remaining')).toEqual(hitDiceOf(mix));
    // One of each class spent, then the rest.
    const one = sheet.hitDice!.reduce((s, _, i) => spendHitDie(s, i), sheet);
    expect(Object.values(poolsBySize(one, 'remaining')).reduce((a, b) => a + b, 0)).toBe(totalLevelOf(mix) - mix.length);
    const spent = { ...one, hitDice: one.hitDice!.map((hd) => ({ ...hd, remaining: 0 })) };
    const rested = takeRest(spent, 'long').sheet;
    expect(Object.values(poolsBySize(rested, 'remaining')).reduce((a, b) => a + b, 0)).toBe(Math.max(1, Math.floor(totalLevelOf(mix) / 2)));
  }));
});

describe('3. proficiencies', () => {
  it('saving throws come from the first class alone', () => each((mix, sheet) => {
    const saves = Object.entries(sheet.savingThrows!).filter(([, s]) => s.proficient).map(([a]) => a);
    expect(saves.sort()).toEqual([...CLASS_FACTS[mix[0].name].saves].sort());
  }));

  it('a later class gives its multiclass proficiencies and no more', () => each((mix, sheet) => {
    const boxes = Object.values(readProficiencyGroups(sheet)).join(', ');
    const first = rowOf(mix[0].name).progression.proficiencies!;
    const heavy = /heavy|all armor/i.test(first.armor ?? '') || mix.some((c) => c.name === 'Cleric' && !c.subclass);
    for (const gain of mix.slice(1).flatMap((c) => CLASS_FACTS[c.name].gains)) expect(boxHas(boxes, gain) || /all armor/i.test(boxes), gain).toBe(true);
    // Heavy armor is in no class's multiclass row; the Life domain gives it of its own.
    expect(/heavy|all armor/i.test(boxes)).toBe(heavy);
    if (!mix.slice(1).some((c) => CLASS_FACTS[c.name].gains.includes('Martial weapons'))) expect(boxHas(boxes, 'Martial weapons')).toBe(/martial/i.test(first.weapons ?? ''));
  }));

  it('a later class offers the skill of its multiclass row, from its own list, and a bard an instrument', () => {
    for (const first of CLASS_NAMES) {
      for (const next of CLASS_NAMES.filter((n) => n !== first)) {
        const { offers } = prepareLevelUpWithOffers(byRule([{ name: first, level: 1 }]), choicesFor({ name: next, level: 1 }, 1));
        const skills = offers.filter((o) => o.feature === `${next}: multiclass proficiencies` && o.what === 'skill');
        const { gainsSkill } = CLASS_FACTS[next];
        expect(skills.map((o) => o.count), `${first}, then ${next}`).toEqual(gainsSkill ? [1] : []);
        const list = rowOf(next).progression.skillChoices?.from ?? [];
        if (gainsSkill === 'list') expect(skills[0].from!.every((s) => list.includes(s))).toBe(true);
        const tools = offers.filter((o) => o.feature === `${next}: multiclass proficiencies` && o.what === 'tool');
        expect(tools.map((o) => [o.count, [...(o.from ?? [])].sort()]), `${first}, then ${next}`).toEqual(CLASS_FACTS[next].gainsInstrument ? [[1, [...SRD_INSTRUMENTS].sort()]] : []);
        if (gainsSkill === 'any') expect(skills[0].from!.length).toBeGreaterThan(12);
      }
    }
  });
});

describe('4. ability minimums', () => {
  it('ask for the new class and every class held, unless the campaign does not', () => {
    const random = seeded(4);
    for (const mix of MIXES) {
      const scores = Object.fromEntries(Object.keys(MIX_SCORES).map((a) => [a, 10 + Math.floor(random() * 8)])) as Record<MixAbility, number>;
      const sheet = { level: totalLevelOf(mix), classes: mix, stats: Object.fromEntries(Object.entries(scores).map(([a, score]) => [a, { score, modifier: modifierOf(score) }])) } as unknown as Sheet;
      const held = mix.map((c) => c.name);
      for (const name of CLASS_NAMES) {
        const at = `${mixName(mix)} into ${name} with ${JSON.stringify(scores)}`;
        expect(mayTakeClass(sheet, name, TABLE_RULE_DEFAULTS, LIBRARY), at).toBe(held.includes(name) || mayTake(name, held, scores));
        expect(mayTakeClass(sheet, name, { multiclassMinimums: false }, LIBRARY), at).toBe(true);
      }
    }
  });
});

describe('5. features that several classes give', () => {
  it('Channel Divinity: the uses of the class that has most, not a sum, and the options of both', () => each((mix, sheet) => {
    expect(usesOf(sheet, 'channel divinity')).toBe(channelDivinityOf(mix));
    const options = readFeatureEntries(sheet.featuresAndTraits).map((f) => f.origin?.owner);
    if (levelOf(mix, 'Cleric') >= 2) expect(options).toContain('Life Domain');
    if (levelOf(mix, 'Paladin') >= 3) expect(options).toContain('Oath of Devotion');
  }));

  it('Extra Attack: two attacks from any number of classes, more by the fighter level alone, none more from Thirsting Blade', () => each((mix, sheet) => {
    const count = (s: Sheet) => attacksPerActionOf(sheetModifiers(s), s)?.count ?? 1;
    expect(count(sheet)).toBe(attacksOf(mix));
    const blade = { ...sheet, featuresAndTraits: [...sheet.featuresAndTraits!, { name: 'Thirsting Blade', description: '' }] };
    expect(count(blade)).toBe(Math.max(2, attacksOf(mix)));
  }));

  it('Unarmored Defense: of the class that gave it first', () => each((mix, sheet) => {
    // The first draconic sorcerer's scales are another base, 13 + Dexterity; it is no Unarmored Defense.
    const scales = levelOf(mix, 'Sorcerer') > 0 ? 13 + modifierOf(MIX_SCORES.dexterity) : 0;
    expect(fifthEditionArmorClass(sheet).computed!.total).toBe(Math.max(scales, unarmoredOf(mix)));
    expect(features(sheet, 'unarmored defense')).toHaveLength(mix.some((c) => c.name === 'Barbarian' || c.name === 'Monk') ? 1 : 0);
  }));
});

describe('6. spell slots', () => {
  it('are the one class\'s own table, or the multiclass table at the levels added up, and pact slots apart', () => each((mix, sheet) => {
    expect(totals(sheet)).toEqual(slotsOf(mix));
    expect(pactSlots(sheet)).toEqual(pactOf(mix));
  }));

  it('of both kinds cast a spell of either', () => each((mix, sheet) => {
    const pact = pactOf(mix);
    const want = [...slotsOf(mix).flatMap((n, i) => (n > 0 ? [`${i + 1}`] : [])), ...(pact ? [`pact ${pact.level}`] : [])];
    expect(castSlots(sheet, 1, false).map((s) => (s.pool === 'pact' || s.pactOnly ? `pact ${s.level}` : `${s.level}`)).sort()).toEqual(want.sort());
  }));

  it('do not change with a class that has none', () => each((mix, sheet) => {
    const next = ['Barbarian', 'Monk'].find((n) => !levelOf(mix, n));
    if (!next || totalLevelOf(mix) >= 20) return;
    const after = levelUp(sheet, choicesFor({ name: next, level: 1 }, 1)).sheet;
    expect([totals(after), pactSlots(after)]).toEqual([totals(sheet), pactSlots(sheet)]);
  }, MIXES.filter((_, i) => i % 6 === 0)));
});

describe('7. spells of each class', () => {
  it('each class prepares as many as if it were the only one', () => each((mix, sheet) => {
    const preparing = mix.filter((c) => preparedOf(c) !== undefined);
    const limit = fifthEditionPreparedMax(sheet);
    expect(limit.computed?.total).toBe(preparing.length ? preparing.reduce((n, c) => n + preparedOf(c)!, 0) : undefined);
    if (preparing.length) expect(limit.byClass!.map((c) => [c.name, c.max])).toEqual(preparing.map((c) => [c.name, preparedOf(c)]));
    for (const c of casters(mix)) expect(spellIsToPrepare(sheet, c.name, undefined), c.name).toBe(preparedOf(c) !== undefined);
  }));

  it('each class knows the counts of its own table row and spells up to its own highest level', () => each((mix, sheet) => {
    for (const c of mix) {
      const row = withSubclassCasting(rowOf(c.name), c.subclass ? subclassOf(c) : undefined);
      expect(highestSpellLevelFor({ kind: row.progression.casterKind, level: c.level }, '2014'), c.name).toBe(topSpellOf(c));
      if (c.level === 20 || totalLevelOf(mix) === 20) continue;
      const next = levelPreview(sheet, row);
      const of = c.subclass ? knightCounts[c.level] : rowOf(c.name).progression.levels[c.level];
      expect([next.classLevel, next.cantripsKnown, next.spellsKnown], c.name).toEqual([c.level + 1, (of as { cantripsKnown?: number }).cantripsKnown, (of as { spellsKnown?: number }).spellsKnown]);
    }
  }));

  it('each spell is cast with its own class\'s ability', () => each((mix, sheet) => {
    expect(castingClasses(sheet).map((c) => [c.name, c.ability])).toEqual(casters(mix).map((c) => [c.name, abilityOf(c)!.slice(0, 3)]));
    for (const c of casters(mix)) {
      const spell = sheet.spellcasting!.spells!.find((s) => s.name === `${c.name} spell`)!;
      expect(spell.class).toBe(c.name);
      const cast = withSpellAbility(bare(sheet), spell);
      const modifier = modifierOf(MIX_SCORES[abilityOf(c)!]);
      expect([fifthEditionSpellSaveDC(cast), fifthEditionSpellAttackBonus(cast)], c.name).toEqual([8 + proficiencyOf(mix) + modifier, proficiencyOf(mix) + modifier]);
    }
  }));

  it('ritual casting and the focus are the class\'s', () => each((mix, sheet) => {
    const FOCUS: Record<string, string> = { Bard: 'Lute', Cleric: 'Holy symbol', Paladin: 'Holy symbol', Druid: 'Wooden staff', Sorcerer: 'Wand', Warlock: 'Wand', Wizard: 'Wand' };
    for (const c of casters(mix)) {
      const ritual = (prepared: boolean) => ritualCastable(sheet, { ritual: true, prepared, class: c.name });
      expect([ritual(false), ritual(true)], c.name).toEqual([['Bard', 'Wizard'].includes(c.name), ['Bard', 'Wizard', 'Cleric', 'Druid'].includes(c.name)]);
      // Its own focus, and one of another class.
      const kinds = [...new Set(Object.values(FOCUS))];
      for (const focus of new Set([FOCUS[c.name] ?? kinds[0], kinds[(kinds.indexOf(FOCUS[c.name]) + 1 + (totalLevelOf(mix) % 3)) % kinds.length]])) {
        const spell = { ...sheet.spellcasting!.spells!.find((s) => s.name === `${c.name} spell`)!, components: 'V, S, M (a feather)' };
        const missing = castMaterials({ ...bare(sheet), inventory: [{ name: focus, quantity: 1 }] }, spell, null, 'all').missing;
        // Archdruid (Druid 20): a druid spell asks for no material without a price, focus or not.
        const free = c.name === 'Druid' && c.level >= 20;
        expect(missing === null, `${c.name} with ${focus}`).toBe(free || FOCUS[c.name] === focus);
      }
    }
  }));

  it('a spell a class knows is ready beside a class that prepares, and one of the other is not until it is prepared', () => each((mix, sheet) => {
    for (const c of casters(mix)) {
      const at = (prepared: boolean) => reactionOptions({ ...bare(sheet), spellcasting: { ...sheet.spellcasting, spells: [{ name: 'Shield', level: 1, prepared, class: c.name }] } }, 'hit').some((o) => o.name === 'Shield');
      expect([at(false), at(true)], c.name).toEqual([preparedOf(c) === undefined, true]);
    }
  }));
});

describe('7. a spell row that names no class', () => {
  it('is of the classes that cast: a class that casts nothing changes nothing about it', () => {
    for (const c of casters(CLASS_NAMES.map((name) => ({ name, level: 5 })))) {
      const spell = { name: 'Shield', level: 1, prepared: false };
      const row = { ...rowOf(c.name).progression, name: c.name };
      const casting = classCastingOf(row);
      const of = (...more: string[]) => reactionOptions({
        level: 5, classes: [{ name: c.name, level: 5, ...(casting && { casting }) }, ...more.map((name) => ({ name, level: 2 }))],
        spellcasting: { spells: [spell], slots: { '1': { total: 4, expended: 0 } } },
      }, 'hit').length;
      expect(of(), c.name).toBe(preparedOf(c) === undefined ? 1 : 0);
      for (const none of ['Barbarian', 'Fighter', 'Monk', 'Rogue']) expect(of(none), `${c.name} with ${none}`).toBe(of());
    }
  });
});

it('a held subclass is the one of its own class, where another class has one of the same name', () => {
  const oath = (className: string, feature: string) => ({ ...thirdCaster('Test Order'), className, progression: { features: [{ level: 7, name: feature }] } });
  const from = byRule([{ name: 'Fighter', level: 6 }]);
  const held = { ...from, classes: [{ name: 'Fighter', level: 6, subclass: 'Test Order' }] };
  const after = levelUp(held, { cls: rowOf('Fighter'), hp: 'average', library: LIBRARY, subclasses: [oath('Rogue', 'Test Trick'), oath('Fighter', 'Test Guard')] }).sheet;
  expect([features(after, 'test guard'), features(after, 'test trick')].map((f) => f.length)).toEqual([1, 0]);
});

describe('8. experience and the highest level', () => {
  it('the next level costs what the total level says', () => each((mix, sheet) => {
    expect(nextLevelXp(sheet.level)).toBe(EXPERIENCE[totalLevelOf(mix)] ?? null);
    expect([...XP_BY_LEVEL]).toEqual(EXPERIENCE);
  }));

  it('there is no 21st level in any class', () => each((mix, sheet) => {
    if (totalLevelOf(mix) < 20) return;
    for (const c of [...mix, ...CLASS_NAMES.filter((n) => !levelOf(mix, n)).map((name) => ({ name, level: 1 }))]) expect(() => levelUp(sheet, choicesFor(c, c.level))).toThrow(/at most 20/);
  }));
});

/** The features with their uses and pools, in no order. */
const counted = (sheet: Sheet) => readFeatureEntries(sheet.featuresAndTraits).map((f) => `${f.origin?.owner} ${f.origin?.level} ${f.name}: ${f.uses ? f.uses.max : '-'} ${f.pool ? poolMaximum(f.pool, sheet) : '-'}`).sort();

/** What a mix decides whatever the order of its later classes. */
const outcome = (sheet: Sheet) => ({
  level: sheet.level, proficiency: sheet.proficiencyBonus, hp: sheet.hp, dice: poolsBySize(sheet, 'maximum'), slots: totals(sheet), pact: pactSlots(sheet), prepared: fifthEditionPreparedMax(sheet).max,
  saves: sheet.savingThrows, channel: usesOf(sheet, 'channel divinity'), attacks: attacksPerActionOf(sheetModifiers(sheet), sheet)?.count,
  armor: Object.values(readProficiencyGroups(sheet)).map((box) => [...new Set(box.toLowerCase().replace(/\s*\([^)]*\)/g, '').split(', '))].sort()),
  casting: castingClasses(sheet).map((c) => `${c.name} ${c.ability}`).sort(),
});

describe('whatever the mix', () => {
  it('the order of the later classes changes nothing', () => {
    const random = seeded(7);
    each((mix, sheet) => {
      const [first, ...later] = mix;
      // Which of a barbarian's and a monk's Unarmored Defense came first is the one thing an order decides (5).
      const other = reach([first, ...shuffled(later, random)]);
      expect(outcome(other)).toEqual(outcome(sheet));
    }, MIXES.filter((m, i) => m.length > 2 && i % 4 === 0));
  });

  it('grown level by level from the builder\'s 1st, it is the sheet the rules give, whatever the order of the levels after the first', () => {
    const random = seeded(11);
    const line = CLASS_NAMES.map((name): Mix => [{ name, level: 20 }]);
    for (const mix of [EXTREME, ...line, ...MIXES.filter((m, i) => m.length > 1 && i % 40 === 0)]) {
      const steps = shuffled(mix.flatMap((c, i) => Array.from({ length: c.level - (i === 0 ? 1 : 0) }, () => c)), random);
      const sheet = grow(mix, steps);
      const rule = byRule(inOrder(mix, sheet));
      expect(outcome(sheet), mixName(mix)).toEqual(outcome(rule));
      expect(counted(sheet), mixName(mix)).toEqual(counted(rule));
    }
  });

  it('a level more in any class lowers nothing, and undoing it gives the same sheet back', () => each((_, sheet) => {
    const step = STEPS.get(sheet);
    if (!step) return;
    const { before, taken, from } = step;
    totals(sheet).forEach((n, i) => expect(n, `${taken.name}: level ${i + 1} slots`).toBeGreaterThanOrEqual(slotsOf(before)[i]));
    expect(sheet.spellcasting?.pactSlots?.total ?? 0).toBeGreaterThanOrEqual(pactOf(before)?.total ?? 0);
    expect(sheet.spellcasting?.pactSlots?.level ?? 0).toBeGreaterThanOrEqual(pactOf(before)?.level ?? 0);
    expect(sheet.proficiencyBonus).toBeGreaterThanOrEqual(proficiencyOf(before));
    for (const [die, n] of Object.entries(hitDiceOf(before))) expect(poolsBySize(sheet, 'maximum')[die], die).toBeGreaterThanOrEqual(n);
    // As a save stores it: through JSON.
    expect(undoLastLevelUp(JSON.parse(JSON.stringify(sheet)) as Sheet)).toEqual({ sheet: from, kept: [] });
  }));

  it('a sheet that keeps only its class line is read as one that keeps its classes', () => each((mix, sheet) => {
    if (mix.some((c) => c.name === 'Tinker')) return;
    const { classes: _classes, ...line } = { ...sheet, class: mix.map((c) => `${c.name} ${c.level}`).join(' / ') };
    expect(sheetClassLevels(line)).toEqual(mix.map(({ name, level }) => ({ name, level })));
    for (const name of CLASS_NAMES) expect(sheetHasClass(line, name), name).toBe(levelOf(mix, name) > 0);
    expect(fifthEditionArmorClass(line).computed!.total).toBe(fifthEditionArmorClass(sheet).computed!.total);
    expect(fifthEditionPreparedMax(line).max).toBe(fifthEditionPreparedMax(sheet).max);
  }));

  it('the sheet holds what sheetByRule says, which the server\'s test reads', () => each((mix, sheet) => {
    const rule = sheetByRule(mix) as unknown as Sheet;
    const facts = (s: Sheet) => ({
      class: s.class, level: s.level, proficiency: s.proficiencyBonus, saves: s.savingThrows, dice: s.hitDice, stats: s.stats,
      classes: s.classes!.map((c) => ({ name: c.name, level: c.level, casting: c.casting })),
      slots: totals(s), pact: pactSlots(s),
      spells: s.spellcasting?.spells?.filter((x) => / spell$/.test(x.name)).map((x) => [x.name, x.class, x.ability]).sort(),
    });
    expect(facts(sheet)).toEqual(facts(rule));
  }));
});

/** Kept in use for the reader: the class's own table of a lone caster (6). */
it('a lone caster among other classes has the slots of its own table', () => each((mix, sheet) => {
  const own = mix.filter((c) => !['none', 'pact'].includes(casterOf(c)));
  if (own.length === 1) expect(totals(sheet)).toEqual(ownSlotsOf(own[0]));
}));
