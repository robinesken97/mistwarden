// Added for Mistwarden on 2026-12-25.
/** What follows a hit or a failed save, planned (utils/hitFollowUps.ts), and the triggers it reads (rules/effects/evaluate.ts collectTriggers). */
import { actionFollowUps, missingPlainDamage, triggerFollowUps } from '../hitFollowUps';
import { collectModifiers, collectTriggers, defendedDamage, defendedNpcHit, type SourcedModifier } from '../rules/effects/evaluate';
import type { Effect, Trigger } from '../rules/effects/model';
import { SRD_FEATURES } from '../rules/effects/srdFeatures';
import { effectSchema, modifierSchema } from '../../validators/effects';

const GHOUL = { actions: [
  { name: 'Bite', description: 'Melee Weapon Attack: +2 to hit, reach 5 ft., one creature. Hit: 9 (2d6 + 2) piercing damage.' },
  { name: 'Claws', description: 'Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 7 (2d4 + 2) slashing damage. If the target is a creature other than an elf or undead, it must succeed on a DC 10 Constitution saving throw or be paralyzed for 1 minute. The target can repeat the saving throw at the end of each of its turns, ending the effect on itself on a success.' },
] };
const SPIDER = { actions: [
  { name: 'Bite', description: 'Melee Weapon Attack: +5 to hit, reach 5 ft., one creature. Hit: 7 (1d8 + 3) piercing damage, and the target must make a DC 11 Constitution saving throw, taking 9 (2d8) poison damage on a failed save, or half as much damage on a successful one. If the poison damage reduces the target to 0 hit points, the target is stable but poisoned for 1 hour, even after regaining hit points, and is paralyzed while poisoned in this way.' },
  { name: 'Web (Recharge 5-6)', description: 'Ranged Weapon Attack: +5 to hit, range 30/60 ft., one creature. Hit: The target is restrained by webbing. As an action, the restrained target can make a DC 12 Strength check, bursting the webbing on a success.' },
] };
const MUMMY = { actions: [
  { name: 'Rotting Fist', description: 'Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 10 (2d6 + 3) bludgeoning damage plus 10 (3d6) necrotic damage. If the target is a creature, it must succeed on a DC 12 Constitution saving throw or be cursed with mummy rot.' },
] };

