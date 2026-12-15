// Added for Mistwarden on 2026-12-15 (pilot, never merged).
// ============================================
// Several blocks inside ONE framed card or dialog: which gap sets them apart? The real components with sample data,
// a dev-only route (/dev/pilot-blocks, App.tsx). ?screen= picks the screen, ?v= the variant; without v it is dev as it is.
//   v=a  24 px of ink, no line        v=b  32, no line        v=c  40, no line
//   v=d  a block is set apart as a group: 16 / line / 16
// The gap is one property, --card-block-gap, set here on the root (dialogs stand in the body) and read by the components.
// Groups under a lilac sub-header with a line of their own keep 16 / line / 16 in every variant (decided).
// What only the pilot needs stands in PILOT_CSS: the line of d, and the air some parts keep over or under their ink,
// so each variant is its number measured by ink. Names are SRD 5.1 or invented.
// ============================================

import { useEffect, useState, type ReactNode } from 'react';
import { TokenDisposition, TokenLayer, TokenType, type CampaignMap, type CharacterData, type Token } from '@/types';
import type { EffectView } from '@/types/effects';
import type { Reapplied } from '@/utils/reapplyEdits';
import { useGameStore } from '@/stores/gameStore';
import { spellAoE } from '@/utils/spells';
import TokenDetailsCard from '@/components/campaign/TokenDetailsCard';
import EditMapModal from '@/components/campaign/EditMapModal';
import { StaleSaveDialog } from '@/components/character/StaleSaveDialog';
import { AreaCard } from './Terrain';
import Ctrl from './Ctrl';
import ItemEditorPage from './ItemEditor';

const noop = () => {};
const query = new URLSearchParams(window.location.search);
const GAPS: Record<string, string> = { a: '1.5rem', b: '2rem', c: '2.5rem', d: '1.5rem' };
const variant = query.get('v') ?? '';
const screen = query.get('screen') ?? '';

const HEADED = ':has(> [data-block-head], > :first-child > [data-block-head]):not(.block-group, .border-t)';
const PILOT_CSS = `
/* Air under or over the ink that is not the gap: a list's last row (12 px), a last text's line box, a head's line box. */
:root[data-pilot] [data-card-sections] ul:is([aria-label=Conditions], [aria-label=Effects]), :root[data-pilot] [data-card-sections] div:last-child:has(> .row:last-child):not(.row-list) { margin-bottom: -.75rem; }
:root[data-pilot] [data-card-sections] > [aria-label='Movement this turn'] > :last-child { margin-bottom: -.25rem; }
:root[data-pilot] [data-card-block] h3 { text-box: trim-start cap alphabetic; }
:root[data-pilot] :is([data-card-block] p:last-child, [data-card-block] + p, p:has(+ [data-card-block])) { text-box: trim-end cap alphabetic; }
/* A list of rows gives its air back with a margin of its own, so it takes the gap under a block here. */
:root[data-pilot] .block-stack > ${HEADED} + .row-list { margin-top: calc(var(--card-block-gap) - 1.5rem - var(--row-air)); }
/* Apply effect's Control is a group: its break at 16 / line / 16 (today 12 / line / 24; #348 does the same). */
:root[data-pilot] .block-stack > .border-t { margin-top: calc(var(--grp-line) - 1.5rem); padding-top: var(--grp-line); }
/* Edit scene's last block has a line of its own today: gone in a to c. */
:root[data-pilot]:not([data-pilot=d]) [role=group][data-card-block] { border-top: 0; padding-top: calc(var(--card-block-gap) - 1.5rem); }
/* d: 16 / line / 16 over every block. The stack's own gap is 24, in the saved-elsewhere dialog 16. */
:root[data-pilot=d] .block-stack > * + ${HEADED}, :root[data-pilot=d] .block-stack[data-card-sections] > * + * {
  margin-top: calc(var(--grp-line) - 1.5rem); border-top: 1px solid var(--row-rule); padding-top: var(--grp-line); }
:root[data-pilot=d] [data-card-block] { margin-top: calc(var(--grp-line) - 1.5rem); border-top: 1px solid var(--row-rule); padding-top: var(--grp-line); }
:root[data-pilot=d] section[data-card-block] { margin-top: 0; }
`;

const token = (id: string, name: string, extra: Partial<Token> = {}): Token => ({
  id, name, imageUrl: '', position: { x: 3, y: 4 }, size: { width: 1, height: 1 }, layer: TokenLayer.TOKEN, visible: true,
  type: TokenType.NPC, disposition: TokenDisposition.HOSTILE, conditions: [], rotation: 0, controlledBy: null, characterId: null, ...extra,
}) as unknown as Token;
const OGRE = token('ogre', 'Ogre', { conditions: ['Poisoned', 'Frightened'], sightRadius: 12, hp: { current: 28, max: 59, temp: 0 }, statBlock: { speed: '40 ft.' } } as unknown as Partial<Token>);
const BORIN = token('borin', 'Borin', { type: TokenType.PLAYER, disposition: TokenDisposition.FRIENDLY });
const effect = (id: string, name: string, remainingRounds: number): EffectView => ({
  id, targetTokenId: 'ogre', remainingRounds, pending: false, concentration: false, canEnd: true, canAccept: false, sourceTokenId: 'borin',
  effect: { name, source: { kind: 'spell', name }, modifiers: [], tone: 'harmful' },
});

