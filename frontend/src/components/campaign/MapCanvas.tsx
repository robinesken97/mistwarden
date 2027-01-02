// Modified for Mistwarden on 2026-11-24: Player Preview controls in theme colours with line icons;
// the zoom readout at the toolbar's text size.
// ============================================
// Map Canvas Component
// HTML Canvas-based map viewer with zoom/pan controls
// ============================================

import Button from '@/components/ui/Button';
import type { TypedRoll } from '@/types';
import { hitDieSpendAtTable } from '@/utils/hitDice';
import { useEffect, useEffectEvent, useId, useLayoutEffect, useRef, useState, useCallback, useMemo, type ReactNode } from 'react';
import { ZoomIn, ZoomOut, Maximize2, Grid3x3, Ghost, Ruler, Target, MapPin, Pencil, Paintbrush, Eye, EyeOff, Layers, ScanEye, ChevronRight, Dices, RotateCcw, RotateCw, Trash2, Ellipsis, SquareDashedMousePointer, Sparkles, type LucideIcon, ChevronLeft, CloudFog, House, BrickWall, Lightbulb, Mountain, Footprints } from 'lucide-react';
import { createPortal } from 'react-dom';
import { useTableChrome } from '@/stores/tableChromeStore';
import { useAtmosphereStore } from '@/stores/atmosphereStore';
import TopBarMenu, { MenuChoice, MenuHeading, MenuRow, MenuSeparator } from './TopBarMenu';
import { MapRail, RailCell, RailHint, RailPopover, useRailFold, useRailSlide, RailSlide, useRailHint } from './map/MapRail';
import { TokenActionBar, type BarAction } from './map/TokenActionBar';
import { railColumnHeight, railRoom, railTwoColumns, railWidth } from './map/railLayout';
import { useCampaign } from '@/contexts/CampaignContext';
import { useWebSocket } from '@/contexts/WebSocketContext';
import { useAuth } from '@/contexts/AuthContext';
import { campaignHasCharacter as campaignHasTokenCharacter, canRollTokenCharacter } from '@/utils/tokenCharacter';
import { tokenTemporaryHp, type TemporaryHpTarget } from '@/utils/temporaryHp';
import { tokenRollFields, useTableRoll } from '@/hooks/useTableRoll';
import { useGameStore, useTokenList, useCurrentTurnTokenId, useMapPeekTokenId, useCharacterHp, useSelectedTokenId, useSelectedTokenIds, useCharacterIcons } from '@/stores/gameStore';
import { tokenIcon, useTokenSymbolSprites } from '@/components/campaign/map/tokenSymbols';
import { hpNumbersShown, NAME_PLATE_HEIGHT, tokenNameMode, TOKEN_NAMES_EVENT, type MapBox } from '@/components/campaign/map/namePlates';
import { useMapControls, wholeMapFit } from '@/hooks/useMapControls';
import { useReducedMotion } from '@/hooks/useReducedMotion';
import { useCoarsePointer } from '@/hooks/useMediaQuery';
import type {
  Token,
  TokenMoveStartEvent,
  TokenMoveEvent,
  TokenMoveEndEvent,
  TokenMovedEvent,
  CampaignMap,
  Position,
  Size,
  SpiritLayerToggledBroadcast,
  SpiritLayerTokenToggledBroadcast,
  VibeUpdatedBroadcast,
  MapPingedBroadcast,
} from '@/types';
import { GameSystem, TokenLayer, TokenType } from '@/types';
import type { WallSegment, FogState, LightSource } from '@/types/walls';
import {
  drawMapImage,
  drawSpiritLayer,
  drawGrid,
  drawFog,
  clipOutFog, punchOutFog,
  drawTokens,
  drawCoverage,
  compositeHolds,
  drawAllDark,
  drawDynamicLighting,
  releaseMoving,
  drawLightIcons,
  drawWalls,
  drawWallDrawOverlay,
  drawSplitPreview,
  drawEraseOverlay,
  drawBrushOverlay,
  drawPolygonOverlay,
  drawRuler,
  drawAoEOverlay,
  drawWallSelection,
  drawFogSelection,
  drawPings,
  PING_DURATION_MS,
  drawDrawings,
  drawDrawingPreviews,
  drawMarkupLayer,
  createDrawingCache,
  type ActivePing,
  type LightingComposite,
  type LightingDrawState,
  type Viewport,
  gridFrame,
  gridLookOf,
  viewportGrid,
  viewportFrame,
} from './map/layers';
import { moveFlames, placeFlames } from './map/layers/fireGlow';
import { createVisionCache, sightTokens, wholeMapSight } from './map/vision';
import { pickTokenAt, pickMovableTokenAt, blockingTokensAt, isTokenDowned, visibleTokenHp, isTokenVisibleTo, tokenCoversCell } from './map/tokenHitTest';
import { mountActsAlone, mountCandidates, rideToTakeBack, keepCoupledOnMap, shiftFollowers, coupledIds } from './map/mounts';
import { groupLanding, tokensInBox } from './map/tokenGroup';
import { rectFromDrag, type SelectionRect } from './map/mapSelection';
import { cachedTokenImage, glideCentre, TOKEN_RINGS_CLEARANCE } from './map/layers/drawTokens';
import { revealedSetFromFogState } from './map/fogSelection';
import { createMemoryPainter, exploredPartsFromCoverage, type MemoryPicture } from './map/exploration';
import { holdsMark } from './map/canvasMark';
import { memoryFrame, newParts, partRaster, runsOf } from '@/utils/exploredParts';
import { explorationReports, cellsInParts, CELL_LIST_BYTES } from './map/fogSends';
import { createFogHistory, fogChanges } from './map/fogHistory';
import { useFogTool } from './map/tools/useFogTool';
import { useLightTool } from './map/tools/useLightTool';
import { useMeasureTools } from './map/tools/useMeasureTools';
import { useDoorTool } from './map/tools/useDoorTool';
import { useDifficultTool } from './map/tools/useDifficultTool';
import { useWallTool } from './map/tools/useWallTool';
import { useDrawTool, DEFAULT_DRAW_SETTINGS, type DrawSettings, type DrawToolKind } from './map/tools/useDrawTool';
import type { MapTool, PointerAt } from './map/tools/types';
import { usePaintSurface, type PaintedPicture } from './map/paint/usePaintSurface';
import { usePaintGuards } from './map/paint/usePaintGuards';
import { rememberPictureAsset, useMapPictureKind } from './map/paint/mapPicture';
import { drawPaintPreview } from './map/paint/paintShapes';
import { releaseCanvas } from './map/paint/blankPicture';
import { draftTime, dropDrafts, paintDraftStore } from './map/paint/paintDrafts';
import { mapInputOwner } from './map/inputOwner';
import { useChoiceOn, useTargetTool, type TargetDrawn } from './map/useTargetTool';
import { escapeTargets, placeTargetArea, useTargets, cancelTargets } from '@/stores/targetStore';
import { usePaintStore } from '@/stores/paintStore';
import { useCombatEvents } from '@/stores/combatEventsStore';
import { buttonBit, clickRoom, createClickCounter, fromMouseEvent, fromPointerEvent, CLICK_COUNT_PX, DOUBLE_TAP_PX, PEN_ERASER_BUTTON, type MapPointer, type PointerKind } from './map/mapPointer';
import { createGestureRecognizer, TAP_SLOP_PX, type Gesture } from './map/gestures';
import { createClickSwallow } from './map/clickSwallow';
import {
  previewOwnFor, previewControlsFor, previewRevealsFor, previewMemoryUser, previewOptions, reconcilePreviewSelection, previewPlane,
  encodePreviewSelection, decodePreviewSelection, resolvePreviewSelection, followStepTokens, type PreviewSelection,
  type PreviewPlane, type PreviewSheets, previewTokens, tokensShownInPreview,
  previewHp,
  spiritToolsOffered,
} from './map/previewSelection';
import { useExploredMemory } from './map/useExploredMemory';
import { useFogStateRequest } from './map/useFogStateRequest';
import { useWallLightRequest } from './map/useWallLightRequest';
import { useMapDrawings } from './map/useMapDrawings';
import { useMapAreas } from './map/useMapAreas';
import { castAreas, elementByName, liesUnderFog, shownInPreview } from './map/castAreas';
import { areaLook, areasAnimate, areasInView, type AreaSpell, drawAreaMoveTarget, drawAreas, forgetOutlines, outlinesLeft, overlayTickMs, plateSides, type DotToken, onGround } from './map/layers/drawAreas';
import AreaSpellList from './map/AreaSpellList';
import type { SpellSummary } from '@/types/spells';
import { durationInBrief } from '@/utils/spells';
import { areasChanged, createAreaFxCache } from './map/layers/drawAreaFx';
import { aimAngle, areaBounds, areaDifficultCells, areaHitFor, areaHitsToken, areaIsMagical, areaMovementCosts, areaPath, goesRoundCorners, areaWalls, makesDifficult, placedAreaPath, pointInArea, tokensInPlacedArea, type AreaFrame } from './map/aoeGeometry';
import { animateAreas, ANIMATE_AREAS_EVENT } from './map/areaAnimation';
import { AREA_SHOW_EVENT, areaDrawn, areaShow as areaShowHere } from './map/areaDisplay';
import { isLightPicture } from './map/mapLuma';
import { useAreasOnScreen } from './map/areasOnScreen';
import SpellAreaCard, { useAreaChoices } from './map/SpellAreaCard';
import { PLACE_SPELL_AREA_EVENT, PLACE_TELEPORT_EVENT, type PlacedTeleport, type SpellAoE } from '@/utils/spells';
import { AREA_LIMITS } from '@/constants/areaLimits';
import type { AoEAnchor } from './map/layers';
import { labelFontSize } from './map/drawingGeometry';
import { DRAWING_LIMITS } from '@/constants/drawingLimits';
import { releaseHeldToken, carriedSquare, carriedDistance, heldDrawnAt, carryOffset, carrySnaps, type Carrier } from './map/tokenHold';
import { gridDistanceLabel } from '@/utils/geometry';
import type { DoorViewer } from './map/doorAccess';
import { fogCellIndex, fogColAt, fogOrigin, fogRowAt, mapPxToGridPoint } from './map/coords';
import { tokenFogCell } from '@/utils/tokenFog';
import { isTypingInto } from './map/typingTarget';
import { keyBelongsToMap, mapKeyAction, createRepeatPacer, ARROW_REPEAT_MS, MAP_KEYS_HINT, RAIL_TOOL_KEYS, toolKeyBelongsToMap, type RailTool } from './map/keyboard';
import { selectableTokens, nextSelectedId, squareFromArrow, panToKeepInView, keepInViewMargin, settleArrowEcho, type ArrowKey, type StepDirection } from './map/selection';
import { cellCentre, isHexGrid, tokenCentre, type GridFrame } from '@/utils/tokenCentre';
import { wallSteps, difficultCellSet, isFreeArea, movementRule, type FreeGround } from '@/utils/movementCost';
import { createOwnEdits } from './map/ownEdits';
import mapService from '@/services/map.service';
import { isHexColor, isSafeVibeFilter, parseSpiritStyle } from '@/utils/styleAllowlists';
import { isSeenToken, carriedLightCounts, sensesOf, type Viewer, type Lit, type InsideFn } from '@/utils/visibilityRule';
import { lightOfHidden, pageSides } from '@/utils/tokenSides';
import { areaLights, darknessOutlines, fogAreas, sightTest } from '@/utils/areaGeometry';
import { wallForPlayers } from '@/utils/doorLocks';
import { burningSideArea, isBurningSide } from './map/spellWalls';
import { trapDoors } from './map/trapRules';
import { tokenLightAreas } from './map/spellLights';
import type { NewArea } from '@/types/areas';
import { blocksSight, insidePolygon } from '@/utils/raycasting';

/** A player's revealed set before the server has answered: nothing revealed. */
const EMPTY_REVEALED: ReadonlySet<number> & Set<number> = new Set<number>();
import { useTokenAnimation, useFogRevealAnimation, useCanvasTicker, pulsePhaseAt } from './map/useMapAnimations';
import { playerColor } from '@/utils/playerColor';
import { characterTokenRequest, readCharacterTokenDrag } from '@/utils/characterTokenDrag';
import { controlsToken } from '@/utils/tokenOwnership';
import { ROTATION_STEP, turned } from '@/utils/tokenRotation';
import { createTokenTurns } from './map/tokenTurns';
import { cn } from '@/utils/cn';
import { tokenMenuHasItems, tokenMenuItems, type TokenMenuActions, type TokenMenuView } from './map/tokenMenuItems';
import { doorMenuItems, type DoorMenuContext } from './map/doorMenuItems';
import { useMapCentre } from './map/placeSpot';
import { saveSceneLighting, type SceneLightingProps } from './map/SceneLighting';
import { useLightEdits } from './map/useLightEdits';
import { GRID_SWATCHES, GRID_WIDTHS, placeFreelyShown, RULER_COLOURS, shownRailCard, type MapControlsActions, type RailCardKey } from './map/mapControlItems';
import { BesideRail, Binary, CardTabs, ColourGrid, GroupHeading, RAIL_CARD_REM, RailCard, Seg, Slider } from './map/cardParts';
import { Hint } from '@/components/ui/Block';
import { tokenCopyRequest, trueToken, ownLook, trueTokenSize, clampTokenPosition, copyController, mayPlaceFreely, snapStepOf } from '@/utils/tokenCopy';
import { apiErrorMessage, errorSummary } from '@/utils/errors';
import { useRenderLoop, type MapLayer } from './map/useRenderLoop';
import { applyViewport, clearLayer, drawSaved, effectiveDpr, resetLayer } from './map/layerCanvas';
import { useMovingView } from './map/useMovingView';
import { useOverlayGuard } from './map/useOverlayGuard';
import api from '@/services/api';
import { openSheet } from '@/stores/openSheetStore';
import CharacterRollPicker from '@/components/campaign/CharacterRollPicker';
import NpcRollPicker from '@/components/campaign/NpcRollPicker';
import RemoveTokenDialog from '@/components/campaign/RemoveTokenDialog';
import TemporaryHpDialog from '@/components/campaign/TemporaryHpDialog';
import PushDialog from './map/PushDialog';
import { useCreatureActions } from './map/useCreatureActions';
import { useDoorNotices } from './map/DoorNotices';
import { grapplesOf, slowedGrapplers } from './map/grapples';
import type { ForcedMoveRequest } from '@/types/movement';
import { tokenDisplayName, tokenPublicName, characterRollPublicName } from '@/utils/tokenDisplayName';
import type { DamageRollPart } from '@/utils/rules/effects/damageParts';
import type { RollTerm } from '@/utils/rules/effects/rollTerms';
import { creatureRollTerms } from '@/components/campaign/npc-stat-blocks/statBlockProficiency';
import { setTokenFlag } from '@/utils/tokenFlags';
import WeatherLayer from '@/components/campaign/map/weather/WeatherLayer';
import { areaOnScreen, ShelterControls, ShelterOutlines } from '@/components/campaign/ShelterControls';
import { EDIT_SHELTERS_EVENT, useShelterTool } from './map/tools/useShelterTool';
import { useSheltersFromWalls } from './map/tools/useSheltersFromWalls';
import { useWeatherStore } from '@/stores/weatherStore';
import { useUndo, type ToolHistory } from '@/stores/undoStore';
import { hasWeather, type Box } from '@/utils/weather';
import GmFogControls, { type FogToolMode } from '@/components/campaign/GmFogControls';
import GmTerrainControls from '@/components/campaign/GmTerrainControls';
import type { FogShape } from '@/components/campaign/map/tools/useFogTool';
import { fogMistMode, FOG_MIST_EVENT } from '@/components/campaign/DiceOverlay';
import { THEME_EVENT } from '@/themes';
import { heldLightSquares, lightsFollowDrag, LIGHTS_FOLLOW_EVENT } from './map/lightsFollow';
import { gmFogTint, gmHiddenTokensShown, gmLightingPreview, gmMarkersShown, GM_VIEW_EVENT, setGmFogTint, setGmHiddenTokensShown, setGmLightingPreview, setGmMarkersShown } from './map/gmView';
import GmWallControls, { type WallToolMode } from '@/components/campaign/GmWallControls';
import GmLightControls, { type LightToolMode } from '@/components/campaign/GmLightControls';
import GmToolPanelContainer from '@/components/campaign/GmToolPanelContainer';
import DrawControls, { TOOLS, type DrawControlsProps, type MemberDrawings } from '@/components/campaign/DrawControls';
import SpiritLayerControls from '@/components/campaign/SpiritLayerControls';
import EditMapModal from '@/components/campaign/EditMapModal';
import PaintControls from '@/components/campaign/PaintControls';
import { PaintLeaveQuestion, PaintLeftoverQuestion, PaintSaveQuestion } from '@/components/campaign/PaintQuestions';
import { extractAssetId } from '@/utils/assetUrl';
import { pictureOnScreen } from '@/utils/periodPicture';
import { effectiveGlobalIllumination, lightsDecidingPeriod } from '@/utils/lightsDecide';
import { preparingHoldsBack } from '@/components/campaign/PreparingBanner';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import { canDraw, canEraseDrawing, drawingSentTo } from '@/utils/drawingRules';
import TokenDetailsCard from '@/components/campaign/TokenDetailsCard';
import ActiveEffectsCard from './map/ActiveEffectsCard';
// p08 move-tele: the measured path's costs, difficult terrain, the Teleport card.
import { useMovePath, useTurnMovement } from './map/movementBudget';
import { drawMovePath, pastBudget, planMovePath } from './map/layers/drawMovePath';
import { drawBrushSquare, drawDifficult } from './map/layers/drawDifficult';
import { drawTeleport } from './map/layers/drawTeleport';
import { useTeleport } from './map/useTeleport';
import { untilStill } from './map/untilStill';
import { useTravelRoute } from './map/useTravelRoute';
import TravelCard, { TRAVEL_CARD_REM } from './map/TravelCard';
import { drawTravel, drawTravelTip, moonAt, nightMarks, travelRingAt, type NightMark } from './map/layers/drawTravel';
import { hoursWords, isTravelMap, milesWords, partyAside } from '@/utils/travelRoute';
import { gameDateOf } from '@/utils/calendar';
import TeleportCard from './map/TeleportCard';
import { useSummon } from './map/useSummon';
import { drawSummon } from './map/layers/drawSummon';
import SummonBar from './map/SummonBar';
import SummonWindow from './map/SummonWindow';
import { PLACE_CREATURES_EVENT, type SummonCast } from '@/utils/summoning';
import { SymbolGlyph } from './OptionIcon';
import teleportSymbol from '@/assets/library-icons/glyph-teleport.svg?url';
import { useAreaMove } from './map/useAreaMove';
import { AreaCardFloat } from './map/AreaCard';
import { TrapSenseNotice } from './map/TrapNotices';
import { tableRulesOf } from '@/utils/rules/tableRules';
import TokenResizeHandle from './map/TokenResizeHandle';
import ApplyEffectDialog from './ApplyEffectDialog';
import LastingChangeDialog from './LastingChangeDialog';
import StatBlockCards from './map/StatBlockCards';
import CreatureBar from './map/creature/CreatureBar';
import { tokenPressOpens } from './map/tokenPress';
import { useStatBlockCards } from './map/statCardSlots';
import { resizeUpdate } from './map/tokenResize';
import MapMenuRows, { MAP_MENU_BOX } from '@/components/campaign/MapMenuRows';
import { findCommand, flipOntoScreen, moveFocus } from '@/components/ui/menu';
import { useByContent } from '@/hooks/useByContent';
import { useWallHistory } from '@/hooks/useWallHistory';
import Toast, { useToast } from '@/components/Toast';
import FloatingLayer from '@/components/ui/FloatingLayer';
import TitleTile from '@/components/ui/TitleTile';
import { isPhoneLayout, useCompactLayout, useTableLayout } from '@/contexts/LayoutContext';
import ActionSheet, { headedMenu, type SheetEdge } from '@/components/campaign/compact/ActionSheet';
import { PartsLine } from '@/components/ui/TermParts';
import { TokenSheetPicture, tokenSheetLine } from '@/components/campaign/compact/tokenSheetHeader';
import { anyMenuShown, menuOpened, menuShown, whenMenuOpens } from '@/components/ui/openMenus';
import '@/styles/spirit-effects.css';
import { mapImageState, pictureFor, PICTURE_DECODE_WAIT_MS, type LoadedPicture } from './map/mapImageState';
import { CLIMB_SETTLED_MS, clearClimb, clearOwnClimbs, FIRST_LEVEL, hasLevels, holdsLittle, markClimb, nextLevel, pictureAddress, pictureLevels, type PictureLevel } from './map/mapPictureLevel';
import { useTokenImages } from './map/useTokenImages';
import { useAssetFramings, framingFor } from '@/hooks/useAssetFraming';
import { useTopBand, useMeasuredHeight, BAND_GAP } from './map/toolbarLayout';
import { TOUR_OWN_VIEW_EVENT } from './tour/tourSteps';
import { boundsOf, openBeside, openRect, partFit } from './map/mapCover';
import { ABOVE_PHONE_TABS_CLASS, CARD_COLUMN, TABLE_CARD } from '@/constants/layout';
import { playedGameSystem } from '@/constants/game-systems';
import { TITLE_FACE } from '@/components/ui/PanelHeader';
import { playsSheet, useStandIns } from '@/utils/standIns';

/**
 * The time, for the move throttle and the arrow keys' pace, which run in
 * event handlers. shortcut: React's purity lint reads those two as render
 * code in some runs of the whole project (not in a run of this file alone);
 * through this function it does not. Drop it once the lint is stable.
 */
const handlerClock = () => Date.now();

/** Returns the accent color for the spirit layer style string. Used for spirit token ring. */
function getSpiritAccentColor(style: string | null | undefined): string {
  const { effect, customColor } = parseSpiritStyle(style);
  if (customColor) return customColor;
  if (effect === 'ethereal') return '#c8deff';
  if (effect === 'shadow') return '#9b6dcc';
  if (effect === 'dream') return '#d4a0f0';
  return '#9370DB'; // wispy default = spirit-purple
}

/** What the ruler says to a player with no token of theirs on the map. */
const RULER_NEEDS_TOKEN = 'Place your character token on the map to use the ruler.';
/** Snapping as two segments, the grid first. */
const GRID_OR_OFF = [{ value: true, label: 'Grid' }, { value: false, label: 'Off' }];

/**
 * What a lit map says to a player who controls no token on the plane they
 * are looking at, and so sees nothing. Said from their side alone: nothing
 * in it tells whether anyone else's tokens are there.
 */
const NO_TOKEN_TO_SEE_THROUGH = {
  material: 'You have no token on this scene to see through. Ask your DM for one.',
  spirit: 'You have no token on the spirit layer to see through. Ask your DM for one.',
} as const satisfies Record<PreviewPlane, string>;

/** How a note at the foot of the map looks: the ruler's, and the one saying there is no token to see through. */
const MAP_NOTE = 'bg-black/60 text-white text-xs px-3 py-1.5 rounded-full text-center';

/**
 * The compact layout's dock at the foot of the map: its floating rows keep
 * 8 pixels from either side, or clear of a phone's notch.
 */
const DOCK_ROW = 'pl-[max(0.5rem,env(safe-area-inset-left))] pr-[max(0.5rem,env(safe-area-inset-right))]';

/** The screen's pixel ratio; 1 where there is no window to ask. */
function readDeviceRatio(): number {
  return typeof window === 'undefined' ? 1 : window.devicePixelRatio;
}

/** The GM's editing tool, from the wall, fog or light panel or the top bar's weather. */
type GmTool =
  | { kind: 'wall'; mode: NonNullable<WallToolMode> }
  | { kind: 'fog'; mode: NonNullable<FogToolMode> }
  | { kind: 'light'; mode: NonNullable<LightToolMode> }
  /** The areas no weather falls inside, from the top bar's weather. */
  | { kind: 'shelter' };

/** A popover menu kept this far from the window's edges, in px, and scrolling inside them. */
const MENU_EDGE = 8;
const SCROLLS = 'max-h-[calc(100dvh-1rem)] overflow-y-auto overscroll-contain';

interface MapCanvasProps {
  onEditToken?: (token: Token) => void;
  /** The ? key: the page shows the keyboard shortcuts window, which it holds. */
  onShowShortcuts?: () => void;
}

/** A held arrow moves a group at most once in this many milliseconds per token in it. */
const GROUP_ARROW_MS_PER_TOKEN = 40;

/** How long after an attack is pressed the bar for its target may still be coming up, in place of a sheet that closes. */
const AIM_SETTLE_MS = 600;
/** Whether the pointer is on one of the table's floating cards (`data-table-card`). */
const onTableCard = (target: EventTarget | null) => target instanceof Element && !!target.closest('[data-table-card]');

/** No walls: the Select tool's box is drawn by the wall selection's drawing. */
const NO_WALL_IDS: ReadonlySet<string> = new Set();
/** One empty list for good: a new one at each render would draw the overlay again. */
const NO_TOKENS: Token[] = [];
/** The View menu's Look through groups that open in the list's place. */
const LOOK_GROUPS = {
  players: { label: 'Players', help: 'Each as their own screen shows it.' },
  tokens: { label: 'Tokens', help: 'Through one token’s eyes.' },
};

export default function MapCanvas({ onEditToken, onShowShortcuts }: MapCanvasProps) {
  // `currentMap` here is the map this page shows (viewedMap): the table's,
  // or one the GM is preparing. Every emit, request and filter below is for
  // it; the table's own map is the context's to follow (receiveTableMap).
  const { viewedMap: currentMap, isPreparing, refreshCurrentMap, receiveTableMap, updateMap, upsertCampaignMap, registerViewedMapGuard, openToPrepare, userRole, campaign, updateCampaignSpiritLayer, gmViewBothPlanes, playerSpiritVisible, setPlayerSpiritVisible, activeVibeEffect, updateVibe } = useCampaign();
  // A mood in force (the server's now-playing state) brings its own tint, drawn instead of the vibe's.
  const moodHue = useAtmosphereStore((s) => s.nowPlaying?.mood?.hue ?? null);
  const characterHpCache = useCharacterHp();
  // Live token state comes from the game store, not the campaign context —
  // socket handlers write there directly (outside React), and this
  // subscription is what re-renders the canvas per token change.
  const storeTokens = useTokenList();
  const heldAt = useGameStore((s) => s.heldAt);
  // Whose turn it is, for the active-combatant ring. Narrow selector: this
  // changes on turn advance only, not when a combatant's HP ticks.
  const currentTurnTokenId = useCurrentTurnTokenId();
  // Token being pointed at from the initiative tracker. Null while the map is
  // the one pointing — the blue hover outline already marks that case.
  const peekTokenId = useMapPeekTokenId();
  // The token this page has selected, which the keyboard acts on.
  const selectedTokenId = useSelectedTokenId();
  // Every selected token, the primary among them (the Select tool, Shift-click).
  const selectedTokenIds = useSelectedTokenIds();
  const selectedIdSet = useMemo(() => new Set(selectedTokenIds), [selectedTokenIds]);
  // Open stat block cards keep the rail's hint away (map/StatBlockCards.tsx).
  const statCards = useStatBlockCards((s) => s.cards.length);
  const statCardsOpen = statCards > 0;
  const prefersReducedMotion = useReducedMotion();
  // joinedEpoch is 0 until this connection has authenticated into the campaign,
  // and a new number after each rejoin. Anything that asks the server for map
  // state watches it, because a request sent before the campaign is joined is
  // dropped unanswered.
  const { socket, joinedEpoch } = useWebSocket();
  const tableRoll = useTableRoll(socket);
  const { user } = useAuth();
  const isGM = userRole === 'GM';
  /** GM "Preview player view" toggle — when true, GM sees lighting as players do. */
  const [gmPreviewPlayerView, setGmPreviewPlayerView] = useState(false);
  const [previewSelection, setPreviewSelection] = useState<PreviewSelection | null>(null);
  // The View menu's Players or Tokens, open in the list's place.
  const [lookGroup, setLookGroup] = useState<'players' | 'tokens' | null>(null);
  // Mistwarden: the GM's own view's switches, on this device (map/gmView.ts).
  const [gmFogTintOn, setGmFogTintOn] = useState(gmFogTint);
  const [gmHiddenShown, setGmHiddenShown] = useState(gmHiddenTokensShown);
  // Hidden tokens off, in the GM's own view: every token list below (drawn,
  // picked, selected) is without them. A preview has its own rule.
  const hideHiddenTokens = isGM && !gmHiddenShown && !(gmPreviewPlayerView && previewSelection !== null && !isPreparing);
  const tokens = useMemo(() => (hideHiddenTokens ? storeTokens.filter((t) => t.visible) : storeTokens), [hideHiddenTokens, storeTokens]);
  useEffect(() => {
    if (!hideHiddenTokens) return;
    const { selectedTokenIds: ids, selectTokens } = useGameStore.getState();
    const kept = ids.filter((id) => storeTokens.find((t) => t.id === id)?.visible !== false);
    if (kept.length !== ids.length) selectTokens(kept);
  }, [hideHiddenTokens, storeTokens]);
  // A phone's arrangement, upright or on its side (`compact` here): the token
  // and door menus are action sheets, Draw and Mapmaker are strips at the
  // map's foot, and the rail has eight cells. Below 1,024 px (`narrow`, the
  // tablet's too) the browser's Back closes what the page holds open, and on
  // a tablet or a phone upright the map starts filling the screen.
  const tableLayout = useTableLayout();
  const compact = isPhoneLayout(tableLayout);
  const narrow = useCompactLayout();
  const fillFit = tableLayout === 'phone' || tableLayout === 'tablet';
  // What lies over the map (tableChromeStore): the rail, the cards and the
  // strips stand clear of it, and the view is fitted and followed in the rest
  // (`openArea`). The canvas keeps its size, and is drawn all over.
  const mapCover = useTableChrome((st) => st.mapCover);
  const notices = useTableChrome((st) => st.notices);
  // The cards while they stand at the top (a panel held in front of them), and a notice on top of the card column.
  const stackFoot = useTableChrome((st) => st.stackFoot);
  const videoRoom = useTableChrome((st) => st.videoRoom);
  const sheetHeadRoom = useTableChrome((st) => st.sheetHead?.height ?? 0);
  const toastRoom = useTableChrome((st) => st.toastRoom);
  const sheetUp = useTableChrome((st) => st.sheetUp);
  const toolbarFoot = useTableChrome((st) => st.toolbarFoot);
  // Three stacked canvases. `canvasRef` is the TOP canvas — it
  // receives all pointer input and holds the overlay draw layer; terrain and
  // tokens sit beneath it. All three are the same size and share one world
  // transform, so their composite is pixel-identical to the old single canvas.
  // Each holds its CSS size times the screen's ratio in pixels
  // (map/layerCanvas.ts); everything else here is in CSS pixels.
  const canvasRef = useRef<HTMLCanvasElement>(null);        // overlay layer + input
  const terrainCanvasRef = useRef<HTMLCanvasElement>(null); // map image, grid, fog, spirit
  const tokenCanvasRef = useRef<HTMLCanvasElement>(null);   // tokens + drag ghost
  const flamesRef = useRef<HTMLDivElement>(null);           // flickering fire light (map/layers/fireGlow.ts)
  const containerRef = useRef<HTMLDivElement>(null);
  const layersRef = useRef<HTMLDivElement>(null);           // wraps the 3 canvases; carries the vibe filter and the keyboard focus
  // The band across the top of the map (the toolbar, and the spirit realm
  // label), measured so the panels under it can start below it.
  const topBandRef = useRef<HTMLDivElement>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const topBand = useTopBand(topBandRef, toolbarRef, containerRef);
  // A touch screen's bigger toolbar buttons (`touch-target`).
  const coarsePointer = useCoarsePointer();
  const mapHintId = useId();
  // One vision-polygon cache for this map instance.
  const visionCacheRef = useRef(createVisionCache());
  // Lazily-created AudioContext for spirit layer transition sound, closed
  // with the map so a map opened again does not leave the old one running.
  const audioCtxRef = useRef<AudioContext | null>(null);
  useEffect(() => () => {
    void audioCtxRef.current?.close().catch(() => {});
    audioCtxRef.current = null;
  }, []);

  // State
  const [showGrid, setShowGrid] = useState(true);
  const [hoverCoords, setHoverCoords] = useState<{ x: number; y: number } | null>(null);
  const [canvasSize, setCanvasSize] = useState({ width: 0, height: 0 });
  const openArea = openRect(canvasSize, mapCover);
  /** What is left of it beside the Travel card, which lies over the map (set below, where the rail's width is known). */
  const fitAreaRef = useRef(openArea);
  // For the state words over the whole map: their ground fills it, they stand in what is uncovered.
  const coverPadding = `${mapCover.top}px ${mapCover.right}px ${mapCover.bottom}px ${mapCover.left}px`;
  // The screen's pixel ratio, as the browser reports it. It changes with the
  // browser's zoom and when the window moves to a screen of another density.
  const [deviceRatio, setDeviceRatio] = useState(readDeviceRatio);
  // The ratio the canvases are drawn at: the screen's, within the limits.
  const dpr = effectiveDpr(deviceRatio, canvasSize.width, canvasSize.height);
  // The last map picture loaded, and the map and address of one that did
  // not load. The picture drawn is decided from them for the map on screen
  // (map/mapImageState.ts), so no map is drawn on another map's picture.
  // With the level it was asked at (map/mapPictureLevel.ts); `url` stays the map's own address.
  const [loadedPicture, setLoadedPicture] = useState<(LoadedPicture<HTMLImageElement> & { level: PictureLevel }) | null>(null);
  const [failedPicture, setFailedPicture] = useState<{ mapId: string; url: string } | null>(null);
  // Mistwarden, 2026-12-06: the picture the time of day shows, the map's own
  // or its night picture (utils/periodPicture.ts); loaded in the map's
  // picture's place, one at a time. Draw and Paint go by the picture on
  // screen: Paint paints the night picture at night.
  const shownUrl = pictureOnScreen(currentMap, campaign);
  // The time of day turning lets go of the other picture as a scene switch
  // does: it is not drawn while the new one loads, so it is never decoded
  // beside it. A new address for the same picture keeps it drawn, as before.
  const pairTurned = loadedPicture !== null && !!currentMap?.nightImageUrl && loadedPicture.mapId === currentMap.id
    && loadedPicture.url !== shownUrl && (loadedPicture.url === currentMap.imageUrl || loadedPicture.url === currentMap.nightImageUrl);
  const mapImage = pairTurned ? null : pictureFor(loadedPicture, currentMap && { id: currentMap.id, imageUrl: shownUrl });
  const mapImageRef = useRef(mapImage);
  mapImageRef.current = mapImage;
  const imageLoaded = mapImage !== null;
  const imageError = failedPicture !== null && failedPicture.mapId === currentMap?.id && failedPicture.url === shownUrl
    ? 'Failed to load map image.'
    : null;
  const imageState = mapImageState(currentMap, imageLoaded, imageError);
  // The picture drawn, with the address it was loaded from: while a new
  // picture for the map loads, or after it failed, the one before it.
  const shownPicture = mapImage !== null ? loadedPicture : null;
  // The night picture is drawn: it is the night, so the period's tint is not
  // drawn over it. Over the day picture, a night period's own tint stands in.
  const nightOnScreen = !!currentMap?.nightImageUrl && shownPicture?.url === currentMap.nightImageUrl;
  const tint = moodHue ? { hue: moodHue, filter: '' } : nightOnScreen ? null : activeVibeEffect;

  // Spirit layer image
  // The spirit layer picture last loaded, with the map it was loaded for:
  // another map's is never drawn (pictureFor), as with the map's picture.
  const [loadedSpirit, setLoadedSpirit] = useState<LoadedPicture<HTMLImageElement> | null>(null);
  const spiritLayerImage = pictureFor(loadedSpirit, currentMap && { id: currentMap.id, imageUrl: currentMap.spiritLayerUrl });
  // Fade-in transition state for spirit layer toggle
  const [spiritLayerOpacity, setSpiritLayerOpacity] = useState(1);

  // Token state
  // Token pictures by token id, as they load (map/useTokenImages.ts).
  const tokenImages = useTokenImages(tokens);
  // Mistwarden, 2026-12-05: how each picture sits in its circle; changes when one is reframed.
  const framingVersion = useAssetFramings(tokens.map((t) => t.imageUrl));
  // Mistwarden, 2026-11-27: the symbols tokens with no picture are drawn with.
  const classIcons = useCharacterIcons();
  const symbolSprites = useTokenSymbolSprites(tokens.filter((t) => !t.imageUrl).map((t) => tokenIcon(t, classIcons)));
  const [draggedToken, setDraggedToken] = useState<Token | null>(null);
  const [dragOffset, setDragOffset] = useState<{ x: number; y: number } | null>(null);
  /**
   * The square under the pointer carrying the held token, while one does: a
   * mouse or a hovering pen over the map, or a finger dragging it. Null for
   * a token a finger tapped up and lifted from, which is drawn on its own
   * square (map/tokenHold.ts).
   */
  const [carrierSquare, setCarrierSquare] = useState<Position | null>(null);
  /**
   * A finger's drag that carries a token, from its down to its lift: which
   * token, and the square of it the finger took it by. A ref, since the
   * drag's down and first move arrive in one event.
   */
  const carryRef = useRef<{ tokenId: string; offset: Position; pointOffset: Position; group?: readonly string[] | null } | null>(null);
  /**
   * The selected tokens a drag of one of them carries with it, the dragged
   * one among them, while it does; null for a token carried alone.
   */
  const [carriedGroup, setCarriedGroup] = useState<readonly string[] | null>(null);
  /** The Select tool is on: a drag on empty ground draws a box that selects the tokens in it. */
  const [selecting, setSelecting] = useState(false);
  /** The Select tool's box being dragged, in map pixels, for the overlay. */
  const [tokenBox, setTokenBox] = useState<SelectionRect | null>(null);
  /** Where that box began and where it has reached, and whether it adds to the selection (Shift). */
  const tokenBoxRef = useRef<{ from: Position; to: Position; additive: boolean } | null>(null);
  /**
   * The point of the held token the pointer took it by, in grid squares
   * from its position: what a token placed freely keeps under the pointer.
   */
  const dragPointOffsetRef = useRef<Position>({ x: 0, y: 0 });
  /** Where the pointer carries the held token while it is placed freely (map/tokenHold.ts Carrier.free), or null. */
  const [freeCarry, setFreeCarry] = useState<Carrier['free']>(null);
  /** The GM's Place freely button: on a map whose tokens snap, the GM's moves stop between squares, as with Alt held. */
  const [placeFreely, setPlaceFreely] = useState(false);
  /**
   * The held token's id as of now, not as of the last render: a pen landing
   * during a finger's carry puts the token back and then presses, in one
   * event, and that press must not put down a token no longer held.
   */
  const heldIdRef = useRef<string | null>(null);
  /**
   * Whether the hold offers Put back: a token a finger tapped up or a pen
   * took, which no leave of the map and maybe no Esc key puts back. A
   * mouse's hold goes back as it leaves the map, and a finger's drag puts
   * its token down as it lifts.
   */
  /** A finger is carrying the held token, which its lift puts down: Put back waits until it is held still. */
  /** The Ping button has been pressed: the next tap or click on the map pings it. */
  const [pingArmed, setPingArmed] = useState(false);
  /** On the compact layout: Tools is on, and the GM's tool stack shows. */
  const [toolsShown, setToolsShown] = useState(false);
  // GM tools' tab while no tool of theirs is armed (an armed tool shows its own).
  const [gmTab, setGmTab] = useState<'fog' | 'walls' | 'lights' | 'terrain' | 'spirit'>('fog');
  // Edit scene, opened at the grid from the grid popover's Grid settings.
  const [gridSettingsOpen, setGridSettingsOpen] = useState(false);
  const drawButtonRef = useRef<HTMLButtonElement>(null);
  // The wide layout's rail: which cell's popover is open, its GM tools cell,
  // the one-time hint on a touch screen, and where the top bar takes the
  // map's As player ▾ and Mapmaker (stores/tableChromeStore.ts).
  const [railPopover, setRailPopover] = useState<'grid' | 'effects' | null>(null);
  const gmToolsButtonRef = useRef<HTMLButtonElement>(null);
  const railHint = useRailHint(coarsePointer);
  const railFold = useRailFold();
  const asPlayerSlot = useTableChrome((st) => st.asPlayerSlot);
  const mapmakerSlot = useTableChrome((st) => st.mapmakerSlot);
  // The compact layout's dock at the map's foot, its height, and the height of what stays in it: the rail's columns count without the square under the pointer.
  const dockContentRef = useRef<HTMLDivElement>(null);
  const dockHeight = useMeasuredHeight(dockContentRef, compact);
  const dockStaysRef = useRef<HTMLDivElement>(null);
  const dockStays = useMeasuredHeight(dockStaysRef, compact) ?? 0;
  const [hoverToken, setHoverToken] = useState<Token | null>(null);
  /**
   * What made the last press on the map. A mouse carrying a token keeps the
   * square under the pointer in the corner, where the selected token's
   * details show otherwise.
   */
  const [lastPressKind, setLastPressKind] = useState<PointerKind | null>(null);
  /**
   * The token whose details were closed. They stay closed while it stays
   * selected, and show again for another token or on the next tap on a
   * token, the same one included: a tap is a fresh act of selecting.
   */
  const [selectionDetailsClosedFor, setSelectionDetailsClosedFor] = useState<string | null>(null);

  // Context menu state. One opened by Enter is held inside the map.
  const [contextMenu, setContextMenu] = useState<{
    token: Token;
    x: number;
    y: number;
    fromKeyboard?: boolean;
  } | null>(null);

  // Door context menu state (right-click on a door segment)
  const [doorContextMenu, setDoorContextMenu] = useState<{
    door: WallSegment;
    x: number; // viewport x
    y: number; // viewport y
    /** Opened by a press on the door, whose click is still to come. */
    pressed?: boolean;
  } | null>(null);
  const doorMenuRef = useRef<HTMLDivElement>(null);
  const [doorMenuPos, setDoorMenuPos] = useState<{ x: number; y: number } | null>(null);
  const contextMenuRef = useRef<HTMLDivElement>(null);
  const [contextMenuPos, setContextMenuPos] = useState<{ x: number; y: number } | null>(null);
  const [isMovingTokenLayer, setIsMovingTokenLayer] = useState(false);
  /** The token menu's submenu that is open, by its item's id (Move to Map…). */
  const [tokenMenuSubmenu, setTokenMenuSubmenu] = useState<string | null>(null);
  // The token menu is taller than the window: it scrolls, with any pointer.
  const [tokenMenuTall, setTokenMenuTall] = useState(false);
  /** The token whose Apply effect the menu opened. */
  const [applyingFrom, setApplyingFrom] = useState<string | null>(null);
  const [lastingFor, setLastingFor] = useState<string | null>(null);
  /**
   * Close the token menu. Focus that was in it goes back to the map, so the
   * keys keep working after a choice from the menu; focus a click has taken
   * elsewhere stays there.
   */
  const closeTokenMenu = useCallback(() => {
    const hadFocus = contextMenuRef.current?.contains(document.activeElement) ?? false;
    setContextMenu(null);
    setTokenMenuSubmenu(null);
    if (hadFocus) layersRef.current?.focus({ preventScroll: true });
  }, []);
  // The token whose Remove from Map is waiting for confirmation.
  // The tokens Remove asks about, one dialog for all: the menu's on one, the bar's on a selection.
  const [removingTokens, setRemovingTokens] = useState<Token[]>([]);
  const [isMoveToMapLoading, setIsMoveToMapLoading] = useState(false);

  // Roll picker (right-click token → Roll...). Carries the token as well as the
  // character because initiative belongs to the token on the map, not to the
  // sheet — the same character could be represented by more than one token.
  // Each picker keeps the point it opens at, so it stays there while the
  // token menu is used again.
  const [rollPicker, setRollPicker] = useState<
    { characterId: string; tokenId: string; canRollInitiative: boolean; at: { x: number; y: number } } | null
  >(null);
  const [npcRollPicker, setNpcRollPicker] = useState<{ tokenId: string; at: { x: number; y: number } } | null>(null);
  // The token whose Temporary HP... dialog is open.
  const [temporaryHpTokenId, setTemporaryHpTokenId] = useState<string | null>(null);
  // Push or pull... (D2, map/PushDialog.tsx): the token it moves.
  const [pushTokenId, setPushTokenId] = useState<string | null>(null);
  // Sense traps (map/TrapNotices.tsx): the creature that casts Find Traps; `asked` makes a second press ask again.
  const [sensing, setSensing] = useState<{ token: Token; asked: number } | null>(null);
  /**
   * Where the token menu was last opened. A roll picker its Roll... opens
   * stands there; the items themselves carry no position.
   */
  const menuPointRef = useRef({ x: 0, y: 0 });
  // Through a callback: a ref written in openMenuAt itself made the React
  // Compiler's purity rule take the handlers that reach it for render code.
  const rememberMenuPoint = useCallback((x: number, y: number) => { menuPointRef.current = { x, y }; }, []);

  // GM-only: toggle whether spirit-layer tokens are drawn on canvas
  const [gmShowSpiritTokens, setGmShowSpiritTokens] = useState(true);

  // Latest-ref to the per-layer draw dispatcher — assigned right after the
  // draw callbacks are defined below. The render loop and the animation hooks
  // call the newest closure through it.
  const drawLayerRef = useRef<(layer: MapLayer) => void>(() => {});
  const moveViewRef = useRef<(dirty: Record<MapLayer, boolean>) => boolean>(() => false);
  const { markDirty } = useRenderLoop(drawLayerRef, moveViewRef);
  // Mistwarden, 2026-11-27: this device's mist (DiceOverlay's sibling setting);
  // still under reduced motion.
  const [mist, setMist] = useState(fogMistMode);
  useEffect(() => {
    const read = () => setMist(fogMistMode());
    window.addEventListener(FOG_MIST_EVENT, read);
    return () => window.removeEventListener(FOG_MIST_EVENT, read);
  }, []);
  const mistDrifts = mist === 'mist' && !prefersReducedMotion;
  // This device's name plates (map/namePlates.ts).
  // The table's effects, for the state badges and source links on the tokens.
  const tableEffects = useGameStore((s) => s.effects);
  const [nameMode, setNameMode] = useState(tokenNameMode);
  const [hpNumbers, setHpNumbers] = useState(hpNumbersShown);
  useEffect(() => {
    const read = () => { setNameMode(tokenNameMode()); setHpNumbers(hpNumbersShown()); };
    window.addEventListener(TOKEN_NAMES_EVENT, read);
    return () => window.removeEventListener(TOKEN_NAMES_EVENT, read);
  }, []);
  // This device's choices for the GM's own view (map/gmView.ts).
  const [gmMarkers, setGmMarkers] = useState(gmMarkersShown);
  const [gmLightPreviewOn, setGmLightPreviewOn] = useState(gmLightingPreview);
  useEffect(() => {
    const read = () => { setGmMarkers(gmMarkersShown()); setGmLightPreviewOn(gmLightingPreview()); setGmFogTintOn(gmFogTint()); setGmHiddenShown(gmHiddenTokensShown()); };
    window.addEventListener(GM_VIEW_EVENT, read);
    return () => window.removeEventListener(GM_VIEW_EVENT, read);
  }, []);
  // This device's choice: carried lights drawn where a held token is (map/lightsFollow.ts).
  const [lightsFollow, setLightsFollow] = useState(lightsFollowDrag);
  useEffect(() => {
    const read = () => setLightsFollow(lightsFollowDrag());
    window.addEventListener(LIGHTS_FOLLOW_EVENT, read);
    return () => window.removeEventListener(LIGHTS_FOLLOW_EVENT, read);
  }, []);
  // This device's choice: placed spell areas move (map/areaAnimation.ts).
  const [areasMoveHere, setAreasMoveHere] = useState(animateAreas);
  useEffect(() => {
    const read = () => setAreasMoveHere(animateAreas());
    window.addEventListener(ANIMATE_AREAS_EVENT, read);
    return () => window.removeEventListener(ANIMATE_AREAS_EVENT, read);
  }, []);
  // This device's choice: which placed areas, names and zone dots are drawn (map/areaDisplay.ts).
  const [areaShow, setAreaShow] = useState(areaShowHere);
  useEffect(() => {
    const read = () => setAreaShow(areaShowHere());
    window.addEventListener(AREA_SHOW_EVENT, read);
    return () => window.removeEventListener(AREA_SHOW_EVENT, read);
  }, []);
  // The Spell area card's choices for an area placed for everyone (map/SpellAreaCard.tsx).
  const areaChoices = useAreaChoices();
  const placeAreaRef = useRef<(anchor: AoEAnchor, aim: { x: number; y: number } | null) => void>(() => {});
  // The placed area tapped, whose popover lists what it covers.
  const [selectedAreaId, setSelectedAreaId] = useState<string | null>(null);

  // An action's targets are chosen on this map (map/useTargetTool.ts).
  const choosing = useChoiceOn(currentMap?.id);
  /** The creature whose card was asked for by right click or long press while one is chosen. */
  const [lookedAt, setLookedAt] = useState<string | null>(null);
  /** Where the right button went down while creatures are chosen, until it drags: only a click opens the creature. */
  const rightClickRef = useRef<{ x: number; y: number } | null>(null);
  const dropDraggedClick = (to: { clientX: number; clientY: number }) => {
    const from = rightClickRef.current;
    if (from && Math.hypot(to.clientX - from.x, to.clientY - from.y) >= TAP_SLOP_PX) rightClickRef.current = null;
  };

  // The ruler and the AoE template (map/tools/useMeasureTools.ts).
  // Whether this member may draw now (utils/drawingRules.ts, the server's
  // rule), on a map whose picture shows: nothing is drawn on one without it.
  const mayDraw = canDraw(userRole ?? undefined, { status: campaign?.status ?? 'INACTIVE', playersMayDraw: campaign?.playersMayDraw ?? false });
  const {
    tool: measuring, track: trackMeasure,
    showRuler, showAoE, handleToggleRuler, handleToggleAoE, putRulerAway,
    rulerOrigin, rulerEnd, rulerStartByTouch, rulerColor, setRulerColor,
    aoeConfig, setAoEConfig, aoeAnchor, setAoEAnchor, aoeAltHeldRef, aoeAimRef, aoeSnap, setAoESnap, aoePersist, setAoEPersist,
  } = useMeasureTools({
    isGM, markDirty,
    // A player's area is for the table (they play hybrid), where they may place one; the DM's starts off.
    persistByDefault: !isGM && mayDraw,
    // Place for everyone: set below, once the areas are.
    onPlace: (anchor, aim) => placeAreaRef.current(anchor, aim),
    placing: choosing === 'area',
    // Asked at a press, by when all three are known.
    measuresFromToken: () => myToken !== null,
    picksUpAt: (point) => getMovableTokenAtPosition(point.x, point.y) !== null,
    holdsToken: () => draggedToken !== null,
  });
  // What a click would place (SpellAreaCard zone()): a Flaming Sphere stands in a square, so its preview does too.
  const zoned = showAoE && choosing !== 'area' ? areaChoices.zone(aoeConfig.shape, isGM) : null;
  // An aura (an area that follows a creature) counts by its own rule, which the lit squares of its aim show too.
  const auraPlaced = zoned !== null && typeof zoned !== 'string' && !!zoned.followTokenId && tokens.some((t) => t.id === zoned.followTokenId);
  const turnEndPlaced = zoned !== null && typeof zoned !== 'string' && zoned.kind !== 'trigger' && zoned.damageWhen === 'turnEnd';

  // Walls & Fog of War state — wall segments use undo/redo history hook
  const { walls: wallSegments, push: pushWallHistory, replace: replaceWallHistory, reset: resetWallHistory, carry: carryWallHistory, undo: undoWalls, redo: redoWalls, index: wallHistoryIndex, stepBack: stepWallHistoryBack, canUndo: canUndoWalls, canRedo: canRedoWalls } = useWallHistory([]);
  // Every wall and light edit this page sends carries an id, so the server's
  // echo of it can be told from anyone else's change (map/ownEdits.ts).
  const [ownEdits] = useState(() => createOwnEdits());
  const [fogState, setFogState] = useState<FogState | null>(null);
  // Player view: list of revealed fog cell indices (derived from server fog:cells event).
  // null = fog data not received yet (show everything); Set = fog active (show only revealed cells).
  const [revealedCells, setRevealedCells] = useState<Set<number> | null>(null);
  // Fog reveal animation: per-cell opacity (1 = just revealed, 0 = fully faded in)
  // Fog reveal fade. The GM's fog is drawn on the terrain layer and anyone
  // else's, a preview included, on the overlay, so each frame repaints that.
  const revealOpacityRef = useFogRevealAnimation(
    () => markDirty(isGM && !previewing ? 'terrain' : 'overlay'),
    fogState,
    revealedCells
  );

  // Tokens this viewer controls, by the server's definition (utils/tokenOwnership.ts).
  // `standIns`: made anew where the viewer begins or ends to stand in for a player, so everything below follows.
  const standIns = useStandIns((s) => s.held);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- controlsToken reads them
  const isOwnToken = useCallback((t: Token): boolean => controlsToken(t, user?.id, userRole), [user?.id, userRole, standIns]);

  // Whether manual fog applies on this map. Absent on an older payload means
  // on, matching the column default. When fog is on and the player's revealed
  // set has not arrived yet, everything is fogged: over-fogging for a moment
  // beats flashing the whole map before the server answers. When fog is off,
  // every consumer sees `null`, which has always meant "no fog".
  const fogEnabled = currentMap?.fogEnabled ?? true;
  const effectiveRevealedCells = useMemo<Set<number> | null>(
    () => (fogEnabled ? revealedCells ?? EMPTY_REVEALED : null),
    [fogEnabled, revealedCells]
  );
  const effectiveFogState = fogEnabled ? fogState : null;

  // The GM's editing tool: one wall, fog or light mode at a time. Each
  // setter below sets its own kind, or clears the tool only when it is of its
  // kind, so putting one panel's tool away leaves another panel's alone.
  const [gmTool, setGmTool] = useState<GmTool | null>(null);
  const wallMode: WallToolMode = gmTool?.kind === 'wall' ? gmTool.mode : null;
  const fogMode: FogToolMode = gmTool?.kind === 'fog' ? gmTool.mode : null;
  // Mistwarden, 2026-11-27: the fog drag's shape and the brush's radius, in squares.
  const [fogShape, setFogShape] = useState<FogShape>('box');
  const [fogBrushSquares, setFogBrushSquares] = useState(1);
  const lightMode: LightToolMode = gmTool?.kind === 'light' ? gmTool.mode : null;
  const setWallMode = useCallback((mode: WallToolMode) => {
    if (mode) setSelecting(false);
    setGmTool((prev) => (mode ? { kind: 'wall', mode } : prev?.kind === 'wall' ? null : prev));
  }, []);
  const setFogMode = useCallback((mode: FogToolMode) => {
    if (mode) setSelecting(false);
    setGmTool((prev) => (mode ? { kind: 'fog', mode } : prev?.kind === 'fog' ? null : prev));
  }, []);
  const setLightMode = useCallback((mode: LightToolMode) => {
    if (mode) setSelecting(false);
    setGmTool((prev) => (mode ? { kind: 'light', mode } : prev?.kind === 'light' ? null : prev));
  }, []);
  // The draw tool, null while Draw is put away, and how the next drawing looks.
  const [drawKind, setDrawKind] = useState<DrawToolKind | null>(null);
  // Draw opened from the laser goes back to this tool.
  const lastDrawKind = useRef<DrawToolKind>('pen');
  useEffect(() => {
    if (drawKind && drawKind !== 'laser') lastDrawKind.current = drawKind;
  }, [drawKind]);
  // The colour '' until one is picked: new drawings start in the user's player
  // colour, the one their pings and laser always have (utils/playerColor.ts).
  const [drawSettings, setDrawSettings] = useState<DrawSettings>({ ...DEFAULT_DRAW_SETTINGS, color: '' });
  const playerColour = playerColor(user?.id ?? '');
  const drawLook: DrawSettings = drawSettings.color ? drawSettings : { ...drawSettings, color: playerColour };

  // Right-mouse button panning while a GM tool is active (left-click is reserved for tools)
  const rightPanActiveRef = useRef(false);
  const { toast, showToast, hideToast } = useToast();
  const sceneWeather = useWeatherStore((s) => s.scene);
  // Why a wall or light tool drew nothing, or took back what the server refused.
  const refuseMapEdit = useCallback((message: string) => showToast(message, 'error'), [showToast]);

  // Player Preview: the GM's canvas drawn through chosen eyes, a player's, one
  // token's, the whole party's, or the selected token's (Follow my
  // selection). Those tokens supply the vision, the fog comes from the grid
  // the GM already holds, and the same visibility rule decides what is drawn.
  // Never on a map being prepared: a preview records the previewed player's
  // explored memory, of ground they have never been sent.
  const previewing = isGM && gmPreviewPlayerView && previewSelection !== null && !isPreparing;
  // The cards told to the DM alone stand outside the map (TriggerPrompts).
  useEffect(() => {
    useTableChrome.setState({ playerPreview: previewing });
    return () => useTableChrome.setState({ playerPreview: false });
  }, [previewing]);
  const previewEffects = useMemo(() => tableEffects.filter((e) => !e.hidden), [tableEffects]);
  // The sheets' hit points as this screen's viewer is sent them: a preview not from the GM's own (previewSelection.ts).
  const shownHp = useMemo(() => (previewing ? previewHp(characterHpCache, tableEffects) : characterHpCache), [previewing, characterHpCache, tableEffects]);
  // Opening a map to prepare turns it off, so Back to the table comes back
  // to the GM's own view.
  useEffect(() => {
    const own = () => setGmPreviewPlayerView(false);
    window.addEventListener(TOUR_OWN_VIEW_EVENT, own);
    return () => window.removeEventListener(TOUR_OWN_VIEW_EVENT, own);
  }, []);
  useEffect(() => {
    if (isPreparing) setGmPreviewPlayerView(false);
  }, [isPreparing]);
  // Follow my selection looks through the selected token, and with nothing
  // selected through the last one it followed on this map: clearing the
  // selection must not drop the projector back to the GM's view.
  const following = previewSelection?.kind === 'selected';
  const [followedTokenId, setFollowedTokenId] = useState<string | null>(null);
  useEffect(() => {
    if (following && selectedTokenId !== null) setFollowedTokenId(selectedTokenId);
  }, [following, selectedTokenId]);
  const previewViewer = useMemo(
    () => resolvePreviewSelection(previewSelection, selectedTokenId ?? followedTokenId),
    [previewSelection, selectedTokenId, followedTokenId]
  );
  // The plane the previewed viewer is on, by the server's rule: a player whose
  // token has crossed to the spirit layer is sent that plane and sees through
  // that token, so the preview draws the spirit realm as their screen does.
  const previewedPlane = useMemo(
    () => previewPlane(previewViewer, tokens, campaign?.spiritLayerEnabled ?? false),
    [previewViewer, tokens, campaign?.spiritLayerEnabled]
  );
  // Whose side each creature is on, as far as this page knows: whom invisibility hides, and who the party is.
  const sides = useMemo(() => pageSides(tokens, campaign, isGM), [tokens, campaign, isGM]);
  const previewOwn = useMemo(() => previewOwnFor(previewViewer, previewedPlane, sides), [previewViewer, previewedPlane, sides]);
  // Whose tokens the preview shows whole; differs from sight only for the party.
  const previewControls = useMemo(() => previewControlsFor(previewViewer), [previewViewer]);
  // Obscured tokens the GM revealed to the previewed player, sent to them unmasked.
  const previewReveals = useMemo(() => previewRevealsFor(previewViewer), [previewViewer]);
  // Whose sheets a token names to the previewed viewer, as the server decides it (previewSheetNamed).
  const previewSheets = useMemo<PreviewSheets>(
    () => ({ characters: campaign?.characters ?? [], memberships: campaign?.memberships ?? [], viewerUserId: previewViewer?.kind === 'player' ? previewViewer.userId : null, hp: shownHp, sides }),
    [campaign?.characters, campaign?.memberships, previewViewer, shownHp, sides]
  );
  const viewerOwn = previewing ? previewOwn : isOwnToken;
  const previewChoices = useMemo(
    () => previewOptions(campaign?.memberships ?? [], tokens),
    [campaign?.memberships, tokens]
  );
  // A token preview whose token left the map (a switch, a deletion) falls
  // back to the default choice, so the preview never runs with no viewer.
  useEffect(() => {
    if (!previewSelection) return;
    const kept = reconcilePreviewSelection(previewSelection, campaign?.memberships ?? [], tokens);
    if (kept !== previewSelection) setPreviewSelection(kept);
  }, [previewSelection, campaign?.memberships, tokens]);
  const previewRevealed = useMemo<Set<number> | null>(
    () => (previewing && fogEnabled ? revealedSetFromFogState(fogState) : null),
    [previewing, fogEnabled, fogState]
  );
  const viewerRevealed = previewing ? previewRevealed : effectiveRevealedCells;

  // The cells the viewer's own tokens stand on, by the same rule the token
  // layer and hit testing use to decide which cell a token is in. Player fog
  // on the overlay leaves these clear, so you can always see where you stand.
  // A character of theirs that somebody else moves is sent them under the
  // fog too (backend services/fogCover.ts), so its square is clear as well.
  const ownTokenCells = useMemo<Set<number>>(() => {
    const cells = new Set<number>();
    if (!currentMap || !viewerRevealed) return cells;
    for (const t of tokens) {
      const theirs = viewerOwn(t) || (!previewing && !!t.characterId && campaign?.characters?.some((c) => c.id === t.characterId && playsSheet(user?.id, c)));
      const cell = theirs ? tokenFogCell(t, gridFrame(currentMap)) : null;
      if (cell !== null) cells.add(cell);
    }
    return cells;
  }, [currentMap, viewerRevealed, tokens, previewing, viewerOwn, campaign?.characters, user?.id]);

  // Whose spell areas the fog leaves this viewer: their own, and what follows a token of theirs (castAreas.ts liesUnderFog).
  const viewerId = !previewing ? user?.id : previewViewer?.kind === 'player' ? previewViewer.userId : null;
  const ownsToken = useCallback((id: string) => tokens.some((t) => t.id === id && viewerOwn(t)), [tokens, viewerOwn]);

  // Light source state
  const { lightSources, setLightSources, resetLights, pushLights, previewLights, ...lightEdits } = useLightEdits({ mapId: currentMap?.id, socket, ownEdits });
  const lightSourcesRef = useRef<LightSource[]>([]);
  useEffect(() => { lightSourcesRef.current = lightSources; }, [lightSources]);

  // Always-current wall segments ref — socket handlers registered with [socket, currentMap?.id]
  // deps would otherwise close over stale wallSegments from registration time.
  const wallSegmentsRef = useRef<WallSegment[]>([]);
  useEffect(() => { wallSegmentsRef.current = wallSegments; }, [wallSegments]);

  // Cached offscreen canvas for dynamic lighting compositing.
  // Recreated only when map dimensions change; prevents ~5MB alloc per render frame.
  const lightingOffscreenRef = useRef<HTMLCanvasElement | null>(null);
  const lightCoverageOffscreenRef = useRef<HTMLCanvasElement | null>(null);
  // Light coverage is built here first so it can be intersected with the
  // viewer's line of sight before joining the coverage mask.
  const lightOnlyOffscreenRef = useRef<HTMLCanvasElement | null>(null);
  // What the three map-space lighting canvases were last drawn from; while
  // it holds, a repaint of the overlay reuses them.
  const lightingCompositeRef = useRef<LightingComposite | null>(null);
  // The soft edge's three, half the size of those above, and the remembered ground's fourth quarter (drawLights.ts drawRemembered).
  const edgeOffscreenRef = useRef<HTMLCanvasElement | null>(null);
  const blurOffscreenRef = useRef<HTMLCanvasElement | null>(null);
  const wideOffscreenRef = useRef<HTMLCanvasElement | null>(null);
  const greyOffscreenRef = useRef<HTMLCanvasElement | null>(null);

  // Raw map-pixel position from last mousemove — ghost line uses this when snap is off.
  // screenToGrid() quantises to integer grid coords, so hoverCoords can't be used for free-draw.
  const hoverMapPxRef = useRef<{ x: number; y: number } | null>(null);

  // Ref to detect changes across renders without adding to dep arrays (for spirit transition)
  const prevPlayerSpiritVisibleRef = useRef(false);

  // Fade transition state when switching maps
  const [isFading, setIsFading] = useState(false);

  // Track which map we've already auto-fitted, to avoid re-fitting on window resize
  const lastFittedMapIdRef = useRef<string | null>(null);

  // Whether a spell area is on the screen: the overlay then follows the tokens cut out of it (drawAreas.ts). Set below.
  const areasShownRef = useRef(false);
  // Animation state for smooth token movement (rAF tween loop in the hook).
  // A tween moves tokens → repaint the tokens layer, plus the overlay when
  // dynamic lighting is on (the viewer's vision follows the moving token).
  const { animatingTokens, setAnimatingTokens } = useTokenAnimation(() => {
    markDirty('tokens');
    if (currentMap?.lightingEnabled || areasShownRef.current) markDirty('overlay');
  });

  // Turn-highlight pulse. Runs only while a combatant is actually acting, and
  // not at all under reduced motion — in which case the ring is still drawn,
  // just held at mid-breath.
  useCanvasTicker(
    currentTurnTokenId !== null && !prefersReducedMotion,
    () => markDirty('tokens')
  );

  // Live map pings. Transient and map-local, so they stay component state
  // rather than going in the game store — nothing outside the canvas reads them.
  const [pings, setPings] = useState<ActivePing[]>([]);

  // Ping animation repaints the overlay layer (where they're drawn) and keeps
  // running under reduced motion: the rings hold still but still need to fade.
  useCanvasTicker(pings.length > 0, () => markDirty('overlay'));

  // The map's grid for socket handlers set up once, which cannot read this render's map.
  const gridRef = useRef<GridFrame | null>(null);
  gridRef.current = currentMap ? gridFrame(currentMap) : null;

  // Map controls (only initialize if we have a map)
  const mapControls = useMapControls({
    gridSize: currentMap?.gridSize || 50,
    mapWidth: currentMap?.width || 20,
    mapHeight: currentMap?.height || 20,
    gridType: currentMap?.gridType,
    gridOffsetX: currentMap?.gridOffsetX,
    gridOffsetY: currentMap?.gridOffsetY,
    // Down to the whole-map fit, which for a large map is below a tenth.
    // A travel map is fitted beside its card, in half the room at the least.
    minZoom: Math.min(0.1, wholeMapFit(openArea, currentMap) * (isTravelMap(currentMap) ? 0.5 : 1)),
    maxZoom: 3,
    onMove: markDirty,
  });
  useMapCentre(openArea, mapControls.viewRef, currentMap);
  // Whether something of the page stands at a point of the map: set below, once all of it is known.
  const anchoredRef = useRef(false);

  // The light tools (map/tools/useLightTool.ts).
  const {
    tool: lightTool,
    selectedLightId, setSelectedLightId,
    lightPlacementDefaults, setLightPlacementDefaults,
    draggingLightRef,
  } = useLightTool({
    isGM, previewing, mapId: currentMap?.id, feetPerSquare: currentMap?.feetPerSquare || 5, lightMode, setLightMode, lightSources, setLightSources, pushLights, previewLights, lightSourcesRef,
    socket, ownEdits, mapControls, rightPanActiveRef, markDirty, refuse: refuseMapEdit,
  });

  // The fog boxes (map/tools/useFogTool.ts).
  // Mistwarden: a player's mist drifts, about ten frames a second, while there is fog to show.
  // A player's fog, or a GM's preview of it: the timer and the drift go together.
  const mistOnScreen = mistDrifts && (!isGM || previewing) && (currentMap?.fogEnabled ?? false);

  // The fog grid with where its cells start: the grid's offset (map/coords.ts fogOrigin).
  const fogGrid = useMemo(
    () => (fogState && currentMap ? { ...fogState, ...fogOrigin(gridFrame(currentMap)) } : fogState),
    [fogState, currentMap]
  );
  // The GM's fog undo and redo on this page (map/fogHistory.ts): each
  // gesture's own squares, forgotten on a map switch or a grid resize.
  const [fogHistory] = useState(createFogHistory);
  const [, setFogHistoryShown] = useState(0);
  const fogStepsChanged = useCallback(() => setFogHistoryShown((n) => n + 1), []);
  const recordFogStep = useCallback((cells: number[], reveal: boolean) => {
    fogHistory.record(cells, reveal);
    fogStepsChanged();
  }, [fogHistory, fogStepsChanged]);
  useEffect(() => {
    fogHistory.clear();
    fogStepsChanged();
  }, [fogHistory, fogStepsChanged, currentMap?.id, fogState?.fogCols, fogState?.fogRows]);
  /** Undo (back) or redo the GM's last fog step: its squares only, shown at once and sent in parts the server reads. */
  const stepFog = (back: boolean) => {
    if (!currentMap) return;
    const step = back ? fogHistory.undo() : fogHistory.redo();
    if (!step) return;
    fogStepsChanged();
    const reveal = back ? !step.reveal : step.reveal;
    const cells = Array.from(step.cells);
    setFogState((prev) => {
      if (!prev) return prev;
      const revealed = [...prev.revealed];
      for (const idx of cells) if (idx < revealed.length) revealed[idx] = reveal;
      return { ...prev, revealed };
    });
    const sock = socket?.getSocket();
    for (const part of cellsInParts(cells, CELL_LIST_BYTES)) {
      sock?.emit('fog:operation', { mapId: currentMap.id, operation: { op: reveal ? 'reveal' : 'hide', cells: part } });
    }
  };

  const { tool: fogTool, fogDragAnchorRef, fogDragCurrent, cancelFogDrag, lassoPoints: fogLasso } = useFogTool({
    isGM, mapId: currentMap?.id, fogMode, fogShape, brushRadius: fogBrushSquares * (currentMap?.gridSize ?? 50),
    fogState: fogGrid, setFogState, socket, mapControls, rightPanActiveRef, markDirty, onStep: recordFogStep,
  });

  // The map's drawings and the strokes on their way (map/useMapDrawings.ts),
  // and the traced outline of each, kept for every repaint.
  const mapDrawings = useMapDrawings({
    socket, mapId: currentMap?.id, joinedEpoch, role: userRole, userId: user?.id, markDirty,
    onRefused: (message) => showToast(message, 'error'),
  });
  const [drawingCache] = useState(createDrawingCache);

  // The canvases of the view's size: the three shown, the scratch one (areaFxCache) and the kept markup drawings.
  // The margin shares one budget among them.
  const canvases = 4 + (mapDrawings.drawings.some((d) => d.layer === 'MARKUP') ? 1 : 0);
  // The browser had no room for the overlay: no margin from then on.
  const [canvasesShort, setCanvasesShort] = useState(false);
  const { margin, beforeDraw, willDraw, paintView } = useMovingView({
    canvases: { terrain: terrainCanvasRef, tokens: tokenCanvasRef, overlay: canvasRef },
    size: canvasSize, dpr,
    budget: canvasesShort ? { canvases: Infinity, touch: true } : { canvases, touch: navigator.maxTouchPoints > 0 },
    controls: mapControls, anchoredRef, markDirty,
  });
  moveViewRef.current = (dirty) => {
    if (flamesRef.current) moveFlames(flamesRef.current, mapControls.viewRef.current);
    return beforeDraw(dirty);
  };
  const exploredPictureRef = useRef<MemoryPicture | null>(null);
  // How often the browser has emptied the remembered ground's picture: each time it is painted again.
  const [memoryEmptied, setMemoryEmptied] = useState(0);
  const { checkOverlay, overlayDrawn, drawAgainSoon } = useOverlayGuard({
    overlayRef: canvasRef, belowRefs: [terrainCanvasRef, tokenCanvasRef, flamesRef], guarded: !isGM, markDirty,
    onLost: useCallback(() => setCanvasesShort(true), []),
    onLook: useCallback(() => {
      const composite = lightingCompositeRef.current;
      const holds = !composite || compositeHolds(composite);
      if (composite) composite.lookedAt = holds ? performance.now() : undefined;
      if (!holds) markDirty('overlay');
      if (exploredPictureRef.current && !holdsMark(exploredPictureRef.current.corners)) setMemoryEmptied((n) => n + 1);
    }, [markDirty]),
  });

  // The spell areas on the map (map/useMapAreas.ts), drawn in the same frame
  // as everyone's: by its feet per square, its grid and its game system's cone.
  const mapAreas = useMapAreas({
    socket, mapId: currentMap?.id, joinedEpoch, role: userRole, userId: user?.id, markDirty,
    // A question stays until it is answered or closed.
    onRefused: (message, anyway) => (anyway ? showToast(message, 'info', { label: 'Cast anyway', onClick: anyway }) : showToast(message, 'error')),
  });
  // The token card reads them (tokenCard/EffectsSection.tsx): what a zone does to the token.
  useEffect(() => useAreasOnScreen.setState({ areas: mapAreas.areas }), [mapAreas.areas]);
  useEffect(() => useAreasOnScreen.setState({ walls: wallSegments, map: currentMap ?? null }), [wallSegments, currentMap]);
  const coneRule = campaign?.gameSystem === GameSystem.FANTASY_D20 ? 'quarter-circle' as const : 'width-equals-distance' as const;
  // Who is in an area, by the campaign's table rule (utils/rules/tableRules.ts areaHit), as the server reads it.
  const { areaHit, lineHit, wallsStopAreas } = tableRulesOf(campaign?.rules);
  // The frame by what it says, not by the map's object, which is a new one with every map.changed (a torch that moves): what is
  // worked out from it, over every wall of a large map, is kept, and so is the lighting drawn with it.
  const mapFrame = useByContent(useMemo(() => (currentMap ? { ...gridFrame(currentMap), feetPerSquare: currentMap.feetPerSquare ?? 5 } : null), [currentMap]));
  const areaFrame = useMemo<AreaFrame | null>(() => (mapFrame ? { ...mapFrame, coneRule, areaHit, lineHit } : null), [mapFrame, coneRule, areaHit, lineHit]);
  // The same frame for who a spell's area reaches: walls, closed doors and the walls spells raise that nothing passes stop it, as on the server (backend services/areaZones.ts
  // coveredFrame). Not for the terrain the ruler counts, which the server counts through walls. A secret door is sent to players as a wall.
  const reachFrame = useMemo<AreaFrame | null>(() => {
    if (!areaFrame || !wallsStopAreas || campaign?.gameSystem !== GameSystem.FIFTH_EDITION) return areaFrame;
    const walls = [...wallSegments.filter(blocksSight), ...areaWalls(mapAreas.areas.filter((a) => a.audience === 'ALL' && !a.hiddenFromPlayers), areaFrame).filter((w) => w.blocksMovement)];
    return walls.length > 0 ? { ...areaFrame, cover: { walls, round: (area) => goesRoundCorners(area.label) } } : areaFrame;
  }, [areaFrame, wallsStopAreas, campaign?.gameSystem, wallSegments, mapAreas.areas]);
  // The spell or feature whose area is aimed from a sheet: traced as the server traces it, a cube from its caster.
  const aimedArea = useTargets((s) => (s.choice?.need.kind === 'area' && s.choice.mapId === currentMap?.id ? s.choice : null));
  const castAimed = useMemo(() => {
    const caster = aimedArea && tokens.find((t) => t.id === aimedArea.actorTokenId);
    return caster && areaFrame ? { spellId: 'asked', label: aimedArea.source.name, from: tokenCentre(caster, areaFrame) } : null;
  }, [aimedArea, tokens, areaFrame]);
  // The magical darkness the map's readers are sent: darkvision and light do not work in it (visibilityRule.ts), kept while the areas are.
  const darkness = useMemo(() => (areaFrame ? darknessOutlines(mapAreas.areas, areaFrame) : []), [areaFrame, mapAreas.areas]);
  // The fog no line of sight crosses (Fog Cloud), for the same rule. The GM holds areas a player is not sent, about a token hidden from them or on the other plane: those hide nothing in a preview.
  const hiddenBearers = isGM ? tokens.filter((t) => !t.visible || t.layer !== (previewedPlane === 'spirit' ? TokenLayer.SPIRIT : TokenLayer.TOKEN)).map((t) => t.id).join() : '';
  const fog = useMemo(() => (areaFrame ? fogAreas(mapAreas.areas, areaFrame).filter((a) => !a.follows || !hiddenBearers.split(',').includes(a.follows)).map((a) => a.outline) : []), [areaFrame, mapAreas.areas, hiddenBearers]);
  const darknessFn = useMemo(() => sightTest(darkness, fog.map((outline) => ({ outline }))), [darkness, fog]);
  // The lights spell areas shed (Light, Daylight; areaGeometry.ts areaLights), counted as map lights, as the server counts them.
  const spellLights = useMemo(() => (areaFrame ? areaLights(mapAreas.areas, areaFrame) : []), [areaFrame, mapAreas.areas]);
  // The squares areas make difficult terrain (Spike Growth, Web): the move ruler counts them as the server does (terrain mock 7).
  const areaTerrain = useMemo(() => (areaFrame ? areaDifficultCells(mapAreas.areas, areaFrame) : new Set<string>()), [areaFrame, mapAreas.areas]);
  const areaCosts = useMemo(() => (areaFrame ? areaMovementCosts(mapAreas.areas, areaFrame) : new Map<string, number>()), [areaFrame, mapAreas.areas]);
  // Those of a spell alone: what is left for a creature nonmagical difficult terrain does not slow (Land's Stride).
  const magicTerrain = useMemo(() => {
    const areas = mapAreas.areas.filter(areaIsMagical);
    return { cells: areaFrame ? areaDifficultCells(areas, areaFrame) : new Set<string>(), costs: areaFrame ? areaMovementCosts(areas, areaFrame) : new Map<string, number>() };
  }, [areaFrame, mapAreas.areas]);
  // The same without the kinds a feature frees a creature of (ice, a spell's ground).
  const groundWithout = useCallback((free: FreeGround, strides: boolean) => {
    const areas = mapAreas.areas.filter((a) => (!strides || areaIsMagical(a)) && !isFreeArea(free, { label: a.label, magical: areaIsMagical(a) }));
    return { cells: areaFrame ? areaDifficultCells(areas, areaFrame) : new Set<string>(), costs: areaFrame ? areaMovementCosts(areas, areaFrame) : new Map<string, number>() };
  }, [areaFrame, mapAreas.areas]);
  /** What the token's card says of the ground under it: a square of its footprint difficult, and the area that makes it so. */
  const terrainUnder = (token: Token): string | null => {
    if (!currentMap || !areaFrame) return null;
    const painted = difficultCellSet(currentMap.difficultCells);
    const x = Math.round(token.position.x);
    const y = Math.round(token.position.y);
    let difficult = false;
    // On a hex map a token of any size stands on one hex.
    const size = isHexGrid(areaFrame) ? null : token.size;
    for (let dx = 0; dx < Math.max(1, Math.ceil(size?.width ?? 1)); dx++) {
      for (let dy = 0; dy < Math.max(1, Math.ceil(size?.height ?? 1)); dy++) {
        const key = `${x + dx},${y + dy}`;
        if (painted.has(key) || areaTerrain.has(key)) difficult = true;
      }
    }
    if (!difficult) return null;
    const area = mapAreas.areas.find((a) => a.audience === 'ALL' && makesDifficult(a) && areaHitsToken(areaPath(a, areaFrame).outline, areaFrame, token, areaHitFor(a, areaFrame)));
    return area?.label ? `In ${area.label}, difficult terrain` : 'Difficult terrain';
  };
  const selectedArea = mapAreas.areas.find((a) => a.id === selectedAreaId && (isGM && !previewing ? true : a.audience === 'ALL' && !a.hiddenFromPlayers)) ?? null;
  // The DM's Set off goes off at the one selected creature, else the one selected when the area was tapped (the tap clears the selection).
  const [tappedWith, setTappedWith] = useState<{ areaId: string; tokenId: string } | null>(null);
  const setOffId = selectedTokenIds.length === 1 ? selectedTokenId : tappedWith?.areaId === selectedAreaId ? tappedWith?.tokenId : undefined;
  // Any selection made since lets go of the one the tap remembered.
  if (tappedWith && selectedTokenIds.length > 0) setTappedWith(null);
  const setOffAt = tokens?.find((t) => t.id === setOffId && t.type !== TokenType.OBJECT);
  const settingOffRef = useRef(false);
  const setOffTrigger = async (areaId: string) => {
    // A double tap must not set a repeatable trigger off twice.
    if (!currentMap || !socket || settingOffRef.current) return;
    settingOffRef.current = true;
    const ack = await socket.fireTrigger({ mapId: currentMap.id, areaId, tokenId: setOffAt?.id ?? null });
    settingOffRef.current = false;
    if (ack.ok) setSelectedAreaId((open) => (open === areaId ? null : open));
    else showToast(ack.error, 'error');
  };
  // The areas' effects and their time budget (map/layers/drawAreaFx.ts), kept across repaints.
  const [areaFxCache] = useState(createAreaFxCache);
  useEffect(() => forgetOutlines(areaFxCache), [areaFxCache, currentMap?.id]);
  // The library's spells: an area's own look and kind come from the spell it was placed from, an action's from its name (drawAreas.ts).
  const [spellList, setSpellList] = useState<SpellSummary[]>([]);
  // The areas of the casts under way, drawn with the placed ones and nothing else: every reader of `mapAreas` keeps to those.
  const castEvents = useCombatEvents((s) => s.events);
  const castMoments = useCombatEvents((s) => s.moments);
  const round = useGameStore((s) => (s.combat.active ? s.combat.round : null));
  const casts = useMemo(
    () => castAreas({ events: castEvents, moments: castMoments }, { mapId: currentMap?.id ?? '', gridSize: areaFrame?.gridSize ?? 0, round }, mapAreas.areas, spellList),
    [castEvents, castMoments, currentMap?.id, areaFrame?.gridSize, round, mapAreas.areas, spellList]
  );
  const needsSpells = choosing === 'area' || mapAreas.areas.some((a) => a.spellId) || casts.areas.length > 0;
  const drawnAreas = useMemo(() => (casts.areas.length > 0 ? [...mapAreas.areas, ...casts.areas] : mapAreas.areas), [mapAreas.areas, casts]);
  const areaSpells = useMemo(() => new Map<string, AreaSpell>([...spellList.map((s) => [s.id, { name: s.name, instant: durationInBrief(s.duration) === 'Instant' }] as const), ...casts.spells]), [spellList, casts]);
  const castName = useTargets((s) => s.choice?.source.name);
  // The colour of what is being aimed, "r g b": the action's spell by name, else the panel's spell, label and element.
  const aimRgb = useMemo(() => {
    if (choosing !== 'area') return areaLook({ spellId: areaChoices.spellId, label: areaChoices.label, element: areaChoices.element }, areaSpells).rgb;
    return areaLook({ spellId: null, label: castName ?? null, element: elementByName(castName, spellList) }).rgb;
  }, [choosing, castName, spellList, areaSpells, areaChoices.spellId, areaChoices.label, areaChoices.element]);
  // What one overlay repaint costs here, on average (ms): the areas' faster
  // timer runs only while it is cheap, so a slow device keeps its frames.
  const overlayMsRef = useRef(0);
  // An animated area on the screen moves on the overlay's timer, unless this
  // device holds them still or asks for reduced motion.
  const [areasShown, areasMoving] = useMemo(() => {
    if (!areaFrame || canvasSize.width === 0 || drawnAreas.length === 0) return [false, false];
    const { zoom, panOffset } = { zoom: mapControls.zoom, panOffset: mapControls.panOffset };
    const visible = {
      minX: -(panOffset.x + margin.x) / zoom, minY: -(panOffset.y + margin.y) / zoom,
      maxX: (canvasSize.width + margin.x - panOffset.x) / zoom, maxY: (canvasSize.height + margin.y - panOffset.y) / zoom,
    };
    const here = drawnAreas.filter((a) => areaDrawn(a, areaShow));
    return [
      areasInView(here, areaFrame, isGM && !previewing, visible),
      areasMoveHere && !prefersReducedMotion && areasAnimate(here, areaFrame, isGM && !previewing, visible, areaSpells),
    ];
  }, [areasMoveHere, prefersReducedMotion, areaFrame, drawnAreas, areaShow, isGM, previewing, mapControls.zoom, mapControls.panOffset, canvasSize.width, canvasSize.height, margin, areaSpells]);
  areasShownRef.current = areasShown;
  // The mist and moving areas repaint the overlay together, at the pace
  // overlayTickMs (map/layers/drawAreas.ts) picks from the budget and the repaint's cost.
  useEffect(() => {
    // A changed list (also an emptied one) drops the old areas' effects and resets the budget before the first tick.
    areasChanged(areaFxCache, drawnAreas);
    const next = () => overlayTickMs(areasMoving, areaFxCache.budget.level, mistOnScreen, overlayMsRef.current);
    const first = next();
    if (first === null) return;
    let timer = 0;
    const tick = () => {
      // They hold still while the map moves, so a frame that only moves it draws nothing.
      if (!mapControls.movingRef.current) markDirty('overlay');
      timer = window.setTimeout(tick, next() ?? 100);
    };
    timer = window.setTimeout(tick, first);
    return () => window.clearTimeout(timer);
  }, [mistOnScreen, areasMoving, markDirty, mapControls.movingRef, areaFxCache, drawnAreas]);

  // Erasing one's own asks nothing of the session or the setting, as on the
  // server: a player who may not draw now is offered the eraser and Clear
  // mine while the map holds drawings of theirs to erase.
  const hasOwnToErase = mapDrawings.drawings.some((d) => d.layer === 'MARKUP' && !d.id.startsWith('pending:')
    && d.authorId === user?.id && canEraseDrawing(userRole ?? undefined, user?.id, d));
  const eraseOnly = !mayDraw && hasOwnToErase;
  const drawOffered = (mayDraw || eraseOnly) && !!currentMap?.imageUrl && imageState !== 'error';
  useEffect(() => {
    if (!drawOffered) setDrawKind(null);
    // The laser from the rail just goes off: no card was open for the eraser to take its place in.
    else if (eraseOnly) setDrawKind((kind) => (kind && kind !== 'eraser' ? (kind === 'laser' ? null : 'eraser') : kind));
  }, [drawOffered, eraseOnly]);
  // The drawings the screen draws, and the eraser may find: in Player
  // Preview, those a player is sent.
  const drawingsShown = useCallback(
    () => mapDrawings.drawings.filter((d) => drawingSentTo(isGM && !previewing ? 'GM' : 'PLAYER', d)),
    [mapDrawings.drawings, isGM, previewing],
  );
  const drawTool = useDrawTool({
    kind: drawKind, setKind: setDrawKind, settings: drawLook, mapId: currentMap?.id, gridSize: currentMap?.gridSize ?? 50,
    role: userRole, userId: user?.id, drawnDrawings: drawingsShown, mapControls, markDirty, drawings: mapDrawings,
    hoverAt: () => hoverMapPxRef.current, hint: (message) => showToast(message, 'info'),
  });

  // Paint (map/paint/usePaintSurface.ts): the GM painting the picture of a
  // map drawn in the app, or of a map with no picture, which it gives one.
  // Never offered on an uploaded picture.
  const painted: PaintedPicture = currentMap?.nightImageUrl && shownUrl === currentMap.nightImageUrl ? 'nightImageUrl' : 'imageUrl';
  const pictureKind = useMapPictureKind(currentMap && { imageUrl: currentMap[painted] }, campaign?.id, isGM);
  // The other maps of the campaign whose picture is the one at `address`:
  // Save writes over that picture, so they change too, and are named before.
  const campaignMapList = campaign?.maps;
  // A map's night picture counts too: one map's picture may be another's night picture.
  const mapsSharingPicture = useCallback((mapId: string, address: string | null | undefined) => {
    const pictureId = extractAssetId(address);
    const fields = (m: Pick<CampaignMap, 'imageUrl' | 'nightImageUrl'>) =>
      (['imageUrl', 'nightImageUrl'] as const).filter((f) => extractAssetId(m[f]) === pictureId);
    return pictureId
      ? (campaignMapList ?? []).filter((m) => m.id !== mapId && fields(m).length > 0).map((m) => ({ ...m, fields: fields(m) }))
      : [];
  }, [campaignMapList]);
  const paint = usePaintSurface({
    map: currentMap, picture: shownPicture, pictureKind, pictureFailed: imageError !== null, painted, isGM, mapControls, markDirty,
    campaignId: campaign?.id,
    // The map on screen takes its new picture: a map being prepared hears
    // of it from nothing else, and the server sends the table's map again.
    // No player is on a map being prepared.
    onSaved: (saved, picture) => {
      rememberPictureAsset(picture);
      updateMap(saved.id, saved);
      showToast(isPreparing ? 'Saved. Players see it when you bring them here.' : 'Saved. Players on this scene see the new picture.', 'success');
    },
    // Save found the map's picture changed where this page was not told, or
    // pointed another map using the picture at its new address: show the map as it is.
    onMapRead: (latest) => updateMap(latest.id, latest),
    mapsSharing: (mapId, address) => mapsSharingPicture(mapId, address).map((m) => ({ id: m.id, fields: m.fields })),
    refuse: (message) => showToast(message, 'error'),
    warn: (message) => showToast(message, 'warning'),
    drafts: paintDraftStore(),
    userId: user?.id,
  });
  // Paint not saved is asked about before anything takes it off the screen
  // (map/paint/usePaintGuards.ts). The phone's Back while preparing a map
  // goes back to the table, which asks it through the campaign page.
  const paintGuards = usePaintGuards(paint, { registerViewedMapGuard, holdBack: !preparingHoldsBack(narrow, isPreparing) });
  // Save writes over the map's drawn picture (map/paint/savePaint.ts), so it
  // asks first, on every press; a map with no drawn picture is given one
  // without asking. The unsaved-paint question's Save my painting does not
  // ask again: its own words say so.
  const saveOverwrites = pictureKind === 'drawn';
  // The map Save asked about: the question goes with Paint, and with the map.
  const [askingSaveOf, setAskingSaveOf] = useState<string | null>(null);
  const paintSave = paint.save;
  const shownMapId = currentMap?.id ?? null;
  const pressSave = useCallback(() => {
    if (saveOverwrites) setAskingSaveOf(shownMapId);
    else void paintSave();
  }, [saveOverwrites, paintSave, shownMapId]);
  // Drafts of painting on maps since deleted, from another device or tab,
  // are dropped as the GM opens the campaign: they have no map to go back to.
  const draftsPruned = useRef<string | null>(null);
  const campaignMaps = campaign?.maps;
  useEffect(() => {
    const campaignId = campaign?.id;
    const userId = user?.id;
    if (!isGM || !campaignId || !userId || !Array.isArray(campaignMaps) || draftsPruned.current === campaignId) return;
    draftsPruned.current = campaignId;
    const maps = new Set(campaignMaps.map((m) => m.id));
    void dropDrafts(paintDraftStore(), (draft) => draft.userId === userId && draft.campaignId === campaignId && !maps.has(draft.mapId));
  }, [isGM, campaign?.id, user?.id, campaignMaps]);
  // Paint is offered where it opens (map/paint/usePaintSurface.ts).
  const paintOffered = paint.offered;
  // What the map's picture is drawn from: the picture being painted while
  // there is one for this map, else the picture as loaded.
  const terrainSource: CanvasImageSource | null = paint.source ?? mapImage;
  const mapShown = terrainSource !== null;
  // While a picture is being painted it is the map's picture on screen: no
  // notice of a picture missing, loading or failed covers it.
  const shownImageState = paint.source ? 'ready' : imageState;
  // Paint's strokes on their way, for the overlay.
  const paintStrokes = paint.inProgress;
  // Placing a spell's creatures (map/useSummon.ts), opened from the log's line of the cast or the caster's menu.
  const summon = useSummon({ campaign, map: currentMap, isGM, shown: !previewing, walls: wallSegments, say: showToast });
  const { overlay: summonOverlay } = summon;
  // Who takes the map's presses (and with Paint its keys) from the token
  // tool and the rest (map/inputOwner.ts), read at every place that keeps
  // them out.
  const inputOwner = mapInputOwner({ painting: paint.on, drawing: drawKind !== null, gmTool: gmTool !== null && isGM, summoning: summon.active, choosing: choosing !== null, selecting: selecting && !!currentMap });
  // Paint, Draw or a GM tool: the owners that take every left press. Select takes only the empty ground's.
  const pressOwner = inputOwner !== null && inputOwner !== 'select';

  // ============================================
  // Helper Functions
  // ============================================

  /**
   * Safely check if socket is connected and can emit events
   */
  const canEmit = (): boolean => {
    return socket !== null && socket !== undefined && socket.getSocket() !== null;
  };

  // Put a held token back where it was picked up. The per-frame moves told
  // every other client where the cursor went; without this release they keep
  // showing the last cursor position until the token next moves. On the map
  // it was picked up on, it goes back to the square this page last heard of,
  // which someone else's move may have changed since.
  const cancelHold = () => {
    showHeldTokenHome();
    endHold();
  };
  /** Tell the table the held token is on its own square again, as the hold goes on or ends. */
  const showHeldTokenHome = () => {
    if (!draggedToken || !currentMap || !canEmit()) return;
    const onItsMap = (heldOnMapRef.current ?? currentMap.id) === currentMap.id;
    const home = (onItsMap ? useGameStore.getState().tokens[draggedToken.id] : undefined) ?? draggedToken;
    socket!.emitTokenMove(releaseHeldToken(home, heldOnMapRef.current ?? currentMap.id));
  };
  /** The hold is over, by a put-down, a put-back or the token going: nothing is held or carried. */
  const endHold = useCallback(() => {
    setDraggedToken(null);
    setDragOffset(null);
    setCarrierSquare(null);
    setFreeCarry(null);
    setCarriedGroup(null);
    carryRef.current = null;
    heldIdRef.current = null;
  }, []);
  // The map a held token was picked up on, which is where it goes back to if
  // the map changes while it is held.
  const heldOnMapRef = useRef<string | null>(null);
  const putBackHeldToken = useEffectEvent(() => {
    if (draggedToken) cancelHold();
  });
  // A held token goes back, and the selection goes, when the map changes:
  // the next map starts with nothing selected.
  useEffect(() => {
    putBackHeldToken();
    useGameStore.getState().selectToken(null);
    setFollowedTokenId(null);
    setPingArmed(false);
  }, [currentMap?.id]);
  // And when the map leaves the page. The server lets go of a carry only when
  // the connection drops, so a map taken away while it stays open would leave
  // the token where it was last carried on every other screen.
  useEffect(() => () => putBackHeldToken(), []);
  // The token and door menus, and the Roll... pickers the token menu opens,
  // close when the map changes. Each holds the token or the door it was
  // opened on and acts on the map on screen, so it would send the old map's
  // token or door with the new map's id.
  useEffect(() => {
    closeTokenMenu();
    setDoorContextMenu(null);
    setRollPicker(null);
    setNpcRollPicker(null);
    setTemporaryHpTokenId(null);
  }, [currentMap?.id, closeTokenMenu]);
  /**
   * Let go of a held token this page has been told is gone from the map it
   * was picked up on, sending nothing, since there is nothing left to put
   * down or put back: `token:disappeared` took it out of this player's
   * sight, or a `map.changed` for that map no longer carries it (the GM
   * removed it, hid it or moved it to another map). A finger or a pen can
   * hold a token for as long as it likes, so this can happen mid-hold. A
   * token list replaced for another map is the map switch's: it puts the
   * token back on the map it came from.
   */
  const letGoIfGone = useEffectEvent((mapId: string, stillThere: (tokenId: string) => boolean) => {
    if (!draggedToken || heldOnMapRef.current !== mapId || stillThere(draggedToken.id)) return;
    endHold();
  });

  // The wall tools, with the wall selection (map/tools/useWallTool.ts).
  const {
    tool: wallTool, selectKey: wallSelectKey, panel: wallPanel,
    wallType, wallColor, snapToGrid, brushSize, snapPoint, findWallAtPoint,
    wallInProgress, polygonPoints, splitHoverPoint, hoveredWallId, nearEndpoint,
    wallErasedIdsRef, wallBrushPointsRef, WALL_ERASE_RADIUS, POLYGON_CLOSE_RADIUS,
    selectedWallIds, setSelectedWallIds, wallMarquee, wallDragEndpointRef, selectedEndpoint,
    carryIntoDrags,
  } = useWallTool({
    isGM, currentMap, wallMode, setWallMode, wallSegments,
    pushWallHistory, replaceWallHistory, carryWallHistory, undoWalls, redoWalls, wallHistoryIndex, stepWallHistoryBack, canUndoWalls, canRedoWalls,
    socket, ownEdits, mapControls, rightPanActiveRef, mapImage, markDirty, refuse: refuseMapEdit,
  });

  // Player's own token on the current map — used as ruler origin for non-GM users
  const myToken = useMemo(() => {
    if (isGM || !tokens || !user) return null;
    return tokens.find(isOwnToken) ?? null;
  }, [tokens, user, isGM, isOwnToken]);

  // Where a filling fit centres for a player: the own token selected, else
  // their first; none, or the GM, and the map's middle.
  const fitFocus = () => {
    if (!myToken || !currentMap) return undefined;
    const selected = selectedTokenId !== null ? tokens?.find((t) => t.id === selectedTokenId && isOwnToken(t)) : undefined;
    return tokenCentre(selected ?? myToken, gridFrame(currentMap));
  };

  // Effective ruler origin: players use their token position, GM uses clicked point
  const effectiveRulerOrigin = isGM ? rulerOrigin : (myToken ? myToken.position : null);
  // p08: a ruler started on a token's square measures that token's move, square by square, against its budget.
  const movementCounted = movementRule(campaign?.automation) === 'auto';
  // Grappled creatures a move takes along (map/grapples.ts), on for each new grapple; `leftBehind` holds the grapples switched off.
  const [leftBehind, setLeftBehind] = useState<ReadonlySet<string>>(new Set());
  const takenAlong = (token: Pick<Token, 'id' | 'characterId'>): Token[] =>
    grapplesOf(token, tokens, tableEffects, currentMap).filter((g) => !leftBehind.has(g.effectId)).map((g) => g.token);
  // Which tokens drag at half their speed: worked out as the tokens or the effects change, never as one is carried.
  const slowedByDrag = useMemo(() => slowedGrapplers(currentMap, tokens, tableEffects, leftBehind), [currentMap, tokens, tableEffects, leftBehind]);
  // Whom a move goes round or through, as far as this page knows.
  const creaturesOnMap = useMemo(() => ({ sides, isDown: (t: Token) => isTokenDowned(t, characterHpCache) }), [sides, characterHpCache]);
  // The walls a move is judged by (backend services/movement.ts): those drawn but open doors, and the walls spells raise that every player is sent.
  const moveWalls = useMemo(() => {
    if (!mapFrame || !areaFrame || (campaign?.gameSystem ?? GameSystem.FIFTH_EDITION) !== GameSystem.FIFTH_EDITION) return undefined;
    const raised = areaWalls(mapAreas.areas.filter((a) => a.audience === 'ALL' && !a.hiddenFromPlayers), areaFrame).filter((w) => w.blocksMovement);
    return wallSteps([...wallSegments.filter((w) => w.type !== 'door-open'), ...raised], mapFrame);
  }, [mapFrame, areaFrame, campaign?.gameSystem, wallSegments, mapAreas.areas]);
  const movePath = useMovePath(currentMap, tokens, showRuler ? effectiveRulerOrigin : null, selectedTokenId, areaTerrain, movementCounted, areaCosts, slowedByDrag, magicTerrain, socket, creaturesOnMap, moveWalls, groundWithout);
  // A token being carried, against the same budget (heldOver, below).
  const heldTurn = useTurnMovement(draggedToken?.id);
  const heldPath = useMovePath(currentMap, tokens, (draggedToken && tokens.find((t) => t.id === draggedToken.id)?.position) ?? null, draggedToken?.id ?? null, areaTerrain, movementCounted, areaCosts, slowedByDrag, magicTerrain, socket, creaturesOnMap, moveWalls, groundWithout);
  const actingTokenId = useGameStore((s) => (s.combat.active ? s.combat.currentTokenId : null));


  /**
   * Play a brief ethereal audio cue when the spirit layer is toggled.
   * Uses Web Audio API to synthesise a ghostly tone — no external file required.
   *
   * entering=true  → rising tone  (crossing into the spirit realm)
   * entering=false → falling tone (returning to the material plane)
   */
  const playEtherealTransition = useCallback((entering: boolean) => {
    try {
      // Create AudioContext lazily so it survives browser autoplay restrictions
      // (the toggle always happens after a user gesture, so the context can start)
      if (!audioCtxRef.current) {
        audioCtxRef.current = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
      }
      const ctx = audioCtxRef.current;
      if (ctx.state === 'suspended') ctx.resume();

      // Two slightly-detuned triangle oscillators produce a gentle ethereal "beating" wobble
      const osc1 = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      const gain = ctx.createGain();
      const filter = ctx.createBiquadFilter();

      osc1.type = 'triangle';
      osc2.type = 'triangle';

      // Lowpass filter softens the tone so it feels distant / ghostly
      filter.type = 'lowpass';
      filter.frequency.value = 900;
      filter.Q.value = 0.8;

      osc1.connect(gain);
      osc2.connect(gain);
      gain.connect(filter);
      filter.connect(ctx.destination);

      const now = ctx.currentTime;
      const lo = 196;  // G3
      const hi = 392;  // G4 (one octave up)

      if (entering) {
        // Crossing into spirit realm — ascending, ethereal
        osc1.frequency.setValueAtTime(lo,      now);
        osc1.frequency.linearRampToValueAtTime(hi, now + 1.2);
        osc2.frequency.setValueAtTime(lo + 1,  now);   // 1 Hz detune → slow wobble
        osc2.frequency.linearRampToValueAtTime(hi + 1, now + 1.2);
      } else {
        // Returning to material plane — descending, fading
        osc1.frequency.setValueAtTime(hi,      now);
        osc1.frequency.linearRampToValueAtTime(lo, now + 1.2);
        osc2.frequency.setValueAtTime(hi + 1,  now);
        osc2.frequency.linearRampToValueAtTime(lo + 1, now + 1.2);
      }

      // Gentle fade-in → sustain → fade-out envelope (kept quiet — ambient, not jarring)
      gain.gain.setValueAtTime(0,    now);
      gain.gain.linearRampToValueAtTime(0.07, now + 0.5);
      gain.gain.setValueAtTime(0.07, now + 1.0);
      gain.gain.linearRampToValueAtTime(0,    now + 1.8);

      osc1.start(now);
      osc2.start(now);
      osc1.stop(now + 1.8);
      osc2.stop(now + 1.8);
    } catch {
      // Audio not available — silently degrade
    }
  }, []);

  // ============================================
  // Canvas Sizing
  // ============================================

  /**
   * Update canvas size to match container
   */
  const updateCanvasSize = useCallback(() => {
    // The browser's zoom changes the ratio and fires the window's resize.
    setDeviceRatio(readDeviceRatio());
    if (!containerRef.current) return;

    const rect = containerRef.current.getBoundingClientRect();
    setCanvasSize({ width: rect.width, height: rect.height });
  }, []);

  /**
   * Handle container/window resize.
   * The container also changes size WITHOUT a window resize when the
   * session layout panels are dragged or collapsed, so observe the
   * element directly; the window listener stays as a fallback.
   */
  useEffect(() => {
    updateCanvasSize();

    const handleResize = () => {
      updateCanvasSize();
    };

    window.addEventListener('resize', handleResize);

    const container = containerRef.current;
    const observer = new ResizeObserver(handleResize);
    if (container) observer.observe(container);

    return () => {
      window.removeEventListener('resize', handleResize);
      observer.disconnect();
    };
  }, [updateCanvasSize]);

  /**
   * A window moved to a screen of another density changes the ratio and
   * usually not the size, so no resize reports it. A query for the current
   * resolution stops matching then; it is asked again for the new ratio.
   */
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    let query: MediaQueryList | null = null;
    const onChange = () => {
      setDeviceRatio(readDeviceRatio());
      listen();
    };
    const listen = () => {
      query?.removeEventListener('change', onChange);
      query = window.matchMedia(`(resolution: ${readDeviceRatio()}dppx)`);
      query.addEventListener('change', onChange);
    };
    listen();
    return () => query?.removeEventListener('change', onChange);
  }, []);

  // ============================================
  // Map Image Loading
  // ============================================

  /**
   * Load the map's picture when the map or its picture changes. A new
   * picture for the map on screen takes the old one's place only once it
   * has loaded and decoded, in one frame, so every screen keeps the map and
   * its tokens meanwhile; if it does not load, the old one stays and the
   * error shows over it. Paint's copy, while it stands in the picture's
   * place, counts as a picture shown. A map with nothing drawn yet shows its
   * picture as soon as it has loaded.
   */
  const pictureMapId = currentMap?.id;
  const pictureUrl = shownUrl; // the map's own picture, or its night picture at night
  // While Paint holds its own copy of the picture, the page lets go of the
  // decoded one, so a large picture is held once; it is loaded again when
  // Paint lets go (map/paint/usePaintSurface.ts).
  const pictureHeld = paint.holdsPicture;
  // Paint's copy, on screen in the picture's place until the picture is
  // back: a picture loaded meanwhile is decoded ahead too.
  const paintSourceRef = useRef(paint.source);
  paintSourceRef.current = paint.source;
  // The level the picture is asked at (map/mapPictureLevel.ts): the first for
  // a new picture, higher once the view is zoomed in past what it resolves.
  const [levelAsked, setLevelAsked] = useState<{ url: string; level: PictureLevel } | null>(null);
  // Another picture starts again at the first level, this map's own when it is opened again too.
  if (levelAsked !== null && levelAsked.url !== pictureUrl) setLevelAsked(null);
  const pictureLevel = levelAsked !== null && levelAsked.url === pictureUrl ? levelAsked.level : FIRST_LEVEL;
  useEffect(() => {
    setFailedPicture(null);
    if (!pictureMapId || !pictureUrl || pictureHeld) {
      setLoadedPicture(null);
      return;
    }

    let current = true;
    const img = new Image();
    img.crossOrigin = 'anonymous'; // For CORS support
    // A climb is marked until its picture has been drawn, so a page iOS
    // closes for it is not sent up again (map/mapPictureLevel.ts).
    const assetId = extractAssetId(pictureUrl);
    const climb = pictureLevel !== FIRST_LEVEL && assetId !== null ? assetId : null;
    if (climb) markClimb(climb, pictureLevel);
    let settled: ReturnType<typeof setTimeout> | undefined;

    let shown = false;
    let decodeWait: ReturnType<typeof setTimeout> | undefined;
    const show = () => {
      if (!current || shown) return;
      shown = true;
      clearTimeout(decodeWait);
      setLoadedPicture({ mapId: pictureMapId, url: pictureUrl, image: img, level: pictureLevel });
      // Cleared once its first draws are well past (CLIMB_SETTLED_MS).
      if (climb) settled = setTimeout(() => clearClimb(climb, pictureLevel), CLIMB_SETTLED_MS);
    };
    img.onload = () => {
      if (mapImageRef.current === null && paintSourceRef.current === null) {
        show();
        return;
      }
      // A picture the browser will not decode ahead, or has not decoded in
      // PICTURE_DECODE_WAIT_MS, is shown anyway, and decoded on its first draw.
      decodeWait = setTimeout(show, PICTURE_DECODE_WAIT_MS);
      void img.decode().catch(() => undefined).then(show);
    };

    img.onerror = () => {
      if (climb) clearClimb(climb, pictureLevel);
      // A larger copy that did not load leaves the one drawn, and is not asked for again.
      if (climb && mapImageRef.current !== null) return;
      setFailedPicture({ mapId: pictureMapId, url: pictureUrl });
    };

    // The level goes on the address loaded, never on the map's own.
    img.src = pictureAddress(pictureUrl, pictureLevel);

    return () => {
      current = false;
      clearTimeout(decodeWait);
      clearTimeout(settled);
      if (climb) clearClimb(climb, pictureLevel);
      img.onload = null;
      img.onerror = null;
    };
  }, [pictureMapId, pictureUrl, pictureHeld, pictureLevel]);

  // A page left on purpose clears its climbs under way; one iOS closes cannot.
  useEffect(() => {
    window.addEventListener('pagehide', clearOwnClimbs);
    return () => window.removeEventListener('pagehide', clearOwnClimbs);
  }, []);

  // Climb a level when the view shows more of the map than the picture drawn
  // holds, as far as this device goes for it (map/mapPictureLevel.ts). Never
  // down again, and a drawn picture has only itself. Not before the map is
  // fitted: until then the view is at 100%, which would climb at once.
  const zoomNow = mapControls.zoom;
  const levelPicture = loadedPicture !== null && loadedPicture.url === pictureUrl && loadedPicture.mapId === pictureMapId ? loadedPicture : null;
  const frameSide = currentMap ? Math.max(currentMap.width, currentMap.height) * currentMap.gridSize : 0;
  useEffect(() => {
    if (!levelPicture || !pictureUrl || pictureKind === 'drawn' || !hasLevels(pictureUrl)) return;
    if (lastFittedMapIdRef.current !== levelPicture.mapId) return;
    const { image } = levelPicture;
    const natural = Math.max(image.naturalWidth || 0, image.naturalHeight || 0);
    const next = nextLevel(levelPicture.level, natural, frameSide, zoomNow * dpr, pictureLevels(pictureUrl).levels);
    if (next !== null && next !== pictureLevel) setLevelAsked({ url: pictureUrl, level: next });
  }, [levelPicture, pictureUrl, pictureKind, frameSide, zoomNow, dpr, pictureLevel]);

  // A picture this device was kept from climbing for says so once, as it opens.
  const toldKept = useRef(new Set<string>());
  useEffect(() => {
    if (!pictureUrl || !hasLevels(pictureUrl) || toldKept.current.has(pictureUrl) || !pictureLevels(pictureUrl).cut) return;
    toldKept.current.add(pictureUrl);
    showToast('This map is shown less sharp here: the page closed while loading it sharper last time.', 'info');
  }, [pictureUrl, showToast]);

  // ============================================
  // Spirit Layer Image Loading
  // ============================================

  const spiritMapId = currentMap?.id;
  const spiritUrl = currentMap?.spiritLayerUrl;
  useEffect(() => {
    if (!spiritMapId || !spiritUrl) return;

    const img = new Image();
    img.crossOrigin = 'anonymous';

    img.onload = () => setLoadedSpirit({ mapId: spiritMapId, url: spiritUrl, image: img });
    img.onerror = () => setLoadedSpirit(null);
    // Not climbed: a device that holds little keeps the first level of it.
    img.src = pictureAddress(spiritUrl, holdsLittle() ? FIRST_LEVEL : 'full');

    return () => {
      img.onload = null;
      img.onerror = null;
    };
  }, [spiritMapId, spiritUrl]);

  /** On a tablet or a phone upright the map fills the screen (fitToScreen's fill), round a player's own token; beside the Travel card the way, or before there is one the places, and the map goes on under the card. */
  const fitMap = () => {
    const area = fitAreaRef.current;
    if (currentMap && travel.open && !compact) {
      const frame = gridFrame(currentMap);
      const way = [...(currentMap.travel?.trail ?? []), ...travel.cells];
      const at = way.length > 1 ? way.map((cell) => cellCentre(cell, frame)) : tokens.filter((t) => t.type === TokenType.OBJECT).map((t) => tokenCentre(t, frame));
      if (at.length > 0) {
        const { zoom, pan } = partFit(area, openArea, currentMap, boundsOf(at));
        mapControls.setView(zoom, pan);
        return;
      }
    }
    mapControls.fitToScreen(area.width, area.height, fillFit && area.width === openArea.width, fitFocus(), area);
  };

  // ============================================
  // Auto-Fit: centre and fit a new map once its picture has loaded and the
  // canvas has a size
  // ============================================

  useEffect(() => {
    // Fit when the picture is ready and the canvas is measured, whichever
    // comes second, once per map. A resize after that leaves the view alone;
    // the Reset View button fits again.
    if (!mapShown || canvasSize.width === 0 || canvasSize.height === 0 || !currentMap?.id) return;
    if (lastFittedMapIdRef.current === currentMap.id) return;

    lastFittedMapIdRef.current = currentMap.id;
    fitMap();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mapControls is a new object each render; lastFittedMapIdRef keeps the fit to once per map
  }, [mapShown, currentMap?.id, canvasSize.width, canvasSize.height]);

  // ============================================
  // WebSocket Event Listeners
  // ============================================

  /**
   * The squares this page has sent by arrow key for each token, oldest
   * first, that the server has not echoed back yet. While a token has any,
   * its next arrow works from the last one (map/selection.ts,
   * settleArrowEcho). A refusal, a map switch or a rejoin ends every wait.
   */
  const arrowSentRef = useRef(new Map<string, Position[]>());
  // The handlers below are registered once and read the viewer's id here.
  const userIdRef = useRef(user?.id);
  userIdRef.current = user?.id;
  useEffect(() => {
    arrowSentRef.current.clear();
  }, [currentMap?.id, joinedEpoch]);
  useEffect(() => {
    if (!socket) return;
    const handleRefusal = () => arrowSentRef.current.clear();
    socket.onServerRefusal(handleRefusal);
    socket.onTokenMoveRefused(handleRefusal);
    return () => {
      socket.off('error', handleRefusal);
      socket.off('token.move.refused', handleRefusal);
    };
  }, [socket]);

  /**
   * Listen for token.moved events from other clients
   */
  useEffect(() => {
    if (!socket) return;

    // Applied only to the tokens of the map they are on (onMapTokens): a GM
    // preparing a map is still sent the table's, and one arriving while a
    // map's tokens are being read waits for them.
    const handleTokenMoved = (event: TokenMovedEvent) => {
      // A drag frame only moves where the token is drawn: nothing to keep for a read.
      useGameStore.getState().onMapTokens(event.mapId, () => applyTokenMoved(event), { hold: event.dragging !== true });
    };
    const applyTokenMoved = (event: TokenMovedEvent) => {
      // Read from the store (not a render closure) so rapid events that arrive
      // in the same macro-task all see the most recently mutated state.
      const store = useGameStore.getState();
      const token = store.tokens[event.tokenId];
      if (!token) return;
      // A drop while this page waits to hear back about arrow moves of the
      // token: its own echo of an earlier square is not drawn
      // (map/selection.ts).
      const sent = event.dragging ? undefined : arrowSentRef.current.get(event.tokenId);
      if (sent) {
        const settled = settleArrowEcho(sent, event, userIdRef.current);
        if (settled.sent.length > 0) arrowSentRef.current.set(event.tokenId, settled.sent);
        else arrowSentRef.current.delete(event.tokenId);
        if (!settled.draw) return;
      }
      // Glide from where it is drawn, which is where it is held while someone
      // carries it.
      const from = store.heldAt[event.tokenId] ?? token.position;

      // Start animation from current position to new position
      setAnimatingTokens((prev) => {
        const newMap = new Map(prev);
        newMap.set(event.tokenId, {
          fromX: from.x,
          fromY: from.y,
          toX: event.x,
          toY: event.y,
          startTime: Date.now(),
          duration: 200,
        });
        return newMap;
      });

      // Store writes are synchronous — subsequent handlers in the same
      // macro-task (e.g. token:appeared for NPCs) see the correct state. A
      // drag frame only moves where the token is drawn; sight, lighting and
      // explored memory follow it when it is put down.
      store.receiveTokenMove(event.tokenId, { x: event.x, y: event.y }, event.dragging === true, gridRef.current);
    };

    // Listen for token moved events.
    //
    // Subscribe through the client rather than the raw io instance: the client
    // keeps a registry and re-attaches on reconnect. Binding to `getSocket()`
    // directly meant this listener died with the socket it was attached to,
    // and since `socket` here is the stable singleton the effect never re-ran
    // to rebind — so remote token movement silently stopped arriving after any
    // reconnect until the page was reloaded.
    socket.onTokenMoved(handleTokenMoved);

    // Cleanup listener on unmount
    return () => {
      socket.off('token.moved', handleTokenMoved);
    };
  }, [socket, setAnimatingTokens]); // handler reads/writes via the store

  // ============================================
  // Map Change
  // Fade transition when currentMap changes +
  // WebSocket listener for remote map switches
  // ============================================

  // Trigger fade-out → fade-in when the active map changes.
  // Sync the prev-spirit ref so transition detection stays accurate.
  // playerSpiritVisible itself is set by loadCampaign (REST) or handleMapChanged (WS).
  useEffect(() => {
    setIsFading(true);
    prevPlayerSpiritVisibleRef.current = playerSpiritVisible;
    const t = setTimeout(() => setIsFading(false), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once per map switch; the spirit flag is only read then
  }, [currentMap?.id]);

  /** What a refused turn says; a ref, so the turns made once keep the newest. */
  const turnRefusedRef = useRef<(err: unknown) => void>(() => undefined);
  turnRefusedRef.current = (err) => showToast(apiErrorMessage(err) || 'Could not turn the token.', 'error');
  /**
   * A token's turns, sent one at a time (map/tokenTurns.ts), told each facing
   * the server sends by the map.changed listener below.
   */
  const [tokenTurns] = useState(() => createTokenTurns({
    send: ({ campaignId, mapId, tokenId }, rotation) => api.updateToken(campaignId, mapId, tokenId, { rotation }),
    show: ({ mapId, tokenId }, rotation) => useGameStore.getState().patchToken(tokenId, { rotation }, mapId),
    refused: (err) => turnRefusedRef.current(err),
  }));

  // Listen for map.changed events broadcast by the GM.
  //
  // Through the client, never the raw socket: the client rebuilds its socket
  // on a manual reconnect and re-attaches only what was registered with it.
  // Bound to `getSocket()` this listener died with the first socket, so after
  // the browser came back online a player never received another map change,
  // and with it the GM's Hide or Obscure.
  //
  // The handler is registered once, so it reads the role and the campaign's
  // spirit flag through refs: either can change without a reload, as in a GM
  // handover, and a former GM kept skipping the spirit-realm update below
  // while a new GM heard the crossing sound.
  const userRoleRef = useRef(userRole);
  userRoleRef.current = userRole;
  const spiritLayerEnabledRef = useRef(campaign?.spiritLayerEnabled);
  spiritLayerEnabledRef.current = campaign?.spiritLayerEnabled;
  useEffect(() => {
    if (!socket) return;

    const handleMapChanged = ({ mapData, spiritVisible: sv }: { mapId: string; mapData: CampaignMap; spiritVisible?: boolean }) => {
      // Each facing as the server stores it, another member's turn included,
      // for a refused turn of this page's to put back.
      for (const t of mapData.tokens ?? []) tokenTurns.heard({ mapId: mapData.id, tokenId: t.id }, t.rotation);
      // The table's map, which this page shows with its tokens unless the
      // GM is preparing another here; then only the table's map follows.
      if (!receiveTableMap(mapData)) return;
      letGoIfGone(mapData.id, (tokenId) => (mapData.tokens ?? []).some((t) => t.id === tokenId));

      // For non-GMs: track whether this player is personally in the spirit realm.
      // Play the ethereal audio cue if they are crossing in or out.
      if (userRoleRef.current !== 'GM' && sv !== undefined) {
        const prev = prevPlayerSpiritVisibleRef.current;
        if (sv !== prev) {
          prevPlayerSpiritVisibleRef.current = sv;
          setPlayerSpiritVisible(sv);
          // Only play for individual crossings that aren't covered by the global toggle handler
          // (global toggle already plays via handleSpiritLayerToggled)
          if (!spiritLayerEnabledRef.current) {
            playEtherealTransition(sv);
          }
        }
      }
    };

    socket.onMapChanged(handleMapChanged);
    return () => {
      socket.off('map.changed', handleMapChanged);
    };
  }, [socket, receiveTableMap, setPlayerSpiritVisible, playEtherealTransition, tokenTurns]);

  // ============================================
  // Spirit Layer WebSocket Listeners
  // ============================================

  useEffect(() => {
    if (!socket) return;

    const handleSpiritLayerToggled = (data: SpiritLayerToggledBroadcast) => {
      // Play ethereal audio cue — ascending when entering, descending when leaving
      playEtherealTransition(data.visible);
      // Fade spirit layer in/out over 0.5 s then restore
      setSpiritLayerOpacity(0);
      setTimeout(() => {
        updateCampaignSpiritLayer(data.visible);
        setSpiritLayerOpacity(1);
      }, 500);
    };

    const handleSpiritTokenToggled = (data: SpiritLayerTokenToggledBroadcast) => {
      // Only on the map it is on: the GM is told of a toggle on any map.
      useGameStore.getState().onMapTokens(data.mapId, () => {
        useGameStore.getState().patchToken(data.tokenId, { visible: data.visible });
      });
    };

    const handleSpiritStyleChanged = (data: { style: string }) => {
      // Update campaign.spiritLayerStyle for all clients in real time
      updateCampaignSpiritLayer(campaign?.spiritLayerEnabled ?? false, data.style);
    };

    // Through the client's own table, so these survive a rebuilt socket.
    socket.onSpiritLayerToggled(handleSpiritLayerToggled);
    socket.onSpiritLayerTokenToggled(handleSpiritTokenToggled);
    socket.onSpiritLayerStyleChanged(handleSpiritStyleChanged);

    return () => {
      socket.off('spirit_layer.toggled', handleSpiritLayerToggled);
      socket.off('spirit_layer.token.toggled', handleSpiritTokenToggled);
      socket.off('spirit_layer.style_changed', handleSpiritStyleChanged);
    };
  }, [socket, updateCampaignSpiritLayer, campaign?.spiritLayerEnabled, playEtherealTransition]);

  // ============================================
  // Vibe Tracker WebSocket Listener
  // ============================================

  useEffect(() => {
    if (!socket) return;

    const handleVibeUpdated = (data: VibeUpdatedBroadcast) => {
      updateVibe(data.period, data.hue, data.filter);
    };

    // Through the client's own table, so this survives a rebuilt socket.
    socket.onVibeUpdated(handleVibeUpdated);
    return () => {
      socket.off('vibe.updated', handleVibeUpdated);
    };
  }, [socket, updateVibe]);

  // ============================================
  // Load Walls & Fog on Map Change
  // ============================================
  useEffect(() => {
    // A fresh undo history per map: one carried over from the previous map
    // would undo the new map's walls into the old map's.
    if (!currentMap) {
      resetWallHistory([]);
      resetLights([]);
      setFogState(null);
      setRevealedCells(null);
      return;
    }

    // Load wall segments and light sources from the map response (included in GET /maps/:id)
    resetWallHistory((currentMap.wallSegments as WallSegment[] | undefined) ?? []);
    resetLights((currentMap.lights as LightSource[] | undefined) ?? []);

    // Drop the offscreen lighting canvases when the map changes
    lightingOffscreenRef.current = null;
    lightCoverageOffscreenRef.current = null;
    lightOnlyOffscreenRef.current = null;
    greyOffscreenRef.current = null;
    lightingCompositeRef.current = null;
    // A change to the same map's walls or lights arrives through the socket;
    // loading them here again would wipe the GM's undo history.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- loads once per map switch
  }, [currentMap?.id]);
  useEffect(() => releaseMoving, [currentMap?.id]);

  // A new scale, grid size or picture size rewrites the walls and lights on the server: an older step would put back the old numbers, so undo starts afresh.
  const scale = currentMap
    ? [currentMap.gridSize, currentMap.feetPerSquare ?? 5, currentMap.pictureWidth ?? currentMap.width * currentMap.gridSize, currentMap.pictureHeight ?? currentMap.height * currentMap.gridSize].join(':')
    : null;
  const scaled = useRef({ mapId: currentMap?.id, scale });
  useEffect(() => {
    const was = scaled.current;
    scaled.current = { mapId: currentMap?.id, scale };
    if (was.mapId !== currentMap?.id || was.scale === scale) return;
    resetWallHistory(wallSegmentsRef.current);
    resetLights(lightSourcesRef.current);
  }, [currentMap?.id, scale, resetWallHistory, resetLights]);

  // The stored walls and lights are asked for once the campaign is joined,
  // and again after each rejoin, so a change missed while disconnected
  // arrives. The answers carry no operation id and are applied like any
  // other change.
  useWallLightRequest(socket, currentMap?.id, joinedEpoch);

  // Fog state is requested whenever the map changes or fog is switched on for
  // it (GMs get the full grid, players their revealed cells), once the socket
  // can be answered and again after a reconnect. Off: nothing to ask for.
  useFogStateRequest(socket, currentMap?.id, fogEnabled, joinedEpoch);

  // Explored memory: the ground this viewer's vision has covered on this map,
  // as the server remembers them. Whose memory depends on whose eyes: a
  // player's own, or the player the GM is previewing as; the GM's own view
  // explores as nobody.
  const explorationEnabled = currentMap?.explorationEnabled ?? true;
  const exploringAs = previewing ? previewMemoryUser(previewViewer, tokens, campaign?.memberships ?? []) : (isGM ? null : user?.id ?? null);
  const exploredWidth = currentMap?.width;
  const exploredHeight = currentMap?.height;
  const exploredGrid = currentMap?.gridSize;
  const exploredRaster = useMemo(
    () => (exploredWidth === undefined || exploredHeight === undefined ? null : partRaster({ width: exploredWidth, height: exploredHeight })),
    [exploredWidth, exploredHeight]
  );
  const { explored, addExplored } = useExploredMemory(
    socket,
    currentMap?.id,
    exploredRaster,
    explorationEnabled && (currentMap?.lightingEnabled ?? false),
    exploringAs,
    joinedEpoch
  );
  const exploredScratchRef = useRef<HTMLCanvasElement | null>(null);
  // Where the coverage of someone's own tokens is worked out while they stand in for others.
  const ownCanvasesRef = useRef<Pick<LightingDrawState, 'lightingCanvas' | 'coverageCanvas' | 'lightCanvas'>>({
    lightingCanvas: { current: null }, coverageCanvas: { current: null }, lightCanvas: { current: null },
  });
  const lastExploredReportRef = useRef(0);
  // What the last report was read from: the mist redraws the overlay ten times
  // a second, and nothing new is seen unless the sight or the memory changed.
  const lastExploredSourceRef = useRef<{ composite: unknown; explored: unknown }>({ composite: null, explored: null });
  const sightWalls = useMemo(() => wallSegments.filter(blocksSight), [wallSegments]);
  // The remembered ground as a picture, made again only when it or the walls
  // it ends at change; the lighting layer scales it to the map.
  const [memoryPicture] = useState(createMemoryPainter);
  const exploredPicture = useMemo(
    () => (explored && exploredWidth && exploredHeight && exploredGrid
      ? memoryPicture(explored, sightWalls, { w: exploredWidth * exploredGrid, h: exploredHeight * exploredGrid })
      : null),
    [explored, sightWalls, exploredWidth, exploredHeight, exploredGrid, memoryPicture, memoryEmptied] // eslint-disable-line react-hooks/exhaustive-deps
  );
  exploredPictureRef.current = exploredPicture;

  // ============================================
  // Wall & Fog WebSocket Listeners
  // ============================================
  // These listeners, and the pings' below, read only which map is open.
  const currentMapId = currentMap?.id;
  useEffect(() => {
    if (!socket) return;
    const socketInstance = socket.getSocket();
    if (!socketInstance) return;

    // Wall and light changes from the server. Each is applied unless it is
    // the echo of this page's own edit, which is drawn already: the GM's page
    // too, so a player's door toggle or a change made through the API reaches
    // it. They are carried into the whole undo history, so the GM's undo does
    // not put back what someone else changed. The role plays no part, so a
    // GM handover without a reload changes nothing here. A wall drag in
    // progress takes them too, so its drop does not put them back.
    const carryIncoming = (change: (walls: WallSegment[]) => WallSegment[]) => {
      carryWallHistory(change);
      carryIntoDrags(change);
    };
    const handleWallAdded = (data: { mapId: string; segment: WallSegment; opId?: string }) => {
      if (ownEdits.isOwn(data)) return;
      if (!currentMapId || data.mapId !== currentMapId) return;
      carryIncoming((walls) => walls.some((s) => s.id === data.segment.id)
        ? walls.map((s) => s.id === data.segment.id ? data.segment : s)
        : [...walls, data.segment]);
    };

    const handleWallRemoved = (data: { mapId: string; segmentId: string; opId?: string }) => {
      if (ownEdits.isOwn(data)) return;
      if (!currentMapId || data.mapId !== currentMapId) return;
      carryIncoming((walls) => walls.filter((s) => s.id !== data.segmentId));
    };

    const handleWallUpdated = (data: { mapId: string; segment: WallSegment; opId?: string }) => {
      if (ownEdits.isOwn(data)) return;
      if (!currentMapId || data.mapId !== currentMapId) return;
      carryIncoming((walls) => walls.map((s) => s.id === data.segment.id ? data.segment : s));
    };

    const handleWallsReplaced = (data: { mapId: string; segments: WallSegment[]; opId?: string }) => {
      if (ownEdits.isOwn(data)) return;
      if (!currentMapId || data.mapId !== currentMapId) return;
      // The full stored list, from another page, the API or walls:request.
      carryIncoming(() => data.segments);
    };

    const handleFogUpdated = (data: { mapId: string; fogState: FogState }) => {
      if (!currentMapId || data.mapId !== currentMapId) return;
      // Track newly-revealed cells for fade animation
      setFogState((prev) => {
        if (prev) {
          data.fogState.revealed.forEach((revealed, i) => {
            if (revealed && !prev.revealed[i]) {
              revealOpacityRef.current.set(i, 1.0); // Start fade animation
            }
          });
        }
        return data.fogState;
      });
    };

    // A change of the fog brings the tokens that come and go with its squares, in one step.
    const handleFogCells = (data: { mapId: string; revealedCells: number[]; tokens?: { appeared: Token[]; gone: string[] } }) => {
      for (const token of data.tokens?.appeared ?? []) handleTokenAppeared({ token, mapId: data.mapId });
      for (const tokenId of data.tokens?.gone ?? []) handleTokenDisappeared({ tokenId, mapId: data.mapId });
      if (!currentMapId || data.mapId !== currentMapId) return;
      setRevealedCells((prev) => {
        const newSet = new Set<number>(data.revealedCells);
        // Animate newly revealed cells
        newSet.forEach((idx) => {
          if (!prev?.has(idx)) revealOpacityRef.current.set(idx, 1.0);
        });
        return newSet;
      });
    };

    // Dynamic lighting: token entered this player's view (or moved while
    // visible). Store writes are synchronous, so if token:appeared fires for
    // multiple tokens in the same macro-task (server re-sync after player
    // move), each call builds on the previous result.
    const handleTokenAppeared = (data: { token: Token; mapId: string }) => {
      useGameStore.getState().onMapTokens(data.mapId, () => useGameStore.getState().revealToken(data.token));
    };

    // Dynamic lighting: token left this player's view
    const handleTokenDisappeared = (data: { tokenId: string; mapId: string }) => {
      useGameStore.getState().onMapTokens(data.mapId, () => {
        letGoIfGone(data.mapId, (tokenId) => tokenId !== data.tokenId);
        useGameStore.getState().removeToken(data.tokenId);
      });
    };

    // Dynamic lighting toggle broadcast from GM
    // Every per-map flag arrives on one event, so a GM changing any of them
    // in Edit Map or a control panel reaches every client at once.
    // Only the flags change, on the map as it is now: spreading the map this
    // listener captured put back a picture or grid size edited since.
    const handleSettingsUpdated = (data: { mapId: string; lightingEnabled: boolean; fogEnabled: boolean; globalIllumination: boolean; explorationEnabled: boolean } & Pick<CampaignMap, 'gridColor' | 'gridOpacity' | 'gridLineWidth' | 'gridLinesHidden'>) => {
      // The table's map or the one being prepared, whichever it names. The
      // grid's look is absent from an older server's payload: kept as it is.
      updateMap(data.mapId, (latest) => ({
        ...latest,
        lightingEnabled: data.lightingEnabled,
        fogEnabled: data.fogEnabled,
        globalIllumination: data.globalIllumination,
        explorationEnabled: data.explorationEnabled,
        gridColor: data.gridColor ?? latest.gridColor,
        gridOpacity: data.gridOpacity ?? latest.gridOpacity,
        gridLineWidth: data.gridLineWidth ?? latest.gridLineWidth,
        gridLinesHidden: data.gridLinesHidden ?? latest.gridLinesHidden,
      }));
    };

    socketInstance.on('token:appeared', handleTokenAppeared);
    socketInstance.on('token:disappeared', handleTokenDisappeared);
    socketInstance.on('map:settings:updated', handleSettingsUpdated);
    // The DM's, after a save of a scene's conditions: the attack preview reads them from the map. A player's come with the map.
    const handleSceneUpdated = ({ mapId, sceneConditions }: { mapId: string; sceneConditions: CampaignMap['sceneConditions'] | null }) =>
      updateMap(mapId, (latest) => ({ ...latest, sceneConditions: sceneConditions ?? [] }));
    socketInstance.on('map:scene:updated', handleSceneUpdated);

    // Light source events, applied unless they echo this page's own edit,
    // as for walls above.
    const handleLightAdded = (data: { mapId: string; light: LightSource; opId?: string }) => {
      if (ownEdits.isOwn(data)) return;
      if (!currentMapId || data.mapId !== currentMapId) return;
      setLightSources((prev) => prev.some((l) => l.id === data.light.id)
        ? prev.map((l) => l.id === data.light.id ? data.light : l)
        : [...prev, data.light]);
    };
    const handleLightRemoved = (data: { mapId: string; lightId: string; opId?: string }) => {
      if (ownEdits.isOwn(data)) return;
      if (!currentMapId || data.mapId !== currentMapId) return;
      setLightSources((prev) => prev.filter((l) => l.id !== data.lightId));
    };
    const handleLightUpdated = (data: { mapId: string; light: LightSource; opId?: string }) => {
      if (ownEdits.isOwn(data)) return;
      if (!currentMapId || data.mapId !== currentMapId) return;
      setLightSources((prev) => prev.map((l) => l.id === data.light.id ? data.light : l));
    };
    const handleLightsReplaced = (data: { mapId: string; lights: LightSource[]; opId?: string }) => {
      if (ownEdits.isOwn(data)) return;
      if (!currentMapId || data.mapId !== currentMapId) return;
      setLightSources(data.lights);
    };

    socketInstance.on('wall:added', handleWallAdded);
    socketInstance.on('wall:removed', handleWallRemoved);
    socketInstance.on('wall:updated', handleWallUpdated);
    socketInstance.on('walls:replaced', handleWallsReplaced);
    socketInstance.on('fog:updated', handleFogUpdated);
    socketInstance.on('fog:cells', handleFogCells);
    socketInstance.on('light:added', handleLightAdded);
    socketInstance.on('light:removed', handleLightRemoved);
    socketInstance.on('light:updated', handleLightUpdated);
    socketInstance.on('lights:replaced', handleLightsReplaced);

    return () => {
      socketInstance.off('token:appeared', handleTokenAppeared);
      socketInstance.off('token:disappeared', handleTokenDisappeared);
      socketInstance.off('map:settings:updated', handleSettingsUpdated);
      socketInstance.off('map:scene:updated', handleSceneUpdated);
      socketInstance.off('wall:added', handleWallAdded);
      socketInstance.off('wall:removed', handleWallRemoved);
      socketInstance.off('wall:updated', handleWallUpdated);
      socketInstance.off('walls:replaced', handleWallsReplaced);
      socketInstance.off('fog:updated', handleFogUpdated);
      socketInstance.off('fog:cells', handleFogCells);
      socketInstance.off('light:added', handleLightAdded);
      socketInstance.off('light:removed', handleLightRemoved);
      socketInstance.off('light:updated', handleLightUpdated);
      socketInstance.off('lights:replaced', handleLightsReplaced);
    };
  }, [socket, currentMapId, joinedEpoch, ownEdits, updateMap, carryWallHistory, carryIntoDrags, setLightSources, revealOpacityRef]);

  // ============================================
  // Map pings — receive, name, and expire
  // ============================================

  /**
   * Resolve a pinger's display name from state the client already holds — the
   * ping event carries only a user id. The campaign owner gets a GM membership
   * row on creation, so the roster covers everyone; an unresolved id just
   * draws the ping without a label rather than failing.
   */
  const resolvePingerName = useCallback((userId: string): string => {
    if (userId === user?.id) return user?.displayName ?? 'You';
    return campaign?.memberships?.find((m) => m.userId === userId)?.user?.displayName ?? '';
  }, [user?.id, user?.displayName, campaign?.memberships]);

  useEffect(() => {
    if (!socket) return;

    const timers: ReturnType<typeof setTimeout>[] = [];

    const handlePinged = (data: MapPingedBroadcast) => {
      // Ignore pings for a map this client isn't looking at.
      if (!currentMapId || data.mapId !== currentMapId) return;

      const id = `${data.userId}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const ping: ActivePing = {
        id,
        x: data.x,
        y: data.y,
        name: resolvePingerName(data.userId),
        color: playerColor(data.userId),
        startedAt: Date.now(),
      };

      // Cap the list as a client-side backstop to the server's rate limiter.
      setPings((prev) => [...prev.slice(-19), ping]);
      timers.push(setTimeout(() => {
        setPings((prev) => prev.filter((p) => p.id !== id));
      }, PING_DURATION_MS));
    };

    // Through the client's table, not the socket.io instance: a rebuilt
    // socket after a reconnect gets the listener back only this way.
    socket.onMapPinged(handlePinged);
    return () => {
      socket.off('map.pinged', handlePinged);
      timers.forEach(clearTimeout);
    };
  }, [socket, currentMapId, resolvePingerName]);

  // Switching maps drops any pings still in flight on the old one.
  useEffect(() => {
    setPings([]);
  }, [currentMap?.id]);

  // ============================================
  // Keyboard: Tab (ping), Escape, the token keys (map/keyboard.ts), and for
  // the GM the wall keys; Ctrl+Z (undo), Ctrl+Y / Ctrl+Shift+Z (redo) of a tool that is up
  // ============================================
  // The listener is added once and reads the tools as they are at the key
  // press, so a tool chosen since is the one Escape asks.
  const onMapKeyDown = useEffectEvent((e: KeyboardEvent) => {
    // Mistwarden, 2026-12-11: the table under a full-screen layer (Campaign
    // settings) is inert, and so are all of its keys, undo and zoom included.
    if (layersRef.current?.closest('[inert]')) return;
    // A key typed into a text box, a note or a dialog is left to it: none
    // of the shortcuts below apply.
    if (isTypingInto(e.target) || isTypingInto(document.activeElement)) return;

    // ── Tab: ping at the cursor ──────────────────────────────────────
    // Tab is the keyboard-navigation key and this listener is on `window`,
    // so it is claimed only while the map's focus stop has the keyboard (a
    // click on the map gives it) and the pointer is over the map. With focus
    // anywhere else, a panel divider or the page itself included, Tab keeps
    // navigating as normal. Beside the map's picture it pings nothing, like
    // the Ping button and a long-press.
    if (e.key === 'Tab' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
      const at = hoverMapPxRef.current;
      if (!at || !currentMap) return;
      if (document.activeElement !== layersRef.current) return;
      // Paint takes the map's keys: Tab moves on.
      if (inputOwner === 'paint') return;

      e.preventDefault();
      pingMapPx(at);
      return;
    }

    // ── Ctrl/Cmd + and -: zoom the map, not the page; Ctrl/Cmd 0 fits it ──
    if ((e.ctrlKey || e.metaKey) && !e.altKey && currentMap) {
      const zoomKey = e.key === '+' || e.key === '=' ? 'in' : e.key === '-' ? 'out' : e.key === '0' ? 'fit' : null;
      if (zoomKey) {
        e.preventDefault();
        if (zoomKey === 'in') mapControls.zoomIn(zoomCenter);
        else if (zoomKey === 'out') mapControls.zoomOut(zoomCenter);
        else mapControlActions.fit();
        return;
      }
    }

    if (e.key === 'Escape') {
      // A picker, a menu or a dialog that closed on this press has used it.
      if (e.defaultPrevented) return;
      // Each press lets go of one thing, the most transient first: a menu
      // open on the map, then the armed Ping, then a held token, then the
      // tools, then the selection.
      if (contextMenu || doorContextMenu) {
        closeTokenMenu();
        setDoorContextMenu(null);
        focusMap();
        return;
      }
      if (pingArmed) {
        setPingArmed(false);
        return;
      }
      if (draggedToken) {
        cancelHold();
        return;
      }
      // The tools are asked in this order. The measuring tools come last on
      // purpose: the AoE template is not mutually exclusive with the wall
      // and light tools, so it can sit armed while a wall is half-drawn.
      // Esc has to cancel the more transient thing first, or it would
      // quietly close the template instead.
      // The targets come before the Select tool: what was said, an area's pinned template (below), the marks, the choice.
      if (inputOwner === 'target' && (!aoeAnchor || useTargets.getState().refusal) && escapeTargets()) return;
      for (const tool of [paint.tool, teleport.tool, travel.tool, ...(inputOwner === 'summon' ? [summon.tool] : []), areaMove.tool, difficultTool.tool, shelterTool.tool, fogTool, wallTool, lightTool, drawTool.tool, measuring]) {
        if (tool.escape?.()) return;
      }
      // The result of the last action, with no choice open any more.
      if (escapeTargets()) return;
      if (selecting) {
        toggleSelect();
        return;
      }
      if (selectedTokenId) useGameStore.getState().selectToken(null);
      setTappedWith(null);
      return;
    }

    // While Paint is on, the keys every other tool takes are its own.
    if (paint.key(e, keyBelongsToMap(e, layersRef.current))) return;
    if (inputOwner === 'summon' && summon.key(e, keyBelongsToMap(e, layersRef.current))) return;

    // A GM's arrows, Ctrl+A, Delete and Backspace go to the wall selection
    // first, so the walls keep the arrows while the select tool holds some.
    if (isGM && currentMap && wallSelectKey(e)) return;

    // The keys that act on the selected token, behind their own guard; while targets are chosen they are theirs.
    if (targets.key(e) || tokenKey(e)) return;

    // The history of the tool that is up comes first; without a step in it the key is the table's Undo (UndoButton).
    // Shift (or Caps Lock) makes the key 'Z' in some browsers.
    const key = e.key.toLowerCase();
    if (!(e.ctrlKey || e.metaKey) || (key !== 'z' && key !== 'y')) return;
    const step = key === 'y' || e.shiftKey ? toolHistory?.redo : toolHistory?.undo;
    if (!step) return;
    e.preventDefault();
    // A held key would send faster than the server takes fog (it drops the rest).
    if (!e.repeat || toolHistory?.held) step();
  });
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => onMapKeyDown(e);
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // ============================================
  // Canvas Rendering
  // ============================================

  // Where this screen carries the token it holds, its mount and riders
  // stopping with it at the edge, or null while it carries none.
  // A group carried with it (the selected tokens) lands by the same rule
  // the drop uses (putDownGroup), so the preview and the landing agree.
  const heldHere = useMemo(() => {
    if (!draggedToken || !carrierSquare || !dragOffset || !currentMap) return null;
    const stored = tokens.find((t) => t.id === draggedToken.id) ?? draggedToken;
    const square = carriedSquare({ square: carrierSquare, offset: dragOffset, free: freeCarry }, stored.size, currentMap);
    const landing = carriedGroup ? groupLanding(tokens, carriedGroup, stored, square, currentMap, carrySnaps(freeCarry)) : null;
    return { token: stored, at: landing?.get(stored.id) ?? keepCoupledOnMap(tokens, stored, square, currentMap), landing };
  }, [draggedToken, carrierSquare, dragOffset, freeCarry, currentMap, tokens, carriedGroup]);
  // Where held tokens are drawn: others' drags as their frames place them,
  // with their mounts and riders (the store), and the mount and riders of
  // the token this screen carries, beside it, with the group it carries.
  const drawnHeldAt = useMemo(() => {
    if (!heldHere) return heldAt;
    const grid = currentMap ? gridFrame(currentMap) : null;
    let at = heldAt;
    for (const [id, square] of heldHere.landing ?? [[heldHere.token.id, heldHere.at] as const]) {
      const t = tokens.find((f) => f.id === id);
      if (!t) continue;
      at = shiftFollowers(tokens, at, id, square.x - t.position.x, square.y - t.position.y, { grid, from: t.position });
      if (id !== heldHere.token.id) at = { ...at, [id]: square };
    }
    return at;
  }, [heldHere, heldAt, tokens, currentMap]);
  // The rest of a carried group, drawn faded where it would land, as the carried token is.
  const carriedFaded = useMemo(
    () => (heldHere?.landing ? new Set([...heldHere.landing.keys()].filter((id) => id !== heldHere.token.id)) : null),
    [heldHere]
  );

  // Where held tokens' lights are drawn while lights follow a drag, or null
  // for none. Keyed by content, so a frame that moves nothing redraws nothing.
  const heldLightsKey = lightsFollow && currentMap?.lightingEnabled
    ? JSON.stringify(heldLightSquares(tokens, drawnHeldAt, heldHere ? { id: heldHere.token.id, at: heldHere.at } : null))
    : '[]';
  const heldLights = useMemo(() => {
    const entries = JSON.parse(heldLightsKey) as Array<[string, Position]>;
    return entries.length > 0 ? new Map(entries) : null;
  }, [heldLightsKey]);
  useEffect(() => {
    if (currentMap?.lightingEnabled) markDirty('overlay');
  }, [markDirty, heldLights, currentMap?.lightingEnabled]);

  // The map's Global light as it applies now: off while a time-of-day period
  // has lights decide, as the server decides what it sends (utils/lightsDecide.ts).
  const lightsDecideBy = lightsDecidingPeriod(campaign);
  const globalLightNow = effectiveGlobalIllumination(currentMap?.globalIllumination ?? true, campaign);
  /**
   * The visibility rule's inputs for a set of viewer tokens on this map, from
   * the memoized raycasts. The token layer (what to draw in preview), the
   * lighting layer and the door filter all ask this, so they cannot disagree.
   * `seesAll` is the GM's lighting preview, which has no viewer: every light a
   * token carries counts, still only those a player could be sent (visible, on
   * the material plane), as a light on a hidden token never shines for one.
   */
  const ruleFor = useCallback((myTokens: readonly Token[], viewport: Viewport, held: ReadonlyMap<string, Position> | null = null, seesAll = false) => {
    const globalIllumination = globalLightNow;
    const inside: InsideFn = (p, poly) => poly.points.length >= 3 && insidePolygon(p, poly);
    // Lights tokens carry, at their centres. Like sight, a light moves when
    // its token is put down, unless `held` places it where a hand carries it
    // (the lighting layer's drag preview). A player holds only
    // the tokens the server sends; a GM preview holds every token, so only
    // those the previewed player could be sent bear a light (visible, on
    // their plane).
    const pool = isGM ? tokensShownInPreview(tokens, () => true, null, viewport, previewedPlane) : tokens;
    const bearers = pool.flatMap((t) => (t.light?.enabled === true
      ? [{ id: t.id, invisible: lightOfHidden(t, sides), light: { ...t.light, id: `carried:${t.id}`, ...tokenCentre({ size: t.size, position: held?.get(t.id) ?? t.position }, viewportFrame(viewport)) } }]
      : []));
    const carried: LightSource[] = bearers.map((b) => b.light);
    const mapLights = spellLights.length > 0 ? [...lightSources.filter((l) => l.enabled), ...spellLights] : lightSources.filter((l) => l.enabled);
    const candidates = carried.length > 0 ? [...mapLights, ...carried] : mapLights;
    const all = visionCacheRef.current.compute(myTokens, candidates, wallSegments, viewport, { globalIllumination });
    const viewers: Viewer[] = myTokens.map((t, i) => ({
      cx: all.tokenSight[i].cx,
      cy: all.tokenSight[i].cy,
      sight: all.tokenSight[i].poly,
      ...sensesOf(t, viewport.gridSize),
      selfPx: (Math.max(t.size.width, t.size.height) / 2) * viewport.gridSize,
    }));
    // A carried light shines for this viewer only while its bearer is theirs
    // or in their line of sight (carriedLightCounts): what the server counts.
    const mine = new Set(myTokens.map((t) => t.id));
    const keep = candidates.map((l, i) => seesAll || i < mapLights.length
      || carriedLightCounts(mine.has(bearers[i - mapLights.length].id), l, viewers, inside, bearers[i - mapLights.length].invisible, darknessFn));
    const enabledLights = carried.length > 0 ? candidates.filter((_, i) => keep[i]) : candidates;
    const vision = carried.length > 0 ? { ...all, lightVision: all.lightVision.filter((_, i) => keep[i]) } : all;
    const lits: Lit[] = enabledLights.map((l, i) => ({
      cx: l.x,
      cy: l.y,
      reach: vision.lightVision[i].poly,
      brightPx: l.brightRadius * viewport.gridSize,
      dimPx: l.dimRadius * viewport.gridSize,
    }));
    // Closed doors lie exactly on a sight polygon's boundary, so each viewer
    // tests the point nudged 2px toward itself, as the door filter always has.
    // `invisible`: the point is a creature invisibility hides (hiddenByInvisibility), seen only by the viewers that perceive it (isSeenToken).
    const canSee = (x: number, y: number, invisible = false) => viewers.some((v) => {
      const dx = v.cx - x;
      const dy = v.cy - y;
      const d = Math.hypot(dx, dy) || 1;
      return isSeenToken({ x: x + (dx / d) * 2, y: y + (dy / d) * 2 }, invisible, [v], lits, globalIllumination, inside, darknessFn);
    });
    return { vision, enabledLights, globalIllumination, canSee, darkness, fog };
  }, [lightSources, spellLights, wallSegments, globalLightNow, isGM, tokens, sides, previewedPlane, darknessFn, darkness, fog]);

  /**
   * Who is asking which doors the map offers (doorAccess.ts): the viewer's
   * role, and on a lit map what their own tokens can see, by the rule the
   * walls layer shows doors by.
   */
  const doorViewer = useCallback((): DoorViewer => {
    const lightingEnabled = currentMap?.lightingEnabled ?? false;
    // Manual fog as this player has it: the squares their screen shows.
    const fog = currentMap && !isGM && effectiveRevealedCells
      ? {
          grid: { fogCols: currentMap.width, fogRows: currentMap.height, cellPx: currentMap.gridSize, ...fogOrigin(gridFrame(currentMap)) },
          isRevealed: (cell: number) => effectiveRevealedCells.has(cell),
        }
      : null;
    if (!currentMap || !lightingEnabled || isGM) return { role: userRole, lightingEnabled, canSee: () => true, fog };
    const viewport: Viewport = {
      zoom: mapControls.zoom,
      panOffset: mapControls.panOffset,
      gridSize: currentMap.gridSize,
      mapWidth: currentMap.width,
      mapHeight: currentMap.height,
      ...viewportGrid(currentMap),
    };
    return { role: userRole, lightingEnabled, canSee: ruleFor(sightTokens(tokens, viewerOwn), viewport).canSee, fog };
  }, [currentMap, isGM, userRole, mapControls.zoom, mapControls.panOffset, ruleFor, tokens, viewerOwn, effectiveRevealedCells]);

  // Doors with no wall, fog or light tool up (map/tools/useDoorTool.ts).
  const { tool: doorTool, doorAt, setDoorType, knockDoor, hoveredDoorId, setHoveredDoorId } = useDoorTool({
    mapId: currentMap?.id, wallSegments, doorViewer, zoom: mapControls.zoom,
    wallMode, fogMode, lightMode, holdingToken: draggedToken !== null,
    // A press places the area, on a door too.
    tokenTakesClick: ({ gridPoint }) => choosing !== null || draggedToken !== null || getMovableTokenAtPosition(gridPoint.x, gridPoint.y) !== null,
    carryWallHistory, socket, ownEdits, showToast, markDirty,
    openMenu: (door, x, y) => setDoorContextMenu({ door, x, y, pressed: true }),
  });

  // What a player preview draws of the walls: a secret door is a wall, a locked one a closed one.
  const playersWalls = useMemo(() => (isGM ? wallSegments.map(wallForPlayers) : wallSegments), [isGM, wallSegments]);

  // Who notices a secret door, for the DM (map/DoorNotices.tsx).
  const doorNotices = useDoorNotices({ socket, isGM, mapId: currentMap?.id, walls: wallSegments, away: previewing, say: showToast });

  // A travel map (a square or hex miles wide): the party's route and the trail it has walked.
  const travel = useTravelRoute({ campaignId: campaign?.id, map: currentMap, tokens, isGM, now: gameDateOf(campaign?.calendar), opensAlone: !compact, zoom: () => mapControls.viewRef.current.zoom, reread: isPreparing ? refreshCurrentMap : undefined });
  const onTravelMap = isTravelMap(currentMap);
  /** The road ahead lies in unseen land: the fog tint rests while the route is planned. */
  const travelSight = travel.open || travel.drawing;
  /** The ways to and from the places, as this page draws them: names and the party's marker keep off them. */
  const travelWay = useMemo(() => [...(currentMap?.travel?.trail ?? []), ...(isGM && !previewing ? travel.cells : [])], [currentMap?.travel, isGM, previewing, travel.cells]);
  const travelSeen = useMemo(() => (isGM && !previewing ? tokens : tokens.filter((t) => t.visible)), [isGM, previewing, tokens]);
  const partyBeside = useMemo(() => (currentMap && onTravelMap ? partyAside(travelSeen, currentMap.travel?.trail ?? [], isGM && !previewing ? travel.cells : [], gridFrame(currentMap)) : null), [currentMap, onTravelMap, travelSeen, isGM, previewing, travel.cells]);
  /** The nights on the trail, and the one a mouse or a finger points at. */
  const travelNights = useMemo(() => (currentMap && onTravelMap && currentMap.travel?.nights ? nightMarks(currentMap.travel.nights, travelSeen, gridFrame(currentMap)) : []), [currentMap, onTravelMap, travelSeen]);
  const [nightSeen, setNightSeen] = useState<NightMark | null>(null);
  /** Where the names stand, for the tip at the end of a route being drawn. */
  const plateBoxesRef = useRef<MapBox[]>([]);
  /** What lies over a travel map within `openArea`, the Travel card and the rail (canvas pixels). */
  const [travelCover, setTravelCover] = useState<readonly MapBox[]>([]);
  const travelGoal = travel.cells[travel.cells.length - 1];
  const goalPlace = travelGoal && tokens.find((t) => !t.party && t.position.x === travelGoal.x && t.position.y === travelGoal.y);
  const travelOverlay = useMemo(() => (currentMap && onTravelMap ? {
    trail: currentMap.travel?.trail ?? [], aside: partyBeside, nights: travelNights, night: nightSeen && travelNights.includes(nightSeen) ? nightSeen : null,
    ...(isGM && !previewing && { goal: ((goalPlace?.size.width ?? 0) * currentMap.gridSize) / 2, route: travel.cells, days: travel.plan.days, tip: travel.drawing ? `${milesWords(travel.plan.miles)}, ${hoursWords(travel.plan.hours)}` : undefined }),
  } : null), [currentMap, onTravelMap, partyBeside, travelNights, nightSeen, goalPlace?.size.width, isGM, previewing, travel.cells, travel.plan, travel.drawing]);
  // p08: the DM's paint for difficult squares, and the Teleport card (opened from a token's menu).
  // Its paint is up while GM tools shows the Terrain tab (terrain mock 3), no other GM tool armed.
  const shelterTool = useShelterTool({
    on: isGM && gmTool?.kind === 'shelter', campaignId: campaign?.id, map: currentMap,
    onRefused: (message) => showToast(message, 'error'), onPutAway: () => setGmTool(null),
  });
  const sheltersFromWalls = useSheltersFromWalls({ map: currentMap, walls: wallSegments, areas: shelterTool.areas, save: shelterTool.save });
  const difficultTool = useDifficultTool({ isGM, shown: toolsShown && gmTool === null && gmTab === 'terrain', campaignId: campaign?.id, map: currentMap, updateMap, onRefused: (message) => showToast(message, 'error'), socket });
  const teleport = useTeleport({ mapId: currentMap?.id ?? null, isGM, socket, onWarning: (message) => showToast(message, 'warning') });
  // P8: Move on the tapped area's card, for an area its caster moves (Flaming Sphere, Moonbeam: area.move).
  const areaMove = useAreaMove({ mapId: currentMap?.id ?? null, areaId: selectedArea?.id ?? null, anchor: selectedArea ? { x: selectedArea.anchorX, y: selectedArea.anchorY } : null, socket });
  // The tapped area's picked landing square, drawn with its own outline while Move is armed.
  const areaTargetOverlay = useMemo(() => (selectedArea && areaFrame && areaMove.armed && areaMove.landing ? { area: selectedArea, to: areaMove.landing, frame: areaFrame } : null), [selectedArea, areaFrame, areaMove.armed, areaMove.landing]);
  // Forced movement (D2): token.push through the socket, for Push or pull...
  const pushToken = useCallback((data: ForcedMoveRequest) => (socket ? socket.pushToken(data) : Promise.resolve({ ok: false as const, error: 'Not connected.', local: true as const })), [socket]);
  const teleportToken = teleport.tokenId ? tokens.find((t) => t.id === teleport.tokenId) ?? null : null;
  const teleportInFight = useTurnMovement(teleport.tokenId) !== null;
  // The token gone from this viewer's map (removed, hidden): the card goes, and its tool takes no more presses.
  const teleportGone = teleport.tokenId !== null && teleportToken === null;
  const closeTeleport = teleport.close;
  useEffect(() => { if (teleportGone) closeTeleport(); }, [teleportGone, closeTeleport]);
  const teleportOverlay = useMemo(() => (teleportToken ? {
    token: teleportToken, rangeFt: teleport.check?.rangeFt ?? teleport.reach?.rangeFt ?? null, dest: teleport.dest, check: teleport.check, feetPerSquare: currentMap?.feetPerSquare ?? 5,
  } : null), [teleportToken, teleport.check, teleport.reach, teleport.dest, currentMap?.feetPerSquare]);

  // The GM's own view (map/gmView.ts). A wall or light tool always shows what it edits.
  const showMarkers = gmMarkers || wallMode !== null || lightMode !== null;
  // Not in a player preview, which is its own view, nor while fog is edited or
  // the picture painted: those need the plain map and the fog tint.
  const lightPreview = isGM && !previewing && gmLightPreviewOn && (currentMap?.lightingEnabled ?? false) && !paint.on && fogMode === null;
  // Kept between frames: the lighting composite is reused while its polygons are the same objects.
  const mapWidthPx = (currentMap?.width ?? 0) * (currentMap?.gridSize ?? 0);
  const mapHeightPx = (currentMap?.height ?? 0) * (currentMap?.gridSize ?? 0);
  const wholeMapSights = useMemo(() => [wholeMapSight(mapWidthPx, mapHeightPx)], [mapWidthPx, mapHeightPx]);

  // What the terrain takes from the map, by what it says: the grey copy below is made again when it changes, and every map.changed is a new map object.
  const groundLook = useByContent(useMemo(() => (currentMap ? { gridLinesHidden: currentMap.gridLinesHidden, grid: gridLookOf(currentMap), difficultCells: currentMap.difficultCells } : null), [currentMap]));

  /**
   * The terrain as this viewer has it, in map pixels: map image, grid and spirit imagery, with what
   * `underSpirit` draws. A player's remembered ground is a grey copy of it (drawLights.ts
   * drawRemembered), made again when this function changes: nothing in it may move by itself.
   */
  const paintGround = useCallback((ctx: CanvasRenderingContext2D, viewport: Viewport, visible: { minX: number; minY: number; maxX: number; maxY: number } | null, underSpirit?: () => void) => {
    if (!groundLook || !terrainSource) return;
    const renderIsGM = isGM && !previewing;
    // isInSpiritRealm is true if the campaign-wide toggle is on OR this
    // specific non-GM player has personally crossed into the spirit realm. A
    // preview is in it when the previewed viewer is.
    const spiritActive = campaign?.spiritLayerEnabled ?? false;
    const isInSpiritRealm = previewing
      ? previewedPlane === 'spirit'
      : spiritActive || (userRole !== 'GM' && playerSpiritVisible);

    // 1. Map image (Material Plane), or the picture being painted. Paint
    //    shows the material plane, without the GM's fog and the spirit
    //    layer, so what is painted is what is seen.
    drawMapImage(ctx, {
      mapImage: terrainSource,
      spiritActive: spiritActive && !paint.on,
      isGM: renderIsGM,
      gmViewBothPlanes,
    }, viewport);

    // 1b. The ground layer's drawings, under the grid. Only the GM may draw
    //     there, and nothing does: a drawn map is painted into its picture.
    drawDrawings(ctx, { drawings: mapDrawings.drawings, layer: 'GROUND', showGmOnly: renderIsGM, visible, cache: drawingCache }, viewport);

    // 2. Grid overlay
    if (showGrid && !groundLook.gridLinesHidden) {
      drawGrid(ctx, { ...groundLook.grid, visible }, viewport);
    }
    // 2b. The squares of difficult terrain (p08), for everyone.
    drawDifficult(ctx, groundLook.difficultCells, viewport);
    if (travelOverlay && (!isGM || previewing)) drawTravel(ctx, travelOverlay, viewport);

    underSpirit?.();

    // 4. Spirit layer image (the Ethereal Plane)
    if (spiritLayerImage && !paint.on) {
      drawSpiritLayer(ctx, {
        spiritLayerImage,
        spiritLayerOpacity,
        spiritActive,
        isInSpiritRealm,
        isGM: renderIsGM,
        gmViewBothPlanes,
      }, viewport);
    }
  }, [campaign?.spiritLayerEnabled, groundLook, drawingCache, gmViewBothPlanes, isGM, mapDrawings.drawings, paint.on, playerSpiritVisible, previewedPlane, previewing, showGrid, spiritLayerImage, spiritLayerOpacity, terrainSource, travelOverlay, userRole]);
  // The overlay holds that copy.
  useEffect(() => {
    if (exploredPicture) markDirty('overlay');
  }, [markDirty, exploredPicture, paintGround]);

  /**
   * Draw the TERRAIN layer (bottom canvas): map image, grid, manual fog,
   * spirit imagery. Static during a token drag. The three layers stack
   * terrain → tokens → overlay, which reproduces the old single-canvas draw
   * order exactly (fog under spirit/tokens, darkness over tokens, overlays
   * on top) — do not change the split without a screenshot comparison.
   */
  const drawTerrain = useCallback(() => {
    const canvas = terrainCanvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    clearLayer(ctx);

    // No map: the page's own empty state says so, over the cleared canvas.
    if (!currentMap || !terrainSource) return;

    const { zoom, panOffset, visible } = paintView();
    const viewport: Viewport = {
      zoom,
      panOffset,
      gridSize: currentMap.gridSize,
      mapWidth: currentMap.width,
      mapHeight: currentMap.height,
      ...viewportGrid(currentMap),
    };

    drawSaved(ctx, () => {
      applyViewport(ctx, viewport, dpr);

      paintGround(ctx, viewport, visible, () => {
        // 3. The GM's translucent fog, under the spirit layer and tokens so they
        //    stay visible through it. A player's fog is opaque and has to cover
        //    walls, doors and light glows too, so it is drawn on the overlay.
        //    Mistwarden: shown by the View menu's Fog tint, over the lighting
        //    preview too, and always while the fog tool is up.
        if (isGM && !previewing && !paint.on && !travelSight && (gmFogTintOn || fogMode !== null)) {
          drawFog(ctx, {
            isGM: true,
            fogState: effectiveFogState,
            revealedCells: null,
            revealOpacity: revealOpacityRef.current,
            mistTime: mist === 'flat' ? undefined : null,
          }, viewport);
        }
        // Over the GM's fog tint: the route runs where nobody has been yet.
        if (travelOverlay && isGM && !previewing) drawTravel(ctx, travelOverlay, viewport);
      });

      // 4b. The GM's lighting preview: the map as its lights fall, looking
      //     through no token, so nothing is explored. On this layer, under the
      //     tokens, so the GM's tokens, hidden ones too, stay in view over it.
      //     Carried lights shine where their tokens stand, not where a drag
      //     holds them: following a drag would redraw this layer every frame.
      if (lightPreview) {
        const rule = ruleFor([], viewport, null, true);
        const lit = drawDynamicLighting(ctx, {
          myTokens: [],
          enabledLights: rule.enabledLights,
          tokenVision: [],
          tokenSight: wholeMapSights,
          lightVision: rule.vision.lightVision,
          globalIllumination: rule.globalIllumination,
          darkness: rule.darkness,
          lightingCanvas: lightingOffscreenRef,
          coverageCanvas: lightCoverageOffscreenRef,
          lightCanvas: lightOnlyOffscreenRef,
          explored: null,
          ground: null,
          edgeCanvas: edgeOffscreenRef,
          blurCanvas: blurOffscreenRef,
          wideCanvas: wideOffscreenRef,
          greyCanvas: greyOffscreenRef,
          compositeCache: lightingCompositeRef,
          gmPreview: true,
          flames: flamesRef.current,
          still: prefersReducedMotion,
        }, viewport);
        if (!lit) drawAgainSoon();
      } else if (isGM && !previewing && flamesRef.current) {
        placeFlames(flamesRef.current, []);
      }
    });
  }, [lightPreview, gmFogTintOn, fogMode, ruleFor, wholeMapSights, mist, currentMap, terrainSource, paint.on, paintView, dpr, paintGround, effectiveFogState, previewing, isGM, revealOpacityRef, drawAgainSoon, prefersReducedMotion, travelOverlay, travelSight]);

  // What the token layer draws of a choice of targets, set below once its tool is.
  const targetDrawnRef = useRef<React.RefObject<TargetDrawn> | null>(null);

  /**
   * Draw the TOKENS layer (middle canvas): every token + the drag ghost.
   * The hot path — repaints each frame of a token drag. No raycasting here.
   */
  // The tokens the aimed template rings, as the overlay last drew it: the token layer moves their bar and name clear.
  const aimedRef = useRef<ReadonlySet<string>>(new Set());
  const drawTokensLayer = useCallback(() => {
    const canvas = tokenCanvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    clearLayer(ctx);
    if (!currentMap || !mapShown) return;

    const { zoom, panOffset } = paintView();
    const viewport: Viewport = {
      zoom,
      panOffset,
      gridSize: currentMap.gridSize,
      mapWidth: currentMap.width,
      mapHeight: currentMap.height,
      ...viewportGrid(currentMap),
    };

    drawSaved(ctx, () => {
      applyViewport(ctx, viewport, dpr);

      const renderIsGM = isGM && !previewing;

      // In Player Preview only the tokens that player would have are drawn:
      // their own, and what the visibility rule says they see. Hidden and
      // off-plane tokens, which the server never sends a player, are dropped.
      let drawn = tokens;
      if (previewing) {
        const rule = (currentMap.lightingEnabled ?? false) ? ruleFor(sightTokens(tokens, viewerOwn), viewport) : null;
        drawn = previewTokens(tokens, viewerOwn, previewControls, rule?.canSee ?? null, viewport, previewedPlane, previewReveals, previewSheets);
      }

      // 5. Tokens (+ drag ghost)
      const held = previewing ? (drawn.find((t) => t.id === draggedToken?.id) ?? null) : draggedToken;
      const heldPos = held
        ? (heldHere?.at ?? heldDrawnAt(
          tokens.find((t) => t.id === held.id) ?? held,
          carrierSquare && dragOffset ? { square: carrierSquare, offset: dragOffset, free: freeCarry } : null,
          currentMap,
        ))
        : null;
      // Where the carried token stands, for the cut a player's areas get around it (drawAreas.ts `sees`).
      carriedDotRef.current = held && heldPos
        ? { ...tokenCentre({ position: heldPos, size: held.size }, gridFrame(currentMap)), r: (Math.max(held.size?.width ?? 1, held.size?.height ?? 1) * currentMap.gridSize) / 2, mine: true }
        : null;
      plateBoxesRef.current = [];
      drawTokens(ctx, {
        travelWay: onTravelMap ? travelWay : undefined,
        travelMarks: onTravelMap ? [...travelNights.map((night) => moonAt(night, viewport.zoom)), ...travelRingAt(travelOverlay, viewport)] : undefined,
        partyAt: partyBeside?.at,
        plateBoxes: plateBoxesRef.current,
        // The canvas begins its margin before the map's box.
        nameRoom: onTravelMap ? {
          view: { x: openArea.x + margin.x, y: openArea.y + margin.y, w: openArea.width, h: openArea.height },
          covered: travelCover.map((box) => ({ ...box, x: box.x + margin.x, y: box.y + margin.y })),
        } : undefined,
        tokens: drawn,
        tokenImages,
        framingFor,
        animatingTokens,
        heldAt: drawnHeldAt,
        now: Date.now(),
        // In a preview the ghost is the token as the viewer is sent it, or
        // nothing when the viewer would not have it at all.
        draggedToken: held,
        heldDrawnAt: heldPos,
        hoverTokenId: hoverToken?.id ?? targetDrawnRef.current?.current.cursor ?? null,
        targets: targetDrawnRef.current?.current.look,
        aimed: aimedRef.current,
        revealedCells: previewRevealed,
        isGM: renderIsGM,
        gmShowSpiritTokens,
        gmViewBothPlanes,
        spiritAccentColor: getSpiritAccentColor(campaign?.spiritLayerStyle),
        characterHpCache: shownHp,
        isOwnToken: viewerOwn,
        currentTurnTokenId,
        // Held at mid-breath under reduced motion, where no pulse loop runs.
        pulsePhase: prefersReducedMotion ? 0.5 : pulsePhaseAt(Date.now()),
        peekTokenId,
        // While an action's target is chosen no ring is a selection's: around the caster of an area it would say "chosen".
        selectedTokenId: choosing === null ? selectedTokenId : null,
        selectedTokenIds: choosing === null ? selectedIdSet : null,
        heldFaded: carriedFaded,
        symbolSprites,
        classIcons,
        nameMode,
        hpNumbers,
        // A preview shows what the player is sent: no DM-only effect.
        effects: previewing ? previewEffects : tableEffects,
      }, viewport);
    });
  }, [symbolSprites, classIcons, nameMode, hpNumbers, tableEffects, previewEffects, currentMap, mapShown, paintView, dpr, campaign?.spiritLayerStyle, tokens, tokenImages, onTravelMap, travelWay, travelNights, travelOverlay, travelCover, openArea.x, openArea.y, openArea.width, openArea.height, margin, partyBeside, animatingTokens, drawnHeldAt, heldHere, draggedToken, dragOffset, carrierSquare, freeCarry, hoverToken, previewRevealed, viewerOwn, previewing, previewedPlane, ruleFor, gmShowSpiritTokens, gmViewBothPlanes, shownHp, currentTurnTokenId, prefersReducedMotion, peekTokenId, selectedTokenId, selectedIdSet, choosing, carriedFaded, isGM, previewControls, previewReveals, previewSheets]);

  /**
   * Draw the OVERLAY layer (top canvas): dynamic-lighting darkness, GM light
   * icons, walls, GM tool previews, ruler/AoE, fog brush cursor. This is also
   * the pointer-input surface. Memoized vision raycasting lives here.
   */
  const drawOverlay = useCallback(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    clearLayer(ctx);
    if (!currentMap || !mapShown) {
      if (flamesRef.current) placeFlames(flamesRef.current, []);
      return;
    }

    const { zoom, panOffset, visible } = paintView();
    const viewport: Viewport = {
      zoom,
      panOffset,
      gridSize: currentMap.gridSize,
      mapWidth: currentMap.width,
      mapHeight: currentMap.height,
      ...viewportGrid(currentMap),
    };

    drawSaved(ctx, () => {
      applyViewport(ctx, viewport, dpr);

      const renderIsGM = isGM && !previewing;
      // What the areas and the template lie under (drawAreas.ts onGround): a player on a lit map has only their own
      // tokens and those they see cut out, so no gap in an area tells where another stands.
      // Worked out where it is first asked for, not here: what throws before the lighting step would leave the map bare.
      let seen: ((x: number, y: number) => boolean) | undefined;
      const under = {
        tokenLayer: tokenCanvasRef.current, carried: carriedDotRef.current,
        // A gliding token where it is drawn now: both lists are `drawnTokens`, in its order.
        dotTokens: animatingTokens.size === 0 ? areaDotTokensRef.current : areaDotTokensRef.current.map((dot, i) => {
          const glide = animatingTokens.get(aoeAvoidRef.current[i].id);
          return glide ? { ...dot, drawn: glideCentre(glide, aoeAvoidRef.current[i].size, Date.now(), gridFrame(currentMap)) } : dot;
        }),
        sees: (areasShown || showAoE) && !renderIsGM && !previewing && currentMap.lightingEnabled ? (x: number, y: number) => (seen ??= doorViewer().canSee)(x, y) : undefined,
      };

      // Manual fog for a player is drawn whatever fails before it (below):
      // a step that throws must not leave the picture and the tokens under
      // the fog showing.
      let failed = false;
      // The template's size plate comes last (drawAoEOverlay).
      const aimPlates: Array<() => void> = [];
      // The aim and a Move pick lie over the placed areas, and still never on a player's fog.
      let aimed: string[] = [];
      const drawAim = () => {
        if (!showAoE && !areaTargetOverlay) return;
        ctx.save();
        if (!renderIsGM) clipOutFog(ctx, viewerRevealed, ownTokenCells, viewport);
        if (areaTargetOverlay) drawAreaMoveTarget(ctx, { ...areaTargetOverlay, spells: areaSpells, hits: areaShowRef.current.hits, lightMap: areaShowRef.current.hits && isLightPicture(mapImageRef.current) }, viewport);
        if (showAoE) {
          aimed = drawAoEOverlay(ctx, {
            ground: (draw) => onGround(ctx, areaFxCache, under, viewport.zoom, draw),
            config: aoeConfig,
            anchor: aoeAnchor,
            // Only offer the cursor as a stand-in anchor while it is actually over
            // the map — hoverCoords is the bounds-checked one. Without this an
            // un-pinned template draws out in the margin beside the map, which the
            // old grid-coordinate anchor ruled out for free.
            hoverMapPx: hoverCoords ? hoverMapPxRef.current : null,
            // Not bounds-checked: aiming a pinned template at something off the
            // edge of the map is legitimate.
            aimMapPx: aoeAimRef.current,
            hoverExact: aoeAltHeldRef.current || !aoeSnap,
            feetPerSquare: currentMap.feetPerSquare ?? 5,
            coneRule,
            turnEnd: turnEndPlaced,
            follows: auraPlaced,
            avoid: aoeAvoidRef.current,
            // While aiming the squares that are hit light up by themselves (ui-design-rules §5); once placed, only with the switch.
            hits: { areaHit: reachFrame?.areaHit, lineHit: reachFrame?.lineHit, cover: reachFrame?.cover },
            cast: castAimed ?? { spellId: areaChoices.spellId, label: areaChoices.label },
            lightMap: isLightPicture(mapImageRef.current),
            rgb: aimRgb,
            targets: areaDotTokensRef.current,
            sides: plateSides(areaFxCache),
            plates: aimPlates,
          }, viewport);
        }
        ctx.restore();
      };
      try {
        // 6. Dynamic lighting — raycast visibility darkness over tokens.
        //    GM always sees all; "Preview player view" simulates player vision.
        //    The vision polygons also feed the walls layer's door LOS filter.
        const lightingEnabled = currentMap.lightingEnabled ?? false;
        // Whether this viewer can make out a point, by the shared visibility rule.
        // Everything is seen until lighting says otherwise.
        let canSee: (x: number, y: number) => boolean = () => true;
        if (lightingEnabled && !renderIsGM) {
          // All the viewer's tokens keep their own square lit, so a blind one
          // is still shown to them; only those that see cast sight.
          const myTokens = tokens.filter(viewerOwn);
          const rule = ruleFor(sightTokens(tokens, viewerOwn), viewport, heldLights);
          canSee = rule.canSee;
          const lit = drawDynamicLighting(ctx, {
            myTokens,
            enabledLights: rule.enabledLights,
            tokenVision: rule.vision.tokenVision,
            tokenSight: rule.vision.tokenSight,
            lightVision: rule.vision.lightVision,
            globalIllumination: rule.globalIllumination,
            darkness: rule.darkness,
            fog: rule.fog,
            lightingCanvas: lightingOffscreenRef,
            coverageCanvas: lightCoverageOffscreenRef,
            lightCanvas: lightOnlyOffscreenRef,
            explored: explorationEnabled ? exploredPicture : null,
            ground: paintGround,
            moving: mapControls.movingRef.current,
            edgeCanvas: edgeOffscreenRef,
            blurCanvas: blurOffscreenRef,
            wideCanvas: wideOffscreenRef,
            greyCanvas: greyOffscreenRef,
            compositeCache: lightingCompositeRef,
            flames: flamesRef.current,
            still: prefersReducedMotion,
          }, viewport);
          if (!lit) drawAgainSoon();

          // Report what this viewer has just seen, at most every 300 ms, from the
          // coverage mask, which is this frame's whether it was drawn now or kept
          // from an earlier frame, to whoever's memory this is: the player's
          // own, or the player the GM is previewing. A preview writes too, so a
          // token the GM moves for an absent player still remembers its ground.
          // The party and an uncontrolled token explore as nobody, and write
          // nothing.
          // Never from a drag preview (heldLights): only the dropped, stored
          // state may record explored ground, as only it moves server sight.
          const now = Date.now();
          if (heldLights === null && exploringAs !== null && explorationEnabled && explored !== null && lightCoverageOffscreenRef.current
            && now - lastExploredReportRef.current >= 300
            && (lastExploredSourceRef.current.composite !== lightingCompositeRef.current
              || lastExploredSourceRef.current.explored !== explored)) {
            lastExploredReportRef.current = now;
            lastExploredSourceRef.current = { composite: lightingCompositeRef.current, explored };
            // Pixels that cannot be read back cost the report, not the darkness just drawn.
            try {
              const seen = exploredPartsFromCoverage(lightCoverageOffscreenRef.current, explored, exploredScratchRef);
              // Explored ground is its person's: what they see only through a character they stand in for is not theirs to keep.
              const own = (t: Token) => viewerOwn(t) && t.controlledBy === exploringAs;
              if (seen && tokens.some((t) => viewerOwn(t) && !own(t))) {
                const { vision, ...ownRule } = ruleFor(sightTokens(tokens, own), viewport);
                const ownCoverage = drawCoverage({ ...ownCanvasesRef.current, myTokens: tokens.filter(own), ...ownRule, ...vision }, viewport, { width: explored.cols, height: explored.rows });
                const mine = exploredPartsFromCoverage(ownCoverage, explored, exploredScratchRef);
                seen.forEach((byte, i) => { seen[i] = byte & (mine?.[i] ?? 0); });
              }
              const fresh = seen && newParts(seen, explored.parts);
              if (fresh) {
                addExplored({ ...explored, parts: fresh });
                // In reports the server takes: a first sight over a large map can
                // have more edges than one may name.
                const sock = socket?.getSocket();
                for (const runs of explorationReports(runsOf(fresh))) {
                  sock?.emit('exploration:reveal', { mapId: currentMap.id, frame: memoryFrame(currentMap), runs, userId: exploringAs });
                }
              }
            } catch (err) {
              console.error('What this viewer sees could not be reported:', errorSummary(err));
            }
          }
        }

        if (!renderIsGM && !lightingEnabled && flamesRef.current) placeFlames(flamesRef.current, []);

        // 7. GM light source markers, in the GM's own view only: a preview is a
        //    player's view, and a marker would give away every light on the map
        if (isGM && showMarkers) {
          drawLightIcons(ctx, {
            lights: lightSources,
            selectedLightId,
            lightMode,
            isGM: renderIsGM,
          }, viewport);
        }

        // 8. Wall segments — GM sees all (+ endpoint nodes while a wall tool is
        //    active); players see doors (LOS-filtered under dynamic lighting)
        drawWalls(ctx, {
          wallSegments: renderIsGM ? wallSegments : playersWalls,
          isGM: renderIsGM,
          wallColor,
          hoveredWallId,
          selectedWallIds,
          hoveredDoorId,
          showEndpoints: wallMode !== null,
          showMarkers,
          dragEndpoint: wallDragEndpointRef.current?.point ?? null,
          selectedEndpoint,
          lightingEnabled,
          canSee,
        }, viewport);

        // 9. GM wall-tool overlays
        if (isGM && wallMode === 'wall-draw' && wallInProgress.length > 0) {
          drawWallDrawOverlay(ctx, {
            wallInProgress,
            hoverMapPx: hoverMapPxRef.current,
            hoverCoords,
            wallType,
            snapPoint,
            findWallAtPoint,
          }, viewport);
        }
        if (isGM && wallMode === 'wall-split' && splitHoverPoint) {
          drawSplitPreview(ctx, splitHoverPoint, viewport);
        }
        if (isGM && wallMode === 'wall-erase') {
          drawEraseOverlay(ctx, {
            hoverMapPx: hoverMapPxRef.current,
            eraseRadius: WALL_ERASE_RADIUS,
            erasedIds: wallErasedIdsRef.current,
            wallSegments,
          }, viewport);
        }
        if (isGM && wallMode === 'wall-brush') {
          drawBrushOverlay(ctx, {
            points: wallBrushPointsRef.current,
            brushSize,
            hoverMapPx: hoverMapPxRef.current,
          }, viewport);
        }
        if (isGM && wallMode === 'wall-polygon' && polygonPoints.length > 0) {
          drawPolygonOverlay(ctx, {
            points: polygonPoints,
            hoverMapPx: hoverMapPxRef.current,
            closeRadius: POLYGON_CLOSE_RADIUS,
            snapPoint,
          }, viewport);
        }

        // 10. Measurement overlays
        // A finger's or a pen's pinned end, else the pointer's square; with
        // neither, a start a finger has just tapped is drawn alone, as a dot.
        const rulerTarget = rulerEnd ?? hoverCoords ?? (rulerStartByTouch ? effectiveRulerOrigin : null);
        if (showRuler && movePath && rulerTarget) {
          drawMovePath(ctx, { ...movePath, to: rulerTarget }, viewport);
        } else if (showRuler && effectiveRulerOrigin && rulerTarget) {
          drawRuler(ctx, {
            origin: effectiveRulerOrigin,
            target: rulerTarget,
            color: rulerColor,
            feetPerSquare: currentMap.feetPerSquare,
            diagonalRule: currentMap.diagonalRule,
          }, viewport);
        }
        if (teleportOverlay) drawTeleport(ctx, teleportOverlay, viewport);
        if (travelOverlay) drawTravelTip(ctx, travelOverlay, viewport, plateBoxesRef.current);
        if (summonOverlay) drawSummon(ctx, summonOverlay, viewport);
        // 11. Fog selection box — world space, so the snapped rectangle stays
        //     locked to the grid through pan and zoom.
        if (fogMode && isGM && fogGrid) {
          drawFogSelection(ctx, {
            mode: fogMode,
            fog: fogGrid,
            anchor: fogDragAnchorRef.current,
            cursor: fogDragCurrent,
            shape: fogShape,
            brushRadius: fogBrushSquares * (currentMap?.gridSize ?? 50),
            lasso: fogLasso,
          }, viewport);
        }

        // 11b. Wall selection — the dragged box and a ring around what is held,
        //      so a gathered selection reads as one thing before it is moved.
        if (wallMode === 'wall-select' && isGM) {
          drawWallSelection(ctx, viewport, {
            marquee: wallMarquee,
            selectedWallIds,
            wallSegments,
          });
        }
        // 11c. The Select tool's box, drawn as the wall selection's is.
        if (tokenBox) drawWallSelection(ctx, viewport, { marquee: tokenBox, selectedWallIds: NO_WALL_IDS, wallSegments: [] });
      } catch (err) {
        failed = true;
        // An area's drawing may have stopped with its clip on the scratch canvas.
        areaFxCache.scratch.current = null;
        throw err;
      } finally {
        // 12. Map pings — drawn last in world space, above the lighting darkness
        //     so a ping into an unlit corner is still visible. (The turn ring
        //     makes the opposite trade on purpose: it lives on the token layer
        //     so a hidden token's ring stays hidden.)
        // Manual fog for a player covers everything drawn so far on this layer
        // and the layers beneath: artwork, tokens, walls, doors and light glows.
        // Nothing under an unrevealed cell shows, except the cells the player's
        // own tokens stand on. Pings stay above it: a ping is a deliberate
        // signal from someone at the table, not a discovery.
        if (!renderIsGM) {
          // After a step that threw, the overlay holds the fog alone, drawn
          // in a fresh state: whatever that step left set (a clip, a
          // transform, its saves) would cut the fog short or move it.
          if (failed) {
            resetLayer(ctx);
            applyViewport(ctx, viewport, dpr);
            // The darkness went with the rest, and a lit map may have no painted fog.
            if (currentMap.lightingEnabled) {
              drawAllDark(ctx, viewport);
              drawAgainSoon();
            }
          }
          drawFog(ctx, {
            isGM: false,
            fogState: null,
            revealedCells: viewerRevealed,
            exemptCells: ownTokenCells,
            revealOpacity: revealOpacityRef.current,
            mistTime: mist === 'flat' ? undefined : mistOnScreen ? performance.now() : null,
          }, viewport);
          // The party's own marker, over the ground of a place still hidden too: the disc alone, so nothing around it shows.
          const marker = tokenCanvasRef.current && tokens.find((t) => t.party);
          if (marker) {
            const glide = animatingTokens.get(marker.id);
            const at = glide ? glideCentre(glide, marker.size, Date.now(), gridFrame(currentMap)) : tokenCentre(marker, gridFrame(currentMap));
            drawSaved(ctx, () => {
              ctx.beginPath();
              ctx.arc(at.x, at.y, (Math.max(marker.size?.width ?? 1, marker.size?.height ?? 1) * currentMap.gridSize) / 2 + TOKEN_RINGS_CLEARANCE / zoom, 0, Math.PI * 2);
              ctx.clip();
              ctx.setTransform(1, 0, 0, 1, 0, 0);
              ctx.drawImage(tokenCanvasRef.current!, 0, 0);
            });
          }
        }
      }

      // 13. The drawings, the topmost layer of the map: over the tokens, a
      //     player's fog and the lit darkness, so a table can plan over
      //     ground it cannot see. A drawing for the GM alone shows in the
      //     GM's own view only, never in a preview. They are kept as pixels
      //     and copied on, drawn again only when they or the view change, so
      //     a repaint for a ping or a stroke on its way strokes none of them.
      //     Then the strokes on their way, and the laser pointer and the
      //     pings on top.
      // Paint's strokes on their way, until the lift paints them into the picture.
      for (const preview of paintStrokes()) drawPaintPreview(ctx, preview);
      // The spell areas, with the drawings: over the fog and the darkness. A player's hand-painted fog still lies over every
      // cast and every area of another, as over the map: it is cut out of them (clipFog).
      const shownAreas = previewing ? shownInPreview(drawnAreas, casts.casters, aoeAvoidRef.current) : drawnAreas;
      if (reachFrame && (shownAreas.length > 0 || outlinesLeft(areaFxCache))) {
        drawAreas(ctx, {
          areas: shownAreas, frame: reachFrame, showGmOnly: renderIsGM, visible, plates: aimPlates,
          now: areasMoving ? performance.now() : null, motion: areasMoveHere && !prefersReducedMotion,
          selectedId: selectedAreaId, highlighted: areaHighlightRef.current, cache: areaFxCache,
          show: areaShowRef.current,
          lightMap: areaShowRef.current.hits && isLightPicture(mapImageRef.current),
          spells: areaSpells, ...under, holdPlates: draggedToken !== null,
          fog: renderIsGM || !viewerRevealed ? undefined : {
            lies: (area) => liesUnderFog(area, viewerId, ownsToken),
            punch: (g) => punchOutFog(g, viewerRevealed, ownTokenCells, viewport),
            clip: (g, near) => clipOutFog(g, viewerRevealed, ownTokenCells, viewport, near),
          },
          again: () => requestAnimationFrame(() => markDirty('overlay')),
        }, viewport);
      }
      drawAim();
      if (aimed.join() !== [...aimedRef.current].join()) {
        aimedRef.current = new Set(aimed);
        markDirty('tokens', 'overlay');
      }
      for (const draw of aimPlates) draw();
      drawMarkupLayer(ctx, { drawings: mapDrawings.drawings, showGmOnly: renderIsGM, visible, cache: drawingCache }, viewport);
      const previewNow = Date.now();
      const ownStroke = drawTool.inProgress();
      const shownPreviews = [...mapDrawings.previews.current.values(), ...(ownStroke ? [ownStroke] : [])];
      if (shownPreviews.length > 0) {
        drawDrawingPreviews(ctx, { previews: shownPreviews, now: previewNow, reducedMotion: prefersReducedMotion, showGmOnly: renderIsGM, laser: false }, viewport);
      }

      // The laser pointer goes over everything, with the pings: pointing is
      // a signal from someone at the table, as a ping is.
      if (shownPreviews.length > 0) {
        drawDrawingPreviews(ctx, { previews: shownPreviews, now: previewNow, reducedMotion: prefersReducedMotion, showGmOnly: renderIsGM, laser: true }, viewport);
      }

      if (pings.length > 0) {
        drawPings(ctx, { pings, now: Date.now(), reducedMotion: prefersReducedMotion }, viewport);
      }
      // The square under the terrain brush (terrain mock 1).
      if (difficultTool.painting && hoverCoords) drawBrushSquare(ctx, { x: Math.floor(hoverCoords.x), y: Math.floor(hoverCoords.y) }, viewport);
    });
  }, [difficultTool.painting, mist, mistOnScreen, currentMap, mapShown, paintView, dpr, tokens, lightSources, selectedLightId, lightMode, wallSegments, playersWalls, wallColor, hoveredWallId, selectedWallIds, hoveredDoorId, wallMode, selectedEndpoint, wallInProgress, wallType, brushSize, splitHoverPoint, polygonPoints, showRuler, rulerColor, effectiveRulerOrigin, rulerEnd, rulerStartByTouch, showAoE, aoeConfig, aoeAnchor, aoeSnap, turnEndPlaced, auraPlaced, hoverCoords, fogMode, isGM, fogGrid, viewerRevealed, viewerOwn, previewing, ruleFor, ownTokenCells, explorationEnabled, exploringAs, explored, exploredPicture, drawAgainSoon, heldLights, showMarkers, socket, fogDragCurrent, fogShape, fogBrushSquares, fogLasso, wallMarquee, tokenBox, pings, prefersReducedMotion, POLYGON_CLOSE_RADIUS, WALL_ERASE_RADIUS, addExplored, aoeAimRef, aoeAltHeldRef, findWallAtPoint, fogDragAnchorRef, revealOpacityRef, snapPoint, wallBrushPointsRef, wallDragEndpointRef, wallErasedIdsRef, mapDrawings.previews, mapDrawings.drawings, drawingCache, drawTool, paintStrokes, coneRule, drawnAreas, viewerId, ownsToken, casts, areasShown, animatingTokens, areasMoving, areasMoveHere, selectedAreaId, areaFxCache, movePath, teleportOverlay, summonOverlay, travelOverlay, areaTargetOverlay, aimRgb, areaSpells, doorViewer, draggedToken, markDirty, areaChoices.spellId, areaChoices.label, castAimed, reachFrame, paintGround, mapControls.movingRef]);

  // The lines of text being written and the area's card; the token bar and the corner handle add themselves below, while they show.
  anchoredRef.current = drawTool.textBox !== null || paint.textBox !== null || selectedArea !== null;

  // ── Layer draw dispatch + dirty-flag scheduling ──────────
  // A single rAF coalesces every repaint request; only the dirty layers
  // redraw, at most once each per frame. Replaces the old
  // `useEffect(() => render())` + ~25 imperative `render()` calls.
  const drawLayer = useCallback((layer: MapLayer) => {
    willDraw(layer);
    if (layer === 'terrain') drawTerrain();
    else if (layer === 'tokens') drawTokensLayer();
    else {
      const started = performance.now();
      checkOverlay();
      try { drawOverlay(); } finally { overlayDrawn(); }
      overlayMsRef.current = overlayMsRef.current * 0.9 + (performance.now() - started) * 0.1;
    }
  }, [willDraw, drawTerrain, drawTokensLayer, checkOverlay, overlayDrawn, drawOverlay]);
  drawLayerRef.current = drawLayer;

  // A travel map's route and trail, and the DM's fog tint that rests while the route is drawn.
  useEffect(() => { markDirty('terrain', 'overlay'); }, [travelOverlay, travelSight, markDirty]);

  // Structural changes (map identity; the view and the canvases' size are
  // useMovingView's) repaint every layer; so does this device's fog look (mist), which the GM's fog
  // draws in the terrain and a player's in the overlay.
  useEffect(() => {
    markDirty('terrain', 'tokens', 'overlay');
  }, [markDirty, currentMap, terrainSource, mist, prefersReducedMotion]);

  useEffect(() => {
    const repaint = () => markDirty('terrain', 'tokens', 'overlay');
    window.addEventListener(THEME_EVENT, repaint);
    return () => window.removeEventListener(THEME_EVENT, repaint);
  }, [markDirty]);

  // Terrain-only content.
  useEffect(() => {
    markDirty('terrain');
  }, [markDirty, lightPreview, gmFogTintOn, fogMode, showGrid, currentMap?.gridColor, currentMap?.gridOpacity, currentMap?.gridLineWidth, effectiveFogState, previewing, previewedPlane, spiritLayerImage, spiritLayerOpacity, mapDrawings.drawings]);

  // Spirit flags affect the base/spirit images (terrain) and spirit-token
  // alpha (tokens).
  useEffect(() => {
    markDirty('terrain', 'tokens');
  }, [markDirty, campaign?.spiritLayerEnabled, campaign?.spiritLayerStyle, playerSpiritVisible, gmViewBothPlanes]);

  // Token visuals — the hot path. Under dynamic lighting a token move also
  // shifts the viewer's vision, so repaint the overlay (darkness) too.
  useEffect(() => {
    markDirty('tokens');
    // The overlay's areas have the tokens cut out of them (drawAreas.ts), so they follow.
    if (currentMap?.lightingEnabled || areasShown) markDirty('overlay');
  }, [markDirty, areasShown, tokens, tokenImages, framingVersion, symbolSprites, classIcons, nameMode, hpNumbers, tableEffects, animatingTokens, shownHp, gmShowSpiritTokens, currentMap?.lightingEnabled, currentTurnTokenId, selectedTokenId, selectedIdSet, choosing, previewing, previewViewer]);

  // A hovered token looks different, but sees no more: the darkness stays as it is.
  useEffect(() => {
    markDirty('tokens');
    if (areasShown) markDirty('overlay');
  }, [markDirty, areasShown, hoverToken, peekTokenId]);

  // Publish this map's own token hover so the initiative tracker can tint the
  // matching row — the other half of the cross-highlight.
  useEffect(() => {
    useGameStore.getState().setPeekToken(hoverToken?.id ?? null, 'map');
  }, [hoverToken]);

  // The token drag ghost. Not the cursor's square: crossing empty squares changes no token.
  useEffect(() => {
    markDirty('tokens');
  }, [markDirty, draggedToken, dragOffset, carrierSquare]);

  // Cursor position drives, only when a cursor-tracking overlay tool is
  // active, its preview (overlay). Gating the
  // overlay keeps it static during a plain token drag — the win of layering.
  useEffect(() => {
    if (wallMode || showRuler || showAoE || fogMode || difficultTool.painting || (areasShown && draggedToken)) markDirty('overlay');
  }, [markDirty, hoverCoords, draggedToken, dragOffset, carrierSquare, wallMode, showRuler, showAoE, fogMode, difficultTool.painting, areasShown]);

  // The lighting preview is drawn from the lights and walls, on the terrain layer.
  useEffect(() => {
    if (lightPreview) markDirty('terrain');
  }, [markDirty, lightPreview, ruleFor]);

  // Overlay content — walls, lights, GM tools, measurement, pings, fog cursor.
  useEffect(() => {
    markDirty('overlay');
  }, [markDirty, showMarkers, wallSegments, wallColor, wallMode, wallInProgress, polygonPoints, hoveredWallId, selectedWallIds, hoveredDoorId, splitHoverPoint, selectedEndpoint, wallType, snapToGrid, brushSize, lightSources, selectedLightId, lightMode, gmPreviewPlayerView, showRuler, rulerOrigin, rulerEnd, rulerStartByTouch, rulerColor, effectiveRulerOrigin, showAoE, aoeConfig, aoeAnchor, aoeSnap, turnEndPlaced, auraPlaced, fogMode, fogDragCurrent, fogShape, fogLasso, fogState, viewerRevealed, previewing, ownTokenCells, exploredPicture, pings, mapDrawings.drawings, movePath, teleportOverlay, summonOverlay, areaTargetOverlay]);

  // ============================================
  // Token Hit Testing
  // ============================================

  /**
   * Whether this user owns or controls a token.
   *
   * Used for the fog exemption (you always see your own token), as a lighting
   * vision source, and by the visibility context below. It was written out
   * twice, identically, in two draw callbacks; one definition now.
   */
  /**
   * What this viewer can see — the same rule the token layer draws by.
   *
   * Hit testing goes by it too, so the panel names nothing the canvas does
   * not draw. A player is sent no token under the painted fog, so only a
   * preview covers any (drawnTokens below).
   */
  const tokenView = useMemo(
    () => ({
      isGM: userRole === 'GM',
      revealedCells: null,
      isOwnToken,
      gmShowSpiritTokens,
      mapWidth: currentMap?.width ?? 0,
      mapHeight: currentMap?.height ?? 0,
      grid: currentMap ? gridFrame(currentMap) : undefined,
    }),
    [userRole, isOwnToken, gmShowSpiritTokens, currentMap]
  );

  /**
   * The tokens the map draws for this viewer, as the token layer decides it:
   * in Player Preview what the preview shows, else every token this viewer
   * can see. A selection is made, said and acted on only among these, so it
   * never lands on a token the screen does not show.
   */
  const drawnTokens = useMemo((): Token[] => {
    if (!currentMap) return [];
    if (!previewing) return tokens.filter((t) => isTokenVisibleTo(t, tokenView));
    const viewport: Viewport = {
      zoom: mapControls.zoom,
      panOffset: mapControls.panOffset,
      gridSize: currentMap.gridSize,
      mapWidth: currentMap.width,
      mapHeight: currentMap.height,
      ...viewportGrid(currentMap),
    };
    const rule = (currentMap.lightingEnabled ?? false) ? ruleFor(sightTokens(tokens, viewerOwn), viewport) : null;
    const shown = previewTokens(tokens, viewerOwn, previewControls, rule?.canSee ?? null, viewport, previewedPlane, previewReveals, previewSheets);
    return shown.filter((t) => isTokenVisibleTo(t, {
      isGM: false,
      revealedCells: viewerRevealed,
      isOwnToken: viewerOwn,
      gmShowSpiritTokens,
      mapWidth: currentMap.width,
      mapHeight: currentMap.height,
      grid: gridFrame(currentMap),
    }));
  }, [currentMap, previewing, tokens, tokenView, mapControls.zoom, mapControls.panOffset, ruleFor, viewerOwn, previewControls, previewReveals, previewSheets, previewedPlane, viewerRevealed, gmShowSpiritTokens]);
  const drawnIds = useMemo(() => new Set(drawnTokens.map((t) => t.id)), [drawnTokens]);

  // A creature this screen does not draw leaves a player's selection: no list or card goes on naming it.
  useEffect(() => {
    if (!currentMap || isGM) return;
    const { selectedTokenIds: ids, selectTokens } = useGameStore.getState();
    const kept = ids.filter((id) => drawnIds.has(id) || !tokens.some((t) => t.id === id));
    if (kept.length !== ids.length) selectTokens(kept);
  }, [currentMap, isGM, drawnIds, tokens]);

  // What the tapped area covers: only tokens this screen draws (drawnTokens),
  // so a preview's list names nothing its map does not show.
  const areaCovers = useMemo(
    () => (selectedArea && reachFrame && currentMap
      ? tokensInPlacedArea(drawnTokens, selectedArea, reachFrame)
      : NO_TOKENS),
    [selectedArea, reachFrame, currentMap, drawnTokens]
  );
  const areaHighlightRef = useRef<Array<{ x: number; y: number; r: number }>>([]);
  areaHighlightRef.current = currentMap
    ? areaCovers.map((t) => ({
      ...tokenCentre(t, gridFrame(currentMap)),
      r: (Math.max(t.size?.width ?? 1, t.size?.height ?? 1) * currentMap.gridSize) / 2 + 3,
    }))
    : [];
  useEffect(() => markDirty('overlay'), [areaCovers, areaShow, areaSpells, aimRgb, markDirty]);
  // The tokens drawn, each dotted for the areas it stands in (drawAreas.ts).
  const areaDotTokensRef = useRef<DotToken[]>([]);
  // The tokens the area preview's size plate steps aside for: only those this viewer is drawn, so it never hints at a hidden one.
  const aoeAvoidRef = useRef<Token[]>([]);
  aoeAvoidRef.current = drawnTokens;
  areaDotTokensRef.current = currentMap && (drawnAreas.length > 0 || showAoE)
    ? drawnTokens.map((t) => ({ id: t.id, ...tokenCentre(t, gridFrame(currentMap)), r: (Math.max(t.size?.width ?? 1, t.size?.height ?? 1) * currentMap.gridSize) / 2, position: t.position, size: t.size, mine: viewerOwn(t) }))
    : [];
  const carriedDotRef = useRef<DotToken | null>(null);
  const areaShowRef = useRef(areaShow);
  areaShowRef.current = areaShow;

  /** Whether a map point lies on ground the viewer's hand-painted fog hides. */
  const underPlayerFog = (point: { x: number; y: number }) => {
    if (!viewerRevealed || !currentMap) return false;
    const frame = gridFrame(currentMap);
    const fog = { fogCols: frame.width, fogRows: frame.height, cellPx: frame.gridSize, ...fogOrigin(frame) };
    const cell = fogCellIndex(fogColAt(point.x, fog), fogRowAt(point.y, fog), fog);
    return !viewerRevealed.has(cell) && !ownTokenCells.has(cell);
  };

  /** The topmost placed area this viewer is shown under a map point, if any. */
  const areaAt = (point: { x: number; y: number }) => {
    if (!areaFrame) return null;
    // As drawn: on a player's fog only their own area and one that follows them, so a tap there opens no other's card.
    const gmView = isGM && !previewing;
    const hidden = !gmView && underPlayerFog(point);
    const shown = mapAreas.areas.filter((a) => (gmView || (a.audience === 'ALL' && !a.hiddenFromPlayers)) && areaDrawn(a, areaShow)
      && !(hidden && liesUnderFog(a, viewerId, ownsToken)));
    for (let i = shown.length - 1; i >= 0; i--) if (pointInArea(placedAreaPath(shown[i], areaFrame).hit, point)) return shown[i];
    return null;
  };

  // Place for everyone: the template as the preview shows it, stored with the panel's element and label.
  placeAreaRef.current = (anchor, aim) => {
    if (!currentMap) return;
    // An action's area goes to its choice, never onto the map: nothing is stored or shown to the table here.
    if (choosing === 'area') {
      const grid = gridFrame(currentMap);
      const { shape, sizeFt, widthFt } = aoeConfig;
      const exact = anchor.exact || isHexGrid(grid);
      placeTargetArea({ shape, sizeFt, widthFt: shape === 'line' ? widthFt ?? 5 : null, exact, anchorX: anchor.point.x, anchorY: anchor.point.y, angle: aim ? aimAngle(anchor.point, exact, aim, grid) : 0 });
      return;
    }
    const zone = areaChoices.zone(aoeConfig.shape, isGM);
    if (typeof zone === 'string') { showToast(zone, 'error'); return; }
    const frame = gridFrame(currentMap);
    // A trigger covers the one square clicked, whatever the template held (p10).
    const trigger = zone.kind === 'trigger';
    const exact = (!trigger && anchor.exact) || isHexGrid(frame);
    const shape = trigger ? 'cube' : aoeConfig.shape;
    const aimed = shape === 'cone' || shape === 'line';
    const placed: NewArea = {
      shape,
      anchorX: anchor.point.x,
      anchorY: anchor.point.y,
      angle: aimed && aim ? aimAngle(anchor.point, exact, aim, frame) : 0,
      sizeFt: trigger ? currentMap.feetPerSquare ?? 5 : Math.min(AREA_LIMITS.maxSizeFt, aoeConfig.sizeFt),
      widthFt: shape === 'line' ? Math.min(AREA_LIMITS.maxWidthFt, aoeConfig.widthFt ?? 5) : null,
      exact,
      element: areaChoices.element,
      label: areaChoices.label.trim() || null,
      spellId: areaChoices.spellId,
      audience: isGM && areaChoices.gmOnly ? 'GM' : 'ALL',
      ...zone,
      // A token chosen on another map is not followed here.
      followTokenId: tokens.some((t) => t.id === zone.followTokenId) ? zone.followTokenId : null,
    };
    mapAreas.place(placed);
    areaChoices.placed();
    // Wall of Fire's burning side: a trigger beside the DM's wall, on the same clock (map/spellWalls.ts).
    const burning = isGM && !trigger && areaChoices.burningSide && areaFrame ? burningSideArea(placed, areaFrame, areaChoices.burningSide) : null;
    if (burning) mapAreas.place(burning);
    // Faerie Fire's outline: a light following each token in the area, on the same clock (map/spellLights.ts).
    if (isGM && !trigger && areaChoices.tokenLight && reachFrame) for (const light of tokenLightAreas(placed, reachFrame, tokens, areaChoices.tokenLight)) mapAreas.place(light);
  };

  /** A spell's area in the AoE panel: its template, look and name, for everyone where the viewer may place one. */
  const applySpellAoE = (aoe: SpellAoE) => {
    setAoEConfig(aoe.config);
    // A sheet's Place area places an area, not a trigger (p10).
    areaChoices.setKind('area');
    areaChoices.applySpell(aoe);
    setAoEAnchor(null);
    if (mayDraw) setAoEPersist(true);
  };

  /**
   * Check if a grid coordinate is within a token's bounds
   */
  /**
   * The token the hover panel may name. In a preview that is only what the
   * preview draws, by the same shown-token rule and the previewed fog: the
   * GM's own lookup would name a hidden, unlit or fogged creature to a table
   * watching the projector.
   */
  const getHoverTokenAt = useCallback(
    (gridX: number, gridY: number): Token | null => {
      if (!currentMap) return null;
      if (!previewing) return pickTokenAt(tokens, gridX, gridY, tokenView);
      const viewport: Viewport = {
        zoom: mapControls.zoom,
        panOffset: mapControls.panOffset,
        gridSize: currentMap.gridSize,
        mapWidth: currentMap.width,
        mapHeight: currentMap.height,
        ...viewportGrid(currentMap),
      };
      const rule = (currentMap.lightingEnabled ?? false) ? ruleFor(sightTokens(tokens, viewerOwn), viewport) : null;
      const shown = previewTokens(tokens, viewerOwn, previewControls, rule?.canSee ?? null, viewport, previewedPlane, previewReveals, previewSheets);
      return pickTokenAt(shown, gridX, gridY, {
        isGM: false,
        revealedCells: viewerRevealed,
        isOwnToken: viewerOwn,
        gmShowSpiritTokens,
        mapWidth: currentMap.width,
        mapHeight: currentMap.height,
        grid: gridFrame(currentMap),
      });
    },
    [tokens, currentMap, tokenView, previewing, previewedPlane, mapControls.zoom, mapControls.panOffset, ruleFor, viewerOwn, viewerRevealed, gmShowSpiritTokens, previewControls, previewReveals, previewSheets]
  );

  const getTokenAtPosition = useCallback(
    (gridX: number, gridY: number): Token | null => {
      if (!currentMap) return null;
      return pickTokenAt(tokens, gridX, gridY, tokenView);
    },
    [tokens, currentMap, tokenView]
  );

  /**
   * Check if user can move a token (GM or owner only)
   */
  const canMoveToken = useCallback(
    (token: Token): boolean => {
      if (!campaign) return false;

      // GM can move any token (even when paused/inactive)
      if (userRole === 'GM') return true;

      // Players cannot move tokens when session is paused or inactive
      if (campaign.status === 'PAUSED' || campaign.status === 'INACTIVE') {
        return false;
      }

      // A player moves the tokens they control, the same rule the server
      // applies to the move; a character binding alone is not control, and a
      // spectator controls nothing.
      return controlsToken(token, user?.id, userRole);
    },
    [campaign, userRole, user?.id]
  );

  /**
   * The topmost token on a cell that this user is allowed to move.
   *
   * Distinct from `getTokenAtPosition`, which answers "what is drawn here" and
   * is what hovering and the context menu want. Picking a token up has to look
   * further down the stack: an NPC sharing the square is drawn on top of it, and
   * stopping at that NPC left a player unable to pick up their own token at all.
   *
   * In Player Preview only what the preview draws can be taken. The GM's own
   * view counts hidden creatures, so a click on a hidden creature's square
   * picked it up unseen and the next click put it down somewhere new.
   */
  const getMovableTokenAtPosition = useCallback(
    (gridX: number, gridY: number): Token | null => {
      if (!currentMap) return null;
      if (!previewing) return pickMovableTokenAt(tokens, gridX, gridY, canMoveToken, tokenView) ?? (travel.takesParty({ x: Math.floor(gridX), y: Math.floor(gridY) }) ? travel.party : null);
      // The drawn list holds the tokens as the viewer is sent them; the one
      // taken is the token as it is.
      const hit = pickMovableTokenAt(drawnTokens, gridX, gridY, canMoveToken);
      return hit ? tokens.find((t) => t.id === hit.id) ?? null : null;
    },
    [tokens, currentMap, canMoveToken, tokenView, previewing, drawnTokens, travel]
  );

  // ============================================
  // Mouse Event Handlers
  // ============================================

  // Helper: convert screen coords to map-space pixel coords (not grid coords)
  const screenToMapPx = (screenX: number, screenY: number) => {
    const { zoom, pan } = mapControls.viewRef.current;
    return { x: (screenX - pan.x) / zoom, y: (screenY - pan.y) / zoom };
  };

  // Throttle token move events to 60fps (~16ms)
  const lastMoveEmitRef = useRef<number>(0);
  const MOVE_THROTTLE_MS = 16;

  /**
   * A press the token tool took on the ground or on a token this viewer may
   * not move, until it lifts: where it began, whether the map has been
   * dragged since, and whether its lift clears the selection (a click on
   * empty ground does; a drag never does). `token`: the one it selected,
   * which its lift opens unless the map was dragged. `again`: a double
   * click's second, whose first may have moved the map from under it.
   */
  const groundPressRef = useRef<{ x: number; y: number; panned: boolean; clears: boolean; again?: boolean; mapPx?: { x: number; y: number }; token?: { token: Token; toggles: boolean; detail: number } } | null>(null);
  /** The press before opened a creature's block and may have moved the map: a double click's second press then picks nothing, as another creature may lie under it. */
  const movedMapRef = useRef(false);
  /**
   * A mouse button pressed on a token this viewer may move, not yet moved:
   * a click if it lifts (select, and open what openPressed says), a carry
   * once it moves past the slop.
   */
  const tokenPressRef = useRef<{ token: Token; x: number; y: number; detail: number; toggles: boolean; again: boolean } | null>(null);
  /** Select `token` alone, or with Shift, Cmd or Ctrl held add it to the selection or take it out. */
  const selectByPress = (token: Token, e: MapPointer | { shiftKey: boolean; metaKey: boolean; ctrlKey: boolean }) => {
    if (e.shiftKey || e.metaKey || e.ctrlKey) useGameStore.getState().toggleTokenSelected(token.id);
    else useGameStore.getState().selectToken(token.id);
  };
  /** What a press on `token` opens for this viewer (map/tokenPress.ts). */
  const pressOpens = (token: Token) =>
    tokenPressOpens(token, { role: userRole, userId: user?.id, previewing, controls: isOwnToken, characters: campaign?.characters });
  /** The whole of a token: its character's sheet, or its stat block. */
  const openWhole = (token: Token) => {
    const opens = pressOpens(token);
    if (opens === 'sheet') void tokenMenuActions.viewSheet(token);
    else if (opens === 'block') {
      useStatBlockCards.getState().open(token.id);
      // Out from under its own block, where its bar and the creatures beside it can be pressed.
      movedMapRef.current = !compact;
      if (!compact) keepInView(token, { ...openArea, width: openArea.width - besideRailPx(useStatBlockCards.getState().cards.length) });
    }
  };
  /**
   * A click or a tap that did not drag opens the token: its block, its sheet,
   * or the card (`selectionDetails`). A phone shows its small head first. Not
   * one that adds to the selection, a double-click's second, one with the
   * Select tool on, or a lift after a menu opened over the press.
   */
  const openPressed = (token: Token, { toggles, detail }: { toggles: boolean; detail: number }) => {
    if (toggles || detail >= 2 || selecting || contextMenu) return;
    if (compact) useStatBlockCards.getState().showHead(pressOpens(token) === 'card' ? null : token.id);
    else openWhole(token);
  };
  /** The selected tokens a drag of `token` carries with it: those this viewer sees and may move, while `token` is one of several selected. */
  const groupOf = (token: Token): string[] | null => {
    const ids = useGameStore.getState().selectedTokenIds;
    if (ids.length < 2 || !ids.includes(token.id)) return null;
    const store = useGameStore.getState().tokens;
    const group = ids.filter((id) => drawnIds.has(id) && !!store[id] && canMoveToken(store[id]));
    return group.length > 1 ? group : null;
  };

  /**
   * Put a token down on `square`: what a click does with a held token, and
   * an arrow key with the selected one. A player may not end a move where
   * another creature stands, which is checked here and nowhere else (see
   * `blockingTokensAt`): the move is refused with a note and a held token
   * goes back. Otherwise the table is told, the token is drawn there at
   * once, it stays selected, and a hold of it ends. `start` sends the
   * pick-up first, for a token that was not held, so the move is a drag's
   * pair and a drop the server refuses is put back on this screen. True when
   * the drop was sent. `besides` are the selected tokens moving with it,
   * whose old squares do not block it, and `others` where each of them goes,
   * sent with it: the server moves them all or none.
   */
  const putDown = (token: Token, at: Position, { start = false, besides, others = [] }: { start?: boolean; besides?: ReadonlySet<string>; others?: Array<{ token: Token; square: Position }> } = {}): boolean => {
    if (!currentMap) return false;
    // A rider and its mount stop together at the edge, where the server will put them.
    const square = keepCoupledOnMap(tokens, token, at, currentMap);
    // Two creatures do not share a square. The rules are blunt about it
    // (SRD 5.1, "Moving Around Other Creatures"): "Whether a creature is a
    // friend or an enemy, you can't willingly end your move in its space."
    // A token at zero hit points is treated as no longer holding its space,
    // so a body can be stood on — that part is a house rule, not something
    // the rules spell out.
    //
    // The GM is exempt. Stacking tokens on purpose — a rider on a mount, a
    // swarm, scenery being arranged — is ordinary GM work, and refusing it
    // would be an obstacle rather than a rule.
    //
    // Checked here on the client and nowhere else, deliberately: see
    // `blockingTokensAt`, which explains why enforcing this server-side would
    // turn a refused move into a way to find hidden creatures.
    if (userRole !== 'GM') {
      const standing = besides ? tokens.filter((t) => t.id === token.id || !besides.has(t.id)) : tokens;
      const blockedBy = blockingTokensAt(standing, token, square, characterHpCache, gridFrame(currentMap));
      if (blockedBy.length > 0) {
        // One the DM keeps from this player is not on this page: the server tells the DM of it.
        showToast(`${tokenDisplayName(blockedBy[0])} is already standing there.`, 'info');
        if (draggedToken?.id === token.id) cancelHold();
        markDirty('tokens');
        return false;
      }
    }

    // Emit token.move.end event
    const sendable = canEmit() && !!currentMap.id;
    if (sendable) {
      if (start) {
        const pickUp: TokenMoveStartEvent = { tokenId: token.id, mapId: currentMap.id };
        socket!.emitTokenMoveStart(pickUp);
      }
      // Not one put down beside it anyway, nor its own mount or rider.
      const apart = new Set([...others.map((o) => o.token.id), ...coupledIds(tokens, token.id)]);
      const dragged = takenAlong(token).map((t) => t.id).filter((id) => !apart.has(id));
      const event: TokenMoveEndEvent = {
        tokenId: token.id,
        mapId: currentMap.id,
        x: square.x,
        y: square.y,
        ...(others.length > 0 && { with: others.map((o) => ({ tokenId: o.token.id, x: o.square.x, y: o.square.y })) }),
        ...(dragged.length > 0 && { drag: dragged }),
      };
      socket!.emitTokenMoveEnd(event);
    } else {
      console.warn('⚠️ Cannot emit token.move.end - socket not connected');
    }

    // Update local token position; the token put down stays selected, with
    // the rest of a selection it is part of. Its mount or riders stay drawn
    // beside it until the server moves them too.
    for (const put of [{ token, square }, ...others]) {
      useGameStore.getState().holdFollowers(put.token.id, put.square, gridFrame(currentMap));
      useGameStore.getState().applyTokenMove(put.token.id, put.square);
    }
    if (!useGameStore.getState().selectedTokenIds.includes(token.id)) useGameStore.getState().selectToken(token.id);

    // Clear drag state
    if (draggedToken?.id === token.id || carryRef.current?.tokenId === token.id) endHold();
    console.log('✅ Token placed, state cleared');
    return sendable;
  };

  /**
   * Put down the selected tokens a drag or an arrow key moves together:
   * `lead` on `leadAt`, each of the others by the same step
   * (map/tokenGroup.ts), in one drop, so the server moves them all or, where
   * one may not (past a creature's speed on its turn), none. A mount and its
   * rider both selected are sent once, as the server moves the two together. `from` gives where a
   * member is taken to stand (the arrows' last square sent). The squares put
   * down, by id.
   */
  // shortcut: the server takes 200 tokens along in one drop (token.move.end `with`) and refuses more; send them in several if groups that large are wanted.
  const putDownGroup = (lead: Token, ids: readonly string[], leadAt: Position, snap: boolean, from: (t: Token) => Position = (t) => t.position, { leadStarts = false }: { leadStarts?: boolean } = {}) => {
    const placed = new Map<string, Position>();
    if (!currentMap) return placed;
    const store = useGameStore.getState().tokens;
    const standing = tokens.map((t) => (ids.includes(t.id) ? { ...t, position: from(t) } : t));
    const leadNow = { ...lead, position: from(lead) };
    const landing = groupLanding(standing, ids, leadNow, leadAt, currentMap, snap);
    const besides = new Set(ids);
    const memberOf = (id: string) => (id === lead.id ? lead : store[id]);
    // An arrow that moves nobody (the group at the edge) sends nothing; a drag's lead is still put down, ending its hold.
    if (leadStarts && ids.every((id) => { const t = memberOf(id); const sq = landing.get(id); return !t || !sq || (sq.x === from(t).x && sq.y === from(t).y); })) return placed;
    // A player's group moves whole or not at all: one member refused would leave the rest out of place.
    if (userRole !== 'GM') {
      const others = tokens.filter((t) => !besides.has(t.id));
      for (const id of ids) {
        const t = memberOf(id);
        const sq = landing.get(id);
        if (!t || !sq) continue;
        const blockedBy = blockingTokensAt([...others, t], t, sq, characterHpCache, gridFrame(currentMap));
        if (blockedBy.length === 0) continue;
        showToast(`${tokenDisplayName(blockedBy[0])} is already standing there.`, 'info');
        if (draggedToken?.id === lead.id) cancelHold();
        markDirty('tokens');
        return placed;
      }
    }
    const leadSquare = landing.get(lead.id);
    if (!leadSquare) return placed;
    const sent = new Set<string>(coupledIds(tokens, lead.id));
    const others: Array<{ token: Token; square: Position }> = [];
    for (const id of ids) {
      const token = store[id];
      const square = landing.get(id);
      if (!token || !square || sent.has(id)) continue;
      for (const c of coupledIds(tokens, id)) sent.add(c);
      if (square.x !== from(token).x || square.y !== from(token).y) others.push({ token, square });
    }
    if (!putDown(lead, leadSquare, { start: leadStarts, besides, others })) return placed;
    placed.set(lead.id, leadSquare);
    for (const o of others) placed.set(o.token.id, o.square);
    return placed;
  };

  /**
   * Tokens and panning, when no other tool took the event: a click or a tap
   * picks a token up or puts the held one down, and a drag on empty ground
   * pans. A finger's drag that starts on a token the viewer may move carries
   * it and puts it down where the finger lifts. With a token held by a tap, a
   * drag that starts on that token's own square carries it the same way, and
   * a drag anywhere else pans the map with the token still held.
   */
  /**
   * Whether this pointer places a token freely, between squares: on a map
   * whose tokens do not snap, anyone; on one whose do, the GM holding Alt or
   * with Place freely on; on a hex map, nobody. The server applies the same
   * rule from the map and the role (utils/tokenCopy.ts mayPlaceFreely).
   */
  const placesFreely = (e: MapPointer): boolean =>
    !!currentMap && mayPlaceFreely(userRole === 'GM', currentMap) && (currentMap.snapTokens === false || e.altKey || placeFreely);
  /**
   * The free carry for a pointer at `gridPoint` holding a token of `size` by `pointOffset`, or null when it snaps
   * to whole squares. A token under a square snaps to half squares, which a whole pointer square cannot name, so
   * it carries the pointer's point with a step.
   */
  const freeCarryAt = (e: MapPointer, gridPoint: Position, pointOffset: Position, size: Size): Carrier['free'] => {
    if (placesFreely(e)) return { point: gridPoint, offset: pointOffset };
    const step = snapStepOf(size);
    return step < 1 ? { point: gridPoint, offset: pointOffset, step } : null;
  };

  const tokenTool: MapTool = {
    down({ e, via, gridCoords, gridPoint, mapPx }: PointerAt) {
      if (!currentMap) return false;
        // If we're already holding a token, place it on this click
        if (draggedToken && dragOffset && heldIdRef.current === draggedToken.id) {
          if (via === 'drag') {
            const own = useGameStore.getState().tokens[draggedToken.id] ?? draggedToken;
            if (tokenCoversCell(own, gridPoint.x, gridPoint.y, gridFrame(currentMap))) {
              // Taken again by whichever of its squares the finger landed on.
              const offset = carryOffset(gridCoords, own.position, gridFrame(currentMap));
              const pointOffset = carryOffset(gridPoint, own.position, gridFrame(currentMap));
              carryRef.current = { tokenId: own.id, offset, pointOffset };
              dragPointOffsetRef.current = pointOffset;
              setDragOffset(offset);
            } else {
              groundPressRef.current = { x: e.clientX, y: e.clientY, panned: false, clears: false };
              mapControls.startDrag(e);
            }
            return true;
          }
          // A tap on the held token itself is a re-tap: it puts the token
          // down where it is and shows its card again, closed or not.
          if (tokenCoversCell(useGameStore.getState().tokens[draggedToken.id] ?? draggedToken, gridPoint.x, gridPoint.y, gridFrame(currentMap))) setSelectionDetailsClosedFor(null);
          const free = freeCarryAt(e, gridPoint, dragPointOffsetRef.current, draggedToken.size);
          putDown(draggedToken, carriedSquare({ square: gridCoords, offset: dragOffset, free }, draggedToken.size, currentMap));
          return true;
        }

        // Check if clicked on a token to pick it up.
        //
        // Deliberately looks past tokens this user cannot move rather than stopping
        // at whatever is drawn on top: a player standing on the same square as an
        // NPC could otherwise never pick their own token up again.
        const token = getMovableTokenAtPosition(gridPoint.x, gridPoint.y);
        if (e.detail < 2) movedMapRef.current = false;
        const again = movedMapRef.current;
        console.log('🔍 Movable token at click position:', token?.name || 'none');

        if (token && via !== 'drag') {
          // A click or a tap selects the token and opens it; the token moves by a drag with the button or the finger held. A
          // mouse's press waits to see which it is (move, up).
          if (via === 'mouse') {
            tokenPressRef.current = { token, x: e.clientX, y: e.clientY, detail: e.detail, toggles: e.shiftKey || e.metaKey || e.ctrlKey, again };
          } else if (drawnIds.has(token.id) && !again) {
            selectByPress(token, e);
            setSelectionDetailsClosedFor(null);
            openPressed(token, { toggles: e.shiftKey || e.metaKey || e.ctrlKey, detail: e.detail });
          }
        } else if (token) {
          // Pick up token — disable ruler if it was active
          if (showRuler) putRulerAway();
          console.log('👆 Picking up token:', token.name);
          heldOnMapRef.current = currentMap.id;
          heldIdRef.current = token.id;
          const offset = carryOffset(gridCoords, token.position, gridFrame(currentMap));
          const pointOffset = carryOffset(gridPoint, token.position, gridFrame(currentMap));
          dragPointOffsetRef.current = pointOffset;
          setDraggedToken(token);
          setDragOffset(offset);
          setCarrierSquare(null);
          setFreeCarry(null);
          // One of several selected carries the others it may move along.
          const group = groupOf(token);
          setCarriedGroup(group);
          carryRef.current = { tokenId: token.id, offset, pointOffset, group };

          // Emit token.move.start event
          if (canEmit() && currentMap.id) {
            const event: TokenMoveStartEvent = {
              tokenId: token.id,
              mapId: currentMap.id,
            };
            socket!.emitTokenMoveStart(event);
          } else {
            console.warn('⚠️ Cannot emit token.move.start - socket not connected');
          }
        } else {
          // A click or a tap on a token this viewer may not move selects it,
          // found as the viewer sees the map: in Player Preview, only what
          // the preview draws. On empty ground it clears the selection when
          // the button lifts, unless the press dragged the map.
          // With Select on, a press on empty ground (a mouse's, or a finger's
          // drag) draws a box; a tap there still clears the selection.
          if (selecting && via !== 'tap' && !getHoverTokenAt(gridPoint.x, gridPoint.y)) {
            tokenBoxRef.current = { from: mapPx, to: mapPx, additive: e.shiftKey };
            setTokenBox(rectFromDrag(mapPx.x, mapPx.y, mapPx.x, mapPx.y));
            return true;
          }
          const seen = via === 'drag' ? null : getHoverTokenAt(gridPoint.x, gridPoint.y);
          if (seen && !again) {
            selectByPress(seen, e);
            setSelectionDetailsClosedFor(null);
          }
          groundPressRef.current = { x: e.clientX, y: e.clientY, panned: false, clears: via !== 'drag' && !seen, again, mapPx, token: seen ? { token: seen, toggles: e.shiftKey || e.metaKey || e.ctrlKey, detail: e.detail } : undefined };
          // Only start panning if we're not holding a token
          mapControls.startDrag(e);
        }
      return true;
    },
    up(at?: PointerAt) {
      // The Select tool's box selects the tokens this screen draws whose
      // centre it holds: in place of the selection, or added to it with Shift.
      const box = tokenBoxRef.current;
      if (box) {
        tokenBoxRef.current = null;
        setTokenBox(null);
        if (!currentMap) return;
        const to = at?.mapPx ?? box.to;
        const caught = tokensInBox(drawnTokens, rectFromDrag(box.from.x, box.from.y, to.x, to.y), currentMap);
        const store = useGameStore.getState();
        store.selectTokens(box.additive ? [...store.selectedTokenIds, ...caught] : caught, box.additive ? store.selectedTokenId ?? undefined : undefined);
        if (caught.length > 0) setSelectionDetailsClosedFor(null);
        return;
      }
      // A finger that carried a token puts it down where it lifted, by the
      // put-down a click makes, and the token stays selected. One of several
      // selected puts the others it carries down beside it.
      const carry = carryRef.current;
      if (carry) {
        // The carry is still recorded while it is put down, so the hold ends
        // even before a render has caught up with the drag's pick-up.
        const token = useGameStore.getState().tokens[carry.tokenId];
        // A captured finger or pen lifts on the canvas even with something
        // over it, and the window hears a mouse anywhere: only on the map
        // itself is the token put down. Under a card, an overlay or outside
        // the window (null) it goes back.
        const under = at && document.elementFromPoint?.(at.e.clientX, at.e.clientY);
        if (token && at && currentMap && (under === undefined || under === canvasRef.current)) {
          const free = freeCarryAt(at.e, at.gridPoint, carry.pointOffset, token.size);
          const square = carriedSquare({ square: at.gridCoords, offset: carry.offset, free }, token.size, currentMap);
          if (carry.group) putDownGroup(token, carry.group, square, carrySnaps(free));
          else putDown(token, square);
        }
        else cancelHold();
        carryRef.current = null;
        return;
      }
      const tokenPress = tokenPressRef.current;
      tokenPressRef.current = null;
      if (tokenPress) {
        const { token } = tokenPress;
        if (drawnIds.has(token.id) && !tokenPress.again) {
          selectByPress(token, { shiftKey: tokenPress.toggles, metaKey: false, ctrlKey: false });
          setSelectionDetailsClosedFor(null);
          openPressed(token, tokenPress);
        }
        return;
      }
      const press = groundPressRef.current;
      groundPressRef.current = null;
      if (press?.token && !press.panned) openPressed(press.token.token, press.token);
      if (press?.clears && !press.panned && !press.again) {
        // A tap on empty ground picks the placed area where it landed, or puts the picked one down.
        const where = press.mapPx ?? at?.mapPx;
        const hit = where ? areaAt(where) : null;
        const { selectedTokenIds: held, selectToken } = useGameStore.getState();
        setTappedWith(hit && held.length === 1 ? { areaId: hit.id, tokenId: held[0] } : null);
        selectToken(null);
        setSelectedAreaId(hit?.id ?? null);
      }
    },
    // The browser, a second finger or the window losing focus took the
    // pointer: a pan stops, and a token a finger was carrying goes back where
    // it was picked up. A token held by a click or a tap stays held.
    cancel() {
      groundPressRef.current = null;
      tokenPressRef.current = null;
      tokenBoxRef.current = null;
      setTokenBox(null);
      mapControls.stopDrag();
      if (carryRef.current) cancelHold();
    },
    move({ e, via, gridCoords, gridPoint, mapPx }: PointerAt) {
      if (!currentMap) return false;
        const box = tokenBoxRef.current;
        if (box) {
          if (e.buttons & 1) {
            box.to = mapPx;
            setTokenBox(rectFromDrag(box.from.x, box.from.y, mapPx.x, mapPx.y));
            markDirty('overlay');
          }
          return true;
        }
        const tokenPress = tokenPressRef.current;
        if (tokenPress && via === 'mouse') {
          if (!(e.buttons & 1)) tokenPressRef.current = null;
          else if (Math.hypot(e.clientX - tokenPress.x, e.clientY - tokenPress.y) >= TAP_SLOP_PX) {
            tokenPressRef.current = null;
            // Taken up where the button went down, as a finger's drag takes it.
            const from = pointerAt({ ...e, clientX: tokenPress.x, clientY: tokenPress.y }, 'drag');
            if (from) tokenTool.down?.(from);
          } else return true;
        }
        // What this move carries: for a finger, the token its drag took; for
        // a mouse or a pen, the held token, wherever it goes over the map.
        const carry = carryRef.current;
        const carried = carry
          ? { token: useGameStore.getState().tokens[carry.tokenId], offset: carry.offset, pointOffset: carry.pointOffset }
          : via === 'drag' ? null
          : (draggedToken && dragOffset ? { token: draggedToken, offset: dragOffset, pointOffset: dragPointOffsetRef.current } : null);
        if (carried?.token) {
          const { token, offset, pointOffset } = carried;
          const free = freeCarryAt(e, gridPoint, pointOffset, token.size);
          const square = keepCoupledOnMap(tokens, token, carriedSquare({ square: gridCoords, offset, free }, token.size, currentMap), currentMap);

          // Throttle move events to 60fps
          const now = handlerClock();
          if (canEmit() && currentMap.id && now - lastMoveEmitRef.current >= MOVE_THROTTLE_MS) {
            const event: TokenMoveEvent = {
              tokenId: token.id,
              mapId: currentMap.id,
              x: square.x,
              y: square.y,
            };
            socket!.emitTokenMove(event);
            lastMoveEmitRef.current = now;
          }

          // The ghost is drawn under the pointer carrying it: from square to
          // square, or placed freely, wherever the pointer goes.
          setCarrierSquare((prev) => (prev && prev.x === gridCoords.x && prev.y === gridCoords.y ? prev : gridCoords));
          setFreeCarry(free);

          // Keep the hover panel honest while dragging. It used to be updated only
          // in the branch below, so a held token left the last name it happened to
          // read sitting beside live coordinates — "Brave Fighter (12, 8)" while
          // the cursor was over something else entirely. Reading the square under
          // the cursor also shows what you are about to land on.
          setHoverToken(getHoverTokenAt(gridPoint.x, gridPoint.y));

          // Ghost follows the cursor — tokens layer only.
          markDirty('tokens');
        } else {
          // Handle map panning
          mapControls.handleDrag(e);
          const press = groundPressRef.current;
          if (press && !press.panned && Math.hypot(e.clientX - press.x, e.clientY - press.y) > CLICK_COUNT_PX) press.panned = true;

          // Update hover token
          const token = getHoverTokenAt(gridPoint.x, gridPoint.y);
          setHoverToken(token);
        }
      return true;
    },
  };

  /**
   * The armed Ping: the next click or tap on the map, whatever tool is up,
   * pings that point and puts the Ping away. A finger's drag goes to the
   * other tools, so the map can be panned to the spot first.
   */
  const pingTool: MapTool = {
    down({ via, mapPx }: PointerAt) {
      if (!pingArmed || via === 'drag') return false;
      setPingArmed(false);
      pingMapPx(mapPx);
      return true;
    },
  };

  // First the action, then the target (map/useTargetTool.ts).
  const targets = useTargetTool({
    map: currentMap, tokens, drawn: drawnTokens, drawnIds, previewing, owns: inputOwner === 'target',
    resultEnds: `${currentTurnTokenId}|${joinedEpoch}`,
    mapControls, markDirty, tokenAt: getHoverTokenAt, setHoverToken, keepInView: (token) => keepInView(token), mapElement: () => layersRef.current,
    onOpen: ({ need }) => {
      setLookedAt(null);
      if (draggedToken) cancelHold();
      closeTokenMenu();
      setDoorContextMenu(null);
      putRailCardsAway(need.kind === 'area' ? 'aoe' : 'target');
      summon.close();
      if (paint.on) paint.close();
      setSelectedAreaId(null);
      if (need.kind !== 'area') return;
      if (!showAoE) handleToggleAoE();
      setAoEConfig(need.area);
      setAoEAnchor(null);
    },
    templateUp: showAoE,
    // Not a toggle: the action that took the area's place has put the tool away already.
    putTemplateAway: () => { setAoEAnchor(null); putRulerAway(); },
  });
  targetDrawnRef.current = targets.drawnRef;

  /**
   * The tools a press or a move is offered to, in this order, until one takes
   * it: the armed Ping, the draw tool, a GM tool, then doors, the fog boxes,
   * the measuring tools, and tokens and panning last. The order is what decides a click
   * when two tools are up at once. When the button lifts each finishes what
   * it holds, in the same order.
   */
  const pointerTools: MapTool[] = [paint.tool, pingTool, teleport.tool, travel.tool, areaMove.tool, difficultTool.tool, shelterTool.tool, drawTool.tool, wallTool, lightTool, ...(inputOwner === 'summon' ? [summon.tool] : []), targets.tool, doorTool, fogTool, measuring, tokenTool];

  // A mouse and a pen reach the tools as they happen. The mouse is never
  // captured, so a press that leaves the canvas behaves as it always has: a
  // pan stops at the edge, a stroke or a box gets no moves past it, and the
  // window hears the release. A pen or a finger is captured from down to
  // lift, so its moves and its lift come here wherever it goes.
  const clickCounterRef = useRef(createClickCounter(clickRoom));

  /** Where a pointer is in the canvas's, the map's and the grid's spaces. */
  const pointerAt = (e: MapPointer, via: PointerAt['via']): PointerAt | undefined => {
    if (!layersRef.current) return undefined;
    const rect = layersRef.current.getBoundingClientRect();
    const screenX = e.clientX - rect.left;
    const screenY = e.clientY - rect.top;
    const gridCoords = mapControls.screenToGrid({ x: screenX, y: screenY });
    const mapPx = screenToMapPx(screenX, screenY);
    return { e, via, screenX, screenY, mapPx, gridCoords, gridPoint: currentMap ? mapPxToGridPoint(mapPx, gridFrame(currentMap)) : gridCoords };
  };

  /**
   * A press at time `t` with its click count. A pointer event's own count is
   * always 0, so the downs are counted here, for the double-click or double
   * tap that ends a wall line, a finger's or a pen's with a fingertip's room
   * between its taps. Another button starts the count again.
   */
  const withClickCount = (e: MapPointer, t: number): MapPointer => {
    const clicks = clickCounterRef.current;
    if (e.button !== 0) {
      clicks.reset();
      return { ...e, detail: Math.max(e.detail, 1) };
    }
    return { ...e, detail: Math.max(e.detail, clicks.count(e.kind, t, e.clientX, e.clientY)) };
  };

  /**
   * A button pressed: the right one pans under a GM tool or Draw, the left
   * one goes to the tools. Returns the tool that took it, if one did.
   */
  const pressButton = (e: MapPointer, via: PointerAt['via']): MapTool | undefined => {
    if (!canvasRef.current || !currentMap) return undefined;

    // Right-button while a tool is active: start panning (left-click is reserved for tools).
    // In normal pan mode, right-click is the context menu — handled by handleContextMenu.
    if (e.button === 2 && inputOwner !== null) {
      rightClickRef.current = inputOwner === 'target' && choosing === 'creatures' ? { x: e.clientX, y: e.clientY } : null;
      cancelFogDrag(); // Panning away mid-drag must not reveal anything
      rightPanActiveRef.current = true;
      mapControls.startDrag(e);
      return undefined;
    }

    if (e.button !== 0) return undefined; // Only left click for everything else

    const at = pointerAt(e, via);
    if (!at) return undefined;
    for (const tool of pointerTools) {
      if (tool.down?.(at)) return tool;
    }
    return undefined;
  };

  // ============================================
  // A double tap to ping. Two taps of a finger, or of a pen, on the same
  // spot of empty ground ping it, as the Ping button and a tap there do,
  // while no tool is up. Each tap is counted as it lifts, after the tools
  // have had it, so the first does what a tap does with no wait. A tap on a
  // token, or one that puts a held token down, toggles a door or closes a
  // menu, starts the count again, as does any press that is no tap: a drag,
  // a pinch, a long-press, a mouse's press, and a map switch. A mouse's
  // double-click pings nothing.
  // ============================================
  /** The taps toward a double tap to ping, with a finger's room between them. */
  const doubleTapRef = useRef(createClickCounter(DOUBLE_TAP_PX));
  // Switching maps starts the count again.
  useEffect(() => {
    doubleTapRef.current.reset();
  }, [currentMap?.id]);

  /**
   * No tool is up that a tap is for: the armed Ping, Paint, Draw, a wall,
   * fog or light tool, the ruler or the AoE template. The tool that took a tap
   * cannot say this alone: the ruler of a player with no token, and a fog
   * tool before the fog arrives, pass the tap on to the token tool.
   */
  const noToolUp = () => !pingArmed && inputOwner === null && !showRuler && !showAoE;

  /**
   * Whether a menu was on the screen as the latest press on the page landed,
   * read on the window in the capture phase, before anything on the page
   * hears the press: a menu that closes on the press itself, as a sheet's
   * roll menu does, can be gone by the time the map hears it.
   */
  const pressMenuRef = useRef<{ pointerId: number; menu: boolean } | null>(null);
  useEffect(() => {
    const onPress = (event: PointerEvent) => {
      pressMenuRef.current = { pointerId: event.pointerId, menu: anyMenuShown() };
    };
    window.addEventListener('pointerdown', onPress, true);
    return () => window.removeEventListener('pointerdown', onPress, true);
  }, []);
  /** Whether a menu was on the screen as this pointer's press landed. */
  const menuAtPress = (pointerId: number) => {
    const press = pressMenuRef.current;
    return press?.pointerId === pointerId ? press.menu : anyMenuShown();
  };

  /** Whether a tap may be one of a double tap to ping: no tool up, no menu on the screen as it landed (`menuUp`), no token held. */
  const tapMayPing = (menuUp: boolean) => noToolUp() && !menuUp && heldIdRef.current === null;

  /** Whether the tool that took a press, `took`, took it on empty ground: the token tool, finding no token there. */
  const pressedGround = (took: MapTool | undefined) => took === tokenTool && groundPressRef.current?.clears === true;

  /**
   * A finger's or a pen's tap that has lifted, at the page point and time it
   * landed: one more toward a double tap to ping, which pings the map at the
   * second; null for one that may not ping, which starts the count again. A
   * third tap counts from 1.
   */
  const countTap = (tap: { kind: PointerKind; t: number; x: number; y: number } | null) => {
    const taps = doubleTapRef.current;
    if (!tap) {
      taps.reset();
      return;
    }
    if (taps.count(tap.kind, tap.t, tap.x, tap.y) < 2) return;
    taps.reset();
    pingAt(tap.x, tap.y);
  };

  /**
   * A pointer moved (pan + hover coordinates + token drag)
   */
  const movePointer = (at: PointerAt) => {
    // Track raw map-px position (unquantised) for accurate ghost line in free-draw mode
    hoverMapPxRef.current = at.mapPx;

    trackMeasure(at);
    dropDraggedClick(at.e);

    // Update hover coordinates
    // Only when the pointer reaches another square: a new object on every
    // pixel of movement re-rendered the whole canvas.
    // A finger that pans points at no square.
    const { gridCoords } = at;
    const fingerPans = at.via === 'drag' && !draggedToken && groundPressRef.current !== null;
    if (!fingerPans && mapControls.isWithinBounds(gridCoords)) {
      setHoverCoords((prev) => (prev && prev.x === gridCoords.x && prev.y === gridCoords.y ? prev : gridCoords));
    } else {
      setHoverCoords(null);
    }

    for (const tool of pointerTools) {
      if (tool.move?.(at)) return;
    }
  };

  /**
   * A button let go: the right one ends its pan; any other has every tool
   * finish what it holds and stops the pan. A held token is put down by the
   * token tool's down, on the second click.
   */
  const releaseButton = (button: number, at?: PointerAt) => {
    // Release right-button pan
    if (button === 2) {
      rightPanActiveRef.current = false;
      mapControls.stopDrag();
      if (at) dropDraggedClick(at.e);
      const clicked = rightClickRef.current && at;
      rightClickRef.current = null;
      // After this event: Windows sends its contextmenu once the button is up, and a menu already
      // drawn under the pointer would get it, and show the browser's own.
      if (clicked) setTimeout(() => openMenuAt(clicked.e.clientX, clicked.e.clientY), 0);
      return;
    }
    for (const tool of pointerTools) tool.up?.(at);
    // Stop map panning
    mapControls.stopDrag();
  };

  /** The browser took the pointer: every tool drops what the press holds, and a pan stops. */
  const cancelPointer = () => {
    for (const tool of pointerTools) tool.cancel?.();
    rightPanActiveRef.current = false;
    rightClickRef.current = null;
    mapControls.stopDrag();
  };

  const capturePointer = (event: React.PointerEvent<HTMLCanvasElement>) => {
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // The pointer is already gone; its lift or cancel still arrives.
    }
  };

  const releasePointer = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = event.currentTarget;
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
  };

  // A finger reaches the tools through the gesture recogniser
  // (map/gestures.ts): a tap as a down and an up where it landed, a drag as a
  // down where it landed, moves and an up. Until it is either, its press is
  // shown to them where it landed (`press`), so Mapmaker's stamp shows where
  // a tap would paint it. A drag the tools do not take pans
  // the map, through the token tool; a door opens on a tap only. A second
  // finger cancels what the first began and pinches the zoom. A long-press
  // reaches no tool: it opens the menu a right-click opens there, or pings
  // where none opens, and under a GM tool there is none, so a press held
  // still stays the tool's. A pen is a mouse to the tools, makes no
  // long-press, and while one is down every finger is ignored.

  /** The press each finger began with, which its tap or drag reaches the tools as. */
  const fingerDownsRef = useRef(new Map<number, MapPointer>());
  /** The fingers that landed while a menu was on the screen: a tap of one closes it, and is no double tap's. */
  const fingerMenusRef = useRef(new Set<number>());
  /** The pens whose tip, not a barrel button, is on the glass. */
  const penTipsRef = useRef(new Set<number>());
  /**
   * A pen's press on empty ground that may be one of a double tap to ping,
   * where and when it landed, until it lifts. The recogniser makes no tap of
   * a pen's, so its lift decides: a tap if the press has not moved the map.
   */
  const penTapRef = useRef<{ pointerId: number; t: number; x: number; y: number } | null>(null);
  /** The pointer event being handled, which a gesture it ends in is made from. */
  const gestureEventRef = useRef<MapPointer | null>(null);
  /** Set from a finger's drag reaching the tools until it ends. */
  const fingerPressRef = useRef(false);
  const gestureHandlerRef = useRef<(g: Gesture) => void>(() => undefined);
  /**
   * Whether a press at page point (x, y) may long-press, asked as it lands:
   * not while Paint, Draw or a wall, fog or light tool is up, and with Select
   * on only on a token, so a finger that waits before drawing a box draws it.
   */
  const longPressAllowedRef = useRef<(x: number, y: number) => boolean>(() => true);
  const [gestures] = useState(() => createGestureRecognizer((g) => gestureHandlerRef.current(g), {
    longPressAt: (s) => longPressAllowedRef.current(s.x, s.y),
  }));
  /** The finger whose press the tools were last shown, by pointer id; null for none. */
  const pressShownRef = useRef<number | null>(null);
  /**
   * Show the tools a finger's press whose gesture is not yet known, where it
   * landed, or tell them it is over, whatever it became: read off the
   * recogniser after every sample it is fed, and whenever it lets go of a
   * press by itself.
   */
  const followPress = () => {
    const pressing = gestures.pressing();
    const id = pressing?.id ?? null;
    if (id === pressShownRef.current) return;
    pressShownRef.current = id;
    const down = pressing ? fingerDownsRef.current.get(pressing.id) : undefined;
    const at = (down && pointerAt(down, 'tap')) ?? null;
    for (const tool of pointerTools) tool.press?.(at);
  };

  const handleGesture = (g: Gesture) => {
    const current = gestureEventRef.current;
    const at = (via: PointerAt['via']) => (current ? pointerAt(current, via) : undefined);
    if (g.type === 'tap') {
      const down = fingerDownsRef.current.get(g.at.id);
      if (!down) return;
      focusMap();
      // Built from the press, after the event: preventDefault has nothing to cancel.
      const press: MapPointer = { ...down, clientX: g.at.x, clientY: g.at.y, button: 0, buttons: 1, preventDefault: () => undefined };
      // Asked before the tools have it, since the tap may put a token down.
      const mayPing = tapMayPing(fingerMenusRef.current.has(g.at.id));
      const took = pressButton(withClickCount(press, g.at.t), 'tap');
      const onGround = pressedGround(took);
      releaseButton(0, at('tap'));
      countTap(mayPing && onGround ? { kind: down.kind, t: g.at.t, x: g.at.x, y: g.at.y } : null);
    } else if (g.type === 'long-press') {
      // The timer's, outside any sample: the press is over.
      followPress();
      if (!fingerDownsRef.current.has(g.at.id)) return;
      longPress(g.at.id, g.at.x, g.at.y);
    } else if (g.type === 'drag') {
      if (g.phase === 'start') {
        const down = fingerDownsRef.current.get(g.from.id);
        if (!down) return;
        focusMap();
        clickCounterRef.current.reset();
        doubleTapRef.current.reset();
        fingerPressRef.current = true;
        // The down and the first move arrive in one event, so React state
        // the down sets is seen from the next move on.
        pressButton({ ...down, button: 0, buttons: 1, detail: 1, preventDefault: () => undefined }, 'drag');
        const moved = at('drag');
        if (moved) movePointer(moved);
      } else if (g.phase === 'move') {
        const moved = at('drag');
        if (moved) movePointer(moved);
      } else if (g.phase === 'end') {
        fingerPressRef.current = false;
        releaseButton(0, at('drag'));
      } else {
        fingerPressRef.current = false;
        cancelPointer();
      }
    } else if (g.type === 'pinch') {
      if (g.phase === 'start') {
        doubleTapRef.current.reset();
        mapControls.pinchStart();
      } else if (g.phase === 'move' && layersRef.current) {
        // The fingers are in page pixels; the zoom is about a canvas point.
        const rect = layersRef.current.getBoundingClientRect();
        mapControls.pinchBy(g.scale, { x: g.centre.x - rect.left, y: g.centre.y - rect.top }, g.dx, g.dy);
      } else {
        mapControls.settleMove();
      }
    }
  };
  useEffect(() => {
    gestureHandlerRef.current = handleGesture;
    longPressAllowedRef.current = (x, y) => {
      if (inputOwner === null) return true;
      if (inputOwner !== 'select' && !(inputOwner === 'target' && choosing === 'creatures')) return false;
      const at = pointerAt({ clientX: x, clientY: y } as MapPointer, 'tap');
      return !!at && getHoverTokenAt(at.gridPoint.x, at.gridPoint.y) !== null;
    };
  });

  /**
   * A finger's long-press, by the recogniser's timer or the browser's own
   * (Android's contextmenu), at page point (x, y): the map takes the keys,
   * the click a lift may bring is swallowed, and the menu a right-click
   * opens there opens; where none would, the map is pinged there.
   */
  const longPress = (pointerId: number, x: number, y: number) => {
    focusMap();
    doubleTapRef.current.reset();
    clickSwallow.arm(pointerId);
    if (openMenuAt(x, y)) return;
    // A ping, as the armed Ping would have made: it is used up.
    pingAt(x, y);
    setPingArmed(false);
  };

  /**
   * The mousedown and the click iOS may send as a long-pressing finger
   * lifts, swallowed once (map/clickSwallow.ts), so the menu just opened
   * stays open.
   */
  const [clickSwallow] = useState(() => createClickSwallow());
  useEffect(() => () => clickSwallow.clear(), [clickSwallow]);

  /** Hand a finger's or a pen's event to the recogniser, which may answer with a gesture. */
  const feedGesture = (step: 'down' | 'move' | 'up' | 'cancel', e: MapPointer, t: number) => {
    gestureEventRef.current = e;
    try {
      gestures[step]({ id: e.pointerId, kind: e.kind, x: e.clientX, y: e.clientY, t, button: e.button });
    } finally {
      gestureEventRef.current = null;
    }
    followPress();
  };

  // A gesture under way is forgotten when the window loses focus or a GM tool
  // changes; a finger's drag that reached the tools is cancelled for them.
  const dropGestures = useEffectEvent(() => {
    gestures.reset();
    followPress();
    fingerDownsRef.current.clear();
    fingerMenusRef.current.clear();
    penTipsRef.current.clear();
    clickSwallow.clear();
    doubleTapRef.current.reset();
    penTapRef.current = null;
    if (!fingerPressRef.current) return;
    fingerPressRef.current = false;
    cancelPointer();
  });
  useEffect(() => {
    dropGestures();
  }, [wallMode, fogMode, lightMode, drawKind, paint.on]);
  useEffect(() => {
    const onBlur = () => dropGestures();
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('blur', onBlur);
      gestures.reset();
    };
  }, [gestures]);

  // A finger lifted off a night leaves its words up for a while, there is no pointing at it.
  const nightGoes = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(nightGoes.current), []);

  /** The night of the trail under the pointer, within the 44 px a finger needs. */
  const pointAtNight = ({ clientX, clientY, pointerType }: React.PointerEvent<HTMLCanvasElement>) => {
    const box = layersRef.current?.getBoundingClientRect();
    if (travelNights.length === 0 || !box) return;
    const at = screenToMapPx(clientX - box.left, clientY - box.top), { zoom } = mapControls.viewRef.current, reach = (pointerType === 'touch' ? 22 : 12) / zoom;
    clearTimeout(nightGoes.current);
    setNightSeen(travelNights.find((night) => { const moon = moonAt(night, zoom); return Math.hypot(moon.x - at.x, moon.y - at.y) <= reach; }) ?? null);
  };

  const handlePointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    pointAtNight(event);
    const e = fromPointerEvent(event);
    // A press on the map gives it the keys; one on a panel over it does not.
    // A finger's does once its gesture is known, a tap, a drag or a
    // long-press, so a pinch while typing in the chat keeps the on-screen
    // keyboard.
    if (e.kind !== 'touch') focusMap();
    setLastPressKind(e.kind);
    if (e.kind !== 'mouse') capturePointer(event);
    if (e.kind === 'touch') {
      fingerDownsRef.current.set(e.pointerId, e);
      if (menuAtPress(e.pointerId)) fingerMenusRef.current.add(e.pointerId);
      else fingerMenusRef.current.delete(e.pointerId);
      feedGesture('down', e, event.timeStamp);
      return;
    }
    if (e.kind === 'pen') {
      if (e.button === 0) penTipsRef.current.add(e.pointerId);
      // A finger's gesture under way ends before the pen's press arrives.
      feedGesture('down', e, event.timeStamp);
      if (e.button === PEN_ERASER_BUTTON) return;
    }
    const mayPing = e.kind === 'pen' && tapMayPing(menuAtPress(e.pointerId));
    const took = pressButton(withClickCount(e, event.timeStamp), 'mouse');
    if (e.kind === 'mouse') doubleTapRef.current.reset();
    else penTapRef.current = mayPing && pressedGround(took) ? { pointerId: e.pointerId, t: event.timeStamp, x: e.clientX, y: e.clientY } : null;
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const e = fromPointerEvent(event);
    if (e.kind === 'touch') {
      feedGesture('move', e, event.timeStamp);
      return;
    }
    pointAtNight(event);
    // A second button pressed or let go while another is held fires no
    // pointerdown or pointerup: it is a move whose button is the one that
    // changed. A right press during a left fog drag cancels the box and pans.
    if (e.button !== -1) {
      if (e.buttons & buttonBit(e.button)) pressButton(withClickCount(e, event.timeStamp), 'mouse');
      else releaseButton(e.button, pointerAt(e, 'mouse'));
      return;
    }
    if (!currentMap) return;
    const at = pointerAt(e, 'mouse');
    if (at) movePointer(at);
  };

  const handlePointerUp = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const e = fromPointerEvent(event);
    if (e.kind !== 'mouse') releasePointer(event);
    if (e.kind === 'touch') {
      feedGesture('up', e, event.timeStamp);
      fingerDownsRef.current.delete(e.pointerId);
      fingerMenusRef.current.delete(e.pointerId);
      clickSwallow.lifted(e.pointerId);
      return;
    }
    if (e.kind === 'pen') {
      penTipsRef.current.delete(e.pointerId);
      feedGesture('up', e, event.timeStamp);
      if (e.button === PEN_ERASER_BUTTON) return;
    }
    // A pen's press on empty ground was a tap if it has not moved the map,
    // as the token tool judged it (CLICK_COUNT_PX), read before the tools
    // let go of the press.
    const penPress = e.kind === 'pen' && penTapRef.current?.pointerId === e.pointerId ? penTapRef.current : null;
    const penTap = penPress && groundPressRef.current && !groundPressRef.current.panned ? penPress : null;
    releaseButton(e.button, pointerAt(e, 'mouse'));
    if (e.kind === 'pen') {
      penTapRef.current = null;
      countTap(penTap ? { kind: 'pen', t: penTap.t, x: penTap.x, y: penTap.y } : null);
    }
  };

  const handlePointerCancel = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const e = fromPointerEvent(event);
    // A press the browser took was no tap: a pen's, or a finger's while no
    // pen is on the glass. A palm resting beside a pen, which the browser may
    // cancel, leaves the pen's taps alone.
    if (penTapRef.current?.pointerId === e.pointerId) penTapRef.current = null;
    if (e.kind === 'pen' || (e.kind === 'touch' && penTipsRef.current.size === 0)) doubleTapRef.current.reset();
    if (e.kind !== 'mouse') releasePointer(event);
    if (e.kind === 'touch') {
      feedGesture('cancel', e, event.timeStamp);
      fingerDownsRef.current.delete(e.pointerId);
      fingerMenusRef.current.delete(e.pointerId);
      clickSwallow.lifted(e.pointerId);
      return;
    }
    if (e.kind === 'pen') {
      penTipsRef.current.delete(e.pointerId);
      feedGesture('cancel', e, event.timeStamp);
    }
    cancelPointer();
  };

  // The mouse is never captured, so a button let go outside the canvas never
  // reaches its pointerup, which left an erase or brush stroke, a box, a drag
  // or a right-button pan going. The window hears every release, a second
  // button's included; one over the canvas is the canvas's own.
  const onWindowPointer = useEffectEvent((event: PointerEvent) => {
    if (event.target === canvasRef.current) return;
    const e = fromPointerEvent(event);
    if (e.kind !== 'mouse') return;
    const released = event.type === 'pointerup' || (e.button !== -1 && !(e.buttons & buttonBit(e.button)));
    if (released) releaseButton(e.button, pointerAt(e, 'mouse'));
  });
  useEffect(() => {
    const listener = (event: PointerEvent) => onWindowPointer(event);
    window.addEventListener('pointerup', listener);
    window.addEventListener('pointermove', listener);
    return () => {
      window.removeEventListener('pointerup', listener);
      window.removeEventListener('pointermove', listener);
    };
  }, []);

  /**
   * The pointer left the canvas.
   */
  const handlePointerLeave = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const e = fromPointerEvent(event);
    // A mouse leaving puts a held token back and stops a pan, as it always
    // has. A finger leaves after every lift and a pen when it goes out of
    // range, and a token they picked up with a tap stays held. A mouse drag
    // only crossing a floating card goes on: dropped there, the token goes
    // back (releaseButton).
    if (e.kind === 'mouse') {
      // The native event's target: React's is `window` for a node it did not draw.
      if (e.buttons === 0 || !onTableCard(event.nativeEvent.relatedTarget)) {
        if (draggedToken) cancelHold();
        mapControls.stopDrag();
      }
    } else if (e.buttons === 0 && draggedToken && carrierSquare) {
      // A pen that carried a held token as it hovered has gone out of range:
      // the token stays held, drawn on its own square, and the table is
      // shown it there again.
      showHeldTokenHome();
      setCarrierSquare(null);
      setFreeCarry(null);
    }

    // Clear hover state, unless a finger or a pen is still pressing
    if (e.kind === 'mouse' || e.buttons === 0) {
      for (const tool of pointerTools) tool.leave?.();
      setHoverCoords(null);
      setHoverToken(null);
      if (e.kind === 'mouse') setNightSeen(null);
      else {
        clearTimeout(nightGoes.current);
        nightGoes.current = setTimeout(() => setNightSeen(null), 4000);
      }
      setHoveredDoorId(null);
      hoverMapPxRef.current = null;
    }
  };

  /**
   * Whether a drag is over the map's own element. The character sheet a
   * token opens, and its editor, are drawn on the body but are React children
   * of the map, so their drags reach these handlers too; a drag of text
   * between their boxes is theirs.
   */
  const dragOnMap = (e: React.DragEvent<HTMLDivElement>) =>
    e.target instanceof Node && containerRef.current?.contains(e.target) === true;

  /**
   * Drag-from-roster: allow drop onto map canvas
   */
  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (!dragOnMap(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  };

  /**
   * Drag-from-roster: receive character token drop and place on map
   */
  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    if (!dragOnMap(e)) return;
    e.preventDefault();
    // Paint takes the map: nothing is placed on it meanwhile.
    if (inputOwner === 'paint') return;
    if (!campaign?.id || !currentMap || userRole !== 'GM' || !layersRef.current) return;

    const dragData = readCharacterTokenDrag(e.dataTransfer.getData('text/plain'));
    if (!dragData) return;

    // Convert screen position to map grid coordinates
    const rect = layersRef.current.getBoundingClientRect();
    const screenX = e.clientX - rect.left;
    const screenY = e.clientY - rect.top;
    const gridCoords = mapControls.screenToGrid({ x: screenX, y: screenY });

    const position = {
      x: Math.max(0, Math.min(Math.floor(gridCoords.x), currentMap.width - 1)),
      y: Math.max(0, Math.min(Math.floor(gridCoords.y), currentMap.height - 1)),
    };

    // Place on spirit layer if GM is in single-plane spirit view; otherwise material
    const targetLayer = (!gmViewBothPlanes && (campaign?.spiritLayerEnabled ?? false))
      ? TokenLayer.SPIRIT
      : TokenLayer.TOKEN;

    try {
      const result = await api.addToken(
        campaign.id,
        currentMap.id,
        characterTokenRequest(dragData, position, targetLayer),
      );
      useGameStore.getState().addToken(result.token, currentMap.id);
    } catch (err) {
      showToast(apiErrorMessage(err) || `Could not place ${dragData.name} on the map`, 'error');
    }
  };

  /**
   * Handle right-click (context menu)
   * Cancels any picked-up token before showing menu
   */
  /**
   * Whether initiative may be rolled for a token from the map menu.
   *
   * Two conditions: the token is already in the initiative order, and the
   * viewer is either the GM or the token's controller. Rolling is how you take
   * part in a fight the GM has already put you in — it is not a way to add
   * yourself to one, which is why being in the order is required rather than
   * implied.
   *
   * The combat snapshot is read imperatively instead of subscribed to: this
   * component deliberately avoids re-rendering the canvas when a combatant's HP
   * ticks (see `useCurrentTurnTokenId`), and the answer is only needed at the
   * moment of a right-click.
   */
  // The sheet and roll entries, by the same rules as the initiative tracker's
  // menu (utils/tokenCharacter).
  const canRollForToken = (token: Token): boolean => canRollTokenCharacter(user, campaign, token);

  /**
   * Whether this viewer may turn a token: by the move rule, the GM any token
   * at any time, a player a token they control while the session is live.
   * The server checks the same.
   */
  const canRotateToken = canMoveToken;

  /** What Temporary HP... grants to on `token`, for this viewer, or null (utils/temporaryHp). */
  const temporaryHpOf = (token: Token): TemporaryHpTarget | null =>
    tokenTemporaryHp(token, campaign, characterHpCache, { userId: user?.id, role: userRole });

  /**
   * Give temporary hit points from Temporary HP...: a character's on its
   * sheet, over the socket, and a creature's to its token.
   */
  const takeTemporaryHp = async (target: TemporaryHpTarget, temporary: number) => {
    if (target.kind === 'character') {
      socket?.emitCharacterTemporaryHp({ characterId: target.characterId, temporary });
      return;
    }
    if (!campaign?.id || !currentMap?.id) return;
    try {
      // Only the temporary hit points, set by the server on those stored then: damage landing meanwhile stays (F13).
      const saved = await api.updateToken(campaign.id, currentMap.id, target.tokenId, { hpChange: { temp: temporary } });
      const hp = saved.token?.hp ?? { ...target.hp, temp: temporary };
      useGameStore.getState().patchToken(target.tokenId, { hp }, currentMap.id);
    } catch (err) {
      showToast(apiErrorMessage(err) || 'Could not give the token temporary hit points.', 'error');
    }
  };

  /** The DM's rare actions on a creature and a player's Height (map/useCreatureActions.tsx). */
  const creatureActions = useCreatureActions({ campaign, mapId: currentMap?.id, isGM, socket, selected: () => selectedShownAll(), say: showToast });

  /**
   * This viewer, what they may do with `token`, and the table, as the token
   * menu reads them (map/tokenMenuItems.ts). The GM always has the token
   * actions; anyone else has the character's sheet and rolls, and turning a
   * token they control, so a creature or an object they do not control
   * opens no menu.
   */
  const tokenMenuView = (token: Token): TokenMenuView => ({
    role: userRole,
    mayViewSheet: campaignHasTokenCharacter(campaign, token.characterId),
    mayRoll: canRollForToken(token),
    mayGrantTemporaryHp: temporaryHpOf(token) !== null,
    mayRotate: canRotateToken(token),
    mapId: currentMap?.id ?? null,
    maps: campaign?.maps ?? [],
    busy: { crossing: isMovingTokenLayer, moving: isMoveToMapLoading },
    // By the server's rule: the GM couples any two tokens, a player only two they control.
    mounts: canMoveToken(token)
      ? mountCandidates(tokens, token, (t) => isGM || isOwnToken(t)).map((t) => ({ id: t.id, name: tokenDisplayName(t) }))
      : [],
    mayDismount: isGM || isOwnToken(token),
    ridesInFight: playedGameSystem(campaign?.gameSystem) === 'FIFTH_EDITION',
    mountAlone: mountActsAlone(tokens, token, (t) => isGM || isOwnToken(t)),
    rodeNow: (isGM || isOwnToken(token)) && rideToTakeBack(token, useGameStore.getState().combat),
    mayTeleport: canMoveToken(token),
    mayPlaceCreatures: isGM && playedGameSystem(campaign?.gameSystem) === 'FIFTH_EDITION' && campaignHasTokenCharacter(campaign, token.characterId),
    // A player pushes from a creature they control, freely only under the house rule (the server's rule, services/forcedMove.ts);
    // otherwise a spell's push comes as a card (PushPrompts.tsx).
    mayPush: token.type !== 'object' && (isGM || (tableRulesOf(campaign?.rules).playersPushFreely && campaign?.status !== 'PAUSED' && campaign?.status !== 'INACTIVE'
      && tokens.some((t) => t.id !== token.id && t.type !== 'object' && isOwnToken(t)))),
    creature: creatureActions.view(token),
    spiritOffered: spiritToolsOffered(campaign, tokens, currentMap),
    mayRaise: isOwnToken(token) && canMoveToken(token),
    takesAlong: canMoveToken(token) && grapplesOf(token, tokens, tableEffects, currentMap).length > 0 ? takenAlong(token).length > 0 : undefined,
  });

  /**
   * Turn a token one step, shown at once. Read from the store, so presses in
   * a menu that stays open add up.
   */
  const rotateToken = (tokenId: string, step: number) => {
    if (!campaign?.id || !currentMap?.id) return;
    const token = useGameStore.getState().tokens[tokenId];
    if (!token) return;
    tokenTurns.turn({ campaignId: campaign.id, mapId: currentMap.id, tokenId }, turned(token.rotation, step), token.rotation);
  };

  // ============================================
  // The token keys (map/keyboard.ts, map/selection.ts)
  // ============================================

  /** Give the keys back to the map: its focus stop takes focus, without scrolling the page. */
  const focusMap = () => {
    layersRef.current?.focus({ preventScroll: true });
  };

  /** When a held arrow last moved a group of tokens. */
  const groupArrowAtRef = useRef(-Infinity);
  /** Held arrow keys move a token at most once in ARROW_REPEAT_MS; each fresh press moves it. */
  const [arrowPacer] = useState(() => createRepeatPacer(ARROW_REPEAT_MS));

  /**
   * The selected token, as the store holds it, while the screen draws it.
   * Under fog, hidden on the spirit layer or left out of a preview, the keys
   * leave it alone and the screen reader is told nothing of it.
   */
  const selectedShown = (): Token | undefined =>
    selectedTokenId && drawnIds.has(selectedTokenId) ? useGameStore.getState().tokens[selectedTokenId] : undefined;
  /** Every selected token the screen draws, as the store holds it. */
  const selectedShownAll = (): Token[] => {
    const store = useGameStore.getState().tokens;
    return selectedTokenIds.filter((id) => drawnIds.has(id) && !!store[id]).map((id) => store[id]);
  };

  /** Turn the Select tool on, putting the rail's other tools and cards away, or off, dropping a box being drawn. */
  const toggleSelect = () => {
    tokenBoxRef.current = null;
    setTokenBox(null);
    if (selecting) {
      setSelecting(false);
      return;
    }
    putRailCardsAway('select');
    setSelecting(true);
  };

  const coverRef = useRef('');
  const OVER_THE_MAP = 'nav:has(> [data-rail-inner]), section[aria-label="Travel"]';
  useEffect(() => {
    const stage = layersRef.current;
    if (!onTravelMap || !stage) return undefined;
    const measure = () => {
      const from = stage.getBoundingClientRect();
      const next = [...document.querySelectorAll(OVER_THE_MAP)].map((el) => el.getBoundingClientRect()).filter((r) => r.width > 0)
        .map((r) => ({ x: r.left - from.left, y: r.top - from.top, w: r.width, h: r.height }));
      const now = JSON.stringify(next);
      if (now === coverRef.current) return false;
      coverRef.current = now;
      setTravelCover(next);
      return true;
    };
    // Again once the card has slid in and the rail has made room for it.
    const stop = untilStill(measure, 250);
    const sizes = new ResizeObserver(measure);
    for (const el of [stage, ...document.querySelectorAll(OVER_THE_MAP)]) sizes.observe(el);
    return () => { stop(); sizes.disconnect(); };
  }, [onTravelMap, travel.open, mapCover, canvasSize]);

  // The Travel card lies over the map: the way it speaks of comes out from under it.
  const mapFitted = mapShown && canvasSize.width > 0 && canvasSize.height > 0;
  useEffect(() => {
    // On a phone, whose map fills the screen at first, a party with no way ahead is seen with the one it walked.
    const way = compact && travel.cells.length === 1 ? [...(currentMap?.travel?.trail ?? []), ...travel.cells] : travel.cells;
    if (!travel.open || !mapFitted || !currentMap || way.length === 0) return undefined;
    const part = boundsOf(way.map((cell) => cellCentre(cell, gridFrame(currentMap))));
    // Once the card has slid in and, on a phone, the rail has made room for it.
    const settled = setTimeout(() => {
      const layers = layersRef.current?.getBoundingClientRect();
      const card = document.querySelector('section[aria-label="Travel"]')?.getBoundingClientRect();
      if (!layers || !card) return;
      const top = card.top - layers.top - openArea.y;
      // On a phone the card is a sheet below, and the rail stands over the map.
      const rail = Math.min(...Array.from(document.querySelectorAll('[data-rail-cell]'), (cell) => cell.getBoundingClientRect().left)) - layers.left - openArea.x;
      const free = compact ? { ...openArea, height: top, width: Math.min(openArea.width, rail) } : fitAreaRef.current;
      const { zoom, pan } = mapControls.viewRef.current, [w, h] = [currentMap.width * currentMap.gridSize * zoom, currentMap.height * currentMap.gridSize * zoom];
      // The whole map lies in the open already: its scale stays.
      if (pan.x > free.x - 1 && pan.y > free.y - 1 && pan.x + w < free.x + free.width + 1 && pan.y + h < free.y + free.height + 1) return;
      // Room for the names of the places at both ends.
      const [side, over] = [Math.min(72, free.width * 0.15), Math.min(48, free.height * 0.15)];
      mapControls.bringIntoView(part, { x: free.x + side, y: free.y + over, width: free.width - 2 * side, height: free.height - 2 * over });
    }, 250);
    return () => clearTimeout(settled);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- when the card opens or the way changes, not when the DM then moves the map
  }, [travel.open, travel.cells, mapFitted]);

  /**
   * Pan just enough to bring a token's centre two squares inside the view (at
   * least 48 px, `keepInViewMargin`), and
   * say how far it panned, in canvas pixels.
   */
  const keepInView = (token: Token, area: { x: number; y: number; width: number; height: number } = openArea): { dx: number; dy: number } => {
    if (!currentMap) return { dx: 0, dy: 0 };
    const centre = tokenCentre(token, gridFrame(currentMap));
    const view = mapControls.viewRef.current;
    const inArea = {
      x: centre.x * view.zoom + view.pan.x - area.x,
      y: centre.y * view.zoom + view.pan.y - area.y,
    };
    const pan = panToKeepInView(inArea, area, keepInViewMargin(currentMap.gridSize * view.zoom));
    if (pan.dx !== 0 || pan.dy !== 0) mapControls.panBy(pan.dx, pan.dy);
    return pan;
  };

  // On a phone the bar for choosing a target comes up over the map's foot, in place of a sheet or on free map: the map takes the room
  // between the top bar and it, with the creature that acts and whoever it can take in sight. A view moved away by hand before stays.
  const aimedFrom = useTargets((s) => (s.choice?.mapId === currentMap?.id ? s.choice?.actorTokenId : undefined));
  const aimFoot = openArea.y + openArea.height - (tableLayout === 'phone' ? Math.max(0, notices - mapCover.bottom) : 0);
  // Only as the bar comes up: a notice that joins or grows later must not move the map under a finger about to press a target.
  const aimed = useTargets((s) => (s.choice ? `${s.choice.source.key} ${s.choice.actorTokenId}` : null));
  const aimedAt = useRef(0);
  useEffect(() => { aimedAt.current = performance.now(); }, [aimed]);
  const followAim = useEffectEvent(() => {
    // Once it is sent, the attack's own card may cover the place.
    const actor = tableLayout === 'phone' && aimedFrom && !useTargets.getState().sending ? tokens.find((t) => t.id === aimedFrom) : undefined;
    if (!actor || !currentMap) return;
    const view = mapControls.viewRef.current;
    const at = tokenCentre(actor, gridFrame(currentMap)).y * view.zoom + view.pan.y;
    if (at < 0 || at > canvasSize.height) return;
    const free = { ...openArea, height: aimFoot - openArea.y };
    // A map that is small enough for the free room is in the middle of it, as large as it can be there: it stood above the sheet before.
    if (view.zoom <= wholeMapFit(free, currentMap) * 1.01) { mapControls.fitToScreen(free.width, free.height, false, undefined, free); return; }
    // Else the creature that acts with whoever it can take, and two squares round them: whoever it fights may stand there.
    const marks = targets.drawnRef.current.look?.marks;
    const seen = tokens.filter((t) => t === actor || ['can', 'picked'].includes(marks?.get(t.id) ?? ''));
    const round = Math.min(2 * currentMap.gridSize, free.width / view.zoom / 4, free.height / view.zoom / 4);
    const part = boundsOf(seen.map((t) => tokenCentre(t, gridFrame(currentMap))));
    mapControls.bringIntoView({ x: part.x - round, y: part.y - round, width: part.width + 2 * round, height: part.height + 2 * round }, free);
  });
  useEffect(() => { if (performance.now() - aimedAt.current <= AIM_SETTLE_MS) followAim(); }, [aimFoot]);

  /**
   * Select the next token along (`.`) or the one before (`,`): for the GM
   * any token the map draws, and while following the selection in a preview
   * the whole party too; for anyone else their own, paused or not; in the
   * turn order during a fight, then by row from the top and by column.
   * False when there is nothing to step to. A key held down steps once.
   */
  const stepSelection = (direction: StepDirection, repeat: boolean): boolean => {
    if (!currentMap) return false;
    // Following the selection, the party is in reach wherever it stands.
    const candidates = previewing && following ? followStepTokens(tokens, drawnTokens, previewedPlane) : drawnTokens;
    const ordered = selectableTokens(candidates, isGM ? () => true : isOwnToken, useGameStore.getState().combat);
    if (ordered.length === 0) return false;
    if (repeat) return true;
    const nextId = nextSelectedId(ordered, selectedTokenId, direction);
    const next = ordered.find((t) => t.id === nextId);
    if (!next) return false;
    useGameStore.getState().selectToken(next.id);
    keepInView(next);
    return true;
  };

  /**
   * Move a token by an arrow key, by the same put-down a click makes, from
   * the last square sent by arrow while the server's echoes are still on
   * their way, and pan it into view. A token this viewer may not move now
   * is left where it is, and a move that goes nowhere (the token at the
   * edge) sends nothing unless the token is held, whose hold then ends
   * where it stands.
   */
  const moveByArrow = (token: Token, key: ArrowKey, squares: number) => {
    if (!currentMap || !canMoveToken(token)) return;
    const held = draggedToken?.id === token.id;
    const sent = arrowSentRef.current.get(token.id) ?? [];
    const from = sent[sent.length - 1] ?? token.position;
    // A rider and its mount stop together at the edge, as the server will put them.
    const square = keepCoupledOnMap(tokens, token, squareFromArrow(from, token.size, key, squares, currentMap), currentMap);
    if (!held && square.x === from.x && square.y === from.y) return;
    if (!putDown(token, square, { start: !held })) return;
    arrowSentRef.current.set(token.id, [...sent, square]);
    keepInView({ ...token, position: square });
  };

  /**
   * Move several selected tokens by an arrow key, by the same step, as one
   * (putDownGroup): the primary's step, kept whole on the map, and from the
   * last squares sent by arrow, as moveByArrow takes one token.
   */
  const moveGroupByArrow = (group: Token[], key: ArrowKey, squares: number) => {
    if (!currentMap) return;
    const lead = group.find((t) => t.id === selectedTokenId) ?? group[0];
    const fromOf = (t: Token) => {
      const sent = arrowSentRef.current.get(t.id);
      return sent?.[sent.length - 1] ?? t.position;
    };
    const from = fromOf(lead);
    const leadAt = squareFromArrow(from, lead.size, key, squares, currentMap);
    const held = draggedToken?.id === lead.id;
    if (!held && leadAt.x === from.x && leadAt.y === from.y) return;
    const placed = putDownGroup(lead, group.map((t) => t.id), leadAt, currentMap.snapTokens !== false, fromOf, { leadStarts: !held });
    for (const [id, square] of placed) arrowSentRef.current.set(id, [...(arrowSentRef.current.get(id) ?? []), square]);
    const leadPlaced = placed.get(lead.id);
    if (leadPlaced) keepInView({ ...lead, position: leadPlaced });
  };

  /**
   * Pan `token` into the part of the map its action sheet leaves: above the
   * sheet's top on the compact layout, left of its left side on a phone held
   * sideways. A turn pressed in the sheet must be seen. A sheet that covers
   * the whole map leaves nothing to pan into.
   */
  const keepInViewBeside = (token: Token, edge: SheetEdge) => {
    const rect = layersRef.current?.getBoundingClientRect();
    if (!rect) return;
    keepInView(token, edge.side === 'right'
      ? { ...openArea, width: Math.min(openArea.x + openArea.width, edge.at - rect.left) - openArea.x }
      : { ...openArea, height: Math.min(openArea.y + openArea.height, edge.at - rect.top) - openArea.y });
  };

  /** Whether the next token menu to open puts the cursor on its first item. */
  const focusMenuOnOpenRef = useRef(false);

  /**
   * Open a token's menu at its centre on screen, as Enter does, with the
   * cursor on its first item: the token is panned into view first, and the
   * menu is held inside the map once its size is known.
   */
  const openTokenMenuAt = (token: Token) => {
    if (!layersRef.current || !currentMap) return;
    keepInView(token);
    const { zoom, pan } = mapControls.viewRef.current;
    const rect = layersRef.current.getBoundingClientRect();
    const centre = tokenCentre(token, gridFrame(currentMap));
    focusMenuOnOpenRef.current = true;
    setDoorContextMenu(null);
    setTokenMenuSubmenu(null);
    const x = rect.left + centre.x * zoom + pan.x;
    const y = rect.top + centre.y * zoom + pan.y;
    rememberMenuPoint(x, y);
    setTokenMenuTall(false);
    setContextMenu({ token, x, y, fromKeyboard: true });
  };

  /**
   * The keys that act on the selected token: the arrows move it, [ and ]
   * turn it, , and . step the selection, Enter opens its menu; and ? asks
   * for the shortcuts window. True when the map used the key; only then is
   * the browser kept from doing anything with it. A held [, ], , . or ?
   * acts once per press, and a held arrow at the pacer's rate.
   */
  const tokenKey = (e: KeyboardEvent): boolean => {
    const action = mapKeyAction(e);
    if (!action) return false;
    const mine = action.kind === 'tool' ? toolKeyBelongsToMap(e, layersRef.current) : keyBelongsToMap(e, layersRef.current, contextMenuRef.current);
    if (!mine) return false;
    const selected = selectedShown();
    switch (action.kind) {
      case 'move': {
        // With a submenu of the token menu open the arrows are the menu's, wherever its focus is: no token moves under it.
        if (contextMenu && tokenMenuSubmenu) {
          e.preventDefault();
          return true;
        }
        // Every selected token this viewer may move, together.
        const movable = selectedShownAll().filter(canMoveToken);
        if (movable.length === 0) return false;
        // A held arrow moves a group less often, by its size: each step is a pick-up and a drop per token, under the server's 30 a second.
        const now = handlerClock();
        const groupPaced = !e.repeat || movable.length === 1 || now - groupArrowAtRef.current >= GROUP_ARROW_MS_PER_TOKEN * movable.length;
        if (groupPaced && arrowPacer.allow(e.repeat, now)) {
          if (movable.length === 1) moveByArrow(movable[0], action.key, action.squares);
          else {
            groupArrowAtRef.current = now;
            moveGroupByArrow(movable, action.key, action.squares);
          }
        }
        break;
      }
      case 'turn':
        if (!selected || !canRotateToken(selected)) return false;
        if (!e.repeat) rotateToken(selected.id, action.step * ROTATION_STEP);
        break;
      case 'step':
        if (!stepSelection(action.direction, e.repeat)) return false;
        break;
      case 'menu':
        if (!selected || !tokenMenuHasItems(selected, tokenMenuView(selected))) return false;
        if (!e.repeat) openTokenMenuAt(selected);
        break;
      case 'visibility': {
        // The token menu's own Hide from / Reveal to Players, for the GM, outside a preview, on every selected token.
        const items = isGM && !previewing ? visibilityCommands(selectedShownAll()) : [];
        if (items.length === 0) return false;
        if (!e.repeat) for (const item of items) item.run();
        break;
      }
      case 'tool': {
        // What the tool's cell on the rail does, where the rail offers it; Mapmaker keeps the letters to itself.
        const run = paint.on ? null : railKeys[action.tool];
        if (!run) return false;
        if (!e.repeat) run();
        break;
      }
      case 'markers':
        // The GM's walls and lights on this screen (map/gmView.ts).
        if (!isGM) return false;
        if (!e.repeat) setGmMarkersShown(!gmMarkersShown());
        break;
      case 'lighting':
        // Only where the View menu offers it: a map with dynamic lighting.
        if (!isGM || !currentMap?.lightingEnabled) return false;
        if (!e.repeat) setGmLightingPreview(!gmLightingPreview());
        break;
      case 'shortcuts':
        if (!onShowShortcuts) return false;
        if (!e.repeat) onShowShortcuts();
        break;
    }
    e.preventDefault();
    return true;
  };

  const canRollInitiativeFor = (token: Token): boolean => {
    const combat = useGameStore.getState().combat;
    if (!combat.combatants.some((c) => c.tokenId === token.id)) return false;
    if (isGM) return true;
    // Once combat is under way a re-roll re-sorts the order and can skip a
    // turn, so that is the GM's call; and a spectator controls no token. The
    // server enforces both.
    if (combat.active) return false;
    return controlsToken(token, user?.id, userRole);
  };

  /**
   * Roll initiative for a token, sending the result to the tracker rather than
   * only to the dice log.
   *
   * No dice expression is sent. The server works out what initiative means for
   * this combatant from its character sheet or stat block — it is the only side
   * holding either, and some systems do not roll at all. That also means this
   * and the tracker's own die button cannot disagree.
   */
  const rollInitiativeForToken = (tokenId: string, typed?: TypedRoll) => {
    if (!socket || !currentMap) return;
    const token = tokens.find((t) => t.id === tokenId);
    socket.emitInitiativeRoll({
      tokenId,
      mapId: currentMap.id,
      characterName: token ? tokenPublicName(token) : undefined,
      ...(typed && { typed }),
    });
  };

  /** One command of the token menu (map/tokenMenuItems.ts) for this viewer, if the menu offers it. */
  const tokenMenuCommand = (token: Token, id: string) =>
    findCommand(tokenMenuItems(liveMenuToken(token), { ...tokenMenuView(token), actions: tokenMenuActions }), id);

  /**
   * The menu's Hide from / Reveal to Players for each of `tokens` it would
   * change: hide them all while any is shown to the players, else reveal
   * them all, so a mixed selection ends up one way rather than swapped.
   */
  const visibilityCommands = (tokens: readonly Token[]) => {
    const hide = tokens.some((t) => t.visible);
    return tokens.filter((t) => t.visible === hide).map((t) => tokenMenuCommand(t, 'visibility')).filter((i) => i !== undefined);
  };

  /**
   * The token bar's buttons: the token menu's most used commands for this
   * viewer, and More for the rest of the menu.
   */
  const tokenBarActions = (token: Token): BarAction[] => {
    const items = tokenMenuItems(liveMenuToken(token), { ...tokenMenuView(token), actions: tokenMenuActions });
    const out: BarAction[] = [];
    // The bar's own words where they differ from the menu's: a button says what it does, the menu's check what is on.
    const words: Record<string, string> = { edit: 'Edit Token', visibility: token.visible ? 'Hide from Players' : 'Reveal to Players' };
    const icons: Array<[string, LucideIcon, boolean?]> = [
      ['roll', Dices], ['roll-creature', Dices], ['edit', Pencil],
      ['visibility', token.visible ? EyeOff : Eye],
      // A player's turns; the GM's stay in the menu, to keep the bar short.
      ...(isGM ? [] : [['rotate-left', RotateCcw], ['rotate-right', RotateCw]] as Array<[string, LucideIcon]>),
      ['remove', Trash2, true],
    ];
    for (const [id, icon, danger] of icons) {
      const item = findCommand(items, id);
      if (!item) continue;
      out.push({ id, label: words[id] ?? item.label, icon, danger, run: (at) => { rememberMenuPoint(at.x, at.y); item.run(); } });
    }
    // More where the menu holds anything the bar does not: a submenu counts as one.
    const commands = items.filter((i) => i.kind === 'command').length;
    if (commands > out.length) out.push({ id: 'more', label: 'More actions', icon: Ellipsis, run: () => openTokenMenuAt(token) });
    return out;
  };

  /**
   * The bar's buttons for several selected tokens: the GM's Hide from or
   * Reveal to Players and Remove from Map, each the token menu's own
   * command run on every token it applies to, Remove behind one question.
   */
  const groupBarActions = (shown: readonly Token[]): BarAction[] => {
    const out: BarAction[] = [];
    const visibility = visibilityCommands(shown);
    if (visibility.length > 0) {
      const hide = shown.some((t) => t.visible);
      out.push({ id: 'visibility', label: hide ? 'Hide from Players' : 'Reveal to Players', icon: hide ? EyeOff : Eye, run: () => { for (const item of visibility) item.run(); } });
    }
    const removals = shown.map((t) => tokenMenuCommand(t, 'remove')).filter((i) => i !== undefined);
    if (removals.length > 0) {
      out.push({ id: 'remove', label: 'Remove from Map', icon: Trash2, danger: true, run: () => { setRemovingTokens([]); for (const item of removals) item.run(); } });
    }
    return out;
  };

  /** The token a menu opened on, as it is now: Size keeps the menu open and shows its change. */
  const liveMenuToken = (token: Token): Token => tokens.find((t) => t.id === token.id) ?? token;

  /**
   * A roll from the map's roll pickers and the stat block cards, into the
   * dice log: secret while the GM prepares a map the table is not on. It
   * names the token it is for, so the server names the roll by it and keeps
   * a hidden token's roll secret; otherwise `secret` is left to the server.
   */
  const rollAtTable = (tokenId: string) => (expression: string, purpose: string, characterName?: string, damageParts?: DamageRollPart[], terms?: RollTerm[]) =>
    tableRoll({ expression, purpose, characterName, damageParts, terms: terms ?? creatureRollTerms(tokens.find((t) => t.id === tokenId), expression, purpose), ...tokenRollFields(tokenId, currentMap?.id), ...(isPreparing ? { secret: true } : {}) });

  /**
   * The GM makes a token `cells` squares a side, its top-left corner kept
   * (map/tokenResize.ts): drawn at once, taken back if the server refuses.
   */
  const resizeToken = async (token: Token, cells: number) => {
    if (!campaign?.id || !currentMap?.id) return;
    const update = resizeUpdate(token, cells, currentMap);
    if (!update) return;
    const mapId = currentMap.id;
    useGameStore.getState().patchToken(token.id, update, mapId);
    try {
      await api.updateToken(campaign.id, mapId, token.id, update);
    } catch (err) {
      useGameStore.getState().patchToken(token.id, { size: token.size, position: token.position }, mapId);
      showToast(apiErrorMessage(err) || 'Could not resize the token.', 'error');
    }
  };

  /** The party has reached a hidden place: the players see its token from now on. */
  const showPlace = async (place: Token) => {
    if (!campaign?.id || !currentMap?.id) return;
    const mapId = currentMap.id;
    useGameStore.getState().patchToken(place.id, { visible: true }, mapId);
    try {
      await api.updateToken(campaign.id, mapId, place.id, { visible: true });
    } catch (err) {
      useGameStore.getState().patchToken(place.id, { visible: false }, mapId);
      showToast(apiErrorMessage(err) || 'Could not show the place.', 'error');
    }
  };

  /**
   * What the token menu's items do (map/tokenMenuItems.ts). The menu closes
   * before each runs, but for the turns, which keep it open.
   */
  const tokenMenuActions: TokenMenuActions = {
    ...creatureActions.actions,
    setTakeAlong: (token, on) => {
      const held = grapplesOf(token, tokens, tableEffects, currentMap).map((g) => g.effectId);
      setLeftBehind((off) => new Set(on ? [...off].filter((id) => !held.includes(id)) : [...off, ...held]));
    },
    teleport: (token) => { putRailCardsAway('teleport'); teleport.open(token.id); },
    placeCreatures: (token) => { if (token.characterId) summon.open({ casterCharacterId: token.characterId, casterTokenId: token.id, spell: null, slotLevel: null }); },
    push: (token) => setPushTokenId(token.id),
    ...(!previewing && { senseTraps: (token: Token) => setSensing((was) => ({ token, asked: (was?.asked ?? 0) + 1 })) }),
    applyEffect: (token) => setApplyingFrom(token.id),
    ...(playedGameSystem(campaign?.gameSystem) === 'FIFTH_EDITION' && { lastingChange: (token: Token) => setLastingFor(token.id) }),
    // Its rolls go out under this token's name, from this map: the GM's alone while the map is being prepared (SheetHost).
    viewSheet: (token) => {
      if (token.characterId) openSheet({ characterId: token.characterId, tokenId: token.id, mapId: currentMap?.id });
    },
    // Left out in a preview, which draws no block and shows nothing of the GM's own.
    statBlock: previewing ? undefined : (token) => useStatBlockCards.getState().open(token.id),
    rollCharacter: (token) => {
      if (!token.characterId) return;
      setRollPicker({
        characterId: token.characterId, tokenId: token.id, canRollInitiative: canRollInitiativeFor(token), at: menuPointRef.current,
      });
    },
    grantTemporaryHp: (token) => setTemporaryHpTokenId(token.id),
    rotate: (token, step) => { rotateToken(token.id, step); },
    resize: (token, cells) => { void resizeToken(token, cells); },
    rollCreature: (token) => setNpcRollPicker({ tokenId: token.id, at: menuPointRef.current }),
    edit: (token) => onEditToken?.(token),
    addToInitiative: (token, mapId) => socket?.emitInitiativeAdd({ tokenId: token.id, mapId }),
    duplicate: async (shown) => {
      if (!campaign?.id || !currentMap?.id) return;
      try {
        const token = await ownLook(trueToken(shown));
        // Place the copy one cell along, clamped to the map
        const position = clampTokenPosition(
          { x: token.position.x + 1, y: token.position.y + 1 },
          token.size,
          currentMap
        );
        const result = await api.addToken(campaign.id, currentMap.id, {
          ...tokenCopyRequest(token, position),
          // A copy starts fresh and belongs to nobody's character:
          // two tokens on one sheet would follow the same hit
          // points and both count as that player's own.
          characterId: null,
          controlledBy: copyController(token.controlledBy, campaign?.memberships),
          hp: token.hp ? { current: token.hp.max, max: token.hp.max, temp: 0 } : null,
          conditions: [],
        });
        useGameStore.getState().addToken(result.token, currentMap.id);
      } catch (err) {
        // A copy is a new token, so an older one whose fields predate
        // validation is refused: say which, so the GM can fix it in Edit Token.
        showToast(apiErrorMessage(err) || 'Failed to duplicate the token.', 'error');
      }
    },
    saveAsTemplate: async (shown) => {
      if (!campaign?.id) return;
      // A sheet that cannot be read would leave the form's picture and size on the template for good.
      const token = await ownLook(trueToken(shown)).catch(() => null);
      if (!token) return void showToast('Could not save the token as a template.', 'error');
      // A template has no link to the library, so it takes the linked creature's description along.
      let statBlock = token.statBlock || null;
      let descriptionLost = false;
      if (statBlock && statBlock.description === undefined && token.creatureTemplateId) {
        const creature = await api.getCreature(campaign.id, token.creatureTemplateId).catch(() => null);
        descriptionLost = !creature;
        if (creature?.statBlock?.description) statBlock = { ...statBlock, description: creature.statBlock.description };
      }
      try {
        await api.saveTokenAsTemplate(campaign.id, {
          name: token.name,
          imageUrl: token.imageUrl || null,
          type: token.type,
          disposition: token.disposition,
          displayMode: token.displayMode || 'pog',
          size: trueTokenSize(token),
          notes: token.notes || null,
          hp: token.hp || null,
          showHpBar: token.showHpBar,
          statBlock,
          sightRadius: token.sightRadius ?? null,
          ...(token.object && { object: token.object }),
          ...(token.siege && { siege: token.siege }),
        });
        showToast(`Saved ${tokenDisplayName(token)} as a template${descriptionLost ? ', without its description, which could not be read' : ''}`, descriptionLost ? 'warning' : 'success');
      } catch (err) {
        showToast(apiErrorMessage(err) || 'Could not save the token as a template.', 'error');
      }
    },
    setVisible: async (token, visible) => {
      if (!campaign?.id || !currentMap?.id) return;
      try {
        await setTokenFlag(campaign.id, currentMap.id, token, 'visible', visible);
      } catch (err) {
        showToast(apiErrorMessage(err) || (visible ? 'Could not show the token to players.' : 'Could not hide the token from players.'), 'error');
      }
    },
    setObscured: async (token, obscured) => {
      if (!campaign?.id || !currentMap?.id) return;
      try {
        await setTokenFlag(campaign.id, currentMap.id, token, 'obscured', obscured);
      } catch (err) {
        showToast(apiErrorMessage(err) || (obscured ? "Could not obscure the token's identity." : "Could not reveal the token's identity."), 'error');
      }
    },
    setNameHidden: async (token, hidden) => {
      if (!campaign?.id || !currentMap?.id) return;
      try {
        await setTokenFlag(campaign.id, currentMap.id, token, 'nameHidden', hidden);
      } catch (err) {
        showToast(apiErrorMessage(err) || (hidden ? "Could not hide the token's name." : "Could not show the token's name."), 'error');
      }
    },
    setLayer: async (token, layer) => {
      if (!campaign?.id || !currentMap?.id) return;
      setIsMovingTokenLayer(true);
      try {
        await api.updateToken(campaign.id, currentMap.id, token.id, { layer });
        useGameStore.getState().patchToken(token.id, { layer }, currentMap.id);
      } catch (err) {
        showToast(apiErrorMessage(err) || (layer === TokenLayer.SPIRIT
          ? 'Could not send the token to the spirit layer.'
          : 'Could not return the token to the material plane.'), 'error');
      } finally {
        setIsMovingTokenLayer(false);
      }
    },
    moveToMap: async (token, mapId) => {
      if (!campaign?.id || !currentMap?.id) return;
      setIsMoveToMapLoading(true);
      try {
        // One request: the server moves the token as it is and
        // tells everyone on this map itself.
        await api.moveTokens(campaign.id, currentMap.id, [token.id], mapId);
        useGameStore.getState().removeToken(token.id, currentMap.id);
      } catch (err) {
        showToast(apiErrorMessage(err) || 'Could not move the token to that scene.', 'error');
      } finally {
        setIsMoveToMapLoading(false);
      }
    },
    mountOn: async (token, mountId) => {
      if (!campaign?.id || !currentMap?.id) return;
      try {
        await api.updateToken(campaign.id, currentMap.id, token.id, { mountedOn: mountId });
        // The server puts the rider on the mount's square; the map it sends next draws it above.
        const mountToken = useGameStore.getState().tokens[mountId];
        useGameStore.getState().patchToken(token.id, { mountedOn: mountId, ...(mountToken && { position: mountToken.position }) }, currentMap.id);
      } catch (err) {
        showToast(apiErrorMessage(err) || 'Could not mount the token.', 'error');
      }
    },
    dismount: async (token) => {
      if (!campaign?.id || !currentMap?.id) return;
      try {
        await api.updateToken(campaign.id, currentMap.id, token.id, { mountedOn: null });
        useGameStore.getState().patchToken(token.id, { mountedOn: null }, currentMap.id);
      } catch (err) {
        showToast(apiErrorMessage(err) || 'Could not dismount the token.', 'error');
      }
    },
    setMountActs: async (token, mountActs) => {
      if (!campaign?.id || !currentMap?.id) return;
      try {
        await api.updateToken(campaign.id, currentMap.id, token.id, { mountActs });
        useGameStore.getState().patchToken(token.id, { mountActs }, currentMap.id);
      } catch (err) {
        showToast(apiErrorMessage(err) || 'Could not change how the mount acts.', 'error');
      }
    },
    takeBackRide: (token) => void socket?.setEconomy({ tokenId: token.id, patch: { undo: { ride: true } } }),
    unseat: async (token, how) => {
      if (!currentMap?.id) return;
      const done = await socket?.unseat({ mapId: currentMap.id, tokenId: token.id, ...(how === 'save' ? { save: true as const } : { prone: how === 'prone' }) });
      if (done && !done.ok) showToast(done.error, 'error');
    },
    remove: (token) => setRemovingTokens((asked) => [...asked.filter((t) => t.id !== token.id), token]),
  };

  /**
   * Open the menu a right-click or a long-press opens at page point
   * (clientX, clientY), and say whether one opened: the token menu on a
   * token whose menu has something for this viewer, selecting it, else the
   * door menu on a door the map offers. A held token goes back first, as a
   * right-click always put it back. One function decides both, so a finger
   * is offered exactly what a mouse is.
   */
  const openMenuAt = (clientX: number, clientY: number): boolean => {
    if (!layersRef.current || !currentMap) return false;

    // Always close any open door context menu first
    setDoorContextMenu(null);

    // Cancel any picked-up token (right-click cancels movement)
    if (draggedToken) cancelHold();

    // Get grid + screen coordinates of click
    const rect = layersRef.current.getBoundingClientRect();
    const screenX = clientX - rect.left;
    const screenY = clientY - rect.top;

    // Check tokens first — they sit on a higher visual layer than doors. A
    // token whose menu would be empty for this viewer is passed over.
    // In Player Preview this finds a creature the preview hides too, and opens
    // the GM's menu for it: the GM previewing is still the GM.
    const gridPoint = mapPxToGridPoint(screenToMapPx(screenX, screenY), gridFrame(currentMap));
    const token = getTokenAtPosition(gridPoint.x, gridPoint.y);
    const asked = choosing && token && drawnIds.has(token.id) ? token.id : null;
    if (asked) {
      setLookedAt(asked);
      setSelectionDetailsClosedFor(null);
    }
    if (token && tokenMenuHasItems(token, tokenMenuView(token))) {
      rememberMenuPoint(clientX, clientY);
      // One of several selected tokens keeps them selected: the menu has an action for them all.
      if (drawnIds.has(token.id)) {
        const { selectedTokenIds: held, selectTokens } = useGameStore.getState();
        selectTokens(held.includes(token.id) ? held : [token.id], token.id);
      }
      // A new menu opens with its submenu shut, as Enter's does, whatever was open in the last.
      setTokenMenuSubmenu(null);
      setTokenMenuTall(false);
      setContextMenu({ token, x: clientX, y: clientY });
      return true;
    }
    setContextMenu(null);
    // With no menu for this viewer the card is still asked for.
    if (asked) {
      useGameStore.getState().selectToken(asked);
      return true;
    }

    // Door hit-test: right-click opens the full door state menu (only in pan
    // mode, and not while targets are chosen), for a door the map offers this viewer
    if (!wallMode && !fogMode && !choosing) {
      const door = doorAt(screenToMapPx(screenX, screenY));
      if (door) {
        setDoorContextMenu({ door, x: clientX, y: clientY });
        return true;
      }
    }
    return false;
  };

  /** Ping the map at page point (clientX, clientY), if that is on the map. */
  const pingAt = (clientX: number, clientY: number) => {
    if (!layersRef.current) return;
    const rect = layersRef.current.getBoundingClientRect();
    pingMapPx(screenToMapPx(clientX - rect.left, clientY - rect.top));
  };
  /** Ping map pixel `at` for the table, as Tab does, if it is on the map. */
  const pingMapPx = (at: { x: number; y: number }) => {
    if (!currentMap) return;
    const onMap = at.x >= 0 && at.y >= 0 && at.x <= currentMap.width * currentMap.gridSize && at.y <= currentMap.height * currentMap.gridSize;
    if (onMap) socket?.emitMapPing({ mapId: currentMap.id, x: at.x, y: at.y });
  };

  const handleContextMenu = (event: React.MouseEvent<HTMLCanvasElement>) => {
    const e = fromMouseEvent(event);
    e.preventDefault();
    if (!canvasRef.current || !currentMap) return;
    // The right button pans while a wall, fog, light or draw tool is up, so no menu
    // opens: some browsers send this event as the button goes down, before
    // any drag, so a drag cannot be told from a click here. A finger's
    // long-press does nothing there either, and its press stays free to drag.
    const picking = inputOwner === 'target' && choosing === 'creatures';
    if (inputOwner !== null && !picking) return;

    // A stylus opens no menu by holding, but some browsers turn a stylus
    // held still into a right-click (Windows Ink does). Its barrel button's
    // right-click presses button 2, not the tip, and opens the menu.
    if (penTipsRef.current.size > 0) return;

    // While creatures are chosen a hold on empty map does nothing, as the recogniser's own: no ping.
    if (picking && !longPressAllowedRef.current(e.clientX, e.clientY)) return;

    // A finger's press the recogniser is timing is the browser's own
    // long-press (Android's), whatever pointer type the event carries, which
    // Firefox's may not: the recogniser holds the press, so its lift is no
    // tap, and the long-press opens what its own timer would have. One it
    // already holds was the timer's: whichever of the two comes second does
    // nothing. Any other touch on the glass, such as a palm the recogniser
    // ignores beside a stylus, leaves a right-click a right-click.
    for (const pointerId of fingerDownsRef.current.keys()) {
      if (gestures.hold(pointerId)) {
        followPress();
        longPress(pointerId, e.clientX, e.clientY);
        return;
      }
      if (gestures.isHeld(pointerId)) return;
    }

    // A right click opens the creature as the button comes up (releaseButton); a Mac's Ctrl+click has no such button.
    if (picking && !e.ctrlKey) return;
    openMenuAt(e.clientX, e.clientY);
  };

  /**
   * Handle mouse wheel (zoom)
   */
  // On the hook's own handler, which keeps its identity: the controls object
  // is new each render, and the listener went off and on again with it.
  const wheelZoom = mapControls.handleWheel;
  const gestureOnRef = useRef(false);
  const handleWheel = useCallback(
    (e: WheelEvent) => {
      if (!layersRef.current) return;
      // A Safari pinch already zooms by its gesture events; a Ctrl wheel during one would zoom twice.
      if (gestureOnRef.current && e.ctrlKey) { e.preventDefault(); return; }
      const rect = layersRef.current.getBoundingClientRect();
      wheelZoom(e, rect);
    },
    [wheelZoom]
  );

  /**
   * Attach wheel event listener
   */
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    canvas.addEventListener('wheel', handleWheel, { passive: false });

    return () => {
      canvas.removeEventListener('wheel', handleWheel);
    };
  }, [handleWheel]);

  // Safari on a Mac sends a trackpad pinch as gesture events, not as a
  // wheel with Ctrl. On a touch screen the pointer gestures pinch already,
  // so these are only taken where there is none (maxTouchPoints 0).
  const { pinchStart: gesturePinchStart, gestureBy } = mapControls;
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || navigator.maxTouchPoints > 0) return;
    type Gesture = Event & { scale: number; clientX: number; clientY: number };
    const start = (e: Event) => { e.preventDefault(); gestureOnRef.current = true; gesturePinchStart(); };
    const end = () => { gestureOnRef.current = false; };
    const change = (e: Event) => {
      e.preventDefault();
      const g = e as Gesture;
      const rect = (layersRef.current ?? canvas).getBoundingClientRect();
      gestureBy(g.scale, { x: g.clientX - rect.left, y: g.clientY - rect.top });
    };
    canvas.addEventListener('gesturestart', start);
    canvas.addEventListener('gesturechange', change);
    canvas.addEventListener('gestureend', end);
    return () => {
      canvas.removeEventListener('gestureend', end);
      canvas.removeEventListener('gesturestart', start);
      canvas.removeEventListener('gesturechange', change);
    };
  }, [gesturePinchStart, gestureBy]);

  /**
   * Close context menu when clicking elsewhere
   */
  // The popover's: an action sheet closes itself, and a click on one of its
  // rows that keeps the menu open would close it.
  useEffect(() => {
    const handleClick = () => closeTokenMenu();
    if (!contextMenu || compact) return;
    window.addEventListener('click', handleClick);
    return () => window.removeEventListener('click', handleClick);
  }, [contextMenu, closeTokenMenu, compact]);

  // Close door context menu on any left-click outside it
  useEffect(() => {
    if (!doorContextMenu || compact) return;
    const handleClick = (e: MouseEvent) => {
      // The click of the mouse press that opened it (a locked door) is no click elsewhere.
      const own = doorContextMenu.pressed && Math.hypot(e.clientX - doorContextMenu.x, e.clientY - doorContextMenu.y) < TAP_SLOP_PX;
      if (!own) setDoorContextMenu(null);
    };
    window.addEventListener('click', handleClick);
    return () => window.removeEventListener('click', handleClick);
  }, [doorContextMenu, compact]);

  // A menu opened elsewhere, the roster's or the tracker's, closes these: the
  // right-click or long-press that opened it sent no click. And their opening
  // closes one of those, which a long-press here, sending no mousedown, would
  // leave open beside them.
  const mapMenuOpen = contextMenu !== null || doorContextMenu !== null;
  useEffect(() => {
    if (!mapMenuOpen) return;
    menuOpened();
    return whenMenuOpens(() => {
      closeTokenMenu();
      setDoorContextMenu(null);
    });
  }, [mapMenuOpen, closeTokenMenu]);
  // While one is open it is a menu on the screen, as the roll pickers and the
  // roster's menu are, so the tap that closes it is not the first of a double
  // tap to ping.
  useEffect(() => (mapMenuOpen ? menuShown() : undefined), [mapMenuOpen]);

  // After context menu renders, adjust position so it doesn't overflow the
  // viewport; again when Move to Map… opens or closes, which changes its
  // height. On a touch screen its height is capped at the viewport's (the
  // menu scrolls), so a menu opened upward from the point keeps its top on
  // the screen.
  useEffect(() => {
    if (!contextMenu || !contextMenuRef.current) {
      // An action sheet, which the compact layout draws, puts the focus on
      // its first item itself.
      if (contextMenu) focusMenuOnOpenRef.current = false;
      setContextMenuPos(null);
      setTokenMenuTall(false);
      return;
    }
    const rect = contextMenuRef.current.getBoundingClientRect();
    // Measured again once it scrolls, which places it.
    if (!tokenMenuTall && rect.height > window.innerHeight - 2 * MENU_EDGE) {
      setTokenMenuTall(true);
      return;
    }
    let { x: adjustedX, y: adjustedY } = flipOntoScreen(contextMenu, rect, { width: window.innerWidth, height: window.innerHeight });
    // A menu opened by Enter sits at a token, which may be near any edge of
    // the map: it is held inside the map on all four.
    const area = contextMenu.fromKeyboard ? layersRef.current?.getBoundingClientRect() : undefined;
    if (area && area.width > 0 && area.height > 0) {
      adjustedX = Math.max(area.left, Math.min(contextMenu.x, area.right - rect.width));
      adjustedY = Math.max(area.top, Math.min(contextMenu.y, area.bottom - rect.height));
    }
    // One that scrolls keeps its whole height on the window, wherever the map begins.
    if (tokenMenuTall) adjustedY = Math.max(MENU_EDGE, Math.min(adjustedY, window.innerHeight - rect.height - MENU_EDGE));
    setContextMenuPos({ x: adjustedX, y: adjustedY });
    // `compact`: a menu open as the layout turns from the compact one, which
    // drew it as an action sheet, is placed as the popover and shown.
  }, [contextMenu, tokenMenuSubmenu, tokenMenuTall, compact]);
  // The door menu is placed as the token menu is, flipped to stay on the screen.
  useEffect(() => {
    if (!doorContextMenu || !doorMenuRef.current) {
      setDoorMenuPos(null);
      return;
    }
    const rect = doorMenuRef.current.getBoundingClientRect();
    setDoorMenuPos(flipOntoScreen(doorContextMenu, rect, { width: window.innerWidth, height: window.innerHeight }));
  }, [doorContextMenu, compact]);

  // A menu opened from the keyboard puts the cursor on its first item once
  // it is placed, and so visible: a hidden button cannot take focus.
  useEffect(() => {
    if (!contextMenuPos || !focusMenuOnOpenRef.current) return;
    focusMenuOnOpenRef.current = false;
    contextMenuRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
  }, [contextMenuPos]);

  // (Token tween + fog reveal rAF loops live in ./map/useMapAnimations)

  // What a screen reader hears of the selection: the token and its square,
  // said again as it moves. Nothing for a token the screen does not draw.
  const selectedToken = selectedShown();
  // The selected token's details, where no hover card shows: the token as
  // the screen draws it (in a preview, as the previewed viewer is sent it),
  // nothing for one it does not draw, and nothing where a press opens the
  // token's block or sheet (map/tokenPress.ts). After a mouse's press too, but
  // while it carries the token.
  // Hovering the selected token keeps its selection card (with its actions) rather than the hover card.
  // Not while targets are chosen: it would lie over the creatures beside it, or the spot an area is placed on.
  const hoverCardShown = !choosing && !!hoverToken && hoverToken.id !== targets.picked && hoverCoords !== null
    && !(selectedToken && hoverToken.id === selectedToken.id && selectionDetailsClosedFor !== selectedToken.id && !(lastPressKind === 'mouse' && draggedToken));
  const drawnSelected = selectedToken && (!choosing || lookedAt === selectedToken.id) && !hoverCardShown && selectionDetailsClosedFor !== selectedToken.id
    && !(lastPressKind === 'mouse' && draggedToken)
    ? drawnTokens.find((t) => t.id === selectedToken.id) ?? null
    : null;
  const selectionDetails = drawnSelected && pressOpens(drawnSelected) === 'card' ? drawnSelected : null;
  const selectionAnnouncement = selectedToken
    ? `Selected ${tokenDisplayName(selectedToken)}, square ${Math.round(selectedToken.position.x)}, ${Math.round(selectedToken.position.y)}`
    : '';

  /** Opening one of the rail's cards puts the others away, so one card shows beside the rail. */
  const putRailCardsAway = (keep: RailCardKey | 'grid' | 'ping' | 'select' | 'target' | 'summon') => {
    if (keep !== 'draw') setDrawKind(null);
    if (keep !== 'select') setSelecting(false);
    if (keep !== 'measure' && keep !== 'aoe') putRulerAway();
    if (keep !== 'gm' && stackShown) hideTools();
    if (keep !== 'ping') setPingArmed(false);
    if (keep !== 'teleport') teleport.close();
    if (keep !== 'travel') travel.close();
    setRailPopover((open) => (open === keep ? open : null));
  };
  // What the rail's cells do.
  const mapControlActions: MapControlsActions = {
    fit: fitMap,
    toggleRuler: () => { if (!showRuler) putRailCardsAway('measure'); handleToggleRuler(); },
    toggleAoE: () => { if (!showAoE) putRailCardsAway('aoe'); handleToggleAoE(); },
    toggleTools: () => (stackShown ? hideTools() : showTools()),
    togglePaint: () => togglePaint(),
  };

  // A sheet's Place area (utils/spells.ts): the AoE tool opens, filled from the spell.
  const spellAreaRef = useRef<(aoe: SpellAoE) => void>(() => {});
  spellAreaRef.current = (aoe) => {
    if (!showAoE) mapControlActions.toggleAoE();
    applySpellAoE(aoe);
  };
  useEffect(() => {
    const place = (e: Event) => spellAreaRef.current((e as CustomEvent<SpellAoE>).detail);
    window.addEventListener(PLACE_SPELL_AREA_EVENT, place);
    return () => window.removeEventListener(PLACE_SPELL_AREA_EVENT, place);
  }, []);
  // A sheet's teleport by a feature (utils/spells.ts): the Teleport card for its token.
  const jumpRef = useRef<(placed: PlacedTeleport) => void>(() => {});
  jumpRef.current = ({ tokenId, ...feature }) => { putRailCardsAway('teleport'); teleport.open(tokenId, feature); };
  useEffect(() => {
    const place = (e: Event) => jumpRef.current((e as CustomEvent<PlacedTeleport>).detail);
    window.addEventListener(PLACE_TELEPORT_EVENT, place);
    return () => window.removeEventListener(PLACE_TELEPORT_EVENT, place);
  }, []);
  // The log's Place creatures (utils/summoning.ts): the window for that cast.
  const summonRef = useRef(summon.open);
  summonRef.current = summon.open;
  useEffect(() => {
    const place = (e: Event) => summonRef.current((e as CustomEvent<SummonCast>).detail);
    window.addEventListener(PLACE_CREATURES_EVENT, place);
    return () => window.removeEventListener(PLACE_CREATURES_EVENT, place);
  }, []);
  // Edit beside the top bar's sheltered areas: their tool, in the DM tools' place.
  const sheltersRef = useRef(() => {});
  sheltersRef.current = () => {
    if (paint.on) paint.close();
    showTools();
    setGmTool({ kind: 'shelter' });
  };
  useEffect(() => {
    const edit = () => sheltersRef.current();
    window.addEventListener(EDIT_SHELTERS_EVENT, edit);
    return () => window.removeEventListener(EDIT_SHELTERS_EVENT, edit);
  }, []);
  const summonBar = (className: string) => summon.active && summon.pick && (
    <SummonBar creature={summon.pick.creature} disposition={summon.casterToken?.disposition} placed={summon.spots.length} count={summon.count} busy={summon.busy}
      onUndo={summon.undo} onDone={() => void summon.send()} onCancel={summon.close} className={className} />
  );
  // Place freely is offered to the GM on a square map whose tokens snap; elsewhere the map decides alone.
  const placeFreelyOffered = placeFreelyShown({ isGM, hasMap: !!currentMap, snapTokens: currentMap?.snapTokens, hex: !!currentMap && isHexGrid(gridFrame(currentMap)), paintOn: paint.on });

  /**
   * Take up a drawing tool, putting away what would take its presses (a GM
   * tool, the ruler, the area template, a held token).
   */
  const takeUpDraw = (kind: DrawToolKind) => {
    setGmTool(null);
    setSelectedLightId(null);
    putRulerAway();
    if (draggedToken) cancelHold();
    // One card beside the rail (a strip on a phone) at a time.
    setToolsShown(false);
    setRailPopover(null);
    setPingArmed(false);
    setSelecting(false);
    setDrawKind(kind);
  };
  /** Open Draw with the pen (from the laser: the tool before it), or put it away. */
  const toggleDraw = () => {
    if (drawKind && drawKind !== 'laser') {
      setDrawKind(null);
      return;
    }
    takeUpDraw(eraseOnly ? 'eraser' : drawKind === 'laser' ? lastDrawKind.current : 'pen');
  };
  /** The laser pointer at once, without a card; or off. */
  const toggleLaser = () => {
    if (drawKind === 'laser') {
      setDrawKind(null);
      return;
    }
    takeUpDraw('laser');
  };
  /**
   * Turn Paint on, putting away what would take its presses or keys (Draw,
   * a GM tool and the chosen light, the ruler and the area template, the
   * armed Ping, a held token, the selected token and walls) and Player
   * Preview, which Paint is not drawn in; or turn it off.
   */
  const togglePaint = () => {
    if (paint.on) {
      paint.close();
      return;
    }
    openPaint();
  };
  const openPaint = () => {
    setDrawKind(null);
    setSelecting(false);
    setGmTool(null);
    setSelectedLightId(null);
    putRulerAway();
    setPingArmed(false);
    if (draggedToken) cancelHold();
    useGameStore.getState().selectToken(null);
    setSelectedWallIds(new Set());
    setHoverToken(null);
    setGmPreviewPlayerView(false);
    setToolsShown(false);
    setRailPopover(null);
    // The lighting's map-sized canvases are drawn for a preview alone, and
    // made again when one is next on: their memory goes to the picture.
    const own = ownCanvasesRef.current;
    for (const ref of [lightingOffscreenRef, lightCoverageOffscreenRef, lightOnlyOffscreenRef, areaFxCache.scratch, edgeOffscreenRef, blurOffscreenRef, wideOffscreenRef, greyOffscreenRef, own.lightingCanvas, own.coverageCanvas, own.lightCanvas]) {
      if (ref.current) releaseCanvas(ref.current);
      ref.current = null;
    }
    releaseMoving();
    lightingCompositeRef.current = null;
    paint.open();
  };
  // Draw, a GM tool, the ruler, the area template or the armed Ping coming
  // up from anywhere (a panel, Map controls on a phone) puts Paint away, as
  // Paint puts each of them away; so does the map's picture turning out to
  // be an uploaded one.
  const putPaintAway = useEffectEvent(() => {
    if (paint.on) paint.close();
  });
  const otherToolUp = drawKind !== null || gmTool !== null || showRuler || showAoE || pingArmed || pictureKind === 'uploaded';
  useEffect(() => {
    if (otherToolUp) putPaintAway();
  }, [otherToolUp]);
  // A map just made with Draw a map opens with Paint on, once it is on
  // screen and its picture is known to be drawn.
  const openOnMapId = usePaintStore((st) => st.openOnMapId);
  const openPaintWhenShown = useEffectEvent(() => {
    usePaintStore.getState().openWhenShown(null);
    openPaint();
  });
  // Paint pressed before its draft had been looked for waits here too.
  useEffect(() => {
    if (openOnMapId !== null && openOnMapId === currentMap?.id && paintOffered && paint.ready && !paint.on) openPaintWhenShown();
  }, [openOnMapId, currentMap?.id, paintOffered, paint.ready, paint.on]);
  /**
   * On the compact layout the GM's tool stack shows while Tools is on, and
   * while a tool from it is armed, so a tool armed as the layout turns
   * compact keeps its panel, with its Done and Cancel, in sight.
   */
  const stackShown = toolsShown || gmTool !== null;
  /** Put the GM's armed tool away, with what it had begun: a wall line or polygon, a fog box, the chosen light. */
  const putGmToolAway = () => {
    wallPanel.onCollapse?.();
    setFogMode(null);
    cancelFogDrag();
    setLightMode(null);
    setSelectedLightId(null);
    setGmTool((prev) => (prev?.kind === 'shelter' ? null : prev));
  };
  /** Tools on: the stack shows, and Draw is put away, as a GM tool puts it away. */
  const showTools = () => {
    setDrawKind(null);
    setSelecting(false);
    putRulerAway();
    setRailPopover(null);
    setPingArmed(false);
    setToolsShown(true);
  };
  /** What the door menu does (map/doorMenuItems.ts). In a player's view the wall tools draw nothing, so the lock's settings are not offered. */
  const doorActions: DoorMenuContext['actions'] = {
    setType: setDoorType,
    knock: (door) => void knockDoor(door),
    notice: (door) => void doorNotices.ask(door),
    lockSettings: previewing ? undefined : (door) => {
      showTools();
      setWallMode('wall-select');
      setSelectedWallIds(new Set([door.id]));
    },
  };
  /** Tools off: the stack hides, and takes its armed tool with it. */
  const hideTools = () => {
    putGmToolAway();
    setToolsShown(false);
  };
  /** How many drawings Clear mine, or for the GM Clear drawings, would erase. */
  const clearableDrawings = mapDrawings.drawings.filter((d) => d.layer === 'MARKUP' && !d.id.startsWith('pending:')
    && (isGM || (d.authorId === user?.id && canEraseDrawing(userRole ?? undefined, user?.id, d)))).length;
  /** For the GM: each other member with drawings Clear one member's would erase, and how many. */
  const membersWithDrawings = useMemo((): MemberDrawings[] => {
    if (!isGM) return [];
    const counts = new Map<string, number>();
    for (const d of mapDrawings.drawings) {
      if (d.layer !== 'MARKUP' || d.audience !== 'ALL' || !d.authorId || d.authorId === user?.id || d.id.startsWith('pending:')) continue;
      counts.set(d.authorId, (counts.get(d.authorId) ?? 0) + 1);
    }
    const named = [...counts].map(([authorId, count]) => ({
      authorId,
      name: campaign?.memberships?.find((m) => m.userId === authorId)?.user?.displayName ?? null,
      count,
    }));
    // By name, and anyone who has left after the members.
    return named.sort((a, b) => (a.name === null ? 1 : 0) - (b.name === null ? 1 : 0) || (a.name ?? '').localeCompare(b.name ?? ''));
  }, [isGM, mapDrawings.drawings, user?.id, campaign?.memberships]);
  // A label's box takes the keys as it opens, after the press that opened it.
  const labelBoxRef = useRef<HTMLInputElement>(null);
  const labelAt = drawTool.textBox?.at;
  useLayoutEffect(() => {
    if (labelAt) labelBoxRef.current?.focus({ preventScroll: true });
  }, [labelAt]);
  // And Paint's text box, likewise.
  const paintTextRef = useRef<HTMLInputElement>(null);
  const paintTextAt = paint.textBox?.at;
  useLayoutEffect(() => {
    if (paintTextAt) paintTextRef.current?.focus({ preventScroll: true });
  }, [paintTextAt]);




  // The View menu (Player Preview and the GM's own view's switches), for the
  // GM on every map; not while Paint is on.
  const previewOffered = userRole === 'GM' && !paint.on;
  // The drawing tools, while Draw is open: the stack's panel, or on the
  // compact layout the strip at the map's foot.
  const drawPanel: DrawControlsProps | null = drawKind === null || drawKind === 'laser' ? null : {
    kind: drawKind,
    onKindChange: setDrawKind,
    settings: drawLook,
    playerColour,
    onSettingsChange: (patch) => setDrawSettings((prev) => ({ ...prev, ...patch })),
    isGM,
    onlyErase: eraseOnly,
    polygonCorners: drawTool.polygonCorners,
    onPolygonDone: drawTool.finishPolygon,
    onPolygonCancel: drawTool.cancelPolygon,
    clearable: clearableDrawings,
    onClear: isGM ? mapDrawings.clearAll : mapDrawings.clearMine,
    members: membersWithDrawings,
    onClearMember: mapDrawings.clearMember,
    canUndo: mapDrawings.canUndo,
    canRedo: mapDrawings.canRedo,
    onUndo: mapDrawings.undo,
    onRedo: mapDrawings.redo,
    onClose: () => {
      setDrawKind(null);
      // The strip's Done goes with the strip: the keys go to Draw, which opened it.
      if (compact) drawButtonRef.current?.focus({ preventScroll: true });
    },
  };
  // A player with no token of theirs on the map measures from nothing.
  const rulerNeedsToken = showRuler && !isGM && !myToken;
  // Whether the viewer looks at the spirit realm: a player, or the player
  // the GM previews.
  const viewerInSpiritRealm = previewing
    ? previewedPlane === 'spirit'
    : userRole !== 'GM' && ((campaign?.spiritLayerEnabled ?? false) || playerSpiritVisible);
  // Lighting draws a player's view from the tokens they control on the plane
  // they look at and nothing else, so with none a lit map is black, Global
  // Illumination or not (drawDynamicLighting). In a preview, viewerOwn keeps
  // to the previewed player's plane and visible tokens, as the server sends them.
  const noTokenNote = (currentMap?.lightingEnabled ?? false)
    && (previewing ? previewViewer?.kind === 'player' : userRole === 'PLAYER')
    && !tokens.some(viewerOwn)
    ? NO_TOKEN_TO_SEE_THROUGH[viewerInSpiritRealm ? 'spirit' : 'material']
    : null;

  // While a token is held, how far it has come from its square to where it
  // would be put down, as the ruler measures (map/tokenHold.ts): in the map's
  // bottom-left corner, or above the details card where one shows.
  // Nothing for a token the screen does not draw.
  const heldDistance = draggedToken && currentMap && drawnIds.has(draggedToken.id)
    ? carriedDistance(
      tokens.find((t) => t.id === draggedToken.id) ?? draggedToken,
      carrierSquare && dragOffset ? { square: carrierSquare, offset: dragOffset, free: freeCarry } : null,
      currentMap,
    )
    : null;
  // On its own turn, past the feet it has left (counted as the server will, difficult terrain with it): the server would refuse the drop.
  const heldOver = !!heldDistance && movementCounted && !!heldTurn && heldTurn.budgetFt !== null && draggedToken!.id === actingTokenId && !draggedToken!.mountedOn
    && (heldPath && currentMap && carrierSquare && dragOffset
      ? pastBudget(planMovePath(heldPath.from, heldDrawnAt({ position: heldPath.from, size: draggedToken!.size }, { square: carrierSquare, offset: dragOffset, free: freeCarry }, currentMap), heldPath.rules, heldPath.movedFt, heldPath.budgetFt, heldPath.map))
      : heldTurn.movedFt + heldDistance.feet > heldTurn.budgetFt);
  const heldDistanceIn = (word: ReactNode) => heldDistance && (
    <span className={`text-xs font-semibold tabular-nums ${heldOver ? 'text-danger-ink' : 'text-stone-gray'}`}>{word}{gridDistanceLabel(heldDistance).replace(/ (?=ft|sq|hex)/g, '\u00a0')}</span>
  );
  const heldDistanceText = heldDistance && heldDistanceIn('Carried ');
  // In the compact layout's dock a card of its own; on the wide layout a
  // pill in the token card's line, once the token has moved.
  const heldDistanceCard = heldDistanceText && (compact
    ? <div className="glass-panel px-3 py-1.5">{heldDistanceText}</div>
    : heldDistance.squares > 0 && <span className="rounded-full bg-ink/10 px-2 whitespace-nowrap">{heldDistanceText}</span>);
  const detailsCardShown = hoverCardShown || selectionDetails !== null;
  const cornerPanelShown = heldDistance !== null && !detailsCardShown;
  // On the wide layout it stands under the tab rail, as wide as that at most, so it never runs under an open panel
  // (that needs `tabCorner.room`: the chip's own height and 8 above and below, else it keeps the map's uncovered corner).
  const tabCorner = useTableChrome((st) => st.tabCorner);
  const cornerChipRef = useRef<HTMLDivElement>(null);
  const [cornerChipFits, setCornerChipFits] = useState(true);
  useLayoutEffect(() => {
    const chip = cornerChipRef.current;
    if (chip && tabCorner) setCornerChipFits(tabCorner.room >= chip.offsetHeight + 16);
  }, [tabCorner, heldDistance, detailsCardShown, compact]);
  const chipInTabCorner = !compact && tabCorner !== null && cornerPanelShown;
  const cornerPanelText = heldDistanceIn(<span className="sr-only">Carried </span>);
  // ── The wide layout's rail (map/MapRail.tsx), and what it opens ──
  // One column of 44 px cells (40 on a phone layout with a mouse), or two where one does
  // not fit the map's height (map/railLayout.ts); its cells are in rem, so
  // a 4K screen's larger text scales them, and the sums with them.
  const rootScale = useMemo(
    () => (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16) / 16,
    // The root's size follows the window's width (index.css).
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [canvasSize.width],
  );
  // The floating tools card's cells are 44 px for a mouse too.
  const railCell = compact && !coarsePointer ? 40 : 44;
  const railCellPx = railCell * rootScale;
  const mapToolsShown = !!currentMap && !paint.on;
  // Drawing off leaves a player the eraser alone, no laser.
  const laserOffered = drawOffered && !eraseOnly;
  const railToolCount = mapToolsShown ? 4 + (drawOffered ? 1 : 0) + (laserOffered ? 1 : 0) : 0;
  const railGmCount = isGM && currentMap ? 2 : 0;
  // A phone's rail: Grid and Fit map (pinch zooms), then the tools; its group
  // lines sit inside the gaps, so it is as tall as one group of its cells.
  // The fold cell is a group of its own.
  const railViewCount = compact ? 2 : 4;
  const railGroups = compact ? [1 + railViewCount + railToolCount + railGmCount] : [1, railViewCount, railToolCount, railGmCount];
  // The map shown between what lies over it, and on a phone above the strip and
  // notes at the map's foot, which the rail fits into.
  // An upright phone's notices lie across its foot, the rail's too.
  const underNotices = tableLayout === 'phone' ? Math.max(0, notices - mapCover.bottom) : 0;
  // A tablet's sheet stands clear of the rail, which then reaches down to the tabs, while nothing but the dock's padding is at the map's foot.
  const railCover = toolbarFoot !== null && dockStays <= 16 * rootScale ? toolbarFoot : mapCover.bottom;
  const railBottom = railCover + underNotices + (compact ? dockStays : 0);
  const shownMapHeight = canvasSize.height - mapCover.top - railBottom;
  const railHow = railRoom({ top: mapCover.top, bottom: railCover }, compact, railFold.folded ? [2] : [1 + railToolCount, 1 + railViewCount + railGmCount], railCellPx, shownMapHeight, sheetUp || underNotices > 0);
  const railTwoCol = railTwoColumns(railGroups, railCellPx, shownMapHeight, compact ? 0 : undefined);
  const railPx = railWidth(railTwoCol && !railFold.folded ? 2 : 1, railCell) * rootScale;
  // The notices' column stands beside the rail (TableNoticeHost).
  const railTaken = railHow === 'none' ? 0 : railPx;
  /** What the rail and `columns` card columns beside it take of the map's right side. */
  const besideRailPx = (columns: number) =>
    railPx + BAND_GAP + columns * (CARD_COLUMN.rem * (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16) + BAND_GAP);
  fitAreaRef.current = travel.open && !compact && currentMap ? openBeside(openArea, railTaken + 2 * BAND_GAP, { width: RAIL_CARD_REM * rootScale * 16, height: TRAVEL_CARD_REM * rootScale * 16 }, BAND_GAP, currentMap) : openArea;
  useLayoutEffect(() => { useTableChrome.setState({ rail: railTaken }); }, [railTaken]);
  useLayoutEffect(() => () => { useTableChrome.setState({ rail: 0 }); }, []);
  // Two stat block cards side by side where the map is 800 px wide or more, else one (map/statCardSlots.ts).
  const statSlots = !compact && openArea.width >= 800 ? 2 : 1;
  useEffect(() => { useStatBlockCards.getState().setSlots(statSlots); }, [statSlots]);
  const zoomCenter = { x: openArea.x + openArea.width / 2, y: openArea.y + openArea.height / 2 };
  // GM tools' tabs, the card's body (the GM tools cell; on a phone a strip).
  const setLighting = (flag: 'lightingEnabled' | 'globalIllumination') => (on: boolean) => {
    if (campaign && currentMap) void saveSceneLighting(campaign.id, currentMap, flag, on, updateMap, refuseMapEdit);
  };
  const sceneLighting: SceneLightingProps = {
    lightingEnabled: currentMap?.lightingEnabled ?? false, globalIllumination: globalLightNow, lightsDecideBy,
    wallCount: wallSegments.length, lightCount: lightSources.length,
    onLightingEnabledChange: setLighting('lightingEnabled'), onGlobalIlluminationChange: setLighting('globalIllumination'),
  };
  const gmToolsBody = (tab: 'fog' | 'walls' | 'lights' | 'terrain' | 'spirit') => {
    if (!currentMap) return null;
    if (tab === 'spirit') return <SpiritLayerControls spiritTokensShown={gmShowSpiritTokens} onSpiritTokensShownChange={setGmShowSpiritTokens} />;
    if (tab === 'terrain') return (
      <GmTerrainControls painting={difficultTool.painting} onPaintingChange={difficultTool.setPainting} count={difficultTool.count} onClearAll={difficultTool.clearAll} />
    );
    if (tab === 'fog') return (
      <GmFogControls
        fogMode={fogMode}
        fogShape={fogShape}
        onFogShapeChange={setFogShape}
        brushSquares={fogBrushSquares}
        onBrushSquaresChange={setFogBrushSquares}
        fogEnabled={fogEnabled}
        onResetExploration={(currentMap.lightingEnabled ?? false) && explorationEnabled
          ? () => { socket?.getSocket()?.emit('exploration:reset', { mapId: currentMap.id }); }
          : undefined}
        onFogEnabledChange={async (enabled) => {
          if (!campaign || !currentMap) return;
          // Shown at once; the settings broadcast confirms it for every
          // client, this one included. Put back if the save fails.
          // On the map on screen, which may be one being prepared: the
          // table stays where it is.
          const { id: mapId, fogEnabled: before } = currentMap;
          updateMap(mapId, (latest) => ({ ...latest, fogEnabled: enabled }));
          if (!enabled) { setFogMode(null); cancelFogDrag(); }
          try {
            await mapService.updateMap(campaign.id, mapId, { fogEnabled: enabled });
          } catch (err) {
            // Say why: a map stored larger than the size limits is
            // refused fog, and the box would otherwise just untick.
            updateMap(mapId, (latest) => ({ ...latest, fogEnabled: before }));
            showToast(apiErrorMessage(err) || 'Could not change fog of war for this scene.', 'error');
          }
        }}
        onFogModeChange={(mode) => {
          setFogMode(mode);
          // Deactivate wall/light tools when switching to fog tool
          if (mode) {
            setDrawKind(null);
            setWallMode(null);
            setLightMode(null);
            setSelectedLightId(null);
            setSelectedWallIds(new Set());
          }
        }}
        canUndo={fogHistory.canUndo()}
        canRedo={fogHistory.canRedo()}
        onUndo={() => stepFog(true)}
        onRedo={() => stepFog(false)}
        onRevealAll={() => {
          if (fogState) recordFogStep(fogChanges(fogState.revealed, fogState.revealed.keys(), true), true);
          const socketInstance = socket?.getSocket();
          if (socketInstance && currentMap) {
            socketInstance.emit('fog:operation', { mapId: currentMap.id, operation: { op: 'reveal_all' } });
          }
          setFogState((prev) => prev ? { ...prev, revealed: new Array(prev.revealed.length).fill(true) } : prev);
        }}
        onHideAll={() => {
          if (fogState) recordFogStep(fogChanges(fogState.revealed, fogState.revealed.keys(), false), false);
          const socketInstance = socket?.getSocket();
          if (socketInstance && currentMap) {
            socketInstance.emit('fog:operation', { mapId: currentMap.id, operation: { op: 'hide_all' } });
          }
          setFogState((prev) => prev ? { ...prev, revealed: new Array(prev.revealed.length).fill(false) } : prev);
        }}
      />
    );
    if (tab === 'walls') return (
      <GmWallControls
        {...wallPanel}
        lighting={sceneLighting}
        onWallModeChange={(mode) => {
          wallPanel.onWallModeChange(mode);
          // Deactivate fog/light tools when switching to wall tool
          if (mode) { setFogMode(null); setLightMode(null); setSelectedLightId(null); setDrawKind(null); }
        }}
      />
    );
    return (
      <GmLightControls
        lightMode={lightMode}
        onLightModeChange={(mode) => {
          setLightMode(mode);
          if (mode !== 'light-select') setSelectedLightId(null);
          // Deactivate wall/fog tools when switching to light tool
          if (mode) { setWallMode(null); setFogMode(null); setDrawKind(null); }
        }}
        lightCount={lightSources.length}
        onClearAll={() => { setSelectedLightId(null); lightEdits.clearLights(); }}
        canUndo={lightEdits.canUndoLights}
        canRedo={lightEdits.canRedoLights}
        onUndo={lightEdits.undoLights}
        onRedo={lightEdits.redoLights}
        selectedLight={selectedLightId ? lightSources.find((l) => l.id === selectedLightId) ?? null : null}
        onSelectedLightChange={lightEdits.changeLight}
        onDeleteSelected={() => {
          if (selectedLightId) lightEdits.removeLight(selectedLightId);
          setSelectedLightId(null);
        }}
        lighting={sceneLighting}
        placementDefaults={lightPlacementDefaults}
        onDefaultsChange={setLightPlacementDefaults}
        feetPerSquare={currentMap?.feetPerSquare}
      />
    );
  };
  const closeRailPopover = () => setRailPopover(null);
  // A prompt that arrives takes the place beside the rail: the rail's window gives way.
  useEffect(() => useTableChrome.subscribe((now, was) => { if (now.waiting > was.waiting) setRailPopover(null); }), []);
  // ── The scene's grid look and snapping, for everyone (the map's fields):
  // shown at once, saved, put back with a reason if refused. The opacity
  // slider is saved once it rests, not at every step of a drag.
  type SceneGridPatch = Partial<Pick<CampaignMap, 'gridColor' | 'gridOpacity' | 'gridLineWidth' | 'gridLinesHidden' | 'snapTokens'>>;
  const saveSceneGrid = async (patch: SceneGridPatch, before: SceneGridPatch) => {
    if (!campaign || !currentMap) return;
    const mapId = currentMap.id;
    try {
      await mapService.updateMap(campaign.id, mapId, patch);
    } catch (err) {
      updateMap(mapId, (latest) => ({ ...latest, ...before }));
      showToast(apiErrorMessage(err) || 'Could not change the grid for this scene.', 'error');
    }
  };
  const setSceneGrid = (patch: SceneGridPatch) => {
    if (!currentMap) return;
    const before = Object.fromEntries(Object.keys(patch).map((k) => [k, currentMap[k as keyof SceneGridPatch]])) as SceneGridPatch;
    updateMap(currentMap.id, (latest) => ({ ...latest, ...patch }));
    void saveSceneGrid(patch, before);
  };
  const opacitySave = useRef<{ timer: ReturnType<typeof setTimeout>; before: number | undefined } | null>(null);
  useEffect(() => () => { if (opacitySave.current) clearTimeout(opacitySave.current.timer); }, []);
  const setSceneGridOpacity = (opacity: number) => {
    if (!currentMap) return;
    const before = opacitySave.current?.before ?? currentMap.gridOpacity;
    if (opacitySave.current) clearTimeout(opacitySave.current.timer);
    updateMap(currentMap.id, (latest) => ({ ...latest, gridOpacity: opacity }));
    opacitySave.current = { before, timer: setTimeout(() => { opacitySave.current = null; void saveSceneGrid({ gridOpacity: opacity }, { gridOpacity: before }); }, 300) };
  };
  const gridLook = currentMap ? gridLookOf(currentMap) : null;
  const gridPopover = (
    <div data-card-body="" className="@container flex flex-col p-4">
      <GroupHeading>Only on your screen</GroupHeading>
      <Binary label="Grid" hint="The square lines over the map." off="Hidden" on="Shown" value={showGrid} onChange={setShowGrid} />
      {placeFreelyOffered && (<>
        <Binary label="Place freely" hint="Tokens stop between squares." value={placeFreely} onChange={setPlaceFreely} />
      </>)}
      {isGM && currentMap && gridLook && (<>
        {/* One line where a phone's two-column rail leaves this popover narrower than the words. */}
        <GroupHeading>For everyone<span className="@max-[15.75rem]:hidden"> on this scene</span></GroupHeading>
        <ColourGrid label="Line color" swatches={GRID_SWATCHES} value={gridLook.color} onChange={(gridColor) => setSceneGrid({ gridColor })} hex={false} />
        <Slider label="Opacity" valueText={`${Math.round(gridLook.opacity * 100)} %`} min={10} max={100} step={5} value={Math.round(gridLook.opacity * 100)} onChange={(pct) => setSceneGridOpacity(pct / 100)} />
        <Seg label="Line width" options={GRID_WIDTHS.map((w) => ({ value: w.value, label: w.label }))} value={gridLook.lineWidth} onChange={(v) => v && setSceneGrid({ gridLineWidth: v as 1 | 2 | 3 })} />
        <Binary label="Grid lines" hint="Off if the map shows its own." off="Hidden" on="Shown" value={currentMap.gridLinesHidden !== true} onChange={(shown) => setSceneGrid({ gridLinesHidden: !shown })} />
        <Seg label="Snap tokens" options={GRID_OR_OFF} value={currentMap.snapTokens !== false} onChange={(v) => v !== null && setSceneGrid({ snapTokens: v })} />
        <Hint>Grid: everyone&apos;s tokens stop on squares. Off: they go anywhere.</Hint>
        <button
          type="button"
          onClick={() => { closeRailPopover(); setGridSettingsOpen(true); }}
          className="-mx-4 flex min-h-10 pointer-coarse:min-h-11 items-center justify-between px-4 text-left text-sm text-ink hover:bg-ink/5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand"
        >
          Grid settings
          <ChevronRight className="size-4 text-ink-muted" aria-hidden="true" />
        </button>
      </>)}
    </div>
  );
  // ── The cards beside the rail (on a phone, strips at the map's foot); one at a time.
  const railCard = currentMap ? shownRailCard({
    teleport: teleportToken !== null,
    travel: travel.open,
    draw: drawPanel !== null,
    measure: showRuler,
    aoe: showAoE && choosing !== 'area',
    effects: isGM && railPopover === 'effects',
    gm: isGM && stackShown && !(compact && paint.on),
  }) : null;
  // The Spirit tab: where the campaign asks for it, or so nothing is lost while the layer is shown or holds a token.
  const spiritOffered = spiritToolsOffered(campaign, tokens, currentMap);
  const gmTabShown = gmTool && gmTool.kind !== 'shelter' ? ({ fog: 'fog', wall: 'walls', light: 'lights' } as const)[gmTool.kind]
    : (gmTab === 'terrain' && !difficultTool.offered) || (gmTab === 'spirit' && !spiritOffered) ? 'fog' : gmTab;
  // What is up with a history of its own: the key and the arrow in the top bar take its steps before the table's.
  // Of the DM tools their open tab's, an armed tool's or not.
  const historyOf = (what: string, can: { undo?: boolean; redo?: boolean }, undo?: () => void, redo?: () => void, held?: boolean): ToolHistory =>
    ({ what, held, ...(can.undo && { undo }), ...(can.redo && { redo }) });
  const toolHistory = !currentMap ? null
    : paint.on ? historyOf('the last stroke', { undo: paint.canUndo, redo: paint.canRedo }, paint.undo, paint.redo)
      : travel.open ? historyOf('the last stretch of the way', { undo: travel.canUndo }, travel.undo)
        : drawKind !== null ? historyOf('your last drawing', { undo: mapDrawings.canUndo, redo: mapDrawings.canRedo }, mapDrawings.undo, mapDrawings.redo)
          : !isGM || !stackShown ? null
            : gmTool?.kind === 'shelter' ? historyOf('the areas From walls just added', { undo: sheltersFromWalls.undo !== null }, () => sheltersFromWalls.undo?.())
              : gmTabShown === 'fog' ? historyOf('your last fog change', { undo: fogHistory.canUndo(), redo: fogHistory.canRedo() }, () => stepFog(true), () => stepFog(false))
                : gmTabShown === 'lights' ? historyOf('the last light change', { undo: lightEdits.canUndoLights, redo: lightEdits.canRedoLights }, lightEdits.undoLights, lightEdits.redoLights)
                  : gmTabShown === 'walls' ? historyOf('the last wall change', { undo: wallPanel.canUndo, redo: wallPanel.canRedo }, wallPanel.onUndo, wallPanel.onRedo, true)
                    : null;
  useEffect(() => { useUndo.setState({ tool: toolHistory }); });
  useEffect(() => () => useUndo.setState({ tool: null }), []);
  const measureBody = (
    <>
      <ColourGrid
        label="Color"
        swatches={RULER_COLOURS.map((c) => ({ name: c.name, value: c.swatch }))}
        value={RULER_COLOURS.find((c) => c.value === rulerColor)?.swatch ?? ''}
        valueName={RULER_COLOURS.find((c) => c.value === rulerColor)?.name}
        onChange={(swatch) => { const c = RULER_COLOURS.find((x) => x.swatch === swatch); if (c) setRulerColor(c.value); }}
        hex={false}
        custom={false}
      />
      {/* Without a token a player's note stands at the map's foot instead. */}
      {!rulerNeedsToken && (
        <Hint>
          {isGM
            ? (coarsePointer ? 'Tap the start, then the end. A third tap starts again.' : 'Click the start, then move the pointer to measure.')
            : (coarsePointer ? 'Tap or slide to a square to measure from your token.' : 'Move the pointer to measure from your token.')}
        </Hint>
      )}
    </>
  );
  const railCardOf = (key: RailCardKey, strip: boolean): ReactNode => {
    if (!currentMap) return null;
    switch (key) {
      case 'teleport':
        return teleportToken && (
          <RailCard title="Teleport" icon={<SymbolGlyph src={teleportSymbol} />} closeLabel="Close Teleport" onClose={teleport.close} strip={strip}>
            <TeleportCard campaignId={campaign?.id} isGM={isGM} token={teleportToken} tokens={tokens} inFight={teleportInFight} teleport={teleport} />
          </RailCard>
        );
      case 'travel':
        return <TravelCard travel={travel} tokens={tokens} strip={strip} onShowPlace={(place) => void showPlace(place)} onOpenScene={(map) => { upsertCampaignMap(map); void openToPrepare(map.id).catch(() => showToast('Could not open the scene.', 'error')); }} />;
      case 'draw':
        return drawPanel && (
          <RailCard title="Draw" icon={Pencil} label="Drawing tools" closeLabel="Put the drawing tools away" onClose={drawPanel.onClose} strip={strip}>
            <DrawControls {...drawPanel} />
          </RailCard>
        );
      case 'measure':
        return <RailCard title="Measure" icon={Ruler} onClose={putRulerAway} strip={strip}>{measureBody}</RailCard>;
      case 'aoe':
        return (
          <RailCard title="Spell area" icon={Target} onClose={handleToggleAoE} strip={strip}>
            <SpellAreaCard
              campaignId={campaign?.id} isGM={isGM} mayDraw={mayDraw} coarsePointer={coarsePointer} userId={user?.id} tokens={tokens}
              config={aoeConfig} setConfig={setAoEConfig} anchored={!!aoeAnchor} clearAnchor={() => setAoEAnchor(null)}
              snap={aoeSnap} setSnap={setAoESnap} persist={aoePersist} setPersist={setAoEPersist}
              choices={areaChoices} areas={mapAreas} onSpell={applySpellAoE} onCleared={() => setSelectedAreaId(null)} feetPerSquare={currentMap.feetPerSquare ?? 5}
              doors={isGM ? trapDoors(wallSegments, currentMap) : undefined}
            />
          </RailCard>
        );
      case 'effects':
        return (
          <RailCard title="Active effects" icon={Sparkles} onClose={closeRailPopover} strip={strip}>
            {/* A tap selects the token, and opens its details card even where it was closed; on a phone the strip goes, so the card shows. */}
            <ActiveEffectsCard tokens={drawnTokens} onPick={(token) => { setSelectionDetailsClosedFor(null); useGameStore.getState().selectToken(token.id); keepInView(token); if (compact) closeRailPopover(); }} />
          </RailCard>
        );
      case 'gm':
        if (gmTool?.kind === 'shelter') return (
          <RailCard title="Sheltered areas" line="No weather falls inside them." icon={House} onClose={() => { hideTools(); gmToolsButtonRef.current?.focus({ preventScroll: true }); }} strip={strip}>
            <ShelterControls count={shelterTool.areas.length} onClearAll={shelterTool.clearAll} fromWalls={sheltersFromWalls} allInSight={!currentMap?.fogEnabled && !currentMap?.lightingEnabled} />
          </RailCard>
        );
        return (
          <RailCard
            title="DM tools"
            icon={Layers}
            onClose={() => { hideTools(); gmToolsButtonRef.current?.focus({ preventScroll: true }); }}
            strip={strip}
            tabs={(
              <CardTabs
                label="DM tools"
                value={gmTabShown}
                onChange={(tab) => { if (tab !== gmTabShown) { putGmToolAway(); setGmTab(tab); } }}
                tabs={[
                  { value: 'fog', label: 'Fog', icon: CloudFog, tour: gmTool ? 'fog in-hand' : 'fog' },
                  // Nobody stands behind a wall or beside a torch in a hex that is miles wide; what the map already holds stays in reach.
                  ...(!onTravelMap || wallPanel.wallCount > 0 ? [{ value: 'walls' as const, label: 'Walls', icon: BrickWall, count: wallPanel.wallCount, tour: 'walls' }] : []),
                  ...(!onTravelMap || lightSources.length > 0 ? [{ value: 'lights' as const, label: 'Lights', icon: Lightbulb, count: lightSources.length, tour: gmTool ? 'lights in-hand' : 'lights' }] : []),
                  ...(difficultTool.offered ? [{ value: 'terrain' as const, label: 'Terrain', icon: Mountain, count: difficultTool.count }] : []),
                  ...(spiritOffered ? [{ value: 'spirit' as const, label: 'Spirit', icon: Ghost }] : []),
                ]}
              />
            )}
          >
            {gmToolsBody(gmTabShown)}
          </RailCard>
        );
    }
  };
  // The card or popover on its way out stands until it is gone; the Grid popover is one of them.
  const slide = useRailSlide<RailCardKey | 'grid'>(railCard ?? (railPopover === 'grid' ? 'grid' : null));
  const togglePing = () => { if (!pingArmed) putRailCardsAway('ping'); setPingArmed((armed) => !armed); };
  const toggleRailPopover = (key: 'grid' | 'effects') => {
    if (railPopover === key) { closeRailPopover(); return; }
    putRailCardsAway(key);
    setRailPopover(key);
  };
  // What each tool's letter does (map/keyboard.ts): its cell's press, or nothing where there is no cell.
  const railKeys: Record<RailTool, (() => void) | null> = {
    select: mapToolsShown ? toggleSelect : null,
    measure: mapToolsShown ? mapControlActions.toggleRuler : null,
    area: mapToolsShown ? mapControlActions.toggleAoE : null,
    ping: mapToolsShown ? togglePing : null,
    draw: mapToolsShown && drawOffered ? toggleDraw : null,
    laser: mapToolsShown && laserOffered ? toggleLaser : null,
    grid: currentMap ? () => toggleRailPopover('grid') : null,
    effects: railGmCount > 0 ? () => toggleRailPopover('effects') : null,
    tools: railGmCount > 0 ? mapControlActions.toggleTools : null,
  };
  // The letter a cell's name says: none while Mapmaker has the letters.
  const keyOf = (tool: RailTool) => (paint.on ? undefined : RAIL_TOOL_KEYS[tool]);
  const stripLeaving = compact && slide.leaving !== 'grid' ? slide.leaving : null;
  const stripCard = railCard ?? stripLeaving;
  /** What the sheltered areas' card keeps off: the areas, and where there is room the tokens with their plates and the doors. */
  const shelterCardRoom = () => {
    const onScreen = (b: Box) => areaOnScreen(b, mapControls.zoom, mapControls.panOffset);
    const frame = currentMap && gridFrame(currentMap);
    return {
      clearOf: [...shelterTool.areas, ...(shelterTool.drawn ? [shelterTool.drawn] : [])].map(onScreen),
      keepFree: [
        ...(frame ? drawnTokens.map((t) => {
          const c = tokenCentre(t, frame), w = t.size.width * frame.gridSize, h = t.size.height * frame.gridSize;
          const on = onScreen({ x: c.x - w / 2, y: c.y - h / 2, width: w, height: h });
          return { x: on.x - NAME_PLATE_HEIGHT, y: on.y - NAME_PLATE_HEIGHT, width: on.width + 2 * NAME_PLATE_HEIGHT, height: on.height + 2 * NAME_PLATE_HEIGHT };
        }) : []),
        ...wallSegments.filter((w) => w.type.startsWith('door-')).map((w) => onScreen({ x: Math.min(w.x1, w.x2), y: Math.min(w.y1, w.y2), width: Math.abs(w.x2 - w.x1), height: Math.abs(w.y2 - w.y1) })),
      ],
    };
  };
  // Beside the rail on the wide layout and a tablet, inside the cell's box.
  const besideCell = (key: RailCardKey) => !compact && (railCard === key || slide.leaving === key) && (
    <BesideRail align="bottom" {...(key === 'gm' && gmTool?.kind === 'shelter' && shelterCardRoom())}>
      <RailSlide key={key} from="rail" fresh={slide.fresh} leaving={slide.leaving === key}>{railCardOf(key, false)}</RailSlide>
    </BesideRail>
  );
  const railView = [
    // Pressed only while its popover is open (whether the grid shows is in the popover), which opens upwards: the cell stands low on the rail.
    <RailCell key="grid" label="Grid" shortcut={keyOf('grid')} icon={Grid3x3} tour="grid" onNameHeld={railHint.dismiss}
      expanded={railPopover === 'grid'} onClick={() => toggleRailPopover('grid')}>
      {(railPopover === 'grid' || slide.leaving === 'grid') && (
        <BesideRail align="bottom">
          <RailSlide from="rail" fresh={slide.fresh} leaving={slide.leaving === 'grid'}>
            <RailPopover label="Grid" onClose={closeRailPopover} className="static w-[20rem] max-w-full max-h-full overflow-y-auto overscroll-contain py-0 [&_.group-line]:min-w-3!">
              {gridPopover}
            </RailPopover>
          </RailSlide>
        </BesideRail>
      )}
    </RailCell>,
    ...(compact ? [
      <RailCell key="fit" label="Fit map" icon={Maximize2} tour="fit-map" onNameHeld={railHint.dismiss} onClick={mapControlActions.fit} />,
    ] : [
      <RailCell key="zoom-out" label="Zoom out" icon={ZoomOut} onNameHeld={railHint.dismiss}
        onClick={() => mapControls.zoomOut(zoomCenter)} disabled={mapControls.zoom <= mapControls.minZoom} />,
      <RailCell key="zoom-in" label="Zoom in" icon={ZoomIn} onNameHeld={railHint.dismiss}
        onClick={() => mapControls.zoomIn(zoomCenter)} disabled={mapControls.zoom >= mapControls.maxZoom} />,
      <RailCell key="fit" label="Fit map" icon={Maximize2} tour="fit-map" onNameHeld={railHint.dismiss} onClick={mapControlActions.fit} />,
    ]),
  ];
  const railTools = [
    ...(mapToolsShown ? [
      <RailCell key="ruler" label="Measure" shortcut={keyOf('measure')} icon={Ruler} tour="measure" pressed={showRuler} onNameHeld={railHint.dismiss} onClick={mapControlActions.toggleRuler}>
        {/* The Teleport card (p08) stands beside Measure: it has no cell of its own. One child, so the cell's name still shows when neither is up. */}
        {besideCell('measure') || besideCell('teleport')}
      </RailCell>,
      // Feet mean nothing where a hex is miles wide.
      onTravelMap ? travel.party && (
        <RailCell key="travel" label="Travel" icon={Footprints} pressed={travel.open} onNameHeld={railHint.dismiss} onClick={() => { if (travel.open) travel.close(); else { putRailCardsAway('travel'); travel.show(); } }}>
          {besideCell('travel')}
        </RailCell>
      ) : <RailCell key="aoe" label="Spell area" shortcut={keyOf('area')} icon={Target} tour="aoe" pressed={showAoE} onNameHeld={railHint.dismiss} onClick={mapControlActions.toggleAoE}>
        {besideCell('aoe')}
      </RailCell>,
      <RailCell key="ping" label="Ping" shortcut={keyOf('ping')} icon={MapPin} pressed={pingArmed} onNameHeld={railHint.dismiss} onClick={togglePing} />,
      drawOffered && (
        <RailCell key="draw" label="Draw" shortcut={keyOf('draw')} icon={Pencil} pressed={drawKind !== null && drawKind !== 'laser'} buttonRef={drawButtonRef} onNameHeld={railHint.dismiss} onClick={toggleDraw}>
          {besideCell('draw')}
        </RailCell>
      ),
      laserOffered && (
        <RailCell key="laser" label={TOOLS.laser.label} shortcut={keyOf('laser')} icon={TOOLS.laser.icon} pressed={drawKind === 'laser'} onNameHeld={railHint.dismiss} onClick={toggleLaser} />
      ),
      <RailCell key="select" label="Select tokens" shortcut={keyOf('select')} icon={SquareDashedMousePointer} pressed={selecting} onNameHeld={railHint.dismiss} onClick={toggleSelect} />,
    ] : []),
  ];
  const railGm = [
    railGmCount > 0 && (
      <RailCell key="effects" label="Active effects" shortcut={keyOf('effects')} icon={Sparkles} expanded={railCard === 'effects'} onNameHeld={railHint.dismiss}
        onClick={() => toggleRailPopover('effects')}>
        {besideCell('effects')}
      </RailCell>
    ),
    railGmCount > 0 && (
      <RailCell key="gm-tools" label="DM tools" shortcut={keyOf('tools')} icon={Layers} tour="gm-tools" expanded={railCard === 'gm'} buttonRef={gmToolsButtonRef}
        onNameHeld={railHint.dismiss} onClick={() => (stackShown ? hideTools() : showTools())}>
        {besideCell('gm')}
      </RailCell>
    ),
  ];
  // The View menu under the eye in the top bar, for the GM: whose eyes to
  // look through, and how the GM's own view shows the map.
  const startPreview = (selection: PreviewSelection | null) => {
    setPreviewSelection(selection);
    setGmPreviewPlayerView(true);
  };
  const previewValue = gmPreviewPlayerView && previewSelection ? encodePreviewSelection(previewSelection) : null;
  const lookingThrough = gmPreviewPlayerView && !isPreparing;
  const lightingOn = currentMap?.lightingEnabled ?? false;
  // The switches as they draw: looking through someone shows what that
  // player is sent, so they read as that and cannot be changed meanwhile.
  const shownFogTint = lookingThrough ? true : gmFogTintOn;
  const shownLighting = lookingThrough ? lightingOn : gmLightPreviewOn;
  const shownHidden = lookingThrough ? false : gmHiddenShown;
  const shownMarkers = lookingThrough ? false : gmMarkers;
  // A switch away from how it starts marks the eye, so a view with hidden
  // tokens off after a reload is not taken for tokens lost.
  const viewChanged = (fogEnabled && !gmFogTintOn) || (lightingOn && gmLightPreviewOn) || !gmHiddenShown || gmMarkers;
  const partyValue = encodePreviewSelection({ kind: 'party' });
  const followValue = encodePreviewSelection({ kind: 'selected' });
  const lookChoice = (value: string, label: string, help?: string) => (
    <MenuChoice key={value} label={label} help={help} checked={previewValue === value} disabled={isPreparing}
      onSelect={() => startPreview(decodePreviewSelection(value))} />
  );
  const viewMenu = (
    <TopBarMenu
      label="View"
      // A ghost icon button as the bar's others (DesktopTable); a phone's eye stands in a viewfinder.
      icon={compact ? ScanEye : Eye}
      framed
      align="right"
      pointer
      tour="as-player"
      onOpenChange={(shown) => { if (!shown) setLookGroup(null); }}
      // On a phone held upright it rises as a sheet above the tab bar, as ⋯ does.
      sheet={tableLayout === 'phone'}
      listClassName={tableLayout === 'phone' ? ABOVE_PHONE_TABS_CLASS : 'w-80'}
      pressed={lookingThrough}
      dot={viewChanged}
      title={lookingThrough ? 'View: looking through a player' : viewChanged ? 'View: your view is changed' : 'View: look through someone, or change your own view'}
    >
      {lookGroup ? (
        // Its first row takes the focus, which the row that opened the group held.
        <div ref={(el) => { if (el && !el.contains(document.activeElement)) el.querySelector('button')?.focus(); }}>
          <MenuRow icon={ChevronLeft} label={LOOK_GROUPS[lookGroup].label} keepOpen onSelect={() => setLookGroup(null)} />
          <MenuSeparator />
          {previewChoices.filter((o) => o.group === lookGroup && o.value !== partyValue).map((o) => lookChoice(o.value, o.label))}
        </div>
      ) : (<>
        <MenuHeading>Look through</MenuHeading>
        {isPreparing && <p className="px-4 pb-1 text-xs text-ink-muted">Off while you prepare a scene the table is not on.</p>}
        <MenuChoice label="Nobody (DM view)" help="Your own view, as your switches set it." checked={!lookingThrough} onSelect={() => setGmPreviewPlayerView(false)} />
        {previewChoices.some((o) => o.value === partyValue) && lookChoice(partyValue, 'All player tokens', 'What the party sees together.')}
        {(['players', 'tokens'] as const).map((group) => {
          const entries = previewChoices.filter((o) => o.group === group && o.value !== partyValue);
          if (entries.length === 0) return null;
          // The one looked through is named on its group's row.
          const chosen = lookingThrough ? entries.find((o) => o.value === previewValue) : undefined;
          return <MenuChoice key={group} more label={LOOK_GROUPS[group].label} help={chosen?.label ?? LOOK_GROUPS[group].help} checked={!!chosen} disabled={isPreparing} onSelect={() => setLookGroup(group)} />;
        })}
        <MenuChoice label="Follow my selection" title="Look through whichever token you select." checked={previewValue === followValue} disabled={isPreparing} onSelect={() => startPreview(decodePreviewSelection(followValue))} />
        <MenuSeparator inset />
        {/* Switches: pressing one keeps the list open, and sends nothing to anyone. */}
        <MenuHeading>Display</MenuHeading>
        {lookingThrough && <p className="px-4 pb-1 text-xs text-ink-muted">Looking through someone shows what that player sees. Choose Nobody to change these.</p>}
        {fogEnabled && <MenuChoice toggle label="Fog tint" title="Fog as players see it, as a tint." checked={shownFogTint} onSelect={() => setGmFogTint(!shownFogTint)} disabled={lookingThrough} />}
        {lightingOn && <MenuChoice toggle label="Lighting preview" title="The map as its lights fall (V)" checked={shownLighting} onSelect={() => setGmLightingPreview(!shownLighting)} disabled={lookingThrough} />}
        <MenuChoice toggle label="Hidden tokens" title="Tokens hidden from players" checked={shownHidden} onSelect={() => setGmHiddenTokensShown(!shownHidden)} disabled={lookingThrough} />
        <MenuChoice toggle label="Markers" title="Walls and lights (W)" checked={shownMarkers} onSelect={() => setGmMarkersShown(!shownMarkers)} disabled={lookingThrough} />
      </>)}
    </TopBarMenu>
  );

  /**
   * The token's details: in the map's bottom left corner, or `docked` in
   * the compact layout's dock, across the map's foot.
   */
  const tokenDetails = (docked: boolean) => (
    <>
      {/* The hovered token's details (TokenDetailsCard), with only what this
          viewer may see. A player token follows its character sheet, which
          every campaign member can already read; an NPC's own hit points are
          the DM's to reveal, so they appear only once the HP bar is turned
          on, the rule the bar on the token itself draws by. */}
      {hoverToken && hoverCoords && hoverCardShown && (
        <TokenDetailsCard
          token={hoverToken}
          hp={visibleTokenHp(hoverToken, shownHp, isGM && !previewing)}
          imageSrc={cachedTokenImage(hoverToken, tokenImages)?.src}
          mayMove={canMoveToken(hoverToken)}
          terrain={terrainUnder(hoverToken)}
          gmView={isGM && !previewing}
          docked={docked}
          above={heldDistanceCard}
        />
      )}

      {/* The selected token's details, in the same place, after a tap: a
          finger has no hover. Closed, they stay closed until the selection
          changes; the selection itself stays, for the keys. */}
      {selectionDetails && (
        <TokenDetailsCard
          token={selectionDetails}
          hp={visibleTokenHp(selectionDetails, shownHp, isGM && !previewing)}
          imageSrc={cachedTokenImage(selectionDetails, tokenImages)?.src}
          mayMove={canMoveToken(selectionDetails)}
          terrain={terrainUnder(selectionDetails)}
          onClose={() => setSelectionDetailsClosedFor(selectionDetails.id)}
          onEndEffect={(id) => socket.emitEffectEnd(id)}
          onAcceptEffect={(id) => socket.emitEffectAccept(id)}
          onHideEffect={isGM && !previewing ? (id, hidden) => socket.emitEffectHide(id, hidden) : undefined}
          gmView={isGM && !previewing}
          onRoll={previewing ? undefined : (expression, purpose) => rollAtTable(selectionDetails.id)(expression, purpose, tokenPublicName(selectionDetails))}
          above={heldDistanceCard}
          docked={docked}
        />
      )}
    </>
  );

  // ============================================
  // Render
  // ============================================

  const flameLayer = <div ref={flamesRef} className={lightPreview ? 'map-flames map-flames-ground' : 'map-flames'} aria-hidden="true" />;

  return (
    <div
      ref={containerRef}
      // The square under the pointer is shown nowhere; the tests read it here to see where the map stands.
      data-pointed={hoverCoords ? `(${hoverCoords.x}, ${hoverCoords.y})` : undefined}
      // The map's box, which a card beside the rail stays inside (cardParts.tsx).
      data-rail-area=""
      className="relative w-full h-full bg-parchment"
      style={{ opacity: isFading ? 0 : 1, transition: 'opacity 0.3s ease' }}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
    >
      {/* Three stacked canvases. The vibe CSS filter is applied to
          the wrapper so it tints the composite of all three, matching the old
          single-canvas behaviour. The layout effect above sizes them at the
          screen's ratio. Only the top canvas takes input. A press on the
          map selects no text and a long-press opens no callout; the panels
          over it keep theirs. */}
      <div
        ref={layersRef}
        // The map's focus stop: it takes the token keys, and holds only the
        // canvases, so the panels over the map keep their own roles.
        tabIndex={0}
        role="application"
        aria-label="Map"
        data-tour="map"
        // The zoom in percent, for tests: nothing on screen says it.
        data-zoom={Math.round(mapControls.zoom * 100)}
        aria-describedby={mapHintId}
        className="absolute inset-0 overflow-clip select-none [-webkit-touch-callout:none] outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand"
        style={{
          // Re-checked here as well as on the server: a filter is CSS.
          filter: tint && isSafeVibeFilter(tint.filter) ? tint.filter : undefined,
          transition: 'filter 3s ease',
        }}
      >
        <canvas
          ref={terrainCanvasRef}
          className="absolute inset-0 pointer-events-none will-change-transform"
        />
        {/* The flickering fire light lies where its still glow is drawn: in the GM's lighting preview on the
            ground, under the tokens, else over them, under the fog and darkness of the top canvas. */}
        {lightPreview && flameLayer}
        {/* The weather lies on the ground, under the tokens with their names and rings, and under the fog. */}
        {currentMap && sceneWeather?.mapId === currentMap.id && hasWeather(sceneWeather.weather) && (
          <WeatherLayer
            weather={sceneWeather.weather}
            zoom={mapControls.zoom}
            pan={mapControls.panOffset}
            map={{ width: currentMap.width * currentMap.gridSize, height: currentMap.height * currentMap.gridSize }}
            sheltered={sceneWeather.sheltered}
          />
        )}
        <canvas
          ref={tokenCanvasRef}
          className="absolute inset-0 pointer-events-none will-change-transform"
        />
        {campaign?.id && needsSpells && <AreaSpellList campaignId={campaign.id} onList={setSpellList} />}
        {!lightPreview && flameLayer}
        <canvas
          ref={canvasRef}
          className={`absolute inset-0 touch-none will-change-transform ${
            pingArmed ? 'cursor-crosshair' :
            draggedToken ? 'cursor-grabbing' :
            paint.on ? 'cursor-crosshair' :
            drawKind === 'eraser' ? 'cursor-cell' :
            drawKind === 'text' ? 'cursor-text' :
            gmTool?.kind === 'shelter' ? 'cursor-crosshair' :
            drawKind ? 'cursor-crosshair' :
            wallMode === 'wall-draw' ? 'cursor-crosshair' :
            wallMode === 'wall-polygon' ? 'cursor-crosshair' :
            wallMode === 'wall-split' ? (splitHoverPoint ? 'cursor-pointer' : 'cursor-crosshair') :
            wallMode === 'wall-erase' ? 'cursor-cell' :
            wallMode === 'wall-brush' ? 'cursor-crosshair' :
            wallMode === 'wall-select' ? (wallDragEndpointRef.current ? 'cursor-grabbing' : nearEndpoint ? 'cursor-grab' : hoveredWallId ? 'cursor-pointer' : 'cursor-default') :
            lightMode === 'light-place' ? 'cursor-crosshair' :
            lightMode === 'light-select' ? (draggingLightRef.current ? 'cursor-grabbing' : 'cursor-pointer') :
            choosing === 'area' ? 'cursor-crosshair' :
            (hoverToken || hoveredDoorId) ? 'cursor-pointer' :
            'cursor-move'
          }`}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerCancel}
          onPointerLeave={handlePointerLeave}
          onContextMenu={handleContextMenu}
          // While a label's box is open the press on the map that follows
          // a pointer's down must not take the keys back from it.
          onMouseDown={(e) => { if (drawTool.textOpen() || paint.textOpen()) e.preventDefault(); }}
        />
        {gmTool?.kind === 'shelter' && <ShelterOutlines areas={shelterTool.areas} drawn={shelterTool.drawn} zoom={mapControls.zoom} pan={mapControls.panOffset} />}
      </div>

      <p id={mapHintId} className="sr-only">{MAP_KEYS_HINT}</p>
      <p role="status" aria-live="polite" className="sr-only">{targets.said || selectionAnnouncement}</p>

      {/* Vibe hue tint overlay — color tint layered on top of canvas */}
      {tint && (
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            backgroundColor: isHexColor(tint.hue) ? tint.hue : undefined,
            opacity: 0.12,
            mixBlendMode: 'multiply',
            transition: 'background-color 3s ease, opacity 3s ease',
          }}
        />
      )}

      {/* Spirit Layer CSS overlay — atmospheric effect of the Ethereal Plane */}
      {currentMap?.spiritLayerUrl && spiritLayerImage && (
        (() => {
          // A preview shows the overlay as the previewed viewer sees it.
          const isGM = userRole === 'GM' && !previewing;
          const spiritActive = campaign?.spiritLayerEnabled ?? false;
          // Non-GM players are in spirit realm if globally enabled OR their personal token is there
          const playerSpiritPersonal = previewing ? previewedPlane === 'spirit' : playerSpiritVisible;
          const playerEffectivelyInSpirit = spiritActive || playerSpiritPersonal;
          // Show overlay only when spirit realm is actually visible to this viewer
          if (!isGM && !playerEffectivelyInSpirit) return null;
          // GM in single-plane material view: no overlay (they're not perceiving the spirit realm)
          if (isGM && !gmViewBothPlanes && !spiritActive) return null;

          // The style is validated on both write paths and re-checked here:
          // anything outside the allowlist reads as plain wispy.
          const { effect, customColor } = parseSpiritStyle(campaign?.spiritLayerStyle);
          // The named class carries the animations and ::before/::after particles;
          // a custom colour only overrides its base tint.
          const overlayClass = `spirit-overlay-${effect}`;
          const inlineStyle: React.CSSProperties = customColor
            ? { background: `${customColor}44` } // custom hue at ~27% alpha as base tint
            : {};

          // When GM views spirit realm that's hidden from most players, reduce overlay intensity
          // Full opacity when fully active (global toggle or personal crossover)
          const overlayOpacity = (!isGM && !spiritActive && playerSpiritPersonal)
            ? 1.0   // player's own token is in spirit realm — full immersion
            : (!spiritActive ? 0.4 : 1.0); // DM hint view vs full view

          return (
            <>
              <div
                className={`spirit-layer-overlay ${overlayClass}`}
                style={{
                  opacity: spiritLayerOpacity * overlayOpacity,
                  transition: 'opacity 0.5s ease',
                  ...inlineStyle,
                }}
              />
              {/* GM-only indicator: red dashed border shows spirit realm is hidden from players */}
              {/* Only shown in dual-plane mode where the ghost overlay is visible */}
              {isGM && !spiritActive && gmViewBothPlanes && (
                <div className="spirit-layer-hidden-indicator" title="Spirit layer hidden from players" />
              )}
            </>
          );
        })()
      )}

      {/* The band across the top of the map: the toolbar, and the spirit
          realm label on the right. Where they do not fit one row, the
          toolbar wraps between its groups and the label goes under it; the
          panels under the band are placed from its measured bottom edge
          (map/toolbarLayout.ts). It passes clicks through between the two.
          On the compact layout the toolbar is one row across the map, and
          Map controls opens what that row leaves out. */}
      <div
        ref={topBandRef}
        className="absolute top-2 left-2 right-0 flex flex-wrap items-start gap-2 pointer-events-none"
        style={{ marginTop: mapCover.top || undefined, marginLeft: mapCover.left || undefined, marginRight: mapCover.right || undefined }}
      >

        {/* Spirit Realm indicator — shown to players when in spirit realm (global or personal) */}
        {viewerInSpiritRealm && (
          // An opaque backing under the tint, as the zoom panel has, so the
          // words read over any map.
          // On the wide layout at the map's top left, clear of the rail.
          <div className="z-10 rounded-ui bg-parchment animate-pulse-soft pointer-events-auto">
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-ui bg-spirit-purple/20 border border-spirit-purple/40">
              <Ghost className="w-3.5 h-3.5 text-spirit-ink" />
              <span className="text-xs font-semibold text-spirit-ink">Spirit layer</span>
            </div>
          </div>
        )}
      </div>

      {/* The rail on the map's right edge, and the map's own rows in the top
          bar: As player ▾ and ⋯'s Mapmaker. */}
      {/* Not while the panel leaves no map to work on; a phone's, whose sheet at rest leaves a strip, not
          while even its two columns (the tools | the view and the DM's layers) find no room. */}
      {railHow !== 'none' && <MapRail scrolls={railHow === 'scroll'}
          folded={railFold.folded}
          onFold={railFold.toggle}
          onNameHeld={railHint.dismiss}
          view={railView}
          tools={railTools}
          gm={railGm}
          twoColumns={railTwoCol}
          slim={compact}
          openHeight={(railTwoCol ? Math.max(railColumnHeight([1 + railToolCount], railCellPx, 0), railColumnHeight([1 + railViewCount + railGmCount], railCellPx, 0)) : railColumnHeight(railGroups, railCellPx, 0)) + 2}
          // A phone's is centred on the shown map, above an open dock; elsewhere it stands at the top right.
          centred={compact}
          top={mapCover.top}
          right={mapCover.right}
          bottom={railBottom}
          // Out of the way of a card or popover beside the rail.
          hint={railHint.shown && !railFold.folded && !railCard && !railPopover && !paint.on && !statCardsOpen && !(tableLayout === 'phone' && selectionDetails)
            ? <RailHint onDismiss={railHint.close} /> : undefined}
        />}
      {asPlayerSlot && previewOffered && createPortal(viewMenu, asPlayerSlot)}
      {mapmakerSlot && paintOffered && createPortal(
        <MenuRow icon={Paintbrush} label="Mapmaker" pressed={paint.on} title="Mapmaker: draw on the map's picture, on your screen until it is saved." onSelect={togglePaint} />,
        mapmakerSlot,
      )}


      {/* The selected token's bar, over or under it, while nothing else has the map;
          for several, over the box round them all, with what makes sense for many. */}
      {(() => {
        // A tool card beside the rail (Grid, Spirit, Effects) is what is being worked in: the bar would lie over it.
        if (!currentMap || !selectedToken || draggedToken || pressOwner || contextMenu || previewing || showRuler || showAoE || pingArmed || railCard) return null;
        const shown = selectedShownAll();
        const many = shown.length > 1;
        const actions = many ? groupBarActions(shown) : tokenBarActions(selectedToken);
        if (actions.length === 0) return null;
        const frame = gridFrame(currentMap);
        const cell = currentMap.gridSize;
        const boxes = (many ? shown : [selectedToken]).map((t) => {
          const c = tokenCentre(t, frame);
          return { x: c.x, top: c.y - (t.size.height * cell) / 2, bottom: c.y + (t.size.height * cell) / 2 };
        });
        const xs = boxes.map((b) => b.x);
        const x = ((Math.min(...xs) + Math.max(...xs)) / 2) * mapControls.zoom + mapControls.panOffset.x;
        const top = Math.min(...boxes.map((b) => b.top)) * mapControls.zoom + mapControls.panOffset.y;
        const bottom = Math.max(...boxes.map((b) => b.bottom)) * mapControls.zoom + mapControls.panOffset.y;
        const y = (top + bottom) / 2;
        // Off screen or under what covers the map, it has nothing to stand beside.
        if (canvasSize.width > 0 && (x < openArea.x || y < openArea.y || x > openArea.x + openArea.width || y > openArea.y + openArea.height)) return null;
        anchoredRef.current = true;
        return (
          <TokenActionBar
            label={many ? `${shown.length} tokens actions` : `${tokenDisplayName(selectedToken)} actions`}
            caption={many ? `${shown.length} tokens` : undefined}
            actions={actions}
            // Clear of the rings round it (a fixed gap on screen) and its line.
            anchor={{ x, top: top - TOKEN_RINGS_CLEARANCE - 4, bottom: bottom + TOKEN_RINGS_CLEARANCE + 4 }}
            // Left of the rail and of the column the stat cards and the prompts stand in (an upright phone's prompts lie
            // across its foot), so no button of the bar lies under a card. By the covers themselves, not the open area,
            // which is the whole map again where they leave too little of it: then the bar has no room and hides.
            // An upright phone's video stands on the cards, and the bar above it.
            // shortcut: a card dragged elsewhere is not followed; measure the cards once one is in the way.
            bounds={{ left: openArea.x, top: Math.max(mapCover.top + (tableLayout === 'phone' ? toastRoom : 0), stackFoot), width: openArea.x + openArea.width - besideRailPx(tableLayout === 'phone' ? 0 : Math.max(compact ? 0 : statCards, notices || stackFoot ? 1 : 0)), height: canvasSize.height - Math.max(mapCover.bottom + underNotices, videoRoom && notices && notices + sheetHeadRoom + videoRoom) }}
          />
        );
      })()}

      {/* Mapmaker's panel, in a stack that can be dragged, left of the rail
          on the wide layout and a tablet; on a phone a strip at the map's
          foot. The other tools' cards stand beside the rail (railCardOf). */}
      {userRole === 'GM' && paint.on && !compact && currentMap && (
        <GmToolPanelContainer
          containerRef={containerRef}
          band={topBand}
          corner={{ top: BAND_GAP + mapCover.top, right: BAND_GAP + railPx + BAND_GAP + mapCover.right }}
          cover={mapCover}
          // Above an open dock, and on a phone the strip and notes at the map's foot, however tall.
          roomBelow={compact && dockHeight !== null ? mapCover.bottom + dockHeight + BAND_GAP : mapCover.bottom > 0 ? mapCover.bottom + BAND_GAP : undefined}
        >
            <PaintControls
              settings={paint.settings}
              onSettingsChange={(patch) => paint.setSettings((prev) => ({ ...prev, ...patch }))}
              canUndo={paint.canUndo}
              canRedo={paint.canRedo}
              onUndo={paint.undo}
              onRedo={paint.redo}
              unsaved={paint.unsaved}
              onSave={pressSave}
              saving={paint.saving}
              onDownload={() => { void paint.download(); }}
              signedOut={paintGuards.signedOut}
              onClose={paint.close}
              selection={paint.selection}
            />
        </GmToolPanelContainer>
      )}

      {/* Edit scene, opened at the grid from the grid popover. */}
      {isGM && gridSettingsOpen && currentMap && campaign && (
        <EditMapModal
          isOpen
          atGrid
          map={currentMap}
          campaignId={campaign.id}
          onClose={() => setGridSettingsOpen(false)}
          onUpdated={(updated) => { upsertCampaignMap(updated); updateMap(updated.id, updated); }}
          lightsDecideBy={lightsDecideBy}
        />
      )}

      {/* A text label being written, in a box at its point on the map. */}
      {drawTool.textBox && currentMap && (
        <input
          ref={labelBoxRef}
          aria-label="Label"
          value={drawTool.textBox.draft}
          maxLength={DRAWING_LIMITS.maxTextLength}
          enterKeyHint="done"
          autoComplete="off"
          onChange={(e) => drawTool.setTextDraft(e.target.value)}
          onKeyDown={(e) => {
            // An input method's Enter confirms, and its Esc cancels, what it is composing.
            if (e.nativeEvent.isComposing) return;
            if (e.key === 'Enter') {
              e.preventDefault();
              drawTool.commitText();
              focusMap();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              drawTool.cancelText();
              focusMap();
            }
          }}
          onBlur={() => drawTool.commitText()}
          className="absolute z-20 m-0 p-0 min-w-24 bg-parchment/40 border border-dashed border-brand rounded-sm outline-hidden"
          style={{
            left: drawTool.textBox.at[0] * mapControls.zoom + mapControls.panOffset.x,
            top: drawTool.textBox.at[1] * mapControls.zoom + mapControls.panOffset.y,
            // At least 16 pixels on a touch screen, below which iOS zooms the page to type.
            fontSize: Math.max(coarsePointer ? 16 : 8, labelFontSize(drawLook.width) * mapControls.zoom),
            lineHeight: 1.25,
            fontWeight: 600,
            fontFamily: "'Inter', system-ui, sans-serif",
            color: drawLook.color,
          }}
        />
      )}

      {/* Paint's line of text being written, in a box at its point on the map. */}
      {paint.textBox && currentMap && (
        <input
          ref={paintTextRef}
          aria-label="Text to paint"
          value={paint.textBox.draft}
          maxLength={DRAWING_LIMITS.maxTextLength}
          enterKeyHint="done"
          autoComplete="off"
          onChange={(e) => paint.setTextDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === 'Enter') {
              e.preventDefault();
              paint.commitText();
              focusMap();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              paint.cancelText();
              focusMap();
            }
          }}
          onBlur={() => paint.commitText()}
          className="absolute z-20 m-0 p-0 min-w-24 bg-parchment/40 border border-dashed border-brand rounded-sm outline-hidden"
          style={{
            left: paint.textBox.at[0] * mapControls.zoom + mapControls.panOffset.x,
            top: paint.textBox.at[1] * mapControls.zoom + mapControls.panOffset.y,
            // As tall as it is painted, and at least 16 pixels on a touch screen, below which iOS zooms the page to type.
            fontSize: Math.max(coarsePointer ? 16 : 8, (labelFontSize(paint.settings.width) / paint.scale) * mapControls.zoom),
            lineHeight: 1.25,
            fontWeight: 600,
            fontFamily: "'Inter', system-ui, sans-serif",
            color: paint.settings.colour,
          }}
        />
      )}

      {/* Player Preview and the GM's own view's switches are the View menu under the eye in the top bar (viewMenu). */}

      {/* Why a lit map is dark for a player with no token on it, and the
          ruler's hint for one with no token, stacked up from the foot, above
          the token card's row (8 + 60 + 8 px). */}
      {(noTokenNote || rulerNeedsToken) && !compact && (
        <div className="pointer-events-none absolute" style={mapCover}>
          <div className="absolute bottom-19 left-1/2 -translate-x-1/2 w-max max-w-[calc(100%-2rem)] flex flex-col items-center gap-2 pointer-events-none">
            {noTokenNote && <div className={MAP_NOTE}>{noTokenNote}</div>}
            {rulerNeedsToken && <div className={MAP_NOTE}>{RULER_NEEDS_TOKEN}</div>}
          </div>
        </div>
      )}


      {/* Find Traps from a token's menu: what the server says it senses, a table notice (map/TrapNotices.tsx). */}
      {isGM && !previewing && sensing && <TrapSenseNotice key={sensing.asked} token={sensing.token} areas={mapAreas.areas} onClose={() => setSensing(null)} />}

      {/* Placing a spell's creatures: the bar at the map's foot, on a phone in the dock below. */}
      {!compact && (
        <div className="pointer-events-none absolute z-30" style={{ ...mapCover, bottom: Math.max(mapCover.bottom, notices) }}>
          {summonBar(`absolute bottom-2 left-1/2 w-[28rem] max-w-[calc(100%-2rem)] -translate-x-1/2 ${TABLE_CARD}`)}
        </div>
      )}

      {/* The tapped area: what it covers, as this screen draws it, and Delete for who may (map/AreaCard.tsx). */}
      {selectedArea && areaFrame && (() => {
        const box = areaBounds(placedAreaPath(selectedArea, areaFrame).hit);
        return (
          <AreaCardFloat
            key={selectedArea.id}
            area={selectedArea}
            covers={areaCovers}
            move={areaMove}
            box={{
              minX: box.minX * mapControls.zoom + mapControls.panOffset.x, maxX: box.maxX * mapControls.zoom + mapControls.panOffset.x,
              // The area's name plate hangs over its top edge: the card keeps clear of it too.
              minY: box.minY * mapControls.zoom + mapControls.panOffset.y - NAME_PLATE_HEIGHT - 6, maxY: box.maxY * mapControls.zoom + mapControls.panOffset.y,
            }}
            // The rail stands over the map's right edge: the card keeps to the room beside it, with the stat block cards' gap.
            bounds={{ width: Math.max(0, canvasSize.width - railPx - BAND_GAP), height: canvasSize.height }}
            cover={{ ...mapCover, bottom: Math.max(mapCover.bottom, notices) }}
            onClose={() => setSelectedAreaId(null)}
            onDelete={mapAreas.mayErase(selectedArea) ? () => { mapAreas.erase(selectedArea); setSelectedAreaId(null); } : undefined}
            trap={selectedArea.kind === 'trigger' && isGM && !previewing && !isBurningSide(selectedArea) ? { area: selectedArea, tokens: tokens ?? [], who: setOffAt?.id } : undefined}
            setOff={selectedArea.kind === 'trigger' && isGM && !previewing ? { who: setOffAt?.name ?? null, run: () => void setOffTrigger(selectedArea.id) } : undefined}
          />
        );
      })()}

      {/* A creature's target bar, apart from its block: a choice stands while that is folded or closed. */}
      {!previewing && <CreatureBar />}

      {/* The GM's stat block cards, left of the rail, or a phone's sheet; on a phone also the head of a pressed token, a player's own too. */}
      {!previewing && (isGM || compact) && (
        <StatBlockCards
          phone={compact}
          place={{ top: BAND_GAP + mapCover.top, right: BAND_GAP + railPx + BAND_GAP + mapCover.right, bottom: mapCover.bottom + BAND_GAP }}
          gameSystem={playedGameSystem(campaign?.gameSystem)}
          onRoll={(token, expression, purpose) => rollAtTable(token.id)(expression, purpose, tokenPublicName(token))}
          onOpenHead={openWhole}
          hpOf={(token) => visibleTokenHp(token, shownHp, isGM)}
        />
      )}

      {/* The GM's corner handle on the selected token, while no tool is up. */}
      {(() => {
        const token = isGM && !previewing && !draggedToken && !pingArmed && !pressOwner && !showRuler && !showAoE && selectedTokenIds.length === 1 ? selectedShown() : undefined;
        if (!token || !currentMap) return null;
        const cellPx = (currentMap.gridSize ?? 50) * mapControls.zoom;
        const centre = tokenCentre(token, gridFrame(currentMap));
        const width = token.size.width * cellPx;
        const height = token.size.height * cellPx;
        const left = centre.x * mapControls.zoom + mapControls.panOffset.x - width / 2;
        const top = centre.y * mapControls.zoom + mapControls.panOffset.y - height / 2;
        if (left < canvasSize.width && left + width > 0 && top < canvasSize.height && top + height > 0) anchoredRef.current = true;
        return (
          <TokenResizeHandle
            key={token.id}
            box={{ left, top, width, height }}
            cells={Math.max(token.size.width, token.size.height)}
            cellPx={cellPx}
            name={tokenDisplayName(token)}
            onResize={(cells) => { void resizeToken(token, cells); }}
          />
        );
      })()}

      {/* The map's bottom-left corner, above an open dock: how far a held
          token has come, or the token card.
          On a phone not while a strip is up, which leaves little map to draw on. */}
      {/* Left of the rail, which would lie over the card's X on a phone. */}
      <div className="pointer-events-none absolute" style={{ ...mapCover, right: mapCover.right + railTaken + BAND_GAP }}>
        {cornerPanelShown && !compact && !(chipInTabCorner && cornerChipFits) && (
          <div className="absolute bottom-2 left-2 glass-panel px-3 py-1.5 flex items-baseline gap-3">
            {cornerPanelText}
          </div>
        )}
        {!(compact && (stripCard || paint.on)) && tokenDetails(false)}
      </div>

      {chipInTabCorner && (
        // Laid out even where it does not fit, so that its height stays measured.
        <div
          ref={cornerChipRef}
          data-corner-chip=""
          aria-hidden={cornerChipFits ? undefined : true}
          className={cn('pointer-events-none absolute bottom-2 glass-panel flex flex-col items-center gap-2 px-1 py-2 text-center [&>span]:block [&>span]:[text-box:trim-both_cap_alphabetic]', !cornerChipFits && 'invisible')}
          style={{ left: tabCorner.left, width: tabCorner.width }}
        >
          {cornerPanelText}
        </div>
      )}

      {/* The compact layout's dock at the foot of the map, from the top: why
          a lit map is dark for a player with no token, the ruler's hint, a
          row of how far a held token has come at the left and the DM's
          Player Preview controls at the right, and the token's details.
          Laid out as a column from the foot, so each stands clear of the
          one below it whatever its height. It is the map's size, a size container, so the
          Draw strip's height is a share of the map's (cqh). It lets presses
          through to the map, except on its controls. */}
      {compact && (
        <div data-map-dock="" className="absolute z-30 flex flex-col justify-end pointer-events-none [container-type:size]" style={mapCover}>
          {/* What the dock holds, measured: the GM's stack stops above it. */}
          <div ref={dockContentRef} className="flex min-h-0 flex-col">
            {/* How far a held token has come, over the token card's corner. */}
            {cornerPanelShown && (
              <div className={`${DOCK_ROW} flex shrink-0 ${noTokenNote || rulerNeedsToken ? 'pb-2' : ''}`}>
                <div className="min-w-0 glass-panel px-3 py-1.5 flex items-baseline gap-3">
                  {cornerPanelText}
                </div>
              </div>
            )}
            <div ref={dockStaysRef} className="flex min-h-0 flex-col">
              <div className={`${DOCK_ROW} flex flex-col gap-2 pb-2`}>
                {noTokenNote && <div className={`self-center ${MAP_NOTE}`}>{noTokenNote}</div>}
                {rulerNeedsToken && <div className={`self-center ${MAP_NOTE}`}>{RULER_NEEDS_TOKEN}</div>}
              </div>
              {stripCard && (
                <RailSlide key={stripCard} from="below" fresh={slide.fresh} leaving={!railCard}>{railCardOf(stripCard, true)}</RailSlide>
              )}
              {!stripCard && !paint.on && summonBar('border-t border-hairline')}
              {paint.on && currentMap && (
                <PaintControls
                  strip
                  settings={paint.settings}
                  onSettingsChange={(patch) => paint.setSettings((prev) => ({ ...prev, ...patch }))}
                  canUndo={paint.canUndo}
                  canRedo={paint.canRedo}
                  onUndo={paint.undo}
                  onRedo={paint.redo}
                  unsaved={paint.unsaved}
                  onSave={pressSave}
                  saving={paint.saving}
                  onDownload={() => { void paint.download(); }}
                  signedOut={paintGuards.signedOut}
                  onClose={paint.close}
                  selection={paint.selection}
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* Image Loading State */}
      {shownImageState === 'loading' && (
        <div className="absolute inset-0 flex items-center justify-center bg-parchment/80" style={{ padding: coverPadding }}>
          <div className="text-center">
            <div className="w-8 h-8 border-4 border-moss-green/30 border-t-moss-green rounded-full animate-spin mx-auto mb-2" />
            <p className="text-sm text-stone-gray">Loading map.</p>
          </div>
        </div>
      )}

      {/* No Picture State: an imported map whose picture the export left out */}
      {shownImageState === 'missing' && (
        <div className="absolute inset-0 flex items-center justify-center bg-parchment/80" style={{ padding: coverPadding }}>
          <div className="glass-panel p-4 text-center max-w-sm">
            <p className="text-base font-semibold text-ink mb-3">This map has no picture.</p>
            <p className="text-sm text-ink-muted">
              {isGM
                ? 'Choose one in Edit scene, or draw one with Mapmaker. Its walls, tokens and fog are kept.'
                : 'The DM has to choose one before the scene can be shown.'}
            </p>
          </div>
        </div>
      )}

      {/* Image Error State. A new picture that did not load leaves the one
          before it drawn, and presses pass through the message to the map. */}
      {(shownImageState === 'error' || shownImageState === 'kept') && (
        <div className={`absolute inset-0 flex items-center justify-center ${shownImageState === 'kept' ? 'pointer-events-none' : 'bg-parchment/80'}`} style={{ padding: coverPadding }}>
          <div className="glass-panel p-4 text-center">
            <p className="text-sm text-danger-ink mb-2">{imageError}</p>
            <p className="text-sm text-ink-muted">Check map image URL.</p>
          </div>
        </div>
      )}

      {/* No Map State */}
      {shownImageState === 'none' && (
        <div className="absolute inset-0 flex items-center justify-center" style={{ padding: coverPadding }}>
          <div className="text-center">
            <Grid3x3 className="w-12 h-12 text-brand-ink/30 mx-auto mb-3" />
            <p className="text-sm text-warm-gray mb-2">No scene is open.</p>
            <p className="text-xs text-stone-gray">
              {!isGM ? 'The DM has not opened a scene yet.'
                : campaign?.maps?.some((m) => !m.isTemplate) ? 'Open one in the Scenes tab.'
                : 'Make one in the Scenes tab: +, New scene.'}
            </p>
          </div>
        </div>
      )}

      {/* Token Context Menu.

          `flex flex-col` is what actually makes this fit its content, and it
          has to be paired with `w-max`. A <button> is inline-block by default,
          so in plain block layout every item shared one inline formatting
          context and the menu's max-content width came out as the *sum* of all
          the labels laid end to end — measured at 935px for an eleven-item
          menu, which is why it stretched most of the way across the screen.
          The items only looked stacked because `w-full` pushed each onto its
          own line. In a flex column they are real block-level items, so
          max-content is the *widest* label instead of the total.

          `max-w` is now only a guard against one very long label (a map name
          in the Move to Map submenu), not the thing doing the sizing.

          Mistwarden, 2026-11-28: the token's menu is 288 px wide (frame t3),
          under a header that names the token as the compact layout's action
          sheet does: its symbol, its name and its HP line.

          Drawn on the body (FloatingLayer), where the panel divider beside
          the map cannot take a press on an item that lies over it. */}
      {contextMenu && compact && (
        <ActionSheet
          // A new token's menu opens on its first page.
          key={contextMenu.token.id}
          open
          title={tokenDisplayName(contextMenu.token)}
          subtitle={tokenSheetLine(
            contextMenu.token,
            user?.id,
            campaign?.memberships,
            visibleTokenHp(contextMenu.token, shownHp, isGM && !previewing)
          )}
          leading={<TokenSheetPicture token={contextMenu.token} imageSrc={cachedTokenImage(contextMenu.token, tokenImages)?.src} />}
          items={tokenMenuItems(liveMenuToken(contextMenu.token), { ...tokenMenuView(contextMenu.token), actions: tokenMenuActions })}
          onClose={closeTokenMenu}
          onPlaced={(edge) => keepInViewBeside(contextMenu.token, edge)}
        />
      )}
      {contextMenu && !compact && (
        <FloatingLayer>
          <div
            ref={contextMenuRef}
            role="menu"
            aria-label={`Menu of ${tokenDisplayName(contextMenu.token)}`}
            className={cn(MAP_MENU_BOX, 'fixed z-50 w-64 max-w-[calc(100vw-1rem)] pointer-coarse:max-h-[calc(100dvh-1rem)] pointer-coarse:overflow-y-auto pointer-coarse:overscroll-contain', tokenMenuTall && SCROLLS)}
            style={{
              left: `${contextMenuPos ? contextMenuPos.x : contextMenu.x}px`,
              top: `${contextMenuPos ? contextMenuPos.y : contextMenu.y}px`,
              visibility: contextMenuPos ? 'visible' : 'hidden',
            }}
            onClick={(e) => e.stopPropagation()}
            // A held Enter that opened the menu must not press its first item.
            onKeyDown={(e) => { if (e.key === 'Enter' && e.repeat) e.preventDefault(); moveFocus(e); }}
          >
            <div className="mb-1 flex shrink-0 items-center gap-3 border-b border-hairline px-3 pt-2 pb-3">
              <TokenSheetPicture token={contextMenu.token} imageSrc={cachedTokenImage(contextMenu.token, tokenImages)?.src} />
              <div className="min-w-0 flex-1">
                <p className={`m-0 break-words text-base leading-6 ${TITLE_FACE}`}>{tokenDisplayName(contextMenu.token)}</p>
                {(() => {
                  const line = tokenSheetLine(contextMenu.token, user?.id, campaign?.memberships, visibleTokenHp(contextMenu.token, shownHp, isGM && !previewing));
                  return line && <PartsLine spoken parts={line} className="text-ink-muted" />;
                })()}
              </div>
            </div>
            <MapMenuRows
              items={tokenMenuItems(liveMenuToken(contextMenu.token), { ...tokenMenuView(contextMenu.token), actions: tokenMenuActions })}
              onClose={closeTokenMenu}
              openSubmenu={tokenMenuSubmenu}
              inline={tokenMenuTall}
              onToggleSubmenu={(id) => setTokenMenuSubmenu((open) => (open === id ? null : id))}
            />
          </div>
        </FloatingLayer>
      )}

      {/* Paint not saved, before something takes it off the screen; and left behind by a map gone without asking. */}
      <PaintSaveQuestion
        open={paint.on && askingSaveOf !== null && askingSaveOf === currentMap?.id}
        mapName={currentMap?.name ?? 'this map'}
        sharing={currentMap ? mapsSharingPicture(currentMap.id, currentMap[paint.painted]) : []}
        onSave={() => {
          setAskingSaveOf(null);
          void paint.save();
        }}
        onCancel={() => setAskingSaveOf(null)}
      />
      <PaintLeaveQuestion
        leaving={paintGuards.leaving}
        mapName={currentMap?.name ?? 'this map'}
        overwrites={saveOverwrites}
        answering={paintGuards.answering}
        onAnswer={(choice) => { void paintGuards.answer(choice); }}
      />
      <PaintLeftoverQuestion
        leftover={paint.leftover}
        onDownload={() => { void paint.downloadLeftover(); }}
        onDiscard={paint.discardLeftover}
      />

      {/* A draft of what was painted here and not saved, offered back as Paint opens. */}
      <ConfirmDialog
        isOpen={paint.offer !== null}
        title="Restore your painting?"
        message={paint.offer?.older
          ? `Your unsaved painting from ${draftTime(paint.offer.header.savedAt)} was painted on an older picture of this map. Restore it over this picture, or discard it?`
          : `Restore your unsaved painting from ${paint.offer ? draftTime(paint.offer.header.savedAt) : ''}?`}
        confirmLabel={paint.offer?.older ? 'Restore it over this picture' : 'Restore my painting'}
        cancelLabel="Not now"
        variant="info"
        onConfirm={() => { void paint.answerOffer('restore'); }}
        onCancel={() => { void paint.answerOffer('later'); }}
      >
        <button
          type="button"
          onClick={() => { void paint.answerOffer('discard'); }}
          className="touch-target text-sm text-danger-ink underline underline-offset-2 hover:no-underline"
        >
          Discard it
        </button>
      </ConfirmDialog>

      {/* Paint not saved over a picture changed elsewhere: what to do with it. */}
      <ConfirmDialog
        isOpen={paint.asking}
        title="This map's picture changed"
        message={paint.painted !== painted
          // The time of day turned while the canvas held paint of the other picture.
          ? `The time of day now shows the other picture of ${currentMap?.name ?? 'this map'}, while you had paint here not saved on its ${paint.painted === 'nightImageUrl' ? 'night' : 'day'} picture. Save your painting to that picture, or discard it?`
          : `The picture of ${currentMap?.name ?? 'this map'} was changed elsewhere, in Edit scene or another tab or device, while you had paint here not saved. Save your painting over the new picture, or discard it?`}
        confirmLabel={paint.painted !== painted ? 'Save my painting' : 'Save my painting over it'}
        cancelLabel="Not now"
        variant="warning"
        onConfirm={() => paint.answer('save')}
        onCancel={() => paint.answer('later')}
      >
        <Button type="button" variant="soft" className="w-full text-danger-ink!" onClick={() => paint.answer('discard')}>Discard my painting</Button>
      </ConfirmDialog>

      <RemoveTokenDialog
        token={removingTokens[0] ?? null}
        several={removingTokens}
        onCancel={() => setRemovingTokens([])}
        onConfirm={async () => {
          const asked = removingTokens;
          setRemovingTokens([]);
          if (!campaign?.id || !currentMap?.id) return;
          for (const token of asked) {
            try {
              await api.deleteToken(campaign.id, currentMap.id, token.id);
              useGameStore.getState().removeToken(token.id, currentMap.id);
            } catch (err) {
              showToast(apiErrorMessage(err) || 'Failed to remove the token.', 'error');
            }
          }
        }}
      />

      {/* Temporary HP..., from the token menu. It goes when the token, or the right to grant them, does. */}
      {temporaryHpTokenId && (() => {
        const token = tokens.find((t) => t.id === temporaryHpTokenId);
        const target = token ? temporaryHpOf(token) : null;
        if (!token || !target) return null;
        return (
          <TemporaryHpDialog
            name={tokenDisplayName(token)}
            current={target.kind === 'character' ? target.current : target.hp.temp}
            system={target.system}
            onTake={(temporary) => { void takeTemporaryHp(target, temporary); }}
            onClose={() => setTemporaryHpTokenId(null)}
          />
        );
      })()}

      {/* Apply effect, from the token menu. It goes with the token. */}
      {creatureActions.dialog}
      {doorNotices.cards}

      {/* Apply effect, from the token menu (the GM's), as from the token card. It goes with the token. */}
      {isGM && lastingFor && (() => {
        const token = tokens.find((t) => t.id === lastingFor);
        return token?.characterId ? <LastingChangeDialog characterId={token.characterId} name={tokenDisplayName(token)} onClose={() => setLastingFor(null)} /> : null;
      })()}
      {isGM && applyingFrom && (() => {
        const token = tokens.find((t) => t.id === applyingFrom);
        return token ? <ApplyEffectDialog source={token} onClose={() => setApplyingFrom(null)} /> : null;
      })()}

      {/* Place creatures: how many and which, then the squares on the map, with the keys on it. */}
      {summon.choosing && summon.cast && campaign && (
        <SummonWindow campaignId={campaign.id} cast={summon.cast} onClose={summon.close}
          onPlace={(pick) => { cancelTargets(); putRailCardsAway('summon'); summon.choose(pick); requestAnimationFrame(focusMap); }} />
      )}

      {/* Push or pull..., from the token menu (D2). It goes with the token. */}
      {pushTokenId && socket && currentMap?.id && (() => {
        const token = tokens.find((t) => t.id === pushTokenId);
        if (!token) return null;
        const origins = tokens.filter((t) => t.type !== 'object' && t.layer === token.layer && (isGM || isOwnToken(t)));
        return <PushDialog token={token} mapId={currentMap.id} origins={origins} push={pushToken} onClose={() => setPushTokenId(null)} />;
      })()}

      {/* Roll Picker (opened from token context menu) */}
      {rollPicker && (
        <CharacterRollPicker
          characterId={rollPicker.characterId}
          onSpendHitDie={(index, roll) =>
            socket?.emitHitDiceSpend(hitDieSpendAtTable(rollPicker.characterId, index, {
              characterName: roll.characterName, ...tokenRollFields(rollPicker.tokenId, currentMap?.id), ...(isPreparing ? { secret: true } : {}),
            }))
          }
          anchorX={rollPicker.at.x}
          anchorY={rollPicker.at.y}
          // The dice log goes to the whole table, so an obscured token's
          // rolls are filed under the name everyone may see.
          publicName={characterRollPublicName(tokens.find((t) => t.id === rollPicker.tokenId), user?.id)}
          // A token on a map the table is not on is the GM's to know of, so
          // its rolls are secret while the GM prepares that map.
          onRoll={rollAtTable(rollPicker.tokenId)}
          // Only offered when this token is already in the initiative order and
          // this viewer may roll for it — the GM for anyone, a player for a
          // token they control. The server checks the same thing.
          onRollInitiative={
            rollPicker.canRollInitiative
              ? (typed) => rollInitiativeForToken(rollPicker.tokenId, typed)
              : undefined
          }
          onClose={() => setRollPicker(null)}
        />
      )}

      {/* NPC Roll Picker (GM-only, opened from token context menu) */}
      {npcRollPicker && (() => {
        const npcToken = tokens.find((t) => t.id === npcRollPicker.tokenId);
        if (!npcToken) return null;
        return (
          <NpcRollPicker
            token={npcToken}
            gameSystem={playedGameSystem(campaign?.gameSystem) ?? 'FIFTH_EDITION'}
            anchorX={npcRollPicker.at.x}
            anchorY={npcRollPicker.at.y}
            onRoll={rollAtTable(npcToken.id)}
            onClose={() => setNpcRollPicker(null)}
          />
        );
      })()}

      {/* Door Context Menu — right-click on a door segment, its items from
          map/doorMenuItems.ts. Same flex-column sizing as the token menu
          above, drawn on the body and placed as it is; see the notes there. */}
      {doorContextMenu && compact && (() => {
        const menu = headedMenu(doorMenuItems(doorContextMenu.door, { role: userRole, actions: doorActions }), 'Door');
        return (
          <ActionSheet
            open
            title={menu.title}
            leading={menu.icon && <TitleTile icon={menu.icon} />}
            items={menu.items}
            onClose={() => setDoorContextMenu(null)}
          />
        );
      })()}
      {doorContextMenu && !compact && (
        <FloatingLayer>
          <div
            ref={doorMenuRef}
            role="menu"
            aria-label="Menu of the door"
            className={cn(MAP_MENU_BOX, 'fixed z-50 w-max min-w-[12.5rem] max-w-[18rem] pointer-coarse:max-h-[calc(100dvh-1rem)] pointer-coarse:overflow-y-auto pointer-coarse:overscroll-contain')}
            style={{
              left: `${doorMenuPos ? doorMenuPos.x : doorContextMenu.x}px`,
              top: `${doorMenuPos ? doorMenuPos.y : doorContextMenu.y}px`,
              visibility: doorMenuPos ? 'visible' : 'hidden',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <MapMenuRows
              items={doorMenuItems(doorContextMenu.door, { role: userRole, actions: doorActions })}
              onClose={() => setDoorContextMenu(null)}
            />
          </div>
        </FloatingLayer>
      )}

      {/* Toast notifications (locked door, a square already occupied).

          Rendered bare, exactly as every other caller does. It used to sit in a
          positioning wrapper, which broke it three ways at once: the wrapper's
          `-translate-x-1/2` is a transform, and a transform makes it the
          containing block for `position: fixed` descendants — so the toast
          anchored to a zero-width div at the bottom of the map instead of the
          viewport, `max-w-md` measured against that sliver and wrapped the text
          into an unreadable column, and `pointer-events-none` stopped the close
          button working. Toast already positions itself; it needs no help. */}
      <Toast
        show={toast.show}
        message={toast.message}
        type={toast.type}
        action={toast.action}
        duration={toast.action ? 0 : undefined}
        onClose={hideToast}
      />
    </div>
  );
}