describe('the follow-ups of a stat block entry', () => {
  it('are none for an entry without riders, one not there and one that is not clear', () => {
    expect(actionFollowUps(GHOUL, 'Bite', 'hit')).toEqual([]);
    expect(actionFollowUps(GHOUL, 'Tail', 'hit')).toEqual([]);
    expect(actionFollowUps(GHOUL, undefined, 'hit')).toEqual([]);
    expect(actionFollowUps(null, 'Claws', 'hit')).toEqual([]);
    const twice = { actions: [{ ...GHOUL.actions[1], name: 'Claws (Left)' }, { ...GHOUL.actions[1], name: 'Claws (Right)' }] };
    expect(actionFollowUps(twice, 'Claws', 'hit')).toEqual([]);
    expect(actionFollowUps(twice, 'Claws (Left)', 'hit')).toHaveLength(1);
  });

  it('hold the save, whom it is for, the effect and its words', () => {
    expect(actionFollowUps(GHOUL, 'claws', 'hit')).toEqual([expect.objectContaining({
      name: 'Claws', save: { ability: 'con', dc: 10, half: false }, targetFilter: { is: 'creature', not: ['elf', 'undead'] }, clock: 'source', damage: [], plain: [], notes: [],
      does: 'Constitution saving throw, DC 10: paralyzed for 10 rounds, saving again each turn',
    })]);
  });

  it('put damage behind a save apart, and leave what no field holds to the DM', () => {
    const [bite] = actionFollowUps(SPIDER, 'Bite', 'hit');
    expect(bite).toMatchObject({ damage: [{ expression: '2d8', type: 'poison' }], plain: [], effect: null, does: 'Constitution saving throw, DC 11: 2d8 poison damage, half on a success' });
    expect(bite.notes).toEqual([expect.stringMatching(/^If the poison damage reduces the target to 0 hit points/)]);
    // By its name without the note, as the log may say it.
    expect(actionFollowUps(SPIDER, 'Web', 'hit')[0].does).toBe('restrained (escape DC 12 Strength)');
  });

  it('find damage of the hit itself only where the roll lacks it', () => {
    const plans = actionFollowUps(MUMMY, 'Rotting Fist', 'hit');
    expect(plans[0]).toMatchObject({ plain: [{ expression: '3d6', type: 'necrotic' }], notes: [] });
    expect(plans[1]).toMatchObject({ lasting: { kind: 'curse', name: 'Mummy rot', ends: 'removeCurse' }, effect: null });
    const fist = { expression: '2d6+3', type: 'bludgeoning' as const };
    expect(missingPlainDamage(plans, [fist])).toEqual([{ expression: '3d6', type: 'necrotic' }]);
    expect(missingPlainDamage(plans, [fist, { expression: '3d6', type: 'necrotic' }])).toEqual([]);
    // A roll that does not say its types may hold it.
    expect(missingPlainDamage(plans, undefined)).toEqual([]);
  });

  it('keep what lasts beyond the fight, with its end and in words', () => {
    const only = (text: string) => actionFollowUps({ actions: [{ name: 'Hit', description: `Melee Weapon Attack: +4 to hit, reach 5 ft., one creature. Hit: 9 (2d6 + 2) necrotic damage${text}` }] }, 'Hit', 'hit');
    // SRD 5.1: Shadow, Wight.
    expect(only(', and the target\'s Strength score is reduced by 1d4. The target dies if this reduces its Strength to 0. Otherwise, the reduction lasts until the target finishes a short or long rest.')).toMatchObject([
      { lasting: { kind: 'score', ability: 'str', dice: '1d4', ends: 'shortRest', diesAtZero: true }, does: 'its Strength reduced by 1d4 until it finishes a short or long rest, at 0 it dies', notes: [] },
    ]);
    expect(only('. The target must succeed on a DC 13 Constitution saving throw or its hit point maximum is reduced by an amount equal to the damage taken. This reduction lasts until the target finishes a long rest. The target dies if this effect reduces its hit point maximum to 0.')).toMatchObject([
      { save: { ability: 'con', dc: 13 }, lasting: { kind: 'hpMax', ends: 'longRest', diesAtZero: true }, does: 'Constitution saving throw, DC 13: its hit point maximum reduced by the damage it took until it finishes a long rest, at 0 it dies', notes: [] },
    ]);
  });

  it('are notes alone where no rider is read, but none for text about the attack itself', () => {
    const only = (description: string) => actionFollowUps({ actions: [{ name: 'Hit', description }] }, 'Hit', 'hit');
    // SRD 5.1: Vampire, Purple Worm (shortened); then Swarm of Rats, Druid, Bugbear, Elk.
    expect(only('Melee Weapon Attack: +9 to hit, reach 5 ft., one creature. Hit: 8 (1d8 + 4) bludgeoning damage. Instead of dealing damage, the vampire can grapple the target (escape DC 18).')[0].notes).toEqual(['Instead of dealing damage, the vampire can grapple the target (escape DC 18).']);
    expect(only('Melee Weapon Attack: +14 to hit, reach 10 ft., one target. Hit: 22 (3d8 + 9) piercing damage. If the target is a Large or smaller creature, it must succeed on a DC 19 Dexterity saving throw or be swallowed by the worm.')[0].notes).toHaveLength(1);
    for (const plain of [
      'Melee Weapon Attack: +2 to hit, reach 0 ft., one target in the swarm\'s space. Hit: 7 (2d6) piercing damage, or 3 (1d6) piercing damage if the swarm has half of its hit points or fewer.',
      'Melee Weapon Attack: +2 to hit (+4 to hit with shillelagh), reach 5 ft., one target. Hit: 3 (1d6) bludgeoning damage, or 6 (1d8 + 2) bludgeoning damage with shillelagh or if wielded with two hands.',
      'Melee or Ranged Weapon Attack: +4 to hit, reach 5 ft. or range 30/120 ft., one target. Hit: 9 (2d6 + 2) piercing damage in melee or 5 (1d6 + 2) piercing damage at range.',
      'Melee Weapon Attack: +5 to hit, reach 5 ft., one prone creature. Hit: 8 (2d4 + 3) bludgeoning damage.',
    ]) expect(only(plain)).toEqual([]);
  });

  it('of a failed save are those of that save, without its damage', () => {
    const BREATH = { actions: [{ name: 'Breath', description: '**Fire Breath.** The dragon exhales fire in a 60-foot line that is 5 feet wide. Each creature in that line must make a DC 18 Dexterity saving throw, taking 49 (14d6) fire damage on a failed save, or half as much damage on a successful one. **Sleep Breath.** The dragon exhales sleep gas in a 60-foot cone. Each creature in that area must succeed on a DC 18 Constitution saving throw or fall unconscious for 10 minutes.' }] };
    expect(actionFollowUps(BREATH, 'Breath', { ability: 'con', dc: 18 })).toMatchObject([{ name: 'Sleep Breath', effect: { name: 'Unconscious', duration: { rounds: 100 } } }]);
    // The DM's own DC stands for the text's.
    expect(actionFollowUps(BREATH, 'Breath', { ability: 'con', dc: 12 })[0]).not.toHaveProperty('save');
    expect(actionFollowUps(BREATH, 'Breath', { ability: 'wis', dc: 18 })).toEqual([]);
    expect(actionFollowUps(GHOUL, 'Claws', { ability: 'con', dc: 10 })).toEqual([]);
  });
});

