// Added for Mistwarden on 2026-12-14.
// ============================================
// The aura-zone page of the approved mock (cards 1, 4, 12, 13 and 14) with
// sample data, for ui-check at the five widths: a dev-only route
// (/dev/aura-zone, App.tsx, never in a production build). The map with three
// zones, a wall, their tips and the zone dots; the Spell area card filled
// from Spirit Guardians with the DM's list under it; Display on this device
// with Show on map; Brann's token card. The shared picker (card 6) is
// /dev/blocks?picker. /dev/aura-zone?line shows the card for a line, with the
// wall switches. Sample names are SRD 5.1 or invented.
// ============================================

import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Zap, CloudFog, Lightbulb } from 'lucide-react';
import { queryKeys } from '@/hooks/queries';
import type { SpellSummary } from '@/types/spells';
import { TokenDisposition, TokenLayer, TokenType, type Token } from '@/types';
import type { EffectView } from '@/types/effects';
import type { MapArea } from '@/types/areas';
import { useGameStore } from '@/stores/gameStore';
import { api } from '@/services/api';
import { GameSystem } from '@/types/gameSystem';
import { Binary, CardTabs, ColourGrid, GroupHeading, RailCard, Seg, Sep, Slider } from '@/components/campaign/map/cardParts';
import { BlockHeader, Hint } from '@/components/ui/Block';
import { RailPopover } from '@/components/campaign/map/MapRail';
import { GRID_SWATCHES, GRID_WIDTHS } from '@/components/campaign/map/mapControlItems';
import GmFogControls from '@/components/campaign/GmFogControls';
import GmLightControls from '@/components/campaign/GmLightControls';
import SpellAreaCard, { useAreaChoices } from '@/components/campaign/map/SpellAreaCard';
import type { MapAreas } from '@/components/campaign/map/useMapAreas';
import { DisplaySettings } from '@/components/campaign/DisplaySettings';
import TokenDetailsCard from '@/components/campaign/TokenDetailsCard';
import { useAreasOnScreen } from '@/components/campaign/map/areasOnScreen';
import { areaShow, AREA_SHOW_EVENT } from '@/components/campaign/map/areaDisplay';
import { drawAreas } from '@/components/campaign/map/layers/drawAreas';
import { createAreaFxCache } from '@/components/campaign/map/layers/drawAreaFx';
import type { AreaFrame } from '@/components/campaign/map/aoeGeometry';
import type { AoEConfig } from '@/components/campaign/map/layers/drawOverlays';
import { spellAoE } from '@/utils/spells';
import { themeRgb } from '@/components/campaign/map/themeRgb';

const CELL = 50;
const token = (id: string, name: string, x: number, y: number, type = TokenType.PLAYER, disposition = TokenDisposition.FRIENDLY): Token => ({
  id, name, imageUrl: '', position: { x, y }, size: { width: 1, height: 1 }, layer: TokenLayer.TOKEN, visible: true,
  type, disposition, conditions: [], rotation: 0, controlledBy: null, characterId: null,
}) as unknown as Token;

// Ilse's sheet for the Save row's caster DC (SpellAreaCard useCasterDc): the harness has no server. A 5th-level cleric, Wisdom 18: DC 15.
const ILSE_SHEET = { level: 5, proficiencyBonus: 3, classes: [{ name: 'Cleric', level: 5 }], stats: { wisdom: { score: 18 } }, spellcasting: { ability: 'wisdom' } };
const serverCharacter = api.getCharacter.bind(api);
api.getCharacter = async (id: string) => (id === 'c-ilse' ? { character: { id, gameSystem: GameSystem.FIFTH_EDITION, data: ILSE_SHEET } as never } : serverCharacter(id));

// Positions in squares, the token's top-left corner (the mock's stage: 12 by 9 squares).
const TOKENS: Token[] = [
  { ...token('ilse', 'Ilse', 3, 2.7), characterId: 'c-ilse' } as Token,
  token('tamsin', 'Tamsin', 6, 4),
  token('brann', 'Brann', 5, 4),
  token('fanatic', 'Cult Fanatic', 1, 5, TokenType.NPC, TokenDisposition.HOSTILE),
  token('odo', 'Odo', 8, 6),
];

const area = (id: string, over: Partial<MapArea>): MapArea => ({
  id, authorId: null, audience: 'ALL', shape: 'sphere', anchorX: 0, anchorY: 0, angle: 0, sizeFt: 15, widthFt: null,
  exact: true, element: 'none', animated: false, label: null, spellId: null,
  followTokenId: null, remainingRounds: null, effect: 'none', damage: null, damageType: null, saveAbility: null, saveDc: null, blocksSight: false, blocksMovement: false, difficultTerrain: false,
  movementCost: null, damageWhen: 'enter', concentrationOf: null,
  kind: 'area', triggerFiresOn: null, triggerCreatureType: null, onceOnly: true, hiddenFromPlayers: false, triggerOn: 'enter', triggerDoorId: null, burstFt: null, storedSpellId: null, storedSpellName: null, storedSpellLevel: null, glyphSlotLevel: null,
  createdAt: '2026-12-14T00:00:00.000Z', ...over,
});

