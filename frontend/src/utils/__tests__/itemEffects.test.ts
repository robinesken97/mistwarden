// Added for Mistwarden on 2026-12-25.
/** An item's effects in words, the window's fields both ways, and that every setting it offers is one the rules count. */
import { describe, expect, it } from 'vitest';
import {
  BONUS_TARGETS, NEW_EFFECT, ROLL_TARGETS, SET_TARGETS, draftModifier, draftPoison, effectDraft, effectLines, modifierLine, modifierTitle, newEffect, takesDice, whenOptions, withItemName, withModifier, effectRing, type EffectDraft,
} from '../itemEffects';
import { collectModifiers, rollDiceTerms, sheetRollReasons, sheetSenses } from '../rules/effects/evaluate';
import { SRD_FEATURES } from '../rules/effects/srdFeatures';
import type { Effect, Modifier, Trigger } from '../rules/effects/model';
import {
  fifthEditionArmorClassBreakdown, fifthEditionOtherSpeeds, fifthEditionSaveBreakdown, fifthEditionSkillBreakdown, fifthEditionSpeed, fifthEditionSpellAttackBreakdown, fifthEditionSpellSaveDCBreakdown, sheetAbilityScore,
} from '../rules/fifthEdition';
import { hpMaxBonus } from '../rules/effects/evaluate';
import { deriveAttacks } from '../rules/effects/attacks';
import { fifthEditionInitiativeModifier } from '../rules/initiative';

const draft = (over: Partial<EffectDraft>): EffectDraft => ({ ...NEW_EFFECT, ...over });
const made = (over: Partial<EffectDraft>): Modifier => { const m = draftModifier(draft(over)); if (typeof m === 'string') throw new Error(m); return m; };
const effect = (...modifiers: Modifier[]): Effect => ({ name: 'Ring', source: { kind: 'item', name: 'Ring' }, modifiers });
const stats = Object.fromEntries(['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'].map((a) => [a, { score: 10, modifier: 0 }]));
const sheet = (modifiers: Modifier[], more: object[] = []) => ({
  level: 1, proficiencyBonus: 2, stats, hp: { maximum: 10, current: 10 }, speed: 30, baseSpeed: 30, speedMode: 'computed', acMode: 'computed', spellcasting: { ability: 'wisdom' },
  inventory: [...(modifiers.length ? [{ name: 'Ring', equipped: true, effects: [effect(...modifiers)] }] : []), { name: 'Club', equipped: true }, ...more],
});

