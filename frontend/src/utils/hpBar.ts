// Added for Mistwarden on 2026-12-05.
/**
 * How much of an HP bar's track the hit points and the temporary ones fill,
 * 0 to 1 each: the hit points from the left, the temporary ones straight
 * after them, the rest empty. Over the maximum, the track grows to hold both.
 */
export function hpBarSpans(hp: { current: number; max: number; temp: number }): { hp: number; temp: number } {
  const current = Math.max(0, hp.current);
  const temp = Math.max(0, hp.temp);
  const whole = Math.max(hp.max, current + temp);
  if (whole <= 0) return { hp: 0, temp: 0 };
  return { hp: current / whole, temp: temp / whole };
}
