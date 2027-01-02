// Added for Mistwarden on 2026-12-14.
/**
 * The shared blocks every new screen reuses (Blocks-1): the dice and damage
 * type symbols, the damage type and quantity selects, the price with its coin,
 * the soft buttons, the chip, the tooltip a symbol shows on a tap, the
 * Automation hint and the library row's slots. Their look is checked by
 * ui-check on the dev gallery; these check what they say and do.
 */
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, within, act } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { DieButton, DieIcon } from '../DieButton';
import DamageTypeIcon from '../DamageTypeIcon';
import DamageTypeSelect from '../DamageTypeSelect';
import StateIcon from '../StateIcon';
import Price from '../Price';
import { BlockHeader } from '../Block';
import { Row } from '../Row';
import QuantitySelect from '../QuantitySelect';
import Button from '../Button';
import StatusPill from '../StatusPill';
import Tooltip from '../Tooltip';
import AutomationHint from '../AutomationHint';
import { ItemRow, RarityRing, StaticLibraryRow } from '@/components/campaign/LibraryRow';
import { chooseOption, optionLabels } from '@/test/select';
import { deriveReadableTokens, PRESET_THEMES } from '@/themes';

const campaign = vi.hoisted(() => ({ value: undefined as unknown }));
vi.mock('@/contexts/CampaignContext', () => ({ useOptionalCampaign: () => campaign.value }));

describe('dice', () => {
  it('draws the die the formula rolls, filled, without a number', () => {
    render(<><DieButton expression="1d4+2" /><DieButton expression="2d6" /></>);
    const d4 = screen.getByRole('button', { name: 'Roll 1d4 + 2' }).querySelector('svg');
    expect(d4).toHaveAttribute('data-die', '4');
    expect(d4).toHaveAttribute('fill', 'currentColor');
    // The drawings' own boxes: each die centred on its ink.
    expect(d4).toHaveAttribute('viewBox', '-0.8 -4.05 37.6 37.6');
    // The small d6 has its pips, so it is no empty checkbox.
    expect(screen.getByRole('button', { name: 'Roll 2d6' }).querySelectorAll('circle')).toHaveLength(5);
  });

  it('shows two d20 with advantage or disadvantage, and says so', () => {
    render(<><DieButton expression="1d20+7" mode="adv" /><DieButton expression="1d20+7" mode="dis" /></>);
    expect(screen.getByRole('button', { name: 'Roll 1d20 + 7 with advantage' }).querySelectorAll('svg')).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Roll 1d20 + 7 with disadvantage' }).querySelectorAll('svg')).toHaveLength(2);
  });

  it('has a die on its own for chips and rider rows, named when it stands for a term', () => {
    render(<><DieIcon face={6} label="+1d6" /><DieIcon face={8} /></>);
    expect(screen.getByRole('img', { name: '+1d6' }).getAttribute('style')).toContain('width: 1.25rem');
    expect(screen.getAllByRole('img')).toHaveLength(1);
  });
});

describe('damage types', () => {
  it('draws each type in its colour token, the physical ones in the secondary ink, and names it when alone', () => {
    render(<><DamageTypeIcon type="fire" named /><DamageTypeIcon type="slashing" /></>);
    const fire = screen.getByRole('img', { name: 'Fire' });
    expect(fire).toHaveClass('text-dt-fire');
    expect(document.querySelector('svg.text-ink-secondary')).toHaveAttribute('aria-hidden', 'true');
  });

  it('chooses a type from two columns of all 13, the symbol beside the name', () => {
    const onChange = vi.fn();
    render(<DamageTypeSelect aria-label="Damage type" value="piercing" onChange={onChange} />);
    const box = screen.getByRole('combobox', { name: 'Damage type' });
    expect(box).toHaveTextContent('Piercing');
    expect(box.querySelector('svg')).toHaveClass('text-ink-secondary');
    expect(optionLabels(box)).toHaveLength(13);
    fireEvent.click(box);
    const list = screen.getByRole('listbox');
    expect(list).toHaveClass('grid-cols-2');
    expect(within(list).getByRole('option', { name: 'Piercing' })).toHaveAttribute('aria-selected', 'true');
    chooseOption(box, 'fire');
    expect(onChange).toHaveBeenCalledWith('fire');
  });

  it('keeps the readable colour on a light theme, where the pale radiant turns darker', () => {
    const dark = deriveReadableTokens(PRESET_THEMES[0].colors);
    const light = deriveReadableTokens(PRESET_THEMES.find((t) => t.id === 'cozy-default')!.colors);
    expect(dark['--rgb-dt-radiant']).toBe('254 249 195');
    expect(light['--rgb-dt-radiant']).not.toBe('254 249 195');
    expect(light['--rgb-coin-gp']).toBe(dark['--rgb-coin-gp']);
  });
});

