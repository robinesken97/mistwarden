// ============================================
// The GM's stat block cards during play (map/statCardSlots.ts holds which
// are open). On the wide layout and a tablet each is a card 384 px wide left
// of the rail, the older at the left, that its header drags (within the
// map, left of the rail and above the dock); the header
// names the token and its square, the only place the map gives grid
// coordinates, with Pin (where two cards fit) and Close. On a phone the one
// block is a half-height sheet on the dock that its handle takes to full.
// While a prompt card waits, a block is its head alone (on a phone over the
// cards in the stack); a press opens it until closed, and the cards are their
// one line while it stands (ui/noticeFold): above the phone's foot under the
// top cards, else under the block, which ends above them. The next card folds
// it again, unless somebody types in it.
// A token pressed on a phone is that head alone too, a character's as well as
// a creature's, for the GM and for the player whose it is (map/tokenPress.ts):
// a press on it opens the whole, `onOpenHead`.
//
// A 5E block is creature/CreatureSheet.tsx, with its own head; other systems
// keep the library's viewer. Rolls go through `onRoll`, the token menu's own
// roll path (MapCanvas), and a 5E block carries the controls for what the
// creature has spent (creatureParts.tsx). A block is never shown to players:
// their tokens carry none, and on a phone they get their own character's head.
// ============================================

