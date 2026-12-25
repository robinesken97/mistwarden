// Added for Mistwarden on 2026-12-12.
/**
 * Spell slots by caster kind, edition and class split, every one of them.
 *
 * The SRD tables are written here a second time, as strings read from the SRD
 * text (SRD 5.1 "wotc-srd" and SRD 5.2 "srd-2024" on Open5e), and the rules
 * a second way, so a typo in the module's tables or a slip in its rounding
 * fails here. Pure functions only: no React, one loop per edition.
 */

import { describe, expect, it } from 'vitest';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import {
  FULL_CASTER_SPELL_SLOTS, HALF_CASTER_SPELL_SLOTS_2014, HALF_CASTER_SPELL_SLOTS_2024, MULTICLASS_SPELL_SLOTS, PACT_MAGIC_SLOTS, THIRD_CASTER_SPELL_SLOTS,
  fifthEditionPreparedMax, highestSpellLevelFor, multiclassCasterLevel, mysticArcanumLevels, pactMagicSlots, singleClassSpellSlots, slotChips, spellSlotPools, standardSpellSlots,
  type CasterClass, type CasterKind, type SlotEdition,
} from '../rules/fifthEdition';
import { ASI_FEATURE, levelUp, type ClassProgression, type LibraryClass } from '../levelUp';
import { CreatedSlotsHook, addFeaturesWithUses, takeRest } from '../featureUses';
import { castLevels, castSlots, recordRiderUses, markSlot, recoverSlots, arcaneRecovery, sheetAfterCast } from '../sheetMechanics';
import { createSlotFromPoints, slotToPoints } from '../featureBlocks';

// Each row's counts from 1st level, "-" for none: SRD 5.1 and 5.2 Multiclass Spellcaster (also every full caster's own table).
const SRD_MULTICLASS = '2 3 42 43 432 433 4331 4332 43331 43332 433321 433321 4333211 4333211 43332111 43332111 433321111 433331111 433332111 433332211';
// SRD 5.1 Paladin and Ranger.
const SRD_HALF_2014 = '- 2 3 3 42 42 43 43 432 432 433 433 4331 4331 4332 4332 43331 43331 43332 43332';
// SRD 5.2 Paladin Features and Ranger Features.
const SRD_HALF_2024 = '2 2 3 3 42 42 43 43 432 432 433 433 4331 4331 4332 4332 43331 43331 43332 43332';
// SRD 5.1 Warlock and SRD 5.2 Warlock Features: slots@level.
const SRD_PACT = '1@1 2@1 2@2 2@2 2@3 2@3 2@4 2@4 2@5 2@5 3@5 3@5 3@5 3@5 3@5 3@5 4@5 4@5 4@5 4@5';

const rows = (text: string) => text.split(' ').map((row) => (row === '-' ? [] : [...row].map(Number)));
const nine = (row: readonly number[]) => Array.from({ length: 9 }, (_, i) => row[i] ?? 0);
const MC = rows(SRD_MULTICLASS);
const HALF = { '2014': rows(SRD_HALF_2014), '2024': rows(SRD_HALF_2024) };
const PACT = SRD_PACT.split(' ').map((cell) => cell.split('@').map(Number));
const EDITIONS: SlotEdition[] = ['2014', '2024'];
const KINDS: CasterKind[] = ['full', 'half', 'third', 'pact', 'none'];

