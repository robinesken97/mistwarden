<h1><picture><source media="(prefers-color-scheme: light)" srcset="docs/images/lantern-light.webp"><img src="docs/images/lantern-dark.webp" alt="" align="right" height="96"></picture>Mistwarden</h1>

<p>A self-hosted virtual tabletop for 5E: at the table, online or both.</p>
<p><a href="https://github.com/robinesken97/mistwarden/actions/workflows/ci.yml"><img src="https://github.com/robinesken97/mistwarden/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI"></a> <a href="LICENSE"><img src="https://img.shields.io/badge/licence-AGPL--3.0-blue" alt="Licence: AGPL-3.0"></a> <a href="https://github.com/robinesken97/mistwarden/releases"><img src="https://img.shields.io/github/v/release/robinesken97/mistwarden?label=version" alt="Latest version"></a></p>
<p><img src="docs/images/table.webp" alt="The table in a fight: the initiative list with state symbols on the left, the yard of an inn with a Fireball area, the tool bar on the right"></p>

It runs on your own server, and the server decides what each player is sent.

## What it does

<img src="docs/images/map.webp" alt="At night a paladin carries a torch from the campfire to the tavern door, which opens and shows a skeleton in the light inside" align="right" width="400"><picture><source media="(min-width: 1012px)" srcset="docs/images/space-48.svg"><img src="docs/images/space-1.svg" alt=""></picture>

### Map, light and sound

Walls, doors, fog and light decide what each player sees. A mood sets the tint, the weather and the music for the whole table in one tap.<br clear="right"><br>

<img src="docs/images/aim.webp" alt="A Cone of Cold is aimed from its caster past a Web and a Darkness, bursts and stays as its outline until the damage is dealt" align="right" width="400"><picture><source media="(min-width: 1012px)" srcset="docs/images/space-20.svg"><img src="docs/images/space-1.svg" alt=""></picture>

### Spells on the map

Pick an attack or a spell, then its target or its place on the map, and the roll follows. While you aim an area, the squares it will hit light up; an instant spell bursts once and stands as its outline until the damage is applied, a lasting one stays on the map.<br clear="right"><br>

<img src="docs/images/log.webp" alt="The log with an attack and its damage, both opened to show where their numbers come from" align="right" width="400"><picture><source media="(min-width: 1012px)" srcset="docs/images/space-145.svg"><img src="docs/images/space-1.svg" alt=""></picture>

### Initiative and log

The initiative list keeps the turns, and the log shows each roll with its dice, its total and what it did. Open a roll to see what its bonus is made of; hit points, saves and conditions can follow from it.<br clear="right"><br>

<img src="docs/images/sheet.webp" alt="A paladin's sheet: hit points, abilities and saves beside the attacks, the effects and the inventory" align="right" width="400"><picture><source media="(min-width: 1012px)" srcset="docs/images/space-55.svg"><img src="docs/images/space-1.svg" alt=""></picture>

### Character sheet

One 5E sheet with inventory, spells and effects, beside the map or on its own page. Spells and items come from the library, and anything can be typed in by hand.<br clear="right"><br>

<img src="docs/images/builder.webp" alt="The character builder at the step for ability scores" align="right" width="400"><picture><source media="(min-width: 1012px)" srcset="docs/images/space-54.svg"><img src="docs/images/space-1.svg" alt=""></picture>

### Builder and level-up

The builder makes a 5E character step by step, with abilities by standard array, point buy, rolling or by hand. Level-up walks through what each new level brings.<br clear="right"><br>

<img src="docs/images/print.webp" alt="The first page of a printed character sheet" align="right" width="400"><picture><source media="(min-width: 1012px)" srcset="docs/images/space-196.svg"><img src="docs/images/space-1.svg" alt=""></picture>

### Paper and real dice

Print a 5E character as a sheet and a spellbook, with an inventory to fill in by hand. Roll 3D dice on screen, or roll real dice at the table and type the result.<br clear="right"><br>

<img src="docs/images/books.webp" alt="The book import window beside the item library" align="right" width="400"><picture><source media="(min-width: 1012px)" srcset="docs/images/space-20.svg"><img src="docs/images/space-1.svg" alt=""></picture>

### Your own books

A new server fetches the SRD creatures, spells and items from Open5e by itself, and each campaign adds its own. An administrator can import books from Markdown files and check what was read before anything is saved.<br clear="right"><br>

<img src="docs/images/devices.webp" alt="The table on an iPad held upright and a character sheet on a phone" align="right" width="400"><picture><source media="(min-width: 1012px)" srcset="docs/images/space-85.svg"><img src="docs/images/space-1.svg" alt=""></picture>

### iPad, Mac and phone

The same table in the browser on every screen, with touch gestures and a home-screen app. Players need an invitation and a browser, nothing to install.<br clear="right"><br>

## Automatic, but you decide

In a 5E campaign most rules, from attack and damage to concentration and death saves, can run on their own (**Auto**), only propose (**Suggest**) or stay with the table (**By hand**). A few know only two of these, and damage resistances are always applied to a hit that names its damage type. Start from **Digital**, **Hybrid** or **Table**, change any line, and type over any number. The result of a player's attack or spell waits for the DM's **Apply**, unless **Player results** is set to **Apply at once**.

