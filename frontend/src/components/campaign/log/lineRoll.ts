// Added for Mistwarden on 2026-12-22.
import type { logParts } from '@/utils/logLine';

/** The roll in a line's text ("8d6 = 27", "1d20 = 5: the row"): its expression and what follows the total, and the total itself. */
const LINE_ROLL = /^(.*?)\s*=\s*(-?\d+)(.*)$/;

/** The roll a line's text carries after its " · ": its expression (with what follows the total) and the total; null without a total. */
export function lineRoll(p: ReturnType<typeof logParts>): { expression: string; total: string } | null {
  const rest = p?.slice(3) ?? [];
  const roll = rest.length >= 2 && rest[rest.length - 2].text.trim() === '·' ? rest[rest.length - 1].text : null;
  const m = roll?.match(LINE_ROLL);
  return m ? { expression: `${m[1]}${m[3]}`.trim(), total: m[2] } : null;
}
