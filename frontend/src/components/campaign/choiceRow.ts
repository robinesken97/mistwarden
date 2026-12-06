import { SEGMENT_OFF, SEGMENT_ON, SEGMENT_TRACK } from '@/components/ui/ChoiceSegments';

// A row of a fixed number of choices (token type, display mode, disposition,
// size, layer) drawn as segments (ui/ChoiceSegments.tsx): equal columns in a
// tinted track flush with both edges, the chosen one tinted and ringed, and a
// label that keeps 8 px from each edge and wraps to a second line before it
// would touch one (at the panel's 260 px minimum).
export const CHOICE_ROW = `grid grid-flow-col auto-cols-fr ${SEGMENT_TRACK}`;
export const CHOICE_BTN = 'touch-target min-h-8 min-w-0 px-2 py-1.5 text-center text-xs leading-tight text-balance rounded-lg transition-[color,background-color,box-shadow] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand';
export const CHOICE_ON = SEGMENT_ON;
export const CHOICE_OFF = SEGMENT_OFF;
