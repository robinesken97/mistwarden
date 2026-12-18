// Added for Mistwarden on 2026-12-16 (descriptions, second round, dev page only).
// The sheet of fact symbols the owner approves (?sample=symbols): per fact the symbol chosen at 1x in its head row and at 4x, one alternative at 4x, and why.
import { INLINE_SYMBOL } from '@/components/campaign/LibraryRow';
import { FACT_SYMBOLS, FACT_SYMBOL_CHOICES } from '@/components/common/factSymbols';
import { cn } from '@/utils/cn';

export default function SymbolSheet() {
  return (
    <div className="grid w-full gap-x-8 gap-y-0 p-6 sm:grid-cols-2">
      {FACT_SYMBOL_CHOICES.map(({ name, fact, where, alt, note }) => {
        const Chosen = FACT_SYMBOLS[name];
        const Alt = alt.symbol;
        return (
          <div key={name} className="border-t border-(--row-rule)"><div className="flex items-center gap-4 py-3">
            <div className="flex w-44 shrink-0 flex-col gap-3">
              <p className="m-0 text-sm leading-5 text-ink-muted [text-box:trim-both_cap_alphabetic]">
                <span className="inline-block w-6"><Chosen size={14} className={cn(INLINE_SYMBOL, 'size-3.5 text-ink-secondary')} /></span>{fact}
              </p>
              <p className="m-0 text-xs leading-4 text-ink-muted [text-box:trim-both_cap_alphabetic]">{where}</p>
            </div>
            <div className="flex w-28 shrink-0 justify-center text-ink"><Chosen size={56} className="size-14" /></div>
            <div className="flex w-28 shrink-0 flex-col items-center gap-2 text-ink-secondary"><Alt size={56} className="size-14" /><span className="text-xs leading-4">{alt.label}</span></div>
            <p className="m-0 min-w-0 text-xs leading-4 text-ink-muted">{note}</p>
          </div></div>
        );
      })}
    </div>
  );
}
