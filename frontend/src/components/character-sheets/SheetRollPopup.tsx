/**
 * A character sheet's roll menu: one d20 test (a check, a save, a skill, an
 * attack) as Normal, Advantage or Disadvantage, as the sheet's system names
 * them (Fortune and Misfortune in Fantasy d20). Every sheet that rolls
 * with advantage opens this one, over the stat.
 *
 * - It opens at the pointer or the finger, on the other side of it where it
 *   would run off the screen, and always inside the screen (taller than
 *   the screen, it scrolls).
 * - It closes on a press anywhere else. That is a pointerdown, which a
 *   finger, a pen and a mouse all send as they land; a mousedown alone is
 *   what iOS sends as the finger of a long-press lifts, and must not close
 *   the menu that long-press opened.
 * - Escape closes it, and the sheet under it stays open: it is a dialog of
 *   its own to the focus trap, which gives a key to the top one only.
 * - It is drawn on the body (components/ui/FloatingLayer.tsx), as the map's,
 *   the roster's and the tracker's menus are, so no ancestor's transform can
 *   hold it and no panel divider can take a press on it.
 */

import { useEffect, useId, useLayoutEffect, useState, type KeyboardEvent } from 'react';
import { Dices } from 'lucide-react';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import FloatingLayer from '@/components/ui/FloatingLayer';
import { applyRollMode, getModeLabels, ROLL_MODES } from '@/utils/rollModes';
import { DieButton } from '@/components/ui/DieButton';
import { formatFormula } from '@/utils/rollFormula';

export interface RollPoint { clientX: number; clientY: number }

export interface SheetRollPopupProps {
  /** Where it opens: the pointer of a right-click, the finger of a long-press. */
  at: RollPoint;
  /** The test as a Normal roll, `1d20+5`. */
  expression: string;
  purpose: string;
  /** How the bonus is made up, shown under the heading. */
  breakdown?: string;
  gameSystem: string | null;
  onRoll: (expression: string, purpose: string) => void;
  /** One-tap situations (Mistwarden, 2026-12-12): each rolls at once as the rules make it, "Fear source in sight" and the like. */
  situations?: ReadonlyArray<{ label: string; expression: string; purpose: string }>;
  /** The character's unused foretold d20s, for a plain d20 test: each one is a pill that uses it as the d20, as Normal (advantage does not apply). */
  foretold?: readonly number[];
  onForetold?: (value: number) => void;
  /**
   * What a feature, a granted die or an extra d20 can add to this roll (Mistwarden, 2026-12-13): one row each under the modes, each a menu
   * item that rolls it at once. Absent or empty: the menu is as it was.
   */
  dice?: ReadonlyArray<{ key: string; label: string }>;
  onDie?: (key: string) => void;
  /** Offers "Advantage (use Inspiration)": rolls with advantage, given the roll to make (Mistwarden, 2026-12-07). */
  onInspiredAdvantage?: (expression: string, purpose: string) => void;
  onClose: () => void;
}

/** How far inside the screen's edge it always stays. */
const EDGE_PX = 8;

interface Size { width: number; height: number }

/**
 * Where its top-left corner goes: at the point, or the other side of it
 * where it would run off the screen, and never nearer an edge than EDGE_PX.
 */
export function placeRollPopup(at: RollPoint, size: Size, screen: Size): { left: number; top: number } {
  const along = (point: number, length: number, room: number) => {
    const start = point + length > room - EDGE_PX ? point - length : point;
    return Math.max(EDGE_PX, Math.min(start, room - length - EDGE_PX));
  };
  return { left: along(at.clientX, size.width, screen.width), top: along(at.clientY, size.height, screen.height) };
}

