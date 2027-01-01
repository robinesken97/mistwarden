/**
 * DrawControls
 * Draw's card body: the tool, its colour (the user's player colour first),
 * width, fill and snap, who sees the GM's drawing, a polygon's Done and
 * Cancel, and clearing (each member's behind "..."). It sets no place of its own: MapCanvas puts it in a
 * card beside the rail, or on a phone in a strip across the map's foot.
 */

import { useState } from 'react';
import { ArrowUpRight, Circle, Eraser, Minus, Pencil, Pentagon, Square, Type, type LucideIcon, Trash2 } from 'lucide-react';
import LaserIcon from '@/components/ui/LaserIcon';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import { DRAWING_LIMITS } from '@/constants/drawingLimits';
import { DRAW_TOOL_KINDS, type DrawSettings, type DrawToolKind } from './map/tools/useDrawTool';
import { ButtonRow, CardButton, CardMore, ColourGrid, GroupHeading, Seg, Slider, type SegOption, type Swatch } from './map/cardParts';
import { BlockRow, BlockRows, Hint } from '@/components/ui/Block';
import { OnOff } from '@/components/ui/SettingsBlocks';

/** Each tool's name, as its button is called, and its icon. */
export const TOOLS: Record<DrawToolKind, { label: string; short: string; icon: LucideIcon }> = {
  pen: { label: 'Pen', short: 'Pen', icon: Pencil },
  line: { label: 'Line', short: 'Line', icon: Minus },
  arrow: { label: 'Arrow', short: 'Arrow', icon: ArrowUpRight },
  rect: { label: 'Rectangle', short: 'Rectangle', icon: Square },
  ellipse: { label: 'Ellipse', short: 'Ellipse', icon: Circle },
  polygon: { label: 'Polygon', short: 'Polygon', icon: Pentagon },
  text: { label: 'Text label', short: 'Text', icon: Type },
  eraser: { label: 'Eraser', short: 'Eraser', icon: Eraser },
  laser: { label: 'Laser pointer', short: 'Laser', icon: LaserIcon },
};

/** The named colours, by DRAWING_LIMITS.namedColors' order. */
export const COLOUR_NAMES = ['Red', 'Orange', 'Yellow', 'Green', 'Blue', 'Purple', 'White', 'Black'] as const;

/** The tools of Draw's card: all but the laser pointer, which has its own rail cell. */
export type CardToolKind = Exclude<DrawToolKind, 'laser'>;

/** What each tool does, in a line under the tools. */
export const HINTS: Record<CardToolKind, string> = {
  pen: 'Drag to draw.',
  line: 'Drag from one end to the other.',
  arrow: 'Drag from the tail to the point.',
  rect: 'Drag from one corner to the other.',
  ellipse: 'Drag across the box it fills.',
  polygon: 'Tap or click each corner, then the first again or Done to close it.',
  text: 'Tap or click where the label goes, type it, then press Enter.',
  eraser: 'Tap or click a drawing to erase it.',
};

/** The tools Snap to grid applies to, and of those the ones Fill shapes does. */
export const SHAPES = new Set<DrawToolKind>(['line', 'arrow', 'rect', 'ellipse', 'polygon']);
export const FILLABLE = new Set<DrawToolKind>(['rect', 'ellipse', 'polygon']);

/** A member with drawings on the map the GM may clear, and how many. */
export interface MemberDrawings {
  authorId: string;
  /** Null for someone no longer in the campaign. */
  name: string | null;
  count: number;
}

export interface DrawControlsProps {
  kind: CardToolKind;
  onKindChange: (kind: CardToolKind) => void;
  settings: DrawSettings;
  onSettingsChange: (patch: Partial<DrawSettings>) => void;
  /** The GM's panel offers Only I can see this and Clear drawings; a player's, Clear mine. */
  isGM: boolean;
  /**
   * A player who may not draw now (a pause, or Players may draw off) is
   * offered only the eraser and Clear mine, for their own drawings.
   */
  onlyErase?: boolean;
  /** The corners of the polygon being drawn, for Done and Cancel. */
  polygonCorners: number;
  onPolygonDone: () => void;
  onPolygonCancel: () => void;
  /** How many drawings on the map this member may clear: their own, or for the GM every one. */
  clearable: number;
  onClear: () => void;
  /** For the GM: the other members with drawings on the map, each to clear alone. */
  members: MemberDrawings[];
  onClearMember: (authorId: string) => void;
  /** Takes back this member's last own drawing or erasing here, and does it again. */
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  onClose: () => void;
  /** The user's player colour (utils/playerColor.ts), the first swatch and where new drawings start; the laser always has it. */
  playerColour: string;
}

/** "Mara's drawings", or for someone who has left, saying so. */
export const drawingsOf = (member: MemberDrawings) => (member.name === null ? 'the drawings of someone who has left' : `${member.name}'s drawings`);
const howMany = (count: number) => (count === 1 ? '1 drawing' : `${count} drawings`);


/** What the GM is asked before a clear: about every drawing on the map, or one member's. */
export type ClearAsking = 'all' | MemberDrawings | null;

interface ClearDrawingsDialogsProps {
  asking: ClearAsking;
  /** The question is answered either way, or put aside. */
  onAnswered: () => void;
  clearable: number;
  onClear: () => void;
  onClearMember: (authorId: string) => void;
}

