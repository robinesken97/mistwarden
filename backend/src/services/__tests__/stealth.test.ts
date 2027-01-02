// Added for Mistwarden on 2026-12-25.
/** The numbers of hiding and surprise (services/stealth.ts), without a database. */

import { blockPassive, blockSenses, blockSkill, notices, passivePerception, sensesPassive, surprisedOf, surpriseWhy, type Watcher } from '../stealth';
import { opposed, sideOf, type Side } from '../../utils/rules/effects/aura';
import { withD20Floor } from '../dice';
import { rollDice } from '../../utils/dice-parser';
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
    expect(notices({ score: 14 }, 13)).toBe(true);
    expect(notices({ score: 13 }, 13)).toBe(false);
    expect(notices({ score: 12 }, 13)).toBe(false);
    expect(notices({ score: null }, 1)).toBeNull();
  });

  it('never happens while unaware, whatever the score', () => {
    expect(notices({ score: 30, unaware: true }, 1)).toBe(false);
    expect(notices({ score: null, unaware: true }, 1)).toBe(false);
  });
});

const blockStealth = (statBlock: unknown) => blockSkill(statBlock, { key: 'stealth', ability: 'dex' });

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

describe('a stat block\'s other numbers', () => {
  it('gives any skill: listed under its printed name, else the ability', () => {
    expect(blockSkill({ skills: 'Sleight of Hand +5, Stealth +6' }, { key: 'sleightOfHand', ability: 'dex' })).toBe(5);
    expect(blockSkill({ skills: { animal_handling: 4 } }, { key: 'animalHandling', ability: 'wis' })).toBe(4);
    expect(blockSkill(goblin, { key: 'perception', ability: 'wis' })).toBe(-1);
  });

  it('gives its senses in feet', () => {
    expect(blockSenses(goblin)).toEqual({ darkvision: 60, blindsight: 0, truesight: 0 });
    expect(blockSenses({ senses: 'Blindsight 10 ft., truesight 120 feet' })).toEqual({ darkvision: 0, blindsight: 10, truesight: 120 });
    expect(blockSenses(null)).toEqual({ darkvision: 0, blindsight: 0, truesight: 0 });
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

  it('counts dim light as one more disadvantage: it cancels with advantage, and two are still 5', async () => {
    const dim = [{ label: 'Dim light', effect: 'dis' as const }];
    expect(await passivePerception(block(goblin), AUTO, undefined, dim)).toEqual({ score: 4, mode: 'disadvantage' });
    expect(await passivePerception(block(goblin), AUTO, 'advantage', dim)).toEqual({ score: 9, mode: 'normal' });
    expect(await passivePerception(block(goblin), AUTO, 'disadvantage', dim)).toEqual({ score: 4, mode: 'disadvantage' });
    expect(await passivePerception(block(goblin, { conditions: ['poisoned'] }), AUTO, undefined, dim)).toEqual({ score: 4, mode: 'disadvantage' });
    expect(await passivePerception(block(goblin), MANUAL, undefined, dim)).toEqual({ score: 9, mode: 'normal' });
    expect(await passivePerception(block(goblin), MANUAL, 'advantage', dim)).toEqual({ score: 14, mode: 'advantage' });
    expect(await passivePerception(sheet(wise), AUTO, undefined, dim)).toEqual({ score: 9, mode: 'disadvantage' });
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
  const c = (tokenId: string, side: Side, stealth: number | null, score: number | null, mapId = 'm'): Watcher => ({ tokenId, side, stealth, passive: { score }, mapId });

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

  it('an unconscious creature, though its opponents stand in the open', () => {
    expect(surprisedOf([c('a', 'party', null, 12), { ...c('x', 'hostile', null, null), passive: { score: null, unaware: true } }])).toEqual({ surprised: ['x'], unknown: [] });
  });

  it('not one that is always on its guard, unless it is unaware', () => {
    const alert = { ...c('x', 'hostile', null, 5), alert: true };
    expect(surprisedOf([c('a', 'party', 15, 12), alert])).toEqual({ surprised: [], unknown: [] });
    expect(surprisedOf([c('a', 'party', 15, 12), { ...alert, passive: { score: null, unaware: true } }])).toEqual({ surprised: ['x'], unknown: [] });
  });

  it('leaves a neutral bystander out: no threat to either side, and none to it', () => {
    expect(surprisedOf([c('a', 'party', 20, 12), c('x', 'hostile', null, 15), c('n', 'neutral', null, 10)])).toEqual({ surprised: ['x'], unknown: [] });
    expect(surprisedOf([c('a', 'party', 20, 10), c('n', 'neutral', 20, 10)])).toEqual({ surprised: [], unknown: [] });
  });

  it('takes the score against each hiding opponent, and says who notices by hearing only', () => {
    const watcher = (scores: Record<string, Watcher['passive']>): Watcher => ({ ...c('x', 'hostile', null, 9), against: (id) => scores[id] });
    const hiders = [c('a', 'party', 6, 1), c('b', 'party', 6, 1)];
    const who = (scores: Record<string, Watcher['passive']>) => surprisedOf([...hiders, watcher(scores)]);
    expect(who({ a: { score: 4 }, b: { score: 4 } })).toEqual({ surprised: ['x'], unknown: [] });
    expect(who({ a: { score: 4 }, b: { score: 9 } })).toEqual({ surprised: [], unknown: [] });
    expect(who({ a: { score: 4 }, b: { score: 9, byHearingOnly: true } })).toEqual({ surprised: [], unknown: [], byHearingOnly: ['x'] });
    expect(who({ a: { score: 9 }, b: { score: 9, byHearingOnly: true } })).toEqual({ surprised: [], unknown: [] });
  });

  it('says why: who sneaks, which one was noticed, and where it cannot tell', () => {
    const why = (creatures: Watcher[], id = 'x') => { const { surprised, reason } = surpriseWhy(creatures).find((w) => w.tokenId === id)!; return [surprised, reason]; };
    const [open, sneaks, loud] = [c('a', 'party', null, 12), c('b', 'party', 15, 12), c('d', 'party', 4, 12)];
    const x = c('x', 'hostile', null, 9);
    expect(why([open, x])).toEqual([false, 'nobodySneaks']);
    expect(why([open, sneaks, x])).toEqual([false, 'notAllSneak']);
    expect(why([sneaks, loud, x])).toEqual([false, 'noticed']);
    expect(why([sneaks, x])).toEqual([true, 'noneNoticed']);
    expect(why([sneaks, c('x', 'hostile', null, null)])).toEqual([null, 'unknown']);
    expect(why([open, { ...x, passive: { score: 9, unaware: true } }])).toEqual([true, 'unaware']);
    expect(why([sneaks, { ...x, alert: true }])).toEqual([false, 'alert']);
    expect(surpriseWhy([sneaks, loud, x]).find((w) => w.tokenId === 'x')!.opponents).toEqual([{ tokenId: 'b', total: 15, passive: 9, notices: false }, { tokenId: 'd', total: 4, passive: 9, notices: true }]);
    // With nobody on the other side there is nothing to say.
    expect(surpriseWhy([sneaks])).toEqual([]);
  });

  it('both sides at once where both hide', () => {
    expect(surprisedOf([c('a', 'party', 20, 10), c('x', 'hostile', 20, 10)])).toEqual({ surprised: ['a', 'x'], unknown: [] });
  });
});

describe('a token\'s side', () => {
  const side = (t: Partial<Token>, played = false, npc = false) => sideOf(token({ disposition: null, ...t }), { played, npc });

  it('is the party\'s where a player controls it, whatever else it says', () => {
    expect(side({ disposition: 'hostile', characterId: 'c' }, true, true)).toBe('party');
  });

  it('is as its disposition says otherwise: a sheet alone does not make it the party\'s', () => {
    expect(side({ disposition: 'hostile', characterId: 'c' }, false, true)).toBe('hostile');
    expect(side({ disposition: 'hostile', type: 'player', characterId: 'c' })).toBe('hostile');
    expect(side({ disposition: 'friendly' })).toBe('party');
    expect(side({ disposition: 'neutral', characterId: 'c' })).toBe('neutral');
  });

  it('is none for an object nobody controls, unless its disposition says one', () => {
    expect(side({ type: 'object' })).toBeNull();
    expect(side({ type: 'object', disposition: 'hostile' })).toBe('hostile');
    expect(side({ type: 'object' }, true)).toBe('party');
  });

  it('with none set: a player character\'s the party\'s, an NPC\'s hostile', () => {
    expect(side({ type: 'player', characterId: 'c' })).toBe('party');
    expect(side({ type: 'player', characterId: 'c' }, false, true)).toBe('hostile');
    expect(side({ type: 'npc' })).toBe('hostile');
  });

  it('an older token without a type is a player\'s where it has a sheet not marked an NPC\'s', () => {
    expect(side({ type: undefined, characterId: 'c' })).toBe('party');
    expect(side({ type: undefined, characterId: 'c' }, false, true)).toBe('hostile');
    expect(side({ type: undefined })).toBe('hostile');
  });

  it('is a threat to the other one alone, a neutral to none', () => {
    expect(opposed('party', 'hostile')).toBe(true);
    for (const [a, b] of [['party', 'party'], ['party', 'neutral'], ['neutral', 'hostile'], ['neutral', 'neutral']] as const) expect(opposed(a, b)).toBe(false);
  });
});

describe('a creature unaware of its surroundings', () => {
  const unaware = async (c: Parameters<typeof passivePerception>[0]) => (await passivePerception(c, MANUAL)).unaware;

  it('is unconscious, petrified or at 0 hit points, on a sheet or a token', async () => {
    for (const condition of ['Unconscious', 'petrified']) {
      expect(await unaware(block(goblin, { conditions: [condition] }))).toBe(true);
      expect(await unaware(sheet({ ...wise, conditions: [condition] }))).toBe(true);
    }
    expect(await unaware(block(goblin, { hp: { current: 0, max: 7, temp: 0 } }))).toBe(true);
    expect(await unaware(sheet({ ...wise, hp: { current: 0, maximum: 20, temporary: 0 } }))).toBe(true);
    expect(await unaware(block(goblin, { conditions: ['stunned'], hp: { current: 1, max: 7, temp: 0 } }))).toBeUndefined();
    expect(await unaware(sheet(wise))).toBeUndefined();
  });
});

describe('the least a d20 counts as', () => {
  /** d20s that show these faces, in order. */
  const faces = (...values: number[]) => () => (values.shift()! - 1) / 20 + 0.001;
  const floor = { value: 10, reason: 'Reliable Talent' };

  it('raises a 9 or lower to 10, and says what the die was', () => {
    const rolled = withD20Floor(rollDice('1d20+5', faces(3)), floor);
    expect(rolled).toMatchObject({ total: 15, formula: '10 + 5' });
    expect(rolled.rolls[0]).toMatchObject({ results: [10], kept: [10], total: 10, rerolls: [{ index: 0, from: 3, to: 10, reason: 'Reliable Talent' }] });
    for (const face of [10, 17]) expect(withD20Floor(rollDice('1d20+5', faces(face)), floor).total).toBe(face + 5);
  });

  it('counts on the die that is kept', () => {
    expect(withD20Floor(rollDice('2d20kh1+5', faces(2, 6)), floor).total).toBe(15);
    expect(withD20Floor(rollDice('2d20kl1+5', faces(18, 6)), floor)).toMatchObject({ total: 15, rolls: [{ results: [18, 10] }, {}] });
    expect(withD20Floor(rollDice('2d20kh1+5', faces(2, 16)), floor).total).toBe(21);
  });
});
