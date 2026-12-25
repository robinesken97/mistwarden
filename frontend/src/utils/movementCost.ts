// Added for Mistwarden on 2026-12-14 (C-p08).
// ============================================
// Movement on a square grid: what a move costs, and the turn's budget
// (SRD 5.1, Movement and Position: Difficult Terrain, Climbing and Swimming,
// Being Prone; Actions in Combat: Dash; Falling).
//
// The same file, byte for byte, in backend/src/utils and frontend/src/utils
// (visionParity.test.ts). The server counts the feet a combatant moved on its
// turn with it and refuses a move past the speed (services/movement.ts); the
// measure tool draws the same costs square by square, so the two never
// disagree. Both only while the campaign's `automation.movement` is on
// (movementRule).
//
// Cells are grid squares as token positions count them: x from the left, y
// from the bottom. A token's footprint is its size in squares from there.
// ============================================

export interface Cell {
  x: number;
  y: number;
}

export interface MoveRules {
  feetPerSquare: number;
  /** flat: every diagonal one square (5E); alternating: every second diagonal two (Fantasy d20). */
  diagonalRule?: 'flat' | 'alternating';
  /** The map's difficult squares (difficultCellSet). */
  difficult: ReadonlySet<string>;
  /**
   * Squares where each foot costs more than difficult terrain's 2, by cellKey: the feet a foot costs there (Plant
   * Growth, Wall of Thorns: 4; utils/areaGeometry.ts areaMovementCosts). Not added to difficult terrain: the dearer counts.
   */
  costly?: ReadonlyMap<string, number>;
  /** The moving token's size in squares; 1 by 1 when missing. */
  size?: { width: number; height: number } | null;
  /**
   * Climbing or swimming without a climbing or swimming speed: each foot costs 1 extra foot, added to what difficult
   * terrain costs (moveMultiplier). The caller decides it (moveIsSlowed).
   */
  slowed?: boolean;
}

/** The kind of a move, by the speed it uses (TurnEconomy.moving; SRD 5.1, Using Different Speeds). No value: not chosen, which is not the same as walking. */
export const MOVE_MODES = ['walk', 'climb', 'swim', 'fly', 'burrow'] as const;
export type MoveMode = (typeof MOVE_MODES)[number];

/**
 * Whether each foot costs 1 extra: crawling, which is all a prone creature can do, or climbing or swimming without the
 * speed for it (SRD 5.1, Climbing, Swimming, Crawling; Being Prone). `conditions`: the mover's token's.
 */
export function moveIsSlowed(mode: MoveMode | null | undefined, speeds: { climb?: number | null; swim?: number | null }, conditions?: readonly string[] | null): boolean {
  if (conditions?.some((c) => typeof c === 'string' && c.trim().toLowerCase() === 'prone')) return true;
  if (mode !== 'climb' && mode !== 'swim') return false;
  const speed = speeds[mode];
  return !(typeof speed === 'number' && speed > 0);
}

/**
 * What one foot costs: 1, plus 1 into difficult terrain, plus 1 while climbing or swimming without the speed (3 for
 * both). `ground`: what a foot of the ground costs where it costs more than that (Plant Growth's 4), in place of the 1
 * and the difficult terrain's 1; climbing or swimming adds its foot on top.
 */
export function moveMultiplier(difficult: boolean, slowed: boolean, ground = 1): number {
  return Math.max(1 + (difficult ? 1 : 0), ground) + (slowed ? 1 : 0);
}

export const cellKey = (cell: Cell): string => `${cell.x},${cell.y}`;

/** A map's stored difficult squares as a set of cellKey, the malformed ones left out. */
export function difficultCellSet(stored: unknown): Set<string> {
  const cells = Array.isArray(stored) ? stored : [];
  const keys = new Set<string>();
  for (const c of cells) {
    if (c && typeof c === 'object' && Number.isInteger((c as Cell).x) && Number.isInteger((c as Cell).y)) keys.add(cellKey(c as Cell));
  }
  return keys;
}

/**
 * The squares a token's origin passes on a straight line from `from` to `to`:
 * one per step, a diagonal step counting one, `to` included and `from` not.
 * Positions between squares are taken to the nearest square first.
 */
export function straightPath(from: Cell, to: Cell): Cell[] {
  const a = { x: Math.round(from.x), y: Math.round(from.y) };
  const b = { x: Math.round(to.x), y: Math.round(to.y) };
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const steps = Math.max(Math.abs(dx), Math.abs(dy));
  const path: Cell[] = [];
  for (let i = 1; i <= steps; i++) path.push({ x: a.x + Math.round((dx * i) / steps), y: a.y + Math.round((dy * i) / steps) });
  return path;
}

/** Whether any square of a token's footprint at `cell` is difficult terrain, and the dearest foot of ground under it (1 where none costs more). */
function groundUnder(cell: Cell, rules: MoveRules): { difficult: boolean; ground: number } {
  const width = Math.max(1, Math.ceil(rules.size?.width ?? 1));
  const height = Math.max(1, Math.ceil(rules.size?.height ?? 1));
  let difficult = false;
  let ground = 1;
  for (let dx = 0; dx < width; dx++) {
    for (let dy = 0; dy < height; dy++) {
      const key = cellKey({ x: cell.x + dx, y: cell.y + dy });
      if (rules.difficult.has(key)) difficult = true;
      ground = Math.max(ground, rules.costly?.get(key) ?? 1);
    }
  }
  return { difficult, ground };
}

