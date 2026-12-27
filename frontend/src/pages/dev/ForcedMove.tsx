// Added for Mistwarden on 2026-12-19 (P8).
// ============================================
// The P8 cards with sample data, for pictures at the five widths: a dev-only
// route (/dev/forced-move, App.tsx, never in a production build). The push
// cards (PushPrompts.tsx) after Thunderwave, after Thunderwave stopped by a
// wall, and after Repelling Blast; the Push dialog fixed to a push (?dialog,
// ?dialog=far for more feet than the push grants, ?dialog=free for the free form
// without a grant, ?dialog=refused for a push the server refuses when Push is
// pressed, here a push already made, ?dialog=either for one that goes either way, ?dialog=gone for one it refuses already at
// the preview, as when the push was made elsewhere before the dialog opened);
// the tapped area's card (map/AreaCard.tsx, ?area) in its states: Move idle,
// armed, a point picked, refused (a surprised caster, another turn), no Move, no Delete,
// a line, a plain template, a long title, and on a small map (idle, and armed docked). The real components,
// fed by hand; the sockets are not asked. ?notice puts the first push card
// in the table's notice stack as the table shows it. Sample names are SRD 5.1
// or invented.
// ============================================

import { useEffect, useRef, useState } from 'react';
import { TableNotice, TableNoticeHost } from '@/components/campaign/DeathSaveTurnNotice';
import { PushCard, type PushCandidate } from '@/components/campaign/PushPrompts';
import PushDialog from '@/components/campaign/map/PushDialog';
import AreaCard, { AreaCardFloat, type AreaCardProps } from '@/components/campaign/map/AreaCard';
import { TokenDisposition, TokenLayer, TokenType, type Token } from '@/types';
import type { ForcedMoveAck, ForcedMoveRequest, PushResult } from '@/types/movement';
import { useGameStore } from '@/stores/gameStore';
import { cn } from '@/utils/cn';
import { MockNote } from './targetPick/parts';

const token = (id: string, name: string, type = TokenType.NPC, extra: Partial<Token> = {}): Token => ({
  id, name, imageUrl: '', position: { x: 2, y: 3 }, size: { width: 1, height: 1 }, layer: TokenLayer.TOKEN, visible: true,
  type, disposition: TokenDisposition.HOSTILE, conditions: [], rotation: 0, controlledBy: null, characterId: null, ...extra,
}) as unknown as Token;

const ILSE = token('ilse', 'Ilse', TokenType.PLAYER, { disposition: TokenDisposition.FRIENDLY, controlledBy: 'dev' });
const GOBLIN = token('gob', 'Goblin');
const BANDIT = token('bandit', 'Bandit Captain');
const TOKENS = { ilse: ILSE, gob: GOBLIN, bandit: BANDIT };

const QUERY = new URLSearchParams(window.location.search);
const grant = (over: Partial<PushCandidate>): PushCandidate => ({
  key: 'ev:gob', eventId: 'ev', mapId: 'dev', tokenId: 'gob', fromTokenId: 'ilse', feet: 10, direction: 'away', source: 'Thunderwave', on: 'fail', ...over,
});
/** A feature's save that moves the creature either way, its user's choice. */
const EITHER: Partial<PushCandidate> = { key: 'fs:gob', eventId: 'fs', source: 'Sample Shove', feet: 5, direction: 'either' };
/** A push that answers every preview with `result`, and every push with it as made. */
const answering = (result: Omit<PushResult, 'movedFt'> & { movedFt?: number }) => async (data: ForcedMoveRequest): Promise<ForcedMoveAck> => (
  { ok: true, moved: !data.preview, result: { ...result, movedFt: result.movedFt ?? data.feet } as PushResult }
);
const CLEAR = answering({ to: { x: 4, y: 3 }, path: [], stoppedBy: null });
const MADE = { ok: false, error: 'That push is already made.' } as const;
/** `?dialog=gone`: made elsewhere before the dialog opened, so even the preview is refused. */
const GONE = async (): Promise<ForcedMoveAck> => MADE;
/** `?dialog=refused`: the preview is clear, the push (after Push is pressed) is refused. */
const REFUSED = async (data: ForcedMoveRequest): Promise<ForcedMoveAck> => (data.preview ? CLEAR(data) : MADE);
const WALL = answering({ to: { x: 3, y: 3 }, path: [], movedFt: 5, stoppedBy: 'wall' });