/** The SRD rule, written apart from the module: who has Spellcasting, their own table alone, else the multiclass table. */
function oracle(parts: CasterClass[], edition: SlotEdition) {
  const halfFrom = edition === '2024' ? 1 : 2;
  const casters = parts.filter((p) => p.kind === 'full' || (p.kind === 'half' && p.level >= halfFrom) || (p.kind === 'third' && p.level >= 3));
  let slots = nine([]);
  if (casters.length === 1) {
    const { kind, level } = casters[0];
    // The third caster: no SRD; the multiclass table at a third of the level rounded up.
    slots = nine(kind === 'full' ? MC[level - 1] : kind === 'half' ? HALF[edition][level - 1] : MC[Math.floor((level + 2) / 3) - 1]);
  } else if (casters.length > 1) {
    let level = 0;
    for (const c of casters) {
      if (c.kind === 'full') level += c.level;
      else if (c.kind === 'half') level += edition === '2024' ? (c.level + 1) >> 1 : c.level >> 1;
      else level += (c.level - (c.level % 3)) / 3;
    }
    slots = nine(MC[level - 1]);
  }
  const warlock = parts.filter((p) => p.kind === 'pact').reduce((sum, p) => sum + p.level, 0);
  const pact = warlock > 0 ? { total: PACT[warlock - 1][0], level: PACT[warlock - 1][1] } : null;
  return { slots, pact, arcanum: [6, 7, 8, 9].filter((_, i) => warlock >= [11, 13, 15, 17][i]) };
}

/** Every split of 1 to 20 levels into one to four classes of any kinds (a kind may repeat), each once whatever the order. */
function* splits(): Generator<CasterClass[]> {
  const items = KINDS.flatMap((kind) => Array.from({ length: 20 }, (_, i) => ({ kind, level: i + 1 })));
  function* from(start: number, parts: CasterClass[], total: number): Generator<CasterClass[]> {
    if (parts.length > 0) yield parts;
    if (parts.length === 4) return;
    for (let i = start; i < items.length; i++) {
      if (total + items[i].level <= 20) yield* from(i, [...parts, items[i]], total + items[i].level);
    }
  }
  yield* from(0, [], 0);
}

describe('the SRD tables as the module holds them', () => {
  it('match the SRD text, row for row', () => {
    expect(MULTICLASS_SPELL_SLOTS.map(nine)).toEqual(MC.map(nine));
    expect(FULL_CASTER_SPELL_SLOTS.map(nine)).toEqual(MC.map(nine));
    expect(HALF_CASTER_SPELL_SLOTS_2014.map(nine)).toEqual(HALF['2014'].map(nine));
    expect(HALF_CASTER_SPELL_SLOTS_2024.map(nine)).toEqual(HALF['2024'].map(nine));
    expect(PACT_MAGIC_SLOTS.map((p) => [p.count, p.level])).toEqual(PACT);
    // Not SRD: a third of the level rounded up on the multiclass table, from 3rd.
    expect(THIRD_CASTER_SPELL_SLOTS.map(nine)).toEqual(Array.from({ length: 20 }, (_, i) => nine(i < 2 ? [] : MC[Math.ceil((i + 1) / 3) - 1])));
  });

  it.each(EDITIONS)('give each kind its own table, single-classed, levels 1 to 20 (%s)', (edition) => {
    for (let level = 1; level <= 20; level++) {
      expect(singleClassSpellSlots({ kind: 'full', level }, edition)).toEqual(nine(MC[level - 1]));
      expect(singleClassSpellSlots({ kind: 'half', level }, edition)).toEqual(nine(HALF[edition][level - 1]));
      expect(singleClassSpellSlots({ kind: 'third', level }, edition)).toEqual(nine(level < 3 ? [] : MC[Math.ceil(level / 3) - 1]));
      expect(singleClassSpellSlots({ kind: 'pact', level }, edition)).toEqual(nine([]));
      expect(singleClassSpellSlots({ kind: 'none', level }, edition)).toEqual(nine([]));
      expect(pactMagicSlots(level)).toEqual({ total: PACT[level - 1][0], level: PACT[level - 1][1] });
    }
  });
});

describe('every class split, levels 1 to 20, up to four classes', () => {
  it.each(EDITIONS)('gives the SRD standard slots and the warlock table pact pool (%s)', (edition) => {
    let count = 0;
    let mostMerged = 0;
    const failures: string[] = [];
    for (const parts of splits()) {
      count++;
      const got = spellSlotPools(parts, edition);
      const want = oracle(parts, edition);
      if (JSON.stringify(got) !== JSON.stringify(want)) {
        if (failures.length < 10) failures.push(`${JSON.stringify(parts)}: ${JSON.stringify(got)} != ${JSON.stringify(want)}`);
      }
      if (got.pact) mostMerged = Math.max(mostMerged, got.slots[got.pact.level - 1] + got.pact.total);
    }
    expect(failures).toEqual([]);
    expect(count).toBe(170585);
    // The most pips one level would show with the pact slots merged into it: four 1st-level slots and a 2nd-level warlock's two.
    expect(mostMerged).toBe(6);
  });
});