/** The map the cards stand on: what the window leaves it (10rem for the bars), so a tall window shows a card whole. */
function Stage({ children }: { children: ReactNode }) {
  return <div data-stage="" className="relative h-[calc(100dvh-10rem)] bg-[#14161b] [container-type:size]">{children}</div>;
}
const phone = window.innerWidth < 820;
const Dock = ({ children }: { children: ReactNode }) => (phone ? <div className="absolute inset-0 flex flex-col justify-end">{children}</div> : <>{children}</>);

function TokenScreen({ damage }: { damage: boolean }) {
  useState(() => {
    useGameStore.setState({
      tokens: { ogre: OGRE, borin: BORIN }, tokensMapId: 'dev', effects: [effect('slow', 'Slow', 10), effect('bane', 'Bane', 8)],
      combat: { active: true, round: 2, currentTokenId: 'ogre', combatants: [{ tokenId: 'ogre', mapId: 'dev', initiative: 8, economy: { action: false, bonus: false, reaction: false, movementFt: 15 } }] },
    } as never);
    return null;
  });
  // As a tap on Damage opens the form.
  useEffect(() => {
    if (damage) document.querySelector<HTMLElement>('[aria-label="Damage for Ogre"]')?.click();
  }, [damage]);
  return (
    <Stage><Dock>
      <TokenDetailsCard token={OGRE} square={OGRE.position} hp={OGRE.hp!} mayMove gmView docked={phone}
        onClose={noop} onEndEffect={noop} onAcceptEffect={noop} onHideEffect={noop} onStatBlock={noop} />
    </Dock></Stage>
  );
}

const SPIRIT_GUARDIANS = spellAoE({
  id: 'sg', name: 'Spirit Guardians', level: 3, school: 'Conjuration', area: { shape: 'sphere', sizeFt: 15 }, element: 'radiant',
  duration: 'Concentration, up to 10 minutes', damage: '3d8 radiant', saveAbility: 'wisdom',
})!;
const SpellScreen = () => (
  <Stage><Dock><div className={phone ? 'contents' : 'absolute top-0 right-0 flex max-h-full flex-col'}><AreaCard aoe={SPIRIT_GUARDIANS} strip={phone} /></div></Dock></Stage>
);

const STALE = {
  merged: {},
  applied: [{ path: ['name'], mine: 'Borin Oakhand' }, { path: ['armorClass'], mine: 17 }],
  conflicts: [{ path: ['hitPoints', 'current'], mine: 21, theirs: 14 }, { path: ['inspiration'], mine: true, theirs: false }],
} as unknown as Reapplied<CharacterData>;

const MAP = {
  id: 'map-1', name: 'Old Mill', imageUrl: '', width: 24, height: 18, gridSize: 70, gridType: 'square', feetPerSquare: 5, diagonalRule: 'flat',
  snapTokens: true, lightingEnabled: true, fogEnabled: true, globalIllumination: false, explorationEnabled: true, spiritLayerUrl: null, nightImageUrl: null,
} as unknown as CampaignMap;

const SCREENS: Record<string, { name: string; node: () => ReactNode; extra?: string }> = {
  token: { name: 'Token card', node: () => <TokenScreen damage={false} /> },
  damage: { name: 'Token card, Damage open', node: () => <TokenScreen damage /> },
  spell: { name: 'Spell area card', node: () => <SpellScreen /> },
  item: { name: 'Item editor', node: () => <ItemEditorPage /> },
  stale: { name: 'Saved elsewhere (short dialog)', node: () => <StaleSaveDialog result={STALE} withNewPicture={false} onSave={noop} onKeepEditing={noop} /> },
  map: { name: 'Edit scene', node: () => <EditMapModal isOpen map={MAP} campaignId="dev" onClose={noop} onUpdated={noop} /> },
  // Ctrl reads ?dialog for its Apply effect state.
  apply: { name: 'Apply effect', node: () => <Ctrl />, extra: '&dialog' },
};

export default function PilotBlocks() {
  useState(() => {
    const root = document.documentElement;
    if (GAPS[variant]) {
      root.dataset.pilot = variant;
      root.style.setProperty('--card-block-gap', GAPS[variant]);
    }
    return null;
  });
  const shown = SCREENS[screen];
  return (
    <>
      <style>{PILOT_CSS}</style>
      {shown ? <main className="min-h-page bg-canvas text-ink">{shown.node()}</main> : (
        <main className="min-h-page bg-canvas p-4 text-ink">
          <h1 className="mb-4 text-xl font-semibold">Blocks inside one card (pilot)</h1>
          <ul className="flex flex-col gap-3">
            {Object.entries(SCREENS).map(([id, s]) => (
              <li key={id} className="flex flex-wrap gap-4">
                <span className="w-64">{s.name}</span>
                {['', 'a', 'b', 'c', 'd'].map((v) => <a key={v} className="text-brand-ink underline" href={`?screen=${id}${v && `&v=${v}`}${s.extra ?? ''}`}>{v ? v.toUpperCase() : 'today'}</a>)}
              </li>
            ))}
          </ul>
        </main>
      )}
    </>
  );
}
