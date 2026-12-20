/** The dice a roll entry's die button shows. 100 is drawn as the percentile d10, and an odd size (d3, d7) as the plain cube. */
export type DieFace = 4 | 6 | 8 | 10 | 12 | 20;

const FACES: ReadonlySet<number> = new Set([4, 6, 8, 10, 12, 20]);

/**
 * Which die the formula is drawn with. Any d20 wins (a test is a d20 test even as `1d20+1d4`), otherwise the first die
 * term. null for a formula with no dice (a flat number).
 */
export function dieForExpression(expression: string): DieFace | null {
  const sizes = [...expression.matchAll(/\d*d(\d+)/gi)].map((match) => Number(match[1]));
  if (sizes.length === 0) return null;
  const size = sizes.includes(20) ? 20 : sizes[0]!;
  if (size === 100) return 10;
  return FACES.has(size) ? (size as DieFace) : 6;
}

/** `1d20+7` as `1d20 + 7`, the way a roll entry's headline reads; every sign between terms (`2d6 - 1 + 1d4`) gets the same spaces, a leading one stays on its number. */
export function formatFormula(expression: string): string {
  return expression.replace(/\s*([+-])\s*/g, (_, sign: string, at: number) => (at === 0 ? sign : ` ${sign} `)).trim();
}

/** `1d6+3` as `1d6 + 3`, the way a sentence reads it (an attack's "Hit: 1d6 + 3 piercing damage", as a creature's stat block writes it). */
export function formulaInWords(expression: string): string {
  return expression.replace(/\s*([+-])\s*/g, ' $1 ').trim();
}
