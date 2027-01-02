/**
 * FifthEditionCharacterEditor Component
 *
 * Editable 5E character sheet with auto-calculation, validation,
 * color customization, and token upload functionality.
 */

import { originWords } from '@/utils/originWords';
import React, { useState, useEffect, useRef, useId } from 'react';
import { useOptionalCampaign } from '@/contexts/CampaignContext';
import { useStandsIn } from '@/hooks/useStandsIn';
import { Character } from '../../../types';
import type { CharacterData } from '../../../types';
import type {
  FifthEditionCharacterData,
  FifthEditionStats,
  FifthEditionSavingThrows,
  FifthEditionSkills,
  FifthEditionSpellcasting,
  FifthEditionSpellSlots,
  FifthEditionPactSlots,
} from '../../../types/game-systems';
import { apiErrorMessage, errorSummary } from '@/utils/errors';
import { collectSheetFeatures,} from '@/utils/featureEntries';
import { useServerConfigQuery } from '@/hooks/queries';
import { tokenPictureProblem, uploadTokenPicture } from '@/utils/tokenPicture';
import { listChangeAllowed, listFullMessage,} from '../ListLimitNote';
import {
  passiveScore,
  fifthEditionSpellSaveDC,
  fifthEditionSpellAttackBonus,
  fifthEditionBackfilledSpellSaveDCBonus,
  fifthEditionBackfilledSpellAttackBonus,
  spellcastingAbilityModifier,
  exhaustionLevel,
  fifthEditionSkillBreakdown,
  fifthEditionBackfilledSkillOtherBonus,
  fifthEditionBackfilledSaveOtherBonus,
  sheetAsStored,
  proficiencyBonusForLevel,
  FIFTH_EDITION_ABILITY_NAMES,
  MIN_BONUS_OVERRIDE,
  MAX_BONUS_OVERRIDE,
  fifthEditionPreparedMax,
} from '@/utils/rules/fifthEdition';
import {
  fifthEditionInitiativeModifier,
  fifthEditionBackfilledInitiativeBonus,
} from '@/utils/rules/initiative';
import { readProficiencyGroups, flattenProficiencyGroups } from '@/utils/proficiencies';
import { toStoredHexColor, HEX_COLOUR_HINT } from '@/utils/themeColor';
import {
  SHEET_LIST_MAX,
  SPELL_SLOTS_MAX,
} from '@/constants/sheetLimits';
import { COLOR_PRESETS } from './colorPresets';
import Button from '@/components/ui/Button';
import { ScrollBody } from '@/components/ui/Modal';
import { sheetAccentVariables } from './sheetStyle';
import { ItemPicker, pickerSubtitle, RefreshLibraryLists, SpellPicker } from './components/LibraryPicker';
import { WorkedOutAttacks } from './components/AttacksList';
import AttackEditor from './components/AttackEditor';
import { settleDerivedStats, withoutItem } from '@/utils/sheetMechanics';
import { withLibraryItem, withLibrarySpell } from '@/utils/libraryRows';
import { followed, type Followed } from '@/utils/sheetDefaults';
import EditorSections from '@/components/campaign/EditorSections';
import CharacterSection from './editor/CharacterSection';
import StatsSection from './editor/StatsSection';
import SkillsSection from './editor/SkillsSection';
import SpellsSection from './editor/SpellsSection';
import InventorySection from './editor/InventorySection';
import FeaturesSection from './editor/FeaturesSection';
import StorySection from './editor/StorySection';
import KeepCopy from './editor/KeepCopy';
import EditWindow, { AllFieldsLink, type EditHost } from './editor/EditWindow';
import type { EditorForm } from './editor/shared';
import type { ItemSummary } from '@/types/items';
import { SheetCharacterContext } from '@/hooks/useHeldEntries';
import { useSheetLibrary } from '@/hooks/useSheetLibrary';
import { readFeatureEntriesForEditing } from '@/utils/featureEntries';

/**
 * The sheet as this editor holds it.
 *
 * `proficiencies` used to be redeclared here, because the game system's own
 * type did not describe it; it was saved only because the route then stored
 * the body as sent. The route stores the schema's parsed sheet now, and the
 * field is declared on both sides, so this adds nothing but the editor's own
 * chrome.
 */
type FifthEditionFormData = FifthEditionCharacterData;

interface FifthEditionCharacterEditorProps {
  onDirtyChange?: (dirty: boolean) => void;
  /**
   * Called once a save has gone through and nothing was typed while it was in
   * flight, so the editor holds nothing unsaved and its host can close it.
   * With something typed meanwhile, the editor stays open with it instead.
   */
  onDone?: () => void;
  character: Character;
  onSave: (data: CharacterData, showToast?: boolean, tokenImageUrl?: string | null) => Promise<void>;
  onCancel: () => void;
  /** Whether to offer a token picture to upload; see CharacterSheetProps. */
  allowTokenPicture?: boolean;
  /** A template's sheet: its id is no character's. */
  isTemplate?: boolean;
  /** Whether the viewer is the DM of the character's campaign; asked of the campaign page where left out. */
  isDm?: boolean;
  /** The open section, held by the sheet so that it is still open when the editor is opened again. */
  sectionState?: [TabId, (section: TabId) => void];
  /** Shown as the app's own "Edit character" window (EditWindow.tsx), a dialog of its own; else the sections alone, in what holds them. */
  edit?: EditHost;
}

export type TabId = (typeof SECTIONS)[number][0];

/** The section a refused box is drawn in, so Save can open it. */
function tabOfError(key: string): TabId | null {
  if (key.startsWith('stats.') || /^(hp|hitDice)\./.test(key) || key === 'armorClass' || key === 'passivePerceptionBonus') return 'stats';
  if (key.startsWith('attacks.')) return 'attacks';
  if (key.startsWith('spellcasting.')) return 'spells';
  if (key.startsWith('inventory.')) return 'inventory';
  return NOT_IN_SUMMARY.has(key) && key !== 'themeColor' ? null : 'character';
}

/**
 * Errors the list above the sheet leaves out: a failed save and a refused
 * picture are not about a box, and the colour's is shown in the colour picker,
 * which Save opens.
 */
/** What a new armor row starts from, by kind: the SRD's leather, scale mail, chain mail and shield. */

const NOT_IN_SUMMARY = new Set(['submit', 'tokenImage', 'portrait', 'themeColor']);

const SECTIONS = [
  ['character', 'Character'], ['stats', 'Stats'], ['skills', 'Skills'], ['attacks', 'Attacks'],
  ['spells', 'Spells'], ['inventory', 'Inventory'], ['features', 'Features'], ['story', 'Story'],
] as const;

/**
 * Calculate ability modifier from ability score
 */
const calculateModifier = (score: number): number => {
  return Math.floor((score - 10) / 2);
};

/**
 * Settle a sheet's features into one editable list, once, on load.
 *
 * Two fields can hold them: `featuresAndTraits`, which the sheet has always
 * displayed, and `features`, which the built-in templates wrote and nothing
 * read. Both are folded in here and the orphan dropped, so that from this point
 * on the form has exactly one list.
 *
 * Doing it on load rather than on every render matters twice over. The reader
 * discards entries with no name — correct for storage, wrong for an editor,
 * where a row you have just added and not yet typed into is nameless, so a
 * derived list threw away every new row the moment it appeared. And re-reading
 * `features` each render would resurrect a template feature the second after it
 * was deleted.
 */
function withoutOrphanFeatures(sheet: FifthEditionFormData): FifthEditionFormData {
  const settled = { ...sheet, featuresAndTraits: collectSheetFeatures(sheet) };
  delete (settled as Record<string, unknown>).features;
  return settled;
}

/**
 * Skills or saving throws with the other bonus a sheet saved before it existed
 * implies, so their totals do not change when the editor works them out.
 *
 * Run once, on the sheet as it was stored. Doing it in an effect would read a
 * total the editor had just worked out from a changed score as one typed by
 * hand, and record the change as a bonus.
 */
function withRecordedOtherBonuses<T extends object>(entries: T, backfill: (key: string) => number | null): T {
  const next = { ...entries } as Record<string, unknown>;
  for (const key of Object.keys(next)) {
    const entry = next[key];
    const other = backfill(key);
    if (other !== null && entry && typeof entry === 'object') next[key] = { ...entry, otherBonus: other };
  }
  return next as T;
}