import { useEffect, useLayoutEffect, useRef, useState, type ComponentProps, type PointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { GripVertical, Pin, X } from 'lucide-react';
import type { GameSystem, Token } from '@/types';
import type { CharacterHpInfo } from '@/utils/characterHp';
import { useGameStore } from '@/stores/gameStore';
import { tokenKind, tokenRing } from '@/utils/tokenColours';
import { tokenDisplayName } from '@/utils/tokenDisplayName';
import { cn } from '@/utils/cn';
import { CARD_COLUMN, PHONE_SHEET_EDGES, SIDEWAYS_QUERY, SIDEWAYS_SHEET_EDGES, TABLE_CARD, UNDER_TOP_CARDS } from '@/constants/layout';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { Block } from '@/components/ui/Block';
import { Row } from '@/components/ui/Row';
import IconButton from '@/components/ui/IconButton';
import { CLOSE_BUTTON_IN_ROW } from '@/components/ui/Modal';
import StatBlockViewer from '@/components/campaign/npc-stat-blocks/StatBlockViewer';
import { BottomSheet, type SheetHeight } from '@/components/campaign/compact/BottomSheet';
import { useTableChrome } from '@/stores/tableChromeStore';
import { shiftInto, useStatBlockCards } from './statCardSlots';
import { cancelTargets, useTargets } from '@/stores/targetStore';
import CreatureSheet from './creature/CreatureSheet';
import ApplyEffectDialog from '@/components/campaign/ApplyEffectDialog';
import { CARD_TITLE_CLASS } from '@/components/ui/PanelHeader';
import { scrollFade, useScrollMore } from '@/components/ui/ScrollCue';
import HeadShrunk from '@/components/sheet-head/HeadShrunk';
import { holdPressAfterMove, stackMoved } from '@/components/ui/stackSettle';
import { holdNotices, typingIn, useHeld } from '@/components/ui/noticeFold';
import { cardMotion, useMotionRef } from '@/components/ui/slideAway';

interface StatBlockCardsProps {
  /** A phone: one sheet on the dock. */
  phone: boolean;
  /** Where the cards stand on the map, in px from its top, right and bottom edges. */
  place: { top: number; right: number; bottom: number };
  gameSystem: GameSystem | null;
  onRoll: (token: Token, expression: string, purpose: string) => void;
  /** The whole of the token whose head was pressed: its block (left out), or its character's sheet. */
  onOpenHead?: (token: Token) => void;
  /** The hit points this viewer may see on a token (tokenHitTest.ts visibleTokenHp); left out, the token's own. */
  hpOf?: (token: Token) => CharacterHpInfo | null;
}

const squareOf = (token: Token) => `Square ${Math.round(token.position.x)}, ${Math.round(token.position.y)}`;

const ICON_BUTTON = 'inline-flex size-10 pointer-coarse:size-11 shrink-0 items-center justify-center rounded-[10px] focus-visible:outline-2 focus-visible:outline-brand';

export default function StatBlockCards({ phone, place, gameSystem, onRoll, onOpenHead = (token) => useStatBlockCards.getState().open(token.id), hpOf = (token) => token.hp ?? null }: StatBlockCardsProps) {
  const { cards, slots, close, togglePin, head, showHead } = useStatBlockCards();
  const tokens = useGameStore((s) => s.tokens);
  const [height, setHeight] = useState<SheetHeight>('half');
  const sideways = useMediaQuery(SIDEWAYS_QUERY);
  const waiting = useTableChrome((s) => s.waiting);
  const headSlot = useTableChrome((s) => s.noticeHeadSlot);
  // The one block opened over the waiting prompts.
  const [opened, setOpened] = useState<string | null>(null);
  // Whose "Apply effect" is open: held here, so a prompt that folds the block leaves the dialog and what is filled in.
  const [applying, setApplying] = useState<string | null>(null);
  useEffect(() => { if (!waiting) setOpened(null); }, [waiting]);
  const held = useHeld() === 'block';
  // A phone's sheet lies over the map: it is its head while its creature's targets are chosen.
  const choosing = useTargets((t) => t.choice?.actorTokenId);
  const notices = useTableChrome((s) => s.notices);
  const stackFoot = useTableChrome((s) => s.stackFoot);
  const toastRoom = useTableChrome((s) => s.toastRoom + s.stripRoom);
  // Every new card folds the block, except one somebody types in: that one stays, on a phone at half height, and the new card is a line.
  useEffect(() => useTableChrome.subscribe((s, before) => {
    if (s.waiting <= before.waiting) return;
    const typing = typingIn()?.dataset.statId;
    setOpened(typing ?? null);
    if (typing) setHeight('half');
  }), []);
  const folded = (tokenId: string) => waiting > 0 && !(held && opened === tokenId);
  const unfold = (tokenId: string) => { stackMoved(); setOpened(tokenId); holdNotices('block'); };
  const fold = () => { stackMoved(); holdNotices(null); };

  // A token taken off the map, or its block, takes its card with it.
  useEffect(() => {
    for (const card of cards) if (!tokens[card.tokenId]?.statBlock) close(card.tokenId);
  }, [cards, tokens, close]);
  useEffect(() => { if (head && !tokens[head]) showHead(null); }, [head, tokens, showHead]);

  const open = cards.flatMap((card) => {
    const token = tokens[card.tokenId];
    return token?.statBlock ? [{ card, token, statBlock: token.statBlock }] : [];
  });
  const fifth = gameSystem === 'FIFTH_EDITION';
  const viewer = (token: Token, statBlock: NonNullable<Token['statBlock']>) => (
    <StatBlockViewer statBlock={statBlock} tokenName={tokenDisplayName(token)} gameSystem={gameSystem} headless onRoll={(expression, purpose) => onRoll(token, expression, purpose)} />
  );
  const sheet = (token: Token, statBlock: NonNullable<Token['statBlock']>, head: Pick<ComponentProps<typeof CreatureSheet>, 'buttons' | 'grip' | 'square'>) => (
    <CreatureSheet key={token.id} token={token} statBlock={statBlock} gameSystem={gameSystem} onRoll={(expression, purpose) => onRoll(token, expression, purpose)} onApply={() => setApplying(token.id)} {...head} />
  );
  const twin = (token: Token) => open.filter((o) => tokenDisplayName(o.token) === tokenDisplayName(token)).length > 1;

  const render = () => {
    if (phone) {
      const pressed = head ? tokens[head] : undefined;
      if (pressed) {
        return headSlot && createPortal(
          <BlockHead
            className="w-full"
            token={pressed}
            hp={hpOf(pressed)}
            ac={pressed.statBlock?.ac}
            onOpen={() => {
              showHead(null);
              // Over waiting prompts a block would come up as its head again.
              if (waiting) unfold(pressed.id);
              onOpenHead(pressed);
            }}
            onClose={() => showHead(null)}
          />,
          headSlot,
        );
      }
      const first = open[0];
      if (!first) return null;
      const picking = choosing === first.token.id;
      if (folded(first.token.id) || picking) {
        const drop = () => { if (picking) cancelTargets(); };
        return headSlot && createPortal(
          <BlockHead className="w-full" token={first.token} hp={hpOf(first.token)} ac={first.statBlock.ac} onOpen={() => { drop(); unfold(first.token.id); }} onClose={() => { drop(); close(first.token.id); }} />,
          headSlot,
        );
      }
      return (
        <BottomSheet
          open
          title={tokenDisplayName(first.token)}
          subtitle={fifth ? undefined : squareOf(first.token)}
          ownHead={fifth}
          edge={tokenRing(tokenKind(first.token.type, first.token.disposition))}
          height={height}
          onHeightChange={setHeight}
          onClose={() => { if (waiting) fold(); else close(first.token.id); setHeight('half'); }}
          edges={{
            ...(sideways ? SIDEWAYS_SHEET_EDGES : PHONE_SHEET_EDGES),
            // Under the prompts' lines, or under a notice over them: a sheet's head is never covered.
            ...(held && stackFoot > 0 ? { top: `${stackFoot + 8}px` } : toastRoom ? { top: `calc(${UNDER_TOP_CARDS} + ${toastRoom}px)` } : undefined),
          }}
        >
          <div data-stat-id={first.token.id} data-holds="block" onClickCapture={holdPressAfterMove}>
            {fifth ? sheet(first.token, first.statBlock, {
              buttons: <IconButton ghost size="hit" icon={X} label={`Close ${tokenDisplayName(first.token)}`} onClick={() => { if (waiting) fold(); else close(first.token.id); setHeight('half'); }} />,
            }) : (
              <Block className="px-4 pb-4">
                {viewer(first.token, first.statBlock)}
              </Block>
            )}
          </div>
        </BottomSheet>
      );
    }

    if (open.length === 0) return null;
    return (
      <div
        data-stat-cards=""
        className="pointer-events-none absolute z-30 flex items-start gap-2"
        // Under a notice at the top of the column; held over the prompts, the cards end above their lines.
        style={{ ...place, top: place.top + toastRoom, ...(held && waiting > 0 && { bottom: Math.max(place.bottom, notices + 8) }) }}
      >
        {open.map(({ card, token, statBlock }) => folded(token.id) ? (
          <BlockHead key={card.tokenId} token={token} hp={hpOf(token)} ac={statBlock.ac} onOpen={() => unfold(token.id)} onClose={() => close(token.id)} />
        ) : (
          <StatCard
            key={card.tokenId}
            id={token.id}
            name={tokenDisplayName(token)}
            square={squareOf(token)}
            pinned={slots > 1 ? card.pinned : null}
            onPin={() => togglePin(token.id)}
            onClose={() => { if (waiting) fold(); else close(token.id); }}
            own={fifth ? (head) => sheet(token, statBlock, { ...head, square: twin(token) ? squareOf(token) : undefined }) : undefined}
          >
            {fifth ? null : viewer(token, statBlock)}
          </StatCard>
        ))}
      </div>
    );
  };

  return (
    <>
      {render()}
      {applying && tokens[applying] && <ApplyEffectDialog key={applying} source={tokens[applying]} onClose={() => setApplying(null)} />}
    </>
  );
}

const CARD_WIDTH = `${CARD_COLUMN.width} max-w-[calc(100vw-2rem)]`;

/** A stat block while a prompt waits, or a token pressed on a phone: its name, hit points, AC and X in one line. */
function BlockHead({ token, hp, ac, onOpen, onClose, className = CARD_WIDTH }: { token: Token; hp: CharacterHpInfo | null; ac?: number; onOpen: () => void; onClose: () => void; className?: string }) {
  const name = tokenDisplayName(token);
  return (
    <section ref={cardMotion.right} data-table-card="" data-stat-id={token.id} aria-label={token.characterId ? name : `${name} stat block`} onClickCapture={holdPressAfterMove} className={cn('pointer-events-auto text-ink', className, TABLE_CARD)}>
      <HeadShrunk
        creature
        name={name}
        hp={hp ? { ...(hp.form ?? hp), temp: hp.temp } : undefined}
        ac={ac}
        onOpen={onOpen}
        end={<button type="button" onClick={onClose} aria-label="Close" title="Close" className="inline-flex h-11 w-8 items-center justify-center rounded-[10px] text-ink-muted hover:bg-ink/5 hover:text-ink focus-visible:outline-2 focus-visible:outline-brand"><X className="size-5" aria-hidden="true" /></button>}
      />
    </section>
  );
}

function StatCard({ id, name, square, pinned, onPin, onClose, own, children }: {
  id: string; name: string; square: string;
  /** Null where one card fits, which has no Pin. */
  pinned: boolean | null;
  onPin: () => void; onClose: () => void; children: ReactNode;
  /** A 5E creature draws its own head (and scroller), taking the card's buttons and its drag. */
  own?: (head: Pick<ComponentProps<typeof CreatureSheet>, 'buttons' | 'grip'>) => ReactNode;
}) {
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const { ref: scroller, more } = useScrollMore<HTMLDivElement>(undefined, 'y');
  const ref = useRef<HTMLElement>(null);
  const moved = useMotionRef(cardMotion.right, ref);
  // A dragged card comes back inside as the room shrinks: the notices grow or the window changes.
  useLayoutEffect(() => {
    const card = ref.current;
    const box = card?.closest<HTMLElement>('[data-stat-cards]');
    if (!card || !box || typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(() => {
      const c = card.getBoundingClientRect();
      const lane = box.getBoundingClientRect();
      const map = box.offsetParent?.getBoundingClientRect() ?? lane;
      const x = shiftInto(c.left, c.right, map.left, lane.right);
      const y = shiftInto(c.top, c.bottom, map.top, lane.bottom);
      // Only a dragged card: one in its own place may be wider than a narrow map.
      setOffset((o) => ((o.x || o.y) && (x || y) ? { x: o.x + x, y: o.y + y } : o));
    });
    watch.observe(box);
    return () => watch.disconnect();
  }, []);
  const [drag, setDrag] = useState<{ pointerId: number; x: number; y: number; from: { x: number; y: number }; min: { x: number; y: number }; max: { x: number; y: number } } | null>(null);
  const grip = {
    onPointerDown: (e: PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0 || (e.target as Element).closest('button')) return;
      try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* a pointer already gone */ }
      // The card stays on the map: its left and top edges (the cards' box's
      // positioned parent), and the box's right (the rail) and bottom (the dock).
      const card = e.currentTarget.closest('[data-table-card]')!.getBoundingClientRect();
      const box = e.currentTarget.closest('[data-stat-cards]');
      const lane = box?.getBoundingClientRect() ?? card;
      const map = (box as HTMLElement | null)?.offsetParent?.getBoundingClientRect() ?? lane;
      setDrag({
        pointerId: e.pointerId, x: e.clientX, y: e.clientY, from: offset,
        min: { x: offset.x + map.left - card.left, y: offset.y + map.top - card.top },
        max: { x: offset.x + lane.right - card.right, y: offset.y + lane.bottom - card.bottom },
      });
    },
    onPointerMove: (e: PointerEvent<HTMLDivElement>) => {
      if (drag?.pointerId !== e.pointerId) return;
      const within = (v: number, min: number, max: number) => Math.max(min, Math.min(Math.max(min, max), v));
      setOffset({
        x: within(drag.from.x + e.clientX - drag.x, drag.min.x, drag.max.x),
        y: within(drag.from.y + e.clientY - drag.y, drag.min.y, drag.max.y),
      });
    },
    onPointerUp: () => setDrag(null),
    onPointerCancel: () => setDrag(null),
  };
  return (
    <section
      ref={moved}
      // A token a finger lifts over the card goes back (MapCanvas).
      data-table-card=""
      data-stat-id={id}
      data-holds="block"
      aria-label={`${name} stat block`}
      onClickCapture={holdPressAfterMove}
      // A creature's block stands edge to edge as its sketch: the float edge lies outside the card's measure.
      className={cn('pointer-events-auto flex max-h-full min-h-0 flex-col text-ink', CARD_WIDTH, TABLE_CARD, own && 'border-0 shadow-[0_0_0_1px_var(--color-float-edge),0_8px_24px_rgb(0_0_0/0.5)]')}
      style={{ transform: `translate(${offset.x}px, ${offset.y}px)` }}
    >
      {own ? own({
        grip,
        buttons: <>
          {pinned !== null && <IconButton ghost size="hit" icon={Pin} label={pinned ? 'Unpin' : 'Pin'} title={pinned ? 'Pinned: stays open' : 'Pin: keep this card open.'} className={cn('-mr-3 w-8', pinned && 'text-brand-ink! hover:text-brand-ink!')} aria-pressed={pinned} onClick={onPin} />}
          <IconButton ghost size="hit" icon={X} label="Close" onClick={onClose} className="w-8" />
        </>,
      }) : (
        <>
          <div {...grip} className={cn('flex shrink-0 touch-none items-start gap-2 pt-4 pb-2 pr-4 pl-2 select-none', drag ? 'cursor-grabbing' : 'cursor-grab')} title="Drag to move">
            <GripVertical className="size-4 shrink-0 text-ink-muted" aria-hidden="true" />
            <Row
              flush
              className="min-w-0 flex-1"
              title={<h3 className={cn('contents leading-6', CARD_TITLE_CLASS)}>{name}</h3>}
              line={square}
              trailing={<>
                {pinned !== null && (
                  <button
                    type="button"
                    onClick={onPin}
                    aria-pressed={pinned}
                    aria-label={pinned ? 'Unpin' : 'Pin'}
                    title={pinned ? 'Pinned: stays open' : 'Pin: keep this card open.'}
                    className={cn(ICON_BUTTON, pinned ? 'border border-brand bg-brand/15 text-brand-ink' : 'border border-transparent text-ink-muted hover:bg-ink/5 hover:text-ink')}
                  >
                    <Pin className="size-5" aria-hidden="true" />
                  </button>
                )}
                <button type="button" onClick={onClose} aria-label="Close" title="Close" className={CLOSE_BUTTON_IN_ROW}>
                  <X className="size-[1.125rem]" aria-hidden="true" />
                </button>
              </>}
            />
          </div>
          {/* 16 px under the header as above the name, the line where the text scrolls under it midway. */}
          <div ref={scroller} className={cn('min-h-0 overflow-y-auto overscroll-contain border-t border-hairline px-4 pt-2 pb-4', scrollFade(more, { axis: 'y' }))}>{children}</div>
        </>
      )}
    </section>
  );
}
