// Added for Mistwarden on 2026-12-19.
// ============================================
// The sheet's choices (Fighting Style, Invocations, Pact Boon, Metamagic, Favored Enemy, Natural Explorer) with sample sheets, for
// ui-check at the five widths: a dev-only route (/dev/choices, App.tsx, never in a production build). The real sheet over the real
// useSheetActions; the server's part is played from memory by the same rules (choicesSample.ts), so every pick runs the sheet's own path.
//   /dev/choices                                   the warlock's sheet: Choose on its two open choices
//   /dev/choices?state=fighter                     a Fighting Style no feature row carries: its own row under "Choices"
//   /dev/choices?state=sorcerer                    Metamagic all chosen: the button reads Change
//   /dev/choices?state=ranger                      three rows, the humanoids asking for their races
//   /dev/choices?state=tome                        Pact of the Tome: Choose on its row, 1 of 3 cantrips; Invocations full, Change, a swap open
//   /dev/choices?reader                            any sample read-only (a player who does not own it, a print): no Choose, the rows as every feature row
//   /dev/choices?picker=invocations                the picker alone, open (a dialog covers the page): 2 of 3 chosen, unmet prerequisites, a search field
//   /dev/choices?picker=pact | style (&state=fighter) | metamagic (&state=sorcerer, a full count) | enemy | explorer (&state=ranger)
//   /dev/choices?picker=ancestry (&state=dragonborn)  Draconic Ancestry: the ten dragons, each its colour with its damage symbol
//   /dev/choices?picker=tome                       the Tome's cantrip picker (the shared spell picker): 1 of 3 chosen, cantrips of every class
//   /dev/choices?picker=invocations&stale          the same picker, but the server's count is filled meanwhile (another device): Done is refused with the server's own words and the draft stays
//   /dev/choices?picker=tome&state=tomefull        the Tome's picker with all 3 cantrips chosen: the rest of the list off, with its reason
//   /dev/choices?picker=second                     the Champion's second Fighting Style: Archery, taken by the class's style, is off with "Taken already"
//   /dev/choices?picker=swap                       the Invocations picker in its Replace one mode (state tome: picks of lower levels)
//   /dev/choices?picker=...&hint=a|b|c            the hint lines' three looks under review (pickerHints.tsx); without it the app's
//   A picker that was closed leaves an Open button; what Done saved is there when it opens again.
//   /dev/choices?picker=levelup                    the level-up's spell step for a Land druid (Bonus Cantrip): the druid's and the wizard's list, cantrips first, a pick answers "Added ...", the same spell again is refused
// ============================================

import { useRef, useState, type ReactNode } from 'react';
import api from '@/services/api';
import type { Character } from '@/types';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { useSheetActions } from '@/components/character/useSheetActions';
import { FifthEditionCharacterView } from '@/components/character-sheets/fifth-edition/FifthEditionCharacterView';
import Button from '@/components/ui/Button';
import { SpellPicker } from '@/components/character-sheets/fifth-edition/components/LibraryPicker';
import { ChoicePicker, LearnPicker } from '@/components/character-sheets/fifth-edition/components/ChoicePicker';
import type { ChoiceView } from '@/utils/rules/effects';
import { HINT_LOOKS } from './pickerHints';
import { CHOICE_SAMPLES, SAMPLE_SPELLS, choiceServer } from './choicesSample';

const QUERY = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams();
const PICKER = QUERY.get('picker');
// The Tome's pickers are the tome sample's.
const STATE = QUERY.get('state') ?? (PICKER === 'tome' || PICKER === 'swap' ? 'tome' : PICKER === 'second' ? 'champion' : 'warlock');
const HINT = HINT_LOOKS[QUERY.get('hint') ?? ''];
const READER = QUERY.has('reader');
/** ?stale: the server fills the choice behind the picker's back once, so the first Done is refused as the server words it. */
const STALE = QUERY.has('stale');
const KEYS: Record<string, string> = {
  invocations: 'class:warlock:eldritch invocations', pact: 'class:warlock:pact boon', style: 'class:fighter:fighting style',
  metamagic: 'class:sorcerer:metamagic', enemy: 'class:ranger:favored enemy', explorer: 'class:ranger:natural explorer',
  ancestry: 'species:dragonborn:draconic ancestry', tome: 'class:warlock:pact boon', swap: 'class:warlock:eldritch invocations', second: 'subclass:champion:additional fighting style',
};

