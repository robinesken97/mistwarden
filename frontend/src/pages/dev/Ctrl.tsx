// Added for Mistwarden on 2026-12-14.
// ============================================
// The ctrl page of the approved mock (cards 1, 10, 11 and 12) with sample
// data, for ui-check at the five widths: a dev-only route (/dev/ctrl,
// App.tsx, never in a production build). Ilse's card with Stat block and
// Apply effect; the Bandit Captain's card as the DM sees it once Dominate
// Person holds it; Odo's card of it with Controlling and Give back; the
// initiative with Odo's badge. /dev/ctrl?dialog opens Apply effect filled
// in for Dominate Person on the captain (card 2); ?dialog=blindness,
// ?dialog=energy and ?dialog=curse fill it in for a spell with options
// (Blindness/Deafness, Protection from Energy, Bestow Curse). Sample names are SRD 5.1 or invented.
// ============================================

import { useState, type ReactNode } from 'react';
import { CampaignRole, TokenDisposition, TokenLayer, TokenType, type Campaign, type Token } from '@/types';
import type { EffectView } from '@/types/effects';
import type { SpellSummary } from '@/types/spells';
import { useGameStore } from '@/stores/gameStore';
import { CampaignContext } from '@/contexts/CampaignContext';
import { WebSocketContext } from '@/contexts/WebSocketContext';
import TokenDetailsCard from '@/components/campaign/TokenDetailsCard';
import ApplyEffectDialog from '@/components/campaign/ApplyEffectDialog';
import InitiativeTracker from '@/components/campaign/InitiativeTracker';

const token = (id: string, name: string, type: TokenType, disposition: TokenDisposition, extra: Partial<Token> = {}): Token => ({
  id, name, imageUrl: '', position: { x: 3, y: 4 }, size: { width: 1, height: 1 }, layer: TokenLayer.TOKEN, visible: true,
  type, disposition, conditions: [], rotation: 0, controlledBy: null, characterId: null, ...extra,
}) as unknown as Token;

const TOKENS: Token[] = [
  token('ilse', 'Ilse', TokenType.PLAYER, TokenDisposition.FRIENDLY, { controlledBy: 'u-ilse' }),
  token('captain', 'Bandit Captain', TokenType.NPC, TokenDisposition.HOSTILE, { conditions: ['Charmed'], controlledBy: 'u-odo' }),
  token('odo', 'Odo', TokenType.PLAYER, TokenDisposition.FRIENDLY, { controlledBy: 'u-odo' }),
];

const member = (userId: string, displayName: string, role: CampaignRole) => ({ id: `m-${userId}`, userId, campaignId: 'c', role, characterIds: [], joinedAt: '', user: { id: userId, displayName } });
const CAMPAIGN = { id: 'c', name: 'Sample', memberships: [member('u-dm', 'Dungeon Master', CampaignRole.GM), member('u-ilse', 'Ilse', CampaignRole.PLAYER), member('u-odo', 'Odo', CampaignRole.PLAYER)] } as unknown as Campaign;

const EFFECTS: EffectView[] = [
  {
    id: 'dom', targetTokenId: 'captain', remainingRounds: 9, pending: false, concentration: true, canEnd: true, canAccept: false, sourceTokenId: 'ilse',
    effect: { name: 'Dominate Person', source: { kind: 'spell', name: 'Dominate Person' }, modifiers: [{ kind: 'condition', condition: 'charmed' }], tone: 'harmful' },
    control: { controlledBy: 'u-odo', remainingRounds: 3, endsOnDamage: true, returnsTo: null }, canGiveBack: true,
  },
  {
    id: 'charm', targetTokenId: 'captain', remainingRounds: 580, pending: false, concentration: false, canEnd: true, canAccept: false,
    effect: { name: 'Charm Person', source: { kind: 'spell', name: 'Charm Person' }, modifiers: [], tone: 'harmful' },
  },
];

const DOMINATE_PERSON = {
  id: 'dp', name: 'Dominate Person', level: 5, school: 'Enchantment', source: 'srd', gameSystem: null, campaignId: null, castingTime: '1 action', range: '60 feet',
  components: 'V, S', duration: 'Concentration, up to 1 minute', concentration: true, ritual: false, area: null, element: 'none', saveAbility: 'wisdom', updatedAt: '2026-12-14T00:00:00.000Z',
} as unknown as SpellSummary;

const spellSample = (id: string, name: string, level: number, school: string, duration: string, concentration: boolean, saveAbility: string | null) => ({
  id, name, level, school, source: 'srd', gameSystem: null, campaignId: null, castingTime: '1 action', range: '30 feet',
  components: 'V', duration, concentration, ritual: false, area: null, element: 'none', saveAbility, updatedAt: '2026-12-19T00:00:00.000Z',
}) as unknown as SpellSummary;
const DIALOG_SPELLS: Record<string, SpellSummary> = {
  '': DOMINATE_PERSON,
  blindness: spellSample('bd', 'Blindness/Deafness', 2, 'Necromancy', '1 minute', false, 'constitution'),
  curse: spellSample('bc', 'Bestow Curse', 3, 'Necromancy', 'Concentration, up to 1 minute', true, 'wisdom'),
  energy: spellSample('pe', 'Protection from Energy', 3, 'Abjuration', 'Concentration, up to 1 hour', true, null),
};

