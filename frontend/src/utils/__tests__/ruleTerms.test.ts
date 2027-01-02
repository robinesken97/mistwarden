// Added for Mistwarden on 2026-12-25.
// The rule terms of SRD 5.1 texts (CC BY 4.0, GAME_CONTENT_NOTICES.md): `[kind:key|words]` marks what gets a symbol.

import { describe, expect, it } from 'vitest';
import { cutRuleTerms, type RuleFigures } from '../ruleTerms';

const marked = (text: string) => cutRuleTerms(text)
  .map(({ text: words, term }) => (term ? `[${term.kind}${term.key ? `:${term.key}` : ''}|${words}]` : words)).join('');
const plain = (marks: string) => marks.replace(/\[[a-zA-Z]+(?::[a-z]+)?\|([^\]]*)\]/g, '$1');

/** The marked text; what goes in is the same without its marks. */
const TEXTS: ReadonlyArray<readonly [string, string]> = [
  ['Fireball', 'Each creature in a [distance|20-foot-radius sphere] centered on that point must make a [ability:dexterity|Dexterity saving throw]. A target takes [dice|8d6] [damage:fire|fire damage] on a failed save, or half as much damage on a successful one. The fire spreads around corners.'],
  ['Shield', 'An invisible barrier of magical force appears and protects you. Until the start of your next turn, you have a +5 bonus to [armorClass|AC], including against the triggering attack, and you take no damage from magic missile.'],
  ['Fire Shield', 'The warm shield grants you resistance to [damage:cold|cold damage], and the chill shield grants you resistance to [damage:fire|fire damage]. In addition, whenever a creature within [distance|5 feet] of you hits you with a melee attack, the shield erupts with flame. The attacker takes [dice|2d8] [damage:fire|fire damage] from a warm shield, or [dice|2d8] [damage:cold|cold damage] from a cold shield.'],
  ['Entangle', 'Grasping weeds and vines sprout from the ground in a [distance|20-foot square] starting from a point within range. A creature in the area when you cast the spell must succeed on a [ability:strength|Strength saving throw] or be [condition:restrained|restrained] by the entangling plants until the spell ends. A creature [condition:restrained|restrained] by the plants can use its action to make a [ability:strength|Strength check] against your spell save DC.'],
  ['Hold Person', 'The target must succeed on a [ability:wisdom|Wisdom saving throw] or be [condition:paralyzed|paralyzed] for the duration. When you cast this spell using a [spellSlot|spell slot] of 3rd level or higher, the humanoids must be within [distance|30 feet] of each other when you target them.'],
  ['Second Wind', 'On your turn, you can use a [action:bonus|bonus action] to regain [hitPoints:heal|hit points] equal to [dice|1d10] + your fighter level. Once you use this feature, you must finish a [rest:short|short or long rest] before you can use it again.'],
  ['Sneak Attack', "Once per turn, you can deal an extra [dice|1d6] damage to one creature you hit with an attack if you have [advantage:advantage|advantage] on the attack roll. You don't need [advantage:advantage|advantage] on the attack roll if another enemy of the target is within [distance|5 feet] of it, that enemy isn't [condition:incapacitated|incapacitated], and you don't have [advantage:disadvantage|disadvantage] on the attack roll."],
  ["a Wolf's bite", 'Melee Weapon Attack: +4 to hit, reach [distance|5 ft.], one target. Hit: 7 ([dice|2d4 + 2]) [damage:piercing|piercing damage]. If the target is a creature, it must succeed on a DC 11 [ability:strength|Strength saving throw] or be knocked [condition:prone|prone].'],
  ['a sentence without terms', 'You light a torch, raise a shield, fire a bolt at the cold wall and stay in force, a stunning sight in thunder and lightning, prone to poison.'],
];

