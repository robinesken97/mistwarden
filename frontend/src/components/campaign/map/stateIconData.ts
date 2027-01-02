// Added for Mistwarden on 2026-12-13. The approved state pictograms (token design, 13.12.), centred on their ink box.
/**
 * The state pictograms on a 24-unit grid, as SVG path data: each glyph's own
 * strokes (or fills), and the offset (x, y) of the 24 x 24 box that puts the
 * glyph's bounding box in the middle of its badge. Drawn with a 1.75 px
 * stroke whatever the size (map/stateBadges.ts).
 */
/** `solid`: a filled shape without a stroke, its holes cut out (even-odd); `edge`: a stroke of that many px added round a solid shape (it keeps its width at any size), to thicken a thin outline; `w`: a stroke in the glyph's own units, so it thins with the size. `edge` and `w` only where ui/GlyphIcon draws it, not on the map. */
export interface StateIconPart { d: string; fill?: true; dash?: number[]; solid?: true; edge?: number; w?: number }
/** `ink`: the drawing's left and right edge in the path's own coordinates (stroke included), for a caller that sets the symbol beside a word and wants the box as wide as the ink (GlyphIcon `trim`). */
export interface StateIconGlyph { x: number; y: number; parts: StateIconPart[]; ink?: readonly [number, number]; /** The view box's side, 24 without it: smaller draws the glyph larger, so its ink matches the symbols beside it. */ box?: number }

