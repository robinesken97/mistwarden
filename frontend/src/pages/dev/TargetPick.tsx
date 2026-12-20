// Added for Mistwarden on 2026-12-18.
// ============================================
// Target pick and save request, as a picture sequence (dev only, /dev/target-pick,
// never in a production build; nothing here is wired, the state is a fixture).
// ?step=1..6, ?spell=fireball (default) | hold (Hold Person: a count and a range,
// a humanoid check, a condition on a fail, no damage), ?card= (steps 3 and 5: a state of the card, targetPick/StateCard.tsx), ?before (step 6: the log before the DM applies the
// result, no amounts, Z3), ?marks (numbered markers in card corners, for the
// pictures), ?sheet=wide|narrow (step 6 alone), ?spell=meteor (step 6, the sheet's wide log: a giant spell's head alone),
// ?spell=delayed (Delayed Blast Fireball: the longest SRD name with a save and damage, Fireball's targets; the Lich casts it),
// ?defenses / ?numbers (the campaign's switches "players see defenses" / "players see AC and DC", both off by default),
// ?grid=shared (a giant cast's sums on the text's lines, opened beside their groups), ?amount=middle (step 6 wide: the amount on the row's middle).
//   1  Cast from the sheet: the real Spells tab, Cast at open, the slot level.
//   2  Pick the targets on the map: the spell's area or range, the list with a switch each, the count.
//   3  The save request as one target's owner sees it (a prompt over the map, the DC only on their own save).
//   4  The GM while the saves come in: who has rolled, who is waiting, the map's marks.
//   5  Resolved: what each target takes (half, a defense), the condition on a fail, Apply.
//   Steps 3 to 5 show the table's own cards (components/campaign/combat/CombatCards.tsx) where the table notices stand, over the map.
//   6  The log: the Dice tab (version 3) and the sheet's wide protocol, from one stored event.
// Every step reads one CombatEvent (PR #392's types) of the cast, by its stage.
// Names: SRD 5.1 or invented.
// ============================================

import { useEffect, useMemo, useRef, useState } from 'react';
import { Dices, ScrollText, UserRound } from 'lucide-react';
import { PanelHeader } from '@/components/ui/PanelHeader';
import { rollsOf, sentTo, buildEvent, candidates, CELL, COLS, DRAG_ORIGIN, SPELLS, TOKENS, type SpellKey, type Viewer } from './targetPick/data';
import TargetMap, { type Mark } from './targetPick/TargetMap';
import { ArcanaRuleCard, PickCard } from './targetPick/Panels';
import StateCard from './targetPick/StateCard';
import { cardDraft } from './logNeu/cardDraft';
import Fight from './logNeu/forms';
import SheetPanel from './targetPick/SheetPanel';
import { LogList } from './targetPick/Log';
import { MockNote } from './targetPick/parts';
import { cn } from '@/utils/cn';
import type { ReactNode } from 'react';

const query = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams();
const STEP = Math.min(6, Math.max(1, Number(query.get('step')) || 1));
const SPELL: SpellKey = (['hold', 'meteor', 'delayed'] as const).find((k) => k === query.get('spell')) ?? 'fireball';
const FLAGS = { playersSeeDefenses: query.has('defenses'), playersSeeTargetNumbers: query.has('numbers') };
/** Step 3, the log once the result is applied (03b): no card. */
const AFTER = STEP === 3 && query.has('after');
const MARKS = query.has('marks');
const PLACE = query.get('place');
const BEFORE = query.has('before');
const OPENED = query.has('open');
/** r14h: the sheet's spell list for the level-head variants: no block open (?plain, ?scroll), levels with all slots used (?spent=3,4), ?slots=group|after, ?line=none, ?gems=wide (32 px gem targets; implies slots=group). */
const PLAIN = query.has('plain');
const SPENT = (query.get('spent') ?? '').split(',').map(Number).filter(Boolean);
const LEVEL_HEAD = { slots: query.get('slots') === 'after' ? 'after' as const : query.get('slots') === 'group' || query.get('gems') === 'wide' ? 'group' as const : undefined, line: query.get('line') === 'none' ? 'none' as const : undefined, gems: query.get('gems') === 'wide' ? 'wide' as const : undefined };
/** The states of the cards (steps 3 to 5), targetPick/StateCard.tsx. */
const CARD = query.get('card');
/** ?rows=l | f (steps 3 to 5): the cards with the head and the rows of the log's form L or F (/dev/log-neu?form=L), and that log beside them; a draft. ?nonote: no mock note, for the pictures. ?outcome=W|K|S: the outcome as words, short words or symbols (logNeu/outcome.tsx). */
const DRAFT = query.get('rows') === 'l' ? 'L' as const : query.get('rows') === 'f' ? 'F' as const : null;
/** The covered-targets question for the owner (?cover=a | b, wide screens): a the card as built, in the corner at the foot; b the card opens in the corner that covers the fewest tokens and, while saves are missing, its list is folded to the head. */
const COVER_B = query.get('cover') === 'b';
type Corner = 'br' | 'bl' | 'tr' | 'tl';
const CARDS = STEP >= 3 && STEP <= 5;
const VIEWER: Viewer = query.get('viewer') === 'tamsin' ? 'tamsin' : 'gm';
const VIEW: 'sheet' | 'dice' = query.get('view') === 'dice' ? 'dice' : 'sheet';

