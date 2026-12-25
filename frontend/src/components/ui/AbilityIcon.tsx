// Added for Mistwarden on 2026-12-15.
// ============================================
// AbilityIcon: the six ability scores as their symbols (drawn here after the motifs the owner picked, 15.12.: arm, running
// leg, heart, book, head, masks). Beside its word, so hidden from screen readers.
// ============================================

import type { StateIconGlyph } from '@/components/campaign/map/stateIconData';
import type { Ability } from '@/utils/levelUp';
import GlyphIcon from './GlyphIcon';

const ABILITY_GLYPHS: Record<Ability, StateIconGlyph> = {
  strength: { x: 0, y: -0.1, box: 22.5, parts: [{ d: 'M7.800 3 11.500 1.800c1.400.5 2 2.300 1.200 3.800L10.300 7.500c-.8 2.200-.9 4.300-.4 6.300 1.500-1.900 4-2.300 5.700-1.100 2.900-1.200 6.400.600 6.400 4.500 0 3.500-2.800 4.800-5.600 4.800H4.200C2.600 22 1.800 20.700 2 18.800 2.600 12.500 4.500 7.300 7.800 3Z', solid: true }] },
  dexterity: { x: 0.1, y: 0, box: 22.5, parts: [{ d: 'M13.500 2H21l-4.500 9.500.7 4.500 5 2.600c1.300.8.9 3.400-.8 3.400H13L10.800 16.500 8 12.500Z', solid: true }, { d: 'M2 4h8M2 8h6M2 12h3.500' }] },
  constitution: { x: 0, y: 0.35, box: 22.5, parts: [{ d: 'M12 22C5 16.500 1.800 12.800 1.800 8.500 1.800 5 4.300 2.700 7.200 2.700c2 0 3.800 1 4.800 2.800 1-1.800 2.800-2.800 4.800-2.800 2.900 0 5.400 2.300 5.400 5.800 0 4.300-3.200 8-10.200 13.500ZM10.700 7.200h2.600v3h3v2.600h-3v3h-2.600v-3h-3v-2.600h3Z', solid: true }] },
  intelligence: { x: 0, y: 0, box: 22.5, parts: [{ d: 'M6 2h15v20H6a3 3 0 0 1-3-3V5a3 3 0 0 1 3-3ZM6.500 16.800H19v3H6.500a1.500 1.500 0 0 1 0-3ZM8 5.800h9v1.500H8ZM8 9.200h9v1.500H8Z', solid: true }] },
  wisdom: { x: 0.1, y: 0, box: 22.5, parts: [{ d: 'M11.500 1.800C6 1.800 2.800 5.600 2.800 10.300c0 2.900 1.100 5 2.500 6.700V22.200h9.200V19h2.700c1.600 0 2-1 2-2.500V14l2.200-.8-2.400-4.200C18.500 4.500 15.700 1.800 11.500 1.800ZM9.10 9.7a1.9 1.9 0 1 0 3.8 0a1.9 1.9 0 1 0 -3.8 0ZM14.55 9.7a0.85 0.85 0 1 0 1.7 0a0.85 0.85 0 1 0 -1.7 0ZM13.26 12.81a0.85 0.85 0 1 0 1.7 0a0.85 0.85 0 1 0 -1.7 0ZM10.15 14.1a0.85 0.85 0 1 0 1.7 0a0.85 0.85 0 1 0 -1.7 0ZM7.04 12.81a0.85 0.85 0 1 0 1.7 0a0.85 0.85 0 1 0 -1.7 0ZM5.75 9.7a0.85 0.85 0 1 0 1.7 0a0.85 0.85 0 1 0 -1.7 0ZM7.04 6.59a0.85 0.85 0 1 0 1.7 0a0.85 0.85 0 1 0 -1.7 0ZM10.15 5.3a0.85 0.85 0 1 0 1.7 0a0.85 0.85 0 1 0 -1.7 0ZM13.26 6.59a0.85 0.85 0 1 0 1.7 0a0.85 0.85 0 1 0 -1.7 0Z', solid: true }] },
  charisma: { x: 0.05, y: 0.15, box: 22.5, parts: [{ d: 'M1.500 5.200C4.800 4.800 7.800 3.600 10.500 1.800l2.800 6.200c-3 .2-3.900 2.600-3.700 6.200C5.500 13.500 2.700 10.300 1.500 5.200ZM4.200 7.600l2.800-.9.500 1.500-2.800.9Z', solid: true }, { d: 'M11.300 9.800c3.700.6 7.400.4 11.200-.8.7 5.700-1.200 11.900-5.700 13.500-4.600-1.800-6.700-7.200-5.500-12.700ZM13.300 13.200l2.700.3-.200 1.500-2.700-.3ZM18 13.300l2.600-.6.300 1.500-2.600.6ZM14 17.200c2 .7 4 .6 6-.4-.6 2-1.600 3-3 3.200-1.400 0-2.400-1-3-2.800Z', solid: true }] },
};

export default function AbilityIcon({ ability, size = 14, className }: { ability: Ability; size?: number; className?: string }) {
  return <GlyphIcon glyph={ABILITY_GLYPHS[ability]} size={size} className={className} />;
}
