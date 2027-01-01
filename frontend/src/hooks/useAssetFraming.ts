// ============================================
// Token picture framings, by asset id (Mistwarden, 2026-12-05)
//
// A token names its picture by address alone, so the framing of each picture
// a page draws is read here: asked of the server in batches
// (GET /api/assets/framing), kept for the page's life, and changed when the
// server says a picture was reframed (asset.framing.updated) or this page
// saves one.
// ============================================

import { useEffect, useSyncExternalStore } from 'react';
import { api } from '@/services/api';
import { socketClient } from '@/services/socket';
import { extractAssetId } from '@/utils/assetUrl';
import type { Framing } from '@/utils/framing';
import type { CardFraming } from '@/utils/pictureCut';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The most ids one request asks for, as the server allows. */
const BATCH = 100;

/** A picture's framing, and how the DM cut it for the card's banner, where they did (utils/pictureCut.ts). */
export type AssetFraming = Framing & { card?: CardFraming | null };

/** Each picture asked about: its framing, null while asked, undefined when the server gave none. */
const known = new Map<string, AssetFraming | null | undefined>();
const wanted = new Set<string>();
let timer: ReturnType<typeof setTimeout> | null = null;
let version = 0;
const listeners = new Set<() => void>();

function changed(): void {
  version += 1;
  for (const listener of listeners) listener();
}

function flush(): void {
  timer = null;
  const ids = [...wanted].slice(0, BATCH);
  for (const id of ids) {
    wanted.delete(id);
    known.set(id, null);
  }
  if (wanted.size > 0) timer = setTimeout(flush, 0);
  Promise.resolve().then(() => api.getAssetFramings(ids)).then(({ framings }) => {
    for (const [id, framing] of Object.entries(framings)) known.set(id, framing);
  }).catch(() => {
    // Drawn whole, as before framing; asked again on the next page load.
  }).finally(() => {
    for (const id of ids) if (known.get(id) === null) known.set(id, undefined);
    changed();
  });
}

/** The asset id a picture's address names, or null for an address that names none. */
export function framingAssetId(address: string | null | undefined): string | null {
  const id = extractAssetId(address);
  return id && UUID.test(id) ? id : null;
}

/** Ask the server for these pictures' framings, the ones not asked yet, together. */
export function requestFramings(addresses: readonly (string | null | undefined)[]): void {
  for (const address of addresses) {
    const id = framingAssetId(address);
    if (id && !known.has(id)) wanted.add(id);
  }
  if (wanted.size > 0 && timer === null) timer = setTimeout(flush, 10);
}

/** A picture's framing as known now; undefined until it is, and for an address that names no picture. */
export function framingFor(address: string | null | undefined): AssetFraming | undefined {
  const id = framingAssetId(address);
  return (id && known.get(id)) || undefined;
}

/** Record a framing this page saved or read with its asset, so every picture of it is drawn so at once. Without a `card` it keeps the one it has. */
export function rememberFraming(assetId: string, framing: AssetFraming): void {
  const card = framing.card === undefined ? known.get(assetId)?.card : framing.card;
  known.set(assetId, { focusX: framing.focusX, focusY: framing.focusY, zoom: framing.zoom, ...(card && { card }) });
  changed();
}

function onFramingUpdated(event: { assetId: string } & AssetFraming): void {
  if (typeof event?.assetId === 'string') rememberFraming(event.assetId, event);
}

/** Pages holding a framing; the server's reframings are listened for while there are any. */
let holders = 0;

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (holders++ === 0) socketClient.on('asset.framing.updated', onFramingUpdated);
  return () => {
    listeners.delete(listener);
    if (--holders === 0) socketClient.off('asset.framing.updated', onFramingUpdated);
  };
}

/** Whether a picture's framing is still to come: it may leave a part out. */
export function useFramingAsked(address: string | null | undefined): boolean {
  return useSyncExternalStore(subscribe, () => {
    const id = framingAssetId(address);
    return !!id && (known.get(id) === null || !known.has(id));
  });
}

/** A picture's framing, by its address; undefined (the whole picture) until it is known. */
export function useAssetFraming(address: string | null | undefined): AssetFraming | undefined {
  useEffect(() => requestFramings([address]), [address]);
  return useSyncExternalStore(subscribe, () => framingFor(address));
}

/**
 * For the map: asks for every address's framing and answers a number that
 * changes whenever a framing becomes known or changes, to repaint on.
 */
export function useAssetFramings(addresses: readonly (string | null | undefined)[]): number {
  const key = addresses.join('\n');
  // eslint-disable-next-line react-hooks/exhaustive-deps -- key stands for the addresses
  useEffect(() => requestFramings(addresses), [key]);
  return useSyncExternalStore(subscribe, () => version);
}

/** Forget everything (tests). */
export function resetFramingsForTests(): void {
  known.clear();
  wanted.clear();
  if (timer !== null) clearTimeout(timer);
  timer = null;
}
