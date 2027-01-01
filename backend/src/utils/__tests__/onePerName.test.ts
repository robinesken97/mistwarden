// Added for Mistwarden on 2027-01-01.
/** One row per name (utils/onePerName.ts), with invented books. */

import { choosesVersion, onePerName, pickedRow, type LibraryRow } from '../onePerName';

type Sub = { name: string; traits?: string[]; abilityBonuses?: unknown[]; replacesAbilityBonuses?: boolean; from?: { id: string; source: string; featureTexts: unknown } };
type Species = LibraryRow & { data: { size?: string; speed?: number; traits: string[]; subspecies: Sub[] } };
const sub = (name: string, traits: string[] = []): Sub => ({ name, traits, abilityBonuses: [] });
const species = (source: string, data: Partial<Species['data']>, over: Partial<Species> = {}): Species => ({
  id: source, name: 'Mossfolk', source, campaignId: null, description: `${source} text`, featureTexts: {}, ...over,
  data: { traits: [], subspecies: [], ...data },
});
const subs = (r: Species) => r.data.subspecies.map((s) => [s.name, s.from?.source]);

const SRD = species('srd', { size: 'Medium', speed: 30, traits: ['Roots'], subspecies: [sub('Hill Mossfolk', ['Sturdy'])] }, { featureTexts: { Roots: 'SRD roots.' } });
const FULL = species('custom:full', { size: 'Medium', speed: 30, traits: ['Roots', 'Bark'], subspecies: [sub('Hill', ['Sturdy']), sub('Bog', ['Wade'])] });
const ADDS = species('custom:adds', { subspecies: [sub('Dusk Mossfolk (Gloam)', ['Gloaming']), sub('Bog', ['Wade'])] }, { featureTexts: { Gloaming: 'You see in gloom.', Other: 'Not its.' } });

