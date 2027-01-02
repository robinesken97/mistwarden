// Added for Mistwarden on 2026-12-20.
// ============================================
// /dev/party: the Party tab with sample data, for the pictures and ui-check: a dev-only route (App.tsx, never in a production build).
// The real CampaignRoster and TokenRoster in the box the campaign page gives them (the wide layout's panel, 384 px; the
// phone's sheet, full width, finger-controls), with the panel's tall header. The server is answered here (the roster) and by the harness
// (panelHarness: every other request); the socket applies a hit point change to the store, as the server's echo would, so the stepper works.
// Names are invented.
//
// Query:
//   ?as=gm|player|spectator   who looks (player: Ilse, spectator: Kai); default gm
//   the DM's menus: right-click a character, or "..." on Jonas (a player with no character) and Kai (a spectator), then "Make DM" for its question
//   ?open=0,2                 the rows whose stepper starts open (by their place in the list)
//   ?state=empty|error|loading   the roster's other states
//   ?sketch&dead             Maren is dead, not dying
//   ?extra                    a long name, a character with no hit points, one of another system, three-digit hit points
//   ?tall                     the panel tall enough for every row (the pictures)
//   ?nodm                     no Dungeon Master row (a roster with only players)
//   ?theme=<id>               a preset theme (cozy-default is Warm Earth), painted as ThemesTable paints it
//   ?base                     the old Campaign Roster (the base worktree has no new props; ignored there)
// ============================================

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { CampaignRole, CampaignStatus, type RosterMember } from '@/types';
import { api } from '@/services/api';
import { AuthContext } from '@/contexts/AuthContext';
import { CampaignContext, useCampaign } from '@/contexts/CampaignContext';
import { WebSocketContext } from '@/contexts/WebSocketContext';
import { LayoutProvider } from '@/contexts/LayoutContext';
import { useGameStore } from '@/stores/gameStore';
import { getThemeById, applyThemeColors } from '@/themes';
import CampaignRoster from '@/components/campaign/CampaignRoster';
import TokenRoster from '@/components/campaign/TokenRoster';
import { PanelHeader } from '@/components/ui/PanelHeader';
import { useTableChrome } from '@/stores/tableChromeStore';
import { WIDE_TAB_LOOKS, wideTabSubtitle } from '@/components/campaign/sessionTabs';
import { PanelBody, Rail, Table, TOKENS, noop, useWide } from './panelHarness';

const query = new URLSearchParams(window.location.search);
const AS = (['player', 'spectator'] as const).find((who) => who === query.get('as')) ?? 'gm';
const OPEN = (query.get('open') ?? '').split(',').filter(Boolean).map(Number);
const STATE = (['empty', 'error', 'loading'] as const).find((s) => s === query.get('state')) ?? 'filled';
const EXTRA = query.has('extra');
const NO_DM = query.has('nodm');
const TALL = query.has('tall');

// The theme the app would paint, set before the first render and again once ThemeProvider has fetched the appearance.
const paintTheme = () => { const theme = getThemeById(query.get('theme') ?? ''); if (theme) applyThemeColors(theme.colors); };
paintTheme();
(window as unknown as { __paintTheme: () => void }).__paintTheme = paintTheme;

/** A small drawn portrait: a picture where a character has one, the class symbol where it has none. */
const picture = (fill: string) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="${fill}"/><circle cx="32" cy="26" r="12" fill="#e8dcc0"/><rect x="14" y="42" width="36" height="22" rx="10" fill="#e8dcc0"/></svg>`)}`;

const person = (userId: string, userName: string, role: CampaignRole, characters: RosterMember['characters'] = []): RosterMember => ({
  userId, userName, userAvatar: null, role, joinedAt: '2026-12-01T00:00:00.000Z', characters,
});
const hero = (id: string, name: string, userId: string, hp: RosterMember['characters'][number]['hp'], extra: Partial<RosterMember['characters'][number]> = {}): RosterMember['characters'][number] => ({
  id, name, userId, hp, tokenImageUrl: null, gameSystem: 'FIFTH_EDITION' as never, ...extra,
});

