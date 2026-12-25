// Added for Mistwarden on 2026-12-25.
/** Symbols and separated parts on the printed sheet (styles/print.css). */

import { Fragment, type ReactNode } from 'react';

// The library drawings, inline: they print black and stay vectors, which a CSS mask (the screen's SymbolGlyph) or an <img> filter would not.
const RAW = import.meta.glob(['../../../../assets/library-icons/*.svg', '../../../sheet/tab-sheet/fight/sword.svg'], { eager: true, query: '?raw', import: 'default' }) as Record<string, string>;
const URLS = import.meta.glob(['../../../../assets/library-icons/*.svg', '../../../sheet/tab-sheet/fight/sword.svg'], { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const BY_URL = new Map(Object.entries(URLS).map(([path, url]) => [url, RAW[path]!.replace(/#fff\b/g, 'currentColor').replace(/>\s+</g, '><').trim()]));

/** A symbol before its word; hidden from screen readers, which read the word. */
export function Ico({ children }: { children: ReactNode }) {
  return <span className="pp-ico" aria-hidden="true">{children}</span>;
}

/** A library drawing by the URL the app's symbol helpers give (utils/libraryRowContent). */
export function PrintPicture({ src }: { src: string | undefined }) {
  const svg = src ? BY_URL.get(src) : undefined;
  return svg ? <span className="pp-ico" aria-hidden="true" dangerouslySetInnerHTML={{ __html: svg }} /> : null;
}

/** Parts of one line, set apart by short vertical hairlines; what is false or empty is left out. */
export function Parts({ parts }: { parts: readonly ReactNode[] }) {
  return (
    <span className="pp-parts">
      {parts.filter(Boolean).map((part, i) => <Fragment key={i}><span>{part}</span>{' '}</Fragment>)}
    </span>
  );
}