const AREAS: MapArea[] = [
  area('sg', { spellId: 'sg', label: 'Spirit Guardians', element: 'force', anchorX: 3.5 * CELL, anchorY: 3.2 * CELL, sizeFt: 15, followTokenId: 'ilse', remainingRounds: 90, effect: 'slowed', damage: '3d8', damageType: 'radiant', saveAbility: 'wis' }),
  area('ap', { label: 'Aura of Protection', element: 'cold', anchorX: 6.5 * CELL, anchorY: 4.5 * CELL, sizeFt: 10, followTokenId: 'tamsin', effect: 'protection' }),
  area('fog', { spellId: 'fog', label: 'Fog Cloud', anchorX: 7.85 * CELL, anchorY: 4.5 * CELL, sizeFt: 20, remainingRounds: 580, effect: 'heavilyObscured' }),
  area('wf', { spellId: 'wf', label: 'Wall of Fire', element: 'fire', shape: 'line', anchorX: 1.5 * CELL, anchorY: 8.2 * CELL, angle: -0.25, sizeFt: 20, widthFt: 5, remainingRounds: 8, damage: '5d8', damageType: 'fire', saveAbility: 'dex' }),
];

const zoneEffect = (id: string, name: string, by: string, extra: Partial<EffectView['effect']> = {}): EffectView => ({
  id, targetTokenId: 'brann', remainingRounds: null, pending: false, concentration: false, canEnd: false, canAccept: false, sourceTokenId: by,
  effect: { name, source: { kind: 'area', name, id }, modifiers: [], ...extra },
});
const EFFECTS: EffectView[] = [
  zoneEffect('ap', 'Aura of Protection', 'tamsin', { modifiers: [{ kind: 'bonus', target: 'save.all', amount: 3 }], tone: 'beneficial' }),
  zoneEffect('sg', 'Spirit Guardians', 'ilse', { tone: 'harmful' }),
  { id: 'bless', targetTokenId: 'brann', remainingRounds: 8, pending: false, concentration: true, canEnd: true, canAccept: false, effect: { name: 'Bless', source: { kind: 'spell', name: 'Bless' }, modifiers: [], tone: 'beneficial' } },
];

/** The spells the DM list names its areas' schools from, as the library would send them. */
const SPELLS = ([['sg', 'Spirit Guardians', 'Conjuration'], ['fog', 'Fog Cloud', 'Conjuration'], ['wf', 'Wall of Fire', 'Evocation']] as const).map(([id, name, school]) => ({
  id, name, school, level: 3, source: 'srd', gameSystem: null, campaignId: null, castingTime: null, range: null, components: null, duration: null,
  concentration: true, ritual: false, area: null, element: 'none', updatedAt: '2026-12-14T00:00:00.000Z',
})) as unknown as SpellSummary[];

const SPIRIT_GUARDIANS = spellAoE({
  id: 'sg', name: 'Spirit Guardians', level: 3, school: 'Conjuration', area: { shape: 'sphere', sizeFt: 15 }, element: 'radiant',
  duration: 'Concentration, up to 10 minutes', damage: '3d8 radiant', saveAbility: 'wisdom',
})!;
const line = typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('line');
// ?player: the Spell area card as a player sees it, with no token on the map and no sheet, filled from Spirit Guardians.
const player = typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('player');
const rail = typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('rail');
const noop = () => {};
const STUB_AREAS: MapAreas = { areas: AREAS, place: noop, erase: noop, clear: noop, mayErase: () => true };
const FRAME: AreaFrame = { width: 12, height: 9, gridSize: CELL, gridType: 'square', gridOffsetX: 0, gridOffsetY: 0, feetPerSquare: 5, coneRule: 'width-equals-distance' };

