// Added for Mistwarden on 2026-12-18.
/**
 * A stat block's combat text read as data (creatureActions.ts) and the state a
 * token keeps of it (creatureState.ts), on SRD 5.1 creatures word for word
 * (__tests__/helpers/srdCreatures.ts). The SRD rules each test holds to are
 * quoted from SRD 5.1, Monsters (Limited Usage; Legendary Creatures).
 */

import {
  baseEntryName, dailyEntries, legendaryOf, legendaryResistanceOf, lairOf, regionalEffectsOf, multiattackOf, rechargeEntries, rechargeOf, turnStartHeals, turnStartHealOutcome,
} from '../creatureActions';
import {
  applyCreatureUpdate, creatureView, legendaryRefusal, readCreatureState, rechargeDue, restState, startTurnState, storedCreatureState, withDamageTaken,
} from '../creatureState';
import { ADULT_RED_DRAGON, HYDRA, TROLL, VAMPIRE } from '../../__tests__/helpers/srdCreatures';

describe('recharge notation', () => {
  it('reads "Recharge X–Y" and "Recharge X" as the lowest d6 roll that brings it back', () => {
    expect(rechargeOf('Fire Breath (Recharge 5-6)')).toEqual({ min: 5 });
    expect(rechargeOf('Fire Breath (Recharge 5–6)')).toEqual({ min: 5 });
    expect(rechargeOf('Lightning Breath (Recharge 6)')).toEqual({ min: 6 });
  });

  it('reads the rest notations', () => {
    expect(rechargeOf('Teleport (Recharge after a Short or Long Rest)')).toEqual({ rest: 'short' });
    expect(rechargeOf('Teleport (Recharges after a Long Rest)')).toEqual({ rest: 'long' });
  });

  it('reads nothing into a name without one, or a range that does not end at 6', () => {
    expect(rechargeOf('Bite')).toBeNull();
    expect(rechargeOf('Children of the Night (1/Day)')).toBeNull();
    expect(rechargeOf('Odd (Recharge 4-5)')).toBeNull();
  });

  it("finds the Adult Red Dragon's Fire Breath, keyed by its name without the notation", () => {
    expect(rechargeEntries(ADULT_RED_DRAGON)).toEqual([{ list: 'actions', name: 'Fire Breath (Recharge 5-6)', key: 'Fire Breath', recharge: { min: 5 } }]);
    expect(baseEntryName('Wing Attack (Costs 2 Actions)')).toBe('Wing Attack');
  });
});

describe('legendary actions', () => {
  it('reads the pool from "can take 3 legendary actions" and the costs from "(Costs 2 Actions)" (Adult Red Dragon)', () => {
    expect(legendaryOf(ADULT_RED_DRAGON)).toEqual({
      count: 3,
      actions: [
        expect.objectContaining({ key: 'Detect', cost: 1 }),
        expect.objectContaining({ key: 'Tail Attack', cost: 1 }),
        expect.objectContaining({ key: 'Wing Attack', cost: 2 }),
      ],
    });
  });

  it('reads the count from the list where an import kept the words as an entry, which is then no option', () => {
    const imported = { legendaryActions: [{ name: 'Legendary Actions', description: ADULT_RED_DRAGON.legendaryDescription }, ...ADULT_RED_DRAGON.legendaryActions] };
    const read = legendaryOf(imported);
    expect(read.count).toBe(3);
    expect(read.actions.map((a) => a.key)).toEqual(['Detect', 'Tail Attack', 'Wing Attack']);
  });

  it('gives no count where the text says none, rather than a guess', () => {
    expect(legendaryOf({ legendaryActions: ADULT_RED_DRAGON.legendaryActions }).count).toBeNull();
    expect(legendaryOf(TROLL)).toEqual({ count: null, actions: [] });
  });

  it('reads Legendary Resistance (3/Day)', () => {
    expect(legendaryResistanceOf(ADULT_RED_DRAGON)).toBe(3);
    expect(legendaryResistanceOf(VAMPIRE)).toBe(3);
    expect(legendaryResistanceOf(TROLL)).toBeNull();
  });
});