/** Who has not rolled at step 4: Odo's player (Fireball), nobody (Hold Person's saves are the app's). */
const WAITING: Record<SpellKey, string[]> = { fireball: ['odo'], hold: [], meteor: [], delayed: ['odo'] };
/** Step 3 (the player's view during the saves): the NPCs are already rolled by the server; Odo's player and Tamsin's player still have to roll. */
const WAITING_3 = ['odo', 'tamsin'];
const NONE: string[] = [];

/** The rail beside the map from 820 px, full height; under the map below that (a phone only shrinks: the same two parts). */
const RAIL = 'flex min-h-0 w-full shrink-0 flex-col border-t border-ink/12 bg-surface max-[819px]:max-h-[60dvh] min-[820px]:w-[24rem] min-[820px]:border-l min-[820px]:border-t-0 min-[1280px]:w-[28rem]';
const CAP = '[text-box:trim-both_cap_alphabetic]';

/**
 * A review marker for the pictures only (?marks): an INK-coloured square outside the card's corner, never lilac and never round (the
 * lilac discs are the map's pick numbers) and never on a title row.
 */
function Marker({ n, className }: { n: number; className?: string }) {
  if (!MARKS) return null;
  return <span data-marker={n} aria-hidden="true" className={cn('pointer-events-none absolute z-50 grid size-5 place-items-center rounded-[4px] bg-ink text-xs font-bold text-canvas ring-2 ring-canvas', className)}>{n}</span>;
}

function Header({ title, sub, note }: { title: string; sub: string; note?: ReactNode }) {
  return (
    <header className="shrink-0 border-b border-ink/12 bg-surface">
      <div className="flex min-h-14 flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2">
        <h1 className={cn('m-0 font-heading text-lg leading-6 font-bold text-ink', CAP)}>{title}</h1>
        <p className={cn('m-0 text-sm leading-5 text-ink-muted', CAP)}>{sub}</p>
      </div>
      {note && <div className="px-4 pb-3"><MockNote>{note}</MockNote></div>}
    </header>
  );
}

