// Added for Mistwarden on 2027-01-02.
/**
 * The ability score bonuses a 5E sheet may have after its species or a class was changed for another (frontend
 * utils/originChange.ts), for a player in a campaign, whose bonuses are otherwise the DM's (scoreParts.ts). What the new
 * species or class gives by the campaign's own library is let through, no more: fixed bonuses as the row has them, the free
 * ones in number and size, or all of them moved by a Custom origin, an improvement for each level the old class had none at, a feature's raise as the SRD states it.
 * Where the new species' bonuses are not what its row gives, the old ones stay. A new name alone changes no bonus.
 */

import { isDeepStrictEqual } from 'util';
import { rowVersions, sameName, type OnePerName } from './onePerName';
import { abilityScoreBonus } from './rules/effects/evaluate';
import { ABILITY_KEYS, FIFTH_EDITION_ABILITY_NAMES, sheetClassLevels, type FifthEditionAbilityName } from './rules/fifthEdition';
import { isCustomOrigin, type ScoreBonus, type ScorePartsField } from './rules/scoreParts';

type Rec = Record<string, unknown>;
const rec = (value: unknown): Rec => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Rec) : {});
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');
type Bonuses = Record<FifthEditionAbilityName, ScoreBonus[]>;
type Row = { id: string; name: string; source: string };

/** The campaign's rows as its pages are sent them (routes/campaignCharacterOptions.ts, campaignClasses.ts). */
export interface OriginRows { species: ReadonlyArray<OnePerName<Row & { data: unknown }>>; classes: ReadonlyArray<{ name: string; progression: unknown }> }

/** Whether a save gives the character another species or background: its name on the sheet changes. Classes: levelUpRules.ts changesLevels. */
export const changesOrigin = (stored: unknown, sent: unknown): boolean =>
  text(rec(stored).race) !== text(rec(sent).race) || text(rec(stored).background) !== text(rec(sent).background);

/** The one class that stands in the place of another, at its level; undefined where the classes differ in any other way. */
export function classReplaced(stored: unknown, sent: unknown): { from: string; to: string; level: number } | undefined {
  const [had, has] = [sheetClassLevels(stored), sheetClassLevels(sent)];
  const gone = had.filter((c) => !has.some((h) => sameName(h.name, c.name)));
  const come = has.filter((c) => !had.some((h) => sameName(h.name, c.name)));
  return gone.length === 1 && come.length === 1 && had.length === has.length && gone[0].level === come[0].level
    ? { from: gone[0].name, to: come[0].name, level: gone[0].level } : undefined;
}

const bonusesOf = (sheet: unknown): Bonuses =>
  Object.fromEntries(FIFTH_EDITION_ABILITY_NAMES.map((a) => [a, ((rec(rec(sheet).scoreParts) as ScorePartsField)[a]?.bonuses ?? []) as ScoreBonus[]])) as Bonuses;
const each = (of: (ability: FifthEditionAbilityName) => ScoreBonus[]): Bonuses => Object.fromEntries(FIFTH_EDITION_ABILITY_NAMES.map((a) => [a, of(a)])) as Bonuses;
const ofRace = (b: ScoreBonus) => b.kind === 'race';

interface Given { fixed: Partial<Record<FifthEditionAbilityName, number>>; choices: number; flexible: boolean }

/** What the species the text names gives to scores, by each book that tells it; `name` is what a bonus of it says. */
function speciesGiven(race: string, species: OriginRows['species']): Given[] {
  const numbers = (data: Rec[]): Given => {
    const fixed: Given['fixed'] = {};
    for (const { ability, value } of data.flatMap((d) => list(d.abilityBonuses).map(rec))) fixed[ability as FifthEditionAbilityName] = (fixed[ability as FifthEditionAbilityName] ?? 0) + Number(value);
    return { fixed, choices: data.reduce((sum, d) => sum + (Number(d.abilityChoices) || 0), 0), flexible: data.some((d) => d.flexibleAbilities === true) };
  };
  return species.flatMap((entry) => rowVersions(entry)).flatMap((row) => {
    const data = rec(row.data);
    if (sameName(row.name, race)) return [numbers([data])];
    const sub = list(data.subspecies).map(rec).find((s) => sameName(text(s.name), race) || sameName(`${text(s.name)} ${row.name}`, race));
    return sub ? [numbers(sub.replacesAbilityBonuses === true ? [sub] : [data, sub])] : [];
  });
}

