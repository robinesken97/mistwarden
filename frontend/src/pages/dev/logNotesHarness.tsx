// Added for Mistwarden on 2026-12-15.
// ============================================
// The shared frame of /dev/log and /dev/notes: the contexts and the container
// the real panels sit in, with sample data. Nothing is saved, no server or
// socket is needed. Dev only (App.tsx loads the pages behind
// import.meta.env.DEV, so a production build has none of it).
//
// The containers copy the class strings of DesktopTable.tsx (rail section
// 566 to 577, dock 530 to 548, panelBody 449 to 460, header 473 to 485) and
// SessionPanels.tsx (the tab panel's pad). They are copies, not imports: if
// DesktopTable changes, this file drifts (checked 2026-12-15 against dev
// 3bd1bfd5).
//
// Query flags shared by both pages:
//   ?player   a player's view (Ilse), else the GM (Arlo)
// Names are invented, nothing from a real campaign.
// ============================================

import { useEffect, useState, type ReactNode } from 'react';
import { ChevronDown, PanelLeftClose } from 'lucide-react';
import { AuthContext } from '@/contexts/AuthContext';
import { CampaignContext } from '@/contexts/CampaignContext';
import { LayoutProvider } from '@/contexts/LayoutContext';
import { WebSocketContext } from '@/contexts/WebSocketContext';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { COMPACT_LAYOUT_QUERY, PHONE_QUERY, SIDEWAYS_QUERY, type TableLayout } from '@/constants/layout';
import { useGameStore } from '@/stores/gameStore';
import { useTableChrome } from '@/stores/tableChromeStore';
import { PanelHeader } from '@/components/ui/PanelHeader';
import { SHEET_WIDTH } from '@/components/campaign/compact/BottomSheet';
import { WIDE_TAB_LOOKS, wideTabSubtitle, type SessionTab } from '@/components/campaign/sessionTabs';
import { cn } from '@/utils/cn';
import type { CampaignMembership } from '@/types';

export const QUERY = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams();
export const has = (flag: string) => QUERY.has(flag);
export const PLAYER = has('player');

/** An ISO time `minutes` before now, so a retake reads the same ("5 minutes ago"). */
export const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

const member = (userId: string, displayName: string, role: string, characterIds: string[] = []): CampaignMembership => ({
  id: `m-${userId}`, userId, campaignId: 'dev', role, characterIds, joinedAt: '2026-12-01T00:00:00.000Z', user: { id: userId, displayName },
}) as unknown as CampaignMembership;

export const ME = PLAYER ? { id: 'p1', displayName: 'Ilse' } : { id: 'dm', displayName: 'Arlo' };
export const CAMPAIGN_ID = 'dev';

/** Cooldown on by `?cooldown` (the chat's Wait line), the rest of the campaign as a settings page would have it. */
const CAMPAIGN = {
  id: CAMPAIGN_ID, name: 'The Lantern Road', gameSystem: 'FIFTH_EDITION', status: 'ACTIVE',
  chatCooldownEnabled: has('cooldown'), chatCooldownSeconds: 99, ownerId: 'dm', userRole: PLAYER ? 'PLAYER' : 'GM', rules: {}, automation: {},
  memberships: [member('dm', 'Arlo', 'GM'), member('p1', 'Ilse', 'PLAYER', ['c1']), member('p2', 'Tomas', 'PLAYER'), member('p3', 'Mara', 'PLAYER'), member('s1', 'Wren', 'SPECTATOR')],
  characters: [],
};
const CAMPAIGN_CONTEXT = { campaign: CAMPAIGN, userRole: PLAYER ? 'PLAYER' : 'GM', refreshCampaign: async () => {}, trackEncumbrance: false } as never;
const AUTH = { user: ME } as never;

type Listener = (data: never) => void;
/** A socket that holds the chat's listeners, so a page can push a message in, and answers a send as the page's flag says. */
export const FAKE_SOCKET = (() => {
  const listeners = new Map<string, Set<Listener>>();
  const on = (event: string) => (cb: Listener) => { (listeners.get(event) ?? listeners.set(event, new Set()).get(event)!).add(cb); };
  return {
    onChatMessage: on('chat.message'),
    onChatSystem: on('chat.system'),
    onDiceRolled: on('dice.rolled'),
    onDiceRolledSecret: on('dice.rolled.secret'),
    onCombatEvent: on('combat.event'),
    onDiceHistoryCleared: on('dice.historyCleared'),
    onDocumentsChanged: on('documents.changed'),
    onGalleryChanged: on('gallery.changed'),
    off: (event: string, cb?: Listener) => { if (cb) listeners.get(event)?.delete(cb); else listeners.delete(event); },
    /** Pushes a broadcast to the chat as if the server had sent it. */
    emit: (event: string, data: unknown) => listeners.get(event)?.forEach((cb) => cb(data as never)),
    sendChatMessage: (): Promise<unknown> => (has('sending') ? new Promise(() => {}) : has('notsent') ? Promise.resolve({ ok: false, error: 'The session is paused.' }) : Promise.resolve({ ok: true, id: `m-${Date.now()}` })),
  };
})();
const SOCKET_CONTEXT = { socket: FAKE_SOCKET, joinedEpoch: 1, status: 'connected', error: null, reconnectCount: 0, connect: async () => {}, disconnect: () => {}, reconnect: async () => {} } as never;