/** The note of a picture: what it is and who sees it. */
function noteFor(): ReactNode {
  const hold = SPELL === 'hold';
  switch (STEP) {
    case 1: return OPENED ? 'The spell\'s details opened (the chevron): the head facts as a calm list, the description in paragraphs. The text is written for this page.' : 'The outlined Cast button starts the target pick (step 2), after the slot level is chosen, as today.';
    case 2:
      if (hold) return 'No area: the caster taps creatures on the map or switches them here, up to the count. A locked switch says why.';
      if (PLACE === 'drag') return 'Mid-drag: the sphere follows the pointer (the Spell area tool\'s preview) and the list follows it live. Releasing pins it. Proposal, not built yet.';
      if (PLACE === 'arcana') return 'Table rule, off by default, not built yet: an Arcana check decides the creatures on the edge, against the DC the DM sets in the Rules tab (card 3).';
      return 'Proposal, not built yet. The sphere is pinned: a creature whose centre is inside is chosen and locked, as the app counts it today. One the sphere only touches is "on the edge": not chosen, but it can be. Feet are grid feet, so Marsh Ogre reads 20 ft and still lies outside the round sphere.';
    case 3:
      if (AFTER && FLAGS.playersSeeDefenses) return 'Switch "Players see creature defenses" on (Rules tab, off by default): after Apply, the NPC rows show the amount and marks (half, resisted, immune) too; player characters\' rows always do. NPC saves stay outcomes only (no die, bonus or total).';
      return AFTER ? 'Tamsin\'s player after the DM applied the result: Maren\'s roll and sum as sent to everyone, NPC saves as outcomes only, Odo\'s roll (a PC), an amount with its marks (half, resisted, immune) on every player character\'s row (Odo\'s too), none on NPCs. The DC stands in the head: the cast asked her for a save.' : `As Tamsin's player sees it during the saves: ${SPELLS[SPELL].caster}'s roll is public, the NPCs' outcomes are decided (no die, bonus or total), Odo waits, Tamsin is asked (card under the map). No amounts before Apply. The DC stands in the head because the save is hers.`;
    case 4: return 'The DM\'s view while the saves come in: who has rolled, who still waits. The die rolls for one creature, Resolve now for all.';
    case 5: return CARD ? null : 'The DM\'s view once every save is in. Nothing changes until Apply.';
    case 6: return VIEW === 'dice' ? `Dice tab, version 3. ${VIEWER === 'gm' ? (BEFORE ? 'The DM\'s view before Apply: the amounts muted, bold once applied.' : 'The DM\'s view after Apply.') : 'Tamsin\'s player: Maren\'s dice and sum are public, NPC saves show the outcome only, an amount with its marks on every player character\'s row, none on NPCs, no hidden conditions, the DC because she was asked for a save.'}` : null;
    default: return null;
  }
}

