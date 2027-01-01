// Added for Mistwarden on 2026-12-05.
// ============================================
// What a Library row (components/campaign/LibraryRow.tsx) shows on each tab:
// the source's word, the type pill (a spell's school, an item's rarity), line
// 2's bold value and facts, and the symbol with its ring. Creatures: CR |
// size and type. Spells: level | range. Items: kind | price. Tokens: plane |
// who controls it, hidden. Plus every value a column may show, so its width
// does not change with a search (LibraryRow's useLibraryColumns).
// ============================================

import type { DmOnlyMark } from '@/types/dmOnly';
import spear from '@/assets/library-icons/choice-barbed-spear.svg?url';
import sword from '@/components/sheet/tab-sheet/fight/sword.svg?url';
import { sourceAbbreviation } from '@/utils/sourceAbbreviation';
import type { CreatureTemplate, NpcStatBlock } from '@/types';
import type { SpellSummary } from '@/types/spells';
import { ITEM_KINDS, type ItemSummary } from '@/types/items';
import { CHALLENGE_RATINGS, armorOf } from '@/utils/rules/fifthEdition';
import { priceInBrief } from '@/utils/itemCost';
import { levelInWords, SPELL_SCOPE_LABELS, spellScope, type SpellScopeName } from '@/utils/spells';
import { filledStructure, itemStructureOf } from '@/utils/rules/effects/itemFields';
import { srdWeaponByName } from '@/utils/rules/effects/attacks';
import { srdChargedItem, SRD_POTION_ROLLS } from '@/utils/rules/effects/chargedItems';
import { DAMAGE_TYPES, type DamageType } from '@/utils/rules/effects/model';
import { damageParts } from '@/utils/spellDice';
import { KIND_RING, spellKey, spellKind } from '@/utils/spellKinds';
import { SRD_SPELL_MARKS, type SpellMark } from '@/utils/spellMarks';
import { damageDiscIcon, smiteDiscIcon, spellMarkDiscIcon } from '@/components/campaign/spellMarkIcons';
import type { SmiteSign } from '@/components/ui/SmiteIcon';
import type { DiscSymbol } from '@/utils/optionIcons';

/** A row's source, for a screen reader only: a book's tag, "SRD", "Server" or, for the campaign's own entry (`own`), "Campaign". */
export interface RowSource {
  label: string;
  own: boolean;
}

/** The type pill: its word, in its colour. */
export interface RowType {
  label: string;
  color: string;
}

/** Line 2: the bold value, then the facts; an empty string leaves its cell empty. */
export interface RowLine {
  value: string;
  facts: string[];
}

const IMPORTED = 'custom:';
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const tagOf = (source: string) => sourceAbbreviation(source.slice(IMPORTED.length));

export function creatureSource(c: Pick<CreatureTemplate, 'source' | 'campaignId'>): RowSource {
  if (c.campaignId !== null) return { label: 'Campaign', own: true };
  if (c.source === 'srd') return { label: 'SRD', own: false };
  return { label: c.source?.startsWith(IMPORTED) ? tagOf(c.source) : 'Server', own: false };
}

/** A species, class, background or feat: the same sources as a creature's. */
export const optionSource = creatureSource;

export function spellSource(s: Pick<SpellSummary, 'source' | 'campaignId'>): RowSource {
  const scope = spellScope(s);
  if (scope === 'campaign') return { label: 'Campaign', own: true };
  return { label: scope === 'srd' ? 'SRD' : scope === 'imported' ? tagOf(s.source) : 'Server', own: false };
}

/** An item: the campaign's own, the campaign's version of a server item (Changed), or the server's. */
export function itemSource(i: Pick<ItemSummary, 'source' | 'campaignId' | 'baseItemId'>): RowSource {
  if (i.campaignId !== null) return { label: i.baseItemId ? 'Changed' : 'Campaign', own: true };
  return { label: i.source.startsWith(IMPORTED) ? tagOf(i.source) : 'Server', own: false };
}

/**
 * A source filter's entry per import among `sources`: the source as stored ("custom:tome"), the book's title an
 * administrator gave (`titles`, by source), else its pill's tag (TOME), and the tag as the closed filter's short word; by label.
 */
