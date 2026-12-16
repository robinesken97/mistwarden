// Added for Mistwarden on 2026-12-16.
/**
 * The one button of a sheet head (rules §3): a ghost icon button, no border and no fill, its 44 px hit area over the title's line,
 * so the head stays as tall as its words and the icon ends on the rows' right line. The label is its name and its tooltip (`tip`: a
 * shorter word for the tooltip).
 */
import { Pencil } from 'lucide-react';
import IconButton, { type IconButtonProps } from '@/components/ui/IconButton';
import Tooltip from '@/components/ui/Tooltip';

export default function HeadButton({ icon = Pencil, label, tip = label, ...rest }: Omit<IconButtonProps, 'icon' | 'ghost' | 'size'> & Partial<Pick<IconButtonProps, 'icon'>> & { tip?: string }) {
  return (
    <Tooltip content={tip} className="-my-4 -mr-2 shrink-0 font-body font-normal">
      {/* The hit area 4 px to the left: on a phone (12 px beside the sheet) it would else reach past the page and scroll it sideways. */}
      <IconButton ghost size="hit" icon={icon} label={label} className="after:-translate-x-1" {...rest} />
    </Tooltip>
  );
}
