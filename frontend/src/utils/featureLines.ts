import type { FeatureOrigin } from './rules/effects/srdFeatures';

/**
 * One sentence of at most 80 characters on what a feature does, for page one
 * of the printed sheet. Returns nothing until the lines of branch
 * claude/feature-lines (PR 737) are in dev.
 */
export const featureLine: (name: string, about: { origin?: FeatureOrigin; level?: number; text?: string }) => string | undefined = () => undefined;
