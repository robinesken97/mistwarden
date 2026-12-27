// Added for Mistwarden on 2026-12-26.
// ============================================
// useSheetPull: a sheet from the bottom closes when its handle is pulled down (ActionSheet, Modal's phone sheet). The motion
// goes on the sheet's motion.div, the grip over its head (the sheet is the positioned box; a button in the head stands over
// the grip with z-20). `onClose` is the X's own path, so a window that asks before it loses input asks here too: the sheet
// springs back meanwhile. Off (a window that cannot be closed, a sheet at the side), nothing drags.
// ============================================

import { useDragControls, type HTMLMotionProps } from 'framer-motion';
import { cn } from '@/utils/cn';

export function useSheetPull(onClose: () => void, enabled: boolean, gripClassName?: string) {
  const controls = useDragControls();
  const motionProps: Pick<HTMLMotionProps<'div'>, 'drag' | 'dragControls' | 'dragListener' | 'dragConstraints' | 'dragElastic' | 'onDragEnd'> = {
    drag: enabled ? 'y' : false,
    dragControls: controls,
    dragListener: false,
    dragConstraints: { top: 0, bottom: 0 },
    dragElastic: { top: 0, bottom: 1 },
    onDragEnd: (_, { offset, velocity }) => { if (offset.y > 80 || velocity.y > 500) onClose(); },
  };
  const grip = enabled && <div data-sheet-handle="" aria-hidden="true" onPointerDown={(event) => controls.start(event)} className={cn('absolute inset-x-0 top-0 z-10 h-11 cursor-grab touch-none', gripClassName)} />;
  return { motionProps, grip };
}
