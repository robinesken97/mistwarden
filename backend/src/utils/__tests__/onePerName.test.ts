// Added for Mistwarden on 2027-01-01.
/** One row per name (utils/onePerName.ts), with invented books. */

import { choosesVersion, onePerName, pickedRow, rowVersions, sameName, type LibraryRow } from '../onePerName';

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
    // A row that only adds is no version; the SRD's that differs is one, for the owner to choose.
    expect(row.versions?.map((v) => v.id)).toEqual(['srd']);
    expect(onePerName([ADDS, { ...SRD, pinned: true }, FULL])[0]).toMatchObject({ id: 'srd', versions: [{ id: 'custom:full' }] });
    expect(onePerName([{ ...SRD, data: FULL.data }, FULL])[0].versions).toBeUndefined();
  });

  it('keeps a row that only adds subspecies alone where no full one is listed, and the SRD’s as its base where it is', () => {
    expect(onePerName([ADDS])[0]).toBe(ADDS);
    const [row] = onePerName([ADDS, SRD]);
    expect(row.id).toBe('srd');
    expect(subs(row).map(([, from]) => from)).toEqual([undefined, 'custom:adds', 'custom:adds']);
  });

  it('shows a book before the SRD where both say as much, also for a row stored without a list of subspecies', () => {
    const { subspecies: _none, ...bare } = SRD.data;
    const srd = { ...SRD, data: bare as Species['data'] };
    expect(onePerName([srd, species('custom:same', { ...bare, traits: ['Roots'] })]).map((r) => r.id)).toEqual(['custom:same']);
    expect(onePerName([{ ...srd, data: {} as Species['data'] }, FULL])[0].id).toBe('custom:full');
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
    // Sent as its own book has it; read, it is merged like the base: nothing another book adds is lost by choosing it.
    expect(row.versions).toEqual([other]);
    const [, version] = rowVersions<Species>(JSON.parse(JSON.stringify(row)));
    expect(subs(version).map(([n]) => n).sort()).toEqual(['Bog', 'Dusk Mossfolk (Gloam)', 'Hill']);
  });

  it('asks a person for the book only where the administrator leaves it to the players', () => {
    const other = species('custom:other', { speed: 25, traits: ['Roots'] });
    expect(choosesVersion(onePerName([FULL, other, ADDS])[0])).toBe(false);
    const open = [FULL, other, ADDS].map((r) => ({ ...r, playersChoose: true as const }));
    expect(onePerName(open)[0].id).toBe('custom:full');
    expect(choosesVersion(onePerName(open)[0])).toBe(true);
    // Nothing to choose where the books agree.
    expect(choosesVersion(onePerName([open[0], open[2]])[0])).toBe(false);
  });

  it('starts from what players get where a DM only row of the name is there, which only the DM is sent and may choose', () => {
    const sparse = species('custom:sparse', { size: 'Small', speed: 25, traits: ['Roots'] });
    const secret = { ...FULL, dmOnly: true };
    const [row, ...more] = onePerName([secret, sparse]);
    expect([more, row.source, row.versions?.map((v) => v.source), choosesVersion(row)]).toEqual([[], 'custom:sparse', ['custom:full'], true]);
    // Shown to the players it is a book like any other.
    const [shown] = onePerName([{ ...secret, shownToPlayers: true }, sparse]);
    expect([shown.source, choosesVersion(shown)]).toEqual(['custom:full', false]);
  });

  it('makes the version an administrator shows the base, the rest joining it, and asks nobody', () => {
    const other = species('custom:other', { speed: 25, traits: ['Roots'] });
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

  it('puts the campaign’s own row first, over an administrator’s book too, for every kind', () => {
    const own = species('custom', { size: 'Medium', traits: ['House'] }, { id: 'own', campaignId: 'c1' });
    expect(onePerName([FULL, own])[0].id).toBe('own');
    const feat = (id: string, prerequisite: string, over: Partial<LibraryRow> = {}): LibraryRow => ({ id, name: 'Moss Magic', source: `custom:${id}`, campaignId: null, data: { prerequisite }, ...over });
    const [row] = onePerName([feat('x', 'Mossfolk', { pinned: true }), feat('y', 'Level 4'), feat('home', 'None', { source: 'custom', campaignId: 'c1' })]);
    expect(row.id).toBe('home');
    expect(row.versions?.map((v) => v.id).sort()).toEqual(['x', 'y']);
    const path = (id: string, level: number, over: Partial<LibraryRow> = {}): LibraryRow => ({ id, name: 'Path of Moss', className: 'Druid', source: `custom:${id}`, campaignId: null, progression: { features: [{ level, name: 'Moss' }] }, ...over });
    expect(onePerName([path('a', 2, { pinned: true }), path('home', 3, { source: 'custom', campaignId: 'c1' })])[0].id).toBe('home');
  });

  it('never hides the campaign’s own row behind a book’s, however little it holds', () => {
    const own = (data: Partial<Species['data']>) => species('custom', data, { id: 'own', campaignId: 'c1' });
    for (const data of [{}, { traits: ['House'] }, { speed: 40 }]) {
      const [row] = onePerName([{ ...FULL, pinned: true }, own(data), SRD]);
      expect(row).toMatchObject({ id: 'own', description: 'custom text', data: { traits: data.traits ?? [] }, versions: [{ id: 'custom:full' }, { id: 'srd' }] });
    }
    // One that says nothing but subspecies joins the book's: they stand in its list.
    const [row] = onePerName([FULL, own({ subspecies: [sub('Attic', ['Dust'])] })]);
    expect([row.id, subs(row).at(-1)]).toEqual(['custom:full', ['Attic', 'custom']]);
  });

  it('sends each book’s subspecies and texts once, however many books tell the name', () => {
    const book = (i: number) => species(`custom:b${i}`, { size: 'Medium', speed: 20 + i, traits: ['Roots'], subspecies: [sub(`Kin ${i}`, [`Gift ${i}`])] }, { featureTexts: { [`Gift ${i}`]: `Text ${i}.` } });
    const [row] = onePerName(Array.from({ length: 12 }, (_, i) => book(i)));
    expect(row.versions).toHaveLength(11);
    // Once in the base's list, and once in its own book's row.
    expect(JSON.stringify(row).match(/Text 5\./g)).toHaveLength(2);
    expect(rowVersions<Species>(row).every((v) => v.data.subspecies.length === 12)).toBe(true);
  });

  it('takes one stray trait for no species of its own: what a player needs decides', () => {
    const stray = species('custom:a-stray', { traits: ['Gloaming'], subspecies: ['Dusk', 'Dawn', 'Noon', 'Night'].map((n) => sub(n, ['A', 'B', 'C'])) });
    // Beside the SRD's alone, which an other book's full row would be shown before.
    const [row] = onePerName([stray, SRD]);
    expect(row.id).toBe('srd');
    expect(row.versions).toBeUndefined();
    expect(subs(row).map(([name]) => name)).toEqual(['Hill Mossfolk', 'Dusk', 'Dawn', 'Noon', 'Night']);
    expect(onePerName([stray, FULL])[0]).toMatchObject({ id: 'custom:full' });
    // Alone it is what there is; and a book that lacks the speed is less full than one that has it.
    expect(onePerName([stray])[0]).toBe(stray);
    const slow = species('custom:slow', { size: 'Medium', traits: ['Roots', 'Bark', 'Leaf', 'Twig'] });
    expect(onePerName([slow, FULL])[0].id).toBe('custom:full');
  });

  it('drops nothing silently: two books’ different subspecies of one name, or two rows without traits, are versions', () => {
    const late = species('custom:late', { subspecies: [sub('Bog', ['Wade', 'Swim'])] }, { featureTexts: { Swim: 'You swim.' } });
    const [row] = onePerName([FULL, late]);
    expect(row.data.subspecies.find((s) => s.name === 'Bog')?.traits).toEqual(['Wade']);
    const [, version] = rowVersions<Species>(row);
    // The same one each time, for what compares by identity.
    expect(rowVersions<Species>(row)[1]).toBe(version);
    expect(pickedRow<Species>([row], { name: 'Mossfolk', source: 'custom:late' })).toBe(version);
    // The species as the fullest book has it, with that book's subspecies and its text.
    expect(version).toMatchObject({ id: 'custom:late', source: 'custom:late', textsOf: 'custom:full', data: { size: 'Medium', speed: 30, traits: ['Roots', 'Bark'] } });
    expect(version.data.subspecies.map((s) => [s.name, s.traits, s.from?.source])).toEqual([['Hill', ['Sturdy'], 'custom:full'], ['Bog', ['Wade', 'Swim'], 'custom:late']]);
    expect(version.data.subspecies[1].from?.featureTexts).toEqual({ Swim: 'You swim.' });
    // The administrator's pick of it holds.
    expect(onePerName([FULL, { ...late, pinned: true }])[0]).toMatchObject({ id: 'custom:late', versions: [{ id: 'custom:full' }] });
    // Two that only add: the second's Bog is its own version, not a third time the same.
    expect(onePerName([FULL, late, { ...late, id: 'again', source: 'custom:later' }])[0].versions).toHaveLength(1);
    const [a, b] = [species('custom:a', { size: 'Small', speed: 30 }), species('custom:b', { size: 'Small', speed: 25 })];
    expect(onePerName([a, b])[0]).toMatchObject({ id: 'custom:a', versions: [{ id: 'custom:b' }] });
  });

  it('compares deeply nested data without reading it again at every level', () => {
    let reads = 0;
    const leaf = { get deep() { reads += 1; return 'x'; } };
    const nest = (v: unknown): unknown => ({ a: { a: { a: { a: { a: { a: v } } } } } });
    const deep = (id: string, v: unknown): LibraryRow => ({ id, name: 'Deep', source: `custom:${id}`, data: { nest: nest(v) } });
    onePerName([deep('a', leaf), deep('b', { deep: 'y' })]);
    expect(reads).toBeLessThan(10);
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

  it('keeps a second row of the name in one book as an entry of its own where it says something else', () => {
    const own = (id: string, speed: number) => species('custom', { size: 'Medium', speed, traits: ['Roots'] }, { id, campaignId: 'c1' });
    const rows = onePerName([own('one', 30), own('two', 25), own('again', 30), FULL]);
    expect(rows.map((r) => [r.id, r.versions?.map((v) => v.id)])).toEqual([['one', ['custom:full']], ['two', undefined]]);
    expect(pickedRow(rows, { name: 'Mossfolk', id: 'two', source: 'custom' })?.data.speed).toBe(25);
  });

  it('merges subclasses by class and name, feats by name', () => {
    const mk = (id: string, className: string, level: number) => ({ id, name: 'Path of Moss', className, source: `custom:${id}`, progression: { features: [{ level, name: 'Moss' }] } });
    expect(onePerName([mk('a', 'Druid', 2), mk('b', 'Druid', 2), mk('c', 'Ranger', 3)]).map((r) => [r.id, r.versions])).toEqual([['a', undefined], ['c', undefined]]);
    expect(onePerName([mk('a', 'Druid', 2), mk('b', 'Druid', 6)])[0].versions?.map((v) => v.id)).toEqual(['b']);
    const feat = (id: string) => ({ id, name: 'Moss Magic', source: `custom:${id}`, data: { prerequisite: 'Mossfolk' } });
    expect(onePerName([feat('x'), feat('y'), feat('z')])).toEqual([feat('x')]);
  });
});

describe('sameName', () => {
  it('takes two names for one as the merge does: case and punctuation aside', () => {
    expect(sameName('Path of the Moss-Walker', 'path of the moss walker ')).toBe(true);
    expect(onePerName([FULL, { ...SRD, name: 'Moss-folk' }])).toHaveLength(2);
    expect(sameName('Mossfolk', 'Moss-folk')).toBe(false);
    expect([sameName('', ''), sameName(undefined, 'Moss')]).toEqual([false, false]);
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
