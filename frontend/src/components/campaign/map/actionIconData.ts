// Added for Mistwarden on 2026-12-15 (brief S, action symbols).
/**
 * The symbols of game actions, movement kinds and turn situations (Dash, Hide,
 * Stand up, Climb, Surprised ...), on the same 24-unit glyph grid as the state
 * pictograms (stateIconData.ts), so ui/GlyphIcon draws both. A map of its OWN:
 * the names are never keys of KNOWN in utils/tokenStates.ts, where
 * conditionState looks every hand-typed condition up (an effect called "Help"
 * or "Jump" must not change on the map).
 *
 * Dodge and Fly are the state glyphs `dodging` and `wing`. The rest are Lucide
 * path data (ISC, see THIRD_PARTY_CREDITS.md) in the app's 1.6 px stroke, and
 * Stand up, drawn here as the opposite of the prone pictogram. Each glyph's
 * (x, y) puts the centre of its ink box in the middle of the 24-unit box.
 */
import { STATE_ICON_GLYPHS, type StateIconGlyph } from './stateIconData';

export const ACTION_ICON_GLYPHS = {
  dash: { x: 0, y: -0.5, parts: [{ d: 'M13 16a3 3 0 0 1 2.24 5' }, { d: 'M18 12h.01' }, { d: 'M18 21h-8a4 4 0 0 1-4-4 7 7 0 0 1 7-7h.2L9.6 6.4a1 1 0 1 1 2.8-2.8L15.8 7h.2c3.3 0 6 2.7 6 6v1a2 2 0 0 1-2 2h-1a3 3 0 0 0-3 3' }, { d: 'M20 8.54V4a2 2 0 1 0-4 0v3' }, { d: 'M7.612 12.524a3 3 0 1 0-1.6 4.3' }] },
  disengage: { x: 0, y: 0, parts: [{ d: 'm16 17 5-5-5-5' }, { d: 'M21 12H9' }, { d: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4' }] },
  help: { x: 0, y: 0.06, parts: [{ d: 'm11 17 2 2a1 1 0 1 0 3-3' }, { d: 'm14 14 2.5 2.5a1 1 0 1 0 3-3l-3.88-3.88a3 3 0 0 0-4.24 0l-.88.88a1 1 0 1 1-3-3l2.81-2.81a5.79 5.79 0 0 1 7.06-.87l.47.28a2 2 0 0 0 1.42.25L21 4' }, { d: 'm21 3 1 11h-2' }, { d: 'M3 3 2 14l6.5 6.5a1 1 0 1 0 3-3' }, { d: 'M3 4h8' }] },
  hide: { x: 0, y: 0.5, parts: [{ d: 'M18 11c-1.5 0-2.5.5-3 2' }, { d: 'M4 6a2 2 0 0 0-2 2v4a5 5 0 0 0 5 5 8 8 0 0 1 5 2 8 8 0 0 1 5-2 5 5 0 0 0 5-5V8a2 2 0 0 0-2-2h-3a8 8 0 0 0-5 2 8 8 0 0 0-5-2z' }, { d: 'M6 11c1.5 0 2.5.5 3 2' }] },
  ready: { x: 0, y: 0, parts: [{ d: 'M10.268 21a2 2 0 0 0 3.464 0' }, { d: 'M22 8c0-2.3-.8-4.3-2-6' }, { d: 'M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326' }, { d: 'M4 2C2.8 3.7 2 5.7 2 8' }] },
  search: { x: 0, y: 0, parts: [{ d: 'M10 10h4' }, { d: 'M19 7V4a1 1 0 0 0-1-1h-2a1 1 0 0 0-1 1v3' }, { d: 'M20 21a2 2 0 0 0 2-2v-3.851c0-1.39-2-2.962-2-4.829V8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v11a2 2 0 0 0 2 2z' }, { d: 'M 22 16 L 2 16' }, { d: 'M4 21a2 2 0 0 1-2-2v-3.851c0-1.39 2-2.962 2-4.829V8a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v11a2 2 0 0 1-2 2z' }, { d: 'M9 7V4a1 1 0 0 0-1-1H6a1 1 0 0 0-1 1v3' }] },
  useObject: { x: 0, y: -0.01, parts: [{ d: 'M12 22v-9' }, { d: 'M15.17 2.21a1.67 1.67 0 0 1 1.63 0L21 4.57a1.93 1.93 0 0 1 0 3.36L8.82 14.79a1.655 1.655 0 0 1-1.64 0L3 12.43a1.93 1.93 0 0 1 0-3.36z' }, { d: 'M20 13v3.87a2.06 2.06 0 0 1-1.11 1.83l-6 3.08a1.93 1.93 0 0 1-1.78 0l-6-3.08A2.06 2.06 0 0 1 4 16.87V13' }, { d: 'M21 12.43a1.93 1.93 0 0 0 0-3.36L8.83 2.2a1.64 1.64 0 0 0-1.63 0L3 4.57a1.93 1.93 0 0 0 0 3.36l12.18 6.86a1.636 1.636 0 0 0 1.63 0z' }] },
  grapple: { x: 0, y: 0, parts: [{ d: 'M12 6v16' }, { d: 'm19 13 2-1a9 9 0 0 1-18 0l2 1' }, { d: 'M9 11h6' }, { d: 'M10 4A2 2 0 1 0 14 4A2 2 0 1 0 10 4Z' }] },
  shove: { x: 0, y: 0, parts: [{ d: 'M17 12H3' }, { d: 'm11 18 6-6-6-6' }, { d: 'M21 5v14' }] },
  standUp: { x: 0, y: 0, parts: [{ d: 'M10 5A2 2 0 1 0 14 5A2 2 0 1 0 10 5Z' }, { d: 'M12 9v5.5M12 14.5l-3 6M12 14.5l3 6M7.5 11.5L12 10l4.5 1.5M4 21h16' }] },
  climb: { x: 0, y: 0, parts: [{ d: 'm8 3 4 8 5-5 5 15H2L8 3z' }, { d: 'M4.14 15.08c2.62-1.57 5.24-1.43 7.86.42 2.74 1.94 5.49 2 8.23.19' }] },
  swim: { x: 0, y: 0, parts: [{ d: 'M2 12q2.5 2 5 0t5 0 5 0 5 0' }, { d: 'M2 19q2.5 2 5 0t5 0 5 0 5 0' }, { d: 'M2 5q2.5 2 5 0t5 0 5 0 5 0' }] },
  surprised: { x: 0, y: 0, parts: [{ d: 'M7 18v-6a5 5 0 1 1 10 0v6' }, { d: 'M5 21a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-1a2 2 0 0 0-2-2H7a2 2 0 0 0-2 2z' }, { d: 'M21 12h1' }, { d: 'M18.5 4.5 18 5' }, { d: 'M2 12h1' }, { d: 'M12 2v1' }, { d: 'm4.929 4.929.707.707' }, { d: 'M12 12v6' }] },
  fall: { x: 0, y: 0, parts: [{ d: 'm7 6 5 5 5-5' }, { d: 'm7 13 5 5 5-5' }] },
  dodge: STATE_ICON_GLYPHS.dodging,
  fly: STATE_ICON_GLYPHS.wing,
  burrow: { x: 0, y: 0, parts: [{ d: 'M21.56 4.56a1.5 1.5 0 0 1 0 2.122l-.47.47a3 3 0 0 1-4.212-.03 3 3 0 0 1 0-4.243l.44-.44a1.5 1.5 0 0 1 2.121 0z' }, { d: 'M3 22a1 1 0 0 1-1-1v-3.586a1 1 0 0 1 .293-.707l3.355-3.355a1.205 1.205 0 0 1 1.704 0l3.296 3.296a1.205 1.205 0 0 1 0 1.704l-3.355 3.355a1 1 0 0 1-.707.293z' }, { d: 'm9 15 7.879-7.878' }] },
} satisfies Record<string, StateIconGlyph>;

export type ActionIconName = keyof typeof ACTION_ICON_GLYPHS;

/** Symbol size in the grey ring (px, 20 to 24): a glyph with less ink in its box is drawn larger, so every symbol weighs the same down a column. */
export const ACTION_ICON_SIZE: Record<ActionIconName, number> = {
  dash: 21, disengage: 22, help: 21, hide: 24, ready: 20, search: 21, useObject: 20, grapple: 21, shove: 24, standUp: 23, climb: 21, swim: 22, surprised: 20, fall: 24, dodge: 22, fly: 24, burrow: 21,
};
