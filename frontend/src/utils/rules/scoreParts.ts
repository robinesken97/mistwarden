// Added for Mistwarden on 2027-01-01.
/**
 * What a 5E sheet's ability scores are made of (`scoreParts`): a base and the bonuses on it, each with who gives it. The total
 * stays in `stats` and is what every rule reads. Where the two differ the total counts and the difference is base; a score
 * without parts is all base.
 *
 * ---------------------------------------------------------------------------
 * DUPLICATED FILE: backend/src/utils/rules/scoreParts.ts and frontend/src/utils/rules/scoreParts.ts, byte for byte.
 * ---------------------------------------------------------------------------
 */

export type ScoreAbility = 'strength' | 'dexterity' | 'constitution' | 'intelligence' | 'wisdom' | 'charisma';

/** A race's, a level's improvement, a feat's, a class feature's, an item's (a Manual or Tome), or one added by hand. */
export const SCORE_BONUS_KINDS = ['race', 'improvement', 'feat', 'feature', 'item', 'own'] as const;
export type ScoreBonusKind = (typeof SCORE_BONUS_KINDS)[number];

export interface ScoreBonus {
  kind: ScoreBonusKind;
  /** Who gives it: "High Elf", "Wizard 4", a feat or an item by its name. */
  source: string;
  /** What it is, in the book's words: "Ability Score Improvement", a feature by its name. */
  what?: string;
  amount: number;
  /** The character's level it came with. */
  level?: number;
  /** What was given before the DM corrected it. */
  standard?: number;
  /** Taken away by the DM: it stays listed and counts for nothing. */
  removed?: true;
}

export interface ScorePartsEntry { base: number; bonuses: ScoreBonus[] }
export type ScorePartsField = Partial<Record<ScoreAbility, ScorePartsEntry>>;

/** What a bonus placed by the creator's "Custom origin" says: it stands in place of a species' own (under the 2024 rules it is the background's), and no species takes it along. */
export const CUSTOM_ORIGIN = 'Custom origin';
export const isCustomOrigin = (b: Pick<ScoreBonus, 'kind' | 'source'>): boolean => b.kind === 'own' && b.source === CUSTOM_ORIGIN;

/** What the bonuses add to the base. */
export const bonusSum = (bonuses: readonly ScoreBonus[] | undefined): number => (bonuses ?? []).reduce((sum, b) => sum + (b.removed ? 0 : b.amount), 0);

/** The parts with one bonus more on a score that stood at `total` before it; its base is what the other bonuses leave of that total. */
export function withScoreBonus(parts: ScorePartsField | undefined, ability: ScoreAbility, total: number, bonus: ScoreBonus): ScorePartsField {
  const held = parts?.[ability]?.bonuses ?? [];
  return { ...parts, [ability]: { base: total - bonusSum(held), bonuses: [...held, bonus] } };
}

/** The kinds a level gives. */
const OF_A_LEVEL: readonly ScoreBonusKind[] = ['improvement', 'feat', 'feature'];

/**
 * The bonuses less those a level gave (`gave`, as its entry in `levelUps` records them). Each is found by its kind, source and
 * level, so one the DM corrected since goes too, and of two (a level gained again) the last. Any other kind was never a level's and stays.
 */
export function withoutLevelBonuses(bonuses: readonly ScoreBonus[], gave: readonly ScoreBonus[], level: number): ScoreBonus[] {
  const left = [...bonuses];
  for (const { kind, source } of gave) {
    const at = OF_A_LEVEL.includes(kind) ? left.map((b) => b.kind === kind && b.source === source && b.level === level).lastIndexOf(true) : -1;
    if (at >= 0) left.splice(at, 1);
  }
  return left;
}
