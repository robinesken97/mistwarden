// Added for Mistwarden on 2026-12-23.
// ============================================
// Dev page /dev/log/foot: the log's foot in its states, at the side panel's 384 px, the phone's 390 and 360.
// `?state=calm|calculator|secret|spectator|paused|error|menu|saved|result` (the dev page presses the keys itself), `?as=dm`,
// `?w=384|390|360`, `?theme=<id>`.
// Nothing in the app mounts the foot yet; the socket and the saved rolls here are samples.
// ============================================

import { useEffect, useMemo, useState } from 'react';
import LogFoot from '@/components/campaign/log/foot/LogFoot';
import { PRESET_THEMES, applyThemeColors, getThemeById } from '@/themes';
import type { useDiceMacros } from '@/hooks/useDiceMacros';
import { CampaignRole, CampaignStatus, type DiceMacro, type DiceRolledEvent } from '@/types';
import { rollLocally } from '@/utils/quickRolls';

/** The states behind a press: the page presses for itself, so a picture or a comparison only needs the address. */
async function press(state: string) {
  const step = () => new Promise((done) => window.setTimeout(done, 150));
  const click = async (selector: string, text?: string) => {
    [...document.querySelectorAll<HTMLElement>(selector)].find((el) => !text || el.textContent === text)?.click();
    await step();
  };
  if (!['calculator', 'secret', 'error', 'menu', 'saved', 'result'].includes(state)) return;
  // As a finger or a mouse would open them: a window opened so shows no focus ring on its X.
  document.dispatchEvent(new PointerEvent('pointerdown'));
  await click('[aria-label^="Write a roll"]');
  if (state === 'menu' || state === 'saved') {
    await click('[aria-label="Saved rolls"]');
    if (state === 'saved') await click('[role="option"]', 'Manage rolls');
    return;
  }
  const input = document.querySelector<HTMLInputElement>('[aria-label="Dice expression"]');
  if (!input) return;
  // React reads a controlled input's value from the native setter's event.
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '2d6 + 3');
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.focus();
  await step();
  if (state === 'result') {
    const name = document.querySelector<HTMLInputElement>('[aria-label="Character"]')!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(name, 'Odo');
    name.dispatchEvent(new Event('input', { bubbles: true }));
    await step();
  }
  if (state === 'secret' || state === 'result') await click('[role="switch"]');
  if (state === 'result' || state === 'error') await click('button[type="submit"]');
}

const WIDTHS = { '384': 'w-96', '390': 'w-[24.375rem]', '360': 'w-[22.5rem]' };
const macro = (id: string, name: string, expression: string, purpose: string | null, characterName: string | null = null): DiceMacro =>
  ({ id, userId: 'me', campaignId: 'dev', name, expression, purpose, characterName, createdAt: '', updatedAt: '' });
const SAMPLES = [macro('m1', 'Random weather', '1d20', 'Weather'), macro('m2', 'Healing potion', '2d4 + 2', null, 'Odo')];

export default function LogFootDev() {
  const query = new URLSearchParams(window.location.search);
  const state = query.get('state') ?? 'calm';
  const gm = query.get('as') === 'dm';
  const width = WIDTHS[query.get('w') as keyof typeof WIDTHS] ?? WIDTHS['384'];
  const theme = query.get('theme');
  useEffect(() => {
    // As in the signed-in app, where a theme is always painted; after the provider's own first paint of the cached one.
    const colors = (theme ? getThemeById(theme) : undefined)?.colors ?? PRESET_THEMES[0].colors;
    const timer = window.setTimeout(() => applyThemeColors(colors), 100);
    return () => window.clearTimeout(timer);
  }, [theme]);

  useEffect(() => {
    const timer = window.setTimeout(() => void press(state), 200);
    return () => window.clearTimeout(timer);
  }, [state]);

  const [macros, setMacros] = useState(SAMPLES);
  const saved = useMemo<ReturnType<typeof useDiceMacros>>(() => ({
    macros, loading: false, error: null, setError: () => {}, saving: false, deletingId: null,
    load: async () => {},
    add: async (f) => { setMacros((cur) => [...cur, macro(`m${cur.length + 1}`, f.name, f.expression, f.purpose || null, f.characterName || null)]); return true; },
    update: async () => true,
    remove: async (doomed) => setMacros((cur) => cur.filter((m) => m.id !== doomed.id)),
  }), [macros]);

  // A socket that answers at once, and sends your own roll back as the server does.
  const socket = useMemo(() => {
    const listeners = new Set<(data: DiceRolledEvent) => void>();
    return {
      isConnected: () => true,
      onDiceRolled: (cb: (data: DiceRolledEvent) => void) => { listeners.add(cb); },
      off: (_event: string, cb?: unknown) => { listeners.delete(cb as (data: DiceRolledEvent) => void); },
      rollDice: async (data: { expression: string; secret?: boolean; characterName?: string; purpose?: string }) => {
        if (state === 'error') return { ok: false as const, error: 'Rate limit exceeded. Try again shortly.' };
        const sent = { ...rollLocally(data.expression, { id: 'me', displayName: 'Me' }, data.characterName, data.purpose), secret: !!data.secret };
        listeners.forEach((cb) => cb(sent));
        return { ok: true as const, id: 'dev' };
      },
    };
  }, [state]);

  return (
    <main className="flex min-h-page items-end justify-center bg-canvas py-4 text-ink">
      {/* The panel card's 1 px edge: the foot inside is 2 px narrower than the panel. */}
      <section className={`${width} border border-t-0 border-float-edge bg-surface`}>
        <LogFoot
          campaign={{ status: state === 'paused' ? CampaignStatus.PAUSED : CampaignStatus.ACTIVE }}
          role={state === 'spectator' ? CampaignRole.SPECTATOR : gm ? CampaignRole.GM : CampaignRole.PLAYER}
          user={{ id: 'me', displayName: 'Me' }}
          socket={socket}
          connected
          addLocalRoll={() => {}}
          saved={saved}
        />
      </section>
    </main>
  );
}