describe('effect symbols', () => {
  it('draws the map pictogram in a panel, its box offset so the ink is centred', () => {
    const { container } = render(<><StateIcon name="crown" /><StateIcon name="bless" label="Bless" /></>);
    expect(container.querySelector('svg')).toHaveAttribute('viewBox', '0 -0.5 24 24');
    expect(screen.getByRole('img', { name: 'Bless' })).toBeInTheDocument();
  });
});

describe('price', () => {
  it('is a coin naming its metal, the number, and the unit muted', () => {
    render(<Price costCp={500000} named />);
    expect(screen.getByRole('img', { name: 'Gold' })).toHaveClass('bg-coin-gp');
    expect(screen.getByText('gp')).toHaveClass('text-ink-muted');
    expect(screen.getByText('gp').parentElement).toHaveTextContent('5k gp');
  });

  it('shortens list prices, keeps the exact one in full, and draws nothing without a cost', () => {
    const { container, rerender } = render(<Price costCp={16000000} />);
    expect(container).toHaveTextContent('160k gp');
    rerender(<Price costCp={3000000} exact />);
    expect(container).toHaveTextContent('30.000 gp');
    rerender(<Price costCp={150} named />);
    expect(screen.getByRole('img', { name: 'Silver' })).toBeInTheDocument();
    rerender(<Price costCp={null} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('puts one minus sign before the first coin of an amount below 0, the coin still its metal', () => {
    const { container, rerender } = render(<Price costCp={-150} named />);
    expect(container).toHaveTextContent('\u221215 sp');
    expect(screen.getByRole('img', { name: 'Silver' })).toBeInTheDocument();
    rerender(<Price costCp={-520} exact around={20} />);
    expect(container.textContent).toBe('\u22125GP2SP');
  });
});

describe('price in a row', () => {
  it('shows the price with no rarity pill; inside the row button the coin is decoration, no tab stop, and a press opens the row', async () => {
    const onToggle = vi.fn();
    render(<ul><ItemRow symbol={<RarityRing item={{ kind: "weapon", rarity: "rare" }} />} name="Flame Tongue" parts={['Weapon']} rarity="Rare" price={<Price costCp={500000} />} expanded={false} onToggle={onToggle} /></ul>);
    const row = screen.getByRole('button', { name: /Flame Tongue/ });
    expect(row.querySelector('.library-row-type')).toBeNull();
    expect(row.querySelector('.library-row-price')).toHaveTextContent('5k gp');
    // The ring carries the rarity: in the row's accessible name, and as its tooltip on hover.
    expect(row).toHaveAccessibleName(/Rare/);
    fireEvent.mouseEnter(row.querySelector('.relative')!);
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Rare');
    expect(row.querySelector('[tabindex]')).toBeNull();
    fireEvent.click(row.querySelector('i')!);
    expect(onToggle).toHaveBeenCalledTimes(1);
  });
});

describe('quantity', () => {
  it('picks 1 to 10, keeps a larger quantity held, and More opens a number box', () => {
    const onChange = vi.fn();
    render(<QuantitySelect value={12} onChange={onChange} aria-label="Quantity of Arrows" />);
    const box = screen.getByRole('combobox', { name: 'Quantity of Arrows' });
    expect(optionLabels(box)).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '12', 'More']);
    chooseOption(box, '5');
    expect(onChange).toHaveBeenCalledWith(5);
    chooseOption(box, 'More');
    const field = screen.getByRole('spinbutton', { name: 'Quantity of Arrows' });
    fireEvent.change(field, { target: { value: '40' } });
    expect(onChange).toHaveBeenLastCalledWith(40);
    fireEvent.blur(field);
    expect(screen.getByRole('combobox', { name: 'Quantity of Arrows' })).toBeInTheDocument();
  });
});

describe('soft buttons', () => {
  it('are one 44 px height, filled without a border, the words on their cap band', () => {
    render(<><Button variant="soft">Cancel</Button><Button variant="soft-accent">Cast</Button></>);
    const cancel = screen.getByRole('button', { name: 'Cancel' });
    expect(cancel.className.split(/\s+/)).toEqual(expect.arrayContaining(['h-11', 'bg-fill', 'font-semibold']));
    expect(cancel.className).not.toContain('border');
    expect(cancel.firstElementChild?.className).toContain('text-box:trim-both_cap_alphabetic');
    expect(screen.getByRole('button', { name: 'Cast' }).className.split(/\s+/)).toEqual(expect.arrayContaining(['h-11', 'bg-accent', 'text-accent-text']));
  });
});

describe('chip', () => {
  it('is the mock chip at size md, in the ready and used tones, with any symbol before its words', () => {
    render(<><StatusPill size="md" tone="ok" icon={<DieIcon face={8} size={14} />}>Maximised</StatusPill><StatusPill size="md" tone="warn">Used</StatusPill></>);
    const ok = screen.getByText('Maximised').parentElement!;
    expect(ok.className.split(/\s+/)).toEqual(expect.arrayContaining(['h-6', 'text-success-ink']));
    expect(ok.querySelector('svg')?.getAttribute('style')).toContain('width: 0.875rem');
    expect(screen.getByText('Used').parentElement!.className).toContain('text-warning-ink');
  });
});

describe('tooltip on a symbol', () => {
  it('shows at once on a tap, and goes on the next tap or a press elsewhere', () => {
    render(<><Tooltip content="Gold" tap><i>coin</i></Tooltip><button>elsewhere</button></>);
    const coin = screen.getByText('coin');
    fireEvent.click(coin);
    expect(screen.getByRole('tooltip')).toHaveTextContent('Gold');
    expect(screen.getByRole('tooltip').className).toContain('bg-fill');
    fireEvent.click(coin);
    expect(screen.queryByRole('tooltip')).toBeNull();
    fireEvent.click(coin);
    act(() => { fireEvent.pointerDown(screen.getByRole('button', { name: 'elsewhere' })); });
    expect(screen.queryByRole('tooltip')).toBeNull();
  });
});

describe('Automation hint', () => {
  it('names the tile; a player reads it as words', () => {
    campaign.value = { campaign: { id: 'c1' }, userRole: 'PLAYER' };
    render(<MemoryRouter><AutomationHint ruleKey="opportunityAttacks">Asked by the app.</AutomationHint></MemoryRouter>);
    expect(screen.getByText(/Asked by the app\./)).toHaveTextContent('Asked by the app. Automation, Opportunity attacks');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('opens the Rules tab for the DM, at the rule it names', () => {
    campaign.value = { campaign: { id: 'c1' }, userRole: 'GM' };
    const At = () => <output>{JSON.stringify(useLocation())}</output>;
    render(<MemoryRouter><AutomationHint ruleKey="effects" /><At /></MemoryRouter>);
    expect(screen.getByText(/Set by the app\./)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Automation, Effects on others' }));
    expect(JSON.parse(screen.getByRole('status').textContent!)).toMatchObject({ pathname: '/campaigns/c1/settings', state: { tab: 'rules', rule: 'effects' } });
  });
});

describe('library row slots', () => {
  it('keeps every slot at its width, an empty one too, and the meta as whole parts', () => {
    render(<ul><StaticLibraryRow symbol={<span />} name="Potion of Healing" parts={['Potion', 'Common']} slots={[{ width: 44, node: <button>3</button> }, { width: 44 }]} /></ul>);
    const row = screen.getByText('Potion of Healing').parentElement!;
    expect(row.style.getPropertyValue('--slots')).toBe('2.75rem 2.75rem');
    expect(row.querySelectorAll('.library-row-cell')).toHaveLength(2);
    expect(row.querySelector('.library-row-parts')).toHaveTextContent('PotionCommon');
  });
});

describe('the row (ui/Row)', () => {
  it('takes a grip in its leading slot, a group of actions after the trailing slots and a fill, and is the plain row without them', () => {
    const { container, rerender } = render(<Row lead="x" title="Ogre" trailing="12" />);
    const row = () => container.firstElementChild!;
    expect(row().className).toBe('row row-lead');
    expect(row().querySelector('.row-acts')).toBeNull();

    rerender(<Row lead="x" title="Ogre" trailing="12" grip fill="before:bg-fill" actions={<button type="button">Roll</button>} />);
    expect(row().className).toBe('row row-lead row-grip row-fill before:bg-fill');
    expect([...row().children].map((child) => child.className)).toEqual(['row-ring', 'row-text', 'row-trail', 'row-acts']);
    expect(screen.getByRole('button', { name: 'Roll' }).parentElement).toHaveClass('row-acts');
  });
});

describe('group head', () => {
  it('stands between two hidden lines, its words the heading, the end beside them', () => {
    const { container } = render(<BlockHeader tone="sub" count={2} end="Level 5">Wizard</BlockHeader>);
    const head = container.firstElementChild!;
    expect(head).toHaveClass('row-sub', 'group-head');
    expect(head.querySelectorAll('.group-line[aria-hidden="true"]')).toHaveLength(2);
    expect(screen.getByRole('heading')).toHaveTextContent('Wizard2');
    expect(screen.getByRole('heading')).not.toHaveTextContent('Level 5');
  });

  it('is muted and regular at 14, the small head over the abilities and saves', () => {
    const { container } = render(<BlockHeader tone="sub" size={14}>Saves</BlockHeader>);
    expect(container.firstElementChild).toHaveClass('group-head', 'text-sm', 'font-normal', 'text-ink-muted');
  });

  it('keeps the row without lines in a menu', () => {
    const { container } = render(<BlockHeader tone="menu">Party</BlockHeader>);
    expect(container.querySelector('.group-line')).toBeNull();
    expect(container.firstElementChild).toHaveClass('row-sub');
  });
});