const COMBAT = {
  active: true, round: 3, currentTokenId: null,
  combatants: [
    { tokenId: 'ilse', mapId: 'map', name: 'Ilse', imageUrl: '', initiative: 18, hp: { current: 27, max: 27, temp: 0 }, type: 'player', disposition: 'friendly', characterId: null },
    { tokenId: 'captain', mapId: 'map', name: 'Bandit Captain', imageUrl: '', initiative: 13, hp: { current: 65, max: 65, temp: 0 }, type: 'npc', disposition: 'hostile', characterId: null },
    { tokenId: 'odo', mapId: 'map', name: 'Odo', imageUrl: '', initiative: 12, hp: { current: 31, max: 38, temp: 0 }, type: 'player', disposition: 'friendly', characterId: null },
  ],
} as const;

const dialogParam = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('dialog') : null;
const asDialog = dialogParam !== null;
const noop = () => {};

/** The table around the cards: the campaign (its players) as the GM sees it, and a socket that is never connected. */
function Table({ gm, children }: { gm: boolean; children: ReactNode }) {
  const map = { id: 'map', tokens: TOKENS };
  const campaign = { campaign: CAMPAIGN, currentMap: map, viewedMap: map, userRole: gm ? 'GM' : 'PLAYER', isPreparing: false } as never;
  return (
    <CampaignContext.Provider value={campaign}>
      <WebSocketContext.Provider value={{ socket: null, connected: false } as never}>{children}</WebSocketContext.Provider>
    </CampaignContext.Provider>
  );
}

export default function Ctrl() {
  // Seeded once, before the first render: the cards and the initiative read the store.
  useState(() => {
    // Before the cast (the dialog), the captain is still the DM's and under no effect.
    const tokens = asDialog ? TOKENS.map((t) => (t.id === 'captain' ? { ...t, controlledBy: null, conditions: [] } : t)) : TOKENS;
    useGameStore.setState({ tokens: Object.fromEntries(tokens.map((t) => [t.id, t])), effects: asDialog ? [] : EFFECTS, combat: { ...COMBAT, combatants: [...COMBAT.combatants] } as never });
    return null;
  });
  if (asDialog) {
    return (
      <Table gm>
        <main className="min-h-page bg-canvas p-4 text-ink">
          <ApplyEffectDialog source={TOKENS[0]} onClose={noop} initialSpell={DIALOG_SPELLS[dialogParam ?? ''] ?? DOMINATE_PERSON} initialTargetIds={['captain']} />
        </main>
      </Table>
    );
  }
  return (
    <main className="min-h-page bg-canvas p-4 text-ink">
      <h1 className="mb-4 text-xl font-semibold">Control (dev)</h1>
      <div className="grid gap-6 min-[820px]:grid-cols-2">
        <section className="flex min-w-0 flex-col gap-2">
          <h2 className="text-sm text-ink-muted">Ilse, GM card</h2>
          <Table gm>
            <div className="relative h-[12rem] rounded-xl bg-[#14161b]">
              <TokenDetailsCard token={TOKENS[0]} square={{ x: 3, y: 4 }} hp={{ current: 27, max: 27, temp: 0 }} mayMove gmView onClose={noop} onStatBlock={noop} statBlockLabel="Sheet" />
            </div>
          </Table>
          <h2 className="text-sm text-ink-muted">Bandit Captain, GM card</h2>
          <Table gm>
            <div className="relative h-[36rem] rounded-xl bg-[#14161b]">
              <TokenDetailsCard token={TOKENS[1]} square={{ x: 3, y: 4 }} hp={{ current: 65, max: 65, temp: 0 }} mayMove gmView
                onClose={noop} onEndEffect={noop} onAcceptEffect={noop} onStatBlock={noop} />
            </div>
          </Table>
        </section>
        <section className="flex min-w-0 flex-col gap-2">
          <h2 className="text-sm text-ink-muted">Bandit Captain, Odo&apos;s card</h2>
          <Table gm={false}>
            <div className="relative h-[36rem] rounded-xl bg-[#14161b]">
              <TokenDetailsCard token={TOKENS[1]} square={{ x: 3, y: 4 }} hp={null} mayMove onClose={noop} onEndEffect={noop} />
            </div>
          </Table>
          <h2 className="text-sm text-ink-muted">Initiative, GM</h2>
          <Table gm>
            <div className="rounded-xl bg-surface p-4">
              <InitiativeTracker />
            </div>
          </Table>
        </section>
      </div>
    </main>
  );
}
