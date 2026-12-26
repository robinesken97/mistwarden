// Added for Mistwarden on 2026-12-05.
import { describe, it, expect } from 'vitest';
import {
  creatureLine, creatureSource, CR_WORDS, fromSources, importedSourceOptions, pickSource, sourceGroups, sourceHead, itemDisplayName, itemLine, itemMeta, libraryItemFacts, itemSourceTitle, sortLibrary, itemSource, itemSymbol, carriedSymbol, itemType, rangeInBrief, RARITY_WORDS, SCHOOL_WORDS, SCOPE_WORDS, shortSourceFilter, spellLine,
  classPicture, CLASS_ICON_INK, classSymbol, optionSymbol, smiteIcon, spellSource, spellSymbol, spellSymbolPick, spellType, spellOwnSymbol, spellMarkOf, spellSymbolRule, SRD_SPELL_GLYPHS, tokenLine,
} from '../libraryRowContent';
import type { CreatureTemplate, NpcStatBlock } from '@/types';
import type { ItemSummary } from '@/types/items';
import { EMPTY_STRUCTURE } from '@/utils/rules/effects/itemFields';
import { parseChallengeRating } from '@/utils/rules/fifthEdition';
import srdSpells from '../../../../backend/src/services/__tests__/fixtures/open5eSrdSpells.json';
import facts from './fixtures/srdSpellFacts.json';
import { SPELL_MARK_FAMILIES, SRD_SPELL_MARKS } from '../spellMarks';
import { KIND_RING } from '../spellKinds';

const creature = (challengeRating: string | null, creatureType: string | null) =>
  ({ challengeRating, creatureType, statBlock: { creatureType } as NpcStatBlock }) as Pick<CreatureTemplate, 'challengeRating' | 'creatureType' | 'statBlock'>;

