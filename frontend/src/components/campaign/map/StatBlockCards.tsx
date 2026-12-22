// ============================================
// The GM's stat block cards during play (map/statCardSlots.ts holds which
// are open). On the wide layout and a tablet each is a card 360 px wide left
// of the rail, the older at the left, that its header drags (within the
// map, left of the rail and above the dock); the header
// names the token and its square, the only place the map gives grid
// coordinates, with Pin (where two cards fit) and Close. On a phone the one
// block is a half-height sheet on the dock that its handle takes to full.
//
// The 5E block's saves, skills and actions roll through `onRoll`, the token
// menu's own roll path (MapCanvas), and it carries the controls for what the
// creature has spent (creatureParts.tsx). Never shown to players: MapCanvas draws
// this for the GM alone, and a player's tokens carry no stat block.
// ============================================

import { useEffect, useState, type PointerEvent, type ReactNode } from 'react';
import { GripVertical, Pin, X } from 'lucide-react';
import type { GameSystem, Token } from '@/types';
import { useGameStore } from '@/stores/gameStore';
import { tokenDisplayName } from '@/utils/tokenDisplayName';
import { cn } from '@/utils/cn';
import { Block, Hint } from '@/components/ui/Block';
import { Row } from '@/components/ui/Row';
import { CLOSE_BUTTON_IN_ROW } from '@/components/ui/Modal';
import StatBlockViewer from '@/components/campaign/npc-stat-blocks/StatBlockViewer';
import { BottomSheet, type SheetHeight } from '@/components/campaign/compact/BottomSheet';
import { useStatBlockCards } from './statCardSlots';
import { useCreatureParts } from './creatureParts';

interface StatBlockCardsProps {
  /** A phone: one sheet on the dock. */
  phone: boolean;
  /** Where the cards stand on the map, in px from its top, right and bottom edges. */
  place: { top: number; right: number; bottom: number };
  gameSystem: GameSystem | null;
  onRoll: (token: Token, expression: string, purpose: string) => void;
}

const squareOf = (token: Token) => `Square ${Math.round(token.position.x)}, ${Math.round(token.position.y)}`;

const ICON_BUTTON = 'inline-flex size-10 pointer-coarse:size-11 shrink-0 items-center justify-center rounded-[10px] focus-visible:outline-2 focus-visible:outline-brand';

export default function StatBlockCards({ phone, place, gameSystem, onRoll }: StatBlockCardsProps) {
  const { cards, slots, close, togglePin } = useStatBlockCards();
  const tokens = useGameStore((s) => s.tokens);
  const [height, setHeight] = useState<SheetHeight>('half');

  // A token taken off the map, or its block, takes its card with it.
  useEffect(() => {
    for (const card of cards) if (!tokens[card.tokenId]?.statBlock) close(card.tokenId);
  }, [cards, tokens, close]);

  const open = cards.flatMap((card) => {
    const token = tokens[card.tokenId];
    return token?.statBlock ? [{ card, token, statBlock: token.statBlock }] : [];
  });
  const body = (token: Token, statBlock: NonNullable<Token['statBlock']>) => (
    <CardBody key={token.id} token={token} statBlock={statBlock} gameSystem={gameSystem} onRoll={onRoll} />
  );

  if (phone) {
    const first = open[0];
    if (!first) return null;
    return (
      <BottomSheet
        open
        title={tokenDisplayName(first.token)}
        height={height}
        onHeightChange={setHeight}
        onClose={() => { close(first.token.id); setHeight('half'); }}
        edges={{ top: '3.25rem', bottom: 'calc(57px + env(safe-area-inset-bottom))' }}
      >
        {/* The sheet's surface is the dark themes' fill: its soft buttons take the step above, or they would not show. */}
        <Block className="px-4 pb-4 [--color-fill:var(--color-fill-on)]">
          <Hint>{squareOf(first.token)}</Hint>
          {body(first.token, first.statBlock)}
        </Block>
      </BottomSheet>
    );
  }

  if (open.length === 0) return null;
  return (
    <div data-stat-cards="" className="pointer-events-none absolute z-30 flex items-start gap-2" style={place}>
      {open.map(({ card, token, statBlock }) => (
        <StatCard
          key={card.tokenId}
          name={tokenDisplayName(token)}
          square={squareOf(token)}
          pinned={slots > 1 ? card.pinned : null}
          onPin={() => togglePin(token.id)}
          onClose={() => close(token.id)}
        >
          {body(token, statBlock)}
        </StatCard>
      ))}
    </div>
  );
}

function CardBody({ token, statBlock, gameSystem, onRoll }: {
  token: Token; statBlock: NonNullable<Token['statBlock']>; gameSystem: GameSystem | null; onRoll: StatBlockCardsProps['onRoll'];
}) {
  const roll = (expression: string, purpose: string) => onRoll(token, expression, purpose);
  const creature = useCreatureParts(token, gameSystem, roll);
  return <StatBlockViewer statBlock={statBlock} tokenName={tokenDisplayName(token)} gameSystem={gameSystem} headless onRoll={roll} creature={creature} />;
}

function StatCard({ name, square, pinned, onPin, onClose, children }: {
  name: string; square: string;
  /** Null where one card fits, which has no Pin. */
  pinned: boolean | null;
  onPin: () => void; onClose: () => void; children: ReactNode;
}) {
  // shortcut: a dragged card is not kept on the map as it shrinks; Close and open again to bring it back.
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [drag, setDrag] = useState<{ pointerId: number; x: number; y: number; from: { x: number; y: number }; min: { x: number; y: number }; max: { x: number; y: number } } | null>(null);
  const grip = {
    onPointerDown: (e: PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0 || (e.target as Element).closest('button')) return;
      try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* a pointer already gone */ }
      // The card stays on the map: its left and top edges (the cards' box's
      // positioned parent), and the box's right (the rail) and bottom (the dock).
      const card = e.currentTarget.parentElement!.getBoundingClientRect();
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
      aria-label={`${name} stat block`}
      className="pointer-events-auto flex max-h-full w-[22.5rem] max-w-[calc(100vw-2rem)] min-h-0 flex-col rounded-xl border border-brand/20 bg-surface/95 text-ink shadow-[0_10px_25px_var(--color-canvas)] backdrop-blur-xs"
      style={{ transform: `translate(${offset.x}px, ${offset.y}px)` }}
    >
      <div {...grip} className={cn('flex shrink-0 touch-none items-start gap-2 pt-4 pb-2 pr-4 pl-2 select-none', drag ? 'cursor-grabbing' : 'cursor-grab')} title="Drag to move">
        <GripVertical className="size-4 shrink-0 text-ink-muted" aria-hidden="true" />
        <Row
          flush
          className="min-w-0 flex-1"
          title={<h3 className="contents font-heading text-lg leading-6 font-bold text-brand-ink">{name}</h3>}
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
      <div className="min-h-0 overflow-y-auto overscroll-contain border-t border-ink/10 px-4 pt-2 pb-4">{children}</div>
    </section>
  );
}
