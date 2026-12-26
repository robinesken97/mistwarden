// Added for Mistwarden on 2026-12-26.
/**
 * The form a sheet keeps (services/transform.ts, which re-exports these), for whoever writes a whole sheet. A module of its
 * own with nothing beneath it, so that a writer does not take the whole of the forms' service with it.
 */

import { readFormHp } from '../utils/characterHp';
import type { StoredForm } from './transform';

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** The form on a sheet, or null. */
export function formOf(sheet: unknown): StoredForm | null {
  const form = rec(rec(sheet).hp).form;
  // A form is one by its hit points, as the bars read it (utils/characterHp.ts readFormHp): a current and a positive maximum.
  return readFormHp(form) ? (form as StoredForm) : null;
}

/** `next`, a whole sheet saved, with the form `stored` holds, or none where it holds none: a form changes only through this service and the hit points. A save that names no hit points gets the stored ones back with it. */
export function withStoredForm<T>(stored: unknown, next: T): T {
  const kept = formOf(stored);
  const sent = rec(rec(next).hp);
  if (!kept && sent.form === undefined) return next;
  if (!rec(next).hp) return { ...rec(next), hp: rec(stored).hp } as T;
  const { form: _sent, ...hp } = sent;
  return { ...rec(next), hp: kept ? { ...hp, form: kept } : hp } as T;
}
