// Added for Mistwarden on 2027-01-02.
// ============================================
// Undo of another class, species or background (originChange.ts) on a sheet
// that was saved again since: a three-way merge of the sheet before the
// change, right after it and now. What is now as the change left it goes back
// to what it was, what somebody changed since stays. Nothing is worked out
// from the library again, so the sheet's own texts, picks and spent uses come
// back as they were. Pure.
// ============================================

import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { OriginChangeError } from '@/utils/originChange';
import { flattenProficiencyGroups, listEntry, readProficiencyGroups } from '@/utils/proficiencies';
import { sameValue } from '@/utils/reapplyEdits';
import { abilityModifier } from '@/utils/rules/fifthEdition';
import { bonusSum, type ScorePartsEntry, type ScorePartsField } from '@/utils/rules/scoreParts';
import { withStoredTotals } from '@/utils/rules/storedTotals';

type Sheet = FifthEditionCharacterData;
type Fields = Record<string, unknown>;
type Three<T> = [now: T, changed: T, before: T];

const isFields = (value: unknown): value is Fields => typeof value === 'object' && value !== null && !Array.isArray(value);
const keysOf = (...all: (object | undefined)[]) => [...new Set(all.flatMap((o) => Object.keys(o ?? {})))];
const lower = (s: unknown) => String(s ?? '').trim().toLowerCase();
const within = (value: number, low: number, high: unknown) => Math.max(low, typeof high === 'number' ? Math.min(high, value) : value);

/** What is spent or won moves by what came since, not to what stands there now; with the field beside it that is its end. */
const MOVED: Readonly<Record<string, string>> = { current: 'maximum', remaining: 'maximum', expended: 'total', used: 'max' };
const MOVED_FREE = new Set(['maximum', 'quantity', 'score', 'initiative', 'passivePerception', 'spellSaveDC', 'spellAttackBonus']);
/** What play does to a row: it does not make the row the person's own. */
const PLAY = new Set([...Object.keys(MOVED), 'quantity', 'prepared', 'equipped', 'hand', 'restsLeft', 'ammoSpent', 'shotsFired', 'containedIn']);
const unplayed = (value: unknown): unknown => (Array.isArray(value) ? value.map(unplayed)
  : isFields(value) ? Object.fromEntries(Object.entries(value).filter(([k]) => !PLAY.has(k)).map(([k, v]) => [k, unplayed(v)])) : value);

function merged(now: unknown, changed: unknown, before: unknown, key = ''): unknown {
  if (sameValue(now, changed)) return before;
  if (sameValue(changed, before)) return now;
  if (typeof now === 'number' && typeof changed === 'number' && typeof before === 'number' && (key in MOVED || MOVED_FREE.has(key))) return before + now - changed;
  if (Array.isArray(now) && (Array.isArray(changed) || Array.isArray(before))) return listed(now, (changed ?? []) as unknown[], (before ?? []) as unknown[]).items.map((i) => i.row);
  if (isFields(now) && isFields(changed) && isFields(before)) {
    const out: Fields = Object.fromEntries(keysOf(before, now).map((k) => [k, merged(now[k], changed[k], before[k], k)]).filter(([, v]) => v !== undefined));
    for (const [k, end] of Object.entries(MOVED)) if (typeof out[k] === 'number' && now[k] !== changed[k]) out[k] = within(out[k], 0, out[end]);
    return out;
  }
  // Given by the change, and at most played with since.
  return before === undefined && sameValue(unplayed(now), unplayed(changed)) ? undefined : now;
}

// ── Lists, by their rows ──

const idOf = (row: unknown) => { const r = isFields(row) ? row : { name: row }; return [r.id ?? r.key ?? r.name ?? r.class ?? r.source, r.feature, r.option, r.kind, r.what].map(lower).join('|'); };
const quantityOf = (row: unknown) => (isFields(row) && typeof row.quantity === 'number' ? row.quantity : 1);

/** For each row of `to` its place in `from`, -1 for none: the very same row, else the next one of its name. */
function places(from: readonly unknown[], to: readonly unknown[]): number[] {
  const left = new Set(from.keys());
  const out = to.map(() => -1);
  const names = from.map(idOf);
  for (const alike of [(row: unknown, i: number) => sameValue(from[i], row), (row: unknown, i: number) => names[i] === idOf(row)]) {
    to.forEach((row, at) => {
      if (out[at] < 0) out[at] = [...left].find((i) => alike(row, i)) ?? -1;
      left.delete(out[at]);
    });
  }
  return out;
}

interface Item<T> { row: T; /** Which row of the three sheets it is (`ids`). */ id: string; /** Its place before the change. */ was: number }