export default function TargetPick() {
  const spell = SPELL;
  const s = SPELLS[spell];
  const origin = PLACE === 'drag' ? DRAG_ORIGIN : undefined;
  const [picked, setPicked] = useState<string[]>(() => (spell === 'hold' ? candidates(spell).filter((c) => c.chosen).map((c) => c.token.id) : PLACE === 'arcana' ? ['scout'] : []));
  useEffect(() => { document.title = `Target pick, step ${STEP}`; }, []);
  const waiting = WAITING[spell];
  const column = useRef<HTMLDivElement>(null);
  const cardBox = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  // Draft: the corner of the map area whose card rectangle (16 px from the map's edges) touches the fewest token discs of the drawn map; ties keep the foot, right.
  useEffect(() => {
    if (!COVER_B || !column.current || !cardBox.current) return;
    const measure = () => {
      const col = column.current!.getBoundingClientRect();
      const area = column.current!.querySelector('canvas')?.parentElement?.getBoundingClientRect();
      const card = cardBox.current!.getBoundingClientRect();
      const map = column.current!.querySelector('canvas')?.getBoundingClientRect();
      if (!map || !area || window.innerWidth < 820) return;
      const zoom = map.width / (COLS * CELL);
      const rects: Record<Corner, [number, number]> = { br: [area.right - 16 - card.width, area.bottom - 16 - card.height], bl: [area.left + 16, area.bottom - 16 - card.height], tr: [area.right - 16 - card.width, area.top + 16], tl: [area.left + 16, area.top + 16] };
      const covered = (c: Corner) => TOKENS.filter((t) => {
        const cx = map.left + (t.position.x + 0.5) * CELL * zoom;
        const cy = map.top + (t.position.y + 0.5) * CELL * zoom;
        const [x, y] = rects[c];
        return cx + (CELL / 2) * zoom > x && cx - (CELL / 2) * zoom < x + card.width && cy + (CELL / 2) * zoom > y && cy - (CELL / 2) * zoom < y + card.height;
      }).length;
      const best = (['br', 'bl', 'tr', 'tl'] as const).reduce((a, c) => (covered(c) < covered(a) ? c : a), 'br' as Corner);
      setAt({ x: rects[best][0] - col.left, y: rects[best][1] - col.top });
    };
    const t = window.setTimeout(measure, 400);
    window.addEventListener('resize', measure);
    return () => { window.clearTimeout(t); window.removeEventListener('resize', measure); };
  }, []);

  // Z3: the log shows amounts only once the result is applied, so the player's log after the result (03b) is after Apply.
  const stage = STEP === 3 && AFTER ? 'applied' : STEP <= 4 ? 'rolled' : STEP === 5 ? (CARD === 'notset' ? 'applied' : 'resolved') : BEFORE ? 'resolved' : 'applied';
  const [arcanaDc, setArcanaDc] = useState(12);
  const open = STEP === 4 ? waiting : STEP === 3 && !AFTER ? WAITING_3 : NONE;
  const event = useMemo(() => buildEvent(spell, stage, open), [spell, stage, open]);
  const marks: Record<string, Mark> = useMemo(() => {
    if (STEP < 3) return {};
    return Object.fromEntries(event.targets.map((t) => [t.creature.tokenId, t.pending ? 'wait' : t.outcome === 'success' ? 'success' : 'fail'] as const));
  }, [event]);
  const toggle = (id: string) => setPicked((list) => (list.includes(id) ? list.filter((x) => x !== id) : s.count !== null && list.length >= s.count ? list : [...list, id]));
  const pickList = candidates(spell, origin);
  const fire = spell === 'fireball';
  const chosenNow = pickList.filter((c) => !c.blocked && (fire && !c.edge ? true : picked.includes(c.token.id))).map((c) => c.token.id);
  const edgeOpen = pickList.filter((c) => c.edge && !chosenNow.includes(c.token.id)).map((c) => c.token.id);
  const blockedIds = pickList.filter((c) => c.blocked).map((c) => c.token.id);
  const when = `Round 2, Maren's turn`;
  const note = !query.has('nonote') && noteFor();

  const map = (
    <div className={cn('relative min-h-0 min-w-0 flex-1 p-4', CARDS && !AFTER && 'max-[819px]:h-[18rem] max-[819px]:flex-none')}>
      {!(CARDS && !AFTER) && <Marker n={2} className="left-1 top-1" />}
      <TargetMap spell={spell} label={`Scene map, ${s.name}`}
        casterSelected={STEP === 1} numbered={spell === 'hold' && STEP === 2}
        chosen={STEP === 2 ? chosenNow : STEP >= 3 ? event.targets.map((t) => t.creature.tokenId) : []}
        showArea={spell === 'fireball' && STEP >= 2}
        showRange={spell === 'hold' && STEP === 2}
        origin={origin} dragging={PLACE === 'drag' && STEP === 2} edge={STEP === 2 ? edgeOpen : []}
        marks={marks} turnId="maren" dim={STEP === 2 ? blockedIds : []} />
    </div>
  );

  // Step 6, view sheet (default): the sheet page's protocol in its wide form, the sheet's own width (max 1100 px), no rail.
  if (STEP === 6 && VIEW === 'sheet') {
    return (
      <main className="flex h-dvh min-h-0 flex-col bg-canvas text-ink">
        <Header title={s.caster} sub={`Round 2, ${VIEWER === 'gm' ? 'all rolls' : 'Tamsin\'s player'}`} />
        <div className="relative mx-auto flex min-h-0 w-full max-w-[1100px] flex-1 flex-col overflow-y-auto p-4" data-card="wide">
          <Marker n={1} className="left-0 top-4" />
          <div className="mb-4"><PanelHeader icon={ScrollText} title="Roll log" subtitle={`${s.name} and its saves`} className="px-0" rule={false} /></div>
          <div className="rounded-xl border border-ink/12 bg-surface p-4"><LogList event={event} spell={spell} form="auto" viewer={VIEWER} flags={FLAGS} /></div>
          <MockNote className="mt-4">{spell === 'meteor' ? 'A giant spell\'s head: one line per damage type, up to 20 dice each. The spell and its level share the first line, the DC, the ability and each formula with its type\'s symbol the second. The boxes keep the symbol so the lines stay apart. Its saves follow as in Fireball\'s log.' : BEFORE ? 'Before the DM applies the result: the DM sees what each target takes, the amounts muted. They turn bold once applied; players see them only then.' : 'The sheet\'s protocol in its wide form, as the DM sees it after Apply (amounts after resistances and marks). A player sees the same rows with the cast\'s dice and sum, NPC saves as outcomes only (no die, bonus or total), an amount on every player character (not on NPCs), no conditions the DM keeps hidden, and the DC only when the cast asked them for a save (or with the switch "Players see AC and DC").'}</MockNote>
        </div>
      </main>
    );
  }

  const rail = (() => {
    if (STEP === 1) return <div className="relative flex min-h-0 flex-1 flex-col"><PanelHeader icon={UserRound} title="Maren" subtitle="Wizard 7, Spells" /><div className="min-h-0 flex-1 overflow-y-auto" data-scroll="sheet"><SheetPanel spell={spell} opened={OPENED} plain={PLAIN} scroll={query.has('scroll')} spent={SPENT} levelHead={LEVEL_HEAD} /></div></div>;
    if (STEP === 6) return <div className="relative flex min-h-0 flex-1 flex-col"><PanelHeader icon={Dices} title="Dice" subtitle="Roll log" /><div className="min-h-0 overflow-y-auto px-4 pb-4 pt-4"><LogList event={event} spell={spell} form="narrow" viewer={VIEWER} flags={FLAGS} /></div></div>;
    if (STEP === 2) return <div className="relative flex min-h-0 flex-1 flex-col"><PickCard spell={spell} picked={picked} onToggle={toggle} origin={origin} dragging={PLACE === 'drag'} arcanaDc={PLACE === 'arcana' ? arcanaDc : null} /></div>;
    return (
      <div className="relative flex min-h-0 flex-1 flex-col">
        <PanelHeader icon={Dices} title="Dice" subtitle="Roll log" />
        <div className="min-h-0 overflow-y-auto px-4 pb-4 pt-4">
          {DRAFT ? <Fight events={{ [event.id]: sentTo(event, STEP === 3 ? 'tamsin' : 'gm', FLAGS) }} rolls={rollsOf(spell, event)} viewer={STEP === 3 ? 'player' : 'gm'} form={DRAFT} dice="closed" />
            : <LogList event={event} spell={spell} form="narrow" viewer={STEP === 3 ? 'tamsin' : 'gm'} flags={FLAGS} />}
        </div>
      </div>
    );
  })();

  return (
    // A phone has no room for map, save prompt and rail in one screen: in steps 3 to 5 the page scrolls, so the card stands whole above the rail (r14a2, B5).
    <main className={cn('relative flex h-dvh min-h-0 flex-col bg-canvas text-ink min-[820px]:flex-row', CARDS && 'max-[819px]:h-auto max-[819px]:min-h-page')}>
      <div ref={column} className="relative flex min-h-[18rem] min-w-0 flex-1 flex-col">
        <Header title="The Lantern Road, Cellar" sub={when} note={note} />
        {map}
        {STEP === 2 && PLACE === 'arcana' && (
          <div className="flex shrink-0 justify-start px-4 pb-4">
            <div className="relative w-full max-w-[26rem]"><Marker n={3} className="-left-3 -top-3" /><ArcanaRuleCard dc={arcanaDc} onDc={setArcanaDc} /></div>
          </div>
        )}
        {CARDS && !AFTER && (
          <div style={at ? { '--cx': `${at.x}px`, '--cy': `${at.y}px` } as React.CSSProperties : undefined} className={cn('flex shrink-0 justify-end px-4 pb-4 min-[820px]:absolute min-[820px]:z-10', COVER_B ? 'min-[820px]:left-(--cx) min-[820px]:top-(--cy) min-[820px]:w-[min(36rem,calc(100%-2rem))] min-[820px]:p-0' : 'min-[820px]:inset-x-0 min-[820px]:bottom-0')}>
            <div ref={cardBox} className="relative w-full"><Marker n={2} className="-left-3 -top-3" /><StateCard step={STEP} spell={spell} event={event} card={CARD} folded={COVER_B} draft={DRAFT ? cardDraft(DRAFT === 'L', rollsOf(spell, event)) : undefined} /></div>
          </div>
        )}
      </div>
      <aside className={cn(RAIL, 'relative', /* the wide table's own rail (DesktopTable), which the surfaces of form F stand out from */ DRAFT === 'F' && 'lg:bg-[color-mix(in_srgb,var(--color-surface)_30%,var(--color-canvas))]')}>
        <Marker n={1} className="max-[819px]:-top-3 max-[819px]:left-4 min-[820px]:-left-2.5 min-[820px]:top-28" />
        {rail}
      </aside>
    </main>
  );
}
