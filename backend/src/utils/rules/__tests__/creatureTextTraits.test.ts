// Added for Mistwarden on 2027-01-02.
/**
 * utils/rules/creatureTraits.ts: the traits read from their text, in the SRD 5.1's words (CC BY 4.0, GAME_CONTENT_NOTICES.md)
 * and under any name, and what an attack's context counts of them (targetContext.ts).
 */
import { canGainTempHp, canHeal, creatureTraits, halvedDice, recklessTrait, relentlessFor, traitModifiers, traitReasons } from '../creatureTraits';
import type { ContextTag } from '../effects/model';
import { targetContext, type ContextEffect, type ContextMap, type ContextToken } from '../targetContext';

const TEXTS = {
  'Blood Frenzy': "The shark has advantage on melee attack rolls against any creature that doesn't have all its hit points.",
  Ambusher: 'In the first round of a combat, the doppelganger has advantage on attack rolls against any creature it has surprised.',
  Assassinate: "During its first turn, the assassin has advantage on attack rolls against any creature that hasn't taken a turn. Any hit the assassin scores against a surprised creature is a critical hit.",
  Grappler: 'The mimic has advantage on attack rolls against any creature grappled by it.',
  'Sure-Footed': 'The mule has advantage on Strength and Dexterity saving throws made against effects that would knock it prone.',
  Reckless: 'At the start of its turn, the berserker can gain advantage on all melee weapon attack rolls during that turn, but attack rolls against it have advantage until the start of its next turn.',
  'Relentless (Recharges after a Short or Long Rest)': 'If the boar takes 7 damage or less that would reduce it to 0 hit points, it is reduced to 1 hit point instead.',
  Swarm: "The swarm can occupy another creature's space and vice versa, and the swarm can move through any opening large enough for a Tiny insect. The swarm can't regain hit points or gain temporary hit points.",
} as const;
const block = (name: keyof typeof TEXTS, as: string = name) => ({ traits: [{ name: as, description: TEXTS[name] }] });
const attack = (statBlock: unknown, ...tags: ContextTag[]) => traitReasons(statBlock, { kind: 'attack' }, Object.fromEntries(tags.map((t) => [t, true]))).map((r) => r.label);

describe('traits read from their text', () => {
  it.each<[keyof typeof TEXTS, ContextTag[]]>([
    ['Blood Frenzy', ['vsHurt', 'byMelee']], ['Ambusher', ['vsSurprised']], ['Assassinate', ['vsNotActed', 'onFirstTurn']], ['Grappler', ['vsGrappled']],
  ])('%s gives advantage only while all of it holds: %j', (name, tags) => {
    expect(attack(block(name), ...tags)).toEqual([name]);
    for (const left of tags) expect(attack(block(name), ...tags.filter((t) => t !== left))).toEqual([]);
    // Another book's name for it says the same.
    expect(attack(block(name, 'Cruel Hunter'), ...tags)).toEqual(['Cruel Hunter']);
  });

  it('reads the typographic apostrophe of an import', () => {
    expect(attack({ traits: [{ name: 'Blood Frenzy', description: TEXTS['Blood Frenzy'].replace("'", '’') }] }, 'vsHurt', 'byMelee')).toEqual(['Blood Frenzy']);
  });

  it('makes a hit on a surprised creature critical for Assassinate alone', () => {
    const crit = (name: keyof typeof TEXTS) => traitModifiers(block(name)).some(({ modifier: m }) => m.kind === 'knack' && m.does === 'critSurprised');
    expect([crit('Assassinate'), crit('Ambusher')]).toEqual([true, false]);
  });

  it('Sure-Footed helps Strength and Dexterity saves against being knocked prone', () => {
    const save = (ability: 'str' | 'dex' | 'con', prone = true) => traitReasons(block('Sure-Footed'), { kind: 'save', ability }, prone ? { vsProne: true } : {}).length;
    expect([save('str'), save('dex'), save('con'), save('str', false)]).toEqual([1, 1, 0, 0]);
  });

  it('Reckless is a choice, and no advantage by itself', () => {
    expect(recklessTrait(block('Reckless', 'Wild Blows'))).toBe('Wild Blows');
    expect(traitModifiers(block('Reckless'))).toEqual([]);
    expect(recklessTrait(block('Ambusher'))).toBeUndefined();
  });

  it('Relentless takes its number from the text', () => {
    const name = 'Relentless (Recharges after a Short or Long Rest)';
    expect(relentlessFor(block(name), 7)).toEqual({ name: 'Relentless', entry: name });
    expect(relentlessFor(block(name), 8)).toBeUndefined();
    expect(relentlessFor(block(name), 0)).toBeUndefined();
  });

  it('a swarm heals in no way, and no other creature is taken for one', () => {
    expect([canHeal(block('Swarm')), canGainTempHp(block('Swarm'))]).toEqual([false, false]);
    for (const description of ["The target can't regain hit points.", "The target can't regain hit points until the next dawn.", "While it is in sunlight, the vampire can't regain hit points.", "A creature touched by it can't regain hit points for 1 minute."]) {
      expect([description, canHeal({ traits: [{ name: 'Chill', description }] })]).toEqual([description, true]);
    }
    expect(canHeal(null)).toBe(true);
  });

  it('reads nothing into a text that says something else', () => {
    for (const description of ['The ape has advantage on attack rolls against any creature wearing red.', 'The guard has advantage on saving throws against being charmed.', '']) expect(creatureTraits({ traits: [{ name: 'Other', description }] })).toEqual([]);
  });
});