describe('a half caster that rounds up (`half-up`)', () => {
  // The slots of a full caster of level ceil(level / 2), by class level 1 to 20.
  const TABLE = Array.from({ length: 20 }, (_, i) => nine(MC[Math.ceil((i + 1) / 2) - 1]));

  it.each(EDITIONS)('has two 1st-level slots at class level 1 and its own table to level 20 (%s)', (edition) => {
    expect(standardSpellSlots([{ kind: 'half-up', level: 1 }], edition)).toEqual(nine([2]));
    expect(Array.from({ length: 20 }, (_, i) => singleClassSpellSlots({ kind: 'half-up', level: i + 1 }, edition))).toEqual(TABLE);
    // 1st-level spells from level 1, 2nd from 5, 3rd from 9, 4th from 13, 5th from 17.
    expect([1, 4, 5, 9, 13, 17, 20].map((level) => highestSpellLevelFor({ kind: 'half-up', level }, edition))).toEqual([1, 1, 2, 3, 4, 5, 5]);
  });

  it.each(EDITIONS)('counts half its levels, rounded up, beside another caster (%s)', (edition) => {
    // 3 levels and 1 wizard level: 2 + 1, a 3rd-level caster, slots 4/2. One level and one wizard level: 1 + 1, slots 3.
    expect(multiclassCasterLevel([{ kind: 'half-up', level: 3 }, { kind: 'full', level: 1 }], edition)).toBe(3);
    expect(standardSpellSlots([{ kind: 'half-up', level: 3 }, { kind: 'full', level: 1 }], edition)).toEqual(nine([4, 2]));
    expect(standardSpellSlots([{ kind: 'half-up', level: 1 }, { kind: 'full', level: 1 }], edition)).toEqual(nine([3]));
  });
});

