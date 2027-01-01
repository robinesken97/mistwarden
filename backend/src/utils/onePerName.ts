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
 * does a book that tells a subspecies differently, the SRD's row like a
 * book's; an identical row and one that only adds subspecies are no versions.
 * A second row of the name in the same book that says something else stays an
 * entry of its own: no list could tell the two apart by their book.
 * shortcut: not a subclass, whose choice is stored by name and book alone; give it the row's id when a homebrew library needs both.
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
  /** Kept from players (services/librarySources.ts): only an administrator and the DM are sent such a row. */
  dmOnly?: boolean | null;
  /** The campaign's DM shows it to the players all the same. */
  shownToPlayers?: boolean;
  data?: unknown;
  progression?: unknown;
  icon?: string | null;
  description?: string | null;
  featureTexts?: unknown;
  shorts?: unknown;
  /** The source whose texts these are, where they are not the row's own: "srd" where this reader has no right to the book's. */
  textsOf?: string;
  /** On a version that only adds subspecies: the id of the row it adds them to. */
  addsTo?: string;
}

/** A merged row; `versions`: the other books' rows of this name whose data differs, each as its book has it. What the others add to one is not said twice: read them through rowVersions. */
export type OnePerName<T> = T & { versions?: T[] };

interface Sub { name: string; traits?: unknown; from?: unknown }

/** The value `of` a row or subspecies, worked out once for each. */
function once<K extends object, V, A extends unknown[]>(of: (key: K, ...more: A) => V): (key: K, ...more: A) => V {
  const known = new WeakMap<K, V>();
  return (key, ...more) => {
    if (!known.has(key)) known.set(key, of(key, ...more));
    return known.get(key)!;
  };
}

const record = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
/** A name as it is compared: case and punctuation aside. */
const words = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** Whether two names are one, as the merge takes them: whatever looks a row up by the name on a sheet or in a draft asks this. */
export const sameName = (a: string | undefined, b: string | undefined): boolean => !!a?.trim() && words(a) === words(b ?? '');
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

const canonicalOwn = once((r: LibraryRow) => canonical(ownData(r)));
const canonicalSub = once((s: Sub) => canonical({ ...s, name: '' }));

/** A row that no player is sent. */
const kept = (r: Pick<LibraryRow, 'dmOnly' | 'shownToPlayers'>): boolean => !!r.dmOnly && !r.shownToPlayers;

/** How many values a row's data holds. */
const fullness = (v: unknown): number => (v && typeof v === 'object' ? Object.values(v).reduce<number>((n, x) => n + fullness(x), 0) : v ? 1 : 0);

/** How much of what a player needs of a species a row has: size, speed, ability bonuses, traits. Every other kind's rows have none of these, so all of them count as full. */
function needs(r: LibraryRow): number {
  const { size, speed, traits, abilityBonuses, abilityChoices, flexibleAbilities } = record(r.data);
  const some = (v: unknown) => Array.isArray(v) && v.length > 0;
  return [size, speed, some(traits), some(abilityBonuses) || abilityChoices || flexibleAbilities].filter(Boolean).length;
}

/** The fullest first, one kept from players last: whoever is sent it reads the name as the players do, and that one as a version. `full`: a row that has one stray trait, or nothing, only adds subspecies, unless no other of the name has more. */
function fullestFirst<T extends LibraryRow>(rows: T[]): Array<{ row: T; full: boolean }> {
  const open = rows.filter((r) => !kept(r));
  const enough = Math.min(2, Math.max(...(open.length ? open : rows).map(needs)));
  return rows.map((row) => {
    // Of a campaign's own row only one that says nothing but subspecies may join another's: the rest of it would be lost.
    const full = needs(row) >= enough || (!!row.campaignId && (needs(row) > 0 || subsOf(row).length === 0));
    return { row, full, rank: [kept(row) ? 0 : 1, full ? 1 : 0, row.campaignId ? 1 : 0, needs(row), row.source === 'srd' ? 0 : 1, fullness(ownData(row)), fullness(row.data)] };
  }).sort((a, b) => b.rank.map((n, i) => n - a.rank[i]).find((d) => d !== 0) ?? 0);
}

