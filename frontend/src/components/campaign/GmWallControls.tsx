/**
 * GmWallControls
 * GM tools' Walls tab.
 * Supports wall type selection, snap-to-grid, delete mode,
 * custom wall color, split mode, erase brush, brush paint tool,
 * and inline type picker for selected segments.
 */

import { useEffect, useRef } from 'react';
import { Eraser, Minus, Paintbrush, Pencil, Pentagon, SquareDashedMousePointer } from 'lucide-react';
import type { WallType } from '@/types/walls';
import { lockDcOf, type DoorLock, type DoorLockChange } from '@/utils/doorLocks';
import { BlockRow, BlockRows, Hint } from '@/components/ui/Block';
import { OnOff } from '@/components/ui/SettingsBlocks';
import SceneLighting, { type SceneLightingProps } from './map/SceneLighting';
import { ButtonRow, CardButton, CardMore, CardSelect, ColourGrid, GroupHeading, Seg, Slider, type SegOption } from './map/cardParts';
import { wallSnapFlags, wallSnapOf, type WallSnap } from './map/mapControlItems';

export type WallToolMode = 'wall-draw' | 'wall-select' | 'wall-split' | 'wall-erase' | 'wall-polygon' | 'wall-brush' | null;

export const WALL_PRESET_COLORS = [
  { label: 'Orange (default)', value: '#f97316' },
  { label: 'White', value: '#ffffff' },
  { label: 'Cyan', value: '#22d3ee' },
  { label: 'Red', value: '#ef4444' },
  { label: 'Green', value: '#4ade80' },
];

export interface GmWallControlsProps {
  /** The scene's lighting switches, over the tool. Absent: none. */
  lighting?: SceneLightingProps;
  wallMode: WallToolMode;
  onWallModeChange: (mode: WallToolMode) => void;
  /** Puts the tool down with the line or polygon it began; MapCanvas calls it as the tab or card closes. */
  onCollapse?: () => void;
  wallType: WallType;
  onWallTypeChange: (type: WallType) => void;
  snapToGrid: boolean;
  onSnapToGridChange: (snap: boolean) => void;
  snapToEndpoint: boolean;
  onSnapToEndpointChange: (snap: boolean) => void;
  wallCount: number;
  onClearAll: () => void;
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  wallColor: string;
  onWallColorChange: (color: string) => void;
  selectedSegmentType?: WallType | null;
  onSelectedTypeChange?: (type: WallType) => void;
  /** The lock of the one door the Select tool holds (backend services/doorLocks.ts); null for anything else. */
  selectedDoorLock?: DoorLock | null;
  /** Sets that door's lock: a DC (null takes it off), or whether an Arcane Lock holds it, it is stuck or it is secret. */
  onSelectedDoorLockChange?: (lock: DoorLockChange) => void;
  /** How many walls the Select tool holds, of whatever types. */
  selectedCount?: number;
  onDeleteSelected?: () => void;
  /** A click or a box adds to the selection, as Shift does. */
  addToSelection?: boolean;
  onAddToSelectionChange?: (on: boolean) => void;
  /** A line is being drawn: Done ends it, as a double-click or Esc does. */
  lineInProgress?: boolean;
  onFinishLine?: () => void;
  /** Corners placed of a polygon not yet closed. */
  polygonCorners?: number;
  /** Close the polygon, as a double-click does; Cancel drops it, as Esc does. */
  onClosePolygon?: () => void;
  onDropPolygon?: () => void;
  selectedEndpoint?: { x: number; y: number } | null;
  onMergeEndpoint?: () => void;
  brushSize?: number;
  onBrushSizeChange?: (v: number) => void;
}

const WALL_TYPE_LABELS: Record<WallType, string> = {
  'wall':        'Wall',
  'door-closed': 'Door',
  'door-open':   'Open Door',
  'door-locked': 'Locked',
  'window':      'Window',
};

