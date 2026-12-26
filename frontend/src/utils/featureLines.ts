// Added for Mistwarden on 2026-12-25.
/**
 * One short line per class feature, species trait, background feature and feat of SRD 5.1: when, what and how much, for places where
 * the whole text is too long (the printed sheet). In our own words. A number that grows with the level is read from the rules engine
 * (rules/effects/srdFeatures.ts), never written here a second time; where the engine has none, the line goes without.
 *
 * Keys are the engine's (`kind:owner:name`, lower case, `*` for a feature several owners share). A library entry's own short
 * line goes before the list. A feature with neither gets the first sentence of its own text that fits (lineFromText).
 */

import { formulaValue } from './rules/effects/formula';
import type { Formula, Modifier } from './rules/effects/model';
import { baseFeatureName, mappingKeyParts, SRD_FEATURES, type FeatureKind, type FeatureMapping, type FeatureOrigin } from './rules/effects/srdFeatures';

/** The longest line of the list, and the longest sentence taken from a feature's own text. */
export const FEATURE_LINE_MAX = 80;
export const TEXT_LINE_MAX = 110;

export interface FeatureLineOf {
  /** Where the sheet has it from; without one the name alone has to tell. */
  origin?: Pick<FeatureOrigin, 'kind' | 'owner'>;
  /** The level in the feature's class, for a species trait the character's. */
  level: number;
  /** The short line its library entry brings (shortOf(row.shorts, name)), taken before the list: a book's version of a class may differ. */
  short?: string | null;
  /** The feature's own text, read where the list has no line for it. */
  text?: string | null;
}

/** `n`: an engine number at the level. `name`: as the sheet has it, with what stands in brackets. */
interface At { n: (formula: Formula | undefined) => number; level: number; name: string }
type Line = string | ((at: At) => string);

/** A growing number the engine does not have yet at this level: the feature is held too early, and no line would be true. */
class NoNumber extends Error {}

const engine = (key: string): FeatureMapping => SRD_FEATURES[key] ?? {};
/** The first modifier of a kind in a feature's effects. */
const modifier = <K extends Modifier['kind']>(key: string, kind: K) =>
  engine(key).effects?.flatMap((e) => e.modifiers).find((m): m is Extract<Modifier, { kind: K }> => m.kind === kind);

const COUNT = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'];
const word = (n: number) => COUNT[n] ?? String(n);
const times = (n: number) => (n === 1 ? 'once' : n === 2 ? 'twice' : `${word(n)} times`);
const CR: Record<number, string> = { 0.125: '1/8', 0.25: '1/4', 0.5: '1/2' };

const chosen = (what: string) => `${what}, which gives you features as you gain levels.`;
const casts = (list: string, ability: string) => `Cast ${list} spells with ${ability}, with slots that return on a long rest.`;
const atWill = (spell: string) => `Cast ${spell} at will, without a slot.`;
const oncePact = (spell: string) => `Cast ${spell} with a pact slot, once per long rest.`;
const attacks = (owner: string): Line => ({ n }) => `Attack ${times(n(modifier(`class:${owner}:extra attack`, 'attackCount')?.count))} when you take the Attack action on your turn.`;
const aura = (key: string, does: string): Line => ({ n }) => `You and allies within ${n(modifier(key, 'aura')?.feet)} ft ${does} while you are conscious.`;
const recovers = (key: string): Line => ({ n }) => {
  const hook = modifier(key, 'rest')?.hook;
  const levels = n(hook?.do === 'slots' && hook.budget !== 'all' ? hook.budget : undefined);
  return `Once a day on a short rest, regain spell slots worth ${levels} level${levels === 1 ? '' : 's'}.`;
};

const EVASION = 'On a DEX save for half damage, take none on a success and half on a failure.';
const UNCANNY_DODGE = 'As a reaction, halve the damage of a hit by an attacker you can see.';
const LANDS_STRIDE = 'Nonmagical difficult terrain and plants do not slow you.';
const EXPERTISE = 'Double your proficiency bonus on checks with the proficiencies you chose.';
const SORCERY_POINTS: Line = ({ n }) => `You have ${n(engine('class:sorcerer:sorcery points').pool?.max)} sorcery points per long rest, for spell slots and Metamagic.`;
const TURN_UNDEAD = 'As an action, undead within 30 ft make a WIS save or flee for 1 minute.';
const TURN_UNHOLY = 'As an action, fiends and undead within 30 ft make a WIS save or flee.';
const SACRED_WEAPON = 'As an action, add your CHA to attack rolls with one weapon for 1 minute.';
const PRESERVE_LIFE: Line = ({ n }) => {
  const heal = modifier('subclass:life domain:channel divinity: preserve life', 'heal');
  return `As an action, share ${n(heal?.points === 'pool' ? undefined : heal?.points)} healing within 30 ft, to at most half of each maximum.`;
};
const SIGNATURE = 'Cast each of two 3rd-level spells once per short or long rest without a slot.';
const RELENTLESS_RAGE = 'At 0 hit points in a rage, make a CON save from DC 10 to stay at 1.';