/** What the card asks of Move: the hook's values, by hand. */
const move = (over: Partial<AreaCardProps['move']>): AreaCardProps['move'] => ({
  reach: { feet: 30, cost: 'bonus' }, armed: false, refused: false, words: null, ready: true, busy: false, go: async () => undefined, ...over,
});

const SPHERE: AreaCardProps['area'] = { label: 'Flaming Sphere', shape: 'sphere', sizeFt: 5, widthFt: null, element: 'fire', damage: '2d6', damageType: 'fire', audience: 'ALL' };
const MOONBEAM: AreaCardProps['area'] = { label: 'Moonbeam', shape: 'sphere', sizeFt: 5, widthFt: null, element: 'radiant', damage: '2d10', damageType: 'radiant', audience: 'ALL' };
const WALL_OF_FIRE: AreaCardProps['area'] = { label: 'Wall of Fire', shape: 'line', sizeFt: 60, widthFt: 5, element: 'fire', damage: '5d8', damageType: 'fire', audience: 'ALL' };
const PLAIN: AreaCardProps['area'] = { label: null, shape: 'sphere', sizeFt: 20, widthFt: null, element: 'water', damage: null, damageType: null, audience: 'GM' };
const LONG: AreaCardProps['area'] = { ...PLAIN, label: 'Circle of the Warden of the Pale Hollow, drawn by hand', element: 'none' };
const NAMES = ['Ilse', 'Goblin', 'Bandit Captain', 'Wolf', 'Skeleton', 'Giant Spider', 'Brann the Sleepless of Hollowmere'];
const covered = (n: number): Token[] => NAMES.slice(0, n).map((name, i) => token(`c${i}`, name));
const SURPRISED = 'Surprised: no move and no action on its first turn.';

/** One state of the tapped area's card, the real component, with a mock note over it. */
function AreaState({ title, note, ...card }: { title: string; note: string } & Partial<AreaCardProps>) {
  return (
    <div className="flex flex-col gap-2">
      <MockNote><b>{title}.</b> {note}</MockNote>
      <AreaCard area={SPHERE} covers={[]} move={move({})} onClose={() => undefined} onDelete={() => undefined} {...card} />
    </div>
  );
}

/** The card as the map puts it: under its area, above it where there is no room below; armed, shrunk, and docked across a canvas under 480 px. */
function OnTheMap({ armed = false }: { armed?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => { if (box.current) setSize({ width: box.current.clientWidth, height: box.current.clientHeight }); }, []);
  const at = armed ? { x: size.width / 2 - 20, y: size.height * 0.3 } : { x: size.width - 40, y: size.height - 60 };
  return (
    <div className="flex w-full flex-col gap-2">
      <MockNote>
        {armed
          ? <><b>On the map, Move armed.</b> The card keeps to its head, Move and its line, and on a canvas under 480 px docks across the edge farther from the area (the area is in the upper part, so the foot).</>
          : <><b>On the map, near the foot.</b> There is no room below the area, so the card goes above it, or beside it, and never lies over it; it stays inside the canvas whatever its height (and scrolls if the canvas is shorter than the card).</>}
      </MockNote>
      <div ref={box} className={cn('relative w-full overflow-hidden rounded-xl bg-canvas ring-1 ring-ink/12', armed ? 'h-[40rem]' : 'h-[34rem]')}>
        {size.width > 0 && <div aria-hidden="true" className="absolute size-10 rounded-full border-2 border-danger-ink bg-danger-ink/20" style={{ left: at.x - 20, top: at.y - 40 }} />}
        {size.width > 0 && <AreaCardFloat area={MOONBEAM} covers={covered(3)} move={armed ? move({ reach: { feet: 60, cost: 'action' }, armed: true, ready: false, words: 'Tap or drag on the map to where it goes.' }) : move({ reach: { feet: 60, cost: 'action' } })} box={{ minX: at.x - 20, maxX: at.x + 20, minY: at.y - 40, maxY: at.y }} bounds={size} onClose={() => undefined} onDelete={() => undefined} />}
      </div>
    </div>
  );
}

