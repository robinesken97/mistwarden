// Added for Mistwarden on 2027-01-02.
/**
 * Scrolls `row` into sight in the list it stands in, just far enough, as `scrollIntoView({ block: 'nearest' })` does. That one
 * does nothing in a panel that is put aside (constants/layout PANEL_AWAY), so a list that follows the game while another
 * tab shows uses this: the row is in its place before the panel is seen.
 */
export function scrollToRow(row: Element | null | undefined): void {
  let list = row?.parentElement;
  while (list && !(list.scrollHeight > list.clientHeight && /auto|scroll/.test(getComputedStyle(list).overflowY))) list = list.parentElement;
  if (!row || !list) return;
  const style = getComputedStyle(list);
  const at = row.getBoundingClientRect();
  const top = list.getBoundingClientRect().top + list.clientTop;
  const above = at.top - top - (parseFloat(style.scrollPaddingTop) || 0);
  const below = at.bottom - top - list.clientHeight + (parseFloat(style.scrollPaddingBottom) || 0);
  // One that is too tall for the list shows from its top.
  if (above < 0) list.scrollTop += above;
  else if (below > 0) list.scrollTop += Math.min(above, below);
}
