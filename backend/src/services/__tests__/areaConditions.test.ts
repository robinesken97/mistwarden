// Added for Mistwarden on 2026-12-25.
/**
 * The condition an area gives on a failed save (services/areaConditions.ts): the SRD 5.1 spell table, what ends it,
 * what `area:add` takes and what a campaign archive carries.
 */

import type { MapArea } from '@prisma/client';
import { SPELL_AREA_CONDITIONS, conditionBond, readConditionSource, conditionSourceId, withSpellCondition } from '../areaConditions';
import { areaForArchive } from '../mapAreas';
import { zoneEffect } from '../areaZones';
import { CONDITION_AREA_SAVES } from '../../validators/areaLimits';
import { AREA_CONDITION_FIELDS_REFUSAL, AREA_CONDITION_WITHOUT_SAVE_REFUSAL, NewAreaSchema } from '../../validators/areas';

const placed = (over: Record<string, unknown> = {}) => ({ shape: 'cube', anchorX: 100, anchorY: 100, sizeFt: 20, ...over });
const parsed = (over: Record<string, unknown> = {}) => NewAreaSchema.parse(placed(over));
const refusal = (over: Record<string, unknown>) => NewAreaSchema.safeParse(placed(over)).error?.issues[0]?.message;

describe('the SRD spells whose area gives a condition', () => {
  it('names each with its save, its moments and what it gives', () => {
    const rows = Object.entries(SPELL_AREA_CONDITIONS).map(([name, s]) => [name, s.condition, s.save, s.when, s.lasts, s.damage?.dice ?? null]);
    expect(rows).toEqual([
      ['entangle', 'restrained', 'str', 'appear', 'area', null],
      ['web', 'restrained', 'dex', 'enter', 'inside', null],
      ['grease', 'prone', 'dex', 'appearEnterTurnEnd', 'removed', null],
      ['sleet storm', 'prone', 'dex', 'enter', 'removed', null],
      ['black tentacles', 'restrained', 'dex', 'enter', 'area', '3d6'],
    ]);
  });

  it('tells the card the same save for each (constants/areaLimits.ts)', () => {
    expect(CONDITION_AREA_SAVES).toEqual(Object.fromEntries(Object.entries(SPELL_AREA_CONDITIONS).map(([name, s]) => [name, s.save])));
  });

  it('fills an area of one of them that names no condition, and the dice it has none of', () => {
    expect(withSpellCondition(parsed(), 'Web')).toMatchObject({ condition: 'restrained', conditionLasts: 'inside', saveAbility: 'dex', damage: null, damageWhen: 'enter' });
    expect(withSpellCondition(parsed(), 'Black Tentacles')).toMatchObject({ condition: 'restrained', saveAbility: 'dex', damage: '3d6', damageType: 'bludgeoning' });
    for (const area of [withSpellCondition(parsed(), 'Grease'), withSpellCondition(parsed(), 'Entangle')]) expect(NewAreaSchema.safeParse(area).success).toBe(true);
  });

  it('leaves Stinking Cloud, a trigger and an area with its own condition as sent', () => {
    for (const [area, spell] of [[parsed(), 'Stinking Cloud'], [parsed({ kind: 'trigger' }), 'Web'], [parsed({ saveAbility: 'con', condition: 'poisoned' }), 'Web'], [parsed(), null]] as const) {
      expect(withSpellCondition(area, spell)).toBe(area);
    }
  });
});

describe('what ends a condition', () => {
  const area = (over: Partial<MapArea>) => ({ kind: 'area', onceOnly: true, conditionLasts: null, concentrationOf: null, ...over });

  it('is leaving, the area ending, or neither', () => {
    expect(conditionBond(area({}))).toBe('inside');
    expect(conditionBond(area({ conditionLasts: 'area' }))).toBe('bound');
    expect(conditionBond(area({ conditionLasts: 'removed' }))).toBe('free');
    expect(conditionBond(area({ conditionLasts: 'rounds' }))).toBe('free');
    expect(conditionBond(area({ conditionLasts: 'save', concentrationOf: 'c' }))).toBe('bound');
    // A once-only trigger is gone as it fires.
    expect(conditionBond(area({ kind: 'trigger' }))).toBe('free');
  });

  it('is read back from the row\'s source id; a zone\'s and an aura\'s id are no condition\'s', () => {
    expect(readConditionSource(conditionSourceId('bound', 'abc'))).toEqual({ bond: 'bound', areaId: 'abc' });
    expect(readConditionSource('abc')).toBeNull();
    expect(readConditionSource('aura:m:t:e')).toBeNull();
  });
});

describe('area:add and the archive', () => {
  it('refuses a condition without a save, and fields that do not fit how long it lasts', () => {
    expect(refusal({ condition: 'prone' })).toBe(AREA_CONDITION_WITHOUT_SAVE_REFUSAL);
    for (const over of [{ conditionLasts: 'inside' }, { conditionLasts: 'rounds' }, { conditionLasts: 'save' }, { conditionSave: 'con' }, { conditionRounds: 3 }]) {
      expect(refusal({ saveAbility: 'con', ...(!('conditionLasts' in over && over.conditionLasts === 'inside') && { condition: 'poisoned' }), ...over })).toBe(AREA_CONDITION_FIELDS_REFUSAL);
    }
    expect(refusal({ saveAbility: 'con', condition: 'poisoned', conditionLasts: 'save', conditionSave: 'con', conditionRounds: 600 })).toBeUndefined();
  });

  const row = (over: Partial<MapArea>): MapArea => ({ ...parsed(), id: 'a', mapId: 'm', authorId: 'gm', createdAt: new Date(0), ...over }) as MapArea;

  it('carries the four fields out and in again', () => {
    const fields = { saveAbility: 'con', condition: 'poisoned', conditionLasts: 'save', conditionRounds: 600, conditionSave: 'con' };
    expect(NewAreaSchema.parse(areaForArchive(row(fields), 'gm'))).toMatchObject(fields);
  });

  it('loads an archive from before them', () => {
    const { condition: _a, conditionLasts: _b, conditionRounds: _c, conditionSave: _d, ...old } = areaForArchive(row({}), 'gm');
    expect(NewAreaSchema.parse(old)).toMatchObject({ condition: null, conditionLasts: null, conditionRounds: null, conditionSave: null });
  });

  it('marks who stands in a zone with a condition as one with dice does', () => {
    expect(zoneEffect({ id: 'a', label: 'Web', effect: 'none', damage: null, condition: 'restrained' }, 0)).toMatchObject({ name: 'Web', modifiers: [] });
    expect(zoneEffect({ id: 'a', label: 'Grease', effect: 'none', damage: null, condition: 'prone', damageWhen: 'appearEnterTurnEnd' }, 0)).toBeNull();
    expect(zoneEffect({ id: 'a', label: 'Fog', effect: 'none', damage: null }, 0)).toBeNull();
  });
});