/** Whether the bonuses are what the species gives: its fixed ones whole, and of the free ones no more than it has. */
function gives({ fixed, choices, flexible }: Given, race: string, sent: Bonuses): boolean {
  const over: number[] = [];
  for (const ability of FIFTH_EDITION_ABILITY_NAMES) {
    const own = sent[ability].filter(ofRace);
    if (own.some((b) => !sameName(b.source, race) || b.amount < 1 || b.level !== undefined || b.standard !== undefined || b.removed)) return false;
    const more = own.reduce((sum, b) => sum + b.amount, 0) - (fixed[ability] ?? 0);
    if (more < 0) return false;
    if (more > 0) over.push(more);
  }
  if (!flexible) return over.length <= choices && over.every((n) => n === 1);
  const twos = over.filter((n) => n === 2).length;
  return over.every((n) => n <= 2) && (twos ? twos === 1 && over.length <= 2 : over.length <= 3);
}

/** Whether the bonuses are the species' own, moved by a Custom origin: none beside them, one on an ability, none larger than it has. */
function places({ fixed, choices, flexible }: Given, sent: Bonuses): boolean {
  const own = flexible ? [2, 1] : [...Object.values(fixed), ...Array<number>(Math.min(choices, 20)).fill(1)].sort((a, b) => b - a);
  const placed = FIFTH_EDITION_ABILITY_NAMES.map((a) => sent[a].filter(isCustomOrigin)).filter((list_) => list_.length > 0);
  if (FIFTH_EDITION_ABILITY_NAMES.some((a) => sent[a].some(ofRace)) || placed.some((l) => l.length > 1 || l[0].amount < 1 || l[0].level !== undefined || l[0].standard !== undefined || l[0].removed)) return false;
  return placed.map(([b]) => b.amount).sort((a, b) => b - a).every((n, i) => n <= (own[i] ?? 0));
}

function afterSpecies(had: Bonuses, sent: Bonuses, race: string, species: OriginRows['species']): Bonuses {
  // Bonuses placed by "Custom origin" stand in place of a species': they stay, go for its own or come for them, never beside them.
  const ofOrigin = (b: ScoreBonus) => ofRace(b) || isCustomOrigin(b);
  if (FIFTH_EDITION_ABILITY_NAMES.every((a) => isDeepStrictEqual(had[a].filter(ofOrigin), sent[a].filter(ofOrigin)))) return had;
  const custom = FIFTH_EDITION_ABILITY_NAMES.some((a) => sent[a].some(isCustomOrigin));
  const given = speciesGiven(race, species);
  // A species of the player's own gives nothing, so nothing is what it may have.
  if (!(given.length ? given : [{ fixed: {}, choices: 0, flexible: false }]).some((g) => (custom ? places(g, sent) : gives(g, race, sent)))) return had;
  return each((a) => [...sent[a].filter(ofOrigin), ...had[a].filter((b) => !ofOrigin(b))]);
}

const ASI = 'Ability Score Improvement';
const levelsOf = (progression: unknown) => list(rec(progression).levels).map((l) => list(rec(l).features).map(text));

/** The feats a class's improvements went to, by its level, as the sheet records them (frontend utils/originPicks.ts). */
const classFeats = (sheet: unknown, className: string): Map<string, number> => new Map(list(rec(sheet).originPicks).map(rec).flatMap((p) => {
  const [, owner, level] = /^class:(.*):feat (\d+)$/.exec(text(p.id)) ?? [];
  return owner && sameName(owner, className) ? list(p.names).map((n) => [text(n).toLowerCase(), Number(level)] as const) : [];
}));

