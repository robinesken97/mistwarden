// ============================================
// EditMapModal Component
// Modal for GMs to edit an existing campaign map
// ============================================

import { useState, useEffect, useCallback, useRef } from 'react';
import { MapPin, Loader2, ZoomIn, ZoomOut, Sparkles } from 'lucide-react';
import { api } from '@/services/api';
import mapService from '@/services/map.service';
import type { Asset, CampaignMap, UpdateMapRequest } from '@/types';
import { AssetType, GameSystem } from '@/types';
import { GAME_SYSTEM_SHORT_LABELS } from '@/constants/game-systems';
import AssetPicker from '@/components/assets/AssetPicker';
import { detectMapGrid, type GridDetectionResult } from '@/utils/detectMapGrid';
import { MAP_LIMITS } from '@/constants/mapLimits';
import { detectedGridForMap, feetPerSquareWithinLimits } from '@/utils/mapSize';
import MapGridShapeFields from './MapGridShapeFields';
import type { GridType } from '@/utils/tokenCentre';
import { diagonalStepCosts } from '@/utils/geometry';
import { Button, Modal } from '@/components/ui';
import { extractAssetId } from '@/utils/assetUrl';
import MapGridPreview from './MapGridPreview';
import GridAlign, { type AlignResult } from './GridAlign';
import { gridChangeNotice } from './gridChangeNotice';
import MapDimensionField from './MapDimensionField';
import ChoiceSegments, { SEGMENT_BUTTON, SEGMENT_OFF, SEGMENT_ON, SEGMENT_TRACK } from '@/components/ui/ChoiceSegments';
import { RADIO_MARK } from '@/components/ui/CheckChip';

interface EditMapModalProps {
  isOpen: boolean;
  map: CampaignMap;
  campaignId: string;
  onClose: () => void;
  onUpdated: (map: CampaignMap) => void;
  /** Opened at the grid's settings (the map's Grid popover, Grid settings…). */
  atGrid?: boolean;
  /** The time-of-day period that turns Global light off while in force (utils/lightsDecide.ts), or none. */
  lightsDecideBy?: string | null;
}

// ============================================
// EditMapModal
// ============================================

/** The fields the form edits, as it shows them. */
interface OpenedValues {
  name: string;
  imageUrl: string | null;
  width: number;
  height: number;
  gridSize: number;
  gridType: GridType;
  gridOffsetX: number;
  gridOffsetY: number;
  pictureWidth: number | null;
  pictureHeight: number | null;
  gridLinesHidden: boolean;
  feetPerSquare: number;
  diagonalRule: 'flat' | 'alternating';
  snapTokens: boolean;
  lightingEnabled: boolean;
  fogEnabled: boolean;
  globalIllumination: boolean;
  explorationEnabled: boolean;
}

/** The form's values for a map, with the same defaults the form fills in. */
function openedValues(map: CampaignMap): OpenedValues {
  return {
    name: map.name.trim(),
    imageUrl: extractAssetId(map.imageUrl),
    width: map.width,
    height: map.height,
    gridSize: map.gridSize,
    gridType: map.gridType ?? 'square',
    gridOffsetX: map.gridOffsetX ?? 0,
    gridOffsetY: map.gridOffsetY ?? 0,
    pictureWidth: map.pictureWidth ?? null,
    pictureHeight: map.pictureHeight ?? null,
    gridLinesHidden: map.gridLinesHidden ?? false,
    feetPerSquare: map.feetPerSquare ?? 5,
    diagonalRule: (map.diagonalRule as 'flat' | 'alternating') ?? 'flat',
    snapTokens: map.snapTokens ?? true,
    lightingEnabled: map.lightingEnabled ?? false,
    fogEnabled: map.fogEnabled ?? true,
    globalIllumination: map.globalIllumination ?? true,
    explorationEnabled: map.explorationEnabled ?? true,
  };
}

/** The fields whose value differs from what the form opened with; all of them if that is unknown. */
function changedFields(opened: OpenedValues | null, current: OpenedValues): UpdateMapRequest {
  const changed: UpdateMapRequest = {};
  for (const key of Object.keys(current) as (keyof OpenedValues)[]) {
    if (!opened || opened[key] !== current[key]) Object.assign(changed, { [key]: current[key] });
  }
  // The picture's size travels as a pair: one side alone is no size.
  if ('pictureWidth' in changed || 'pictureHeight' in changed) {
    changed.pictureWidth = current.pictureWidth;
    changed.pictureHeight = current.pictureHeight;
  }
  return changed;
}

