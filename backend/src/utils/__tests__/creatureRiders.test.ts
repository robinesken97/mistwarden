// Added for Mistwarden on 2026-12-25.
/**
 * The follow-ups of stat block entries (utils/creatureRiders.ts) on SRD 5.1
 * creatures. Every excerpt below is the SRD 5.1's as api.open5e.com serves its
 * `wotc-srd` document (CC BY 4.0, GAME_CONTENT_NOTICES.md), copied from the
 * fetched text, none written from memory.
 */

import fs from 'fs';
import path from 'path';
import { ADULT_RED_DRAGON, HYDRA, TROLL, VAMPIRE } from '../../__tests__/helpers/srdCreatures';
import { effectSchema } from '../../validators/effects';
import { ENTRY_LISTS, entriesOf, type NameDescription } from '../creatureActions';
import { riderClock, riderEffect, ridersOf, type CreatureRider } from '../creatureRiders';

/** Wolf. */
const WOLF_BITE = { name: 'Bite', description: 'Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 7 (2d4 + 2) piercing damage. If the target is a creature, it must succeed on a DC 11 Strength saving throw or be knocked prone.' };

/** Ghoul. */
const GHOUL_CLAWS = { name: 'Claws', description: 'Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 7 (2d4 + 2) slashing damage. If the target is a creature other than an elf or undead, it must succeed on a DC 10 Constitution saving throw or be paralyzed for 1 minute. The target can repeat the saving throw at the end of each of its turns, ending the effect on itself on a success.' };

/** Giant Spider. */
const SPIDER_BITE = { name: 'Bite', description: 'Melee Weapon Attack: +5 to hit, reach 5 ft., one creature. Hit: 7 (1d8 + 3) piercing damage, and the target must make a DC 11 Constitution saving throw, taking 9 (2d8) poison damage on a failed save, or half as much damage on a successful one. If the poison damage reduces the target to 0 hit points, the target is stable but poisoned for 1 hour, even after regaining hit points, and is paralyzed while poisoned in this way.' };

/** Giant Spider. */
const SPIDER_WEB = { name: 'Web (Recharge 5-6)', description: 'Ranged Weapon Attack: +5 to hit, range 30/60 ft., one creature. Hit: The target is restrained by webbing. As an action, the restrained target can make a DC 12 Strength check, bursting the webbing on a success. The webbing can also be attacked and destroyed (AC 10; hp 5; vulnerability to fire damage; immunity to bludgeoning, poison, and psychic damage).' };

/** Vampire. */
const VAMPIRE_BITE = { name: 'Bite (Bat or Vampire Form Only)', description: 'Melee Weapon Attack: +9 to hit, reach 5 ft., one willing creature, or a creature that is grappled by the vampire, incapacitated, or restrained. Hit: 7 (1d6 + 4) piercing damage plus 10 (3d6) necrotic damage. The target\'s hit point maximum is reduced by an amount equal to the necrotic damage taken, and the vampire regains hit points equal to that amount. The reduction lasts until the target finishes a long rest. The target dies if this effect reduces its hit point maximum to 0. A humanoid slain in this way and then buried in the ground rises the following night as a vampire spawn under the vampire\'s control.' };

/** Mummy. */
const ROTTING_FIST = { name: 'Rotting Fist', description: 'Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 10 (2d6 + 3) bludgeoning damage plus 10 (3d6) necrotic damage. If the target is a creature, it must succeed on a DC 12 Constitution saving throw or be cursed with mummy rot. The cursed target can\'t regain hit points, and its hit point maximum decreases by 10 (3d6) for every 24 hours that elapse. If the curse reduces the target\'s hit point maximum to 0, the target dies, and its body turns to dust. The curse lasts until removed by the remove curse spell or other magic.' };

/** Wight. */
const LIFE_DRAIN = { name: 'Life Drain', description: 'Melee Weapon Attack: +4 to hit, reach 5 ft., one creature. Hit: 5 (1d6 + 2) necrotic damage. The target must succeed on a DC 13 Constitution saving throw or its hit point maximum is reduced by an amount equal to the damage taken. This reduction lasts until the target finishes a long rest. The target dies if this effect reduces its hit point maximum to 0.\nA humanoid slain by this attack rises 24 hours later as a zombie under the wight\'s control, unless the humanoid is restored to life or its body is destroyed. The wight can have no more than twelve zombies under its control at one time.' };