function afterClass(had: Bonuses, sent: Bonuses, sheets: { stored: unknown; sent: unknown }, { from, to, level }: NonNullable<ReturnType<typeof classReplaced>>, classes: OriginRows['classes']): Bonuses {
  const rowOf = (name: string) => classes.find((c) => sameName(c.name, name));
  const [before, after] = [levelsOf(rowOf(from)?.progression), levelsOf(rowOf(to)?.progression)];
  const levelIn = (b: ScoreBonus, name: string, feats: Map<string, number>): number | undefined => {
    if (b.kind === 'feat') return feats.get(b.source.trim().toLowerCase());
    const [, owner, n] = b.kind === 'improvement' || b.kind === 'feature' ? /^(.*) (\d+)$/.exec(b.source) ?? [] : [];
    return owner && sameName(owner, name) ? Number(n) : undefined;
  };
  const improves = (levels: string[][], n: number) => !!levels[n - 1]?.includes(ASI);
  const [oldFeats, newFeats] = [classFeats(sheets.stored, from), classFeats(sheets.sent, to)];
  // What the two classes share at a level stays, under the new one's name; the rest of the old class goes.
  const kept = each((a) => had[a].flatMap((b) => {
    const n = levelIn(b, from, oldFeats);
    if (n === undefined) return [b];
    if (b.kind === 'feature' || !improves(after, n)) return [];
    return [b.kind === 'feat' ? b : { ...b, source: `${to} ${n}` }];
  }));
  // What only the new one has: two points for each such level, and the raises of its features.
  const points = new Map<number, number>();
  const fresh = (ability: FifthEditionAbilityName, b: ScoreBonus): boolean => {
    const n = levelIn(b, to, newFeats);
    if (n === undefined || n < 1 || n > level || b.amount < 1 || b.standard !== undefined || b.removed) return false;
    if (b.kind === 'feature') {
      const feature = after[n - 1]?.find((f) => sameName(f, b.what));
      // shortcut: an instance's own mapping of a feature is not read here; its raise is the DM's to add.
      const sheet = { classes: [{ name: to, level: n }], level: n, featuresAndTraits: [{ name: feature, origin: { kind: 'class', owner: to, level: n } }] };
      return !!feature && b.amount <= abilityScoreBonus(sheet, ABILITY_KEYS[FIFTH_EDITION_ABILITY_NAMES.indexOf(ability)]);
    }
    if (!before.length || improves(before, n) || !improves(after, n)) return false;
    points.set(n, (points.get(n) ?? 0) + b.amount);
    return points.get(n)! <= 2;
  };
  return each((a) => {
    const left = [...kept[a]];
    // In the order they were sent, so that a save which changes nothing else is taken as it is.
    const taken = sent[a].filter((b) => {
      const at = left.findIndex((k) => isDeepStrictEqual(k, b));
      if (at >= 0) { left.splice(at, 1); return true; }
      return !kept[a].some((k) => isDeepStrictEqual(k, b)) && fresh(a, b);
    });
    return [...taken, ...left];
  });
}

/**
 * The stored sheet with the bonuses it may have beside the species and the classes `sent` names: what keepScoreParts then puts
 * back to. The stored sheet itself where neither changes, or the save does not name what its scores are made of.
 */
export function withOriginBonuses(stored: unknown, sent: unknown, rows: OriginRows): unknown {
  if (rec(sent).scoreParts === undefined) return stored;
  const race = text(rec(sent).race);
  const replaced = classReplaced(stored, sent);
  const now = bonusesOf(sent);
  let had = bonusesOf(stored);
  if (race !== text(rec(stored).race)) had = afterSpecies(had, now, race, rows.species);
  if (replaced) had = afterClass(had, now, { stored, sent }, replaced, rows.classes);
  const parts = rec(rec(stored).scoreParts) as ScorePartsField;
  const next = Object.fromEntries(FIFTH_EDITION_ABILITY_NAMES.flatMap((a) => (parts[a] || had[a].length ? [[a, { base: parts[a]?.base ?? 0, bonuses: had[a] }]] : [])));
  return isDeepStrictEqual(next, parts) ? stored : { ...rec(stored), scoreParts: next };
}
