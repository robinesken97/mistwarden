// Added for Mistwarden on 2027-01-01.
// ============================================
// Member colours: each member of a campaign holds their own, by which the
// table knows their laser pointer, pings and new drawings (Robin 28.12.).
// The same file in backend/src/utils and frontend/src/utils: change both.
//
// Not themed: they are drawn over arbitrary map images. None is the gold of
// the initiative turn ring.
// ============================================

/** Twelve, two whole rows of the six-column swatch grid. */
export const PLAYER_COLORS = [
  '#e05252', // red
  '#e0873f', // orange
  '#d9c33c', // yellow
  '#5fbf5f', // green
  '#3fbfa3', // teal
  '#45a8e0', // sky
  '#5b6fe0', // indigo
  '#9b5fd9', // violet
  '#d95fb0', // magenta
  '#b0785a', // clay
  '#e8e6df', // white
  '#8fa0b8', // slate
] as const;

export const PLAYER_COLOR_NAMES = ['Red', 'Orange', 'Yellow', 'Green', 'Teal', 'Sky', 'Indigo', 'Violet', 'Magenta', 'Clay', 'White', 'Slate'] as const;

/** A light, saturated colour at this hue, as hex. */
function hueColor(hue: number): string {
  const channel = (n: number) => {
    const k = (n + hue / 30) % 12;
    return Math.round(255 * (0.6 - 0.24 * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0');
  };
  return `#${channel(0)}${channel(8)}${channel(4)}`;
}

/** The first colour nobody holds; past the twelve, hues a golden angle apart. */
export function freeColor(taken: readonly (string | null | undefined)[]): string {
  const used = new Set(taken.map((c) => c?.toLowerCase()));
  const free = PLAYER_COLORS.find((c) => !used.has(c));
  if (free) return free;
  for (let i = 0; ; i++) {
    const next = hueColor((i * 137.508) % 360);
    if (!used.has(next)) return next;
  }
}
