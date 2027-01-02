// Added for Mistwarden on 2027-01-02.
import { Eye, EyeOff, Footprints, Heart, Plus, SkipForward, Trash2, Undo2, type LucideIcon } from 'lucide-react';
import { BackgroundSymbol, ClassSymbol, SpeciesSymbol } from '@/components/character/stepSymbols';
import { elementSymbol } from '@/components/ui/nameSymbol';
import StateIcon from '@/components/ui/StateIcon';
import type { StepSign } from '@/stores/undoStore';
import { inkBox } from '@/utils/inkBox';
import { GENERIC_ICON, knownStateIcon } from '@/utils/tokenStates';
import { RollSymbol } from './log/parts';

const LUCIDE: Partial<Record<StepSign['kind'], LucideIcon>> = { move: Footprints, hp: Heart, added: Plus, deleted: Trash2, hidden: EyeOff, shown: Eye, turn: SkipForward, other: Undo2 };

/** The longer side of a symbol's ink, in px of its 18 px slot. */
const INK = 16;
/** Cuts a symbol's box to its ink, so all in the list have one size to the eye (rules 5). Its line stays 1.6 px. */
const cutToSize = (slot: HTMLElement | null) => {
  const svg = slot?.querySelector('svg');
  const ink = svg && inkBox(svg);
  if (!ink) return;
  const line = getComputedStyle(svg.querySelector('path') ?? svg).stroke === 'none' ? 0 : 1.6;
  const unit = Math.max(ink.width, ink.height) / (INK - line);
  const side = 18 * unit;
  svg.setAttribute('viewBox', `${ink.x + ink.width / 2 - side / 2} ${ink.y + ink.height / 2 - side / 2} ${side} ${side}`);
};

function drawing({ kind, name = '' }: StepSign) {
  const Icon = LUCIDE[kind];
  if (Icon) return <Icon strokeWidth={1.6} />;
  const state = knownStateIcon(name) ?? (kind === 'condition' ? GENERIC_ICON.harmful : undefined);
  switch (kind) {
    case 'condition': case 'effect': return state ? <StateIcon name={state} size={18} /> : <RollSymbol symbol={name ? { kind: 'spell', name } : { kind: 'effect' }} />;
    case 'spell': case 'weapon': return <RollSymbol symbol={{ kind, name }} />;
    case 'attack': case 'save': case 'heal': case 'initiative': return <RollSymbol symbol={{ kind }} />;
    case 'xp': return elementSymbol('xp', 18);
    case 'class': return <ClassSymbol className="size-[1.0625rem]" />;
    case 'species': return <SpeciesSymbol name={name} />;
    case 'background': return <BackgroundSymbol />;
    default: return null;
  }
}

/** The symbol of a step of the table's Undo: the thing's own, else what was done. */
export default function StepSymbol({ sign }: { sign: StepSign }) {
  return <span ref={cutToSize} className="grid place-items-center [&>svg]:size-4.5 [&_svg_*]:[vector-effect:non-scaling-stroke]">{drawing(sign)}</span>;
}
