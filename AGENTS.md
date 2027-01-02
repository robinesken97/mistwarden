# Mistwarden for coding agents

Self-hosted virtual tabletop: maps with fog, walls and light, tokens, character sheets, combat, dice, chat. One campaign page for the DM and the players, live over WebSocket. 5E (SRD 5.1, 2014 rules) is the system that gets the rules automation.

This file says where things are and what you would get wrong without it. Details: [ARCHITECTURE](docs/ARCHITECTURE.md), [DEVELOPMENT](docs/DEVELOPMENT.md), [CONTRIBUTING](docs/CONTRIBUTING.md) (code, styling and theme rules). Read the chapter you need, not the whole file.

## Map

| Where | What |
|---|---|
| `backend/` | Express, Prisma (PostgreSQL), Socket.IO. `src/routes` HTTP, `src/websocket/handlers` live events, `src/services` the work behind both, `src/validators` zod |
| `backend/src/utils/rules/` | 5E rules as pure functions: `fifthEdition.ts`, `effects/` (attacks, reactions, upcast, SRD features and spells), `targetContext.ts` (range, cover, advantage) |
| `backend/src/services/combatEvents.ts` | one attack or spell from request to applied damage. `combatEventView.ts` decides what each viewer is sent |
| `backend/src/services/areaZones.ts`, `areaTriggers.ts` | spell areas that act on a turn or on entering |
| `backend/src/services/effects.ts`, `effectClock.ts` | effects on creatures and when they end |
| `frontend/` | React, Vite, Tailwind, Zustand. `src/pages` screens, `src/stores` state, `src/services/socket.ts` every live event, `api.ts` HTTP |
| `frontend/src/components/ui/` | shared blocks: `Row`, `Block`, `Modal`, `Button`, `Select`, `PromptCard`, `RollEntry`, `Tooltip`. Build from these, never a second version |
| `frontend/src/components/campaign/` | the table. `MapCanvas.tsx` (very large, search it), `map/layers/draw*.ts` drawing, `combat/` cards and log |
| `frontend/src/components/character-sheets/` | one folder per game system |
| `frontend/src/pages/dev/` | sample pages of real components (`/dev/blocks`, `/dev/combat`, `/dev/sheet`), development builds only, most need no backend. Routes in `App.tsx` |
| `mcp/` | MCP server that builds scenes over the public API |

## Traps

- **Twin files.** `backend/src/utils/rules/**` (all but `combatResolve.ts`) and about fifteen files in `backend/src/utils` (`areaGeometry`, `characterHp`, `movementCost`, `tokenMask` and others) exist byte for byte in `frontend/src`. Change both. `keepInStep.test.ts` and the parity tests fail otherwise.
- **Who may see it.** Anything new that is sent to players goes through the masking of its neighbours, and gets its own `describe` in `backend/src/websocket/__tests__/roleLeakSweep.integration.test.ts`, next to related blocks and not at the end. Never drop a block there when you resolve a conflict.
- **The server decides.** Permissions, hits, damage and spent resources are checked on the server. The client only asks.
- **A backend test that reads `frontend/`** is listed in `backend/cross-project-tests.txt`.
- **A new route or socket event** is listed in the docs. The Docs job and `routeInventory.test.ts` say where.
- **Names.** SRD 5.1 names only, in code, tests, UI and commits. No text or names from other books. In the user guides the role is "DM"; `GM` is the stored value in code.
- **Colours** are theme tokens, never a raw Tailwind palette colour and never `dark:`.
- **Migrations:** every schema change has one. More than one statement goes into one `DO` block, and a stored value it changes into `backend/scripts/update-check/expected.json` (`updateFrom200.integration.test.ts`). A new column of a campaign, scene or library row goes into the archive and the scene copy (`archiveColumns.integration.test.ts`). Never pass `--accept-data-loss`.

## Commands

Run them inside `frontend/`, `backend/` or `mcp/`.

| | Frontend | Backend |
|---|---|---|
| Types | `npm run typecheck` | `npx prisma generate`, then `npx tsc --noEmit` |
| Lint, no warnings allowed | `npm run lint` | `npm run lint` |
| Some tests | `npx vitest run <path>` | `npx jest <path>` |
| All tests | `npm run test:run` | `npx jest` |

- `npm test` in `frontend/` watches and never ends. Use `vitest run`.
- Backend integration tests need a PostgreSQL database with `test` in its name: "Backend Tests" in DEVELOPMENT.
- The full list before you call something done stands in DEVELOPMENT too. If you leave a part to CI, say so in the pull request.
- Docs: `python3 scripts/spec-coverage.py`, `python3 scripts/websocket-events.py --check`, `python3 -m unittest discover -s scripts/tests`.

## Working on a change

1. Branch from `origin/dev`, pull request against `dev`. `main` is what instances run: it is protected and only takes releases.
2. A bug gets a test first that fails for the right reason.
3. Add one line to `CHANGELOG.md` under Unreleased. In a conflict there, keep both sides.
4. Types, lint and the touched tests pass before you push. Push once when you are done. A draft gets a short CI run, a pull request marked ready the full one (about 20 minutes), and only that counts for a merge.
5. If `dev` has moved, merge it in. No rebase or force push on a shared branch.
6. Say in the pull request what you ran, what you did not, and what you decided yourself.

Several agents may work on one machine at the same time. Stop only processes you started, by process id. Do not use `git stash`: all worktrees share it.