describe("a Library row's line 2", () => {
  it('gives a creature its CR, a fraction kept whole, and its size and type without the part in brackets', () => {
    expect(creatureLine(creature('1/4', 'Medium humanoid (goblinoid)'))).toEqual({ value: 'CR 1/4', facts: ['Medium humanoid'] });
    expect(creatureLine(creature('10', 'Huge undead (swarm of tiny wisps)'))).toEqual({ value: 'CR 10', facts: ['Huge undead'] });
  });

  it('leaves the CR out for a system without ratings', () => {
    expect(creatureLine(creature('3', 'Large beast'), false).value).toBe('');
    expect(creatureLine(creature(null, 'Medium humanoid'), false).value).toBe('');
  });

  it('shows an unknown CR as a dash, not as 0, so the CR column keeps its place', () => {
    expect(creatureLine(creature(null, 'Medium humanoid'))).toEqual({ value: 'CR —', facts: ['Medium humanoid'] });
    expect(creatureLine(creature('', null))).toEqual({ value: 'CR —', facts: [''] });
    expect(CR_WORDS).toContain('CR —');
  });

  it("reads a spell's range in brief", () => {
    expect(rangeInBrief('Self (15-foot cone)')).toBe('Self');
    expect(rangeInBrief('Self')).toBe('Self');
    expect(rangeInBrief('Touch')).toBe('Touch');
    expect(rangeInBrief('150 feet')).toBe('150 ft');
    expect(rangeInBrief('5 ft.')).toBe('5 ft');
    expect(rangeInBrief('1 mile')).toBe('1 mile');
    expect(rangeInBrief('sight')).toBe('Sight');
    expect(rangeInBrief(null)).toBe('');
  });

  it('gives a spell its level or Cantrip and its range', () => {
    expect(spellLine({ level: 3, range: '150 feet' })).toEqual({ value: 'Level 3', facts: ['150 ft'] });
    expect(spellLine({ level: 0, range: 'Self (5-foot radius)' })).toEqual({ value: 'Cantrip', facts: ['Self'] });
  });

  it('gives an item its kind and price, and an empty cell without a cost', () => {
    expect(itemLine({ kind: 'armor', costCp: 150_000 })).toEqual({ value: 'Armor', facts: ['1500 gp'] });
    expect(itemLine({ kind: 'wondrous', costCp: null })).toEqual({ value: 'Wondrous item', facts: [''] });
  });

  it('gives an item its kind and price, the kind as the meta line words it', () => {
    expect(itemLine({ kind: 'wondrous', costCp: 100 }).value).toBe('Wondrous item');
  });

  // Robin 14.12.: one line of key facts per kind (KIND_FACTS), never a sentence.
  describe("an item's meta line, one schema per kind", () => {
    const lib = (over: Partial<ItemSummary>): ItemSummary => ({
      ...EMPTY_STRUCTURE, id: 'x', name: 'Thing', source: 'srd', gameSystem: null, campaignId: null, kind: 'gear', subtype: null, rarity: null,
      requiresAttunement: false, attunementNote: null, costCp: null, weightLb: null, damage: null, properties: [], armorClass: null, strengthReq: null,
      bonus: null, stealthDisadvantage: false, hidden: false, baseItemId: null, updatedAt: '', ...over,
    });
    const meta = (over: Partial<ItemSummary>, weight = false) => itemMeta(libraryItemFacts(lib(over)), { weight });
    it('weapon: category | die with its damage type', () => {
      expect(meta({ name: 'Longsword', kind: 'weapon', subtype: 'Martial melee weapons', damage: '1d8 slashing', properties: ['Versatile (1d10)'] }))
        .toEqual([{ text: 'Martial' }, { text: '1d8', damageType: 'slashing' }]);
      // A base-dependent weapon: the subtype's word, no die of its own.
      expect(meta({ name: 'Vorpal Sword', kind: 'weapon', subtype: 'Weapon (any sword that deals slashing damage)' })).toEqual([{ text: 'Sword' }]);
    });
    it('armor: weight class | AC, the bonus added; a base-dependent armor its weight classes', () => {
      expect(meta({ name: 'Chain Mail', kind: 'armor', subtype: 'Heavy armor', armorClass: '16' })).toEqual([{ text: 'Heavy' }, { text: 'AC 16' }]);
      expect(meta({ name: '+1 Breastplate', kind: 'armor', subtype: 'Medium armor', armorClass: '14 + Dex modifier (max 2)', bonus: 1 })).toEqual([{ text: 'Medium' }, { text: 'AC 15' }]);
      expect(meta({ name: 'Adamantine Armor', kind: 'armor', subtype: 'Armor (medium or heavy, but not hide)' })).toEqual([{ text: 'Medium or heavy' }]);
      expect(meta({ name: 'Mithral Armor', kind: 'armor', subtype: 'Armor (medium or heavy, but not hide)' })).toEqual([{ text: 'Medium or heavy' }]);
    });
    it('shield: its AC', () => expect(meta({ name: 'Shield', kind: 'shield', armorClass: '+2' })).toEqual([{ text: 'AC +2' }]));
    it('potion: the roll it makes, else its kind', () => {
      expect(itemMeta({ kind: 'potion', useRoll: '2d4+2' })).toEqual([{ text: '2d4+2' }]);
      expect(meta({ name: 'Potion of Healing', kind: 'potion' })).toEqual([{ text: '2d4+2' }]);
      expect(meta({ name: 'Potion of Supreme Healing', kind: 'potion' })).toEqual([{ text: '10d4+20' }]);
      expect(meta({ name: 'Potion of Climbing', kind: 'potion' })).toEqual([{ text: 'Potion' }]);
    });
    it('scroll: its kind (no spell level is stored)', () => expect(meta({ name: 'Spell Scroll', kind: 'scroll' })).toEqual([{ text: 'Scroll' }]));
    it("wand: an SRD wand's charges", () => expect(meta({ name: 'Wand of Magic Missiles', kind: 'wand' })).toEqual([{ text: '7 charges' }]));
    it('ring and wondrous: attunement, else the kind', () => {
      expect(meta({ name: 'Ring of Protection', kind: 'ring', requiresAttunement: true })).toEqual([{ text: 'Attunement' }]);
      expect(meta({ name: 'Bag of Holding', kind: 'wondrous' })).toEqual([{ text: 'Wondrous item' }]);
    });
    it('gear: its subtype, else the kind', () => {
      expect(meta({ name: 'Arrows', kind: 'gear', subtype: 'Ammunition' })).toEqual([{ text: 'Ammunition' }]);
      expect(meta({ name: 'Rope', kind: 'gear' })).toEqual([{ text: 'Gear' }]);
    });
    it('adds the weight only where the campaign tracks encumbrance', () => {
      expect(meta({ name: 'Chain Mail', kind: 'armor', subtype: 'Heavy armor', armorClass: '16', weightLb: 55 }, true).map((p) => p.text)).toEqual(['Heavy', 'AC 16', '55 lb']);
      expect(meta({ name: 'Chain Mail', kind: 'armor', subtype: 'Heavy armor', armorClass: '16', weightLb: 55 }).map((p) => p.text)).toEqual(['Heavy', 'AC 16']);
    });
  });

  it("shows a magic item's bonus after its name, and leaves every other name as it is", () => {
    expect(itemDisplayName('+2 Longsword')).toBe('Longsword +2');
    expect(itemDisplayName('+1 Chain Mail')).toBe('Chain Mail +1');
    expect(itemDisplayName('Longsword +2')).toBe('Longsword +2');
    expect(itemDisplayName('Armor, +1, +2, or +3')).toBe('Armor, +1, +2, or +3');
    expect(itemDisplayName('Adamantine Armor (Breastplate)')).toBe('Adamantine Armor (Breastplate)');
  });

  it("names an item's source in full", () => {
    const titles = new Map<string, string | null>([['custom:vault', 'The Vault Of Odds'], ['custom:bare', null]]);
    expect(itemSourceTitle({ source: 'custom:vault', campaignId: null, baseItemId: null }, titles)).toBe('The Vault Of Odds');
    expect(itemSourceTitle({ source: 'custom:bare', campaignId: null, baseItemId: null }, titles)).toBe('BARE');
    expect(itemSourceTitle({ source: 'srd', campaignId: null, baseItemId: null }, titles)).toBe('System Reference Document 5.1');
    expect(itemSourceTitle({ source: 'custom', campaignId: null, baseItemId: null }, titles)).toBe('Server');
    expect(itemSourceTitle({ source: 'custom', campaignId: 'c', baseItemId: null }, titles)).toBe('This campaign');
    expect(itemSourceTitle({ source: 'custom:vault', campaignId: 'c', baseItemId: 'b' }, titles)).toBe('The Vault Of Odds');
  });

  it('lists every CR with fractions, so the CR column fits all of them', () => {
    expect(CR_WORDS).toContain('CR 1/8');
    expect(CR_WORDS).toContain('CR 30');
  });

  it("gives a token its plane and who controls it, and says it is hidden", () => {
    expect(tokenLine(false, { kind: 'player', name: 'Ana' }, true)).toEqual({ value: 'Material', facts: ['Player: Ana'] });
    expect(tokenLine(true, { kind: 'nobody' }, false)).toEqual({ value: 'Spirit', facts: ['Hidden'] });
    expect(tokenLine(false, { kind: 'player', name: 'Ana' }, false).facts).toEqual(['Player: Ana, hidden']);
    expect(tokenLine(false, { kind: 'not a player', name: null }, true).facts).toEqual(['Former member, not a player']);
  });
});

