// Added for Mistwarden on 2026-12-14 (terrain mock).
// ============================================
// The terrain page of the approved mock with sample data, for ui-check at
// the five widths: a dev-only route (/dev/terrain, App.tsx, never in a
// production build). The DM's map with nine painted squares and the brush
// (mock 1), DM tools on Terrain (3 to 6) and on Fog; the players' map with
// Spike Growth hatched (7), the token card naming it, the Spell area card
// filled from Spike Growth (9 to 11, 16, 17) and on a line for Walls; the
// inventory with Wand of Web opened on Place area (12, 13) and the card
// filled from it (14, 15). The real draw functions and cards, fed by hand;
// the sockets are not asked. Sample names are SRD 5.1 or invented.
// ============================================

import { useEffect, useRef, useState } from 'react';
import MapScreens from './MapScreens';
import { useQueryClient } from '@tanstack/react-query';
import { Zap, Layers, BrickWall, CloudFog, Lightbulb, Mountain } from 'lucide-react';
import { queryKeys } from '@/hooks/queries';
import type { SpellSummary } from '@/types/spells';
import type { MapArea } from '@/types/areas';
import type { FifthEditionInventoryItem } from '@/types/game-systems';
import { TokenDisposition, TokenLayer, TokenType, type Token } from '@/types';
import { CampaignContext } from '@/contexts/CampaignContext';
import { CardTabs, RailCard } from '@/components/campaign/map/cardParts';
import GmFogControls from '@/components/campaign/GmFogControls';
import GmTerrainControls from '@/components/campaign/GmTerrainControls';
import SpellAreaCard, { useAreaChoices } from '@/components/campaign/map/SpellAreaCard';
import type { MapAreas } from '@/components/campaign/map/useMapAreas';
import TokenDetailsCard from '@/components/campaign/TokenDetailsCard';
import { drawAreas } from '@/components/campaign/map/layers/drawAreas';
import { createAreaFxCache } from '@/components/campaign/map/layers/drawAreaFx';
import { drawBrushSquare, drawDifficult } from '@/components/campaign/map/layers/drawDifficult';
import { drawMapTip } from '@/components/campaign/map/mapTip';
import type { AreaFrame } from '@/components/campaign/map/aoeGeometry';
import type { AoEConfig } from '@/components/campaign/map/layers/drawOverlays';
import type { Viewport } from '@/components/campaign/map/layers/types';
import { InventoryList } from '@/components/character-sheets/fifth-edition/components/InventoryList';
import type { SheetLive } from '@/components/character-sheets/fifth-edition/sheetLive';
import { sheetAccentVariables } from '@/components/character-sheets/fifth-edition/sheetStyle';
import { itemAreaAoE } from '@/utils/itemAreas';
import { itemSymbol } from '@/utils/libraryRowContent';
import { SpellAreaCampaign, spellAoE } from '@/utils/spells';
import { cellCentre } from '@/utils/tokenCentre';
import { themeRgb } from '@/components/campaign/map/themeRgb';

const CELL = 50;
const W = 9;
const H = 9;
const CAMPAIGN = 'dev';
const noop = () => {};
const FRAME: AreaFrame = { width: W, height: H, gridSize: CELL, gridType: 'square', gridOffsetX: 0, gridOffsetY: 0, feetPerSquare: 5, coneRule: 'width-equals-distance' };

const token = (id: string, name: string, x: number, y: number, hostile: boolean): Token => ({
  id, name, imageUrl: '', position: { x, y }, size: { width: 1, height: 1 }, layer: TokenLayer.TOKEN, visible: true,
  type: hostile ? TokenType.NPC : TokenType.PLAYER, disposition: hostile ? TokenDisposition.HOSTILE : TokenDisposition.FRIENDLY,
  conditions: [], rotation: 0, controlledBy: null, characterId: null,
}) as unknown as Token;

// Grid cells, y from the bottom of the 9 by 9 stage (the mock's rows from the top, turned over).
const PAINTED = [[2, 6], [3, 6], [2, 5], [3, 5], [4, 5], [3, 4], [4, 4], [5, 4], [4, 3]].map(([x, y]) => ({ x, y }));
const DM_TOKENS = [token('ilse', 'Ilse', 1, 2, false), token('fanatic', 'Fanatic', 7, 5, true)];
const FANATIC = token('fanatic', 'Fanatic', 2, 5, true);
const PLAYER_TOKENS = [FANATIC, token('cultist', 'Cultist', 5, 2, true), token('ilse', 'Ilse', 8, 1, false)];

