// Added for Mistwarden on 2026-12-12.
import { describe, it, expect } from 'vitest';
import { readdirSync } from 'node:fs';
import { choiceSymbol, FEAT_ICONS, featKind, optionIconKey, optionSymbol, optionRing, ORIGIN_INK, originSymbol, SRD_SPECIES_NAMES } from '../optionIcons';
import { spellSymbol } from '../libraryRowContent';
import { optionSymbolOfFeature } from '@/components/character-sheets/fifth-edition/components/FeatureGroups';
import type { ChoiceView } from '../rules/effects';
import type { FeatureEntry } from '../featureEntries';
import { SRD_CHOICE_FEATURES } from '../rules/effects/srdFeatures.choices';
import { KIND_RING } from '../spellKinds';

describe('optionIconKey', () => {
  it('finds each SRD species by name', () => {
    for (const name of SRD_SPECIES_NAMES) expect(optionIconKey('species', name)).toBe(`species:${name}`);
  });

  it('ignores case, spacing and a space for the hyphen', () => {
    expect(optionIconKey('species', ' ELF ')).toBe('species:elf');
    expect(optionIconKey('species', 'Half Elf')).toBe('species:half-elf');
  });

  it('gives an SRD subrace its species’ icon', () => {
    expect(['High Elf', 'Hill Dwarf', 'Lightfoot Halfling', 'Rock Gnome'].map((name) => optionIconKey('species', name)))
      .toEqual(['species:elf', 'species:dwarf', 'species:halfling', 'species:gnome']);
    expect(optionIconKey('species', 'Half-Elf')).toBe('species:half-elf');
    expect(optionIconKey('species', 'Moss Elf')).toBe('species');
  });

  it('gives any other name the tab’s generic icon', () => {
    expect(optionIconKey('species', 'Moss Folk')).toBe('species');
    expect(optionIconKey('species', '')).toBe('species');
  });

  it('gives the other tabs their generic icon, a class too (its symbol is a picture, classPicture)', () => {
    for (const kind of ['class', 'background', 'feat', 'condition'] as const) expect(optionIconKey(kind, 'Wizard')).toBe(kind);
  });

  it('rings every tab grey but a condition, which says what it does', () => {
    for (const kind of ['species', 'class', 'background', 'feat'] as const) expect(optionRing(kind, 'Poisoned')).toBe(KIND_RING.plain);
    expect(optionRing('condition', 'Poisoned')).toBe(KIND_RING.harms);
    expect(optionRing('condition', 'Invisible')).toBe(KIND_RING.plain);
  });
});

describe('featKind', () => {
  const kind = (description: string) => featKind({ name: 'Invented Feat', description });

  it('reads each kind from the words of the text', () => {
    expect(kind('You can pin a creature you are grappling.')).toBe('body');
    expect(kind('Your unarmed strikes hit harder.')).toBe('body');
    expect(kind('You learn one cantrip.')).toBe('magic');
    expect(kind('A shield protects you better.')).toBe('armour');
    expect(kind('You handle a weapon of your choice.')).toBe('weapon');
    expect(kind('You may roll again once per day.')).toBe('luck');
    expect(kind('Your speed rises by 10 feet.')).toBe('movement');
    expect(kind('You gain one tool proficiency.')).toBe('skill');
  });

  it('takes Grappler for the body, though it names attacks too', () => {
    expect(featKind({ name: 'Grappler', data: { prerequisite: 'Strength 13 or higher' }, description: 'You have advantage on attack rolls against a creature you are grappling.' })).toBe('body');
  });

  it('reads the prerequisite and the features’ texts, not the name', () => {
    expect(featKind({ name: 'Invented', data: { prerequisite: 'The ability to cast at least one spell' } })).toBe('magic');
    expect(featKind({ name: 'Invented', featureTexts: { Stride: 'Difficult terrain costs you no extra movement.' } })).toBe('movement');
    expect(featKind({ name: 'Weapon Master' })).toBe('other');
  });

  it('matches whole word starts only', () => {
    expect(kind('A stool wobbles and you pluck a string.')).toBe('other');
  });

  it('falls back to the raised scores, and says nothing where they are mixed', () => {
    const raising = (...from: string[]) => featKind({ name: 'Invented', data: { abilityBonus: { from, value: 1 } } });
    expect(raising('intelligence', 'charisma')).toBe('mind');
    expect(raising('constitution')).toBe('body');
    expect(raising('strength', 'wisdom')).toBe('other');
    expect(featKind({ name: 'Invented' })).toBe('other');
  });

  it('lets the picked symbol win, and ignores an unknown one', () => {
    expect(featKind({ name: 'Grappler', icon: 'luck', description: 'grappling' })).toBe('luck');
    expect(featKind({ name: 'Grappler', icon: 'nope', description: 'grappling' })).toBe('body');
  });
});