describe("a Library row's source", () => {
  it("shows a book's tag in capitals and marks the campaign's own, which has no pill", () => {
    expect(creatureSource({ source: 'custom:bst', campaignId: null })).toEqual({ label: 'BST', own: false });
    expect(creatureSource({ source: 'srd', campaignId: null })).toEqual({ label: 'SRD', own: false });
    expect(creatureSource({ source: 'custom', campaignId: 'c' })).toEqual({ label: 'Campaign', own: true });
    expect(spellSource({ source: 'custom:arc', campaignId: null })).toEqual({ label: 'ARC', own: false });
    expect(spellSource({ source: 'custom', campaignId: 'c' })).toEqual({ label: 'Campaign', own: true });
    expect(spellSource({ source: 'custom', campaignId: null })).toEqual({ label: 'Server', own: false });
    expect(itemSource({ source: 'custom:vault', campaignId: null, baseItemId: null })).toEqual({ label: 'VAULT', own: false });
    expect(itemSource({ source: 'custom', campaignId: 'c', baseItemId: null })).toEqual({ label: 'Campaign', own: true });
    expect(itemSource({ source: 'custom:vault', campaignId: 'c', baseItemId: 'b' })).toEqual({ label: 'Changed', own: true });
  });
});

describe("a Library row's type pill", () => {
  it("names a spell's school in its colour, grey for one it does not know, none without one", () => {
    expect(spellType('evocation')).toEqual({ label: 'Evocation', color: '#e8774a' });
    expect(spellType('Glimmercraft')).toEqual({ label: 'Glimmercraft', color: '#8d8b96' });
    expect(spellType(null)).toBeNull();
    expect(SCHOOL_WORDS).toHaveLength(8);
  });

  it("names an item's rarity in its colour, Mundane without one", () => {
    expect(itemType(null)).toEqual({ label: 'Mundane', color: '#8d8b96' });
    expect(itemType('very rare')).toEqual({ label: 'Very rare', color: '#a06ee0' });
    expect(itemType('varies').color).toBe('#b5b2bd');
    expect(RARITY_WORDS).toEqual(['Mundane', 'Common', 'Uncommon', 'Rare', 'Very rare', 'Legendary', 'Artifact', 'Varies']);
  });
});

