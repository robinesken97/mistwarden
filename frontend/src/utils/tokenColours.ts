/**
 * The fixed colours a token is drawn in: its disposition (or the player
 * colour) and its HP bar. The map draws them, and the panels that show a
 * disposition or an HP bar use the same ones, as theme tokens (token-*,
 * derived in themes.ts with a readable text shade each), so a friendly
 * creature is the same green in the Creature Library as on the map.
 *
 * Channels, as in the theme (r g b).
 */
export const TOKEN_HUES = {
  player: '59 130 246',
  hostile: '239 68 68',
  // A forest green, darker than the HP bar's full green (HP_HUES.full), so the ring and the bar stay apart.
  friendly: '21 128 61',
  neutral: '251 191 36',
  /** An object, or a token whose kind a player was not sent. */
  object: '120 113 108',
} as const;

/**
 * The same kinds as the ring of a disc in the approved sketches: lighter than the fills above, the token text
 * colours (rules §1). `TOKEN_HUES` stays: themes.ts derives fills from it. The log, the rows and the map use these.
 */
export const TOKEN_RING_HUES: Record<keyof typeof TOKEN_HUES, string> = {
  player: '119 167 250',
  hostile: '244 129 129',
  friendly: '29 181 85',
  neutral: '251 191 36',
  object: '163 161 155',
};

/** The ring of a creature's disc in a row, a card or the log, from the theme (the map's own rings keep TOKEN_RING_HUES). */
export const tokenRing = (kind: keyof typeof TOKEN_HUES): string => `rgb(var(--rgb-ring-token-${kind}))`;

/** A creature's disc in a row or a card (SymbolDisc `fill`, `glyph`): the page's near black, the letter or symbol in the ink. */
export const CREATURE_DISC = { fill: 'rgb(var(--rgb-bg-base))', glyph: 'rgb(var(--rgb-ink))' } as const;

/** The HP bar's colour, by how much is left. */
export const HP_HUES = {
  full: '34 197 94',
  good: '132 204 22',
  low: '245 158 11',
  critical: '239 68 68',
} as const;

export type HpTier = keyof typeof HP_HUES;

/** Temporary HP, laid over the end of the HP bar. */
export const TEMP_HP_FILL = 'rgba(147, 197, 253, 0.75)';

export type TokenKind = keyof typeof TOKEN_HUES;

/**
 * Which colour a token is drawn in: a player's blue, an object's stone, otherwise
 * its disposition's. `type` is the token's kind
 * ('player', 'npc', 'object'), worked out by the caller where it is missing.
 */
export function tokenKind(type: string | null | undefined, disposition: string | null | undefined): TokenKind {
  if (type === 'player') return 'player';
  if (type !== 'object' && (disposition === 'hostile' || disposition === 'friendly' || disposition === 'neutral')) return disposition;
  return 'object';
}

/** The tier of a fraction of HP left, 0 to 1. */
export function hpTier(fraction: number): HpTier {
  return fraction >= 0.75 ? 'full' : fraction >= 0.5 ? 'good' : fraction >= 0.25 ? 'low' : 'critical';
}

/** A colour for the canvas or an inline style. */
export const hueColour = (channels: string): string => `rgb(${channels})`;

/**
 * A disposition segment that is picked, in the token editor, Token Manager and
 * Creature Library: the chosen segment's look (ui/ChoiceSegments.tsx) in the
 * disposition's tint, ring and readable text.
 */
export const DISPOSITION_PICKED = {
  friendly: 'bg-token-friendly/20 font-semibold text-token-friendly-ink ring-1 ring-inset ring-token-friendly/50 shadow-[0_1px_2px_rgb(0_0_0/0.25)]',
  neutral: 'bg-token-neutral/20 font-semibold text-token-neutral-ink ring-1 ring-inset ring-token-neutral/50 shadow-[0_1px_2px_rgb(0_0_0/0.25)]',
  hostile: 'bg-token-hostile/20 font-semibold text-token-hostile-ink ring-1 ring-inset ring-token-hostile/50 shadow-[0_1px_2px_rgb(0_0_0/0.25)]',
} as const;

/**
 * A creature's attitude towards the adventurers as the rules name it (DMG, social interaction): Friendly,
 * Indifferent or Hostile. The stored value stays 'neutral'; only the word the UI shows is "Indifferent".
 */
export const DISPOSITION_WORDS = { friendly: 'Friendly', neutral: 'Indifferent', hostile: 'Hostile' } as const;
export type DispositionValue = keyof typeof DISPOSITION_WORDS;

/** The choices of a disposition picker, in the order the rules list them. */
export const DISPOSITION_OPTIONS = (Object.keys(DISPOSITION_WORDS) as DispositionValue[]).map((v) => [v, DISPOSITION_WORDS[v]] as const);

/** The word for a stored disposition; the value itself where it is not one of the three. */
export const dispositionWord = (disposition: string): string => (DISPOSITION_WORDS as Record<string, string>)[disposition] ?? disposition;

/**
 * The shape cue a map token carries beside its name (colour alone fails red/green colour blindness and art in the
 * rim's own colour): the disposition of a creature, none for a player's token, an object or a token with no disposition.
 */
export function dispositionCue(type: string | null | undefined, disposition: string | null | undefined): DispositionValue | null {
  if (type !== 'npc') return null;
  return disposition === 'hostile' || disposition === 'friendly' || disposition === 'neutral' ? disposition : null;
}
