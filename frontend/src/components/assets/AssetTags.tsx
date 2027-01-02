// Added for Mistwarden on 2026-12-25.
import { cn } from '@/utils/cn';

/** An asset's tags as small pills, the first `max` of them and "+N" for the rest; nothing without tags. */
export default function AssetTags({ tags, max = tags.length, className }: { tags: readonly string[]; max?: number; className?: string }) {
  if (tags.length === 0) return null;
  const shown = tags.length > max ? [...tags.slice(0, max), `+${tags.length - max}`] : tags;
  return (
    <span className={cn('flex min-w-0 flex-wrap gap-1.5', className)}>
      {shown.map((tag) => (
        <span key={tag} className="inline-flex min-h-5 min-w-0 items-center rounded-[10px] bg-fill px-2 py-1 text-xs font-semibold text-ink-muted">
          <span className="min-w-0 break-words [text-box:trim-both_cap_alphabetic]">{tag}</span>
        </span>
      ))}
    </span>
  );
}