const SERVERS = new Map(CHOICE_SAMPLES.map((s) => [s.id, choiceServer(s.data)]));
const STORED = new Map(CHOICE_SAMPLES.map((s) => [s.id, { id: s.id, name: 'Brann', userId: 'u1', gameSystem: 'FIFTH_EDITION', campaignId: null, updatedAt: '1', data: s.data as unknown as FifthEditionCharacterData } as unknown as Character]));
const saved = (id: string, sheet: Record<string, unknown>): Character => {
  const character = { ...STORED.get(id)!, data: sheet, updatedAt: String(Number(STORED.get(id)!.updatedAt) + 1) } as Character;
  STORED.set(id, character);
  return character;
};
// Dev only: the API answered from memory, so the page needs no server or sign-in.
Object.assign(api, {
  getCharacter: async (id: string) => ({ character: STORED.get(id)! }),
  updateCharacter: async (id: string, { data }: { data: Character['data'] }) => ({ message: 'ok', character: saved(id, data as unknown as Record<string, unknown>) }),
  getCharacterChoices: async (id: string) => ({ choices: SERVERS.get(id)!.list() }),
  listCampaignSpells: async () => SAMPLE_SPELLS,
  getCampaignSpell: async (_campaignId: string | null, spellId: string) => ({ ...SAMPLE_SPELLS.find((s) => s.id === spellId)!, description: 'A sample spell.', createdById: null, createdAt: '2026-12-19T00:00:00.000Z' }),
  changeCharacterChoice: async (id: string, changes: Parameters<typeof api.changeCharacterChoice>[1]) => {
    const { sheet, choice } = SERVERS.get(id)!.change(changes);
    return { character: saved(id, sheet), choice };
  },
});

function Sheet({ id }: { id: string }) {
  const [character, setCharacter] = useState(() => STORED.get(id)!);
  const { sheetProps, dialogs } = useSheetActions({ character, setCharacter, campaign: null, canEdit: !READER, isGm: false });
  return <><FifthEditionCharacterView character={character} {...sheetProps} />{dialogs}</>;
}

/** The picker alone, open; closed, a button that opens it again. */
function Reopen({ children }: { children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(true);
  return open ? <>{children(() => setOpen(false))}</> : <div className="p-6"><Button type="button" variant="soft" onClick={() => setOpen(true)}>Open</Button></div>;
}

function Picker({ id, feature }: { id: string; feature: string }) {
  const [choice, setChoice] = useState<ChoiceView>(() => SERVERS.get(id)!.list().find((c) => c.feature === feature)!);
  const filled = useRef(false);
  const change = async (changes: Parameters<typeof api.changeCharacterChoice>[1]) => {
    if (STALE && !filled.current) {
      filled.current = true;
      SERVERS.get(id)!.change([{ action: 'pick', feature, option: 'Beast Speech' }]);
    }
    // As the sheet's hook does: a refusal means the list drawn is out of date, so it is read again under the refusal.
    const answer = await api.changeCharacterChoice(id, changes).catch((error: unknown) => {
      setChoice(SERVERS.get(id)!.list().find((c) => c.feature === feature)!);
      throw error;
    });
    setChoice(answer.choice);
    return answer.choice;
  };
  return <Reopen>{(close) => (PICKER === 'tome'
    ? <LearnPicker choice={choice} option="pact of the tome" campaignId={null} change={change} onClose={close} look={HINT} />
    : <ChoicePicker choice={choice} campaignId={null} change={change} onClose={close} replacing={PICKER === 'swap'} look={HINT} />)}</Reopen>;
}

/** The level-up's own answers (LevelUpWizard.tsx): "Added X." once, and a refusal for a spell chosen already. */
function LevelUpSpells() {
  const chosen = useRef(new Set<string>());
  return (
    <SpellPicker campaignId={null} classLists={['druid', 'wizard']} maxLevel={1} initialLevel={0} onClose={() => chosen.current.clear()} onDone={() => {}}
      onPick={(s) => { if (chosen.current.has(s.id)) return { refused: `${s.name} is chosen already.` }; chosen.current.add(s.id); return `Added ${s.name}.`; }} />
  );
}

export default function Choices() {
  // The level-up wizard's own call (LevelUpWizard.tsx, the spell step): the pick's list and the levelled class's, the pick's level first.
  if (PICKER === 'levelup') return <main className="min-h-page bg-canvas"><LevelUpSpells /></main>;
  const sample = CHOICE_SAMPLES.find((s) => s.id === STATE) ?? CHOICE_SAMPLES[0];
  if (PICKER && KEYS[PICKER]) return <main className="min-h-page bg-canvas"><Picker id={sample.id} feature={KEYS[PICKER]} /></main>;
  return (
    <main className="min-h-page bg-canvas p-3 text-ink sm:p-6">
      <p className="mb-4 text-sm text-ink-muted">{sample.caption}</p>
      <Sheet id={sample.id} />
    </main>
  );
}