function AreaStates() {
  return (
    <main className="min-h-page bg-canvas p-4 text-ink">
      <div className="mx-auto grid max-w-5xl justify-items-start gap-6 md:grid-cols-2">
        <AreaState title="Flaming Sphere, three covered, Move idle" note="Dice with the damage symbol and type, the ruler on the size, Move in its soft look." covers={covered(3)} />
        <AreaState title="Flaming Sphere, Move armed, nothing picked" note="Armed: the card shrinks to its head, Move in the accent (not dimmed, the press waits for a pick) and its line." covers={covered(2)} move={move({ armed: true, ready: false, words: 'Tap or drag on the map to where it goes.' })} />
        <AreaState title="Flaming Sphere, a point picked" note="The server's preview under the armed button, ready to send. The card stays as small." move={move({ armed: true, words: 'It moves 15 ft of 30, then a creature stops it and rams it.' })} />
        <AreaState title="Flaming Sphere, its caster is surprised" note="Blocked (#456), still armed: the soft button off, the server's reason as an alert line in the danger ink, the card as small." move={move({ armed: true, refused: true, words: SURPRISED })} />
        <AreaState title="Flaming Sphere, not its caster's turn" note="Blocked: the same look as the surprised caster." move={move({ armed: true, refused: true, words: "Moving it is a bonus action on its caster's turn." })} />
        <AreaState title="Moonbeam, Move idle, no Delete" note="A player who may not erase the area: no Delete button." area={MOONBEAM} move={move({ reach: { feet: 60, cost: 'action' } })} onDelete={undefined} />
        <AreaState title="Wall of Fire, a line, seven covered" note="A line shows length and width. Many covered tokens scroll inside their list. No Move: this area does not move." area={WALL_OF_FIRE} covers={covered(7)} move={move({ reach: null })} />
        <AreaState title="Plain template, DM only" note="No dice: the look's name with its symbol; DM only with its symbol. The title from look and shape." area={PLAIN} move={move({ reach: null })} />
        <AreaState title="Long title" note="A long name wraps, never cut off." area={LONG} covers={covered(1)} move={move({ reach: null })} />
        <OnTheMap />
        <OnTheMap armed />
      </div>
    </main>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-sm text-ink-muted">{title}</h2>
      {children}
    </section>
  );
}

export default function ForcedMove() {
  useEffect(() => { useGameStore.setState({ tokens: TOKENS }); }, []);
  if (QUERY.has('area')) return <AreaStates />;
  const done = () => undefined;
  const dialog = QUERY.get('dialog');
  return (
    <>
      {QUERY.has('notice') && <><TableNoticeHost /><TableNotice data-push-card><PushCard candidate={grant({})} push={CLEAR} onDone={done} /></TableNotice></>}
      {dialog !== null && (
        <PushDialog token={GOBLIN} mapId="dev" origins={dialog === 'free' ? [ILSE, GOBLIN] : [ILSE]} push={dialog === 'refused' ? REFUSED : dialog === 'gone' ? GONE : CLEAR} grant={dialog === 'free' ? undefined : dialog === 'either' ? grant(EITHER) : grant({})} onClose={done} key={dialog} />
      )}
      <main className="min-h-page bg-canvas p-4 text-ink">
        <div className="mx-auto grid max-w-5xl gap-6 md:grid-cols-2">
          <Section title="Push card, Thunderwave">
            <PushCard candidate={grant({})} push={CLEAR} onDone={done} />
          </Section>
          <Section title="Push card, a wall in the way">
            <PushCard candidate={grant({ key: 'ev:bandit', tokenId: 'bandit' })} push={WALL} onDone={done} />
          </Section>
          <Section title="Push card, Repelling Blast">
            <PushCard candidate={grant({ key: 'eb:gob', eventId: 'eb', source: 'Repelling Blast', on: 'hit' })} push={CLEAR} onDone={done} />
          </Section>
          <Section title="Push card, Gust of Wind">
            <PushCard candidate={grant({ key: 'gw:gob', eventId: 'gw', source: 'Gust of Wind', feet: 15 })} push={CLEAR} onDone={done} />
          </Section>
          <Section title="Push card, away or toward">
            <PushCard candidate={grant(EITHER)} push={CLEAR} onDone={done} />
          </Section>
        </div>
      </main>
    </>
  );
}
