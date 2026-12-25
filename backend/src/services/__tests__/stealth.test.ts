// Added for Mistwarden on 2026-12-25.
/** The numbers of hiding and surprise (services/stealth.ts), without a database. */

import { blockPassive, blockStealth, notices, passivePerception, sensesPassive, surprisedOf, type Watcher } from '../stealth';
import type { Effect } from '../../utils/rules/effects/model';
import type { Token } from '../../websocket/shared';

const AUTO = { automation: { conditionsOnRolls: 'auto' }, rules: {} };
const MANUAL = { automation: { conditionsOnRolls: 'manual' }, rules: {} };
const token = (extra: Partial<Token> = {}): Token => ({
  id: 't', name: 'Goblin', imageUrl: '', position: { x: 0, y: 0 }, size: { width: 1, height: 1 }, layer: 'token', visible: true, rotation: 0, conditions: [], metadata: {}, type: 'npc', ...extra,
});
const effect = (modifiers: Effect['modifiers']): Effect => ({ name: 'Test effect', source: { kind: 'manual', name: 'Test effect' }, modifiers });
const goblin = { senses: 'darkvision 60 ft., passive Perception 9', skills: { stealth: 6 }, abilities: { str: 8, dex: 14, con: 10, int: 10, wis: 8, cha: 8 } };
const block = (statBlock: Record<string, unknown>, extra: Partial<Token> = {}, applied: Effect[] = []) => ({ token: token({ statBlock, ...extra }), character: null, applied });
const sheet = (data: unknown, applied: Effect[] = [], gameSystem = 'FIFTH_EDITION') => ({ token: token({ characterId: 'c' }), character: { gameSystem, data }, applied });
const wise = { proficiencyBonus: 2, stats: { wisdom: { score: 15 } }, skills: { perception: { proficient: true } } };

describe('noticing', () => {
  it('takes a passive Perception above the total: a tie is not noticed, an unknown one stays unknown', () => {
    expect(notices(14, 13)).toBe(true);
    expect(notices(13, 13)).toBe(false);
    expect(notices(12, 13)).toBe(false);
    expect(notices(null, 1)).toBeNull();
  });
});

describe('a stat block', () => {
  it.each([
    ['darkvision 60 ft., passive Perception 9', 9],
    ['passive Perception 13', 13],
    ['Blindsight 10 ft., Passive Wisdom (Perception) 21', 21],
    ['darkvision 60 ft.', null],
    ['', null],
    [undefined, null],
  ])('reads %p as %p', (senses, passive) => { expect(sensesPassive(senses)).toBe(passive); });

  it('falls back on the Perception it lists, as a number or as text, and on nothing else', () => {
    expect(blockPassive({ skills: { Perception: 4 } })).toBe(14);
    expect(blockPassive({ skills: { perception: '+3' } })).toBe(13);
    expect(blockPassive({ skills: 'Perception +5, Stealth +6' })).toBe(15);
    expect(blockPassive({ senses: 'darkvision 60 ft.', abilities: { wis: 10 } })).toBeNull();
    expect(blockPassive({})).toBeNull();
    expect(blockPassive(null)).toBeNull();
    expect(blockPassive({ ...goblin, gameSystem: 'HORROR_D100' })).toBeNull();
  });

  it('gives Stealth from its skills, else its Dexterity, else none', () => {
    expect(blockStealth(goblin)).toBe(6);
    expect(blockStealth({ skills: 'Perception +5, Stealth +6' })).toBe(6);
    expect(blockStealth({ abilities: { dex: 14 } })).toBe(2);
    expect(blockStealth({})).toBeNull();
  });
});