/** Roper. */
const TENDRIL = { name: 'Tendril', description: 'Melee Weapon Attack: +7 to hit, reach 50 ft., one creature. Hit: The target is grappled (escape DC 15). Until the grapple ends, the target is restrained and has disadvantage on Strength checks and Strength saving throws, and the roper can\'t use the same tendril on another target.' };

/** Constrictor Snake. */
const CONSTRICT = { name: 'Constrict', description: 'Melee Weapon Attack: +4 to hit, reach 5 ft., one creature. Hit: 6 (1d8 + 2) bludgeoning damage, and the target is grappled (escape DC 14). Until this grapple ends, the creature is restrained, and the snake can\'t constrict another target.' };

/** Basilisk. */
const PETRIFYING_GAZE = { name: 'Petrifying Gaze', description: 'If a creature starts its turn within 30 ft. of the basilisk and the two of them can see each other, the basilisk can force the creature to make a DC 12 Constitution saving throw if the basilisk isn\'t incapacitated. On a failed save, the creature magically begins to turn to stone and is restrained. It must repeat the saving throw at the end of its next turn. On a success, the effect ends. On a failure, the creature is petrified until freed by the greater restoration spell or other magic.\nA creature that isn\'t surprised can avert its eyes to avoid the saving throw at the start of its turn. If it does so, it can\'t see the basilisk until the start of its next turn, when it can avert its eyes again. If it looks at the basilisk in the meantime, it must immediately make the save.\nIf the basilisk sees its reflection within 30 ft. of it in bright light, it mistakes itself for a rival and targets itself with its gaze.' };

/** Ankheg. */
const ANKHEG_BITE = { name: 'Bite', description: 'Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 10 (2d6 + 3) slashing damage plus 3 (1d6) acid damage. If the target is a Large or smaller creature, it is grappled (escape DC 13). Until this grapple ends, the ankheg can bite only the grappled creature and has advantage on attack rolls to do so.' };

/** Behir. */
const BEHIR_CONSTRICT = { name: 'Constrict', description: 'Melee Weapon Attack: +10 to hit, reach 5 ft., one Large or smaller creature. Hit: 17 (2d10 + 6) bludgeoning damage plus 17 (2d10 + 6) slashing damage. The target is grappled (escape DC 16) if the behir isn\'t already constricting a creature, and the target is restrained until this grapple ends.' };

/** Pit Fiend. */
const PIT_FIEND_BITE = { name: 'Bite', description: 'Melee Weapon Attack: +14 to hit, reach 5 ft., one target. Hit: 22 (4d6 + 8) piercing damage. The target must succeed on a DC 21 Constitution saving throw or become poisoned. While poisoned in this way, the target can\'t regain hit points, and it takes 21 (6d6) poison damage at the start of each of its turns. The poisoned target can repeat the saving throw at the end of each of its turns, ending the effect on itself on a success.' };

/** Adult Silver Dragon. */
const SILVER_BREATH = { name: 'Breath Weapons (Recharge 5-6)', description: 'The dragon uses one of the following breath weapons.\n**Cold Breath.** The dragon exhales an icy blast in a 60-foot cone. Each creature in that area must make a DC 20 Constitution saving throw, taking 58 (13d8) cold damage on a failed save, or half as much damage on a successful one.\n**Paralyzing Breath.** The dragon exhales paralyzing gas in a 60-foot cone. Each creature in that area must succeed on a DC 20 Constitution saving throw or be paralyzed for 1 minute. A creature can repeat the saving throw at the end of each of its turns, ending the effect on itself on a success.' };

/** Tarrasque. */
const TARRASQUE_PRESENCE = { name: 'Frightful Presence', description: 'Each creature of the tarrasque\'s choice within 120 feet of it and aware of it must succeed on a DC 17 Wisdom saving throw or become frightened for 1 minute. A creature can repeat the saving throw at the end of each of its turns, with disadvantage if the tarrasque is within line of sight, ending the effect on itself on a success. If a creature\'s saving throw is successful or the effect ends for it, the creature is immune to the tarrasque\'s Frightful Presence for the next 24 hours.' };

