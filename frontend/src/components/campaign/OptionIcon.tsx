// Added for Mistwarden on 2026-12-12.
/**
 * The 40 px ring of an Options row (Library › Options) and of a feature's: a
 * species' or feat's drawing (utils/optionIcons originSymbol), a class's
 * Library symbol (an administrator's pick, else its SRD name's own), else a
 * 20 px lucide line icon, in the tab's colour on the dark disc the other
 * Library symbols sit on.
 */

import { createElement, type ComponentType, type CSSProperties, type Ref } from 'react';
import { GraduationCap, HeartPulse, ScrollText } from 'lucide-react';
import { SymbolDisc, SymbolGlyph } from './TokenSymbol';
import { CHOICE_RING, choiceSymbol, optionRing, optionSymbol, originSymbol, type DiscSymbol } from '@/utils/optionIcons';
import { classPicture, classPictureInk, type OptionKind } from '@/utils/libraryRowContent';
import { inkRef } from '@/components/ui/inkInset';
import { cn } from '@/utils/cn';

type Icon = ComponentType<{ className?: string; strokeWidth?: number; ref?: Ref<SVGSVGElement> }>;

const ICONS: Record<Exclude<OptionKind, 'species' | 'feat'>, Icon> = { class: GraduationCap, background: ScrollText, condition: HeartPulse };

const drawn = new Map<string, Icon>();
/** A drawing where a line icon is asked for: the same box, the picture masked in the current colour. One component per drawing, so it does not remount. */
function drawingIcon(src: string): Icon {
  let icon = drawn.get(src);
  if (!icon) drawn.set(src, (icon = ({ className }) => <SymbolGlyph src={src} className={className} />));
  return icon;
}

/** The icon for a row, by its kind and name alone; a caller that has the row passes its drawing instead (originSymbol). */
export const optionIcon = (kind: OptionKind, name: string): Icon =>
  kind === 'species' || kind === 'feat' ? drawingIcon(originSymbol(kind, { name }).src) : ICONS[kind];

export { SymbolGlyph };

/**
 * A species', class', background's or feat's symbol inline before its word (rules §5): 18 px, centred on the word's capitals. The
 * insets of its ink in the box are taken off on both sides, so every symbol starts on the text line and stands 6 px of ink from its
 * word (the 6 px here less 1 px, a capital's own side bearing). `symbol` is a species' or feat's drawing from its library row,
 * else the name's. The first word may break anywhere: a very long one then starts beside its symbol instead of leaving it alone on a line.
 */
export function OriginGlyph({ kind, name, symbol, children }: { kind: OptionKind; name: string; symbol?: { src: string; ink: [number, number] }; children: string }) {
  const origin = kind === 'species' || kind === 'feat' ? symbol ?? originSymbol(kind, { name }) : undefined;
  const src = origin?.src ?? (kind === 'class' ? classPicture({ name }) : undefined);
  return <InlineGlyph src={src} ink={origin?.ink ?? (src ? classPictureInk({ name }) : undefined)} icon={src ? undefined : optionIcon(kind, name)}>{children}</InlineGlyph>;
}

/** That symbol before its word for any drawing: `src` with its ink insets (fractions of the box), or a line `icon`, which measures its own. */
export function InlineGlyph({ src, ink, icon, children }: { src?: string; ink?: [number, number]; icon?: Icon; children: string }) {
  const box = cn('inline-block size-[1.125rem]', 'ml-[calc(var(--ink-lead,0)*-1.125rem)] mr-[calc(var(--ink-tail,0)*-1.125rem_-_.0625rem)]',
    '[vertical-align:calc(.35em-9px)] supports-[vertical-align:1cap]:[vertical-align:calc(.5cap-.5625rem)]');
  // A picture is a mask with no geometry to measure: its insets come from a table.
  const [lead, tail] = ink ?? [0, 0];
  const [first] = /^\s*\S*/.exec(children)!;
  return (
    <>
      <span className="mr-1.5" style={src ? { '--ink-lead': lead, '--ink-tail': tail } as CSSProperties : undefined}>
        {src ? <SymbolGlyph src={src} className={box} /> : createElement(icon!, { ref: inkRef, strokeWidth: 1.8, className: box })}
      </span>
      <span className="break-all">{first}</span>{children.slice(first.length)}
    </>
  );
}

/**
 * The symbol of a feature's choice or of one of its options (utils/optionIcons choiceSymbol); a species' choice (Draconic Ancestry) falls back to the species' icon,
 * having no class.
 */
export function choiceDisc(className: string | undefined, feature: string, option = ''): DiscSymbol & { src: string } {
  const symbol = choiceSymbol(className, feature, option);
  const species = /^species:([^:]+):/.exec(feature)?.[1];
  return species && !(option && optionSymbol(feature, option)) ? { ...symbol, src: originSymbol('species', { name: species }).src, ring: CHOICE_RING } : symbol;
}

/** That symbol as a title tile's 20 px glyph. */
export function ChoiceGlyph({ className, feature, option }: { className: string | undefined; feature: string; option?: string }) {
  const { icon: Icon, src } = choiceDisc(className, feature, option);
  return Icon ? <Icon className="size-5" strokeWidth={1.8} /> : <SymbolGlyph src={src} />;
}

export default function OptionIcon({ kind, name, picture, className = 'size-10', ring = optionRing(kind, name), icon }: {
  kind: OptionKind; name: string; picture?: string; className?: string;
  /** The ring's colour instead of the row's own. */
  ring?: string;
  /** A line icon instead of the kind's (a feature typed by hand). */
  icon?: Icon;
}) {
  const src = picture ?? (!icon && (kind === 'species' || kind === 'feat') ? originSymbol(kind, { name }).src : undefined);
  if (src) return <SymbolDisc src={src} ring={ring} className={className} />;
  return <SymbolDisc ring={ring} className={className}>{createElement(icon ?? optionIcon(kind, name), { className: 'size-5', strokeWidth: 1.8 })}</SymbolDisc>;
}
