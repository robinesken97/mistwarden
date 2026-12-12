/**
 * A sheet's Roll mode: Normal, Advantage or Disadvantage (Fortune and
 * Misfortune in Fantasy d20) for every d20 test a click or a tap on the
 * sheet rolls, until it is changed. The mode in force is the chosen segment
 * (ui/ChoiceSegments.tsx), in the warning colour while it is anything but Normal, so a mode left on
 * is seen. The sheet viewer holds it and shows this where the sheet rolls
 * and its system has the rule.
 */

import { useId } from 'react';
import { getModeLabels, ROLL_MODES, type RollMode } from '@/utils/rollModes';
import { SEGMENT_BUTTON, SEGMENT_OFF, SEGMENT_ON, SEGMENT_TRACK } from '@/components/ui/ChoiceSegments';

/** The chosen segment's look in the warning colour, for Advantage and Disadvantage. */
const WARNING_ON = 'bg-warning/20 font-semibold text-warning-ink ring-1 ring-inset ring-warning/50 shadow-[0_1px_2px_rgb(0_0_0/0.25)]';

/** A segment in the sheet's header: the house segment at the mockup's 12.5 px; on touch 16 px, with tighter tracking and padding so "Disadvantage" keeps room in a third of 360 px. */
const SHEET_SEGMENT = SEGMENT_BUTTON.replace('text-sm', 'text-[12.5px] pointer-coarse:text-base').replace('px-2', 'px-2 pointer-coarse:px-0.5 pointer-coarse:tracking-tight').replace('rounded-lg', 'rounded-[7px]').replace('min-h-8', 'min-h-7.5');

interface RollModeControlProps {
  mode: RollMode;
  onChange: (mode: RollMode) => void;
  gameSystem: string | null;
  className?: string;
  /**
   * The 5E sheet's header: no caption shown (a screen reader still hears
   * it), the segments filling the width, Normal filled in the sheet's accent.
   */
  sheet?: boolean;
}

export function RollModeControl({ mode, onChange, gameSystem, className = '', sheet = false }: RollModeControlProps) {
  const labelId = useId();
  const labels = getModeLabels(gameSystem);

  return (
    <div role="group" aria-labelledby={sheet ? undefined : labelId} aria-label={sheet ? 'Roll mode' : undefined} className={`flex flex-wrap items-center gap-x-2 gap-y-1 ${className}`}>
      {!sheet && <span id={labelId} className="text-xs text-warm-gray">Roll mode</span>}
      <div className={sheet ? 'grid w-full grid-cols-3 rounded-[10px] border border-ink/8 bg-ink/5 p-[3px]' : `inline-grid grid-flow-col auto-cols-fr ${SEGMENT_TRACK}`}>
        {ROLL_MODES.map((option) => {
          const pressed = option === mode;
          const look = !pressed ? SEGMENT_OFF : option === 'normal' ? (sheet ? 'bg-(--sheet-fill) font-semibold text-(--sheet-on-fill)' : SEGMENT_ON) : WARNING_ON;
          return (
            <button
              key={option}
              type="button"
              aria-pressed={pressed}
              onClick={() => onChange(option)}
              className={`${sheet ? SHEET_SEGMENT : SEGMENT_BUTTON} ${look}`}
            >
              {/* Trimmed to the cap height, so the label sits centred whatever the font (as CheckChip's). */}
              {sheet ? <span className="[text-box:trim-both_cap_alphabetic]">{labels[option]}</span> : labels[option]}
            </button>
          );
        })}
      </div>
    </div>
  );
}
