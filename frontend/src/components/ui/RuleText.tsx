// Added for Mistwarden on 2026-12-25.
// ============================================
// RuleText: the text of a spell, feature, item or stat block with a small symbol before every clear rule term and its dice as
// dice terms after their die ("[d8] **2**d8 [flame] fire damage", "a [ruler] 10-foot radius"). The words stay as they are written (utils/ruleTerms.ts cuts
// them). Every symbol is the one the app draws for that element elsewhere, in the text's ink: only a damage type keeps its colour,
// and hit points someone regains are green. For a screen reader it is decoration, the words say it.
// Markdown texts take the same terms through Markdown's `terms`.
// ============================================

import { Fragment, useMemo, type ReactNode } from 'react';
import { ArrowBigDown, ArrowBigUp, CirclePlus, FlameKindling, Heart, Moon, Ruler, Shield, ShieldCheck, Sword, type LucideIcon } from 'lucide-react';
import { cn } from '@/utils/cn';
import { ARROW } from './nameSymbol';
import { cutRuleTerms, type RuleTerm, type RuleTextPart } from '@/utils/ruleTerms';
import { knownStateIcon } from '@/utils/tokenStates';
import AbilityIcon from './AbilityIcon';
import ActionIcon from './ActionIcon';
import DamageTypeIcon from './DamageTypeIcon';
import DiceTerm from './DiceTerm';
import { TextDie } from './DieButton';
import ElementIcon from './ElementIcon';
import SlotGem from './SlotGem';
import StateIcon from './StateIcon';
import { TermPart } from './TermParts';
import type { RollTerm } from '@/utils/rules/effects/rollTerms';

const SIZE = 18;
// The 18 px symbol of a row's second line, its middle on the capitals' (AbilityWord ICON_ON_CAPS_18). It hangs 4 px over its place in the
// line above and below, so a line with a symbol is as tall as one without, also in the 12 px text of a stat block.
export const SYMBOL = 'ink-gap mr-1 -my-1 inline-block [vertical-align:calc(.35em-5px)] supports-[vertical-align:1cap]:[vertical-align:calc(.5cap-.3125rem)]';

const lucide = (Icon: LucideIcon, className?: string) => <Icon aria-hidden="true" strokeWidth={1.6} absoluteStrokeWidth className={cn('size-4.5', SYMBOL, className)} />;

function symbolOf(term: RuleTerm): ReactNode {
  switch (term.kind) {
    case 'damage': return <DamageTypeIcon type={term.key} size={SIZE} className={SYMBOL} />;
    case 'ability': return <AbilityIcon ability={term.key} size={SIZE} className={SYMBOL} />;
    case 'condition': {
      const icon = knownStateIcon(term.key);
      return icon && <StateIcon name={icon} size={SIZE} className={SYMBOL} />;
    }
    case 'action':
      if (term.key === 'action' || term.key === 'attack') return lucide(Sword);
      if (term.key === 'bonus') return lucide(CirclePlus);
      if (term.key === 'reaction') return <ElementIcon name="reaction" size={SIZE} className={SYMBOL} />;
      return <ActionIcon name={term.key} size={SIZE} className={SYMBOL} />;
    case 'save': return lucide(ShieldCheck);
    case 'distance': return lucide(Ruler);
    case 'hitPoints': return lucide(Heart, term.key === 'heal' ? 'text-success-ink' : undefined);
    case 'armorClass': return lucide(Shield);
    case 'rest': return lucide(term.key === 'short' ? FlameKindling : Moon);
    case 'advantage': {
      const Arrow = term.key === 'advantage' ? ArrowBigUp : ArrowBigDown;
      return <Arrow aria-hidden="true" {...ARROW} className={cn('size-4.5', SYMBOL)} />;
    }
    case 'spellSlot': return <span aria-hidden="true" className={cn(SYMBOL, '[--sheet-accent:currentColor]')}><SlotGem left /></span>;
    case 'concentration': return <StateIcon name="concentrating" size={SIZE} className={SYMBOL} />;
    case 'dice': case 'die': case 'castingModifier': case 'spellAttack': return null;
  }
}

/** The sheet's own number behind the words that name it: " (WIS +3 | Disciple of Life +3)", set apart from the rule's text by its ink. */
/** What a number is made of, in brackets behind it: in a rules text and in an opened log row. */
export const Figure = ({ of }: { of: string | readonly RollTerm[] }) => (
  <span data-rule-figure="" className="text-ink">
    {' '}
    {typeof of === 'string' ? <span className="whitespace-nowrap">(<span className="font-semibold">{of}</span>)</span> : of.map((term, i) => (
      // A bracket never stands alone at a line's end or start: it goes with its part.
      <Fragment key={`${term.label}-${i}`}>
        {i > 0 && <><span className="sr-only">, </span><span aria-hidden="true" className="mx-2 inline-block h-3 w-px bg-hairline align-[-1px]" />{'\u200b'}</>}
        <span className="whitespace-nowrap">{i === 0 && <span className="mr-0.5">(</span>}<TermPart term={term} />{i === of.length - 1 && ')'}</span>
      </Fragment>
    ))}
  </span>
);

/** One part of a cut text: plain words, dice, or a term with its symbol, which never stands on another line than the term's first word. */
export function RulePart({ text, term, figure }: RuleTextPart) {
  if (!term) return <>{text}</>;
  if (figure) return <><RulePart text={text} term={term} /><Figure of={figure} /></>;
  if (term.kind === 'castingModifier' || term.kind === 'spellAttack') return <>{text}</>;
  if (term.kind === 'die') return <span data-rule-term="dice" className="whitespace-nowrap"><TextDie expression={text} className={SYMBOL} /><span className="font-medium text-ink-secondary">{text}</span></span>;
  if (term.kind === 'dice') {
    // Where Markdown cuts a term in two ("1d6 **+ 3**"), the space at the cut is the text's.
    const sign = /^[+\u2212-]/.exec(text)?.[0];
    const dice = text.slice(sign?.length ?? 0).trimEnd();
    return <><span data-rule-term="dice" className="whitespace-nowrap">{sign}<TextDie expression={dice} className={cn(SYMBOL, sign && 'ml-0.5')} /><DiceTerm groups={[{ expression: dice }]} tap={false} fontSpace /></span>{text.slice((sign?.length ?? 0) + dice.length)}</>;
  }
  const first = /^\S+/.exec(text)?.[0] ?? text;
  return <><span data-rule-term={term.kind} data-damage={term.kind === 'damage' ? term.key : undefined} className="whitespace-nowrap">{symbolOf(term)}{first}</span>{text.slice(first.length)}</>;
}

/** A plain text, cut once for as long as it stands open. Inline: it stands in the caller's paragraph. */
export default function RuleText({ text }: { text: string }) {
  const parts = useMemo(() => cutRuleTerms(text), [text]);
  return <>{parts.map((part, i) => <RulePart key={i} {...part} />)}</>;
}
