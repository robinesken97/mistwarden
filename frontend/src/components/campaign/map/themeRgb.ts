// A canvas cannot read a CSS class, so it reads the theme's channel variable (--rgb-*) here.
// Cached per root inline style (applyThemeColors writes the theme there), so a frame costs one string compare.
let cacheKey: string | null = null;
let cache: Record<string, string> = {};

/** `rgb(r, g, b)` or `rgba(r, g, b, a)` of a theme channel such as `bg-surface-light`; `fallback` ('r g b') when unreadable (tests, SSR). */
export function themeRgb(name: string, fallback: string, alpha?: number): string {
  let channels = fallback;
  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    if (root.style.cssText !== cacheKey) { cacheKey = root.style.cssText; cache = {}; }
    channels = cache[name] ??= getComputedStyle(root).getPropertyValue(`--rgb-${name}`).trim() || fallback;
  }
  const [r, g, b] = channels.split(/\s+/);
  return alpha === undefined ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** What a token and its furniture are drawn in: they stay dark on a light theme (the map does not follow it), so there the default theme's channels, `fallback`. */
export function mapRgb(name: string, fallback: string, alpha?: number): string {
  if (typeof document === 'undefined' || document.documentElement.dataset.scheme !== 'light') return themeRgb(name, fallback, alpha);
  const [r, g, b] = fallback.split(' ');
  return alpha === undefined ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${alpha})`;
}