/** Boar. */
const BOAR_CHARGE = { name: 'Charge', description: 'If the boar moves at least 20 ft. straight toward a target and then hits it with a tusk attack on the same turn, the target takes an extra 3 (1d6) slashing damage. If the target is a creature, it must succeed on a DC 11 Strength saving throw or be knocked prone.' };

/** Medusa. */
const MEDUSA_GAZE = { name: 'Petrifying Gaze', description: 'When a creature that can see the medusa\'s eyes starts its turn within 30 ft. of the medusa, the medusa can force it to make a DC 14 Constitution saving throw if the medusa isn\'t incapacitated and can see the creature. If the saving throw fails by 5 or more, the creature is instantly petrified. Otherwise, a creature that fails the save begins to turn to stone and is restrained. The restrained creature must repeat the saving throw at the end of its next turn, becoming petrified on a failure or ending the effect on a success. The petrification lasts until the creature is freed by the greater restoration spell or other magic.\nUnless surprised, a creature can avert its eyes to avoid the saving throw at the start of its turn. If the creature does so, it can\'t see the medusa until the start of its next turn, when it can avert its eyes again. If the creature looks at the medusa in the meantime, it must immediately make the save.\nIf the medusa sees itself reflected on a polished surface within 30 ft. of it and in an area of bright light, the medusa is, due to its curse, affected by its own gaze.' };

/** Dretch. */
const FETID_CLOUD = { name: 'Fetid Cloud (1/Day)', description: 'A 10-foot radius of disgusting green gas extends out from the dretch. The gas spreads around corners, and its area is lightly obscured. It lasts for 1 minute or until a strong wind disperses it. Any creature that starts its turn in that area must succeed on a DC 11 Constitution saving throw or be poisoned until the start of its next turn. While poisoned in this way, the target can take either an action or a bonus action on its turn, not both, and can\'t take reactions.' };

/** Dust Mephit. */
const DUST_BURST = { name: 'Death Burst', description: 'When the mephit dies, it explodes in a burst of dust. Each creature within 5 ft. of it must then succeed on a DC 10 Constitution saving throw or be blinded for 1 minute. A blinded creature can repeat the saving throw on each of its turns, ending the effect on itself on a success.' };

const GHAST_STENCH = { name: 'Stench', description: "Any creature that starts its turn within 5 ft. of the ghast must succeed on a DC 10 Constitution saving throw or be poisoned until the start of its next turn. On a successful saving throw, the creature is immune to the ghast's Stench for 24 hours." };
const FEAR_AURA = { name: 'Fear Aura', description: "Any creature hostile to the pit fiend that starts its turn within 20 feet of the pit fiend must make a DC 21 Wisdom saving throw, unless the pit fiend is incapacitated. On a failed save, the creature is frightened until the start of its next turn. If a creature's saving throw is successful, the creature is immune to the pit fiend's Fear Aura for the next 24 hours." };
const MAGMIN_BURST = { name: 'Death Burst', description: "When the magmin dies, it explodes in a burst of fire and magma. Each creature within 10 ft. of it must make a DC 11 Dexterity saving throw, taking 7 (2d6) fire damage on a failed save, or half as much damage on a successful one. Flammable objects that aren't being worn or carried in that area are ignited." };
const STEAM_BURST = { name: 'Death Burst', description: 'When the mephit dies, it explodes in a cloud of steam. Each creature within 5 ft. of the mephit must succeed on a DC 10 Dexterity saving throw or take 4 (1d8) fire damage.' };
const DEATH_THROES = { name: 'Death Throes', description: "When the balor dies, it explodes, and each creature within 30 feet of it must make a DC 20 Dexterity saving throw, taking 70 (20d6) fire damage on a failed save, or half as much damage on a successful one. The explosion ignites flammable objects in that area that aren't being worn or carried, and it destroys the balor's weapons." };
const EXCERPTS: NameDescription[] = [
  WOLF_BITE, GHOUL_CLAWS, SPIDER_BITE, SPIDER_WEB, VAMPIRE_BITE, ROTTING_FIST, LIFE_DRAIN, TENDRIL, CONSTRICT, PETRIFYING_GAZE, ANKHEG_BITE, BEHIR_CONSTRICT, PIT_FIEND_BITE, SILVER_BREATH, TARRASQUE_PRESENCE, BOAR_CHARGE, MEDUSA_GAZE, FETID_CLOUD, DUST_BURST,
  GHAST_STENCH, FEAR_AURA, MAGMIN_BURST, STEAM_BURST, DEATH_THROES,
];