const inner = (s: string) => /\(([^()]+)\)\s*$/.exec(s)?.[1];
/** A subspecies' name without its species' word ("Lightfoot Halfling"), and the one it has in brackets ("Dark Elf (Drow)"). */
const subNames = once((s: Sub, species: string) => [s.name, inner(s.name)].flatMap((n) => (n ? [` ${words(n)} `.replace(` ${words(species)} `, ' ').trim() || words(n)] : [])));

/** "Lightfoot Halfling" and "Lightfoot" are one subspecies of Halfling, "Dark Elf (Drow)" and "Drow" one of Elf. */
function sameSubspecies(species: string, a: Sub, b: Sub): boolean {
  const [x, y] = [subNames(a, species), subNames(b, species)];
  return x.includes(y[0]) || y.includes(x[0]);
}

/** The row a subspecies came from: its book, and the texts of that subspecies alone. */
function fromRow(row: LibraryRow, sub: Sub) {
  const { id, name, source, campaignId, edition, dmOnly, shownToPlayers } = row;
  const traits = (Array.isArray(sub.traits) ? sub.traits : []).filter((t): t is string => typeof t === 'string');
  const wanted = [sub.name, ...traits].map(words);
  // A heading and a trait may differ in length ("Fey Step", "Fey Step (Recharge)"), as levelUp.ts featureText reads them.
  const mine = (texts: unknown) => (texts && typeof texts === 'object'
    ? Object.fromEntries(Object.entries(texts).filter(([heading]) => wanted.some((w) => words(heading).startsWith(w) || w.startsWith(words(heading)))))
    : null);
  return { id, name, source, campaignId, ...(edition && { edition }), ...(dmOnly && { dmOnly, shownToPlayers }), featureTexts: mine(row.featureTexts), shorts: mine(row.shorts) };
}

/** A reader without a book's texts still gets the SRD's of that name. */
function srdTexts(row: LibraryRow, others: LibraryRow[]) {
  const srd = row.featureTexts === null && row.description === null ? others.find((r) => r.source === 'srd' || r.textsOf === 'srd') : undefined;
  return srd ? { description: srd.description, featureTexts: srd.featureTexts, shorts: srd.shorts, textsOf: 'srd' } : undefined;
}

/** The row with the subspecies, and where it lacks them the symbol and texts, of the `others`. */
function combine<T extends LibraryRow>(base: T, others: LibraryRow[]): T {
  const subspecies = [...subsOf(base)];
  for (const other of others) {
    for (const sub of subsOf(other)) {
      if (!subspecies.some((s) => sameSubspecies(base.name, s, sub))) subspecies.push({ ...sub, from: sub.from ?? fromRow(other, sub) });
    }
  }
  const icon = base.icon ?? others.find((r) => r.icon)?.icon;
  return {
    ...base,
    ...(icon && { icon }),
    ...srdTexts(base, others),
    ...(subspecies.length > subsOf(base).length && { data: { ...record(base.data), subspecies } }),
  };
}

/** The entry as a row that only adds tells it: its own subspecies where both have them, the rest the entry's, each naming its book. The texts are the entry's. */
function withSubspeciesOf<T extends LibraryRow>(entry: T, row: T): T {
  const subspecies = subsOf(entry).map((s) => {
    const own = subsOf(row).find((x) => sameSubspecies(entry.name, x, s));
    return own ? { ...own, from: fromRow(row, own) } : { ...s, from: s.from ?? fromRow(entry, s) };
  });
  return { ...entry, id: row.id, source: row.source, campaignId: row.campaignId, pinned: row.pinned, textsOf: entry.textsOf ?? entry.source, data: { ...record(entry.data), subspecies } };
}

