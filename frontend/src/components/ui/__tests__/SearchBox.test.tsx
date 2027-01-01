/** The one search field: what is typed stands at once, the list behind it may follow later; the X empties it. */
import { Suspense, use, useState } from 'react';
import { expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SearchBox } from '../SearchBox';

const never = new Promise<string>(() => {});
/** A list that is never done with a search: only the field can show what was typed. */
const Slow = ({ search }: { search: string }) => <p>{search ? use(never) : 'All items'}</p>;

function Page({ sync }: { sync?: boolean }) {
  const [search, setSearch] = useState('');
  return <><SearchBox aria-label="Search items" sync={sync} value={search} onChange={setSearch} /><Suspense fallback="Loading."><Slow search={search} /></Suspense></>;
}

it('shows each letter while the list still works on the last one', async () => {
  render(<Page />);
  await userEvent.type(screen.getByRole('searchbox'), 'lan');
  expect(screen.getByRole('searchbox')).toHaveValue('lan');
  expect(screen.getByText('All items')).toBeVisible();
});

it('lets the list follow at once where Enter acts on it', async () => {
  render(<Page sync />);
  await userEvent.type(screen.getByRole('searchbox'), 'l');
  expect(screen.getByText('Loading.')).toBeVisible();
});

it('empties with its X and follows a value set from outside', async () => {
  const Outer = () => { const [s, set] = useState('rope'); return <><SearchBox value={s} onChange={set} /><button onClick={() => set('torch')}>Torch</button></>; };
  render(<Outer />);
  await userEvent.click(screen.getByRole('button', { name: 'Clear the search' }));
  expect(screen.getByRole('searchbox')).toHaveValue('');
  expect(screen.queryByRole('button', { name: 'Clear the search' })).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: 'Torch' }));
  expect(screen.getByRole('searchbox')).toHaveValue('torch');
});