const dragon = (name: string): NameDescription => ADULT_RED_DRAGON.actions.find((a) => a.name.startsWith(name))!;
const rider = (name: string, trigger: CreatureRider['trigger'], rest: Partial<CreatureRider> = {}): CreatureRider => ({ name, trigger, conditions: [], damage: [], ongoingDamage: [], ...rest });
const save = (ability: NonNullable<CreatureRider['save']>['ability'], dc: number, half = false) => ({ ability, dc, half });
const TEN_ROUNDS = { duration: { rounds: 10 }, repeatSave: { at: 'turnEnd' as const } };

/** Made up: no SRD stat block puts a condition behind "plus ... damage". The red dragon's Bite with one added. */
const conditionalBite = (tail: string): NameDescription => ({ name: 'Bite', description: dragon('Bite').description.replace(/\.$/, ` ${tail}.`) });

const STRENGTH_DRAIN = { name: 'Strength Drain', description: 'Melee Weapon Attack: +4 to hit, reach 5 ft., one creature. Hit: 9 (2d6 + 2) necrotic damage, and the target\'s Strength score is reduced by 1d4. The target dies if this reduces its Strength to 0. Otherwise, the reduction lasts until the target finishes a short or long rest. If a non-evil humanoid dies from this attack, a new shadow rises from the corpse 1d4 hours later.' };
const DREADFUL_GLARE = { name: 'Dreadful Glare', description: 'The mummy targets one creature it can see within 60 ft. of it. If the target can see the mummy, it must succeed on a DC 11 Wisdom saving throw against this magic or become frightened until the end of the mummy\'s next turn. If the target fails the saving throw by 5 or more, it is also paralyzed for the same duration.' };

