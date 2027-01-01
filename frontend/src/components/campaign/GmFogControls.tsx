/**
 * GmFogControls
 * GM tools' Fog tab.
 * Carries the per-map switch: with fog on, the GM reveals or hides regions
 * by dragging a box over the map (the selection snaps to whole grid squares)
 * plus bulk reveal/hide actions; with fog off the panel says so and offers
 * nothing that would change what players see.
 */

import type { FogShape } from '@/components/campaign/map/tools/useFogTool';
import { useCoarsePointer } from '@/hooks/useMediaQuery';
import { BlockRow, BlockRows, Hint } from '@/components/ui/Block';
import { OnOff } from '@/components/ui/SettingsBlocks';
import { ButtonRow, CardButton, CardMore, GroupHeading, Seg, type SegOption } from './map/cardParts';

export type FogToolMode = 'fog-reveal' | 'fog-hide' | null;

interface GmFogControlsProps {
  fogMode: FogToolMode;
  onFogModeChange: (mode: FogToolMode) => void;
  /** Mistwarden: the shape a drag makes, and the brush's radius in squares. */
  fogShape?: FogShape;
  onFogShapeChange?: (shape: FogShape) => void;
  brushSquares?: number;
  onBrushSquaresChange?: (squares: number) => void;
  onRevealAll: () => void;
  onHideAll: () => void;
  /** Whether manual fog applies on this map. */
  fogEnabled: boolean;
  /** The GM ticked or unticked "Fog of war on this map". */
  onFogEnabledChange: (enabled: boolean) => void;
  /**
   * Forget what every player has seen of this map. Absent when the map has
   * no explored memory to forget (lighting off, or the setting off).
   */
  onResetExploration?: () => void;
  /** Mistwarden: take back or redo this page's last fog step (map/fogHistory.ts). */
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
}

const SHAPES: SegOption<FogShape>[] = [
  { value: 'box', label: 'Box' },
  { value: 'brush', label: 'Brush' },
  { value: 'lasso', label: 'Lasso' },
];
/** The brush's radius in squares. */
const BRUSH_SIZES: SegOption<number>[] = [
  { value: 0.5, label: 'Small' },
  { value: 1, label: 'Medium' },
  { value: 2, label: 'Large' },
];
const MODES: SegOption<'fog-reveal' | 'fog-hide'>[] = [
  { value: 'fog-reveal', label: 'Reveal' },
  { value: 'fog-hide', label: 'Hide' },
];

/** GM tools' Fog tab (the card's body; MapCanvas puts the armed tool down when the tab or card closes). */
export default function GmFogControls({
  fogMode,
  onFogModeChange,
  fogShape = 'box',
  onFogShapeChange,
  brushSquares = 1,
  onBrushSquaresChange,
  onRevealAll,
  onHideAll,
  fogEnabled,
  onFogEnabledChange,
  onResetExploration,
  canUndo = false,
  canRedo = false,
  onUndo,
  onRedo,
}: GmFogControlsProps) {
  const coarse = useCoarsePointer();
  const verb = fogMode === 'fog-reveal' ? 'reveal' : 'hide';

  return (
    <>
      <GroupHeading>For everyone on this scene</GroupHeading>
      {/* A settings row as Terrain's (terrain mock 5); off, its line says what players see, and that the reveals are kept. */}
      <BlockRows>
        <BlockRow label="Fog" hint={fogEnabled ? 'Players see only what is revealed.' : 'Off. Players see the whole map, lighting still applies. What you revealed is kept.'}>
          {/* Off puts an armed tool down first: a reveal box dragged with fog off would change nothing players can see. */}
          <OnOff
            label="Fog"
            checked={fogEnabled}
            onChange={(next) => {
              if (!next) onFogModeChange(null);
              onFogEnabledChange(next);
            }}
          />
        </BlockRow>
      </BlockRows>

      {fogEnabled && (<>
        {/* Disarm: a press on the chosen mode again. */}
        <Seg label="Mode" options={MODES} value={fogMode} onChange={onFogModeChange} deselect />
        {onFogShapeChange && <Seg label="Shape" options={SHAPES} value={fogShape} onChange={(v) => v && onFogShapeChange(v)} />}
        {onBrushSquaresChange && fogShape === 'brush' && (
          <Seg label="Brush size" options={BRUSH_SIZES} value={brushSquares} onChange={(v) => v !== null && onBrushSquaresChange(v)} />
        )}
        {fogMode && (
          <Hint>
            {fogShape === 'brush'
              ? <>Paint over the map to {verb} what the brush touches.</>
              : fogShape === 'lasso'
                ? <>Draw round an area. Letting go {fogMode === 'fog-reveal' ? 'reveals' : 'hides'} what is inside.</>
                : <>Drag a box over the map. The selection snaps to whole squares. Tap a single square to {verb} just that one.</>}
            {!coarse && ' Esc or right-drag cancels.'}
          </Hint>
        )}
      </>)}

      {/* Undo | Redo, and behind "...": the whole map at once, and what players remember of it. */}
      <ButtonRow
        more={<CardMore actions={[
          ...(fogEnabled ? [
            { id: 'reveal', label: 'Reveal all', ask: 'Press again to reveal all.', run: onRevealAll },
            { id: 'hide', label: 'Hide all', ask: 'Press again to hide all.', run: onHideAll },
          ] : []),
          // Explored memory is separate from fog: it is what players' own vision has uncovered on a lit map, and only the DM can forget it.
          ...(onResetExploration ? [{ id: 'reset', label: 'Reset explored areas', ask: 'Press again to reset explored areas.', run: onResetExploration }] : []),
        ]} />}
      >
        {fogEnabled && (onUndo || onRedo) && (<>
          <CardButton onClick={() => onUndo?.()} disabled={!canUndo} title="Undo your last fog change (Ctrl+Z).">Undo</CardButton>
          <CardButton onClick={() => onRedo?.()} disabled={!canRedo} title="Redo your fog change (Ctrl+Shift+Z or Ctrl+Y).">Redo</CardButton>
        </>)}
      </ButtonRow>
    </>
  );
}
