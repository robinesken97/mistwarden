// Added for Mistwarden on 2027-01-01.
/** What a sheet's typed-over values go back to where several books have its species, background or subclass: its own book's numbers, never another's. The books are invented. */

import { describe, expect, it } from 'vitest';
import type { CharacterOptions, SpeciesRow } from '@/types/characterOptions';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import type { DerivedAttack } from '@/utils/rules/effects/attacks';
import { attackAsWorkedOut, defaultSlots, originGivesSkill, speciesDefaults, storedBackground, storedSpecies, type SheetLibrary } from '../sheetDefaults';

const none = { abilityBonuses: [], skills: [], languages: [], proficiencies: [], traits: [] };
const species = (source: string, data: object, over: object = {}) => ({ id: source, name: 'Mossfolk', source, campaignId: null, data: { ...none, subspecies: [], ...data }, ...over }) as unknown as SpeciesRow;
const sub = (name: string, over: object = {}) => ({ ...none, name, ...over });
const library = (rows: SpeciesRow[], backgrounds: object[] = []): SheetLibrary => ({ options: { species: rows, backgrounds, feats: [] } as unknown as CharacterOptions });
const made = (race: string, ...origins: Array<[owner: string, source?: string]>) => ({
  race, featuresAndTraits: origins.map(([owner, source], i) => ({ name: `Trait ${i}`, origin: { kind: 'species', owner, ...(source && { source }) } })),
}) as unknown as FifthEditionCharacterData;

const SRD = species('srd', { speed: 30, skills: ['Nature'] });
const HOG = species('custom:hog', { speed: 35, darkvision: 60, skills: ['Arcana'] });
const OFF = species('custom:off', { speed: 20, darkvision: 120, skills: ['Stealth'] }, { unlisted: true });

describe('speciesDefaults', () => {
  it('gives the named book\'s numbers, switched off as it may be, and the SRD\'s where that is the book', () => {
    const rows = library([SRD, HOG, OFF]);
    expect(speciesDefaults(made('Mossfolk', ['Mossfolk', 'custom:off']), rows)).toEqual({ speed: 20, darkvision: 120 });
    expect(speciesDefaults(made('Mossfolk', ['Mossfolk', 'srd']), rows)).toEqual({ speed: 30, darkvision: 0 });
  });

  it('gives none where the named book is not sent, or none is named and the books differ', () => {
    expect(speciesDefaults(made('Mossfolk', ['Mossfolk', 'custom:off']), library([SRD, HOG]))).toBeUndefined();
    expect(speciesDefaults(made('Mossfolk', ['Mossfolk']), library([SRD, HOG]))).toBeUndefined();
    // A switched-off book may be the sheet's own as well.
    expect(speciesDefaults(made('Mossfolk', ['Mossfolk']), library([HOG, OFF]))).toBeUndefined();
    expect(speciesDefaults(made('Mossfolk', ['Mossfolk']), library([SRD, species('custom:same', { speed: 30 })]))).toEqual({ speed: 30, darkvision: 0 });
    // Another edition's is asked only where the campaign's own has none.
    expect(speciesDefaults(made('Mossfolk', ['Mossfolk']), library([SRD, { ...HOG, otherEdition: true }]))).toEqual({ speed: 30, darkvision: 0 });
  });

  it('takes the species and the subspecies each from its own book', () => {
    const adds = species('custom:adds', { subspecies: [sub('Dusk', { darkvision: 90 })] });
    const other = species('custom:other', { speed: 25, subspecies: [sub('Dusk', { darkvision: 30 })] });
    const rows = library([SRD, adds, other]);
    expect(speciesDefaults(made('Dusk', ['Mossfolk', 'srd'], ['Dusk', 'custom:adds']), rows)).toEqual({ speed: 30, darkvision: 90 });
    expect(speciesDefaults(made('Dusk Mossfolk', ['Mossfolk', 'custom:other'], ['Dusk', 'custom:other']), rows)).toEqual({ speed: 25, darkvision: 30 });
    expect(speciesDefaults(made('Dusk', ['Mossfolk'], ['Dusk']), rows)).toBeUndefined();
    // The book that only adds is never the species' own, also where the sheet names it for both.
    expect(speciesDefaults(made('Dusk', ['Mossfolk', 'custom:adds'], ['Dusk', 'custom:adds']), library([SRD, adds]))).toEqual({ speed: 30, darkvision: 90 });
  });
});

