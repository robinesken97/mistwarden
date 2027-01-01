// Added for Mistwarden on 2026-12-23.
// ============================================
// Dev page /dev/log/foot: the log's head and foot in their states, at the side panel's 384 px, the phone's 390 and 360.
// `?state=calm|calculator|secret|spectator|paused|error|menu|saved|result`, for the message box
// `write|rollit|whisper|sendto|sendleft|gone|limit|cooldown`, for the head `more|clear|joins` (with `as=dm`). The dev page
// presses the controls itself. `?as=dm`, `?w=384|390|360`, `?theme=<id>`, `?peer=<name>` renames the fourth member.
// Nothing in the app mounts the log yet; the socket, the members and the saved rolls here are samples.
// ============================================

import { useEffect, useMemo, useState } from 'react';
import { PanelLeftClose } from 'lucide-react';
import LogComposer from '@/components/campaign/log/foot/LogComposer';
import LogFoot from '@/components/campaign/log/foot/LogFoot';
import LogHeadActions from '@/components/campaign/log/foot/LogHeadActions';
import { WIDE_TAB_LOOKS } from '@/components/campaign/sessionTabs';
import IconButton from '@/components/ui/IconButton';
import { PanelHeader } from '@/components/ui/PanelHeader';
import { COMPACT_LAYOUT_QUERY } from '@/constants/layout';
import { LayoutProvider } from '@/contexts/LayoutContext';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { useGameStore } from '@/stores/gameStore';
import { PRESET_THEMES, applyThemeColors, getThemeById } from '@/themes';
import type { useDiceMacros } from '@/hooks/useDiceMacros';
import { CampaignRole, type CampaignMembership, type DiceMacro, type DiceRolledEvent } from '@/types';
import { rollDice as rollExpression } from '@/utils/dice-parser';

/** A roll as the server would send it back. */
function rollLocally(
  expression: string,
  user: { id: string; displayName: string },
  characterName?: string,
  purpose?: string,
): DiceRolledEvent {
  const breakdown = rollExpression(expression);
  return {
    userId: user.id,
    userName: user.displayName,
    characterName: characterName?.trim() || null,
    expression,
    result: breakdown.total,
    breakdown,
    purpose: purpose?.trim() || null,
    timestamp: new Date().toISOString(),
    secret: false,
  };
}

const LONG = 'The captain keeps the key on a cord under his collar. '.repeat(18);
const TYPED: Record<string, string> = {
  write: 'Behind the crates, I wait for his back to turn.', rollit: '2d6 + 3', whisper: 'Behind the crates, then.',
  gone: 'Behind the crates, then.', limit: LONG, cooldown: 'Stay close. I take the bridge.',
};

/** React reads a controlled field's value from the native setter's event. */
function type(field: HTMLInputElement | HTMLTextAreaElement, value: string) {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')!.set!.call(field, value);
  field.dispatchEvent(new Event('input', { bubbles: true }));
}

/** The states behind a press: the page presses for itself, so a picture or a comparison only needs the address. */
async function press(state: string, leave: () => void, peer: string) {
  const step = () => new Promise((done) => window.setTimeout(done, 150));
  const click = async (selector: string, text?: string) => {
    [...document.querySelectorAll<HTMLElement>(selector)].find((el) => !text || el.textContent?.includes(text))?.click();
    await step();
  };
  if (state === 'calm' || state === 'spectator' || state === 'paused') return;
  // As a finger or a mouse would open them: a window opened so shows no focus ring on its X.
  document.dispatchEvent(new PointerEvent('pointerdown'));
  if (state === 'more' || state === 'clear' || state === 'joins') {
    await click('button[title="More"]');
    if (state !== 'more') await click('[role="menuitem"], [data-action-sheet-page] button', state === 'clear' ? 'roll history' : 'join and leave');
    return;
  }
  const box = document.querySelector<HTMLTextAreaElement>('[aria-label="Chat message"]');
  if (state in TYPED || state === 'sendto' || state === 'sendleft') {
    if (!box) return;
    if (state === 'sendleft') {
      // Somebody chosen, then gone, and the list opened again: they stay in it, marked.
      await click('[aria-label="Send to"]');
      await click('[role="option"]', 'Mira');
      leave();
      await step();
      await click('[aria-label="Send to"]');
      return;
    }
    if (state === 'sendto' || state === 'whisper' || state === 'gone') {
      await click('[aria-label="Send to"]');
      if (state === 'sendto') return;
      await click('[role="option"]', state === 'gone' ? 'Mira' : peer);
    }
    box.focus();
    type(box, TYPED[state]);
    await step();
    if (state === 'gone') leave();
    if (state === 'cooldown') await click('button[aria-label="Send message"]');
    if (state === 'cooldown') type(box, 'And one more thing.');
    return;
  }
  await click('[aria-label^="Write a roll"]');
  if (state === 'menu' || state === 'saved') {
    await click('[aria-label="Saved rolls"]');
    if (state === 'saved') await click('[role="option"]', 'Manage rolls');
    return;
  }
  const input = document.querySelector<HTMLInputElement>('[aria-label="Dice expression"]');
  if (!input) return;
  type(input, '2d6 + 3');
  input.focus();
  await step();
  if (state === 'result') {
    type(document.querySelector<HTMLInputElement>('[aria-label="Character"]')!, 'Odo');
    await step();
  }
  if (state === 'secret' || state === 'result') await click('[role="switch"]');
  if (state === 'result' || state === 'error') await click('button[type="submit"]:not([aria-label])');
}