describe("a Library row's symbol", () => {
  it('has one for each school and each kind, and one for any other', () => {
    const schools = ['abjuration', 'conjuration', 'divination', 'enchantment', 'evocation', 'illusion', 'necromancy', 'transmutation'];
    const spells = new Set([...schools.map((school) => spellSymbolPick(school).src), spellSymbolPick(null).src]);
    expect(spells.size).toBe(schools.length + 1);
    expect(spellSymbolPick('Evocation').src).toBe(spellSymbolPick('evocation').src);
    expect(spellSymbolPick('Glimmercraft')).toEqual(spellSymbolPick(null));
    const kinds = ['weapon', 'armor', 'shield', 'gear', 'tool', 'mount', 'vehicle', 'trade', 'wondrous', 'potion', 'ring', 'rod', 'scroll', 'staff', 'wand'];
    const items = new Set([...kinds.map((kind) => itemSymbol(kind).src), itemSymbol('relic').src]);
    expect(items.size).toBe(kinds.length + 1);
    for (const src of [...spells, ...items]) expect(src).toBeTruthy();
  });
  it('gives common gear, packs and tools a drawing of their own by name, the same everywhere', () => {
    // One name for each row of the map: each finds a drawing of its own, none the sack or the fallback.
    const names = ['Bedroll', 'Blanket', 'Torches (10)', 'Hempen Rope (50 feet)', 'Waterskin', 'Rations (1 day)', 'Tinderbox', 'Mess kit', 'Thieves\u2019 tools',
      "Explorer's Pack", 'Holy symbol', 'Herbalism kit', "Healer's kit", "Poisoner's kit", "Calligrapher's supplies", 'Spellbook', 'Parchment (10 sheets)', 'Map case', 'Candle',
      'Lantern, hooded', 'Crowbar', 'Hammer', 'Pitons (10)', 'Grappling hook', "Traveler's clothes", 'Robes', 'Tent, two-person', 'Pouch', 'Lock', 'Key', 'Manacles', 'Spyglass',
      'Magnifying glass', 'Bell', 'Signal whistle', 'Ladder', 'Pole (10-foot)', 'Barrel', 'Basket', 'Bucket', 'Tankard', 'Jug', 'Holy water (flask)', 'Soap', 'Sealing wax',
      'Caltrops', 'Ball bearings', 'Shovel', "Miner's pick", 'Crystal', 'Quiver', 'Crossbow bolts (20)', "Smith's tools", "Carpenter's tools", "Painter's supplies",
      "Weaver's tools", "Navigator's tools", "Mason's tools", "Tinker's tools", 'Disguise kit', 'Flute', 'Drum', 'Lute', 'Lyre', 'Horn', 'Bagpipes', 'Dice set', 'Playing cards',
      'Fishing tackle', "Merchant's scale", 'Abacus', 'Hourglass', 'Mirror, steel'];
    const drawn = names.map((name) => itemSymbol('gear', { name }).src);
    expect(new Set(drawn).size).toBe(names.length);
    for (const plain of [itemSymbol('gear').src, itemSymbol('relic').src]) expect(drawn).not.toContain(plain);
    // A sheet's row and a Library's row of one item draw the same, whatever kind says no more than "a thing".
    for (const kind of ['', 'wondrous', 'tool']) expect(itemSymbol(kind, { name: 'Bedroll' }).src).toBe(drawn[0]);
    expect(carriedSymbol({ name: 'Bedroll' }).src).toBe(drawn[0]);
    // What no row knows keeps the sack, a weapon or armour its kind, and a word inside another word is no match.
    for (const name of ['Odd trinket', "Potter's wheel", 'Chain Mail', 'Scale mail']) expect(itemSymbol('gear', { name }).src).toBe(itemSymbol('gear').src);
    expect(itemSymbol('weapon', { name: 'War pick' }).src).toBe(itemSymbol('weapon').src);
  });
  it('shows a bow for a ranged weapon, by its weapon kind and not its name; a thrown melee weapon and one of unknown kind keep the sword', () => {
    const sword = itemSymbol('weapon').src;
    const bow = itemSymbol('bow').src;
    expect(bow).not.toBe(sword);
    expect(itemSymbol('weapon', { weaponRange: 'ranged' }).src).toBe(bow);
    expect(itemSymbol('weapon', { properties: ['ammunition'] }).src).toBe(bow);
    expect(itemSymbol('weapon', { subtype: 'Martial Melee', properties: ['finesse', 'thrown (20/60)'] }).src).toBe(sword);
    expect(itemSymbol('weapon', { subtype: null, properties: [] }).src).toBe(sword);
    expect(itemSymbol('gear', { weaponRange: 'ranged' }).src).toBe(itemSymbol('gear').src);
    expect(carriedSymbol({ kind: 'weapon' }, { kind: 'weapon', weaponRange: 'ranged' }).src).toBe(bow);
    expect(carriedSymbol({ kind: 'weapon', properties: ['ammunition'] }).src).toBe(bow);
    // Nothing else says: the SRD table by name, as the row's attack reads it.
    expect(carriedSymbol({ kind: 'weapon', name: 'Dart', properties: ['finesse', 'thrown'] }).src).toBe(bow);
    expect(carriedSymbol({ kind: 'weapon', name: 'Dagger' }).src).toBe(sword);
  });
});

