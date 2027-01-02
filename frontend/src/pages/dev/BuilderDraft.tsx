// Added for Mistwarden on 2027-01-02.
// ============================================
// Drafts for the builder's steps (Robin looks at pictures of them before anything is built): the real builder of /dev/builder with the
// draft in the place of the step's own body. /dev/builder-draft, dev only. Takes /dev/builder's parameters, with these:
//   ?c=cleric&step=6          Spells
//   ?c=cleric&step=3&form=a   Abilities as rows, form=b as tiles; &method=pointBuy | manual
//   ?c=cleric&step=0          Race
//   &domain=Name&given=Spell,Spell   the domain and what it gives
// ============================================

import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { TriangleAlert } from 'lucide-react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import BuilderDev from './Builder';
import AbilitiesDraft from './builderDraft/AbilitiesDraft';
import SpellsDraft from './builderDraft/SpellsDraft';

const step = Number(new URLSearchParams(window.location.search).get('step') ?? 0);
const DRAFTS: Record<number, (props: { foot: (words: ReactNode, warning?: boolean) => ReactNode }) => ReactNode> = { 3: AbilitiesDraft, 6: SpellsDraft };
const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

// The frame's own zoom from 1800 px on goes (brief 166): the root font grows from 1920 px by itself.
const STYLE = '[role=dialog] { zoom: 1 !important } [data-marked] > span:not([data-mark]) { display: none } [role=dialog] ol button > :first-child > span:not([data-mark]):has(> span) { font-size: 0; background: var(--color-surface); border: 2px solid var(--color-accent) } [role=dialog] ol button > :first-child > span:not([data-mark]) > span { display: none } main[data-draft] > :not([data-draft-body]) { display: none }';

/** What is still open, beside the footer's buttons: StepFrame has no place for it yet. */
function Foot({ into, children }: { into: Element; children: ReactNode }) {
  return createPortal(<p className="order-first mr-1 flex items-center gap-4 text-sm leading-5 text-ink-muted after:h-7 after:w-px after:bg-hairline max-sm:hidden">{children}</p>, into);
}

/** The rail's mark of a step: a warning for what goes past the rules, an empty ring for what is open. No number: the footer says what. */
function Mark({ warning }: { warning?: boolean }) {
  const at = document.querySelectorAll('[role=dialog] ol button > :first-child')[step];
  useEffect(() => { at.setAttribute('data-marked', ''); return () => at.removeAttribute('data-marked'); }, [at]);
  return createPortal(warning
    ? <span data-mark="" className="absolute -right-[17px] -bottom-1 grid size-4.5 place-items-center rounded-full bg-surface text-warning-ink"><TriangleAlert className="size-3.5" strokeWidth={2.5} aria-label="Differs from the rules" /></span>
    : <span data-mark="" role="img" aria-label="Something is open" className="absolute -right-[15px] -bottom-0.5 size-3.5 rounded-full border-2 border-accent bg-surface shadow-[0_0_0_2px_var(--color-surface)]" />, at);
}

export default function BuilderDraft() {
  const [frame, setFrame] = useState<{ main: Element; foot: Element } | null>(null);
  useEffect(() => {
    const main = document.querySelector('[role=dialog] main');
    if (!main) return;
    main.setAttribute('data-draft', '');
    setFrame({ main, foot: document.querySelector('[role=dialog] footer > :last-child')! });
  }, []);
  const Draft = DRAFTS[step];
  return (
    <>
      <style>{STYLE}</style>
      <BuilderDev />
      {frame && Draft && createPortal(
        <QueryClientProvider client={client}>
          <div data-draft-body="" className="flex min-h-0 flex-1 flex-col"><Draft foot={(words, warning) => <><Foot into={frame.foot}>{words}</Foot><Mark warning={warning} /></>} /></div>
        </QueryClientProvider>, frame.main)}
    </>
  );
}
