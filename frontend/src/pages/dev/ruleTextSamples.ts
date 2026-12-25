// Added for Mistwarden on 2026-12-25.
// Texts for the rule terms' symbols (ui/RuleText) on the dev pages, by name: SRD 5.1 (CC BY 4.0, GAME_CONTENT_NOTICES.md), shortened.
// Together they show every kind of term.

export const RULE_TEXTS: Readonly<Record<string, string>> = {
  Fireball: 'Each creature in a 20-foot-radius sphere centered on that point must make a Dexterity saving throw. A target takes 8d6 fire damage on a failed save, or half as much damage on a successful one.\n\nThe fire spreads around corners. It ignites flammable objects in the area that aren\'t being worn or carried.\n\n**At Higher Levels.** When you cast this spell using a spell slot of 4th level or higher, the damage increases by 1d6 for each slot level above 3rd.',
  Shield: 'An invisible barrier of magical force appears and protects you. Until the start of your next turn, you have a +5 bonus to AC, including against the triggering attack, and you take no damage from *magic missile*.',
  'Hold Person': 'The target must succeed on a Wisdom saving throw or be paralyzed for the duration. At the end of each of its turns, the target can make another Wisdom saving throw. On a success, the spell ends on the target.',
  'Second Wind': 'On your turn, you can use a bonus action to regain hit points equal to 1d10 + your fighter level. Once you use this feature, you must finish a short or long rest before you can use it again.',
  'Cunning Action': 'You can take a bonus action on each of your turns in combat. This action can be used only to take the Dash, Disengage, or Hide action.',
  'Damage and conditions': '- resistance to acid, cold, fire, lightning, and thunder damage\n- 1d8 radiant damage, 2d4 force damage, 3d6 necrotic damage, 1d12 psychic damage, 1d4 poison damage\n- bludgeoning, piercing, and slashing damage from nonmagical attacks\n- blinded, charmed, deafened, frightened, grappled, incapacitated, paralyzed, petrified, poisoned, prone, restrained, stunned or unconscious, one level of exhaustion, or the invisible condition',
  'Abilities and turns': '- a Strength (Athletics) or Dexterity (Acrobatics) check, your Constitution modifier, an Intelligence check, a Charisma score of 13\n- an action, your reaction, the Dodge action, the Help action, the Ready action, the Search action, the Attack action\n- a short rest, a long rest, a spell slot, concentration, Armor Class, 10 hit points, a saving throw',
  'No terms': 'You light a torch, raise a shield, fire a bolt at the cold wall and stay in force: a stunning sight.',
};
