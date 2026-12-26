// Added for Mistwarden on 2026-12-25.
// ============================================
// Doors, scenes and objects on the map with sample data: /dev/terrain?map=<state>
// (Terrain.tsx, never in a production build). The states:
//   ?map=doors    the Walls tab on a secret, stuck door, and the doors as the DM's and a player's map draw them
//   ?map=notice   who notices a secret door: asked, told unasked, and with nobody on the map
//   ?map=scene    the scene's conditions in the top bar's line: none kept back shown, one, several
//   ?map=object   the token editor's Substance, set and not set (open it with a press)
//   ?map=fog      a player's lit map with a fog cloud: seen from outside, from inside, and by blindsight
//   ?map=drag     a grappler's token menu with Take along, on and off, and its path at double cost
// The real draw functions and parts, fed by hand. No server is asked.
// ============================================

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { CampaignRole, TokenDisposition, TokenLayer, TokenType, type CampaignMap, type Token, type UpdateTokenRequest } from '@/types';
import type { DoorNoticer, WallSegment } from '@/types/walls';
import { Layers } from 'lucide-react';
import GmWallControls from '@/components/campaign/GmWallControls';
import MapMenuRows from '@/components/campaign/MapMenuRows';
import SceneLine from '@/components/campaign/SceneLine';
import SheetMenuRows from '@/components/campaign/compact/SheetMenuRows';
import ObjectFold from '@/components/campaign/npcEditor/ObjectFold';
import { RailCard } from '@/components/campaign/map/cardParts';
import { DoorNoticeCard } from '@/components/campaign/map/DoorNotices';
import { drawDynamicLighting, type CanvasHolder } from '@/components/campaign/map/layers/drawLights';
import { drawMovePath } from '@/components/campaign/map/layers/drawMovePath';
import { drawWalls } from '@/components/campaign/map/layers/drawWalls';
import type { Viewport } from '@/components/campaign/map/layers/types';
import { tokenMenuItems, type TokenMenuActions } from '@/components/campaign/map/tokenMenuItems';
import { computeVisionState } from '@/components/campaign/map/vision';
import { doorLockOf, wallForPlayers, withDoorLock } from '@/utils/doorLocks';
import type { AreaOutline } from '@/utils/areaGeometry';
import { useGameStore } from '@/stores/gameStore';

const CELL = 50;
const SIDE = 8;
const noop = () => undefined;
const token = (id: string, name: string, x: number, y: number, extra: Partial<Token> = {}): Token => ({
  id, name, imageUrl: '', position: { x, y }, size: { width: 1, height: 1 }, layer: TokenLayer.TOKEN, visible: true,
  type: TokenType.NPC, disposition: TokenDisposition.HOSTILE, conditions: [], rotation: 0, controlledBy: null, characterId: null, ...extra,
}) as unknown as Token;

function Stage({ label, draw }: { label: string; draw: (ctx: CanvasRenderingContext2D, viewport: Viewport) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = ref.current?.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = 'rgb(70, 82, 60)';
    ctx.fillRect(0, 0, SIDE * CELL, SIDE * CELL);
    draw(ctx, { zoom: 1, panOffset: { x: 0, y: 0 }, gridSize: CELL, mapWidth: SIDE, mapHeight: SIDE });
  }, [draw]);
  return (
    <figure className="flex w-full max-w-[25rem] flex-col gap-2">
      <canvas ref={ref} width={SIDE * CELL} height={SIDE * CELL} aria-label={label} className="block aspect-square w-full rounded-xl" />
      <figcaption className="text-sm text-ink-muted">{label}</figcaption>
    </figure>
  );
}