/** The map: grid, the areas as the map draws them (tips, dots), and plain discs for the tokens. */
function SampleMap() {
  const ref = useRef<HTMLCanvasElement>(null);
  const [show, setShow] = useState(areaShow);
  useEffect(() => {
    const read = () => setShow(areaShow());
    window.addEventListener(AREA_SHOW_EVENT, read);
    return () => window.removeEventListener(AREA_SHOW_EVENT, read);
  }, []);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const cache = createAreaFxCache();
    const draw = () => {
      const dpr = window.devicePixelRatio || 1;
      const { width } = canvas.getBoundingClientRect();
      const zoom = width / (12 * CELL);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(width * 0.75 * dpr);
      ctx.setTransform(dpr * zoom, 0, 0, dpr * zoom, 0, 0);
      ctx.fillStyle = 'rgb(38, 42, 34)';
      ctx.fillRect(0, 0, 12 * CELL, 9 * CELL);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.07)';
      ctx.lineWidth = 1 / zoom;
      for (let i = 0; i <= 12; i++) { ctx.beginPath(); ctx.moveTo(i * CELL, 0); ctx.lineTo(i * CELL, 9 * CELL); ctx.stroke(); }
      for (let i = 0; i <= 9; i++) { ctx.beginPath(); ctx.moveTo(0, i * CELL); ctx.lineTo(12 * CELL, i * CELL); ctx.stroke(); }
      const centres = TOKENS.map((t) => ({ x: (t.position.x + 0.5) * CELL, y: (t.position.y + 0.5) * CELL, r: CELL / 2 }));
      for (const [i, c] of centres.entries()) {
        ctx.beginPath();
        ctx.arc(c.x, c.y, c.r * 0.8, 0, Math.PI * 2);
        ctx.fillStyle = themeRgb('bg-surface', '19 19 18');
        ctx.fill();
        ctx.lineWidth = 3 / zoom;
        ctx.strokeStyle = TOKENS[i].type === TokenType.NPC ? 'rgb(239, 68, 68)' : 'rgb(59, 130, 246)';
        ctx.stroke();
      }
      drawAreas(ctx, { areas: AREAS, frame: FRAME, showGmOnly: true, now: null, selectedId: null, highlighted: [], visible: null, cache, show, dotTokens: centres },
        { zoom, panOffset: { x: 0, y: 0 }, gridSize: CELL, mapWidth: 12, mapHeight: 9 });
    };
    draw();
    window.addEventListener('resize', draw);
    return () => window.removeEventListener('resize', draw);
  }, [show]);
  return <canvas ref={ref} aria-label="Scene map with three zones and a wall" className="block aspect-[4/3] w-full rounded-[10px]" />;
}

/**
 * `?rail`: the rail cards whose group headings are GroupHeading (BlockHeader). Fog and Lights are the real
 * controls in the DM tools card; the Grid popover and the Look menu's Display group are MapCanvas JSX, copied here.
 */
