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

interface RollModeControlProps {
  mode: RollMode;
  onChange: (mode: RollMode) => void;
  gameSystem: string | null;
  className?: string;
}

export function RollModeControl({ mode, onChange, gameSystem, className = '' }: RollModeControlProps) {
  const labelId = useId();
  const labels = getModeLabels(gameSystem);

  return (
    <div role="group" aria-labelledby={labelId} className={`flex flex-wrap items-center gap-x-2 gap-y-1 ${className}`}>
      <span id={labelId} className="text-xs text-warm-gray">Roll mode</span>
      <div className={`inline-grid grid-flow-col auto-cols-fr ${SEGMENT_TRACK}`}>
        {ROLL_MODES.map((option) => {
          const pressed = option === mode;
          const look = !pressed ? SEGMENT_OFF : option === 'normal' ? SEGMENT_ON : WARNING_ON;
          return (
            <button
              key={option}
              type="button"
              aria-pressed={pressed}
              onClick={() => onChange(option)}
              className={`${SEGMENT_BUTTON} ${look}`}
            >
              {labels[option]}
            </button>
          );
        })}
      </div>
    </div>
  );
}