describe('in words', () => {
  it.each<[Modifier, string, string]>([
    [{ kind: 'bonus', target: 'ac', amount: 1 }, '+1 to Armor Class', 'While in use'],
    [{ kind: 'bonus', target: 'save.all', amount: 1 }, '+1 to every save', 'While in use'],
    [{ kind: 'bonus', target: 'save.dex', amount: -2, dice: { count: 1, sides: 4 } }, '−2 and 1d4 to DEX save', 'While in use'],
    [{ kind: 'bonus', target: 'attack.all', dice: { count: 2, sides: 6 }, when: ['noShield'] }, '+2d6 to attack rolls', 'While in use, without a shield'],
    [{ kind: 'bonus', target: 'score.con', amount: 2, max: 20 }, '+2 to CON score', 'While in use, at most 20'],
    [{ kind: 'set', target: 'score.str', value: 19, ifHigher: true }, 'STR score 19', 'While in use, if it is higher'],
    [{ kind: 'set', target: 'speed.fly', value: 60 }, 'Flying speed 60 ft', 'While in use'],
    [{ kind: 'roll', on: { kind: 'save' }, mode: 'adv', when: ['vsSpell'] }, 'Advantage on every save', 'While in use, against spells'],
    [{ kind: 'roll', on: { kind: 'check', ability: 'dex', skill: 'stealth' }, mode: 'dis' }, 'Disadvantage on stealth checks', 'While in use'],
    [{ kind: 'resist', damage: ['fire'], level: 'resistance', nonmagical: true }, 'Resistance to fire', 'While in use, nonmagical fire only'],
    [{ kind: 'conditionImmunity', conditions: ['charmed', 'frightened'] }, 'Cannot be charmed, frightened', 'While in use'],
    [{ kind: 'sense', sense: 'darkvision', feet: 60 }, 'Darkvision 60 ft', 'While in use'],
    [{ kind: 'zeroHpSave', ability: 'cha', dc: 5, dcDamage: true, notFrom: ['radiant'], notCritical: true, spends: true }, 'CHA save, DC 5 plus the damage, to stay at 1 hit point', 'While in use, not from radiant damage, not from a critical hit'],
    [{ kind: 'reflect', on: 'hit', melee: true, feet: 5, able: true, amount: 3, type: 'piercing' }, '3 piercing damage back', 'While in use, when a melee attack hits, from within 5 ft, not while incapacitated'],
    [{ kind: 'reflect', on: 'damage', types: ['psychic'], amount: 'same', type: 'psychic' }, 'The damage taken goes back as psychic', 'While in use, when psychic damage is taken'],
    [{ kind: 'reflect', on: 'hit', amount: 'half', type: 'radiant' }, 'Half the damage taken goes back as radiant', 'While in use, when an attack hits'],
    [{ kind: 'zeroHpStay', cost: { from: 'Ki' }, outright: true }, 'Stay at 1 hit point instead of 0', 'While in use, for 1 Ki'],
    [{ kind: 'knack', does: 'critSurprised' }, 'Hits on a surprised creature are critical', 'While in use'],
    [{ kind: 'knack', does: 'guardAfterHit' }, '+4 Armor Class against a creature that hit, for the rest of the turn', 'While in use'],
    [{ kind: 'knack', does: 'markMoves', when: ['state:rage'] }, 'Moves to another creature once its target falls', 'While in use, while rage'],
    [{ kind: 'knack', does: 'sneakAlone' }, 'Sneak Attack while only the target is within 5 ft', 'While in use'],
    [{ kind: 'roll', on: { kind: 'attack' }, mode: 'adv', when: ['vsNotActed'] }, 'Advantage on attack rolls', 'While in use, against a creature that has not taken a turn yet'],
    [{ kind: 'extraAttack', after: 'firstTurn', dice: { count: 1, sides: 8 } }, 'One more weapon attack, +1d8 damage', 'With the Attack action on the first turn of a fight'],
    [{ kind: 'extraAttack', after: 'flurry', attacks: 3 }, 'Up to 3 more strikes with Flurry of Blows', 'Each strike against another creature'],
    [{ kind: 'reaction', reaction: { on: 'hit', do: 'halve', types: ['fire', 'cold'], saves: true } }, 'Reaction: half the damage', 'While in use, when hit, or a save lets damage through, fire, cold damage only'],
    [{ kind: 'reaction', reaction: { on: 'hit', do: 'miss', die: { sides: 6, min: 4 }, marked: true } }, 'Reaction: the attack misses on 4 or more on a d6', 'While in use, when hit, from the creature the state names'],
    [{ kind: 'reaction', reaction: { on: 'hit', do: 'reduce', perSlotLevel: 5 } }, 'Reaction: less damage', 'While in use, when hit, 5 for each level of a spell slot'],
    [{ kind: 'reaction', reaction: { on: 'allyHit', do: 'reduce', dice: { count: 2, sides: 6 }, feet: 30, back: { type: 'force', with: 'Test Echo' } }, when: ['state:rage'] }, 'Reaction: 2d6 less damage', 'While in use, while rage, when another creature is hit, within 30 ft, as much back as force with Test Echo'],
    [{ kind: 'reaction', reaction: { on: 'allyHit', do: 'ac', dice: { count: 1, sides: 8 }, self: true, orHalve: true, costs: 'Test Pool' } }, 'Reaction: +1d8 to Armor Class', 'While in use, when you or another creature is hit, half the damage if it still hits, for Test Pool'],
    [{ kind: 'reaction', reaction: { on: 'allyHit', do: 'instead', half: true } }, 'Reaction: take half of the damage in its place', 'While in use, when another creature is hit'],
    [{ kind: 'reaction', reaction: { on: 'savePassed', do: 'save', ability: 'wis', gives: ['charmed'], atAsker: true } }, 'Reaction: WIS save or charmed for who asked', 'While in use, when you save against being charmed'],
    [{ kind: 'reaction', reaction: { on: 'savePassed', do: 'damage', abilities: ['int', 'wis'], dice: { count: 2, sides: 8 }, type: 'force', feet: 30 } }, 'Reaction: 2d8 force damage to who asked for the save', 'While in use, when you or another creature saves with INT or WIS, within 30 ft'],
    [{ kind: 'reaction', reaction: { on: 'allyHit', do: 'normal', self: true, feet: 30 } }, 'Reaction: a critical hit is a normal one', 'While in use, when you or another creature is hit, within 30 ft'],
    [{ kind: 'reaction', reaction: { on: 'allyHit', do: 'elsewhere', feet: 30 } }, 'Reaction: the attack hits another creature in its place', 'While in use, when another creature is hit, within 30 ft'],
    [{ kind: 'reaction', reaction: { on: 'damaged', do: 'damage', amount: 5, type: 'radiant', attack: 'melee' } }, 'Reaction: 5 radiant damage back', 'While in use, when damaged, melee attacks only'],
    [{ kind: 'reaction', reaction: { on: 'allyDamaged', do: 'save', ability: 'wis', amount: 'same', type: 'radiant' } }, 'Reaction: WIS save against the damage taken as radiant', 'While in use, when another creature is damaged'],
    [{ kind: 'reaction', reaction: { on: 'attackOver', do: 'attack', feet: 5, minSize: 'Large' } }, 'Reaction: an attack on that creature', 'While in use, when a foe attacked you, Large or larger, within 5 ft'],
    [{ kind: 'reaction', reaction: { on: 'foeHit', do: 'attack', feet: 5 } }, 'Reaction: an attack on that creature', 'While in use, when another creature hits a foe, within 5 ft'],
    [{ kind: 'reaction', reaction: { on: 'savePassed', do: 'save', ability: 'wis', gives: ['charmed', 'frightened'], feet: 60 } }, 'Reaction: WIS save or charmed or frightened', 'While in use, when you or another creature saves against being charmed or frightened, within 60 ft'],
    [{ kind: 'reaction', reaction: { on: 'hit', do: 'none', ends: 'test-light', saves: true } }, 'Reaction: no damage', 'While in use, when hit, or a save lets damage through, test light ends with it'],
    [{ kind: 'reaction', reaction: { on: 'turnStart', do: 'save', ability: 'con', dice: { count: 1, sides: 4 }, type: 'necrotic', feet: 10 } }, 'Reaction: CON save or 1d4 necrotic damage', 'While in use, when a foe starts its turn near you, within 10 ft'],
    [{ kind: 'reaction', reaction: { on: 'turnEnd', do: 'save', ability: 'wis', gives: ['charmed', 'incapacitated'], stops: true, move: 30, maxSize: 'Huge', feet: 30 } }, 'Reaction: WIS save or charmed and incapacitated, speed 0, moved 30 ft', 'While in use, when a foe ends its turn near you, Huge or smaller, within 30 ft'],
    [{ kind: 'reaction', reaction: { on: 'turnEnd', do: 'move', feet: 5 } }, 'Reaction: move up to half your speed', 'While in use, when a foe ends its turn near you, within 5 ft'],
    [{ kind: 'reaction', reaction: { on: 'saveFailed', do: 'plus', dice: { count: 1, sides: 4 }, free: true, costs: 'Test Pool' } }, 'Reaction: +1d4 on a failed save', 'While in use, when you fail a save, without your reaction, for Test Pool'],
    [{ kind: 'reaction', reaction: { on: 'allySaveFailed', do: 'reroll', natural1: true, feet: 30 } }, 'Reaction: the d20 of a failed save is rolled again', 'While in use, when another creature fails a save, on a rolled 1, within 30 ft'],
    [{ kind: 'reaction', reaction: { on: 'attacked', do: 'divert', to: 'cover' } }, 'Reaction: the attack is made on a creature that gives you cover', 'While in use, when attacked'],
    [{ kind: 'reaction', reaction: { on: 'attacked', do: 'divert', to: 'nearest', ability: 'wis', feet: 30 } }, 'Reaction: WIS save or the attack is made on the creature nearest to the attacker', 'While in use, when attacked, within 30 ft'],
    [{ kind: 'reaction', reaction: { on: 'saveAsked', do: 'attack' } }, 'Reaction: an attack on that creature', 'While in use, before a save a foe asks for, and a hit makes that save'],
    [{ kind: 'reaction', reaction: { on: 'attackOver', do: 'attack', afterMiss: 'Test Ward' } }, 'Reaction: an attack on that creature', 'While in use, when Test Ward makes an attack miss'],
    [{ kind: 'reaction', reaction: { on: 'damaged', do: 'attack', keptBy: 'Relentless Endurance' } }, 'Reaction: an attack on that creature', 'While in use, when damaged, and kept at 1 hit point by Relentless Endurance'],
    [{ kind: 'reaction', reaction: { on: 'castSpell', do: 'save', ability: 'casting', spares: true } }, 'Reaction: a save with the spell\'s ability or the spell fails against you', 'While in use, when a spell targets you'],
    [{ kind: 'reaction', reaction: { on: 'castSpell', do: 'save', ability: 'cha', alone: true } }, 'Reaction: CHA save or the spell fails', 'While in use, when a spell targets you alone'],
    [{ kind: 'conditionImmunity', conditions: ['charmed', 'frightened'], suspends: true, when: ['state:rage'] }, 'Cannot be charmed, frightened', 'While in use, while rage, what already does so is suspended'],
    [{ kind: 'bonusAction', does: ['dash', 'useObject'], when: ['state:rage'] }, 'Bonus action: Dash, Use an Object', 'While in use, while rage'],
    [{ kind: 'proficiency', what: 'save', key: 'wis', level: 'proficient', when: ['state:rage'] }, 'Proficiency in WIS saves', 'While in use, while rage'],
    [{ kind: 'bonus', target: 'damage.all', amount: 2, when: ['thrown'] }, '+2 to damage rolls', 'While in use, with a thrown weapon'],
    [{ kind: 'weaponType', type: 'radiant', on: 'melee', when: ['state:rage'] }, 'Weapon damage is radiant', 'While in use, while rage, with a melee weapon'],
    [{ kind: 'spellMod', mod: { do: 'saveHinder' } }, 'Disadvantage for others on saves against your spells', 'While in use'],
    [{ kind: 'knack', does: 'noCriticals' }, 'Critical hits against you are normal hits', 'While in use'],
    [{ kind: 'reach', feet: 5, ownTurn: true }, 'Melee attacks reach 5 ft farther', 'While in use, on your own turn'],
    [{ kind: 'spellMod', mod: { do: 'noConcentration', spell: 'bless' } }, 'Casts bless without concentration', 'While in use'],
    [{ kind: 'spellMod', mod: { do: 'range', spell: 'eldritch blast', feet: 300 } }, 'Range of eldritch blast 300 ft', 'While in use, if it is higher'],
    [{ kind: 'proficiency', what: 'tool', key: '*', level: 'expertise' }, 'Expertise in every tool', 'While in use'],
    [{ kind: 'creatureType', type: 'fey' }, 'Creature type: fey', 'While in use'],
    [{ kind: 'turn', hook: { at: 'turnStart', do: 'heal', dice: { count: 1, sides: 6 }, amount: 2 }, when: ['state:test'] }, 'Regain 1d6 + 2 hit points', 'While in use, while test, as your turn starts'],
    [{ kind: 'saveAttack', area: { shape: 'sphere', feet: 10 }, ability: 'wis', dc: 13, action: 'action', damage: { dice: { count: 1, sides: 6 }, type: 'radiant' }, hinders: ['undead', 'fiend'], passed: { modifiers: [{ kind: 'bonus', target: 'speed.walk', amount: -10 }], rounds: 1 } }, 'WIS save asked of each creature in an area', 'While in use, disadvantage for undead, fiend, on a success −10 to walking speed'],
    [{ kind: 'actSurprised', state: 'rage' }, 'Acts while surprised once rage begins', 'While in use'],
    [{ kind: 'grantMore', of: 'Bardic Inspiration', plus: 2, tempHp: 5 }, '+2 with the die, 5 temporary hit points', 'While in use, for who gets your Bardic Inspiration die'],
    [{ kind: 'grantMore', of: 'Test Verse', ac: true }, 'May go on Armor Class as a reaction', 'While in use, for who gets your Test Verse die'],
    [{ kind: 'nextHitDoubled' }, 'The next hit on it deals double damage', 'While in use'],
    [{ kind: 'situation', on: { kind: 'check', ability: 'int', skill: 'history' }, does: 'expertise', text: 'about old coins' }, 'Double proficiency about old coins', 'While in use, a switch on history checks'],
    [{ kind: 'size', steps: 1 }, 'One size larger', 'While in use'],
    [{ kind: 'slotTrade', from: 'Test Pool', slot: { costs: [2, 3] }, points: { perLevel: 1 }, action: 'bonus' }, 'Make a spell slot of up to level 2', 'Bonus action, for 2, 3 of Test Pool by level, a slot gives 1 for each level back'],
    [{ kind: 'slotTrade', points: { each: 1, highest: 3 } }, 'Turn a spell slot into points', 'No action, a slot of up to level 3 gives 1 of its own points or uses'],
    [{ kind: 'terrain', ignores: 'named', named: ['ice', 'snow'] }, 'No extra movement on difficult terrain named ice, snow', 'While in use'],
    [{ kind: 'chosenCost', from: 'Test Pool', most: 3, to: 'one', feet: 30, does: { damage: { count: 1, sides: 6 }, type: 'fire' }, save: { ability: 'dex', dc: 13 }, each: { dice: 1 }, action: 'action' }, 'DEX save or 1d6 fire damage, 1 more die for each point more', 'Action, for 1 to 3 of Test Pool, one creature within 30 ft'],
    [{ kind: 'chosenCost', most: 4, least: 2, per: 2, does: { tempHp: 5 }, each: { amount: 5 } }, '5 temporary hit points, 5 more for each 2 points more', 'No action, for 2 to 4 of its own points or uses'],
    [{ kind: 'chosenCost', slot: true, inForm: true, most: 9, does: { heal: { count: 1, sides: 8 } }, each: { dice: 1 }, action: 'bonus' }, 'Regain 1d8 hit points, 1 more die for each level of the slot above the least', 'Bonus action, for a spell slot of level 1 to 9, in another shape'],
    [{ kind: 'allyActs', does: ['attack', 'move'], feet: 30, reaction: true, half: true, safe: true, action: 'bonus' }, 'An ally may attack or move half its speed at once', 'Bonus action, within 30 ft, with its reaction, without opportunity attacks'],
    [{ kind: 'absorb', points: 8, stays: true, refills: 'long' }, 'A ward that takes 8 damage first', 'While in use, waits at 0 for its refill or a long rest'],
    [{ kind: 'absorb' }, 'Takes damage before you do', 'While in use'],
    [{ kind: 'rollAhead', count: 3, sides: 6, does: 'add', on: ['attack', 'save'], perTurn: 1 }, 'Roll 3d6 ahead of time', 'Later one is added to a roll, of the kind attack or save, 1 a turn'],
    [{ kind: 'makesItem', item: { name: 'Test Charm', quantity: 3 }, atMost: 2, oldestGoes: true, lasts: { until: 'long' }, action: 'action' }, 'Make 3 × Test Charm', 'Action, 2 at once, or the oldest is gone, gone after a long rest'],
    [{ kind: 'showsDefenses', feet: 60, cost: { from: 'Test Pool' }, action: 'bonus' }, 'Learn what a creature is immune, resistant and vulnerable to', 'Bonus action, uses Test Pool, within 60 ft, told to you alone'],
    [{ kind: 'placesArea', feet: 10, range: 60, lasts: { rounds: 10 }, reach: 'enemies', grants: { speed: 0 }, move: { feet: 30, cost: 'bonus' }, action: 'action' }, 'Place an aura of 10 ft', 'Action, within 60 ft, for enemies, for 10 rounds, moved up to 30 ft with a bonus action'],
    [{ kind: 'placesArea', feet: 30, range: 60, lasts: { rounds: 10 }, tempHp: { count: 1, sides: 6 }, grants: { saveAdvantage: 'all' } }, 'Place an aura of 30 ft', 'No action, within 60 ft, 1d6 temporary hit points at the start, for 10 rounds'],
    [{ kind: 'placesArea', feet: 20, range: 30, lasts: { until: 'short' }, zone: { effect: 'difficult', damage: { count: 2, sides: 6 }, type: 'cold', save: { ability: 'con', dc: 13 } } }, 'Place an area of 20 ft: 2d6 cold damage, difficult terrain', 'No action, within 30 ft, half on a CON save, until a short rest'],
  ])('%j', (m, title, line) => { expect([modifierTitle(m), modifierLine(m)]).toEqual([title, line]); });

  it.each<[Trigger, string, string, string]>([
    [{ on: 'castSpell', spell: { least: 1, schools: ['evocation'], list: 'Cleric' }, action: { heal: { count: 1, sides: 6 } } }, 'Regain 1d6 hit points', 'After you cast a spell of level 1 or higher, of evocation, of the Cleric list', 'helps'],
    [{ on: 'zeroHp', spell: { most: 0 }, action: { tempHp: 5 } }, '5 temporary hit points', 'When you bring a creature to 0 hit points with a spell that is a cantrip', 'helps'],
    [{ on: 'castSpell', foesWithin: 10, save: { ability: 'dex', dc: 13, half: true }, action: { damage: { count: 2, sides: 6 }, type: 'fire' } }, 'DEX save or 2d6 fire damage', 'After you cast a spell, for each foe within 10 ft, half on a success', 'helps'],
    [{ on: 'used', used: 'Second Wind', cost: { from: 'Ki' }, action: { modifiers: [{ kind: 'bonus', target: 'ac', amount: 1 }] }, duration: { rounds: 1 } }, '+1 to Armor Class', 'When you use Second Wind, for Ki', 'helps'],
    [{ on: 'diesNear', feet: 30, foe: true, action: { heal: 2 } }, 'Regain 2 hit points', 'When a foe within 30 ft dies', 'helps'],
    [{ on: 'hit', runUp: 20, save: { ability: 'str', dc: 13 }, action: { modifiers: [{ kind: 'condition', condition: 'prone' }] } }, 'STR save or prone', 'When you hit after moving 20 ft straight toward the target', 'helps'],
    [{ on: 'passes', action: { damage: 3, type: 'slashing' } }, '3 slashing damage', 'When you move by a foe within 5 ft on your turn', 'helps'],
    [{ on: 'hit', second: 5, action: { damage: { count: 1, sides: 4 }, type: 'lightning' } }, '1d4 lightning damage', 'When you hit, also on another foe within 5 ft of it', 'helps'],
    [{ on: 'hit', second: 5, uses: 1, save: { ability: 'con', dc: 11 }, action: { damage: { count: 1, sides: 4 }, type: 'poison' } }, 'CON save or 1d4 poison damage', 'A poison is gone from the weapon with the hit that delivers it, so it reaches no second creature', 'helps'],
    [{ on: 'castSpell', spell: { least: 1, schools: ['abjuration'] }, action: { refill: 'Test Aegis', perSpellLevel: 2 } }, 'Test Aegis regains 2 points for each level of the spell', 'After you cast a spell of level 1 or higher, of abjuration', 'helps'],
    [{ on: 'used', used: 'Rage', action: { table: { sides: 6, rows: [{ upTo: 2, text: 'Warm rain.', does: { tempHp: 6 } }, { upTo: 3, text: 'Mist' }, { upTo: 6, text: 'Nothing' }] } } }, 'Roll 1d6 on its table: 1 to 2 warm rain; 3 mist; 4 to 6 nothing', 'When you use Rage', 'helps'],
    [{ on: 'used', used: 'dodge', action: { tempHp: 3 } }, '3 temporary hit points', 'When you use Dodge', 'helps'],
    [{ on: 'castSpell', action: { damage: 2, type: 'necrotic' } }, '2 necrotic damage', 'After you cast a spell', 'harms'],
  ])('a trigger at a moment: %j', (trigger, title, line, ring) => {
    expect(effectLines([{ name: 'Test', source: { kind: 'item', name: 'Test' }, modifiers: [], trigger }])).toEqual([expect.objectContaining({ modifier: null, title, line, ring })]);
  });

  it('has words for the SRD items that only change numbers, and goes by the name where it has none', () => {
    const items = Object.entries(SRD_FEATURES).filter(([key, { effects }]) => key.startsWith('item:') && key !== 'item:*:net' && !effects?.some((e) => e.trigger?.coats));
    for (const [key, { effects }] of items) for (const row of effectLines(effects!)) expect([key, row.title]).toEqual([key, expect.stringMatching(/^(\+\d to |[A-Z]{3} score \d+)/)]);
    expect(effectLines(SRD_FEATURES['item:*:net'].effects!)).toEqual([{ effect: 0, modifier: null, m: null, title: 'Net', line: 'While in use, as it was set.', ring: 'plain' }]);
  });
});

