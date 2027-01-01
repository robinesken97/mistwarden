/**
 * NpcRollPicker
 * GM-only floating modal that surfaces an NPC token's rollable options
 * (ability checks, saves, skills, attacks, damage) plus a free-form custom
 * roll input. Mirrors CharacterRollPicker for player-controlled tokens.
 * Drawn on the body (components/ui/FloatingLayer.tsx), where the panel
 * dividers cannot take the presses on it. On the compact layout it is a
 * full-height sheet (compact/BottomSheet.tsx) with rows a finger can press,
 * which closes itself: the popover's placing and closers are off there.
 */

import { Select } from '@/components/ui/Select';
import React, { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { Dices, X } from 'lucide-react';
import type { Token } from '@/types';
import type { RollOption, CharacterRolls } from '@/utils/characterRolls';
import { buildNpcRolls } from '@/utils/npcRolls';
import CustomRollFooter, { MODE_SELECT, usePickerScroll, AFTER_MODE, ROLL_ROWS, rollRow } from './CustomRollFooter';
import FloatingLayer from '@/components/ui/FloatingLayer';
import { flipOntoScreen } from '@/components/ui/menu';
import { menuOpened, menuShown, whenMenuOpens } from '@/components/ui/openMenus';
import { useCompactLayout } from '@/contexts/LayoutContext';
import { BottomSheet } from '@/components/campaign/compact/BottomSheet';
import { tokenPublicName } from '@/utils/tokenDisplayName';
import { applyRollMode, getModeLabels, ROLL_MODES, systemSupportsAdvantage, type RollMode } from '@/utils/rollModes';
import { BlockHeader } from '@/components/ui/Block';
import RollRowSymbol from '@/components/campaign/RollRowSymbol';
import { cn } from '@/utils/cn';
import { attackPressed, useCriticalDamage } from '@/utils/critDamage';
import { CLOSE_BUTTON_IN_ROW, DIALOG_HEAD_LINE, DialogHeading } from '@/components/ui/Modal';

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

interface NpcRollPickerProps {
  token: Token;
  /** Optional game system override. Defaults to "FIFTH_EDITION" for advantage UI. */
  gameSystem?: string | null;
  /**
   * Called with the expression, purpose, and the token's name. The name used to
   * be prefixed onto the purpose because the roll had nowhere else to carry it;
   * it now travels as the roll's subject instead, so the panel heads the entry
   * with the creature rather than with whoever pressed the button.
   */
  onRoll: (expression: string, purpose: string, characterName?: string) => void;
  onClose: () => void;
  anchorX: number;
  anchorY: number;
}

// ---------------------------------------------------------------------------
// Section
// ---------------------------------------------------------------------------

interface SectionProps {
  title: string;
  rolls: RollOption[];
  onRoll: (option: RollOption) => void;
  /** Rows a finger can press, in the compact layout's sheet. */
  compact?: boolean;
}

const Section: React.FC<SectionProps> = ({ title, rolls, onRoll, compact = false }) => {
  if (rolls.length === 0) return null;
  return (
    <div className={compact ? 'not-last:-mb-4' : 'not-last:-mb-2.5'}>
      <BlockHeader as="h4" tone="sub" className={cn('px-4', compact ? '[--sub-has:1rem]' : '[--sub-has:.625rem]')}>{title}</BlockHeader>
      <div className={ROLL_ROWS}>
        {rolls.map((opt, i) => (
          <button
            key={i}
            onClick={() => onRoll(opt)}
            className={rollRow(compact)}
          >
            <RollRowSymbol option={opt} />
            <span className="flex-1">{opt.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

export default function NpcRollPicker({
  token,
  gameSystem = 'FIFTH_EDITION',
  onRoll,
  onClose,
  anchorX,
  anchorY,
}: NpcRollPickerProps) {
  const compact = useCompactLayout();
  const pickerRef = useRef<HTMLDivElement>(null);
  const picker = usePickerScroll();
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);

  const [mode, setMode] = useState<RollMode>('normal');

  // The campaign's system decides what can be rolled from a stat block, not
  // just how the buttons are labelled. Horror d100 returns nothing and falls
  // through to the custom roll input below, rather than being offered 5E dice
  // for a game that has none.
  const rolls: CharacterRolls = useMemo(
    () => buildNpcRolls(token.statBlock ?? null, gameSystem ?? null),
    [token.statBlock, gameSystem]
  );

  const hasAdvantage = systemSupportsAdvantage(gameSystem ?? null);
  const modeLabels = getModeLabels(gameSystem ?? null);

  const hasAnyRolls =
    rolls.abilities.length > 0 ||
    rolls.skills.length > 0 ||
    rolls.savingThrows.length > 0 ||
    rolls.combat.length > 0;

  // Position picker, flipping if needed
  useEffect(() => {
    if (compact || !pickerRef.current) return;
    const rect = pickerRef.current.getBoundingClientRect();
    setPos(flipOntoScreen({ x: anchorX, y: anchorY }, rect, { width: window.innerWidth, height: window.innerHeight }, 8));
  }, [anchorX, anchorY, hasAnyRolls, compact]);

  // A menu on the screen while it is open, so the tap on the map that
  // closes it is not the first of a double tap to ping. Its opening closes
  // any other menu, and another's opening closes it, from after its own: a
  // long-press that opens one brings no mousedown here (openMenus.ts).
  useEffect(() => {
    menuOpened();
    return menuShown();
  }, []);
  const closeOnOtherMenu = useEffectEvent(() => onClose());
  useEffect(() => whenMenuOpens(() => closeOnOtherMenu()), []);

  // Close on click outside
  useEffect(() => {
    if (compact) return;
    const handler = (e: MouseEvent) => {
      if (pickerRef.current && !pickerRef.current.contains(e.target as Node)) onClose();
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [onClose, compact]);

  // Close on Escape, which is used up: the map hears keys after this and
  // would otherwise also put its tool away on the same press.
  useEffect(() => {
    if (compact) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      onClose();
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [onClose, compact]);

  // 5E: the damage of the attack that was just a critical hit rolls its dice twice.
  const critical = useCriticalDamage(token.id);
  const combat = (gameSystem ?? 'FIFTH_EDITION') === 'FIFTH_EDITION' ? rolls.combat.map(critical) : rolls.combat;

  const handleRollOption = (opt: RollOption) => {
    const { expression, purpose } = opt.supportsAdvantage
      ? applyRollMode(opt.expression, opt.purpose, mode, gameSystem ?? null)
      : opt;
    attackPressed(token.id, purpose);
    onRoll(expression, purpose, tokenPublicName(token));
    onClose();
  };


  // Everything below the popover's header: the sheet on the compact layout
  // draws the same under its own.
  const body = (
    <>
      {/* Roll Mode Selector (d20 systems only) */}
      {hasAdvantage && hasAnyRolls && (
        <div className="shrink-0 flex items-center justify-between gap-2 px-4 pt-[.5625rem] pb-1">
          <span className="text-sm font-semibold text-ink [text-box:trim-both_cap_alphabetic]">Roll mode</span>
          <Select aria-label="Roll mode" value={mode} onChange={(e) => setMode(e.target.value as RollMode)} className={cn(MODE_SELECT, mode !== 'normal' && 'text-warning-ink')}>
            {ROLL_MODES.map((m) => <option key={m} value={m}>{modeLabels[m]}</option>)}
          </Select>
        </div>
      )}

      {/* Content */}
      <div ref={picker.ref} className={cn(picker.className, compact && 'overscroll-contain', hasAdvantage && AFTER_MODE)}>
        {!hasAnyRolls && (
          <div className="px-4 py-4 text-sm text-ink-muted text-center">
            No stat block on this token.
            <br />
            <span>Add one via Edit Token, or use a custom roll below.</span>
          </div>
        )}

        {hasAnyRolls && (
          <div>
            <Section title="Abilities"     rolls={rolls.abilities}    onRoll={handleRollOption} compact={compact} />
            <Section title="Saving throws" rolls={rolls.savingThrows} onRoll={handleRollOption} compact={compact} />
            <Section title="Skills"        rolls={rolls.skills}       onRoll={handleRollOption} compact={compact} />
            <Section title="Combat"        rolls={combat}             onRoll={handleRollOption} compact={compact} />
            {/* Always empty for a creature — a stat block has no pool to spend —
                but listed so the two pickers show the same categories. */}
            <Section title="Hit dice"      rolls={rolls.hitDice}      onRoll={handleRollOption} compact={compact} />
          </div>
        )}
      </div>

      <CustomRollFooter
        onRoll={(expression, purpose) => { onRoll(expression, purpose, tokenPublicName(token)); onClose(); }}
      />
    </>
  );

  if (compact) {
    return (
      <BottomSheet open icon={Dices} title={`Roll for ${token.name}`} height="full" onClose={onClose}>
        <div className="mt-3.5 flex h-[calc(100%-.875rem)] min-h-0 flex-col border-t border-hairline">{body}</div>
      </BottomSheet>
    );
  }

  return (
    <FloatingLayer>
      <div
        ref={pickerRef}
        className="fixed z-60 bg-surface border border-float-edge rounded-xl shadow-2xl overflow-hidden flex flex-col"
        style={{
          left:       pos ? pos.x : anchorX,
          top:        pos ? pos.y : anchorY,
          visibility: pos ? 'visible' : 'hidden',
          // One width, so that the place worked out from its first size holds.
          width:      'min(360px, calc(100vw - 1rem))',
          maxHeight:  'calc(100dvh - 1rem)',
        }}
      >
        <div className="shrink-0 px-4 pt-4">
          <div data-modal-head-box="" className={cn(DIALOG_HEAD_LINE, 'flex items-center justify-between gap-u8')}>
            <DialogHeading icon={Dices} title={`Roll for ${token.name}`} />
            <button type="button" onClick={onClose} aria-label="Close" className={cn(CLOSE_BUTTON_IN_ROW, '-my-0.5')}><X aria-hidden="true" /></button>
          </div>
        </div>

        {body}
      </div>
    </FloatingLayer>
  );
}
