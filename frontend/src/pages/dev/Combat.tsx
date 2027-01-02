// Added for Mistwarden on 2026-12-15.
// ============================================
// /dev/combat: the combat and session panels with sample data, for the panel
// waves and ui-check: a dev-only route (App.tsx, never in a production
// build). Every component is the real one in the box it has in the app: the
// rail beside the map (a sheet on a phone) for the session tabs, the map's
// own area for the DM tools, a dialog for the party overview and Campaign
// info. The socket is never connected: buttons that send over it do nothing.
//
//   ?c=initiative&state=empty|filled|long   Combat tab (?player: a player's; ?open=add | end | pass; ?open=prepared: not started; ?open=start: not started and the Start Combat dialog (who is surprised) open;
//                                           ?pics: every other fighter, the one in turn included, with a picture; ?n=24: that many fighters, with an 18-letter name among them)
//   ?c=initiative&open=skip                 (GM) the server refuses Next Turn for an open reaction card: the Skip and pass dialog
//   ?c=initiative&open=check | stealth | xp   the DM's windows: Ask for a check, Compare Stealth (state=empty: nobody hides), Award XP; &refuse: the server refuses each
//   ?c=initiative&open=menu&first           the same on the fight's first turn: Previous turn is off
//   ?c=initiative&open=menu                 the "..." menu of the fight; with prepared's data: ?c=initiative&open=preparedMenu (Roll for all as groups)
//   ?c=initiative&open=prepared&rate=step | below | refused   how hard the fight is, over Start combat (left out: no encounter budget, no line)
//   ?c=tools[&open=hidden]                  GmToolPanelContainer over the map, with Mapmaker in it
//   ?c=overview&state=empty|filled|long|error   Party overview dialog (?points: inspiration as points, the − count + in the row)
//   ?c=session&open=prep | running | paused | end   Session tab (?player; state=empty|long|error for the history)
//   ?c=info (?player; ?role=plain: no pill; ?role=pill-baseline: the pill's word on the label's baseline; ?role=pill-up1 / pill-up2: the pill 1 / 2 px higher)  Campaign info dialog
//   ?c=roster&state=empty|filled|long        Tokens, in the Party tab (GM only)
//   ?sheet                                   (with ?c=initiative) the phone's real panel: the Initiative tab's panel as SessionPanels draws it, in DesktopTable's phone dock (full width, from the top to the 57 px tab row,
//                                           tall header, finger-controls), whose class strings are copied from DesktopTable (checked 2026-12-16 against dev 60ebee1e), not imported
//   ?c=levelup                               The level-up wizard's head (title and pills, as the overview's: ui/Modal titleAside), its body the library's empty notice
// Sample names are SRD 5.1 or invented.
// ============================================