/**
 * What each step of `path` costs in feet, from `from`: a square is the map's
 * feet per square, twice that where the token's footprint enters difficult
 * terrain, four times where it enters Plant Growth's overgrowth (`costly`),
 * once more while climbing or swimming without the speed (`slowed`);
 * on the alternating rule every second diagonal counts two squares.
 */
export function stepCosts(from: Cell, path: readonly Cell[], rules: MoveRules): number[] {
  let prev = { x: Math.round(from.x), y: Math.round(from.y) };
  let diagonals = 0;
  return path.map((cell) => {
    let squares = 1;
    if (cell.x !== prev.x && cell.y !== prev.y) {
      diagonals += 1;
      if (rules.diagonalRule === 'alternating' && diagonals % 2 === 0) squares = 2;
    }
    prev = cell;
    const under = groundUnder(cell, rules);
    return squares * rules.feetPerSquare * moveMultiplier(under.difficult, rules.slowed === true, under.ground);
  });
}

/** The feet a move along `path` from `from` costs (stepCosts added up). */
export function pathCostFt(from: Cell, path: readonly Cell[], rules: MoveRules): number {
  return stepCosts(from, path, rules).reduce((sum, ft) => sum + ft, 0);
}

/** The feet of a straight line from `from` to `to`, terrain left out: how far a spell's range reaches. */
export function gridFeet(from: Cell, to: Cell, feetPerSquare: number, diagonalRule?: 'flat' | 'alternating'): number {
  return pathCostFt(from, straightPath(from, to), { feetPerSquare, diagonalRule, difficult: new Set() });
}

/**
 * The campaign's movement rule (`automation.movement`): `auto` counts the feet moved on a turn and stops the creature at
 * its speed, `manual` counts nothing and says nothing. Two states: a stored `suggest` reads as `auto`. A campaign from
 * before the rule has no value: `manual` where every rule it stored is by hand (the Table preset), else `auto`.
 */
export function movementRule(automation: unknown): 'auto' | 'manual' {
  const stored = automation && typeof automation === 'object' ? (automation as Record<string, unknown>) : {};
  if (stored.movement !== undefined) return stored.movement === 'manual' ? 'manual' : 'auto';
  // `dice` and `reactionTimeout` are no rules with a mode.
  const modes = Object.entries(stored).filter(([key, mode]) => key !== 'dice' && key !== 'reactionTimeout' && mode !== undefined).map(([, mode]) => mode);
  return modes.length > 0 && modes.every((mode) => mode === 'manual') ? 'manual' : 'auto';
}

/** What a turn's Dashes leave on the economy: `dashed`, and how many (`dashes`, one where only the flag says so). */
type Dashed = { dashed?: boolean; dashes?: number };

/** The feet a combatant may move this turn: its speed for how it moves, and the same again for each Dash it took. */
export function movementBudgetFt(speedFt: number, economy: Dashed): number {
  return speedFt * (economy.dashed ? 1 + (economy.dashes ?? 1) : 1);
}

/** The feet left this turn; below 0 where the speed dropped after the move. */
export function movementLeftFt(speedFt: number, economy: Dashed & { movementFt: number }): number {
  return movementBudgetFt(speedFt, economy) - economy.movementFt;
}

/**
 * The speed standing up is reckoned from: the walking speed, not a faster flying one. A creature with no walking speed
 * (a printed 0, or none known) stands by its best speed, else it could never get up. `bestFt`: its largest speed.
 */
export function standUpSpeedFt(walkFt: number | null | undefined, bestFt: number | null): number | null {
  return walkFt ? walkFt : bestFt;
}

/**
 * What standing up from prone costs: half the creature's speed (SRD 5.1, Being Prone), rounded down to whole feet.
 * The speed is standUpSpeedFt's, before Dash.
 */
export function standUpCostFt(speedFt: number): number {
  return Math.max(0, Math.floor(speedFt / 2));
}

/**
 * Why the creature cannot stand up now, or null: "You can't stand up if you don't have enough movement left, or if
 * your speed is 0" (SRD 5.1, Being Prone). A speed of 0 (grappled, restrained, exhaustion 5) leaves no movement.
 * `bestFt`: the largest speed the creature has, which its movement is measured by (a flyer stands and flies on).
 */
export function standUpRefusal(speedFt: number, economy: Dashed & { movementFt: number }, bestFt = speedFt): string | null {
  if (!(speedFt > 0)) return 'Speed 0: the creature cannot stand up.';
  const cost = standUpCostFt(speedFt);
  if (movementLeftFt(bestFt, economy) < cost) return `Standing up takes ${cost} ft of movement: not enough left this turn.`;
  return null;
}

/** The most falling damage: 20d6 (SRD 5.1, Falling). */
export const FALL_MAX_DICE = 20;

/**
 * The bludgeoning damage of a fall of `feet` (SRD 5.1, Falling): 1d6 for every 10 feet fallen, to a maximum of 20d6;
 * a fall shorter than 10 feet deals none. The creature lands prone unless it avoids taking damage from the fall.
 */
export function fallingDamage(feet: number): { dice: number; expression: string | null; prone: boolean } {
  const dice = Number.isFinite(feet) && feet > 0 ? Math.min(FALL_MAX_DICE, Math.floor(feet / 10)) : 0;
  return { dice, expression: dice > 0 ? `${dice}d6` : null, prone: dice > 0 };
}
