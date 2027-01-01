// ============================================
// The map's tool cards with the content of the approved sketches
// (nacht/skizzen/karte, boards 7 to 9), for vergleich.mjs and ui-check:
// a dev-only route (/dev/map-tools, never in a production build). The real
// components, fed by hand. ?card=<name> shows one card alone.
// Names are SRD 5.1 or invented.
// ============================================

import { useState, type ReactNode } from 'react';
import { BrickWall, CloudFog, Eye, Ghost, Grid3x3, House, Layers, Lightbulb, Mountain, Pencil, ScanEye } from 'lucide-react';
import { useCampaign, CampaignContext } from '@/contexts/CampaignContext';
import { useGameStore } from '@/stores/gameStore';
import { CardTabs, RailCard } from '@/components/campaign/map/cardParts';
import GmFogControls from '@/components/campaign/GmFogControls';
import GmWallControls from '@/components/campaign/GmWallControls';
import GmLightControls from '@/components/campaign/GmLightControls';
import GmTerrainControls from '@/components/campaign/GmTerrainControls';
import DrawControls, { type DrawControlsProps } from '@/components/campaign/DrawControls';
import PaintControls from '@/components/campaign/PaintControls';
import { ShelterControls } from '@/components/campaign/ShelterControls';
import type { SheltersFromWalls } from '@/components/campaign/map/tools/useSheltersFromWalls';
import GmToolPanelContainer from '@/components/campaign/GmToolPanelContainer';
import GridAlign from '@/components/campaign/GridAlign';
import { Modal } from '@/components/ui';
import SpiritLayerControls from '@/components/campaign/SpiritLayerControls';
import { DisplaySettings, DisplaySettingsButton } from '@/components/campaign/DisplaySettings';
import TopBarMenu, { MenuChoice, MenuHeading, MenuSeparator } from '@/components/campaign/TopBarMenu';
import { DEFAULT_DRAW_SETTINGS } from '@/components/campaign/map/tools/useDrawTool';
import { DEFAULT_PAINT_SETTINGS, type PaintSettings } from '@/components/campaign/map/paint/usePaintSurface';
import { TokenDisposition, TokenLayer, TokenType } from '@/types';
import { noop, Table, token } from './panelHarness';

const card = new URLSearchParams(window.location.search).get('card');

type GmTab = 'fog' | 'walls' | 'lights' | 'terrain';
function GmCard({ tab, children }: { tab: GmTab; children: ReactNode }) {
  return (
    <RailCard title="DM tools" icon={Layers} onClose={noop} tabs={
      <CardTabs label="DM tools" value={tab} onChange={noop} tabs={[
        { value: 'fog', label: 'Fog', icon: CloudFog }, { value: 'walls', label: 'Walls', icon: BrickWall, count: 12 },
        { value: 'lights', label: 'Lights', icon: Lightbulb, count: 3 }, { value: 'terrain', label: 'Terrain', icon: Mountain, count: 4 },
      ]} />
    }>
      {children}
    </RailCard>
  );
}

const fog = (
  <GmFogControls fogMode="fog-reveal" onFogModeChange={noop} fogShape="brush" onFogShapeChange={noop} brushSquares={1} onBrushSquaresChange={noop}
    onRevealAll={noop} onHideAll={noop} fogEnabled onFogEnabledChange={noop} onResetExploration={noop} canUndo canRedo={false} onUndo={noop} onRedo={noop} />
);