/** The GM's questions before a clear, which cannot be undone: how many, and whose. */
export function ClearDrawingsDialogs({ asking, onAnswered, clearable, onClear, onClearMember }: ClearDrawingsDialogsProps) {
  const member = asking !== null && asking !== 'all' ? asking : null;
  return (
    <>
      <ConfirmDialog
        isOpen={asking === 'all'}
        title="Clear every drawing on this scene?"
        icon={Trash2}
        message={`This erases all ${clearable === 1 ? '1 drawing' : `${clearable} drawings`} on this scene, yours and the players', for everyone. It cannot be undone.`}
        confirmLabel="Clear drawings"
        onConfirm={() => {
          onAnswered();
          onClear();
        }}
        onCancel={onAnswered}
      />
      <ConfirmDialog
        isOpen={member !== null}
        title={member ? `Clear ${drawingsOf(member)}?` : ''}
        icon={Trash2}
        message={member
          ? `This erases ${member.name === null ? 'the' : `${member.name}'s`} ${howMany(member.count)}${member.name === null ? ' of someone who has left' : ''} on this scene, for everyone. Nobody else's are touched. It cannot be undone.`
          : ''}
        confirmLabel={member ? `Clear ${member.name === null ? 'their drawings' : drawingsOf(member)}` : ''}
        onConfirm={() => {
          if (member) onClearMember(member.authorId);
          onAnswered();
        }}
        onCancel={onAnswered}
      />
    </>
  );
}

const FILLS: SegOption<boolean>[] = [{ value: false, label: 'Outline' }, { value: true, label: 'Filled' }];
const AUDIENCES: SegOption<boolean>[] = [{ value: false, label: 'Everyone' }, { value: true, label: 'Only me' }];

/** The swatches: the user's player colour first, then the eight named. */
export const drawSwatches = (playerColour: string): Swatch[] => [
  { name: 'Your color', value: playerColour },
  ...DRAWING_LIMITS.namedColors.map((value, i) => ({ name: COLOUR_NAMES[i], value })),
  { name: 'Brown', value: '#92400e' },
  { name: 'Pink', value: '#ec4899' },
];

/** Draw's card body (the rail's pencil; on a phone the same body as a strip). */
export default function DrawControls({
  kind, onKindChange, settings, onSettingsChange, isGM, onlyErase = false, polygonCorners, onPolygonDone, onPolygonCancel, clearable, onClear, members, onClearMember, playerColour,
  canUndo = false, canRedo = false, onUndo, onRedo,
}: DrawControlsProps) {
  const [asking, setAsking] = useState<ClearAsking>(null);
  // Six columns: two rows of thirds, then Text and Eraser half each.
  const tools: SegOption<CardToolKind>[] = DRAW_TOOL_KINDS
    .filter((tool): tool is CardToolKind => tool !== 'laser')
    .map((tool) => ({ value: tool, label: TOOLS[tool].short, icon: TOOLS[tool].icon, title: TOOLS[tool].label, span: tool === 'text' || tool === 'eraser' ? 3 : 2 }));

  const clearButton = (
    <CardButton onClick={() => (isGM ? setAsking('all') : onClear())} disabled={clearable === 0} danger={isGM}>
      {isGM ? 'Clear drawings' : 'Clear mine'}
    </CardButton>
  );

  return (
    <>
      {onlyErase ? <Hint>Drawing is off for now. You can erase only your own.</Hint> : (<>
        <GroupHeading>Tool</GroupHeading>
        <Seg label="Tool" caption={null} options={tools} value={kind} onChange={(v) => v && onKindChange(v)} columns={6} tools />
        <Hint>
          {HINTS[kind]}
          {kind === 'eraser' && !isGM && ' You can erase only your own.'}
        </Hint>

        {kind === 'polygon' && polygonCorners > 0 && (
          <ButtonRow>
            <CardButton onClick={onPolygonCancel}>Cancel</CardButton>
            <CardButton onClick={onPolygonDone} disabled={polygonCorners < 3} primary>Done</CardButton>
          </ButtonRow>
        )}

        {kind !== 'eraser' && (
          <ColourGrid
            label="Color"
            swatches={drawSwatches(playerColour)}
            value={settings.color}
            onChange={(color) => onSettingsChange({ color })}
          />
        )}
        {kind !== 'eraser' && (
          <Slider
            label="Width"
            valueText={kind === 'text' ? `${settings.width} (letters ${settings.width * 4} px)` : String(settings.width)}
            min={DRAWING_LIMITS.minWidth}
            max={DRAWING_LIMITS.maxWidth}
            step={1}
            value={settings.width}
            onChange={(width) => onSettingsChange({ width })}
          />
        )}
        {FILLABLE.has(kind) && <Seg label="Fill" options={FILLS} value={settings.fill} onChange={(v) => v !== null && onSettingsChange({ fill: v })} />}
        {SHAPES.has(kind) && (
          <BlockRows>
            <BlockRow label="Snap to grid" hint="Corners stop on the grid.">
              <OnOff label="Snap to grid" checked={settings.snap} onChange={(snap) => onSettingsChange({ snap })} />
            </BlockRow>
          </BlockRows>
        )}

        {isGM && kind !== 'eraser' && (
          <Seg label="Who sees it" options={AUDIENCES} value={settings.gmOnly} onChange={(v) => v !== null && onSettingsChange({ gmOnly: v })} />
        )}
      </>)}

      {(onUndo || onRedo) && (
        <ButtonRow>
          <CardButton onClick={() => onUndo?.()} disabled={!canUndo} title="Undo your last drawing or erasing.">Undo</CardButton>
          <CardButton onClick={() => onRedo?.()} disabled={!canRedo} title="Draw or erase it again.">Redo</CardButton>
        </ButtonRow>
      )}
      <ButtonRow more={isGM && <CardMore actions={members.map((member) => ({
        id: member.authorId, label: `Clear ${drawingsOf(member)} (${member.count})`, run: () => setAsking(member),
      }))} />}>
        {clearButton}
      </ButtonRow>

      <ClearDrawingsDialogs asking={asking} onAnswered={() => setAsking(null)} clearable={clearable} onClear={onClear} onClearMember={onClearMember} />
    </>
  );
}
