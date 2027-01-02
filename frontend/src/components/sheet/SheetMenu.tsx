// Added for Mistwarden on 2026-12-23.
/**
 * The head's "..." and its menu: what the old sheet offered in its head, in four groups. Which entries stand is what
 * the host passes (a handler or nothing), so the rights are the old sheet's and the server still decides.
 */

import { useLayoutEffect, useRef, useState } from 'react';
import { MoreHorizontal } from 'lucide-react';
import FloatingLayer from '@/components/ui/FloatingLayer';
import IconButton from '@/components/ui/IconButton';
import { placeByAnchor } from '@/components/ui/anchorPanel';
import { moveFocus } from '@/components/ui/menu';
import { SwitchTrack } from '@/components/ui/SettingsBlocks';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { useOriginWords } from '@/hooks/useOriginWords';
import { cn } from '@/utils/cn';
import { getModeLabels } from '@/utils/rollModes';
import { INSPIRATION_MAX, inspirationCount } from '@/utils/inspiration';
import type { SheetCore } from './model/core';
import type { SheetProps } from './types';
import type { SheetWindow } from './SheetWindows';
import { xpText } from '@/utils/sheetMechanics';

interface Entry {
  label: string;
  /** Set: a switch in the row. */
  checked?: boolean;
  /** Muted at the row's end. */
  value?: string | number;
  /** A second line, where the row says why it is off. */
  sub?: string;
  disabled?: boolean;
  run?: () => void;
  /** A link in a new tab instead. */
  href?: string;
}

interface Props {
  props: SheetProps;
  core: SheetCore;
  onWindow: (window: SheetWindow) => void;
  onOpenLarge?: () => void;
  switchTo?: ReadonlyArray<{ name: string; run: () => void }>;
  /** How the sheet is shown here (useSheetView): switches, the menu stays open. */
  toggles?: ReadonlyArray<{ label: string; checked: boolean; run: () => void }>;
}

const CAP = '[text-box:trim-both_cap_alphabetic]';
const ROW = 'flex w-full cursor-pointer select-none items-center gap-2 rounded-lg px-3 text-left text-base leading-5 text-ink outline-none'
  + ' hover:bg-fill focus-visible:bg-fill'
  + ' disabled:cursor-default disabled:hover:bg-transparent';

/** The menu's groups; an empty one is left out. */
function groups({ props, core, onWindow, onOpenLarge, switchTo = [], toggles = [] }: Props, origin: string): Entry[][] {
  const { character, live, onLevelUp, levelUpDisabled, levelUpHint, onUndoLevelUp, onAllowLevelUp, levelUpAllowed, onChoicesChanged, onAdjustInspiration, inspirationAsPoints, advancement, onRest, onEdit, printable, rollMode = 'normal', onRollModeChange } = props;
  const { data } = core;
  // In a form only Biography, Roll mode, Edit, Print and Open large: the rest is the own sheet's, which waits.
  const own = !core.held;
  const points = inspirationCount(data.inspiration);
  const give: Entry[] = !own || !onAdjustInspiration ? [] : inspirationAsPoints
    ? [
      { label: 'Give Inspiration', value: points, disabled: points >= INSPIRATION_MAX, run: () => onAdjustInspiration(1) },
      { label: 'Take Inspiration', disabled: points === 0, run: () => onAdjustInspiration(-1) },
    ]
    : [{ label: points > 0 ? 'Take Inspiration' : 'Give Inspiration', run: () => onAdjustInspiration(points > 0 ? -1 : 1) }];
  const changes: Entry[] = !own ? [] : [
    ...(onLevelUp ? [{ label: 'Level up', disabled: levelUpDisabled, sub: levelUpDisabled && levelUpHint ? `${levelUpHint.replace(/\.$/, '')}.` : undefined, run: () => onLevelUp() }] : []),
    ...(onAllowLevelUp && (data.level ?? 1) < 20 ? [levelUpAllowed
      ? { label: `Take back level ${(data.level ?? 1) + 1}`, sub: 'The player may level up now.', run: () => onAllowLevelUp(false) }
      : { label: `Allow level ${(data.level ?? 1) + 1}`, sub: 'The player waits for you to level up.', run: () => onAllowLevelUp(true) }] : []),
    ...(onUndoLevelUp && data.levelUps?.length ? [{ label: 'Undo level-up', run: onUndoLevelUp }] : []),
    // Whoever may save the sheet: its owner and the GM.
    ...(onChoicesChanged ? [{ label: 'Update features', run: () => onWindow('features') }] : []),
    ...(live?.awardXp && advancement === 'xp' ? [{ label: 'Add XP', value: xpText(data.experiencePoints ?? 0), run: () => onWindow('xp') }] : []),
    ...give,
  ];
  // Armor Class, Speed and the hit point maximum are changed where they stand: in the head (Sheet.tsx, HitPointPanel.tsx).
  const rests: Entry[] = !onRest ? [] : [
    { label: 'Short rest', run: () => onRest('short') },
    { label: 'Long rest', run: () => onRest('long') },
  ];
  const sheet: Entry[] = [
    ...(onEdit ? [{ label: 'Edit', run: () => onEdit() }] : []),
    ...(onEdit && own ? [{ label: `Change class, ${origin} or background`, run: () => onEdit('class') }] : []),
    ...(printable ? [{ label: 'Print', href: `/characters/${character.id}/print` }] : []),
    ...(onOpenLarge ? [{ label: 'Open large', run: onOpenLarge }] : []),
  ];
  const always: Entry[] = [
    { label: 'Biography', run: () => onWindow('notes') },
    ...(onRollModeChange ? [{ label: 'Roll mode', value: getModeLabels(character.gameSystem)[rollMode], run: () => onWindow('rollMode') }] : []),
  ];
  return [switchTo.map(({ name, run }) => ({ label: `Switch to ${name}`, run })), [...toggles], always, rests, changes, sheet].filter((group) => group.length > 0);
}

