// Added for Mistwarden on 2026-12-14.
// ============================================
// DamageTypeIcon: the 13 damage types as their symbols (drawn here after the motifs
// the owner picked, 15.12.: flask, sword, hammer, bow), each in its colour (themes.ts DAMAGE_HUES: the map's spell
// area colours; bludgeoning, piercing and slashing in the secondary ink).
// Beside its word it is hidden from screen readers; alone it names itself in
// a tooltip (`named`).
// ============================================

import type { StateIconGlyph } from '@/components/campaign/map/stateIconData';
import type { DamageType } from '@/utils/rules/effects/model';
import { cn } from '@/utils/cn';
import GlyphIcon from './GlyphIcon';

export const DAMAGE_GLYPHS: Record<DamageType, StateIconGlyph> = {
  acid: { x: 0, y: 0.2, parts: [{ d: 'M1.5 3h21v2.2h-2V11a1.25 1.25 0 0 1-2.5 0V9.5a.9.9 0 0 0-1.8 0V16a1.25 1.25 0 0 1-2.5 0v-2a.9.9 0 0 0-1.8 0v6a1.4 1.4 0 0 1-2.8 0V13a.9.9 0 0 0-1.8 0v1a1.25 1.25 0 0 1-2.5 0V5.2H1.5Z', solid: true }] },
  bludgeoning: { x: 0, y: 0, parts: [{ d: 'M2.5 3c2.8.9 5.6 1.2 8 1.2V2h3v2.2c2.4 0 5.2-.3 8-1.2v10.5c-3-.9-6.2-1.2-9.5-1.2S5.5 12.6 2.5 13.5ZM10.5 14h3v8h-3Z', solid: true }] },
  cold: { x: 0, y: 0, parts: [{ d: 'M12 2v20M20.7 17L3.3 7M3.3 17L20.7 7M21.1 13.6L17.2 15L17.9 19M15.1 20.6L12 18L8.9 20.6M6.1 19L6.8 15L2.9 13.6M2.9 10.4L6.8 9L6.1 5M8.9 3.4L12 6L15.1 3.4M17.9 5L17.2 9L21.1 10.4', w: 1.8 }] },
  fire: { x: 0, y: 0, parts: [{ d: 'M13.5 1.2c.7 3.2-.5 4.9-2 6.6-1.2 1.4-2.3 2.8-2 5-1.3-.6-1.9-1.8-1.8-3.4C5.3 11 3.8 13.4 3.8 15.9c0 3.9 3.4 6.9 8.2 6.9s8.2-3 8.2-7.1c0-2.4-1.1-4.3-2.3-5.9-.1 1.4-.6 2.4-1.7 3 .6-4.3-.2-8.9-2.7-11.6ZM12 20.8c-1.8 0-3.1-1.2-3.1-2.8 0-1.9 1.7-2.8 2.7-4.8 1.6 1.5 3.5 2.8 3.5 4.8 0 1.6-1.3 2.8-3.1 2.8Z', solid: true }] },
  force: { x: 0, y: 0, parts: [{ d: 'M1.5 8.5h11L10.8 5.5l5.2 2-1.8-6L22.5 12l-8.3 10.5 1.8-6-5.2 2 1.7-3h-11Z', solid: true }] },
  lightning: { x: 0.5, y: 0, parts: [{ d: 'M7.5 1.5h7.5l-2 6.5h6.5L9.2 22.5 11.5 13.2H5.5Z', solid: true }] },
  necrotic: { x: 0, y: -0.15, parts: [{ d: 'M12 2C6.3 2 2.3 5.6 2.3 10.5c0 3 1.5 5.4 4 6.8V20A1.7 1.7 0 0 0 8 21.7h8A1.7 1.7 0 0 0 17.7 20v-2.7c2.5-1.4 4-3.8 4-6.8C21.7 5.6 17.7 2 12 2ZM5.8 11a2.3 2.3 0 1 0 4.6 0a2.3 2.3 0 1 0 -4.6 0ZM13.6 11a2.3 2.3 0 1 0 4.6 0a2.3 2.3 0 1 0 -4.6 0ZM12 14l-1.3 2.5h2.6ZM9.5 18.7h1.2v3H9.5ZM13.3 18.7h1.2v3h-1.2Z', solid: true }] },
  piercing: { x: -0.25, y: 0.25, parts: [{ d: 'M4.5 3.5 20.5 19.5' }, { d: 'M4.5 3.5c10-1 17 6 16 16' }, { d: 'M5.5 18.5 21 3M16.5 3H21v4.5' }, { d: 'M5.5 18.5h-3M5.5 18.5v3M8.5 15.5h-3M8.5 15.5v3' }] },
  poison: { x: 0, y: 0, parts: [{ d: 'M8.8 2h6.4v2H14v4.5L21.2 19.8A1.5 1.5 0 0 1 20 22H4a1.5 1.5 0 0 1-1.2-2.2L10 8.5V4H8.8ZM12 11.3a3.9 3.9 0 0 0-2.1 7.2V20h4.2v-1.5A3.9 3.9 0 0 0 12 11.3ZM9.55 15.3a0.95 0.95 0 1 0 1.9 0a0.95 0.95 0 1 0 -1.9 0ZM12.55 15.3a0.95 0.95 0 1 0 1.9 0a0.95 0.95 0 1 0 -1.9 0Z', solid: true }] },
  psychic: { x: 0, y: -0.2, parts: [{ d: 'M11.2 3.6C9.6 2 7 2.8 6.5 4.8 4.4 5 3.3 7 4 8.9 1.9 10.1 1.7 12.8 3.2 14.4 2.8 16.8 4.5 18.9 6.6 18.8 7.6 21 10 21.5 11.2 20Z', solid: true }, { d: 'M12.8 3.6C14.4 2 17 2.8 17.5 4.8 19.6 5 20.7 7 20 8.9 22.1 10.1 22.3 12.8 20.8 14.4 21.2 16.8 19.5 18.9 17.4 18.8 16.4 21 14 21.5 12.8 20Z', solid: true }] },
  radiant: { x: 0, y: 0, parts: [{ d: 'M7 12a5 5 0 1 0 10 0a5 5 0 1 0 -10 0Z', solid: true }, { d: 'M18.6 10.2L23 12L18.6 13.8ZM17.9 15.4L19.8 19.8L15.4 17.9ZM13.8 18.6L12 23L10.2 18.6ZM8.6 17.9L4.2 19.8L6.1 15.4ZM5.4 13.8L1 12L5.4 10.2ZM6.1 8.6L4.2 4.2L8.6 6.1ZM10.2 5.4L12 1L13.8 5.4ZM15.4 6.1L19.8 4.2L17.9 8.6Z', solid: true }] },
  // Drawn a little larger than its neighbours' motifs: as large to the eye as the sun and an effect's symbol beside it (13.5 px at 16 against 14.5).
  slashing: { x: -0.25, y: 0.25, parts: [{ d: 'M22.5 1.5 21.4 6.6 11.2 16.9 7.1 12.8 17.4 2.6ZM3.9 11.6 12.4 20.1 10.7 21.8 2.2 13.3ZM5.4 17.1 6.9 18.6 4.4 21.1 2.9 19.6Z', solid: true }, { d: 'M1 21.4a1.6 1.6 0 1 0 3.2 0a1.6 1.6 0 1 0 -3.2 0Z', solid: true }] },
  thunder: { x: -0.15, y: 0, parts: [{ d: 'M5.5 9a4.5 4.5 0 0 1 0 6' }, { d: 'M10 6a8.5 8.5 0 0 1 0 12' }, { d: 'M14.5 3a12.8 12.8 0 0 1 0 18' }] },
};