describe('uses a day', () => {
  // The Unicorn's two, and the Vampire's, word for word by name (SRD 5.1, Monsters: "X/Day").
  const unicorn = {
    traits: [{ name: 'Legendary Resistance (3/Day)', description: '' }],
    actions: [{ name: 'Healing Touch (3/Day)', description: '' }, { name: 'Teleport (1/Day)', description: '' }, { name: 'Hooves', description: '' }],
  };

  it('reads every "(X/Day)" entry, but not Legendary Resistance, which has its own count', () => {
    expect(dailyEntries(unicorn)).toEqual([
      { list: 'actions', name: 'Healing Touch (3/Day)', key: 'Healing Touch', max: 3 },
      { list: 'actions', name: 'Teleport (1/Day)', key: 'Teleport', max: 1 },
    ]);
    expect(dailyEntries({ actions: [{ name: 'Fire Breath (Recharge 5-6)' }, { name: 'Odd (0/Day)' }, { name: 'Text with 3/Day in it' }] })).toEqual([]);
    expect(dailyEntries({ traits: [{ name: 'Charm (3/Day Each)' }] })).toMatchObject([{ key: 'Charm', max: 3 }]);
  });

  it('counts the uses spent, refuses more than there are, and a long rest alone gives them back', () => {
    const update = (state: object, used: number) => applyCreatureUpdate(unicorn, state, { daily: { key: 'Healing Touch', used } });
    expect(update({}, 2)).toEqual({ state: { dailyUsed: { 'Healing Touch': 2 } } });
    expect(update({}, 4)).toEqual({ error: 'Healing Touch is used up (3/Day)' });
    expect(applyCreatureUpdate(unicorn, {}, { daily: { key: 'Hooves', used: 1 } })).toEqual({ error: 'The stat block has no entry "Hooves" with uses a day' });
    const state = readCreatureState({ dailyUsed: { 'Healing Touch': 2, Teleport: 0, Bad: 'x' } });
    expect(state).toEqual({ dailyUsed: { 'Healing Touch': 2 } });
    expect(creatureView(unicorn, state).daily).toMatchObject([{ key: 'Healing Touch', used: 2, left: 1 }, { key: 'Teleport', used: 0, left: 1 }]);
    expect(storedCreatureState({ dailyUsed: { Teleport: 0 } })).toBeNull();
    expect(restState(unicorn, state, 'short')).toEqual({ state, restored: [] });
    expect(restState(unicorn, state, 'long')).toEqual({ state: {}, restored: ['Healing Touch'] });
  });
});

