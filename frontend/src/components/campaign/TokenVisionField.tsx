/**
 * TokenVisionField
 * The one control for a token's sense radius (darkvision, blindsight,
 * truesight), used wherever a token is edited (the Token Manager when
 * placing, the Quick Editor afterwards), so the label, the hint and the
 * bounds are written once.
 *
 * Mistwarden, 2026-12-14 (p09, approved sense mock, round 7): a block of its
 * own, the label as a block header, then one row on one centre line: the
 * number in a 56 px box, "Sheet: 60 ft", and Apply in a fixed 80 px slot that
 * keeps its width when empty; the note under it.
 *
 * A form that saves later listens to `onChange`, every keystroke. An editor
 * that saves at once listens to `onCommit`, which fires on blur or Enter with
 * the final value, so typing "12" is one save, not one per digit.
 */

import { useEffect, useId, useState } from 'react';
import Button from '@/components/ui/Button';
import { Block, Hint } from '@/components/ui/Block';
import { api } from '@/services/api';
import { GameSystem } from '@/types';
import { senseSquares, sheetSenseFeet, type TokenSense } from '@/utils/senses';

export const MAX_SIGHT_RADIUS = 200;

/**
 * Feet as squares on a map of this scale, the way the server converts the
 * sheet's darkvision for a linked token (routes/characters.ts), so the two
 * agree on whether the token already has it. Not rounded: 60 ft at 25 ft a
 * square is 2.4.
 */
export const squaresForFeet = senseSquares;

/**
 * The linked character's 5E sheet, for the GM's token editors: the
 * campaign's character list carries no sheets, so the one character is
 * fetched. Undefined while loading, on failure, for no character or for
 * another game system.
 *
 * shortcut: a plain fetch, not react-query, so the token editors need no
 * QueryClient (nor their tests); refetched only when the id changes. Move to
 * a query hook if the sheet is wanted live while an editor stays open.
 */
export function useLinkedSheet(characterId: string | null | undefined): unknown {
  const [loaded, setLoaded] = useState<{ id: string; sheet: unknown }>();
  useEffect(() => {
    if (!characterId) return;
    let live = true;
    Promise.resolve()
      .then(() => api.getCharacter(characterId))
      .then(({ character }) => {
        if (live) setLoaded({ id: characterId, sheet: character?.gameSystem === GameSystem.FIFTH_EDITION ? character.data ?? {} : undefined });
      })
      .catch(() => { /* no hint: the DM sets the senses by hand */ });
    return () => { live = false; };
  }, [characterId]);
  return characterId && loaded?.id === characterId ? loaded.sheet : undefined;
}

/** The linked character's sheet darkvision in feet, or undefined for none (the Token Manager's place form). */
export function useSheetDarkvisionFeet(characterId: string | null | undefined): number | undefined {
  const sheet = useLinkedSheet(characterId);
  return sheet === undefined ? undefined : sheetSenseFeet(sheet, 'darkvision') || undefined;
}

/** Each sense's words: the label, the screen reader's name, the example of the note, and its note. */
const SENSE_TEXT: Record<TokenSense, { label: string; example: number; note: string }> = {
  darkvision: { label: 'Darkvision', example: 12, note: 'How far this token makes things out with no light.' },
  blindsight: { label: 'Blindsight', example: 2, note: 'How far it senses without sight, through walls too.' },
  truesight: { label: 'Truesight', example: 6, note: 'How far it sees in the dark, sees invisible things and sees through illusions.' },
};

interface TokenVisionFieldProps {
  /** Which sense the field holds; darkvision when not given. */
  sense?: TokenSense;
  /** The radius in grid squares; 0 = none. */
  value: number;
  /** The map's scale, so the hint's feet are right for it (12 squares is 60 ft only at 5). */
  feetPerSquare: number;
  onChange?: (squares: number) => void;
  onCommit?: (squares: number) => void;
  disabled?: boolean;
  /**
   * What the linked character's sheet says of the sense, in feet; 0 when it
   * says none ("Sheet: none"), undefined for no sheet (no words). When it is
   * not what the field holds, Apply puts it on the token: a player may enter
   * it on their own sheet, and only the GM may put it on the token.
   */
  sheetFeet?: number;
  /**
   * In a form of small grey labels (the Token Manager's place form): the
   * label, its gap and the note in that form's style. Otherwise a block under
   * a section header (round 7b): the label muted 14, subordinate to the header.
   */
  form?: boolean;
}

