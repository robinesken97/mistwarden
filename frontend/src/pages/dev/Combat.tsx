// Added for Mistwarden on 2026-12-15.
// ============================================
// /dev/combat: the combat and session panels with sample data, for the panel
// waves and ui-check: a dev-only route (App.tsx, never in a production
// build). Every component is the real one in the box it has in the app: the
// rail beside the map (a sheet on a phone) for the session tabs, the map's
// own area for the DM tools, a dialog for the party overview and Campaign
// info. The socket is never connected: buttons that send over it do nothing.
//
//   ?c=initiative&state=empty|filled|long   Combat tab (?player: a player's; ?open=add | end; ?open=prepared: not started;
//                                           ?pics: every other fighter, the one in turn included, with a picture; ?n=24: that many fighters, with an 18-letter name among them; ?look=row: a phone's
//                                           die and bin beside the row's end, else one ... menu)
//   ?c=tools[&open=hidden]                  GmToolPanelContainer over the map, with Mapmaker in it
//   ?c=overview&state=empty|filled|long|error   Party overview dialog
//   ?c=session&open=prep | running | paused | end   Session tab (?player; state=empty|long|error for the history)
//   ?c=info (?player)                        Campaign info dialog
//   ?c=roster&state=empty|filled|long        Tokens, in the Party tab (GM only)
//   ?c=levelup                               The level-up wizard's head (title and pills, as the overview's: ui/Modal titleAside), its body the library's empty notice
// Sample names are SRD 5.1 or invented.
// ============================================

import { useRef, useState } from 'react';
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
import { CAMPAIGN_ID, ONLY, OPEN, PLAYER, Page, PanelBody, Rail, STATE, TOKENS, Table, noop, token, usePress } from './panelHarness';

const NAME_CAP = 12;
const params = new URLSearchParams(window.location.search);
/** ?n=24: that many fighters, whatever the state holds. */
const COUNT = Number(params.get('n')) || 0;
/** ?look=row: the phone's die and bin beside the row's end, not in one ... menu. */
const LOOK = params.get('look') === 'row' ? 'row' : 'menu';
/** ?pics: every other fighter (the second, the one in turn, included) has a picture (a drawn disc) instead of the token's symbol. */
const PICS = params.has('pics');
const picture = (i: number) => (PICS && i % 2 === 1 ? `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="${['#7a6a3a', '#3a6a7a', '#6a3a5a', '#4a6a3a'][i % 4]}"/><circle cx="32" cy="26" r="12" fill="#e8dcc0"/><rect x="14" y="42" width="36" height="22" rx="10" fill="#e8dcc0"/></svg>`)}` : '');
/** With ?n, two 18-letter names: two words, and one word with no place to break. */
const LONG_NAMES: Record<number, string> = { 1: 'Frost Giant Raider', 3: 'Thornwhisperwarden' };
// The tokens carry the names too, so the row's menu names the same fighter.
if (COUNT) TOKENS.filter((t) => t.type !== 'object').forEach((t, i) => { if (LONG_NAMES[i]) t.name = LONG_NAMES[i]; });
/** The fight: the player characters and what they face, in initiative order, the first not yet started in `prepared`. */
const combat = (): CombatState => {
  const entries = COUNT ? TOKENS.filter((t) => t.type !== 'object').slice(0, COUNT) : TOKENS.slice(0, STATE === 'long' ? TOKENS.length : NAME_CAP).filter((t) => t.type !== 'object');
  return {
    active: STATE !== 'empty' && OPEN !== 'prepared', round: 3, currentTokenId: entries[1]?.id ?? null, deathSaveRolled: false,
    combatants: STATE === 'empty' ? [] : entries.map((t, i) => ({
      tokenId: t.id, mapId: 'keep', name: t.name, imageUrl: picture(i), initiative: OPEN === 'prepared' && i > 2 ? null : 24 - i, hp: (t as { hp?: { current: number; max: number; temp: number } }).hp ?? null,
      type: (t.type === 'player' ? 'player' : 'npc') as 'player' | 'npc', disposition: (t.disposition ?? null) as 'friendly' | 'hostile' | null, characterId: t.characterId ?? null,
      ...(i === 5 ? { surprised: true as const } : {}), ...(i === 2 ? { down: true } : {}),
    })),
  };
};
useGameStore.setState({ tokens: Object.fromEntries(TOKENS.map((t) => [t.id, t])), tokenOrder: TOKENS.map((t) => t.id), combat: combat(), effects: [] } as never);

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
const SESSION_STEPS: Record<string, Array<{ name: string; row?: string }>> = { end: [{ name: 'End Session' }], add: [{ name: 'Add Combatant' }], endCombat: [{ name: 'End combat' }] };

function Initiative() {
  usePress(OPEN && SESSION_STEPS[OPEN] ? SESSION_STEPS[OPEN] : null);
  return (
    <Rail label={`Combat tab, ${PLAYER ? 'player' : 'GM'}, state ${STATE}${OPEN ? `, ${OPEN}` : ''}`}>
      <PanelBody scrolls><InitiativeTracker phoneActions={LOOK} /></PanelBody>
    </Rail>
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
      <p className="text-sm text-ink-muted">DM tools stack over the map, with Mapmaker in it{OPEN === 'hidden' ? ', hidden' : ''}</p>
      <div ref={box} className="relative h-[40rem] overflow-hidden rounded-xl bg-[#14161b]">
        <GmToolPanelContainer containerRef={box} hidden={OPEN === 'hidden'} label={OPEN === 'labelled' ? 'DM tools' : null} onHide={noop}>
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
    <Modal open onClose={noop} title="Campaign info" size="sm">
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
  ['tools', '?c=tools'], ['tools, labelled', '?c=tools&open=labelled'], ['overview, filled', '?c=overview'], ['overview, empty', '?c=overview&state=empty'], ['overview, long', '?c=overview&state=long'], ['overview, error', '?c=overview&state=error'],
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
        {which === 'initiative' && <Initiative />}
        {which === 'tools' && <Tools />}
        {which === 'overview' && <GmCharacterOverviewModal open campaignId={CAMPAIGN_ID} requireLevelUpApproval onClose={noop} />}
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