import { useEffect, useRef, useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { CampaignStatus, TokenDisposition, TokenType, type Character, type CombatState, type Token } from '@/types';
import { useGameStore } from '@/stores/gameStore';
import InitiativeTracker from '@/components/campaign/InitiativeTracker';
import GmToolPanelContainer from '@/components/campaign/GmToolPanelContainer';
import PaintControls from '@/components/campaign/PaintControls';
import { DEFAULT_PAINT_SETTINGS, type PaintSettings } from '@/components/campaign/map/paint/usePaintSurface';
import GmCharacterOverviewModal from '@/components/campaign/GmCharacterOverviewModal';
import LevelUpWizard from '@/components/character-sheets/fifth-edition/levelUp/LevelUpWizard';
import SessionControls from '@/components/campaign/SessionControls';
import SessionHistory from '@/components/campaign/SessionHistory';
import CampaignInfo from '@/components/campaign/CampaignInfo';
import TokenRoster from '@/components/campaign/TokenRoster';
import { Modal } from '@/components/ui';
import { PanelHeader } from '@/components/ui/PanelHeader';
import { LayoutProvider } from '@/contexts/LayoutContext';
import { useTableChrome } from '@/stores/tableChromeStore';
import { WIDE_TAB_LOOKS, wideTabSubtitle } from '@/components/campaign/sessionTabs';
import { ChevronDown, Info as InfoIcon } from 'lucide-react';
import { CAMPAIGN_ID, ONLY, OPEN, PLAYER, Page, PanelBody, Rail, STATE, TOKENS, Table, noop, token, usePress } from './panelHarness';

const NAME_CAP = 12;
const params = new URLSearchParams(window.location.search);
/** ?n=24: that many fighters, whatever the state holds. */
const COUNT = Number(params.get('n')) || 0;
/** ?pics: every other fighter (the second, the one in turn, included) has a picture (a drawn disc) instead of the token's symbol. */
const PICS = params.has('pics');
/** ?sheet: the tracker in the phone's real panel (see Sheet below), not in the dev rail. */
const SHEET = params.has('sheet');
const picture = (i: number) => (PICS && i % 2 === 1 ? `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="${['#7a6a3a', '#3a6a7a', '#6a3a5a', '#4a6a3a'][i % 4]}"/><circle cx="32" cy="26" r="12" fill="#e8dcc0"/><rect x="14" y="42" width="36" height="22" rx="10" fill="#e8dcc0"/></svg>`)}` : '');
/** With ?n, two 18-letter names: two words, and one word with no place to break. */
const LONG_NAMES: Record<number, string> = { 1: 'Frost Giant Raider', 3: 'Thornwhisperwarden' };
// The tokens carry the names too, so the row's menu names the same fighter.
if (COUNT) TOKENS.filter((t) => t.type !== 'object').forEach((t, i) => { if (LONG_NAMES[i]) t.name = LONG_NAMES[i]; });
/** ?data=sketch: the fight of the approved sketch (nacht/skizzen/tisch-panels/4-initiative), to lay the built panel over it. */
const SKETCH = params.get('data') === 'sketch';
/** ?data=sketch&companion: Aldric's companion right behind him. */
const COMPANION = params.has('companion');
/** ?data=sketch&dead: Maren is dead, not dying. */
const DEAD = params.has('dead');
if (DEAD) useGameStore.setState({ characterHp: { 'char-maren': { current: 0, max: 31, temp: 0, dead: true } } });
const SKETCH_VALUES = [19, 17, 15, 12, 9, 8, null];
if (SKETCH) {
  const one = (id: string, name: string, pc: boolean, hp: object, extra: Partial<Token> = {}) => token(id, name, pc ? TokenType.PLAYER : TokenType.NPC, pc ? TokenDisposition.FRIENDLY : TokenDisposition.HOSTILE, { hp: { temp: 0, ...hp }, ...extra } as Partial<Token>);
  TOKENS.splice(0, TOKENS.length,
    one('aldric', 'Aldric', true, { current: 38, max: 44, temp: 5 }),
    one('captain', 'Bandit Captain', false, { current: 21, max: 65 }),
    one('ilse', 'Ilse', true, { current: 17, max: 38, form: { current: 30, max: 34 } }),
    one('maren', 'Maren', true, { current: 0, max: 31 }),
    one('cultist', 'Cultist Fanatic', false, { current: 33, max: 33 }),
    one('cedric', 'Sir Cedric of the Harbour Watch', true, { current: 52, max: 52 }),
    one('bandit', 'Bandit', false, { current: 11, max: 11 }, { visible: false }),
  );
  if (COMPANION) {
    TOKENS.splice(1, 0, one('brute', 'Ash Brute', false, { current: 24, max: 30 }, { disposition: TokenDisposition.FRIENDLY }));
    SKETCH_VALUES.splice(1, 0, SKETCH_VALUES[0]);
  }
}
/** The fight: the player characters and what they face, in initiative order, the first not yet started in `prepared`. */
const combat = (): CombatState => {
  const entries = COUNT ? TOKENS.filter((t) => t.type !== 'object').slice(0, COUNT) : TOKENS.slice(0, STATE === 'long' ? TOKENS.length : NAME_CAP).filter((t) => t.type !== 'object');
  if (SKETCH) return {
    active: OPEN !== 'prepared' && OPEN !== 'start', round: 2, currentTokenId: 'ilse', deathSaveRolled: false,
    combatants: TOKENS.map((t, i) => ({
      tokenId: t.id, mapId: 'keep', name: t.name, imageUrl: '', initiative: SKETCH_VALUES[i], hp: (t as { hp?: { current: number; max: number; temp: number } }).hp ?? null,
      type: t.type === 'player' ? 'player' as const : 'npc' as const, disposition: t.disposition as 'friendly' | 'hostile', characterId: DEAD && t.id === 'maren' ? 'char-maren' : COMPANION && t.id === 'aldric' ? 'char-aldric' : null, ...(t.id === 'brute' ? { follows: 'char-aldric' } : {}), ...(t.id === 'maren' ? { down: true } : {}),
    })),
  };
  return {
    active: STATE !== 'empty' && OPEN !== 'prepared' && OPEN !== 'preparedMenu' && OPEN !== 'start', round: params.has('first') ? 1 : 3, currentTokenId: entries[params.has('first') ? 0 : 1]?.id ?? null, deathSaveRolled: false,
    combatants: STATE === 'empty' ? [] : entries.map((t, i) => ({
      tokenId: t.id, mapId: 'keep', name: t.name, imageUrl: picture(i), initiative: (OPEN === 'prepared' || OPEN === 'preparedMenu') && i > 2 ? null : 24 - i, hp: (t as { hp?: { current: number; max: number; temp: number } }).hp ?? null,
      type: (t.type === 'player' ? 'player' : 'npc') as 'player' | 'npc', disposition: (t.disposition ?? null) as 'friendly' | 'hostile' | null, characterId: t.characterId ?? null,
      ...(i === 5 ? { surprised: true as const } : {}), ...(i === 2 ? { down: true } : {}),
    })),
  };
};
useGameStore.setState({ tokens: Object.fromEntries(TOKENS.map((t) => [t.id, t])), tokenOrder: TOKENS.map((t) => t.id), combat: combat(), effects: SKETCH ? [{ id: 'held', pending: false, targetTokenId: 'cultist', control: { controlledBy: 'p2' }, effect: { off: true } }] : [] } as never);

// The roster alone also shows a token whose identity is obscured, and one hidden and obscured.
if (ONLY === 'roster' && STATE === 'filled') {
  const extra = [
    token('wight', 'Wight', TokenType.NPC, TokenDisposition.HOSTILE, { obscured: true, hp: { current: 45, max: 45, temp: 0 } } as Partial<Token>),
    token('stranger', 'Hooded stranger', TokenType.NPC, TokenDisposition.NEUTRAL, { obscured: true, visible: false } as Partial<Token>),
  ];
  useGameStore.setState((s) => ({ tokens: { ...s.tokens, ...Object.fromEntries(extra.map((t) => [t.id, t])) }, tokenOrder: [...s.tokenOrder, ...extra.map((t) => t.id)] }) as never);
}

// ── The session tab ──

/** The open session began 95 minutes before the page. */
const STARTED = new Date(Date.now() - 95 * 60_000).toISOString();
const SESSION_STEPS: Record<string, Array<{ name: string; row?: string }>> = { end: [{ name: 'End session' }], add: [{ name: 'Add combatant' }], endCombat: [{ name: 'More for the fight' }, { name: 'End combat' }], skip: [{ name: 'Next turn' }], start: [{ name: 'Start combat' }], pass: [{ name: 'More for the fight' }, { name: 'Pass time' }],
  menu: [{ name: 'More for the fight' }], preparedMenu: [{ name: 'More for the fight' }], check: [{ name: 'More for the fight' }, { name: 'Ask for a check' }], stealth: [{ name: 'More for the fight' }, { name: 'Compare Stealth' }], xp: [{ name: 'More for the fight' }, { name: 'Award XP' }] };

function Initiative() {
  usePress(OPEN && SESSION_STEPS[OPEN] ? SESSION_STEPS[OPEN] : null);
  return (
    <Rail label={`Combat tab, ${PLAYER ? 'player' : 'GM'}, state ${STATE}${OPEN ? `, ${OPEN}` : ''}`}>
      <div className="absolute inset-0"><InitiativeTracker /></div>
    </Rail>
  );
}

/**
 * The phone's panel as DesktopTable draws it on layout 'phone': a section from the screen's top to the 57 px tab row, full
 * width (SHEET_WIDTH), rounded top, the tall header with the fold button, and under it the session slot (`finger-controls`)
 * holding the Initiative tab's panel as SessionPanels draws it (`absolute inset-0 overflow-hidden`; SessionPanels itself
 * cannot be mounted here: its panels read the server). The tab row is an empty bar of its
 * height. Mock-only: the bar's tabs.
 */
function Sheet() {
  useState(() => useGameStore.setState({ sessionShown: true, sessionTab: 'initiative' }));
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useEffect(() => {
    useTableChrome.setState({ panelHeader: slot ? { tab: 'initiative', el: slot } : null });
    return () => useTableChrome.setState({ panelHeader: null });
  }, [slot]);
  const look = WIDE_TAB_LOOKS.initiative;
  return (
    <LayoutProvider compact layout="phone">
      <section aria-label={look.label} className="fixed inset-x-0 top-0 bottom-[calc(57px+env(safe-area-inset-bottom))] z-50 mx-auto flex w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl border-t border-float-edge bg-surface shadow-[0_-8px_24px_rgb(0_0_0/0.25)]">
        <PanelHeader
          className="border-b border-hairline"
          icon={look.icon}
          title={look.label}
          subtitle={wideTabSubtitle('initiative', !PLAYER)}
          actions={<>
            <div ref={setSlot} className="flex shrink-0 items-center gap-u4 text-[0.8125rem] text-ink-muted" />
            <button type="button" aria-label="Fold panel" title="Fold panel" className="touch-hit inline-flex size-10 shrink-0 items-center justify-center rounded-[12px] border border-ink/18 text-ink-secondary hover:bg-ink/5 hover:text-ink">
              <ChevronDown className="w-4 h-4" aria-hidden="true" />
            </button>
          </>}
        />
        <div className="relative min-h-0 flex-1">
          <div className="absolute inset-0 finger-controls">
            <div id="session-tabpanel-initiative" role="tabpanel" aria-labelledby="session-tab-initiative" className="absolute inset-0 overflow-hidden"><InitiativeTracker /></div>
          </div>
        </div>
      </section>
      <nav aria-hidden="true" className="fixed inset-x-0 bottom-0 z-50 h-[calc(57px+env(safe-area-inset-bottom))] border-t border-hairline bg-surface" />
    </LayoutProvider>
  );
}

function Session({ session }: { session: 'prep' | 'running' | 'paused' }) {
  usePress(OPEN === 'end' ? SESSION_STEPS.end : null);
  const status = session === 'prep' ? CampaignStatus.PREPARATION : session === 'paused' ? CampaignStatus.PAUSED : CampaignStatus.ACTIVE;
  const open = session === 'prep' ? null : { id: 's-open', sessionNumber: 4, startedAt: STARTED };
  return (
    <Table status={status} activeSession={open}>
      <Rail label={`Session tab, ${PLAYER ? 'player' : 'GM'}, ${session}, history ${STATE}${OPEN === 'end' ? ', End Session open' : ''}`}>
        <PanelBody scrolls className="space-y-4"><SessionControls /><SessionHistory /></PanelBody>
      </Rail>
    </Table>
  );
}

// ── The DM tools over the map ──

function Tools() {
  const box = useRef<HTMLDivElement>(null);
  const [settings, setSettings] = useState<PaintSettings>(DEFAULT_PAINT_SETTINGS);
  return (
    <section className="flex flex-col gap-2">
      <p className="text-sm text-ink-muted">Mapmaker's card over the map{OPEN === 'hidden' ? ', hidden' : ''}</p>
      <div ref={box} className="relative h-[40rem] overflow-hidden rounded-xl bg-[#14161b]">
        <GmToolPanelContainer containerRef={box} hidden={OPEN === 'hidden'}>
          <PaintControls settings={settings} onSettingsChange={(patch) => setSettings((s) => ({ ...s, ...patch }))} canUndo canRedo={false} onUndo={noop} onRedo={noop}
            unsaved onSave={noop} onDownload={noop} saving={false} onClose={noop} />
        </GmToolPanelContainer>
      </div>
    </section>
  );
}

// ── Dialogs ──

function Info() {
  return (
    <Modal icon={InfoIcon} open onClose={noop} title="Campaign info" size="sm">
      <CampaignInfo onLeft={noop} />
    </Modal>
  );
}

const LEVEL_UP_CLIENT = new QueryClient({ defaultOptions: { queries: { retry: false } } });
const LEVEL_UP_CHARACTER = { id: 'char-aria', name: 'Aria', campaignId: CAMPAIGN_ID, gameSystem: 'FIFTH_EDITION', data: { characterName: 'Aria', class: 'Wizard', level: 5 } } as unknown as Character;

function LevelUp() {
  return (
    <QueryClientProvider client={LEVEL_UP_CLIENT}>
      <LevelUpWizard character={LEVEL_UP_CHARACTER} onClose={noop} onApplied={noop} />
    </QueryClientProvider>
  );
}

function Roster() {
  return (
    <Rail label={`Party tab: Tokens, ${PLAYER ? 'player (GM only: nothing is drawn)' : 'GM'}, state ${STATE}`}>
      <PanelBody>{!PLAYER && <TokenRoster onEditToken={noop} />}</PanelBody>
    </Rail>
  );
}

const INDEX: Array<[string, string]> = [
  ['initiative, filled', '?c=initiative'], ['initiative, empty', '?c=initiative&state=empty'], ['initiative, long', '?c=initiative&state=long'], ['initiative, not started', '?c=initiative&open=prepared'],
  ['initiative, player', '?c=initiative&player'], ['initiative, add dialog', '?c=initiative&open=add'], ['initiative, end combat', '?c=initiative&open=endCombat'],
  ['initiative, ask for a check', '?c=initiative&open=check'], ['initiative, compare Stealth', '?c=initiative&open=stealth'], ['initiative, award XP', '?c=initiative&open=xp'], ['initiative, who is surprised', '?c=initiative&open=start'], ['initiative, how hard the fight is', '?c=initiative&open=prepared&rate=step'], ['initiative, menu before the fight', '?c=initiative&open=preparedMenu'],
  ['tools', '?c=tools'], ['tools, labelled', '?c=tools&open=labelled'], ['overview, filled', '?c=overview'], ['overview, empty', '?c=overview&state=empty'], ['overview, long', '?c=overview&state=long'], ['overview, error', '?c=overview&state=error'], ['overview, inspiration as points', '?c=overview&points'],
  ['session, preparation', '?c=session&open=prep'], ['session, running', '?c=session&open=running'], ['session, paused', '?c=session&open=paused'], ['session, end dialog', '?c=session&open=end'],
  ['session, empty history', '?c=session&open=running&state=empty'], ['session, long history', '?c=session&open=running&state=long'], ['session, history error', '?c=session&open=running&state=error'], ['session, player', '?c=session&open=running&player'],
  ['level-up head', '?c=levelup'], ['info', '?c=info'], ['info, player', '?c=info&player'], ['roster, filled', '?c=roster'], ['roster, empty', '?c=roster&state=empty'], ['roster, long', '?c=roster&state=long'],
];

export default function Combat() {
  const which = ONLY ?? 'initiative';
  const session = OPEN === 'paused' ? 'paused' : OPEN === 'running' || OPEN === 'end' ? 'running' : 'prep';
  return (
    <Table status={CampaignStatus.ACTIVE}>
      <Page title="Combat and session (dev)">
        {which === 'initiative' && (SHEET ? <Sheet /> : <Initiative />)}
        {which === 'tools' && <Tools />}
        {which === 'overview' && <GmCharacterOverviewModal open campaignId={CAMPAIGN_ID} requireLevelUpApproval inspirationAsPoints={params.has('points')} onClose={noop} />}
        {which === 'session' && <Session session={session} />}
        {which === 'info' && <Info />}
        {which === 'levelup' && <LevelUp />}
        {which === 'roster' && <Roster />}
        {!ONLY && (
          <nav aria-label="States" className="text-sm text-ink-muted">
            <p className="mb-2">States</p>
            <ul className="flex flex-col gap-1">{INDEX.map(([name, q]) => <li key={q}><a className="underline" href={`/dev/combat${q}`}>{name}</a></li>)}</ul>
          </nav>
        )}
      </Page>
    </Table>
  );
}