describe('passive Perception', () => {
  it('is the sheet\'s: 10, Wisdom, proficiency and its passive-only bonus', async () => {
    expect(await passivePerception(sheet(wise), AUTO)).toEqual({ score: 14, mode: 'normal' });
    expect(await passivePerception(sheet({ ...wise, passivePerceptionBonus: 5 }), AUTO)).toEqual({ score: 19, mode: 'normal' });
  });

  it('is unknown, never 10, for an empty sheet, another system\'s and a creature with no stat block', async () => {
    for (const c of [sheet({}), sheet({ stats: { dexterity: { score: 18 } } }), sheet(wise, [], 'FANTASY_D20'), block({}), { token: token(), character: null, applied: [] }]) {
      expect((await passivePerception(c, AUTO)).score).toBeNull();
    }
    expect((await passivePerception(block({}), AUTO, 'advantage')).score).toBeNull();
  });

  it('counts 5 more or less for advantage and disadvantage, which cancel', async () => {
    const poisoned = block(goblin, { conditions: ['poisoned'] });
    expect(await passivePerception(block(goblin), AUTO)).toEqual({ score: 9, mode: 'normal' });
    expect(await passivePerception(block(goblin), AUTO, 'advantage')).toEqual({ score: 14, mode: 'advantage' });
    expect(await passivePerception(poisoned, AUTO)).toEqual({ score: 4, mode: 'disadvantage' });
    expect(await passivePerception(poisoned, AUTO, 'advantage')).toEqual({ score: 9, mode: 'normal' });
    expect(await passivePerception(poisoned, AUTO, 'disadvantage')).toEqual({ score: 4, mode: 'disadvantage' });
    expect(await passivePerception(sheet({ ...wise, conditions: ['poisoned'] }), AUTO)).toEqual({ score: 9, mode: 'disadvantage' });
  });

  it('leaves conditions out where the campaign does, but not the DM\'s word', async () => {
    const poisoned = block(goblin, { conditions: ['poisoned'] });
    expect((await passivePerception(poisoned, MANUAL)).score).toBe(9);
    expect((await passivePerception(poisoned, MANUAL, 'disadvantage')).score).toBe(4);
  });

  it('counts the bonuses effects give the check and the passive score', async () => {
    const effects = [effect([{ kind: 'bonus', target: 'passive.perception', amount: 5 }, { kind: 'bonus', target: 'skill.perception', amount: 1 }])];
    expect((await passivePerception(block(goblin, {}, effects), AUTO)).score).toBe(15);
    expect((await passivePerception(sheet(wise, effects), AUTO)).score).toBe(20);
    const adv = [effect([{ kind: 'roll', on: { kind: 'check', ability: 'wis', skill: 'perception' }, mode: 'adv' }])];
    expect(await passivePerception(block(goblin, {}, adv), AUTO)).toEqual({ score: 14, mode: 'advantage' });
  });
});

describe('who is surprised', () => {
  const c = (tokenId: string, side: string, stealth: number | null, passive: number | null, mapId = 'm'): Watcher => ({ tokenId, side, stealth, passive, mapId });

  it('a creature that notices no opponent; one of its side may notice', () => {
    expect(surprisedOf([c('a', 'party', 15, 12), c('b', 'party', 18, 12), c('x', 'hostile', null, 15), c('y', 'hostile', null, 16)]))
      .toEqual({ surprised: ['x'], unknown: [] });
  });

  it('nobody, once one opponent does not hide', () => {
    expect(surprisedOf([c('a', 'party', 25, 12), c('b', 'party', null, 12), c('x', 'hostile', null, null)])).toEqual({ surprised: [], unknown: [] });
  });

  it('says it cannot tell where every opponent hides and the passive Perception is unknown', () => {
    expect(surprisedOf([c('a', 'party', 15, 12), c('x', 'hostile', null, null)])).toEqual({ surprised: [], unknown: ['x'] });
  });

  it('nobody without an opponent on its map', () => {
    expect(surprisedOf([c('a', 'party', 15, 1), c('b', 'party', 15, 1)])).toEqual({ surprised: [], unknown: [] });
    expect(surprisedOf([c('a', 'party', 15, 1), c('x', 'hostile', 15, 1, 'elsewhere')])).toEqual({ surprised: [], unknown: [] });
  });

  it('both sides at once where both hide', () => {
    expect(surprisedOf([c('a', 'party', 20, 10), c('x', 'hostile', 20, 10)])).toEqual({ surprised: ['a', 'x'], unknown: [] });
  });
});