describe('quirks', () => {
  it('a paladin 1 has no slots under 2014 and two under 2024', () => {
    expect(standardSpellSlots([{ kind: 'half', level: 1 }], '2014')).toEqual(nine([]));
    expect(standardSpellSlots([{ kind: 'half', level: 1 }], '2024')).toEqual(nine([2]));
  });

  it('rounds each half caster on its own: down under 2014, up under 2024', () => {
    const split: CasterClass[] = [{ kind: 'half', level: 3 }, { kind: 'half', level: 3 }];
    expect(multiclassCasterLevel(split, '2014')).toBe(2); // 1 + 1, not 6 / 2
    expect(multiclassCasterLevel(split, '2024')).toBe(4); // 2 + 2
    // The SRD's own examples: ranger 4 / wizard 3 (5.1) and ranger 4 / sorcerer 3 (5.2), both a 5th-level caster: 4/3/2.
    expect(standardSpellSlots([{ kind: 'half', level: 4 }, { kind: 'full', level: 3 }], '2014')).toEqual(nine([4, 3, 2]));
    expect(standardSpellSlots([{ kind: 'half', level: 4 }, { kind: 'full', level: 3 }], '2024')).toEqual(nine([4, 3, 2]));
    // A paladin 3 alone keeps its own table (3 slots), where the multiclass rule under 2014 would give 2.
    expect(standardSpellSlots([{ kind: 'half', level: 3 }], '2014')).toEqual(nine([3]));
    expect(standardSpellSlots([{ kind: 'half', level: 3 }, { kind: 'none', level: 5 }], '2014')).toEqual(nine([3]));
    // A paladin 1 under 2014 has no Spellcasting, so wizard 1 / paladin 1 reads the wizard's own table; under 2024 the multiclass table at 2.
    expect(standardSpellSlots([{ kind: 'half', level: 1 }, { kind: 'full', level: 1 }], '2014')).toEqual(nine([2]));
    expect(standardSpellSlots([{ kind: 'half', level: 1 }, { kind: 'full', level: 1 }], '2024')).toEqual(nine([3]));
    // Ranger 5 / paladin 5: 2 + 2 under 2014, 3 + 3 under 2024.
    expect(standardSpellSlots([{ kind: 'half', level: 5 }, { kind: 'half', level: 5 }], '2014')).toEqual(nine([4, 3]));
    expect(standardSpellSlots([{ kind: 'half', level: 5 }, { kind: 'half', level: 5 }], '2024')).toEqual(nine([4, 3, 3]));
  });

  it('keeps a warlock beside a full caster as two independent pools, warlock levels never counting', () => {
    expect(spellSlotPools([{ kind: 'pact', level: 5 }, { kind: 'full', level: 5 }], '2014')).toEqual({ slots: nine([4, 3, 2]), pact: { total: 2, level: 3 }, arcanum: [] });
    expect(multiclassCasterLevel([{ kind: 'pact', level: 10 }, { kind: 'full', level: 1 }], '2014')).toBe(1);
  });

  it('keeps slots above what a class can prepare for upcasting only', () => {
    // The SRD's ranger 4 / wizard 3: slots 4/3/2, wizard spells up to 2nd, ranger spells 1st, the 3rd-level slots for upcasting.
    expect(standardSpellSlots([{ kind: 'half', level: 4 }, { kind: 'full', level: 3 }], '2014')).toEqual(nine([4, 3, 2]));
    expect(highestSpellLevelFor({ kind: 'full', level: 3 }, '2014')).toBe(2);
    expect(highestSpellLevelFor({ kind: 'half', level: 4 }, '2014')).toBe(1);
    // Warlock 5 / wizard 1: 3rd-level pact slots, wizard spells of 1st level.
    expect(highestSpellLevelFor({ kind: 'pact', level: 5 }, '2014')).toBe(3);
    expect(highestSpellLevelFor({ kind: 'full', level: 1 }, '2014')).toBe(1);
    expect(highestSpellLevelFor({ kind: 'half', level: 1 }, '2014')).toBe(0);
    expect(highestSpellLevelFor({ kind: 'half', level: 1 }, '2024')).toBe(1);
  });

  it('gives a warlock alone pact slots and no table of the others', () => {
    expect(spellSlotPools([{ kind: 'pact', level: 11 }], '2024')).toEqual({ slots: nine([]), pact: { total: 3, level: 5 }, arcanum: [6] });
    expect(spellSlotPools([{ kind: 'pact', level: 1 }, { kind: 'none', level: 19 }], '2014').slots).toEqual(nine([]));
  });

  it('counts the Mystic Arcanum as uses by warlock level, not as slots', () => {
    expect([10, 11, 12, 13, 15, 17, 20].map(mysticArcanumLevels)).toEqual([[], [6], [6], [6, 7], [6, 7, 8], [6, 7, 8, 9], [6, 7, 8, 9]]);
    // Each arcanum is a tracker of its own, one use, back on a long rest.
    const at11 = addFeaturesWithUses([], [{ name: 'Mystic Arcanum (6th level)', description: '' }], {}, {});
    const at13 = addFeaturesWithUses(at11, [{ name: 'Mystic Arcanum (7th level)', description: '' }], {}, {});
    expect(at13).toEqual([
      { name: 'Mystic Arcanum (6th level)', description: '', uses: { max: 1, used: 0, recharge: 'long' } },
      { name: 'Mystic Arcanum (7th level)', description: '', uses: { max: 1, used: 0, recharge: 'long' } },
    ]);
  });
});

// ---------------------------------------------------------------------------
// The sheet: level-up, casting, rests
// ---------------------------------------------------------------------------