/** ?sketch: the people of the sketch (nacht/skizzen/tisch-panels/1-party), to lay the built panel over it. */
const SKETCH: RosterMember[] = [
  person('dm', 'Hanna', CampaignRole.GM),
  person('p1', 'Jonas', CampaignRole.PLAYER, [hero('char-aldric', 'Aldric', 'p1', { current: 38, max: 44, temp: 5 })]),
  person('p2', 'Mira', CampaignRole.PLAYER, [hero('char-ilse', 'Ilse', 'p2', { current: 17, max: 38, temp: 0 })]),
  person('p3', 'Tomasz', CampaignRole.PLAYER, [hero('char-maren', 'Maren', 'p3', { current: 0, max: 31, temp: 0, ...(query.has('dead') ? { dead: true } : {}) })]),
  person('p4', 'Lukas', CampaignRole.PLAYER, [hero('char-cedric', 'Sir Cedric of the Harbour Watch', 'p4', { current: 52, max: 52, temp: 0 })]),
  person('p5', 'Felix', CampaignRole.PLAYER),
  person('s1', 'Nadia', CampaignRole.SPECTATOR),
];

const ROSTER: RosterMember[] = query.has('sketch') ? SKETCH : [
  ...(NO_DM ? [] : [person('dm', 'Arlo', CampaignRole.GM)]),
  person('p1', 'Ilse', CampaignRole.PLAYER, [hero('char-aria', 'Aria', 'p1', { current: 27, max: 31, temp: 0 }, { tokenImageUrl: picture('#3a6a7a'), icon: 'wizard', classes: [{ name: 'Wizard', level: 5 }], level: 5 })]),
  person('p2', 'Tomas', CampaignRole.PLAYER, [hero('char-borin', 'Borin', 'p2', { current: 38, max: 44, temp: 5 }, { icon: 'fighter' })]),
  person('p3', 'Mara', CampaignRole.PLAYER, [
    hero('char-cael', 'Cael', 'p3', { current: 6, max: 22, temp: 0 }, { tokenImageUrl: picture('#6a3a5a'), icon: 'cleric' }),
    hero('char-dara', 'Dara', 'p3', { current: 0, max: 18, temp: 0 }, { icon: 'rogue' }),
  ]),
  person('p4', 'Jonas', CampaignRole.PLAYER),
  ...(EXTRA ? [person('p5', 'Lena', CampaignRole.PLAYER, [
    hero('char-hroth', 'Hrothgar Brightwater of the Seven Lanterns', 'p5', { current: 138, max: 144, temp: 12 }, { icon: 'barbarian' }),
    hero('char-wren', 'Wren', 'p5', null, { icon: 'bard' }),
    hero('char-old', 'Old Hero', 'p5', { current: 9, max: 12, temp: 0 }, { gameSystem: 'FANTASY_D20' as never }),
  ])] : []),
  person('s1', 'Kai', CampaignRole.SPECTATOR),
];

const stub = api as unknown as Record<string, unknown>;
stub.getCampaignCharacters = () => (STATE === 'loading' ? new Promise(() => undefined)
  : STATE === 'error' ? Promise.reject(Object.assign(new Error('Too many requests, please slow down'), { isAxiosError: true }))
    : Promise.resolve({ roster: STATE === 'empty' ? [] : ROSTER }));

const USER = { gm: { id: 'dm', displayName: 'Arlo' }, player: { id: 'p1', displayName: 'Ilse' }, spectator: { id: 's1', displayName: 'Kai' } }[AS];
const ROLE = { gm: 'GM', player: 'PLAYER', spectator: 'SPECTATOR' }[AS];

useGameStore.setState({ tokens: Object.fromEntries(TOKENS.map((t) => [t.id, t])), tokenOrder: TOKENS.map((t) => t.id) } as never);
useGameStore.getState().setOnlineUserIds(query.has('sketch') ? ['dm', 'p1', 'p2', 'p4', 'p5'] : ['dm', 'p1', 'p2', 's1']);

/** A socket that applies a hit point change to the store, as the server's echo would; every other call does nothing. */
const SOCKET = new Proxy({}, {
  get: (_t, key) => {
    if (key === 'then') return undefined;
    if (key === 'emitCharacterHpUpdate') {
      return ({ characterId, current, delta }: { characterId: string; current?: number; delta?: number }) => {
        const store = useGameStore.getState();
        const held = store.characterHp[characterId];
        if (!held) return;
        const next = current ?? Math.max(0, Math.min(held.max, held.current + (delta ?? 0)));
        store.setCharacterHp(characterId, { ...held, current: next });
      };
    }
    return () => undefined;
  },
});