function mergeGroup<T extends LibraryRow>(rows: T[]): Array<OnePerName<T>> {
  if (rows.length === 1) return rows;
  const ranked = fullestFirst(rows);
  const group = ranked.map((r) => r.row);
  const first = combine(group[0], group.slice(1));
  // What an entry says of a subspecies: its own row's word, else the first of the others to have it.
  const inFirst = new Map(group.flatMap((r) => subsOf(r)).map((x) => [x, subsOf(first).find((s) => sameSubspecies(first.name, s, x))]));
  const shown = [ranked[0]];
  const twins: typeof ranked = [];
  for (const next of ranked.slice(1)) {
    const differs = (s: (typeof ranked)[number]) => (next.full && canonicalOwn(s.full ? s.row : group[0]) !== canonicalOwn(next.row))
      || subsOf(next.row).some((x) => canonicalSub(subsOf(s.row).find((o) => sameSubspecies(first.name, o, x)) ?? inFirst.get(x)!) !== canonicalSub(x));
    if ([...shown, ...twins].every(differs)) (!next.row.className && shown.some((s) => s.row.source === next.row.source && s.row.campaignId === next.row.campaignId) ? twins : shown).push(next);
  }
  const pinned = group[0].campaignId ? undefined : shown.find((s) => s.row.pinned);
  const entry = (s: (typeof ranked)[number]) => (s.row === group[0] ? first : s.full ? combine(s.row, group.filter((r) => r !== s.row)) : withSubspeciesOf(first, s.row));
  const base = entry(pinned ?? shown[0]);
  const versions = shown.filter((s) => s !== (pinned ?? shown[0]))
    .map(({ row, full }) => ({ ...row, ...(!full && { addsTo: group[0].id }), ...(base.source !== 'srd' && base.textsOf !== 'srd' && srdTexts(row, group)) }));
  return [versions.length ? { ...base, versions } : base, ...twins.map(entry)];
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
  return [...groups.values()].flatMap(mergeGroup);
}

const merged = new WeakMap<object, unknown>();

/** A version merged as the row it stands under is, once for each. */
function wholeVersion<T>(row: OnePerName<T>, version: T): T {
  const known = merged.get(version as object);
  if (known) return known as T;
  const [base, { addsTo, ...own }] = [row as unknown as LibraryRow, version as unknown as LibraryRow];
  const { versions, ...bare } = base as OnePerName<LibraryRow>;
  const to = addsTo === undefined || addsTo === base.id ? bare : versions?.find((v) => v.id === addsTo);
  const whole = addsTo === undefined || !to ? combine(own, [bare]) : withSubspeciesOf(to === bare ? bare : wholeVersion(base, to), own);
  merged.set(version as object, whole);
  return whole as T;
}

/** A row and its versions, the row itself first, each with what the others add to it. */
export const rowVersions = <T>(row: OnePerName<T>): T[] => [row, ...(row.versions ?? []).map((v) => wholeVersion(row, v))];

/** Whether a person chooses between books here: where they differ and an administrator leaves it to the players, or one is kept from players, which only the DM is sent. */
export const choosesVersion = (row: OnePerName<Pick<LibraryRow, 'playersChoose' | 'dmOnly' | 'shownToPlayers'>> | undefined): boolean => !!row?.versions && [row, ...row.versions].some((r) => r.playersChoose || kept(r));

/** The stored row behind a choice: by its id, else by its name and book, else the one its name shows now. */
export function pickedRow<T extends Pick<LibraryRow, 'id' | 'name' | 'source'>>(rows: ReadonlyArray<OnePerName<T>> | undefined, choice: { name?: string; id?: string; source?: string } | null | undefined): T | undefined {
  if (!rows || !choice?.name) return undefined;
  const all = rows.flatMap((entry) => [entry as T, ...(entry.versions ?? [])].map((row) => ({ row, entry })));
  const named = all.filter((r) => words(r.row.name) === words(choice.name!));
  const found = all.find((r) => choice.id && r.row.id === choice.id) ?? named.find((r) => r.row.source === choice.source) ?? named[0];
  return found && (found.row === found.entry ? found.row : wholeVersion<T>(found.entry, found.row));
}
