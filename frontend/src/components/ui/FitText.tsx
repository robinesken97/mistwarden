// Added for Mistwarden on 2027-01-01.
/** A closed field's words: the full text where it fits on one line, else its short form. Measured in the field, and again when its width changes. */

import { useLayoutEffect, useRef } from 'react';

export default function FitText({ full, short }: { full: string; short: string }) {
  const words = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = words.current!;
    const fit = () => {
      el.textContent = full;
      // An inline span has one rectangle for each line it takes.
      if (el.getClientRects().length > 1) el.textContent = short;
    };
    fit();
    const field = el.closest('button');
    if (!field || typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(fit);
    watch.observe(field);
    return () => watch.disconnect();
  }, [full, short]);
  return <span ref={words} />;
}