function RailCards() {
  const [tab, setTab] = useState<'fog' | 'lights'>('fog');
  return (
    <main className="min-h-page bg-canvas p-4 text-ink">
      <h1 className="mb-4 text-xl font-semibold">Rail cards (dev)</h1>
      <div className="flex max-w-[36rem] flex-col gap-6">
        <section className="flex flex-col gap-2">
          <h2 className="text-sm text-ink-muted">Grid</h2>
          <RailPopover label="Grid" onClose={noop} className="static w-[18.5rem] max-w-full py-0">
            <div data-card-body="" className="flex flex-col p-4">
              <GroupHeading>Only on your screen</GroupHeading>
              <Binary label="Grid" hint="The square lines over the map" off="Hidden" on="Shown" value onChange={noop} />
              <Binary label="Markers" hint="Walls and lights (W)" off="Hidden" on="Shown" value onChange={noop} />
              <Sep wide />
              <GroupHeading>For everyone on this scene</GroupHeading>
              <ColourGrid label="Line colour" swatches={GRID_SWATCHES} value={GRID_SWATCHES[0].value} onChange={noop} hex={false} />
              <Slider label="Opacity" valueText="40 %" min={10} max={100} step={5} value={40} onChange={noop} />
              <Seg label="Line width" options={GRID_WIDTHS.map((w) => ({ value: w.value, label: w.label }))} value={GRID_WIDTHS[0].value} onChange={noop} />
              <Hint>Hidden: the picture has its own grid. Snapping, measuring and fog keep using this one.</Hint>
            </div>
          </RailPopover>
        </section>
        <section className="flex flex-col gap-2">
          <h2 className="text-sm text-ink-muted">DM tools</h2>
          <RailCard title="DM tools" onClose={noop} tabs={(
            <CardTabs label="DM tools" value={tab} onChange={setTab} tabs={[{ value: 'fog', label: 'Fog', icon: CloudFog }, { value: 'lights', label: 'Lights', icon: Lightbulb, count: 2 }]} />
          )}>
            {tab === 'fog'
              ? <GmFogControls fogMode={null} onFogModeChange={noop} onRevealAll={noop} onHideAll={noop} fogEnabled onFogEnabledChange={noop} onResetExploration={noop} />
              : <GmLightControls lightMode={null} onLightModeChange={noop} lightCount={2} onClearAll={noop} lighting={{ lightingEnabled: true, globalIllumination: true, wallCount: 0, lightCount: 2, onLightingEnabledChange: noop, onGlobalIlluminationChange: noop }} />}
          </RailCard>
        </section>
        <section className="flex flex-col gap-2">
          <h2 className="text-sm text-ink-muted">Look menu, Display</h2>
          <div className="w-72 max-w-full rounded-xl border border-ink/10 bg-paper">
            <div className="flex flex-col gap-2 px-4 pt-2 pb-3">
              <BlockHeader as="div" tone="menu">Display</BlockHeader>
              <Binary label="Fog tint" hint="Fog as players see it, as a tint" value onChange={noop} />
              <Binary label="Hidden tokens" hint="Tokens hidden from players" off="Hidden" on="Shown" value onChange={noop} />
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}

export default function AuraZone() {
  if (player) return <PlayerCard />;
  return rail ? <RailCards /> : <AreaCards />;
}

function PlayerCard() {
  const queryClient = useQueryClient();
  useState(() => { queryClient.setQueryData(queryKeys.campaignSpells('dev'), SPELLS); return null; });
  const choices = useAreaChoices();
  const [config, setConfig] = useState<AoEConfig>(SPIRIT_GUARDIANS.config);
  const [snap, setSnap] = useState(true);
  const [persist, setPersist] = useState(true);
  return (
    <main className="min-h-page bg-canvas p-4 text-ink">
      <div className="max-w-[20rem]">
        <RailCard title="Spell area" icon={Zap} onClose={noop}>
          <SpellAreaCard
            campaignId="dev" isGM={false} mayDraw coarsePointer={false} userId="p1" tokens={[]}
            config={config} setConfig={setConfig} anchored={false} clearAnchor={noop}
            snap={snap} setSnap={setSnap} persist={persist} setPersist={setPersist}
            choices={choices} areas={STUB_AREAS} onSpell={choices.applySpell} onCleared={noop}
          />
        </RailCard>
      </div>
    </main>
  );
}

function AreaCards() {
  const queryClient = useQueryClient();
  // Seeded once, before the first render: the cards read the stores and the library list.
  useState(() => {
    queryClient.setQueryData(queryKeys.campaignSpells('dev'), SPELLS);
    useGameStore.setState({ tokens: Object.fromEntries(TOKENS.map((t) => [t.id, t])), effects: EFFECTS });
    useAreasOnScreen.setState({ areas: AREAS });
    return null;
  });
  const choices = useAreaChoices();
  const [config, setConfig] = useState<AoEConfig>(line ? { shape: 'line', sizeFt: 30, widthFt: 5 } : SPIRIT_GUARDIANS.config);
  const [snap, setSnap] = useState(true);
  const [persist, setPersist] = useState(true);
  useState(() => {
    if (line) return null;
    // As From spell leaves it: Spirit Guardians, following Ilse.
    choices.applySpell(SPIRIT_GUARDIANS);
    choices.setFollowTokenId('ilse');
    return null;
  });
  return (
    <main className="min-h-page bg-canvas p-4 text-ink">
      <h1 className="mb-4 text-xl font-semibold">Areas, auras and zones (dev)</h1>
      <div className="flex max-w-[36rem] flex-col gap-6">
        <div className="contents">
          <section className="flex flex-col gap-2">
            <h2 className="text-sm text-ink-muted">Scene map</h2>
            <SampleMap />
          </section>
          <section className="flex flex-col gap-2">
            <h2 className="text-sm text-ink-muted">Spell area card (DM)</h2>
            <RailCard title="Spell area" icon={Zap} onClose={noop}>
              <SpellAreaCard
                campaignId="dev" isGM mayDraw coarsePointer={false} userId="dm" tokens={TOKENS}
                config={config} setConfig={setConfig} anchored={false} clearAnchor={noop}
                snap={snap} setSnap={setSnap} persist={persist} setPersist={setPersist}
                choices={choices} areas={STUB_AREAS} onSpell={choices.applySpell} onCleared={noop}
              />
            </RailCard>
          </section>
        </div>
        <div className="contents">
          <section className="flex flex-col gap-2">
            <h2 className="text-sm text-ink-muted">Display on this device</h2>
            <div data-card-body="" className="flex w-72 max-w-full flex-col rounded-xl border border-ink/10 bg-surface p-4">
              <DisplaySettings />
            </div>
          </section>
          <section className="flex flex-col gap-2">
            <h2 className="text-sm text-ink-muted">Token card</h2>
            <div className="relative h-[30rem] rounded-xl bg-[#14161b]">
              <TokenDetailsCard token={TOKENS[2]} hp={{ current: 41, max: 52, temp: 0 }} mayMove gmView onClose={noop} onEndEffect={noop} />
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}