const ALL_WALL_TYPES: WallType[] = ['wall', 'door-closed', 'door-open', 'door-locked', 'window'];
/** The DCs a lock may have (backend validators/walls.ts DOOR_LOCK_LIMITS). */
const LOCK_DCS = Array.from({ length: 30 }, (_, i) => i + 1);

const MODES: SegOption<Exclude<WallToolMode, null>>[] = [
  { value: 'wall-draw', label: 'Draw', icon: Pencil },
  { value: 'wall-select', label: 'Select', icon: SquareDashedMousePointer },
  { value: 'wall-split', label: 'Split', icon: Minus },
  { value: 'wall-erase', label: 'Erase', icon: Eraser },
  { value: 'wall-polygon', label: 'Polygon', icon: Pentagon },
  { value: 'wall-brush', label: 'Brush', icon: Paintbrush },
];

/** What the armed mode does, under the modes. */
const MODE_HINTS: Record<Exclude<WallToolMode, null>, string> = {
  'wall-draw': 'Tap to place points. Double tap or Done finishes the line.',
  'wall-select': 'Tap a wall to change its type or delete it. Add to selection adds more.',
  'wall-split': 'Tap a wall where it should split.',
  'wall-erase': 'Drag over walls to erase them.',
  'wall-polygon': 'Tap each corner. Double tap or Done closes the room.',
  'wall-brush': 'Paint over walls to trace them. Snap Grid keeps them straight.',
};

const SNAPS: SegOption<WallSnap>[] = [
  { value: 'grid', label: 'Grid' },
  { value: 'endpoints', label: 'Endpoints' },
  { value: 'off', label: 'Off' },
];

const SWATCHES = WALL_PRESET_COLORS.map((c) => ({ name: c.label, value: c.value }));

