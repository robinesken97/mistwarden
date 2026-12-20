// Added for Mistwarden on 2026-12-20.
// ============================================
// /dev/small-choices (dev builds only, nothing in the app): three small pictures for the owner's questions of 20.12.
// ?c=turn   the turn state of the sheet's Actions section: ?v=before | a | b (smallChoices/Turn.tsx)
// ?c=area   the squares an area counts, lightly tinted: ?s=circle2|fireball|cone|line|cube|sphere|large|free, ?map=dark|light, ?t=1|2 (smallChoices/Areas.tsx)
// ?c=x      the X box of a head: ?k=dialog|rail, ?size=26|32|36|44 (smallChoices/XBox.tsx)
// ============================================

import { lazy, Suspense } from 'react';

const Turn = lazy(() => import('./smallChoices/Turn'));
const Areas = lazy(() => import('./smallChoices/Areas'));
const XBox = lazy(() => import('./smallChoices/XBox'));

const KIND = new URLSearchParams(window.location.search).get('c') ?? 'turn';

export default function SmallChoices() {
  return (
    <Suspense fallback={null}>
      {KIND === 'area' ? <Areas /> : KIND === 'x' ? <XBox /> : <Turn />}
    </Suspense>
  );
}
