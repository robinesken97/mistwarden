// ============================================
// CreateMapModal Component
// Modal for GMs to create a new campaign map: from a picture, or drawn in
// CozyVTT (Draw a map), which starts as a blank picture of the size and
// colour chosen (map/paint/drawnMapSize.ts)
// ============================================

import { useState, useEffect, useCallback } from 'react';
import { MapPin, Loader2, ZoomIn, ZoomOut, Sparkles } from 'lucide-react';
import { api } from '@/services/api';
import mapService from '@/services/map.service';
import type { Asset, CampaignMap, CreateMapRequest } from '@/types';
import { AssetType, GameSystem } from '@/types';
import { GAME_SYSTEM_SHORT_LABELS } from '@/constants/game-systems';
import AssetPicker from '@/components/assets/AssetPicker';
import { detectMapGrid, type GridDetectionResult } from '@/utils/detectMapGrid';
import { MAP_LIMITS } from '@/constants/mapLimits';
import { detectedGridForMap, feetPerSquareWithinLimits } from '@/utils/mapSize';
import { diagonalStepCosts } from '@/utils/geometry';
import { Button, Modal } from '@/components/ui';
import { apiErrorMessage, errorSummary } from '@/utils/errors';
import { DRAWN_MAP_BACKGROUND, DRAWN_MAP_GRID_SIZE, drawnPictureSize, drawnSizeNote } from './map/paint/drawnMapSize';
import { blankPicture, pictureToPng, releaseCanvas } from './map/paint/blankPicture';
import { PAINT_COLOURS, pickedColour } from './map/paint/paintColours';
import { DrawnPictureRefused, uploadDrawnPicture } from '@/services/drawnPicture';
import MapGridPreview from './MapGridPreview';
import GridAlign, { type AlignResult } from './GridAlign';
import MapDimensionField from './MapDimensionField';
import ChoiceSegments, { SEGMENT_BUTTON, SEGMENT_OFF, SEGMENT_ON, SEGMENT_TRACK } from '@/components/ui/ChoiceSegments';
import MapGridShapeFields from './MapGridShapeFields';
import { RADIO_MARK } from '@/components/ui/CheckChip';
import type { GridType } from '@/utils/tokenCentre';

interface CreateMapModalProps {
  isOpen: boolean;
  campaignId: string;
  onClose: () => void;
  /** The map made, and for a drawn map the picture uploaded for it. */
  onCreated: (map: CampaignMap, drawnPicture?: Asset) => void;
  /** Chosen before it opened (the Scenes panel's Blank scene or From a map picture): no choice between the two inside. */
  start?: 'picture' | 'drawing';
}

/** What a browser that made no PNG of the blank picture is told. */
const NO_PICTURE_MADE = "This browser could not make the map's picture. Choose fewer squares and try again.";

const count = (n: number) => n.toLocaleString('en-US');

// ============================================
// CreateMapModal
// ============================================

