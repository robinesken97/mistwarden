// ============================================
// EmptyState: a page's "nothing here yet", as the dashboard's: the themed mascot (or an icon, for a search that found
// nothing), a title, a line or two, and the one next step across the width.
// ============================================

import { useTheme } from '@/contexts/ThemeContext';

export interface EmptyStateProps {
  /** Headline, e.g. "No characters yet". */
  title: string;
  /** One or two sentences of gentle guidance. */
  description?: string;
  /** Primary call-to-action, typically a <Button>. */
  action?: React.ReactNode;
  /** Override the mascot with a custom node (e.g. a lucide icon for search results). */
  icon?: React.ReactNode;
}

export default function EmptyState({ title, description, action, icon }: EmptyStateProps) {
  const { mascotUrl } = useTheme();

  return (
    <div className="flex flex-col items-center gap-3 pb-4 pt-7 text-center">
      {icon ?? <img src={mascotUrl} alt="" className="size-24 object-contain" />}
      <h3 className="font-body text-base font-bold text-ink [text-box:trim-both_cap_alphabetic]">{title}</h3>
      {description && <p className="max-w-105 text-sm leading-5 text-ink-muted [text-box:trim-both_cap_alphabetic]">{description}</p>}
      {action && <div className="flex flex-col self-stretch pt-1">{action}</div>}
    </div>
  );
}
