/** The Handouts list: three sources as one, newest first, folders joined by name. */
import { describe, it, expect } from 'vitest';
import {
  documentAudience, galleryFolders, groupHandouts, handoutDate, handoutLead, handoutRows, pictureAudience, swapFolder, timeGroups, viewFolder,
} from '../handouts';
import type { CampaignDocument, GalleryPicture, PersonalNoteSummary } from '@/types';

const picture = (id: string, extra: Partial<GalleryPicture> = {}): GalleryPicture => ({
  id, assetId: id, name: id, folder: '', shownToAll: false, shownTo: [], url: `/u/${id}`, thumbnailUrl: `/t/${id}`, updatedAt: '2026-12-01T10:00:00Z', ...extra,
});
const doc = (id: string, extra: Partial<CampaignDocument> = {}) =>
  ({ id, name: id, folder: 'Handouts', hidden: false, shared: true, linkedAt: '2026-12-01T10:00:00Z', ...extra }) as CampaignDocument;
const note = (id: string, extra: Partial<PersonalNoteSummary> = {}): PersonalNoteSummary => ({
  id, title: id, kind: 'lore', folder: null, shared: false, createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-01T10:00:00Z', ...extra,
});
const rows = (lists: Partial<Parameters<typeof handoutRows>[0]>, isGM = true) =>
  handoutRows({ pictures: [], documents: [], notes: [], ...lists }, { isGM, playerIds: ['p1', 'p2'] });

describe('handoutRows', () => {
  it('merges the three sources, newest first by their own date, equal dates by natural name', () => {
    const list = rows({
      pictures: [picture('Room 10'), picture('Room 2'), picture('new', { updatedAt: '2026-12-20T10:00:00Z' })],
      documents: [doc('letter', { linkedAt: '2026-12-10T10:00:00Z' })],
      notes: [note('tale', { updatedAt: '2026-12-15T10:00:00Z' })],
    });
    expect(list.map((r) => [r.key, r.kind])).toEqual([
      ['p:new', 'picture'], ['n:tale', 'lore'], ['d:letter', 'document'], ['p:Room 2', 'picture'], ['p:Room 10', 'picture'],
    ]);
  });

  it('dates and orders a player\'s rows by when each was shown to them, those without a date last', () => {
    const list = rows({
      // The other dates run the other way round: none of them may count.
      pictures: [picture('first', { updatedAt: '2026-12-30T10:00:00Z', shownAt: '2026-12-02T10:00:00Z' }), picture('old b', { shownAt: null })],
      documents: [doc('last', { linkedAt: '2026-12-01T10:00:00Z', shownAt: '2026-12-20T10:00:00Z' }), doc('old a', { shownAt: undefined })],
      notes: [note('middle', { fromGm: true, updatedAt: '2026-12-29T10:00:00Z', shownAt: '2026-12-11T10:00:00Z' })],
    }, false);
    expect(list.map((r) => [r.id, r.date])).toEqual([
      ['last', '2026-12-20T10:00:00Z'], ['middle', '2026-12-11T10:00:00Z'], ['first', '2026-12-02T10:00:00Z'], ['old a', null], ['old b', null],
    ]);
  });

  it("takes lore only, and a player only the GM's", () => {
    const notes = [note('mine'), note('dm', { fromGm: true }), note('private', { kind: 'note' })];
    expect(rows({ notes }, false).map((r) => r.id)).toEqual(['dm']);
    expect(rows({ notes }).map((r) => r.id)).toEqual(['dm', 'mine']);
    expect(rows({ notes }).map((r) => r.mine)).toEqual([false, true]);
  });

  it('says who sees each kind, counting only players who are still here', () => {
    const list = rows({
      pictures: [picture('a', { shownToAll: true }), picture('b', { shownTo: ['p1', 'gone'] }), picture('c', { shownTo: ['gone'] })],
      documents: [doc('d'), doc('e', { hidden: true, shownTo: ['p1', 'p2'] }), doc('f', { hidden: true, shownTo: [] })],
      notes: [note('g', { shared: true }), note('h'), note('i', { fromGm: true, shared: undefined })],
    });
    expect(Object.fromEntries(list.map((r) => [r.id, [handoutLead(r, true, (id) => id.toUpperCase()), r.shownTo]]))).toEqual({
      a: ['Everyone', []], b: ['P1', ['p1']], c: ['Hidden', []],
      d: ['Everyone', []], e: ['P1, P2', ['p1', 'p2']], f: ['Hidden', []],
      g: ['Everyone', []], h: ['Hidden', []], i: ['Everyone', []],
    });
    expect(list.filter((r) => ['a', 'd', 'g'].includes(r.id)).map((r) => handoutLead(r, false, String))).toEqual(['Picture', 'Document', 'Document']);
  });
});