const LINES: Readonly<Record<string, Line>> = {
  // ── Every class ──
  'class:*:ability score improvement': 'Raise one ability score by 2 or two by 1, to a maximum of 20.',
  'class:*:fighting style': 'Choose a style of fighting that gives you a lasting benefit.',
  'class:*:archery': 'You have +2 to attack rolls with ranged weapons.',
  'class:*:defense': 'You have +1 to AC while you wear armor.',
  'class:*:dueling': 'You have +2 to damage with a melee weapon in one hand and no other weapon.',
  'class:*:great weapon fighting': 'Reroll each 1 or 2 on the damage dice of a melee weapon held in two hands.',
  'class:*:protection': 'As a reaction with a shield, give an attack on an ally beside you disadvantage.',
  'class:*:two-weapon fighting': 'Add your ability modifier to the damage of your off-hand attack.',

  // ── Barbarian ──
  'class:barbarian:rage': ({ n }) => `As a bonus action, +${n(engine('class:barbarian:rage').rider?.bonus)} STR damage and resist bludgeoning, piercing, slashing.`,
  'class:barbarian:unarmored defense': 'Without armor your AC is 10 + DEX + CON, and a shield still adds.',
  'class:barbarian:reckless attack': 'Your STR melee attacks have advantage this turn, attacks on you until your next.',
  'class:barbarian:danger sense': 'You have advantage on DEX saves against effects you can see.',
  'class:barbarian:primal path': chosen('Choose the path your rage follows'),
  'class:barbarian:extra attack': attacks('barbarian'),
  'class:barbarian:fast movement': 'Your speed is 10 ft higher while you wear no heavy armor.',
  'class:barbarian:feral instinct': 'You have advantage on initiative rolls.',
  'class:barbarian:brutal critical': ({ n }) => {
    const dice = n(modifier('class:barbarian:brutal critical', 'critDice')?.count);
    return `Roll ${word(dice)} more weapon ${dice === 1 ? 'die' : 'dice'} on a critical hit with a melee attack.`;
  },
  'class:barbarian:relentless rage': RELENTLESS_RAGE,
  'class:barbarian:relentless': RELENTLESS_RAGE,
  'class:barbarian:persistent rage': 'Your rage ends early only if you fall unconscious or end it yourself.',
  'class:barbarian:indomitable might': 'Your total on a STR check is never lower than your Strength score.',
  'class:barbarian:primal champion': 'Your Strength and Constitution rise by 4, to a maximum of 24.',

  // ── Bard ──
  'class:bard:spellcasting': casts('bard', 'Charisma'),
  'class:bard:bardic inspiration': ({ n }) => `As a bonus action, give a creature in 60 ft a d${n(engine('class:bard:bardic inspiration').grant?.die)} for a check, attack or save.`,
  'class:bard:jack of all trades': 'Add half your proficiency bonus to ability checks that do not include it.',
  'class:bard:song of rest': ({ n }) => {
    const hook = modifier('class:bard:song of rest', 'rest')?.hook;
    return `You and allies who spend Hit Dice in a short rest regain 1d${n(hook?.do === 'heal' ? hook.die.sides : undefined)} more hit points.`;
  },
  'class:bard:bard college': chosen('Choose the college you belong to'),
  'class:bard:expertise': EXPERTISE,
  'class:bard:font of inspiration': 'Your uses of Bardic Inspiration return on a short rest too.',
  'class:bard:countercharm': 'As an action, you and allies in 30 ft have advantage on charm and fear saves.',
  'class:bard:magical secrets': 'Learn two spells of any class, which count as Bard spells for you.',
  'class:bard:superior inspiration': 'If you roll initiative with no Bardic Inspiration left, regain one use.',

  // ── Cleric ──
  'class:cleric:spellcasting': casts('cleric', 'Wisdom'),
  'class:cleric:divine domain': 'Choose a domain of your deity, which gives you spells and features.',
  'class:cleric:channel divinity': ({ n }) => `Create one of your divine effects, ${times(n(engine('class:*:channel divinity').uses?.max))} per short or long rest.`,
  'class:cleric:turn undead': TURN_UNDEAD,
  'class:cleric:channel divinity: turn undead': TURN_UNDEAD,
  'class:cleric:destroy undead': ({ name }) => {
    const cr = /\(CR ([\d/]+)\)/i.exec(name)?.[1];
    return cr ? `Undead of CR ${cr} or lower that fail against Turn Undead are destroyed.` : 'Weak undead that fail their save against your Turn Undead are destroyed.';
  },
  'class:cleric:divine intervention': ({ level }) => (level >= 20 ? 'As an action, call on your deity, whose help always comes.' : `As an action, roll d100, and your deity helps you on ${level} or lower.`),
  'class:cleric:divine intervention improvement': 'Your Divine Intervention succeeds without a roll.',

  // ── Druid ──
  'class:druid:druidic': 'You know the secret language of Druids and can leave hidden messages in it.',
  'class:druid:spellcasting': casts('druid', 'Wisdom'),
  'class:druid:wild shape': ({ level }) => {
    const { maxCr = [], noSpeed = [], hoursDivisor = 1 } = engine('class:druid:wild shape').transform ?? {};
    const cr = [...maxCr].reverse().find((step) => step.level <= level)?.cr;
    if (cr === undefined) throw new NoNumber();
    const barred = noSpeed.filter((s) => level < s.below).map((s) => s.speed);
    const hours = Math.floor(level / hoursDivisor);
    return `As an action, be a beast of CR ${CR[cr] ?? cr} or less${barred.length ? ` that cannot ${barred.join(' or ')}` : ''} for ${hours} hour${hours === 1 ? '' : 's'}.`;
  },
  'class:druid:wild shape improvement': 'Your Wild Shape can take the form of stronger beasts.',
  'class:druid:druid circle': chosen('Choose the circle you belong to'),
  'class:druid:timeless body': 'Your body ages only 1 year for every 10 that pass.',
  'class:druid:beast spells': 'Cast Druid spells in Wild Shape, except those that need materials.',
  'class:druid:archdruid': 'Use Wild Shape without limit, and cast Druid spells with fewer components.',

  // ── Fighter ──
  'class:fighter:second wind': ({ n }) => `As a bonus action, regain 1d10 + ${n(modifier('class:fighter:second wind', 'heal')?.amount)} hit points, once per short or long rest.`,
  'class:fighter:action surge': 'Take one more action on your turn, a use that returns on a short or long rest.',
  'class:fighter:martial archetype': chosen('Choose the archetype you follow'),
  'class:fighter:extra attack': attacks('fighter'),
  'class:fighter:indomitable': ({ n }) => `Reroll a save you fail and use the new roll, ${times(n(engine('class:fighter:indomitable').uses?.max))} per long rest.`,

  // ── Monk ──
  'class:monk:unarmored defense': 'Without armor or shield your AC is 10 + DEX + WIS.',
  'class:monk:martial arts': ({ n }) => `Strike unarmed for 1d${n(modifier('class:monk:martial arts', 'attack')?.attack.die?.sides)} with DEX or STR, and once more as a bonus action.`,
  'class:monk:ki': ({ n }) => `You have ${n(engine('class:monk:ki').pool?.max)} ki points per short or long rest to spend on ki features.`,
  'class:monk:flurry of blows': 'After the Attack action, spend 1 ki to strike unarmed twice as a bonus action.',
  'class:monk:patient defense': 'Spend 1 ki to take the Dodge action as a bonus action.',
  'class:monk:step of the wind': 'Spend 1 ki to Dash or Disengage as a bonus action and to jump twice as far.',
  'class:monk:unarmored movement': ({ n }) => {
    const bonus = modifier('class:monk:unarmored movement', 'bonus');
    return `Your speed is ${n(bonus?.amount)} ft higher while you have no armor or shield.`;
  },
  'class:monk:unarmored movement improvement': 'On your turn, move up walls and across liquids without falling.',
  'class:monk:monastic tradition': chosen('Choose the tradition you follow'),
  'class:monk:deflect missiles': ({ n }) => {
    const reaction = modifier('class:monk:deflect missiles', 'reaction')?.reaction;
    return `As a reaction to a ranged weapon hit, take 1d10 + DEX + ${n(reaction && 'amount' in reaction ? reaction.amount : undefined)} less damage.`;
  },
  'class:monk:slow fall': ({ n }) => `As a reaction when you fall, take ${n(engine('class:monk:slow fall').note?.amount)} less damage.`,
  'class:monk:extra attack': attacks('monk'),
  'class:monk:stunning strike': 'On a melee weapon hit, spend 1 ki to stun the target on a failed CON save.',
  'class:monk:ki-empowered strikes': 'Your unarmed strikes count as magical against resistance and immunity.',
  'class:monk:evasion': EVASION,
  'class:monk:stillness of mind': 'As an action, end one effect that charms or frightens you.',
  'class:monk:purity of body': 'You are immune to disease and poison.',
  'class:monk:tongue of the sun and moon': 'You understand every spoken language, and others understand you.',
  'class:monk:diamond soul': 'You are proficient in all saves, and 1 ki rerolls a save you fail.',
  'class:monk:timeless body': 'Old age does not weaken you, and you need no food or water.',
  'class:monk:empty body': 'As an action, spend 4 ki to be invisible and resist most damage for 1 minute.',
  'class:monk:perfect self': 'If you roll initiative with no ki points left, regain 4.',

  // ── Paladin ──
  'class:paladin:divine sense': 'As an action, sense celestials, fiends and undead within 60 ft.',
  'class:paladin:lay on hands': ({ n }) => `As an action, heal by touch from a pool of ${n(engine('class:paladin:lay on hands').pool?.max)} hit points per long rest.`,
  'class:paladin:spellcasting': casts('paladin', 'Charisma'),
  'class:paladin:divine smite': 'On a melee weapon hit, spend a spell slot for 2d8 radiant damage or more.',
  'class:paladin:divine health': 'You are immune to disease.',
  'class:paladin:sacred oath': chosen('Swear the oath you live by'),
  'class:paladin:channel divinity': 'Create one of your oath\'s divine effects, once per short or long rest.',
  'class:paladin:extra attack': attacks('paladin'),
  'class:paladin:aura of protection': aura('class:paladin:aura of protection', 'add your CHA to saves'),
  'class:paladin:aura of courage': aura('class:paladin:aura of courage', 'cannot be frightened'),
  'class:paladin:improved divine smite': 'Your hits with melee weapons deal 1d8 more radiant damage.',
  'class:paladin:cleansing touch': 'As an action, end one spell on yourself or a willing creature you touch.',
  'class:paladin:aura improvements': 'Your auras reach 30 ft.',

  // ── Ranger ──
  'class:ranger:favored enemy': 'You have advantage on checks to track your chosen foes and recall their lore.',
  'class:ranger:natural explorer': 'In your favored terrain you travel, track and forage better.',
  'class:ranger:favored enemy and natural explorer improvements': 'Choose one more favored enemy and one more favored terrain.',
  'class:ranger:favored enemy improvement': 'Choose one more favored enemy.',
  'class:ranger:natural explorer improvement': 'Choose one more favored terrain.',
  'class:ranger:spellcasting': casts('ranger', 'Wisdom'),
  'class:ranger:ranger archetype': chosen('Choose the archetype you follow'),
  'class:ranger:primeval awareness': 'As an action, spend a slot to sense if fiends, undead and others are near.',
  'class:ranger:extra attack': attacks('ranger'),
  "class:ranger:land's stride": LANDS_STRIDE,
  'class:ranger:hide in plain sight': 'After 1 minute of camouflage, you have +10 to Stealth while you keep still.',
  'class:ranger:vanish': 'Hide as a bonus action, and leave no trail unless you choose to.',
  'class:ranger:feral senses': 'Attack foes you cannot see without disadvantage from not seeing them.',
  'class:ranger:foe slayer': 'Once on your turn, add WIS to an attack or damage roll against a favored enemy.',

  // ── Rogue ──
  'class:rogue:expertise': EXPERTISE,
  'class:rogue:sneak attack': ({ n }) => `Once a turn, +${n(engine('class:rogue:sneak attack').rider?.dice?.count)}d6 on a finesse or ranged hit with advantage or an ally near it.`,
  "class:rogue:thieves' cant": 'Hide messages in talk, and read the secret signs of thieves.',
  'class:rogue:cunning action': 'Dash, Disengage or Hide as a bonus action.',
  'class:rogue:roguish archetype': chosen('Choose the archetype you follow'),
  'class:rogue:uncanny dodge': UNCANNY_DODGE,
  'class:rogue:evasion': EVASION,
  'class:rogue:reliable talent': 'On checks with your proficiency bonus, a d20 of 9 or lower counts as 10.',
  'class:rogue:blindsense': 'While you can hear, you know where hidden creatures within 10 ft are.',
  'class:rogue:slippery mind': 'You are proficient in WIS saves.',
  'class:rogue:elusive': 'No attack has advantage against you unless you are incapacitated.',
  'class:rogue:stroke of luck': 'Turn a miss into a hit or a failed check into a 20, once per short or long rest.',

  // ── Sorcerer ──
  'class:sorcerer:spellcasting': casts('sorcerer', 'Charisma'),
  'class:sorcerer:sorcerous origin': chosen('Choose where your magic comes from'),
  'class:sorcerer:font of magic': SORCERY_POINTS,
  'class:sorcerer:sorcery points': SORCERY_POINTS,
  'class:sorcerer:flexible casting': 'As a bonus action, turn sorcery points into a spell slot or a slot into points.',
  'class:sorcerer:metamagic': ({ n }) => `Change your spells in ${word(n(engine('class:sorcerer:metamagic').choice?.count))} ways that cost sorcery points.`,
  'class:sorcerer:sorcerous restoration': 'Regain 4 sorcery points on a short rest.',
  'class:sorcerer:careful spell': 'Spend 1 sorcery point to let chosen creatures succeed on saves against a spell.',
  'class:sorcerer:distant spell': 'Spend 1 sorcery point to double a spell\'s range, or to make touch 30 ft.',
  'class:sorcerer:empowered spell': 'Spend 1 sorcery point to reroll some of a spell\'s damage dice.',
  'class:sorcerer:extended spell': 'Spend 1 sorcery point to double a spell\'s duration, up to 24 hours.',
  'class:sorcerer:heightened spell': 'Spend 3 sorcery points to give a target disadvantage on its first save.',
  'class:sorcerer:quickened spell': 'Spend 2 sorcery points to cast a spell of 1 action as a bonus action.',
  'class:sorcerer:subtle spell': 'Spend 1 sorcery point to cast a spell without words or gestures.',
  'class:sorcerer:twinned spell': 'Spend sorcery points equal to a spell\'s level to aim it at a second creature.',

  // ── Warlock ──
  'class:warlock:otherworldly patron': chosen('Choose the being you serve'),
  'class:warlock:pact magic': 'Cast Warlock spells with Charisma, with slots that return on any rest.',
  'class:warlock:eldritch invocations': ({ n }) => `You know ${word(n(engine('class:warlock:eldritch invocations').choice?.count))} invocations, each a lasting magical ability.`,
  'class:warlock:pact boon': 'Choose a gift of your patron, a familiar, a weapon or a book of cantrips.',
  'class:warlock:mystic arcanum': 'Cast your arcanum spell without a slot, once per long rest.',
  'class:warlock:eldritch master': 'Spend 1 minute to regain all your pact slots, once per long rest.',
  'class:warlock:pact of the chain': 'You can cast Find Familiar as a ritual, with special forms to choose from.',
  'class:warlock:pact of the blade': 'As an action, create a magical melee weapon you are proficient with.',
  'class:warlock:pact of the tome': 'Your book holds three cantrips of any class, which you can cast at will.',
  'class:warlock:agonizing blast': 'Add your CHA to the damage of Eldritch Blast.',
  'class:warlock:armor of shadows': atWill('Mage Armor on yourself'),
  'class:warlock:ascendant step': atWill('Levitate on yourself'),
  'class:warlock:beast speech': atWill('Speak with Animals'),
  'class:warlock:beguiling influence': 'You are proficient in Deception and Persuasion.',
  'class:warlock:bewitching whispers': oncePact('Compulsion'),
  'class:warlock:book of ancient secrets': 'Your book holds rituals of any class, which you can cast from it.',
  'class:warlock:chains of carceri': 'Cast Hold Monster on celestials, fiends and elementals without a slot.',
  "class:warlock:devil's sight": 'You see normally in darkness, magical or not, within 120 ft.',
  'class:warlock:dreadful word': oncePact('Confusion'),
  'class:warlock:eldritch sight': atWill('Detect Magic'),
  'class:warlock:eldritch spear': 'Your Eldritch Blast has a range of 300 ft.',
  'class:warlock:eyes of the rune keeper': 'You can read all writing.',
  'class:warlock:fiendish vigor': atWill('False Life on yourself'),
  'class:warlock:gaze of two minds': 'As an action, touch a willing humanoid to perceive through its senses.',
  'class:warlock:lifedrinker': 'Your pact weapon deals extra necrotic damage equal to your CHA.',
  'class:warlock:mask of many faces': atWill('Disguise Self'),
  'class:warlock:master of myriad forms': atWill('Alter Self'),
  'class:warlock:minions of chaos': oncePact('Conjure Elemental'),
  'class:warlock:mire the mind': oncePact('Slow'),
  'class:warlock:misty visions': atWill('Silent Image'),
  'class:warlock:one with shadows': 'As an action in dim light or darkness, be invisible until you move or act.',
  'class:warlock:otherworldly leap': atWill('Jump on yourself'),
  'class:warlock:repelling blast': 'Push a creature you hit with Eldritch Blast up to 10 ft away.',
  'class:warlock:sculptor of flesh': oncePact('Polymorph'),
  'class:warlock:sign of ill omen': oncePact('Bestow Curse'),
  'class:warlock:thief of five fates': oncePact('Bane'),
  'class:warlock:thirsting blade': 'Attack twice with your pact weapon when you take the Attack action.',
  'class:warlock:visions of distant realms': atWill('Arcane Eye'),
  'class:warlock:voice of the chain master': 'Speak with your familiar by thought, and use its senses and voice.',
  'class:warlock:whispers of the grave': atWill('Speak with Dead'),
  'class:warlock:witch sight': 'You see the true form of disguised creatures within 30 ft.',

  // ── Wizard ──
  'class:wizard:spellcasting': casts('wizard', 'Intelligence'),
  'class:wizard:arcane recovery': recovers('class:wizard:arcane recovery'),
  'class:wizard:arcane tradition': chosen('Choose a school of magic'),
  'class:wizard:spell mastery': 'Cast a chosen 1st-level and a chosen 2nd-level spell without a slot.',
  'class:wizard:signature spell': SIGNATURE,
  'class:wizard:signature spells': SIGNATURE,

  // ── Subclasses ──
  'subclass:path of the berserker:frenzy': 'In a rage, attack as a bonus action each turn, then suffer 1 exhaustion.',
  'subclass:path of the berserker:mindless rage': 'You cannot be charmed or frightened while you rage.',
  'subclass:path of the berserker:intimidating presence': 'As an action, frighten a creature within 30 ft on a failed WIS save.',
  'subclass:path of the berserker:retaliation': 'As a reaction, strike a creature within 5 ft that damages you.',

  'subclass:college of lore:bonus proficiencies': 'You are proficient in three skills of your choice.',
  'subclass:college of lore:cutting words': ({ n }) => `As a reaction, spend Bardic Inspiration to take 1d${n(engine('subclass:college of lore:cutting words').die?.die)} off a creature's roll.`,
  'subclass:college of lore:additional magical secrets': 'Learn two spells of any class on top of the number you know.',
  'subclass:college of lore:peerless skill': ({ n }) => `Spend Bardic Inspiration to add 1d${n(engine('subclass:college of lore:peerless skill').die?.die)} to your ability check.`,

  'subclass:life domain:domain spells': 'Your domain\'s spells are always prepared, on top of those you choose.',
  'subclass:life domain:bonus proficiency': 'You are proficient with heavy armor.',
  'subclass:life domain:disciple of life': 'Your healing spells restore 2 + the spell\'s level more hit points.',
  'subclass:life domain:channel divinity: preserve life': PRESERVE_LIFE,
  'subclass:life domain:preserve life': PRESERVE_LIFE,
  'subclass:life domain:blessed healer': 'When your spell heals another, regain 2 + the spell\'s level hit points.',
  'subclass:life domain:divine strike': ({ n }) => `Once on your turn, a weapon hit deals ${n(engine('subclass:life domain:divine strike').rider?.dice?.count)}d8 more radiant damage.`,
  'subclass:life domain:supreme healing': 'Your healing spells restore the highest number on every die.',

  'subclass:circle of the land:bonus cantrip': 'You know one more Druid cantrip.',
  'subclass:circle of the land:natural recovery': recovers('subclass:circle of the land:natural recovery'),
  'subclass:circle of the land:circle spells': 'Your land\'s spells are always prepared, on top of those you choose.',
  "subclass:circle of the land:land's stride": LANDS_STRIDE,
  "subclass:circle of the land:nature's ward": 'Poison, disease, and charm or fear from elementals and fey cannot affect you.',
  "subclass:circle of the land:nature's sanctuary": 'Beasts and plants that attack you make a WIS save or must spare you.',

  'subclass:champion:improved critical': 'Your weapon attacks are critical hits on a 19 or 20.',
  'subclass:champion:remarkable athlete': 'Add half your proficiency bonus to STR, DEX and CON checks without it.',
  'subclass:champion:additional fighting style': 'Choose a second fighting style.',
  'subclass:champion:superior critical': 'Your weapon attacks are critical hits on an 18, 19 or 20.',
  'subclass:champion:survivor': 'From 1 hit point to half, regain 5 + CON hit points at the start of your turn.',

  'subclass:way of the open hand:open hand technique': 'Flurry of Blows hits can knock prone, push 15 ft or stop reactions.',
  'subclass:way of the open hand:wholeness of body': ({ n }) => `As an action, regain ${n(modifier('subclass:way of the open hand:wholeness of body', 'heal')?.amount)} hit points, once per long rest.`,
  'subclass:way of the open hand:tranquility': 'After a long rest, you are under the effect of a Sanctuary spell.',
  'subclass:way of the open hand:quivering palm': 'Spend 3 ki on an unarmed hit to drop the target later on a failed CON save.',

  'subclass:oath of devotion:tenets of devotion': 'Live by honesty, courage, compassion, honor and duty.',
  'subclass:oath of devotion:oath spells': 'Your oath\'s spells are always prepared, on top of those you choose.',
  'subclass:oath of devotion:channel divinity': 'Use Sacred Weapon or Turn the Unholy, once per short or long rest.',
  'subclass:oath of devotion:channel divinity: sacred weapon': SACRED_WEAPON,
  'subclass:oath of devotion:sacred weapon': SACRED_WEAPON,
  'subclass:oath of devotion:channel divinity: turn the unholy': TURN_UNHOLY,
  'subclass:oath of devotion:turn the unholy': TURN_UNHOLY,
  'subclass:oath of devotion:aura of devotion': aura('subclass:oath of devotion:aura of devotion', 'cannot be charmed'),
  'subclass:oath of devotion:purity of spirit': 'You are always under a Protection from Evil and Good spell.',
  'subclass:oath of devotion:holy nimbus': 'For 1 minute, foes that start their turn within 30 ft take 10 radiant damage.',

  "subclass:hunter:hunter's prey": 'Choose how you hunt strong foes, giants or hordes.',
  'subclass:hunter:colossus slayer': 'Once a turn, +1d8 damage to a creature below its hit point maximum.',
  'subclass:hunter:giant killer': 'As a reaction, strike a Large or larger creature beside you that attacks you.',
  'subclass:hunter:horde breaker': 'Once on your turn, attack a second creature within 5 ft of the first.',
  'subclass:hunter:defensive tactics': 'Choose how you withstand crowds, many attacks or fear.',
  'subclass:hunter:escape the horde': 'Opportunity attacks against you have disadvantage.',
  'subclass:hunter:multiattack defense': 'After a creature hits you, you have +4 AC against it for the rest of the turn.',
  'subclass:hunter:steel will': 'You have advantage on saves against being frightened.',
  'subclass:hunter:multiattack': 'Choose Volley or Whirlwind Attack to strike many creatures at once.',
  'subclass:hunter:volley': 'As an action, shoot at any creatures within 10 ft of a point you can see.',
  'subclass:hunter:whirlwind attack': 'As an action, strike any number of creatures within 5 ft.',
  "subclass:hunter:superior hunter's defense": 'Choose Evasion, Stand Against the Tide or Uncanny Dodge.',
  'subclass:hunter:evasion': EVASION,
  'subclass:hunter:stand against the tide': 'As a reaction to a melee miss, turn the attack on another creature.',
  'subclass:hunter:uncanny dodge': UNCANNY_DODGE,

  'subclass:thief:fast hands': 'Use Cunning Action for Sleight of Hand, thieves\' tools or an object.',
  'subclass:thief:second-story work': 'Climbing costs no extra movement, and your running jumps go farther.',
  'subclass:thief:supreme sneak': 'You have advantage on Stealth if you move at most half your speed.',
  'subclass:thief:use magic device': 'Use magic items whatever class, species or level they require.',
  "subclass:thief:thief's reflexes": 'Take two turns in the first round, the second at your initiative minus 10.',

  'subclass:draconic bloodline:dragon ancestor': 'Choose a dragon, whose damage type your later features use.',
  'subclass:draconic bloodline:draconic resilience': 'Gain 1 more hit point per level, and without armor your AC is 13 + DEX.',
  'subclass:draconic bloodline:elemental affinity': 'Add CHA to one damage roll of a spell of your dragon\'s damage type.',
  'subclass:draconic bloodline:dragon wings': 'As a bonus action, grow wings and fly at your speed.',
  'subclass:draconic bloodline:draconic presence': 'As an action, spend 5 sorcery points to charm or frighten foes within 60 ft.',

  'subclass:fiend:expanded spell list': 'You can learn more Warlock spells, such as Fireball and Wall of Fire.',
  "subclass:fiend:dark one's blessing": ({ n }) => {
    const hook = modifier("subclass:*:dark one's blessing", 'kill')?.hook;
    return `When you drop a foe to 0 hit points, gain CHA + ${n(hook?.amount)} temporary hit points.`;
  },
  "subclass:fiend:dark one's own luck": 'Add a d10 to an ability check or save, once per short or long rest.',
  'subclass:fiend:fiendish resilience': 'After a short or long rest, choose a damage type to resist.',
  'subclass:fiend:hurl through hell': 'On a hit, hurl the target through hell for 10d10 psychic, once per long rest.',

  'subclass:school of evocation:evocation savant': 'Copying evocation spells takes you half the gold and time.',
  'subclass:school of evocation:sculpt spells': 'Protect 1 + the spell\'s level creatures from your evocation spell.',
  'subclass:school of evocation:potent cantrip': 'Creatures that save against your cantrips still take half the damage.',
  'subclass:school of evocation:empowered evocation': 'Add INT to one damage roll of your Wizard evocation spells.',
  'subclass:school of evocation:overchannel': 'Deal the most damage with a spell of 5th level or lower, once without harm.',

  // ── Species ──
  'species:*:darkvision': 'You see in darkness within 60 ft as if it were dim light.',
  'species:*:fey ancestry': 'You have advantage on saves against charm, and magic cannot make you sleep.',
  'species:dragonborn:draconic ancestry': 'Your dragon sets the damage type of your breath and your resistance.',
  'species:dragonborn:breath weapon': ({ n }) => {
    const breath = modifier('species:dragonborn:breath weapon', 'saveAttack');
    return `As an action, breathe for ${n(breath?.damage?.dice?.count)}d6 damage, half on a save, once per rest.`;
  },
  'species:dragonborn:damage resistance': 'You take half damage of your dragon\'s type.',
  'species:dwarf:dwarven resilience': 'You have advantage on saves against poison and take half poison damage.',
  'species:dwarf:dwarven combat training': 'You are proficient with battleaxe, handaxe, light hammer and warhammer.',
  'species:dwarf:tool proficiency': 'You are proficient with one kind of artisan\'s tools.',
  'species:dwarf:stonecunning': 'Add double your proficiency bonus to History checks about stonework.',
  'species:hill dwarf:dwarven toughness': 'Your hit point maximum is 1 higher per level.',
  'species:elf:keen senses': 'You are proficient in Perception.',
  'species:elf:trance': 'Rest for 4 hours of meditation instead of 8 hours of sleep.',
  'species:high elf:elf weapon training': 'You are proficient with longsword, shortsword, shortbow and longbow.',
  'species:high elf:cantrip': 'You know one Wizard cantrip, cast with Intelligence.',
  'species:high elf:extra language': 'You know one more language of your choice.',
  'species:gnome:gnome cunning': 'You have advantage on INT, WIS and CHA saves against magic.',
  "species:rock gnome:artificer's lore": 'Add double your proficiency bonus to History checks about magic items.',
  'species:rock gnome:tinker': 'Build up to three tiny clockwork devices with tinker\'s tools.',
  'species:half-elf:skill versatility': 'You are proficient in two skills of your choice.',
  'species:half-orc:menacing': 'You are proficient in Intimidation.',
  'species:half-orc:relentless endurance': 'When you would drop to 0 hit points, drop to 1 instead, once per long rest.',
  'species:half-orc:savage attacks': 'Roll one more weapon die on a critical hit with a melee weapon.',
  'species:halfling:lucky': 'Reroll a 1 on the d20 of an attack, check or save.',
  'species:halfling:brave': 'You have advantage on saves against being frightened.',
  'species:halfling:halfling nimbleness': 'Move through the space of any creature larger than you.',
  'species:lightfoot:naturally stealthy': 'You can hide behind a creature at least one size larger than you.',
  'species:tiefling:hellish resistance': 'You take half fire damage.',
  'species:tiefling:infernal legacy': ({ level }) => {
    const [cantrip, ...daily] = (engine('species:tiefling:infernal legacy').effects ?? []).flatMap((e) => e.modifiers)
      .flatMap((m) => (m.kind === 'spell' && m.spell && level >= (m.minLevel ?? 1) ? [m.spell] : []));
    return `Cast ${cantrip} at will${daily.length > 1 ? ',' : daily.length ? ' and' : ''}${daily.length ? ` ${daily.join(' and ')} once per long rest${daily.length > 1 ? ' each' : ''}` : ''}.`;
  },

  // ── Background and feat ──
  'background:acolyte:shelter of the faithful': 'Temples of your faith give you and your companions free healing and care.',
  'feat:grappler:grappler': 'Attack those you grapple with advantage, and pin them as an action.',
};

