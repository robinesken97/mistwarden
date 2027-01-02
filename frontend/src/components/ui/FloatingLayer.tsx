// ============================================
// FloatingLayer: where a menu or a picker that floats over the page is drawn
//
// What it holds is drawn on <body>, and it adds no element of its own, so
// the menu keeps its root, its classes, its ref and its placement. A portal
// keeps its place in React's tree, so React's events from inside it still
// reach the components it is rendered in.
//
// Why the body: a menu's `fixed z-50` or `z-60` root is then in front of the
// page's columns, whatever they stack (a `z-*` on the page's root or its
// <main> at or above the menus' own would put the page in front), and clear
// of an ancestor's transform, which would hold a `fixed` element inside it.
//
// What it holds comes and goes with the menus' movement (slideAway.ts);
// `motion` gives another one, or null where it has its own.
// ============================================

import { Fragment, useCallback, type FragmentInstance, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { menuMotion, type Motion } from './slideAway';

export interface FloatingLayerProps {
  children: ReactNode;
  motion?: Motion | null;
}

export default function FloatingLayer({ children, motion = menuMotion }: FloatingLayerProps) {
  const parts = useCallback((all: FragmentInstance | null) => {
    if (!all || !motion) return undefined;
    const ends = new Map<Element, (() => void) | undefined>();
    // React tells an observer of each element as it comes and as it goes.
    // shortcut: also of what a portal right among the children holds, which both would move; put such a window beside the layer.
    const watch = {
      observe: (el: Element) => { ends.set(el, motion(el as HTMLElement)); },
      unobserve: (el: Element) => { ends.get(el)?.(); ends.delete(el); },
    } as unknown as ResizeObserver;
    all.observeUsing(watch);
    return () => all.unobserveUsing(watch);
  }, [motion]);
  return createPortal(<Fragment ref={parts}>{children}</Fragment>, document.body);
}
