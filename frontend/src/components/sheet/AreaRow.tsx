// Added for Mistwarden on 2026-12-26.
// A creature's row whose area can be placed on the map: Place area behind its "...", as a sheet's spell rows have it.

import { cloneElement, useId, type ReactElement } from 'react';
import ScenesMenu from '@/components/campaign/ScenesMenu';
import { RowMore, useRowMenu } from '@/components/campaign/panelList';
import { requestSpellArea, type SpellAoE } from '@/utils/spells';
import type { SheetRowProps } from './SheetRow';

/** `area` null: the row as it is. */
export default function AreaRow({ name, area, children }: { name: string; area: SpellAoE | null; children: ReactElement<SheetRowProps> }) {
  const rows = useRowMenu(!!area);
  const key = useId();
  const menu = area ? rows.menu : null;
  const dots = area && <RowMore name={name} menuKey={key} open={!!menu} onPress={rows.toggleMenu} />;
  return (
    <>
      {area ? cloneElement(children, {
        menuKey: key, rowProps: rows.handlers,
        details: children.props.details && { ...children.props.details, actions: <div className="flex items-center gap-2">{children.props.details.actions}{dots}</div> },
      }) : children}
      {menu && area && (
        <ScenesMenu key={`${menu.rect.left}:${menu.rect.top}`} label={`More for ${name}`} sheetTitle={name} asPanel opened={menu} align={menu.align} onClose={() => rows.setMenu(null)}
          items={[{ kind: 'command', id: 'place-area', label: 'Place area', note: 'Shows the area, spends nothing.', run: () => requestSpellArea(area) }]} />
      )}
    </>
  );
}
