// Added for Mistwarden on 2026-12-14 (p10 trig-item).
// ============================================
// The trig-item page of the approved mock with sample data, for ui-check at
// the five widths: a dev-only route (/dev/trig-item, App.tsx, never in a
// production build). The DM map with the hidden trigger and its tip; the
// Spell area card with Place: Trigger, filled from Glyph of Warding; the
// DM's trigger card as it comes, and resolved (the log line); the sheet's
// inventory with the Wand of Magic Missiles opened on Spend charges. Sample
// names are SRD 5.1 or invented.
// ============================================

import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Zap } from 'lucide-react';
import { queryKeys } from '@/hooks/queries';
import type { SpellSummary } from '@/types/spells';
import type { AreaDamageEvent, MapArea, TriggerFiredEvent } from '@/types/areas';
import type { FifthEditionInventoryItem } from '@/types/game-systems';
import { CampaignContext } from '@/contexts/CampaignContext';
import { RailCard } from '@/components/campaign/map/cardParts';
import SpellAreaCard, { useAreaChoices } from '@/components/campaign/map/SpellAreaCard';
import type { MapAreas } from '@/components/campaign/map/useMapAreas';
import { TriggerCard } from '@/components/campaign/map/TriggerPrompts';
import { drawAreas } from '@/components/campaign/map/layers/drawAreas';
import { createAreaFxCache } from '@/components/campaign/map/layers/drawAreaFx';
import type { AreaFrame } from '@/components/campaign/map/aoeGeometry';
import type { AoEConfig } from '@/components/campaign/map/layers/drawOverlays';
import { InventoryList } from '@/components/character-sheets/fifth-edition/components/InventoryList';
import type { SheetLive } from '@/components/character-sheets/fifth-edition/sheetLive';
import { sheetAccentVariables } from '@/components/character-sheets/fifth-edition/sheetStyle';
import { spellAoE } from '@/utils/spells';
import DiceResult from '@/components/campaign/DiceResult';
import type { DiceRolledEvent } from '@/types';
import { themeRgb } from '@/components/campaign/map/themeRgb';

const CELL = 50;
const CAMPAIGN = 'dev';
const noop = () => {};

const GLYPH: MapArea = {
  id: 'glyph', authorId: null, audience: 'ALL', shape: 'cube', anchorX: 4.5 * CELL, anchorY: 4.5 * CELL, angle: 0, sizeFt: 5, widthFt: null,
  exact: false, element: 'none', animated: false, label: 'Glyph of Warding', spellId: 'gow',
  followTokenId: null, remainingRounds: null, effect: 'none', damage: '5d8', damageType: 'fire', saveAbility: 'dex', saveDc: 14, blocksSight: false, blocksMovement: false, difficultTerrain: false,
  movementCost: null, damageWhen: 'enter', concentrationOf: null,
  kind: 'trigger', triggerFiresOn: 'any', triggerCreatureType: null, onceOnly: true, hiddenFromPlayers: true, triggerOn: 'enter', triggerDoorId: null, burstFt: null, storedSpellId: null, storedSpellName: null, storedSpellLevel: null, glyphSlotLevel: null,
  createdAt: '2026-12-14T00:00:00.000Z',
};
const STUB_AREAS: MapAreas = { areas: [GLYPH], place: noop, erase: noop, clear: noop, mayErase: () => true };
const FRAME: AreaFrame = { width: 9, height: 7, gridSize: CELL, gridType: 'square', gridOffsetX: 0, gridOffsetY: 0, feetPerSquare: 5, coneRule: 'width-equals-distance' };

const SPELLS = [{
  id: 'gow', name: 'Glyph of Warding', school: 'Abjuration', level: 3, source: 'srd', gameSystem: null, campaignId: null, castingTime: null, range: null, components: null,
  duration: 'Until dispelled or triggered', concentration: false, ritual: false, area: null, element: 'none', damage: '5d8 fire', saveAbility: 'dexterity', updatedAt: '2026-12-14T00:00:00.000Z',
}] as unknown as SpellSummary[];
const GLYPH_SPELL = spellAoE({ ...SPELLS[0], area: { shape: 'cube', sizeFt: 5 } })!;

