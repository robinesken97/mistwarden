// Added for Mistwarden on 2027-01-01.
/** The symbols of the steps that the creator, editing, a change of class or origin and the level-up share: one drawing each, the one the Library and the sheet show. */
import { Sparkles } from 'lucide-react';
import { SymbolGlyph } from '@/components/campaign/TokenSymbol';
import { BARS } from '@/components/sheet-head/HeadAbilities';
import { optionSymbol } from '@/utils/libraryRowContent';
import { originSymbol } from '@/utils/optionIcons';

interface Props { className?: string }

export const ClassSymbol = ({ className }: Props) => <SymbolGlyph src={optionSymbol('class').src} className={className} />;
/** The species' own drawing where its name has one, as its row shows it. */
export const SpeciesSymbol = ({ name = '' }: { name?: string }) => <SymbolGlyph src={originSymbol('species', { name }).src} className="size-[1.0625rem]" />;
export const BackgroundSymbol = () => <SymbolGlyph src={optionSymbol('background').src} className="size-[1.0625rem]" />;
export const AbilitiesSymbol = ({ className }: Props) => <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={BARS} /></svg>;
export const SpellsSymbol = Sparkles;

const stepIcon = (d: string) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;
export const SkillsSymbol = () => stepIcon('M12 2l2.5 6.5L21 9l-5 4.5L17.5 21 12 17l-5.5 4L8 13.5 3 9l6.5-.5z');
export const EquipmentSymbol = () => stepIcon('M8 6a4 4 0 0 1 8 0h3l1 15H4L5 6z');
