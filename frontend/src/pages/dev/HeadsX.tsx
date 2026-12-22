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
//   atmo       the Atmosphere panel (the music and the moods; nothing is played)
// ============================================

import { useEffect, useRef } from 'react';
import { Ghost, Layers, Pencil, Ruler, Sparkles, Zap } from 'lucide-react';
import { api } from '@/services/api';
import { AiHelpPanel } from '@/components/ai/AiHelp';
import AiWriteCard from '@/components/campaign/AiWriteCard';
import AtmospherePanel from '@/components/campaign/AtmospherePanel';
import TableTour from '@/components/campaign/TableTour';
import { CardTabs, RailCard } from '@/components/campaign/map/cardParts';
import { TOUR_START_EVENT } from '@/components/campaign/tour/tourSteps';
import { LayoutProvider } from '@/contexts/LayoutContext';
import { Table, noop } from './panelHarness';

const KIND = new URLSearchParams(window.location.search).get('c') ?? 'aiwrite';

// What these cards ask the server: nothing is sent.
const stub = api as unknown as Record<string, unknown>;
stub.getAiHelpStatus = async () => ({ serverEnabled: true, allowed: true, left: 8, limit: 10, used: 2 });
stub.listMoods = async () => [];
stub.getMusicQueue = async () => ({ items: [] });

const STATUS = { serverEnabled: true, allowed: true, left: 8, limit: 10, used: 2 } as never;

const OLD = new URLSearchParams(window.location.search).has('old');

function Rail() {
  const ic = (i: typeof Zap) => (OLD ? undefined : i);
  return (
    <div className="flex max-w-[48rem] flex-wrap items-start gap-u24">
      <RailCard title="DM tools" icon={ic(Layers)} onClose={noop} tabs={<CardTabs label="DM tools" value="fog" onChange={noop} tabs={[{ value: 'fog', label: 'Fog' }, { value: 'walls', label: 'Walls', count: 4 }, { value: 'lights', label: 'Lights' }]} />}>
        <p className="text-sm text-ink-muted">Reveal and hide the map.</p>
      </RailCard>
      <RailCard title="Draw" icon={ic(Pencil)} label="Drawing tools" closeLabel="Put the drawing tools away" onClose={noop}><p className="text-sm text-ink-muted">Pick a pen.</p></RailCard>
      <RailCard title="Measure" icon={ic(Ruler)} onClose={noop}><p className="text-sm text-ink-muted">Drag on the map.</p></RailCard>
      <RailCard title="Spell area" icon={ic(Zap)} onClose={noop}><p className="text-sm text-ink-muted">Choose a shape.</p></RailCard>
      <RailCard title="Teleport" closeLabel="Close Teleport" onClose={noop}><p className="text-sm text-ink-muted">Pick a square.</p></RailCard>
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
      </main>
    </LayoutProvider>
  );
}