/** A list with its rows brought back, and the name each row of the sheet now and of the changed one goes by in `items`. */
function listed<T>(now: readonly T[], changed: readonly T[], before: readonly T[]): { items: Item<T>[]; ids: Three<string[]> } {
  const [ofChanged, ofNow] = [places(before, changed), places(changed, now)];
  const changedIds = ofChanged.map((k, i) => (k < 0 ? `changed ${i}` : `before ${k}`));
  const ids: Three<string[]> = [ofNow.map((i, j) => (i < 0 ? `now ${j}` : changedIds[i])), changedIds, before.map((_, k) => `before ${k}`)];
  const item = (row: T, id: string, was = -1): Item<T> => ({ row, id, was });
  const kept = now.flatMap((row, j) => {
    const i = ofNow[j];
    if (i < 0) return [item(row, ids[0][j])];
    const was = ofChanged[i];
    if (was >= 0) {
      const back = merged(row, changed[i], before[was]) as T;
      return quantityOf(back) > 0 || quantityOf(row) <= 0 ? [item(back, ids[0][j], was)] : [];
    }
    if (!sameValue(unplayed(row), unplayed(changed[i]))) return [item(row, ids[0][j])];
    // More of it than the change gave: the rest was found or bought.
    const more = quantityOf(row) - quantityOf(changed[i]);
    return more > 0 ? [item({ ...row, quantity: more }, ids[0][j])] : [];
  });
  const comes = before.flatMap((row, was) => {
    const i = ofChanged.indexOf(was);
    if (i < 0) return [item(row, ids[2][was], was)];
    // Gone since: of a stack what the change took of it still comes back.
    const taken = ofNow.includes(i) ? 0 : quantityOf(row) - quantityOf(changed[i]);
    return taken > 0 ? [item({ ...row, quantity: taken }, ids[2][was], was)] : [];
  });
  // In the order before the change, or in the one somebody gave it since; what has no place in it stands before its next neighbour.
  const old = [...kept.filter((i) => i.was >= 0), ...comes].sort((a, b) => a.was - b.was);
  const shared = ofNow.filter((i) => i >= 0);
  const moved = shared.some((i, at) => at > 0 && shared[at - 1] > i);
  const [items, rest, order] = moved ? [kept, comes, old] : [old, kept.filter((i) => i.was < 0), kept];
  const first = moved ? 0 : ofNow.findIndex((i) => i >= 0);
  for (const one of rest) {
    // Put before everything: there it stays.
    if (order.indexOf(one) < first) { items.splice(order.indexOf(one), 0, one); continue; }
    const next = order.slice(order.indexOf(one) + 1).find((i) => items.includes(i));
    items.splice(next ? items.indexOf(next) : items.length, 0, one);
  }
  return { items, ids };
}

// ── The fields that hang together ──

/** The inventory, and the attacks at their items' places in it. */
function withGear(sheets: Three<Sheet>): Pick<Sheet, 'inventory' | 'attacks'> {
  const [now, , before] = sheets;
  const { items, ids } = listed(...sheets.map((s) => s.inventory ?? []) as Three<NonNullable<Sheet['inventory']>>);
  // What was put on since stays on: a piece that comes back for the same place goes in the pack.
  const worn = items.filter((i) => i.row.equipped && !before.inventory?.[i.was]?.equipped);
  const inventory = items.map(({ row }) => {
    if (!row.equipped || !worn.some((w) => w.row !== row && (row.armor ? !!w.row.armor && (w.row.armor.kind === 'shield') === (row.armor.kind === 'shield') : !w.row.armor))) return row;
    if (worn.some((w) => w.row === row)) return row;
    const { equipped: _on, ...rest } = row;
    return rest;
  });
  const linked = sheets.map((s, n) => s.attacks?.map((a) => {
    const id = ids[n][a.derivedFrom?.inventoryIndex ?? -1];
    return id ? { ...a, derivedFrom: { ...a.derivedFrom, inventoryIndex: id } } : a;
  }));
  const attacks = (merged(linked[0], linked[1], linked[2]) as Sheet['attacks'])?.map((a) => {
    const id = a.derivedFrom?.inventoryIndex as unknown;
    if (typeof id !== 'string') return a;
    const at = items.findIndex((i) => i.id === id);
    const { derivedFrom, ...typed } = a;
    return at < 0 ? typed : { ...typed, derivedFrom: { ...derivedFrom, inventoryIndex: at } };
  });
  return { inventory: now.inventory || before.inventory ? inventory : undefined, attacks };
}

/** The ability scores and what they are made of: the old bonuses under the base as it is now. */
function withScores([now, changed, before]: Three<Sheet>): Pick<Sheet, 'stats' | 'scoreParts'> {
  const stats = { ...now.stats };
  const scoreParts: ScorePartsField = {};
  for (const ability of Object.keys(now.stats) as (keyof Sheet['stats'])[]) {
    const [n, c, b] = [now, changed, before].map((s): [Sheet['stats'][typeof ability], ScorePartsEntry | undefined] => [s.stats[ability], s.scoreParts?.[ability]]);
    let [stat, parts] = sameValue(n, c) ? b : n;
    if (!sameValue(n, c) && !sameValue(c, b)) {
      parts = n[1] && c[1] && b[1] && { ...b[1], base: b[1].base + n[1].base - c[1].base, bonuses: listed(n[1].bonuses, c[1].bonuses, b[1].bonuses).items.filter((i) => !i.id.startsWith('changed')).map((i) => i.row) };
      const score = within(parts ? parts.base + bonusSum(parts.bonuses) : b[0].score + n[0].score - c[0].score, 1, 30);
      stat = { ...n[0], score, modifier: abilityModifier(score) };
    }
    stats[ability] = stat;
    if (parts) scoreParts[ability] = parts;
  }
  return { stats, scoreParts: now.scoreParts || before.scoreParts ? scoreParts : undefined };
}