const wallProps = {
  onWallModeChange: noop, wallType: 'wall' as const, onWallTypeChange: noop, snapToGrid: true, onSnapToGridChange: noop, snapToEndpoint: false,
  onSnapToEndpointChange: noop, wallCount: 12, onClearAll: noop, canUndo: true, canRedo: false, onUndo: noop, onRedo: noop,
  wallColor: '#f97316', onWallColorChange: noop,
};
const lighting = { lightingEnabled: true, globalIllumination: true, wallCount: 4, lightCount: 3, onLightingEnabledChange: noop, onGlobalIlluminationChange: noop };
const walls = <GmWallControls {...wallProps} lighting={{ ...lighting, lightingEnabled: false }} wallMode="wall-draw" lineInProgress onFinishLine={noop} />;
const door = (
  <GmWallControls {...wallProps} wallMode="wall-select" selectedCount={1} selectedSegmentType="door-locked" onSelectedTypeChange={noop}
    selectedDoorLock={{ lockDc: 15, arcaneLock: false, suppressedRounds: 0 }} onSelectedDoorLockChange={noop} onDeleteSelected={noop}
    addToSelection={false} onAddToSelectionChange={noop} selectedEndpoint={{ x: 0, y: 0 }} onMergeEndpoint={noop} />
);
const lights = (
  <GmLightControls lightMode="light-select" onLightModeChange={noop} lightCount={3} onClearAll={noop} lighting={{ ...lighting, globalIllumination: false }}
    canUndo onUndo={noop} onRedo={noop} onDeleteSelected={noop} onSelectedLightChange={noop}
    selectedLight={{ id: 'l1', x: 0, y: 0, brightRadius: 4, dimRadius: 8, color: '#ffcc66', enabled: true } as never} />
);
const terrain = <GmTerrainControls painting onPaintingChange={noop} count={4} onClearAll={noop} />;

function Draw(extra: Partial<DrawControlsProps>) {
  return (
    <RailCard title="Draw" label="Drawing tools" icon={Pencil} onClose={noop} closeLabel="Put the drawing tools away">
      <DrawControls kind="rect" onKindChange={noop} settings={{ ...DEFAULT_DRAW_SETTINGS, color: '#77a7fa', width: 4, fill: false, snap: true }} onSettingsChange={noop} isGM
        polygonCorners={0} onPolygonDone={noop} onPolygonCancel={noop} clearable={6} onClear={noop} onClearMember={noop} onClose={noop} playerColour="#77a7fa"
        members={[{ authorId: 'a', name: 'Aldric', count: 3 }, { authorId: 'm', name: 'Maren', count: 1 }, { authorId: 'x', name: null, count: 2 }]} {...extra} />
    </RailCard>
  );
}

/** Before a press, while it works, after one that left rooms out, and on a map without walls. */
const Shelter = ({ count, said = null, ...fromWalls }: { count: number } & Partial<SheltersFromWalls>) => (
  <RailCard title="Sheltered areas" line="No weather falls inside them." icon={House} onClose={noop}>
    <ShelterControls count={count} onClearAll={noop} allInSight={count > 9} fromWalls={{ offBecause: null, working: false, press: noop, leftOut: null, said, undo: said ? noop : null, ...fromWalls }} />
  </RailCard>
);

const selection = { has: true, canPaste: false, copy: noop, cut: noop, paste: noop, remove: noop, selectAll: noop };
function Paint({ settings }: { settings: Partial<PaintSettings> }) {
  const [box] = useState(() => ({ current: null as HTMLDivElement | null }));
  return (
    <div ref={(el) => { box.current = el; }} className="relative h-[90rem] w-[36rem]">
      <GmToolPanelContainer containerRef={box}>
        <PaintControls settings={{ ...DEFAULT_PAINT_SETTINGS, ...settings }} onSettingsChange={noop} canUndo canRedo={false} onUndo={noop} onRedo={noop}
          unsaved onSave={noop} onDownload={noop} saving={false} onClose={noop} selection={selection} />
      </GmToolPanelContainer>
    </div>
  );
}

const PICTURE = `data:image/svg+xml;charset=utf-8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="560" height="560"><rect width="560" height="560" fill="#262522"/></svg>')}`;

const SPIRIT = token('mira', 'Mira', TokenType.PLAYER, TokenDisposition.FRIENDLY, { layer: TokenLayer.SPIRIT });
function Spirit() {
  useState(() => useGameStore.setState({ tokens: { mira: SPIRIT }, tokenOrder: ['mira'] }));
  return <Table tokens={[SPIRIT]}><SpiritOpen /></Table>;
}
function SpiritOpen() {
  const outer = useCampaign();
  return (
    <CampaignContext.Provider value={{ ...outer, campaign: { ...outer.campaign!, spiritLayerEnabled: true, spiritLayerStyle: 'wispy' }, gmViewBothPlanes: false, setGmViewBothPlanes: noop }}>
      <RailCard title="Spirit Layer" icon={Ghost} onClose={noop}>
        <SpiritLayerControls spiritTokensShown onSpiritTokensShownChange={noop} />
      </RailCard>
    </CampaignContext.Provider>
  );
}

