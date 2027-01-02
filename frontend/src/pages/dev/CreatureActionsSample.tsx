// Added for Mistwarden on 2026-12-25.
// ============================================
// What the DM does to a creature, with sample data: /dev/tokens?creature
// (TokenCards.tsx, never in a production build). The states:
//   ?creature            the DM's card of a charmed, frightened dragon that flies and burrows, with its afflictions
//   ?creature=player     the card of a player's flying character, with Fly
//   ?creature=companion  the player's card of a companion that acts on command; ?creature=ward the DM's card of a character with a ward
//   ?creature=menu       the DM's token menu on one of two selected creatures (&open: Weakness opened, &open=<id>: that submenu), beside it as a phone's sheet
//   ?creature=height     a player's token menu with Height
//   ?creature=dialog     the Affliction window (&affliction=<id>: drow-poison, madness-short ...)
//   ?creature=done       the window after the server's answer
// No server is asked: a press answers "Not connected to server.", the refused state of the card and the window.
// ============================================

import { useState } from 'react';
import { CampaignRole, TokenDisposition, TokenLayer, TokenType, type Token } from '@/types';
import type { AfflictedTarget } from '@/types/creatureActions';
import type { EffectView } from '@/types/effects';
import type { Effect } from '@/utils/rules/effects/model';
import { useGameStore } from '@/stores/gameStore';
import AfflictionDialog from '@/components/campaign/AfflictionDialog';
import MapMenuRows, { MAP_MENU_BOX } from '@/components/campaign/MapMenuRows';
import { cn } from '@/utils/cn';
import SheetMenuRows from '@/components/campaign/compact/SheetMenuRows';
import TokenDetailsCard from '@/components/campaign/TokenDetailsCard';
import { tokenMenuItems, type TokenMenuActions, type TokenMenuContext } from '@/components/campaign/map/tokenMenuItems';

const token = (id: string, name: string, extra: Partial<Token> = {}): Token => ({
  id, name, imageUrl: '', position: { x: 3, y: 4 }, size: { width: 1, height: 1 }, layer: TokenLayer.TOKEN, visible: true,
  type: TokenType.NPC, disposition: TokenDisposition.HOSTILE, conditions: [], rotation: 0, controlledBy: null, characterId: null, ...extra,
}) as unknown as Token;

const DRAGON = token('dragon', 'Black Dragon', {
  conditions: ['Charmed', 'Frightened', 'Poisoned'], hiddenConditions: ['Frightened'], statBlock: { speed: '40 ft., burrow 30 ft., fly 80 ft., swim 40 ft.' } as Token['statBlock'],
});
const ILSE = token('ilse', 'Ilse', { type: TokenType.PLAYER, disposition: TokenDisposition.FRIENDLY, controlledBy: 'me', elevation: 30 });
const SPAWN = token('spawn', 'Vampire Spawn');
const BRUTE = token('brute', 'Ash Brute', { disposition: TokenDisposition.FRIENDLY, controlledBy: 'me', onCommand: true, statActions: [
  { kind: 'action', name: 'Slam', description: 'Melee Weapon Attack: +6 to hit, reach 5 ft., one target. Hit: 8 (1d8 + 4) bludgeoning damage.' },
  { kind: 'reaction', name: 'Interpose', description: 'The brute gives an attacker within 5 feet disadvantage on one attack roll.' }] });
const OTTILIE = token('ottilie', 'Ottilie', { type: TokenType.PLAYER, disposition: TokenDisposition.FRIENDLY, controlledBy: 'other' });
const TOKENS = [DRAGON, ILSE, SPAWN, BRUTE, OTTILIE];

const effect = (id: string, target: string, fx: Pick<Effect, 'name' | 'source'> & Partial<Effect>, extra: Partial<EffectView> = {}): EffectView => ({
  id, targetTokenId: target, remainingRounds: null, pending: false, concentration: false, canEnd: true, canAccept: false, effect: { modifiers: [], tone: 'harmful', ...fx } as Effect, ...extra,
});
const affliction = (id: string, name: string): Pick<Effect, 'name' | 'source'> => ({ name, source: { kind: 'condition', name, id } });
const EFFECTS: EffectView[] = [
  effect('word', 'dragon', { name: 'Charmed', source: { kind: 'condition', name: 'Set by the DM' } }, { hidden: true, sourceTokenId: 'ilse' }),
  effect('fever', 'dragon', affliction('aff:cackle-fever;dc=9;f=1', 'Cackle Fever'), { hidden: true }),
  effect('plague', 'dragon', affliction('aff:sewer-plague;x=1;i', 'Sewer Plague'), { hidden: true }),
  effect('rot', 'dragon', affliction('aff:sight-rot;p=2;d=1', 'Sight Rot'), { hidden: true }),
  effect('mucus', 'dragon', affliction('aff:crawler-mucus;s=0', 'Crawler Mucus'), { remainingRounds: 8 }),
  effect('ward', 'ottilie', { name: 'Guardian Light', source: { kind: 'feature', name: 'Guardian Light' }, modifiers: [{ kind: 'absorb', points: 14, stays: true }], duration: { until: 'long' }, absorbed: 5, tone: 'beneficial' }),
  effect('fly', 'ilse', { name: 'Fly', source: { kind: 'spell', name: 'Fly' }, modifiers: [{ kind: 'set', target: 'speed.fly', value: 60 }], tone: 'beneficial' }, { remainingRounds: 90, canEnd: false }),
];
const COMBAT = {
  active: true, round: 2, currentTokenId: 'dragon',
  combatants: ['dragon', 'ilse', 'spawn'].map((tokenId, n) => ({ tokenId, mapId: 'dev', initiative: 18 - n, economy: { action: false, bonus: false, reaction: false, movementFt: 20, budgetFt: 80, moving: 'fly' } })),
};