describe('a poison for a weapon', () => {
  it('is in words, and the fields read back every one of the SRD', () => {
    const rows = ['basic poison', 'drow poison', 'serpent venom'].map((name) => effectLines(SRD_FEATURES[`item:*:${name}`].effects!)[0]);
    expect(rows.map((r) => [r.title, r.line])).toEqual([
      ['1d4 poison damage', 'On a weapon for 1 minute, DC 10 Constitution save'], ['Poisoned', 'On a weapon until it hits, DC 13 Constitution save'], ['3d6 poison damage', 'On a weapon until it hits, DC 11 Constitution save'],
    ]);
    expect(rows.map((r) => r.poison && draftPoison(r.poison))).toEqual(['basic poison', 'drow poison', 'serpent venom'].map((name) => SRD_FEATURES[`item:*:${name}`].effects![0].trigger));
  });

  it('says what is missing', () => {
    expect([draftPoison(draft({ what: 'poison' })), draftPoison(draft({ what: 'poison', dice: '2' }))]).toEqual(['Give damage or a condition.', 'Choose the die.']);
  });
});

describe('the fields', () => {
  it('read back what they write', () => {
    for (const d of [draft({}), draft({ stat: 'save.all', dice: '2', die: 'd6' }), draft({ what: 'set', value: 21, when: '["noBodyArmor"]' }), draft({ what: 'roll', mode: 'dis', when: '["vsPoison"]' }),
      draft({ what: 'resist', type: 'cold', level: 'immunity' }), draft({ what: 'conditionImmunity', conditions: ['prone'] }), draft({ what: 'sense', sense: 'blindsight', feet: 30 })]) {
      const m = draftModifier(d) as Modifier;
      expect(draftModifier(effectDraft(m)!)).toEqual(m);
    }
  });

  it('keep of an edited one what they do not show, and leave one they cannot show alone', () => {
    const was: Modifier = { kind: 'resist', damage: ['fire'], level: 'resistance', nonmagical: true };
    expect(draftModifier({ ...effectDraft(was)!, type: 'cold' }, was)).toEqual({ ...was, damage: ['cold'] });
    expect(draftModifier(draft({ what: 'sense' }), was)).toEqual({ kind: 'sense', sense: 'darkvision', feet: 60 });
    for (const m of [{ kind: 'bonus', target: 'ac', amount: { proficiency: true } }, { kind: 'set', target: 'ac', value: 13, plusAbility: 'dex' }, { kind: 'speedScale', factor: 2 }, { kind: 'resist', damage: ['fire', 'cold'], level: 'resistance' }] as Modifier[]) expect(effectDraft(m)).toBeNull();
  });

  it('drops what limited the old number once another is chosen', () => {
    const was = { kind: 'bonus', target: 'damage.all', amount: 2, damageType: 'fire' } as unknown as Modifier;
    const drafted = effectDraft(was)!;
    expect(draftModifier({ ...drafted, amount: 3 }, was)).toEqual({ ...was, amount: 3 });
    expect(draftModifier({ ...drafted, stat: 'ac' }, was)).toEqual({ kind: 'bonus', target: 'ac', amount: 2 });
  });

  it('say what is missing', () => {
    expect([draftModifier(draft({ amount: 0 })), draftModifier(draft({ stat: 'save.all', dice: '1' })), draftModifier(draft({ stat: 'save.all', dice: '0', die: 'd4' })), draftModifier(draft({ what: 'conditionImmunity' }))])
      .toEqual(['Give an amount.', 'Choose the die.', 'Give at least one die.', 'Choose a condition.']);
  });
});

