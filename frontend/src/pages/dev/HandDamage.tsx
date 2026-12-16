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
import { hitResult, type HitResult, type HpMode } from '@/components/campaign/tokenCard/handDamage';
import { defendedNpcHit } from '@/utils/rules/effects/evaluate';
import type { DamageType } from '@/utils/rules/effects/model';

const WIGHT = {
  id: 'wight', name: 'Wight', imageUrl: '', position: { x: 3, y: 4 }, size: { width: 1, height: 1 }, layer: TokenLayer.TOKEN, visible: true,
  type: TokenType.NPC, disposition: TokenDisposition.HOSTILE, conditions: [], rotation: 0, controlledBy: null, characterId: null,
  hp: { current: 45, max: 45, temp: 0 },
  statBlock: { damageResistances: 'necrotic; bludgeoning, piercing, and slashing from nonmagical attacks that aren\'t silvered' },
} as unknown as Token;
const LONGBOW = { id: 'longbow', name: 'Longbow', type: 'piercing' as const, traits: { magical: false, silvered: false, adamantine: false } };
const SILVER = { id: 'silver', name: 'Silvered Longsword', type: 'slashing' as const, traits: { magical: false, silvered: true, adamantine: false } };
const noop = () => {};

const WIGHT_BLOCK = WIGHT.statBlock as unknown as Record<string, string>;
const NO_TRAITS = { magical: false, silvered: false, adamantine: false };
/** A hit as the server tells it: the defenses of a stat block meeting typed parts. */
const hit = (block: Record<string, string>, parts: Array<[number, DamageType]>, traits = NO_TRAITS): HitResult => {
  const r = defendedNpcHit(block, [], parts.map(([amount, type]) => ({ amount, type })), traits);
  return hitResult(r.amount, r, true);
};
const MIXED = { ...WIGHT_BLOCK, damageImmunities: 'poison', damageVulnerabilities: 'cold' };
// Every state of the result: the lines the defenses make, and what a player is told (with and without the defense).
const HIT_STATES: Array<[string, string, HitResult]> = [
  ['Resistance', 'Wight', hit(WIGHT_BLOCK, [[10, 'piercing']])],
  ['Immunity', 'Ghoul', hit(MIXED, [[8, 'poison']])],
  ['Vulnerability', 'Ghoul', hit(MIXED, [[7, 'cold']])],
  ['Two types, one resisted', 'Wight', hit(WIGHT_BLOCK, [[11, 'piercing'], [3, 'radiant']])],
  ['Three types', 'Wight', hit(MIXED, [[11, 'piercing'], [3, 'radiant'], [9, 'cold']])],
  ['Three digits', 'Wight', hit(WIGHT_BLOCK, [[120, 'slashing'], [301, 'radiant']])],
  ['Magical weapon, full damage', 'Wight', hit(WIGHT_BLOCK, [[10, 'piercing']], { ...NO_TRAITS, magical: true })],
  ['One untouched type', 'Cult Fanatic', hit({}, [[15, 'piercing']])],
  ['Player, defense shown', 'Wight', hit(WIGHT_BLOCK, [[10, 'piercing']])],
  ['Player, no defense said', 'Wight', hitResult(5, undefined)],
];
const GHOUL = { ...WIGHT, id: 'ghoul', name: 'Ghoul', statBlock: MIXED } as unknown as Token;
const POISON = { id: 'p', name: 'Poisoned Dagger', type: 'poison' as const, traits: NO_TRAITS };
const FROST = { id: 'f', name: 'Frost Brand', type: 'cold' as const, traits: NO_TRAITS };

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
            <div id="hit-results" className="flex max-w-[26rem] flex-col gap-4 rounded-xl border border-ink/15 bg-surface p-4">
              {HIT_STATES.map(([label, name, result]) => (
                <div key={label} data-state={label} className="flex flex-col gap-1">
                  <span className="text-xs text-ink-muted">{label}</span>
                  <HitResultLine name={name} result={result} />
                </div>
              ))}
              <div data-state="Hit points kept back" className="flex flex-col gap-1"><span className="text-xs text-ink-muted">Hit points kept back from players: no event, no line</span></div>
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
        <section id="previews" className="flex min-w-0 flex-col gap-2">
          <h2 className="text-sm text-ink-muted">Preview: immunity, vulnerability, 3 digits</h2>
          <div className="w-full max-w-[26rem] rounded-xl border border-ink/15 bg-surface p-4">
            <HitPointsForm token={GHOUL} mapId="dev" mode="damage" onMode={noop} onClose={noop} start={{ amount: 8, weapon: POISON }} />
          </div>
          <div className="w-full max-w-[26rem] rounded-xl border border-ink/15 bg-surface p-4">
            <HitPointsForm token={GHOUL} mapId="dev" mode="damage" onMode={noop} onClose={noop} start={{ amount: 7, weapon: FROST }} />
          </div>
          <div className="w-full max-w-[26rem] rounded-xl border border-ink/15 bg-surface p-4">
            <HitPointsForm token={WIGHT} mapId="dev" mode="damage" onMode={noop} onClose={noop} start={{ amount: 120, weapon: LONGBOW }} />
          </div>
        </section>
        </div>
      </div>
    </main>
  );
}
