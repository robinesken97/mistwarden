// Extend Vitest's expect with the jest-dom matchers (toBeInTheDocument and
// the rest). This entry also types them on Vitest's expect; the package's
// main entry types them only for Jest. jestDomTypes.test.ts checks it.
import '@testing-library/jest-dom/vitest';
import { configure } from '@testing-library/react';
import { settle } from '@/components/character-sheets/fifth-edition/components/justShown';
import { stackSettle } from '@/components/ui/stackSettle';
import { paint } from '@/utils/afterPaint';

// findBy* and waitFor give up after one second by default. On a loaded machine
// or a small CI runner a mocked request and the re-render after it can take
// longer, so a correct test fails at random. Three seconds only raises the
// ceiling: a passing test still finishes as soon as its condition holds.
configure({ asyncUtilTimeout: 3000 });

// What the cast window has just shown takes no press for 350 ms; a test presses faster than a hand. The tests of that rule turn it on.
settle.ms = 0;
// The same for the prompt cards over the map (stackSettle.ts).
stackSettle.ms = 0;
// What waits for the next frame to be on the screen (utils/afterPaint.ts): jsdom draws none.
paint.waits = false;

// jsdom has no pointer capture, and MapCanvas asks for it on every touch and
// pen press. Stubbed once, on Element, so a test can spy on it;
// hasPointerCapture answers from what was asked.
if (typeof Element !== 'undefined' && !('setPointerCapture' in Element.prototype)) {
  const captured = new WeakMap<Element, Set<number>>();
  const idsOf = (el: Element) => {
    let ids = captured.get(el);
    if (!ids) captured.set(el, (ids = new Set()));
    return ids;
  };
  Object.defineProperties(Element.prototype, {
    setPointerCapture: { configurable: true, writable: true, value(this: Element, pointerId: number) { idsOf(this).add(pointerId); } },
    releasePointerCapture: { configurable: true, writable: true, value(this: Element, pointerId: number) { idsOf(this).delete(pointerId); } },
    hasPointerCapture: { configurable: true, writable: true, value(this: Element, pointerId: number) { return idsOf(this).has(pointerId); } },
  });
}

// jsdom has no scrolling methods. Lists scroll to their
// newest entry on a timer after loading, which can fire after a test has
// ended, and an error then fails the whole run on a slow runner. Stubbed
// once, on Element, so a test can still define or spy on its own.
if (typeof Element !== 'undefined' && !('scrollTo' in Element.prototype)) {
  Object.defineProperty(Element.prototype, 'scrollTo', { configurable: true, writable: true, value() {} });
}

// jsdom says it knows content-visibility and hides nothing by it: what is put aside that way (SheetFrame's tabs) is `hidden` in a test,
// as in a browser without it.
if (typeof CSS !== 'undefined' && typeof CSS.supports === 'function') {
  const supports = CSS.supports.bind(CSS) as (...args: string[]) => boolean;
  CSS.supports = ((...args: string[]) => args[0] !== 'content-visibility' && supports(...args)) as typeof CSS.supports;
}
