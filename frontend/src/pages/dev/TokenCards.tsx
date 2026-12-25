// Added for Mistwarden on 2026-12-14.
// ============================================
// The token cards of the approved token mock (cards 6, 7 and 8) with sample
// data, for ui-check at the five widths: a dev-only route (/dev/tokens,
// App.tsx, never in a production build). The GM's Active effects card as it
// stands beside the rail, and the token details card as the GM and as a
// player see it. Sample names are SRD 5.1 or invented.
// ============================================

import { useState } from 'react';
import { TokenDisposition, TokenLayer, TokenType, type Token } from '@/types';
import type { EffectView } from '@/types/effects';
import type { Effect } from '@/utils/rules/effects/model';
import { useGameStore } from '@/stores/gameStore';
import { RailCard } from '@/components/campaign/map/cardParts';
import ActiveEffectsCard from '@/components/campaign/map/ActiveEffectsCard';
import TokenDetailsCard from '@/components/campaign/TokenDetailsCard';
import SensesSample from './SensesSample';
import NpcEditorSample from './NpcEditorSample';
import CreatureActionsSample from './CreatureActionsSample';

const token = (id: string, name: string, type: TokenType, disposition: TokenDisposition, conditions: string[] = [], extra: Partial<Token> = {}): Token => ({
  id, name, imageUrl: '', position: { x: 3, y: 4 }, size: { width: 1, height: 1 }, layer: TokenLayer.TOKEN, visible: true,
  type, disposition, conditions, rotation: 0, controlledBy: null, characterId: null, ...extra,
}) as unknown as Token;

const TOKENS: Token[] = [
  token('aria', 'Aria', TokenType.PLAYER, TokenDisposition.FRIENDLY),
  token('borin', 'Borin', TokenType.PLAYER, TokenDisposition.FRIENDLY),
  token('ogre', 'Ogre', TokenType.NPC, TokenDisposition.HOSTILE, ['Poisoned', 'Prone', 'Frightened', 'Blinded', 'Stunned'], { hiddenConditions: ['Blinded'], hp: { current: 28, max: 59, temp: 0 } }),
  token('goblin', 'Goblin', TokenType.NPC, TokenDisposition.HOSTILE, ['Frightened']),
  token('orc', 'Orc', TokenType.NPC, TokenDisposition.HOSTILE, ['Unconscious']),
  token('rogue', 'Rogue', TokenType.NPC, TokenDisposition.HOSTILE, ['Invisible'], { visible: false }),
  token('cael', 'Cael', TokenType.PLAYER, TokenDisposition.FRIENDLY, ['Unconscious', 'Prone', 'Poisoned']),
  token('imp', 'Imp', TokenType.NPC, TokenDisposition.NEUTRAL),
  token('guard', 'Guard', TokenType.NPC, TokenDisposition.HOSTILE, ['Blinded', 'Charmed', 'Deafened', 'Frightened', 'Grappled', 'Incapacitated', 'Paralyzed', 'Petrified', 'Poisoned', 'Prone', 'Restrained', 'Stunned']),
  token('crate', 'Crate', TokenType.OBJECT, TokenDisposition.NEUTRAL),
];

const effect = (id: string, target: string, name: string, extra: Partial<EffectView> & { fx?: Partial<Effect> } = {}): EffectView => {
  const { fx, ...view } = extra;
  return {
    id, targetTokenId: target, remainingRounds: 10, pending: false, concentration: false, canEnd: true, canAccept: false,
    effect: { name, source: { kind: 'spell', name }, modifiers: [], ...fx }, ...view,
  };
};

const EFFECTS: EffectView[] = [
  effect('e1', 'aria', 'Bless', { sourceTokenId: 'borin', concentration: true, fx: { tone: 'beneficial' } }),
  effect('e2', 'ogre', 'Slowed', { sourceTokenId: 'aria', fx: { source: { kind: 'spell', name: 'Slow' }, tone: 'harmful' } }),
  effect('e3', 'ogre', "Hunter's Mark", { sourceTokenId: 'borin', remainingRounds: null, fx: { duration: { until: 'concentration' } } }),
  effect('e4', 'ogre', 'Baned', { sourceTokenId: 'aria', hidden: true, remainingRounds: 1, fx: { source: { kind: 'spell', name: 'Bane' }, tone: 'harmful' } }),
  effect('e5', 'goblin', "Hunter's Mark", { sourceTokenId: 'borin', remainingRounds: 58 }),
  effect('e6', 'goblin', 'Dodging', { remainingRounds: 1, fx: { tone: 'beneficial' } }),
  effect('e7', 'imp', 'Hasted', { remainingRounds: 9, fx: { source: { kind: 'spell', name: 'Haste' }, tone: 'beneficial' } }),
];

