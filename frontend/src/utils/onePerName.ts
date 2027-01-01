// Added for Mistwarden on 2027-01-01.
/**
 * One row per name for the lists a person chooses from: species, backgrounds,
 * feats and subclasses. The same file in backend/src/utils and
 * frontend/src/utils (keepInStep.test.ts).
 *
 * Of the rows of one name (and class) that the campaign lists in its edition,
 * the base is the fullest one: the campaign's own row first, then the one that
 * has the most of what a player needs, then a book's before the SRD's. The
 * subspecies of every other row join the base's list (the same one once, the
 * base's wins), each remembering its own book and texts. Another full book
 * whose data really differs stays reachable as a version of the entry, and so
 * does a book that tells a subspecies differently; an identical row, one that
 * only adds subspecies, and the SRD's beside a fuller book are no versions.
 * An administrator's book for the name (`pinned`) changes which version stands
 * first, never what the versions are, and never goes before the campaign's own.
 *
 * Call it after the source filter: a book switched off then adds nothing, and
 * the next fullest row is the base.
 */

export interface LibraryRow {
  id: string;
  name: string;
  /** "srd", "custom", or "custom:<tag>" for a book's. */
  source: string;
  campaignId?: string | null;
  className?: string;
  /** The book's edition: two editions of a name stay two rows. */
  edition?: string;
  /** Not of the edition the campaign prefers: left out where a row of the name is. */
  otherEdition?: boolean;
  /** The book an administrator shows for this name (Administration, Library) in place of the fullest. */
  pinned?: boolean;
  /** The administrator leaves the book to the players. */
  playersChoose?: boolean;
  data?: unknown;
  progression?: unknown;
  icon?: string | null;
  description?: string | null;
  featureTexts?: unknown;
  shorts?: unknown;
  /** The source whose texts these are, where they are not the row's own: "srd" where this reader has no right to the book's. */
  textsOf?: string;
}

/** A merged row; `versions`: the other books' rows of this name whose data differs, each merged as the row itself is. */
export type OnePerName<T> = T & { versions?: T[] };

interface Sub { name: string; traits?: unknown; from?: unknown }

const record = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const words = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** The rows of one key are one name (of one class): case and punctuation aside. */
export const nameKey = (r: Pick<LibraryRow, 'name' | 'className'>) => `${words(r.className ?? '')}\n${words(r.name)}`;
const subsOf = (r: LibraryRow): Sub[] => {
  const list = record(r.data).subspecies;
  return Array.isArray(list) ? (list as Sub[]) : [];
};
const ownData = (r: LibraryRow) => {
  const { subspecies: _subspecies, ...own } = record(r.data ?? r.progression);
  return own;
};

/** What an administrator's choice of a book for a name is stored under: no row's id, so it outlives a re-import. */
export const shownKey = (kind: string, r: Pick<LibraryRow, 'name' | 'className' | 'edition'>): string => [kind, words(r.className ?? ''), words(r.name), r.edition ?? ''].join('|');

