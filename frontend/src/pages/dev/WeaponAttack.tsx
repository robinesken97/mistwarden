// Added for Mistwarden on 2026-12-20.
// ============================================
// A weapon attack through the combat event, as a picture sequence (dev only, /dev/weapon-attack, mounted by main.tsx; never in a production
// build, nothing is wired). The sheet, the result card and the log are the app's own; the target line, the pick and the damage question are
// proposals (weaponAttack/Panels.tsx). ?step=1..6, ?v=a|b (steps 2 and 5), ?card=miss (step 3), ?numbers (step 4: "Players see AC and DC" on),
// ?pressed (steps 1, 2 A: after the attack's die), ?marks (numbered markers for the pictures), ?who=dm|player (steps 3 to 6).
//   1  The sheet with no target: the attack rolls freely, as today.
//   2  A: the target named in the attack block. B: a pick on the map.
//   3  The DM's card: a hit with advantage, a miss.
//   4  The player's view of the same two attacks (events.json: the server's real projection).
//   5  After a hit. A: the damage rolled at once. B: asked first.
//   6  A creature's attack on a player character, the DM's card.
// ============================================

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Dices, X } from 'lucide-react';
import { FifthEditionCharacterView } from '@/components/character-sheets/fifth-edition/FifthEditionCharacterView';
import { SHEET_SHELL_DIALOG, SHEET_SHELL_OVERLAY } from '@/components/character/sheetShell';
import { ResultCard } from '@/components/campaign/combat/CombatCards';
import EventEntry from '@/components/campaign/combat/EventLog';
import { LOG_AIR, widestTotal } from '@/components/campaign/DiceResult';
import { PanelHeader } from '@/components/ui/PanelHeader';
import { api } from '@/services/api';
import { useGameStore } from '@/stores/gameStore';
import { combatColumns } from '@/utils/combatEventRows';
import { cn } from '@/utils/cn';
import AttackMap from './weaponAttack/AttackMap';
import { BRANN, candidates, eventFor, FREE, HANDAXE, LONGSWORD, ROLLS, THROW, TOKENS, TOKENS_FAR, type EventKey, type Viewer } from './weaponAttack/data';
import { DamageQuestion, PickPanel, TargetLine } from './weaponAttack/Panels';
import { MockNote } from './targetPick/parts';

// No server on this page: the theme stays the default one, the library answers with nothing.
Object.assign(api, { getAppearance: () => Promise.reject(new Error('No server')), getFeatureOrigins: async () => ({}) });

const query = new URLSearchParams(window.location.search);
const STEP = Math.min(6, Math.max(1, Number(query.get('step')) || 1));
const B = query.get('v') === 'b';
const MISS = query.get('card') === 'miss';
const PLAYER = query.has('who') ? query.get('who') === 'player' : STEP !== 3 && STEP !== 6;
const VIEWER: Viewer = !PLAYER ? 'gm' : query.has('numbers') ? 'numbers' : 'player';
const MARKS = query.has('marks');
const CAP = '[text-box:trim-both_cap_alphabetic]';
const none = () => undefined;

const REACH = [THROW.normal, THROW.long];
const FAR = candidates(TOKENS_FAR, HANDAXE);
const OUT = FAR.filter((c) => c.blocked).map((c) => c.token.id);
const GOBLIN = candidates(TOKENS, LONGSWORD).find((c) => c.token.id === 'goblin')!;

/** A review marker for the pictures only (?marks), outside a card's corner, never on a title row. */
function Marker({ n, className }: { n: number; className?: string }) {
  if (!MARKS) return null;
  return <span data-marker={n} aria-hidden="true" className={cn('pointer-events-none absolute z-50 grid size-5 place-items-center rounded-[4px] bg-ink text-xs font-bold text-canvas ring-2 ring-canvas', className)}>{n}</span>;
}

const NOTE: Record<string, ReactNode> = {
  '2b': 'Proposal, not built. Pressing the attack closes the sheet and opens this. Shown with the Handaxe, thrown, one turn earlier.',
  '3': MISS ? 'The app\'s card as it is today. A player\'s miss waits for the DM too, though nothing is left to apply.' : 'The app\'s card as it is today. The two dice and the green arrow in the log are the advantage.',
  '4': VIEWER === 'numbers' ? 'Brann\'s player, with "Players see AC and DC" on. Sent by the server\'s own filter.' : 'Brann\'s player, as the campaign starts (no Armor Class). Sent by the server\'s own filter.',
  '5a': 'What the server does today: a hit rolls its damage in the same moment, so nothing can be added to it.',
  '5b': 'Proposal, the server has no such step yet. The damage waits for the player, who can add Divine Smite first.',
  '6': 'The same card. The server is not sent the weapon\'s name yet, so "with Scimitar" is missing.',
};
const note = NOTE[`${STEP}${STEP === 2 || STEP === 5 ? (B ? 'b' : 'a') : ''}`];

/** The log's entries of these events as this viewer is sent them. */
function Log({ keys }: { keys: readonly EventKey[] }) {
  const sent = keys.map((key) => eventFor(key, VIEWER));
  const columns = combatColumns(sent);
  return (
    <div className={cn('row-list', LOG_AIR)} style={widestTotal(columns.totals)}>
      {keys.map((key, i) => <EventEntry key={key} event={sent[i]} rolls={ROLLS[key]} columns={columns} viewerIsGm={VIEWER === 'gm'} form="narrow" />)}
    </div>
  );
}