// ── Doors ──
const wall = (id: string, x1: number, x2: number, y: number, extra: Partial<WallSegment> = {}): WallSegment => ({ id, x1: x1 * CELL, x2: x2 * CELL, y1: y * CELL, y2: y * CELL, type: 'wall', ...extra });
const DOORS: WallSegment[] = [
  wall('a', 0, 3, 2), wall('secret', 3, 5, 2, { type: 'door-closed', secret: true, findDc: 15 }), wall('b', 5, 8, 2),
  wall('c', 0, 3, 4), wall('stuck', 3, 5, 4, { type: 'door-locked', stuck: true, breakDc: 18 }), wall('d', 5, 8, 4),
  wall('e', 0, 3, 6), wall('both', 3, 5, 6, { type: 'door-locked', secret: true, stuck: true, findDc: 20 }), wall('f', 5, 8, 6),
];
const drawAs = (isGM: boolean) => (ctx: CanvasRenderingContext2D, viewport: Viewport) => drawWalls(ctx, {
  wallSegments: isGM ? DOORS : DOORS.map(wallForPlayers), isGM, wallColor: '#f97316', hoveredWallId: null, selectedWallIds: new Set(), hoveredDoorId: null, showEndpoints: false,
  showMarkers: true, dragEndpoint: null, selectedEndpoint: null, lightingEnabled: false, canSee: () => true,
}, viewport);
const drawDm = drawAs(true);
const drawPlayer = drawAs(false);

function Doors() {
  const [door, setDoor] = useState<WallSegment>({ ...DOORS[7], lockDc: 15 });
  return (
    <>
      <RailCard title="DM tools" icon={Layers} onClose={noop}>
        <GmWallControls wallMode="wall-select" onWallModeChange={noop} wallType="wall" onWallTypeChange={noop} snapToGrid onSnapToGridChange={noop} snapToEndpoint={false} onSnapToEndpointChange={noop}
          wallCount={9} onClearAll={noop} wallColor="#f97316" onWallColorChange={noop} selectedCount={1} selectedSegmentType={door.type} selectedDoorLock={doorLockOf(door)}
          onSelectedDoorLockChange={(change) => setDoor((d) => withDoorLock(d, change))} onUndo={noop} onRedo={noop} />
      </RailCard>
      <Stage label="The DM's map: secret, stuck, both" draw={drawDm} />
      <Stage label="A player's map" draw={drawPlayer} />
    </>
  );
}

// ── Notices ──
const noticer = (tokenId: string, name: string, extra: Partial<DoorNoticer> = {}): DoorNoticer => ({ tokenId, name, passive: 14, light: 'clear', notices: true, distanceFt: 15, inSight: true, ...extra });
const NOTICERS = [
  noticer('ilse', 'Ilse', { passive: 16 }),
  noticer('odo', 'Odo', { passive: 11, light: 'dim', notices: false, distanceFt: 25, reasons: ['Rain'] }),
  noticer('mule', 'Mule', { passive: null, light: 'dark', notices: null, distanceFt: 40, inSight: false }),
];

// The card's rings are the noticers' tokens on the map.
function Notices() {
  useEffect(() => {
    useGameStore.setState({ tokens: Object.fromEntries(NOTICERS.map((n) => [n.tokenId, token(n.tokenId, n.name, 1, 1, { type: TokenType.PLAYER, disposition: TokenDisposition.FRIENDLY })])) });
  }, []);
  return (
    <>
      <div className="w-88 max-w-full"><DoorNoticeCard findDc={15} characters={NOTICERS} onClose={noop} /></div>
      <div className="w-88 max-w-full"><DoorNoticeCard findDc={15} characters={[NOTICERS[0]]} unasked onClose={noop} /></div>
      <div className="w-88 max-w-full"><DoorNoticeCard findDc={null} characters={[]} onClose={noop} /></div>
    </>
  );
}

// ── Fog ──
const CLOUD: AreaOutline[] = [{ kind: 'circle', centre: { x: 225, y: 175 }, radius: 75 }];
const LIGHT = { id: 'lamp', x: 325, y: 75, brightRadius: 1, dimRadius: 2, color: '#ffcc66', enabled: true };
const fogFrom = (viewer: Token) => (ctx: CanvasRenderingContext2D, viewport: Viewport) => {
  const holder = (): CanvasHolder => ({ current: null });
  const vision = computeVisionState([viewer], [LIGHT], [], viewport, { globalIllumination: true });
  drawDynamicLighting(ctx, {
    myTokens: [viewer], enabledLights: [LIGHT], ...vision, globalIllumination: true, fog: CLOUD,
    lightingCanvas: holder(), coverageCanvas: holder(), lightCanvas: holder(), explored: null, terrainCanvas: null, edgeCanvas: holder(), blurCanvas: holder(), wideCanvas: holder(), memoryCanvas: holder(), dpr: 1, compositeCache: { current: null },
  }, viewport);
};
const outside = fogFrom(token('ilse', 'Ilse', 1, 2));
const inside = fogFrom(token('ilse', 'Ilse', 4, 4));
const blindsight = fogFrom(token('bat', 'Bat', 1, 2, { blindsightRadius: 4 } as Partial<Token>));