const FIRED: TriggerFiredEvent = {
  id: 'c1', areaId: 'glyph', mapId: 'm1', tokenId: 'brann', characterId: 'char-brann', tokenName: 'Brann', name: 'Glyph of Warding', spellId: 'gow',
  dice: '5d8', damageType: 'fire', save: { ability: 'dex', dc: 14 }, hidden: true, onceOnly: true, mode: 'auto', triggerOn: 'enter',
};
/** A creature dragged across a zone with dice (a drag names no path): one card per zone, creature and turn, dropped with the turn. */
const CROSSED: TriggerFiredEvent = {
  id: 'c2', areaId: 'moonbeam', mapId: 'm1', tokenId: 'goblin', tokenName: 'Goblin', name: 'Moonbeam', spellId: null,
  dice: '2d10', damageType: 'radiant', save: { ability: 'con', dc: 15 }, hidden: false, onceOnly: false, mode: 'suggest', triggerOn: 'enter', crossingTurn: 'turn-1',
};
const CROSSED_DEALT: AreaDamageEvent = {
  areaId: 'moonbeam', mapId: 'm1', tokenId: 'goblin', name: 'Moonbeam', when: 'trigger', mode: 'suggest',
  dice: '2d10', damageType: 'radiant', rolled: 12, save: { ability: 'con', dc: 15, total: 9, passed: false }, amount: 12, applied: false,
};
const DEALT: AreaDamageEvent = {
  areaId: 'glyph', mapId: 'm1', tokenId: 'brann', characterId: 'char-brann', name: 'Glyph of Warding', when: 'trigger', mode: 'auto',
  dice: '5d8', damageType: 'fire', rolled: 26, save: { ability: 'dex', dc: 14, total: 9, passed: false }, amount: 26, applied: true,
};

const INVENTORY: FifthEditionInventoryItem[] = [
  { name: 'Wand of Magic Missiles', quantity: 1, rarity: 'uncommon', charges: { max: 7, used: 2, recharge: 'dawn', rechargeRoll: '1d6+1' }, useRoll: '3d4+3', useRollPerCharge: '1d4+1', useRollType: 'force' },
  { name: 'Potion of Healing', quantity: 2, useRoll: '2d4+2', consumable: true },
  { name: 'Bag of Holding', quantity: 1, rarity: 'uncommon', notes: 'Holds 500 lb' },
];
const LIVE = { pickEquipment: noop, setItemQuantity: noop, drinkItem: noop, useItem: noop, setCharges: noop, changeCoins: noop, ammoCharges: 'auto' } as unknown as SheetLive;
const CONTEXT = {
  campaign: { id: CAMPAIGN, name: 'Practice', gameSystem: 'FIFTH_EDITION', trackEncumbrance: false, rules: {}, automation: {} },
  trackEncumbrance: false, userRole: 'GM', refreshCampaign: async () => {},
} as never;

/** A roll as the dice log gets it: the purposes the server's trigger roll and the sheet's charged Use send (unchanged by p10). */
const roll = (characterName: string, purpose: string, expression: string, sides: number, results: number[], flat: number, kind: string | null = null): DiceRolledEvent => ({
  userId: 'u1', userName: 'Robin', characterName, expression, purpose, kind, timestamp: new Date().toISOString(), result: results.reduce((a, b) => a + b, flat),
  breakdown: {
    expression, total: results.reduce((a, b) => a + b, flat), formula: '',
    rolls: [{ type: 'dice' as const, notation: `${results.length}d${sides}`, sides, count: results.length, results }, ...(flat ? [{ type: 'modifier' as const, value: flat }] : [])],
  },
}) as DiceRolledEvent;

/** The DM map: grid, Brann and a Cult Fanatic as plain discs, the trigger as the map draws it. */
function SampleMap() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const cache = createAreaFxCache();
    const draw = () => {
      const dpr = window.devicePixelRatio || 1;
      const { width } = canvas.getBoundingClientRect();
      const zoom = width / (9 * CELL);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(width * (7 / 9) * dpr);
      ctx.setTransform(dpr * zoom, 0, 0, dpr * zoom, 0, 0);
      ctx.fillStyle = 'rgb(38, 42, 34)';
      ctx.fillRect(0, 0, 9 * CELL, 7 * CELL);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.07)';
      ctx.lineWidth = 1 / zoom;
      for (let i = 0; i <= 9; i++) { ctx.beginPath(); ctx.moveTo(i * CELL, 0); ctx.lineTo(i * CELL, 7 * CELL); ctx.stroke(); }
      for (let i = 0; i <= 7; i++) { ctx.beginPath(); ctx.moveTo(0, i * CELL); ctx.lineTo(9 * CELL, i * CELL); ctx.stroke(); }
      for (const [x, y, ring] of [[2.5, 4.5, 'rgb(59, 130, 246)'], [7.5, 1.5, 'rgb(239, 68, 68)']] as const) {
        ctx.beginPath();
        ctx.arc(x * CELL, y * CELL, CELL * 0.4, 0, Math.PI * 2);
        ctx.fillStyle = themeRgb('bg-surface', '19 19 18');
        ctx.fill();
        ctx.lineWidth = 3 / zoom;
        ctx.strokeStyle = ring;
        ctx.stroke();
      }
      drawAreas(ctx, { areas: [GLYPH], frame: FRAME, showGmOnly: true, now: null, selectedId: null, highlighted: [], visible: null, cache },
        { zoom, panOffset: { x: 0, y: 0 }, gridSize: CELL, mapWidth: 9, mapHeight: 7 });
    };
    draw();
    window.addEventListener('resize', draw);
    return () => window.removeEventListener('resize', draw);
  }, []);
  return <canvas ref={ref} aria-label="DM map with a hidden trigger" className="block aspect-[9/7] w-full rounded-[10px]" />;
}