export const STATE_ICON_GLYPHS = {
  poisoned: { x: 0, y: -0.5, parts: [{ d: 'M12 3c3.5 4.5 6 7.5 6 11a6 6 0 0 1-12 0c0-3.5 2.5-6.5 6-11z' }, { d: 'M9 14A1.2 1.2 0 1 0 11.4 14A1.2 1.2 0 1 0 9 14Z' }, { d: 'M13.2 16.5A0.8 0.8 0 1 0 14.8 16.5A0.8 0.8 0 1 0 13.2 16.5Z' }], ink: [5, 19] },
  prone: { x: 0, y: 4, parts: [{ d: 'M3.5 14A2 2 0 1 0 7.5 14A2 2 0 1 0 3.5 14Z' }, { d: 'M8 16h8l4-3M16 16l4 3M8 16l-1-4M3 20h18' }] },
  frightened: { x: 0, y: -1.5, parts: [{ d: 'M12 3a7 7 0 0 0-7 7c0 2.5 1.2 4 3 5v3h8v-3c1.8-1 3-2.5 3-5a7 7 0 0 0-7-7z' }, { d: 'M8.2 10.5A1.3 1.3 0 1 0 10.8 10.5A1.3 1.3 0 1 0 8.2 10.5Z' }, { d: 'M13.2 10.5A1.3 1.3 0 1 0 15.8 10.5A1.3 1.3 0 1 0 13.2 10.5Z' }, { d: 'M12 13.5v1.5M10.5 18v-2M13.5 18v-2' }], ink: [4, 20] },
  // lucide's heart-handshake (Animal Friendship's symbol too): a bare heart is hit points.
  charmed: { x: 0, y: 0.5, parts: [{ d: 'M19.414 14.414C21 12.828 22 11.5 22 9.5a5.5 5.5 0 0 0-9.591-3.676.6.6 0 0 1-.818.001A5.5 5.5 0 0 0 2 9.5c0 2.3 1.5 4 3 5.5l5.535 5.362a2 2 0 0 0 2.879.052 2.12 2.12 0 0 0-.004-3 2.124 2.124 0 1 0 3-3 2.124 2.124 0 0 0 3.004 0 2 2 0 0 0 0-2.828l-1.881-1.882a2.41 2.41 0 0 0-3.409 0l-1.71 1.71a2 2 0 0 1-2.828 0 2 2 0 0 1 0-2.828l2.823-2.762' }], ink: [1, 23] },
  concentrating: { x: 0, y: 0, parts: [{ d: 'M3 12A9 9 0 1 0 21 12A9 9 0 1 0 3 12Z' }, { d: 'M7.5 12A4.5 4.5 0 1 0 16.5 12A4.5 4.5 0 1 0 7.5 12Z' }, { d: 'M12 12h.01' }], ink: [2.2, 21.8] },
  blinded: { x: 0, y: 0, parts: [{ d: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z' }, { d: 'M9.5 12A2.5 2.5 0 1 0 14.5 12A2.5 2.5 0 1 0 9.5 12Z' }, { d: 'M4 4l16 16' }] },
  stunned: { x: 0, y: 0, parts: [{ d: 'M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5L18 18M18 6l-2.5 2.5M8.5 15.5L6 18' }, { d: 'M10.5 12A1.5 1.5 0 1 0 13.5 12A1.5 1.5 0 1 0 10.5 12Z' }] },
  paralyzed: { x: -0.5, y: 0, parts: [{ d: 'M13 2L5 14h6l-1 8 8-12h-6l1-8z' }], ink: [2.8, 19.2] },
  restrained: { x: 0, y: 0, parts: [{ d: 'M6 8.5H10A3.5 3.5 0 0 1 13.5 12V12A3.5 3.5 0 0 1 10 15.5H6A3.5 3.5 0 0 1 2.5 12V12A3.5 3.5 0 0 1 6 8.5Z' }, { d: 'M14 8.5H18A3.5 3.5 0 0 1 21.5 12V12A3.5 3.5 0 0 1 18 15.5H14A3.5 3.5 0 0 1 10.5 12V12A3.5 3.5 0 0 1 14 8.5Z' }] },
  grappled: { x: -2.06, y: 0.25, parts: [{ d: 'M8 12V6.5a1.5 1.5 0 0 1 3 0V11M11 10.5V5a1.5 1.5 0 0 1 3 0v5.5M14 10V6.5a1.5 1.5 0 0 1 3 0V15a6 6 0 0 1-6 6h-1a5 5 0 0 1-4-2l-3-4.5a1.5 1.5 0 0 1 2.4-1.7L8 14' }], ink: [1.9, 18] },
  invisible: { x: 0, y: 0, parts: [{ d: 'M3.5 12A8.5 8.5 0 1 0 20.5 12A8.5 8.5 0 1 0 3.5 12Z', dash: [3.2, 3.2] }] },
  exhausted: { x: 0, y: 0, parts: [{ d: 'M4 6H16A2 2 0 0 1 18 8V16A2 2 0 0 1 16 18H4A2 2 0 0 1 2 16V8A2 2 0 0 1 4 6Z' }, { d: 'M22 10v4M6 10v4' }] },
  unconscious: { x: 0, y: 0.5, parts: [{ d: 'M3 4h9l-9 10h9M13 12h8l-8 9h8' }] },
  bless: { x: 0, y: -0.15, parts: [{ d: 'M7 4.5A5 1.8 0 1 0 17 4.5A5 1.8 0 1 0 7 4.5Z' }, { d: 'M9.4 11A2.6 2.6 0 1 0 14.6 11A2.6 2.6 0 1 0 9.4 11Z' }, { d: 'M5.5 21c0-4 3-6.5 6.5-6.5s6.5 2.5 6.5 6.5' }] },
  faith: { x: 0, y: 0, parts: [{ d: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z' }, { d: 'M12 8v7M8.5 11.5h7' }] },
  heroism: { x: 0, y: -0.5, parts: [{ d: 'M3 18h18M4 18L3 8l5 4 4-7 4 7 5-4-1 10' }] },
  moon: { x: 0, y: 0, parts: [{ d: 'M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401' }] },
  plus: { x: 0, y: 0, parts: [{ d: 'M12 4.5v15M4.5 12h15' }] },
  minus: { x: 0, y: 0, parts: [{ d: 'M4.5 12h15' }] },
  neutral: { x: 0, y: 0, parts: [{ d: 'M3 12A9 9 0 1 0 21 12A9 9 0 1 0 3 12Z' }, { d: 'M12 7.5v.01M12 11v5.5' }] },
  mark: { x: 0, y: 0, parts: [{ d: 'M5.5 12A6.5 6.5 0 1 0 18.5 12A6.5 6.5 0 1 0 5.5 12Z' }, { d: 'M12 2v6M12 16v6M2 12h6M16 12h6' }] },
  hasted: { x: 0.5, y: 0, parts: [{ d: 'M5 5l7 7-7 7M13 5l7 7-7 7' }] },
  slowed: { x: 0, y: 0, parts: [{ d: 'M7 3h10M7 21h10M8 3v3l4 6-4 6v3M16 3v3l-4 6 4 6v3' }] },
  raging: { x: 0, y: -1, parts: [{ d: 'M12 3c1 4 5 6 5 11a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-4-1-6 1-10z' }] },
  baned: { x: 0, y: -1, parts: [{ d: 'M12 3l9 16H3z' }, { d: 'M12 10v4M12 17h.01' }] },
  dodging: { x: 0, y: 0, parts: [{ d: 'M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z' }, { d: 'M12 22V2' }] },
  eye: { x: 0, y: 0, parts: [{ d: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z' }, { d: 'M9.5 12A2.5 2.5 0 1 0 14.5 12A2.5 2.5 0 1 0 9.5 12Z' }] },
  eyeoff: { x: 0, y: 0, parts: [{ d: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z' }, { d: 'M4 4l16 16' }] },
  wing: { x: 0, y: -1.5, parts: [{ d: 'M10.4 15C9 9.5 5.5 5.8 1.5 4.6' }, { d: 'M10.4 15.6C8.5 11.5 5 9.4 2.2 8.8' }, { d: 'M10.6 16C8.8 13.4 6 12.4 3.6 12.6' }, { d: 'M10.8 16.4C9.6 15.2 8 15 6 15.6' }, { d: 'M13.6 15C15.0 9.5 18.5 5.8 22.5 4.6' }, { d: 'M13.6 15.6C15.5 11.5 19.0 9.4 21.8 8.8' }, { d: 'M13.4 16C15.2 13.4 18.0 12.4 20.4 12.6' }, { d: 'M13.2 16.4C14.4 15.2 16.0 15 18.0 15.6' }] },
  drop: { x: 0, y: -0.5, parts: [{ d: 'M12 3c3 4 6 7 6 11a6 6 0 0 1-12 0c0-4 3-7 6-11z' }] },
  deafened: { x: 0, y: 0, parts: [{ d: 'M7 9a5 5 0 0 1 10 0c0 3-2.5 4-3 6.5-.4 2-1.6 3.5-3.5 3.5' }, { d: 'M10 9.5a2 2 0 0 1 4 0' }, { d: 'M4 4l16 16' }], ink: [3, 21] },
  incapacitated: { x: 0, y: 0, parts: [{ d: 'M3.5 12A8.5 8.5 0 1 0 20.5 12A8.5 8.5 0 1 0 3.5 12Z' }, { d: 'M7.5 12h9' }] },
  petrified: { x: 0, y: -0.25, parts: [{ d: 'M4 18l2.5-8L12 5.5 18 8l2 10z' }, { d: 'M9 12.5l3 2 3.5-2.5M12 14.5V18' }], ink: [3, 21] },
  boon: { x: 0, y: 0.25, parts: [{ d: 'M12 19.5V5M6 11l6-6 6 6' }] },
  bane: { x: 0, y: -0.25, parts: [{ d: 'M12 4.5V19M6 13l6 6 6-6' }] },
  // The effect symbols of the approved mocks (mock-src icons.svg, 13.12.), for ui/StateIcon: an aura, a summon, a ward, a mark, a zone.
  crown: { x: 0, y: -0.5, parts: [{ d: 'M3 18h18M4 7l4 5 4-7 4 7 4-5-2 11H6Z' }] },
  ghost: { x: 0, y: 0, parts: [{ d: 'M6 20V10a6 6 0 0 1 12 0v10l-3-2-3 2-3-2Z' }, { d: 'M9.4 10A0.6 0.6 0 1 0 10.6 10A0.6 0.6 0 1 0 9.4 10Z' }, { d: 'M13.4 10A0.6 0.6 0 1 0 14.6 10A0.6 0.6 0 1 0 13.4 10Z' }] },
  glyph: { x: 0, y: 0, parts: [{ d: 'M12 3l8 4.5v9L12 21l-8-4.5v-9Z' }, { d: 'M12 8v8M8.5 10l7 4M15.5 10l-7 4' }] },
  pointer: { x: 0, y: -0.5, parts: [{ d: 'M5.5 6h13L12 18.5z', fill: true }] },
  target: { x: 0, y: 0, parts: [{ d: 'M3 12A9 9 0 1 0 21 12A9 9 0 1 0 3 12Z' }, { d: 'M7 12A5 5 0 1 0 17 12A5 5 0 1 0 7 12Z' }, { d: 'M11.2 12A0.8 0.8 0 1 0 12.8 12A0.8 0.8 0 1 0 11.2 12Z' }] },
  sun: { x: 0, y: 0, parts: [{ d: 'M8 12A4 4 0 1 0 16 12A4 4 0 1 0 8 12Z' }, { d: 'M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5 19 19M5 19l1.5-1.5M17.5 6.5 19 5' }] },
  portal: { x: 0, y: 0, parts: [{ d: 'M3 12A9 9 0 1 0 21 12A9 9 0 1 0 3 12Z' }, { d: 'M8 12h8M13 9l3 3-3 3' }] },
  waves: { x: 0, y: 0, parts: [{ d: 'M11 12A1 1 0 1 0 13 12A1 1 0 1 0 11 12Z' }, { d: 'M7.5 7.5a6 6 0 0 0 0 9M16.5 7.5a6 6 0 0 1 0 9M4.5 4.5a10 10 0 0 0 0 15M19.5 4.5a10 10 0 0 1 0 15' }] },
  // Truesight: a filled pyramid with the eye cut out of it (even-odd, a real hole), its pupil a dot (Robin 26.12.).
  truesight: { x: 0, y: -0.4, parts: [{ d: 'M12 1.2 23.4 22H.6ZM5.4 16S7.8 11.8 12 11.8 18.6 16 18.6 16 16.2 20.2 12 20.2 5.4 16 5.4 16Z', solid: true }, { d: 'M9.6 16A2.4 2.4 0 1 0 14.4 16A2.4 2.4 0 1 0 9.6 16Z', solid: true }] },
  wall: { x: 0, y: 0, parts: [{ d: 'M3 5h18v14H3ZM3 12h18M9 5v7M15 12v7' }] },
  // The disposition cues of the name plate (lucide's swords and handshake, the app's icon set) [pending: Robin's reference pictures].
  swords: { x: 0, y: 0, parts: [{ d: 'm13 19 6-6M14.5 17.5 3.586 6.586A2 2 0 013 5.172V3h2.172a2 2 0 011.414.586L17.5 14.5' }, { d: 'm14.828 6.172 2.586-2.586A2 2 0 0118.828 3H21v2.172a2 2 0 01-.586 1.414l-2.586 2.586M16 16l4 4M19 21l2-2M5 14l4 4M5 21l-2-2M7.5 16.5 4 20' }] },
  handshake: { x: 0, y: 0, parts: [{ d: 'm11 17 2 2a1 1 0 1 0 3-3M14 14l2.5 2.5a1 1 0 1 0 3-3l-3.88-3.88a3 3 0 0 0-4.24 0l-.88.88a1 1 0 1 1-3-3l2.81-2.81a5.79 5.79 0 0 1 7.06-.87l.47.28a2 2 0 0 0 1.42.25L21 4M21 3l1 11h-2M3 3 2 14l6.5 6.5a1 1 0 1 0 3-3M3 4h8' }] },
} satisfies Record<string, StateIconGlyph>;

export type StateIcon = keyof typeof STATE_ICON_GLYPHS;
