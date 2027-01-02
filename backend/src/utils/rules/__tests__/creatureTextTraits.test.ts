// Added for Mistwarden on 2027-01-02.
/**
 * utils/rules/creatureTraits.ts: the traits read from their text, in the SRD 5.1's words (CC BY 4.0, GAME_CONTENT_NOTICES.md)
 * and under any name, and what an attack's context counts of them (targetContext.ts).
 */
import { creatureTraits, halvedDice, healingBar, recklessTrait, relentlessFor, traitModifiers, traitNotes, traitReasons, withoutLowered } from '../creatureTraits';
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
/** A name that holds what the texts here call their creature. */
const CALLED = 'Shark Doppelganger Assassin Mimic Mule Berserker Boar Lurker Eel Killer Chest Goat Hog Marsh Lurker';
const block = (name: keyof typeof TEXTS, as: string = name) => ({ traits: [{ name: as, description: TEXTS[name] }] });
/** What stands against healing, hit points and temporary ones: 'no', a note for the DM, or nothing. */
const barred = (statBlock: unknown, name = 'Husk') => [false, true].map((temp) => { const bar = healingBar(statBlock, name, temp); return bar && (bar.sure ? 'no' : 'note'); });
const attack = (statBlock: unknown, ...tags: ContextTag[]) => traitReasons(statBlock, CALLED, { kind: 'attack' }, Object.fromEntries(tags.map((t) => [t, true]))).map((r) => r.label);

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
    const crit = (name: keyof typeof TEXTS) => traitModifiers(block(name), CALLED).some(({ modifier: m }) => m.kind === 'knack' && m.does === 'critSurprised');
    expect([crit('Assassinate'), crit('Ambusher')]).toEqual([true, false]);
  });

  it('Sure-Footed helps Strength and Dexterity saves against being knocked prone', () => {
    const save = (ability: 'str' | 'dex' | 'con', prone = true) => traitReasons(block('Sure-Footed'), CALLED, { kind: 'save', ability }, prone ? { vsProne: true } : {}).length;
    expect([save('str'), save('dex'), save('con'), save('str', false)]).toEqual([1, 1, 0, 0]);
  });

  it('Reckless is a choice, and no advantage by itself', () => {
    expect(recklessTrait(block('Reckless', 'Wild Blows'))).toBe('Wild Blows');
    expect(traitModifiers(block('Reckless'), CALLED)).toEqual([]);
    expect(recklessTrait(block('Ambusher'))).toBeUndefined();
  });

  it('Relentless takes its number from the text', () => {
    const name = 'Relentless (Recharges after a Short or Long Rest)';
    expect(relentlessFor(block(name), CALLED, 7)).toEqual({ name: 'Relentless', entry: name });
    expect(relentlessFor(block(name), CALLED, 8)).toBeUndefined();
    expect(relentlessFor(block(name), CALLED, 0)).toBeUndefined();
  });

  it('a swarm heals in no way, and no other creature is taken for one', () => {
    expect(barred(block('Swarm'), 'Swarm of Bats')).toEqual(['no', 'no']);
    for (const description of ["The target can't regain hit points.", "The target can't regain hit points until the next dawn.", "While it is in sunlight, the vampire can't regain hit points.", "A creature touched by it can't regain hit points for 1 minute."]) {
      expect([description, ...barred({ traits: [{ name: 'Chill', description }] })]).toEqual([description, null, null]);
    }
    expect(barred(null)).toEqual([null, null]);
  });

  it('reads nothing into a text that says something else', () => {
    for (const description of ['The ape has advantage on attack rolls against any creature wearing red.', 'The guard has advantage on saving throws against being charmed.', '']) expect(creatureTraits({ traits: [{ name: 'Other', description }] })).toEqual([]);
  });
});