describe('cutRuleTerms', () => {
  it.each(TEXTS)('%s', (_, marks) => {
    expect(marked(plain(marks))).toBe(marks);
  });

  it.each([
    // Damage: every type of a list, a list only with its "and" or "or", never a type alone.
    '[damage:cold|cold], [damage:fire|fire], or [damage:lightning|lightning damage]',
    'resistance to [damage:cold|cold] and [damage:fire|fire damage]',
    '[damage:bludgeoning|bludgeoning], [damage:piercing|piercing], and [damage:slashing|slashing damage] from nonmagical attacks',
    'If you are cold, [damage:fire|fire damage] warms you.',
    'Choose acid, cold, fire, lightning, or thunder.',
    '[damage:poison|Poison damage] is no condition, a [condition:poisoned|poisoned] creature has one.',
    // Dice.
    '[dice|1d10 + 3] and [dice|1d6-1], but roll a [die|d20]',
    'two [die|d6s], a [die|d100], no d7, no id20 and no d20-like stone',
    '[dice|1d4 + 1] [damage:force|force damage]',
    '[dice|1d8] + [dice|1d6]',
    'Roll [dice|1d4]\n- 1 nothing',
    '[dice|+1d4] to attacks',
    // Distances.
    '[distance|60 feet], [distance|30 ft.], a [distance|10-foot radius], [distance|80/320 ft.], [distance|5,000 feet], within 1 mile, 1 cubic foot',
    'a [distance|60-foot-long], [distance|5-foot-wide line]',
    // Abilities and saves: one symbol for one phrase.
    '[ability:strength|Strength] (Athletics) or [ability:dexterity|Dexterity (Acrobatics) check]',
    'your [ability:constitution|Constitution modifier], a [ability:charisma|Charisma score] of 13, [ability:wisdom|wisdom checks]',
    '[save|saving throws] against magic, a [save|saving throw]',
    'a show of strength',
    '+1 to [ability:wisdom|WIS save], [ability:constitution|CON checks], your CON',
    // Actions.
    'As an [action:action|action], you can use your [action:action|action] or a [action:bonus|bonus action], and [action:reaction|reactions]. No action is needed.',
    'take the [action:dash|Dash], [action:disengage|Disengage], or [action:hide|Hide action], or the [action:attack|Attack action]',
    'You hide, search and help.',
    // Conditions.
    '[condition:blinded|Blinded], the [condition:prone|prone] condition, a level of [condition:exhaustion|exhaustion]',
    'You are [condition:invisible|invisible]. An invisible servant opens the door.',
    // Part of a longer word, or a word of another meaning.
    'an accident-prone guard, an action-packed day, a reaction-time test, a Strength-based check, a [condition:prone|prone] guard',
    'a chemical reaction, an extra [action:reaction|reaction], your [action:reaction|reaction]',
    'You have [advantage:advantage|advantage] on it, [advantage:disadvantage|disadvantage] otherwise. Take advantage of your advantage, the advantage of height.',
    'a high concentration of salt, the concentration of salt, your [concentration|concentration]',
    'a poisoned dagger, the poisoned well, the [condition:poisoned|poisoned] condition, a [condition:poisoned|poisoned] target, [condition:poisoned|poisoned] for 1 hour',
    // The rest.
    '[armorClass|Armor Class (AC)], [armorClass|AC] 15, two [spellSlot|spell slots], [concentration|concentration] on a spell',
    'a [rest:long|long rest] and a [rest:short|short rest]',
    'It has 10 [hitPoints:plain|hit points]. It regains [hitPoints:heal|hit points] at dawn. Its [hitPoints:plain|hit point] maximum stays.',
  ])('%s', (marks) => {
    expect(marked(plain(marks))).toBe(marks);
  });

  it('gives back the text it was given, whatever stands in it', () => {
    for (const text of ['', ' \n\n ', 'fire damage', '8d6', 'a  b\u00a0fire\ndamage\ufffc']) {
      expect(cutRuleTerms(text).map((part) => part.text).join('')).toBe(text);
    }
  });
});

describe('figures', () => {
  const plus = (label: string, amount: number) => [{ label, amount }];
  const said = (text: string, figures: RuleFigures) => cutRuleTerms(text, figures).filter((p) => p.figure).map((p) => [p.text, typeof p.figure === 'string' ? p.figure : p.figure!.map((t) => `${t.label} ${t.amount}`).join()]);

  it('puts the DC behind the spell\'s own save only', () => {
    const save = () => ({ save: { ability: 'con', text: 'DC 19' } });
    expect(said('You have advantage on all saving throws. The fiend must succeed on a Constitution saving throw. It makes a Constitution saving throw.', save())).toEqual([['Constitution saving throw', 'DC 19']]);
    expect(said('A Wisdom saving throw, then a Constitution saving throw.', save())).toEqual([['Constitution saving throw', 'DC 19']]);
    expect(said('It must succeed on a saving throw of Constitution.', save())).toEqual([['saving throw', 'DC 19']]);
  });

  it('puts a damage bonus behind the dice, never behind a resistance', () => {
    expect(said('You have resistance to fire damage. It takes 2d8 fire damage.', { damage: { fire: plus('Empowered Evocation', 4) } })).toEqual([['fire damage', 'Empowered Evocation 4']]);
  });

  it('says a modifier once, and nothing where there is none', () => {
    const text = 'Add your spellcasting ability modifier. Your spellcasting modifier counts.';
    expect(said(text, { modifier: plus('Wisdom', 3) })).toEqual([['your spellcasting ability modifier', 'Wisdom 3']]);
    expect(said(text, { modifier: [] })).toEqual([]);
  });
});