export default function EditMapModal({
  isOpen,
  map,
  campaignId,
  onClose,
  onUpdated,
  atGrid = false,
  lightsDecideBy = null,
}: EditMapModalProps) {
  const gridSection = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (isOpen && atGrid) gridSection.current?.scrollIntoView?.({ block: 'start' });
  }, [isOpen, atGrid]);
  const [mapAssetId, setMapAssetId] = useState<string | null>(null);
  const [spiritAssetId, setSpiritAssetId] = useState<string | null>(null);
  const [nightAssetId, setNightAssetId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [width, setWidth] = useState(20);
  const [height, setHeight] = useState(20);
  const [gridSize, setGridSize] = useState(50);
  const [gridType, setGridType] = useState<GridType>('square');
  const [gridOffsetX, setGridOffsetX] = useState(0);
  const [gridOffsetY, setGridOffsetY] = useState(0);
  // The picture's size in map pixels where the grid was laid on it; null is stretched across the frame.
  const [pictureWidth, setPictureWidth] = useState<number | null>(null);
  const [pictureHeight, setPictureHeight] = useState<number | null>(null);
  const [gridLinesHidden, setGridLinesHidden] = useState(false);
  const [aligning, setAligning] = useState(false);
  const [feetPreset, setFeetPreset] = useState<'5' | '10' | 'custom'>('5');
  const [feetCustom, setFeetCustom] = useState(5);
  const [diagonalRule, setDiagonalRule] = useState<'flat' | 'alternating'>('flat');
  const [snapTokens, setSnapTokens] = useState(true);
  const [lightingEnabled, setLightingEnabled] = useState(false);
  const [fogEnabled, setFogEnabled] = useState(true);
  const [globalIllumination, setGlobalIllumination] = useState(true);
  const [explorationEnabled, setExplorationEnabled] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Preview zoom (1 = fit-to-preview, higher zooms in)
  const [previewZoom, setPreviewZoom] = useState(1);

  // Auto-detected grid suggestion (only offered when the GM switches to a different image)
  const [detectedGrid, setDetectedGrid] = useState<GridDetectionResult | null>(null);
  const [isDetecting, setIsDetecting] = useState(false);

  const feetPerSquare = feetPreset === 'custom' ? feetCustom : parseInt(feetPreset);

  // How many cells of the grid now set the picture spans across.
  const cellsAcross = pictureWidth !== null && gridSize > 0 ? pictureWidth / gridSize : width;

  // What the form opened with, so a save sends only what the GM changed: a
  // field sent unchanged from a list entry that lacks it, or from an older
  // copy of the map, would overwrite the stored value.
  const opened = useRef<OpenedValues | null>(null);
  // The spirit layer picture is sent only once the GM has touched its picker.
  const spiritTouched = useRef(false);
  // And the night picture.
  const nightTouched = useRef(false);

  // Pre-fill fields from map prop whenever the modal opens
  useEffect(() => {
    if (isOpen && map) {
      opened.current = openedValues(map);
      spiritTouched.current = false;
      nightTouched.current = false;
      setName(map.name);
      setWidth(map.width);
      setHeight(map.height);
      setGridSize(map.gridSize);
      setGridType(map.gridType ?? 'square');
      setGridOffsetX(map.gridOffsetX ?? 0);
      setGridOffsetY(map.gridOffsetY ?? 0);
      setPictureWidth(map.pictureWidth ?? null);
      setPictureHeight(map.pictureHeight ?? null);
      setGridLinesHidden(map.gridLinesHidden ?? false);
      setAligning(false);
      setMapAssetId(extractAssetId(map.imageUrl));
      setSpiritAssetId(extractAssetId(map.spiritLayerUrl));
      setNightAssetId(extractAssetId(map.nightImageUrl));
      const fps = map.feetPerSquare ?? 5;
      if (fps === 5) setFeetPreset('5');
      else if (fps === 10) setFeetPreset('10');
      else { setFeetPreset('custom'); setFeetCustom(fps); }
      setDiagonalRule((map.diagonalRule as 'flat' | 'alternating') ?? 'flat');
      setSnapTokens(map.snapTokens ?? true);
      setLightingEnabled(map.lightingEnabled ?? false);
      setFogEnabled(map.fogEnabled ?? true);
      setGlobalIllumination(map.globalIllumination ?? true);
      setExplorationEnabled(map.explorationEnabled ?? true);
      setPreviewZoom(1);
      setDetectedGrid(null);
      setIsDetecting(false);
      setError(null);
    }
  }, [isOpen, map]);

  // When the map image is swapped to a different one, attempt auto-detection
  // (Don't run on initial open — the existing settings are already correct)
  const initialAssetId = useRef<string | null>(null);
  useEffect(() => {
    if (!isOpen) { initialAssetId.current = null; return; }
    if (initialAssetId.current === null) {
      initialAssetId.current = mapAssetId; // record the pre-filled ID
      return;
    }
    if (!mapAssetId || mapAssetId === initialAssetId.current) {
      setDetectedGrid(null);
      return;
    }
    let cancelled = false;
    setIsDetecting(true);
    setDetectedGrid(null);
    detectMapGrid(api.getAssetUrl(mapAssetId, 'maps'))
      .then((result) => { if (!cancelled) setDetectedGrid(result); })
      .catch(() => { /* non-fatal */ })
      .finally(() => { if (!cancelled) setIsDetecting(false); });
    return () => { cancelled = true; };
  }, [mapAssetId, isOpen]);

  const handleMapAssetSelect = (asset: Asset | null) => {
    setMapAssetId(asset?.id ?? null);
    setPictureWidth(null); // a size laid on the old picture is not the new one's
    setPictureHeight(null);
    setPreviewZoom(1); // reset zoom when switching images
  };

  const applyDetectedGrid = () => {
    if (!detectedGrid) return;
    // A grid detected on the picture fits it in whole squares: stretched across the frame, not at a size of its own.
    setPictureWidth(null);
    setPictureHeight(null);
    const fitted = detectedGridForMap(detectedGrid);
    setWidth(fitted.width);
    setHeight(fitted.height);
    setGridSize(fitted.gridSize);
    setGridOffsetX(fitted.gridOffsetX);
    setGridOffsetY(fitted.gridOffsetY);
    setDetectedGrid(null);
  };

  // A grid size typed or dragged rescales a picture held at its own size with the frame, as the server does.
  const changeGridSize = (next: number) => {
    if (pictureWidth !== null && pictureHeight !== null && gridSize > 0) {
      setPictureWidth(Math.round(pictureWidth * (next / gridSize) * 100) / 100);
      setPictureHeight(Math.round(pictureHeight * (next / gridSize) * 100) / 100);
    }
    setGridSize(next);
  };

  const applyAligned = (result: AlignResult) => {
    setGridType(result.gridType);
    setWidth(result.width);
    setHeight(result.height);
    setGridSize(result.gridSize);
    setGridOffsetX(result.gridOffsetX);
    setGridOffsetY(result.gridOffsetY);
    setPictureWidth(result.pictureWidth);
    setPictureHeight(result.pictureHeight);
    setDetectedGrid(null);
    setAligning(false);
  };

  const handleSpiritAssetSelect = (asset: Asset | null) => {
    spiritTouched.current = true;
    setSpiritAssetId(asset?.id ?? null);
  };

  const canSubmit = !!mapAssetId && name.trim().length > 0 && !isSubmitting;

  const handleClose = useCallback(() => onClose(), [onClose]);

  const notice = gridChangeNotice(
    opened.current && { gridSize: opened.current.gridSize, gridType: opened.current.gridType, gridOffsetX: opened.current.gridOffsetX, gridOffsetY: opened.current.gridOffsetY, pictureWidth: opened.current.pictureWidth, pictureHeight: opened.current.pictureHeight },
    { gridSize, gridType, gridOffsetX, gridOffsetY, pictureWidth, pictureHeight },
    map.tokens?.length,
  );

  const handleSubmit = async () => {
    if (!canSubmit || !mapAssetId) return;
    setIsSubmitting(true);
    setError(null);

    try {
      const current: OpenedValues = {
        name: name.trim(),
        imageUrl: mapAssetId,
        width,
        height,
        gridSize,
        gridType,
        gridOffsetX,
        gridOffsetY,
        pictureWidth,
        pictureHeight,
        gridLinesHidden,
        feetPerSquare,
        diagonalRule,
        snapTokens,
        lightingEnabled,
        fogEnabled,
        globalIllumination,
        explorationEnabled,
      };
      const data: UpdateMapRequest = changedFields(opened.current, current);
      if (spiritTouched.current) data.spiritLayerUrl = spiritAssetId ?? null;
      if (nightTouched.current) data.nightImageUrl = nightAssetId ?? null;
      const updatedMap = await mapService.updateMap(campaignId, map.id, data);
      onUpdated(updatedMap);
      onClose();
    } catch (err: unknown) {
      setError(
        (err as { response?: { data?: { message?: string } } }).response?.data?.message ||
          'Failed to update map. Please try again.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  // URL for the preview canvas — derived from the selected asset ID
  const previewImageUrl = mapAssetId ? api.getAssetUrl(mapAssetId, 'maps') : null;

  if (!isOpen) return null;

  // Cancel and the submit button, in the Modal's footer under the scrolling body.
  const footer = (
    <>
      <Button
        type="button"
        onClick={onClose}
        variant="secondary"
        disabled={isSubmitting}
      >
        Cancel
      </Button>
      <Button
        type="button"
        onClick={handleSubmit}
        disabled={!canSubmit}
        className="flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
      >
        {isSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
        Save Changes
      </Button>
    </>
  );

  return (
    <Modal open={isOpen} onClose={handleClose} title="Edit scene" icon={MapPin} size="xl" closeDisabled={isSubmitting} fitViewport footer={aligning ? undefined : footer}>
            {aligning && previewImageUrl && (
              <GridAlign
                imageUrl={previewImageUrl}
                gridType={gridType}
                cellsAcross={cellsAcross}
                onApply={applyAligned}
                onCancel={() => setAligning(false)}
              />
            )}
            {/* Body: it scrolls, between the header and the Modal's footer */}
            <div className={aligning ? 'hidden' : 'flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-6'}>
              <p className="text-xs text-ink-muted -mt-4 truncate">{map.name}</p>
              {error && (
                <div role="alert" className="p-3 bg-danger/10 border border-danger/20 rounded-lg text-danger-ink text-sm">
                  {error}
                </div>
              )}

              <AssetPicker
                label="Map Image"
                required
                type={AssetType.MAP}
                allowUpload={false}
                searchPlaceholder="Search maps..."
                emptyMessage="No map assets found. Upload a map image in the Asset Library first."
                selectedAssetId={mapAssetId}
                onSelect={handleMapAssetSelect}
              />

              <AssetPicker
                label="Spirit Layer Image (optional)"
                type={AssetType.MAP}
                allowUpload={false}
                searchPlaceholder="Search maps..."
                emptyMessage="No map assets found. Upload a map image in the Asset Library first."
                selectedAssetId={spiritAssetId}
                onSelect={handleSpiritAssetSelect}
              />

              <div>
                <AssetPicker
                  label="Night Picture (optional)"
                  type={AssetType.MAP}
                  allowUpload={false}
                  searchPlaceholder="Search maps..."
                  emptyMessage="No map assets found. Upload a map image in the Asset Library first."
                  selectedAssetId={nightAssetId}
                  onSelect={(asset) => { nightTouched.current = true; setNightAssetId(asset?.id ?? null); }}
                />
                <p className="mt-1 text-xs text-ink-muted">Shown instead of the map image while the time of day is a night period. It must be exactly as many pixels wide and high as the map image.</p>
              </div>

              <div>
                <label className="block text-sm font-medium text-stone-gray mb-1">
                  Map Name <span className="text-danger-ink">*</span>
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Map name..."
                  className="input-field"
                  maxLength={100}
                />
              </div>

              {/* Two-column section: controls (left) + grid preview (right) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 items-start">

                {/* ── Left: Dimensions + Grid Settings ── */}
                <div className="space-y-6">

                  {/* Map Dimensions */}
                  <div>
                    <label className="block text-sm font-medium text-stone-gray mb-3">
                      Map Dimensions
                    </label>
                    <div className="space-y-3">
                      <MapDimensionField
                        label="Width (grid squares)"
                        value={width}
                        onChange={setWidth}
                        min={MAP_LIMITS.minSide}
                        max={MAP_LIMITS.maxSide}
                      />
                      <MapDimensionField
                        label="Height (grid squares)"
                        value={height}
                        onChange={setHeight}
                        min={MAP_LIMITS.minSide}
                        max={MAP_LIMITS.maxSide}
                      />
                      <MapDimensionField
                        label="Grid Size (px/square)"
                        value={gridSize}
                        onChange={changeGridSize}
                        min={MAP_LIMITS.minGridSize}
                        max={MAP_LIMITS.maxGridSize}
                        decimals
                      />
                    </div>
                    <p className="text-xs text-stone-gray mt-2">
                      Canvas will be {Math.round(width * gridSize)}×{Math.round(height * gridSize)}px
                    </p>
                  </div>

                  {/* Grid Settings */}
                  <div ref={gridSection} className="border border-moss-green/20 rounded-lg p-4 space-y-4 bg-moss-green/5">
                    <h3 className="text-sm font-medium text-brand-ink">Grid Settings</h3>

                    <div>
                      <Button type="button" variant="secondary" className="w-full" disabled={!previewImageUrl} onClick={() => setAligning(true)}>
                        <span className="[text-box:trim-both_cap_alphabetic]">Align on map</span>
                      </Button>
                      <p className="text-xs text-stone-gray mt-1">Tap two cell centres on the picture to match a grid printed on it. Needed when the squares or hexes do not fit a whole number across.</p>
                    </div>

                    <MapGridShapeFields
                      gridType={gridType}
                      onGridType={setGridType}
                      offsetX={gridOffsetX}
                      offsetY={gridOffsetY}
                      onOffsetX={setGridOffsetX}
                      onOffsetY={setGridOffsetY}
                    />

                    <div>
                      <ChoiceSegments
                        label="Map has its own grid"
                        value={gridLinesHidden ? 'on' : 'off'}
                        onChange={(v) => setGridLinesHidden(v === 'on')}
                        options={[['off', 'No'], ['on', 'Yes']]}
                        describedBy="grid-lines-note-edit"
                      />
                      <p id="grid-lines-note-edit" className="text-xs text-stone-gray mt-1">
                        Yes hides the drawn grid lines for everyone. Snapping, measuring and fog keep using the grid.
                      </p>
                    </div>

                    {/* Grid Scale */}
                    <div>
                      <label className="block text-xs font-medium text-stone-gray mb-2">Grid Scale</label>
                      <div className="flex gap-2 items-center">
                        <div role="group" aria-label="Grid Scale" className={`grid flex-1 grid-cols-3 ${SEGMENT_TRACK}`}>
                          {(['5', '10', 'custom'] as const).map((v) => (
                            <button
                              key={v}
                              type="button"
                              aria-pressed={feetPreset === v}
                              onClick={() => setFeetPreset(v)}
                              className={`${SEGMENT_BUTTON} ${feetPreset === v ? SEGMENT_ON : SEGMENT_OFF}`}
                            >
                              {v === 'custom' ? 'Custom' : `${v} ft`}
                            </button>
                          ))}
                        </div>
                        {feetPreset === 'custom' && (
                          <input
                            type="number"
                            value={feetCustom}
                            onChange={(e) => setFeetCustom(feetPerSquareWithinLimits(e.target.value))}
                            min={MAP_LIMITS.minFeetPerSquare}
                            max={MAP_LIMITS.maxFeetPerSquare}
                            className="input-field w-20"
                            placeholder="ft"
                          />
                        )}
                      </div>
                      <p className="text-xs text-stone-gray mt-1">How many feet each grid square represents.</p>
                    </div>

                    {/* Diagonal Movement: hexes have no diagonals */}
                    {gridType === 'square' && (
                    <div>
                      <label className="block text-xs font-medium text-stone-gray mb-2">Diagonal Movement</label>
                      <div className="space-y-2">
                        <label className="touch-target flex items-start gap-3 cursor-pointer group group/mark">
                          <input
                            type="radio"
                            name="diagonalRule-edit"
                            value="flat"
                            checked={diagonalRule === 'flat'}
                            onChange={() => setDiagonalRule('flat')}
                            className="sr-only"
                          />
                          <span aria-hidden="true" className={`mt-0.5 ${RADIO_MARK}`} />
                          <div className="flex-1">
                            <span className="text-sm text-stone-gray group-hover:text-brand-ink transition-colors">
                              Flat — every square costs the same
                            </span>
                            <p className="text-xs text-stone-gray">{GAME_SYSTEM_SHORT_LABELS[GameSystem.FIFTH_EDITION]} default</p>
                          </div>
                        </label>
                        <label className="touch-target flex items-start gap-3 cursor-pointer group group/mark">
                          <input
                            type="radio"
                            name="diagonalRule-edit"
                            value="alternating"
                            checked={diagonalRule === 'alternating'}
                            onChange={() => setDiagonalRule('alternating')}
                            className="sr-only"
                          />
                          <span aria-hidden="true" className={`mt-0.5 ${RADIO_MARK}`} />
                          <div className="flex-1">
                            {/* At the Grid Scale chosen: 10/20/10/20 ft on 10 ft squares. */}
                            <span className="text-sm text-stone-gray group-hover:text-brand-ink transition-colors">
                              Alternating — {diagonalStepCosts(feetPerSquare, 'alternating').join('/')} ft diagonals
                            </span>
                            <p className="text-xs text-stone-gray">{GAME_SYSTEM_SHORT_LABELS[GameSystem.FANTASY_D20]} default</p>
                          </div>
                        </label>
                      </div>
                    </div>
                    )}

                    {/* Tokens snap to grid: a hex map always snaps */}
                    <div>
                      <ChoiceSegments
                        label="Tokens snap to grid"
                        value={gridType !== 'square' || snapTokens ? 'on' : 'off'}
                        disabled={gridType !== 'square'}
                        onChange={(v) => setSnapTokens(v === 'on')}
                        options={[['off', 'Off'], ['on', 'On']]}
                        describedBy="snap-tokens-note-edit"
                      />
                      <p id="snap-tokens-note-edit" className="text-xs text-stone-gray mt-1">
                        {gridType !== 'square'
                          ? 'A hex map always snaps: every token stands on one hex.'
                          : 'Off, anyone can stop a token between squares. On, tokens stand on whole squares; the GM can still place one freely by holding Alt.'}
                      </p>
                    </div>
                    {notice && (
                      <p role="status" className="text-xs text-warning-ink" data-testid="grid-change-notice">{notice}</p>
                    )}
                  </div>
                </div>

                {/* ── Right: Grid Preview + Zoom ── */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <label className="block text-sm font-medium text-stone-gray">Grid Preview</label>
                    <div className="flex items-center gap-2">
                      {isDetecting && (
                        <span className="flex items-center gap-1 text-xs text-stone-gray">
                          <Loader2 className="w-3 h-3 animate-spin" />
                          Analysing…
                        </span>
                      )}
                      <span className="text-xs text-stone-gray tabular-nums">{previewZoom.toFixed(2)}×</span>
                    </div>
                  </div>

                  <MapGridPreview
                    imageUrl={previewImageUrl}
                    width={width}
                    height={height}
                    gridSize={gridSize}
                    zoom={previewZoom}
                    gridType={gridType}
                    gridOffsetX={gridOffsetX}
                    gridOffsetY={gridOffsetY}
                    pictureWidth={pictureWidth}
                    pictureHeight={pictureHeight}
                  />

                  {/* Zoom control */}
                  <div className="flex items-center gap-2">
                    <ZoomOut className="w-4 h-4 text-stone-gray shrink-0" />
                    <input
                      type="range"
                      min="0.1"
                      max="4"
                      step="0.05"
                      value={previewZoom}
                      onChange={(e) => setPreviewZoom(parseFloat(e.target.value))}
                      className="flex-1 pointer-coarse:h-11 accent-moss-green cursor-pointer"
                      aria-label="Preview zoom level"
                    />
                    <ZoomIn className="w-4 h-4 text-stone-gray shrink-0" />
                  </div>

                  {/* Auto-detect suggestion banner — only shown when image is changed */}
                  {detectedGrid && gridType === 'square' && (
                    <div className="flex items-start gap-2 p-2.5 bg-warning/10 border border-warning/30 rounded-lg">
                      <Sparkles className="w-4 h-4 text-warning-ink shrink-0 mt-0.5" />
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-medium text-warning-ink">Grid detected</p>
                        <p className="text-xs text-warning-ink mt-0.5">
                          {detectedGrid.width}×{detectedGrid.height} squares · {detectedGrid.gridSize}px/sq
                          {(detectedGrid.offsetX > 0 || detectedGrid.offsetY > 0) && (
                            <> · lines start {detectedGrid.offsetX}, {detectedGrid.offsetY}px in</>
                          )}
                          <span className="text-warning-ink ml-1">
                            ({Math.round(detectedGrid.confidence * 100)}% confidence)
                          </span>
                        </p>
                      </div>
                      <div className="flex gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={applyDetectedGrid}
                          className="text-xs px-2 py-1 bg-warning/15 border border-warning/30 text-warning-ink rounded-sm hover:bg-warning/25 transition-colors"
                        >
                          Apply
                        </button>
                        <button
                          type="button"
                          onClick={() => setDetectedGrid(null)}
                          className="text-xs px-2 py-1 text-warning-ink hover:text-warning-ink transition-colors"
                          aria-label="Dismiss suggestion"
                        >
                          ✕
                        </button>
                      </div>
                    </div>
                  )}

                  <p className="text-xs text-stone-gray text-center leading-relaxed">
                    Zoom in to verify the grid aligns<br />with the lines on your map image.
                  </p>
                </div>
              </div>

              {/* Lighting and fog: their own section under the grid and its
                  preview, so the preview stays beside the grid's settings. */}
              <div role="group" aria-labelledby="edit-map-lighting-fog" className="border-t border-stone-gray/20 pt-4 space-y-1">
                <h3 id="edit-map-lighting-fog" className="text-sm font-medium text-brand-ink">Lighting and Fog</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6">
                  <div>
                    {/* Dynamic Lighting */}
                    <div className="py-2">
                      <ChoiceSegments
                        label="Dynamic lighting"
                        value={lightingEnabled ? 'on' : 'off'}
                        onChange={(v) => setLightingEnabled(v === 'on')}
                        options={[['off', 'Off'], ['on', 'On']]}
                        describedBy="edit-map-lighting-help"
                      />
                      <p id="edit-map-lighting-help" className="text-xs text-stone-gray mt-1">Raycasting visibility — players only see what their tokens can see through walls</p>
                    </div>
                    {/* Global light */}
                    <div className="py-2">
                      <ChoiceSegments
                        label="Global light"
                        value={globalIllumination ? 'on' : 'off'}
                        disabled={!lightingEnabled}
                        onChange={(v) => setGlobalIllumination(v === 'on')}
                        options={[['off', 'Off'], ['on', 'On']]}
                        describedBy="edit-map-global-light-help"
                      />
                      <p id="edit-map-global-light-help" className="text-xs text-stone-gray mt-1">Everything in line of sight is lit. Off, lights and darkvision matter</p>
                      {lightingEnabled && lightsDecideBy && (
                        <p className="text-xs text-stone-gray mt-1">Off while {lightsDecideBy.charAt(0).toUpperCase() + lightsDecideBy.slice(1)} is active: lights decide. This setting applies again after it.</p>
                      )}
                    </div>
                    {/* Explored memory */}
                    <div className="py-2">
                      <ChoiceSegments
                        label="Remember explored areas"
                        value={explorationEnabled ? 'on' : 'off'}
                        disabled={!lightingEnabled}
                        onChange={(v) => setExplorationEnabled(v === 'on')}
                        options={[['off', 'Off'], ['on', 'On']]}
                        describedBy="edit-map-explored-help"
                      />
                      <p id="edit-map-explored-help" className="text-xs text-stone-gray mt-1">Places a player has seen stay on their map, greyed, until they see them again</p>
                    </div>
                  </div>
                  <div>
                    {/* Fog of War */}
                    <div className="py-2">
                      <ChoiceSegments
                        label="Fog of war"
                        value={fogEnabled ? 'on' : 'off'}
                        onChange={(v) => setFogEnabled(v === 'on')}
                        options={[['off', 'Off'], ['on', 'On']]}
                        describedBy="edit-map-fog-help"
                      />
                      <p id="edit-map-fog-help" className="text-xs text-stone-gray mt-1">Cover the map and reveal it by hand from the Fog panel. Off, players see the whole map (dynamic lighting still applies)</p>
                    </div>
                  </div>
                </div>
              </div>
            </div>

    </Modal>
  );
}