const SPIKE_GROWTH: MapArea = {
  id: 'spg', authorId: null, audience: 'ALL', shape: 'sphere', anchorX: 4 * CELL, anchorY: 5 * CELL, angle: 0, sizeFt: 20, widthFt: null,
  exact: true, element: 'none', animated: false, label: 'Spike Growth', spellId: 'spg', followTokenId: null, remainingRounds: 100,
  effect: 'damage', damage: '2d4', damageType: 'piercing', saveAbility: null, saveDc: null, blocksSight: false, blocksMovement: false, difficultTerrain: true,
  movementCost: null, damageWhen: 'moved', concentrationOf: null,
  kind: 'area', triggerFiresOn: null, triggerCreatureType: null, onceOnly: true, hiddenFromPlayers: false, triggerOn: 'enter', triggerDoorId: null, burstFt: null, storedSpellId: null, storedSpellName: null, storedSpellLevel: null, glyphSlotLevel: null, createdAt: '2026-12-14T00:00:00.000Z',
};
const STUB_AREAS: MapAreas = { areas: [], place: noop, erase: noop, clear: noop, mayErase: () => true };

const spell = (id: string, name: string, level: number, area: SpellSummary['area'], duration: string, damage: string | null = null) => ({
  id, name, level, school: 'Conjuration', source: 'srd', gameSystem: null, campaignId: null, castingTime: null, range: null, components: null,
  duration, concentration: true, ritual: false, area, element: 'none', damage, saveAbility: null, updatedAt: '2026-12-14T00:00:00.000Z',
}) as unknown as SpellSummary;
const SPELLS = [
  spell('spg', 'Spike Growth', 2, { shape: 'sphere', sizeFt: 20 }, 'Concentration, up to 10 minutes', '2d4 piercing'),
  spell('web', 'Web', 2, { shape: 'cube', sizeFt: 20 }, 'Concentration, up to 1 hour'),
];
const SPIKE_AOE = spellAoE(SPELLS[0])!;
const WAND_AOE = itemAreaAoE('Wand of Web', SPELLS, itemSymbol(''))!.aoe;

const INVENTORY: FifthEditionInventoryItem[] = [
  { name: 'Wand of Web', quantity: 1, rarity: 'uncommon', charges: { max: 7, used: 1, recharge: 'dawn', rechargeRoll: '1d6+1' } },
  { name: 'Caltrops (bag of 20)', quantity: 1, notes: '5 ft square' },
  { name: 'Ball bearings (bag of 1000)', quantity: 1, notes: '10 ft square' },
];
const LIVE = { pickEquipment: noop, setItemQuantity: noop, drinkItem: noop, useItem: noop, setCharges: noop, changeCoins: noop, ammoCharges: 'auto' } as unknown as SheetLive;
const CONTEXT = {
  campaign: { id: CAMPAIGN, name: 'Practice', gameSystem: 'FIFTH_EDITION', trackEncumbrance: false, rules: {}, automation: {} },
  trackEncumbrance: false, userRole: 'GM', refreshCampaign: async () => {},
} as never;

/** A stage: the ground, the grid, `draw`, and plain discs with name tips for the tokens. */
function Stage({ label, tokens, draw }: { label: string; tokens: Token[]; draw: (ctx: CanvasRenderingContext2D, viewport: Viewport) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const paint = () => {
      const dpr = window.devicePixelRatio || 1;
      const { width } = canvas.getBoundingClientRect();
      const viewport: Viewport = { zoom: width / (W * CELL), panOffset: { x: 0, y: 0 }, gridSize: CELL, mapWidth: W, mapHeight: H };
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(width * dpr);
      ctx.setTransform(dpr * viewport.zoom, 0, 0, dpr * viewport.zoom, 0, 0);
      ctx.fillStyle = 'rgb(38, 42, 34)';
      ctx.fillRect(0, 0, W * CELL, H * CELL);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.07)';
      ctx.lineWidth = 1 / viewport.zoom;
      for (let i = 0; i <= W; i++) { ctx.beginPath(); ctx.moveTo(i * CELL, 0); ctx.lineTo(i * CELL, H * CELL); ctx.stroke(); }
      for (let i = 0; i <= H; i++) { ctx.beginPath(); ctx.moveTo(0, i * CELL); ctx.lineTo(W * CELL, i * CELL); ctx.stroke(); }
      draw(ctx, viewport);
      for (const t of tokens) {
        const c = cellCentre(t.position, FRAME);
        ctx.beginPath();
        ctx.arc(c.x, c.y, CELL * 0.4, 0, Math.PI * 2);
        ctx.fillStyle = themeRgb('bg-surface', '19 19 18');
        ctx.fill();
        ctx.lineWidth = 3 / viewport.zoom;
        ctx.strokeStyle = t.disposition === TokenDisposition.HOSTILE ? 'rgb(239, 68, 68)' : 'rgb(59, 130, 246)';
        ctx.stroke();
        drawMapTip(ctx, t.name, c.x, c.y + CELL * 0.5 + 14 / viewport.zoom, Math.max(10, 13 / viewport.zoom), 1 / viewport.zoom);
      }
    };
    paint();
    window.addEventListener('resize', paint);
    return () => window.removeEventListener('resize', paint);
  }, [draw, tokens]);
  return <canvas ref={ref} aria-label={label} className="block aspect-square w-full rounded-[10px]" />;
}

