// Added for Mistwarden on 2026-12-19 (Robin's icon picks, replaces the H / R / I / V placeholder of /dev/target-pick).
// ============================================
// ConsequenceMark: what a hit's defenses did to its damage, as the picked symbol of the element
// (ElementIcon: half, resisted, immune, vulnerable) in a 16 px box. Its name is a tooltip and the
// words for a screen reader. One definition for the dice log and the cards.
// ============================================

import type { ElementIconName } from './ElementIcon';
import ElementIcon from './ElementIcon';
import Tooltip from './Tooltip';

export type MarkKind = 'half' | 'resistance' | 'immunity' | 'vulnerability';

export const CONSEQUENCE_MARKS: Record<MarkKind, { word: string; icon: ElementIconName }> = {
  half: { word: 'Half damage, the save succeeded', icon: 'half' },
  resistance: { word: 'Resisted', icon: 'resisted' },
  immunity: { word: 'Immune', icon: 'immune' },
  vulnerability: { word: 'Vulnerable', icon: 'vulnerable' },
};

/** `className`: on the tooltip's wrapper (a log's marks give it a 44 px tap area that never moves them). */
export default function ConsequenceMark({ kind, className, pointer, tip }: { kind: MarkKind; className?: string; /** Tooltip's pointer on the bubble. */ pointer?: boolean; /** The mark's sentence where it names its type ("Immune to fire."), else its word. */ tip?: string }) {
  const { word, icon } = CONSEQUENCE_MARKS[kind];
  return (
    <Tooltip content={tip ?? `${word}.`} tap pointer={pointer} className={className}>
      <span role="img" aria-label={tip ? tip.replace(/\.$/, '') : word} data-mark={kind} className="inline-grid size-4 shrink-0 place-items-center text-ink-secondary">
        <ElementIcon name={icon} size={16} />
      </span>
    </Tooltip>
  );
}