const member = (userId: string, displayName: string, role: CampaignRole) =>
  ({ userId, role, characterIds: [], user: { id: userId, displayName } }) as unknown as CampaignMembership;
const MEMBERS = [member('nora', 'Nora', CampaignRole.GM), member('mira', 'Mira', CampaignRole.PLAYER), member('lukas', 'Lukas', CampaignRole.PLAYER),
  member('tomasz', 'Tomasz', CampaignRole.PLAYER), member('odo', 'Odo', CampaignRole.PLAYER)];
const ONLINE = new Set(['nora', 'mira', 'lukas', 'odo']);
/** A name far too long for the list's row (`?state=sendleft`). */
const LONG_NAME = 'Tamsin Underbough-Thistlewood, Keeper of the Third Lantern';

const WIDTHS = { '384': 'w-96', '390': 'w-[24.375rem]', '360': 'w-[22.5rem]' };
const macro = (id: string, name: string, expression: string, purpose: string | null, characterName: string | null = null): DiceMacro =>
  ({ id, userId: 'me', campaignId: 'dev', name, expression, purpose, characterName, createdAt: '', updatedAt: '' });
const SAMPLES = [macro('m1', 'Random weather', '1d20', 'Weather'), macro('m2', 'Healing potion', '2d4 + 2', null, 'Odo'), macro('m3', 'Longsword', '1d20+7', 'Longsword Attack', 'Brann'),
  macro('m4', 'Fireball', '8d6', null), macro('m5', 'Stealth', '2d20kh1+5', null), macro('m6', 'A rather long name for a saved roll', '1d12+1d6+4', null)];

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

  const peer = query.get('peer') ?? (state === 'sendleft' ? LONG_NAME : null);
  const [members, setMembers] = useState(() => MEMBERS.map((m) => (m.userId === 'tomasz' && peer ? member('tomasz', peer, m.role) : m)));
  const [showSecret, setShowSecret] = useState(true);
  useState(() => useGameStore.setState({ onlineUserIds: ONLINE }));
  const compact = useMediaQuery(COMPACT_LAYOUT_QUERY);
  useEffect(() => {
    const timer = window.setTimeout(() => void press(state, () => setMembers((cur) => cur.filter((m) => m.userId !== 'mira')), peer ?? 'Nora'), 200);
    return () => window.clearTimeout(timer);
  }, [state, peer]);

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
      clearDiceHistory: async () => ({ ok: true as const }),
      rollDice: async (data: { expression: string; secret?: boolean; characterName?: string; purpose?: string }) => {
        if (state === 'error') return { ok: false as const, error: 'Rate limit exceeded. Try again shortly.' };
        const sent = { ...rollLocally(data.expression, { id: 'me', displayName: 'Me' }, data.characterName, data.purpose), secret: !!data.secret };
        listeners.forEach((cb) => cb(sent));
        return { ok: true as const, id: 'dev' };
      },
    };
  }, [state]);

  const role = state === 'spectator' ? CampaignRole.SPECTATOR : gm ? CampaignRole.GM : CampaignRole.PLAYER;
  const me = gm ? 'nora' : 'odo';

  return (
    <LayoutProvider compact={compact} layout={compact ? 'phone' : 'wide'}>
      <main className="flex min-h-page items-end justify-center bg-canvas py-4 text-ink">
        {/* The panel card's 1 px edge: what is inside is 2 px narrower than the panel. The list between is /dev/log/stream. */}
        <section className={`${width} border border-float-edge bg-surface`}>
          <PanelHeader
            icon={WIDE_TAB_LOOKS.log.icon}
            title="Dice and chat"
            subtitle="Rolls and messages"
            actions={<>
              <LogHeadActions role={role} hasSecret showSecret={showSecret} onShowSecret={setShowSecret} socket={socket} hasRolls onRemoveJoinLeave={async () => true} />
              <IconButton ghost icon={PanelLeftClose} label="Collapse" />
            </>}
          />
          <div className="h-72" />
          <LogFoot
            campaign={{ id: 'dev' }}
            onAskCheck={gm ? () => {} : undefined}
            role={role}
            user={{ id: me, displayName: gm ? 'Nora' : 'Odo' }}
            socket={socket}
            connected
            saved={saved}
          >
            {(roll) => (
              <LogComposer
                campaign={{ memberships: members, characters: [], chatCooldownEnabled: state === 'cooldown', chatCooldownSeconds: 30 }}
                user={{ id: me }}
                onSend={() => true}
                roll={roll}
              />
            )}
          </LogFoot>
        </section>
      </main>
    </LayoutProvider>
  );
}