/** A whole number of squares within the bounds, or null for nonsense. */
function squaresFrom(raw: string): number | null {
  const n = Math.round(Number(raw));
  if (!Number.isFinite(n)) return null;
  return Math.max(0, Math.min(MAX_SIGHT_RADIUS, n));
}

/** Words centred on their cap height (text-box; Safari 17 centres the line box). */
const CAP = '[text-box:trim-both_cap_alphabetic]';
/** A field label: cap top to the bottom of its hanging letters (as SettingsField), so the 12 px to the row are measured from its ink. */
const LABEL = '[text-box:trim-both_cap_text]';

export default function TokenVisionField({ sense = 'darkvision', value, feetPerSquare, onChange, onCommit, disabled, sheetFeet, form = false }: TokenVisionFieldProps) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => { setDraft(String(value)); }, [value]);
  const id = useId();
  const text = SENSE_TEXT[sense];

  const commit = () => {
    // A sight the sheet set need not be whole (60 ft at 25 ft a square is
    // 2.4); leaving the box untouched must not round it.
    if (draft.trim() !== '' && Number(draft) === value) return;
    const squares = squaresFrom(draft);
    if (squares === null) { setDraft(String(value)); return; }
    setDraft(String(squares));
    if (squares !== value) onCommit?.(squares);
  };

  const sheetSquares = sheetFeet ? squaresForFeet(sheetFeet, feetPerSquare) : undefined;
  const applySheet = () => {
    if (sheetSquares === undefined) return;
    setDraft(String(sheetSquares));
    onChange?.(sheetSquares);
    onCommit?.(sheetSquares);
  };

  const note = (
    <>
      {text.note} 0 is none, {text.example} is {text.example * feetPerSquare} ft on this map.
      {sense === 'darkvision' && ' Lit things are seen at any distance.'}
      {sense === 'darkvision' && sheetFeet !== undefined && ' Apply copies the sheet value.'}
    </>
  );
  const row = (
    <div className="grid grid-cols-[3.5rem_minmax(0,1fr)_5rem] items-center gap-3">
      <input
        id={id}
        type="number"
        min={0}
        max={MAX_SIGHT_RADIUS}
        step={1}
        value={draft}
        disabled={disabled}
        onChange={(e) => {
          setDraft(e.target.value);
          const squares = squaresFrom(e.target.value);
          if (squares !== null) onChange?.(squares);
        }}
        onBlur={commit}
        onKeyDown={(e) => { if (e.key === 'Enter') commit(); }}
        aria-label={`${text.label} in grid squares`}
        className="input-field-number h-11 w-14 rounded-xl bg-fill px-3 text-base tabular-nums text-ink outline-none focus-visible:outline-2 focus-visible:outline-brand disabled:opacity-50"
      />
      <span className={`min-w-0 text-[13px] leading-[18px] text-ink-muted ${CAP}`}>
        {sheetFeet === undefined ? null : sheetFeet > 0 ? `Sheet: ${sheetFeet} ft` : 'Sheet: none'}
      </span>
      {/* The Apply slot keeps its width when empty, so the rows line up. */}
      {sheetSquares !== undefined && Math.abs(sheetSquares - value) > 1e-9 ? (
        <Button
          variant="soft"
          className="w-full px-0!"
          onClick={applySheet}
          disabled={disabled}
          aria-label={`Apply the sheet's ${text.label.toLowerCase()}, ${sheetFeet} ft`}
        >
          Apply
        </Button>
      ) : <span />}
    </div>
  );

  if (form) {
    return (
      <div>
        <label htmlFor={id} className="text-xs text-stone-gray font-medium block mb-u4">{text.label} (squares)</label>
        {row}
        <p className="text-xs text-stone-gray mt-1">{note}</p>
      </div>
    );
  }
  return (
    <Block>
      {/* Round 7b (as aura-zone): a field label under a section header is muted 14, the header stays 16/600. */}
      <label htmlFor={id} className="flex items-center text-sm text-ink-muted"><span className={LABEL}>{text.label} (squares)</span></label>
      {row}
      <Hint>{note}</Hint>
    </Block>
  );
}
