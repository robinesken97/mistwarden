// Added for Mistwarden on 2026-12-19.
// ============================================
// /dev/log-neu: the dice log thought through anew (Robin, 19.12.), the forms of one and the same fight in the real places. A dev-only
// route (App.tsx, never in a production build); nothing here is in the app.
//   ?form=0|K|B|A|N|N1|L|F   today, the smallest change, the hit list, the sentence, the turn block; N1 its gaps repaired; one row per creature, parted by lines (L) or each deed on a surface (F, the owner's choice)
//   ?word=rows      F: the damage's type in words under every number (else once, under the head's)
//   ?outcome=W|K|S  F and its cards: the outcome as words (Success / Fail, Hit / Miss, Critical hit), short words (Pass / Fail, Hit / Miss, Crit) or symbols (a check and a cross); ?saves=plain: a plain check and cross on saves too (else the saving throw's shield)
//   ?damage=right   L: what a creature took right of the outcome (else left) | ?marks=under   what changed it under the amount (else beside) | ?ring=24   small rings
//   ?viewer=gm|player   the DM, or Tamsin's player, who looks on
//   ?dice=closed|d20|open   the dice by a tap | the deciding d20 beside its number | every die all the time
//   ?input=fold         the panel's input area as one line (a separate proposal)
//   ?at=sheet           the sheet's roll log instead of the Dice tab, its open list as a panel of limited width
//   ?cut=attacks|fireball|pair|types|single|word   a part of the fight alone (types: several damage types, single: one target, word: a type word wider than its number); ?applied the Fireball once it is through
//   ?target=head   an attack on ONE target keeps its damage in the head (else it stands in the target's row, behind the vertical line)
//   ?flow               the Dice tab at its full height, no scroll area
// The Dice tab is the real DiceRoller (RailDice) and the sheet's log the real PlayRollLog; a form other than 0 is put into their list in
// place of the live entries. The log opens at its newest entry, at the bottom, as both do today.
// ============================================

import { useEffect, useLayoutEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ChevronUp, Send } from 'lucide-react';
import Button from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { PlayRollLog } from '@/components/character/play/PlayRollLog';
import { cn } from '@/utils/cn';
import { PlayFrame } from '../LogDev';
import RailDice, { type RailState } from '../RailDice';
import { fight, type Viewer } from './data';
import Fight, { FORMS, type DiceMode, type Form } from './forms';
import { CAP } from './parts';
import type { WordIn } from './FormF';
import type { Look } from './TargetLine';

const params = new URLSearchParams(typeof window === 'undefined' ? '' : window.location.search);
const pick = <T extends string>(key: string, all: readonly T[], other: T): T => all.find((v) => v === params.get(key)) ?? other;
const FORM: Form = pick('form', FORMS, 'B');
const VIEWER: Viewer = pick('viewer', ['gm', 'player'] as const, 'gm');
const DICE: DiceMode = pick('dice', ['closed', 'd20', 'open'] as const, FORM === 'B' ? 'd20' : 'closed');
const FIGHT = fight(VIEWER, { cut: params.get('cut'), applied: params.has('applied') });
const LOOK: Look = { damage: pick('damage', ['left', 'right'] as const, 'left'), marks: pick('marks', ['beside', 'under'] as const, 'beside') };
const WORD: WordIn = pick('word', ['head', 'rows'] as const, 'head');
const RAIL: RailState = {
  role: VIEWER === 'gm' ? 'GM' : 'PLAYER', rolls: FIGHT.rolls, events: FIGHT.events,
  macros: [['Longsword', '1d20+5'], ['Sneak Attack', '3d6'], ['Fireball', '8d6'], ['Hit Die', '1d10+2'], ['Stat roll', '4d6kh3']]
    .map(([name, expression], i) => ({ id: `m${i}`, userId: 'u-me', campaignId: 'c', name, expression, characterName: null, purpose: null, createdAt: '', updatedAt: '' })),
};

/** An element of the real component, once it is on the page. */
function useElement(selector: string): HTMLElement | null {
  const [el, setEl] = useState<HTMLElement | null>(null);
  useEffect(() => {
    const look = () => setEl(document.querySelector<HTMLElement>(selector));
    look();
    const seen = new MutationObserver(look);
    seen.observe(document.body, { childList: true, subtree: true });
    return () => seen.disconnect();
  }, [selector]);
  return el;
}