/**
 * All nine spell slot levels, from whatever the sheet stored, each within
 * what the server stores: a total of at most SPELL_SLOTS_MAX, and no more used
 * than the total.
 *
 * The schema requires every level once `slots` is present, so a sheet stored
 * with none, or a block the editor makes up for a sheet with no spellcasting,
 * would have its first slot edit, or its first save, refused. A sheet stored
 * before the limits would have every save refused.
 */
function withAllSlotLevels(stored: unknown): FifthEditionSpellSlots {
  const source = typeof stored === 'object' && stored !== null ? (stored as Record<string, unknown>) : {};
  const count = (value: unknown, most: number) =>
    typeof value === 'number' && Number.isFinite(value) ? Math.min(most, Math.max(0, Math.trunc(value))) : 0;
  const levels = ['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((level) => {
    const slot = (typeof source[level] === 'object' && source[level] !== null ? source[level] : {}) as Record<string, unknown>;
    const total = count(slot.total, SPELL_SLOTS_MAX);
    return [level, { total, expended: count(slot.expended, total) }] as const;
  });
  return Object.fromEntries(levels) as unknown as FifthEditionSpellSlots;
}

/** The pact slots as the server stores them: none at a total of 0, no more used than the total, a level of 1 to 5. */
function withPactSlots(stored: unknown): FifthEditionPactSlots | undefined {
  const source = typeof stored === 'object' && stored !== null ? (stored as Record<string, unknown>) : {};
  const count = (value: unknown, most: number) =>
    typeof value === 'number' && Number.isFinite(value) ? Math.min(most, Math.max(0, Math.trunc(value))) : 0;
  const total = count(source.total, SPELL_SLOTS_MAX);
  return total > 0 ? { total, expended: count(source.expended, total), level: Math.max(1, count(source.level, 5)) } : undefined;
}

/**
 * A manual bonus within the range the server stores (initiative, passive
 * Perception, the spellcasting adjustments). An older sheet's stored total is
 * read back into these as a bonus, and could be any number.
 */
function withinBonusRange(value: number): number {
  return Math.min(MAX_BONUS_OVERRIDE, Math.max(MIN_BONUS_OVERRIDE, value));
}

/** The same, for a bonus that may be absent; absent stays absent. */
function bonusWithinRange<T>(value: T): T | number {
  return typeof value === 'number' && Number.isFinite(value) ? withinBonusRange(value) : value;
}

/**
 * The numbers a stored sheet holds outside what a sheet stores, each as
 * "what (stored to shown)": the form brings them within range so the sheet can
 * be saved, and the next save stores them so. Worked out once, from the sheet
 * as it was stored, including a bonus an older sheet's total implies.
 */
function numbersBroughtWithinRange(sheet: FifthEditionFormData): string[] {
  const changes: string[] = [];
  const note = (what: string, stored: unknown, shown: number) => {
    if (typeof stored === 'number' && Number.isFinite(stored) && stored !== shown) {
      changes.push(`${what} (${stored} to ${shown})`);
    }
  };
  const noteBonus = (what: string, stored: number | null | undefined) => {
    if (stored != null) note(what, stored, withinBonusRange(stored));
  };

  const storedSlots = (sheet.spellcasting?.slots ?? {}) as Record<string, { total?: unknown; expended?: unknown } | undefined>;
  const shownSlots = withAllSlotLevels(sheet.spellcasting?.slots) as unknown as Record<string, { total: number; expended: number }>;
  for (const level of ['1', '2', '3', '4', '5', '6', '7', '8', '9']) {
    note(`level ${level} spell slots`, storedSlots[level]?.total, shownSlots[level].total);
    note(`level ${level} spell slots used`, storedSlots[level]?.expended, shownSlots[level].expended);
  }

  noteBonus('initiative other bonus', sheet.initiativeBonus ?? fifthEditionBackfilledInitiativeBonus(sheet));
  noteBonus(
    'passive Perception other bonus',
    sheet.passivePerceptionBonus ??
      (typeof sheet.passivePerception === 'number'
        // Without effects ([]): the stored total never held them, and they are counted on top.
        ? sheet.passivePerception - passiveScore(fifthEditionSkillBreakdown(sheet, 'perception', []).total)
        : null)
  );
  if (sheet.spellcasting) {
    noteBonus('spell save DC other bonus', sheet.spellcasting.spellSaveDCOtherBonus ?? fifthEditionBackfilledSpellSaveDCBonus(sheet));
    noteBonus('spell attack other bonus', sheet.spellcasting.spellAttackOtherBonus ?? fifthEditionBackfilledSpellAttackBonus(sheet));
  }
  return changes;
}

/**
 * Drop the separate `languages` list a sheet written before 1.3.0 carries.
 *
 * The form's proficiency boxes are read from the stored sheet, which puts
 * those languages in the Languages box, so from here on the box is the only
 * copy. Kept, it would put a language back on every save after the player
 * deleted it from the box.
 */
function withoutOrphanLanguages(sheet: FifthEditionFormData): FifthEditionFormData {
  const settled = { ...sheet };
  delete (settled as Record<string, unknown>).languages;
  return settled;
}

/** The ability each of the eighteen skills uses. */
const SKILL_ABILITIES: Record<keyof FifthEditionSkills, keyof FifthEditionStats> = {
  acrobatics: 'dexterity',
  animalHandling: 'wisdom',
  arcana: 'intelligence',
  athletics: 'strength',
  deception: 'charisma',
  history: 'intelligence',
  insight: 'wisdom',
  intimidation: 'charisma',
  investigation: 'intelligence',
  medicine: 'wisdom',
  nature: 'intelligence',
  perception: 'wisdom',
  performance: 'charisma',
  persuasion: 'charisma',
  religion: 'intelligence',
  sleightOfHand: 'dexterity',
  stealth: 'dexterity',
  survival: 'wisdom',
};

/**
 * The proficiency bonus a character of `level` has (SRD 5.1, "Character
 * Advancement"), held to level 20 while a larger level is being typed.
 */
function levelProficiencyBonus(level: number | undefined): number {
  return proficiencyBonusForLevel(Math.min(20, level ?? 1));
}

/**
 * One entry for each of `keys`: what the sheet stored, with a blank entry for
 * any it left out. The server takes the six saving throws and the eighteen
 * skills all together or not at all, so a sheet stored with some or none of
 * them would have its next save refused.
 */
function withEveryEntry<T>(stored: unknown, keys: readonly string[], blank: () => Record<string, unknown>): T {
  const source = typeof stored === 'object' && stored !== null ? (stored as Record<string, unknown>) : {};
  return Object.fromEntries(
    keys.map((key) => {
      const entry = source[key];
      return [key, { ...blank(), ...(typeof entry === 'object' && entry !== null ? entry : {}) }];
    })
  ) as T;
}

/**
 * FifthEditionCharacterEditor - Editable 5E character sheet
 */
export const FifthEditionCharacterEditor: React.FC<FifthEditionCharacterEditorProps> = (props) => (
  <SheetCharacterContext.Provider value={props.isTemplate ? null : props.character.id}><Editor {...props} /></SheetCharacterContext.Provider>
);