const CARDS: Record<string, () => ReactNode> = {
  fog: () => <GmCard tab="fog">{fog}</GmCard>,
  walls: () => <GmCard tab="walls">{walls}</GmCard>,
  door: () => <GmCard tab="walls">{door}</GmCard>,
  lights: () => <GmCard tab="lights">{lights}</GmCard>,
  terrain: () => <GmCard tab="terrain">{terrain}</GmCard>,
  shelter: () => <Shelter count={4} />,
  'shelter-working': () => <Shelter count={4} working />,
  'shelter-added': () => <Shelter count={4} said="4 areas added." />,
  'shelter-left': () => <Shelter count={9} said="9 areas added. 1 yard with buildings left out, open to the sky. 1 room behind secret doors left out." leftOut={{ yards: 1, secret: 1 }} />,
  'shelter-full': () => <Shelter count={100} said="98 areas added. 2 rooms behind secret doors left out. 12 rooms left out: a scene holds at most 100 sheltered areas." leftOut={{ yards: 0, secret: 2 }} />,
  'shelter-off': () => <Shelter count={0} offBecause="This map has no walls to find rooms by." />,
  draw: () => <Draw />,
  'draw-off': () => <Draw isGM={false} onlyErase kind="eraser" members={[]} clearable={3} />,
  paint: () => <Paint settings={{ tool: 'brush', width: 24 }} />,
  rect: () => <Paint settings={{ tool: 'rect', width: 8, style: 'both', snap: true }} />,
  select: () => <Paint settings={{ tool: 'select' }} />,
  stamp: () => <Paint settings={{ tool: 'stamp', turn: 1 }} />,
  fit: () => (
    <Modal open onClose={noop} title="Fit the grid" icon={Grid3x3} panelClassName="p-u16 border-float-edge bg-surface sm:max-w-[21rem]" fitViewport>
      <GridAlign imageUrl={PICTURE} gridType="square" cellsAcross={8} onApply={noop} onCancel={noop} />
    </Modal>
  ),
  spirit: () => <Spirit />,
  display: () => <div className="w-[21rem]"><RailCard title="Display on this device" icon={ScanEye} onClose={noop}><DisplaySettings /></RailCard></div>,
  // The table's View menu (MapCanvas), its rows on the live primitives.
  view: () => (
    <div className="flex h-[40rem] w-[21rem] justify-end">
      <TopBarMenu label="View" icon={Eye} framed align="right" listClassName="w-80">
        <MenuHeading>Look through</MenuHeading>
        <MenuChoice label="Nobody (DM view)" help="Your own view, as your switches set it." checked onSelect={noop} />
        <MenuChoice label="All player tokens" help="What the party sees together." checked={false} onSelect={noop} />
        <MenuChoice more label="Players" help="Each as their own screen shows it." checked={false} onSelect={noop} />
        <MenuChoice more label="Tokens" help="Through one token’s eyes." checked={false} onSelect={noop} />
        <MenuChoice label="Follow my selection" checked={false} onSelect={noop} />
        <MenuSeparator inset />
        <MenuHeading>Display</MenuHeading>
        <MenuChoice toggle label="Fog tint" checked onSelect={noop} />
        <MenuChoice toggle label="Lighting preview" checked={false} onSelect={noop} />
        <MenuChoice toggle label="Hidden tokens" checked onSelect={noop} />
        <MenuChoice toggle label="Markers" checked onSelect={noop} />
      </TopBarMenu>
    </div>
  ),
  'display-menu': () => <div className="flex h-[60rem] w-[21rem] justify-end"><DisplaySettingsButton /></div>,
};

export default function MapTools() {
  return (
    <main className="min-h-page bg-canvas p-4 text-ink">
      <div className="flex flex-wrap items-start gap-6">
        {Object.entries(CARDS).filter(([name]) => !card || name === card).map(([name, render]) => (
          <section key={name} data-sample={name} className="relative">{render()}</section>
        ))}
      </div>
    </main>
  );
}
