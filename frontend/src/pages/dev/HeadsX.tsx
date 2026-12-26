// Added for Mistwarden on 2026-12-20.
// ============================================
// The X of the heads that had their own (ui-heads-3), on one dev-only route
// (/dev/heads-x, App.tsx, never in a production build). The other heads
// have a page already: RailCard /dev/terrain and /dev/move-tele, the stat
// cards /dev/table-dialogs?c=cards, the copy dialog /dev/scenes?c=copy&open=duplicate,
// the NPC editor /dev/tokens?senses=editor, the asset panel /dev/assets?c=page&open=detail.
// Query ?c=
//   aiwrite    the top bar's AI writing card
//   aihelp     the AI help panel (backstory, session summary)
//   tour       the table tour's step card
//   rail       the map's rail cards as MapCanvas draws them (?old: the four that had no tile, without one)
//   atmo       the Atmosphere panel with a sample queue and playlists (nothing is played); &empty: nothing on, &yt
//   player     the small player: the Sound on pill and the YouTube card
//   info       the Campaign info window
//   summary    Summarize session on a session note
// ============================================

import { useEffect, useRef } from 'react';
import { Ghost, Info, Layers, Pencil, Ruler, Sparkles, Zap, BrickWall, CloudFog, Lightbulb } from 'lucide-react';
import { api } from '@/services/api';
import { AiHelpPanel } from '@/components/ai/AiHelp';
import SessionSummaryHelp from '@/components/ai/SessionSummaryHelp';
import AtmospherePlayer from '@/components/campaign/AtmospherePlayer';
import AtmosphereYouTube from '@/components/campaign/AtmosphereYouTube';
import CampaignInfo from '@/components/campaign/CampaignInfo';
import Modal from '@/components/ui/Modal';
import { useAtmosphereStore } from '@/stores/atmosphereStore';
import AiWriteCard from '@/components/campaign/AiWriteCard';
import AtmospherePanel from '@/components/campaign/AtmospherePanel';
import TableTour from '@/components/campaign/TableTour';
import { CardTabs, RailCard } from '@/components/campaign/map/cardParts';
import { TOUR_START_EVENT } from '@/components/campaign/tour/tourSteps';
import { LayoutProvider } from '@/contexts/LayoutContext';
import { Table, noop } from './panelHarness';
import { SymbolGlyph } from '@/components/campaign/OptionIcon';
import teleportSymbol from '@/assets/library-icons/glyph-teleport.svg?url';

const KIND = new URLSearchParams(window.location.search).get('c') ?? 'aiwrite';

// What these cards ask the server: nothing is sent.
const stub = api as unknown as Record<string, unknown>;
stub.getAiHelpStatus = async () => ({ serverEnabled: true, allowed: true, left: 8, limit: 10, used: 2 });
stub.getMusicQueue = async () => ({ items: [] });
stub.writeWithAi = async () => ({ text: 'The mist lies flat on the water, and every lamp along the quay wears a pale green ring. Somewhere behind the fish stalls a shutter bangs, then bangs again.\n\nA ferryman watches you from his boat. He does not speak.' });
stub.summarizeSession = async () => ({ text: 'The party reached the harbour town after dark and found the lamps burning green. Oswin the ferryman refused to cross before dawn.', left: 7, limit: 10 });
const Q = new URLSearchParams(window.location.search);
const EMPTY = Q.has('empty');
const mood = (id: string, name: string, hue: string, effect: string | null, playlistId: string | null) => ({ id, name, hue, effect, playlistId });
stub.listMoods = async () => ({ moods: EMPTY ? [] : [mood('m1', 'Dusk harbour', '#8a5a3c', 'mist', 'pl1'), mood('m2', 'Sewer', '#3e5a47', null, 'pl2'), mood('m3', 'Storm at sea', '#3b4a6b', 'rain', null), mood('m4', 'Lantern night', '#6b5a2a', 'sparkles', null), mood('m5', 'Winter road', '#586a78', 'snow', 'pl3')] });
const list = (id: string, name: string, n: number, seconds: number) => ({ id, name, shuffle: false, tracks: Array.from({ length: n }, (_, i) => ({ id: `${id}-${i}`, assetId: `${id}-a${i}`, name: `Track ${i + 1}`, durationSeconds: seconds })) });
stub.listPlaylists = async () => ({ playlists: EMPTY ? [] : [list('pl1', 'Tavern Evenings', 5, 228), list('pl2', 'Crypt', 4, 210)] });
stub.listOwnPlaylists = async () => ({ playlists: EMPTY ? [] : [list('pl3', 'Road Songs', 7, 274)] });
stub.listAssets = async () => ({ assets: EMPTY ? [] : [["Lantern Quay", 220], ["Dripping Vault", 245], ["Low Choir", 192], ["Rain on the Slates", 321], ["Stone Steps", 100]].map(([name, duration], i) => ({ id: `a${i}`, name, originalName: name, duration, type: "AUDIO", scope: "GLOBAL" })) });
if (!EMPTY && (KIND === 'atmo' || KIND === 'player')) {
  const yt = KIND === 'player' || Q.has('yt');
  useAtmosphereStore.getState().setNowPlaying({
    version: 1, assetId: yt && KIND === 'player' ? null : 'a1', title: 'Lantern Quay', source: KIND === 'player' ? 'youtube' : 'playlist', videoId: KIND === 'player' ? 'Qw3dLp9x2aM' : null,
    playlistId: 'pl1', playlistName: 'Tavern Evenings', trackId: 't1', order: ['t0', 't1', 't2', 't3', 't4'], trackIndex: 1, shuffle: false, nextAssetId: null, startedAt: Date.now() - 84000, pausedAt: null,
    duration: 220, volume: 0.6, loop: false, crossfadeSeconds: 4, setBy: 'dm', mood: { id: 'm1', hue: '#8a5a3c' }, fromQueue: false, resume: { playlistId: 'pl1', playlistName: 'Tavern Evenings' }, playersMayQueue: true,
    queue: [{ id: 'q1', videoId: null, title: 'Rain on the Slates', addedBy: 'Ilse' }, { id: 'q2', videoId: 'Zz1', title: 'Shanty of the Ferrymen', addedBy: 'Tomas' }],
  } as never, Date.now());
  useAtmosphereStore.getState().setListeners({ listening: 3, notListening: 1 });
  if (KIND === 'player') useAtmosphereStore.getState().setBlocked(true);
}

