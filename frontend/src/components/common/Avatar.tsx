// Added for Mistwarden on 2026-12-25: moved out of campaign/LibraryRow, so that a page can draw it without the library's queries.

/** A member's symbol in a library row: their initial in a brand-tinted circle (the campaign settings' members, the Gallery's players). */
export function Avatar({ name, ring }: { name: string; ring?: string }) {
  return (
    <span aria-hidden="true" className="grid size-full place-items-center rounded-full bg-fill font-bold text-ink" style={ring ? { boxShadow: `inset 0 0 0 2px ${ring}` } : undefined}>
      <span className="uppercase [text-box:trim-both_cap_alphabetic]">{name[0] ?? '?'}</span>
    </span>
  );
}