describe('turn-start heals', () => {
  const [troll] = turnStartHeals(TROLL);
  const [vampire] = turnStartHeals(VAMPIRE);

  it('reads the Troll\'s Regeneration: 10 a turn, stopped by acid or fire, and regenerating from 0', () => {
    expect(troll).toEqual({
      trait: 'Regeneration', amount: 10, damagedBy: ['acid', 'fire'], needsHp: false, regenFromZero: true, unread: [],
      hook: { at: 'turnStart', of: 'target', action: { heal: 10 } },
    });
  });

  it('reads the Vampire\'s: what is data, and what only the DM can judge', () => {
    expect(vampire).toMatchObject({
      amount: 20, damagedBy: ['radiant'], needsHp: true, regenFromZero: false,
      unread: ["isn't in sunlight or running water", 'takes damage from holy water'],
    });
  });

  it('heals the Troll unless it took acid or fire damage since its last turn began', () => {
    expect(turnStartHealOutcome(troll, { current: 40 }, [])).toEqual({ do: 'heal', amount: 10 });
    expect(turnStartHealOutcome(troll, { current: 40 }, ['slashing'])).toEqual({ do: 'heal', amount: 10 });
    expect(turnStartHealOutcome(troll, { current: 40 }, ['fire'])).toEqual({ do: 'stopped', by: ['fire'] });
  });

  it('"dies only if it starts its turn with 0 hit points and doesn\'t regenerate"', () => {
    expect(turnStartHealOutcome(troll, { current: 0 }, [])).toEqual({ do: 'heal', amount: 10 });
    expect(turnStartHealOutcome(troll, { current: 0 }, ['acid'])).toEqual({ do: 'dies' });
  });

  it('prompts the DM for the Vampire, whose sunlight and running water are not data, and stops on radiant or at 0', () => {
    expect(turnStartHealOutcome(vampire, { current: 50 }, [])).toEqual({ do: 'prompt', why: vampire.unread });
    expect(turnStartHealOutcome(vampire, { current: 50 }, ['radiant'])).toEqual({ do: 'stopped', by: ['radiant'] });
    expect(turnStartHealOutcome(vampire, { current: 0 }, [])).toEqual({ do: 'stopped', by: [] });
  });

  it('prompts where the text does not say what happens at 0, and where the token keeps no hit points', () => {
    const plain = turnStartHeals({ traits: [{ name: 'Regeneration', description: 'The ooze regains 5 hit points at the start of its turn.' }] })[0];
    expect(turnStartHealOutcome(plain, { current: 3 }, [])).toEqual({ do: 'heal', amount: 5 });
    expect(turnStartHealOutcome(plain, { current: 0 }, [])).toEqual({ do: 'prompt', why: ['it is at 0 hit points'] });
    expect(turnStartHealOutcome(plain, null, [])).toEqual({ do: 'prompt', why: ['its token keeps no hit points'] });
  });

  it('reads no heal from a trait that heals at another time (the Hydra\'s heads are not a turn-start heal)', () => {
    expect(turnStartHeals({ traits: [{ name: 'Multiple Heads', description: 'At the end of its turn, it grows two heads. The hydra regains 10 hit points for each head regrown in this way.' }] })).toEqual([]);
  });
});

describe('Multiattack', () => {
  it('reads the Adult Red Dragon\'s as an ordered list: Frightful Presence, one bite, two claws', () => {
    expect(multiattackOf(ADULT_RED_DRAGON)).toEqual({
      text: ADULT_RED_DRAGON.actions[0].description,
      complete: true,
      steps: [
        { kind: 'use', count: 1, label: 'Frightful Presence', action: 'Frightful Presence' },
        { kind: 'attack', count: 1, label: 'bite', action: 'Bite' },
        { kind: 'attack', count: 2, label: 'claws', action: 'Claw' },
      ],
    });
  });

  it('reads the Troll\'s', () => {
    expect(multiattackOf(TROLL)?.steps).toEqual([
      { kind: 'attack', count: 1, label: 'bite', action: 'Bite' },
      { kind: 'attack', count: 2, label: 'claws', action: 'Claw' },
    ]);
  });

  it('keeps a limit it cannot list as text, the count read (Vampire), and reads nothing into "as many as it has heads" (Hydra)', () => {
    expect(multiattackOf(VAMPIRE)).toMatchObject({ complete: false, steps: [{ kind: 'attack', count: 2, label: 'attack', action: null }] });
    expect(multiattackOf(HYDRA)).toMatchObject({ complete: false, steps: [] });
  });

  it('reads "makes two claw attacks" and "makes two attacks with its scimitar"', () => {
    const block = (text: string) => ({ actions: [{ name: 'Multiattack', description: text }, { name: 'Claw', description: '' }, { name: 'Scimitar', description: '' }] });
    expect(multiattackOf(block('The drake makes two claw attacks.'))?.steps).toEqual([{ kind: 'attack', count: 2, label: 'claw', action: 'Claw' }]);
    expect(multiattackOf(block('The goblin makes two attacks with its scimitar.'))?.steps).toEqual([{ kind: 'attack', count: 2, label: 'scimitar', action: 'Scimitar' }]);
    expect(multiattackOf(TROLL.traits)).toBeNull();
  });
});