/** GM tools' Walls tab (the card's body; MapCanvas puts the armed tool down when the tab or card closes). */
export default function GmWallControls({
  lighting,
  wallMode,
  onWallModeChange,
  wallType,
  onWallTypeChange,
  snapToGrid,
  onSnapToGridChange,
  snapToEndpoint,
  onSnapToEndpointChange,
  wallCount,
  onClearAll,
  canUndo = false,
  canRedo = false,
  onUndo,
  onRedo,
  wallColor,
  onWallColorChange,
  selectedSegmentType,
  onSelectedTypeChange,
  selectedDoorLock = null,
  onSelectedDoorLockChange,
  selectedCount = 0,
  onDeleteSelected,
  addToSelection = false,
  onAddToSelectionChange,
  lineInProgress = false,
  onFinishLine,
  polygonCorners = 0,
  onClosePolygon,
  onDropPolygon,
  selectedEndpoint,
  onMergeEndpoint,
  brushSize = 20,
  onBrushSizeChange,
}: GmWallControlsProps) {
  // Done, and Cancel for a polygon, come in under the mode buttons as the
  // first point is placed. The card's body scrolls on a short screen, which
  // left them out of sight; each time they appear they are brought into
  // view, and left alone while they stay.
  const finishing = (wallMode === 'wall-draw' && lineInProgress && !!onFinishLine) || (wallMode === 'wall-polygon' && polygonCorners > 0);
  const finishRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (finishing) finishRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [finishing]);

  const drawing = wallMode === 'wall-draw' || wallMode === 'wall-polygon' || wallMode === 'wall-brush';

  const selecting = wallMode === 'wall-select';
  const typed = selecting && selectedCount > 0 && (selectedSegmentType != null || !!selectedDoorLock);
  const canMerge = selecting && selectedEndpoint != null && selectedSegmentType == null;
  const canDelete = selecting && selectedCount > 0;
  // While something is chosen the card is about it alone (sketch karte 7): tool, snap and colour are back after Esc or a tap on the empty map.
  const chosen = canDelete || canMerge;

  return (
    <>
      {!chosen && lighting && <SceneLighting {...lighting} />}
      {!chosen && (<>
        <GroupHeading>Tool</GroupHeading>
        <Seg label="Tool" caption={null} options={MODES} value={wallMode} onChange={onWallModeChange} columns={3} tools deselect />
        {wallMode && <Hint>{MODE_HINTS[wallMode]}</Hint>}
      </>)}

      {/* What a double-click or Esc ends, as buttons: a finger or a pen has
          no Esc, and a double tap is easy to miss. A line's walls are sent
          click by click, so only a polygon has anything to cancel. */}
      {finishing && (
        <div ref={finishRef} className="flex shrink-0 flex-col">
          <ButtonRow>
            {wallMode === 'wall-draw' ? (
              <CardButton onClick={() => onFinishLine?.()} title="Finish the line, as a double-click or Esc does." primary>Done</CardButton>
            ) : (<>
              <CardButton onClick={() => onDropPolygon?.()} title="Drop the corners, as Esc does.">Cancel</CardButton>
              <CardButton
                onClick={() => onClosePolygon?.()}
                disabled={polygonCorners < 3}
                title={polygonCorners < 3 ? 'Place at least three corners first.' : 'Close the shape, as a double-click does.'}
                primary
              >
                Done
              </CardButton>
            </>)}
          </ButtonRow>
        </div>
      )}

      {wallMode === 'wall-brush' && onBrushSizeChange && (
        <Slider label="Brush size" valueText={`${brushSize} px`} min={8} max={60} step={2} value={brushSize} onChange={onBrushSizeChange} />
      )}

      {/* The selection: its type, when it is all one, one door's lock, then what can be done to it. */}
      {chosen && <GroupHeading>{selectedCount > 1 ? 'Selected walls' : 'Selected wall'}</GroupHeading>}
      {(typed || (selecting && onAddToSelectionChange)) && (
        <BlockRows>
          {typed && selectedSegmentType != null && (
            <CardSelect label="Type" title="The type of every selected wall." value={selectedSegmentType} onChange={(v) => onSelectedTypeChange?.(v as WallType)}>
              {ALL_WALL_TYPES.map((t) => <option key={t} value={t}>{WALL_TYPE_LABELS[t]}</option>)}
            </CardSelect>
          )}
          {/* One door: its lock (D3). The DC to pick or force it, and Arcane Lock, which adds 10 and lets its caster's named creatures pass. */}
          {typed && selectedDoorLock && (<>
            <CardSelect
              label="Lock DC"
              title="To pick or force the lock."
              value={selectedDoorLock.lockDc === null ? '' : String(selectedDoorLock.lockDc)}
              onChange={(v) => onSelectedDoorLockChange?.({ lockDc: v === '' ? null : Number(v) })}
            >
              <option value="">No DC</option>
              {LOCK_DCS.map((dc) => <option key={dc} value={dc}>{`DC ${dc}`}</option>)}
            </CardSelect>
            <CardSelect
              label="Break DC"
              title="To force the door."
              value={selectedDoorLock.breakDc === undefined ? '' : String(selectedDoorLock.breakDc)}
              onChange={(v) => onSelectedDoorLockChange?.({ breakDc: v === '' ? null : Number(v) })}
            >
              <option value="">As the lock</option>
              {LOCK_DCS.map((dc) => <option key={dc} value={dc}>{`DC ${dc}`}</option>)}
            </CardSelect>
            <BlockRow
              label="Arcane Lock"
              hint={selectedDoorLock.arcaneLock
                ? `${lockDcOf(selectedDoorLock) === null ? 'Adds 10 to the DC' : `DC ${lockDcOf(selectedDoorLock)} with the spell`}${selectedDoorLock.suppressedRounds ? `, Knock suppresses it ${selectedDoorLock.suppressedRounds} more rounds` : ''}.`
                : 'Adds 10 to the DC.'}
            >
              <OnOff label="Arcane Lock" checked={selectedDoorLock.arcaneLock} onChange={(on) => onSelectedDoorLockChange?.({ arcaneLock: on })} />
            </BlockRow>
            <BlockRow label="Stuck" hint="Shuts and locks the door. It cannot be picked, only forced. Knock frees it.">
              <OnOff label="Stuck" checked={selectedDoorLock.stuck === true} onChange={(on) => onSelectedDoorLockChange?.({ stuck: on })} />
            </BlockRow>
            <BlockRow label="Secret" hint="A wall to the players while it is shut.">
              <OnOff label="Secret" checked={selectedDoorLock.secret === true} onChange={(on) => onSelectedDoorLockChange?.({ secret: on })} />
            </BlockRow>
            {selectedDoorLock.secret && (
              <CardSelect
                label="Find DC"
                title="To notice the door."
                value={selectedDoorLock.findDc === undefined ? '' : String(selectedDoorLock.findDc)}
                onChange={(v) => onSelectedDoorLockChange?.({ findDc: v === '' ? null : Number(v) })}
              >
                <option value="">No DC</option>
                {LOCK_DCS.map((dc) => <option key={dc} value={dc}>{`DC ${dc}`}</option>)}
              </CardSelect>
            )}
          </>)}
          {/* Shift's adding to the selection, for a finger or a pen. */}
          {selecting && onAddToSelectionChange && (
            <BlockRow label="Add to selection" hint="Each tap adds a wall, or takes it out.">
              <OnOff label="Add to selection" checked={addToSelection} onChange={onAddToSelectionChange} />
            </BlockRow>
          )}
        </BlockRows>
      )}
      {(canMerge || canDelete) && (
        <ButtonRow>
          {/* An endpoint chosen with Select: merge the two walls there into one straight wall. */}
          {canMerge && <CardButton onClick={() => onMergeEndpoint?.()} title="Removes this point and joins the two segments into one straight wall.">Merge point</CardButton>}
          {/* Delete, for any selection, as the Delete key. */}
          {canDelete && (
            <CardButton
              onClick={() => onDeleteSelected?.()}
              danger
              title={selectedCount === 1 ? 'Delete the selected wall segment' : `Delete the ${selectedCount} selected wall segments`}
            >
              {selectedCount === 1 ? 'Delete segment' : `Delete ${selectedCount} segments`}
            </CardButton>
          )}
        </ButtonRow>
      )}

      {drawing && (
        <BlockRows>
          <CardSelect label="New walls" title="The type of the walls you draw." value={wallType} onChange={(v) => onWallTypeChange(v as WallType)}>
            {ALL_WALL_TYPES.map((t) => <option key={t} value={t}>{WALL_TYPE_LABELS[t]}</option>)}
          </CardSelect>
        </BlockRows>
      )}

      {!chosen && (<>
        <Seg
          label="Snap"
          options={SNAPS}
          value={wallSnapOf(snapToGrid, snapToEndpoint)}
          onChange={(v) => {
            if (!v) return;
            const flags = wallSnapFlags(v);
            onSnapToGridChange(flags.snapToGrid);
            onSnapToEndpointChange(flags.snapToEndpoint);
          }}
        />

        <ColourGrid label="Color" swatches={SWATCHES} value={wallColor} onChange={onWallColorChange} />
      </>)}

      <ButtonRow more={<CardMore actions={wallCount > 0 ? [{ id: 'clear', label: `Clear all (${wallCount})`, ask: 'Press again to clear all walls.', run: onClearAll }] : []} />}>
        {(onUndo || onRedo) && (<>
          <CardButton onClick={() => onUndo?.()} disabled={!canUndo} title="Undo the last corner, the line being drawn or the last wall change (Ctrl+Z).">Undo</CardButton>
          <CardButton onClick={() => onRedo?.()} disabled={!canRedo} title="Redo wall change (Ctrl+Y)">Redo</CardButton>
        </>)}
      </ButtonRow>
    </>
  );
}