/** A value without what does not count as a difference: case, punctuation, the order of a list, empty fields. */
function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).filter(Boolean).sort().join()}]`.replace(/^\[\]$/, '');
  if (v && typeof v === 'object') {
    const fields = Object.entries(v).map(([key, value]) => [key, key === 'from' ? '' : canonical(value)]).filter(([, value]) => value).map((f) => f.join(':')).sort();
    return fields.length ? `{${fields.join()}}` : '';
  }
  if (typeof v === 'string') return words(v);
  return v ? String(v) : '';
}

/** How many values a row's data holds. */
const fullness = (v: unknown): number => (v && typeof v === 'object' ? Object.values(v).reduce<number>((n, x) => n + fullness(x), 0) : v ? 1 : 0);

/** How much of what a player needs of a species a row has: size, speed, ability bonuses, traits. Every other kind's row stands for itself. */
function needs(r: LibraryRow): number {
  const { size, speed, traits, abilityBonuses, abilityChoices, flexibleAbilities, subspecies } = record(r.data);
  if (!Array.isArray(subspecies)) return 4;
  const some = (v: unknown) => Array.isArray(v) && v.length > 0;
  return [size, speed, some(traits), some(abilityBonuses) || abilityChoices || flexibleAbilities].filter(Boolean).length;
}

/** The fullest first. `full`: a row that has one stray trait, or nothing, only adds subspecies, unless no other of the name has more. */
function fullestFirst<T extends LibraryRow>(rows: T[]): Array<{ row: T; full: boolean }> {
  const enough = Math.min(2, Math.max(...rows.map(needs)));
  return rows.map((row) => {
    const full = needs(row) >= enough;
    return { row, full, rank: [full ? 1 : 0, row.campaignId ? 1 : 0, needs(row), row.source === 'srd' ? 0 : 1, fullness(ownData(row)), fullness(row.data)] };
  }).sort((a, b) => b.rank.map((n, i) => n - a.rank[i]).find((d) => d !== 0) ?? 0);
}

/** "Lightfoot Halfling" and "Lightfoot" are one subspecies of Halfling, "Dark Elf (Drow)" and "Drow" one of Elf. */
function sameSubspecies(species: string, a: string, b: string): boolean {
  const own = words(species);
  const bare = (s: string) => ` ${words(s)} `.replace(` ${own} `, ' ').trim() || words(s);
  const inner = (s: string) => /\(([^()]+)\)\s*$/.exec(s)?.[1];
  const names = (s: string) => [bare(s), ...(inner(s) ? [bare(inner(s)!)] : [])];
  return names(a).includes(bare(b)) || names(b).includes(bare(a));
}

/** The row a subspecies came from: its book, and the texts of that subspecies alone. */
function fromRow(row: LibraryRow, sub: Sub) {
  const { id, name, source, campaignId, edition } = row;
  const traits = (Array.isArray(sub.traits) ? sub.traits : []).filter((t): t is string => typeof t === 'string');
  const wanted = [sub.name, ...traits].map(words);
  // A heading and a trait may differ in length ("Fey Step", "Fey Step (Recharge)"), as levelUp.ts featureText reads them.
  const mine = (texts: unknown) => (texts && typeof texts === 'object'
    ? Object.fromEntries(Object.entries(texts).filter(([heading]) => wanted.some((w) => words(heading).startsWith(w) || w.startsWith(words(heading)))))
    : null);
  return { id, name, source, campaignId, ...(edition && { edition }), featureTexts: mine(row.featureTexts), shorts: mine(row.shorts) };
}

function combine<T extends LibraryRow>(base: T, group: T[]): T {
  const others = group.filter((r) => r !== base);
  const subspecies = [...subsOf(base)];
  for (const other of others) {
    for (const sub of subsOf(other)) {
      if (!subspecies.some((s) => sameSubspecies(base.name, s.name, sub.name))) subspecies.push({ ...sub, from: fromRow(other, sub) });
    }
  }
  const icon = base.icon ?? others.find((r) => r.icon)?.icon;
  // A reader without a book's texts still gets the SRD's of that name.
  const srd = base.featureTexts === null && base.description === null ? others.find((r) => r.source === 'srd') : undefined;
  return {
    ...base,
    ...(icon && { icon }),
    ...(srd && { description: srd.description, featureTexts: srd.featureTexts, shorts: srd.shorts, textsOf: 'srd' }),
    ...(subspecies.length > subsOf(base).length && { data: { ...record(base.data), subspecies } }),
  };
}

/** Whether `a` has a subspecies of `b`'s with other data. */
const subsDiffer = (a: LibraryRow, b: LibraryRow): boolean => subsOf(a).some((s) => {
  const other = subsOf(b).find((x) => sameSubspecies(a.name, s.name, x.name));
  return !!other && canonical({ ...s, name: '' }) !== canonical({ ...other, name: '' });
});

/** The entry as a row that only adds tells it: its own subspecies where both have them, the rest the entry's, each naming its book. The texts are the entry's. */
function withSubspeciesOf<T extends LibraryRow>(entry: T, row: T): T {
  const subspecies = subsOf(entry).map((s) => {
    const own = subsOf(row).find((x) => sameSubspecies(entry.name, x.name, s.name));
    return own ? { ...own, from: fromRow(row, own) } : { ...s, from: s.from ?? fromRow(entry, s) };
  });
  return { ...entry, id: row.id, source: row.source, campaignId: row.campaignId, pinned: row.pinned, textsOf: entry.textsOf ?? entry.source, data: { ...record(entry.data), subspecies } };
}

function mergeGroup<T extends LibraryRow>(rows: T[]): OnePerName<T> {
  if (rows.length === 1) return rows[0];
  const ranked = fullestFirst(rows);
  const group = ranked.map((r) => r.row);
  const shown = [combine(group[0], group)];
  for (const { row, full } of ranked.slice(1)) {
    if (row.source === 'srd') continue;
    const differs = (s: T) => (full && canonical(ownData(s)) !== canonical(ownData(row))) || subsDiffer(s, row);
    if (shown.every(differs)) shown.push(full ? combine(row, group) : withSubspeciesOf(shown[0], row));
  }
  const pinned = group[0].campaignId ? undefined : shown.find((r) => r.pinned);
  const [base, ...versions] = pinned ? [pinned, ...shown.filter((r) => r !== pinned)] : shown;
  return versions.length ? { ...base, versions } : base;
}

/** The rows with one for each name (of each class) and edition, in the order the names came; a name alone stays the very row it was. */
export function onePerName<T extends LibraryRow>(rows: readonly T[]): Array<OnePerName<T>> {
  const preferred = new Set(rows.filter((r) => !r.otherEdition).map(nameKey));
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    if (row.otherEdition && preferred.has(nameKey(row))) continue;
    const key = `${nameKey(row)}\n${row.edition ?? ''}`;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  return [...groups.values()].map(mergeGroup);
}

/** A row and its versions, the row itself first. */
export const rowVersions = <T>(row: OnePerName<T>): T[] => [row, ...(row.versions ?? [])];

/** Whether a person chooses between books here: only where they differ and an administrator leaves it to the players. */
export const choosesVersion = (row: OnePerName<Pick<LibraryRow, 'playersChoose'>> | undefined): boolean => !!row?.versions && rowVersions(row).some((r) => r.playersChoose);

/** The stored row behind a choice: by its id, else by its name and book, else the one its name shows now. */
export function pickedRow<T extends Pick<LibraryRow, 'id' | 'name' | 'source'>>(rows: ReadonlyArray<OnePerName<T>> | undefined, choice: { name?: string; id?: string; source?: string } | null | undefined): T | undefined {
  if (!rows || !choice?.name) return undefined;
  const all: T[] = rows.flatMap((r) => rowVersions<T>(r));
  const named = all.filter((r) => words(r.name) === words(choice.name!));
  return all.find((r) => choice.id && r.id === choice.id) ?? named.find((r) => r.source === choice.source) ?? named[0];
}