describe("a spell's own symbol", () => {
  const school = spellSymbolPick('Evocation');
  it('maps only SRD 5.1 spell names, each to a glyph file that exists and is not a school glyph', () => {
    const srd = new Set(srdSpells.names.map((n) => n.toLowerCase()));
    for (const name of Object.keys(SRD_SPELL_GLYPHS)) {
      expect(srd.has(name), name).toBe(true);
      expect(spellOwnSymbol(name)?.src, name).toBeTruthy();
      expect(spellOwnSymbol(name)?.src, name).not.toBe(spellSymbolPick(null).src);
    }
    expect(Object.keys(SRD_SPELL_GLYPHS).length).toBeGreaterThanOrEqual(20);
  });
  it('gives each mapped spell its own glyph, whatever the case', () => {
    const fireball = spellSymbolPick({ name: ' FIREBALL ', school: 'Evocation' });
    expect(fireball.src).not.toBe(school.src);
    expect(fireball.ring).toBe(KIND_RING.harms);
    expect(fireball.tier).toBeUndefined();
    const glyphs = Object.keys(SRD_SPELL_GLYPHS).map((name) => spellOwnSymbol(name)!.src);
    expect(new Set(glyphs).size).toBe(glyphs.length);
  });
  it('gives each revival spell its own symbol (rules §5)', () => {
    const files = import.meta.glob<string>('../../assets/library-icons/glyph-*.svg', { eager: true, import: 'default' });
    for (const [spell, glyph] of [['Revivify', 'heart-beats'], ['Raise Dead', 'heart-wings'], ['Resurrection', 'angel-outfit'], ['True Resurrection', 'sunbeams']]) {
      expect(spellOwnSymbol(spell)!.src, spell).toBe(files[`../../assets/library-icons/glyph-${glyph}.svg`]);
    }
  });
  it('marks a family tier on its base glyph: Mass, Greater, and Hold Monster as a Greater Hold Person', () => {
    const pair = (base: string, higher: string) => [spellSymbolPick({ name: base }), spellSymbolPick({ name: higher })];
    for (const [base, higher, tier] of [['Cure Wounds', 'Mass Cure Wounds', 'mass'], ['Healing Word', 'Mass Healing Word', 'mass'], ['Heal', 'Mass Heal', 'mass'],
      ['Lesser Restoration', 'Greater Restoration', 'greater'], ['Invisibility', 'Greater Invisibility', 'greater'], ['Hold Person', 'Hold Monster', 'greater']] as const) {
      const [a, b] = pair(base, higher);
      expect(b.src, higher).toBe(a.src);
      expect(a.tier, base).toBeUndefined();
      expect(b.tier, higher).toBe(tier);
    }
    // A tier word on a spell whose base has no glyph marks nothing.
    expect(spellOwnSymbol('Mass Suggestion')).toBeNull();
    expect(spellOwnSymbol('Greater Fireball')).toEqual({ ...spellOwnSymbol('Fireball'), tier: 'greater' });
  });
  it('falls back to what the spell does, then to its school', () => {
    const heal = spellSymbolPick({ name: 'Prayer of Healing', school: 'Evocation', healing: '2d8+mod' });
    expect(heal.src).not.toBe(school.src);
    expect(heal.damage).toBeUndefined();
    expect(spellSymbolPick({ name: 'Own Flames', school: 'Evocation', damage: '3d6 fire' })).toEqual({ ...school, ring: KIND_RING.harms, damage: 'fire' });
    expect(spellSymbolPick({ name: 'Sample spell', school: 'Evocation', damage: '3d8 radiant' }).damage).toBe('radiant');
    expect(spellSymbolPick({ name: 'Frost Thing', school: 'Evocation', damage: '', element: 'cold' }).damage).toBe('cold');
    // Water and none are no damage type; an unknown word neither.
    expect(spellSymbolPick({ name: 'Tide', school: 'Evocation', element: 'water' })).toEqual(school);
    expect(spellSymbolPick({ name: 'Telepathic Bond', school: 'Divination' })).toEqual(spellSymbolPick('divination'));
    expect(spellSymbolPick({ name: 'Tome Spell', damage: '1d6 arcane' })).toEqual({ ...spellSymbolPick(null), ring: KIND_RING.harms });
    // Healing comes before damage; an own glyph before both.
    expect(spellSymbolPick({ name: 'X', healing: '1d4', damage: '1d4 fire' }).damage).toBeUndefined();
    expect(spellSymbolPick({ name: 'Fireball', damage: '8d6 fire' }).damage).toBeUndefined();
  });
  it('rings a spell in what it does, never in its school’s colour; an item in grey whatever its rarity', () => {
    expect(spellSymbol({ name: 'Cure Wounds', school: 'Evocation' }).ring).toBe(KIND_RING.helps);
    expect(spellSymbol({ name: 'Fireball', school: 'Evocation' }).ring).toBe(KIND_RING.harms);
    expect(spellSymbol({ name: 'Misty Step', school: 'Conjuration' }).ring).toBe(KIND_RING.plain);
    // A campaign's own spell by what it carries, an attack roll or a save too.
    expect(spellSymbol({ name: 'Own Ray', attackType: 'ranged' }).ring).toBe(KIND_RING.harms);
    expect(spellSymbol({ name: 'Own Hex', saveAbility: 'wisdom' }).ring).toBe(KIND_RING.harms);
    expect(spellSymbol({ name: 'Own Balm', healing: '1d4' }).ring).toBe(KIND_RING.helps);
    for (const bare of [null, undefined, 'necromancy']) expect(spellSymbol(bare).ring).toBe(KIND_RING.plain);
    expect(itemSymbol('ring').ring).toBe(KIND_RING.plain);
  });
});

