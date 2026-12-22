// Added for Mistwarden on 2026-12-18.
// ============================================
// TitleTile: the 40 px tile with a 20 px icon (a game symbol 26 px, its ink as large as a line icon's in the approved head sketch) in the brand ink that stands
// before every large title (a panel's, a prompt card's, a dialog's), as the
// Dice tab's panel head drew it first (PanelHeader's tall header). One look
// everywhere (ui-design-rules §1 Type, Robin 18.12.).
// ============================================

import { isValidElement, type ReactElement } from 'react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/utils/cn';

export interface TitleTileProps {
  /** A lucide icon (drawn 20 px), or a drawn element such as <ActionIcon name="ready" size={20} />. */
  icon: LucideIcon | ReactElement;
  className?: string;
  /** The icon's ink class; the brand ink by default (a confirmation takes its variant's). */
  ink?: string;
}

export default function TitleTile({ icon, className, ink = 'text-brand-ink' }: TitleTileProps) {
  const Icon = icon as LucideIcon;
  return (
    <span aria-hidden="true" data-title-tile="" className={cn('inline-flex size-10 shrink-0 items-center justify-center rounded-[12px] bg-fill [&>[data-symbol]]:size-[1.625rem]', ink, className)}>
      {isValidElement(icon) ? icon : <Icon className="w-5 h-5" />}
    </span>
  );
}
