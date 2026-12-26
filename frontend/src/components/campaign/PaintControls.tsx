/**
 * PaintControls
 * Mapmaker's card, while the GM paints a drawn map: the tool grid with Undo
 * and Redo, what the chosen tool offers, and at the foot Done, Save and "..."
 * (Download picture, and Reset position once the card was dragged). It sets no
 * place of its own: MapCanvas puts it in GmToolPanelContainer, or on a phone
 * in a strip across the map's foot.
 */

import { useLayoutEffect, useRef } from 'react';
import { BrickWall, Circle, Pentagon, Spline, SquareDashed, Stamp, Eraser, Loader2, Minus, PaintBucket, Paintbrush, Pipette, Redo2, Square, Type, Undo2 } from 'lucide-react';
import { PAINT_COLOURS } from './map/paint/paintColours';
import type { PaintSelectionActions, PaintSettings, PaintTool } from './map/paint/usePaintSurface';
import { PAINT_TOOL_KEYS } from './map/paint/paintToolKeys';
import type { ShapeStyle } from './map/paint/paintShapes';
import { drawStamp, PAINT_STAMPS, stampReach, STAMP_SIZE, type StampKind, type StampTurn } from './map/paint/paintStamps';
import { PAINT_TEXTURES } from './map/paint/paintTextures';
import { DRAWING_LIMITS } from '@/constants/drawingLimits';
import { labelFontSize } from './map/drawingGeometry';
import SignedOutNotice from '@/components/common/SignedOutNotice';
import { useCardDrag } from './GmToolPanelContainer';
import { ButtonRow, CardButton, CardMore, CardSelect, ColourGrid, GroupHeading, RailCard, Seg, Slider, type SegOption } from './map/cardParts';
import { BlockRow, BlockRows, Hint } from '@/components/ui/Block';
import { OnOff } from '@/components/ui/SettingsBlocks';
import { SEGMENT_LABEL, SEGMENT_OFF, SEGMENT_ON, SEGMENT_TRACK } from '@/components/ui/ChoiceSegments';
import { cn } from '@/utils/cn';

/** Each tool's name, as its button is called, its key and its icon; in the grid's order. */
const TOOLS: Record<PaintTool, { label: string; key: string; icon: typeof Paintbrush }> = {
  select: { label: 'Select', key: PAINT_TOOL_KEYS.select, icon: SquareDashed },
  brush: { label: 'Brush', key: PAINT_TOOL_KEYS.brush, icon: Paintbrush },
  eraser: { label: 'Eraser', key: PAINT_TOOL_KEYS.eraser, icon: Eraser },
  line: { label: 'Line', key: PAINT_TOOL_KEYS.line, icon: Minus },
  rect: { label: 'Rectangle', key: PAINT_TOOL_KEYS.rect, icon: Square },
  ellipse: { label: 'Ellipse', key: PAINT_TOOL_KEYS.ellipse, icon: Circle },
  polygon: { label: 'Polygon', key: PAINT_TOOL_KEYS.polygon, icon: Pentagon },
  curve: { label: 'Curve', key: PAINT_TOOL_KEYS.curve, icon: Spline },
  room: { label: 'Room', key: PAINT_TOOL_KEYS.room, icon: BrickWall },
  stamp: { label: 'Stamp', key: PAINT_TOOL_KEYS.stamp, icon: Stamp },
  fill: { label: 'Fill', key: PAINT_TOOL_KEYS.fill, icon: PaintBucket },
  text: { label: 'Text', key: PAINT_TOOL_KEYS.text, icon: Type },
  eyedropper: { label: 'Eyedropper', key: PAINT_TOOL_KEYS.eyedropper, icon: Pipette },
};

const HINTS: Record<PaintTool, string> = {
  select: 'Drag a box. Drag inside it to move it, a corner to resize it. Click outside it, or press Enter, to put it down.',
  brush: 'Drag to paint, or tap for a dot. Two fingers move the map.',
  eraser: 'Drag to erase back to the map\'s own colour, the one it was made in.',
  line: 'Drag from one end to the other. Shift, or 15 degree steps, keeps it to 15 degree steps.',
  rect: 'Drag from one corner to the other.',
  ellipse: 'Drag across the box it fills.',
  polygon: 'Click or tap each corner. Click the first again, or press Enter, to close it. Backspace takes a corner back, Esc drops it.',
  curve: 'Drag from one end to the other, then drag again to bend it. Enter paints it as it is, Esc drops it.',
  stamp: 'Tap a square to paint the stamp. On touch, slide, then lift.',
  room: 'Drag from one corner of the grid to another: a floor in the second colour, outlined in the colour, and its four walls, which are added to the map when you save.',
  fill: 'Click or tap an area to fill it with the colour. A finger\'s drag moves the map.',
  text: 'Click or tap where the line of text goes, type it, then press Enter. Its size follows the width.',
  eyedropper: 'Click or tap the picture to take its colour there. The tool before comes back.',
};