describe('every SRD spell has a symbol on purpose', () => {
  const rows = (facts.rows as [string, number, string, string | null, string | null, string][])
    .map(([name, level, school, damage, healing, element]) => ({ name, level, school, damage, healing, element }));
  const rule = (name: string) => spellSymbolRule(rows.find((r) => r.name === name)!);
  /** The SRD spells nothing plainly fits: the plain school glyph (docs: .claude/work-1218/zielwahl/r14f/zuordnung.md). */
  const SCHOOL_GLYPH: Record<string, string[]> = {
    Abjuration: ['Dispel Evil and Good', 'Forbiddance', 'Globe of Invulnerability', 'Magic Circle', 'Protection from Poison', 'Resistance', 'Stoneskin'],
    Conjuration: ['Conjure Celestial', 'Conjure Elemental', 'Conjure Fey', 'Conjure Minor Elementals', 'Find Steed', 'Floating Disk', 'Guardian of Faith', 'Instant Summons', 'Maze', 'Planar Ally', 'Unseen Servant'],
    Divination: ['Commune', 'Divination', 'Foresight', 'Telepathic Bond'],
    Enchantment: ['Antipathy/Sympathy', 'Compulsion'],
    Evocation: ['Contingency', 'Divine Word', 'Resilient Sphere'],
    Illusion: ["Arcanist's Magic Aura", 'Creation', 'Hallucinatory Terrain', 'Hypnotic Pattern', 'Mirage Arcane', 'Mislead', 'Phantom Steed', 'Programmed Illusion', 'Project Image', 'Seeming'],
    Necromancy: ['Astral Projection', 'Eyebite', 'Magic Jar'],
    Transmutation: ['Alter Self', 'Animate Objects', 'Awaken', 'Glibness', 'Prestidigitation', 'Shillelagh', 'Spider Climb', 'Thaumaturgy'],
  };

  it('has facts for exactly the 319 SRD names', () => {
    expect(rows.map((r) => r.name).sort()).toEqual([...srdSpells.names].sort());
  });
  it('resolves every one through one rule, and only the pinned ones to the school glyph', () => {
    const school: Record<string, string[]> = {};
    const counts: Record<string, number> = {};
    for (const r of rows) {
      const symbol = spellSymbolPick(r);
      expect(symbol.src, r.name).toBeTruthy();
      const rl = spellSymbolRule(r);
      counts[rl] = (counts[rl] ?? 0) + 1;
      if (rl === 'school') (school[r.school] ??= []).push(r.name);
      else expect(Boolean(symbol.mark || symbol.damage || symbol.smite !== undefined) || symbol.src !== spellSymbolPick(r.school).src, r.name).toBe(true);
    }
    expect(school).toEqual(SCHOOL_GLYPH);
    expect(counts).toEqual({ glyph: 85, icon: 184, healing: 2, school: 48 });
  });
  it('maps only SRD names, and no name twice over an own glyph', () => {
    const srd = new Set(srdSpells.names.map((n) => n.toLowerCase()));
    for (const [name, mark] of Object.entries(SRD_SPELL_MARKS)) {
      expect(srd.has(name), name).toBe(true);
      expect(SRD_SPELL_GLYPHS[name], name).toBeUndefined();
      expect(spellMarkOf(name), name).not.toBeNull();
      if (mark.startsWith('glyph:')) expect(spellMarkOf(name)?.src, name).toBeTruthy();
    }
  });
  it('shares a mark only inside a declared family', () => {
    const owners: Record<string, string[]> = {};
    for (const [name, mark] of Object.entries(SRD_SPELL_MARKS)) (owners[mark] ??= []).push(name);
    for (const [name, glyph] of Object.entries(SRD_SPELL_GLYPHS)) (owners[`glyph:${glyph}`] ??= []).push(name);
    const family = (name: string) => Object.keys(SPELL_MARK_FAMILIES).find((f) => SPELL_MARK_FAMILIES[f].includes(name));
    for (const [mark, names] of Object.entries(owners)) {
      if (names.length > 1) expect(new Set(names.map(family)).size === 1 && family(names[0]) !== undefined, `${mark}: ${names.join(', ')}`).toBe(true);
    }
    // A family lists real SRD spells only, each with a mark of its own, and every member shares the one mark.
    const srd = new Set(srdSpells.names.map((n) => n.toLowerCase()));
    for (const [fam, names] of Object.entries(SPELL_MARK_FAMILIES)) {
      for (const n of names) expect(srd.has(n), `${fam}: ${n}`).toBe(true);
      expect(new Set(names.map((n) => SRD_SPELL_MARKS[n] ?? `glyph:${SRD_SPELL_GLYPHS[n]}`)).size, fam).toBe(1);
    }
  });
  it('shows what a spell is where its damage text is incidental', () => {
    for (const name of ['Web', 'Teleport', 'Dimension Door', 'Wish', 'Meld into Stone', 'Contact Other Plane', 'Geas', 'Dream', 'Prismatic Spray', 'Prismatic Wall', 'Storm of Vengeance', 'Symbol']) {
      expect(rule(name), name).toBe('icon');
    }
    expect(spellSymbolPick(rows.find((r) => r.name === 'Web')!).mark).toBe('state:restrained');
    // A spell outside the SRD keeps its damage type's symbol.
    expect(spellSymbolRule({ name: 'Own Frost', damage: '8d8 cold' })).toBe('damage');
    expect(spellSymbolRule({ name: 'Own Ember', element: 'fire' })).toBe('area');
    expect(rule('Prayer of Healing')).toBe('healing');
  });

  it("hands the disc a mark or a damage type as its `icon` (the one way a component symbol reaches it), a glyph or school as `src`", () => {
    const burning = spellSymbol({ name: 'Own Flames', school: 'Evocation', damage: '3d6 fire' });
    expect(burning.icon).toBeTypeOf('function');
    expect(burning).not.toHaveProperty('damage');
    expect(burning.icon).toBe(spellSymbol({ name: 'Own Flames', school: 'Evocation', damage: '3d6 fire' }).icon);
    expect(spellSymbol({ name: 'Web' }).icon).toBeTypeOf('function');
    expect(spellSymbol({ name: 'Fireball' }).icon).toBeUndefined();
    expect(spellSymbol({ name: 'Fireball' }).src).toBe(spellSymbolPick({ name: 'Fireball' }).src);
    expect(spellSymbol('Evocation')).toEqual(spellSymbolPick('Evocation'));
  });
  it('draws a family tier on any kind of symbol: Mass Suggestion is Suggestion marked Mass', () => {
    expect(spellSymbolPick({ name: 'Mass Suggestion' })).toEqual({ ...spellSymbolPick({ name: 'Suggestion' }), tier: 'mass' });
    expect(spellMarkOf('Suggestion')?.tier).toBeUndefined();
    // The dice log reads own glyphs only: a mark never reaches it.
    expect(spellOwnSymbol('Suggestion')).toBeNull();
    // A glyph file another spell uses is a src, not a mark.
    expect(spellSymbolPick({ name: 'Reincarnate' }).src).toBe(spellSymbolPick({ name: 'Raise Dead' }).src);
    expect(spellSymbolPick({ name: 'Reincarnate' }).mark).toBeUndefined();
  });
});