describe('folders', () => {
  it('names a path without Handouts or Lore, and keeps Rules', () => {
    expect(['Handouts', 'Lore', '', 'Handouts/Act 1', 'Lore/Act 1/Arc', 'Rules', 'Rules/Combat', 'Handoutsx/a', 'Act/Lore'].map(viewFolder))
      .toEqual(['', '', '', 'Act 1', 'Act 1/Arc', 'Rules', 'Rules/Combat', 'Handoutsx/a', 'Act/Lore']);
  });

  it("joins by exact name: no folder first, then pictures' folders in the server's order, then the others by name", () => {
    const pictures = [picture('p1', { folder: 'Zoo' }), picture('p2', { folder: 'Act 1' }), picture('loose')];
    const list = rows({
      pictures,
      documents: [doc('loose doc'), doc('in act', { folder: 'Handouts/Act 1', linkedAt: '2026-12-09T10:00:00Z' }), doc('book', { folder: 'Rules' }), doc('ten', { folder: 'Handouts/Part 10' })],
      notes: [note('two', { folder: 'Part 2' }), note('other case', { folder: 'act 1' })],
    });
    const [none, ...folders] = groupHandouts(list, galleryFolders(pictures, ['Zoo', 'Act 1']));
    expect(none).toMatchObject({ name: '', title: 'No folder', order: null });
    expect(none.rows.map((r) => r.id)).toEqual(['loose', 'loose doc']);
    expect(folders.map((f) => f.name)).toEqual(['Zoo', 'Act 1', 'act 1', 'Part 2', 'Part 10', 'Rules']);
    expect(folders[1].rows.map((r) => r.id)).toEqual(['in act', 'p2']);
    expect(folders.slice(0, 3).map((f) => f.order)).toEqual([{ up: false, down: true }, { up: true, down: false }, null]);
  });

  it("puts the lore folders in the GM's stored order, the others after them by name", () => {
    const list = rows({
      documents: [doc('a', { folder: 'Handouts/Act 1' })],
      notes: [note('n1', { folder: 'Zealots' }), note('n2', { folder: 'Abbey' })],
    });
    expect(groupHandouts(list, [], ['Zealots', 'Abbey']).map((f) => f.name)).toEqual(['Zealots', 'Abbey', 'Act 1']);
    expect(groupHandouts(list, []).map((f) => f.name)).toEqual(['Abbey', 'Act 1', 'Zealots']);
  });

  it('keeps a real folder called "No folder" apart, and has no such group when everything is filed', () => {
    const named = rows({ documents: [doc('a', { folder: 'Handouts/No folder' }), doc('b')] });
    expect(groupHandouts(named, []).map((f) => [f.name, f.title])).toEqual([['', 'No folder'], ['No folder', 'No folder']]);
    expect(groupHandouts(rows({ documents: [doc('a', { folder: 'Rules' })] }), []).map((f) => f.name)).toEqual(['Rules']);
  });

  it("orders picture folders as the server does, an unknown one last, and swaps neighbours, a \"/\" in a name nesting nothing", () => {
    const pics = ['B', 'A', 'C', ''].map((folder) => picture(folder || 'loose', { folder }));
    expect(galleryFolders(pics, ['C', 'A'])).toEqual(['C', 'A', 'B']);
    expect(galleryFolders(pics, undefined)).toEqual(['A', 'B', 'C']);
    expect(swapFolder(['A/1', 'B'], 'A/1', 1)).toEqual(['B', 'A/1']);
    expect(swapFolder(['A', 'B'], 'A', -1)).toBeNull();
  });

  it('gives a player no folder of any kind, even from data that names one', () => {
    const list = rows({
      pictures: [picture('p', { folder: 'Secret' })],
      documents: [doc('d', { folder: 'Handouts/Secret' })],
      notes: [note('n', { fromGm: true, folder: 'Secret' })],
    }, false);
    expect(list.map((r) => r.folder)).toEqual(['', '', '']);
  });
});