describe('the same in the words of many hands', () => {
  const one = (description: string) => ({ traits: [{ name: 'Trait', description }] });
  const counts = (description: string, ...tags: ContextTag[]) => attack(one(description), ...tags).length;
  const noted = (description: string, ...tags: ContextTag[]) => traitNotes(one(description), CALLED, { kind: 'attack' }, Object.fromEntries(tags.map((t) => [t, true]))).map((n) => n.text);

  it.each<[string, ContextTag[]]>([
    ['The lurker has advantage on attack rolls against any creature it surprised.', ['vsSurprised']],
    ['The lurker has advantage on attack rolls against any creature the lurker has surprised.', ['vsSurprised']],
    ['It has advantage on attack rolls against surprised creatures.', ['vsSurprised']],
    ['In the first round of combat, the lurker has advantage on attack rolls against any target that it surprised.', ['vsSurprised']],
    ['The marsh lurker has advantage on attack rolls against a creature that was surprised by the marsh lurker.', ['vsSurprised']],
    ['The eel has advantage on melee attack rolls against creatures that do not have all of their hit points.', ['vsHurt', 'byMelee']],
    ['The eel has advantage on attack rolls against any creature that is missing any of its hit points.', ['vsHurt']],
    ['The killer has advantage on attack rolls against creatures that have not taken a turn in the combat yet.', ['vsNotActed']],
    ['The chest has advantage on attack rolls against any creature it is grappling.', ['vsGrappled']],
    ['The chest has Advantage on attack rolls against any creature Grappled by the chest.', ['vsGrappled']],
  ])('counts: %s', (description, tags) => {
    expect([counts(description, ...tags), noted(description, ...tags)]).toEqual([1, []]);
  });

  it.each<[string, ContextTag[]]>([
    ["While in water, the eel has advantage on attack rolls against any creature that doesn't have all its hit points.", ['vsHurt']],
    ['If the moon is full, it has advantage on attack rolls against any creature it has surprised.', ['vsSurprised']],
    ['When the chest is angry, the chest has advantage on attack rolls against any creature grappled by it.', ['vsGrappled']],
    ["Once per turn, the eel has advantage on a melee attack roll. Once per turn, the eel has advantage on melee attack rolls against any creature that doesn't have all its hit points.", ['vsHurt', 'byMelee']],
    ['In dim light, the lurker has advantage on attack rolls against any creature it has surprised.', ['vsSurprised']],
    ['The lurker in dim light has advantage on attack rolls against any surprised creature.', ['vsSurprised']],
    ['The chest has advantage on attack rolls against any creature grappled by it while it is in its true form.', ['vsGrappled']],
    ["The eel has advantage on attack rolls against any creature that doesn't have all its hit points and isn't undead.", ['vsHurt']],
    ['Once per turn, any hit the killer scores against a surprised creature is a critical hit.', ['vsSurprised']],
  ])('only tells the DM: %s', (description, tags) => {
    expect(counts(description, ...tags)).toBe(0);
    expect(traitModifiers(one(description), CALLED)).toEqual([]);
    expect(noted(description, ...tags)).toEqual([expect.stringMatching(/^(?:While|If|When|Once|In|The) /)]);
    expect(noted(description)).toEqual([]);
  });

  it('a save against being knocked prone that hangs on a condition is only told too', () => {
    const goat = one('While on rocky ground, the goat has advantage on Strength and Dexterity saving throws against effects that would knock it prone.');
    const save = (ability: 'str' | 'con') => [traitReasons(goat, CALLED, { kind: 'save', ability }, { vsProne: true }).length, traitNotes(goat, CALLED, { kind: 'save', ability }, { vsProne: true }).length];
    expect([save('str'), save('con')]).toEqual([[0, 1], [0, 0]]);
  });

  it.each([
    "The cursed target can't regain hit points.", "The bitten creature can't regain hit points.", "The ghast rots its prey. The victim can't regain hit points.", "The host can't regain hit points.",
  ])('a victim alone is meant: %s', (description) => {
    expect(barred(one(description), 'Ghast')).toEqual([null, null]);
  });

  it.each([
    "A creature hit by its claws is cursed for 1 minute. It can't regain hit points.",
    "The ghast marks a humanoid. It can't regain hit points.",
    "The ghast strikes a knight. It can't regain hit points.",
    "The ghast strikes a knight. The ghast can't regain hit points.",
    "The ghast curses knights. It can't regain hit points.",
    "The knight can't regain hit points.",
    "A knight can't regain hit points.",
    "Each knight that fails the save withers, and it can't regain hit points.",
    "The ghast frightens every dog near it. The ghast can't regain hit points.",
    "It can't regain hit points. This applies only in water.",
    "The ghast can't regain hit points. The moon ends this.",
  ])('the creature heals, and the DM reads it: %s', (description) => {
    expect(barred(one(description), 'Ghast')).toEqual(['note', null]);
  });

  it.each([
    ["The swarm can occupy another creature's space and vice versa. It can't regain hit points or gain temporary hit points.", 'no', 'no'],
    ["The swarm can occupy another creature's space, and the swarm can't regain hit points or gain temporary hit points.", 'no', 'no'],
    ["The swarm can't regain hit points. The swarm can move through any opening large enough for a Tiny rat.", 'no', null],
    ["The swarm of rats can't regain hit points.", 'no', null],
    ['The husk cannot gain temporary hit points or regain hit points.', 'no', 'no'],
    ["The grave husk can't regain hit points.", 'no', null],
    ["It can’t gain temporary hit points.", null, 'no'],
  ] as const)('the creature itself gains nothing: %s', (description, heals, temp) => {
    expect(barred(one(description), 'Old Grave Husk 2')).toEqual([heals, temp]);
  });

  it.each([
    'This applies only in water.', "This trait doesn't function against undead.", 'The ghast must be angry.', 'It can do so once.', "Once it has used this trait, it can't use it again until it finishes a long rest.",
  ])('a further sentence makes a note of the whole: %s', (further) => {
    const traits: Array<[string, ContextTag[]]> = [
      [TEXTS['Blood Frenzy'], ['vsHurt', 'byMelee']], [TEXTS.Ambusher, ['vsSurprised']], [TEXTS.Assassinate, ['vsNotActed', 'onFirstTurn']], [TEXTS.Grappler, ['vsGrappled']],
    ];
    for (const [text, tags] of traits) {
      for (const description of [`${text} ${further}`, `${further} ${text}`]) {
        expect([traitModifiers(one(description), CALLED), noted(description, ...tags)]).toEqual([[], [description]]);
      }
    }
    const mule = one(`${TEXTS['Sure-Footed']} ${further}`);
    expect([traitModifiers(mule, CALLED).length, traitNotes(mule, CALLED, { kind: 'save', ability: 'dex' }, { vsProne: true }).length]).toEqual([0, 1]);
  });

  it('so does a note in its name, whom it does not name, and a first round that says more than the rest', () => {
    const named = (name: string) => ({ traits: [{ name, description: TEXTS.Grappler }] });
    expect([attack(named('Grappler (Ooze Form Only)'), 'vsGrappled'), attack(named('Grappler (1/Day)'), 'vsGrappled'), attack(named('Grappler'), 'vsGrappled')]).toEqual([[], [], ['Grappler']]);
    expect(traitNotes(named('Grappler (Ooze Form Only)'), CALLED, { kind: 'attack' }, { vsGrappled: true })[0].text).toBe(`ooze form only: ${TEXTS.Grappler}`);
    for (const [description, tag] of [
      ['The target has advantage on attack rolls against any creature grappled by it.', 'vsGrappled'], ['An ally has advantage on attack rolls against any creature it has surprised.', 'vsSurprised'],
      ['The chest has advantage on attack rolls against any creature grappled by the knight.', 'vsGrappled'],
      ["In the first round of combat, the eel has advantage on attack rolls against any creature that doesn't have all its hit points.", 'vsHurt'],
    ] as Array<[string, ContextTag]>) expect([counts(description, tag), noted(description, tag)]).toEqual([0, [description]]);
  });

  it.each([
    ['If the hog takes 7 damage or less that would drop it to 0 hit points, it drops to 1 hit point instead.', undefined],
    ['If the hog takes 7 or less damage that would reduce it to 0 hit points, it is reduced to 1 hit point instead.', undefined],
    ['While it is enraged, if the hog takes 7 damage or less that would reduce it to 0 hit points, it is reduced to 1 hit point instead.', true],
    ['If the hog takes 7 damage or less that would reduce it to 0 hit points, it is reduced to 1 hit point instead unless the damage is fire.', true],
    ['If the hog takes 7 damage or less that would reduce it to 0 hit points, it is reduced to 1 hit point instead. This applies only in water.', true],
    ["If the hog takes 7 damage or less that would reduce it to 0 hit points, it is reduced to 1 hit point instead. This trait doesn't function against fire.", true],
    ['If the hog takes 7 damage or less that would reduce it to 0 hit points, it is reduced to 1 hit point instead. The hog can use this trait once per day.', undefined],
    ["If the hog takes 7 damage or less that would reduce it to 0 hit points, it is reduced to 1 hit point instead. The hog can use this trait once per day while it is enraged.", true],
    ['If a hog takes 7 damage or less that would reduce it to 0 hit points, it is reduced to 1 hit point instead.', true],
  ])('keeps it at 1 hit point: %s', (description, unsure) => {
    expect(relentlessFor(one(description), CALLED, 7)).toEqual({ name: 'Trait', entry: 'Trait', ...(unsure && { unsure }) });
    expect(relentlessFor(one(description), CALLED, 8)).toBeUndefined();
  });

  it.each([['Trait (1/Day)', undefined], ['Trait (Recharges after a Short Rest or Long Rest)', undefined], ['Trait (Recharge 5–6)', undefined], ['Trait (Hog Form Only)', true], ['Trait (1/Day in Water)', true]])('a name that limits it: %s', (name, unsure) => {
    expect(relentlessFor({ traits: [{ name, description: TEXTS['Relentless (Recharges after a Short or Long Rest)'] }] }, CALLED, 7)?.unsure).toBe(unsure);
  });
});

