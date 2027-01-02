/** Calls `measure` every `ms` until it says nothing has changed: what slides in on a slow device is still on its way at the first look. Returns the way to stop. */
export function untilStill(measure: () => boolean, ms: number): () => void {
  let timer = setTimeout(function look() {
    if (measure()) timer = setTimeout(look, ms);
  }, ms);
  return () => clearTimeout(timer);
}
