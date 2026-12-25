<p align="center">
  <img src="assets/default-logo.png" alt="Mistwarden lantern" width="160" />
</p>

# Mistwarden

Mistwarden is a self-hosted, lean virtual tabletop for tables that meet in person or online. It runs in the browser, works by touch on tablets and phones as well as with a mouse, and keeps your maps, characters, music and notes on your own server. The server decides what each player is sent: hidden tokens, the DM's notes and stat blocks never leave it, and with dynamic lighting on a player gets only the tokens their characters can see.

> **You run it, you secure it.** Mistwarden is community software under the [AGPL-3.0](LICENSE), with no warranty and no central support. Read the [hardening checklist](docs/DEPLOYMENT.md#hardening-checklist) before you put it on the internet; otherwise keep it on your local network or a private network such as Tailscale. Report security issues privately per [SECURITY.md](SECURITY.md).

## Screenshots

The table shots show the built-in practice campaign, whose maps and pictures are Mistwarden's own; the night picture and the music tracks were made for these shots.

![The DM's table: the practice courtyard with tokens, spell areas and the Initiative panel](docs/screenshots/map-table.png)

| | |
|---|---|
| ![The Scenes panel with pinned scenes and scene folders](docs/screenshots/scenes.png) | ![The Library's Spells tab: search, sort, add, and the level, range and source filters](docs/screenshots/library.png) |
| Scenes: search, add, import, Folders or All scenes | Library › Spells: search, sort, filters |
| ![A stat block card beside the map](docs/screenshots/stat-blocks.png) | ![A crypt hall with walls, doors and braziers: the DM's view with fog partly revealed on the left, what a player sees by the light of one brazier on the right](docs/screenshots/fog-lighting.png) |
| Stat block card with roll buttons | Walls, light and fog: DM (left), player (right) |
| ![The Atmosphere panel: Now playing with its seek bar, Up next, moods, playlists and weather](docs/screenshots/atmosphere.png) | ![The DM tools panel for fog, walls and lights, with Undo and Redo for fog](docs/screenshots/gm-tools.png) |
| Atmosphere: music, queue, moods, weather | DM tools: fog (with undo), walls, lights |
| ![The View menu: look through a player or a token, fog tint, lighting preview, hidden tokens](docs/screenshots/gm-view-menu.png) | |
| View menu: look through a player or token | |
| ![The 5E character sheet, Overview tab](docs/screenshots/character-sheet-5e.png) | ![A tablet in landscape: tab column, Initiative panel and the map](docs/screenshots/tablet-layout.png) |
| Character sheet | Tablet in landscape, by touch |

<p align="center"><img src="docs/screenshots/dashboard.png" alt="The Dashboard: characters, library, documents, templates, campaigns and the user's own playlists" width="520" /> <img src="docs/screenshots/phone-layout.png" alt="A phone: the map with the tool rail and a panel docked above the tab bar" width="260" /><br /><em>Dashboard with your own playlists · Phone</em></p>

## Features

### Table and map
- Several campaigns per server; roles Platform Admin, DM, Player and Spectator.
- Scenes with folders, search, up to six pinned scenes, duplicates and templates. The DM can prepare a scene on their own screen while the table plays, then bring everyone over.
- Square and hex grids with offset, auto-detection and a per-scene look; tokens snap to the grid or rest between squares.
- Tokens with HP bars, conditions, sizes 1×1 to 4×4, facing, riders on mounts, hidden and obscured tokens, and a Select tool to move several at once.
- Universal VTT import and export (`.uvtt`, `.dd2vtt`, `.df2vtt`) with walls, doors and lights, and a built-in Mapmaker.
- Large map pictures (up to 16,384 px a side with `MAP_PICTURE_MAX_SIDE`); devices with little memory load a smaller copy.
- Initiative tracker, measuring, spell areas (circle, cone, line, cube, animated per element), pings, a laser pointer and drawing.
- **Night picture** per scene: a second picture of the same size that a time-of-day period can switch to.
- **Time of Day**: periods (dawn, day, dusk, night to start with) tint the map for everyone.

### Vision, lights, walls and fog
- Walls, doors and windows with raycast line of sight.
- Lights with colours and presets, carried lights (a torch follows its token), darkvision per token, vision on or off per token.
- Global light per map. A time-of-day period can let **lights decide**: while it is in force, Global light is off on every scene with dynamic lighting, so players see only what lights and darkvision show.
- Fog of war by box, brush or lasso; explored areas are remembered per player and can be reset.
- The DM's **Lighting preview** (`V`) and **As player** show the map as the table sees it.

### Music and atmosphere
- Your own audio (MP3, Ogg, WAV), uploaded for a campaign or for yourself.
- Playlists with crossfade and shuffle. The server keeps what is playing, so the music goes on when the DM's tab closes, and a late joiner comes in at the same point.
- **Your own playlists**, made on the Dashboard: each user builds their own, and as DM plays them at the table in every campaign they run.
- **Up next** queue for the whole table; the DM can let players add tracks.
- **Moods**: one tap sets the map's tint, the weather and a playlist. Six to start with; make your own.
- Weather overlays: rain, mist, leaves, sparkles, snow, wind.
- Optional YouTube links as table music (`YOUTUBE_ENABLED=true`), in YouTube's own visible player.
- Optional starter music pack (CC BY 4.0), imported by an admin script ([DEPLOYMENT.md](docs/DEPLOYMENT.md#optional-starter-music-pack)).

### Characters and library
- Character sheets for 5E (SRD 5.1), Fantasy d20 (ORC), Horror d100 and a free-form system. The 5E sheet has an Overview tab, a portrait, and inventory and spell rows linked to the library.
- **Library › Tokens · Creatures · Spells · Items**: SRD creatures, spells and items (imported from Open5e at setup or by an admin), the campaign's own creatures, spells and items (items can be hidden from players), and token templates.
- Stat block cards with roll buttons; a roll for a hidden token stays secret.
- Admins can import creatures, spells and items from Markdown, with a dry run first.
- Dice notation (`1d20+5`, `4d6kh3`, advantage/disadvantage), secret rolls, saved rolls, a roll log and 3D dice.

### Players and devices
- Players join by invitation: the DM finds them by display name; an email is optional.
- Wide screens get a tab column and a tool rail; below 1,024 px (a tablet held upright, a phone) the tabs move to a dock under the map. Controls are at least 44 px.
- Mouse: click to select, drag to move, right-click for the menu, wheel or trackpad to pan and zoom. Touch: tap, slide, press and hold, pinch.
- Installable to the home screen (web app manifest). Display settings per device, themes and fonts per user, keyboard and screen reader support.
- Two-factor authentication (TOTP), required for administrators.

### DM tools
- Handouts (pictures, documents, lore) shown to everyone or to chosen players, with a built-in PDF reader; notes in folders; messages and whispers in the log.
- Sessions with start, pause, end and a recap for the players.
- Campaign export and import as `.mistwarden` archives (without the gallery).
- A practice campaign for every user with a sample of every feature, resettable; guided tours for DMs and players.
- Admin Panel: users, invitations, settings, activity log, uploaded files, backups.
- Optional writing help for the DM through an AI provider you configure (`AI_PROVIDER`); off by default, the key stays on the server.

### Automation and MCP
- An [MCP server](mcp/README.md) lets an AI assistant build scenes from your notes and map pictures, and, if you allow it, help run the table as co-DM.
- REST routes for the DM's table actions; see the [API reference](docs/API_REFERENCE.md).

## Quick start (Docker)

Requirements:

- Docker 24+ with Docker Compose v2
- Node.js 26+ and PostgreSQL 14+, only to install without Docker
- Chrome or Edge 111, Firefox 128 or Safari 16.4 (iPadOS 16.4) or newer
- An SMTP server, optional (password reset and invitation emails)

```bash
git clone https://github.com/robinesken97/mistwarden.git
cd mistwarden
cp .env.example .env
# Edit .env: set DATABASE_PASSWORD and SESSION_SECRET (openssl rand -hex 32)
docker compose up -d --build
```

- There are no default passwords: the production build refuses to start while `DATABASE_PASSWORD` or `SESSION_SECRET` is a placeholder, or `SESSION_SECRET` is shorter than 32 characters.
- Open `http://localhost` and run the setup wizard. It asks for a one-time setup token: `docker compose logs backend | grep "setup token"`. The first account becomes the administrator and must turn on two-factor authentication within 7 days.
- Set `CORS_ORIGIN` to your public address and use HTTPS beyond localhost (the home-screen app needs it): Let's Encrypt with the bundled nginx, or a reverse proxy such as Caddy, Traefik or a Cloudflare Tunnel ([DEPLOYMENT.md](docs/DEPLOYMENT.md)).
- Containers: the backend drops to an unprivileged user; in the nginx containers the master process runs as root, as in nginx's own image, and every container drops every Linux capability except the few its start-up needs.

## Without Docker

On a Linux server, VM or container (the guide uses Ubuntu's and Debian's packages): Node.js, PostgreSQL, the backend under pm2 and nginx in front. Step by step: [Manual Deployment](docs/DEPLOYMENT.md#manual-deployment).

## Updating and backups

```bash
git pull
docker compose up -d --build
```

- If `git pull` stops because you edited `docker-compose.yml`, see [Updating after you've edited docker-compose.yml](docs/DEPLOYMENT.md#updating-after-youve-edited-docker-composeyml); a `docker-compose.override.yml` avoids the conflict. Without Docker: [Updating Mistwarden](docs/DEPLOYMENT.md#without-docker).
- **Admin Panel › Backups › Create Backup** writes a ZIP with a database dump and all uploads to `backend/backups/`. Backups are never deleted automatically.
- `./backend/scripts/backup.sh` writes a database dump and an archive of the uploads to `./backups/`; `./backend/scripts/restore.sh <dump>` restores both. Daily cron example: [Automated Daily Backups](docs/DEPLOYMENT.md#automated-daily-backups-cron).

## Configuration

Settings live in `.env` (copy `.env.example`, which explains every key) and in the Admin Panel. The ones most installs touch:

| Variable | Purpose |
|----------|---------|
| `DATABASE_PASSWORD`, `SESSION_SECRET` | Required; placeholders are refused in production |
| `CORS_ORIGIN`, `APP_URL` | Public address of the instance; base for email links |
| `HTTP_PORT`, `HTTPS_PORT` | Ports of the bundled nginx |
| `NGINX_TRUSTED_PROXIES` | Proxies in front of nginx whose client addresses are trusted |
| `SETUP_TOKEN` | Choose the one-time setup token yourself (optional) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `SMTP_SECURE` | Email for password reset and invitations (optional) |
| `MAX_MAP_SIZE_MB`, `MAX_TOKEN_SIZE_MB`, `MAX_AUDIO_SIZE_MB`, `MAX_AVATAR_SIZE_MB`, `MAX_DOCUMENT_SIZE_MB`, `NGINX_MAX_BODY_SIZE` | Upload limits; raise the proxy limit with them |
| `MAP_PICTURE_MAX_SIDE`, `BACKEND_MEMORY_LIMIT` | Longest side a map picture is kept at; the backend's memory, raised with it |
| `YOUTUBE_ENABLED` | YouTube links as table music; off unless `true` |
| `AI_PROVIDER`, `AI_API_KEY`, `AI_MODEL`, `AI_BASE_URL`, `AI_RATE_LIMIT` | Optional writing help; off unless `AI_PROVIDER` is set |
| `SESSION_MAX_AGE`, `REMEMBER_ME_MAX_AGE`, `RATE_LIMIT_MAX_REQUESTS` | Session lifetimes and API rate limit |

Full reference: [Environment Configuration](docs/DEPLOYMENT.md#environment-configuration) and [DEVELOPMENT.md](docs/DEVELOPMENT.md).

## MCP server

`mcp/` holds a stdio MCP server that runs on your computer and signs in with your own DM session (it never sees your password). It reads files only from one folder you name, acts only in campaigns you DM, and by default changes only what it created, out of the players' sight. Three opt-in switches widen that: `MISTWARDEN_MCP_COGM=1` (co-DM: game state, initiative, chat, dice, sessions), `MISTWARDEN_MCP_PLAYER_VISIBLE=1` (changes on the map the players see) and `MISTWARDEN_MCP_ALLOW_ANY_EDIT=1` (objects it did not create). Deletes need a recent `create_backup`. Setup, tools and safety model: [mcp/README.md](mcp/README.md).

Mistwarden's HTTP and WebSocket routes are what the web client calls, not a public API: they are not versioned and can change in any release.

## Development

Dev stack with hot reload: `docker compose -f docker-compose.dev.yml up`. Running outside Docker, and the tests: [DEVELOPMENT.md](docs/DEVELOPMENT.md). See also [Architecture](docs/ARCHITECTURE.md), [Contributing](docs/CONTRIBUTING.md), [API reference](docs/API_REFERENCE.md), the [DM guide](docs/GM_GUIDE.md), [Player guide](docs/PLAYER_GUIDE.md), [User guide](docs/USER_GUIDE.md) and the [Changelog](CHANGELOG.md).

Stack: React 19, Vite and Tailwind in the frontend; Node.js, Express, Prisma, PostgreSQL and Socket.io in the backend.

## Roadmap

Known issues and backlog: [docs/FUTURE_FEATURES.md](docs/FUTURE_FEATURES.md).

## Licence and credits

GNU Affero General Public License v3.0, see [LICENSE](LICENSE). Anyone who runs a modified version as a network service must offer its source under the same licence.

- Based on [CozyVTT](https://github.com/CheekyChinchilla/CozyVTT) by CheekyChinchilla, AGPL-3.0. What Mistwarden changed: [docs/MODIFICATIONS.md](docs/MODIFICATIONS.md).
- Fonts, icons, pictures and libraries: [THIRD_PARTY_CREDITS.md](THIRD_PARTY_CREDITS.md) and [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt).
- The open game rules (SRD 5.1 under CC BY 4.0, rules released under the ORC License) keep their own licences: [GAME_CONTENT_NOTICES.md](GAME_CONTENT_NOTICES.md). The app shows their credits in About Mistwarden.