const STATUS = { serverEnabled: true, allowed: true, left: 8, limit: 10, used: 2 } as never;

const OLD = new URLSearchParams(window.location.search).has('old');

function Rail() {
  const ic = (i: typeof Zap) => (OLD ? undefined : i);
  return (
    <div className="flex max-w-[48rem] flex-wrap items-start gap-u24">
      <RailCard title="DM tools" icon={ic(Layers)} onClose={noop} tabs={<CardTabs label="DM tools" value="fog" onChange={noop} tabs={[{ value: 'fog', label: 'Fog', icon: CloudFog }, { value: 'walls', label: 'Walls', icon: BrickWall, count: 4 }, { value: 'lights', label: 'Lights', icon: Lightbulb }]} />}>
        <p className="text-sm text-ink-muted">Reveal and hide the map.</p>
      </RailCard>
      <RailCard title="Draw" icon={ic(Pencil)} label="Drawing tools" closeLabel="Put the drawing tools away" onClose={noop}><p className="text-sm text-ink-muted">Pick a pen.</p></RailCard>
      <RailCard title="Measure" icon={ic(Ruler)} onClose={noop}><p className="text-sm text-ink-muted">Drag on the map.</p></RailCard>
      <RailCard title="Spell area" icon={ic(Zap)} onClose={noop}><p className="text-sm text-ink-muted">Choose a shape.</p></RailCard>
      <RailCard title="Teleport" icon={<SymbolGlyph src={teleportSymbol} />} closeLabel="Close Teleport" onClose={noop}><p className="text-sm text-ink-muted">Pick a square.</p></RailCard>
      <RailCard title="Spirit Layer" icon={Ghost} onClose={noop}><p className="text-sm text-ink-muted">Show the spirit tokens.</p></RailCard>
      <RailCard title="Active effects" icon={Sparkles} onClose={noop}><p className="text-sm text-ink-muted">Nothing active.</p></RailCard>
    </div>
  );
}

export default function HeadsX() {
  useEffect(() => { if (KIND === 'tour') window.dispatchEvent(new Event(TOUR_START_EVENT)); }, []);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  return (
    <LayoutProvider compact={false}>
      <main className="min-h-page bg-canvas p-u16 text-ink">
        {KIND === 'aiwrite' && (
          <div ref={root} className="relative ml-auto w-fit">
            <button ref={button} type="button" className="h-11 rounded-xl bg-fill px-4">AI</button>
            <AiWriteCard open onClose={noop} campaignId="dev" phone={false} root={root} button={button} />
          </div>
        )}
        {KIND === 'aihelp' && (
          <section className="mx-auto w-[25rem] max-w-full rounded-xl border border-hairline bg-surface p-4">
            <AiHelpPanel
              title="Backstory help" status={STATUS} writeLabel="Write" write={async () => ({ text: 'A', left: 7, limit: 10 } as never)} onDrafted={noop}
              useLabel="Use" useHint="Puts the draft in the field." onUse={noop} onClose={noop} privacy="your keywords and your character's name and class. Nothing else."
            />
          </section>
        )}
        {KIND === 'tour' && (
          <Table><TableTour campaignId="dev" kind="gm" practice={false} live userId="dm" role="GM" /></Table>
        )}
        {KIND === 'rail' && <Rail />}
        {KIND === 'atmo' && <Table><AtmospherePanel isOpen onClose={noop} /></Table>}
        {KIND === 'player' && <Table><AtmospherePlayer /><AtmosphereYouTube fromGM /></Table>}
        {KIND === 'info' && <Table><Modal icon={Info} open onClose={noop} title="Campaign info" size="sm"><CampaignInfo onLeft={noop} /></Modal></Table>}
        {KIND === 'summary' && <Table><section className="mx-auto w-[24rem] max-w-full"><SessionSummaryHelp campaignId="dev" noteId="n1" beforeWrite={async () => {}} onAdd={noop} /></section></Table>}
      </main>
    </LayoutProvider>
  );
}