/** The line's keys, for a test that goes through the shipped features. */
export const FEATURE_LINE_KEYS: readonly string[] = Object.keys(LINES);

const plainOwner = (owner: string) => owner.trim().toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/^the /, '');
const OWNERS: ReadonlySet<string> = new Set(FEATURE_LINE_KEYS.map((key) => mappingKeyParts(key).owner).filter((owner) => owner !== '*'));

/** The one line all features of this name share, or nothing where two differ ("Timeless Body") or none has it. */
function lineByName(name: string, kind?: FeatureKind): Line | undefined {
  const found = new Set(FEATURE_LINE_KEYS.flatMap((key) => {
    const parts = mappingKeyParts(key);
    return parts.name === name && (!kind || parts.kind === kind) ? [LINES[key]] : [];
  }));
  return found.size === 1 ? [...found][0] : undefined;
}

function lineOf(name: string, origin: FeatureLineOf['origin']): Line | undefined {
  if (!origin) return lineByName(name);
  const owner = plainOwner(origin.owner);
  const own = LINES[`${origin.kind}:${owner}:${name}`];
  if (own) return own;
  // Another book's class, species or feat may use an SRD name for something else ("Lucky"): its own text speaks for it.
  return OWNERS.has(owner) ? LINES[`${origin.kind}:*:${name}`] ?? lineByName(name, origin.kind) ?? lineByName(name) : undefined;
}