export function SheetRollPopup({ at, expression, purpose, breakdown, gameSystem, onRoll, situations, foretold, onForetold, dice, onDie, onInspiredAdvantage, onClose }: SheetRollPopupProps) {
  const ref = useFocusTrap(true, onClose);
  const breakdownId = useId();
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  const labels = getModeLabels(gameSystem);

  // Measured before it is painted, so it never shows where it would not fit.
  useLayoutEffect(() => {
    const menu = ref.current;
    if (!menu) return;
    const { width, height } = menu.getBoundingClientRect();
    setPlace(placeRollPopup(at, { width, height }, { width: window.innerWidth, height: window.innerHeight }));
  }, [ref, at]);

  // In the capture phase, so a control that stops its own pointerdown still
  // closes it.
  useEffect(() => {
    const onPress = (event: PointerEvent) => {
      if (event.target instanceof Node && ref.current?.contains(event.target)) return;
      onClose();
    };
    document.addEventListener('pointerdown', onPress, true);
    return () => document.removeEventListener('pointerdown', onPress, true);
  }, [ref, onClose]);

  // A menu's arrow keys, Home and End; Tab moves through it too.
  const moveFocus = (event: KeyboardEvent<HTMLDivElement>) => {
    const items = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]')];
    const now = items.findIndex((item) => item === document.activeElement);
    const next = {
      ArrowDown: (now + 1) % items.length,
      ArrowUp: (now - 1 + items.length) % items.length,
      Home: 0,
      End: items.length - 1,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    items[next]?.focus();
  };

  return (
    <FloatingLayer>
      <div
        ref={ref}
        role="menu"
        aria-label={purpose}
        aria-describedby={breakdown ? breakdownId : undefined}
        onKeyDown={moveFocus}
        className="fixed z-60 min-w-45 max-w-[calc(100vw-1rem)] max-h-[calc(100dvh-1rem)] bg-paper border border-ink/10 rounded-lg shadow-xl overflow-y-auto overscroll-contain"
        style={{ left: place?.left ?? at.clientX, top: place?.top ?? at.clientY, visibility: place ? 'visible' : 'hidden' }}
      >
        <div aria-hidden="true" className="px-3 py-2 bg-accent text-accent-text text-xs font-semibold truncate">
          {purpose}
        </div>
        {/* The roll block (approved mock, 2026-12-13): the die that rolls it, as Normal, left of the formula, how the bonus is made up under it. Its button is a menu item that rolls what the Normal item below does. */}
        <div className="grid grid-cols-[44px_minmax(0,1fr)] items-center gap-x-3 px-3 pb-1 pt-3">
          <DieButton
            expression={expression}
            role="menuitem"
            onClick={() => {
              const roll = applyRollMode(expression, purpose, 'normal', gameSystem);
              onRoll(roll.expression, roll.purpose);
              onClose();
            }}
          />
          <div>
            <div className="text-xl leading-6 font-bold text-ink lining-nums tabular-nums">{formatFormula(expression)}</div>
            {breakdown && <div id={breakdownId} className="mt-1.5 text-[13px] leading-[18px] text-ink-secondary lining-nums tabular-nums whitespace-pre-line">{breakdown}</div>}
          </div>
        </div>
        {[...ROLL_MODES, ...(onInspiredAdvantage ? ['inspired' as const] : [])].map((mode) => {
          const roll = applyRollMode(expression, purpose, mode === 'inspired' ? 'advantage' : mode, gameSystem);
          return (
            <button
              key={mode}
              type="button"
              role="menuitem"
              onClick={() => {
                (mode === 'inspired' ? onInspiredAdvantage! : onRoll)(roll.expression, roll.purpose);
                onClose();
              }}
              className="w-full flex items-center gap-2 px-3 py-2 pointer-coarse:min-h-11 text-sm text-ink-secondary hover:bg-accent/10 focus-visible:bg-accent/10 transition-colors text-left"
            >
              <Dices className="w-3.5 h-3.5 text-accent-ink shrink-0" aria-hidden="true" />
              {mode === 'inspired' ? `${labels.advantage} (use Inspiration)` : labels[mode]}
            </button>
          );
        })}
        {situations && situations.length > 0 && (
          <div data-roll-situation className="flex flex-wrap gap-2 px-3 py-2 border-t border-ink/10">
            {situations.map((s) => (
              <button key={s.label} type="button" role="menuitem" title={s.purpose} onClick={() => { onRoll(s.expression, s.purpose); onClose(); }}
                className="inline-flex h-9 shrink-0 items-center justify-center whitespace-nowrap rounded-full border border-ink/20 px-3 text-sm font-medium text-ink-secondary transition-colors hover:border-brand hover:bg-brand/15 hover:text-brand-ink pointer-coarse:h-11 pointer-coarse:text-base focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand">
                <span className="[text-box:trim-both_cap_alphabetic]">{s.label}</span>
              </button>
            ))}
          </div>
        )}
        {dice && dice.length > 0 && onDie && (
          <div data-roll-dice className="border-t border-ink/10">
            {dice.map((row) => (
              <button
                key={row.key}
                type="button"
                role="menuitem"
                onClick={() => { onDie(row.key); onClose(); }}
                className="w-full flex items-center gap-2 px-3 py-2 pointer-coarse:min-h-11 text-sm text-ink-secondary hover:bg-accent/10 focus-visible:bg-accent/10 transition-colors text-left"
              >
                <Dices className="w-3.5 h-3.5 text-accent-ink shrink-0" aria-hidden="true" />
                {row.label}
              </button>
            ))}
          </div>
        )}
        {foretold && foretold.length > 0 && onForetold && (
          <div data-roll-foretold className="flex items-center gap-2 border-t border-ink/10 px-3 py-2">
            <span className="text-sm text-ink-secondary">Foretold</span>
            {foretold.map((value, i) => (
              <button key={`${i}-${value}`} type="button" role="menuitem" aria-label={`Use foretold ${value} as the d20`} title={`Use ${value} as the d20`}
                onClick={() => { onForetold(value); onClose(); }}
                className="inline-flex h-9 min-w-9 shrink-0 items-center justify-center rounded-full border border-brand bg-brand/15 px-2 text-sm font-semibold text-brand-ink lining-nums tabular-nums transition-colors hover:bg-brand/25 pointer-coarse:h-11 pointer-coarse:min-w-11 pointer-coarse:text-base focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand">
                <span className="[text-box:trim-both_cap_alphabetic]">{value}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </FloatingLayer>
  );
}