/** Opens the wand's row once it is on the page, as a tap would. */
function useOpenWand() {
  useEffect(() => {
    const timer = window.setInterval(() => {
      const hit = document.querySelector<HTMLElement>('[aria-label="Details of Wand of Magic Missiles"]');
      if (!hit) return;
      hit.click();
      window.clearInterval(timer);
      window.setTimeout(() => document.querySelector<HTMLElement>('[data-charge-spend] [role="radio"]:nth-child(2)')?.click(), 50);
    }, 100);
    return () => window.clearInterval(timer);
  }, []);
}

export default function TrigItem() {
  const queryClient = useQueryClient();
  useState(() => {
    queryClient.setQueryData(queryKeys.campaignSpells(CAMPAIGN), SPELLS);
    return null;
  });
  const choices = useAreaChoices();
  const [config, setConfig] = useState<AoEConfig>({ shape: 'cube', sizeFt: 5 });
  const [snap, setSnap] = useState(true);
  const [persist, setPersist] = useState(true);
  useState(() => {
    choices.applySpell(GLYPH_SPELL);
    choices.setKind('trigger');
    choices.setSaveDc(14);
    return null;
  });
  useOpenWand();
  return (
    <CampaignContext.Provider value={CONTEXT}>
      <main className="min-h-page bg-canvas p-4 text-ink">
        <h1 className="mb-4 text-xl font-semibold">Triggers and item charges (dev)</h1>
        <div className="flex max-w-[36rem] flex-col gap-6">
          <div className="contents">
            <section className="flex flex-col gap-2">
              <h2 className="text-sm text-ink-muted">DM map</h2>
              <SampleMap />
            </section>
            <section className="flex flex-col gap-2">
              <h2 className="text-sm text-ink-muted">Spell area card, Place Trigger (DM)</h2>
              <RailCard title="Spell area" icon={Zap} onClose={noop}>
                <SpellAreaCard
                  campaignId={CAMPAIGN} isGM mayDraw coarsePointer={false} userId="dm" tokens={[]}
                  config={config} setConfig={setConfig} anchored={false} clearAnchor={noop}
                  snap={snap} setSnap={setSnap} persist={persist} setPersist={setPersist}
                  choices={choices} areas={STUB_AREAS} onSpell={choices.applySpell} onCleared={noop}
                />
              </RailCard>
            </section>
          </div>
          <div className="contents">
            <section className="flex flex-col gap-2">
              <h2 className="text-sm text-ink-muted">Trigger card (DM), when it fires</h2>
              <TriggerCard card={{ fired: FIRED, resolved: false, outcomes: [] }} onClose={noop} />
            </section>
            <section className="flex flex-col gap-2">
              <h2 className="text-sm text-ink-muted">After Resolve</h2>
              <TriggerCard card={{ fired: FIRED, resolved: true, outcomes: [DEALT] }} onClose={noop} />
            </section>
            <section className="flex flex-col gap-2">
              <h2 className="text-sm text-ink-muted">Crossing card (DM), a drag across a zone</h2>
              <TriggerCard card={{ fired: CROSSED, resolved: false, outcomes: [] }} onClose={noop} />
            </section>
            <section className="flex flex-col gap-2">
              <h2 className="text-sm text-ink-muted">Crossing, after Resolve</h2>
              <TriggerCard card={{ fired: CROSSED, resolved: true, outcomes: [CROSSED_DEALT] }} onClose={noop} />
            </section>
          </div>
          <section className="flex flex-col gap-2">
            <h2 className="text-sm text-ink-muted">Dice log (DiceResult as is)</h2>
            <div className="flex flex-col gap-2">
              <DiceResult dense isCurrentUser roll={roll('Brann', 'Glyph of Warding damage (fire)', '5d8', 8, [6, 3, 8, 5, 4], 0, 'damage')} />
              <DiceResult dense isCurrentUser roll={roll('Ilse', 'Wand of Magic Missiles, 2 charges (force)', '4d4+4', 4, [3, 1, 4, 2], 4)} />
            </div>
          </section>
          <section className="flex flex-col gap-2">
            <h2 className="text-sm text-ink-muted">Sheet inventory</h2>
            <div data-sheet-root className="rounded-2xl bg-surface p-4" style={sheetAccentVariables(undefined)}>
              <InventoryList inventory={INVENTORY} campaignId={null} showWeight={false} strengthScore={10} live={LIVE} />
            </div>
          </section>
        </div>
      </main>
    </CampaignContext.Provider>
  );
}