const DONE: AfflictedTarget[] = [
  { target: { tokenId: 'dragon' }, id: 'row', text: ['Exhaustion level 1 from the disease (set it by hand).', 'After each long rest: DC 11 Constitution save.'] },
  { target: { tokenId: 'ilse' }, immune: 'Purity of Body', text: ['Immune to disease (Purity of Body)'] },
  { target: { tokenId: 'spawn' }, text: ['Already has Sewer Plague.'] },
];

const noop = () => undefined;
const ACTIONS = new Proxy({}, { get: () => noop }) as TokenMenuActions;
const table = (extra: Partial<TokenMenuContext>): TokenMenuContext => ({
  role: CampaignRole.GM, mayViewSheet: false, mayRoll: false, mayGrantTemporaryHp: true, mayRotate: true, mayTeleport: true, mapId: 'dev', maps: [{ id: 'dev', name: 'Crypt' }, { id: 'yard', name: 'Graveyard' }], busy: { crossing: false, moving: false }, actions: ACTIONS, ...extra,
});
const DM_MENU = table({ mayPush: true, creature: { groupIds: ['spawn', 'dragon'], inLair: false, mayRunOutOfBreath: true, weaknesses: ['sunlight', 'runningWater', 'stake'], mayAfflict: true } });
const PLAYER_MENU = table({ role: CampaignRole.PLAYER, mayViewSheet: true, mayRoll: true, mayRaise: true });

export default function CreatureActionsSample({ state, query }: { state: string; query: URLSearchParams }) {
  // Seeded once, before the first render: the card and the window read the store.
  useState(() => {
    useGameStore.setState({ tokens: Object.fromEntries(TOKENS.map((t) => [t.id, t])), effects: EFFECTS, combat: COMBAT } as never);
    return null;
  });
  const [submenu, setSubmenu] = useState<string | null>(query.has('open') ? query.get('open') || 'weakness' : null);
  if (state === 'dialog' || state === 'done') {
    return (
      <main className="min-h-page bg-canvas p-4 text-ink">
        <AfflictionDialog initialTargetIds={state === 'done' ? [DRAGON, ILSE, SPAWN].map((t) => t.id) : ['dragon', 'spawn']} onClose={noop}
          initialAffliction={query.get('affliction') ?? (state === 'done' ? 'sewer-plague' : undefined)} initialDone={state === 'done' ? DONE : undefined} />
      </main>
    );
  }
  if (state === 'menu' || state === 'height') {
    const items = state === 'menu' ? tokenMenuItems(SPAWN, DM_MENU) : tokenMenuItems(ILSE, PLAYER_MENU);
    return (
      <main className="flex min-h-page flex-wrap items-start gap-6 bg-canvas p-4 text-ink">
        <div className={cn(MAP_MENU_BOX, 'w-64')}>
          <MapMenuRows items={items} onClose={noop} openSubmenu={submenu} onToggleSubmenu={(id) => setSubmenu((open) => (open === id ? null : id))} />
        </div>
        <div className="w-88 max-w-full rounded-xl bg-surface"><SheetMenuRows items={items} onClose={noop} /></div>
      </main>
    );
  }
  const player = state === 'player' || state === 'companion';
  const shown = state === 'companion' ? BRUTE : state === 'ward' ? OTTILIE : player ? ILSE : DRAGON;
  return (
    <main className="min-h-page bg-canvas p-4 text-ink">
      <h1 className="mb-4 text-xl font-semibold">Token card (dev): {player ? "a player's character that flies" : 'the DM and a creature'}</h1>
      <div className="relative h-[110rem] max-w-[36rem] rounded-xl bg-surface-dark">
        <TokenDetailsCard token={shown} hp={null} mayMove gmView={!player} onRoll={noop} onClose={noop} onEndEffect={noop} onHideEffect={player ? undefined : noop} />
      </div>
    </main>
  );
}
