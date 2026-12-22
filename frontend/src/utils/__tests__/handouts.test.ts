/** The Handouts list: three sources as one, newest first, folders joined by name. */
import { describe, it, expect } from 'vitest';
import {
  documentAudience, galleryFolders, groupHandouts, handoutDate, handoutLead, handoutRows, pictureAudience, viewFolder,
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
    expect(Object.fromEntries(list.map((r) => [r.id, [handoutLead(r, true), r.shownTo]]))).toEqual({
      a: ['Everyone', []], b: ['1 player', ['p1']], c: ['Hidden', []],
      d: ['Everyone', []], e: ['2 players', ['p1', 'p2']], f: ['Hidden', []],
      g: ['Everyone', []], h: ['Hidden', []], i: ['Everyone', []],
    });
    expect(list.filter((r) => ['a', 'd', 'g'].includes(r.id)).map((r) => handoutLead(r, false))).toEqual(['Picture', 'Document', 'Document']);
  });
});

describe('folders', () => {
  it('names a path without Handouts or Lore, and keeps Rules', () => {
    expect(['Handouts', 'Lore', '', 'Handouts/Act 1', 'Lore/Act 1/Arc', 'Rules', 'Rules/Combat', 'Handoutsx/a', 'Act/Lore'].map(viewFolder))
      .toEqual(['', '', '', 'Act 1', 'Act 1/Arc', 'Rules', 'Rules/Combat', 'Handoutsx/a', 'Act/Lore']);
  });

  it("joins by exact name: pictures' folders in the server's order, then the others by name, loose rows without a head", () => {
    const pictures = [picture('p1', { folder: 'Zoo' }), picture('p2', { folder: 'Act 1' }), picture('loose')];
    const list = rows({
      pictures,
      documents: [doc('loose doc'), doc('in act', { folder: 'Handouts/Act 1', linkedAt: '2026-12-09T10:00:00Z' }), doc('book', { folder: 'Rules' }), doc('ten', { folder: 'Handouts/Part 10' })],
      notes: [note('two', { folder: 'Part 2' }), note('other case', { folder: 'act 1' })],
    });
    const { loose, folders } = groupHandouts(list, galleryFolders(pictures, ['Zoo', 'Act 1']));
    expect(loose.map((r) => r.id)).toEqual(['loose', 'loose doc']);
    expect(folders.map((f) => f.name)).toEqual(['Zoo', 'Act 1', 'act 1', 'Part 2', 'Part 10', 'Rules']);
    expect(folders[1].rows.map((r) => r.id)).toEqual(['in act', 'p2']);
    expect(folders.slice(0, 3).map((f) => f.order)).toEqual([{ up: false, down: true }, { up: true, down: false }, null]);
  });
});

describe('dates', () => {
  const now = new Date(2026, 11, 22, 21, 0);
  const at = (y: number, m: number, d: number, h = 20, min = 5) => new Date(y, m, d, h, min).toISOString();

  it('says Today, with the time for a player, else the day, with the year when it is another', () => {
    expect(handoutDate(at(2026, 11, 22), false, now)).toBe('Today 20:05');
    expect(handoutDate(at(2026, 11, 22), true, now)).toBe('Today');
    expect(handoutDate(at(2026, 11, 14), false, now)).toBe('14 Dec');
    expect(handoutDate(at(2025, 11, 22), true, now)).toBe('22 Dec 2025');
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
