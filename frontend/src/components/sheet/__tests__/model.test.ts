import type { NpcStatBlock } from '@/types';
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

  it('head: a saving throw the sheet does not store counts as not proficient', () => {
    const head = headModel(core({ ...aldric, savingThrows: {} }), input());
    expect(head.saves).toHaveLength(6);
    expect(head.saves[0]).toMatchObject({ ability: 'strength', bonus: '+4', save: { expression: '1d20+4' } });
    expect(head.saves.some((s) => s.proficient)).toBe(false);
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
    // An unknown speed has no budget: the feet moved are still said.
    const unknown = { economy: { ...combatant.economy, budgetFt: null } };
    expect(headModel(core(), input({ combatant: unknown, movementCounted: true })).turn).toMatchObject({ movement: { left: null, label: 'Moved 10 ft' } });
    // A reader the server tells no budget (another's sheet) reads nothing of the feet.
    const untold = { ...unknown, economy: { ...unknown.economy!, budgetFt: undefined } };
    expect(headModel(core(), input({ combatant: untold, movementCounted: true })).turn).not.toHaveProperty('movement');
  });

  it('head: the token\'s copy of a condition is not a second one, Exhausted is the level', () => {
    const tired = { ...aldric, conditions: ['deafened', 'exhausted'], exhaustionLevel: 2 };
    const both = tokens(tired, ['Deafened', 'Exhausted']);
    expect(headModel(both, input()).rings.map((r) => r.label)).toEqual(['Concentrating on Bless', 'Deafened', 'Exhaustion 2']);
    expect(tabModel(both, [], 'c1')[3]).toMatchObject({ badge: '4' });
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

  it('head: in a form the name stays and the type line is the form’s, its name left to the switch', () => {
    const printed = { creatureType: 'Large beast', challengeRating: '1' } as NpcStatBlock;
    const form = { ...bear, printed, speeds: { ...bear.speeds, climb: 30 } };
    const own = { character: inForm(), form };
    const head = headModel(sheetCore(own, []), input());
    expect(head).toMatchObject({ name: 'Aldric', type: ['Large beast', 'CR 1'], hp: { current: 34, max: 34 } });
    expect(head.facts.map((f) => f.word)).toEqual(['AC', 'Walk', 'Climb', 'Init.', 'Prof.']);
    expect(head.rings.map((r) => r.label)).toContain('Wild Shape: Brown Bear');
    const page = headModel(sheetCore(own, [], true), input({ characterName: 'Row name' }));
    expect(page).toMatchObject({ name: 'Aldric', type: ['Human', 'Paladin 5', 'Lawful Good'], hp: { current: 38, max: 44 } });
    expect(page.rings.map((r) => r.label)).toContain('Wild Shape: Brown Bear');
    // Only the attacks are dimmed on the own page; the figures and saves stay.
    expect([...page.abilities, ...page.saves].some((v) => v.dim)).toBe(false);
  });

  it('head: a token\'s "Concentrating" beside the sheet\'s concentration is one ring and one count', () => {
    const one = tokens(aldric, ['Concentrating']);
    expect(headModel(one, input()).rings.map((r) => r.label)).toEqual(['Concentrating on Bless', 'Deafened']);
    expect(tabModel(one, [], 'c1')).toEqual(tabModel(core(), [], 'c1'));
    // Without a spell on the sheet the token's mark is all there is.
    expect(headModel(tokens({ ...aldric, concentration: undefined }, ['Concentrating']), input()).rings.map((r) => r.label)).toContain('Concentrating');
  });

  it('head: a heavy load slows the character and is told to the rolls', () => {
    const loaded = { ...aldric, inventory: [{ name: 'Anvil', weight: 200, quantity: 1 }] };
    const heavy = core(loaded, [], { rules: { encumbrance: 'variant' } });
    expect(headModel(heavy, input()).facts.find((f) => f.id === 'speed')!.figure).toBe('10');
    expect(heavy.heavy).toBe(true);
    expect(core(loaded).heavy).toBe(false);
  });

  it('tabs: Spells only with spells, the Effects count', () => {
    const two = [effect('Shield of Faith'), effect('Aid')];
    expect(tabModel(core(), two, 'c1').map((t) => t.id)).toEqual(['sheet', 'inventory', 'spells', 'effects']);
    // Two effects, Deafened, the concentration and inspiration.
    expect(tabModel(core(), two, 'c1')[3]).toMatchObject({ badge: '5' });
    const { spellcasting: _spells, conditions: _conditions, concentration: _held, inspiration: _star, ...fighter } = aldric;
    expect(tabModel(core(fighter), [], 'c1').map((t) => t.id)).toEqual(['sheet', 'inventory', 'effects']);
    expect(tabModel(core(fighter), [], 'c1')[2]!.badge).toBeUndefined();
  });

  it('tabs: the Effects count takes your own concentration once and hand effects too, down or not', () => {
    const own = effect('Bless', { concentration: true, sourceCharacterId: 'c1' });
    const others = effect('Haste', { concentration: true, sourceCharacterId: 'c2' });
    const data = { ...aldric, conditions: [], inspiration: false, activeEffects: [{ id: 'h', name: 'Torch' }] };
    const badge = (value: object, list = [own, others]) => tabModel(core(value, list), list, 'c1')[3]!.badge;
    // The concentration, Haste from someone else and the hand-written one; Bless on yourself is the concentration.
    expect(badge(data)).toBe('3');
    expect(badge({ ...data, concentration: undefined })).toBe('3');
    expect(badge({ ...data, concentration: undefined }, [others])).toBe('2');
    // Down the tab still lists concentration and inspiration, so both count, and Unconscious joins them.
    expect(badge({ ...data, inspiration: true, hp: { current: 0, maximum: 44 } })).toBe('5');
  });

  it('casting in a form: refused on the own page, unless the rule or Beast Spells lets it through', () => {
    const cast = (over: object = {}, ownShown = true, data: object = aldric) => {
      const sheet = inForm();
      return sheetCore({ character: character({ ...(sheet.data as object), ...data, hp: (sheet.data as { hp: object }).hp }, { campaignId: 'k1' }), form: bear, ...over }, [], ownShown);
    };
    expect(cast().castRefused).toBe(true);
    expect(cast().castOutOfUse).toEqual({ off: true, note: 'You cannot cast spells as Brown Bear. Concentration on a spell goes on.' });
    const druid = { ...aldric, class: 'Druid', level: 18, classes: [{ name: 'Druid', level: 18 }], features: [{ name: 'Beast Spells' }] };
    expect(cast({}, true, druid).castOutOfUse).toEqual({ off: false, note: 'As Brown Bear you can cast Druid spells that need no material component.' });
    expect(cast({ castInForm: true }).castOutOfUse).toBeUndefined();
    // The form's own page says nothing of it.
    expect(cast({}, false)).toMatchObject({ castRefused: false, castOutOfUse: undefined });
  });
});