export default function SheetMenu(props: Props) {
  const [open, setOpen] = useState(false);
  const words = useOriginWords();
  const button = useRef<HTMLButtonElement>(null);
  const close = () => setOpen(false);
  const panel = useFocusTrap(open, close);

  useLayoutEffect(() => {
    if (!open) return undefined;
    const place = () => {
      if (button.current && panel.current) placeByAnchor(button.current, panel.current, { end: true });
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [open, panel]);

  const row = (entry: Entry) => {
    const text = entry.sub ? (
      <span className="flex min-w-0 flex-col gap-1.5">
        <span className={cn(CAP, 'text-ink-muted')}>{entry.label}</span>
        <span className={cn(CAP, 'text-sm text-ink-muted')}>{entry.sub}</span>
      </span>
    ) : (
      <>
        <span className={cn(CAP, entry.disabled && 'text-ink-muted')}>{entry.label}</span>
        {entry.value !== undefined && <span className={cn(CAP, 'ml-auto text-sm text-ink-muted')}>{entry.value}</span>}
      </>
    );
    const className = cn(ROW, entry.sub ? 'min-h-14 py-2' : 'min-h-8 pointer-coarse:min-h-11');
    if (entry.checked !== undefined) {
      return (
        <button key={entry.label} type="button" role="menuitemcheckbox" aria-checked={entry.checked} onClick={entry.run} className={cn(className, 'group')}>
          <span className={CAP}>{entry.label}</span>
          <span className="ml-auto shrink-0"><SwitchTrack /></span>
        </button>
      );
    }
    return entry.href
      ? <a key={entry.label} role="menuitem" href={entry.href} target="_blank" rel="noopener" onClick={close} className={className}>{text}</a>
      : (
        <button key={entry.label} type="button" role="menuitem" disabled={entry.disabled} onClick={() => { close(); entry.run?.(); }} className={className}>
          {text}
        </button>
      );
  };

  return (
    <>
      <IconButton ref={button} ghost size="hit" icon={MoreHorizontal} label="Sheet menu" data-sheet-menu="" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)} />
      {open && (
        <FloatingLayer>
          {/* A press beside the menu closes it and reaches nothing under it. */}
          <div className="fixed inset-0 z-100" data-menu-backdrop="" onClick={close} onContextMenu={(e) => { e.preventDefault(); close(); }} />
          {/* The sketch hangs it on the button's lower edge, 8 px in from the button's right side. */}
          <div ref={panel} role="menu" aria-label="Sheet menu" onKeyDown={moveFocus}
            className="fixed left-0 top-0 z-100 -ml-2 w-[12.5rem] data-[side=bottom]:-mt-2 overflow-y-auto overscroll-contain rounded-xl border border-float-edge bg-surface p-1 shadow-[0_12px_32px_rgba(0,0,0,.6)]">
            {groups(props, words.one).map((group, i) => (
              <div key={group[0].label}>
                {i > 0 && <div role="separator" className="my-1 h-px bg-hairline" />}
                {group.map(row)}
              </div>
            ))}
          </div>
        </FloatingLayer>
      )}
    </>
  );
}