describe('dates', () => {
  const now = new Date(2026, 11, 22, 21, 0);
  const at = (y: number, m: number, d: number, h = 20, min = 5) => new Date(y, m, d, h, min).toISOString();

  it('says Today, with the time for a player, else the day, with the year when it is another', () => {
    expect(handoutDate(at(2026, 11, 22), now)).toBe('Today 20:05');
    expect(handoutDate(at(2026, 11, 22), now, true)).toBe('20:05');
    expect(handoutDate(at(2026, 11, 14), now)).toBe('14 Dec');
    expect(handoutDate(at(2025, 11, 22), now, true)).toBe('22 Dec 2025');
  });
});

describe('timeGroups', () => {
  const at = (y: number, m: number, d: number, h = 12, min = 0) => new Date(y, m, d, h, min).toISOString();
  const groups = (dates: Record<string, string>, now: Date) =>
    timeGroups(rows({ documents: Object.entries(dates).map(([id, linkedAt]) => doc(id, { linkedAt })) }), now)
      .map((g) => [g.title, g.rows.map((r) => r.id)]);

  it('splits today from the rest of its month at local midnight, and months at their border', () => {
    expect(groups({ a: at(2026, 11, 22, 0, 0), b: at(2026, 11, 21, 23, 59), c: at(2026, 11, 1, 0, 0), d: at(2026, 10, 30, 23, 59) }, new Date(2026, 11, 22, 21)))
      .toEqual([['Today', ['a']], ['December', ['b', 'c']], ['November', ['d']]]);
  });

  it('names the year when it is another one', () => {
    expect(groups({ a: at(2027, 0, 1, 0, 0), b: at(2026, 11, 31, 23, 59), c: at(2025, 11, 5) }, new Date(2027, 0, 2)))
      .toEqual([['January', ['a']], ['December 2026', ['b']], ['December 2025', ['c']]]);
  });

  it('puts what has no date in one last group, "Earlier"', () => {
    const list = rows({
      pictures: [picture('undated', { shownAt: null }), picture('dated', { shownAt: at(2026, 11, 14) })],
      documents: [doc('undated too', { shownAt: null })],
    }, false);
    expect(timeGroups(list, new Date(2026, 11, 22)).map((g) => [g.key, g.title, g.rows.map((r) => r.id)]))
      .toEqual([['2026-12', 'December', ['dated']], ['earlier', 'Earlier', ['undated', 'undated too']]]);
  });

  it("counts a server's clock running ahead as today, and returns no empty group", () => {
    expect(groups({ a: at(2026, 11, 23, 0, 1) }, new Date(2026, 11, 22, 23, 59))).toEqual([['Today', ['a']]]);
    expect(timeGroups([])).toEqual([]);
  });

  it('keeps entries of the same time in one order, however the server sent them', () => {
    const same = [doc('x', { name: 'Same' }), doc('b'), doc('y', { name: 'Same' })];
    const order = (documents: CampaignDocument[]) => timeGroups(rows({ documents }), new Date(2026, 11, 22))[0].rows.map((r) => r.id);
    expect(order(same)).toEqual(['b', 'x', 'y']);
    expect(order([...same].reverse())).toEqual(['b', 'x', 'y']);
  });
});

describe('who sees it, as sent', () => {
  it('keeps the two shapes of the server apart', () => {
    expect(pictureAudience('everyone')).toEqual({ shownToAll: true, shownTo: [] });
    expect(pictureAudience(['p1'])).toEqual({ shownToAll: false, shownTo: ['p1'] });
    expect(pictureAudience('hidden')).toEqual({ shownToAll: false, shownTo: [] });
    expect(documentAudience('everyone')).toEqual({ hidden: false });
    expect(documentAudience(['p1'])).toEqual({ hidden: true, shownTo: ['p1'] });
    expect(documentAudience('hidden')).toEqual({ hidden: true, shownTo: [] });
  });
});
