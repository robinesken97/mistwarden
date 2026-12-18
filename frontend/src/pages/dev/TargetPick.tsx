// Added for Mistwarden on 2026-12-18.
// ============================================
// Target pick and save request, as a picture sequence (dev only, /dev/target-pick,
// never in a production build; nothing here is wired, the state is a fixture).
// ?step=1..6, ?spell=fireball (default) | hold (Hold Person: a count and a range,
// a humanoid check, a condition on a fail, no damage), ?auto (steps 5: the
// result already applied), ?marks (numbered markers in card corners, for the
// pictures), ?sheet=wide|narrow (step 6 alone).
//   1  Cast from the sheet: the real Spells tab, Cast at open, the slot level.
//   2  Pick the targets on the map: the spell's area or range, the list with a switch each, the count.
//   3  The save request as one target's owner sees it (a prompt over the map, the DC only on their own save).
//   4  The GM while the saves come in: the list, who is waiting, the map's marks.
//   5  Resolved: what each target takes (half, a defense), the condition on a fail, Apply.
//   6  The log: the Dice tab (version 3) and the sheet's wide protocol, from one stored event.
// Every step reads one CombatEvent (PR #392's types) of the cast, by its stage.
// The consequence symbols are placeholders (targetPick/parts.tsx). Names: SRD 5.1 or invented.
// ============================================

import { useEffect, useMemo, useState } from 'react';
import { Dices, ScrollText, UserRound } from 'lucide-react';
import { PanelHeader } from '@/components/ui/PanelHeader';
import { buildEvent, candidates, sentTo, SPELLS, type SpellKey } from './targetPick/data';
import TargetMap, { type Mark } from './targetPick/TargetMap';
import { PickCard, ResultCard, SavePrompt, SavesCard } from './targetPick/Panels';
import SheetPanel from './targetPick/SheetPanel';
import { AutoLog, CastEntry, LogList } from './targetPick/Log';
import { cn } from '@/utils/cn';

const query = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams();
const STEP = Math.min(6, Math.max(1, Number(query.get('step')) || 1));
const SPELL: SpellKey = query.get('spell') === 'hold' ? 'hold' : 'fireball';
const AUTO = query.has('auto');
const MARKS = query.has('marks');
const VIEW: 'sheet' | 'dice' = query.get('view') === 'dice' ? 'dice' : 'sheet';

/** Who has not rolled at step 4: Odo's player (Fireball), nobody (Hold Person's saves are the app's). */
const WAITING: Record<SpellKey, string[]> = { fireball: ['odo'], hold: [] };

/** The rail beside the map from 820 px, under it below that (a phone only shrinks: the same two parts). */
const RAIL = 'flex min-h-0 w-full shrink-0 flex-col border-t border-ink/12 bg-surface max-[819px]:max-h-[60dvh] min-[820px]:w-[24rem] min-[820px]:border-l min-[820px]:border-t-0 min-[1280px]:w-[28rem]';
const CAP = '[text-box:trim-both_cap_alphabetic]';

/** A numbered marker in a card's corner, for the pictures only (?marks). */
function Marker({ n, className }: { n: number; className?: string }) {
  if (!MARKS) return null;
  return <span data-marker={n} aria-hidden="true" className={cn('pointer-events-none absolute z-50 grid size-6 place-items-center rounded-full bg-brand text-xs font-bold text-brand-text ring-2 ring-canvas', className)}>{n}</span>;
}

function Header({ title, sub }: { title: string; sub: string }) {
  return (
    <header className="flex min-h-14 shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-ink/12 bg-surface px-4 py-2">
      <h1 className={cn('m-0 font-heading text-lg leading-6 font-bold text-ink', CAP)}>{title}</h1>
      <p className={cn('m-0 text-sm leading-5 text-ink-muted', CAP)}>{sub}</p>
    </header>
  );
}