/**
 * One sentence that says what the feature does at the table: the short line its library entry brings, else one of at most
 * FEATURE_LINE_MAX characters for a feature of SRD 5.1, else the sentence lineFromText finds in its text. Null where there is none.
 */
export function featureLine(name: string, { origin, level, short, text }: FeatureLineOf): string | null {
  const base = baseFeatureName(name);
  const colon = base.indexOf(': ');
  const say = (of: string): string | null => {
    const line = lineOf(of, origin);
    if (typeof line !== 'function') return line ?? null;
    try {
      return line({ n: (formula) => numberAt(formula, level), level, name });
    } catch (error) {
      if (error instanceof NoNumber) return null;
      throw error;
    }
  };
  // "Fighting Style: Archery", "Hunter's Prey: Colossus Slayer": the option picked says more than the choice, which comes last.
  return (short?.trim() || null) ?? say(base) ?? (colon < 0 ? null : say(base.slice(colon + 2))) ?? lineFromText(text) ?? (colon < 0 ? null : say(base.slice(0, colon)));
}

/**
 * A feature's own short line among its library row's `shorts`, by its exact name without what stands in brackets. Not by a name's
 * beginning, as featureText finds a text: "Channel Divinity: X" is not "Channel Divinity".
 */
export function shortOf(shorts: Record<string, string> | null | undefined, name: string): string | null {
  const base = baseFeatureName(name);
  return Object.entries(shorts ?? {}).find(([key]) => baseFeatureName(key) === base)?.[1] ?? null;
}

