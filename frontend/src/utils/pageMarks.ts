// Added for Mistwarden on 2027-01-01.
/**
 * What the styles of the whole page go by, set on <body> while the element that says it is there. A `body:has(...)` says the
 * same without a line of script, but the browser then searches the whole page at every element that comes or goes: 3 ms each
 * time with a full campaign on the table, for every tab and tool.
 */
const mark = (name: string) => {
  // While one page gives way to the next, both may be there: the mark goes with the last.
  let there = 0;
  return (element: HTMLElement | null) => {
    if (!element) return undefined;
    there += 1;
    document.body.toggleAttribute(name, true);
    return () => { there -= 1; document.body.toggleAttribute(name, there > 0); };
  };
};

/** The ref of the campaign's table: it keeps clear of a notch itself, and the page's background picture lies under it unseen. */
export const atTable = mark('data-at-table');
/** The ref of a card that lies over the side panel, which hides while it is open. */
export const hidesPanel = mark('data-panel-hidden');
/** While a window that keeps the focus is open (useFocusTrap), or a menu of the top bar (TopBarMenu): what waits for an answer at the page's edge gives way to it. */
export const windowOpen = mark('data-window-open');
/** The ref of the tour while it runs: the map rail's hint for a touch screen stays away. */
export const touring = mark('data-touring');