const trigger = (t: Partial<Trigger>, more: Partial<Effect> = {}): Effect => ({ name: 'Test Strike', source: { kind: 'feature', name: 'Test Strike' }, modifiers: [], trigger: { on: 'hit', action: { modifiers: [{ kind: 'condition', condition: 'poisoned' }] }, ...t }, ...more });
const sheet = (effects: Effect[], more: object = {}) => ({
  classes: [{ name: 'Fighter', level: 5 }], level: 5, proficiencyBonus: 3, stats: { constitution: { score: 14, modifier: 2 }, strength: { score: 16, modifier: 3 } },
  hp: { maximum: 30, current: 30 }, featuresAndTraits: [{ name: 'Test Strike', effects }], ...more,
});
const plan = (effects: Effect[], attack?: string, more: object = {}) => {
  const data = sheet(effects, more);
  return triggerFollowUps(collectTriggers({ sheet: data }, 'hit'), data, attack);
};

describe('a feature\'s trigger on a hit', () => {
  it('is a follow-up like an entry\'s, its DCs read off the holder\'s sheet', () => {
    const dc = { sum: [8, { proficiency: true as const }, { ability: 'con' as const }] };
    const again = { at: 'turnEnd' as const, of: 'target' as const, action: { save: { ability: 'con' as const, dc }, onSuccess: 'end' as const } };
    expect(plan([trigger({ save: { ability: 'con', dc }, duration: { rounds: 10 }, hooks: [again] })])).toEqual([expect.objectContaining({
      name: 'Test Strike', from: 'feature', save: { ability: 'con', dc: 13, half: false }, notes: [],
      effect: expect.objectContaining({ name: 'Poisoned', duration: { rounds: 10 }, hooks: [{ ...again, action: { save: { ability: 'con', dc: 13 }, onSuccess: 'end' } }] }),
    })]);
  });

  it('rolls the die its class\'s level has reached, its own below the first step', () => {
    const card = trigger({ action: { damage: { count: 1, sides: 6 } }, cost: { from: 'Test Strike' }, die: { class: 'Fighter', steps: [{ level: 3, value: 8 }, { level: 10, value: 10 }, { level: 18, value: 12 }] } });
    expect(effectSchema.parse(card)).toEqual(card);
    expect(effectSchema.safeParse(trigger({ die: card.trigger!.die })).success).toBe(false);
    expect(effectSchema.safeParse({ ...card, trigger: { ...card.trigger, die: { class: 'Fighter', steps: [{ level: 3, value: 7 }] } } }).success).toBe(false);
    const die = (level: number, other = 0) => plan([card], undefined, { level: level + other, classes: [{ name: 'Fighter', level }, ...(other ? [{ name: 'Rogue', level: other }] : [])] })[0].damage;
    expect([2, 9, 10, 18].map((level) => die(level))).toEqual(['1d6', '1d8', '1d10', '1d12'].map((expression) => [{ expression, type: null }]));
    expect(die(9, 9)).toEqual(die(9));
  });

  it('is one of a hit alone, and is left out of the modifiers', () => {
    expect(plan([trigger({ on: 'damaged' })])).toEqual([]);
    expect(plan([trigger({}, { off: true })])).toEqual([]);
    expect(collectModifiers({ sheet: sheet([trigger({})]) }).some((m) => m.modifier.kind === 'condition')).toBe(false);
  });

  it('waits for the state it names', () => {
    const waits = [trigger({ when: ['state:rage'] })];
    expect(plan(waits)).toEqual([]);
    expect(plan(waits, undefined, { activeEffects: [{ name: 'Rage' }] })).toHaveLength(1);
    expect(plan(waits, undefined, { activeEffects: [{ name: 'Rage' }], hp: { maximum: 30, current: 0 } })).toEqual([]);
  });

  it('of an effect of the table counts, but never with its holder\'s spell save DC; a form that replaces the mind keeps only those', () => {
    const applied = [trigger({ save: { ability: 'con', dc: 'sourceSpellDC' } }, { source: { kind: 'spell', name: 'Test Coating' } })];
    const data = sheet([trigger({})]);
    const found = collectTriggers({ sheet: data, applied, mind: 'form' }, 'hit');
    expect(found.map((t) => t.source.name)).toEqual(['Test Coating']);
    expect(triggerFollowUps(found, data, undefined)[0]).toMatchObject({ effect: null, notes: ['Its DC is not known: roll it by hand.'] });
  });

  it('of a weapon counts for that weapon alone', () => {
    const [t] = collectTriggers({ sheet: sheet([trigger({})]) }, 'hit');
    const of = (attack?: string) => triggerFollowUps([{ ...t, weapon: 'Longsword' }], {}, attack).length;
    expect([of('longsword'), of('Longsword (off-hand)'), of('Longbow'), of(undefined)]).toEqual([1, 1, 0, 0]);
  });

  it('adds plain damage to the hit whatever the roll holds, and leaves a reaction to the table', () => {
    const fire = plan([trigger({ action: { damage: { count: 1, sides: 6 }, type: 'fire' } })]);
    expect(missingPlainDamage(fire, [{ expression: '1d8', type: 'fire' }])).toEqual([{ expression: '1d6', type: 'fire' }]);
    expect(plan([trigger({ reaction: true })])[0]).toMatchObject({ effect: null, notes: ['Not run by itself: it costs the reaction.'] });
  });

  it('passes the check of a stored effect, and a rider may wait for a state', () => {
    expect(effectSchema.safeParse(trigger({ when: ['state:rage'], save: { ability: 'con', dc: 12, half: true }, duration: { rounds: 1 }, hooks: [{ at: 'turnEnd', of: 'source', action: { end: true } }] })).success).toBe(true);
    expect(effectSchema.safeParse(trigger({ when: ['vsMagic'] as never })).success).toBe(false);
    const rider = { kind: 'rider', rider: { dice: { count: 1, sides: 6 } }, when: ['state:rage'] };
    expect(modifierSchema.safeParse(rider)).toMatchObject({ success: true, data: { when: ['state:rage'] } });
    const holds = (more: object) => collectModifiers({ sheet: sheet([{ ...trigger({}), modifiers: [rider as never] }], more) }).some((m) => m.modifier.kind === 'rider');
    expect([holds({}), holds({ activeEffects: [{ name: 'Rage' }] })]).toEqual([false, true]);
  });

  it('damage bought without a type is of the hit\'s own', () => {
    const t = { source: { kind: 'feature' as const, name: 'Test Cut' }, effectName: 'Test Cut', trigger: { on: 'hit' as const, action: { damage: { count: 1, sides: 6 as const } }, cost: { from: 'Test Dice', amount: 1 } } };
    const parts = (dealt?: Array<'slashing' | 'fire'>) => triggerFollowUps([t], {}, 'Longsword', true, false, undefined, { dealt })[0].damage;
    expect(parts(['slashing', 'fire'])).toEqual([{ expression: '1d6', type: 'slashing' }]);
    expect(parts()).toEqual([{ expression: '1d6', type: null }]);
  });
});