describe('lair', () => {
  it('is the lair the stat block keeps, or null', () => {
    expect(lairOf(ADULT_RED_DRAGON)).toBeNull();
    const lair = [{ name: 'Lair Actions', description: 'On initiative count 20 the lair shakes.' }];
    expect(lairOf({ lairActions: lair })).toEqual({ lairActions: lair, regionalEffects: [] });
  });
});

describe('a creature\'s state in combat', () => {
  it('reads only well-formed fields, and stores nothing where nothing is spent', () => {
    expect(readCreatureState({ spent: ['Fire Breath', 3], legendaryUsed: -1, resistanceUsed: 2, damagedBy: ['fire', 'nope'], extra: true }))
      .toEqual({ spent: ['Fire Breath'], resistanceUsed: 2, damagedBy: ['fire'] });
    expect(storedCreatureState({ spent: [], legendaryUsed: 0 })).toBeNull();
  });

  it('shows the GM what is left: Fire Breath ready, 3 legendary actions, 3 resistances', () => {
    const view = creatureView(ADULT_RED_DRAGON, null);
    expect(view.recharge).toEqual([expect.objectContaining({ key: 'Fire Breath', ready: true })]);
    expect(view.legendary).toMatchObject({ max: 3, fromStatBlock: 3, used: 0, left: 3 });
    expect(view.legendaryResistance).toEqual({ max: 3, used: 0, left: 3 });
    expect(view.multiattack?.complete).toBe(true);
  });

  it('spends legendary actions at their cost, and refuses one that costs more than is left', () => {
    let state = applyCreatureUpdate(ADULT_RED_DRAGON, null, { legendary: { spend: 'Wing Attack' } });
    expect(state).toEqual({ state: { legendaryUsed: 2 } });
    state = applyCreatureUpdate(ADULT_RED_DRAGON, (state as { state: object }).state, { legendary: { spend: 'Detect' } });
    expect(state).toEqual({ state: { legendaryUsed: 3 } });
    expect(applyCreatureUpdate(ADULT_RED_DRAGON, { legendaryUsed: 2 }, { legendary: { spend: 'Wing Attack' } })).toEqual({ error: 'Wing Attack costs 2 and 1 is left' });
    expect(applyCreatureUpdate(ADULT_RED_DRAGON, null, { legendary: { spend: 'Fly' } })).toEqual({ error: 'The stat block has no legendary action "Fly"' });
  });

  it('asks for the count where the stat block gives none, and spends against the DM\'s', () => {
    const block = { legendaryActions: ADULT_RED_DRAGON.legendaryActions };
    expect(applyCreatureUpdate(block, null, { legendary: { spend: 'Detect' } })).toEqual({ error: expect.stringMatching(/set the number first/) });
    expect(applyCreatureUpdate(block, null, { legendaryMax: 3, legendary: { spend: 'Wing Attack' } })).toEqual({ state: { legendaryMax: 3, legendaryUsed: 2 } });
  });

  it('refuses a legendary action while incapacitated, surprised, or on its own turn (SRD 5.1, Legendary Actions)', () => {
    expect(legendaryRefusal({ conditions: ['Stunned'] })).toMatch(/stunned/);
    expect(legendaryRefusal({ surprised: true })).toMatch(/surprised/);
    expect(legendaryRefusal({ ownTurn: true })).toMatch(/another creature's turn/);
    expect(legendaryRefusal({ conditions: ['prone'] })).toBeNull();
    expect(applyCreatureUpdate(ADULT_RED_DRAGON, null, { legendary: { spend: 'Detect' } }, { conditions: ['paralyzed'] })).toEqual({ error: expect.stringMatching(/paralyzed/) });
  });

  it('uses Legendary Resistance up to 3/Day', () => {
    expect(applyCreatureUpdate(ADULT_RED_DRAGON, { resistanceUsed: 2 }, { resistance: { spend: true } })).toEqual({ state: { resistanceUsed: 3 } });
    expect(applyCreatureUpdate(ADULT_RED_DRAGON, { resistanceUsed: 3 }, { resistance: { spend: true } })).toEqual({ error: 'Legendary Resistance is used up (3/Day)' });
    expect(applyCreatureUpdate(TROLL, null, { resistance: { spend: true } })).toEqual({ error: 'The stat block has no Legendary Resistance' });
  });

  it('marks a recharge entry used and ready by hand', () => {
    const used = applyCreatureUpdate(ADULT_RED_DRAGON, null, { recharge: { key: 'Fire Breath', ready: false } });
    expect(used).toEqual({ state: { spent: ['Fire Breath'] } });
    expect(rechargeDue(ADULT_RED_DRAGON, (used as { state: object }).state)).toEqual([expect.objectContaining({ key: 'Fire Breath', recharge: { min: 5 } })]);
    expect(applyCreatureUpdate(ADULT_RED_DRAGON, { spent: ['Fire Breath'] }, { recharge: { key: 'Fire Breath', ready: true } })).toEqual({ state: {} });
    expect(applyCreatureUpdate(ADULT_RED_DRAGON, null, { recharge: { key: 'Bite', ready: false } })).toEqual({ error: expect.stringMatching(/no entry "Bite"/) });
  });

  it('at the start of its turn: what the roll brought back, every legendary action, and the damage forgotten', () => {
    const before = { spent: ['Fire Breath', 'Teleport'], legendaryUsed: 3, resistanceUsed: 1, damagedBy: ['fire'] };
    expect(startTurnState(before, ['Fire Breath'])).toEqual({ spent: ['Teleport'], resistanceUsed: 1 });
  });

  it('after a rest: a short rest brings back Recharge X–Y and "after a Short or Long Rest"; a long rest also "after a Long Rest" and X/Day', () => {
    const block = { ...ADULT_RED_DRAGON, actions: [...ADULT_RED_DRAGON.actions, { name: 'Teleport (Recharge after a Short or Long Rest)', description: '' }, { name: 'Gate (Recharges after a Long Rest)', description: '' }] };
    const spent = { spent: ['Fire Breath', 'Teleport', 'Gate'], resistanceUsed: 2 };
    expect(restState(block, spent, 'short')).toEqual({ state: { spent: ['Gate'], resistanceUsed: 2 }, restored: ['Fire Breath', 'Teleport'] });
    expect(restState(block, spent, 'long')).toEqual({ state: {}, restored: ['Fire Breath', 'Teleport', 'Gate', 'Legendary Resistance'] });
  });

  it('remembers the damage types taken, once each', () => {
    expect(withDamageTaken({ damagedBy: ['fire'] }, ['fire', 'acid'])).toEqual({ damagedBy: ['fire', 'acid'] });
  });
});

describe('what two windows, two names and a failed roll do', () => {
  const block = { traits: [{ name: 'LEGENDARY RESISTANCE (3/Day)', description: '' }], actions: [
    { name: 'Smite (Fire) (1/Day)', description: '' }, { name: 'Smite (Cold) (1/Day)', description: '' },
  ] };

  it('keeps one count for each name, and one only for a Legendary Resistance in capitals', () => {
    expect(dailyEntries(block).map((e) => e.key)).toEqual(['Smite (Fire)', 'Smite (Cold)']);
    expect(legendaryResistanceOf(block)).toBe(3);
  });

  it('counts a step from what it holds, and stays between none and all', () => {
    const one = applyCreatureUpdate(ADULT_RED_DRAGON, { resistanceUsed: 1 }, { resistance: { step: 1 } });
    expect(one).toEqual({ state: { resistanceUsed: 2 } });
    expect(applyCreatureUpdate(ADULT_RED_DRAGON, { resistanceUsed: 3 }, { resistance: { step: 1 } })).toEqual({ state: { resistanceUsed: 3 } });
    expect(applyCreatureUpdate(ADULT_RED_DRAGON, null, { resistance: { step: -1 } })).toEqual({ state: {} });
    expect(applyCreatureUpdate(ADULT_RED_DRAGON, { legendaryUsed: 2 }, { legendary: { step: -1 } })).toEqual({ state: { legendaryUsed: 1 } });
    expect(applyCreatureUpdate(block, { dailyUsed: { 'Smite (Fire)': 1 } }, { daily: { key: 'Smite (Fire)', step: 1 } })).toEqual({ state: { dailyUsed: { 'Smite (Fire)': 1 } } });
    expect(applyCreatureUpdate(block, { dailyUsed: { 'Smite (Fire)': 1 } }, { daily: { key: 'Smite (Fire)', step: -1 } })).toEqual({ state: {} });
  });

  it('keeps the roll that left an entry spent, until the entry is used, made ready or rolled again', () => {
    const turn = startTurnState({ spent: ['Fire Breath'], rechargeRolled: { 'Fire Breath': 1 } }, [], { 'Fire Breath': 3 });
    expect(turn).toEqual({ spent: ['Fire Breath'], rechargeRolled: { 'Fire Breath': 3 } });
    expect(creatureView(ADULT_RED_DRAGON, turn).recharge[0]).toMatchObject({ ready: false, rolled: 3 });
    expect(startTurnState(turn, [])).toEqual({ spent: ['Fire Breath'] });
    expect(applyCreatureUpdate(ADULT_RED_DRAGON, turn, { recharge: { key: 'Fire Breath', ready: true } })).toEqual({ state: {} });
    expect(applyCreatureUpdate(ADULT_RED_DRAGON, turn, { recharge: { key: 'Fire Breath', ready: false } })).toEqual({ state: { spent: ['Fire Breath'] } });
    expect(applyCreatureUpdate(ADULT_RED_DRAGON, turn, { recharge: { key: 'Fire Breath', ready: false, rolled: 2 } })).toEqual({ state: { spent: ['Fire Breath'], rechargeRolled: { 'Fire Breath': 2 } } });
    // A failed roll arriving after another window made it ready does not spend it again.
    expect(applyCreatureUpdate(ADULT_RED_DRAGON, null, { recharge: { key: 'Fire Breath', ready: false, rolled: 2 } })).toEqual({ state: {} });
    expect(restState(ADULT_RED_DRAGON, turn, 'short')).toEqual({ state: {}, restored: ['Fire Breath'] });
  });

  it('gives every legendary action back at a long rest, not at a short one', () => {
    expect(restState(ADULT_RED_DRAGON, { legendaryUsed: 2 }, 'short')).toEqual({ state: { legendaryUsed: 2 }, restored: [] });
    expect(restState(ADULT_RED_DRAGON, { legendaryUsed: 2 }, 'long')).toEqual({ state: {}, restored: ['Legendary actions'] });
  });
});

describe('regionalEffectsOf', () => {
  const effect = (description: string) => regionalEffectsOf({ regionalEffects: [{ name: 'Foul air', description }] })[0];
  it('reads the dice and the chances of each effect, with the words they stand in', () => {
    expect(effect('If it dies, the effects fade over 1d10 days. Water scalds for 7 (2d6) fire damage. There is a 25% chance of fog, and a 50 percent chance of rain.').rolls).toEqual([
      { expression: '1d10', words: '1d10 days' }, { expression: '2d6', words: '7 (2d6) fire damage' }, { expression: '1d100', chance: 25, words: '25% chance' }, { expression: '1d100', chance: 50, words: '50 percent chance' },
    ]);
    expect(effect('Rodents serve as its eyes within 1 mile of the lair.')).toMatchObject({ rolls: [], checks: [] });
  });
  it('reads the saves and checks it names', () => {
    expect(effect('A creature must succeed on a DC 15 Constitution saving throw. A DC 12 Wisdom (Perception) check notices it.').checks).toEqual([
      { ability: 'con', dc: 15, save: true }, { ability: 'wis', skill: 'Perception', dc: 12, save: false },
    ]);
  });
  it('is empty for a stat block without any', () => {
    expect(regionalEffectsOf({ lairActions: [{ name: 'x', description: '1d6' }] })).toEqual([]);
    expect(regionalEffectsOf(null)).toEqual([]);
  });
});
