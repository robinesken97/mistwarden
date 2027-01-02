// Added for Mistwarden on 2026-12-26.
/** A token's senses, and the light it carries, as they are written: kept in feet where the map's scale differs, and edited where they hold now. */

import type { CarriedLight } from '../types/walls';
import type { FormSight } from './visibilityRule';

interface Sensing {
  sightRadius?: number | null;
  effectSightRadius?: number | null;
  blindsightRadius?: number | null;
  truesightRadius?: number | null;
  formSight?: FormSight | null;
  light?: CarriedLight | null;
}

/** The most a radius may be, in squares (validators/tokens.ts TokenSightRadiusSchema). */
const MOST = 200;
/** The most a light's radius may be, and the least its dim one may, in squares (validators/walls.ts CarriedLightSchema). */
const MOST_LIT = 100;
const LEAST_DIM = 0.5;
const RADII = ['sightRadius', 'effectSightRadius', 'blindsightRadius', 'truesightRadius'] as const;

/** A token's light as one string, whatever order its fields are stored in, and whether it burns or not. */
const lightKey = ({ brightRadius, dimRadius, color }: Pick<CarriedLight, 'brightRadius' | 'dimRadius'> & { color?: unknown }): string => JSON.stringify([brightRadius, dimRadius, color]);

interface Lit { light?: CarriedLight | null; metadata?: Record<string, unknown> | null }

/**
 * Whether the light a token carries is one its character's own gear set (services/itemUse.ts setLight), not the DM's or a
 * spell's: `metadata.lantern` is that light, as it was set or rescaled. `metadata.gearLight` is the word it goes by.
 */
export const litFromGear = (token: Lit): boolean => !!token.light && token.metadata?.lantern === lightKey(token.light);

/** The token with its gear's light: marked as the gear's while it burns. Put out it is marked no more, so what the DM lights later is the DM's. */
export function withGearLight<T extends Lit>(token: T, light: CarriedLight, gear: string): T {
  const { lantern: _was, gearLight: _by, ...metadata } = token.metadata ?? {};
  return { ...token, light, metadata: { ...metadata, ...(light.enabled && { lantern: lightKey(light), gearLight: gear }) } };
}

/** `token`, its radii and those of its light (squares) reaching as many feet on a map of `to` feet a square as they did on one of `from`. */
export function rescaleSenses<T extends object>(token: T, from: number | null, to: number | null): T {
  const factor = (from || 5) / (to || 5);
  if (factor === 1) return token;
  const squares = (n: number) => Math.min(MOST, n * factor);
  const out = { ...token } as T & Sensing;
  for (const field of RADII) {
    const radius = out[field];
    if (typeof radius === 'number') (out as Sensing)[field] = squares(radius);
  }
  const form = out.formSight;
  if (form) (out as Sensing).formSight = { ...form, darkvision: squares(form.darkvision), blindsight: squares(form.blindsight), truesight: squares(form.truesight) };
  const { light } = out;
  if (light) {
    const scaled = { ...light, brightRadius: Math.min(MOST_LIT, light.brightRadius * factor), dimRadius: Math.max(LEAST_DIM, Math.min(MOST_LIT, light.dimRadius * factor)) };
    (out as Sensing).light = scaled;
    // Its gear's light still, on the new scale.
    if (litFromGear(token as Lit)) return { ...out, light: scaled, metadata: { ...(out as Lit).metadata, lantern: lightKey(scaled) } };
  }
  return out;
}

/** An edit of a token in a form: what it says of the senses changes the form's values, and the creature's own stay as they are. */
export function intoFormSight<T extends Sensing & { ignoresMagicalDarkness?: boolean }>(form: FormSight, changes: T): T {
  const { sightRadius, blindsightRadius, truesightRadius, ignoresMagicalDarkness, ...rest } = changes;
  if ([sightRadius, blindsightRadius, truesightRadius, ignoresMagicalDarkness].every((v) => v === undefined)) return changes;
  return {
    ...rest,
    formSight: {
      ...form,
      ...(typeof sightRadius === 'number' && { darkvision: sightRadius }),
      ...(typeof blindsightRadius === 'number' && { blindsight: blindsightRadius }),
      ...(typeof truesightRadius === 'number' && { truesight: truesightRadius }),
      ...(ignoresMagicalDarkness !== undefined && { ignoresMagicalDarkness }),
    },
  } as T;
}