function progression(casterKind: CasterKind): ClassProgression {
  return { hitDie: 8, savingThrows: [], casterKind, subclassLevel: 3, levels: Array.from({ length: 20 }, (_, i) => ({ features: [4, 8, 12, 16, 19].includes(i + 1) ? [ASI_FEATURE] : [] })) };
}
const WIZARD: LibraryClass = { name: 'Wizard', source: 'srd', progression: progression('full') };
const DRUID: LibraryClass = { name: 'Druid', source: 'srd', progression: progression('full') };
const PALADIN: LibraryClass = { name: 'Paladin', source: 'srd', progression: progression('half') };
const WARLOCK: LibraryClass = { name: 'Warlock', source: 'srd', progression: progression('pact') };
const LIBRARY = [WIZARD, DRUID, PALADIN, WARLOCK];

const score = (s: number) => ({ score: s, modifier: Math.floor((s - 10) / 2) });
const slotsOf = (counts: number[], spent: number[] = []) =>
  Object.fromEntries(Array.from({ length: 9 }, (_, i) => [String(i + 1), { total: counts[i] ?? 0, expended: spent[i] ?? 0 }])) as never;

function sheet(classes: Array<{ name: string; level: number }>, over: Partial<FifthEditionCharacterData> = {}): FifthEditionCharacterData {
  const level = classes.reduce((sum, c) => sum + c.level, 0);
  return {
    characterName: 'Test', class: classes.map((c) => `${c.name} ${c.level}`).join(' / '), level, classes, race: 'Human', proficiencyBonus: 2,
    stats: { strength: score(10), dexterity: score(10), constitution: score(10), intelligence: score(16), wisdom: score(16), charisma: score(16) },
    hp: { maximum: 20, current: 20, temporary: 0 },
    spellcasting: { slots: slotsOf([]) },
    ...over,
  };
}

describe('level-up', () => {
  it("leaves a full caster's sheet in the shape it had: 4/3/3/1 gains no pact slots and no mode", () => {
    const druid = sheet([{ name: 'Druid', level: 7 }], { spellcasting: { slots: slotsOf([4, 3, 3, 1], [1]) } });
    const after = levelUp(druid, { cls: DRUID, hp: 'average', library: LIBRARY }).sheet;
    expect(after.spellcasting?.slots).toEqual(slotsOf([4, 3, 3, 2], [1]));
    expect(after.spellcasting).not.toHaveProperty('pactSlots');
    expect(after).not.toHaveProperty('slotsMode');
  });

  it('writes the pact slots apart from the others, never merged into a level', () => {
    // Wizard 4 / warlock 1 to warlock 2: four 1st-level slots and two pact slots of 1st level, six pips if merged.
    const before = sheet([{ name: 'Wizard', level: 4 }, { name: 'Warlock', level: 1 }], { spellcasting: { slots: slotsOf([4, 3]), pactSlots: { total: 1, level: 1, expended: 1 } } });
    const after = levelUp(before, { cls: WARLOCK, hp: 'average', library: LIBRARY }).sheet;
    expect(after.spellcasting?.slots).toEqual(slotsOf([4, 3]));
    expect(after.spellcasting?.pactSlots).toEqual({ total: 2, level: 1, expended: 1 });
  });

  it('follows the edition: a 2024 paladin has two slots at 1st level, a 2014 one none', () => {
    const fighter = sheet([], { level: 0, class: '', spellcasting: undefined });
    expect(levelUp(fighter, { cls: PALADIN, hp: 'average', library: LIBRARY, edition: '2024' }).sheet.spellcasting?.slots?.['1']).toEqual({ total: 2, expended: 0 });
    expect(levelUp(fighter, { cls: PALADIN, hp: 'average', library: LIBRARY, edition: '2014' }).sheet.spellcasting).toBeUndefined();
  });

  it('leaves typed slots alone (slotsMode manual)', () => {
    const typed = sheet([{ name: 'Wizard', level: 3 }], { slotsMode: 'manual', spellcasting: { slots: slotsOf([9]) } });
    expect(levelUp(typed, { cls: WIZARD, hp: 'average', library: LIBRARY }).sheet.spellcasting?.slots).toEqual(slotsOf([9]));
  });
});

