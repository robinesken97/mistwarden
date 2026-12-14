// Added for Mistwarden on 2026-12-14.
// ============================================
// DamageTypeIcon: the 13 damage types as their approved symbols (mock-src
// icons.svg dt-*), each in its colour (themes.ts DAMAGE_HUES: the map's spell
// area colours; bludgeoning, piercing and slashing in the secondary ink).
// Beside its word it is hidden from screen readers; alone it names itself in
// a tooltip (`named`).
// ============================================

import type { StateIconGlyph } from '@/components/campaign/map/stateIconData';
import type { DamageType } from '@/utils/rules/effects/model';
import { cn } from '@/utils/cn';
import GlyphIcon from './GlyphIcon';

export const DAMAGE_GLYPHS: Record<DamageType, StateIconGlyph> = {
  acid: { x: 0, y: -0.5, parts: [{ d: 'M12 3c3.6 4.6 6 8 6 11a6 6 0 0 1-12 0c0-3 2.4-6.4 6-11Z' }, { d: 'M8.4 15A1.6 1.6 0 1 0 11.6 15A1.6 1.6 0 1 0 8.4 15Z' }, { d: 'M13.2 11.6A1 1 0 1 0 15.2 11.6A1 1 0 1 0 13.2 11.6Z' }] },
  bludgeoning: { x: 0, y: -0.75, parts: [{ d: 'm4 20 8.5-8.5' }, { d: 'm10.5 7.5 5-5 6 6-5 5Z' }] },
  cold: { x: 0, y: 0, parts: [{ d: 'M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9' }, { d: 'm9.5 4.5 2.5 2 2.5-2M9.5 19.5l2.5-2 2.5 2' }] },
  fire: { x: 0, y: -0.5, parts: [{ d: 'M12 2.5c.8 3.4 5.5 5.4 5.5 10.5a5.5 5.5 0 0 1-11 0c0-2.6 1.3-4.3 2.6-5.4.2 1.8.9 3 2.1 3.6.6-3.4-.5-5.6.8-8.7Z' }, { d: 'M12 20.5a2.3 2.3 0 0 1-2.3-2.3c0-1.5 1.2-2.4 2.3-3.7 1.1 1.3 2.3 2.2 2.3 3.7a2.3 2.3 0 0 1-2.3 2.3Z' }] },
  force: { x: 0, y: 0, parts: [{ d: 'm12 3 7.8 4.5v9L12 21l-7.8-4.5v-9Z' }, { d: 'M9 12A3 3 0 1 0 15 12A3 3 0 1 0 9 12Z' }] },
  lightning: { x: 0, y: 0, parts: [{ d: 'M13.5 2.5 5 13.5h6l-1.5 8 9-11.5h-6Z' }] },
  necrotic: { x: 0, y: 0, parts: [{ d: 'M12 3a7 7 0 0 0-4 12.7V19h8v-3.3A7 7 0 0 0 12 3Z' }, { d: 'M7.9 10.5A1.4 1.4 0 1 0 10.7 10.5A1.4 1.4 0 1 0 7.9 10.5Z' }, { d: 'M13.3 10.5A1.4 1.4 0 1 0 16.1 10.5A1.4 1.4 0 1 0 13.3 10.5Z' }, { d: 'M10.5 19v2M13.5 19v2' }] },
  piercing: { x: 0, y: 0.25, parts: [{ d: 'M4 20 19 5' }, { d: 'M13 4.5h6.5V11' }, { d: 'M4 16v4h4' }] },
  poison: { x: 0, y: 0, parts: [{ d: 'M9.5 3h5M10.5 3v5.2L5.6 16.4A3 3 0 0 0 8.2 21h7.6a3 3 0 0 0 2.6-4.6L13.5 8.2V3' }, { d: 'M9.3 16.5A1.2 1.2 0 1 0 11.7 16.5A1.2 1.2 0 1 0 9.3 16.5Z' }, { d: 'M13.1 14A0.9 0.9 0 1 0 14.9 14A0.9 0.9 0 1 0 13.1 14Z' }] },
  psychic: { x: 0, y: 0.9, parts: [{ d: 'M12 12.2a1.4 1.4 0 1 1 1.4 1.4 2.8 2.8 0 0 1-2.8-2.8 4.2 4.2 0 0 1 4.2-4.2 5.6 5.6 0 0 1 5.6 5.6 7 7 0 0 1-7 7 8.4 8.4 0 0 1-8.4-8.4' }] },
  radiant: { x: 0, y: 0, parts: [{ d: 'M8.4 12A3.6 3.6 0 1 0 15.6 12A3.6 3.6 0 1 0 8.4 12Z' }, { d: 'M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1' }] },
  slashing: { x: 0, y: 0.5, parts: [{ d: 'M5 19 19 5M4 13l7-7M11 20l7-7' }] },
  thunder: { x: 0, y: 0, parts: [{ d: 'M10.4 12A1.6 1.6 0 1 0 13.6 12A1.6 1.6 0 1 0 10.4 12Z' }, { d: 'M8.5 8.5a5 5 0 0 0 0 7M15.5 8.5a5 5 0 0 1 0 7M5.6 5.6a9 9 0 0 0 0 12.8M18.4 5.6a9 9 0 0 1 0 12.8' }] },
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
  return <GlyphIcon glyph={DAMAGE_GLYPHS[type]} size={size} label={named ? damageTypeName(type) : undefined} className={cn(DAMAGE_COLOUR[type], className)} />;
}