describe('onePerName', () => {
  it('makes the fullest book the base and gathers the others’ subspecies, each once and with its book', () => {
    const [row, ...rest] = onePerName([ADDS, SRD, FULL]);
    expect(rest).toEqual([]);
    expect(row.id).toBe('custom:full');
    expect(subs(row)).toEqual([['Hill', undefined], ['Bog', undefined], ['Dusk Mossfolk (Gloam)', 'custom:adds']]);
    expect(row.data.subspecies[2].from?.featureTexts).toEqual({ Gloaming: 'You see in gloom.' });
    // A row that only adds, and the SRD's beside a full book, are no versions.
    expect(row.versions).toBeUndefined();
  });

  it('keeps a row that only adds subspecies alone where no full one is listed, and the SRD’s as its base where it is', () => {
    expect(onePerName([ADDS])[0]).toBe(ADDS);
    const [row] = onePerName([ADDS, SRD]);
    expect(row.id).toBe('srd');
    expect(subs(row).map(([, from]) => from)).toEqual([undefined, 'custom:adds', 'custom:adds']);
  });

  it('takes the next fullest where the base book is switched off', () => {
    const second = species('custom:second', { size: 'Small', speed: 25, traits: ['Roots'] });
    expect(onePerName([FULL, second, SRD])[0].id).toBe('custom:full');
    expect(onePerName([second, SRD])[0]).toMatchObject({ id: 'custom:second', data: { speed: 25 } });
  });

  it('offers another full book as a version only where it says something else', () => {
    const same = species('custom:same', { ...FULL.data, traits: ['bark', 'Roots'] });
    expect(onePerName([FULL, same])).toEqual([FULL]);
    const other = species('custom:other', { size: 'Small', speed: 25, traits: ['Roots'] });
    const [row] = onePerName([other, FULL, ADDS]);
    expect(row.versions?.map((v) => v.id)).toEqual(['custom:other']);
    // The version is merged like the base: nothing another book adds is lost by choosing it.
    expect(subs(row.versions![0] as Species).map(([n]) => n).sort()).toEqual(['Bog', 'Dusk Mossfolk (Gloam)', 'Hill']);
  });

  it('makes the version an administrator shows the base, the rest joining it, and asks nobody', () => {
    const other = species('custom:other', { speed: 25, traits: ['Roots'] });
    expect(choosesVersion(onePerName([FULL, other, ADDS])[0])).toBe(true);
    const [row] = onePerName([FULL, { ...other, pinned: true }, ADDS]);
    expect(row.id).toBe('custom:other');
    expect(subs(row).map(([name]) => name)).toEqual(['Hill', 'Bog', 'Dusk Mossfolk (Gloam)']);
    expect(row.versions?.map((v) => v.id)).toEqual(['custom:full']);
    expect(choosesVersion(row)).toBe(false);
    // A row that only adds subspecies is never the base, and a campaign's own stays first.
    expect(onePerName([FULL, { ...ADDS, pinned: true }])[0].id).toBe('custom:full');
    const own = species('custom', { size: 'Medium', traits: ['House'] }, { id: 'own', campaignId: 'c1' });
    const [house] = onePerName([{ ...FULL, pinned: true }, own]);
    expect([house.id, choosesVersion(house)]).toEqual(['own', false]);
  });

  it('puts the campaign’s own row first', () => {
    const own = species('custom', { size: 'Medium', traits: ['House'] }, { id: 'own', campaignId: 'c1' });
    expect(onePerName([FULL, own])[0].id).toBe('own');
  });

  it('keeps both editions as two rows, and only the campaign’s where it prefers one', () => {
    const old = { ...FULL, edition: 'FIFTH_EDITION_2014' };
    const late = { ...species('custom:late', { traits: ['New'] }), edition: 'FIFTH_EDITION_2024' };
    expect(onePerName([old, late]).map((r) => r.id)).toEqual(['custom:full', 'custom:late']);
    expect(onePerName([old, { ...late, otherEdition: true }]).map((r) => r.id)).toEqual(['custom:full']);
    expect(onePerName([{ ...late, otherEdition: true }]).map((r) => r.id)).toEqual(['custom:late']);
  });

  it('gives a reader without the book’s texts the SRD’s, and never another book’s', () => {
    const closed = { ...FULL, description: null, featureTexts: null };
    expect(onePerName([closed, SRD])[0]).toMatchObject({ id: 'custom:full', description: 'srd text', featureTexts: { Roots: 'SRD roots.' }, textsOf: 'srd' });
    expect(onePerName([closed, ADDS])[0]).toMatchObject({ description: null, featureTexts: null });
  });

  it('merges subclasses by class and name, feats by name', () => {
    const mk = (id: string, className: string, level: number) => ({ id, name: 'Path of Moss', className, source: `custom:${id}`, progression: { features: [{ level, name: 'Moss' }] } });
    expect(onePerName([mk('a', 'Druid', 2), mk('b', 'Druid', 2), mk('c', 'Ranger', 3)]).map((r) => [r.id, r.versions])).toEqual([['a', undefined], ['c', undefined]]);
    expect(onePerName([mk('a', 'Druid', 2), mk('b', 'Druid', 6)])[0].versions?.map((v) => v.id)).toEqual(['b']);
    const feat = (id: string) => ({ id, name: 'Moss Magic', source: `custom:${id}`, data: { prerequisite: 'Mossfolk' } });
    expect(onePerName([feat('x'), feat('y'), feat('z')])).toEqual([feat('x')]);
  });
});

describe('pickedRow', () => {
  const other = species('custom:other', { size: 'Small', speed: 25, traits: ['Roots'] });
  const rows = onePerName([FULL, other, ADDS]);
  it('finds a stored choice by id, by book after a re-import, and an old one without either by its name', () => {
    expect(pickedRow(rows, { name: 'Mossfolk', id: 'custom:other' })?.id).toBe('custom:other');
    expect(pickedRow(rows, { name: 'mossfolk', id: 'gone', source: 'custom:other' })?.id).toBe('custom:other');
    expect(pickedRow(rows, { name: 'Mossfolk', id: 'custom:adds' })?.id).toBe('custom:full');
    expect(pickedRow(rows, { name: 'Nobody' })).toBeUndefined();
    expect(pickedRow(rows, null)).toBeUndefined();
  });
});