describe('what the window offers counts on a sheet', () => {
  /** Every number a target could land on. */
  const numbers = (data: object) => JSON.stringify([
    fifthEditionArmorClassBreakdown(data).total, fifthEditionInitiativeModifier(data), ...Object.keys(stats).map((a) => fifthEditionSaveBreakdown(data, a).total), fifthEditionSkillBreakdown(data, 'athletics').total,
    fifthEditionSpellSaveDCBreakdown(data).total, fifthEditionSpellAttackBreakdown(data).total, fifthEditionSpeed(data).value, fifthEditionOtherSpeeds(data), hpMaxBonus(data),
    ...Object.keys(stats).map((a) => sheetAbilityScore(data, a, 10)), deriveAttacks(data, collectModifiers({ sheet: data })).map((a) => [a.attackBonus, a.damageRoll]),
  ]);
  const leather = { name: 'Leather', equipped: true, armor: { kind: 'light', base: 11 } };
  const shield = { name: 'Shield', equipped: true, armor: { kind: 'shield', base: 2 } };

  it.each(BONUS_TARGETS)('a bonus to %s, with and without a shield or armor', (stat) => {
    expect(numbers(sheet([made({ stat })]))).not.toBe(numbers(sheet([])));
    for (const [when, worn] of [['["noBodyArmor"]', leather], ['["noShield"]', shield]] as const) {
      expect(whenOptions(draft({ stat })).map(([v]) => v)).toContain(when);
      expect(numbers(sheet([made({ stat, when })]))).not.toBe(numbers(sheet([])));
      expect(numbers(sheet([made({ stat, when })], [worn]))).toBe(numbers(sheet([], [worn])));
    }
    if (takesDice(stat)) expect(rollDiceTerms([stat], collectModifiers({ sheet: sheet([made({ stat, dice: '1', die: 'd4' })]) }), {})).toHaveLength(1);
  });

  it.each(SET_TARGETS)('%s set to a number', (setStat) => { expect(numbers(sheet([made({ what: 'set', setStat, value: 25 })]))).not.toBe(numbers(sheet([]))); });

  it.each(ROLL_TARGETS)('advantage %s (%s)', (roll) => {
    const m = made({ what: 'roll', roll }) as Extract<Modifier, { kind: 'roll' }>;
    const on = { ...m.on, ability: m.on.ability ?? ('str' as const) };
    const data = sheet([m]);
    expect(sheetRollReasons(data, on, collectModifiers({ sheet: data }))).toEqual([{ label: 'Ring', effect: 'adv' }]);
  });

  it('a resistance waits for the armor worn, a sense reaches the sheet', () => {
    const resist = made({ what: 'resist', when: '["noShield"]' });
    expect(collectModifiers({ sheet: sheet([resist]) })).toHaveLength(1);
    expect(collectModifiers({ sheet: sheet([resist], [shield]) }).filter((s) => s.modifier.kind === 'resist')).toEqual([]);
    expect(sheetSenses(sheet([made({ what: 'sense' })])).darkvision).toBe(60);
  });

  it('offers no condition that would never count: none beside dice, "against spells" for a save alone', () => {
    const offered = (d: Partial<EffectDraft>) => whenOptions(draft(d)).map(([, label]) => label);
    expect(offered({})).toEqual(['While in use', 'Without armor', 'Without a shield']);
    expect(offered({ stat: 'save.all', dice: '1', die: 'd4' })).toEqual(['While in use']);
    expect(offered({ what: 'roll' })).toEqual(['While in use', 'Without armor', 'Without a shield', 'Against spells', 'Against poison', 'Against being frightened', 'Against being charmed', 'In dim light', 'In direct sunlight']);
    expect(offered({ what: 'roll', roll: ROLL_TARGETS.find(([, l]) => l === 'Attack rolls')![0] })).toEqual(['While in use', 'Without armor', 'Without a shield', 'In dim light', 'In direct sunlight']);
    expect(offered({ what: 'sense' })).toEqual([]);
  });
});