export function importedSourceOptions(sources: Iterable<string>, titles?: ReadonlyMap<string, string | null>): Array<{ value: string; label: string; short: string }> {
  return [...new Set(sources)]
    .filter((source) => source.startsWith(IMPORTED))
    .map((value) => ({ value, label: titles?.get(value) || tagOf(value), short: tagOf(value) }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

/** The source filter's words in the narrow filter row. */
export const SCOPE_WORDS: Record<string, string> = { campaign: 'Own', instance: 'Server', srd: 'SRD', imported: 'Imports', changed: 'Changed', hidden: 'Hidden' };

/** A source filter's choice as the closed filter shows it: "Source" for none, an import's tag, else its short word. */
export function shortSourceFilter(value: string, words: Record<string, string>): string {
  if (!value) return 'Source';
  return value.startsWith(IMPORTED) ? tagOf(value) : (words[value] ?? value);
}

/** One row of the source filter's menu: its value, its words, the closed filter's short word. */
export interface SourceChoice { value: string; label: string; short: string }
/** A group of the source filter's menu; `state` is Items' Changed and Hidden, which are no sources (pickSource). */
export interface SourceGroup { label: string; choices: SourceChoice[]; state?: boolean }

/**
 * The source filter's groups: the origins a tab has, then the books among `sources` by edition. A book whose edition is not
 * known (the campaign's sources not read yet, or not readable) stands under "Books". A group with nothing in it is left out.
 */
export function sourceGroups(scopes: readonly SpellScopeName[], sources: Iterable<string>, titles: ReadonlyMap<string, string | null>, editions: ReadonlyMap<string, string>): SourceGroup[] {
  const books = importedSourceOptions(sources, titles);
  const known = ['2014', '2024'];
  return [
    { label: 'Origin', choices: scopes.map((k) => ({ value: k, label: SPELL_SCOPE_LABELS[k], short: SCOPE_WORDS[k] })) },
    ...known.map((edition) => ({ label: `${edition} books`, choices: books.filter((b) => editions.get(b.value) === edition) })),
    { label: 'Books', choices: books.filter((b) => !known.includes(editions.get(b.value) ?? '')) },
  ].filter((group) => group.choices.length > 0);
}

/** The menu value of a group's head. */
export const sourceHead = (group: SourceGroup) => `group:${group.label}`;

/**
 * The source filter's picks after a press on `value` in its menu: a choice is added or taken away; a group's head takes its
 * whole group along (checks it, or clears it once all of it is checked); '' (All sources) clears the sources, the states stay.
 */
export function pickSource(groups: readonly SourceGroup[], picks: readonly string[], value: string): string[] {
  if (value === '') return picks.filter((v) => groups.some((g) => g.state && g.choices.some((c) => c.value === v)));
  const group = groups.find((g) => sourceHead(g) === value);
  const values = group ? group.choices.map((c) => c.value) : [value];
  return values.every((v) => picks.includes(v)) ? picks.filter((v) => !values.includes(v)) : [...new Set([...picks, ...values])];
}

/** Whether the picked sources let a row through: none picked is every source, else any of them. */
export const fromSources = (from: Pick<SpellSummary, 'source' | 'campaignId'>, picks: readonly string[]) =>
  picks.length === 0 || picks.includes(spellScope(from)) || picks.includes(from.source);

/** A tab's sort: by name A–Z, or by its main value (a spell's level, a creature's CR) lowest or highest first. */
export type LibrarySort = 'name' | 'up' | 'down';
export const LIBRARY_SORTS: readonly LibrarySort[] = ['name', 'up', 'down'];

/** `list` sorted as `sort` says, by `value` (null last either way), ties by name. */
export function sortLibrary<T extends { name: string }>(list: readonly T[], sort: LibrarySort, value: (entry: T) => number | null): T[] {
  const byName = (a: T, b: T) => a.name.localeCompare(b.name);
  if (sort === 'name') return [...list].sort(byName);
  const direction = sort === 'up' ? 1 : -1;
  return [...list].sort((a, b) => {
    const x = value(a), y = value(b);
    if (x === y) return byName(a, b);
    if (x === null) return 1;
    if (y === null) return -1;
    return (x - y) * direction;
  });
}

/** "Medium humanoid (goblinoid)" is "Medium humanoid". */
export const withoutParenthesis = (text: string) => text.replace(/\s*\([^)]*\)/g, '').trim();

/** A CR the creature does not have: unknown, which is not CR 0. */
export const NO_CR = 'CR —';

/** CR, NO_CR without one (none for a system without ratings: `rated` false) | size and type. */
export function creatureLine(c: Pick<CreatureTemplate, 'challengeRating' | 'creatureType' | 'statBlock'>, rated = true): RowLine {
  const type = (c.statBlock as NpcStatBlock | null)?.creatureType ?? c.creatureType ?? '';
  return { value: !rated ? '' : c.challengeRating ? `CR ${c.challengeRating}` : NO_CR, facts: [withoutParenthesis(type)] };
}

/** A creature's type without its size or tags: "Medium humanoid (goblinoid)" is "Humanoid", "" when it has none. */
export function creatureKind(c: Pick<CreatureTemplate, 'creatureType' | 'statBlock'>): string {
  const type = (c.statBlock as NpcStatBlock | null)?.creatureType ?? c.creatureType ?? '';
  const plain = withoutParenthesis(type).replace(/\b(?:tiny|small|medium|large|huge|gargantuan)\b(?:\s+or\s+)?/gi, '').replace(/\s+/g, ' ').trim();
  return capital(plain);
}

/** A spell's range in brief: "Self (15-foot cone)" is Self, "150 feet" is 150 ft; anything else as written. */
export function rangeInBrief(range: string | null | undefined): string {
  const text = (range ?? '').trim();
  if (/^self\b/i.test(text)) return 'Self';
  if (/^touch\b/i.test(text)) return 'Touch';
  const feet = /^(\d[\d,]*)\s*(?:feet|foot|ft\.?)$/i.exec(text);
  return feet ? `${feet[1]} ft` : capital(text);
}

export function spellLine(s: Pick<SpellSummary, 'level' | 'range'>): RowLine {
  return { value: levelInWords(s.level), facts: [rangeInBrief(s.range)] };
}

/** An item's kind as a word: "Wondrous item", else the kind itself ("Armor"). */
export const itemKindWord = (kind: string) => (kind === 'wondrous' ? 'Wondrous item' : capital(kind));

/** The builder's shopping columns: kind | price, the kind in the meta line's words (itemKindWord); the rarity is the ring. */
export function itemLine(i: Pick<ItemSummary, 'kind' | 'costCp'>): RowLine {
  return { value: itemKindWord(i.kind), facts: [priceInBrief(i.costCp)] };
}

/** "Heavy armor" is "Heavy", "Weapon (any sword that deals slashing damage)" is "Sword": what a subtype says beyond its kind. */
function subtypeWord(subtype: string): string {
  const inner = /\(([^)]*)\)/.exec(subtype)?.[1];
  const word = inner ? inner.replace(/^any\s+/i, '').split(/\s+that\s+/i)[0] : subtype.replace(/\s+(?:armou?r|weapons?)$/i, '');
  return capital(word.trim());
}

/** A magic item's name as it is shown (effects/attacks.ts, beside magicNameBonus, which the rules read on the stored name). */
export { itemDisplayName } from '@/utils/rules/effects/attacks';

/** One part of an item's meta line; a weapon's die carries its damage type, drawn as the type's symbol before it. */
export interface MetaPart {
  text: string;
  damageType?: DamageType;
}

/** What an item's meta line is made of, from the Library row or a sheet's row (libraryItemFacts, libraryRows.ts inventoryFacts). */
export interface ItemFacts {
  /** The Library's kind; '' for a row typed by hand. */
  kind: string;
  subtype?: string | null;
  weaponCategory?: string | null;
  damageDice?: string | null;
  damageType?: DamageType | null;
  /** Body armor's weight class and AC, a shield's AC, the magic bonus included. */
  armor?: { kind: 'light' | 'medium' | 'heavy' | 'shield'; base: number; bonus?: number } | null;
  /** A base-dependent armor (Adamantine, Mithral): the weight classes its base may be, "Medium or heavy". */
  baseWeights?: string | null;
  useRoll?: string | null;
  /** "7 charges"; a sheet's row its charges left, "5 / 7 charges". */
  charges?: string | null;
  attunement?: 'needs' | 'attuned' | null;
  weightLb?: number | null;
}

export const pounds = (lb: number) => `${Number(lb.toFixed(2))} lb`;
const armorWord = (f: ItemFacts) => (f.armor && f.armor.kind !== 'shield' ? capital(f.armor.kind) : f.baseWeights ?? null);
const acPart = (f: ItemFacts) => (f.armor && f.armor.kind !== 'shield' ? `AC ${f.armor.base + (f.armor.bonus ?? 0)}` : null);
const diePart = (f: ItemFacts): MetaPart | null => (f.damageDice ? { text: f.damageDice, ...(f.damageType && { damageType: f.damageType }) } : null);
const attunementWord = (f: ItemFacts) => (f.attunement === 'attuned' ? 'Attuned' : f.attunement ? 'Attunement' : null);
const usesPart = (f: ItemFacts) => f.charges ?? (f.subtype ? subtypeWord(f.subtype) : null);

/**
 * The meta line per kind (Robin 14.12.): one line of key facts, the same schema for every item of a kind, never a sentence.
 * It must fit at 360 px beside the row's trailing columns (the inventory's text column is 112 px there), so each kind keeps
 * its one or two facts that decide play; the rest (a weapon's properties, an armor's "+ Dex", weight in the inventory) is in the open row.
 *   weapon     category | die with its damage type's symbol     Martial | 1d8 (a base-dependent weapon: its subtype, Sword)
 *              A magic weapon's bonus is in its shown name (Longsword +2), not repeated here.
 *   armor      weight class | AC                                Heavy | AC 17 (Adamantine, Mithral: Medium or heavy)
 *   shield     AC                                               AC +2
 *   potion     the roll it makes (an SRD healing potion's in the Library)   2d4+2
 *   scroll     (no spell level is stored: the kind word)        Scroll
 *   wand, rod, staff   charges                                  7 charges, on a sheet 5 / 7 charges
 *   ring, wondrous     attunement                               Attunement, on a sheet Attuned
 *   gear, tool, ...    its charges, else its subtype            Ammunition
 * A kind with none of its facts shows its kind word ("Potion"). `weight` (the campaign tracks encumbrance) adds the weight.
 */
const KIND_FACTS: Record<string, (f: ItemFacts) => Array<MetaPart | string | null | undefined>> = {
  weapon: (f) => [f.weaponCategory ? capital(f.weaponCategory) : f.subtype && /\(/.test(f.subtype) ? subtypeWord(f.subtype) : null, diePart(f)],
  armor: (f) => [armorWord(f), acPart(f)],
  shield: (f) => [f.armor ? `AC +${f.armor.base + (f.armor.bonus ?? 0)}` : null],
  potion: (f) => [f.useRoll],
  scroll: () => [],
  wand: (f) => [f.charges],
  rod: (f) => [f.charges],
  staff: (f) => [f.charges],
  ring: (f) => [attunementWord(f)],
  // A row typed by hand: the one fact it holds as data, its charges, else the damage its notes name, else its attunement.
  '': (f) => [f.charges ?? diePart(f) ?? attunementWord(f)],
};
KIND_FACTS.wondrous = KIND_FACTS.ring;

export function itemMeta(facts: ItemFacts, options: { weight?: boolean } = {}): MetaPart[] {
  const read = KIND_FACTS[facts.kind] ?? ((f: ItemFacts) => [usesPart(f)]);
  const parts = read(facts).filter((p): p is MetaPart | string => !!p).map((p) => (typeof p === 'string' ? { text: p } : p));
  if (!parts.length && facts.kind) parts.push({ text: itemKindWord(facts.kind) });
  if (options.weight && facts.weightLb) parts.push({ text: pounds(facts.weightLb) });
  return parts;
}

/** "Armor (medium or heavy, but not hide)": the weight classes it names, "Medium or heavy"; null for none. */
function baseWeightsOf(subtype: string | null): string | null {
  const named = (/\(([^)]*)\)/.exec(subtype ?? '')?.[1] ?? '').toLowerCase().match(/\b(?:light|medium|heavy)\b/g);
  return named ? capital(named.join(' or ')) : null;
}

/** A Library item's facts: its structured fields (read from its text where the backfill has not reached it), its AC with the bonus, an SRD wand's charges. */
export function libraryItemFacts(i: ItemSummary): ItemFacts {
  const s = filledStructure(i, { ...i, properties: i.properties ?? [] });
  const armor = armorOf({ ...i, ...s });
  const charged = srdChargedItem(i.name);
  return {
    kind: i.kind,
    subtype: i.subtype,
    weaponCategory: s.weaponCategory,
    damageDice: s.damageDice,
    damageType: s.damageType,
    armor: armor ? { kind: armor.kind, base: armor.base, bonus: armor.bonus } : null,
    baseWeights: i.kind === 'armor' && !armor ? baseWeightsOf(i.subtype) : null,
    charges: charged ? `${charged.charges.max} ${charged.charges.max === 1 ? 'charge' : 'charges'}` : null,
    useRoll: SRD_POTION_ROLLS[i.name.trim().toLowerCase()] ?? null,
    attunement: i.requiresAttunement ? 'needs' : null,
    weightLb: i.weightLb,
  };
}

/**
 * Where an item (or a spell, a creature, an option) comes from, in full, for the last line of its open row: the campaign's own ("This campaign"), else the title an administrator gave
 * its book (`titles`, by the source as stored), the SRD's own name, the book's tag without one, or "Server". A campaign's changed version keeps its base's source.
 */
export function itemSourceTitle(i: Pick<ItemSummary, 'source' | 'campaignId'> & Partial<Pick<ItemSummary, 'baseItemId'>>, titles: ReadonlyMap<string, string | null>): string {
  if (i.campaignId !== null && !i.baseItemId) return 'This campaign';
  const title = titles.get(i.source);
  if (title) return title;
  if (i.source === 'srd') return 'System Reference Document 5.1';
  return i.source.startsWith(IMPORTED) ? tagOf(i.source) : 'Server';
}

/** What an opened row tells the campaign's DM of a DM only entry; nothing for any other, and the server tells nobody else. */
export const dmOnlyNote = (entry: DmOnlyMark): string | undefined =>
  (entry.dmOnly ? `DM only. ${entry.shownToPlayers ? 'Shown to the players of this campaign.' : 'Players do not see it.'}` : undefined);

/** Material or Spirit | who controls it ("Player: Ana"), and Hidden. */
export function tokenLine(spirit: boolean, controller: { kind: string; name?: string | null }, visible: boolean): RowLine {
  const who = controller.kind === 'player' ? `Player: ${controller.name}`
    : controller.kind === 'not a player' ? `${controller.name ?? 'Former member'}, not a player` : '';
  return { value: spirit ? 'Spirit' : 'Material', facts: [capital([who, !visible && 'hidden'].filter(Boolean).join(', '))] };
}

// ── Symbols: game-icons.net, CC BY 3.0, and five classes' own (THIRD_PARTY_CREDITS.md) ──

const ICON_URLS: Record<string, string> = Object.fromEntries(
  Object.entries(import.meta.glob('../assets/library-icons/*.svg', { eager: true, query: '?url', import: 'default' }))
    .map(([path, url]) => [path.slice(path.lastIndexOf('/') + 1, -'.svg'.length), url as string]),
);

// ── Types: a spell's school, an item's rarity, one colour for its pill (the symbol's ring says what it does, utils/spellKinds) ──

const GREY = '#8d8b96';
const SCHOOL_COLOURS: Record<string, string> = {
  abjuration: '#5b9be0', conjuration: '#e0c04f', divination: '#8fd0e8', enchantment: '#e07ab8',
  evocation: '#e8774a', illusion: '#a06ee0', necromancy: '#7fbf5b', transmutation: '#c79a62',
};
/** By rarity; '' is a mundane item's (no rarity). */
const RARITY_COLOURS: Record<string, string> = {
  '': GREY, common: '#c9c6cf', uncommon: '#5bbf7a', rare: '#4f8fe0', 'very rare': '#a06ee0',
  legendary: '#e8a23a', artifact: '#e0604f', varies: '#b5b2bd',
};

/** A spell's school as its pill; none without a school, grey for a school the list does not know. */
export function spellType(school: string | null | undefined): RowType | null {
  const key = (school ?? '').trim().toLowerCase();
  return key ? { label: capital(key), color: SCHOOL_COLOURS[key] ?? GREY } : null;
}

/** An item's rarity as its pill: Mundane without one, grey for a rarity the list does not know. */
export function itemType(rarity: string | null): RowType {
  const key = (rarity ?? '').trim().toLowerCase();
  return { label: key ? capital(key) : 'Mundane', color: RARITY_COLOURS[key] ?? GREY };
}

// ── A spell's own symbol: one glyph per SRD spell, tiers of a family drawn by the disc ──

/** A family's higher tier, drawn on the disc (TokenSymbol.tsx SymbolDisc): Greater a second inner ring, Mass three pips on the ring's lower arc. The base spell (Lesser, Cure Wounds) has no mark. */
export type SpellTier = 'greater' | 'mass';

/**
 * SRD 5.1 spell names (lower case) to the glyph file (assets/library-icons/glyph-<name>.svg) that is theirs. Names only from the SRD; a spell not
 * here has an existing icon by name (utils/spellMarks.ts), else is drawn by what it does, then by its school. Every SRD spell with a damage type has one here.
 */
export const SRD_SPELL_GLYPHS: Record<string, string> = {
  'fireball': 'fire-bomb', 'fire bolt': 'fire-ray', 'lightning bolt': 'lightning-branches', 'magic missile': 'arrow-cluster',
  'eldritch blast': 'laser-precision', 'thunderwave': 'sonic-shout', 'moonbeam': 'moon', 'ice storm': 'ice-bolt',
  'spiritual weapon': 'rune-sword', 'darkness': 'eclipse', 'shield': 'energy-shield', 'mage armor': 'robe',
  'counterspell': 'cancel', 'bless': 'prayer', 'sleep': 'night-sleep', 'misty step': 'teleport',
  'death ward': 'heart-shield', 'revivify': 'heart-beats', 'raise dead': 'heart-wings', 'resurrection': 'angel-outfit', 'true resurrection': 'sunbeams',
  'cure wounds': 'hand-bandage', 'healing word': 'healing', 'heal': 'health-increase', 'lesser restoration': 'lotus',
  'invisibility': 'invisible-face', 'hold person': 'imprisoned',
  'produce flame': 'fire-spell-cast', 'flaming sphere': 'burning-meteor', 'call lightning': 'lightning-storm', 'ray of frost': 'frozen-arrow',
  'disintegrate': 'disintegrate', 'forcecage': 'bird-cage', 'scorching ray': 'three-burning-balls', 'faerie fire': 'aura',
  'burning hands': 'fire-wave', 'delayed blast fireball': 'time-bomb', 'fire shield': 'fire-shield', 'fire storm': 'wildfires',
  'flame blade': 'energy-sword', 'flame strike': 'fire-zone', 'heat metal': 'anvil-impact', 'hellish rebuke': 'devil-mask',
  'incendiary cloud': 'smoking-volcano', 'meteor swarm': 'fragmented-meteor', 'wall of fire': 'firewall', 'divine favor': 'winged-sword',
  'guiding bolt': 'falling-star', 'sacred flame': 'candle-light', 'spirit guardians': 'spectre', 'sunbeam': 'sun-spear', 'sunburst': 'heraldic-sun',
  'cone of cold': 'ice-spell-cast', 'freezing sphere': 'frozen-ring', 'wall of ice': 'frozen-block', 'chain lightning': 'lightning-trio',
  'shocking grasp': 'bolt-spell-cast', 'bestow curse': 'voodoo-doll', 'blight': 'dead-wood', 'chill touch': 'skeletal-hand',
  'circle of death': 'death-zone', 'finger of death': 'pointing', 'harm': 'broken-heart', 'inflict wounds': 'ragged-wound',
  'vampiric touch': 'heart-drop', 'feeblemind': 'dunce-cap', 'phantasmal killer': 'grim-reaper', 'vicious mockery': 'jester-hat', 'weird': 'evil-eyes',
  'acid arrow': 'supersonic-arrow', 'acid splash': 'water-splash', 'cloudkill': 'gas-mask', 'poison spray': 'snake-tongue',
  'shatter': 'shattered-glass', 'spike growth': 'spiky-pit', 'wall of thorns': 'crown-of-thorns', 'blade barrier': 'circular-sawblade',
  'black tentacles': 'curled-tentacle', 'earthquake': 'earth-crack',
};
/** A family's higher spell whose name has no "Mass" or "Greater" in front: the base spell and its tier. */
const SPELL_TIERS: Record<string, [base: string, SpellTier]> = { 'hold monster': ['hold person', 'greater'] };
const TIER_PREFIX = /^(mass|greater) (.+)$/;

/** The base spell a name stands for in `table`, with its tier: "Mass Cure Wounds" is Cure Wounds marked Mass, "Greater Restoration" is Lesser Restoration marked Greater. */
function spellFamily(key: string, table: Record<string, unknown>, tiers: typeof SPELL_TIERS = {}): [base: string, tier?: SpellTier] | null {
  // Any text can be a spell's name, "constructor" too: own entries alone count.
  const has = (of: object, name: string) => Object.prototype.hasOwnProperty.call(of, name);
  if (has(table, key)) return [key];
  if (has(tiers, key)) return tiers[key];
  const m = TIER_PREFIX.exec(key);
  const base = m && [m[2], `lesser ${m[2]}`].find((name) => has(table, name));
  return base ? [base, m[1] as SpellTier] : null;
}
// An iPad types a curly apostrophe: "Hunter’s Mark" is the same spell.
/** The glyph a spell's name earns, with its tier. It knows glyph files only; `spellMarkOf` has the other symbols. */
export function spellOwnSymbol(name: string | null | undefined): { src: string; tier?: SpellTier } | null {
  const family = spellFamily(spellKey(name), SRD_SPELL_GLYPHS, SPELL_TIERS);
  const src = family && ICON_URLS[`glyph-${SRD_SPELL_GLYPHS[family[0]]}`];
  return src ? { src, ...(family[1] && { tier: family[1] }) } : null;
}

/** The existing icon (utils/spellMarks.ts) a spell's name earns, with its tier ("Mass Suggestion" is Suggestion's, marked Mass). A `glyph:` mark is a glyph file: its `src`; any other is a `mark` for the disc to draw. */
export function spellMarkOf(name: string | null | undefined): { src?: string; mark?: Exclude<SpellMark, `glyph:${string}`>; tier?: SpellTier } | null {
  const family = spellFamily(spellKey(name), SRD_SPELL_MARKS);
  const mark = family && SRD_SPELL_MARKS[family[0]];
  if (!mark) return null;
  const tier = family[1] && { tier: family[1] };
  if (!mark.startsWith('glyph:')) return { mark: mark as Exclude<SpellMark, `glyph:${string}`>, ...tier };
  const src = ICON_URLS[mark.replace(':', '-')];
  return src ? { src, ...tier } : null;
}

/** What a spell's mechanics (backend services/spellMechanics.ts) and name give the symbol; a SpellSummary or a sheet's spell row fits. */
export interface SpellIconInput {
  name?: string | null;
  school?: string | null;
  damage?: string | null;
  healing?: string | null;
  element?: string | null;
  attackType?: string | null;
  saveAbility?: string | null;
}
/** What chose a spell's symbol, before it is drawn: a glyph file `src`, or (`damage`) the damage type's own symbol, or (`mark`) an existing icon that fits the spell (utils/spellMarks.ts). */
export interface SpellSymbolPick { src: string; ring: string; tier?: SpellTier; damage?: DamageType; mark?: Exclude<SpellMark, `glyph:${string}`>; smite?: SmiteSign }
/** What a spell's disc is given (components/campaign/TokenSymbol SymbolDisc): the same `DiscSymbol` a choice's option has, with its family `tier`; a mark or damage type arrives as `icon`. */
export type SpellSymbolSpec = DiscSymbol & { tier?: SpellTier };
// ── Smites: the winged sword (components/ui/SmiteIcon) ──

/** The SRD smites with a sign of their own; '' is the plain sword. */
const SMITE_SIGNS: Record<string, SmiteSign> = { 'divine smite': '', 'improved divine smite': 'improved', 'branding smite': 'branding' };
/** A smite's sign: an SRD smite's own, else, for any other "... Smite", its damage `type`'s (the plain sword without one); undefined for a name that is no smite. */
export function smiteSign(name: string | null | undefined, type?: DamageType): SmiteSign | undefined {
  const key = spellKey(name);
  if (Object.prototype.hasOwnProperty.call(SMITE_SIGNS, key)) return SMITE_SIGNS[key];
  return / smite$/.test(key) ? type ?? '' : undefined;
}
/** The symbol of a smite known by its name alone (a feature's row), as the disc's `icon`; undefined for any other name. */
export function smiteIcon(name: string | null | undefined): DiscSymbol['icon'] {
  const sign = smiteSign(name);
  return sign === undefined ? undefined : smiteDiscIcon(sign);
}

/** What chose a spell's symbol, in the order tried: its own glyph, an existing icon by name (a smite's sword too), healing, the type of its damage or of its area's element, else its school. */
export type SpellSymbolRule = 'glyph' | 'icon' | 'healing' | 'damage' | 'area' | 'school';

const DAMAGE_WORDS: readonly string[] = DAMAGE_TYPES;
/** The type of a spell's first damage entry ("8d6 fire"), else its area's element; null for neither (a "water" or "none" element has no damage symbol). */
function damageTypeOf(spell: SpellIconInput): { type: DamageType; rule: 'damage' | 'area' } | null {
  const fromDamage = damageParts(spell.damage).map((p) => p.type.toLowerCase()).find((t) => DAMAGE_WORDS.includes(t));
  const word = fromDamage ?? (spell.element ?? '').toLowerCase();
  return DAMAGE_WORDS.includes(word) ? { type: word as DamageType, rule: fromDamage ? 'damage' : 'area' } : null;
}

function resolveSpellSymbol(spell: SpellIconInput | string | null | undefined): { spec: SpellSymbolPick; rule: SpellSymbolRule } {
  const input = typeof spell === 'string' || !spell ? { school: spell } : spell;
  const key = (input.school ?? '').trim().toLowerCase();
  const school = { src: ICON_URLS[`spell-${key}`] ?? ICON_URLS.spell, ring: KIND_RING[spellKind(input)] };
  const own = spellOwnSymbol(input.name);
  if (own) return { spec: { ...school, ...own }, rule: 'glyph' };
  const icon = spellMarkOf(input.name);
  if (icon) return { spec: { ...school, ...icon }, rule: 'icon' };
  const smite = smiteSign(input.name, damageTypeOf(input)?.type);
  if (smite !== undefined) return { spec: { ...school, smite }, rule: 'icon' };
  if (input.healing) return { spec: { ...school, src: ICON_URLS['glyph-hospital-cross'] ?? school.src }, rule: 'healing' };
  const damage = damageTypeOf(input);
  return damage ? { spec: { ...school, damage: damage.type }, rule: damage.rule } : { spec: school, rule: 'school' };
}

/**
 * What chose a spell's symbol, in the order tried: its own glyph by SRD name (with its family tier), else an existing icon that fits it by name
 * (spellMarks.ts), else a smite's winged sword, else by what it does (healing: a cross; damage: the damage type's symbol), else its school's glyph (sparkles without one). A bare
 * school gives the school's, as every caller without a spell at hand (a pick, a grey ring with `null`) does.
 */
export function spellSymbolPick(spell: SpellIconInput | string | null | undefined): SpellSymbolPick {
  return resolveSpellSymbol(spell).spec;
}

/** A spell's symbol for the disc, ringed in what it does (`spellSymbolPick`'s choice, a mark or damage type turned into the disc's `icon`). */
export function spellSymbol(spell: SpellIconInput | string | null | undefined): SpellSymbolSpec {
  const { mark, damage, smite, ...rest } = spellSymbolPick(spell);
  const icon = smite !== undefined ? smiteDiscIcon(smite) : mark ? spellMarkDiscIcon(mark) : damage ? damageDiscIcon(damage) : undefined;
  return icon ? { ...rest, icon } : rest;
}

/** Which of the rules above chose the spell's symbol (the mapping table and its test read it). */
export function spellSymbolRule(spell: SpellIconInput | string | null | undefined): SpellSymbolRule {
  return resolveSpellSymbol(spell).rule;
}

/** What tells a weapon that is fired from one that is swung. */
export interface WeaponSide { name?: string | null; subtype?: string | null; properties?: readonly string[] | null; weaponRange?: string | null }

/** A ranged weapon (a bow, crossbow, sling, blowgun): by the Library's weapon range, else what its subtype and properties say, else the SRD table by name, as its attack reads it. */
export function isRangedWeapon(weapon: WeaponSide): boolean {
  const text = { kind: 'weapon', subtype: weapon.subtype ?? null, properties: weapon.properties ?? [], damage: null, armorClass: null, strengthReq: null, stealthDisadvantage: false };
  const range = weapon.weaponRange || itemStructureOf(text).weaponRange;
  return range ? range === 'ranged' : !!srdWeaponByName(weapon.name ?? '')?.ranged;
}

/**
 * The common SRD gear, packs and tools with a drawing of their own, by a word of the name; the first row that matches wins
 * ("crossbow bolt case" is a case, "potter's tools" no pot). Only for kinds that say no more than "a thing": a weapon,
 * armour, potion or ring keeps its kind's symbol, and what no row knows keeps the sack.
 */
const GEAR: ReadonlyArray<readonly [RegExp, string]> = ([
  ['bedroll', 'rolled-cloth'], ['blanket', 'blanket'], ['torch(es)?', 'torch'], ['rope', 'knot'],
  ['waterskin|canteen', 'water-flask'], ['rations?|food', 'meal'], ['tinderbox|flint and steel', 'campfire'],
  ['mess kit|cook[’\']s|pot', 'camp-cooking-pot'], ['thieves|lockpicks?', 'lockpicks'], ['backpack|pack', 'school-bag'],
  ['holy symbol|reliquary|emblem', 'holy-grail'], ['herbalism|mistletoe|herbs?', 'herbs-bundle'], ['healer[’\']s', 'first-aid-kit'],
  ['poisoner[’\']s|poison', 'poison-bottle'], ['calligrapher[’\']s|forgery|ink|quill', 'quill-ink'], ['(spell)?book|tome', 'book-cover'],
  ['parchment|paper|letter', 'item-scroll'], ['chest|case', 'chest'], ['candles?', 'candles'], ['lantern|lamp', 'lantern'],
  ['crowbar', 'crowbar'], ['hammer', 'claw-hammer'], ['pitons?|spikes?|nails?', 'nails'], ['grappling|climber[’\']s', 'grapple'],
  ['clothes|outfit|vestments', 'shirt'], ['cloak|robes?', 'cloak'], ['tent', 'camping-tent'], ['pouch', 'pouch-with-beads'],
  ['lock', 'padlock'], ['key', 'key'], ['manacles|chain(?! mail| shirt)', 'manacles'], ['spyglass', 'spyglass'], ['magnifying', 'magnifying-glass'],
  ['bell', 'ringing-bell'], ['whistle', 'whistle'], ['ladder', 'ladder'], ['pole', 'bo'], ['barrel', 'barrel'], ['basket', 'basket'],
  ['bucket', 'empty-wood-bucket'], ['tankard|brewer[’\']s', 'beer-stein'], ['jug|pitcher', 'jug'],
  ['vial|bottle|flask|acid|oil|holy water|antitoxin|perfume', 'square-bottle'], ['soap', 'soap'], ['sealing wax', 'wax-seal'],
  ['caltrops', 'caltrops'], ['ball bearings', 'marbles'], ['shovel', 'spade'], ['pick', 'war-pick'], ['crystal|orb', 'crystal-ball'],
  ['quiver', 'quiver'], ['arrows?|bolts?|bullets?|needles?', 'arrow-cluster'], ['smith[’\']s', 'anvil-impact'],
  ['carpenter[’\']s|woodcarver[’\']s', 'hand-saw'], ['painter[’\']s', 'paint-brush'],
  ['weaver[’\']s|leatherworker[’\']s|cobbler[’\']s|sewing', 'sewing-needle'], ['navigator[’\']s|cartographer[’\']s', 'compass'],
  ['mason[’\']s', 'trowel'], ['tinker[’\']s', 'gears'], ['disguise', 'domino-mask'], ['flute|shawm', 'flute'], ['drum', 'drum'],
  ['lute|viol|dulcimer', 'guitar'], ['lyre', 'lyre'], ['horn', 'hunting-horn'], ['bagpipes', 'bagpipes'], ['dice', 'rolling-dices'],
  ['cards?', 'card-random'], ['fishing', 'fishing-pole'], ['scales?(?! mail)', 'scales'], ['abacus', 'abacus'], ['hourglass', 'hourglass'],
  ['mirror', 'mirror-mirror'],
] as const).map(([words, drawing]) => [new RegExp(`\\b(${words})\\b`, 'i'), drawing.startsWith('item-') ? drawing : `gear-${drawing}`]);
const PLAIN_KINDS: ReadonlySet<string> = new Set(['', 'gear', 'wondrous', 'tool']);

/**
 * An item's symbol in a grey ring: a named piece of gear its own, else its kind's (a sack for any other); a `weapon` known to
 * be ranged shows the bow. The sheet's Inventory, the Item Library and the printed sheet all draw it from here.
 */
export function itemSymbol(kind: string, weapon?: WeaponSide | null): { src: string; ring: string } {
  const shown = kind === 'weapon' && weapon && isRangedWeapon(weapon) ? 'bow' : kind;
  const own = PLAIN_KINDS.has(kind) && weapon?.name ? GEAR.find(([words]) => words.test(weapon.name!))?.[1] : undefined;
  return { src: ICON_URLS[own ?? `item-${shown}`] ?? ICON_URLS.item, ring: KIND_RING.plain };
}

type CarriedFacts = WeaponSide & { kind?: string | null };
/** A carried item's symbol, the same in the Inventory, its place and its attack: the linked library item's kind. */
export function carriedSymbol(item: CarriedFacts, linked?: CarriedFacts | null): { src: string; ring: string } {
  return itemSymbol(linked?.kind ?? item.kind ?? '', linked ?? item);
}

/** The drawing of a carried item's row and of its attack: the kind's, but a longsword shows the plain sword (sketch bogen-final), a javelin or spear the spear. */
export function carriedGlyph(item: CarriedFacts & { name: string }, linked?: CarriedFacts | null): string {
  if (/^(?:\+[1-3]\s+)?longsword(?:,?\s+\+[1-3])?$/i.test(item.name.trim())) return sword;
  return /javelin|spear\b/i.test(item.name) ? spear : carriedSymbol(item, linked).src;
}

// ── Options: what the character builder offers, browsed in the Library ──

export type OptionKind = 'species' | 'class' | 'background' | 'feat' | 'condition';

/** A feat's type pill: one that raises an ability score by 1 is a half-feat (the +1 is its `abilityBonus`). */
export function featType(halfFeat: boolean): RowType {
  return halfFeat ? { label: 'Half-feat', color: '#e8a23a' } : { label: 'Feat', color: GREY };
}

/** The class symbols (assets/library-icons/class-<key>.svg), named for the picture; the keys an administrator may pick (backend validators/classes.ts). */
export const CLASS_ICON_KEYS = ['axe', 'book', 'bow', 'dagger', 'fist', 'flame', 'gear', 'harp', 'hat', 'leaf', 'shield', 'sigil', 'swords', 'tentacles'] as const;
export type ClassIconKey = (typeof CLASS_ICON_KEYS)[number];

/** The twelve SRD classes' symbols, by name: five drawn for their class (Robin 15.12.), the same picture as its token; not keys to pick. */
const SRD_CLASS_ICONS: Record<string, ClassIconKey | 'cleric' | 'druid' | 'paladin' | 'rogue' | 'warlock'> = {
  barbarian: 'axe', bard: 'harp', cleric: 'cleric', druid: 'druid', fighter: 'swords', monk: 'fist',
  paladin: 'paladin', ranger: 'bow', rogue: 'rogue', sorcerer: 'flame', warlock: 'warlock', wizard: 'hat',
};

/** [left, right] air beside each class picture's ink, as fractions of its square (the SVG's geometry and half its stroke): a symbol before a word takes them off (OriginGlyph). A new class-*.svg needs a row. */
export const CLASS_ICON_INK: Record<string, [number, number]> = {
  axe: [0.039, 0.036], book: [0.037, 0.038], bow: [0.252, 0.172], cleric: [0.067, 0.067], dagger: [0.041, 0.041], druid: [0.074, 0.074],
  fist: [0.134, 0.118], flame: [0.132, 0.117], gear: [0.034, 0.032], harp: [0.179, 0.154], hat: [0.047, 0.037], leaf: [0.073, 0.073],
  paladin: [0.042, 0.042], rogue: [0.06, 0.06], shield: [0.105, 0.105], sigil: [0.211, 0.205], swords: [0.039, 0.04], tentacles: [0.044, 0.04], warlock: [0.083, 0.083],
};

/** The picture a class row shows: the one it names (an administrator's pick), else its SRD name's own; undefined for neither. */
function classPictureKey(row: { name: string; icon?: string | null }): string | undefined {
  return row.icon && (CLASS_ICON_KEYS as readonly string[]).includes(row.icon) ? row.icon : SRD_CLASS_ICONS[row.name.trim().toLowerCase()];
}

/** The ink insets of classPicture's picture. */
export function classPictureInk(row: { name: string; icon?: string | null }): [number, number] | undefined {
  return CLASS_ICON_INK[classPictureKey(row) ?? ''];
}

/** A class row's symbol: the icon its row names if it is a known one, else its SRD name's own, else the generic class symbol. */
export function classSymbol(row: { name: string; icon?: string | null }): { src: string; ring: string } {
  const key = classPictureKey(row);
  return { src: (key && ICON_URLS[`class-${key}`]) || optionSymbol('class').src, ring: KIND_RING.plain };
}

/** A class row's symbol picture: the one its row names (an administrator's pick), else its SRD name's own, whatever its source; undefined for neither, and the row then shows the generic line icon. */
export function classPicture(row: { name: string; icon?: string | null }): string | undefined {
  const key = classPictureKey(row);
  return key ? ICON_URLS[`class-${key}`] : undefined;
}

/** An option kind's picture; its ring is utils/optionIcons optionRing's. */
export function optionSymbol(kind: OptionKind): { src: string } {
  return { src: ICON_URLS[`option-${kind}`] ?? ICON_URLS.item };
}

// ── Every value a column may show, measured once for the tab (useLibraryColumns) ──

export const CR_WORDS = [...CHALLENGE_RATINGS.map((cr) => `CR ${cr}`), NO_CR];
export const LEVEL_WORDS = Array.from({ length: 10 }, (_, level) => levelInWords(level));
export const KIND_WORDS = ITEM_KINDS.map(itemKindWord);
export const TOKEN_PLANES = ['Material', 'Spirit'];
export const SCHOOL_WORDS = Object.keys(SCHOOL_COLOURS).map(capital);
export const RARITY_WORDS = Object.keys(RARITY_COLOURS).map((r) => itemType(r).label);
