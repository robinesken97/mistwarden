// Added for Mistwarden on 2027-01-01.
/** The dashboard's way to the admin area, with the number of accounts that wait for approval. */

import { Shield } from 'lucide-react';
import { FRAME_BUTTON } from '@/components/ui/PageFrame';
import { usePendingApprovalsQuery } from '@/hooks/queries';
import { cn } from '@/utils/cn';

export default function AdminShield({ onOpen }: { onOpen: () => void }) {
  const waiting = usePendingApprovalsQuery().data ?? 0;
  const says = waiting > 0 ? `${waiting} ${waiting === 1 ? 'account waits' : 'accounts wait'} for approval.` : '';
  return (
    <button type="button" onClick={onOpen} className={cn(FRAME_BUTTON, 'relative')} aria-label={says ? `Go to Admin Panel. ${says}` : 'Go to Admin Panel'} title={says || 'Admin panel.'}>
      <Shield className="size-5" aria-hidden="true" />
      {waiting > 0 && (
        <span aria-hidden="true" className="absolute top-0.5 right-0.5 inline-flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-brand-ink px-1 text-xs font-bold text-on-brand">{waiting}</span>
      )}
    </button>
  );
}