/** The viewer's seat: the harness's table, with its own role and the roster's people as the campaign's members. */
function Seat({ children }: { children: ReactNode }) {
  const parent = useCampaign();
  const value = useMemo(() => ({
    ...parent,
    userRole: ROLE,
    campaign: {
      ...parent.campaign,
      // The DM's menu says of each sheet whether it is a player character (the second of Mara's: an NPC).
      characters: ROSTER.flatMap((m) => m.characters.map((c) => ({ id: c.id, npc: c.id === 'char-dara' }))),
      memberships: ROSTER.map((m) => ({ id: `m-${m.userId}`, userId: m.userId, campaignId: 'dev', role: m.role, characterIds: m.characters.map((c) => c.id), joinedAt: m.joinedAt, user: { id: m.userId, displayName: m.userName } })),
    },
  }) as never, [parent]);
  return (
    <AuthContext.Provider value={{ user: USER } as never}>
      <CampaignContext.Provider value={value}>
        <WebSocketContext.Provider value={{ socket: SOCKET, connected: true, joinedEpoch: 1 } as never}>{children}</WebSocketContext.Provider>
      </CampaignContext.Provider>
    </AuthContext.Provider>
  );
}

/** Presses the chevrons of the rows named in ?open once the roster has drawn. */
function useOpenRows() {
  useEffect(() => {
    if (OPEN.length === 0) return undefined;
    let cancelled = false;
    (async () => {
      for (let i = 0; i < 60 && !cancelled; i++) {
        const buttons = [...document.querySelectorAll<HTMLButtonElement>('button[title="Change hit points"]')];
        if (buttons.length) {
          OPEN.forEach((n) => buttons[n]?.click());
          return;
        }
        await new Promise((r) => setTimeout(r, 100));
      }
    })();
    return () => { cancelled = true; };
  }, []);
}

function PartyTab() {
  useOpenRows();
  return (
    <div className="flex flex-col">
      <CampaignRoster />
      {AS === 'gm' && <TokenRoster onEditToken={noop} />}
    </div>
  );
}

/** The panel's tall header, as DesktopTable draws it. */
function Header() {
  const look = WIDE_TAB_LOOKS.party;
  // The header's slot, where the roster puts the DM's Overview.
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useEffect(() => {
    useTableChrome.setState({ panelHeader: slot ? { tab: 'party', el: slot } : null });
    return () => useTableChrome.setState({ panelHeader: null });
  }, [slot]);
  return (
    <PanelHeader
      className="border-b border-hairline"
      icon={look.icon}
      title={look.label}
      subtitle={wideTabSubtitle('party', AS === 'gm')}
      actions={<>
        <div ref={setSlot} className="flex shrink-0 items-center" />
        <button type="button" aria-label="Fold panel" title="Fold panel" className="touch-hit inline-flex size-10 shrink-0 items-center justify-center rounded-[12px] border border-ink/18 text-ink-secondary">
          <ChevronDown className="size-4" aria-hidden="true" />
        </button>
      </>}
    />
  );
}

export default function PartyDev() {
  const wide = useWide();
  return (
    <Table gm={AS === 'gm'} status={CampaignStatus.ACTIVE}>
      <Seat>
        {wide ? (
          <main className="min-h-page bg-canvas p-4 text-ink">
            <Rail label={`Party tab, ${AS}, state ${STATE}`} height={TALL ? 'h-[72rem]' : 'h-[48rem]'}>
              <div className="flex h-full flex-col">
                <Header />
                {/* The padding of DesktopTable's party tabpanel. */}
                <div className="relative min-h-0 flex-1"><PanelBody scrolls className="pt-6"><PartyTab /></PanelBody></div>
              </div>
            </Rail>
          </main>
        ) : (
          // The phone's sheet as DesktopTable draws it: full width, from the top to the 57 px tab row, finger-controls.
          <LayoutProvider compact layout="phone">
            <section aria-label="Party" className="fixed inset-x-0 top-0 bottom-[calc(57px+env(safe-area-inset-bottom))] z-50 mx-auto flex w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl border-t border-float-edge bg-surface">
              <Header />
              <div className="relative min-h-0 flex-1">
                <div className="absolute inset-0 finger-controls">
                  <div role="tabpanel" aria-label="Party" className="absolute inset-0 overflow-y-auto scroll-py-u8 p-4 pt-6"><PartyTab /></div>
                </div>
              </div>
            </section>
            <nav aria-hidden="true" className="fixed inset-x-0 bottom-0 z-50 h-[calc(57px+env(safe-area-inset-bottom))] border-t border-hairline bg-surface" />
          </LayoutProvider>
        )}
      </Seat>
    </Table>
  );
}