describe('originSymbol', () => {
  const src = (kind: 'species' | 'feat', name: string, icon?: string) => originSymbol(kind, { name, icon }).src;

  it('gives each SRD species, each feat kind and the fallbacks a drawing of their own', () => {
    const species = [...SRD_SPECIES_NAMES, 'Moss Folk'].map((name) => src('species', name));
    const feats = FEAT_ICONS.map((icon) => src('feat', 'Invented', icon));
    expect(species.every(Boolean) && feats.every(Boolean)).toBe(true);
    expect(new Set([...species, ...feats]).size).toBe(species.length + feats.length);
  });

  it('draws a subrace as its species, and a picked species symbol instead of the name’s', () => {
    expect(src('species', 'High Elf')).toBe(src('species', 'Elf'));
    expect(src('species', 'Moss Folk', 'gnome')).toBe(src('species', 'Gnome'));
    expect(src('species', 'Moss Folk', 'nope')).toBe(src('species', 'Stone Folk'));
  });

  it('has the ink insets of every species and feat drawing', () => {
    const files = Object.keys(import.meta.glob('../../assets/library-icons/{species,feat}-*.svg')).map((file) => file.slice(file.lastIndexOf('/') + 1, -'.svg'.length));
    expect(files).toHaveLength(14);
    for (const name of [...files, 'item-weapon', 'item-armor', 'spell', 'option-feat', 'option-species']) expect(ORIGIN_INK[name], name).toBeDefined();
  });
});

describe('choiceSymbol', () => {
  it('shows the class’s symbol for any option of its feature, the generic class symbol for a class with none', () => {
    expect(choiceSymbol('warlock', 'class:warlock:eldritch invocations', 'Homebrew Invocation').src).toBe(choiceSymbol('Warlock').src);
    expect(choiceSymbol('warlock').src).not.toBe(choiceSymbol('homebrew class').src);
    expect(choiceSymbol(undefined).src).toBe(choiceSymbol('homebrew class').src);
  });
});

// The Hunter's options have no drawing of their own yet: they show the ranger's symbol until candidates are picked.
/** Every option of every SRD choice with a drawing, once per feature name and option ("fighting style:archery"): the Paladin's and the Ranger's lists are the Fighter's. */
const SRD_OPTIONS = [...new Map(Object.entries(SRD_CHOICE_FEATURES).flatMap(([key, m]) => (m.choice && !key.startsWith('subclass:hunter:') ? m.choice.options.map((o) => [`${key.slice(key.lastIndexOf(':') + 1).replace('additional ', '').replace('dragon ancestor', 'draconic ancestry').replace('circle spells', 'natural explorer')}:${o.name}`, { key, name: o.name }] as const) : [])))];

