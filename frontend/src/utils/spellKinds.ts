// What a spell does to a creature, which its ring says wherever it is drawn
// (rules §5): helps or strengthens (green), harms, controls or hinders (red),
// or neither (grey). Display only, so it has no backend twin.
import type { StateKind } from '@/utils/tokenStates';

export type SpellKind = 'helps' | 'harms' | 'plain';
/** A state's ring: a spell's kind, or concentration, which keeps its own lilac mark (rules §5). */
export type RingKind = SpellKind | 'concentration';

/** The ring of each kind; the tokens are the theme's (themes.ts). */
export const KIND_RING: Readonly<Record<RingKind, string>> = {
  helps: 'rgb(var(--rgb-ring-help))',
  harms: 'rgb(var(--rgb-ring-harm))',
  plain: 'rgb(var(--rgb-ring-plain))',
  concentration: 'rgb(var(--rgb-ring-concentration))',
};

/** A row's 40 px ring by kind, as the sheet draws it (SheetRow): coloured ring, ink glyph, no fill. */
export const RING_TONE: Readonly< Record<RingKind, string>> = {
  // Green and red say it: the glyph is ink, a damage type's own colour included.
  helps: 'border-ring-help text-ink [&>*]:text-ink!',
  harms: 'border-ring-harm text-ink [&>*]:text-ink!',
  plain: 'border-ring-plain text-ink',
  concentration: 'border-spirit-ink text-spirit-ink',
};

/** A state's symbol by kind where it stands without a ring, behind a name or in a line. */
export const RING_INK: Readonly<Record<RingKind, string>> = { helps: 'text-ring-help', harms: 'text-ring-harm', plain: 'text-ring-plain', concentration: 'text-spirit-ink' };

export const spellKey = (name: string | null | undefined) => (name ?? '').trim().toLowerCase().replace(/[\u2018\u2019\u02BC]/g, "'").replace(/\s+/g, ' ');