const STYLES: SegOption<ShapeStyle>[] = [{ value: 'outline', label: 'Outline' }, { value: 'fill', label: 'Filled' }, { value: 'both', label: 'Both' }];

export interface PaintControlsProps {
  settings: PaintSettings;
  onSettingsChange: (patch: Partial<PaintSettings>) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  /** Paint not saved, which stays on the map after Done. */
  unsaved: boolean;
  /** Save the picture as the map's. */
  onSave: () => void;
  /** Download the picture as it is now, as a PNG, to keep paint that cannot be saved. */
  onDownload: () => void;
  saving: boolean;
  /** The browser was signed out while there was paint not saved. */
  signedOut?: boolean;
  onClose: () => void;
  /** Select's buttons, shown while Select is chosen: a phone has no Ctrl+C. */
  selection?: PaintSelectionActions;
  /** A phone's strip across the map's foot. */
  strip?: boolean;
}

/** The tools a width means nothing to: they paint no line. A stamp has a Size instead. */
const WIDTHLESS_TOOLS: ReadonlySet<PaintTool> = new Set<PaintTool>(['select', 'fill', 'eyedropper', 'stamp']);
/** The tools that paint in a texture: the brush, a shape's fill, a room's floor and the fill bucket. */
const TEXTURED_TOOLS: ReadonlySet<PaintTool> = new Set<PaintTool>(['brush', 'rect', 'ellipse', 'polygon', 'room', 'fill']);
/** The tools that paint with the second colour too. */
const TWO_COLOUR_TOOLS: ReadonlySet<PaintTool> = new Set<PaintTool>(['rect', 'ellipse', 'polygon', 'room', 'stamp']);
/** The tools Outline, Filled or Both is asked of. */
const STYLED_TOOLS: ReadonlySet<PaintTool> = new Set<PaintTool>(['rect', 'ellipse', 'polygon']);
/** The tools Snap to grid applies to (a stamp has its own). */
const SNAPPING_TOOLS: ReadonlySet<PaintTool> = new Set<PaintTool>(['line', 'rect', 'ellipse', 'polygon', 'curve']);

/** A stamp's size, as its slider says it. */
const squaresLabel = (squares: number) => (squares === 1 ? '1 square' : `${squares} squares`);

/** Select's buttons, each with what it needs: a selection, or something to paste. */
const SELECTION_BUTTONS: ReadonlyArray<{ label: string; act: 'copy' | 'cut' | 'paste' | 'remove'; needs: 'has' | 'canPaste' }> = [
  { label: 'Copy', act: 'copy', needs: 'has' },
  { label: 'Cut', act: 'cut', needs: 'has' },
  { label: 'Paste', act: 'paste', needs: 'canPaste' },
  { label: 'Delete', act: 'remove', needs: 'has' },
];

const TILE = 'flex min-w-0 items-center justify-center rounded-lg transition-colors select-none focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand disabled:opacity-40 disabled:cursor-not-allowed';

/** A stamp's picture on its button, drawn by the stamp's own painter in the button's text colour. */
function StampGlyph({ kind }: { kind: StampKind }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext('2d');
    if (!el || !ctx) return;
    const ratio = window.devicePixelRatio || 1;
    el.width = el.height = 24 * ratio;
    ctx.clearRect(0, 0, el.width, el.height);
    drawStamp(ctx, {
      kind, cx: el.width / 2, cy: el.height / 2, size: el.width / (2 * stampReach(kind, 1)), turn: 0 as StampTurn,
      colour: getComputedStyle(el).color, second: 'transparent', lineWidth: 1.5 * ratio,
    });
  });
  return <canvas ref={canvas} aria-hidden="true" className="size-6" />;
}