describe('option symbols', () => {
  const library = readdirSync(`${__dirname}/../../assets/library-icons`);

  it('gives each of the 80 SRD options a symbol of its own, none the same as another', () => {
    expect(SRD_OPTIONS).toHaveLength(80);
    const looks = SRD_OPTIONS.map(([, { key, name }]) => {
      const s = optionSymbol(key, name);
      expect(s, `${key} ${name}`).toBeDefined();
      expect(!!(s!.src || s!.icon || s!.damage), `${key} ${name} draws nothing`).toBe(true);
      return [s!.src, s!.icon?.displayName, s!.damage, s!.ring].join('|');
    });
    expect(new Set(looks).size).toBe(80);
  });

  it('draws every choice file of the library folder, once, and no picture that is not there', () => {
    // A small file is inlined by the build (a data URL), so the files are counted, not matched by name.
    const schools = new Set(['conjuration', 'enchantment', 'divination'].map((school) => spellSymbol(school).src));
    const drawn = new Set(SRD_OPTIONS.map(([, { key, name }]) => optionSymbol(key, name)!.src).filter((src): src is string => !!src && !schools.has(src)));
    const files = library.filter((f) => /^choice-/.test(f));
    expect(files.length).toBeGreaterThan(50);
    // The files, and the two spell drawings (glyph-robe, glyph-imprisoned) the spell-icon set names the same.
    expect(drawn.size).toBe(files.length + 2);
    expect(library).toContain('glyph-robe.svg');
    expect(library).toContain('glyph-imprisoned.svg');
  });

  it('keeps a name to its own feature: Black, Dragons and Desert never reach another list', () => {
    expect(choiceSymbol('ranger', 'class:ranger:natural explorer', 'Desert').src).not.toBe(choiceSymbol('ranger').src);
    expect(choiceSymbol('druid', 'class:druid:circle of the land', 'Desert').src).toBe(choiceSymbol('druid').src);
    expect(choiceSymbol('ranger', 'class:ranger:favored enemy', 'Desert').src).toBe(choiceSymbol('ranger').src);
    expect(choiceSymbol('ranger', 'class:ranger:natural explorer', 'Dragons').src).toBe(choiceSymbol('ranger').src);
    expect(choiceSymbol('ranger', 'class:ranger:favored enemy', 'Black')).toEqual(choiceSymbol('ranger'));
    expect(choiceSymbol(undefined, 'species:dragonborn:draconic ancestry', 'Dragons')).toEqual(choiceSymbol(undefined));
    expect(choiceSymbol('sorcerer', 'class:sorcerer:metamagic', 'Black')).toEqual(choiceSymbol('sorcerer'));
    expect(optionSymbol(undefined, 'Archery')).toBeUndefined();
    expect(optionSymbol('class:fighter:fighting style', 'Dragons')).toBeUndefined();
  });

  it('gives an option of another name, or none, its class’s symbol', () => {
    expect(choiceSymbol('fighter', 'class:fighter:fighting style', 'Homebrew Style')).toEqual(choiceSymbol('fighter'));
    expect(choiceSymbol('fighter', 'class:fighter:fighting style', 'constructor')).toEqual(choiceSymbol('fighter'));
    expect(choiceSymbol('fighter', 'class:fighter:fighting style')).toEqual(choiceSymbol('fighter'));
    expect(choiceSymbol('fighter', undefined, 'Archery')).toEqual(choiceSymbol('fighter'));
  });

  it('reads a fighting style by its feature, the Champion’s second one and every class’s alike', () => {
    const archery = optionSymbol('class:fighter:fighting style', 'archery');
    expect(archery?.src).toBeTruthy();
    for (const key of ['class:ranger:fighting style', 'class:paladin:fighting style', 'subclass:champion:additional fighting style']) expect(optionSymbol(key, 'Archery')).toEqual(archery);
  });

  it('draws every option in the grey ring of a class feature, a spell’s glyph too', () => {
    const INV = 'class:warlock:eldritch invocations';
    for (const name of ['Minions of Chaos', 'Armor of Shadows', 'Eldritch Spear']) expect(optionSymbol(INV, name)?.ring, name).toBe(KIND_RING.plain);
    expect(choiceSymbol('warlock').ring).toBe(KIND_RING.plain);
  });

  it('draws a dragon as its damage symbol on a disc in its colour, dark on the light ones', () => {
    const dragon = (name: string) => optionSymbol('species:dragonborn:draconic ancestry', name)!;
    expect(dragon('Red').damage).toBe('fire');
    expect(dragon('Silver').damage).toBe('cold');
    expect(dragon('Bronze').damage).toBe('lightning');
    expect(dragon('White').tint?.ink).toBe('#15141c');
    expect(dragon('Black').tint?.ink).toBe('#fff');
    expect(optionSymbol('subclass:draconic bloodline:dragon ancestor', 'Red')).toEqual(dragon('Red'));
    expect(choiceSymbol('sorcerer', 'subclass:draconic bloodline:dragon ancestor', 'Red').src).toBe(choiceSymbol('sorcerer').src);
  });

  it('shows the sheet row of an option, and of a choice of one with its one pick named, with that option’s symbol', () => {
    const view = (feature: string, name: string, count: number, picked: string[]): ChoiceView => ({
      feature, name, classLevel: 1, count, picked: picked.map((n) => ({ option: n.toLowerCase(), name: n })), open: Math.max(0, count - picked.length), over: 0, options: [],
    });
    const list = [
      view('species:dragonborn:draconic ancestry', 'Draconic Ancestry', 1, ['Red']),
      view('class:ranger:favored enemy', 'Favored Enemy', 2, ['Beasts']),
      view('class:fighter:fighting style', 'Fighting Style', 1, ['Archery']),
    ];
    const row = (name: string): FeatureEntry => ({ name, description: '' });
    expect(optionSymbolOfFeature(list, row('Draconic Ancestry (Red)'))?.damage).toBe('fire');
    expect(optionSymbolOfFeature(list, row('Draconic Ancestry (Blue)'))).toBeUndefined();
    expect(optionSymbolOfFeature(list, row('Favored Enemy (Beasts)'))).toBeUndefined();
    expect(optionSymbolOfFeature(list, row('Fighting Style: Archery'))).toEqual(optionSymbol('class:fighter:fighting style', 'archery'));
    expect(optionSymbolOfFeature(list, row('Fighting Style'))).toBeUndefined();
    expect(optionSymbolOfFeature(list, row('Homebrew feature'))).toBeUndefined();
  });
});