describe('casting and rests', () => {
  const both = () => sheet([{ name: 'Wizard', level: 5 }, { name: 'Warlock', level: 5 }], {
    spellcasting: { slots: slotsOf([4, 3, 2]), pactSlots: { total: 2, level: 3, expended: 0 } },
  });

  it('offers every slot level from the spell up, upcast-only levels and the pact slots at theirs', () => {
    // A 1st-level spell: levels 2 and 3 are upcasts, whether or not the character has a spell of them; 3rd counts the pact slots too.
    expect(castLevels(both(), 1)).toEqual([{ level: 1, left: 4 }, { level: 2, left: 3 }, { level: 3, left: 4 }]);
    // Pact slots cast the wizard's spells too, and a pact slot goes first.
    const cast = sheetAfterCast(both(), 3, true);
    expect(cast.spellcasting?.pactSlots?.expended).toBe(1);
    expect(cast.spellcasting?.slots?.['3']).toEqual({ total: 2, expended: 0 });
    // A pact slot is marked by itself.
    expect(markSlot(both(), 'pact', true).spellcasting?.pactSlots?.expended).toBe(1);
  });

  it('brings the pact slots back on a short rest, everything on a long one', () => {
    const spent = { ...both(), spellcasting: { slots: slotsOf([4, 3, 2], [1, 1, 1]), pactSlots: { total: 2, level: 3, expended: 2 } } };
    const short = takeRest(spent, 'short').sheet;
    expect(short.spellcasting?.pactSlots?.expended).toBe(0);
    expect(short.spellcasting?.slots).toEqual(slotsOf([4, 3, 2], [1, 1, 1]));
    const long = takeRest(spent, 'long').sheet;
    expect(long.spellcasting?.pactSlots?.expended).toBe(0);
    expect(long.spellcasting?.slots).toEqual(slotsOf([4, 3, 2]));
    // A sheet saved before keeps its pact slots among the others: only a long rest restores them, as before.
    const old = sheet([{ name: 'Warlock', level: 3 }], { spellcasting: { slots: slotsOf([0, 2], [0, 2]) } });
    expect(takeRest(old, 'short').sheet.spellcasting).toEqual(old.spellcasting);
  });

  it('lets created slots vanish on a long rest through the hook (a stub until the sorcery points land)', () => {
    type WithCreated = FifthEditionCharacterData & { createdSlotsStub?: number[] };
    const stub: CreatedSlotsHook = (s) => {
      const { createdSlotsStub = [], ...rest } = s as WithCreated;
      return { sheet: rest, vanished: createdSlotsStub.length };
    };
    const sorcerer = { ...sheet([{ name: 'Wizard', level: 5 }]), createdSlotsStub: [1, 2] } as WithCreated;
    const long = takeRest(sorcerer, 'long', undefined, stub);
    expect(long.sheet).not.toHaveProperty('createdSlotsStub');
    expect(long.changes).toContain('Created spell slots vanished: 2');
    expect(takeRest(sorcerer, 'short', undefined, stub).sheet).toHaveProperty('createdSlotsStub', [1, 2]);
  });

  it('turns sorcery points into a slot and a slot into points; created slots vanish on a long rest', () => {
    const pool = { name: 'Sorcery Points', description: '', pool: { max: 5, used: 0, recharge: 'long' as const } };
    const sorcerer = sheet([{ name: 'Sorcerer', level: 5 }], { featuresAndTraits: [pool], spellcasting: { slots: slotsOf([4, 3, 2]) } });
    // A 2nd-level slot costs 3 points (SRD 5.1 and 5.2).
    const made = createSlotFromPoints(sorcerer, 0, 'Sorcery Points', 2);
    expect(made.spellcasting?.slots?.['2']).toEqual({ total: 4, expended: 0 });
    expect(made.spellcasting?.createdSlots).toEqual({ 2: 1 });
    expect(made.featuresAndTraits?.[0]).toMatchObject({ pool: { used: 3 } });
    expect(() => createSlotFromPoints(made, 0, 'Sorcery Points', 2)).toThrow('costs 3');
    // 2024: a 4th-level slot needs sorcerer level 7.
    expect(() => createSlotFromPoints(sorcerer, 0, 'Sorcery Points', 4, '2024')).toThrow('sorcerer level 7');
    // A 1st-level slot spent for one point back.
    const back = slotToPoints(made, 0, 'Sorcery Points', 1);
    expect(back.spellcasting?.slots?.['1']).toEqual({ total: 4, expended: 1 });
    expect(back.featuresAndTraits?.[0]).toMatchObject({ pool: { used: 2 } });
    // The long rest: the created 2nd-level slot is gone, the rest restored, the points back.
    const rested = takeRest({ ...made, spellcasting: { ...made.spellcasting, slots: slotsOf([4, 4, 2], [1, 4]) } }, 'long');
    expect(rested.sheet.spellcasting?.slots).toEqual(slotsOf([4, 3, 2]));
    expect(rested.sheet.spellcasting).not.toHaveProperty('createdSlots');
    expect(rested.changes).toContain('Created spell slots vanished: 1');
  });

  it('keeps a created slot through a level-up, and the long rest after it ends on the new table', () => {
    const pool = { name: 'Sorcery Points', description: '', pool: { max: 5, used: 0, recharge: 'long' as const } };
    const sorcerer = sheet([{ name: 'Sorcerer', level: 5 }], { featuresAndTraits: [pool], spellcasting: { slots: slotsOf([4, 3, 2]) } });
    const made = createSlotFromPoints(sorcerer, 0, 'Sorcery Points', 2);
    const SORCERER: LibraryClass = { name: 'Sorcerer', source: 'srd', progression: progression('full') };
    const up = levelUp(made, { cls: SORCERER, hp: 'average', library: [...LIBRARY, SORCERER] });
    expect(up.sheet.spellcasting?.slots?.['2']).toEqual({ total: 4, expended: 0 });
    expect(takeRest(up.sheet, 'long').sheet.spellcasting?.slots).toEqual(slotsOf([4, 3, 3]));
  });

  it("gives a druid's Natural Recovery the limits of Arcane Recovery: half the level up, nothing above 5th", () => {
    const druid = sheet([{ name: 'Druid', level: 5 }], {
      featuresAndTraits: [{ name: 'Natural Recovery', description: '' }],
      spellcasting: { slots: slotsOf([4, 3, 2], [2, 1, 1]) },
    });
    expect(arcaneRecovery(druid)).toMatchObject({ name: 'Natural Recovery', budget: 3 });
    expect(recoverSlots(druid, [1, 2]).spellcasting?.slots).toEqual(slotsOf([4, 3, 2], [1, 0, 1]));
    expect(() => recoverSlots(druid, [3, 1])).toThrow('at most 3');
    expect(() => recoverSlots(recoverSlots(druid, [1]), [1])).toThrow('used until the next long rest');
    // Pact slots are spell slots: offered after the levels, counted at their level.
    const pact = { ...druid, spellcasting: { ...druid.spellcasting, pactSlots: { total: 2, expended: 2, level: 2 } } };
    expect(arcaneRecovery(pact)?.spent.slice(-1)[0]).toEqual({ pool: 'pact', level: 2, expended: 2 });
    expect(recoverSlots(pact, ['pact', 1]).spellcasting?.pactSlots).toEqual({ total: 2, expended: 1, level: 2 });
    expect(() => recoverSlots(pact, ['pact', 'pact'])).toThrow('at most 3');
  });
});

