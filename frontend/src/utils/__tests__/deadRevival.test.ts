import { describe, expect, it } from 'vitest';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { checkTerms, deathSaveBonus, deathSpellHint, fadedModifiers, revival, revivalPenaltyModifiers, sheetModifiers } from '../rules/effects';
import { deathSaveStatus, stabilize } from '../rules/hitPoints';
import { lastingEntry } from '@/utils/rules/effects/lasting';
import { addEffect, reviveSheet, stabilizeSheet } from '../sheetMechanics';
import { takeRest } from '../featureUses';
import { outcomeText } from '@/components/character/useDeathSaves';

const sheet = (over: Record<string, unknown> = {}): FifthEditionCharacterData => ({
  level: 5, hp: { current: 0, maximum: 30, temporary: 0 }, stats: { strength: { score: 10, modifier: 0 } }, ...over,
} as unknown as FifthEditionCharacterData);

describe('stable and dead', () => {
  it('stabilizing a dying creature clears both counters and reads stable; dead or stable ones are left', () => {
    expect(stabilize({ successes: 1, failures: 2 })).toMatchObject({ proposed: { successes: 3, failures: 0 }, reason: 'stabilized', applied: true, stable: true, dead: false });
    expect(stabilize({ successes: 0, failures: 3 })).toBeNull();
    expect(stabilize({ successes: 3, failures: 0 })).toBeNull();
    expect(deathSaveStatus(stabilize(undefined)!.proposed)).toEqual({ dead: false, stable: true });
  });
  it('stabilizeSheet works only at 0 hit points', () => {
    expect(stabilizeSheet(sheet({ deathSaves: { successes: 0, failures: 2 } })).deathSaves).toEqual({ successes: 3, failures: 0 });
    const up = sheet({ hp: { current: 4, maximum: 30 }, deathSaves: { successes: 0, failures: 2 } });
    expect(stabilizeSheet(up)).toBe(up);
    const dead = sheet({ deathSaves: { successes: 0, failures: 3 } });
    expect(stabilizeSheet(dead)).toBe(dead);
  });
  it('says the stable hint with the outcome', () => {
    expect(outcomeText({ reason: 'stabilized', dead: false, stable: true })).toBe('no more death saves, stable (regains 1 hit point after 1d4 hours)');
    expect(outcomeText({ reason: 'failure', dead: true, stable: false })).toBe('1 failure, dead');
  });
});

describe('revival spells', () => {
  it('knows the four SRD revivals and not Reincarnate', () => {
    expect(revival('Revivify')).toEqual({ hp: 1, penalty: 0, within: 'up to 1 minute' });
    expect(revival(' raise dead ')).toMatchObject({ hp: 1, penalty: 4 });
    expect(revival('Resurrection')).toMatchObject({ hp: 'full', penalty: 4 });
    expect(revival('True Resurrection')).toMatchObject({ hp: 'full', penalty: 0 });
    expect(revival('Reincarnate')).toBeUndefined();
    expect(deathSpellHint('Fireball')).toBeNull();
    expect(deathSpellHint('Revivify')).toBe('a creature dead up to 1 minute returns with 1 hit point');
    expect(deathSpellHint('Spare the Dying')).toBe('a creature at 0 hit points becomes stable');
  });
  it('Revivify gives 1 hit point and clears the death saves, with no penalty', () => {
    const out = reviveSheet(sheet({ deathSaves: { successes: 1, failures: 3 } }), 'Revivify', 'x');
    expect(out.hp?.current).toBe(1);
    expect(out.deathSaves).toEqual({ successes: 0, failures: 0 });
    expect(out.activeEffects).toBeUndefined();
  });
  it('True Resurrection and Resurrection give all hit points; the penalty only after Resurrection', () => {
    expect(reviveSheet(sheet(), 'True Resurrection', 'x')).toMatchObject({ hp: { current: 30 } });
    expect(reviveSheet(sheet(), 'True Resurrection', 'x').activeEffects).toBeUndefined();
    expect(reviveSheet(sheet(), 'Resurrection', 'x')).toMatchObject({ hp: { current: 30 }, activeEffects: [{ fades: true }] });
    expect(() => reviveSheet(sheet(), 'Fireball', 'x')).toThrow(/does not bring/);
    // A drain the DM gave outlasts death: full hit points are those of the lowered maximum.
    const drain = lastingEntry({ kind: 'hpMax', reduceBy: 12 }, { id: 'd', source: 'Wraith', ends: 'greaterRestoration', givenAt: '2026-12-21T10:00:00.000Z' });
    expect(reviveSheet(sheet({ activeEffects: [drain] }), 'True Resurrection', 'x')).toMatchObject({ hp: { current: 18 }, activeEffects: [{ id: 'd' }] });
  });
  it('Raise Dead takes 4 off attack rolls, saves, checks and death saves, and a bigger penalty replaces none twice', () => {
    const out = reviveSheet(sheet({ deathSaves: { successes: 0, failures: 3 } }), 'Raise Dead', 'p');
    expect(out.hp?.current).toBe(1);
    expect(out.activeEffects).toHaveLength(1);
    expect(checkTerms(out, 'str', sheetModifiers(out))).toEqual([{ label: 'Returned from death', amount: -4, kind: 'effect' }]);
    expect(deathSaveBonus(out)).toBe(-4);
    expect(reviveSheet(out, 'Raise Dead', 'q').activeEffects).toHaveLength(1);
  });
});

describe('the penalty fades with long rests', () => {
  const raised = () => reviveSheet(sheet(), 'Raise Dead', 'p');
  it('is 1 less after each long rest and gone after four, a short rest leaves it', () => {
    let current = raised();
    expect(takeRest(current, 'short').sheet.activeEffects).toEqual(current.activeEffects);
    const seen: number[] = [];
    for (let i = 0; i < 4; i++) {
      const rested = takeRest(current, 'long');
      current = rested.sheet;
      seen.push(deathSaveBonus(current));
      expect(rested.changes).toContain(i < 3 ? `Returned from death penalty -${3 - i}` : 'Returned from death penalty gone');
    }
    expect(seen).toEqual([-3, -2, -1, 0]);
    expect(current.activeEffects).toEqual([]);
  });
  it('never ends by `until`, even if a stored sheet says long', () => {
    const odd = { ...raised(), activeEffects: raised().activeEffects!.map((e) => ({ ...e, until: 'long' as const })) };
    expect(deathSaveBonus(takeRest(odd, 'long').sheet)).toBe(-3);
  });
  it('fadedModifiers leaves other modifiers alone', () => {
    const keep = { kind: 'bonus', target: 'ac', amount: 1 } as const;
    expect(fadedModifiers([keep, ...revivalPenaltyModifiers(1)])).toEqual([keep]);
  });
});

describe('the hand-added effect named after the spell', () => {
  it('Raise Dead by name carries the fading penalty, whatever `until` was chosen; Revivify adds none', () => {
    const out = addEffect(sheet(), { id: 'a', name: 'Raise Dead', until: 'long' });
    expect(out.activeEffects?.[0]).toMatchObject({ until: 'manual', fades: true });
    expect(deathSaveBonus(out)).toBe(-4);
    expect(addEffect(sheet(), { id: 'b', name: 'Revivify', until: 'long' }).activeEffects?.[0]).toEqual({ id: 'b', name: 'Revivify', until: 'long' });
  });
});