const TABLE: Array<[string, NameDescription, CreatureRider[], string[]]> = [
  ["a wolf's Bite", WOLF_BITE, [rider('Bite', 'hit', { save: save('str', 11), targetFilter: { is: 'creature' }, conditions: ['prone'] })], []],
  ["a ghoul's Claws", GHOUL_CLAWS, [rider('Claws', 'hit', { save: save('con', 10), targetFilter: { is: 'creature', not: ['elf', 'undead'] }, conditions: ['paralyzed'], ...TEN_ROUNDS })], []],
  ["a giant spider's Bite", SPIDER_BITE,
    [rider('Bite', 'hit', { save: save('con', 11, true), damage: [{ dice: '2d8', average: 9, type: 'poison' }] })],
    ['If the poison damage reduces the target to 0 hit points, the target is stable but poisoned for 1 hour, even after regaining hit points, and is paralyzed while poisoned in this way.']],
  ["a giant spider's Web", SPIDER_WEB,
    [rider('Web', 'hit', { conditions: ['restrained'], escapeDc: 12, escapeAbility: 'str' })],
    ['The webbing can also be attacked and destroyed (AC 10; hp 5; vulnerability to fire damage; immunity to bludgeoning, poison, and psychic damage).']],
  ["a vampire's Bite", VAMPIRE_BITE,
    [rider('Bite', 'hit', { damage: [{ dice: '3d6', average: 10, type: 'necrotic' }], hpMaxReduction: { by: 'damageTaken', type: 'necrotic', until: 'longRest', diesAtZero: true } })],
    [
      'Melee Weapon Attack: +9 to hit, reach 5 ft., one willing creature, or a creature that is grappled by the vampire, incapacitated, or restrained.',
      'the vampire regains hit points equal to that amount',
      "A humanoid slain in this way and then buried in the ground rises the following night as a vampire spawn under the vampire's control.",
    ]],
  ["a mummy's Rotting Fist (a curse, what no field holds of it stays unread)", ROTTING_FIST,
    [
      rider('Rotting Fist', 'hit', { damage: [{ dice: '3d6', average: 10, type: 'necrotic' }] }),
      rider('Rotting Fist', 'hit', { save: save('con', 12), targetFilter: { is: 'creature' }, curse: { name: 'Mummy rot', daily: '3d6' } }),
    ],
    ["can't regain hit points", 'its body turns to dust']],
  ["a shadow's Strength Drain", STRENGTH_DRAIN,
    [rider('Strength Drain', 'hit', { scoreReduction: { ability: 'str', dice: '1d4', until: 'shortRest', diesAtZero: true } })],
    ["If a non-evil humanoid dies from this attack, a new shadow rises from the corpse 1d4 hours later."]],
  ["a werebear's Bite (its curse, by the werebear's name)", { name: 'Bite', description: 'Melee Weapon Attack: +7 to hit, reach 5 ft., one target. Hit: 15 (2d10 + 4) piercing damage. If the target is a humanoid, it must succeed on a DC 14 Constitution saving throw or be cursed with were bear lycanthropy.' },
    [rider('Bite', 'hit', { save: save('con', 14), targetFilter: { is: 'humanoid' }, curse: { name: 'Werebear lycanthropy' } })], []],
  ["a mummy's Dreadful Glare (one target, that must see it)", DREADFUL_GLARE,
    [rider('Dreadful Glare', 'failedSave', { save: save('wis', 11), conditions: ['frightened'], duration: { until: 'turnEnd', of: 'source' } })],
    [
      'The mummy targets one creature it can see within 60 ft. of it.',
      'If the target can see the mummy',
      'If the target fails the saving throw by 5 or more, it is also paralyzed for the same duration.',
    ]],
  ["a wight's Life Drain", LIFE_DRAIN,
    [rider('Life Drain', 'hit', { save: save('con', 13), hpMaxReduction: { by: 'damageTaken', until: 'longRest', diesAtZero: true } })],
    [
      "A humanoid slain by this attack rises 24 hours later as a zombie under the wight's control, unless the humanoid is restored to life or its body is destroyed.",
      'The wight can have no more than twelve zombies under its control at one time.',
    ]],
  ["a roper's Tendril", TENDRIL,
    [rider('Tendril', 'hit', { conditions: ['grappled', 'restrained'], hangsOn: 'grappled', escapeDc: 15, duration: { until: 'grappleEnds' } })],
    ["has disadvantage on Strength checks and Strength saving throws, and the roper can't use the same tendril on another target"]],
  ["a constrictor snake's Constrict", CONSTRICT,
    [rider('Constrict', 'hit', { conditions: ['grappled', 'restrained'], hangsOn: 'grappled', escapeDc: 14, duration: { until: 'grappleEnds' } })],
    ["the snake can't constrict another target"]],
  ["an ankheg's Bite (size limit)", ANKHEG_BITE,
    [
      rider('Bite', 'hit', { damage: [{ dice: '1d6', average: 3, type: 'acid' }] }),
      rider('Bite', 'hit', { maxSize: 'Large', conditions: ['grappled'], escapeDc: 13, duration: { until: 'grappleEnds' } }),
    ],
    ['Until this grapple ends, the ankheg can bite only the grappled creature and has advantage on attack rolls to do so.']],
  ["a behir's Constrict (a grapple that depends on the behir is not guessed)", BEHIR_CONSTRICT,
    [rider('Constrict', 'hit', { maxSize: 'Large', damage: [{ dice: '2d10+6', average: 17, type: 'slashing' }] })],
    ["The target is grappled (escape DC 16) if the behir isn't already constricting a creature, and the target is restrained until this grapple ends."]],
  ["a pit fiend's Bite (ongoing damage)", PIT_FIEND_BITE,
    [rider('Bite', 'hit', { save: save('con', 21), conditions: ['poisoned'], repeatSave: { at: 'turnEnd' }, ongoingDamage: [{ dice: '6d6', average: 21, type: 'poison', of: 'target' }] })],
    ["can't regain hit points"]],
  ["a basilisk's Petrifying Gaze, a trait", PETRIFYING_GAZE,
    [rider('Petrifying Gaze', 'failedSave', { save: save('con', 12), area: { shape: 'radius', feet: 30 }, conditions: ['restrained'], repeatSave: { at: 'turnEnd', once: true, onFail: 'petrified' }, when: 'turnStart', forces: true, provisos: ['the two of them can see each other', "if the basilisk isn't incapacitated"] })],
    [
      'the two of them can see each other',
      "if the basilisk isn't incapacitated",
      'petrified until freed by the greater restoration spell or other magic',
      "A creature that isn't surprised can avert its eyes to avoid the saving throw at the start of its turn.",
      "If it does so, it can't see the basilisk until the start of its next turn, when it can avert its eyes again.",
      'If it looks at the basilisk in the meantime, it must immediately make the save.',
      'If the basilisk sees its reflection within 30 ft. of it in bright light, it mistakes itself for a rival and targets itself with its gaze.',
    ]],
  ["an adult red dragon's Bite", dragon('Bite'), [rider('Bite', 'hit', { damage: [{ dice: '2d6', average: 7, type: 'fire' }] })], []],
  ["an adult red dragon's Fire Breath", dragon('Fire Breath'),
    [rider('Fire Breath', 'failedSave', { save: save('dex', 21, true), area: { shape: 'cone', feet: 60 }, damage: [{ dice: '18d6', average: 63, type: 'fire' }] })], []],
  ["an adult red dragon's Frightful Presence", dragon('Frightful Presence'),
    [rider('Frightful Presence', 'failedSave', { save: save('wis', 19), area: { shape: 'radius', feet: 120 }, conditions: ['frightened'], ...TEN_ROUNDS })],
    [
      "of the dragon's choice",
      'aware of it',
      "If a creature's saving throw is successful or the effect ends for it, the creature is immune to the dragon's Frightful Presence for the next 24 hours.",
    ]],
  ["the tarrasque's Frightful Presence (disadvantage in sight has no field)", TARRASQUE_PRESENCE,
    [rider('Frightful Presence', 'failedSave', { save: save('wis', 17), area: { shape: 'radius', feet: 120 }, conditions: ['frightened'], ...TEN_ROUNDS })],
    [
      "of the tarrasque's choice",
      'aware of it',
      'with disadvantage if the tarrasque is within line of sight',
      "If a creature's saving throw is successful or the effect ends for it, the creature is immune to the tarrasque's Frightful Presence for the next 24 hours.",
    ]],
  ['two breath weapons under one entry', SILVER_BREATH,
    [
      rider('Cold Breath', 'failedSave', { save: save('con', 20, true), area: { shape: 'cone', feet: 60 }, damage: [{ dice: '13d8', average: 58, type: 'cold' }] }),
      rider('Paralyzing Breath', 'failedSave', { save: save('con', 20), area: { shape: 'cone', feet: 60 }, conditions: ['paralyzed'], ...TEN_ROUNDS }),
    ],
    ['The dragon uses one of the following breath weapons.']],
  ['extra damage with "if" behind it (all of it stays unread)', conditionalBite('if the target is grappled'), [], ['plus 7 (2d6) fire damage if the target is grappled.']],
  ['extra damage with "against" behind it', conditionalBite('against undead'), [], ['plus 7 (2d6) fire damage against undead.']],
  ["a medusa's Petrifying Gaze", MEDUSA_GAZE,
    [rider('Petrifying Gaze', 'failedSave', { save: save('con', 14), area: { shape: 'radius', feet: 30 }, conditions: ['restrained'], repeatSave: { at: 'turnEnd', once: true, onFail: 'petrified' }, when: 'turnStart', forces: true, provisos: ['that can see the eyes', "if the medusa isn't incapacitated and can see the creature"] })],
    [
      'that can see the eyes',
      "if the medusa isn't incapacitated and can see the creature",
      'If the saving throw fails by 5 or more, the creature is instantly petrified.',
      'The petrification lasts until the creature is freed by the greater restoration spell or other magic.',
      'Unless surprised, a creature can avert its eyes to avoid the saving throw at the start of its turn.',
      "If the creature does so, it can't see the medusa until the start of its next turn, when it can avert its eyes again.",
      'If the creature looks at the medusa in the meantime, it must immediately make the save.',
      'If the medusa sees itself reflected on a polished surface within 30 ft. of it and in an area of bright light, the medusa is, due to its curse, affected by its own gaze.',
    ]],
  ["a dretch's Fetid Cloud (its radius is the area)", FETID_CLOUD,
    [rider('Fetid Cloud', 'failedSave', { save: save('con', 11), area: { shape: 'radius', feet: 10 }, conditions: ['poisoned'], duration: { until: 'turnStart', of: 'target' }, when: 'turnStart' })],
    [
      'The gas spreads around corners, and its area is lightly obscured.',
      'It lasts for 1 minute or until a strong wind disperses it.',
      "While poisoned in this way, the target can take either an action or a bonus action on its turn, not both, and can't take reactions.",
    ]],
  ["a dust mephit's Death Burst (a save repeated \"on each of its turns\")", DUST_BURST,
    [rider('Death Burst', 'failedSave', { save: save('con', 10), area: { shape: 'radius', feet: 5 }, conditions: ['blinded'], ...TEN_ROUNDS, when: 'death' })], []],
  ["a ghast's Stench", GHAST_STENCH,
    [rider('Stench', 'failedSave', { save: save('con', 10), area: { shape: 'radius', feet: 5 }, conditions: ['poisoned'], duration: { until: 'turnStart', of: 'target' }, when: 'turnStart', immuneRounds: 14400 })], []],
  ["a pit fiend's Fear Aura (what the DM judges stands in its provisos)", FEAR_AURA,
    [rider('Fear Aura', 'failedSave', { save: save('wis', 21), area: { shape: 'radius', feet: 20 }, conditions: ['frightened'], duration: { until: 'turnStart', of: 'target' }, when: 'turnStart', immuneRounds: 14400, provisos: ['hostile to the pit fiend', 'unless the pit fiend is incapacitated'] })],
    ['hostile to the pit fiend', 'unless the pit fiend is incapacitated']],
  ["a magmin's Death Burst", MAGMIN_BURST,
    [rider('Death Burst', 'failedSave', { save: save('dex', 11, true), area: { shape: 'radius', feet: 10 }, damage: [{ dice: '2d6', average: 7, type: 'fire' }], when: 'death' })],
    ["Flammable objects that aren't being worn or carried in that area are ignited."]],
  ["a steam mephit's Death Burst (nothing on a success)", STEAM_BURST,
    [rider('Death Burst', 'failedSave', { save: save('dex', 10), area: { shape: 'radius', feet: 5 }, damage: [{ dice: '1d8', average: 4, type: 'fire' }], when: 'death' })], []],
  ["a balor's Death Throes (death and save in one sentence)", DEATH_THROES,
    [rider('Death Throes', 'failedSave', { save: save('dex', 20, true), area: { shape: 'radius', feet: 30 }, damage: [{ dice: '20d6', average: 70, type: 'fire' }], when: 'death' })],
    ["The explosion ignites flammable objects in that area that aren't being worn or carried, and it destroys the balor's weapons."]],
  ['a death that asks no save (it stays unread)', { name: 'Test Burst', description: 'When the mephit dies, it explodes in a burst of dust.' }, [], ['When the mephit dies, it explodes in a burst of dust.']],
  ["a boar's Charge (what follows a condition that is not read stays unread)", BOAR_CHARGE, [], [
    'If the boar moves at least 20 ft. straight toward a target and then hits it with a tusk attack on the same turn, the target takes an extra 3 (1d6) slashing damage.',
    'If the target is a creature, it must succeed on a DC 11 Strength saving throw or be knocked prone.',
  ]],
];