describe('the slot chips and the prepared maximum', () => {
  it('lists each level with slots, then a Pact chip', () => {
    const data = { spellcasting: { slots: slotsOf([4, 3, 2], [1]), pactSlots: { total: 2, level: 3, expended: 1 } } };
    expect(slotChips(data)).toEqual([
      { label: '1', level: 1, total: 4, expended: 1 },
      { label: '2', level: 2, total: 3, expended: 0 },
      { label: '3', level: 3, total: 2, expended: 0 },
      { label: 'Pact', level: 3, total: 2, expended: 1 },
    ]);
    expect(slotChips({ spellcasting: { slots: slotsOf([2]) } })).toEqual([{ label: '1', level: 1, total: 2, expended: 0 }]);
  });

  it('works out the maximum per class where spells name their class, and the sum otherwise', () => {
    const spells = [
      { level: 1, name: 'A', prepared: true, ritual: false, concentration: false, class: 'Cleric' },
      { level: 1, name: 'B', prepared: true, ritual: false, concentration: false, class: 'Wizard' },
      { level: 1, name: 'C', prepared: true, ritual: false, concentration: false },
    ];
    const data = sheet([{ name: 'Cleric', level: 3 }, { name: 'Wizard', level: 2 }], { spellcasting: { spells } });
    const limit = fifthEditionPreparedMax(data);
    expect(limit.max).toBe(3 + 3 + 2 + 3); // the sum, as before
    expect(limit.byClass).toEqual([{ name: 'Cleric', max: 6, prepared: 1 }, { name: 'Wizard', max: 5, prepared: 1 }]);
    expect(fifthEditionPreparedMax({ ...data, spellcasting: { spells: spells.map(({ class: _c, ...s }) => s) } }).byClass).toBeUndefined();
  });
});