describe("a Library tab's source filter", () => {
  it('lists each import once, by its tag as the source pill shows it, in order', () => {
    expect(importedSourceOptions(['custom:tome', 'srd', 'custom', 'custom:ledger', 'custom:tome', 'custom:grimoire-2'])).toEqual([
      { value: 'custom:grimoire-2', label: 'GRIMOIRE-2', short: 'GRIMOIRE-2' },
      { value: 'custom:ledger', label: 'LEDGER', short: 'LEDGER' },
      { value: 'custom:tome', label: 'TOME', short: 'TOME' },
    ]);
  });

  it('lists nothing without an import', () => {
    expect(importedSourceOptions(['srd', 'custom'])).toEqual([]);
    expect(importedSourceOptions(['custom:tome', 'custom:ledger'], new Map([['custom:tome', 'Tome of Tests'], ['custom:ledger', null]]))).toEqual([
      { value: 'custom:ledger', label: 'LEDGER', short: 'LEDGER' }, { value: 'custom:tome', label: 'Tome of Tests', short: 'TOME' },
    ]);
  });

  it("names the choice in a narrow row's short word: Source for none, an import's tag, else the tab's word", () => {
    expect(['', 'campaign', 'instance', 'srd', 'imported', 'custom:tome'].map((v) => shortSourceFilter(v, SCOPE_WORDS))).toEqual([
      'Source', 'Own', 'Server', 'SRD', 'Imports', 'TOME',
    ]);
  });
});

describe('the source filter choosing several', () => {
  const titles = new Map([['custom:tol', 'Tome of Lanterns'], ['custom:wca', 'Wyrmcoil Atlas']]);
  const editions = new Map([['custom:tol', '2014'], ['custom:wca', '2024']]);
  const STATE = { label: 'State', state: true, choices: [{ value: 'hidden', label: 'Hidden', short: 'Hidden' }] };
  const groups = [...sourceGroups(['campaign', 'srd'], ['srd', 'custom:wca', 'custom:tol', 'custom:new', 'custom:tol'], titles, editions), STATE];

  it('groups the books by edition, one whose edition is not known under Books, and leaves an empty group out', () => {
    expect(groups.map((g) => [g.label, g.choices.map((c) => c.label)])).toEqual([
      ['Origin', ['Campaign', 'SRD 5.1']], ['2014 books', ['Tome of Lanterns']], ['2024 books', ['Wyrmcoil Atlas']], ['Books', ['NEW']], ['State', ['Hidden']],
    ]);
    expect(sourceGroups([], ['srd'], titles, editions)).toEqual([]);
    expect(sourceGroups([], ['custom:tol'], new Map(), new Map()).map((g) => g.label)).toEqual(['Books']);
  });

  it('adds and takes away a pick, takes a group along with its head, and clears the sources but no state with All sources', () => {
    expect(pickSource(groups, [], 'srd')).toEqual(['srd']);
    expect(pickSource(groups, ['srd', 'custom:tol'], 'srd')).toEqual(['custom:tol']);
    const origin = sourceHead(groups[0]);
    expect(pickSource(groups, ['srd', 'custom:tol'], origin)).toEqual(['srd', 'custom:tol', 'campaign']);
    expect(pickSource(groups, ['srd', 'custom:tol', 'campaign'], origin)).toEqual(['custom:tol']);
    expect(pickSource(groups, ['srd', 'hidden'], '')).toEqual(['hidden']);
    // A source no longer offered goes too.
    expect(pickSource(groups, ['custom:gone'], '')).toEqual([]);
  });

  it('lets a row through for any picked source, by its scope or as stored, and every row for none', () => {
    const srd = { source: 'srd', campaignId: null }, own = { source: 'custom', campaignId: 'c' }, server = { source: 'custom', campaignId: null }, tome = { source: 'custom:tol', campaignId: null };
    const kept = (...picks: string[]) => [srd, own, server, tome].filter((row) => fromSources(row, picks));
    expect(kept()).toHaveLength(4);
    expect(kept('srd', 'custom:tol')).toEqual([srd, tome]);
    expect(kept('campaign')).toEqual([own]);
    expect(kept('instance')).toEqual([server]);
    expect(kept('custom:nowhere')).toEqual([]);
  });
});

describe("a Library tab's sort", () => {
  const spells = [{ name: 'Mind Knot', level: 2 }, { name: 'Kindle Spark', level: 0 }, { name: 'Ember Burst', level: 3 }, { name: 'Hearth Spark', level: 0 }];
  const names = (list: Array<{ name: string }>) => list.map((e) => e.name);

  it('sorts by name A to Z', () => {
    expect(names(sortLibrary(spells, 'name', (s) => s.level))).toEqual(['Ember Burst', 'Hearth Spark', 'Kindle Spark', 'Mind Knot']);
  });

  it('sorts by level, cantrips as 0, both ways, ties by name', () => {
    expect(names(sortLibrary(spells, 'up', (s) => s.level))).toEqual(['Hearth Spark', 'Kindle Spark', 'Mind Knot', 'Ember Burst']);
    expect(names(sortLibrary(spells, 'down', (s) => s.level))).toEqual(['Ember Burst', 'Mind Knot', 'Hearth Spark', 'Kindle Spark']);
  });

  it('sorts fractional CRs as numbers and an unknown CR last, both ways', () => {
    const creatures = [{ name: 'Ogre', cr: '1' }, { name: 'Sidekick', cr: null }, { name: 'Bat', cr: '1/8' }, { name: 'Imp', cr: '1/2' }, { name: 'Wolf', cr: '1/4' }, { name: 'Rat', cr: '0' }];
    const cr = (c: { cr: string | null }) => parseChallengeRating(c.cr);
    expect(names(sortLibrary(creatures, 'up', cr))).toEqual(['Rat', 'Bat', 'Wolf', 'Imp', 'Ogre', 'Sidekick']);
    expect(names(sortLibrary(creatures, 'down', cr))).toEqual(['Ogre', 'Imp', 'Wolf', 'Bat', 'Rat', 'Sidekick']);
  });
});