describe('the riders of SRD entries', () => {
  it.each(TABLE)('reads %s', (_label, entry, riders, unread) => {
    const read = ridersOf(entry);
    expect(read.riders).toEqual(riders);
    expect(read.unread).toEqual(unread);
  });
});

describe('a rider as an effect', () => {
  const effectOf = (entry: NameDescription) => riderEffect(ridersOf(entry).riders.find((r) => r.conditions.length)!);

  it('gives the conditions, the duration and the repeat save', () => {
    expect(effectOf(GHOUL_CLAWS)).toEqual({
      // Named after the condition: every player sent the creature reads it.
      name: 'Paralyzed',
      source: { kind: 'condition', name: 'Paralyzed' },
      modifiers: [{ kind: 'condition', condition: 'paralyzed' }],
      duration: { rounds: 10 },
      hooks: [{ at: 'turnEnd', of: 'target', action: { save: { ability: 'con', dc: 10 }, onSuccess: 'end' } }],
      tone: 'harmful',
    });
  });

  it('keeps a grapple until it is ended by hand, as a contest\'s with its escape DC, and gives no duration where the text has none', () => {
    expect(effectOf(CONSTRICT)).toMatchObject({ name: 'Grappled', source: { kind: 'condition', name: 'Grapple' }, duration: { until: 'manual' }, escape: { dc: 14 } });
    expect(effectOf(SPIDER_WEB)).toMatchObject({ name: 'Restrained', escape: { dc: 12, ability: 'str' } });
    expect(effectOf(WOLF_BITE)).not.toHaveProperty('duration');
  });

  it('is null where nothing stays on the creature', () => {
    expect(riderEffect(ridersOf(SPIDER_BITE).riders[0])).toBeNull();
  });

  it('says a save made once that leads to another condition when it is due', () => {
    expect(effectOf(PETRIFYING_GAZE)?.hooks).toEqual([{ at: 'turnEnd', of: 'target', action: { prompt: 'repeats the saving throw once: petrified on a failure, a success ends it' } }]);
  });

  it('ends with a creature\'s turn on that creature\'s clock', () => {
    const until = (at: 'turnStart' | 'turnEnd', of: 'target' | 'source') => rider('Screech', 'failedSave', { conditions: ['stunned'], duration: { until: at, of } });
    expect(riderEffect(until('turnEnd', 'source'))).toMatchObject({ duration: { rounds: 2 }, hooks: [{ at: 'turnEnd', of: 'source', action: { end: true } }] });
    expect(riderEffect(until('turnStart', 'target'))).toMatchObject({ duration: { rounds: 1 } });
    expect([riderClock(until('turnEnd', 'source')), riderClock(until('turnStart', 'target'))]).toEqual(['source', 'target']);
  });

  it('deals ongoing damage at the turn\'s start beside the condition', () => {
    expect(effectOf(PIT_FIEND_BITE)?.hooks).toEqual([
      { at: 'turnStart', of: 'target', action: { damage: { count: 6, sides: 6 }, type: 'poison' } },
      { at: 'turnEnd', of: 'target', action: { save: { ability: 'con', dc: 21 }, onSuccess: 'end' } },
    ]);
  });

  it('passes the effect check of the table', () => {
    const effects = EXCERPTS.flatMap((e) => ridersOf(e).riders).flatMap((r) => riderEffect(r) ?? []);
    expect(effects.length).toBeGreaterThan(0);
    for (const effect of effects) expect(effectSchema.safeParse(effect).success).toBe(true);
  });
});

