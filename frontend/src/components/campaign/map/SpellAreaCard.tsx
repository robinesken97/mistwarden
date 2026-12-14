// Added for Mistwarden on 2026-12-14.
// ============================================
// The Spell area card beside the map's rail (night briefs p04): the
// template's shape and size, where it snaps, and, placed for everyone, its
// look, label and audience. Its choices for a placed area are kept by
// useAreaChoices in MapCanvas, so a placement started here still has them
// once the card is put away.
// ============================================

import { useState } from 'react';
import { AREA_ELEMENTS, AREA_LIMITS, type AreaElement } from '@/constants/areaLimits';
import { Select } from '@/components/ui/Input';
import type { AoEConfig, AoEShape } from './layers/drawOverlays';
import { AREA_ELEMENT_STYLES } from './layers/drawAreas';
import type { MapAreas } from './useMapAreas';
import SpellAreaPicker from './SpellAreaPicker';
import { Binary, Caption, CardButton, CardSelect, Help, Seg, Sep } from './cardParts';
import type { SpellAoE } from '@/utils/spells';

const GRID_OR_OFF = [{ value: true, label: 'Grid' }, { value: false, label: 'Off' }];

/** The card's choices for an area placed for everyone: its look, label, audience and the spell it came from. */
export function useAreaChoices() {
  const [element, setElement] = useState<AreaElement>('fire');
  const [label, setLabel] = useState('');
  const [gmOnly, setGmOnly] = useState(false);
  // The Spell Library spell the template was filled from, which a placed area keeps a reference to.
  const [spellId, setSpellId] = useState<string | null>(null);
  /** A spell's look, name and reference. */
  const applySpell = (aoe: SpellAoE) => {
    setElement(aoe.element);
    setLabel(aoe.label.slice(0, AREA_LIMITS.maxLabelLength));
    setSpellId(aoe.spellId);
  };
  return { element, setElement, label, setLabel, gmOnly, setGmOnly, spellId, setSpellId, applySpell };
}
export type AreaChoices = ReturnType<typeof useAreaChoices>;

export interface SpellAreaCardProps {
  campaignId: string | undefined;
  isGM: boolean;
  /** Whether this member may place an area for everyone (utils/drawingRules.ts canDraw). */
  mayDraw: boolean;
  coarsePointer: boolean;
  userId: string | undefined;
  config: AoEConfig;
  setConfig: React.Dispatch<React.SetStateAction<AoEConfig>>;
  anchored: boolean;
  clearAnchor: () => void;
  snap: boolean;
  setSnap: (on: boolean) => void;
  persist: boolean;
  setPersist: (on: boolean) => void;
  choices: AreaChoices;
  areas: MapAreas;
  /** A spell's area: its template, look and name (MapCanvas applySpellAoE). */
  onSpell: (aoe: SpellAoE) => void;
  /** Told before the areas are cleared, so a tapped one is let go. */
  onCleared: () => void;
}

