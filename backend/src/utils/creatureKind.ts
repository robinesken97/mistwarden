// Mistwarden, 2026-12-11: a creature's type as the Library's type filter names it.
// Keep in step with creatureKind in frontend/src/utils/libraryRowContent.ts (which reads the stat block's type line first).

/** "Medium humanoid (goblinoid)" is "Humanoid", "" when there is none. */
export function creatureKind(typeLine: string): string {
  const plain = typeLine
    .replace(/\s*\([^)]*\)/g, '')
    .replace(/\b(?:tiny|small|medium|large|huge|gargantuan)\b(?:\s+or\s+)?/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  return plain.charAt(0).toUpperCase() + plain.slice(1);
}