// ── Objects ──
function ObjectSample({ start }: { start: Partial<Token> }) {
  const [door, setDoor] = useState(token('door', 'Iron door', 2, 2, { type: TokenType.OBJECT, ...start }));
  return <div className="w-full max-w-[25rem] rounded-xl bg-surface p-4"><ObjectFold token={door} feetPerSquare={5} save={(changes: UpdateTokenRequest) => setDoor((d) => ({ ...d, ...changes }) as Token)} /></div>;
}

// ── Scene ──
type Scene = NonNullable<CampaignMap['sceneConditions']>;
const RAIN: Scene = [{ id: 'rain', label: 'Heavy rain', shown: true, effects: ['sightPerceptionDisadvantage', 'hearingPerceptionDisadvantage'] }];
const SEVERAL: Scene = [...RAIN, { id: 'wind', label: 'Strong wind', effects: ['rangedDisadvantage'] }, { id: 'secret', label: 'Cursed ground', shown: false, effects: [] }];
const SceneBar = ({ scene, note }: { scene: Scene; note: string }) => (
  <div className="flex w-full max-w-[25rem] flex-col gap-2">
    <div className="@container flex h-13 items-center rounded-xl bg-surface px-4"><span className="text-base text-ink">Old road</span><span className="ml-auto flex items-center"><SceneLine conditions={scene} /></span></div>
    <p className="text-sm text-ink-muted">{note}</p>
  </div>
);

// ── Drag ──
const ACTIONS = new Proxy({}, { get: () => noop }) as TokenMenuActions;
const GRAPPLER = token('ilse', 'Ilse', 1, 2, { type: TokenType.PLAYER });
const dragMenu = (takesAlong: boolean) => tokenMenuItems(GRAPPLER, {
  role: CampaignRole.PLAYER, mayViewSheet: true, mayRoll: true, mayGrantTemporaryHp: false, mayRotate: true, mayRaise: true, takesAlong, mapId: 'dev', maps: [], busy: { crossing: false, moving: false }, actions: ACTIONS,
});
const dragPath = (ctx: CanvasRenderingContext2D, viewport: Viewport) => drawMovePath(ctx, { from: { x: 1, y: 3 }, to: { x: 5, y: 3 }, rules: { feetPerSquare: 10, difficult: new Set() }, movedFt: 0, budgetFt: 30 }, viewport);

const STATES: Record<string, () => ReactNode> = {
  doors: () => <Doors />,
  notice: () => <Notices />,
  scene: () => <><SceneBar scene={RAIN} note="One condition" /><SceneBar scene={SEVERAL} note="Two shown, one the DM keeps" /></>,
  object: () => <><ObjectSample start={{ object: { substance: 'iron', sturdiness: 'resilient', damageThreshold: 10, breakDc: 25 }, hp: { current: 18, max: 18, temp: 0 } }} /><ObjectSample start={{}} /></>,
  fog: () => <><Stage label="From outside the cloud" draw={outside} /><Stage label="From inside it" draw={inside} /><Stage label="By blindsight, 20 ft" draw={blindsight} /></>,
  drag: () => <>
    <div className="glass-panel flex w-72 flex-col border border-float-edge py-1 shadow-lg"><MapMenuRows items={dragMenu(true)} onClose={noop} /></div>
    <div className="w-88 max-w-full rounded-xl bg-surface"><SheetMenuRows items={dragMenu(false)} onClose={noop} /></div>
    <Stage label="The path at double cost" draw={dragPath} />
  </>,
};

export default function MapScreens({ state }: { state: string }) {
  return (
    <main className="min-h-page bg-canvas p-4 text-ink">
      <h1 className="mb-4 text-xl font-semibold">Map (dev): {state}</h1>
      <div className="flex flex-wrap items-start gap-6">{STATES[state]?.()}</div>
    </main>
  );
}
