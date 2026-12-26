// Added for Mistwarden on 2026-12-22.
// ============================================
// Dev page /dev/log-rows: the new log rows with entries typed from the approved sketch, at the side panel's 384 px, the phone's
// 390 and 360, and wide. `?w=384|390|360|wide` shows one width, `?set=evening|long|states` one set, `?open=all` opens every row (or `?open=key,key` those),
// `?theme=<id>` applies a theme. Nothing in the app mounts these rows yet.
// ============================================

import { useEffect } from 'react';
import LogStream from '@/components/campaign/log/LogStream';
import { PRESET_THEMES, applyThemeColors, getThemeById } from '@/themes';
import { EVENING, LONG, STATES, openable } from './logRows/samples';

const SETS = { evening: EVENING, long: LONG, states: STATES };
// The panel's padding is 6 px at its side, 4 px on the narrow phone.
const WIDTHS = { '384': 'w-96 px-1.5', '390': 'w-[24.375rem] px-1.5', '360': 'w-[22.5rem] px-1', wide: 'w-full max-w-4xl px-1.5' };

export default function LogRowsDev() {
  const query = new URLSearchParams(window.location.search);
  const one = <T extends string>(key: string, from: Record<T, unknown>): T[] => {
    const value = query.get(key) as T;
    return value in from ? [value] : (Object.keys(from) as T[]);
  };
  const theme = query.get('theme');
  useEffect(() => {
    // As in the signed-in app, where a theme is always painted; after the provider's own first paint of the cached one.
    const colors = (theme ? getThemeById(theme) : undefined)?.colors ?? PRESET_THEMES[0].colors;
    const timer = window.setTimeout(() => applyThemeColors(colors), 100);
    return () => window.clearTimeout(timer);
  }, [theme]);

  return (
    <main className="flex min-h-page flex-wrap items-start justify-center gap-6 bg-canvas py-4 text-ink">
      {one('w', WIDTHS).flatMap((width) => one('set', SETS).map((set) => (
        <section key={`${width}-${set}`} aria-label={`${set} at ${width}`} data-sample={`${set}-${width}`} className={`max-w-full bg-surface pb-3 min-[761px]:rounded-2xl ${WIDTHS[width]}`}>
          <LogStream blocks={SETS[set]} defaultOpen={query.get('open') === 'all' ? openable(SETS[set]) : query.get('open')?.split(',')} />
        </section>
      )))}
    </main>
  );
}