type Trained = { proficient?: boolean; expertise?: boolean; bonus?: number };
const rank = (row: Trained) => (row.expertise ? 2 : row.proficient ? 1 : 0);
/** Skills or saves: none, proficient and expertise are one value, and the bonus moves with it. */
function trained(now: object | undefined, changed: object | undefined, before: object | undefined, proficiency: number): unknown {
  if (!now || !changed || !before) return merged(now, changed, before);
  return Object.fromEntries(keysOf(before, now).map((key) => {
    const [n, c, b] = [now, changed, before].map((s) => (s as Record<string, Trained | undefined>)[key]);
    const row = merged(n, c, b);
    if (!n || !c || !b || row === n || row === b) return [key, row];
    const to = rank(n) === rank(c) ? rank(b) : rank(n);
    const { proficient, expertise } = to === rank(b) ? b : n;
    const bonus = (b.bonus ?? 0) + (n.bonus ?? 0) - (c.bonus ?? 0) + proficiency * (to - rank(b) - rank(n) + rank(c));
    return [key, { ...(row as Trained), proficient, expertise, bonus }];
  }));
}

/** Armor, weapons, tools and languages by their entries, and the one list made of them. */
function withBoxes(sheets: Three<Sheet>): Pick<Sheet, 'proficiencies' | 'proficienciesAndLanguages'> {
  const [now, changed, before] = sheets.map(({ proficiencies, proficienciesAndLanguages }) => ({ proficiencies, proficienciesAndLanguages }));
  if (sameValue(now, changed)) return before;
  if (sameValue(changed, before)) return now;
  const [n, c, b] = sheets.map(readProficiencyGroups);
  const entries = (text: string) => text.split(',').map(listEntry).filter(Boolean);
  const text = (now: string, changed: string, before: string) => (now === changed ? before : changed === before ? now : listed(entries(now), entries(changed), entries(before)).items.map((i) => i.row).join(', '));
  const groups = Object.fromEntries((Object.keys(n) as (keyof typeof n)[]).map((box) => [box, text(n[box], c[box], b[box])])) as unknown as typeof n;
  return { proficiencies: { ...groups }, proficienciesAndLanguages: flattenProficiencyGroups(groups) };
}

/** What a level, a class or an origin is called: changed once more since, there is no one sheet to go back to. */
const NAMED = ['level', 'class', 'race', 'background'] as const;
const levelsOf = (sheet: Sheet) => sheet.classes?.map((c) => [lower(c.name), c.level]);

/**
 * The sheet `now` with the change from `before` to `changed` taken back; `changed` is the sheet as it was saved. With nothing
 * saved since, or taken back already, it is `before` itself. Throws an OriginChangeError where the levels or what was changed changed again since.
 */
export function changeBack(now: Sheet, before: Sheet, changed: Sheet): Sheet {
  if (sameValue(now, changed) || sameValue(now, before)) return before;
  if (NAMED.some((f) => now[f] !== changed[f] && (f === 'level' || changed[f] !== before[f])) || !sameValue(levelsOf(now), levelsOf(changed))) {
    throw new OriginChangeError('The character has another level, class, species or background by now, so this cannot be undone any more. Change it on the sheet instead.');
  }
  const scores = withScores([now, changed, before]);
  // The stored totals on the scores as they are now, so that the difference left is what somebody typed.
  const sheets: Three<Sheet> = [now, withStoredTotals(changed, { ...changed, stats: now.stats }), withStoredTotals(before, { ...before, stats: scores.stats })];
  const [, c, b] = sheets;
  const byPlace = <T>(n: T[] | undefined, x: T[] | undefined, y: T[] | undefined) => (n && y && n.length === y.length ? y.map((row, i) => merged(n[i], x?.[i], row) as T) : y);
  const out: Sheet = {
    ...(merged(...sheets) as Sheet), ...scores, ...withGear(sheets), ...withBoxes(sheets),
    skills: trained(now.skills, c.skills, b.skills, now.proficiencyBonus) as Sheet['skills'],
    savingThrows: trained(now.savingThrows, c.savingThrows, b.savingThrows, now.proficiencyBonus) as Sheet['savingThrows'],
    // Named after the class: by their place.
    classes: now.classes && before.classes?.map((row, i) => (sameValue(changed.classes?.[i], row) ? now.classes![i] : row)),
    hitDice: byPlace(now.hitDice, c.hitDice, b.hitDice),
    levelUps: sameValue(changed.levelUps, before.levelUps) ? now.levelUps : before.levelUps,
  };
  // Who stands at 0 stays there, and nobody falls by an undo.
  if (out.hp && now.hp && now.hp.current !== changed.hp?.current) out.hp = { ...out.hp, current: now.hp.current > 0 ? Math.max(1, out.hp.current) : now.hp.current };
  return out;
}