const painted = (ctx: CanvasRenderingContext2D, viewport: Viewport) => {
  drawDifficult(ctx, PAINTED, viewport);
  drawBrushSquare(ctx, { x: 5, y: 3 }, viewport);
};
const areaCache = createAreaFxCache();
const spikeGrowth = (ctx: CanvasRenderingContext2D, viewport: Viewport) => {
  drawAreas(ctx, { areas: [SPIKE_GROWTH], frame: FRAME, showGmOnly: false, now: null, selectedId: null, highlighted: [], visible: null, cache: areaCache }, viewport);
};

/** Opens the wand's row once it is on the page, as a tap would. */
function useOpenWand() {
  useEffect(() => {
    const timer = window.setInterval(() => {
      const hit = document.querySelector<HTMLElement>('[aria-label="Details of Wand of Web"]');
      if (!hit) return;
      hit.click();
      document.querySelector<HTMLElement>('[aria-label="Details of Caltrops (bag of 20)"]')?.click();
      window.clearInterval(timer);
    }, 100);
    return () => window.clearInterval(timer);
  }, []);
}

/** A Spell area card as the DM fills it: from `aoe`, or on a line for the Walls group. */
function AreaCard({ aoe, line = false, follow = null, strip = false }: { aoe?: typeof SPIKE_AOE; line?: boolean; follow?: string | null; strip?: boolean }) {
  const choices = useAreaChoices();
  const [config, setConfig] = useState<AoEConfig>(line ? { shape: 'line', sizeFt: 30, widthFt: 5 } : aoe!.config);
  const [snap, setSnap] = useState(true);
  const [persist, setPersist] = useState(true);
  useState(() => {
    if (aoe) choices.applySpell(aoe);
    choices.setFollowTokenId(follow);
    return null;
  });
  return (
    <RailCard title="Spell area" icon={Zap} onClose={noop} strip={strip}>
      <SpellAreaCard
        campaignId={CAMPAIGN} isGM mayDraw coarsePointer={false} userId="dm" tokens={PLAYER_TOKENS}
        config={config} setConfig={setConfig} anchored={false} clearAnchor={noop}
        snap={snap} setSnap={setSnap} persist={persist} setPersist={setPersist}
        choices={choices} areas={STUB_AREAS} onSpell={choices.applySpell} onCleared={noop}
      />
    </RailCard>
  );
}

