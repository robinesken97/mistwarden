// Added for Mistwarden on 2026-12-20.
/**
 * The one head of a sheet section (owner, 20.12.: "die Überschriften im Charakterbogen sind hier alle unterschiedlich"): the block header
 * (BlockHeader, 16/700 ink, a 20 px symbol in the accent) over one accent line across the column (sheetStyle SHEET_TITLE, 12 px of ink on
 * each side). A value belongs beside the words (`count`, "0 / 150 lb"), a button or select at the right end (`end`, on the head's line,
 * its 44 px hit area over the line). Groups inside a section are no heads of this kind: sub-headers (BlockHeader tone="sub") without a line.
 */
import type { ReactNode } from 'react';
import { BlockHeader, type BlockHeaderProps } from '@/components/ui/Block';
import { SHEET_TITLE } from '../sheetStyle';

export function SheetHead({ icon, count, end, children }: { icon: BlockHeaderProps['icon']; count?: ReactNode; end?: ReactNode; children: ReactNode }) {
  return (
    <div className={SHEET_TITLE}>
      <BlockHeader as="h3" size={16} bold icon={icon} count={count} className="min-w-0 mt-[calc(round(down,1cap,1px)-1cap)] [&_svg]:text-(--sheet-accent)">{children}</BlockHeader>
      {end}
    </div>
  );
}
