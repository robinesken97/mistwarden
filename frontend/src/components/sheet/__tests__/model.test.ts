import { describe, expect, it, vi } from 'vitest';
import { sheetCore } from '../model/core';
import { headModel, type HeadInput } from '../model/head';
import { tabModel } from '../model/tabs';
import { aldric, bear, character, effect, inForm } from './fixtures';

const core = (data: object = aldric, effects = [] as ReturnType<typeof effect>[], rules?: object) =>
  sheetCore({ character: character(data), rollRules: rules }, effects);
const tokens = (data: object, tokenConditions: string[]) => core(data, [], { tokenConditions });
const input = (over: Partial<HeadInput> = {}): HeadInput =>
  ({ onRoll: vi.fn(), movementCounted: false, gameSystem: 'FIFTH_EDITION', characterName: 'Aldric', ...over });
const bless = effect('Bless', { effect: { name: 'Bless', source: { kind: 'spell', name: 'Bless' }, modifiers: [{ kind: 'bonus', target: 'attack.all', dice: { count: 1, sides: 4 } }, { kind: 'bonus', target: 'save.all', dice: { count: 1, sides: 4 } }] } as never });

describe('the sheet model', () => {
  it('head: figures, states, hit points and saves with their rolls', () => {
    const head = headModel(core(), input());
    expect(head.type).toEqual(['Human', 'Paladin 5', 'Lawful Good']);
    expect(head.rings.map((r) => r.label)).toEqual(['Concentrating on Bless', 'Deafened']);
    expect(head.rings.map((r) => r.tone)).toEqual(['concentration', 'harms']);
    expect(head.inspiration).toBe(1);
    expect(head.hp).toEqual({ current: 38, max: 44, temp: 5 });
    expect(head.facts.map((f) => `${f.word} ${f.figure}`)).toEqual(['AC 18', 'Speed 30', 'Initiative +0', 'Prof. +3']);
    expect(head.abilities[0]).toMatchObject({ modifier: '+4', score: 18, check: { expression: '1d20+4', purpose: 'Strength Check' } });
    expect(head.saves.find((s) => s.ability === 'charisma')).toMatchObject({ bonus: '+6', proficient: true, save: { expression: '1d20+6', purpose: 'Charisma Save' } });
    expect(head.abilities.find((a) => a.ability === 'intelligence')).toMatchObject({ modifier: '−1', check: { expression: '1d20-1' } });
    expect(head.turn).toBeUndefined();
  });

  it('head: what an effect adds goes into the roll, a hidden one only into what the sheet shows on a secret roll', () => {
    expect(headModel(core(aldric, [bless]), input()).saves[0]!.save!.expression).toBe('1d20+1d4+4');
    const hidden = { ...bless, hidden: true } as typeof bless;
    const open = headModel(core(aldric, [hidden]), input()).saves[0]!;
    expect(open.save!.expression).toBe('1d20+4');
    expect(open.save!.workings.hints).toContain('A hidden effect is not counted, the roll is public.');
    expect(headModel(core(aldric, [hidden], { secret: true }), input()).saves[0]!.save!.expression).toBe('1d20+1d4+4');
  });

  it('head: dying, stable and exhaustion; no rolls without a roller', () => {
    const down = { ...aldric, hp: { current: 0, maximum: 44, temporary: 0 } };
    expect(headModel(core(down), input()).hp!.word).toBe('Dying');
    expect(headModel(core({ ...down, deathSaves: { successes: 3, failures: 0 } }), input()).hp!.word).toBe('Stable');
    expect(headModel(core({ ...down, exhaustionLevel: 6 }), input()).hp).toMatchObject({ word: 'Dead', note: 'dead: exhaustion 6' });
    expect(headModel(core(), input({ onRoll: undefined })).saves[0]!.save).toBeUndefined();
  });

  it('head: the turn is spent or not, movement only where counted', () => {
    const combatant = { economy: { action: true, bonus: false, reaction: false, movementFt: 10, budgetFt: 30 } };
    expect(headModel(core(), input({ combatant, movementCounted: true })).turn).toEqual({ action: { left: 0 }, bonus: { left: 1 }, reaction: { left: 1 }, movement: { left: 20 } });
    expect(headModel(core(), input({ combatant })).turn).not.toHaveProperty('movement');
  });

  it('head: the token\'s copy of a condition is not a second one, Exhausted is the level', () => {
    const tired = { ...aldric, conditions: ['deafened', 'exhausted'], exhaustionLevel: 2 };
    const both = tokens(tired, ['Deafened', 'Exhausted']);
    expect(headModel(both, input()).rings.map((r) => r.label)).toEqual(['Concentrating on Bless', 'Deafened', 'Exhaustion 2']);
    expect(tabModel(both, 0)[3]).toMatchObject({ badge: '2' });
    // Without a level there is no other ring to say it, and the rolls count it.
    expect(core({ ...aldric, conditions: ['exhausted'] }).mods.conditions).toEqual(['Exhausted']);
  });

  it('head: what fails a save says so, not where the roll is the player\'s', () => {
    const fails = (data: object, rules?: object) => headModel(core(data, [], rules), input({ ...(rules && { rollRules: rules }) })).saves.filter((s) => s.fail).map((s) => s.ability);
    for (const condition of ['stunned', 'paralyzed', 'petrified', 'unconscious']) {
      expect(fails({ ...aldric, conditions: [condition] })).toEqual(['strength', 'dexterity']);
    }
    expect(fails(aldric)).toEqual([]);
    expect(fails({ ...aldric, conditions: ['stunned'] }, { automation: { conditionsOnRolls: 'manual' } })).toEqual([]);
  });

  it('head: down there is no concentration, turn or inspiration; dead, no ring and every save dim', () => {
    const combatant = {};
    const down = { ...aldric, conditions: [], hp: { current: 0, maximum: 44, temporary: 0 } };
    for (const deathSaves of [{ successes: 1, failures: 2 }, { successes: 3, failures: 0 }]) {
      const head = headModel(core({ ...down, deathSaves }), input({ combatant }));
      expect(head.rings.map((r) => r.label)).toEqual(['Unconscious']);
      expect(head).toMatchObject({ inspiration: 0, turn: undefined });
      expect(head.saves.filter((s) => s.fail).map((s) => s.ability)).toEqual(['strength', 'dexterity']);
    }
    const dead = headModel(core({ ...down, conditions: ['prone'], deathSaves: { successes: 0, failures: 3 } }), input({ combatant }));
    expect(dead).toMatchObject({ rings: [], inspiration: 0, turn: undefined });
    expect(dead.saves.every((s) => s.dim && !s.fail)).toBe(true);
  });

  it('head: in a form its figures and no class line; the own page keeps both and rests the body\'s saves', () => {
    const own = { character: inForm(), form: bear };
    const shape = sheetCore(own, []);
    expect(headModel(shape, input())).toMatchObject({ name: 'Brown Bear', type: [], hp: { current: 34, max: 34 } });
    const page = sheetCore(own, [], true);
    const head = headModel(page, input({ characterName: 'Row name' }));
    expect(head).toMatchObject({ name: 'Aldric', type: ['Human', 'Paladin 5', 'Lawful Good'], hp: { current: 38, max: 44 } });
    expect(head.saves.filter((s) => s.dim).map((s) => s.ability)).toEqual(['strength', 'dexterity', 'constitution']);
    expect(page.onOwnPage).toBe(true);
  });

  it('head: a heavy load slows the character and is told to the rolls', () => {
    const loaded = { ...aldric, inventory: [{ name: 'Anvil', weight: 200, quantity: 1 }] };
    const heavy = core(loaded, [], { rules: { encumbrance: 'variant' } });
    expect(headModel(heavy, input()).facts.find((f) => f.id === 'speed')!.figure).toBe('10');
    expect(heavy.heavy).toBe(true);
    expect(core(loaded).heavy).toBe(false);
  });

  it('tabs: Spells only with spells, the Effects count', () => {
    expect(tabModel(core(), 2).map((t) => t.id)).toEqual(['sheet', 'inventory', 'spells', 'effects']);
    expect(tabModel(core(), 2)[3]).toMatchObject({ badge: '3' });
    const { spellcasting: _spells, conditions: _conditions, ...fighter } = aldric;
    expect(tabModel(core(fighter), 0).map((t) => t.id)).toEqual(['sheet', 'inventory', 'effects']);
    expect(tabModel(core(fighter), 0)[2]!.badge).toBeUndefined();
  });
});