describe('every entry of the test texts', () => {
  const clean = JSON.parse(fs.readFileSync(path.join(__dirname, '../../services/__tests__/fixtures/srdCleanTexts.json'), 'utf8')) as Array<{ kind: string; name: string; text: string }>;
  const entries: NameDescription[] = [
    ...[ADULT_RED_DRAGON, HYDRA, TROLL, VAMPIRE].flatMap((block) => ENTRY_LISTS.flatMap((list) => entriesOf(block, list))),
    ...clean.filter((t) => t.kind === 'monster').map((t) => ({ name: t.name, description: t.text })),
    ...EXCERPTS,
  ];

  it('keeps every "DC <number>" in a rider or in unread', () => {
    for (const entry of entries) {
      const { riders, unread } = ridersOf(entry);
      const kept = new Set([...riders.flatMap((r) => [r.save?.dc, r.escapeDc]), ...[...unread.join(' ').matchAll(/\bDC (\d+)/g)].map((m) => Number(m[1]))]);
      const printed = [...entry.description.matchAll(/\bDC (\d+)/g)].map((m) => Number(m[1]));
      expect({ entry: entry.name, lost: printed.filter((dc) => !kept.has(dc)) }).toEqual({ entry: entry.name, lost: [] });
    }
  });

  it('reads an empty or unrelated text without throwing', () => {
    expect(ridersOf({ name: 'Nothing', description: '' })).toEqual({ riders: [], unread: [] });
    expect(ridersOf({ name: 'Detect', description: 'The dragon makes a Wisdom (Perception) check.' })).toEqual({ riders: [], unread: ['The dragon makes a Wisdom (Perception) check.'] });
  });
});