/** The player's copy: no DM-only effect or condition is sent to them (utils/tokenMask.ts). */
const playerOgre = { ...TOKENS[2], conditions: TOKENS[2].conditions.filter((c) => c !== 'Blinded'), hiddenConditions: undefined } as Token;

const noop = () => {};

/** /dev/tokens?player: the player's card alone, the store holding what a player is sent. */
const asPlayer = typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('player');

/** /dev/tokens?senses (the token card), ?senses=editor or ?senses=npc (the DM's token editor): the sense page's sample (p09). */
const query = new URLSearchParams(typeof window !== 'undefined' ? window.location.search : '');
const senses = query.get('senses');
/** ?senses=npc&sketch[=state]: the token editor sketch's data and states (NpcEditorSample.tsx). */
const sketch = senses === 'npc' ? query.get('sketch') : null;

/** ?creature[=menu|height|player|dialog|done]: what the DM does to a creature (CreatureActionsSample.tsx). */
const creature = query.get('creature');

export default function TokenCardsPage() {
  if (creature !== null) return <CreatureActionsSample state={creature} query={query} />;
  if (sketch !== null) return <NpcEditorSample state={sketch} press={query.get('press')} />;
  return senses !== null ? <SensesSample variant={senses === 'editor' || senses === 'npc' || senses === 'place' ? senses : 'card'} /> : <TokenCards />;
}

function TokenCards() {
  // Seeded once, before the first render: the cards read the store.
  useState(() => {
    const effects = asPlayer ? EFFECTS.filter((e) => !e.hidden).map((e) => ({ ...e, canEnd: false })) : EFFECTS;
    useGameStore.setState({ tokens: Object.fromEntries(TOKENS.map((t) => [t.id, t])), effects });
    return null;
  });
  const [picked, setPicked] = useState<string>('Nobody');
  if (asPlayer) {
    return (
      <main className="min-h-page bg-canvas p-4 text-ink">
        <h1 className="mb-4 text-xl font-semibold">Token cards (dev): detail card, player</h1>
        <div className="relative h-[48rem] max-w-[36rem] rounded-xl bg-[#14161b]">
          <TokenDetailsCard token={playerOgre} square={{ x: 3, y: 4 }} hp={null} mayMove={false} onClose={noop} onEndEffect={noop} />
        </div>
      </main>
    );
  }
  return (
    <main className="min-h-page bg-canvas p-4 text-ink">
      <h1 className="mb-4 text-xl font-semibold">Token cards (dev)</h1>
      <div className="grid gap-6 min-[820px]:grid-cols-2">
        <section className="flex flex-col gap-2">
          <h2 className="text-sm text-ink-muted">Active effects (GM rail card)</h2>
          <RailCard title="Active effects" onClose={noop}>
            <ActiveEffectsCard tokens={TOKENS} onPick={(t) => setPicked(t.name)} />
          </RailCard>
          <p className="text-sm text-ink-muted">Picked: {picked}</p>
        </section>
        <section className="flex flex-col gap-2">
          <h2 className="text-sm text-ink-muted">Detail card, GM</h2>
          <div className="relative h-[56rem] rounded-xl bg-[#14161b]">
            <TokenDetailsCard token={TOKENS[2]} square={{ x: 3, y: 4 }} hp={{ current: 28, max: 59, temp: 0 }} mayMove gmView
              onClose={noop} onEndEffect={noop} onAcceptEffect={noop} onHideEffect={noop} onStatBlock={noop} statBlockIconOnly={window.innerWidth < 820} />
          </div>
        </section>
      </div>
    </main>
  );
}
