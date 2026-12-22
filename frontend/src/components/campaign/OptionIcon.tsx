// Added for Mistwarden on 2026-12-12.
/**
 * The 40 px ring of an Options row (Library › Options): a 20 px line icon in
 * the tab's colour on the dark disc the other Library symbols sit on. The
 * icons are lucide's where one fits and three of Mistwarden's own beside them
 * (dragonborn, half-orc, tiefling), all drawn on a 24 grid with a 1.8 stroke
 * and round caps. Which one a row gets: utils/optionIcons.ts. A class shows the
 * Library's class symbol in the ring (an administrator's pick, else its SRD
 * name's own), the generic line icon where it has none.
 */

import type { ComponentType, CSSProperties, Ref } from 'react';
import { Feather, Footprints, GraduationCap, HeartPulse, Leaf, Mountain, ScrollText, Star, User, Users, Wrench } from 'lucide-react';
import { SymbolDisc } from './TokenSymbol';
import { OPTION_RING, choiceSymbol, optionIconKey, optionSymbol, type DiscSymbol } from '@/utils/optionIcons';
import { classPicture, classPictureInk, type OptionKind } from '@/utils/libraryRowContent';
import { inkRef } from '@/components/ui/inkInset';
import { cn } from '@/utils/cn';

type Icon = ComponentType<{ className?: string; strokeWidth?: number; ref?: Ref<SVGSVGElement> }>;

/** One of Mistwarden's own icons from its paths. */
const own = (paths: string[]): Icon => function OwnIcon({ className, strokeWidth = 1.8, ref }) {
  return (
    <svg ref={ref} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" className={className}>
      {paths.map((d) => <path key={d} d={d} />)}
    </svg>
  );
};

const DRAGON = own(['M3 7a3 3 0 0 0 6 0', 'M9 7a3 3 0 0 0 6 0', 'M15 7a3 3 0 0 0 6 0', 'M6 12a3 3 0 0 0 6 0', 'M12 12a3 3 0 0 0 6 0', 'M3 17a3 3 0 0 0 6 0', 'M9 17a3 3 0 0 0 6 0', 'M15 17a3 3 0 0 0 6 0']);
const TUSKS = own(['M5 10c0 6 3 10 7 10s7-4 7-10', 'M8 17V8', 'M16 17V8', 'M9.5 12h5']);
const HORNS = own(['M7 10C4 9 3 6 4 3c3 1 5 3 6 5', 'M17 10c3-1 4-4 3-7-3 1-5 3-6 5', 'M7 10c0 6 2 10 5 10s5-4 5-10', 'M10 14h.01', 'M14 14h.01']);

const ICONS: Record<string, Icon> = {
  'species:dragonborn': DRAGON, 'species:dwarf': Mountain, 'species:elf': Leaf, 'species:gnome': Wrench, 'species:half-elf': Feather,
  'species:half-orc': TUSKS, 'species:halfling': Footprints, 'species:human': User, 'species:tiefling': HORNS,
  species: Users, class: GraduationCap, background: ScrollText, feat: Star, condition: HeartPulse,
};

/** The icon for a row, by its kind and name; the kind's generic one for any name that is not an SRD species'. */
export const optionIcon = (kind: OptionKind, name: string): Icon => ICONS[optionIconKey(kind, name)] ?? ICONS[kind];

/** A library symbol as a plain 20 px glyph in the surrounding text colour (a title tile's, a sub-header's), its picture used as a mask: one ink with the line icons beside it. */
export function SymbolGlyph({ src, className = 'size-5' }: { src: string; className?: string }) {
  const mask = `url("${src}") center / contain no-repeat`;
  return <span aria-hidden="true" className={`${className} shrink-0 bg-current`} style={{ mask, WebkitMask: mask }} />;
}

/**
 * A species', class', background's or feat's symbol inline before its word (rules §5): 18 px, centred on the word's capitals. The
 * insets of its ink in the box are taken off on both sides, so every symbol starts on the text line and stands 6 px of ink from its
 * word (the 6 px here less 1 px, a capital's own side bearing). A class shows its Library symbol, anything else the line icon of its
 * Options row. The first word may break anywhere: a very long one then starts beside its symbol instead of leaving it alone on a line.
 */
export function OriginGlyph({ kind, name, children }: { kind: OptionKind; name: string; children: string }) {
  const box = cn('inline-block size-[1.125rem]', 'ml-[calc(var(--ink-lead,0)*-1.125rem)] mr-[calc(var(--ink-tail,0)*-1.125rem_-_.0625rem)]',
    '[vertical-align:calc(.35em-9px)] supports-[vertical-align:1cap]:[vertical-align:calc(.5cap-.5625rem)]');
  const src = kind === 'class' ? classPicture({ name }) : undefined;
  // A picture is a mask with no geometry to measure: its insets come from the table; a line icon measures its own.
  const [lead, tail] = (src && classPictureInk({ name })) || [0, 0];
  const Glyph = ICONS[optionIconKey(kind, name)] ?? ICONS[kind];
  const [first] = /^\s*\S*/.exec(children)!;
  return (
    <>
      <span className="mr-1.5" style={src ? { '--ink-lead': lead, '--ink-tail': tail } as CSSProperties : undefined}>
        {src ? <SymbolGlyph src={src} className={box} /> : <Glyph ref={inkRef} strokeWidth={1.8} className={box} />}
      </span>
      <span className="break-all">{first}</span>{children.slice(first.length)}
    </>
  );
}

/**
 * The symbol of a feature's choice or of one of its options (utils/optionIcons choiceSymbol); a species' choice (Draconic Ancestry) falls back to the species' icon in the
 * Species tab's ring, having no class.
 */
export function choiceDisc(className: string | undefined, feature: string, option = ''): DiscSymbol & { src: string } {
  const symbol = choiceSymbol(className, feature, option);
  const species = /^species:([^:]+):/.exec(feature)?.[1];
  return species && !(option && optionSymbol(feature, option)) ? { ...symbol, icon: optionIcon('species', species), ring: OPTION_RING.species } : symbol;
}

/** That symbol as a title tile's 20 px glyph. */
export function ChoiceGlyph({ className, feature, option }: { className: string | undefined; feature: string; option?: string }) {
  const { icon: Icon, src } = choiceDisc(className, feature, option);
  return Icon ? <Icon className="size-5" strokeWidth={1.8} /> : <SymbolGlyph src={src} />;
}

export default function OptionIcon({ kind, name, picture, className = 'size-10', ring = OPTION_RING[kind], icon }: {
  kind: OptionKind; name: string; picture?: string; className?: string;
  /** The ring's colour instead of the tab's (the sheet's features ring by origin). */
  ring?: string;
  /** A line icon instead of the kind's (a feature typed by hand). */
  icon?: Icon;
}) {
  if (picture) return <SymbolDisc src={picture} ring={ring} className={className} />;
  const Glyph = icon ?? ICONS[optionIconKey(kind, name)] ?? ICONS[kind];
  return (
    <div
      aria-hidden="true"
      className={`${className} symbol-disc rounded-full shrink-0 flex items-center justify-center`}
      style={{
        '--ring': ring,
        background: 'radial-gradient(circle at 50% 40%, var(--disc-centre), var(--disc-edge))',
        boxShadow: 'inset 0 0 0 2px var(--disc-ring), 0 0 0 1px var(--disc-outline)',
        color: 'var(--disc-glyph)',
      } as React.CSSProperties}
    >
      <Glyph className="size-5" strokeWidth={1.8} />
    </div>
  );
}
