// Added for Mistwarden on 2027-01-01.
/**
 * What a class is, in one sentence. The SRD's class texts begin with their hit dice and have no such line, so its twelve
 * classes get one of Mistwarden's own; a class with a description that is none of those lists keeps it.
 */

const INTROS: Readonly<Record<string, string>> = {
  barbarian: 'A fierce warrior who fights in a rage, hits hard and takes more blows than anyone else.',
  bard: 'A performer whose music and words work magic, and who has a skill for every situation.',
  cleric: 'A servant of a god who heals allies, wards them and calls down divine power.',
  druid: 'A keeper of nature who casts its magic and takes the shape of animals.',
  fighter: 'A master of weapons and armor who attacks often and is hard to bring down.',
  monk: 'A martial artist who strikes with bare hands and turns inner energy into speed and defense.',
  paladin: 'A warrior bound by a sacred oath who fights in heavy armor, heals by touch and smites foes.',
  ranger: 'A hunter and scout who tracks foes through the wild and fights with bow, blade and nature magic.',
  rogue: 'A quick and careful fighter who wins by skill, cunning and the right moment.',
  sorcerer: 'A caster born with magic who bends a few well-known spells to the moment.',
  warlock: 'A caster who draws power from a pact with an otherworldly being.',
  wizard: 'A scholar of magic who learns spells from a spellbook and prepares them anew each day.',
};

/** The library's description of a class, or the sentence above where that is missing or only the list of its numbers. */
export function classIntro(name: string, description: string | null | undefined): string | undefined {
  const text = description?.trim();
  return text && !/^\*\*Hit Dice\b/i.test(text) ? text : INTROS[name.trim().toLowerCase()] ?? (text || undefined);
}