describe('whom a text means', () => {
  const one = (description: string) => ({ traits: [{ name: 'Trait', description }] });
  const HURT = "advantage on attack rolls against any creature that doesn't have all its hit points.";
  const seen = (description: string, name: string) => [traitReasons(one(description), name, { kind: 'attack' }, { vsHurt: true }).length, traitNotes(one(description), name, { kind: 'attack' }, { vsHurt: true }).length];

  it.each([
    [`The eel has ${HURT}`, 'Eel'], [`The eel has ${HURT}`, 'Giant Eel 3'], [`The giant eel has ${HURT}`, 'Giant Eel'], [`The eel also has ${HURT}`, 'old EEL (wounded)'], [`It has ${HURT}`, 'Bob'],
    [`The swarm has ${HURT}`, 'Bob'], [`The swarm of eels has ${HURT}`, 'Bob'], [`The yuan-ti has ${HURT}`, 'Yuan-ti'], [`The ogre’s eel has ${HURT}`, "Ogre's Eel"],
  ])('counts: %s, of %s', (description, name) => expect(seen(description, name)).toEqual([1, 0]));

  it.each([
    [`The eel never has ${HURT}`, 'Eel'], [`The submerged eel has ${HURT}`, 'Eel'], [`The summoner has ${HURT}`, 'Eel'], [`The eel only rarely has ${HURT}`, 'Eel'], [`The eel has ${HURT}`, 'Bob'],
    [`The eel has ${HURT}`, ''], [`The eel has ${HURT}`, 'Steel Golem'], [`The elder eel has ${HURT}`, 'Eel Elder'],
  ])('is a note: %s, of %s', (description, name) => expect(seen(description, name)).toEqual([0, 1]));

  it('holds for a critical hit, a save and Relentless too', () => {
    const [crit, prone, kept] = ['Any hit the eel scores against a surprised creature is a critical hit.', 'The eel has advantage on Strength saving throws against effects that would knock it prone.', 'If the eel takes 7 damage or less that would reduce it to 0 hit points, it is reduced to 1 hit point instead.'].map(one);
    const of = (name: string) => [traitModifiers(crit, name).length, traitModifiers(prone, name).length, relentlessFor(kept, name, 7)!.unsure ?? false];
    expect([of('Eel'), of('Summoner')]).toEqual([[1, 1, false], [0, 0, true]]);
    expect(relentlessFor(one('If the submerged eel takes 7 damage or less that would reduce it to 0 hit points, it is reduced to 1 hit point instead.'), 'Eel', 7)?.unsure).toBe(true);
  });
});

