// Added for Mistwarden on 2027-01-02.
import GlyphIcon from '@/components/ui/GlyphIcon';
import { ACTION_ICON_GLYPHS } from './actionIconData';

/** The sheet's symbol of Hide as a menu and the token bar draw one: as large as their class says. */
export default function HideSymbol({ className }: { className?: string }) {
  return <GlyphIcon glyph={ACTION_ICON_GLYPHS.hide} className={className} style={{ width: undefined, height: undefined }} />;
}
