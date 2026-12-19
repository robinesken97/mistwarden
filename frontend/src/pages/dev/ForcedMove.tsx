// Added for Mistwarden on 2026-12-19 (P8).
// ============================================
// The P8 cards with sample data, for pictures at the five widths: a dev-only
// route (/dev/forced-move, App.tsx, never in a production build). The push
// cards (PushPrompts.tsx) after Thunderwave, after Thunderwave stopped by a
// wall, and after Repelling Blast; the Push dialog fixed to a push (?dialog,
// ?dialog=far for more feet than the push grants, ?dialog=free for the free form
// without a grant, ?dialog=refused for a push the server refuses when Push is
// pressed, here a push already made, ?dialog=gone for one it refuses already at
// the preview, as when the push was made elsewhere before the dialog opened);
// the tapped area's Move (AreaMoveControls.tsx) in its states: Flaming
// Sphere before Move, armed, a point picked, refused on another turn, and Moonbeam. The real components,
// fed by hand; the sockets are not asked. ?notice puts the first push card
// in the table's notice stack as the table shows it. Sample names are SRD 5.1
// or invented.
// ============================================

import { useEffect } from 'react';
import { TableNotice, TableNoticeHost } from '@/components/campaign/DeathSaveTurnNotice';
import { PushCard, type PushCandidate } from '@/components/campaign/PushPrompts';
import PushDialog from '@/components/campaign/map/PushDialog';
import AreaMoveControls from '@/components/campaign/map/AreaMoveControls';
import type { AreaMove } from '@/components/campaign/map/useAreaMove';
import { TokenDisposition, TokenLayer, TokenType, type Token } from '@/types';
import type { ForcedMoveAck, ForcedMoveRequest, PushResult } from '@/types/movement';
import { useGameStore } from '@/stores/gameStore';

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

const area = (over: Partial<Pick<AreaMove, 'reach' | 'armed' | 'words' | 'ready' | 'busy'>>): Pick<AreaMove, 'reach' | 'armed' | 'words' | 'ready' | 'busy' | 'go'> => ({
  reach: { feet: 30, cost: 'bonus' }, armed: false, words: null, ready: true, busy: false, go: async () => undefined, ...over,
});

/** The tapped area's card as MapCanvas draws it, with what it covers and Move. */
function AreaCard({ name, meta, move }: { name: string; meta: string; move: ReturnType<typeof area> }) {
  return (
    <div role="dialog" aria-label="Spell area" className="w-56 p-3 space-y-2 shadow-xl rounded-xl border border-moss-green/30 bg-parchment/95">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-brand-ink truncate">{name}</p>
          <p className="text-xs text-stone-gray">{meta}</p>
        </div>
        <button type="button" aria-label="Close" className="touch-target inline-flex items-center justify-center text-stone-gray hover:text-brand-ink">×</button>
      </div>
      <p className="text-xs font-medium text-stone-gray">Covers</p>
      <p className="text-xs text-stone-gray">No tokens you can see.</p>
      <AreaMoveControls move={move} />
    </div>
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
  const done = () => undefined;
  const dialog = QUERY.get('dialog');
  return (
    <>
      {QUERY.has('notice') && <><TableNoticeHost /><TableNotice data-push-card><PushCard candidate={grant({})} push={CLEAR} onDone={done} /></TableNotice></>}
      {dialog !== null && (
        <PushDialog token={GOBLIN} mapId="dev" origins={dialog === 'free' ? [ILSE, GOBLIN] : [ILSE]} push={dialog === 'refused' ? REFUSED : dialog === 'gone' ? GONE : CLEAR} grant={dialog === 'free' ? undefined : grant({})} onClose={done} key={dialog} />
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
          <Section title="Flaming Sphere, before Move">
            <AreaCard name="Flaming Sphere" meta="5 ft · Fire" move={area({})} />
          </Section>
          <Section title="Flaming Sphere, Move armed">
            <AreaCard name="Flaming Sphere" meta="5 ft · Fire" move={area({ armed: true, ready: false, words: 'Tap or drag on the map to where it goes.' })} />
          </Section>
          <Section title="Flaming Sphere, a point picked">
            <AreaCard name="Flaming Sphere" meta="5 ft · Fire" move={area({ armed: true, words: 'It moves 15 ft of 30, then a creature stops it and rams it.' })} />
          </Section>
          <Section title="Flaming Sphere, not its caster's turn">
            <AreaCard name="Flaming Sphere" meta="5 ft · Fire" move={area({ armed: true, ready: false, words: 'Moving it is a bonus action on its caster\'s turn.' })} />
          </Section>
          <Section title="Moonbeam, before Move">
            <AreaCard name="Moonbeam" meta="5 ft · Radiant" move={area({ reach: { feet: 60, cost: 'action' } })} />
          </Section>
        </div>
      </main>
    </>
  );
}
