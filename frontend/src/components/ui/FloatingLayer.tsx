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
// ============================================

import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';

export interface FloatingLayerProps {
  children: ReactNode;
}

export default function FloatingLayer({ children }: FloatingLayerProps) {
  return createPortal(children, document.body);
}