/** An engine formula at a level of the class it names, or at a character's level. A part that reads an ability score counts 0: the line names it. */
function numberAt(formula: Formula | undefined, level: number): number {
  const classes = [...new Set([...JSON.stringify(formula ?? 0).matchAll(/"class":"([^"]+)"/g)].map((m) => m[1]))];
  const value = formulaValue(formula, classes.length ? { classes: classes.map((name) => ({ name, level })) } : { level });
  if (value < 1) throw new NoNumber();
  return value;
}

// ── A line from a feature's own text ──

const LEVELS = String.raw`(?:\d+(?:st|nd|rd|th)(?:, and |, | and )?)+ level`;
/** "Starting at 2nd level,", "Beginning when you choose this archetype at 3rd level,", "When you reach 4th level, and again at 8th level,". */
const OPENING = new RegExp(String.raw`^(?:also )?(?:(?:starting|beginning) )?(?:at|by|from|upon reaching|(?:when|once|after) you (?:reach|choose|select|join|take|adopt|enter|gain|swear)[^,.]*?) ?${LEVELS}(?: in this class)?(?:,? and again at ${LEVELS})?,? `, 'i');
/** Says a rule: a number, a word of the rules, or a thing the character may do that the rules name. "You can inspire others" does not. */
const RULE = /\d|\b(?:(?:dis)?advantage|(?:bonus )?action|reaction|sav(?:e|ing throw)s?|proficien\w+|resistan\w+|immun\w+|hit points?|speed|armor class|AC|spell slots?|cantrips?|critical hit|difficult terrain|languages?|initiative|double[ds]?|twice|halve[ds]?|reroll\w*|can(?:'t|not) be|you can (?:cast|hide|move|climb|swim|fly|breathe|attack|speak|read|see)|you (?:ignore|regain))\b/i;
/** Tells how the character came to it, or when it grows, not what it does. */
const MOOD = /\byou(?: have|'ve) (?:learned|become|mastered|honed|trained|spent|developed|studied|discovered|refined|achieved)\b|\bgrants? you (?:\w+ )?features\b|\b(?:column|table)\b/i;
/** Keeps the books of a use: when it returns, which DC it has. */
const BOOKS = /\bregains? (?:all|any)\b.*\b(?:uses?|expended|spent)\b|\bDC (?:for|resets|equals|increases)\b|\byou can't use (?:it|this)\b/i;
/** Leans on a sentence before it, or on a list after it. */
const LEANS = /^(?:this|that|these|those|it|its|they|their|he|she|doing so|if (?:you do|it|you succeed)|on a (?:failed|successful)|once|when you do|in addition|additionally|also|at the same time|otherwise|alternatively|instead|until then|for example|as normal|however|thus|you (?:don't|can only|must)|the (?:bonus|extra|effect|damage|target|creature|spell|save|dc|range|number|chosen|die)\b)|\b(?:following|such (?!as\b)|(?:this|these) \w+|in this way)\b|:$/i;
/** A full stop after one of these ends no sentence. */
const SHORT = /\b(?:ft|lb|lbs|e\.g|i\.e|etc|vs|approx|no|str|dex|con|int|wis|cha|mr|mrs|dr|st)\.$/i;

function sentencesOf(text: string): string[] {
  const plain = text
    .replace(/^\s*(?:\|.*|#+ .*|>.*|[-*_]{3,}\s*)$/gm, '\n')
    .replace(/^\s*(?:[-*+]|\d+\.)\s+/gm, '\n\n')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    // A label of its own ("**_Horde Breaker._** Once ...") is no sentence.
    .replace(/\*\*_?[^*\n]+?[.:]_?\*\*/g, '\n\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[*_`]/g, '')
    .replace(/(\d+)[- ](?:feet|foot)\b/gi, '$1 ft')
    .replace(/(\d+) ft\.(?=\s+[a-z])/g, '$1 ft');
  return plain.split(/\n\s*\n/).flatMap((paragraph) => {
    const out: string[] = [];
    let at = '';
    for (const piece of paragraph.replace(/\s+/g, ' ').trim().split(/(?<=[.!?]) (?=["“'(]?[A-Z0-9])/)) {
      at = at ? `${at} ${piece}` : piece;
      // "30 ft. The": the stop is both, and the next word starts a sentence.
      if (SHORT.test(at) && !/\d ft\.$/i.test(at)) continue;
      out.push(at);
      at = '';
    }
    return at ? [...out, at] : out;
  });
}

/**
 * The first sentence of a text that says what the feature does and stands on its own, without its "Starting at 2nd level," opening: whole,
 * of at most TEXT_LINE_MAX characters, or null. Nothing is cut short, so a text of long sentences gives none.
 */
export function lineFromText(text: string | null | undefined): string | null {
  for (const sentence of sentencesOf(text ?? '')) {
    const said = sentence.replace(OPENING, '').trim();
    const line = said.charAt(0).toUpperCase() + said.slice(1);
    if (!/[^.]\.$/.test(line) || line.length > TEXT_LINE_MAX || /[;…|]|\.\./.test(line)) continue;
    if (RULE.test(line) && !MOOD.test(line) && !BOOKS.test(line) && !LEANS.test(line)) return line;
  }
  return null;
}