// Whole class names, so Tailwind finds them.
export const DAMAGE_COLOUR: Record<DamageType, string> = {
  acid: 'text-dt-acid',
  bludgeoning: 'text-ink-secondary',
  cold: 'text-dt-cold',
  fire: 'text-dt-fire',
  force: 'text-dt-force',
  lightning: 'text-dt-lightning',
  necrotic: 'text-dt-necrotic',
  piercing: 'text-ink-secondary',
  poison: 'text-dt-poison',
  psychic: 'text-dt-psychic',
  radiant: 'text-dt-radiant',
  slashing: 'text-ink-secondary',
  thunder: 'text-dt-thunder',
};

/** "piercing" as "Piercing". */
export const damageTypeName = (type: DamageType) => type.charAt(0).toUpperCase() + type.slice(1);

export interface DamageTypeIconProps {
  type: DamageType;
  /** Width and height in px. */
  size?: number;
  /** Alone, without its word beside it: its name in a tooltip, and for a screen reader. */
  named?: boolean;
  className?: string;
}

export default function DamageTypeIcon({ type, size = 16, named = false, className }: DamageTypeIconProps) {
  // A sheet's damage type is free text in the data: a value that is not one of the 13 has no symbol.
  if (!DAMAGE_GLYPHS[type]) return null;
  return <GlyphIcon glyph={DAMAGE_GLYPHS[type]} size={size} label={named ? damageTypeName(type) : undefined} className={cn(DAMAGE_COLOUR[type], className)} />;
}
