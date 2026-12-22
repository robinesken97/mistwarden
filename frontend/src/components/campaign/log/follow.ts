// Added for Mistwarden on 2026-12-22.
// Following the log to where it changed: damage joins its attack's card, which may stand above other entries.

/** The card holding the entry, where that is not the log's last: at the end, following means going to the bottom. */
export function olderCard(log: HTMLElement, id: string): HTMLElement | null {
  const cards = [...log.querySelectorAll<HTMLElement>('[data-log-ids]')];
  const card = cards.find((c) => c.dataset.logIds!.split(' ').includes(id));
  return card && card !== cards[cards.length - 1] ? card : null;
}

/** Scrolls the log's own box, not the page, until the card is in it. */
export function bringIntoView(box: HTMLElement, card: HTMLElement): void {
  const view = box.getBoundingClientRect();
  const at = card.getBoundingClientRect();
  if (at.top < view.top) box.scrollTop -= view.top - at.top;
  else if (at.bottom > view.bottom) box.scrollTop += Math.min(at.bottom - view.bottom, at.top - view.top);
}

export const isBelow = (box: HTMLElement, card: HTMLElement): boolean => card.getBoundingClientRect().top >= box.getBoundingClientRect().bottom;