// Every SRD 5.1 spell by name, since most rows and the log know nothing but
// the name. What makes a creature move, see or evade better helps; a jump from
// place to place, making, talking, light, illusion and what cuts both ways are plain.
const SRD: Readonly<Record<SpellKind, string>> = {
  helps:
    "aid|animal shapes|antilife shell|awaken|barkskin|beacon of hope|bless|blink|blur|cure wounds|darkvision|death ward|dispel evil and good|divine favor|enhance ability|expeditious retreat|false life|feather fall|fire shield|fly|foresight|freedom of movement|gaseous form|glibness|globe of invulnerability|goodberry|greater invisibility|greater restoration|guidance|haste|heal|healing word|heroes' feast|heroism|holy aura|invisibility|jump|lesser restoration|longstrider|mage armor|magic weapon|mass cure wounds|mass heal|mass healing word|mind blank|mirror image|mislead|pass without trace|prayer of healing|protection from energy|protection from evil and good|protection from poison|raise dead|regenerate|reincarnate|remove curse|resistance|resurrection|revivify|sanctuary|see invisibility|shapechange|shield|shield of faith|shillelagh|spare the dying|spider climb|stoneskin|time stop|true resurrection|true seeing|true strike|warding bond|water breathing|water walk|wind walk",
  harms:
    "acid arrow|acid splash|animal friendship|antipathy/sympathy|arcane hand|arcane sword|bane|banishment|bestow curse|black tentacles|blade barrier|blight|blindness/deafness|branding smite|burning hands|call lightning|chain lightning|charm person|chill touch|circle of death|cloudkill|color spray|command|compulsion|cone of cold|confusion|contagion|counterspell|delayed blast fireball|disintegrate|divine word|dominate beast|dominate monster|dominate person|earthquake|eldritch blast|entangle|enthrall|eyebite|faerie fire|faithful hound|fear|feeblemind|finger of death|fire bolt|fire storm|fireball|flame blade|flame strike|flaming sphere|flesh to stone|forbiddance|forcecage|freezing sphere|geas|glyph of warding|grease|guardian of faith|guards and wards|guiding bolt|gust of wind|harm|heat metal|hellish rebuke|hideous laughter|hold monster|hold person|hunter's mark|hypnotic pattern|ice storm|imprisonment|incendiary cloud|inflict wounds|insect plague|irresistible dance|lightning bolt|magic jar|magic missile|mass suggestion|maze|meteor swarm|modify memory|moonbeam|phantasmal killer|planar binding|poison spray|power word kill|power word stun|prismatic spray|prismatic wall|produce flame|ray of enfeeblement|ray of frost|reverse gravity|sacred flame|scorching ray|shatter|shocking grasp|sleep|sleet storm|slow|spike growth|spirit guardians|spiritual weapon|stinking cloud|storm of vengeance|suggestion|sunbeam|sunburst|symbol|telekinesis|thunderwave|vampiric touch|vicious mockery|wall of fire|wall of ice|wall of thorns|web|weird|wind wall|zone of truth",
  plain:
    "alarm|alter self|animal messenger|animate dead|animate objects|antimagic field|arcane eye|arcane lock|arcanist's magic aura|astral projection|augury|calm emotions|clairvoyance|clone|commune|commune with nature|comprehend languages|conjure animals|conjure celestial|conjure elemental|conjure fey|conjure minor elementals|conjure woodland beings|contact other plane|contingency|continual flame|control water|control weather|create food and water|create undead|create or destroy water|creation|dancing lights|darkness|daylight|demiplane|detect evil and good|detect magic|detect poison and disease|detect thoughts|dimension door|disguise self|dispel magic|divination|dream|druidcraft|enlarge/reduce|etherealness|fabricate|find familiar|find steed|find traps|find the path|floating disk|fog cloud|gate|gentle repose|giant insect|hallow|hallucinatory terrain|identify|illusory script|instant summons|knock|legend lore|levitate|light|locate animals or plants|locate creature|locate object|mage hand|magic circle|magic mouth|magnificent mansion|major image|meld into stone|mending|message|minor illusion|mirage arcane|misty step|move earth|nondetection|passwall|phantom steed|planar ally|plane shift|plant growth|polymorph|prestidigitation|private sanctum|programmed illusion|project image|purify food and drink|resilient sphere|rope trick|scrying|secret chest|seeming|sending|sequester|silence|silent image|simulacrum|speak with animals|speak with dead|speak with plants|stone shape|telepathic bond|teleport|teleportation circle|thaumaturgy|tiny hut|tongues|transport via plants|tree stride|true polymorph|unseen servant|wall of force|wall of stone|wish|word of recall",
};

/** The SRD table by name; exported for the test that walks it. */
export const SRD_SPELL_KINDS: ReadonlyMap<string, SpellKind> = new Map(
  (Object.keys(SRD) as SpellKind[]).flatMap((kind) => SRD[kind].split('|').map((name) => [name, kind] as const)),
);

/**
 * The SRD table first; a spell of the campaign's own by what it carries:
 * healing helps, damage, an attack roll or a saving throw harms.
 */
export function spellKind(spell: { name?: string | null; healing?: string | null; damage?: string | null; attackType?: string | null; saveAbility?: string | null }): SpellKind {
  const srd = SRD_SPELL_KINDS.get(spellKey(spell.name));
  if (srd) return srd;
  if (spell.healing) return 'helps';
  return spell.damage || spell.attackType || spell.saveAbility ? 'harms' : 'plain';
}

/** The ring kind of a condition or effect: as its state kind, but being invisible is neither and concentration is its own. */
export function stateRingKind(state: { name: string; kind: StateKind }): RingKind {
  if (['concentrating', 'concentration'].includes(spellKey(state.name))) return 'concentration';
  if (spellKey(state.name) === 'invisible' || state.kind === 'neutral') return 'plain';
  return state.kind === 'harmful' ? 'harms' : 'helps';
}

/** An effect's ring: an SRD spell's the spell's own kind, else what the effect does (`stateRingKind`). What harms never rings green: Haste's lethargy. */
export function effectRingKind(source: { kind: string; name: string }, state: { name: string; kind: StateKind }): RingKind {
  const spell = source.kind === 'spell' ? SRD_SPELL_KINDS.get(spellKey(source.name)) : undefined;
  const own = stateRingKind(state);
  return spell === 'helps' && own === 'harms' ? own : spell ?? own;
}