describe('the net (SRD 5.1)', () => {
  const data = { inventory: [{ name: 'Net', equipped: true }, { name: 'Longsword', equipped: true }] };
  const plan = (attack: string) => triggerFollowUps(collectTriggers({ sheet: data }, 'hit'), data, attack);

  it('restrains Large or smaller with its escape, for an attack with it alone', () => {
    expect(plan('Net')).toEqual([expect.objectContaining({
      name: 'Net', maxSize: 'Large', needsForm: true, effect: expect.objectContaining({ escape: { dc: 10, ability: 'str' }, modifiers: [{ kind: 'condition', condition: 'restrained' }] }),
    })]);
    expect(plan('Longsword')).toEqual([]);
  });

  it('is an effect the validator keeps whole', () => {
    const [net] = SRD_FEATURES['item:*:net'].effects!;
    expect(effectSchema.parse(net)).toEqual(net);
  });
});

describe('the attacker\'s modifiers against a defense', () => {
  const ignores: SourcedModifier[] = [{ source: { kind: 'feature', name: 'Test' }, effectName: 'Test', modifier: { kind: 'defensePierce', damage: ['fire'], pierce: 'ignoreResistance' } }];
  it('set a resistance aside on a stat block and on a sheet', () => {
    const npc = (attacker?: SourcedModifier[]) => defendedNpcHit({ damageResistances: 'fire' }, [], [{ amount: 10, type: 'fire' }], true, { attacker }).amount;
    expect([npc(), npc(ignores)]).toEqual([5, 10]);
    const resists: Effect = { name: 'Ward', source: { kind: 'spell', name: 'Ward' }, modifiers: [{ kind: 'resist', damage: ['fire'], level: 'resistance' }] };
    const pc = (attacker?: SourcedModifier[]) => defendedDamage(sheet([]), [resists], 10, 'fire', true, attacker).amount;
    expect([pc(), pc(ignores)]).toEqual([5, 10]);
  });
});

describe('a Rage of the table that carries its own resistance', () => {
  const rage: Effect = { name: 'Rage', source: { kind: 'feature', name: 'Rage' }, modifiers: [{ kind: 'resist', damage: ['slashing'], level: 'resistance' }], duration: { rounds: 10 } };
  const state: Effect = { ...rage, name: 'Test Stance', inState: { key: 'test-stance', ends: ['unconscious'] } };
  const other: Effect = { ...rage, name: 'Stone Ward' };
  const taken = (effect: Effect, more: object = {}) => defendedDamage(sheet([], more), [effect], 10, 'slashing').amount;
  it.each([['at 0 hit points', { hp: { maximum: 30, current: 0 } }], ['with the condition', { conditions: ['Unconscious'] }]])('protects nobody %s', (_what, down) => {
    expect([taken(rage), taken(state), taken(other)]).toEqual([5, 5, 5]);
    expect([taken(rage, down), taken(state, down), taken(other, down)]).toEqual([10, 10, 5]);
  });
});
