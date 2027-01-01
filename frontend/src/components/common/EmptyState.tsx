// ============================================
// EmptyState: a page's "nothing here yet", centred: the themed mascot (or an icon), one sentence with a period and at
// most one next step across the width. Never a button the page already shows.
// ============================================

import { useTheme } from '@/contexts/ThemeContext';

export interface EmptyStateProps {
  /** The sentence, e.g. "No characters yet.". */
  title: string;
  /** A quieter line under it. */
  line?: React.ReactNode;
  /** Primary call-to-action, typically a <Button>. */
  action?: React.ReactNode;
  /** Override the mascot with a custom node (e.g. a lucide icon for search results). */
  icon?: React.ReactNode;
}

export default function EmptyState({ title, line, action, icon }: EmptyStateProps) {
  const { mascotUrl } = useTheme();

  return (
    // Under a group head (`.row-group`) the head brings the air.
    <div className="flex flex-col items-center gap-3 pb-4 pt-7 text-center in-[.row-group]:pt-0">
      {icon ?? <img src={mascotUrl} alt="" className="size-24 object-contain" />}
      <h3 className="font-body text-base font-bold text-ink text-balance [text-box:trim-both_cap_alphabetic]">{title}</h3>
      {line && <p className="text-sm text-ink-muted text-balance wrap-anywhere">{line}</p>}
      {action && <div className="flex flex-col self-stretch pt-1">{action}</div>}
    </div>
  );
}
