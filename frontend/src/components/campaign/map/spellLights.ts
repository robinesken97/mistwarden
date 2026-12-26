// Added for Mistwarden on 2026-12-18.
// ============================================
// A light a spell puts on the tokens in its area (Faerie Fire: "objects and
// affected creatures shed dim light in a 10-foot radius"): the DM's
// placement adds, for each token the area hits (areaHitFor), an area of
// the light's effect and radius following that token, so the light moves
// with it (utils/areaGeometry.ts areaLights). Each keeps the spell, its clock
// its audience and its caster's concentration, so all end together.
//
// shortcut: every token in the area is outlined; the DM erases the light of
// a creature that made its save.
// ============================================

import { AREA_LIMITS } from '@/constants/areaLimits';
import type { NewArea } from '@/types/areas';
import { areaHitFor, areaPath, tokensInArea, type AreaFrame, type AreaSpec } from '@/utils/areaGeometry';
import { tokenCentre, type CentredToken } from '@/utils/tokenCentre';
import type { TokenLight } from '@/utils/spellAreaPresets';

const OUTLINE = ' (outline)';

/**
 * The areas of light a placed spell area puts on the tokens in it, as area:add takes them. `area` is the area as
 * placed: its outline, and the label, spell, look, audience, clock and
 * concentration the lights keep.
 */
export function tokenLightAreas<T extends CentredToken & { id: string }>(
  area: AreaSpec & Pick<NewArea, 'label' | 'spellId' | 'remainingRounds' | 'audience' | 'element' | 'concentrationOf'>,
  frame: AreaFrame,
  tokens: readonly T[],
  light: TokenLight,
): NewArea[] {
  const { outline } = areaPath(area, frame);
  const name = area.label ?? 'Light';
  return tokensInArea(tokens, outline, frame, areaHitFor(area, frame)).map((token) => {
    const centre = tokenCentre(token, frame);
    return {
      shape: 'sphere',
      anchorX: centre.x,
      anchorY: centre.y,
      angle: 0,
      sizeFt: light.sizeFt,
      widthFt: null,
      exact: true,
      element: area.element,
      animated: false,
      label: `${name.slice(0, AREA_LIMITS.maxLabelLength - OUTLINE.length)}${OUTLINE}`,
      spellId: area.spellId ?? null,
      audience: area.audience ?? 'ALL',
      followTokenId: token.id,
      remainingRounds: area.remainingRounds ?? null,
      // The area's concentration holds each light too: they end with it (services/areaConcentration.ts).
      concentrationOf: area.concentrationOf ?? null,
      effect: light.effect,
      damage: null,
      damageType: null,
      saveAbility: null,
      saveDc: null,
      difficultTerrain: false,
    };
  });
}