describe('classSymbol', () => {
  const generic = optionSymbol('class').src;
  const SRD = ['Barbarian', 'Bard', 'Cleric', 'Druid', 'Fighter', 'Monk', 'Paladin', 'Ranger', 'Rogue', 'Sorcerer', 'Warlock', 'Wizard'];
  it('gives each SRD class a symbol of its own by name, in any case', () => {
    const srcs = SRD.map((name) => classSymbol({ name }).src);
    expect(new Set(srcs).size).toBe(12);
    SRD.forEach((name, i) => {
      expect(classSymbol({ name: name.toUpperCase() }).src).toBe(srcs[i]);
      expect(classSymbol({ name: ` ${name.toLowerCase()} `, icon: null }).src).toBe(srcs[i]);
    });
  });
  it('keeps the generic symbol for an unknown name', () => {
    for (const name of ['Homebrew Smith', 'Homebrew Tinker', '']) expect(classSymbol({ name }).src).toBe(generic);
  });
  it("prefers the row's own icon when it is a known key, and ignores an unknown one", () => {
    expect(classSymbol({ name: 'Wizard', icon: 'axe' }).src).toBe(classSymbol({ name: 'Barbarian' }).src);
    expect(classSymbol({ name: 'Homebrew Smith', icon: 'gear' }).src).not.toBe(generic);
    expect(classSymbol({ name: 'Homebrew Smith', icon: 'nope' }).src).toBe(generic);
    expect(classSymbol({ name: 'Wizard', icon: 'nope' }).src).toBe(classSymbol({ name: 'Wizard' }).src);
  });
});

describe('classPicture', () => {
  const SRD = ['Barbarian', 'Bard', 'Cleric', 'Druid', 'Fighter', 'Monk', 'Paladin', 'Ranger', 'Rogue', 'Sorcerer', 'Warlock', 'Wizard'];
  it('gives an SRD class name its symbol, in any case, whatever the source of the row', () => {
    const pictures = SRD.map((name) => classPicture({ name }));
    expect(pictures.every(Boolean)).toBe(true);
    expect(new Set(pictures).size).toBe(12);
    expect(classPicture({ name: ' WIZARD ' })).toBe(classPicture({ name: 'Wizard' }));
  });
  it('has the ink insets of every class picture (CLASS_ICON_INK)', () => {
    const files = Object.keys(import.meta.glob('../../assets/library-icons/class-*.svg'));
    expect(Object.keys(CLASS_ICON_INK).sort()).toEqual(files.map((file) => file.replace(/^.*\/class-|\.svg$/g, '')).sort());
  });
  it('gives an unknown name none, so the row shows the generic line icon', () => {
    for (const name of ['Homebrew Smith', '']) expect(classPicture({ name })).toBeUndefined();
  });
  it('prefers the row’s own icon key when it is a known one', () => {
    expect(classPicture({ name: 'Wizard', icon: 'axe' })).toBe(classPicture({ name: 'Barbarian' }));
    expect(classPicture({ name: 'Homebrew Smith', icon: 'gear' })).toBeDefined();
    expect(classPicture({ name: 'Homebrew Smith', icon: 'nope' })).toBeUndefined();
  });
});

describe("a smite's winged sword", () => {
  const spell = (name: string, damage: string | null = null) => ({ name, school: 'evocation', damage });
  const sign = (name: string, damage?: string | null) => spellSymbolPick(spell(name, damage)).smite;
  it('gives the SRD smites their own sign, whatever damage they carry', () => {
    expect(sign('Divine Smite', '2d8 radiant')).toBe('');
    expect(sign(' improved  divine smite ')).toBe('improved');
    expect(sign('Branding Smite', '2d6 radiant')).toBe('branding');
  });
  it('gives any other "... Smite" the sign of its first damage type, the plain sword without one', () => {
    expect(sign('Gloom Smite', '1d6 cold; 1d6 fire')).toBe('cold');
    expect(sign('Gloom Smite')).toBe('');
    expect(sign('Gloom Smiter', '1d6 cold')).toBeUndefined();
    expect(sign('Smite', '1d6 cold')).toBeUndefined();
  });
  it('is the same disc icon for a spell and for a name alone, in one ring per kind', () => {
    expect(spellSymbol(spell('Divine Smite')).icon).toBe(smiteIcon('Divine Smite'));
    expect(spellSymbol(spell('Branding Smite')).ring).toBe(spellSymbol(spell('Gloom Smite', '1d6 cold')).ring);
    expect(spellSymbolRule(spell('Gloom Smite', '1d6 cold'))).toBe('icon');
    expect(smiteIcon('Lay on Hands')).toBeUndefined();
    expect(smiteIcon(undefined)).toBeUndefined();
  });
});