/** The real sheet in its window over the map, scrolled to its attacks; the target line goes in under the "Actions" title. */
function SheetWindow({ children }: { children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useEffect(() => {
    const head = [...root.current!.querySelectorAll('h3')].find((h) => h.textContent === 'Actions')!;
    const place = document.createElement('div');
    head.after(place);
    setSlot(place);
    if (query.has('pressed')) root.current!.querySelector<HTMLButtonElement>('[data-attack-entry] button')?.click();
    const scroll = () => { root.current!.scrollTop += head.getBoundingClientRect().top - root.current!.getBoundingClientRect().top - 24; };
    // Twice: the sheet's fonts and lists settle after the first frame on a phone.
    const timers = [300, 1000].map((ms) => window.setTimeout(scroll, ms));
    return () => { timers.forEach(window.clearTimeout); place.remove(); };
  }, []);
  return (
    <div className={SHEET_SHELL_OVERLAY}>
      <div role="dialog" aria-modal="true" aria-label="Brann" className={SHEET_SHELL_DIALOG.replace('max-w-6xl', 'max-w-[1100px]')}>
        <div className="flex items-center justify-between gap-3 px-3 pt-2 sm:px-6"><MockNote>The Target line is a proposal, not built. The rest is the sheet as it is today.</MockNote><button type="button" aria-label="Close dialog" className="touch-target inline-flex size-11 shrink-0 items-center justify-center rounded-lg"><X className="size-5 text-stone-gray" /></button></div>
        <div ref={root} data-scroll="sheet" className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-6 sm:pt-2">
          <FifthEditionCharacterView character={BRANN} onRoll={none} onRollForResult={async () => ({ made: true, result: FREE })} />
          {slot && createPortal(children, slot)}
        </div>
      </div>
    </div>
  );
}

export default function WeaponAttack() {
  useEffect(() => {
    document.title = `Weapon attack, step ${STEP}`;
    useGameStore.setState({ tokens: Object.fromEntries(TOKENS.map((t) => [t.id, t])), selectedTokenId: STEP === 2 ? 'goblin' : null });
  }, []);
  const sheet = STEP === 1 || (STEP === 2 && !B);
  const pick = STEP === 2 && B;
  const key: EventKey = STEP === 6 ? 'npc' : MISS ? 'miss' : 'hit';
  const card = STEP === 3 || STEP === 6 ? <ResultCard event={eventFor(key, 'gm')} effectsMode="suggest" onApply={none} onDone={none} onLater={none} />
    : STEP === 5 && B ? <DamageQuestion /> : null;
  const logKeys: EventKey[] = STEP === 4 ? ['missApplied', 'hitApplied'] : STEP === 5 ? [B ? 'asked' : 'hit'] : [key];
  return (
    <main className={cn('relative flex h-dvh min-h-0 flex-col bg-canvas text-ink min-[820px]:flex-row', !sheet && 'max-[819px]:h-auto max-[819px]:min-h-page')}>
      <div className="relative flex min-h-[18rem] min-w-0 flex-1 flex-col">
        <header className="shrink-0 border-b border-ink/12 bg-surface">
          <div className="flex min-h-14 flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2">
            <h1 className={cn('m-0 font-heading text-lg leading-6 font-bold text-ink', CAP)}>The Lantern Road, Cellar</h1>
            <p className={cn('m-0 text-sm leading-5 text-ink-muted', CAP)}>{`Round 2, ${STEP === 6 ? 'Bandit Captain\'s' : 'Brann\'s'} turn`}</p>
          </div>
          {note && <div className="px-4 pb-3"><MockNote>{note}</MockNote></div>}
        </header>
        <div className="relative min-h-0 min-w-0 flex-1 p-4 max-[819px]:h-[18rem] max-[819px]:flex-none">
          {pick && <Marker n={2} className="left-1 top-1" />}
          <AttackMap label="Scene map, Cellar" tokens={pick ? TOKENS_FAR : TOKENS} turnId={STEP === 6 ? 'bandit' : 'brann'}
            selected={pick ? null : STEP === 6 ? 'brann' : STEP === 1 ? null : 'goblin'} dim={pick ? OUT : undefined} reach={pick ? REACH : undefined} onToken={pick ? none : undefined} />
        </div>
        {card && (
          <div className="flex shrink-0 justify-end px-4 pb-4 min-[820px]:absolute min-[820px]:inset-x-0 min-[820px]:bottom-0 min-[820px]:z-10">
            <div className="relative w-full min-[1024px]:w-auto min-[1024px]:min-w-[28rem]"><Marker n={2} className="-left-3 -top-3" />{card}</div>
          </div>
        )}
      </div>
      <aside className="relative flex min-h-0 w-full shrink-0 flex-col border-t border-ink/12 bg-surface min-[820px]:w-[24rem] min-[820px]:border-l min-[820px]:border-t-0 min-[1280px]:w-[28rem]">
        {!sheet && <Marker n={1} className="max-[819px]:-top-3 max-[819px]:left-4 min-[820px]:-left-2.5 min-[820px]:top-[3.9rem]" />}
        {pick ? <PickPanel weapon="Handaxe" list={FAR} normal={THROW.normal} long={THROW.long} /> : (
          <>
            <PanelHeader icon={Dices} title="Dice" subtitle="Roll log" />
            {!sheet && <div className="min-h-0 overflow-y-auto px-4 pb-4 pt-4"><Log keys={logKeys} /></div>}
          </>
        )}
      </aside>
      {sheet && <SheetWindow><div className="relative"><Marker n={1} className="-left-6 top-0" /><TargetLine target={STEP === 1 ? null : GOBLIN} /></div></SheetWindow>}
    </main>
  );
}
