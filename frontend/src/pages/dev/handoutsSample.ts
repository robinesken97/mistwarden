// Added for Mistwarden on 2026-12-23.
// The handouts of the approved sketch (leiste-neu), for the dev pages /dev/handouts and /dev/themes-table. Names: invented.

import type { CampaignDocument, GalleryPicture, PersonalNoteSummary } from '@/types';

export const PEOPLE = [['p1', 'Jonas', 'Paladin'], ['p2', 'Mira', 'Wizard'], ['p3', 'Tomasz', 'Fighter'], ['p4', 'Lukas', 'Rogue']] as const;

/** A day of this year, or a time today. */
const on = (month: number, day: number, hour = 12) => new Date(new Date().getFullYear(), month - 1, day, hour).toISOString();
const today = (hour: number, minute: number) => { const d = new Date(); d.setHours(hour, minute, 0, 0); return d.toISOString(); };

const svg = (body: string, box = '0 0 40 40') => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}" preserveAspectRatio="xMidYMid slice">${body}</svg>`)}`;
const ramp = (id: string, stops: string, x2 = 0, y2 = 1) => `<linearGradient id="${id}" x1="0" y1="0" x2="${x2}" y2="${y2}">${stops}</linearGradient>`;
const stop = (at: number, colour: string) => `<stop offset="${at}" stop-color="${colour}"/>`;
const PICTURES = {
  map: svg('<rect width="1440" height="1180" fill="#8db25c"/><path d="M-20 560C120 500 260 640 430 610S700 470 900 520 1250 700 1470 640" fill="none" stroke="#e6cf93" stroke-width="86"/><path d="M330 -20C380 160 250 300 300 460S480 760 430 1200" fill="none" stroke="#7fc3dc" stroke-width="64"/><g stroke="#7a7264" stroke-width="12"><rect x="560" y="260" width="430" height="300" fill="#eadbb0"/><rect x="930" y="330" width="260" height="270" fill="#f3e6c1"/><rect x="700" y="640" width="250" height="170" fill="#d8d2c2"/></g><g stroke="#6b4a2e" stroke-width="5"><rect x="1140" y="-10" width="210" height="120" fill="#d9764a"/><rect x="20" y="700" width="170" height="130" fill="#c9563f"/><rect x="1060" y="840" width="240" height="160" fill="#b9783f"/></g>', '0 0 1440 1180'),
  poster: svg(`${ramp('a', stop(0, '#6d5a44') + stop(1, '#3b2f25'), 0.35)}<rect width="40" height="40" fill="url(#a)"/><ellipse cx="20" cy="36" rx="13.5" ry="24" fill="#8d7656"/><circle cx="20" cy="15.2" r="7.5" fill="#b9a27c"/>`),
  mill: svg(`${ramp('a', stop(0, '#4a5468') + stop(0.48, '#4a5468') + stop(0.62, '#8a6a52') + stop(1, '#3f3327'))}<rect width="40" height="40" fill="url(#a)"/><circle cx="27.2" cy="13.6" r="5.5" fill="#e2b277"/>`),
  tower: svg(`${ramp('a', stop(0, '#4b3f63') + stop(0.6, '#2b2942') + stop(1, '#1d1c26'))}<rect width="40" height="40" fill="url(#a)"/><rect x="16" width="9" height="40" fill="#241f33"/>`),
};

const picture = (PLAYER: boolean, id: string, name: string, art: keyof typeof PICTURES, folder: string, updatedAt: string, shownToAll: boolean): GalleryPicture => ({
  id, assetId: id, name, folder, ...(PLAYER ? { shownAt: updatedAt } : { updatedAt }), shownToAll, shownTo: [], url: PICTURES[art], thumbnailUrl: PICTURES[art],
});
const document_ = (PLAYER: boolean, id: string, name: string, folder: string, linkedAt: string, extra: Partial<CampaignDocument> = {}): CampaignDocument => ({
  id, name, description: null, filename: `${id}.md`, originalName: `${id}.md`, mimeType: 'text/markdown', fileSize: 1_800,
  ...(PLAYER ? { shownAt: linkedAt } : { createdAt: linkedAt, linkedAt }),
  uploadedBy: { id: 'dm', displayName: 'Arlo' }, linkedBy: { id: 'dm', displayName: 'Arlo' }, shared: true, folder, hidden: false, canEdit: !PLAYER, ...extra,
});

const photos = (PLAYER: boolean): GalleryPicture[] => [
  picture(PLAYER, 'map', 'Harbour map', 'map', '', today(20, 5), true),
  picture(PLAYER, 'wanted', 'Wanted poster', 'poster', 'Village', on(12, 14, 14), true),
  picture(PLAYER, 'mill', 'The old mill', 'mill', 'Village', on(12, 14, 9), true),
  picture(PLAYER, 'tower', 'Ruined tower', 'tower', 'Chapel', on(11, 30, 9), false),
];
const docs = (PLAYER: boolean): CampaignDocument[] => [
  document_(PLAYER, 'letter', 'Letter from the mayor', 'Handouts/Village', today(19, 40), { hidden: true, shownTo: ['p1', 'p2'] }),
  document_(PLAYER, 'chapel', 'The Drowned Chapel', 'Handouts/Chapel', on(12, 7), { hidden: true, shownTo: [] }),
  document_(PLAYER, 'ferry', 'Ferry timetable', 'Handouts', on(11, 30, 18)),
  document_(PLAYER, 'laws', 'Harbour laws', 'Rules', on(11, 2)),
];
export const LORE: PersonalNoteSummary = { id: 'lore', title: 'The keeper’s warning', kind: 'lore', folder: 'Lore', shared: false, createdAt: on(12, 12), updatedAt: on(12, 12) };

const LONG = 'A handout name that is far too long for the narrow column and has to wrap onto a second and even a third line';
const many = (PLAYER: boolean): GalleryPicture[] => Array.from({ length: 300 }, (_, i) => picture(
  PLAYER, `m${i}`, `Sketch number ${i + 1}`, (['map', 'poster', 'mill', 'tower'] as const)[i % 4], (['', 'Village', 'Chapel'] as const)[i % 3], on(1 + (i % 11), 1 + (i % 27)), i % 2 === 0,
));

/** What the server answers the viewer: a player is Jonas. `has` reads the dev page's flags. */
export const listed = (PLAYER: boolean, has: (flag: string) => boolean) => {
  if (has('empty')) return { pictures: [] as GalleryPicture[], documents: [] as CampaignDocument[], notes: [] as PersonalNoteSummary[] };
  let pictures = has('many') ? many(PLAYER) : photos(PLAYER);
  let documents = docs(PLAYER);
  if (has('long')) {
    pictures = pictures.map((p, i) => (i % 2 === 0 ? { ...p, name: `${LONG} (${p.name})`, folder: p.folder && 'The Sunken Library of the Seven Lantern Keepers' } : p));
    documents = documents.map((d, i) => (i % 2 === 0 ? { ...d, name: `${LONG} (${d.name})` } : d));
  }
  if (!PLAYER) return { pictures, documents, notes: [LORE] };
  // As the server answers a player (Jonas): only what he sees.
  return {
    pictures: pictures.filter((p) => p.shownToAll),
    documents: documents.filter((d) => !d.hidden || d.shownTo?.includes('p1')),
    notes: [] as PersonalNoteSummary[],
  };
};