export default function SpellAreaCard({
  campaignId, isGM, mayDraw, coarsePointer, userId, config, setConfig, anchored, clearAnchor, snap, setSnap, persist, setPersist, choices, areas, onSpell, onCleared,
}: SpellAreaCardProps) {
  const [clearArmed, setClearArmed] = useState(false);
  const sizeLabel = config.shape === 'sphere' || config.shape === 'cylinder' ? 'Radius' : config.shape === 'cube' ? 'Side' : 'Length';
  const aims = config.shape === 'cone' || config.shape === 'line';
  return (
    <>
      {campaignId && <SpellAreaPicker campaignId={campaignId} onPick={onSpell} />}
      <CardSelect label="Shape" value={config.shape} onChange={(shape) => { setConfig((prev) => ({ ...prev, shape: shape as AoEShape })); choices.setSpellId(null); }}>
        {(['sphere', 'cylinder', 'cone', 'line', 'cube'] as AoEShape[]).map((shape) => (
          <option key={shape} value={shape}>{shape === 'sphere' ? 'Circle' : shape.charAt(0).toUpperCase() + shape.slice(1)}</option>
        ))}
      </CardSelect>
      <Caption>{`${sizeLabel} (ft)`}</Caption>
      <input
        type="number"
        min={5}
        max={500}
        step={5}
        value={config.sizeFt}
        onChange={(e) => setConfig((prev) => ({ ...prev, sizeFt: Math.max(5, parseInt(e.target.value) || 5) }))}
        aria-label={`${sizeLabel} in feet`}
        className="input-field input-field-number h-10 pointer-coarse:h-11 w-full shrink-0 text-sm pointer-coarse:text-base"
      />
      <Seg
        label="Common sizes (ft)"
        options={[10, 15, 20, 30, 60].map((ft) => ({ value: ft, label: String(ft) }))}
        value={[10, 15, 20, 30, 60].includes(config.sizeFt) ? config.sizeFt : null}
        onChange={(ft) => ft !== null && setConfig((prev) => ({ ...prev, sizeFt: ft }))}
      />
      {config.shape === 'line' && (<>
        <Caption>Width (ft)</Caption>
        <input
          type="number"
          min={5}
          max={100}
          step={5}
          value={config.widthFt ?? 5}
          onChange={(e) => setConfig((prev) => ({ ...prev, widthFt: Math.max(5, parseInt(e.target.value) || 5) }))}
          aria-label="Width in feet"
          className="input-field input-field-number h-10 pointer-coarse:h-11 w-full shrink-0 text-sm pointer-coarse:text-base"
        />
      </>)}
      {/* Alt's free placement, for a finger or a pen. */}
      <Seg label="Snap" options={GRID_OR_OFF} value={snap} onChange={(v) => v !== null && setSnap(v)} />
      {/* Place for everyone: a stored area the whole table sees, in an element's look. */}
      {mayDraw && (<>
        <Sep />
        <Binary label="Place for everyone" value={persist} onChange={(on) => { setPersist(on); clearAnchor(); }} />
        {persist && (<>
          <Caption>Element</Caption>
          <div className="relative shrink-0">
            <i aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 rounded-full" style={{ background: AREA_ELEMENT_STYLES[choices.element].stroke }} />
            <Select aria-label="Element" value={choices.element} onChange={(e) => choices.setElement(e.target.value as AreaElement)} className="pl-9! text-sm pointer-coarse:text-base">
              {AREA_ELEMENTS.map((element) => <option key={element} value={element}>{AREA_ELEMENT_STYLES[element].name}</option>)}
            </Select>
          </div>
          <Caption>Label</Caption>
          <input
            type="text"
            value={choices.label}
            maxLength={AREA_LIMITS.maxLabelLength}
            onChange={(e) => choices.setLabel(e.target.value)}
            placeholder="Optional"
            aria-label="Area label"
            className="input-field h-10 pointer-coarse:h-11 w-full shrink-0 text-sm pointer-coarse:text-base"
          />
          {isGM && <Binary label="Who sees it" off="Everyone" on="Only me" choices value={choices.gmOnly} onChange={choices.setGmOnly} />}
        </>)}
      </>)}
      <Help>
        {persist
          ? aims
            ? (anchored ? 'Click where it points to place it for everyone.' : 'Click its square, then where it points.')
            : 'Click the map to place it for everyone.'
          : anchored ? 'Click the map to move it.' : 'Click the map to place the shape.'}
        {/* Cone and line pivot about the square clicked; a finger has no hover to aim with, nor an Alt key. */}
        {aims && ' ' + (anchored
          ? (coarsePointer ? 'Drag from its square to aim it.' : 'Move the pointer to aim it round that square.')
          : !snap ? 'Placed freely, off the grid.'
            : coarsePointer ? 'Snap Off places it freely, off the grid.' : 'Alt+click places it freely, off the grid.')}
      </Help>
      {anchored && <CardButton onClick={clearAnchor}>Clear placement</CardButton>}
      {/* Clear the placed areas: the GM's every one, a player's own. */}
      {(isGM ? areas.areas.length > 0 : areas.areas.some((a) => a.authorId === userId && areas.mayErase(a))) && (<>
        <Sep />
        <CardButton
          danger
          onClick={() => {
            if (!clearArmed) { setClearArmed(true); return; }
            setClearArmed(false);
            onCleared();
            areas.clear();
          }}
          onBlur={() => setClearArmed(false)}
        >
          {clearArmed ? 'Press again to clear' : isGM ? 'Clear all areas' : 'Clear my areas'}
        </CardButton>
      </>)}
    </>
  );
}
