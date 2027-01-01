// Added for Mistwarden on 2027-01-01.
/** The symbols of the steps that the creator, editing and the level-up share: one drawing each, the one the Library and the sheet show. */
import { Sparkles } from 'lucide-react';
import { SymbolGlyph } from '@/components/campaign/TokenSymbol';
import { BARS } from '@/components/sheet-head/HeadAbilities';
import { optionSymbol } from '@/utils/libraryRowContent';

interface Props { className?: string }

export const ClassSymbol = ({ className }: Props) => <SymbolGlyph src={optionSymbol('class').src} className={className} />;
export const AbilitiesSymbol = ({ className }: Props) => <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={BARS} /></svg>;
export const SpellsSymbol = Sparkles;
