// Added for Mistwarden on 2027-01-01.
/**
 * The parts of a 5E sheet's ability scores (rules/scoreParts.ts) where a sheet is saved: a player in a campaign changes the base,
 * the bonuses are the DM's, as the lasting changes are (lastingChanges.ts). A level gained brings the increases its entry
 * in `levelUps` records, and one taken back takes them along.
 */

import { isDeepStrictEqual } from 'util';
import { SCORE_MAX } from './rules/itemUse';
import { FIFTH_EDITION_ABILITY_NAMES, abilityModifier, sheetClassLevels, type FifthEditionAbilityName } from './rules/fifthEdition';
import { bonusSum, withoutLevelBonuses, type ScoreBonus, type ScorePartsField } from './rules/scoreParts';
import { withStoredTotals } from './rules/storedTotals';
import { addedLevelUps, sheetLevel } from './levelUpRules';
import { scoreBonusSchema } from '../validators/game-systems/fifthEdition.schema';
import { SCORE_BONUSES_MAX } from '../validators/game-systems/sheetLimits';

type Rec = Record<string, unknown>;
const rec = (value: unknown): Rec => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Rec) : {});
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const partsOf = (sheet: unknown) => rec(sheet).scoreParts as ScorePartsField | undefined;
const scoreOf = (sheet: unknown, ability: string) => rec(rec(rec(sheet).stats)[ability]).score;
const levelOf = (entry: unknown) => Number(rec(entry).level);

/** The level as the sheet says it. Typed lower than its classes together, it is what the next level-up counts from. */
const typedLevel = (sheet: unknown) => Number(rec(sheet).level);

/** The bonuses a level-up entry records on a score. An entry's changes are free in form: what is no bonus is left out. */
const recorded = (entry: unknown, ability: string): ScoreBonus[] =>
  list(rec(entry).changes).map(rec).filter((c) => c.path === `scoreParts.${ability}.bonuses`).flatMap((c) => list(c.added))
    .flatMap((bonus) => { const read = scoreBonusSchema.safeParse(bonus); return read.success ? [read.data as ScoreBonus] : []; });

/**
 * The most one level gives by each way: an improvement and a feat to all scores together, a feature to each. A feature of a DM's
 * own book may raise by any amount; the level-up stops it at 24 (frontend utils/levelUp.ts), from 1 at the lowest.
 */
const MOST = { improvement: 2, feat: 2, feature: 23 } as const;

/** Whether the bonuses an entry records are ones a level can give. */
function givenByLevel(entry: unknown): boolean {
  const sums = { improvement: 0, feat: 0, feature: 0 };
  return FIFTH_EDITION_ABILITY_NAMES.every((ability) => {
    sums.feature = 0;
    return recorded(entry, ability).every((b) => {
      if (!(b.kind in sums) || b.amount < 1 || b.level !== levelOf(entry) || b.removed || b.standard !== undefined) return false;
      const kind = b.kind as keyof typeof sums;
      sums[kind] += b.amount;
      return sums[kind] <= MOST[kind];
    });
  });
}

/** The entries whose increases come with this save: one for each level it gains. */
function gainedEntries(stored: unknown, sent: unknown): unknown[] {
  const [from, to] = [typedLevel(stored), typedLevel(sent)];
  const seen = new Set<number>();
  return addedLevelUps(rec(stored), rec(sent)).filter((entry) => {
    const level = levelOf(entry);
    if (!(level > from && level <= to) || seen.has(level) || !givenByLevel(entry)) return false;
    seen.add(level);
    return true;
  });
}

/**
 * The entries of the levels this save takes back: ones the stored sheet reached, where its level or the class the entry names
 * falls below. The level alone may have been typed higher since.
 */
function undoneEntries(stored: unknown, sent: unknown): unknown[] {
  const kept = list(rec(sent).levelUps).map((e) => `${String(rec(e).at)} ${levelOf(e)}`);
  const inClass = (sheet: unknown, name: unknown) => sheetClassLevels(sheet).find((c) => c.name.toLowerCase() === String(name).trim().toLowerCase())?.level ?? 0;
  const classFell = (e: unknown) => {
    const { className, classLevel } = rec(e);
    return inClass(stored, className) >= Number(classLevel) && inClass(sent, className) < Number(classLevel);
  };
  return list(rec(stored).levelUps).filter((e) => (levelOf(e) > typedLevel(sent) || classFell(e)) && levelOf(e) <= sheetLevel(stored) && !kept.includes(`${String(rec(e).at)} ${levelOf(e)}`));
}

/**
 * `sent`, a whole 5E sheet to be saved over `stored`, with the parts it may have, and the scores whose bonuses were put back.
 * `free`: the DM, or the owner outside a campaign, whose parts are taken as sent. Anyone else keeps the stored bonuses. A
 * bonus they changed is put back, with the total it was part of; the base they sent stays. A save that does not name
 * the field (an older page) keeps the bonuses too, and its total counts.
 */
export function keepScoreParts<T>(stored: unknown, sent: T, free: boolean): { sheet: T; putBack: FifthEditionAbilityName[] } {
  const [had, now] = [partsOf(stored), partsOf(sent)];
  if (!had && !now) return { sheet: sent, putBack: [] };
  const [gained, undone] = [gainedEntries(stored, sent), undoneEntries(stored, sent)];
  const parts: ScorePartsField = {};
  const stats: Rec = {};
  const putBack: FifthEditionAbilityName[] = [];
  for (const ability of FIFTH_EDITION_ABILITY_NAMES) {
    const [was, is] = [had?.[ability], now?.[ability]];
    const total = scoreOf(sent, ability);
    if (typeof total !== 'number') continue;
    let bonuses = is?.bonuses ?? [];
    let score = total;
    let named = !!is;
    if (!free || !now) {
      const own = [
        ...undone.reduce<ScoreBonus[]>((left, e) => withoutLevelBonuses(left, recorded(e, ability), levelOf(e)), was?.bonuses ?? []),
        ...gained.flatMap((e) => (now ? recorded(e, ability) : [])),
      ].slice(0, SCORE_BONUSES_MAX);
      const changed = !!now && !isDeepStrictEqual(bonuses, own);
      const adds = is ? is.base + bonusSum(bonuses) === total : false;
      if (changed && adds) score = Math.min(SCORE_MAX, Math.max(1, is!.base + bonusSum(own)));
      if (!free && (changed || (own.length > 0 && !adds && total !== scoreOf(stored, ability)))) putBack.push(ability);
      bonuses = own;
      named = now ? !!is && (!!was || !changed) : !!was && was.bonuses.length === 0;
    }
    if (score !== total) stats[ability] = { score, modifier: abilityModifier(score) };
    // A score with no bonus keeps its base where the sheet names it; what a level alone had begun goes with the level.
    if (bonuses.length > 0 || named) parts[ability] = { base: score - bonusSum(bonuses), bonuses };
  }
  const { scoreParts: _sent, ...rest } = rec(sent);
  const sheet = { ...rest, ...(Object.keys(parts).length > 0 && { scoreParts: parts }) };
  if (Object.keys(stats).length === 0) return { sheet: sheet as T, putBack };
  return { sheet: withStoredTotals(sent as object, { ...sheet, stats: { ...rec(rec(sent).stats), ...stats } }) as T, putBack };
}