Hidden tokens, the DM's notes and stat blocks are sent to the DM alone. A player who controls a creature gets its actions from the stat block. A player is not sent other creatures under the fog of war, and with dynamic lighting only the tokens their characters can see.

Also in the box: several campaigns per server with DM, player and spectator roles, scenes with folders and templates, Polymorph and the like with the creature chosen after the saving throw, square and hex grids, Universal VTT import, handouts, notes and whispers, session recaps, campaign export, and a practice campaign with guided tours. The [DM guide](docs/GM_GUIDE.md) and the [user guide](docs/USER_GUIDE.md) describe all of it.

## Quick start (Docker)

> **You run it, you secure it.** Mistwarden is community software under the AGPL-3.0, with no warranty and no central support. Work through the [hardening checklist](docs/DEPLOYMENT.md#hardening-checklist) before you put it on the internet; otherwise keep it on your LAN or a VPN. Report security issues as described in [SECURITY.md](SECURITY.md).

- Docker 24+ with Docker Compose v2
- Node.js 26+ and PostgreSQL 14+, only to install without Docker
- Chrome or Edge 111, Firefox 128 or Safari 16.4 (iPadOS 16.4) or newer
- An SMTP server, optional (password reset and invitation emails)

```bash
git clone https://github.com/robinesken97/mistwarden.git
cd mistwarden
cp .env.example .env
chmod 600 .env
# Edit .env: set DATABASE_PASSWORD and SESSION_SECRET (openssl rand -hex 32)
docker compose up -d --build
```

Then open `http://localhost` and click through the setup wizard. It asks for a one-time setup token from `docker compose logs backend | grep "setup token"`. The first account becomes the administrator and must turn on two-factor authentication within 7 days.

- No default passwords: the production build refuses to start while `DATABASE_PASSWORD` or `SESSION_SECRET` is a placeholder, or `SESSION_SECRET` is shorter than 32 characters.
- Beyond localhost, set `CORS_ORIGIN` to your public address and use HTTPS.
- The backend drops to an unprivileged user. In the nginx containers the master process runs as root, as in nginx's own image.
- Every container drops every Linux capability except the few its start-up needs.

## MCP server

An [MCP server](mcp/README.md) lets an AI assistant build scenes from your notes and map pictures and, if you allow it, help run the table as co-DM. By default it changes only what it created, out of the players' sight.

## More

| To | Read |
|---|---|
| Update | [Updating Mistwarden](docs/DEPLOYMENT.md#updating-mistwarden) |
| Back up and restore | [Database Backups](docs/DEPLOYMENT.md#database-backups) |
| Configure | [Environment Configuration](docs/DEPLOYMENT.md#environment-configuration) |
| Public address, HTTPS, reverse proxy | [Deployment guide](docs/DEPLOYMENT.md) |
| Install without Docker | [Manual Deployment](docs/DEPLOYMENT.md#manual-deployment) |
| Start as the DM | [From an empty server to the first fight](docs/GM_GUIDE.md#from-an-empty-server-to-the-first-fight) |
| Start as a player | [From the invitation to the first roll](docs/PLAYER_GUIDE.md#from-the-invitation-to-the-first-roll) |
| Look something up | [DM guide](docs/GM_GUIDE.md), [Player guide](docs/PLAYER_GUIDE.md), [User guide](docs/USER_GUIDE.md) |
| Develop | React and TypeScript over Express, Socket.io and PostgreSQL: [Development](docs/DEVELOPMENT.md), [Architecture](docs/ARCHITECTURE.md), [Contributing](docs/CONTRIBUTING.md), [API reference](docs/API_REFERENCE.md) |
| What changed, what is next | [Changelog](CHANGELOG.md), [Roadmap](docs/FUTURE_FEATURES.md) |

## Rules covered

The automation, builder, level-up and print pages are for 5E (SRD 5.1); there are also sheets for Fantasy d20 (ORC) and Horror d100, and a free-form sheet for any other system.

## Licence and credits

GNU Affero General Public License v3.0, see [LICENSE](LICENSE). Anyone who runs a modified version as a network service must offer its source under the same licence.

- Based on [CozyVTT](https://github.com/CheekyChinchilla/CozyVTT) by CheekyChinchilla, AGPL-3.0. What Mistwarden changed: [docs/MODIFICATIONS.md](docs/MODIFICATIONS.md).
- SRD creatures, spells and items are imported from [Open5e](https://open5e.com). The open game rules (SRD 5.1 under CC BY 4.0, rules released under the ORC License) keep their own licences: [GAME_CONTENT_NOTICES.md](GAME_CONTENT_NOTICES.md).
- Icons from [game-icons.net](https://game-icons.net) (CC BY 3.0) and [Lucide](https://lucide.dev) (ISC), dice from dicefont by Franco Ponticelli (CC BY 3.0).
- The optional starter music pack is by Kevin MacLeod (CC BY 4.0) and is downloaded on request, not shipped.
- All credits, fonts, pictures and libraries: [THIRD_PARTY_CREDITS.md](THIRD_PARTY_CREDITS.md) and [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt). The app shows the content credits in About Mistwarden.
