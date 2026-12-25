// Added for Mistwarden on 2026-12-25.
/**
 * What going on with a spell takes on a later turn, by name, as each spell's text says (SRD 5.1, Spells): "As a bonus
 * action on your turn, you can move the weapon up to 20 feet and repeat the attack" (Spiritual Weapon). Not the casting
 * time: Flame Blade is evoked with a bonus action and strikes with an action, Heat Metal the other way round.
 * Left out: a spell that offers both (Mislead, Project Image), dismissing one, and what its target may do against it.
 */
export const RUNNING_SPELLS: Readonly<Record<string, 'action' | 'bonus'>> = {
  ...Object.fromEntries([
    'alter self', 'animal shapes', 'arcane eye', 'call lightning', 'clairvoyance', 'control water', 'detect magic', 'detect thoughts',
    'dispel evil and good', 'dominate beast', 'dominate monster', 'dominate person', 'eyebite', 'flame blade', 'levitate', 'mage hand',
    'major image', 'moonbeam', 'produce flame', 'shapechange', 'silent image', 'sunbeam', 'telekinesis', 'vampiric touch',
  ].map((name) => [name, 'action' as const])),
  ...Object.fromEntries([
    'animate objects', 'arcane hand', 'arcane sword', 'compulsion', 'dancing lights', 'expeditious retreat', 'flaming sphere',
    'gust of wind', 'heat metal', "hunter's mark", 'spiritual weapon', 'unseen servant',
  ].map((name) => [name, 'bonus' as const])),
};
