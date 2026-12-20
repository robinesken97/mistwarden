// Added for Mistwarden on 2026-12-20.
// ============================================
// The X of a head with the box of its hover and focus at 26 (today), 32, 36 or 44 px, the glyph where it is today. The real
// Modal (padding 24) and the real RailCard (padding 16); only this page's stylesheet changes the svg's padding round the glyph
// (CLOSE_BASE in ui/Modal.tsx: box-content p-1, 4 px round the 18 px icon) and pulls the box back so the glyph stays put.
// ?k=dialog | rail   ?size=26 | 32 | 36 | 44
// ============================================

import { Bell, Zap } from 'lucide-react';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import { RailCard } from '@/components/campaign/map/cardParts';
import { LayoutProvider } from '@/contexts/LayoutContext';

const q = new URLSearchParams(window.location.search);
const KIND = q.get('k') === 'rail' ? 'rail' : 'dialog';
const SIZE = Number(q.get('size') ?? 26);
// 26 px is 4 px of padding round the 18 px glyph; a box of S has (S - 18) / 2, and the svg's right edge moves out by the difference so the glyph stays.
const PAD = (SIZE - 18) / 2;
// In rem, as the app's own p-1: the 125 % root scale from 1920 then scales the box and its pull-back together.
const CSS = `button[class*="justify-items-end"] > svg { padding: ${PAD / 16}rem; margin-right: -${(PAD - 4) / 16}rem; }`;

const noop = () => {};

export default function XBox() {
  return (
    <LayoutProvider compact={false}>
      <style>{CSS}</style>
      <main className="min-h-page bg-canvas p-u24 text-ink">
        {KIND === 'dialog' ? (
          <Modal open onClose={noop} title="Invite player" icon={Bell} footer={<Button variant="soft" onClick={noop}>Done</Button>}>
            <p className="text-sm text-ink-muted">Nothing here is saved. The X in the head is the control under test.</p>
          </Modal>
        ) : (
          <div className="w-fit">
            <RailCard title="Spell area" icon={Zap} onClose={noop}><p className="text-sm text-ink-muted">Choose a shape.</p></RailCard>
          </div>
        )}
      </main>
    </LayoutProvider>
  );
}
