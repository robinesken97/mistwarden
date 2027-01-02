import { useReducedMotionConfig, type TargetAndTransition } from 'framer-motion';

/** A notification rises 12 px into its place and on out of it, as the cards move (ui/slideAway.ts). */
export const TOAST_MOVE = { initial: { opacity: 0, y: 12 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.18, ease: 'easeOut' } } as const;
export const TOAST_EXIT: TargetAndTransition = { opacity: 0, y: -12 };

/**
 * An exit that moves, or only fades when the reader asked for less motion.
 *
 * Under App's `<MotionConfig reducedMotion="user">` framer-motion makes
 * transforms instant both ways. On the way in that cannot be seen, since the
 * element starts transparent; on the way out it jumped to its exit transform
 * and then faded there. Pass the exit as it should look with motion on.
 */
export function useMotionExit(exit: TargetAndTransition): TargetAndTransition {
  return useReducedMotionConfig() ? { opacity: 0 } : exit;
}