export default function CreateMapModal({
  isOpen,
  campaignId,
  onClose,
  onCreated,
  start,
}: CreateMapModalProps) {
  // From a picture, or drawn in CozyVTT.
  const [making, setMaking] = useState<'picture' | 'drawing'>(start ?? 'picture');
  const drawing = making === 'drawing';
  // A drawn map's pixels per square and colour.
  const [detail, setDetail] = useState(DRAWN_MAP_GRID_SIZE);
  const [background, setBackground] = useState(DRAWN_MAP_BACKGROUND);

  // Asset selection
  const [mapAssetId, setMapAssetId] = useState<string | null>(null);
  const [spiritAssetId, setSpiritAssetId] = useState<string | null>(null);
  const [nightAssetId, setNightAssetId] = useState<string | null>(null);

  // Map metadata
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

  // Preview zoom (1 = fit-to-preview, higher zooms in)
  const [previewZoom, setPreviewZoom] = useState(1);

  // Auto-detected grid suggestion
  const [detectedGrid, setDetectedGrid] = useState<GridDetectionResult | null>(null);
  const [isDetecting, setIsDetecting] = useState(false);

  const feetPerSquare = feetPreset === 'custom' ? feetCustom : parseInt(feetPreset);
  // A drawn map has squares.
  const squareGrid = drawing || gridType === 'square';

  // Submit state
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Reset all state when the modal closes
  useEffect(() => {
    if (!isOpen) {
      setMaking(start ?? 'picture');
      setDetail(DRAWN_MAP_GRID_SIZE);
      setBackground(DRAWN_MAP_BACKGROUND);
      setMapAssetId(null);
      setSpiritAssetId(null);
      setNightAssetId(null);
      setName('');
      setWidth(20);
      setHeight(20);
      setGridSize(50);
      setGridType('square');
      setGridOffsetX(0);
      setGridOffsetY(0);
      setPictureWidth(null);
      setPictureHeight(null);
      setGridLinesHidden(false);
      setAligning(false);
      setFeetPreset('5');
      setFeetCustom(5);
      setDiagonalRule('flat');
      setSnapTokens(true);
      setPreviewZoom(1);
      setDetectedGrid(null);
      setIsDetecting(false);
      setError(null);
    }
  }, [isOpen, start]);

  // When the map image changes, attempt to auto-detect the grid
  useEffect(() => {
    if (!mapAssetId) {
      setDetectedGrid(null);
      return;
    }
    let cancelled = false;
    setIsDetecting(true);
    setDetectedGrid(null);
    detectMapGrid(api.getAssetUrl(mapAssetId, 'maps'))
      .then((result) => {
        if (!cancelled) setDetectedGrid(result);
      })
      .catch(() => { /* detection failure is non-fatal */ })
      .finally(() => { if (!cancelled) setIsDetecting(false); });
    return () => { cancelled = true; };
  }, [mapAssetId]);

  const handleMapAssetSelect = (asset: Asset | null) => {
    setMapAssetId(asset?.id ?? null);
    setPictureWidth(null); // a size laid on the old picture is not the new one's
    setPictureHeight(null);
    setPreviewZoom(1); // reset zoom when switching images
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

  const applyDetectedGrid = () => {
    if (!detectedGrid) return;
    // A grid detected on the picture fits it whole squares: stretched across the frame, not at a size of its own.
    setPictureWidth(null);
    setPictureHeight(null);
    const fitted = detectedGridForMap(detectedGrid);
    setWidth(fitted.width);
    setHeight(fitted.height);
    setGridSize(fitted.gridSize);
    setGridOffsetX(fitted.gridOffsetX);
    setGridOffsetY(fitted.gridOffsetY);
    setDetectedGrid(null); // dismiss banner after applying
  };

  const handleSpiritAssetSelect = (asset: Asset | null) => {
    setSpiritAssetId(asset?.id ?? null);
  };

  // The picture a drawn map is made with, and what the window says of it.
  const drawnSize = drawnPictureSize(width, height, detail);
  const drawnNote = drawnSizeNote(drawnSize);

  const canSubmit = (drawing ? drawnSize.fits : !!mapAssetId) && name.trim().length > 0 && !isSubmitting;

  const handleClose = useCallback(() => onClose(), [onClose]);

  /**
   * Draw a map: make the blank picture, upload it into the campaign's
   * library tagged DRAWN_MAP_TAG, then create the map at the pixels per square
   * it is painted at. The picture is one pixel a square, which the map
   * stretches over its grid: one the painted size would be made, sent and
   * decoded for nothing until something is painted, and Paint makes its
   * own at the map's size. A map the server refuses takes its picture with
   * it.
   */
  const handleDraw = async () => {
    if (!canSubmit || !drawnSize.fits) return;
    setIsSubmitting(true);
    setError(null);
    let uploaded: Asset | null = null;
    try {
      const canvas = blankPicture(width, height, background);
      const png = canvas ? await pictureToPng(canvas) : null;
      if (canvas) releaseCanvas(canvas);
      if (!png) {
        setError(NO_PICTURE_MADE);
        return;
      }
      uploaded = await uploadDrawnPicture(png, campaignId);
      const map = await mapService.createMap(campaignId, {
        name: name.trim(),
        imageUrl: uploaded.id,
        width,
        height,
        gridSize: drawnSize.pixelsPerSquare,
        feetPerSquare,
        diagonalRule,
        snapTokens,
        drawnBackground: background,
      });
      onCreated(map, uploaded);
      onClose();
    } catch (err: unknown) {
      if (uploaded) {
        const left = uploaded.id;
        // Without force: a picture something else has come to use stays.
        void api.deleteAsset(left).catch((cleanup: unknown) => {
          console.warn('[CreateMapModal] Could not delete the picture of a map not made:', errorSummary(cleanup));
        });
      }
      setError(err instanceof DrawnPictureRefused ? err.message : apiErrorMessage(err) || 'Failed to create map. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmit = async () => {
    if (drawing) {
      await handleDraw();
      return;
    }
    if (!canSubmit || !mapAssetId) return;
    setIsSubmitting(true);
    setError(null);

    try {
      const data: CreateMapRequest = {
        name: name.trim(),
        imageUrl: mapAssetId,
        width,
        height,
        gridSize,
        gridType,
        gridOffsetX,
        gridOffsetY,
        ...(pictureWidth !== null && pictureHeight !== null ? { pictureWidth, pictureHeight } : {}),
        ...(gridLinesHidden ? { gridLinesHidden } : {}),
        feetPerSquare,
        diagonalRule,
        // A hex map always snaps; the server keeps it so whatever is sent.
        snapTokens: gridType === 'square' ? snapTokens : true,
        ...(spiritAssetId ? { spiritLayerUrl: spiritAssetId } : {}),
        ...(nightAssetId ? { nightImageUrl: nightAssetId } : {}),
      };
      const map = await mapService.createMap(campaignId, data);
      onCreated(map);
      onClose();
    } catch (err: unknown) {
      setError(
        (err as { response?: { data?: { message?: string } } }).response?.data?.message ||
          'Failed to create map. Please try again.'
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
        Create scene
      </Button>
    </>
  );

  return (
    <Modal open={isOpen} onClose={handleClose} title={start === 'drawing' ? 'Blank scene' : 'Create scene'} icon={MapPin} size="xl" closeDisabled={isSubmitting} fitViewport footer={aligning ? undefined : footer}>
            {aligning && previewImageUrl && (
              <GridAlign
                imageUrl={previewImageUrl}
                gridType={gridType}
                cellsAcross={pictureWidth !== null && gridSize > 0 ? pictureWidth / gridSize : width}
                onApply={applyAligned}
                onCancel={() => setAligning(false)}
              />
            )}
            {/* Body: it scrolls, between the header and the Modal's footer */}
            <div className={aligning ? 'hidden' : 'flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-6'}>
              {/* Error */}
              {error && (
                <div role="alert" className="p-3 bg-danger/10 border border-danger/20 rounded-lg text-danger-ink text-sm">
                  {error}
                </div>
              )}

              {/* A picture, or a map drawn here, unless chosen before. */}
              {!start && <div role="group" aria-label="How to make the map" className={`grid grid-cols-2 ${SEGMENT_TRACK}`}>
                {([['picture', 'Use a picture'], ['drawing', 'Draw a map']] as const).map(([way, label]) => (
                  <button
                    key={way}
                    type="button"
                    aria-pressed={making === way}
                    onClick={() => setMaking(way)}
                    className={`${SEGMENT_BUTTON} ${making === way ? SEGMENT_ON : SEGMENT_OFF}`}
                  >
                    {label}
                  </button>
                ))}
              </div>}

              {/* Map Image. Upload New offers the GM's personal library,
                  selected at first, or the campaign's. Either way players
                  see the picture only once a map using it is on screen; a
                  campaign picture stays with the table if the GM leaves. */}
              {!drawing && (<>
              <AssetPicker
                label="Map Image"
                required
                type={AssetType.MAP}
                searchPlaceholder="Search maps..."
                emptyMessage="No map assets found. Upload a map image to get started."
                selectedAssetId={mapAssetId}
                onSelect={handleMapAssetSelect}
                campaignOption={campaignId}
              />

              {/* Spirit Layer, uploaded the same way */}
              <AssetPicker
                label="Spirit Layer Image (optional)"
                type={AssetType.MAP}
                searchPlaceholder="Search maps..."
                emptyMessage="No map assets found. Upload a map image to get started."
                selectedAssetId={spiritAssetId}
                onSelect={handleSpiritAssetSelect}
                campaignOption={campaignId}
              />

              {/* Night picture, uploaded the same way */}
              <div>
                <AssetPicker
                  label="Night Picture (optional)"
                  type={AssetType.MAP}
                  searchPlaceholder="Search maps..."
                  emptyMessage="No map assets found. Upload a map image to get started."
                  selectedAssetId={nightAssetId}
                  onSelect={(asset) => setNightAssetId(asset?.id ?? null)}
                  campaignOption={campaignId}
                />
                <p className="mt-1 text-xs text-ink-muted">Shown instead of the map image while the time of day is a night period. It must be exactly as many pixels wide and high as the map image.</p>
              </div>
              </>)}

              {/* Map Name */}
              <div>
                <label className="block text-sm font-medium text-stone-gray mb-1">
                  Map Name <span className="text-danger-ink">*</span>
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Tavern Interior, World Map..."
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
                      {drawing ? (
                        <MapDimensionField
                          label="Detail (pixels per square)"
                          value={detail}
                          onChange={setDetail}
                          min={MAP_LIMITS.minGridSize}
                          max={MAP_LIMITS.maxGridSize}
                        />
                      ) : (
                        <MapDimensionField
                          label="Grid Size (px/square)"
                          value={gridSize}
                          onChange={changeGridSize}
                          min={MAP_LIMITS.minGridSize}
                          max={MAP_LIMITS.maxGridSize}
                          decimals
                        />
                      )}
                    </div>
                    {drawing ? (
                      <>
                        {drawnSize.fits && (
                          <p className="text-xs text-stone-gray mt-2">
                            It is painted at {count(drawnSize.width)} × {count(drawnSize.height)} px.
                          </p>
                        )}
                        {drawnNote && (
                          <p className={`text-xs mt-1 ${drawnSize.fits ? 'text-info-ink' : 'text-danger-ink'}`}>{drawnNote}</p>
                        )}
                      </>
                    ) : (
                      <p className="text-xs text-stone-gray mt-2">
                        Canvas will be {Math.round(width * gridSize)}×{Math.round(height * gridSize)}px
                      </p>
                    )}
                  </div>

                  {/* A drawn map's colour, which the eraser paints too. */}
                  {drawing && (
                    <div>
                      <span className="block text-sm font-medium text-stone-gray mb-2">Background colour</span>
                      <div className="flex flex-wrap gap-2">
                        {PAINT_COLOURS.map((colour) => (
                          <button
                            key={colour.value}
                            type="button"
                            aria-label={colour.name}
                            aria-pressed={background === colour.value}
                            title={colour.name}
                            onClick={() => setBackground(colour.value)}
                            className="touch-target inline-flex items-center justify-center w-7 h-7"
                          >
                            <span
                              className={`block w-6 h-6 rounded-full border-2 ${background === colour.value ? 'border-brand scale-110' : 'border-stone-gray/40'}`}
                              style={{ backgroundColor: colour.value }}
                            />
                          </button>
                        ))}
                        <label
                          className={`touch-target inline-flex items-center justify-center w-7 h-7 rounded-full ${PAINT_COLOURS.some((c) => c.value === background) ? '' : 'ring-2 ring-brand'}`}
                          title="Another colour"
                        >
                          <input
                            type="color"
                            aria-label="Another colour"
                            value={background}
                            onChange={(e) => {
                              const colour = pickedColour(e.target.value);
                              if (colour) setBackground(colour);
                            }}
                            className="w-6 h-6 cursor-pointer border-0 bg-transparent p-0"
                          />
                        </label>
                      </div>
                    </div>
                  )}

                  {/* Grid Settings */}
                  <div className="border border-moss-green/20 rounded-lg p-4 space-y-4 bg-moss-green/5">
                    <h3 className="text-sm font-medium text-brand-ink">Grid Settings</h3>

                    {/* A drawn map is painted on its own squares, so only a picture's grid has a type and offset. */}
                    {!drawing && (
                      <div>
                        <Button type="button" variant="secondary" className="w-full" disabled={!previewImageUrl} onClick={() => setAligning(true)}>
                          <span className="[text-box:trim-both_cap_alphabetic]">Align on map</span>
                        </Button>
                        <p className="text-xs text-stone-gray mt-1">Tap two cell centres on the picture to match a grid printed on it. Needed when the squares or hexes do not fit a whole number across.</p>
                      </div>
                    )}
                    {!drawing && (
                      <MapGridShapeFields
                        gridType={gridType}
                        onGridType={setGridType}
                        offsetX={gridOffsetX}
                        offsetY={gridOffsetY}
                        onOffsetX={setGridOffsetX}
                        onOffsetY={setGridOffsetY}
                      />
                    )}

                    {!drawing && (
                      <div>
                        <ChoiceSegments
                          label="Map has its own grid"
                          value={gridLinesHidden ? 'on' : 'off'}
                          onChange={(v) => setGridLinesHidden(v === 'on')}
                          options={[['off', 'No'], ['on', 'Yes']]}
                          describedBy="grid-lines-note-create"
                        />
                        <p id="grid-lines-note-create" className="text-xs text-stone-gray mt-1">
                          Yes hides the drawn grid lines for everyone. Snapping, measuring and fog keep using the grid.
                        </p>
                      </div>
                    )}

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
                    {(drawing || gridType === 'square') && (
                    <div>
                      <label className="block text-xs font-medium text-stone-gray mb-2">Diagonal Movement</label>
                      <div className="space-y-2">
                        <label className="touch-target flex items-start gap-3 cursor-pointer group group/mark">
                          <input
                            type="radio"
                            name="diagonalRule-create"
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
                            name="diagonalRule-create"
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
                        value={!squareGrid || snapTokens ? 'on' : 'off'}
                        disabled={!squareGrid}
                        onChange={(v) => setSnapTokens(v === 'on')}
                        options={[['off', 'Off'], ['on', 'On']]}
                        describedBy="snap-tokens-note-create"
                      />
                      <p id="snap-tokens-note-create" className="text-xs text-stone-gray mt-1">
                        {!squareGrid
                          ? 'A hex map always snaps: every token stands on one hex.'
                          : 'Off, anyone can stop a token between squares. On, tokens stand on whole squares; the GM can still place one freely by holding Alt.'}
                      </p>
                    </div>
                  </div>
                </div>

                {/* ── Right: Grid Preview + Zoom, or the drawn map's shape and colour ── */}
                {drawing ? (
                  <div className="space-y-3">
                    <span className="block text-sm font-medium text-stone-gray">Preview</span>
                    <div
                      aria-hidden="true"
                      className="w-full max-h-72 rounded-sm border border-moss-green/30 mx-auto"
                      style={{ aspectRatio: `${width} / ${height}`, backgroundColor: background, maxWidth: `calc(18rem * ${width / height})` }}
                    />
                    <p className="text-xs text-stone-gray text-center leading-relaxed">
                      The map opens on your screen only, with Mapmaker on, while your players stay where they are.
                    </p>
                  </div>
                ) : (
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

                  {/* Auto-detect suggestion banner: detection finds squares only */}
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

                  {!isDetecting && !detectedGrid && mapAssetId && gridType === 'square' && (
                    <p className="text-xs text-stone-gray text-center leading-relaxed">
                      No grid detected automatically.<br />Use the sliders to align manually.
                    </p>
                  )}

                  {!mapAssetId && (
                    <p className="text-xs text-stone-gray text-center leading-relaxed">
                      Zoom in to verify the grid aligns<br />with the lines on your map image.
                    </p>
                  )}
                </div>
                )}
              </div>
            </div>

    </Modal>
  );
}
