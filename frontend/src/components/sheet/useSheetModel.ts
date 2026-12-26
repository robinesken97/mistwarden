// Added for Mistwarden on 2026-12-23.
/** The sheet's model: the core derivations, the head and the tab list. Each tab derives its own part (tab-x/model.ts). */

import { useTableChrome } from '@/stores/tableChromeStore';
import { useMemo } from 'react';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { conditionKey } from '@/utils/conditions';
import { useOptionalCampaign } from '@/contexts/CampaignContext';
import { useEffectsOfCharacter, useGameStore } from '@/stores/gameStore';
import { movementRule } from '@/utils/movementCost';
import { sheetCore } from './model/core';
import { headModel } from './model/head';
import { tabModel } from './model/tabs';
import type { SheetProps } from './types';

/** `ownShown`: in a changed form, the own sheet is the one shown. */
export function useSheetModel(props: SheetProps, ownShown = false) {
  const { form, castInForm, rollRules, trackEncumbrance, onRoll, rollMode, inspirationAsPoints } = props;
  const all = useEffectsOfCharacter(props.character.id);
  // In the player preview the DM's store still holds the effects a player is not sent.
  const previewing = useTableChrome((s) => s.playerPreview);
  const effects = useMemo(() => (previewing ? all.filter((e) => !e.hidden) : all), [all, previewing]);
  // Nor are they sent a condition that only hidden effects give.
  const character = useMemo(() => {
    const { conditions, hiddenConditions } = props.character.data as FifthEditionCharacterData;
    if (!previewing || !conditions || !hiddenConditions?.length) return props.character;
    const hidden = new Set(hiddenConditions.map(conditionKey));
    return { ...props.character, data: { ...props.character.data, conditions: conditions.filter((c) => !hidden.has(conditionKey(c))) } } as typeof props.character;
  }, [props.character, previewing]);
  const combatant = useGameStore((s) => (s.combat.active ? s.combat.combatants.find((c) => c.characterId === character.id) : undefined));
  const movementCounted = movementRule(useOptionalCampaign()?.campaign?.automation) === 'auto';
  const core = useMemo(() => sheetCore({ character, form, castInForm, rollRules, trackEncumbrance }, effects, ownShown), [character, form, castInForm, rollRules, trackEncumbrance, effects, ownShown]);
  const head = headModel(core, {
    onRoll, rollMode, rollRules, inspirationAsPoints, combatant, movementCounted,
    gameSystem: character.gameSystem, characterName: character.name, campaignId: character.campaignId,
  });
  return { core, head, tabs: tabModel(core, effects, character.id) };
}
