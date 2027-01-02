// Added for Mistwarden on 2027-01-01.
/** Put the keyboard on the map, which takes its keys. */
export function focusTheMap() {
  document.querySelector<HTMLElement>('[role="application"][aria-label="Map"]')?.focus({ preventScroll: true });
}
