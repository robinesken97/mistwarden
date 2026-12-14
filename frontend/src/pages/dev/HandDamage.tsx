// Added for Mistwarden on 2026-12-14 (p05b ride).
// ============================================
// Damage typed by hand (approved ride mock, cards 8 to 12) with sample data,
// for ui-check at the five widths: a dev-only route (/dev/hand-damage,
// App.tsx, never in a production build). The Wight's token card as the GM
// sees it (Damage, Heal, Temp HP), the form open as the mock draws it (10
// piercing with a Longbow against non-magical, non-silvered resistance),
// and the result lines at the target, as the GM and as a player are told.
// The real components, fed by hand; the sockets are not asked. Sample names
// are SRD 5.1 or invented.
// ============================================

import { useState } from 'react';
import { TokenDisposition, TokenLayer, TokenType, type Token } from '@/types';
import { useGameStore } from '@/stores/gameStore';
import TokenDetailsCard from '@/components/campaign/TokenDetailsCard';
import HitPointsForm, { HitPointsControl, HitResultLine } from '@/components/campaign/tokenCard/HitPointsForm';
import type { HpMode } from '@/components/campaign/tokenCard/handDamage';

const WIGHT = {
  id: 'wight', name: 'Wight', imageUrl: '', position: { x: 3, y: 4 }, size: { width: 1, height: 1 }, layer: TokenLayer.TOKEN, visible: true,
  type: TokenType.NPC, disposition: TokenDisposition.HOSTILE, conditions: [], rotation: 0, controlledBy: null, characterId: null,
  hp: { current: 45, max: 45, temp: 0 },
  statBlock: { damageResistances: 'necrotic; bludgeoning, piercing, and slashing from nonmagical attacks that aren\'t silvered' },
} as unknown as Token;
const LONGBOW = { id: 'longbow', name: 'Longbow', type: 'piercing' as const, traits: { magical: false, silvered: false, adamantine: false } };
const SILVER = { id: 'silver', name: 'Silvered Longsword', type: 'slashing' as const, traits: { magical: false, silvered: true, adamantine: false } };
const noop = () => {};

export default function HandDamage() {
  // Seeded once, before the first render: the Wight on the map, in the fight.
  useState(() => {
    useGameStore.setState({
      tokens: { wight: WIGHT }, tokensMapId: 'dev', effects: [],
      combat: { active: true, round: 1, currentTokenId: 'wight', combatants: [{ tokenId: 'wight', mapId: 'dev', initiative: 12 }] },
    } as never);
    return null;
  });
  const [mode, setMode] = useState<HpMode>('damage');
  return (
    <main className="min-h-page bg-canvas p-4 text-ink">
      <h1 className="mb-4 text-xl font-semibold">Damage by hand (dev)</h1>
      <div className="grid max-w-[76rem] gap-6 min-[1100px]:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-6">
          <section className="flex flex-col gap-2">
            <h2 className="text-sm text-ink-muted">Token card, closed</h2>
            <div className="relative h-[20rem] rounded-xl bg-[#14161b]">
              <TokenDetailsCard token={WIGHT} square={WIGHT.position} hp={WIGHT.hp!} mayMove gmView onClose={noop} />
            </div>
          </section>
          <section className="flex flex-col gap-2">
            <h2 className="text-sm text-ink-muted">Result lines at the target</h2>
            <div className="flex flex-col gap-4 rounded-xl border border-ink/15 bg-surface p-4">
              <HitResultLine name="Cult Fanatic" pieces={[' takes ', { what: '15' }, ', no resistance']} />
              <HitResultLine name="Wight" pieces={[' resists ', { type: 'piercing' }, ' from non-magical, non-silvered weapons: ', { what: '11' }, ' becomes ', { what: '5' }, '. ', { type: 'radiant', capital: true }, ' ', { what: '3' }, ' in full. Takes ', { what: '8' }]} />
              <HitResultLine name="Wight" pieces={[' takes ', { what: '5' }]} />
            </div>
          </section>
          <section className="flex flex-col gap-2">
            <h2 className="text-sm text-ink-muted">Token card, docked (compact layout)</h2>
            <div className="max-w-[22rem]">
              <TokenDetailsCard token={WIGHT} square={WIGHT.position} hp={WIGHT.hp!} mayMove gmView docked onClose={noop} />
            </div>
          </section>
          <section className="flex flex-col gap-2">
            <h2 className="text-sm text-ink-muted">Initiative list width, Heal</h2>
            <div className="w-full max-w-[20rem] rounded-xl border border-ink/15 bg-surface p-2">
              <HitPointsControl token={WIGHT} startMode="heal" />
            </div>
          </section>
          <section className="flex flex-col gap-2">
            <h2 className="text-sm text-ink-muted">Temp HP</h2>
            <div className="w-full max-w-[26rem] rounded-xl border border-ink/15 bg-surface p-4">
              <HitPointsForm token={WIGHT} mapId="dev" mode="temp" onMode={noop} onClose={noop} start={{ amount: 8 }} />
            </div>
          </section>
        </div>
        <div className="flex min-w-0 flex-col gap-6">
        <section className="flex min-w-0 flex-col gap-2">
          <h2 className="text-sm text-ink-muted">Token card, Damage open</h2>
          <div className="w-full max-w-[26rem] rounded-xl border border-ink/15 bg-surface p-4">
            <HitPointsForm token={WIGHT} mapId="dev" mode={mode} onMode={setMode} onClose={noop} start={{ amount: 10, weapon: LONGBOW }} />
          </div>
        </section>
        <section className="flex min-w-0 flex-col gap-2">
          <h2 className="text-sm text-ink-muted">No weapon</h2>
          <div className="w-full max-w-[26rem] rounded-xl border border-ink/15 bg-surface p-4">
            <HitPointsForm token={WIGHT} mapId="dev" mode="damage" onMode={noop} onClose={noop} start={{ amount: 12 }} />
          </div>
        </section>
        <section className="flex min-w-0 flex-col gap-2">
          <h2 className="text-sm text-ink-muted">Silvered weapon, Magical by hand</h2>
          <div className="w-full max-w-[26rem] rounded-xl border border-ink/15 bg-surface p-4">
            <HitPointsForm token={WIGHT} mapId="dev" mode="damage" onMode={noop} onClose={noop} start={{ amount: 9, weapon: SILVER, byHand: { magical: true } }} />
          </div>
        </section>
        </div>
      </div>
    </main>
  );
}