it('originGivesSkill: the named book\'s skills alone, of a background too', () => {
  const background = (source: string, skills: string[], over: object = {}) => ({ id: source, name: 'Hermit', source, data: { skills }, ...over });
  const rows = library([SRD, HOG, OFF], [background('custom:hog', ['Religion']), background('custom:off', ['Medicine'], { unlisted: true })]);
  const gives = (sheet: FifthEditionCharacterData, ...skills: string[]) => skills.filter((s) => originGivesSkill(sheet, s, rows));
  expect(gives(made('Mossfolk', ['Mossfolk', 'custom:off']), 'arcana', 'nature', 'stealth')).toEqual(['stealth']);
  const hermit = (source?: string) => ({ race: '', background: 'Hermit', featuresAndTraits: [{ name: 'Discovery', origin: { kind: 'background', owner: 'Hermit', ...(source && { source }) } }] }) as unknown as FifthEditionCharacterData;
  expect(gives(hermit('custom:off'), 'religion', 'medicine')).toEqual(['medicine']);
  expect(gives(hermit(), 'religion', 'medicine')).toEqual([]);
  expect(gives(hermit('custom:gone'), 'religion', 'medicine')).toEqual([]);
});

it('defaultSlots: a subclass\'s own book says whether it casts; of one not listed, or of books that differ, nothing is offered', () => {
  const levels = Array.from({ length: 20 }, () => ({ features: [] }));
  const fighter = { name: 'Fighter', source: 'srd', progression: { hitDie: 10, savingThrows: [], casterKind: 'none', subclassLevel: 3, levels } };
  const path = (source: string, casterKind?: string) => ({ id: source, name: 'Path of Moss', className: 'Fighter', source, progression: { features: [], ...(casterKind && { spellcasting: { casterKind, spellcastingAbility: 'intelligence' } }) } });
  const slots = (source: string | undefined, ...rows: object[]) => defaultSlots({
    level: 3, classes: [{ name: 'Fighter', level: 3, subclass: 'Path of Moss' }], featuresAndTraits: [{ name: 'Moss', origin: { kind: 'subclass', owner: 'Path of Moss', ...(source && { source }) } }],
  } as unknown as FifthEditionCharacterData, { classes: [fighter], subclasses: [{ ...rows[0], versions: rows.slice(1) }] } as unknown as SheetLibrary);
  const [plain, casts] = [path('custom:plain'), path('custom:casts', 'third')];
  expect(slots('custom:casts', plain, casts)?.slots[0]).toBe(2);
  expect(slots('custom:plain', plain, casts)?.slots[0] ?? 0).toBe(0);
  expect(slots('custom:gone', plain, casts)).toBeUndefined();
  expect(slots(undefined, plain, casts)).toBeUndefined();
  expect(slots(undefined, casts)?.slots[0]).toBe(2);
  expect(slots(undefined, { ...casts, name: 'Path-of-MOSS' })?.slots[0]).toBe(2);
});

describe('the species and background a sheet names', () => {
  it('are their own book\'s rows, a subspecies with the species it belongs to', () => {
    const rows = [species('srd', { subspecies: [sub('Tall')] }), species('custom:hog', { subspecies: [sub('Tall')] })];
    expect(storedSpecies(made('Tall Mossfolk', ['Mossfolk', 'custom:hog']), rows)).toEqual({ name: 'Mossfolk', id: 'custom:hog', source: 'custom:hog', subspecies: 'Tall' });
    expect(storedSpecies(made('Mossfolk', ['Mossfolk', 'srd']), rows)).toEqual({ name: 'Mossfolk', id: 'srd', source: 'srd', subspecies: undefined });
  });

  it('keep their name where the library has none such, and are nothing where the sheet names none', () => {
    expect(storedSpecies(made('Moonkin'), [SRD])).toEqual({ name: 'Moonkin' });
    expect(storedBackground({ background: 'Sailor', featuresAndTraits: [] }, [])).toEqual({ name: 'Sailor' });
    expect([storedSpecies(made(''), [SRD]), storedBackground({ background: '  ', featuresAndTraits: [] }, [])]).toEqual([null, null]);
  });
});

describe('an attack back to its worked-out numbers', () => {
  const lines = (own: string[], worked: object) => attackAsWorkedOut(
    { name: 'Blade', attackBonus: 9, damageRoll: '1d8', damageType: 'slashing', range: 5, additionalDamage: own.map((label) => ({ label, damageRoll: '1d10', damageType: 'slashing' })) },
    { name: 'Longsword', attackBonus: 5, damageRoll: '1d8 + 3', damageType: 'slashing', range: 5, properties: ['versatile'], derivedFrom: { inventoryIndex: 0 }, ...worked } as DerivedAttack,
  ).additionalDamage?.map((d) => `${d.label} ${d.damageRoll}`);
  const grip = { additionalDamage: [{ label: 'Two-handed', damageRoll: '1d10 + 3', damageType: 'slashing' }] };

  it.each(['Two-handed', 'Versatile', '2H', 'two hands'])('has one line for both hands, however the own one is called: %s', (label) => {
    expect(lines([label, 'Against giants'], grip)).toEqual(['Two-handed 1d10 + 3', 'Against giants 1d10']);
    // Held in both hands, the row itself rolls those dice.
    expect(lines([label], { damageRoll: '1d10 + 3', oneHandedDamageRoll: '1d8 + 3' })).toBeUndefined();
  });

  it('keeps an own line for both hands where the weapon has no such dice', () => {
    expect(lines(['Two-handed'], {})).toEqual(['Two-handed 1d10']);
  });
});