describe('a swarm with half its hit points or fewer', () => {
  const BITES = 'Melee Weapon Attack: +4 to hit, reach 0 ft., one target in the swarm\'s space. Hit: 10 (4d4) piercing damage, or 5 (2d4) piercing damage if the swarm has half of its hit points or fewer.';
  it('rolls the lower dice, at exactly half too', () => {
    expect(halvedDice(BITES, '4d4', { current: 11, max: 22 })).toBe('2d4');
    expect(halvedDice(BITES, '4D4', { current: 1, max: 22 })).toBe('2d4');
    expect(halvedDice(BITES, '4d4', { current: 12, max: 22 })).toBeNull();
  });
  it('leaves other dice, other attacks and a token without hit points alone', () => {
    expect(halvedDice(BITES, '2d4', { current: 1, max: 22 })).toBeNull();
    expect(halvedDice('Hit: 6 (1d8 + 2) slashing damage, or 7 (1d10 + 2) slashing damage if used with two hands.', '1d8+2', { current: 1, max: 22 })).toBeNull();
    expect(halvedDice(BITES, '4d4', null)).toBeNull();
  });
});

describe('in an attack\'s context', () => {
  const token = (id: string, x: number, more: Partial<ContextToken> = {}): ContextToken => ({ id, position: { x, y: 0 }, size: { width: 1, height: 1 }, conditions: [], type: 'npc', disposition: 'hostile', hp: { current: 10, max: 10 }, ...more });
  const context = (name: keyof typeof TEXTS, target: Partial<ContextToken>, map: Partial<ContextMap> = {}, effects: ContextEffect[] = []) => {
    const [shark, prey] = [token('shark', 0, { statBlock: block(name) }), token('prey', 1, { disposition: 'friendly', ...target })];
    const { traits, against } = targetContext(shark, prey, { feetPerSquare: 5, tokens: [shark, prey], ...map }, effects, { reach: 5 });
    return { traits, said: against.map((r) => r.label) };
  };
  const fight = (round: number, surprised = false): ContextMap['fight'] => ({ active: true, round, currentTokenId: 'shark', combatants: [{ tokenId: 'shark' }, { tokenId: 'prey', surprised }] });

  it('says what holds and never the trait\'s name', () => {
    expect(context('Blood Frenzy', { hp: { current: 9, max: 10 } })).toEqual({ traits: ['Blood Frenzy'], said: ['Target hurt'] });
    expect(context('Blood Frenzy', {})).toEqual({ traits: [], said: [] });
    expect(context('Ambusher', {}, { fight: fight(1, true) })).toEqual({ traits: ['Ambusher'], said: ['Target surprised'] });
    expect(context('Assassinate', {}, { fight: fight(1) })).toEqual({ traits: ['Assassinate'], said: ['Target has not acted yet'] });
    expect(context('Assassinate', {}, { fight: fight(2) }).traits).toEqual([]);
    const held: ContextEffect = { targetTokenId: 'prey', sourceTokenId: 'shark', effect: { name: 'Grappled', source: { kind: 'condition', name: 'Grappled' }, modifiers: [{ kind: 'condition', condition: 'grappled' }] } };
    expect(context('Grappler', {}, {}, [held])).toEqual({ traits: ['Grappler'], said: ['Target grappled by the attacker'] });
    expect(context('Grappler', {}, {}, [{ ...held, sourceTokenId: 'other' }]).traits).toEqual([]);
  });

  it('keeps the wounds of a creature whose hit points the players are not shown', () => {
    const foe = { disposition: 'neutral', hp: { current: 9, max: 10 } };
    expect(context('Blood Frenzy', foe).traits).toEqual([]);
    expect(context('Blood Frenzy', { ...foe, showHpBar: true }).traits).toEqual(['Blood Frenzy']);
  });
});
