// Added for Mistwarden on 2026-12-14.
// ============================================
// AutomationHint: the line under anything the app does by itself (mock
// `.auto`): a spark, what the app did ("Set by the app."), then the rule's
// tile, "Automation, Opportunity attacks". For the DM the tile's name opens
// campaign settings on the Rules tab, at that rule; a player, who has no
// Rules tab, reads it as plain words. 13/18 muted, the spark on the first line.
// ============================================

import type { ReactNode } from 'react';
import { useInRouterContext, useNavigate } from 'react-router';
import { AUTOMATION_GROUPS, type AutomationKey } from '@/constants/automation';
import { useOptionalCampaign } from '@/contexts/CampaignContext';
import GlyphIcon from './GlyphIcon';

/** The mock's spark (icons.svg `spark`). */
const SPARK = { x: 0, y: 0, parts: [{ d: 'M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6' }] };

/** The player results have a row of their own, no rule with modes (constants/automation.ts). */
type HintKey = AutomationKey | 'playerResults';
const tileLabel = (key: HintKey) => key === 'playerResults' ? 'Player results' : AUTOMATION_GROUPS.flatMap((g) => g.rules).find((r) => r.key === key)?.label ?? key;

export interface AutomationHintProps {
  /** The Automation tile that decides it. */
  ruleKey: HintKey;
  /** What the app did, one short sentence; "Set by the app." by default. */
  children?: ReactNode;
  /** A full stop after the tile's name, where the text before it is sentences. */
  stop?: boolean;
}

/** The rule's tile name, as the link (DM) or the plain words (player): for a note that carries it inside its own text. */
export function AutomationLink({ ruleKey }: { ruleKey: HintKey }) {
  const words = `Automation, ${tileLabel(ruleKey)}`;
  const routed = useInRouterContext();
  return routed ? <RulesLink words={words} ruleKey={ruleKey} /> : <PlainWords words={words} />;
}

/** The link's look as plain words. An inline block, as the button is: where it does not fit on the line it moves down whole, so the tile's name is not broken. */
const PlainWords = ({ words }: { words: string }) => <span className="inline-block text-left font-semibold text-accent-ink">{words}</span>;

export default function AutomationHint({ ruleKey, children = 'Set by the app.', stop }: AutomationHintProps) {
  return (
    <p className="automation-hint flex items-start gap-1.5 text-sm text-ink-muted">
      {/* The 14 px glyph centred on the first line's capitals: its box reaches half the difference above and below them, so a one-line note is as tall as its words. */}
      <GlyphIcon glyph={SPARK} size={14} className="my-[calc((1cap_-_14px)/2)] shrink-0 text-accent-ink" />
      <span className="hint min-w-0 text-sm">
        {children}{' '}
        {/* Held together, so the stop never starts a line. */}
        {stop ? <span className="whitespace-nowrap"><AutomationLink ruleKey={ruleKey} />.</span> : <AutomationLink ruleKey={ruleKey} />}
      </span>
    </p>
  );
}

function RulesLink({ words, ruleKey }: { words: string; ruleKey: HintKey }) {
  const navigate = useNavigate();
  const ctx = useOptionalCampaign();
  const campaignId = ctx?.campaign?.id;
  if (!campaignId || ctx?.userRole !== 'GM') return <PlainWords words={words} />;
  return (
    <button
      type="button"
      onClick={() => navigate(`/campaigns/${campaignId}/settings`, { state: { fromTable: true, tab: 'rules', rule: ruleKey } })}
      className="touch-hit text-left font-semibold text-accent-ink hover:underline focus-visible:outline-2 focus-visible:outline-brand"
    >
      {words}
    </button>
  );
}
