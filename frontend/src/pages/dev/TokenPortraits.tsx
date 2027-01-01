// Added for Mistwarden on 2027-01-01.
// ============================================
// /dev/token-portrait: the real token card and the real creature block with the token's picture in their head, every kind of picture
// at once (campaign/TokenPortrait.tsx). Dev only. At the table itself: /dev/themes-table?portrait=banner&art=figure&block=1
//   ?form=banner|portrait|today
//   ?docked          the token cards as a phone's dock has them
// ============================================

import { useEffect, useState } from 'react';
import { Pin, X } from 'lucide-react';
import { GameSystem, TokenDisposition, TokenType, type Token } from '@/types';
import { useGameStore } from '@/stores/gameStore';
import { ToastProvider } from '@/contexts/ToastContext';
import { PortraitFormContext } from '@/components/campaign/TokenPortrait';
import TokenDetailsCard from '@/components/campaign/TokenDetailsCard';
import CreatureSheet from '@/components/campaign/map/creature/CreatureSheet';
import IconButton from '@/components/ui/IconButton';
import { framingAssetId, rememberFraming } from '@/hooks/useAssetFraming';
import { CARD_COLUMN, TABLE_CARD } from '@/constants/layout';
import { cn } from '@/utils/cn';
import { CAPTAIN_BLOCK, tokenArt } from './tokenArt/captain';
import { noop, Table, token } from './panelHarness';

const Q = new URLSearchParams(location.search);
const FORM = (['banner', 'portrait'] as const).find((form) => form === Q.get('form')) ?? null;

const CASES: { art: string; name: string; disposition: TokenDisposition }[] = [
  { art: 'figure', name: 'Bandit Captain', disposition: TokenDisposition.HOSTILE },
  { art: 'framed', name: 'Captain, framed on the face', disposition: TokenDisposition.HOSTILE },
  { art: 'round', name: 'Scout of the Northern Trade Roads', disposition: TokenDisposition.NEUTRAL },
  { art: 'owl', name: 'Owl', disposition: TokenDisposition.FRIENDLY },
  { art: 'shade', name: 'Shadow', disposition: TokenDisposition.HOSTILE },
  { art: 'dragon', name: 'Young Red Dragon', disposition: TokenDisposition.HOSTILE },
  { art: 'none', name: 'Goblin', disposition: TokenDisposition.HOSTILE },
];
const TOKENS = CASES.map(({ art, name, disposition }, i) => ({
  ...token(art, name, TokenType.NPC, disposition), id: art, imageUrl: tokenArt(art), hp: { current: 52 - i * 6, max: 65, temp: 0 }, statBlock: CAPTAIN_BLOCK,
}) as Token);

export default function TokenPortraits() {
  const [tokens, setTokens] = useState(TOKENS);
  useEffect(() => { useGameStore.getState().setTokens(tokens, 'keep'); }, [tokens]);
  // A picture the DM framed on the face (Adjust framing). Framings go by the asset id an address ends with, and a blob's ends with one.
  useEffect(() => {
    void fetch(tokenArt('figure')).then((r) => r.blob()).then((blob) => {
      const src = URL.createObjectURL(blob);
      rememberFraming(framingAssetId(src)!, { focusX: 0.53, focusY: 0.06, zoom: 2 });
      setTokens(TOKENS.map((t) => (t.id === 'framed' ? { ...t, imageUrl: src } : t)));
    });
  }, []);
  const docked = Q.has('docked');
  return (
    <PortraitFormContext.Provider value={FORM}>
      <Table tokens={tokens}>
      <ToastProvider>
        <main className="grid min-h-dvh grid-cols-[repeat(auto-fill,minmax(min(100%,25rem),1fr))] items-start gap-4 p-4">
          <h1 className="sr-only">The token&apos;s picture in its card</h1>
          {tokens.map((t) => (
            <div key={t.id} className="relative [&>[data-token-card]]:static">
              <TokenDetailsCard token={t} hp={{ ...t.hp! }} imageSrc={t.imageUrl || undefined} mayMove={false} onClose={noop} docked={docked} gmView />
            </div>
          ))}
          {tokens.map((t) => (
            <section key={t.id} aria-label={`${t.name} stat block`} className={cn('flex max-h-[44rem] min-h-0 max-w-full flex-col text-ink', CARD_COLUMN.width, TABLE_CARD)}>
              <CreatureSheet
                token={t} statBlock={t.statBlock!} gameSystem={GameSystem.FIFTH_EDITION} onRoll={noop} onApply={noop} grip={{}}
                buttons={<>
                  <IconButton ghost size="hit" icon={Pin} label="Pin" className="-mr-3 w-8" onClick={noop} />
                  <IconButton ghost size="hit" icon={X} label="Close" className="w-8" onClick={noop} />
                </>}
              />
            </section>
          ))}
        </main>
      </ToastProvider>
      </Table>
    </PortraitFormContext.Provider>
  );
}
