// Added for Mistwarden on 2026-12-25.
/** What the Admin page's tabs share: how they write dates, their rows' second lines and slots, and their loading and failed states. */

import { isValidElement } from 'react';
import { createPortal } from 'react-dom';
import { RefreshCw } from 'lucide-react';
import Button from '@/components/ui/Button';
import { Row } from '@/components/ui/Row';
import type { FileSizeOptions } from '@/utils/format';

/** How the Admin page writes a size: "512.0 B", "1.5 KB", up to TB. */
export const ADMIN_SIZES: FileSizeOptions = { byteDecimals: 1, largest: 'TB' };

export function formatDate(dateStr: string | null): string {
  if (!dateStr) return '—';
  return new Date(dateStr).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

/** A day in a row's second line: "3 Sep", and the year too when it is not this one. */
export function shortDay(dateStr: string, now: Date = new Date()): string {
  const d = new Date(dateStr);
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(d.getFullYear() !== now.getFullYear() && { year: 'numeric' }) });
}

/** How long ago, by calendar days: "today", "yesterday", "3 days ago", "2 weeks ago", "a month ago". */
export function daysAgo(dateStr: string, now: Date = new Date()): string {
  const midnight = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  const days = Math.round((midnight(now) - midnight(new Date(dateStr))) / 86_400_000);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days} days ago`;
  const [n, unit] = days < 30 ? [Math.floor(days / 7), 'week'] : days < 365 ? [Math.floor(days / 30), 'month'] : [Math.floor(days / 365), 'year'];
  return n === 1 ? `a ${unit} ago` : `${n} ${unit}s ago`;
}

/** When a sign-in lock ends, the time of day. */
export function formatLockTime(dateStr: string): string {
  return new Date(dateStr).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

/** A moment in a row's second line: "today 09:14", "yesterday 20:02", "20 Dec 18:40". */
export function dayTime(dateStr: string, now: Date = new Date()): string {
  const ago = daysAgo(dateStr, now);
  const day = ago === 'today' || ago === 'yesterday' ? ago : shortDay(dateStr, now);
  return `${day} ${formatLockTime(dateStr)}`;
}

/** When a sign-in ends: "Expires in 40 min" today, "Expires tomorrow", "Expires in 29 days". */
export function expiresIn(dateStr: string | null, now: Date = new Date()): string {
  if (!dateStr) return 'Expiry unknown';
  const end = new Date(dateStr);
  const minutes = Math.floor((end.getTime() - now.getTime()) / 60_000);
  if (minutes < 0) return 'Expired';
  const midnight = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  const days = Math.round((midnight(end) - midnight(now)) / 86_400_000);
  if (days === 1) return 'Expires tomorrow';
  if (days > 1) return `Expires in ${days} days`;
  return minutes < 60 ? `Expires in ${minutes} min` : `Expires in ${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

/** A row's second line: its facts apart by short hairlines, what is empty left out. A part given as an element hands its class to the part's box, so a hidden part takes its hairline with it. */
export const facts = (...parts: (React.ReactNode | false | null | undefined)[]) => (
  <span className="library-row-parts">{parts.filter(Boolean).map((part, i) => <span key={i} className={isValidElement<{ className?: string }>(part) ? part.props.className : undefined}>{part}</span>)}</span>
);

/** Where a row's "..." stands: a 44 px hit area that does not make the row taller. */
export const MORE_SLOT = 'relative z-10 -my-2 flex w-11 shrink-0 justify-end';

export function LoadingRows({ label, count = 3 }: { label: string; count?: number }) {
  return (
    <>
      <span role="status" className="sr-only">{label}</span>
      {Array.from({ length: count }, (_, i) => (
        <Row
          key={i}
          aria-hidden="true"
          lead={<span className="size-10 rounded-full bg-fill" />}
          title={<span className="block h-2.5 w-[52%] rounded-[5px] bg-fill" />}
          line={<span className="block h-2.5 w-[74%] rounded-[5px] bg-fill" />}
        />
      ))}
    </>
  );
}

export function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <>
      <p role="alert" className="text-sm text-danger-ink">{message}</p>
      <Button variant="soft" className="mt-4 mb-3 w-full" icon={RefreshCw} onClick={onRetry}>Try again</Button>
    </>
  );
}

/** A tab's Refresh, drawn into the board's head (PageFrame headActions). */
export function HeadRefresh({ slot, onRefresh, busy }: { slot: HTMLElement | null; onRefresh: () => void; busy: boolean }) {
  if (!slot) return null;
  return createPortal(<Button variant="soft-ghost" iconOnly icon={RefreshCw} loading={busy} aria-label="Refresh" title="Refresh." className="size-11" onClick={onRefresh} />, slot);
}