export default function TargetPick() {
  const spell = SPELL;
  const s = SPELLS[spell];
  const [picked, setPicked] = useState<string[]>(() => candidates(spell).filter((c) => c.chosen).map((c) => c.token.id));
  useEffect(() => { document.title = `Target pick, step ${STEP}`; }, []);
  const waiting = WAITING[spell];

  const stage = STEP <= 2 ? 'rolled' : STEP === 3 ? 'rolled' : STEP === 4 ? 'rolled' : STEP === 5 ? (AUTO ? 'applied' : 'resolved') : 'applied';
  const event = useMemo(() => buildEvent(spell, stage, STEP === 4 ? waiting : []), [spell, stage, waiting]);
  const marks: Record<string, Mark> = useMemo(() => {
    if (STEP < 4) return {};
    return Object.fromEntries(event.targets.map((t) => [t.creature.tokenId, t.outcome === null ? 'wait' : t.outcome === 'success' ? 'success' : 'fail'] as const));
  }, [event]);
  const toggle = (id: string) => setPicked((list) => (list.includes(id) ? list.filter((x) => x !== id) : s.count !== null && list.length >= s.count ? list : [...list, id]));
  const blockedIds = candidates(spell).filter((c) => c.blocked).map((c) => c.token.id);
  const when = `Round 2, Maren's turn`;
  const tamsin = event.targets.find((t) => t.creature.tokenId === 'tamsin');
  const sent = sentTo(event, 'tamsin');
  const sentDc = sent.against?.kind === 'dc' ? sent.against.dc : undefined;
  const tamsinDc = sentDc ?? null;

  const map = (
    <div className={cn('relative min-h-0 min-w-0 flex-1 p-4', STEP === 5 && 'max-[819px]:hidden')}>
      <TargetMap spell={spell} label={`Scene map, ${s.name}`}
        casterSelected={STEP === 1} numbered={spell === 'hold' && STEP === 2}
        chosen={STEP === 2 ? picked : STEP >= 3 ? event.targets.map((t) => t.creature.tokenId) : []}
        showArea={spell === 'fireball' && STEP >= 2}
        showRange={spell === 'hold' && STEP === 2}
        marks={marks} turnId={STEP === 3 ? 'tamsin' : 'maren'} dim={STEP === 2 ? blockedIds : []} />
    </div>
  );

  // Step 6, view sheet (default): the sheet page's protocol in its wide form, the sheet's own width (max 1100 px), no rail.
  if (STEP === 6 && VIEW === 'sheet') {
    return (
      <main className="flex h-dvh min-h-0 flex-col bg-canvas text-ink">
        <Header title="Maren" sub="Roll log, as the DM sees it" />
        <div className="relative mx-auto flex min-h-0 w-full max-w-[1100px] flex-1 flex-col overflow-y-auto p-4" data-card="wide">
          <Marker n={1} className="left-5 top-1" />
          <div className="mb-3"><PanelHeader icon={ScrollText} title="Roll log" subtitle="The sheet's protocol, wide" className="px-0" /></div>
          <div className="rounded-xl border border-ink/12 bg-surface px-4 py-2"><AutoLog event={event} spell={spell} /></div>
        </div>
      </main>
    );
  }

  const rail = (() => {
    if (STEP === 1) return <div className="relative flex min-h-0 flex-1 flex-col"><PanelHeader icon={UserRound} title="Maren" subtitle="Wizard 7, Spells" /><div className="min-h-0 flex-1 overflow-y-auto"><SheetPanel spell={spell} /></div></div>;
    if (STEP === 6) return <div className="relative flex min-h-0 flex-1 flex-col"><PanelHeader icon={Dices} title="Dice" subtitle="Version 3" /><div className="min-h-0 overflow-y-auto px-4 pb-4"><LogList event={event} spell={spell} form="narrow" /></div></div>;
    if (STEP === 2) return <div className="relative flex min-h-0 flex-1 flex-col"><PickCardWithPicks spell={spell} picked={picked} onToggle={toggle} /></div>;
    if (STEP === 3) {
      return (
        <div className="relative flex min-h-0 flex-1 flex-col">
          <PanelHeader icon={Dices} title="Dice" subtitle="Roll log" />
          <div className="min-h-0 overflow-y-auto px-4 pb-4"><ul className="row-list"><CastEntry spell={spell} event={event} form="narrow" dc={tamsinDc} /></ul></div>
        </div>
      );
    }
    return <div className="relative flex min-h-0 flex-1 flex-col"><SavesCard spell={spell} event={event} waiting={STEP === 4 ? waiting : []} left={23} opened={STEP === 5} /></div>;
  })();

  return (
    <main className="relative flex h-dvh min-h-0 flex-col bg-canvas text-ink">
      <Header title="The Lantern Road, Cellar" sub={STEP === 3 ? 'As Tamsin\'s player sees it' : STEP >= 4 ? 'The DM' : when} />
      <div className="flex min-h-0 flex-1 flex-col min-[820px]:flex-row">
        <div className="relative flex min-h-[18rem] min-w-0 flex-1 flex-col">
          {map}
          {STEP === 3 && tamsin && sentDc !== undefined && (
            <div className="pointer-events-auto flex justify-end p-4 min-[820px]:absolute min-[820px]:inset-x-4 min-[820px]:bottom-4 min-[820px]:p-0">
              <div className="relative w-full max-w-[28rem]"><Marker n={2} className="-right-2 -top-2" /><SavePrompt spell={spell} target={tamsin} dc={sentDc} left={42} /></div>
            </div>
          )}
        </div>
        <aside className={cn(RAIL, 'relative')}>
          <Marker n={1} className="right-2 top-2" />
          {rail}
        </aside>
      </div>
      {/* The result is a dialog over the whole table (rail too), so at no width does it lie across the rail. */}
      {STEP === 5 && (
        <div className="absolute inset-0 z-40 flex items-start justify-center overflow-y-auto bg-canvas/70 p-4 min-[820px]:items-center">
          <div className="relative w-full max-w-[40rem]"><Marker n={2} className="-right-2 -top-2" /><ResultCard spell={spell} event={event} auto={AUTO} /></div>
        </div>
      )}
    </main>
  );
}

/** The pick card with the picks the page holds: the fixture's default marks, then the toggles. */
function PickCardWithPicks({ spell, picked, onToggle }: { spell: SpellKey; picked: string[]; onToggle: (id: string) => void }) {
  return <PickCard spell={spell} picked={picked} onToggle={onToggle} />;
}