function Terrain() {
  const queryClient = useQueryClient();
  useState(() => {
    queryClient.setQueryData(queryKeys.campaignSpells(CAMPAIGN), SPELLS);
    return null;
  });
  const [tab, setTab] = useState<'fog' | 'walls' | 'lights' | 'terrain'>('terrain');
  const [painting, setPainting] = useState(true);
  const [fogOn, setFogOn] = useState(true);
  useOpenWand();
  const tabs = (
    <CardTabs label="DM tools" value={tab} onChange={setTab} tabs={[
      { value: 'fog', label: 'Fog', icon: CloudFog }, { value: 'walls', label: 'Walls', icon: BrickWall, count: 12 }, { value: 'lights', label: 'Lights', icon: Lightbulb, count: 3 }, { value: 'terrain', label: 'Terrain', icon: Mountain, count: 9 },
    ]} />
  );
  return (
    <CampaignContext.Provider value={CONTEXT}>
      <SpellAreaCampaign.Provider value={CAMPAIGN}>
        <main className="min-h-page bg-canvas p-4 text-ink">
          <h1 className="mb-4 text-xl font-semibold">Difficult terrain (dev)</h1>
          <div className="grid max-w-[76rem] gap-6 min-[1100px]:grid-cols-2">
            <div className="flex min-w-0 flex-col gap-6">
              <section className="flex flex-col gap-2">
                <h2 className="text-sm text-ink-muted">DM: scene map, nine squares painted, the brush on one</h2>
                <Stage label="DM map with difficult terrain painted" tokens={DM_TOKENS} draw={painted} />
              </section>
              <section className="flex flex-col gap-2">
                <h2 className="text-sm text-ink-muted">DM tools, Terrain</h2>
                <RailCard title="DM tools" icon={Layers} onClose={noop} tabs={tabs}>
                  {tab === 'fog'
                    ? <GmFogControls fogMode={null} onFogModeChange={noop} onRevealAll={noop} onHideAll={noop} fogEnabled={fogOn} onFogEnabledChange={setFogOn} />
                    : <GmTerrainControls painting={painting} onPaintingChange={setPainting} count={9} onClearAll={noop} />}
                </RailCard>
              </section>
              <section className="flex flex-col gap-2">
                <h2 className="text-sm text-ink-muted">DM tools, Fog off</h2>
                <RailCard title="DM tools" icon={Layers} onClose={noop} tabs={<CardTabs label="DM tools, Fog" value="fog" onChange={noop} tabs={[{ value: 'fog', label: 'Fog', icon: CloudFog }, { value: 'walls', label: 'Walls', icon: BrickWall }, { value: 'lights', label: 'Lights', icon: Lightbulb }, { value: 'terrain', label: 'Terrain', icon: Mountain }]} />}>
                  <GmFogControls fogMode={null} onFogModeChange={noop} onRevealAll={noop} onHideAll={noop} fogEnabled={false} onFogEnabledChange={noop} />
                </RailCard>
              </section>
              <section className="flex flex-col gap-2">
                <h2 className="text-sm text-ink-muted">DM tools, Terrain, as a phone strip</h2>
                <div className="relative overflow-hidden rounded-xl [container-type:size] h-[40rem]">
                  <div className="absolute inset-x-0 bottom-0">
                    <RailCard title="DM tools" icon={Layers} onClose={noop} strip tabs={<CardTabs label="DM tools, strip" value="terrain" onChange={noop} tabs={[{ value: 'fog', label: 'Fog', icon: CloudFog }, { value: 'walls', label: 'Walls', icon: BrickWall }, { value: 'lights', label: 'Lights', icon: Lightbulb }, { value: 'terrain', label: 'Terrain', icon: Mountain }]} />}>
                      <GmTerrainControls painting={false} onPaintingChange={noop} count={9} onClearAll={noop} />
                    </RailCard>
                  </div>
                </div>
              </section>
              <section className="flex flex-col gap-2">
                <h2 className="text-sm text-ink-muted">Spell area, a line (Walls)</h2>
                <AreaCard line />
              </section>
            </div>
            <div className="flex min-w-0 flex-col gap-6">
              <section className="flex flex-col gap-2">
                <h2 className="text-sm text-ink-muted">Players: Spike Growth, a 20 ft circle</h2>
                <Stage label="Players' map with Spike Growth" tokens={PLAYER_TOKENS} draw={spikeGrowth} />
              </section>
              <section className="flex flex-col gap-2">
                <h2 className="text-sm text-ink-muted">Token card</h2>
                <div className="relative h-[8rem] rounded-xl bg-[#14161b]">
                  <TokenDetailsCard token={FANATIC} square={FANATIC.position} hp={null} mayMove gmView terrain="In Spike Growth, difficult terrain" />
                </div>
              </section>
              <section className="flex flex-col gap-2">
                <h2 className="text-sm text-ink-muted">Spell area, from Spike Growth</h2>
                <AreaCard aoe={SPIKE_AOE} />
              </section>
              <section className="flex flex-col gap-2">
                <h2 className="text-sm text-ink-muted">Inventory</h2>
                <div data-sheet-root className="rounded-2xl bg-surface p-4" style={sheetAccentVariables(undefined)}>
                  <InventoryList inventory={INVENTORY} campaignId={null} showWeight={false} strengthScore={10} live={LIVE} />
                </div>
              </section>
              <section className="flex flex-col gap-2">
                <h2 className="text-sm text-ink-muted">Spell area, from the Wand of Web</h2>
                <AreaCard aoe={WAND_AOE} follow="ilse" />
              </section>
            </div>
          </div>
        </main>
      </SpellAreaCampaign.Provider>
    </CampaignContext.Provider>
  );
}

/** ?map=doors|notice|scene|object|fog|drag: doors, scenes and objects on the map (MapScreens.tsx). */
export default function TerrainPage() {
  const state = new URLSearchParams(window.location.search).get('map');
  return state !== null ? <MapScreens state={state} /> : <Terrain />;
}