/** The form in the real log's scroller, its own entries hidden (page CSS below); at the newest entry, as the live log opens. Form F: an entry higher than the scroller (a Fireball over the open input on an iPad) opens at its head, 12 px over the turn's ring, not at its last rows. */
function InLog({ children }: { children: ReactNode }) {
  const log = useElement('[role=log]');
  useLayoutEffect(() => {
    if (!log) return;
    const down = () => {
      log.scrollTop = log.scrollHeight;
      const turn = FORM === 'F' ? [...log.querySelectorAll<HTMLElement>('[data-turn]')].pop() : undefined;
      if (turn) log.scrollTop += Math.min(0, turn.getBoundingClientRect().top - log.getBoundingClientRect().top - 12);
    };
    const sized = new ResizeObserver(down);
    sized.observe(log);
    const timer = window.setTimeout(down, 400);
    return () => { sized.disconnect(); window.clearTimeout(timer); };
  }, [log]);
  return log && createPortal(<div data-log-neu="">{children}</div>, log);
}

/** The proposal for the input area: one line, the rest behind the key at its end. */
function FoldedInput({ onOpen }: { onOpen: () => void }) {
  const area = useElement('[data-rail-dice] .row-group-ruled');
  return area?.parentElement && createPortal(
    <div data-folded-input="" className="mt-4 flex shrink-0 gap-u8 border-t border-ink/12 pt-4">
      <Input aria-label="Dice expression" placeholder="2d6+3" className="h-11 min-w-0 flex-1 px-3 font-mono text-base" />
      {/* Off until something is typed, as the live one. */}
      <Button type="button" variant="soft-accent" disabled className="shrink-0"><Send className="size-4 shrink-0" aria-hidden="true" /><span className={CAP}>Roll</span></Button>
      <Button type="button" variant="soft" iconOnly icon={ChevronUp} aria-label="Dice and saved rolls" title="Dice and saved rolls" onClick={onOpen} className="shrink-0" />
    </div>,
    area.parentElement,
  );
}

/** The live entries and the live input area out of the way; a sheet, since the rows' own rules (index.css ROWS) are unlayered and beat a utility. */
const HideLive = () => <style>{'[role=log] > :not([data-log-neu]) { display: none !important; }'}</style>;
const HideInput = () => <style>{'[data-rail-dice] .row-group-ruled { display: none !important; }'}</style>;
/** The sheet's log no wider than it needs to be: its open list is a panel of 32 rem under the bar, not the bar's 1100 px. */
const SHEET_PANEL = cn(
  'sm:[&_[data-play-log]]:rounded-xl! sm:[&_[data-play-log]]:border-b-2!',
  'sm:[&_[data-play-log]>div]:right-auto sm:[&_[data-play-log]>div]:mt-2 sm:[&_[data-play-log]>div]:w-full sm:[&_[data-play-log]>div]:max-w-[32rem] sm:[&_[data-play-log]>div]:rounded-xl! sm:[&_[data-play-log]>div]:border-t-2!',
  '[&_[data-log-neu]]:py-4',
);

export default function LogNeu() {
  const [folded, setFolded] = useState(params.get('input') === 'fold');
  const list = FORM !== '0' && <InLog><Fight {...FIGHT} viewer={VIEWER} form={FORM} dice={DICE} ring={params.get('ring') === '24' ? 24 : undefined} look={LOOK} word={WORD} /></InLog>;
  if (params.get('at') === 'sheet') {
    return (
      <div className={cn(FORM !== '0' && SHEET_PANEL)}>
        {FORM !== '0' && <HideLive />}
        <Sheet />
        {list}
      </div>
    );
  }
  return (
    <div>
      {FORM !== '0' && <HideLive />}
      {folded && <HideInput />}
      <RailDice given={RAIL} />
      {list}
      {folded && <FoldedInput onOpen={() => setFolded(false)} />}
    </div>
  );
}

function Sheet() {
  useEffect(() => { document.querySelector<HTMLElement>('[data-play-log] button[aria-expanded=false]')?.click(); }, []);
  return (
    <PlayFrame>
      <PlayRollLog entries={FIGHT.rolls.map((roll) => ({ key: roll.id as string, kind: 'roll', roll }))} events={FIGHT.events} viewerIsGm={VIEWER === 'gm'} userId="u-tamsin" gmUserIds={new Set(['u-dm'])} where="Rolls go to the table of The Lantern Road." />
    </PlayFrame>
  );
}