describe('the lower damage of a swarm in other words', () => {
  const half = { current: 11, max: 22 };
  it.each([
    ['10 (4d4) piercing damage, or 5 (2d4) piercing damage if the swarm has half its hit points or less.', ['4d4'], ['2d4']],
    ['10 (4d4) piercing damage, or 5 (2d4) piercing damage if it has half of its hit points or fewer.', ['4d4'], ['2d4']],
    ['10 (4d4) piercing damage, or 5 (2d4) piercing damage if the swarm is bloodied.', ['4d4'], ['2d4']],
    ['10 (4d4) piercing damage or 5 (2d4) piercing damage if the swarm of rats is Bloodied.', ['4d4'], ['2d4']],
    ['10 (4d4) piercing damage, or 5 (2d4) piercing damage when the swarm is at half its hit points or lower.', ['4d4'], ['2d4']],
    ['10 (4d4) piercing damage plus 7 (2d6) poison damage, or 5 (2d4) piercing damage plus 3 (1d6) poison damage if the swarm has half of its hit points or fewer.', ['4d4', '2d6'], ['2d4', '1d6']],
    ['10 (4d4) piercing damage plus 7 (2d6) poison damage, or 5 (2d4) piercing damage plus 3 (1d6) poison damage if the swarm is bloodied.', ['4d4', '2d6', '1d4'], ['2d4', '1d6', '1d4']],
    ['2 (1d4) piercing damage, or 1 piercing damage if the swarm has half of its hit points or fewer.', ['1d4'], ['1']],
  ])('%s', (text, full, fewer) => {
    const description = `Melee Weapon Attack: +4 to hit, reach 0 ft., one target. Hit: ${text}`;
    expect(halvedDice(description, full, half)).toEqual(fewer);
    expect(halvedDice(description, full, { current: 12, max: 22 })).toBeNull();
    expect(withoutLowered(description)).not.toMatch(/ or |bloodied|half/i);
  });
  it('is not guessed where the two halves do not match', () => {
    expect(halvedDice('10 (4d4) piercing damage plus 7 (2d6) poison damage, or 5 (2d4) piercing damage if the swarm is bloodied.', ['4d4', '2d6'], half)).toBeNull();
  });
  it.each(['the target is bloodied', 'the creature has half of its hit points or fewer', 'the victim is bloodied', 'the knight is bloodied', 'an ally is bloodied', 'the swarm is bloodied and in water', "the swarm's prey is bloodied", 'it is bloodied while flying'])('is the full one, and stays in the text, if %s', (when) => {
    const description = `Hit: 10 (4d4) piercing damage, or 5 (2d4) piercing damage if ${when}.`;
    expect(halvedDice(description, ['4d4'], half)).toBeNull();
    expect(withoutLowered(description)).toBe(description);
  });
  it('stays in the text where the halves do not match', () => {
    for (const other of ['5 (2d4) piercing damage', '5 (2d4) piercing damage plus 3 (1d6) fire damage']) {
      const description = `Hit: 10 (4d4) piercing damage plus 7 (2d6) poison damage, or ${other} if the swarm is bloodied.`;
      expect(withoutLowered(description)).toBe(description);
    }
  });
});