describe('castSlots', () => {
  const slot = (total: number, expended = 0) => ({ total, expended });
  const sheet = (slots: Record<string, { total: number; expended: number }>, pactSlots?: { level: number; total: number; expended: number }) =>
    ({ spellcasting: { slots, ...(pactSlots && { pactSlots }) } }) as unknown as FifthEditionCharacterData;

  it('leaves a sheet with one kind of slot as it was', () => {
    expect(castSlots(sheet({ 1: slot(4), 2: slot(2, 2) }), 1, false)).toEqual([{ level: 1, left: 4 }]);
    expect(castSlots(sheet({}, { level: 3, total: 2, expended: 1 }), 1, false)).toEqual([{ level: 3, left: 1, pactOnly: true }]);
  });

  it('gives the pact slots a row of their own, and keeps the empty kind of a level that has some left', () => {
    const both = sheet({ 1: slot(4, 4), 2: slot(3), 3: slot(2, 2) }, { level: 3, total: 2, expended: 0 });
    expect(castSlots(both, 1, false)).toEqual([{ level: 2, left: 3, pool: 2 }, { level: 3, left: 0, pool: 3 }, { level: 3, left: 2, pool: 'pact' }]);
    expect(castSlots(both, 1, true).map((s) => s.pool)).toEqual([1, 2, 3, 'pact']);
    // By hand, with no slot of the spell's level or above: its own level, as before.
    expect(castSlots(sheet({ 1: slot(4) }, { level: 1, total: 1, expended: 0 }), 5, true)).toEqual([{ level: 5, left: 0 }]);
  });

  it('spends the kind chosen, and refuses one that is gone', () => {
    const both = sheet({ 3: slot(2) }, { level: 3, total: 2, expended: 1 });
    expect(sheetAfterCast(both, 3, true, 3).spellcasting).toMatchObject({ slots: { 3: slot(2, 1) }, pactSlots: { expended: 1 } });
    const pact = sheetAfterCast(both, 3, true, 'pact');
    expect(pact.spellcasting).toMatchObject({ slots: { 3: slot(2) }, pactSlots: { expended: 2 } });
    expect(() => sheetAfterCast(pact, 3, true, 'pact')).toThrow('No pact spell slot left.');
    const smite = recordRiderUses(both, [{ id: 'a', name: 'Divine Smite', spend: 3, pool: 3 }]);
    expect(smite.spellcasting).toMatchObject({ slots: { 3: slot(2, 1) }, pactSlots: { expended: 1 } });
    expect(smite.riderUses).toEqual([{ id: 'a', name: 'Divine Smite' }]);
  });
});