const Editor: React.FC<FifthEditionCharacterEditorProps> = ({
  character,
  onSave,
  onCancel,
  onDirtyChange,
  onDone,
  allowTokenPicture = true,
  isDm,
  sectionState,
  edit,
}) => {
  const standsIn = useStandsIn(character.id);
  const atTable = useOptionalCampaign()?.userRole === 'GM';
  const viewerIsDm = isDm ?? atTable;
  const ownSection = useState<TabId>('character');
  const [activeTab, setActiveTab] = sectionState ?? ownSection;
  const [step, setStep] = useState(edit?.step ?? 'details');
  const portraitInputId = useId();
  const [isSaving, setIsSaving] = useState(false);
  const [showColorPicker, setShowColorPicker] = useState(false);
  // Set when the last change to the cantrips box was turned away for adding one entry too many.
  const [cantripsTurnedAway, setCantripsTurnedAway] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  // The library picker open over the editor; the lists are the campaign's, so none without one.
  // `before`: the form as the picker opened over it, for its Cancel to give the list back.
  // `items`: what was picked since, for a second press to take it back.
  const [picker, setPicker] = useState<{ what: 'items' | 'spells'; before: typeof formData; items?: ItemSummary[] } | null>(null);
  const campaignId = character.campaignId ?? null;
  // Rows made by an add button and not edited since. Any edit replaces a row
  // with a copy, so a row still here has not been typed in, and one with no
  // name is left out of the save: the server refuses an attack, item or spell
  // with none, and pressing an add button by mistake made a sheet that could
  // not be saved.
  const untouchedRows = useRef(new WeakSet<object>());
  // A sheet stored without hit points gets a blank block in the form. Left at
  // nothing, it stays out of the save: its maximum of 0 is one the server
  // refuses, and the sheet was saveable without it.
  const storedWithoutHitPoints = character.data == null || (character.data as FifthEditionFormData).hp == null;
  const hitPointsLeftOut = (hp: FifthEditionFormData['hp']) =>
    storedWithoutHitPoints && !!hp && hp.maximum === 0 && hp.current === 0 && hp.temporary === 0;
  const newRow = <T extends object>(row: T): T => {
    untouchedRows.current.add(row);
    return row;
  };
  const { data: serverConfig } = useServerConfigQuery();

  // Type assertion for 5E character data
  const data = character.data as FifthEditionFormData;
  // Said once, above the sheet, for as long as it is open.
  const [broughtWithinRange] = useState(() => numbersBroughtWithinRange(data ?? ({} as FifthEditionFormData)));


  // Form state, initialised from the editor's own copy of the sheet. The
  // effects below write derived numbers into the form, and with the stored
  // sheet's inner objects shared they wrote them into the character the host,
  // the sheet behind and the Characters page's list are holding, before
  // anything was saved.
  const [formData, setFormData] = useState<FifthEditionFormData>(() => {
    const own = JSON.parse(JSON.stringify(data ?? {})) as FifthEditionFormData;
    return {
      ...withoutOrphanLanguages(withoutOrphanFeatures(own)),
      // Held to the range the server stores, so a sheet stored with more can
      // still be saved. Left out when absent, which is what makes the effects
      // below read an older sheet's totals back into them.
      ...(own.initiativeBonus != null ? { initiativeBonus: bonusWithinRange(own.initiativeBonus) } : {}),
      ...(own.passivePerceptionBonus != null
        ? { passivePerceptionBonus: bonusWithinRange(own.passivePerceptionBonus) }
        : {}),
      // Ensure nested objects exist.
      stats: own.stats || {},
      // Every saving throw and skill, so the effects below and the next save
      // have all of them. A stored total that differs from what the scores
      // give keeps the difference as its other bonus, so the total survives
      // the effects below.
      savingThrows: withRecordedOtherBonuses(
        withEveryEntry<FifthEditionSavingThrows>(own.savingThrows, FIFTH_EDITION_ABILITY_NAMES, () => ({ proficient: false, bonus: 0 })),
        (ability) => fifthEditionBackfilledSaveOtherBonus(own, ability)
      ),
      skills: withRecordedOtherBonuses(
        withEveryEntry<FifthEditionSkills>(own.skills, Object.keys(SKILL_ABILITIES), () => ({
          proficient: false,
          expertise: false,
          bonus: 0,
        })),
        (skill) => fifthEditionBackfilledSkillOtherBonus(own, skill)
      ),
      hp: own.hp || { maximum: 0, current: 0, temporary: 0 },
      deathSaves: own.deathSaves || { successes: 0, failures: 0 },
      // The spell save DC and attack bonus are worked out from here on, each
      // with an other bonus. A sheet saved before that existed has its typed
      // totals read into one (see the effect below), here, once: read later, a
      // total this editor had worked out was taken as typed.
      spellcasting: own.spellcasting
        ? {
            ...own.spellcasting,
            slots: withAllSlotLevels(own.spellcasting.slots),
            spellSaveDCOtherBonus:
              own.spellcasting.spellSaveDCOtherBonus != null
                ? withinBonusRange(own.spellcasting.spellSaveDCOtherBonus)
                : withinBonusRange(fifthEditionBackfilledSpellSaveDCBonus(own) ?? 0),
            spellAttackOtherBonus:
              own.spellcasting.spellAttackOtherBonus != null
                ? withinBonusRange(own.spellcasting.spellAttackOtherBonus)
                : withinBonusRange(fifthEditionBackfilledSpellAttackBonus(own) ?? 0),
          }
        : {
            ability: '',
            spellSaveDC: 0,
            spellAttackBonus: 0,
            spellSaveDCOtherBonus: 0,
            spellAttackOtherBonus: 0,
            cantrips: [],
            slots: withAllSlotLevels(undefined),
            spells: [],
          },
      currency: own.currency || { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 },
      inventory: own.inventory || [],
      attacks: own.attacks || [],
      hitDice: own.hitDice || [],
      conditions: own.conditions || [],
      proficienciesAndLanguages: own.proficienciesAndLanguages || [],
      // Always four strings, so the textareas are controlled from the first
      // render. The shared reader settles where they come from: the stored boxes
      // when the sheet has them, otherwise a one-time guess from the flat list a
      // sheet written before the boxes existed carries.
      proficiencies: readProficiencyGroups(own),
      // featuresAndTraits is not defaulted here: the spread above has already
      // settled it, folding in the template-era `features` field. Re-reading
      // `data` would throw that away.
      appearance: own.appearance || {},
      personality: own.personality || {},
      alliesAndOrganizations: own.alliesAndOrganizations || { name: '', description: '' },
    };
  });

  const library = useSheetLibrary(campaignId);
  const [opened, setOpened] = useState(formData);
  // The form as the save in flight holds it: once stored, it is what the values go back to.
  const savingForm = useRef<FifthEditionFormData | null>(null);
  const withoutRow = (was: FifthEditionFormData, list: Parameters<EditorForm['forgetRow']>[0], index: number): FifthEditionFormData => {
    const without = <T,>(rows: readonly T[] | undefined) => (rows ?? []).filter((_, i) => i !== index);
    if (list === 'spells') return { ...was, spellcasting: { ...was.spellcasting, spells: without(was.spellcasting?.spells) } as FifthEditionSpellcasting };
    if (list === 'featuresAndTraits') return { ...was, featuresAndTraits: without(readFeatureEntriesForEditing(was.featuresAndTraits)) };
    return { ...was, inventory: without(was.inventory) };
  };
  const forgetRow: EditorForm['forgetRow'] = (list, index) => {
    setOpened((was) => withoutRow(was, list, index));
    if (savingForm.current) savingForm.current = withoutRow(savingForm.current, list, index);
  };

  // Report unsaved work up to whoever is hosting this sheet, so leaving with
  // pending edits can be caught. One effect over the whole form rather than a
  // call in each of the ~40 field handlers: it cannot be forgotten when a field
  // is added, and it catches changes made any way at all.
  //
  // Two conditions, both required, because either alone gets it wrong.
  //
  // These editors recompute derived values from effects that run as the sheet
  // mounts, so `formData` changes identity — and often value — before anyone
  // has touched anything. Reporting on identity alone marked every sheet dirty
  // on open, and comparing values alone still did, because those effects
  // genuinely write different numbers to a sheet whose stored values had
  // drifted.
  //
  // So: until the first real interaction the baseline simply follows the form,
  // absorbing that settling. From the first interaction onwards the baseline is
  // frozen and edits are measured against it — which also means typing a value
  // and putting it back reads as clean, as it should.
  const dirtyRef = useRef(false);
  const hasInteractedRef = useRef(false);
  const cleanSnapshotRef = useRef<string | null>(null);

  // Capture-phase, so it runs before the field's own handler updates state.
  // Pointer events are included because plenty of edits here are button
  // presses (add an item, adjust a track) rather than typing.
  const noteInteraction = () => { hasInteractedRef.current = true; };

  // Token image state (file will be uploaded on save)
  const [tokenImageFile, setTokenImageFile] = useState<File | null>(null);
  const [tokenImagePreview, setTokenImagePreview] = useState<string | null>(
    character.tokenImageUrl
  );

  // The stored token picture is taken off with the next save.
  const [tokenPictureGone, setTokenPictureGone] = useState(false);

  // A newly chosen portrait, uploaded on save as the token picture is. The
  // stored one is the form's `portraitUrl`.
  const [portraitFile, setPortraitFile] = useState<File | null>(null);
  const [portraitPreview, setPortraitPreview] = useState<string | null>(null);

  // Color customization state
  const [selectedColor, setSelectedColor] = useState(COLOR_PRESETS[0]); // Default to Classic Red
  const [customColorHex, setCustomColorHex] = useState('');
  const [isCustomColor, setIsCustomColor] = useState(false);
  // A sheet without a colour keeps none until one is picked, and takes the
  // theme's accent; saving it used to write the first preset's name.
  const [hasColour, setHasColour] = useState(!!data.themeColor);

  // The header colour and a newly chosen token picture are kept outside the
  // form, and are unsaved changes too.
  const fileKey = (file: File | null) => (file ? `${file.name}:${file.size}:${file.lastModified}` : null);
  const snapshotOf = (form: typeof formData, theme: string, picture: File | null, portrait: File | null = null, gone = false) => JSON.stringify({
    formData: form,
    themeColor: theme,
    tokenImage: gone ? 'none' : fileKey(picture),
    portrait: fileKey(portrait),
  });
  const themeChoice = !hasColour ? '' : isCustomColor ? customColorHex : selectedColor.name;
  const sheetSnapshot = snapshotOf(formData, themeChoice, tokenImageFile, portraitFile, tokenPictureGone && !!character.tokenImageUrl);
  if (cleanSnapshotRef.current === null) {
    cleanSnapshotRef.current = sheetSnapshot;
  }
  // Always the current state, for reading inside async callbacks.
  const latestSnapshotRef = useRef(sheetSnapshot);
  latestSnapshotRef.current = sheetSnapshot;

  useEffect(() => {
    if (!hasInteractedRef.current) {
      cleanSnapshotRef.current = sheetSnapshot;
      return;
    }
    const dirty = sheetSnapshot !== cleanSnapshotRef.current;
    if (dirty !== dirtyRef.current) {
      dirtyRef.current = dirty;
      onDirtyChange?.(dirty);
    }
  }, [sheetSnapshot, onDirtyChange]);

  // The sheet's saved colour, read once as the editor opens. The character
  // handed in is refreshed while the editor is open, and following it put a
  // colour saved elsewhere over the one the user had picked.
  useEffect(() => {
    if (data.themeColor) {
      const savedColor = COLOR_PRESETS.find(c => c.name === data.themeColor);
      if (savedColor) {
        setSelectedColor(savedColor);
        setIsCustomColor(false);
      } else {
        // Custom hex colour, a three-digit one expanded, so it opens as itself
        // rather than as the default preset.
        const hex = toStoredHexColor(data.themeColor);
        if (hex) {
          setCustomColorHex(hex);
          setIsCustomColor(true);
        }
      }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- reads the saved colour once, as the editor opens
  }, []);

  // Handle custom color change
  const handleCustomColorChange = (hex: string) => {
    setCustomColorHex(hex);
    setIsCustomColor(true);
    setHasColour(true);
    setErrors((prev) => ({ ...prev, themeColor: '' }));
  };

  // Handle preset color selection
  const handlePresetColorSelect = (color: typeof COLOR_PRESETS[0]) => {
    setSelectedColor(color);
    setIsCustomColor(false);
    setHasColour(true);
    setShowColorPicker(false);
  };

  /** No colour of its own again: the theme's. */
  const clearColour = () => {
    setHasColour(false);
    setIsCustomColor(false);
    setCustomColorHex('');
    setErrors((prev) => ({ ...prev, themeColor: '' }));
  };

  // The derived-number effects below each build their update from `prev`,
  // replacing every entry they change rather than writing into it. Running in
  // order within one commit, each sees what the one before it settled: the
  // saving throws are worked out from the modifiers just corrected.

  // Auto-calculate modifiers when ability scores change
  useEffect(() => {
    setFormData((prev) => {
      if (!prev.stats) return prev;
      const updatedStats = { ...prev.stats };
      let hasChanges = false;

      (Object.keys(updatedStats) as (keyof FifthEditionStats)[]).forEach(ability => {
        const newModifier = calculateModifier(updatedStats[ability].score);
        if (updatedStats[ability].modifier !== newModifier) {
          updatedStats[ability] = { ...updatedStats[ability], modifier: newModifier };
          hasChanges = true;
        }
      });

      return hasChanges ? { ...prev, stats: updatedStats } : prev;
    });
  }, [
    formData.stats?.strength?.score,
    formData.stats?.dexterity?.score,
    formData.stats?.constitution?.score,
    formData.stats?.intelligence?.score,
    formData.stats?.wisdom?.score,
    formData.stats?.charisma?.score,
  ]);

  // Hit points and Hit Dice go along with a typed class, level or Constitution, while nobody typed them (sheetDefaults.ts followed).
  const stood = useRef<Followed | null>(null);
  useEffect(() => {
    const { sheet, seen } = followed(formData as FifthEditionCharacterData, stood.current, library);
    stood.current = seen;
    if (sheet !== formData) setFormData((prev) => ({ ...prev, hp: sheet.hp, hitDice: sheet.hitDice }));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- as one of these is typed: not as the numbers it writes change, nor as the library comes, which would change a sheet that was only opened
  }, [formData.level, formData.class, formData.stats?.constitution?.score]);

  // Auto-calculate saving throws when proficiency or stats change
  useEffect(() => {
    setFormData((prev) => {
      if (!prev.stats || !prev.savingThrows || prev.proficiencyBonus === undefined) return prev;
      const updatedSavingThrows = { ...prev.savingThrows };
      let hasChanges = false;

      (Object.keys(updatedSavingThrows) as (keyof FifthEditionSavingThrows)[]).forEach(ability => {
        const abilityMod = prev.stats[ability]?.modifier || 0;
        const proficient = updatedSavingThrows[ability].proficient;
        const other = updatedSavingThrows[ability].otherBonus ?? 0;
        const newBonus = abilityMod + (proficient ? prev.proficiencyBonus : 0) + other;

        if (updatedSavingThrows[ability].bonus !== newBonus) {
          updatedSavingThrows[ability] = { ...updatedSavingThrows[ability], bonus: newBonus };
          hasChanges = true;
        }
      });

      return hasChanges ? { ...prev, savingThrows: updatedSavingThrows } : prev;
    });
  }, [
    formData.proficiencyBonus,
    formData.stats?.strength?.modifier,
    formData.stats?.dexterity?.modifier,
    formData.stats?.constitution?.modifier,
    formData.stats?.intelligence?.modifier,
    formData.stats?.wisdom?.modifier,
    formData.stats?.charisma?.modifier,
    formData.savingThrows?.strength?.proficient,
    formData.savingThrows?.dexterity?.proficient,
    formData.savingThrows?.constitution?.proficient,
    formData.savingThrows?.intelligence?.proficient,
    formData.savingThrows?.wisdom?.proficient,
    formData.savingThrows?.charisma?.proficient,
    formData.savingThrows?.strength?.otherBonus,
    formData.savingThrows?.dexterity?.otherBonus,
    formData.savingThrows?.constitution?.otherBonus,
    formData.savingThrows?.intelligence?.otherBonus,
    formData.savingThrows?.wisdom?.otherBonus,
    formData.savingThrows?.charisma?.otherBonus,
  ]);

  // Each skill's proficient and expertise flags and its other bonus, as one
  // value the effect below can depend on.
  const skillInputs = (Object.keys(SKILL_ABILITIES) as (keyof FifthEditionSkills)[])
    .map((skill) => {
      const entry = formData.skills?.[skill];
      return `${entry?.proficient}|${entry?.expertise}|${entry?.otherBonus}`;
    })
    .join(',');

  // Auto-calculate skill bonuses when ability scores, proficiency, or expertise change
  useEffect(() => {
    setFormData((prev) => {
      if (!prev.stats || !prev.skills || prev.proficiencyBonus === undefined) return prev;
      const updatedSkills = { ...prev.skills };
      let hasChanges = false;

      (Object.keys(updatedSkills) as (keyof FifthEditionSkills)[]).forEach(skill => {
        const ability = SKILL_ABILITIES[skill];
        const abilityMod = prev.stats[ability]?.modifier || 0;
        const proficient = updatedSkills[skill].proficient;
        const expertise = updatedSkills[skill].expertise;

        let newBonus = abilityMod + (updatedSkills[skill].otherBonus ?? 0);
        if (expertise) {
          newBonus += prev.proficiencyBonus * 2; // Expertise = double proficiency
        } else if (proficient) {
          newBonus += prev.proficiencyBonus;
        }

        if (updatedSkills[skill].bonus !== newBonus) {
          updatedSkills[skill] = { ...updatedSkills[skill], bonus: newBonus };
          hasChanges = true;
        }
      });

      // Keep the stored passive Perception in step with the Perception bonus.
      // Both sheets now *display* a derived value, so this is not what makes
      // them agree — but the field is part of the saved character and is read
      // by exports and by anything else consuming the blob, so leaving it at a
      // stale number would just move the same lie somewhere less visible.
      //
      // A sheet that carries a total but no `passivePerceptionBonus` predates
      // that field, so the difference is read back as the bonus. Without this a
      // character imported with a feat's +5 to passive Perception would lose it
      // the first time the sheet was saved.
      const perceptionBonus = updatedSkills.perception?.bonus ?? 0;
      const storedTotal = prev.passivePerception;
      const backfilledPassiveBonus =
        prev.passivePerceptionBonus === undefined || prev.passivePerceptionBonus === null
          ? (typeof storedTotal === 'number' && Number.isFinite(storedTotal)
              ? withinBonusRange(storedTotal - passiveScore(perceptionBonus))
              : 0)
          : null;
      const passiveBonus = backfilledPassiveBonus ?? prev.passivePerceptionBonus ?? 0;
      const newPassivePerception = passiveScore(perceptionBonus + passiveBonus);

      const passiveChanged =
        prev.passivePerception !== newPassivePerception || backfilledPassiveBonus !== null;

      if (!hasChanges && !passiveChanged) return prev;
      return {
        ...prev,
        skills: updatedSkills,
        passivePerceptionBonus: passiveBonus,
        passivePerception: newPassivePerception,
      };
    });
  }, [
    formData.proficiencyBonus,
    formData.stats?.strength?.modifier,
    formData.stats?.dexterity?.modifier,
    formData.stats?.constitution?.modifier,
    formData.stats?.intelligence?.modifier,
    formData.stats?.wisdom?.modifier,
    formData.stats?.charisma?.modifier,
    skillInputs,
  ]);

  /**
   * The initiative modifier shown on the sheet: Dexterity plus the manual bonus.
   * Derived on every render rather than read from storage, so what is displayed
   * is always what will be rolled.
   */
  const initiativeModifier = fifthEditionInitiativeModifier(formData);

  /** What the character's level gives, offered beside a bonus set otherwise. */
  const levelBonus = levelProficiencyBonus(formData.level);

  // Spell save DC and attack bonus, derived the way the rules define them.
  // Both were hand-typed boxes, which is why the templates could ship DC 8 —
  // a number no character can legitimately have, since the lowest at level 1
  // is 10.
  const exhaustion = exhaustionLevel(formData.exhaustionLevel);
  const spellAbilityModifier = spellcastingAbilityModifier(formData);
  const spellSaveDC = fifthEditionSpellSaveDC(formData);
  const preparedLimit = fifthEditionPreparedMax(formData);
  // The server stores a DC, and a passive Perception, of at least 1, so each
  // other bonus stops where the rest would leave it at 1.
  const passiveOtherBonusMin = Math.max(MIN_BONUS_OVERRIDE, 1 - passiveScore(formData.skills?.perception?.bonus ?? 0));
  const dcOtherBonusMin = Math.max(
    MIN_BONUS_OVERRIDE,
    1 - (spellSaveDC - (formData.spellcasting?.spellSaveDCOtherBonus ?? 0))
  );
  const spellAttackBonus = fifthEditionSpellAttackBonus(formData);

  /**
   * Convert a character saved before `initiativeBonus` existed, and keep the
   * stored total in step afterwards.
   *
   * Initiative used to be one hand-typed number. Someone with a feat worth +5 and
   * Dexterity 14 typed `7`; now that the total is derived, that has to be read
   * back as "Dexterity +2, other +5" or their character would quietly lose five
   * points. The conversion runs once, only where the new field is absent.
   *
   * The stored `initiative` is then maintained as the derived total. Nothing
   * displays it any more, but it is part of the saved character and is read by
   * exports, so leaving it stale would just hide the same inconsistency
   * somewhere less visible.
   */
  useEffect(() => {
    const read = fifthEditionBackfilledInitiativeBonus(formData);
    const backfilled = read === null ? null : withinBonusRange(read);
    const bonus = backfilled ?? formData.initiativeBonus ?? 0;
    // Stored without effects or what an item makes of Dexterity, which are worked out live: a stored total that held them would be read back as other bonus.
    const total = fifthEditionInitiativeModifier({ ...sheetAsStored(formData), initiativeBonus: bonus }, []);

    const needsBonus = backfilled !== null;
    const needsTotal = formData.initiative !== total;
    if (!needsBonus && !needsTotal) return;

    setFormData((prev) => ({
      ...prev,
      ...(needsBonus ? { initiativeBonus: bonus } : {}),
      initiative: total,
    }));
  // eslint-disable-next-line react-hooks/exhaustive-deps -- recomputes when Dexterity or a bonus listed here changes, not on every edit to the form
  }, [
    formData.stats?.dexterity?.score,
    formData.stats?.dexterity?.modifier,
    formData.initiativeBonus,
    formData.initiative,
  ]);

  /**
   * Keep the stored spell save DC and attack bonus in step with the formulas.
   *
   * Both used to be typed by hand, so a caster with a Robe of the Archmagi
   * had a DC two higher than the formula gives. The form's initial state read
   * that point into the other bonus, so deriving does not take it away.
   */
  useEffect(() => {
    if (!formData.spellcasting) return;

    const dcTotal = fifthEditionSpellSaveDC(formData);
    const attackTotal = fifthEditionSpellAttackBonus(formData);
    if (formData.spellcasting.spellSaveDC === dcTotal && formData.spellcasting.spellAttackBonus === attackTotal) return;

    setFormData((prev) => ({
      ...prev,
      spellcasting: {
        ...prev.spellcasting,
        spellSaveDC: dcTotal,
        spellAttackBonus: attackTotal,
      } as FifthEditionSpellcasting,
    }));
  // eslint-disable-next-line react-hooks/exhaustive-deps -- recomputes when a value listed here changes, not on every edit to the form
  }, [
    formData.proficiencyBonus,
    formData.level,
    formData.stats,
    formData.spellcasting?.ability,
    formData.spellcasting?.spellSaveDCOtherBonus,
    formData.spellcasting?.spellAttackOtherBonus,
    formData.spellcasting?.spellSaveDC,
    formData.spellcasting?.spellAttackBonus,
  ]);

  // The spell save DC and passive Perception are worked out from boxes all
  // over the sheet, so what Save said about either goes once the total is at
  // least 1, whichever box fixed it.
  const passivePerception = passiveScore((formData.skills?.perception?.bonus ?? 0) + (formData.passivePerceptionBonus ?? 0));
  useEffect(() => {
    setErrors((prev) => {
      const fixed = [
        ...(prev['spellcasting.spellSaveDCOtherBonus'] && spellSaveDC >= 1 ? ['spellcasting.spellSaveDCOtherBonus'] : []),
        ...(prev.passivePerceptionBonus && passivePerception >= 1 ? ['passivePerceptionBonus'] : []),
      ];
      if (fixed.length === 0) return prev;
      const next = { ...prev };
      for (const key of fixed) delete next[key];
      return next;
    });
  }, [spellSaveDC, passivePerception]);

  // Handle token image upload
  const handleTokenImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const problem = tokenPictureProblem(file, serverConfig);
      if (problem) {
        setErrors((prev) => ({ ...prev, tokenImage: problem }));
        return;
      }
      setTokenImageFile(file);
      setTokenPictureGone(false);
      setErrors((prev) => ({ ...prev, tokenImage: '' }));
      // Create preview
      const reader = new FileReader();
      reader.onloadend = () => {
        setTokenImagePreview(reader.result as string);
      };
      reader.readAsDataURL(file);
    }
  };

  // The portrait, checked as the token picture is.
  const handlePortraitChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const problem = tokenPictureProblem(file, serverConfig);
    if (problem) {
      setErrors((prev) => ({ ...prev, portrait: problem }));
      return;
    }
    setPortraitFile(file);
    setErrors((prev) => ({ ...prev, portrait: '' }));
    const reader = new FileReader();
    reader.onloadend = () => setPortraitPreview(reader.result as string);
    reader.readAsDataURL(file);
  };

  const removePortrait = () => {
    setPortraitFile(null);
    setPortraitPreview(null);
    updateField('portraitUrl', undefined);
  };

  const removeTokenPicture = () => {
    setTokenImageFile(null);
    setTokenImagePreview(null);
    setTokenPictureGone(true);
  };

  // Validate form data: what the server would refuse and typing cannot
  // prevent, keyed by the box it is about.
  const validateForm = (): Record<string, string> => {
    const newErrors: Record<string, string> = {};
    const blank = (value: string | undefined) => (value ?? '').trim() === '';

    // Validate level (1-20)
    if (!formData.level || formData.level < 1 || formData.level > 20) {
      newErrors.level = 'Level must be between 1 and 20.';
    }

    // Validate ability scores (1-30)
    if (formData.stats) {
      Object.entries(formData.stats).forEach(([ability, data]) => {
        if (!data.score || data.score < 1 || data.score > 30) {
          newErrors[`stats.${ability}`] = 'Ability score must be between 1 and 30.';
        }
      });
    }

    // Validate character name
    if (!formData.characterName || formData.characterName.trim() === '') {
      newErrors.characterName = 'Character name is required.';
    }
    if (blank(formData.race)) newErrors.race = `${originWords(library.edition).One} is required.`;
    if (blank(formData.class)) newErrors.class = 'Class is required.';

    if (!hitPointsLeftOut(formData.hp) && (formData.hp?.maximum ?? 0) < 1) {
      newErrors['hp.maximum'] = 'Maximum hit points must be at least 1.';
    }
    if (formData.armorClass != null && formData.armorClass < 1) {
      newErrors.armorClass = 'Armor Class must be at least 1.';
    }

    // A row added and never typed in is left out of the save; one that was
    // typed in and has no name is the player's to finish or remove.
    const kept = (row: object) => !untouchedRows.current.has(row);
    (formData.attacks ?? []).forEach((row, i) => {
      if (kept(row) && blank(row.name)) newErrors[`attacks.${i}.name`] = 'Name this attack, or remove it.';
    });
    (formData.hitDice ?? []).forEach((row, i) => {
      if (kept(row) && blank(row.class)) newErrors[`hitDice.${i}.class`] = 'Give this hit die a class, or remove it.';
    });
    (formData.inventory ?? []).forEach((row, i) => {
      if (kept(row) && blank(row.name)) newErrors[`inventory.${i}.name`] = 'Name this item, or remove it.';
    });
    (formData.spellcasting?.spells ?? []).forEach((row, i) => {
      if (kept(row) && blank(row.name)) newErrors[`spellcasting.spells.${i}.name`] = 'Name this spell, or remove it.';
    });
    if (passivePerception < 1) {
      newErrors.passivePerceptionBonus = 'Passive Perception must be at least 1. Raise its Other bonus.';
    }
    if (formData.spellcasting && spellSaveDC < 1) {
      newErrors['spellcasting.spellSaveDCOtherBonus'] = 'The spell save DC must be at least 1. Raise its Other bonus.';
    }

    // The server refuses a colour it cannot read, and the whole save with it.
    if (isCustomColor && customColorHex !== '' && !toStoredHexColor(customColorHex)) {
      newErrors.themeColor = HEX_COLOUR_HINT;
      setShowColorPicker(true);
    }

    setErrors(newErrors);
    return newErrors;
  };

  // Parse comma-separated string into array
  const parseCommaSeparated = (value: string | string[] | undefined): string[] => {
    if (Array.isArray(value)) return value;
    if (!value || typeof value !== 'string') return [];
    return value.split(',').map(i => i.trim()).filter(i => i);
  };

  // Handle form submission; `then` runs once it is saved and the editor holds nothing unsaved.
  const handleSubmit = async (then?: () => void) => {
    // A completed save means nothing is pending any more — unless the sheet was
    // edited again while the save was in flight, which the recheck preserves.
    const savedSnapshot = sheetSnapshot;
    const savedForm = formData;
    const savedTheme = themeChoice;
    const uploadedPicture = tokenImageFile;
    const pictureTakenOff = tokenPictureGone && !!character.tokenImageUrl;
    const uploadedPortrait = portraitFile;
    let uploadedPortraitUrl: string | undefined;
    const markClean = () => {
      if (savingForm.current) setOpened(savingForm.current);
      const stillDirty = latestSnapshotRef.current !== savedSnapshot;
      // A picture that went up with this save is on the character now, so the
      // next save must not upload it again. One chosen while saving stays.
      if (uploadedPicture) {
        setTokenImageFile((current) => (current === uploadedPicture ? null : current));
      }
      if (pictureTakenOff) setTokenPictureGone(false);
      // The portrait went up into the sheet, so the form holds its address
      // from here on, and a later save keeps it.
      if (uploadedPortraitUrl) {
        const url = uploadedPortraitUrl;
        setPortraitFile((current) => (current === uploadedPortrait ? null : current));
        setFormData((prev) => ({ ...prev, portraitUrl: url }));
      }
      cleanSnapshotRef.current = snapshotOf(
        uploadedPortraitUrl ? { ...savedForm, portraitUrl: uploadedPortraitUrl } : savedForm,
        savedTheme,
        null,
        null
      );
      dirtyRef.current = stillDirty;
      onDirtyChange?.(stillDirty);
      // Typed while the save was in flight: the editor keeps it, unsaved.
      if (stillDirty) return;
      onDone?.();
      then?.();
    };
    const refused = Object.keys(validateForm());
    if (refused.length > 0) {
      // The first refused box that is on a tab, so the player sees it.
      const onTab = refused.map(tabOfError).find((tab): tab is TabId => tab !== null);
      if (onTab) {
        setActiveTab(onTab);
        // A step with the refused box itself says it under the box.
        const own = { details: 'characterName', species: 'race' }[step];
        if (edit && !refused.every((key) => key === own)) setStep('all');
      }
      return;
    }

    setIsSaving(true);
    savingForm.current = formData;
    try {
      // Include color customization in saved data
      const updatedData = {
        ...formData,
        // TODO(sheets): a stored preset name the list does not have is saved as
        // the first preset's name, so opening and saving the sheet changes it.
        // Save it back as it was until another colour is picked, as the
        // Fantasy d20 editor does.
        themeColor: !hasColour ? undefined : isCustomColor ? (toStoredHexColor(customColorHex) ?? '') : selectedColor.name,
      };

      // Proficiencies.
      //
      // The four boxes are stored as typed, under `proficiencies`, and that is
      // what both this editor and the read-only view display. The flattened
      // array is written alongside purely for older readers — it loses which
      // box an entry came from, which is what used to leave a player's
      // Thieves' Cant filed under Weapons.
      const proficiencyGroups = readProficiencyGroups(updatedData);
      updatedData.proficiencies = proficiencyGroups;
      updatedData.proficienciesAndLanguages = flattenProficiencyGroups(proficiencyGroups);

      // Features & Traits.
      //
      // Normalised through the shared reader rather than split on commas, so a
      // sheet that arrives holding strings, or holding the separate field the
      // built-in templates used to write, is saved back as one list of named
      // entries. Rows left completely blank are dropped rather than saved as
      // nameless features.
      //
      // `features` goes with it: the templates' copy has been folded into the
      // list above, and leaving it behind would mean the same features were
      // recorded twice, in two shapes, drifting apart from here on.
      updatedData.featuresAndTraits = collectSheetFeatures(updatedData);
      delete (updatedData as Record<string, unknown>).features;

      if (hitPointsLeftOut(updatedData.hp)) delete updatedData.hp;

      // Rows added and never typed in, which the server would refuse.
      const filledIn = <T extends object>(rows: T[] | undefined, named: (row: T) => string | undefined) =>
        rows?.filter((row) => !untouchedRows.current.has(row) || (named(row) ?? '').trim() !== '');
      updatedData.attacks = filledIn(updatedData.attacks, (row) => row.name);
      updatedData.inventory = filledIn(updatedData.inventory, (row) => row.name);
      updatedData.hitDice = filledIn(updatedData.hitDice, (row) => row.class)?.map((row) =>
        typeof row.maximum === 'number' && row.remaining > row.maximum ? { ...row, remaining: row.maximum } : row
      );

      // Cantrips, parsed into a new spellcasting block. Written into the one
      // the form holds, the array showed up in the form while the save was in
      // flight, so the sheet still counted as changed once it had gone through.
      // Slots too: a total lowered below the slots used leaves the used count
      // as it was while the player types, and it is brought down here.
      if (updatedData.spellcasting) {
        const { pactSlots, ...spellcasting } = updatedData.spellcasting;
        const pact = withPactSlots(pactSlots);
        updatedData.spellcasting = {
          ...spellcasting,
          spells: filledIn(updatedData.spellcasting.spells, (row) => row.name),
          cantrips: parseCommaSeparated(updatedData.spellcasting.cantrips),
          slots: withAllSlotLevels(updatedData.spellcasting.slots),
          ...(pact ? { pactSlots: pact } : {}),
        };
      }

      // Upload token image if a new one was selected
      let newTokenImageUrl: string | null | undefined = pictureTakenOff ? null : undefined;
      if (tokenImageFile) {
        try {
          newTokenImageUrl = await uploadTokenPicture(tokenImageFile, formData.characterName || 'Character', character.campaignId);
        } catch (uploadError: unknown) {
          console.error('Error uploading token image:', errorSummary(uploadError));
          setErrors((prev) => ({ ...prev, tokenImage: apiErrorMessage(uploadError) || 'Failed to upload token image.' }));
          setIsSaving(false);
          return;
        }
      }

      if (portraitFile) {
        try {
          uploadedPortraitUrl = await uploadTokenPicture(portraitFile, formData.characterName || 'Character', character.campaignId);
          updatedData.portraitUrl = uploadedPortraitUrl;
        } catch (uploadError: unknown) {
          console.error('Error uploading portrait:', errorSummary(uploadError));
          setErrors((prev) => ({ ...prev, portrait: apiErrorMessage(uploadError) || 'Failed to upload portrait.' }));
          setIsSaving(false);
          return;
        }
      }

      // Pass the tokenImageUrl as a separate parameter if it was uploaded
      await onSave(settleDerivedStats(updatedData as FifthEditionCharacterData), true, newTokenImageUrl);
      markClean();
    } catch (error) {
      console.error('Error saving character:', errorSummary(error));
      setErrors((prev) => ({ ...prev, submit: 'Failed to save character. Please try again.' }));
    } finally {
      savingForm.current = null;
      setIsSaving(false);
    }
  };

  /**
   * Set a value at a dotted path, cloning each level on the way down.
   *
   * The walk is untyped on purpose: the path is a runtime string, so no type
   * can describe what it lands on. The `Record<string, unknown>` view says
   * exactly that — this is indexing an object by a name only known at runtime —
   * rather than `any`, which would also have silenced the *call sites*.
   */
  /**
   * Whether the bonus follows Level, settled as the Level box is entered. The
   * box reports each keystroke, so a level of 10 or more passes through level
   * 1, whose +2 a bonus set by hand may equal.
   */
  const levelBonusFollows = useRef<boolean | null>(null);

  /**
   * Set the level, moving the proficiency bonus with it when the bonus was the
   * old level's. A bonus set by hand to something else is the player's, and
   * the box offers the level's beside it.
   */
  const changeLevel = (level: number) => {
    clearErrorsAt('level');
    const follows = levelBonusFollows.current;
    setFormData((prev) => ({
      ...prev,
      level,
      ...((follows ?? prev.proficiencyBonus === levelProficiencyBonus(prev.level))
        ? { proficiencyBonus: levelProficiencyBonus(level) }
        : {}),
    }));
  };

  /** Drop what Save said about a box, and any box inside it, once it changes. */
  const clearErrorsAt = (path: string) => {
    setErrors((prev) => {
      const stale = Object.keys(prev).filter((key) => prev[key] && (path === key || path.startsWith(`${key}.`) || key.startsWith(`${path}.`)));
      if (stale.length === 0) return prev;
      const next = { ...prev };
      for (const key of stale) delete next[key];
      return next;
    });
  };

  /** What Save said about a box, under it. */
  const fieldError = (key: string) =>
    errors[key] ? <p className="mt-1 text-xs text-danger-ink">{errors[key]}</p> : null;

  const updateField = (path: string, value: unknown) => {
    clearErrorsAt(path);
    setFormData((prev) => {
      const newData = { ...prev } as unknown as Record<string, unknown>;
      const keys = path.split('.');
      let current = newData;
      for (let i = 0; i < keys.length - 1; i++) {
        // CRITICAL: Preserve array types when cloning nested structures
        const branch = current[keys[i]];
        if (Array.isArray(branch)) {
          current[keys[i]] = [...branch];
        } else if (typeof branch === 'object' && branch !== null) {
          current[keys[i]] = { ...(branch as Record<string, unknown>) };
        } else {
          current[keys[i]] = {};
        }
        current = current[keys[i]] as Record<string, unknown>;
      }
      current[keys[keys.length - 1]] = value;
      return newData as unknown as FifthEditionFormData;
    });
  };

  const form: EditorForm = { data: formData, errors, update: updateField, fieldError, newRow, campaignId, opened, forgetRow, library };

  const cantripsText =
    typeof formData.spellcasting?.cantrips === 'string'
      ? formData.spellcasting.cantrips
      : (formData.spellcasting?.cantrips || []).join(', ');
  const changeCantrips = (text: string) => {
    // The box is turned into a list when the sheet is saved, so the count is held to the limit here, as a list's add button is.
    if (!listChangeAllowed(parseCommaSeparated(text).length, parseCommaSeparated(cantripsText).length)) {
      setCantripsTurnedAway(true);
      return;
    }
    setCantripsTurnedAway(false);
    updateField('spellcasting.cantrips', text);
  };

  // Each message once: six ability scores out of range say the same thing.
  const refusals = [...new Set(Object.entries(errors).filter(([key, message]) => message && !NOT_IN_SUMMARY.has(key)).map(([, message]) => message))];

  const bonusesToo = !campaignId || viewerIsDm;
  const characterSection = (brief = false) => (
    <CharacterSection form={form} brief={brief} standsIn={standsIn} onLevel={changeLevel}
    onLevelFocus={() => { levelBonusFollows.current = formData.proficiencyBonus === levelProficiencyBonus(formData.level); }}
    onLevelBlur={() => { levelBonusFollows.current = null; }}
    pictures={{
      allowed: allowTokenPicture && !standsIn, portrait: portraitPreview || formData.portraitUrl || undefined, token: tokenImagePreview, portraitInputId,
      onPortrait: handlePortraitChange, onToken: handleTokenImageChange, onRemovePortrait: removePortrait, onRemoveToken: removeTokenPicture, personal: !character.campaignId,
    }}
    colour={{
      open: showColorPicker, setOpen: setShowColorPicker, selected: selectedColor, isCustom: isCustomColor, hex: customColorHex,
      has: hasColour, pick: handlePresetColorSelect, custom: handleCustomColorChange, clear: clearColour,
    }} />
  );
  const sections = (
      <ScrollBody className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-u16 pb-1 pt-u16">
      {/* Two rows of four: eight words do not fit one row on a phone. */}
      <EditorSections label="Sheet sections" value={activeTab} sections={SECTIONS} onChange={setActiveTab} compact={!!edit}
        // A phone or a finger (16 px words): the columns are as wide as their longest word needs, or "Character" reaches its fill's edge.
        segmentsClassName="[&_[role=radio]]:px-1 [&_[role=radiogroup]]:grid-flow-row [&_[role=radiogroup]]:grid-cols-4 max-sm:[&_[role=radiogroup]]:grid-cols-[89fr_83fr_78fr_69fr] pointer-coarse:[&_[role=radiogroup]]:grid-cols-[89fr_83fr_78fr_69fr]">
        {refusals.length > 0 && (
          <div role="alert" className="rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger-ink">
            <p className="font-semibold">This sheet can&apos;t be saved yet:</p>
            <ul className="list-disc pl-5">
              {refusals.map((message) => (
                <li key={message}>{message}</li>
              ))}
            </ul>
          </div>
        )}
        {broughtWithinRange.length > 0 && (
          <p role="status" className="rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-sm text-warning-ink">
            Some numbers were outside what a sheet can store and now show within it:{' '}
            {broughtWithinRange.join(', ')}. Saving keeps the new values.
          </p>
        )}
            {activeTab === 'character' && characterSection()}
            {activeTab === 'stats' && (
              <StatsSection form={form} levelBonus={levelBonus} initiativeModifier={initiativeModifier} passivePerception={passivePerception}
                passiveOtherBonusMin={passiveOtherBonusMin} exhaustion={exhaustion} bonusesToo={bonusesToo} />
            )}
            {activeTab === 'skills' && <SkillsSection form={form} abilityOf={SKILL_ABILITIES} />}
            {activeTab === 'attacks' && (
              <WorkedOutAttacks data={formData} campaignId={campaignId}>
                {(worked) => (
                  <WorkedOutAttacks data={{ ...formData, attacks: [] }} campaignId={campaignId}>
                    {(all) => <AttackEditor data={formData} worked={worked} allWorked={all} errors={errors} onChange={updateField} newRow={newRow} />}
                  </WorkedOutAttacks>
                )}
              </WorkedOutAttacks>
            )}
            {activeTab === 'spells' && (
              <SpellsSection form={form} spellSaveDC={spellSaveDC} spellAttackBonus={spellAttackBonus} spellAbilityModifier={spellAbilityModifier}
                dcOtherBonusMin={dcOtherBonusMin} preparedLimit={preparedLimit} cantripsText={cantripsText}
                cantripsFull={cantripsTurnedAway || parseCommaSeparated(cantripsText).length >= SHEET_LIST_MAX} onCantrips={changeCantrips}
                onAddFromLibrary={() => setPicker({ what: 'spells', before: formData })} />
            )}
            {activeTab === 'inventory' && (
              <InventorySection form={form} onAddFromLibrary={() => setPicker({ what: 'items', before: formData })}
                onRemove={(index) => { clearErrorsAt('inventory'); forgetRow('inventory', index); setFormData((prev) => withoutItem(prev, index)); }} />
            )}
            {activeTab === 'features' && <FeaturesSection form={form} />}
            {activeTab === 'story' && <StorySection form={form} />}
      </EditorSections>
      {edit && <KeepCopy character={character} />}
      </ScrollBody>
  );
  // Level up, "Remove level" and another class or origin work on the stored sheet: what was changed here is saved first.
  const savedFirst = (then: () => void) => {
    if (dirtyRef.current) void handleSubmit(then);
    else { onDone?.(); then(); }
  };
  const corrected = broughtWithinRange.length > 0;
  const byHand = () => { setActiveTab('character'); setStep('all'); };

  return (
    <div
      className={edit ? 'contents' : 'fields-mid flex min-h-0 flex-1 flex-col bg-surface'}
      style={sheetAccentVariables(themeChoice)}
      onInputCapture={noteInteraction}
      onChangeCapture={noteInteraction}
      onPointerDownCapture={noteInteraction}
      onClickCapture={noteInteraction}
    >
      {edit ? (
        <EditWindow form={form} host={{ ...edit, standsIn }} bonusesToo={bonusesToo} step={step} onStep={setStep} details={characterSection(true)} allFields={sections} accent={sheetAccentVariables(themeChoice)} saving={isSaving}
          // A refused picture is said under it where the pictures are.
          problem={errors.submit || (step !== 'details' && !(step === 'all' && activeTab === 'character') && (errors.tokenImage || errors.portrait)) || undefined}
          note={corrected && step !== 'all' ? <>Saving also corrects numbers a sheet cannot store. <AllFieldsLink onClick={byHand} /> lists them.</> : undefined}
          // Nothing changed: nothing is sent.
          onSave={() => { if (dirtyRef.current || corrected) void handleSubmit(); else onDone?.(); }} onClose={onCancel}
          onByHand={byHand}
          onLevelUp={edit.onLevelUp && ((className) => savedFirst(() => edit.onLevelUp!(className)))}
          onChange={edit.onChange && ((what, of) => savedFirst(() => edit.onChange!(what, of)))}
          onUndoLevelUp={edit.onUndoLevelUp && (() => savedFirst(edit.onUndoLevelUp!))} />
      ) : (
        <>
      {sections}
      {/* Sticky for the places that let the page or the whole card scroll (the character page, a template). */}
      <div className="sticky bottom-0 z-10 shrink-0 bg-surface px-u16 py-u16">
        {errors.submit && <p className="pb-3 text-center text-sm leading-5 text-danger-ink">{errors.submit}</p>}
        {/* Two equal buttons at every width, as in every editor. */}
        <div className="grid grid-cols-2 gap-u8">
          <Button type="button" variant="soft" onClick={onCancel}>Cancel</Button>
          <Button type="button" variant="soft-accent" onClick={() => void handleSubmit()} disabled={isSaving}>{isSaving ? 'Saving' : 'Save'}</Button>
        </div>
      </div>
        </>
      )}
      {campaignId && <RefreshLibraryLists campaignId={campaignId} />}
      {/* Without a campaign the pickers read the instance's library (null). */}
      {picker?.what === 'items' && (
        <ItemPicker
          campaignId={campaignId}
          subtitle={pickerSubtitle(formData.characterName || '', formData)}
          onClose={() => { setFormData((prev) => ({ ...prev, inventory: picker.before.inventory })); setPicker(null); }}
          onDone={() => setPicker(null)}
          rowState={(item) => ({ chosen: !!picker.items?.some((i) => i.id === item.id) })}
          toggles={{ onUnpick: (item) => {
            const items = picker.items!.filter((i) => i.id !== item.id);
            setPicker({ ...picker, items });
            updateField('inventory', items.reduce(withLibraryItem, picker.before.inventory ?? []));
          } }}
          onPick={(item) => {
            const inventory = formData.inventory ?? [];
            const next = withLibraryItem(inventory, item);
            if (!listChangeAllowed(next.length, inventory.length)) return { refused: listFullMessage(SHEET_LIST_MAX) };
            updateField('inventory', next);
            setPicker({ ...picker, items: [...(picker.items ?? []), item] });
            return next.length > inventory.length ? `Added ${item.name}.` : `One more ${item.name}.`;
          }}
        />
      )}
      {picker?.what === 'spells' && (
        <SpellPicker
          campaignId={campaignId}
          subtitle={pickerSubtitle(formData.characterName || '', formData)}
          onClose={() => { setFormData((prev) => ({ ...prev, spellcasting: picker.before.spellcasting })); setPicker(null); }}
          onDone={() => setPicker(null)}
          // What the sheet had before the picker opened rests: its own row takes it off.
          rowState={(spell) => (picker.before.spellcasting?.spells?.some((s) => s.librarySpellId === spell.id) ? { disabled: true, action: 'On sheet' }
            : { chosen: !!formData.spellcasting?.spells?.some((s) => s.librarySpellId === spell.id) })}
          toggles={{ onUnpick: (spell) => updateField('spellcasting.spells', (formData.spellcasting?.spells ?? []).filter((s) => s.librarySpellId !== spell.id)) }}
          onPick={(spell) => {
            const spells = formData.spellcasting?.spells ?? [];
            const next = withLibrarySpell(spells, spell, formData);
            if (!listChangeAllowed(next.length, spells.length)) return { refused: listFullMessage(SHEET_LIST_MAX) };
            updateField('spellcasting.spells', next);
            return `Added ${spell.name}.`;
          }}
        />
      )}
    </div>
  );
};

export default FifthEditionCharacterEditor;