export default function PaintControls({ settings, onSettingsChange, canUndo, canRedo, onUndo, onRedo, unsaved, onSave, saving, onDownload, signedOut = false, onClose, selection, strip = false }: PaintControlsProps) {
  const drag = useCardDrag();
  const { tool } = settings;
  const swatches = (label: string, slot: 'colour' | 'second') => (
    <ColourGrid label={label} swatches={PAINT_COLOURS} value={settings[slot]} onChange={(value) => onSettingsChange({ [slot]: value })} />
  );

  const toolHint = <Hint className={strip ? 'mb-u16' : undefined}>{HINTS[tool]}</Hint>;

  return (
    <RailCard
      title="Mapmaker"
      icon={Paintbrush}
      onClose={onClose}
      closeLabel="Close Mapmaker"
      strip={strip}
      // The sketch's phone sheet holds the whole card; a strip leaves the map room to paint on.
      // shortcut: a phone on its side leaves about 100 px of body (no head there, Done closes); a side card when Robin asks.
      className={strip ? 'max-h-[75cqh]!' : undefined}
      headProps={strip ? { className: 'short:hidden' } : drag?.head}
      foot={(<>
        {/* A strip has no room for the whole body: the hint stands over the buttons, never cut. */}
        {strip && toolHint}
        <ButtonRow more={<CardMore actions={[
          { id: 'download', label: 'Download picture', run: onDownload },
          ...(drag?.reset ? [{ id: 'reset', label: 'Reset position', run: drag.reset }] : []),
        ]} />}>
          <CardButton onClick={onClose} label="Done painting" title="Put Mapmaker away. What is not saved stays on the map.">Done</CardButton>
          <CardButton onClick={onSave} disabled={!unsaved || saving} primary label={saving ? 'Saving' : undefined} title={saving ? 'Saving' : 'Save the picture as the map\'s'}>
            {saving ? <Loader2 className="mx-auto size-5 animate-spin" aria-hidden="true" /> : 'Save'}
          </CardButton>
        </ButtonRow>
      </>)}
    >
      <Hint>{unsaved && !saving ? 'Not saved yet. After Done it stays on your screen until you save.' : 'Until you save, your painting stays on your screen only.'}</Hint>
      {signedOut && unsaved && <SignedOutNotice />}
      <GroupHeading>Tool</GroupHeading>
      {/* Rows of five, five and three wide ones, then Undo and Redo apart; the chosen one says its name. */}
      <div role="group" aria-label="Tools" className={cn('grid shrink-0 grid-cols-15', SEGMENT_TRACK)}>
        {(Object.keys(TOOLS) as PaintTool[]).map((value, i) => {
          const { label, key, icon: Icon } = TOOLS[value];
          const on = tool === value;
          return (
            <button key={value} type="button" aria-label={label} aria-pressed={on} title={`${label} (${key})`} onClick={() => onSettingsChange({ tool: value })}
              className={cn(TILE, 'h-13 flex-col gap-2 text-xs', i < 10 ? 'col-span-3' : 'col-span-5', on ? SEGMENT_ON : SEGMENT_OFF)}>
              <Icon className="size-5 shrink-0" aria-hidden="true" />
              {on && <span className={SEGMENT_LABEL}>{label}</span>}
            </button>
          );
        })}
        <hr aria-hidden="true" className="col-span-full mx-2 h-px self-center border-0 bg-hairline" />
        <button type="button" onClick={onUndo} disabled={!canUndo} title="Undo (Ctrl+Z)" className={cn(TILE, SEGMENT_OFF, 'col-span-6 h-11 gap-1.5 text-sm font-semibold')}>
          <Undo2 className="size-5 shrink-0" aria-hidden="true" />
          <span className={SEGMENT_LABEL}>Undo</span>
        </button>
        <button type="button" onClick={onRedo} disabled={!canRedo} title="Redo (Ctrl+Y)" className={cn(TILE, SEGMENT_OFF, 'col-span-6 col-start-10 h-11 gap-1.5 text-sm font-semibold')}>
          <Redo2 className="size-5 shrink-0" aria-hidden="true" />
          <span className={SEGMENT_LABEL}>Redo</span>
        </button>
      </div>
      {!strip && toolHint}

      {tool === 'select' && selection && (
        <div role="group" aria-label="Selection" className="mt-u12 grid shrink-0 grid-cols-4 gap-u8">
          {SELECTION_BUTTONS.map(({ label, act, needs }) => (
            <CardButton key={act} onClick={() => selection[act]()} disabled={!selection[needs]} danger={act === 'remove'}>{label}</CardButton>
          ))}
          <div className="col-span-full mt-u8 grid"><CardButton onClick={() => selection.selectAll()}>Select all</CardButton></div>
        </div>
      )}
      {tool === 'stamp' && (
        <>
          <div role="group" aria-label="Stamp" className={cn('grid shrink-0 grid-cols-4', SEGMENT_TRACK)}>
            {PAINT_STAMPS.map(({ kind, label }) => (
              <button key={kind} type="button" aria-label={label} title={label} aria-pressed={settings.stamp === kind} onClick={() => onSettingsChange({ stamp: kind })}
                className={cn(TILE, 'h-11', settings.stamp === kind ? SEGMENT_ON : SEGMENT_OFF)}>
                <StampGlyph kind={kind} />
              </button>
            ))}
          </div>
          <BlockRows>
            <CardSelect label="Turn" value={String(settings.turn)} onChange={(v) => onSettingsChange({ turn: Number(v) as StampTurn })}>
              {[0, 1, 2, 3].map((turn) => <option key={turn} value={turn}>{turn * 90}°</option>)}
            </CardSelect>
          </BlockRows>
          <Slider label="Size" valueText={squaresLabel(settings.stampSize)} min={STAMP_SIZE.min} max={STAMP_SIZE.max} step={STAMP_SIZE.step}
            value={settings.stampSize} onChange={(stampSize) => onSettingsChange({ stampSize })} />
          <BlockRows>
            <BlockRow label="Snap to grid" hint="Stamps sit in a square.">
              <OnOff label="Snap to grid" checked={settings.stampSnap} onChange={(stampSnap) => onSettingsChange({ stampSnap })} />
            </BlockRow>
          </BlockRows>
        </>
      )}

      {/* The eraser paints the map's own colour, and Select paints nothing. */}
      {tool !== 'eraser' && tool !== 'select' && swatches('Color', 'colour')}
      {TWO_COLOUR_TOOLS.has(tool) && swatches('Second color', 'second')}
      {!WIDTHLESS_TOOLS.has(tool) && (
        <Slider label="Width" valueText={`${settings.width} px${tool === 'text' ? ` (letters ${labelFontSize(settings.width)} px)` : ''}`}
          min={DRAWING_LIMITS.minWidth} max={DRAWING_LIMITS.maxWidth} step={1} value={settings.width} onChange={(width) => onSettingsChange({ width })} />
      )}
      {tool === 'fill' && (
        <>
          <Slider label="Tolerance" valueText={`${settings.tolerance}%`} min={0} max={100} step={1} value={settings.tolerance} onChange={(tolerance) => onSettingsChange({ tolerance })} />
          <Hint>Higher takes in colours further from the one clicked, such as a stroke&apos;s soft edge.</Hint>
        </>
      )}
      {STYLED_TOOLS.has(tool) && <Seg label="Shape" options={STYLES} value={settings.style} onChange={(style) => style && onSettingsChange({ style })} />}
      {TEXTURED_TOOLS.has(tool) && (
        <BlockRows>
          <CardSelect label="Texture" value={settings.texture ?? ''} onChange={(v) => onSettingsChange({ texture: PAINT_TEXTURES.find((t) => t.kind === v)?.kind ?? null })}>
            <option value="">None</option>
            {PAINT_TEXTURES.map(({ kind, label }) => <option key={kind} value={kind}>{label}</option>)}
          </CardSelect>
        </BlockRows>
      )}
      {SNAPPING_TOOLS.has(tool) && (
        <BlockRows>
          {tool === 'line' && (
            <BlockRow label="15 degree steps" hint="Shift does the same.">
              <OnOff label="15 degree steps" checked={settings.straight} onChange={(straight) => onSettingsChange({ straight })} />
            </BlockRow>
          )}
          <BlockRow label="Snap to grid" hint="Corners stop on the grid.">
            <OnOff label="Snap to grid" checked={settings.snap} onChange={(snap) => onSettingsChange({ snap })} />
          </BlockRow>
        </BlockRows>
      )}
    </RailCard>
  );
}
