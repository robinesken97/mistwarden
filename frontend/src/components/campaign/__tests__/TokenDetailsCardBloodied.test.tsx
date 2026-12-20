// Added for Mistwarden on 2026-12-14.
/** The campaign's Bloodied marker on the token card: at half the hit points or fewer, only where the campaign turns it on. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { TokenLayer, TokenType, type Token } from '@/types';
import TokenDetailsCard from '../TokenDetailsCard';

const campaign = vi.hoisted(() => ({ rules: { bloodied: true } as Record<string, unknown> }));
vi.mock('@/contexts/CampaignContext', () => ({ useOptionalCampaign: () => ({ campaign: { id: 'c', rules: campaign.rules } }) }));

const wolf = {
  id: 'tok-wolf', name: 'Dire Wolf', imageUrl: '', position: { x: 4, y: 19 }, size: { width: 1, height: 1 },
  layer: TokenLayer.TOKEN, visible: true, type: TokenType.NPC, conditions: [], rotation: 0, controlledBy: null, characterId: null,
} as unknown as Token;
const hp = (current: number) => ({ current, max: 20, temp: 0 });

describe('the Bloodied marker', () => {
  afterEach(() => { cleanup(); campaign.rules = { bloodied: true }; });

  it('shows at half the hit points or fewer, not above, nor once down', () => {
    render(<TokenDetailsCard token={wolf} square={wolf.position} hp={hp(10)} mayMove />);
    expect(screen.getByText('Bloodied')).toBeInTheDocument();
    cleanup();
    render(<TokenDetailsCard token={wolf} square={wolf.position} hp={hp(11)} mayMove />);
    expect(screen.queryByText('Bloodied')).toBeNull();
    cleanup();
    render(<TokenDetailsCard token={wolf} square={wolf.position} hp={hp(0)} mayMove />);
    expect(screen.queryByText('Bloodied')).toBeNull();
  });

  it('is off where the campaign keeps it off (the 2014 preset)', () => {
    campaign.rules = { bloodied: false };
    render(<TokenDetailsCard token={wolf} square={wolf.position} hp={hp(5)} mayMove docked />);
    expect(screen.queryByText('Bloodied')).toBeNull();
  });
});

// Added for Mistwarden on 2026-12-20.
describe('a character in a form (Wild Shape, Polymorph) on the token card', () => {
  afterEach(() => cleanup());
  const inForm = { current: 0, max: 40, temp: 2, form: { current: 5, max: 12 } };

  it('shows the form\'s hit points, the ones in play, and is not down while the form stands', () => {
    for (const docked of [false, true]) {
      render(<TokenDetailsCard token={wolf} square={wolf.position} hp={inForm} mayMove docked={docked} />);
      expect(document.body).toHaveTextContent(docked ? '5/12 +2' : '5 / 12 +2');
      expect(document.body).not.toHaveTextContent('0 / 40');
      expect(document.body).not.toHaveTextContent('0/40');
      expect(screen.queryByText('Down')).toBeNull();
      // 5 of 12: Bloodied by the form's.
      expect(screen.getByText('Bloodied')).toBeInTheDocument();
      cleanup();
    }
  });
});
