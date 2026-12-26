// Added for Mistwarden on 2026-12-26.
/**
 * The paper's card, of a spell or a magic item: the name with its symbol in the middle, a small line under it, a
 * hairline, then what the caller puts in it. `span`: its width in sixths of the page; `tick`: what stands at its corner.
 * Styles: styles/print.css .pp-card.
 */

import type { HTMLAttributes, ReactNode } from 'react';
import type { CardWidth } from '@/utils/printSpells';

type Props = HTMLAttributes<HTMLElement> & { span: CardWidth; name: ReactNode; line: ReactNode; tick?: 'circle' | 'always'; tickMark?: ReactNode };

export function PrintCard({ span, name, line, tick, tickMark, children, ...rest }: Props) {
  return (
    <article className="pp-card" data-span={span} data-tick={tick} {...rest}>
      <div className="pp-card-head">
        <div className="pp-card-name" data-ticked={tick}>
          {/* In the name's first line, so that the circle stands on the middle of its capitals. */}
          {tick && <span className="pp-tick">{tickMark}</span>}
          <span>{name}</span>
        </div>
        <div className="pp-muted pp-card-line">{line}</div>
      </div>
      {children}
    </article>
  );
}