/** Runs `step` once, `delay` ms after the page has drawn; for the states a panel keeps in its own state (a note opened, a dialog). */
export function useDrive(step: () => void | Promise<void>, delay = 600) {
  useEffect(() => {
    const t = setTimeout(() => { void step(); }, delay);
    return () => clearTimeout(t);
    // Once per page load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

export const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** The first element matching `find`, polled for up to 3 s (a list that loads, a menu that opens). */
export async function waitFor<T extends Element>(find: () => T | null | undefined, ms = 3000): Promise<T | null> {
  const end = Date.now() + ms;
  while (Date.now() < end) { const el = find(); if (el) return el; await wait(50); }
  return null;
}

/** A button or segment by its visible text or its aria-label (exact, trimmed). */
export const button = (name: string, within: ParentNode = document) =>
  [...within.querySelectorAll<HTMLElement>('button, [role=button], [role=radio], [role=menuitem], [role=tab]')]
    .find((b) => (b.getAttribute('aria-label') ?? b.textContent ?? '').trim() === name) ?? null;

/** Types into a controlled field the way a keyboard would, so React sees the change. */
export function type(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) {
  const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value);
  el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
}

/** The contexts a campaign panel reads, the table's arrangement from the same three media queries as CampaignPage. */
export function Harness({ tab, children }: { tab: SessionTab; children: ReactNode }) {
  useState(() => useGameStore.setState({ sessionShown: true, sessionTab: tab, onlineUserIds: new Set(['dm', 'p1', 'p3']) }));
  const compact = useMediaQuery(COMPACT_LAYOUT_QUERY);
  const sideways = useMediaQuery(SIDEWAYS_QUERY);
  const phone = useMediaQuery(PHONE_QUERY);
  const layout: TableLayout = !compact ? 'wide' : sideways ? 'phone-landscape' : phone ? 'phone' : 'tablet';
  return (
    <AuthContext.Provider value={AUTH}>
      <CampaignContext.Provider value={CAMPAIGN_CONTEXT}>
        <WebSocketContext.Provider value={SOCKET_CONTEXT}>
          <LayoutProvider compact={compact} layout={layout}>{children}</LayoutProvider>
        </WebSocketContext.Provider>
      </CampaignContext.Provider>
    </AuthContext.Provider>
  );
}

/** What stands beside the rail where the map is: a plain field, so the rail's edge and width read. */
const MAP = <div aria-hidden="true" className="min-w-0 flex-1 bg-canvas" />;

/**
 * A session tab's panel in its container: on the wide layout the rail beside the map (384 px) with the
 * tall header and the panel's header slot; below 1024 px the dock (a sheet at the screen's foot, 40 rem tall here).
 * `library` instead draws a Library panel (Documents) in the panel slot, as CampaignPage does.
 */
export function PanelFrame({ tab, children, library = false }: { tab: SessionTab; children: ReactNode; library?: boolean }) {
  const compact = useMediaQuery(COMPACT_LAYOUT_QUERY);
  const phone = useMediaQuery(PHONE_QUERY);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useEffect(() => {
    useTableChrome.setState({ panelHeader: slot && !library ? { tab, el: slot } : null });
    return () => useTableChrome.setState({ panelHeader: null });
  }, [slot, tab, library]);
  const look = WIDE_TAB_LOOKS[tab];
  const isGM = !PLAYER;
  const header = (
    <PanelHeader
      className="border-b border-hairline"
      icon={look.icon}
      title={look.label}
      subtitle={wideTabSubtitle(tab, isGM)}
      actions={<>
        <div ref={setSlot} className="flex shrink-0 items-center gap-u4 text-[0.8125rem] text-ink-muted" />
        <button type="button" aria-label="Fold panel" title="Fold panel" className="touch-hit inline-flex size-10 shrink-0 items-center justify-center rounded-[12px] border border-ink/18 text-ink-secondary hover:bg-ink/5 hover:text-ink">
          {compact ? <ChevronDown className="w-4 h-4" aria-hidden="true" /> : <PanelLeftClose className="w-4 h-4" aria-hidden="true" />}
        </button>
      </>}
    />
  );
  const pad = compact ? 'px-4 py-2' : 'p-4';
  const body = (
    <div className="relative min-h-0 flex-1">
      <div className={cn('absolute inset-0', compact && 'finger-controls')}>
        <div role="tabpanel" aria-label={look.label} className={cn('absolute inset-0 overflow-hidden', pad)}>{children}</div>
      </div>
    </div>
  );
  const panelWidth = 'w-96';
  if (!compact) {
    return (
      <div className="flex h-[47.5rem] min-w-0">
        <section aria-label={look.label} className={cn('relative shrink-0 overflow-hidden border-r border-hairline bg-[color-mix(in_srgb,var(--color-surface)_30%,var(--color-canvas))]', panelWidth)}>
          {library
            ? <div className={cn('absolute inset-y-0 left-0 z-10 flex flex-col overflow-y-auto bg-inherit', panelWidth)}>{children}</div>
            : <div className={cn('flex h-full flex-col', panelWidth)}>{header}{body}</div>}
        </section>
        {MAP}
      </div>
    );
  }
  return (
    <div className="flex h-[45rem] flex-col justify-end bg-canvas">
      <section aria-label={look.label} className={cn('flex h-[40rem] flex-col overflow-hidden rounded-t-2xl border-t border-float-edge bg-surface shadow-[0_-8px_24px_rgb(0_0_0/0.25)]', SHEET_WIDTH, phone ? 'w-full' : '')}>
        {library ? <div className="finger-controls flex min-h-0 flex-1 flex-col overflow-y-auto">{children}</div> : <>{header}{body}</>}
      </section>
    </div>
  );
}