it('a list of effects: one changed or taken out, a new one under the item\'s name, which a renamed item takes along', () => {
  const [a, b]: Modifier[] = [{ kind: 'bonus', target: 'ac', amount: 1 }, { kind: 'bonus', target: 'save.all', amount: 1 }];
  const two = [effect(a, b), effect(a)];
  expect(withModifier(two, { effect: 0, modifier: 1 }, null)).toEqual([effect(a), effect(a)]);
  expect(withModifier(two, { effect: 1, modifier: 0 }, null)).toEqual([effect(a, b)]);
  expect(withModifier(two, { effect: 1, modifier: 0 }, b)).toEqual([effect(a, b), effect(b)]);
  const other = { ...effect(a), name: 'Luck', source: { kind: 'item' as const, name: 'Luck' } };
  expect(withItemName([effect(a), newEffect(b), other], 'Ring', 'Band').map((e) => [e.name, e.source.name])).toEqual([['Band', 'Band'], ['Band', 'Band'], ['Luck', 'Luck']]);
});

describe('effectRing', () => {
  it('says whether an effect helps or harms its holder', () => {
    expect(effectRing({ kind: 'bonus', target: 'ac', amount: 1 })).toBe('helps');
    expect(effectRing({ kind: 'bonus', target: 'ac', amount: -2 })).toBe('harms');
    expect(effectRing({ kind: 'resist', damage: ['fire'], level: 'vulnerability' })).toBe('harms');
    expect(effectRing({ kind: 'roll', on: { kind: 'attack' }, mode: 'dis' } as never)).toBe('harms');
    expect(effectRing(null)).toBe('plain');
    expect(effectRing(null, { trigger: { on: 'natural1', action: { damage: { count: 1, sides: 4 }, type: 'fire' } } })).toBe('harms');
    expect(effectRing(null, { trigger: { on: 'natural1', action: { prompt: 'Shout.' } } })).toBe('plain');
  });

  const rings = (over: Partial<Effect>) => effectLines([{ ...effect(), ...over }]).map((r) => r.ring);

  it('reads a roll of an attack against the holder the other way round', () => {
    expect(rings({ modifiers: [{ kind: 'roll', on: { kind: 'attackAgainst' }, mode: 'dis' }, { kind: 'roll', on: { kind: 'attackAgainst' }, mode: 'adv' }, { kind: 'roll', on: { kind: 'attackAgainst' }, mode: 'noAdv' }] }))
      .toEqual(['helps', 'harms', 'helps']);
  });

  it('counts as harm what takes advantage or reactions from the holder, and a set value only helps where it is only ever higher', () => {
    expect(rings({ modifiers: [
      { kind: 'roll', on: { kind: 'save' }, mode: 'noAdv' }, { kind: 'noReactions' },
      { kind: 'set', target: 'speed.walk', value: 0 }, { kind: 'set', target: 'score.str', value: 19, ifHigher: true },
    ] })).toEqual(['harms', 'harms', 'plain', 'helps']);
  });

  it('is red for a turn hook or a natural 1 with a save that hurts the holder', () => {
    expect(rings({ hooks: [{ at: 'turnStart', of: 'target', action: { damage: { count: 1, sides: 6 }, type: 'necrotic' } }] })).toEqual(['harms']);
    expect(rings({ trigger: { on: 'natural1', action: { modifiers: [{ kind: 'condition', condition: 'prone' }] }, save: { ability: 'dex', dc: 10 } } })).toEqual(['harms']);
    expect(rings({ hooks: [{ at: 'turnStart', of: 'target', action: { heal: { count: 1, sides: 6 } } }] })).toEqual(['helps']);
  });

  it('takes the effect\'s own tone first', () => {
    expect(rings({ tone: 'harmful', modifiers: [{ kind: 'bonus', target: 'ac', amount: 1 }] })).toEqual(['harms']);
    expect(rings({ tone: 'beneficial', trigger: { on: 'natural1', action: { damage: { count: 1, sides: 4 }, type: 'fire' } } })).toEqual(['helps']);
    expect(rings({ tone: 'neutral', modifiers: [{ kind: 'resist', damage: ['fire'], level: 'resistance' }] })).toEqual(['plain']);
  });
});