describe('a swarm with half its hit points or fewer', () => {
  const BITES = 'Melee Weapon Attack: +4 to hit, reach 0 ft., one target in the swarm\'s space. Hit: 10 (4d4) piercing damage, or 5 (2d4) piercing damage if the swarm has half of its hit points or fewer.';
  it('rolls the lower dice, at exactly half too', () => {
    expect(halvedDice(BITES, ['4d4'], { current: 11, max: 22 })).toEqual(['2d4']);
    expect(halvedDice(BITES, ['4D4'], { current: 1, max: 22 })).toEqual(['2d4']);
    expect(halvedDice(BITES, ['4d4'], { current: 12, max: 22 })).toBeNull();
  });
  it('leaves other dice, other attacks and a token without hit points alone', () => {
    expect(halvedDice(BITES, ['2d4'], { current: 1, max: 22 })).toBeNull();
    expect(halvedDice('Hit: 6 (1d8 + 2) slashing damage, or 7 (1d10 + 2) slashing damage if used with two hands.', ['1d8+2'], { current: 1, max: 22 })).toBeNull();
    expect(halvedDice(BITES, ['4d4'], null)).toBeNull();
  });
});

describe('in an attack\'s context', () => {
  const token = (id: string, x: number, more: Partial<ContextToken> = {}): ContextToken => ({ id, position: { x, y: 0 }, size: { width: 1, height: 1 }, conditions: [], type: 'npc', disposition: 'hostile', hp: { current: 10, max: 10 }, ...more });
  const context = (name: keyof typeof TEXTS, target: Partial<ContextToken>, map: Partial<ContextMap> = {}, effects: ContextEffect[] = []) => {
    const [shark, prey] = [token('shark', 0, { name: CALLED, statBlock: block(name) }), token('prey', 1, { disposition: 'friendly', ...target })];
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
